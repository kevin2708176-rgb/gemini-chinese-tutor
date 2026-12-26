import * as OpenCC from 'opencc-js/t2cn';

const t2cnConverter = OpenCC.Converter({ from: 't', to: 'cn' });
const JP_KANA_REGEX = /[\u3040-\u30ff]/;
const HANZI_REGEX = /[\u4e00-\u9fff]/;

/**
 * Converts Traditional Chinese text to Mainland Simplified Chinese (简体中文).
 * Preserves pure Japanese sentences (containing Hiragana/Katakana) while still
 * converting Chinese-only clauses or quoted Chinese phrases within mixed text.
 */
export function toSimplifiedChinese(text: string): string {
  if (!text || !HANZI_REGEX.test(text)) return text;

  // If there is no Japanese kana at all, convert the entire Chinese string directly.
  if (!JP_KANA_REGEX.test(text)) {
    return t2cnConverter(text);
  }

  // If mixed with Japanese kana (e.g. a brief Japanese tip followed by Chinese reply),
  // split by sentence boundaries and convert only segments that contain no Japanese kana.
  return text
    .split(/([。！？\n]+)/)
    .map((segment) => {
      if (!HANZI_REGEX.test(segment) || JP_KANA_REGEX.test(segment)) {
        // Inside a Japanese sentence, still convert Chinese-only quoted phrases like 「...」 or “...”
        return segment.replace(/([「“"])([^」”"]+)([」”"])/g, (match, open, inner, close) => {
          if (HANZI_REGEX.test(inner) && !JP_KANA_REGEX.test(inner)) {
            return `${open}${t2cnConverter(inner)}${close}`;
          }
          return match;
        });
      }
      return t2cnConverter(segment);
    })
    .join('');
}
