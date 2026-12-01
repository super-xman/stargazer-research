import { expect, open, test } from "nsh/test";
import { normalizeCanonicalAdvice, parseSniperPoint } from "./src/utils/multiFrameworkReport";

const MOCK_SNAPSHOT = {
  as_of: "2026-11-26",
  cost_method: "fifo",
  currency: "CNY",
  account_count: 1,
  total_market_value: 612102.12,
  unrealized_pnl: -277735.57,
  fx_stale: false,
  data_quality: "ok",
  limitations: [],
  accounts: [
    {
      account_id: 1,
      account_name: "默认组合",
      market: "cn",
      base_currency: "CNY",
      total_market_value: 612102.12,
      unrealized_pnl: -277735.57,
      fx_stale: false,
      positions: [
        {
          symbol: "300850",
          stock_name: "新强联",
          market: "cn",
          currency: "CNY",
          quantity: 2100,
          avg_cost: 31.867,
          total_cost: 66920.7,
          last_price: 19.5,
          market_value_base: 40950.0,
          unrealized_pnl_base: -25970.7,
          unrealized_pnl_pct: -38.81,
          valuation_currency: "CNY",
          price_source: "realtime_quote",
          price_provider: "tencent",
          price_date: "2026-11-26",
          price_stale: false,
          price_available: true,
        },
        {
          symbol: "HK01810",
          stock_name: "小米集团-W",
          market: "hk",
          currency: "HKD",
          quantity: 17000,
          avg_cost: 34.465,
          total_cost: 585905.0,
          last_price: 26.56,
          market_value_base: 384469.27,
          unrealized_pnl_base: -114415.73,
          unrealized_pnl_pct: -22.94,
          valuation_currency: "CNY",
          price_source: "realtime_quote",
          price_provider: "tencent",
          price_date: "2026-11-26",
          price_stale: false,
          price_available: true,
        },
      ],
    },
  ],
};

const MOCK_SKILLS = {
  skills: [
    {
      id: "wyckoff_chan_dow",
      name: "威科夫·缠论·道氏",
      description: "融合威科夫量价结构、缠论候选结构与道氏趋势理论",
    },
    {
      id: "bull_trend",
      name: "默认多头趋势",
      description: "经典多头排列趋势策略",
    },
  ],
  default_skill_id: "bull_trend",
};

const RECENT_REPORT_ISO = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

const MOCK_HISTORY_LIST = {
  total: 1,
  page: 1,
  limit: 20,
  items: [
    {
      id: 101,
      query_id: "q-101",
      stock_code: "HK01810",
      stock_name: "小米集团-W",
      report_type: "detailed",
      trend_prediction: "震荡偏多",
      analysis_summary: "威科夫吸筹区间下沿企稳，关注放量突破确认。",
      sentiment_score: 76,
      operation_advice: "分批低吸",
      current_price: 26.56,
      change_pct: 1.25,
      skills: ["wyckoff_chan_dow"],
      created_at: RECENT_REPORT_ISO,
    },
  ],
};

const MOCK_REPORT_DETAIL = {
  meta: {
    id: 101,
    query_id: "q-101",
    stock_code: "HK01810",
    stock_name: "小米集团-W",
    report_type: "detailed",
    created_at: RECENT_REPORT_ISO,
    current_price: 26.56,
    change_pct: 1.25,
    model_used: "deepseek-v4.1-flash",
    skills: ["wyckoff_chan_dow"],
  },
  summary: {
    analysis_summary: "威科夫吸筹区间下沿企稳，关注放量突破确认。",
    operation_advice: "分批低吸",
    trend_prediction: "震荡偏多",
    sentiment_score: 76,
    sentiment_label: "乐观",
  },
  strategy: {
    ideal_buy: "25.80 HKD",
    secondary_buy: "24.90 HKD",
    stop_loss: "23.80 HKD",
    take_profit: "30.50 HKD",
  },
  details: {},
};

const MOCK_NEWS = {
  total: 1,
  items: [
    {
      title: "小米汽车月度交付量再创新高",
      snippet: "最新披露交付数据超出市场预期，带动消费电子与汽车板块关注度提升。",
      url: "https://example.com/news/101",
    },
  ],
};

const MOCK_BACKTEST_PERF = {
  scope: "overall",
  eval_window_days: 10,
  total_evaluations: 12,
  completed_count: 10,
  insufficient_count: 2,
  win_count: 7,
  loss_count: 2,
  neutral_count: 1,
  direction_accuracy_pct: 70.0,
  win_rate_pct: 70.0,
  avg_stock_return_pct: 4.25,
  avg_simulated_return_pct: 5.12,
  stop_loss_trigger_rate: 10.0,
  take_profit_trigger_rate: 40.0,
};

const MOCK_BACKTEST_RESULTS = {
  total: 1,
  page: 1,
  limit: 20,
  items: [
    {
      analysis_history_id: 101,
      code: "HK01810",
      stock_name: "小米集团-W",
      analysis_date: "2026-11-10",
      eval_window_days: 10,
      eval_status: "completed",
      operation_advice: "分批低吸",
      start_price: 25.0,
      end_close: 27.5,
      stock_return_pct: 10.0,
      simulated_return_pct: 9.2,
      direction_correct: true,
      outcome: "win",
      hit_take_profit: true,
      hit_stop_loss: false,
    },
  ],
};

const MOCK_ALERT_RULES = {
  total: 1,
  page: 1,
  page_size: 30,
  items: [
    {
      id: 7,
      name: "小米跌破止损提醒",
      target_scope: "single_symbol",
      target: "HK01810",
      alert_type: "price_cross",
      parameters: { direction: "below", price: 24.5 },
      severity: "critical",
      enabled: true,
      source: "db",
    },
  ],
};

const MOCK_STOCK_SEARCH = {
  query: "小米",
  total: 1,
  items: [
    {
      symbol: "HK01810",
      canonical_code: "01810.HK",
      display_code: "01810",
      name: "小米集团-W",
      market: "hk",
      currency: "HKD",
      asset_type: "stock",
    },
  ],
};

const MOCK_SYSTEM_CONFIG = {
  config_version: "v2",
  mask_token: "******",
  llm_yaml_active: true,
  items: [
    {
      key: "STOCK_LIST",
      value: "601166,HK01810",
      raw_value_exists: true,
      is_masked: false,
      schema: {
        key: "STOCK_LIST",
        title: "Stock List",
        description: "自选股列表",
        category: "base",
        data_type: "array",
        ui_control: "textarea",
        is_editable: true,
        display_order: 10,
      },
    },
    {
      key: "LITELLM_MODEL",
      value: "openai/deepseek-v4.1-flash",
      raw_value_exists: true,
      is_masked: false,
      schema: {
        key: "LITELLM_MODEL",
        title: "Primary Model",
        description: "主模型",
        category: "ai_model",
        data_type: "string",
        ui_control: "text",
        is_editable: true,
        display_order: 10,
      },
    },
    {
      key: "ENABLE_REALTIME_QUOTE",
      value: "true",
      raw_value_exists: true,
      is_masked: false,
      schema: {
        key: "ENABLE_REALTIME_QUOTE",
        title: "Enable Realtime Quote",
        description: "启用实时行情",
        category: "data_source",
        data_type: "boolean",
        ui_control: "switch",
        is_editable: true,
        display_order: 10,
      },
    },
    {
      key: "WECHAT_WEBHOOK_URL",
      value: "",
      raw_value_exists: false,
      is_masked: false,
      schema: {
        key: "WECHAT_WEBHOOK_URL",
        title: "WeChat Webhook",
        description: "企业微信 Webhook",
        category: "notification",
        data_type: "string",
        ui_control: "password",
        is_editable: true,
        display_order: 10,
      },
    },
    {
      key: "SCHEDULE_ENABLED",
      value: "false",
      raw_value_exists: true,
      is_masked: false,
      schema: {
        key: "SCHEDULE_ENABLED",
        title: "Schedule Enabled",
        category: "system",
        data_type: "boolean",
        ui_control: "switch",
        is_editable: true,
        display_order: 10,
      },
    },
    {
      key: "LOG_LEVEL",
      value: "INFO",
      raw_value_exists: true,
      is_masked: false,
      schema: {
        key: "LOG_LEVEL",
        title: "Log Level",
        category: "system",
        data_type: "string",
        ui_control: "select",
        is_editable: true,
        options: ["DEBUG", "INFO", "WARNING"],
        display_order: 20,
      },
    },
  ],
};

const NETWORK_STUBS = {
  "GET */api/v1/portfolio/snapshot*": { status: 200, body: MOCK_SNAPSHOT },
  "GET */api/v1/agent/skills*": { status: 200, body: MOCK_SKILLS },
  "GET */api/v1/stocks/search*": { status: 200, body: MOCK_STOCK_SEARCH },
  "GET */api/v1/stocks/*/history*": {
    status: 200,
    body: {
      stock_code: "MOCK",
      period: "daily",
      data: [
        { date: "2026-11-24", open: 20, high: 21, low: 19.5, close: 20.5 },
        { date: "2026-11-25", open: 20.5, high: 22, low: 20, close: 21.2 },
        { date: "2026-11-26", open: 21, high: 22.5, low: 20.8, close: 22.0 },
      ],
    },
  },
  "GET */api/v1/analysis/tasks*": { status: 200, body: { total: 0, pending: 0, processing: 0, tasks: [] } },
  "GET */api/v1/history/101/markdown*": { status: 200, body: { content: "## 威科夫·缠论·道氏研报\n\n收盘确认与失效条件说明。" } },
  "GET */api/v1/history/101/news*": { status: 200, body: MOCK_NEWS },
  "GET */api/v1/history/101": { status: 200, body: MOCK_REPORT_DETAIL },
  "GET */api/v1/history*": { status: 200, body: MOCK_HISTORY_LIST },
  "POST */api/v1/backtest/run*": {
    status: 200,
    body: { processed: 0, saved: 0, completed: 0, insufficient: 0, errors: 0 },
  },
  "GET */api/v1/backtest/performance*": { status: 200, body: MOCK_BACKTEST_PERF },
  "GET */api/v1/backtest/results*": { status: 200, body: MOCK_BACKTEST_RESULTS },
  "GET */api/v1/alerts/rules*": { status: 200, body: MOCK_ALERT_RULES },
  "GET */api/v1/alerts/triggers*": { status: 200, body: { total: 0, page: 1, page_size: 20, items: [] } },
  "GET */api/v1/alerts/notifications*": { status: 200, body: { total: 0, page: 1, page_size: 20, items: [] } },
  "GET */api/v1/agent/chat/sessions/sess-prev-1*": {
    status: 200,
    body: {
      session_id: "sess-prev-1",
      session_generation: "gen-prev-1",
      active_stock_context: {
        stock_code: "HK09988",
        stock_name: "阿里巴巴-W",
        canonical_id: "hk09988",
        asset_type: "stock",
      },
      session_state: { selected_skill_ids: ["wyckoff_chan_dow"] },
      messages: [
        { id: "m1", role: "user", content: "分析阿里巴巴走势", created_at: "2026-11-26T20:00:00" },
        { id: "m2", role: "assistant", content: "阿里巴巴处于弱势整理区间。", created_at: "2026-11-26T20:01:00" },
      ],
    },
  },
  "GET */api/v1/agent/chat/sessions*": {
    status: 200,
    body: {
      sessions: [
        {
          session_id: "sess-prev-1",
          title: "历史对话：阿里巴巴趋势分析",
          message_count: 2,
          last_active: "2026-11-26T20:01:00",
        },
      ],
    },
  },
  "POST */api/v1/agent/chat/stream*": {
    status: 200,
    body: [
      `data: ${JSON.stringify({
        type: "accepted",
        session_id: "sess-test-1",
        session_generation: "gen-1",
        active_stock_context: {
          stock_code: "HK01810",
          stock_name: "小米集团-W",
          canonical_id: "hk01810",
          asset_type: "stock",
        },
        session_state: { selected_skill_ids: ["wyckoff_chan_dow"] },
      })}`,
      `data: ${JSON.stringify({
        type: "tool_start",
        step: 1,
        tool: "get_realtime_quote",
        display_name: "获取实时行情",
      })}`,
      `data: ${JSON.stringify({
        type: "tool_done",
        step: 1,
        tool: "get_realtime_quote",
        display_name: "获取实时行情",
        success: true,
        duration: 0.4,
      })}`,
      `data: ${JSON.stringify({
        type: "done",
        success: true,
        session_id: "sess-test-1",
        content: "### 小米集团-W（HK01810）支撑与阻力\n\n短线支撑 26.30 HKD，压力位 28.06 HKD。",
      })}`,
      "",
    ].join("\n\n"),
  },
  "GET */api/v1/system/config/schema*": {
    status: 200,
    body: {
      categories: [
        { category: "base", title: "Base Settings" },
        { category: "ai_model", title: "AI Model" },
        { category: "data_source", title: "Data Source" },
        { category: "notification", title: "Notification" },
        { category: "system", title: "System" },
      ],
    },
  },
  "GET */api/v1/system/config/setup/status*": {
    status: 200,
    body: {
      is_complete: true,
      ready_for_smoke: true,
      required_missing_keys: [],
      checks: [
        {
          key: "llm_primary",
          title: "LLM 主渠道",
          category: "ai_model",
          required: true,
          status: "configured",
          message: "已配置 LiteLLM YAML",
        },
      ],
    },
  },
  "GET */api/v1/system/scheduler/status*": {
    status: 200,
    body: { enabled: false, running: false, schedule_times: ["18:00"] },
  },
  "GET */api/v1/auth/status*": {
    status: 200,
    body: { auth_enabled: false, logged_in: true, password_set: false, password_changeable: false },
  },
  "GET */api/v1/screening/status*": {
    status: 200,
    body: { enabled: true, available: true, engine: "builtin", strategy_count: 2 },
  },
  "GET */api/v1/screening/strategies*": {
    status: 200,
    body: {
      enabled: true,
      strategy_count: 2,
      strategies: [
        {
          id: "dual_low",
          name: "双低选股",
          description: "低 PE + 低 PB 稳健价值筛选",
          category: "value",
          market_scope: ["cn"],
        },
        {
          id: "momentum_quality",
          name: "趋势质量",
          description: "兼顾趋势确认和基本面质量的中线候选发现",
          category: "framework",
          analysis_skills: ["wyckoff_chan_dow", "growth_quality"],
          market_scope: ["cn"],
        },
      ],
    },
  },
  "GET */api/v1/screening/hotspots?*": {
    status: 200,
    body: { enabled: true, provider: "akshare", hotspots: [], hotspot_count: 0 },
  },
  "GET */api/v1/screening/history?*": {
    status: 200,
    body: { enabled: true, runs: [], run_count: 0 },
  },
  "GET */api/v1/system/config*": { status: 200, body: MOCK_SYSTEM_CONFIG },
  "GET */api/health*": { status: 200, body: { status: "ok" } },
};

test("renders AI chat home, Google Account sidebar, and all modules on Web viewport", async () => {
  const app = await open("./App.tsx", {
    width: 1280,
    height: 800,
    colorScheme: "dark",
    network: NETWORK_STUBS,
  });

  // Default landing is 选股 with 问股 on the LEFT and 智能选股 on the RIGHT; sidebar has 6 clean 2-char modules
  await app.waitFor("id:screening-subtab-bar");
  const chatTabLayout = app.layout("id:screening-subtab-chat");
  const screenTabLayout = app.layout("id:screening-subtab-screening");
  expect(chatTabLayout).not.toBeNull();
  expect(screenTabLayout).not.toBeNull();
  expect(chatTabLayout!.x).toBeLessThan(screenTabLayout!.x);

  // Left-pinned auto-fit sidebar keeps left gap (nav pill -> main) and right gap (main -> right edge) strictly equidistant
  const shellSidebar = app.layout("id:shell-sidebar");
  const navPill = app.layout("id:shell-nav-screening");
  const shellMain = app.layout("id:shell-main-content");
  expect(shellSidebar).not.toBeNull();
  expect(navPill).not.toBeNull();
  expect(shellMain).not.toBeNull();
  expect(shellSidebar!.x).toBe(0);
  const leftGap = shellMain!.x - (navPill!.x + navPill!.width);
  const rightGap = 1280 - (shellMain!.x + shellMain!.width);
  expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(2);
  const landingTexts = app.texts();
  expect(landingTexts).toContain("观星投研");
  expect(landingTexts).toContain("智能选股");
  expect(landingTexts).toContain("问股");
  expect(landingTexts).toContain("选股");
  expect(landingTexts).toContain("自选");
  expect(landingTexts).toContain("持仓");
  expect(landingTexts).toContain("报告");
  expect(landingTexts).not.toContain("回测");
  expect(landingTexts).toContain("监控");
  expect(landingTexts).toContain("设置");
  expect(landingTexts).not.toContain("告警");
  expect(landingTexts).not.toContain("首页");
  expect(landingTexts).not.toContain("AI 问股");

  // Default left sub-tab is 问股 -> verify past conversations, SSE streaming, and + 新对话
  await app.waitFor("今天想了解哪只股票或持仓？");
  const homeTexts = app.texts();
  expect(homeTexts).toContain("过往对话");
  expect(homeTexts).toContain("历史对话：阿里巴巴趋势分析");
  expect(homeTexts).not.toContain("重点持仓");
  expect(homeTexts).not.toContain("最近分析报告");
  expect(homeTexts.join(" ")).not.toContain("NSH 跨端");
  expect(homeTexts.join(" ")).not.toContain("统一代码");

  // Re-open past conversation from 过往对话 list, then start + 新对话 and verify past list remains visible
  await app.press("历史对话：阿里巴巴趋势分析");
  await app.waitFor("阿里巴巴-W (HK09988)");
  await app.press("+ 新对话");
  await app.waitFor("今天想了解哪只股票或持仓？");
  expect(app.texts()).toContain("历史对话：阿里巴巴趋势分析");

  // 问股 sub-tab SSE streaming + reset back to empty prompt state via + 新对话
  await app.press("分析小米集团 HK01810 的关键支撑与阻力位");
  await app.waitFor("小米集团-W (HK01810)");
  await app.press("+ 新对话");
  await app.waitFor("今天想了解哪只股票或持仓？");

  // Portfolio + Collapsed Entry Card + 4 Aligned Currency-Free KPI Tiles + Dual Charts
  await app.press("持仓 >> nth=0");
  await app.waitFor("资产分布");
  expect(app.texts()).toContain("+ 添加 / 更新持仓");
  expect(app.texts()).not.toContain("刷新汇率");
  expect(app.texts()).toContain("总资产");
  expect(app.texts()).toContain("总市值");
  expect(app.texts()).toContain("当日盈亏");
  expect(app.texts()).toContain("持仓盈亏");
  expect(app.texts()).not.toContain("当日参考盈亏");
  expect(app.texts()).not.toContain("未实现盈亏");
  expect(app.texts()).not.toContain("添加或更新持仓");
  expect(app.texts()).not.toContain("AI 分析策略：");

  // Verify all 4 KPI tiles and their primary figures are strictly aligned at the exact same Y & height
  const tile1 = app.layout("id:kpi-tile-total-assets");
  const tile2 = app.layout("id:kpi-tile-market-value");
  const tile3 = app.layout("id:kpi-tile-today-pnl");
  const tile4 = app.layout("id:kpi-tile-holding-pnl");
  expect(tile1).not.toBeNull();
  expect(tile1!.y).toBe(tile2!.y);
  expect(tile1!.y).toBe(tile3!.y);
  expect(tile1!.y).toBe(tile4!.y);
  expect(tile1!.height).toBe(tile2!.height);
  expect(tile1!.height).toBe(tile3!.height);
  expect(tile1!.height).toBe(tile4!.height);

  const val1 = app.layout("id:kpi-val-total-assets");
  const val2 = app.layout("id:kpi-val-market-value");
  const val3 = app.layout("id:kpi-val-today-pnl");
  const val4 = app.layout("id:kpi-val-holding-pnl");
  expect(val1).not.toBeNull();
  expect(val1!.y).toBe(val2!.y);
  expect(val1!.y).toBe(val3!.y);
  expect(val1!.y).toBe(val4!.y);

  expect(app.texts()).toContain("资产分布");
  expect(app.texts()).toContain("市场与板块分布");
  expect(app.texts()).toContain("盈亏折线图");
  expect(app.texts()).toContain("调整本金");
  expect(app.texts()).toContain("盈亏走势");
  expect(app.texts()).toContain("本金基线");
  expect(app.texts()).not.toContain("基线 80万");
  expect(app.texts()).not.toContain("本金基线 800,000.00");
  expect(app.texts()).not.toContain("本金基线 CNY 800,000.00");
  expect(app.texts()).not.toContain("改现金");
  expect(app.texts()).not.toContain("设现金");
  expect(app.texts()).not.toContain("实时 · tencent");
  expect(app.texts()).not.toContain("同步至定时复盘");
  expect(app.texts()).toContain("A股 · 创业板");
  expect(app.texts()).not.toContain("A股 · 创业板 · 1只");
  expect(app.texts()).not.toContain("币种暴露");
  expect(app.texts()).not.toContain("市场暴露");
  expect(app.texts()).not.toContain("资产分布与暴露");
  await app.press("id:toggle-portfolio-entry-btn");
  await app.waitFor("id:portfolio-entry-dialog");
  expect(app.texts()).toContain("添加或更新持仓");
  expect(app.texts()).toContain("点击上传持仓截图，或直接拖拽 / 按 Ctrl·⌘+V 粘贴");
  expect(app.texts()).not.toContain("读取剪贴板");
  expect(app.texts()).not.toContain("识别截图");
  expect(app.texts()).not.toContain("确认填入持仓");
  expect(app.texts()).not.toContain("选择持仓截图（JPG / PNG / WebP）");
  expect(app.texts().filter((t) => t === "保存持仓").length).toBe(1);
  expect(app.texts()).toContain("¥ CNY");
  expect(app.texts()).toContain("股票代码或名称");
  await app.press("id:close-portfolio-entry-btn");
  await app.waitFor("id:portfolio-entry-dialog", { state: "gone" });

  // Redesigned Clean Reports (Full-width List -> Full-width Reading View -> Back)
  await app.press("报告 >> nth=0");
  await app.waitFor("小米集团-W");
  await app.press("小米集团-W >> nth=0");
  await app.waitFor("关键价位与风控");
  expect(app.texts()).toContain("25.80 HKD");
  expect(app.texts()).toContain("23.80 HKD");
  await app.press("关联资讯 (1)");
  await app.waitFor("小米汽车月度交付量再创新高");
  await app.press("← 返回列表");
  await app.waitFor("共 1 份");

  // Backtest (sub-tab inside 报告)
  await app.press("id:reports-subtab-backtest");
  await app.waitFor("70.00%");
  expect(app.texts()).toContain("70.00%");
  expect(app.texts()).toContain("+0.87%");
  expect(app.texts()).toContain("模拟 +5.12% · 标的 +4.25%");
  expect(app.texts()).not.toContain("运行回测");
  expect(app.texts()).not.toContain("默认窗口");

  // Monitor (renamed from Alerts)
  await app.press("监控 >> nth=0");
  await app.waitFor("小米跌破止损提醒");
  await app.press("+ 新建规则");
  await app.waitFor("创建监控规则");

  // Settings
  await app.press("设置 >> nth=0");
  await app.waitFor("自选股列表");
  expect(app.texts()).toContain("初始化配置向导");
  expect(app.texts()).toContain("自选股列表");
  await app.press("AI 模型 >> nth=0");
  await app.waitFor("LLM 模型渠道管理");
  await app.press("通知渠道 >> nth=0");
  await app.waitFor("通知渠道实时测试");
  await app.press("系统与调度 >> nth=0");
  await app.waitFor("定时任务调度");
  expect(app.texts()).toContain("后端服务连接");
  expect(app.texts()).toContain("配置备份与恢复（.env）");
});

