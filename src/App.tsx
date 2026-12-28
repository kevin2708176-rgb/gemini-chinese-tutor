import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ConnectionState,
  CorrectionItem,
  DuplexState,
  GeminiVoiceName,
  GrammarRecord,
  SavedSession,
  TranscriptMessage,
  TutorSettings,
} from './types';
import {
  DIFFICULTY_OPTIONS,
  RESPONSE_LENGTH_OPTIONS,
  TEACHER_VOICES,
  TOPIC_PRESETS,
} from './data/presets';
import { GeminiLiveClient } from './services/geminiLive';
import {
  analyzeUserTurn,
  evaluateSession,
  generateDemoReply,
  translateToJapanese,
} from './services/evaluator';
import { toTonePinyin } from './services/pinyinHelper';
import { toSimplifiedChinese } from './services/chineseText';
import {
  deleteGrammarRecord,
  deleteSessionRecord,
  loadGrammarLog,
  loadSavedNotes,
  loadSavedSessions,
  loadSettings,
  recordSessionGrammarErrors,
  saveSessionRecord,
  saveSettings,
  toggleSavedNote,
} from './services/storage';
import { TeacherAvatar } from './components/TeacherAvatar';
import { TopicSceneBackdrop } from './components/TopicSceneBackdrop';
import { SettingsDrawer } from './components/SettingsDrawer';
import { TopicSelectorModal } from './components/TopicSelectorModal';
import { ScoreReportModal } from './components/ScoreReportModal';
import { SavedFeedbackDrawer } from './components/SavedFeedbackDrawer';
import {
  SlidersHorizontal,
  Compass,
  Bookmark,
  BookmarkCheck,
  Mic,
  MicOff,
  PhoneOff,
  Play,
  Send,
  Sparkles,
  Volume2,
  Award,
  Archive,
  AlertCircle,
  Loader2,
  Hand,
  Globe,
  Pencil,
  Trash2,
  Check,
  X,
  RefreshCw,
  Languages,
  ShieldCheck,
} from 'lucide-react';

const FEEDBACK_TIMING_LABELS: Record<TutorSettings['feedbackTiming'], string> = {
  immediate: '発話ごとに解説',
  periodic: '3ターンごとに復習',
  end_of_session: '終了後にまとめて復習',
};

const CATEGORY_LABELS: Record<CorrectionItem['category'], string> = {
  grammar: '文法・語順',
  false_friend: '日中偽友語',
  pronunciation: '発音・声調',
  naturalness: '自然な表現',
};

