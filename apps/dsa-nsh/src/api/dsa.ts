import { ApiError, requestJson, resolveApiUrl } from "./client";
import type { PortfolioMarket } from "../utils/format";

// ================= Portfolio =================

export interface PortfolioPositionItem {
  symbol: string;
  stock_name?: string | null;
  market: string;
  currency: string;
  quantity: number;
  avg_cost: number;
  total_cost: number;
  last_price: number;
  change_pct?: number | null;
  today_pnl_base?: number | null;
  market_value_base: number;
  unrealized_pnl_base: number;
  unrealized_pnl_pct: number | null;
  valuation_currency: string;
  price_source: string;
  price_provider: string | null;
  price_date: string | null;
  price_stale: boolean;
  price_available: boolean;
}

export interface PortfolioAccountSnapshot {
  account_id: number;
  account_name: string;
  market: string;
  base_currency: string;
  total_cash?: number;
  total_market_value: number;
  total_equity?: number;
  unrealized_pnl: number;
  today_pnl?: number | null;
  fx_stale: boolean;
  positions: PortfolioPositionItem[];
}

export interface PortfolioEquityHistoryPoint {
  date: string;
  total_market_value: number;
  total_cash: number;
  cash_recorded: boolean;
  total_assets: number;
  unrealized_pnl: number;
}

export interface PortfolioSnapshotResponse {
  as_of: string;
  cost_method: string;
  currency: string;
  account_count: number;
  total_cash?: number;
  total_market_value: number;
  total_equity?: number;
  unrealized_pnl: number;
  today_pnl?: number | null;
  today_pnl_pct?: number | null;
  equity_history?: PortfolioEquityHistoryPoint[];
  fx_stale: boolean;
  data_quality: string;
  limitations: string[];
  accounts: PortfolioAccountSnapshot[];
}

export interface PortfolioAvailableCashUpsertResponse {
  account_id: number;
  amount: number;
  currency: string;
  overwritten: boolean;
}

export interface PortfolioPositionUpsertRequest {
  symbol: string;
  quantity: number;
  avg_cost: number;
  currency?: string;
  market?: PortfolioMarket;
}

export interface PortfolioPositionUpsertResponse {
  account_id: number;
  symbol: string;
  market: string;
  currency: string;
  quantity: number;
  avg_cost: number;
  overwritten: boolean;
}

export interface PortfolioPositionBatchUpsertResponse {
  account_id: number;
  saved_count: number;
  overwritten_count: number;
  deleted_count?: number;
  items: PortfolioPositionUpsertResponse[];
  available_cash?: number | null;
  available_cash_currency?: string | null;
}

export interface PortfolioScreenshotHoldingItem {
  symbol: string;
  name: string | null;
  market: string;
  quantity: number | null;
  avg_cost: number | null;
  currency: string;
  confidence: "high" | "medium" | "low";
  warning: string | null;
}

export interface PortfolioScreenshotClearedItem {
  symbol: string;
  name: string | null;
  market: string;
}

export interface PortfolioScreenshotParseResponse {
  items: PortfolioScreenshotHoldingItem[];
  cleared_items?: PortfolioScreenshotClearedItem[];
  available_cash?: number | null;
  available_cash_currency?: string | null;
  warnings: string[];
}

export interface PortfolioFxRefreshResponse {
  as_of: string;
  pair_count: number;
  updated_count: number;
  stale_count: number;
  error_count: number;
}

// ================= Analysis & Tasks =================

export interface TaskItem {
  task_id: string;
  stock_code: string;
  stock_name?: string | null;
  report_type?: string | null;
  region?: string | null;
  status: "pending" | "processing" | "completed" | "failed" | "cancelled" | "cancel_requested";
  progress?: number;
  message?: string | null;
  error?: string | null;
  skills?: string[] | null;
  created_at?: string | null;
  completed_at?: string | null;
}

export interface TaskListResponse {
  total: number;
  pending: number;
  processing: number;
  tasks: TaskItem[];
}

export interface TaskAcceptedResponse {
  task_id: string;
  status: string;
  message: string;
}

// ================= History Reports =================

export interface HistoryListItem {
  id: number;
  query_id: string;
  stock_code: string;
  stock_name: string | null;
  report_type: string;
  region?: string | null;
  trend_prediction: string | null;
  analysis_summary: string | null;
  sentiment_score: number | null;
  operation_advice: string | null;
  current_price: number | null;
  change_pct: number | null;
  skills?: string[] | null;
  created_at: string;
}

export interface HistoryListResponse {
  total: number;
  page: number;
  limit: number;
  items: HistoryListItem[];
}

export interface HistoryMarkdownResponse {
  content: string;
}

export interface ReportMeta {
  id?: number | null;
  query_id: string;
  stock_code: string;
  stock_name?: string | null;
  report_type?: string | null;
  created_at?: string | null;
  current_price?: number | null;
  change_pct?: number | null;
  model_used?: string | null;
  skills?: string[] | null;
}

export interface ReportSummary {
  analysis_summary?: string | null;
  operation_advice?: string | null;
  action?: string | null;
  action_label?: string | null;
  trend_prediction?: string | null;
  sentiment_score?: number | null;
  sentiment_label?: string | null;
}

export interface ReportStrategy {
  ideal_buy?: string | null;
  secondary_buy?: string | null;
  stop_loss?: string | null;
  take_profit?: string | null;
}

export interface ReportDetails {
  news_content?: string | null;
  empty_news_disclosure?: string | null;
  raw_result?: Record<string, unknown> | null;
}

export interface AnalysisReportDetail {
  meta: ReportMeta;
  summary: ReportSummary;
  strategy?: ReportStrategy | null;
  details?: ReportDetails | null;
}

export interface NewsIntelItem {
  title: string;
  snippet: string;
  url: string;
}

export interface NewsIntelResponse {
  total: number;
  items: NewsIntelItem[];
}

// ================= Skills / Strategies =================

export interface SkillItem {
  id: string;
  name: string;
  description: string;
}

export interface SkillsResponse {
  skills: SkillItem[];
  default_skill_id?: string;
}

// ================= Backtest =================

export interface BacktestRunRequest {
  code?: string;
  force?: boolean;
  eval_window_days?: number;
  min_age_days?: number;
  limit?: number;
}

