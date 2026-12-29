// 我的学习台 renderer
const $ = (sel, el) => (el || document).querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg, isError) {
  const t = document.createElement('div');
  t.className = 'toast-item' + (isError ? ' error' : '');
  t.textContent = msg;
  $('#toast').appendChild(t);
  setTimeout(() => t.remove(), isError ? 6000 : 3200);
}
function showError(container, err) {
  const msg = (err && err.message) ? err.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : String(err);
  container.innerHTML = `<div class="error-box">⚠️ ${esc(msg)}</div>`;
}

// ---------- 本地数据 ----------
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(key, JSON.stringify(value)); },
};

// ---------- 导航 ----------
let currentPage = 'home';
document.querySelectorAll('#nav button').forEach((btn) => {
  btn.addEventListener('click', () => goto(btn.dataset.page));
});
function goto(page) {
  currentPage = page;
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('hidden', p.id !== 'page-' + page));
  window.speechSynthesis && speechSynthesis.cancel();
  renderers[page] && renderers[page]();
}

async function refreshApiStatus() {
  const el = $('#api-status');
  try {
    const s = await window.api.getSettings();
    if (s.hasKey) { el.textContent = `API：已配置 · ${s.model}`; el.className = 'api-status ok'; }
    else { el.textContent = 'API：未填 Key（可用内置内容离线测）'; el.className = 'api-status warn'; }
  } catch (e) {
    el.textContent = 'API：状态读取失败'; el.className = 'api-status warn';
  }
}

// ---------- 语音：男女双声 ----------
function pickVoices(langPrefix) {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith(langPrefix));
  const femaleHints = ['female', 'woman', 'samantha', 'zira', 'kyoko', 'o-ren', 'anna', 'katja', 'helena', 'google uk english female', 'microsoft aria', 'microsoft jenny', 'nanami', 'aoi'];
  const maleHints = ['male', 'man', 'daniel', 'david', 'otoya', 'hattori', 'stefan', 'yannick', 'google uk english male', 'microsoft guy', 'microsoft christopher', 'keita', 'daichi'];
  const find = (hints) => voices.find((v) => hints.some((h) => v.name.toLowerCase().includes(h)));
  let female = find(femaleHints);
  let male = find(maleHints);
  if (!female && voices.length) female = voices[0];
  if (!male && voices.length > 1) male = voices.find((v) => v !== female) || voices[0];
  if (!male) male = female;
  return { female, male, count: voices.length };
}

function speakDialogue(lines, lang, statusEl) {
  if (!('speechSynthesis' in window)) {
    statusEl.innerHTML = '<div class="error-box">⚠️ 这个环境不支持语音合成（speechSynthesis）。</div>';
    return;
  }
  speechSynthesis.cancel();
  const prefix = lang === 'en' ? 'en' : lang === 'ja' ? 'ja' : 'de';
  const { female, male, count } = pickVoices(prefix);
  if (!count) {
    statusEl.innerHTML = `<div class="error-box">⚠️ 系统里没找到 ${lang} 语音包。请到 macOS「系统设置 → 辅助功能 → 朗读内容 → 系统声音」下载对应语言的声音后再试。</div>`;
    return;
  }
  const sameVoice = female && male && female.name === male.name;
  statusEl.innerHTML = `<div class="info-box">🔊 女声：${esc(female ? female.name : '默认')} ｜ 男声：${esc(male ? male.name : '默认')}${sameVoice ? '<br>⚠️ 系统里该语言只有一个声音，男女声暂时同声。请到 macOS 系统设置下载更多声音（见 README）。' : ''}</div>`;
  lines.forEach((line) => {
    const u = new SpeechSynthesisUtterance(line.text);
    u.lang = lang === 'en' ? 'en-GB' : lang === 'ja' ? 'ja-JP' : 'de-DE';
    u.voice = line.who === 'female' ? female : male;
    u.rate = lang === 'ja' ? 0.92 : 0.95;
    // 即使同声，也用音调区分男女，避免完全听不出谁在说话
    u.pitch = line.who === 'female' ? 1.15 : 0.85;
    speechSynthesis.speak(u);
  });
}
function speakWord(text, lang) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang === 'en' ? 'en-GB' : lang === 'ja' ? 'ja-JP' : 'de-DE';
  const { female } = pickVoices(lang === 'en' ? 'en' : lang === 'ja' ? 'ja' : 'de');
  if (female) u.voice = female;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}
