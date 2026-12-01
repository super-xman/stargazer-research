import { Text, View, windowSize, type JSX } from "nsh";
import { Button, Input, TextView } from "nsh/base";
import {
  GoogleButton,
  GoogleCard,
  GoogleChip,
  GoogleSelectMenu,
  StatusPill,
} from "../components/GooglePrimitives";
import {
  chatSkillId,
  chatSkillLabel,
  coreSkills,
  mutatingWatchlistSymbol,
  normalizeStockSymbolKey,
  registerTabRefresh,
  sharedWatchlistSymbolSet,
  toggleWatchlistStock,
} from "../state/appStore";
import {
  chatActiveSessionId,
  chatActiveStock,
  chatDraft,
  chatElapsedSec,
  chatMessages,
  chatProgressSteps,
  chatSending,
  chatSessions,
  chatSessionsLoaded,
  chatStatusLine,
  deleteChatSessionById,
  loadChatSessions,
  selectChatSession,
  sendChatMessage,
  startNewChat,
  stopChatGeneration,
} from "../state/chatStore";
import { GA } from "../theme/googleAccount";
import { formatShortTime } from "../utils/format";

const STARTER_PROMPTS = [
  "诊断我当前全部持仓的风险集中度与仓位建议",
  "分析小米集团 HK01810 的关键支撑与阻力位",
  "分析阿里巴巴 HK09988 当前趋势与操作建议",
  "总结最近 A 股与港股的市场风格",
] as const;

