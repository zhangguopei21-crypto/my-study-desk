#!/bin/bash
# 双击启动（源码方式）。需要先装 Node.js：https://nodejs.org 下载 LTS 版。
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "还没装 Node.js。请先到 https://nodejs.org 下载 LTS 版安装，再双击我。"
  read -r -p "按回车关闭…"
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "第一次启动，正在安装依赖（几分钟，只需一次）…"
  npm install --no-audit --no-fund || { echo "安装失败，看上面的报错。"; read -r -p "按回车关闭…"; exit 1; }
fi
echo "启动「我的学习台」…"
npm start
