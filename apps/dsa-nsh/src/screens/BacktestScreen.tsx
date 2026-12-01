import { Canvas, computed, effect, signal, Text, View, windowSize, type JSX } from "nsh";
import { Button, Slider } from "nsh/base";
import {
  dsaApi,
  type BacktestPerformanceMetrics,
  type BacktestResultItem,
  type FrameworkPerformanceItem,
  type PendingBacktestItem,
} from "../api/dsa";
import {
  ExpandChevronBadge,
  GoogleButton,
  GoogleCard,
  GoogleChip,
  GooglePagination,
  MetricTile,
  StatusPill,
} from "../components/GooglePrimitives";
import { resolveStockQuery, StockSearchInput } from "../components/StockSearchInput";
import {
  coreSkills,
  flatPositions,
  formatReportFrameworkLabel,
  formatSkillName,
  historyItems,
  normalizeStockSymbolKey,
  openReportById,
  registerTabRefresh,
  showNotice,
} from "../state/appStore";
import { GA } from "../theme/googleAccount";
import { formatPct, formatSignedPct } from "../utils/format";
import { normalizeCanonicalAdvice } from "../utils/multiFrameworkReport";

const MIN_WINDOW_DAYS = 1;
const MAX_WINDOW_DAYS = 20;

function clampWindowDays(raw: number): number {
  if (!Number.isFinite(raw)) return 10;
  return Math.max(MIN_WINDOW_DAYS, Math.min(MAX_WINDOW_DAYS, Math.round(raw)));
}

function outcomeTone(
  outcome: string | null | undefined,
  status: string,
): "gain" | "loss" | "warning" | "neutral" {
  if (status !== "completed") return "warning";
  if (outcome === "win") return "gain";
  if (outcome === "loss") return "loss";
  return "neutral";
}

function outcomeLabel(outcome: string | null | undefined, status: string): string {
  if (
    status === "insufficient" ||
    status === "insufficient_data" ||
    status === "insufficient_forward_bars" ||
    status === "unable"
  ) {
    return "待验证";
  }
  if (status === "error") return "评估异常";
  if (outcome === "win") return "命中";
  if (outcome === "loss") return "未命中";
  if (outcome === "neutral") return "中性";
  return status || "--";
}

function inferPositionType(item: {
  position_recommendation?: string | null;
  operation_advice?: string | null;
  action_label?: string | null;
}): "long" | "cash" {
  const rec = (item.position_recommendation || "").trim().toLowerCase();
  if (rec === "long") return "long";
  if (rec === "cash") return "cash";
  const text = `${item.operation_advice || ""} ${item.action_label || ""}`.toLowerCase();
  if (
    text.includes("卖出") ||
    text.includes("减仓") ||
    text.includes("观望") ||
    text.includes("回避") ||
    text.includes("清仓") ||
    text.includes("sell") ||
    text.includes("wait") ||
    text.includes("avoid")
  ) {
    return "cash";
  }
  if (
    text.includes("买入") ||
    text.includes("加仓") ||
    text.includes("低吸") ||
    text.includes("建仓") ||
    text.includes("持有") ||
    text.includes("持股") ||
    text.includes("buy") ||
    text.includes("hold")
  ) {
    return "long";
  }
  return "cash";
}

function avgFinite(values: Array<number | null | undefined>): number | null {
  const nums = values
    .map((v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null))
    .filter((v): v is number => v !== null);
  if (nums.length === 0) return null;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
}

interface EffectiveSummaryMetrics {
  completedCount: number;
  winCount: number;
  lossCount: number;
  neutralCount: number;
  longCount: number;
  cashCount: number;
  directionAccuracyPct: number | null;
  avgStockReturnPct: number | null;
  avgSimReturnPct: number | null;
  excessReturnPct: number | null;
  avgLongReturnPct: number | null;
  cashAvoidRatePct: number | null;
  avgCashAvoidedPct: number | null;
  tpRate: number | null;
  slRate: number | null;
}

function aggregateItemsToMetrics(rows: BacktestResultItem[]): EffectiveSummaryMetrics {
  const completed = rows.filter(
    (r) => r.eval_status === "completed" && r.report_type !== "market_review",
  );
  const winCount = completed.filter((r) => r.outcome === "win").length;
  const lossCount = completed.filter((r) => r.outcome === "loss").length;
  const neutralCount = completed.filter((r) => r.outcome === "neutral").length;

  let dirCorrect = 0;
  let dirTotal = 0;
  for (const r of completed) {
    if (r.direction_correct === true) {
      dirCorrect += 1;
      dirTotal += 1;
    } else if (r.direction_correct === false) {
      dirTotal += 1;
    } else if (r.outcome === "win") {
      dirCorrect += 1;
      dirTotal += 1;
    } else if (r.outcome === "loss") {
      dirTotal += 1;
    }
  }

  const longRows = completed.filter((r) => inferPositionType(r) === "long");
  const cashRows = completed.filter((r) => inferPositionType(r) === "cash");

  const avgStockReturnPct = avgFinite(completed.map((r) => r.stock_return_pct));
  const avgSimReturnPct = avgFinite(completed.map((r) => r.simulated_return_pct));
  const excessReturnPct = avgFinite(
    completed
      .filter((r) => r.simulated_return_pct != null && r.stock_return_pct != null)
      .map((r) => Number(r.simulated_return_pct) - Number(r.stock_return_pct)),
  );
  const avgLongReturnPct = avgFinite(
    longRows.map((r) =>
      r.simulated_return_pct != null ? r.simulated_return_pct : r.stock_return_pct,
    ),
  );

  const cashStockReturns = cashRows
    .map((r) => r.stock_return_pct)
    .filter((v): v is number => v != null && Number.isFinite(Number(v)))
    .map(Number);
  const cashAvoidCount = cashStockReturns.filter((v) => v <= 0).length;
  const cashAvoidRatePct =
    cashStockReturns.length > 0
      ? Math.round((cashAvoidCount / cashStockReturns.length) * 10000) / 100
      : null;
  const avgCashAvoidedPct = avgFinite(cashStockReturns.map((v) => -v));

  const tpApplicable = longRows.filter((r) => r.hit_take_profit != null);
  const slApplicable = longRows.filter((r) => r.hit_stop_loss != null);
  const tpRate =
    tpApplicable.length > 0
      ? Math.round(
          (tpApplicable.filter((r) => r.hit_take_profit === true).length /
            tpApplicable.length) *
            10000,
        ) / 100
      : null;
  const slRate =
    slApplicable.length > 0
      ? Math.round(
          (slApplicable.filter((r) => r.hit_stop_loss === true).length /
            slApplicable.length) *
            10000,
        ) / 100
      : null;

  return {
    completedCount: completed.length,
    winCount,
    lossCount,
    neutralCount,
    longCount: longRows.length,
    cashCount: cashRows.length,
    directionAccuracyPct:
      dirTotal > 0 ? Math.round((dirCorrect / dirTotal) * 10000) / 100 : null,
    avgStockReturnPct,
    avgSimReturnPct,
    excessReturnPct,
    avgLongReturnPct,
    cashAvoidRatePct,
    avgCashAvoidedPct,
    tpRate,
    slRate,
  };
}

