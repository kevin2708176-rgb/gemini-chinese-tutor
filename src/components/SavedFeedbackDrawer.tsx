import React, { useState } from 'react';
import { CorrectionItem, GrammarRecord, SavedSession } from '../types';
import { exportGrammarLogMarkdown, exportSessionMarkdown } from '../services/storage';
import { toTonePinyin } from '../services/pinyinHelper';
import {
  X,
  Bookmark,
  History,
  Trash2,
  Download,
  ChevronRight,
  Award,
  BookOpenCheck,
} from 'lucide-react';

interface SavedFeedbackDrawerProps {
  open: boolean;
  onClose: () => void;
  sessions: SavedSession[];
  savedNotes: CorrectionItem[];
  grammarLog: GrammarRecord[];
  initialTab?: 'sessions' | 'grammar' | 'notes';
  onOpenSession: (session: SavedSession) => void;
  onDeleteSession: (sessionId: string) => void;
  onDeleteGrammarRecord: (recordId: string) => void;
  onRemoveNote: (item: CorrectionItem) => void;
}

const CATEGORY_LABELS: Record<CorrectionItem['category'], string> = {
  grammar: '文法・語順',
  false_friend: '日中偽友語',
  pronunciation: '発音・声調',
  naturalness: '自然な表現',
};

export const SavedFeedbackDrawer: React.FC<SavedFeedbackDrawerProps> = ({
  open,
  onClose,
  sessions,
  savedNotes,
  grammarLog,
  initialTab = 'sessions',
  onOpenSession,
  onDeleteSession,
  onDeleteGrammarRecord,
  onRemoveNote,
}) => {
  const [tab, setTab] = useState<'sessions' | 'grammar' | 'notes'>(initialTab);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  const avgScore =
    sessions.length > 0
      ? Math.round(sessions.reduce((acc, s) => acc + s.score.overall, 0) / sessions.length)
      : 0;

  const handleExportGrammar = () => {
    const md = exportGrammarLogMarkdown(grammarLog);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `HuaLive-中国語文法ミスノート-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/25 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col bg-white shadow-2xl border-l border-slate-200/80">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">学習記録・文法ミスノート</h2>
            <p className="text-xs text-slate-500">
              {sessions.length} 回の評価 · 平均 {sessions.length > 0 ? avgScore : '--'} 点 · ミス記録 {grammarLog.length} 件
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 3 Tabs */}
        <div className="grid grid-cols-3 gap-1 border-b border-slate-100 bg-slate-50/70 p-2 px-4">
          <button
            onClick={() => setTab('sessions')}
            className={`flex items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-semibold transition cursor-pointer ${
              tab === 'sessions'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>スコア ({sessions.length})</span>
          </button>
          <button
            onClick={() => setTab('grammar')}
            className={`flex items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-semibold transition cursor-pointer ${
              tab === 'grammar'
                ? 'bg-white text-rose-700 shadow-xs'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <BookOpenCheck className="h-3.5 w-3.5" />
            <span>ミスノート ({grammarLog.length})</span>
          </button>
          <button
            onClick={() => setTab('notes')}
            className={`flex items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-semibold transition cursor-pointer ${
              tab === 'notes'
                ? 'bg-white text-amber-700 shadow-xs'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span>保存 ({savedNotes.length})</span>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {tab === 'sessions' ? (
            sessions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">
                まだ保存された会話評価がありません。会話を終了すると自動で記録されます。
              </div>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className="group rounded-2xl border border-slate-200/90 bg-white p-4 transition hover:border-rose-300 hover:shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className="flex-1 cursor-pointer"
                      onClick={() => onOpenSession(s)}
                    >
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                          <Award className="h-3 w-3" />
                          {s.score.overall}点 · {s.score.estimatedHsk}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {new Date(s.createdAt).toLocaleDateString('ja-JP')}
                        </span>
                      </div>
                      <h3 className="mt-2 text-sm font-bold text-slate-900 flex items-center gap-1">
                        <span>{s.topicTitle}</span>
                        <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-rose-500 shrink-0" />
                      </h3>
                      <p className="mt-1 text-xs text-slate-500 line-clamp-2">
                        {s.score.summary}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                    <span>
                      厳選フィードバック {s.corrections.length} 件 · {s.difficulty}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const md = exportSessionMarkdown(s);
                          const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `HuaLive-${s.topicTitle}.md`;
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                        title="Markdownで出力"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSession(s.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        title="記録を削除"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )
          ) : tab === 'grammar' ? (
            <>
              <div className="flex items-center justify-between rounded-2xl bg-rose-50/70 border border-rose-100 px-3.5 py-2.5 text-xs">
                <span className="text-rose-800 font-medium">
                  語順・量詞・日中偽友語ミスを自動蓄積（同じミスは回数をカウント）
                </span>
                {grammarLog.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportGrammar}
                    className="ml-2 shrink-0 inline-flex items-center gap-1 rounded-lg bg-white border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>出力</span>
                  </button>
                )}
              </div>

              {grammarLog.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">
                  文法ミス記録はまだありません。素晴らしいです！会話終了時に検出された文法・偽友語エラーがここに自動整理されます。
                </div>
              ) : (
                grammarLog.map((rec) => {
                  const py = toTonePinyin(rec.improved);
                  return (
                    <div
                      key={rec.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200/70">
                            累計 {rec.occurrences} 回
                          </span>
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {CATEGORY_LABELS[rec.category] || '文法'}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {new Date(rec.lastSeenAt).toLocaleDateString('ja-JP')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteGrammarRecord(rec.id)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 cursor-pointer"
                          title="習得済みとして削除"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="text-xs text-slate-400 line-through font-zh">{rec.original}</p>
                      <p className="text-xs font-semibold text-emerald-700 font-zh">→ {rec.improved}</p>
                      {py && <p className="text-[11px] text-emerald-600/80">{py}</p>}
                      <p className="text-xs text-slate-600 leading-relaxed pt-0.5">{rec.explanation}</p>
                    </div>
                  );
                })
              )}
            </>
          ) : savedNotes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">
              会話中のフィードバックカードやレポートの「フレーズ保存」を押すと、ここに保存されます。
            </div>
          ) : (
            savedNotes.map((note) => {
              const py = toTonePinyin(note.improved);
              return (
                <div
                  key={note.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                        {CATEGORY_LABELS[note.category]}
                      </span>
                      {note.topicTitle && (
                        <span className="text-[11px] text-slate-400 truncate max-w-[180px]">
                          {note.topicTitle}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveNote(note)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      title="保存を解除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-xs text-slate-400 line-through font-zh">{note.original}</p>
                  <p className="text-xs font-semibold text-emerald-700 font-zh">→ {note.improved}</p>
                  {py && <p className="text-[11px] text-emerald-600/80">{py}</p>}
                  <p className="text-xs text-slate-600 leading-relaxed pt-0.5">{note.explanation}</p>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
