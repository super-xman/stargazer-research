export const CATEGORY_ORDER = [
  "base",
  "ai_model",
  "data_source",
  "notification",
  "system",
  "agent",
  "backtest",
  "uncategorized",
] as const;

export const CATEGORY_META: Record<
  string,
  { title: string; description: string; glyph: string; iconBg: string; iconFg: string }
> = {
  base: {
    title: "基础设置",
    description: "管理自选股与基础运行参数",
    glyph: "★",
    iconBg: "#a8c7fa",
    iconFg: "#062e6f",
  },
  ai_model: {
    title: "AI 模型",
    description: "管理 LLM 渠道、主备模型与推理参数",
    glyph: "✦",
    iconBg: "#d7aefb",
    iconFg: "#3c1361",
  },
  data_source: {
    title: "数据源",
    description: "管理行情数据源、新闻搜索与优先级策略",
    glyph: "◈",
    iconBg: "#7fcfff",
    iconFg: "#003355",
  },
  notification: {
    title: "通知渠道",
    description: "管理机器人、Webhook、邮件与消息推送测试",
    glyph: "✉",
    iconBg: "#81c995",
    iconFg: "#0a3818",
  },
  system: {
    title: "系统与调度",
    description: "管理定时任务调度、服务连接、认证密码与 .env 导入导出",
    glyph: "⚙",
    iconBg: "#fdd663",
    iconFg: "#3f2e00",
  },
  agent: {
    title: "Agent 设置",
    description: "管理 Agent 模式、策略与多 Agent 编排参数",
    glyph: "◎",
    iconBg: "#f6aea9",
    iconFg: "#5c1010",
  },
  backtest: {
    title: "回测配置",
    description: "管理回测开关、评估窗口与引擎参数",
    glyph: "◔",
    iconBg: "#f9c68d",
    iconFg: "#4a2500",
  },
  uncategorized: {
    title: "其他配置",
    description: "其他未归类的系统配置项",
    glyph: "⋯",
    iconBg: "#bdc1c6",
    iconFg: "#202124",
  },
};

export const ESSENTIAL_SETTING_KEYS = new Set<string>([
  "STOCK_LIST",
  "SCREENING_ENABLED",
  "REPORT_LANGUAGE",
  "MARKET_REVIEW_ENABLED",
  "LLM_CHANNELS",
  "LITELLM_MODEL",
  "LITELLM_FALLBACK_MODELS",
  "VISION_MODEL",
  "LITELLM_CONFIG",
  "LLM_TEMPERATURE",
  "MODELFLARE_KEY",
  "AIHUBMIX_KEY",
  "GEMINI_API_KEY",
  "DEEPSEEK_API_KEY",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "OPENAI_MODEL",
  "ANTHROPIC_API_KEY",
  "OLLAMA_API_BASE",
  "TUSHARE_TOKEN",
  "TICKPLUS_API_KEY",
  "TAVILY_API_KEYS",
  "BOCHA_API_KEYS",
  "FREE_NEWS_SEARCH_ENABLED",
  "ENABLE_REALTIME_QUOTE",
  "REALTIME_SOURCE_PRIORITY",
  "WECHAT_WEBHOOK_URL",
  "FEISHU_WEBHOOK_URL",
  "DINGTALK_WEBHOOK_URL",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
  "EMAIL_SENDER",
  "EMAIL_PASSWORD",
  "EMAIL_RECEIVERS",
  "SCHEDULE_ENABLED",
  "SCHEDULE_TIME",
  "SCHEDULE_TIMES",
  "AGENT_MODE",
  "AGENT_SKILLS",
  "AGENT_ARCH",
  "BACKTEST_ENABLED",
  "BACKTEST_EVAL_WINDOW_DAYS",
]);

