/**
 * 穿越沙盒 · 共享工具函数
 */

/**
 * 从 LLM 返回内容中解析 JSON
 * 处理 markdown 代码块包裹、前后文本干扰等情况
 * @param {string} content - LLM 返回的原始文本
 * @returns {Object|null} 解析后的对象，或 null 表示解析失败
 */
/**
 * LLM 回复质量检查
 * @param {string} content - LLM 原始回复
 * @param {Object|null} parsed - parseJSONFromContent 的结果
 * @param {Object} context - { isEndingMode, step }
 * @returns {Object} { passed, reason, fix }
 */
function qualityCheck(content, parsed, context) {
  // 门 1：JSON 解析检查
  if (!parsed) {
    return { passed: false, reason: 'JSON解析失败', fix: '请严格按照 JSON 格式输出，不要添加多余文本' };
  }

  // 门 2：narrative 内容检查
  const narrative = (parsed.narrative || '').trim();
  if (narrative.length < 50) {
    return { passed: false, reason: '叙事过短', fix: '请详细描述当前局势，提供至少 200 字的幕僚呈报' };
  }
  // 检查是否只是重复数字（无实质内容）
  if (narrative.length < 80 && /[+-]\d+/.test(narrative)) {
    return { passed: false, reason: '叙事仅有数字', fix: '请用符合时代背景的叙事方式描述局势，不要只列数字变化' };
  }

  // 门 3：选项检查（非结局模式必须有选项）
  if (!context.isEndingMode && (!parsed.options || !Array.isArray(parsed.options) || parsed.options.length === 0)) {
    return { passed: false, reason: '缺少决策选项', fix: '请提供 2-3 个决策选项供玩家选择' };
  }

  // 门 4：选项格式检查
  if (Array.isArray(parsed.options)) {
    for (var i = 0; i < parsed.options.length; i++) {
      var opt = parsed.options[i];
      if (!opt.text || opt.text.length < 5) {
        return { passed: false, reason: '选项内容过短', fix: '请为每个选项提供至少 10 字的描述' };
      }
    }
  }

  return { passed: true, reason: '', fix: '' };
}

/**
 * 生成降级回复（当 LLM 连续失败时使用）
 * @param {Object} context - { state, error }
 * @returns {string} 有效的 JSON 字符串
 */
function generateFallbackResponse(context) {
  var fallback = {
    narrative: '幕僚近日操劳过度，今日呈报略显潦草。据现有情报，局势仍按此前推演方向演进。请告知你的下一步决策。',
    options: [
      { label: 'A', text: '令幕僚休整一日，明日再议', effect: '无变化' },
      { label: 'B', text: '按上一轮方案继续推进', effect: '延续当前方向' },
      { label: 'C', text: '召见其他臣工问策', effect: '情报 +5' }
    ],
    stateChange: {},
    timelineUpdate: null,
    advanceTime: false,
    config: context.state ? {
      era: context.state.config?.era || '待定',
      identity: context.state.config?.identity || '待定',
      title: context.state.config?.title || '朕'
    } : null
  };
  return JSON.stringify(fallback);
}

function parseJSONFromContent(content) {
  if (!content) return null;
  try {
    let jsonStr = content;
    // 去掉 markdown 代码块标记
    const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (codeBlockMatch) {
      jsonStr = codeBlockMatch[1].trim();
    }
    // 尝试找到第一个 { 和最后一个 } 之间的内容
    const firstBrace = jsonStr.indexOf('{');
    const lastBrace = jsonStr.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      jsonStr = jsonStr.substring(firstBrace, lastBrace + 1);
    }
    return JSON.parse(jsonStr);
  } catch (e) {
    return null;
  }
}
