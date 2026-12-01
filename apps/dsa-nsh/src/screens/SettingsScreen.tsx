import { computed, Scroll, signal, Text, View, windowSize } from "nsh";
import { Button, Input } from "nsh/base";
import { saveApiBaseUrl, serverBaseUrl } from "../api/client";
import {
  dsaApi,
  type ConfigValidationIssue,
  type SetupStatusResponse,
  type SystemConfigCategorySchema,
  type SystemConfigItem,
} from "../api/dsa";
import {
  GoogleButton,
  GoogleCard,
  GoogleChip,
  PastelIconBadge,
  StatusPill,
} from "../components/GooglePrimitives";
import {
  AuthAndEnvCard,
  LLMChannelsCard,
  NotificationTestCard,
  SchedulerSettingsCard,
  SetupStatusCard,
} from "../components/settings/SettingsExtras";
import { SettingsFieldRow } from "../components/settings/SettingsFieldRow";
import { refreshDashboardAll, registerTabRefresh, showNotice } from "../state/appStore";
import { GA } from "../theme/googleAccount";
import {
  CATEGORY_ORDER,
  ESSENTIAL_SETTING_KEYS,
  getCategoryMeta,
  getFieldDescription,
  getFieldTitle,
} from "../utils/settingsI18n";

const SCHEDULER_KEYS = new Set([
  "SCHEDULE_ENABLED",
  "SCHEDULE_TIME",
  "SCHEDULE_TIMES",
  "SCHEDULE_RUN_IMMEDIATELY",
]);

const activeCategory = signal<string>("base");
const showEssentialOnly = signal<boolean>(false);

