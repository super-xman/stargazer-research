import { computed, effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import type {
  ScreeningCandidateItem,
  ScreeningExplanationItem,
  ScreeningHotspotDetail,
  ScreeningHotspotRouteItem,
} from "../api/dsa";
import {
  Banner,
  ExpandChevronBadge,
  GoogleButton,
  GoogleCard,
  type GoogleMenuOption,
  GoogleSegmentedTabs,
  GoogleSelectMenu,
  StatusPill,
} from "../components/GooglePrimitives";
import {
  coreSkills,
  findLatestReportForSymbol,
  formatSkillName,
  navigateTo,
  normalizeStockSymbolKey,
  openReportById,
  registerTabRefresh,
  screeningSubTab,
  switchScreeningSubTab,
} from "../state/appStore";
import { HomeScreen } from "./HomeScreen";
import { sendChatMessage, startNewChat } from "../state/chatStore";
import {
  analyzeCurrentRunTopCandidates,
  availableScreeningMarkets,
  clearCustomScreeningStrategy,
  closeScreeningHistoryModal,
  createCandidatePullbackAlert,
  curatedScreeningStrategies,
  currentRunPosthocSummary,
  enableScreeningFeature,
  ensureScreeningInitialized,
  extractCandidateSnapshotMetrics,
  formatDsaEnrichmentSummary,
  formatHistoryStrategyTitle,
  formatHotspotQualityLabel,
  formatHotspotRoleLabel,
  formatHotspotRoleTone,
  formatHotspotRouteDesc,
  formatHotspotRouteTime,
  formatHotspotRouteTitle,
  formatHotspotStageLabel,
  formatHotspotSummaryLine,
  formatProvenanceBadge,
  formatRiskLabel,
  formatRiskTone,
  formatScreeningAmountCn,
  formatScreeningMarketLabel,
  formatScreeningNumber,
  formatScreeningRatioPct,
  getCandidateActionSignal,
  getCandidateReasonText,
  getCandidateSelectionExplanations,
  getCandidateTimingExplanations,
  getHotspotErrorDiagnostics,
  getHotspotMissingLabels,
  getHotspotStrengthMeta,
  getMeaningfulHotspotRoutes,
  getScreenDiagnosticMessages,
  hasActiveCustomStrategy,
  heldSymbolSet,
  historyModalDetail,
  historyModalDetailError,
  historyModalEvaluatingPosthoc,
  historyModalExpandedCode,
  historyModalLoadingDetail,
  historyModalPosthocByCode,
  historyModalPosthocSummary,
  historyModalSelectedRunId,
  intersectedStrategyRules,
  isDisplayedResultOutdated,
  isScreeningReady,
  loadHistoryRunToMain,
  loadHotspotDetailByTopic,
  loadScreeningHistory,
  loadScreeningHotspots,
  MAX_SCREENING_MAX_RESULTS,
  MIN_SCREENING_MAX_RESULTS,
  matchCandidateHotspotResonance,
  openScreeningHistoryModal,
  type PosthocCandidateEval,
  parseCustomScreeningInput,
  promoteCurrentRunToWatchlist,
  refreshCurrentRunPosthoc,
  refreshScreeningAll,
  removeCustomFilterChip,
  resolveRecommendedCoreSkills,
  SCREENING_FACTOR_LABELS,
  screeningAlertedCodes,
  screeningAnalyzingBatch,
  screeningAvailable,
  screeningCandidates,
  screeningCreatingAlertCode,
  screeningCustomInput,
  screeningCustomParseError,
  screeningCustomSpec,
  screeningDisplayedCreatedAt,
  screeningEnabled,
  screeningEnabling,
  screeningError,
  screeningEvaluatingPosthoc,
  screeningExpandedCode,
  screeningHistoryError,
  screeningHistoryModalOpen,
  screeningHistoryRuns,
  screeningHotspotDegradedOpen,
  screeningHotspotDetail,
  screeningHotspotDetailError,
  screeningHotspotError,
  screeningHotspots,
  screeningHotspotsUpdatedAt,
  screeningIsPersistedRestore,
  screeningLoadingHistory,
  screeningLoadingHotspotDetail,
  screeningLoadingHotspots,
  screeningLoadingMatchedHistory,
  screeningMarket,
  screeningMaxResults,
  screeningMeta,
  screeningMutatingWatchlistCode,
  screeningParsingCustom,
  screeningPosthocByCode,
  screeningPromotingWatchlist,
  screeningRunPosthocMap,
  screeningRunning,
  screeningSearchingHotspotNews,
  screeningSelectedStrategies,
  screeningSelectedTopic,
  screeningStatusError,
  screeningStatusState,
  screeningStrategies,
  screeningStrategy,
  screeningStrategyError,
  screeningTaskMessage,
  screeningTaskProgress,
  selectHotspotMomentumScreening,
  selectScreeningHistoryModalRun,
  selectScreeningHotspot,
  setScreeningCustomInputText,
  setScreeningMarketChoice,
  setScreeningMaxResultsChoice,
  submitScreeningRun,
  toggleScreeningStrategyChoice,
  toggleSingleStockWatchlist,
  triggerCandidateDeepAnalysis,
  watchlistSymbolSet,
} from "../state/screeningStore";
import { GA } from "../theme/googleAccount";
import {
  ALL_FRAMEWORKS_OPTION_ID,
  ALL_FRAMEWORKS_OPTION_LABEL,
} from "../utils/multiFrameworkReport";
import { formatShortTime } from "../utils/format";

function changeToneColor(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(val) || val === 0) return GA.textPrimary;
  return val > 0 ? GA.gain : GA.loss;
}

function formatSignedChangePct(val: unknown): string {
  if (val == null || val === "" || Number.isNaN(Number(val))) return "--";
  const num = Number(val);
  if (!Number.isFinite(num)) return "--";
  const sign = num > 0 ? "+" : "";
  return `${sign}${num.toFixed(2)}%`;
}

function getTopFactors(item: ScreeningCandidateItem): Array<[string, number]> {
  return Object.entries(item.factor_scores || {})
    .filter(([, value]) => typeof value === "number" && Number.isFinite(value))
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, 6);
}

function hasLlmInsight(item: ScreeningCandidateItem): boolean {
  return Boolean(
    item.llm_thesis ||
      item.llm_sector ||
      item.llm_theme ||
      item.llm_confidence != null ||
      (item.llm_watch_items && item.llm_watch_items.length > 0) ||
      (item.llm_catalysts && item.llm_catalysts.length > 0),
  );
}

function getHotspotRoutes(detail: ScreeningHotspotDetail): ScreeningHotspotRouteItem[] {
  if (detail.route && detail.route.length > 0) return detail.route;
  return detail.timeline || [];
}

function hasHotspotDegradation(detail: ScreeningHotspotDetail): boolean {
  if ((detail.missing_fields || []).length > 0) return true;
  const q = String(detail.quality_status || "").trim().toLowerCase();
  if (q && q !== "available") return true;
  return (detail.source_errors || []).length > 0;
}

