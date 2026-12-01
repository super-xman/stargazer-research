import { describe, expect, it } from 'vitest';
import {
  buildFxRefreshFeedback,
  detectMarketFromStockCode,
  formatBrokerLabel,
  formatMarketLabel,
  formatMoney,
  formatPositionMoney,
  formatPositionPrice,
  formatSignedPct,
  getCsvCommitVariant,
  getCsvParseVariant,
  getDefaultCurrencyForMarket,
  getPositionPriceLabel,
} from '../portfolioFormat';
import type { PortfolioPositionItem } from '../../types/portfolio';

const pricedPosition: PortfolioPositionItem = {
  symbol: 'HK00700',
  market: 'hk',
  currency: 'HKD',
  quantity: 100,
  avgCost: 300,
  totalCost: 30000,
  lastPrice: 321.12345,
  marketValueBase: 32112.345,
  unrealizedPnlBase: 2112.345,
  unrealizedPnlPct: 7.04,
  valuationCurrency: 'CNY',
  priceSource: 'realtime_quote',
  priceProvider: 'longbridge',
  priceAvailable: true,
};

describe('portfolioFormat', () => {
  it('formats money and signed percentages consistently', () => {
    expect(formatMoney(1234.5, 'USD')).toBe('USD 1,234.50');
    expect(formatMoney(null)).toBe('--');
    expect(formatSignedPct(3.456)).toBe('+3.46%');
    expect(formatSignedPct(-1.2)).toBe('-1.20%');
  });

  it('formats position price fields based on price availability', () => {
    expect(formatPositionPrice(pricedPosition)).toBe('321.1234');
    expect(formatPositionMoney(123, pricedPosition)).toBe('CNY 123.00');
    expect(getPositionPriceLabel(pricedPosition)).toBe('实时价 · longbridge');

    const missingPosition = { ...pricedPosition, priceAvailable: false, priceSource: 'missing' };
    expect(formatPositionPrice(missingPosition)).toBe('--');
    expect(formatPositionMoney(123, missingPosition)).toBe('--');
    expect(getPositionPriceLabel(missingPosition)).toBe('缺价');
  });

  it('formats broker labels and CSV result variants', () => {
    expect(formatBrokerLabel('huatai')).toBe('huatai（华泰）');
    expect(formatBrokerLabel('custom', ' 自定义 ')).toBe('custom（自定义）');
    expect(getCsvParseVariant({ broker: 'huatai', recordCount: 1, skippedCount: 1, errorCount: 0, records: [], errors: [] })).toBe('warning');
    expect(getCsvCommitVariant({ accountId: 1, recordCount: 1, insertedCount: 1, duplicateCount: 0, failedCount: 0, dryRun: false, errors: [] }, false)).toBe('success');
  });

  it('builds FX refresh feedback from refresh outcomes', () => {
    expect(buildFxRefreshFeedback({
      asOf: '2026-03-19',
      accountCount: 1,
      refreshEnabled: false,
      disabledReason: 'disabled',
      pairCount: 1,
      updatedCount: 0,
      staleCount: 0,
      errorCount: 0,
    })).toMatchObject({ tone: 'neutral' });

    expect(buildFxRefreshFeedback({
      asOf: '2026-03-19',
      accountCount: 1,
      refreshEnabled: true,
      disabledReason: null,
      pairCount: 1,
      updatedCount: 1,
      staleCount: 0,
      errorCount: 0,
    })).toMatchObject({ tone: 'success' });
  });

  it('auto-detects market and default currency from stock code', () => {
    expect(detectMarketFromStockCode('601166')).toBe('cn');
    expect(detectMarketFromStockCode('sh601166')).toBe('cn');
    expect(detectMarketFromStockCode('01810')).toBe('hk');
    expect(detectMarketFromStockCode('hk09988')).toBe('hk');
    expect(detectMarketFromStockCode('AAPL')).toBe('us');
    expect(detectMarketFromStockCode('7203.T')).toBe('jp');
    expect(detectMarketFromStockCode('005930.KS')).toBe('kr');
    expect(detectMarketFromStockCode('2330.TW')).toBe('tw');
    expect(detectMarketFromStockCode('')).toBeNull();

    expect(getDefaultCurrencyForMarket('cn')).toBe('CNY');
    expect(getDefaultCurrencyForMarket('hk')).toBe('HKD');
    expect(getDefaultCurrencyForMarket('us')).toBe('USD');
    expect(getDefaultCurrencyForMarket('jp')).toBe('JPY');
    expect(getDefaultCurrencyForMarket('kr')).toBe('KRW');
    expect(getDefaultCurrencyForMarket('tw')).toBe('TWD');
    expect(getDefaultCurrencyForMarket(null)).toBe('CNY');

    expect(formatMarketLabel('cn', 'zh')).toBe('A股');
    expect(formatMarketLabel('hk', 'zh')).toBe('港股');
    expect(formatMarketLabel('us', 'en')).toBe('US');
  });
});
