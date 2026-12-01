import { signal } from "nsh";
import { ApiError } from "../api/client";
import {
  dsaApi,
  type ActiveStockContext,
  type ChatMessageItem,
  type ChatSessionItem,
  type ChatStreamEvent,
} from "../api/dsa";
import {
  chatSkillId,
  getChatSkillsArg,
  showNotice,
} from "./appStore";

export interface ChatProgressStep {
  id: string;
  tool: string;
  label: string;
  status: "running" | "done" | "failed";
  duration?: number;
}

const TOOL_FALLBACK_LABELS: Record<string, string> = {
  get_realtime_quote: "获取实时行情",
  get_daily_history: "获取历史K线",
  get_chip_distribution: "分析筹码分布",
  get_analysis_context: "获取分析上下文",
  get_stock_info: "获取股票基本面",
  get_portfolio_snapshot: "获取持仓与风控快照",
  get_capital_flow: "获取资金流向",
  search_stock_news: "搜索股票新闻",
  search_comprehensive_intel: "搜索综合情报",
  analyze_trend: "分析技术趋势",
  calculate_ma: "计算均线系统",
  get_volume_analysis: "分析量能变化",
  analyze_pattern: "识别K线形态",
  get_market_indices: "获取市场指数",
  get_sector_rankings: "分析行业板块",
  get_skill_backtest_summary: "获取技能回测概览",
  get_strategy_backtest_summary: "获取策略回测概览",
  get_stock_backtest_summary: "获取个股回测数据",
};

export const chatSessions = signal<ChatSessionItem[]>([]);
export const chatSessionsLoaded = signal<boolean>(false);
export const chatActiveSessionId = signal<string | undefined>(undefined);
export const chatSessionGeneration = signal<string | undefined>(undefined);
export const chatActiveStock = signal<ActiveStockContext | null>(null);
export const chatMessages = signal<ChatMessageItem[]>([]);
export const chatDraft = signal<string>("");
export const chatSending = signal<boolean>(false);
export const chatStatusLine = signal<string>("");
export const chatProgressSteps = signal<ChatProgressStep[]>([]);
export const chatElapsedSec = signal<number>(0);

let elapsedTimer: ReturnType<typeof setInterval> | null = null;
let activeAbortController: AbortController | null = null;
let activeRequestSeq = 0;

function startElapsedTimer(): void {
  stopElapsedTimer();
  chatElapsedSec.set(0);
  const startedAt = Date.now();
  elapsedTimer = setInterval(() => {
    chatElapsedSec.set(Math.max(1, Math.floor((Date.now() - startedAt) / 1000)));
  }, 1000);
}

function stopElapsedTimer(): void {
  if (elapsedTimer) {
    clearInterval(elapsedTimer);
    elapsedTimer = null;
  }
}

function cancelInFlightRequest(): boolean {
  if (!chatSending() && !activeAbortController) {
    return false;
  }
  activeRequestSeq += 1;
  const controller = activeAbortController;
  activeAbortController = null;
  if (controller) {
    try {
      controller.abort();
    } catch {
      // Ignore abort errors on runtimes without full AbortController support.
    }
  }
  stopElapsedTimer();
  chatSending.set(false);
  chatStatusLine.set("");
  return true;
}

function resolveToolLabel(tool?: string, displayName?: string): string {
  const cleanDisplay = (displayName || "").trim();
  const cleanTool = (tool || "").trim();
  if (cleanDisplay && cleanDisplay !== cleanTool) {
    return cleanDisplay;
  }
  if (cleanTool && TOOL_FALLBACK_LABELS[cleanTool]) {
    return TOOL_FALLBACK_LABELS[cleanTool];
  }
  return cleanDisplay || cleanTool || "调用分析工具";
}

export async function loadChatSessions(): Promise<void> {
  try {
    const res = await dsaApi.getChatSessions(30);
    chatSessions.set(res.sessions || []);
  } catch {
    // Non-fatal background fetch.
  } finally {
    chatSessionsLoaded.set(true);
  }
}

export function stopChatGeneration(): void {
  const stopped = cancelInFlightRequest();
  if (!stopped) return;
  chatMessages.update((prev) => [
    ...prev,
    {
      id: `stopped-${Date.now()}`,
      role: "assistant",
      content: "（已手动终止本次生成）",
      created_at: new Date().toISOString(),
    },
  ]);
  showNotice("info", "已终止本次生成。");
  void loadChatSessions();
}

export function startNewChat(): void {
  cancelInFlightRequest();
  chatActiveSessionId.set(undefined);
  chatSessionGeneration.set(undefined);
  chatActiveStock.set(null);
  chatMessages.set([]);
  chatProgressSteps.set([]);
  chatStatusLine.set("");
  chatElapsedSec.set(0);
  void loadChatSessions();
}

