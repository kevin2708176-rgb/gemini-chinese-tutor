import {
  ConnectionState,
  DuplexState,
  NoiseSuppressionMode,
  TutorSettings,
  TopicPreset,
} from '../types';
import { buildSystemInstruction } from './evaluator';
import { toSimplifiedChinese } from './chineseText';

export interface GeminiLiveCallbacks {
  onConnectionChange: (state: ConnectionState, error?: string) => void;
  onDuplexStateChange: (state: DuplexState) => void;
  onReconnecting?: (reconnecting: boolean) => void;
  onInputLevel: (level: number) => void;
  onOutputLevel: (level: number) => void;
  onUserTranscript: (text: string, isFinal: boolean) => void;
  onAssistantTranscript: (text: string, isFinal: boolean) => void;
  onInterrupted: () => void;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

function downsampleTo16k(input: Float32Array, inputSampleRate: number, gain = 1): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i] * gain));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / 16000;
  const newLength = Math.round(input.length / ratio);
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i];
      count++;
    }
    const sample = count > 0 ? Math.max(-1, Math.min(1, (accum / count) * gain)) : 0;
    result[offsetResult] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function createSilentPcm16Base64(sampleCount: number): string {
  const zeros = new Int16Array(sampleCount);
  return arrayBufferToBase64(zeros.buffer as ArrayBuffer);
}

export class GeminiLiveClient {
  private ws: WebSocket | null = null;
  private captureCtx: AudioContext | null = null;
  private playbackCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private highpassNode: BiquadFilterNode | null = null;
  private lowpassNode: BiquadFilterNode | null = null;
  private silentGainNode: GainNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlaybackTime = 0;
  private muted = false;
  private callbacks: GeminiLiveCallbacks;
  private pendingAssistantText = '';
  private pendingUserText = '';
  private isModelSpeaking = false;
  private outputDecayTimer: number | null = null;
  private speakingEndTimer: number | null = null;

  // Adaptive client-side noise gate & barge-in protection
  private noiseSuppressionMode: NoiseSuppressionMode = 'standard';
  private noiseFloor = 0.008;
  private gateOpenUntilMs = 0;
  private consecutiveSpeechFrames = 0;
  private cachedSilentBase64 = '';
  private cachedSilentLength = 0;

  // Unlimited-duration session stability state
  private currentSettings: TutorSettings | null = null;
  private currentTopic: TopicPreset | null = null;
  private intentionalDisconnect = false;
  private resumptionHandle: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private healthCheckTimer: number | null = null;
  private visibilityHandler: (() => void) | null = null;
  private wakeLock: { release: () => Promise<void> } | null = null;
  private lastInputEmitMs = 0;
  private lastOutputEmitMs = 0;
  private isSetupDone = false;

