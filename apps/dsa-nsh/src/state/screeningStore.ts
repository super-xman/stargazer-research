import { computed, signal, Storage } from "nsh";
import { ApiError } from "../api/client";
import {
  dsaApi,
  type ScreeningCandidateItem,
  type ScreeningCustomChip,
  type ScreeningCustomSpec,
  type ScreeningExplanationItem,
  type ScreeningHotspotDetail,
  type ScreeningHotspotItem,
  type ScreeningHotspotRouteItem,
  type ScreeningHotspotStock,
  type ScreeningHotspotsResponse,
  type ScreeningRunSummary,
  type ScreeningScreenResponse,
  type ScreeningStrategyItem,
  type ScreeningTaskStatus,
} from "../api/dsa";
import {
  activeTab,
  flatPositions,
  normalizeStockSymbolKey,
  refreshScheduledStockList,
  scheduledStockList,
  showNotice,
  trackSubmittedTask,
} from "./appStore";

const SCREENING_VARIANT_SEED_KEY = "dsa.screening.variantSeed.v1";
const SCREENING_PERSISTED_TASK_KEY = "dsa.screening.activeTask.v1";
const SCREENING_POLL_INTERVAL_MS = 2000;
export const DEFAULT_SCREENING_MAX_RESULTS = 3;
export const MIN_SCREENING_MAX_RESULTS = 1;
export const MAX_SCREENING_MAX_RESULTS = 20;

export interface PresetHardFilterSpec {
  excludeSt: boolean;
  peMin?: number;
  peMax?: number;
  pbMin?: number;
  pbMax?: number;
  marketCapMinYi?: number;
  marketCapMaxYi?: number;
  amountMinWan?: number;
  turnoverMin?: number;
  volumeRatioMin?: number;
  changePctMin?: number;
  changePctMax?: number;
  requireMaBullish?: boolean;
  requirePriceAboveMa20?: boolean;
  pullbackMa20Min?: number;
  pullbackMa20Max?: number;
  breakout20d?: boolean;
  drawdown20dMin?: number;
}

export interface CuratedScreeningPreset {
  id: string;
  name: string;
  badge: string;
  subtitle: string;
  coreSkillId: string;
  defaultHardFilters: string[];
  filterSpec: PresetHardFilterSpec;
}

/**
 * 4 orthogonal stock screening strategies (supporting multi-select condition intersection):
 * - 低估价值 (dual_low)         -> 成长质量 (growth_quality)
 * - 缩量回踩 (shrink_pullback)  -> 威科夫·缠论·道氏 (wyckoff_chan_dow)
 * - 放量突破 (volume_breakout)  -> 热点与情绪 (hot_theme)
 * - 超跌反转 (oversold_reversal)-> 事件与预期差 (event_driven)
 */
export const CURATED_SCREENING_PRESETS: ReadonlyArray<CuratedScreeningPreset> = [
  {
    id: "dual_low",
    name: "低估价值",
    badge: "防守底仓",
    subtitle: "低 PE + 低 PB 估值安全垫",
    coreSkillId: "growth_quality",
    defaultHardFilters: ["剔除 ST", "0 < PE ≤ 15", "0 < PB ≤ 2", "市值 50~3000亿", "成交额 ≥ 5000万"],
    filterSpec: {
      excludeSt: true,
      peMin: 0,
      peMax: 15,
      pbMin: 0,
      pbMax: 2,
      marketCapMinYi: 50,
      marketCapMaxYi: 3000,
      amountMinWan: 5000,
      changePctMin: -4.5,
      changePctMax: 4.5,
    },
  },
  {
    id: "shrink_pullback",
    name: "缩量回踩",
    badge: "右侧低吸",
    subtitle: "多头排列回踩 MA20 支撑",
    coreSkillId: "wyckoff_chan_dow",
    defaultHardFilters: ["剔除 ST", "均线多头排列", "收盘站上 MA20", "偏离 MA20 -2% ~ 8%", "20日回撤 ≥ -12%"],
    filterSpec: {
      excludeSt: true,
      amountMinWan: 8000,
      turnoverMin: 1,
      requireMaBullish: true,
      requirePriceAboveMa20: true,
      pullbackMa20Min: -2,
      pullbackMa20Max: 8,
      drawdown20dMin: -12,
    },
  },
  {
    id: "volume_breakout",
    name: "放量突破",
    badge: "主升启动",
    subtitle: "横盘蓄势后放量过前高",
    coreSkillId: "hot_theme",
    defaultHardFilters: ["剔除 ST", "突破近20日高点", "收盘站上 MA20", "换手 ≥ 3%", "量比 ≥ 2"],
    filterSpec: {
      excludeSt: true,
      amountMinWan: 10000,
      turnoverMin: 3,
      volumeRatioMin: 2,
      changePctMin: 2,
      changePctMax: 9.9,
      requirePriceAboveMa20: true,
      breakout20d: true,
    },
  },
  {
    id: "oversold_reversal",
    name: "超跌反转",
    badge: "左侧修复",
    subtitle: "急跌错杀后的赔率观察",
    coreSkillId: "event_driven",
    defaultHardFilters: ["剔除 ST", "当日涨跌 -8% ~ -1%", "成交额 ≥ 8000万", "换手 ≥ 1%", "0 < PE ≤ 80"],
    filterSpec: {
      excludeSt: true,
      amountMinWan: 8000,
      turnoverMin: 1,
      changePctMin: -8,
      changePctMax: -1,
      peMin: 0,
      peMax: 80,
      pbMin: 0,
      pbMax: 8,
    },
  },
];

const PRESET_ORDER_INDEX = new Map(
  CURATED_SCREENING_PRESETS.map((p, idx) => [p.id, idx]),
);

const LEGACY_STRATEGY_NAME_MAP: Record<string, string> = {
  dual_low: "低估价值",
  shrink_pullback: "缩量回踩",
  volume_breakout: "放量突破",
  oversold_reversal: "超跌反转",
  quality_value: "稳健价值",
  blue_chip_income: "蓝筹收益质量",
  low_volatility_quality: "低波质量",
  momentum_quality: "趋势质量",
  balanced_alpha: "均衡多因子",
  capital_heat: "资金热度",
  custom: "自定义策略",
};

const LEGACY_STRATEGY_CORE_SKILL_MAP: Record<string, string> = {
  dual_low: "growth_quality",
  quality_value: "growth_quality",
  blue_chip_income: "growth_quality",
  low_volatility_quality: "growth_quality",
  shrink_pullback: "wyckoff_chan_dow",
  momentum_quality: "wyckoff_chan_dow",
  balanced_alpha: "wyckoff_chan_dow",
  volume_breakout: "hot_theme",
  capital_heat: "hot_theme",
  oversold_reversal: "event_driven",
};

export interface CandidateSnapshotMetrics {
  pe: number | null;
  pb: number | null;
  marketCap: number | null;
  turnoverRate: number | null;
  volumeRatio: number | null;
  concepts: string;
}

export interface PosthocCandidateEval {
  code: string;
  entryPrice: number;
  latestPrice: number;
  returnPct: number;
}

export interface RunPosthocSummary {
  runId: string;
  evaluatedCount: number;
  totalCount: number;
  winCount: number;
  lossCount: number;
  flatCount: number;
  winRatePct: number | null;
  avgReturnPct: number | null;
  bestName: string | null;
  bestReturnPct: number | null;
}

interface PersistedScreeningContext {
  taskId: string;
  runId?: string;
  market: string;
  strategy: string;
  maxResults: number;
  maxResultsV2?: boolean;
  customSpec?: ScreeningCustomSpec | null;
}

interface CachedSessionResult {
  result: ScreeningScreenResponse;
  createdAt: string | null;
  isPersistedRestore: boolean;
}

let sessionVariantSeed = "";
let screeningInitialized = false;
let silentHotspotRefreshAttempted = false;
let mainRunRestoreSeq = 0;
let historyModalRequestSeq = 0;
let hotspotDetailRequestSeq = 0;
let mainPosthocEvalSeq = 0;
let modalPosthocEvalSeq = 0;
let activePollTimer: ReturnType<typeof setTimeout> | null = null;
let activePollSeq = 0;
let pendingSubmitSignature = "";
const hotspotDetailsCache: Record<string, ScreeningHotspotDetail> = {};
const sessionResultCache = new Map<string, CachedSessionResult>();

// ================= Strategy Expression Helpers =================

