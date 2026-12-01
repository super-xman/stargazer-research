import type React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createParsedApiError } from '../../api/error';
import { UiLanguageProvider } from '../../contexts/UiLanguageContext';
import type { DecisionSignalItem } from '../../types/decisionSignals';
import { UI_LANGUAGE_STORAGE_KEY } from '../../utils/uiLanguage';
import PortfolioPage from '../PortfolioPage';

const {
  getSnapshot,
  getRisk,
  refreshFx,
  upsertPosition,
  upsertPositionsBatch,
  deletePosition,
  parseScreenshotImport,
  analyzePosition,
  getLatestDecisionSignals,
} = vi.hoisted(() => ({
  getSnapshot: vi.fn(),
  getRisk: vi.fn(),
  refreshFx: vi.fn(),
  upsertPosition: vi.fn(),
  upsertPositionsBatch: vi.fn(),
  deletePosition: vi.fn(),
  parseScreenshotImport: vi.fn(),
  analyzePosition: vi.fn(),
  getLatestDecisionSignals: vi.fn(),
}));

vi.mock('../../api/decisionSignals', () => ({
  decisionSignalsApi: {
    getLatest: getLatestDecisionSignals,
  },
}));

vi.mock('../../api/portfolio', () => ({
  portfolioApi: {
    getSnapshot,
    getRisk,
    refreshFx,
    upsertPosition,
    upsertPositionsBatch,
    deletePosition,
    parseScreenshotImport,
    analyzePosition,
  },
}));

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PieChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Pie: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Tooltip: () => null,
  Legend: () => null,
  Cell: () => null,
}));

function makePosition(overrides: Record<string, unknown> = {}) {
  return {
    symbol: '601166',
    market: 'cn',
    currency: 'CNY',
    quantity: 2500,
    avgCost: 19.464,
    totalCost: 48660,
    lastPrice: 19.93,
    marketValueBase: 49825,
    unrealizedPnlBase: 1165,
    unrealizedPnlPct: 2.39,
    valuationCurrency: 'CNY',
    priceSource: 'history_close',
    priceDate: '2026-11-03',
    priceStale: false,
    priceAvailable: true,
    ...overrides,
  };
}

function makeSnapshot(options: {
  fxStale?: boolean;
  positions?: Array<Record<string, unknown>>;
  totalMarketValue?: number;
  unrealizedPnl?: number;
} = {}) {
  const positions = options.positions ?? [];
  return {
    asOf: '2026-11-25',
    costMethod: 'fifo' as const,
    currency: 'CNY',
    accountCount: 1,
    totalCash: 0,
    totalMarketValue: options.totalMarketValue ?? 49825,
    totalEquity: options.totalMarketValue ?? 49825,
    realizedPnl: 0,
    unrealizedPnl: options.unrealizedPnl ?? 1165,
    feeTotal: 0,
    taxTotal: 0,
    fxStale: options.fxStale ?? false,
    dataQuality: 'ok',
    limitations: [],
    accounts: [
      {
        accountId: 1,
        accountName: '默认组合',
        ownerId: null,
        broker: null,
        market: 'cn',
        baseCurrency: 'CNY',
        asOf: '2026-11-25',
        costMethod: 'fifo' as const,
        totalCash: 0,
        totalMarketValue: options.totalMarketValue ?? 49825,
        totalEquity: options.totalMarketValue ?? 49825,
        realizedPnl: 0,
        unrealizedPnl: options.unrealizedPnl ?? 1165,
        feeTotal: 0,
        taxTotal: 0,
        fxStale: options.fxStale ?? false,
        positions,
      },
    ],
  };
}

function makeRisk(overrides: Record<string, unknown> = {}) {
  return {
    asOf: '2026-11-25',
    accountId: null,
    costMethod: 'fifo' as const,
    currency: 'CNY',
    thresholds: {},
    concentration: {
      totalMarketValue: 0,
      topWeightPct: 0,
      alert: false,
      topPositions: [],
    },
    sectorConcentration: {
      totalMarketValue: 0,
      topWeightPct: 0,
      alert: false,
      topSectors: [],
      coverage: { classifiedCount: 0, unclassifiedCount: 0, failedCount: 0 },
      errors: [],
    },
    drawdown: {
      seriesPoints: 0,
      maxDrawdownPct: 0,
      currentDrawdownPct: 0,
      alert: false,
      fxStale: false,
    },
    stopLoss: {
      nearAlert: false,
      triggeredCount: 0,
      nearCount: 0,
      items: [],
    },
    decisionSignalRisk: {
      available: true,
      total: 0,
      actions: { sell: 0, reduce: 0, alert: 0 },
      items: [],
    },
    ...overrides,
  };
}