export interface BacktestRunResponse {
  processed: number;
  saved: number;
  completed: number;
  insufficient: number;
  errors: number;
  applied_eval_window_days?: number | null;
  message?: string | null;
}

export interface BacktestResultItem {
  analysis_history_id: number;
  code: string;
  stock_name?: string | null;
  analysis_date?: string | null;
  eval_window_days: number;
  eval_status: string;
  operation_advice?: string | null;
  action_label?: string | null;
  trend_prediction?: string | null;
  position_recommendation?: string | null;
  skills?: string[] | null;
  report_type?: string | null;
  start_price?: number | null;
  end_close?: number | null;
  max_high?: number | null;
  min_low?: number | null;
  stock_return_pct?: number | null;
  simulated_return_pct?: number | null;
  direction_correct?: boolean | null;
  outcome?: string | null;
  stop_loss?: number | null;
  take_profit?: number | null;
  hit_stop_loss?: boolean | null;
  hit_take_profit?: boolean | null;
  first_hit?: string | null;
  first_hit_date?: string | null;
  first_hit_trading_days?: number | null;
  simulated_entry_price?: number | null;
  simulated_exit_price?: number | null;
  simulated_exit_reason?: string | null;
}

export interface PendingBacktestItem {
  analysis_history_id: number;
  code: string;
  stock_name?: string | null;
  analysis_date?: string | null;
  eval_window_days: number;
  elapsed_trading_days: number;
  remaining_trading_days: number;
  operation_advice?: string | null;
  action_label?: string | null;
  trend_prediction?: string | null;
  position_recommendation?: string | null;
  report_type?: string | null;
  skills?: string[] | null;
  start_price?: number | null;
  latest_close?: number | null;
  floating_return_pct?: number | null;
}

export interface FrameworkPerformanceItem {
  id: string;
  total_count: number;
  completed_count: number;
  insufficient_count?: number;
  long_count?: number;
  cash_count?: number;
  win_count?: number;
  loss_count?: number;
  neutral_count?: number;
  direction_accuracy_pct?: number | null;
  win_rate_pct?: number | null;
  avg_stock_return_pct?: number | null;
  avg_simulated_return_pct?: number | null;
  excess_return_pct?: number | null;
  avg_long_return_pct?: number | null;
  cash_avoid_count?: number | null;
  cash_avoid_rate_pct?: number | null;
  avg_cash_avoided_pct?: number | null;
  stop_loss_trigger_rate?: number | null;
  take_profit_trigger_rate?: number | null;
}

export interface BacktestResultsResponse {
  total: number;
  page: number;
  limit: number;
  items: BacktestResultItem[];
  pending_items?: PendingBacktestItem[];
}

export interface BacktestPerformanceMetrics {
  scope: string;
  code?: string | null;
  eval_window_days: number;
  total_evaluations: number;
  completed_count: number;
  insufficient_count: number;
  long_count?: number;
  cash_count?: number;
  win_count: number;
  loss_count: number;
  neutral_count: number;
  direction_accuracy_pct?: number | null;
  win_rate_pct?: number | null;
  avg_stock_return_pct?: number | null;
  avg_simulated_return_pct?: number | null;
  excess_return_pct?: number | null;
  avg_long_return_pct?: number | null;
  cash_avoid_count?: number | null;
  cash_avoid_rate_pct?: number | null;
  avg_cash_avoided_pct?: number | null;
  stop_loss_trigger_rate?: number | null;
  take_profit_trigger_rate?: number | null;
  framework_breakdown?: FrameworkPerformanceItem[];
}

// ================= Alerts =================

export type AlertTargetScope =
  | "single_symbol"
  | "watchlist"
  | "portfolio_holdings"
  | "portfolio_account"
  | "market";

export type AlertSeverity = "info" | "warning" | "critical";

export interface AlertRuleCreatePayload {
  name?: string;
  target_scope: AlertTargetScope;
  target: string;
  alert_type: string;
  parameters: Record<string, unknown>;
  severity: AlertSeverity;
  enabled: boolean;
}

export interface AlertRuleItem {
  id: number;
  name: string;
  target_scope: string;
  target: string;
  alert_type: string;
  parameters: Record<string, unknown>;
  severity: string;
  enabled: boolean;
  source: string;
  last_triggered_at?: string | null;
  created_at?: string | null;
}