test("adapts to mobile scrollable bottom bar viewport with 2-char tabs", async () => {
  const app = await open("./App.tsx", {
    width: 390,
    height: 844,
    colorScheme: "dark",
    network: NETWORK_STUBS,
  });

  await app.waitFor("id:screening-subtab-bar");
  expect(app.texts()).toContain("智能选股");
  expect(app.texts()).toContain("问股");
  expect(app.texts()).toContain("选股");
  expect(app.texts()).toContain("自选");
  expect(app.texts()).toContain("持仓");
  expect(app.texts()).toContain("报告");
  expect(app.texts()).not.toContain("回测");
  expect(app.texts()).toContain("监控");
  expect(app.texts()).toContain("设置");
});

test("renders stacked column asset distribution with A-share board breakdown and no currency exposure", async () => {
  const multiBoardSnapshot = {
    ...MOCK_SNAPSHOT,
    total_market_value: 200000,
    accounts: [
      {
        account_id: 1,
        account_name: "默认组合",
        market: "cn",
        base_currency: "CNY",
        total_market_value: 200000,
        unrealized_pnl: 12000,
        fx_stale: false,
        positions: [
          {
            symbol: "HK00700",
            stock_name: "腾讯控股",
            market: "hk",
            currency: "HKD",
            quantity: 200,
            avg_cost: 350,
            total_cost: 70000,
            last_price: 400,
            market_value_base: 80000,
            unrealized_pnl_base: 5000,
            unrealized_pnl_pct: 7.14,
            valuation_currency: "CNY",
            price_source: "realtime_quote",
            price_provider: "tencent",
            price_date: "2026-11-26",
            price_stale: false,
            price_available: true,
          },
          {
            symbol: "300750",
            stock_name: "宁德时代",
            market: "cn",
            currency: "CNY",
            quantity: 200,
            avg_cost: 220,
            total_cost: 44000,
            last_price: 250,
            market_value_base: 50000,
            unrealized_pnl_base: 6000,
            unrealized_pnl_pct: 13.64,
            valuation_currency: "CNY",
            price_source: "realtime_quote",
            price_provider: "tencent",
            price_date: "2026-11-26",
            price_stale: false,
            price_available: true,
          },
          {
            symbol: "688981",
            stock_name: "中芯国际",
            market: "cn",
            currency: "CNY",
            quantity: 400,
            avg_cost: 90,
            total_cost: 36000,
            last_price: 100,
            market_value_base: 40000,
            unrealized_pnl_base: 4000,
            unrealized_pnl_pct: 11.11,
            valuation_currency: "CNY",
            price_source: "realtime_quote",
            price_provider: "tencent",
            price_date: "2026-11-26",
            price_stale: false,
            price_available: true,
          },
          {
            symbol: "600519",
            stock_name: "贵州茅台",
            market: "cn",
            currency: "CNY",
            quantity: 10,
            avg_cost: 2100,
            total_cost: 21000,
            last_price: 2000,
            market_value_base: 20000,
            unrealized_pnl_base: -1000,
            unrealized_pnl_pct: -4.76,
            valuation_currency: "CNY",
            price_source: "realtime_quote",
            price_provider: "tencent",
            price_date: "2026-11-26",
            price_stale: false,
            price_available: true,
          },
          {
            symbol: "900901",
            stock_name: "云赛B股",
            market: "cn",
            currency: "USD",
            quantity: 2000,
            avg_cost: 5,
            total_cost: 10000,
            last_price: 5,
            market_value_base: 10000,
            unrealized_pnl_base: -2000,
            unrealized_pnl_pct: -16.67,
            valuation_currency: "CNY",
            price_source: "realtime_quote",
            price_provider: "tencent",
            price_date: "2026-11-26",
            price_stale: false,
            price_available: true,
          },
        ],
      },
    ],
  };

  const app = await open("./App.tsx", {
    width: 1280,
    height: 800,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/portfolio/snapshot*": { status: 200, body: multiBoardSnapshot },
    },
  });

  await app.waitFor("id:screening-subtab-bar");
  await app.press("持仓 >> nth=0");
  await app.waitFor("资产分布");

  const texts = app.texts();
  expect(texts).toContain("资产分布");
  expect(texts).toContain("按市场与板块汇总市值占比 · 以本金为基线追踪盈亏走势");
  expect(texts).toContain("市场与板块分布");
  expect(texts).toContain("盈亏折线图");
  expect(texts).toContain("调整本金");
  expect(texts).toContain("本金基线");
  expect(texts).not.toContain("基线 80万");
  expect(texts).not.toContain("本金基线 800,000.00");
  expect(texts).not.toContain("本金基线 CNY 800,000.00");
  expect(texts).toContain("较本金 -60万 (-75.00%)");
  // Donut + proportional market bars (60% / 40%), no money amounts, and minimalist legend without counts or segment percentages
  expect(texts).toContain("A股");
  expect(texts).toContain("港股");
  expect(texts).toContain("60.00%");
  expect(texts).toContain("40.00%");
  expect(texts).toContain("A股 · 创业板");
  expect(texts).toContain("A股 · 科创板");
  expect(texts).toContain("A股 · 沪深主板");
  expect(texts).toContain("A股 · 其他");
  expect(texts).not.toContain("A股 · 4只");
  expect(texts).not.toContain("A股 · 创业板 · 1只");
  expect(texts).not.toContain("CNY 120,000.00");
  expect(texts).not.toContain("20.00%");
  expect(texts).not.toContain("5.00%");
  expect(texts).not.toContain("币种暴露");
  expect(texts).not.toContain("市场暴露");
});

test("verifies Web dropdown menus, zero-layout-shift stock search overlay, and embedded report list filters", async () => {
  const nowMs = Date.parse("2026-11-27T01:40:00+08:00");
  const isoAgoHours = (hours: number) => new Date(nowMs - hours * 3600 * 1000).toISOString();

  const multiReportHistory = {
    total: 4,
    page: 1,
    limit: 100,
    items: [
      {
        id: 201,
        query_id: "q-201",
        stock_code: "HK01810",
        stock_name: "小米集团-W",
        report_type: "full",
        trend_prediction: "震荡偏多",
        analysis_summary: "吸筹区间下沿企稳。",
        sentiment_score: 76,
        operation_advice: "分批低吸",
        current_price: 26.56,
        change_pct: 1.25,
        skills: ["wyckoff_chan_dow"],
        created_at: isoAgoHours(6), // within 1d
      },
      {
        id: 202,
        query_id: "q-202",
        stock_code: "600519",
        stock_name: "贵州茅台",
        report_type: "full",
        trend_prediction: "稳健上行",
        analysis_summary: "ROE 与自由现金流保持稳健。",
        sentiment_score: 82,
        operation_advice: "持有",
        current_price: 1560.0,
        change_pct: 0.8,
        skills: ["growth_quality"],
        created_at: isoAgoHours(48), // 2d ago -> within 3d, outside 1d
      },
      {
        id: 203,
        query_id: "q-203",
        stock_code: "300750",
        stock_name: "宁德时代",
        report_type: "full",
        trend_prediction: "看多",
        analysis_summary: "排产预期上修催化估值修复。",
        sentiment_score: 79,
        operation_advice: "买入",
        current_price: 252.0,
        change_pct: 2.1,
        skills: ["event_driven"],
        created_at: isoAgoHours(120), // 5d ago -> within 7d, outside 3d
      },
      {
        id: 204,
        query_id: "q-204",
        stock_code: "HK00700",
        stock_name: "腾讯控股",
        report_type: "full",
        trend_prediction: "震荡",
        analysis_summary: "板块情绪降温等待企稳。",
        sentiment_score: 58,
        operation_advice: "观望",
        current_price: 402.0,
        change_pct: -0.4,
        skills: ["hot_theme"],
        created_at: isoAgoHours(260), // ~10.8d ago -> outside 7d
      },
    ],
  };

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 860,
    colorScheme: "dark",
    clock: { time: nowMs },
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/history*": { status: 200, body: multiReportHistory },
    },
  });

  await app.waitFor("观星投研");

  // Navigate to Reports on Web platform
  await app.press("报告 >> nth=0");
  await app.waitFor("报告列表");

  // 1. Analysis module is expanded by default; Report List defaults to 最近一周 (3 of 4 items, paginator hidden <=10)
  expect(app.shows("开始分析")).toBe(true);
  expect(app.texts()).toContain("策略：威科夫·缠论·道氏");
  expect(app.texts()).toContain("筛选 3 / 4 份");
  expect(app.texts()).toContain("宁德时代");
  expect(app.texts()).not.toContain("腾讯控股");
  expect(app.count("id:reports-pagination")).toBe(0);

  // 2. Verify zero layout shift when StockSearchInput opens candidate overlay
  const beforeTriggerLayout = app.layout("id:analysis-framework-trigger");
  const beforeListCardLayout = app.layout("id:reports-list-card");
  expect(beforeTriggerLayout).not.toBeNull();
  expect(beforeListCardLayout).not.toBeNull();

  await app.type("text:输入股票代码或名称开始分析（如 601166、小米、AAPL）", "小米");
  await app.waitFor("匹配结果（点击选择）");

  const duringTriggerLayout = app.layout("id:analysis-framework-trigger");
  const duringListCardLayout = app.layout("id:reports-list-card");
  expect(duringTriggerLayout).toEqual(beforeTriggerLayout);
  expect(duringListCardLayout).toEqual(beforeListCardLayout);

  // Pick suggestion & clear input
  await app.press("收起");
  await app.waitFor("匹配结果（点击选择）", { state: "gone" });
  await app.press("label:清空输入");

  // 3. Verify Analysis Strategy dropdown opens and selects on Web platform
  await app.press("id:analysis-framework-trigger");
  await app.waitFor("id:analysis-framework-trigger-item-growth_quality");
  await app.press("id:analysis-framework-trigger-item-growth_quality");
  await app.waitFor("策略：成长质量");
  expect(app.texts()).toContain("策略：成长质量");

  // 4. Verify embedded Report List Framework Filter dropdown on Web
  await app.press("id:report-framework-filter");
  await app.waitFor("id:report-framework-filter-item-growth_quality");
  await app.press("id:report-framework-filter-item-growth_quality");
  await app.waitFor("筛选 1 / 4 份");
  expect(app.texts()).toContain("贵州茅台");
  expect(app.texts()).not.toContain("宁德时代");
  expect(app.texts()).not.toContain("腾讯控股");

  await app.press("重置筛选");
  await app.waitFor("筛选 3 / 4 份");

  // 5. Verify embedded Time Range Filters: 最近一天 / 最近三天 / 最近一周 / 全部
  await app.press("最近一天");
  await app.waitFor("筛选 1 / 4 份");
  expect(app.texts()).toContain("小米集团-W");
  expect(app.texts()).not.toContain("贵州茅台");

  await app.press("最近三天");
  await app.waitFor("筛选 2 / 4 份");
  expect(app.texts()).toContain("小米集团-W");
  expect(app.texts()).toContain("贵州茅台");
  expect(app.texts()).not.toContain("宁德时代");

  await app.press("最近一周");
  await app.waitFor("筛选 3 / 4 份");
  expect(app.texts()).toContain("宁德时代");
  expect(app.texts()).not.toContain("腾讯控股");

  await app.press("全部");
  await app.waitFor("共 4 份");
  expect(app.texts()).toContain("腾讯控股");

  // 6. Verify embedded Stock Filter + Reset (resets back to default 最近一周)
  await app.type("text:筛选股票代码或名称...", "宁德");
  await app.waitFor("筛选 1 / 4 份");
  expect(app.texts()).toContain("宁德时代");
  expect(app.texts()).not.toContain("贵州茅台");

  await app.press("重置筛选 >> nth=0");
  await app.waitFor("筛选 3 / 4 份");

  // 7. Verify CurrencyAmountInput dropdown in Portfolio also opens on Web platform
  await app.press("持仓 >> nth=0");
  await app.waitFor("id:toggle-portfolio-entry-btn");
  await app.press("id:toggle-portfolio-entry-btn");
  await app.waitFor("¥ CNY");
  await app.press("label:选择计价货币");
  await app.waitFor("HKD · 港元 (HK$)");
  await app.press("HKD · 港元 (HK$)");
  await app.waitFor("HK$ HKD");
});

test("renders available cash in KPI tiles, asset distribution chart, and PnL baseline", async () => {
  let currentCash = 50000;
  const makeSnapshotWithCash = () => ({
    ...MOCK_SNAPSHOT,
    total_cash: currentCash,
    total_market_value: 150000,
    total_equity: 150000 + currentCash,
    unrealized_pnl: -20000,
    accounts: [
      {
        account_id: 1,
        account_name: "默认组合",
        market: "cn",
        base_currency: "CNY",
        total_cash: currentCash,
        total_market_value: 150000,
        total_equity: 150000 + currentCash,
        unrealized_pnl: -20000,
        fx_stale: false,
        positions: [
          {
            symbol: "HK01810",
            stock_name: "小米集团-W",
            market: "hk",
            currency: "HKD",
            quantity: 5000,
            avg_cost: 28,
            total_cost: 140000,
            last_price: 24,
            market_value_base: 100000,
            unrealized_pnl_base: -15000,
            unrealized_pnl_pct: -13.04,
            valuation_currency: "CNY",
            price_source: "realtime_quote",
            price_provider: "tencent",
            price_date: "2026-11-26",
            price_stale: false,
            price_available: true,
          },
          {
            symbol: "300850",
            stock_name: "新强联",
            market: "cn",
            currency: "CNY",
            quantity: 2500,
            avg_cost: 22,
            total_cost: 55000,
            last_price: 20,
            market_value_base: 50000,
            unrealized_pnl_base: -5000,
            unrealized_pnl_pct: -9.09,
            valuation_currency: "CNY",
            price_source: "realtime_quote",
            price_provider: "tencent",
            price_date: "2026-11-26",
            price_stale: false,
            price_available: true,
          },
        ],
      },
    ],
  });

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 860,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/portfolio/snapshot*": () => ({
        status: 200,
        body: makeSnapshotWithCash(),
      }),
      "PUT */api/v1/portfolio/cash*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as { amount?: number };
        currentCash = Number(parsed.amount || 0);
        return {
          status: 200,
          body: { account_id: 1, amount: currentCash, currency: "CNY", overwritten: true },
        };
      },
    },
  });

  await app.waitFor("id:screening-subtab-bar");
  await app.press("持仓 >> nth=0");
  await app.waitFor("占总资产比例");

  const texts = app.texts();
  // Total assets = 150,000 + 50,000 = 200,000; position ratio = 75.00%, cash = 25.00% (no currency prefix in 4 KPI tiles)
  expect(texts).toContain("总资产");
  expect(texts).toContain("200,000.00");
  expect(texts).toContain("可用资金 50,000.00 · 占 25.00%");
  expect(texts).toContain("总市值");
  expect(texts).toContain("150,000.00");
  expect(texts).toContain("仓位 75.00% · 共 2 只");
  expect(texts).toContain("当日盈亏");
  expect(texts).toContain("持仓盈亏");
  expect(texts).toContain("-20,000.00");
  expect(texts).not.toContain("CNY 200,000.00");
  expect(texts).not.toContain("CNY -20,000.00");
  // Available cash (50,000) is NOT rendered as a money amount in AssetDistributionChart (only 300850 in Holdings List has 50,000.00, with no redundant CNY prefix)
  expect(texts).not.toContain("CNY 50,000.00");
  expect(texts.filter((t) => t === "50,000.00").length).toBe(1);
  expect(texts).toContain("股票仓位");
  expect(texts).toContain("75.00%");
  expect(texts).toContain("港股");
  expect(texts).toContain("可用资金");
  expect(texts).toContain("50.00%");
  expect(texts).toContain("25.00%");
  expect(texts).not.toContain("港股 · 1只");
  expect(texts).not.toContain("可用资金 · 0只");
  // PnL baseline includes 50k cash: 200,000 - 800,000 = -600,000 (-75.00%)
  expect(texts).toContain("较本金 -60万 (-75.00%)");
  expect(texts).not.toContain("改现金");
  expect(texts).not.toContain("实时 · tencent");
  expect(texts).not.toContain("800,000.00");

  // Principal number is hidden in idle state, and revealed inside a zero-layout-shift <Popover> when clicking "调整本金"
  const beforePopoverPlotLayout = app.layout("id:pnl-chart-plot");
  expect(beforePopoverPlotLayout).not.toBeNull();
  await app.press("id:edit-principal-btn");
  await app.waitFor("id:principal-input");
  expect(app.texts()).toContain("修改本金基线");
  expect(app.value("id:principal-input")).toBe("800000");
  expect(app.layout("id:pnl-chart-plot")).toEqual(beforePopoverPlotLayout);
  await app.press("取消");

  // Edit total assets inline via pencil icon next to "总资产" to 250,000 -> auto-calibrates cash = 250,000 - 150,000 = 100,000 (floating toast causes zero layout shift!)
  const beforeToastMarketTileLayout = app.layout("id:kpi-tile-market-value");
  await app.press("id:edit-total-assets-btn");
  await app.waitFor("id:total-assets-input");
  await app.clear("id:total-assets-input");
  await app.type("id:total-assets-input", "250000");
  await app.press("保存");
  await app.waitFor("250,000.00");
  await app.waitFor("id:global-floating-toast");
  expect(app.layout("id:kpi-tile-market-value")).toEqual(beforeToastMarketTileLayout);
  expect(app.texts()).toContain("仓位 60.00% · 共 2 只");
  expect(app.texts()).toContain("可用资金 100,000.00 · 占 40.00%");
});

