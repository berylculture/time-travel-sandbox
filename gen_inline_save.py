#!/usr/bin/env python3
"""
读取完整 save JSON，将 history 部分生成为 index.html 内联格式。
使用单引号字符串 + 转义，避免模板字面量的反引号冲突。
"""
import json, re

SAVE_PATH = "/Users/duchen/Desktop/dev/GAMES/KING/data/jiaqing_full_save.json"
INDEX_PATH = "/Users/duchen/Desktop/dev/GAMES/KING/index.html"

with open(SAVE_PATH, 'r', encoding='utf-8') as f:
    save = json.load(f)

def js_escape_str(s):
    """转义文本为 JS 单引号字符串。处理 \\ ' \n \r \t 等。"""
    s = s.replace("\\", "\\\\")
    s = s.replace("'", "\\'")
    s = s.replace("\n", "\\n")
    s = s.replace("\r", "\\r")
    s = s.replace("\t", "\\t")
    return "'" + s + "'"

def js_value(v, indent=0):
    """将 Python 值转为 JS 字面量"""
    sp = '  ' * indent
    sp1 = '  ' * (indent + 1)
    if v is None:
        return 'null'
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, str):
        return js_escape_str(v)
    if isinstance(v, dict):
        if not v:
            return '{}'
        items = []
        for k, val in v.items():
            items.append(f"{sp1}{js_escape_str(k)}: {js_value(val, indent+1)}")
        return '{\n' + ',\n'.join(items) + '\n' + sp + '}'
    if isinstance(v, list):
        if not v:
            return '[]'
        items = [f"{sp1}{js_value(item, indent+1)}" for item in v]
        return '[\n' + ',\n'.join(items) + '\n' + sp + ']'
    return 'null'

# 生成 history 数组的 JS 代码
hist_lines = []
for h in save['history']:
    if h['role'] == 'user':
        hist_lines.append(f"      {{ role: 'user', content: {js_escape_str(h['content'])} }},")
    else:
        # assistant content 已经是 JSON 字符串 → 当作 JS 字符串处理
        hist_lines.append(f"      {{ role: 'assistant', content: {js_escape_str(h['content'])} }},")

# 读取 index.html
with open(INDEX_PATH, 'r', encoding='utf-8') as f:
    html = f.read()

# 找到嘉道存档的起止
save_start = "    id: 'demo_jiaqing_complete',"
save_start_idx = html.find(save_start)
if save_start_idx == -1:
    print("ERROR: Could not find demo_jiaqing_complete start")
    exit(1)

hist_start_marker = "    history: ["
hist_start_idx = html.find(hist_start_marker, save_start_idx)
if hist_start_idx == -1:
    print("ERROR: Could not find history start")
    exit(1)

# 找到 history 数组之后、下一个存档或 DEMO_SAVES 结束的位置
# 模式：history 数组以 "    ]," 结束，接着是 "\n  }" 或 "\n  },"
# 但需要确保找到的是第一个数组的 closing
search_from = hist_start_idx + len(hist_start_marker)

# 找到 closing "    ],"
closing_markers = [
    "    ],\n  },",    # followed by next save
    "    ],\n  }",     # followed by end of DEMO_SAVES or next save
]
end_idx = -1
for marker in closing_markers:
    end_idx = html.find(marker, search_from)
    if end_idx != -1:
        break

if end_idx == -1:
    print("ERROR: Could not find history closing")
    # Fallback: find the ], by brace counting
    exit(1)

# 边界：history 数组的 ] 位置
# "    ]," → the ] is at end_idx
# We want to keep everything from "    ]," onwards (including this line)
# But the ] closes the history array, so we REPLACE from hist_start_marker to ] (exclusive of ])
# Actually, let's just replace everything between hist_start_marker and end_idx

before = html[:hist_start_idx + len(hist_start_marker)]
after = html[end_idx:]

# 构建新内容
new_hist_content = '\n' + '\n'.join(hist_lines) + '\n'
# Note: The closing "    ]," is now part of 'after', so we don't include it in new_hist_content

# 要替换的范围是 hist_start_marker 之后到 end_idx 之前
old_section = html[hist_start_idx + len(hist_start_marker):end_idx]

new_html = html[:hist_start_idx + len(hist_start_marker)] + new_hist_content + html[end_idx:]

with open(INDEX_PATH, 'w', encoding='utf-8') as f:
    f.write(new_html)

print("✅ index.html updated!")
# Verify
with open(INDEX_PATH, 'r', encoding='utf-8') as f:
    new_html = f.read()

# Count history entries in the new file
count_user = new_html.count("role: 'user'")
count_asst = new_html.count("role: 'assistant'")
first_save_hist_start = new_html.find("history: [", new_html.find("demo_jiaqing_complete"))
first_save_hist_end = new_html.find("  ],", first_save_hist_start)
section = new_html[first_save_hist_start:first_save_hist_end+10]
entries_in_first = section.count("role: ")
print(f"   First save history entries: {entries_in_first} → {entries_in_first//2} rounds")
print(f"   Total in entire file: user={count_user}, assistant={count_asst}")
