import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Edit3,
  Layers3,
  PenLine,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { Pie, PieChart, ResponsiveContainer, Tooltip, Legend, Cell } from 'recharts';
import { decisionSignalsApi } from '../api/decisionSignals';
import { portfolioApi } from '../api/portfolio';
import type { ParsedApiError } from '../api/error';
import { getParsedApiError } from '../api/error';
import { ApiErrorAlert, Card, Badge, ConfirmDialog, EmptyState, InlineAlert, StatusDot } from '../components/common';
import { PortfolioSignalSummary } from '../components/decision-signals/DecisionSignalDisplay';
import { useUiLanguage } from '../contexts/UiLanguageContext';
import { formatUiText } from '../i18n/uiText';
import { PORTFOLIO_TEXT } from '../locales/featureText';
import type { FxRefreshFeedback } from '../utils/portfolioFormat';
import {
  PORTFOLIO_CURRENCIES,
  buildFxRefreshFeedback,
  detectMarketFromStockCode,
  formatMarketLabel,
  formatMoney,
  formatPct,
  formatPositionMoney,
  formatPositionPrice,
  formatSignedPct,
  getDefaultCurrencyForMarket,
  getFxRefreshFeedbackVariant,
  getPositionPriceLabel,
  hasPositionPrice,
} from '../utils/portfolioFormat';
import type {
  DecisionSignalItem,
  DecisionSignalMarket,
} from '../types/decisionSignals';
import type {
  PortfolioConfidence,
  PortfolioPositionItem,
  PortfolioPositionUpsertRequest,
  PortfolioRiskResponse,
  PortfolioSnapshotResponse,
} from '../types/portfolio';
import { areStockCodesEquivalent, normalizeStockCode } from '../utils/stockCode';
import { parseDecisionSignalDate } from '../utils/decisionSignalTime';
import { buildDecisionActionLabelMap, getDecisionActionLabel } from '../utils/decisionAction';

const PIE_COLORS = ['#00d4ff', '#00ff88', '#ffaa00', '#ff7a45', '#7f8cff', '#ff4466'];
const UNCLASSIFIED_SECTOR = 'UNCLASSIFIED';
const PORTFOLIO_SIGNAL_LOOKUP_CONCURRENCY = 6;
const ACCEPTED_SCREENSHOT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;

/** 收益/收益率沿用 A 股习惯：红涨绿跌，0 保持中性。 */
function getPnlToneClass(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) {
    return '';
  }
  return value > 0 ? 'text-price-up' : 'text-price-down';
}

type EntryMode = 'screenshot' | 'manual';

type FlatPosition = PortfolioPositionItem & {
  accountId: number;
  accountName: string;
};

type PortfolioSignalLookup = {
  stockCode: string;
  market?: DecisionSignalMarket;
};

type PortfolioSignalLookupResult = {
  items: DecisionSignalItem[];
  error: string | null;
};

type PortfolioPageLanguage = 'zh' | 'en';

type EditableHoldingRow = {
  rowId: string;
  symbol: string;
  name: string;
  quantity: string;
  avgCost: string;
  currency: string;
  currencyTouched: boolean;
  confidence: PortfolioConfidence;
  warning: string | null;
};

const PORTFOLIO_LIMITATION_LABELS: Record<string, Record<PortfolioPageLanguage, string>> = {
  realtime_quote_best_effort: {
    zh: '实时行情为尽力获取',
    en: 'Realtime quotes are best-effort',
  },
  fx_and_cost_basis_partial: {
    zh: '汇率与成本基础为部分口径',
    en: 'FX and cost basis are partial',
  },
  sector_and_risk_metrics_limited: {
    zh: '行业与风险指标覆盖有限',
    en: 'Sector and risk metrics are limited',
  },
};

const PORTFOLIO_INPUT_CLASS =
  'input-surface input-focus-glow h-10 w-full rounded-xl border bg-transparent px-3 text-sm transition-all focus:outline-none disabled:cursor-not-allowed disabled:opacity-60';
const PORTFOLIO_SELECT_CLASS = `${PORTFOLIO_INPUT_CLASS} appearance-none pr-8`;

const PORTFOLIO_RISK_DASHBOARD_TEXT = {
  zh: {
    title: '风险与暴露看板',
    riskFlags: '风险旗标',
    marketExposure: '市场暴露',
    currencyExposure: '币种暴露',
    noExposure: '暂无暴露数据',
    exposureUnavailable: '暴露不可用',
    concentration: '个股集中',
    sector: '行业集中',
    drawdown: '回撤',
    stopLoss: '止损',
    aiSignal: 'AI 信号',
    priceQuality: '价格质量',
    active: '需处理',
    stable: '正常',
    unavailable: '不可用',
    maxDrawdown: '最大回撤',
    topPosition: 'Top1',
    topSector: 'Top1',
    triggered: '触发',
    near: '接近',
    missingPrice: '缺价',
    stalePrice: '过期价',
    positions: '持仓',
    snapshotUnavailable: '持仓快照不可用',
    snapshotUnavailableDescription: '无法确认持仓数量或估值，请刷新重试。',
  },
  en: {
    title: 'Risk and exposure dashboard',
    riskFlags: 'Risk flags',
    marketExposure: 'Market exposure',
    currencyExposure: 'Currency exposure',
    noExposure: 'No exposure data',
    exposureUnavailable: 'Exposure unavailable',
    concentration: 'Position concentration',
    sector: 'Sector concentration',
    drawdown: 'Drawdown',
    stopLoss: 'Stop loss',
    aiSignal: 'AI signals',
    priceQuality: 'Price quality',
    active: 'Needs action',
    stable: 'Normal',
    unavailable: 'Unavailable',
    maxDrawdown: 'Max drawdown',
    topPosition: 'Top1',
    topSector: 'Top1',
    triggered: 'Triggered',
    near: 'Near',
    missingPrice: 'Missing price',
    stalePrice: 'Stale price',
    positions: 'Positions',
    snapshotUnavailable: 'Portfolio snapshot unavailable',
    snapshotUnavailableDescription: 'Holdings and valuation are unknown. Refresh to try again.',
  },
} as const;

type RiskDashboardText = typeof PORTFOLIO_RISK_DASHBOARD_TEXT[PortfolioPageLanguage];
type PortfolioRiskFlagTone = 'success' | 'warning' | 'danger' | 'neutral';

type PortfolioRiskFlag = {
  key: string;
  label: string;
  value: string;
  detail: string;
  tone: PortfolioRiskFlagTone;
};

type PortfolioRiskAvailability = {
  concentration: boolean;
  sectorConcentration: boolean;
  drawdown: boolean;
  stopLoss: boolean;
  decisionSignalRisk: boolean;
};

type PortfolioExposureRow = {
  key: string;
  label: string;
  value: number;
  weightPct: number;
  count: number;
};

let previewRowSeq = 0;
function nextPreviewRowId(): string {
  previewRowSeq += 1;
  return `preview-${previewRowSeq}`;
}

function getSignalTime(item: DecisionSignalItem): number {
  return parseDecisionSignalDate(item.createdAt)?.getTime()
    ?? parseDecisionSignalDate(item.updatedAt)?.getTime()
    ?? 0;
}

function isNewerSignal(left: DecisionSignalItem | undefined, right: DecisionSignalItem): boolean {
  if (!left) return true;
  return getSignalTime(right) > getSignalTime(left);
}

function formatPortfolioLimitation(limitation: string, language: PortfolioPageLanguage): string {
  return PORTFOLIO_LIMITATION_LABELS[limitation]?.[language] ?? limitation;
}

function sumPositionMarketValue(positions: PortfolioPositionItem[]): number {
  return positions.reduce((sum, position) => sum + Number(position.marketValueBase || 0), 0);
}

function hasRiskBlockField(value: unknown, field: string): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && field in value;
}

function hasBooleanField(value: unknown, field: string): value is Record<string, boolean> {
  if (!hasRiskBlockField(value, field)) return false;
  return typeof value[field] === 'boolean';
}

function hasNumberField(value: unknown, field: string): value is Record<string, number> {
  if (!hasRiskBlockField(value, field)) return false;
  return typeof value[field] === 'number' && Number.isFinite(value[field]);
}

function hasFreshFxEvidence(snapshot: PortfolioSnapshotResponse | null): boolean {
  return snapshot !== null
    && snapshot.fxStale === false
    && Array.isArray(snapshot.accounts)
    && snapshot.accounts.every((account) => account.fxStale === false);
}

function hasUsablePositionQuote(position: PortfolioPositionItem): boolean {
  return position.priceAvailable === true
    && hasPositionPrice(position)
    && Number.isFinite(position.lastPrice)
    && position.lastPrice > 0;
}

