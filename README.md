# 穿越沙盒 · Time Travel Sandbox

用 LLM 玩的历史改写沙盒。选一个年份切进去，做决策，看历史怎么被改写。

[![Stars](https://img.shields.io/github/stars/berylculture/time-travel-sandbox?style=flat&label=stars)](https://github.com/berylculture/time-travel-sandbox/stargazers)
[![Forks](https://img.shields.io/github/forks/berylculture/time-travel-sandbox?style=flat&label=forks)](https://github.com/berylculture/time-travel-sandbox/forks)
![tech](https://img.shields.io/badge/stack-Flask%20%2B%20vanilla%20JS-2b6cb0)

## 它是什么

一个回合制中文文字历史游戏：

- **回合制决策**：每回合给出 2–4 个选项，也可以自己写指令
- **状态面板**：12 项指标（国库、军力、民心、火器代差、工业产能、海军吨位、科教水平……）随决策浮动
- **时间线**：逐年纪录事件，终局给一份史评
- **多存档**：JSON 结构，随时存读
- **模型可换**：DeepSeek API，或本地 Ollama（qwen3 系列），零改代码

## 技术栈

| 层 | 用了什么 |
|---|---|
| 后端 | Flask（`app.py` + `models.py` + `routes/`） |
| 前端 | 原生 HTML / CSS / JS 单页，无构建、无框架 |
| 存储 | SQLite（用户 / 配置 / 存档），首次启动自动建表 |
| LLM | `js/llm.js` 适配层，`api` 与 `local` 两种渠道 |

## 快速开始

```bash
git clone https://github.com/berylculture/time-travel-sandbox.git
cd time-travel-sandbox

python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# 方式一：DeepSeek API
export DEEPSEEK_API_KEY='sk-...'
bash scripts/setup.sh

# 方式二：本地 Ollama，不用 key，跳过上面的 export 和 setup.sh
#   ollama pull qwen3:14b   （并在 js/config.js 里把 defaultModel 改成 qwen-local）

python app.py
# 打开 http://localhost:5678
```

首次启动会自动创建 `king.db` 和管理员账号 **admin / admin** —— 部署到公网前请立刻改密码。

## 目录

```
app.py              Flask 入口（:5678）
models.py           SQLite schema + 初始化
routes/             auth / admin / llm_proxy / saves
js/                 config.js（模型清单）· llm.js（适配层）· store.js（状态与存档）
index.html          主页面（含一份示例存档）
login.html          登录页
templates/          管理后台
scripts/setup.sh    生成 js/config.local.js（写入 API key）
ARCHITECTURE.md     架构说明
MANUAL.md           玩法手册
KNOWN_BUGS.md       已知问题
```

## 说明

- `js/config.local.js`、`king.db`、`.secret_key` 不进版本库（见 `.gitignore`），首次运行自动生成
- 示例存档是内置的演示数据（已脱敏），删掉不影响游戏
- 本项目未附开源许可证；如需对外授权请自行指定
