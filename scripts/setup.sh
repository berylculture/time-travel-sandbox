#!/bin/bash
# 穿越沙盒 · 一键配置脚本
# 从环境变量读取 DeepSeek API Key，生成游戏本地配置
# 用法: bash scripts/setup.sh

DEEPSEEK_KEY="${DEEPSEEK_API_KEY:-}"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
GAME_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
OUTPUT_FILE="$GAME_DIR/js/config.local.js"

if [ -z "$DEEPSEEK_KEY" ]; then
  echo "⚠️  未找到 DEEPSEEK_API_KEY 环境变量"
  echo "   请先设置: export DEEPSEEK_API_KEY='your-key-here'"
  echo "   或直接在 ${OUTPUT_FILE} 中手动填入"
fi

cat > "$OUTPUT_FILE" << EOF
/**
 * 本地配置（由 setup.sh 自动生成）
 * 不要手动编辑此文件，修改会被覆盖
 */
const LOCAL_CONFIG = {
  deepseekApiKey: '${DEEPSEEK_KEY}',
};
EOF

echo "✅ 已生成 ${OUTPUT_FILE}"
