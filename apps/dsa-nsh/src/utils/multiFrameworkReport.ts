import type { HistoryListItem, SkillItem } from "../api/dsa";
import type { GoogleMenuOption } from "../components/GooglePrimitives";
import {
  formatReportFrameworkLabel,
  formatSkillName,
  normalizeStockSymbolKey,
} from "../state/appStore";
import { GA } from "../theme/googleAccount";

export const ALL_FRAMEWORKS_OPTION_ID = "__all_frameworks__";
export const ALL_FRAMEWORKS_OPTION_LABEL = "全策略交叉会诊（4 视角）";

const CORE_FRAMEWORK_ORDER = [
  "wyckoff_chan_dow",
  "growth_quality",
  "event_driven",
  "hot_theme",
];

const SHORT_FRAMEWORK_NAMES: Record<string, string> = {
  wyckoff_chan_dow: "威科夫",
  growth_quality: "成长",
  event_driven: "事件",
  hot_theme: "热点",
  default: "综合",
  market_review: "大盘",
};

export type AdviceStance = "bullish" | "neutral" | "bearish";

export type CanonicalAdviceLevel =
  | "strong_buy"
  | "buy"
  | "watch"
  | "reduce"
  | "sell";

export type CanonicalAdviceLabel =
  | "强烈买入"
  | "买入"
  | "观望"
  | "减仓"
  | "卖出";

export interface CanonicalAdviceInfo {
  level: CanonicalAdviceLevel;
  label: CanonicalAdviceLabel;
  stance: AdviceStance;
  stanceLabel: "看多" | "观望" | "看空";
  stanceShort: "买" | "观" | "卖";
  pillTone: "gain" | "neutral" | "loss";
  color: string;
  bg: string;
  borderColor: string;
}

const ADVICE_PLACEHOLDER_SET = new Set(["查看复盘", "View review", "리뷰 보기"]);

function buildCanonicalAdviceInfo(level: CanonicalAdviceLevel): CanonicalAdviceInfo {
  switch (level) {
    case "strong_buy":
      return {
        level: "strong_buy",
        label: "强烈买入",
        stance: "bullish",
        stanceLabel: "看多",
        stanceShort: "买",
        pillTone: "gain",
        color: GA.gain,
        bg: "rgba(242, 139, 130, 0.14)",
        borderColor: "rgba(242, 139, 130, 0.34)",
      };
    case "buy":
      return {
        level: "buy",
        label: "买入",
        stance: "bullish",
        stanceLabel: "看多",
        stanceShort: "买",
        pillTone: "gain",
        color: GA.gain,
        bg: "rgba(242, 139, 130, 0.14)",
        borderColor: "rgba(242, 139, 130, 0.34)",
      };
    case "reduce":
      return {
        level: "reduce",
        label: "减仓",
        stance: "bearish",
        stanceLabel: "看空",
        stanceShort: "卖",
        pillTone: "loss",
        color: GA.loss,
        bg: "rgba(129, 201, 149, 0.14)",
        borderColor: "rgba(129, 201, 149, 0.34)",
      };
    case "sell":
      return {
        level: "sell",
        label: "卖出",
        stance: "bearish",
        stanceLabel: "看空",
        stanceShort: "卖",
        pillTone: "loss",
        color: GA.loss,
        bg: "rgba(129, 201, 149, 0.14)",
        borderColor: "rgba(129, 201, 149, 0.34)",
      };
    default:
      return {
        level: "watch",
        label: "观望",
        stance: "neutral",
        stanceLabel: "观望",
        stanceShort: "观",
        pillTone: "neutral",
        color: GA.textSecondary,
        bg: "rgba(255, 255, 255, 0.06)",
        borderColor: GA.border,
      };
  }
}

