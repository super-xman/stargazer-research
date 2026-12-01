import { computed, signal, Storage, UrlScheme } from "nsh";
import {
  dsaApi,
  type HistoryListItem,
  type PortfolioPositionItem,
  type PortfolioSnapshotResponse,
  type SkillItem,
  type StockKLineItem,
  type TaskItem,
} from "../api/dsa";
import { NAV_ITEMS, type NavTabId } from "../theme/googleAccount";

export type NoticeTone = "info" | "success" | "warning" | "error";

export interface NoticeAction {
  label: string;
  onPress: () => void | Promise<void>;
}

export interface NoticeState {
  tone: NoticeTone;
  text: string;
  action?: NoticeAction;
}

const CORE_FRAMEWORK_PRESETS: SkillItem[] = [
  {
    id: "wyckoff_chan_dow",
    name: "威科夫·缠论·道氏",
    description: "技术面主力：趋势结构 + 量价供需 + 候选背驰 + 收盘确认与失效止损",
  },
  {
    id: "growth_quality",
    name: "成长质量",
    description: "基本面主力：营收利润增速、ROE、现金流与估值护城河",
  },
  {
    id: "event_driven",
    name: "事件与预期差",
    description: "事件催化：业绩预告、政策落地、订单与预期差兑现边界",
  },
  {
    id: "hot_theme",
    name: "热点与情绪",
    description: "短线博弈：板块共振、题材强弱与情绪过热风控",
  },
];

const SKILL_DISPLAY_NAME_MAP: Record<string, string> = {
  wyckoff_chan_dow: "威科夫·缠论·道氏",
  growth_quality: "成长质量",
  event_driven: "事件与预期差",
  hot_theme: "热点与情绪",
  bull_trend: "默认多头趋势",
  chan_theory: "缠论",
  wave_theory: "波浪理论",
  box_oscillation: "箱体震荡",
  bottom_volume: "底部放量",
  volume_breakout: "放量突破",
  shrink_pullback: "缩量回踩",
  ma_golden_cross: "均线金叉",
  dragon_head: "龙头策略",
  emotion_cycle: "情绪周期",
  expectation_repricing: "预期重估",
  one_yang_three_yin: "一阳夹三阴",
};

export type ScreeningSubTab = "screening" | "chat";
export type ReportsSubTab = "reports" | "backtest";

export interface PortfolioPrefillStock {
  symbol: string;
  name?: string;
  suggestedPrice?: number | null;
  removeFromWatchlistOnSave?: boolean;
}

export const TAB_PATH_MAP: Record<NavTabId, string> = {
  home: "/screening/chat",
  screening: "/screening",
  watchlist: "/watchlist",
  portfolio: "/portfolio",
  reports: "/reports",
  backtest: "/reports/backtest",
  alerts: "/alerts",
  settings: "/settings",
};

export const activeTab = signal<NavTabId>("screening");
export const screeningSubTab = signal<ScreeningSubTab>("chat");
export const reportsSubTab = signal<ReportsSubTab>("reports");
export const reportDetailReturnSubTab = signal<ReportsSubTab>("reports");
export const reportDetailReturnTab = signal<NavTabId | null>(null);
export const currentRoutePath = signal<string>("/screening/chat");
export const portfolioEntryPreference = signal<"screenshot" | "manual">("screenshot");
export const portfolioEntryExpanded = signal<boolean>(false);
export const portfolioEntryPrefill = signal<PortfolioPrefillStock | null>(null);
export const globalNotice = signal<NoticeState | null>(null);
export const globalRefreshing = signal<boolean>(false);

