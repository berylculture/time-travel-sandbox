/**
 * 穿越沙盒 · 状态管理 + 存档系统
 *
 * 后端存储模式：通过 /api/saves/ API 持久化
 * 前端维护 GameStore.current 用于运行时状态
 */

const STORAGE_KEY = 'shachuan_saves';

/**
 * 生成唯一存档 ID
 */
function generateId() {
  return 'save_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
}

/**
 * 获取当前时间字符串
 */
function now() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 获取后端 API 的 Authorization header
 */
function _authHeaders() {
  const token = localStorage.getItem('token');
  if (!token) return null;
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
  };
}

/**
 * 判断是否启用后端模式
 */
function _useBackend() {
  return !!localStorage.getItem('token');
}

// ===== SQLite 内部状态（降级方案） =====

let _db = null;
let _useSQLite = false;
let _initPromise = null;

async function _initSQLite() {
  try {
    if (typeof initSqlJs === 'undefined') {
      throw new Error('sql.js 未加载');
    }

    const SQL = await initSqlJs({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/sql.js@1.11.0/dist/${file}`,
    });

    let data = null;
    try {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle('shachuan_saves.db');
      const file = await handle.getFile();
      const buf = await file.arrayBuffer();
      if (buf.byteLength > 0) {
        data = new Uint8Array(buf);
      }
    } catch (_) {
      try {
        const stored = localStorage.getItem(STORAGE_KEY + '_sqlite');
        if (stored) {
          const bytes = atob(stored);
          data = new Uint8Array(bytes.length);
          for (let i = 0; i < bytes.length; i++) {
            data[i] = bytes.charCodeAt(i);
          }
        }
      } catch (_2) { /* 无可恢复数据 */ }
    }

    _db = new SQL.Database(data);

    _db.run(`CREATE TABLE IF NOT EXISTS saves (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT,
      config TEXT,
      stats TEXT,
      timeline TEXT,
      history TEXT,
      step INTEGER DEFAULT 0,
      summary TEXT DEFAULT ''
    )`);

    _useSQLite = true;
    console.log('✅ SQLite 存档系统已初始化（降级方案）');

    // 迁移 localStorage → SQLite
    const countRows = _db.exec('SELECT COUNT(*) AS c FROM saves');
    const localCount = countRows.length > 0 ? countRows[0].values[0][0] : 0;

    if (localCount === 0) {
      try {
        const localSaves = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
        if (localSaves.length > 0) {
          const stmt = _db.prepare(
            `INSERT OR REPLACE INTO saves (id, name, created_at, updated_at, config, stats, timeline, history, step, summary)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );
          for (const s of localSaves) {
            const config = s.config || {};
            if (s.era && !config.era) config.era = s.era;
            if (s.identity && !config.identity) config.identity = s.identity;

            stmt.bind([
              s.id,
              s.name || '',
              s.createdAt || s.created_at || now(),
              s.updatedAt || s.updated_at || now(),
              JSON.stringify(config),
              JSON.stringify(s.stats || {}),
              JSON.stringify(s.timeline || []),
              JSON.stringify(s.history || []),
              s.step || 0,
              s.summary || '',
            ]);
            stmt.step();
            stmt.reset();
          }
          stmt.free();
          await _persistSQLite();
          console.log(`📦 已从 localStorage 迁移 ${localSaves.length} 个存档到 SQLite`);
        }
      } catch (_) { /* 迁移失败不影响使用 */ }
    }

    return true;
  } catch (e) {
    console.warn('⚠️ SQLite 初始化失败，回退到 localStorage:', e.message);
    _useSQLite = false;
    return false;
  }
}

async function _persistSQLite() {
  if (!_db) return;
  const exported = _db.export();

  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle('shachuan_saves.db', { create: true });
    const writable = await handle.createWritable();
    await writable.write(exported);
    await writable.close();
    return;
  } catch (_) {
    try {
      const bytes = new Uint8Array(exported);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      localStorage.setItem(STORAGE_KEY + '_sqlite', btoa(binary));
    } catch (_2) { /* 持久化失败可接受 */ }
  }
}

