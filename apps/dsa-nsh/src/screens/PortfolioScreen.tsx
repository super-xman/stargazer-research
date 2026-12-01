import {
  cleanup,
  computed,
  effect,
  Image,
  Picker,
  Scroll,
  signal,
  Text,
  View,
  windowSize,
} from "nsh";
import {
  AlertDialog,
  Button,
  ContextMenu,
  Dialog,
  HoverCard,
  Input,
  MenuItem,
  MenuSeparator,
  Submenu,
} from "nsh/base";
import {
  dsaApi,
  type AnalysisReportDetail,
  type PortfolioPositionItem,
  type PortfolioPositionUpsertRequest,
  type PortfolioScreenshotClearedItem,
  type StockSearchItem,
} from "../api/dsa";
import { CurrencyAmountInput } from "../components/CurrencyAmountInput";
import {
  AssetDistributionChart,
  type AssetDistributionMarketRow,
  type AssetDistributionSegment,
  CloseIconButton,
  EditIconButton,
  GoogleButton,
  GoogleCard,
  GoogleChip,
  type GoogleMenuOption,
  GoogleSelectMenu,
  MetricTile,
  ModalToastHost,
  PortfolioPnlLineChart,
  StatusPill,
} from "../components/GooglePrimitives";
import { resolveStockQuery, StockSearchInput } from "../components/StockSearchInput";
import {
  clearNotice,
  coreSkills,
  findLatestReportForSymbol,
  flatPositions,
  formatSkillName,
  globalNotice,
  historyItems,
  normalizeStockSymbolKey,
  openReportById,
  portfolioAvailableCash,
  portfolioEntryExpanded,
  portfolioEntryPrefill,
  portfolioError,
  portfolioPnlSeries,
  portfolioSnapshot,
  positionHistoryLoading,
  principalBaseline,
  refreshPortfolio,
  savePrincipalBaseline,
  scheduledStockList,
  selectedSkillId,
  showNotice,
  totalReturnPct,
  trackSubmittedTask,
} from "../state/appStore";
import { CN_BOARD_COLORS, GA, MARKET_DIST_COLORS } from "../theme/googleAccount";
import {
  detectCnBoard,
  detectMarketFromStockCode,
  formatMarketLabel,
  formatMoney,
  formatNumber,
  formatPct,
  formatPlainAmount,
  formatShortTime,
  formatSignedPct,
  getDefaultCurrencyForMarket,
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
} from "../utils/multiFrameworkReport";

// Module-level cache for holding report strategy levels (stop-loss / take-profit)
const portfolioReportDetailCache = signal<Record<number, AnalysisReportDetail>>({});
const portfolioReportDetailInFlight = new Set<number>();

function formatCompactReportTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const m = iso.match(/(\d{2})-(\d{2})[T ](\d{2}:\d{2})/);
  if (m) return `${m[1]}-${m[2]} ${m[3]}`;
  return formatShortTime(iso);
}

function classifyHoldingReportStyle(
  adviceRaw: string | null | undefined,
  score: number | null | undefined,
): { color: string; bg: string } {
  const canon = normalizeCanonicalAdvice(adviceRaw, score);
  return { color: canon.color, bg: canon.bg };
}

interface StagingRow {
  id: string;
  symbol: string;
  name: string;
  avgCost: string;
  quantity: string;
  currency: string;
  currencyTouched: boolean;
  confidence: "high" | "medium" | "low" | null;
  warning: string | null;
}

let stagingRowSeq = 0;
function nextStagingRowId(): string {
  stagingRowSeq += 1;
  return `row-${stagingRowSeq}`;
}

function createBlankStagingRow(): StagingRow {
  return {
    id: nextStagingRowId(),
    symbol: "",
    name: "",
    avgCost: "",
    quantity: "",
    currency: "CNY",
    currencyTouched: false,
    confidence: null,
    warning: null,
  };
}

function buildAssetDistribution(
  positions: PortfolioPositionItem[],
  availableCash = 0,
): AssetDistributionMarketRow[] {
  const valid = positions.filter(
    (p) => p.price_available && Number(p.market_value_base || 0) > 0,
  );
  const stockTotal = valid.reduce((sum, p) => sum + Number(p.market_value_base || 0), 0);
  const cashVal = Number.isFinite(availableCash) && availableCash > 0 ? availableCash : 0;
  const total = stockTotal + cashVal;
  if (total <= 0) return [];

  const marketMap = new Map<
    string,
    {
      label: string;
      value: number;
      count: number;
      boards: Map<string, { label: string; value: number; count: number }>;
    }
  >();

  for (const pos of valid) {
    const mkt = (pos.market || "cn").trim().toLowerCase();
    const mktLabel = formatMarketLabel(mkt);
    const val = Number(pos.market_value_base || 0);
    const entry = marketMap.get(mkt) ?? {
      label: mktLabel,
      value: 0,
      count: 0,
      boards: new Map(),
    };
    entry.value += val;
    entry.count += 1;

    if (mkt === "cn") {
      const board = detectCnBoard(pos.symbol);
      const curBoard = entry.boards.get(board.key) ?? {
        label: board.label,
        value: 0,
        count: 0,
      };
      curBoard.value += val;
      curBoard.count += 1;
      entry.boards.set(board.key, curBoard);
    }

    marketMap.set(mkt, entry);
  }

  const rows: AssetDistributionMarketRow[] = Array.from(marketMap.entries()).map(
    ([market, item]) => {
      const isCn = market === "cn";
      const segments: AssetDistributionSegment[] = isCn
        ? Array.from(item.boards.entries())
            .map(([boardKey, b]) => ({
              key: `cn-${boardKey}`,
              label: b.label,
              legendLabel: `A股 · ${b.label}`,
              value: b.value,
              weightPct: (b.value / total) * 100,
              marketSharePct: item.value > 0 ? (b.value / item.value) * 100 : 0,
              count: b.count,
              color: CN_BOARD_COLORS[boardKey] ?? CN_BOARD_COLORS.other,
            }))
            .sort((a, b) => b.value - a.value)
        : [
            {
              key: market,
              label: item.label,
              legendLabel: item.label,
              value: item.value,
              weightPct: (item.value / total) * 100,
              marketSharePct: 100,
              count: item.count,
              color: MARKET_DIST_COLORS[market] ?? "#a8c7fa",
            },
          ];

      return {
        market,
        label: item.label,
        value: item.value,
        weightPct: (item.value / total) * 100,
        count: item.count,
        isStacked: isCn,
        segments,
      };
    },
  );

  if (cashVal > 0) {
    const cashPct = (cashVal / total) * 100;
    const cashColor = MARKET_DIST_COLORS.cash ?? "#c4eed0";
    rows.push({
      market: "cash",
      label: "可用资金",
      value: cashVal,
      weightPct: cashPct,
      count: 0,
      isStacked: false,
      segments: [
        {
          key: "cash",
          label: "可用资金",
          legendLabel: "可用资金",
          value: cashVal,
          weightPct: cashPct,
          marketSharePct: 100,
          count: 0,
          color: cashColor,
        },
      ],
    });
  }

  return rows.sort((a, b) => b.value - a.value);
}