test("verifies PM closed-loop upgrades: locked daily snapshots, holding->report->alert loop, framework backtest, and scheduled sync", async () => {
  let stockListConfigValue = "600519";
  let deleted300850 = false;
  let createdAlertRules: Array<Record<string, unknown>> = [];
  let submittedAnalysisSkills: string[] = [];

  const buildClosedLoopSnapshot = () => {
    const positions = [
      {
        symbol: "HK01810",
        stock_name: "小米集团-W",
        market: "hk",
        currency: "HKD",
        quantity: 10000,
        avg_cost: 30,
        total_cost: 300000,
        last_price: 26.56,
        change_pct: -1.63,
        today_pnl_base: -4100,
        market_value_base: 240000,
        unrealized_pnl_base: -30000,
        unrealized_pnl_pct: -11.11,
        valuation_currency: "CNY",
        price_source: "realtime_quote",
        price_provider: "tencent",
        price_date: "2026-11-27",
        price_stale: false,
        price_available: true,
      },
      ...(deleted300850
        ? []
        : [
            {
              symbol: "300850",
              stock_name: "新强联",
              market: "cn",
              currency: "CNY",
              quantity: 2000,
              avg_cost: 25,
              total_cost: 50000,
              last_price: 20,
              change_pct: 2.5,
              today_pnl_base: 980,
              market_value_base: 40000,
              unrealized_pnl_base: -10000,
              unrealized_pnl_pct: -20.0,
              valuation_currency: "CNY",
              price_source: "realtime_quote",
              price_provider: "tencent",
              price_date: "2026-11-27",
              price_stale: false,
              price_available: true,
            },
          ]),
    ];
    const totalMv = positions.reduce((s, p) => s + p.market_value_base, 0);
    const todayPnl = positions.reduce((s, p) => s + p.today_pnl_base, 0);
    const cash = 50000;
    return {
      as_of: "2026-11-27",
      cost_method: "fifo",
      currency: "CNY",
      account_count: 1,
      total_cash: cash,
      total_market_value: totalMv,
      total_equity: totalMv + cash,
      unrealized_pnl: -40000,
      today_pnl: todayPnl,
      today_pnl_pct: -0.94,
      // Archived snapshots on 11-24, 11-25, and 11-26 remain locked at 320k / 325k / 333k even after 300850 is cleared!
      equity_history: [
        {
          date: "2026-11-24",
          total_market_value: 270000,
          total_cash: 50000,
          cash_recorded: true,
          total_assets: 320000,
          unrealized_pnl: -48000,
        },
        {
          date: "2026-11-25",
          total_market_value: 275000,
          total_cash: 50000,
          cash_recorded: true,
          total_assets: 325000,
          unrealized_pnl: -45000,
        },
        {
          date: "2026-11-26",
          total_market_value: 283000,
          total_cash: 50000,
          cash_recorded: true,
          total_assets: 333000,
          unrealized_pnl: -37000,
        },
      ],
      fx_stale: false,
      data_quality: "ok",
      limitations: [],
      accounts: [
        {
          account_id: 1,
          account_name: "默认组合",
          market: "cn",
          base_currency: "CNY",
          total_cash: cash,
          total_market_value: totalMv,
          total_equity: totalMv + cash,
          unrealized_pnl: -40000,
          today_pnl: todayPnl,
          fx_stale: false,
          positions,
        },
      ],
    };
  };

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 860,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/portfolio/snapshot*": () => ({
        status: 200,
        body: buildClosedLoopSnapshot(),
      }),
      "DELETE */api/v1/portfolio/positions/300850*": () => {
        deleted300850 = true;
        return {
          status: 200,
          body: { account_id: 1, symbol: "300850", deleted: true, deleted_events: 1 },
        };
      },
      "POST */api/v1/portfolio/positions/HK01810/analysis*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as { skills?: string[] };
        submittedAnalysisSkills = parsed.skills || [];
        return {
          status: 202,
          body: { task_id: "task-hk01810-1", status: "pending", message: "已提交" },
        };
      },
      "GET */api/v1/system/config*": () => ({
        status: 200,
        body: {
          ...MOCK_SYSTEM_CONFIG,
          items: [
            {
              key: "STOCK_LIST",
              value: stockListConfigValue,
              raw_value_exists: true,
              is_masked: false,
              schema: MOCK_SYSTEM_CONFIG.items[0].schema,
            },
            ...MOCK_SYSTEM_CONFIG.items.slice(1),
          ],
        },
      }),
      "PUT */api/v1/system/config*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as {
          items?: Array<{ key: string; value: string }>;
        };
        const found = (parsed.items || []).find((i) => i.key === "STOCK_LIST");
        if (found) {
          stockListConfigValue = found.value;
        }
        return { status: 200, body: { success: true, config_version: "v2", applied_count: 1 } };
      },
      "GET */api/v1/alerts/rules*": () => ({
        status: 200,
        body: {
          total: createdAlertRules.length,
          page: 1,
          page_size: 100,
          items: createdAlertRules,
        },
      }),
      "POST */api/v1/alerts/rules*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as Record<string, unknown>;
        const rule = {
          id: 900 + createdAlertRules.length + 1,
          name: String(parsed.name || "点位监控"),
          target_scope: String(parsed.target_scope || "single_symbol"),
          target: String(parsed.target || "HK01810"),
          alert_type: String(parsed.alert_type || "price_cross"),
          parameters: (parsed.parameters as Record<string, unknown>) || {},
          severity: String(parsed.severity || "warning"),
          enabled: true,
          source: "ui",
          created_at: "2026-11-27T12:00:00",
        };
        createdAlertRules = [rule, ...createdAlertRules];
        return { status: 201, body: rule };
      },
      "GET */api/v1/backtest/results*": {
        status: 200,
        body: {
          total: 2,
          page: 1,
          limit: 50,
          items: [
            {
              analysis_history_id: 101,
              code: "HK01810",
              stock_name: "小米集团-W",
              analysis_date: "2026-11-01",
              eval_window_days: 10,
              eval_status: "completed",
              operation_advice: "买入",
              trend_prediction: "看多",
              skills: ["wyckoff_chan_dow"],
              report_type: "detailed",
              start_price: 25.0,
              end_close: 27.5,
              stock_return_pct: 10.0,
              simulated_return_pct: 10.0,
              direction_correct: true,
              outcome: "win",
              hit_stop_loss: false,
              hit_take_profit: true,
            },
            {
              analysis_history_id: 102,
              code: "300850",
              stock_name: "新强联",
              analysis_date: "2026-11-02",
              eval_window_days: 10,
              eval_status: "completed",
              operation_advice: "观望",
              trend_prediction: "震荡",
              skills: ["growth_quality"],
              report_type: "detailed",
              start_price: 21.0,
              end_close: 19.95,
              stock_return_pct: -5.0,
              simulated_return_pct: 0.0,
              direction_correct: false,
              outcome: "loss",
              hit_stop_loss: true,
              hit_take_profit: false,
            },
          ],
        },
      },
    },
  });

  await app.waitFor("id:screening-subtab-bar");

  // 1. Portfolio: Today's PnL KPI + 4-Node X-Axis Dates + Hover Tooltip + Locked Snapshot Curve + Per-Row AI Analysis Menu
  await app.press("持仓 >> nth=0");
  await app.waitFor("当日盈亏");
  expect(app.texts()).toContain("-3,120.00");
  expect(app.texts()).toContain("当日涨跌 -0.94%");
  expect(app.texts()).toContain("标的");
  expect(app.texts()).toContain("市值");
  expect(app.texts()).toContain("盈亏比");
  expect(app.texts()).toContain("成本 / 现价");
  expect(app.texts()).toContain("止盈 / 止损");
  expect(app.texts()).toContain("报告结论");
  await app.waitFor("止盈 30.50");
  expect(app.texts()).toContain("止损 23.80");
  expect(app.texts()).toContain("分析时间");
  expect(app.texts()).toContain("共 2 只持仓 · 市值与盈亏统一折算为人民币");
  expect(app.texts()).not.toContain("港股 · HKD");
  expect(app.count("id:holding-fx-hover-HK01810")).toBe(1);
  await app.hover("id:holding-fx-hover-HK01810");
  await app.waitFor("原币种明细（HKD）");
  expect(app.texts()).toContain("参考汇率");
  expect(app.texts()).not.toContain("实时 · tencent");
  expect(app.texts()).not.toContain("同步至定时复盘");
  expect(app.texts()).not.toContain("✓ 已同步定时复盘");
  // All 4 nodes show exact X-axis dates (no missing middle node dates, no bottom-right range/locked text)
  expect(app.texts()).toContain("11-24");
  expect(app.texts()).toContain("11-25");
  expect(app.texts()).toContain("11-26");
  expect(app.texts()).toContain("11-27");
  expect(app.texts()).not.toContain("历史归档已锁定");

  // Hovering the PnL line chart displays exact PnL & Total Assets amounts (middle of 4 points -> index 2 = 2026-11-26: 333,000 / -467,000)
  await app.hover("id:pnl-chart-plot");
  await app.waitFor("id:pnl-hover-tooltip");
  expect(app.texts()).toContain("盈亏 -467,000.00");
  expect(app.texts()).toContain("总资产 333,000.00");

  // Clean 6-column holdings table with no multi-select checkboxes and no "查看最新研报" in right-click menu
  expect(app.count("id:holding-edit-btn-300850")).toBe(0);
  expect(app.count("id:holding-analyze-menu-HK01810")).toBe(0);
  expect(app.count("id:holding-checkbox-HK01810")).toBe(0);
  expect(app.count("id:holding-select-all-checkbox")).toBe(0);

  // Clear 300850 via right-click -> "编辑持仓", setting quantity = 0, and pressing "保存修改": deletes 300850, shows zero-layout-shift floating toast, and keeps archived 11-26 locked at 333,000!
  const beforeClearKpiLayout = app.layout("id:kpi-tile-total-assets");
  await app.rightClick("id:holding-row-300850");
  await app.waitFor("id:holding-ctx-edit-300850");
  expect(app.count("id:holding-ctx-report-300850")).toBe(0);
  await app.press("id:holding-ctx-edit-300850");
  await app.waitFor("id:portfolio-entry-dialog");
  expect(app.texts()).toContain("编辑持仓 · 300850");
  expect(app.texts()).not.toContain("点击上传持仓截图，或直接拖拽 / 按 Ctrl·⌘+V 粘贴");
  expect(app.texts()).not.toContain("请输入股数（0 清仓）");
  await app.clear("id:staging-qty-input-0");
  await app.type("id:staging-qty-input-0", "0");
  expect(app.texts()).not.toContain("当前股数为 0，点击右侧「保存修改」将清仓移除 300850（历史归档盈亏不受影响）。");
  await app.press("id:commit-holdings-btn");
  await app.waitFor("id:portfolio-entry-dialog", { state: "gone" });
  await app.waitFor("已将 300850 持仓数量更新为 0 并清仓移除。");
  await app.waitFor("较本金 -51万 (-63.75%)");
  expect(app.layout("id:kpi-tile-total-assets")).toEqual(beforeClearKpiLayout);
  expect(app.texts()).toContain("290,000.00");
  await app.hover("id:pnl-chart-plot");
  await app.waitFor("总资产 333,000.00");
  expect(app.texts()).toContain("盈亏 -467,000.00");

  // Right-click -> "编辑持仓" on HK01810 opens the centered Edit Holding Modal (<Dialog>) with top-right "×" CloseIconButton
  await app.rightClick("id:holding-row-HK01810");
  await app.waitFor("id:holding-ctx-edit-HK01810");
  await app.press("id:holding-ctx-edit-HK01810");
  await app.waitFor("id:portfolio-entry-dialog");
  expect(app.texts()).toContain("编辑持仓 · HK01810");
  expect(app.texts()).toContain("保存修改");
  await app.press("id:close-portfolio-entry-btn");
  await app.waitFor("id:portfolio-entry-dialog", { state: "gone" });

  // Right-click -> "分析" cascading submenu submits chosen framework without polluting Ask-AI tab
  await app.rightClick("id:holding-row-HK01810");
  await app.waitFor("id:holding-ctx-analyze-HK01810");
  await app.hover("id:holding-ctx-analyze-HK01810");
  await app.waitFor("id:holding-ctx-skill-growth_quality-HK01810");
  await app.press("id:holding-ctx-skill-growth_quality-HK01810");
  await app.waitFor("已使用「成长质量」开始分析持仓 小米集团-W（HK01810），可在顶栏任务胶囊查看进度。");
  expect(submittedAnalysisSkills).toEqual(["growth_quality"]);

  // Daily Auto-Analysis popover has been removed from Watchlist header (schedule stays in Settings)
  await app.press("自选 >> nth=0");
  await app.waitFor("自选观察池");
  expect(app.count("id:watchlist-schedule-btn")).toBe(0);

  // Return to Portfolio to verify Holding Row -> Latest Report Detail -> One-Click Sniper Alert
  await app.press("持仓 >> nth=0");
  await app.waitFor("id:holding-row-HK01810");

  // 2. Closed Loop: Clicking analyzed Holding Row directly opens Latest Report Detail -> One-Click Sniper Alert
  await app.press("id:holding-row-HK01810");
  await app.waitFor("关键价位与风控");
  expect(app.texts()).toContain("23.80 HKD");
  await app.press("id:sniper-alert-stop_loss");
  await app.waitFor("✓ 已监控");
  expect(createdAlertRules.length).toBe(1);
  expect(createdAlertRules[0].target).toBe("HK01810");
  expect((createdAlertRules[0].parameters as { direction?: string; price?: number }).direction).toBe("below");
  expect((createdAlertRules[0].parameters as { direction?: string; price?: number }).price).toBe(23.8);

  // 3. Backtest Strategy Review (sub-tab under 报告): return from detail -> switch to 回测验证 sub-tab
  await app.press("← 返回列表");
  await app.waitFor("id:reports-subtab-backtest");
  await app.press("id:reports-subtab-backtest");
  await app.waitFor("分析策略对比");
  expect(app.texts()).toContain("100.00%");
  expect(app.texts()).toContain("+10.00%");
  await app.press("id:backtest-fw-card-wyckoff_chan_dow");
  await app.waitFor("匹配 1 条");
  expect(app.texts()).toContain("小米集团-W");
  expect(app.texts()).not.toContain("新强联");
});

