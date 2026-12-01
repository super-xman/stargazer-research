import { signal, Text, View, windowSize } from "nsh";
import { AlertDialog, Input } from "nsh/base";
import {
  dsaApi,
  type AlertNotificationItem,
  type AlertRuleItem,
  type AlertRuleTestResponse,
  type AlertSeverity,
  type AlertTargetScope,
  type AlertTriggerItem,
} from "../api/dsa";
import {
  GoogleButton,
  GoogleCard,
  GoogleChip,
  StatusPill,
} from "../components/GooglePrimitives";
import { resolveStockQuery, StockSearchInput } from "../components/StockSearchInput";
import { registerTabRefresh, showNotice } from "../state/appStore";
import { GA } from "../theme/googleAccount";
import { formatShortTime } from "../utils/format";

const SCOPE_OPTIONS: Array<{ value: AlertTargetScope; label: string }> = [
  { value: "single_symbol", label: "单标的" },
  { value: "portfolio_holdings", label: "持仓标的" },
  { value: "portfolio_account", label: "组合风控" },
  { value: "market", label: "大盘红绿灯" },
];

const SYMBOL_ALERT_TYPES = [
  { value: "price_cross", label: "价格突破/跌破" },
  { value: "price_change_percent", label: "涨跌幅异动" },
  { value: "volume_spike", label: "放量异动" },
  { value: "ma_price_cross", label: "均线穿越" },
  { value: "rsi_threshold", label: "RSI 阈值" },
];

const PORTFOLIO_ALERT_TYPES = [
  { value: "portfolio_stop_loss", label: "组合止损" },
  { value: "portfolio_concentration", label: "持仓集中度" },
  { value: "portfolio_drawdown", label: "组合回撤" },
];

const MARKET_ALERT_TYPES = [
  { value: "market_light_status", label: "红绿灯预警" },
  { value: "market_light_score_drop", label: "大盘评分骤降" },
];

const SEVERITY_OPTIONS: Array<{ value: AlertSeverity; label: string }> = [
  { value: "info", label: "提示" },
  { value: "warning", label: "警告" },
  { value: "critical", label: "严重" },
];

const ALERT_TYPE_LABELS: Record<string, string> = {
  price_cross: "价格突破",
  price_change_percent: "涨跌幅异动",
  volume_spike: "放量异动",
  ma_price_cross: "均线穿越",
  rsi_threshold: "RSI 阈值",
  macd_cross: "MACD 交叉",
  kdj_cross: "KDJ 交叉",
  cci_threshold: "CCI 阈值",
  portfolio_stop_loss: "组合止损",
  portfolio_concentration: "组合集中度",
  portfolio_drawdown: "组合回撤",
  portfolio_price_stale: "组合行情状态",
  market_light_status: "大盘红绿灯",
  market_light_score_drop: "大盘评分骤降",
};

const CHANNEL_LABELS: Record<string, string> = {
  __cooldown__: "冷却抑制",
  __noise_suppressed__: "降噪抑制",
  __no_channel__: "无可用渠道",
  __dispatch__: "通知调度",
};

function formatRuleParams(rule: AlertRuleItem): string {
  const p = rule.parameters || {};
  if (rule.alert_type === "price_cross") {
    return `${p.direction === "below" ? "跌破" : "突破"} ${p.price ?? "--"}`;
  }
  if (rule.alert_type === "price_change_percent") {
    return `${p.direction === "down" ? "下跌" : "上涨"} ≥ ${p.change_pct ?? "--"}%`;
  }
  if (rule.alert_type === "volume_spike") {
    return `成交量 ≥ ${p.multiplier ?? "--"}x 均量`;
  }
  if (rule.alert_type === "ma_price_cross") {
    return `${p.direction === "below" ? "下穿" : "上穿"} MA${p.window ?? 20}`;
  }
  if (rule.alert_type === "rsi_threshold") {
    return `RSI(${p.period ?? 14}) ${p.direction === "below" ? "<" : ">"} ${p.threshold ?? "--"}`;
  }
  if (rule.alert_type === "portfolio_stop_loss") {
    return p.mode === "breach" ? "已触发止损" : "接近止损";
  }
  if (rule.alert_type === "market_light_score_drop") {
    return `单日骤降 ≥ ${p.min_drop ?? 10} 分`;
  }
  if (rule.alert_type === "market_light_status") {
    return "红灯 / 黄灯预警";
  }
  return Object.keys(p).length > 0 ? JSON.stringify(p) : "默认风控参数";
}

