import { signal, Text, View, windowSize } from "nsh";
import { AlertDialog, Input, Switch } from "nsh/base";
import {
  dsaApi,
  type AuthStatusResponse,
  type SchedulerStatusResponse,
  type SetupStatusResponse,
  type TestLLMChannelResponse,
  type TestNotificationChannelResponse,
} from "../../api/dsa";
import {
  showNotice,
  trackSubmittedTask,
} from "../../state/appStore";
import { GA } from "../../theme/googleAccount";
import { formatShortTime } from "../../utils/format";
import {
  getNotificationChannelLabel,
  getProtocolLabel,
  LLM_PROTOCOLS,
  localizeSetupMessage,
  NOTIFICATION_TEST_CHANNELS,
} from "../../utils/settingsI18n";
import {
  GoogleButton,
  GoogleCard,
  GoogleChip,
  GoogleSelectMenu,
  StatusPill,
} from "../GooglePrimitives";

// ================= 1. First-Run Setup Status Guide =================

export function SetupStatusCard(props: {
  status: SetupStatusResponse | null;
  loading: boolean;
  firstStockCode: string;
  onRefresh: () => void | Promise<void>;
  onSelectCategory: (cat: string) => void;
}) {
  const runningSmoke = signal(false);
  const collapsed = signal(false);

  const handleRunSmoke = async () => {
    if (!props.firstStockCode || runningSmoke()) return;
    runningSmoke.set(true);
    try {
      const res = await dsaApi.analyzeStockAsync(props.firstStockCode);
      showNotice("info", res.message || `已开始试跑分析 ${props.firstStockCode}，可在顶栏任务胶囊查看进度。`);
      trackSubmittedTask(res.task_id, props.firstStockCode);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `试跑分析失败：${msg}`);
    } finally {
      runningSmoke.set(false);
    }
  };

  const checkTone = (st: string): "loss" | "warning" | "accent" | "neutral" => {
    if (st === "configured" || st === "inherited") return "loss";
    if (st === "needs_action") return "warning";
    return "neutral";
  };

  const checkLabel = (st: string): string => {
    if (st === "configured") return "已配置";
    if (st === "inherited") return "已继承";
    if (st === "needs_action") return "待配置";
    return "可选";
  };

  return (
    <GoogleCard
      title="初始化配置向导"
      subtitle={
        props.status?.is_complete
          ? "核心配置已就绪，可直接发起分析或定时任务"
          : "检查 AI 模型、自选股与通知渠道配置状态"
      }
      right={
        <View style={{ flexDirection: "row", gap: 6 }}>
          <GoogleButton
            label={props.loading ? "检测中..." : "刷新状态"}
            variant="outlined"
            compact
            disabled={props.loading}
            onPress={() => void props.onRefresh()}
          />
          <GoogleButton
            label={collapsed() ? "展开" : "收起"}
            variant="ghost"
            compact
            onPress={() => collapsed.set(!collapsed())}
          />
        </View>
      }
    >
      <If when={!collapsed()}>
        <View style={{ gap: 12 }}>
          <If when={Boolean(props.status?.checks?.length)}>
            <View style={{ gap: 8 }}>
              <Each of={props.status?.checks || []} key={(c) => c.key}>
                {(chk) => (
                  <View
                    style={{
                      padding: 12,
                      borderRadius: GA.radiusInner,
                      backgroundColor: GA.canvas,
                      borderWidth: 1,
                      borderColor: GA.divider,
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
                          {chk().title}
                        </Text>
                        <StatusPill label={checkLabel(chk().status)} tone={checkTone(chk().status)} />
                      </View>
                      <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                        {localizeSetupMessage(chk().message)}
                      </Text>
                    </View>
                    <GoogleButton
                      label="前往"
                      variant="ghost"
                      compact
                      onPress={() => props.onSelectCategory(chk().category || "base")}
                    />
                  </View>
                )}
              </Each>
            </View>
          </If>

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <GoogleChip label="配置 AI 模型" onPress={() => props.onSelectCategory("ai_model")} />
            <GoogleChip label="配置通知渠道" onPress={() => props.onSelectCategory("notification")} />
            <GoogleButton
              label={runningSmoke() ? "试跑中..." : `试跑分析 (${props.firstStockCode || "无自选股"})`}
              variant="tonal"
              compact
              disabled={!props.status?.ready_for_smoke || !props.firstStockCode || runningSmoke()}
              onPress={() => void handleRunSmoke()}
            />
          </View>
        </View>
      </If>
    </GoogleCard>
  );
}

// ================= 2. LLM Channels Editor & Connectivity Test =================

export function LLMChannelsCard(props: {
  draftMap: Record<string, string>;
  llmYamlActive: boolean;
  onSetField: (key: string, value: string) => void;
}) {
  const isWide = () => windowSize().width >= 840;
  const newName = signal("");
  const newProtocol = signal("openai");
  const newBaseUrl = signal("");
  const newApiKey = signal("");
  const newModels = signal("");
  const showAddForm = signal(false);

  const testingChannel = signal<string | null>(null);
  const discoveringChannel = signal<string | null>(null);
  const testResult = signal<{ channel: string; res: TestLLMChannelResponse } | null>(null);

  const channelNames = () =>
    (props.draftMap["LLM_CHANNELS"] || "")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

  const getField = (ch: string, suffix: string) =>
    props.draftMap[`LLM_${ch}_${suffix}`] ?? "";

  const handleAddChannel = () => {
    const clean = newName()
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, "_");
    if (!clean) {
      showNotice("warning", "请输入渠道名称（字母/数字/下划线，例如 DEEPSEEK 或 ARK）。");
      return;
    }
    const existing = channelNames();
    const nextList = existing.includes(clean) ? existing : [...existing, clean];
    props.onSetField("LLM_CHANNELS", nextList.join(","));
    props.onSetField(`LLM_${clean}_PROTOCOL`, newProtocol());
    props.onSetField(`LLM_${clean}_BASE_URL`, newBaseUrl().trim());
    if (newApiKey().trim()) {
      props.onSetField(`LLM_${clean}_API_KEY`, newApiKey().trim());
    }
    props.onSetField(`LLM_${clean}_MODELS`, newModels().trim());
    props.onSetField(`LLM_${clean}_ENABLED`, "true");
    newName.set("");
    newBaseUrl.set("");
    newApiKey.set("");
    newModels.set("");
    showAddForm.set(false);
    showNotice("info", `已在草稿中添加渠道 ${clean}，请点击页面顶部「保存配置」生效。`);
  };

  const handleRemoveChannel = (ch: string) => {
    const nextList = channelNames().filter((name) => name !== ch);
    props.onSetField("LLM_CHANNELS", nextList.join(","));
    props.onSetField(`LLM_${ch}_ENABLED`, "false");
    showNotice("info", `已从渠道列表移除 ${ch}，点击「保存配置」生效。`);
  };

  const handleTestChannel = async (ch: string) => {
    testingChannel.set(ch);
    try {
      const apiKey = getField(ch, "API_KEY");
      const models = getField(ch, "MODELS")
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean);
      const res = await dsaApi.testLLMChannel({
        name: ch,
        protocol: getField(ch, "PROTOCOL") || "openai",
        base_url: getField(ch, "BASE_URL"),
        api_key: apiKey === "******" ? "" : apiKey,
        use_saved_secret: apiKey === "******" || !apiKey,
        models,
        enabled: true,
      });
      testResult.set({ channel: ch, res });
      showNotice(
        res.success ? "success" : "error",
        res.success
          ? `渠道 ${ch} 连通正常${res.latency_ms ? `（${res.latency_ms}ms）` : ""}`
          : `渠道 ${ch} 测试失败：${res.error || res.message || "未知错误"}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `测试渠道 ${ch} 失败：${msg}`);
    } finally {
      testingChannel.set(null);
    }
  };

  const handleDiscoverModels = async (ch: string) => {
    discoveringChannel.set(ch);
    try {
      const apiKey = getField(ch, "API_KEY");
      const currentModels = getField(ch, "MODELS")
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean);
      const res = await dsaApi.discoverLLMChannelModels({
        name: ch,
        protocol: getField(ch, "PROTOCOL") || "openai",
        base_url: getField(ch, "BASE_URL"),
        api_key: apiKey === "******" ? "" : apiKey,
        use_saved_secret: apiKey === "******" || !apiKey,
        models: currentModels,
      });
      if (res.success && res.models && res.models.length > 0) {
        props.onSetField(`LLM_${ch}_MODELS`, res.models.slice(0, 12).join(","));
        showNotice("success", `已为 ${ch} 发现 ${res.models.length} 个模型并回填前 12 个。`);
      } else {
        showNotice("warning", res.error || res.message || "未发现可用模型列表。");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `发现模型失败：${msg}`);
    } finally {
      discoveringChannel.set(null);
    }
  };

  return (
    <GoogleCard
      title="LLM 模型渠道管理"
      subtitle={
        props.llmYamlActive
          ? "当前已激活 litellm_config.yaml 路由；下方也可管理渠道并测试连通性"
          : "可视化管理多个 AI 供应商渠道，支持一键测通与自动发现模型"
      }
      right={
        <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
          <If when={props.llmYamlActive}>
            <StatusPill label="YAML 路由已生效" tone="accent" />
          </If>
          <GoogleButton
            label={showAddForm() ? "收起" : "+ 新增渠道"}
            variant="tonal"
            compact
            onPress={() => showAddForm.set(!showAddForm())}
          />
        </View>
      }
    >
      <View style={{ gap: 12 }}>
        <If when={showAddForm()}>
          <View
            style={{
              padding: 14,
              borderRadius: GA.radiusInner,
              backgroundColor: GA.canvas,
              borderWidth: 1,
              borderColor: GA.accent,
              gap: 10,
            }}
          >
            <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
              新增 LLM 供应商渠道
            </Text>
            <View style={{ flexDirection: isWide() ? "row" : "column", gap: 8 }}>
              <Input
                value={newName()}
                onChange={(e) => newName.set(e.value)}
                placeholder="渠道代号（如 DEEPSEEK / ARK）"
                style={{
                  flex: 1,
                  height: 38,
                  paddingHorizontal: 10,
                  borderRadius: 10,
                  backgroundColor: GA.surface,
                  borderWidth: 1,
                  borderColor: GA.border,
                  color: GA.textPrimary,
                  placeholderColor: GA.textMuted,
                  fontSize: 13,
                }}
              />
              <GoogleSelectMenu
                accessibilityLabel="选择协议"
                items={LLM_PROTOCOLS.map((p) => ({
                  id: p.value,
                  label: p.label,
                  checked: newProtocol() === p.value,
                }))}
                onSelect={(id) => newProtocol.set(id)}
                minMenuWidth={200}
                style={{
                  height: 38,
                  paddingHorizontal: 12,
                  borderRadius: 10,
                  backgroundColor: GA.surface,
                  borderWidth: 1,
                  borderColor: GA.border,
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <Text style={{ color: GA.textPrimary, fontSize: 13 }}>
                  {LLM_PROTOCOLS.find((p) => p.value === newProtocol())?.label || newProtocol()}
                </Text>
              </GoogleSelectMenu>
            </View>
            <Input
              value={newBaseUrl()}
              onChange={(e) => newBaseUrl.set(e.value)}
              placeholder="接口地址（Base URL，例如 https://api.deepseek.com/v1）"
              style={{
                height: 38,
                paddingHorizontal: 10,
                borderRadius: 10,
                backgroundColor: GA.surface,
                borderWidth: 1,
                borderColor: GA.border,
                color: GA.textPrimary,
                placeholderColor: GA.textMuted,
                fontSize: 13,
              }}
            />
            <View style={{ flexDirection: isWide() ? "row" : "column", gap: 8 }}>
              <Input
                value={newApiKey()}
                onChange={(e) => newApiKey.set(e.value)}
                masked
                placeholder="API Key"
                style={{
                  flex: 1,
                  height: 38,
                  paddingHorizontal: 10,
                  borderRadius: 10,
                  backgroundColor: GA.surface,
                  borderWidth: 1,
                  borderColor: GA.border,
                  color: GA.textPrimary,
                  placeholderColor: GA.textMuted,
                  fontSize: 13,
                }}
              />
              <Input
                value={newModels()}
                onChange={(e) => newModels.set(e.value)}
                placeholder="模型列表（逗号分隔，如 deepseek-chat）"
                style={{
                  flex: 1,
                  height: 38,
                  paddingHorizontal: 10,
                  borderRadius: 10,
                  backgroundColor: GA.surface,
                  borderWidth: 1,
                  borderColor: GA.border,
                  color: GA.textPrimary,
                  placeholderColor: GA.textMuted,
                  fontSize: 13,
                }}
              />
            </View>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <GoogleButton label="取消" variant="outlined" compact onPress={() => showAddForm.set(false)} />
              <GoogleButton label="加入草稿" variant="filled" compact onPress={handleAddChannel} />
            </View>
          </View>
        </If>

        <If
          when={channelNames().length > 0}
          else={
            <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
              当前未配置自定义模型渠道{props.llmYamlActive ? "（正使用 litellm_config.yaml）" : "，可点击右上角「+ 新增渠道」或在下方填写 API Key"}。
            </Text>
          }
        >
          <View style={{ gap: 10 }}>
            <Each of={channelNames()} key={(ch) => ch}>
              {(ch) => (
                <View
                  style={{
                    padding: 12,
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
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Text style={{ color: GA.textPrimary, fontSize: 14, fontWeight: "600" }}>
                        {ch()}
                      </Text>
                      <StatusPill
                        label={getProtocolLabel(getField(ch(), "PROTOCOL") || "openai")}
                        tone="accent"
                      />
                    </View>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      <GoogleButton
                        label={discoveringChannel() === ch() ? "发现中..." : "发现模型"}
                        variant="outlined"
                        compact
                        disabled={discoveringChannel() === ch()}
                        onPress={() => void handleDiscoverModels(ch())}
                      />
                      <GoogleButton
                        label={testingChannel() === ch() ? "测试中..." : "测试连通"}
                        variant="tonal"
                        compact
                        disabled={testingChannel() === ch()}
                        onPress={() => void handleTestChannel(ch())}
                      />
                      <GoogleButton
                        label="移除"
                        variant="danger"
                        compact
                        onPress={() => handleRemoveChannel(ch())}
                      />
                    </View>
                  </View>

                  <Input
                    value={getField(ch(), "BASE_URL")}
                    onChange={(e) => props.onSetField(`LLM_${ch()}_BASE_URL`, e.value)}
                    placeholder="接口地址（Base URL）"
                    style={{
                      height: 36,
                      paddingHorizontal: 10,
                      borderRadius: 10,
                      backgroundColor: GA.surface,
                      borderWidth: 1,
                      borderColor: GA.border,
                      color: GA.textPrimary,
                      placeholderColor: GA.textMuted,
                      fontSize: 12,
                    }}
                  />
                  <Input
                    value={getField(ch(), "MODELS")}
                    onChange={(e) => props.onSetField(`LLM_${ch()}_MODELS`, e.value)}
                    placeholder="模型列表（逗号分隔）"
                    style={{
                      height: 36,
                      paddingHorizontal: 10,
                      borderRadius: 10,
                      backgroundColor: GA.surface,
                      borderWidth: 1,
                      borderColor: GA.border,
                      color: GA.textPrimary,
                      placeholderColor: GA.textMuted,
                      fontSize: 12,
                    }}
                  />
                </View>
              )}
            </Each>
          </View>
        </If>

        <If when={testResult() !== null}>
          <Text
            style={{
              color: testResult()!.res.success ? GA.loss : GA.danger,
              fontSize: 12,
            }}
          >
            最近测试（{testResult()!.channel}）：
            {testResult()!.res.success
              ? testResult()!.res.message || "连接成功"
              : testResult()!.res.error || testResult()!.res.message || "连接失败"}
          </Text>
        </If>
      </View>
    </GoogleCard>
  );
}

// ================= 3. Notification Channel Live Test Panel =================

export function NotificationTestCard(props: {
  draftItems: Array<{ key: string; value: string }>;
  maskToken: string;
}) {
  const isWide = () => windowSize().width >= 840;
  const channel = signal("wechat");
  const title = signal("观星投研 通知测试");
  const content = signal("这是一条来自观星投研设置页的实时推送连通性测试消息。");
  const testing = signal(false);
  const result = signal<TestNotificationChannelResponse | null>(null);

  const handleSendTest = async () => {
    if (testing()) return;
    testing.set(true);
    result.set(null);
    try {
      const res = await dsaApi.testNotificationChannel({
        channel: channel(),
        items: props.draftItems,
        mask_token: props.maskToken,
        title: title().trim() || "观星投研 通知测试",
        content: content().trim() || "测试消息",
        timeout_seconds: 20,
      });
      result.set(res);
      showNotice(
        res.success ? "success" : "error",
        res.success
          ? `通知渠道「${getNotificationChannelLabel(channel())}」发送成功${res.latency_ms ? `（${res.latency_ms}ms）` : ""}`
          : `通知测试失败：${res.error || res.message || "请检查渠道配置"}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `发送测试消息失败：${msg}`);
    } finally {
      testing.set(false);
    }
  };

  return (
    <GoogleCard
      title="通知渠道实时测试"
      subtitle="使用当前草稿配置直接发送一条测试推送，无需先重启服务"
      right={
        <GoogleButton
          label={testing() ? "发送中..." : "发送测试消息"}
          variant="filled"
          compact
          disabled={testing()}
          onPress={() => void handleSendTest()}
        />
      }
    >
      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: isWide() ? "row" : "column", gap: 10 }}>
          <GoogleSelectMenu
            accessibilityLabel="选择测试渠道"
            items={NOTIFICATION_TEST_CHANNELS.map((c) => ({
              id: c.value,
              label: c.label,
              checked: channel() === c.value,
            }))}
            onSelect={(id) => channel.set(id)}
            minMenuWidth={210}
            style={{
              height: 40,
              minWidth: 180,
              paddingHorizontal: 14,
              borderRadius: GA.radiusInput,
              backgroundColor: GA.canvas,
              borderWidth: 1,
              borderColor: GA.border,
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <Text style={{ color: GA.textPrimary, fontSize: 13 }}>
              {NOTIFICATION_TEST_CHANNELS.find((c) => c.value === channel())?.label || channel()}
            </Text>
          </GoogleSelectMenu>

          <Input
            value={title()}
            onChange={(e) => title.set(e.value)}
            placeholder="测试消息标题"
            style={{
              flex: 1,
              height: 40,
              paddingHorizontal: 12,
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

        <Input
          value={content()}
          onChange={(e) => content.set(e.value)}
          placeholder="测试消息内容"
          style={{
            height: 40,
            paddingHorizontal: 12,
            borderRadius: GA.radiusInput,
            backgroundColor: GA.canvas,
            borderWidth: 1,
            borderColor: GA.border,
            color: GA.textPrimary,
            placeholderColor: GA.textMuted,
            fontSize: 13,
          }}
        />

        <If when={result() !== null}>
          <Text style={{ color: result()!.success ? GA.loss : GA.danger, fontSize: 12 }}>
            {result()!.success
              ? `发送成功：${result()!.message || "已投递"}`
              : `发送失败：${result()!.error || result()!.message || "请检查 Webhook 或 Token"}`}
          </Text>
        </If>
      </View>
    </GoogleCard>
  );
}

// ================= 4. Scheduler Settings & Status Card =================

export function SchedulerSettingsCard(props: {
  draftMap: Record<string, string>;
  onSetField: (key: string, value: string) => void;
}) {
  const status = signal<SchedulerStatusResponse | null>(null);
  const loadingStatus = signal(false);
  const runningNow = signal(false);

  const loadStatus = async () => {
    loadingStatus.set(true);
    try {
      const res = await dsaApi.getSchedulerStatus();
      status.set(res);
    } catch {
      // Non-fatal if scheduler endpoint is disabled
    } finally {
      loadingStatus.set(false);
    }
  };

  void loadStatus();

  const enabled = () =>
    (props.draftMap["SCHEDULE_ENABLED"] || "false").trim().toLowerCase() === "true";

  const timeValue = () =>
    props.draftMap["SCHEDULE_TIMES"] ?? props.draftMap["SCHEDULE_TIME"] ?? "18:00";

  const timeKey = () =>
    props.draftMap["SCHEDULE_TIMES"] !== undefined ? "SCHEDULE_TIMES" : "SCHEDULE_TIME";

  const handleRunNow = async () => {
    if (runningNow()) return;
    runningNow.set(true);
    try {
      const res = await dsaApi.runSchedulerNow();
      showNotice("success", res.message || "已触发一次定时分析任务。");
      await loadStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `立即执行失败：${msg}`);
    } finally {
      runningNow.set(false);
    }
  };

  return (
    <GoogleCard
      title="定时任务调度"
      subtitle="配置每日自动分析时间点并查看调度器实时运行状态（也可在「自选」顶栏直接设置）"
      right={
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <GoogleButton
            label={loadingStatus() ? "刷新中..." : "刷新状态"}
            variant="outlined"
            compact
            disabled={loadingStatus()}
            onPress={() => void loadStatus()}
          />
          <GoogleButton
            label={runningNow() ? "执行中..." : "立即运行一次"}
            variant="tonal"
            compact
            disabled={runningNow()}
            onPress={() => void handleRunNow()}
          />
        </View>
      }
    >
      <View style={{ gap: 12 }}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            padding: 12,
            borderRadius: GA.radiusInner,
            backgroundColor: GA.canvas,
            borderWidth: 1,
            borderColor: GA.divider,
          }}
        >
          <View style={{ gap: 2 }}>
            <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "500" }}>
              启用定时自动分析
            </Text>
            <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
              运行状态：{status()?.running ? "运行中" : status()?.enabled ? "已启用" : "未启用"}
            </Text>
          </View>
          <Switch
            checked={enabled()}
            onChange={(e) => props.onSetField("SCHEDULE_ENABLED", e.checked ? "true" : "false")}
            trackStyle={{
              width: 44,
              height: 24,
              borderRadius: 12,
              padding: 2,
              backgroundColor: enabled() ? GA.pillActiveBg : GA.surfaceElevated,
              borderWidth: 1,
              borderColor: enabled() ? GA.accent : GA.borderStrong,
              justifyContent: "center",
            }}
            thumbStyle={{
              width: 18,
              height: 18,
              borderRadius: 9,
              backgroundColor: enabled() ? GA.accent : GA.textSecondary,
              alignSelf: enabled() ? "flex-end" : "flex-start",
            }}
          />
        </View>

        <View style={{ gap: 6 }}>
          <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
            每日执行时间（HH:MM，多个时间用英文逗号分隔，如 11:45,18:00）
          </Text>
          <Input
            value={timeValue()}
            onChange={(e) => props.onSetField(timeKey(), e.value)}
            placeholder="18:00"
            style={{
              height: 40,
              paddingHorizontal: 12,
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

        <If when={status() !== null}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <StatusPill
              label={`下次执行：${status()!.next_run_at ? formatShortTime(status()!.next_run_at) : "--"}`}
            />
            <StatusPill
              label={`上次成功：${status()!.last_success_at ? formatShortTime(status()!.last_success_at) : "--"}`}
            />
            <If when={Boolean(status()!.last_error)}>
              <StatusPill label={`最近错误：${status()!.last_error}`} tone="warning" />
            </If>
          </View>
        </If>
      </View>
    </GoogleCard>
  );
}