test("verifies Stock Screening P0+P1+P2 upgrades: silent auto-enable, scenario hard-filter badges, silent hotspot radar & resonance, per-stock watchlist/alert actions, and post-hoc historical scorecard", async () => {
  let screeningEnabledFlag = false;
  let hotspotRefreshCalls = 0;
  let currentWatchlist = ["601166", "HK01810"];
  const submittedScreenPayloads: Array<Record<string, unknown>> = [];
  const createdAlerts: Array<Record<string, unknown>> = [];
  const analyzedSinglePayloads: Array<{ stock_code?: string; skills?: string[] }> = [];

  const mockRunResult = {
    enabled: true,
    run_id: "run-20261127-01",
    strategy: "dual_low+shrink_pullback",
    market: "cn",
    snapshot_count: 5120,
    after_filter_count: 42,
    candidate_count: 2,
    llm_ranked: true,
    llm_model_used: "deepseek-v4.1-flash",
    llm_coverage: 1.0,
    llm_market_view: "市场情绪企稳回暖，算力与业绩确定性主线占优。",
    llm_selection_logic: "优先保留现金流稳健且站稳均线支撑的龙头标的。",
    portfolio_concentration_notes: ["候选行业分布均衡"],
    dsa_enrichment: { enabled: true, requested_count: 2, enriched_count: 2 },
    candidates: [
      {
        rank: 1,
        code: "600519",
        name: "贵州茅台",
        industry: "白酒",
        price: 1580.5,
        change_pct: 2.35,
        amount: 4850000000,
        score: 88.6,
        llm_score: 91.0,
        llm_confidence: 0.86,
        llm_sector: "消费龙头",
        llm_theme: "核心资产修复",
        llm_thesis: "自由现金流稳健，放量站稳均线支撑。",
        llm_catalysts: ["中秋旺季动销改善", "分红率提升"],
        llm_watch_items: ["批价企稳情况"],
        risk_level: "low",
        risk_flags: [],
        reason: "趋势确认叠加高 ROE 质量因子领先",
        factor_scores: {
          momentum: 89.5,
          value: 82.0,
          liquidity: 94.2,
        },
        why_selected: [
          {
            code: "factor_liquidity",
            text: "成交流动性因子得分 94.20，满足高流动性机构容纳度",
            source: "scorer",
            quality: "observed",
          },
        ],
        why_now: [
          {
            code: "dsa_event",
            text: "披露特别分红方案实施公告",
            source: "announcement",
            quality: "observed",
          },
        ],
        explanation_quality: {
          why_selected: "ok",
          why_now: "ok",
        },
        dsa_news: [{ title: "机构上调高端白酒全年盈利预测" }],
        dsa_events: [{ title: "特别分红股权登记日公告" }],
        raw: {
          action: "逢低关注",
          pe_ratio: 24.5,
          pb_ratio: 6.8,
          total_mv: 1985000000000,
          turnover_rate: 0.42,
          volume_ratio: 1.35,
        },
      },
      {
        rank: 2,
        code: "300850",
        name: "新强联",
        industry: "算力租赁",
        price: 20.5,
        change_pct: 3.12,
        amount: 620000000,
        score: 84.2,
        llm_score: 85.5,
        risk_level: "medium",
        reason: "排产景气度回升，缩量回踩支撑有效",
        factor_scores: { momentum: 85.0, liquidity: 96.0 },
        raw: {
          action: "观察回踩",
          pe_ratio: 19.2,
          pb_ratio: 1.85,
          concepts: "算力租赁,风电轴承",
        },
      },
    ],
  };

  const historicalOldRunResult = {
    enabled: true,
    run_id: "run-hist-old-99",
    strategy: "dual_low",
    market: "cn",
    snapshot_count: 5100,
    after_filter_count: 35,
    candidate_count: 1,
    llm_ranked: false,
    ranking_mode: "factor",
    candidates: [
      {
        rank: 1,
        code: "601166",
        name: "兴业银行",
        industry: "银行",
        price: 18.6,
        change_pct: 1.15,
        score: 81.4,
        risk_level: "low",
        reason: "低 PE + 低 PB 高股息防御优选",
        factor_scores: { value: 93.0, stability: 88.0 },
        raw: { action: "配置持有", pe_ratio: 5.4, pb_ratio: 0.56 },
      },
    ],
  };

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 900,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/screening/status*": () => ({
        status: 200,
        body: {
          enabled: screeningEnabledFlag,
          available: true,
          engine: "builtin",
          strategy_count: 2,
        },
      }),
      "PUT */api/v1/system/config*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as {
          items?: Array<{ key: string; value: string }>;
        };
        const found = (parsed.items || []).find((i) => i.key === "SCREENING_ENABLED");
        if (found) {
          screeningEnabledFlag = found.value === "true";
        }
        return { status: 200, body: { success: true, config_version: "v3", applied_count: 1 } };
      },
      "GET */api/v1/screening/hotspots/*": (req) => {
        const withSearch = req.url.includes("include_search=true");
        return {
          status: 200,
          body: {
            enabled: true,
            provider: "akshare",
            topic: "算力租赁",
            name: "算力租赁",
            stock_count: 1,
            quality_status: "available",
            news_search_requested: withSearch,
            news_search_status: withSearch ? "available" : undefined,
            summary_detail: {
              heat_score: 93.5,
              stage: "accelerating",
              leaders: ["鸿博股份", "中科曙光"],
            },
            route: [
              {
                title: "current fermentation",
                description: "算力租赁 heat 93.5; stage accelerating; leaders 鸿博股份, 中科曙光",
                published_at: "2026-11-27T10:00:00",
              },
              ...(withSearch
                ? [
                    {
                      title: "news catalyst",
                      description: "多地智算中心招标落地催化板块走强",
                      published_at: "2026-11-27T11:20:00",
                      search_result: true,
                    },
                  ]
                : []),
            ],
            stocks: [
              {
                code: "603019",
                name: "中科曙光",
                role: "leader",
                change_pct: 6.82,
                hot_stock_score: 92,
              },
            ],
          },
        };
      },
      // Simulate empty initial hotspot cache -> silent auto-refresh -> live hotspots returned!
      "GET */api/v1/screening/hotspots?*": (req) => {
        const isLiveRefresh = req.url.includes("refresh=true");
        if (!isLiveRefresh) {
          return {
            status: 200,
            body: {
              enabled: true,
              provider: "akshare",
              hotspot_count: 0,
              hotspots: [],
              message: "No cached Screening hotspot snapshot. Click refresh to fetch live hotspots.",
            },
          };
        }
        hotspotRefreshCalls += 1;
        return {
          status: 200,
          body: {
            enabled: true,
            provider: "akshare",
            hotspot_count: 1,
            cached_at: "2026-11-27T10:05:00",
            hotspots: [
              {
                topic: "算力租赁",
                name: "算力租赁",
                heat_score: 93.5,
                change_pct: 5.42,
                trend_score: 88.0,
                persistence_score: 81.5,
                sample_stock_count: 18,
                leaders: ["鸿博股份", "中科曙光"],
              },
            ],
          },
        };
      },
      "POST */api/v1/screening/screen/tasks*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as Record<string, unknown>;
        submittedScreenPayloads.push(parsed);
        return {
          status: 202,
          body: {
            task_id: "screen-task-1",
            trace_id: "screen-task-1",
            status: "pending",
            message: "选股任务已提交",
            strategy: String(parsed.strategy || "dual_low+shrink_pullback"),
            market: "cn",
            max_results: 5,
          },
        };
      },
      "GET */api/v1/screening/screen/tasks/screen-task-1*": {
        status: 200,
        body: {
          task_id: "screen-task-1",
          status: "completed",
          progress: 100,
          message: "选股已完成",
          result: mockRunResult,
        },
      },
      "GET */api/v1/screening/history/run-hist-old-99*": {
        status: 200,
        body: {
          enabled: true,
          run_id: "run-hist-old-99",
          strategy: "dual_low",
          market: "cn",
          candidate_count: 1,
          snapshot_count: 5100,
          llm_ranked: false,
          created_at: "2026-11-26T15:10:00",
          result: historicalOldRunResult,
        },
      },
      "GET */api/v1/screening/history?*": () => ({
        status: 200,
        body: {
          enabled: true,
          run_count: 1,
          runs: [
            {
              run_id: "run-hist-old-99",
              strategy: "dual_low",
              market: "cn",
              candidate_count: 1,
              snapshot_count: 5100,
              llm_ranked: false,
              created_at: "2026-11-26T15:10:00",
            },
          ],
        },
      }),
      "POST */api/v1/stocks/watchlist/add*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as { stock_code?: string };
        if (parsed.stock_code && !currentWatchlist.includes(parsed.stock_code)) {
          currentWatchlist = [...currentWatchlist, parsed.stock_code];
        }
        return {
          status: 200,
          body: { stock_codes: currentWatchlist, message: "已加入" },
        };
      },
      "POST */api/v1/alerts/rules*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as Record<string, unknown>;
        createdAlerts.push(parsed);
        return {
          status: 201,
          body: { id: 501, ...parsed },
        };
      },
      "GET */api/v1/stocks/601166/quote*": {
        status: 200,
        body: {
          stock_code: "601166",
          stock_name: "兴业银行",
          current_price: 20.1,
          change_percent: 1.5,
        },
      },
      "POST */api/v1/analysis/analyze*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as {
          stock_code?: string;
          skills?: string[];
        };
        analyzedSinglePayloads.push(parsed);
        return {
          status: 202,
          body: { task_id: `single-${analyzedSinglePayloads.length}`, status: "pending", message: "已提交" },
        };
      },
    },
  });

  await app.waitFor("id:screening-subtab-bar");

  // 1. P0 + P1: Switch to 智能选股 sub-tab -> silently auto-enables SCREENING_ENABLED & silently refreshes empty hotspot cache!
  await app.press("id:screening-subtab-screening");
  await app.waitFor("A 股 · 已就绪");
  await app.waitFor("id:screening-hotspot-card-算力租赁");
  expect(screeningEnabledFlag).toBe(true);
  expect(hotspotRefreshCalls).toBe(1);
  // Clean card headers without redundant small-print subtitles; history moved to header modal button
  expect(app.texts()).toContain("选股策略");
  expect(app.texts()).not.toContain("四大正交选股策略");
  expect(app.texts().join(" ")).not.toContain("将重叠策略合并精简为");
  expect(app.texts()).not.toContain("历史选股与后验复盘");
  expect(app.texts()).toContain("历史选股 (1)");
  expect(app.texts()).toContain("低估价值");
  expect(app.texts()).toContain("缩量回踩");
  expect(app.texts()).toContain("放量突破");
  expect(app.texts()).toContain("超跌反转");
  expect(app.texts()).not.toContain("均衡多因子");
  expect(app.texts()).not.toContain("蓝筹收益质量");
  expect(app.texts()).not.toContain("选股未开启");
  expect(app.texts()).toContain("0 < PE ≤ 15");

  // 2. Multi-select strategies with condition intersection + conflict detection
  await app.press("id:screening-card-volume_breakout");
  await app.press("id:screening-card-oversold_reversal");
  await app.waitFor("条件互斥：当日涨跌要求 ≥ 2% 与 ≤ -1% 无交集");
  expect(app.enabled("id:screening-run-btn")).toBe(false);
  // Deselect the two conflicting momentum strategies and select 缩量回踩 alongside 低估价值
  await app.press("id:screening-card-volume_breakout");
  await app.press("id:screening-card-oversold_reversal");
  await app.press("id:screening-card-shrink_pullback");
  await app.waitFor("已选 2 项 · 条件取交集");
  expect(app.texts()).toContain("交集条件");
  expect(app.texts()).toContain("0 < PE ≤ 15");
  expect(app.texts()).toContain("均线多头排列");
  expect(app.texts()).toContain("成交额 ≥ 8000万");

  await app.press("id:screening-run-btn");
  await app.waitFor("贵州茅台");
  expect(submittedScreenPayloads.length).toBe(1);
  expect(submittedScreenPayloads[0].strategy).toBe("dual_low+shrink_pullback");

  const screenTexts = app.texts();
  // Clean funnel summary + AI global verdict (candidates start collapsed by default!)
  expect(screenTexts).toContain("低估价值 ∩ 缩量回踩 · 全市场 5120 只 → 硬过滤命中 42 只 → AI 重排精选 2 只");
  expect(screenTexts).toContain("· 市场判断：市场情绪企稳回暖，算力与业绩确定性主线占优。");
  expect(screenTexts).not.toContain("展开依据");
  expect(screenTexts).not.toContain("收起依据");
  expect(screenTexts).not.toContain("为什么入选（多因子与基本面依据）");
  expect(screenTexts.join(" ")).not.toContain("scorer");
  expect(screenTexts.join(" ")).not.toContain("observed");
  // Real financial/snapshot anchors rendered directly on collapsed candidate row
  expect(screenTexts).toContain("PE 24.5");
  expect(screenTexts).toContain("PB 6.80");
  expect(screenTexts).toContain("市值 19850.00 亿");
  expect(screenTexts).toContain("换手 0.42%");
  // Portfolio awareness ("已持仓" on 300850) + Hotspot resonance ("主线共振：算力租赁" on 300850)
  expect(screenTexts).toContain("已持仓");
  expect(screenTexts).toContain("主线共振：算力租赁");

  // Click candidate card to expand provenance details
  await app.press("text:贵州茅台");
  await app.waitFor("为什么入选（多因子与基本面依据）");
  expect(app.texts()).toContain("量价因子实证");
  expect(app.texts()).toContain("公司公告实证");

  // 3. Per-stock granular actions do NOT collapse expanded card; clicking card area directly toggles expand/collapse
  await app.press("id:screening-cand-watchlist-600519");
  await app.waitFor("✓ 已自选");
  expect(currentWatchlist).toContain("600519");
  expect(app.texts()).toContain("为什么入选（多因子与基本面依据）");

  await app.press("id:screening-cand-alert-600519");
  await app.waitFor("✓ 已设监控");
  expect(createdAlerts.length).toBe(1);
  expect(createdAlerts[0].target).toBe("600519");
  expect((createdAlerts[0].parameters as { direction?: string; price?: number }).price).toBe(1533.09);

  await app.press("id:screening-cand-analyze-menu-600519");
  await app.waitFor("id:screening-cand-analyze-menu-600519-item-__recommended__:growth_quality,wyckoff_chan_dow");
  await app.press("id:screening-cand-analyze-menu-600519-item-__recommended__:growth_quality,wyckoff_chan_dow");
  await app.waitUntil(() => analyzedSinglePayloads.length >= 1);
  expect(analyzedSinglePayloads[0]).toEqual({
    stock_code: "600519",
    report_type: "detailed",
    async_mode: true,
    analysis_phase: "auto",
    skills: ["growth_quality", "wyckoff_chan_dow"],
  });

  // Click anywhere on candidate card (e.g. stock title) to collapse and re-expand directly; disclosure chevron is a clean 18x18 bare icon!
  const caretLayout = app.layout("id:screening-cand-caret-600519");
  expect(caretLayout?.width).toBe(18);
  expect(caretLayout?.height).toBe(18);
  await app.press("text:贵州茅台");
  await app.waitUntil(() => !app.texts().includes("为什么入选（多因子与基本面依据）"));
  await app.press("text:新强联");
  await app.waitFor("为什么入选（多因子与基本面依据）");
  await app.press("text:新强联");
  await app.waitUntil(() => !app.texts().includes("为什么入选（多因子与基本面依据）"));

  // 4. Hotspot Radar inline expansion: hides redundant summary-only timeline, shows clean full-width constituent cards, and reveals 催化与发酵 on news search
  await app.press("id:screening-hotspot-card-算力租赁");
  await app.waitFor("中科曙光");
  expect(app.texts()).not.toContain("当前发酵");
  expect(app.texts()).not.toContain("实时完整");
  expect(app.texts()).toContain("核心龙头");

  await app.press("id:screening-search-hotspot-news-btn");
  await app.waitFor("多地智算中心招标落地催化板块走强");
  expect(app.texts()).toContain("催化与发酵");

  await app.press("id:screening-hotspot-analyze-603019");
  await app.waitUntil(() => analyzedSinglePayloads.length >= 2);
  expect(analyzedSinglePayloads[1]).toEqual({
    stock_code: "603019",
    report_type: "detailed",
    async_mode: true,
    analysis_phase: "auto",
    skills: ["hot_theme"],
  });

  // 5. Historical Screening Modal (<Dialog>): opens in popup, keeps history list + scorecard inside modal, never mutates main page!
  await app.press("id:screening-open-history-btn");
  await app.waitFor("id:screening-history-dialog");
  await app.waitFor("id:screening-history-posthoc-scorecard");
  const histTexts = app.texts();
  expect(histTexts).toContain("兴业银行");
  expect(histTexts).toContain("入选 18.60 → 最新 20.10（累计 +8.06%）");
  expect(histTexts).toContain("上涨胜率 100%");
  expect(histTexts).toContain("入选至今均值 +8.06%");
  expect(app.shows("id:screening-history-item-run-hist-old-99")).toBe(true);

  await app.press("id:screening-close-history-btn");
  await app.waitUntil(() => !app.shows("id:screening-history-dialog"));
  // Main page candidates remain intact after closing the history modal!
  expect(app.texts()).toContain("贵州茅台");
  expect(app.texts()).toContain("新强联");
});

test("verifies Stock Screening persisted restore provenance, non-destructive strategy switching, default 3 stepper, and natural-language custom strategy parsing", async () => {
  const submittedPayloads: Array<Record<string, unknown>> = [];
  const parsedQueries: Array<Record<string, unknown>> = [];

  const persistedRestoredResult = {
    enabled: true,
    run_id: "run-persisted-01",
    strategy: "dual_low",
    market: "cn",
    snapshot_count: 5200,
    after_filter_count: 68,
    candidate_count: 3,
    llm_ranked: true,
    candidates: [
      {
        rank: 1,
        code: "601166",
        name: "兴业银行",
        industry: "银行",
        price: 19.2,
        change_pct: 1.05,
        score: 86.4,
        risk_level: "low",
        reason: "低估值高股息防御优选",
      },
    ],
  };

  const customRunResult = {
    enabled: true,
    run_id: "run-custom-02",
    strategy: "custom",
    strategy_title: "自定义：PE低于20且市值100亿以上的算力股",
    market: "cn",
    snapshot_count: 5200,
    after_filter_count: 14,
    candidate_count: 1,
    llm_ranked: true,
    candidates: [
      {
        rank: 1,
        code: "603019",
        name: "中科曙光",
        industry: "算力服务器",
        price: 58.6,
        change_pct: 4.25,
        score: 91.2,
        risk_level: "medium",
        reason: "符合市值≥100亿及算力主线筛选条件",
      },
    ],
  };

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 900,
    colorScheme: "dark",
    storage: {
      "dsa.screening.activeTask.v1": JSON.stringify({
        taskId: "old-task-01",
        runId: "run-persisted-01",
        market: "cn",
        strategy: "dual_low",
        maxResults: 5,
      }),
    },
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/screening/history?*": {
        status: 200,
        body: {
          enabled: true,
          count: 1,
          runs: [
            {
              run_id: "run-persisted-01",
              strategy: "dual_low",
              market: "cn",
              candidate_count: 1,
              snapshot_count: 5200,
              llm_ranked: true,
              created_at: "2026-11-30T15:05:00",
            },
          ],
        },
      },
      "GET */api/v1/screening/history/run-persisted-01*": {
        status: 200,
        body: {
          enabled: true,
          run_id: "run-persisted-01",
          strategy: "dual_low",
          market: "cn",
          candidate_count: 3,
          snapshot_count: 5200,
          llm_ranked: true,
          created_at: "2026-11-30T15:05:00",
          result: persistedRestoredResult,
        },
      },
      "POST */api/v1/screening/custom-parse*": (req) => {
        const body = JSON.parse(req.body || "{}") as Record<string, unknown>;
        parsedQueries.push(body);
        return {
          status: 200,
          body: {
            enabled: true,
            query: String(body.query || ""),
            title: `自定义：${String(body.query || "")}`,
            description: String(body.query || ""),
            hard_filters: {
              exclude_st: true,
              pe_ttm_min: 0,
              pe_ttm_max: 20,
              market_cap_min: 10000000000,
            },
            board_keywords: ["算力"],
            ranking_hints: "重点聚焦板块/题材：算力",
            chips: [
              { id: "exclude_st", label: "剔除 ST", kind: "hard_filter", fields: { exclude_st: true } },
              { id: "pe_ttm", label: "0 < PE ≤ 20", kind: "hard_filter", fields: { pe_ttm_min: 0, pe_ttm_max: 20 } },
              { id: "market_cap", label: "市值 ≥ 100亿", kind: "hard_filter", fields: { market_cap_min: 10000000000 } },
              { id: "board:算力", label: "板块/题材：算力", kind: "board_keyword", fields: {}, keyword: "算力" },
            ],
            parsed_by: "rule",
            notes: [],
          },
        };
      },
      "POST */api/v1/screening/screen/tasks*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as Record<string, unknown>;
        submittedPayloads.push(parsed);
        return {
          status: 202,
          body: {
            task_id: "screen-task-custom-1",
            status: "pending",
            message: "选股任务已提交",
            strategy: String(parsed.strategy || "custom"),
            market: "cn",
            max_results: Number(parsed.max_results || 3),
          },
        };
      },
      "GET */api/v1/screening/screen/tasks/screen-task-custom-1*": {
        status: 200,
        body: {
          task_id: "screen-task-custom-1",
          status: "completed",
          progress: 100,
          message: "选股已完成",
          result: customRunResult,
        },
      },
    },
  });

  await app.waitFor("id:screening-subtab-bar");
  await app.press("id:screening-subtab-screening");
  await app.waitFor("兴业银行");

  // 1. Persisted last-run provenance badge ("上次选股 (15:05)") + default 3 stepper without old chips
  expect(app.texts().some((t) => t.startsWith("上次选股"))).toBe(true);
  expect(app.value("id:screening-count-input")).toBe("3");
  expect(app.count("id:screening-limit-chip-5")).toBe(0);

  // Stepper + / - updates numeric value cleanly
  await app.press("id:screening-count-inc-btn");
  expect(app.value("id:screening-count-input")).toBe("4");
  // Changing count marks displayed result as outdated without wiping 兴业银行!
  expect(app.texts()).toContain("条件已变更 · 待重跑");
  expect(app.texts()).toContain("兴业银行");

  await app.press("id:screening-count-dec-btn");
  expect(app.value("id:screening-count-input")).toBe("3");
  expect(app.texts()).not.toContain("条件已变更 · 待重跑");

  // 2. Adding an unrun strategy clears stale results to avoid misleading display, shows quick history access, and toggling back restores session cache instantly
  await app.press("id:screening-card-shrink_pullback");
  await app.waitFor("id:screening-ready-empty-card");
  expect(app.texts()).toContain("待筛选");
  expect(app.texts()).not.toContain("兴业银行");
  expect(app.texts()).toContain("最近选股");
  await app.press("id:screening-recent-history-pill-run-persisted-01");
  await app.waitFor("id:screening-history-dialog");
  await app.waitFor("兴业银行");
  await app.press("id:screening-close-history-btn");
  await app.waitFor("id:screening-history-dialog", { state: "gone" });
  await app.press("id:screening-card-shrink_pullback");
  await app.waitFor("兴业银行");
  expect(app.count("id:screening-ready-empty-card")).toBe(0);
  expect(app.texts()).toContain("兴业银行");

  // 2b. Deselecting ALL strategies is allowed, empties displayed results, and disables 运行选股; re-selecting restores cache
  await app.press("id:screening-card-dual_low");
  await app.waitFor("未选策略");
  expect(app.texts()).not.toContain("兴业银行");
  expect(app.texts()).toContain("未选择策略（请选择上方策略卡片或输入自定义条件）");
  expect(app.enabled("id:screening-run-btn")).toBe(false);
  await app.press("id:screening-card-dual_low");
  await app.waitFor("兴业银行");
  expect(app.enabled("id:screening-run-btn")).toBe(true);

  // 3. Natural-language custom strategy parsing -> removable chips -> pure custom mode -> run
  await app.type("id:screening-custom-input", "PE低于20且市值100亿以上的算力股");
  await app.press("id:screening-custom-parse-btn");
  await app.waitFor("id:screening-custom-chip-pe_ttm");
  expect(parsedQueries.length).toBe(1);
  expect(app.texts()).toContain("已选 1 项 + 自定义 · 条件取交集");
  expect(app.texts()).toContain("板块/题材：算力");
  expect(app.texts()).toContain("市值 ≥ 100亿");

  // Remove the PE chip and deselect the preset card to run pure custom strategy
  await app.press("id:screening-custom-chip-pe_ttm");
  expect(app.count("id:screening-custom-chip-pe_ttm")).toBe(0);
  await app.press("id:screening-card-dual_low");
  await app.waitFor("纯自定义策略");
  expect(app.texts()).toContain("自定义条件");

  await app.press("id:screening-run-btn");
  await app.waitFor("中科曙光");
  expect(submittedPayloads.length).toBe(1);
  expect(submittedPayloads[0].strategy).toBe("custom");
  expect(submittedPayloads[0].max_results).toBe(3);
  const customSpecSent = submittedPayloads[0].custom_spec as {
    hard_filters?: Record<string, unknown>;
    board_keywords?: string[];
  };
  expect(customSpecSent.hard_filters?.pe_ttm_max).toBeUndefined();
  expect(customSpecSent.hard_filters?.market_cap_min).toBe(10000000000);
  expect(customSpecSent.board_keywords).toEqual(["算力"]);
});

