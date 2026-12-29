// 核心逻辑测试：node test.js
const assert = require('assert');
const Logic = require('./renderer/logic.js');

const now = Date.now();
const DAY = 24 * 60 * 60 * 1000;

// 间隔复习：认识升盒、间隔变长
let p = Logic.reviewCard(null, true, now);
assert.strictEqual(p.box, 1);
assert.strictEqual(p.due, now + 1 * DAY);
p = Logic.reviewCard(p, true, now);
assert.strictEqual(p.box, 2);
assert.strictEqual(p.due, now + 2 * DAY);

// 不认识：打回 0 盒、立刻到期（错词回收）
p = Logic.reviewCard(p, false, now);
assert.strictEqual(p.box, 0);
assert.strictEqual(p.due, now);
assert.strictEqual(p.wrong, 1);

// 到期筛选
const cards = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const progress = {
  a: { box: 3, due: now + DAY, wrong: 0 },
  b: { box: 0, due: now, wrong: 2 },
};
assert.deepStrictEqual(Logic.dueCards(cards, progress, now).map((c) => c.id), ['b', 'c']);
assert.deepStrictEqual(Logic.wrongCards(cards, progress).map((c) => c.id), ['b']);

// AI JSON 解析：容忍代码块包裹和前后废话
assert.deepStrictEqual(Logic.parseAIJson('```json\n[{"q":"x"}]\n```'), [{ q: 'x' }]);
assert.deepStrictEqual(Logic.parseAIJson('好的，题目如下：{"a":1} 希望有帮助'), { a: 1 });
assert.throws(() => Logic.parseAIJson('没有 JSON'), /没有可解析/);

// 用量汇总
const sum = Logic.summarizeUsage([
  { totalTokens: 100, promptTokens: 60, completionTokens: 40 },
  { totalTokens: null, promptTokens: null, completionTokens: null },
  { totalTokens: 50, promptTokens: 30, completionTokens: 20 },
]);
assert.deepStrictEqual(sum, { calls: 3, totalTokens: 150, promptTokens: 90, completionTokens: 60 });

// 种子内容完整性
global.window = {};
require('./renderer/data.js');
const SEED = global.window.SEED;
for (const lang of ['english', 'japanese', 'german']) {
  assert.ok(SEED[lang].vocab.length >= 10, lang + ' vocab');
  assert.ok(SEED[lang].quiz.length >= 3, lang + ' quiz');
  const whos = new Set(SEED[lang].dialogue.lines.map((l) => l.who));
  assert.ok(whos.has('female') && whos.has('male'), lang + ' dialogue 必须男女双声');
  for (const q of SEED[lang].quiz) {
    assert.ok(q.options.length === 4 && q.answer >= 0 && q.answer < 4, lang + ' quiz answer');
    assert.ok(q.explanation && q.translation, lang + ' quiz 必须有解析和翻译');
  }
}
for (const v of SEED.german.vocab) assert.ok(v.ipa && v.ipa.startsWith('/'), '德语词卡必须附音标: ' + v.word);
assert.ok(SEED.german.phonetics.length >= 15, '德语音标表');
for (const v of SEED.japanese.vocab) assert.ok(v.reading, '日语词卡必须有读音: ' + v.word);

// 口语练习：题库完整性 + 批改提示词 + 时长格式
for (const lang of ['english', 'japanese', 'german']) {
  assert.ok(SEED.speaking[lang].length >= 4, lang + ' speaking topics');
  for (const t of SEED.speaking[lang]) {
    assert.ok(t.part && t.title && t.prompt && t.zh && t.tip, lang + ' speaking topic fields: ' + t.id);
  }
}
assert.ok(SEED.speaking.english.some((t) => t.part.includes('Part 1')), '雅思 Part 1');
assert.ok(SEED.speaking.english.some((t) => t.part.includes('Part 2')), '雅思 Part 2');
assert.ok(SEED.speaking.english.some((t) => t.part.includes('Part 3')), '雅思 Part 3');
assert.strictEqual(Logic.formatDuration(0), '0:00');
assert.strictEqual(Logic.formatDuration(65), '1:05');
assert.strictEqual(Logic.formatDuration(300), '5:00');
const gradePrompt = Logic.speakingGradePrompt('english', 'Part 1: Hometown', 'I am from a small city.', 42);
assert.ok(gradePrompt.includes('雅思口语四项') && gradePrompt.includes('I am from a small city.'), '英语批改提示词');
assert.ok(Logic.speakingGradePrompt('german', 'Beim Arzt', 'Ich habe Schmerzen.', 30).includes('IPA'), '德语批改须附音标');
assert.ok(Logic.speakingGradePrompt('japanese', '自己紹介', '私は学生です。', 30).includes('中文'), '日语批改中文说明');

console.log('ALL TESTS PASSED');
