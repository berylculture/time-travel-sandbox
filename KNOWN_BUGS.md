# 穿越沙盒 · 已修复 Bug 档案

> 记录已发现并修复的问题，供后续开发参考，避免重蹈覆辙。

## 2026-05-27 晚修

### 1. HTML 属性引号嵌套
- **症状**：页面一片空白/红色，Script 全部解析失败
- **根因**：`onclick="window.open("/admin","_blank")"` — HTML 属性双引号内嵌套双引号，浏览器解析器提前截断属性值，后续 DOM/JS 全部崩坏
- **修复**：属性用单引号 `onclick='window.open("/admin","_blank")'`
- **文件**：`index.html:107`

### 2. const 块级作用域
- **症状**：载入存档后空白、不推理、永久显示"待定"
- **根因**：`const scenario = ...` 在 `if (!editing)` 块内，块外 `GameEngine.processTurn(scenario)` 报 ReferenceError
- **修复**：`let scenario = ''` 提到函数顶部，块内只赋值
- **文件**：`index.html:499-557`

### 3. try 块内 const 溢出
- **症状**：catch 块中 `store.current` 报 ReferenceError
- **根因**：`const store = GameStore` 在 try 块内，catch 块访问不到
- **修复**：提到 try 外，改为 `var store = GameStore`
- **文件**：`js/engine.js:189-190`

### 4. _busy 未重置永久锁死引擎
- **症状**：下次对话永远报"引擎正忙"
- **根因**：catch 块降级路径 `return parsed` 前漏了 `this._busy = false`
- **修复**：降级返回前加 `this._busy = false`
- **文件**：`js/engine.js:307-320`

### 5. LLM 偷懒用比例单位
- **症状**：所有指标显示为百分比而非具体数值
- **根因**：LLM 默认用 /100、% 做单位
- **修复**：prompt 新增指令「单位 u 必须用具体数量单位（两、万人、门、艘等），禁止使用 /100、%」
- **文件**：`js/engine.js:134`

### 6. spread 触发 V8 属性枚举上限
- **症状**：save() 时报 RangeError
- **根因**：`var saveConfig = { ...this.current.config, ... }` — 分支数据嵌套过深时触发 V8 EnumerateOwnProperties 上限
- **修复**：改用 `Object.keys()` + `for` 循环手动赋值
- **文件**：`js/store.js:364-369`

### 7. 降级回复缺 config 字段
- **症状**：降级后 era/identity 停留在"待定"永不更新
- **根因**：`generateFallbackResponse()` 返回的 JSON 无 config 字段
- **修复**：降级回复中补充 config 字段
- **文件**：`js/util.js:57-70`

### 8. 存档分支不同步
- **症状**：载入存档后结局面板全空白（step=0, history=[]）
- **根因**：DEMO 种子创建时 `newGame()` 生成空白 origin 分支，填充数据后未 `syncActiveBranch()`，load() 时空白分支覆盖正确数据
- **修复**：填充数据后调用 `GameStore.syncActiveBranch()`
- **文件**：`index.html:showWelcomeGuide()`

## 设计决策
- DEMO_SAVES 只保留「嘉道中兴」一个种子存档
- 管理按钮保持 `window.open` 新标签页打开，不改成 `location.href`
- 存档列表使用表格样式（非卡片式）
