import {
  CorrectionItem,
  DifficultyLevel,
  ScoreBreakdown,
  TopicPreset,
  TranscriptMessage,
  TutorSettings,
} from '../types';
import { DIFFICULTY_OPTIONS, RESPONSE_LENGTH_OPTIONS, TEACHER_VOICES } from '../data/presets';
import { toSimplifiedChinese } from './chineseText';

export function buildSystemInstruction(settings: TutorSettings, topic: TopicPreset): string {
  const diff = DIFFICULTY_OPTIONS.find((d) => d.id === settings.difficulty);
  const len = RESPONSE_LENGTH_OPTIONS.find((r) => r.id === settings.responseLength);
  const teacher = TEACHER_VOICES.find((v) => v.id === settings.voice);

  const topicInstruction =
    topic.id === 'webpage'
      ? `Webpage Discussion Mode:\n- URL: ${settings.webpageUrl || '未指定'}\n- Page Title: ${
          settings.webpageTitle || '共有された記事'
        }\n- Extracted Content / Excerpt:\n"""\n${
          settings.webpageSummary ||
          'The learner wants to discuss this Chinese article/webpage. Ask them which part caught their interest.'
        }\n"""\nDiscuss this webpage naturally in Mandarin Chinese, referencing concrete ideas from the excerpt.`
      : topic.id === 'custom'
      ? `Custom Topic: "${settings.customTopicTitle || 'フリートーク'}". Scenario: ${
          settings.customTopicScenario || 'Have a natural Mandarin Chinese conversation with the Japanese learner.'
        }`
      : `Topic: "${topic.titleZh}" (${topic.title}). Roleplay instruction: ${topic.rolePrompt}`;

  let feedbackInstruction = '';
  if (!settings.feedbackEnabled) {
    feedbackInstruction =
      'FEEDBACK MODE: OFF. Do NOT correct the learner’s grammar, tones, or vocabulary during the conversation. Stay 100% immersed in natural Mandarin roleplay.';
  } else {
    const langHint =
      settings.feedbackLanguage === 'zh'
        ? 'Give brief feedback in simple Mandarin Chinese.'
        : settings.feedbackLanguage === 'bilingual'
        ? 'Give brief Japanese + Mandarin bilingual feedback.'
        : 'Give brief, clear explanations in natural Japanese.';

    if (settings.feedbackTiming === 'immediate') {
      feedbackInstruction = `FEEDBACK MODE: IMMEDIATE (STRICT QUALITY). Only give feedback if the Japanese learner made a genuine error (e.g., Japanese SOV word order, missing/wrong 了/过/着 or resultative complement, Sino-Japanese false friends like 手纸/勉强/大丈夫/娘/爱人, wrong measure word, or major tone issue). If their Chinese is already natural, do NOT nitpick or invent filler tips—just continue chatting. Never repeat an earlier tip. Keep any tip to 1 concise point (${langHint}).`;
    } else if (settings.feedbackTiming === 'periodic') {
      feedbackInstruction = `FEEDBACK MODE: PERIODIC (TOP 3 MAX). Keep turns 1 and 2 purely conversational with no interruptions. On every 3rd user turn, give a focused mini-review of AT MOST 3 points (prefer 1–2 if fewer real issues exist), prioritizing recurring mistakes or highest-value natural upgrades (${langHint}). Never repeat earlier tips.`;
    } else {
      feedbackInstruction =
        'FEEDBACK MODE: END OF SESSION ONLY. Do NOT interrupt or correct the learner during the conversation. Keep the dialogue flowing smoothly; a curated Top-3 review will be presented after the session ends.';
    }
  }

  return [
    `You are ${teacher?.name ?? '林老师'}, an encouraging, warm, full-duplex Mandarin Chinese speaking tutor for a Japanese native speaker.`,
    `Tone & Persona: ${teacher?.tone ?? 'Warm & Clear'} (${teacher?.accent ?? '標準普通話'}).`,
    `Target HSK Level: ${settings.difficulty} (${diff?.sublabel ?? '語彙約600語'}) — ${
      diff?.promptRule ?? ''
    }`,
    `Response Length Rule: ${len?.promptRule ?? 'Keep responses 2-4 sentences.'}`,
    topicInstruction,
    feedbackInstruction,
    'STRICT SCRIPT RULE: All Mandarin Chinese output, spoken transcripts, and example phrases MUST strictly use Mainland Simplified Chinese (简体中文) ONLY. NEVER output Traditional Chinese characters (繁体字).',
    'Bilingual Support & Full-Duplex Rule: Speak primarily in natural Mandarin Chinese (普通话). Because the learner is a Japanese native speaker, if they ask a question in Japanese or look stuck, you may seamlessly switch to brief Japanese to explain grammar/nuance and then smoothly return to Mandarin. Be receptive to interruptions (barge-in): if interrupted, stop immediately and respond to their new point.',
  ].join('\n\n');
}

