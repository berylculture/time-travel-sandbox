/**
 * 穿越沙盒 · LLM 适配层
 *
 * 统一接口，通过后端代理调用 DeepSeek API 和本地 Ollama。
 */

/**
 * 获取当前登录用户的 token
 */
function getToken() {
  return localStorage.getItem('token') || '';
}

/**
 * 安全解析错误信息
 */
function parseError(resp) {
  try {
    return resp.json();
  } catch (_) {
    return null;
  }
}

/**
 * 通过后端代理统一调用 LLM
 *
 * @param {Array} messages  - [{role, content}, ...]
 * @param {Object} options  - { model: 'deepseek'|'qwen-local', temperature, max_tokens }
 * @returns {Promise<{content: string, usage: {prompt_tokens: number, completion_tokens: number}}>}
 */
async function llmChat(messages, options) {
  const token = getToken();
  if (!token) {
    throw new Error('未登录，请先登录');
  }

  const modelType = options?.model || GAME_CONFIG?.defaultModel || 'deepseek';

  const body = {
    messages: messages,
    modelType: modelType,
    temperature: options?.temperature ?? 0.7,
    max_tokens: options?.max_tokens ?? 2048,
  };

  let response;
  try {
    response = await fetch('/api/llm/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    // 网络异常
    if (e.name === 'TypeError' && e.message.includes('fetch')) {
      throw new Error('⚠️ 无法连接到服务器，请检查后端是否已启动（cd KING && python3 app.py）');
    }
    throw new Error('⚠️ 网络请求失败: ' + e.message);
  }

  if (!response.ok) {
    let errMsg = `❌ LLM 请求失败 (${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody.error) errMsg += `: ${errBody.error}`;
    } catch (_) {
      if (response.status === 502) {
        errMsg = '⚠️ 后端代理异常，请检查 DeepSeek API Key 配置或 Ollama 服务状态';
      } else if (response.status === 403) {
        errMsg = '⚠️ 权限不足';
      }
    }
    if (response.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = 'login.html';
      return;
    }
    throw new Error(errMsg);
  }

  let data;
  try {
    data = await response.json();
  } catch (e) {
    throw new Error('⚠️ 解析服务器响应失败，请重试');
  }

  if (!data.content) {
    throw new Error('⚠️ 服务器返回数据异常，缺少 content 字段');
  }

  return {
    content: data.content,
    usage: { prompt_tokens: 0, completion_tokens: 0 },
  };
}

/**
 * 检测模型状态
 */
async function checkOllama() {
  try {
    const token = getToken();
    const resp = await fetch('/api/admin/ollama-status', {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (!resp.ok) return { ok: false, message: '检测失败' };
    const data = await resp.json();
    if (data.online) {
      return { ok: true, message: '在线 · ' + (data.models || []).length + ' 个模型' };
    }
    return { ok: false, message: data.error || 'Ollama 未运行' };
  } catch (e) {
    return { ok: false, message: '无法连接后端' };
  }
}
