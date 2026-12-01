import { computed, effect, signal, Text, View, windowSize } from "nsh";
import {
  Button,
  Checkbox,
  ContextMenu,
  HoverCard,
  MenuItem,
  MenuSeparator,
  Submenu,
} from "nsh/base";
import {
  dsaApi,
  type AlertRuleItem,
  type AnalysisReportDetail,
  type HistoryListItem,
  type StockQuoteResponse,
  type StockSearchItem,
} from "../api/dsa";
import {
  GoogleButton,
  GoogleCard,
  GoogleChip,
  GoogleSelectMenu,
  StatusPill,
} from "../components/GooglePrimitives";
import { StockSearchInput } from "../components/StockSearchInput";
import {
  coreSkills,
  findLatestReportForSymbol,
  flatPositions,
  historyItems,
  navigateTo,
  normalizeStockSymbolKey,
  openPortfolioEntryWithStock,
  openReportById,
  refreshHistory,
  refreshScheduledStockList,
  registerTabRefresh,
  scheduledStockList,
  showNotice,
  switchScreeningSubTab,
  trackSubmittedTask,
} from "../state/appStore";
import { GA } from "../theme/googleAccount";
import {
  detectMarketFromStockCode,
  formatMarketLabel,
  formatNumber,
  formatShortTime,
  formatSignedPct,
} from "../utils/format";
import {
  ALL_FRAMEWORKS_OPTION_ID,
  ALL_FRAMEWORKS_OPTION_LABEL,
  buildAnalysisFrameworkOptions,
  canonicalAdviceBadgeStyle,
  getLatestDayConsensusForStock,
  normalizeCanonicalAdvice,
  parseSniperPoint,
  shortAdviceLabel,
  type ReportDayGroup,
} from "../utils/multiFrameworkReport";

type WatchlistFilterMode = "all" | "bullish" | "neutral" | "bearish" | "pending";
type WatchlistStanceKey = "bullish" | "neutral" | "bearish" | "pending";

interface WatchlistEnrichedRow {
  code: string;
  normKey: string;
  name: string;
  marketLabel: string;
  isHeld: boolean;
  price: number | null;
  changePct: number | null;
  latestReport: HistoryListItem | null;
  consensusGroup: ReportDayGroup | null;
  idealBuyPrice: number | null;
  stopLossPrice: number | null;
  takeProfitPrice: number | null;
  distanceToBuyPct: number | null;
  distanceBadgeText: string;
  distanceColor: string;
  stanceKey: WatchlistStanceKey;
}

// Module-level caches so switching tabs back to 自选 feels instant and zero-flicker
const watchlistQuoteCache = signal<Record<string, StockQuoteResponse>>({});
const watchlistNameFallbackCache = signal<Record<string, string>>({});
const watchlistReportDetailCache = signal<Record<number, AnalysisReportDetail>>({});
const watchlistAlertedMap = signal<Record<string, number>>({});
const watchlistExistingRules = signal<AlertRuleItem[]>([]);

function parseFirstNumericPrice(raw: string | null | undefined): number | null {
  return parseSniperPoint(raw).alertPrice;
}

function formatCompactReportTime(raw: string | null | undefined): string {
  const full = formatShortTime(raw);
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}$/.test(full)) {
    return full.slice(5);
  }
  return full;
}

function pickRepresentativeBuyReport(
  consensusGroup: ReportDayGroup | null,
  latestReport: HistoryListItem | null,
): HistoryListItem | null {
  if (!consensusGroup || !consensusGroup.isMultiFramework) {
    return latestReport;
  }
  const entries = consensusGroup.consensus.entries;
  const firstBullish = entries.find((e) => e.stance === "bullish");
  if (firstBullish) return firstBullish.item;
  const firstNonBearish = entries.find((e) => e.stance !== "bearish");
  if (firstNonBearish) return firstNonBearish.item;
  return entries[0]?.item ?? latestReport;
}

function classifyWatchlistStanceAndBuyPoint(
  price: number | null,
  report: HistoryListItem | null,
  idealBuyPrice: number | null,
  consensusGroup?: ReportDayGroup | null,
): {
  stanceKey: WatchlistStanceKey;
  effectiveIdealBuyPrice: number | null;
  distancePct: number | null;
  distanceBadgeText: string;
  distanceColor: string;
} {
  if (!report) {
    return {
      stanceKey: "pending",
      effectiveIdealBuyPrice: null,
      distancePct: null,
      distanceBadgeText: "待分析测算",
      distanceColor: GA.textMuted,
    };
  }

  const score = report.sentiment_score;
  const canon = normalizeCanonicalAdvice(report.operation_advice, score);
  const isMulti = Boolean(consensusGroup && consensusGroup.isMultiFramework);
  const consensus = isMulti ? consensusGroup!.consensus : null;

  // Align filter bucket strictly with the conclusion pill & vertical accent bar
  const stanceKey: WatchlistStanceKey = consensus
    ? consensus.tone === "gain"
      ? "bullish"
      : consensus.tone === "loss"
        ? "bearish"
        : "neutral"
    : canon.stance;

  const isBearishForBuyPoint = consensus
    ? consensus.bearishCount > consensus.bullishCount &&
      (consensus.bearishCount >= Math.ceil(consensus.total * 0.5) ||
        (consensus.bullishCount === 0 && consensus.bearishCount > 0))
    : canon.stance === "bearish";

  if (isBearishForBuyPoint) {
    return {
      stanceKey,
      effectiveIdealBuyPrice: null,
      distancePct: null,
      distanceBadgeText: isMulti ? "会诊偏空 · 暂不买入" : "偏空 · 暂不买入",
      distanceColor: GA.textSecondary,
    };
  }

  let distancePct: number | null = null;
  let distanceBadgeText = "待分析测算";
  let distanceColor: string = GA.textMuted;

  if (idealBuyPrice != null && idealBuyPrice > 0) {
    if (price != null && Number.isFinite(price) && price > 0) {
      distancePct = ((price - idealBuyPrice) / idealBuyPrice) * 100;
      if (distancePct <= 0) {
        distanceBadgeText = "已到买点";
        distanceColor = GA.gain;
      } else if (distancePct <= 2.2) {
        distanceBadgeText = "接近买点";
        distanceColor = GA.textPrimary;
      } else {
        distanceBadgeText = "未到买点";
        distanceColor = GA.textMuted;
      }
    } else {
      distanceBadgeText = "等待现价";
    }
  } else {
    distanceBadgeText = "暂未设买点";
  }

  return {
    stanceKey,
    effectiveIdealBuyPrice: idealBuyPrice,
    distancePct,
    distanceBadgeText,
    distanceColor,
  };
}