export function HomeScreen(props: { headerLeft?: JSX.Element } = {}) {
  const isWide = () => windowSize().width >= 840;

  if (!chatSessionsLoaded()) {
    void loadChatSessions();
  }

  registerTabRefresh("home", () => loadChatSessions());

  const skillMenuItems = () =>
    coreSkills().map((s) => ({
      id: s.id,
      label: s.name,
      description: s.description,
      checked: chatSkillId() === s.id,
    }));

  const formatStepStatus = (status: "running" | "done" | "failed") => {
    if (status === "done") return "✓";
    if (status === "failed") return "!";
    return "⋯";
  };

  const stepStatusColor = (status: "running" | "done" | "failed") => {
    if (status === "done") return GA.loss;
    if (status === "failed") return GA.warning;
    return GA.accent;
  };

  return (
    <View style={{ gap: 16 }}>
      {/* Header Row */}
      <View
        style={{
          flexDirection: isWide() ? "row" : "column",
          alignItems: isWide() ? "center" : "flex-start",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <If
            when={Boolean(props.headerLeft)}
            else={
              <View style={{ gap: 4 }}>
                <Text style={{ color: GA.textPrimary, fontSize: 24, fontWeight: "500" }}>
                  问股
                </Text>
                <Text style={{ color: GA.textSecondary, fontSize: 13 }}>
                  结合实时行情与持仓快照进行多轮投研问答
                </Text>
              </View>
            }
          >
            {props.headerLeft}
          </If>
          <If when={chatActiveStock() !== null}>
            <StatusPill
              label={
                chatActiveStock()!.stock_name
                  ? `${chatActiveStock()!.stock_name} (${chatActiveStock()!.stock_code})`
                  : chatActiveStock()!.stock_code
              }
              tone="accent"
            />
            <GoogleButton
              testID="chat-active-watchlist-btn"
              label={
                sharedWatchlistSymbolSet().has(
                  normalizeStockSymbolKey(chatActiveStock()!.stock_code),
                )
                  ? "✓ 已自选"
                  : "+ 加自选"
              }
              variant={
                sharedWatchlistSymbolSet().has(
                  normalizeStockSymbolKey(chatActiveStock()!.stock_code),
                )
                  ? "tonal"
                  : "outlined"
              }
              compact
              disabled={Boolean(mutatingWatchlistSymbol())}
              onPress={() =>
                void toggleWatchlistStock(
                  chatActiveStock()!.stock_code,
                  chatActiveStock()!.stock_name,
                )
              }
            />
          </If>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <GoogleSelectMenu
            accessibilityLabel="选择分析策略"
            items={skillMenuItems()}
            onSelect={(id) => chatSkillId.set(id)}
            align="end"
            minMenuWidth={280}
            chevronColor={GA.textSecondary}
            style={{
              height: 32,
              paddingHorizontal: 12,
              borderRadius: GA.radiusPill,
              backgroundColor: "transparent",
              borderWidth: 1,
              borderColor: GA.borderStrong,
              gap: 4,
            }}
            hoverStyle={{ backgroundColor: "rgba(227, 227, 227, 0.08)" }}
          >
            <Text style={{ color: GA.textPrimary, fontSize: 12, fontWeight: "500" }}>
              策略：{chatSkillLabel()}
            </Text>
          </GoogleSelectMenu>

          <GoogleButton
            label="+ 新对话"
            variant="tonal"
            compact
            onPress={startNewChat}
          />
        </View>
      </View>

      {/* Main Conversation Card (Starter Prompts Live Strictly Inside Empty State) */}
      <GoogleCard padding={18}>
        <If
          when={chatMessages().length > 0 || chatSending()}
          else={
            <View style={{ alignItems: "center", gap: 14, paddingVertical: 20 }}>
              <Text style={{ color: GA.textPrimary, fontSize: 18, fontWeight: "500" }}>
                今天想了解哪只股票或持仓？
              </Text>
              <Text style={{ color: GA.textSecondary, fontSize: 13, textAlign: "center" }}>
                直接点击下方快捷问题，或在底部输入任何个股代码与投研问题
              </Text>
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  justifyContent: "center",
                  gap: 8,
                  maxWidth: 640,
                }}
              >
                <Each of={STARTER_PROMPTS} key={(p) => p}>
                  {(prompt) => (
                    <GoogleChip
                      label={prompt()}
                      onPress={() => void sendChatMessage(prompt())}
                    />
                  )}
                </Each>
              </View>
            </View>
          }
        >
          <View style={{ gap: 14 }}>
            <Each of={chatMessages()} key={(m) => m.id}>
              {(msg) => {
                const isUser = () => msg().role === "user";
                return (
                  <View
                    style={{
                      alignItems: isUser() ? "flex-end" : "flex-start",
                    }}
                  >
                    <View
                      style={{
                        maxWidth: isWide() ? "84%" : "94%",
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                        borderRadius: 18,
                        backgroundColor: isUser() ? GA.pillActiveBg : GA.canvas,
                        borderWidth: 1,
                        borderColor: isUser() ? GA.pillActiveBg : GA.border,
                      }}
                    >
                      <If
                        when={isUser()}
                        else={
                          <TextView
                            markdown={msg().content}
                            selectable
                          />
                        }
                      >
                        <Text style={{ color: GA.pillActiveText, fontSize: 14 }}>
                          {msg().content}
                        </Text>
                      </If>
                    </View>
                  </View>
                );
              }}
            </Each>

            {/* Live SSE Progress Indicator with Inline Stop Button */}
            <If when={chatSending()}>
              <View
                style={{
                  padding: 12,
                  borderRadius: 14,
                  backgroundColor: GA.canvas,
                  borderWidth: 1,
                  borderColor: GA.divider,
                  gap: 8,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                    <StatusPill label="思考中" tone="accent" />
                    <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                      {chatStatusLine() || "正在思考并调用行情工具..."}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                      {chatElapsedSec()}s
                    </Text>
                    <GoogleButton
                      label="终止"
                      variant="danger"
                      compact
                      onPress={stopChatGeneration}
                    />
                  </View>
                </View>

                <If when={chatProgressSteps().length > 0}>
                  <View style={{ gap: 4, paddingLeft: 4 }}>
                    <Each of={chatProgressSteps()} key={(s) => s.id}>
                      {(step) => (
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                            <Text
                              style={{
                                color: stepStatusColor(step().status),
                                fontSize: 12,
                                fontWeight: "700",
                              }}
                            >
                              {formatStepStatus(step().status)}
                            </Text>
                            <Text style={{ color: GA.textSecondary, fontSize: 12 }}>
                              {step().label}
                            </Text>
                          </View>
                          <If when={step().duration != null}>
                            <Text style={{ color: GA.textMuted, fontSize: 11 }}>
                              {step().duration!.toFixed(1)}s
                            </Text>
                          </If>
                        </View>
                      )}
                    </Each>
                  </View>
                </If>
              </View>
            </If>
          </View>
        </If>
      </GoogleCard>

      {/* Bottom Pill Composer (Send <-> Stop Toggle) */}
      <View
        style={{
          height: 54,
          borderRadius: GA.radiusPill,
          backgroundColor: GA.surfaceElevated,
          borderWidth: 1,
          borderColor: GA.border,
          paddingLeft: 18,
          paddingRight: 8,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
        }}
      >
        <Input
          value={chatDraft()}
          onChange={(e) => chatDraft.set(e.value)}
          onSubmit={() => {
            if (!chatSending()) {
              void sendChatMessage();
            }
          }}
          placeholder="输入问题，例如：帮我评估小米和阿里的仓位风险..."
          style={{
            flex: 1,
            height: 44,
            color: GA.textPrimary,
            placeholderColor: GA.textSecondary,
            fontSize: 14,
            backgroundColor: "transparent",
          }}
        />
        <If
          when={chatSending()}
          else={
            <Button
              onPress={() => void sendChatMessage()}
              style={{
                height: 36,
                paddingHorizontal: 18,
                borderRadius: GA.radiusPill,
                backgroundColor: GA.accent,
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                transitionProperty: "background-color",
                transitionDuration: 150,
              }}
              hoverStyle={{ backgroundColor: GA.accentHover }}
            >
              <Text style={{ color: GA.accentOn, fontSize: 13, fontWeight: "600" }}>
                发送
              </Text>
            </Button>
          }
        >
          <Button
            onPress={stopChatGeneration}
            style={{
              height: 36,
              paddingHorizontal: 18,
              borderRadius: GA.radiusPill,
              backgroundColor: GA.dangerBg,
              borderWidth: 1,
              borderColor: "rgba(242, 139, 130, 0.5)",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              transitionProperty: "background-color",
              transitionDuration: 150,
            }}
            hoverStyle={{ backgroundColor: "rgba(242, 139, 130, 0.28)" }}
          >
            <Text style={{ color: GA.danger, fontSize: 13, fontWeight: "600" }}>
              ■ 终止
            </Text>
          </Button>
        </If>
      </View>

      {/* Dedicated Past Conversations List */}
      <GoogleCard
        title="过往对话"
        subtitle={
          chatSessions().length > 0
            ? `共 ${chatSessions().length} 条历史记录 · 点击随时切回继续追问`
            : "发起提问后，历史对话会自动保存在这里"
        }
        padding={16}
      >
        <If
          when={chatSessions().length > 0}
          else={
            <Text style={{ color: GA.textMuted, fontSize: 12, paddingVertical: 4 }}>
              暂无过往对话记录。
            </Text>
          }
        >
          <View style={{ gap: 8 }}>
            <Each of={chatSessions()} key={(s) => s.session_id}>
              {(session) => {
                const isCurrent = () => chatActiveSessionId() === session().session_id;
                return (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      paddingVertical: 10,
                      paddingHorizontal: 12,
                      borderRadius: GA.radiusInner,
                      backgroundColor: isCurrent() ? GA.pillActiveBg : GA.canvas,
                      borderWidth: 1,
                      borderColor: isCurrent() ? GA.accent : GA.divider,
                    }}
                  >
                    <Button
                      onPress={() => void selectChatSession(session().session_id)}
                      style={{
                        flex: 1,
                        gap: 3,
                        backgroundColor: "transparent",
                        cursor: "pointer",
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Text
                          style={{
                            color: isCurrent() ? GA.pillActiveText : GA.textPrimary,
                            fontSize: 13,
                            fontWeight: isCurrent() ? "600" : "500",
                            numberOfLines: 1,
                          }}
                        >
                          {session().title || session().session_id.slice(0, 8)}
                        </Text>
                        <If when={isCurrent()}>
                          <StatusPill label="当前" tone="accent" />
                        </If>
                      </View>
                      <Text
                        style={{
                          color: isCurrent() ? GA.pillActiveText : GA.textMuted,
                          fontSize: 11,
                          opacity: isCurrent() ? 0.85 : 1,
                        }}
                      >
                        {formatShortTime(session().last_active)} · {session().message_count} 条消息
                      </Text>
                    </Button>

                    <GoogleButton
                      label="删除"
                      variant="ghost"
                      compact
                      onPress={() => void deleteChatSessionById(session().session_id)}
                    />
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
      </GoogleCard>
    </View>
  );
}