export function extractPathname(rawUrl: string | null | undefined): string {
  const value = (rawUrl || "").trim();
  if (!value) return "/";
  let pathname = value;
  if (!value.startsWith("/")) {
    try {
      pathname = new URL(value).pathname || "/";
    } catch {
      const idx = value.indexOf("/");
      pathname = idx >= 0 ? value.slice(idx) : "/";
    }
  }
  pathname = pathname.split(/[?#]/)[0] || "/";
  pathname = pathname.replace(/\/{2,}/g, "/");
  if (pathname.length > 1 && pathname.endsWith("/")) {
    pathname = pathname.slice(0, -1);
  }
  return pathname || "/";
}

export function parseAppRoute(rawUrl: string | null | undefined): {
  tab: NavTabId;
  screeningSubTab: ScreeningSubTab;
  subTab: ReportsSubTab;
  reportId: number | null;
} {
  const pathname = extractPathname(rawUrl);
  if (
    pathname === "/" ||
    pathname === "/screening/chat" ||
    pathname === "/chat" ||
    pathname === "/home"
  ) {
    return {
      tab: "screening",
      screeningSubTab: "chat",
      subTab: "reports",
      reportId: null,
    };
  }
  if (pathname === "/screening") {
    return {
      tab: "screening",
      screeningSubTab: "screening",
      subTab: "reports",
      reportId: null,
    };
  }
  if (pathname === "/watchlist") {
    return {
      tab: "watchlist",
      screeningSubTab: screeningSubTab(),
      subTab: "reports",
      reportId: null,
    };
  }
  if (pathname === "/portfolio") {
    return {
      tab: "portfolio",
      screeningSubTab: screeningSubTab(),
      subTab: "reports",
      reportId: null,
    };
  }
  if (pathname === "/reports") {
    return {
      tab: "reports",
      screeningSubTab: screeningSubTab(),
      subTab: "reports",
      reportId: null,
    };
  }
  if (pathname === "/reports/backtest" || pathname === "/backtest") {
    return {
      tab: "reports",
      screeningSubTab: screeningSubTab(),
      subTab: "backtest",
      reportId: null,
    };
  }
  const reportMatch = pathname.match(/^\/reports\/(\d+)$/);
  if (reportMatch) {
    const id = Number(reportMatch[1]);
    return {
      tab: "reports",
      screeningSubTab: screeningSubTab(),
      subTab: "reports",
      reportId: Number.isFinite(id) && id > 0 ? id : null,
    };
  }
  if (pathname === "/alerts" || pathname === "/monitor") {
    return {
      tab: "alerts",
      screeningSubTab: screeningSubTab(),
      subTab: "reports",
      reportId: null,
    };
  }
  if (pathname === "/settings") {
    return {
      tab: "settings",
      screeningSubTab: screeningSubTab(),
      subTab: "reports",
      reportId: null,
    };
  }
  return {
    tab: "screening",
    screeningSubTab: "screening",
    subTab: "reports",
    reportId: null,
  };
}

export function getPageTitleForTab(tab: NavTabId): string {
  if (tab === "screening" && screeningSubTab() === "chat") {
    return "问股 · 选股 · 观星投研";
  }
  if (tab === "reports" && reportsSubTab() === "backtest") {
    return "回测验证 · 报告 · 观星投研";
  }
  const found = NAV_ITEMS.find((item) => item.id === tab);
  return found ? `${found.label} · 观星投研` : "观星投研";
}

function syncBrowserUrl(targetPath: string, mode: "push" | "replace" = "push"): void {
  const normalized = extractPathname(targetPath);
  currentRoutePath.set(normalized);
  try {
    const existing = UrlScheme.url();
    const existingPath = existing ? extractPathname(existing) : null;
    if (existingPath === normalized) return;
    UrlScheme.setUrl(normalized, { history: mode });
  } catch {
    // Ignore URL updates on runtimes without browser history.
  }
}

let urlRoutingInitialized = false;

function resolveCanonicalRoutePath(parsed: {
  tab: NavTabId;
  screeningSubTab: ScreeningSubTab;
  subTab: ReportsSubTab;
  reportId: number | null;
}): string {
  if (parsed.tab === "screening") {
    return parsed.screeningSubTab === "chat" ? "/screening/chat" : "/screening";
  }
  if (parsed.tab === "reports") {
    if (parsed.reportId != null) return `/reports/${parsed.reportId}`;
    return parsed.subTab === "backtest" ? "/reports/backtest" : "/reports";
  }
  return TAB_PATH_MAP[parsed.tab];
}

function applyExternalUrl(rawUrl: string | null | undefined): void {
  const parsed = parseAppRoute(rawUrl);
  const canonicalPath = resolveCanonicalRoutePath(parsed);
  currentRoutePath.set(canonicalPath);
  if (parsed.tab === "screening") {
    screeningSubTab.set(parsed.screeningSubTab);
  }
  if (parsed.tab === "reports") {
    reportsSubTab.set(parsed.subTab);
    pendingReportId.set(parsed.reportId);
  }
  activeTab.set(parsed.tab);
}

export function initUrlRouting(): void {
  if (urlRoutingInitialized) return;
  urlRoutingInitialized = true;
  try {
    const initial = UrlScheme.url();
    if (initial) {
      applyExternalUrl(initial);
      const parsed = parseAppRoute(initial);
      const rawPath = extractPathname(initial);
      const canonical = resolveCanonicalRoutePath(parsed);
      if (rawPath !== canonical) {
        syncBrowserUrl(canonical, "replace");
      }
    }
    UrlScheme.on("change", (ev) => applyExternalUrl(ev.url));
    UrlScheme.on("open", (ev) => applyExternalUrl(ev.url));
  } catch {
    // Headless or native runtimes without URL scheme listeners fall back to home.
  }
}

export function syncReportUrl(
  reportId: number | null,
  mode: "push" | "replace" = "push",
): void {
  const path =
    reportId != null
      ? `/reports/${reportId}`
      : reportsSubTab() === "backtest"
        ? "/reports/backtest"
        : "/reports";
  syncBrowserUrl(path, mode);
}

export function switchScreeningSubTab(
  subTab: ScreeningSubTab,
  mode: "push" | "replace" = "push",
): void {
  screeningSubTab.set(subTab);
  activeTab.set("screening");
  syncBrowserUrl(subTab === "chat" ? "/screening/chat" : "/screening", mode);
}

export function switchReportsSubTab(
  subTab: ReportsSubTab,
  mode: "push" | "replace" = "push",
): void {
  reportsSubTab.set(subTab);
  activeTab.set("reports");
  syncBrowserUrl(subTab === "backtest" ? "/reports/backtest" : "/reports", mode);
}

const tabRefreshHandlers = new Map<NavTabId, () => Promise<void>>();

export function registerTabRefresh(tab: NavTabId, handler: () => Promise<void>): void {
  tabRefreshHandlers.set(tab, handler);
}

export async function refreshCurrentPage(): Promise<void> {
  if (globalRefreshing()) return;
  globalRefreshing.set(true);
  try {
    const tab = activeTab();
    if (tab === "screening" && screeningSubTab() === "chat") {
      const chatHandler = tabRefreshHandlers.get("home");
      if (chatHandler) {
        await chatHandler();
        return;
      }
    }
    if (tab === "reports" && reportsSubTab() === "backtest") {
      const btHandler = tabRefreshHandlers.get("backtest");
      if (btHandler) {
        await btHandler();
        return;
      }
    }
    const custom = tabRefreshHandlers.get(tab);
    if (custom) {
      await custom();
    } else if (tab === "portfolio") {
      await refreshPortfolio(true);
    } else if (tab === "reports") {
      await refreshHistory();
    } else {
      await refreshDashboardAll();
    }
  } finally {
    globalRefreshing.set(false);
  }
}

// Strategy / Skills shared state (decoupled between Ask-AI chat and Reports)
export const availableSkills = signal<SkillItem[]>(CORE_FRAMEWORK_PRESETS);
export const selectedSkillId = signal<string>("wyckoff_chan_dow");
export const chatSkillId = signal<string>("wyckoff_chan_dow");
export const pendingReportId = signal<number | null>(null);

// Curated 4 orthogonal core analysis frameworks (zero overlap)
export const coreSkills = computed<SkillItem[]>(() => {
  const byId = new Map(availableSkills().map((s) => [s.id, s]));
  return CORE_FRAMEWORK_PRESETS.map((preset) => {
    const backend = byId.get(preset.id);
    return {
      id: preset.id,
      name: preset.name,
      description: backend?.description || preset.description,
    };
  });
});

export function formatSkillName(skillId: string): string {
  const clean = skillId.trim();
  if (!clean) return "";
  if (SKILL_DISPLAY_NAME_MAP[clean]) return SKILL_DISPLAY_NAME_MAP[clean];
  const found = availableSkills().find((s) => s.id === clean);
  return found ? found.name : clean;
}

export function formatReportFrameworkLabel(
  skills?: string[] | null,
  reportType?: string | null,
): string {
  if (skills && skills.length > 0) {
    return skills.map((id) => formatSkillName(id)).filter(Boolean).join(" + ");
  }
  if (reportType === "market_review") {
    return "大盘复盘";
  }
  return "默认综合分析";
}

export const selectedSkillLabel = computed<string>(() => {
  const id = selectedSkillId();
  return formatSkillName(id);
});

export const chatSkillLabel = computed<string>(() => {
  const id = chatSkillId();
  return formatSkillName(id);
});

export function getSelectedSkillsArg(): string[] | undefined {
  const id = selectedSkillId().trim();
  return id ? [id] : undefined;
}

export function getChatSkillsArg(): string[] | undefined {
  const id = chatSkillId().trim();
  return id ? [id] : undefined;
}

export function normalizeStockSymbolKey(raw: string | null | undefined): string {
  const upper = (raw || "").trim().toUpperCase();
  if (!upper) return "";
  const hkMatch = upper.match(/^(?:HK)?(\d{5})(?:\.HK)?$/);
  if (hkMatch) return `HK${hkMatch[1]}`;
  const cnMatch = upper.match(/^(?:SH|SZ|BJ)?(\d{6})(?:\.(?:SS|SZ|SH|BJ))?$/);
  if (cnMatch) return cnMatch[1];
  return upper;
}

export function findLatestReportForSymbol(symbol: string): HistoryListItem | null {
  const key = normalizeStockSymbolKey(symbol);
  if (!key) return null;
  for (const item of historyItems()) {
    if (item.report_type === "market_review") continue;
    if (normalizeStockSymbolKey(item.stock_code) === key) {
      return item;
    }
  }
  return null;
}

export function openReportById(recordId: number): void {
  const curTab = activeTab();
  const fromBacktest =
    curTab === "reports" && reportsSubTab() === "backtest";
  reportDetailReturnTab.set(curTab === "watchlist" ? "watchlist" : null);
  reportDetailReturnSubTab.set(fromBacktest ? "backtest" : "reports");
  if (!fromBacktest) {
    reportsSubTab.set("reports");
  }
  pendingReportId.set(recordId);
  activeTab.set("reports");
  syncBrowserUrl(`/reports/${recordId}`, "push");
}

// Portfolio shared state
export const PRINCIPAL_STORAGE_KEY = "dsa.portfolioPrincipalBase";
export const DEFAULT_PRINCIPAL_BASE = 800000;

export interface PortfolioPnlPoint {
  date: string;
  shortDate: string;
  marketValue: number;
  pnl: number;
  pnlPct: number;
}

export const portfolioSnapshot = signal<PortfolioSnapshotResponse | null>(null);
export const portfolioLoading = signal<boolean>(false);
export const portfolioError = signal<string | null>(null);
export const principalBaseline = signal<number>(DEFAULT_PRINCIPAL_BASE);
export const positionHistoryMap = signal<Record<string, StockKLineItem[]>>({});
export const positionHistoryLoading = signal<boolean>(false);

export async function initPrincipalBaseline(): Promise<void> {
  try {
    const saved = await Storage.getItem(PRINCIPAL_STORAGE_KEY);
    if (saved !== null) {
      const parsed = Number(saved);
      if (Number.isFinite(parsed) && parsed > 0) {
        principalBaseline.set(parsed);
      }
    }
  } catch {
    // Ignore storage read errors in headless test environments.
  }
}

export async function savePrincipalBaseline(amount: number): Promise<void> {
  if (!Number.isFinite(amount) || amount <= 0) return;
  const rounded = Math.round(amount * 100) / 100;
  principalBaseline.set(rounded);
  try {
    await Storage.setItem(PRINCIPAL_STORAGE_KEY, String(rounded));
  } catch {
    // Best-effort persistence.
  }
}

// Tasks & History shared state
export interface FinishedTaskBanner {
  taskId: string;
  stockCode: string;
  stockName: string | null;
  status: "completed" | "failed";
  error?: string | null;
  note?: string | null;
  reportId?: number | null;
  skills?: string[] | null;
}

export const activeTasks = signal<TaskItem[]>([]);
export const finishedTaskBanners = signal<FinishedTaskBanner[]>([]);
export const cancellingTaskIds = signal<string[]>([]);
const activeWaveTaskIds = signal<string[]>([]);
const activeWaveHighWaterPct = signal<number>(0);
const activeWaveLastSize = signal<number>(0);
export const historyItems = signal<HistoryListItem[]>([]);
export const historyTotal = signal<number>(0);
export const historyLoading = signal<boolean>(false);

export const runningTasks = computed<TaskItem[]>(() =>
  activeTasks().filter((t) => t.status === "pending" || t.status === "processing"),
);

const trackedTaskIds = new Set<string>();
const notifiedFinishedTaskIds = new Set<string>();
let taskPollTimer: ReturnType<typeof setTimeout> | null = null;

// Flattened cross-market holdings sorted by CNY market value
export const flatPositions = computed<PortfolioPositionItem[]>(() => {
  const snap = portfolioSnapshot();
  if (!snap) return [];
  const rows: PortfolioPositionItem[] = [];
  for (const acc of snap.accounts || []) {
    for (const pos of acc.positions || []) {
      rows.push(pos);
    }
  }
  rows.sort((a, b) => Number(b.market_value_base || 0) - Number(a.market_value_base || 0));
  return rows;
});

export const totalReturnPct = computed<number | null>(() => {
  const snap = portfolioSnapshot();
  const rows = flatPositions();
  if (!snap || rows.length === 0) return null;
  if (!rows.every((p) => p.price_available && p.last_price > 0)) return null;
  const mv = Number(snap.total_market_value || 0);
  const pnl = Number(snap.unrealized_pnl || 0);
  const cost = mv - pnl;
  if (!Number.isFinite(cost) || cost <= 0) return null;
  return (pnl / cost) * 100;
});

function toShortDate(isoDate: string): string {
  const clean = (isoDate || "").trim().slice(0, 10);
  return clean.length === 10 ? clean.slice(5) : clean || "--";
}

export const portfolioAvailableCash = computed<number>(() => {
  const snap = portfolioSnapshot();
  if (!snap) return 0;
  const cash = Number(snap.total_cash || 0);
  return Number.isFinite(cash) && cash > 0 ? cash : 0;
});

export const portfolioPnlSeries = computed<PortfolioPnlPoint[]>(() => {
  const snap = portfolioSnapshot();
  const positions = flatPositions();
  const base = principalBaseline();
  const histMap = positionHistoryMap();
  const cash = portfolioAvailableCash();

  if (!snap || !Number.isFinite(base) || base <= 0) return [];
  const valid = positions.filter(
    (p) =>
      p.price_available &&
      Number(p.quantity) > 0 &&
      Number(p.last_price) > 0 &&
      Number(p.market_value_base) > 0,
  );
  const archived = (snap.equity_history || [])
    .filter((pt) => Boolean(pt.date) && Number.isFinite(Number(pt.total_assets)))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));

  if (valid.length === 0 && cash <= 0 && archived.length === 0) return [];

  const currentTotalMv = valid.reduce((sum, p) => sum + Number(p.market_value_base || 0), 0);
  const currentTotalAssets = currentTotalMv + cash;
  const asOf = (snap.as_of || "").trim().slice(0, 10) || "今日";
  const hasLiveValuation = valid.length > 0 || (positions.length === 0 && cash > 0);

  if (valid.length === 0 && archived.length === 0) {
    const cashPnl = currentTotalAssets - base;
    return [
      {
        date: asOf,
        shortDate: toShortDate(asOf),
        marketValue: currentTotalAssets,
        pnl: cashPnl,
        pnlPct: (cashPnl / base) * 100,
      },
    ];
  }

  // Build locked historical points from PortfolioDailySnapshot first.
  // Once we have >= 2 distinct dates (archived snapshots + live asOf), render 100% pure
  // locked account total-asset history so selling/clearing a stock NEVER alters any past point!
  const lockedPoints: PortfolioPnlPoint[] = [];
  for (const pt of archived) {
    const d = pt.date.trim().slice(0, 10);
    if (!d) continue;
    const lockedAssets = pt.cash_recorded
      ? Number(pt.total_assets)
      : Number(pt.total_market_value || 0) + cash;
    const pnl = lockedAssets - base;
    lockedPoints.push({
      date: d,
      shortDate: toShortDate(d),
      marketValue: lockedAssets,
      pnl,
      pnlPct: (pnl / base) * 100,
    });
  }

  if (hasLiveValuation) {
    const livePnl = currentTotalAssets - base;
    const livePoint: PortfolioPnlPoint = {
      date: asOf,
      shortDate: toShortDate(asOf),
      marketValue: currentTotalAssets,
      pnl: livePnl,
      pnlPct: (livePnl / base) * 100,
    };
    if (lockedPoints.length > 0) {
      const lastIdx = lockedPoints.length - 1;
      if (lockedPoints[lastIdx].date === asOf) {
        lockedPoints[lastIdx] = livePoint;
      } else if (asOf > lockedPoints[lastIdx].date) {
        lockedPoints.push(livePoint);
      }
    } else {
      lockedPoints.push(livePoint);
    }
  }

  if (lockedPoints.length >= 2) {
    return lockedPoints.slice(-30);
  }

  // Day-1 cold-start fallback (when < 2 archived daily snapshots exist):
  // project current holdings across recent K-line closes so new users still see a reference curve.
  const dateSet = new Set<string>();
  const prepared = valid.map((pos) => {
    const sym = pos.symbol.trim().toUpperCase();
    const bars = histMap[sym] || [];
    const closeByDate = new Map<string, number>();
    for (const b of bars) {
      const d = b.date.trim().slice(0, 10);
      if (d) {
        dateSet.add(d);
        closeByDate.set(d, Number(b.close));
      }
    }
    const fxFactor =
      Number(pos.market_value_base) / (Number(pos.quantity) * Number(pos.last_price));
    return {
      qty: Number(pos.quantity),
      lastPrice: Number(pos.last_price),
      fxFactor: Number.isFinite(fxFactor) && fxFactor > 0 ? fxFactor : 1,
      bars,
      closeByDate,
    };
  });

  const sortedDates = prepared.length > 0 ? Array.from(dateSet).sort().slice(-30) : [];
  const points: PortfolioPnlPoint[] = [];

  for (const d of sortedDates) {
    let dayMv = 0;
    for (const item of prepared) {
      let price = item.closeByDate.get(d);
      if (price === undefined) {
        if (item.bars.length > 0) {
          let fallback = item.bars[0].close;
          for (const b of item.bars) {
            if (b.date.slice(0, 10) <= d) {
              fallback = b.close;
            } else {
              break;
            }
          }
          price = fallback;
        } else {
          price = item.lastPrice;
        }
      }
      dayMv += item.qty * price * item.fxFactor;
    }
    const totalAssets = dayMv + cash;
    const pnl = totalAssets - base;
    points.push({
      date: d,
      shortDate: toShortDate(d),
      marketValue: totalAssets,
      pnl,
      pnlPct: (pnl / base) * 100,
    });
  }

  if (hasLiveValuation) {
    const livePnl = currentTotalAssets - base;
    const livePoint: PortfolioPnlPoint = {
      date: asOf,
      shortDate: toShortDate(asOf),
      marketValue: currentTotalAssets,
      pnl: livePnl,
      pnlPct: (livePnl / base) * 100,
    };
    if (points.length === 0) {
      return [livePoint];
    }
    const lastIdx = points.length - 1;
    if (points[lastIdx].date === asOf) {
      points[lastIdx] = livePoint;
    } else if (asOf > points[lastIdx].date) {
      points.push(livePoint);
    }
  } else if (points.length === 0) {
    return lockedPoints;
  }

  return points.slice(-30);
});