export const FIELD_TITLE_ZH: Record<string, string> = {
  // 基础设置
  STOCK_LIST: "自选股列表",
  SCREENING_ENABLED: "启用内置智能选股",

  // AI 模型
  GENERATION_BACKEND: "分析生成方式",
  GENERATION_FALLBACK_BACKEND: "备用生成方式",
  OPENCODE_CLI_MODEL: "OpenCode CLI 模型",
  GENERATION_BACKEND_TIMEOUT_SECONDS: "生成超时（秒）",
  GENERATION_BACKEND_MAX_OUTPUT_BYTES: "最大输出大小（字节）",
  GENERATION_BACKEND_MAX_CONCURRENCY: "模型生成最大并发",
  LOCAL_CLI_BACKEND_MAX_CONCURRENCY: "本地命令行最大并发",
  LITELLM_MODEL: "主分析模型",
  AGENT_LITELLM_MODEL: "Agent 主模型",
  LITELLM_FALLBACK_MODELS: "备选降级模型",
  LITELLM_CONFIG: "高级模型路由配置",
  LLM_CHANNELS: "LLM 渠道列表",
  LLM_TEMPERATURE: "模型采样温度",
  LLM_PROMPT_CACHE_TELEMETRY_ENABLED: "Prompt Cache 遥测",
  LLM_PROMPT_CACHE_HINTS_ENABLED: "Prompt Cache 缓存提示",
  LLM_PROMPT_CACHE_DIAGNOSTICS_LEVEL: "Prompt Cache 诊断级别",
  LLM_USAGE_HMAC_SECRET: "LLM 用量 HMAC 密钥",
  LLM_USAGE_HMAC_KEY_VERSION: "LLM 用量 HMAC 版本",
  MODELFLARE_KEY: "Modelflare API Key",
  AIHUBMIX_KEY: "AIHubmix API Key",
  ANSPIRE_LLM_ENABLED: "启用 Anspire 大模型",
  ANSPIRE_LLM_BASE_URL: "Anspire 大模型网关",
  ANSPIRE_LLM_MODEL: "Anspire 默认模型",
  DEEPSEEK_API_KEY: "DeepSeek API Key",
  DEEPSEEK_API_KEYS: "DeepSeek 多密钥",
  GEMINI_API_KEY: "Gemini API Key",
  GEMINI_API_KEYS: "Gemini 多密钥",
  GEMINI_MODEL: "Gemini 模型",
  GEMINI_MODEL_FALLBACK: "Gemini 备选模型",
  GEMINI_TEMPERATURE: "Gemini 采样温度",
  OPENAI_API_KEY: "OpenAI 兼容 API Key",
  OPENAI_API_KEYS: "OpenAI 兼容多密钥",
  OPENAI_BASE_URL: "OpenAI 兼容接口地址",
  OPENAI_MODEL: "OpenAI 兼容模型",
  OPENAI_VISION_MODEL: "OpenAI 视觉识别模型",
  OPENAI_TEMPERATURE: "OpenAI 采样温度",
  ANTHROPIC_API_KEY: "Anthropic API Key",
  ANTHROPIC_API_KEYS: "Anthropic 多密钥",
  ANTHROPIC_MODEL: "Anthropic 模型",
  ANTHROPIC_TEMPERATURE: "Anthropic 采样温度",
  ANTHROPIC_MAX_TOKENS: "Anthropic 最大输出 Token 数",
  VISION_MODEL: "截图视觉识别模型",
  OLLAMA_API_BASE: "Ollama 服务地址",
  ARK_API_KEY: "火山方舟（Ark）API Key",

  // 数据源
  TUSHARE_TOKEN: "Tushare Token",
  BOCHA_API_KEYS: "博查搜索 API Keys",
  TAVILY_API_KEYS: "Tavily 搜索 API Keys",
  ANSPIRE_API_KEYS: "Anspire 搜索 API Keys",
  SERPAPI_API_KEYS: "SerpAPI Keys",
  BRAVE_API_KEYS: "Brave 搜索 API Keys",
  STOCK_INDEX_REMOTE_UPDATE_ENABLED: "股票索引远程更新",
  SEARXNG_BASE_URLS: "SearXNG 自建实例地址",
  SEARXNG_PUBLIC_INSTANCES_ENABLED: "SearXNG 公共实例自动发现",
  FREE_NEWS_SEARCH_ENABLED: "内置免费财经新闻搜索",
  MINIMAX_API_KEYS: "MiniMax 搜索 API Keys",
  NEWS_STRATEGY_PROFILE: "新闻策略窗口档位",
  NEWS_MAX_AGE_DAYS: "新闻最大时效（天）",
  REALTIME_SOURCE_PRIORITY: "实时行情数据源优先级",
  TICKPLUS_API_KEY: "TickPlus API Key（推荐）",
  TICKPLUS_PRIORITY: "TickPlus 日 K 优先级",
  TICKFLOW_API_KEY: "TickFlow API Key",
  TICKFLOW_PRIORITY: "TickFlow 日 K 优先级",
  TICKFLOW_KLINE_ADJUST: "TickFlow 日 K 复权模式",
  TICKFLOW_BATCH_DAILY_ENABLED: "TickFlow 批量日 K 预取",
  TICKFLOW_BATCH_SIZE: "TickFlow 批量大小",
  MX_APIKEY: "妙想（MX_API）API Key",
  MX_PRIORITY: "妙想数据源优先级",
  FUTU_OPEND_HOST: "富途 OpenD 地址",
  FUTU_OPEND_PORT: "富途 OpenD 端口",
  FUTU_HK_REALTIME_SOURCE_PRIORITY: "富途港股实时数据源优先级",
  ENABLE_REALTIME_QUOTE: "启用实时行情",
  ENABLE_REALTIME_TECHNICAL_INDICATORS: "盘中实时技术面计算",
  ENABLE_CHIP_DISTRIBUTION: "启用筹码分布分析",
  CROSS_ASSET_CONTEXT_ENABLED: "跨资产宏观上下文",
  PYTDX_HOST: "Pytdx 主机地址",
  PYTDX_PORT: "Pytdx 端口",
  PYTDX_SERVERS: "Pytdx 服务器列表",
  BIAS_THRESHOLD: "BIAS 乖离率阈值",

  // 通知渠道
  WECHAT_WEBHOOK_URL: "企业微信 Webhook",
  WECOM_AIBOT_ENABLED: "企业微信智能机器人长连接模式",
  WECOM_AIBOT_BOT_ID: "企业微信智能机器人 ID",
  WECOM_AIBOT_SECRET: "企业微信智能机器人密钥",
  WECOM_AIBOT_REPLY_STREAM: "企业微信智能机器人流式回复",
  FEISHU_WEBHOOK_URL: "飞书群机器人 Webhook",
  FEISHU_WEBHOOK_SECRET: "飞书 Webhook 签名密钥",
  FEISHU_WEBHOOK_KEYWORD: "飞书 Webhook 关键词",
  FEISHU_APP_ID: "飞书应用 App ID",
  FEISHU_APP_SECRET: "飞书应用 App Secret",
  FEISHU_STREAM_ENABLED: "飞书应用长连接（Stream）模式",
  FEISHU_CHAT_ID: "飞书目标会话 ID",
  FEISHU_RECEIVE_ID_TYPE: "飞书接收者 ID 类型",
  FEISHU_DOMAIN: "飞书服务区域",
  DINGTALK_APP_KEY: "钉钉应用 App Key",
  DINGTALK_APP_SECRET: "钉钉应用 App Secret",
  DINGTALK_STREAM_ENABLED: "钉钉应用长连接（Stream）模式",
  DINGTALK_WEBHOOK_URL: "钉钉机器人 Webhook",
  DINGTALK_SECRET: "钉钉加签密钥",
  TELEGRAM_BOT_TOKEN: "Telegram 机器人 Token",
  TELEGRAM_CHAT_ID: "Telegram 会话 ID",
  TELEGRAM_MESSAGE_THREAD_ID: "Telegram 话题 ID",
  EMAIL_SENDER: "发件人邮箱",
  EMAIL_PASSWORD: "邮箱授权码",
  EMAIL_RECEIVERS: "收件人邮箱列表",
  DISCORD_WEBHOOK_URL: "Discord Webhook 地址",
  DISCORD_BOT_TOKEN: "Discord 机器人 Token",
  DISCORD_MAIN_CHANNEL_ID: "Discord 主频道 ID",
  DISCORD_INTERACTIONS_PUBLIC_KEY: "Discord 交互公钥",
  SLACK_BOT_TOKEN: "Slack 机器人 Token",
  SLACK_CHANNEL_ID: "Slack 频道 ID",
  SLACK_WEBHOOK_URL: "Slack Webhook 地址",
  PUSHPLUS_TOKEN: "PushPlus 令牌",
  PUSHPLUS_TOPIC: "PushPlus 主题分组",
  PUSHOVER_USER_KEY: "Pushover 用户密钥",
  PUSHOVER_API_TOKEN: "Pushover 应用 Token",
  SERVERCHAN3_SENDKEY: "Server酱3 SendKey",
  ASTRBOT_URL: "AstrBot 接口地址",
  ASTRBOT_TOKEN: "AstrBot Token",
  NTFY_URL: "ntfy 推送地址",
  NTFY_TOKEN: "ntfy Token",
  GOTIFY_URL: "Gotify 服务地址",
  GOTIFY_TOKEN: "Gotify Token",
  CUSTOM_WEBHOOK_URLS: "自定义 Webhook 地址",
  CUSTOM_WEBHOOK_BEARER_TOKEN: "自定义 Webhook Bearer Token",
  CUSTOM_WEBHOOK_BODY_TEMPLATE: "自定义 Webhook 请求体模板",
  WEBHOOK_VERIFY_SSL: "Webhook SSL 证书校验",
  SINGLE_STOCK_NOTIFY: "单股完成即推送",
  REPORT_TYPE: "默认报告类型",
  REPORT_LANGUAGE: "报告与通知语言",
  REPORT_TEMPLATES_DIR: "报告模板目录",
  REPORT_INTEGRITY_ENABLED: "报告完整性检查",
  REPORT_RENDERER_ENABLED: "启用报告渲染器",
  REPORT_INTEGRITY_RETRY: "报告完整性重试次数",
  REPORT_HISTORY_COMPARE_N: "历史对比期数",
  MERGE_EMAIL_NOTIFICATION: "合并邮件通知",
  NOTIFICATION_REPORT_CHANNELS: "报告通知渠道",
  NOTIFICATION_ALERT_CHANNELS: "告警通知渠道",
  NOTIFICATION_SYSTEM_ERROR_CHANNELS: "系统错误通知渠道",
  NOTIFICATION_DEDUP_TTL_SECONDS: "通知去重窗口（秒）",
  NOTIFICATION_COOLDOWN_SECONDS: "通知冷却时间（秒）",
  NOTIFICATION_QUIET_HOURS: "通知静默时段",
  NOTIFICATION_TIMEZONE: "通知时区",
  NOTIFICATION_MIN_SEVERITY: "最低通知级别",
  NOTIFICATION_DAILY_DIGEST_ENABLED: "启用每日汇总通知",
  REPORT_SUMMARY_ONLY: "仅推送分析摘要",
  REPORT_SHOW_LLM_MODEL: "报告中显示分析模型",

  // 系统与调度
  MAX_WORKERS: "最大并发线程数",
  SCHEDULE_ENABLED: "启用定时任务",
  DSA_RUNTIME_SCHEDULER_TIMEOUT_SECONDS: "定时分析硬超时（秒）",
  DSA_TIMEOUT_PARTIAL_NOTIFY: "超时后推送部分结果",
  SCHEDULE_TIME: "每日执行时间",
  SCHEDULE_TIMES: "每日执行时间点列表",
  SCHEDULE_RUN_IMMEDIATELY: "启动定时模式后立即执行",
  TRADING_DAY_CHECK_ENABLED: "启用交易日检查",
  RUN_IMMEDIATELY: "启动后立即运行",
  MARKET_REVIEW_ENABLED: "启用每日大盘复盘",
  DAILY_MARKET_CONTEXT_ENABLED: "大盘上下文约束个股分析",
  MARKET_REVIEW_REGION: "大盘复盘市场",
  MARKET_REVIEW_COLOR_SCHEME: "大盘复盘涨跌颜色",
  ANALYSIS_DELAY: "分析启动延迟（秒）",
  SAVE_CONTEXT_SNAPSHOT: "保存分析上下文快照",
  DEBUG: "调试模式",
  HTTP_PROXY: "HTTP 代理",
  LOG_DIR: "日志目录",
  LOG_LEVEL: "日志级别",
  WEBUI_ENABLED: "默认启动 WebUI",
  WEBUI_AUTO_BUILD: "启动前自动构建前端",
  WEBUI_HOST: "WebUI 监听地址",
  WEBUI_PORT: "Web 服务端口",
  ADMIN_AUTH_ENABLED: "启用后台登录鉴权",
  TRUST_X_FORWARDED_FOR: "信任 X-Forwarded-For",

  // Agent 设置
  AGENT_MODE: "启用 Agent 策略问股",
  AGENT_BACKEND: "问股默认执行方式",
  AGENT_GENERATION_BACKEND: "问股生成方式",
  AGENT_MAX_STEPS: "Agent 最大推理步数",
  AGENT_SKILLS: "默认激活分析策略",
  AGENT_SKILL_DIR: "Agent 策略目录",
  AGENT_ARCH: "Agent 编排架构",
  AGENT_ORCHESTRATOR_MODE: "多 Agent 编排深度",
  AGENT_ORCHESTRATOR_TIMEOUT_S: "Agent 执行超时（秒）",
  AGENT_RISK_OVERRIDE: "风控 Agent 否决权",
  AGENT_DEBATE_ENABLED: "条件触发多空证据辩论",
  AGENT_SKILL_AUTOWEIGHT: "策略自动加权",
  AGENT_SKILL_ROUTING: "策略路由模式",
  AGENT_SKILL_CONCURRENCY: "策略专家最大并发数",
  AGENT_MEMORY_ENABLED: "记忆与置信度校准",
  AGENT_NL_ROUTING: "自然语言意图路由",
  AGENT_DEEP_RESEARCH_BUDGET: "深度调研预算",
  AGENT_DEEP_RESEARCH_TIMEOUT: "深度调研超时（秒）",
  AGENT_EVENT_MONITOR_ENABLED: "启用事件监控",
  AGENT_EVENT_MONITOR_INTERVAL_MINUTES: "事件监控间隔（分钟）",
  AGENT_EVENT_ALERT_RULES_JSON: "事件告警规则（JSON）",
  AGENT_CONTEXT_COMPRESSION_ENABLED: "长会话上下文压缩",
  AGENT_CONTEXT_COMPRESSION_PROFILE: "上下文压缩策略",
  AGENT_CONTEXT_COMPRESSION_TRIGGER_TOKENS: "压缩触发阈值（Token）",
  AGENT_CONTEXT_PROTECTED_TURNS: "原文保护轮次",

  // 回测配置
  BACKTEST_ENABLED: "启用自动回测",
  BACKTEST_EVAL_WINDOW_DAYS: "回测评估窗口（交易日）",
  BACKTEST_MIN_AGE_DAYS: "回测最小历史天数",
  BACKTEST_ENGINE_VERSION: "回测引擎版本",
  BACKTEST_NEUTRAL_BAND_PCT: "回测中性区间阈值（%）",
};