interface FrameworkCardStat {
  id: string;
  name: string;
  totalCount: number;
  completedCount: number;
  directionAccuracyPct: number | null;
  excessReturnPct: number | null;
  avgLongReturnPct: number | null;
  avgSimReturnPct: number | null;
}

function formatPriceVal(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(Number(val))) return "--";
  return Number(val).toFixed(2);
}

function pctFromStart(
  target: number | null | undefined,
  start: number | null | undefined,
): number | null {
  if (
    target == null ||
    start == null ||
    !Number.isFinite(Number(target)) ||
    !Number.isFinite(Number(start)) ||
    Number(start) <= 0
  ) {
    return null;
  }
  return ((Number(target) - Number(start)) / Number(start)) * 100;
}

function buildPostMortemInsight(item: BacktestResultItem): {
  tone: "gain" | "loss" | "warning" | "neutral";
  text: string;
} | null {
  const pos = inferPositionType(item);
  const stockRet = item.stock_return_pct;
  const maxUpside = pctFromStart(item.max_high, item.start_price);
  const maxDrawdown = pctFromStart(item.min_low, item.start_price);

  if (pos === "long") {
    if (item.hit_stop_loss && stockRet != null && stockRet > 2) {
      return {
        tone: "warning",
        text: `先触止损后反弹：窗口最低回撤 ${formatSignedPct(maxDrawdown)} 触发止损，期末反涨 ${formatSignedPct(stockRet)}（止损位偏紧）`,
      };
    }
    if (
      !item.hit_take_profit &&
      item.take_profit != null &&
      maxUpside != null &&
      maxUpside >= 4 &&
      stockRet != null &&
      stockRet <= 0
    ) {
      return {
        tone: "warning",
        text: `冲高回落未达止盈：盘中最高冲高 ${formatSignedPct(maxUpside)} 未触及止盈价 ${formatPriceVal(item.take_profit)}，期末回落至 ${formatSignedPct(stockRet)}`,
      };
    }
    if (item.hit_take_profit) {
      const daysTxt =
        item.first_hit_trading_days != null
          ? `第 ${item.first_hit_trading_days} 个交易日`
          : "窗口期内";
      return {
        tone: "gain",
        text: `兑现止盈目标：${daysTxt}触及止盈位 ${formatPriceVal(item.take_profit)}，锁定收益 ${formatSignedPct(item.simulated_return_pct)}`,
      };
    }
  } else if (stockRet != null) {
    if (stockRet <= -2) {
      return {
        tone: "gain",
        text: `成功空仓避险：窗口期标的下跌 ${formatSignedPct(stockRet)}${maxDrawdown != null ? `（盘中最大回撤 ${formatSignedPct(maxDrawdown)}）` : ""}`,
      };
    }
    if (stockRet >= 5) {
      return {
        tone: "loss",
        text: `踏空上涨行情：AI 建议观望/防守期间标的上涨 ${formatSignedPct(stockRet)}`,
      };
    }
  }
  return null;
}

// Persisted Backtest view state across navigation and sub-tab switches
const filterCode = signal("");
const activeSymbolFilter = signal("");
const holdingsOnly = signal(false);
const selectedWindow = signal<number>(10);
const sliderDraftWindow = signal<number>(10);
const selectedFramework = signal<string>("all");
const page = signal(1);
const pendingPage = signal(1);
const total = signal(0);
const results = signal<BacktestResultItem[]>([]);
const serverPendingItems = signal<PendingBacktestItem[] | null>(null);
const metrics = signal<BacktestPerformanceMetrics | null>(null);
const pendingExpanded = signal(false);
const expandedRowKeys = signal<Record<string, boolean>>({});
const settledWindows = new Set<number>();
const resultsWindow = signal<number | null>(null);