function hasCompletePositionPriceCoverage(snapshot: PortfolioSnapshotResponse | null): boolean {
  return snapshot !== null
    && Array.isArray(snapshot.accounts)
    && snapshot.accounts.every((account) => (
      Array.isArray(account.positions)
        && account.positions.every(hasUsablePositionQuote)
    ));
}

function getValidTopPositionRows(risk: PortfolioRiskResponse | null) {
  const concentration = risk?.concentration;
  const rows = concentration?.topPositions;
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const valid = rows.every((item, index) => (
    typeof item?.symbol === 'string'
      && item.symbol.trim().length > 0
      && typeof item.weightPct === 'number'
      && Number.isFinite(item.weightPct)
      && item.weightPct >= 0
      && item.weightPct <= 100
      && (index === 0 || item.weightPct <= rows[index - 1].weightPct)
  ));
  return valid && rows[0].weightPct > 0 && rows[0].weightPct === concentration?.topWeightPct ? rows : [];
}

function getClassifiedSectorRows(risk: PortfolioRiskResponse | null) {
  const rows = risk?.sectorConcentration?.topSectors;
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const valid = rows.every((item, index) => (
    typeof item?.sector === 'string'
      && item.sector.trim().length > 0
      && item.sector.trim().toUpperCase() !== UNCLASSIFIED_SECTOR
      && typeof item.weightPct === 'number'
      && Number.isFinite(item.weightPct)
      && item.weightPct >= 0
      && item.weightPct <= 100
      && (index === 0 || item.weightPct <= rows[index - 1].weightPct)
  ));
  return valid && rows[0].weightPct > 0 && rows[0].weightPct === risk?.sectorConcentration?.topWeightPct ? rows : [];
}

function hasCompleteSectorCoverage(risk: PortfolioRiskResponse | null) {
  const sectorConcentration = risk?.sectorConcentration;
  if (!sectorConcentration) return false;
  if (!Array.isArray(sectorConcentration.topSectors)) return false;
  if (!Array.isArray(sectorConcentration.errors)) return false;
  const coverage = sectorConcentration.coverage || {};
  if (
    !hasNumberField(coverage, 'classifiedCount')
    || !hasNumberField(coverage, 'unclassifiedCount')
    || !hasNumberField(coverage, 'failedCount')
  ) return false;
  const hasUnclassifiedRows = (sectorConcentration.topSectors || []).some((item) => (
    typeof item?.sector === 'string'
      && item.sector.trim().toUpperCase() === UNCLASSIFIED_SECTOR
      && Number.isFinite(Number(item.weightPct))
      && Number(item.weightPct) > 0
  ));
  const hasInvalidRows = (sectorConcentration.topSectors || []).some((item) => (
    typeof item?.sector !== 'string'
      || item.sector.trim().length === 0
      || typeof item.weightPct !== 'number'
      || !Number.isFinite(item.weightPct)
      || item.weightPct < 0
  ));
  return !hasUnclassifiedRows
    && !hasInvalidRows
    && coverage.classifiedCount > 0
    && coverage.unclassifiedCount === 0
    && coverage.failedCount === 0
    && sectorConcentration.errors.length === 0;
}

function getPortfolioRiskAvailability(
  risk: PortfolioRiskResponse | null,
  snapshot: PortfolioSnapshotResponse | null,
): PortfolioRiskAvailability {
  const concentration = risk?.concentration;
  const sectorConcentration = risk?.sectorConcentration;
  const drawdown = risk?.drawdown;
  const stopLoss = risk?.stopLoss;
  const decisionSignalRisk = risk?.decisionSignalRisk;

  const fxQualityAvailable = hasFreshFxEvidence(snapshot);
  const priceCoverageAvailable = hasCompletePositionPriceCoverage(snapshot);

  return {
    concentration: fxQualityAvailable
      && priceCoverageAvailable
      && hasNumberField(concentration, 'topWeightPct')
      && hasBooleanField(concentration, 'alert')
      && getValidTopPositionRows(risk).length > 0,
    sectorConcentration: fxQualityAvailable
      && priceCoverageAvailable
      && hasNumberField(sectorConcentration, 'topWeightPct')
      && hasBooleanField(sectorConcentration, 'alert')
      && hasCompleteSectorCoverage(risk)
      && getClassifiedSectorRows(risk).length > 0,
    drawdown: hasNumberField(drawdown, 'currentDrawdownPct')
      && hasNumberField(drawdown, 'maxDrawdownPct')
      && hasNumberField(drawdown, 'seriesPoints')
      && drawdown.seriesPoints > 1
      && hasBooleanField(drawdown, 'fxStale')
      && drawdown.fxStale === false
      && hasBooleanField(drawdown, 'alert'),
    stopLoss: priceCoverageAvailable
      && hasNumberField(stopLoss, 'triggeredCount')
      && hasNumberField(stopLoss, 'nearCount')
      && hasBooleanField(stopLoss, 'nearAlert'),
    decisionSignalRisk: hasBooleanField(decisionSignalRisk, 'available')
      && decisionSignalRisk.available === true
      && hasNumberField(decisionSignalRisk, 'total'),
  };
}