export const FIELD_DESCRIPTION_ZH: Record<string, string> = {
  // 基础设置
  STOCK_LIST: "推荐使用英文逗号分隔股票代码；中文逗号、顿号、分号、空格和换行会在保存后自动规范为英文逗号。",
  SCREENING_ENABLED: "启用内置智能选股模块（基于 AlphaSift 并随系统持续维护）；默认关闭。",

  // AI 模型
  GENERATION_BACKEND: "用于个股分析、大盘复盘和常规文本生成。选择本地 CLI 方式需本机已安装并登录对应工具，仍可能调用云端服务，并非离线模型。",
  GENERATION_FALLBACK_BACKEND: "本地 CLI 生成失败后的处理方式：选择「禁用」会直接报错，选择「默认模型配置」会回退到常规模型继续尝试。",
  OPENCODE_CLI_MODEL: "OpenCode CLI 的可选模型覆盖；留空时使用本机 OpenCode 默认模型。认证和模型可用性由本机 OpenCode 配置决定。",
  GENERATION_BACKEND_TIMEOUT_SECONDS: "单次生成最多等待的秒数，默认 300 秒；主要用于本地 CLI 命令行生成方式。",
  GENERATION_BACKEND_MAX_OUTPUT_BYTES: "单次本地命令行生成可读取的输出大小上限，默认 1048576 字节。",
  GENERATION_BACKEND_MAX_CONCURRENCY: "同时允许运行的模型生成任务数，默认 1；使用默认模型配置时不改变分析任务线程数。",
  LOCAL_CLI_BACKEND_MAX_CONCURRENCY: "同时允许启动的本地命令行生成进程数，默认 1；最终不会超过「模型生成最大并发」。",
  LITELLM_MODEL: "主分析模型，格式为 服务商/模型名（如 gemini/gemini-3.6-flash）。配置渠道后会自动推断。",
  AGENT_LITELLM_MODEL: "问股专用主模型；留空时继承主分析模型，未带服务商前缀时默认按 openai/模型名 解析。",
  LITELLM_FALLBACK_MODELS: "备选降级模型列表（英文逗号分隔），主模型调用失败时按顺序依次尝试。",
  LITELLM_CONFIG: "高级模型路由 YAML 配置文件路径（进阶用法）。仅当 YAML 可正常解析且包含 model_list 时优先于渠道与旧配置，否则自动回退。",
  LLM_CHANNELS: "自定义模型渠道名称列表（英文逗号分隔）；推荐直接通过上方「LLM 模型渠道管理」卡片维护。",
  LLM_TEMPERATURE: "控制模型输出随机性，范围 0.0 到 2.0（0 最稳定，2 最发散），推荐 0.7。",
  LLM_PROMPT_CACHE_TELEMETRY_ENABLED: "记录模型服务商返回的 Prompt Cache 用量与归一化诊断信息；不控制服务商自身的隐式缓存行为。",
  LLM_PROMPT_CACHE_HINTS_ENABLED: "允许向已验证的模型服务商或路由主动发送缓存提示参数（如 prompt_cache_key、cache_control 或 user_id）；未知网关默认不发送。",
  LLM_PROMPT_CACHE_DIAGNOSTICS_LEVEL: "控制 Prompt Cache 能力与缓存提示的决策诊断级别（关闭、基础或调试）；调试级别也不会记录原始 Prompt 或密钥。",
  LLM_USAGE_HMAC_SECRET: "用于 LLM 用量遥测消息 HMAC 签名的部署级密钥；留空时使用本地自动生成的密钥文件，请勿提交到代码仓库。",
  LLM_USAGE_HMAC_KEY_VERSION: "LLM 用量遥测 HMAC 密钥版本标签；轮换密钥时请同步更新，避免跨版本哈希值被误比较。",
  MODELFLARE_KEY: "Modelflare API 密钥。填写后自动启用默认接口与模型；如已显式配置渠道则以渠道配置为准。",
  AIHUBMIX_KEY: "AIHubmix 一站式密钥，填写后自动指向 aihubmix.com/v1 接口。",
  ANSPIRE_LLM_ENABLED: "开启后，在未配置更高优先级 LLM 渠道或 OpenAI 兼容密钥时，会自动使用 Anspire 密钥调用大模型。",
  ANSPIRE_LLM_BASE_URL: "Anspire OpenAI 兼容网关地址，默认 https://open-gateway.anspire.cn/v6，海外可用 https://open-gateway.anspire.ai/v6。",
  ANSPIRE_LLM_MODEL: "仅配置 Anspire 密钥且未指定主模型时自动使用的模型，默认 Doubao-Seed-2.0-lite。",
  DEEPSEEK_API_KEY: "DeepSeek 官方 API 密钥，填写后默认自动推断使用 deepseek-v4-flash 模型。",
  DEEPSEEK_API_KEYS: "用于负载均衡的 DeepSeek API 密钥列表（英文逗号分隔），优先级高于单个 DeepSeek API Key。",
  GEMINI_API_KEY: "用于调用 Google Gemini 服务的 API 密钥。",
  GEMINI_API_KEYS: "用于负载均衡的 Gemini API 密钥列表（英文逗号分隔），优先级高于单个 Gemini API Key。",
  GEMINI_MODEL: "设置 Gemini 分析模型名称。",
  GEMINI_MODEL_FALLBACK: "未配置全局备选模型且主模型为 Gemini 时使用的降级模型名称。",
  GEMINI_TEMPERATURE: "控制 Gemini 模型输出随机性，范围通常为 0.0 到 2.0。",
  OPENAI_API_KEY: "用于调用 OpenAI 兼容服务的 API 密钥。",
  OPENAI_API_KEYS: "用于负载均衡的 OpenAI 兼容 API 密钥列表（英文逗号分隔），优先级高于 AIHubmix Key 与单个 OpenAI API Key。",
  OPENAI_BASE_URL: "OpenAI 兼容接口地址，例如 https://api.deepseek.com/v1。",
  OPENAI_MODEL: "OpenAI 兼容模型名称，例如 gpt-6.1-terra、deepseek-v4-flash。",
  OPENAI_VISION_MODEL: "用于截图识别的视觉模型（部分接口如 DeepSeek 不支持视觉能力）；留空则沿用 OpenAI 兼容模型。",
  OPENAI_TEMPERATURE: "OpenAI 兼容模型的采样温度参数，范围 0.0 到 2.0。",
  ANTHROPIC_API_KEY: "Anthropic Claude 官方 API 密钥（可在 console.anthropic.com 获取）。",
  ANTHROPIC_API_KEYS: "用于负载均衡的 Anthropic API 密钥列表（英文逗号分隔），优先级高于单个 Anthropic API Key。",
  ANTHROPIC_MODEL: "Claude 模型名称（如 claude-sonnet-4-6）。",
  ANTHROPIC_TEMPERATURE: "Anthropic 模型的采样温度参数，范围 0.0 到 1.0。",
  ANTHROPIC_MAX_TOKENS: "Anthropic API 单次响应的最大 token 数（默认 8192）。",
  VISION_MODEL: "用于持仓与自选股截图识别的视觉模型。",
  OLLAMA_API_BASE: "本地或远程 Ollama 服务基础地址（例如 http://localhost:11434）。",
  ARK_API_KEY: "火山方舟（豆包大模型）API 密钥。",

  // 数据源
  TUSHARE_TOKEN: "用于接入 Tushare Pro 数据服务的凭据。",
  BOCHA_API_KEYS: "用于新闻检索的博查搜索密钥，支持英文逗号分隔多个（最高优先级）。",
  TAVILY_API_KEYS: "用于新闻检索的 Tavily 密钥，支持英文逗号分隔多个。",
  ANSPIRE_API_KEYS: "Anspire 开放平台密钥，支持英文逗号分隔多个；默认同时用于大模型网关和新闻检索。",
  SERPAPI_API_KEYS: "用于新闻检索的 SerpAPI 密钥，支持英文逗号分隔多个。",
  BRAVE_API_KEYS: "用于新闻检索的 Brave 搜索密钥，支持英文逗号分隔多个。",
  STOCK_INDEX_REMOTE_UPDATE_ENABLED: "控制是否从 GitHub 远程刷新股票自动补全索引；失败时自动降级到本地缓存或内置索引，不影响主分析流程。",
  SEARXNG_BASE_URLS: "SearXNG 自建实例地址（英文逗号分隔，无配额限制兜底，需在 settings.yml 启用 JSON 输出格式）。",
  SEARXNG_PUBLIC_INSTANCES_ENABLED: "默认关闭；开启后，当未配置 SearXNG 自建实例时，会自动从 searx.space 获取公共实例并轮询使用。",
  FREE_NEWS_SEARCH_ENABLED: "开启内置零密钥免费新闻搜索（Google News RSS 主源 + 东方财富财经搜索自动兜底，无配额限制）；若已配置博查、Tavily 等搜索 API Key，将自动优先使用带密钥渠道。",
  MINIMAX_API_KEYS: "用于新闻检索的 MiniMax 密钥，支持英文逗号分隔多个（最低优先级）。",
  NEWS_STRATEGY_PROFILE: "新闻时间窗口档位：超短线 1 天、短期 3 天、中期 7 天、长期 30 天。",
  NEWS_MAX_AGE_DAYS: "新闻最大时效上限。实际窗口取「策略档位天数」与本项的较小值，例如超短线档位配合 7 天上限仍为 1 天。",
  REALTIME_SOURCE_PRIORITY: "按英文逗号分隔填写实时行情数据源的调用优先级。",
  TICKPLUS_API_KEY: "首选推荐 TickPlus：A 股 / ETF 日 K、实时指标与名称查询密钥；失败自动回退其他数据源。",
  TICKPLUS_PRIORITY: "普通 A 股 / ETF 日 K 优先级，默认 0；实时行情顺序由「实时行情数据源优先级」控制。",
  TICKFLOW_API_KEY: "用于接入 TickFlow 数据服务的 API 密钥。",
  TICKFLOW_PRIORITY: "控制 TickFlow 在普通 A 股日 K 回退链中的尝试顺序；已登记指数使用 腾讯 → AkShare → TickFlow → YFinance 固定链，不读取本配置。",
  TICKFLOW_KLINE_ADJUST: "控制 TickFlow 日 K 线的复权口径，默认「不复权」以保持未复权技术指标基线。",
  TICKFLOW_BATCH_DAILY_ENABLED: "批量分析前是否使用 TickFlow 批量日 K 接口预热缓存；权限不足时会自动回退。",
  TICKFLOW_BATCH_SIZE: "控制 TickFlow 日 K 和实时行情批量请求的单批最大标的数。",
  MX_APIKEY: "妙想补充数据源的 API Key。仅在东方财富公开接口失败或被限流时，用于兜底获取筹码分布与个股资金流；不配置时系统行为不变。",
  MX_PRIORITY: "妙想补充数据源在回退链中的优先级，数字越小越早尝试，默认 6；该数据源不参与日 K 行情获取。",
  FUTU_OPEND_HOST: "富途 OpenD 服务的 IPv4 地址或主机名；留空表示不启用富途数据源。",
  FUTU_OPEND_PORT: "富途 OpenD 服务的 TCP 端口，默认 11111，需与 OpenD 实际监听端口一致。",
  FUTU_HK_REALTIME_SOURCE_PRIORITY: "港股实时行情的数据源尝试顺序，可选 futu、longbridge、akshare、yfinance，用英文逗号分隔；未配置 OpenD 时自动跳过 futu。",
  ENABLE_REALTIME_QUOTE: "控制是否启用实时行情数据获取。",
  ENABLE_REALTIME_TECHNICAL_INDICATORS: "盘中分析时用实时价格计算 MA5/MA10/MA20 与多头排列；关闭则使用昨日收盘价。",
  ENABLE_CHIP_DISTRIBUTION: "控制是否启用筹码分布分析；关闭后可减少外部请求与失败干扰。",
  CROSS_ASSET_CONTEXT_ENABLED: "向个股分析注入跨资产（主要指数 / VIX / 美债 10 年期收益率）摘要以校准风险偏好。默认关闭；数据源异常时自动降级，不影响主分析流程。",
  PYTDX_HOST: "Pytdx 单节点主机地址，留空时按默认节点池选择。",
  PYTDX_PORT: "Pytdx 单节点端口，需与主机地址配套使用。",
  PYTDX_SERVERS: "Pytdx 自定义节点列表，支持 主机:端口 格式并以英文逗号分隔。",
  BIAS_THRESHOLD: "BIAS 乖离率偏离阈值，超过后将增强超买超卖风险提示。",

  // 通知渠道
  WECHAT_WEBHOOK_URL: "企业微信群机器人 Webhook 推送地址。",
  WECOM_AIBOT_ENABLED: "启用企业微信智能机器人 WebSocket 长连接对话模式；独立于企业微信群机器人 Webhook 推送，互不影响。",
  WECOM_AIBOT_BOT_ID: "企业微信管理后台中的智能机器人 ID；开启智能机器人长连接模式时必填。",
  WECOM_AIBOT_SECRET: "企业微信智能机器人长连接专用密钥，不同于群机器人的 Token 或 EncodingAESKey。",
  WECOM_AIBOT_REPLY_STREAM: "启用后以流式消息逐步返回回复，而非一次性发送完整 Markdown；默认关闭。",
  FEISHU_WEBHOOK_URL: "用于群消息推送的飞书自定义机器人 Webhook 地址（与飞书应用 App ID/Secret 模式相互独立）。",
  FEISHU_WEBHOOK_SECRET: "飞书群机器人安全设置中的「签名校验」密钥；开启签名校验后必须填写，否则会推送失败。",
  FEISHU_WEBHOOK_KEYWORD: "飞书群机器人安全设置中的「自定义关键词」；填写后系统会在每条飞书消息前自动附加该关键词。",
  FEISHU_APP_ID: "仅用于飞书应用机器人、长连接机器人或云文档等应用模式，不会直接开启群 Webhook 推送。",
  FEISHU_APP_SECRET: "仅用于飞书应用机器人、长连接机器人或云文档等应用模式，不会直接开启群 Webhook 推送。",
  FEISHU_STREAM_ENABLED: "启用飞书应用机器人长连接（Stream）模式；不是群 Webhook 推送开关，需配套填写应用 App ID 与 App Secret 并重启相关进程。",
  FEISHU_CHAT_ID: "飞书应用机器人推送目标 ID：群聊填 chat_id（oc_xxx），私聊填 open_id（ou_xxx）；需配套填写飞书应用 App ID 与 App Secret。",
  FEISHU_RECEIVE_ID_TYPE: "飞书目标会话 ID 的类型：群聊使用 chat_id，私聊使用 open_id。",
  FEISHU_DOMAIN: "飞书 API 服务区域：国内版选择 feishu（feishu.cn），国际版选择 lark（larksuite.com）。",
  DINGTALK_APP_KEY: "钉钉应用模式 App Key。",
  DINGTALK_APP_SECRET: "钉钉应用模式 App Secret。",
  DINGTALK_STREAM_ENABLED: "启用钉钉应用机器人长连接模式；不是普通群机器人 Webhook 开关，需配套填写应用 App Key 与 App Secret 并重启相关进程。",
  DINGTALK_WEBHOOK_URL: "普通钉钉群机器人 Webhook 地址；若启用了关键词安全模式，推送内容必须包含对应关键词。",
  DINGTALK_SECRET: "钉钉群机器人安全设置中的加签密钥；未启用加签时可留空。",
  TELEGRAM_BOT_TOKEN: "Telegram 机器人 Token（通过 @BotFather 创建获取）。",
  TELEGRAM_CHAT_ID: "Telegram 目标会话 ID（支持个人、群组或频道）。",
  TELEGRAM_MESSAGE_THREAD_ID: "Telegram 群组话题 ID；未启用群组话题时可留空。",
  EMAIL_SENDER: "SMTP 发件人邮箱地址。",
  EMAIL_PASSWORD: "发件人邮箱的 SMTP 授权码（通常不是网页登录密码）。",
  EMAIL_RECEIVERS: "收件人邮箱列表，多个收件人用英文逗号分隔。",
  DISCORD_WEBHOOK_URL: "Discord Webhook 推送地址。",
  DISCORD_BOT_TOKEN: "Discord 机器人 Token（用于机器人 API 推送方式）。",
  DISCORD_MAIN_CHANNEL_ID: "Discord 默认主频道 ID。",
  DISCORD_INTERACTIONS_PUBLIC_KEY: "Discord 交互公钥（用于请求签名校验）。",
  SLACK_BOT_TOKEN: "Slack 机器人 OAuth Token。",
  SLACK_CHANNEL_ID: "Slack 目标频道 ID。",
  SLACK_WEBHOOK_URL: "Slack 入站 Webhook 地址。",
  PUSHPLUS_TOKEN: "PushPlus 推送令牌。",
  PUSHPLUS_TOPIC: "PushPlus 主题分组标识，留空时发送到默认分组。",
  PUSHOVER_USER_KEY: "Pushover 用户密钥（User Key）。",
  PUSHOVER_API_TOKEN: "Pushover 应用 API Token。",
  SERVERCHAN3_SENDKEY: "Server酱3 SendKey 推送密钥。",
  ASTRBOT_URL: "AstrBot 接口地址。",
  ASTRBOT_TOKEN: "AstrBot 鉴权 Token。",
  NTFY_URL: "ntfy 完整主题推送地址，必须包含主题路径，例如 https://ntfy.sh/my-topic。",
  NTFY_TOKEN: "ntfy Bearer Token；公开主题可留空。",
  GOTIFY_URL: "Gotify 服务端基础地址，无需包含 /message，系统发送时会自动拼接。",
  GOTIFY_TOKEN: "Gotify 应用 Token，系统会通过 X-Gotify-Key 请求头发送，不会暴露在 URL 中。",
  CUSTOM_WEBHOOK_URLS: "自定义通知地址，多个地址用英文逗号分隔；Bark 可直接填写 https://api.day.app/你的密钥。",
  CUSTOM_WEBHOOK_BEARER_TOKEN: "自定义 Webhook 的 Bearer Token，发送时自动附加 Authorization 请求头。",
  CUSTOM_WEBHOOK_BODY_TEMPLATE: "全局 JSON 请求体模板，会优先于 Bark、Slack、Discord 等默认格式生效；推荐使用 $content_json / $title_json 以自动完成 JSON 转义。",
  WEBHOOK_VERIFY_SSL: "发送 HTTPS Webhook 时是否校验 SSL 证书，公网环境建议保持开启。",
  SINGLE_STOCK_NOTIFY: "启用后按个股逐条推送通知；关闭则合并为单条汇总消息推送。",
  REPORT_TYPE: "通知报告的展示粒度（简洁、完整或简报）。",
  REPORT_LANGUAGE: "报告与问股对话的默认输出语言（中文、英文或韩文）；仅在问股未显式指定语言时生效。",
  REPORT_TEMPLATES_DIR: "自定义报告模板目录路径。",
  REPORT_INTEGRITY_ENABLED: "启用报告完整性检查，避免推送缺少关键字段或格式异常的内容。",
  REPORT_RENDERER_ENABLED: "启用报告渲染器，将结构化分析结果渲染为最终通知内容。",
  REPORT_INTEGRITY_RETRY: "报告完整性检查失败时的自动重试次数。",
  REPORT_HISTORY_COMPARE_N: "通知中引用历史报告做对比时的回看期数。",
  MERGE_EMAIL_NOTIFICATION: "启用后将多条邮件通知合并为单封邮件发送，减少同一批次的邮件数量。",
  NOTIFICATION_REPORT_CHANNELS: "报告类通知的默认发送渠道，多个渠道用英文逗号分隔。",
  NOTIFICATION_ALERT_CHANNELS: "告警类通知的默认发送渠道，多个渠道用英文逗号分隔。",
  NOTIFICATION_SYSTEM_ERROR_CHANNELS: "系统错误通知的默认发送渠道，多个渠道用英文逗号分隔。",
  NOTIFICATION_DEDUP_TTL_SECONDS: "通知去重时间窗口（秒），窗口内相同内容将抑制重复发送。",
  NOTIFICATION_COOLDOWN_SECONDS: "通知冷却时间（秒），避免短时间内频繁打扰。",
  NOTIFICATION_QUIET_HOURS: "通知静默时段配置，静默期内仅发送关键消息。",
  NOTIFICATION_TIMEZONE: "通知时间计算使用的时区。",
  NOTIFICATION_MIN_SEVERITY: "通知最低级别阈值，低于该级别的消息将被忽略。",
  NOTIFICATION_DAILY_DIGEST_ENABLED: "启用每日汇总通知，按日合并发送摘要。",
  REPORT_SUMMARY_ONLY: "仅推送分析结果摘要，不包含个股详情，适合同时关注多只股票时快速浏览。",
  REPORT_SHOW_LLM_MODEL: "在通知报告底部显示本次分析使用的 LLM 模型名称；关闭后仅隐藏展示，不影响模型配置与存储。",

  // 系统与调度
  MAX_WORKERS: "异步任务队列最大并发线程数。配置保存后，队列空闲时自动生效，繁忙时延后生效。",
  SCHEDULE_ENABLED: "启用每日定时自动分析任务。",
  DSA_RUNTIME_SCHEDULER_TIMEOUT_SECONDS: "定时分析的最长运行时间；超时后终止独立分析进程，最小 60 秒。",
  DSA_TIMEOUT_PARTIAL_NOTIFY: "定时分析达到硬超时被终止后，仍对已保存至历史记录的已完成分析发送部分通知。",
  SCHEDULE_TIME: "每日定时任务执行时间，格式为 HH:MM。",
  SCHEDULE_TIMES: "多个每日定时任务执行时间点，使用英文逗号分隔。",
  SCHEDULE_RUN_IMMEDIATELY: "仅影响定时调度模式启动时是否立即触发一次任务；在设置页保存配置不会触发执行。",
  TRADING_DAY_CHECK_ENABLED: "启用交易日校验，非交易日自动跳过定时分析。",
  RUN_IMMEDIATELY: "程序启动后立即执行一次分析任务。",
  MARKET_REVIEW_ENABLED: "是否启用每日大盘复盘流程。",
  DAILY_MARKET_CONTEXT_ENABLED: "默认开启。开启后会把当日大盘摘要注入个股分析，并在高风险或退潮环境下收敛激进买入建议；关闭后仍可单独运行大盘复盘。",
  MARKET_REVIEW_REGION: "大盘复盘默认覆盖的市场区域（支持 cn/hk/us/jp/kr/tw/both），可用英文逗号分隔多个区域，如 cn,us,jp。",
  MARKET_REVIEW_COLOR_SCHEME: "控制大盘复盘指数涨跌幅图标颜色：绿涨红跌或红涨绿跌。",
  ANALYSIS_DELAY: "启动分析任务前的延迟秒数，可用于等待依赖服务就绪。",
  SAVE_CONTEXT_SNAPSHOT: "控制是否持久化整份分析历史上下文快照；关闭后不会保存输入概览与市场阶段摘要，但不影响当次分析的上下文构建或 Prompt 摘要。",
  DEBUG: "启用调试模式，输出更详细的诊断日志。",
  HTTP_PROXY: "网络代理地址，不需要代理时可留空。",
  LOG_DIR: "应用日志输出目录；需对当前运行用户或容器可写，修改后通常需重启进程生效。",
  LOG_LEVEL: "设置后端日志输出级别。",
  WEBUI_ENABLED: "启动期兼容开关，控制后续默认入口是否进入 WebUI/API 服务模式；保存后不会立即启停当前服务。",
  WEBUI_AUTO_BUILD: "后端启动 WebUI 前是否自动检查并构建前端静态产物；关闭前请确认产物已预构建，保存后需重启生效。",
  WEBUI_HOST: "WebUI 服务监听地址（默认通常为 0.0.0.0）。",
  WEBUI_PORT: "Web 页面服务监听端口。",
  ADMIN_AUTH_ENABLED: "启用 Web 管理端账号密码登录校验。",
  TRUST_X_FORWARDED_FOR: "启用后信任反向代理透传的 X-Forwarded-For 客户端源 IP。",

  // Agent 设置
  AGENT_MODE: "是否启用 ReAct Agent 策略问股。",
  AGENT_BACKEND: "选择问股对话的默认模型执行方式；推荐保持「自动（推荐）」，沿用当前默认模型配置。",
  AGENT_GENERATION_BACKEND: "用于问股助手生成回复并调用行情、新闻和历史数据工具；通常保持「自动」即可。",
  AGENT_MAX_STEPS: "默认模型配置下 Agent 的最大推理步数。",
  AGENT_SKILLS: "英文逗号分隔的交易策略列表；留空时使用默认主策略（内置默认 bull_trend），填写 all 可启用全部策略。",
  AGENT_SKILL_DIR: "存放 Agent 策略定义文件的目录路径，支持 YAML 与 SKILL.md 策略包。",
  AGENT_ARCH: "选择 Agent 执行架构：单 Agent 为经典模式，多 Agent 为多角色协作编排（实验性）。",
  AGENT_ORCHESTRATOR_MODE: "多 Agent 编排深度：快速（技术→决策）、标准（技术→情报→决策）、完整（含风控）、专家（含策略专家评估）。",
  AGENT_ORCHESTRATOR_TIMEOUT_S: "Agent 执行总超时预算（秒）：单 Agent 用作整体推理循环预算，多 Agent 用作协作编排预算；0 表示不限制。",
  AGENT_RISK_OVERRIDE: "允许风控 Agent 在发现关键风险时否决买入信号。",
  AGENT_DEBATE_ENABLED: "当多 Agent 出现方向分歧或买入置信度达到 0.75 时，启用多空证据对照与风控必审。",
  AGENT_SKILL_AUTOWEIGHT: "基于样本充足的真实策略历史结果保守调整策略权重。",
  AGENT_SKILL_ROUTING: "策略选择方式：自动按市场状态切换，手动则使用已配置的激活策略列表。",
  AGENT_SKILL_CONCURRENCY: "在专家编排模式下，允许同时并行运行的策略专家 Agent 最大数量。",
  AGENT_MEMORY_ENABLED: "启用记忆与校准系统，追踪历史分析准确率并自动调节置信度。",
  AGENT_NL_ROUTING: "启用自然语言意图路由，让 Agent 自动识别问题意图并选择执行路径。",
  AGENT_DEEP_RESEARCH_BUDGET: "深度调研阶段的资源预算上限。",
  AGENT_DEEP_RESEARCH_TIMEOUT: "深度调研超时秒数，超过后自动结束深度调研。",
  AGENT_EVENT_MONITOR_ENABLED: "启用 Agent 事件监控与告警能力。",
  AGENT_EVENT_MONITOR_INTERVAL_MINUTES: "事件监控轮询间隔（分钟）。",
  AGENT_EVENT_ALERT_RULES_JSON: "事件告警规则 JSON 配置，用于定义触发条件与阈值。",
  AGENT_CONTEXT_COMPRESSION_ENABLED: "开启后，问股会在长会话中压缩历史上下文以减少重复 token 消耗；默认关闭。",
  AGENT_CONTEXT_COMPRESSION_PROFILE: "选择问股长会话上下文压缩策略：成本优先更省 token，均衡推荐兼顾保真与成本，长上下文原文优先会保留更多原文。",
  AGENT_CONTEXT_COMPRESSION_TRIGGER_TOKENS: "估算历史 token 超过该值时触发摘要压缩；留空则跟随当前压缩策略的默认值。",
  AGENT_CONTEXT_PROTECTED_TURNS: "压缩时保留最近 N 个用户轮次及其回复的原文；留空则跟随当前压缩策略的默认值。",

  // 回测配置
  BACKTEST_ENABLED: "是否启用自动回测功能。",
  BACKTEST_EVAL_WINDOW_DAYS: "回测评估窗口长度，单位为交易日。",
  BACKTEST_MIN_AGE_DAYS: "仅回测早于该天数的历史分析记录。",
  BACKTEST_ENGINE_VERSION: "回测引擎版本标识，用于区分不同版本的回测结果。",
  BACKTEST_NEUTRAL_BAND_PCT: "中性区间阈值百分比，例如 2 表示 -2% 至 +2%。",
};