function severityTone(sev: string): "warning" | "gain" | "neutral" {
  if (sev === "critical") return "gain";
  if (sev === "warning") return "warning";
  return "neutral";
}

const activeSection = signal<"rules" | "triggers" | "notifications">("rules");

export function AlertsScreen() {
  const isWide = () => windowSize().width >= 840;

  // Lists
  const rules = signal<AlertRuleItem[]>([]);
  const triggers = signal<AlertTriggerItem[]>([]);
  const notifications = signal<AlertNotificationItem[]>([]);
  const loading = signal(false);
  const busyRuleId = signal<number | null>(null);
  const lastTestResult = signal<AlertRuleTestResponse | null>(null);

  // Create form state
  const showCreateForm = signal(false);
  const ruleName = signal("");
  const targetScope = signal<AlertTargetScope>("single_symbol");
  const targetValue = signal("");
  const marketRegion = signal<"cn" | "hk" | "us">("cn");
  const alertType = signal("price_cross");
  const severity = signal<AlertSeverity>("warning");
  const direction = signal<"above" | "below">("above");
  const numericParam = signal("");
  const secondaryParam = signal("20");
  const stopLossMode = signal<"near" | "breach">("near");
  const creating = signal(false);

  const availableAlertTypes = () => {
    const scope = targetScope();
    if (scope === "portfolio_account") return PORTFOLIO_ALERT_TYPES;
    if (scope === "market") return MARKET_ALERT_TYPES;
    return SYMBOL_ALERT_TYPES;
  };

  const handleScopeChange = (nextScope: AlertTargetScope) => {
    targetScope.set(nextScope);
    if (nextScope === "portfolio_account") {
      alertType.set("portfolio_stop_loss");
      targetValue.set("all");
    } else if (nextScope === "portfolio_holdings") {
      alertType.set("price_cross");
      targetValue.set("all");
    } else if (nextScope === "market") {
      alertType.set("market_light_status");
      targetValue.set(marketRegion());
    } else {
      alertType.set("price_cross");
      if (targetValue() === "all" || ["cn", "hk", "us"].includes(targetValue())) {
        targetValue.set("");
      }
    }
  };

  const loadAll = async () => {
    loading.set(true);
    try {
      const [rulesRes, triggersRes, notifRes] = await Promise.all([
        dsaApi.listAlertRules({ page: 1, pageSize: 30 }),
        dsaApi.listAlertTriggers(1, 20),
        dsaApi.listAlertNotifications(1, 20),
      ]);
      rules.set(rulesRes.items || []);
      triggers.set(triggersRes.items || []);
      notifications.set(notifRes.items || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `加载监控数据失败：${msg}`);
    } finally {
      loading.set(false);
    }
  };

  registerTabRefresh("alerts", loadAll);
  void loadAll();

  const handleCreateRule = async () => {
    if (creating()) return;
    const scope = targetScope();
    const type = alertType();
    let target =
      scope === "market"
        ? marketRegion()
        : scope === "portfolio_holdings" || scope === "portfolio_account"
          ? "all"
          : targetValue().trim();

    if (!target) {
      showNotice("warning", "请填写目标股票代码或名称，例如 601166、小米 或 AAPL。");
      return;
    }

    if (scope === "single_symbol") {
      const resolved = await resolveStockQuery(target);
      target = resolved.symbol || target;
    }

    const parameters: Record<string, unknown> = {};
    if (type === "price_cross") {
      const val = Number(numericParam());
      if (!Number.isFinite(val) || val <= 0) {
        showNotice("warning", "请输入大于 0 的目标触发价格。");
        return;
      }
      parameters.direction = direction();
      parameters.price = val;
    } else if (type === "price_change_percent") {
      const val = Number(numericParam());
      if (!Number.isFinite(val) || val <= 0) {
        showNotice("warning", "请输入大于 0 的涨跌幅阈值（%）。");
        return;
      }
      parameters.direction = direction() === "below" ? "down" : "up";
      parameters.change_pct = val;
    } else if (type === "volume_spike") {
      const val = Number(numericParam());
      if (!Number.isFinite(val) || val <= 0) {
        showNotice("warning", "请输入大于 0 的放量倍数（例如 2.0）。");
        return;
      }
      parameters.multiplier = val;
    } else if (type === "ma_price_cross") {
      const win = Number(secondaryParam());
      if (!Number.isInteger(win) || win < 2 || win > 250) {
        showNotice("warning", "均线周期需为 2~250 之间的整数（如 20）。");
        return;
      }
      parameters.direction = direction();
      parameters.window = win;
    } else if (type === "rsi_threshold") {
      const period = Number(secondaryParam());
      const thresh = Number(numericParam());
      if (!Number.isInteger(period) || period < 2 || period > 100) {
        showNotice("warning", "RSI 周期需为 2~100 的整数（如 14）。");
        return;
      }
      if (!Number.isFinite(thresh) || thresh < 0 || thresh > 100) {
        showNotice("warning", "RSI 阈值需在 0~100 之间。");
        return;
      }
      parameters.direction = direction();
      parameters.period = period;
      parameters.threshold = thresh;
    } else if (type === "portfolio_stop_loss") {
      parameters.mode = stopLossMode();
    } else if (type === "market_light_status") {
      parameters.statuses = ["red", "yellow"];
    } else if (type === "market_light_score_drop") {
      const drop = Number(numericParam() || "10");
      if (!Number.isFinite(drop) || drop <= 0) {
        showNotice("warning", "请输入大于 0 的评分下降阈值。");
        return;
      }
      parameters.min_drop = drop;
    }

    creating.set(true);
    try {
      await dsaApi.createAlertRule({
        ...(ruleName().trim() ? { name: ruleName().trim() } : {}),
        target_scope: scope,
        target,
        alert_type: type,
        parameters,
        severity: severity(),
        enabled: true,
      });
      showNotice("success", `已创建监控规则（${target} · ${ALERT_TYPE_LABELS[type] || type}）。`);
      ruleName.set("");
      numericParam.set("");
      showCreateForm.set(false);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `创建监控规则失败：${msg}`);
    } finally {
      creating.set(false);
    }
  };

  const handleToggleRule = async (rule: AlertRuleItem) => {
    busyRuleId.set(rule.id);
    try {
      if (rule.enabled) {
        await dsaApi.disableAlertRule(rule.id);
        showNotice("info", `已停用规则「${rule.name}」。`);
      } else {
        await dsaApi.enableAlertRule(rule.id);
        showNotice("success", `已启用规则「${rule.name}」。`);
      }
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `更新规则状态失败：${msg}`);
    } finally {
      busyRuleId.set(null);
    }
  };

  const handleTestRule = async (rule: AlertRuleItem) => {
    busyRuleId.set(rule.id);
    try {
      const res = await dsaApi.testAlertRule(rule.id);
      lastTestResult.set(res);
      showNotice(
        res.status === "evaluation_error" ? "error" : res.triggered ? "warning" : "info",
        `测试「${rule.name}」：${res.message}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `测试规则失败：${msg}`);
    } finally {
      busyRuleId.set(null);
    }
  };

  const handleDeleteRule = async (rule: AlertRuleItem) => {
    const res = await AlertDialog.show({
      title: "删除监控规则",
      description: `确认删除监控规则「${rule.name}」（目标：${rule.target}）吗？`,
      actions: [
        { id: "cancel", label: "取消", role: "cancel" },
        { id: "delete", label: "确认删除", role: "destructive" },
      ],
    });
    if (res.action !== "delete") return;
    busyRuleId.set(rule.id);
    try {
      await dsaApi.deleteAlertRule(rule.id);
      showNotice("success", `已删除监控规则「${rule.name}」。`);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `删除规则失败：${msg}`);
    } finally {
      busyRuleId.set(null);
    }
  };

  return (
    <View style={{ gap: 18 }}>
      {/* Header */}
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
            监控
          </Text>
          <Text style={{ color: GA.textSecondary, fontSize: 13 }}>
            监控个股关键支撑/阻力突破、放量异动与持仓风控止损，支持即时试跑
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <GoogleButton
            label={showCreateForm() ? "收起表单" : "+ 新建规则"}
            variant="filled"
            compact
            onPress={() => {
              activeSection.set("rules");
              showCreateForm.set(!showCreateForm());
            }}
          />
        </View>
      </View>

      {/* Section Switcher */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <GoogleChip
          label={`监控规则 (${rules().length})`}
          active={activeSection() === "rules"}
          onPress={() => activeSection.set("rules")}
        />
        <GoogleChip
          label={`触发记录 (${triggers().length})`}
          active={activeSection() === "triggers"}
          onPress={() => activeSection.set("triggers")}
        />
        <GoogleChip
          label={`推送日志 (${notifications().length})`}
          active={activeSection() === "notifications"}
          onPress={() => activeSection.set("notifications")}
        />
      </View>

      {/* Latest Dry-Run Test Result Banner */}
      <If when={lastTestResult() !== null}>
        <GoogleCard
          title={`试跑结果（规则 #${lastTestResult()!.rule_id}）`}
          right={
            <GoogleButton
              label="关闭"
              variant="ghost"
              compact
              onPress={() => lastTestResult.set(null)}
            />
          }
          padding={16}
        >
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <StatusPill
              label={
                lastTestResult()!.status === "evaluation_error"
                  ? "评估失败"
                  : lastTestResult()!.triggered
                    ? "已命中触发"
                    : "未触发"
              }
              tone={
                lastTestResult()!.status === "evaluation_error"
                  ? "warning"
                  : lastTestResult()!.triggered
                    ? "gain"
                    : "neutral"
              }
            />
            <Text style={{ color: GA.textPrimary, fontSize: 13 }}>
              {lastTestResult()!.message}
            </Text>
            <If when={lastTestResult()!.observed_value != null}>
              <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                观察值：{String(lastTestResult()!.observed_value)}
              </Text>
            </If>
          </View>
        </GoogleCard>
      </If>

      {/* Rules Section */}
      <If when={activeSection() === "rules"}>
        <View style={{ gap: 16 }}>
          {/* Create Alert Rule Form Card */}
          <If when={showCreateForm()}>
            <GoogleCard
              title="新建监控规则"
              subtitle="建议为持仓核心止损位或威科夫关键突破位设置价格突破规则"
            >
              <View style={{ gap: 12 }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  <Text style={{ color: GA.textSecondary, fontSize: 12 }}>监控范围：</Text>
                  <Each of={SCOPE_OPTIONS} key={(opt) => opt.value}>
                    {(opt) => (
                      <GoogleChip
                        label={opt().label}
                        active={targetScope() === opt().value}
                        onPress={() => handleScopeChange(opt().value)}
                      />
                    )}
                  </Each>
                </View>

                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  <Text style={{ color: GA.textSecondary, fontSize: 12 }}>监控类型：</Text>
                  <Each of={availableAlertTypes()} key={(opt) => opt.value}>
                    {(opt) => (
                      <GoogleChip
                        label={opt().label}
                        active={alertType() === opt().value}
                        onPress={() => alertType.set(opt().value)}
                      />
                    )}
                  </Each>
                </View>

                <View style={{ flexDirection: isWide() ? "row" : "column", gap: 10 }}>
                  <If when={targetScope() === "single_symbol"}>
                    <View style={{ flex: 1, gap: 6 }}>
                      <Text style={{ color: GA.textSecondary, fontSize: 12 }}>股票代码或名称</Text>
                      <StockSearchInput
                        variant="field"
                        value={targetValue()}
                        onChange={(val) => targetValue.set(val)}
                        placeholder="例如 601166 / 小米 / AAPL"
                      />
                    </View>
                  </If>

                  <If when={targetScope() === "market"}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text style={{ color: GA.textSecondary, fontSize: 12 }}>市场：</Text>
                      <GoogleChip
                        label="A 股 (cn)"
                        active={marketRegion() === "cn"}
                        onPress={() => marketRegion.set("cn")}
                      />
                      <GoogleChip
                        label="港股 (hk)"
                        active={marketRegion() === "hk"}
                        onPress={() => marketRegion.set("hk")}
                      />
                      <GoogleChip
                        label="美股 (us)"
                        active={marketRegion() === "us"}
                        onPress={() => marketRegion.set("us")}
                      />
                    </View>
                  </If>

                  <View style={{ flex: 1, gap: 6 }}>
                    <Text style={{ color: GA.textSecondary, fontSize: 12 }}>规则名称（可选）</Text>
                    <Input
                      value={ruleName()}
                      onChange={(e) => ruleName.set(e.value)}
                      placeholder="例如 小米跌破 25.5 止损提醒"
                      style={{
                        height: 42,
                        paddingHorizontal: 14,
                        borderRadius: GA.radiusInput,
                        backgroundColor: GA.canvas,
                        borderWidth: 1,
                        borderColor: GA.border,
                        color: GA.textPrimary,
                        placeholderColor: GA.textMuted,
                        fontSize: 13,
                      }}
                    />
                  </View>
                </View>

                {/* Dynamic Parameter Controls */}
                <View style={{ flexDirection: isWide() ? "row" : "column", gap: 10, alignItems: isWide() ? "flex-end" : "stretch" }}>
                  <If
                    when={
                      alertType() === "price_cross" ||
                      alertType() === "price_change_percent" ||
                      alertType() === "ma_price_cross" ||
                      alertType() === "rsi_threshold"
                    }
                  >
                    <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                      <Text style={{ color: GA.textSecondary, fontSize: 12 }}>方向：</Text>
                      <GoogleChip
                        label={alertType() === "price_change_percent" ? "上涨达到" : "上破 / 上穿"}
                        active={direction() === "above"}
                        onPress={() => direction.set("above")}
                      />
                      <GoogleChip
                        label={alertType() === "price_change_percent" ? "下跌达到" : "下破 / 下穿"}
                        active={direction() === "below"}
                        onPress={() => direction.set("below")}
                      />
                    </View>
                  </If>

                  <If
                    when={
                      alertType() === "price_cross" ||
                      alertType() === "price_change_percent" ||
                      alertType() === "volume_spike" ||
                      alertType() === "rsi_threshold" ||
                      alertType() === "market_light_score_drop"
                    }
                  >
                    <View style={{ flex: 1, gap: 6 }}>
                      <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                        {alertType() === "price_cross"
                          ? "触发价格"
                          : alertType() === "price_change_percent"
                            ? "涨跌幅阈值 (%)"
                            : alertType() === "volume_spike"
                              ? "放量倍数（如 2.0）"
                              : alertType() === "rsi_threshold"
                                ? "RSI 阈值 (0~100)"
                                : "评分骤降幅度"}
                      </Text>
                      <Input
                        value={numericParam()}
                        onChange={(e) => numericParam.set(e.value)}
                        placeholder={
                          alertType() === "price_cross"
                            ? "例如 25.50"
                            : alertType() === "price_change_percent"
                              ? "例如 5"
                              : alertType() === "volume_spike"
                                ? "例如 2.0"
                                : alertType() === "rsi_threshold"
                                  ? "例如 30"
                                  : "例如 10"
                        }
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
                          fontSize: 13,
                        }}
                      />
                    </View>
                  </If>

                  <If when={alertType() === "ma_price_cross" || alertType() === "rsi_threshold"}>
                    <View style={{ width: isWide() ? 140 : undefined, gap: 6 }}>
                      <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                        {alertType() === "ma_price_cross" ? "均线周期" : "RSI 周期"}
                      </Text>
                      <Input
                        value={secondaryParam()}
                        onChange={(e) => secondaryParam.set(e.value)}
                        placeholder="20"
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
                          fontSize: 13,
                        }}
                      />
                    </View>
                  </If>

                  <If when={alertType() === "portfolio_stop_loss"}>
                    <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                      <Text style={{ color: GA.textSecondary, fontSize: 12 }}>止损模式：</Text>
                      <GoogleChip
                        label="接近止损"
                        active={stopLossMode() === "near"}
                        onPress={() => stopLossMode.set("near")}
                      />
                      <GoogleChip
                        label="已触发止损"
                        active={stopLossMode() === "breach"}
                        onPress={() => stopLossMode.set("breach")}
                      />
                    </View>
                  </If>
                </View>

                <View
                  style={{
                    flexDirection: isWide() ? "row" : "column",
                    justifyContent: "space-between",
                    alignItems: isWide() ? "center" : "flex-start",
                    gap: 10,
                    paddingTop: 4,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text style={{ color: GA.textSecondary, fontSize: 12 }}>监控级别：</Text>
                    <Each of={SEVERITY_OPTIONS} key={(s) => s.value}>
                      {(opt) => (
                        <GoogleChip
                          label={opt().label}
                          active={severity() === opt().value}
                          onPress={() => severity.set(opt().value)}
                        />
                      )}
                    </Each>
                  </View>

                  <GoogleButton
                    label={creating() ? "保存中..." : "创建监控规则"}
                    variant="filled"
                    disabled={creating()}
                    onPress={() => void handleCreateRule()}
                  />
                </View>
              </View>
            </GoogleCard>
          </If>

          {/* Rules List */}
          <GoogleCard
            title="已配置规则"
            subtitle={`共 ${rules().length} 条监控规则`}
          >
            <If
              when={rules().length > 0}
              else={
                <View style={{ gap: 10, paddingVertical: 10 }}>
                  <Text style={{ color: GA.textSecondary, fontSize: 13 }}>
                    尚未配置监控规则。可点击右上角「+ 新建规则」为关键持仓止损位或突破位建立监控。
                  </Text>
                </View>
              }
            >
              <View style={{ gap: 10 }}>
                <Each of={rules()} key={(r) => r.id}>
                  {(rule) => (
                    <View
                      style={{
                        padding: 14,
                        borderRadius: GA.radiusInner,
                        backgroundColor: GA.canvas,
                        borderWidth: 1,
                        borderColor: GA.divider,
                        gap: 8,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: isWide() ? "row" : "column",
                          justifyContent: "space-between",
                          alignItems: isWide() ? "center" : "flex-start",
                          gap: 8,
                        }}
                      >
                        <View style={{ gap: 4 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <Text style={{ color: GA.textPrimary, fontSize: 15, fontWeight: "600" }}>
                              {rule().name || `${rule().target} 监控`}
                            </Text>
                            <StatusPill
                              label={rule().enabled ? "已启用" : "已停用"}
                              tone={rule().enabled ? "accent" : "neutral"}
                            />
                            <StatusPill
                              label={rule().severity.toUpperCase()}
                              tone={severityTone(rule().severity)}
                            />
                          </View>
                          <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                            目标：{rule().target}（{rule().target_scope}） · 类型：
                            {ALERT_TYPE_LABELS[rule().alert_type] || rule().alert_type} · 条件：
                            {formatRuleParams(rule())}
                          </Text>
                        </View>

                        <View style={{ flexDirection: "row", gap: 6 }}>
                          <GoogleButton
                            label={rule().enabled ? "停用" : "启用"}
                            variant="outlined"
                            compact
                            disabled={busyRuleId() === rule().id}
                            onPress={() => void handleToggleRule(rule())}
                          />
                          <GoogleButton
                            label="测试"
                            variant="tonal"
                            compact
                            disabled={busyRuleId() === rule().id}
                            onPress={() => void handleTestRule(rule())}
                          />
                          <GoogleButton
                            label="删除"
                            variant="danger"
                            compact
                            disabled={busyRuleId() === rule().id}
                            onPress={() => void handleDeleteRule(rule())}
                          />
                        </View>
                      </View>
                    </View>
                  )}
                </Each>
              </View>
            </If>
          </GoogleCard>
        </View>
      </If>

      {/* Triggers Section */}
      <If when={activeSection() === "triggers"}>
        <GoogleCard title="触发历史记录" subtitle={`最近 ${triggers().length} 条监控触发记录`}>
          <If
            when={triggers().length > 0}
            else={
              <Text style={{ color: GA.textSecondary, fontSize: 13, paddingVertical: 12 }}>
                暂无触发记录。当行情触及启用中的规则条件时，会在此处记录触发详情。
              </Text>
            }
          >
            <View style={{ gap: 10 }}>
              <Each of={triggers()} key={(t) => t.id}>
                {(tr) => (
                  <View
                    style={{
                      padding: 12,
                      borderRadius: GA.radiusInner,
                      backgroundColor: GA.canvas,
                      borderWidth: 1,
                      borderColor: GA.divider,
                      gap: 4,
                    }}
                  >
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <Text style={{ color: GA.textPrimary, fontSize: 14, fontWeight: "600" }}>
                        {tr().target}
                      </Text>
                      <StatusPill
                        label={tr().status}
                        tone={tr().status === "triggered" ? "gain" : "neutral"}
                      />
                    </View>
                    <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                      {tr().reason || "触发条件满足"}
                      {tr().observed_value != null ? ` · 观察值 ${tr().observed_value}` : ""}
                      {tr().threshold != null ? ` / 阈值 ${tr().threshold}` : ""}
                    </Text>
                    <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                      {formatShortTime(tr().triggered_at)}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </GoogleCard>
      </If>

      {/* Notifications Section */}
      <If when={activeSection() === "notifications"}>
        <GoogleCard title="通知推送日志" subtitle={`最近 ${notifications().length} 条推送投递日志`}>
          <If
            when={notifications().length > 0}
            else={
              <Text style={{ color: GA.textSecondary, fontSize: 13, paddingVertical: 12 }}>
                暂无通知推送日志。
              </Text>
            }
          >
            <View style={{ gap: 10 }}>
              <Each of={notifications()} key={(n) => n.id}>
                {(item) => (
                  <View
                    style={{
                      padding: 12,
                      borderRadius: GA.radiusInner,
                      backgroundColor: GA.canvas,
                      borderWidth: 1,
                      borderColor: GA.divider,
                      gap: 4,
                    }}
                  >
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <Text style={{ color: GA.textPrimary, fontSize: 14, fontWeight: "500" }}>
                        {CHANNEL_LABELS[item().channel] || item().channel}
                      </Text>
                      <StatusPill
                        label={item().success ? "成功" : item().error_code || "失败"}
                        tone={item().success ? "loss" : "warning"}
                      />
                    </View>
                    <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                      第 {item().attempt} 次尝试
                      {item().latency_ms != null ? ` · 耗时 ${item().latency_ms}ms` : ""}
                      {item().diagnostics ? ` · ${item().diagnostics}` : ""}
                    </Text>
                    <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                      {formatShortTime(item().created_at)}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </GoogleCard>
      </If>
    </View>
  );
}
