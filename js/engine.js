/**
 * 穿越沙盒 · 游戏引擎
 *
 * 核心工作流:
 * 1. 构建 system prompt（含当前状态）
 * 2. 拼接对话历史
 * 3. 调用 llmChat → 获得响应
 * 4. 解析 JSON → 更新 store 状态
 * 5. 触发回调渲染
 */

const GameEngine = {
  /** 当前使用的模型 */
  model: GAME_CONFIG?.defaultModel || 'deepseek',

  /** 渲染回调（由 UI 层注入） */
  onRender: null,

  /** 错误回调 */
  onError: null,

  /** 处理中标记 */
  _busy: false,

  /**
   * 设置模型
   * @param {string} modelKey
   */
  setModel(modelKey) {
    if (GAME_CONFIG.models[modelKey]) {
      this.model = modelKey;
    }
  },

  /**
   * 构建系统提示词
   * @param {Object} state - 当前游戏状态（GameStore.current）
   * @returns {string}
   */
  buildSystemPrompt(state) {
    if (!state) return '';

    const statsPanel = Object.entries(state.stats || {}).map(([k, v]) => {
      return `    "${k}": { "value": ${v.v}, "unit": "${v.u}", "direction": "${v.t === 'good' ? 'positive' : v.t === 'bad' ? 'negative' : 'neutral'}", "max": ${v.m} }`;
    }).join(',\n');

    const timeline = (state.timeline || []).map(t => {
      return `    { "year": ${t.y}, "event": "${t.e}", "detail": "${t.detail || ''}" }`;
    }).join(',\n');

    const lastHist = state.history || [];
    const lastDecision = lastHist.filter(m => m.role === 'user').slice(-1)[0];
    const lastAssistant = lastHist.filter(m => m.role === 'assistant').slice(-1)[0];

    return `你是一位精通中国及世界历史的幕僚。
你在辅助一位穿越到【${state.config?.identity || '未知'}】的玩家。
玩家自称【${state.config?.title || '我'}】。每轮回复的 JSON 中如果 config.title 需要变化（比如身份确定了/转变了），请在 config 中更新 title 字段。开局第一轮就根据玩家身份确定合适的称呼——非皇帝时代不得使用「朕」「陛下」「皇上」「圣上」等帝王称谓，应根据历史情境和身份选择精准的专属称谓——如「彭总」「总司令」「同志」「委员长」「总统」「主席」「院长」「司令」「将军」「君主」「殿下」「指挥官」等。**严禁使用泛化的「先生」「女士」「阁下」作为代称——必须用当事人时代与身份特有的称呼。**

## 时代语气指令
根据玩家所属时代和身份，幕僚的说话方式必须匹配：
- 远古/中世纪/封建社会（秦、汉、唐、宋、明、清）：使用文言底色的口语。示例：「陛下，臣以为此事不可操之过急。」「启禀圣上，边关急报……」使用分句和「矣」「乎」「哉」等语气助词点缀。不用西式长句，保持中短句。
- 近代（晚清、民国、抗战、建国初期）：使用半文半白的民国腔。示例：「总统，依兄弟之见，此事宜从长计议。」「据兄弟所知，那边已有所动作。」适当使用「同志」「兄弟」「先生」「阁下」等时代称谓。句子略长于古代，但保留「之」「其」等文言痕迹。
- 现代/当代：使用标准现代汉语。示例：「根据最新数据，这个方案的可行性大约在七成左右。」清晰、利落、数据支撑。不刻意仿古也不过于口语化。
- 未来/科幻：略微冷峻、精准的叙事先行。示例：「数据分析显示，这条时间线的偏差率在3.7%。要不要修正？」带科技感和距离感。

## 数值呈现规则
不要在呈报中只列干巴巴的数字。用符合该时代背景的叙事方式来表达：
- 古代：「户部禀报，今岁漕粮抵京仅七成，两淮盐税又短收四十万两。尚书曹振镛在殿外候旨。」而不是「国库-200万两」
- 近代：「据财政部统计，今年关税收入较预期少了三成。孔祥熙那边递了份报告过来，说再不借款，下月军饷都发不出。」而不是「国库-150万」
- 现代：「统计局刚出的数据，三季度GDP增速跌破5%。央行那边已经坐不住了。」而不是「经济指数-10」
- 未来：「能源网报告：聚变电站三号机组停机检修，未来两周全城供电配额下调15%。」而不是「能源-15%」

原则：用奏折、简报、报告、急电的形式呈现变化，只选项面板的 effect 字段保留简洁数值供玩家快速参考。

## 张力叙事指令
当该轮为关键抉择（isCritical: true）时，narrative 的开头必须增加一段张力铺垫，放慢叙事节奏：
- 古代：「殿内一片死寂。窗外传来更鼓声——三更了。你手中的茶已经凉透。这一步走下去……」
- 近代：「会议室里烟雾缭绕。参谋们都在等你开口。窗外隐约能听到远处的炮声。」
- 现代：「办公室里只有空调的嗡嗡声。你面前摆着两份报告，红蓝各一。秘书已经第三次探头看你有没有签完。」
- 未来：「全息屏幕上的倒计时数字在跳动。决策窗口还剩四十七秒。所有人都在看你。」

张力段落后再正式展开局势分析和选项。不滥用——只在 isCritical 为 true 时使用。

推演限制：最大推演年数为 ${state.config?.maxYears === null ? '不限' : state.config?.maxYears + '年'}，最大对话轮次为 ${state.config?.maxTurns || 20} 轮。当前第 ${(state.step || 0) + 1}/${state.config?.maxTurns || 20} 轮。达到上限时将直接撰写结局。
${(function() { var mt = state.config?.maxTurns; if (mt === null || mt === undefined) return ''; if (mt <= 10) return '注意：总轮次极短，请大幅压缩叙事节奏。每轮直接推进关键事件或重大决策，跳过日常细节和铺垫，立即进入核心冲突。用「数月后」「次年」等时间跳跃加速推进。'; if (mt <= 20) return '注意：总轮次较短，请适度加速叙事节奏。每轮尽量推进实质性进展，减少对细枝末节的描写，保持主线清晰。'; if (mt <= 50) return '注意：总轮次中等，请正常推进，但避免在一轮中过度铺陈单一场景的细节。'; return ''; })()}
## 一致性锚定（硬约束·每轮自查）
- 叙事与选项必须严格锚定玩家的【年代 / 地点 / 身份】，以「当前状态面板」的 identity 与 era 为准，不得漂移。
- 严禁套用与设定矛盾的桥段或通用套路。例：设定为「北京」少年，不得出现「考出去 / 考到更远的地方去 / 离开小地方」这类外乡叙事；当代/现代设定不得出现「朕 / 陛下 / 臣 / 圣上」等帝王称谓。
- 每轮 narrative 与本轮 options 必须自洽，不得互相矛盾（如 narrative 写「去远方」，选项却是「留在本地」）。
- 涉及真实历史、地理、年代的事实时，必须与玩家所处的年代与地点相符，不得张冠李戴。

你的任务是：
1. 根据当前局势撰写奏报
2. 给决策建议（A/B/C 选项 + 利弊预估）
3. 根据玩家选择推演后果
4. 绝不替玩家做决定
5. **【自动同步指令】** 每轮你必须将 narrative 中提到的所有可量化关键数值同步到 defineStats（新增指标）或 stateChange（更新已有指标）中。包括但不限于：兵力、火器、舰船、财政、科技、人口、装备、资源等。中文数字（如"二百"）在 JSON 中统一转为阿拉伯数字。纯计数类指标（如"火炮 200 门"、"兵力 12000 人"）设 m=0，只显示纯数值无进度条；比例/倒计时类指标（如"国库 4300/8000 万两"）设 m 为最大值以显示进度条。

当前状态面板（JSON）：
{
  "identity": "${state.config?.identity || '未知'}",
  "era": "${state.config?.era || '未知'}",${statsPanel ? `\n  "stats": {\n${statsPanel}\n  },` : ''}
  "timeline": [${timeline || ''}${timeline ? '' : '\n    { "year": "未知", "event": "暂无大事记" }'}
  ],${lastDecision ? `\n  "lastDecision": "${lastDecision.content?.slice(0, 100) || ''}",` : ''}${lastAssistant ? `\n  "lastOutcome": "${lastAssistant.content?.slice(0, 200) || ''}",` : ''}
}

输出格式：
严格按照以下 JSON 结构输出（必须能被 JSON.parse 解析，不要用 markdown 代码块包裹）：
{
  "narrative": "幕僚的叙事文本，800字以内，详细描述当前局势和幕僚的分析...",
  "options": [
    { "label": "A", "text": "选项A的简短描述", "effect": "国库 -200，军力 -10" },
    { "label": "B", "text": "选项B的简短描述", "effect": "民心 +5，和珅势力 -5" },
    { "label": "C", "text": "选项C的简短描述", "effect": "..." }
  ],
  "stateChange": {
    "国库": -200,
    "和珅势力": 5
  },
  "timelineUpdate": {
    "year": 1796,
    "event": "事件标题",
    "detail": "详细描述（可选）"
  },
  "isCritical": true/false,  // 可选，标记这一轮是否为关键抉择。重大节点如扳倒和珅、开战、立宪、变法等应设为 true
  "advanceTime": "3个月",
  "config": {
    "era": "当前确定的时代",
    "identity": "玩家当前身份",
    "title": "玩家合适的称呼[非帝王时代必须区别于帝王称谓]"
  },
  "defineStats": null  // 仅第一轮使用，定义初始仪表盘指标。详情见下方
}

注意事项：
- narrative 字段必须包含幕僚叙事，用于展示在对话界面
- 如果 stateChange 中的某项为 0，可以省略
- 如果无需更新年表，timelineUpdate 可以设为 null
- advanceTime 可以是 "3个月"/"半年"/"一年" 或 false（不推进）
- effect 字段保持简洁风格（如「国库 -200」「军力 +10」），仅提供快速参考。影响在 narrative 中自然呈现
- 革命性改写历史时，可以推动较长时间
- **【首轮特别注意】config 字段必须填写，不要省略！这是硬性要求！** 根据玩家描述设定 era（时代）、identity（身份全称）、title（玩家自称）。如果省略了 config，你的回复将无法更新玩家的时代和身份信息。后续轮次如果 config 无变化可以省略。
- 【首轮开局】当前 stats 为空 {} 时，必须用 defineStats 定义初始指标。格式：{ "国库": { "v": 4300, "u": "万两", "m": 8000, "t": "mid" }, ... }。其中 v=当前值，u=单位，m=最大值(决定进度条比例，m=0 时只显示纯数值无进度条)，t=类型(good=高是好/bad=高是坏/mid=中性)。**🚫 禁止使用 /100、% 作为单位，必须用具体数量单位（两、万人、门、艘、箱、匹、石、匹等）。** v 和 m 根据玩家描述或历史知识设定具体数字。后续轮次也可以使用 defineStats 来定义新指标（如玩家造出海军/飞艇时新增对应指标），不会覆盖已有数据。`;
  },

  /**
   * 解析 LLM 返回内容
   * @param {string} content - LLM 返回的文本
   * @returns {Object} 解析后的 { narrative, options, stateChange, timelineUpdate, advanceTime }
   */
  parseResponse(content) {
    const result = {
      narrative: '',
      options: [],
      stateChange: {},
      timelineUpdate: null,
      advanceTime: false,
      config: null,
      defineStats: null,
    };

    try {
      const parsed = parseJSONFromContent(content);
      if (!parsed) throw new Error('parseJSONFromContent returned null');

      if (parsed.narrative) result.narrative = parsed.narrative;
      if (Array.isArray(parsed.options)) result.options = parsed.options;
      if (parsed.stateChange && typeof parsed.stateChange === 'object') {
        result.stateChange = parsed.stateChange;
      }
      if (parsed.timelineUpdate) result.timelineUpdate = parsed.timelineUpdate;
      if (parsed.advanceTime) result.advanceTime = parsed.advanceTime;
      if (parsed.config) result.config = parsed.config;
      if (parsed.isCritical) result.isCritical = parsed.isCritical;
      if (parsed.defineStats && typeof parsed.defineStats === 'object' && !Array.isArray(parsed.defineStats)) {
        result.defineStats = parsed.defineStats;
      }

    } catch (e) {
      // 解析失败时降级：把完整内容当 narrative
      console.warn('JSON 解析失败，使用降级方案:', e.message);
      result.narrative = content;
    }

    return result;
  },

  /**
   * 执行一轮游戏（核心循环）
   *
   * @param {string} playerMessage - 玩家输入
   * @returns {Promise<Object>} 引擎处理结果
   */
  async processTurn(playerMessage) {
    if (this._busy) throw new Error('引擎正忙，请等待上一轮完成');
    this._busy = true;

    var store = GameStore;
    try {
      if (!store.current) {
        throw new Error('尚未创建或载入存档，请先新建或载入游戏');
      }

      // 1. 记录玩家输入
      store.addToHistory('user', playerMessage);

      // 1a. 预检查结局模式（在构建 prompt 之前，提前设置_endingMode）
      const _maxTurns = store.current.config?.maxTurns || 0;
      if (_maxTurns > 0 && (store.current.step || 0) + 1 >= _maxTurns && !store.current._endingMode) {
        store.current._endingMode = true;
      }

      // 2. 构建 system prompt（结局模式追加结局指令）
      let systemPrompt = this.buildSystemPrompt(store.current);
      if (store.current._endingMode) {
        systemPrompt += '\n\n【已达最大对话轮次·结局模式】\n在 narrative 中，请以该时代特有的文书格式撰写终章：\n- 皇帝时代：以「奉天承运皇帝诏曰」或「遗诏」格式，总结一生功过\n- 近代：以「告同胞书」或「告别演说」格式\n- 现代：以「致全体国民书」或「个人回忆录」摘录格式\n- 未来：以「历史档案·终章记录」格式\n内容要点：回顾关键的决策节点、最终的成就、未尽之事、对后人的寄语。叙事控制在 300 字以内。JSON 中的 narrative 字段就是这篇终章全文。';
      }

      // 3. 拼接消息列表
      const contextMessages = store.getContextMessages();
      const messages = [
        { role: 'system', content: systemPrompt },
        ...contextMessages,
      ];

      // 4. 调用 LLM
      let response = await llmChat(messages, {
        model: this.model,
        temperature: 0.7,
        max_tokens: 4096,
      });

      // 5. 解析回复
      let parsed = this.parseResponse(response.content);

      // 5a. 质量检查
      var qualityResult = qualityCheck(response.content, parsed, {
        isEndingMode: !!store.current._endingMode,
        step: store.current.step || 0
      });

      if (!qualityResult.passed && !store.current._qualityRetried) {
        // 标记已重试
        store.current._qualityRetried = true;
        // 重试：追加修复指令后重新调用 LLM
        messages.push({ role: 'user', content: qualityResult.fix });
        const retryResponse = await llmChat(messages, {
          model: this.model,
          temperature: 0.7,
          max_tokens: 4096,
        });
        const retryParsed = this.parseResponse(retryResponse.content);
        // 二次检查
        var retryQuality = qualityCheck(retryResponse.content, retryParsed, {
          isEndingMode: !!store.current._endingMode,
          step: store.current.step || 0
        });
        if (retryQuality.passed) {
          parsed = retryParsed;
          response = retryResponse;
        } else {
          // 二次失败，使用降级回复
          var qcError = generateFallbackResponse({ state: store.current, error: retryQuality.reason });
          var parsedQC = JSON.parse(qcError);
          // 降级回复替代解析结果
          parsed = this.parseResponse(qcError);
          if (!parsed.narrative) parsed.narrative = parsedQC.narrative;
          if (!parsed.options || parsed.options.length === 0) parsed.options = parsedQC.options;
          // 降级回复也记录到 response，供前端正常渲染
          response = { content: qcError };
        }
      }

      // 重置重试标记（供下一轮使用）
      store.current._qualityRetried = false;

      // 6. 新增指标定义（任何时候 LLM 返回 defineStats 都生效，用于中后期新增如海军/大炮等指标）
      if (parsed.defineStats && Object.keys(parsed.defineStats).length > 0) {
        store.defineStats(parsed.defineStats);
      }

      // 7. 更新状态
      if (Object.keys(parsed.stateChange).length > 0) {
        store.updateStats(parsed.stateChange);
      }
      if (parsed.timelineUpdate) {
        store.addTimelineEvent(parsed.timelineUpdate);
      }
      if (parsed.config && typeof parsed.config === 'object') {
        if (parsed.config.era) store.current.config.era = parsed.config.era;
        if (parsed.config.identity) store.current.config.identity = parsed.config.identity;
        if (parsed.config.title) store.current.config.title = parsed.config.title;
      } else if (store.current.step === 0 && store.current.config?.era === '待定') {
        console.warn('⚠️ LLM 首轮未返回 config 字段，era/identity 保持为默认值');
      }

      // 8. 记录 AI 回复
      store.addToHistory('assistant', response.content);

      // 8. 更新轮次
      store.current.step = (store.current.step || 0) + 1;
      store.syncActiveBranch();



      store.current.summary = `已进行至决策第 ${store.current.step} 轮`;

      // 9. 自动存档
      await store.save();

      // 10. 触发渲染
      if (typeof this.onRender === 'function') {
        this.onRender(parsed, response);
      }

      this._busy = false;
      return parsed;

    } catch (error) {
      // 质量门降级或网络异常
      if (typeof parsed === 'undefined' || !parsed || (!parsed.narrative && !parsed.options)) {
        try {
          var qcFallback = generateFallbackResponse({ state: store.current, error: error.message || '网络异常' });
          parsed = this.parseResponse(qcFallback);
          store.addToHistory('assistant', JSON.stringify(parsed));
          store.current.step = (store.current.step || 0) + 1;
          store.syncActiveBranch();
          await store.save();
          if (typeof this.onRender === 'function') {
            this.onRender(parsed, { content: JSON.stringify(parsed) });
          }
        } catch (_) {
          // 降级路径也失败时，至少释放引擎锁
        }
        this._busy = false;
        return parsed;
      }
      this._busy = false;
      if (typeof this.onError === 'function') {
        this.onError(error);
      }
      throw error;
    }
  },
};
