const { app, BrowserWindow, ipcMain, safeStorage, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const updater = require('./updater');

const SHELL_VERSION = require('./package.json').version;

function updateDir() {
  return path.join(app.getPath('userData'), 'renderer-update');
}
// 当前生效版本 = 外壳版本与已装热更新版本取高
function currentVersion() {
  const installed = updater.installedUpdateVersion(updateDir());
  if (installed && updater.compareVersions(installed, SHELL_VERSION) > 0) return installed;
  return SHELL_VERSION;
}
// 优先加载已下载的热更新 renderer，没有/不比外壳新则用内置版
function rendererIndexPath() {
  const installed = updater.installedUpdateVersion(updateDir());
  if (installed && updater.compareVersions(installed, SHELL_VERSION) >= 0) {
    return path.join(updateDir(), 'renderer', 'index.html');
  }
  return path.join(__dirname, 'renderer', 'index.html');
}

async function fetchWithTimeout(url, ms = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { signal: controller.signal, headers: { 'Cache-Control': 'no-cache' } });
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`请求超时（${ms / 1000} 秒）：${url}。检查网络/代理，GitHub 在国内可能需要代理。`);
    throw new Error(`网络请求失败：${url}（${e.message}）。检查网络/代理。`);
  } finally {
    clearTimeout(timer);
  }
}

const DEFAULTS = {
  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  model: 'glm-4.7-flash',
};

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}
function usageFile() {
  return path.join(app.getPath('userData'), 'usage.json');
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function loadSettings() {
  const s = readJson(settingsFile(), {});
  return {
    baseUrl: s.baseUrl || DEFAULTS.baseUrl,
    model: s.model || DEFAULTS.model,
    encryptedKey: s.encryptedKey || null,
  };
}

function decryptKey(encryptedKey) {
  if (!encryptedKey) return '';
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(encryptedKey, 'base64'));
    }
  } catch (e) {
    throw new Error('API Key 解密失败，可能钥匙串不可用：' + e.message);
  }
  throw new Error('系统加密存储不可用，无法读取 API Key');
}

function recordUsage(entry) {
  const list = readJson(usageFile(), []);
  list.push(entry);
  writeJson(usageFile(), list.slice(-500));
}

async function callAIOnce({ baseUrl, model, apiKey, messages }) {
  const url = baseUrl.replace(/\/+$/, '') + '/chat/completions';
  let res;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + apiKey,
      },
      body: JSON.stringify({ model, messages, temperature: 0.7 }),
      signal: controller.signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') {
      throw new Error('请求超时（30 秒无响应）。智谱是国内接口，如果你开着代理/VPN，先关掉再试；也检查接口地址是否填对。');
    }
    throw new Error('网络请求失败（检查网络/代理/接口地址）：' + e.message);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) {
    const detail = (json && (json.error?.message || json.message)) || text.slice(0, 300);
    throw new Error(`接口返回错误 HTTP ${res.status}：${detail}`);
  }
  const content = json?.choices?.[0]?.message?.content;
  if (!content) throw new Error('接口返回了空内容，原始响应：' + text.slice(0, 300));
  return { content, usage: json.usage || null };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 免费模型高峰期会 429 限流：自动等几秒重试，智谱再自动切备用免费模型
async function callAI(args) {
  const fallbacks = args.baseUrl.includes('bigmodel.cn')
    ? ['glm-4-flash-250414', 'glm-4.5-flash'].filter((m) => m !== args.model)
    : [];
  const models = [args.model, ...fallbacks];
  let lastError;
  for (let i = 0; i < models.length; i++) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await callAIOnce({ ...args, model: models[i] });
      } catch (e) {
        lastError = e;
        if (!/HTTP 429/.test(e.message)) throw e;
        await sleep(attempt === 0 ? 4000 : 8000);
      }
    }
  }
  throw new Error('免费模型现在太忙（HTTP 429 限流），自动重试和切换备用模型都没成功。等几分钟再点一次，或在 API 设置里换一家。原始错误：' + lastError.message);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    title: '我的学习台',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(rendererIndexPath());
}

