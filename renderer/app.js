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
  if (speakingCleanup && page !== 'speaking') { speakingCleanup(); speakingCleanup = null; }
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

// ---------- 口语练习 ----------
let speakingCleanup = null; // 切页时停掉录音/识别，避免后台占麦克风

const SPEAKING_LANGS = {
  english: { name: '🇬🇧 英语 · 雅思口语', recLang: 'en-US', gradeName: '雅思口语' },
  japanese: { name: '🇯🇵 日语口语', recLang: 'ja-JP', gradeName: '日语口语' },
  german: { name: '🇩🇪 德语口语 · 移民场景', recLang: 'de-DE', gradeName: '德语口语' },
};

function speakingGradeHtml(result) {
  if (!result || typeof result !== 'object') {
    return `<div class="explanation" style="white-space:pre-wrap">${esc(String(result || ''))}</div>`;
  }
  const dims = Array.isArray(result.dimensions) ? result.dimensions : [];
  const corrs = Array.isArray(result.corrections) ? result.corrections : [];
  const exprs = Array.isArray(result.expressions) ? result.expressions : [];
  return `
    <div class="grade-head">
      <div><div class="stat-num">${esc(result.score || '—')}</div><div class="stat-label">分数段 / 等级</div></div>
      <p style="flex:1;line-height:1.7">${esc(result.summary || '')}</p>
    </div>
    ${dims.length ? `<h2>分项点评</h2>${dims.map((d) => `<div class="explanation" style="margin-top:8px"><b>${esc(d.name || '')}</b><br>${esc(d.comment || '')}</div>`).join('')}` : ''}
    ${corrs.length ? `<h2>逐句修改</h2>${corrs.map((c) => `<div class="explanation" style="margin-top:8px">
      <span class="corr-original">${esc(c.original || '')}</span><br>
      → <b>${esc(c.better || '')}</b><br><span class="small">${esc(c.why || '')}</span></div>`).join('')}` : ''}
    ${exprs.length ? `<h2>地道表达替换</h2><div class="card" style="margin-bottom:0">${exprs.map((e) => `<p style="margin:6px 0"><b>${esc(e.text || '')}</b> <span class="small">${esc(e.zh || '')}</span></p>`).join('')}</div>` : ''}
    ${result.nextTip ? `<div class="info-box">🎯 下次最该改的一件事：${esc(result.nextTip)}</div>` : ''}`;
}