export function WatchlistScreen() {
  const isWide = () => windowSize().width >= 860;

  const searchInput = signal("");
  const addingStock = signal(false);
  const removingCode = signal<string | null>(null);
  const analyzingCode = signal<string | null>(null);
  const analyzingAll = signal(false);
  const creatingAlertCode = signal<string | null>(null);
  const filterMode = signal<WatchlistFilterMode>("all");
  const loadingQuotes = signal(false);
  const selectedKeys = signal<string[]>([]);
  const removingSelected = signal(false);

  const heldKeySet = computed<Set<string>>(() => {
    const s = new Set<string>();
    for (const pos of flatPositions()) {
      if (Number(pos.quantity) > 0) {
        const k = normalizeStockSymbolKey(pos.symbol);
        if (k) s.add(k);
      }
    }
    return s;
  });

  const activeAlertPriceMap = computed<Record<string, number | null>>(() => {
    const map: Record<string, number | null> = {};
    for (const rule of watchlistExistingRules()) {
      if (rule.enabled && rule.target_scope === "single_symbol" && rule.target) {
        const k = normalizeStockSymbolKey(rule.target);
        if (k) {
          const p =
            rule.alert_type === "price_cross"
              ? Number((rule.parameters as { price?: unknown } | undefined)?.price)
              : NaN;
          map[k] = Number.isFinite(p) && p > 0 ? p : map[k] ?? null;
        }
      }
    }
    for (const [k, v] of Object.entries(watchlistAlertedMap())) {
      map[k] = Number.isFinite(v) && v > 0 ? v : map[k] ?? null;
    }
    return map;
  });

  const activeAlertedKeySet = computed<Set<string>>(
    () => new Set(Object.keys(activeAlertPriceMap())),
  );

  const loadExistingAlertRules = async () => {
    try {
      const rules = await dsaApi.listAlertRules();
      if (Array.isArray(rules)) {
        watchlistExistingRules.set(rules);
      }
    } catch {
      // Non-fatal in minimal test environments
    }
  };

  let quoteFetchSeq = 0;
  const refreshWatchlistQuotesAndDetails = async (forceQuotes = false) => {
    const codes = scheduledStockList();
    if (codes.length === 0) return;
    const seq = ++quoteFetchSeq;
    loadingQuotes.set(true);
    try {
      const existingQuotes = watchlistQuoteCache();
      const existingNames = watchlistNameFallbackCache();
      await Promise.all(
        codes.map(async (rawCode) => {
          const norm = normalizeStockSymbolKey(rawCode);
          if (!norm) return;
          if (forceQuotes || !existingQuotes[norm]) {
            try {
              const q = await dsaApi.getStockQuote(rawCode);
              if (seq === quoteFetchSeq && q) {
                watchlistQuoteCache.update((prev) => ({ ...prev, [norm]: q }));
                if (q.stock_name) {
                  watchlistNameFallbackCache.update((prev) => ({
                    ...prev,
                    [norm]: q.stock_name!,
                  }));
                }
              }
            } catch {
              if (!existingNames[norm]) {
                try {
                  const sr = await dsaApi.searchStocks(rawCode, 5);
                  const matched = (sr.items || []).find(
                    (it) =>
                      normalizeStockSymbolKey(it.symbol) === norm ||
                      normalizeStockSymbolKey(it.display_code) === norm,
                  );
                  if (matched?.name) {
                    watchlistNameFallbackCache.update((prev) => ({
                      ...prev,
                      [norm]: matched.name,
                    }));
                  }
                } catch {
                  // Ignore search fallback error
                }
              }
            }
          }

          const latestRep = findLatestReportForSymbol(rawCode);
          const consensusGrp = getLatestDayConsensusForStock(historyItems(), rawCode);
          const repForBuy = pickRepresentativeBuyReport(consensusGrp, latestRep);
          const detailTargets = Array.from(
            new Set(
              [repForBuy?.id, latestRep?.id].filter(
                (id): id is number => id != null && !watchlistReportDetailCache()[id],
              ),
            ),
          );
          for (const targetId of detailTargets) {
            try {
              const detail = await dsaApi.getHistoryDetail(targetId);
              watchlistReportDetailCache.update((prev) => ({
                ...prev,
                [targetId]: detail,
              }));
            } catch {
              // Non-fatal if report detail unavailable
            }
          }
        }),
      );
    } finally {
      if (seq === quoteFetchSeq) {
        loadingQuotes.set(false);
      }
    }
  };

  const refreshWatchlistAll = async () => {
    await Promise.all([
      refreshScheduledStockList(),
      refreshHistory(),
      loadExistingAlertRules(),
    ]);
    await refreshWatchlistQuotesAndDetails(true);
  };

  registerTabRefresh("watchlist", refreshWatchlistAll);

  void loadExistingAlertRules();
  effect(() => {
    const list = scheduledStockList();
    void historyItems();
    if (list.length > 0) {
      void refreshWatchlistQuotesAndDetails(false);
    }
  });

  const enrichedRows = computed<WatchlistEnrichedRow[]>(() => {
    const codes = scheduledStockList();
    const quotes = watchlistQuoteCache();
    const fallbackNames = watchlistNameFallbackCache();
    const details = watchlistReportDetailCache();
    const heldSet = heldKeySet();
    const heldPositions = flatPositions();

    const rows: WatchlistEnrichedRow[] = codes.map((code) => {
      const normKey = normalizeStockSymbolKey(code);
      const q = quotes[normKey];
      const latestReport = findLatestReportForSymbol(code);
      const heldPos = heldPositions.find(
        (p) => normalizeStockSymbolKey(p.symbol) === normKey,
      );
      const consensusGroup = getLatestDayConsensusForStock(historyItems(), code);
      const buyReport = pickRepresentativeBuyReport(consensusGroup, latestReport);
      const detail = buyReport
        ? details[buyReport.id] ?? (latestReport ? details[latestReport.id] : undefined)
        : undefined;
      const latestDetail = latestReport ? details[latestReport.id] : undefined;
      const rawIdealBuyPrice = parseFirstNumericPrice(
        detail?.strategy?.ideal_buy || detail?.strategy?.secondary_buy,
      );
      const stopLossPrice = parseFirstNumericPrice(
        detail?.strategy?.stop_loss || latestDetail?.strategy?.stop_loss,
      );
      const takeProfitPrice = parseFirstNumericPrice(
        detail?.strategy?.take_profit || latestDetail?.strategy?.take_profit,
      );

      const price =
        q?.current_price != null && Number.isFinite(q.current_price) && q.current_price > 0
          ? q.current_price
          : heldPos?.last_price != null && Number(heldPos.last_price) > 0
            ? Number(heldPos.last_price)
            : latestReport?.current_price ?? null;

      const changePct =
        q?.change_percent != null && Number.isFinite(q.change_percent)
          ? q.change_percent
          : heldPos?.change_pct != null && Number.isFinite(Number(heldPos.change_pct))
            ? Number(heldPos.change_pct)
            : latestReport?.change_pct ?? null;

      const name =
        q?.stock_name ||
        heldPos?.stock_name ||
        latestReport?.stock_name ||
        fallbackNames[normKey] ||
        code;

      const detectedMkt = detectMarketFromStockCode(code);
      const marketLabel = formatMarketLabel(detectedMkt || "cn");

      const stanceInfo = classifyWatchlistStanceAndBuyPoint(
        price,
        latestReport,
        rawIdealBuyPrice,
        consensusGroup,
      );

      return {
        code,
        normKey,
        name,
        marketLabel,
        isHeld: heldSet.has(normKey),
        price,
        changePct,
        latestReport,
        consensusGroup,
        idealBuyPrice: stanceInfo.effectiveIdealBuyPrice,
        stopLossPrice,
        takeProfitPrice,
        distanceToBuyPct: stanceInfo.distancePct,
        distanceBadgeText: stanceInfo.distanceBadgeText,
        distanceColor: stanceInfo.distanceColor,
        stanceKey: stanceInfo.stanceKey,
      };
    });

    // Preserve insertion order (STOCK_LIST order) so rows never jump around as
    // realtime quotes or report details refresh asynchronously.
    return rows;
  });

  const bullishCount = computed(
    () => enrichedRows().filter((r) => r.stanceKey === "bullish").length,
  );
  const neutralCount = computed(
    () => enrichedRows().filter((r) => r.stanceKey === "neutral").length,
  );
  const bearishCount = computed(
    () => enrichedRows().filter((r) => r.stanceKey === "bearish").length,
  );
  const pendingCount = computed(
    () => enrichedRows().filter((r) => r.stanceKey === "pending").length,
  );

  const visibleRows = computed<WatchlistEnrichedRow[]>(() => {
    const mode = filterMode();
    const all = enrichedRows();
    if (mode === "all") return all;
    return all.filter((r) => r.stanceKey === mode);
  });

  const selectedKeySet = computed<Set<string>>(() => new Set(selectedKeys()));

  const selectedRows = computed<WatchlistEnrichedRow[]>(() => {
    const sel = selectedKeySet();
    if (sel.size === 0) return [];
    return enrichedRows().filter((r) => sel.has(r.normKey));
  });

  const visibleSelectedCount = computed<number>(() => {
    const sel = selectedKeySet();
    if (sel.size === 0) return 0;
    return visibleRows().filter((r) => sel.has(r.normKey)).length;
  });

  const allVisibleSelected = computed<boolean>(
    () => visibleRows().length > 0 && visibleSelectedCount() === visibleRows().length,
  );

  const someVisibleSelected = computed<boolean>(
    () => visibleSelectedCount() > 0 && !allVisibleSelected(),
  );

  effect(() => {
    const validKeys = new Set(enrichedRows().map((r) => r.normKey));
    const cur = selectedKeys();
    if (cur.length === 0) return;
    const next = cur.filter((k) => validKeys.has(k));
    if (next.length !== cur.length) {
      selectedKeys.set(next);
    }
  });

  const toggleRowSelection = (normKey: string, checked: boolean) => {
    selectedKeys.update((prev) => {
      if (checked) {
        return prev.includes(normKey) ? prev : [...prev, normKey];
      }
      return prev.filter((k) => k !== normKey);
    });
  };

  const toggleSelectAllVisible = (checked: boolean) => {
    const visKeys = visibleRows().map((r) => r.normKey);
    if (visKeys.length === 0) return;
    const visSet = new Set(visKeys);
    selectedKeys.update((prev) => {
      if (checked) {
        const merged = new Set(prev);
        for (const k of visKeys) merged.add(k);
        return Array.from(merged);
      }
      return prev.filter((k) => !visSet.has(k));
    });
  };

  const clearSelection = () => {
    selectedKeys.set([]);
  };

  const frameworkMenuOptions = () =>
    buildAnalysisFrameworkOptions(coreSkills(), { includeAllFrameworks: true });

  const handleAddStock = async (symbolRaw: string, picked: StockSearchItem | null) => {
    const clean = (symbolRaw || "").trim();
    if (!clean || addingStock()) return;
    const normKey = normalizeStockSymbolKey(clean);
    if (scheduledStockList().some((s) => normalizeStockSymbolKey(s) === normKey)) {
      showNotice("info", `${picked?.name || clean} 已在自选观察池中。`);
      searchInput.set("");
      return;
    }
    addingStock.set(true);
    try {
      if (picked?.name) {
        watchlistNameFallbackCache.update((prev) => ({
          ...prev,
          [normKey]: picked.name,
        }));
      }
      const res = await dsaApi.addToWatchlist(clean);
      scheduledStockList.set(res.stock_codes || []);
      searchInput.set("");
      showNotice(
        "success",
        `已将 ${picked?.name || clean}（${clean}）加入自选，可随时选择策略发起分析与买点监控。`,
      );
      void refreshWatchlistQuotesAndDetails(true);
    } catch (err) {
      showNotice(
        "error",
        `加入自选失败：${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      addingStock.set(false);
    }
  };

  const handleRemoveStock = async (row: WatchlistEnrichedRow) => {
    if (removingCode()) return;
    removingCode.set(row.code);
    try {
      const res = await dsaApi.removeFromWatchlist(row.code);
      scheduledStockList.set(res.stock_codes || []);
      selectedKeys.update((prev) => prev.filter((k) => k !== row.normKey));
      showNotice("info", `已将 ${row.name}（${row.code}）移出自选`, 6500, {
        label: "撤销",
        onPress: async () => {
          try {
            const restored = await dsaApi.addToWatchlist(row.code);
            scheduledStockList.set(restored.stock_codes || []);
            showNotice("success", `已撤销，恢复 ${row.name}（${row.code}）到自选。`);
            void refreshWatchlistQuotesAndDetails(false);
          } catch (restoreErr) {
            showNotice(
              "error",
              `撤销失败：${restoreErr instanceof Error ? restoreErr.message : String(restoreErr)}`,
            );
          }
        },
      });
    } catch (err) {
      showNotice(
        "error",
        `移除失败：${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      removingCode.set(null);
    }
  };

  const handleAnalyzeSingle = async (row: WatchlistEnrichedRow, skillId: string) => {
    if (analyzingCode()) return;
    analyzingCode.set(row.code);
    try {
      if (skillId === ALL_FRAMEWORKS_OPTION_ID) {
        const skillsToRun = coreSkills();
        let submittedCount = 0;
        let duplicateCount = 0;
        const failedReasons: string[] = [];
        for (const sk of skillsToRun) {
          try {
            const accepted = await dsaApi.analyzeStockAsync(row.code, [sk.id]);
            trackSubmittedTask(accepted.task_id, row.code, row.name, [sk.id]);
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
        if (submittedCount > 0 && duplicateCount === 0 && failedReasons.length === 0) {
          showNotice(
            "success",
            `已提交 ${row.name}（${row.code}）全策略交叉会诊（${submittedCount} 视角），可在顶栏任务胶囊查看进度。`,
          );
        } else if (submittedCount > 0) {
          const extraParts: string[] = [];
          if (duplicateCount > 0) extraParts.push(`${duplicateCount} 个视角已在分析中`);
          if (failedReasons.length > 0) extraParts.push(`${failedReasons.length} 个失败`);
          showNotice(
            "warning",
            `已提交 ${row.name}（${row.code}）${submittedCount} 个视角分析（${extraParts.join("，")}），可在顶栏任务胶囊查看进度。`,
            6500,
          );
        } else if (duplicateCount > 0 && failedReasons.length === 0) {
          showNotice(
            "info",
            `${row.name}（${row.code}）全部 ${duplicateCount} 个视角均已在分析中，可在顶栏任务胶囊查看进度。`,
            5500,
          );
        } else {
          showNotice(
            "error",
            `提交 ${row.name}（${row.code}）分析失败：${failedReasons[0] || "请稍后重试"}`,
            6500,
          );
        }
      } else {
        const accepted = await dsaApi.analyzeStockAsync(row.code, [skillId]);
        trackSubmittedTask(accepted.task_id, row.code, row.name, [skillId]);
        const skillName =
          coreSkills().find((s) => s.id === skillId)?.name || skillId;
        showNotice(
          "success",
          `已使用「${skillName}」开始分析 ${row.name}（${row.code}），可在顶栏任务胶囊查看进度。`,
        );
      }
    } catch (err) {
      showNotice(
        "error",
        `提交 ${row.name}（${row.code}）分析失败：${err instanceof Error ? err.message : String(err)}`,
        6500,
      );
    } finally {
      analyzingCode.set(null);
    }
  };

  const runBatchAnalyzeRows = async (
    rows: WatchlistEnrichedRow[],
    skillId: string,
    opts?: { clearSelectionOnDone?: boolean },
  ) => {
    if (rows.length === 0 || analyzingAll()) return;
    const skillIdsToRun =
      skillId === ALL_FRAMEWORKS_OPTION_ID
        ? coreSkills().map((s) => s.id)
        : [skillId];
    const skillLabel =
      skillId === ALL_FRAMEWORKS_OPTION_ID
        ? ALL_FRAMEWORKS_OPTION_LABEL
        : coreSkills().find((s) => s.id === skillId)?.name || skillId;
    analyzingAll.set(true);
    try {
      let submittedCount = 0;
      const failedItems: Array<{ label: string; reason: string }> = [];
      for (const row of rows) {
        for (const sid of skillIdsToRun) {
          try {
            const accepted = await dsaApi.analyzeStockAsync(row.code, [sid]);
            trackSubmittedTask(accepted.task_id, row.code, row.name, [sid]);
            submittedCount += 1;
          } catch (err) {
            failedItems.push({
              label: row.name || row.code,
              reason: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }
      if (opts?.clearSelectionOnDone && submittedCount > 0) {
        clearSelection();
      }
      if (submittedCount > 0 && failedItems.length === 0) {
        showNotice(
          "success",
          skillId === ALL_FRAMEWORKS_OPTION_ID
            ? `已提交 ${rows.length} 只自选股全策略交叉会诊（共 ${submittedCount} 项任务），可在顶栏任务胶囊查看进度。`
            : `已使用「${skillLabel}」提交 ${submittedCount} 只自选股分析，可在顶栏任务胶囊查看进度。`,
        );
      } else if (submittedCount > 0 && failedItems.length > 0) {
        showNotice(
          "warning",
          `已提交 ${submittedCount} 项分析，另有 ${failedItems.length} 项失败（${failedItems[0].label}：${failedItems[0].reason}）。`,
          6500,
        );
      } else {
        showNotice(
          "error",
          `批量分析提交失败：${failedItems[0]?.reason || "请检查服务连接后重试"}`,
          6500,
        );
      }
    } finally {
      analyzingAll.set(false);
    }
  };

  const handleAnalyzeAllWatchlist = async (skillId: string) => {
    await runBatchAnalyzeRows(enrichedRows(), skillId);
  };

  const handleAnalyzeSelectedWatchlist = async (skillId: string) => {
    await runBatchAnalyzeRows(selectedRows(), skillId, { clearSelectionOnDone: true });
  };

  const handleRemoveSelectedStocks = async () => {
    const targets = selectedRows();
    if (targets.length === 0 || removingSelected()) return;
    removingSelected.set(true);
    const removedRows: WatchlistEnrichedRow[] = [];
    const failedLabels: string[] = [];
    try {
      for (const row of targets) {
        try {
          const res = await dsaApi.removeFromWatchlist(row.code);
          scheduledStockList.set(res.stock_codes || []);
          removedRows.push(row);
        } catch {
          failedLabels.push(row.name || row.code);
        }
      }
      if (removedRows.length > 0) {
        const removedSet = new Set(removedRows.map((r) => r.normKey));
        selectedKeys.update((prev) => prev.filter((k) => !removedSet.has(k)));
        const count = removedRows.length;
        const summary =
          failedLabels.length > 0
            ? `已移出 ${count} 只自选股（${failedLabels.length} 只失败）`
            : `已将所选 ${count} 只股票移出自选`;
        showNotice("info", summary, 6500, {
          label: "撤销",
          onPress: async () => {
            try {
              let latestCodes = scheduledStockList();
              for (const r of removedRows) {
                const restored = await dsaApi.addToWatchlist(r.code);
                latestCodes = restored.stock_codes || latestCodes;
              }
              scheduledStockList.set(latestCodes);
              showNotice("success", `已撤销，恢复 ${count} 只股票到自选。`);
              void refreshWatchlistQuotesAndDetails(false);
            } catch (restoreErr) {
              showNotice(
                "error",
                `撤销失败：${restoreErr instanceof Error ? restoreErr.message : String(restoreErr)}`,
              );
            }
          },
        });
      } else {
        showNotice("error", "批量移出失败，请稍后重试。");
      }
    } finally {
      removingSelected.set(false);
    }
  };

  const handleToggleBuyPointAlert = async (row: WatchlistEnrichedRow) => {
    if (creatingAlertCode()) return;
    creatingAlertCode.set(row.code);
    try {
      if (activeAlertedKeySet().has(row.normKey)) {
        let matchingRules = watchlistExistingRules().filter(
          (rule) =>
            rule.enabled &&
            rule.target_scope === "single_symbol" &&
            rule.target &&
            normalizeStockSymbolKey(rule.target) === row.normKey,
        );
        if (matchingRules.length === 0) {
          try {
            const latestRules = await dsaApi.listAlertRules();
            if (Array.isArray(latestRules)) {
              watchlistExistingRules.set(latestRules);
              matchingRules = latestRules.filter(
                (rule) =>
                  rule.enabled &&
                  rule.target_scope === "single_symbol" &&
                  rule.target &&
                  normalizeStockSymbolKey(rule.target) === row.normKey,
              );
            }
          } catch {
            // Fall through to local cleanup if server list unavailable
          }
        }
        const deletedIds = new Set<number>();
        for (const rule of matchingRules) {
          await dsaApi.deleteAlertRule(rule.id);
          deletedIds.add(rule.id);
        }
        if (deletedIds.size > 0) {
          watchlistExistingRules.update((prev) =>
            prev.filter((r) => !deletedIds.has(r.id)),
          );
        }
        watchlistAlertedMap.update((prev) => {
          const next = { ...prev };
          delete next[row.normKey];
          return next;
        });
        showNotice("info", `已取消 ${row.name}（${row.code}）的买点监控。`);
        return;
      }

      const targetPrice =
        row.idealBuyPrice != null && row.idealBuyPrice > 0
          ? row.idealBuyPrice
          : row.price != null && row.price > 0
            ? Math.round(row.price * 0.97 * 100) / 100
            : null;

      if (targetPrice != null && targetPrice > 0) {
        const labelType = row.idealBuyPrice ? "理想买点" : "回踩观察位";
        const created = await dsaApi.createAlertRule({
          name: `${row.name} ${labelType} (${targetPrice})`,
          target_scope: "single_symbol",
          target: row.code,
          alert_type: "price_cross",
          parameters: { direction: "below", price: targetPrice },
          severity: "info",
          enabled: true,
        });
        watchlistAlertedMap.update((prev) => ({
          ...prev,
          [row.normKey]: targetPrice,
        }));
        if (created) {
          watchlistExistingRules.update((prev) => [created, ...prev]);
        }
        showNotice(
          "success",
          `已为 ${row.name}（${row.code}）设置${labelType}监控（到价 ${targetPrice} 自动提醒）。`,
        );
      } else {
        const created = await dsaApi.createAlertRule({
          name: `${row.name} 自选回踩提醒`,
          target_scope: "single_symbol",
          target: row.code,
          alert_type: "daily_change_pct",
          parameters: { direction: "below", threshold_pct: -3.0 },
          severity: "info",
          enabled: true,
        });
        watchlistAlertedMap.update((prev) => ({
          ...prev,
          [row.normKey]: -3,
        }));
        if (created) {
          watchlistExistingRules.update((prev) => [created, ...prev]);
        }
        showNotice(
          "success",
          `已为 ${row.name}（${row.code}）设置盘中回踩监控提醒。`,
        );
      }
    } catch (err) {
      showNotice(
        "error",
        `${activeAlertedKeySet().has(row.normKey) ? "取消" : "创建"}买点监控失败：${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    } finally {
      creatingAlertCode.set(null);
    }
  };

  const changeColor = (val: number | null | undefined) => {
    if (val == null || !Number.isFinite(val) || val === 0) return GA.textPrimary;
    return val > 0 ? GA.gain : GA.loss;
  };

  return (
    <View style={{ gap: 16 }}>
      {/* Clean Top Header Row: Title + Readiness Summary + Batch Analyze */}
      <View
        style={{
          flexDirection: isWide() ? "row" : "column",
          alignItems: isWide() ? "center" : "flex-start",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={{ color: GA.textPrimary, fontSize: 22, fontWeight: "600" }}>
            自选观察池
          </Text>
          <If when={enrichedRows().length > 0}>
            <StatusPill
              label={`关注 ${enrichedRows().length} 只`}
              tone="neutral"
            />
          </If>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <GoogleSelectMenu
            testID="watchlist-analyze-all-btn"
            accessibilityLabel="选择分析策略批量分析全部自选"
            items={frameworkMenuOptions()}
            onSelect={(skillId) => void handleAnalyzeAllWatchlist(skillId)}
            align="end"
            minMenuWidth={280}
            disabled={enrichedRows().length === 0 || analyzingAll()}
            chevronColor={GA.pillActiveText}
            style={{
              height: 32,
              paddingHorizontal: 12,
              borderRadius: GA.radiusPill,
              backgroundColor: GA.pillActiveBg,
              borderWidth: 1,
              borderColor: GA.pillActiveBg,
              gap: 4,
              opacity: enrichedRows().length === 0 || analyzingAll() ? 0.45 : 1,
            }}
          >
            <Text style={{ color: GA.pillActiveText, fontSize: 12, fontWeight: "500" }}>
              {analyzingAll() ? "提交中..." : "一键分析全部"}
            </Text>
          </GoogleSelectMenu>
        </View>
      </View>

      {/* Main Watchlist Table Card */}
      <GoogleCard padding={18}>
        <View style={{ gap: 12 }}>
          {/* Toolbar: Filter Chips (Left) + Compact Search-to-Add (Right) */}
          <View
            style={{
              flexDirection: isWide() ? "row" : "column",
              alignItems: isWide() ? "center" : "stretch",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <If
              when={enrichedRows().length > 0}
              else={
                <Text style={{ color: GA.textSecondary, fontSize: 12.5 }}>
                  搜索或从「选股」添加关注标的，自动测算理想买点与跟踪分析信号
                </Text>
              }
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <GoogleChip
                  testID="watchlist-filter-all"
                  label={`全部 (${enrichedRows().length})`}
                  active={filterMode() === "all"}
                  onPress={() => filterMode.set("all")}
                />
                <GoogleChip
                  testID="watchlist-filter-bullish"
                  label={`看多 (${bullishCount()})`}
                  active={filterMode() === "bullish"}
                  onPress={() => filterMode.set("bullish")}
                />
                <GoogleChip
                  testID="watchlist-filter-neutral"
                  label={`观望 (${neutralCount()})`}
                  active={filterMode() === "neutral"}
                  onPress={() => filterMode.set("neutral")}
                />
                <GoogleChip
                  testID="watchlist-filter-bearish"
                  label={`看空 (${bearishCount()})`}
                  active={filterMode() === "bearish"}
                  onPress={() => filterMode.set("bearish")}
                />
                <If when={pendingCount() > 0}>
                  <GoogleChip
                    testID="watchlist-filter-pending"
                    label={`待分析 (${pendingCount()})`}
                    active={filterMode() === "pending"}
                    onPress={() => filterMode.set("pending")}
                  />
                </If>
              </View>
            </If>

            <View style={{ width: isWide() ? 330 : "100%" }}>
              <StockSearchInput
                value={searchInput()}
                onChange={(v) => searchInput.set(v)}
                onSelect={(item) => void handleAddStock(item.symbol, item)}
                onSubmitResolved={(sym, item) => void handleAddStock(sym, item)}
                placeholder="+ 搜索代码/名称加自选（如 600519、AAPL）"
                actionLabel={addingStock() ? "添加中" : "添加"}
                actionVariant="tonal"
                actionDisabled={addingStock() || !searchInput().trim()}
              />
            </View>
          </View>

          <If
            when={enrichedRows().length > 0}
            else={
              <View
                style={{
                  paddingVertical: 36,
                  paddingHorizontal: 16,
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <Text style={{ color: GA.textPrimary, fontSize: 15, fontWeight: "500" }}>
                  自选观察池暂无股票
                </Text>
                <Text
                  style={{
                    color: GA.textSecondary,
                    fontSize: 13,
                    textAlign: "center",
                  }}
                >
                  将关注的股票加入自选，随时跟踪走势拐点、买点与持仓止盈止损。
                </Text>
                <GoogleButton
                  testID="watchlist-goto-screening-btn"
                  label="去智能选股发现标的 →"
                  variant="outlined"
                  compact
                  onPress={() => {
                    switchScreeningSubTab("screening");
                    navigateTo("screening");
                  }}
                />
              </View>
            }
          >
            <If
              when={visibleRows().length > 0}
              else={
                <View style={{ paddingVertical: 24, alignItems: "center", gap: 8 }}>
                  <Text style={{ color: GA.textSecondary, fontSize: 13 }}>
                    当前筛选条件下暂无标的
                  </Text>
                  <GoogleButton
                    label="显示全部自选"
                    variant="ghost"
                    compact
                    onPress={() => filterMode.set("all")}
                  />
                </View>
              }
            >
              <View>
                {/* Mobile Compact Select-All Row */}
                <If when={!isWide()}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: 10,
                      paddingBottom: 8,
                    }}
                  >
                    <Checkbox
                      testID="watchlist-select-all-checkbox"
                      accessibilityLabel="全选当前自选股"
                      checked={allVisibleSelected()}
                      indeterminate={someVisibleSelected()}
                      hitSlop={6}
                      onChange={(e) => toggleSelectAllVisible(e.checked)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        cursor: "pointer",
                      }}
                      indicatorStyle={{
                        width: 16,
                        height: 16,
                        borderRadius: 4,
                        borderWidth: 1.5,
                        borderColor:
                          allVisibleSelected() || someVisibleSelected()
                            ? GA.accent
                            : GA.borderStrong,
                        backgroundColor:
                          allVisibleSelected() || someVisibleSelected()
                            ? GA.accent
                            : "transparent",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                      indicator={
                        <If when={allVisibleSelected() || someVisibleSelected()}>
                          <Text
                            style={{
                              color: GA.canvas,
                              fontSize: 11,
                              fontWeight: "700",
                              lineHeight: 13,
                            }}
                          >
                            {allVisibleSelected() ? "✓" : "−"}
                          </Text>
                        </If>
                      }
                    >
                      <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                        全选
                      </Text>
                    </Checkbox>
                  </View>
                </If>

                {/* Crisp Multi-Select + 4-Column Aligned Header on Wide Desktop */}
                <If when={isWide()}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 16,
                      paddingHorizontal: 10,
                      paddingBottom: 8,
                      borderBottomWidth: 1,
                      borderColor: GA.divider,
                    }}
                  >
                    <View
                      style={{
                        width: 20,
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <Checkbox
                        testID="watchlist-select-all-checkbox"
                        accessibilityLabel="全选当前自选股"
                        checked={allVisibleSelected()}
                        indeterminate={someVisibleSelected()}
                        hitSlop={6}
                        onChange={(e) => toggleSelectAllVisible(e.checked)}
                        style={{
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer",
                        }}
                        indicatorStyle={{
                          width: 16,
                          height: 16,
                          borderRadius: 4,
                          borderWidth: 1.5,
                          borderColor:
                            allVisibleSelected() || someVisibleSelected()
                              ? GA.accent
                              : GA.borderStrong,
                          backgroundColor:
                            allVisibleSelected() || someVisibleSelected()
                              ? GA.accent
                              : "transparent",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                        indicator={
                          <If when={allVisibleSelected() || someVisibleSelected()}>
                            <Text
                              style={{
                                color: GA.canvas,
                                fontSize: 11,
                                fontWeight: "700",
                                lineHeight: 13,
                              }}
                            >
                              {allVisibleSelected() ? "✓" : "−"}
                            </Text>
                          </If>
                        }
                      />
                    </View>
                    <Text style={{ flex: 1.25, color: GA.textMuted, fontSize: 11.5, fontWeight: "500" }}>
                      标的
                    </Text>
                    <Text
                      style={{
                        width: 108,
                        textAlign: "right",
                        color: GA.textMuted,
                        fontSize: 11.5,
                        fontWeight: "500",
                      }}
                    >
                      现价 / 涨跌幅
                    </Text>
                    <Text
                      testID="watchlist-col-ideal-buy-header"
                      style={{
                        width: 146,
                        textAlign: "right",
                        color: GA.textMuted,
                        fontSize: 11.5,
                        fontWeight: "500",
                      }}
                    >
                      买点 / 止盈止损
                    </Text>
                    <View style={{ width: 176, paddingLeft: 26 }}>
                      <Text
                        testID="watchlist-col-conclusion-header"
                        style={{
                          color: GA.textMuted,
                          fontSize: 11.5,
                          fontWeight: "500",
                        }}
                      >
                        报告结论
                      </Text>
                    </View>
                    <Text
                      testID="watchlist-col-time-header"
                      style={{
                        width: 86,
                        textAlign: "right",
                        color: GA.textMuted,
                        fontSize: 11.5,
                        fontWeight: "500",
                      }}
                    >
                      分析时间
                    </Text>
                  </View>
                </If>

                <Each of={visibleRows()} key={(row) => row.normKey}>
                  {(row, idx) => {
                    const isAlerted = () => activeAlertedKeySet().has(row().normKey);
                    const monitoredPrice = () => activeAlertPriceMap()[row().normKey] ?? null;
                    const accentBarColor = () => {
                      const s = row().stanceKey;
                      if (s === "bullish") return GA.gain;
                      if (s === "bearish") return GA.loss;
                      if (s === "neutral") return GA.borderStrong;
                      return "transparent";
                    };
                    const isSelected = () => selectedKeySet().has(row().normKey);
                    const targetPriceHint = () =>
                      row().idealBuyPrice != null && row().idealBuyPrice! > 0
                        ? formatNumber(row().idealBuyPrice!, 2)
                        : row().price != null && row().price! > 0
                          ? formatNumber(Math.round(row().price! * 0.97 * 100) / 100, 2)
                          : null;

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
                        <If when={idx() > 0 || !isWide()}>
                          <View
                            style={{
                              height: 1,
                              backgroundColor: GA.divider,
                            }}
                          />
                        </If>

                        <ContextMenu
                          testID={`watchlist-context-menu-${row().code}`}
                          offset={4}
                          margin={10}
                          popupStyle={{
                            backgroundColor: GA.surfaceElevated,
                            borderRadius: 12,
                            borderWidth: 1,
                            borderColor: GA.borderStrong,
                            padding: 5,
                            minWidth: 220,
                            gap: 2,
                            boxShadow: [{ x: 0, y: 12, blur: 32, color: "#00000099" }],
                          }}
                          trigger={
                            <View
                              testID={`watchlist-row-${row().code}`}
                              onPress={
                                row().latestReport !== null
                                  ? () => openReportById(row().latestReport!.id)
                                  : undefined
                              }
                              style={{
                                flexDirection: isWide() ? "row" : "column",
                                alignItems: isWide() ? "center" : "stretch",
                                gap: isWide() ? 16 : 8,
                                paddingVertical: 11,
                                paddingHorizontal: 10,
                                borderRadius: 10,
                                cursor: row().latestReport !== null ? "pointer" : "default",
                                backgroundColor: isSelected()
                                  ? "rgba(168, 199, 250, 0.08)"
                                  : "transparent",
                              }}
                              hoverStyle={{
                                backgroundColor: isSelected()
                                  ? "rgba(168, 199, 250, 0.12)"
                                  : "rgba(255, 255, 255, 0.035)",
                              }}
                            >
                              {/* Desktop Left Checkbox Column */}
                              <If when={isWide()}>
                                <View
                                  style={{
                                    width: 20,
                                    alignItems: "center",
                                    justifyContent: "center",
                                    flexShrink: 0,
                                  }}
                                >
                                  <Checkbox
                                    testID={`watchlist-checkbox-${row().code}`}
                                    accessibilityLabel={`选择 ${row().name}`}
                                    checked={isSelected()}
                                    hitSlop={6}
                                    onChange={(e) =>
                                      toggleRowSelection(row().normKey, e.checked)
                                    }
                                    style={{
                                      alignItems: "center",
                                      justifyContent: "center",
                                      cursor: "pointer",
                                    }}
                                    indicatorStyle={{
                                      width: 16,
                                      height: 16,
                                      borderRadius: 4,
                                      borderWidth: 1.5,
                                      borderColor: isSelected()
                                        ? GA.accent
                                        : GA.borderStrong,
                                      backgroundColor: isSelected()
                                        ? GA.accent
                                        : "transparent",
                                      alignItems: "center",
                                      justifyContent: "center",
                                    }}
                                    indicator={
                                      <If when={isSelected()}>
                                        <Text
                                          style={{
                                            color: GA.canvas,
                                            fontSize: 11,
                                            fontWeight: "700",
                                            lineHeight: 13,
                                          }}
                                        >
                                          ✓
                                        </Text>
                                      </If>
                                    }
                                  />
                                </View>
                              </If>

                              {/* Col 1: Crisp Identity (No 2nd-line description; full detail lives inside report) */}
                              <View
                                style={{
                                  flex: 1.25,
                                  flexDirection: "row",
                                  alignItems: "center",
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
                                    flex: 1,
                                  }}
                                >
                                  <If when={!isWide()}>
                                    <Checkbox
                                      testID={`watchlist-checkbox-${row().code}`}
                                      accessibilityLabel={`选择 ${row().name}`}
                                      checked={isSelected()}
                                      hitSlop={6}
                                      onChange={(e) =>
                                        toggleRowSelection(row().normKey, e.checked)
                                      }
                                      style={{
                                        alignItems: "center",
                                        justifyContent: "center",
                                        cursor: "pointer",
                                      }}
                                      indicatorStyle={{
                                        width: 16,
                                        height: 16,
                                        borderRadius: 4,
                                        borderWidth: 1.5,
                                        borderColor: isSelected()
                                          ? GA.accent
                                          : GA.borderStrong,
                                        backgroundColor: isSelected()
                                          ? GA.accent
                                          : "transparent",
                                        alignItems: "center",
                                        justifyContent: "center",
                                      }}
                                      indicator={
                                        <If when={isSelected()}>
                                          <Text
                                            style={{
                                              color: GA.canvas,
                                              fontSize: 11,
                                              fontWeight: "700",
                                              lineHeight: 13,
                                            }}
                                          >
                                            ✓
                                          </Text>
                                        </If>
                                      }
                                    />
                                  </If>
                                  <View
                                    style={{
                                      width: 3,
                                      height: 20,
                                      borderRadius: 2,
                                      backgroundColor: accentBarColor(),
                                      flexShrink: 0,
                                    }}
                                  />
                                  <Text
                                    style={{
                                      color: GA.textPrimary,
                                      fontSize: 14.5,
                                      fontWeight: "600",
                                    }}
                                  >
                                    {row().name}
                                  </Text>
                                  <Text
                                    style={{
                                      color: GA.textMuted,
                                      fontSize: 12,
                                      fontVariant: "tabular-nums",
                                    }}
                                  >
                                    {`${row().code} · ${row().marketLabel}`}
                                  </Text>

                                  <If when={row().isHeld}>
                                    <View
                                      style={{
                                        height: 20,
                                        paddingHorizontal: 6,
                                        borderRadius: 5,
                                        backgroundColor: "rgba(168, 199, 250, 0.12)",
                                        alignItems: "center",
                                        justifyContent: "center",
                                      }}
                                    >
                                      <Text
                                        style={{
                                          color: GA.accent,
                                          fontSize: 10.5,
                                          fontWeight: "500",
                                        }}
                                      >
                                        已持仓
                                      </Text>
                                    </View>
                                  </If>

                                  {/* Clickable Active Alert Pill: glanceable & 1-click cancel */}
                                  <If when={isAlerted()}>
                                    <Button
                                      testID={`watchlist-alert-badge-${row().code}`}
                                      accessibilityLabel={`取消 ${row().name} 买点监控`}
                                      disabled={creatingAlertCode() === row().code}
                                      onPress={() =>
                                        void handleToggleBuyPointAlert(row())
                                      }
                                      style={{
                                        height: 20,
                                        paddingHorizontal: 7,
                                        borderRadius: 5,
                                        backgroundColor: "rgba(168, 199, 250, 0.12)",
                                        borderWidth: 1,
                                        borderColor: "rgba(168, 199, 250, 0.32)",
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: 4,
                                        cursor: "pointer",
                                      }}
                                      hoverStyle={{
                                        backgroundColor: "rgba(242, 139, 130, 0.16)",
                                        borderColor: "rgba(242, 139, 130, 0.42)",
                                      }}
                                    >
                                      <Text
                                        style={{
                                          color: GA.accent,
                                          fontSize: 10.5,
                                          fontWeight: "500",
                                          fontVariant: "tabular-nums",
                                        }}
                                      >
                                        {monitoredPrice() != null
                                          ? `已盯盘 ${formatNumber(monitoredPrice()!, 2)}`
                                          : "已盯盘"}
                                      </Text>
                                      <Text
                                        style={{
                                          color: GA.textSecondary,
                                          fontSize: 11,
                                          fontWeight: "600",
                                        }}
                                      >
                                        ×
                                      </Text>
                                    </Button>
                                  </If>
                                </View>

                                {/* Mobile-only top-right Price */}
                                <If when={!isWide()}>
                                  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                                    <Text
                                      style={{
                                        color: GA.textPrimary,
                                        fontSize: 14.5,
                                        fontWeight: "600",
                                        fontVariant: "tabular-nums",
                                      }}
                                    >
                                      {row().price != null
                                        ? formatNumber(row().price!, 2)
                                        : "--"}
                                    </Text>
                                    <Text
                                      style={{
                                        color: changeColor(row().changePct),
                                        fontSize: 12,
                                        fontWeight: "500",
                                        fontVariant: "tabular-nums",
                                      }}
                                    >
                                      {row().changePct != null
                                        ? formatSignedPct(row().changePct)
                                        : "--"}
                                    </Text>
                                  </View>
                                </If>
                              </View>

                              {/* Col 2 (Desktop): Realtime Price + Today Change */}
                              <If when={isWide()}>
                                <View
                                  style={{
                                    width: 108,
                                    alignItems: "flex-end",
                                    gap: 2,
                                  }}
                                >
                                  <Text
                                    style={{
                                      color: GA.textPrimary,
                                      fontSize: 14.5,
                                      fontWeight: "600",
                                      fontVariant: "tabular-nums",
                                    }}
                                  >
                                    {row().price != null
                                      ? formatNumber(row().price!, 2)
                                      : loadingQuotes()
                                        ? "..."
                                        : "--"}
                                  </Text>
                                  <Text
                                    style={{
                                      color: changeColor(row().changePct),
                                      fontSize: 12,
                                      fontWeight: "500",
                                      fontVariant: "tabular-nums",
                                    }}
                                  >
                                    {row().changePct != null
                                      ? formatSignedPct(row().changePct)
                                      : "--"}
                                  </Text>
                                </View>
                              </If>

                              {/* Col 3: Non-held -> Buy Point + Distance; Held -> Take Profit + Stop Loss */}
                              <View
                                style={{
                                  width: isWide() ? 146 : undefined,
                                  flexDirection: isWide() ? "column" : "row",
                                  alignItems: isWide() ? "flex-end" : "center",
                                  gap: isWide() ? 2 : 8,
                                }}
                              >
                                <If
                                  when={row().isHeld}
                                  else={
                                    <>
                                      <Text
                                        style={{
                                          color:
                                            row().idealBuyPrice != null
                                              ? GA.accent
                                              : GA.textMuted,
                                          fontSize: 13.5,
                                          fontWeight: "600",
                                          fontVariant: "tabular-nums",
                                        }}
                                      >
                                        {row().idealBuyPrice != null
                                          ? `买点 ${formatNumber(row().idealBuyPrice!, 2)}`
                                          : "--"}
                                      </Text>
                                      <Text
                                        style={{
                                          color: row().distanceColor,
                                          fontSize: 11.5,
                                          fontWeight:
                                            row().distanceToBuyPct != null &&
                                            row().distanceToBuyPct! <= 0
                                              ? "600"
                                              : row().distanceToBuyPct != null &&
                                                  row().distanceToBuyPct! <= 2.2
                                                ? "500"
                                                : "400",
                                          fontVariant: "tabular-nums",
                                        }}
                                      >
                                        {row().distanceBadgeText}
                                      </Text>
                                    </>
                                  }
                                >
                                  <Text
                                    style={{
                                      color:
                                        row().takeProfitPrice != null
                                          ? GA.gain
                                          : GA.textMuted,
                                      fontSize: 12.5,
                                      fontWeight: "600",
                                      fontVariant: "tabular-nums",
                                    }}
                                  >
                                    {`止盈 ${row().takeProfitPrice != null ? formatNumber(row().takeProfitPrice!, 2) : "--"}`}
                                  </Text>
                                  <Text
                                    style={{
                                      color:
                                        row().stopLossPrice != null
                                          ? GA.loss
                                          : GA.textMuted,
                                      fontSize: 11.5,
                                      fontWeight: "500",
                                      fontVariant: "tabular-nums",
                                    }}
                                  >
                                    {`止损 ${row().stopLossPrice != null ? formatNumber(row().stopLossPrice!, 2) : "--"}`}
                                  </Text>
                                </If>
                              </View>

                              {/* Col 4: Report Conclusion (Single or Multi-Framework Consensus) */}
                              <View
                                style={{
                                  width: isWide() ? 176 : undefined,
                                  paddingLeft: isWide() ? 26 : 0,
                                  flexDirection: "row",
                                  alignItems: "center",
                                  justifyContent: isWide() ? "flex-start" : "space-between",
                                  gap: 8,
                                }}
                              >
                                <View
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: 7,
                                    flex: isWide() ? 1 : undefined,
                                  }}
                                >
                                  <If
                                    when={row().latestReport !== null}
                                    else={
                                      <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                                        未分析
                                      </Text>
                                    }
                                  >
                                    <If
                                      when={Boolean(
                                        row().consensusGroup && row().consensusGroup!.isMultiFramework,
                                      )}
                                      else={
                                        <View
                                          style={{
                                            height: 22,
                                            paddingHorizontal: 8,
                                            borderRadius: 6,
                                            backgroundColor: normalizeCanonicalAdvice(
                                              row().latestReport!.operation_advice,
                                              row().latestReport!.sentiment_score,
                                            ).bg,
                                            alignItems: "center",
                                            justifyContent: "center",
                                          }}
                                        >
                                          <Text
                                            style={{
                                              color: normalizeCanonicalAdvice(
                                                row().latestReport!.operation_advice,
                                                row().latestReport!.sentiment_score,
                                              ).color,
                                              fontSize: 11.5,
                                              fontWeight: "600",
                                              fontVariant: "tabular-nums",
                                            }}
                                          >
                                            {`${normalizeCanonicalAdvice(
                                              row().latestReport!.operation_advice,
                                              row().latestReport!.sentiment_score,
                                            ).label}${
                                              row().latestReport!.sentiment_score != null
                                                ? ` ${row().latestReport!.sentiment_score}分`
                                                : ""
                                            }`}
                                          </Text>
                                        </View>
                                      }
                                    >
                                      <HoverCard
                                        placement="top"
                                        align="start"
                                        offset={6}
                                        openDelay={120}
                                        popupStyle={{
                                          backgroundColor: GA.surfaceElevated,
                                          borderRadius: 12,
                                          borderWidth: 1,
                                          borderColor: GA.borderStrong,
                                          padding: 10,
                                          minWidth: 230,
                                          boxShadow: [{ x: 0, y: 10, blur: 24, color: "#00000088" }],
                                        }}
                                        trigger={
                                          <View
                                            testID={`watchlist-consensus-${row().code}`}
                                            style={{
                                              height: 22,
                                              paddingHorizontal: 8,
                                              borderRadius: 6,
                                              backgroundColor: canonicalAdviceBadgeStyle(
                                                row().consensusGroup!.consensus.tone,
                                              ).bg,
                                              borderWidth: 1,
                                              borderColor: canonicalAdviceBadgeStyle(
                                                row().consensusGroup!.consensus.tone,
                                              ).borderColor,
                                              alignItems: "center",
                                              justifyContent: "center",
                                            }}
                                          >
                                            <Text
                                              style={{
                                                color: canonicalAdviceBadgeStyle(
                                                  row().consensusGroup!.consensus.tone,
                                                ).color,
                                                fontSize: 11,
                                                fontWeight: "600",
                                                fontVariant: "tabular-nums",
                                              }}
                                            >
                                              {row().consensusGroup!.consensus.compactBadge}
                                            </Text>
                                          </View>
                                        }
                                      >
                                        <View style={{ gap: 6 }}>
                                          <Text
                                            style={{
                                              color: GA.textPrimary,
                                              fontSize: 12,
                                              fontWeight: "600",
                                            }}
                                          >
                                            {`${row().name} · ${row().consensusGroup!.consensus.headline}`}
                                          </Text>
                                          <Each
                                            of={row().consensusGroup!.consensus.entries}
                                            key={(e) => e.frameworkId}
                                          >
                                            {(entry) => (
                                              <View
                                                style={{
                                                  flexDirection: "row",
                                                  alignItems: "center",
                                                  justifyContent: "space-between",
                                                  gap: 10,
                                                }}
                                              >
                                                <Text style={{ color: GA.textSecondary, fontSize: 11 }}>
                                                  {entry().frameworkName}
                                                </Text>
                                                <Text
                                                  style={{
                                                    color:
                                                      entry().stance === "bullish"
                                                        ? GA.gain
                                                        : entry().stance === "bearish"
                                                          ? GA.loss
                                                          : GA.textSecondary,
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
                                                    entry().score != null ? ` ${entry().score}分` : ""
                                                  }`}
                                                </Text>
                                              </View>
                                            )}
                                          </Each>
                                        </View>
                                      </HoverCard>
                                    </If>
                                  </If>
                                </View>

                                {/* Mobile-only inline analysis time */}
                                <If when={!isWide() && row().latestReport !== null}>
                                  <Text
                                    style={{
                                      color: GA.textMuted,
                                      fontSize: 11,
                                      fontVariant: "tabular-nums",
                                    }}
                                  >
                                    {formatCompactReportTime(row().latestReport!.created_at)}
                                  </Text>
                                </If>
                              </View>

                              {/* Col 5 (Desktop): Analysis Time */}
                              <If when={isWide()}>
                                <Text
                                  style={{
                                    width: 86,
                                    textAlign: "right",
                                    color: GA.textMuted,
                                    fontSize: 11.5,
                                    fontVariant: "tabular-nums",
                                  }}
                                >
                                  {row().latestReport !== null
                                    ? formatCompactReportTime(row().latestReport!.created_at)
                                    : "--"}
                                </Text>
                              </If>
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
                              {`${row().name} · ${row().code}`}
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

                          <Submenu
                            offset={4}
                            trigger={
                              <View
                                testID={`watchlist-ctx-analyze-${row().code}`}
                                style={menuItemStyle}
                                hoverStyle={{ backgroundColor: GA.surfaceHover }}
                              >
                                <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                                  {analyzingCode() === row().code ? "提交分析中..." : "分析"}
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
                                  testID={`watchlist-ctx-skill-${sk().id}-${row().code}`}
                                  disabled={analyzingCode() === row().code}
                                  onSelect={() =>
                                    void handleAnalyzeSingle(row(), sk().id)
                                  }
                                  style={menuItemStyle}
                                  hoverStyle={{ backgroundColor: GA.surfaceHover }}
                                >
                                  <Text style={{ color: GA.textPrimary, fontSize: 13 }}>
                                    {sk().name}
                                  </Text>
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
                              testID={`watchlist-ctx-skill-all-${row().code}`}
                              disabled={analyzingCode() === row().code}
                              onSelect={() =>
                                void handleAnalyzeSingle(row(), ALL_FRAMEWORKS_OPTION_ID)
                              }
                              style={menuItemStyle}
                              hoverStyle={{ backgroundColor: GA.surfaceHover }}
                            >
                              <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "700" }}>
                                {ALL_FRAMEWORKS_OPTION_LABEL}
                              </Text>
                            </MenuItem>
                          </Submenu>

                          <MenuItem
                            testID={`watchlist-ctx-alert-${row().code}`}
                            disabled={creatingAlertCode() === row().code}
                            onSelect={() => void handleToggleBuyPointAlert(row())}
                            style={menuItemStyle}
                            hoverStyle={{ backgroundColor: GA.surfaceHover }}
                          >
                            <Text
                              style={{
                                color: isAlerted() ? GA.warning : GA.textPrimary,
                                fontSize: 13,
                                fontWeight: "500",
                              }}
                            >
                              {isAlerted() ? "取消买点监控" : "监控买点"}
                            </Text>
                            <If when={!isAlerted() && targetPriceHint() !== null}>
                              <Text
                                style={{
                                  color: GA.textMuted,
                                  fontSize: 11,
                                  fontVariant: "tabular-nums",
                                }}
                              >
                                {targetPriceHint()!}
                              </Text>
                            </If>
                          </MenuItem>

                          <MenuItem
                            testID={`watchlist-ctx-buy-${row().code}`}
                            onSelect={() =>
                              openPortfolioEntryWithStock({
                                symbol: row().code,
                                name: row().name !== row().code ? row().name : "",
                                suggestedPrice: row().price,
                                removeFromWatchlistOnSave: true,
                              })
                            }
                            style={menuItemStyle}
                            hoverStyle={{ backgroundColor: GA.surfaceHover }}
                          >
                            <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                              记录买入
                            </Text>
                          </MenuItem>

                          <MenuSeparator
                            style={{
                              height: 1,
                              backgroundColor: "rgba(255, 255, 255, 0.14)",
                              marginVertical: 4,
                              marginHorizontal: 6,
                            }}
                          />

                          <MenuItem
                            testID={`watchlist-ctx-remove-${row().code}`}
                            disabled={removingCode() === row().code}
                            onSelect={() => void handleRemoveStock(row())}
                            style={menuItemStyle}
                            hoverStyle={{ backgroundColor: "rgba(242, 139, 130, 0.14)" }}
                          >
                            <Text style={{ color: GA.danger, fontSize: 13, fontWeight: "500" }}>
                              移出自选
                            </Text>
                          </MenuItem>
                        </ContextMenu>
                      </View>
                    );
                  }}
                </Each>

                {/* Bottom Footer: Multi-Select Batch Action Bar (zero row layout shift) or Quiet Hint */}
                <If
                  when={selectedRows().length > 0}
                  else={
                    <View
                      style={{
                        paddingTop: 10,
                        paddingHorizontal: 10,
                        borderTopWidth: 1,
                        borderColor: GA.divider,
                        flexDirection: "row",
                        justifyContent: "flex-end",
                      }}
                    >
                      <Text style={{ color: GA.textMuted, fontSize: 11.5 }}>
                        {isWide()
                          ? "提示：勾选左侧复选框可批量分析或移出 · 点击已分析行查看研报 · 右键任意行分析、设买点监控、记录买入或移出"
                          : "提示：勾选复选框可批量操作 · 点击已分析行查看研报 · 长按任意行唤出更多操作菜单"}
                      </Text>
                    </View>
                  }
                >
                  <View
                    testID="watchlist-batch-bar"
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      marginTop: 10,
                      borderRadius: 10,
                      backgroundColor: "rgba(168, 199, 250, 0.10)",
                      borderWidth: 1,
                      borderColor: "rgba(168, 199, 250, 0.28)",
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <Text
                        style={{
                          color: GA.accent,
                          fontSize: 12.5,
                          fontWeight: "600",
                          fontVariant: "tabular-nums",
                        }}
                      >
                        {`已选 ${selectedRows().length} 只`}
                      </Text>
                      <Button
                        testID="watchlist-batch-clear-btn"
                        onPress={clearSelection}
                        style={{
                          paddingHorizontal: 6,
                          paddingVertical: 3,
                          borderRadius: 6,
                          backgroundColor: "transparent",
                          cursor: "pointer",
                        }}
                        hoverStyle={{ backgroundColor: "rgba(255, 255, 255, 0.06)" }}
                      >
                        <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                          取消选择
                        </Text>
                      </Button>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <GoogleSelectMenu
                        testID="watchlist-batch-analyze-btn"
                        accessibilityLabel="选择策略批量分析已选股票"
                        items={frameworkMenuOptions()}
                        onSelect={(skillId) => void handleAnalyzeSelectedWatchlist(skillId)}
                        align="end"
                        minMenuWidth={280}
                        disabled={analyzingAll() || removingSelected()}
                        chevronColor={GA.pillActiveText}
                        style={{
                          height: 30,
                          paddingHorizontal: 11,
                          borderRadius: GA.radiusPill,
                          backgroundColor: GA.pillActiveBg,
                          gap: 5,
                          opacity: analyzingAll() || removingSelected() ? 0.6 : 1,
                        }}
                      >
                        <Text
                          style={{
                            color: GA.pillActiveText,
                            fontSize: 12,
                            fontWeight: "600",
                          }}
                        >
                          {analyzingAll() ? "提交中..." : "批量分析"}
                        </Text>
                      </GoogleSelectMenu>

                      <GoogleButton
                        testID="watchlist-batch-remove-btn"
                        label={removingSelected() ? "移出中..." : "移出自选"}
                        variant="outlined"
                        compact
                        disabled={removingSelected() || analyzingAll()}
                        onPress={() => void handleRemoveSelectedStocks()}
                      />
                    </View>
                  </View>
                </If>
              </View>
            </If>
          </If>
        </View>
      </GoogleCard>
    </View>
  );
}
