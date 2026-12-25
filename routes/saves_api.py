import uuid
import json as pyjson
from flask import Blueprint, request, jsonify, g
from models import get_db
from routes.auth import require_auth

saves_bp = Blueprint('saves_api', __name__)

@saves_bp.route('/<save_id>', methods=['GET'])
@require_auth
def get_save(save_id):
    db = get_db()
    row = db.execute(
        'SELECT * FROM saves WHERE id = ? AND user_id = ?',
        (save_id, g.user['user_id'])
    ).fetchone()
    if not row:
        return jsonify({'error': '存档不存在或无权访问'}), 404
    return jsonify(dict(row))

@saves_bp.route('/', methods=['GET'])
@require_auth
def list_saves():
    db = get_db()
    rows = db.execute(
        'SELECT id, name, config, stats, timeline, history, step, created_at, updated_at '
        'FROM saves WHERE user_id = ? ORDER BY updated_at DESC',
        (g.user['user_id'],)
    ).fetchall()
    return jsonify([dict(r) for r in rows])

@saves_bp.route('/', methods=['POST'])
@require_auth
def create_save():
    data = request.get_json() or {}
    save_id = str(uuid.uuid4())
    db = get_db()
    db.execute(
        'INSERT INTO saves (id, user_id, name, config, stats, timeline, history, step) '
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        (
            save_id,
            g.user['user_id'],
            data.get('name', '未命名'),
            pyjson.dumps(data.get('config', {}), ensure_ascii=False),
            pyjson.dumps(data.get('stats', {}), ensure_ascii=False),
            pyjson.dumps(data.get('timeline', []), ensure_ascii=False),
            pyjson.dumps(data.get('history', []), ensure_ascii=False),
            data.get('step', 0)
        )
    )
    db.commit()
    row = db.execute('SELECT * FROM saves WHERE id = ?', (save_id,)).fetchone()
    return jsonify(dict(row)), 201

@saves_bp.route('/<save_id>', methods=['PUT'])
@require_auth
def update_save(save_id):
    db = get_db()
    existing = db.execute(
        'SELECT * FROM saves WHERE id = ? AND user_id = ?',
        (save_id, g.user['user_id'])
    ).fetchone()
    if not existing:
        return jsonify({'error': '存档不存在或无权操作'}), 404

    data = request.get_json() or {}
    fields = {}
    allowed_fields = {'name', 'config', 'stats', 'timeline', 'history', 'step'}
    for key in data:
        if key not in allowed_fields:
            return jsonify({'error': f'Invalid field: {key}'}), 400
        val = data[key]
        if isinstance(val, (dict, list)):
            val = pyjson.dumps(val, ensure_ascii=False)
        fields[key] = val

    if fields:
        set_clause = ', '.join(f'{k} = ?' for k in fields)
        values = list(fields.values())
        values.append(save_id)
        db.execute(f'UPDATE saves SET {set_clause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?', values)
        db.commit()

    row = db.execute('SELECT * FROM saves WHERE id = ?', (save_id,)).fetchone()
    return jsonify(dict(row))

@saves_bp.route('/<save_id>', methods=['DELETE'])
@require_auth
def delete_save(save_id):
    db = get_db()
    db.execute(
        'DELETE FROM saves WHERE id = ? AND user_id = ?',
        (save_id, g.user['user_id'])
    )
    db.commit()
    return jsonify({'ok': True})