function _localSet(saves) {
  // 存档列表只存元数据，历史单独存，避免单 key 体积过大
  var meta = [];
  for (var si = 0; si < saves.length; si++) {
    var s = saves[si];
    var m = {};
    for (var k in s) { if (k !== 'history') m[k] = s[k]; }
    meta.push(m);
    // 将历史单独存到独立 key
    if (s.history && s.history.length > 0) {
      try { localStorage.setItem(STORAGE_KEY + '_hist_' + s.id, JSON.stringify(s.history)); } catch(e) {}
    }
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(meta));
}

function _localList() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

/** 从独立存储中加载指定存档的历史 */
function _localGetHistory(saveId) {
  try {
    var raw = localStorage.getItem(STORAGE_KEY + '_hist_' + saveId);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch(e) {
    return [];
  }
}

/** 删除指定存档的历史独立存储 */
function _localRemoveHistory(saveId) {
  try { localStorage.removeItem(STORAGE_KEY + '_hist_' + saveId); } catch(e) {}
}

// ===== 后端 API 辅助（带 try/catch 中文错误） =====

async function _safeFetch(input, init) {
  try {
    const resp = await fetch(input, init);
    return resp;
  } catch (e) {
    if (e.name === 'TypeError' && e.message.includes('fetch')) {
      throw new Error('⚠️ 无法连接到后端服务器，请检查服务器是否已启动');
    }
    throw new Error('⚠️ 网络请求失败: ' + e.message);
  }
}

/** 处理 401 未授权：清除 token 并跳转登录页 */
function _handleUnauthorized() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = 'login.html';
}

async function _backendGet(path) {
  const headers = _authHeaders();
  if (!headers) throw new Error('⚠️ 未登录，请先登录');
  const resp = await _safeFetch(path, { headers });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    if (resp.status === 401) { _handleUnauthorized(); return; }
    const friendly = resp.status === 403 ? '⚠️ 权限不足' :
                     `❌ 请求失败 (${resp.status})`;
    throw new Error(err.error || friendly);
  }
  return resp.json();
}

async function _backendPost(path, body) {
  const headers = _authHeaders();
  if (!headers) throw new Error('⚠️ 未登录，请先登录');
  const resp = await _safeFetch(path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    if (resp.status === 401) { _handleUnauthorized(); return; }
    const friendly = resp.status === 403 ? '⚠️ 权限不足' :
                     resp.status === 409 ? '⚠️ 资源冲突: ' + (err.error || '已存在') :
                     `❌ 请求失败 (${resp.status})`;
    throw new Error(err.error || friendly);
  }
  return resp.json();
}