if ('speechSynthesis' in window) speechSynthesis.getVoices();

// ---------- 通用：词汇背诵 ----------
function renderVocab(container, langKey, cards, speakLang) {
  const progressKey = 'vocab-progress-' + langKey;
  let progress = store.get(progressKey, {});
  let queue = Logic.dueCards(cards, progress, Date.now());
  let idx = 0;
  let flipped = false;
  let roundWrong = [];

  function header() {
    const learned = cards.filter((c) => progress[c.id] && progress[c.id].box >= 3).length;
    const wrong = Logic.wrongCards(cards, progress).length;
    return `<div class="small">词库 ${cards.length} 词 · 已掌握（间隔≥4天）${learned} · 错词待回收 ${wrong} · 本轮待练 ${queue.length}</div>
      <div class="progress-bar"><div style="width:${cards.length ? (learned / cards.length) * 100 : 0}%"></div></div>`;
  }

  function draw() {
    if (!queue.length || idx >= queue.length) {
      container.innerHTML = header() + `
        <div class="card" style="text-align:center;padding:36px">
          <div style="font-size:40px">🎉</div>
          <p style="margin:12px 0">这一轮练完了。${roundWrong.length ? `刚才不认识的 ${roundWrong.length} 个词已经回收，可以马上再练一轮。` : '到期词都清完了，按间隔复习的节奏明天再来。'}</p>
          <div class="btn-row" style="justify-content:center">
            ${roundWrong.length ? '<button class="btn primary" id="v-again-wrong">只练刚才的错词</button>' : ''}
            <button class="btn" id="v-again-all">全部词再练一遍</button>
          </div>
        </div>`;
      const aw = $('#v-again-wrong', container);
      if (aw) aw.onclick = () => { queue = roundWrong.slice(); roundWrong = []; idx = 0; flipped = false; draw(); };
      $('#v-again-all', container).onclick = () => { queue = cards.slice(); roundWrong = []; idx = 0; flipped = false; draw(); };
      return;
    }
    const card = queue[idx];
    const frontExtra = card.ipa ? `<div class="vocab-ipa">${esc(card.ipa)}</div>` : '';
    const back = flipped ? `
      ${card.reading ? `<div class="vocab-ipa">${esc(card.reading)}</div>` : ''}
      <div class="vocab-zh">${esc(card.pos ? card.pos + ' ' : '')}${esc(card.zh)}${card.scene ? ` <span class="small">【${esc(card.scene)}】</span>` : ''}</div>
      <div class="vocab-example">${esc(card.example)}<br>${esc(card.exampleZh)}</div>` : '<div class="vocab-hint">点击卡片看释义</div>';
    container.innerHTML = header() + `
      <div class="card vocab-card" id="v-card">
        <div class="small">第 ${idx + 1} / ${queue.length} 个</div>
        <div class="vocab-word">${esc(card.word)}</div>
        ${frontExtra}
        ${back}
      </div>
      <div class="btn-row" style="justify-content:center">
        <button class="btn" id="v-speak">🔊 朗读</button>
        ${flipped
          ? '<button class="btn bad" id="v-no">✗ 不认识</button><button class="btn good" id="v-yes">✓ 认识</button>'
          : '<button class="btn primary" id="v-flip">看释义</button>'}
      </div>`;
    $('#v-card', container).onclick = () => { if (!flipped) { flipped = true; draw(); } };
    const flipBtn = $('#v-flip', container);
    if (flipBtn) flipBtn.onclick = () => { flipped = true; draw(); };
    $('#v-speak', container).onclick = (e) => { e.stopPropagation(); speakWord(card.word.replace(/^(der|die|das)\s+/, ''), speakLang); };
    const yes = $('#v-yes', container);
    const no = $('#v-no', container);
    if (yes) yes.onclick = () => answer(true);
    if (no) no.onclick = () => answer(false);
    function answer(known) {
      progress[card.id] = Logic.reviewCard(progress[card.id], known, Date.now());
      store.set(progressKey, progress);
      if (!known) roundWrong.push(card);
      idx += 1; flipped = false; draw();
    }
  }
  draw();
}