test("supports pasting portfolio screenshot to auto-parse without extra button and sync-clear zero-share holdings", async () => {
  const batchCommittedBodies: Array<{ delete_symbols?: string[]; available_cash?: number }> = [];

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 860,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "POST */api/v1/portfolio/imports/screenshot/parse*": {
        status: 200,
        body: {
          available_cash: 34293.69,
          available_cash_currency: "CNY",
          items: [
            {
              symbol: "688235",
              name: "百济神州",
              market: "cn",
              quantity: 200,
              avg_cost: 291.46,
              currency: "CNY",
              confidence: "high",
              warning: null,
            },
            {
              symbol: "HK01810",
              name: "小米集团-W",
              market: "hk",
              quantity: 17000,
              avg_cost: 34.461,
              currency: "HKD",
              confidence: "high",
              warning: null,
            },
          ],
          cleared_items: [{ symbol: "300850", name: "新强联", market: "cn" }],
          warnings: [],
        },
      },
      "POST */api/v1/portfolio/positions/batch*": (req) => {
        batchCommittedBodies.push(
          JSON.parse(req.body || "{}") as { delete_symbols?: string[]; available_cash?: number },
        );
        return {
          status: 200,
          body: {
            account_id: 1,
            saved_count: 2,
            overwritten_count: 1,
            deleted_count: 1,
            items: [],
            available_cash: 34293.69,
            available_cash_currency: "CNY",
          },
        };
      },
    },
  });

  await app.waitFor("id:screening-subtab-bar");
  await app.press("持仓 >> nth=0");
  await app.waitFor("id:toggle-portfolio-entry-btn");
  await app.press("id:toggle-portfolio-entry-btn");
  await app.waitFor("添加或更新持仓");

  // Tactile smart drop/paste zone + unified staging list + strictly ONE primary save button (no "读取剪贴板" button)
  expect(app.texts()).toContain("点击上传持仓截图，或直接拖拽 / 按 Ctrl·⌘+V 粘贴");
  expect(app.texts()).not.toContain("读取剪贴板");
  expect(app.texts()).not.toContain("识别截图");
  expect(app.texts()).not.toContain("确认填入持仓");
  expect(app.texts()).not.toContain("选择持仓截图（JPG / PNG / WebP）");
  expect(app.texts().filter((t) => t === "保存持仓").length).toBe(1);

  // Paste image directly -> auto-parses immediately into the unified staging list!
  await app.paste("text:如 601166 / 小米 / AAPL", {
    files: ["../../docs/bot/img_1.png"],
  });

  await app.waitFor("待保存持仓清单（2 只，可直接修改）");
  expect(app.texts()).toContain("百济神州");
  expect(app.texts()).toContain("检测到已清仓旧持仓（1 只）：新强联 (300850)");
  expect(app.texts()).toContain("✓ 同步移除清仓股");
  // Even AFTER screenshot import, there is STRICTLY ONE primary save button (no second save button!)
  expect(app.texts()).not.toContain("确认填入持仓");
  expect(app.texts().filter((t) => t === "保存持仓").length).toBe(1);

  await app.press("id:commit-holdings-btn");
  await app.waitUntil(() => batchCommittedBodies.length > 0);
  expect(batchCommittedBodies[0].delete_symbols).toEqual(["300850"]);
  expect(batchCommittedBodies[0].available_cash).toBe(34293.69);
});

test("verifies Backtest P0+P1 upgrades: silent auto-settlement, full-dataset framework KPI linkage, excess/offensive/defensive metrics, holdings filter, pending verification queue, and expandable post-mortem excursion", async () => {
  const autoRunWindows: number[] = [];
  const perfRequests: string[] = [];
  const resultRequests: string[] = [];

  const fullBreakdown = [
    {
      id: "wyckoff_chan_dow",
      total_count: 85,
      completed_count: 80,
      long_count: 60,
      cash_count: 20,
      win_count: 58,
      loss_count: 14,
      neutral_count: 8,
      direction_accuracy_pct: 80.56,
      avg_stock_return_pct: 2.1,
      avg_simulated_return_pct: 6.4,
      excess_return_pct: 4.3,
      avg_long_return_pct: 8.53,
      cash_avoid_rate_pct: 75.0,
      avg_cash_avoided_pct: 3.6,
      take_profit_trigger_rate: 45.0,
      stop_loss_trigger_rate: 12.0,
    },
    {
      id: "growth_quality",
      total_count: 42,
      completed_count: 40,
      long_count: 25,
      cash_count: 15,
      win_count: 24,
      loss_count: 12,
      neutral_count: 4,
      direction_accuracy_pct: 66.67,
      avg_stock_return_pct: 1.5,
      avg_simulated_return_pct: 3.1,
      excess_return_pct: 1.6,
      avg_long_return_pct: 4.96,
      cash_avoid_rate_pct: 60.0,
      avg_cash_avoided_pct: 2.1,
      take_profit_trigger_rate: 32.0,
      stop_loss_trigger_rate: 16.0,
    },
  ];

  const app = await open("./App.tsx", {
    width: 1280,
    height: 900,
    platform: "web",
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "POST */api/v1/backtest/run*": async (req) => {
        const payload = JSON.parse(req.body || "{}") as { eval_window_days?: number };
        autoRunWindows.push(payload.eval_window_days ?? 10);
        return {
          status: 200,
          body: {
            processed: 1,
            saved: 0,
            completed: 0,
            insufficient: 1,
            errors: 0,
            applied_eval_window_days: payload.eval_window_days ?? 10,
          },
        };
      },
      "GET */api/v1/backtest/performance*": async (req) => {
        perfRequests.push(req.url);
        const url = new URL(req.url, "http://127.0.0.1:8000");
        const skill = url.searchParams.get("skill");
        const codes = url.searchParams.get("codes");
        if (skill === "wyckoff_chan_dow") {
          return {
            status: 200,
            body: {
              scope: "overall",
              eval_window_days: Number(url.searchParams.get("eval_window_days") || 10),
              total_evaluations: 85,
              completed_count: 80,
              insufficient_count: 5,
              long_count: 60,
              cash_count: 20,
              win_count: 58,
              loss_count: 14,
              neutral_count: 8,
              direction_accuracy_pct: 80.56,
              avg_stock_return_pct: 2.1,
              avg_simulated_return_pct: 6.4,
              excess_return_pct: 4.3,
              avg_long_return_pct: 8.53,
              cash_avoid_rate_pct: 75.0,
              avg_cash_avoided_pct: 3.6,
              take_profit_trigger_rate: 45.0,
              stop_loss_trigger_rate: 12.0,
              framework_breakdown: fullBreakdown,
            },
          };
        }
        if (codes) {
          return {
            status: 200,
            body: {
              scope: "overall",
              eval_window_days: Number(url.searchParams.get("eval_window_days") || 10),
              total_evaluations: 2,
              completed_count: 2,
              insufficient_count: 1,
              long_count: 1,
              cash_count: 1,
              win_count: 2,
              loss_count: 0,
              neutral_count: 0,
              direction_accuracy_pct: 100.0,
              avg_stock_return_pct: 1.5,
              avg_simulated_return_pct: 4.6,
              excess_return_pct: 3.1,
              avg_long_return_pct: 9.2,
              cash_avoid_rate_pct: 100.0,
              avg_cash_avoided_pct: 6.2,
              take_profit_trigger_rate: 100.0,
              stop_loss_trigger_rate: 0.0,
              framework_breakdown: fullBreakdown,
            },
          };
        }
        return {
          status: 200,
          body: {
            scope: "overall",
            eval_window_days: Number(url.searchParams.get("eval_window_days") || 10),
            total_evaluations: 127,
            completed_count: 120,
            insufficient_count: 7,
            long_count: 85,
            cash_count: 35,
            win_count: 82,
            loss_count: 26,
            neutral_count: 12,
            direction_accuracy_pct: 75.93,
            avg_stock_return_pct: 1.9,
            avg_simulated_return_pct: 5.3,
            excess_return_pct: 3.4,
            avg_long_return_pct: 7.48,
            cash_avoid_rate_pct: 68.57,
            avg_cash_avoided_pct: 2.95,
            take_profit_trigger_rate: 41.0,
            stop_loss_trigger_rate: 13.5,
            framework_breakdown: fullBreakdown,
          },
        };
      },
      "GET */api/v1/backtest/results*": async (req) => {
        resultRequests.push(req.url);
        return {
          status: 200,
          body: {
            total: 120,
            page: 1,
            limit: 50,
            pending_items: [
              {
                analysis_history_id: 301,
                code: "HK01810",
                stock_name: "小米集团-W",
                analysis_date: "2026-11-25",
                eval_window_days: 10,
                elapsed_trading_days: 3,
                remaining_trading_days: 7,
                operation_advice: "分批低吸",
                skills: ["wyckoff_chan_dow"],
                report_type: "detailed",
                start_price: 25.8,
                latest_close: 26.52,
                floating_return_pct: 2.79,
              },
            ],
            items: [
              {
                analysis_history_id: 201,
                code: "600519",
                stock_name: "贵州茅台",
                analysis_date: "2026-11-05",
                eval_window_days: 10,
                eval_status: "completed",
                operation_advice: "买入",
                position_recommendation: "long",
                skills: ["wyckoff_chan_dow"],
                report_type: "detailed",
                start_price: 1500.0,
                end_close: 1590.0,
                max_high: 1620.0,
                min_low: 1440.0,
                stock_return_pct: 6.0,
                simulated_return_pct: -3.0,
                direction_correct: true,
                outcome: "win",
                stop_loss: 1455.0,
                take_profit: 1650.0,
                hit_stop_loss: true,
                hit_take_profit: false,
                first_hit: "stop_loss",
                first_hit_date: "2026-11-07",
                first_hit_trading_days: 2,
                simulated_exit_price: 1455.0,
              },
              {
                analysis_history_id: 202,
                code: "300850",
                stock_name: "新强联",
                analysis_date: "2026-11-06",
                eval_window_days: 10,
                eval_status: "completed",
                operation_advice: "观望",
                position_recommendation: "cash",
                skills: ["growth_quality"],
                report_type: "detailed",
                start_price: 20.0,
                end_close: 18.76,
                max_high: 20.2,
                min_low: 18.4,
                stock_return_pct: -6.2,
                simulated_return_pct: 0.0,
                direction_correct: false,
                outcome: "loss",
                hit_stop_loss: null,
                hit_take_profit: null,
              },
            ],
          },
        };
      },
    },
  });

  await app.waitFor("观星投研");
  await app.press("报告 >> nth=0");
  await app.waitFor("id:reports-subtab-backtest");
  await app.press("id:reports-subtab-backtest");

  // 1. P0: Silent auto-settlement on 10-day default window; no manual Run button or "默认窗口"
  await app.waitFor("75.93%");
  await app.waitUntil(() => autoRunWindows.includes(10));
  expect(app.texts()).not.toContain("运行回测");
  expect(app.texts()).not.toContain("默认窗口");
  expect(app.texts()).not.toContain("回测参数与筛选");

  // 2. P1: 4 upgraded KPI tiles + Hover info icon definition tooltips
  expect(app.texts()).toContain("+3.40%");
  expect(app.texts()).toContain("+7.48%");
  expect(app.texts()).toContain("68.57%");
  await app.hover("id:backtest-help-excess");
  await app.wait(120);
  await app.waitFor("超额收益口径");
  expect(
    app.texts().some((t) => t.includes("按 AI 策略模拟收益")),
  ).toBe(true);
  // Move pointer away so hover card closes cleanly before interacting below
  await app.hover("id:reports-subtab-backtest");
  await app.wait(180);

  // 3. P0: Full-dataset framework count (80 份 > pageSize 50, proving zero pagination truncation!)
  expect(app.texts()).toContain("80 份");
  expect(app.texts()).toContain("40 份");

  // 4. P1: "未验证列表" is collapsed by default, expands on click, and hides paginator when <= 10 items;
  //        "回测明细" shows paginator at 10/page when total (120) > 10!
  expect(app.texts()).toContain("未验证列表");
  expect(app.texts()).not.toContain("进度 3/10 日 · 差 7 日");
  await app.press("id:backtest-pending-header");
  await app.waitFor("进度 3/10 日 · 差 7 日");
  expect(app.texts()).toContain("期间 +2.79%");
  expect(app.count("id:backtest-pending-pagination")).toBe(0);
  expect(app.count("id:backtest-results-pagination")).toBe(1);
  expect(app.texts()).toContain("第 1 / 12 页 · 共 120 条");

  // 5. P1: Click-anywhere detail row expands stop-loss/take-profit, MFE/MAE, and post-mortem shaken-out insight
  await app.press("id:backtest-row-201");
  await app.waitFor("id:backtest-row-detail-201");
  expect(app.texts()).toContain("止盈 1650.00 (+10.00%) · 止损 1455.00 (-3.00%)");
  expect(app.texts()).toContain("第 2 日触及止损 (2026-11-07)");
  expect(app.texts()).toContain("1620.00 (+8.00%)");
  expect(app.texts()).toContain("1440.00 (-4.00%)");
  expect(
    app.texts().some((t) => t.includes("先触止损后反弹")),
  ).toBe(true);

  // 6. P0: Clicking a framework card updates Top 4 KPIs globally (75.93% -> 80.56%, +3.40% -> +4.30%)
  await app.press("id:backtest-fw-card-wyckoff_chan_dow");
  await app.waitFor("80.56%");
  expect(app.texts()).toContain("+8.53%");
  expect(app.texts()).toContain("75.00%");

  // 7. P1: Pending queue placed at bottom (below results card) + Holdings-only filter chip & compact 1-20 Slider
  expect(app.layout("id:backtest-pending-card")!.y).toBeGreaterThan(
    app.layout("id:backtest-results-card")!.y,
  );
  expect(app.layout("id:backtest-window-slider")!.width).toBe(116);
  await app.press("id:backtest-holdings-chip");
  await app.waitUntil(() => perfRequests.some((u) => u.includes("codes=")));
  expect(app.texts()).toContain("10 交易日");
  // Drag the 1..20 slider thumb left -> snaps to 1 trading day & auto-settles
  await app.drag("label:评估窗口交易日滑块", { x: -160 });
  await app.waitFor("1 交易日");
  await app.waitUntil(() => autoRunWindows.includes(1));
  // Step +1 via fine-tune button -> 2 trading days & auto-settles
  await app.press("id:backtest-window-inc");
  await app.waitFor("2 交易日");
  await app.waitUntil(() => autoRunWindows.includes(2));
});

