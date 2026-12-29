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


// 分模块 API 配置：预设完整性 + 解析逻辑 + 旧配置迁移（全局默认不变）
const providerIds = Logic.PROVIDERS.map((p) => p.id);
for (const id of ['zhipu', 'gemini', 'groq', 'openrouter', 'siliconflow', 'custom']) {
  assert.ok(providerIds.includes(id), '预设缺失: ' + id);
}
for (const p of Logic.PROVIDERS) {
  assert.ok(p.name && p.note, p.id + ' 预设要有名字和说明');
  if (p.id !== 'custom') assert.ok(p.baseUrl.startsWith('https://') && p.model && p.register, p.id + ' 预设要有地址/模型/注册链接');
}
assert.strictEqual(Logic.providerById('zhipu').direct, false, '智谱不支持直连，只能做全局默认');
assert.strictEqual(Logic.providerById('gemini').direct, true, 'Gemini 可直连');
assert.ok(Logic.providerById('gemini').note.includes('日记'), 'Gemini 预设要提示日记隐私');
assert.deepStrictEqual(Logic.MODULES.map((m) => m.key), ['english', 'japanese', 'german', 'speaking', 'diary']);

// 旧配置迁移：已填智谱 Key 的全局设置原样成为全局默认，模块默认跟随
const legacyGlobal = { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.7-flash', hasKey: true };
for (const m of Logic.MODULES) {
  const cfg = Logic.resolveModuleApi(m.key, {}, legacyGlobal);
  assert.strictEqual(cfg.source, 'global', m.key + ' 默认跟随全局');
  assert.strictEqual(cfg.provider, 'zhipu');
  assert.strictEqual(cfg.hasKey, true, m.key + ' 旧 Key 不能丢');
}
// 模块单独配置覆盖全局，其他模块不受影响
const ovs = Logic.normalizeOverrides({
  english: { provider: 'gemini', baseUrl: '', model: '', encKey: { iv: 'a', ct: 'b' } },
  diary: { provider: 'follow' },
  bogus: { provider: 'gemini' },
  german: { provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'x', encKey: null, evil: 'drop-me' },
});
assert.deepStrictEqual(Object.keys(ovs).sort(), ['english', 'german'], 'follow/未知模块应被清洗');
assert.ok(!('evil' in ovs.german), '未知字段应被清洗');
const enCfg = Logic.resolveModuleApi('english', ovs, legacyGlobal);
assert.strictEqual(enCfg.source, 'override');
assert.strictEqual(enCfg.baseUrl, 'https://generativelanguage.googleapis.com/v1beta/openai/', '覆盖缺地址时用预设');
assert.strictEqual(enCfg.model, 'gemini-2.5-flash');
assert.strictEqual(enCfg.hasKey, true);
assert.strictEqual(Logic.resolveModuleApi('diary', ovs, legacyGlobal).source, 'global', '日记跟随全局');
assert.strictEqual(Logic.resolveModuleApi('german', ovs, legacyGlobal).hasKey, false, '没填 Key 要如实显示');
assert.strictEqual(Logic.providerByBaseUrl('https://api.groq.com/openai/v1/').id, 'groq', '尾斜杠容忍');
assert.strictEqual(Logic.providerByBaseUrl('https://example.com/v1'), null, '自定义地址识别为 null');
console.log('ALL TESTS PASSED');