let noticeTimer: ReturnType<typeof setTimeout> | null = null;

export function showNotice(
  tone: NoticeTone,
  text: string,
  durationMs = 4500,
  action?: NoticeAction,
): void {
  globalNotice.set({ tone, text, action });
  if (noticeTimer) {
    clearTimeout(noticeTimer);
    noticeTimer = null;
  }
  if (durationMs > 0) {
    noticeTimer = setTimeout(() => {
      globalNotice.set(null);
      noticeTimer = null;
    }, durationMs);
  }
}

export function clearNotice(): void {
  if (noticeTimer) {
    clearTimeout(noticeTimer);
    noticeTimer = null;
  }
  globalNotice.set(null);
}

export function navigateTo(
  tab: NavTabId,
  options?: { replace?: boolean; path?: string },
): void {
  if (tab === "home") {
    screeningSubTab.set("chat");
    activeTab.set("screening");
    const path = options?.path || "/screening/chat";
    syncBrowserUrl(path, options?.replace ? "replace" : "push");
    return;
  }
  if (tab === "backtest") {
    reportsSubTab.set("backtest");
    activeTab.set("reports");
    const path = options?.path || "/reports/backtest";
    syncBrowserUrl(path, options?.replace ? "replace" : "push");
    return;
  }
  activeTab.set(tab);
  const path =
    options?.path ||
    (tab === "screening" && screeningSubTab() === "chat"
      ? "/screening/chat"
      : tab === "reports" && reportsSubTab() === "backtest"
        ? "/reports/backtest"
        : TAB_PATH_MAP[tab] || "/screening");
  syncBrowserUrl(path, options?.replace ? "replace" : "push");
}