const NOTIFICATION_CHANNEL_OPTION_LABELS: Record<string, string> = {
  wechat: "企业微信",
  dingtalk: "钉钉",
  feishu: "飞书",
  telegram: "Telegram",
  email: "邮件",
  pushover: "Pushover",
  ntfy: "ntfy",
  gotify: "Gotify",
  pushplus: "PushPlus",
  serverchan3: "Server酱3",
  custom: "自定义 Webhook",
  discord: "Discord",
  slack: "Slack",
  astrbot: "AstrBot",
};

export const FIELD_OPTION_LABEL_ZH: Record<string, Record<string, string>> = {
  NEWS_STRATEGY_PROFILE: {
    ultra_short: "超短线（1天）",
    short: "短期（3天）",
    medium: "中期（7天）",
    long: "长期（30天）",
  },
  TICKFLOW_KLINE_ADJUST: {
    none: "不复权",
    forward: "前复权",
    backward: "后复权",
    forward_additive: "前复权（等差）",
    backward_additive: "后复权（等差）",
  },
  FEISHU_RECEIVE_ID_TYPE: {
    chat_id: "群聊（chat_id）",
    open_id: "私聊（open_id）",
  },
  FEISHU_DOMAIN: {
    feishu: "飞书国内版",
    lark: "飞书国际版（Lark）",
  },
  REPORT_TYPE: {
    simple: "简洁",
    full: "完整",
    brief: "简报",
  },
  REPORT_LANGUAGE: {
    zh: "中文",
    en: "英文",
    ko: "韩文",
    chinese: "中文",
    english: "英文",
    korean: "韩文",
  },
  NOTIFICATION_REPORT_CHANNELS: NOTIFICATION_CHANNEL_OPTION_LABELS,
  NOTIFICATION_ALERT_CHANNELS: NOTIFICATION_CHANNEL_OPTION_LABELS,
  NOTIFICATION_SYSTEM_ERROR_CHANNELS: NOTIFICATION_CHANNEL_OPTION_LABELS,
  NOTIFICATION_MIN_SEVERITY: {
    "": "未设置",
    "not set": "未设置",
    info: "信息",
    warning: "警告",
    error: "错误",
    critical: "严重",
  },
  MARKET_REVIEW_REGION: {
    cn: "A 股",
    hk: "港股",
    us: "美股",
    jp: "日股",
    kr: "韩股",
    tw: "台股",
    both: "全部市场",
  },
  MARKET_REVIEW_COLOR_SCHEME: {
    green_up: "绿涨红跌",
    red_up: "红涨绿跌",
    "green up / red down": "绿涨红跌",
    "red up / green down": "红涨绿跌",
  },
  GENERATION_BACKEND: {
    litellm: "默认模型配置",
    codex_cli: "Codex CLI（实验）",
    claude_code_cli: "Claude Code CLI（实验）",
    opencode_cli: "OpenCode CLI（实验）",
  },
  GENERATION_FALLBACK_BACKEND: {
    "": "禁用",
    disabled: "禁用",
    litellm: "默认模型配置",
  },
  AGENT_GENERATION_BACKEND: {
    auto: "自动",
    litellm: "默认模型配置",
  },
  AGENT_BACKEND: {
    auto: "自动（推荐）",
    litellm: "默认模型配置",
  },
  LOG_LEVEL: {
    debug: "调试",
    info: "信息",
    warning: "警告",
    error: "错误",
    critical: "严重",
  },
  LLM_PROMPT_CACHE_DIAGNOSTICS_LEVEL: {
    off: "关闭",
    basic: "基础",
    debug: "调试",
  },
  AGENT_ARCH: {
    single: "单 Agent",
    multi: "多 Agent（编排）",
    "single agent": "单 Agent",
    "multi agent (orchestrator)": "多 Agent（编排）",
  },
  AGENT_ORCHESTRATOR_MODE: {
    quick: "快速",
    standard: "标准",
    full: "完整",
    specialist: "专家",
  },
  AGENT_SKILL_ROUTING: {
    auto: "自动（按市场状态）",
    manual: "手动（按激活策略列表）",
    "auto (regime-based)": "自动（按市场状态）",
    "manual (use agent_skills)": "手动（按激活策略列表）",
  },
  AGENT_CONTEXT_COMPRESSION_PROFILE: {
    cost: "成本优先",
    balanced: "均衡推荐",
    long_context_raw_first: "长上下文原文优先",
  },
};