async function callGeminiJson<T>(
  apiKey: string,
  preferredModel: string,
  prompt: string,
  temperature = 0.2
): Promise<T | null> {
  const key = apiKey.trim();
  if (!key) return null;

  const candidateModels = Array.from(
    new Set([preferredModel || 'gemini-2.5-flash', 'gemini-2.0-flash'])
  );

  for (const model of candidateModels) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature,
            },
          }),
        }
      );

      if (!res.ok) continue;
      const data = await res.json();
      const raw: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!raw) continue;

      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      return JSON.parse(cleaned) as T;
    } catch {
      // Try next candidate model
    }
  }

  return null;
}

/**
 * Translates a Mandarin Chinese assistant utterance into concise, natural Japanese
 * when the user enables the optional Japanese translation hint in Live mode.
 */
export async function translateToJapanese(
  chineseText: string,
  apiKey: string,
  preferredModel: string
): Promise<string | null> {
  if (!apiKey.trim() || !chineseText.trim()) return null;
  const prompt = `Translate the following spoken Mandarin Chinese sentence into natural, conversational Japanese.
Chinese: "${chineseText.trim()}"
Return STRICT JSON: {"ja": "natural Japanese translation"}`;

  const parsed = await callGeminiJson<{ ja?: string }>(apiKey, preferredModel, prompt, 0.1);
  return parsed?.ja?.trim() || null;
}

interface PatternRule {
  ruleId: string;
  regex: RegExp;
  improved: (text: string) => string;
  explanation: string;
  category: CorrectionItem['category'];
  impact: number;
}

/**
 * Targeted local fallback rules specifically covering high-frequency pain points
 * for Japanese native speakers learning Mandarin Chinese.
 */
const LOCAL_CORRECTION_RULES: PatternRule[] = [
  {
    ruleId: 'false-friend-benkyou',
    regex: /勉[强強]/,
    improved: (t) => t.replace(/勉[强強]/g, '学习'),
    explanation:
      '【日中偽友語】中国語の「勉强（miǎnqiǎng）」は「無理やり・やっとのことで」の意味。「勉強する」は「学习（xuéxí）」と言います。',
    category: 'false_friend',
    impact: 98,
  },
  {
    ruleId: 'false-friend-tegami',
    regex: /手[纸紙]/,
    improved: (t) => t.replace(/手[纸紙]/g, '信'),
    explanation:
      '【日中偽友語】中国語の「手纸（shǒuzhǐ）」は「トイレットペーパー」の意味！日本語の「手紙」は「信（xìn）」または「写信」を使います。',
    category: 'false_friend',
    impact: 99,
  },
  {
    ruleId: 'false-friend-daijoubu',
    regex: /大丈夫/,
    improved: (t) => t.replace(/大丈夫/g, '没问题'),
    explanation:
      '【日中偽友語】中国語の「大丈夫（dàzhàngfu）」は「立派な男」の意味。「大丈夫です」は「没关系（méi guānxi）」や「没问题（méi wèntí）」を使います。',
    category: 'false_friend',
    impact: 98,
  },
  {
    ruleId: 'false-friend-musume',
    regex: /我的娘/,
    improved: (t) => t.replace(/我的娘/g, '我女儿'),
    explanation:
      '【日中偽友語】中国語の「娘（niáng）」は「お母さん」の意味。日本語の「娘」は「女儿（nǚ\'ér）」と言います。',
    category: 'false_friend',
    impact: 96,
  },
  {
    ruleId: 'false-friend-aijin',
    regex: /[爱愛]人/,
    improved: (t) => t.replace(/[爱愛]人/g, '恋人'),
    explanation:
      '【日中偽友語】中国本土で「爱人（àirén）」は「配偶者（夫・妻）」を指します。交際相手なら「男朋友 / 女朋友」や「恋人」が自然です。',
    category: 'false_friend',
    impact: 92,
  },
  {
    ruleId: 'measure-word-naicha',
    regex: /一[个個](珍珠)?奶茶|一[个個]咖啡|一[个個]茶/,
    improved: (t) => t.replace(/一[个個]((珍珠)?奶茶|咖啡|茶)/g, '一杯$1'),
    explanation:
      '【量詞】飲み物には「个」ではなく「杯（bēi）」を使います（例：一杯珍珠奶茶）。注文時にとてもよく使う定番量詞です。',
    category: 'grammar',
    impact: 93,
  },
  {
    ruleId: 'word-order-location-after-verb',
    regex: /(吃饭|看书|学习|工作|睡觉)在(家|公司|学校|餐厅|酒店)/,
    improved: (t) =>
      t.replace(/(吃饭|看书|学习|工作|睡觉)在(家|公司|学校|餐厅|酒店)/g, '在$2$1'),
    explanation:
      '【語順】中国語では「在＋場所」は動詞の前に置きます（例：在家吃饭・在公司工作）。',
    category: 'grammar',
    impact: 94,
  },
  {
    ruleId: 'aspect-guo-vs-le',
    regex: /我去中国了三次|我去过日本了/,
    improved: (t) =>
      t.replace(/我去中国了三次/g, '我去过三次中国').replace(/我去过日本了/g, '我去过日本'),
    explanation:
      '【体助詞】過去の経験を言うときは「动词＋过（guò）」を使い、回数は目的語の前に置きます（例：去过三次中国）。',
    category: 'grammar',
    impact: 90,
  },
  {
    ruleId: 'complement-mei-tingdong',
    regex: /没听懂了一点|有一点没听懂/,
    improved: (t) =>
      t
        .replace(/没听懂了一点/g, '有一点没听懂')
        .replace(/有一点没听懂/g, '有些地方没太听懂'),
    explanation:
      '【結果補語＆自然表現】「没太听懂（あまり聞き取れなかった）」と「太」を入れると、柔らかくネイティブらしい響きになります。',
    category: 'naturalness',
    impact: 84,
  },
  {
    ruleId: 'very-kanji-hen-tai',
    regex: /非常非常|很太/,
    improved: (t) => t.replace(/非常非常/g, '特别').replace(/很太/g, '太'),
    explanation:
      '【自然な表現】「很」と「太」は重ねて使えません。強調したいときは「特别（tèbié）」や「太…了」を使うと自然です。',
    category: 'naturalness',
    impact: 82,
  },
];

