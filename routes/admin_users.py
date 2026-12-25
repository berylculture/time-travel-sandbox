from flask import Blueprint, request, jsonify, g
from werkzeug.security import generate_password_hash
from models import get_db
from routes.auth import require_admin

admin_bp = Blueprint('admin_users', __name__)

# ─── 用户管理 ────────────────────────────────────────────────

@admin_bp.route('/', methods=['GET'])
@require_admin
def list_users():
    db = get_db()
    users = db.execute(
        'SELECT id, username, role, created_at FROM users ORDER BY id'
    ).fetchall()
    return jsonify([dict(u) for u in users])

@admin_bp.route('/', methods=['POST'])
@require_admin
def create_user():
    data = request.get_json()
    if not data or not data.get('username') or not data.get('password'):
        return jsonify({'error': '缺少用户名或密码'}), 400

    username = data['username'].strip()
    password = data['password']
    role = data.get('role', 'user')

    if role not in ('user', 'admin'):
        return jsonify({'error': '角色无效（user / admin）'}), 400

    if len(password) < 4:
        return jsonify({'error': '密码至少4位'}), 400

    db = get_db()
    existing = db.execute('SELECT id FROM users WHERE username = ?', (username,)).fetchone()
    if existing:
        return jsonify({'error': '用户名已存在'}), 409

    pwd_hash = generate_password_hash(password, method='pbkdf2:sha256')
    db.execute(
        'INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)',
        (username, pwd_hash, role)
    )
    db.commit()

    return jsonify({'ok': True, 'message': f'用户「{username}」已创建'}), 201

@admin_bp.route('/<int:user_id>', methods=['DELETE'])
@require_admin
def delete_user(user_id):
    if user_id == g.user['user_id']:
        return jsonify({'error': '不能删除自己'}), 400

    db = get_db()
    user = db.execute('SELECT * FROM users WHERE id = ?', (user_id,)).fetchone()
    if not user:
        return jsonify({'error': '用户不存在'}), 404

    db.execute('DELETE FROM saves WHERE user_id = ?', (user_id,))
    db.execute('DELETE FROM users WHERE id = ?', (user_id,))
    db.commit()

    return jsonify({'ok': True, 'message': f'用户「{user["username"]}」已删除'})

@admin_bp.route('/<int:user_id>/password', methods=['PATCH'])
@require_admin
def reset_password(user_id):
    data = request.get_json()
    if not data or not data.get('new_password'):
        return jsonify({'error': '缺少新密码'}), 400

    new_pwd = data['new_password']
    if len(new_pwd) < 4:
        return jsonify({'error': '新密码至少4位'}), 400

    db = get_db()
    user = db.execute('SELECT * FROM users WHERE id = ?', (user_id,)).fetchone()
    if not user:
        return jsonify({'error': '用户不存在'}), 404

    new_hash = generate_password_hash(new_pwd, method='pbkdf2:sha256')
    db.execute('UPDATE users SET password_hash = ? WHERE id = ?', (new_hash, user_id))
    db.commit()

    return jsonify({'ok': True, 'message': f'用户「{user["username"]}」密码已重置'})