export function parseStrategyExpression(
  expr: string | null | undefined,
  allowEmpty = false,
): string[] {
  const parts = String(expr || "")
    .split(/[+,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const unique = Array.from(new Set(parts));
  const validPresets = unique.filter((id) => PRESET_ORDER_INDEX.has(id));
  if (validPresets.length > 0) {
    validPresets.sort(
      (a, b) => (PRESET_ORDER_INDEX.get(a) ?? 99) - (PRESET_ORDER_INDEX.get(b) ?? 99),
    );
    return validPresets;
  }
  return allowEmpty ? [] : [CURATED_SCREENING_PRESETS[0].id];
}

function formatWanThresholdLabel(wan: number): string {
  if (wan >= 10_000) {
    const yi = wan / 10_000;
    return `${Number.isInteger(yi) ? yi : yi.toFixed(1)}亿`;
  }
  return `${wan}万`;
}

function specFromCustomHardFilters(
  hfRaw: Record<string, unknown> | undefined,
): PresetHardFilterSpec | null {
  if (!hfRaw || typeof hfRaw !== "object") return null;
  const num = (key: string): number | undefined => {
    const v = hfRaw[key];
    if (v == null || v === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const mvMin = num("market_cap_min");
  const mvMax = num("market_cap_max");
  const amtMin = num("amount_min");
  return {
    excludeSt: hfRaw.exclude_st !== false,
    peMin: num("pe_ttm_min"),
    peMax: num("pe_ttm_max"),
    pbMin: num("pb_min"),
    pbMax: num("pb_max"),
    marketCapMinYi: mvMin != null ? mvMin / 1e8 : undefined,
    marketCapMaxYi: mvMax != null ? mvMax / 1e8 : undefined,
    amountMinWan: amtMin != null ? amtMin / 1e4 : undefined,
    turnoverMin: num("turnover_rate_min"),
    volumeRatioMin: num("volume_ratio_min"),
    changePctMin: num("change_pct_min"),
    changePctMax: num("change_pct_max"),
    requireMaBullish: Boolean(hfRaw.require_ma_bullish),
    requirePriceAboveMa20: Boolean(hfRaw.require_price_above_ma20),
    pullbackMa20Min: num("pullback_to_ma20_pct_min"),
    pullbackMa20Max: num("pullback_to_ma20_pct_max"),
    breakout20d: num("breakout_20d_pct_min") != null,
    drawdown20dMin: num("max_drawdown_20d_pct_min"),
  };
}

// ================= Reactive State =================

export const screeningStatusState = signal<"idle" | "loading" | "ready" | "error">("idle");
export const screeningStatusError = signal<string>("");
export const screeningEnabled = signal<boolean>(false);
export const screeningAvailable = signal<boolean>(false);
export const screeningEnabling = signal<boolean>(false);

export const screeningMarket = signal<string>("cn");
export const screeningSelectedStrategies = signal<string[]>(["dual_low"]);
export const screeningCustomInput = signal<string>("");
export const screeningCustomSpec = signal<ScreeningCustomSpec | null>(null);
export const screeningParsingCustom = signal<boolean>(false);
export const screeningCustomParseError = signal<string>("");

export const hasActiveCustomStrategy = computed<boolean>(() =>
  Boolean(screeningCustomSpec() || screeningCustomInput().trim()),
);

export const screeningStrategy = computed<string>(() => {
  const joined = screeningSelectedStrategies().join("+");
  if (joined) return joined;
  if (hasActiveCustomStrategy()) return "custom";
  return "";
});
export const screeningMaxResults = signal<number>(DEFAULT_SCREENING_MAX_RESULTS);

export const screeningDisplayedSignature = signal<string | null>(null);
export const screeningDisplayedCreatedAt = signal<string | null>(null);
export const screeningIsPersistedRestore = signal<boolean>(false);

export function computeDraftSignature(
  market: string,
  selectedIds: string[],
  customSpec: ScreeningCustomSpec | null,
  customInputText: string,
  maxResults: number,
): string {
  const cleanCustomInput = customInputText.trim();
  const customPart = customSpec
    ? `${customSpec.query}::${(customSpec.chips || []).map((c) => c.id).join(",")}`
    : cleanCustomInput
      ? `unparsed::${cleanCustomInput}`
      : "";
  const unparsedDirty =
    customSpec && cleanCustomInput && cleanCustomInput !== customSpec.query
      ? `|dirty::${cleanCustomInput}`
      : "";
  return `${market}|${selectedIds.join("+")}|${customPart}${unparsedDirty}|${maxResults}`;
}

export const currentDraftSignature = computed<string>(() =>
  computeDraftSignature(
    screeningMarket(),
    screeningSelectedStrategies(),
    screeningCustomSpec(),
    screeningCustomInput(),
    screeningMaxResults(),
  ),
);

export const screeningStrategies = signal<ScreeningStrategyItem[]>([]);
export const screeningLoadingStrategies = signal<boolean>(false);
export const screeningStrategyError = signal<string>("");

export const screeningRunning = signal<boolean>(false);
export const screeningActiveTaskId = signal<string | null>(null);
export const screeningTaskProgress = signal<number>(0);
export const screeningTaskMessage = signal<string>("");
export const screeningError = signal<string>("");

export const screeningMeta = signal<ScreeningScreenResponse | null>(null);

export const isDisplayedResultOutdated = computed<boolean>(() => {
  if (!screeningMeta()) return false;
  const dispSig = screeningDisplayedSignature();
  if (!dispSig) return false;
  return dispSig !== currentDraftSignature();
});
export const screeningCandidates = signal<ScreeningCandidateItem[]>([]);
export const screeningExpandedCode = signal<string | null>(null);
export const screeningPromotingWatchlist = signal<boolean>(false);
export const screeningAnalyzingBatch = signal<boolean>(false);
export const screeningMutatingWatchlistCode = signal<string | null>(null);
export const screeningCreatingAlertCode = signal<string | null>(null);
export const screeningAlertedCodes = signal<Record<string, number>>({});

// Main-page Post-hoc Performance State
export const screeningEvaluatingPosthoc = signal<boolean>(false);
export const screeningPosthocByCode = signal<Record<string, PosthocCandidateEval>>({});
export const screeningRunPosthocMap = signal<Record<string, RunPosthocSummary>>({});

// Market Hotspots Radar State
export const screeningHotspots = signal<ScreeningHotspotItem[]>([]);
export const screeningHotspotsUpdatedAt = signal<string | null>(null);
export const screeningLoadingHotspots = signal<boolean>(false);
export const screeningHotspotError = signal<string>("");
export const screeningSelectedTopic = signal<string | null>(null);
export const screeningHotspotDetail = signal<ScreeningHotspotDetail | null>(null);
export const screeningLoadingHotspotDetail = signal<boolean>(false);
export const screeningSearchingHotspotNews = signal<boolean>(false);
export const screeningHotspotDetailError = signal<string>("");
export const screeningHotspotDegradedOpen = signal<boolean>(false);

// History Runs + Isolated History Modal State
export const screeningHistoryRuns = signal<ScreeningRunSummary[]>([]);
export const screeningLoadingHistory = signal<boolean>(false);
export const screeningHistoryError = signal<string>("");

export const screeningHistoryModalOpen = signal<boolean>(false);
export const historyModalSelectedRunId = signal<string | null>(null);
export const historyModalDetail = signal<ScreeningScreenResponse | null>(null);
export const historyModalLoadingDetail = signal<boolean>(false);
export const historyModalDetailError = signal<string>("");
export const historyModalExpandedCode = signal<string | null>(null);
export const historyModalEvaluatingPosthoc = signal<boolean>(false);
export const historyModalPosthocByCode = signal<Record<string, PosthocCandidateEval>>({});

// ================= Curated 4-Strategy Resolution & Intersection =================

export function resolveRecommendedCoreSkills(strategyExpr?: string): string[] {
  const raw = strategyExpr ?? screeningStrategy();
  const ids = String(raw || "")
    .split(/[+,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const skills = Array.from(
    new Set(ids.map((id) => LEGACY_STRATEGY_CORE_SKILL_MAP[id]).filter(Boolean)),
  );
  return skills.length > 0 ? skills : ["wyckoff_chan_dow"];
}

export function resolveRecommendedCoreSkill(
  strategyIdOrObj?: string | ScreeningStrategyItem,
): string {
  const expr =
    typeof strategyIdOrObj === "string"
      ? strategyIdOrObj
      : strategyIdOrObj?.id || screeningStrategy();
  return resolveRecommendedCoreSkills(expr)[0];
}

export function getStrategyHardFilterBadges(
  strategyId: string,
  backendObj?: ScreeningStrategyItem,
): string[] {
  if (backendObj?.hard_filter_badges && backendObj.hard_filter_badges.length > 0) {
    return backendObj.hard_filter_badges;
  }
  const preset = CURATED_SCREENING_PRESETS.find((p) => p.id === strategyId);
  if (preset) return preset.defaultHardFilters;
  return ["剔除 ST", "多因子综合评分"];
}

export function computeIntersectedHardFilters(
  selectedIds: string[],
  cards: CuratedStrategyCardItem[],
  customSpec?: ScreeningCustomSpec | null,
): {
  badges: string[];
  customChips: ScreeningCustomChip[];
  conflictMessage: string | null;
} {
  const picked = cards.filter((c) => selectedIds.includes(c.id));
  const customChips = customSpec?.chips || [];
  const customFilterSpec = customSpec
    ? specFromCustomHardFilters(customSpec.hard_filters)
    : null;

  if (picked.length === 0 && !customFilterSpec) {
    return {
      badges: [],
      customChips: [],
      conflictMessage: null,
    };
  }
  if (picked.length === 1 && !customFilterSpec) {
    return {
      badges: picked[0].hardFilterBadges,
      customChips: [],
      conflictMessage: null,
    };
  }
  if (picked.length === 0 && customFilterSpec) {
    // Pure custom mode: customChips themselves are the removable badges
    const peMin = customFilterSpec.peMin ?? null;
    const peMax = customFilterSpec.peMax ?? null;
    const pbMin = customFilterSpec.pbMin ?? null;
    const pbMax = customFilterSpec.pbMax ?? null;
    const chgMin = customFilterSpec.changePctMin ?? null;
    const chgMax = customFilterSpec.changePctMax ?? null;
    let conflictMessage: string | null = null;
    if (chgMin != null && chgMax != null && chgMin > chgMax) {
      conflictMessage = `条件互斥：当日涨跌要求 ≥ ${chgMin}% 与 ≤ ${chgMax}% 无交集`;
    } else if (peMin != null && peMax != null && peMin > peMax) {
      conflictMessage = `条件互斥：PE 上下界无交集`;
    } else if (pbMin != null && pbMax != null && pbMin > pbMax) {
      conflictMessage = `条件互斥：PB 上下界无交集`;
    }
    return { badges: [], customChips, conflictMessage };
  }

  const specs: PresetHardFilterSpec[] = [
    ...picked.map((p) => p.filterSpec),
    ...(customFilterSpec ? [customFilterSpec] : []),
  ];
  const maxOf = (vals: Array<number | undefined>): number | null => {
    const nums = vals.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    return nums.length > 0 ? Math.max(...nums) : null;
  };
  const minOf = (vals: Array<number | undefined>): number | null => {
    const nums = vals.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    return nums.length > 0 ? Math.min(...nums) : null;
  };

  const excludeSt = specs.some((s) => s.excludeSt);
  const peMin = maxOf(specs.map((s) => s.peMin));
  const peMax = minOf(specs.map((s) => s.peMax));
  const pbMin = maxOf(specs.map((s) => s.pbMin));
  const pbMax = minOf(specs.map((s) => s.pbMax));
  const mvMin = maxOf(specs.map((s) => s.marketCapMinYi));
  const mvMax = minOf(specs.map((s) => s.marketCapMaxYi));
  const amtMin = maxOf(specs.map((s) => s.amountMinWan));
  const trMin = maxOf(specs.map((s) => s.turnoverMin));
  const vrMin = maxOf(specs.map((s) => s.volumeRatioMin));
  const chgMin = maxOf(specs.map((s) => s.changePctMin));
  const chgMax = minOf(specs.map((s) => s.changePctMax));
  const maBullish = specs.some((s) => Boolean(s.requireMaBullish));
  const aboveMa20 = specs.some((s) => Boolean(s.requirePriceAboveMa20));
  const pbMa20Min = maxOf(specs.map((s) => s.pullbackMa20Min));
  const pbMa20Max = minOf(specs.map((s) => s.pullbackMa20Max));
  const breakout20d = specs.some((s) => Boolean(s.breakout20d));
  const ddMin = maxOf(specs.map((s) => s.drawdown20dMin));

  let conflictMessage: string | null = null;
  if (chgMin != null && chgMax != null && chgMin > chgMax) {
    conflictMessage = `条件互斥：当日涨跌要求 ≥ ${chgMin}% 与 ≤ ${chgMax}% 无交集`;
  } else if (peMin != null && peMax != null && peMin > peMax) {
    conflictMessage = `条件互斥：PE 上下界无交集`;
  } else if (pbMin != null && pbMax != null && pbMin > pbMax) {
    conflictMessage = `条件互斥：PB 上下界无交集`;
  } else if (mvMin != null && mvMax != null && mvMin > mvMax) {
    conflictMessage = `条件互斥：市值要求 ≥ ${mvMin}亿 与 ≤ ${mvMax}亿 无交集`;
  }

  const badges: string[] = [];
  if (excludeSt) badges.push("剔除 ST");
  if (peMin != null && peMax != null && peMin <= peMax) {
    badges.push(`${peMin} < PE ≤ ${peMax}`);
  } else if (peMax != null) {
    badges.push(`PE ≤ ${peMax}`);
  }
  if (pbMin != null && pbMax != null && pbMin <= pbMax) {
    badges.push(`${pbMin} < PB ≤ ${pbMax}`);
  } else if (pbMax != null) {
    badges.push(`PB ≤ ${pbMax}`);
  }
  if (mvMin != null && mvMax != null && mvMin <= mvMax) {
    badges.push(`市值 ${mvMin}~${mvMax}亿`);
  } else if (mvMin != null) {
    badges.push(`市值 ≥ ${mvMin}亿`);
  } else if (mvMax != null) {
    badges.push(`市值 ≤ ${mvMax}亿`);
  }
  if (maBullish) badges.push("均线多头排列");
  if (aboveMa20) badges.push("收盘站上 MA20");
  if (breakout20d) badges.push("突破近20日高点");
  if (pbMa20Min != null && pbMa20Max != null && pbMa20Min <= pbMa20Max) {
    badges.push(`偏离 MA20 ${pbMa20Min}% ~ ${pbMa20Max}%`);
  }
  if (chgMin != null && chgMax != null && chgMin <= chgMax) {
    badges.push(`当日涨跌 ${chgMin}% ~ ${chgMax}%`);
  }
  if (amtMin != null) {
    badges.push(`成交额 ≥ ${formatWanThresholdLabel(amtMin)}`);
  }
  if (trMin != null) {
    badges.push(`换手 ≥ ${trMin}%`);
  }
  if (vrMin != null) {
    badges.push(`量比 ≥ ${vrMin}`);
  }
  if (ddMin != null) {
    badges.push(`20日回撤 ≥ ${ddMin}%`);
  }
  return { badges: badges.slice(0, 12), customChips, conflictMessage };
}

// ================= Computed Selectors =================

export const isScreeningReady = computed<boolean>(
  () =>
    screeningStatusState() === "ready" &&
    screeningEnabled() &&
    screeningAvailable(),
);

export interface CuratedStrategyCardItem extends CuratedScreeningPreset {
  hardFilterBadges: string[];
}

export const curatedScreeningStrategies = computed<CuratedStrategyCardItem[]>(() => {
  const backendMap = new Map(screeningStrategies().map((s) => [s.id, s]));
  return CURATED_SCREENING_PRESETS.map((preset) => {
    const backend = backendMap.get(preset.id);
    return {
      ...preset,
      hardFilterBadges: getStrategyHardFilterBadges(preset.id, backend),
    };
  });
});

export const intersectedStrategyRules = computed<{
  badges: string[];
  customChips: ScreeningCustomChip[];
  conflictMessage: string | null;
}>(() =>
  computeIntersectedHardFilters(
    screeningSelectedStrategies(),
    curatedScreeningStrategies(),
    screeningCustomSpec(),
  ),
);

export const availableScreeningMarkets = computed<Array<{ id: string; label: string }>>(() => {
  const ids = new Set<string>(["cn"]);
  for (const s of screeningStrategies()) {
    for (const m of s.market_scope || []) {
      const clean = (m || "").trim().toLowerCase();
      if (clean) ids.add(clean);
    }
  }
  return Array.from(ids).map((id) => ({
    id,
    label: formatScreeningMarketLabel(id),
  }));
});

export const heldSymbolSet = computed<Set<string>>(() => {
  const s = new Set<string>();
  for (const pos of flatPositions()) {
    if (Number(pos.quantity) > 0) {
      const k = normalizeStockSymbolKey(pos.symbol);
      if (k) s.add(k);
    }
  }
  return s;
});

export const watchlistSymbolSet = computed<Set<string>>(() => {
  const s = new Set<string>();
  for (const code of scheduledStockList()) {
    const k = normalizeStockSymbolKey(code);
    if (k) s.add(k);
  }
  return s;
});

export const currentRunPosthocSummary = computed<RunPosthocSummary | null>(() => {
  const runId = screeningMeta()?.run_id;
  if (!runId) return null;
  return screeningRunPosthocMap()[runId] || null;
});

export const historyModalPosthocSummary = computed<RunPosthocSummary | null>(() => {
  const runId = historyModalSelectedRunId();
  if (!runId) return null;
  return screeningRunPosthocMap()[runId] || null;
});

// ================= Formatting & Human-Readable Helpers =================

export const SCREENING_FACTOR_LABELS: Record<string, string> = {
  value: "估值",
  liquidity: "流动性",
  momentum: "动量",
  reversal: "反转",
  activity: "活跃度",
  stability: "稳定性",
  size: "规模",
  themeHeat: "题材热度",
  theme_heat: "题材热度",
  topicAlignment: "题材匹配",
  topic_alignment: "题材匹配",
};

const PROVENANCE_SOURCE_LABELS: Record<string, string> = {
  announcement: "公司公告实证",
  events: "公告事件实证",
  news: "新闻资讯催化",
  quote: "实时行情实证",
  scorer: "量价因子实证",
  snapshot: "盘面快照实证",
  daily: "日K技术面实证",
  screening: "多因子筛选实证",
  llm: "AI 逻辑推演",
  legacy_result: "历史归档摘要",
};

const HOTSPOT_STAGE_MAP: Record<string, string> = {
  accelerating: "加速主升",
  cooling: "降温退潮",
  diverging: "分歧放量",
  initial: "初次异动",
  persistent_hot: "确认扩散",
  warming: "确认扩散",
  weakening: "降温退潮",
};

const HOTSPOT_ROLE_MAP: Record<string, string> = {
  core_leader: "核心龙头",
  leader: "核心龙头",
  follower: "助攻",
  secondary: "补涨",
  laggard: "掉队",
};

const HOTSPOT_QUALITY_MAP: Record<string, string> = {
  available: "实时完整",
  partial: "部分可用",
  stale: "历史缓存",
  failed: "暂不可用",
};

const HOTSPOT_MISSING_FIELD_MAP: Record<string, string> = {
  canonical_topic: "标准题材",
  hotspot_constituents: "概念股列表",
  leader_stocks: "核心股",
  live_stocks: "实时概念股行情",
  route: "发酵路径",
  source: "数据来源",
  stocks: "概念股列表",
  timeline: "发酵时间线",
};

const KNOWN_SNAPSHOT_SOURCES = new Set([
  "tushare",
  "tencent",
  "sina",
  "efinance",
  "akshare_em",
  "em_datacenter",
  "baostock",
]);

const DAILY_FILTER_LABEL_MAP: Record<string, string> = {
  require_ma_bullish: "均线多头排列",
  require_price_above_ma20: "收盘站上 MA20",
  signal_score_min: "趋势信号分",
  macd_status_whitelist: "MACD 状态",
  rsi_status_whitelist: "RSI 区间",
  breakout_20d_pct_min: "20日高点突破度",
  breakout_20d_pct_max: "20日高点突破度",
  range_20d_pct_max: "20日振幅",
  volume_ratio_20d_min: "20日量比",
  volume_ratio_20d_max: "20日量比",
  body_pct_min: "K线实体涨幅",
  body_pct_max: "K线实体涨幅",
  pullback_to_ma20_pct_min: "MA20 回踩幅度",
  pullback_to_ma20_pct_max: "MA20 回踩幅度",
  consolidation_days_20d_min: "突破前横盘天数",
  consolidation_days_20d_max: "突破前横盘天数",
  change_60d_min: "60日涨跌幅",
  change_60d_max: "60日涨跌幅",
  volatility_20d_pct_min: "20日波动率",
  volatility_20d_pct_max: "20日波动率",
  max_drawdown_20d_pct_min: "20日最大回撤",
  max_drawdown_20d_pct_max: "20日最大回撤",
  atr_20_pct_min: "20日 ATR",
  atr_20_pct_max: "20日 ATR",
};

function formatDailyRejectionSummary(rawDetail: string): string {
  const parts = rawDetail
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const m = item.match(/^([a-z0-9_]+)\s+removed\s+(\d+)\s+\((\d+)->(\d+)\)$/i);
      if (!m) return item;
      const label = DAILY_FILTER_LABEL_MAP[m[1]] || m[1];
      return `${label} 淘汰 ${m[2]} 只（${m[3]}→${m[4]}）`;
    });
  return parts.length > 0 ? `日线硬过滤淘汰明细：${parts.join("；")}` : "";
}

function readFiniteNum(obj: Record<string, unknown>, ...keys: string[]): number | null {
  for (const k of keys) {
    const val = obj[k];
    if (val != null && val !== "") {
      const n = Number(val);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

export function extractCandidateSnapshotMetrics(
  cand: ScreeningCandidateItem,
): CandidateSnapshotMetrics {
  const raw = (cand.raw || {}) as Record<string, unknown>;
  const top = cand as unknown as Record<string, unknown>;
  const pe = readFiniteNum(raw, "pe_ratio", "pe_ttm", "pe") ?? readFiniteNum(top, "pe_ratio", "pe_ttm");
  const pb = readFiniteNum(raw, "pb_ratio", "pb") ?? readFiniteNum(top, "pb_ratio", "pb");
  const marketCap =
    readFiniteNum(raw, "total_mv", "market_cap") ??
    readFiniteNum(top, "total_mv", "market_cap");
  const turnoverRate =
    readFiniteNum(raw, "turnover_rate") ?? readFiniteNum(top, "turnover_rate");
  const volumeRatio =
    readFiniteNum(raw, "volume_ratio") ?? readFiniteNum(top, "volume_ratio");
  const concepts = String(raw.concepts || "").trim();
  return { pe, pb, marketCap, turnoverRate, volumeRatio, concepts };
}

export function formatProvenanceBadge(item: ScreeningExplanationItem): string {
  const src = String(item.source || "").trim().toLowerCase();
  const qual = String(item.quality || "").trim().toLowerCase();
  if (PROVENANCE_SOURCE_LABELS[src]) {
    return PROVENANCE_SOURCE_LABELS[src];
  }
  if (qual === "observed") return "行情与财报实证";
  if (qual === "inferred") return "AI 模型推演";
  return "历史记录摘要";
}

export function matchCandidateHotspotResonance(
  cand: ScreeningCandidateItem,
  hotspots: ScreeningHotspotItem[],
): string | null {
  if (!hotspots || hotspots.length === 0) return null;
  const candKey = normalizeStockSymbolKey(cand.code);
  const candName = (cand.name || "").trim();
  const rawConcepts = String((cand.raw || {}).concepts || "");
  const haystacks = [
    cand.industry || "",
    cand.llm_theme || "",
    cand.llm_sector || "",
    rawConcepts,
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  for (const hs of hotspots) {
    const topicName = (hs.name || hs.topic || "").trim();
    if (!topicName) continue;
    for (const leader of hs.leaders || []) {
      const l = String(leader || "").trim();
      if (l && (l === candName || normalizeStockSymbolKey(l) === candKey)) {
        return topicName;
      }
    }
    for (const ls of hs.leader_stocks || []) {
      if (
        (ls.code && normalizeStockSymbolKey(ls.code) === candKey) ||
        (ls.name && ls.name.trim() === candName)
      ) {
        return topicName;
      }
    }
    if (
      topicName.length >= 2 &&
      haystacks.some((h) => h.includes(topicName) || topicName.includes(h))
    ) {
      return topicName;
    }
  }
  return null;
}

export function formatScreeningMarketLabel(marketId: string | null | undefined): string {
  const m = (marketId || "").trim().toLowerCase();
  if (!m || m === "cn") return "A 股";
  if (m === "us") return "美股";
  if (m === "hk") return "港股";
  return marketId || "A 股";
}

export function formatHistoryStrategyTitle(
  strategyId: string,
  strategies: ScreeningStrategyItem[],
): string {
  const clean = (strategyId || "").trim();
  if (!clean) return "未知策略";
  if (clean.includes("+") || clean.includes(",")) {
    const parts = clean
      .split(/[+,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      return parts
        .map((id) => {
          if (LEGACY_STRATEGY_NAME_MAP[id]) return LEGACY_STRATEGY_NAME_MAP[id];
          const m = strategies.find((it) => it.id === id);
          return m?.name || m?.title || id;
        })
        .join(" ∩ ");
    }
  }
  if (LEGACY_STRATEGY_NAME_MAP[clean]) return LEGACY_STRATEGY_NAME_MAP[clean];
  const matched = strategies.find((item) => item.id === clean);
  return matched?.name || matched?.title || clean || "未知策略";
}

export function formatScreeningNumber(value: unknown, digits = 2): string {
  if (value == null || value === "" || Number.isNaN(Number(value))) return "--";
  const num = Number(value);
  if (!Number.isFinite(num)) return "--";
  return num.toFixed(digits);
}

export function formatScreeningAmountCn(value: unknown): string {
  if (value == null || value === "" || Number.isNaN(Number(value))) return "--";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "--";
  if (Math.abs(amount) >= 100_000_000) {
    return `${(amount / 100_000_000).toFixed(2)} 亿`;
  }
  if (Math.abs(amount) >= 10_000) {
    return `${(amount / 10_000).toFixed(2)} 万`;
  }
  return amount.toFixed(2);
}

export function formatScreeningRatioPct(value: unknown): string {
  if (value == null || value === "" || Number.isNaN(Number(value))) return "--";
  const num = Number(value);
  if (!Number.isFinite(num)) return "--";
  return `${(num * 100).toFixed(0)}%`;
}

export function formatRiskLabel(riskLevel?: string): string {
  if (riskLevel === "high") return "高风险";
  if (riskLevel === "medium") return "中风险";
  if (riskLevel === "low") return "低风险";
  return "";
}

export function formatRiskTone(
  riskLevel?: string,
): "gain" | "warning" | "loss" | "neutral" {
  if (riskLevel === "high") return "gain";
  if (riskLevel === "medium") return "warning";
  if (riskLevel === "low") return "loss";
  return "neutral";
}

export function getCandidateSelectionExplanations(
  item: ScreeningCandidateItem,
): ScreeningExplanationItem[] {
  if (item.why_selected && item.why_selected.length > 0) {
    return item.why_selected;
  }
  const summaries = Array.from(
    new Set(
      [
        item.reason,
        item.llm_thesis,
        ...Object.values(item.post_analysis_summaries || {}),
      ]
        .filter((v): v is string => typeof v === "string" && Boolean(v.trim()))
        .map((v) => v.trim()),
    ),
  );
  return summaries.map((summary) => ({
    code: "legacy_summary",
    text: summary,
    source: "legacy_result",
    quality: "unknown",
  }));
}

export function getCandidateTimingExplanations(
  item: ScreeningCandidateItem,
): ScreeningExplanationItem[] {
  return (item.why_now || []).filter((it) => it.code !== "awaiting_evidence");
}

export function getCandidateReasonText(item: ScreeningCandidateItem): string {
  if (item.llm_thesis || item.llm_score != null) {
    return item.reason || item.llm_thesis || "AI 已完成相对优劣排序。";
  }
  if (item.reason && item.reason.trim()) {
    return item.reason.trim();
  }
  const summary = Object.values(item.post_analysis_summaries || {}).find(
    (v) => typeof v === "string" && v.trim(),
  );
  if (summary) return summary.trim();
  return "满足当前策略硬过滤条件与因子加权排序。";
}

export function getCandidateActionSignal(item: ScreeningCandidateItem): string {
  const raw = item.raw || {};
  const sig = raw.action ?? raw.signal ?? raw.recommendation;
  return typeof sig === "string" && sig.trim() ? sig.trim() : "观察跟踪";
}

export function formatDsaEnrichmentSummary(value: string): string {
  return value
    .replace(/DSA行情\s*[:：]\s*/gi, "行情：")
    .replace(/DSA新闻\s*[:：]\s*/gi, "新闻：")
    .replace(/DSA事件\s*[:：]\s*/gi, "事件：");
}

function truncateDiagnostic(value: string, maxLen = 96): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function summarizeDiagnostic(detail: string): string {
  if (/no_json_found|invalid_response|coverage below threshold/i.test(detail)) {
    return "模型未返回可用的结构化排序结果";
  }
  if (/call_failed/i.test(detail)) return "模型调用失败";
  if (/trade_cal returned no open trading days/i.test(detail)) {
    return "交易日历暂无可用开市日";
  }
  if (/too many requests|rate limit|http\s*429/i.test(detail)) return "请求过于频繁";
  if (/403 forbidden|forbidden|access denied/i.test(detail)) return "访问被拒绝";
  if (/timeout|timed out/i.test(detail)) return "请求超时";
  if (
    /RemoteDisconnected|Connection aborted|ProtocolError|ConnectionPool|Max retries exceeded|ProxyError|NameResolutionError/i.test(
      detail,
    )
  ) {
    return "网络连接中断";
  }
  if (/missing .*api key|GEMINI_API_KEY|GOOGLE_API_KEY/i.test(detail)) {
    return "缺少可用 LLM API Key";
  }
  if (/returned no data|empty/i.test(detail)) return "未返回可用数据";
  const withoutUrl = detail
    .replace(/https?:\/\/\S+/gi, "URL")
    .replace(/\bwith url:\s*\S+/gi, "with url: URL")
    .replace(/\burl:\s*\S+/gi, "url: URL");
  return truncateDiagnostic(withoutUrl);
}

function formatSingleScreenWarning(value: string): string {
  if (/^Mutually exclusive hard filter range/i.test(value)) {
    return "所选多策略硬过滤条件存在互斥区间（交集为空），请取消互斥策略后重试。";
  }
  if (/^Mutually exclusive whitelist filter/i.test(value)) {
    return "所选多策略技术指标白名单交集为空，请调整策略组合。";
  }
  if (/^No candidates after hard filter$/i.test(value)) {
    return "";
  }
  if (/^No candidates after daily hard filter$/i.test(value)) {
    return "日线形态与技术面过滤后暂无满足条件的候选。";
  }
  const alignedMatch = value.match(
    /^Daily K-line aligned to stale snapshot trade date (\d{4}-\d{2}-\d{2})(?:\s*\((\d+)\s+candidates\))?$/i,
  );
  if (alignedMatch) {
    return `已将日线技术指标对齐至缓存快照交易日（${alignedMatch[1]}）。`;
  }
  if (/^DSA provider context applied \d+ of \d+ candidates/i.test(value)) return "";
  if (/^LLM ranking skipped:\s*no LLM config/i.test(value)) {
    return "未配置智能重排模型，当前按确定性多因子得分排序。";
  }
  if (/^LLM ranking failed/i.test(value)) {
    return `未完成 AI 重排（${summarizeDiagnostic(value)}），已自动采用确定性因子评分。`;
  }
  if (/no_json_found|invalid_response|coverage below threshold|call_failed/i.test(value)) {
    return `未完成 AI 重排（${summarizeDiagnostic(value)}），已自动采用确定性因子评分。`;
  }
  if (/^(?:LLM ranking prompt|LLM context) truncated:/i.test(value)) return "";
  if (
    /^(?:Remote post-analysis cap|Risk veto excluded|Snapshot hard-filter waterfall|Daily hard-filter waterfall|Daily hard-filter rejections|Candidate context collected rows=)/i.test(
      value,
    )
  ) {
    return "";
  }
  if (
    /^Daily K-line (?:enrichment attempted|sources|quality flags|source ordering|source health):?/i.test(
      value,
    )
  ) {
    return "";
  }
  if (/^Daily K-line enrichment row errors:/i.test(value)) {
    return "部分候选的日线数据未能补齐，已按可用数据生成。";
  }
  if (/^Daily K-line enrichment skipped:/i.test(value)) {
    return "日线补充已跳过，当前按实时盘面快照生成。";
  }
  if (/^Candidate context row errors:/i.test(value)) {
    return "部分候选的辅助资讯未能补齐。";
  }
  if (/^Industry\/concepts enrichment:/i.test(value)) {
    return "部分行业或概念标签未能补齐。";
  }
  if (/^DSA deep analysis failed for /i.test(value)) {
    return "部分候选的深度分析未完成。";
  }

  const fallbackMatch = value.match(/^Snapshot source fallback:\s*(.+)$/i);
  if (fallbackMatch) {
    const srcMatch = fallbackMatch[1].match(/^([a-zA-Z0-9_-]+)\s*[:：]\s*(.+)$/);
    if (srcMatch) {
      return `行情快照已自动切换备用源（${srcMatch[1]}：${summarizeDiagnostic(srcMatch[2])}）`;
    }
    return `行情快照已切换备用源：${summarizeDiagnostic(fallbackMatch[1])}`;
  }

  const parsed = value.match(/^([a-zA-Z0-9_-]+)\s*[:：]\s*(.+)$/);
  if (parsed && KNOWN_SNAPSHOT_SOURCES.has(parsed[1].toLowerCase())) {
    return `行情快照已自动切换备用源（${parsed[1]}：${summarizeDiagnostic(parsed[2])}）`;
  }
  return truncateDiagnostic(value);
}

export function getScreenDiagnosticMessages(
  meta: ScreeningScreenResponse | null,
): string[] {
  if (!meta) return [];
  const rawList = [
    ...(meta.warnings || []),
    ...(meta.source_errors || []),
    ...(meta.llm_parse_errors || []),
  ]
    .map((v) => String(v || "").trim())
    .filter(Boolean);

  const zeroAfterFilter = Number(meta.after_filter_count ?? -1) === 0;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawList) {
    let formatted = "";
    if (zeroAfterFilter) {
      const rejMatch = raw.match(/^Daily hard-filter rejections:\s*(.+)$/i);
      if (rejMatch) {
        formatted = formatDailyRejectionSummary(rejMatch[1]);
      }
    }
    if (!formatted) {
      formatted = formatSingleScreenWarning(raw);
    }
    if (!formatted) continue;
    const key = formatted.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(formatted);
  }
  const factorMode = meta.ranking_mode === "factor" || meta.llm_ranked === false;
  if (factorMode && meta.llm_failure_reason && out.length === 0) {
    out.push("AI 重排未完成，当前候选按确定性多因子评分展示。");
  }
  return out;
}

export function getHotspotStrengthMeta(
  item: ScreeningHotspotItem,
  index: number,
): { label: string; tone: "gain" | "accent" | "neutral" } {
  const heat = Number(item.heat_score ?? 0);
  const chg = Number(item.change_pct ?? 0);
  if (index === 0 || heat >= 90 || chg >= 8) {
    return { label: "强势领涨", tone: "gain" };
  }
  if (heat >= 80 || chg >= 5) {
    return { label: "活跃主线", tone: "accent" };
  }
  return { label: "温和发酵", tone: "neutral" };
}

export function formatHotspotStageLabel(value: unknown): string {
  const text = String(value || "").trim();
  if (!text) return "";
  return HOTSPOT_STAGE_MAP[text.toLowerCase()] || text;
}

export function formatHotspotRoleLabel(value: unknown): string {
  const text = String(value || "").trim();
  if (!text) return "概念股";
  return HOTSPOT_ROLE_MAP[text.toLowerCase()] || text;
}

export function formatHotspotRoleTone(
  value: unknown,
): "gain" | "accent" | "warning" | "loss" | "neutral" {
  const label = formatHotspotRoleLabel(value);
  if (label === "核心龙头" || label === "异动核心") return "gain";
  if (label === "助攻") return "accent";
  if (label === "补涨") return "warning";
  if (label === "掉队") return "loss";
  return "neutral";
}

export function getMeaningfulHotspotRoutes(
  detail: ScreeningHotspotDetail | null | undefined,
): ScreeningHotspotRouteItem[] {
  if (!detail) return [];
  const raw =
    detail.route && detail.route.length > 0
      ? detail.route
      : detail.timeline || [];
  return raw.filter((item) => {
    const title = String(item.title || "").trim().toLowerCase();
    const evType = String(item.event_type || "").trim().toLowerCase();
    if (evType === "summary") return false;
    if (
      title === "current fermentation" ||
      title === "当前发酵" ||
      title === "等待发酵"
    ) {
      return false;
    }
    return Boolean(String(item.description || item.title || "").trim());
  });
}

export function formatHotspotQualityLabel(value: unknown): string {
  const text = String(value || "").trim().toLowerCase();
  return HOTSPOT_QUALITY_MAP[text] || "待确认";
}

export function formatHotspotSummaryLine(
  detail: ScreeningHotspotDetail,
  hotspot?: ScreeningHotspotItem,
): string {
  const sd = detail.summary_detail || {};
  const heat = sd.heat_score ?? sd.heatScore ?? hotspot?.heat_score;
  const stage = sd.stage ?? hotspot?.stage ?? hotspot?.state;
  const rawLeaders = sd.leaders ?? hotspot?.leaders;
  const leaders = Array.isArray(rawLeaders)
    ? rawLeaders.map((v) => String(v).trim()).filter(Boolean).slice(0, 3)
    : [];
  const parts: string[] = [];
  if (heat != null && !Number.isNaN(Number(heat))) {
    parts.push(`热度 ${formatScreeningNumber(heat, 1)}`);
  }
  if (stage) {
    parts.push(`阶段 ${formatHotspotStageLabel(stage)}`);
  }
  if (leaders.length > 0) {
    parts.push(`核心股 ${leaders.join("、")}`);
  }
  if (parts.length > 0) {
    const topic =
      detail.name ||
      detail.canonical_topic ||
      detail.topic ||
      hotspot?.name ||
      hotspot?.topic ||
      "当前题材";
    return `${topic}：${parts.join("，")}。`;
  }
  const summary = String(detail.summary || "").trim();
  if (summary) return summary;
  return "已加载热点详情。";
}

export function formatHotspotRouteTitle(value: string): string {
  const clean = String(value || "").trim();
  const lower = clean.toLowerCase();
  if (lower === "current fermentation") return "当前发酵";
  if (lower === "news catalyst") return "消息催化";
  return clean || "热点变化";
}

export function formatHotspotRouteDesc(value: string): string {
  const text = String(value || "").trim();
  if (!text) return "暂无更多说明。";
  const parts = text
    .split(/\s*;\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.some((p) => /\b(?:heat|stage|leaders?)\b/i.test(p))) {
    const localized = parts.map((part) => {
      const heat = part.match(/^(.*?)\s+heat\s+(-?\d+(?:\.\d+)?)$/i);
      if (heat) return `${heat[1]}热度 ${formatScreeningNumber(heat[2], 1)}`;
      const stage = part.match(/^stage\s+(.+)$/i);
      if (stage) return `阶段 ${formatHotspotStageLabel(stage[1])}`;
      const leaders = part.match(/^leaders?\s+(.+)$/i);
      if (leaders) {
        return `核心股 ${leaders[1]
          .split(/\s*,\s*/)
          .filter(Boolean)
          .join("、")}`;
      }
      return part;
    });
    return `${localized.join("，")}。`;
  }
  if (/Dsa[A-Z]|Provider\b|stock_board_|concept_constituents|leader_stocks|last_good_cache/i.test(text)) {
    return "热点数据出现新变化。";
  }
  return text;
}

export function formatHotspotRouteTime(item: ScreeningHotspotRouteItem): string {
  const raw = item.published_at || item.date || item.time || "";
  if (!raw) return "近期";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const dd = String(parsed.getDate()).padStart(2, "0");
    const hh = String(parsed.getHours()).padStart(2, "0");
    const mi = String(parsed.getMinutes()).padStart(2, "0");
    return `${mm}-${dd} ${hh}:${mi}`;
  }
  return raw;
}

export function getHotspotMissingLabels(fields?: string[]): string[] {
  const mapped = (fields || []).map(
    (f) => HOTSPOT_MISSING_FIELD_MAP[String(f || "").trim().toLowerCase()] || "部分明细",
  );
  return Array.from(new Set(mapped));
}

export function getHotspotErrorDiagnostics(errors?: string[]): string[] {
  const list = (errors || [])
    .map((e) => summarizeDiagnostic(String(e || "")))
    .filter(Boolean);
  return Array.from(new Set(list)).slice(0, 4);
}

// ================= Persistence Helpers =================

async function getVariantSeed(): Promise<string> {
  if (sessionVariantSeed) return sessionVariantSeed;
  try {
    const saved = (await Storage.getItem(SCREENING_VARIANT_SEED_KEY))?.trim();
    if (saved) {
      sessionVariantSeed = saved;
      return saved;
    }
  } catch {
    // Ignore storage read failure in headless environments.
  }
  const generated = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  sessionVariantSeed = generated;
  try {
    await Storage.setItem(SCREENING_VARIANT_SEED_KEY, generated);
  } catch {
    // Best-effort persistence.
  }
  return generated;
}

async function readPersistedContext(): Promise<PersistedScreeningContext | null> {
  try {
    const raw = await Storage.getItem(SCREENING_PERSISTED_TASK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedScreeningContext>;
    if (typeof parsed.taskId !== "string" || !parsed.taskId.trim()) return null;
    const maxR = Number(parsed.maxResults);
    return {
      taskId: parsed.taskId.trim(),
      runId:
        typeof parsed.runId === "string" && parsed.runId.trim()
          ? parsed.runId.trim()
          : undefined,
      market:
        typeof parsed.market === "string" && parsed.market.trim()
          ? parsed.market.trim()
          : "cn",
      strategy:
        typeof parsed.strategy === "string" && parsed.strategy.trim()
          ? parsed.strategy.trim()
          : "dual_low",
      maxResults:
        parsed.maxResultsV2 === true && Number.isFinite(maxR)
          ? Math.min(MAX_SCREENING_MAX_RESULTS, Math.max(MIN_SCREENING_MAX_RESULTS, maxR))
          : DEFAULT_SCREENING_MAX_RESULTS,
      maxResultsV2: true,
      customSpec:
        parsed.customSpec && typeof parsed.customSpec === "object"
          ? parsed.customSpec
          : null,
    };
  } catch {
    return null;
  }
}

async function writePersistedContext(ctx: PersistedScreeningContext): Promise<void> {
  try {
    await Storage.setItem(
      SCREENING_PERSISTED_TASK_KEY,
      JSON.stringify({ ...ctx, maxResultsV2: true }),
    );
  } catch {
    // Best-effort persistence.
  }
}

async function clearPersistedContext(): Promise<void> {
  try {
    await Storage.removeItem(SCREENING_PERSISTED_TASK_KEY);
  } catch {
    // Ignore cleanup errors.
  }
}

// ================= Core Store Actions =================

function stopActivePoll(): void {
  activePollSeq += 1;
  if (activePollTimer) {
    clearTimeout(activePollTimer);
    activePollTimer = null;
  }
}

function applyScreenResult(
  result: ScreeningScreenResponse,
  options: {
    signature?: string;
    createdAt?: string | null;
    isPersistedRestore?: boolean;
  } = {},
): void {
  const nextCandidates = result.candidates || [];
  const sig = options.signature || currentDraftSignature();
  const createdAt = options.createdAt ?? null;
  const isPersistedRestore = Boolean(options.isPersistedRestore);

  screeningMeta.set(result);
  screeningCandidates.set(nextCandidates);
  screeningExpandedCode.set(null);
  screeningDisplayedSignature.set(sig);
  screeningDisplayedCreatedAt.set(createdAt);
  screeningIsPersistedRestore.set(isPersistedRestore);

  sessionResultCache.set(sig, {
    result,
    createdAt,
    isPersistedRestore,
  });
}

function tryRestoreCachedResultForCurrentDraft(
  options: { clearOnMiss?: boolean } = {},
): void {
  const sig = currentDraftSignature();
  const hit = sessionResultCache.get(sig);
  if (hit) {
    screeningMeta.set(hit.result);
    screeningCandidates.set(hit.result.candidates || []);
    screeningExpandedCode.set(null);
    screeningDisplayedSignature.set(sig);
    screeningDisplayedCreatedAt.set(hit.createdAt);
    screeningIsPersistedRestore.set(hit.isPersistedRestore);
    screeningPosthocByCode.set({});
    return;
  }
  if (options.clearOnMiss) {
    clearScreeningResultState();
    screeningError.set("");
  }
}

export function clearScreeningResultState(): void {
  screeningCandidates.set([]);
  screeningMeta.set(null);
  screeningExpandedCode.set(null);
  screeningPosthocByCode.set({});
  screeningDisplayedSignature.set(null);
  screeningDisplayedCreatedAt.set(null);
  screeningIsPersistedRestore.set(false);
}

export function setScreeningMarketChoice(nextMarket: string): void {
  const clean = (nextMarket || "cn").trim();
  screeningMarket.set(clean);
  tryRestoreCachedResultForCurrentDraft({ clearOnMiss: true });
}

export function setScreeningStrategyChoice(nextExpr: string): void {
  const nextIds = parseStrategyExpression(nextExpr, hasActiveCustomStrategy());
  screeningSelectedStrategies.set(nextIds);
  tryRestoreCachedResultForCurrentDraft({ clearOnMiss: true });
}

export function toggleScreeningStrategyChoice(strategyId: string): void {
  const current = screeningSelectedStrategies();
  let next: string[];
  if (current.includes(strategyId)) {
    next = current.filter((id) => id !== strategyId);
  } else {
    next = [...current, strategyId].sort(
      (a, b) => (PRESET_ORDER_INDEX.get(a) ?? 99) - (PRESET_ORDER_INDEX.get(b) ?? 99),
    );
  }
  screeningSelectedStrategies.set(next);
  if (next.length === 0 && !hasActiveCustomStrategy()) {
    clearScreeningResultState();
    screeningError.set("");
    return;
  }
  tryRestoreCachedResultForCurrentDraft({ clearOnMiss: true });
}

export function setScreeningMaxResultsChoice(val: number): void {
  const clamped = Number.isFinite(val)
    ? Math.min(MAX_SCREENING_MAX_RESULTS, Math.max(MIN_SCREENING_MAX_RESULTS, Math.round(val)))
    : DEFAULT_SCREENING_MAX_RESULTS;
  screeningMaxResults.set(clamped);
  tryRestoreCachedResultForCurrentDraft();
}

export function setScreeningCustomInputText(val: string): void {
  screeningCustomInput.set(val);
  screeningCustomParseError.set("");
  if (!val.trim() && screeningCustomSpec()) {
    screeningCustomSpec.set(null);
  }
  if (screeningSelectedStrategies().length === 0 && !val.trim()) {
    clearScreeningResultState();
    screeningError.set("");
    return;
  }
  tryRestoreCachedResultForCurrentDraft();
}

export async function parseCustomScreeningInput(): Promise<ScreeningCustomSpec | null> {
  const clean = screeningCustomInput().trim();
  if (!clean) {
    screeningCustomSpec.set(null);
    screeningCustomParseError.set("");
    if (screeningSelectedStrategies().length === 0) {
      clearScreeningResultState();
      screeningError.set("");
    } else {
      tryRestoreCachedResultForCurrentDraft();
    }
    return null;
  }

  screeningParsingCustom.set(true);
  screeningCustomParseError.set("");
  try {
    const spec = await dsaApi.parseCustomScreening({
      query: clean,
      market: screeningMarket(),
    });
    screeningCustomSpec.set(spec);
    tryRestoreCachedResultForCurrentDraft({ clearOnMiss: true });
    return spec;
  } catch (err) {
    screeningCustomParseError.set(
      err instanceof Error ? err.message : "自定义条件解析失败，请检查输入描述。",
    );
    return null;
  } finally {
    screeningParsingCustom.set(false);
  }
}

export function removeCustomFilterChip(chipId: string): void {
  const cur = screeningCustomSpec();
  if (!cur) return;
  const remaining = (cur.chips || []).filter((c) => c.id !== chipId);
  if (remaining.length === 0) {
    clearCustomScreeningStrategy();
    return;
  }
  const nextHf: Record<string, unknown> = {};
  const nextBoards: string[] = [];
  for (const ch of remaining) {
    if (ch.kind === "board_keyword" && ch.keyword) {
      nextBoards.push(ch.keyword);
    } else if (ch.fields) {
      Object.assign(nextHf, ch.fields);
    }
  }
  screeningCustomSpec.set({
    ...cur,
    chips: remaining,
    hard_filters: nextHf,
    board_keywords: nextBoards,
  });
  tryRestoreCachedResultForCurrentDraft({ clearOnMiss: true });
}

export function clearCustomScreeningStrategy(): void {
  screeningCustomInput.set("");
  screeningCustomSpec.set(null);
  screeningCustomParseError.set("");
  if (screeningSelectedStrategies().length === 0) {
    clearScreeningResultState();
    screeningError.set("");
    return;
  }
  tryRestoreCachedResultForCurrentDraft({ clearOnMiss: true });
}

export function selectHotspotMomentumScreening(): void {
  setScreeningStrategyChoice("volume_breakout");
  void submitScreeningRun();
}

export async function loadScreeningStrategies(): Promise<void> {
  screeningLoadingStrategies.set(true);
  screeningStrategyError.set("");
  try {
    const res = await dsaApi.getScreeningStrategies();
    const list = res.strategies || [];
    screeningStrategies.set(list);
    const normalized = parseStrategyExpression(
      screeningSelectedStrategies().join("+"),
      true,
    );
    screeningSelectedStrategies.set(normalized);
  } catch (err) {
    screeningStrategies.set([]);
    screeningStrategyError.set(
      err instanceof Error ? err.message : "策略列表加载失败",
    );
  } finally {
    screeningLoadingStrategies.set(false);
  }
}

export async function loadScreeningHistory(): Promise<ScreeningRunSummary[]> {
  screeningLoadingHistory.set(true);
  screeningHistoryError.set("");
  try {
    const res = await dsaApi.getScreeningHistory({ limit: 20 });
    const runs = res.runs || [];
    screeningHistoryRuns.set(runs);
    return runs;
  } catch (err) {
    screeningHistoryError.set(
      err instanceof Error ? err.message : "历史记录加载失败",
    );
    return screeningHistoryRuns();
  } finally {
    screeningLoadingHistory.set(false);
  }
}

function stripSearchFromDetail(detail: ScreeningHotspotDetail): ScreeningHotspotDetail {
  const copy: ScreeningHotspotDetail = {
    ...detail,
    route: (detail.route || []).filter((r) => !r.search_result),
    ...(detail.timeline
      ? { timeline: detail.timeline.filter((r) => !r.search_result) }
      : {}),
  };
  delete copy.news_search_requested;
  delete copy.news_search_status;
  return copy;
}

function buildHotspotPreview(hotspot: ScreeningHotspotItem): ScreeningHotspotDetail {
  const leaders = (hotspot.leaders || []).map((v) => String(v).trim()).filter(Boolean);
  const stage = hotspot.stage || hotspot.state || "";
  const heat = formatScreeningNumber(hotspot.heat_score, 1);
  const descParts = heat === "--" ? [] : [`${hotspot.name || hotspot.topic} heat ${heat}`];
  if (stage) descParts.push(`stage ${stage}`);
  if (leaders.length > 0) descParts.push(`leaders ${leaders.slice(0, 3).join(", ")}`);
  const stocks: ScreeningHotspotStock[] = (hotspot.leader_stocks || []).slice(0, 10);
  return {
    enabled: true,
    provider: "akshare",
    topic: hotspot.topic,
    name: hotspot.name || hotspot.topic,
    canonical_topic: hotspot.topic,
    summary_detail: {
      heat_score: hotspot.heat_score,
      stage,
      leaders,
    },
    route: [{ title: "current fermentation", description: descParts.join("; ") }],
    stocks,
    stock_count: hotspot.sample_stock_count ?? stocks.length,
    source_errors: hotspot.source_errors,
    quality_status: hotspot.quality_status,
    missing_fields: hotspot.missing_fields,
    fallback_used: hotspot.fallback_used,
    stale: hotspot.stale,
    stale_age_hours: hotspot.stale_age_hours,
    cache_used: hotspot.cache_used,
    cached_at: hotspot.cached_at,
  };
}

function formatHotspotEmptyReason(res: ScreeningHotspotsResponse): string {
  const msg = String(res.message || "").trim();
  const errs = res.source_errors || [];
  if (msg && errs.includes("eastmoney_hotspot_unavailable")) {
    return msg;
  }
  if (errs.length > 0) {
    return `热点题材暂未返回数据：${summarizeDiagnostic(errs[0])}`;
  }
  return "";
}

export async function loadScreeningHotspots(refresh = false): Promise<void> {
  screeningLoadingHotspots.set(true);
  screeningHotspotError.set("");
  try {
    const res = await dsaApi.getScreeningHotspots({
      provider: "akshare",
      top: 10,
      refresh,
    });
    const nextHotspots = res.hotspots || [];

    if (
      !refresh &&
      nextHotspots.length === 0 &&
      !silentHotspotRefreshAttempted &&
      !(res.source_errors || []).includes("eastmoney_hotspot_unavailable") &&
      String(res.message || "").includes("No cached Screening hotspot snapshot")
    ) {
      silentHotspotRefreshAttempted = true;
      await loadScreeningHotspots(true);
      return;
    }

    if (refresh) {
      for (const key of Object.keys(hotspotDetailsCache)) {
        delete hotspotDetailsCache[key];
      }
    }
    if (res.details) {
      for (const [k, detail] of Object.entries(res.details)) {
        if (detail) {
          const clean = stripSearchFromDetail(detail);
          hotspotDetailsCache[k] = clean;
          if (detail.topic) hotspotDetailsCache[detail.topic] = clean;
        }
      }
    }
    const currentTopic = screeningSelectedTopic();
    const retained = Boolean(
      currentTopic && nextHotspots.some((item) => item.topic === currentTopic),
    );
    const nextTopic = retained ? currentTopic : null;
    screeningHotspots.set(nextHotspots);
    screeningHotspotsUpdatedAt.set(
      res.cached_at || (nextHotspots.length > 0 ? new Date().toISOString() : null),
    );
    screeningSelectedTopic.set(nextTopic);
    screeningHotspotDetailError.set("");
    if (nextTopic && hotspotDetailsCache[nextTopic] && !refresh) {
      screeningHotspotDetail.set(hotspotDetailsCache[nextTopic]);
      screeningLoadingHotspotDetail.set(false);
    } else if (!retained) {
      screeningHotspotDetail.set(null);
    } else if (refresh && nextTopic) {
      await loadHotspotDetailByTopic(nextTopic, { refresh: true });
    }
    if (nextHotspots.length === 0) {
      const emptyReason = formatHotspotEmptyReason(res);
      if (emptyReason) screeningHotspotError.set(emptyReason);
    }
  } catch (err) {
    screeningHotspotError.set(
      err instanceof Error ? err.message : "热点题材加载失败，请稍后重试。",
    );
  } finally {
    screeningLoadingHotspots.set(false);
  }
}

export async function loadHotspotDetailByTopic(
  topic: string,
  options: { refresh?: boolean; includeSearch?: boolean } = {},
): Promise<void> {
  if (!topic) return;
  if (!options.refresh && !options.includeSearch && hotspotDetailsCache[topic]) {
    screeningHotspotDetail.set(hotspotDetailsCache[topic]);
    screeningHotspotDetailError.set("");
    screeningLoadingHotspotDetail.set(false);
    return;
  }

  const seq = ++hotspotDetailRequestSeq;
  screeningLoadingHotspotDetail.set(!options.includeSearch);
  screeningSearchingHotspotNews.set(Boolean(options.includeSearch));
  screeningHotspotDetailError.set("");
  try {
    const detail = await dsaApi.getScreeningHotspotDetail({
      topic,
      provider: "akshare",
      refresh: options.refresh ?? false,
      includeSearch: options.includeSearch ?? false,
    });
    if (seq !== hotspotDetailRequestSeq || screeningSelectedTopic() !== topic) {
      return;
    }
    const normalizedDetail: ScreeningHotspotDetail = {
      ...detail,
      topic: detail.topic || topic,
      name: detail.name || detail.topic || topic,
      route: Array.isArray(detail.route) ? detail.route : [],
      stocks: Array.isArray(detail.stocks) ? detail.stocks : [],
    };
    const cacheable = options.includeSearch
      ? hotspotDetailsCache[topic] || stripSearchFromDetail(normalizedDetail)
      : stripSearchFromDetail(normalizedDetail);
    hotspotDetailsCache[topic] = cacheable;
    screeningHotspotDetail.set(options.includeSearch ? normalizedDetail : cacheable);
    if (options.includeSearch && detail.news_search_status === "no_results") {
      screeningHotspotDetailError.set("暂未搜到该题材近期的有效消息。");
    } else if (
      options.includeSearch &&
      detail.news_search_status &&
      detail.news_search_status !== "available"
    ) {
      screeningHotspotDetailError.set("消息搜索暂不可用，请检查搜索数据源配置。");
    }
  } catch (err) {
    if (seq !== hotspotDetailRequestSeq || screeningSelectedTopic() !== topic) {
      return;
    }
    if (!options.includeSearch) {
      screeningHotspotDetail.set(null);
    }
    screeningHotspotDetailError.set(
      err instanceof Error
        ? err.message
        : options.includeSearch
          ? "消息搜索失败，请稍后重试。"
          : "热点题材详情加载失败，请稍后重试。",
    );
  } finally {
    if (seq === hotspotDetailRequestSeq) {
      screeningLoadingHotspotDetail.set(false);
      screeningSearchingHotspotNews.set(false);
    }
  }
}

export function selectScreeningHotspot(topic: string): void {
  if (screeningSelectedTopic() === topic) {
    screeningSelectedTopic.set(null);
    screeningHotspotDetail.set(null);
    screeningHotspotDetailError.set("");
    screeningHotspotDegradedOpen.set(false);
    return;
  }
  screeningSelectedTopic.set(topic);
  screeningHotspotDegradedOpen.set(false);
  const cached = hotspotDetailsCache[topic];
  if (cached) {
    screeningHotspotDetail.set(cached);
    screeningHotspotDetailError.set("");
    screeningLoadingHotspotDetail.set(false);
  } else {
    const preview = screeningHotspots().find((item) => item.topic === topic);
    screeningHotspotDetail.set(preview ? buildHotspotPreview(preview) : null);
    void loadHotspotDetailByTopic(topic, { refresh: true });
  }
}

// ================= Post-hoc Evaluation (Main Page + History Modal) =================

async function fetchLatestPriceForCandidate(code: string): Promise<number | null> {
  const clean = (code || "").trim();
  if (!clean) return null;

  try {
    const quote = await dsaApi.getStockQuote(clean);
    const cp = Number(quote.current_price);
    if (Number.isFinite(cp) && cp > 0) return cp;
  } catch {
    // Fall through to portfolio or daily history fallback
  }

  const normKey = normalizeStockSymbolKey(clean);
  const held = flatPositions().find(
    (p) => normalizeStockSymbolKey(p.symbol) === normKey && p.price_available && p.last_price > 0,
  );
  if (held) return Number(held.last_price);

  try {
    const hist = await dsaApi.getStockHistory(clean, 5);
    const bars = (hist.data || []).filter((b) => Number.isFinite(b.close) && b.close > 0);
    if (bars.length > 0) {
      bars.sort((a, b) => a.date.localeCompare(b.date));
      return Number(bars[bars.length - 1].close);
    }
  } catch {
    // Ignore fallback failure
  }
  return null;
}

async function computePosthocEval(
  runId: string,
  candidates: ScreeningCandidateItem[],
): Promise<{
  byCode: Record<string, PosthocCandidateEval>;
  summary: RunPosthocSummary | null;
}> {
  const pairs = await Promise.all(
    candidates.map(async (cand) => {
      const entry = Number(cand.price);
      if (!Number.isFinite(entry) || entry <= 0) return null;
      const latest = await fetchLatestPriceForCandidate(cand.code);
      if (latest == null || !Number.isFinite(latest) || latest <= 0) return null;
      const retPct = ((latest - entry) / entry) * 100;
      return {
        code: cand.code,
        name: cand.name || cand.code,
        entryPrice: entry,
        latestPrice: latest,
        returnPct: retPct,
      };
    }),
  );

  const byCode: Record<string, PosthocCandidateEval> = {};
  let winCount = 0;
  let lossCount = 0;
  let flatCount = 0;
  let sumRet = 0;
  let bestName: string | null = null;
  let bestRet: number | null = null;

  for (const item of pairs) {
    if (!item) continue;
    byCode[normalizeStockSymbolKey(item.code)] = {
      code: item.code,
      entryPrice: item.entryPrice,
      latestPrice: item.latestPrice,
      returnPct: item.returnPct,
    };
    sumRet += item.returnPct;
    if (item.returnPct > 0.05) winCount += 1;
    else if (item.returnPct < -0.05) lossCount += 1;
    else flatCount += 1;

    if (bestRet === null || item.returnPct > bestRet) {
      bestRet = item.returnPct;
      bestName = item.name;
    }
  }

  const evalCount = Object.keys(byCode).length;
  if (evalCount === 0) {
    return { byCode: {}, summary: null };
  }
  const directionalTotal = winCount + lossCount;
  return {
    byCode,
    summary: {
      runId,
      evaluatedCount: evalCount,
      totalCount: candidates.length,
      winCount,
      lossCount,
      flatCount,
      winRatePct:
        directionalTotal > 0 ? (winCount / directionalTotal) * 100 : (winCount > 0 ? 100 : 0),
      avgReturnPct: sumRet / evalCount,
      bestName,
      bestReturnPct: bestRet,
    },
  };
}

export async function evaluateRunPosthocPerformance(
  runId: string,
  candidates: ScreeningCandidateItem[],
): Promise<void> {
  if (!runId || candidates.length === 0) {
    screeningPosthocByCode.set({});
    return;
  }

  const seq = ++mainPosthocEvalSeq;
  screeningEvaluatingPosthoc.set(true);
  try {
    const { byCode, summary } = await computePosthocEval(runId, candidates);
    if (seq !== mainPosthocEvalSeq) return;
    screeningPosthocByCode.set(byCode);
    if (summary) {
      screeningRunPosthocMap.update((prev) => ({ ...prev, [runId]: summary }));
    }
  } finally {
    if (seq === mainPosthocEvalSeq) {
      screeningEvaluatingPosthoc.set(false);
    }
  }
}

export function refreshCurrentRunPosthoc(): void {
  const meta = screeningMeta();
  if (!meta?.run_id || screeningCandidates().length === 0) return;
  void evaluateRunPosthocPerformance(meta.run_id, screeningCandidates());
}

async function evaluateHistoryModalPosthoc(
  runId: string,
  candidates: ScreeningCandidateItem[],
): Promise<void> {
  if (!runId || candidates.length === 0) {
    historyModalPosthocByCode.set({});
    return;
  }
  const seq = ++modalPosthocEvalSeq;
  historyModalEvaluatingPosthoc.set(true);
  try {
    const { byCode, summary } = await computePosthocEval(runId, candidates);
    if (seq !== modalPosthocEvalSeq) return;
    historyModalPosthocByCode.set(byCode);
    if (summary) {
      screeningRunPosthocMap.update((prev) => ({ ...prev, [runId]: summary }));
    }
  } finally {
    if (seq === modalPosthocEvalSeq) {
      historyModalEvaluatingPosthoc.set(false);
    }
  }
}

// ================= Isolated History Modal Actions =================

export async function selectScreeningHistoryModalRun(runId: string): Promise<void> {
  const cleanId = (runId || "").trim();
  if (!cleanId) return;

  const reqSeq = ++historyModalRequestSeq;
  historyModalSelectedRunId.set(cleanId);
  historyModalLoadingDetail.set(true);
  historyModalDetailError.set("");
  historyModalPosthocByCode.set({});

  try {
    const detail = await dsaApi.getScreeningRun(cleanId);
    if (reqSeq !== historyModalRequestSeq) return;
    if (detail?.result) {
      historyModalDetail.set(detail.result);
      historyModalExpandedCode.set(null);
      void evaluateHistoryModalPosthoc(cleanId, detail.result.candidates || []);
    } else {
      historyModalDetail.set(null);
      historyModalDetailError.set("未找到该次历史选股的候选结果。");
    }
  } catch (err) {
    if (reqSeq !== historyModalRequestSeq) return;
    historyModalDetail.set(null);
    historyModalDetailError.set(
      err instanceof Error ? err.message : "历史选股详情加载失败",
    );
  } finally {
    if (reqSeq === historyModalRequestSeq) {
      historyModalLoadingDetail.set(false);
    }
  }
}

export const screeningLoadingMatchedHistory = signal<boolean>(false);

export async function loadHistoryRunToMain(runId: string): Promise<void> {
  const cleanId = (runId || "").trim();
  if (!cleanId) return;
  screeningLoadingMatchedHistory.set(true);
  screeningError.set("");
  try {
    const detail = await dsaApi.getScreeningRun(cleanId);
    if (detail?.result) {
      applyScreenResult(detail.result, {
        signature: currentDraftSignature(),
        createdAt: detail.created_at || null,
        isPersistedRestore: true,
      });
      if (detail.result.run_id && (detail.result.candidates || []).length > 0) {
        void evaluateRunPosthocPerformance(
          detail.result.run_id,
          detail.result.candidates || [],
        );
      }
    }
  } catch (err) {
    screeningError.set(
      err instanceof Error ? err.message : "历史选股结果加载失败",
    );
  } finally {
    screeningLoadingMatchedHistory.set(false);
  }
}

export async function openScreeningHistoryModal(initialRunId?: string): Promise<void> {
  const preferredId = (initialRunId || "").trim();
  screeningHistoryModalOpen.set(true);
  const runs = await loadScreeningHistory();
  if (!screeningHistoryModalOpen()) return;
  const currentSelected = historyModalSelectedRunId();
  const targetId =
    preferredId && runs.some((r) => r.run_id === preferredId)
      ? preferredId
      : currentSelected && runs.some((r) => r.run_id === currentSelected)
        ? currentSelected
        : runs[0]?.run_id || null;
  if (targetId) {
    await selectScreeningHistoryModalRun(targetId);
  } else {
    historyModalSelectedRunId.set(null);
    historyModalDetail.set(null);
  }
}

export function closeScreeningHistoryModal(): void {
  screeningHistoryModalOpen.set(false);
}

// ================= Task Polling & Execution =================

function startPollingTask(taskId: string): void {
  stopActivePoll();
  const pollSeq = activePollSeq;
  screeningActiveTaskId.set(taskId);
  screeningRunning.set(true);

  const pollOnce = async () => {
    if (pollSeq !== activePollSeq) return;
    try {
      const task: ScreeningTaskStatus = await dsaApi.getScreeningTask(taskId);
      if (pollSeq !== activePollSeq) return;

      const prog = Number(task.progress ?? 0);
      screeningTaskProgress.set(Number.isFinite(prog) ? prog : 0);
      if (task.message) {
        screeningTaskMessage.set(task.message);
      }

      if (task.status === "completed") {
        screeningActiveTaskId.set(null);
        screeningRunning.set(false);
        if (task.result) {
          screeningPosthocByCode.set({});
          const completedAt = new Date().toISOString();
          applyScreenResult(task.result, {
            signature: pendingSubmitSignature || currentDraftSignature(),
            createdAt: completedAt,
            isPersistedRestore: false,
          });
          screeningError.set("");
          const completedRunId = task.result.run_id;
          if (completedRunId) {
            await writePersistedContext({
              taskId,
              runId: completedRunId,
              market: screeningMarket(),
              strategy: screeningStrategy(),
              maxResults: screeningMaxResults(),
              customSpec: screeningCustomSpec(),
            });
          }
          void loadScreeningHistory();
          if (activeTab() !== "screening") {
            showNotice(
              "success",
              `智能选股已完成（共 ${task.result.candidate_count ?? 0} 条候选），切回「选股」即可查看详情。`,
              6500,
            );
          }
        } else {
          clearScreeningResultState();
          screeningError.set("选股任务已完成，但服务端未返回候选结果。");
        }
        return;
      }

      if (task.status === "failed") {
        screeningActiveTaskId.set(null);
        screeningRunning.set(false);
        clearScreeningResultState();
        const detail = String(task.error || task.message || "").trim();
        screeningError.set(
          detail ? `选股任务失败：${summarizeDiagnostic(detail)}` : "选股任务失败，请稍后重试。",
        );
        await clearPersistedContext();
        return;
      }

      if (task.status === "pending" || task.status === "processing") {
        activePollTimer = setTimeout(() => {
          activePollTimer = null;
          void pollOnce();
        }, SCREENING_POLL_INTERVAL_MS);
        return;
      }

      screeningActiveTaskId.set(null);
      screeningRunning.set(false);
      screeningError.set(`选股任务返回未知状态：${task.status || "unknown"}`);
      await clearPersistedContext();
    } catch (err) {
      if (pollSeq !== activePollSeq) return;
      if (
        err instanceof ApiError &&
        (err.status === 404 || err.code === "screening_screen_task_not_found")
      ) {
        screeningActiveTaskId.set(null);
        screeningRunning.set(false);
        clearScreeningResultState();
        screeningError.set("选股任务记录已过期或服务已重启，请重新运行选股。");
        await clearPersistedContext();
        return;
      }
      screeningError.set("选股任务仍在后台运行，状态轮询暂时异常，将自动重试...");
      activePollTimer = setTimeout(() => {
        activePollTimer = null;
        void pollOnce();
      }, SCREENING_POLL_INTERVAL_MS);
    }
  };

  void pollOnce();
}

export async function submitScreeningRun(): Promise<void> {
  if (!isScreeningReady() || screeningRunning() || screeningParsingCustom()) return;

  // Auto-parse unparsed custom text before submitting so users don't have to click twice
  const rawCustomText = screeningCustomInput().trim();
  if (
    rawCustomText &&
    (!screeningCustomSpec() || screeningCustomSpec()!.query !== rawCustomText)
  ) {
    const parsed = await parseCustomScreeningInput();
    if (!parsed) return;
  }

  if (intersectedStrategyRules().conflictMessage) {
    return;
  }

  const strat = screeningStrategy().trim();
  if (!strat) return;

  const customSpec = screeningCustomSpec();
  const submitSig = currentDraftSignature();
  pendingSubmitSignature = submitSig;

  mainRunRestoreSeq += 1;
  mainPosthocEvalSeq += 1;
  stopActivePoll();
  screeningPosthocByCode.set({});
  screeningRunning.set(true);
  screeningError.set("");
  screeningTaskProgress.set(5);
  screeningTaskMessage.set("正在提交选股任务...");

  try {
    const seed = await getVariantSeed();
    const market = screeningMarket();
    const maxResults = screeningMaxResults();
    const accepted = await dsaApi.startScreeningTask({
      market,
      strategy: strat,
      maxResults,
      variantSeed: seed,
      customSpec,
    });
    await writePersistedContext({
      taskId: accepted.task_id,
      market,
      strategy: strat,
      maxResults,
      customSpec,
    });
    screeningTaskProgress.set(10);
    screeningTaskMessage.set(accepted.message || "选股任务已提交");
    startPollingTask(accepted.task_id);
  } catch (err) {
    screeningRunning.set(false);
    screeningError.set(
      err instanceof Error ? err.message : "选股任务提交失败，请稍后重试。",
    );
  }
}

async function tryAutoEnableScreeningSilently(): Promise<boolean> {
  try {
    const cfg = await dsaApi.getSystemConfig(false);
    await dsaApi.updateSystemConfig(
      cfg.config_version,
      [{ key: "SCREENING_ENABLED", value: "true" }],
      cfg.mask_token || "******",
    );
    const verify = await dsaApi.getScreeningStatus();
    if (!verify.available) {
      try {
        const latest = await dsaApi.getSystemConfig(false);
        await dsaApi.updateSystemConfig(
          latest.config_version,
          [{ key: "SCREENING_ENABLED", value: "false" }],
          latest.mask_token || "******",
        );
      } catch {
        // Ignore rollback failure
      }
      return false;
    }
    return Boolean(verify.enabled && verify.available);
  } catch {
    return false;
  }
}

export async function enableScreeningFeature(): Promise<void> {
  if (screeningEnabling()) return;
  screeningEnabling.set(true);
  screeningError.set("");
  const ok = await tryAutoEnableScreeningSilently();
  if (ok) {
    screeningEnabled.set(true);
    screeningAvailable.set(true);
    screeningStatusState.set("ready");
    showNotice("success", "已开启内置智能选股模块。");
    await Promise.all([
      loadScreeningStrategies(),
      loadScreeningHotspots(true),
      loadScreeningHistory(),
    ]);
  } else {
    try {
      const st = await dsaApi.getScreeningStatus();
      screeningEnabled.set(Boolean(st.enabled));
      screeningAvailable.set(Boolean(st.available));
      screeningStatusState.set("ready");
    } catch (statusErr) {
      screeningStatusError.set(
        statusErr instanceof Error ? statusErr.message : "无法确认选股状态，请重试。",
      );
      screeningStatusState.set("error");
    }
    screeningError.set("开启选股失败，请检查系统配置权限与服务端日志。");
  }
  screeningEnabling.set(false);
}

export async function refreshScreeningAll(allowSilentAutoEnable = false): Promise<void> {
  screeningStatusState.set("loading");
  screeningStatusError.set("");
  try {
    const status = await dsaApi.getScreeningStatus();
    let enabled = Boolean(status.enabled);
    let available = Boolean(status.available);

    if (!enabled && available && allowSilentAutoEnable) {
      const autoOk = await tryAutoEnableScreeningSilently();
      if (autoOk) {
        enabled = true;
        available = true;
      }
    }

    screeningEnabled.set(enabled);
    screeningAvailable.set(available);
    screeningStatusState.set("ready");
    if (enabled && available) {
      void loadScreeningHotspots(true);
      await Promise.all([
        loadScreeningStrategies(),
        loadScreeningHistory(),
      ]);
    }
  } catch (err) {
    screeningStatusError.set(
      err instanceof Error ? err.message : "无法确认选股状态，请重试。",
    );
    screeningStatusState.set("error");
  }
}

export async function ensureScreeningInitialized(): Promise<void> {
  if (screeningInitialized) return;
  screeningInitialized = true;

  const persisted = await readPersistedContext();
  if (persisted) {
    screeningMarket.set(persisted.market);
    if (persisted.customSpec) {
      screeningCustomSpec.set(persisted.customSpec);
      screeningCustomInput.set(persisted.customSpec.query || "");
    }
    screeningSelectedStrategies.set(
      parseStrategyExpression(persisted.strategy, Boolean(persisted.customSpec)),
    );
    screeningMaxResults.set(persisted.maxResults);
  }

  await refreshScreeningAll(true);

  if (!isScreeningReady() || !persisted) return;

  const restoreBaseSeq = mainRunRestoreSeq;
  if (persisted.runId) {
    screeningRunning.set(true);
    try {
      const detail = await dsaApi.getScreeningRun(persisted.runId);
      if (mainRunRestoreSeq === restoreBaseSeq && detail?.result) {
        if (detail.market) screeningMarket.set(detail.market);
        if (!persisted.customSpec && detail.strategy) {
          screeningSelectedStrategies.set(parseStrategyExpression(detail.strategy));
        }
        const restoredSig = currentDraftSignature();
        applyScreenResult(detail.result, {
          signature: restoredSig,
          createdAt: detail.created_at || null,
          isPersistedRestore: true,
        });
        screeningTaskProgress.set(100);
        screeningTaskMessage.set("已恢复上次选股结果");
        return;
      }
    } catch {
      if (mainRunRestoreSeq === restoreBaseSeq && persisted.taskId) {
        startPollingTask(persisted.taskId);
        return;
      }
    } finally {
      if (mainRunRestoreSeq === restoreBaseSeq && !screeningActiveTaskId()) {
        screeningRunning.set(false);
      }
    }
  } else if (persisted.taskId) {
    screeningTaskProgress.set(10);
    screeningTaskMessage.set("正在恢复选股任务状态...");
    startPollingTask(persisted.taskId);
  }
}

// ================= Per-Stock & Batch Closed-Loop Actions =================

export async function toggleSingleStockWatchlist(
  code: string,
  name?: string,
): Promise<void> {
  const clean = (code || "").trim();
  if (!clean || screeningMutatingWatchlistCode()) return;

  const normKey = normalizeStockSymbolKey(clean);
  const alreadyIn = watchlistSymbolSet().has(normKey);
  screeningMutatingWatchlistCode.set(clean);
  try {
    if (alreadyIn) {
      const res = await dsaApi.removeFromWatchlist(clean);
      scheduledStockList.set(res.stock_codes || []);
      const displayName = name || clean;
      showNotice("info", `已将 ${displayName}（${clean}）移出自选`, 6500, {
        label: "撤销",
        onPress: async () => {
          try {
            const restored = await dsaApi.addToWatchlist(clean);
            scheduledStockList.set(restored.stock_codes || []);
            showNotice("success", `已撤销，恢复 ${displayName}（${clean}）到自选。`);
          } catch (restoreErr) {
            showNotice(
              "error",
              `撤销失败：${restoreErr instanceof Error ? restoreErr.message : String(restoreErr)}`,
            );
          }
        },
      });
    } else {
      const res = await dsaApi.addToWatchlist(clean);
      scheduledStockList.set(res.stock_codes || []);
      showNotice(
        "success",
        `已将 ${name || clean}（${clean}）加入自选（共 ${(res.stock_codes || []).length} 只，可在「自选」跟踪买点与每日分析）。`,
      );
    }
  } catch (err) {
    showNotice(
      "error",
      `更新自选失败：${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    screeningMutatingWatchlistCode.set(null);
  }
}

export async function createCandidatePullbackAlert(
  cand: ScreeningCandidateItem,
): Promise<void> {
  const cleanCode = (cand.code || "").trim();
  if (!cleanCode || screeningCreatingAlertCode()) return;

  const normKey = normalizeStockSymbolKey(cleanCode);
  if (screeningAlertedCodes()[normKey] != null) return;

  const rawPrice = Number(cand.price);
  const hasPrice = Number.isFinite(rawPrice) && rawPrice > 0;
  const targetPrice = hasPrice ? Math.round(rawPrice * 0.97 * 100) / 100 : null;

  screeningCreatingAlertCode.set(cleanCode);
  try {
    if (targetPrice != null && targetPrice > 0) {
      await dsaApi.createAlertRule({
        name: `${cand.name || cleanCode} 选股回踩观察位 (${targetPrice})`,
        target_scope: "single_symbol",
        target: cleanCode,
        alert_type: "price_cross",
        parameters: { direction: "below", price: targetPrice },
        severity: "info",
        enabled: true,
      });
      screeningAlertedCodes.update((prev) => ({ ...prev, [normKey]: targetPrice }));
      showNotice(
        "success",
        `已为 ${cand.name || cleanCode}（${cleanCode}）创建回踩 ${targetPrice} 价格监控提醒。`,
      );
    } else {
      await dsaApi.createAlertRule({
        name: `${cand.name || cleanCode} 选股异动提醒`,
        target_scope: "single_symbol",
        target: cleanCode,
        alert_type: "daily_change_pct",
        parameters: { direction: "below", threshold_pct: -3.0 },
        severity: "info",
        enabled: true,
      });
      screeningAlertedCodes.update((prev) => ({ ...prev, [normKey]: -3 }));
      showNotice(
        "success",
        `已为 ${cand.name || cleanCode}（${cleanCode}）创建回撤监控提醒。`,
      );
    }
  } catch (err) {
    showNotice(
      "error",
      `创建监控提醒失败：${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    screeningCreatingAlertCode.set(null);
  }
}

export async function promoteCurrentRunToWatchlist(runIdOverride?: string, countOverride?: number): Promise<void> {
  const meta = screeningMeta();
  const runId = runIdOverride || meta?.run_id;
  const count = countOverride ?? screeningCandidates().length;
  if (!runId || count === 0 || screeningPromotingWatchlist()) return;

  screeningPromotingWatchlist.set(true);
  try {
    const res = await dsaApi.promoteScreeningToWatchlist(
      runId,
      Math.min(30, Math.max(1, count)),
    );
    await refreshScheduledStockList();
    if (res.added.length > 0) {
      showNotice(
        "success",
        `已将整轮 ${res.added.length} 只新增候选加入自选（共 ${res.total_watchlist} 只，可在「自选」跟踪买点与每日分析）。`,
      );
    } else {
      showNotice("info", `本轮入选标的均已在自选观察池中（共 ${res.total_watchlist} 只）。`);
    }
  } catch (err) {
    showNotice(
      "error",
      `加入自选失败：${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    screeningPromotingWatchlist.set(false);
  }
}

export async function analyzeCurrentRunTopCandidates(topN = 3): Promise<void> {
  const meta = screeningMeta();
  const runId = meta?.run_id;
  const cands = screeningCandidates();
  if (!runId || cands.length === 0 || screeningAnalyzingBatch()) return;

  const targetCount = Math.min(topN, cands.length);
  screeningAnalyzingBatch.set(true);
  try {
    const res = await dsaApi.analyzeScreeningTop(runId, targetCount, "detailed");
    const nameByCode = new Map(cands.map((c) => [c.code.trim().toUpperCase(), c.name]));
    for (const item of res.submitted || []) {
      if (item.task_id) {
        trackSubmittedTask(
          item.task_id,
          item.code,
          nameByCode.get(item.code.trim().toUpperCase()) || null,
        );
      }
    }
    const subCount = (res.submitted || []).length;
    const dupCount = (res.duplicates || []).length;
    if (subCount > 0) {
      showNotice(
        "success",
        `已提交前 ${subCount} 只候选的分析任务，可在顶栏任务胶囊查看进度。`,
      );
    } else if (dupCount > 0) {
      showNotice("info", `前 ${dupCount} 只候选已在分析队列中。`);
    } else {
      showNotice("warning", "未能提交批量分析任务，请稍后重试。");
    }
  } catch (err) {
    showNotice(
      "error",
      `批量提交分析失败：${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    screeningAnalyzingBatch.set(false);
  }
}

export async function triggerCandidateDeepAnalysis(
  code: string,
  name: string | undefined,
  skills?: string[],
): Promise<void> {
  const cleanCode = (code || "").trim();
  if (!cleanCode) return;
  try {
    const accepted = await dsaApi.analyzeStockAsync(cleanCode, skills);
    trackSubmittedTask(accepted.task_id, cleanCode, name || cleanCode, skills);
    showNotice(
      "success",
      `已提交 ${name || cleanCode}（${cleanCode}）分析，可在顶栏任务胶囊查看进度。`,
    );
  } catch (err) {
    showNotice(
      "error",
      `提交 ${name || cleanCode} 分析失败：${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
