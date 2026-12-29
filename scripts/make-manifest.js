#!/usr/bin/env node
// 生成更新 manifest.json：node scripts/make-manifest.js [版本号] [更新说明] [--reinstall]
// 版本号缺省取 package.json。发新版流程见 README「以后怎么发新版」。
const fs = require('fs');
const path = require('path');
const { sha256 } = require('../updater');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const requiresReinstall = args.includes('--reinstall');
const positional = args.filter((a) => a !== '--reinstall');
const version = positional[0] || require(path.join(root, 'package.json')).version;
const notes = positional[1] || '';

const rendererDir = path.join(root, 'renderer');
const files = fs.readdirSync(rendererDir)
  .filter((name) => fs.statSync(path.join(rendererDir, name)).isFile())
  .sort()
  .map((name) => {
    const buf = fs.readFileSync(path.join(rendererDir, name));
    return { path: 'renderer/' + name, sha256: sha256(buf), size: buf.length };
  });

const manifest = { version, notes, requiresReinstall, files };
fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`manifest.json 已生成：版本 ${version}，${files.length} 个文件，requiresReinstall=${requiresReinstall}`);