export async function selectChatSession(sessionId: string): Promise<void> {
  cancelInFlightRequest();
  try {
    const detail = await dsaApi.getChatSessionDetail(sessionId);
    chatActiveSessionId.set(detail.session_id || sessionId);
    chatSessionGeneration.set(detail.session_generation || undefined);
    chatActiveStock.set(detail.active_stock_context ?? null);
    chatMessages.set(detail.messages || []);
    chatProgressSteps.set([]);
    chatStatusLine.set("");
    const sessionSkill = detail.session_state?.selected_skill_ids?.[0];
    if (sessionSkill) {
      chatSkillId.set(sessionSkill);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showNotice("error", `加载对话失败：${msg}`);
  }
}

export async function deleteChatSessionById(sessionId: string): Promise<void> {
  try {
    await dsaApi.deleteChatSession(sessionId);
    chatSessions.update((list) => list.filter((s) => s.session_id !== sessionId));
    if (chatActiveSessionId() === sessionId) {
      startNewChat();
    }
    showNotice("info", "已删除该过往对话。");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showNotice("error", `删除对话失败：${msg}`);
  }
}

export async function sendChatMessage(overrideText?: string): Promise<void> {
  const content = (overrideText ?? chatDraft()).trim();
  if (!content || chatSending()) return;

  const reqSeq = ++activeRequestSeq;
  const controller = new AbortController();
  activeAbortController = controller;

  const userMsg: ChatMessageItem = {
    id: `local-${Date.now()}`,
    role: "user",
    content,
    created_at: new Date().toISOString(),
  };
  chatMessages.update((prev) => [...prev, userMsg]);
  if (!overrideText) {
    chatDraft.set("");
  }
  chatSending.set(true);
  chatProgressSteps.set([]);
  chatStatusLine.set("正在连接投研助手并规划查询...");
  startElapsedTimer();

  const handleStreamEvent = (ev: ChatStreamEvent) => {
    if (reqSeq !== activeRequestSeq) return;
    if (ev.type === "accepted") {
      if (ev.session_id) chatActiveSessionId.set(ev.session_id);
      if (ev.session_generation) chatSessionGeneration.set(ev.session_generation);
      if (ev.active_stock_context !== undefined) {
        chatActiveStock.set(ev.active_stock_context ?? null);
      }
      chatStatusLine.set("正在制定分析路径...");
      void loadChatSessions();
    } else if (ev.type === "thinking") {
      chatStatusLine.set(ev.message || "正在思考并梳理数据...");
    } else if (ev.type === "tool_start") {
      const tool = ev.tool || "tool";
      const label = resolveToolLabel(ev.tool, ev.display_name);
      const stepKey = `${ev.step ?? 0}-${tool}-${Date.now()}`;
      chatStatusLine.set(`正在${label}...`);
      chatProgressSteps.update((prev) => [
        ...prev,
        { id: stepKey, tool, label, status: "running" },
      ]);
    } else if (ev.type === "tool_done") {
      const tool = ev.tool || "tool";
      const label = resolveToolLabel(ev.tool, ev.display_name);
      const status = ev.success === false ? "failed" : "done";
      chatProgressSteps.update((prev) => {
        const idx = [...prev]
          .reverse()
          .findIndex((item) => item.tool === tool && item.status === "running");
        if (idx === -1) {
          return [
            ...prev,
            {
              id: `${ev.step ?? 0}-${tool}-${Date.now()}`,
              tool,
              label,
              status,
              duration: ev.duration,
            },
          ];
        }
        const realIdx = prev.length - 1 - idx;
        return prev.map((item, i) =>
          i === realIdx ? { ...item, status, duration: ev.duration } : item,
        );
      });
    } else if (ev.type === "generating") {
      chatStatusLine.set(ev.message || "正在生成最终分析结论...");
    }
  };

  try {
    const reply = await dsaApi.streamChatMessage(
      content,
      {
        sessionId: chatActiveSessionId(),
        sessionGeneration: chatSessionGeneration(),
        skills: getChatSkillsArg(),
        signal: controller.signal,
      },
      handleStreamEvent,
    );
    if (reqSeq !== activeRequestSeq) return;
    if (reply.session_id) {
      chatActiveSessionId.set(reply.session_id);
    }
    if (reply.session_generation) {
      chatSessionGeneration.set(reply.session_generation);
    }
    if (reply.active_stock_context !== undefined) {
      chatActiveStock.set(reply.active_stock_context ?? null);
    }
    const assistantMsg: ChatMessageItem = {
      id: `ai-${Date.now()}`,
      role: "assistant",
      content: reply.content || reply.error || "（模型未返回内容，请重试）",
      created_at: new Date().toISOString(),
    };
    chatMessages.update((prev) => [...prev, assistantMsg]);
    void loadChatSessions();
  } catch (err) {
    if (
      reqSeq !== activeRequestSeq ||
      controller.signal.aborted ||
      (err instanceof ApiError && err.code === "aborted")
    ) {
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    showNotice("error", `问股请求失败：${msg}`);
    chatMessages.update((prev) => [
      ...prev,
      {
        id: `err-${Date.now()}`,
        role: "assistant",
        content: `请求失败：${msg}`,
        created_at: new Date().toISOString(),
      },
    ]);
  } finally {
    if (reqSeq === activeRequestSeq) {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      stopElapsedTimer();
      chatSending.set(false);
      chatStatusLine.set("");
    }
  }
}
