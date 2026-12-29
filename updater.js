// 热更新核心逻辑（纯 Node，可单测；main.js 负责网络与窗口）
// 机制：只更新 renderer 层文件到 userData/renderer-update/，不替换 .app 外壳，
// 避免未签名整包替换触发 Gatekeeper「已损坏」。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO_RAW_BASE = 'https://raw.githubusercontent.com/zhangguopei21-crypto/my-study-desk/main/';
const MANIFEST_URL = REPO_RAW_BASE + 'manifest.json';

function parseVersion(v) {
  const m = String(v || '').trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

// 返回 1 / 0 / -1；非法版本抛错（显形，不静默当相等）
function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) throw new Error(`版本号格式不对：${a} vs ${b}（应为 x.y.z）`);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

// 校验 manifest 结构与文件路径安全；不合法抛错说明原因
function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') throw new Error('更新清单不是有效 JSON 对象');
  if (!parseVersion(manifest.version)) throw new Error(`更新清单版本号不对：${manifest.version}`);
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error('更新清单没有文件列表');
  }
  let hasIndex = false;
  for (const f of manifest.files) {
    if (!f || typeof f.path !== 'string' || typeof f.sha256 !== 'string') {
      throw new Error('更新清单文件条目缺 path/sha256');
    }
    // 只允许 renderer/ 下的相对路径，防目录穿越
    if (!f.path.startsWith('renderer/') || f.path.includes('..') || path.isAbsolute(f.path)) {
      throw new Error(`更新清单含不允许的路径：${f.path}`);
    }
    if (!/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error(`文件 ${f.path} 的 sha256 格式不对`);
    if (f.path === 'renderer/index.html') hasIndex = true;
  }
  if (!hasIndex) throw new Error('更新清单缺 renderer/index.html，拒绝安装');
  return manifest;
}

// 判断 manifest 相对当前版本的状态
function evaluateManifest(manifest, currentVersion) {
  validateManifest(manifest);
  const cmp = compareVersions(manifest.version, currentVersion);
  if (cmp <= 0) return { status: 'up-to-date', version: manifest.version, notes: manifest.notes || '' };
  if (manifest.requiresReinstall) {
    return { status: 'requires-reinstall', version: manifest.version, notes: manifest.notes || '' };
  }
  return { status: 'available', version: manifest.version, notes: manifest.notes || '' };
}

// 下载并安装更新：fetchFile(url) -> Buffer（注入便于测试）
// 全部文件下载+校验通过后才替换生效目录；任一步失败抛错且不破坏现有版本
async function installUpdate({ manifest, baseUrl, updateDir, fetchFile }) {
  validateManifest(manifest);
  const staging = updateDir + '.staging-' + Date.now();
  const backup = updateDir + '.backup-' + Date.now();
  fs.mkdirSync(staging, { recursive: true });
  try {
    for (const f of manifest.files) {
      const url = baseUrl.replace(/\/?$/, '/') + f.path;
      let buf;
      try {
        buf = await fetchFile(url);
      } catch (e) {
        throw new Error(`下载更新文件失败 ${f.path}：${e.message}`);
      }
      if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
      const actual = sha256(buf);
      if (actual !== f.sha256) {
        throw new Error(`更新文件校验失败 ${f.path}：sha256 不一致（期望 ${f.sha256.slice(0, 12)}…，实际 ${actual.slice(0, 12)}…），已放弃本次更新`);
      }
      const dest = path.join(staging, f.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, buf);
    }
    fs.writeFileSync(
      path.join(staging, 'version.json'),
      JSON.stringify({ version: manifest.version, notes: manifest.notes || '', installedAt: new Date().toISOString() }, null, 2),
      'utf8'
    );
    // 原子式替换：旧目录先挪走，新目录就位后再删旧的
    const hadOld = fs.existsSync(updateDir);
    if (hadOld) fs.renameSync(updateDir, backup);
    try {
      fs.renameSync(staging, updateDir);
    } catch (e) {
      if (hadOld && fs.existsSync(backup)) fs.renameSync(backup, updateDir);
      throw e;
    }
    if (hadOld) fs.rmSync(backup, { recursive: true, force: true });
    return { version: manifest.version, files: manifest.files.length };
  } catch (e) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw e;
  }
}

// 读取已安装热更新版本（没有/损坏返回 null，调用方回退内置版）
function installedUpdateVersion(updateDir) {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(updateDir, 'version.json'), 'utf8'));
    if (!parseVersion(v.version)) return null;
    if (!fs.existsSync(path.join(updateDir, 'renderer', 'index.html'))) return null;
    return v.version;
  } catch {
    return null;
  }
}

module.exports = {
  REPO_RAW_BASE,
  MANIFEST_URL,
  parseVersion,
  compareVersions,
  sha256,
  validateManifest,
  evaluateManifest,
  installUpdate,
  installedUpdateVersion,
};