const DYNAMIC_LLM_FIELD_SUFFIX_META: Record<
  string,
  { title: (ch: string) => string; desc: (ch: string) => string }
> = {
  PROTOCOL: {
    title: (ch) => `渠道 ${ch} 接入协议`,
    desc: (ch) => `自定义 LLM 渠道 ${ch} 使用的 API 协议类型。`,
  },
  BASE_URL: {
    title: (ch) => `渠道 ${ch} 接口地址`,
    desc: (ch) => `自定义 LLM 渠道 ${ch} 的接口基础地址（Base URL）。`,
  },
  API_KEY: {
    title: (ch) => `渠道 ${ch} API Key`,
    desc: (ch) => `自定义 LLM 渠道 ${ch} 的访问密钥。`,
  },
  API_KEYS: {
    title: (ch) => `渠道 ${ch} 多密钥`,
    desc: (ch) => `自定义 LLM 渠道 ${ch} 的多密钥列表（英文逗号分隔）。`,
  },
  MODELS: {
    title: (ch) => `渠道 ${ch} 模型列表`,
    desc: (ch) => `自定义 LLM 渠道 ${ch} 支持的模型名称列表（英文逗号分隔）。`,
  },
  ENABLED: {
    title: (ch) => `启用渠道 ${ch}`,
    desc: (ch) => `控制是否启用自定义 LLM 渠道 ${ch}。`,
  },
  TIMEOUT: {
    title: (ch) => `渠道 ${ch} 超时时间（秒）`,
    desc: (ch) => `自定义 LLM 渠道 ${ch} 的单次请求超时时间（秒）。`,
  },
  EXTRA_HEADERS: {
    title: (ch) => `渠道 ${ch} 附加请求头`,
    desc: (ch) => `自定义 LLM 渠道 ${ch} 的额外 HTTP 请求头（JSON 格式）。`,
  },
  TEMPERATURE: {
    title: (ch) => `渠道 ${ch} 采样温度`,
    desc: (ch) => `自定义 LLM 渠道 ${ch} 的模型采样温度参数。`,
  },
  MAX_TOKENS: {
    title: (ch) => `渠道 ${ch} 最大输出 Token 数`,
    desc: (ch) => `自定义 LLM 渠道 ${ch} 的单次响应最大 token 数。`,
  },
};

