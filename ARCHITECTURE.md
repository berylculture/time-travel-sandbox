# 穿越沙盒 · 产品架构 v1

> 技术选型：纯前端 + LLM API（DeepSeek Flash / 本地 Qwen）

---

## 一、系统架构总览

```
┌─────────────────────────────────────────────────┐
│                  time-travel-sandbox/                      │
│                                                   │
│  index.html    ← 主入口（加载所有模块）            │
│  ├── css/                                         │
│  │   └── style.css     ← 样式（基于现有原型）      │
│  ├── js/                                          │
│  │   ├── config.js      ← 模型配置 + 选择器        │
│  │   ├── llm.js         ← LLM 适配层（核心）       │
│  │   ├── store.js       ← 状态管理 + 存档系统      │
│  │   ├── engine.js      ← 游戏引擎（提示词构造）   │
│  │   └── ui.js          ← UI 渲染层                │
│  └── saves/             ← 存档目录（localStorage） │
└─────────────────────────────────────────────────┘
```

## 二、LLM 适配层（llm.js）— 核心

统一接口，屏蔽两个模型的差异：

```javascript
// 唯一对外接口
async function llmChat(messages, options) {
  // messages = [{role: 'system'|'user'|'assistant', content}]
  // options = { model: 'deepseek' | 'qwen-local', temperature, max_tokens }
  // return { content, usage }
}

// 内部路由
function buildRequest(messages, options) {
  if (options.model === 'deepseek') {
    return callDeepSeekAPI(messages, options);
  } else {
    return callOllama(messages, options);
  }
}
```

### DeepSeek API

```
Endpoint: https://api.deepseek.com/v1/chat/completions
Model: deepseek-flash
Auth: API Key (用户提供，存 localStorage)
```

### 本地 Qwen（Ollama）

```
Endpoint: http://localhost:11434/api/chat
Model: qwen2.5:latest（或用户指定的具体模型名）
Note: 需配置 Ollama CORS（OLLAMA_ORIGINS=*）
```

## 三、游戏引擎（engine.js）

### System Prompt 结构（每次对话携带）

```
系统角色：你是一位精通中国及世界历史的幕僚。
          你在辅助一位穿越到【当前身份】的玩家。
          你的任务是：
          1. 根据当前局势撰写奏报
          2. 给决策建议（A/B/C 选项 + 利弊预估）
          3. 根据玩家选择推演后果
          4. 绝不替玩家做决定

当前状态面板（JSON）：
{
  "identity": "嘉庆帝 · 爱新觉罗颙琰",
  "era": "嘉庆元年 (1796)",
  "stats": {
    "国库": { "value": 4300, "unit": "万两", "direction": "positive", "max": 6000 },
    "和珅势力": { "value": 95, "unit": "%", "direction": "negative", "max": 100, "warning": 80 },
    ...
  },
  "timeline": [
    { "year": 1796, "event": "白莲教乱爆发", "detail": "..." }
  ],
  "lastDecision": "明面剿匪暗中布局",
  "lastOutcome": "和珅警惕性提高，但尚未察觉"
}

输出格式：
按以下 JSON 结构输出（必须解析）：
{
  "narrative": "幕僚的叙事文本...",
  "options": [
    { "label": "A", "text": "...", "effect": "国库 -500，军力 -10" },
    { "label": "B", "text": "...", "effect": "..." },
    { "label": "C", "text": "...", "effect": "..." }
  ],
  "stateChange": {
    "国库": -200,
    "和珅势力": -5,
    "民心": 3
  },
  "timelineUpdate": {
    "year": 1796,
    "event": "事件标题",
    "detail": "详细描述"
  },
  "advanceTime": "3个月"  // 或 false（不推进）
}
```

### 引擎工作流

```
1. 构建 system prompt（含当前状态）
2. 拼接对话历史（最近 N 轮，防止超长）
3. 调用 llm.js → 获得响应
4. 解析 JSON → 更新 store 状态
5. 触发 UI 重新渲染
6. 自动存档
```

## 四、状态管理（store.js）

```javascript
const gameStore = {
  // 当前局
  current: {
    id: 'save_xxx',
    name: '嘉道中兴',
    config: { era, identity, model },   // 开局对话确定
    stats: { ... },                      // 数值面板
    timeline: [],                        // 年表
    history: [],                         // 对话历史（仅最近 N 轮存内存，完整存存档）
    step: 0,                             // 当前决策轮次
  },
  
  // 方法
  newGame(name),                         // 创建新存档
  save(),                                // 保存当前局
  load(id),                              // 载入存档
  delete(id),                            // 删除存档
  list(),                                // 列出所有存档
  updateStats(changes),                  // 更新面板数值
  addTimelineEvent(event),               // 添加年表
  addToHistory(msg),                     // 追加对话
}
```

## 五、存档数据结构

```javascript
{
  "id": "save_1716800000_abcd",
  "name": "嘉道中兴",
  "createdAt": "2026-05-26 17:30",
  "updatedAt": "2026-05-26 18:45",
  "config": {
    "era": "嘉庆元年 (1796)",
    "eraDescription": "清朝由盛转衰的岔路口，白莲教乱爆发，和珅专权",
    "identity": "嘉庆帝 · 爱新觉罗颙琰",
    "identityType": "emperor",
    "model": "deepseek"
  },
  "stats": { /* 当前数值面板 */ },
  "timeline": [ /* 年表 */ ],
  "history": [ /* 完整对话历史 */ ],
  "step": 42,
  "summary": "已完成税制改革，正在筹备海军"
}
```

## 六、UI 层（ui.js）

在现有原型基础上：
1. 对话流 → 由 engine.js 驱动，不再是硬编码
2. 选项 A/B/C → 从 LLM 响应中动态渲染
3. 自定义输入 → 传给 engine.js 作为玩家回复
4. 状态面板 → 从 store.js current.stats 实时渲染
5. 存档库 → 从 store.js list() 渲染

## 七、配置文件（config.js）

```javascript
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
      modelName: 'qwen2.5:7b', // 可选
      requiresKey: false,
    }
  },
  defaultModel: 'deepseek',
  maxHistoryLength: 20,    // 对话上下文最大轮数
  maxStatsKeys: 12,        // 面板指标数量上限
}
```

## 八、分步实施计划

### Phase 1（本周）— 核心引擎
- [ ] 创建 js/ 目录 + 模块文件骨架
- [ ] config.js — 模型配置
- [ ] llm.js — DeepSeek API + Ollama 调用
- [ ] store.js — 状态管理 + 存档
- [ ] engine.js — 提示词构造 + 响应解析
- [ ] 集成到 index.html：基础对话能跑通

### Phase 2（下周）— 完整游戏循环
- [ ] 开局对话流程（LLM 引导确定年代/身份）
- [ ] 状态面板动态生成（LLM 开局时定义指标）
- [ ] 存档库 UI 接入真实数据
- [ ] 自动存档（每轮决策后）
- [ ] 模型切换 UI

### Phase 3 — 打磨
- [ ] 模型选择/切换界面
- [ ] 长对话上下文管理（历史截断/摘要）
- [ ] 错误处理与恢复
- [ ] 导出/分享存档