export function canonicalAdviceBadgeStyle(
  tone: "gain" | "loss" | "warning" | "neutral",
): { color: string; bg: string; borderColor: string } {
  if (tone === "gain") {
    return {
      color: GA.gain,
      bg: "rgba(242, 139, 130, 0.14)",
      borderColor: "rgba(242, 139, 130, 0.34)",
    };
  }
  if (tone === "loss") {
    return {
      color: GA.loss,
      bg: "rgba(129, 201, 149, 0.14)",
      borderColor: "rgba(129, 201, 149, 0.34)",
    };
  }
  return {
    color: GA.textSecondary,
    bg: "rgba(255, 255, 255, 0.06)",
    borderColor: GA.border,
  };
}

/**
 * Normalizes any raw AI conclusion (including historical/verbose labels like
 * "分批低吸", "持有", "洗盘观察", "加仓", "回避", "清仓", "减持") into the
 * 5 canonical decision levels: 强烈买入 / 买入 / 观望 / 减仓 / 卖出.
 * Colors: buy/strong_buy = red (gain), watch = gray (neutral), reduce/sell = green (loss).
 */
export function normalizeCanonicalAdvice(
  rawAdvice: string | null | undefined,
  score?: number | null | undefined,
): CanonicalAdviceInfo {
  const numericScore =
    score != null && Number.isFinite(Number(score)) ? Number(score) : null;
  const raw = (rawAdvice || "").trim();
  const text = ADVICE_PLACEHOLDER_SET.has(raw) ? "" : raw;

  if (text) {
    // 1. Exact canonical matches first
    if (/^(?:强烈买入|strong[\s_]*buy)$/i.test(text)) {
      return buildCanonicalAdviceInfo("strong_buy");
    }
    if (/^(?:买入|buy)$/i.test(text)) {
      return buildCanonicalAdviceInfo("buy");
    }
    if (/^(?:观望|watch|wait)$/i.test(text)) {
      return buildCanonicalAdviceInfo("watch");
    }
    if (/^(?:减仓|减持|reduce|trim)$/i.test(text)) {
      return buildCanonicalAdviceInfo("reduce");
    }
    if (/^(?:卖出|强烈卖出|sell|strong[\s_]*sell)$/i.test(text)) {
      return buildCanonicalAdviceInfo("sell");
    }

    // 2. Negated phrases (must run before positive keyword checks)
    const isNegatedBuy =
      /(?:不建议|不要|暂不|不宜|避免|先不|无需|无须)(?:买入|建仓|布局|加仓|增持)|(?:do\s*not|don't|dont|not|no)\s*(?:buy|add)/i.test(
        text,
      );
    const isNegatedSell =
      /(?:不建议|不要|暂不|不宜|无需|无须)(?:卖出|减仓|减持|清仓)|(?:do\s*not|don't|dont|not)\s*(?:sell|reduce)/i.test(
        text,
      );

    // 3. Explicit bearish / exit signals
    if (
      !isNegatedSell &&
      /强烈卖出|strong[\s_]*sell|卖出|清仓|止损|离场|\bsell\b/i.test(text)
    ) {
      return buildCanonicalAdviceInfo("sell");
    }
    if (
      !isNegatedSell &&
      /减仓|减持|\btrim\b|\breduce\b|回避|规避|\bavoid\b|看空|风险预警/i.test(text)
    ) {
      return buildCanonicalAdviceInfo(
        numericScore != null && numericScore < 20 ? "sell" : "reduce",
      );
    }

    // 4. Explicit bullish signals
    if (!isNegatedBuy && /强烈买入|strong[\s_]*buy/i.test(text)) {
      return buildCanonicalAdviceInfo("strong_buy");
    }
    if (
      !isNegatedBuy &&
      /买入|加仓|增持|建仓|低吸|吸筹|积极|看多|\bbuy\b|accumulate|\badd\b/i.test(text)
    ) {
      return buildCanonicalAdviceInfo(
        numericScore != null && numericScore >= 80 ? "strong_buy" : "buy",
      );
    }

    // 5. Neutral / wait / hold / negated buy or sell
    if (
      isNegatedBuy ||
      isNegatedSell ||
      /观望|持有|持股|洗盘|震荡|等待|谨慎|中性|\bhold\b|\bwatch\b|\bwait\b/i.test(text)
    ) {
      if (isNegatedBuy && numericScore != null && numericScore < 40) {
        return buildCanonicalAdviceInfo(numericScore < 20 ? "sell" : "reduce");
      }
      return buildCanonicalAdviceInfo("watch");
    }
  }

  // 6. Canonical score scale fallback (CANONICAL_DECISION_SCALE)
  if (numericScore != null) {
    if (numericScore >= 80) return buildCanonicalAdviceInfo("strong_buy");
    if (numericScore >= 60) return buildCanonicalAdviceInfo("buy");
    if (numericScore >= 40) return buildCanonicalAdviceInfo("watch");
    if (numericScore >= 20) return buildCanonicalAdviceInfo("reduce");
    return buildCanonicalAdviceInfo("sell");
  }

  return buildCanonicalAdviceInfo("watch");
}