function parseDynamicLlmChannelField(
  key: string,
): { channel: string; suffix: string } | null {
  const upper = key.toUpperCase();
  if (!upper.startsWith("LLM_")) return null;
  for (const suffix of Object.keys(DYNAMIC_LLM_FIELD_SUFFIX_META)) {
    const tail = `_${suffix}`;
    if (upper.endsWith(tail) && upper.length > 4 + tail.length) {
      return {
        channel: upper.slice(4, upper.length - tail.length),
        suffix,
      };
    }
  }
  return null;
}

export const NOTIFICATION_TEST_CHANNELS: Array<{ value: string; label: string }> = [
  { value: "wechat", label: "企业微信" },
  { value: "feishu", label: "飞书 Webhook" },
  { value: "dingtalk", label: "钉钉 Webhook" },
  { value: "telegram", label: "Telegram" },
  { value: "email", label: "邮件" },
  { value: "pushover", label: "Pushover" },
  { value: "ntfy", label: "ntfy" },
  { value: "gotify", label: "Gotify" },
  { value: "pushplus", label: "PushPlus" },
  { value: "serverchan3", label: "Server酱3" },
  { value: "custom", label: "自定义 Webhook" },
  { value: "discord", label: "Discord" },
  { value: "slack", label: "Slack" },
  { value: "astrbot", label: "AstrBot" },
];