export function openPortfolioEntry(mode: "screenshot" | "manual"): void {
  portfolioEntryPrefill.set(null);
  portfolioEntryPreference.set(mode);
  portfolioEntryExpanded.set(true);
  navigateTo("portfolio");
}

export function openPortfolioEntryWithStock(prefill: PortfolioPrefillStock): void {
  portfolioEntryPrefill.set(prefill);
  portfolioEntryPreference.set("manual");
  portfolioEntryExpanded.set(true);
  navigateTo("portfolio");
}

// Shared Watchlist (STOCK_LIST) & Scheduled Auto-Review State
export const scheduledStockList = signal<string[]>([]);
export const syncingScheduledList = signal<boolean>(false);
export const mutatingWatchlistSymbol = signal<string | null>(null);

export const sharedWatchlistSymbolSet = computed<Set<string>>(() => {
  const set = new Set<string>();
  for (const s of scheduledStockList()) {
    const key = normalizeStockSymbolKey(s);
    if (key) set.add(key);
  }
  return set;
});

export async function toggleWatchlistStock(
  code: string,
  name?: string | null,
): Promise<boolean> {
  const clean = (code || "").trim();
  if (!clean || mutatingWatchlistSymbol()) return false;
  const normKey = normalizeStockSymbolKey(clean);
  const alreadyIn = sharedWatchlistSymbolSet().has(normKey);
  mutatingWatchlistSymbol.set(clean);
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
      return false;
    }
    const res = await dsaApi.addToWatchlist(clean);
    scheduledStockList.set(res.stock_codes || []);
    showNotice(
      "success",
      `已将 ${name || clean}（${clean}）加入自选（共 ${(res.stock_codes || []).length} 只，可在「自选」盯买点与每日分析）。`,
    );
    return true;
  } catch (err) {
    showNotice(
      "error",
      `更新自选失败：${err instanceof Error ? err.message : String(err)}`,
    );
    return alreadyIn;
  } finally {
    mutatingWatchlistSymbol.set(null);
  }
}

