import { cleanup, effect, Scroll, signal, Text, View, windowSize, type JSX } from "nsh";
import { Button, HoverCard } from "nsh/base";
import { GA, NAV_ITEMS, type NavTabId } from "../theme/googleAccount";
import {
  activeTab,
  cancelAllRunningTasks,
  cancellingTaskIds,
  cancelRunningTask,
  clearNotice,
  dismissAllFinishedTasks,
  dismissFinishedTask,
  finishedTaskBanners,
  formatSkillName,
  globalNotice,
  globalRefreshing,
  navigateTo,
  openReportForTask,
  portfolioLoading,
  refreshCurrentPage,
  runningTasks,
  taskPopupAutoOpenSeq,
  waveProgressPct,
} from "../state/appStore";
import {
  activeToastDialogDepth,
  FloatingToast,
  GoogleButton,
  StatusPill,
} from "./GooglePrimitives";
import { MaterialIcon } from "./MaterialIcon";

const WIDE_BREAKPOINT = 840;

export function GoogleShell(props: { children: JSX.Element }) {
  const isWide = () => windowSize().width >= WIDE_BREAKPOINT;
  const taskPopoverOpen = signal(false);
  let lastAutoOpenSeq = taskPopupAutoOpenSeq();
  let lastOpenedAt = 0;
  let autoCloseTimer: ReturnType<typeof setTimeout> | null = null;

  const clearAutoCloseTimer = () => {
    if (autoCloseTimer !== null) {
      clearTimeout(autoCloseTimer);
      autoCloseTimer = null;
    }
  };

  effect(() => {
    const seq = taskPopupAutoOpenSeq();
    if (seq > lastAutoOpenSeq) {
      lastAutoOpenSeq = seq;
      taskPopoverOpen.set(true);
      lastOpenedAt = Date.now();
      clearAutoCloseTimer();
      autoCloseTimer = setTimeout(() => {
        autoCloseTimer = null;
        taskPopoverOpen.set(false);
      }, 4200);
    }
  });

  cleanup(() => {
    clearAutoCloseTimer();
  });

  const hasTaskActivity = () =>
    runningTasks().length > 0 || finishedTaskBanners().length > 0;

  const completedBannerCount = () =>
    finishedTaskBanners().filter((b) => b.status === "completed").length;

  const failedBannerCount = () =>
    finishedTaskBanners().filter((b) => b.status === "failed").length;

  const taskPillLabel = () => {
    const running = runningTasks().length;
    if (running > 0) {
      const pct = waveProgressPct();
      return running === 1
        ? `分析中 · ${pct}%`
        : `分析中 ${running} · ${pct}%`;
    }
    const ok = completedBannerCount();
    const fail = failedBannerCount();
    if (ok > 0 && fail > 0) return `完成 ${ok} · 失败 ${fail}`;
    if (ok > 0) return `✓ ${ok} 份报告就绪`;
    return `分析异常 ${fail}`;
  };

  const taskPillDotColor = () => {
    if (runningTasks().length > 0) return GA.accent;
    if (failedBannerCount() > 0 && completedBannerCount() === 0) return GA.danger;
    return GA.loss;
  };

  return (
    <View
      class="flex-1 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
      style={{
        backgroundColor: GA.canvas,
      }}
    >
      {/* Zero-Layout-Shift Global Floating Toast */}
      <If when={activeToastDialogDepth() === 0 && globalNotice() !== null}>
        <FloatingToast
          tone={globalNotice()!.tone}
          text={globalNotice()!.text}
          action={globalNotice()!.action}
          onDismiss={clearNotice}
        />
      </If>

      {/* Minimal Google Account Top Bar (Full-width, pinned left/right) */}
      <View
        style={{
          height: isWide() ? 64 : 56,
          paddingHorizontal: isWide() ? 20 : 16,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          backgroundColor: GA.canvas,
        }}
      >
        <Button
          onPress={() => navigateTo("screening")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingVertical: 6,
            paddingHorizontal: 4,
            borderRadius: 8,
            backgroundColor: "transparent",
            cursor: "pointer",
          }}
          hoverStyle={{ backgroundColor: "rgba(227, 227, 227, 0.06)" }}
        >
          <Text
            style={{
              color: GA.textPrimary,
              fontSize: isWide() ? 20 : 17,
              fontWeight: "600",
              letterSpacing: 0.5,
            }}
          >
            观星投研
          </Text>
        </Button>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          {/* Compact Top-Bar Task Pill + Hover Popup (Zero Content Shift Across Tabs) */}
          <If when={hasTaskActivity()}>
            <HoverCard
              open={taskPopoverOpen()}
              openDelay={60}
              closeDelay={220}
              placement="bottom"
              align="end"
              offset={8}
              margin={12}
              onOpenChange={(e) => {
                clearAutoCloseTimer();
                if (e.open) lastOpenedAt = Date.now();
                taskPopoverOpen.set(e.open);
              }}
              popupStyle={{
                backgroundColor: GA.surfaceElevated,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: GA.borderStrong,
                paddingTop: 14,
                paddingBottom: 14,
                paddingLeft: 14,
                paddingRight: 4,
                width: isWide() ? 392 : Math.min(340, windowSize().width - 24),
                boxShadow: [{ x: 0, y: 12, blur: 32, color: "#00000099" }],
              }}
              trigger={
                <Button
                  testID="global-task-pill"
                  onPress={() => {
                    clearAutoCloseTimer();
                    if (taskPopoverOpen() && Date.now() - lastOpenedAt < 350) {
                      return;
                    }
                    const next = !taskPopoverOpen();
                    if (next) lastOpenedAt = Date.now();
                    taskPopoverOpen.set(next);
                  }}
                  onMouseEnter={() => {
                    clearAutoCloseTimer();
                    if (!taskPopoverOpen()) {
                      lastOpenedAt = Date.now();
                      taskPopoverOpen.set(true);
                    }
                  }}
                  style={{
                    height: 36,
                    paddingHorizontal: 13,
                    borderRadius: GA.radiusPill,
                    backgroundColor:
                      runningTasks().length > 0
                        ? "rgba(168, 199, 250, 0.14)"
                        : failedBannerCount() > 0 && completedBannerCount() === 0
                          ? GA.dangerBg
                          : GA.lossBg,
                    borderWidth: 1,
                    borderColor:
                      runningTasks().length > 0
                        ? "rgba(168, 199, 250, 0.36)"
                        : failedBannerCount() > 0 && completedBannerCount() === 0
                          ? "rgba(242, 139, 130, 0.42)"
                          : "rgba(129, 201, 149, 0.38)",
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 7,
                    cursor: "pointer",
                  }}
                  hoverStyle={{ opacity: 0.92 }}
                >
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 3.5,
                      backgroundColor: taskPillDotColor(),
                      animationName: runningTasks().length > 0 ? "pulse" : "none",
                      animationDuration: 1800,
                      animationIterationCount: "infinite",
                    }}
                  />
                  <Text
                    style={{
                      color:
                        runningTasks().length > 0
                          ? GA.accent
                          : failedBannerCount() > 0 && completedBannerCount() === 0
                            ? GA.danger
                            : GA.loss,
                      fontSize: 12,
                      fontWeight: "600",
                      fontVariant: "tabular-nums",
                    }}
                  >
                    {taskPillLabel()}
                  </Text>
                </Button>
              }
            >
              <View
                testID="global-task-popover"
                onMouseEnter={() => clearAutoCloseTimer()}
                style={{ gap: 10 }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    paddingRight: 10,
                  }}
                >
                  <Text style={{ color: GA.textPrimary, fontSize: 13, fontWeight: "600" }}>
                    任务进度
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <If when={runningTasks().length > 1}>
                      <Button
                        testID="task-cancel-all-btn"
                        onPress={() => void cancelAllRunningTasks()}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6,
                          backgroundColor: "transparent",
                          cursor: "pointer",
                        }}
                        hoverStyle={{ backgroundColor: GA.dangerBg }}
                      >
                        <Text style={{ color: GA.danger, fontSize: 11, fontWeight: "500" }}>
                          全部取消
                        </Text>
                      </Button>
                    </If>
                    <If when={finishedTaskBanners().length > 0}>
                      <Button
                        testID="clear-finished-tasks-btn"
                        onPress={() => {
                          dismissAllFinishedTasks();
                          if (runningTasks().length === 0) {
                            taskPopoverOpen.set(false);
                          }
                        }}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6,
                          backgroundColor: "transparent",
                          cursor: "pointer",
                        }}
                        hoverStyle={{ backgroundColor: GA.surfaceHover }}
                      >
                        <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                          清空已完成
                        </Text>
                      </Button>
                    </If>
                  </View>
                </View>

                <Scroll style={{ maxHeight: 340 }}>
                  <View style={{ gap: 8, paddingRight: 12 }}>
                    <Each of={runningTasks()} key={(t) => t.task_id}>
                      {(task) => {
                        const pct = () =>
                          Math.min(98, Math.max(6, Number(task().progress ?? 10)));
                        const isCancelling = () =>
                          cancellingTaskIds().includes(task().task_id);
                        return (
                          <View
                            style={{
                              padding: 10,
                              borderRadius: 12,
                              backgroundColor: GA.canvas,
                              borderWidth: 1,
                              borderColor: GA.divider,
                              gap: 6,
                            }}
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: 6,
                              }}
                            >
                              <View
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 6,
                                  flexWrap: "wrap",
                                  flex: 1,
                                }}
                              >
                                <StatusPill
                                  label={task().status === "pending" ? "排队中" : "分析中"}
                                  tone="accent"
                                />
                                <Text
                                  style={{
                                    color: GA.textPrimary,
                                    fontSize: 12,
                                    fontWeight: "600",
                                  }}
                                >
                                  {task().stock_name
                                    ? `${task().stock_name}（${task().stock_code}）`
                                    : task().stock_code}
                                </Text>
                                <If when={Boolean(task().skills && task().skills!.length > 0)}>
                                  <StatusPill
                                    label={(task().skills || [])
                                      .map((id) => formatSkillName(id))
                                      .join(" + ")}
                                  />
                                </If>
                              </View>
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                <Text
                                  style={{
                                    color: GA.accent,
                                    fontSize: 11,
                                    fontWeight: "600",
                                    fontVariant: "tabular-nums",
                                  }}
                                >
                                  {pct()}%
                                </Text>
                                <Button
                                  testID={`task-cancel-btn-${task().task_id}`}
                                  disabled={isCancelling()}
                                  onPress={() => void cancelRunningTask(task().task_id)}
                                  style={{
                                    paddingHorizontal: 7,
                                    paddingVertical: 2,
                                    borderRadius: 6,
                                    backgroundColor: "transparent",
                                    borderWidth: 1,
                                    borderColor: GA.border,
                                    cursor: "pointer",
                                    opacity: isCancelling() ? 0.5 : 1,
                                  }}
                                  hoverStyle={{
                                    backgroundColor: GA.dangerBg,
                                    borderColor: "rgba(242, 139, 130, 0.45)",
                                  }}
                                >
                                  <Text
                                    style={{
                                      color: isCancelling() ? GA.textMuted : GA.textSecondary,
                                      fontSize: 10,
                                      fontWeight: "500",
                                    }}
                                  >
                                    {isCancelling() ? "取消中" : "取消"}
                                  </Text>
                                </Button>
                              </View>
                            </View>

                            <View
                              style={{
                                height: 5,
                                borderRadius: 2.5,
                                backgroundColor: GA.surfaceElevated,
                                overflow: "hidden",
                              }}
                            >
                              <View
                                style={{
                                  height: 5,
                                  width: "100%",
                                  borderRadius: 2.5,
                                  backgroundColor: GA.accent,
                                  transform: `translateX(${pct() - 100}%)`,
                                  transitionProperty: "transform",
                                  transitionDuration: 520,
                                  transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
                                }}
                              />
                            </View>

                            <Text style={{ color: GA.textMuted, fontSize: 11, numberOfLines: 2 }}>
                              {task().message || "正在拉取行情与执行分析..."}
                            </Text>
                          </View>
                        );
                      }}
                    </Each>

                    <Each of={finishedTaskBanners()} key={(b) => b.taskId}>
                      {(item) => (
                        <View
                          style={{
                            padding: 10,
                            borderRadius: 12,
                            backgroundColor:
                              item().status === "completed" ? GA.lossBg : GA.dangerBg,
                            borderWidth: 1,
                            borderColor:
                              item().status === "completed"
                                ? "rgba(129,201,149,0.35)"
                                : "rgba(242,139,130,0.4)",
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <View style={{ flex: 1, gap: 3 }}>
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 6,
                                flexWrap: "wrap",
                              }}
                            >
                              <StatusPill
                                label={item().status === "completed" ? "已完成" : "失败"}
                                tone={item().status === "completed" ? "loss" : "gain"}
                              />
                              <Text
                                style={{
                                  color: GA.textPrimary,
                                  fontSize: 12,
                                  fontWeight: "600",
                                }}
                              >
                                {item().stockName
                                  ? `${item().stockName}（${item().stockCode}）`
                                  : item().stockCode}
                              </Text>
                              <If when={Boolean(item().skills && item().skills!.length > 0)}>
                                <Text style={{ color: GA.textSecondary, fontSize: 11 }}>
                                  {(item().skills || [])
                                    .map((id) => formatSkillName(id))
                                    .join(" + ")}
                                </Text>
                              </If>
                            </View>
                            <If when={item().status === "completed" && Boolean(item().note)}>
                              <Text style={{ color: GA.textSecondary, fontSize: 11 }}>
                                {item().note || ""}
                              </Text>
                            </If>
                            <If when={item().status === "failed" && Boolean(item().error)}>
                              <Text style={{ color: GA.danger, fontSize: 11 }}>
                                {item().error || ""}
                              </Text>
                            </If>
                          </View>

                          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <If when={item().status === "completed"}>
                              <GoogleButton
                                label="查看"
                                variant="filled"
                                compact
                                onPress={() => {
                                  dismissFinishedTask(item().taskId);
                                  taskPopoverOpen.set(false);
                                  void openReportForTask(item().stockCode, item().reportId);
                                }}
                              />
                            </If>
                            <GoogleButton
                              label="关闭"
                              variant="ghost"
                              compact
                              onPress={() => {
                                dismissFinishedTask(item().taskId);
                                if (
                                  runningTasks().length === 0 &&
                                  finishedTaskBanners().length === 0
                                ) {
                                  taskPopoverOpen.set(false);
                                }
                              }}
                            />
                          </View>
                        </View>
                      )}
                    </Each>
                  </View>
                </Scroll>
              </View>
            </HoverCard>
          </If>

          <Button
            accessibilityLabel="刷新当前页面"
            onPress={() => void refreshCurrentPage()}
            disabled={globalRefreshing() || portfolioLoading()}
            style={{
              height: 36,
              paddingHorizontal: 14,
              borderRadius: GA.radiusPill,
              backgroundColor: GA.surfaceElevated,
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              transitionProperty: "background-color",
              transitionDuration: 150,
              opacity: globalRefreshing() || portfolioLoading() ? 0.6 : 1,
            }}
            hoverStyle={{ backgroundColor: GA.surfaceHover }}
            activeStyle={{ backgroundColor: GA.border }}
          >
            <Text style={{ color: GA.textPrimary, fontSize: 12, fontWeight: "500" }}>
              {globalRefreshing() || portfolioLoading() ? "同步中..." : "刷新"}
            </Text>
          </Button>
          <Button
            onPress={() => navigateTo("settings")}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: GA.pillActiveBg,
              borderWidth: 2,
              borderColor: GA.accent,
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
            hoverStyle={{ backgroundColor: "#0a5788" }}
          >
            <Text style={{ color: GA.pillActiveText, fontSize: 13, fontWeight: "600" }}>
              观
            </Text>
          </Button>
        </View>
      </View>

      {/* Main Body: Left-pinned Tight Sidebar + Equidistant Centered Main Content */}
      <View style={{ flex: 1, flexDirection: "row" }}>
        <If when={isWide()}>
          <View
            testID="shell-sidebar"
            style={{
              flexShrink: 0,
              paddingLeft: 12,
              paddingRight: 0,
              paddingTop: 12,
              paddingBottom: 20,
              backgroundColor: GA.canvas,
            }}
          >
            <View style={{ gap: 4 }}>
              <Each of={NAV_ITEMS} key={(item) => item.id}>
                {(item) => {
                  const selected = () => activeTab() === item().id;
                  return (
                    <Button
                      testID={`shell-nav-${item().id}`}
                      selected={selected()}
                      role="link"
                      onPress={() => navigateTo(item().id)}
                      style={{
                        alignSelf: "flex-start",
                        height: 52,
                        paddingLeft: 8,
                        paddingRight: 20,
                        borderRadius: 26,
                        backgroundColor: selected() ? GA.pillActiveBg : "transparent",
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        cursor: "pointer",
                        transitionProperty: "background-color",
                        transitionDuration: 150,
                        transitionTimingFunction: "ease-out",
                      }}
                      hoverStyle={{
                        backgroundColor: selected()
                          ? "#0a5788"
                          : "rgba(227, 227, 227, 0.08)",
                      }}
                      activeStyle={{
                        backgroundColor: selected()
                          ? "#106399"
                          : "rgba(227, 227, 227, 0.14)",
                      }}
                      focusVisibleStyle={{
                        outlineWidth: 2,
                        outlineColor: GA.accent,
                        outlineOffset: 2,
                      }}
                    >
                      <View
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 18,
                          backgroundColor: selected()
                            ? GA.pillActiveIconBg
                            : item().iconBg,
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          transitionProperty: "background-color",
                          transitionDuration: 150,
                        }}
                      >
                        <MaterialIcon
                          name={item().icon}
                          size={20}
                          color={() =>
                            selected() ? GA.pillActiveIconFg : item().iconFg
                          }
                        />
                      </View>
                      <Text
                        style={{
                          color: selected() ? GA.pillActiveText : GA.textPrimary,
                          fontSize: 14,
                          fontWeight: selected() ? "500" : "400",
                        }}
                      >
                        {item().label}
                      </Text>
                    </Button>
                  );
                }}
              </Each>
            </View>
          </View>
        </If>

        {/* Main Content Viewport (equidistant between sidebar nav pill and right screen edge) */}
        <Scroll
          style={{
            flex: 1,
            backgroundColor: GA.canvas,
          }}
          contentStyle={{
            paddingHorizontal: isWide() ? 24 : 14,
            paddingTop: 8,
            paddingBottom: isWide() ? 48 : 28,
            alignItems: "center",
          }}
        >
          <View
            testID="shell-main-content"
            style={{ width: "100%", maxWidth: 1040, gap: 16 }}
          >
            {props.children}
          </View>
        </Scroll>
      </View>

      {/* Bottom Material 3 Navigation Bar for Android / Narrow Mobile Web */}
      <If when={!isWide()}>
        <View
          style={{
            backgroundColor: GA.surface,
            borderTopWidth: 1,
            borderColor: GA.border,
            paddingTop: 6,
            paddingBottom: 8,
          }}
        >
          <Scroll
            horizontal
            contentStyle={{
              flexDirection: "row",
              paddingHorizontal: 8,
              gap: 4,
            }}
          >
            <Each of={NAV_ITEMS} key={(item) => item.id}>
              {(item) => {
                const selected = () => activeTab() === item().id;
                return (
                  <Button
                    onPress={() => navigateTo(item().id as NavTabId)}
                    style={{
                      minWidth: 64,
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 4,
                      paddingVertical: 2,
                      paddingHorizontal: 4,
                    }}
                  >
                    <View
                      style={{
                        width: 52,
                        height: 30,
                        borderRadius: GA.radiusPill,
                        backgroundColor: selected() ? GA.pillActiveBg : "transparent",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <MaterialIcon
                        name={item().icon}
                        size={19}
                        color={() =>
                          selected() ? GA.pillActiveText : GA.textSecondary
                        }
                      />
                    </View>
                    <Text
                      style={{
                        color: selected() ? GA.textPrimary : GA.textSecondary,
                        fontSize: 11,
                        fontWeight: selected() ? "600" : "400",
                      }}
                    >
                      {item().shortLabel}
                    </Text>
                  </Button>
                );
              }}
            </Each>
          </Scroll>
        </View>
      </If>
    </View>
  );
}