export function App() {
  const [settings, setSettings] = useState<TutorSettings>(() => loadSettings());
  const [connectionState, setConnectionState] = useState<ConnectionState>('idle');
  const [duplexState, setDuplexState] = useState<DuplexState>('idle');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);

  const [inputLevel, setInputLevel] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);

  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [interimUserText, setInterimUserText] = useState('');
  const [interimAssistantText, setInterimAssistantText] = useState('');
  const [sessionCorrections, setSessionCorrections] = useState<CorrectionItem[]>([]);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [textInput, setTextInput] = useState('');
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isDictating, setIsDictating] = useState(false);

  // Drawers & Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [topicModalOpen, setTopicModalOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveTab, setArchiveTab] = useState<'sessions' | 'grammar' | 'notes'>('sessions');
  const [activeReport, setActiveReport] = useState<SavedSession | null>(null);
  const [previewingVoice, setPreviewingVoice] = useState<GeminiVoiceName | null>(null);
  const [isReconnecting, setIsReconnecting] = useState(false);

  // Long-press message edit / delete state
  const [actionMsgId, setActionMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const holdTimerRef = useRef<number | null>(null);
  const holdStartPosRef = useRef<{ x: number; y: number } | null>(null);

  // Saved Archives
  const [savedSessions, setSavedSessions] = useState<SavedSession[]>(() => loadSavedSessions());
  const [savedNotes, setSavedNotes] = useState<CorrectionItem[]>(() => loadSavedNotes());
  const [grammarLog, setGrammarLog] = useState<GrammarRecord[]>(() => loadGrammarLog());
  const [lastRecordedGrammarCount, setLastRecordedGrammarCount] = useState(0);

  const liveClientRef = useRef<GeminiLiveClient | null>(null);
  const demoLevelTimerRef = useRef<number | null>(null);
  const demoReplyTimerRef = useRef<number | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const sessionStartRef = useRef<number>(Date.now());
  const activeModeRef = useRef<'live' | 'demo'>('demo');
  const sessionCorrectionsRef = useRef<CorrectionItem[]>([]);
  const settingsRef = useRef<TutorSettings>(settings);

  useEffect(() => {
    sessionCorrectionsRef.current = sessionCorrections;
  }, [sessionCorrections]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const isDemoMode = !settings.apiKey.trim();

  const currentTopic = useMemo(
    () => TOPIC_PRESETS.find((t) => t.id === settings.selectedTopicId) ?? TOPIC_PRESETS[0],
    [settings.selectedTopicId]
  );

  const activeTopicTitle =
    currentTopic.id === 'webpage'
      ? settings.webpageTitle.trim() || '中国語Web記事ディスカッション'
      : currentTopic.id === 'custom'
      ? settings.customTopicTitle.trim() || 'カスタムテーマ'
      : currentTopic.title;

  const currentTeacher = useMemo(
    () => TEACHER_VOICES.find((v) => v.id === settings.voice) ?? TEACHER_VOICES[0],
    [settings.voice]
  );

  const currentLengthOpt = useMemo(
    () =>
      RESPONSE_LENGTH_OPTIONS.find((r) => r.id === settings.responseLength) ??
      RESPONSE_LENGTH_OPTIONS[1],
    [settings.responseLength]
  );

  // Persist settings
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Auto-scroll transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, interimUserText, interimAssistantText]);

  // Session timer
  useEffect(() => {
    if (connectionState !== 'connected') return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [connectionState]);

  // Lazily translate missing Japanese hints when user turns on showJapaneseHint in Live mode
  useEffect(() => {
    if (!settings.showJapaneseHint || !settings.apiKey.trim()) return;
    const untranslated = messages.filter((m) => m.role === 'assistant' && !m.jaHint);
    if (untranslated.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const msg of untranslated.slice(-4)) {
        const ja = await translateToJapanese(msg.text, settings.apiKey, settings.evalModel);
        if (!cancelled && ja) {
          setMessages((prev) =>
            prev.map((m) => (m.id === msg.id ? { ...m, jaHint: ja } : m))
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [settings.showJapaneseHint, settings.apiKey, settings.evalModel, messages.length]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      liveClientRef.current?.disconnect();
      if (demoLevelTimerRef.current) window.clearInterval(demoLevelTimerRef.current);
      if (demoReplyTimerRef.current) window.clearTimeout(demoReplyTimerRef.current);
      window.speechSynthesis?.cancel();
    };
  }, []);

  const updateSettings = (patch: Partial<TutorSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    if (patch.noiseSuppression) {
      liveClientRef.current?.setNoiseSuppressionMode(patch.noiseSuppression);
    }
  };

  const speakWithBrowserTTS = (
    text: string,
    voiceId: GeminiVoiceName,
    onStart?: () => void,
    onEnd?: () => void
  ) => {
    if (!('speechSynthesis' in window)) {
      onEnd?.();
      return;
    }
    window.speechSynthesis.cancel();
    const teacher = TEACHER_VOICES.find((v) => v.id === voiceId) ?? TEACHER_VOICES[0];
    // Strip Japanese tip prefix for clean Mandarin zh-CN TTS
    const cleanText =
      text
        .replace(/💡[^。]+。/g, '')
        .replace(/✨[^：]+：/g, '')
        .trim() || text;
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = 'zh-CN';
    utter.pitch = teacher.speechPitch;
    utter.rate = teacher.speechRate;

    const voices = window.speechSynthesis.getVoices();
    const zhVoices = voices.filter((v) =>
      v.lang.toLowerCase().startsWith('zh-cn') || v.lang.toLowerCase().startsWith('zh_cn')
    );
    const anyZhVoices =
      zhVoices.length > 0
        ? zhVoices
        : voices.filter((v) => v.lang.toLowerCase().startsWith('zh'));

    if (anyZhVoices.length > 0) {
      const preferred =
        anyZhVoices.find((v) =>
          teacher.gender === 'female'
            ? /tingting|xiaoxiao|huihui|yaoyao|google 普通话|meijia|sinji/i.test(v.name)
            : /kangkang|yunxi|yunjian|danny|zhiwei/i.test(v.name)
        ) ?? anyZhVoices[0];
      utter.voice = preferred;
    }

    utter.onstart = () => onStart?.();
    utter.onend = () => onEnd?.();
    utter.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utter);
  };

  const handlePreviewVoice = (voiceId: GeminiVoiceName) => {
    const teacher = TEACHER_VOICES.find((v) => v.id === voiceId);
    if (!teacher) return;
    setPreviewingVoice(voiceId);
    speakWithBrowserTTS(
      teacher.sampleLine,
      voiceId,
      undefined,
      () => setPreviewingVoice(null)
    );
  };

  const stopDemoAudioSim = () => {
    if (demoLevelTimerRef.current) {
      window.clearInterval(demoLevelTimerRef.current);
      demoLevelTimerRef.current = null;
    }
    if (demoReplyTimerRef.current) {
      window.clearTimeout(demoReplyTimerRef.current);
      demoReplyTimerRef.current = null;
    }
    window.speechSynthesis?.cancel();
    setOutputLevel(0);
  };

  const simulateTeacherSpeaking = (replyText: string) => {
    stopDemoAudioSim();
    setDuplexState('speaking');

    const startWave = () => {
      if (demoLevelTimerRef.current) window.clearInterval(demoLevelTimerRef.current);
      demoLevelTimerRef.current = window.setInterval(() => {
        setOutputLevel(0.28 + Math.random() * 0.58);
      }, 110);
    };

    const finishSpeaking = () => {
      if (demoLevelTimerRef.current) {
        window.clearInterval(demoLevelTimerRef.current);
        demoLevelTimerRef.current = null;
      }
      setOutputLevel(0);
      setDuplexState('listening');
    };

    startWave();

    if (settingsRef.current.demoVoiceOutput && 'speechSynthesis' in window) {
      speakWithBrowserTTS(replyText, settingsRef.current.voice, undefined, finishSpeaking);
      demoReplyTimerRef.current = window.setTimeout(
        finishSpeaking,
        Math.min(12000, Math.max(3200, replyText.length * 140))
      );
    } else {
      demoReplyTimerRef.current = window.setTimeout(
        finishSpeaking,
        Math.min(6000, Math.max(2200, replyText.length * 95))
      );
    }
  };

  const startSession = async (forceDemo = false) => {
    setErrorBanner(null);
    setMessages([]);
    setSessionCorrections([]);
    setInterimUserText('');
    setInterimAssistantText('');
    setElapsedSec(0);
    setIsMuted(false);
    sessionStartRef.current = Date.now();

    const useDemo = forceDemo || !settings.apiKey.trim();
    activeModeRef.current = useDemo ? 'demo' : 'live';

    if (useDemo) {
      setConnectionState('connected');
      setDuplexState('listening');
      const opening =
        currentTopic.id === 'webpage'
          ? settings.webpageTitle
            ? `你好！我是${currentTeacher.name.split('（')[0]}。我刚看了「${settings.webpageTitle}」，你对这篇文章哪一部分最感兴趣？`
            : `你好！我是${currentTeacher.name.split('（')[0]}。你可以粘贴任何中文新闻链接或文章片段，我们一起用中文聊聊吧！`
          : currentTopic.id === 'custom'
          ? `你好！我是${currentTeacher.name.split('（')[0]}。我们现在开始练习「${activeTopicTitle}」，你随时可以开始说第一句话！`
          : currentTopic.openingLine;

      const openingJa =
        currentTopic.id === 'webpage'
          ? settings.webpageTitle
            ? `こんにちは！${currentTeacher.nameJa}です。「${settings.webpageTitle}」を読みました。この記事のどの部分に一番興味を持ちましたか？`
            : `こんにちは！${currentTeacher.nameJa}です。中国語ニュースのURLや本文を貼って、一緒に中国語で語り合いましょう！`
          : currentTopic.id === 'custom'
          ? `こんにちは！${currentTeacher.nameJa}です。「${activeTopicTitle}」の練習を始めましょう。いつでも最初の一言からどうぞ！`
          : currentTopic.openingLineJa;

      const openingMsg: TranscriptMessage = {
        id: `msg-${Date.now()}`,
        role: 'assistant',
        text: opening,
        jaHint: openingJa,
        timestamp: Date.now(),
      };
      setMessages([openingMsg]);
      simulateTeacherSpeaking(opening);
      return;
    }

    // Real Gemini Live API connection
    const client = new GeminiLiveClient({
      onConnectionChange: (state, err) => {
        setConnectionState(state);
        if (err) setErrorBanner(err);
      },
      onDuplexStateChange: (state) => setDuplexState(state),
      onReconnecting: (flag) => setIsReconnecting(flag),
      onInputLevel: (lvl) => setInputLevel(lvl),
      onOutputLevel: (lvl) => setOutputLevel(lvl),
      onInterrupted: () => {
        setInterimAssistantText('');
      },
      onUserTranscript: async (text, isFinal) => {
        if (!isFinal) {
          setInterimUserText(text);
          return;
        }
        setInterimUserText('');
        if (!text) return;
        const msgId = `user-${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          { id: msgId, role: 'user', text, timestamp: Date.now() },
        ]);

        if (settingsRef.current.feedbackEnabled) {
          const corr = await analyzeUserTurn(
            text,
            settingsRef.current,
            activeTopicTitle,
            sessionCorrectionsRef.current
          );
          if (corr) {
            setSessionCorrections((prev) => [...prev, corr]);
            setMessages((prev) =>
              prev.map((m) => (m.id === msgId ? { ...m, correction: corr } : m))
            );
          }
        }
      },
      onAssistantTranscript: async (text, isFinal) => {
        if (!isFinal) {
          setInterimAssistantText(text);
          return;
        }
        setInterimAssistantText('');
        if (!text) return;
        const aiMsgId = `ai-${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          { id: aiMsgId, role: 'assistant', text, timestamp: Date.now() },
        ]);

        if (settingsRef.current.showJapaneseHint && settingsRef.current.apiKey.trim()) {
          const ja = await translateToJapanese(
            text,
            settingsRef.current.apiKey,
            settingsRef.current.evalModel
          );
          if (ja) {
            setMessages((prev) =>
              prev.map((m) => (m.id === aiMsgId ? { ...m, jaHint: ja } : m))
            );
          }
        }
      },
    });

    liveClientRef.current = client;
    await client.connect(settings, currentTopic);
  };

  const handleInterrupt = () => {
    if (activeModeRef.current === 'live') {
      liveClientRef.current?.stopPlayback();
    } else {
      stopDemoAudioSim();
    }
    setDuplexState('interrupted');
    window.setTimeout(() => {
      setDuplexState('listening');
    }, 550);
  };

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    liveClientRef.current?.setMuted(next);
  };

  const handleSendUserUtterance = async (rawText: string) => {
    const text = toSimplifiedChinese(rawText.trim());
    if (!text) return;
    setTextInput('');

    if (connectionState !== 'connected') {
      await startSession(isDemoMode);
    }

    if (duplexState === 'speaking') {
      handleInterrupt();
    }

    if (activeModeRef.current === 'live') {
      const msgId = `user-${Date.now()}`;
      setMessages((prev) => [...prev, { id: msgId, role: 'user', text, timestamp: Date.now() }]);
      liveClientRef.current?.sendTextMessage(text);
      if (settings.feedbackEnabled) {
        const corr = await analyzeUserTurn(
          text,
          settings,
          activeTopicTitle,
          sessionCorrectionsRef.current
        );
        if (corr) {
          setSessionCorrections((prev) => [...prev, corr]);
          setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, correction: corr } : m))
          );
        }
      }
      return;
    }

    // Demo Mode full interactive loop
    const userTurnCount = messages.filter((m) => m.role === 'user').length;
    const msgId = `user-${Date.now()}`;
    setMessages((prev) => [...prev, { id: msgId, role: 'user', text, timestamp: Date.now() }]);
    setDuplexState('thinking');

    const corr = settings.feedbackEnabled
      ? await analyzeUserTurn(text, settings, activeTopicTitle, sessionCorrectionsRef.current)
      : null;

    if (corr) {
      setSessionCorrections((prev) => [...prev, corr]);
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, correction: corr } : m))
      );
    }

    window.setTimeout(() => {
      const reply = generateDemoReply(text, userTurnCount, settings, currentTopic, corr);
      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          role: 'assistant',
          text: reply.text,
          jaHint: reply.jaHint,
          timestamp: Date.now(),
        },
      ]);
      simulateTeacherSpeaking(reply.text);
    }, 520);
  };

  const handleBrowserDictation = () => {
    const SpeechRec =
      (window as unknown as {
        SpeechRecognition?: new () => SpeechRecognition;
        webkitSpeechRecognition?: new () => SpeechRecognition;
      }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognition })
        .webkitSpeechRecognition;

    if (!SpeechRec) {
      setErrorBanner(
        'このブラウザは音声認識に対応していません。テキスト入力または Gemini Live API キーを設定してご利用ください。'
      );
      return;
    }

    if (duplexState === 'speaking') {
      handleInterrupt();
    }

    const rec = new SpeechRec();
    rec.lang = 'zh-CN';
    rec.interimResults = true;
    rec.continuous = false;

    setIsDictating(true);
    setInputLevel(0.45);

    rec.onresult = (ev: SpeechRecognitionEvent) => {
      let transcript = '';
      for (let i = 0; i < ev.results.length; i++) {
        transcript += ev.results[i][0].transcript;
      }
      setInterimUserText(toSimplifiedChinese(transcript));
      if (ev.results[ev.results.length - 1].isFinal) {
        setInterimUserText('');
        setIsDictating(false);
        setInputLevel(0);
        handleSendUserUtterance(toSimplifiedChinese(transcript));
      }
    };

    rec.onerror = () => {
      setIsDictating(false);
      setInputLevel(0);
      setInterimUserText('');
    };

    rec.onend = () => {
      setIsDictating(false);
      setInputLevel(0);
    };

    rec.start();
  };

  const handleEndAndScore = async () => {
    liveClientRef.current?.disconnect();
    stopDemoAudioSim();
    setConnectionState('idle');
    setDuplexState('idle');

    const userTurns = messages.filter((m) => m.role === 'user');
    if (userTurns.length === 0) {
      return;
    }

    setIsEvaluating(true);
    try {
      const { score, topCorrections } = await evaluateSession(
        messages,
        sessionCorrectionsRef.current,
        settings,
        activeTopicTitle
      );

      const report: SavedSession = {
        id: `session-${Date.now()}`,
        createdAt: Date.now(),
        durationSec: Math.max(10, Math.round((Date.now() - sessionStartRef.current) / 1000)),
        topicTitle: activeTopicTitle,
        difficulty: settings.difficulty,
        voice: settings.voice,
        feedbackTiming: settings.feedbackTiming,
        mode: activeModeRef.current,
        messages,
        corrections: topCorrections,
        score,
      };

      if (settings.autoSaveFeedback) {
        const updated = saveSessionRecord(report);
        setSavedSessions(updated);
      }

      const { all: updatedGrammar, addedCount } = recordSessionGrammarErrors(
        topCorrections,
        activeTopicTitle,
        report.id
      );
      setGrammarLog(updatedGrammar);
      setLastRecordedGrammarCount(addedCount);

      setActiveReport(report);
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleDeleteGrammarRecord = (recordId: string) => {
    const updated = deleteGrammarRecord(recordId);
    setGrammarLog(updated);
  };

  // Long-press handlers for user message bubbles (450ms hold, >10px drag cancel, desktop right-click)
  const clearHoldTimer = () => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartPosRef.current = null;
  };

  const handleBubblePointerDown = (
    msgId: string,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (editingMsgId === msgId) return;
    clearHoldTimer();
    holdStartPosRef.current = { x: e.clientX, y: e.clientY };
    holdTimerRef.current = window.setTimeout(() => {
      setActionMsgId(msgId);
      holdTimerRef.current = null;
    }, 450);
  };

  const handleBubblePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!holdStartPosRef.current || !holdTimerRef.current) return;
    const dx = Math.abs(e.clientX - holdStartPosRef.current.x);
    const dy = Math.abs(e.clientY - holdStartPosRef.current.y);
    if (dx > 10 || dy > 10) {
      clearHoldTimer();
    }
  };

  const handleStartEditMessage = (msg: TranscriptMessage) => {
    setActionMsgId(null);
    setEditingMsgId(msg.id);
    setEditingText(msg.text);
  };

  const handleDeleteMessage = (msgId: string) => {
    const target = messages.find((m) => m.id === msgId);
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
    if (target?.correction) {
      setSessionCorrections((prev) =>
        prev.filter((c) => c.id !== target.correction?.id)
      );
    }
    setActionMsgId(null);
    if (editingMsgId === msgId) {
      setEditingMsgId(null);
      setEditingText('');
    }
  };

  const handleSaveEditedMessage = async (msgId: string) => {
    const nextText = toSimplifiedChinese(editingText.trim());
    if (!nextText) {
      handleDeleteMessage(msgId);
      return;
    }

    const oldMsg = messages.find((m) => m.id === msgId);
    const oldCorrId = oldMsg?.correction?.id;

    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, text: nextText, correction: undefined } : m))
    );
    if (oldCorrId) {
      setSessionCorrections((prev) => prev.filter((c) => c.id !== oldCorrId));
    }
    setEditingMsgId(null);
    setEditingText('');

    if (settings.feedbackEnabled) {
      const remainingCorrs = sessionCorrectionsRef.current.filter((c) => c.id !== oldCorrId);
      const newCorr = await analyzeUserTurn(nextText, settings, activeTopicTitle, remainingCorrs);
      if (newCorr) {
        setSessionCorrections((prev) => [...prev, newCorr]);
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, correction: newCorr } : m))
        );
      }
    }
  };

  const handleToggleNote = (item: CorrectionItem) => {
    const updated = toggleSavedNote({ ...item, topicTitle: item.topicTitle || activeTopicTitle });
    setSavedNotes(updated);
  };

  const handleSaveSession = (session: SavedSession) => {
    const updated = saveSessionRecord(session);
    setSavedSessions(updated);
  };

  const handleDeleteSession = (id: string) => {
    const updated = deleteSessionRecord(id);
    setSavedSessions(updated);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const userTurnCount = messages.filter((m) => m.role === 'user').length;
  const shouldShowInlineFeedback =
    settings.feedbackEnabled && settings.feedbackTiming !== 'end_of_session';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-rose-600 to-amber-500 text-white shadow-sm shadow-rose-500/20">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-slate-900">
                  HuaLive
                </h1>
                <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-600 border border-rose-100">
                  中国語 Live
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-slate-500">
                日本語ネイティブ向け フルデュプレックス中国語会話チューター
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`hidden md:inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                isDemoMode
                  ? 'border-amber-200 bg-amber-50/80 text-amber-800 hover:bg-amber-100/70'
                  : 'border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100/70'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isDemoMode ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
              />
              <span>{isDemoMode ? 'デモモード · APIキー設定' : 'Gemini Live API 準備完了'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setArchiveTab('sessions');
                setArchiveOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 cursor-pointer"
            >
              <Archive className="h-4 w-4 text-rose-500" />
              <span className="hidden sm:inline">学習記録</span>
              <span className="rounded-full bg-slate-100 px-1.5 py-0.2 text-[10px] font-bold text-slate-600">
                {savedSessions.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>設定</span>
            </button>
          </div>
        </div>
      </header>

      {/* Quick Config Ribbon — Horizontally scrollable on mobile, wraps cleanly on iPad/Desktop */}
      <div className="border-b border-slate-200/60 bg-white/60">
        <div className="mx-auto flex max-w-6xl flex-nowrap sm:flex-wrap items-center gap-2 overflow-x-auto no-scrollbar px-4 py-2.5 sm:px-6 text-xs">
          <button
            type="button"
            onClick={() => setTopicModalOpen(true)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50/70 px-3 py-1 font-semibold text-rose-700 hover:bg-rose-100/70 transition cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5" />
            <span className="max-w-[170px] truncate">テーマ：{activeTopicTitle}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              updateSettings({ selectedTopicId: 'webpage' });
              setTopicModalOpen(true);
            }}
            className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-3 py-1 font-medium transition cursor-pointer ${
              currentTopic.id === 'webpage'
                ? 'border-sky-300 bg-sky-50 text-sky-700 font-semibold'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Globe className="h-3.5 w-3.5 text-sky-500" />
            <span>Web記事議論</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="shrink-0 inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            <span className="text-slate-400">レベル</span>
            <span className="font-bold text-slate-900">
              {DIFFICULTY_OPTIONS.find((d) => d.id === settings.difficulty)?.label}
            </span>
          </button>

          <button
            type="button"
            onClick={() => updateSettings({ showPinyin: !settings.showPinyin })}
            className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-3 py-1 font-semibold transition cursor-pointer ${
              settings.showPinyin
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
            }`}
          >
            <Languages className="h-3.5 w-3.5" />
            <span>ピンイン {settings.showPinyin ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              updateSettings({
                noiseSuppression: settings.noiseSuppression === 'strong' ? 'standard' : 'strong',
              })
            }
            className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-3 py-1 font-semibold transition cursor-pointer ${
              settings.noiseSuppression === 'strong'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
            title="カフェや電車内など騒がしい場所では「強力」に切り替えてください"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            <span>騒音対策：{settings.noiseSuppression === 'strong' ? '強力' : '標準'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="shrink-0 inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            <span className="text-slate-400">返答</span>
            <span className="font-semibold text-slate-800">{currentLengthOpt.label}</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="shrink-0 inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5 text-rose-500" />
            <span>
              {currentTeacher.nameJa}（{currentTeacher.accent}）
            </span>
          </button>
        </div>
      </div>

      {/* Error Alert Banner */}
      {errorBanner && (
        <div className="mx-auto mt-3 w-full max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
              <span>{errorBanner}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => startSession(true)}
                className="rounded-lg bg-white px-3 py-1 font-semibold text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer"
              >
                デモモードで体験する
              </button>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="text-rose-400 hover:text-rose-600 cursor-pointer"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace — Responsive split for iPad (md:) & Desktop (lg:), bottom-docked on Mobile */}
      <main className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-4 sm:gap-6 px-3 sm:px-6 py-4 sm:py-6 pb-24 md:pb-6 md:grid-cols-12">
        {/* Left/Center Voice & Avatar Stage */}
        <section className="relative overflow-hidden flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-xs md:col-span-6 lg:col-span-7">
          {currentTopic.id !== 'webpage' && (
            <TopicSceneBackdrop topicId={currentTopic.id} />
          )}

          {/* Top Stage Info */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-600">
                {currentTopic.categoryLabel}
              </span>
              <h2 className="truncate text-base sm:text-lg font-bold text-slate-900">
                {activeTopicTitle}
              </h2>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 text-xs font-mono text-slate-500">
              {isReconnecting && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-amber-200 px-2 py-1 font-sans text-[11px] font-semibold text-amber-700">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  <span>自動再接続中</span>
                </span>
              )}
              <span className="rounded-lg bg-white/85 border border-slate-200/70 px-2.5 py-1 font-semibold text-slate-700 backdrop-blur-xs">
                {formatTimer(elapsedSec)}
              </span>
              <span className="rounded-lg bg-white/85 border border-slate-200/70 px-2.5 py-1 backdrop-blur-xs font-sans">
                {userTurnCount} ターン
              </span>
            </div>
          </div>

          {/* Webpage Preview Card */}
          {currentTopic.id === 'webpage' && (
            <div className="relative z-10 mt-3">
              <TopicSceneBackdrop
                topicId="webpage"
                webpageUrl={settings.webpageUrl}
                webpageTitle={settings.webpageTitle}
                webpageSummary={settings.webpageSummary}
                onEditWebpage={() => setTopicModalOpen(true)}
              />
            </div>
          )}

          {/* Animated Expressive Teacher Avatar */}
          <TeacherAvatar
            teacher={currentTeacher}
            connectionState={connectionState}
            duplexState={duplexState}
            inputLevel={inputLevel}
            outputLevel={outputLevel}
            isDemoMode={activeModeRef.current === 'demo' || isDemoMode}
            isMuted={isMuted}
            onInterrupt={handleInterrupt}
          />

          {/* Primary Call Controls (Desktop & iPad; Mobile uses fixed bottom dock) */}
          <div className="relative z-10 mt-4 hidden md:flex flex-col items-center gap-3">
            {connectionState !== 'connected' ? (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={connectionState === 'connecting'}
                  onClick={() => startSession(false)}
                  className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-rose-600 to-amber-500 px-7 py-3.5 text-sm font-bold text-white shadow-lg shadow-rose-500/25 transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
                >
                  {connectionState === 'connecting' ? (
                    <>
                      <Loader2 className="h-4.5 w-4.5 animate-spin" />
                      <span>Gemini Live に接続中...</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      <span>
                        {isDemoMode ? '中国語デモ会話をスタート' : 'Gemini Live 音声通話を開始'}
                      </span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setTopicModalOpen(true)}
                  className="rounded-full border border-slate-200 bg-white px-4 py-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  テーマを変更
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-3">
                {activeModeRef.current === 'live' ? (
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    className={`inline-flex items-center gap-2 rounded-full border px-4 py-3 text-xs font-semibold transition cursor-pointer ${
                      isMuted
                        ? 'border-rose-200 bg-rose-50 text-rose-700'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {isMuted ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4 text-emerald-600" />
                    )}
                    <span>{isMuted ? 'ミュート中' : 'マイクON'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleBrowserDictation}
                    className={`inline-flex items-center gap-2 rounded-full border px-4 py-3 text-xs font-semibold transition cursor-pointer ${
                      isDictating
                        ? 'border-emerald-400 bg-emerald-50 text-emerald-700 animate-pulse'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Mic className="h-4 w-4 text-emerald-600" />
                    <span>{isDictating ? '中国語を聞き取り中...' : 'クリックして中国語で話す'}</span>
                  </button>
                )}

                {duplexState === 'speaking' && (
                  <button
                    type="button"
                    onClick={handleInterrupt}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-700 hover:bg-amber-100 cursor-pointer"
                  >
                    <Hand className="h-4 w-4" />
                    <span>割り込んで話す</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isEvaluating}
                  onClick={handleEndAndScore}
                  className="inline-flex items-center gap-2 rounded-full bg-rose-600 px-5 py-3 text-xs font-bold text-white shadow-md shadow-rose-500/20 transition hover:bg-rose-700 cursor-pointer"
                >
                  {isEvaluating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>4軸スコアを作成中...</span>
                    </>
                  ) : (
                    <>
                      <PhoneOff className="h-4 w-4" />
                      <span>{userTurnCount > 0 ? '終了してスコアを見る' : '通話を終了'}</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-slate-400 pt-1">
              <span>いつでも割り込み発話 OK (Barge-in)</span>
              <span>·</span>
              <span>検出フィードバック {sessionCorrections.length} 件</span>
              {userTurnCount > 0 && connectionState === 'idle' && (
                <>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={handleEndAndScore}
                    className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:underline cursor-pointer"
                  >
                    <Award className="h-3 w-3" />
                    <span>今回のスコアを見る</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Right Live Subtitles & Feedback Panel */}
        <section className="flex h-[480px] md:h-auto md:max-h-[680px] flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-xs md:col-span-6 lg:col-span-5">
          {/* Panel Header with One-Tap Pinyin & Japanese Hint Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">リアルタイム字幕＆解説</h3>
              <p className="text-[11px] text-slate-500">
                {settings.feedbackEnabled
                  ? `${FEEDBACK_TIMING_LABELS[settings.feedbackTiming]} · 自分の発言を長押しで修正/削除`
                  : '没入モード · 自分の発言を長押しで修正/削除'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => updateSettings({ showPinyin: !settings.showPinyin })}
                className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                  settings.showPinyin
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                }`}
                title="ピンイン（声調付き）の表示切替"
              >
                ピンイン
              </button>
              <button
                type="button"
                onClick={() => updateSettings({ showJapaneseHint: !settings.showJapaneseHint })}
                className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                  settings.showJapaneseHint
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                }`}
                title="日本語訳ヒントの表示切替"
              >
                日本語訳
              </button>
            </div>
          </div>

          {/* Messages Scroll Area */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center px-4">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
                  <Sparkles className="h-6 w-6" />
                </div>
                <p className="text-sm font-semibold text-slate-700">
                  「{activeTopicTitle}」の準備OK
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  「中国語デモ会話をスタート」を押すか、下のフレーズ例をタップすると、ピンイン付き字幕と日本語フィードバックをすぐ体験できます。
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                const corr = msg.correction;
                const isBookmarked =
                  corr &&
                  savedNotes.some((n) => n.id === corr.id || n.original === corr.original);
                const isEditing = editingMsgId === msg.id;
                const isActionOpen = actionMsgId === msg.id;
                const assistantPinyin = !isUser && settings.showPinyin ? toTonePinyin(msg.text) : '';
                const corrPinyin = corr ? toTonePinyin(corr.improved) : '';

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    {isEditing ? (
                      <div className="w-[92%] rounded-2xl border border-rose-300 bg-rose-50/40 p-2.5 space-y-2">
                        <textarea
                          rows={2}
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          autoFocus
                          className="w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm text-slate-900 font-zh focus:border-rose-400 focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsgId(null);
                              setEditingText('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>キャンセル</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEditedMessage(msg.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>修正を保存</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        onPointerDown={
                          isUser ? (e) => handleBubblePointerDown(msg.id, e) : undefined
                        }
                        onPointerMove={isUser ? handleBubblePointerMove : undefined}
                        onPointerUp={isUser ? clearHoldTimer : undefined}
                        onPointerCancel={isUser ? clearHoldTimer : undefined}
                        onPointerLeave={isUser ? clearHoldTimer : undefined}
                        onContextMenu={
                          isUser
                            ? (e) => {
                                e.preventDefault();
                                setActionMsgId((prev) => (prev === msg.id ? null : msg.id));
                              }
                            : undefined
                        }
                        title={isUser ? '長押しまたは右クリックで修正・削除' : undefined}
                        className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed select-none transition font-zh ${
                          isUser
                            ? `bg-slate-900 text-white rounded-br-sm cursor-pointer active:scale-[0.98] ${
                                isActionOpen ? 'ring-2 ring-rose-400 ring-offset-2' : ''
                              }`
                            : 'bg-slate-100 text-slate-800 rounded-bl-sm select-text'
                        }`}
                      >
                        <div>{msg.text}</div>
                        {assistantPinyin && (
                          <div className="mt-1.5 border-t border-slate-200/80 pt-1.5 font-sans text-[11.5px] leading-snug font-medium text-rose-700/90">
                            {assistantPinyin}
                          </div>
                        )}
                        {!isUser && settings.showJapaneseHint && msg.jaHint && (
                          <div className="mt-1 font-sans text-[11px] leading-relaxed text-slate-500">
                            🇯🇵 {msg.jaHint}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Long-Press Action Menu for User Bubble */}
                    {isUser && isActionOpen && !isEditing && (
                      <div className="mt-1.5 flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 py-1 shadow-sm">
                        <button
                          type="button"
                          onClick={() => handleStartEditMessage(msg)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>テキスト修正</span>
                        </button>
                        <span className="h-3.5 w-px bg-slate-200" />
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(msg.id)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>削除</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActionMsgId(null)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
                          title="閉じる"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Inline Feedback Card */}
                    {isUser && corr && shouldShowInlineFeedback && (
                      <div className="mt-1.5 w-[92%] rounded-2xl border border-amber-200/80 bg-amber-50/70 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-amber-800">
                            ✨ {CATEGORY_LABELS[corr.category]}アドバイス
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleNote(corr)}
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                              isBookmarked
                                ? 'bg-amber-200/70 text-amber-900'
                                : 'text-amber-700 hover:bg-amber-100'
                            }`}
                          >
                            {isBookmarked ? (
                              <>
                                <BookmarkCheck className="h-3 w-3" />
                                <span>保存済み</span>
                              </>
                            ) : (
                              <>
                                <Bookmark className="h-3 w-3" />
                                <span>保存</span>
                              </>
                            )}
                          </button>
                        </div>
                        <p className="mt-1 font-semibold text-emerald-800 font-zh">→ {corr.improved}</p>
                        {corrPinyin && (
                          <p className="text-[11px] font-medium text-emerald-700/80">{corrPinyin}</p>
                        )}
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                          {corr.explanation}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Interim Streaming Transcripts */}
            {interimUserText && (
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900/60 px-3.5 py-2 text-sm text-white/90 italic font-zh">
                  {interimUserText}...
                </div>
              </div>
            )}
            {interimAssistantText && (
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-2xl rounded-bl-sm bg-rose-50 px-3.5 py-2 text-sm text-rose-950 font-zh">
                  <div>{interimAssistantText}</div>
                  {settings.showPinyin && toTonePinyin(interimAssistantText) && (
                    <div className="mt-1 font-sans text-[11px] text-rose-600/85">
                      {toTonePinyin(interimAssistantText)}
                    </div>
                  )}
                </div>
              </div>
            )}

            {settings.feedbackEnabled &&
              settings.feedbackTiming === 'end_of_session' &&
              sessionCorrections.length > 0 && (
                <div className="rounded-xl bg-slate-50 px-3 py-2 text-center text-[11px] text-slate-500">
                  {sessionCorrections.length} 件のポイントを記録中。「終了してスコアを見る」でまとめて復習できます
                </div>
              )}

            <div ref={transcriptEndRef} />
          </div>

          {/* Quick Sample Replies */}
          <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              フレーズ例（タップですぐ会話＆添削テスト）
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {currentTopic.sampleUserReplies.map((sample, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendUserUtterance(sample)}
                  className="shrink-0 max-w-[250px] truncate rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600 font-zh transition hover:border-rose-300 hover:text-rose-700 cursor-pointer"
                  title={sample}
                >
                  「{sample}」
                </button>
              ))}
            </div>
          </div>

          {/* Text Input Fallback / Interrupt Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendUserUtterance(textInput);
            }}
            className="flex items-center gap-2 border-t border-slate-100 bg-white px-3.5 py-3"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="中国語（または日本語で質問）を入力して送信..."
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-800 font-zh placeholder:font-sans placeholder:text-slate-400 focus:border-rose-400 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!textInput.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white transition hover:bg-rose-700 disabled:opacity-40 cursor-pointer"
              title="送信"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </section>
      </main>

      {/* Mobile Fixed One-Hand Bottom Voice Dock */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white/95 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
        {connectionState !== 'connected' ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={connectionState === 'connecting'}
              onClick={() => startSession(false)}
              className="flex flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-rose-600 to-amber-500 py-3 text-sm font-bold text-white shadow-md shadow-rose-500/20 disabled:opacity-60"
            >
              {connectionState === 'connecting' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>接続中...</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  <span>{isDemoMode ? 'デモ会話を開始' : 'Live 通話を開始'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTopicModalOpen(true)}
              className="rounded-full border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-700"
            >
              テーマ
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            {activeModeRef.current === 'live' ? (
              <button
                type="button"
                onClick={handleToggleMute}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-full border py-3 text-xs font-semibold ${
                  isMuted
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                {isMuted ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4 text-emerald-600" />
                )}
                <span>{isMuted ? 'ミュート' : 'マイクON'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleBrowserDictation}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-full border py-3 text-xs font-semibold ${
                  isDictating
                    ? 'border-emerald-400 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <Mic className="h-4 w-4 text-emerald-600" />
                <span>{isDictating ? '聞き取り中...' : '中国語で話す'}</span>
              </button>
            )}

            {duplexState === 'speaking' && (
              <button
                type="button"
                onClick={handleInterrupt}
                className="flex items-center justify-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-700"
              >
                <Hand className="h-4 w-4" />
                <span>割込み</span>
              </button>
            )}

            <button
              type="button"
              disabled={isEvaluating}
              onClick={handleEndAndScore}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-rose-600 py-3 text-xs font-bold text-white"
            >
              {isEvaluating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <PhoneOff className="h-4 w-4" />
              )}
              <span>{userTurnCount > 0 ? '終了＆採点' : '終了'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Modals & Drawers */}
      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={updateSettings}
        onPreviewVoice={handlePreviewVoice}
        previewingVoice={previewingVoice}
      />

      <TopicSelectorModal
        open={topicModalOpen}
        onClose={() => setTopicModalOpen(false)}
        settings={settings}
        onSelectTopic={(topicId) => updateSettings({ selectedTopicId: topicId })}
        onUpdateCustom={updateSettings}
      />

      <ScoreReportModal
        session={activeReport}
        onClose={() => setActiveReport(null)}
        savedNotes={savedNotes}
        onToggleSaveNote={handleToggleNote}
        isSavedToHistory={
          !!activeReport && savedSessions.some((s) => s.id === activeReport.id)
        }
        onSaveSession={handleSaveSession}
        autoRecordedGrammarCount={lastRecordedGrammarCount}
        onOpenGrammarNotebook={() => {
          setActiveReport(null);
          setArchiveTab('grammar');
          setArchiveOpen(true);
        }}
      />

      <SavedFeedbackDrawer
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        sessions={savedSessions}
        savedNotes={savedNotes}
        grammarLog={grammarLog}
        initialTab={archiveTab}
        onOpenSession={(s) => {
          setArchiveOpen(false);
          setLastRecordedGrammarCount(0);
          setActiveReport(s);
        }}
        onDeleteSession={handleDeleteSession}
        onDeleteGrammarRecord={handleDeleteGrammarRecord}
        onRemoveNote={handleToggleNote}
      />
    </div>
  );
}

export default App;
