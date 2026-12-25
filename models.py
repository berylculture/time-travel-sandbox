import sqlite3
from flask import g, current_app
from werkzeug.security import generate_password_hash, check_password_hash

DATABASE_SCHEMA = '''
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'user',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS configs (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS saves (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  config TEXT DEFAULT '{}',
  stats TEXT DEFAULT '{}',
  timeline TEXT DEFAULT '[]',
  history TEXT DEFAULT '[]',
  step INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
'''

def get_db():
    if 'db' not in g:
        g.db = sqlite3.connect(current_app.config['DATABASE'])
        g.db.row_factory = sqlite3.Row
    return g.db

def close_db(e=None):
    db = g.pop('db', None)
    if db is not None:
        db.close()

def init_db():
    db = get_db()
    db.executescript(DATABASE_SCHEMA)
    # 迁移：给旧 saves 表加列
    try:
        db.execute('ALTER TABLE saves ADD COLUMN stats TEXT DEFAULT "{}"')
    except Exception:
        pass
    try:
        db.execute('ALTER TABLE saves ADD COLUMN timeline TEXT DEFAULT "[]"')
    except Exception:
        pass
    try:
        db.execute('ALTER TABLE saves ADD COLUMN history TEXT DEFAULT "[]"')
    except Exception:
        pass
    try:
        db.execute('ALTER TABLE saves ADD COLUMN step INTEGER DEFAULT 0')
    except Exception:
        pass
    try:
        # 旧版 log 字段可能还存在，保留不删
        pass
    except Exception:
        pass
    # 创建默认 admin 用户（如果不存在）
    existing = db.execute('SELECT id FROM users WHERE username = ?', ('admin',)).fetchone()
    if not existing:
        pwd_hash = generate_password_hash('admin', method='pbkdf2:sha256')
        db.execute('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)',
                   ('admin', pwd_hash, 'admin'))
        db.commit()

def init_app(app):
    app.teardown_appcontext(close_db)