  constructor(callbacks: GeminiLiveCallbacks) {
    this.callbacks = callbacks;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) {
      this.callbacks.onInputLevel(0);
    }
  }

  public setNoiseSuppressionMode(mode: NoiseSuppressionMode) {
    this.noiseSuppressionMode = mode;
    if (this.currentSettings) {
      this.currentSettings = { ...this.currentSettings, noiseSuppression: mode };
    }
  }

  /**
   * Synchronously unlocks the playback AudioContext inside the user's tap/click gesture
   * (critical for iOS Safari / iPadOS / mobile Chrome so audio never stays silent).
   */
  private unlockPlaybackAudioSync() {
    try {
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new AudioContext({ sampleRate: 24000 });
        this.nextPlaybackTime = this.playbackCtx.currentTime;
      }
      if (this.playbackCtx.state === 'suspended') {
        this.playbackCtx.resume().catch(() => {});
      }
      // Play a 1-sample silent buffer to firmly unlock iOS/Safari audio output
      const buf = this.playbackCtx.createBuffer(1, 1, 24000);
      const src = this.playbackCtx.createBufferSource();
      src.buffer = buf;
      src.connect(this.playbackCtx.destination);
      src.start(0);
    } catch {
      // Ignore if AudioContext creation fails here; retried in ensureAudioPipeline
    }
  }

  public async connect(settings: TutorSettings, topic: TopicPreset) {
    this.disconnect();
    this.intentionalDisconnect = false;
    this.currentSettings = settings;
    this.currentTopic = topic;
    this.noiseSuppressionMode = settings.noiseSuppression ?? 'standard';
    this.noiseFloor = 0.008;
    this.gateOpenUntilMs = 0;
    this.consecutiveSpeechFrames = 0;
    this.resumptionHandle = null;
    this.reconnectAttempts = 0;

    const apiKey = settings.apiKey.trim();
    if (!apiKey) {
      this.callbacks.onConnectionChange(
        'error',
        '先に Gemini API キーを入力するか、デモモードでお試しください。'
      );
      return;
    }

    // MUST run synchronously before any await to preserve mobile Safari user-gesture unlock!
    this.unlockPlaybackAudioSync();

    this.callbacks.onConnectionChange('connecting');

    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch {
      this.callbacks.onConnectionChange(
        'error',
        'マイクにアクセスできません。ブラウザのマイク権限を許可してください。'
      );
      return;
    }

    await this.requestWakeLock();
    await this.ensureAudioPipeline();
    this.startHealthCheck();
    this.openSocket(false);
  }

  private async requestWakeLock() {
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock) {
        this.wakeLock = await nav.wakeLock.request('screen');
      }
    } catch {
      // Optional enhancement; ignore if unsupported
    }
  }

  private resumeAudioContextsIfNeeded() {
    if (this.intentionalDisconnect) return;
    if (this.captureCtx && this.captureCtx.state === 'suspended') {
      this.captureCtx.resume().catch(() => {});
    }
    if (this.playbackCtx && this.playbackCtx.state === 'suspended') {
      this.playbackCtx.resume().catch(() => {});
    }
  }

  private startHealthCheck() {
    if (this.healthCheckTimer) window.clearInterval(this.healthCheckTimer);
    this.healthCheckTimer = window.setInterval(() => {
      this.resumeAudioContextsIfNeeded();
    }, 5000);

    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
    this.visibilityHandler = () => {
      if (document.visibilityState === 'visible') {
        this.resumeAudioContextsIfNeeded();
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  private openSocket(isReconnect: boolean) {
    if (!this.currentSettings || !this.currentTopic || this.intentionalDisconnect) return;

    const settings = this.currentSettings;
    const topic = this.currentTopic;
    const apiKey = settings.apiKey.trim();

    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close(1000, 'Reconnecting');
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.isSetupDone = false;
    if (isReconnect) {
      this.callbacks.onReconnecting?.(true);
    }

    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    try {
      this.ws = new WebSocket(wsUrl);
    } catch {
      this.scheduleReconnect('WebSocket の初期化に失敗しました');
      return;
    }

    const socket = this.ws;

    socket.onopen = () => {
      const systemInstruction = buildSystemInstruction(settings, topic);
      const modelPath = settings.liveModel.startsWith('models/')
        ? settings.liveModel
        : `models/${settings.liveModel}`;

      const isGemini25 = settings.liveModel.includes('2.5');
      const isStrongNoise = this.noiseSuppressionMode === 'strong';

      const generationConfig: Record<string, unknown> = {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: settings.voice,
            },
          },
        },
      };

      // Disable internal dynamic thinking on Gemini 2.5 Native Audio for sub-second voice latency
      if (isGemini25) {
        generationConfig.thinkingConfig = {
          thinkingBudget: 0,
        };
      }

      const setupPayload: Record<string, unknown> = {
        setup: {
          model: modelPath,
          generationConfig,
          systemInstruction: {
            parts: [{ text: systemInstruction }],
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          // Fast, responsive Gemini Live VAD (sub-second turn detection)
          realtimeInputConfig: {
            automaticActivityDetection: {
              disabled: false,
              startOfSpeechSensitivity: isStrongNoise
                ? 'START_SENSITIVITY_LOW'
                : 'START_SENSITIVITY_HIGH',
              endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
              prefixPaddingMs: 100,
              silenceDurationMs: isStrongNoise ? 320 : 280,
            },
          },
          // Prevent context-window saturation & lag on long sessions (arbitrary duration)
          contextWindowCompression: {
            slidingWindow: {},
          },
          // Enable seamless server-side session resumption across long connections
          sessionResumption: this.resumptionHandle
            ? { handle: this.resumptionHandle }
            : {},
        },
      };

      socket.send(JSON.stringify(setupPayload));
    };

    socket.onmessage = async (event) => {
      try {
        let rawText: string;
        if (typeof event.data === 'string') {
          rawText = event.data;
        } else if (event.data instanceof Blob) {
          rawText = await event.data.text();
        } else {
          return;
        }

        const msg = JSON.parse(rawText);

        // Save resumption handle for seamless long-session continuity
        if (msg.sessionResumptionUpdate?.newHandle) {
          this.resumptionHandle = msg.sessionResumptionUpdate.newHandle;
        }

        // Server signals upcoming connection rotation (goAway) -> seamlessly reconnect
        if (msg.goAway) {
          this.scheduleReconnect('セッション自動再接続', true);
          return;
        }

        if (msg.setupComplete) {
          this.isSetupDone = true;
          this.reconnectAttempts = 0;
          this.callbacks.onReconnecting?.(false);
          this.callbacks.onConnectionChange('connected');
          this.callbacks.onDuplexStateChange('listening');
          return;
        }

        const serverContent = msg.serverContent;
        if (!serverContent) return;

        if (serverContent.interrupted) {
          this.stopPlayback();
          this.isModelSpeaking = false;
          this.callbacks.onInterrupted();
          this.callbacks.onDuplexStateChange('interrupted');
          window.setTimeout(() => {
            if (!this.isModelSpeaking && !this.intentionalDisconnect) {
              this.callbacks.onDuplexStateChange('listening');
            }
          }, 420);
          return;
        }

        if (serverContent.inputTranscription?.text) {
          this.pendingUserText += serverContent.inputTranscription.text;
          this.callbacks.onUserTranscript(
            toSimplifiedChinese(this.pendingUserText.trim()),
            false
          );
        }

        // Only read outputTranscription for spoken subtitles (never modelTurn.parts[].text)
        if (serverContent.outputTranscription?.text) {
          if (this.pendingUserText.trim()) {
            this.callbacks.onUserTranscript(
              toSimplifiedChinese(this.pendingUserText.trim()),
              true
            );
            this.pendingUserText = '';
          }
          this.pendingAssistantText += serverContent.outputTranscription.text;
          this.callbacks.onAssistantTranscript(
            toSimplifiedChinese(this.pendingAssistantText.trim()),
            false
          );
        }

        const parts = serverContent.modelTurn?.parts;
        if (Array.isArray(parts)) {
          for (const part of parts) {
            // Strictly skip internal thought blocks
            if (part.thought === true) continue;
            if (part.inlineData?.data && part.inlineData?.mimeType?.startsWith('audio/pcm')) {
              this.enqueuePcmPlayback(part.inlineData.data);
            }
          }
        }

        if (serverContent.turnComplete) {
          if (this.pendingUserText.trim()) {
            this.callbacks.onUserTranscript(
              toSimplifiedChinese(this.pendingUserText.trim()),
              true
            );
            this.pendingUserText = '';
          }
          if (this.pendingAssistantText.trim()) {
            this.callbacks.onAssistantTranscript(
              toSimplifiedChinese(this.pendingAssistantText.trim()),
              true
            );
            this.pendingAssistantText = '';
          }
          // Only mark listening once all queued audio buffers finish playing
          if (this.activeSources.size === 0) {
            this.isModelSpeaking = false;
            this.callbacks.onDuplexStateChange('listening');
          }
        }
      } catch (err) {
        console.error('Gemini Live message parse error:', err);
      }
    };

    socket.onerror = () => {
      // onclose handles reconnection cleanly
    };

    socket.onclose = (ev) => {
      if (this.intentionalDisconnect) {
        this.callbacks.onReconnecting?.(false);
        this.callbacks.onConnectionChange('idle');
        this.callbacks.onDuplexStateChange('idle');
        return;
      }

      if (!this.isSetupDone && this.resumptionHandle) {
        this.resumptionHandle = null;
        this.scheduleReconnect('セッションを更新中', true);
        return;
      }

      if (!this.isSetupDone && this.reconnectAttempts >= 2) {
        this.cleanupAll();
        this.callbacks.onReconnecting?.(false);
        this.callbacks.onConnectionChange(
          'error',
          `Gemini Live API への接続に失敗しました (${ev.code})${
            ev.reason ? `: ${ev.reason}` : ''
          }。API キーとネットワークをご確認ください。`
        );
        this.callbacks.onDuplexStateChange('idle');
        return;
      }

      this.scheduleReconnect(ev.reason || `接続再試行 (${ev.code})`);
    };
  }

  private scheduleReconnect(_reason: string, immediate = false) {
    if (this.intentionalDisconnect) return;
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.reconnectAttempts += 1;
    if (this.reconnectAttempts > 8) {
      this.cleanupAll();
      this.callbacks.onReconnecting?.(false);
      this.callbacks.onConnectionChange(
        'error',
        '通信が複数回切断されました。もう一度通話を開始してください。'
      );
      this.callbacks.onDuplexStateChange('idle');
      return;
    }

    this.callbacks.onReconnecting?.(true);
    const delayMs = immediate ? 250 : Math.min(4000, 450 * this.reconnectAttempts);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket(true);
    }, delayMs);
  }

  private async ensureAudioPipeline() {
    if (!this.mediaStream) return;
    if (!this.captureCtx || this.captureCtx.state === 'closed') {
      this.captureCtx = new AudioContext();
    }
    if (this.captureCtx.state === 'suspended') {
      await this.captureCtx.resume().catch(() => {});
    }
    if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
      this.playbackCtx = new AudioContext({ sampleRate: 24000 });
      this.nextPlaybackTime = this.playbackCtx.currentTime;
    }
    if (this.playbackCtx.state === 'suspended') {
      await this.playbackCtx.resume().catch(() => {});
    }

    if (this.processor && this.sourceNode) return;

    this.sourceNode = this.captureCtx.createMediaStreamSource(this.mediaStream);

    // 1. High-pass filter (110Hz) removes AC hum, wind, traffic rumble, and desk bumps
    this.highpassNode = this.captureCtx.createBiquadFilter();
    this.highpassNode.type = 'highpass';
    this.highpassNode.frequency.value = 110;
    this.highpassNode.Q.value = 0.7;

    // 2. Low-pass filter (7500Hz) prevents aliasing when downsampling to 16kHz
    this.lowpassNode = this.captureCtx.createBiquadFilter();
    this.lowpassNode.type = 'lowpass';
    this.lowpassNode.frequency.value = 7500;
    this.lowpassNode.Q.value = 0.7;

    // 3. 2048-sample buffer (~42ms at 48kHz) for snappy, low-latency Gemini Live feel
    this.processor = this.captureCtx.createScriptProcessor(2048, 1, 1);

    // Route processor output through a zero-gain node so mic audio never echoes locally
    this.silentGainNode = this.captureCtx.createGain();
    this.silentGainNode.gain.value = 0;

    this.processor.onaudioprocess = (event) => {
      if (
        this.muted ||
        !this.ws ||
        this.ws.readyState !== WebSocket.OPEN ||
        !this.isSetupDone
      ) {
        return;
      }

      // Backpressure guard: skip frame if socket buffer is congested
      if (this.ws.bufferedAmount > 96 * 1024) {
        return;
      }

      const inputData = event.inputBuffer.getChannelData(0);
      const nowMs = performance.now();

      // Calculate frame RMS
      let sum = 0;
      for (let i = 0; i < inputData.length; i += 2) {
        sum += inputData[i] * inputData[i];
      }
      const rms = Math.sqrt(sum / (inputData.length / 2));

      // Standard mode: stream filtered audio directly to Gemini's neural VAD for instant response,
      // only applying echo-guard while the AI is speaking so speaker bleed doesn't false-interrupt.
      // Strong mode: also apply an adaptive noise gate with short 180ms hangover for loud cafes/trains.
      const isStrong = this.noiseSuppressionMode === 'strong';
      let shouldTransmitAudio = true;

      if (this.isModelSpeaking) {
        const bargeInThreshold = isStrong
          ? Math.max(0.045, this.noiseFloor * 3.2 + 0.025)
          : Math.max(0.024, this.noiseFloor * 2.4 + 0.012);
        const requiredFrames = isStrong ? 2 : 1;

        if (rms >= bargeInThreshold) {
          this.consecutiveSpeechFrames += 1;
          if (this.consecutiveSpeechFrames >= requiredFrames) {
            this.gateOpenUntilMs = nowMs + 220;
          }
        } else {
          this.consecutiveSpeechFrames = 0;
        }
        shouldTransmitAudio = nowMs <= this.gateOpenUntilMs;
      } else if (isStrong) {
        const strongOpenThreshold = Math.max(0.016, this.noiseFloor * 2.0 + 0.008);
        if (rms >= strongOpenThreshold) {
          this.gateOpenUntilMs = nowMs + 180;
        } else if (nowMs > this.gateOpenUntilMs) {
          const alpha = rms < this.noiseFloor ? 0.08 : 0.015;
          this.noiseFloor = Math.max(
            0.003,
            Math.min(0.055, this.noiseFloor * (1 - alpha) + rms * alpha)
          );
        }
        shouldTransmitAudio = nowMs <= this.gateOpenUntilMs;
      } else {
        // Standard mode while listening: keep noise floor updated passively, NEVER gate user speech!
        if (rms < this.noiseFloor * 1.5) {
          const alpha = rms < this.noiseFloor ? 0.08 : 0.02;
          this.noiseFloor = Math.max(
            0.003,
            Math.min(0.04, this.noiseFloor * (1 - alpha) + rms * alpha)
          );
        }
        shouldTransmitAudio = true;
      }

      // Throttle UI level updates to ~12 FPS (every 85ms)
      if (nowMs - this.lastInputEmitMs >= 85) {
        this.lastInputEmitMs = nowMs;
        this.callbacks.onInputLevel(shouldTransmitAudio ? Math.min(1, rms * 6.5) : 0);
      }

      const sampleRate = this.captureCtx?.sampleRate ?? 48000;
      let base64: string;

      if (shouldTransmitAudio) {
        const pcm16 = downsampleTo16k(inputData, sampleRate, 1);
        base64 = arrayBufferToBase64(pcm16.buffer as ArrayBuffer);
      } else {
        // Send clean digital silence when echo-guarded or noise-gated
        const targetSamples = Math.round(inputData.length / (sampleRate / 16000));
        if (this.cachedSilentLength !== targetSamples || !this.cachedSilentBase64) {
          this.cachedSilentLength = targetSamples;
          this.cachedSilentBase64 = createSilentPcm16Base64(targetSamples);
        }
        base64 = this.cachedSilentBase64;
      }

      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            mediaChunks: [
              {
                mimeType: 'audio/pcm;rate=16000',
                data: base64,
              },
            ],
          },
        })
      );
    };

    this.sourceNode.connect(this.highpassNode);
    this.highpassNode.connect(this.lowpassNode);
    this.lowpassNode.connect(this.processor);
    this.processor.connect(this.silentGainNode);
    this.silentGainNode.connect(this.captureCtx.destination);
  }

  private enqueuePcmPlayback(base64Data: string) {
    if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
      this.playbackCtx = new AudioContext({ sampleRate: 24000 });
      this.nextPlaybackTime = this.playbackCtx.currentTime;
    }
    if (this.playbackCtx.state === 'suspended') {
      this.playbackCtx.resume().catch(() => {});
    }

    const pcm16 = base64ToInt16Array(base64Data);
    if (pcm16.length === 0) return;

    const float32 = new Float32Array(pcm16.length);
    let sum = 0;
    for (let i = 0; i < pcm16.length; i++) {
      const sample = pcm16[i] / 32768;
      float32[i] = sample;
      sum += sample * sample;
    }

    // Throttle output level UI updates to ~12 FPS
    const nowMs = performance.now();
    if (nowMs - this.lastOutputEmitMs >= 85) {
      this.lastOutputEmitMs = nowMs;
      const rms = Math.sqrt(sum / Math.max(1, pcm16.length));
      this.callbacks.onOutputLevel(Math.min(1, rms * 5.2));
    }

    if (this.outputDecayTimer) window.clearTimeout(this.outputDecayTimer);
    this.outputDecayTimer = window.setTimeout(() => {
      if (this.activeSources.size === 0) {
        this.callbacks.onOutputLevel(0);
      }
    }, 350);

    if (this.speakingEndTimer) {
      window.clearTimeout(this.speakingEndTimer);
      this.speakingEndTimer = null;
    }

    const now = this.playbackCtx.currentTime;
    // Gemini streams audio 3x-5x faster than realtime, so a 30s turn legitimately queues
    // 25s+ ahead. Only reset on truly broken runaway clocks (> 120s).
    if (this.nextPlaybackTime - now > 120) {
      this.stopPlayback();
    }

    const audioBuffer = this.playbackCtx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = this.playbackCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.playbackCtx.destination);

    // Snappy 25ms lead-in for instant first-word playback; stitch seamlessly afterwards
    const leadIn = this.activeSources.size === 0 ? 0.025 : 0.012;
    const startAt = Math.max(now + leadIn, this.nextPlaybackTime);
    source.start(startAt);
    this.nextPlaybackTime = startAt + audioBuffer.duration;

    if (!this.isModelSpeaking) {
      this.isModelSpeaking = true;
      this.callbacks.onDuplexStateChange('speaking');
    }

    this.activeSources.add(source);
    source.onended = () => {
      source.disconnect();
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        // Brief 160ms grace window so minor network jitter doesn't flicker speaking->listening
        this.speakingEndTimer = window.setTimeout(() => {
          this.speakingEndTimer = null;
          if (this.activeSources.size === 0 && !this.intentionalDisconnect) {
            this.isModelSpeaking = false;
            this.callbacks.onOutputLevel(0);
            this.callbacks.onDuplexStateChange('listening');
          }
        }, 160);
      }
    };
  }

  public stopPlayback() {
    if (this.speakingEndTimer) {
      window.clearTimeout(this.speakingEndTimer);
      this.speakingEndTimer = null;
    }
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.playbackCtx) {
      this.nextPlaybackTime = this.playbackCtx.currentTime;
    }
    this.callbacks.onOutputLevel(0);
  }

  public sendTextMessage(text: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.stopPlayback();
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [
            {
              role: 'user',
              parts: [{ text }],
            },
          ],
          turnComplete: true,
        },
      })
    );
  }

  private cleanupAll() {
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.healthCheckTimer) {
      window.clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
    }
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }
    this.stopPlayback();
    if (this.outputDecayTimer) {
      window.clearTimeout(this.outputDecayTimer);
      this.outputDecayTimer = null;
    }
    if (this.processor) {
      this.processor.onaudioprocess = null;
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.silentGainNode) {
      this.silentGainNode.disconnect();
      this.silentGainNode = null;
    }
    if (this.lowpassNode) {
      this.lowpassNode.disconnect();
      this.lowpassNode = null;
    }
    if (this.highpassNode) {
      this.highpassNode.disconnect();
      this.highpassNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.captureCtx) {
      this.captureCtx.close().catch(() => {});
      this.captureCtx = null;
    }
    if (this.playbackCtx) {
      this.playbackCtx.close().catch(() => {});
      this.playbackCtx = null;
    }
    this.callbacks.onInputLevel(0);
    this.callbacks.onOutputLevel(0);
  }

  public disconnect() {
    this.intentionalDisconnect = true;
    this.isSetupDone = false;
    this.resumptionHandle = null;
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close(1000, 'User ended session');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.cleanupAll();
    this.pendingAssistantText = '';
    this.pendingUserText = '';
    this.isModelSpeaking = false;
    this.callbacks.onReconnecting?.(false);
  }
}
