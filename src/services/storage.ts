import { CorrectionItem, GrammarRecord, SavedSession, TutorSettings } from '../types';
import { DEFAULT_SETTINGS } from '../data/presets';

const SETTINGS_KEY = 'hualive_settings_v1';
const SESSIONS_KEY = 'hualive_sessions_v1';
const SAVED_NOTES_KEY = 'hualive_saved_notes_v1';
const GRAMMAR_LOG_KEY = 'hualive_grammar_log_v1';

export function loadSettings(): TutorSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: TutorSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function loadSavedSessions(): SavedSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return SEED_SESSIONS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : SEED_SESSIONS;
  } catch {
    return SEED_SESSIONS;
  }
}

export function saveSessionRecord(session: SavedSession): SavedSession[] {
  const existing = loadSavedSessions();
  const updated = [session, ...existing.filter((s) => s.id !== session.id)];
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export function deleteSessionRecord(sessionId: string): SavedSession[] {
  const existing = loadSavedSessions();
  const updated = existing.filter((s) => s.id !== sessionId);
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export function loadSavedNotes(): CorrectionItem[] {
  try {
    const raw = localStorage.getItem(SAVED_NOTES_KEY);
    if (!raw) return SEED_NOTES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : SEED_NOTES;
  } catch {
    return SEED_NOTES;
  }
}

export function toggleSavedNote(item: CorrectionItem): CorrectionItem[] {
  const existing = loadSavedNotes();
  const exists = existing.some((n) => n.id === item.id || n.original === item.original);
  const updated = exists
    ? existing.filter((n) => n.id !== item.id && n.original !== item.original)
    : [{ ...item, saved: true }, ...existing];
  try {
    localStorage.setItem(SAVED_NOTES_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export function loadGrammarLog(): GrammarRecord[] {
  try {
    const raw = localStorage.getItem(GRAMMAR_LOG_KEY);
    if (!raw) return SEED_GRAMMAR_LOG;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : SEED_GRAMMAR_LOG;
  } catch {
    return SEED_GRAMMAR_LOG;
  }
}

/**
 * Automatically archives grammar & Sino-Japanese false-friend errors into the dedicated notebook,
 * accumulating cross-session occurrence counts.
 */
export function recordSessionGrammarErrors(
  corrections: CorrectionItem[],
  topicTitle: string,
  sessionId: string
): { all: GrammarRecord[]; addedCount: number } {
  const grammarItems = corrections.filter(
    (c) => c.category === 'grammar' || c.category === 'false_friend'
  );
  const existing = loadGrammarLog();
  if (grammarItems.length === 0) {
    return { all: existing, addedCount: 0 };
  }

  const next = [...existing];
  let addedCount = 0;

  for (const item of grammarItems) {
    const key = item.explanation.slice(0, 22).toLowerCase();
    const matchIdx = next.findIndex(
      (g) =>
        g.explanation.slice(0, 22).toLowerCase() === key ||
        g.original.toLowerCase() === item.original.toLowerCase()
    );

    if (matchIdx >= 0) {
      next[matchIdx] = {
        ...next[matchIdx],
        original: item.original,
        improved: item.improved,
        explanation: item.explanation,
        category: item.category,
        topicTitle,
        sessionId,
        lastSeenAt: Date.now(),
        occurrences: next[matchIdx].occurrences + (item.frequency || 1),
      };
      addedCount += 1;
    } else {
      next.unshift({
        id: `gram-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        original: item.original,
        improved: item.improved,
        explanation: item.explanation,
        category: item.category,
        topicTitle,
        occurrences: item.frequency || 1,
        lastSeenAt: Date.now(),
        sessionId,
      });
      addedCount += 1;
    }
  }

  next.sort((a, b) => b.lastSeenAt - a.lastSeenAt);

  try {
    localStorage.setItem(GRAMMAR_LOG_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return { all: next, addedCount };
}

export function deleteGrammarRecord(recordId: string): GrammarRecord[] {
  const existing = loadGrammarLog();
  const updated = existing.filter((g) => g.id !== recordId);
  try {
    localStorage.setItem(GRAMMAR_LOG_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export function exportGrammarLogMarkdown(records: GrammarRecord[]): string {
  const lines = [
    '# HuaLive（華ライブ）中国語文法・偽友語ミスノート',
    '',
    `記録件数: **${records.length} 件**`,
    '',
    ...records.map(
      (r, idx) =>
        `${idx + 1}. **元の発話**: ${r.original}\n   - **自然な表現**: ${r.improved}\n   - **解説**: ${r.explanation}\n   - **累計回数**: ${r.occurrences} 回 | **シーン**: ${r.topicTitle} | **最終日**: ${new Date(
          r.lastSeenAt
        ).toLocaleDateString('ja-JP')}`
    ),
  ];
  return lines.join('\n');
}

export function exportSessionMarkdown(session: SavedSession): string {
  const dateStr = new Date(session.createdAt).toLocaleString('ja-JP');
  const lines = [
    `# HuaLive 中国語会話ふりかえりレポート — ${session.topicTitle}`,
    '',
    `- **練習日時**: ${dateStr}`,
    `- **設定レベル**: ${session.difficulty} | **推定レベル**: ${session.score.estimatedHsk}`,
    `- **総合スコア**: **${session.score.overall} / 100**`,
    `  - 発音・声調: ${session.score.pronunciationTone} | 流暢さ: ${session.score.fluency} | 文法: ${session.score.grammar} | 自然な表現: ${session.score.naturalness}`,
    '',
    `## AI 総評`,
    session.score.summary,
    '',
    `## 良かったポイント`,
    ...session.score.strengths.map((s) => `- ${s}`),
    '',
    `## 次回へのアドバイス`,
    ...session.score.improvements.map((s) => `- ${s}`),
    '',
    `## 厳選フィードバック (${session.corrections.length} 件)`,
    ...(session.corrections.length === 0
      ? ['- 大きな文法ミスはありませんでした。素晴らしい会話でした！']
      : session.corrections.map(
          (c, i) =>
            `${i + 1}. **元の発話**: ${c.original}\n   - **自然な表現**: ${c.improved}\n   - **解説**: ${c.explanation}`
        )),
    '',
    `## 会話ログ`,
    ...session.messages
      .filter((m) => m.role !== 'system')
      .map((m) => `- **${m.role === 'user' ? 'あなた' : '先生'}**: ${m.text}`),
  ];
  return lines.join('\n');
}

const SEED_GRAMMAR_LOG: GrammarRecord[] = [
  {
    id: 'seed-gram-1',
    original: '我最近每天都勉強中文，因为我想去中国旅游。',
    improved: '我最近每天都学习中文，因为我想去中国旅游。',
    explanation:
      '【日中偽友語】中国語の「勉强（miǎnqiǎng）」は「無理やり」の意味。「勉強する」は「学习（xuéxí）」を使います。',
    category: 'false_friend',
    topicTitle: '日常フリートーク・趣味友だちトーク',
    occurrences: 1,
    lastSeenAt: Date.now() - 86400000,
    sessionId: 'seed-session-1',
  },
  {
    id: 'seed-gram-2',
    original: '我要一个珍珠奶茶，少糖，去冰。',
    improved: '我要一杯珍珠奶茶，少糖，去冰。',
    explanation:
      '【量詞】飲み物を数えるときは「个」ではなく「杯（bēi）」を使います（一杯珍珠奶茶）。',
    category: 'grammar',
    topicTitle: '中国旅行：タピオカ・スマホ注文＆タクシー',
    occurrences: 1,
    lastSeenAt: Date.now() - 172800000,
    sessionId: 'seed-session-1',
  },
];

const SEED_NOTES: CorrectionItem[] = [
  {
    id: 'seed-note-1',
    original: '我最近每天都勉強中文，因为我想去中国旅游。',
    improved: '我最近每天都学习中文，因为我想去中国旅游。',
    explanation:
      '【日中偽友語】中国語の「勉强（miǎnqiǎng）」は「無理やり」の意味。「勉強する」は「学习（xuéxí）」が正解です。',
    category: 'false_friend',
    timestamp: Date.now() - 86400000,
    topicTitle: '日常フリートーク・趣味友だちトーク',
    saved: true,
  },
];

const SEED_SESSIONS: SavedSession[] = [
  {
    id: 'seed-session-1',
    createdAt: Date.now() - 86400000,
    durationSec: 195,
    topicTitle: '中国旅行：タピオカ・スマホ注文＆タクシー',
    difficulty: 'HSK2',
    voice: 'Aoede',
    feedbackTiming: 'immediate',
    mode: 'demo',
    messages: [
      {
        id: 'm1',
        role: 'assistant',
        text: '欢迎光临！请问想喝点什么？我们店里的芝士葡萄和珍珠奶茶都很受欢迎哦。',
        jaHint: 'いらっしゃいませ！何になさいますか？当店のチーズぶどうティーとタピオカミルクティーがとても人気ですよ。',
        timestamp: Date.now() - 86400000,
      },
      {
        id: 'm2',
        role: 'user',
        text: '我要一个珍珠奶茶，少糖，去冰，可以在这里喝吗？',
        timestamp: Date.now() - 86380000,
      },
    ],
    corrections: [
      {
        id: 'seed-corr-1',
        original: '我要一个珍珠奶茶，少糖，去冰，可以在这里喝吗？',
        improved: '我要一杯珍珠奶茶，少糖，去冰，可以在这里喝吗？',
        explanation: '【量詞】飲み物には「个」ではなく「杯（bēi）」を使うと自然です。',
        category: 'grammar',
        timestamp: Date.now() - 86380000,
        topicTitle: '中国旅行：タピオカ・スマホ注文＆タクシー',
        priorityTag: '重要文法ポイント',
      },
    ],
    score: {
      overall: 83,
      pronunciationTone: 81,
      fluency: 85,
      grammar: 80,
      naturalness: 86,
      estimatedHsk: 'HSK3',
      summary: '甘さや氷の指定までスムーズに注文できています！飲み物の量詞「杯（bēi）」を押さえれば旅行会話は完璧です。',
      strengths: ['「少糖・去冰」など現地でよく使う表現を的確に使えています', 'テンポよく自然にやり取りできています'],
      improvements: ['飲み物の量詞「一杯（yì bēi）」を意識しましょう', '店内飲食は「堂食（tángshí）」と言うとさらにネイティブっぽくなります'],
    },
  },
];
