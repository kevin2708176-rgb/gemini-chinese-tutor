import { pinyin } from 'pinyin-pro';

const HANZI_REGEX = /[\u4e00-\u9fff]/;

/**
 * Checks whether a string contains at least one Chinese (Hanzi) character.
 */
export function hasChineseChars(text: string): boolean {
  return HANZI_REGEX.test(text);
}

/**
 * Converts Chinese text to clean, tone-marked Pinyin (e.g. "你好！" -> "nǐ hǎo!").
 * Keeps punctuation readable and skips Japanese kana-only segments gracefully.
 */
export function toTonePinyin(text: string): string {
  const cleaned = text.trim();
  if (!cleaned || !hasChineseChars(cleaned)) return '';

  // Replace full-width Chinese punctuation with spaced ASCII-like punctuation for clean reading
  const raw = pinyin(cleaned, {
    toneType: 'symbol',
    nonZh: 'consecutive',
    v: false,
  });

  return raw
    .replace(/\s+([，。！？、；：,.!?;:])/g, '$1')
    .replace(/([，。！？；：])/g, '$1 ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