function parseStockListTokens(raw: string | null | undefined): string[] {
  return (raw || "")
    .split(/[,，;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export const unsyncedHoldingSymbols = computed<string[]>(() => {
  const scheduledKeys = new Set(scheduledStockList().map((s) => normalizeStockSymbolKey(s)));
  const missing: string[] = [];
  for (const pos of flatPositions()) {
    if (Number(pos.quantity) <= 0) continue;
    const key = normalizeStockSymbolKey(pos.symbol);
    if (key && !scheduledKeys.has(key)) {
      missing.push(pos.symbol);
    }
  }
  return missing;
});

export async function refreshScheduledStockList(): Promise<void> {
  try {
    const cfg = await dsaApi.getSystemConfig(false);
    const found = (cfg.items || []).find((it) => it.key === "STOCK_LIST");
    scheduledStockList.set(parseStockListTokens(found?.value));
  } catch {
    // Non-fatal in minimal test environments without system config mock.
  }
}

export async function syncHoldingsToScheduledList(): Promise<{
  mergedValue: string;
  addedCount: number;
  totalCount: number;
} | null> {
  const held = flatPositions().filter((p) => Number(p.quantity) > 0);
  if (held.length === 0) {
    showNotice("warning", "当前暂无持仓可同步至定时分析列表。");
    return null;
  }
  if (syncingScheduledList()) return null;
  syncingScheduledList.set(true);
  try {
    const cfg = await dsaApi.getSystemConfig(false);
    const found = (cfg.items || []).find((it) => it.key === "STOCK_LIST");
    const tokens = parseStockListTokens(found?.value);
    const seenKeys = new Set(tokens.map((s) => normalizeStockSymbolKey(s)).filter(Boolean));
    let addedCount = 0;
    for (const pos of held) {
      const key = normalizeStockSymbolKey(pos.symbol);
      if (key && !seenKeys.has(key)) {
        seenKeys.add(key);
        tokens.push(pos.symbol);
        addedCount += 1;
      }
    }
    const mergedValue = tokens.join(",");
    if (addedCount > 0) {
      await dsaApi.updateSystemConfig(
        cfg.config_version,
        [{ key: "STOCK_LIST", value: mergedValue }],
        cfg.mask_token || "******",
      );
      scheduledStockList.set(tokens);
      showNotice(
        "success",
        `已将 ${addedCount} 只新增持仓同步至每日定时分析池（共 ${tokens.length} 只）。可在「自选」顶栏设置定时时间，生成的研报在「报告」查看。`,
      );
    } else {
      scheduledStockList.set(tokens);
      showNotice(
        "info",
        `当前全部 ${held.length} 只持仓已在每日定时分析池中（可在「自选」顶栏设置时间，生成的研报在「报告」查看）。`,
      );
    }
    return { mergedValue, addedCount, totalCount: tokens.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showNotice("error", `同步定时分析列表失败：${msg}`);
    return null;
  } finally {
    syncingScheduledList.set(false);
  }
}

let historyFetchSeq = 0;

export async function refreshPortfolioHistories(
  snap: PortfolioSnapshotResponse | null,
): Promise<void> {
  if (!snap) {
    positionHistoryMap.set({});
    return;
  }
  const lockedCount = (snap.equity_history || []).filter(
    (pt) => Boolean(pt.date) && Number.isFinite(Number(pt.total_assets)),
  ).length;
  if (lockedCount >= 2) {
    // Multi-day locked PortfolioDailySnapshot history is already present; no K-line backfill needed.
    positionHistoryLoading.set(false);
    return;
  }
  const symbols = new Set<string>();
  for (const acc of snap.accounts || []) {
    for (const pos of acc.positions || []) {
      if (pos.price_available && pos.quantity > 0 && pos.market_value_base > 0 && pos.symbol) {
        symbols.add(pos.symbol.trim().toUpperCase());
      }
    }
  }
  if (symbols.size === 0) {
    positionHistoryMap.set({});
    return;
  }

  const seq = ++historyFetchSeq;
  positionHistoryLoading.set(true);
  try {
    const entries = await Promise.all(
      Array.from(symbols).map(async (sym) => {
        try {
          const res = await dsaApi.getStockHistory(sym, 45);
          const validBars = (res.data || [])
            .filter((b) => Boolean(b.date) && Number.isFinite(b.close) && b.close > 0)
            .sort((a, b) => a.date.localeCompare(b.date));
          return [sym, validBars] as const;
        } catch {
          return [sym, [] as StockKLineItem[]] as const;
        }
      }),
    );
    if (seq !== historyFetchSeq) return;
    const nextMap: Record<string, StockKLineItem[]> = {};
    for (const [sym, bars] of entries) {
      if (bars.length > 0) {
        nextMap[sym] = bars;
      }
    }
    positionHistoryMap.set(nextMap);
  } finally {
    if (seq === historyFetchSeq) {
      positionHistoryLoading.set(false);
    }
  }
}

export async function refreshPortfolio(includeRealtime = true): Promise<void> {
  portfolioLoading.set(true);
  portfolioError.set(null);
  let loadedSnap: PortfolioSnapshotResponse | null = null;
  try {
    const snap = await dsaApi.getPortfolioSnapshot(includeRealtime);
    portfolioSnapshot.set(snap);
    loadedSnap = snap;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    portfolioError.set(msg);
  } finally {
    portfolioLoading.set(false);
  }
  if (loadedSnap) {
    await refreshPortfolioHistories(loadedSnap);
  } else {
    positionHistoryMap.set({});
  }
}

function scheduleTaskPoll(delayMs = 2500): void {
  if (taskPollTimer) {
    clearTimeout(taskPollTimer);
    taskPollTimer = null;
  }
  taskPollTimer = setTimeout(() => {
    taskPollTimer = null;
    void refreshTasks();
  }, delayMs);
}

export function dismissFinishedTask(taskId: string): void {
  finishedTaskBanners.update((list) => list.filter((item) => item.taskId !== taskId));
}

export function dismissAllFinishedTasks(): void {
  finishedTaskBanners.set([]);
}

export async function openReportForTask(stockCode: string, reportId?: number | null): Promise<void> {
  if (reportId != null) {
    openReportById(reportId);
    return;
  }
  await refreshHistory();
  const normalized = stockCode.trim().toUpperCase();
  const match = historyItems().find(
    (item) => item.stock_code.trim().toUpperCase() === normalized,
  );
  if (match) {
    openReportById(match.id);
  } else {
    switchReportsSubTab("reports");
  }
}

export const taskPopupAutoOpenSeq = signal(0);

function syncActiveWaveProgress(): void {
  const running = runningTasks();
  if (running.length === 0) {
    if (activeWaveTaskIds().length > 0) activeWaveTaskIds.set([]);
    if (activeWaveHighWaterPct() !== 0) activeWaveHighWaterPct.set(0);
    if (activeWaveLastSize() !== 0) activeWaveLastSize.set(0);
    return;
  }

  const runningMap = new Map<string, TaskItem>();
  for (const t of running) {
    runningMap.set(t.task_id, t);
  }

  let waveIds = activeWaveTaskIds();
  let waveChanged = false;
  for (const t of running) {
    if (!waveIds.includes(t.task_id)) {
      waveIds = [...waveIds, t.task_id];
      waveChanged = true;
    }
  }
  if (waveChanged) {
    activeWaveTaskIds.set(waveIds);
  }

  const totalSlots = waveIds.length;
  if (totalSlots === 0) {
    activeWaveHighWaterPct.set(0);
    activeWaveLastSize.set(0);
    return;
  }

  let sum = 0;
  for (const id of waveIds) {
    const runningItem = runningMap.get(id);
    if (runningItem) {
      sum += Math.min(98, Math.max(6, Number(runningItem.progress ?? 10)));
    } else {
      // Completed (non-cancelled) tasks in the current wave contribute 100%,
      // so partial completion always advances progress and never steps backward.
      sum += 100;
    }
  }
  const rawPct = Math.min(99, Math.round(sum / totalSlots));
  const prevSize = activeWaveLastSize();
  const nextPct =
    totalSlots > prevSize ? rawPct : Math.max(activeWaveHighWaterPct(), rawPct);
  activeWaveLastSize.set(totalSlots);
  activeWaveHighWaterPct.set(nextPct);
}

export function waveProgressPct(): number {
  const running = runningTasks();
  if (running.length === 0) return 0;
  const cached = activeWaveHighWaterPct();
  if (cached > 0) return cached;
  const sum = running.reduce(
    (acc, t) => acc + Math.min(98, Math.max(6, Number(t.progress ?? 10))),
    0,
  );
  return Math.round(sum / running.length);
}

export async function cancelRunningTask(taskId: string): Promise<void> {
  const id = (taskId || "").trim();
  if (!id || cancellingTaskIds().includes(id)) return;
  const target = activeTasks().find((t) => t.task_id === id);
  const label = target
    ? target.stock_name
      ? `${target.stock_name}（${target.stock_code}）`
      : target.stock_code
    : "该分析任务";

  cancellingTaskIds.update((prev) => (prev.includes(id) ? prev : [...prev, id]));
  notifiedFinishedTaskIds.add(id);
  trackedTaskIds.delete(id);
  try {
    await dsaApi.cancelTask(id);
    activeTasks.update((prev) =>
      prev.map((t) =>
        t.task_id === id
          ? { ...t, status: "cancelled", message: "已取消分析" }
          : t,
      ),
    );
    activeWaveTaskIds.update((prev) => prev.filter((x) => x !== id));
    syncActiveWaveProgress();
    showNotice("info", `已取消 ${label} 的分析任务。`, 4000);
    void refreshTasks();
  } catch (err) {
    notifiedFinishedTaskIds.delete(id);
    trackedTaskIds.add(id);
    showNotice(
      "error",
      `取消失败：${err instanceof Error ? err.message : String(err)}`,
      5000,
    );
  } finally {
    cancellingTaskIds.update((prev) => prev.filter((x) => x !== id));
  }
}

export async function cancelAllRunningTasks(): Promise<void> {
  const targets = runningTasks();
  if (targets.length === 0) return;
  let cancelledCount = 0;
  for (const t of targets) {
    const id = t.task_id;
    if (cancellingTaskIds().includes(id)) continue;
    cancellingTaskIds.update((prev) => (prev.includes(id) ? prev : [...prev, id]));
    notifiedFinishedTaskIds.add(id);
    trackedTaskIds.delete(id);
    try {
      await dsaApi.cancelTask(id);
      cancelledCount += 1;
    } catch {
      // ignore individual failure and continue cancelling the rest
    } finally {
      cancellingTaskIds.update((prev) => prev.filter((x) => x !== id));
    }
  }
  activeTasks.update((prev) =>
    prev.map((t) =>
      targets.some((x) => x.task_id === t.task_id)
        ? { ...t, status: "cancelled", message: "已取消分析" }
        : t,
    ),
  );
  activeWaveTaskIds.set([]);
  activeWaveHighWaterPct.set(0);
  activeWaveLastSize.set(0);
  if (cancelledCount > 0) {
    showNotice("info", `已取消全部 ${cancelledCount} 项进行中的分析任务。`, 4500);
  }
  void refreshTasks();
}

export function trackSubmittedTask(
  taskId: string,
  stockCode: string,
  stockName?: string | null,
  skills?: string[] | null,
): void {
  const id = (taskId || "").trim();
  const displayName = (stockName || "").trim() || null;
  if (id) {
    trackedTaskIds.add(id);
    // Insert optimistic pending item immediately so the top-bar task pill updates at once
    const exists = activeTasks().some((t) => t.task_id === id);
    if (!exists) {
      activeTasks.update((prev) => [
        {
          task_id: id,
          stock_code: stockCode,
          stock_name: displayName,
          skills: skills && skills.length > 0 ? skills : undefined,
          status: "pending",
          progress: 5,
          message: `${displayName || stockCode}：已加入分析队列，等待执行...`,
        },
        ...prev,
      ]);
      taskPopupAutoOpenSeq.update((n) => n + 1);
    }
    syncActiveWaveProgress();
  }
  void refreshTasks();
  scheduleTaskPoll(1500);
}

export async function refreshTasks(): Promise<void> {
  try {
    const res = await dsaApi.getTasks(15);
    const tasks = (res.tasks || []).filter(
      (t) => t.report_type !== "screening_screen" && t.stock_code !== "screening_screen",
    );
    activeTasks.set(tasks);

    // Track any already-running tasks discovered on initial load/refresh
    for (const t of tasks) {
      if (t.status === "pending" || t.status === "processing") {
        trackedTaskIds.add(t.task_id);
      } else if (t.status === "cancelled") {
        notifiedFinishedTaskIds.add(t.task_id);
        trackedTaskIds.delete(t.task_id);
        activeWaveTaskIds.update((prev) => prev.filter((x) => x !== t.task_id));
      }
    }

    syncActiveWaveProgress();

    // Detect newly completed or failed tracked tasks
    const newlyCompleted: TaskItem[] = [];
    const newlyFailed: TaskItem[] = [];
    for (const t of tasks) {
      if (!trackedTaskIds.has(t.task_id) || notifiedFinishedTaskIds.has(t.task_id)) {
        continue;
      }
      if (t.status === "completed") {
        notifiedFinishedTaskIds.add(t.task_id);
        trackedTaskIds.delete(t.task_id);
        newlyCompleted.push(t);
      } else if (t.status === "failed") {
        notifiedFinishedTaskIds.add(t.task_id);
        trackedTaskIds.delete(t.task_id);
        newlyFailed.push(t);
      }
    }

    let newCompletedBanners: FinishedTaskBanner[] = [];
    if (newlyCompleted.length > 0) {
      await refreshHistory();
      const latestHistory = historyItems();
      newCompletedBanners = newlyCompleted.map((t) => {
        const isMarketReviewTask =
          t.stock_code === "market_review" || t.report_type === "market_review";
        const targetSym = normalizeStockSymbolKey(t.stock_code);
        const targetSkill = (t.skills || []).map((s) => s.trim()).filter(Boolean)[0] || "";
        const matchedReport = isMarketReviewTask
          ? (t.region
              ? latestHistory.find(
                  (h) => h.report_type === "market_review" && h.region === t.region,
                )
              : undefined) ??
            latestHistory.find((h) => h.report_type === "market_review")
          : (targetSkill
              ? latestHistory.find(
                  (h) =>
                    normalizeStockSymbolKey(h.stock_code) === targetSym &&
                    (h.skills || []).includes(targetSkill),
                )
              : undefined) ??
            latestHistory.find(
              (h) => normalizeStockSymbolKey(h.stock_code) === targetSym,
            );
        const reusedNote =
          t.message && t.message.includes("已复用") ? t.message : null;
        return {
          taskId: t.task_id,
          stockCode: t.stock_code,
          stockName: t.stock_name || matchedReport?.stock_name || null,
          status: "completed",
          note: reusedNote,
          reportId: matchedReport?.id ?? null,
          skills: t.skills ?? matchedReport?.skills ?? null,
        };
      });
      finishedTaskBanners.update((prev) => [
        ...newCompletedBanners,
        ...prev.filter((p) => !newCompletedBanners.some((n) => n.taskId === p.taskId)),
      ].slice(0, 12));
    }

    let newFailedBanners: FinishedTaskBanner[] = [];
    if (newlyFailed.length > 0) {
      newFailedBanners = newlyFailed.map((t) => ({
        taskId: t.task_id,
        stockCode: t.stock_code,
        stockName: t.stock_name || null,
        status: "failed",
        error: t.error || t.message || "分析执行失败",
        skills: t.skills ?? null,
      }));
      finishedTaskBanners.update((prev) => [
        ...newFailedBanners,
        ...prev.filter((p) => !newFailedBanners.some((n) => n.taskId === p.taskId)),
      ].slice(0, 12));
    }

    if (newCompletedBanners.length > 0 && newFailedBanners.length > 0) {
      const firstFail = newFailedBanners[0];
      const firstDone = newCompletedBanners[0];
      showNotice(
        "warning",
        `已完成 ${newCompletedBanners.length} 只分析，${newFailedBanners.length} 只失败（${firstFail.stockName || firstFail.stockCode}：${firstFail.error}）。`,
        8000,
        firstDone.reportId != null
          ? {
              label: "查看报告",
              onPress: () => openReportById(firstDone.reportId!),
            }
          : undefined,
      );
    } else if (newCompletedBanners.length > 0) {
      const first = newCompletedBanners[0];
      const isMarketReviewDone = first.stockCode === "market_review";
      const label = isMarketReviewDone
        ? first.stockName || "大盘复盘"
        : first.stockName
          ? `${first.stockName}（${first.stockCode}）`
          : first.stockCode;
      showNotice(
        "success",
        newCompletedBanners.length === 1
          ? first.note
            ? `${label}：${first.note}`
            : isMarketReviewDone
              ? `${label}已完成，报告已更新。`
              : `${label} 分析完成，报告与买点已更新。`
          : `已完成 ${newCompletedBanners.length} 项分析（含 ${label}），报告已更新。`,
        8000,
        first.reportId != null
          ? {
              label: "查看报告",
              onPress: () => openReportById(first.reportId!),
            }
          : undefined,
      );
    } else if (newFailedBanners.length > 0) {
      const firstFail = newFailedBanners[0];
      const failLabel = firstFail.stockName
        ? `${firstFail.stockName}（${firstFail.stockCode}）`
        : firstFail.stockCode;
      showNotice(
        "error",
        newFailedBanners.length === 1
          ? `${failLabel} 分析失败：${firstFail.error}`
          : `${newFailedBanners.length} 只股票分析失败（${failLabel}：${firstFail.error}）`,
        8000,
      );
    }

    const hasRunning =
      (res.pending || 0) > 0 ||
      (res.processing || 0) > 0 ||
      tasks.some((t) => t.status === "pending" || t.status === "processing");
    if (hasRunning) {
      scheduleTaskPoll(2500);
    } else if (taskPollTimer) {
      clearTimeout(taskPollTimer);
      taskPollTimer = null;
    }
  } catch {
    // Keep polling if we still have tracked in-flight tasks so completion/failure toast isn't lost.
    if (trackedTaskIds.size > 0) {
      scheduleTaskPoll(3000);
    }
  }
}

export async function refreshHistory(
  stockCode?: string,
  startDate?: string,
): Promise<void> {
  historyLoading.set(true);
  try {
    const res = await dsaApi.getHistory(1, 100, stockCode, startDate);
    historyItems.set(res.items || []);
    historyTotal.set(res.total || 0);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showNotice("error", `加载报告失败：${msg}`);
  } finally {
    historyLoading.set(false);
  }
}

export async function refreshSkills(): Promise<void> {
  try {
    const res = await dsaApi.getSkills();
    const list = res.skills || [];
    if (list.length > 0) {
      availableSkills.set(list);
      const preferred = list.find((s) => s.id === "wyckoff_chan_dow") || list[0];
      if (!list.some((s) => s.id === selectedSkillId())) {
        selectedSkillId.set(preferred.id);
      }
      if (!list.some((s) => s.id === chatSkillId())) {
        chatSkillId.set(preferred.id);
      }
    }
  } catch {
    // Keep fallback built-in skills list if backend endpoint unavailable.
  }
}

export async function refreshDashboardAll(): Promise<void> {
  await Promise.all([
    refreshPortfolio(true),
    refreshTasks(),
    refreshHistory(),
    refreshSkills(),
    refreshScheduledStockList(),
  ]);
}
