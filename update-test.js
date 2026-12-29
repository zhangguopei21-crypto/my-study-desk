// 热更新逻辑单元测试：node update-test.js（本地 mock，不联网）
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const u = require('./updater');

(async () => {
  // 版本比较
  assert.strictEqual(u.compareVersions('0.1.3', '0.1.2'), 1);
  assert.strictEqual(u.compareVersions('0.1.3', '0.1.3'), 0);
  assert.strictEqual(u.compareVersions('0.1.3', '0.2.0'), -1);
  assert.strictEqual(u.compareVersions('1.0.0', '0.9.9'), 1);
  assert.throws(() => u.compareVersions('v1', '0.1.0'), /版本号格式不对/);

  // mock 远程文件
  const remote = {
    'renderer/index.html': Buffer.from('<html>new</html>'),
    'renderer/app.js': Buffer.from('console.log("new")'),
    'renderer/styles.css': Buffer.from('body{}'),
  };
  const manifest = {
    version: '0.2.0',
    notes: '测试更新',
    requiresReinstall: false,
    files: Object.entries(remote).map(([p, buf]) => ({ path: p, sha256: u.sha256(buf), size: buf.length })),
  };

  // 状态判断
  assert.strictEqual(u.evaluateManifest(manifest, '0.1.3').status, 'available');
  assert.strictEqual(u.evaluateManifest(manifest, '0.2.0').status, 'up-to-date');
  assert.strictEqual(u.evaluateManifest({ ...manifest, requiresReinstall: true }, '0.1.3').status, 'requires-reinstall');

  // 路径穿越 / 缺 index 拒绝
  assert.throws(() => u.validateManifest({ version: '0.2.0', files: [{ path: 'renderer/../main.js', sha256: 'a'.repeat(64) }] }), /不允许的路径/);
  assert.throws(() => u.validateManifest({ version: '0.2.0', files: [{ path: 'renderer/app.js', sha256: 'a'.repeat(64) }] }), /缺 renderer\/index\.html/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-test-'));
  const updateDir = path.join(tmp, 'renderer-update');
  const fetchFile = async (url) => {
    const p = url.replace('https://example.test/', '');
    if (!remote[p]) throw new Error('HTTP 404');
    return remote[p];
  };

  // 正常安装
  const r = await u.installUpdate({ manifest, baseUrl: 'https://example.test/', updateDir, fetchFile });
  assert.strictEqual(r.version, '0.2.0');
  assert.strictEqual(fs.readFileSync(path.join(updateDir, 'renderer', 'index.html'), 'utf8'), '<html>new</html>');
  assert.strictEqual(u.installedUpdateVersion(updateDir), '0.2.0');

  // sha256 不一致：抛错且旧版本完好
  const badManifest = JSON.parse(JSON.stringify(manifest));
  badManifest.version = '0.3.0';
  badManifest.files[1].sha256 = 'b'.repeat(64);
  await assert.rejects(
    u.installUpdate({ manifest: badManifest, baseUrl: 'https://example.test/', updateDir, fetchFile }),
    /校验失败/
  );
  assert.strictEqual(u.installedUpdateVersion(updateDir), '0.2.0');
  assert.strictEqual(fs.readFileSync(path.join(updateDir, 'renderer', 'app.js'), 'utf8'), 'console.log("new")');

  // 下载失败：抛错且旧版本完好、无暂存残留
  await assert.rejects(
    u.installUpdate({ manifest, baseUrl: 'https://example.test/', updateDir, fetchFile: async () => { throw new Error('HTTP 500'); } }),
    /下载更新文件失败/
  );
  assert.strictEqual(u.installedUpdateVersion(updateDir), '0.2.0');
  assert.deepStrictEqual(fs.readdirSync(tmp), ['renderer-update']);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('update-test 全部通过');
})().catch((e) => { console.error(e); process.exit(1); });
