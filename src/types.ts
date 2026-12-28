export type DifficultyLevel = 'HSK1' | 'HSK2' | 'HSK3' | 'HSK4' | 'HSK5' | 'HSK6';

export type ResponseLength = 'brief' | 'balanced' | 'detailed';

export type FeedbackTiming = 'immediate' | 'periodic' | 'end_of_session';

export type FeedbackLanguage = 'ja' | 'bilingual' | 'zh';

export type NoiseSuppressionMode = 'standard' | 'strong';

export type GeminiVoiceName = 'Aoede' | 'Kore' | 'Puck' | 'Charon' | 'Zephyr' | 'Fenrir';

export interface TeacherVoice {
  id: GeminiVoiceName;
  name: string;
  nameJa: string;
  title: string;
  accent: string;
  tone: string;
  description: string;
  avatarBg: string;
  accentColor: string;
  sampleLine: string;
  sampleLineJa: string;
  speechPitch: number;
  speechRate: number;
  gender: 'female' | 'male';
}

export interface TopicPreset {
  id: string;
  title: string;
  titleZh: string;
  category: 'travel' | 'work' | 'daily' | 'exam' | 'webpage' | 'custom';
  categoryLabel: string;
  description: string;
  suggestedLevel: DifficultyLevel;
  rolePrompt: string;
  openingLine: string;
  openingLineJa: string;
  sampleUserReplies: string[];
}

export interface TutorSettings {
  apiKey: string;
  liveModel: string;
  evalModel: string;
  difficulty: DifficultyLevel;
  responseLength: ResponseLength;
  feedbackEnabled: boolean;
  feedbackTiming: FeedbackTiming;
  feedbackLanguage: FeedbackLanguage;
  voice: GeminiVoiceName;
  selectedTopicId: string;
  customTopicTitle: string;
  customTopicScenario: string;
  webpageUrl: string;
  webpageTitle: string;
  webpageSummary: string;
  showPinyin: boolean;
  showJapaneseHint: boolean;
  noiseSuppression: NoiseSuppressionMode;
  autoSaveFeedback: boolean;
  demoVoiceOutput: boolean;
}

export interface CorrectionItem {
  id: string;
  original: string;
  improved: string;
  explanation: string;
  category: 'grammar' | 'false_friend' | 'pronunciation' | 'naturalness';
  timestamp: number;
  topicTitle?: string;
  saved?: boolean;
  frequency?: number;
  priorityTag?: string;
}

export interface TranscriptMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  jaHint?: string;
  timestamp: number;
  correction?: CorrectionItem;
  interrupted?: boolean;
}

export interface ScoreBreakdown {
  overall: number;
  pronunciationTone: number;
  fluency: number;
  grammar: number;
  naturalness: number;
  estimatedHsk: DifficultyLevel;
  summary: string;
  strengths: string[];
  improvements: string[];
}

export interface SavedSession {
  id: string;
  createdAt: number;
  durationSec: number;
  topicTitle: string;
  difficulty: DifficultyLevel;
  voice: GeminiVoiceName;
  feedbackTiming: FeedbackTiming;
  mode: 'live' | 'demo';
  messages: TranscriptMessage[];
  corrections: CorrectionItem[];
  score: ScoreBreakdown;
}

export interface GrammarRecord {
  id: string;
  original: string;
  improved: string;
  explanation: string;
  category: CorrectionItem['category'];
  topicTitle: string;
  occurrences: number;
  lastSeenAt: number;
  sessionId: string;
}

export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'error';

export type DuplexState = 'idle' | 'listening' | 'speaking' | 'interrupted' | 'thinking';