function buildExposureRows(
  snapshot: PortfolioSnapshotResponse | null,
  groupBy: 'market' | 'currency',
): PortfolioExposureRow[] {
  if (!snapshot) return [];
  if (!hasFreshFxEvidence(snapshot)) return [];
  if (!hasCompletePositionPriceCoverage(snapshot)) return [];
  const accounts = snapshot.accounts || [];
  const totalMarketValue = Number(snapshot.totalMarketValue || 0);
  if (!Number.isFinite(totalMarketValue) || totalMarketValue <= 0) return [];
  const snapshotCurrency = String(snapshot.currency || 'CNY').toUpperCase();
  const rawPortfolioValue = accounts.reduce(
    (sum, account) => sum + sumPositionMarketValue(account.positions || []),
    0,
  );
  const valuationCurrencies = new Set<string>();
  for (const account of accounts) {
    for (const position of account.positions || []) {
      const rawValue = position.marketValueBase;
      if (typeof rawValue !== 'number' || !Number.isFinite(rawValue) || rawValue < 0) return [];
      if (rawValue === 0) continue;
      const valuationCurrency = String(position.valuationCurrency || account.baseCurrency || snapshotCurrency).toUpperCase();
      valuationCurrencies.add(valuationCurrency);
    }
  }
  const mixedValuationCurrencies = valuationCurrencies.size > 1;
  const [valuationCurrency = snapshotCurrency] = Array.from(valuationCurrencies);
  const scale = valuationCurrency === snapshotCurrency
    ? 1
    : rawPortfolioValue > 0
      ? totalMarketValue / rawPortfolioValue
      : 0;
  if (!Number.isFinite(scale)) return [];

  const groups = new Map<string, { value: number; count: number }>();
  for (const account of accounts) {
    let accountScale = scale;
    if (mixedValuationCurrencies) {
      const baseCurrency = String(account.baseCurrency).toUpperCase();
      const rawValue = sumPositionMarketValue(account.positions || []);
      if (rawValue === 0 && account.positions.length === 0) continue;
      if (account.positions.some((position) => (
        String(position.valuationCurrency || baseCurrency).toUpperCase() !== baseCurrency
      ))) return [];
      const convertedValue = baseCurrency === snapshotCurrency
        ? rawValue
        : account.totalMarketValueAggregate;
      if (typeof convertedValue !== 'number' || !Number.isFinite(convertedValue)
        || convertedValue < 0) return [];
      if (rawValue === 0 && convertedValue !== 0) return [];
      accountScale = rawValue > 0 ? convertedValue / rawValue : 0;
    }
    for (const position of account.positions || []) {
      const key = String(groupBy === 'market' ? position.market : position.currency || position.valuationCurrency || 'unknown').toUpperCase();
      const current = groups.get(key) ?? { value: 0, count: 0 };
      current.value += Number(position.marketValueBase || 0) * accountScale;
      current.count += 1;
      groups.set(key, current);
    }
  }
  return Array.from(groups.entries())
    .map(([key, item]) => ({
      key,
      label: key,
      value: item.value,
      weightPct: totalMarketValue > 0 ? (item.value / totalMarketValue) * 100 : 0,
      count: item.count,
    }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);
}

function buildPortfolioRiskFlags(
  risk: PortfolioRiskResponse | null,
  positions: FlatPosition[],
  snapshot: PortfolioSnapshotResponse | null,
  text: RiskDashboardText,
): PortfolioRiskFlag[] {
  const missingPriceCount = positions.filter((position) => !hasUsablePositionQuote(position)).length;
  const stalePriceCount = positions.filter((position) => hasUsablePositionQuote(position) && position.priceStale).length;
  const priceIssueCount = missingPriceCount + stalePriceCount;
  const concentration = risk?.concentration;
  const topPosition = getValidTopPositionRows(risk)[0];
  const sectorConcentration = risk?.sectorConcentration;
  const topClassifiedSector = getClassifiedSectorRows(risk)[0];
  const drawdown = risk?.drawdown;
  const stopLoss = risk?.stopLoss;
  const decisionSignalRisk = risk?.decisionSignalRisk;
  const availability = getPortfolioRiskAvailability(risk, snapshot);
  const snapshotAvailable = snapshot !== null;
  const defensiveSignalCount = availability.decisionSignalRisk ? (decisionSignalRisk?.total ?? 0) : 0;

  return [
    {
      key: 'concentration',
      label: text.concentration,
      value: availability.concentration ? formatPct(concentration?.topWeightPct) : '--',
      detail: availability.concentration ? `${text.topPosition}: ${topPosition?.symbol}` : text.unavailable,
      tone: availability.concentration ? (concentration?.alert ? 'danger' : 'success') : 'neutral',
    },
    {
      key: 'sector',
      label: text.sector,
      value: availability.sectorConcentration ? formatPct(topClassifiedSector?.weightPct) : '--',
      detail: availability.sectorConcentration ? `${text.topSector}: ${topClassifiedSector?.sector ?? '--'}` : text.unavailable,
      tone: availability.sectorConcentration ? (sectorConcentration?.alert ? 'danger' : 'success') : 'neutral',
    },
    {
      key: 'drawdown',
      label: text.drawdown,
      value: availability.drawdown ? formatPct(drawdown?.currentDrawdownPct) : '--',
      detail: availability.drawdown ? `${text.maxDrawdown}: ${formatPct(drawdown?.maxDrawdownPct)}` : text.unavailable,
      tone: availability.drawdown ? (drawdown?.alert ? 'danger' : 'success') : 'neutral',
    },
    {
      key: 'stop-loss',
      label: text.stopLoss,
      value: availability.stopLoss ? String(stopLoss?.triggeredCount ?? 0) : '--',
      detail: availability.stopLoss ? `${text.triggered}: ${stopLoss?.triggeredCount ?? 0} · ${text.near}: ${stopLoss?.nearCount ?? 0}` : text.unavailable,
      tone: availability.stopLoss ? (stopLoss?.nearAlert ? 'danger' : 'success') : 'neutral',
    },
    {
      key: 'ai-signal',
      label: text.aiSignal,
      value: availability.decisionSignalRisk ? String(defensiveSignalCount) : '--',
      detail: availability.decisionSignalRisk ? `${text.active}: ${defensiveSignalCount}` : text.unavailable,
      tone: availability.decisionSignalRisk ? (defensiveSignalCount > 0 ? 'warning' : 'success') : 'neutral',
    },
    {
      key: 'price-quality',
      label: text.priceQuality,
      value: snapshotAvailable ? String(priceIssueCount) : '--',
      detail: snapshotAvailable
        ? `${text.missingPrice}: ${missingPriceCount} · ${text.stalePrice}: ${stalePriceCount}`
        : text.unavailable,
      tone: snapshotAvailable
        ? missingPriceCount > 0 ? 'danger' : stalePriceCount > 0 ? 'warning' : 'success'
        : 'neutral',
    },
  ];
}

function riskFlagBadgeVariant(tone: PortfolioRiskFlagTone): 'success' | 'warning' | 'danger' | 'default' {
  if (tone === 'success') return 'success';
  if (tone === 'warning') return 'warning';
  if (tone === 'danger') return 'danger';
  return 'default';
}

function confidenceBadgeVariant(confidence: PortfolioConfidence): 'success' | 'warning' | 'default' {
  if (confidence === 'high') return 'success';
  if (confidence === 'low') return 'warning';
  return 'default';
}

const PortfolioRiskFlagCard: React.FC<{
  flag: PortfolioRiskFlag;
  text: RiskDashboardText;
}> = ({ flag, text }) => (
  <div className="rounded-xl border border-border/70 bg-surface/55 px-3 py-2.5">
    <div className="flex min-w-0 items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <StatusDot tone={flag.tone} className="h-2 w-2" />
        <span className="truncate text-sm font-semibold text-foreground">{flag.label}</span>
      </div>
      <Badge variant={riskFlagBadgeVariant(flag.tone)}>
        {flag.tone === 'success' ? text.stable : flag.tone === 'neutral' ? text.unavailable : text.active}
      </Badge>
    </div>
    <div className="mt-2 text-lg font-semibold text-foreground">{flag.value}</div>
    <div className="mt-1 truncate text-xs text-secondary">{flag.detail}</div>
  </div>
);

const PortfolioExposureList: React.FC<{
  title: string;
  rows: PortfolioExposureRow[];
  currency: string;
  emptyLabel: string;
  positionLabel: string;
}> = ({ title, rows, currency, emptyLabel, positionLabel }) => (
  <div className="rounded-xl border border-border/70 bg-surface/45 p-3">
    <h3 className="text-sm font-semibold text-foreground">{title}</h3>
    {rows.length === 0 ? (
      <div className="mt-3 rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-secondary">
        {emptyLabel}
      </div>
    ) : (
      <div className="mt-3 space-y-3">
        {rows.map((row) => (
          <div key={row.key}>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-mono font-semibold text-foreground">{row.label}</span>
              <span className="text-secondary">{formatPct(row.weightPct)}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-border/60">
              <div
                className="h-full rounded-full bg-cyan"
                style={{ width: `${Math.min(100, Math.max(0, row.weightPct))}%` }}
              />
            </div>
            <div className="mt-1 flex justify-between gap-2 text-[11px] text-muted-text">
              <span>{formatMoney(row.value, currency)}</span>
              <span>{positionLabel} {row.count}</span>
            </div>
          </div>
        ))}
      </div>
    )}
  </div>
);

const DECISION_SIGNAL_MARKETS = new Set<DecisionSignalMarket>(['cn', 'hk', 'us', 'jp', 'kr', 'tw']);

function toDecisionSignalMarket(value: string | null | undefined): DecisionSignalMarket | undefined {
  const normalized = String(value || '').toLowerCase();
  return DECISION_SIGNAL_MARKETS.has(normalized as DecisionSignalMarket)
    ? normalized as DecisionSignalMarket
    : undefined;
}

function toPositionSignalLookupKey(stockCode: string, market?: DecisionSignalMarket): string {
  return `${market || ''}:${normalizeStockCode(stockCode).toUpperCase()}`;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);

  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex]);
    }
  }));

  return results;
}

async function loadPortfolioSignalLookup(lookup: PortfolioSignalLookup): Promise<PortfolioSignalLookupResult> {
  try {
    const response = await decisionSignalsApi.getLatest(lookup.stockCode, {
      market: lookup.market,
      limit: 1,
    });
    return { items: response.items, error: null };
  } catch (err) {
    return { items: [], error: getParsedApiError(err).message };
  }
}

