/**
 * 穿越沙盒 · 模型配置
 */
const GAME_CONFIG = {
  models: {
    deepseek: {
      name: 'DeepSeek V4 Flash',
      type: 'api',
      endpoint: 'https://api.deepseek.com/v1/chat/completions',
      modelName: 'deepseek-flash',
      requiresKey: true,
    },
    'qwen-local': {
      name: '本地 Qwen (Ollama)',
      type: 'local',
      endpoint: 'http://localhost:11434/api/chat',
      modelName: 'qwen3.6:27b',
      requiresKey: false,
    }
  },
  defaultModel: 'deepseek',
  maxHistoryLength: 20,     // 对话上下文最大轮数
  maxStatsKeys: 12,         // 面板指标数量上限
};
