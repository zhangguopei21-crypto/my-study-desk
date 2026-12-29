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

  const api = { INTERVALS, reviewCard, dueCards, wrongCards, parseAIJson, summarizeUsage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