export function BacktestScreen(props: { headerLeft?: JSX.Element } = {}) {
  const isWide = () => windowSize().width >= 840;

  const loading = signal(false);
  const settlingWindow = signal<number | null>(null);

  const pageSize = 10;
  const COMPUTING_HINT_DELAY_MS = 250;
  let latestLoadSeq = 0;
  let latestSettleSeq = 0;
  const showComputingHint = signal(false);

  const isCurrentWindowBusy = computed<boolean>(
    () =>
      loading() ||
      (settlingWindow() === selectedWindow() && results().length === 0),
  );

  effect(() => {
    const busy = isCurrentWindowBusy();
    const win = selectedWindow();
    if (!busy) {
      showComputingHint.set(false);
      return;
    }
    showComputingHint.set(false);
    const timer = setTimeout(() => {
      if (isCurrentWindowBusy() && selectedWindow() === win) {
        if (resultsWindow() !== win) {
          results.set([]);
          serverPendingItems.set([]);
          total.set(0);
          metrics.set(null);
        }
        showComputingHint.set(true);
      }
    }, COMPUTING_HINT_DELAY_MS);
    return () => clearTimeout(timer);
  });

  const holdingKeySet = computed<Set<string>>(() => {
    const set = new Set<string>();
    for (const p of flatPositions()) {
      const key = normalizeStockSymbolKey(p.symbol);
      if (key) set.add(key);
    }
    return set;
  });

  const holdingSymbols = computed<string[]>(() =>
    flatPositions()
      .map((p) => p.symbol.trim())
      .filter(Boolean),
  );

  const loadBacktestData = async (targetPage = 1, overrideSymbol?: string) => {
    const seq = ++latestLoadSeq;
    const targetWindow = selectedWindow();
    loading.set(true);
    try {
      const rawInput = (
        overrideSymbol !== undefined ? overrideSymbol : filterCode()
      ).trim();
      let symbol = "";
      if (rawInput) {
        const resolved = await resolveStockQuery(rawInput);
        if (seq !== latestLoadSeq) return;
        symbol = resolved.symbol || rawInput;
      }
      activeSymbolFilter.set(symbol);

      const useHoldings = !symbol && holdingsOnly() && holdingSymbols().length > 0;
      const codes = useHoldings ? holdingSymbols() : undefined;
      const fw = selectedFramework() !== "all" ? selectedFramework() : undefined;

      const [resList, perf] = await Promise.all([
        dsaApi.getBacktestResults({
          code: symbol || undefined,
          codes,
          evalWindowDays: targetWindow,
          evalStatus: "completed",
          skill: fw,
          includePending: targetPage === 1,
          page: targetPage,
          limit: pageSize,
        }),
        dsaApi.getBacktestPerformance(symbol || undefined, targetWindow, {
          codes,
          skill: fw,
        }),
      ]);

      // Guard against out-of-order responses when user slides rapidly (e.g. 10d -> 1d)
      if (seq !== latestLoadSeq || selectedWindow() !== targetWindow) {
        return;
      }

      results.set(resList.items || []);
      resultsWindow.set(targetWindow);
      if (targetPage === 1) {
        serverPendingItems.set(
          Array.isArray(resList.pending_items) ? resList.pending_items : null,
        );
      }
      total.set(resList.total || 0);
      page.set(resList.page || targetPage);
      metrics.set(perf);
    } catch (err) {
      if (seq !== latestLoadSeq) return;
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `加载回测数据失败：${msg}`);
    } finally {
      if (seq === latestLoadSeq) {
        loading.set(false);
      }
    }
  };

  const settleWindowInBackground = async (windowDays: number, forceCheck = false) => {
    if (!forceCheck && settledWindows.has(windowDays)) return;
    const settleSeq = ++latestSettleSeq;
    settlingWindow.set(windowDays);
    try {
      const res = await dsaApi.runBacktest({
        eval_window_days: windowDays,
        force: false,
        min_age_days: 0,
      });
      settledWindows.add(windowDays);
      if (selectedWindow() === windowDays && (res.completed || 0) > 0) {
        await loadBacktestData(page());
      }
    } catch {
      // Silent best-effort auto-settlement: never block reading existing backtest data.
    } finally {
      if (settleSeq === latestSettleSeq) {
        settlingWindow.set(null);
      }
    }
  };

  registerTabRefresh("backtest", async () => {
    const win = selectedWindow();
    settledWindows.delete(win);
    await settleWindowInBackground(win, true);
    await loadBacktestData(page());
  });

  void loadBacktestData(page());
  void settleWindowInBackground(selectedWindow());

  const returnColor = (val: number | null | undefined) => {
    if (val == null || !Number.isFinite(Number(val)) || Number(val) === 0) {
      return GA.textPrimary;
    }
    return Number(val) > 0 ? GA.gain : GA.loss;
  };

  const matchesActiveClientFilters = (item: {
    code: string;
    skills?: string[] | null;
    report_type?: string | null;
  }): boolean => {
    if (item.report_type === "market_review") return false;
    const sym = activeSymbolFilter().trim();
    if (sym) {
      if (normalizeStockSymbolKey(item.code) !== normalizeStockSymbolKey(sym)) {
        return false;
      }
    } else if (holdingsOnly()) {
      if (!holdingKeySet().has(normalizeStockSymbolKey(item.code))) {
        return false;
      }
    }
    const fw = selectedFramework();
    if (fw && fw !== "all") {
      const skills = (item.skills || []).map((s) => s.trim()).filter(Boolean);
      if (fw === "default") {
        return skills.length === 0;
      }
      return skills.includes(fw);
    }
    return true;
  };

  const displayedResults = computed<BacktestResultItem[]>(() =>
    results().filter(
      (item) => item.eval_status === "completed" && matchesActiveClientFilters(item),
    ),
  );

  const displayedPendingItems = computed<PendingBacktestItem[]>(() => {
    const fromServer = serverPendingItems();
    if (fromServer !== null) {
      return fromServer.filter((p) => matchesActiveClientFilters(p));
    }
    // Fallback for lightweight mock environments without `pending_items`:
    const completedIds = new Set(
      results()
        .filter((r) => r.eval_status === "completed")
        .map((r) => r.analysis_history_id),
    );
    const win = selectedWindow();
    const list: PendingBacktestItem[] = [];
    for (const h of historyItems()) {
      if (h.report_type === "market_review") continue;
      if (completedIds.has(h.id)) continue;
      const candidate: PendingBacktestItem = {
        analysis_history_id: h.id,
        code: h.stock_code,
        stock_name: h.stock_name,
        analysis_date: h.created_at ? h.created_at.slice(0, 10) : null,
        eval_window_days: win,
        elapsed_trading_days: 0,
        remaining_trading_days: win,
        operation_advice: h.operation_advice,
        trend_prediction: h.trend_prediction,
        report_type: h.report_type,
        skills: h.skills ?? null,
      };
      if (matchesActiveClientFilters(candidate)) {
        list.push(candidate);
      }
    }
    return list;
  });

  const frameworkStats = computed<FrameworkCardStat[]>(() => {
    const perfBreakdown = metrics()?.framework_breakdown;
    if (perfBreakdown && perfBreakdown.length > 0) {
      const byId = new Map<string, FrameworkPerformanceItem>(
        perfBreakdown.map((f) => [f.id, f]),
      );
      const cards: FrameworkCardStat[] = [];
      const seen = new Set<string>();

      for (const core of coreSkills()) {
        seen.add(core.id);
        const b = byId.get(core.id);
        cards.push({
          id: core.id,
          name: core.name,
          totalCount: b?.total_count ?? 0,
          completedCount: b?.completed_count ?? 0,
          directionAccuracyPct: b?.direction_accuracy_pct ?? null,
          excessReturnPct:
            b?.excess_return_pct ??
            (b?.avg_simulated_return_pct != null && b?.avg_stock_return_pct != null
              ? Math.round((b.avg_simulated_return_pct - b.avg_stock_return_pct) * 100) /
                100
              : null),
          avgLongReturnPct: b?.avg_long_return_pct ?? null,
          avgSimReturnPct: b?.avg_simulated_return_pct ?? null,
        });
      }

      for (const b of perfBreakdown) {
        if (seen.has(b.id) || (b.total_count ?? 0) <= 0) continue;
        cards.push({
          id: b.id,
          name: b.id === "default" ? "默认综合分析" : formatSkillName(b.id),
          totalCount: b.total_count,
          completedCount: b.completed_count,
          directionAccuracyPct: b.direction_accuracy_pct ?? null,
          excessReturnPct:
            b.excess_return_pct ??
            (b.avg_simulated_return_pct != null && b.avg_stock_return_pct != null
              ? Math.round((b.avg_simulated_return_pct - b.avg_stock_return_pct) * 100) /
                100
              : null),
          avgLongReturnPct: b.avg_long_return_pct ?? null,
          avgSimReturnPct: b.avg_simulated_return_pct ?? null,
        });
      }
      return cards;
    }

    // Fallback client aggregation when backend `framework_breakdown` is absent
    const baseRows = results().filter((r) => {
      if (r.report_type === "market_review") return false;
      const sym = activeSymbolFilter().trim();
      if (sym) {
        return normalizeStockSymbolKey(r.code) === normalizeStockSymbolKey(sym);
      }
      if (holdingsOnly()) {
        return holdingKeySet().has(normalizeStockSymbolKey(r.code));
      }
      return true;
    });
    if (baseRows.length === 0) return [];

    const buckets = new Map<string, BacktestResultItem[]>();
    for (const core of coreSkills()) {
      buckets.set(core.id, []);
    }
    for (const item of baseRows) {
      const skills = (item.skills || []).map((s) => s.trim()).filter(Boolean);
      if (skills.length > 0) {
        for (const sid of skills) {
          const arr = buckets.get(sid) ?? [];
          arr.push(item);
          buckets.set(sid, arr);
        }
      } else {
        const arr = buckets.get("default") ?? [];
        arr.push(item);
        buckets.set("default", arr);
      }
    }

    return Array.from(buckets.entries())
      .filter(([id, arr]) => arr.length > 0 || coreSkills().some((c) => c.id === id))
      .map(([id, arr]) => {
        const agg = aggregateItemsToMetrics(arr);
        return {
          id,
          name: id === "default" ? "默认综合分析" : formatSkillName(id),
          totalCount: arr.length,
          completedCount: agg.completedCount,
          directionAccuracyPct: agg.directionAccuracyPct,
          excessReturnPct: agg.excessReturnPct,
          avgLongReturnPct: agg.avgLongReturnPct,
          avgSimReturnPct: agg.avgSimReturnPct,
        };
      });
  });

  const effectiveMetrics = computed<EffectiveSummaryMetrics>(() => {
    const perf = metrics();
    const hasSubFilter =
      selectedFramework() !== "all" ||
      holdingsOnly() ||
      Boolean(activeSymbolFilter().trim());
    const serverSupportsBreakdown = Boolean(
      perf?.framework_breakdown && perf.framework_breakdown.length > 0,
    );

    if (perf && (!hasSubFilter || serverSupportsBreakdown)) {
      const sim = perf.avg_simulated_return_pct ?? null;
      const bench = perf.avg_stock_return_pct ?? null;
      const excess =
        perf.excess_return_pct !== undefined && perf.excess_return_pct !== null
          ? perf.excess_return_pct
          : sim != null && bench != null
            ? Math.round((sim - bench) * 100) / 100
            : null;
      const fallbackClient =
        perf.avg_long_return_pct == null &&
        perf.cash_avoid_rate_pct == null &&
        displayedResults().length > 0
          ? aggregateItemsToMetrics(displayedResults())
          : null;

      return {
        completedCount: perf.completed_count ?? 0,
        winCount: perf.win_count ?? 0,
        lossCount: perf.loss_count ?? 0,
        neutralCount: perf.neutral_count ?? 0,
        longCount: perf.long_count ?? fallbackClient?.longCount ?? perf.completed_count ?? 0,
        cashCount: perf.cash_count ?? fallbackClient?.cashCount ?? 0,
        directionAccuracyPct: perf.direction_accuracy_pct ?? null,
        avgStockReturnPct: bench,
        avgSimReturnPct: sim,
        excessReturnPct: excess,
        avgLongReturnPct:
          perf.avg_long_return_pct ?? fallbackClient?.avgLongReturnPct ?? sim,
        cashAvoidRatePct:
          perf.cash_avoid_rate_pct ?? fallbackClient?.cashAvoidRatePct ?? null,
        avgCashAvoidedPct:
          perf.avg_cash_avoided_pct ?? fallbackClient?.avgCashAvoidedPct ?? null,
        tpRate: perf.take_profit_trigger_rate ?? null,
        slRate: perf.stop_loss_trigger_rate ?? null,
      };
    }

    return aggregateItemsToMetrics(displayedResults());
  });

  const hasActiveFilters = () =>
    Boolean(filterCode().trim()) ||
    Boolean(activeSymbolFilter().trim()) ||
    holdingsOnly() ||
    selectedFramework() !== "all";

  const handleSelectFramework = (id: string) => {
    const next = selectedFramework() === id ? "all" : id;
    selectedFramework.set(next);
    pendingPage.set(1);
    void loadBacktestData(1);
  };

  const handleToggleHoldingsOnly = () => {
    const next = !holdingsOnly();
    holdingsOnly.set(next);
    pendingPage.set(1);
    if (next && filterCode().trim()) {
      filterCode.set("");
      activeSymbolFilter.set("");
    }
    void loadBacktestData(1, "");
  };

  const handleResetFilters = () => {
    filterCode.set("");
    activeSymbolFilter.set("");
    holdingsOnly.set(false);
    selectedFramework.set("all");
    pendingPage.set(1);
    void loadBacktestData(1, "");
  };

  const toggleRowExpanded = (rowKey: string) => {
    const cur = expandedRowKeys();
    expandedRowKeys.set({ ...cur, [rowKey]: !cur[rowKey] });
  };

  const isRowExpanded = (rowKey: string): boolean => Boolean(expandedRowKeys()[rowKey]);

  const effectiveTotalCount = () => {
    const serverSupportsBreakdown = Boolean(
      metrics()?.framework_breakdown && metrics()!.framework_breakdown!.length > 0,
    );
    if (hasActiveFilters() && !serverSupportsBreakdown) {
      return displayedResults().length;
    }
    return Math.max(total(), displayedResults().length);
  };

  const commitWindowDays = (rawDays: number) => {
    const days = clampWindowDays(rawDays);
    sliderDraftWindow.set(days);
    if (selectedWindow() === days) return;
    selectedWindow.set(days);
    pendingPage.set(1);
    serverPendingItems.set([]);
    loading.set(true);
    void loadBacktestData(1);
    void settleWindowInBackground(days);
  };

  const pagedDisplayedResults = computed<BacktestResultItem[]>(() =>
    displayedResults().slice(0, pageSize),
  );

  const pendingTotalPages = computed(() =>
    Math.max(1, Math.ceil(displayedPendingItems().length / pageSize)),
  );

  const safePendingPage = computed(() =>
    Math.min(Math.max(1, pendingPage()), pendingTotalPages()),
  );

  const pagedPendingItems = computed<PendingBacktestItem[]>(() => {
    const start = (safePendingPage() - 1) * pageSize;
    return displayedPendingItems().slice(start, start + pageSize);
  });

  return (
    <View style={{ gap: 16 }}>
      {/* Header + 1-20 Trading Days Adjustable Slider */}
      <View
        style={{
          flexDirection: isWide() ? "row" : "column",
          alignItems: isWide() ? "center" : "flex-start",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <If
            when={props.headerLeft !== undefined}
            else={
              <Text style={{ color: GA.textPrimary, fontSize: 24, lineHeight: 30, fontWeight: "500" }}>
                回测验证
              </Text>
            }
          >
            {props.headerLeft}
          </If>
          <If when={showComputingHint()}>
            <StatusPill
              label={`正在计算 ${selectedWindow()} 日回测...`}
              tone="accent"
            />
          </If>
        </View>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            paddingHorizontal: 14,
            paddingVertical: 6,
            borderRadius: GA.radiusPill,
            backgroundColor: GA.surface,
            borderWidth: 1,
            borderColor: GA.border,
          }}
        >
          <Text style={{ color: GA.textSecondary, fontSize: 12, lineHeight: 16 }}>
            评估窗口
          </Text>

          <View
            style={{
              height: 24,
              minWidth: 74,
              paddingHorizontal: 10,
              borderRadius: GA.radiusPill,
              backgroundColor: GA.pillActiveBg,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              testID="backtest-window-value"
              style={{
                color: GA.pillActiveText,
                fontSize: 12,
                lineHeight: 15,
                fontWeight: "600",
                fontVariant: "tabular-nums",
              }}
            >
              {`${sliderDraftWindow()} 交易日`}
            </Text>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Button
              testID="backtest-window-dec"
              accessibilityLabel="减少1个交易日"
              disabled={selectedWindow() <= MIN_WINDOW_DAYS}
              onPress={() => commitWindowDays(selectedWindow() - 1)}
              style={{
                width: 24,
                height: 24,
                borderRadius: 12,
                backgroundColor: GA.surfaceElevated,
                borderWidth: 1,
                borderColor: GA.borderStrong,
                alignItems: "center",
                justifyContent: "center",
                cursor:
                  selectedWindow() <= MIN_WINDOW_DAYS ? "not-allowed" : "pointer",
                opacity: selectedWindow() <= MIN_WINDOW_DAYS ? 0.4 : 1,
              }}
              hoverStyle={{ backgroundColor: GA.surfaceHover }}
            >
              <Canvas
                style={{ width: 10, height: 10 }}
                draw={(cx, sz) => {
                  const w = sz.width;
                  const h = sz.height;
                  if (w <= 0 || h <= 0) return;
                  cx.clearRect(0, 0, w, h);
                  cx.save();
                  cx.strokeStyle = GA.textSecondary;
                  cx.lineWidth = 1.15;
                  cx.lineCap = "round";
                  cx.beginPath();
                  cx.moveTo(1, h / 2);
                  cx.lineTo(w - 1, h / 2);
                  cx.stroke();
                  cx.restore();
                }}
              />
            </Button>

            <Text
              style={{
                color: GA.textMuted,
                fontSize: 11,
                lineHeight: 14,
                fontVariant: "tabular-nums",
              }}
            >
              1
            </Text>

            <Slider
              testID="backtest-window-slider"
              accessibilityLabel="评估窗口交易日滑块"
              min={MIN_WINDOW_DAYS}
              max={MAX_WINDOW_DAYS}
              step={1}
              value={sliderDraftWindow()}
              style={{ width: isWide() ? 116 : 90 }}
              trackStyle={{
                width: "100%",
                height: 28,
                justifyContent: "center",
                cursor: "pointer",
              }}
              indicatorStyle={{
                width: "100%",
                height: 6,
                borderRadius: 3,
                backgroundColor: GA.borderStrong,
              }}
              rangeStyle={{
                height: 6,
                borderRadius: 3,
                backgroundColor: GA.accent,
              }}
              thumbStyle={{
                width: 18,
                height: 18,
                borderRadius: 9,
                backgroundColor: GA.accent,
                borderWidth: 2,
                borderColor: GA.surface,
                boxShadow: [{ x: 0, y: 2, blur: 6, color: "#00000070" }],
              }}
              onChange={(ev) => {
                const next =
                  typeof ev.value === "number" ? ev.value : ev.value[0];
                sliderDraftWindow.set(clampWindowDays(next));
              }}
              onChangeEnd={(ev) => {
                const next =
                  typeof ev.value === "number" ? ev.value : ev.value[0];
                commitWindowDays(next);
              }}
            />

            <Text
              style={{
                color: GA.textMuted,
                fontSize: 11,
                lineHeight: 14,
                fontVariant: "tabular-nums",
              }}
            >
              20
            </Text>

            <Button
              testID="backtest-window-inc"
              accessibilityLabel="增加1个交易日"
              disabled={selectedWindow() >= MAX_WINDOW_DAYS}
              onPress={() => commitWindowDays(selectedWindow() + 1)}
              style={{
                width: 24,
                height: 24,
                borderRadius: 12,
                backgroundColor: GA.surfaceElevated,
                borderWidth: 1,
                borderColor: GA.borderStrong,
                alignItems: "center",
                justifyContent: "center",
                cursor:
                  selectedWindow() >= MAX_WINDOW_DAYS ? "not-allowed" : "pointer",
                opacity: selectedWindow() >= MAX_WINDOW_DAYS ? 0.4 : 1,
              }}
              hoverStyle={{ backgroundColor: GA.surfaceHover }}
            >
              <Canvas
                style={{ width: 10, height: 10 }}
                draw={(cx, sz) => {
                  const w = sz.width;
                  const h = sz.height;
                  if (w <= 0 || h <= 0) return;
                  cx.clearRect(0, 0, w, h);
                  cx.save();
                  cx.strokeStyle = GA.textSecondary;
                  cx.lineWidth = 1.15;
                  cx.lineCap = "round";
                  cx.beginPath();
                  cx.moveTo(1, h / 2);
                  cx.lineTo(w - 1, h / 2);
                  cx.moveTo(w / 2, 1);
                  cx.lineTo(w / 2, h - 1);
                  cx.stroke();
                  cx.restore();
                }}
              />
            </Button>
          </View>
        </View>
      </View>

      {/* Top 4 Globally-Linked KPI Tiles with Hover Definition Tooltips */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <MetricTile
          label="方向准确率"
          helpTitle="方向准确率口径"
          helpText="以研报对应交易日收盘价为基准，检验 N 个交易日后真实涨跌方向是否与 AI 建议一致（设 ±2% 微幅震荡容错带，横盘中性样本不计入错判）。"
          helpTestID="backtest-help-accuracy"
          value={formatPct(effectiveMetrics().directionAccuracyPct)}
          valueColor={
            effectiveMetrics().directionAccuracyPct != null &&
            effectiveMetrics().directionAccuracyPct! >= 50
              ? GA.gain
              : GA.textPrimary
          }
          sub={
            effectiveMetrics().completedCount > 0
              ? `命中 ${effectiveMetrics().winCount} · 未中 ${effectiveMetrics().lossCount} · 共 ${effectiveMetrics().completedCount} 份`
              : !isCurrentWindowBusy()
                ? `已核验完毕 · 0 份满 ${selectedWindow()} 日`
                : showComputingHint()
                  ? "正在核验历史研报与后验行情..."
                  : "按后验涨跌检验方向"
          }
        />

        <MetricTile
          label="超额收益"
          helpTitle="超额收益口径"
          helpText="超额收益 = 按 AI 策略模拟收益 − 同期这批股票自然涨跌幅均值。正数代表跟随 AI（含止盈止损与空仓避险）跑赢了无脑死拿。"
          helpTestID="backtest-help-excess"
          value={formatSignedPct(effectiveMetrics().excessReturnPct)}
          valueColor={returnColor(effectiveMetrics().excessReturnPct)}
          sub={
            effectiveMetrics().avgSimReturnPct != null ||
            effectiveMetrics().avgStockReturnPct != null
              ? `模拟 ${formatSignedPct(effectiveMetrics().avgSimReturnPct)} · 标的 ${formatSignedPct(effectiveMetrics().avgStockReturnPct)}`
              : "相对同期标的涨跌"
          }
        />

        <MetricTile
          label="看多进攻收益"
          helpTitle="看多进攻收益口径"
          helpText="仅统计 AI 建议「买入 / 加仓 / 持有」样本的平均收益（剔除观望空仓 0% 的摊薄）；窗口内先触及止盈/止损位即按目标价结算，同日双触按保守风控计止损。"
          helpTestID="backtest-help-long"
          value={formatSignedPct(effectiveMetrics().avgLongReturnPct)}
          valueColor={returnColor(effectiveMetrics().avgLongReturnPct)}
          sub={
            effectiveMetrics().longCount > 0 || effectiveMetrics().tpRate != null
              ? `看多 ${effectiveMetrics().longCount} 次 · 止盈 ${formatPct(effectiveMetrics().tpRate)} / 止损 ${formatPct(effectiveMetrics().slRate)}`
              : "暂无看多建仓样本"
          }
        />

        <MetricTile
          label="观望避险胜率"
          helpTitle="观望避险胜率口径"
          helpText="仅统计 AI 建议「观望 / 减仓 / 卖出」的防守样本：主数值为同期标的未上涨（≤0%）的占比；下方「规避」为正代表成功躲过的平均跌幅，为负代表保守踏空涨幅。"
          helpTestID="backtest-help-defensive"
          value={
            effectiveMetrics().cashAvoidRatePct != null
              ? formatPct(effectiveMetrics().cashAvoidRatePct)
              : "--"
          }
          valueColor={
            effectiveMetrics().cashAvoidRatePct != null &&
            effectiveMetrics().cashAvoidRatePct! >= 50
              ? GA.gain
              : GA.textPrimary
          }
          sub={
            effectiveMetrics().cashCount > 0
              ? `防守 ${effectiveMetrics().cashCount} 次 · 规避 ${formatSignedPct(effectiveMetrics().avgCashAvoidedPct)}`
              : "暂无观望/看空样本"
          }
        />
      </View>

      {/* Full-Dataset Analysis Strategy Comparison */}
      <If when={frameworkStats().length > 0}>
        <GoogleCard
          title="分析策略对比"
          padding={16}
          right={
            <If when={selectedFramework() !== "all"}>
              <GoogleButton
                label="全部策略"
                variant="ghost"
                compact
                onPress={() => handleSelectFramework(selectedFramework())}
              />
            </If>
          }
        >
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <Each of={frameworkStats()} key={(fw) => fw.id}>
              {(fw) => {
                const active = () => selectedFramework() === fw().id;
                const primaryReturn = () =>
                  fw().excessReturnPct ?? fw().avgLongReturnPct ?? fw().avgSimReturnPct;
                const primaryReturnLabel = () =>
                  fw().excessReturnPct != null ? "超额收益" : "模拟收益";
                return (
                  <Button
                    testID={`backtest-fw-card-${fw().id}`}
                    onPress={() => handleSelectFramework(fw().id)}
                    style={{
                      flex: 1,
                      minWidth: 185,
                      padding: 14,
                      borderRadius: GA.radiusInner,
                      backgroundColor: active() ? GA.pillActiveBg : GA.canvas,
                      borderWidth: 1,
                      borderColor: active() ? GA.accent : GA.border,
                      gap: 8,
                      alignItems: "flex-start",
                      cursor: "pointer",
                    }}
                    hoverStyle={{
                      backgroundColor: active() ? "#0a5788" : GA.surfaceElevated,
                    }}
                  >
                    <View
                      style={{
                        width: "100%",
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Text
                        style={{
                          color: active() ? GA.pillActiveText : GA.textPrimary,
                          fontSize: 13,
                          fontWeight: "600",
                        }}
                      >
                        {fw().name}
                      </Text>
                      <Text
                        style={{
                          color: active() ? GA.pillActiveText : GA.textMuted,
                          fontSize: 11,
                          fontVariant: "tabular-nums",
                        }}
                      >
                        {`${fw().completedCount} 份`}
                      </Text>
                    </View>

                    <View
                      style={{
                        width: "100%",
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "baseline",
                        gap: 8,
                      }}
                    >
                      <View style={{ gap: 2 }}>
                        <Text style={{ color: GA.textMuted, fontSize: 10 }}>方向准确率</Text>
                        <Text
                          style={{
                            color:
                              fw().directionAccuracyPct != null &&
                              fw().directionAccuracyPct! >= 50
                                ? GA.gain
                                : GA.textPrimary,
                            fontSize: 16,
                            fontWeight: "600",
                            fontVariant: "tabular-nums",
                          }}
                        >
                          {formatPct(fw().directionAccuracyPct)}
                        </Text>
                      </View>
                      <View style={{ alignItems: "flex-end", gap: 2 }}>
                        <Text style={{ color: GA.textMuted, fontSize: 10 }}>
                          {primaryReturnLabel()}
                        </Text>
                        <Text
                          style={{
                            color: returnColor(primaryReturn()),
                            fontSize: 14,
                            fontWeight: "600",
                            fontVariant: "tabular-nums",
                          }}
                        >
                          {formatSignedPct(primaryReturn())}
                        </Text>
                      </View>
                    </View>
                  </Button>
                );
              }}
            </Each>
          </View>
        </GoogleCard>
      </If>

      {/* Completed Backtest Scorecard List + Embedded Filter Bar */}
      <GoogleCard testID="backtest-results-card" padding={16} style={{ gap: 12 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <Text style={{ color: GA.textPrimary, fontSize: 15, fontWeight: "500" }}>
              回测明细
            </Text>
            <If when={displayedResults().length > 0 || !isCurrentWindowBusy() || showComputingHint()}>
              <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                {displayedResults().length > 0
                  ? selectedFramework() === "all" && !holdingsOnly() && !activeSymbolFilter()
                    ? `共 ${effectiveTotalCount()} 条`
                    : `匹配 ${effectiveTotalCount()} 条`
                  : !isCurrentWindowBusy()
                    ? "无满足条件的记录"
                    : "回测计算中"}
              </Text>
            </If>
          </View>

          <If when={hasActiveFilters()}>
            <GoogleButton
              testID="backtest-reset-filters"
              label="重置筛选"
              variant="ghost"
              compact
              onPress={handleResetFilters}
            />
          </If>
        </View>

        <If when={displayedResults().length > 0}>
          <View style={{ gap: 12 }}>
            {/* Embedded Filter Toolbar: Stock Search + Holdings Chip + Active Framework Chip */}
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 10,
              }}
            >
              <View style={{ flex: 1, minWidth: 210 }}>
                <StockSearchInput
                  variant="field"
                  showSearchIcon
                  value={filterCode()}
                  onChange={(val) => {
                    filterCode.set(val);
                    if (!val.trim() && activeSymbolFilter()) {
                      activeSymbolFilter.set("");
                      pendingPage.set(1);
                      void loadBacktestData(1, "");
                    }
                  }}
                  onSelect={(item) => {
                    holdingsOnly.set(false);
                    pendingPage.set(1);
                    void loadBacktestData(1, item.symbol);
                  }}
                  onSubmitResolved={(sym) => {
                    holdingsOnly.set(false);
                    pendingPage.set(1);
                    void loadBacktestData(1, sym);
                  }}
                  onClear={() => {
                    filterCode.set("");
                    activeSymbolFilter.set("");
                    pendingPage.set(1);
                    void loadBacktestData(1, "");
                  }}
                  placeholder="筛选股票代码或名称..."
                />
              </View>

              <If when={holdingSymbols().length > 0 || holdingsOnly()}>
                <GoogleChip
                  testID="backtest-holdings-chip"
                  label={`仅看持仓 (${holdingSymbols().length})`}
                  active={holdingsOnly()}
                  onPress={handleToggleHoldingsOnly}
                />
              </If>

              <If when={selectedFramework() !== "all"}>
                <GoogleChip
                  testID="backtest-active-framework-chip"
                  label={`策略：${selectedFramework() === "default" ? "默认综合分析" : formatSkillName(selectedFramework())} ×`}
                  active
                  onPress={() => handleSelectFramework(selectedFramework())}
                />
              </If>
            </View>

            <View style={{ gap: 10 }}>
              <Each
                of={pagedDisplayedResults()}
                key={(item) => `${item.analysis_history_id}-${item.eval_window_days}`}
              >
              {(item) => {
                const rowKey = () =>
                  `${item().analysis_history_id}-${item().eval_window_days}`;
                const expanded = () => isRowExpanded(rowKey());
                const posType = () => inferPositionType(item());
                const isHeld = () =>
                  holdingKeySet().has(normalizeStockSymbolKey(item().code));
                const excessPct = () =>
                  item().simulated_return_pct != null &&
                  item().stock_return_pct != null
                    ? Number(item().simulated_return_pct) -
                      Number(item().stock_return_pct)
                    : null;
                const maxUpsidePct = () =>
                  pctFromStart(item().max_high, item().start_price);
                const maxDrawdownPct = () =>
                  pctFromStart(item().min_low, item().start_price);
                const slOffsetPct = () =>
                  pctFromStart(item().stop_loss, item().start_price);
                const tpOffsetPct = () =>
                  pctFromStart(item().take_profit, item().start_price);
                const insight = () => buildPostMortemInsight(item());

                return (
                  <View
                    testID={`backtest-row-${item().analysis_history_id}`}
                    onPress={() => toggleRowExpanded(rowKey())}
                    style={{
                      padding: 14,
                      borderRadius: GA.radiusInner,
                      backgroundColor: GA.canvas,
                      borderWidth: 1,
                      borderColor: expanded() ? GA.accent : GA.divider,
                      gap: 10,
                      cursor: "pointer",
                    }}
                    hoverStyle={{
                      borderColor: expanded() ? GA.accent : GA.borderStrong,
                    }}
                  >
                    {/* Row 1: Identity + Framework + Advice + Outcome + Report Link + Chevron */}
                    <View
                      style={{
                        flexDirection: isWide() ? "row" : "column",
                        justifyContent: "space-between",
                        alignItems: isWide() ? "center" : "flex-start",
                        gap: 8,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <Text
                          style={{
                            color: GA.textPrimary,
                            fontSize: 15,
                            lineHeight: 20,
                            fontWeight: "600",
                          }}
                        >
                          {item().stock_name || item().code}
                        </Text>
                        <Text
                          style={{
                            color: GA.textMuted,
                            fontSize: 12,
                            lineHeight: 16,
                            fontVariant: "tabular-nums",
                          }}
                        >
                          {item().code} · {item().analysis_date || "--"}
                        </Text>
                        <StatusPill
                          label={formatReportFrameworkLabel(
                            item().skills,
                            item().report_type,
                          )}
                        />
                        <If when={isHeld()}>
                          <StatusPill label="已持仓" tone="loss" />
                        </If>
                        <If
                          when={Boolean(
                            item().operation_advice || item().action_label,
                          )}
                        >
                          <StatusPill
                            label={
                              normalizeCanonicalAdvice(
                                item().operation_advice || item().action_label,
                              ).label
                            }
                            tone={
                              normalizeCanonicalAdvice(
                                item().operation_advice || item().action_label,
                              ).pillTone
                            }
                          />
                        </If>
                      </View>

                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <StatusPill
                          label={outcomeLabel(
                            item().outcome,
                            item().eval_status,
                          )}
                          tone={outcomeTone(item().outcome, item().eval_status)}
                        />
                        <If when={item().analysis_history_id > 0}>
                          <GoogleButton
                            testID={`backtest-report-btn-${item().analysis_history_id}`}
                            label="查看研报"
                            variant="ghost"
                            compact
                            onPress={() =>
                              openReportById(item().analysis_history_id)
                            }
                          />
                        </If>
                        <ExpandChevronBadge
                          testID={`backtest-row-caret-${item().analysis_history_id}`}
                          expanded={expanded}
                        />
                      </View>
                    </View>

                    {/* Row 2: Price Path + Offensive/Defensive Returns + Target Hit Badges */}
                    <View
                      style={{
                        flexDirection: isWide() ? "row" : "column",
                        justifyContent: "space-between",
                        alignItems: isWide() ? "center" : "flex-start",
                        gap: 6,
                      }}
                    >
                      <Text
                        style={{
                          color: GA.textSecondary,
                          fontSize: 12,
                          lineHeight: 16,
                          fontVariant: "tabular-nums",
                        }}
                      >
                        {`基准 ${formatPriceVal(item().start_price)} → 期末 ${formatPriceVal(item().end_close)} · ${item().eval_window_days} 日${
                          item().first_hit_trading_days != null &&
                          (item().hit_take_profit || item().hit_stop_loss)
                            ? ` · 第 ${item().first_hit_trading_days} 日触发`
                            : ""
                        }`}
                      </Text>

                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                          flexWrap: "wrap",
                        }}
                      >
                        <Text
                          style={{
                            color: returnColor(item().stock_return_pct),
                            fontSize: 12,
                            lineHeight: 16,
                            fontWeight: "500",
                            fontVariant: "tabular-nums",
                          }}
                        >
                          标的 {formatSignedPct(item().stock_return_pct)}
                        </Text>

                        <If
                          when={posType() === "long"}
                          else={
                            <Text
                              style={{
                                color: returnColor(excessPct()),
                                fontSize: 12,
                                lineHeight: 16,
                                fontWeight: "600",
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {excessPct() != null && excessPct()! > 0
                                ? `避险 ${formatSignedPct(excessPct())}`
                                : `空仓模拟 ${formatSignedPct(item().simulated_return_pct)}`}
                            </Text>
                          }
                        >
                          <Text
                            style={{
                              color: returnColor(item().simulated_return_pct),
                              fontSize: 12,
                              lineHeight: 16,
                              fontWeight: "600",
                              fontVariant: "tabular-nums",
                            }}
                          >
                            模拟 {formatSignedPct(item().simulated_return_pct)}
                          </Text>
                        </If>

                        <If when={posType() === "long" && excessPct() != null}>
                          <Text
                            style={{
                              color: returnColor(excessPct()),
                              fontSize: 12,
                              lineHeight: 16,
                              fontWeight: "500",
                              fontVariant: "tabular-nums",
                            }}
                          >
                            超额 {formatSignedPct(excessPct())}
                          </Text>
                        </If>

                        <If when={Boolean(item().hit_take_profit)}>
                          <StatusPill label="触及止盈" tone="gain" />
                        </If>
                        <If when={Boolean(item().hit_stop_loss)}>
                          <StatusPill label="触及止损" tone="loss" />
                        </If>
                      </View>
                    </View>

                    {/* Expanded Post-Mortem Excursion & Stop-Loss / Take-Profit Breakdown */}
                    <If when={expanded()}>
                      <View
                        testID={`backtest-row-detail-${item().analysis_history_id}`}
                        style={{
                          borderTopWidth: 1,
                          borderTopColor: GA.divider,
                          paddingTop: 10,
                          gap: 10,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            gap: 10,
                          }}
                        >
                          <View
                            style={{
                              flex: 1,
                              minWidth: 165,
                              padding: 10,
                              borderRadius: 10,
                              backgroundColor: GA.surface,
                              gap: 3,
                            }}
                          >
                            <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                              建议止盈 / 止损点位
                            </Text>
                            <Text
                              style={{
                                color: GA.textPrimary,
                                fontSize: 12,
                                fontWeight: "600",
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {`止盈 ${formatPriceVal(item().take_profit)}${tpOffsetPct() != null ? ` (${formatSignedPct(tpOffsetPct())})` : ""} · 止损 ${formatPriceVal(item().stop_loss)}${slOffsetPct() != null ? ` (${formatSignedPct(slOffsetPct())})` : ""}`}
                            </Text>
                          </View>

                          <View
                            style={{
                              flex: 1,
                              minWidth: 165,
                              padding: 10,
                              borderRadius: 10,
                              backgroundColor: GA.surface,
                              gap: 3,
                            }}
                          >
                            <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                              触发节奏与结算
                            </Text>
                            <Text
                              style={{
                                color: GA.textPrimary,
                                fontSize: 12,
                                fontWeight: "500",
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {posType() === "cash"
                                ? "建议防守/空仓，未建仓"
                                : item().first_hit === "take_profit"
                                  ? `第 ${item().first_hit_trading_days ?? "--"} 日触及止盈${item().first_hit_date ? ` (${item().first_hit_date})` : ""}`
                                  : item().first_hit === "stop_loss"
                                    ? `第 ${item().first_hit_trading_days ?? "--"} 日触及止损${item().first_hit_date ? ` (${item().first_hit_date})` : ""}`
                                    : item().first_hit === "ambiguous"
                                      ? `第 ${item().first_hit_trading_days ?? "--"} 日同日触及止盈止损`
                                      : `未触及点位，按期末价 ${formatPriceVal(item().simulated_exit_price ?? item().end_close)} 结算`}
                            </Text>
                          </View>

                          <View
                            style={{
                              flex: 1,
                              minWidth: 145,
                              padding: 10,
                              borderRadius: 10,
                              backgroundColor: GA.surface,
                              gap: 3,
                            }}
                          >
                            <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                              窗口最高冲高
                            </Text>
                            <Text
                              style={{
                                color: returnColor(maxUpsidePct()),
                                fontSize: 12,
                                fontWeight: "600",
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {item().max_high != null
                                ? `${formatPriceVal(item().max_high)} (${formatSignedPct(maxUpsidePct())})`
                                : "--"}
                            </Text>
                          </View>

                          <View
                            style={{
                              flex: 1,
                              minWidth: 145,
                              padding: 10,
                              borderRadius: 10,
                              backgroundColor: GA.surface,
                              gap: 3,
                            }}
                          >
                            <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                              窗口最大回撤
                            </Text>
                            <Text
                              style={{
                                color: returnColor(maxDrawdownPct()),
                                fontSize: 12,
                                fontWeight: "600",
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {item().min_low != null
                                ? `${formatPriceVal(item().min_low)} (${formatSignedPct(maxDrawdownPct())})`
                                : "--"}
                            </Text>
                          </View>
                        </View>

                        <If when={insight() !== null}>
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 8,
                              flexWrap: "wrap",
                            }}
                          >
                            <StatusPill
                              label="复盘诊断"
                              tone={insight()!.tone}
                            />
                            <Text
                              style={{
                                color: GA.textSecondary,
                                fontSize: 12,
                                flex: 1,
                              }}
                            >
                              {insight()!.text}
                            </Text>
                          </View>
                        </If>
                      </View>
                    </If>
                  </View>
                );
              }}
              </Each>

              <GooglePagination
                testID="backtest-results-pagination"
                page={page()}
                pageSize={pageSize}
                totalItems={effectiveTotalCount()}
                disabled={loading()}
                onPageChange={(nextPage) => void loadBacktestData(nextPage)}
              />
            </View>
          </View>
        </If>
      </GoogleCard>

      {/* Unverified List (Collapsed by Default, Placed at Bottom) */}
      <If when={displayedPendingItems().length > 0}>
        <GoogleCard testID="backtest-pending-card" padding={16} style={{ gap: 12 }}>
          <View
            testID="backtest-pending-header"
            onPress={() => pendingExpanded.set(!pendingExpanded())}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              cursor: "pointer",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
              <Text style={{ color: GA.textPrimary, fontSize: 15, fontWeight: "500" }}>
                未验证列表
              </Text>
              <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                {`共 ${displayedPendingItems().length} 条`}
              </Text>
            </View>
            <ExpandChevronBadge
              testID="backtest-pending-caret"
              expanded={() => pendingExpanded()}
            />
          </View>

          <If when={pendingExpanded()}>
            <View style={{ gap: 8 }}>
              <Each
                of={pagedPendingItems()}
                key={(p) => `pending-${p.analysis_history_id}-${p.eval_window_days}`}
              >
                {(p) => (
                  <View
                    testID={`backtest-pending-row-${p().analysis_history_id}`}
                    style={{
                      padding: 12,
                      borderRadius: GA.radiusInner,
                      backgroundColor: GA.canvas,
                      borderWidth: 1,
                      borderColor: GA.divider,
                      flexDirection: isWide() ? "row" : "column",
                      alignItems: isWide() ? "center" : "flex-start",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <Text
                        style={{
                          color: GA.textPrimary,
                          fontSize: 14,
                          lineHeight: 18,
                          fontWeight: "600",
                        }}
                      >
                        {p().stock_name || p().code}
                      </Text>
                      <Text
                        style={{
                          color: GA.textMuted,
                          fontSize: 12,
                          lineHeight: 16,
                          fontVariant: "tabular-nums",
                        }}
                      >
                        {p().code} · {p().analysis_date || "--"}
                      </Text>
                      <StatusPill
                        label={formatReportFrameworkLabel(
                          p().skills,
                          p().report_type,
                        )}
                      />
                      <If when={Boolean(p().operation_advice || p().action_label)}>
                        <StatusPill
                          label={
                            normalizeCanonicalAdvice(
                              p().operation_advice || p().action_label,
                            ).label
                          }
                          tone={
                            normalizeCanonicalAdvice(
                              p().operation_advice || p().action_label,
                            ).pillTone
                          }
                        />
                      </If>
                    </View>

                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <StatusPill
                        label={
                          p().remaining_trading_days <= 0 &&
                          p().elapsed_trading_days >= p().eval_window_days
                            ? `已满 ${p().eval_window_days} 日 · 结算中`
                            : p().elapsed_trading_days > 0
                              ? `进度 ${p().elapsed_trading_days}/${p().eval_window_days} 日 · 差 ${p().remaining_trading_days} 日`
                              : `待首个收盘日 · 0/${p().eval_window_days} 日`
                        }
                        tone={
                          p().remaining_trading_days <= 0 &&
                          p().elapsed_trading_days >= p().eval_window_days
                            ? "accent"
                            : "warning"
                        }
                      />
                      <If when={p().floating_return_pct != null}>
                        <Text
                          style={{
                            color: returnColor(p().floating_return_pct),
                            fontSize: 12,
                            lineHeight: 16,
                            fontWeight: "600",
                            fontVariant: "tabular-nums",
                          }}
                        >
                          期间 {formatSignedPct(p().floating_return_pct)}
                        </Text>
                      </If>
                      <If when={p().analysis_history_id > 0}>
                        <GoogleButton
                          label="查看研报"
                          variant="ghost"
                          compact
                          onPress={() => openReportById(p().analysis_history_id)}
                        />
                      </If>
                    </View>
                  </View>
                )}
              </Each>

              <GooglePagination
                testID="backtest-pending-pagination"
                page={safePendingPage()}
                pageSize={pageSize}
                totalItems={displayedPendingItems().length}
                onPageChange={(nextPage) => pendingPage.set(nextPage)}
              />
            </View>
          </If>
        </GoogleCard>
      </If>
    </View>
  );
}