export interface FrameworkReportEntry {
  frameworkId: string;
  frameworkName: string;
  shortName: string;
  item: HistoryListItem;
  stance: AdviceStance;
  stanceLabel: string;
  stanceShort: string;
  score: number | null;
}

export interface MultiFrameworkConsensus {
  total: number;
  bullishCount: number;
  neutralCount: number;
  bearishCount: number;
  headline: string;
  compactBadge: string;
  tone: "gain" | "loss" | "warning" | "neutral";
  avgScore: number | null;
  entries: FrameworkReportEntry[];
}

export interface ReportDayGroup {
  key: string;
  stockCode: string;
  stockName: string;
  dateKey: string;
  items: HistoryListItem[];
  primaryItem: HistoryListItem;
  isMarketReview: boolean;
  isMultiFramework: boolean;
  consensus: MultiFrameworkConsensus;
}

export function buildAnalysisFrameworkOptions(
  skills: ReadonlyArray<SkillItem>,
  options?: {
    selectedId?: string;
    includeAllFrameworks?: boolean;
  },
): GoogleMenuOption[] {
  const selected = options?.selectedId;
  const list: GoogleMenuOption[] = skills.map((s) => ({
    id: s.id,
    label: s.name,
    description: s.description,
    checked: selected !== undefined ? selected === s.id : undefined,
  }));
  if (options?.includeAllFrameworks !== false) {
    list.push({
      id: ALL_FRAMEWORKS_OPTION_ID,
      label: ALL_FRAMEWORKS_OPTION_LABEL,
      description: "分别运行全部 4 大策略，自动聚合共识、分歧与关键买点对比",
      checked:
        selected !== undefined ? selected === ALL_FRAMEWORKS_OPTION_ID : undefined,
      dividerBefore: true,
      bold: true,
    });
  }
  return list;
}