function renderSpeaking(el) {
  let lang = 'english';
  let topic = SEED.speaking[lang][0];
  let recording = false;
  let startedAt = 0;
  let durationSec = 0;
  let timerId = null;
  let stream = null;
  let recorder = null;
  let chunks = [];
  let audioUrl = null;
  let recognition = null;
  let recognitionFailed = false;
  let baseTranscript = '';
  let finalTranscript = '';

  function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }
  function stopRecognition() {
    if (recognition) { try { recognition.onend = null; recognition.stop(); } catch { /* 已停 */ } recognition = null; }
  }
  function stopStream() {
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  }
  speakingCleanup = () => {
    stopTimer(); stopRecognition();
    if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch { /* 忽略 */ } }
    stopStream();
    if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
    recording = false;
  };

  function statusBox(html) { const s = $('#sp-status', el); if (s) s.innerHTML = html; }
  function recStatusBox(html) { const s = $('#sp-rec-status', el); if (s) s.innerHTML = html; }

  function recognitionSupport() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function startRecognition() {
    const Ctor = recognitionSupport();
    const ta = $('#sp-transcript', el);
    if (!Ctor) {
      recognitionFailed = true;
      recStatusBox('<div class="info-box">⚠️ 当前环境没有语音识别接口，无法自动转写。录音和回放不受影响：请听回放后手动把你说的话打进下面转写框（也可以用 macOS 系统听写：连按两下 Fn 键口述），再点 AI 批改。</div>');
      return;
    }
    baseTranscript = ta.value ? ta.value.replace(/\s+$/, '') + ' ' : '';
    finalTranscript = '';
    recognition = new Ctor();
    recognition.lang = SPEAKING_LANGS[lang].recLang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) finalTranscript += r[0].transcript;
        else interim += r[0].transcript;
      }
      ta.value = baseTranscript + finalTranscript + interim;
    };
    recognition.onerror = (event) => {
      const code = event.error || 'unknown';
      if (code === 'no-speech' || code === 'aborted') return; // 没说话/主动停止，不算失败
      recognitionFailed = true;
      stopRecognition();
      const reasons = {
        network: '识别服务连不上（Electron 内置浏览器通常不支持在线语音识别，这是已知限制）',
        'service-not-allowed': '系统不允许这个 App 使用语音识别服务',
        'not-allowed': '麦克风或语音识别权限被拒绝',
        'audio-capture': '抓不到麦克风音频',
        'language-not-supported': '不支持所选语言的识别',
      };
      recStatusBox(`<div class="error-box">⚠️ 语音识别失败（${esc(code)}）：${esc(reasons[code] || '未知原因')}。录音还在继续，你可以听回放后手动把说的话打进转写框（或连按两下 Fn 用系统听写），照样能 AI 批改。</div>`);
    };
    recognition.onend = () => {
      // 还在录音且没失败时自动重启识别（浏览器会因停顿自动结束）
      if (recording && !recognitionFailed && recognition) {
        try { recognition.start(); } catch { /* 重启失败就靠手动输入 */ }
      }
    };
    try {
      recognition.start();
      recStatusBox('<div class="info-box">🎧 语音识别已开启，转写会实时出现在下面文本框，可随时修改。</div>');
    } catch (e) {
      recognitionFailed = true;
      recStatusBox(`<div class="error-box">⚠️ 语音识别启动失败：${esc(e.message)}。请手动输入转写文本，录音回放不受影响。</div>`);
    }
  }

  async function startRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      statusBox('<div class="error-box">⚠️ 当前环境不支持录音（没有 mediaDevices 接口）。你仍可直接在转写框打字练习，再点 AI 批改。</div>');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      statusBox('<div class="error-box">⚠️ 当前环境不支持 MediaRecorder 录音。你仍可直接在转写框打字练习，再点 AI 批改。</div>');
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const hints = {
        NotAllowedError: '麦克风权限被拒绝。请到 macOS「系统设置 → 隐私与安全性 → 麦克风」里允许「我的学习台」，然后重启 App 再试。',
        NotFoundError: '没找到麦克风设备，检查一下耳机/麦克风连接。',
        NotReadableError: '麦克风被其他软件占用，关掉占用它的软件再试。',
      };
      statusBox(`<div class="error-box">⚠️ 录音启动失败（${esc(e.name || 'Error')}）：${esc(hints[e.name] || e.message)}</div>`);
      return;
    }
    chunks = [];
    recognitionFailed = false;
    if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      stopStream();
      if (chunks.length) {
        audioUrl = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
        const player = $('#sp-player', el);
        if (player) { player.src = audioUrl; player.classList.remove('hidden'); }
      }
    };
    recorder.start();
    recording = true;
    startedAt = Date.now();
    durationSec = 0;
    drawControls();
    statusBox('<div class="info-box"><span class="rec-dot"></span> 正在录音…说完点「停止」。最长录 5 分钟会自动停。</div>');
    const timerEl = $('#sp-timer', el);
    timerId = setInterval(() => {
      durationSec = (Date.now() - startedAt) / 1000;
      if (timerEl) timerEl.textContent = Logic.formatDuration(durationSec);
      if (durationSec >= 300) stopRecording('已录满 5 分钟，自动停止。');
    }, 250);
    startRecognition();
  }

  function stopRecording(note) {
    if (!recording) return;
    recording = false;
    durationSec = (Date.now() - startedAt) / 1000;
    stopTimer();
    stopRecognition();
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    else stopStream();
    drawControls();
    statusBox(`<div class="ok-box">✅ 录音完成，时长 ${Logic.formatDuration(durationSec)}。${esc(note || '')}先听回放、检查转写文本对不对，再点「AI 批改」。</div>`);
  }

  function drawControls() {
    const btn = $('#sp-record', el);
    if (btn) {
      btn.textContent = recording ? '■ 停止录音' : '● 开始录音';
      btn.className = 'btn ' + (recording ? 'bad' : 'primary');
    }
    const timerEl = $('#sp-timer', el);
    if (timerEl && !recording) timerEl.textContent = Logic.formatDuration(durationSec);
  }

  async function requireKey(box) {
    let s = null;
    try { s = await window.api.getSettings(); } catch { /* 下面统一提示 */ }
    if (s && s.hasKey) return true;
    box.innerHTML = `<div class="error-box">⚠️ 还没有填 API Key，AI 功能用不了。去「API 设置」填智谱免费 Key（注册步骤在设置页），填好回来就能批改。
      <div class="btn-row"><button class="btn primary" data-goto="settings">去填 API Key</button></div></div>`;
    return false;
  }

  async function aiGrade() {
    const box = $('#sp-grade', el);
    const transcript = $('#sp-transcript', el).value.trim();
    if (!transcript) {
      box.innerHTML = '<div class="error-box">⚠️ 转写文本是空的。先录音（识别成功会自动填入），或手动把你说的话打进转写框，再点批改。</div>';
      return;
    }
    if (!(await requireKey(box))) return;
    const btn = $('#sp-grade-btn', el);
    btn.disabled = true;
    box.innerHTML = '<div class="info-box">🤖 AI 批改中…（免费模型高峰期可能要等十几秒，限流会自动重试）</div>';
    try {
      const prompt = Logic.speakingGradePrompt(lang, `${topic.part}：${topic.prompt}`, transcript, durationSec);
      const { content } = await window.api.aiChat([{ role: 'user', content: prompt }], 'speaking-grade-' + lang);
      let result;
      try { result = Logic.parseAIJson(content); }
      catch { result = content.trim(); } // 解析不了就原样展示，不丢批改内容
      const history = store.get('speaking-history', []);
      history.unshift({
        id: Date.now(), time: new Date().toISOString(), lang,
        langName: SPEAKING_LANGS[lang].name, part: topic.part, title: topic.title,
        prompt: topic.prompt, transcript, durationSec: Math.round(durationSec), result,
      });
      store.set('speaking-history', history.slice(0, 100));
      box.innerHTML = '<div class="card" style="margin-bottom:0"><h2 style="margin-top:0">🤖 AI 批改结果</h2>' + speakingGradeHtml(result) + '</div>';
      drawHistory();
      refreshApiStatus();
    } catch (e) {
      showError(box, e);
    }
    btn.disabled = false;
  }

  async function aiNewTopic() {
    const box = $('#sp-status', el);
    if (!(await requireKey(box))) return;
    box.innerHTML = '<div class="info-box">🤖 AI 正在出新题…</div>';
    const specs = {
      english: '一道雅思口语题（Part 1/2/3 随机一种，part 字段写明），prompt 用英文，zh 给中文翻译，tip 用中文给答题技巧。',
      japanese: '一道日语口语会话题（日常会话或意见表达），prompt 用日语，zh 给中文翻译，tip 用中文给答题技巧。',
      german: '一道德语移民生活场景口语题（租房/看医生/银行/政府办事/工作），prompt 用德语，zh 给中文翻译，tip 用中文给答题技巧并附关键词 IPA 音标。',
    };
    try {
      const { content } = await window.api.aiChat([{
        role: 'user',
        content: `生成${specs[lang]}只输出 JSON，不要任何其他文字。格式：{"part":"题型","title":"英文或原文短标题","prompt":"题目","zh":"中文翻译","tip":"答题技巧（中文）"}`,
      }], 'speaking-topic-' + lang);
      const t = Logic.parseAIJson(content);
      if (!t || !t.prompt) throw new Error('AI 返回的题目格式不对，请重试一次。');
      topic = { id: 'ai-' + Date.now(), part: t.part || 'AI 新题', title: t.title || 'AI 新题', prompt: t.prompt, zh: t.zh || '', tip: t.tip || '' };
      draw();
      statusBox('<div class="ok-box">✅ AI 新题已生成，看题准备一下，点「开始录音」作答。</div>');
      refreshApiStatus();
    } catch (e) {
      showError(box, e);
    }
  }

  function drawHistory() {
    const box = $('#sp-history', el);
    if (!box) return;
    const history = store.get('speaking-history', []);
    box.innerHTML = history.length ? history.slice(0, 20).map((h) => `
      <details class="history-item">
        <summary>${esc(new Date(h.time).toLocaleString())} · ${esc(h.langName)} · ${esc(h.part)}「${esc(h.title)}」· ${Logic.formatDuration(h.durationSec)}${h.result && h.result.score ? ' · ' + esc(h.result.score) : ''}
          <button class="link-btn danger" data-del-history="${h.id}">删除</button></summary>
        <div class="explanation" style="margin-top:8px"><b>题目：</b>${esc(h.prompt)}<br><b>我的转写：</b>${esc(h.transcript)}</div>
        ${speakingGradeHtml(h.result)}
      </details>`).join('') : '<p class="small">还没有批改记录。完成一次口语练习并点 AI 批改，结果会存到这里。</p>';
    box.querySelectorAll('[data-del-history]').forEach((b) => {
      b.onclick = (e) => {
        e.preventDefault();
        if (!confirm('确定删除这条口语记录？')) return;
        store.set('speaking-history', store.get('speaking-history', []).filter((h) => h.id !== Number(b.dataset.delHistory)));
        drawHistory();
      };
    });
  }

  function draw() {
    const topics = SEED.speaking[lang];
    el.innerHTML = `
      <h1>🎙️ 口语练习</h1>
      <p class="sub">选题目 → 录音作答 → 检查转写 → AI 批改。批改用你已填的免费 API，自动完成。</p>
      <div class="tabs">
        ${Object.keys(SPEAKING_LANGS).map((k) => `<button data-sp-lang="${k}" class="${k === lang ? 'active' : ''}">${SPEAKING_LANGS[k].name}</button>`).join('')}
      </div>
      <div class="card">
        <h2 style="margin-top:0">选题目</h2>
        <div class="btn-row" style="margin-top:0">
          ${topics.map((t) => `<button class="btn ${t.id === topic.id ? 'primary' : ''}" data-sp-topic="${t.id}">${esc(t.part)} · ${esc(t.title)}</button>`).join('')}
          <button class="btn" id="sp-ai-topic">🤖 AI 出新题</button>
        </div>
        <div class="speaking-topic">
          <div class="small">${esc(topic.part)}</div>
          <div class="quiz-q" style="margin:6px 0">${esc(topic.prompt)}</div>
          ${topic.zh ? `<div class="small">${esc(topic.zh)}</div>` : ''}
          ${topic.tip ? `<div class="info-box">💡 ${esc(topic.tip)}</div>` : ''}
          <button class="btn" id="sp-listen-topic">🔊 朗读题目</button>
        </div>
      </div>
      <div class="card">
        <h2 style="margin-top:0">录音作答</h2>
        <div id="sp-status"></div>
        <div id="sp-rec-status"></div>
        <div class="btn-row" style="align-items:center">
          <button class="btn primary" id="sp-record">● 开始录音</button>
          <span class="speaking-timer" id="sp-timer">0:00</span>
        </div>
        <audio id="sp-player" class="hidden" controls style="width:100%;margin-top:14px"></audio>
        <label class="field" style="margin-top:16px"><span>转写文本（识别结果会出现在这里，可手动修改；识别不可用时直接打字或用系统听写）</span>
          <textarea id="sp-transcript" rows="6" placeholder="录音后识别文字会出现在这里；也可以直接在这里打字练习…"></textarea></label>
        <div class="btn-row">
          <button class="btn primary" id="sp-grade-btn">🤖 AI 批改</button>
          <button class="btn" id="sp-clear-transcript">清空转写</button>
        </div>
        <div id="sp-grade" style="margin-top:14px"></div>
      </div>
      <div class="card">
        <h2 style="margin-top:0">📚 批改历史</h2>
        <div id="sp-history"></div>
      </div>`;

    el.querySelectorAll('[data-sp-lang]').forEach((b) => {
      b.onclick = () => {
        if (recording) stopRecording();
        lang = b.dataset.spLang;
        topic = SEED.speaking[lang][0];
        durationSec = 0;
        draw();
      };
    });
    el.querySelectorAll('[data-sp-topic]').forEach((b) => {
      b.onclick = () => {
        if (recording) stopRecording();
        topic = topics.find((t) => t.id === b.dataset.spTopic) || topics[0];
        durationSec = 0;
        draw();
      };
    });
    $('#sp-ai-topic', el).onclick = aiNewTopic;
    $('#sp-listen-topic', el).onclick = () =>
      speakWord(topic.prompt, lang === 'english' ? 'en' : lang === 'japanese' ? 'ja' : 'de');
    $('#sp-record', el).onclick = () => { recording ? stopRecording() : startRecording(); };
    $('#sp-grade-btn', el).onclick = aiGrade;
    $('#sp-clear-transcript', el).onclick = () => { $('#sp-transcript', el).value = ''; };
    if (!recognitionSupport()) {
      recStatusBox('<div class="info-box">ℹ️ 当前环境没有语音识别接口，录音后不会自动转写（Electron 内置浏览器通常不支持在线语音识别）。替代办法：听回放后手动打字，或在转写框里连按两下 Fn 用 macOS 系统听写。录音、回放和 AI 批改都不受影响。</div>');
    }
    drawHistory();
  }
  draw();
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
          <button class="btn" data-goto="speaking">🎙️ 口语练习</button>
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

  speaking() {
    renderSpeaking($('#page-speaking'));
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