function ProvenanceBox(props: {
  title: string;
  accentColor: string;
  borderColor: string;
  bgColor: string;
  items?: ScreeningExplanationItem[];
  emptyText: string;
}) {
  const list = () => props.items || [];
  return (
    <View
      style={{
        flex: 1,
        minWidth: 220,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: props.borderColor,
        backgroundColor: props.bgColor,
        padding: 12,
        gap: 8,
      }}
    >
      <Text style={{ color: props.accentColor, fontSize: 12, fontWeight: "600" }}>
        {props.title}
      </Text>
      <If
        when={list().length > 0}
        else={
          <Text style={{ color: GA.textSecondary, fontSize: 12, lineHeight: 18 }}>
            {props.emptyText}
          </Text>
        }
      >
        <View style={{ gap: 6 }}>
          <Each of={list()} key={(it, idx) => `${it.code}-${it.source}-${idx}`}>
            {(it) => (
              <View
                style={{
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: GA.divider,
                  backgroundColor: GA.canvas,
                  padding: 9,
                  gap: 4,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <Text style={{ color: GA.textPrimary, fontSize: 12, lineHeight: 18, flex: 1 }}>
                    {it().text}
                  </Text>
                  <StatusPill label={formatProvenanceBadge(it())} />
                </View>
              </View>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}

function CandidateCardRow(props: {
  cand: ScreeningCandidateItem;
  expanded: boolean;
  onToggleExpand: () => void;
  isWide: boolean;
  isFactorFallback: boolean;
  posthoc?: PosthocCandidateEval;
  recommendedSkills: string[];
  testIdPrefix: string;
  onBeforeNavigate?: () => void;
}) {
  const cand = () => props.cand;
  const normKey = () => normalizeStockSymbolKey(cand().code);
  const snapMetrics = () => extractCandidateSnapshotMetrics(cand());
  const factors = () => getTopFactors(cand());
  const selExplanations = () => getCandidateSelectionExplanations(cand());
  const timingExplanations = () => getCandidateTimingExplanations(cand());
  const latestReport = () => findLatestReportForSymbol(cand().code);
  const isHeld = () => heldSymbolSet().has(normKey());
  const inWatchlist = () => watchlistSymbolSet().has(normKey());
  const alertPrice = () => screeningAlertedCodes()[normKey()];
  const resonanceTopic = () =>
    matchCandidateHotspotResonance(cand(), screeningHotspots());
  const riskLbl = () => formatRiskLabel(cand().risk_level);
  const mergedRisks = () => [
    ...(cand().risk_flags || []),
    ...(cand().llm_risks || []),
  ];

  const analyzeOptions = (): GoogleMenuOption[] => {
    const recSkills = props.recommendedSkills;
    const recNames = recSkills.map((id) => formatSkillName(id)).join(" + ");
    const items: GoogleMenuOption[] = [
      {
        id: `__recommended__:${recSkills.join(",")}`,
        label: `推荐策略：${recNames}`,
        checked: true,
      },
    ];
    for (const core of coreSkills()) {
      if (recSkills.length === 1 && core.id === recSkills[0]) continue;
      items.push({
        id: core.id,
        label: core.name,
        checked: false,
      });
    }
    items.push({
      id: ALL_FRAMEWORKS_OPTION_ID,
      label: ALL_FRAMEWORKS_OPTION_LABEL,
      description: "分别运行全部 4 大策略，自动聚合共识、分歧与买点对比",
      checked: false,
      dividerBefore: true,
      bold: true,
    });
    return items;
  };

  const handleAnalyzeSelect = (menuId: string) => {
    if (menuId === ALL_FRAMEWORKS_OPTION_ID) {
      void (async () => {
        for (const core of coreSkills()) {
          await triggerCandidateDeepAnalysis(cand().code, cand().name, [core.id]);
        }
      })();
      return;
    }
    const skills = menuId.startsWith("__recommended__:")
      ? menuId
          .slice("__recommended__:".length)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [menuId];
    void triggerCandidateDeepAnalysis(cand().code, cand().name, skills);
  };

  const handleAskInChat = () => {
    props.onBeforeNavigate?.();
    const label = cand().name ? `${cand().name}（${cand().code}）` : cand().code;
    startNewChat();
    navigateTo("home");
    void sendChatMessage(
      `请结合最新行情、关键支撑阻力位与催化风险，深入评估入选标的 ${label} 当前是否具备介入条件？`,
    );
  };

  return (
    <View
      testID={`${props.testIdPrefix}-row-${cand().code}`}
      onPress={props.onToggleExpand}
      style={{
        borderRadius: GA.radiusInner,
        backgroundColor: GA.canvas,
        borderWidth: 1,
        borderColor: props.expanded ? GA.accent : GA.border,
        padding: 14,
        gap: 10,
        cursor: "pointer",
      }}
      hoverStyle={{
        borderColor: props.expanded ? GA.accent : GA.borderStrong,
      }}
    >
      {/* Row 1: Identity + Status Badges + Score + Expand Chevron */}
      <View
        style={{
          flexDirection: props.isWide ? "row" : "column",
          alignItems: props.isWide ? "center" : "flex-start",
          justifyContent: "space-between",
          gap: 10,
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
          <View
            testID={`${props.testIdPrefix}-rank-${cand().code}`}
            style={{
              minWidth: 28,
              height: 28,
              paddingHorizontal: 6,
              borderRadius: 14,
              backgroundColor: GA.pillActiveBg,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              style={{
                color: GA.pillActiveText,
                fontSize: 12,
                fontWeight: "700",
                fontVariant: "tabular-nums",
              }}
            >
              #{cand().rank}
            </Text>
          </View>

          <Text
            style={{
              color: GA.textPrimary,
              fontSize: 15,
              fontWeight: "600",
            }}
          >
            {cand().name || cand().code}
          </Text>
          <Text
            style={{
              color: GA.textSecondary,
              fontSize: 12,
              fontVariant: "tabular-nums",
            }}
          >
            {cand().code}
          </Text>

          <If when={Boolean(cand().industry)}>
            <StatusPill label={cand().industry!} />
          </If>
          <If when={isHeld()}>
            <StatusPill label="已持仓" tone="loss" />
          </If>
          <If when={Boolean(resonanceTopic())}>
            <StatusPill
              label={`主线共振：${resonanceTopic()}`}
              tone="gain"
            />
          </If>
          <If when={Boolean(riskLbl())}>
            <StatusPill
              label={riskLbl()}
              tone={formatRiskTone(cand().risk_level)}
            />
          </If>
        </View>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
            <Text
              style={{
                color: GA.textPrimary,
                fontSize: 15,
                fontWeight: "600",
                fontVariant: "tabular-nums",
              }}
            >
              {formatScreeningNumber(cand().price)}
            </Text>
            <Text
              style={{
                color: changeToneColor(cand().change_pct),
                fontSize: 13,
                fontWeight: "600",
                fontVariant: "tabular-nums",
              }}
            >
              {formatSignedChangePct(cand().change_pct)}
            </Text>
          </View>

          <StatusPill
            label={
              props.isFactorFallback
                ? `因子分 ${formatScreeningNumber(cand().score)}`
                : `综合分 ${formatScreeningNumber(cand().score)}`
            }
            tone="accent"
          />

          <ExpandChevronBadge
            testID={`${props.testIdPrefix}-caret-${cand().code}`}
            expanded={() => props.expanded}
          />
        </View>
      </View>

      {/* Row 2: Core Reason + Real Financial/Snapshot Anchors + Post-hoc Return */}
      <View style={{ gap: 6 }}>
        <Text
          style={{
            color: GA.textSecondary,
            fontSize: 12,
            lineHeight: 18,
          }}
        >
          {getCandidateReasonText(cand())}
        </Text>

        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 12,
          }}
        >
          <If when={snapMetrics().pe != null}>
            <Text style={{ color: GA.textMuted, fontSize: 12, fontVariant: "tabular-nums" }}>
              PE {formatScreeningNumber(snapMetrics().pe, 1)}
            </Text>
          </If>
          <If when={snapMetrics().pb != null}>
            <Text style={{ color: GA.textMuted, fontSize: 12, fontVariant: "tabular-nums" }}>
              PB {formatScreeningNumber(snapMetrics().pb, 2)}
            </Text>
          </If>
          <If when={snapMetrics().marketCap != null}>
            <Text style={{ color: GA.textMuted, fontSize: 12, fontVariant: "tabular-nums" }}>
              市值 {formatScreeningAmountCn(snapMetrics().marketCap)}
            </Text>
          </If>
          <If when={cand().amount != null}>
            <Text style={{ color: GA.textMuted, fontSize: 12, fontVariant: "tabular-nums" }}>
              成交额 {formatScreeningAmountCn(cand().amount)}
            </Text>
          </If>
          <If when={snapMetrics().turnoverRate != null}>
            <Text style={{ color: GA.textMuted, fontSize: 12, fontVariant: "tabular-nums" }}>
              换手 {formatScreeningNumber(snapMetrics().turnoverRate, 2)}%
            </Text>
          </If>
          <If when={snapMetrics().volumeRatio != null}>
            <Text style={{ color: GA.textMuted, fontSize: 12, fontVariant: "tabular-nums" }}>
              量比 {formatScreeningNumber(snapMetrics().volumeRatio, 2)}
            </Text>
          </If>
          <If when={props.posthoc !== undefined}>
            <Text
              style={{
                color: changeToneColor(props.posthoc!.returnPct),
                fontSize: 12,
                fontWeight: "600",
                fontVariant: "tabular-nums",
              }}
            >
              入选 {formatScreeningNumber(props.posthoc!.entryPrice)} → 最新 {formatScreeningNumber(props.posthoc!.latestPrice)}（累计 {formatSignedChangePct(props.posthoc!.returnPct)}）
            </Text>
          </If>
        </View>
      </View>

      {/* Row 3: Per-Stock Actions (no separate expand/collapse button — card area itself toggles) */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 8,
          paddingTop: 4,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <GoogleButton
            testID={`${props.testIdPrefix}-watchlist-${cand().code}`}
            label={inWatchlist() ? "✓ 已自选" : "+ 加自选"}
            variant={inWatchlist() ? "tonal" : "outlined"}
            compact
            disabled={screeningMutatingWatchlistCode() === cand().code}
            onPress={() =>
              void toggleSingleStockWatchlist(cand().code, cand().name)
            }
          />

          <GoogleButton
            testID={`${props.testIdPrefix}-alert-${cand().code}`}
            label={
              alertPrice() != null
                ? "✓ 已设监控"
                : "+ 设回踩监控"
            }
            variant={alertPrice() != null ? "tonal" : "outlined"}
            compact
            disabled={
              alertPrice() != null ||
              screeningCreatingAlertCode() === cand().code
            }
            onPress={() => void createCandidatePullbackAlert(cand())}
          />

          <If when={latestReport() !== null}>
            <GoogleButton
              testID={`${props.testIdPrefix}-report-${cand().code}`}
              label="最新研报"
              variant="tonal"
              compact
              onPress={() => {
                props.onBeforeNavigate?.();
                openReportById(latestReport()!.id);
              }}
            />
          </If>
        </View>

        <GoogleSelectMenu
          testID={`${props.testIdPrefix}-analyze-menu-${cand().code}`}
          accessibilityLabel={`深度分析 ${cand().name || cand().code}`}
          items={analyzeOptions()}
          onSelect={handleAnalyzeSelect}
          align="end"
          minMenuWidth={240}
          style={{
            height: 32,
            paddingHorizontal: 12,
            borderRadius: GA.radiusPill,
            backgroundColor: GA.surface,
            borderWidth: 1,
            borderColor: GA.borderStrong,
            gap: 4,
          }}
        >
          <Text
            style={{
              color: GA.textPrimary,
              fontSize: 12,
              fontWeight: "500",
            }}
          >
            分析
          </Text>
        </GoogleSelectMenu>
      </View>

      {/* Expanded Human-Readable Evidence & Multi-Factor Detail */}
      <If when={props.expanded}>
        <View
          style={{
            paddingTop: 12,
            borderTopWidth: 1,
            borderColor: GA.divider,
            gap: 14,
          }}
        >
          <View
            style={{
              flexDirection: props.isWide ? "row" : "column",
              gap: 10,
            }}
          >
            <ProvenanceBox
              title="为什么入选（多因子与基本面依据）"
              accentColor={GA.accent}
              borderColor="rgba(168, 199, 250, 0.28)"
              bgColor="rgba(168, 199, 250, 0.06)"
              items={selExplanations()}
              emptyText="满足策略硬过滤条件并通过多因子综合评分。"
            />
            <ProvenanceBox
              title="为什么现在（近期催化与时点信号）"
              accentColor={GA.warning}
              borderColor="rgba(253, 214, 99, 0.28)"
              bgColor="rgba(253, 214, 99, 0.06)"
              items={timingExplanations()}
              emptyText="近期暂无突发性公告或新闻催化，以量价结构观察为主。"
            />
          </View>

          <View
            style={{
              flexDirection: props.isWide ? "row" : "column",
              gap: 14,
            }}
          >
            {/* Left Column: Signal, AI Thesis, Risk */}
            <View style={{ flex: 1, gap: 10 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                    参考动作：
                  </Text>
                  <StatusPill
                    label={getCandidateActionSignal(cand())}
                    tone="accent"
                  />
                </View>
                <GoogleButton
                  testID={`${props.testIdPrefix}-ask-${cand().code}`}
                  label="去问股追问 →"
                  variant="outlined"
                  compact
                  onPress={handleAskInChat}
                />
              </View>

              <If when={Boolean(cand().dsa_analysis_summary)}>
                <View style={{ gap: 3 }}>
                  <Text style={{ color: GA.textSecondary, fontSize: 12, fontWeight: "600" }}>
                    盘面与资金补充
                  </Text>
                  <Text style={{ color: GA.textPrimary, fontSize: 12, lineHeight: 18 }}>
                    {formatDsaEnrichmentSummary(cand().dsa_analysis_summary!)}
                  </Text>
                </View>
              </If>

              <If when={hasLlmInsight(cand())}>
                <View style={{ gap: 3 }}>
                  <Text style={{ color: GA.textSecondary, fontSize: 12, fontWeight: "600" }}>
                    AI 研判摘要
                  </Text>
                  <Text style={{ color: GA.textPrimary, fontSize: 12, lineHeight: 18 }}>
                    {cand().llm_thesis || cand().reason}
                  </Text>
                  <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                    板块 {cand().llm_sector || "--"} · 主题 {cand().llm_theme || "--"} · 把握度 {formatScreeningRatioPct(cand().llm_confidence)}
                  </Text>
                </View>
              </If>

              <View style={{ gap: 3 }}>
                <Text style={{ color: GA.textSecondary, fontSize: 12, fontWeight: "600" }}>
                  风险关注点
                </Text>
                <Text style={{ color: GA.textPrimary, fontSize: 12, lineHeight: 18 }}>
                  {mergedRisks().length > 0 ? mergedRisks().join("、") : "暂无显著异常风险标记"}
                </Text>
                <If when={Boolean(cand().risk_summary)}>
                  <Text style={{ color: GA.textSecondary, fontSize: 12, lineHeight: 18 }}>
                    {cand().risk_summary}
                  </Text>
                </If>
              </View>
            </View>

            {/* Right Column: Factor Scores, Catalysts, News & Events */}
            <View style={{ flex: 1, gap: 10 }}>
              <View style={{ gap: 6 }}>
                <Text style={{ color: GA.textSecondary, fontSize: 12, fontWeight: "600" }}>
                  分项因子得分
                </Text>
                <If
                  when={factors().length > 0}
                  else={
                    <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                      暂无分项因子明细
                    </Text>
                  }
                >
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    <Each of={factors()} key={(f) => f[0]}>
                      {(entry) => (
                        <View
                          style={{
                            minWidth: 92,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            borderRadius: 10,
                            backgroundColor: GA.surface,
                            borderWidth: 1,
                            borderColor: GA.border,
                            gap: 2,
                          }}
                        >
                          <Text style={{ color: GA.textSecondary, fontSize: 11 }}>
                            {SCREENING_FACTOR_LABELS[entry()[0]] || entry()[0]}
                          </Text>
                          <Text
                            style={{
                              color: GA.textPrimary,
                              fontSize: 13,
                              fontWeight: "600",
                              fontVariant: "tabular-nums",
                            }}
                          >
                            {formatScreeningNumber(entry()[1])}
                          </Text>
                        </View>
                      )}
                    </Each>
                  </View>
                </If>
              </View>

              <If
                when={Boolean(
                  cand().llm_catalysts && cand().llm_catalysts!.length > 0,
                )}
              >
                <View style={{ gap: 2 }}>
                  <Text style={{ color: GA.textSecondary, fontSize: 12, fontWeight: "600" }}>
                    潜在催化
                  </Text>
                  <Text style={{ color: GA.textPrimary, fontSize: 12 }}>
                    {(cand().llm_catalysts || []).join("、")}
                  </Text>
                </View>
              </If>

              <If
                when={Boolean(
                  cand().llm_watch_items && cand().llm_watch_items!.length > 0,
                )}
              >
                <View style={{ gap: 2 }}>
                  <Text style={{ color: GA.textSecondary, fontSize: 12, fontWeight: "600" }}>
                    跟踪验证项
                  </Text>
                  <Text style={{ color: GA.textPrimary, fontSize: 12 }}>
                    {(cand().llm_watch_items || []).join("、")}
                  </Text>
                </View>
              </If>

              <If
                when={
                  (cand().dsa_news || []).length > 0 ||
                  (cand().dsa_events || []).length > 0
                }
              >
                <View style={{ gap: 4 }}>
                  <Text style={{ color: GA.textSecondary, fontSize: 12, fontWeight: "600" }}>
                    近期资讯与公告
                  </Text>
                  <Each
                    of={(cand().dsa_news || []).slice(0, 3)}
                    key={(n, i) => `news-${i}-${n.title || ""}`}
                  >
                    {(n) => (
                      <Text style={{ color: GA.textPrimary, fontSize: 12, lineHeight: 18 }}>
                        · [新闻] {n().title || n().snippet || "--"}
                      </Text>
                    )}
                  </Each>
                  <Each
                    of={(cand().dsa_events || []).slice(0, 3)}
                    key={(ev, i) => `ev-${i}-${ev.title || ""}`}
                  >
                    {(ev) => (
                      <Text style={{ color: GA.textPrimary, fontSize: 12, lineHeight: 18 }}>
                        · [公告] {ev().title || ev().snippet || "--"}
                      </Text>
                    )}
                  </Each>
                </View>
              </If>
            </View>
          </View>
        </View>
      </If>
    </View>
  );
}

export function ScreeningScreen() {
  const isWide = () => windowSize().width >= 840;

  registerTabRefresh("screening", () => refreshScreeningAll(false));
  effect(() => {
    if (screeningSubTab() === "screening") {
      void ensureScreeningInitialized();
    }
  });

  const statusPillMeta = computed<{
    label: string;
    tone: "neutral" | "loss" | "warning" | "gain";
  }>(() => {
    const st = screeningStatusState();
    if (st === "loading" || st === "idle") {
      return { label: "正在连接选股引擎", tone: "neutral" };
    }
    if (st === "error") {
      return { label: "服务连接异常", tone: "gain" };
    }
    if (!screeningEnabled()) {
      return { label: "选股未开启", tone: "warning" };
    }
    if (!screeningAvailable()) {
      return { label: "引擎不可用", tone: "gain" };
    }
    return {
      label: `${formatScreeningMarketLabel(screeningMarket())} · 已就绪`,
      tone: "loss",
    };
  });

  const hasMultipleMarkets = computed<boolean>(
    () => availableScreeningMarkets().length > 1,
  );

  const marketMenuOptions = computed<GoogleMenuOption[]>(() =>
    availableScreeningMarkets().map((m) => ({
      id: m.id,
      label: m.label,
      checked: screeningMarket() === m.id,
    })),
  );

  const countDraft = signal<string>(String(screeningMaxResults()));
  const countEditing = signal<boolean>(false);
  effect(() => {
    const val = screeningMaxResults();
    if (!countEditing()) {
      countDraft.set(String(val));
    }
  });

  const commitCountDraft = (rawText?: string) => {
    const raw = (rawText ?? countDraft()).trim();
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) {
      setScreeningMaxResultsChoice(parsed);
    }
    countEditing.set(false);
    countDraft.set(String(screeningMaxResults()));
  };

  const strategyModePill = computed<{
    label: string;
    tone: "accent" | "neutral";
  }>(() => {
    const n = screeningSelectedStrategies().length;
    const hasCustom = hasActiveCustomStrategy();
    if (n === 0 && !hasCustom) {
      return { label: "未选策略", tone: "neutral" };
    }
    if (n > 0 && hasCustom) {
      return { label: `已选 ${n} 项 + 自定义 · 条件取交集`, tone: "accent" };
    }
    if (n === 0 && hasCustom) {
      return { label: "纯自定义策略", tone: "accent" };
    }
    if (n > 1) {
      return { label: `已选 ${n} 项 · 条件取交集`, tone: "accent" };
    }
    return { label: "可多选交集", tone: "neutral" };
  });

  const staticFilterBadges = computed<string[]>(() => {
    const rules = intersectedStrategyRules();
    const customLabelSet = new Set(rules.customChips.map((c) => c.label));
    return rules.badges.filter((b) => !customLabelSet.has(b));
  });

  const currentStrategyLabel = computed<string>(() => {
    const meta = screeningMeta();
    if (
      meta?.strategy_title &&
      (meta.strategy === "custom" || meta.strategy?.includes("custom"))
    ) {
      return meta.strategy_title;
    }
    return formatHistoryStrategyTitle(
      meta?.strategy || screeningStrategy(),
      screeningStrategies(),
    );
  });

  const recommendedCoreSkills = computed<string[]>(() =>
    resolveRecommendedCoreSkills(screeningMeta()?.strategy || screeningStrategy()),
  );

  const diagnosticMessages = computed<string[]>(() =>
    getScreenDiagnosticMessages(screeningMeta()),
  );

  const isFactorFallback = computed<boolean>(() => {
    const meta = screeningMeta();
    return Boolean(
      meta && (meta.ranking_mode === "factor" || meta.llm_ranked === false),
    );
  });

  const hasGlobalAiVerdict = computed<boolean>(() => {
    const m = screeningMeta();
    if (!m) return false;
    return Boolean(
      (m.llm_market_view && m.llm_market_view.trim()) ||
        (m.llm_selection_logic && m.llm_selection_logic.trim()) ||
        (m.llm_portfolio_risk && m.llm_portfolio_risk.trim()) ||
        (m.portfolio_concentration_notes && m.portfolio_concentration_notes.length > 0),
    );
  });

  const funnelLineText = computed<string>(() => {
    const m = screeningMeta();
    if (!m) return "";
    const parts: string[] = [];
    if (m.snapshot_count != null) {
      parts.push(`全市场 ${m.snapshot_count} 只`);
    }
    if (m.after_filter_count != null) {
      parts.push(`硬过滤命中 ${m.after_filter_count} 只`);
    }
    const rankTag = m.llm_ranked
      ? `AI 重排精选 ${m.candidate_count ?? screeningCandidates().length} 只`
      : `多因子精选 ${m.candidate_count ?? screeningCandidates().length} 只`;
    parts.push(rankTag);
    return parts.join(" → ");
  });

  const resultStatusMeta = computed<{
    pillLabel: string;
    pillTone: "accent" | "loss" | "warning" | "neutral";
    summaryText: string;
  }>(() => {
    if (screeningRunning()) {
      return {
        pillLabel: "正在选股",
        pillTone: "accent",
        summaryText: `${screeningTaskMessage() || "正在执行全市场筛选与评分"} · ${Math.min(99, Math.max(0, screeningTaskProgress()))}%`,
      };
    }
    const timeText = screeningDisplayedCreatedAt()
      ? formatShortTime(screeningDisplayedCreatedAt())
      : "";
    const timeSuffix = timeText && timeText !== "--" ? ` (${timeText})` : "";
    if (isDisplayedResultOutdated()) {
      return {
        pillLabel: "条件已变更 · 待重跑",
        pillTone: "warning",
        summaryText: `当前展示「${currentStrategyLabel()}」${timeSuffix}结果 · 点击「运行选股」按新条件更新`,
      };
    }
    if (screeningIsPersistedRestore()) {
      return {
        pillLabel: `上次选股${timeSuffix}`,
        pillTone: "neutral",
        summaryText: `${currentStrategyLabel()} · ${funnelLineText()}`,
      };
    }
    return {
      pillLabel: "选股完成",
      pillTone: "loss",
      summaryText: `${currentStrategyLabel()} · ${funnelLineText()}`,
    };
  });

  const selectedHotspotObj = computed(() =>
    screeningHotspots().find((h) => h.topic === screeningSelectedTopic()),
  );

  const modalCandidates = computed<ScreeningCandidateItem[]>(
    () => historyModalDetail()?.candidates || [],
  );

  const modalIsFactorFallback = computed<boolean>(() => {
    const meta = historyModalDetail();
    return Boolean(
      meta && (meta.ranking_mode === "factor" || meta.llm_ranked === false),
    );
  });

  const modalRecommendedSkills = computed<string[]>(() =>
    resolveRecommendedCoreSkills(historyModalDetail()?.strategy),
  );

  const historyButtonLabel = computed<string>(() => {
    const n = screeningHistoryRuns().length;
    return n > 0 ? `历史选股 (${n})` : "历史选股";
  });

  const draftStrategyLabel = computed<string>(() => {
    const expr = screeningStrategy().trim();
    if (!expr) return "";
    if (expr === "custom" && screeningCustomSpec()?.title) {
      return screeningCustomSpec()!.title!;
    }
    return formatHistoryStrategyTitle(expr, screeningStrategies());
  });

  const matchedHistoryRun = computed(() => {
    const expr = screeningStrategy().trim();
    if (!expr || expr.includes("custom")) return null;
    const mkt = screeningMarket();
    return (
      screeningHistoryRuns().find(
        (r) => r.strategy === expr && (!r.market || r.market === mkt),
      ) || null
    );
  });

  const recentHistoryQuickRuns = computed(() =>
    screeningHistoryRuns().slice(0, 4),
  );

  const renderSubTabBar = () => (
    <GoogleSegmentedTabs
      testID="screening-subtab-bar"
      activeId={screeningSubTab()}
      onSelect={(id) => switchScreeningSubTab(id)}
      items={[
        { id: "chat", label: "问股", testID: "screening-subtab-chat" },
        { id: "screening", label: "智能选股", testID: "screening-subtab-screening" },
      ]}
    />
  );

  return (
    <If
      when={screeningSubTab() === "chat"}
      else={
        <View style={{ gap: 18 }}>
          {/* Sub-Tab Switcher Header + History Modal Trigger */}
          <View
            style={{
              flexDirection: isWide() ? "row" : "column",
              alignItems: isWide() ? "center" : "flex-start",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            {renderSubTabBar()}

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <GoogleButton
            testID="screening-open-history-btn"
            label={historyButtonLabel()}
            variant="outlined"
            compact
            disabled={!isScreeningReady()}
            onPress={() => void openScreeningHistoryModal()}
          />
          <StatusPill
            label={statusPillMeta().label}
            tone={statusPillMeta().tone}
          />
        </View>
      </View>

      {/* Error / Fallback Enable Callouts */}
      <If when={screeningStatusState() === "error"}>
        <GoogleCard
          title="选股状态加载失败"
          subtitle={screeningStatusError() || "无法确认选股服务状态，请检查后端连接后重试。"}
          right={
            <GoogleButton
              label="重试"
              variant="filled"
              compact
              onPress={() => void refreshScreeningAll(true)}
            />
          }
        />
      </If>

      <If when={screeningStatusState() === "ready" && !screeningEnabled()}>
        <GoogleCard
          testID="screening-disabled-card"
          title="选股未开启"
          right={
            <GoogleButton
              testID="screening-enable-btn"
              label={screeningEnabling() ? "开启中..." : "开启选股"}
              variant="filled"
              disabled={screeningEnabling()}
              onPress={() => void enableScreeningFeature()}
            />
          }
        />
      </If>

      <If
        when={
          screeningStatusState() === "ready" &&
          screeningEnabled() &&
          !screeningAvailable()
        }
      >
        <Banner
          tone="warning"
          text="选股引擎暂不可用：请检查策略配置与基础行情依赖后刷新重试。"
        />
      </If>

      <If when={Boolean(screeningError())}>
        <Banner
          tone="error"
          text={screeningError()}
          onDismiss={() => screeningError.set("")}
        />
      </If>

      <If when={Boolean(screeningStrategyError())}>
        <Banner tone="warning" text={screeningStrategyError()} />
      </If>

      {/* Card 1: Today's Mainline Hotspot Radar (no unnecessary small-print subtitle) */}
      <GoogleCard
        padding={16}
        title="今日主线雷达"
        right={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <If when={Boolean(screeningHotspotsUpdatedAt())}>
              <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                更新于 {formatShortTime(screeningHotspotsUpdatedAt())}
              </Text>
            </If>
            <GoogleButton
              testID="screening-refresh-hotspots-btn"
              label={screeningLoadingHotspots() ? "同步中..." : "刷新主线"}
              variant="ghost"
              compact
              disabled={!isScreeningReady() || screeningLoadingHotspots()}
              onPress={() => void loadScreeningHotspots(true)}
            />
          </View>
        }
      >
        <View style={{ gap: 12 }}>
          <If when={Boolean(screeningHotspotError())}>
            <Banner tone="warning" text={screeningHotspotError()} />
          </If>

          <If
            when={screeningHotspots().length > 0}
            else={
              <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                {screeningLoadingHotspots()
                  ? "正在同步今日活跃主线..."
                  : "暂无缓存主线，可点击右上角「刷新主线」拉取。"}
              </Text>
            }
          >
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Each
                of={screeningHotspots()}
                key={(item, idx) => `${item.topic}-${idx}`}
              >
                {(item, idx) => {
                  const selected = () =>
                    screeningSelectedTopic() === item().topic;
                  const strength = () => getHotspotStrengthMeta(item(), idx());
                  return (
                    <Button
                      testID={`screening-hotspot-card-${item().topic}`}
                      onPress={() => selectScreeningHotspot(item().topic)}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        borderRadius: 14,
                        backgroundColor: selected() ? GA.pillActiveBg : GA.canvas,
                        borderWidth: 1,
                        borderColor: selected() ? GA.accent : GA.border,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        cursor: "pointer",
                      }}
                      hoverStyle={{
                        backgroundColor: selected() ? "#0a5788" : GA.surfaceElevated,
                      }}
                    >
                      <Text
                        style={{
                          color: idx() < 3 ? GA.warning : GA.textMuted,
                          fontSize: 11,
                          fontWeight: "700",
                        }}
                      >
                        #{idx() + 1}
                      </Text>
                      <Text
                        style={{
                          color: GA.textPrimary,
                          fontSize: 13,
                          fontWeight: "600",
                        }}
                      >
                        {item().name || item().topic}
                      </Text>
                      <Text
                        style={{
                          color: changeToneColor(item().change_pct),
                          fontSize: 12,
                          fontWeight: "600",
                          fontVariant: "tabular-nums",
                        }}
                      >
                        {formatSignedChangePct(item().change_pct)}
                      </Text>
                      <StatusPill
                        label={`${strength().label} ${formatScreeningNumber(item().heat_score, 0)}`}
                        tone={strength().tone}
                      />
                      <ExpandChevronBadge
                        size={16}
                        expanded={() => selected()}
                      />
                    </Button>
                  );
                }}
              </Each>
            </View>
          </If>

          {/* Inline Expanded Hotspot Detail */}
          <If when={Boolean(screeningSelectedTopic())}>
            <View
              testID="screening-hotspot-detail-panel"
              style={{
                borderRadius: GA.radiusInner,
                backgroundColor: GA.canvas,
                borderWidth: 1,
                borderColor: GA.border,
                padding: 14,
                gap: 12,
              }}
            >
              {/* Crisp Header: Topic + Live Board Change + Inline Quiet Meta (Left) | 2 Compact Actions (Right) */}
              <View
                style={{
                  flexDirection: isWide() ? "row" : "column",
                  alignItems: isWide() ? "center" : "flex-start",
                  justifyContent: "space-between",
                  gap: 10,
                  paddingBottom: 10,
                  borderBottomWidth: 1,
                  borderColor: GA.divider,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap", flex: 1 }}>
                  <Text style={{ color: GA.textPrimary, fontSize: 15, fontWeight: "600" }}>
                    {screeningHotspotDetail()?.name || screeningSelectedTopic()}
                  </Text>
                  <If when={selectedHotspotObj()?.change_pct != null}>
                    <Text
                      style={{
                        color: changeToneColor(selectedHotspotObj()?.change_pct),
                        fontSize: 13.5,
                        fontWeight: "600",
                        fontVariant: "tabular-nums",
                      }}
                    >
                      {formatSignedChangePct(selectedHotspotObj()?.change_pct)}
                    </Text>
                  </If>
                  <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                    {(() => {
                      const d = screeningHotspotDetail();
                      const hs = selectedHotspotObj();
                      if (!d) {
                        return screeningLoadingHotspotDetail()
                          ? "正在加载核心概念股与行情..."
                          : "点击查看题材概念股";
                      }
                      const sd = d.summary_detail || {};
                      const heat = hs?.heat_score ?? sd.heat_score ?? sd.heatScore;
                      const stage = formatHotspotStageLabel(
                        hs?.stage ?? hs?.state ?? sd.stage,
                      );
                      const count = (d.stocks || []).length || d.stock_count || 0;
                      const parts: string[] = [];
                      if (heat != null && !Number.isNaN(Number(heat))) {
                        parts.push(`热度 ${formatScreeningNumber(heat, 1)}`);
                      }
                      if (stage) parts.push(stage);
                      if (count > 0) parts.push(`${count} 只成分股`);
                      return parts.join(" · ") || formatHotspotSummaryLine(d, hs);
                    })()}
                  </Text>
                  <If
                    when={
                      Boolean(screeningHotspotDetail()?.stale) ||
                      screeningHotspotDetail()?.quality_status === "stale"
                    }
                  >
                    <StatusPill
                      label={formatHotspotQualityLabel(screeningHotspotDetail()!.quality_status)}
                      tone="warning"
                    />
                  </If>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <GoogleButton
                    testID="screening-search-hotspot-news-btn"
                    label={
                      screeningSearchingHotspotNews() ? "搜索中..." : "搜索最新催化"
                    }
                    variant="outlined"
                    compact
                    disabled={
                      screeningLoadingHotspotDetail() ||
                      screeningSearchingHotspotNews()
                    }
                    onPress={() =>
                      void loadHotspotDetailByTopic(
                        screeningSelectedTopic()!,
                        { includeSearch: true },
                      )
                    }
                    style={{ height: 30, borderRadius: 8, paddingHorizontal: 12 }}
                  />
                  <GoogleButton
                    testID="screening-hotspot-momentum-run-btn"
                    label="按强势主线选股"
                    variant="tonal"
                    compact
                    disabled={!isScreeningReady() || screeningRunning()}
                    onPress={selectHotspotMomentumScreening}
                    style={{ height: 30, borderRadius: 8, paddingHorizontal: 12 }}
                  />
                </View>
              </View>

              <If when={Boolean(screeningHotspotDetailError())}>
                <Banner tone="warning" text={screeningHotspotDetailError()} />
              </If>

              <If
                when={Boolean(
                  screeningHotspotDetail() &&
                    hasHotspotDegradation(screeningHotspotDetail()!),
                )}
              >
                <View
                  style={{
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: "rgba(253, 214, 99, 0.35)",
                    backgroundColor: GA.warningBg,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    gap: 6,
                  }}
                >
                  <Button
                    onPress={() =>
                      screeningHotspotDegradedOpen.set(
                        !screeningHotspotDegradedOpen(),
                      )
                    }
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: GA.warning, fontSize: 12, fontWeight: "500" }}>
                      部分明细降级，点击{screeningHotspotDegradedOpen() ? "收起" : "查看原因"}
                    </Text>
                    <ExpandChevronBadge
                      size={16}
                      tone="warning"
                      expanded={() => screeningHotspotDegradedOpen()}
                    />
                  </Button>
                  <If when={screeningHotspotDegradedOpen()}>
                    <View style={{ gap: 3 }}>
                      <If
                        when={
                          getHotspotMissingLabels(
                            screeningHotspotDetail()!.missing_fields,
                          ).length > 0
                        }
                      >
                        <Text style={{ color: GA.warning, fontSize: 11 }}>
                          暂缺：{getHotspotMissingLabels(screeningHotspotDetail()!.missing_fields).join("、")}
                        </Text>
                      </If>
                      <Each
                        of={getHotspotErrorDiagnostics(
                          screeningHotspotDetail()!.source_errors,
                        )}
                        key={(m, i) => `${i}-${m}`}
                      >
                        {(msg) => (
                          <Text style={{ color: GA.warning, fontSize: 11 }}>
                            · {msg()}
                          </Text>
                        )}
                      </Each>
                    </View>
                  </If>
                </View>
              </If>

              <If when={screeningHotspotDetail() !== null}>
                <View style={{ gap: 14 }}>
                  {/* Catalyst / News Timeline — only shown when real catalyst events exist (no duplicate summary filler) */}
                  <If when={getMeaningfulHotspotRoutes(screeningHotspotDetail()).length > 0}>
                    <View style={{ gap: 6 }}>
                      <Text style={{ color: GA.textMuted, fontSize: 11.5, fontWeight: "500" }}>
                        催化与发酵
                      </Text>
                      <View
                        style={{
                          borderRadius: 10,
                          backgroundColor: GA.surface,
                          borderWidth: 1,
                          borderColor: GA.divider,
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                        }}
                      >
                        <Each
                          of={getMeaningfulHotspotRoutes(screeningHotspotDetail())}
                          key={(r, i) => `${i}-${r.title}`}
                        >
                          {(route, rIdx) => (
                            <View
                              style={{
                                flexDirection: isWide() ? "row" : "column",
                                alignItems: isWide() ? "baseline" : "flex-start",
                                gap: isWide() ? 10 : 3,
                                paddingVertical: 6,
                                borderTopWidth: rIdx() > 0 ? 1 : 0,
                                borderColor: GA.divider,
                              }}
                            >
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
                                <Text style={{ color: GA.warning, fontSize: 11, fontWeight: "600", fontVariant: "tabular-nums" }}>
                                  {formatHotspotRouteTime(route())}
                                </Text>
                                <Text style={{ color: GA.textPrimary, fontSize: 12, fontWeight: "600" }}>
                                  {formatHotspotRouteTitle(route().title)}
                                </Text>
                              </View>
                              <Text style={{ color: GA.textSecondary, fontSize: 12, lineHeight: 18, flex: 1 }}>
                                {formatHotspotRouteDesc(route().description)}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                    </View>
                  </If>

                  {/* Full-Width Responsive Core Constituent Stocks Grid */}
                  <View style={{ gap: 8 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <Text style={{ color: GA.textMuted, fontSize: 11.5, fontWeight: "500" }}>
                        核心概念股
                      </Text>
                      <If when={screeningLoadingHotspotDetail()}>
                        <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                          正在同步实时成分股...
                        </Text>
                      </If>
                    </View>
                    <If
                      when={(screeningHotspotDetail()!.stocks || []).length > 0}
                      else={
                        <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                          {screeningLoadingHotspotDetail()
                            ? "正在获取概念股实时涨跌与资金流..."
                            : "暂无概念股明细"}
                        </Text>
                      }
                    >
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                        <Each
                          of={(screeningHotspotDetail()!.stocks || []).slice(0, 9)}
                          key={(st, i) => `${st.code || st.name || i}`}
                        >
                          {(stock) => {
                            const isHeld = () =>
                              Boolean(
                                stock().code &&
                                  heldSymbolSet().has(normalizeStockSymbolKey(stock().code)),
                              );
                            const roleLabel = () => formatHotspotRoleLabel(stock().role);
                            const roleTone = () => formatHotspotRoleTone(stock().role);
                            const metricSubtext = () => {
                              const parts: string[] = [];
                              if (stock().amount != null && Number(stock().amount) > 0) {
                                parts.push(`成交 ${formatScreeningAmountCn(stock().amount)}`);
                              }
                              if (
                                stock().turnover_rate != null &&
                                Number.isFinite(Number(stock().turnover_rate)) &&
                                Number(stock().turnover_rate) > 0
                              ) {
                                parts.push(`换手 ${formatScreeningNumber(stock().turnover_rate, 1)}%`);
                              }
                              if (
                                parts.length === 0 &&
                                stock().hot_stock_score != null &&
                                Number(stock().hot_stock_score) > 0
                              ) {
                                parts.push(`热度 ${formatScreeningNumber(stock().hot_stock_score, 0)}`);
                              }
                              return parts.join(" · ");
                            };

                            return (
                              <View
                                style={{
                                  width: isWide() ? "32.4%" : "100%",
                                  minWidth: isWide() ? 220 : undefined,
                                  borderRadius: 10,
                                  backgroundColor: GA.surface,
                                  borderWidth: 1,
                                  borderColor: GA.divider,
                                  paddingHorizontal: 12,
                                  paddingVertical: 10,
                                  gap: 8,
                                }}
                              >
                                <View
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 6,
                                  }}
                                >
                                  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, flex: 1, flexWrap: "wrap" }}>
                                    <Text
                                      style={{
                                        color: GA.textPrimary,
                                        fontSize: 13.5,
                                        fontWeight: "600",
                                        numberOfLines: 1,
                                      }}
                                    >
                                      {stock().name || stock().code || "--"}
                                    </Text>
                                    <Text style={{ color: GA.textMuted, fontSize: 11.5, fontVariant: "tabular-nums" }}>
                                      {stock().code || "--"}
                                    </Text>
                                    <If when={isHeld()}>
                                      <StatusPill label="已持仓" tone="accent" />
                                    </If>
                                  </View>
                                  <StatusPill
                                    label={roleLabel()}
                                    tone={roleTone()}
                                  />
                                </View>

                                <View
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 8,
                                  }}
                                >
                                  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, flex: 1, flexWrap: "wrap" }}>
                                    <Text
                                      style={{
                                        color: changeToneColor(stock().change_pct),
                                        fontSize: 13.5,
                                        fontWeight: "600",
                                        fontVariant: "tabular-nums",
                                      }}
                                    >
                                      {formatSignedChangePct(stock().change_pct)}
                                    </Text>
                                    <If when={Boolean(metricSubtext())}>
                                      <Text
                                        style={{
                                          color: GA.textSecondary,
                                          fontSize: 11.5,
                                          fontVariant: "tabular-nums",
                                        }}
                                      >
                                        {metricSubtext()}
                                      </Text>
                                    </If>
                                  </View>
                                  <If when={Boolean(stock().code)}>
                                    <Button
                                      testID={`screening-hotspot-analyze-${stock().code}`}
                                      onPress={() =>
                                        void triggerCandidateDeepAnalysis(
                                          stock().code!,
                                          stock().name || stock().code,
                                          ["hot_theme"],
                                        )
                                      }
                                      style={{
                                        height: 24,
                                        paddingHorizontal: 9,
                                        borderRadius: 6,
                                        backgroundColor: "transparent",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        cursor: "pointer",
                                      }}
                                      hoverStyle={{
                                        backgroundColor: "rgba(168, 199, 250, 0.14)",
                                      }}
                                    >
                                      <Text style={{ color: GA.accent, fontSize: 12, fontWeight: "500" }}>
                                        分析
                                      </Text>
                                    </Button>
                                  </If>
                                </View>
                              </View>
                            );
                          }}
                        </Each>
                      </View>
                    </If>
                  </View>
                </View>
              </If>
            </View>
          </If>
        </View>
      </GoogleCard>

      {/* Card 2: Multi-Select Screening Strategies + Natural-Language Custom Filter */}
      <GoogleCard
        title="选股策略"
        right={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <StatusPill
              label={strategyModePill().label}
              tone={strategyModePill().tone}
            />
            <If when={hasMultipleMarkets()}>
              <GoogleSelectMenu
                testID="screening-market-menu"
                accessibilityLabel="选择选股市场"
                items={marketMenuOptions()}
                onSelect={(id) => setScreeningMarketChoice(id)}
                disabled={!isScreeningReady() || screeningRunning()}
                minMenuWidth={140}
                style={{
                  height: 32,
                  paddingHorizontal: 12,
                  borderRadius: GA.radiusPill,
                  backgroundColor: GA.canvas,
                  borderWidth: 1,
                  borderColor: GA.border,
                  gap: 6,
                }}
              >
                <Text style={{ color: GA.textPrimary, fontSize: 12 }}>
                  {formatScreeningMarketLabel(screeningMarket())}
                </Text>
              </GoogleSelectMenu>
            </If>
          </View>
        }
      >
        <View style={{ gap: 12 }}>
          {/* Multi-Select 4-Card Strategy Selector */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <Each of={curatedScreeningStrategies()} key={(item) => item.id}>
              {(item) => {
                const active = () =>
                  screeningSelectedStrategies().includes(item().id);
                return (
                  <Button
                    testID={`screening-card-${item().id}`}
                    selected={active()}
                    disabled={screeningRunning()}
                    onPress={() => toggleScreeningStrategyChoice(item().id)}
                    style={{
                      flex: 1,
                      minWidth: isWide() ? 195 : 155,
                      padding: 14,
                      borderRadius: GA.radiusInner,
                      backgroundColor: active() ? GA.pillActiveBg : GA.canvas,
                      borderWidth: 1,
                      borderColor: active() ? GA.accent : GA.border,
                      gap: 6,
                      alignItems: "flex-start",
                      cursor: screeningRunning() ? "not-allowed" : "pointer",
                      opacity: screeningRunning() ? 0.65 : 1,
                    }}
                    hoverStyle={{
                      backgroundColor: active() ? "#0a5788" : GA.surfaceElevated,
                    }}
                  >
                    <View
                      style={{
                        width: "100%",
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 6,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <View
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 5,
                            backgroundColor: active() ? GA.accent : "transparent",
                            borderWidth: 1,
                            borderColor: active() ? GA.accent : GA.borderStrong,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <If when={active()}>
                            <Text
                              style={{
                                color: GA.accentOn,
                                fontSize: 11,
                                fontWeight: "700",
                              }}
                            >
                              ✓
                            </Text>
                          </If>
                        </View>
                        <Text
                          style={{
                            color: active() ? GA.pillActiveText : GA.textPrimary,
                            fontSize: 15,
                            fontWeight: "600",
                          }}
                        >
                          {item().name}
                        </Text>
                      </View>
                      <StatusPill
                        label={item().badge}
                        tone={active() ? "accent" : "neutral"}
                      />
                    </View>
                    <Text
                      style={{
                        color: active() ? GA.pillActiveText : GA.textSecondary,
                        fontSize: 12,
                        numberOfLines: 1,
                      }}
                    >
                      {item().subtitle}
                    </Text>
                  </Button>
                );
              }}
            </Each>
          </View>

          {/* Permanent Single-Line Natural-Language Custom Strategy Bar */}
          <View
            style={{
              flexDirection: isWide() ? "row" : "column",
              alignItems: isWide() ? "center" : "stretch",
              gap: 8,
              minHeight: 40,
              borderRadius: 10,
              backgroundColor: GA.canvas,
              borderWidth: 1,
              borderColor: hasActiveCustomStrategy() ? GA.accent : GA.border,
              paddingLeft: 12,
              paddingRight: 6,
              paddingVertical: 5,
            }}
          >
            <View
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                minHeight: 28,
              }}
            >
              <Text
                style={{
                  color: hasActiveCustomStrategy() ? GA.accent : GA.textSecondary,
                  fontSize: 12,
                  fontWeight: "600",
                }}
              >
                自定义
              </Text>
              <View
                style={{
                  width: 1,
                  height: 14,
                  backgroundColor: GA.divider,
                }}
              />
              <Input
                testID="screening-custom-input"
                value={screeningCustomInput()}
                onChange={(e) => setScreeningCustomInputText(e.value)}
                onSubmit={() => void parseCustomScreeningInput()}
                disabled={!isScreeningReady() || screeningRunning()}
                placeholder="输入自然语言条件，如：PE低于20、市值100亿以上、站上20日均线的算力股"
                style={{
                  flex: 1,
                  height: 28,
                  color: GA.textPrimary,
                  placeholderColor: GA.textMuted,
                  fontSize: 13,
                  backgroundColor: "transparent",
                }}
              />
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <If when={hasActiveCustomStrategy()}>
                <GoogleButton
                  testID="screening-custom-clear-btn"
                  label="清空"
                  variant="ghost"
                  compact
                  disabled={screeningRunning() || screeningParsingCustom()}
                  onPress={clearCustomScreeningStrategy}
                  style={{ height: 28, borderRadius: 7, paddingHorizontal: 10 }}
                />
              </If>
              <GoogleButton
                testID="screening-custom-parse-btn"
                label={screeningParsingCustom() ? "解析中..." : "解析条件"}
                variant="tonal"
                compact
                disabled={
                  !isScreeningReady() ||
                  screeningRunning() ||
                  screeningParsingCustom() ||
                  !screeningCustomInput().trim()
                }
                onPress={() => void parseCustomScreeningInput()}
                style={{ height: 28, borderRadius: 7, paddingHorizontal: 11 }}
              />
            </View>
          </View>

          <If when={Boolean(screeningCustomParseError())}>
            <Banner tone="warning" text={screeningCustomParseError()} />
          </If>

          {/* Clean Hairline Footer Toolbar: Technical Filter Tags (Left) + Unified 34px Stepper & Run (Right) */}
          <View
            style={{
              borderTopWidth: 1,
              borderColor: GA.divider,
              paddingTop: 12,
              marginTop: 2,
              gap: 10,
            }}
          >
            <If when={Boolean(intersectedStrategyRules().conflictMessage)}>
              <Banner
                tone="warning"
                text={intersectedStrategyRules().conflictMessage!}
              />
            </If>

            <View
              style={{
                flexDirection: isWide() ? "row" : "column",
                alignItems: isWide() ? "center" : "flex-start",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              {/* Left: Lightweight 6px Rectangular Filter Tokens (distinct from oval action buttons) */}
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 6,
                  flex: 1,
                }}
              >
                <Text
                  style={{
                    color: GA.textMuted,
                    fontSize: 12,
                    fontWeight: "500",
                    marginRight: 2,
                  }}
                >
                  {screeningSelectedStrategies().length === 0 && screeningCustomSpec()
                    ? "自定义条件"
                    : screeningSelectedStrategies().length > 1 || screeningCustomSpec()
                      ? "交集条件"
                      : "筛选条件"}
                </Text>
                <Each of={staticFilterBadges()} key={(b) => b}>
                  {(badge) => (
                    <View
                      style={{
                        height: 24,
                        paddingHorizontal: 8,
                        borderRadius: 6,
                        backgroundColor: "rgba(255, 255, 255, 0.035)",
                        borderWidth: 1,
                        borderColor: "rgba(255, 255, 255, 0.08)",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          color: GA.textSecondary,
                          fontSize: 11.5,
                          fontVariant: "tabular-nums",
                        }}
                      >
                        {badge()}
                      </Text>
                    </View>
                  )}
                </Each>
                <Each
                  of={intersectedStrategyRules().customChips}
                  key={(chip) => chip.id}
                >
                  {(chip) => (
                    <Button
                      testID={`screening-custom-chip-${chip().id}`}
                      disabled={screeningRunning()}
                      onPress={() => removeCustomFilterChip(chip().id)}
                      style={{
                        height: 24,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 5,
                        paddingHorizontal: 8,
                        borderRadius: 6,
                        backgroundColor: "rgba(168, 199, 250, 0.12)",
                        borderWidth: 1,
                        borderColor: "rgba(168, 199, 250, 0.36)",
                        cursor: screeningRunning() ? "not-allowed" : "pointer",
                      }}
                      hoverStyle={{ backgroundColor: "rgba(168, 199, 250, 0.2)" }}
                    >
                      <Text
                        style={{
                          color: GA.accent,
                          fontSize: 11.5,
                          fontWeight: "500",
                          fontVariant: "tabular-nums",
                        }}
                      >
                        {chip().label}
                      </Text>
                      <Text
                        style={{
                          color: GA.accent,
                          fontSize: 12,
                          fontWeight: "600",
                        }}
                      >
                        ×
                      </Text>
                    </Button>
                  )}
                </Each>
                <If
                  when={
                    Boolean(screeningCustomSpec()?.ranking_hints?.trim()) &&
                    intersectedStrategyRules().customChips.every(
                      (c) => c.id === "exclude_st" || c.id === "amount_min",
                    )
                  }
                >
                  <View
                    style={{
                      height: 24,
                      paddingHorizontal: 8,
                      borderRadius: 6,
                      backgroundColor: "rgba(168, 199, 250, 0.12)",
                      borderWidth: 1,
                      borderColor: "rgba(168, 199, 250, 0.36)",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: GA.accent, fontSize: 11.5, fontWeight: "500" }}>
                      {`AI 偏好：${(screeningCustomSpec()!.query || screeningCustomSpec()!.ranking_hints || "").slice(0, 18)}`}
                    </Text>
                  </View>
                </If>
                <If
                  when={
                    staticFilterBadges().length === 0 &&
                    intersectedStrategyRules().customChips.length === 0 &&
                    !screeningCustomSpec()?.ranking_hints?.trim()
                  }
                >
                  <Text style={{ color: GA.textMuted, fontSize: 12 }}>
                    未选择策略（请选择上方策略卡片或输入自定义条件）
                  </Text>
                </If>
              </View>

              {/* Right: Height-Matched 34px Segmented Stepper [ − | 3 只 | + ] + Primary Run Button */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    height: 34,
                    borderRadius: 9,
                    backgroundColor: GA.canvas,
                    borderWidth: 1,
                    borderColor: GA.border,
                    overflow: "hidden",
                  }}
                >
                  <Button
                    testID="screening-count-dec-btn"
                    accessibilityLabel="减少选股只数"
                    disabled={
                      screeningRunning() ||
                      screeningMaxResults() <= MIN_SCREENING_MAX_RESULTS
                    }
                    onPress={() => {
                      countEditing.set(false);
                      setScreeningMaxResultsChoice(screeningMaxResults() - 1);
                    }}
                    style={{
                      width: 30,
                      height: 32,
                      alignItems: "center",
                      justifyContent: "center",
                      cursor:
                        screeningRunning() ||
                        screeningMaxResults() <= MIN_SCREENING_MAX_RESULTS
                          ? "not-allowed"
                          : "pointer",
                      opacity:
                        screeningRunning() ||
                        screeningMaxResults() <= MIN_SCREENING_MAX_RESULTS
                          ? 0.38
                          : 1,
                    }}
                    hoverStyle={{ backgroundColor: GA.surfaceElevated }}
                  >
                    <Text style={{ color: GA.textSecondary, fontSize: 14, fontWeight: "600" }}>
                      −
                    </Text>
                  </Button>

                  <View
                    style={{
                      width: 1,
                      height: 14,
                      backgroundColor: GA.divider,
                    }}
                  />

                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 8,
                      height: 32,
                      gap: 2,
                    }}
                  >
                    <Input
                      testID="screening-count-input"
                      value={countDraft()}
                      keyboardType="number-pad"
                      selectTextOnFocus
                      disabled={screeningRunning()}
                      onFocus={() => countEditing.set(true)}
                      onChange={(e) => {
                        const cleaned = e.value.replace(/[^\d]/g, "");
                        countDraft.set(cleaned);
                        if (cleaned !== "") {
                          const parsed = Number.parseInt(cleaned, 10);
                          if (
                            Number.isFinite(parsed) &&
                            parsed >= MIN_SCREENING_MAX_RESULTS &&
                            parsed <= MAX_SCREENING_MAX_RESULTS
                          ) {
                            setScreeningMaxResultsChoice(parsed);
                          }
                        }
                      }}
                      onBlur={() => commitCountDraft()}
                      onSubmit={(e) => commitCountDraft(e.text)}
                      style={{
                        width: 22,
                        height: 30,
                        textAlign: "center",
                        color: GA.textPrimary,
                        fontSize: 13,
                        fontWeight: "600",
                        fontVariant: "tabular-nums",
                        backgroundColor: "transparent",
                      }}
                    />
                    <Text style={{ color: GA.textMuted, fontSize: 11.5 }}>只</Text>
                  </View>

                  <View
                    style={{
                      width: 1,
                      height: 14,
                      backgroundColor: GA.divider,
                    }}
                  />

                  <Button
                    testID="screening-count-inc-btn"
                    accessibilityLabel="增加选股只数"
                    disabled={
                      screeningRunning() ||
                      screeningMaxResults() >= MAX_SCREENING_MAX_RESULTS
                    }
                    onPress={() => {
                      countEditing.set(false);
                      setScreeningMaxResultsChoice(screeningMaxResults() + 1);
                    }}
                    style={{
                      width: 30,
                      height: 32,
                      alignItems: "center",
                      justifyContent: "center",
                      cursor:
                        screeningRunning() ||
                        screeningMaxResults() >= MAX_SCREENING_MAX_RESULTS
                          ? "not-allowed"
                          : "pointer",
                      opacity:
                        screeningRunning() ||
                        screeningMaxResults() >= MAX_SCREENING_MAX_RESULTS
                          ? 0.38
                          : 1,
                    }}
                    hoverStyle={{ backgroundColor: GA.surfaceElevated }}
                  >
                    <Text style={{ color: GA.textSecondary, fontSize: 14, fontWeight: "600" }}>
                      +
                    </Text>
                  </Button>
                </View>

                <GoogleButton
                  testID="screening-run-btn"
                  label={
                    screeningRunning()
                      ? "筛选中..."
                      : screeningParsingCustom()
                        ? "解析中..."
                        : "运行选股"
                  }
                  variant="filled"
                  compact
                  disabled={
                    !isScreeningReady() ||
                    screeningRunning() ||
                    screeningParsingCustom() ||
                    !screeningStrategy().trim() ||
                    Boolean(intersectedStrategyRules().conflictMessage)
                  }
                  onPress={() => void submitScreeningRun()}
                  style={{ height: 34, borderRadius: 9, paddingHorizontal: 18, minWidth: 98 }}
                />
              </View>
            </View>
          </View>
        </View>
      </GoogleCard>

      {/* Ready / Empty State with Quick History Access when switching to an unrun strategy combo */}
      <If
        when={
          isScreeningReady() &&
          !screeningRunning() &&
          screeningMeta() === null &&
          (Boolean(screeningStrategy().trim()) || recentHistoryQuickRuns().length > 0)
        }
      >
        <GoogleCard testID="screening-ready-empty-card" padding={16}>
          <View style={{ gap: 12 }}>
            <If when={Boolean(screeningStrategy().trim())}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap", flex: 1 }}>
                  <StatusPill label="待筛选" tone="neutral" />
                  <Text style={{ color: GA.textSecondary, fontSize: 13 }}>
                    {`当前组合「${draftStrategyLabel()}」尚未运行，点击上方「运行选股」按新条件筛选`}
                  </Text>
                </View>

                <If when={matchedHistoryRun() !== null}>
                  <GoogleButton
                    testID="screening-load-matched-history-btn"
                    label={
                      screeningLoadingMatchedHistory()
                        ? "载入中..."
                        : `载入上次结果（${formatShortTime(matchedHistoryRun()!.created_at)} · ${matchedHistoryRun()!.candidate_count ?? 0}只）`
                    }
                    variant="outlined"
                    compact
                    disabled={screeningLoadingMatchedHistory()}
                    onPress={() => void loadHistoryRunToMain(matchedHistoryRun()!.run_id)}
                  />
                </If>
              </View>
            </If>

            <If when={recentHistoryQuickRuns().length > 0}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                  paddingTop: Boolean(screeningStrategy().trim()) ? 10 : 0,
                  borderTopWidth: Boolean(screeningStrategy().trim()) ? 1 : 0,
                  borderColor: GA.divider,
                }}
              >
                <Text style={{ color: GA.textMuted, fontSize: 12 }}>最近选股</Text>
                <Each of={recentHistoryQuickRuns()} key={(r) => r.run_id}>
                  {(run) => (
                    <Button
                      testID={`screening-recent-history-pill-${run().run_id}`}
                      onPress={() => void openScreeningHistoryModal(run().run_id)}
                      style={{
                        height: 26,
                        paddingHorizontal: 10,
                        borderRadius: GA.radiusPill,
                        backgroundColor: GA.canvas,
                        borderWidth: 1,
                        borderColor: GA.border,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        cursor: "pointer",
                      }}
                      hoverStyle={{
                        backgroundColor: GA.surfaceHover,
                        borderColor: GA.accent,
                      }}
                    >
                      <Text style={{ color: GA.textPrimary, fontSize: 12, fontWeight: "500" }}>
                        {formatHistoryStrategyTitle(run().strategy, screeningStrategies())}
                      </Text>
                      <Text style={{ color: GA.textMuted, fontSize: 11, fontVariant: "tabular-nums" }}>
                        {`${run().candidate_count ?? 0}只 · ${formatShortTime(run().created_at)}`}
                      </Text>
                    </Button>
                  )}
                </Each>
                <Button
                  testID="screening-empty-open-all-history-btn"
                  onPress={() => void openScreeningHistoryModal()}
                  style={{
                    height: 26,
                    paddingHorizontal: 8,
                    borderRadius: GA.radiusPill,
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                  hoverStyle={{ backgroundColor: GA.surfaceHover }}
                >
                  <Text style={{ color: GA.accent, fontSize: 12, fontWeight: "500" }}>
                    {`全部历史 (${screeningHistoryRuns().length}) →`}
                  </Text>
                </Button>
              </View>
            </If>
          </View>
        </GoogleCard>
      </If>

      {/* Live Progress / Clean Funnel Summary / AI Global Verdict */}
      <If when={screeningRunning() || screeningMeta() !== null}>
        <GoogleCard padding={16}>
          <View style={{ gap: 12 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 10,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap", flex: 1 }}>
                <StatusPill
                  label={resultStatusMeta().pillLabel}
                  tone={resultStatusMeta().pillTone}
                />
                <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                  {resultStatusMeta().summaryText}
                </Text>
              </View>

              <If
                when={
                  !screeningRunning() &&
                  Boolean(screeningMeta()?.run_id) &&
                  screeningCandidates().length > 0
                }
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <GoogleButton
                    testID="screening-refresh-posthoc-btn"
                    label={screeningEvaluatingPosthoc() ? "测算中..." : "验证最新表现"}
                    variant="ghost"
                    compact
                    disabled={screeningEvaluatingPosthoc()}
                    onPress={refreshCurrentRunPosthoc}
                  />
                  <GoogleButton
                    testID="screening-analyze-top-btn"
                    label={
                      screeningAnalyzingBatch()
                        ? "提交中..."
                        : `批量分析前 ${Math.min(3, screeningCandidates().length)} 只`
                    }
                    variant="tonal"
                    compact
                    disabled={screeningAnalyzingBatch()}
                    onPress={() => void analyzeCurrentRunTopCandidates(3)}
                  />
                  <GoogleButton
                    testID="screening-promote-watchlist-btn"
                    label={
                      screeningPromotingWatchlist() ? "添加中..." : "整轮加自选"
                    }
                    variant="outlined"
                    compact
                    disabled={screeningPromotingWatchlist()}
                    onPress={() => void promoteCurrentRunToWatchlist()}
                  />
                </View>
              </If>
            </View>

            <If when={screeningRunning()}>
              <View
                style={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: GA.surfaceElevated,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    height: 6,
                    width: "100%",
                    borderRadius: 3,
                    backgroundColor: GA.accent,
                    transform: `translateX(${Math.min(98, Math.max(8, screeningTaskProgress())) - 100}%)`,
                    transitionProperty: "transform",
                    transitionDuration: 520,
                    transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                />
              </View>
            </If>

            <If when={!screeningRunning() && hasGlobalAiVerdict()}>
              <View
                style={{
                  borderRadius: 12,
                  backgroundColor: GA.canvas,
                  borderWidth: 1,
                  borderColor: GA.divider,
                  padding: 12,
                  gap: 6,
                }}
              >
                <If when={Boolean(screeningMeta()?.llm_market_view)}>
                  <Text style={{ color: GA.textPrimary, fontSize: 12, lineHeight: 18 }}>
                    · 市场判断：{screeningMeta()!.llm_market_view}
                  </Text>
                </If>
                <If when={Boolean(screeningMeta()?.llm_selection_logic)}>
                  <Text style={{ color: GA.textSecondary, fontSize: 12, lineHeight: 18 }}>
                    · 择股逻辑：{screeningMeta()!.llm_selection_logic}
                  </Text>
                </If>
                <If
                  when={Boolean(
                    screeningMeta()?.llm_portfolio_risk ||
                      (screeningMeta()?.portfolio_concentration_notes || []).length > 0,
                  )}
                >
                  <Text style={{ color: GA.warning, fontSize: 12, lineHeight: 18 }}>
                    · 组合风控：
                    {[
                      screeningMeta()?.llm_portfolio_risk || "",
                      ...(screeningMeta()?.portfolio_concentration_notes || []),
                    ]
                      .filter(Boolean)
                      .join("；")}
                  </Text>
                </If>
              </View>
            </If>

            <If when={!screeningRunning() && currentRunPosthocSummary() !== null}>
              <View
                testID="screening-posthoc-scorecard"
                style={{
                  borderRadius: 14,
                  backgroundColor: GA.canvas,
                  borderWidth: 1,
                  borderColor: "rgba(168, 199, 250, 0.3)",
                  padding: 12,
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <StatusPill label="后验收益成绩单" tone="accent" />
                  <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                    已核验 {currentRunPosthocSummary()!.evaluatedCount}/{currentRunPosthocSummary()!.totalCount} 只（胜 {currentRunPosthocSummary()!.winCount} / 负 {currentRunPosthocSummary()!.lossCount}）
                  </Text>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                  <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "600" }}>
                    上涨胜率 {formatScreeningNumber(currentRunPosthocSummary()!.winRatePct, 0)}%
                  </Text>
                  <Text
                    style={{
                      color: changeToneColor(currentRunPosthocSummary()!.avgReturnPct),
                      fontSize: 13,
                      fontWeight: "700",
                      fontVariant: "tabular-nums",
                    }}
                  >
                    入选至今均值 {formatSignedChangePct(currentRunPosthocSummary()!.avgReturnPct)}
                  </Text>
                  <If when={Boolean(currentRunPosthocSummary()!.bestName)}>
                    <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                      领跑：{currentRunPosthocSummary()!.bestName}（{formatSignedChangePct(currentRunPosthocSummary()!.bestReturnPct)}）
                    </Text>
                  </If>
                </View>
              </View>
            </If>
          </View>
        </GoogleCard>
      </If>

      {/* Diagnostic / Fallback Notice */}
      <If when={screeningMeta() !== null && diagnosticMessages().length > 0}>
        <Banner
          tone={
            isFactorFallback() && Boolean(screeningMeta()?.llm_failure_reason)
              ? "warning"
              : "info"
          }
          text={diagnosticMessages().join("；")}
        />
      </If>

      {/* Card 3: Candidate Pool (Clean Title without Small Print; Click Anywhere to Toggle Expand/Collapse) */}
      <If when={screeningMeta() !== null}>
        <GoogleCard
          testID="screening-results-card"
          title="候选标的池"
          right={
            <StatusPill
              label={`${screeningCandidates().length} 条候选`}
              tone="accent"
            />
          }
        >
          <If
            when={screeningCandidates().length > 0}
            else={
              <View
                style={{
                  paddingVertical: 28,
                  alignItems: "center",
                  borderRadius: GA.radiusInner,
                  backgroundColor: GA.canvas,
                  borderWidth: 1,
                  borderColor: GA.divider,
                }}
              >
                <Text style={{ color: GA.textSecondary, fontSize: 13 }}>
                  当前交集门槛下暂无满足条件的股票，可调整策略组合后重试。
                </Text>
              </View>
            }
          >
            <View style={{ gap: 12 }}>
              <Each
                of={screeningCandidates()}
                key={(c) => `${c.rank}-${c.code}`}
              >
                {(cand) => {
                  const normKey = () => normalizeStockSymbolKey(cand().code);
                  const expanded = () => screeningExpandedCode() === cand().code;
                  return (
                    <CandidateCardRow
                      cand={cand()}
                      expanded={expanded()}
                      onToggleExpand={() =>
                        screeningExpandedCode.set(expanded() ? null : cand().code)
                      }
                      isWide={isWide()}
                      isFactorFallback={isFactorFallback()}
                      posthoc={screeningPosthocByCode()[normKey()]}
                      recommendedSkills={recommendedCoreSkills()}
                      testIdPrefix="screening-cand"
                    />
                  );
                }}
              </Each>
            </View>
          </If>
        </GoogleCard>
      </If>

      {/* Isolated Historical Screening Modal (<Dialog>) */}
      <If when={screeningHistoryModalOpen()}>
        <Dialog
          testID="screening-history-dialog"
          open={screeningHistoryModalOpen()}
          animation="fade"
          accessibilityLabel="历史选股"
          closeOnEscape
          closeOnBackdropPress
          onCancel={closeScreeningHistoryModal}
          onOpenChange={(e) => {
            if (!e.open) closeScreeningHistoryModal();
          }}
          backdropStyle={{
            backgroundColor: "rgba(0, 0, 0, 0.68)",
          }}
          style={{
            width: isWide()
              ? Math.min(940, windowSize().width - 48)
              : Math.max(280, windowSize().width - 24),
            height: Math.min(
              680,
              Math.max(380, windowSize().height - (isWide() ? 80 : 48)),
            ),
            margin: "auto",
            borderRadius: GA.radiusCard,
            backgroundColor: GA.surface,
            borderWidth: 1,
            borderColor: GA.borderStrong,
            overflow: "hidden",
          }}
        >
          <View style={{ flex: 1 }}>
            {/* Modal Header */}
            <View
              style={{
                paddingHorizontal: 20,
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderColor: GA.divider,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Text style={{ color: GA.textPrimary, fontSize: 17, fontWeight: "600" }}>
                  历史选股
                </Text>
                <StatusPill label={`${screeningHistoryRuns().length} 条记录`} />
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <GoogleButton
                  testID="screening-refresh-history-btn"
                  label={screeningLoadingHistory() ? "加载中..." : "刷新"}
                  variant="ghost"
                  compact
                  disabled={screeningLoadingHistory()}
                  onPress={() => void loadScreeningHistory()}
                />
                <GoogleButton
                  testID="screening-close-history-btn"
                  label="关闭"
                  variant="outlined"
                  compact
                  onPress={closeScreeningHistoryModal}
                />
              </View>
            </View>

            {/* Modal Split Body: Persistent History List + Selected Run Detail */}
            <View
              style={{
                flex: 1,
                flexDirection: isWide() ? "row" : "column",
              }}
            >
              {/* Left / Top Pane: Persistent History Run List */}
              <Scroll
                style={{
                  width: isWide() ? 290 : "100%",
                  maxHeight: isWide() ? "100%" : 190,
                  borderRightWidth: isWide() ? 1 : 0,
                  borderBottomWidth: isWide() ? 0 : 1,
                  borderColor: GA.divider,
                  backgroundColor: GA.canvas,
                }}
                contentStyle={{
                  padding: 12,
                  gap: 8,
                }}
              >
                <If when={Boolean(screeningHistoryError())}>
                  <Banner tone="error" text={screeningHistoryError()} />
                </If>

                <If
                  when={screeningHistoryRuns().length > 0}
                  else={
                    <Text
                      style={{
                        color: GA.textMuted,
                        fontSize: 12,
                        textAlign: "center",
                        paddingVertical: 24,
                      }}
                    >
                      {screeningLoadingHistory()
                        ? "正在加载历史选股..."
                        : "暂无历史选股记录"}
                    </Text>
                  }
                >
                  <Each of={screeningHistoryRuns()} key={(r) => r.run_id}>
                    {(run) => {
                      const active = () =>
                        historyModalSelectedRunId() === run().run_id;
                      const posthocStat = () =>
                        screeningRunPosthocMap()[run().run_id];
                      return (
                        <Button
                          testID={`screening-history-item-${run().run_id}`}
                          selected={active()}
                          onPress={() =>
                            void selectScreeningHistoryModalRun(run().run_id)
                          }
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 10,
                            borderRadius: 12,
                            backgroundColor: active()
                              ? GA.pillActiveBg
                              : GA.surface,
                            borderWidth: 1,
                            borderColor: active() ? GA.accent : GA.border,
                            gap: 4,
                            alignItems: "flex-start",
                            cursor: "pointer",
                          }}
                          hoverStyle={{
                            backgroundColor: active()
                              ? "#0a5788"
                              : GA.surfaceElevated,
                          }}
                        >
                          <View
                            style={{
                              width: "100%",
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 6,
                            }}
                          >
                            <Text
                              style={{
                                color: active()
                                  ? GA.pillActiveText
                                  : GA.textPrimary,
                                fontSize: 13,
                                fontWeight: "600",
                                flex: 1,
                                numberOfLines: 1,
                              }}
                            >
                              {formatHistoryStrategyTitle(
                                run().strategy,
                                screeningStrategies(),
                              )}
                            </Text>
                            <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                              {formatShortTime(run().created_at)}
                            </Text>
                          </View>

                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 6,
                              flexWrap: "wrap",
                            }}
                          >
                            <Text style={{ color: GA.textSecondary, fontSize: 11 }}>
                              精选 {run().candidate_count ?? 0} 只
                            </Text>
                            <If when={Boolean(run().llm_ranked)}>
                              <StatusPill label="AI 重排" tone="accent" />
                            </If>
                            <If when={posthocStat() !== undefined}>
                              <StatusPill
                                label={`均值 ${formatSignedChangePct(posthocStat()!.avgReturnPct)}`}
                                tone={
                                  (posthocStat()!.avgReturnPct ?? 0) >= 0
                                    ? "gain"
                                    : "loss"
                                }
                              />
                            </If>
                          </View>
                        </Button>
                      );
                    }}
                  </Each>
                </If>
              </Scroll>

              {/* Right / Bottom Pane: Selected Historical Run Scorecard & Candidates */}
              <Scroll
                style={{ flex: 1, backgroundColor: GA.surface }}
                contentStyle={{ padding: 16, gap: 12 }}
              >
                <If when={Boolean(historyModalDetailError())}>
                  <Banner tone="error" text={historyModalDetailError()} />
                </If>

                <If
                  when={historyModalDetail() !== null}
                  else={
                    <View
                      style={{
                        paddingVertical: 48,
                        alignItems: "center",
                      }}
                    >
                      <Text style={{ color: GA.textMuted, fontSize: 13 }}>
                        {historyModalLoadingDetail()
                          ? "正在读取历史选股明细..."
                          : "请从左侧选择一条历史记录查看详情"}
                      </Text>
                    </View>
                  }
                >
                  <View style={{ gap: 12 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <Text
                          style={{
                            color: GA.textPrimary,
                            fontSize: 15,
                            fontWeight: "600",
                          }}
                        >
                          {formatHistoryStrategyTitle(
                            historyModalDetail()!.strategy || "",
                            screeningStrategies(),
                          )}
                        </Text>
                        <StatusPill
                          label={`${modalCandidates().length} 条候选`}
                          tone="accent"
                        />
                        <If when={historyModalEvaluatingPosthoc()}>
                          <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                            正在对比最新现价...
                          </Text>
                        </If>
                      </View>

                      <If
                        when={
                          Boolean(historyModalSelectedRunId()) &&
                          modalCandidates().length > 0
                        }
                      >
                        <GoogleButton
                          testID="screening-history-promote-btn"
                          label={
                            screeningPromotingWatchlist()
                              ? "添加中..."
                              : "整轮加自选"
                          }
                          variant="outlined"
                          compact
                          disabled={screeningPromotingWatchlist()}
                          onPress={() =>
                            void promoteCurrentRunToWatchlist(
                              historyModalSelectedRunId()!,
                              modalCandidates().length,
                            )
                          }
                        />
                      </If>
                    </View>

                    {/* Post-hoc Return Scorecard inside History Modal */}
                    <If when={historyModalPosthocSummary() !== null}>
                      <View
                        testID="screening-history-posthoc-scorecard"
                        style={{
                          borderRadius: 14,
                          backgroundColor: GA.canvas,
                          borderWidth: 1,
                          borderColor: "rgba(168, 199, 250, 0.3)",
                          padding: 12,
                          flexDirection: "row",
                          flexWrap: "wrap",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 12,
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <StatusPill label="后验收益成绩单" tone="accent" />
                          <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                            已核验 {historyModalPosthocSummary()!.evaluatedCount}/{historyModalPosthocSummary()!.totalCount} 只（胜 {historyModalPosthocSummary()!.winCount} / 负 {historyModalPosthocSummary()!.lossCount}）
                          </Text>
                        </View>

                        <View style={{ flexDirection: "row", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                          <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "600" }}>
                            上涨胜率 {formatScreeningNumber(historyModalPosthocSummary()!.winRatePct, 0)}%
                          </Text>
                          <Text
                            style={{
                              color: changeToneColor(
                                historyModalPosthocSummary()!.avgReturnPct,
                              ),
                              fontSize: 13,
                              fontWeight: "700",
                              fontVariant: "tabular-nums",
                            }}
                          >
                            入选至今均值 {formatSignedChangePct(historyModalPosthocSummary()!.avgReturnPct)}
                          </Text>
                          <If when={Boolean(historyModalPosthocSummary()!.bestName)}>
                            <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                              领跑：{historyModalPosthocSummary()!.bestName}（{formatSignedChangePct(historyModalPosthocSummary()!.bestReturnPct)}）
                            </Text>
                          </If>
                        </View>
                      </View>
                    </If>

                    {/* Historical Candidate Rows (Click Anywhere to Expand/Collapse) */}
                    <View style={{ gap: 10 }}>
                      <Each
                        of={modalCandidates()}
                        key={(c) => `modal-${c.rank}-${c.code}`}
                      >
                        {(cand) => {
                          const normKey = () =>
                            normalizeStockSymbolKey(cand().code);
                          const expanded = () =>
                            historyModalExpandedCode() === cand().code;
                          return (
                            <CandidateCardRow
                              cand={cand()}
                              expanded={expanded()}
                              onToggleExpand={() =>
                                historyModalExpandedCode.set(
                                  expanded() ? null : cand().code,
                                )
                              }
                              isWide={isWide()}
                              isFactorFallback={modalIsFactorFallback()}
                              posthoc={historyModalPosthocByCode()[normKey()]}
                              recommendedSkills={modalRecommendedSkills()}
                              testIdPrefix="screening-modal-cand"
                              onBeforeNavigate={closeScreeningHistoryModal}
                            />
                          );
                        }}
                      </Each>
                    </View>
                  </View>
                </If>
              </Scroll>
            </View>
          </View>
        </Dialog>
      </If>
        </View>
      }
    >
      <HomeScreen headerLeft={renderSubTabBar()} />
    </If>
  );
}