export const LLM_PROTOCOLS: Array<{ value: string; label: string }> = [
  { value: "openai", label: "OpenAI 兼容" },
  { value: "deepseek", label: "DeepSeek" },
  { value: "gemini", label: "Google Gemini" },
  { value: "anthropic", label: "Anthropic Claude" },
  { value: "ollama", label: "Ollama 本地" },
  { value: "vertex", label: "Vertex AI" },
];

export function getCategoryMeta(category: string, fallbackTitle?: string, fallbackDesc?: string) {
  const meta = CATEGORY_META[category];
  if (meta) return meta;
  return {
    title: fallbackTitle || category,
    description: fallbackDesc || "",
    glyph: "⚙",
    iconBg: "#a8c7fa",
    iconFg: "#062e6f",
  };
}

export function getFieldTitle(key: string, schemaTitle?: string | null): string {
  const upper = key.toUpperCase();
  if (FIELD_TITLE_ZH[upper]) return FIELD_TITLE_ZH[upper];
  const dynamicLlm = parseDynamicLlmChannelField(upper);
  if (dynamicLlm) {
    return DYNAMIC_LLM_FIELD_SUFFIX_META[dynamicLlm.suffix].title(dynamicLlm.channel);
  }
  return schemaTitle || key;
}

export function getFieldDescription(key: string, schemaDescription?: string | null): string {
  const upper = key.toUpperCase();
  if (FIELD_DESCRIPTION_ZH[upper]) return FIELD_DESCRIPTION_ZH[upper];
  const dynamicLlm = parseDynamicLlmChannelField(upper);
  if (dynamicLlm) {
    return DYNAMIC_LLM_FIELD_SUFFIX_META[dynamicLlm.suffix].desc(dynamicLlm.channel);
  }
  const trimmed = (schemaDescription || "").trim();
  if (!trimmed) return "";
  if (trimmed === "Auto-inferred field metadata.") {
    return "自动识别的自定义环境配置项。";
  }
  return trimmed;
}