// ---------- 通用：听力对话 ----------
function renderDialogue(container, dialogue, lang) {
  let hidden = true;
  function draw() {
    container.innerHTML = `
      <h2>🎧 听力对话：${esc(dialogue.title)}</h2>
      <p class="sub">一男一女双声朗读。先听两遍，再看原文对照。</p>
      <div id="d-status"></div>
      <div class="card">
        ${dialogue.lines.map((l) => `
          <div class="dialogue-line">
            <div class="who ${l.who}">${l.who === 'female' ? '👩 女' : '👨 男'}</div>
            <div class="${hidden ? 'blurred' : ''}">${esc(l.text)}</div>
          </div>`).join('')}
        ${hidden ? '' : `<div class="explanation"><b>中文翻译</b><br>${esc(dialogue.translation)}</div>`}
      </div>
      <div class="btn-row">
        <button class="btn primary" id="d-play">▶ 播放对话（男女双声）</button>
        <button class="btn" id="d-stop">■ 停止</button>
        <button class="btn" id="d-toggle">${hidden ? '显示原文和翻译' : '隐藏原文'}</button>
      </div>`;
    $('#d-play', container).onclick = () => speakDialogue(dialogue.lines, lang, $('#d-status', container));
    $('#d-stop', container).onclick = () => speechSynthesis.cancel();
    $('#d-toggle', container).onclick = () => { hidden = !hidden; draw(); };
  }
  draw();
}

// ---------- 通用：题目 ----------
function renderQuiz(container, questions) {
  let idx = 0;
  let picked = -1;
  let score = 0;
  function draw() {
    if (idx >= questions.length) {
      container.innerHTML = `<div class="card" style="text-align:center;padding:32px">
        <div style="font-size:36px">${score === questions.length ? '🏆' : '📝'}</div>
        <p style="margin:10px 0">做完了：${score} / ${questions.length} 题答对。</p>
        <button class="btn primary" id="q-restart">再做一遍</button></div>`;
      $('#q-restart', container).onclick = () => { idx = 0; picked = -1; score = 0; draw(); };
      return;
    }
    const q = questions[idx];
    container.innerHTML = `
      <div class="small">第 ${idx + 1} / ${questions.length} 题</div>
      <div class="card">
        <div class="quiz-q">${esc(q.q)}</div>
        ${q.options.map((o, i) => {
          let cls = 'option';
          if (picked >= 0 && i === q.answer) cls += ' correct';
          if (picked === i && i !== q.answer) cls += ' wrong';
          return `<button class="${cls}" data-i="${i}" ${picked >= 0 ? 'disabled' : ''}>${'ABCD'[i]}. ${esc(o)}</button>`;
        }).join('')}
        ${picked >= 0 ? `<div class="explanation">
            <b>${picked === q.answer ? '✅ 答对了' : '❌ 答错了，正确答案是 ' + 'ABCD'[q.answer]}</b><br>
            <b>解析：</b>${esc(q.explanation)}<br>
            <b>翻译：</b>${esc(q.translation)}
          </div>
          <div class="btn-row"><button class="btn primary" id="q-next">${idx + 1 >= questions.length ? '看结果' : '下一题'}</button></div>` : ''}
      </div>`;
    container.querySelectorAll('.option').forEach((b) => {
      b.onclick = () => {
        picked = Number(b.dataset.i);
        if (picked === q.answer) score += 1;
        draw();
      };
    });
    const next = $('#q-next', container);
    if (next) next.onclick = () => { idx += 1; picked = -1; draw(); };
  }
  draw();
}

