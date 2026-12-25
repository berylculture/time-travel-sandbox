import datetime
from functools import wraps

import jwt
from flask import Blueprint, request, jsonify, current_app, g
from werkzeug.security import generate_password_hash, check_password_hash

from models import get_db

auth_bp = Blueprint('auth', __name__)

# ─── 鉴权装饰器 ──────────────────────────────────────────────

def require_auth(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = request.headers.get('Authorization', '').replace('Bearer ', '').strip()
        if not token:
            return jsonify({'error': '未提供鉴权令牌'}), 401
        try:
            payload = jwt.decode(token, current_app.config['SECRET_KEY'], algorithms=['HS256'])
            g.user = payload
        except jwt.ExpiredSignatureError:
            return jsonify({'error': '令牌已过期'}), 401
        except jwt.InvalidTokenError:
            return jsonify({'error': '无效的令牌'}), 401
        return f(*args, **kwargs)
    return decorated

def require_admin(f):
    @wraps(f)
    @require_auth
    def decorated(*args, **kwargs):
        if g.user.get('role') != 'admin':
            return jsonify({'error': '需要管理员权限'}), 403
        return f(*args, **kwargs)
    return decorated

# ─── 辅助函数 ─────────────────────────────────────────────────

def generate_token(user_id, username, role):
    payload = {
        'user_id': user_id,
        'username': username,
        'role': role,
        'exp': datetime.datetime.utcnow() + datetime.timedelta(days=7)
    }
    return jwt.encode(payload, current_app.config['SECRET_KEY'], algorithm='HS256')

# ─── 接口 ─────────────────────────────────────────────────────

@auth_bp.route('/login', methods=['POST'])
def login():
    data = request.get_json()
    if not data or not data.get('username') or not data.get('password'):
        return jsonify({'error': '缺少用户名或密码'}), 400

    username = data['username'].strip()
    password = data['password']

    db = get_db()
    user = db.execute('SELECT * FROM users WHERE username = ?', (username,)).fetchone()
    if not user:
        return jsonify({'error': '用户不存在'}), 404

    if not check_password_hash(user['password_hash'], password):
        return jsonify({'error': '密码错误'}), 401

    token = generate_token(user['id'], user['username'], user['role'])
    return jsonify({
        'token': token,
        'user': {
            'id': user['id'],
            'username': user['username'],
            'role': user['role']
        }
    })

@auth_bp.route('/change-pwd', methods=['POST'])
@require_auth
def change_password():
    data = request.get_json()
    if not data or not data.get('old_password') or not data.get('new_password'):
        return jsonify({'error': '缺少旧密码或新密码'}), 400

    old_pwd = data['old_password']
    new_pwd = data['new_password']

    if len(new_pwd) < 4:
        return jsonify({'error': '新密码至少4位'}), 400

    db = get_db()
    user = db.execute('SELECT * FROM users WHERE id = ?', (g.user['user_id'],)).fetchone()
    if not user:
        return jsonify({'error': '用户不存在'}), 404

    if not check_password_hash(user['password_hash'], old_pwd):
        return jsonify({'error': '旧密码错误'}), 401

    new_hash = generate_password_hash(new_pwd, method='pbkdf2:sha256')
    db.execute('UPDATE users SET password_hash = ? WHERE id = ?', (new_hash, user['id']))
    db.commit()

    return jsonify({'ok': True, 'message': '密码修改成功'})