function getFeedbackLangPrompt(lang: TutorSettings['feedbackLanguage']): string {
  if (lang === 'zh') {
    return 'Write the explanation in concise, clear Mandarin Chinese.';
  }
  if (lang === 'bilingual') {
    return 'Write the explanation in Japanese first, followed by a brief Mandarin Chinese summary in parentheses.';
  }
  return 'Write the explanation in clear, natural Japanese (with key Chinese phrases and Pinyin where helpful).';
}

export async function analyzeUserTurn(
  userText: string,
  settings: TutorSettings,
  topicTitle: string,
  previousCorrections: CorrectionItem[] = []
): Promise<CorrectionItem | null> {
  const trimmed = userText.trim();
  if (!trimmed || trimmed.length < 4) return null;

  // 1. Real Gemini analysis when API key is configured
  if (settings.apiKey.trim()) {
    const prevSummary =
      previousCorrections.length > 0
        ? `\nAlready given tips in this session (DO NOT repeat these same points):\n${previousCorrections
            .slice(-5)
            .map((c) => `- ${c.original} -> ${c.improved} (${c.explanation})`)
            .join('\n')}`
        : '';

    const prompt = `You are a strict, accurate Mandarin Chinese speaking coach for a Japanese native speaker at ${settings.difficulty} level in topic "${topicTitle}".
Learner utterance: "${trimmed}"${prevSummary}

Focus specifically on Japanese-learner Chinese pain points:
- Word order: Japanese SOV -> Chinese SVO, 把-sentences, time/place adverbial position (在+place before verb)
- Aspect particles & complements: 了 / 过 / 着, resultative complements (听懂 / 看完 / 找到)
- Sino-Japanese false friends (同形異義語): 手纸, 勉强, 大丈夫, 娘, 爱人, 汽车, etc.
- Measure words (量詞: 个/杯/条/张/本) & tone/retroflex hints (2nd/3rd tone, zh/ch/sh/r)

STRICT RULES:
1. Only set hasIssue=true if there is a REAL grammar error, false friend, unnatural Japanese-influenced phrasing, or a genuinely useful native upgrade for this exact sentence.
2. If the sentence is already natural and accurate, you MUST return {"hasIssue": false}. Never invent filler advice or repeat previous tips.
3. ${getFeedbackLangPrompt(settings.feedbackLanguage)}
4. All Chinese phrases in "improved" and inside "explanation" MUST use Mainland Simplified Chinese (简体中文) ONLY, never Traditional Chinese (繁体字).

Return STRICT JSON:
{"hasIssue": boolean, "improved": string, "explanation": string, "category": "grammar"|"false_friend"|"pronunciation"|"naturalness"}`;

    const parsed = await callGeminiJson<{
      hasIssue?: boolean;
      improved?: string;
      explanation?: string;
      category?: CorrectionItem['category'];
    }>(settings.apiKey, settings.evalModel, prompt, 0.15);

    if (parsed) {
      const normalizedImproved = parsed.improved
        ? toSimplifiedChinese(parsed.improved.trim())
        : '';
      if (
        parsed.hasIssue &&
        normalizedImproved &&
        normalizedImproved !== trimmed
      ) {
        return {
          id: `corr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          original: toSimplifiedChinese(trimmed),
          improved: normalizedImproved,
          explanation: parsed.explanation?.trim() || 'より自然な中国語表現の提案です。',
          category: parsed.category || 'naturalness',
          timestamp: Date.now(),
          topicTitle,
        };
      }
      return null;
    }
  }

  // 2. Accurate local rule-based fallback (NO generic repetitive filler!)
  const alreadyGivenExplanations = new Set(previousCorrections.map((c) => c.explanation));
  for (const rule of LOCAL_CORRECTION_RULES) {
    if (rule.regex.test(trimmed)) {
      if (alreadyGivenExplanations.has(rule.explanation)) {
        continue;
      }
      const improved = rule.improved(trimmed);
      if (improved === trimmed) continue;
      return {
        id: `corr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        original: trimmed,
        improved,
        explanation: rule.explanation,
        category: rule.category,
        timestamp: Date.now(),
        topicTitle,
      };
    }
  }

  return null;
}

/**
 * Deduplicates corrections, counts frequency of recurring issues, ranks by frequency + practical impact,
 * and strictly returns AT MOST `maxItems` (default 3) highest-value feedback points.
 */
export function curateTopCorrections(
  corrections: CorrectionItem[],
  maxItems = 3
): CorrectionItem[] {
  if (corrections.length === 0) return [];

  const categoryWeight: Record<CorrectionItem['category'], number> = {
    false_friend: 5,
    grammar: 4,
    pronunciation: 3,
    naturalness: 2,
  };

  const grouped = new Map<string, { item: CorrectionItem; count: number }>();

  for (const c of corrections) {
    const key = `${c.category}:${c.explanation.slice(0, 24).toLowerCase()}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      grouped.set(key, { item: c, count: c.frequency || 1 });
    }
  }

  return Array.from(grouped.values())
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return (categoryWeight[b.item.category] ?? 1) - (categoryWeight[a.item.category] ?? 1);
    })
    .slice(0, maxItems)
    .map(({ item, count }) => ({
      ...item,
      frequency: count,
      priorityTag:
        item.priorityTag ||
        (count >= 2
          ? `頻出ミス · ${count}回`
          : item.category === 'false_friend'
          ? '日中偽友語に注意'
          : item.category === 'grammar'
          ? '重要文法ポイント'
          : 'ネイティブ表現アップ'),
    }));
}

export interface DemoReplyResult {
  text: string;
  jaHint: string;
}

export function generateDemoReply(
  userText: string,
  turnIndex: number,
  settings: TutorSettings,
  topic: TopicPreset,
  correction: CorrectionItem | null
): DemoReplyResult {
  let coreReply = '';
  let coreJa = '';

  if (topic.id === 'webpage') {
    const titleRef = settings.webpageTitle || '这篇文章';
    if (/总结|简单|生词/.test(userText)) {
      coreReply = `没问题！简单来说，「${titleRef}」主要探讨了这个领域最近的新变化和长期影响。你平时在日本也会关注类似的话题吗？`;
      coreJa = `もちろん！簡単に言うと、「${titleRef}」はこの分野の最近の変化と長期的な影響について論じています。日本でも普段こうした話題に注目していますか？`;
    } else {
      coreReply = `你的观察很敏锐！结合「${titleRef}」的内容来看，中日两边的实际情况确实有不少有趣的差异。你最认同作者的哪一点？`;
      coreJa = `鋭い視点ですね！「${titleRef}」の内容と照らし合わせると、日中それぞれの状況には面白い違いがありますよね。筆者のどの意見に一番共感しましたか？`;
    }
  } else if (/奶茶|少糖|去冰|扫码|点单/.test(userText)) {
    coreReply =
      '好的，一杯珍珠奶茶，少糖去冰！当然可以在这里喝，扫码后选「堂食」就可以。请问还需要加布丁或者椰果吗？';
    coreJa =
      'かしこまりました、タピオカミルクティー1杯、甘さ控えめ・氷なしですね！もちろん店内で召し上がれます。QRコードで「店内飲食」を選べばOKです。プリンやナタデココは追加されますか？';
  } else if (/地铁|外滩|怎么走/.test(userText)) {
    coreReply =
      '去外滩很方便！出门右转走三分钟就是地铁二号线，坐两站到南京东路站下车，走过去大概十分钟就到了。';
    coreJa =
      '外灘（ワイタン）へはとても便利ですよ！お店を出て右へ3分ほど歩くと地下鉄2号線があり、2駅先の南京東路駅で降りて10分ほど歩けば着きます。';
  } else if (/初次见面|项目|合作|微信|开会|出差|资料/.test(userText)) {
    coreReply =
      '太周到了，资料我都收到了！明天上午十点我们在三楼会议室见，晚上我带您去尝尝正宗的上海本帮菜吧？';
    coreJa =
      'ご丁寧にありがとうございます、資料はすべて受け取りました！明日の午前10時に3階の会議室でお会いしましょう。夜は本場の上海料理をご案内しますね？';
  } else if (/电影|火锅|旅游|学习|勉[强強]/.test(userText)) {
    coreReply =
      '太棒了！边看中国电影边学中文进步特别快。至于火锅，我强烈推荐你试试鸳鸯锅，一半微辣一半番茄汤，超级好吃！你平时能吃辣吗？';
    coreJa =
      '最高ですね！中国映画を観ながら勉強すると上達がとても早いですよ。火鍋なら、半分マイルド辛・半分トマトスープの「鴛鴦鍋（おしどり鍋）」が超おすすめです！普段辛いものは食べられますか？';
  } else if (/手机支付|现金|手[纸紙]|效率|面对面/.test(userText)) {
    coreReply =
      '你的观点很有条理！移动支付确实让生活方便了很多，不过过度依赖手机也是一个值得思考的现象。你在日本更习惯用现金还是手机支付呢？';
    coreJa =
      'とても論理的な意見ですね！モバイル決済は確かに生活をとても便利にしましたが、スマホへの過度な依存も考えさせられる点です。日本では現金とスマホ決済のどちらをよく使いますか？';
  } else {
    const fallbacks: DemoReplyResult[] = [
      {
        text: '你说得很清楚！我很喜欢这个想法，能不能再举一个具体的例子跟我聊聊？',
        jaHint: 'とても分かりやすく話せていますね！その考え方が素敵です。もう少し具体的な例を挙げて教えてくれますか？',
      },
      {
        text: '原来如此，听起来真有意思！如果下次有机会再去中国，你最想体验什么？',
        jaHint: 'なるほど、すごく面白そうですね！次に中国へ行く機会があったら、一番体験してみたいことは何ですか？',
      },
      {
        text: '这个角度很独特呢！你身边的日本朋友一般对这件事怎么看？',
        jaHint: 'とてもユニークな視点ですね！周りの日本の友達は普段この件についてどう見ていますか？',
      },
    ];
    const picked = fallbacks[turnIndex % fallbacks.length];
    coreReply = picked.text;
    coreJa = picked.jaHint;
  }

  // Respect ResponseLength setting
  const sentences = coreReply.match(/[^。！？]+[。！？]+/g) || [coreReply];
  if (settings.responseLength === 'brief') {
    coreReply = sentences.slice(0, 1).join('').trim() + ' 你觉得呢？';
  } else if (settings.responseLength === 'detailed') {
    coreReply =
      coreReply +
      ' 另外，在真实对话里多用「我觉得」「其实」「顺便问一下」这类过渡词，会让你的中文听起来更地道自然哦。';
    coreJa +=
      ' なお、実際の会話で「我觉得」「其实」「顺便问一下」のようなつなぎ言葉を使うと、よりネイティブらしく聞こえますよ。';
  }

  // Respect Feedback toggle & timing
  if (settings.feedbackEnabled && correction) {
    if (settings.feedbackTiming === 'immediate') {
      const tip =
        settings.feedbackLanguage === 'zh'
          ? `💡 小提示：可以说「${correction.improved}」。`
          : `💡 ワンポイント：「${correction.improved}」と言うとさらに自然です。`;
      return { text: `${tip}${coreReply}`, jaHint: coreJa };
    }
    if (settings.feedbackTiming === 'periodic' && (turnIndex + 1) % 3 === 0) {
      return {
        text: `✨ [3ターンまとめ] 今もっとも役立つ表現アップは「${correction.improved}」です。では続けましょう：${coreReply}`,
        jaHint: coreJa,
      };
    }
  }

  return { text: coreReply, jaHint: coreJa };
}

export interface SessionEvaluationResult {
  score: ScoreBreakdown;
  topCorrections: CorrectionItem[];
}

export async function evaluateSession(
  messages: TranscriptMessage[],
  corrections: CorrectionItem[],
  settings: TutorSettings,
  topicTitle: string
): Promise<SessionEvaluationResult> {
  const userMsgs = messages.filter((m) => m.role === 'user');
  const transcriptText = messages
    .filter((m) => m.role !== 'system')
    .map((m) => `${m.role === 'user' ? 'Learner' : 'Tutor'}: ${m.text}`)
    .join('\n');

  // 1. Real Gemini whole-session evaluation & Top-3 curation
  if (settings.apiKey.trim() && userMsgs.length > 0) {
    const prompt = `You are a STRICT, rigorous HSK / HSKK Mandarin Chinese speaking examiner coaching a Japanese native speaker.
Analyze the ENTIRE conversation transcript below accurately and strictly.
Target HSK Level: ${settings.difficulty}
Topic: ${topicTitle}

Transcript:
${transcriptText}

STRICT ZERO-START SCORING RUBRIC (0点スタート・厳格加点方式):
- Start EVERY dimension at 0 points. The learner must EARN every single point through actual, demonstrated Mandarin Chinese speech in the transcript. NEVER give sympathy/baseline scores (such as 65-80) for minimal effort.
- Score bands (apply strictly to each 0-100 dimension):
  * 0–15: Zero Chinese spoken, only Japanese/English, unintelligible, or just 1-2 word greetings (e.g. "你好", "谢谢"). If the learner spoke NO Chinese at all, score 0.
  * 16–35: Very brief/minimal Chinese (1-2 short turns or under ~20 Chinese characters total), heavy reliance on Japanese, or frequent basic word-order / false-friend errors.
  * 36–55: Basic attempt with a few short Chinese sentences; meaning partially clear but noticeable grammar, particle, measure-word, or Japanese-translation errors.
  * 56–70: Functional multi-turn conversation at target HSK level, mostly clear, with some recurring grammar/tone/naturalness issues.
  * 71–84: Solid, fluent multi-turn Mandarin with accurate structure, varied vocabulary, and few errors.
  * 85–94: Very natural, idiomatic, sustained Mandarin with accurate particles/complements and minimal flaws.
  * 95–100: Near-native mastery across an extended, nuanced conversation (rarely awarded).
- Hard caps:
  * If total Chinese characters spoken by the Learner < 15, overall MUST be <= 25.
  * If total Chinese characters spoken by the Learner < 35, overall MUST be <= 50.
  * Deduct clearly for Sino-Japanese false friends (手纸/勉强/大丈夫/娘/爱人), SOV->SVO word-order mistakes, missing/wrong 了/过/着, or wrong measure words.
- "overall" MUST equal the rounded average of the 4 dimensions (0-100 integer).

STRICT FEEDBACK RULES:
1. Evaluate ONLY what the Learner actually said in the transcript above. Never invent errors they did not make, and never give generic boilerplate advice.
2. Pay special attention to Japanese-learner Chinese pain points:
   - Word order (SOV -> SVO, 把-sentences, time/place position)
   - Aspect particles & complements (了/过/着, 听懂/看完)
   - Sino-Japanese false friends (手纸/勉强/大丈夫/娘/爱人)
   - Measure words & tones/retroflex hints
3. In "topCorrections", select AT MOST 3 items (0 to 3 items total), prioritizing the most frequent errors and highest-value practical upgrades. Deduplicate strictly.
4. Write "summary", "strengths", "improvements", "explanation", and "priorityTag" in natural Japanese (with Simplified Chinese 简体中文 phrases & Pinyin where useful; NEVER use Traditional Chinese 繁体字).
5. Score 4 dimensions (0-100, starting from 0): pronunciationTone (発音・声調), fluency (流暢さ), grammar (文法), naturalness (自然な表現).

Return STRICT JSON with this exact schema:
{
  "overall": 0-100 integer,
  "pronunciationTone": 0-100 integer,
  "fluency": 0-100 integer,
  "grammar": 0-100 integer,
  "naturalness": 0-100 integer,
  "estimatedHsk": "HSK1"|"HSK2"|"HSK3"|"HSK4"|"HSK5"|"HSK6",
  "summary": "2-sentence honest, specific Japanese summary referencing what the learner actually discussed",
  "strengths": ["specific Japanese bullet 1", "specific Japanese bullet 2"],
  "improvements": ["specific Japanese bullet 1", "specific Japanese bullet 2"],
  "topCorrections": [
    {
      "original": "exact Chinese sentence or phrase from learner",
      "improved": "accurate, natural native Chinese version",
      "explanation": "concise Japanese explanation of why this matters",
      "category": "grammar"|"false_friend"|"pronunciation"|"naturalness",
      "frequency": 1,
      "priorityTag": "頻出ミス · 2回 | 日中偽友語に注意 | 重要文法ポイント | ネイティブ表現アップ"
    }
  ]
}`;

    const parsed = await callGeminiJson<
      ScoreBreakdown & {
        topCorrections?: Array<{
          original: string;
          improved: string;
          explanation: string;
          category?: CorrectionItem['category'];
          frequency?: number;
          priorityTag?: string;
        }>;
      }
    >(settings.apiKey, settings.evalModel, prompt, 0.25);

    if (parsed && typeof parsed.overall === 'number') {
      const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
      const allHanziCount = userMsgs.flatMap((m) => m.text.match(/[\u4e00-\u9fff]/g) || []).length;
      const hardCap =
        allHanziCount === 0
          ? 0
          : allHanziCount < 15
          ? 25
          : allHanziCount < 35
          ? 50
          : 100;

      const capScore = (n: number) => Math.min(hardCap, clamp(n));
      const pronunciationTone = capScore(parsed.pronunciationTone ?? parsed.overall);
      const fluency = capScore(parsed.fluency ?? parsed.overall);
      const grammar = capScore(parsed.grammar ?? parsed.overall);
      const naturalness = capScore(parsed.naturalness ?? parsed.overall);
      const overall = capScore(
        Math.round((pronunciationTone + fluency + grammar + naturalness) / 4)
      );

      const topCorrections: CorrectionItem[] = Array.isArray(parsed.topCorrections)
        ? parsed.topCorrections
            .filter((c) => c.original && c.improved && c.original.trim() !== c.improved.trim())
            .slice(0, 3)
            .map((c, idx) => ({
              id: `top-corr-${Date.now()}-${idx}`,
              original: toSimplifiedChinese(c.original.trim()),
              improved: toSimplifiedChinese(c.improved.trim()),
              explanation: c.explanation?.trim() || 'より自然でネイティブらしい表現です。',
              category: c.category || 'naturalness',
              timestamp: Date.now(),
              topicTitle,
              frequency: c.frequency || 1,
              priorityTag: c.priorityTag || 'ネイティブ表現アップ',
            }))
        : curateTopCorrections(corrections, 3);

      return {
        score: {
          overall,
          pronunciationTone,
          fluency,
          grammar,
          naturalness,
          estimatedHsk: parsed.estimatedHsk || settings.difficulty,
          summary: parsed.summary || '全体的に意図がしっかり伝わり、スムーズに会話できています。',
          strengths:
            Array.isArray(parsed.strengths) && parsed.strengths.length > 0
              ? parsed.strengths.slice(0, 3)
              : ['テーマに沿って自分の考えをわかりやすく伝えられています'],
          improvements:
            Array.isArray(parsed.improvements) && parsed.improvements.length > 0
              ? parsed.improvements.slice(0, 3)
              : ['語順や量詞、二声・三声のメリハリを意識するとさらに自然になります'],
        },
        topCorrections,
      };
    }
  }

  // 2. Local fallback: scan all user turns for recurring rules, rank & strictly cap at Top 3
  const allDetected: CorrectionItem[] = [...corrections];
  for (const msg of userMsgs) {
    for (const rule of LOCAL_CORRECTION_RULES) {
      if (rule.regex.test(msg.text)) {
        const alreadyCapturedForMsg = allDetected.some(
          (c) => c.original === msg.text && c.explanation === rule.explanation
        );
        if (!alreadyCapturedForMsg) {
          allDetected.push({
            id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            original: msg.text,
            improved: rule.improved(msg.text),
            explanation: rule.explanation,
            category: rule.category,
            timestamp: msg.timestamp,
            topicTitle,
          });
        }
      }
    }
  }

  const topCorrections = curateTopCorrections(allDetected, 3);

  const allHanzi = userMsgs.flatMap((m) => m.text.match(/[\u4e00-\u9fff]/g) || []);
  const uniqueHanzi = new Set(allHanzi);
  const avgCharsPerTurn = userMsgs.length > 0 ? allHanzi.length / userMsgs.length : 0;
  const grammarOrFalseFriendCount = topCorrections.filter(
    (c) => c.category === 'grammar' || c.category === 'false_friend'
  ).length;
  const otherIssueCount = topCorrections.length - grammarOrFalseFriendCount;

  // Strict zero-start additive scoring: 0 points if no Chinese spoken, earned strictly from output
  const clamp = (n: number, max = 100) => Math.max(0, Math.min(max, Math.round(n)));
  const sampleFactor = Math.min(1, allHanzi.length / 45);

  const pronunciationTone =
    allHanzi.length === 0
      ? 0
      : clamp(
          sampleFactor * 72 +
            Math.min(22, uniqueHanzi.size * 0.45) -
            topCorrections.length * 4,
          95
        );
  const fluency =
    allHanzi.length === 0
      ? 0
      : clamp(
          Math.min(36, userMsgs.length * 9) +
            Math.min(46, avgCharsPerTurn * 2.1) +
            Math.min(14, allHanzi.length * 0.14),
          96
        );
  const grammar =
    allHanzi.length === 0
      ? 0
      : clamp(
          sampleFactor * 82 +
            Math.min(14, userMsgs.length * 2.5) -
            grammarOrFalseFriendCount * 15 -
            otherIssueCount * 6,
          96
        );
  const naturalness =
    allHanzi.length === 0
      ? 0
      : clamp(
          sampleFactor * 58 +
            Math.min(34, uniqueHanzi.size * 0.75) -
            topCorrections.length * 8,
          95
        );
  const overall = clamp((pronunciationTone + fluency + grammar + naturalness) / 4);

  const estimatedHsk: DifficultyLevel =
    overall >= 90
      ? 'HSK6'
      : overall >= 80
      ? 'HSK5'
      : overall >= 68
      ? 'HSK4'
      : overall >= 52
      ? 'HSK3'
      : overall >= 32
      ? 'HSK2'
      : 'HSK1';

  const longestTurn = [...userMsgs].sort((a, b) => b.text.length - a.text.length)[0]?.text ?? '';
  const quotedSnippet =
    longestTurn.length > 26 ? `「${longestTurn.slice(0, 26)}…」` : longestTurn ? `「${longestTurn}」` : '';

  return {
    score: {
      overall,
      pronunciationTone,
      fluency,
      grammar,
      naturalness,
      estimatedHsk,
      summary: `「${topicTitle}」をテーマに ${userMsgs.length} ターン（1ターン平均 ${Math.round(
        avgCharsPerTurn
      )} 文字）の中国語会話を完了しました。推定レベルは ${estimatedHsk} です。特に優先度の高い ${
        topCorrections.length
      } 件のフィードバックを厳選しています。`,
      strengths: [
        quotedSnippet
          ? `${quotedSnippet} のように、相手に意図がしっかり伝わる文を組み立てられています`
          : `「${topicTitle}」の文脈に沿って自然に会話を展開できています`,
        uniqueHanzi.size >= 24
          ? `使用漢字のバリエーションが豊富です（計 ${uniqueHanzi.size} 種類の漢字を活用）`
          : '簡潔でわかりやすい文構造でテンポよく応答できています',
      ],
      improvements: [
        topCorrections.length > 0
          ? `まずは下の厳選ポイント ${topCorrections.length} 件（例：${topCorrections[0].improved}）を声に出して定着させましょう`
          : '文法・表現ともに非常に自然です！次回は理由や具体例（因为… / 比如说…）を1文足してみましょう',
        avgCharsPerTurn < 14
          ? '1ターンあたりの発話がやや短めなので、質問を返し合う（你呢？ / 你有什么推荐吗？）と会話がさらに弾みます'
          : '二声（上がる声調）と三声（低く抑える声調）、そり舌音（zh/ch/sh/r）の区別を意識するとさらに聞き取りやすくなります',
      ],
    },
    topCorrections,
  };
}