export interface AlertRuleListResponse {
  items: AlertRuleItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface AlertRuleTestResponse {
  rule_id: number;
  target_scope?: string | null;
  status: "triggered" | "not_triggered" | "evaluation_error";
  triggered: boolean;
  observed_value?: unknown;
  message: string;
  evaluated_count: number;
  triggered_count: number;
}

export interface AlertTriggerItem {
  id: number;
  rule_id?: number | null;
  target: string;
  observed_value?: number | null;
  threshold?: number | null;
  reason?: string | null;
  triggered_at?: string | null;
  status: string;
}

export interface AlertTriggerListResponse {
  items: AlertTriggerItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface AlertNotificationItem {
  id: number;
  trigger_id?: number | null;
  channel: string;
  attempt: number;
  success: boolean;
  error_code?: string | null;
  latency_ms?: number | null;
  diagnostics?: string | null;
  created_at?: string | null;
}

export interface AlertNotificationListResponse {
  items: AlertNotificationItem[];
  total: number;
  page: number;
  page_size: number;
}

// ================= Agent Chat =================

export interface ActiveStockContext {
  stock_code: string;
  stock_name?: string | null;
  canonical_id: string;
  asset_type: string;
}

export interface ChatSessionState {
  selected_skill_ids?: string[] | null;
}

export interface ChatSessionItem {
  session_id: string;
  title: string;
  message_count: number;
  last_active: string | null;
}

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string | null;
}

export interface ChatSessionDetail {
  session_id: string;
  messages: ChatMessageItem[];
  active_stock_context?: ActiveStockContext | null;
  session_state_version?: number;
  session_generation?: string | null;
  session_state?: ChatSessionState | null;
}

export interface ChatReplyResponse {
  success: boolean;
  content: string;
  session_id: string;
  error?: string | null;
  active_stock_context?: ActiveStockContext | null;
  session_state_version?: number;
  session_generation?: string | null;
  session_state?: ChatSessionState | null;
}

export interface ChatStreamEvent {
  type:
    | "accepted"
    | "stage_start"
    | "stage_done"
    | "thinking"
    | "tool_start"
    | "tool_done"
    | "generating"
    | "pipeline_timeout"
    | "pipeline_budget_skipped"
    | "done"
    | "error"
    | string;
  step?: number;
  stage?: string;
  tool?: string;
  display_name?: string;
  message?: string;
  content?: string;
  success?: boolean;
  error?: string | null;
  error_code?: string | null;
  duration?: number;
  total_steps?: number;
  session_id?: string;
  session_generation?: string | null;
  active_stock_context?: ActiveStockContext | null;
  session_state?: ChatSessionState | null;
}

export interface SendChatOptions {
  sessionId?: string;
  sessionGeneration?: string;
  skills?: string[];
  signal?: AbortSignal;
}

// ================= Stock Search =================

export interface StockSearchItem {
  symbol: string;
  canonical_code: string;
  display_code: string;
  name: string;
  market: string;
  currency: string;
  asset_type: string;
}

export interface StockSearchResponse {
  query: string;
  total: number;
  items: StockSearchItem[];
}

export interface StockKLineItem {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number | null;
  amount?: number | null;
  change_percent?: number | null;
}

export interface StockQuoteResponse {
  stock_code: string;
  stock_name?: string | null;
  current_price: number;
  change?: number | null;
  change_percent?: number | null;
  prev_close?: number | null;
  update_time?: string | null;
}

export interface WatchlistMutateResponse {
  stock_codes: string[];
  message?: string;
}

export interface StockHistoryResponse {
  stock_code: string;
  stock_name?: string | null;
  period: string;
  data: StockKLineItem[];
}

// ================= System Config =================

export interface SystemConfigFieldOption {
  value: string;
  label?: string;
}

export interface SystemConfigFieldSchema {
  key: string;
  title: string;
  description?: string | null;
  category: string;
  data_type?: string;
  ui_control?: string;
  is_sensitive?: boolean;
  is_required?: boolean;
  is_editable?: boolean;
  default_value?: string | null;
  options?: Array<string | SystemConfigFieldOption>;
  display_order?: number;
}

export interface SystemConfigCategorySchema {
  category: string;
  title: string;
  description?: string | null;
  display_order?: number;
  fields?: SystemConfigFieldSchema[];
}

export interface SystemConfigSchemaResponse {
  schema_version?: string;
  categories: SystemConfigCategorySchema[];
}

export interface SystemConfigItem {
  key: string;
  value: string;
  raw_value_exists?: boolean;
  is_masked?: boolean;
  schema?: SystemConfigFieldSchema | null;
}

export interface SystemConfigResponse {
  config_version: string;
  mask_token: string;
  llm_yaml_active?: boolean;
  updated_at?: string | null;
  items: SystemConfigItem[];
}

export interface ConfigValidationIssue {
  key: string;
  code: string;
  message: string;
  severity?: string;
}

export interface ValidateSystemConfigResponse {
  valid: boolean;
  issues: ConfigValidationIssue[];
}

export interface SetupStatusCheck {
  key: string;
  title: string;
  category: string;
  required: boolean;
  status: "configured" | "inherited" | "needs_action" | "optional";
  message: string;
  next_step?: string | null;
}

export interface SetupStatusResponse {
  is_complete: boolean;
  ready_for_smoke: boolean;
  required_missing_keys: string[];
  checks: SetupStatusCheck[];
}

export interface SchedulerStatusResponse {
  enabled: boolean;
  running: boolean;
  schedule_times?: string[];
  next_run_at?: string | null;
  last_success_at?: string | null;
  last_error?: string | null;
}

export interface TestLLMChannelPayload {
  name: string;
  protocol: string;
  api_surface?: string;
  base_url?: string;
  api_key?: string;
  models: string[];
  enabled?: boolean;
  timeout_seconds?: number;
  use_saved_secret?: boolean;
}

export interface TestLLMChannelResponse {
  success: boolean;
  message?: string;
  error?: string;
  latency_ms?: number | null;
  resolved_model?: string | null;
}

export interface DiscoverLLMChannelModelsResponse {
  success: boolean;
  models?: string[];
  message?: string;
  error?: string;
}

export interface TestNotificationChannelPayload {
  channel: string;
  items: Array<{ key: string; value: string }>;
  mask_token?: string;
  title?: string;
  content?: string;
  timeout_seconds?: number;
}

export interface TestNotificationChannelResponse {
  success: boolean;
  channel: string;
  message?: string;
  error?: string;
  latency_ms?: number | null;
}

export interface AuthStatusResponse {
  auth_enabled: boolean;
  logged_in: boolean;
  password_set: boolean;
  password_changeable: boolean;
}

// ================= Stock Screening =================

export interface ScreeningStatusResponse {
  enabled: boolean;
  available: boolean;
  engine?: string;
  contract_version?: string | null;
  version?: string | null;
  strategy_count?: number | null;
  reference_project?: string | null;
  reference_revision?: string | null;
  source_health?: Record<string, unknown>;
  diagnostics?: Record<string, string>;
}

export interface ScreeningStrategyItem {
  id: string;
  name?: string;
  title?: string;
  description?: string;
  version?: string;
  category?: string;
  tag?: string;
  tags?: string[];
  analysis_skills?: string[];
  market_scope?: string[];
  market?: string;
  style?: Record<string, unknown>;
  hard_filter_badges?: string[];
}

export interface ScreeningStrategiesResponse {
  enabled: boolean;
  strategies: ScreeningStrategyItem[];
  strategy_count: number;
}

export interface ScreeningExplanationItem {
  code: string;
  text: string;
  source: string;
  quality: string;
  value?: number | null;
}

export interface ScreeningNewsEventItem {
  title?: string;
  snippet?: string;
  url?: string;
  source?: string;
  published_date?: string | null;
}

export interface ScreeningCandidateItem {
  rank: number;
  code: string;
  name: string;
  score?: number | null;
  screen_score?: number | null;
  reason: string;
  risk_summary?: string;
  risk_level?: string;
  risk_flags?: string[];
  llm_score?: number | null;
  llm_confidence?: number | null;
  llm_sector?: string;
  llm_theme?: string;
  llm_tags?: string[];
  llm_thesis?: string;
  llm_catalysts?: string[];
  llm_risks?: string[];
  llm_watch_items?: string[];
  llm_invalidators?: string[];
  llm_style_fit?: string;
  price?: number | null;
  change_pct?: number | null;
  amount?: number | null;
  industry?: string;
  factor_scores?: Record<string, number>;
  post_analysis_summaries?: Record<string, string>;
  post_analysis_tags?: string[];
  why_selected?: ScreeningExplanationItem[];
  why_now?: ScreeningExplanationItem[];
  explanation_quality?: {
    why_selected?: string;
    why_now?: string;
  };
  dsa_context?: {
    enriched?: boolean;
    warnings?: string[];
  };
  dsa_news?: ScreeningNewsEventItem[];
  dsa_events?: ScreeningNewsEventItem[];
  dsa_analysis_summary?: string;
  raw?: Record<string, unknown>;
}

export interface ScreeningScreenResponse {
  enabled: boolean;
  candidates: ScreeningCandidateItem[];
  candidate_count: number;
  run_id?: string;
  strategy?: string;
  strategy_title?: string;
  market?: string;
  snapshot_count?: number | null;
  snapshot_source?: string;
  after_filter_count?: number | null;
  llm_ranked?: boolean | null;
  llm_market_view?: string;
  llm_selection_logic?: string;
  llm_portfolio_risk?: string;
  llm_coverage?: number | null;
  llm_parse_errors?: string[];
  llm_model_used?: string;
  llm_attempted_models?: string[];
  llm_failure_reason?: string;
  ranking_mode?: string;
  warnings?: string[];
  source_errors?: string[];
  dsa_enrichment?: {
    enabled?: boolean;
    max_candidates?: number;
    requested_count?: number;
    enriched_count?: number;
    warnings?: string[];
  };
  portfolio_concentration_notes?: string[];
  result_variant_applied?: boolean;
  result_variant_pool_size?: number;
  result_variant_rotated_slots?: number;
}

export interface ScreeningTaskAccepted {
  task_id: string;
  trace_id?: string | null;
  status: string;
  message: string;
  strategy: string;
  market: string;
  max_results: number;
}

export interface ScreeningTaskStatus {
  task_id: string;
  trace_id?: string | null;
  status: string;
  progress?: number | null;
  message?: string | null;
  error?: string | null;
  result?: ScreeningScreenResponse | null;
}

export interface ScreeningRunSummary {
  run_id: string;
  strategy: string;
  market: string;
  snapshot_source?: string;
  snapshot_count?: number | null;
  after_filter_count?: number | null;
  candidate_count: number;
  llm_ranked?: boolean | null;
  daily_enriched?: boolean | null;
  source_errors?: string[];
  warnings?: string[];
  created_at?: string | null;
}

export interface ScreeningHistoryResponse {
  enabled: boolean;
  runs: ScreeningRunSummary[];
  run_count: number;
}

export interface ScreeningRunDetail extends ScreeningRunSummary {
  enabled: boolean;
  result?: ScreeningScreenResponse;
}

export interface ScreeningHotspotStock {
  code?: string;
  name?: string;
  change_pct?: number | null;
  amount?: number | null;
  turnover_rate?: number | null;
  volume_ratio?: number | null;
  role?: string;
  hot_stock_score?: number | null;
  source?: string;
  source_confidence?: number | null;
  fallback_used?: boolean;
}

export interface ScreeningHotspotRouteItem {
  title: string;
  description: string;
  source?: string;
  event_type?: string;
  date?: string;
  time?: string;
  published_at?: string;
  url?: string;
  search_result?: boolean;
}

export interface ScreeningHotspotItem {
  topic: string;
  name?: string;
  source?: string;
  rank?: number | null;
  change_pct?: number | null;
  heat_score?: number | null;
  trend_score?: number | null;
  persistence_score?: number | null;
  cooling_score?: number | null;
  observations?: number | null;
  state?: string;
  stage?: string;
  sample_stock_count?: number | null;
  leaders?: string[];
  leader_stocks?: ScreeningHotspotStock[];
  quality_status?: string;
  missing_fields?: string[];
  provider_used?: string;
  fallback_used?: boolean;
  cache_used?: boolean;
  cached_at?: string | null;
  source_errors?: string[];
  stale?: boolean;
  stale_age_hours?: number | null;
}

export interface ScreeningHotspotDetail {
  enabled: boolean;
  provider: string;
  topic: string;
  name?: string;
  canonical_topic?: string;
  aliases?: string[];
  summary?: string;
  summary_detail?: Record<string, unknown>;
  route: ScreeningHotspotRouteItem[];
  timeline?: ScreeningHotspotRouteItem[];
  stocks: ScreeningHotspotStock[];
  leader_stocks?: ScreeningHotspotStock[];
  stock_count: number;
  source_errors?: string[];
  quality_status?: string;
  missing_fields?: string[];
  fallback_used?: boolean;
  stale?: boolean;
  stale_age_hours?: number | null;
  cache_used?: boolean;
  cached_at?: string | null;
  news_search_requested?: boolean;
  news_search_status?: string;
}

export interface ScreeningCustomChip {
  id: string;
  label: string;
  kind: "hard_filter" | "board_keyword";
  fields?: Record<string, unknown>;
  keyword?: string | null;
}

export interface ScreeningCustomSpec {
  query: string;
  title: string;
  chips: ScreeningCustomChip[];
  hard_filters: Record<string, unknown>;
  board_keywords: string[];
  factor_weights?: Record<string, number>;
  ranking_hints?: string;
  parse_mode?: string;
  notes?: string[];
}

export interface ScreeningHotspotsResponse {
  enabled: boolean;
  provider: string;
  provider_used?: string;
  fallback_used?: boolean;
  cache_used?: boolean;
  cached_at?: string | null;
  source_errors?: string[];
  stale?: boolean;
  stale_age_hours?: number | null;
  message?: string | null;
  hotspots: ScreeningHotspotItem[];
  hotspot_count: number;
  details?: Record<string, ScreeningHotspotDetail>;
}

export interface ScreeningPromoteWatchlistResponse {
  ok: boolean;
  run_id: string | null;
  added: string[];
  already_present: string[];
  total_watchlist: number;
}

export interface ScreeningAnalyzeTopResponse {
  ok: boolean;
  run_id: string | null;
  submitted: Array<{ code: string; task_id?: string | null; trace_id?: string | null }>;
  duplicates: Array<{ code: string; message?: string }>;
  failed: Array<{ code: string; error?: string }>;
}

// ================= API Surface =================

export const dsaApi = {
  // Health
  health(): Promise<{ status: string; timestamp?: string }> {
    return requestJson("/api/health");
  },

  // Portfolio
  getPortfolioSnapshot(includeRealtime = true): Promise<PortfolioSnapshotResponse> {
    return requestJson(
      `/api/v1/portfolio/snapshot?cost_method=fifo&include_realtime=${includeRealtime ? "true" : "false"}`,
    );
  },

  upsertPosition(payload: PortfolioPositionUpsertRequest): Promise<PortfolioPositionUpsertResponse> {
    return requestJson("/api/v1/portfolio/positions", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  upsertPositionsBatch(
    items: PortfolioPositionUpsertRequest[],
    options?: {
      availableCash?: number | null;
      availableCashCurrency?: string | null;
      deleteSymbols?: string[];
    },
  ): Promise<PortfolioPositionBatchUpsertResponse> {
    return requestJson("/api/v1/portfolio/positions/batch", {
      method: "POST",
      body: JSON.stringify({
        items,
        ...(options?.availableCash != null ? { available_cash: options.availableCash } : {}),
        ...(options?.availableCashCurrency
          ? { available_cash_currency: options.availableCashCurrency }
          : {}),
        ...(options?.deleteSymbols && options.deleteSymbols.length > 0
          ? { delete_symbols: options.deleteSymbols }
          : {}),
      }),
    });
  },

  upsertAvailableCash(
    amount: number,
    currency = "CNY",
  ): Promise<PortfolioAvailableCashUpsertResponse> {
    return requestJson("/api/v1/portfolio/cash", {
      method: "PUT",
      body: JSON.stringify({ amount, currency }),
    });
  },

  deletePosition(symbol: string): Promise<{ deleted: number }> {
    return requestJson(`/api/v1/portfolio/positions/${encodeURIComponent(symbol)}`, {
      method: "DELETE",
    });
  },

  parsePortfolioScreenshot(file: File): Promise<PortfolioScreenshotParseResponse> {
    const formData = new FormData();
    formData.append("file", file);
    return requestJson("/api/v1/portfolio/imports/screenshot/parse", {
      method: "POST",
      body: formData,
    });
  },

  refreshPortfolioFx(): Promise<PortfolioFxRefreshResponse> {
    return requestJson("/api/v1/portfolio/fx/refresh", { method: "POST" });
  },

  analyzePosition(symbol: string, skills?: string[]): Promise<TaskAcceptedResponse> {
    const cleanSkills = (skills || []).filter((s) => s.trim().length > 0);
    return requestJson(`/api/v1/portfolio/positions/${encodeURIComponent(symbol)}/analysis`, {
      method: "POST",
      body: JSON.stringify({
        analysis_phase: "auto",
        force: false,
        ...(cleanSkills.length > 0 ? { skills: cleanSkills } : {}),
      }),
    });
  },

  // Analysis & Tasks
  analyzeStockAsync(
    stockCode: string,
    skills?: string[],
    options?: { forceRefresh?: boolean },
  ): Promise<TaskAcceptedResponse> {
    const cleanSkills = (skills || []).filter((s) => s.trim().length > 0);
    return requestJson("/api/v1/analysis/analyze", {
      method: "POST",
      body: JSON.stringify({
        stock_code: stockCode.trim(),
        report_type: "detailed",
        async_mode: true,
        analysis_phase: "auto",
        ...(options?.forceRefresh ? { force_refresh: true } : {}),
        ...(cleanSkills.length > 0 ? { skills: cleanSkills } : {}),
      }),
    });
  },

  // Skills / Strategies
  getSkills(): Promise<SkillsResponse> {
    return requestJson("/api/v1/agent/skills");
  },

  triggerMarketReview(
    region?: string | null,
  ): Promise<{ task_id?: string; region?: string; message?: string }> {
    const cleanRegion = (region || "").trim().toLowerCase();
    return requestJson("/api/v1/analysis/market-review", {
      method: "POST",
      body: JSON.stringify({
        send_notification: false,
        ...(cleanRegion ? { region: cleanRegion } : {}),
      }),
    });
  },

  getTasks(limit = 10): Promise<TaskListResponse> {
    return requestJson(`/api/v1/analysis/tasks?limit=${limit}`);
  },

  cancelTask(taskId: string): Promise<TaskItem> {
    return requestJson(`/api/v1/analysis/tasks/${encodeURIComponent(taskId)}/cancel`, {
      method: "POST",
    });
  },

  // Reports / History
  getHistory(
    page = 1,
    limit = 100,
    stockCode?: string,
    startDate?: string,
    endDate?: string,
  ): Promise<HistoryListResponse> {
    const params = [`page=${page}`, `limit=${limit}`];
    if (stockCode && stockCode.trim()) {
      params.push(`stock_code=${encodeURIComponent(stockCode.trim())}`);
    }
    if (startDate && startDate.trim()) {
      params.push(`start_date=${encodeURIComponent(startDate.trim())}`);
    }
    if (endDate && endDate.trim()) {
      params.push(`end_date=${encodeURIComponent(endDate.trim())}`);
    }
    return requestJson(`/api/v1/history?${params.join("&")}`);
  },

  getHistoryDetail(recordId: number): Promise<AnalysisReportDetail> {
    return requestJson(`/api/v1/history/${recordId}`);
  },

  getHistoryNews(recordId: number, limit = 20): Promise<NewsIntelResponse> {
    return requestJson(`/api/v1/history/${recordId}/news?limit=${limit}`);
  },

  getHistoryMarkdown(recordId: number): Promise<HistoryMarkdownResponse> {
    return requestJson(`/api/v1/history/${recordId}/markdown`);
  },

  deleteHistoryRecords(recordIds: number[]): Promise<{ deleted: number }> {
    return requestJson("/api/v1/history", {
      method: "DELETE",
      body: JSON.stringify({ record_ids: recordIds }),
    });
  },

  // Backtest
  runBacktest(payload: BacktestRunRequest = {}): Promise<BacktestRunResponse> {
    return requestJson("/api/v1/backtest/run", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getBacktestResults(params: {
    code?: string;
    codes?: string[];
    evalWindowDays?: number;
    evalStatus?: "completed" | "insufficient_data" | "error";
    skill?: string;
    includePending?: boolean;
    page?: number;
    limit?: number;
  } = {}): Promise<BacktestResultsResponse> {
    const query: string[] = [
      `page=${params.page ?? 1}`,
      `limit=${params.limit ?? 20}`,
    ];
    if (params.code && params.code.trim()) {
      query.push(`code=${encodeURIComponent(params.code.trim())}`);
    } else if (params.codes && params.codes.length > 0) {
      const joined = params.codes.map((c) => c.trim()).filter(Boolean).join(",");
      if (joined) {
        query.push(`codes=${encodeURIComponent(joined)}`);
      }
    }
    if (params.evalWindowDays != null) {
      query.push(`eval_window_days=${params.evalWindowDays}`);
    }
    if (params.evalStatus) {
      query.push(`eval_status=${encodeURIComponent(params.evalStatus)}`);
    }
    if (params.skill && params.skill.trim() && params.skill !== "all") {
      query.push(`skill=${encodeURIComponent(params.skill.trim())}`);
    }
    if (params.includePending) {
      query.push("include_pending=true");
    }
    return requestJson(`/api/v1/backtest/results?${query.join("&")}`);
  },

  async getBacktestPerformance(
    code?: string,
    evalWindowDays?: number,
    extra?: { codes?: string[]; skill?: string },
  ): Promise<BacktestPerformanceMetrics | null> {
    const query: string[] = [];
    if (evalWindowDays != null) {
      query.push(`eval_window_days=${evalWindowDays}`);
    }
    if ((!code || !code.trim()) && extra?.codes && extra.codes.length > 0) {
      const joined = extra.codes.map((c) => c.trim()).filter(Boolean).join(",");
      if (joined) {
        query.push(`codes=${encodeURIComponent(joined)}`);
      }
    }
    if (extra?.skill && extra.skill.trim() && extra.skill !== "all") {
      query.push(`skill=${encodeURIComponent(extra.skill.trim())}`);
    }
    const suffix = query.length > 0 ? `?${query.join("&")}` : "";
    const path =
      code && code.trim()
        ? `/api/v1/backtest/performance/${encodeURIComponent(code.trim())}${suffix}`
        : `/api/v1/backtest/performance${suffix}`;
    try {
      return await requestJson<BacktestPerformanceMetrics>(path);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  },

  // Alerts
  listAlertRules(params: {
    enabled?: boolean;
    page?: number;
    pageSize?: number;
  } = {}): Promise<AlertRuleListResponse> {
    const query: string[] = [
      `page=${params.page ?? 1}`,
      `page_size=${params.pageSize ?? 20}`,
    ];
    if (params.enabled !== undefined) {
      query.push(`enabled=${params.enabled ? "true" : "false"}`);
    }
    return requestJson(`/api/v1/alerts/rules?${query.join("&")}`);
  },

  createAlertRule(payload: AlertRuleCreatePayload): Promise<AlertRuleItem> {
    return requestJson("/api/v1/alerts/rules", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteAlertRule(ruleId: number): Promise<{ deleted: number }> {
    return requestJson(`/api/v1/alerts/rules/${ruleId}`, {
      method: "DELETE",
    });
  },

  enableAlertRule(ruleId: number): Promise<AlertRuleItem> {
    return requestJson(`/api/v1/alerts/rules/${ruleId}/enable`, {
      method: "POST",
    });
  },

  disableAlertRule(ruleId: number): Promise<AlertRuleItem> {
    return requestJson(`/api/v1/alerts/rules/${ruleId}/disable`, {
      method: "POST",
    });
  },

  testAlertRule(ruleId: number): Promise<AlertRuleTestResponse> {
    return requestJson(`/api/v1/alerts/rules/${ruleId}/test`, {
      method: "POST",
    });
  },

  listAlertTriggers(page = 1, pageSize = 20): Promise<AlertTriggerListResponse> {
    return requestJson(`/api/v1/alerts/triggers?page=${page}&page_size=${pageSize}`);
  },

  listAlertNotifications(page = 1, pageSize = 20): Promise<AlertNotificationListResponse> {
    return requestJson(`/api/v1/alerts/notifications?page=${page}&page_size=${pageSize}`);
  },

  // Agent Chat
  getChatSessions(limit = 20): Promise<{ sessions: ChatSessionItem[] }> {
    return requestJson(`/api/v1/agent/chat/sessions?limit=${limit}`);
  },

  getChatSessionDetail(sessionId: string): Promise<ChatSessionDetail> {
    return requestJson(`/api/v1/agent/chat/sessions/${encodeURIComponent(sessionId)}`);
  },

  deleteChatSession(sessionId: string): Promise<void> {
    return requestJson(`/api/v1/agent/chat/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    });
  },

  sendChatMessage(
    message: string,
    options?: string | SendChatOptions,
  ): Promise<ChatReplyResponse> {
    const opts: SendChatOptions =
      typeof options === "string" ? { sessionId: options } : options || {};
    const cleanSkills = (opts.skills || []).filter((s) => s.trim().length > 0);
    return requestJson("/api/v1/agent/chat", {
      method: "POST",
      body: JSON.stringify({
        message,
        ...(opts.sessionId ? { session_id: opts.sessionId } : {}),
        ...(opts.sessionGeneration ? { session_generation: opts.sessionGeneration } : {}),
        ...(cleanSkills.length > 0 ? { skills: cleanSkills } : {}),
      }),
    });
  },

  async streamChatMessage(
    message: string,
    options: SendChatOptions,
    onEvent?: (event: ChatStreamEvent) => void,
  ): Promise<ChatReplyResponse> {
    const url = resolveApiUrl("/api/v1/agent/chat/stream");
    const cleanSkills = (options.skills || []).filter((s) => s.trim().length > 0);
    const payload = {
      message,
      ...(options.sessionId ? { session_id: options.sessionId } : {}),
      ...(options.sessionGeneration ? { session_generation: options.sessionGeneration } : {}),
      ...(cleanSkills.length > 0 ? { skills: cleanSkills } : {}),
    };

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(payload),
        ...(options.signal ? { signal: options.signal } : {}),
      });
    } catch (err) {
      if (
        options.signal?.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        throw new ApiError("已终止生成", 0, "aborted");
      }
      const detail = err instanceof Error ? err.message : String(err);
      throw new ApiError(`无法连接后端服务（${url}）：${detail}`, 0, "network_error");
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      let msg = `请求失败（HTTP ${response.status}）`;
      let code = "http_error";
      if (errText) {
        try {
          const parsed = JSON.parse(errText) as Record<string, unknown>;
          const detail = parsed.detail as Record<string, unknown> | string | undefined;
          if (detail && typeof detail === "object" && typeof detail.message === "string") {
            msg = detail.message;
            code = typeof detail.error === "string" ? detail.error : code;
          } else if (typeof detail === "string" && detail.trim()) {
            msg = detail.trim();
          } else if (typeof parsed.message === "string" && parsed.message.trim()) {
            msg = parsed.message.trim();
          }
        } catch {
          msg = errText.trim() || msg;
        }
      }
      throw new ApiError(msg, response.status, code);
    }

    let acceptedSessionId = options.sessionId || "";
    let acceptedGeneration = options.sessionGeneration || null;
    let acceptedStock: ActiveStockContext | null = null;
    let acceptedState: ChatSessionState | null = null;
    let finalReply: ChatReplyResponse | null = null;
    let streamError: ApiError | null = null;

    const processBlock = (rawBlock: string) => {
      const lines = rawBlock.split("\n");
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) return;
      const joined = dataLines.join("\n").trim();
      if (!joined) return;
      let ev: ChatStreamEvent;
      try {
        ev = JSON.parse(joined) as ChatStreamEvent;
      } catch {
        return;
      }
      if (ev.type === "accepted") {
        if (ev.session_id) acceptedSessionId = ev.session_id;
        if (ev.session_generation !== undefined) acceptedGeneration = ev.session_generation;
        if (ev.active_stock_context !== undefined) acceptedStock = ev.active_stock_context;
        if (ev.session_state !== undefined) acceptedState = ev.session_state;
      } else if (ev.type === "done") {
        finalReply = {
          success: ev.success !== false,
          content: ev.content || "",
          session_id: ev.session_id || acceptedSessionId,
          error: ev.error ?? null,
          active_stock_context: ev.active_stock_context ?? acceptedStock,
          session_generation: ev.session_generation ?? acceptedGeneration,
          session_state: ev.session_state ?? acceptedState,
        };
      } else if (ev.type === "error") {
        streamError = new ApiError(
          ev.message || ev.error || "AI 分析失败",
          500,
          ev.error_code || "stream_error",
        );
      }
      onEvent?.(ev);
    };

    const reader = response.body?.getReader?.();
    if (reader) {
      const onAbort = () => {
        void reader.cancel().catch(() => {});
      };
      options.signal?.addEventListener("abort", onAbort, { once: true });
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      try {
        while (true) {
          if (options.signal?.aborted) {
            throw new ApiError("已终止生成", 0, "aborted");
          }
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
          let sepIdx = buffer.indexOf("\n\n");
          while (sepIdx !== -1) {
            const block = buffer.slice(0, sepIdx);
            buffer = buffer.slice(sepIdx + 2);
            processBlock(block);
            sepIdx = buffer.indexOf("\n\n");
          }
        }
        if (options.signal?.aborted) {
          throw new ApiError("已终止生成", 0, "aborted");
        }
        buffer += decoder.decode().replace(/\r\n/g, "\n");
        if (buffer.trim()) {
          for (const block of buffer.split("\n\n")) {
            processBlock(block);
          }
        }
      } catch (err) {
        if (
          options.signal?.aborted ||
          (err instanceof ApiError && err.code === "aborted") ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          throw new ApiError("已终止生成", 0, "aborted");
        }
        throw err;
      } finally {
        options.signal?.removeEventListener("abort", onAbort);
        try {
          reader.releaseLock();
        } catch {
          // Ignore lock release errors.
        }
      }
    } else {
      const fullText = (await response.text()).replace(/\r\n/g, "\n");
      if (options.signal?.aborted) {
        throw new ApiError("已终止生成", 0, "aborted");
      }
      for (const block of fullText.split("\n\n")) {
        processBlock(block);
      }
    }

    if (streamError) {
      throw streamError;
    }
    if (!finalReply) {
      throw new ApiError("对话连接提前结束，未收到完整回复，请重试。", 0, "incomplete_stream");
    }
    return finalReply;
  },

  // Stock Search, Quote, Watchlist & K-Line History
  searchStocks(query: string, limit = 8): Promise<StockSearchResponse> {
    return requestJson(
      `/api/v1/stocks/search?q=${encodeURIComponent(query.trim())}&limit=${limit}`,
    );
  },

  getStockQuote(stockCode: string): Promise<StockQuoteResponse> {
    return requestJson(`/api/v1/stocks/${encodeURIComponent(stockCode.trim())}/quote`);
  },

  addToWatchlist(stockCode: string): Promise<WatchlistMutateResponse> {
    return requestJson("/api/v1/stocks/watchlist/add", {
      method: "POST",
      body: JSON.stringify({ stock_code: stockCode.trim() }),
    });
  },

  removeFromWatchlist(stockCode: string): Promise<WatchlistMutateResponse> {
    return requestJson("/api/v1/stocks/watchlist/remove", {
      method: "POST",
      body: JSON.stringify({ stock_code: stockCode.trim() }),
    });
  },

  getStockHistory(stockCode: string, days = 45): Promise<StockHistoryResponse> {
    return requestJson(
      `/api/v1/stocks/${encodeURIComponent(stockCode.trim())}/history?period=daily&days=${days}`,
    );
  },

  // System Config
  getSystemConfig(includeSchema = true): Promise<SystemConfigResponse> {
    return requestJson(`/api/v1/system/config?include_schema=${includeSchema ? "true" : "false"}`);
  },

  getSystemConfigSchema(): Promise<SystemConfigSchemaResponse> {
    return requestJson("/api/v1/system/config/schema");
  },

  validateSystemConfig(
    items: Array<{ key: string; value: string }>,
  ): Promise<ValidateSystemConfigResponse> {
    return requestJson("/api/v1/system/config/validate", {
      method: "POST",
      body: JSON.stringify({ items }),
    });
  },

  updateSystemConfig(
    configVersion: string,
    items: Array<{ key: string; value: string }>,
    maskToken = "******",
  ): Promise<{ success?: boolean; config_version?: string; applied_count?: number }> {
    return requestJson("/api/v1/system/config", {
      method: "PUT",
      body: JSON.stringify({
        config_version: configVersion,
        mask_token: maskToken,
        reload_now: true,
        items,
      }),
    });
  },

  exportSystemConfig(): Promise<{ content: string; config_version?: string }> {
    return requestJson("/api/v1/system/config/export");
  },

  importSystemConfig(
    configVersion: string,
    content: string,
  ): Promise<{ success?: boolean; config_version?: string; applied_count?: number }> {
    return requestJson("/api/v1/system/config/import", {
      method: "POST",
      body: JSON.stringify({
        config_version: configVersion,
        content,
        reload_now: true,
      }),
    });
  },

  getSetupStatus(): Promise<SetupStatusResponse> {
    return requestJson("/api/v1/system/config/setup/status");
  },

  getSchedulerStatus(): Promise<SchedulerStatusResponse> {
    return requestJson("/api/v1/system/scheduler/status");
  },

  runSchedulerNow(): Promise<{ status?: string; message?: string }> {
    return requestJson("/api/v1/system/scheduler/run-now", {
      method: "POST",
    });
  },

  testLLMChannel(payload: TestLLMChannelPayload): Promise<TestLLMChannelResponse> {
    return requestJson("/api/v1/system/config/llm/test-channel", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  discoverLLMChannelModels(payload: {
    name: string;
    protocol: string;
    base_url?: string;
    api_key?: string;
    models: string[];
    use_saved_secret?: boolean;
  }): Promise<DiscoverLLMChannelModelsResponse> {
    return requestJson("/api/v1/system/config/llm/discover-models", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  testNotificationChannel(
    payload: TestNotificationChannelPayload,
  ): Promise<TestNotificationChannelResponse> {
    return requestJson("/api/v1/system/config/notification/test-channel", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getAuthStatus(): Promise<AuthStatusResponse> {
    return requestJson("/api/v1/auth/status");
  },

  changeAdminPassword(
    currentPassword: string,
    newPassword: string,
    newPasswordConfirm: string,
  ): Promise<{ ok?: boolean; message?: string }> {
    return requestJson("/api/v1/auth/password", {
      method: "POST",
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
        new_password_confirm: newPasswordConfirm,
      }),
    });
  },

  // Stock Screening
  getScreeningStatus(): Promise<ScreeningStatusResponse> {
    return requestJson("/api/v1/screening/status");
  },

  getScreeningStrategies(): Promise<ScreeningStrategiesResponse> {
    return requestJson("/api/v1/screening/strategies");
  },

  parseCustomScreening(payload: {
    query: string;
    market?: string;
  }): Promise<ScreeningCustomSpec> {
    return requestJson("/api/v1/screening/custom-parse", {
      method: "POST",
      body: JSON.stringify({
        query: payload.query,
        market: payload.market || "cn",
      }),
    });
  },

  startScreeningTask(payload: {
    market: string;
    strategy: string;
    maxResults: number;
    variantSeed?: string;
    customSpec?: ScreeningCustomSpec | null;
  }): Promise<ScreeningTaskAccepted> {
    const body: Record<string, unknown> = {
      market: payload.market,
      strategy: payload.strategy,
      max_results: payload.maxResults,
      variant_seed: payload.variantSeed || "",
    };
    if (payload.customSpec) {
      body.custom_spec = payload.customSpec;
    }
    return requestJson("/api/v1/screening/screen/tasks", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  getScreeningTask(taskId: string): Promise<ScreeningTaskStatus> {
    return requestJson(`/api/v1/screening/screen/tasks/${encodeURIComponent(taskId)}`);
  },

  getScreeningHistory(params: {
    limit?: number;
    strategy?: string;
    market?: string;
  } = {}): Promise<ScreeningHistoryResponse> {
    const query: string[] = [`limit=${params.limit ?? 20}`];
    if (params.strategy && params.strategy.trim()) {
      query.push(`strategy=${encodeURIComponent(params.strategy.trim())}`);
    }
    if (params.market && params.market.trim()) {
      query.push(`market=${encodeURIComponent(params.market.trim())}`);
    }
    return requestJson(`/api/v1/screening/history?${query.join("&")}`);
  },

  getScreeningRun(runId: string): Promise<ScreeningRunDetail> {
    return requestJson(`/api/v1/screening/history/${encodeURIComponent(runId)}`);
  },

  getScreeningHotspots(params: {
    provider?: string;
    top?: number;
    refresh?: boolean;
    includeDetails?: boolean;
  } = {}): Promise<ScreeningHotspotsResponse> {
    const query: string[] = [
      `provider=${encodeURIComponent(params.provider || "akshare")}`,
      `top=${params.top ?? 12}`,
      `refresh=${params.refresh ? "true" : "false"}`,
      `include_details=${params.includeDetails ? "true" : "false"}`,
    ];
    return requestJson(`/api/v1/screening/hotspots?${query.join("&")}`);
  },

  getScreeningHotspotDetail(params: {
    topic: string;
    provider?: string;
    refresh?: boolean;
    includeSearch?: boolean;
  }): Promise<ScreeningHotspotDetail> {
    const query: string[] = [
      `provider=${encodeURIComponent(params.provider || "akshare")}`,
      `refresh=${params.refresh ? "true" : "false"}`,
      `include_search=${params.includeSearch ? "true" : "false"}`,
    ];
    return requestJson(
      `/api/v1/screening/hotspots/${encodeURIComponent(params.topic)}?${query.join("&")}`,
    );
  },

  promoteScreeningToWatchlist(
    runId: string,
    topN = 10,
  ): Promise<ScreeningPromoteWatchlistResponse> {
    return requestJson(`/api/v1/screening/runs/${encodeURIComponent(runId)}/promote-watchlist`, {
      method: "POST",
      body: JSON.stringify({ top_n: topN }),
    });
  },

  analyzeScreeningTop(
    runId: string,
    topN = 5,
    reportType: "simple" | "detailed" | "full" | "brief" = "detailed",
  ): Promise<ScreeningAnalyzeTopResponse> {
    return requestJson(`/api/v1/screening/runs/${encodeURIComponent(runId)}/analyze-top`, {
      method: "POST",
      body: JSON.stringify({ top_n: topN, report_type: reportType }),
    });
  },
};