async function _backendPut(path, body) {
  const headers = _authHeaders();
  if (!headers) throw new Error('⚠️ 未登录，请先登录');
  const resp = await _safeFetch(path, {
    method: 'PUT',
    headers,
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    if (resp.status === 401) { _handleUnauthorized(); return; }
    const friendly = resp.status === 403 ? '⚠️ 权限不足' :
                     `❌ 请求失败 (${resp.status})`;
    throw new Error(err.error || friendly);
  }
  return resp.json();
}

async function _backendDelete(path) {
  const headers = _authHeaders();
  if (!headers) throw new Error('⚠️ 未登录，请先登录');
  const resp = await _safeFetch(path, {
    method: 'DELETE',
    headers,
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    if (resp.status === 401) { _handleUnauthorized(); return; }
    const friendly = resp.status === 403 ? '⚠️ 权限不足' :
                     `❌ 请求失败 (${resp.status})`;
    throw new Error(err.error || friendly);
  }
  return resp.json();
}

// ===== GameStore 公共 API =====

const GameStore = {
  /** 当前游戏状态 */
  current: null,

  /** SQLite 初始化就绪 Promise（降级方案） */
  ready: null,

  /**
   * 初始化存档系统
   */
  async init() {
    if (!_initPromise) {
      _initPromise = _initSQLite();
    }
    await _initPromise;
  },

  // ======== 存档 CRUD（优先后端 API） ========

  /**
   * 创建新游戏存档（仅前端内存）
   * @param {string} name - 存档名称
   */
  newGame(name) {
    this.current = {
      id: generateId(),
      name: name || '未命名·穿越录',
      createdAt: now(),
      updatedAt: now(),
      config: {
        era: '待定',
        eraDescription: '',
        identity: '待定',
        identityType: 'unknown',
        maxYears: null,
        maxTurns: 20,
        model: GAME_CONFIG?.defaultModel || 'deepseek',
        _endingMode: false,
      },
      stats: {},
      timeline: [],
      history: [],
      step: 0,
      summary: '新旅程 · 尚未开局',
      _branches: [
        {
          id: 'origin',
          name: '初始线',
          stats: {},
          timeline: [],
          history: [],
          step: 0,
          createdAt: now(),
        }
      ],
      _activeBranch: 'origin',
    };
    return this.current;
  },

  /**
   * 将顶层状态同步到当前活跃分支
   */
  _syncActiveBranch() {
    if (!this.current || !this.current._activeBranch) return;
    var state = this.current;
    var branches = state._branches || [];
    for (var i = 0; i < branches.length; i++) {
      if (branches[i].id === state._activeBranch) {
        branches[i].stats = JSON.parse(JSON.stringify(state.stats));
        branches[i].timeline = JSON.parse(JSON.stringify(state.timeline));
        // 只有创建了分支才需要深拷贝 history（用于分支间独立回溯）。
        // 单条主线时跳过，避免 V8 枚举大 history 超限崩 "Too many properties to enumerate"。
        if (branches.length > 1) {
          branches[i].history = JSON.parse(JSON.stringify(state.history));
        }
        branches[i].step = state.step;
        break;
      }
    }
  },

  /**
   * 保存当前游戏状态
   * @returns {Promise<Object|null>}
   */
  async save() {
    if (!this.current) return null;
    this.current.updatedAt = now();

    // 将 _branches 和 _activeBranch 存入 config 供持久化
    var saveConfig = {};
    // 安全复制 config 属性（避免 spread/Object.assign 触发 V8 属性枚举上限）
    var cfg = this.current.config || {};
    var cfgKeys = [];
    try {
      cfgKeys = Object.keys(cfg);
    } catch (e) {
      console.warn('config 枚举失败，使用空配置:', e.message);
      cfg = {};
      cfgKeys = [];
    }
    for (var ci = 0; ci < cfgKeys.length; ci++) {
      saveConfig[cfgKeys[ci]] = cfg[cfgKeys[ci]];
    }
    saveConfig._endingMode = !!this.current._endingMode;
    // 分支存快照时剥离 history（完整历史已单独存为 save.history），
    // 避免分支多了以后 V8 枚举属性超限触发 "Too many properties to enumerate"
    var _branchSnapshots = (this.current._branches || []).map(function(b) {
      var s = { id: b.id, name: b.name, stats: b.stats, timeline: b.timeline, step: b.step, createdAt: b.createdAt };
      return s;
    });
    saveConfig._branches = _branchSnapshots;
    saveConfig._activeBranch = this.current._activeBranch || null;

    if (_useBackend()) {
      try {
        if (this.current._backendId) {
          // 已存在后端存档 → PUT
          const result = await _backendPut(`/api/saves/${this.current._backendId}`, {
            name: this.current.name,
            config: saveConfig,
            stats: this.current.stats,
            timeline: this.current.timeline,
            history: this.current.history,
            step: this.current.step,
          });
          this.current = {
            ...this.current,
            ...result,
            config: result.config ? (typeof result.config === 'string' ? JSON.parse(result.config) : result.config) : this.current.config,
            stats: result.stats ? (typeof result.stats === 'string' ? JSON.parse(result.stats) : result.stats) : this.current.stats,
            timeline: result.timeline ? (typeof result.timeline === 'string' ? JSON.parse(result.timeline) : result.timeline) : this.current.timeline,
            history: result.history ? (typeof result.history === 'string' ? JSON.parse(result.history) : result.history) : this.current.history,
          };
          showSaveToast('✅ 保存成功', 'success');
          return this.current;
        } else {
          // 新存档 → POST
          const result = await _backendPost('/api/saves/', {
            name: this.current.name,
            config: saveConfig,
            stats: this.current.stats,
            timeline: this.current.timeline,
            history: this.current.history,
            step: this.current.step,
          });
          this.current._backendId = result.id;
          this.current.id = result.id;
          showSaveToast('✅ 保存成功', 'success');
          return this.current;
        }
      } catch (e) {
        console.warn('后端保存失败，降级到本地:', e.message);
        // 降级到本地
      }
    }

    // 本地降级
    if (_useSQLite && _db) {
      try {
        const stmt = _db.prepare(
          `INSERT OR REPLACE INTO saves (id, name, created_at, updated_at, config, stats, timeline, history, step, summary)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        stmt.bind([
          this.current.id,
          this.current.name || '',
          this.current.createdAt || now(),
          this.current.updatedAt,
          JSON.stringify(saveConfig),
          JSON.stringify(this.current.stats || {}),
          JSON.stringify(this.current.timeline || []),
          JSON.stringify(this.current.history || []),
          this.current.step || 0,
          this.current.summary || '',
        ]);
        stmt.step();
        stmt.free();
        _persistSQLite().catch(() => {});
        showSaveToast('✅ 保存成功', 'success');
        return JSON.parse(JSON.stringify(this.current));
      } catch (e) {
        showSaveToast('❌ 保存失败: ' + e.message, 'error');
        console.warn('SQLite 保存失败，回退到 localStorage:', e.message);
        _useSQLite = false;
      }
    }

    // localStorage 降级
    try {
      const saves = this._localListAll();
      const idx = saves.findIndex(s => s.id === this.current.id);
      // 构建轻量存档，不用 JSON.stringify(this.current) 深拷贝全量数据
      var lightSave = {
        id: this.current.id,
        name: this.current.name,
        createdAt: this.current.createdAt,
        updatedAt: this.current.updatedAt,
        step: this.current.step || 0,
        summary: this.current.summary || '',
        config: saveConfig,
        stats: this.current.stats || {},
        timeline: this.current.timeline || [],
        _branches: this.current._branches || [],
        _activeBranch: this.current._activeBranch || null,
        _endingMode: !!this.current._endingMode,
        history: this.current.history || [],
      };
      if (idx >= 0) {
        saves[idx] = lightSave;
      } else {
        saves.unshift(lightSave);
      }
      _localSet(saves);
      showSaveToast('✅ 保存成功', 'success');
      return this.current;
    } catch (e) {
      showSaveToast('❌ 保存失败', 'error');
      console.error('localStorage 保存彻底失败:', e.message);
      return this.current;
    }
  },

  /**
   * 从存档系统载入存档
   * @param {string} id - 存档 ID
   * @returns {Promise<Object|null>}
   */
  async load(id) {
    if (_useBackend()) {
      try {
        const result = await _backendGet(`/api/saves/${id}`);
        this.current = {
          id: result.id,
          _backendId: result.id,
          name: result.name,
          createdAt: result.created_at,
          updatedAt: result.updated_at,
          config: typeof result.config === 'string' ? JSON.parse(result.config) : (result.config || {}),
          stats: typeof result.stats === 'string' ? JSON.parse(result.stats) : (result.stats || {}),
          timeline: typeof result.timeline === 'string' ? JSON.parse(result.timeline) : (result.timeline || []),
          history: typeof result.history === 'string' ? JSON.parse(result.history) : (result.history || []),
          step: result.step || 0,
          summary: result.summary || '',
        };
        if (!this.current.config.era) this.current.config.era = '待定';
        if (!this.current.config.identity) this.current.config.identity = '待定';
        if (this.current.config.maxYears === undefined) this.current.config.maxYears = null;
        if (this.current.config.maxTurns === undefined) this.current.config.maxTurns = 20;
        this.current._endingMode = !!this.current.config._endingMode;
        delete this.current.config._endingMode;
        this.current._branches = this.current.config._branches || [];
        delete this.current.config._branches;
        this.current._activeBranch = this.current.config._activeBranch || null;
        delete this.current.config._activeBranch;
        this._ensureOriginBranch(this.current);
        this._applyActiveBranch(this.current);
        return this.current;
      } catch (e) {
        console.warn('后端载入失败，降级到本地:', e.message);
        // 降级到本地
      }
    }

    // 本地降级
    if (_useSQLite && _db) {
      try {
        const stmt = _db.prepare(
          `SELECT id, name, created_at, updated_at, config, stats, timeline, history, step, summary
           FROM saves WHERE id = ?`
        );
        stmt.bind([id]);
        if (stmt.step()) {
          const row = stmt.getAsObject();
          const obj = {
            id: row.id,
            _backendId: null,
            name: row.name,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            config: this._safeJSON(row.config, {}),
            stats: this._safeJSON(row.stats, {}),
            timeline: this._safeJSON(row.timeline, []),
            history: this._safeJSON(row.history, []),
            step: row.step || 0,
            summary: row.summary || '',
          };
          if (!obj.config.era) obj.config.era = '待定';
          if (!obj.config.identity) obj.config.identity = '待定';
          if (obj.config.maxYears === undefined) obj.config.maxYears = null;
          if (obj.config.maxTurns === undefined) obj.config.maxTurns = 20;
          obj._endingMode = !!obj.config._endingMode;
          delete obj.config._endingMode;
          obj._branches = obj.config._branches || [];
          delete obj.config._branches;
          obj._activeBranch = obj.config._activeBranch || null;
          delete obj.config._activeBranch;
          this._ensureOriginBranch(obj);
          this._applyActiveBranch(obj);
          this.current = obj;
          stmt.free();
          return this.current;
        }
        stmt.free();
      } catch (e) {
        console.warn('SQLite 载入失败，回退到 localStorage:', e.message);
        _useSQLite = false;
      }
    }

    // localStorage 降级
    const saves = this._localListAll();
    const save = saves.find(s => s.id === id);
    if (!save) return null;
    this.current = JSON.parse(JSON.stringify(save));
    // 从独立存储恢复历史（老存档的 history 还在 saves 数组中，但新存的不在了）
    if (!this.current.history || this.current.history.length === 0) {
      this.current.history = _localGetHistory(id);
    }
    this._ensureOriginBranch(this.current);
    this._applyActiveBranch(this.current);
    return this.current;
  },

  /**
   * 删除存档
   * @param {string} id - 存档 ID
   */
  async delete(id) {
    if (_useBackend()) {
      try {
        await _backendDelete(`/api/saves/${id}`);
        return;
      } catch (e) {
        console.warn('后端删除失败，降级到本地:', e.message);
      }
    }

    // 本地降级
    if (_useSQLite && _db) {
      try {
        _db.run('DELETE FROM saves WHERE id = ?', [id]);
        _persistSQLite().catch(() => {});
        return;
      } catch (e) {
        console.warn('SQLite 删除失败，回退到 localStorage:', e.message);
        _useSQLite = false;
      }
    }

    let saves = this._localListAll();
    saves = saves.filter(s => s.id !== id);
    _localSet(saves);
    _localRemoveHistory(id);
  },

  /**
   * 列出所有存档
   * @returns {Promise<Array>}
   */
  async list() {
    if (_useBackend()) {
      try {
        const rows = await _backendGet('/api/saves/');
        return rows.map(r => ({
          id: r.id,
          _backendId: r.id,
          name: r.name,
          ...this._parseSaveRow(r),
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          savedAt: r.updated_at || r.created_at,
          step: r.step || 0,
        }));
      } catch (e) {
        console.warn('后端列表查询失败，降级到本地:', e.message);
      }
    }

    // 本地降级
    if (_useSQLite && _db) {
      try {
        const result = _db.exec(
          `SELECT id, name, created_at, updated_at, config, stats, timeline, step, summary
           FROM saves ORDER BY updated_at DESC`
        );
        if (result.length === 0) return [];
        const cols = result[0].columns;
        return result[0].values.map(row => {
          const obj = {};
          row.forEach((val, i) => {
            const col = cols[i];
            if (val === null || val === undefined) return;
            if (col === 'config') {
              try {
                const cfg = JSON.parse(val);
                obj.era = cfg.era || '未知';
                obj.identity = cfg.identity || '未知';
                obj.config = cfg;
                obj._endingMode = !!cfg._endingMode;
              } catch (_) {
                obj.era = '未知';
                obj.identity = '未知';
                obj.config = {};
              }
            } else if (col === 'created_at') {
              obj.createdAt = val;
              obj.savedAt = val;
            } else if (col === 'updated_at') {
              obj.updatedAt = val;
              obj.savedAt = val;
            } else {
              obj[col] = val;
            }
          });
          return obj;
        });
      } catch (e) {
        console.warn('SQLite 列表查询失败，回退到 localStorage:', e.message);
        _useSQLite = false;
      }
    }

    return this._localListAll();
  },

  /**
   * 解析后端返回的存档行
   */
  _parseSaveRow(r) {
    try {
      const cfg = typeof r.config === 'string' ? JSON.parse(r.config) : (r.config || {});
      return { era: cfg.era || '未知', identity: cfg.identity || '未知', config: cfg, _endingMode: !!cfg._endingMode };
    } catch (_) {
      return { era: '未知', identity: '未知', config: {} };
    }
  },

  /**
   * 从 localStorage 获取完整存档列表（内部方法）
   */
  _localListAll() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  },

  // ======== 数据变更 ========

  /**
   * 批量更新数值面板
   * @param {Object} changes - { 国库: -200, 和珅势力: 5, ... }
   */
  updateStats(changes) {
    if (!this.current) return;
    for (const [key, delta] of Object.entries(changes)) {
      if (this.current.stats[key]) {
        let newVal = this.current.stats[key].v + delta;
        const max = this.current.stats[key].m;
        const min = 0;
        newVal = Math.max(min, Math.min(max, newVal));
        this.current.stats[key].v = newVal;
        const pct = max > 0 ? newVal / max : 0.5;
        if (pct < 0.3) this.current.stats[key].t = 'bad';
        else if (pct > 0.7) this.current.stats[key].t = 'good';
        else this.current.stats[key].t = 'mid';
      }
    }
    this._syncActiveBranch();
  },

  /**
   * 定义初始数值面板（首轮由 LLM 创建）
   * @param {Object} stats - { 国库: { v:4300, u:'万两', m:8000, t:'mid' }, ... }
   */
  defineStats(stats) {
    if (!this.current) return;
    // 允许新增指标，不覆盖已有数据
    for (const [key, def] of Object.entries(stats)) {
      if (this.current.stats[key]) continue; // 已有同名指标则跳过
      this.current.stats[key] = {
        v: typeof def.v === 'number' ? def.v : 0,
        u: def.u || '',
        m: typeof def.m === 'number' && def.m > 0 ? def.m : 100,
        t: def.t || 'mid',
      };
    }
    this._syncActiveBranch();
  },

  /**
   * 添加年表事件
   * @param {Object} event - { year, event, detail? }
   */
  addTimelineEvent(event) {
    if (!this.current) return;
    this.current.timeline.push({
      y: event.year,
      e: event.event || event.e,
      detail: event.detail || '',
    });
    this._syncActiveBranch();
  },

  // ======== 对话历史 ========

  /**
   * 追加对话历史
   * @param {string} role - 'system'|'user'|'assistant'
   * @param {string} content - 消息内容
   */
  addToHistory(role, content) {
    if (!this.current) return;
    this.current.history.push({ role, content });
    this._syncActiveBranch();
  },

  /**
   * 获取用于 LLM 上下文的对话消息，超过 20 轮时自动截断并生成摘要
   * @param {number} maxRounds - 最大轮数（从尾部取）
   * @returns {Array<{role, content}>}
   */
  getContextMessages(maxRounds) {
    if (!this.current) return [];
    const rounds = maxRounds || GAME_CONFIG?.maxHistoryLength || 20;
    const history = this.current.history || [];
    
    // 按 user+assistant pair 截断
    const totalPairs = Math.floor(history.length / 2);
    if (totalPairs <= rounds) {
      return history.slice(-rounds * 2);
    }
    
    // 超过限制，截断早期对话并生成摘要
    const keepPairs = rounds;
    const trimmedPairs = totalPairs - keepPairs;
    
    // 保留最近 keepPairs 轮
    const recent = history.slice(-keepPairs * 2);
    
    // 从年表和当前状态生成摘要
    const state = this.current;
    const timeline = state.timeline || [];
    const lastTimeline = timeline.slice(-5).map(function(t) {
      return (t.y || '?') + ' ' + (t.e || t.event || '');
    }).join('；');
    
    const lastTwoPairs = history.slice(-4);
    var lastSummary = '';
    for (var i = 0; i < lastTwoPairs.length; i += 2) {
      var userMsg = lastTwoPairs[i];
      if (userMsg && userMsg.role === 'user') {
        lastSummary += (userMsg.content || '').slice(0, 80) + '；';
      }
    }
    
    var summary = '【此前摘要】玩家已进行了 ' + totalPairs + ' 轮决策';
    if (lastTimeline) summary += '，主要事件：' + lastTimeline + '。';
    summary += '当前局势：' + lastSummary;
    
    // 将摘要附加到最新一条 system prompt 风格的消息
    // 放在最近的 user 消息中作为前缀（不影响对话结构）
    if (recent.length > 0 && recent[0].role === 'user') {
      recent[0] = {
        role: 'user',
        content: summary + '\n\n' + recent[0].content
      };
    }
    
    return recent;
  },

  /**
   * 获取用于存档库摘要的文本
   * @returns {string}
   */
  getSummaryForArchive() {
    if (!this.current) return '无存档';
    const s = this.current;
    if (s.step === 0) return '新旅程 · 尚未开局';
    return s.summary || `已进行至决策第 ${s.step} 轮`;
  },

  // ======== 导出 / 导入 ========

  /**
   * 导出存档为 JSON 文件（下载）
   * @param {string} id - 存档 ID
   */
  async exportSave(id) {
    const prevCurrent = this.current;
    const save = await this.load(id);
    if (!save) {
      this.current = prevCurrent;
      console.warn('导出失败：未找到存档', id);
      return;
    }

    const dataStr = JSON.stringify(save, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `${save.name || '存档'}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    this.current = prevCurrent;
  },

  /**
   * 从 JSON 文件导入存档
   * @param {File} file - 用户选择的 .json 文件
   * @returns {Promise<Object>} 导入的存档
   */
  async importSave(file) {
    let text;
    try {
      text = await file.text();
    } catch (e) {
      throw new Error('⚠️ 无法读取文件: ' + e.message);
    }

    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error('⚠️ 存档文件格式无效，请确认是有效的 JSON');
    }

    if (!data.id || !data.name) {
      throw new Error('⚠️ 无效的存档文件：缺少 id 或 name 字段');
    }

    const save = {
      id: data.id,
      name: data.name,
      createdAt: data.createdAt || data.created_at || now(),
      updatedAt: now(),
      config: data.config || {},
      stats: data.stats || {},
      timeline: data.timeline || [],
      history: data.history || [],
      step: data.step || 0,
      summary: data.summary || '',
    };

    const config = save.config;
    if (data.era && !config.era) config.era = data.era;
    if (data.identity && !config.identity) config.identity = data.identity;

    if (_useBackend()) {
      try {
        const result = await _backendPost('/api/saves/', {
          name: save.name,
          config: config,
          stats: save.stats,
          timeline: save.timeline,
          history: save.history,
          step: save.step,
        });
        save.id = result.id;
        save._backendId = result.id;
      } catch (e) {
        console.warn('后端导入失败，降级到本地:', e.message);
      }
    }

    if (_useSQLite && _db) {
      const stmt = _db.prepare(
        `INSERT OR REPLACE INTO saves (id, name, created_at, updated_at, config, stats, timeline, history, step, summary)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      stmt.bind([
        save.id, save.name, save.createdAt, save.updatedAt,
        JSON.stringify(config), JSON.stringify(save.stats),
        JSON.stringify(save.timeline), JSON.stringify(save.history),
        save.step, save.summary,
      ]);
      stmt.step();
      stmt.free();
      await _persistSQLite();
    } else {
      const saves = this._localListAll();
      const idx = saves.findIndex(s => s.id === save.id);
      if (idx >= 0) {
        saves[idx] = save;
      } else {
        saves.unshift(save);
      }
      _localSet(saves);
    }

    this.current = save;
    return save;
  },

  /**
   * 分支兼容性：确保存在 origin 分支（Phase 8 旧存档迁移）
   */
  _ensureOriginBranch(obj) {
    var branches = obj._branches || [];
    var hasOrigin = branches.some(function(b) { return b.id === 'origin'; });
    if (!hasOrigin) {
      branches.unshift({
        id: 'origin',
        name: '初始线',
        stats: JSON.parse(JSON.stringify(obj.stats || {})),
        timeline: JSON.parse(JSON.stringify(obj.timeline || [])),
        history: JSON.parse(JSON.stringify(obj.history || [])),
        step: obj.step || 0,
        createdAt: now(),
      });
      obj._activeBranch = obj._activeBranch || 'origin';
    }
    obj._branches = branches;
  },

  /**
   * 从活跃分支恢复顶层状态
   */
  _applyActiveBranch(obj) {
    if (!obj._activeBranch || !obj._branches) return;
    for (var i = 0; i < obj._branches.length; i++) {
      if (obj._branches[i].id === obj._activeBranch) {
        var active = obj._branches[i];
        obj.stats = JSON.parse(JSON.stringify(active.stats || {}));
        obj.timeline = JSON.parse(JSON.stringify(active.timeline || []));
        // 分支快照可能没有 history（存档时已剥离防溢出），
        // 此时保留 obj 已有的完整历史不覆盖
        if (active.history && active.history.length > 0) {
          obj.history = JSON.parse(JSON.stringify(active.history));
        }
        obj.step = active.step || 0;
        break;
      }
    }
  },

  /**
   * 同步当前顶层状态到活跃分支（公开方法，供 engine.js 在 step 递增后调用）
   */
  syncActiveBranch() {
    this._syncActiveBranch();
  },

  /**
   * 创建分支：从当前分歧点克隆
   * @param {string} name - 分支名称
   * @returns {Promise<Object|null>}
   */
  async createBranch(name) {
    if (!this.current || this.current.step < 1) return null;

    var state = this.current;

    // 先保存当前状态到活跃分支
    this._syncActiveBranch();

    // 分歧点状态：去掉最后一条 user+assistant
    var forkStep = state.step - 1;
    var forkHistory = state.history.slice(0, -2);

    var branch = {
      id: 'branch_' + Date.now(),
      name: name || ('分支 ' + (state._branches.length + 1)),
      stats: JSON.parse(JSON.stringify(state.stats)),
      timeline: JSON.parse(JSON.stringify(state.timeline)),
      history: JSON.parse(JSON.stringify(forkHistory)),
      step: forkStep,
      forkPoint: {
        step: forkStep,
        context: (state.history[state.history.length - 2] || {}).content || '',
      },
      createdAt: now(),
    };

    state._branches.push(branch);
    await this.save();
    return branch;
  },

  /**
   * 切换到分支（双向可切）
   * @param {string} branchId - 分支 ID
   * @returns {Promise<boolean>}
   */
  async switchToBranch(branchId) {
    var state = this.current;
    if (!state || !state._branches) return false;

    var target = state._branches.find(function(b) { return b.id === branchId; });
    if (!target) return false;

    // 先保存当前状态到当前活跃分支
    this._syncActiveBranch();

    // 加载目标分支状态到顶层
    state.stats = JSON.parse(JSON.stringify(target.stats || {}));
    state.timeline = JSON.parse(JSON.stringify(target.timeline || []));
    // 如果目标分支没有 history（单主线时 origin 分支的 history 未被存储），保留当前历史
    if (target.history && target.history.length > 0) {
      state.history = JSON.parse(JSON.stringify(target.history));
    }
    state.step = target.step || 0;
    state.summary = '分支：' + target.name + '（第 ' + (target.step || 0) + ' 轮）';
    state._activeBranch = branchId;

    await this.save();
    return true;
  },

  // ======== 工具方法 ========

  /**
   * 安全解析 JSON，失败返回默认值
   */
  _safeJSON(str, defaultVal) {
    if (!str) return defaultVal;
    try {
      return JSON.parse(str);
    } catch (e) {
      return defaultVal;
    }
  },
};

// ===== 保存反馈提示 =====
function showSaveToast(msg, type) {
  var existing = document.querySelectorAll('.save-toast');
  existing.forEach(function(t) { t.remove(); });
  var toast = document.createElement('div');
  toast.className = 'save-toast';
  toast.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:9999;padding:10px 24px;border-radius:8px;font-size:14px;font-family:inherit;opacity:0;transition:opacity 0.5s ease;' +
    (type === 'success'
      ? 'background:#1a3a1a;border:1px solid #4a8a4a;color:#6db56d;'
      : 'background:#3a1a1a;border:1px solid #8a4a4a;color:#c06060;');
  toast.textContent = msg;
  document.body.appendChild(toast);
  requestAnimationFrame(function() { toast.style.opacity = '1'; });
  setTimeout(function() { toast.style.opacity = '0'; setTimeout(function() { toast.remove(); }, 500); }, 3000);
}

// ===== 自动开始初始化（非阻塞） =====
GameStore.ready = GameStore.init();