test("delays computing hint so fast returns never flash it, shows it on slow calculations, and prevents stale 10d empty response from overwriting 1d", async () => {
  let twoDaySettled = false;
  let fast1dMidFlightTexts: string[] = [];
  let slow2dAt60msTexts: string[] = [];
  let slow2dAt290msTexts: string[] = [];

  const twelveHistoryItems = Array.from({ length: 12 }, (_, i) =>
    i === 0
      ? {
          id: 501,
          query_id: "q-market-501",
          stock_code: "MARKET",
          stock_name: "大盘复盘",
          report_type: "market_review",
          region: "cn",
          trend_prediction: "偏暖",
          analysis_summary: "主要指数平均涨跌幅 +2.75% · 风险偏好尚可，关注主线延续与仓位纪律。",
          sentiment_score: 62,
          operation_advice: "可进攻",
          current_price: null,
          change_pct: null,
          skills: null,
          created_at: RECENT_REPORT_ISO,
        }
      : {
          id: 500 + i + 1,
          query_id: `q-5${i + 1}`,
          stock_code: `6005${String(i + 1).padStart(2, "0")}`,
          stock_name: `测试报告股${i + 1}`,
          report_type: "detailed",
          trend_prediction: "看多",
          analysis_summary: i === 11 ? "无分历史研报回退摘要" : "均线多头排列长段详情摘要",
          sentiment_score: i === 11 ? null : 75,
          operation_advice: "买入",
          current_price: 20 + i,
          change_pct: 1.1,
          skills: ["wyckoff_chan_dow"],
          created_at: RECENT_REPORT_ISO,
        },
  );

  const twelvePendingItems = Array.from({ length: 12 }, (_, i) => ({
    analysis_history_id: 700 + i + 1,
    code: `3007${String(i + 1).padStart(2, "0")}`,
    stock_name: `待验证标的${i + 1}`,
    analysis_date: "2026-11-26",
    eval_window_days: 10,
    elapsed_trading_days: 2,
    remaining_trading_days: 8,
    operation_advice: "分批低吸",
  }));

  const app = await open("./App.tsx", {
    width: 1280,
    height: 900,
    platform: "web",
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/history*": {
        status: 200,
        body: { total: 12, page: 1, limit: 100, items: twelveHistoryItems },
      },
      "POST */api/v1/backtest/run*": async (req) => {
        const payload = JSON.parse(req.body || "{}") as { eval_window_days?: number };
        const win = payload.eval_window_days ?? 10;
        if (win === 2) {
          // At 60ms (< 250ms delay threshold): "回测计算中" must still be suppressed
          await new Promise((r) => setTimeout(r, 60));
          slow2dAt60msTexts = app.texts();
          // At 290ms (> 250ms delay threshold): "回测计算中" must now be visible
          await new Promise((r) => setTimeout(r, 230));
          slow2dAt290msTexts = app.texts();
          await new Promise((r) => setTimeout(r, 40));
          twoDaySettled = true;
          return {
            status: 200,
            body: { processed: 1, saved: 1, completed: 1, insufficient: 0, errors: 0 },
          };
        }
        await new Promise((r) => setTimeout(r, 25));
        return {
          status: 200,
          body: { processed: 1, saved: 0, completed: 0, insufficient: 1, errors: 0 },
        };
      },
      "GET */api/v1/backtest/performance*": async (req) => {
        const url = new URL(req.url, "http://127.0.0.1:8000");
        const win = Number(url.searchParams.get("eval_window_days") || 10);
        if (win === 1 || (win === 2 && twoDaySettled)) {
          return { status: 200, body: { ...MOCK_BACKTEST_PERF, eval_window_days: win } };
        }
        return { status: 404, body: { detail: { message: "not_found" } } };
      },
      "GET */api/v1/backtest/results*": async (req) => {
        const url = new URL(req.url, "http://127.0.0.1:8000");
        const win = Number(url.searchParams.get("eval_window_days") || 10);
        if (win === 10) {
          await new Promise((r) => setTimeout(r, 35));
          return {
            status: 200,
            body: {
              total: 0,
              page: 1,
              limit: 10,
              items: [],
              pending_items: twelvePendingItems,
            },
          };
        }
        if (win === 1) {
          // Fast 20ms return (< 250ms threshold): capture mid-flight UI to prove no flash
          await new Promise((r) => setTimeout(r, 20));
          fast1dMidFlightTexts = app.texts();
          return {
            status: 200,
            body: {
              total: 1,
              page: 1,
              limit: 10,
              items: [{ ...MOCK_BACKTEST_RESULTS.items[0], eval_window_days: 1 }],
              pending_items: [],
            },
          };
        }
        if (win === 2 && twoDaySettled) {
          return {
            status: 200,
            body: {
              total: 1,
              page: 1,
              limit: 10,
              items: [{ ...MOCK_BACKTEST_RESULTS.items[0], eval_window_days: 2 }],
              pending_items: [],
            },
          };
        }
        return { status: 200, body: { total: 0, page: 1, limit: 10, items: [], pending_items: [] } };
      },
    },
  });

  await app.waitFor("观星投研");
  await app.press("报告 >> nth=0");

  // 0. Report List > 10 items (12 items): market_review shows A 股 + 可进攻 (never 查看复盘 or MARKET), caps page 1 at 10 rows
  await app.waitFor("id:reports-pagination");
  expect(app.texts()).toContain("第 1 / 2 页 · 共 12 条");
  expect(app.texts()).toContain("大盘复盘");
  expect(app.texts()).toContain("A 股");
  expect(app.texts()).toContain("可进攻");
  expect(app.texts()).not.toContain("查看复盘");
  expect(app.texts()).not.toContain("MARKET");
  expect(app.texts()).toContain("测试报告股10");
  // Single-strategy stock rows with scores show strategy score chips (威科夫 + 买入 75) instead of long prose summary
  expect(app.texts()).toContain("威科夫");
  expect(app.texts()).toContain("买入 75");
  expect(app.texts()).not.toContain("均线多头排列长段详情摘要");
  expect(app.texts()).not.toContain("测试报告股11");
  await app.press("id:reports-pagination-next");
  await app.waitFor("测试报告股11");
  expect(app.texts()).toContain("测试报告股12");
  // Scoreless legacy rows gracefully fall back to analysis_summary
  expect(app.texts()).toContain("无分历史研报回退摘要");
  expect(app.texts()).not.toContain("测试报告股2");

  await app.press("id:reports-subtab-backtest");

  // 1. When 回测明细 is 0 items: shows ONLY header + muted gray subtitle "无满足条件的记录", hides filter/body below!
  expect(app.texts()).not.toContain("回测计算中");
  await app.waitFor("无满足条件的记录");
  expect(app.count("id:backtest-holdings-chip")).toBe(0);
  expect(app.texts()).not.toContain("共 0 条");

  // 1b. "未验证列表" shows muted gray "共 12 条" and is collapsed by default; expanding shows 10/page paginator!
  expect(app.texts()).toContain("未验证列表");
  expect(app.texts()).toContain("共 12 条");
  expect(app.texts()).not.toContain("待验证标的1");
  await app.press("id:backtest-pending-header");
  await app.waitFor("id:backtest-pending-pagination");
  expect(app.texts()).toContain("第 1 / 2 页 · 共 12 条");
  expect(app.texts()).toContain("待验证标的10");
  expect(app.texts()).not.toContain("待验证标的11");
  await app.press("id:backtest-pending-pagination-next");
  await app.waitFor("待验证标的11");
  expect(app.texts()).toContain("待验证标的12");

  // 2. Fast 1d return (~20ms < 250ms): never shows "回测计算中" or false empty hint mid-flight; 1 item hides paginator
  await app.drag("label:评估窗口交易日滑块", { x: -160 });
  expect(fast1dMidFlightTexts).not.toContain("回测计算中");
  expect(fast1dMidFlightTexts).not.toContain("无满足条件的记录");
  await app.waitFor("基准 25.00 → 期末 27.50 · 1 日");
  expect(app.texts()).not.toContain("回测计算中");
  expect(app.count("id:backtest-results-pagination")).toBe(0);
  expect(app.texts()).toContain("70.00%");

  // 3. Slow 2d settlement (>250ms): suppressed at 60ms, visible at 290ms, then resolves cleanly to 2d data
  await app.press("id:backtest-window-inc");
  await app.waitFor("基准 25.00 → 期末 27.50 · 2 日");
  expect(slow2dAt60msTexts).not.toContain("回测计算中");
  expect(slow2dAt290msTexts).toContain("回测计算中");
  expect(slow2dAt290msTexts).toContain("正在计算 2 日回测...");
  expect(app.texts()).not.toContain("回测计算中");

  // 4. Switching top-level navigation (报告 -> 持仓 -> 报告) preserves active sub-tab (回测验证) and 2d window state
  await app.press("持仓 >> nth=0");
  await app.waitFor("总资产");
  await app.press("报告 >> nth=0");
  expect(app.texts()).toContain("2 交易日");
  expect(app.texts()).toContain("基准 25.00 → 期末 27.50 · 2 日");
});

test("verifies Watchlist (自选) closed-loop: clean 4-col table without description, right-click context menu, alert toggle/cancel, undo-delete toast, analysis success/fail toast, report return, and record buy", async () => {
  let watchlistCodes = ["000001", "603019"];
  let savedScheduleEnabled = "false";
  let savedScheduleTime = "18:00";
  let nextAnalyzeFails = false;
  const createdAlerts: Array<Record<string, unknown>> = [];
  const deletedAlertIds: number[] = [];
  const upsertedPositions: Array<Record<string, unknown>> = [];

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 900,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/system/config*": () => ({
        status: 200,
        body: {
          config_version: "v-wl-1",
          mask_token: "******",
          items: [
            { key: "STOCK_LIST", value: watchlistCodes.join(",") },
            { key: "SCHEDULE_ENABLED", value: savedScheduleEnabled },
            { key: "SCHEDULE_TIME", value: savedScheduleTime },
          ],
        },
      }),
      "PUT */api/v1/system/config*": (req) => {
        const body = JSON.parse(req.body || "{}") as {
          items?: Array<{ key: string; value: string }>;
        };
        for (const it of body.items || []) {
          if (it.key === "SCHEDULE_ENABLED") savedScheduleEnabled = it.value;
          if (it.key === "SCHEDULE_TIME") savedScheduleTime = it.value;
          if (it.key === "STOCK_LIST") {
            watchlistCodes = it.value.split(",").map((s) => s.trim()).filter(Boolean);
          }
        }
        return { status: 200, body: { success: true, config_version: "v-wl-2", applied_count: 2 } };
      },
      "POST */api/v1/stocks/watchlist/add*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as { stock_code?: string };
        if (parsed.stock_code && !watchlistCodes.includes(parsed.stock_code)) {
          watchlistCodes = [...watchlistCodes, parsed.stock_code];
        }
        return { status: 200, body: { stock_codes: watchlistCodes, message: "已加入" } };
      },
      "POST */api/v1/stocks/watchlist/remove*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as { stock_code?: string };
        watchlistCodes = watchlistCodes.filter((c) => c !== parsed.stock_code);
        return { status: 200, body: { stock_codes: watchlistCodes, message: "已移除" } };
      },
      "POST */api/v1/analysis/analyze*": (req) => {
        if (nextAnalyzeFails) {
          return { status: 500, body: { detail: "上游行情接口超时" } };
        }
        const parsed = JSON.parse(req.body || "{}") as { stock_code?: string };
        return {
          status: 202,
          body: {
            task_id: `wl-task-${parsed.stock_code || "x"}`,
            status: "pending",
            message: "已提交",
          },
        };
      },
      "GET */api/v1/stocks/603019/quote*": {
        status: 200,
        body: {
          stock_code: "603019",
          stock_name: "中科曙光",
          current_price: 58.6,
          change_percent: 2.15,
        },
      },
      "GET */api/v1/stocks/000001/quote*": {
        status: 200,
        body: {
          stock_code: "000001",
          stock_name: "平安银行",
          current_price: 11.4,
          change_percent: -0.35,
        },
      },
      "GET */api/v1/history*": (req) => {
        if (req.url.includes("/history/801/markdown")) {
          return {
            status: 200,
            body: { content: "# 中科曙光复盘报告\n\n回踩理想买点企稳。" },
          };
        }
        if (req.url.includes("/history/801/news")) {
          return { status: 200, body: { total: 0, items: [] } };
        }
        if (req.url.includes("/history/801")) {
          return {
            status: 200,
            body: {
              meta: {
                id: 801,
                query_id: "q-801",
                stock_code: "603019",
                stock_name: "中科曙光",
                report_type: "detailed",
                current_price: 58.6,
                change_pct: 2.15,
                created_at: "2026-11-30T18:05:00",
              },
              summary: {
                analysis_summary: "缩量回踩20日线企稳，进入右侧击球区",
                operation_advice: "买入",
                trend_prediction: "看多",
                sentiment_score: 84,
              },
              strategy: {
                ideal_buy: "59.00",
                secondary_buy: "57.50",
                stop_loss: "55.00",
                take_profit: "66.00",
              },
            },
          };
        }
        if (req.url.includes("/history/802")) {
          return {
            status: 200,
            body: {
              meta: {
                id: 802,
                query_id: "q-802",
                stock_code: "000001",
                stock_name: "平安银行",
                report_type: "detailed",
                current_price: 11.4,
                change_pct: -0.35,
                created_at: "2026-11-30T18:05:00",
              },
              summary: {
                analysis_summary: "箱体中部窄幅整理，等待放量突破",
                operation_advice: "观望",
                trend_prediction: "震荡",
                sentiment_score: 56,
              },
              strategy: {
                ideal_buy: "10.80",
              },
            },
          };
        }
        return {
          status: 200,
          body: {
            total: 2,
            page: 1,
            limit: 100,
            items: [
              {
                id: 801,
                query_id: "q-801",
                stock_code: "603019",
                stock_name: "中科曙光",
                report_type: "detailed",
                trend_prediction: "看多",
                analysis_summary: "缩量回踩20日线企稳，进入右侧击球区",
                sentiment_score: 84,
                operation_advice: "买入",
                current_price: 58.6,
                change_pct: 2.15,
                skills: ["wyckoff_chan_dow"],
                created_at: "2026-11-30T18:05:00",
              },
              {
                id: 802,
                query_id: "q-802",
                stock_code: "000001",
                stock_name: "平安银行",
                report_type: "detailed",
                trend_prediction: "震荡",
                analysis_summary: "箱体中部窄幅整理，等待放量突破",
                sentiment_score: 56,
                operation_advice: "观望",
                current_price: 11.4,
                change_pct: -0.35,
                skills: ["growth_quality"],
                created_at: "2026-11-30T18:05:00",
              },
            ],
          },
        };
      },
      "POST */api/v1/alerts/rules*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as Record<string, unknown>;
        createdAlerts.push(parsed);
        return { status: 201, body: { id: 901, ...parsed } };
      },
      "DELETE */api/v1/alerts/rules/*": (req) => {
        const m = req.url.match(/\/rules\/(\d+)/);
        if (m) deletedAlertIds.push(Number(m[1]));
        return { status: 204, body: "" };
      },
      "POST */api/v1/portfolio/positions*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as Record<string, unknown>;
        upsertedPositions.push(parsed);
        return {
          status: 200,
          body: {
            symbol: "603019",
            market: "cn",
            currency: "CNY",
            overwritten: false,
          },
        };
      },
    },
  });

  await app.waitFor("id:screening-subtab-bar");
  await app.press("自选 >> nth=0");
  await app.waitFor("关注 2 只");
  await app.waitFor("买点 59.00");

  // 1. Clean 5-column table in strict insertion order (000001 added before 603019, never jumps when quotes/reports load)
  const row603019 = app.layout("id:watchlist-row-603019");
  const row000001 = app.layout("id:watchlist-row-000001");
  expect(row603019).not.toBeNull();
  expect(row000001).not.toBeNull();
  expect(row000001!.y).toBeLessThan(row603019!.y);
  const idealBuyColHeader = app.layout("id:watchlist-col-ideal-buy-header");
  const conclusionColHeader = app.layout("id:watchlist-col-conclusion-header");
  expect(idealBuyColHeader).not.toBeNull();
  expect(conclusionColHeader).not.toBeNull();
  expect(
    conclusionColHeader!.x - (idealBuyColHeader!.x + idealBuyColHeader!.width),
  ).toBeGreaterThanOrEqual(40);
  const initialWlTexts = app.texts();
  expect(initialWlTexts).toContain("关注 2 只");
  expect(initialWlTexts).toContain("全部 (2)");
  expect(initialWlTexts).toContain("看多 (1)");
  expect(initialWlTexts).toContain("观望 (1)");
  expect(initialWlTexts).toContain("看空 (0)");
  expect(initialWlTexts).toContain("现价 / 涨跌幅");
  expect(initialWlTexts).toContain("报告结论");
  expect(initialWlTexts).toContain("分析时间");
  expect(initialWlTexts).toContain("买点 59.00");
  expect(initialWlTexts).toContain("已到买点");
  expect(initialWlTexts).toContain("买入 84分");
  expect(initialWlTexts).not.toContain("击球区");
  expect(initialWlTexts).not.toContain("等买点");
  expect(initialWlTexts).toContain("11-30 18:05");
  expect(initialWlTexts).not.toContain("复盘");
  expect(initialWlTexts).not.toContain("研报 ›");
  expect(initialWlTexts).not.toContain("立即复盘 ›");
  expect(initialWlTexts).not.toContain("缩量回踩20日线企稳，进入右侧击球区");
  expect(app.count("id:watchlist-review-btn-603019")).toBe(0);
  expect(app.count("id:watchlist-review-btn-000001")).toBe(0);
  expect(app.count("id:watchlist-checkbox-603019")).toBe(1);
  expect(app.count("id:watchlist-checkbox-000001")).toBe(1);
  expect(app.count("id:watchlist-select-all-checkbox")).toBe(1);
  expect(app.count("id:watchlist-alert-btn-603019")).toBe(0);
  expect(app.count("id:watchlist-buy-btn-603019")).toBe(0);
  expect(app.count("id:watchlist-remove-btn-603019")).toBe(0);

  // Filter chips strictly align with conclusion stance (看多 shows only 603019; 全部 restores both)
  await app.press("id:watchlist-filter-bullish");
  expect(app.count("id:watchlist-row-603019")).toBe(1);
  expect(app.count("id:watchlist-row-000001")).toBe(0);
  await app.press("id:watchlist-filter-all");
  expect(app.count("id:watchlist-row-000001")).toBe(1);

  // 2. Clicking the reviewed stock row directly opens Report Detail with "✓ 已自选" & "← 返回自选"
  await app.press("id:watchlist-row-603019");
  await app.waitFor("← 返回自选");
  expect(app.texts()).toContain("✓ 已自选");
  await app.press("← 返回自选");
  await app.waitFor("关注 2 只");
  await app.waitFor("买点 59.00");

  // 2b. Multi-select checkboxes: checking a row stays on Watchlist (no navigation), causes ZERO vertical shift on rows, and reveals bottom batch bar (analyze + remove with undo)
  const row603019BeforeSelect = app.layout("id:watchlist-row-603019");
  await app.press("id:watchlist-checkbox-603019");
  await app.waitFor("id:watchlist-batch-bar");
  expect(app.layout("id:watchlist-row-603019")).toEqual(row603019BeforeSelect);
  const batchBarLayout = app.layout("id:watchlist-batch-bar");
  const row603019AfterSelect = app.layout("id:watchlist-row-603019");
  expect(batchBarLayout!.y).toBeGreaterThan(row603019AfterSelect!.y);
  expect(app.texts()).toContain("已选 1 只");
  expect(app.texts()).not.toContain("← 返回自选");
  await app.press("id:watchlist-select-all-checkbox");
  await app.waitFor("已选 2 只");
  await app.press("id:watchlist-batch-analyze-btn");
  await app.waitFor("id:watchlist-batch-analyze-btn-item-wyckoff_chan_dow");
  await app.press("id:watchlist-batch-analyze-btn-item-wyckoff_chan_dow");
  await app.waitFor("已使用「威科夫·缠论·道氏」提交 2 只自选股分析，可在顶栏任务胶囊查看进度。");
  expect(app.count("id:watchlist-batch-bar")).toBe(0);

  // Batch remove + Undo restores removed stocks
  await app.press("id:watchlist-checkbox-000001");
  await app.waitFor("id:watchlist-batch-bar");
  await app.press("id:watchlist-batch-remove-btn");
  await app.waitFor("已将所选 1 只股票移出自选");
  expect(watchlistCodes).toEqual(["603019"]);
  await app.press("id:global-floating-toast-action");
  await app.waitFor("已撤销，恢复 1 只股票到自选。");
  expect(watchlistCodes).toContain("000001");
  await app.waitFor("id:watchlist-row-000001");

  // 3. Daily Auto-Analysis popover removed from Watchlist header
  expect(app.count("id:watchlist-schedule-btn")).toBe(0);
  expect(app.texts()).not.toContain("每日自动分析 · 未开启");

  // 4. Right-click ContextMenu -> 监控买点 -> clickable 已盯盘 badge -> click to CANCEL alert!
  await app.rightClick("id:watchlist-row-603019");
  await app.waitFor("id:watchlist-ctx-alert-603019");
  expect(app.count("id:watchlist-ctx-frameworks-603019")).toBe(0);
  expect(app.texts()).toContain("记录买入");
  expect(app.texts()).not.toContain("记录买入（转入持仓）");
  await app.press("id:watchlist-ctx-alert-603019");
  await app.waitFor("id:watchlist-alert-badge-603019");
  expect(createdAlerts.length).toBe(1);
  expect(createdAlerts[0].target).toBe("603019");
  expect((createdAlerts[0].parameters as { price?: number }).price).toBe(59);
  // Click the 已盯盘 badge to cancel monitoring (3c)
  await app.press("id:watchlist-alert-badge-603019");
  await app.waitFor("已取消 中科曙光（603019）的买点监控。");
  expect(deletedAlertIds).toEqual([901]);
  expect(app.count("id:watchlist-alert-badge-603019")).toBe(0);

  // 5. Right-click -> 移出自选 -> Undo toast with 撤销 button restores deleted stock! (3d)
  await app.rightClick("id:watchlist-row-000001");
  await app.waitFor("id:watchlist-ctx-remove-000001");
  await app.press("id:watchlist-ctx-remove-000001");
  await app.waitFor("id:global-floating-toast-action");
  expect(watchlistCodes).toEqual(["603019"]);
  expect(app.texts()).toContain("撤销");
  await app.press("id:global-floating-toast-action");
  await app.waitFor("已撤销，恢复 平安银行（000001）到自选。");
  expect(watchlistCodes).toContain("000001");
  await app.waitFor("id:watchlist-row-000001");

  // 6. Right-click -> 分析 cascading submenu -> strategy selection shows success/failure FloatingToast (3a)
  nextAnalyzeFails = false;
  await app.rightClick("id:watchlist-row-603019");
  await app.waitFor("id:watchlist-ctx-analyze-603019");
  await app.hover("id:watchlist-ctx-analyze-603019");
  await app.waitFor("id:watchlist-ctx-skill-wyckoff_chan_dow-603019");
  await app.press("id:watchlist-ctx-skill-wyckoff_chan_dow-603019");
  await app.waitFor("已使用「威科夫·缠论·道氏」开始分析 中科曙光（603019），可在顶栏任务胶囊查看进度。");

  nextAnalyzeFails = true;
  await app.rightClick("id:watchlist-row-000001");
  await app.waitFor("id:watchlist-ctx-analyze-000001");
  await app.hover("id:watchlist-ctx-analyze-000001");
  await app.waitFor("id:watchlist-ctx-skill-wyckoff_chan_dow-000001");
  await app.press("id:watchlist-ctx-skill-wyckoff_chan_dow-000001");
  await app.waitFor("提交 平安银行（000001）分析失败：上游行情接口超时");

  // 7. Right-click -> 记录买入 opens Portfolio entry dialog prefilled with 603019 & 58.6, saves holding, and graduates out of 自选!
  await app.rightClick("id:watchlist-row-603019");
  await app.waitFor("id:watchlist-ctx-buy-603019");
  await app.press("id:watchlist-ctx-buy-603019");
  await app.waitFor("id:portfolio-entry-dialog");
  expect(app.texts()).toContain("买入保存后从「自选」观察池移出");
  await app.type("id:staging-qty-input-0", "200");
  await app.press("id:commit-holdings-btn");
  await app.waitUntil(() => upsertedPositions.length >= 1);
  await app.waitUntil(() => !watchlistCodes.includes("603019"));
  expect(upsertedPositions[0].symbol).toBe("603019");
  expect(upsertedPositions[0].avg_cost).toBe(58.6);
  expect(upsertedPositions[0].quantity).toBe(200);
  expect(watchlistCodes).toEqual(["000001"]);
});