function makeDecisionSignal(overrides: Partial<DecisionSignalItem> = {}): DecisionSignalItem {
  return {
    id: 100,
    stockCode: '601166',
    stockName: '兴业银行',
    market: 'cn',
    sourceType: 'analysis',
    sourceReportId: 1,
    traceId: null,
    marketPhase: 'intraday',
    triggerSource: 'portfolio',
    action: 'hold',
    actionLabel: null,
    confidence: 0.7,
    score: 80,
    horizon: '3d',
    entryLow: null,
    entryHigh: null,
    stopLoss: null,
    targetPrice: null,
    reason: '稳健持有',
    planQuality: 'minimal',
    status: 'active',
    createdAt: '2026-11-25T09:30:00Z',
    updatedAt: '2026-11-25T09:30:00Z',
    ...overrides,
  };
}

function renderPage() {
  return render(
    <UiLanguageProvider>
      <PortfolioPage />
    </UiLanguageProvider>,
  );
}

describe('PortfolioPage (simplified unified holdings)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, 'zh');
    window.URL.createObjectURL = vi.fn(() => 'blob:mock-preview');
    window.URL.revokeObjectURL = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();

    getSnapshot.mockResolvedValue(makeSnapshot({ positions: [] }));
    getRisk.mockResolvedValue(makeRisk());
    getLatestDecisionSignals.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 1 });
    refreshFx.mockResolvedValue({
      asOf: '2026-11-25',
      accountCount: 1,
      refreshEnabled: true,
      disabledReason: null,
      pairCount: 1,
      updatedCount: 1,
      staleCount: 0,
      errorCount: 0,
    });
    upsertPosition.mockResolvedValue({
      accountId: 1,
      symbol: 'HK01810',
      market: 'hk',
      currency: 'HKD',
      quantity: 17000,
      avgCost: 34.588,
      overwritten: false,
    });
    upsertPositionsBatch.mockResolvedValue({
      accountId: 1,
      savedCount: 2,
      overwrittenCount: 1,
      items: [],
    });
    deletePosition.mockResolvedValue({ deleted: 1 });
    analyzePosition.mockResolvedValue({
      taskId: 'task-123',
      traceId: 'trace-123',
      status: 'pending',
      message: 'ok',
    });
  });

  it('removes account management, CSV import, cash/corporate forms, and shows CN + HK holdings unified', async () => {
    getSnapshot.mockResolvedValue(makeSnapshot({
      totalMarketValue: 458660,
      unrealizedPnl: -40000,
      positions: [
        makePosition({ symbol: '601166', market: 'cn', currency: 'CNY', marketValueBase: 49825 }),
        makePosition({
          symbol: 'HK01810',
          market: 'hk',
          currency: 'HKD',
          quantity: 17000,
          avgCost: 34.588,
          lastPrice: 28.4,
          marketValueBase: 408835,
          unrealizedPnlBase: -41165,
          unrealizedPnlPct: -17.89,
        }),
      ],
    }));
    getLatestDecisionSignals.mockResolvedValue({
      items: [makeDecisionSignal({ stockCode: '601166', market: 'cn' })],
      total: 1,
      page: 1,
      pageSize: 1,
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('601166')).toBeInTheDocument();
      expect(screen.getByText('HK01810')).toBeInTheDocument();
    });

    expect(getSnapshot).toHaveBeenCalledWith({ costMethod: 'fifo', includeRealtime: true });
    expect(getRisk).toHaveBeenCalledWith({ costMethod: 'fifo', includeRealtime: true });

    // Account & legacy complex sections are completely gone
    expect(screen.queryByText('账户视图')).not.toBeInTheDocument();
    expect(screen.queryByText('新建账户')).not.toBeInTheDocument();
    expect(screen.queryByText('券商 CSV 导入')).not.toBeInTheDocument();
    expect(screen.queryByText('手工录入：资金流水')).not.toBeInTheDocument();
    expect(screen.queryByText('手工录入：公司行为')).not.toBeInTheDocument();
    expect(screen.queryByText('事件记录')).not.toBeInTheDocument();

    // Only the two upload tabs exist
    expect(screen.getByRole('button', { name: '截图识别导入' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '手动录入' })).toBeInTheDocument();

    // Unified table shows both CN and HK market/currency badges without an account column
    expect(screen.getByText('A股')).toBeInTheDocument();
    expect(screen.getByText('港股')).toBeInTheDocument();
  });

  it('auto-detects market and updates currency from CNY default until manually edited', async () => {
    renderPage();

    await waitFor(() => {
      expect(getSnapshot).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: '手动录入' }));

    const symbolInput = screen.getByLabelText('股票代码') as HTMLInputElement;
    const costInput = screen.getByLabelText('成本价') as HTMLInputElement;
    const qtyInput = screen.getByLabelText('持仓数量') as HTMLInputElement;
    const currencySelect = screen.getByLabelText('货币') as HTMLSelectElement;

    // Initial default is CNY
    expect(currencySelect.value).toBe('CNY');

    // Typing HK code auto-detects HK and switches currency to HKD
    fireEvent.change(symbolInput, { target: { value: '01810' } });
    expect(screen.getByText(/识别市场：港股/)).toBeInTheDocument();
    expect(currencySelect.value).toBe('HKD');

    // Typing A-share code switches back to CN and CNY
    fireEvent.change(symbolInput, { target: { value: '601166' } });
    expect(screen.getByText(/识别市场：A股/)).toBeInTheDocument();
    expect(currencySelect.value).toBe('CNY');

    // Typing US ticker switches to US and USD
    fireEvent.change(symbolInput, { target: { value: 'AAPL' } });
    expect(screen.getByText(/识别市场：美股/)).toBeInTheDocument();
    expect(currencySelect.value).toBe('USD');

    // Once user manually changes currency, subsequent symbol edits keep user's choice
    fireEvent.change(currencySelect, { target: { value: 'CNY' } });
    fireEvent.change(symbolInput, { target: { value: '01810' } });
    expect(currencySelect.value).toBe('CNY');

    fireEvent.change(costInput, { target: { value: '34.588' } });
    fireEvent.change(qtyInput, { target: { value: '17000' } });
    fireEvent.click(screen.getByRole('button', { name: '保存持仓' }));

    await waitFor(() => {
      expect(upsertPosition).toHaveBeenCalledWith({
        symbol: '01810',
        avgCost: 34.588,
        quantity: 17000,
        currency: 'CNY',
        market: 'hk',
      });
    });
  });

  it('parses holding screenshot into editable preview and commits batch overwrite', async () => {
    parseScreenshotImport.mockResolvedValue({
      items: [
        {
          symbol: '601166',
          name: '兴业银行',
          market: 'cn',
          quantity: 2500,
          avgCost: 19.464,
          currency: 'CNY',
          confidence: 'high',
          warning: null,
        },
        {
          symbol: 'HK01810',
          name: '小米集团',
          market: 'hk',
          quantity: 17000,
          avgCost: 34.588,
          currency: 'HKD',
          confidence: 'high',
          warning: null,
        },
      ],
      warnings: [],
    });

    const { container } = renderPage();
    await waitFor(() => expect(getSnapshot).toHaveBeenCalled());

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const mockFile = new File(['png-content'], 'citic.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [mockFile] } });

    fireEvent.click(screen.getByRole('button', { name: '识别截图' }));

    await waitFor(() => {
      expect(parseScreenshotImport).toHaveBeenCalledWith(mockFile);
      expect(screen.getByText('兴业银行')).toBeInTheDocument();
      expect(screen.getByText('小米集团')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '确认填入持仓' }));

    await waitFor(() => {
      expect(upsertPositionsBatch).toHaveBeenCalledWith({
        items: [
          { symbol: '601166', quantity: 2500, avgCost: 19.464, currency: 'CNY', market: 'cn' },
          { symbol: 'HK01810', quantity: 17000, avgCost: 34.588, currency: 'HKD', market: 'hk' },
        ],
      });
      expect(screen.getByText(/已保存 2 只持仓（其中覆盖更新 1 只）/)).toBeInTheDocument();
    });
  });

  it('supports editing, deleting, and analyzing positions directly from the unified table', async () => {
    getSnapshot.mockResolvedValue(makeSnapshot({
      positions: [makePosition({ symbol: 'HK01810', market: 'hk', currency: 'HKD', quantity: 17000, avgCost: 34.588 })],
    }));

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('HK01810')).toBeInTheDocument();
    });

    // Edit populates manual form
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    expect((screen.getByLabelText('股票代码') as HTMLInputElement).value).toBe('HK01810');
    expect((screen.getByLabelText('成本价') as HTMLInputElement).value).toBe('34.588');
    expect((screen.getByLabelText('持仓数量') as HTMLInputElement).value).toBe('17000');
    expect((screen.getByLabelText('货币') as HTMLSelectElement).value).toBe('HKD');
    expect(screen.getByRole('button', { name: '覆盖更新持仓' })).toBeInTheDocument();

    // Analyze triggers analysis task
    fireEvent.click(screen.getByRole('button', { name: '分析' }));
    await waitFor(() => {
      expect(analyzePosition).toHaveBeenCalledWith('HK01810', {
        accountId: 1,
        analysisPhase: 'auto',
        force: false,
      });
    });

    // Delete opens confirm dialog and calls deletePosition
    const table = screen.getByRole('table');
    fireEvent.click(within(table).getByRole('button', { name: '删除' }));
    expect(screen.getByText(/确认删除持仓 HK01810/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

    await waitFor(() => {
      expect(deletePosition).toHaveBeenCalledWith('HK01810');
    });
  });

  it('handles snapshot failure cleanly without showing stale badges', async () => {
    getSnapshot.mockRejectedValue(createParsedApiError({ title: '请求失败', message: 'Snapshot unavailable', status: 503 }));

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('持仓快照不可用')).toBeInTheDocument();
      expect(screen.getByText('持仓数: --')).toBeInTheDocument();
    });
  });
});