export function getReportDateKey(createdAt: string | null | undefined): string {
  const raw = (createdAt || "").trim();
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

export function getPrimaryFrameworkId(item: HistoryListItem): string {
  if (item.report_type === "market_review") return "market_review";
  const skills = (item.skills || []).map((s) => s.trim()).filter(Boolean);
  if (skills.length === 0) return "default";
  if (skills.length === 1) return skills[0];
  return skills.join("+");
}

export function getShortFrameworkLabel(frameworkId: string): string {
  if (SHORT_FRAMEWORK_NAMES[frameworkId]) {
    return SHORT_FRAMEWORK_NAMES[frameworkId];
  }
  const full = formatSkillName(frameworkId);
  return full.length > 4 ? full.slice(0, 4) : full;
}

export function classifyAdviceStance(
  advice: string | null | undefined,
  score: number | null | undefined,
): { stance: AdviceStance; label: string; short: string } {
  const canon = normalizeCanonicalAdvice(advice, score);
  return {
    stance: canon.stance,
    label: canon.stanceLabel,
    short: canon.stanceShort,
  };
}

function frameworkOrderRank(frameworkId: string): number {
  const idx = CORE_FRAMEWORK_ORDER.indexOf(frameworkId);
  return idx >= 0 ? idx : 100;
}

export function buildConsensusFromItems(
  items: ReadonlyArray<HistoryListItem>,
): MultiFrameworkConsensus {
  // Keep latest item per distinct frameworkId
  const byFramework = new Map<string, HistoryListItem>();
  for (const it of items) {
    const fwId = getPrimaryFrameworkId(it);
    const prev = byFramework.get(fwId);
    if (!prev) {
      byFramework.set(fwId, it);
    } else {
      const prevTime = prev.created_at || "";
      const curTime = it.created_at || "";
      if (curTime > prevTime || (curTime === prevTime && it.id > prev.id)) {
        byFramework.set(fwId, it);
      }
    }
  }

  const entries: FrameworkReportEntry[] = Array.from(byFramework.entries())
    .sort(([aId], [bId]) => {
      const diff = frameworkOrderRank(aId) - frameworkOrderRank(bId);
      return diff !== 0 ? diff : aId.localeCompare(bId);
    })
    .map(([frameworkId, item]) => {
      const score =
        item.sentiment_score != null && Number.isFinite(Number(item.sentiment_score))
          ? Number(item.sentiment_score)
          : null;
      const st = classifyAdviceStance(item.operation_advice, score);
      return {
        frameworkId,
        frameworkName: formatReportFrameworkLabel(item.skills, item.report_type),
        shortName: getShortFrameworkLabel(frameworkId),
        item,
        stance: st.stance,
        stanceLabel: st.label,
        stanceShort: st.short,
        score,
      };
    });

  let bullishCount = 0;
  let neutralCount = 0;
  let bearishCount = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  for (const e of entries) {
    if (e.stance === "bullish") bullishCount += 1;
    else if (e.stance === "bearish") bearishCount += 1;
    else neutralCount += 1;
    if (e.score != null) {
      scoreSum += e.score;
      scoreCount += 1;
    }
  }

  const total = entries.length;
  const avgScore = scoreCount > 0 ? Math.round(scoreSum / scoreCount) : null;

  let headline = "";
  let compactBadge = "";
  let tone: "gain" | "loss" | "warning" | "neutral" = "neutral";

  if (total <= 1) {
    const only = entries[0];
    headline = only ? `${only.stanceLabel}` : "";
    compactBadge = only
      ? normalizeCanonicalAdvice(only.item.operation_advice, only.score).label
      : "";
    tone =
      only?.stance === "bullish"
        ? "gain"
        : only?.stance === "bearish"
          ? "loss"
          : "neutral";
  } else if (bullishCount === total) {
    headline = `${total}/${total} 一致看多`;
    compactBadge = `${total}视角 一致看多`;
    tone = "gain";
  } else if (bearishCount === total) {
    headline = `${total}/${total} 一致看空`;
    compactBadge = `${total}视角 一致看空`;
    tone = "loss";
  } else if (neutralCount === total) {
    headline = `${total}/${total} 一致观望`;
    compactBadge = `${total}视角 一致观望`;
    tone = "neutral";
  } else {
    const parts: string[] = [];
    const compactParts: string[] = [];
    if (bullishCount > 0) {
      parts.push(`${bullishCount} 看多`);
      compactParts.push(`${bullishCount}买`);
    }
    if (neutralCount > 0) {
      parts.push(`${neutralCount} 观望`);
      compactParts.push(`${neutralCount}观`);
    }
    if (bearishCount > 0) {
      parts.push(`${bearishCount} 看空`);
      compactParts.push(`${bearishCount}卖`);
    }
    const hasDirectConflict = bullishCount > 0 && bearishCount > 0;
    headline = `${parts.join(" · ")}${hasDirectConflict ? "（分歧）" : ""}`;
    compactBadge = `${total}视角 ${compactParts.join("/")}`;
    if (hasDirectConflict) {
      tone = "neutral";
    } else if (bullishCount >= Math.ceil(total * 0.6)) {
      tone = "gain";
    } else if (bearishCount >= Math.ceil(total * 0.6)) {
      tone = "loss";
    } else {
      tone = "neutral";
    }
  }

  return {
    total,
    bullishCount,
    neutralCount,
    bearishCount,
    headline,
    compactBadge,
    tone,
    avgScore,
    entries,
  };
}

export function groupReportsByStockAndDay(
  items: ReadonlyArray<HistoryListItem>,
): ReportDayGroup[] {
  const buckets = new Map<string, HistoryListItem[]>();
  const orderedKeys: string[] = [];

  for (const item of items) {
    const isMarketReview = item.report_type === "market_review";
    const dateKey = getReportDateKey(item.created_at);
    const symKey = normalizeStockSymbolKey(item.stock_code);
    const groupKey =
      isMarketReview || !symKey || !dateKey
        ? `single:${item.id}`
        : `${symKey}|${dateKey}`;

    if (!buckets.has(groupKey)) {
      buckets.set(groupKey, []);
      orderedKeys.push(groupKey);
    }
    buckets.get(groupKey)!.push(item);
  }

  return orderedKeys.map((key) => {
    const list = buckets.get(key)!;
    const primaryItem = list[0];
    const consensus = buildConsensusFromItems(list);
    return {
      key,
      stockCode: primaryItem.stock_code,
      stockName: primaryItem.stock_name || primaryItem.stock_code,
      dateKey: getReportDateKey(primaryItem.created_at),
      items: list,
      primaryItem,
      isMarketReview: primaryItem.report_type === "market_review",
      isMultiFramework: consensus.entries.length >= 2,
      consensus,
    };
  });
}

export function getPeerDayConsensus(
  items: ReadonlyArray<HistoryListItem>,
  anchor: HistoryListItem | null,
): MultiFrameworkConsensus | null {
  if (!anchor || anchor.report_type === "market_review") return null;
  const anchorSym = normalizeStockSymbolKey(anchor.stock_code);
  const anchorDate = getReportDateKey(anchor.created_at);
  if (!anchorSym || !anchorDate) return null;

  const sameDay: HistoryListItem[] = [anchor];
  for (const it of items) {
    if (it.id === anchor.id || it.report_type === "market_review") continue;
    if (
      normalizeStockSymbolKey(it.stock_code) === anchorSym &&
      getReportDateKey(it.created_at) === anchorDate
    ) {
      sameDay.push(it);
    }
  }
  const consensus = buildConsensusFromItems(sameDay);
  return consensus.entries.length >= 2 ? consensus : null;
}

export function getLatestDayConsensusForStock(
  items: ReadonlyArray<HistoryListItem>,
  stockCode: string,
): ReportDayGroup | null {
  const target = normalizeStockSymbolKey(stockCode);
  if (!target) return null;
  const matching = items.filter(
    (it) =>
      it.report_type !== "market_review" &&
      normalizeStockSymbolKey(it.stock_code) === target,
  );
  if (matching.length === 0) return null;
  const groups = groupReportsByStockAndDay(matching);
  return groups[0] ?? null;
}

export function shortAdviceLabel(
  rawAdvice: string | null | undefined,
  _fallbackStanceLabel?: string,
  score?: number | null | undefined,
): string {
  return normalizeCanonicalAdvice(rawAdvice, score).label;
}

export interface ParsedSniperPoint {
  headline: string;
  note: string;
  alertPrice: number | null;
  compactTag: string;
}

const NO_SNIPER_PRICE_RE =
  /^(?:(?:理想|次优|保守|持仓)?(?:买入|入场|买点|建仓|止损|止盈|目标)(?:点|位|价)?\s*[：:]\s*)?(?:暂不(?:设|给出|建议|提供|安排|考虑|介入|买入|入场|加仓)|不(?:设|给出|建议|宜|适合)(?:买入|入场|建仓|加仓|买点)|无(?:有效|理想|合适)?(?:买入|入场|买点)|观望不买|空仓观望|暂不参与|no\s+(?:buy|entry)(?:\s+(?:point|price|level))?|do\s+not\s+buy|not\s+(?:recommended|advised)\s+to\s+buy|none\b|n\/a\b)/i;
const NON_PRICE_INDICATOR_RE =
  /\b(?:MA|EMA|SMA|BOLL|RSI|KDJ|MACD|CCI|WR|ATR|VOL|DIF|DEA)\s*\d+(?:\.\d+)?/gi;
const NON_PRICE_DATE_RE =
  /\b20\d{2}\s*[-/年]\s*\d{1,2}(?:\s*[-/月]\s*\d{1,2}\s*日?)?(?!\.\d)|\d{1,2}\s*月\s*\d{1,2}\s*日|(?<![.\d])\d{1,2}\/\d{1,2}(?![.\d])/g;
const NON_PRICE_UNIT_RE =
  /(?<![.\d])[+-]?\d+(?:\.\d+)?\s*(?:%|％|倍|亿|万|千|手|股|日|天|周|个月|分|成|浪|笔|只|家|次|个)/g;
const PRICE_RANGE_MATCH_RE =
  /([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)(?:\s*(?:[-~～—–]|至)\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?))?(?![0-9.,])/;

/**
 * Splits verbose LLM sniper strings (e.g. "25.60-25.70区间出现缩量止跌并收阳（单日成交降至1.3亿股以下），且收复MA5（约26.84）后确认")
 * into a crisp anchor price headline ("25.60 – 25.70"), a calm execution condition note, a safe numeric alertPrice
 * (never mistaking MA10 / 11月24日 / 1.3亿 for stock price), and a compact tag for multi-strategy comparison strips.
 */
export function parseSniperPoint(raw: string | null | undefined): ParsedSniperPoint {
  const text = (raw || "").trim();
  if (!text) {
    return { headline: "--", note: "", alertPrice: null, compactTag: "" };
  }

  if (NO_SNIPER_PRICE_RE.test(text)) {
    const cleanedNote = text.replace(
      /^(?:理想|次优|保守|持仓)?(?:买入|入场|买点|建仓|止损|止盈|目标)(?:点|位|价)?\s*[：:]\s*/,
      "",
    );
    return {
      headline: "暂不设点位",
      note: cleanedNote || text,
      alertPrice: null,
      compactTag: "",
    };
  }

  const scrubbed = text
    .replace(NON_PRICE_INDICATOR_RE, " ")
    .replace(NON_PRICE_DATE_RE, " ")
    .replace(NON_PRICE_UNIT_RE, " ");

  const match = scrubbed.match(PRICE_RANGE_MATCH_RE);
  const p1 = match?.[1] || "";
  const p2 = match?.[2] || "";
  const numVal = p1 ? Number(p1.replace(/,/g, "")) : NaN;
  const alertPrice = Number.isFinite(numVal) && numVal > 0 ? numVal : null;
  const compactTag = p1 ? (p2 ? `${p1}-${p2}` : p1) : "";

  // Short pure-price values (e.g. "25.80 HKD", "1495.00") stay single-line without duplicate note
  if (text.length <= 18) {
    return {
      headline: text,
      note: "",
      alertPrice,
      compactTag,
    };
  }

  const headline = p1 ? (p2 ? `${p1} – ${p2}` : p1) : "条件确认";

  let note = text;
  if (p1) {
    const escapedP1 = p1.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const escapedP2 = p2 ? p2.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "";
    const leadingPricePattern = escapedP2
      ? `^${escapedP1}\\s*(?:[-~～—–]|至)\\s*${escapedP2}\\s*(?:港元|美元|日元|韩元|新台币|人民币|元|HKD|USD|CNY|RMB)?\\s*`
      : `^${escapedP1}\\s*(?:港元|美元|日元|韩元|新台币|人民币|元|HKD|USD|CNY|RMB)?\\s*`;
    const stripped = text.replace(new RegExp(leadingPricePattern, "i"), "").trim();
    if (stripped.length >= 4) {
      note = stripped.replace(/^[，,：:；;·\-—]+\s*/, "");
    }
  }

  return {
    headline,
    note,
    alertPrice,
    compactTag,
  };
}
