from flask import Blueprint, request, jsonify
from models import get_db
from routes.auth import require_auth
import urllib.request
import urllib.error
import json as pyjson

llm_bp = Blueprint('llm_proxy', __name__)

@llm_bp.route('/chat', methods=['POST'])
@require_auth
def chat():
    data = request.get_json() or {}
    messages = data.get('messages', [])
    model_type = data.get('modelType', 'deepseek')

    if not messages:
        return jsonify({'error': '缺少 messages'}), 400

    if model_type == 'deepseek':
        db = get_db()
        row = db.execute('SELECT value FROM configs WHERE key = ?', ('deepseek_api_key',)).fetchone()
        if not row or not row['value']:
            return jsonify({'error': '未配置 API Key，请管理员先配置'}), 400
        api_key = row['value']

        body = pyjson.dumps({
            'model': 'deepseek-flash',
            'messages': messages,
            'temperature': 0.7,
            # deepseek-flash 默认开启「思考模式」：max_tokens 同时计入 reasoning tokens，
            # 4096 会被思考吃光 -> finish_reason=length 且 content 为空 -> 前端 JSON 解析失败 -> 降级回复。
            # 关闭思考（官方参数 thinking.type=disabled）：content 稳定，耗时从 ~25s 降到 ~5s，且不再有 reasoning 开销。
            # 注：不设 response_format=json_object —— 该模式要求 prompt 含「json」字样，
            #     后台「测试连接」按钮的消息没有该字样，会被 DeepSeek 直接 400。
            'thinking': {'type': 'disabled'},
            'max_tokens': 8192
        }).encode()
        req = urllib.request.Request(
            'https://api.deepseek.com/v1/chat/completions',
            data=body,
            headers={
                'Content-Type': 'application/json',
                'Authorization': f'Bearer {api_key}'
            }
        )
        try:
            resp = urllib.request.urlopen(req, timeout=60)
            result = pyjson.loads(resp.read())
            content = result['choices'][0]['message']['content']
            return jsonify({'content': content})
        except urllib.error.HTTPError as e:
            return jsonify({'error': f'DeepSeek API 错误: {e.code}'}), 502
        except Exception as e:
            return jsonify({'error': f'DeepSeek API 请求失败: {str(e)}'}), 502

    elif model_type == 'qwen-local':
        body = pyjson.dumps({
            'model': 'qwen3.6:27b',
            'messages': messages,
            'stream': False,
            'options': {'temperature': 0.7}
        }).encode()
        req = urllib.request.Request(
            'http://localhost:11434/api/chat',
            data=body,
            headers={'Content-Type': 'application/json'}
        )
        try:
            resp = urllib.request.urlopen(req, timeout=60)
            result = pyjson.loads(resp.read())
            return jsonify({'content': result['message']['content']})
        except urllib.error.URLError:
            return jsonify({'error': '本地 Ollama 未启动，请在终端运行: OLLAMA_ORIGINS=* ollama serve'}), 502
        except Exception as e:
            return jsonify({'error': f'Ollama 请求失败: {str(e)}'}), 502

    return jsonify({'error': f'不支持的模型类型: {model_type}'}), 400
