import urllib.request
import json as pyjson
from models import get_db as _get_db

from flask import Blueprint, request, jsonify
from models import get_db
from routes.auth import require_admin

config_bp = Blueprint('admin_config', __name__)

@config_bp.route('/config', methods=['GET'])
@require_admin
def get_config():
    db = get_db()
    rows = db.execute('SELECT key, value FROM configs').fetchall()
    result = {}
    for row in rows:
        if row['key'] == 'deepseek_api_key':
            v = row['value']
            if len(v) > 8:
                result[row['key']] = v[:3] + '****' + v[-4:]
            else:
                result[row['key']] = '****'
        else:
            result[row['key']] = row['value']

    # 尝试检测 Ollama 状态
    ollama_ep = result.get('ollama_endpoint', 'http://localhost:11434')
    try:
        req = urllib.request.Request(ollama_ep + '/api/tags')
        resp = urllib.request.urlopen(req, timeout=3)
        odata = pyjson.loads(resp.read())
        result['ollama_online'] = True
        result['ollama_models'] = [m['name'] for m in odata.get('models', [])]
    except:
        result['ollama_online'] = False

    return jsonify(result)

@config_bp.route('/config', methods=['PUT'])
@require_admin
def update_config():
    data = request.get_json() or {}
    db = get_db()
    for key in ('deepseek_api_key', 'ollama_endpoint'):
        val = data.get(key)
        if val is not None and val != '':
            # SSRF 防护：校验 ollama_endpoint 必须以 localhost/127.0.0.1 开头
            if key == 'ollama_endpoint':
                if not (val.startswith('http://localhost:') or val.startswith('http://127.0.0.1:')):
                    return jsonify({'error': 'Ollama endpoint 必须是 http://localhost: 或 http://127.0.0.1:'}), 400
            # 防呆：拒绝把 GET /config 返回的脱敏占位（含 **** 的掩码）当真 Key 写回。
            # 历史事故（2026-10-12）：后台保存/测试会把真 Key 覆盖成掩码 sk-****xxxx，导致 LLM 全线 401。
            if key == 'deepseek_api_key' and '****' in val:
                continue
            # UPSERT
            existing = db.execute('SELECT value FROM configs WHERE key = ?', (key,)).fetchone()
            if existing:
                db.execute('UPDATE configs SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = ?', (val, key))
            else:
                db.execute('INSERT INTO configs (key, value) VALUES (?, ?)', (key, val))
    db.commit()
    return jsonify({'ok': True})



@config_bp.route('/stats', methods=['GET'])
@require_admin
def admin_stats():
    """Admin stats: total users, total saves, active saves"""
    db = _get_db()
    total_users = db.execute('SELECT COUNT(*) as cnt FROM users').fetchone()['cnt']
    total_saves = db.execute('SELECT COUNT(*) as cnt FROM saves').fetchone()['cnt']
    active_saves = db.execute('SELECT COUNT(*) as cnt FROM saves WHERE julianday(CURRENT_TIMESTAMP) - julianday(updated_at) < 7').fetchone()['cnt']
    return jsonify({
        'total_users': total_users,
        'total_saves': total_saves,
        'active_saves': active_saves,
    })

@config_bp.route('/ollama-status', methods=['GET'])
@require_admin
def ollama_status():
    db = get_db()
    row = db.execute('SELECT value FROM configs WHERE key = ?', ('ollama_endpoint',)).fetchone()
    endpoint = row['value'] if row else 'http://localhost:11434'
    try:
        req = urllib.request.Request(endpoint + '/api/tags')
        resp = urllib.request.urlopen(req, timeout=3)
        data = pyjson.loads(resp.read())
        models = [m['name'] for m in data.get('models', [])]
        return jsonify({'online': True, 'models': models})
    except Exception as e:
        return jsonify({'online': False, 'error': str(e)})
