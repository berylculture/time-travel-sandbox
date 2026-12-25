from flask import Flask, render_template, jsonify, send_from_directory, request
from flask_cors import CORS
import os
import hashlib

def create_app():
    base_dir = os.path.dirname(os.path.abspath(__file__))
    app = Flask(__name__,
                static_folder=base_dir,
                static_url_path='',
                template_folder=os.path.join(base_dir, 'templates'))
    CORS(app)

    @app.after_request
    def _no_cache_html(resp):
        # HTML 页面禁缓存：避免浏览器留存旧 admin.html / index.html，
        # 导致改版后点击按钮「没反应」（旧 JS 与后端不匹配）。
        if resp.mimetype == 'text/html':
            resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
            resp.headers['Pragma'] = 'no-cache'
            resp.headers['Expires'] = '0'
        return resp
    # SECRET_KEY: 优先环境变量，其次持久化文件，最后生成新密钥
    secret_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.secret_key')
    if os.environ.get('SECRET_KEY'):
        app.config['SECRET_KEY'] = os.environ['SECRET_KEY']
    elif os.path.exists(secret_file):
        app.config['SECRET_KEY'] = open(secret_file).read().strip()
    else:
        key = hashlib.sha256(os.urandom(64)).hexdigest()
        with open(secret_file, 'w') as f:
            f.write(key)
        app.config['SECRET_KEY'] = key
    app.config['DATABASE'] = os.path.join(base_dir, 'king.db')

    @app.route('/admin')
    def admin_page():
        return render_template('admin.html')

    @app.route('/')
    def index():
        return send_from_directory(app.static_folder, 'index.html')

    # 注册蓝图
    from routes.auth import auth_bp
    from routes.admin_users import admin_bp
    from routes.admin_config import config_bp
    from routes.llm_proxy import llm_bp
    from routes.saves_api import saves_bp
    app.register_blueprint(auth_bp, url_prefix='/api/auth')
    app.register_blueprint(admin_bp, url_prefix='/api/admin')
    app.register_blueprint(config_bp, url_prefix='/api/admin')
    app.register_blueprint(llm_bp, url_prefix='/api/llm')
    app.register_blueprint(saves_bp, url_prefix='/api/saves')

    @app.route('/api/ping')
    def ping():
        return jsonify({'ok': True, 'status': 'alive'})

    # 初始化数据库
    with app.app_context():
        from models import init_db
        init_db()

    return app

if __name__ == '__main__':
    app = create_app()
    app.run(host='0.0.0.0', port=5678, debug=os.environ.get('FLASK_DEBUG', '0') == '1')