export function getFieldOptionLabel(
  key: string,
  value: string,
  fallbackLabel?: string | null,
): string {
  const map = FIELD_OPTION_LABEL_ZH[key.toUpperCase()];
  if (map) {
    const byValue = map[value.trim().toLowerCase()];
    if (byValue) return byValue;
    if (fallbackLabel) {
      const byLabel = map[fallbackLabel.trim().toLowerCase()];
      if (byLabel) return byLabel;
    }
  }
  return fallbackLabel || value;
}

export function getProtocolLabel(protocol: string): string {
  const normalized = protocol.trim().toLowerCase();
  return LLM_PROTOCOLS.find((p) => p.value === normalized)?.label || protocol;
}

export function getNotificationChannelLabel(channel: string): string {
  const normalized = channel.trim().toLowerCase();
  return (
    NOTIFICATION_TEST_CHANNELS.find((c) => c.value === normalized)?.label ||
    NOTIFICATION_CHANNEL_OPTION_LABELS[normalized] ||
    channel
  );
}

export function localizeSetupMessage(message?: string | null): string {
  if (!message) return "";
  return message
    .replace(/Backend（experimental\/limited）/g, "后端（实验性/能力受限）")
    .replace(/\blegacy provider\b/gi, "旧版服务商")
    .replace(/\btext-only backend\b/gi, "纯文本生成后端")
    .replace(/\blocal CLI\b/gi, "本地 CLI")
    .replace(/\bAsk-Stock Agent\b/gi, "问股 Agent")
    .replace(/\bmixed Agent route\b/gi, "混合路由")
    .replace(/\bmixed route\b/gi, "混合路由")
    .replace(/\bdeployment\b/gi, "部署节点")
    .replace(/\bHermes-only\b/gi, "仅支持 Hermes 的")
    .replace(/\bPhase 3\b/gi, "当前阶段")
    .replace(/当前 STOCK_LIST 为空/g, "当前自选股列表为空");
}
