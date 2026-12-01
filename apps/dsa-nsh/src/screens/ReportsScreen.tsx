import { computed, effect, Scroll, signal, Text, View, windowSize } from "nsh";
import {
  Button,
  ContextMenu,
  MenuItem,
  MenuSeparator,
  Submenu,
  TextView,
} from "nsh/base";
import {
  dsaApi,
  type AlertRuleItem,
  type AlertSeverity,
  type AnalysisReportDetail,
  type HistoryListItem,
  type NewsIntelItem,
} from "../api/dsa";
import {
  GoogleButton,
  GoogleCard,
  GooglePagination,
  GoogleSegmentedTabs,
  GoogleSelectMenu,
  type GoogleMenuOption,
  StatusPill,
} from "../components/GooglePrimitives";
import { StockSearchInput } from "../components/StockSearchInput";
import { BacktestScreen } from "./BacktestScreen";
import {
  activeTasks,
  coreSkills,
  currentRoutePath,
  finishedTaskBanners,
  formatReportFrameworkLabel,
  formatSkillName,
  getSelectedSkillsArg,
  historyItems,
  historyLoading,
  historyTotal,
  mutatingWatchlistSymbol,
  navigateTo,
  normalizeStockSymbolKey,
  pendingReportId,
  refreshHistory,
  registerTabRefresh,
  reportDetailReturnSubTab,
  reportDetailReturnTab,
  reportsSubTab,
  selectedSkillId,
  selectedSkillLabel,
  sharedWatchlistSymbolSet,
  showNotice,
  switchReportsSubTab,
  syncReportUrl,
  toggleWatchlistStock,
  trackSubmittedTask,
} from "../state/appStore";
import { GA } from "../theme/googleAccount";
import { formatShortTime, formatSignedPct } from "../utils/format";
import {
  ALL_FRAMEWORKS_OPTION_ID,
  ALL_FRAMEWORKS_OPTION_LABEL,
  buildAnalysisFrameworkOptions,
  getPeerDayConsensus,
  getReportDateKey,
  groupReportsByStockAndDay,
  normalizeCanonicalAdvice,
  parseSniperPoint,
  shortAdviceLabel,
  type AdviceStance,
  type MultiFrameworkConsensus,
  type ReportDayGroup,
} from "../utils/multiFrameworkReport";

function stanceTextColor(stance: AdviceStance): string {
  if (stance === "bullish") return GA.gain;
  if (stance === "bearish") return GA.loss;
  return GA.textSecondary;
}

type TimeRangeFilter = "all" | "1d" | "3d" | "7d";

const TIME_RANGE_OPTIONS: ReadonlyArray<{ id: TimeRangeFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "1d", label: "最近一天" },
  { id: "3d", label: "最近三天" },
  { id: "7d", label: "最近一周" },
];

const PLACEHOLDER_ADVICE_SET = new Set(["查看复盘", "View review", "리뷰 보기"]);

function cleanAdviceLabel(
  raw: string | null | undefined,
  score?: number | null | undefined,
  isMarketReview?: boolean,
): string {
  const val = (raw || "").trim();
  if (!val || PLACEHOLDER_ADVICE_SET.has(val)) return "";
  if (isMarketReview) return val;
  return normalizeCanonicalAdvice(val, score).label;
}

function advicePillTone(
  raw: string | null | undefined,
  score?: number | null | undefined,
  isMarketReview?: boolean,
): "gain" | "neutral" | "loss" | "accent" {
  if (isMarketReview) return "accent";
  return normalizeCanonicalAdvice(raw, score).pillTone;
}

const MARKET_REGION_LABELS: Record<string, string> = {
  cn: "A 股",
  hk: "港股",
  us: "美股",
  jp: "日股",
  kr: "韩股",
  tw: "台股",
};