// ================= 5. Admin Auth & .env Backup/Restore =================

export function AuthAndEnvCard(props: {
  configVersion: string;
  onReloadConfig: () => Promise<void>;
}) {
  const authStatus = signal<AuthStatusResponse | null>(null);
  const currentPwd = signal("");
  const newPwd = signal("");
  const confirmPwd = signal("");
  const changingPwd = signal(false);

  const envExportText = signal<string | null>(null);
  const envImportText = signal("");
  const showImportBox = signal(false);
  const envBusy = signal(false);

  void dsaApi
    .getAuthStatus()
    .then((res) => authStatus.set(res))
    .catch(() => {});

  const handleChangePassword = async () => {
    if (!currentPwd() || !newPwd()) {
      showNotice("warning", "请填写当前密码与新密码。");
      return;
    }
    if (newPwd() !== confirmPwd()) {
      showNotice("warning", "两次输入的新密码不一致。");
      return;
    }
    changingPwd.set(true);
    try {
      await dsaApi.changeAdminPassword(currentPwd(), newPwd(), confirmPwd());
      currentPwd.set("");
      newPwd.set("");
      confirmPwd.set("");
      showNotice("success", "管理员密码已更新。");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `修改密码失败：${msg}`);
    } finally {
      changingPwd.set(false);
    }
  };

  const handleExportEnv = async () => {
    envBusy.set(true);
    try {
      const res = await dsaApi.exportSystemConfig();
      envExportText.set(res.content || "");
      showNotice("success", "已生成 .env 配置备份，可直接复制保存。");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `导出 .env 失败：${msg}`);
    } finally {
      envBusy.set(false);
    }
  };

  const handleImportEnv = async () => {
    const content = envImportText().trim();
    if (!content) {
      showNotice("warning", "请先粘贴要导入的 .env 配置内容。");
      return;
    }
    const confirm = await AlertDialog.show({
      title: "确认导入 .env 配置",
      description: "导入将覆盖当前后端 .env 中的对应配置并立即热重载，是否继续？",
      actions: [
        { id: "cancel", label: "取消", role: "cancel" },
        { id: "import", label: "确认导入", role: "destructive" },
      ],
    });
    if (confirm.action !== "import") return;
    envBusy.set(true);
    try {
      await dsaApi.importSystemConfig(props.configVersion, content);
      envImportText.set("");
      showImportBox.set(false);
      showNotice("success", ".env 配置已导入并热重载。");
      await props.onReloadConfig();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `导入 .env 失败：${msg}`);
    } finally {
      envBusy.set(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      {/* Auth & Password */}
      <GoogleCard
        title="安全与访问认证"
        subtitle="管理 Web 端管理员登录状态与密码"
        right={
          <StatusPill
            label={authStatus()?.auth_enabled ? "认证已开启" : "本地免密模式"}
            tone={authStatus()?.auth_enabled ? "accent" : "neutral"}
          />
        }
      >
        <If
          when={Boolean(authStatus()?.auth_enabled && authStatus()?.password_changeable)}
          else={
            <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
              当前为本地免密运行模式或环境变量锁定密码模式。如需开启 Web 登录保护，可在下方系统配置中开启「启用后台登录鉴权」。
            </Text>
          }
        >
          <View style={{ gap: 10 }}>
            <Input
              value={currentPwd()}
              onChange={(e) => currentPwd.set(e.value)}
              masked
              placeholder="当前密码"
              style={{
                height: 40,
                paddingHorizontal: 12,
                borderRadius: GA.radiusInput,
                backgroundColor: GA.canvas,
                borderWidth: 1,
                borderColor: GA.border,
                color: GA.textPrimary,
                placeholderColor: GA.textMuted,
                fontSize: 13,
              }}
            />
            <Input
              value={newPwd()}
              onChange={(e) => newPwd.set(e.value)}
              masked
              placeholder="新密码"
              style={{
                height: 40,
                paddingHorizontal: 12,
                borderRadius: GA.radiusInput,
                backgroundColor: GA.canvas,
                borderWidth: 1,
                borderColor: GA.border,
                color: GA.textPrimary,
                placeholderColor: GA.textMuted,
                fontSize: 13,
              }}
            />
            <Input
              value={confirmPwd()}
              onChange={(e) => confirmPwd.set(e.value)}
              masked
              placeholder="再次输入新密码"
              style={{
                height: 40,
                paddingHorizontal: 12,
                borderRadius: GA.radiusInput,
                backgroundColor: GA.canvas,
                borderWidth: 1,
                borderColor: GA.border,
                color: GA.textPrimary,
                placeholderColor: GA.textMuted,
                fontSize: 13,
              }}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
              <GoogleButton
                label={changingPwd() ? "更新中..." : "更新密码"}
                variant="tonal"
                compact
                disabled={changingPwd()}
                onPress={() => void handleChangePassword()}
              />
            </View>
          </View>
        </If>
      </GoogleCard>

      {/* .env Backup & Import */}
      <GoogleCard
        title="配置备份与恢复（.env）"
        subtitle="导出当前后端 .env 内容或粘贴历史配置一键导入"
        right={
          <View style={{ flexDirection: "row", gap: 6 }}>
            <GoogleButton
              label={envBusy() ? "处理中..." : "导出 .env"}
              variant="outlined"
              compact
              disabled={envBusy()}
              onPress={() => void handleExportEnv()}
            />
            <GoogleButton
              label={showImportBox() ? "收起导入" : "导入 .env"}
              variant="tonal"
              compact
              onPress={() => showImportBox.set(!showImportBox())}
            />
          </View>
        }
      >
        <View style={{ gap: 10 }}>
          <If when={envExportText() !== null}>
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ color: GA.accent, fontSize: 12 }}>导出内容（可全选复制保存）：</Text>
                <GoogleButton label="关闭预览" variant="ghost" compact onPress={() => envExportText.set(null)} />
              </View>
              <Input
                value={envExportText() || ""}
                multiline
                readonly
                style={{
                  minHeight: 110,
                  padding: 10,
                  borderRadius: GA.radiusInput,
                  backgroundColor: GA.canvas,
                  borderWidth: 1,
                  borderColor: GA.border,
                  color: GA.textSecondary,
                  fontSize: 12,
                }}
              />
            </View>
          </If>

          <If when={showImportBox()}>
            <View style={{ gap: 8 }}>
              <Input
                value={envImportText()}
                onChange={(e) => envImportText.set(e.value)}
                multiline
                placeholder="在此粘贴 .env 文本内容（配置键=配置值）..."
                style={{
                  minHeight: 110,
                  padding: 10,
                  borderRadius: GA.radiusInput,
                  backgroundColor: GA.canvas,
                  borderWidth: 1,
                  borderColor: GA.accent,
                  color: GA.textPrimary,
                  placeholderColor: GA.textMuted,
                  fontSize: 12,
                }}
              />
              <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                <GoogleButton
                  label={envBusy() ? "导入中..." : "执行导入并热重载"}
                  variant="filled"
                  compact
                  disabled={envBusy()}
                  onPress={() => void handleImportEnv()}
                />
              </View>
            </View>
          </If>
        </View>
      </GoogleCard>
    </View>
  );
}
