import React, { useState } from 'react';
import { TopicPreset, TutorSettings } from '../types';
import { TOPIC_PRESETS } from '../data/presets';
import { fetchWebpageSummary } from '../services/webpageFetcher';
import { X, Compass, Sparkles, CheckCircle2, Globe, Loader2 } from 'lucide-react';

interface TopicSelectorModalProps {
  open: boolean;
  onClose: () => void;
  settings: TutorSettings;
  onSelectTopic: (topicId: string) => void;
  onUpdateCustom: (patch: Partial<TutorSettings>) => void;
}

const CATEGORIES: { id: string; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'travel', label: '中国旅行' },
  { id: 'work', label: 'ビジネス出張' },
  { id: 'daily', label: '日常会話' },
  { id: 'exam', label: 'HSK対策' },
  { id: 'webpage', label: 'Web記事議論' },
  { id: 'custom', label: 'カスタム' },
];

export const TopicSelectorModal: React.FC<TopicSelectorModalProps> = ({
  open,
  onClose,
  settings,
  onSelectTopic,
  onUpdateCustom,
}) => {
  const [activeCat, setActiveCat] = useState('all');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [fetchHint, setFetchHint] = useState<string | null>(null);

  if (!open) return null;

  const filtered: TopicPreset[] =
    activeCat === 'all'
      ? TOPIC_PRESETS
      : TOPIC_PRESETS.filter((t) => t.category === activeCat);

  const isCustomSelected = settings.selectedTopicId === 'custom';
  const isWebpageSelected = settings.selectedTopicId === 'webpage';

  const handleFetchWebpage = async () => {
    if (!settings.webpageUrl.trim()) return;
    setFetchingUrl(true);
    setFetchHint(null);
    try {
      const res = await fetchWebpageSummary(settings.webpageUrl);
      onUpdateCustom({
        webpageUrl: res.url,
        webpageTitle: res.title,
        webpageSummary: res.summary || settings.webpageSummary,
      });
      if (res.fetchedLive) {
        setFetchHint('記事タイトルと本文サマリーを自動抽出しました！このまま中国語で議論できます。');
      } else {
        setFetchHint(
          'このサイトは自動取得が制限されています。下の欄に記事の一部や話したい要点を手動で貼り付けてください。'
        );
      }
    } finally {
      setFetchingUrl(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div
        className="fixed inset-0 bg-slate-900/30 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200/80">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 sm:px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">会話テーマを選択</h2>
              <p className="text-xs text-slate-500">旅行・出張・HSK対策・中国語Web記事議論・カスタム</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar border-b border-slate-100 px-5 sm:px-6 py-3">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setActiveCat(cat.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                activeCat === cat.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Topics Grid */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {/* Webpage Discussion Editor */}
          {isWebpageSelected && (
            <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50/60 to-amber-50/40 p-4 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-rose-900">
                <Globe className="h-4 w-4 text-rose-600" />
                <span>中国語ニュース・Web記事ディスカッション（URL自動抽出＋手動貼付対応）</span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={settings.webpageUrl}
                  onChange={(e) => onUpdateCustom({ webpageUrl: e.target.value })}
                  placeholder="記事URLを貼り付け（例: https://www.bbc.com/zhongwen/...）"
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-rose-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={fetchingUrl || !settings.webpageUrl.trim()}
                  onClick={handleFetchWebpage}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                >
                  {fetchingUrl ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>抽出中...</span>
                    </>
                  ) : (
                    <span>本文を自動抽出</span>
                  )}
                </button>
              </div>

              {fetchHint && (
                <p className="rounded-lg bg-white/80 px-3 py-1.5 text-[11px] font-medium text-rose-700 border border-rose-100">
                  {fetchHint}
                </p>
              )}

              <div className="space-y-2">
                <input
                  type="text"
                  value={settings.webpageTitle}
                  onChange={(e) => onUpdateCustom({ webpageTitle: e.target.value })}
                  placeholder="記事タイトル（自動抽出または手動入力）"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 focus:border-rose-400 focus:outline-none"
                />
                <textarea
                  rows={3}
                  value={settings.webpageSummary}
                  onChange={(e) => onUpdateCustom({ webpageSummary: e.target.value })}
                  placeholder="自動抽出された本文サマリーがここに表示されます。取得できないサイトの場合は記事の一部を直接貼り付けてもOKです。"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs leading-relaxed text-slate-700 font-zh focus:border-rose-400 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Custom Topic Editor */}
          {isCustomSelected && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-4 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-rose-900">
                <Sparkles className="h-4 w-4 text-rose-600" />
                <span>カスタムシーン・役割設定</span>
              </div>
              <div className="space-y-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">テーマ名</label>
                  <input
                    type="text"
                    value={settings.customTopicTitle}
                    onChange={(e) => onUpdateCustom({ customTopicTitle: e.target.value })}
                    placeholder="例：上海の展示会で自社製品を紹介 / 病院で症状を説明"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-800 focus:border-rose-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    先生の役割・練習したい状況
                  </label>
                  <textarea
                    rows={3}
                    value={settings.customTopicScenario}
                    onChange={(e) => onUpdateCustom({ customTopicScenario: e.target.value })}
                    placeholder="先生の立場やシチュエーション、使いたい中国語表現などを自由に記述してください..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-800 focus:border-rose-400 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {filtered.map((topic) => {
              const selected = settings.selectedTopicId === topic.id;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => onSelectTopic(topic.id)}
                  className={`relative flex flex-col justify-between rounded-2xl border p-4 text-left transition cursor-pointer ${
                    selected
                      ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-500/25'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {topic.categoryLabel}
                      </span>
                      <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-600">
                        推奨 {topic.suggestedLevel}
                      </span>
                    </div>
                    <h3 className="mt-2.5 text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <span>{topic.title}</span>
                      {selected && <CheckCircle2 className="h-4 w-4 text-rose-600 shrink-0" />}
                    </h3>
                    <p className="text-[11px] font-medium text-slate-400 font-zh">{topic.titleZh}</p>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">{topic.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 cursor-pointer"
          >
            このテーマで練習する
          </button>
        </div>
      </div>
    </div>
  );
};