// ---------- AI 生成题目 ----------
async function aiGenerateQuiz(langName, requirements, container, quizContainer) {
  container.innerHTML = '<div class="info-box">🤖 正在调用 AI 生成题目…（几秒钟）</div>';
  const prompt = `你是${langName}老师。生成 3 道选择题。要求：${requirements}
只输出 JSON 数组，不要任何其他文字。格式：
[{"q":"题干","options":["A选项","B选项","C选项","D选项"],"answer":0,"explanation":"详细解析（中文，讲清为什么对、其他为什么错）","translation":"题干或关键句的中文翻译"}]
answer 是正确选项的下标（0-3），正确答案位置要随机，不要全是 0。`;
  try {
    const { content } = await window.api.aiChat([{ role: 'user', content: prompt }], 'generate-quiz-' + langName);
    const questions = Logic.parseAIJson(content);
    if (!Array.isArray(questions) || !questions.length) throw new Error('AI 返回的题目格式不对，请重试一次。');
    container.innerHTML = '<div class="ok-box">✅ AI 已生成新题，在下面作答。</div>';
    renderQuiz(quizContainer, questions);
    refreshApiStatus();
  } catch (e) {
    showError(container, e);
  }
}

// ---------- 页面 ----------
function langPage(el, cfg) {
  el.innerHTML = `
    <h1>${cfg.title}</h1>
    <p class="sub">${cfg.sub}</p>
    <div class="tabs">
      <button data-tab="vocab" class="active">🃏 词汇背诵</button>
      <button data-tab="listening">🎧 听力对话</button>
      <button data-tab="quiz">✍️ 练习题</button>
      ${cfg.extraTab ? `<button data-tab="extra">${cfg.extraTab.label}</button>` : ''}
    </div>
    <div id="tab-body"></div>`;
  const body = $('#tab-body', el);
  const tabs = el.querySelectorAll('.tabs button');
  function show(tab) {
    tabs.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    speechSynthesis && speechSynthesis.cancel();
    if (tab === 'vocab') renderVocab(body, cfg.key, cfg.data.vocab, cfg.speakLang);
    if (tab === 'listening') renderDialogue(body, cfg.data.dialogue, cfg.speakLang);
    if (tab === 'quiz') {
      body.innerHTML = `
        <h2>✍️ 练习题（内置示例，离线可做）</h2>
        <div id="quiz-box"></div>
        <div class="card">
          <b>🤖 AI 生成新题</b>
          <p class="small" style="margin:6px 0">填好 API Key 后可用，实时生成。没填 Key 时会明确报错，不会假装生成。</p>
          <div id="ai-quiz-status"></div>
          <button class="btn primary" id="ai-quiz-btn">AI 生成 3 道新题</button>
        </div>`;
      renderQuiz($('#quiz-box', body), cfg.data.quiz);
      $('#ai-quiz-btn', body).onclick = () =>
        aiGenerateQuiz(cfg.aiName, cfg.aiRequirements, $('#ai-quiz-status', body), $('#quiz-box', body));
    }
    if (tab === 'extra' && cfg.extraTab) cfg.extraTab.render(body);
  }
  tabs.forEach((b) => { b.onclick = () => show(b.dataset.tab); });
  show('vocab');
}

