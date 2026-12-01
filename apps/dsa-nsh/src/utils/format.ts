export type PortfolioMarket = "cn" | "hk" | "us" | "jp" | "kr" | "tw";

export const PORTFOLIO_CURRENCIES = ["CNY", "HKD", "USD", "JPY", "KRW", "TWD"] as const;

export function detectMarketFromStockCode(rawCode: string): PortfolioMarket | null {
  const code = rawCode.trim().toUpperCase();
  if (!code) return null;

  if (code.startsWith("HK") || code.endsWith(".HK")) {
    const digits = code.startsWith("HK") ? code.slice(2) : code.slice(0, -3);
    if (/^\d{1,5}$/.test(digits)) return "hk";
  }
  if (/^\d{5}$/.test(code)) {
    return "hk";
  }
  if (/^\d{4,5}\.T$/.test(code)) return "jp";
  if (/^\d{6}\.(KS|KQ)$/.test(code)) return "kr";
  if (/^\d{4,6}\.(TW|TWO)$/.test(code)) return "tw";
  if (
    /^(SH|SZ|BJ)\.?\d{6}$/.test(code) ||
    /^\d{6}\.(SH|SS|SZ|BJ)$/.test(code) ||
    /^\d{6}$/.test(code)
  ) {
    return "cn";
  }
  if (/^[A-Z]{1,5}(\.[A-Z]{1,2})?$/.test(code)) {
    return "us";
  }
  return null;
}

export function getDefaultCurrencyForMarket(market: PortfolioMarket | null | undefined): string {
  switch (market) {
    case "hk":
      return "HKD";
    case "us":
      return "USD";
    case "jp":
      return "JPY";
    case "kr":
      return "KRW";
    case "tw":
      return "TWD";
    default:
      return "CNY";
  }
}

export function formatMarketLabel(market: string | null | undefined): string {
  const norm = (market || "").trim().toLowerCase();
  const labels: Record<string, string> = {
    cn: "A股",
    hk: "港股",
    us: "美股",
    jp: "日股",
    kr: "韩股",
    tw: "台股",
  };
  return labels[norm] ?? (norm ? norm.toUpperCase() : "--");
}

export type CnBoardKey = "main" | "chinext" | "star" | "bse" | "etf" | "other";

export interface CnBoardInfo {
  key: CnBoardKey;
  label: string;
}

export function detectCnBoard(rawCode: string | null | undefined): CnBoardInfo {
  const raw = (rawCode || "").trim().toUpperCase();
  if (/^BJ\.?\d{6}$/.test(raw) || /^\d{6}\.BJ$/.test(raw)) {
    return { key: "bse", label: "北交所" };
  }
  const cleaned = raw
    .replace(/^(SH|SZ|BJ)\.?/, "")
    .replace(/\.(SH|SS|SZ|BJ)$/, "");

  if (/^\d{6}$/.test(cleaned)) {
    if (cleaned.startsWith("688") || cleaned.startsWith("689")) {
      return { key: "star", label: "科创板" };
    }
    if (cleaned.startsWith("30")) {
      return { key: "chinext", label: "创业板" };
    }
    if (!cleaned.startsWith("900") && /^(92|43|81|82|83|87|88)/.test(cleaned)) {
      return { key: "bse", label: "北交所" };
    }
    if (/^(51|52|56|58|15|16|18)/.test(cleaned)) {
      return { key: "etf", label: "ETF/基金" };
    }
    if (/^(60|00)/.test(cleaned)) {
      return { key: "main", label: "沪深主板" };
    }
  }
  return { key: "other", label: "其他" };
}

export function formatMoney(value: number | null | undefined, currency = "CNY"): string {
  if (value == null || !Number.isFinite(value)) return "--";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${sign}${formatted}`;
}

export function formatPlainAmount(
  value: number | null | undefined,
  signed = false,
): string {
  if (value == null || !Number.isFinite(value)) return "--";
  const sign = value < 0 ? "-" : signed && value > 0 ? "+" : "";
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${formatted}`;
}

export function formatCompactWan(value: number | null | undefined, signed = false): string {
  if (value == null || !Number.isFinite(value)) return "--";
  if (value === 0) return "0";
  const sign = value < 0 ? "-" : signed && value > 0 ? "+" : "";
  const abs = Math.abs(value);
  if (abs >= 10000) {
    const wan = abs / 10000;
    const text = Number.isInteger(Math.round(wan * 100) / 100)
      ? String(Math.round(wan * 100) / 100)
      : wan.toFixed(2).replace(/\.?0+$/, "");
    return `${sign}${text}万`;
  }
  return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
}

export function parsePrincipalInput(raw: string | null | undefined): number | null {
  const cleaned = (raw || "").trim().replace(/,/g, "").toLowerCase();
  if (!cleaned) return null;
  let multiplier = 1;
  let numPart = cleaned;
  if (cleaned.endsWith("w") || cleaned.endsWith("万")) {
    multiplier = 10000;
    numPart = cleaned.slice(0, -1).trim();
  }
  const num = Number(numPart);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * multiplier * 100) / 100;
}

export function formatNumber(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return "--";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatSignedPct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "--";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function formatPct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "--";
  return `${value.toFixed(2)}%`;
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "--";
  const cleaned = iso.replace("T", " ").slice(0, 16);
  return cleaned || "--";
}

export function getPriceSourceLabel(
  priceAvailable?: boolean,
  priceSource?: string,
  priceProvider?: string | null,
  priceDate?: string | null,
): string {
  if (priceAvailable === false || priceSource === "missing") return "缺价";
  if (priceSource === "realtime_quote") {
    return priceProvider ? `实时 · ${priceProvider}` : "实时价";
  }
  if (priceSource === "history_close") {
    return priceDate ? `收盘 · ${priceDate}` : "收盘价";
  }
  return priceSource || "行情";
}