test("Settings screen localizes English schema titles, descriptions, select options, setup messages, and dynamic keys to Chinese", async () => {
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 900,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/system/config/schema*": {
        status: 200,
        body: {
          categories: [
            { category: "base", title: "Base Settings" },
            { category: "ai_model", title: "AI Model" },
            { category: "uncategorized", title: "Uncategorized" },
          ],
        },
      },
      "GET */api/v1/system/config/setup/status*": {
        status: 200,
        body: {
          is_complete: true,
          ready_for_smoke: true,
          required_missing_keys: [],
          next_step_key: null,
          checks: [
            {
              key: "llm_primary",
              title: "LLM 主渠道",
              category: "ai_model",
              required: true,
              status: "configured",
              message: "已检测到 legacy provider: deepseek/deepseek-v4-flash",
              next_step: "",
            },
          ],
        },
      },
      "GET */api/v1/system/config*": {
        status: 200,
        body: {
          config_version: "v-i18n-1",
          mask_token: "******",
          llm_yaml_active: false,
          items: [
            {
              key: "STOCK_LIST",
              value: "600519",
              raw_value_exists: true,
              is_masked: false,
              schema: {
                key: "STOCK_LIST",
                title: "Stock List",
                description: "Watchlist stock codes. English commas are recommended.",
                category: "base",
                ui_control: "textarea",
                is_editable: true,
                display_order: 1,
              },
            },
            {
              key: "GENERATION_BACKEND",
              value: "litellm",
              raw_value_exists: true,
              is_masked: false,
              schema: {
                key: "GENERATION_BACKEND",
                title: "Analysis Generation Method",
                description: "Generation method used by stock analysis.",
                category: "ai_model",
                ui_control: "select",
                is_editable: true,
                options: [
                  { label: "Default model settings", value: "litellm" },
                  { label: "Codex CLI (experimental)", value: "codex_cli" },
                ],
                display_order: 1,
              },
            },
            {
              key: "LLM_ARK_BASE_URL",
              value: "https://ark.cn-beijing.volces.com/api/v3",
              raw_value_exists: true,
              is_masked: false,
              schema: {
                key: "LLM_ARK_BASE_URL",
                title: "Llm Ark Base Url",
                description: "Auto-inferred field metadata.",
                category: "ai_model",
                ui_control: "text",
                is_editable: true,
                display_order: 2,
              },
            },
            {
              key: "ARK_API_KEY",
              value: "******",
              raw_value_exists: true,
              is_masked: true,
              schema: {
                key: "ARK_API_KEY",
                title: "Ark Api Key",
                description: "Auto-inferred field metadata.",
                category: "uncategorized",
                ui_control: "password",
                is_sensitive: true,
                is_editable: true,
                display_order: 1,
              },
            },
          ],
        },
      },
    },
  });

  await app.press("设置 >> nth=0");
  await app.waitFor("初始化配置向导");

  const baseTexts = app.texts();
  expect(baseTexts).toContain("自选股列表");
  expect(baseTexts).toContain("已检测到 旧版服务商: deepseek/deepseek-v4-flash");
  expect(baseTexts).not.toContain("STOCK_LIST");
  expect(baseTexts).not.toContain("Watchlist stock codes. English commas are recommended.");
  expect(baseTexts.some((t) => t.includes("Schema"))).toBe(false);

  // Switch to AI 模型 tab and verify select option & dynamic LLM channel field localization
  await app.press("AI 模型 >> nth=0");
  await app.waitFor("分析生成方式");
  const aiTexts = app.texts();
  expect(aiTexts).toContain("默认模型配置");
  expect(aiTexts).toContain("渠道 ARK 接口地址");
  expect(aiTexts).not.toContain("Analysis Generation Method");
  expect(aiTexts).not.toContain("Default model settings");
  expect(aiTexts).not.toContain("Auto-inferred field metadata.");

  // Switch to 其他配置 tab and verify uncategorized key localization + sensitive badge
  await app.press("其他配置 >> nth=0");
  await app.waitFor("火山方舟（Ark）API Key");
  const uncatTexts = app.texts();
  expect(uncatTexts).toContain("敏感");
  expect(uncatTexts).toContain("火山方舟（豆包大模型）API 密钥。");
  expect(uncatTexts).not.toContain("Auto-inferred field metadata.");
});

test("verifies compact top-bar task pill Popover, uniform 分析 strategy pickers, and multi-framework consultation aggregation", async () => {
  const todayIso = new Date().toISOString().slice(0, 10);
  const submittedPayloads: Array<{ stock_code: string; skills?: string[] }> = [];
  let runningTaskList: Array<Record<string, unknown>> = [];

  const fourDayReports = [
    {
      id: 701,
      query_id: "q-701",
      stock_code: "600519",
      stock_name: "贵州茅台",
      report_type: "detailed",
      trend_prediction: "缩量回踩支撑企稳",
      analysis_summary: "威科夫结构吸筹完成，右侧低吸窗口打开。",
      sentiment_score: 78,
      operation_advice: "买入",
      current_price: 1520.0,
      change_pct: 1.2,
      skills: ["wyckoff_chan_dow"],
      created_at: `${todayIso}T10:15:00`,
    },
    {
      id: 702,
      query_id: "q-702",
      stock_code: "600519",
      stock_name: "贵州茅台",
      report_type: "detailed",
      trend_prediction: "现金流与护城河稳健",
      analysis_summary: "高 ROE 与自由现金流支撑估值底部。",
      sentiment_score: 74,
      operation_advice: "买入",
      current_price: 1520.0,
      change_pct: 1.2,
      skills: ["growth_quality"],
      created_at: `${todayIso}T10:16:00`,
    },
    {
      id: 703,
      query_id: "q-703",
      stock_code: "600519",
      stock_name: "贵州茅台",
      report_type: "detailed",
      trend_prediction: "旺季渠道催化落地",
      analysis_summary: "批价企稳带来预期差修复。",
      sentiment_score: 72,
      operation_advice: "买入",
      current_price: 1520.0,
      change_pct: 1.2,
      skills: ["event_driven"],
      created_at: `${todayIso}T10:17:00`,
    },
    {
      id: 704,
      query_id: "q-704",
      stock_code: "600519",
      stock_name: "贵州茅台",
      report_type: "detailed",
      trend_prediction: "短线情绪偏中性",
      analysis_summary: "板块轮动节奏偏慢，建议耐心等回踩。",
      sentiment_score: 56,
      operation_advice: "观望",
      current_price: 1520.0,
      change_pct: 1.2,
      skills: ["hot_theme"],
      created_at: `${todayIso}T10:18:00`,
    },
  ];

  const detailById: Record<number, Record<string, unknown>> = {
    701: {
      meta: { query_id: "q-701", stock_code: "600519", stock_name: "贵州茅台", report_type: "detailed", current_price: 1520.0, change_pct: 1.2, skills: ["wyckoff_chan_dow"], created_at: `${todayIso}T10:15:00` },
      summary: { analysis_summary: "威科夫结构吸筹完成，右侧低吸窗口打开。", operation_advice: "买入", trend_prediction: "缩量回踩支撑企稳", sentiment_score: 78 },
      strategy: {
        ideal_buy: "1490.00-1495.00元（11月24日低点1485下方缺口区+整数关口）出现缩量止跌阳线且收盘站稳MA5（约1505）上方",
        secondary_buy: "站稳MA10 1512.50以上并放量突破后再右侧介入",
        stop_loss: "1440.00元（今日盘中低点）放量跌破即结构失效，止损离场；已持仓者以1465为日内风控线",
        take_profit: "第一目标1580.00（MA20），第二目标1650.00（前高）",
      },
    },
    702: {
      meta: { query_id: "q-702", stock_code: "600519", stock_name: "贵州茅台", report_type: "detailed", current_price: 1520.0, change_pct: 1.2, skills: ["growth_quality"], created_at: `${todayIso}T10:16:00` },
      summary: { analysis_summary: "高 ROE 与自由现金流支撑估值底部。", operation_advice: "买入", trend_prediction: "现金流与护城河稳健", sentiment_score: 74 },
      strategy: { ideal_buy: "1480.00", stop_loss: "1420.00" },
    },
    703: {
      meta: { query_id: "q-703", stock_code: "600519", stock_name: "贵州茅台", report_type: "detailed", current_price: 1520.0, change_pct: 1.2, skills: ["event_driven"], created_at: `${todayIso}T10:17:00` },
      summary: { analysis_summary: "批价企稳带来预期差修复。", operation_advice: "买入", trend_prediction: "旺季渠道催化落地", sentiment_score: 72 },
      strategy: { ideal_buy: "1500.00", stop_loss: "1450.00" },
    },
    704: {
      meta: { query_id: "q-704", stock_code: "600519", stock_name: "贵州茅台", report_type: "detailed", current_price: 1520.0, change_pct: 1.2, skills: ["hot_theme"], created_at: `${todayIso}T10:18:00` },
      summary: { analysis_summary: "板块轮动节奏偏慢，建议耐心等回踩。", operation_advice: "观望", trend_prediction: "短线情绪偏中性", sentiment_score: 56 },
      strategy: { ideal_buy: "1470.00", stop_loss: "1410.00" },
    },
  };

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 900,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/system/config*": {
        status: 200,
        body: {
          config_version: "v-mf-1",
          mask_token: "******",
          items: [
            { key: "STOCK_LIST", value: "600519" },
            { key: "SCHEDULE_ENABLED", value: "true" },
            { key: "SCHEDULE_TIME", value: "18:00" },
          ],
        },
      },
      "GET */api/v1/stocks/600519/quote*": {
        status: 200,
        body: { stock_code: "600519", stock_name: "贵州茅台", current_price: 1520.0, change_percent: 1.2 },
      },
      "GET */api/v1/history*": (req) => {
        const idMatch = req.url.match(/\/api\/v1\/history\/(\d+)(?:\/(markdown|news))?/);
        if (idMatch) {
          const rid = Number(idMatch[1]);
          const sub = idMatch[2];
          if (sub === "markdown") {
            return { status: 200, body: { content: `# 报告 ${rid} 正文` } };
          }
          if (sub === "news") {
            return { status: 200, body: { total: 0, items: [] } };
          }
          return { status: 200, body: detailById[rid] || detailById[701] };
        }
        return {
          status: 200,
          body: { total: fourDayReports.length, page: 1, limit: 100, items: fourDayReports },
        };
      },
      "GET */api/v1/analysis/tasks*": () => ({
        status: 200,
        body: { total: runningTaskList.length, pending: runningTaskList.length, processing: 0, tasks: runningTaskList },
      }),
      "POST */api/v1/analysis/analyze*": (req) => {
        const body = JSON.parse(req.body || "{}") as { stock_code?: string; skills?: string[] };
        submittedPayloads.push({ stock_code: body.stock_code || "", skills: body.skills });
        const tid = `task-mf-${submittedPayloads.length}`;
        runningTaskList = [
          {
            task_id: tid,
            stock_code: body.stock_code || "600519",
            stock_name: "贵州茅台",
            skills: body.skills,
            status: "processing",
            progress: 45,
            message: "执行分析中...",
          },
          ...runningTaskList,
        ];
        return { status: 202, body: { task_id: tid, status: "pending" } };
      },
    },
  });

  // 1. Watchlist shows compact 4-framework consensus badge (4视角 3买/1观) & strategy picker on 一键分析全部
  await app.press("自选 >> nth=0");
  await app.waitFor("id:watchlist-consensus-600519");
  expect(app.texts()).toContain("4视角 3买/1观");
  expect(app.texts()).toContain("一键分析全部");

  const watchlistRowBeforeTasks = app.layout("id:watchlist-row-600519");

  // Trigger 全框架交叉会诊（4 视角） via 一键分析全部 dropdown
  await app.press("id:watchlist-analyze-all-btn");
  await app.waitFor("id:watchlist-analyze-all-btn-item-__all_frameworks__");
  await app.press("id:watchlist-analyze-all-btn-item-__all_frameworks__");
  await app.waitFor("id:global-task-pill");
  await app.waitUntil(() => submittedPayloads.length === 4);
  expect(submittedPayloads.length).toBe(4);
  expect(submittedPayloads.map((p) => p.skills?.[0])).toEqual([
    "wyckoff_chan_dow",
    "growth_quality",
    "event_driven",
    "hot_theme",
  ]);

  // Top-bar task pill causes ZERO vertical displacement on page content!
  expect(app.layout("id:watchlist-row-600519")).toEqual(watchlistRowBeforeTasks);

  // Hovering top-bar task pill immediately opens task popup ("任务进度") without needing click!
  await app.hover("id:global-task-pill");
  await app.waitFor("id:global-task-popover");
  expect(app.texts()).toContain("任务进度");
  expect(app.texts()).not.toContain("分析任务进度");
  await app.hover("id:watchlist-row-600519");
  await app.waitFor("id:global-task-popover", { state: "gone" });

  // Verify smart sniper price extraction never confuses MA10 / calendar dates / share counts with stock price
  const ma10Parsed = parseSniperPoint("站稳MA10 27.71以上并放量突破28.0后再右侧介入");
  expect(ma10Parsed.alertPrice).toBe(27.71);
  expect(ma10Parsed.headline).toBe("27.71");
  const rangeParsed = parseSniperPoint(
    "25.60-25.70区间出现缩量止跌并收阳（单日成交降至1.3亿股以下），且收复MA5（约26.84）后确认",
  );
  expect(rangeParsed.alertPrice).toBe(25.6);
  expect(rangeParsed.headline).toBe("25.60 – 25.70");
  expect(rangeParsed.compactTag).toBe("25.60-25.70");
  const refusedBuyParsed = parseSniperPoint(
    "理想入场位：暂不给出。需日线收盘站稳26.67（MA5）并缩量回踩不破25.38后，方可在25.80-26.20区间考虑轻仓试探",
  );
  expect(refusedBuyParsed.alertPrice).toBeNull();
  expect(refusedBuyParsed.headline).toBe("暂不设点位");
  expect(refusedBuyParsed.compactTag).toBe("");
  const noBuyParsed = parseSniperPoint(
    "暂不设买入位；需站回MA5（26.67元）且放量站稳后再评估",
  );
  expect(noBuyParsed.alertPrice).toBeNull();
  expect(noBuyParsed.headline).toBe("暂不设点位");

  // 2. Navigate to 报告: 4 same-day framework reports collapse into 1 consultation row in list!
  await app.press("报告 >> nth=0");
  await app.waitFor(`id:report-group-600519-${todayIso}`);
  expect(app.texts()).toContain("4 视角会诊");
  expect(app.texts()).toContain("3 看多 · 1 观望");
  expect(app.texts()).toContain("均 70 分");

  // Clicking the consolidated row opens Unified Tabbed Strategy Report Sheet with Connected Folder Tabs!
  await app.press(`id:report-group-600519-${todayIso}`);
  await app.waitFor("id:multi-framework-consensus-card");
  expect(app.texts()).toContain("多视角交叉会诊");
  expect(app.texts()).toContain("3 看多 · 1 观望");
  await app.waitFor("1490.00 – 1495.00");
  const cardWyckoff = app.layout("id:consensus-framework-card-wyckoff_chan_dow");
  const cardGrowth = app.layout("id:consensus-framework-card-growth_quality");
  expect(cardWyckoff).not.toBeNull();
  expect(cardGrowth).not.toBeNull();
  expect(cardWyckoff?.height).toBeLessThanOrEqual(42);
  expect((cardWyckoff?.x ?? 0) + (cardWyckoff?.width ?? 0)).toBeLessThanOrEqual(
    (cardGrowth?.x ?? 0) + 0.5,
  );
  await app.waitFor("id:consensus-framework-card-growth_quality");
  await app.press("id:consensus-framework-card-growth_quality");
  await app.waitFor("高 ROE 与自由现金流支撑估值底部。");
  await app.waitFor("1480.00");

  // 3. Report Detail top bar uses uniform 32px pills (✓ 已自选 + 重新分析 ⌄), and picking a strategy immediately triggers & auto-switches on completion!
  const watchBtnLayout = app.layout("id:report-detail-watchlist-btn");
  const reanalyzeBtnLayout = app.layout("id:report-detail-reanalyze-menu");
  expect(watchBtnLayout?.height).toBe(32);
  expect(reanalyzeBtnLayout?.height).toBe(32);
  expect(app.count("id:report-detail-tab-markdown")).toBe(1);
  expect(app.count("id:report-detail-tab-news")).toBe(1);

  // Clear previous in-flight tasks first so we isolate the detail-view re-analysis lifecycle
  runningTaskList = [];
  await app.press("id:report-detail-reanalyze-menu");
  await app.waitFor("id:report-detail-reanalyze-menu-item-hot_theme");
  await app.press("id:report-detail-reanalyze-menu-item-hot_theme");
  await app.waitUntil(() => submittedPayloads.length === 5);
  expect(submittedPayloads[4].skills).toEqual(["hot_theme"]);
  await app.waitFor("id:report-detail-reanalyzing-banner");

  // Complete task-mf-5 -> prepend freshly generated report #799 -> detail view auto-switches to #799!
  fourDayReports.unshift({
    id: 799,
    query_id: "q-799",
    stock_code: "600519",
    stock_name: "贵州茅台",
    report_type: "detailed",
    trend_prediction: "消费板块情绪回暖",
    analysis_summary: "最新热点策略重跑结论：板块资金回流明显。",
    sentiment_score: 81,
    operation_advice: "加仓",
    current_price: 1525.0,
    change_pct: 1.5,
    skills: ["hot_theme"],
    created_at: `${todayIso}T11:30:00`,
  });
  detailById[799] = {
    meta: {
      query_id: "q-799",
      stock_code: "600519",
      stock_name: "贵州茅台",
      report_type: "detailed",
      current_price: 1525.0,
      change_pct: 1.5,
      skills: ["hot_theme"],
      created_at: `${todayIso}T11:30:00`,
    },
    summary: {
      analysis_summary: "最新热点策略重跑结论：板块资金回流明显。",
      operation_advice: "加仓",
      trend_prediction: "消费板块情绪回暖",
      sentiment_score: 81,
    },
    strategy: { ideal_buy: "1510.00", stop_loss: "1460.00" },
  };
  runningTaskList = runningTaskList.map((t) =>
    t.task_id === "task-mf-5" ? { ...t, status: "completed", progress: 100 } : t,
  );
  await app.waitFor("最新热点策略重跑结论：板块资金回流明显。");
});