const renderers = {
  home() {
    const el = $('#page-home');
    const diary = store.get('diary', []);
    const stats = ['english', 'japanese', 'german'].map((k) => {
      const p = store.get('vocab-progress-' + k, {});
      const learned = Object.values(p).filter((x) => x.box >= 3).length;
      const seen = Object.keys(p).length;
      return { k, learned, seen };
    });
    const names = { english: '🇬🇧 英语（雅思）', japanese: '🇯🇵 日语（N1）', german: '🇩🇪 德语（移民）' };
    el.innerHTML = `
      <h1>🏠 首页</h1>
      <p class="sub">每天打开这里：先清到期词，再听一段对话，晚上写日记。</p>
      <div class="grid">
        ${stats.map((s) => `<div class="card"><div class="stat-num">${s.learned}</div><div class="stat-label">${names[s.k]} 已掌握词（共练过 ${s.seen}）</div></div>`).join('')}
        <div class="card"><div class="stat-num">${diary.length}</div><div class="stat-label">📔 日记篇数</div></div>
      </div>
      <div class="card">
        <h2 style="margin-top:0">🚀 快速开始</h2>
        <p class="small">第一版测试顺序建议：① 英语词汇背诵翻卡 → ② 听力播放听男女双声 → ③ 日语练习题看解析翻译 → ④ 德语音标课 → ⑤ 写一篇日记并导出 → ⑥ API 设置填智谱免费 Key 测试连接。</p>
        <div class="btn-row">
          <button class="btn primary" data-goto="english">开始英语</button>
          <button class="btn" data-goto="japanese">日语</button>
          <button class="btn" data-goto="german">德语</button>
          <button class="btn" data-goto="diary">写日记</button>
          <button class="btn" data-goto="settings">API 设置</button>
        </div>
      </div>`;
  },

  english() {
    langPage($('#page-english'), {
      key: 'english', speakLang: 'en', data: SEED.english,
      title: '🇬🇧 英语 · 雅思方向',
      sub: '地道表达优先，按雅思听力/阅读/写作/口语的结构练。词汇先背熟，听力一男一女双声。',
      aiName: '雅思英语',
      aiRequirements: '雅思难度（目标 6.5 分左右），考地道表达和学术词汇搭配，题干用英文，解析用中文讲清地道说法和中式英语的区别。',
    });
  },

  japanese() {
    langPage($('#page-japanese'), {
      key: 'japanese', speakLang: 'ja', data: SEED.japanese,
      title: '🇯🇵 日语 · JLPT N1 方向',
      sub: '词汇背诵加强；每道题都有详细中文解析和翻译；听力一男一女双声。',
      aiName: 'JLPT N1 日语',
      aiRequirements: 'JLPT N1 词汇/语法难度，题干用日语，解析必须详细明白（中文，讲清词义、读音、为什么对、其他选项为什么错），translation 给整句中文翻译。',
    });
  },

  german() {
    langPage($('#page-german'), {
      key: 'german', speakLang: 'de', data: SEED.german,
      title: '🇩🇪 德语 · 移民落地',
      sub: '按移民要学的内容：租房、看医生、银行、政府办事、工作。单词都附 IPA 音标，先学音标再拼读。',
      aiName: '移民德语（A1-B1）',
      aiRequirements: 'A1-B1 移民生活场景（租房、看医生、银行、政府办事、工作），题目里的德语单词必须附 IPA 音标，解析用中文。',
      extraTab: {
        label: '🔤 音标入门课',
        render(body) {
          body.innerHTML = `
            <h2>🔤 德语音标入门：会音标就会拼读</h2>
            <p class="sub">德语拼写和发音对应很规律。记住这张表，看到生词先按字母组合拆开读，再对照词卡上的 IPA 验证。点例句旁的按钮听发音。</p>
            <div class="card"><table>
              <tr><th>字母组合</th><th>音标</th><th>怎么读</th><th>例子</th></tr>
              ${SEED.german.phonetics.map((p, i) => `<tr>
                <td><b>${esc(p.letters)}</b></td><td>${esc(p.ipa)}</td><td>${esc(p.tip)}</td>
                <td>${esc(p.example)} <button class="link-btn" data-speak="${i}">🔊</button></td></tr>`).join('')}
            </table></div>
            <div class="info-box">拼读练习法：拿词卡上的词，先遮住音标自己拼读，再点 🔊 对照。错得最多的组合就是你下一步要专门练的。</div>`;
          body.querySelectorAll('[data-speak]').forEach((b) => {
            b.onclick = () => {
              const ex = SEED.german.phonetics[Number(b.dataset.speak)].example;
              const word = ex.split(' ')[0].replace(/^(der|die|das)$/, '') || ex.split(' ')[1] || ex;
              speakWord(word, 'de');
            };
          });
        },
      },
    });
  },

  diary() {
    const el = $('#page-diary');
    let entries = store.get('diary', []);
    const today = new Date().toISOString().slice(0, 10);
    el.innerHTML = `
      <h1>📔 日记</h1>
      <p class="sub">写下来，存本地。AI 整理需要先填 API Key；导出随时可用。</p>
      <div class="card">
        <label class="field"><span>日期</span><input type="date" id="d-date" value="${today}"></label>
        <label class="field"><span>内容</span><textarea id="d-body" rows="6" placeholder="今天发生了什么、想到了什么，随便写几句…"></textarea></label>
        <div id="d-status"></div>
        <div class="btn-row">
          <button class="btn primary" id="d-save">保存日记</button>
          <button class="btn" id="d-ai">🤖 AI 整理这篇</button>
          <button class="btn" id="d-export-md">导出 Markdown</button>
          <button class="btn" id="d-export-json">导出 JSON</button>
        </div>
      </div>
      <div class="card">
        <label class="field"><span>搜索日记</span><input type="text" id="d-search" placeholder="输入关键词…"></label>
        <div id="d-list"></div>
      </div>`;

    function drawList() {
      const kw = $('#d-search', el).value.trim();
      const list = entries
        .filter((e) => !kw || e.body.includes(kw) || e.date.includes(kw))
        .slice().sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
      $('#d-list', el).innerHTML = list.length ? list.map((e) => `
        <div class="diary-item">
          <span class="diary-date">${esc(e.date)}</span>
          <button class="link-btn danger" data-del="${e.id}">删除</button>
          <div class="diary-body">${esc(e.body)}</div>
        </div>`).join('') : '<p class="small">还没有日记，或没搜到。</p>';
      el.querySelectorAll('[data-del]').forEach((b) => {
        b.onclick = () => {
          if (!confirm('确定删除这篇日记？')) return;
          entries = entries.filter((e) => e.id !== Number(b.dataset.del));
          store.set('diary', entries);
          drawList(); toast('已删除');
        };
      });
    }
    drawList();
    $('#d-search', el).oninput = drawList;

    $('#d-save', el).onclick = () => {
      const body = $('#d-body', el).value.trim();
      const date = $('#d-date', el).value || today;
      if (!body) { showError($('#d-status', el), new Error('日记内容是空的，先写几句再保存。')); return; }
      entries.push({ id: Date.now(), date, body });
      store.set('diary', entries);
      $('#d-body', el).value = '';
      $('#d-status', el).innerHTML = '<div class="ok-box">✅ 已保存到本地。</div>';
      drawList();
    };

    $('#d-ai', el).onclick = async () => {
      const body = $('#d-body', el).value.trim();
      if (!body) { showError($('#d-status', el), new Error('先写点内容，AI 才能帮你整理。')); return; }
      $('#d-status', el).innerHTML = '<div class="info-box">🤖 AI 整理中…</div>';
      try {
        const { content } = await window.api.aiChat([{
          role: 'user',
          content: `把下面这篇日记整理通顺：保留原意和语气，只理顺句子、补上自然分段，不要添加原文没有的事实，不要说教。直接输出整理后的正文。\n\n${body}`,
        }], 'diary-organize');
        $('#d-body', el).value = content.trim();
        $('#d-status', el).innerHTML = '<div class="ok-box">✅ AI 整理好了，检查一遍再点保存。</div>';
        refreshApiStatus();
      } catch (e) { showError($('#d-status', el), e); }
    };

    async function doExport(kind) {
      if (!entries.length) { toast('还没有日记可导出', true); return; }
      const sorted = entries.slice().sort((a, b) => a.date.localeCompare(b.date));
      const content = kind === 'md'
        ? sorted.map((e) => `## ${e.date}\n\n${e.body}\n`).join('\n')
        : JSON.stringify(sorted, null, 2);
      try {
        const r = await window.api.exportFile(`diary.${kind === 'md' ? 'md' : 'json'}`, content);
        if (r.ok) toast('已导出到 ' + r.filePath);
      } catch (e) { showError($('#d-status', el), e); }
    }
    $('#d-export-md', el).onclick = () => doExport('md');
    $('#d-export-json', el).onclick = () => doExport('json');
  },

  async settings() {
    const el = $('#page-settings');
    el.innerHTML = `<h1>⚙️ API 设置</h1><p class="sub">自由挑选 API：填接口地址 + Key + 模型名即可。兼容 OpenAI 格式的接口都能用。</p><div class="card">加载中…</div>`;
    let s;
    try { s = await window.api.getSettings(); }
    catch (e) { showError(el, e); return; }
    const usage = await window.api.getUsage().catch(() => []);
    const sum = Logic.summarizeUsage(usage);
    const dataPath = await window.api.userDataPath().catch(() => '（未知）');
    const upd = window.api.updateInfo ? await window.api.updateInfo().catch(() => null) : null;
    el.innerHTML = `
      <h1>⚙️ API 设置</h1>
      <p class="sub">自由挑选 API：填接口地址 + Key + 模型名即可。兼容 OpenAI 格式的接口都能用。Key 加密存储（macOS 钥匙串），不明文落盘。</p>
      <div class="card">
        <h2 style="margin-top:0">一键预设</h2>
        <div class="btn-row" style="margin-top:0">
          <button class="btn" data-preset="zhipu">智谱 GLM（免费）</button>
          <button class="btn" data-preset="groq">Groq（免费额度）</button>
          <button class="btn" data-preset="openrouter">OpenRouter（免费模型）</button>
        </div>
        <p class="small" style="margin-top:8px">智谱注册拿 Key：打开 open.bigmodel.cn 注册 → 控制台 → API Keys → 创建。glm-4.7-flash 官方标免费。详见 README。</p>
      </div>
      <div class="card">
        <label class="field"><span>接口地址 Base URL</span><input type="text" id="s-base" value="${esc(s.baseUrl)}"></label>
        <label class="field"><span>模型名 Model</span><input type="text" id="s-model" value="${esc(s.model)}"></label>
        <label class="field"><span>API Key ${s.hasKey ? '（已保存，留空表示不修改）' : '（还没填）'}</span>
          <input type="password" id="s-key" placeholder="${s.hasKey ? '••••••••（已加密保存）' : '粘贴你的 API Key'}"></label>
        <div id="s-status"></div>
        <div class="btn-row">
          <button class="btn primary" id="s-save">保存设置</button>
          <button class="btn" id="s-test">测试连接</button>
          ${s.hasKey ? '<button class="btn bad" id="s-clear">清除已保存的 Key</button>' : ''}
        </div>
      </div>
      <div class="card">
        <h2 style="margin-top:0">🔄 软件更新</h2>
        <p class="small">当前版本：<strong>${esc(upd ? upd.currentVersion : '未知')}</strong>${upd && upd.installedUpdateVersion ? `（外壳 ${esc(upd.shellVersion)} + 热更新 ${esc(upd.installedUpdateVersion)}）` : ''}</p>
        <p class="small" style="margin-top:6px">提了修改建议、Muse 改完发版后，点下面按钮即可一键更新，不用重新下载安装包。数据和 Key 不受影响。</p>
        <div id="u-status" style="margin-top:10px"></div>
        <div class="btn-row">
          <button class="btn primary" id="u-check">检查更新</button>
        </div>
      </div>
      <div class="card">
        <h2 style="margin-top:0">📊 调用用量</h2>
        <div class="grid">
          <div><div class="stat-num">${sum.calls}</div><div class="stat-label">总调用次数</div></div>
          <div><div class="stat-num">${sum.totalTokens}</div><div class="stat-label">总 token（接口有返回时统计）</div></div>
        </div>
        ${usage.length ? `<table style="margin-top:14px"><tr><th>时间</th><th>用途</th><th>模型</th><th>token</th></tr>
          ${usage.slice(-10).reverse().map((u) => `<tr><td>${esc(new Date(u.time).toLocaleString())}</td><td>${esc(u.purpose)}</td><td>${esc(u.model)}</td><td>${u.totalTokens ?? '—'}</td></tr>`).join('')}
        </table>` : '<p class="small" style="margin-top:10px">还没有调用记录。填好 Key 点「测试连接」就会有第一条。</p>'}
        <p class="small" style="margin-top:12px">数据目录：${esc(dataPath)}（设置、用量记录在这里；日记和学习进度在 App 本地存储里，可在日记页导出备份）</p>
      </div>`;

    const presets = {
      zhipu: { base: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.7-flash' },
      groq: { base: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b' },
      openrouter: { base: 'https://openrouter.ai/api/v1', model: 'openrouter/free' },
    };
    el.querySelectorAll('[data-preset]').forEach((b) => {
      b.onclick = () => {
        const p = presets[b.dataset.preset];
        $('#s-base', el).value = p.base;
        $('#s-model', el).value = p.model;
        toast('已填入预设，粘贴 Key 后点保存');
      };
    });

    $('#s-save', el).onclick = async () => {
      try {
        await window.api.saveSettings({
          baseUrl: $('#s-base', el).value.trim(),
          model: $('#s-model', el).value.trim(),
          apiKey: $('#s-key', el).value.trim(),
        });
        $('#s-status', el).innerHTML = '<div class="ok-box">✅ 已保存。Key 已加密存储。</div>';
        refreshApiStatus();
        setTimeout(() => renderers.settings(), 600);
      } catch (e) { showError($('#s-status', el), e); }
    };

    $('#s-test', el).onclick = async () => {
      $('#s-status', el).innerHTML = '<div class="info-box">🔌 测试中…</div>';
      try {
        const r = await window.api.aiTest();
        $('#s-status', el).innerHTML = `<div class="ok-box">✅ 连接成功！模型回复：「${esc(r.reply)}」${r.usage ? `（本次 ${r.usage.total_tokens ?? '?'} token）` : ''}</div>`;
        refreshApiStatus();
      } catch (e) { showError($('#s-status', el), e); }
    };

    const uCheck = $('#u-check', el);
    if (uCheck) uCheck.onclick = async () => {
      const box = $('#u-status', el);
      uCheck.disabled = true;
      box.innerHTML = '<div class="info-box">🔄 正在检查更新…</div>';
      try {
        const r = await window.api.checkAndInstallUpdate();
        if (r.status === 'up-to-date') {
          box.innerHTML = `<div class="ok-box">✅ 已是最新版本（${esc(r.currentVersion)}），不用更新。</div>`;
        } else if (r.status === 'requires-reinstall') {
          box.innerHTML = `<div class="info-box">⚠️ 有新版 ${esc(r.latestVersion)}，但${esc(r.message || '需要重新下载安装包。')}${r.notes ? '<br>更新说明：' + esc(r.notes) : ''}</div>`;
        } else if (r.status === 'installed') {
          box.innerHTML = `<div class="ok-box">✅ 已更新到 ${esc(r.currentVersion)}${r.notes ? '：' + esc(r.notes) : ''}，正在重新加载…</div>`;
          setTimeout(() => window.api.reloadAfterUpdate(), 800);
          return;
        }
      } catch (e) {
        showError(box, e);
      }
      uCheck.disabled = false;
    };

    const clear = $('#s-clear', el);
    if (clear) clear.onclick = async () => {
      if (!confirm('确定清除已保存的 API Key？')) return;
      await window.api.clearKey();
      toast('Key 已清除');
      refreshApiStatus();
      renderers.settings();
    };
  },
};

document.addEventListener('click', (e) => { const b = e.target.closest('[data-goto]'); if (b) goto(b.dataset.goto); });
refreshApiStatus();
renderers.home();