export function SettingsScreen() {
  const isWide = () => windowSize().width >= 840;

  // Cross-platform backend server URL (for Android / remote host)
  const urlDraft = signal(serverBaseUrl());
  const testingConn = signal(false);
  const connStatus = signal<string>("未检测");

  // Full schema-driven system config state (matching original SettingsPage)
  const configVersion = signal<string>("");
  const maskToken = signal<string>("******");
  const llmYamlActive = signal<boolean>(false);
  const configItems = signal<SystemConfigItem[]>([]);
  const schemaCategories = signal<SystemConfigCategorySchema[]>([]);
  const draftMap = signal<Record<string, string>>({});
  const originalMap = signal<Record<string, string>>({});

  const searchQuery = signal<string>("");

  const configLoading = signal(false);
  const configValidating = signal(false);
  const configSaving = signal(false);
  const validationIssues = signal<ConfigValidationIssue[]>([]);

  const setupStatus = signal<SetupStatusResponse | null>(null);
  const setupLoading = signal(false);

  const loadSetupStatus = async () => {
    setupLoading.set(true);
    try {
      const res = await dsaApi.getSetupStatus();
      setupStatus.set(res);
    } catch {
      // Optional endpoint in mock/offline environments
    } finally {
      setupLoading.set(false);
    }
  };

  const loadConfig = async () => {
    configLoading.set(true);
    validationIssues.set([]);
    try {
      const [cfgRes, schemaRes] = await Promise.allSettled([
        dsaApi.getSystemConfig(true),
        dsaApi.getSystemConfigSchema(),
      ]);
      if (cfgRes.status === "fulfilled") {
        const cfg = cfgRes.value;
        configVersion.set(cfg.config_version || "");
        maskToken.set(cfg.mask_token || "******");
        llmYamlActive.set(Boolean(cfg.llm_yaml_active));
        const items = cfg.items || [];
        configItems.set(items);
        const map: Record<string, string> = {};
        for (const it of items) {
          map[it.key] = String(it.value ?? "");
        }
        originalMap.set({ ...map });
        draftMap.set({ ...map });
      } else {
        const err = cfgRes.reason;
        const msg = err instanceof Error ? err.message : String(err);
        showNotice("error", `读取系统配置失败：${msg}`);
      }
      if (schemaRes.status === "fulfilled") {
        schemaCategories.set(schemaRes.value.categories || []);
      }
    } finally {
      configLoading.set(false);
    }
  };

  registerTabRefresh("settings", async () => {
    await Promise.all([loadConfig(), loadSetupStatus()]);
  });
  void loadConfig();
  void loadSetupStatus();

  const updateDraftValue = (key: string, value: string) => {
    draftMap.update((prev) => ({ ...prev, [key]: value }));
  };

  const dirtyItems = computed<Array<{ key: string; value: string }>>(() => {
    const draft = draftMap();
    const orig = originalMap();
    const changed: Array<{ key: string; value: string }> = [];
    for (const key of Object.keys(draft)) {
      if ((draft[key] ?? "") !== (orig[key] ?? "")) {
        changed.push({ key, value: draft[key] ?? "" });
      }
    }
    return changed;
  });

  const issueByKey = computed<Record<string, ConfigValidationIssue[]>>(() => {
    const grouped: Record<string, ConfigValidationIssue[]> = {};
    for (const issue of validationIssues()) {
      if (!grouped[issue.key]) grouped[issue.key] = [];
      grouped[issue.key].push(issue);
    }
    return grouped;
  });

  const categoriesList = computed<Array<{ category: string; title: string; description: string; count: number }>>(() => {
    const items = configItems();
    const counts: Record<string, number> = {};
    for (const it of items) {
      const cat = it.schema?.category || "uncategorized";
      counts[cat] = (counts[cat] || 0) + 1;
    }

    const fromSchema = schemaCategories().map((c) => c.category);
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const cat of [...CATEGORY_ORDER, ...fromSchema, ...Object.keys(counts)]) {
      if (seen.has(cat)) continue;
      if (cat === "uncategorized" && !(counts[cat] > 0)) continue;
      seen.add(cat);
      ordered.push(cat);
    }

    return ordered.map((cat) => {
      const schemaCat = schemaCategories().find((c) => c.category === cat);
      const meta = getCategoryMeta(cat, schemaCat?.title, schemaCat?.description || undefined);
      return {
        category: cat,
        title: meta.title,
        description: meta.description,
        count: counts[cat] || 0,
      };
    });
  });

  const visibleItems = computed<SystemConfigItem[]>(() => {
    const q = searchQuery().trim().toLowerCase();
    const cat = activeCategory();
    const essentialOnly = showEssentialOnly();
    const all = configItems();

    const filtered = all.filter((item) => {
      const itemCat = item.schema?.category || "uncategorized";
      if (!q && itemCat !== cat) return false;
      if (!q && cat === "system" && SCHEDULER_KEYS.has(item.key)) return false;
      if (!q && cat === "ai_model" && item.key === "LLM_CHANNELS") return false;
      if (essentialOnly && !q && !ESSENTIAL_SETTING_KEYS.has(item.key)) return false;
      if (q) {
        const titleZh = getFieldTitle(item.key, item.schema?.title).toLowerCase();
        const descZh = getFieldDescription(item.key, item.schema?.description).toLowerCase();
        const descRaw = (item.schema?.description || "").toLowerCase();
        return (
          item.key.toLowerCase().includes(q) ||
          titleZh.includes(q) ||
          descZh.includes(q) ||
          descRaw.includes(q)
        );
      }
      return true;
    });

    filtered.sort(
      (a, b) =>
        (a.schema?.display_order ?? 9999) - (b.schema?.display_order ?? 9999) ||
        a.key.localeCompare(b.key),
    );
    return filtered;
  });

  const firstStockCode = computed<string>(() => {
    const raw = draftMap()["STOCK_LIST"] || "";
    const first = raw
      .split(/[,，\n\s]+/)
      .map((s) => s.trim())
      .find(Boolean);
    return first || "";
  });

  const handleResetDrafts = () => {
    draftMap.set({ ...originalMap() });
    validationIssues.set([]);
    showNotice("info", "已还原所有未保存的修改。");
  };

  const handleValidate = async () => {
    const itemsToCheck = dirtyItems();
    if (itemsToCheck.length === 0) {
      showNotice("info", "当前没有未保存的修改。");
      return;
    }
    configValidating.set(true);
    try {
      const res = await dsaApi.validateSystemConfig(itemsToCheck);
      validationIssues.set(res.issues || []);
      if (res.valid) {
        showNotice("success", `校验通过（共 ${itemsToCheck.length} 项修改）。`);
      } else {
        showNotice("warning", `发现 ${(res.issues || []).length} 项配置校验问题，请按提示修改。`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `校验配置失败：${msg}`);
    } finally {
      configValidating.set(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!configVersion()) {
      showNotice("warning", "请先刷新加载当前配置版本后再保存。");
      return;
    }
    const itemsToSave = dirtyItems();
    if (itemsToSave.length === 0) {
      showNotice("info", "当前没有需要保存的配置变更。");
      return;
    }
    configSaving.set(true);
    validationIssues.set([]);
    try {
      const res = await dsaApi.updateSystemConfig(configVersion(), itemsToSave, maskToken());
      if (res.config_version) {
        configVersion.set(res.config_version);
      }
      showNotice("success", `已保存 ${itemsToSave.length} 项配置并热重载生效。`);
      await Promise.all([loadConfig(), loadSetupStatus()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showNotice("error", `保存配置失败：${msg}`);
    } finally {
      configSaving.set(false);
    }
  };

  const handleTestConnection = async () => {
    testingConn.set(true);
    try {
      const health = await dsaApi.health();
      const statusText = (health.status || "").trim().toLowerCase();
      connStatus.set(
        !statusText || statusText === "ok" || statusText === "healthy"
          ? "连接正常"
          : `连接正常（${health.status}）`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      connStatus.set(`连接失败：${msg}`);
    } finally {
      testingConn.set(false);
    }
  };

  const handleSaveServerUrl = async () => {
    const saved = await saveApiBaseUrl(urlDraft());
    urlDraft.set(saved);
    showNotice("success", saved ? `已保存后端地址：${saved}` : "已切换为当前同源地址（Web 默认）");
    await handleTestConnection();
    void refreshDashboardAll();
    void loadConfig();
    void loadSetupStatus();
  };

  const currentCategoryMeta = () => {
    const found = categoriesList().find((c) => c.category === activeCategory());
    return found || getCategoryMeta(activeCategory());
  };

  return (
    <View style={{ gap: 18 }}>
      {/* Top Header + Save / Validate / Reset Bar */}
      <View
        style={{
          flexDirection: isWide() ? "row" : "column",
          alignItems: isWide() ? "center" : "flex-start",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Text style={{ color: GA.textPrimary, fontSize: 24, fontWeight: "500" }}>
              系统设置
            </Text>
            <If when={dirtyItems().length > 0}>
              <StatusPill label={`有 ${dirtyItems().length} 项未保存更改`} tone="warning" />
            </If>
          </View>
          <Text style={{ color: GA.textSecondary, fontSize: 13 }}>
            全量系统配置管理，支持分类浏览、实时搜索、渠道测通与热重载
          </Text>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <If when={dirtyItems().length > 0}>
            <GoogleButton
              label="重置修改"
              variant="outlined"
              compact
              onPress={handleResetDrafts}
            />
          </If>
          <GoogleButton
            label={configValidating() ? "校验中..." : "校验"}
            variant="tonal"
            compact
            disabled={configValidating() || dirtyItems().length === 0}
            onPress={() => void handleValidate()}
          />
          <GoogleButton
            label={configSaving() ? "保存中..." : "保存配置"}
            variant="filled"
            compact
            disabled={configSaving() || dirtyItems().length === 0}
            onPress={() => void handleSaveConfig()}
          />
        </View>
      </View>

      {/* Search & Mode Toggle Row */}
      <View style={{ flexDirection: isWide() ? "row" : "column", gap: 10, alignItems: isWide() ? "center" : "stretch" }}>
        <View
          style={{
            flex: 1,
            height: 44,
            borderRadius: GA.radiusPill,
            backgroundColor: GA.surfaceElevated,
            borderWidth: 1,
            borderColor: GA.border,
            paddingLeft: 16,
            paddingRight: 10,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Text style={{ color: GA.textSecondary, fontSize: 15 }}>⌕</Text>
          <Input
            value={searchQuery()}
            onChange={(e) => searchQuery.set(e.value)}
            placeholder="跨分类搜索配置项（按名称、配置键或说明，如 飞书 / 模型 / Tushare）"
            style={{
              flex: 1,
              height: 38,
              color: GA.textPrimary,
              placeholderColor: GA.textMuted,
              fontSize: 13,
              backgroundColor: "transparent",
            }}
          />
          <If when={Boolean(searchQuery().trim())}>
            <GoogleButton label="清除" variant="ghost" compact onPress={() => searchQuery.set("")} />
          </If>
        </View>

        <View style={{ flexDirection: "row", gap: 6 }}>
          <GoogleChip
            label="全部配置"
            active={!showEssentialOnly()}
            onPress={() => showEssentialOnly.set(false)}
          />
          <GoogleChip
            label="常用精简"
            active={showEssentialOnly()}
            onPress={() => showEssentialOnly.set(true)}
          />
        </View>
      </View>

      {/* Main Layout: Category Nav + Content */}
      <View style={{ flexDirection: isWide() ? "row" : "column", gap: 16, alignItems: "flex-start" }}>
        {/* Left Category Rail (Wide) / Horizontal Scroll Strip (Mobile) */}
        <If
          when={isWide()}
          else={
            <Scroll
              horizontal
              style={{ width: "100%" }}
              contentStyle={{ flexDirection: "row", gap: 6, paddingBottom: 4 }}
            >
              <Each of={categoriesList()} key={(c) => c.category}>
                {(cat) => (
                  <GoogleChip
                    label={`${cat().title} (${cat().count})`}
                    active={!searchQuery().trim() && activeCategory() === cat().category}
                    onPress={() => {
                      searchQuery.set("");
                      activeCategory.set(cat().category);
                    }}
                  />
                )}
              </Each>
            </Scroll>
          }
        >
          <View
            style={{
              width: 232,
              flexShrink: 0,
              backgroundColor: GA.surface,
              borderRadius: GA.radiusCard,
              borderWidth: 1,
              borderColor: GA.border,
              padding: 10,
              gap: 4,
            }}
          >
            <Text style={{ color: GA.textMuted, fontSize: 11, paddingHorizontal: 10, paddingVertical: 6 }}>
              配置分类
            </Text>
            <Each of={categoriesList()} key={(c) => c.category}>
              {(cat) => {
                const selected = () => !searchQuery().trim() && activeCategory() === cat().category;
                const meta = () => getCategoryMeta(cat().category);
                return (
                  <Button
                    onPress={() => {
                      searchQuery.set("");
                      activeCategory.set(cat().category);
                    }}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 10,
                      borderRadius: GA.radiusPill,
                      backgroundColor: selected() ? GA.pillActiveBg : "transparent",
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                      <PastelIconBadge
                        glyph={meta().glyph}
                        bg={selected() ? GA.pillActiveIconBg : meta().iconBg}
                        fg={selected() ? GA.pillActiveIconFg : meta().iconFg}
                        size={26}
                      />
                      <Text
                        style={{
                          color: selected() ? GA.pillActiveText : GA.textPrimary,
                          fontSize: 13,
                          fontWeight: selected() ? "600" : "400",
                        }}
                      >
                        {cat().title}
                      </Text>
                    </View>
                    <Text
                      style={{
                        color: selected() ? GA.pillActiveText : GA.textMuted,
                        fontSize: 11,
                      }}
                    >
                      {cat().count}
                    </Text>
                  </Button>
                );
              }}
            </Each>
          </View>
        </If>

        {/* Right Category Panels & Dynamic Schema Fields */}
        <View style={{ flex: 1, width: "100%", gap: 14 }}>
          {/* Category-Specific Enhanced Panels (hidden while cross-category searching) */}
          <If when={!searchQuery().trim() && activeCategory() === "base"}>
            <SetupStatusCard
              status={setupStatus()}
              loading={setupLoading()}
              firstStockCode={firstStockCode()}
              onRefresh={loadSetupStatus}
              onSelectCategory={(cat) => activeCategory.set(cat)}
            />
          </If>

          <If when={!searchQuery().trim() && activeCategory() === "ai_model"}>
            <LLMChannelsCard
              draftMap={draftMap()}
              llmYamlActive={llmYamlActive()}
              onSetField={updateDraftValue}
            />
          </If>

          <If when={!searchQuery().trim() && activeCategory() === "notification"}>
            <NotificationTestCard
              draftItems={Object.entries(draftMap()).map(([key, value]) => ({ key, value }))}
              maskToken={maskToken()}
            />
          </If>

          <If when={!searchQuery().trim() && activeCategory() === "system"}>
            <View style={{ gap: 14 }}>
              <SchedulerSettingsCard draftMap={draftMap()} onSetField={updateDraftValue} />

              {/* Backend Connection Card */}
              <GoogleCard
                title="后端服务连接"
                subtitle="本机浏览器访问可留空；远程或手机端填写服务端地址（如 http://192.168.1.10:8000）"
              >
                <View style={{ gap: 10 }}>
                  <View style={{ flexDirection: isWide() ? "row" : "column", gap: 8 }}>
                    <Input
                      value={urlDraft()}
                      onChange={(e) => urlDraft.set(e.value)}
                      placeholder="本机留空；远程访问填 http://192.168.x.x:8000"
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
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      <GoogleButton
                        label={testingConn() ? "检测中..." : "测试连接"}
                        variant="outlined"
                        compact
                        disabled={testingConn()}
                        onPress={() => void handleTestConnection()}
                      />
                      <GoogleButton
                        label="保存地址"
                        variant="filled"
                        compact
                        onPress={() => void handleSaveServerUrl()}
                      />
                    </View>
                  </View>
                  <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                    当前状态：{connStatus()}
                  </Text>
                </View>
              </GoogleCard>

              <AuthAndEnvCard configVersion={configVersion()} onReloadConfig={loadConfig} />
            </View>
          </If>

          {/* Dynamic Schema Fields List */}
          <GoogleCard
            title={
              searchQuery().trim()
                ? `搜索结果（${visibleItems().length} 项）`
                : currentCategoryMeta().title
            }
            subtitle={
              searchQuery().trim()
                ? `匹配关键字「${searchQuery().trim()}」的跨分类配置项`
                : currentCategoryMeta().description
            }
          >
            <If
              when={visibleItems().length > 0}
              else={
                <Text style={{ color: GA.textSecondary, fontSize: 13, paddingVertical: 12 }}>
                  {configLoading()
                    ? "正在加载系统配置..."
                    : showEssentialOnly()
                      ? "当前分类在「常用精简」视图下无配置项，可切换到「全部配置」查看完整参数。"
                      : "未找到匹配的配置项。"}
                </Text>
              }
            >
              <View style={{ gap: 10 }}>
                <Each of={visibleItems()} key={(it) => it.key}>
                  {(item) => (
                    <SettingsFieldRow
                      item={item()}
                      value={draftMap()[item().key] ?? ""}
                      isDirty={(draftMap()[item().key] ?? "") !== (originalMap()[item().key] ?? "")}
                      disabled={configSaving()}
                      issues={issueByKey()[item().key]}
                      onChange={updateDraftValue}
                    />
                  )}
                </Each>
              </View>
            </If>
          </GoogleCard>
        </View>
      </View>
    </View>
  );
}