test("running tasks support cancellation and wave progress never regresses on partial completion", async () => {
  const cancelledIds: string[] = [];
  let pollTasks: Array<{
    task_id: string;
    stock_code: string;
    stock_name: string;
    skills?: string[];
    status: string;
    progress: number;
    message: string;
  }> = [
    {
      task_id: "task-wave-1",
      stock_code: "600519",
      stock_name: "贵州茅台",
      skills: ["wyckoff_chan_dow"],
      status: "processing",
      progress: 95,
      message: "正在生成研报...",
    },
    {
      task_id: "task-wave-2",
      stock_code: "HK01810",
      stock_name: "小米集团-W",
      skills: ["bull_trend"],
      status: "processing",
      progress: 20,
      message: "拉取行情数据...",
    },
  ];

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 820,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/analysis/tasks*": () => ({
        status: 200,
        body: {
          total: pollTasks.length,
          pending: pollTasks.filter((t) => t.status === "pending").length,
          processing: pollTasks.filter((t) => t.status === "processing").length,
          tasks: pollTasks,
        },
      }),
      "POST */api/v1/analysis/tasks/*/cancel": (req) => {
        const match = req.url.match(/\/tasks\/([^/]+)\/cancel/);
        const tid = match ? decodeURIComponent(match[1]) : "";
        cancelledIds.push(tid);
        pollTasks = pollTasks.map((t) =>
          t.task_id === tid ? { ...t, status: "cancelled", message: "已取消分析" } : t,
        );
        return {
          status: 200,
          body: {
            task_id: tid,
            stock_code: "HK01810",
            status: "cancelled",
            progress: 20,
            message: "已取消分析",
          },
        };
      },
    },
  });

  // Initial wave: (95 + 20) / 2 = 58%
  await app.waitFor("id:global-task-pill");
  await app.waitFor("分析中 2 · 58%");

  // Task 1 finishes (100%) while Task 2 stays at 20% -> wave progress must rise to 60%, NEVER drop to 20%!
  pollTasks = [
    {
      ...pollTasks[0],
      status: "completed",
      progress: 100,
      message: "已复用 10 分钟内同策略研报",
    },
    pollTasks[1],
  ];

  // Wait for next poll cycle (~2.5s) to pick up task-wave-1 completion
  await app.waitFor("分析中 · 60%", { timeout: 6000 });

  // Open task popover: verify reused report note is displayed and cancel button cancels task-wave-2 cleanly
  await app.hover("id:global-task-pill");
  await app.waitFor("id:global-task-popover");
  expect(app.texts()).toContain("已复用 10 分钟内同策略研报");

  await app.waitFor("id:task-cancel-btn-task-wave-2");
  await app.press("id:task-cancel-btn-task-wave-2");
  await app.waitUntil(() => cancelledIds.includes("task-wave-2"));
  expect(cancelledIds).toEqual(["task-wave-2"]);

  // Cancelled task must never appear as a red failure banner
  await app.waitFor("id:task-cancel-btn-task-wave-2", { state: "gone" });
  expect(app.texts()).not.toContain("失败");

  // Verify unified 5-level canonical AI conclusion taxonomy & red/gray/green color mapping
  expect(normalizeCanonicalAdvice("强烈买入", 86)).toMatchObject({ label: "强烈买入", pillTone: "gain" });
  expect(normalizeCanonicalAdvice("买入", 70)).toMatchObject({ label: "买入", pillTone: "gain" });
  expect(normalizeCanonicalAdvice("分批低吸", 76)).toMatchObject({ label: "买入", pillTone: "gain" });
  expect(normalizeCanonicalAdvice("加仓", 84)).toMatchObject({ label: "强烈买入", pillTone: "gain" });
  expect(normalizeCanonicalAdvice("观望", 52)).toMatchObject({ label: "观望", pillTone: "neutral" });
  expect(normalizeCanonicalAdvice("持有", 58)).toMatchObject({ label: "观望", pillTone: "neutral" });
  expect(normalizeCanonicalAdvice("洗盘观察", 48)).toMatchObject({ label: "观望", pillTone: "neutral" });
  expect(normalizeCanonicalAdvice("不建议买入", 45)).toMatchObject({ label: "观望", pillTone: "neutral" });
  expect(normalizeCanonicalAdvice("减持", 35)).toMatchObject({ label: "减仓", pillTone: "loss" });
  expect(normalizeCanonicalAdvice("回避", 30)).toMatchObject({ label: "减仓", pillTone: "loss" });
  expect(normalizeCanonicalAdvice("卖出", 15)).toMatchObject({ label: "卖出", pillTone: "loss" });
  expect(normalizeCanonicalAdvice("清仓", 10)).toMatchObject({ label: "卖出", pillTone: "loss" });
});

test("Watchlist suppresses near-buy-point highlight when multi-framework consensus is bearish (1观3卖)", async () => {
  const todayIso = new Date().toISOString().slice(0, 10);
  const items = [
    {
      id: 43,
      query_id: "q-hk1810-4",
      stock_code: "HK01810",
      stock_name: "小米集团-W",
      report_type: "detailed",
      sentiment_score: 41,
      operation_advice: "观望",
      trend_prediction: "震荡偏弱",
      current_price: 25.68,
      change_pct: -3.89,
      skills: ["hot_theme"],
      created_at: `${todayIso}T17:23:18`,
    },
    {
      id: 42,
      query_id: "q-hk1810-3",
      stock_code: "HK01810",
      stock_name: "小米集团-W",
      report_type: "detailed",
      sentiment_score: 32,
      operation_advice: "减仓",
      trend_prediction: "空头排列",
      current_price: 25.68,
      change_pct: -3.89,
      skills: ["wyckoff_chan_dow"],
      created_at: `${todayIso}T17:22:54`,
    },
    {
      id: 41,
      query_id: "q-hk1810-2",
      stock_code: "HK01810",
      stock_name: "小米集团-W",
      report_type: "detailed",
      sentiment_score: 34,
      operation_advice: "减仓",
      trend_prediction: "空头排列",
      current_price: 25.68,
      change_pct: -3.89,
      skills: ["growth_quality"],
      created_at: `${todayIso}T17:22:42`,
    },
    {
      id: 40,
      query_id: "q-hk1810-1",
      stock_code: "HK01810",
      stock_name: "小米集团-W",
      report_type: "detailed",
      sentiment_score: 32,
      operation_advice: "减仓",
      trend_prediction: "空头排列",
      current_price: 25.68,
      change_pct: -3.89,
      skills: ["event_driven"],
      created_at: `${todayIso}T17:22:41`,
    },
  ];

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 820,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/portfolio/snapshot*": () => ({
        status: 200,
        body: {
          ...MOCK_SNAPSHOT,
          accounts: [
            {
              ...MOCK_SNAPSHOT.accounts[0],
              positions: [MOCK_SNAPSHOT.accounts[0].positions[0]], // only 300850 held; HK01810 is non-held
            },
          ],
        },
      }),
      "GET */api/v1/system/config*": () => ({
        status: 200,
        body: {
          config_version: "v-wl-bearish",
          items: [{ key: "STOCK_LIST", value: "HK01810,300850", raw_value_exists: true, is_masked: false }],
        },
      }),
      "GET */api/v1/stocks/HK01810/quote*": () => ({
        status: 200,
        body: { stock_code: "HK01810", stock_name: "小米集团-W", current_price: 25.68, change_percent: -3.89 },
      }),
      "GET */api/v1/stocks/300850/quote*": () => ({
        status: 200,
        body: { stock_code: "300850", stock_name: "新强联", current_price: 19.5, change_percent: 1.2 },
      }),
      "GET */api/v1/history/43*": () => ({
        status: 200,
        body: {
          meta: { id: 43, query_id: "q-hk1810-4", stock_code: "HK01810", stock_name: "小米集团-W", report_type: "detailed", created_at: `${todayIso}T17:23:18`, current_price: 25.68, change_pct: -3.89, skills: ["hot_theme"] },
          summary: { sentiment_score: 41, operation_advice: "观望", trend_prediction: "震荡偏弱", analysis_summary: "观望" },
          strategy: { ideal_buy: "理想入场位：25.38元附近（回踩今日低点支撑后轻仓试探）", stop_loss: "24.90", take_profit: "27.32" },
        },
      }),
      "GET */api/v1/history/42*": () => ({
        status: 200,
        body: {
          meta: { id: 42, query_id: "q-hk1810-3", stock_code: "HK01810", stock_name: "小米集团-W", report_type: "detailed", created_at: `${todayIso}T17:22:54`, current_price: 25.68, change_pct: -3.89, skills: ["wyckoff_chan_dow"] },
          summary: { sentiment_score: 32, operation_advice: "减仓", trend_prediction: "空头排列", analysis_summary: "减仓" },
          strategy: { ideal_buy: "理想入场位：暂不给出。需站稳26.67（MA5）后再评估", stop_loss: "25.38", take_profit: "26.67" },
        },
      }),
      "GET */api/v1/history*": (req: { url: string }) => {
        if (req.url.includes("/history/43")) {
          return {
            status: 200,
            body: {
              meta: { id: 43, query_id: "q-hk1810-4", stock_code: "HK01810", stock_name: "小米集团-W", report_type: "detailed", created_at: `${todayIso}T17:23:18`, current_price: 25.68, change_pct: -3.89, skills: ["hot_theme"] },
              summary: { sentiment_score: 41, operation_advice: "观望", trend_prediction: "震荡偏弱", analysis_summary: "观望" },
              strategy: { ideal_buy: "理想入场位：25.38元附近（回踩今日低点支撑后轻仓试探）", stop_loss: "24.90", take_profit: "27.32" },
            },
          };
        }
        if (req.url.includes("/history/42")) {
          return {
            status: 200,
            body: {
              meta: { id: 42, query_id: "q-hk1810-3", stock_code: "HK01810", stock_name: "小米集团-W", report_type: "detailed", created_at: `${todayIso}T17:22:54`, current_price: 25.68, change_pct: -3.89, skills: ["wyckoff_chan_dow"] },
              summary: { sentiment_score: 32, operation_advice: "减仓", trend_prediction: "空头排列", analysis_summary: "减仓" },
              strategy: { ideal_buy: "理想入场位：暂不给出。需站稳26.67（MA5）后再评估", stop_loss: "25.38", take_profit: "26.67" },
            },
          };
        }
        if (req.url.includes("/history/44")) {
          return {
            status: 200,
            body: {
              meta: { id: 44, query_id: "q-300850-1", stock_code: "300850", stock_name: "新强联", report_type: "detailed", created_at: `${todayIso}T17:24:00`, current_price: 19.5, change_pct: 1.2, skills: ["wyckoff_chan_dow"] },
              summary: { sentiment_score: 68, operation_advice: "买入", trend_prediction: "震荡偏多", analysis_summary: "沿均线企稳" },
              strategy: { ideal_buy: "19.20", stop_loss: "18.10", take_profit: "22.60" },
            },
          };
        }
        const fullItems = [
          ...items,
          {
            id: 44,
            query_id: "q-300850-1",
            stock_code: "300850",
            stock_name: "新强联",
            report_type: "detailed",
            trend_prediction: "震荡偏多",
            analysis_summary: "沿均线企稳",
            sentiment_score: 68,
            operation_advice: "买入",
            current_price: 19.5,
            change_pct: 1.2,
            skills: ["wyckoff_chan_dow"],
            created_at: `${todayIso}T17:24:00`,
          },
        ];
        return {
          status: 200,
          body: { total: fullItems.length, page: 1, limit: 100, items: fullItems },
        };
      },
    },
  });

  await app.waitFor("id:screening-subtab-bar");
  await app.press("自选 >> nth=0");
  await app.waitFor("小米集团-W");
  await app.waitFor("会诊偏空 · 暂不买入");
  await app.waitFor("止盈 22.60");

  const wlTexts = app.texts();
  expect(wlTexts).toContain("4视角 1观/3卖");
  expect(wlTexts).toContain("会诊偏空 · 暂不买入");
  expect(wlTexts).toContain("止盈 22.60");
  expect(wlTexts).toContain("止损 18.10");
  expect(wlTexts).not.toContain("19.20"); // held stock 300850 shows stop-loss/take-profit instead of buy point
  expect(wlTexts.some((t: string) => t.includes("接近买点"))).toBe(false);
  expect(wlTexts.some((t: string) => t.includes("已到买点"))).toBe(false);
  expect(wlTexts).not.toContain("25.38");
});

test("Report list right-click ContextMenu supports re-analyzing with force_refresh, market review re-run, and deleting single or multi-strategy reports", async () => {
  const todayDate = new Date().toISOString().slice(0, 10);
  const analyzePayloads: Array<Record<string, unknown>> = [];
  const marketReviewPayloads: Array<Record<string, unknown>> = [];
  const deletedRecordBatches: number[][] = [];

  let currentItems = [
    {
      id: 91,
      query_id: "q-mr-hk",
      stock_code: "MARKET",
      stock_name: "大盘复盘",
      report_type: "market_review",
      region: "hk",
      trend_prediction: "中性",
      analysis_summary: "主要指数平均涨跌幅 -0.29% · 信号分化，控制仓位并等待量价确认。",
      sentiment_score: 49,
      operation_advice: "需观察",
      current_price: null,
      change_pct: null,
      skills: null,
      created_at: `${todayDate}T17:19:00`,
    },
    {
      id: 92,
      query_id: "q-600519",
      stock_code: "600519",
      stock_name: "贵州茅台",
      report_type: "detailed",
      trend_prediction: "震荡",
      analysis_summary: "高位箱体整理",
      sentiment_score: 62,
      operation_advice: "观望",
      current_price: 1465.5,
      change_pct: 0.4,
      skills: ["wyckoff_chan_dow"],
      created_at: `${todayDate}T16:10:00`,
    },
    {
      id: 93,
      query_id: "q-688235-1",
      stock_code: "688235",
      stock_name: "百济神州",
      report_type: "detailed",
      trend_prediction: "震荡",
      analysis_summary: "威科夫区间震荡",
      sentiment_score: 52,
      operation_advice: "观望",
      current_price: 182.0,
      change_pct: -0.5,
      skills: ["wyckoff_chan_dow"],
      created_at: `${todayDate}T15:30:00`,
    },
    {
      id: 94,
      query_id: "q-688235-2",
      stock_code: "688235",
      stock_name: "百济神州",
      report_type: "detailed",
      trend_prediction: "震荡",
      analysis_summary: "估值合理等待催化",
      sentiment_score: 55,
      operation_advice: "观望",
      current_price: 182.0,
      change_pct: -0.5,
      skills: ["growth_quality"],
      created_at: `${todayDate}T15:29:00`,
    },
  ];

  const app = await open("./App.tsx", {
    platform: "web",
    width: 1280,
    height: 900,
    colorScheme: "dark",
    network: {
      ...NETWORK_STUBS,
      "GET */api/v1/history*": () => ({
        status: 200,
        body: {
          total: currentItems.length,
          page: 1,
          limit: 100,
          items: currentItems,
        },
      }),
      "POST */api/v1/analysis/analyze*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as Record<string, unknown>;
        analyzePayloads.push(parsed);
        return {
          status: 202,
          body: { task_id: `task-re-${analyzePayloads.length}`, status: "pending", message: "accepted" },
        };
      },
      "POST */api/v1/analysis/market-review*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as Record<string, unknown>;
        marketReviewPayloads.push(parsed);
        return {
          status: 202,
          body: { task_id: "task-mr-re-1", region: parsed.region || "cn", status: "accepted" },
        };
      },
      "DELETE */api/v1/history*": (req) => {
        const parsed = JSON.parse(req.body || "{}") as { record_ids?: number[] };
        const ids = parsed.record_ids || [];
        deletedRecordBatches.push(ids);
        currentItems = currentItems.filter((it) => !ids.includes(it.id));
        return {
          status: 200,
          body: { deleted: ids.length },
        };
      },
    },
  });

  await app.waitFor("观星投研");
  await app.press("报告 >> nth=0");
  await app.waitFor("id:report-row-92");
  expect(app.texts()).toContain("共 4 份");

  // 1. Right-click single stock report -> 重新分析 › -> select strategy sends force_refresh: true
  await app.rightClick("id:report-row-92");
  await app.waitFor("id:report-ctx-reanalyze-92");
  await app.hover("id:report-ctx-reanalyze-92");
  await app.waitFor("id:report-ctx-skill-growth_quality-92");
  expect(app.texts()).toContain("当前"); // marks wyckoff_chan_dow as current strategy
  await app.press("id:report-ctx-skill-growth_quality-92");
  await app.waitFor("已使用「成长质量」开始分析 贵州茅台（600519），可在顶栏任务胶囊查看进度。");
  expect(analyzePayloads.length).toBe(1);
  expect(analyzePayloads[0].stock_code).toBe("600519");
  expect(analyzePayloads[0].skills).toEqual(["growth_quality"]);
  expect(analyzePayloads[0].force_refresh).toBe(true);

  // 2. Right-click market_review row -> 重新复盘 triggers market-review with region: "hk"
  await app.rightClick("id:report-row-91");
  await app.waitFor("id:report-ctx-reanalyze-market-91");
  await app.press("id:report-ctx-reanalyze-market-91");
  await app.waitFor("已提交港股大盘复盘任务，可在顶栏任务胶囊查看进度。");
  expect(marketReviewPayloads.length).toBe(1);
  expect(marketReviewPayloads[0].region).toBe("hk");

  // 3. Right-click single stock report -> 删除报告 removes row 92 immediately
  await app.rightClick("id:report-row-92");
  await app.waitFor("id:report-ctx-delete-92");
  await app.press("id:report-ctx-delete-92");
  await app.waitFor("已删除 贵州茅台（600519） 的报告。");
  expect(deletedRecordBatches[0]).toEqual([92]);
  expect(app.count("id:report-row-92")).toBe(0);
  expect(app.texts()).toContain("共 3 份");

  // 4. Right-click multi-strategy consultation row -> 删除单份策略 › deletes 1 strategy, or 删除报告 deletes entire group
  const groupKey = `688235-${todayDate}`;
  await app.rightClick(`id:report-group-${groupKey}`);
  await app.waitFor(`id:report-ctx-delete-${groupKey}`);
  expect(app.texts()).toContain("共 2 份");
  await app.press(`id:report-ctx-delete-${groupKey}`);
  await app.waitFor("已删除 百济神州（688235） 共 2 份报告。");
  expect(deletedRecordBatches[1].sort((a, b) => a - b)).toEqual([93, 94]);
  expect(app.count(`id:report-group-${groupKey}`)).toBe(0);
  expect(app.texts()).toContain("共 1 份");
});
