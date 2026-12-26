import React from 'react';
import { Globe, ExternalLink } from 'lucide-react';
import { getHostname } from '../services/webpageFetcher';

interface TopicSceneBackdropProps {
  topicId: string;
  webpageUrl?: string;
  webpageTitle?: string;
  webpageSummary?: string;
  onEditWebpage?: () => void;
}

export const TopicSceneBackdrop: React.FC<TopicSceneBackdropProps> = ({
  topicId,
  webpageUrl,
  webpageTitle,
  webpageSummary,
  onEditWebpage,
}) => {
  if (topicId === 'webpage') {
    const host = webpageUrl ? getHostname(webpageUrl) : '';
    return (
      <div className="pointer-events-auto relative mb-2 overflow-hidden rounded-2xl border border-rose-100 bg-gradient-to-r from-rose-50/75 via-white to-amber-50/70 p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-100/80 text-rose-600">
              <Globe className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-bold text-slate-900">
                  {webpageTitle || '議論するWeb記事が未設定です'}
                </span>
                {webpageUrl && (
                  <a
                    href={webpageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-rose-500 hover:text-rose-700 shrink-0"
                    title="元のページを新しいタブで開く"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <p className="truncate text-[11px] text-slate-500">
                {host || '右のボタンから中国語ニュースURLまたは本文を貼り付けて開始'}
              </p>
              {webpageSummary && (
                <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-600 font-zh">
                  {webpageSummary}
                </p>
              )}
            </div>
          </div>
          {onEditWebpage && (
            <button
              type="button"
              onClick={onEditWebpage}
              className="shrink-0 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
            >
              {webpageUrl ? '記事を変更' : 'URLを入力'}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 h-56 overflow-hidden rounded-t-3xl opacity-75"
      aria-hidden="true"
    >
      {topicId === 'china-travel' && (
        <svg viewBox="0 0 600 220" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="travelCnGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFE4E6" stopOpacity="0.65" />
              <stop offset="55%" stopColor="#FEF3C7" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="600" height="220" fill="url(#travelCnGrad)" />
          {/* Soft red lantern motif on left */}
          <g transform="translate(56, 20)" opacity="0.5">
            <line x1="24" y1="0" x2="24" y2="18" stroke="#E11D48" strokeWidth="2" />
            <ellipse cx="24" cy="42" rx="22" ry="26" fill="#FB7185" opacity="0.45" />
            <rect x="14" y="14" width="20" height="6" rx="2" fill="#F59E0B" opacity="0.7" />
            <rect x="14" y="66" width="20" height="6" rx="2" fill="#F59E0B" opacity="0.7" />
            <line x1="24" y1="72" x2="24" y2="92" stroke="#F59E0B" strokeWidth="2.5" />
          </g>
          {/* Minimalist bubble tea cup on right */}
          <g transform="translate(476, 68)" opacity="0.55">
            <line x1="26" y1="0" x2="32" y2="30" stroke="#D97706" strokeWidth="5" strokeLinecap="round" />
            <path d="M8 30 L44 30 L38 82 L14 82 Z" fill="#FDE68A" stroke="#F59E0B" strokeWidth="2" />
            <circle cx="20" cy="72" r="3.5" fill="#92400E" opacity="0.55" />
            <circle cx="29" cy="74" r="3.5" fill="#92400E" opacity="0.55" />
            <circle cx="25" cy="64" r="3.2" fill="#92400E" opacity="0.55" />
          </g>
        </svg>
      )}

      {topicId === 'china-business' && (
        <svg viewBox="0 0 600 220" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="shanghaiGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#E0F2FE" stopOpacity="0.65" />
              <stop offset="60%" stopColor="#F0F9FF" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="600" height="220" fill="url(#shanghaiGrad)" />
          {/* Shanghai skyline + Oriental Pearl silhouette */}
          <g fill="#BAE6FD" opacity="0.45">
            <rect x="34" y="75" width="36" height="105" rx="4" />
            <rect x="78" y="48" width="44" height="132" rx="4" />
            <rect x="468" y="62" width="38" height="118" rx="4" />
            <rect x="514" y="84" width="48" height="96" rx="4" />
            {/* Oriental Pearl stylized spire */}
            <rect x="148" y="34" width="4" height="146" />
            <circle cx="150" cy="68" r="10" />
            <circle cx="150" cy="112" r="14" />
          </g>
        </svg>
      )}

      {topicId === 'daily-friends' && (
        <svg viewBox="0 0 600 220" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="teaGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ECFDF5" stopOpacity="0.7" />
              <stop offset="60%" stopColor="#FEF9C3" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="600" height="220" fill="url(#teaGrad)" />
          {/* Bamboo leaves silhouette */}
          <g stroke="#6EE7B7" strokeWidth="2.5" fill="#A7F3D0" opacity="0.45">
            <line x1="60" y1="200" x2="60" y2="20" />
            <ellipse cx="82" cy="62" rx="18" ry="6" transform="rotate(-20 82 62)" />
            <ellipse cx="42" cy="96" rx="16" ry="5" transform="rotate(24 42 96)" />
          </g>
          {/* Tea cup */}
          <g transform="translate(474, 90)" opacity="0.5">
            <path d="M12 18 Q16 8 12 0 M26 18 Q30 8 26 0" stroke="#10B981" strokeWidth="2.5" fill="none" strokeLinecap="round" />
            <rect x="0" y="24" width="44" height="32" rx="10" fill="#34D399" opacity="0.35" />
            <ellipse cx="22" cy="62" rx="30" ry="5" fill="#10B981" opacity="0.2" />
          </g>
        </svg>
      )}

      {topicId === 'hsk-speaking' && (
        <svg viewBox="0 0 600 220" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="hskGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#EEF2FF" stopOpacity="0.7" />
              <stop offset="65%" stopColor="#FFF1F2" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="600" height="220" fill="url(#hskGrad)" />
          <circle cx="78" cy="70" r="30" fill="#FFFFFF" opacity="0.75" stroke="#FDA4AF" strokeWidth="2.5" />
          <line x1="78" y1="70" x2="78" y2="54" stroke="#E11D48" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="78" y1="70" x2="90" y2="76" stroke="#E11D48" strokeWidth="2.5" strokeLinecap="round" />
          <rect x="468" y="42" width="90" height="105" rx="12" fill="#FFFFFF" opacity="0.75" stroke="#C7D2FE" strokeWidth="2" />
          <line x1="484" y1="68" x2="542" y2="68" stroke="#A5B4FC" strokeWidth="3" strokeLinecap="round" />
          <line x1="484" y1="86" x2="532" y2="86" stroke="#C7D2FE" strokeWidth="3" strokeLinecap="round" />
          <line x1="484" y1="104" x2="520" y2="104" stroke="#C7D2FE" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}

      {topicId === 'custom' && (
        <svg viewBox="0 0 600 220" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="customCnGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFF1F2" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="600" height="220" fill="url(#customCnGrad)" />
          <circle cx="70" cy="60" r="46" fill="#FECDD3" opacity="0.3" />
          <circle cx="530" cy="80" r="56" fill="#FDE68A" opacity="0.28" />
        </svg>
      )}
    </div>
  );
};
