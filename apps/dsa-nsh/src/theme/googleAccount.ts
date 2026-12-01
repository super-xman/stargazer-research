import type { MaterialIconName } from "../components/MaterialIcon";

/**
 * Google Account Dark Mode (Material You / M3) design tokens.
 * Crafted to match myaccount.google.com's matte charcoal canvas, colorful
 * 36px pastel circular vector icons, content-hugging #004a77 active capsule,
 * and calm dark rounded surfaces.
 */

export const GA = {
  // Surfaces
  canvas: "#1f1f1f",
  surface: "#282a2c",
  surfaceElevated: "#2d2f31",
  surfaceHover: "#333537",
  surfaceDeep: "#18191a",

  // Borders & Dividers
  border: "#3c4043",
  borderStrong: "#5f6368",
  divider: "#2f3133",

  // Text
  textPrimary: "#e3e3e3",
  textSecondary: "#9aa0a6",
  textMuted: "#8e918f",

  // Google Brand & Accent (Dark Mode M3)
  accent: "#a8c7fa",
  accentOn: "#062e6f",
  accentHover: "#bfd6fb",
  pillActiveBg: "#004a77",
  pillActiveText: "#c2e7ff",
  pillActiveIconBg: "#c2e7ff",
  pillActiveIconFg: "#003355",

  // Semantic & Financial (A-share convention: red up, green down, M3 pastel dark tones)
  gain: "#f28b82",
  gainBg: "rgba(242, 139, 130, 0.14)",
  loss: "#81c995",
  lossBg: "rgba(129, 201, 149, 0.14)",
  warning: "#fdd663",
  warningBg: "rgba(253, 214, 99, 0.14)",
  info: "#7fcfff",
  infoBg: "rgba(127, 207, 255, 0.14)",
  danger: "#f28b82",
  dangerBg: "rgba(242, 139, 130, 0.18)",

  // Radii
  radiusCard: 24,
  radiusInner: 16,
  radiusInput: 12,
  radiusChip: 8,
  radiusPill: 9999,
} as const;

export type NavTabId =
  | "home"
  | "screening"
  | "watchlist"
  | "portfolio"
  | "reports"
  | "backtest"
  | "alerts"
  | "settings";

export interface NavItemConfig {
  id: NavTabId;
  path: string;
  label: string;
  shortLabel: string;
  icon: MaterialIconName;
  glyph: string;
  iconBg: string;
  iconFg: string;
  description: string;
}

export const NAV_ITEMS: readonly NavItemConfig[] = [
  {
    id: "screening",
    path: "/screening",
    label: "选股",
    shortLabel: "选股",
    icon: "screening",
    glyph: "⌕",
    iconBg: "#fdd663",
    iconFg: "#422c00",
    description: "智能策略选股与多轮投研问股",
  },
  {
    id: "watchlist",
    path: "/watchlist",
    label: "自选",
    shortLabel: "自选",
    icon: "bookmark",
    glyph: "★",
    iconBg: "#7fcfff",
    iconFg: "#003355",
    description: "待买观察池、每日分析与买点跟踪",
  },
  {
    id: "portfolio",
    path: "/portfolio",
    label: "持仓",
    shortLabel: "持仓",
    icon: "wallet",
    glyph: "◎",
    iconBg: "#d7aefb",
    iconFg: "#3c1361",
    description: "截图导入、手动录入与实时估值",
  },
  {
    id: "reports",
    path: "/reports",
    label: "报告",
    shortLabel: "报告",
    icon: "report",
    glyph: "▤",
    iconBg: "#81c995",
    iconFg: "#0a3818",
    description: "结构化研报、策略点位与回测验证",
  },
  {
    id: "alerts",
    path: "/alerts",
    label: "监控",
    shortLabel: "监控",
    icon: "alert",
    glyph: "◬",
    iconBg: "#f9b674",
    iconFg: "#4a2500",
    description: "价格突破、指标与持仓风控监控",
  },
  {
    id: "settings",
    path: "/settings",
    label: "设置",
    shortLabel: "设置",
    icon: "settings",
    glyph: "⚙",
    iconBg: "#f48fb1",
    iconFg: "#5c1030",
    description: "模型、数据源与通知配置",
  },
] as const;

export const MARKET_DIST_COLORS: Record<string, string> = {
  hk: "#a8c7fa",
  us: "#d7aefb",
  jp: "#7fcfff",
  kr: "#f48fb1",
  tw: "#80cbc4",
  cn: "#81c995",
  cash: "#c4eed0",
};

export const CN_BOARD_COLORS: Record<string, string> = {
  main: "#81c995",
  chinext: "#fdd663",
  star: "#4dd0e1",
  bse: "#f9b674",
  etf: "#f48fb1",
  other: "#9aa0a6",
};