function formatMarketReviewRegion(raw: string | null | undefined): string {
  const tokens = (raw || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return "全市场";
  return tokens.map((t) => MARKET_REGION_LABELS[t] || t.toUpperCase()).join(" · ");
}

function scoreColor(score: number | null | undefined): string {
  if (score == null || !Number.isFinite(score)) return GA.textPrimary;
  if (score >= 70) return GA.gain;
  if (score >= 45) return GA.warning;
  return GA.loss;
}

function parseReportTimestampMs(raw: string | null | undefined): number | null {
  const s = (raw || "").trim();
  if (!s) return null;
  const dateOnly = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const dt = new Date(
      Number(dateOnly[1]),
      Number(dateOnly[2]) - 1,
      Number(dateOnly[3]),
      23,
      59,
      59,
      999,
    );
    const ms = dt.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : null;
}

function matchesTimeRange(createdAt: string | null | undefined, range: TimeRangeFilter): boolean {
  if (range === "all") return true;
  const ts = parseReportTimestampMs(createdAt);
  if (ts == null) return false;
  const days = range === "1d" ? 1 : range === "3d" ? 3 : 7;
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return ts >= cutoff;
}

function matchesFramework(item: HistoryListItem, filterId: string): boolean {
  if (!filterId || filterId === "all") return true;
  if (filterId === "market_review") {
    return item.report_type === "market_review";
  }
  const skills = (item.skills || []).map((s) => s.trim()).filter(Boolean);
  if (filterId === "default") {
    return skills.length === 0 && item.report_type !== "market_review";
  }
  return skills.includes(filterId);
}

function matchesStockQuery(item: HistoryListItem, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const code = (item.stock_code || "").toLowerCase();
  const name = (item.stock_name || "").toLowerCase();
  const bareDigits = q.replace(/^(sh|sz|bj|hk)/i, "");
  return (
    code.includes(q) ||
    name.includes(q) ||
    (bareDigits.length >= 4 && code.includes(bareDigits))
  );
}

const DEFAULT_TIME_RANGE: TimeRangeFilter = "7d";
const REPORT_PAGE_SIZE = 10;

// Persisted Report List Filter state across navigation switches
const filterCode = signal("");
const frameworkFilter = signal<string>("all");
const timeRangeFilter = signal<TimeRangeFilter>(DEFAULT_TIME_RANGE);
const extraStockItems = signal<HistoryListItem[]>([]);
const reportPage = signal(1);

export function ReportsScreen() {
  const isWide = () => windowSize().width >= 840;

  // Top Analysis Module state (expanded by default)
  const analyzeCode = signal("");
  const submitting = signal(false);

  // Detail Reading View state
  const selectedItem = signal<HistoryListItem | null>(null);
  const reportDetail = signal<AnalysisReportDetail | null>(null);
  const reportMarkdown = signal<string>("");
  const reportNews = signal<NewsIntelItem[]>([]);
  const reportLoading = signal(false);
  const detailTab = signal<"markdown" | "news">("markdown");
  const existingPriceRules = signal<AlertRuleItem[]>([]);
  const creatingSniperKey = signal<string | null>(null);
  const peerDetailsCache = signal<Record<number, AnalysisReportDetail>>({});
  const detailReanalyzeTaskIds = signal<string[]>([]);
  const deletingRecordIds = signal<number[]>([]);
  const reanalyzingMarket = signal(false);

  const mergedPool = computed<HistoryListItem[]>(() => {
    const base = historyItems();
    const extras = extraStockItems();
    if (extras.length === 0) return base;
    const seen = new Set(base.map((it) => it.id));
    const combined = [...base];
    for (const item of extras) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        combined.push(item);
      }
    }
    return combined;
  });

  const filteredItems = computed<HistoryListItem[]>(() => {
    const q = filterCode();
    const fw = frameworkFilter();
    const tr = timeRangeFilter();
    return mergedPool().filter(
      (item) =>
        matchesStockQuery(item, q) &&
        matchesFramework(item, fw) &&
        matchesTimeRange(item.created_at, tr),
    );
  });

  const displayReportGroups = computed<ReportDayGroup[]>(() => {
    const items = filteredItems();
    if (frameworkFilter() !== "all") {
      // Single-framework filter shows flat individual items
      return items.map((item) => {
        const single = groupReportsByStockAndDay([item])[0];
        return {
          ...single,
          key: `flat:${item.id}`,
          isMultiFramework: false,
        };
      });
    }
    return groupReportsByStockAndDay(items);
  });

  const activePeerConsensus = computed<MultiFrameworkConsensus | null>(() =>
    getPeerDayConsensus(mergedPool(), selectedItem()),
  );

  const hasActiveFilters = () =>
    Boolean(filterCode().trim()) ||
    frameworkFilter() !== "all" ||
    timeRangeFilter() !== DEFAULT_TIME_RANGE;

  const isCountFiltered = () =>
    Boolean(filterCode().trim()) ||
    frameworkFilter() !== "all" ||
    (timeRangeFilter() !== "all" && filteredItems().length < totalPoolCount());

  const reportTotalPages = computed(() =>
    Math.max(1, Math.ceil(displayReportGroups().length / REPORT_PAGE_SIZE)),
  );

  const safeReportPage = computed(() =>
    Math.min(Math.max(1, reportPage()), reportTotalPages()),
  );

  const pagedReportGroups = computed<ReportDayGroup[]>(() => {
    const start = (safeReportPage() - 1) * REPORT_PAGE_SIZE;
    return displayReportGroups().slice(start, start + REPORT_PAGE_SIZE);
  });

  const frameworkFilterOptions = computed<GoogleMenuOption[]>(() => {
    const current = frameworkFilter();
    const coreIds = new Set(coreSkills().map((s) => s.id));
    const dynamicSkillIds: string[] = [];
    let hasDefault = false;
    let hasMarketReview = false;

    for (const item of mergedPool()) {
      if (item.report_type === "market_review") {
        hasMarketReview = true;
      }
      const skills = (item.skills || []).map((s) => s.trim()).filter(Boolean);
      if (skills.length === 0 && item.report_type !== "market_review") {
        hasDefault = true;
      }
      for (const sid of skills) {
        if (!coreIds.has(sid) && !dynamicSkillIds.includes(sid)) {
          dynamicSkillIds.push(sid);
        }
      }
    }

    const opts: GoogleMenuOption[] = [
      { id: "all", label: "全部策略", checked: current === "all" },
      ...coreSkills().map((s) => ({
        id: s.id,
        label: s.name,
        checked: current === s.id,
      })),
    ];

    for (const sid of dynamicSkillIds) {
      opts.push({
        id: sid,
        label: formatSkillName(sid),
        checked: current === sid,
      });
    }

    if (hasDefault || current === "default") {
      opts.push({
        id: "default",
        label: "默认综合分析",
        checked: current === "default",
      });
    }

    if (hasMarketReview || current === "market_review") {
      opts.push({
        id: "market_review",
        label: "大盘复盘",
        checked: current === "market_review",
      });
    }

    return opts;
  });

  const frameworkFilterLabel = () => {
    const cur = frameworkFilter();
    if (cur === "all") return "全部策略";
    const found = frameworkFilterOptions().find((o) => o.id === cur);
    return found ? found.label : formatSkillName(cur);
  };

  const loadReportById = async (item: HistoryListItem, updateUrl = true) => {
    if (updateUrl) {
      syncReportUrl(item.id, "push");
    }
    selectedItem.set(item);
    detailTab.set("markdown");
    reportLoading.set(true);
    reportDetail.set(null);
    reportMarkdown.set("");
    reportNews.set([]);
    try {
      const [detailRes, mdRes, newsRes, rulesRes] = await Promise.allSettled([
        dsaApi.getHistoryDetail(item.id),
        dsaApi.getHistoryMarkdown(item.id),
        dsaApi.getHistoryNews(item.id, 15),
        dsaApi.listAlertRules({ enabled: true, pageSize: 100 }),
      ]);
      if (detailRes.status === "fulfilled") {
        reportDetail.set(detailRes.value);
        peerDetailsCache.update((prev) => ({
          ...prev,
          [item.id]: detailRes.value,
        }));
      }
      if (rulesRes.status === "fulfilled") {
        existingPriceRules.set(rulesRes.value.items || []);
      }
      if (mdRes.status === "fulfilled") {
        reportMarkdown.set(
          mdRes.value.content ||
            (detailRes.status === "fulfilled"
              ? detailRes.value.summary?.analysis_summary || ""
              : "") ||
            item.analysis_summary ||
            "暂无详细正文。",
        );
      } else {
        reportMarkdown.set(
          (detailRes.status === "fulfilled"
            ? detailRes.value.summary?.analysis_summary || ""
            : "") ||
            item.analysis_summary ||
            "加载完整正文失败。",
        );
      }
      if (newsRes.status === "fulfilled") {
        reportNews.set(newsRes.value.items || []);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      reportMarkdown.set(item.analysis_summary || `加载报告正文失败：${msg}`);
    } finally {
      reportLoading.set(false);
    }

    // Lazily discover sibling same-day frameworks for direct /reports/:id visits
    if (item.stock_code && item.report_type !== "market_review") {
      void dsaApi
        .getHistory(1, 20, item.stock_code)
        .then((histRes) => {
          if (histRes.items && histRes.items.length > 0) {
            extraStockItems.update((prev) => {
              const seen = new Set(prev.map((x) => x.id));
              const next = [...prev];
              for (const row of histRes.items) {
                if (!seen.has(row.id)) {
                  seen.add(row.id);
                  next.push(row);
                }
              }
              return next;
            });
          }
        })
        .catch(() => {
          // Best-effort peer discovery
        });
    }
  };

  const openReportDirectlyById = async (recordId: number) => {
    reportLoading.set(true);
    try {
      const detail = await dsaApi.getHistoryDetail(recordId);
      const synthetic: HistoryListItem = {
        id: recordId,
        query_id: detail.meta.query_id || String(recordId),
        stock_code: detail.meta.stock_code,
        stock_name: detail.meta.stock_name ?? null,
        report_type: detail.meta.report_type || "detailed",
        trend_prediction: detail.summary?.trend_prediction ?? null,
        analysis_summary: detail.summary?.analysis_summary ?? null,
        sentiment_score: detail.summary?.sentiment_score ?? null,
        operation_advice: detail.summary?.operation_advice ?? detail.summary?.action_label ?? null,
        current_price: detail.meta.current_price ?? null,
        change_pct: detail.meta.change_pct ?? null,
        skills: detail.meta.skills ?? null,
        created_at: detail.meta.created_at || "",
      };
      await loadReportById(synthetic, false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `无法打开报告 #${recordId}：${msg}`);
      reportLoading.set(false);
    }
  };

  const handleBackToList = () => {
    const returnTab = reportDetailReturnTab();
    const returnSub = reportDetailReturnSubTab();
    selectedItem.set(null);
    reportDetail.set(null);
    reportMarkdown.set("");
    reportNews.set([]);
    detailReanalyzeTaskIds.set([]);
    reportDetailReturnTab.set(null);
    reportDetailReturnSubTab.set("reports");
    if (returnTab === "watchlist") {
      navigateTo("watchlist");
      return;
    }
    switchReportsSubTab(returnSub, "push");
  };

  // Open report when navigated from URL (/reports/:id) or finished task banner
  effect(() => {
    const targetId = pendingReportId();
    if (targetId == null) return;
    const match = mergedPool().find((it) => it.id === targetId);
    if (match) {
      pendingReportId.set(null);
      void loadReportById(match, false);
    } else if (!historyLoading()) {
      pendingReportId.set(null);
      void openReportDirectlyById(targetId);
    }
  });

  // Keep detail view in sync when browser Back transitions from /reports/:id to /reports or /reports/backtest
  let lastObservedRoute = currentRoutePath();
  effect(() => {
    const nextPath = currentRoutePath();
    if (
      lastObservedRoute.startsWith("/reports/") &&
      lastObservedRoute !== "/reports/backtest" &&
      (nextPath === "/reports" || nextPath === "/reports/backtest") &&
      selectedItem() !== null &&
      pendingReportId() === null
    ) {
      selectedItem.set(null);
    }
    lastObservedRoute = nextPath;
  });

  // Lazily fetch strategy details (ideal_buy / stop_loss) for sibling peer frameworks in consultation matrix
  const fetchedPeerDetailIds = new Set<number>();
  effect(() => {
    const consensus = activePeerConsensus();
    if (!consensus) return;
    const cache = peerDetailsCache();
    for (const entry of consensus.entries) {
      const id = entry.item.id;
      if (cache[id] || fetchedPeerDetailIds.has(id)) continue;
      fetchedPeerDetailIds.add(id);
      void dsaApi
        .getHistoryDetail(id)
        .then((detail) => {
          peerDetailsCache.update((prev) => ({ ...prev, [id]: detail }));
        })
        .catch(() => {
          fetchedPeerDetailIds.delete(id);
        });
    }
  });

  const handleLookupStockOnServer = async (symbol?: string) => {
    const q = (symbol ?? filterCode()).trim();
    if (!q) {
      extraStockItems.set([]);
      return;
    }
    try {
      const res = await dsaApi.getHistory(1, 100, q);
      if (res.items && res.items.length > 0) {
        extraStockItems.set(res.items);
      }
    } catch {
      // Keep local instant match results if server lookup fails
    }
  };

  const handleClearStockFilter = () => {
    filterCode.set("");
    extraStockItems.set([]);
    reportPage.set(1);
  };

  const handleResetFilters = () => {
    filterCode.set("");
    frameworkFilter.set("all");
    timeRangeFilter.set(DEFAULT_TIME_RANGE);
    extraStockItems.set([]);
    reportPage.set(1);
  };

  registerTabRefresh("reports", async () => {
    const cur = selectedItem();
    if (cur) {
      await loadReportById(cur, false);
    } else {
      await refreshHistory();
      const q = filterCode().trim();
      if (q) {
        await handleLookupStockOnServer(q);
      }
    }
  });

  const handleTriggerAnalysis = async (
    resolvedCode?: string,
    resolvedName?: string | null,
    skillOverrideId?: string,
    trackForDetailAutoSwitch = false,
    forceRefresh = false,
  ) => {
    const code = (resolvedCode ?? analyzeCode()).trim();
    if (!code) {
      showNotice("warning", "请输入要分析的股票代码或名称。");
      return;
    }
    const targetSkillId = (skillOverrideId ?? selectedSkillId()).trim();
    if (skillOverrideId) {
      selectedSkillId.set(targetSkillId);
    }
    submitting.set(true);
    try {
      const label = resolvedName ? `${resolvedName}（${code}）` : code;
      if (targetSkillId === ALL_FRAMEWORKS_OPTION_ID) {
        const skillsToRun = coreSkills();
        let submittedCount = 0;
        let duplicateCount = 0;
        const failedReasons: string[] = [];
        const createdIds: string[] = [];
        for (const sk of skillsToRun) {
          try {
            const res = await dsaApi.analyzeStockAsync(
              code,
              [sk.id],
              forceRefresh ? { forceRefresh: true } : undefined,
            );
            trackSubmittedTask(res.task_id, code, resolvedName, [sk.id]);
            if (res.task_id) createdIds.push(res.task_id);
            submittedCount += 1;
          } catch (itemErr) {
            const msg = itemErr instanceof Error ? itemErr.message : String(itemErr);
            if (msg.includes("正在分析中")) {
              duplicateCount += 1;
            } else {
              failedReasons.push(`${sk.name}：${msg}`);
            }
          }
        }
        if (trackForDetailAutoSwitch && createdIds.length > 0) {
          detailReanalyzeTaskIds.update((prev) => [...createdIds, ...prev]);
        }
        if (submittedCount > 0 && duplicateCount === 0 && failedReasons.length === 0) {
          showNotice(
            "info",
            `已提交 ${label} 全策略交叉会诊（${submittedCount} 视角），可在顶栏任务胶囊查看进度。`,
          );
        } else if (submittedCount > 0) {
          const extraParts: string[] = [];
          if (duplicateCount > 0) extraParts.push(`${duplicateCount} 个视角已在分析中`);
          if (failedReasons.length > 0) extraParts.push(`${failedReasons.length} 个失败`);
          showNotice(
            "warning",
            `已提交 ${label} ${submittedCount} 个视角分析（${extraParts.join("，")}），可在顶栏任务胶囊查看进度。`,
            6500,
          );
        } else if (duplicateCount > 0 && failedReasons.length === 0) {
          showNotice(
            "info",
            `${label} 全部 ${duplicateCount} 个视角均已在分析中，可在顶栏任务胶囊查看进度。`,
            5500,
          );
        } else {
          showNotice(
            "error",
            `提交分析失败：${failedReasons[0] || "请稍后重试"}`,
            6500,
          );
        }
      } else {
        const skillsArg = targetSkillId ? [targetSkillId] : getSelectedSkillsArg();
        const skillName = targetSkillId ? formatSkillName(targetSkillId) : selectedSkillLabel();
        const res = await dsaApi.analyzeStockAsync(
          code,
          skillsArg,
          forceRefresh ? { forceRefresh: true } : undefined,
        );
        if (trackForDetailAutoSwitch && res.task_id) {
          detailReanalyzeTaskIds.update((prev) => [res.task_id, ...prev]);
        }
        showNotice(
          "info",
          `已使用「${skillName}」开始分析 ${label}，可在顶栏任务胶囊查看进度。`,
        );
        trackSubmittedTask(res.task_id, code, resolvedName, skillsArg);
      }
      if (!resolvedCode) {
        analyzeCode.set("");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `提交分析失败：${msg}`);
    } finally {
      submitting.set(false);
    }
  };

  const handleRetriggerMarketReview = async (region?: string | null) => {
    if (reanalyzingMarket()) return;
    reanalyzingMarket.set(true);
    try {
      const regionLabel = formatMarketReviewRegion(region);
      const res = await dsaApi.triggerMarketReview(region);
      if (res.task_id) {
        trackSubmittedTask(res.task_id, "market_review", `${regionLabel}大盘复盘`);
      }
      showNotice(
        "info",
        `已提交${regionLabel}大盘复盘任务，可在顶栏任务胶囊查看进度。`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `提交大盘复盘失败：${msg}`);
    } finally {
      reanalyzingMarket.set(false);
    }
  };

  const handleDeleteReports = async (recordIds: number[], targetLabel: string) => {
    const cleanIds = Array.from(
      new Set(recordIds.filter((id) => Number.isFinite(id) && id > 0)),
    );
    if (cleanIds.length === 0) return;
    const inFlight = new Set(deletingRecordIds());
    if (cleanIds.some((id) => inFlight.has(id))) return;

    deletingRecordIds.update((prev) => [...prev, ...cleanIds]);
    try {
      const res = await dsaApi.deleteHistoryRecords(cleanIds);
      const removedSet = new Set(cleanIds);
      const prevLen = historyItems().length;
      const nextHistory = historyItems().filter((it) => !removedSet.has(it.id));
      historyItems.set(nextHistory);
      const decremented = res.deleted > 0 ? res.deleted : prevLen - nextHistory.length;
      historyTotal.update((n) => Math.max(nextHistory.length, Math.max(0, n - decremented)));
      extraStockItems.update((prev) => prev.filter((it) => !removedSet.has(it.id)));
      peerDetailsCache.update((prev) => {
        const copy = { ...prev };
        for (const id of cleanIds) {
          delete copy[id];
        }
        return copy;
      });
      finishedTaskBanners.update((prev) =>
        prev.filter((b) => b.reportId == null || !removedSet.has(b.reportId)),
      );

      const cur = selectedItem();
      if (cur && removedSet.has(cur.id)) {
        const remainingPeer = activePeerConsensus()?.entries.find(
          (e) => !removedSet.has(e.item.id),
        );
        if (remainingPeer) {
          void loadReportById(remainingPeer.item, true);
        } else {
          handleBackToList();
        }
      }

      const nextMaxPage = Math.max(
        1,
        Math.ceil(displayReportGroups().length / REPORT_PAGE_SIZE),
      );
      if (reportPage() > nextMaxPage) {
        reportPage.set(nextMaxPage);
      }

      showNotice(
        "info",
        cleanIds.length > 1
          ? `已删除 ${targetLabel} 共 ${cleanIds.length} 份报告。`
          : `已删除 ${targetLabel} 的报告。`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `删除报告失败：${msg}`);
    } finally {
      const releaseSet = new Set(cleanIds);
      deletingRecordIds.update((prev) => prev.filter((id) => !releaseSet.has(id)));
    }
  };

  // Auto-switch Report Detail View to newly generated report when a detail-initiated re-analysis task finishes
  effect(() => {
    const trackedIds = detailReanalyzeTaskIds();
    const cur = selectedItem();
    if (trackedIds.length === 0 || !cur) return;
    const banners = finishedTaskBanners();
    const matchedDone = banners.find(
      (b) =>
        trackedIds.includes(b.taskId) &&
        b.status === "completed" &&
        b.reportId != null &&
        normalizeStockSymbolKey(b.stockCode) === normalizeStockSymbolKey(cur.stock_code),
    );
    const matchedFailed = banners.filter(
      (b) => trackedIds.includes(b.taskId) && b.status === "failed",
    );
    if (matchedFailed.length > 0) {
      const failedSet = new Set(matchedFailed.map((b) => b.taskId));
      detailReanalyzeTaskIds.update((prev) => prev.filter((id) => !failedSet.has(id)));
    }
    if (!matchedDone || matchedDone.reportId == null) return;
    detailReanalyzeTaskIds.update((prev) =>
      prev.filter((id) => id !== matchedDone.taskId),
    );
    const nextReportId = matchedDone.reportId;
    if (cur.id === nextReportId) return;
    const fromPool = mergedPool().find((it) => it.id === nextReportId);
    if (fromPool) {
      void loadReportById(fromPool, true);
    } else {
      syncReportUrl(nextReportId, "push");
      void openReportDirectlyById(nextReportId);
    }
  });

  const detailInFlightTasks = computed(() => {
    const cur = selectedItem();
    if (!cur || cur.report_type === "market_review") return [];
    const curKey = normalizeStockSymbolKey(cur.stock_code);
    if (!curKey) return [];
    return activeTasks().filter(
      (t) =>
        (t.status === "pending" || t.status === "processing") &&
        normalizeStockSymbolKey(t.stock_code) === curKey,
    );
  });

  const currentReportSkillId = (): string => {
    const skills = (reportDetail()?.meta?.skills ?? selectedItem()?.skills ?? [])
      .map((s) => s.trim())
      .filter(Boolean);
    return skills[0] || "";
  };

  const skillMenuItems = (): GoogleMenuOption[] =>
    buildAnalysisFrameworkOptions(coreSkills(), {
      selectedId: selectedSkillId(),
      includeAllFrameworks: true,
    });

  const detailReanalyzeMenuItems = (): GoogleMenuOption[] =>
    buildAnalysisFrameworkOptions(coreSkills(), {
      selectedId: currentReportSkillId(),
      includeAllFrameworks: true,
    });

  const activeSelectedSkillLabel = () =>
    selectedSkillId() === ALL_FRAMEWORKS_OPTION_ID
      ? ALL_FRAMEWORKS_OPTION_LABEL
      : selectedSkillLabel();

  const selectedSkillDesc = () =>
    selectedSkillId() === ALL_FRAMEWORKS_OPTION_ID
      ? "分别运行全部 4 大分析策略，自动聚合共识、分歧与关键买点对比"
      : coreSkills().find((s) => s.id === selectedSkillId())?.description || "";

  const hasStrategyPoints = () => {
    const st = reportDetail()?.strategy;
    if (!st) return false;
    return Boolean(st.ideal_buy || st.secondary_buy || st.stop_loss || st.take_profit);
  };

  const hasMatchingPriceRule = (
    direction: "above" | "below",
    price: number | null,
  ): boolean => {
    if (price == null || !Number.isFinite(price) || price <= 0) return false;
    const curCode = reportDetail()?.meta?.stock_code || selectedItem()?.stock_code || "";
    const targetKey = normalizeStockSymbolKey(curCode);
    if (!targetKey) return false;
    return existingPriceRules().some((r) => {
      if (!r.enabled || r.alert_type !== "price_cross") return false;
      if (normalizeStockSymbolKey(r.target) !== targetKey) return false;
      const p = r.parameters || {};
      if (p.direction !== direction) return false;
      const rulePrice = Number(p.price);
      return (
        Number.isFinite(rulePrice) &&
        Math.abs(rulePrice - price) <= Math.max(0.005, price * 0.001)
      );
    });
  };

  const handleCreateSniperAlert = async (
    pointKey: string,
    pointLabel: string,
    direction: "above" | "below",
    price: number,
    severity: AlertSeverity,
  ) => {
    const curCode = (
      reportDetail()?.meta?.stock_code ||
      selectedItem()?.stock_code ||
      ""
    ).trim();
    const curName =
      reportDetail()?.meta?.stock_name || selectedItem()?.stock_name || curCode;
    if (!curCode || creatingSniperKey() !== null) return;
    creatingSniperKey.set(pointKey);
    try {
      const created = await dsaApi.createAlertRule({
        name: `${curName} ${pointLabel}监控 (${direction === "below" ? "≤" : "≥"} ${price})`,
        target_scope: "single_symbol",
        target: curCode,
        alert_type: "price_cross",
        parameters: { direction, price },
        severity,
        enabled: true,
      });
      existingPriceRules.update((prev) => [created, ...prev]);
      showNotice(
        "success",
        `已为 ${curName}（${curCode}）开启${pointLabel}监控：${direction === "below" ? "跌破" : "突破"} ${price}。`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `创建价位监控失败：${msg}`);
    } finally {
      creatingSniperKey.set(null);
    }
  };

  const sniperItems = () => {
    const st = reportDetail()?.strategy;
    return [
      {
        key: "ideal_buy",
        label: "理想买点",
        raw: st?.ideal_buy || "--",
        color: GA.accent,
        direction: "below" as const,
        severity: "info" as AlertSeverity,
      },
      {
        key: "secondary_buy",
        label: "次优买点",
        raw: st?.secondary_buy || "--",
        color: GA.info,
        direction: "below" as const,
        severity: "info" as AlertSeverity,
      },
      {
        key: "stop_loss",
        label: "止损位",
        raw: st?.stop_loss || "--",
        color: GA.loss,
        direction: "below" as const,
        severity: "critical" as AlertSeverity,
      },
      {
        key: "take_profit",
        label: "止盈位",
        raw: st?.take_profit || "--",
        color: GA.gain,
        direction: "above" as const,
        severity: "warning" as AlertSeverity,
      },
    ];
  };

  const activeScore = () =>
    reportDetail()?.summary?.sentiment_score ?? selectedItem()?.sentiment_score ?? null;

  const activeIsMarketReview = () =>
    (reportDetail()?.meta?.report_type ?? selectedItem()?.report_type) === "market_review";

  const activeAdviceRaw = () =>
    reportDetail()?.summary?.operation_advice ||
    reportDetail()?.summary?.action_label ||
    selectedItem()?.operation_advice ||
    "";

  const activeAdvice = () =>
    cleanAdviceLabel(activeAdviceRaw(), activeScore(), activeIsMarketReview());

  const activeAdviceTone = () =>
    advicePillTone(activeAdviceRaw(), activeScore(), activeIsMarketReview());

  const activeTrend = () =>
    reportDetail()?.summary?.trend_prediction || selectedItem()?.trend_prediction || "";

  const activePrice = () =>
    reportDetail()?.meta?.current_price ?? selectedItem()?.current_price ?? null;

  const activeChangePct = () =>
    reportDetail()?.meta?.change_pct ?? selectedItem()?.change_pct ?? null;

  const activeFramework = () =>
    formatReportFrameworkLabel(
      reportDetail()?.meta?.skills ?? selectedItem()?.skills,
      reportDetail()?.meta?.report_type ?? selectedItem()?.report_type,
    );

  const activeSummaryText = () =>
    reportDetail()?.summary?.analysis_summary || selectedItem()?.analysis_summary || "";

  const totalPoolCount = () => Math.max(historyTotal(), mergedPool().length);

  const renderSubTabBar = () => (
    <GoogleSegmentedTabs
      testID="reports-subtab-bar"
      activeId={reportsSubTab()}
      onSelect={(id) => switchReportsSubTab(id)}
      items={[
        { id: "reports", label: "个股报告", testID: "reports-subtab-reports" },
        { id: "backtest", label: "回测验证", testID: "reports-subtab-backtest" },
      ]}
    />
  );

  return (
    <View style={{ gap: 16 }}>
      <If
        when={selectedItem() !== null}
        else={
          <If
            when={reportsSubTab() === "backtest"}
            else={
              /* ================= REPORTS SUB-TAB VIEW ================= */
              <View style={{ gap: 16 }}>
                {/* Sub-Tab Switcher Header */}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  {renderSubTabBar()}
                </View>

                {/* Default-Expanded Stock Analysis Module */}
            <GoogleCard padding={18}>
              <View style={{ gap: 10 }}>
                <View
                  style={{
                    flexDirection: isWide() ? "row" : "column",
                    alignItems: isWide() ? "center" : "stretch",
                    gap: 10,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <StockSearchInput
                      variant="pill"
                      value={analyzeCode()}
                      onChange={(val) => analyzeCode.set(val)}
                      onSubmitResolved={(sym, item) => void handleTriggerAnalysis(sym, item?.name)}
                      placeholder="输入股票代码或名称开始分析（如 601166、小米、AAPL）"
                      actionLabel={submitting() ? "提交中" : "开始分析"}
                      actionVariant="filled"
                      actionDisabled={submitting()}
                    />
                  </View>
                  <GoogleSelectMenu
                    testID="analysis-framework-trigger"
                    accessibilityLabel="选择分析策略"
                    items={skillMenuItems()}
                    onSelect={(id) => selectedSkillId.set(id)}
                    align="end"
                    minMenuWidth={280}
                    maxMenuWidth={360}
                    style={{
                      height: 46,
                      paddingHorizontal: 16,
                      borderRadius: GA.radiusPill,
                      backgroundColor: GA.canvas,
                      borderWidth: 1,
                      borderColor: GA.border,
                      gap: 6,
                      flexShrink: 0,
                    }}
                  >
                    <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                      策略：{activeSelectedSkillLabel()}
                    </Text>
                  </GoogleSelectMenu>
                </View>
                <If when={Boolean(selectedSkillDesc())}>
                  <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                    {selectedSkillDesc()}
                  </Text>
                </If>
              </View>
            </GoogleCard>

            {/* Report List Card with Embedded Multi-Dimensional Filter Bar */}
            <GoogleCard testID="reports-list-card" padding={16} style={{ gap: 12 }}>
              {/* Card Title + Count + Reset */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                  paddingHorizontal: 4,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
                  <Text style={{ color: GA.textPrimary, fontSize: 16, fontWeight: "500" }}>
                    报告列表
                  </Text>
                  <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                    {isCountFiltered()
                      ? `筛选 ${filteredItems().length} / ${totalPoolCount()} 份`
                      : `共 ${totalPoolCount()} 份`}
                  </Text>
                </View>

                <If when={hasActiveFilters()}>
                  <GoogleButton
                    label="重置筛选"
                    variant="ghost"
                    compact
                    onPress={handleResetFilters}
                  />
                </If>
              </View>

              {/* Embedded Filter Controls: Stock + Analysis Framework + Time Range (1d / 3d / 7d) */}
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 10,
                  paddingHorizontal: 2,
                }}
              >
                {/* 1. Stock Code / Name Filter */}
                <View style={{ flex: 1, minWidth: 210 }}>
                  <StockSearchInput
                    variant="field"
                    showSearchIcon
                    value={filterCode()}
                    onChange={(val) => {
                      filterCode.set(val);
                      reportPage.set(1);
                      if (!val.trim()) {
                        extraStockItems.set([]);
                      }
                    }}
                    onSelect={(item) => {
                      reportPage.set(1);
                      void handleLookupStockOnServer(item.symbol);
                    }}
                    onSubmitResolved={(sym) => {
                      reportPage.set(1);
                      void handleLookupStockOnServer(sym);
                    }}
                    onClear={handleClearStockFilter}
                    placeholder="筛选股票代码或名称..."
                  />
                </View>

                {/* 2. Analysis Strategy Filter Dropdown */}
                <GoogleSelectMenu
                  testID="report-framework-filter"
                  accessibilityLabel="筛选分析策略"
                  items={frameworkFilterOptions()}
                  onSelect={(id) => {
                    frameworkFilter.set(id);
                    reportPage.set(1);
                  }}
                  align="start"
                  minMenuWidth={210}
                  chevronColor={() =>
                    frameworkFilter() !== "all"
                      ? GA.pillActiveText
                      : GA.textSecondary
                  }
                  style={{
                    height: 42,
                    paddingHorizontal: 14,
                    borderRadius: GA.radiusInput,
                    backgroundColor:
                      frameworkFilter() !== "all" ? GA.pillActiveBg : GA.canvas,
                    borderWidth: 1,
                    borderColor:
                      frameworkFilter() !== "all" ? GA.pillActiveBg : GA.border,
                    gap: 6,
                    flexShrink: 0,
                  }}
                >
                  <Text
                    style={{
                      color:
                        frameworkFilter() !== "all"
                          ? GA.pillActiveText
                          : GA.textPrimary,
                      fontSize: 13,
                      fontWeight: frameworkFilter() !== "all" ? "500" : "400",
                    }}
                  >
                    {frameworkFilterLabel()}
                  </Text>
                </GoogleSelectMenu>

                {/* 3. Time Range Segmented Filter: All / 1d / 3d / 7d */}
                <View
                  style={{
                    height: 42,
                    padding: 3,
                    borderRadius: GA.radiusInput,
                    backgroundColor: GA.canvas,
                    borderWidth: 1,
                    borderColor: GA.border,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 2,
                    flexShrink: 0,
                  }}
                >
                  <Each of={TIME_RANGE_OPTIONS} key={(opt) => opt.id}>
                    {(opt) => {
                      const active = () => timeRangeFilter() === opt().id;
                      return (
                        <Button
                          onPress={() => {
                            timeRangeFilter.set(opt().id);
                            reportPage.set(1);
                          }}
                          style={{
                            height: 34,
                            paddingHorizontal: 11,
                            borderRadius: 9,
                            backgroundColor: active() ? GA.pillActiveBg : "transparent",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            transitionProperty: "background-color",
                            transitionDuration: 150,
                          }}
                          hoverStyle={{
                            backgroundColor: active()
                              ? "#0a5788"
                              : "rgba(227, 227, 227, 0.08)",
                          }}
                          activeStyle={{
                            backgroundColor: active()
                              ? "#106399"
                              : "rgba(227, 227, 227, 0.14)",
                          }}
                        >
                          <Text
                            style={{
                              color: active() ? GA.pillActiveText : GA.textSecondary,
                              fontSize: 12,
                              fontWeight: active() ? "600" : "400",
                            }}
                          >
                            {opt().label}
                          </Text>
                        </Button>
                      );
                    }}
                  </Each>
                </View>
              </View>

              <View style={{ height: 1, backgroundColor: GA.divider }} />

              {/* Scannable Report Rows */}
              <If
                when={filteredItems().length > 0}
                else={
                  <View style={{ alignItems: "center", paddingVertical: 28, gap: 10 }}>
                    <Text style={{ color: GA.textSecondary, fontSize: 14 }}>
                      {timeRangeFilter() !== "all" &&
                      mergedPool().length > 0 &&
                      !filterCode().trim() &&
                      frameworkFilter() === "all"
                        ? `最近一周暂无报告（历史共 ${totalPoolCount()} 份）`
                        : hasActiveFilters()
                          ? "没有符合当前筛选条件的报告"
                          : "暂无个股分析报告"}
                    </Text>
                    <If
                      when={
                        timeRangeFilter() !== "all" &&
                        mergedPool().length > 0 &&
                        !filterCode().trim() &&
                        frameworkFilter() === "all"
                      }
                      else={
                        <If when={hasActiveFilters()}>
                          <GoogleButton
                            label="重置筛选"
                            variant="tonal"
                            compact
                            onPress={handleResetFilters}
                          />
                        </If>
                      }
                    >
                      <GoogleButton
                        label="查看全部报告"
                        variant="tonal"
                        compact
                        onPress={() => {
                          timeRangeFilter.set("all");
                          reportPage.set(1);
                        }}
                      />
                    </If>
                  </View>
                }
              >
                <View style={{ gap: 6 }}>
                  <View>
                    <Each of={pagedReportGroups()} key={(g) => g.key}>
                      {(group, idx) => {
                        const item = () => group().primaryItem;
                        const consensus = () => group().consensus;
                        const hasStrategyScores = () =>
                          !group().isMarketReview &&
                          consensus().entries.some((e) => e.score != null);
                        const rowCtxKey = () =>
                          group().isMultiFramework
                            ? `${group().stockCode}-${group().dateKey}`
                            : String(item().id);
                        const rowPrimarySkillId = () =>
                          (item().skills || []).map((s) => s.trim()).filter(Boolean)[0] || "";
                        const stockTargetLabel = () =>
                          item().stock_name
                            ? `${item().stock_name}（${item().stock_code}）`
                            : item().stock_code;
                        const rowDeleteLabel = () =>
                          group().isMarketReview
                            ? `${formatMarketReviewRegion(item().region)}大盘复盘`
                            : stockTargetLabel();
                        const isRowDeleting = () => {
                          const active = new Set(deletingRecordIds());
                          return group().items.some((it) => active.has(it.id));
                        };
                        const menuItemStyle = {
                          flexDirection: "row" as const,
                          alignItems: "center" as const,
                          justifyContent: "space-between" as const,
                          gap: 12,
                          minHeight: 34,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 8,
                          cursor: "pointer" as const,
                        };
                        return (
                          <View>
                            <If when={idx() > 0}>
                              <View
                                style={{
                                  height: 1,
                                  backgroundColor: GA.divider,
                                  marginHorizontal: 10,
                                }}
                              />
                            </If>
                            <ContextMenu
                              testID={`report-context-menu-${rowCtxKey()}`}
                              offset={4}
                              margin={10}
                              popupStyle={{
                                backgroundColor: GA.surfaceElevated,
                                borderRadius: 12,
                                borderWidth: 1,
                                borderColor: GA.borderStrong,
                                padding: 5,
                                minWidth: 224,
                                gap: 2,
                                boxShadow: [{ x: 0, y: 12, blur: 32, color: "#00000099" }],
                              }}
                              trigger={
                                <View
                                  testID={
                                    group().isMultiFramework
                                      ? `report-group-${group().stockCode}-${group().dateKey}`
                                      : `report-row-${item().id}`
                                  }
                                  onPress={() => void loadReportById(item())}
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 16,
                                    paddingVertical: 14,
                                    paddingHorizontal: 10,
                                    borderRadius: 14,
                                    backgroundColor: "transparent",
                                    cursor: "pointer",
                                    transitionProperty: "background-color",
                                    transitionDuration: 150,
                                  }}
                                  hoverStyle={{ backgroundColor: "rgba(227, 227, 227, 0.06)" }}
                                  activeStyle={{ backgroundColor: "rgba(227, 227, 227, 0.11)" }}
                                >
                                  {/* Left: Identity + Stance/Consensus Pills + Strategy Score Strip (or Fallback Summary) */}
                                  <View style={{ flex: 1, gap: 6 }}>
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
                                        {item().stock_name || item().stock_code}
                                      </Text>
                                      <If when={item().report_type !== "market_review"}>
                                        <Text
                                          style={{
                                            color: GA.textMuted,
                                            fontSize: 12,
                                            lineHeight: 16,
                                            fontVariant: "tabular-nums",
                                          }}
                                        >
                                          {item().stock_code}
                                        </Text>
                                      </If>
                                      <If
                                        when={group().isMultiFramework}
                                        else={
                                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                            <If when={item().report_type === "market_review" || !hasStrategyScores()}>
                                              <StatusPill
                                                label={
                                                  item().report_type === "market_review"
                                                    ? formatMarketReviewRegion(item().region)
                                                    : formatReportFrameworkLabel(
                                                        item().skills,
                                                        item().report_type,
                                                      )
                                                }
                                              />
                                            </If>
                                            <If
                                              when={Boolean(
                                                cleanAdviceLabel(
                                                  item().operation_advice,
                                                  item().sentiment_score,
                                                  item().report_type === "market_review",
                                                ),
                                              )}
                                            >
                                              <StatusPill
                                                label={cleanAdviceLabel(
                                                  item().operation_advice,
                                                  item().sentiment_score,
                                                  item().report_type === "market_review",
                                                )}
                                                tone={advicePillTone(
                                                  item().operation_advice,
                                                  item().sentiment_score,
                                                  item().report_type === "market_review",
                                                )}
                                              />
                                            </If>
                                          </View>
                                        }
                                      >
                                        <StatusPill
                                          label={`${consensus().total} 视角会诊`}
                                          tone="accent"
                                        />
                                        <StatusPill
                                          label={consensus().headline}
                                          tone={consensus().tone}
                                        />
                                      </If>
                                    </View>

                                    <If
                                      when={hasStrategyScores()}
                                      else={
                                        <If when={Boolean(item().analysis_summary || item().trend_prediction)}>
                                          <Text
                                            style={{
                                              color: GA.textSecondary,
                                              fontSize: 13,
                                              numberOfLines: 1,
                                            }}
                                          >
                                            {item().analysis_summary || item().trend_prediction || ""}
                                          </Text>
                                        </If>
                                      }
                                    >
                                      <View
                                        style={{
                                          flexDirection: "row",
                                          alignItems: "center",
                                          gap: 6,
                                          flexWrap: "wrap",
                                        }}
                                      >
                                        <Each of={consensus().entries} key={(e) => e.frameworkId}>
                                          {(entry) => (
                                            <Button
                                              onPress={() => void loadReportById(entry().item)}
                                              style={{
                                                flexDirection: "row",
                                                alignItems: "center",
                                                gap: 4,
                                                paddingHorizontal: 8,
                                                paddingVertical: 2,
                                                borderRadius: 6,
                                                backgroundColor: GA.canvas,
                                                borderWidth: 1,
                                                borderColor: GA.divider,
                                                overflow: "hidden",
                                                cursor: "pointer",
                                              }}
                                              hoverStyle={{
                                                borderColor: GA.accent,
                                                backgroundColor: "rgba(168, 199, 250, 0.12)",
                                              }}
                                            >
                                              <Text style={{ color: GA.textSecondary, fontSize: 11 }}>
                                                {entry().shortName}
                                              </Text>
                                              <Text
                                                style={{
                                                  color: stanceTextColor(entry().stance),
                                                  fontSize: 11,
                                                  fontWeight: "600",
                                                  fontVariant: "tabular-nums",
                                                }}
                                              >
                                                {`${shortAdviceLabel(
                                                  entry().item.operation_advice,
                                                  entry().stanceLabel,
                                                  entry().score,
                                                )}${
                                                  entry().score != null ? ` ${entry().score}` : ""
                                                }`}
                                              </Text>
                                            </Button>
                                          )}
                                        </Each>
                                      </View>
                                    </If>
                                  </View>

                                  {/* Right: Vertically Aligned Score + Time */}
                                  <View style={{ alignItems: "flex-end", gap: 5, flexShrink: 0 }}>
                                    <If
                                      when={group().isMultiFramework}
                                      else={
                                        <If when={item().sentiment_score != null}>
                                          <Text
                                            style={{
                                              color: scoreColor(item().sentiment_score),
                                              fontSize: 13,
                                              fontWeight: "600",
                                              fontVariant: "tabular-nums",
                                            }}
                                          >
                                            {item().sentiment_score} 分
                                          </Text>
                                        </If>
                                      }
                                    >
                                      <If when={consensus().avgScore != null}>
                                        <Text
                                          style={{
                                            color: scoreColor(consensus().avgScore),
                                            fontSize: 13,
                                            fontWeight: "600",
                                            fontVariant: "tabular-nums",
                                          }}
                                        >
                                          {`均 ${consensus().avgScore} 分`}
                                        </Text>
                                      </If>
                                    </If>
                                    <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                                      {formatShortTime(item().created_at)}
                                    </Text>
                                  </View>
                                </View>
                              }
                            >
                              <View style={{ paddingHorizontal: 10, paddingVertical: 5 }}>
                                <Text
                                  style={{
                                    color: GA.textMuted,
                                    fontSize: 11,
                                    fontWeight: "600",
                                    fontVariant: "tabular-nums",
                                  }}
                                >
                                  {group().isMarketReview
                                    ? `${item().stock_name || "大盘复盘"} · ${formatMarketReviewRegion(item().region)}`
                                    : group().isMultiFramework
                                      ? `${item().stock_name || item().stock_code} · ${item().stock_code} · ${consensus().total} 视角`
                                      : `${item().stock_name || item().stock_code} · ${item().stock_code}`}
                                </Text>
                              </View>

                              <MenuSeparator
                                style={{
                                  height: 1,
                                  backgroundColor: "rgba(255, 255, 255, 0.14)",
                                  marginVertical: 4,
                                  marginHorizontal: 6,
                                }}
                              />

                              <If
                                when={group().isMarketReview}
                                else={
                                  <Submenu
                                    offset={4}
                                    trigger={
                                      <View
                                        testID={`report-ctx-reanalyze-${rowCtxKey()}`}
                                        style={menuItemStyle}
                                        hoverStyle={{ backgroundColor: GA.surfaceHover }}
                                      >
                                        <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                                          {submitting() ? "提交分析中..." : "重新分析"}
                                        </Text>
                                        <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                                          ›
                                        </Text>
                                      </View>
                                    }
                                  >
                                    <Each of={coreSkills()} key={(sk) => sk.id}>
                                      {(sk) => (
                                        <MenuItem
                                          testID={`report-ctx-skill-${sk().id}-${rowCtxKey()}`}
                                          disabled={submitting()}
                                          onSelect={() =>
                                            void handleTriggerAnalysis(
                                              item().stock_code,
                                              item().stock_name,
                                              sk().id,
                                              false,
                                              true,
                                            )
                                          }
                                          style={menuItemStyle}
                                          hoverStyle={{ backgroundColor: GA.surfaceHover }}
                                        >
                                          <Text style={{ color: GA.textPrimary, fontSize: 13 }}>
                                            {sk().name}
                                          </Text>
                                          <If
                                            when={
                                              !group().isMultiFramework &&
                                              rowPrimarySkillId() === sk().id
                                            }
                                          >
                                            <Text style={{ color: GA.accent, fontSize: 11 }}>
                                              当前
                                            </Text>
                                          </If>
                                        </MenuItem>
                                      )}
                                    </Each>
                                    <MenuSeparator
                                      style={{
                                        height: 1,
                                        backgroundColor: "rgba(255, 255, 255, 0.14)",
                                        marginVertical: 5,
                                        marginHorizontal: 6,
                                      }}
                                    />
                                    <MenuItem
                                      testID={`report-ctx-skill-all-${rowCtxKey()}`}
                                      disabled={submitting()}
                                      onSelect={() =>
                                        void handleTriggerAnalysis(
                                          item().stock_code,
                                          item().stock_name,
                                          ALL_FRAMEWORKS_OPTION_ID,
                                          false,
                                          true,
                                        )
                                      }
                                      style={menuItemStyle}
                                      hoverStyle={{ backgroundColor: GA.surfaceHover }}
                                    >
                                      <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "700" }}>
                                        {ALL_FRAMEWORKS_OPTION_LABEL}
                                      </Text>
                                    </MenuItem>
                                  </Submenu>
                                }
                              >
                                <MenuItem
                                  testID={`report-ctx-reanalyze-market-${item().id}`}
                                  disabled={reanalyzingMarket()}
                                  onSelect={() => void handleRetriggerMarketReview(item().region)}
                                  style={menuItemStyle}
                                  hoverStyle={{ backgroundColor: GA.surfaceHover }}
                                >
                                  <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                                    {reanalyzingMarket() ? "提交复盘中..." : "重新复盘"}
                                  </Text>
                                  <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                                    {formatMarketReviewRegion(item().region)}
                                  </Text>
                                </MenuItem>
                              </If>

                              <MenuSeparator
                                style={{
                                  height: 1,
                                  backgroundColor: "rgba(255, 255, 255, 0.14)",
                                  marginVertical: 4,
                                  marginHorizontal: 6,
                                }}
                              />

                              <If when={group().isMultiFramework}>
                                <Submenu
                                  offset={4}
                                  trigger={
                                    <View
                                      testID={`report-ctx-delete-single-${rowCtxKey()}`}
                                      style={menuItemStyle}
                                      hoverStyle={{ backgroundColor: GA.surfaceHover }}
                                    >
                                      <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                                        删除单份策略
                                      </Text>
                                      <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                                        ›
                                      </Text>
                                    </View>
                                  }
                                >
                                  <Each of={consensus().entries} key={(e) => String(e.item.id)}>
                                    {(entry) => (
                                      <MenuItem
                                        testID={`report-ctx-delete-item-${entry().item.id}`}
                                        disabled={deletingRecordIds().includes(entry().item.id)}
                                        onSelect={() =>
                                          void handleDeleteReports(
                                            [entry().item.id],
                                            `${stockTargetLabel()}「${entry().frameworkName}」`,
                                          )
                                        }
                                        style={menuItemStyle}
                                        hoverStyle={{ backgroundColor: "rgba(242, 139, 130, 0.14)" }}
                                      >
                                        <Text style={{ color: GA.textPrimary, fontSize: 13 }}>
                                          {entry().frameworkName}
                                        </Text>
                                        <If when={entry().score != null}>
                                          <Text
                                            style={{
                                              color: GA.textMuted,
                                              fontSize: 11,
                                              fontVariant: "tabular-nums",
                                            }}
                                          >
                                            {`${entry().score}分`}
                                          </Text>
                                        </If>
                                      </MenuItem>
                                    )}
                                  </Each>
                                </Submenu>
                              </If>

                              <MenuItem
                                testID={`report-ctx-delete-${rowCtxKey()}`}
                                disabled={isRowDeleting()}
                                onSelect={() =>
                                  void handleDeleteReports(
                                    group().items.map((it) => it.id),
                                    rowDeleteLabel(),
                                  )
                                }
                                style={menuItemStyle}
                                hoverStyle={{ backgroundColor: "rgba(242, 139, 130, 0.14)" }}
                              >
                                <Text style={{ color: GA.danger, fontSize: 13, fontWeight: "500" }}>
                                  {isRowDeleting() ? "删除中..." : "删除报告"}
                                </Text>
                                <If when={group().items.length > 1}>
                                  <Text
                                    style={{
                                      color: GA.textMuted,
                                      fontSize: 11,
                                      fontVariant: "tabular-nums",
                                    }}
                                  >
                                    {`共 ${group().items.length} 份`}
                                  </Text>
                                </If>
                              </MenuItem>
                            </ContextMenu>
                          </View>
                        );
                      }}
                    </Each>
                  </View>

                  <GooglePagination
                    testID="reports-pagination"
                    page={safeReportPage()}
                    pageSize={REPORT_PAGE_SIZE}
                    totalItems={displayReportGroups().length}
                    onPageChange={(nextPage) => reportPage.set(nextPage)}
                  />
                </View>
              </If>
            </GoogleCard>
          </View>
            }
          >
            <BacktestScreen headerLeft={renderSubTabBar()} />
          </If>
        }
      >
        {/* ================= DETAIL READING VIEW (Full-Width, Zero Noise) ================= */}
        <View style={{ gap: 14 }}>
          {/* Clean Top Bar: Back + Actions + Content Switch */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <GoogleButton
              label={
                reportDetailReturnTab() === "watchlist"
                  ? "← 返回自选"
                  : reportDetailReturnSubTab() === "backtest"
                    ? "← 返回回测"
                    : "← 返回列表"
              }
              variant="ghost"
              compact
              onPress={handleBackToList}
            />

            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <If
                when={
                  Boolean(selectedItem()?.stock_code) &&
                  selectedItem()?.report_type !== "market_review"
                }
              >
                <GoogleButton
                  testID="report-detail-watchlist-btn"
                  label={
                    sharedWatchlistSymbolSet().has(
                      normalizeStockSymbolKey(selectedItem()?.stock_code),
                    )
                      ? "✓ 已自选"
                      : "+ 加自选"
                  }
                  variant={
                    sharedWatchlistSymbolSet().has(
                      normalizeStockSymbolKey(selectedItem()?.stock_code),
                    )
                      ? "tonal"
                      : "outlined"
                  }
                  compact
                  disabled={Boolean(mutatingWatchlistSymbol())}
                  onPress={() =>
                    void toggleWatchlistStock(
                      selectedItem()!.stock_code,
                      selectedItem()?.stock_name,
                    )
                  }
                />

                <GoogleSelectMenu
                  testID="report-detail-reanalyze-menu"
                  accessibilityLabel="选择策略重新分析"
                  items={detailReanalyzeMenuItems()}
                  onSelect={(skillId) =>
                    void handleTriggerAnalysis(
                      selectedItem()?.stock_code,
                      selectedItem()?.stock_name,
                      skillId,
                      true,
                      true,
                    )
                  }
                  align="end"
                  minMenuWidth={280}
                  disabled={submitting()}
                  chevronColor={GA.textSecondary}
                  style={{
                    height: 32,
                    paddingHorizontal: 13,
                    borderRadius: GA.radiusPill,
                    backgroundColor: "transparent",
                    borderWidth: 1,
                    borderColor: GA.borderStrong,
                    gap: 4,
                    opacity: submitting() ? 0.5 : 1,
                  }}
                  hoverStyle={{
                    backgroundColor: "rgba(227, 227, 227, 0.08)",
                  }}
                >
                  <Text style={{ color: GA.textPrimary, fontSize: 12, fontWeight: "500" }}>
                    {submitting() ? "提交中..." : "重新分析"}
                  </Text>
                </GoogleSelectMenu>
              </If>
            </View>
          </View>

          {/* Live In-Flight Re-Analysis Progress Strip (Immediate Feedback + Auto-Switch) */}
          <If when={detailInFlightTasks().length > 0}>
            <View
              testID="report-detail-reanalyzing-banner"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                paddingHorizontal: 16,
                paddingVertical: 11,
                borderRadius: GA.radiusInner,
                backgroundColor: "rgba(168, 199, 250, 0.08)",
                borderWidth: 1,
                borderColor: "rgba(168, 199, 250, 0.28)",
                flexWrap: "wrap",
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                <StatusPill
                  label={
                    detailInFlightTasks().length > 1
                      ? `${detailInFlightTasks().length} 项策略运行中`
                      : `正在分析 · ${formatReportFrameworkLabel(detailInFlightTasks()[0]?.skills)}`
                  }
                  tone="accent"
                />
                <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                  {`${detailInFlightTasks()[0]?.message || "正在拉取行情与生成研报..."}（完成后自动切换至此研报）`}
                </Text>
              </View>
              <If when={typeof detailInFlightTasks()[0]?.progress === "number"}>
                <Text
                  style={{
                    color: GA.accent,
                    fontSize: 12,
                    fontWeight: "600",
                    fontVariant: "tabular-nums",
                  }}
                >
                  {`${Math.round(detailInFlightTasks()[0]?.progress ?? 0)}%`}
                </Text>
              </If>
            </View>
          </If>

          {/* 1. Stock Identity & Consensus Header (Outside Report Card — Invariant Across Strategy Tabs) */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
              paddingHorizontal: 4,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
              <Text style={{ color: GA.textPrimary, fontSize: 23, fontWeight: "600" }}>
                {selectedItem()?.stock_name || selectedItem()?.stock_code || ""}
              </Text>
              <If
                when={selectedItem()?.report_type === "market_review"}
                else={
                  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                    <Text
                      style={{
                        color: GA.textMuted,
                        fontSize: 13.5,
                        fontVariant: "tabular-nums",
                      }}
                    >
                      {selectedItem()?.stock_code || ""}
                    </Text>
                    <If when={activePrice() != null}>
                      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                        <Text
                          style={{
                            color: GA.textPrimary,
                            fontSize: 18,
                            fontWeight: "600",
                            fontVariant: "tabular-nums",
                          }}
                        >
                          {activePrice()!.toFixed(2)}
                        </Text>
                        <If when={activeChangePct() != null}>
                          <Text
                            style={{
                              color:
                                (activeChangePct() ?? 0) > 0
                                  ? GA.gain
                                  : (activeChangePct() ?? 0) < 0
                                    ? GA.loss
                                    : GA.textSecondary,
                              fontSize: 12.5,
                              fontWeight: "500",
                              fontVariant: "tabular-nums",
                            }}
                          >
                            {formatSignedPct(activeChangePct())}
                          </Text>
                        </If>
                      </View>
                    </If>
                  </View>
                }
              >
                <StatusPill label={formatMarketReviewRegion(selectedItem()?.region)} />
              </If>
            </View>

            {/* Right: Multi-Strategy Consensus Summary OR Single-Strategy Pill */}
            <If
              when={activePeerConsensus() !== null}
              else={
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <If when={selectedItem()?.report_type !== "market_review"}>
                    <StatusPill label={activeFramework()} />
                  </If>
                  <If when={Boolean(activeAdvice())}>
                    <StatusPill label={activeAdvice()} tone={activeAdviceTone()} />
                  </If>
                </View>
              }
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Text style={{ color: GA.textSecondary, fontSize: 12, fontWeight: "500" }}>
                  多视角交叉会诊
                </Text>
                <StatusPill
                  label={activePeerConsensus()!.headline}
                  tone={activePeerConsensus()!.tone}
                />
                <If when={activePeerConsensus()!.avgScore != null}>
                  <Text
                    style={{
                      color: scoreColor(activePeerConsensus()!.avgScore),
                      fontSize: 13,
                      fontWeight: "600",
                      fontVariant: "tabular-nums",
                    }}
                  >
                    {`均分 ${activePeerConsensus()!.avgScore}`}
                  </Text>
                </If>
              </View>
            </If>
          </View>

          {/* 2. Strategy Report Switcher — Reuses the Exact GoogleSegmentedTabs Pill Bar from 选股 */}
          <If when={activePeerConsensus() !== null}>
            <Scroll horizontal>
              <GoogleSegmentedTabs
                testID="multi-framework-consensus-card"
                activeId={String(selectedItem()?.id ?? "")}
                onSelect={(nextIdStr) => {
                  const found = activePeerConsensus()!.entries.find(
                    (e) => String(e.item.id) === nextIdStr,
                  );
                  if (found) {
                    void loadReportById(found.item);
                  }
                }}
                items={activePeerConsensus()!.entries.map((entry) => ({
                  id: String(entry.item.id),
                  label:
                    entry.score != null
                      ? `${entry.frameworkName} (${entry.score})`
                      : entry.frameworkName,
                  testID: `consensus-framework-card-${entry.frameworkId}`,
                }))}
              />
            </Scroll>
          </If>

          {/* 3. Unified Strategy Report Sheet (Verdict + Key Levels + Markdown Body) */}
          <GoogleCard padding={isWide() ? 24 : 16}>
            <View style={{ gap: 18 }}>
              <If
                when={!reportLoading()}
                else={
                  <Text style={{ color: GA.textSecondary, fontSize: 13, paddingVertical: 12 }}>
                    正在加载报告详情...
                  </Text>
                }
              >
                <View style={{ gap: 18 }}>
                  {/* 2a. Clean Flat Metric & Verdict Bar */}
                  <View
                    style={{
                      flexDirection: isWide() ? "row" : "column",
                      alignItems: isWide() ? "center" : "flex-start",
                      justifyContent: "space-between",
                      gap: 12,
                      flexWrap: "wrap",
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: isWide() ? 22 : 14,
                        flexWrap: "wrap",
                      }}
                    >
                      <If when={activePeerConsensus() !== null && Boolean(activeAdvice())}>
                        <StatusPill label={activeAdvice()} tone={activeAdviceTone()} />
                      </If>

                      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                        <Text style={{ color: GA.textMuted, fontSize: 11.5 }}>综合评分</Text>
                        <Text
                          style={{
                            color: scoreColor(activeScore()),
                            fontSize: 16.5,
                            fontWeight: "600",
                            fontVariant: "tabular-nums",
                          }}
                        >
                          {activeScore() != null ? `${activeScore()}` : "--"}
                        </Text>
                        <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                          {reportDetail()?.summary?.sentiment_label || "/ 100"}
                        </Text>
                      </View>

                      <If when={selectedItem()?.report_type === "market_review"}>
                        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                          <Text style={{ color: GA.textMuted, fontSize: 11.5 }}>复盘市场</Text>
                          <Text style={{ color: GA.textPrimary, fontSize: 14, fontWeight: "500" }}>
                            {formatMarketReviewRegion(selectedItem()?.region)}
                          </Text>
                        </View>
                      </If>

                      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                        <Text style={{ color: GA.textMuted, fontSize: 11.5 }}>趋势研判</Text>
                        <Text style={{ color: GA.textPrimary, fontSize: 14, fontWeight: "500" }}>
                          {activeTrend() || "--"}
                        </Text>
                      </View>
                    </View>

                    <Text style={{ color: GA.textMuted, fontSize: 11.5, fontVariant: "tabular-nums" }}>
                      {formatShortTime(selectedItem()?.created_at)}
                      {reportDetail()?.meta?.model_used ? ` · ${reportDetail()!.meta.model_used}` : ""}
                    </Text>
                  </View>

                  {/* 2b. Core Conclusion (Rendered Once, Calm & Legible) */}
                  <If when={Boolean(activeSummaryText())}>
                    <View
                      style={{
                        paddingVertical: 4,
                        paddingLeft: 12,
                        borderLeftWidth: 3,
                        borderColor: GA.accent,
                      }}
                    >
                      <Text style={{ color: GA.textPrimary, fontSize: 13.5, lineHeight: 21 }}>
                        {activeSummaryText()}
                      </Text>
                    </View>
                  </If>

                  {/* 2c. Structured 2×2 Key Levels & Risk Grid */}
                  <If when={hasStrategyPoints()}>
                    <View
                      style={{
                        borderTopWidth: 1,
                        borderColor: GA.divider,
                        paddingTop: 16,
                        gap: 10,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 6,
                        }}
                      >
                        <Text style={{ color: GA.textSecondary, fontSize: 12, fontWeight: "500" }}>
                          关键价位与风控
                        </Text>
                        <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                          到价≠信号，结合收盘确认与失效止损执行
                        </Text>
                      </View>

                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                        <Each of={sniperItems()} key={(pt) => pt.key}>
                          {(pt) => {
                            const parsed = () => parseSniperPoint(pt().raw);
                            const parsedPrice = () => parsed().alertPrice;
                            const monitored = () =>
                              hasMatchingPriceRule(pt().direction, parsedPrice());
                            const busy = () => creatingSniperKey() === pt().key;
                            return (
                              <View
                                style={{
                                  flexBasis: isWide() ? "48%" : "100%",
                                  flexGrow: 1,
                                  minWidth: isWide() ? 260 : 200,
                                  paddingVertical: 10,
                                  paddingHorizontal: 13,
                                  borderRadius: 10,
                                  backgroundColor: GA.canvas,
                                  borderWidth: 1,
                                  borderColor: GA.divider,
                                  gap: 5,
                                  overflow: "hidden",
                                }}
                              >
                                <View
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 8,
                                  }}
                                >
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "baseline",
                                      gap: 8,
                                      flex: 1,
                                      minWidth: 0,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        color: GA.textMuted,
                                        fontSize: 11.5,
                                        flexShrink: 0,
                                      }}
                                    >
                                      {pt().label}
                                    </Text>
                                    <Text
                                      style={{
                                        color: pt().color,
                                        fontSize: 15.5,
                                        fontWeight: "600",
                                        fontVariant: "tabular-nums",
                                        numberOfLines: 1,
                                      }}
                                    >
                                      {parsed().headline}
                                    </Text>
                                  </View>

                                  <If when={parsedPrice() !== null}>
                                    <Button
                                      testID={`sniper-alert-${pt().key}`}
                                      disabled={busy()}
                                      onPress={() => {
                                        if (monitored()) {
                                          navigateTo("alerts");
                                        } else if (parsedPrice() !== null) {
                                          void handleCreateSniperAlert(
                                            pt().key,
                                            pt().label,
                                            pt().direction,
                                            parsedPrice()!,
                                            pt().severity,
                                          );
                                        }
                                      }}
                                      style={{
                                        height: 24,
                                        paddingHorizontal: 9,
                                        borderRadius: GA.radiusPill,
                                        backgroundColor: monitored()
                                          ? "rgba(129, 201, 149, 0.14)"
                                          : "transparent",
                                        borderWidth: 1,
                                        borderColor: monitored()
                                          ? "rgba(129, 201, 149, 0.36)"
                                          : GA.borderStrong,
                                        alignItems: "center",
                                        justifyContent: "center",
                                        flexShrink: 0,
                                        cursor: "pointer",
                                      }}
                                      hoverStyle={{
                                        backgroundColor: monitored()
                                          ? "rgba(129, 201, 149, 0.22)"
                                          : "rgba(227, 227, 227, 0.08)",
                                      }}
                                    >
                                      <Text
                                        style={{
                                          color: monitored() ? GA.loss : GA.accent,
                                          fontSize: 11,
                                          fontWeight: "500",
                                        }}
                                      >
                                        {busy()
                                          ? "创建中..."
                                          : monitored()
                                            ? "✓ 已监控"
                                            : "+ 设监控"}
                                      </Text>
                                    </Button>
                                  </If>
                                </View>

                                <If when={Boolean(parsed().note)}>
                                  <Text
                                    style={{
                                      color: GA.textSecondary,
                                      fontSize: 12,
                                      lineHeight: 18,
                                    }}
                                  >
                                    {parsed().note}
                                  </Text>
                                </If>
                              </View>
                            );
                          }}
                        </Each>
                      </View>
                    </View>
                  </If>

                  {/* 2d. Report Body & Related News (Inside the Same Tabbed Report Sheet!) */}
                  <View
                    style={{
                      borderTopWidth: 1,
                      borderColor: GA.divider,
                      paddingTop: 18,
                      gap: 16,
                    }}
                  >
                    <If when={selectedItem()?.report_type !== "market_review"}>
                      <GoogleSegmentedTabs
                        compact
                        trackBackground={GA.canvas}
                        activeId={detailTab()}
                        onSelect={(id) => detailTab.set(id)}
                        items={[
                          {
                            id: "markdown",
                            label: "研报正文",
                            testID: "report-detail-tab-markdown",
                          },
                          {
                            id: "news",
                            label: `关联资讯 (${reportNews().length})`,
                            testID: "report-detail-tab-news",
                          },
                        ]}
                      />
                    </If>

                    <If
                      when={detailTab() === "markdown"}
                      else={
                        <If
                          when={reportNews().length > 0}
                          else={
                            <Text style={{ color: GA.textSecondary, fontSize: 13, paddingVertical: 12 }}>
                              {reportDetail()?.details?.empty_news_disclosure || "本次分析暂无关联新闻记录。"}
                            </Text>
                          }
                        >
                          <View style={{ gap: 12 }}>
                            <Each of={reportNews()} key={(n, idx) => `${idx}-${n.title}`}>
                              {(item, idx) => (
                                <View style={{ gap: 10 }}>
                                  <If when={idx() > 0}>
                                    <View style={{ height: 1, backgroundColor: GA.divider }} />
                                  </If>
                                  <View style={{ gap: 4 }}>
                                    <Text style={{ color: GA.textPrimary, fontSize: 14, fontWeight: "500" }}>
                                      {item().title}
                                    </Text>
                                    <If when={Boolean(item().snippet)}>
                                      <Text style={{ color: GA.textSecondary, fontSize: 13 }}>
                                        {item().snippet}
                                      </Text>
                                    </If>
                                    <If when={Boolean(item().url)}>
                                      <Text style={{ color: GA.accent, fontSize: 11, numberOfLines: 1 }}>
                                        {item().url}
                                      </Text>
                                    </If>
                                  </View>
                                </View>
                              )}
                            </Each>
                          </View>
                        </If>
                      }
                    >
                      <TextView markdown={reportMarkdown()} selectable />
                    </If>
                  </View>
                </View>
              </If>
            </View>
          </GoogleCard>
        </View>
      </If>
    </View>
  );
}