app.whenReady().then(() => {
  ipcMain.handle('settings:get', () => {
    const s = loadSettings();
    return { baseUrl: s.baseUrl, model: s.model, hasKey: !!s.encryptedKey };
  });

  ipcMain.handle('settings:save', (_e, { baseUrl, model, apiKey }) => {
    const prev = loadSettings();
    let encryptedKey = prev.encryptedKey;
    if (apiKey) {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('系统加密存储不可用，为安全起见拒绝明文保存 Key');
      }
      encryptedKey = safeStorage.encryptString(apiKey).toString('base64');
    }
    writeJson(settingsFile(), { baseUrl, model, encryptedKey });
    return { ok: true, hasKey: !!encryptedKey };
  });

  ipcMain.handle('settings:clearKey', () => {
    const s = loadSettings();
    writeJson(settingsFile(), { baseUrl: s.baseUrl, model: s.model, encryptedKey: null });
    return { ok: true };
  });

  ipcMain.handle('ai:chat', async (_e, { messages, purpose }) => {
    const s = loadSettings();
    if (!s.encryptedKey) {
      throw new Error('还没有填 API Key。请先到「API 设置」填好并保存，或先用内置示例题离线测试。');
    }
    const apiKey = decryptKey(s.encryptedKey);
    const started = Date.now();
    const { content, usage } = await callAI({ baseUrl: s.baseUrl, model: s.model, apiKey, messages });
    recordUsage({
      time: new Date().toISOString(),
      purpose: purpose || 'chat',
      model: s.model,
      promptTokens: usage?.prompt_tokens ?? null,
      completionTokens: usage?.completion_tokens ?? null,
      totalTokens: usage?.total_tokens ?? null,
      ms: Date.now() - started,
    });
    return { content, usage };
  });

  ipcMain.handle('ai:test', async () => {
    const s = loadSettings();
    if (!s.encryptedKey) throw new Error('还没有填 API Key，先填好保存再测试。');
    const apiKey = decryptKey(s.encryptedKey);
    const { content, usage } = await callAI({
      baseUrl: s.baseUrl,
      model: s.model,
      apiKey,
      messages: [{ role: 'user', content: '只回复两个字：你好' }],
    });
    recordUsage({
      time: new Date().toISOString(), purpose: 'test-connection', model: s.model,
      promptTokens: usage?.prompt_tokens ?? null,
      completionTokens: usage?.completion_tokens ?? null,
      totalTokens: usage?.total_tokens ?? null, ms: null,
    });
    return { reply: content.trim().slice(0, 100), usage };
  });

  ipcMain.handle('usage:get', () => readJson(usageFile(), []));

  ipcMain.handle('file:export', async (_e, { filename, content }) => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      defaultPath: filename,
      filters: [{ name: '文本', extensions: ['md', 'json', 'txt'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    fs.writeFileSync(filePath, content, 'utf8');
    return { ok: true, filePath };
  });

  ipcMain.handle('app:userDataPath', () => app.getPath('userData'));

  ipcMain.handle('update:info', () => ({
    currentVersion: currentVersion(),
    shellVersion: SHELL_VERSION,
    installedUpdateVersion: updater.installedUpdateVersion(updateDir()),
    manifestUrl: updater.MANIFEST_URL,
  }));

  // 一键检查并安装：拉 manifest → 比较 → 下载校验替换。失败抛错显形。
  ipcMain.handle('update:checkAndInstall', async () => {
    const res = await fetchWithTimeout(updater.MANIFEST_URL + '?t=' + Date.now());
    if (!res.ok) throw new Error(`拉取更新清单失败 HTTP ${res.status}：${updater.MANIFEST_URL}`);
    let manifest;
    try {
      manifest = JSON.parse(await res.text());
    } catch {
      throw new Error('更新清单不是有效 JSON，已放弃更新');
    }
    const verdict = updater.evaluateManifest(manifest, currentVersion());
    if (verdict.status === 'up-to-date') {
      return { status: 'up-to-date', currentVersion: currentVersion(), latestVersion: manifest.version, notes: verdict.notes };
    }
    if (verdict.status === 'requires-reinstall') {
      return {
        status: 'requires-reinstall',
        currentVersion: currentVersion(),
        latestVersion: manifest.version,
        notes: verdict.notes,
        message: '这个版本改了 App 外壳，无法一键热更新，需要重新下载安装包。你的数据和 Key 不受影响。',
      };
    }
    const result = await updater.installUpdate({
      manifest,
      baseUrl: updater.REPO_RAW_BASE,
      updateDir: updateDir(),
      fetchFile: async (url) => {
        const r = await fetchWithTimeout(url + '?t=' + Date.now());
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return Buffer.from(await r.arrayBuffer());
      },
    });
    return { status: 'installed', currentVersion: result.version, latestVersion: manifest.version, notes: verdict.notes, files: result.files };
  });

  // 安装后重载到新 renderer
  ipcMain.handle('update:reload', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.loadFile(rendererIndexPath());
    return { ok: true, currentVersion: currentVersion() };
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