const PortfolioPage: React.FC = () => {
  const { language, t } = useUiLanguage();
  const text = PORTFOLIO_TEXT[language];
  const riskDashboardText = PORTFOLIO_RISK_DASHBOARD_TEXT[language];
  const decisionActionLabels = useMemo(() => buildDecisionActionLabelMap(t), [t]);
  const entrySectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.title = text.documentTitle;
  }, [text.documentTitle]);

  const [snapshot, setSnapshot] = useState<PortfolioSnapshotResponse | null>(null);
  const [risk, setRisk] = useState<PortfolioRiskResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [fxRefreshing, setFxRefreshing] = useState(false);
  const [fxRefreshFeedback, setFxRefreshFeedback] = useState<FxRefreshFeedback | null>(null);
  const [error, setError] = useState<ParsedApiError | null>(null);
  const [riskWarning, setRiskWarning] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionWarning, setActionWarning] = useState<string | null>(null);

  const [portfolioSignals, setPortfolioSignals] = useState<DecisionSignalItem[]>([]);
  const [portfolioSignalsLoading, setPortfolioSignalsLoading] = useState(false);
  const [portfolioSignalsWarning, setPortfolioSignalsWarning] = useState<string | null>(null);
  const [portfolioSignalsRefreshKey, setPortfolioSignalsRefreshKey] = useState(0);
  const portfolioSignalsRequestRef = useRef(0);
  const [positionAnalysisLoadingKey, setPositionAnalysisLoadingKey] = useState<string | null>(null);
  const [positionAnalysisMessage, setPositionAnalysisMessage] = useState<string | null>(null);

  // Entry mode: screenshot import vs manual entry
  const [entryMode, setEntryMode] = useState<EntryMode>('screenshot');

  // Screenshot import state
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState<string | null>(null);
  const [screenshotParsing, setScreenshotParsing] = useState(false);
  const [screenshotCommitting, setScreenshotCommitting] = useState(false);
  const [screenshotWarnings, setScreenshotWarnings] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<EditableHoldingRow[]>([]);
  const [hasParsedScreenshot, setHasParsedScreenshot] = useState(false);

  // Manual entry state (default currency CNY; auto-updates on detected market until manually touched)
  const [manualForm, setManualForm] = useState({
    symbol: '',
    avgCost: '',
    quantity: '',
    currency: 'CNY',
  });
  const [manualCurrencyTouched, setManualCurrencyTouched] = useState(false);
  const [editingSymbol, setEditingSymbol] = useState<string | null>(null);
  const [manualSaving, setManualSaving] = useState(false);

  // Delete holding confirmation state
  const [pendingDeletePosition, setPendingDeletePosition] = useState<FlatPosition | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const manualDetectedMarket = useMemo(
    () => detectMarketFromStockCode(manualForm.symbol),
    [manualForm.symbol],
  );

  // Revoke object URL when screenshot changes or unmounts
  useEffect(() => {
    if (!screenshotFile) {
      setScreenshotPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(screenshotFile);
    setScreenshotPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [screenshotFile]);

  const loadSnapshotAndRisk = useCallback(async () => {
    setIsLoading(true);
    setRiskWarning(null);
    try {
      const snapshotData = await portfolioApi.getSnapshot({
        costMethod: 'fifo',
        includeRealtime: true,
      });
      setSnapshot(snapshotData);
      setError(null);

      try {
        const riskData = await portfolioApi.getRisk({
          costMethod: 'fifo',
          includeRealtime: true,
        });
        setRisk(riskData);
      } catch (riskErr) {
        setRisk(null);
        const parsed = getParsedApiError(riskErr);
        setRiskWarning(parsed.message || '风险数据获取失败，已降级为仅展示快照数据。');
      }
    } catch (err) {
      setSnapshot(null);
      setRisk(null);
      setError(getParsedApiError(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshotAndRisk();
  }, [loadSnapshotAndRisk]);

  const positionRows: FlatPosition[] = useMemo(() => {
    if (!snapshot) return [];
    const rows: FlatPosition[] = [];
    for (const account of snapshot.accounts || []) {
      for (const position of account.positions || []) {
        rows.push({
          ...position,
          accountId: account.accountId,
          accountName: account.accountName,
        });
      }
    }
    rows.sort((a, b) => Number(b.marketValueBase || 0) - Number(a.marketValueBase || 0));
    return rows;
  }, [snapshot]);

  const positionCount = snapshot === null ? '--' : positionRows.length;
  const exposureTotal = snapshot?.totalMarketValue;
  const exposureEmptyLabel = snapshot !== null && positionRows.length === 0 && hasFreshFxEvidence(snapshot)
    ? riskDashboardText.noExposure
    : riskDashboardText.exposureUnavailable;

  const totalReturnPct = useMemo(() => {
    if (!snapshot || positionRows.length === 0 || !hasCompletePositionPriceCoverage(snapshot)) {
      return null;
    }
    const totalMarketValue = Number(snapshot.totalMarketValue || 0);
    const totalUnrealizedPnl = Number(snapshot.unrealizedPnl || 0);
    const totalCostBase = totalMarketValue - totalUnrealizedPnl;
    if (!Number.isFinite(totalCostBase) || totalCostBase <= 0) {
      return null;
    }
    return (totalUnrealizedPnl / totalCostBase) * 100;
  }, [positionRows.length, snapshot]);

  const marketExposureRows = useMemo(
    () => buildExposureRows(snapshot, 'market'),
    [snapshot],
  );
  const currencyExposureRows = useMemo(
    () => buildExposureRows(snapshot, 'currency'),
    [snapshot],
  );
  const portfolioRiskFlags = useMemo(
    () => buildPortfolioRiskFlags(risk, positionRows, snapshot, riskDashboardText),
    [positionRows, risk, riskDashboardText, snapshot],
  );
  const riskAvailability = useMemo(
    () => getPortfolioRiskAvailability(risk, snapshot),
    [risk, snapshot],
  );
  const topClassifiedSector = useMemo(() => getClassifiedSectorRows(risk)[0], [risk]);
  const concentrationTopWeight = riskAvailability.sectorConcentration
    ? topClassifiedSector?.weightPct
    : riskAvailability.concentration
      ? risk?.concentration?.topWeightPct
      : null;

  const positionSignalLookups = useMemo(() => {
    const lookups = new Map<string, PortfolioSignalLookup>();
    for (const row of positionRows) {
      const stockCode = String(row.symbol || '').trim();
      if (!stockCode) continue;
      const market = toDecisionSignalMarket(row.market);
      const key = toPositionSignalLookupKey(stockCode, market);
      if (!lookups.has(key)) {
        lookups.set(key, { stockCode, market });
      }
    }
    return Array.from(lookups.values());
  }, [positionRows]);

  useEffect(() => {
    const requestId = portfolioSignalsRequestRef.current + 1;
    portfolioSignalsRequestRef.current = requestId;

    if (positionSignalLookups.length === 0) {
      setPortfolioSignals([]);
      setPortfolioSignalsWarning(null);
      setPortfolioSignalsLoading(false);
      return;
    }

    const isActiveRequest = () => portfolioSignalsRequestRef.current === requestId;

    const loadPortfolioSignals = async () => {
      setPortfolioSignalsLoading(true);
      setPortfolioSignalsWarning(null);
      const results = await mapWithConcurrency(
        positionSignalLookups,
        PORTFOLIO_SIGNAL_LOOKUP_CONCURRENCY,
        loadPortfolioSignalLookup,
      );
      if (!isActiveRequest()) return;
      const collected = results.flatMap((result) => result.items);
      const failures = results.flatMap((result) => (result.error ? [result.error] : []));
      setPortfolioSignals(collected);
      setPortfolioSignalsWarning(
        failures.length > 0
          ? (
              collected.length > 0
                ? formatUiText(t('decisionSignals.portfolioPartialWarning'), { message: failures[0] })
                : failures[0]
            )
          : null,
      );
      if (isActiveRequest()) {
        setPortfolioSignalsLoading(false);
      }
    };

    void loadPortfolioSignals();

    return () => {
      portfolioSignalsRequestRef.current += 1;
    };
  }, [portfolioSignalsRefreshKey, positionSignalLookups, t]);

  const signalByPositionKey = useMemo(() => {
    const mapped = new Map<string, DecisionSignalItem>();
    for (const row of positionRows) {
      const rowMarket = String(row.market || '').toLowerCase();
      for (const signal of portfolioSignals) {
        const signalMarket = String(signal.market || '').toLowerCase();
        if (rowMarket && signalMarket && rowMarket !== signalMarket) {
          continue;
        }
        if (!areStockCodesEquivalent(row.symbol, signal.stockCode)) {
          continue;
        }
        const key = `${row.accountId}-${row.symbol}-${row.market}`;
        const existing = mapped.get(key);
        if (isNewerSignal(existing, signal)) {
          mapped.set(key, signal);
        }
      }
    }
    return mapped;
  }, [portfolioSignals, positionRows]);

  const sectorPieData = useMemo(() => {
    if (!riskAvailability.sectorConcentration) return [];
    return getClassifiedSectorRows(risk)
      .slice(0, 6)
      .map((item) => ({
        name: item.sector,
        value: Number(item.weightPct || 0),
      }))
      .filter((item) => item.value > 0);
  }, [risk, riskAvailability.sectorConcentration]);

  const positionFallbackPieData = useMemo(() => {
    if (!riskAvailability.concentration) {
      return [];
    }
    return getValidTopPositionRows(risk)
      .slice(0, 6)
      .map((item) => ({
        name: item.symbol,
        value: Number(item.weightPct || 0),
      }))
      .filter((item) => item.value > 0);
  }, [risk, riskAvailability.concentration]);

  const concentrationPieData = sectorPieData.length > 0 ? sectorPieData : positionFallbackPieData;
  const concentrationMode = sectorPieData.length > 0 ? 'sector' : 'position';

  const handleSelectScreenshotFile = (file: File | null) => {
    setActionWarning(null);
    setActionMessage(null);
    if (!file) {
      setScreenshotFile(null);
      return;
    }
    if (!ACCEPTED_SCREENSHOT_TYPES.includes(file.type)) {
      setActionWarning('仅支持 JPG / PNG / WebP / GIF 格式的图片截图。');
      return;
    }
    if (file.size > MAX_SCREENSHOT_BYTES) {
      setActionWarning('图片大小超过 5MB，请压缩或裁剪后重试。');
      return;
    }
    setScreenshotFile(file);
    setHasParsedScreenshot(false);
    setScreenshotWarnings([]);
    setParsedRows([]);
  };

  const handleScreenshotPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const pasted = item.getAsFile();
        if (pasted) {
          e.preventDefault();
          handleSelectScreenshotFile(pasted);
          return;
        }
      }
    }
  };

  const handleParseScreenshot = async () => {
    if (!screenshotFile || screenshotParsing) return;
    setScreenshotParsing(true);
    setError(null);
    setActionWarning(null);
    setActionMessage(null);
    try {
      const result = await portfolioApi.parseScreenshotImport(screenshotFile);
      setScreenshotWarnings(result.warnings || []);
      setParsedRows(
        (result.items || []).map((item) => ({
          rowId: nextPreviewRowId(),
          symbol: item.symbol || '',
          name: item.name || '',
          quantity: item.quantity != null ? String(item.quantity) : '',
          avgCost: item.avgCost != null ? String(item.avgCost) : '',
          currency: (item.currency || 'CNY').toUpperCase(),
          currencyTouched: true,
          confidence: item.confidence || 'medium',
          warning: item.warning || null,
        })),
      );
      setHasParsedScreenshot(true);
    } catch (err) {
      setError(getParsedApiError(err));
    } finally {
      setScreenshotParsing(false);
    }
  };

  const handleUpdatePreviewRow = (
    rowId: string,
    field: 'symbol' | 'avgCost' | 'quantity' | 'currency',
    value: string,
  ) => {
    setParsedRows((prev) => prev.map((row) => {
      if (row.rowId !== rowId) return row;
      if (field === 'symbol') {
        const detected = detectMarketFromStockCode(value);
        return {
          ...row,
          symbol: value,
          currency: row.currencyTouched
            ? row.currency
            : (detected ? getDefaultCurrencyForMarket(detected) : 'CNY'),
        };
      }
      if (field === 'currency') {
        return {
          ...row,
          currency: value.toUpperCase(),
          currencyTouched: true,
        };
      }
      return { ...row, [field]: value };
    }));
  };

  const handleRemovePreviewRow = (rowId: string) => {
    setParsedRows((prev) => prev.filter((row) => row.rowId !== rowId));
  };

  const handleAddPreviewRow = () => {
    setParsedRows((prev) => [
      ...prev,
      {
        rowId: nextPreviewRowId(),
        symbol: '',
        name: '',
        quantity: '',
        avgCost: '',
        currency: 'CNY',
        currencyTouched: false,
        confidence: 'medium',
        warning: null,
      },
    ]);
  };

  const handleClearScreenshot = () => {
    setScreenshotFile(null);
    setParsedRows([]);
    setScreenshotWarnings([]);
    setHasParsedScreenshot(false);
    setActionWarning(null);
  };

  const handleCommitScreenshot = async () => {
    if (parsedRows.length === 0 || screenshotCommitting) return;
    setActionWarning(null);
    setActionMessage(null);

    const payloadItems: PortfolioPositionUpsertRequest[] = [];
    for (let idx = 0; idx < parsedRows.length; idx += 1) {
      const row = parsedRows[idx];
      const symbol = row.symbol.trim();
      const quantity = Number(row.quantity);
      const avgCost = Number(row.avgCost);
      if (!symbol) {
        setActionWarning(`第 ${idx + 1} 行缺少股票代码，请补全或删除该行后再提交。`);
        return;
      }
      if (!Number.isFinite(avgCost) || avgCost <= 0 || !Number.isFinite(quantity) || quantity <= 0) {
        setActionWarning(`第 ${idx + 1} 行（${symbol}）的成本价与数量必须大于 0。`);
        return;
      }
      const market = detectMarketFromStockCode(symbol) ?? undefined;
      payloadItems.push({
        symbol,
        quantity,
        avgCost,
        currency: (row.currency || 'CNY').trim().toUpperCase(),
        market,
      });
    }

    setScreenshotCommitting(true);
    setError(null);
    try {
      const result = await portfolioApi.upsertPositionsBatch({ items: payloadItems });
      setActionMessage(
        result.overwrittenCount > 0
          ? `已保存 ${result.savedCount} 只持仓（其中覆盖更新 ${result.overwrittenCount} 只）。`
          : `已成功导入 ${result.savedCount} 只持仓。`,
      );
      setParsedRows([]);
      setScreenshotWarnings([]);
      setHasParsedScreenshot(false);
      setScreenshotFile(null);
      await loadSnapshotAndRisk();
      setPortfolioSignalsRefreshKey((current) => current + 1);
    } catch (err) {
      setError(getParsedApiError(err));
    } finally {
      setScreenshotCommitting(false);
    }
  };

  const handleManualSymbolChange = (nextSymbol: string) => {
    const detected = detectMarketFromStockCode(nextSymbol);
    setManualForm((prev) => ({
      ...prev,
      symbol: nextSymbol,
      currency: manualCurrencyTouched
        ? prev.currency
        : (detected ? getDefaultCurrencyForMarket(detected) : 'CNY'),
    }));
  };

  const handleManualCurrencyChange = (nextCurrency: string) => {
    setManualCurrencyTouched(true);
    setManualForm((prev) => ({ ...prev, currency: nextCurrency.toUpperCase() }));
  };

  const resetManualForm = () => {
    setManualForm({ symbol: '', avgCost: '', quantity: '', currency: 'CNY' });
    setManualCurrencyTouched(false);
    setEditingSymbol(null);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const symbol = manualForm.symbol.trim();
    const avgCost = Number(manualForm.avgCost);
    const quantity = Number(manualForm.quantity);
    if (!symbol) {
      setActionWarning('请输入股票代码。');
      return;
    }
    if (!Number.isFinite(avgCost) || avgCost <= 0 || !Number.isFinite(quantity) || quantity <= 0) {
      setActionWarning('成本价和持仓数量必须大于 0。');
      return;
    }

    setManualSaving(true);
    setActionWarning(null);
    setActionMessage(null);
    setError(null);
    try {
      const saved = await portfolioApi.upsertPosition({
        symbol,
        avgCost,
        quantity,
        currency: (manualForm.currency || 'CNY').trim().toUpperCase(),
        market: manualDetectedMarket ?? undefined,
      });
      setActionMessage(
        saved.overwritten
          ? `已覆盖更新持仓 ${saved.symbol}（${formatMarketLabel(saved.market, language)} · ${saved.currency}）。`
          : `已保存持仓 ${saved.symbol}（${formatMarketLabel(saved.market, language)} · ${saved.currency}）。`,
      );
      resetManualForm();
      await loadSnapshotAndRisk();
      setPortfolioSignalsRefreshKey((current) => current + 1);
    } catch (err) {
      setError(getParsedApiError(err));
    } finally {
      setManualSaving(false);
    }
  };

  const handleStartEditPosition = (row: FlatPosition) => {
    setEntryMode('manual');
    setEditingSymbol(row.symbol);
    setManualCurrencyTouched(true);
    setManualForm({
      symbol: row.symbol,
      avgCost: String(row.avgCost),
      quantity: String(row.quantity),
      currency: (row.currency || 'CNY').toUpperCase(),
    });
    setActionWarning(null);
    entrySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleConfirmDeletePosition = async () => {
    if (!pendingDeletePosition || deleteLoading) return;
    setDeleteLoading(true);
    setError(null);
    setActionWarning(null);
    setActionMessage(null);
    try {
      await portfolioApi.deletePosition(pendingDeletePosition.symbol);
      const removedSymbol = pendingDeletePosition.symbol;
      setPendingDeletePosition(null);
      if (editingSymbol && areStockCodesEquivalent(editingSymbol, removedSymbol)) {
        resetManualForm();
      }
      setActionMessage(`已删除持仓 ${removedSymbol}。`);
      await loadSnapshotAndRisk();
      setPortfolioSignalsRefreshKey((current) => current + 1);
    } catch (err) {
      setError(getParsedApiError(err));
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleAnalyzePosition = async (row: FlatPosition) => {
    const key = `${row.accountId}-${row.symbol}-${row.market}`;
    setPositionAnalysisLoadingKey(key);
    setPositionAnalysisMessage(null);
    setError(null);
    try {
      const task = await portfolioApi.analyzePosition(row.symbol, {
        accountId: row.accountId,
        analysisPhase: 'auto',
        force: false,
      });
      setPositionAnalysisMessage(`已提交 ${row.symbol} 分析任务：${task.taskId}`);
    } catch (err) {
      setError(getParsedApiError(err));
    } finally {
      setPositionAnalysisLoadingKey(null);
    }
  };

  const handleRefresh = async () => {
    await loadSnapshotAndRisk();
    setPortfolioSignalsRefreshKey((current) => current + 1);
  };

  const handleRefreshFx = async () => {
    if (isLoading || fxRefreshing || positionRows.length === 0) {
      return;
    }
    try {
      setFxRefreshing(true);
      setFxRefreshFeedback(null);
      const result = await portfolioApi.refreshFx();
      await loadSnapshotAndRisk();
      setFxRefreshFeedback(buildFxRefreshFeedback(result));
    } catch (err) {
      setError(getParsedApiError(err));
    } finally {
      setFxRefreshing(false);
    }
  };

  const decisionSignalRiskPreviewItems = (risk?.decisionSignalRisk?.items ?? []).slice(0, 3);
  const formatDecisionSignalRiskAction = (signal: Partial<DecisionSignalItem>): string => (
    getDecisionActionLabel(
      signal.action,
      signal.actionLabel,
      null,
      text.alert,
      decisionActionLabels,
    ) ?? text.alert
  );
  const snapshotQualityMessage = snapshot?.dataQuality === 'partial' && snapshot.limitations?.length
    ? snapshot.limitations
      .map((limitation) => formatPortfolioLimitation(limitation, language))
      .join(language === 'en' ? '; ' : '；')
    : null;

  return (
    <div className="portfolio-page min-h-screen space-y-4 p-4 md:p-6">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-xl md:text-2xl font-semibold text-foreground">{text.title}</h1>
          <p className="text-xs md:text-sm text-secondary">{text.description}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isLoading || fxRefreshing}
            className="btn-secondary inline-flex items-center gap-1.5 text-sm"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            {isLoading ? text.refreshing : text.refreshData}
          </button>
        </div>
      </section>

      {error ? <ApiErrorAlert error={error} onDismiss={() => setError(null)} /> : null}
      {riskWarning ? (
        <InlineAlert
          variant="warning"
          title={text.riskDegraded}
          message={riskWarning}
        />
      ) : null}
      {actionWarning ? (
        <InlineAlert
          variant="warning"
          title={text.operationHint}
          message={actionWarning}
        />
      ) : null}
      {actionMessage ? (
        <InlineAlert
          variant="success"
          title={text.operationHint}
          message={actionMessage}
        />
      ) : null}
      {positionAnalysisMessage ? (
        <InlineAlert
          variant="success"
          title={text.analysisTask}
          message={positionAnalysisMessage}
        />
      ) : null}

      {snapshotQualityMessage ? (
        <InlineAlert
          variant="warning"
          title={text.snapshotPartialTitle}
          message={snapshotQualityMessage}
          className="rounded-xl px-3 py-2 text-xs shadow-none"
        />
      ) : null}

      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        <Card variant="gradient" padding="md">
          <p className="text-xs text-secondary">{text.totalMarketValue}</p>
          <p className="mt-1 text-xl font-semibold text-foreground">
            {formatMoney(snapshot?.totalMarketValue, snapshot?.currency || 'CNY')}
          </p>
        </Card>
        <Card variant="gradient" padding="md">
          <p className="text-xs text-secondary">{text.totalUnrealizedPnl}</p>
          <p className={`mt-1 text-xl font-semibold ${getPnlToneClass(snapshot?.unrealizedPnl) || 'text-foreground'}`}>
            {formatMoney(snapshot?.unrealizedPnl, snapshot?.currency || 'CNY')}
          </p>
        </Card>
        <Card variant="gradient" padding="md">
          <p className="text-xs text-secondary">{text.totalReturnPct}</p>
          <p className={`mt-1 text-xl font-semibold ${getPnlToneClass(totalReturnPct) || 'text-foreground'}`}>
            {formatSignedPct(totalReturnPct)}
          </p>
        </Card>
        <Card variant="gradient" padding="md">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs text-secondary">{text.fxStatus}</p>
            <button
              type="button"
              className="btn-secondary !px-3 !py-1 !text-xs shrink-0"
              onClick={() => void handleRefreshFx()}
              disabled={positionRows.length === 0 || isLoading || fxRefreshing}
            >
              {fxRefreshing ? text.refreshing : text.refreshFx}
            </button>
          </div>
          <div className="mt-2">
            {snapshot?.fxStale === true
              ? <Badge variant="warning">{text.stale}</Badge>
              : snapshot?.fxStale === false
                ? <Badge variant="success">{text.latest}</Badge>
                : <Badge variant="default">{riskDashboardText.unavailable}</Badge>}
          </div>
          {fxRefreshFeedback ? (
            <InlineAlert
              variant={getFxRefreshFeedbackVariant(fxRefreshFeedback.tone)}
              title={text.fxRefreshResult}
              message={fxRefreshFeedback.text}
              className="mt-3 rounded-xl px-3 py-2 text-xs shadow-none"
            />
          ) : null}
        </Card>
      </section>

      <section ref={entrySectionRef}>
        <Card padding="md">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
            <h2 className="text-sm font-semibold text-foreground">{text.entryTitle}</h2>
            <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.02] p-1">
              <button
                type="button"
                onClick={() => {
                  setEntryMode('screenshot');
                  setActionWarning(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  entryMode === 'screenshot'
                    ? 'bg-cyan/20 text-cyan'
                    : 'text-secondary hover:text-foreground'
                }`}
              >
                <Camera className="h-3.5 w-3.5" />
                {text.tabScreenshot}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryMode('manual');
                  setActionWarning(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  entryMode === 'manual'
                    ? 'bg-cyan/20 text-cyan'
                    : 'text-secondary hover:text-foreground'
                }`}
              >
                <PenLine className="h-3.5 w-3.5" />
                {text.tabManual}
              </button>
            </div>
          </div>

          {entryMode === 'screenshot' ? (
            <div className="space-y-4" onPaste={handleScreenshotPaste}>
              <p className="text-xs text-secondary">{text.screenshotHint}</p>
              <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <label className="input-surface input-focus-glow flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed bg-transparent px-4 text-sm text-secondary transition-all hover:text-foreground">
                  <Upload className="h-4 w-4" />
                  <span className="truncate">
                    {screenshotFile ? screenshotFile.name : text.chooseScreenshot}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => handleSelectScreenshotFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleParseScreenshot()}
                  disabled={!screenshotFile || screenshotParsing}
                  className="btn-secondary h-11 px-5 text-sm shrink-0"
                >
                  {screenshotParsing ? text.parsingScreenshot : text.parseScreenshot}
                </button>
                {(screenshotFile || parsedRows.length > 0) ? (
                  <button
                    type="button"
                    onClick={handleClearScreenshot}
                    disabled={screenshotParsing || screenshotCommitting}
                    className="btn-secondary h-11 px-4 text-sm shrink-0"
                  >
                    {text.clearPreview}
                  </button>
                ) : null}
              </div>

              {screenshotPreviewUrl ? (
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-2">
                  <img
                    src={screenshotPreviewUrl}
                    alt={screenshotFile?.name || 'portfolio screenshot'}
                    className="max-h-56 rounded-lg object-contain"
                  />
                </div>
              ) : null}

              {screenshotWarnings.length > 0 ? (
                <InlineAlert
                  variant="warning"
                  title={text.operationHint}
                  message={screenshotWarnings.join('；')}
                  className="rounded-xl px-3 py-2 text-xs shadow-none"
                />
              ) : null}

              {hasParsedScreenshot && parsedRows.length === 0 ? (
                <InlineAlert
                  variant="warning"
                  title={text.previewTitle}
                  message={text.previewEmpty}
                  className="rounded-xl px-3 py-2 text-xs shadow-none"
                />
              ) : null}

              {parsedRows.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-foreground">{text.previewTitle}</h3>
                    <button
                      type="button"
                      onClick={handleAddPreviewRow}
                      className="btn-secondary inline-flex items-center gap-1 !px-3 !py-1 !text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {text.addPreviewRow}
                    </button>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-white/10">
                    <table className="min-w-[740px] w-full text-xs">
                      <thead className="border-b border-white/10 bg-white/[0.02] text-secondary">
                        <tr>
                          <th className="px-3 py-2 text-left">{text.symbolLabel}</th>
                          <th className="px-3 py-2 text-left">{text.detectedMarket}</th>
                          <th className="px-3 py-2 text-left">{text.costLabel}</th>
                          <th className="px-3 py-2 text-left">{text.quantityLabel}</th>
                          <th className="px-3 py-2 text-left">{text.currencyLabel}</th>
                          <th className="px-3 py-2 text-right">{text.action}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedRows.map((row) => {
                          const rowMarket = detectMarketFromStockCode(row.symbol);
                          return (
                            <tr key={row.rowId} className="border-b border-white/5 align-top">
                              <td className="px-3 py-2">
                                <input
                                  aria-label={text.symbolLabel}
                                  className={PORTFOLIO_INPUT_CLASS}
                                  value={row.symbol}
                                  placeholder={text.symbolPlaceholder}
                                  onChange={(e) => handleUpdatePreviewRow(row.rowId, 'symbol', e.target.value)}
                                />
                                {row.name ? (
                                  <div className="mt-1 text-[11px] text-secondary">{row.name}</div>
                                ) : null}
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex flex-wrap items-center gap-1.5 pt-2">
                                  <Badge variant={rowMarket ? 'default' : 'warning'}>
                                    {rowMarket ? formatMarketLabel(rowMarket, language) : text.autoDetectPending}
                                  </Badge>
                                  <Badge variant={confidenceBadgeVariant(row.confidence)}>
                                    {row.confidence}
                                  </Badge>
                                </div>
                                {row.warning ? (
                                  <div className="mt-1 text-[11px] text-warning">{row.warning}</div>
                                ) : null}
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  aria-label={text.costLabel}
                                  type="number"
                                  min="0"
                                  step="0.0001"
                                  className={PORTFOLIO_INPUT_CLASS}
                                  value={row.avgCost}
                                  placeholder={text.costPlaceholder}
                                  onChange={(e) => handleUpdatePreviewRow(row.rowId, 'avgCost', e.target.value)}
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  aria-label={text.quantityLabel}
                                  type="number"
                                  min="0"
                                  step="0.0001"
                                  className={PORTFOLIO_INPUT_CLASS}
                                  value={row.quantity}
                                  placeholder={text.quantityPlaceholder}
                                  onChange={(e) => handleUpdatePreviewRow(row.rowId, 'quantity', e.target.value)}
                                />
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  aria-label={text.currencyLabel}
                                  className={PORTFOLIO_SELECT_CLASS}
                                  value={row.currency}
                                  onChange={(e) => handleUpdatePreviewRow(row.rowId, 'currency', e.target.value)}
                                >
                                  {PORTFOLIO_CURRENCIES.map((code) => (
                                    <option key={code} value={code}>{code}</option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemovePreviewRow(row.rowId)}
                                  className="btn-secondary mt-1 inline-flex items-center gap-1 !px-2.5 !py-1.5 !text-xs border-red-400/30 text-red-200 hover:bg-red-500/15"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {text.remove}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleCommitScreenshot()}
                      disabled={screenshotCommitting}
                      className="btn-secondary px-5 py-2 text-sm"
                    >
                      {screenshotCommitting ? text.committingScreenshot : text.commitScreenshot}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <form className="space-y-3" onSubmit={handleManualSubmit}>
              <p className="text-xs text-secondary">{text.manualHint}</p>
              {editingSymbol ? (
                <InlineAlert
                  variant="info"
                  message={formatUiText(text.editingHint, { symbol: editingSymbol })}
                  className="rounded-xl px-3 py-2 text-xs shadow-none"
                />
              ) : null}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_160px_auto] xl:items-end">
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs text-secondary">
                    <label htmlFor="portfolio-manual-symbol">{text.symbolLabel}</label>
                    <Badge variant={manualDetectedMarket ? 'success' : 'default'}>
                      {text.detectedMarket}：{manualDetectedMarket ? formatMarketLabel(manualDetectedMarket, language) : text.autoDetectPending}
                    </Badge>
                  </div>
                  <input
                    id="portfolio-manual-symbol"
                    className={PORTFOLIO_INPUT_CLASS}
                    placeholder={text.symbolPlaceholder}
                    value={manualForm.symbol}
                    onChange={(e) => handleManualSymbolChange(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="portfolio-manual-cost" className="mb-1 block text-xs text-secondary">
                    {text.costLabel}
                  </label>
                  <input
                    id="portfolio-manual-cost"
                    type="number"
                    min="0"
                    step="0.0001"
                    className={PORTFOLIO_INPUT_CLASS}
                    placeholder={text.costPlaceholder}
                    value={manualForm.avgCost}
                    onChange={(e) => setManualForm((prev) => ({ ...prev, avgCost: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="portfolio-manual-quantity" className="mb-1 block text-xs text-secondary">
                    {text.quantityLabel}
                  </label>
                  <input
                    id="portfolio-manual-quantity"
                    type="number"
                    min="0"
                    step="0.0001"
                    className={PORTFOLIO_INPUT_CLASS}
                    placeholder={text.quantityPlaceholder}
                    value={manualForm.quantity}
                    onChange={(e) => setManualForm((prev) => ({ ...prev, quantity: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="portfolio-manual-currency" className="mb-1 block text-xs text-secondary">
                    {text.currencyLabel}
                  </label>
                  <select
                    id="portfolio-manual-currency"
                    className={PORTFOLIO_SELECT_CLASS}
                    value={manualForm.currency}
                    onChange={(e) => handleManualCurrencyChange(e.target.value)}
                  >
                    {PORTFOLIO_CURRENCIES.map((code) => (
                      <option key={code} value={code}>{code}</option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={manualSaving}
                    className="btn-secondary h-10 px-4 text-sm whitespace-nowrap"
                  >
                    {manualSaving
                      ? text.savingHolding
                      : (editingSymbol ? text.updateHolding : text.saveHolding)}
                  </button>
                  {editingSymbol ? (
                    <button
                      type="button"
                      onClick={resetManualForm}
                      disabled={manualSaving}
                      className="btn-secondary h-10 px-3 text-sm whitespace-nowrap"
                    >
                      {text.cancelEdit}
                    </button>
                  ) : null}
                </div>
              </div>
            </form>
          )}
        </Card>
      </section>

      <section>
        <Card padding="md">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-cyan" />
              <h2 className="text-sm font-semibold text-foreground">{riskDashboardText.title}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
              <span>{riskDashboardText.positions}: {positionCount}</span>
              <span>{text.totalMarketValue}: {formatMoney(exposureTotal, snapshot?.currency || 'CNY')}</span>
            </div>
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
            <div className="min-w-0">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-secondary">
                <AlertTriangle className="h-3.5 w-3.5 text-warning" />
                {riskDashboardText.riskFlags}
              </div>
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {portfolioRiskFlags.map((flag) => (
                  <PortfolioRiskFlagCard key={flag.key} flag={flag} text={riskDashboardText} />
                ))}
              </div>
            </div>
            <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-1">
              <div className="mb-[-0.25rem] hidden items-center gap-2 text-xs font-semibold text-secondary xl:flex">
                <Layers3 className="h-3.5 w-3.5 text-cyan" />
                {riskDashboardText.marketExposure} / {riskDashboardText.currencyExposure}
              </div>
              <PortfolioExposureList
                title={riskDashboardText.marketExposure}
                rows={marketExposureRows}
                currency={snapshot?.currency || 'CNY'}
                emptyLabel={exposureEmptyLabel}
                positionLabel={riskDashboardText.positions}
              />
              <PortfolioExposureList
                title={riskDashboardText.currencyExposure}
                rows={currencyExposureRows}
                currency={snapshot?.currency || 'CNY'}
                emptyLabel={exposureEmptyLabel}
                positionLabel={riskDashboardText.positions}
              />
            </div>
          </div>
        </Card>
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-3 gap-3">
        <Card className="xl:col-span-2" padding="md">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-foreground">{text.positionsTitle}</h2>
            <span className="text-xs text-secondary">{formatUiText(text.countItems, { count: positionCount })}</span>
          </div>
          {portfolioSignalsWarning ? (
            <InlineAlert
              variant="warning"
              title={t('decisionSignals.portfolioWarningTitle')}
              message={portfolioSignalsWarning}
              className="mb-3 rounded-xl px-3 py-2 text-xs shadow-none"
            />
          ) : null}
          {snapshot === null ? (
            <EmptyState
              title={isLoading ? text.refreshing : riskDashboardText.snapshotUnavailable}
              description={riskDashboardText.snapshotUnavailableDescription}
              className="border-none bg-transparent px-4 py-8 shadow-none"
            />
          ) : positionRows.length === 0 ? (
            <EmptyState
              title={text.noPositionsTitle}
              description={text.noPositionsDescription}
              className="border-none bg-transparent px-4 py-8 shadow-none"
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-[880px] w-full text-sm">
                <thead className="text-xs text-secondary border-b border-white/10">
                  <tr>
                    <th className="text-left py-2 pr-2">{text.code}</th>
                    <th className="text-right py-2 pr-2">{text.quantity}</th>
                    <th className="text-right py-2 pr-2">{text.avgCost}</th>
                    <th className="text-right py-2 pr-2">{text.lastPrice}</th>
                    <th className="text-right py-2 pr-2">{text.marketValue}</th>
                    <th className="text-right py-2 pr-3">{text.unrealizedPnl}</th>
                    <th className="text-right py-2 pr-3">{text.returnPct}</th>
                    <th className="min-w-[9rem] text-right py-2 pr-3">{t('decisionSignals.portfolioColumn')}</th>
                    <th className="w-40 text-right py-2">{text.action}</th>
                  </tr>
                </thead>
                <tbody>
                  {positionRows.map((row) => {
                    const rowKey = `${row.accountId}-${row.symbol}-${row.market}`;
                    const analyzing = positionAnalysisLoadingKey === rowKey;
                    const signal = signalByPositionKey.get(rowKey);
                    return (
                      <tr key={rowKey} className="border-b border-white/5">
                        <td className="py-2 pr-2">
                          <div className="font-mono font-medium text-foreground">{row.symbol}</div>
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-secondary">
                            <span>{formatMarketLabel(row.market, language)}</span>
                            <span>·</span>
                            <span>{row.currency}</span>
                          </div>
                        </td>
                        <td className="py-2 pr-2 text-right">{row.quantity.toFixed(2)}</td>
                        <td className="py-2 pr-2 text-right">
                          <div>{row.avgCost.toFixed(4)}</div>
                          <div className="text-[11px] text-secondary">{row.currency}</div>
                        </td>
                        <td className="py-2 pr-2 text-right">
                          <div>{formatPositionPrice(row)}</div>
                          <div className={`text-[11px] ${hasPositionPrice(row) ? 'text-secondary' : 'text-warning'}`}>
                            {getPositionPriceLabel(row)}
                          </div>
                        </td>
                        <td className="py-2 pr-2 text-right">{formatPositionMoney(row.marketValueBase, row)}</td>
                        <td
                          className={`py-2 pr-3 text-right ${
                            hasPositionPrice(row)
                              ? getPnlToneClass(row.unrealizedPnlBase)
                              : 'text-secondary'
                          }`}
                        >
                          {formatPositionMoney(row.unrealizedPnlBase, row)}
                        </td>
                        <td
                          className={`py-2 pr-3 text-right ${
                            hasPositionPrice(row) && row.unrealizedPnlPct !== null && row.unrealizedPnlPct !== undefined
                              ? getPnlToneClass(row.unrealizedPnlPct)
                              : 'text-secondary'
                          }`}
                        >
                          {formatSignedPct(row.unrealizedPnlPct)}
                        </td>
                        <td className="py-2 pr-3 text-right align-top">
                          <PortfolioSignalSummary item={signal} loading={portfolioSignalsLoading} />
                        </td>
                        <td className="py-2 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleStartEditPosition(row)}
                              className="btn-secondary inline-flex items-center gap-1 px-2 py-1 text-xs"
                            >
                              <Edit3 className="h-3 w-3" />
                              {text.edit}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeletePosition(row)}
                              className="btn-secondary px-2 py-1 text-xs border-red-400/30 text-red-200 hover:bg-red-500/15"
                            >
                              {text.remove}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleAnalyzePosition(row)}
                              disabled={analyzing}
                              className="btn-secondary px-2 py-1 text-xs disabled:cursor-wait disabled:opacity-60"
                            >
                              {analyzing ? text.submitting : text.analyze}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card padding="md">
          <h2 className="text-sm font-semibold text-foreground mb-3">
            {concentrationMode === 'sector' ? text.sectorConcentration : text.positionConcentrationFallback}
          </h2>
          {concentrationPieData.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={concentrationPieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90}>
                    {concentrationPieData.map((entry, index) => (
                      <Cell key={`cell-${entry.name}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => `${Number(value).toFixed(2)}%`} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              title={text.noConcentrationTitle}
              description={text.noConcentrationDescription}
              className="border-none bg-transparent px-4 py-10 shadow-none"
            />
          )}
          <div className="mt-3 text-xs text-secondary space-y-1">
            <div>{text.displayScope}: {concentrationMode === 'sector' ? text.sectorDimension : text.positionDimensionFallback}</div>
            <div>{text.sectorAlert}: {riskAvailability.sectorConcentration ? (risk?.sectorConcentration?.alert ? text.yes : text.no) : riskDashboardText.unavailable}</div>
            <div>{text.topWeight}: {formatPct(concentrationTopWeight)}</div>
          </div>
        </Card>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        <Card padding="md">
          <h3 className="text-sm font-semibold text-foreground mb-2">{text.drawdownMonitor}</h3>
          <div className="text-xs text-secondary space-y-1">
            <div>{text.maxDrawdown}: {riskAvailability.drawdown ? formatPct(risk?.drawdown?.maxDrawdownPct) : '--'}</div>
            <div>{text.currentDrawdown}: {riskAvailability.drawdown ? formatPct(risk?.drawdown?.currentDrawdownPct) : '--'}</div>
            <div>{text.alert}: {riskAvailability.drawdown ? (risk?.drawdown?.alert ? text.yes : text.no) : riskDashboardText.unavailable}</div>
          </div>
        </Card>
        <Card padding="md">
          <h3 className="text-sm font-semibold text-foreground mb-2">{text.stopLossWarning}</h3>
          <div className="text-xs text-secondary space-y-1">
            <div>{text.triggeredCount}: {riskAvailability.stopLoss ? (risk?.stopLoss?.triggeredCount ?? 0) : '--'}</div>
            <div>{text.nearCount}: {riskAvailability.stopLoss ? (risk?.stopLoss?.nearCount ?? 0) : '--'}</div>
            <div>{text.alert}: {riskAvailability.stopLoss ? (risk?.stopLoss?.nearAlert ? text.yes : text.no) : riskDashboardText.unavailable}</div>
          </div>
        </Card>
        <Card padding="md">
          <h3 className="text-sm font-semibold text-foreground mb-2">{text.scope}</h3>
          <div className="text-xs text-secondary space-y-1">
            <div>{text.holdingCount}: {positionCount}</div>
            <div>{text.currency}: {snapshot?.currency || '--'}</div>
          </div>
        </Card>
        <Card padding="md">
          <h3 className="text-sm font-semibold text-foreground mb-2">{text.aiRiskSignals}</h3>
          <div className="text-xs text-secondary space-y-1">
            {!riskAvailability.decisionSignalRisk ? (
              <div className="text-warning">{text.aiRiskUnavailable}</div>
            ) : (
              <>
                <div>{text.aiRiskTotal}: {risk?.decisionSignalRisk?.total ?? 0}</div>
                <div>
                  {text.sellSignals}: {risk?.decisionSignalRisk?.actions?.sell ?? 0} · {text.reduceSignals}: {risk?.decisionSignalRisk?.actions?.reduce ?? 0} · {text.alertSignals}: {risk?.decisionSignalRisk?.actions?.alert ?? 0}
                </div>
                {decisionSignalRiskPreviewItems.length > 0 ? (
                  <div className="space-y-1 pt-1">
                    {decisionSignalRiskPreviewItems.map((item) => (
                      <div key={`${item.accountId ?? 'all'}-${item.market}-${item.symbol}-${item.signal.id ?? item.signal.action}`} className="truncate text-foreground">
                        {item.symbol} · {formatDecisionSignalRiskAction(item.signal)}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div>{text.noAiRiskSignals}</div>
                )}
              </>
            )}
          </div>
        </Card>
      </section>

      <ConfirmDialog
        isOpen={Boolean(pendingDeletePosition)}
        title={text.deletePositionTitle}
        message={
          pendingDeletePosition
            ? formatUiText(text.deletePositionMessage, { symbol: pendingDeletePosition.symbol })
            : ''
        }
        confirmText={deleteLoading ? text.removing : text.deletePositionConfirm}
        isDanger
        onConfirm={() => void handleConfirmDeletePosition()}
        onCancel={() => {
          if (!deleteLoading) {
            setPendingDeletePosition(null);
          }
        }}
      />
    </div>
  );
};

export default PortfolioPage;
