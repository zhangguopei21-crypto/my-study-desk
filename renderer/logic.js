// 纯逻辑函数：间隔复习、AI JSON 解析、用量汇总。可在 Node 里直接测试。
(function (root) {
  const DAY = 24 * 60 * 60 * 1000;
  // box 0..5 对应间隔天数
  const INTERVALS = [0, 1, 2, 4, 7, 15];

  function reviewCard(progress, known, now) {
    const p = Object.assign({ box: 0, seen: 0, correct: 0, wrong: 0, due: 0 }, progress || {});
    p.seen += 1;
    if (known) {
      p.correct += 1;
      p.box = Math.min(p.box + 1, INTERVALS.length - 1);
    } else {
      p.wrong += 1;
      p.box = 0; // 错词回收：打回第一盒，马上再练
    }
    p.due = now + INTERVALS[p.box] * DAY;
    if (!known) p.due = now; // 不认识的立刻到期，本轮还会再出现
    return p;
  }

  function dueCards(cards, progressMap, now) {
    return cards.filter((c) => {
      const p = progressMap[c.id];
      return !p || p.due <= now;
    });
  }

  function wrongCards(cards, progressMap) {
    return cards.filter((c) => {
      const p = progressMap[c.id];
      return p && p.wrong > 0 && p.box <= 1;
    });
  }

  // 从 AI 回复里抠出 JSON（容忍 ```json 包裹和前后废话）
  function parseAIJson(text) {
    if (!text) throw new Error('AI 返回为空');
    let t = String(text).trim();
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) t = fence[1].trim();
    const start = Math.min(
      ...['{', '['].map((ch) => { const i = t.indexOf(ch); return i === -1 ? Infinity : i; })
    );
    const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
    if (start === Infinity || end === -1 || end < start) {
      throw new Error('AI 返回里没有可解析的 JSON：' + t.slice(0, 200));
    }
    return JSON.parse(t.slice(start, end + 1));
  }

  function summarizeUsage(list) {
    const s = { calls: list.length, totalTokens: 0, promptTokens: 0, completionTokens: 0 };
    for (const u of list) {
      s.totalTokens += u.totalTokens || 0;
      s.promptTokens += u.promptTokens || 0;
      s.completionTokens += u.completionTokens || 0;
    }
    return s;
  }

  // 秒数 -> m:ss（口语录音计时）
  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  // 口语批改提示词：要求 AI 只输出结构化 JSON，界面按字段渲染
  function speakingGradePrompt(lang, topic, transcript, durationSec) {
    const criteria = {
      english: '按雅思口语四项标准批改：流利度与连贯性、词汇丰富度、语法多样性与准确性、发音（只能根据转写文本推测发音问题，要注明这是推测）。score 给雅思分数段（如 6.0、6.5）。expressions 给更地道的表达替换，带中文释义。',
      japanese: '按语法准确性、用词自然度、敬语/丁寧語使用、表达连贯性批改，说明用中文。score 给大致水平判断（如 N2 左右、接近 N1）。expressions 给更自然的日语句子，带中文释义和读音。',
      german: '按语法（动词位置、格、冠词）、词汇、表达连贯性批改，说明用中文。score 给 CEFR 大致等级（如 A2、B1）。expressions 给更自然的德语句子，带中文释义，关键单词必须附 IPA 音标。',
    }[lang] || '';
    return `你是口语考官，批改下面这段口语练习的转写文本（语音识别转写，可能有识别错误，明显是识别错的地方不要当成学习者的错误，要指出）。
题目：${topic}
录音时长：约 ${Math.round(durationSec || 0)} 秒
转写文本：
${transcript}

要求：${criteria}
只输出 JSON，不要任何其他文字。格式：
{"score":"分数段或等级","summary":"一句话总评（中文）","dimensions":[{"name":"维度名","comment":"具体点评（中文，引用原句举例）"}],"corrections":[{"original":"原句","better":"改好的句子","why":"为什么这样改（中文）"}],"expressions":[{"text":"地道表达","zh":"中文释义"}],"nextTip":"下次练习最该改的一件事（中文）"}`;
  }

  const api = { INTERVALS, reviewCard, dueCards, wrongCards, parseAIJson, summarizeUsage, formatDuration, speakingGradePrompt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