export function PortfolioScreen() {
  const isWide = () => windowSize().width >= 840;
  const entryOpen = signal<boolean>(portfolioEntryExpanded());

  // Unified staging state (shared by screenshot auto-parse AND direct manual entry -> 1 save button)
  const pickedName = signal<string>("");
  const screenshotThumbUrl = signal<string | null>(null);
  const dragOver = signal(false);
  const screenshotParsing = signal(false);
  const committing = signal(false);
  const screenshotWarnings = signal<string[]>([]);
  const stagingRows = signal<StagingRow[]>([createBlankStagingRow()]);
  const parsedClearedItems = signal<PortfolioScreenshotClearedItem[]>([]);
  const syncClearOldHoldings = signal<boolean>(true);
  const previewCashAmount = signal<string>("");
  const previewCashCurrency = signal<string>("CNY");
  const hasParsed = signal(false);
  const editingSymbol = signal<string | null>(null);
  const watchlistBuyPrefillSymbol = signal<string | null>(null);
  const graduateFromWatchlist = signal<boolean>(true);

  effect(() => {
    const prefill = portfolioEntryPrefill();
    const shouldExpand = portfolioEntryExpanded();
    if (prefill) {
      const mkt = detectMarketFromStockCode(prefill.symbol);
      const cur = mkt ? getDefaultCurrencyForMarket(mkt) : "CNY";
      setScreenshotThumbFromFile(null);
      pickedName.set("");
      hasParsed.set(false);
      parsedClearedItems.set([]);
      previewCashAmount.set("");
      screenshotWarnings.set([]);
      editingSymbol.set(null);
      watchlistBuyPrefillSymbol.set(prefill.symbol);
      graduateFromWatchlist.set(prefill.removeFromWatchlistOnSave !== false);
      stagingRows.set([
        {
          id: nextStagingRowId(),
          symbol: prefill.symbol,
          name: prefill.name || "",
          avgCost:
            prefill.suggestedPrice != null && Number.isFinite(prefill.suggestedPrice) && prefill.suggestedPrice > 0
              ? String(prefill.suggestedPrice)
              : "",
          quantity: "",
          currency: cur,
          currencyTouched: false,
          confidence: null,
          warning: null,
        },
      ]);
      entryOpen.set(true);
      portfolioEntryPrefill.set(null);
      portfolioEntryExpanded.set(false);
      return;
    }
    if (shouldExpand) {
      entryOpen.set(true);
      portfolioEntryExpanded.set(false);
    }
  });

  const setScreenshotThumbFromFile = (file: File | null) => {
    const prev = screenshotThumbUrl();
    if (prev) {
      try {
        URL.revokeObjectURL(prev);
      } catch {
        // Ignore in headless test runtime
      }
    }
    if (!file) {
      screenshotThumbUrl.set(null);
      return;
    }
    try {
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        screenshotThumbUrl.set(URL.createObjectURL(file));
      } else {
        screenshotThumbUrl.set(null);
      }
    } catch {
      screenshotThumbUrl.set(null);
    }
  };
  cleanup(() => {
    setScreenshotThumbFromFile(null);
  });

  // Total assets inline editor state (calibrates available cash = target total assets - total market value)
  const editingTotalAssets = signal(false);
  const assetsDraftAmount = signal("");
  const assetsSaving = signal(false);

  // Per-row & batch action state
  const analyzingSymbol = signal<string | null>(null);
  const analyzingAll = signal(false);

  const isEntryModalOpen = () => entryOpen() || Boolean(editingSymbol());
  const lockedSnapshotCount = () =>
    (portfolioSnapshot()?.equity_history || []).length;

  const frameworkMenuOptions = (): GoogleMenuOption[] =>
    buildAnalysisFrameworkOptions(coreSkills(), { includeAllFrameworks: true });

  // Hydrate latest report details for holdings so stop-loss / take-profit levels display without flicker
  effect(() => {
    const positions = flatPositions();
    void historyItems();
    const cached = portfolioReportDetailCache();
    const missingIds: number[] = [];
    for (const pos of positions) {
      const rep = findLatestReportForSymbol(pos.symbol);
      if (rep && !cached[rep.id] && !portfolioReportDetailInFlight.has(rep.id)) {
        missingIds.push(rep.id);
      }
    }
    if (missingIds.length === 0) return;
    for (const rid of missingIds) {
      portfolioReportDetailInFlight.add(rid);
      void dsaApi
        .getHistoryDetail(rid)
        .then((detail) => {
          portfolioReportDetailCache.update((prev) => ({ ...prev, [rid]: detail }));
        })
        .catch(() => {
          // Non-fatal if detail unavailable
        })
        .finally(() => {
          portfolioReportDetailInFlight.delete(rid);
        });
    }
  });

  const assetDistribution = computed(() =>
    buildAssetDistribution(flatPositions(), portfolioAvailableCash()),
  );

  // Existing DSA holdings that were explicitly 0-share in the screenshot OR absent from the same market(s)
  const clearableExistingHoldings = computed<PortfolioPositionItem[]>(() => {
    if (!hasParsed()) return [];
    const nonEmptyRows = stagingRows().filter((r) => Boolean(r.symbol.trim()));
    const activeKeys = new Set(
      nonEmptyRows
        .map((r) => normalizeStockSymbolKey(r.symbol))
        .filter(Boolean),
    );
    const explicitClearedKeys = new Set(
      parsedClearedItems()
        .map((c) => normalizeStockSymbolKey(c.symbol))
        .filter(Boolean),
    );
    const previewMarkets = new Set<string>();
    for (const r of nonEmptyRows) {
      const m = detectMarketFromStockCode(r.symbol);
      if (m) previewMarkets.add(m.toLowerCase());
    }
    for (const c of parsedClearedItems()) {
      if (c.market) previewMarkets.add(c.market.toLowerCase());
    }

    return flatPositions().filter((pos) => {
      if (Number(pos.quantity) <= 0) return false;
      const key = normalizeStockSymbolKey(pos.symbol);
      if (!key || activeKeys.has(key)) return false;
      if (explicitClearedKeys.has(key)) return true;
      return (
        nonEmptyRows.length > 0 &&
        previewMarkets.has((pos.market || "").trim().toLowerCase())
      );
    });
  });

  // Zero-share rows in screenshot that are NOT currently in DSA holdings (purely informational)
  const ignoredZeroShareLabels = computed<string[]>(() => {
    const activeKeys = new Set(
      stagingRows()
        .map((r) => normalizeStockSymbolKey(r.symbol))
        .filter(Boolean),
    );
    const clearableKeys = new Set(
      clearableExistingHoldings()
        .map((p) => normalizeStockSymbolKey(p.symbol))
        .filter(Boolean),
    );
    return parsedClearedItems()
      .filter((c) => {
        const k = normalizeStockSymbolKey(c.symbol);
        return Boolean(k) && !activeKeys.has(k) && !clearableKeys.has(k);
      })
      .map((c) => (c.name ? `${c.name} (${c.symbol})` : c.symbol));
  });
  const baseCurrency = () => portfolioSnapshot()?.currency || "CNY";
  const totalMarketValue = () => Number(portfolioSnapshot()?.total_market_value || 0);
  const totalAssetsValue = () => totalMarketValue() + portfolioAvailableCash();
  const positionRatioPct = () => {
    const total = totalAssetsValue();
    return total > 0 ? (totalMarketValue() / total) * 100 : null;
  };
  const cashRatioPct = () => {
    const total = totalAssetsValue();
    return total > 0 ? (portfolioAvailableCash() / total) * 100 : null;
  };

  const openEditTotalAssets = () => {
    const curTotal = totalAssetsValue();
    assetsDraftAmount.set(curTotal > 0 ? String(Math.round(curTotal * 100) / 100) : "");
    editingTotalAssets.set(true);
  };

  const handleSaveTotalAssets = async () => {
    if (assetsSaving()) return;
    const cleaned = assetsDraftAmount().trim().replace(/,/g, "");
    const wanMatch = cleaned.match(/^([+-]?\d+(?:\.\d+)?)\s*[wW万]$/);
    const parsedTarget =
      cleaned === ""
        ? 0
        : wanMatch
          ? Number(wanMatch[1]) * 10000
          : Number(cleaned);
    if (!Number.isFinite(parsedTarget) || parsedTarget < 0) {
      showNotice("warning", "总资产需为大于或等于 0 的数字（支持如 70w 或 700000）。");
      return;
    }
    const targetTotal = Math.round(parsedTarget * 100) / 100;
    const mv = totalMarketValue();
    if (targetTotal < mv - 0.01) {
      showNotice(
        "warning",
        `总资产不能小于当前持仓总市值（${formatPlainAmount(mv)}），如需减少持仓请在下方明细修改。`,
      );
      return;
    }
    const nextCash = Math.max(0, Math.round((targetTotal - mv) * 100) / 100);
    assetsSaving.set(true);
    try {
      await dsaApi.upsertAvailableCash(nextCash, baseCurrency());
      editingTotalAssets.set(false);
      await refreshPortfolio(true);
      showNotice(
        "success",
        `已更新总资产为 ${formatPlainAmount(targetTotal)}（可用资金已同步为 ${formatPlainAmount(nextCash)}）。`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `保存总资产失败：${msg}`);
    } finally {
      assetsSaving.set(false);
    }
  };

  const pnlColor = (val: number | null | undefined) => {
    if (val == null || !Number.isFinite(val) || val === 0) return GA.textPrimary;
    return val > 0 ? GA.gain : GA.loss;
  };

  const resetStagingForm = () => {
    setScreenshotThumbFromFile(null);
    pickedName.set("");
    dragOver.set(false);
    hasParsed.set(false);
    stagingRows.set([createBlankStagingRow()]);
    parsedClearedItems.set([]);
    syncClearOldHoldings.set(true);
    previewCashAmount.set("");
    previewCashCurrency.set("CNY");
    screenshotWarnings.set([]);
    editingSymbol.set(null);
    watchlistBuyPrefillSymbol.set(null);
    graduateFromWatchlist.set(true);
  };

  // ---------- Screenshot Import Handlers (Auto-Parse on Pick / Paste / Drop into Unified Staging) ----------
  const parseScreenshotFile = async (file: File, sourceLabel?: string) => {
    if (!file || screenshotParsing()) return;
    entryOpen.set(true);
    editingSymbol.set(null);
    dragOver.set(false);
    setScreenshotThumbFromFile(file);
    pickedName.set(sourceLabel || file.name || "持仓截图.png");
    hasParsed.set(false);
    parsedClearedItems.set([]);
    syncClearOldHoldings.set(true);
    previewCashAmount.set("");
    previewCashCurrency.set("CNY");
    screenshotWarnings.set([]);
    screenshotParsing.set(true);

    try {
      const res = await dsaApi.parsePortfolioScreenshot(file);
      screenshotWarnings.set(res.warnings || []);
      parsedClearedItems.set(res.cleared_items || []);
      syncClearOldHoldings.set(true);
      previewCashAmount.set(
        res.available_cash != null && Number.isFinite(res.available_cash)
          ? String(res.available_cash)
          : "",
      );
      previewCashCurrency.set((res.available_cash_currency || "CNY").toUpperCase());

      const mappedRows: StagingRow[] = (res.items || []).map((item) => ({
        id: nextStagingRowId(),
        symbol: item.symbol || "",
        name: item.name || "",
        avgCost: item.avg_cost != null ? String(item.avg_cost) : "",
        quantity: item.quantity != null ? String(item.quantity) : "",
        currency: (item.currency || "CNY").toUpperCase(),
        currencyTouched: true,
        confidence: item.confidence || "medium",
        warning: item.warning || null,
      }));
      const clearedCount = (res.cleared_items || []).length;
      if (mappedRows.length === 0 && res.available_cash == null && clearedCount === 0) {
        stagingRows.set([createBlankStagingRow()]);
      } else {
        stagingRows.set(mappedRows);
      }

      hasParsed.set(true);
      if (mappedRows.length === 0 && res.available_cash == null && clearedCount === 0) {
        showNotice("warning", "未识别到有效持仓，请更换更清晰的截图或直接在下方录入。");
      } else {
        const cashHint =
          res.available_cash != null
            ? `与可用资金 ${formatMoney(res.available_cash, res.available_cash_currency || "CNY")}`
            : "";
        const clearedHint =
          clearedCount > 0 ? `（已自动过滤 ${clearedCount} 只清仓 0 股标的）` : "";
        showNotice(
          "info",
          `已识别 ${mappedRows.length} 只持仓${cashHint}${clearedHint}，核对无误后点击下方「保存持仓」即可生效。`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `截图解析失败：${msg}`);
    } finally {
      screenshotParsing.set(false);
    }
  };

  const handlePickAndParseScreenshot = async () => {
    if (screenshotParsing()) return;
    try {
      const images = await Picker.pickImages({
        multiple: false,
        maxDimension: 2048,
        quality: 0.9,
      });
      if (!images || images.length === 0) return;
      const first = images[0];
      await parseScreenshotFile(first.file, first.file.name || "持仓截图.png");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `选择图片失败：${msg}`);
    }
  };

  // Global Ctrl+V / Cmd+V image paste listener while on PortfolioScreen
  const docTarget = (
    globalThis as {
      document?: {
        addEventListener?: (
          type: string,
          listener: (ev: unknown) => void,
          capture?: boolean,
        ) => void;
        removeEventListener?: (
          type: string,
          listener: (ev: unknown) => void,
          capture?: boolean,
        ) => void;
      };
    }
  ).document;
  if (docTarget?.addEventListener) {
    const onDomPaste = (rawEv: unknown) => {
      const ev = rawEv as {
        clipboardData?: {
          items?: ArrayLike<{
            kind?: string;
            type?: string;
            getAsFile?: () => File | null;
          }>;
          files?: ArrayLike<File>;
        };
        preventDefault?: () => void;
      };
      const cd = ev.clipboardData;
      if (!cd) return;
      let pastedImg: File | null = null;
      if (cd.items) {
        for (let i = 0; i < cd.items.length; i += 1) {
          const it = cd.items[i];
          if (it && (it.type || "").startsWith("image/") && it.getAsFile) {
            const f = it.getAsFile();
            if (f) {
              pastedImg = f;
              break;
            }
          }
        }
      }
      if (!pastedImg && cd.files) {
        for (let i = 0; i < cd.files.length; i += 1) {
          const f = cd.files[i];
          if (f && (f.type || "").startsWith("image/")) {
            pastedImg = f;
            break;
          }
        }
      }
      if (pastedImg) {
        ev.preventDefault?.();
        void parseScreenshotFile(pastedImg, "剪贴板截图");
      }
    };
    docTarget.addEventListener("paste", onDomPaste, true);
    cleanup(() => {
      docTarget.removeEventListener?.("paste", onDomPaste, true);
    });
  }

  // ---------- Unified Staging Row Handlers ----------
  const updateStagingRow = (
    id: string,
    field: "symbol" | "avgCost" | "quantity" | "currency",
    value: string,
  ) => {
    stagingRows.update((rows) =>
      rows.map((row) => {
        if (row.id !== id) return row;
        if (field === "symbol") {
          const detected = detectMarketFromStockCode(value);
          return {
            ...row,
            symbol: value,
            currency: row.currencyTouched
              ? row.currency
              : detected
                ? getDefaultCurrencyForMarket(detected)
                : "CNY",
          };
        }
        if (field === "currency") {
          return { ...row, currency: value.toUpperCase(), currencyTouched: true };
        }
        return { ...row, [field]: value };
      }),
    );
  };

  const selectStagingRowStock = (id: string, item: StockSearchItem) => {
    stagingRows.update((rows) =>
      rows.map((row) => {
        if (row.id !== id) return row;
        return {
          ...row,
          symbol: item.symbol,
          name: item.name || row.name,
          currency: row.currencyTouched
            ? row.currency
            : (item.currency || "CNY").toUpperCase(),
          warning: null,
        };
      }),
    );
  };

  const removeStagingRow = (id: string) => {
    stagingRows.update((rows) => {
      const next = rows.filter((r) => r.id !== id);
      if (next.length === 0 && !hasParsed()) {
        return [createBlankStagingRow()];
      }
      return next;
    });
  };

  const addEmptyStagingRow = () => {
    stagingRows.update((rows) => [...rows, createBlankStagingRow()]);
  };

  const handleCommitStaging = async () => {
    if (committing() || screenshotParsing()) return;
    const allRows = stagingRows();
    const activeRows = allRows.filter(
      (r) =>
        r.symbol.trim() !== "" ||
        r.avgCost.trim() !== "" ||
        r.quantity.trim() !== "",
    );
    const cashRaw = previewCashAmount().trim().replace(/,/g, "");
    const hasCash = cashRaw !== "";
    const symbolsToDelete = syncClearOldHoldings()
      ? clearableExistingHoldings().map((p) => p.symbol)
      : [];

    if (activeRows.length === 0 && !hasCash && symbolsToDelete.length === 0) {
      showNotice("warning", "请填写股票代码、成本价与持仓数量，或粘贴持仓截图自动填入。");
      return;
    }

    let parsedCash: number | null = null;
    if (hasCash) {
      const num = Number(cashRaw);
      if (!Number.isFinite(num) || num < 0) {
        showNotice("warning", "可用资金必须为大于或等于 0 的数字。");
        return;
      }
      parsedCash = num;
    }

    committing.set(true);
    try {
      const payload: PortfolioPositionUpsertRequest[] = [];
      const zeroQtyDeleteSymbols: string[] = [];

      for (let i = 0; i < activeRows.length; i += 1) {
        const row = activeRows[i];
        const rawSym = row.symbol.trim();
        const costRaw = row.avgCost.trim().replace(/,/g, "");
        const qtyRaw = row.quantity.trim().replace(/,/g, "");
        const cost = costRaw === "" ? NaN : Number(costRaw);
        const qty = qtyRaw === "" ? NaN : Number(qtyRaw);
        const rowPrefix = activeRows.length > 1 ? `第 ${i + 1} 行` : "";
        if (!rawSym) {
          showNotice(
            "warning",
            rowPrefix ? `${rowPrefix}缺少股票代码，请补全或删除该行。` : "请填写股票代码或名称。",
          );
          return;
        }

        const resolved = await resolveStockQuery(rawSym);
        const sym = resolved.symbol || rawSym;

        // Quantity explicitly set to 0 -> treat as clearing/deleting an existing holding
        if (qtyRaw !== "" && Number.isFinite(qty) && qty === 0) {
          const symKey = normalizeStockSymbolKey(sym);
          const matchedExisting =
            flatPositions().find((p) => normalizeStockSymbolKey(p.symbol) === symKey) ??
            (editingSymbol()
              ? flatPositions().find((p) => p.symbol === editingSymbol())
              : undefined);
          if (matchedExisting) {
            zeroQtyDeleteSymbols.push(matchedExisting.symbol);
            continue;
          }
          showNotice(
            "warning",
            `「${sym}」不在当前持仓中，新增持仓数量须大于 0。`,
          );
          return;
        }

        if (!Number.isFinite(cost) || cost <= 0 || !Number.isFinite(qty) || qty <= 0) {
          showNotice(
            "warning",
            rowPrefix
              ? `${rowPrefix}（${rawSym}）的成本价与数量必须大于 0。`
              : "成本价与持仓数量必须大于 0。",
          );
          return;
        }

        const effectiveCurrency =
          !row.currencyTouched && resolved.item?.currency
            ? resolved.item.currency.toUpperCase()
            : (row.currency || "CNY").toUpperCase();
        const effectiveMarket =
          detectMarketFromStockCode(sym) ??
          ((resolved.item?.market as "cn" | "hk" | "us" | "jp" | "kr" | "tw" | undefined) ??
            undefined);

        payload.push({
          symbol: sym,
          avg_cost: cost,
          quantity: qty,
          currency: effectiveCurrency,
          market: effectiveMarket,
        });
      }

      const allDeleteSymbols = Array.from(
        new Set([...symbolsToDelete, ...zeroQtyDeleteSymbols]),
      );

      if (payload.length === 0 && !hasCash && allDeleteSymbols.length === 1 && !hasParsed()) {
        const clearedSym = allDeleteSymbols[0];
        await dsaApi.deletePosition(clearedSym);
        showNotice(
          "success",
          `已将 ${clearedSym} 持仓数量更新为 0 并清仓移除。`,
        );
      } else if (!hasParsed() && payload.length === 1 && !hasCash && allDeleteSymbols.length === 0) {
        const res = await dsaApi.upsertPosition(payload[0]);
        showNotice(
          "success",
          res.overwritten
            ? `已覆盖更新 ${res.symbol}（${formatMarketLabel(res.market)} · ${res.currency}）。`
            : `已保存持仓 ${res.symbol}（${formatMarketLabel(res.market)} · ${res.currency}）。`,
        );
      } else {
        const res = await dsaApi.upsertPositionsBatch(payload, {
          availableCash: parsedCash,
          availableCashCurrency: parsedCash != null ? previewCashCurrency() : null,
          deleteSymbols: allDeleteSymbols,
        });
        const cashNote =
          parsedCash != null
            ? `，可用资金 ${formatMoney(parsedCash, previewCashCurrency())}`
            : "";
        const clearNote =
          (res.deleted_count ?? 0) > 0
            ? `，同步清理清仓 ${res.deleted_count} 只`
            : "";
        showNotice(
          "success",
          res.overwritten_count > 0
            ? `已保存 ${res.saved_count} 只持仓（覆盖更新 ${res.overwritten_count} 只${clearNote}）${cashNote}。`
            : payload.length === 0 && (res.deleted_count ?? 0) > 0
              ? `已清仓移除 ${res.deleted_count} 只持仓${cashNote}。`
              : `已保存 ${res.saved_count} 只持仓${clearNote}${cashNote}。`,
        );
      }

      const gradSym =
        watchlistBuyPrefillSymbol() && graduateFromWatchlist()
          ? watchlistBuyPrefillSymbol()
          : null;
      if (gradSym && payload.length > 0) {
        try {
          const wlRes = await dsaApi.removeFromWatchlist(gradSym);
          scheduledStockList.set(wlRes.stock_codes || []);
        } catch {
          // Non-fatal if already removed
        }
      }

      resetStagingForm();
      entryOpen.set(false);
      await refreshPortfolio(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `保存持仓失败：${msg}`);
    } finally {
      committing.set(false);
    }
  };

  const openAddHoldingsModal = () => {
    resetStagingForm();
    entryOpen.set(true);
  };

  const closeEntryModal = () => {
    if (committing()) return;
    resetStagingForm();
    entryOpen.set(false);
  };

  const handleEditPosition = (pos: PortfolioPositionItem) => {
    setScreenshotThumbFromFile(null);
    pickedName.set("");
    hasParsed.set(false);
    parsedClearedItems.set([]);
    previewCashAmount.set("");
    screenshotWarnings.set([]);
    editingSymbol.set(pos.symbol);
    stagingRows.set([
      {
        id: nextStagingRowId(),
        symbol: pos.symbol,
        name: pos.stock_name || "",
        avgCost: String(pos.avg_cost),
        quantity: String(pos.quantity),
        currency: (pos.currency || "CNY").toUpperCase(),
        currencyTouched: true,
        confidence: null,
        warning: null,
      },
    ]);
    entryOpen.set(true);
  };

  const handleDeletePosition = async (pos: PortfolioPositionItem) => {
    const result = await AlertDialog.show({
      title: "删除持仓",
      description: `确认删除持仓 ${pos.symbol}（${formatMarketLabel(pos.market)}）吗？`,
      actions: [
        { id: "cancel", label: "取消", role: "cancel" },
        { id: "delete", label: "确认删除", role: "destructive" },
      ],
    });
    if (result.action !== "delete") return;
    try {
      await dsaApi.deletePosition(pos.symbol);
      if (editingSymbol() === pos.symbol) {
        resetStagingForm();
      }
      showNotice("success", `已删除持仓 ${pos.symbol}。`);
      await refreshPortfolio(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `删除失败：${msg}`);
    }
  };

  const handleAnalyzeHolding = async (
    pos: PortfolioPositionItem,
    skillIdOverride?: string,
  ) => {
    const skillId = (skillIdOverride ?? selectedSkillId()).trim();
    analyzingSymbol.set(pos.symbol);
    try {
      const label = pos.stock_name ? `${pos.stock_name}（${pos.symbol}）` : pos.symbol;
      if (skillId === ALL_FRAMEWORKS_OPTION_ID) {
        const skillsToRun = coreSkills();
        let submitted = 0;
        let duplicateCount = 0;
        const failedReasons: string[] = [];
        for (const sk of skillsToRun) {
          try {
            const res = await dsaApi.analyzePosition(pos.symbol, [sk.id]);
            trackSubmittedTask(res.task_id, pos.symbol, pos.stock_name, [sk.id]);
            submitted += 1;
          } catch (itemErr) {
            const msg = itemErr instanceof Error ? itemErr.message : String(itemErr);
            if (msg.includes("正在分析中")) {
              duplicateCount += 1;
            } else {
              failedReasons.push(`${sk.name}：${msg}`);
            }
          }
        }
        if (submitted > 0 && duplicateCount === 0 && failedReasons.length === 0) {
          showNotice(
            "info",
            `已提交持仓 ${label} 全策略交叉会诊（${submitted} 视角），可在顶栏任务胶囊查看进度。`,
          );
        } else if (submitted > 0) {
          const extraParts: string[] = [];
          if (duplicateCount > 0) extraParts.push(`${duplicateCount} 个视角已在分析中`);
          if (failedReasons.length > 0) extraParts.push(`${failedReasons.length} 个失败`);
          showNotice(
            "warning",
            `已提交持仓 ${label} ${submitted} 个视角分析（${extraParts.join("，")}），可在顶栏任务胶囊查看进度。`,
            6500,
          );
        } else if (duplicateCount > 0 && failedReasons.length === 0) {
          showNotice(
            "info",
            `持仓 ${label} 全部 ${duplicateCount} 个视角均已在分析中，可在顶栏任务胶囊查看进度。`,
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
        const skillArg = skillId ? [skillId] : undefined;
        const skillName = skillId ? formatSkillName(skillId) : "默认综合分析";
        const res = await dsaApi.analyzePosition(pos.symbol, skillArg);
        showNotice(
          "info",
          `已使用「${skillName}」开始分析持仓 ${label}，可在顶栏任务胶囊查看进度。`,
        );
        trackSubmittedTask(res.task_id, pos.symbol, pos.stock_name, skillArg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `提交分析失败：${msg}`);
    } finally {
      analyzingSymbol.set(null);
    }
  };

  const runBatchAnalyzeHoldings = async (
    list: PortfolioPositionItem[],
    skillIdOverride?: string,
  ) => {
    const validList = list.filter((p) => Number(p.quantity) > 0);
    if (validList.length === 0 || analyzingAll()) return;
    const skillId = (skillIdOverride ?? selectedSkillId()).trim();
    const skillIdsToRun =
      skillId === ALL_FRAMEWORKS_OPTION_ID
        ? coreSkills().map((s) => s.id)
        : [skillId];
    const skillName = skillId ? formatSkillName(skillId) : "默认综合分析";
    analyzingAll.set(true);
    let submitted = 0;
    let duplicateCount = 0;
    const failedReasons: string[] = [];
    try {
      for (const pos of validList) {
        for (const sid of skillIdsToRun) {
          const skillArg = sid ? [sid] : undefined;
          try {
            const res = await dsaApi.analyzePosition(pos.symbol, skillArg);
            trackSubmittedTask(res.task_id, pos.symbol, pos.stock_name, skillArg);
            submitted += 1;
          } catch (itemErr) {
            const msg = itemErr instanceof Error ? itemErr.message : String(itemErr);
            if (msg.includes("正在分析中")) {
              duplicateCount += 1;
            } else {
              failedReasons.push(`${pos.stock_name || pos.symbol}：${msg}`);
            }
          }
        }
      }
      if (submitted > 0 && duplicateCount === 0 && failedReasons.length === 0) {
        showNotice(
          "info",
          skillId === ALL_FRAMEWORKS_OPTION_ID
            ? `已提交 ${validList.length} 只持仓全策略交叉会诊（共 ${submitted} 项任务），可在顶栏任务胶囊查看进度。`
            : `已使用「${skillName}」批量提交 ${submitted} 只持仓分析，可在顶栏任务胶囊查看进度。`,
        );
      } else if (submitted > 0) {
        const extraParts: string[] = [];
        if (duplicateCount > 0) extraParts.push(`${duplicateCount} 项已在分析中`);
        if (failedReasons.length > 0) extraParts.push(`${failedReasons.length} 项失败`);
        showNotice(
          "warning",
          `已提交 ${submitted} 项持仓分析（${extraParts.join("，")}），可在顶栏任务胶囊查看进度。`,
          6500,
        );
      } else if (duplicateCount > 0 && failedReasons.length === 0) {
        showNotice(
          "info",
          `所选 ${duplicateCount} 项持仓分析均已在进行中，可在顶栏任务胶囊查看进度。`,
          5500,
        );
      } else {
        showNotice(
          "error",
          `批量提交分析失败：${failedReasons[0] || "请检查服务连接后重试"}`,
          6500,
        );
      }
    } finally {
      analyzingAll.set(false);
    }
  };

  const handleAnalyzeAllHoldings = async (skillIdOverride?: string) => {
    await runBatchAnalyzeHoldings(flatPositions(), skillIdOverride);
  };

  return (
    <View
      style={{ gap: 18 }}
      onFileDrop={(e) => {
        const dropped = (e.files || []).find(
          (f) => f.file !== null && (f.type || "").startsWith("image/"),
        );
        if (dropped?.file) {
          void parseScreenshotFile(dropped.file, dropped.name || "拖拽截图");
        }
      }}
    >
      {/* Page Title */}
      <View
        style={{
          flexDirection: isWide() ? "row" : "column",
          alignItems: isWide() ? "center" : "flex-start",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View style={{ gap: 4 }}>
          <Text style={{ color: GA.textPrimary, fontSize: 24, fontWeight: "500" }}>
            持仓管理
          </Text>
          <Text style={{ color: GA.textSecondary, fontSize: 13 }}>
            A 股、港股与美股集中管理，自动获取实时现价与跨币种估值
          </Text>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <GoogleButton
            testID="toggle-portfolio-entry-btn"
            label="+ 添加 / 更新持仓"
            variant="filled"
            compact
            onPress={openAddHoldingsModal}
          />
        </View>
      </View>

      <If when={Boolean(portfolioError())}>
        <GoogleCard style={{ borderColor: "rgba(242,139,130,0.4)", backgroundColor: GA.dangerBg }}>
          <Text style={{ color: GA.danger, fontSize: 13 }}>
            加载持仓失败：{portfolioError()}
          </Text>
        </GoogleCard>
      </If>

      {/* 4 Aligned Currency-Free KPI Tiles: 总资产 / 总市值 / 当日盈亏 / 持仓盈亏 */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "stretch", gap: 12 }}>
        <MetricTile
          testID="kpi-tile-total-assets"
          valueTestID="kpi-val-total-assets"
          label="总资产"
          style={editingTotalAssets() ? { borderColor: GA.accent } : undefined}
          labelAction={
            <If when={!editingTotalAssets()}>
              <EditIconButton
                testID="edit-total-assets-btn"
                accessibilityLabel="编辑总资产"
                onPress={openEditTotalAssets}
              />
            </If>
          }
          value={
            portfolioSnapshot() === null
              ? "--"
              : formatPlainAmount(totalAssetsValue())
          }
          sub={
            portfolioAvailableCash() > 0 && cashRatioPct() != null
              ? `可用资金 ${formatPlainAmount(portfolioAvailableCash())} · 占 ${formatPct(cashRatioPct())}`
              : "可用资金 0.00"
          }
          customBody={
            editingTotalAssets() ? (
              <View style={{ gap: 8 }}>
                <Input
                  testID="total-assets-input"
                  value={assetsDraftAmount()}
                  onChange={(e) => assetsDraftAmount.set(e.value)}
                  placeholder="输入总资产（如 70w 或 700000）"
                  keyboardType="decimal-pad"
                  style={{
                    height: 36,
                    paddingHorizontal: 10,
                    borderRadius: 10,
                    backgroundColor: GA.canvas,
                    borderWidth: 1,
                    borderColor: GA.border,
                    color: GA.textPrimary,
                    placeholderColor: GA.textMuted,
                    fontSize: 13,
                  }}
                />
                <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 6 }}>
                  <GoogleButton
                    label="取消"
                    variant="ghost"
                    compact
                    onPress={() => editingTotalAssets.set(false)}
                  />
                  <GoogleButton
                    label={assetsSaving() ? "保存中" : "保存"}
                    variant="filled"
                    compact
                    disabled={assetsSaving()}
                    onPress={() => void handleSaveTotalAssets()}
                  />
                </View>
              </View>
            ) : undefined
          }
        />

        <MetricTile
          testID="kpi-tile-market-value"
          valueTestID="kpi-val-market-value"
          label="总市值"
          value={
            portfolioSnapshot() === null
              ? "--"
              : formatPlainAmount(totalMarketValue())
          }
          sub={
            positionRatioPct() != null
              ? `仓位 ${formatPct(positionRatioPct())} · 共 ${flatPositions().length} 只`
              : `共 ${flatPositions().length} 只持仓`
          }
        />

        <MetricTile
          testID="kpi-tile-today-pnl"
          valueTestID="kpi-val-today-pnl"
          label="当日盈亏"
          value={
            portfolioSnapshot()?.today_pnl != null
              ? formatPlainAmount(portfolioSnapshot()!.today_pnl, true)
              : "--"
          }
          valueColor={pnlColor(portfolioSnapshot()?.today_pnl)}
          sub={
            portfolioSnapshot()?.today_pnl_pct != null
              ? `当日涨跌 ${formatSignedPct(portfolioSnapshot()!.today_pnl_pct)}`
              : "较昨收估算"
          }
        />

        <MetricTile
          testID="kpi-tile-holding-pnl"
          valueTestID="kpi-val-holding-pnl"
          label="持仓盈亏"
          value={
            portfolioSnapshot() === null
              ? "--"
              : formatPlainAmount(portfolioSnapshot()?.unrealized_pnl, true)
          }
          valueColor={pnlColor(portfolioSnapshot()?.unrealized_pnl)}
          sub={`持仓收益率 ${formatSignedPct(totalReturnPct())}`}
        />
      </View>

      {/* Asset Distribution & Locked PnL Baseline Charts (Above Holdings List) */}
      <GoogleCard title="资产分布" subtitle="按市场与板块汇总市值占比 · 以本金为基线追踪盈亏走势">
        <View style={{ flexDirection: isWide() ? "row" : "column", gap: 12, alignItems: "stretch" }}>
          <AssetDistributionChart
            rows={assetDistribution()}
            currency={portfolioSnapshot()?.currency || "CNY"}
            wide={isWide()}
          />
          <PortfolioPnlLineChart
            points={portfolioPnlSeries()}
            principal={principalBaseline()}
            currency={portfolioSnapshot()?.currency || "CNY"}
            loading={positionHistoryLoading()}
            lockedSnapshotCount={lockedSnapshotCount()}
            onChangePrincipal={(next) => void savePrincipalBaseline(next)}
          />
        </View>
      </GoogleCard>

      {/* Unified Cross-Market Holdings List */}
      <GoogleCard>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "baseline",
              gap: 10,
              flexWrap: "wrap",
              flex: 1,
            }}
          >
            <Text style={{ color: GA.textPrimary, fontSize: 16, fontWeight: "500" }}>
              持仓明细
            </Text>
            <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
              {`共 ${flatPositions().length} 只持仓 · 市值与盈亏统一折算为${baseCurrency() === "CNY" ? "人民币" : baseCurrency()}`}
            </Text>
          </View>
          <If when={flatPositions().length > 0}>
            <GoogleSelectMenu
              testID="analyze-all-holdings-trigger"
              accessibilityLabel="选择分析策略批量分析全部持仓"
              items={frameworkMenuOptions()}
              onSelect={(skillId) => void handleAnalyzeAllHoldings(skillId)}
              align="end"
              minMenuWidth={280}
              disabled={analyzingAll()}
              chevronColor={GA.pillActiveText}
              style={{
                height: 32,
                paddingHorizontal: 12,
                borderRadius: GA.radiusPill,
                backgroundColor: GA.pillActiveBg,
                borderWidth: 1,
                borderColor: GA.pillActiveBg,
                gap: 4,
              }}
            >
              <Text style={{ color: GA.pillActiveText, fontSize: 12, fontWeight: "500" }}>
                {analyzingAll() ? "批量提交中..." : "一键分析全部"}
              </Text>
            </GoogleSelectMenu>
          </If>
        </View>

        <If
          when={flatPositions().length > 0}
          else={
            <View
              style={{
                paddingVertical: 16,
                flexDirection: isWide() ? "row" : "column",
                alignItems: isWide() ? "center" : "flex-start",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <Text style={{ color: GA.textSecondary, fontSize: 13 }}>
                暂无持仓。可点击右上角「+ 添加 / 更新持仓」或直接按 Ctrl·⌘+V 粘贴持仓截图自动导入。
              </Text>
              <GoogleButton
                label="+ 添加 / 导入持仓"
                variant="tonal"
                compact
                onPress={openAddHoldingsModal}
              />
            </View>
          }
        >
          <View>
            {/* Clean 7-Column Aligned Header on Wide Desktop */}
            <If when={isWide()}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingHorizontal: 10,
                  paddingBottom: 8,
                  borderBottomWidth: 1,
                  borderColor: GA.divider,
                }}
              >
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
                  市值
                </Text>
                <Text
                  style={{
                    width: 104,
                    textAlign: "right",
                    color: GA.textMuted,
                    fontSize: 11.5,
                    fontWeight: "500",
                  }}
                >
                  盈亏比
                </Text>
                <Text
                  style={{
                    width: 112,
                    textAlign: "right",
                    color: GA.textMuted,
                    fontSize: 11.5,
                    fontWeight: "500",
                  }}
                >
                  成本 / 现价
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
                  止盈 / 止损
                </Text>
                <View style={{ width: 146, paddingLeft: 18 }}>
                  <Text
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
                  style={{
                    width: 78,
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

            <Each of={flatPositions()} key={(p) => `${p.market}-${p.symbol}`}>
              {(pos, idx) => {
                const latestReport = () => findLatestReportForSymbol(pos().symbol);
                const latestDetail = () => {
                  const rep = latestReport();
                  return rep ? portfolioReportDetailCache()[rep.id] : undefined;
                };
                const takeProfitPrice = () =>
                  parseSniperPoint(latestDetail()?.strategy?.take_profit).alertPrice;
                const stopLossPrice = () =>
                  parseSniperPoint(latestDetail()?.strategy?.stop_loss).alertPrice;
                const consensusGroup = () =>
                  getLatestDayConsensusForStock(historyItems(), pos().symbol);
                const reportTone = () =>
                  classifyHoldingReportStyle(
                    latestReport()?.operation_advice,
                    latestReport()?.sentiment_score,
                  );
                const isCrossCurrency = () =>
                  pos().price_available &&
                  Boolean(pos().currency) &&
                  Boolean(pos().valuation_currency) &&
                  pos().currency.toUpperCase() !== pos().valuation_currency.toUpperCase();
                const nativeMarketValue = () => pos().last_price * pos().quantity;
                const nativeUnrealizedPnl = () =>
                  (pos().last_price - pos().avg_cost) * pos().quantity;
                const impliedFxRate = () => {
                  const nativeMv = nativeMarketValue();
                  return nativeMv > 0 ? pos().market_value_base / nativeMv : null;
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
                const displayName = () => pos().stock_name || pos().symbol;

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
                      testID={`holding-context-menu-${pos().symbol}`}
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
                          testID={`holding-row-${pos().symbol}`}
                          onPress={
                            latestReport() !== null
                              ? () => openReportById(latestReport()!.id)
                              : undefined
                          }
                          style={{
                            flexDirection: isWide() ? "row" : "column",
                            alignItems: isWide() ? "center" : "stretch",
                            gap: isWide() ? 12 : 8,
                            paddingVertical: 11,
                            paddingHorizontal: 10,
                            borderRadius: 10,
                            cursor: latestReport() !== null ? "pointer" : "default",
                            backgroundColor: "transparent",
                          }}
                          hoverStyle={{
                            backgroundColor: "rgba(255, 255, 255, 0.035)",
                          }}
                        >
                          {/* Col 1: 标的 (Name on Line 1, Code · Market in muted gray on Line 2) */}
                          <View
                            style={{
                              flex: 1.25,
                              gap: 2,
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
                                  alignItems: "center",
                                  gap: 8,
                                  flexWrap: "wrap",
                                  flex: 1,
                                }}
                              >
                                <Text
                                  style={{
                                    color: GA.textPrimary,
                                    fontSize: 14.5,
                                    fontWeight: "600",
                                  }}
                                >
                                  {displayName()}
                                </Text>
                                <If when={!pos().price_available}>
                                  <StatusPill label="缺价" tone="warning" />
                                </If>
                              </View>

                              {/* Mobile-only Top-Right PnL */}
                              <If when={!isWide()}>
                                <Text
                                  style={{
                                    color: pnlColor(pos().unrealized_pnl_base),
                                    fontSize: 13.5,
                                    fontWeight: "600",
                                    fontVariant: "tabular-nums",
                                  }}
                                >
                                  {pos().price_available
                                    ? `${formatPlainAmount(pos().unrealized_pnl_base, true)} (${formatSignedPct(pos().unrealized_pnl_pct)})`
                                    : "--"}
                                </Text>
                              </If>
                            </View>

                            <Text
                              style={{
                                color: GA.textMuted,
                                fontSize: 11.5,
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {`${pos().symbol} · ${formatMarketLabel(pos().market)}`}
                            </Text>
                          </View>

                          {/* Col 2: 市值 (Bold Market Value + Shares, with Cross-Currency FX HoverCard) */}
                          <View
                            style={{
                              width: isWide() ? 108 : undefined,
                              alignItems: isWide() ? "flex-end" : "flex-start",
                            }}
                          >
                            <If
                              when={isCrossCurrency()}
                              else={
                                <View
                                  style={{
                                    flexDirection: isWide() ? "column" : "row",
                                    alignItems: isWide() ? "flex-end" : "baseline",
                                    gap: isWide() ? 2 : 6,
                                  }}
                                >
                                  <Text
                                    style={{
                                      color: GA.textPrimary,
                                      fontSize: 13.5,
                                      fontWeight: "700",
                                      fontVariant: "tabular-nums",
                                    }}
                                  >
                                    {pos().price_available
                                      ? formatPlainAmount(pos().market_value_base)
                                      : "--"}
                                  </Text>
                                  <Text
                                    style={{
                                      color: GA.textMuted,
                                      fontSize: 11.5,
                                      fontVariant: "tabular-nums",
                                    }}
                                  >
                                    {`${isWide() ? "" : "· "}${formatNumber(pos().quantity, 0)} 股`}
                                  </Text>
                                </View>
                              }
                            >
                              <HoverCard
                                placement="top"
                                align="end"
                                offset={6}
                                openDelay={120}
                                popupStyle={{
                                  backgroundColor: GA.surfaceElevated,
                                  borderRadius: 12,
                                  borderWidth: 1,
                                  borderColor: GA.borderStrong,
                                  padding: 10,
                                  minWidth: 224,
                                  boxShadow: [{ x: 0, y: 10, blur: 24, color: "#00000088" }],
                                }}
                                trigger={
                                  <View
                                    testID={`holding-fx-hover-${pos().symbol}`}
                                    style={{
                                      flexDirection: isWide() ? "column" : "row",
                                      alignItems: isWide() ? "flex-end" : "baseline",
                                      gap: isWide() ? 2 : 6,
                                      cursor: "default",
                                    }}
                                  >
                                    <Text
                                      style={{
                                        color: GA.textPrimary,
                                        fontSize: 13.5,
                                        fontWeight: "700",
                                        fontVariant: "tabular-nums",
                                      }}
                                    >
                                      {formatPlainAmount(pos().market_value_base)}
                                    </Text>
                                    <Text
                                      style={{
                                        color: GA.textMuted,
                                        fontSize: 11.5,
                                        fontVariant: "tabular-nums",
                                      }}
                                    >
                                      {`${isWide() ? "" : "· "}${formatNumber(pos().quantity, 0)} 股`}
                                    </Text>
                                  </View>
                                }
                              >
                                <View style={{ gap: 6 }}>
                                  <Text style={{ color: GA.textPrimary, fontSize: 12, fontWeight: "600" }}>
                                    {`原币种明细（${pos().currency}）`}
                                  </Text>
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      justifyContent: "space-between",
                                      alignItems: "center",
                                      gap: 12,
                                    }}
                                  >
                                    <Text style={{ color: GA.textSecondary, fontSize: 11 }}>原币市值</Text>
                                    <Text
                                      style={{
                                        color: GA.textPrimary,
                                        fontSize: 11,
                                        fontWeight: "600",
                                        fontVariant: "tabular-nums",
                                      }}
                                    >
                                      {formatMoney(nativeMarketValue(), pos().currency)}
                                    </Text>
                                  </View>
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      justifyContent: "space-between",
                                      alignItems: "center",
                                      gap: 12,
                                    }}
                                  >
                                    <Text style={{ color: GA.textSecondary, fontSize: 11 }}>原币盈亏</Text>
                                    <Text
                                      style={{
                                        color: pnlColor(nativeUnrealizedPnl()),
                                        fontSize: 11,
                                        fontWeight: "600",
                                        fontVariant: "tabular-nums",
                                      }}
                                    >
                                      {`${pos().currency} ${formatPlainAmount(nativeUnrealizedPnl(), true)}`}
                                    </Text>
                                  </View>
                                  <If when={impliedFxRate() !== null}>
                                    <View
                                      style={{
                                        flexDirection: "row",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        gap: 12,
                                        paddingTop: 4,
                                        borderTopWidth: 1,
                                        borderColor: GA.divider,
                                      }}
                                    >
                                      <Text style={{ color: GA.textMuted, fontSize: 11 }}>参考汇率</Text>
                                      <Text
                                        style={{
                                          color: GA.textSecondary,
                                          fontSize: 11,
                                          fontVariant: "tabular-nums",
                                        }}
                                      >
                                        {`1 ${pos().currency} ≈ ${impliedFxRate()!.toFixed(4)} ${pos().valuation_currency}`}
                                      </Text>
                                    </View>
                                  </If>
                                </View>
                              </HoverCard>
                            </If>
                          </View>

                          {/* Col 3 (Desktop): 盈亏比 (Unrealized PnL Amount + %) */}
                          <If when={isWide()}>
                            <View
                              style={{
                                width: 104,
                                alignItems: "flex-end",
                                gap: 2,
                              }}
                            >
                              <Text
                                style={{
                                  color: pnlColor(pos().unrealized_pnl_base),
                                  fontSize: 13.5,
                                  fontWeight: "600",
                                  fontVariant: "tabular-nums",
                                }}
                              >
                                {pos().price_available
                                  ? formatPlainAmount(pos().unrealized_pnl_base, true)
                                  : "--"}
                              </Text>
                              <Text
                                style={{
                                  color: pnlColor(pos().unrealized_pnl_base),
                                  fontSize: 11.5,
                                  fontWeight: "500",
                                  fontVariant: "tabular-nums",
                                }}
                              >
                                {pos().price_available
                                  ? formatSignedPct(pos().unrealized_pnl_pct)
                                  : "等待行情"}
                              </Text>
                            </View>
                          </If>

                          {/* Col 4: 成本 / 现价 */}
                          <View
                            style={{
                              width: isWide() ? 112 : undefined,
                              flexDirection: isWide() ? "column" : "row",
                              alignItems: isWide() ? "flex-end" : "center",
                              justifyContent: isWide() ? "center" : "space-between",
                              gap: isWide() ? 2 : 8,
                            }}
                          >
                            <Text
                              style={{
                                color: GA.textSecondary,
                                fontSize: isWide() ? 12.5 : 12,
                                fontWeight: "500",
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {isWide()
                                ? `${pos().avg_cost.toFixed(3)} ${pos().currency}`
                                : `成本 ${pos().avg_cost.toFixed(3)} ${pos().currency}`}
                            </Text>
                            <Text
                              style={{
                                color: GA.textPrimary,
                                fontSize: isWide() ? 13.5 : 12.5,
                                fontWeight: "600",
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {pos().price_available
                                ? isWide()
                                  ? `${pos().last_price.toFixed(3)} ${pos().currency}`
                                  : `现价 ${pos().last_price.toFixed(3)} ${pos().currency}`
                                : "--"}
                            </Text>
                          </View>

                          {/* Col 5: 止盈 / 止损 */}
                          <View
                            style={{
                              width: isWide() ? 108 : undefined,
                              flexDirection: isWide() ? "column" : "row",
                              alignItems: isWide() ? "flex-end" : "center",
                              gap: isWide() ? 2 : 10,
                            }}
                          >
                            <Text
                              style={{
                                color: takeProfitPrice() != null ? GA.gain : GA.textMuted,
                                fontSize: 12.5,
                                fontWeight: "600",
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {`止盈 ${takeProfitPrice() != null ? formatNumber(takeProfitPrice()!, 2) : "--"}`}
                            </Text>
                            <Text
                              style={{
                                color: stopLossPrice() != null ? GA.loss : GA.textMuted,
                                fontSize: 11.5,
                                fontWeight: "500",
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {`止损 ${stopLossPrice() != null ? formatNumber(stopLossPrice()!, 2) : "--"}`}
                            </Text>
                          </View>

                          {/* Col 6: 报告结论 (Single or Multi-Framework Consensus) */}
                          <View
                            style={{
                              width: isWide() ? 146 : undefined,
                              paddingLeft: isWide() ? 18 : 0,
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: isWide() ? "flex-start" : "space-between",
                              gap: 7,
                            }}
                          >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                              <If
                                when={latestReport() !== null}
                                else={
                                  <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                                    未分析
                                  </Text>
                                }
                              >
                                <If
                                  when={Boolean(
                                    consensusGroup() && consensusGroup()!.isMultiFramework,
                                  )}
                                  else={
                                    <View
                                      style={{
                                        height: 22,
                                        paddingHorizontal: 8,
                                        borderRadius: 6,
                                        backgroundColor: reportTone().bg,
                                        alignItems: "center",
                                        justifyContent: "center",
                                      }}
                                    >
                                      <Text
                                        style={{
                                          color: reportTone().color,
                                          fontSize: 11.5,
                                          fontWeight: "600",
                                          fontVariant: "tabular-nums",
                                        }}
                                      >
                                        {`${shortAdviceLabel(
                                          latestReport()!.operation_advice,
                                          "观望",
                                          latestReport()!.sentiment_score,
                                        )}${
                                          latestReport()!.sentiment_score != null
                                            ? ` ${latestReport()!.sentiment_score}分`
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
                                        testID={`holding-consensus-${pos().symbol}`}
                                        style={{
                                          height: 22,
                                          paddingHorizontal: 8,
                                          borderRadius: 6,
                                          backgroundColor: canonicalAdviceBadgeStyle(
                                            consensusGroup()!.consensus.tone,
                                          ).bg,
                                          borderWidth: 1,
                                          borderColor: canonicalAdviceBadgeStyle(
                                            consensusGroup()!.consensus.tone,
                                          ).borderColor,
                                          alignItems: "center",
                                          justifyContent: "center",
                                        }}
                                      >
                                        <Text
                                          style={{
                                            color: canonicalAdviceBadgeStyle(
                                              consensusGroup()!.consensus.tone,
                                            ).color,
                                            fontSize: 11,
                                            fontWeight: "600",
                                            fontVariant: "tabular-nums",
                                          }}
                                        >
                                          {consensusGroup()!.consensus.compactBadge}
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
                                        {`${displayName()} · ${consensusGroup()!.consensus.headline}`}
                                      </Text>
                                      <Each
                                        of={consensusGroup()!.consensus.entries}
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
                            <If when={!isWide() && latestReport() !== null}>
                              <Text
                                style={{
                                  color: GA.textMuted,
                                  fontSize: 11,
                                  fontVariant: "tabular-nums",
                                }}
                              >
                                {formatCompactReportTime(latestReport()!.created_at)}
                              </Text>
                            </If>
                          </View>

                          {/* Col 7 (Desktop): 分析时间 */}
                          <If when={isWide()}>
                            <Text
                              style={{
                                width: 78,
                                textAlign: "right",
                                color: GA.textMuted,
                                fontSize: 11.5,
                                fontVariant: "tabular-nums",
                              }}
                            >
                              {latestReport() !== null
                                ? formatCompactReportTime(latestReport()!.created_at)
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
                          {`${displayName()} · ${pos().symbol}`}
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
                            testID={`holding-ctx-analyze-${pos().symbol}`}
                            style={menuItemStyle}
                            hoverStyle={{ backgroundColor: GA.surfaceHover }}
                          >
                            <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                              {analyzingSymbol() === pos().symbol ? "提交分析中..." : "分析"}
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
                              testID={`holding-ctx-skill-${sk().id}-${pos().symbol}`}
                              disabled={analyzingSymbol() === pos().symbol}
                              onSelect={() =>
                                void handleAnalyzeHolding(pos(), sk().id)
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
                          testID={`holding-ctx-skill-all-${pos().symbol}`}
                          disabled={analyzingSymbol() === pos().symbol}
                          onSelect={() =>
                            void handleAnalyzeHolding(pos(), ALL_FRAMEWORKS_OPTION_ID)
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
                        testID={`holding-ctx-edit-${pos().symbol}`}
                        onSelect={() => handleEditPosition(pos())}
                        style={menuItemStyle}
                        hoverStyle={{ backgroundColor: GA.surfaceHover }}
                      >
                        <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                          编辑持仓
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
                        testID={`holding-ctx-delete-${pos().symbol}`}
                        onSelect={() => void handleDeletePosition(pos())}
                        style={menuItemStyle}
                        hoverStyle={{ backgroundColor: "rgba(242, 139, 130, 0.14)" }}
                      >
                        <Text style={{ color: GA.danger, fontSize: 13, fontWeight: "500" }}>
                          删除持仓
                        </Text>
                      </MenuItem>
                    </ContextMenu>
                  </View>
                );
              }}
            </Each>

            {/* Quiet Footer Hint */}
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
                  ? "提示：点击已分析行查看研报 · 右键任意行分析、编辑或删除"
                  : "提示：点击已分析行查看研报 · 长按任意行唤出更多操作菜单"}
              </Text>
            </View>
          </View>
        </If>
      </GoogleCard>

      {/* Unified Add / Screenshot Import / Edit Holding Modal (<Dialog>) */}
      <If when={isEntryModalOpen()}>
        <Dialog
          testID="portfolio-entry-dialog"
          open={isEntryModalOpen()}
          animation="fade"
          accessibilityLabel={
            editingSymbol() ? `编辑持仓 · ${editingSymbol()}` : "添加或更新持仓"
          }
          closeOnEscape={!committing()}
          closeOnBackdropPress={!committing()}
          onCancel={closeEntryModal}
          onOpenChange={(e) => {
            if (!e.open) closeEntryModal();
          }}
          backdropStyle={{
            backgroundColor: "rgba(0, 0, 0, 0.68)",
          }}
          style={{
            width: editingSymbol()
              ? isWide()
                ? Math.min(680, windowSize().width - 48)
                : Math.max(280, windowSize().width - 24)
              : isWide()
                ? Math.min(820, windowSize().width - 48)
                : Math.max(280, windowSize().width - 24),
            maxHeight: Math.max(360, windowSize().height - (isWide() ? 64 : 36)),
            margin: "auto",
            borderRadius: GA.radiusCard,
            backgroundColor: GA.surface,
            borderWidth: 1,
            borderColor: GA.borderStrong,
            overflow: "hidden",
            boxShadow: [{ x: 0, y: 18, blur: 48, color: "#00000099" }],
          }}
        >
          <ModalToastHost notice={globalNotice()} onDismiss={clearNotice} />
          <View
            onFileDragEnter={() => dragOver.set(true)}
            onFileDragLeave={() => dragOver.set(false)}
            onFileDrop={(e) => {
              dragOver.set(false);
              const dropped = (e.files || []).find(
                (f) => f.file !== null && (f.type || "").startsWith("image/"),
              );
              if (dropped?.file) {
                void parseScreenshotFile(dropped.file, dropped.name || "拖拽截图");
              }
            }}
          >
            {/* Modal Header */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                paddingHorizontal: 20,
                paddingTop: 18,
                paddingBottom: 14,
                borderBottomWidth: 1,
                borderColor: GA.divider,
              }}
            >
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ color: GA.textPrimary, fontSize: 17, fontWeight: "500" }}>
                  {editingSymbol() ? `编辑持仓 · ${editingSymbol()}` : "添加或更新持仓"}
                </Text>
                <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                  {editingSymbol()
                    ? "核对或修改成本价与持仓股数，保存后覆盖原记录"
                    : "截图识别与手动输入共用同一份待保存清单，核对后一键保存"}
                </Text>
              </View>
              <CloseIconButton
                testID="close-portfolio-entry-btn"
                disabled={committing()}
                onPress={closeEntryModal}
              />
            </View>

            {/* Scrollable Modal Body */}
            <Scroll
              style={{
                maxHeight: Math.max(220, windowSize().height - 230),
              }}
            >
              <View style={{ padding: 20, gap: 16 }}>
                {/* Tactile Smart Drop / Click / Cmd+V Paste Zone (Hidden in Single-Row Edit Mode) */}
                <If when={!editingSymbol()}>
                  <View
                    style={{
                      borderRadius: 14,
                      borderWidth: 1.5,
                      borderStyle: "dashed",
                      borderColor:
                        dragOver() || screenshotParsing()
                          ? GA.accent
                          : hasParsed()
                            ? "rgba(168, 199, 250, 0.45)"
                            : GA.borderStrong,
                      backgroundColor: dragOver()
                        ? "rgba(168, 199, 250, 0.12)"
                        : screenshotParsing()
                          ? "rgba(168, 199, 250, 0.08)"
                          : GA.canvas,
                      paddingVertical: 12,
                      paddingHorizontal: 14,
                      flexDirection: isWide() ? "row" : "column",
                      alignItems: isWide() ? "center" : "stretch",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <Button
                      testID="import-screenshot-btn"
                      disabled={screenshotParsing()}
                      onPress={() => void handlePickAndParseScreenshot()}
                      style={{
                        flex: 1,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        paddingVertical: 2,
                        borderRadius: 10,
                        cursor: screenshotParsing() ? "default" : "pointer",
                      }}
                      hoverStyle={{ backgroundColor: "rgba(255, 255, 255, 0.03)" }}
                    >
                      <If
                        when={Boolean(screenshotThumbUrl())}
                        else={
                          <View
                            style={{
                              width: 42,
                              height: 42,
                              borderRadius: 12,
                              backgroundColor: "rgba(168, 199, 250, 0.14)",
                              borderWidth: 1,
                              borderColor: "rgba(168, 199, 250, 0.3)",
                              alignItems: "center",
                              justifyContent: "center",
                              flexShrink: 0,
                            }}
                          >
                            <Text style={{ color: GA.accent, fontSize: 13, fontWeight: "700" }}>
                              ⌘V
                            </Text>
                          </View>
                        }
                      >
                        <Image
                          src={screenshotThumbUrl()!}
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: GA.borderStrong,
                            backgroundColor: GA.surfaceElevated,
                          }}
                        />
                      </If>

                      <View style={{ flex: 1, gap: 3 }}>
                        <Text
                          style={{
                            color: screenshotParsing() ? GA.accent : GA.textPrimary,
                            fontSize: 13,
                            fontWeight: "500",
                          }}
                        >
                          {screenshotParsing()
                            ? `正在自动解析「${pickedName() || "持仓截图"}」中的持仓与可用资金...`
                            : hasParsed()
                              ? `已从「${pickedName() || "持仓截图"}」填入 ${stagingRows().length} 只持仓（点击或按 Ctrl·⌘+V 可重新导入）`
                              : "点击上传持仓截图，或直接拖拽 / 按 Ctrl·⌘+V 粘贴"}
                        </Text>
                        <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                          {screenshotParsing()
                            ? "AI 正在提取股票代码、持仓股数、成本价、可用资金并自动过滤 0 股清仓标的..."
                            : hasParsed()
                              ? "识别结果已直接填入下方清单，核对或微调后点击底部唯一「保存持仓」即可"
                              : "粘贴或选图后立即自动 AI 解析填入下方清单，无需额外点击识别按钮"}
                        </Text>
                      </View>
                    </Button>
                  </View>
                </If>

                <If when={screenshotWarnings().length > 0}>
                  <Text style={{ color: GA.warning, fontSize: 12 }}>
                    提醒：{screenshotWarnings().join("；")}
                  </Text>
                </If>

                <If when={ignoredZeroShareLabels().length > 0}>
                  <View
                    style={{
                      paddingVertical: 8,
                      paddingHorizontal: 12,
                      borderRadius: GA.radiusInner,
                      backgroundColor: "rgba(129, 201, 149, 0.08)",
                      borderWidth: 1,
                      borderColor: "rgba(129, 201, 149, 0.25)",
                    }}
                  >
                    <Text style={{ color: GA.loss, fontSize: 12 }}>
                      {`已自动忽略截图中持仓为 0 的已清仓标的：${ignoredZeroShareLabels().join("、")}`}
                    </Text>
                  </View>
                </If>

                <If when={clearableExistingHoldings().length > 0}>
                  <View
                    style={{
                      padding: 12,
                      borderRadius: GA.radiusInner,
                      backgroundColor: syncClearOldHoldings()
                        ? "rgba(168, 199, 250, 0.08)"
                        : GA.canvas,
                      borderWidth: 1,
                      borderColor: syncClearOldHoldings()
                        ? "rgba(168, 199, 250, 0.32)"
                        : GA.border,
                      flexDirection: isWide() ? "row" : "column",
                      alignItems: isWide() ? "center" : "stretch",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                        {`检测到已清仓旧持仓（${clearableExistingHoldings().length} 只）：${clearableExistingHoldings()
                          .map((p) => (p.stock_name ? `${p.stock_name} (${p.symbol})` : p.symbol))
                          .join("、")}`}
                      </Text>
                      <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                        截图中持仓为 0 或已不在当前持仓中，点击下方「保存持仓」时将同步移除（历史归档盈亏不受影响）
                      </Text>
                    </View>
                    <GoogleChip
                      testID="toggle-sync-clear-btn"
                      label={syncClearOldHoldings() ? "✓ 同步移除清仓股" : "保留旧持仓"}
                      active={syncClearOldHoldings()}
                      onPress={() => syncClearOldHoldings.set(!syncClearOldHoldings())}
                    />
                  </View>
                </If>

                {/* Editable Available Cash Row (Shown When Parsed from Screenshot) */}
                <If when={hasParsed()}>
                  <View
                    style={{
                      padding: 12,
                      borderRadius: GA.radiusInner,
                      backgroundColor: GA.canvas,
                      borderWidth: 1,
                      borderColor: GA.border,
                      flexDirection: isWide() ? "row" : "column",
                      alignItems: isWide() ? "center" : "stretch",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <View style={{ gap: 2 }}>
                      <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                        账户可用资金（选填）
                      </Text>
                      <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                        自动识别截图「可用 / 可用资金」，随持仓一并保存并计入总资产与资金分布
                      </Text>
                    </View>
                    <CurrencyAmountInput
                      compact
                      currency={previewCashCurrency()}
                      onCurrencyChange={(cur) => previewCashCurrency.set(cur)}
                      amount={previewCashAmount()}
                      onAmountChange={(val) => previewCashAmount.set(val)}
                      onPasteImage={(img) => void parseScreenshotFile(img, "剪贴板截图")}
                      placeholder="如 49002.33（留空则不改）"
                      style={{ width: isWide() ? 260 : "100%" }}
                    />
                  </View>
                </If>

                {/* Unified Editable Staging List (Shared by Manual Entry & Screenshot Import) */}
                <View style={{ gap: 10 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <If
                      when={Boolean(editingSymbol())}
                      else={
                        <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                          {hasParsed()
                            ? `待保存持仓清单（${stagingRows().length} 只，可直接修改）`
                            : "持仓录入清单"}
                        </Text>
                      }
                    >
                      <StatusPill
                        label={`正在编辑 ${editingSymbol()}（保存将覆盖原持仓）`}
                        tone="accent"
                      />
                    </If>

                    <If when={!editingSymbol()}>
                      <GoogleButton
                        testID="add-staging-row-btn"
                        label="+ 添加一行"
                        variant="ghost"
                        compact
                        onPress={addEmptyStagingRow}
                      />
                    </If>
                  </View>

                  <Each of={stagingRows()} key={(r) => r.id}>
                    {(row, index) => {
                      const mkt = () => detectMarketFromStockCode(row().symbol);
                      const showLabels = () => index() === 0 || !isWide();
                      const canRemoveRow = () =>
                        !editingSymbol() && (stagingRows().length > 1 || hasParsed());
                      return (
                        <View
                          style={{
                            padding: stagingRows().length > 1 || hasParsed() ? 12 : 0,
                            borderRadius: GA.radiusInner,
                            backgroundColor:
                              stagingRows().length > 1 || hasParsed() ? GA.canvas : "transparent",
                            borderWidth: stagingRows().length > 1 || hasParsed() ? 1 : 0,
                            borderColor: GA.border,
                            gap: 8,
                          }}
                        >
                          <If
                            when={
                              Boolean(row().name) ||
                              row().confidence !== null ||
                              canRemoveRow()
                            }
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: 8,
                              }}
                            >
                              <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                                <StatusPill
                                  label={
                                    mkt() ? `识别：${formatMarketLabel(mkt())}` : "自动识别市场"
                                  }
                                  tone={mkt() ? "accent" : "neutral"}
                                />
                                <If when={Boolean(row().name)}>
                                  <Text style={{ color: GA.textPrimary, fontSize: 12, fontWeight: "500" }}>
                                    {row().name}
                                  </Text>
                                </If>
                                <If when={row().confidence !== null}>
                                  <StatusPill label={`置信度 ${row().confidence}`} />
                                </If>
                              </View>
                              <If when={canRemoveRow()}>
                                <GoogleButton
                                  label="移除"
                                  variant="danger"
                                  compact
                                  onPress={() => removeStagingRow(row().id)}
                                />
                              </If>
                            </View>
                          </If>

                          <View
                            style={{
                              flexDirection: isWide() ? "row" : "column",
                              gap: 10,
                              alignItems: "flex-start",
                            }}
                          >
                            <View style={{ flex: 1.35, width: isWide() ? undefined : "100%", gap: 6 }}>
                              <If when={showLabels()}>
                                <View
                                  style={{
                                    flexDirection: "row",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                  }}
                                >
                                  <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                                    股票代码或名称
                                  </Text>
                                  <If
                                    when={
                                      !row().name &&
                                      row().confidence === null &&
                                      !canRemoveRow()
                                    }
                                  >
                                    <StatusPill
                                      label={
                                        mkt()
                                          ? `识别：${formatMarketLabel(mkt())}`
                                          : "自动识别市场"
                                      }
                                      tone={mkt() ? "accent" : "neutral"}
                                    />
                                  </If>
                                </View>
                              </If>
                              <StockSearchInput
                                variant="field"
                                value={row().symbol}
                                onChange={(val) => updateStagingRow(row().id, "symbol", val)}
                                onSelect={(item) => selectStagingRowStock(row().id, item)}
                                onPasteImage={(img) => void parseScreenshotFile(img, "剪贴板截图")}
                                placeholder="如 601166 / 小米 / AAPL"
                              />
                            </View>

                            <View style={{ flex: 1.25, width: isWide() ? undefined : "100%", gap: 6 }}>
                              <If when={showLabels()}>
                                <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                                  成本价（点击左侧切换货币）
                                </Text>
                              </If>
                              <CurrencyAmountInput
                                currency={row().currency}
                                onCurrencyChange={(cur) =>
                                  updateStagingRow(row().id, "currency", cur)
                                }
                                amount={row().avgCost}
                                onAmountChange={(val) => updateStagingRow(row().id, "avgCost", val)}
                                onPasteImage={(img) => void parseScreenshotFile(img, "剪贴板截图")}
                                placeholder="请输入成本价"
                              />
                            </View>

                            <View style={{ flex: 0.9, width: isWide() ? undefined : "100%", gap: 6 }}>
                              <If when={showLabels()}>
                                <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                                  持仓数量
                                </Text>
                              </If>
                              <Input
                                testID={`staging-qty-input-${index()}`}
                                value={row().quantity}
                                onChange={(e) =>
                                  updateStagingRow(row().id, "quantity", e.value)
                                }
                                onPaste={(e) => {
                                  const img = (e.files || []).find((f) =>
                                    (f.type || "").startsWith("image/"),
                                  );
                                  if (img) {
                                    void parseScreenshotFile(img, "剪贴板截图");
                                  }
                                }}
                                placeholder="请输入股数"
                                keyboardType="decimal-pad"
                                style={{
                                  height: 42,
                                  paddingHorizontal: 14,
                                  borderRadius: GA.radiusInput,
                                  backgroundColor: GA.canvas,
                                  borderWidth: 1,
                                  borderColor: GA.border,
                                  color: GA.textPrimary,
                                  placeholderColor: GA.textMuted,
                                  fontSize: 14,
                                }}
                              />
                            </View>
                          </View>

                          <If when={Boolean(row().warning)}>
                            <Text style={{ color: GA.warning, fontSize: 11 }}>
                              {row().warning}
                            </Text>
                          </If>
                        </View>
                      );
                    }}
                  </Each>
                </View>
              </View>
            </Scroll>

            {/* Pinned Modal Action Footer — Compact Actions & Strictly ONE Primary Save CTA */}
            <View
              style={{
                flexDirection: isWide() ? "row" : "column",
                justifyContent: "space-between",
                alignItems: isWide() ? "center" : "stretch",
                gap: 12,
                paddingHorizontal: 20,
                paddingVertical: 12,
                borderTopWidth: 1,
                borderColor: GA.divider,
                backgroundColor: GA.surface,
              }}
            >
              <If
                when={Boolean(watchlistBuyPrefillSymbol())}
                else={
                  <Text style={{ color: GA.textMuted, fontSize: 11, flex: 1 }}>
                    {editingSymbol()
                      ? `正在编辑 ${editingSymbol()}，保存后将直接更新原持仓记录。`
                      : hasParsed()
                        ? "识别结果与手动增删已合并在同一清单，确认无误后点击右侧「保存持仓」即可。"
                        : "相同代码保存自动覆盖；随时按 Ctrl/⌘+V 可粘贴截图自动填入。"}
                  </Text>
                }
              >
                <Button
                  testID="portfolio-graduate-watchlist-toggle"
                  onPress={() => graduateFromWatchlist.update((v) => !v)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    flex: 1,
                    cursor: "pointer",
                  }}
                >
                  <View
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: 4,
                      backgroundColor: graduateFromWatchlist()
                        ? GA.accent
                        : "transparent",
                      borderWidth: 1,
                      borderColor: graduateFromWatchlist()
                        ? GA.accent
                        : GA.borderStrong,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <If when={graduateFromWatchlist()}>
                      <Text style={{ color: GA.accentOn, fontSize: 10, fontWeight: "700" }}>
                        ✓
                      </Text>
                    </If>
                  </View>
                  <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                    买入保存后从「自选」观察池移出
                  </Text>
                </Button>
              </If>

              <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 8 }}>
                <GoogleButton
                  label="取消"
                  variant="ghost"
                  compact
                  disabled={committing()}
                  onPress={closeEntryModal}
                />
                <If when={!editingSymbol() && (hasParsed() || stagingRows().length > 1)}>
                  <GoogleButton
                    testID="reset-staging-btn"
                    label="清空重置"
                    variant="outlined"
                    compact
                    disabled={committing()}
                    onPress={resetStagingForm}
                  />
                </If>
                <GoogleButton
                  testID="commit-holdings-btn"
                  label={
                    committing()
                      ? "保存中..."
                      : editingSymbol()
                        ? "保存修改"
                        : "保存持仓"
                  }
                  variant="filled"
                  compact
                  disabled={committing() || screenshotParsing()}
                  onPress={() => void handleCommitStaging()}
                />
              </View>
            </View>
          </View>
        </Dialog>
      </If>
    </View>
  );
}
