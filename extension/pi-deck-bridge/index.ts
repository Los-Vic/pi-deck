import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CockpitUiController, readDeckTitle, sanitizeSingleLine, sumBranchCost } from "./cockpit-ui.ts";
import { buildCostLedgerKey, CostLedgerStore } from "./cost-ledger.ts";
import { HARNESS_ENTRY_TYPE, HarnessStore } from "./harness-store.ts";
import {
  TacticalHudOverlay,
  type HudOverlayAction,
  type HudOverlaySnapshot,
} from "./hud-overlay.ts";
import {
  formatCompactionCardLines,
  formatWaveSettlementCardLines,
  type CompactionMilestoneData,
  type WaveSettlementData,
} from "./tui-avionics.ts";
import {
  buildContextInfo,
  buildModelInfo,
  discoverPromptShortcuts,
  HerdrBridge,
  sanitizeTouchedFileForTelemetry,
  sanitizeWorkerForTelemetry,
  TELEMETRY_VERSION,
  writeSubagentTouchedSpool,
  type BridgeCommand,
  type CockpitActiveTool,
  type CockpitCompactionState,
  type CockpitPendingAsk,
  type CockpitPhase,
  type CockpitPhaseHistoryItem,
  type TelemetryCockpitMetrics,
  type TelemetryCommandAck,
  type TelemetrySnapshot,
} from "./herdr-bridge.ts";
import {
  TOUCHED_ENTRY_TYPE,
  TouchedStore,
  type WorkspacePreSnapshot,
} from "./touched-store.ts";
import { SkillTracker } from "./skill-tracker.ts";

type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
const VALID_THINKING = new Set<string>(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
const HC_POLL_INTERVAL_MS = 1800;
const STREAM_PUBLISH_THROTTLE_MS = 450;
const MAX_SPEED_HISTORY = 10;
const MAX_ACTIVE_TOOLS = 6;
const MAX_PHASE_HISTORY = 16;
const SHORT_SAME_PHASE_MERGE_MS = 250;

function extractPendingAsk(args: unknown, now: number): CockpitPendingAsk {
  if (!args || typeof args !== "object") {
    return { prompt: "Awaiting user input", questionCount: 0, options: [], startedAt: now };
  }
  const a = args as Record<string, unknown>;
  const title = typeof a.title === "string" && a.title.trim() ? a.title.trim().slice(0, 120) : undefined;
  const questions = Array.isArray(a.questions) ? a.questions : [];
  const firstQ =
    questions[0] && typeof questions[0] === "object"
      ? (questions[0] as Record<string, unknown>)
      : null;
  const rawPrompt = firstQ
    ? typeof firstQ.prompt === "string" && firstQ.prompt.trim()
      ? firstQ.prompt
      : typeof firstQ.label === "string"
        ? firstQ.label
        : ""
    : typeof a.prompt === "string"
      ? a.prompt
      : "";
  const prompt = rawPrompt.trim().slice(0, 500) || title || "Awaiting user input";
  const rawOptions = firstQ && Array.isArray(firstQ.options) ? firstQ.options : [];
  const options: string[] = [];
  for (const opt of rawOptions) {
    if (options.length >= 4) break;
    if (!opt || typeof opt !== "object") continue;
    const o = opt as Record<string, unknown>;
    const label = typeof o.label === "string" ? o.label.trim() : "";
    if (!label) continue;
    options.push(o.recommended === true ? `★ ${label}` : label);
  }
  return {
    ...(title ? { title } : {}),
    prompt,
    questionCount: questions.length,
    options,
    startedAt: now,
  };
}

function extractToolTarget(toolName: string, args: unknown): string | null {
  if (!args || typeof args !== "object") return null;
  const a = args as Record<string, unknown>;
  if (typeof a.path === "string" && a.path.trim()) {
    return path.basename(a.path.trim()) || a.path.trim().slice(0, 32);
  }
  if (typeof a.command === "string" && a.command.trim()) {
    const firstLine = a.command.trim().split(/\r?\n/)[0].trim();
    return firstLine.length > 36 ? `${firstLine.slice(0, 35)}…` : firstLine;
  }
  if (toolName === "herdr_dispatch") {
    if (Array.isArray(a.workers) && a.workers.length > 0) {
      return `${a.workers.length} workers`;
    }
    if (typeof a.role === "string" && a.role.trim()) return a.role.trim();
  }
  if (toolName === "ask_user") {
    if (typeof a.title === "string" && a.title.trim()) {
      const t = a.title.trim();
      return t.length > 32 ? `${t.slice(0, 31)}…` : t;
    }
    const questions = Array.isArray(a.questions) ? a.questions : [];
    const firstQ = questions[0] && typeof questions[0] === "object" ? (questions[0] as Record<string, unknown>) : null;
    if (firstQ && typeof firstQ.prompt === "string" && firstQ.prompt.trim()) {
      const p = firstQ.prompt.trim();
      return p.length > 32 ? `${p.slice(0, 31)}…` : p;
    }
  }
  if (typeof a.query === "string" && a.query.trim()) {
    const q = a.query.trim();
    return q.length > 32 ? `${q.slice(0, 31)}…` : q;
  }
  if (typeof a.url === "string" && a.url.trim()) {
    const u = a.url.trim();
    return u.length > 32 ? `${u.slice(0, 31)}…` : u;
  }
  return null;
}

function computeCacheHitPct(usage: unknown): { pct: number | null; cacheRead: number; promptTotal: number } {
  if (!usage || typeof usage !== "object") return { pct: null, cacheRead: 0, promptTotal: 0 };
  const u = usage as { input?: unknown; cacheRead?: unknown; cacheWrite?: unknown };
  const input = typeof u.input === "number" && Number.isFinite(u.input) && u.input > 0 ? u.input : 0;
  const cacheRead =
    typeof u.cacheRead === "number" && Number.isFinite(u.cacheRead) && u.cacheRead > 0 ? u.cacheRead : 0;
  const cacheWrite =
    typeof u.cacheWrite === "number" && Number.isFinite(u.cacheWrite) && u.cacheWrite > 0 ? u.cacheWrite : 0;
  const promptTotal = input + cacheRead + cacheWrite;
  if (promptTotal <= 0) return { pct: null, cacheRead: 0, promptTotal: 0 };
  return {
    pct: Math.max(0, Math.min(100, Math.round((cacheRead / promptTotal) * 100))),
    cacheRead,
    promptTotal,
  };
}

function extractMessageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((p) => {
      if (typeof p === "string") return p;
      if (p && typeof p === "object" && (p as { type?: unknown }).type === "text") {
        const t = (p as { text?: unknown }).text;
        return typeof t === "string" ? t : "";
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

export default function piDeckBridgeExtension(pi: ExtensionAPI): void {
  const HC_TERMINAL_ID = process.env.HC_TERMINAL_ID?.trim() || "";
  const hasHerdr = Boolean(HC_TERMINAL_ID);

  const harnessStore = new HarnessStore();
  const isSubagent = hasHerdr && harnessStore.isSubagent;
  const touchedStore = new TouchedStore();
  const skillTracker = new SkillTracker();
  const pendingReadArgs = new Map<string, { path: string; offset?: number; limit?: number }>();
  const costLedger = hasHerdr ? new CostLedgerStore() : undefined;
  const preDispatchSnapshots = new Map<string, Promise<WorkspacePreSnapshot>>();
  const pendingWritableByWorker = new Map<string, WorkspacePreSnapshot>();

  let sessionEpoch = 0;
  let isWorking = false;
  let currentCtx: ExtensionContext | undefined;
  let hcPollTimer: ReturnType<typeof setInterval> | undefined;
  let herdrBridge: HerdrBridge | undefined;
  let lastCmdAck: TelemetryCommandAck | null = null;
  let pendingAskToolCallId: string | null = null;

  const cockpit = {
    phase: "idle" as CockpitPhase,
    phaseStartedAt: null as number | null,
    turnStartedAt: null as number | null,
    streamRequestAt: null as number | null,
    firstTokenAt: null as number | null,
    streamChars: 0,
    tokPerSec: null as number | null,
    tokPerSecLive: false,
    ttftMs: null as number | null,
    cacheHitPct: null as number | null,
    sessionCacheRead: 0,
    sessionPromptTotal: 0,
    toolCalls: 0,
    toolErrors: 0,
    activeTools: new Map<string, CockpitActiveTool>(),
    phaseHistory: [] as CockpitPhaseHistoryItem[],
    compaction: {
      active: false,
      lastCompactedAt: null,
      tokensBefore: null,
      reason: null,
    } as CockpitCompactionState,
    pendingAsk: null as CockpitPendingAsk | null,
    speedHistory: [] as number[],
    lastStreamPublishAt: 0,
  };

  const setCockpitPhase = (nextPhase: CockpitPhase, now = Date.now(), toolName?: string): boolean => {
    const prevPhase = cockpit.phase;
    const last = cockpit.phaseHistory[cockpit.phaseHistory.length - 1];
    if (prevPhase === nextPhase) {
      if (toolName && last && last.endedAt === null && last.toolName !== toolName) {
        last.endedAt = now;
        cockpit.phaseHistory.push({ phase: nextPhase, startedAt: now, endedAt: null, toolName });
        if (cockpit.phaseHistory.length > MAX_PHASE_HISTORY) {
          cockpit.phaseHistory.splice(0, cockpit.phaseHistory.length - MAX_PHASE_HISTORY);
        }
        cockpit.phaseStartedAt = now;
        return true;
      }
      return false;
    }

    if (last && last.endedAt === null) {
      last.endedAt = now;
    }
    cockpit.phase = nextPhase;
    cockpit.phaseStartedAt = nextPhase === "idle" ? null : now;

    if (nextPhase !== "idle") {
      const updatedLast = cockpit.phaseHistory[cockpit.phaseHistory.length - 1];
      const sameAsLast =
        updatedLast &&
        updatedLast.phase === nextPhase &&
        (updatedLast.toolName ?? undefined) === (toolName ?? undefined);
      if (sameAsLast && updatedLast.endedAt !== null && now - updatedLast.endedAt <= SHORT_SAME_PHASE_MERGE_MS) {
        updatedLast.endedAt = null;
      } else {
        cockpit.phaseHistory.push({
          phase: nextPhase,
          startedAt: now,
          endedAt: null,
          ...(toolName ? { toolName } : {}),
        });
      }
      if (cockpit.phaseHistory.length > MAX_PHASE_HISTORY) {
        cockpit.phaseHistory.splice(0, cockpit.phaseHistory.length - MAX_PHASE_HISTORY);
      }
    }
    return true;
  };

  const resetCockpit = (): void => {
    cockpit.phase = "idle";
    cockpit.phaseStartedAt = null;
    cockpit.turnStartedAt = null;
    cockpit.streamRequestAt = null;
    cockpit.firstTokenAt = null;
    cockpit.streamChars = 0;
    cockpit.tokPerSec = null;
    cockpit.tokPerSecLive = false;
    cockpit.ttftMs = null;
    cockpit.cacheHitPct = null;
    cockpit.sessionCacheRead = 0;
    cockpit.sessionPromptTotal = 0;
    cockpit.toolCalls = 0;
    cockpit.toolErrors = 0;
    cockpit.activeTools.clear();
    cockpit.phaseHistory = [];
    cockpit.compaction = {
      active: false,
      lastCompactedAt: null,
      tokensBefore: null,
      reason: null,
    };
    cockpit.pendingAsk = null;
    pendingAskToolCallId = null;
    cockpit.speedHistory = [];
    cockpit.lastStreamPublishAt = 0;
  };

  const restoreCockpitFromBranch = (branch: readonly unknown[]): void => {
    resetCockpit();
    for (const raw of branch) {
      if (!raw || typeof raw !== "object") continue;
      const entry = raw as { type?: unknown; message?: unknown; usage?: unknown };
      if (entry.type === "message" && entry.message && typeof entry.message === "object") {
        const msg = entry.message as { role?: unknown; usage?: unknown; isError?: unknown };
        if (msg.role === "assistant" && msg.usage) {
          const { pct, cacheRead, promptTotal } = computeCacheHitPct(msg.usage);
          const rawOut = (msg.usage as { output?: unknown }).output;
          const outTokens =
            typeof rawOut === "number" && Number.isFinite(rawOut) && rawOut > 0 ? rawOut : 0;
          if (promptTotal > 0 && (outTokens > 0 || cacheRead > 0)) {
            cockpit.sessionCacheRead += cacheRead;
            cockpit.sessionPromptTotal += promptTotal;
            cockpit.cacheHitPct = pct;
          }
        } else if (msg.role === "toolResult") {
          cockpit.toolCalls += 1;
          if (msg.isError === true) cockpit.toolErrors += 1;
        }
      } else if (entry.type === "usage" && entry.usage) {
        const { pct, cacheRead, promptTotal } = computeCacheHitPct(entry.usage);
        const rawOut = (entry.usage as { output?: unknown }).output;
        const outTokens =
          typeof rawOut === "number" && Number.isFinite(rawOut) && rawOut > 0 ? rawOut : 0;
        if (promptTotal > 0 && (outTokens > 0 || cacheRead > 0)) {
          cockpit.sessionCacheRead += cacheRead;
          cockpit.sessionPromptTotal += promptTotal;
          cockpit.cacheHitPct = pct;
        }
      }
    }
  };

  const buildCockpitMetrics = (): TelemetryCockpitMetrics => {
    const sortedActiveTools = [...cockpit.activeTools.values()].sort((a, b) => a.startedAt - b.startedAt);
    const activeTools = sortedActiveTools.slice(0, MAX_ACTIVE_TOOLS).map((t) => ({ ...t }));
    const activeTool = sortedActiveTools.length > 0 ? { ...sortedActiveTools[sortedActiveTools.length - 1] } : null;
    const sessionCacheHitPct =
      cockpit.sessionPromptTotal > 0
        ? Math.max(
            0,
            Math.min(100, Math.round((cockpit.sessionCacheRead / cockpit.sessionPromptTotal) * 100)),
          )
        : null;
    return {
      phase: cockpit.phase,
      phaseStartedAt: cockpit.phaseStartedAt,
      turnStartedAt: cockpit.turnStartedAt,
      tokPerSec: cockpit.tokPerSec,
      tokPerSecLive: cockpit.tokPerSecLive,
      ttftMs: cockpit.ttftMs,
      cacheHitPct: cockpit.cacheHitPct,
      sessionCacheHitPct,
      toolCalls: cockpit.toolCalls,
      toolErrors: cockpit.toolErrors,
      activeTool,
      activeTools,
      phaseHistory: cockpit.phaseHistory.slice(-MAX_PHASE_HISTORY).map((h) => ({ ...h })),
      compaction: { ...cockpit.compaction },
      pendingAsk: cockpit.pendingAsk
        ? { ...cockpit.pendingAsk, options: [...cockpit.pendingAsk.options] }
        : null,
      speedHistory: cockpit.speedHistory.slice(-MAX_SPEED_HISTORY),
    };
  };

  const liveContext = (): ExtensionContext | undefined => {
    const ctx = currentCtx;
    if (!ctx) return undefined;
    try {
      void ctx.mode;
      return ctx;
    } catch {
      currentCtx = undefined;
      return undefined;
    }
  };

  const isTrusted = (ctx: ExtensionContext): boolean => {
    return typeof ctx.isProjectTrusted === "function" ? ctx.isProjectTrusted() : true;
  };

  const countBranchUserTurns = (ctx: ExtensionContext): number => {
    let turns = 0;
    try {
      for (const entry of ctx.sessionManager.getBranch()) {
        if (entry.type === "message" && entry.message.role === "user") {
          turns += 1;
        }
      }
    } catch {
      return 0;
    }
    return turns;
  };

  const recordCostLedger = (ctxOverride?: ExtensionContext): void => {
    if (!hasHerdr || !costLedger) return;
    const ctx = ctxOverride ?? liveContext();
    if (!ctx) return;
    const trusted = isTrusted(ctx);
    const model = buildModelInfo(ctx);
    const context = buildContextInfo(ctx);
    const turns = harnessStore.selfTurns;

    let sessionId = "";
    let sessionName: string | null = null;
    try {
      sessionId = ctx.sessionManager.getSessionId() || "";
    } catch {
      sessionId = "";
    }
    try {
      sessionName = ctx.sessionManager.getSessionName() ?? null;
    } catch {
      sessionName = null;
    }

    const role = isSubagent ? harnessStore.getRoleIdentity(ctx.cwd, trusted) : null;
    const parentAddress = isSubagent
      ? (role?.parentAddress ?? process.env.HC_PARENT_TERMINAL_ID?.trim() ?? null)
      : null;

    let tierId: string | null = null;
    if (isSubagent) {
      tierId = role?.tierId ?? null;
    } else {
      try {
        const tierBar = harnessStore.resolveTierBar(
          ctx.cwd,
          trusted,
          ctx.model?.provider,
          ctx.model?.id,
          ctx.thinkingLevel,
        );
        tierId = tierBar.items.find((i) => i.active)?.tierId ?? null;
      } catch {
        tierId = null;
      }
    }

    const cacheHitPct = getSessionCacheHitPct() ?? cockpit.cacheHitPct ?? null;
    costLedger.upsert({
      sessionId,
      terminalId: HC_TERMINAL_ID,
      isSubagent,
      parentAddress,
      role: role?.roleId ?? null,
      cwd: ctx.cwd,
      sessionName,
      provider: model?.provider ?? "",
      modelId: model?.id ?? "",
      tierId,
      turns,
      tokens: context.tokens,
      cost: context.cost,
      cacheHitPct,
    });
  };

  const parseWorkerModelRef = (rawModel: string): { provider: string; modelId: string } => {
    const trimmed = String(rawModel || "").trim();
    if (!trimmed) return { provider: "", modelId: "" };
    const withoutThinking = trimmed.replace(/:(?:off|minimal|low|medium|high|xhigh|max)$/i, "");
    const slashIdx = withoutThinking.indexOf("/");
    if (slashIdx > 0) {
      return {
        provider: withoutThinking.slice(0, slashIdx).trim(),
        modelId: withoutThinking.slice(slashIdx + 1).trim(),
      };
    }
    return { provider: "", modelId: withoutThinking };
  };

  const recordInprocWorkersToCostLedger = (toolCallId: string, ctx: ExtensionContext): void => {
    if (!hasHerdr || !costLedger || isSubagent) return;
    const workers = harnessStore
      .snapshot()
      .filter((w) => w.callId === toolCallId && w.runtime === "inproc");
    if (workers.length === 0) return;

    let parentSessionId = "";
    let parentSessionName: string | null = null;
    try {
      parentSessionId = ctx.sessionManager.getSessionId() || "";
    } catch {
      parentSessionId = "";
    }
    try {
      parentSessionName = ctx.sessionManager.getSessionName() ?? null;
    } catch {
      parentSessionName = null;
    }

    for (const w of workers) {
      const { provider, modelId } = parseWorkerModelRef(w.model);
      const workerKeyId = (w.nodeId || w.termName || w.id || "worker").trim();
      const tokens =
        typeof w.usage?.totalTokens === "number"
          ? w.usage.totalTokens
          : typeof w.usage?.contextTokens === "number"
            ? w.usage.contextTokens
            : typeof w.usage?.outputTokens === "number"
              ? w.usage.outputTokens
              : null;
      const cost = typeof w.usage?.cost === "number" ? w.usage.cost : null;
      const cacheHitPct = typeof w.usage?.cacheHitPct === "number" ? w.usage.cacheHitPct : null;
      costLedger.upsert({
        sessionId: `${parentSessionId || HC_TERMINAL_ID}:${toolCallId}:${workerKeyId}`,
        terminalId: `inproc:${workerKeyId}`,
        isSubagent: true,
        parentAddress: HC_TERMINAL_ID,
        role: w.role || null,
        cwd: ctx.cwd,
        sessionName: w.title || parentSessionName,
        provider,
        modelId,
        tierId: w.tier || null,
        turns: Math.max(0, w.turn || 0),
        tokens,
        cost,
        cacheHitPct,
        bootStartedAt: typeof w.startedAt === "number" ? w.startedAt : Date.now(),
        now: typeof w.finishedAt === "number" ? w.finishedAt : Date.now(),
      });
    }
  };

  const publish = (immediate = false): void => {
    if (!hasHerdr) return;
    recordCostLedger();
    if (immediate) herdrBridge?.publishNow();
    else herdrBridge?.schedulePublish();
  };

  const getActiveTool = (): CockpitActiveTool | null => {
    let latest: CockpitActiveTool | null = null;
    for (const tool of cockpit.activeTools.values()) {
      if (!latest || tool.startedAt >= latest.startedAt) {
        latest = tool;
      }
    }
    return latest;
  };

  const getSessionCacheHitPct = (): number | null => {
    if (cockpit.sessionPromptTotal <= 0) return null;
    return Math.max(
      0,
      Math.min(100, Math.round((cockpit.sessionCacheRead / cockpit.sessionPromptTotal) * 100)),
    );
  };

  const cockpitUi = new CockpitUiController({
    isSubagent,
    terminalId: HC_TERMINAL_ID,
    isWorking: () => isWorking,
    getPhase: () => cockpit.phase,
    getPhaseStartedAt: () => cockpit.phaseStartedAt,
    isCompacting: () => cockpit.compaction.active,
    getTokPerSec: () => cockpit.tokPerSec,
    getSpeedHistory: () => cockpit.speedHistory,
    getCacheHitPct: () => cockpit.cacheHitPct ?? getSessionCacheHitPct(),
    getActiveTool,
    getCompactionConfig: (ctx) => {
      const info = buildContextInfo(ctx);
      return {
        enabled: info.compactionEnabled !== false,
        reserveTokens: typeof info.reserveTokens === "number" ? info.reserveTokens : null,
      };
    },
    getRoleId: (ctx) => harnessStore.getRoleIdentity(ctx.cwd, isTrusted(ctx))?.roleId ?? null,
    isRoleWritable: (ctx) => harnessStore.getRoleIdentity(ctx.cwd, isTrusted(ctx))?.writable ?? false,
    getParentAddress: () => harnessStore.selfParentAddress ?? (process.env.HC_PARENT_TERMINAL_ID?.trim() || null),
    getActiveTier: (ctx) => {
      try {
        const bar = harnessStore.resolveTierBar(
          ctx.cwd,
          isTrusted(ctx),
          ctx.model?.provider,
          ctx.model?.id,
          ctx.thinkingLevel,
        );
        const active = bar.items.find((i) => i.active);
        return active?.cmdName ?? null;
      } catch {
        return null;
      }
    },
    getLiveWorkerCount: () => {
      if (isSubagent) return 0;
      return harnessStore
        .snapshot()
        .filter((w) => (w.status === "working" && w.dagState !== "queued") || w.status === "blocked")
        .length;
    },
    getQueuedWorkerCount: () => {
      if (isSubagent) return 0;
      return harnessStore
        .snapshot()
        .filter((w) => w.status === "working" && w.dagState === "queued")
        .length;
    },
    getLiveWorkers: () => {
      if (isSubagent) return [];
      return harnessStore
        .snapshot()
        .filter((w) => (w.status === "working" && w.dagState !== "queued") || w.status === "blocked")
        .map((w) => ({
          role: w.role,
          termName: w.termName,
          title: w.title,
          status: w.status as "working" | "blocked",
          startedAt: w.startedAt,
        }));
    },
    getLoadedSkills: () => skillTracker.snapshot().loaded,
    resolveSkillForReadPath: (rawPath, cwd) => skillTracker.resolveSkillForReadPath(rawPath, cwd),
    getSkillStatus: (name) => skillTracker.getLoadedStatus(name),
    getEditorPaddingX: () => {
      const rawPad = (pi as { getSettings?: () => { editorPaddingX?: unknown } }).getSettings?.()?.editorPaddingX;
      return typeof rawPad === "number" && Number.isFinite(rawPad) && rawPad >= 2 ? Math.floor(rawPad) : 2;
    },
  });

  pi.registerCommand("cockpit-ui", {
    description: "Toggle Pi Deck tactical Cockpit TUI chrome (on|off|minimal|toggle)",
    handler: async (args, ctx) => {
      cockpitUi.handleToggleCommand(args ?? "", ctx);
    },
  });

  const COMPACT_CARD_ENTRY_TYPE = "pi-deck-compact-card";
  const WAVE_CARD_ENTRY_TYPE = "pi-deck-wave-card";

  if (typeof pi.registerEntryRenderer === "function") {
    pi.registerEntryRenderer(COMPACT_CARD_ENTRY_TYPE, (entry, _options, theme) => ({
      render: (width: number) =>
        formatCompactionCardLines((entry.data ?? {}) as CompactionMilestoneData, width, theme),
      invalidate: () => {},
    }));
    pi.registerEntryRenderer(WAVE_CARD_ENTRY_TYPE, (entry, _options, theme) => ({
      render: (width: number) =>
        formatWaveSettlementCardLines((entry.data ?? {}) as WaveSettlementData, width, theme),
      invalidate: () => {},
    }));
  }

  let hudOpen = false;
  const openTacticalHud = async (ctx: ExtensionContext): Promise<void> => {
    if (ctx.mode !== "tui") {
      ctx.ui.notify("/hud requires interactive TUI mode", "warning");
      return;
    }
    if (hudOpen) return;
    hudOpen = true;
    try {
      const buildHudSnapshot = (): HudOverlaySnapshot => {
        const ctxInfo = buildContextInfo(ctx);
        let totalCost = 0;
        try {
          totalCost = sumBranchCost(ctx.sessionManager.getBranch());
        } catch {
          totalCost = 0;
        }
        const touchedList = touchedStore.snapshot();
        const tierBar = !isSubagent
          ? harnessStore.resolveTierBar(
              ctx.cwd,
              isTrusted(ctx),
              ctx.model?.provider,
              ctx.model?.id,
              ctx.thinkingLevel,
            )
          : { items: [] };
        const activeWorkers = isSubagent
          ? []
          : harnessStore
              .snapshot()
              .filter((w) => (w.status === "working" && w.dagState !== "queued") || w.status === "blocked");
        return {
          deckTitle: readDeckTitle(),
          terminalId: HC_TERMINAL_ID,
          modelId: ctx.model?.id || "unknown",
          provider: ctx.model?.provider || "",
          thinkingLevel: ctx.thinkingLevel || "off",
          phase: cockpit.phase,
          isWorking,
          tokens: ctxInfo.tokens,
          contextWindow: ctxInfo.contextWindow,
          percent: ctxInfo.percent,
          reserveTokens: typeof ctxInfo.reserveTokens === "number" ? ctxInfo.reserveTokens : null,
          compactionEnabled: ctxInfo.compactionEnabled !== false,
          tokPerSec: cockpit.tokPerSec,
          cacheHitPct: cockpit.cacheHitPct ?? getSessionCacheHitPct(),
          totalCost,
          speedHistory: cockpit.speedHistory,
          phaseHistory: cockpit.phaseHistory.slice(-MAX_PHASE_HISTORY).map((h) => ({ ...h })),
          liveWorkerCount: activeWorkers.length,
          workers: activeWorkers.map((w) => ({ role: w.role, status: w.status })),
          touchedFiles: (Array.isArray(touchedList) ? touchedList : [])
            .map((f) => ({
              path: f.relPath || f.absPath || "",
              added: typeof f.added === "number" ? f.added : 0,
              removed: typeof f.removed === "number" ? f.removed : 0,
            }))
            .filter((f) => Boolean(f.path))
            .sort((a, b) => b.added + b.removed - (a.added + a.removed)),
          tiers: Array.isArray(tierBar?.items)
            ? tierBar.items.map((i) => ({ cmdName: i.cmdName, active: Boolean(i.active) }))
            : [],
          skills: skillTracker.snapshot(),
        };
      };

      const action = await ctx.ui.custom<HudOverlayAction | null>(
        (_tui, theme, keybindings, done) =>
          new TacticalHudOverlay({
            getSnapshot: buildHudSnapshot,
            theme,
            keybindings,
            done,
          }),
        {
          overlay: true,
          overlayOptions: {
            anchor: "center",
            width: "78%",
            maxWidth: 86,
            minWidth: 50,
          },
        },
      );
      if (action?.type === "tier") {
        await handleSelectTier(action.cmdName);
        syncUi(ctx, true);
        publish(true);
      } else if (action?.type === "compact") {
        ctx.compact();
      }
    } finally {
      hudOpen = false;
    }
  };

  pi.registerCommand("hud", {
    description: "Open Pi Deck holographic tactical HUD overlay",
    handler: async (_args, ctx) => {
      await openTacticalHud(ctx);
    },
  });

  pi.registerToolRenderer((toolName, next) => cockpitUi.wrapToolRenderer(toolName, next));

  const syncUi = (ctx: ExtensionContext | undefined, force = false): void => {
    if (!ctx || ctx.mode !== "tui") return;
    cockpitUi.syncWorkingState(ctx, force);
  };

  const flushSubagentTouchedSpool = (isFinal: boolean): void => {
    if (!hasHerdr || !isSubagent) return;
    const parentAddr = harnessStore.selfParentAddress || process.env.HC_PARENT_TERMINAL_ID?.trim() || null;
    if (!parentAddr) return;
    const files = touchedStore.exportSpoolItems();
    if (files.length === 0) return;
    const ctx = liveContext();
    const role = ctx ? harnessStore.getRoleIdentity(ctx.cwd, isTrusted(ctx)) : null;
    writeSubagentTouchedSpool(parentAddr, {
      version: 1,
      parentAddress: parentAddr,
      workerAddress: HC_TERMINAL_ID,
      workerRole: role?.roleId || "worker",
      workerName: role?.roleId || HC_TERMINAL_ID,
      cwd: ctx?.cwd || process.cwd(),
      updatedAt: Date.now(),
      final: isFinal,
      files,
    });
  };

  const buildTelemetrySnapshot = (): TelemetrySnapshot | null => {
    const ctx = liveContext();
    if (!ctx) return null;
    const trusted = isTrusted(ctx);
    const status: "idle" | "working" =
      isWorking || (typeof ctx.isIdle === "function" && !ctx.isIdle()) ? "working" : "idle";
    const model = buildModelInfo(ctx);
    const context = buildContextInfo(ctx);
    const oscStatus = ctx.mode === "tui" && process.env.PI_PROGRAM_STATUS !== "0";

    if (isSubagent) {
      const role = harnessStore.getRoleIdentity(ctx.cwd, trusted);
      const parentAddress = role?.parentAddress ?? process.env.HC_PARENT_TERMINAL_ID?.trim() ?? null;
      let sessionId = "";
      try {
        sessionId = ctx.sessionManager.getSessionId() || "";
      } catch {
        sessionId = "";
      }
      const startedAt = costLedger?.bootStartedAt;
      const ledgerKey =
        startedAt !== undefined
          ? buildCostLedgerKey({
              isSubagent: true,
              sessionId,
              terminalId: HC_TERMINAL_ID,
              bootStartedAt: startedAt,
              pid: process.pid,
            })
          : undefined;
      return {
        version: TELEMETRY_VERSION,
        terminalId: HC_TERMINAL_ID,
        pid: process.pid,
        isSubagent: true,
        role,
        parentAddress,
        cwd: ctx.cwd,
        sessionId,
        ...(ledgerKey ? { ledgerKey } : {}),
        ...(startedAt !== undefined ? { startedAt } : {}),
        oscStatus,
        updatedAt: Date.now(),
        status,
        model,
        context,
        turns: harnessStore.selfTurns,
        cockpit: buildCockpitMetrics(),
        skills: skillTracker.snapshot(),
        lastCmdAck,
        touched: {
          totals: touchedStore.totals(),
          files: touchedStore.snapshot().map((f) =>
            sanitizeTouchedFileForTelemetry({
              ...f,
              byWorker: true,
              workerAddress: HC_TERMINAL_ID,
              workerRole: role?.roleId ?? null,
              workerName: role?.roleId ?? HC_TERMINAL_ID,
            }),
          ),
        },
      };
    }

    const cfg = harnessStore.getConfig(ctx.cwd, trusted);
    const tierBar = harnessStore.resolveTierBar(
      ctx.cwd,
      trusted,
      ctx.model?.provider,
      ctx.model?.id,
      ctx.thinkingLevel,
    );
    const workers = harnessStore
      .snapshot()
      .map((w) => sanitizeWorkerForTelemetry(w, harnessStore.readFullTaskSpec(w)));
    const files = touchedStore.snapshot().map(sanitizeTouchedFileForTelemetry);
    const totals = touchedStore.totals();

    let sessionId = "";
    let sessionName: string | null = null;
    try {
      sessionId = ctx.sessionManager.getSessionId() || "";
    } catch {
      sessionId = "";
    }
    try {
      sessionName = ctx.sessionManager.getSessionName() ?? null;
    } catch {
      sessionName = null;
    }

    const startedAt = costLedger?.bootStartedAt;
    const ledgerKey =
      startedAt !== undefined
        ? buildCostLedgerKey({
            isSubagent: false,
            sessionId,
            terminalId: HC_TERMINAL_ID,
            bootStartedAt: startedAt,
            pid: process.pid,
          })
        : undefined;

    return {
      version: TELEMETRY_VERSION,
      terminalId: HC_TERMINAL_ID,
      pid: process.pid,
      isSubagent: false,
      role: null,
      parentAddress: null,
      cwd: ctx.cwd,
      sessionId,
      sessionName,
      ...(ledgerKey ? { ledgerKey } : {}),
      ...(startedAt !== undefined ? { startedAt } : {}),
      oscStatus,
      updatedAt: Date.now(),
      status,
      model,
      context,
      turns: harnessStore.selfTurns,
      cockpit: buildCockpitMetrics(),
      skills: skillTracker.snapshot(),
      lastCmdAck,
      tierBar,
      promptBar: discoverPromptShortcuts(ctx.cwd, trusted),
      configuredRoles: Object.keys(cfg.roles),
      workers,
      touched: {
        currentTurn: touchedStore?.turn ?? 0,
        totals,
        files,
      },
    };
  };

  const flushPersistence = (): void => {
    if (isSubagent) return;
    const ctx = liveContext();
    if (!ctx) return;
    const touchedPayload = touchedStore?.consumePersistPayload() ?? null;
    if (touchedPayload !== null && touchedStore) {
      try {
        pi.appendEntry(TOUCHED_ENTRY_TYPE, {
          turn: touchedStore.turn,
          items: touchedPayload,
        });
      } catch {
        // Ignore if session does not accept writes right now
      }
    }
    const harnessPayload = harnessStore.consumePersistPayload();
    if (harnessPayload !== null) {
      try {
        pi.appendEntry(HARNESS_ENTRY_TYPE, {
          workers: harnessPayload,
        });
      } catch {
        // Ignore
      }
    }
  };

  const setCmdAck = (
    cmd: BridgeCommand,
    status: TelemetryCommandAck["status"],
    message?: string,
  ): void => {
    lastCmdAck = {
      id: cmd.id,
      type: cmd.type,
      status,
      ...(message ? { message } : {}),
      at: Date.now(),
    };
    publish(true);
  };

  const handleSelectTier = async (
    cmdName: string,
  ): Promise<{ status: TelemetryCommandAck["status"]; message?: string }> => {
    const ctx = liveContext();
    if (!ctx) return { status: "error", message: "No active session context" };

    const cfg = harnessStore.getConfig(ctx.cwd, isTrusted(ctx));
    const cmdSpec = cfg.commands.find((c) => c.cmdName === cmdName);
    if (!cmdSpec) {
      return { status: "rejected", message: `Unknown tier command: ${cmdName}` };
    }
    const tier = cfg.tiers[cmdSpec.tierId];
    if (!tier) {
      if (ctx.mode === "tui") {
        ctx.ui.notify(`未找到档位 "${cmdSpec.tierId}" 配置`, "warning");
      }
      return { status: "rejected", message: `Missing tier config: ${cmdSpec.tierId}` };
    }

    const model = ctx.modelRegistry.find(tier.provider, tier.model);
    if (!model) {
      if (ctx.mode === "tui") {
        ctx.ui.notify(`模型未注册: ${tier.provider}/${tier.model}`, "warning");
      }
      return { status: "rejected", message: `Model not found: ${tier.provider}/${tier.model}` };
    }

    const ok = await pi.setModel(model);
    if (!ok) {
      if (ctx.mode === "tui") {
        ctx.ui.notify(`无法切换至 ${tier.provider}/${tier.model}`, "warning");
      }
      return { status: "rejected", message: `Failed to switch model: ${tier.provider}/${tier.model}` };
    }
    const thinking: ThinkingLevel = VALID_THINKING.has(tier.thinking)
      ? (tier.thinking as ThinkingLevel)
      : "high";
    pi.setThinkingLevel(thinking);

    const idle = !isWorking && (typeof ctx.isIdle !== "function" || ctx.isIdle());
    if (idle) {
      if (ctx.mode === "tui") {
        ctx.ui.notify(`已切换 /${cmdName} → ${tier.model} (${thinking})`, "info");
      }
      return { status: "ok", message: `Switched to ${tier.model} (${thinking})` };
    }
    if (ctx.mode === "tui") {
      ctx.ui.notify(`已预约切换 /${cmdName} → ${tier.model} (${thinking})，下一次请求生效`, "info");
    }
    return { status: "queued", message: "Armed for next LLM request" };
  };

  const SUBAGENT_ALLOWED_COMMANDS = new Set<BridgeCommand["type"]>([
    "abort_turn",
    "steer_turn",
  ]);

  const handleBridgeCommand = async (cmd: BridgeCommand): Promise<void> => {
    try {
      const ctx = liveContext();
      if (!ctx) {
        setCmdAck(cmd, "error", "No active session context");
        return;
      }
      if (isSubagent && !SUBAGENT_ALLOWED_COMMANDS.has(cmd.type)) {
        setCmdAck(cmd, "rejected", `Command "${cmd.type}" is disabled in subagent`);
        return;
      }

      if (cmd.type === "abort_turn") {
        const busy = isWorking || (typeof ctx.isIdle === "function" && !ctx.isIdle());
        if (!busy) {
          setCmdAck(cmd, "rejected", "Session already idle");
          return;
        }
        ctx.abort();
        setCmdAck(cmd, "ok", "Turn aborted");
        return;
      }
      if (cmd.type === "steer_turn") {
        const busy = isWorking || (typeof ctx.isIdle === "function" && !ctx.isIdle());
        if (busy) {
          const deliverAs = cmd.deliverAs ?? "steer";
          await pi.sendUserMessage(cmd.text, { deliverAs });
          setCmdAck(cmd, "ok", `Delivered as ${deliverAs}`);
        } else {
          await pi.sendUserMessage(cmd.text);
          setCmdAck(cmd, "ok", "Sent message");
        }
        return;
      }
      if (cmd.type === "select_tier") {
        const res = await handleSelectTier(cmd.cmdName);
        setCmdAck(cmd, res.status, res.message);
        return;
      }
      if (cmd.type === "sync_workers") {
        const { newlySettledWorkers } = await harnessStore.syncLiveTerminals(ctx.cwd, isTrusted(ctx));
        if (newlySettledWorkers.length > 0) {
          consumeWritableSnapshots(newlySettledWorkers, sessionEpoch);
        }
        cockpitUi.syncHarnessWidget(ctx);
        setCmdAck(cmd, "ok", "Workers synced");
        return;
      }
      if (ctx.mode !== "tui") {
        setCmdAck(cmd, "rejected", "Command requires TUI mode");
        return;
      }
      if (cmd.type === "run_slash") {
        const line = cmd.args ? `/${cmd.command} ${cmd.args}` : `/${cmd.command}`;
        const preview = sanitizeSingleLine(line);
        const shortPreview = preview.length > 80 ? `${preview.slice(0, 79)}…` : preview;
        if (cmd.mode === "draft") {
          ctx.ui.setEditorText(line);
          ctx.ui.notify(`已填入草稿: ${shortPreview}`, "info");
          setCmdAck(cmd, "ok", "Draft loaded");
          return;
        }
        const busy = isWorking || (typeof ctx.isIdle === "function" && !ctx.isIdle());
        await pi.sendUserMessage(line, {
          expandPromptTemplates: true,
          ...(busy ? { deliverAs: "followUp" } : {}),
        });
        ctx.ui.notify(busy ? `已加入队列: ${shortPreview}` : `已执行: ${shortPreview}`, "info");
        setCmdAck(cmd, busy ? "queued" : "ok", busy ? "Queued after current turn" : `Executed ${shortPreview}`);
        return;
      }
      if (cmd.type === "dispatch_role") {
        const isAsync = cmd.waitMode === "async";
        const hints: string[] = [
          isAsync ? "wait: false 异步派发，不要阻塞等待回报" : "wait: true 同步等待回报",
        ];
        if (cmd.runtime && cmd.runtime !== "auto") {
          hints.push(`runtime: "${cmd.runtime}"`);
        }
        if (cmd.isolation) {
          hints.push(`isolation: "${cmd.isolation}"`);
        }
        const filesSection =
          cmd.contextFiles && cmd.contextFiles.length > 0
            ? `\n\n重点关联文件：\n${cmd.contextFiles.map((f) => `- ${f}`).join("\n")}`
            : "";
        const promptText = `请使用 herdr_dispatch 派发角色 "${cmd.roleId}"（传 ${hints.join("，")}）执行以下任务：\n\n${cmd.task}${filesSection}`;
        if (cmd.mode === "draft") {
          ctx.ui.setEditorText(promptText);
          ctx.ui.notify(`已填入派发草稿: ${cmd.roleId}`, "info");
          setCmdAck(cmd, "ok", `Draft loaded: ${cmd.roleId}`);
          return;
        }
        const busy = isWorking || (typeof ctx.isIdle === "function" && !ctx.isIdle());
        await pi.sendUserMessage(promptText, busy ? { deliverAs: "followUp" } : undefined);
        ctx.ui.notify(busy ? `已队列派发请求: ${cmd.roleId}` : `已发起派发: ${cmd.roleId}`, "info");
        setCmdAck(cmd, busy ? "queued" : "ok", busy ? "Queued after current turn" : `Dispatched ${cmd.roleId}`);
        return;
      }
      if (cmd.type === "apply_bundle") {
        const clPart = cmd.changelist ? ` ${cmd.changelist}` : "";
        const line = `/workers apply ${cmd.bundleId}${clPart}`;
        const busy = isWorking || (typeof ctx.isIdle === "function" && !ctx.isIdle());
        await pi.sendUserMessage(line, {
          expandPromptTemplates: true,
          ...(busy ? { deliverAs: "followUp" } : {}),
        });
        ctx.ui.notify(
          busy ? `已队列恢复包落盘: ${cmd.bundleId}` : `正在应用恢复包: ${cmd.bundleId}`,
          "info",
        );
        setCmdAck(
          cmd,
          busy ? "queued" : "ok",
          busy ? `Queued bundle apply ${cmd.bundleId}` : `Applying bundle ${cmd.bundleId}`,
        );
        return;
      }
      if (cmd.type === "quote_to_main") {
        const header = cmd.sourceLabel ? `> [${cmd.sourceLabel}]\n` : "";
        const block = `${header}${cmd.text.trim()}`;
        const existing = typeof ctx.ui.getEditorText === "function" ? ctx.ui.getEditorText() : "";
        const hasExisting = Boolean(existing && existing.trim());
        if (hasExisting) {
          ctx.ui.setEditorText(`${existing.trimEnd()}\n\n`);
        }
        if (typeof ctx.ui.pasteToEditor === "function") {
          ctx.ui.pasteToEditor(block);
        } else {
          ctx.ui.setEditorText(hasExisting ? `${existing.trimEnd()}\n\n${block}` : block);
        }
        ctx.ui.notify("已回填至主会话输入框", "info");
        setCmdAck(cmd, "ok", "Quoted to editor");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCmdAck(cmd, "error", msg.slice(0, 240));
    }
  };

  const stopPoller = (): void => {
    if (hcPollTimer) {
      clearInterval(hcPollTimer);
      hcPollTimer = undefined;
    }
  };

  const startPoller = (epoch: number): void => {
    stopPoller();
    if (!hasHerdr || isSubagent) return;
    hcPollTimer = setInterval(() => {
      if (epoch !== sessionEpoch) return;
      const ctx = liveContext();
      if (!ctx || ctx.mode !== "tui") return;
      if (!harnessStore.hasActiveWorkers()) return;
      void harnessStore
        .syncLiveTerminals(ctx.cwd, isTrusted(ctx))
        .then(({ changed, newlySettledWorkers }) => {
          if (epoch !== sessionEpoch) return;
          if (newlySettledWorkers.length > 0) consumeWritableSnapshots(newlySettledWorkers, epoch);
          if (changed) {
            cockpitUi.syncHarnessWidget(ctx);
            publish();
          }
        })
        .catch(() => {});
    }, HC_POLL_INTERVAL_MS);
    hcPollTimer.unref?.();
  };

  const consumeWritableSnapshots = (
    matchedWorkers: Array<{ termName: string; address: string | null; writable: boolean; report: string }>,
    epoch: number,
  ): void => {
    if (!touchedStore) return;
    for (const mw of matchedWorkers) {
      if (!mw.writable) continue;
      const snap =
        (mw.address ? pendingWritableByWorker.get(mw.address) : undefined) ??
        pendingWritableByWorker.get(mw.termName);
      if (!snap) continue;
      if (mw.address) pendingWritableByWorker.delete(mw.address);
      pendingWritableByWorker.delete(mw.termName);
      void touchedStore
        .reconcileWorkspacePostSnapshot(snap, mw.report)
        .then((changed) => {
          if (epoch === sessionEpoch && changed) publish();
        })
        .catch(() => {});
    }
  };

  const ensureHerdrBridge = (): void => {
    if (!hasHerdr || herdrBridge) return;
    herdrBridge = new HerdrBridge({
      terminalId: HC_TERMINAL_ID,
      isSubagent,
      buildSnapshot: buildTelemetrySnapshot,
      onCommand: handleBridgeCommand,
      onSubagentTouched: isSubagent
        ? undefined
        : (payload) => {
            const ctx = liveContext();
            if (!ctx) return;
            if (touchedStore.ingestWorkerTouched(payload, ctx.cwd)) {
              if (payload.final || !isWorking) flushPersistence();
              publish(true);
            }
          },
    });
  };

  pi.on("session_start", (_event, ctx) => {
    const epoch = ++sessionEpoch;
    currentCtx = ctx;
    isWorking = false;
    lastCmdAck = null;
    preDispatchSnapshots.clear();
    pendingWritableByWorker.clear();
    pendingReadArgs.clear();
    costLedger?.resetCache();
    skillTracker.syncCatalogFromCommands(pi.getCommands?.());

    if (isSubagent) {
      const branch = ctx.sessionManager.getBranch();
      harnessStore.reset();
      harnessStore.setSelfTurnCount(countBranchUserTurns(ctx));
      touchedStore.restoreFromBranch(branch, ctx.cwd);
      restoreCockpitFromBranch(branch);
      skillTracker.rebuildFromBranch(branch, ctx.cwd);
      ensureHerdrBridge();
      herdrBridge?.publishNow();
      if (ctx.mode === "tui") {
        cockpitUi.apply(ctx);
      }
      if (hasHerdr) {
        void harnessStore
          .resolveSelfParentAddress()
          .then((parentAddr) => {
            if (epoch === sessionEpoch && parentAddr) {
              flushSubagentTouchedSpool(false);
              herdrBridge?.publishNow();
            }
          })
          .catch(() => {});
      }
      return;
    }

    const trusted = isTrusted(ctx);
    const branch = ctx.sessionManager.getBranch();
    touchedStore.restoreFromBranch(branch, ctx.cwd);
    harnessStore.restoreFromBranch(branch, ctx.cwd, trusted);
    restoreCockpitFromBranch(branch);
    skillTracker.rebuildFromBranch(branch, ctx.cwd);
    ensureHerdrBridge();
    herdrBridge?.publishNow();

    if (ctx.mode === "tui") {
      cockpitUi.apply(ctx);
      startPoller(epoch);
      if (hasHerdr) {
        void harnessStore
          .syncLiveTerminals(ctx.cwd, trusted)
          .then(({ changed, newlySettledWorkers }) => {
            if (epoch !== sessionEpoch) return;
            if (newlySettledWorkers.length > 0) consumeWritableSnapshots(newlySettledWorkers, epoch);
            if (changed) {
              cockpitUi.syncHarnessWidget(ctx);
              publish(true);
            }
          })
          .catch(() => {});
      }
    }
  });

  pi.on("agent_start", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = true;
    const now = Date.now();
    if (cockpit.compaction.active) {
      cockpit.compaction.active = false;
    }
    cockpit.turnStartedAt = now;
    cockpit.streamRequestAt = now;
    cockpit.firstTokenAt = null;
    cockpit.streamChars = 0;
    cockpit.tokPerSecLive = false;
    setCockpitPhase("thinking", now);
    syncUi(ctx, true);
    herdrBridge?.schedulePublish();
  });

  pi.on("turn_start", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = true;
    const now = Date.now();
    if (cockpit.compaction.active) {
      cockpit.compaction.active = false;
    }
    cockpit.turnStartedAt = now;
    cockpit.streamRequestAt = now;
    cockpit.firstTokenAt = null;
    cockpit.streamChars = 0;
    cockpit.tokPerSecLive = false;
    if (cockpit.activeTools.size === 0) setCockpitPhase("thinking", now);
    syncUi(ctx, true);
    herdrBridge?.schedulePublish();
  });

  pi.on("turn_end", (_event, ctx) => {
    currentCtx = ctx;
    cockpit.tokPerSecLive = false;
    cockpit.pendingAsk = null;
    pendingAskToolCallId = null;
    recordCostLedger(ctx);
    syncUi(ctx);
    herdrBridge?.schedulePublish();
  });

  pi.on("agent_end", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = false;
    if (isSubagent) {
      flushSubagentTouchedSpool(true);
    }
    if (cockpit.compaction.active) {
      cockpit.compaction.active = false;
    }
    cockpit.activeTools.clear();
    cockpit.pendingAsk = null;
    pendingAskToolCallId = null;
    cockpit.tokPerSecLive = false;
    cockpit.turnStartedAt = null;
    setCockpitPhase("idle");
    syncUi(ctx, true);
    herdrBridge?.schedulePublish();
  });

  pi.on("message_start", (event, ctx) => {
    currentCtx = ctx;
    if (event.message?.role === "assistant") {
      const now = Date.now();
      if (cockpit.streamRequestAt === null) {
        cockpit.streamRequestAt = now;
      }
      cockpit.firstTokenAt = null;
      cockpit.streamChars = 0;
      cockpit.tokPerSecLive = false;
      setCockpitPhase("thinking", now);
      herdrBridge?.schedulePublish();
    }
  });

  pi.on("message_update", (event, ctx) => {
    currentCtx = ctx;
    const ev = event.assistantMessageEvent;
    if (!ev) return;
    const now = Date.now();
    let phaseChanged = false;

    if (ev.type === "thinking_start" || ev.type === "thinking_delta") {
      if (cockpit.firstTokenAt === null) {
        cockpit.firstTokenAt = now;
        if (cockpit.streamRequestAt !== null) {
          cockpit.ttftMs = Math.max(0, now - cockpit.streamRequestAt);
        }
      }
      if (ev.type === "thinking_delta" && typeof ev.delta === "string") {
        cockpit.streamChars += ev.delta.length;
      }
      phaseChanged = setCockpitPhase("thinking", now);
    } else if (
      ev.type === "text_start" ||
      ev.type === "text_delta" ||
      ev.type === "toolcall_start" ||
      ev.type === "toolcall_delta"
    ) {
      if (cockpit.firstTokenAt === null) {
        cockpit.firstTokenAt = now;
        if (cockpit.streamRequestAt !== null) {
          cockpit.ttftMs = Math.max(0, now - cockpit.streamRequestAt);
        }
      }
      if ((ev.type === "text_delta" || ev.type === "toolcall_delta") && typeof ev.delta === "string") {
        cockpit.streamChars += ev.delta.length;
      }
      phaseChanged = setCockpitPhase("streaming", now);
    }

    if (cockpit.firstTokenAt !== null) {
      const streamSec = (now - cockpit.firstTokenAt) / 1000;
      const streamedEst = Math.round(cockpit.streamChars / 4);
      const rawPartialOut =
        typeof ev.partial?.usage?.output === "number" && ev.partial.usage.output > 0
          ? ev.partial.usage.output
          : 0;
      const hasBufferedReasoning =
        rawPartialOut > 0 && streamedEst < rawPartialOut * 0.5 && cockpit.streamRequestAt !== null;
      const elapsedSec = hasBufferedReasoning
        ? (now - cockpit.streamRequestAt!) / 1000
        : streamSec;
      const partialOut = rawPartialOut > 0 ? rawPartialOut : streamedEst;
      if (elapsedSec >= 0.25 && partialOut > 0) {
        cockpit.tokPerSec = Math.round((partialOut / elapsedSec) * 10) / 10;
        cockpit.tokPerSecLive = true;
      }
    }

    if (phaseChanged || now - cockpit.lastStreamPublishAt >= STREAM_PUBLISH_THROTTLE_MS) {
      cockpit.lastStreamPublishAt = now;
      syncUi(ctx, phaseChanged);
      herdrBridge?.schedulePublish();
    }
  });

  pi.on("input", (event, ctx) => {
    currentCtx = ctx;
    if (typeof event?.text === "string" && skillTracker.recordSlashInput(event.text)) {
      syncUi(ctx, true);
      publish();
    }
    return undefined;
  });

  pi.on("before_agent_start", (event, ctx) => {
    currentCtx = ctx;
    skillTracker.syncCatalogFromSystemPrompt(
      (event as { systemPromptOptions?: { skills?: unknown } })?.systemPromptOptions?.skills,
    );
    if (event.messageType === "user") {
      harnessStore.setSelfTurnCount(harnessStore.selfTurns + 1);
      touchedStore.advanceTurn();
      if (isSubagent) {
        herdrBridge?.schedulePublish();
        return;
      }
      const inbound = harnessStore.observeInboundText(event.prompt);
      if (inbound.matched) {
        consumeWritableSnapshots(inbound.matchedWorkers, sessionEpoch);
      }
      publish();
    }
  });

  pi.on("message_end", (event, ctx) => {
    currentCtx = ctx;
    if (event.message.role === "assistant") {
      const now = Date.now();
      const usage = (event.message as { usage?: unknown }).usage as
        | { output?: unknown; input?: unknown; cacheRead?: unknown; cacheWrite?: unknown }
        | undefined;
      if (usage) {
        const { pct, cacheRead, promptTotal } = computeCacheHitPct(usage);
        const outTokens =
          typeof usage.output === "number" && Number.isFinite(usage.output) && usage.output > 0
            ? usage.output
            : 0;
        if (promptTotal > 0 && (outTokens > 0 || cacheRead > 0)) {
          cockpit.sessionCacheRead += cacheRead;
          cockpit.sessionPromptTotal += promptTotal;
          cockpit.cacheHitPct = pct;
        }
        const streamedEst = Math.round(cockpit.streamChars / 4);
        const hasBufferedReasoning =
          streamedEst < outTokens * 0.5 && cockpit.streamRequestAt !== null;
        const startAnchor = hasBufferedReasoning
          ? cockpit.streamRequestAt
          : (cockpit.firstTokenAt ?? cockpit.streamRequestAt);
        if (outTokens > 0 && startAnchor !== null) {
          const elapsedSec = Math.max(0.25, (now - startAnchor) / 1000);
          const rate = Math.round((outTokens / elapsedSec) * 10) / 10;
          if (Number.isFinite(rate) && rate > 0 && rate < 2000) {
            cockpit.tokPerSec = rate;
            cockpit.speedHistory.push(rate);
            if (cockpit.speedHistory.length > MAX_SPEED_HISTORY) {
              cockpit.speedHistory.shift();
            }
          }
        }
      }
      cockpit.tokPerSecLive = false;
      cockpit.streamRequestAt = null;
      cockpit.firstTokenAt = null;
      cockpit.streamChars = 0;
      herdrBridge?.schedulePublish();
      return;
    }
    if (event.message.role === "user") {
      const skillChanged = skillTracker.recordMessageContent(event.message.content);
      if (skillChanged) {
        syncUi(ctx, true);
      }
      if (!isSubagent) {
        const text = extractMessageText(event.message.content);
        const inbound = harnessStore.observeInboundText(text);
        if (inbound.matched) {
          consumeWritableSnapshots(inbound.matchedWorkers, sessionEpoch);
          publish();
          return;
        }
      }
      if (skillChanged) {
        publish();
        return;
      }
    }
    herdrBridge?.schedulePublish();
  });

  pi.on("tool_execution_start", (event, ctx) => {
    currentCtx = ctx;
    const now = Date.now();
    cockpit.toolCalls += 1;
    cockpit.activeTools.set(event.toolCallId, {
      name: event.toolName,
      target: extractToolTarget(event.toolName, event.args),
      startedAt: now,
    });
    if (event.toolName === "ask_user") {
      cockpit.pendingAsk = extractPendingAsk(event.args, now);
      pendingAskToolCallId = event.toolCallId;
      setCockpitPhase("blocked", now, "ask_user");
    } else if (event.toolName === "herdr_dispatch") {
      setCockpitPhase("waiting_sub", now, "herdr_dispatch");
    } else {
      setCockpitPhase("tool", now, event.toolName);
    }
    syncUi(ctx, true);

    if (event.toolName === "read") {
      const a = event.args && typeof event.args === "object" ? (event.args as Record<string, unknown>) : {};
      const rawPath = typeof a.path === "string" ? a.path : typeof a.file_path === "string" ? a.file_path : "";
      if (rawPath) {
        pendingReadArgs.set(event.toolCallId, {
          path: rawPath,
          offset: typeof a.offset === "number" && Number.isFinite(a.offset) ? a.offset : undefined,
          limit: typeof a.limit === "number" && Number.isFinite(a.limit) ? a.limit : undefined,
        });
      }
      herdrBridge?.schedulePublish();
      return;
    }
    if (event.toolName === "edit" || event.toolName === "write") {
      touchedStore.captureBeforeTool(event.toolCallId, event.toolName, event.args, ctx.cwd);
      herdrBridge?.schedulePublish();
      return;
    }
    if (isSubagent) {
      herdrBridge?.schedulePublish();
      return;
    }
    if (event.toolName === "herdr_dispatch") {
      const trusted = isTrusted(ctx);
      harnessStore.onDispatchStart(event.toolCallId, event.args, ctx.cwd, trusted);
      cockpitUi.syncHarnessWidget(ctx);
      if (harnessStore.isWritableDispatch(event.args, ctx.cwd, trusted)) {
        preDispatchSnapshots.set(
          event.toolCallId,
          touchedStore.captureWorkspacePreSnapshot(ctx.cwd),
        );
      }
      publish(true);
      return;
    }
    herdrBridge?.schedulePublish();
  });

  pi.on("tool_execution_update", (event, ctx) => {
    currentCtx = ctx;
    if (isSubagent) return;
    if (event.toolName === "herdr_dispatch") {
      if (harnessStore.onDispatchUpdate(event.toolCallId, event.partialResult)) {
        cockpitUi.syncHarnessWidget(ctx);
        publish();
      }
    }
  });

  pi.on("tool_execution_end", (event, ctx) => {
    currentCtx = ctx;
    const now = Date.now();
    cockpit.activeTools.delete(event.toolCallId);
    if (event.isError) cockpit.toolErrors += 1;
    if (event.toolName === "ask_user" || event.toolCallId === pendingAskToolCallId) {
      cockpit.pendingAsk = null;
      pendingAskToolCallId = null;
    }
    if (cockpit.activeTools.size > 0) {
      const latest = getActiveTool();
      const nextPhase: CockpitPhase =
        latest?.name === "ask_user"
          ? "blocked"
          : latest?.name === "herdr_dispatch"
            ? "waiting_sub"
            : "tool";
      setCockpitPhase(nextPhase, now, latest?.name);
    } else if (isWorking) {
      cockpit.streamRequestAt = now;
      cockpit.firstTokenAt = null;
      cockpit.streamChars = 0;
      setCockpitPhase("thinking", now);
    }
    syncUi(ctx, true);

    if (event.toolName === "read") {
      const savedArgs = pendingReadArgs.get(event.toolCallId);
      pendingReadArgs.delete(event.toolCallId);
      const resContent =
        event.result && typeof event.result === "object"
          ? (event.result as { content?: unknown }).content ?? event.result
          : event.result;
      const resultText = extractMessageText(resContent);
      const readRes = savedArgs
        ? skillTracker.recordReadToolEnd({
            path: savedArgs.path,
            offset: savedArgs.offset,
            limit: savedArgs.limit,
            resultText,
            isError: event.isError,
            cwd: ctx.cwd,
            now,
          })
        : null;
      if (readRes) {
        syncUi(ctx, true);
        publish();
      } else {
        herdrBridge?.schedulePublish();
      }
      return;
    }
    if (event.toolName === "edit" || event.toolName === "write") {
      if (touchedStore.finalizeAfterTool(event.toolCallId, event.isError)) {
        if (isSubagent) {
          flushSubagentTouchedSpool(false);
          publish(true);
        } else {
          publish();
        }
      } else {
        herdrBridge?.schedulePublish();
      }
      return;
    }
    if (isSubagent) {
      herdrBridge?.schedulePublish();
      return;
    }
    if (event.toolName === "herdr_dispatch") {
      const epoch = sessionEpoch;
      const trusted = isTrusted(ctx);
      const { changed, combinedReports, writableWorkers } = harnessStore.onDispatchEnd(
        event.toolCallId,
        event.result,
        event.isError,
        event.durationMs,
        ctx.cwd,
        trusted,
      );
      recordInprocWorkersToCostLedger(event.toolCallId, ctx);
      cockpitUi.syncHarnessWidget(ctx);
      if (changed) publish(true);
      if (ctx.mode === "tui" && cockpitUi.isEnabled() && combinedReports.length > 1) {
        const waveWorkers = harnessStore
          .snapshot()
          .filter((w) => w.toolCallId === event.toolCallId)
          .map((w) => ({
            role: w.role,
            title: w.title,
            status: w.status,
            durationMs:
              typeof w.endedAt === "number" && typeof w.startedAt === "number"
                ? Math.max(0, w.endedAt - w.startedAt)
                : null,
          }));
        if (waveWorkers.length > 1) {
          pi.appendEntry(WAVE_CARD_ENTRY_TYPE, {
            workers: waveWorkers,
            durationMs: typeof event.durationMs === "number" ? event.durationMs : null,
          } satisfies WaveSettlementData);
        }
      }

      const prePromise = preDispatchSnapshots.get(event.toolCallId);
      preDispatchSnapshots.delete(event.toolCallId);
      if (prePromise && touchedStore && !event.isError && writableWorkers.length > 0) {
        void prePromise
          .then(async (pre) => {
            if (epoch !== sessionEpoch) return;
            for (const ww of writableWorkers) {
              if (ww.status === "working") {
                pendingWritableByWorker.set(ww.termName, pre);
                if (ww.address) pendingWritableByWorker.set(ww.address, pre);
              }
            }
            if (writableWorkers.some((ww) => ww.status !== "working")) {
              const touchedChanged = await touchedStore.reconcileWorkspacePostSnapshot(
                pre,
                combinedReports,
              );
              if (epoch === sessionEpoch && touchedChanged) publish();
            }
          })
          .catch(() => {});
      }
    } else {
      herdrBridge?.schedulePublish();
    }
  });

  pi.on("model_select", (_event, ctx) => {
    currentCtx = ctx;
    syncUi(ctx, true);
    publish(true);
  });

  pi.on("thinking_level_select", (_event, ctx) => {
    currentCtx = ctx;
    syncUi(ctx, true);
    publish(true);
  });

  pi.on("session_before_compact", (event, ctx) => {
    currentCtx = ctx;
    const prevLast = cockpit.compaction.lastCompactedAt;
    const tokensBefore =
      typeof event.preparation?.tokensBefore === "number" &&
      Number.isFinite(event.preparation.tokensBefore)
        ? event.preparation.tokensBefore
        : null;
    cockpit.compaction = {
      active: true,
      lastCompactedAt: prevLast,
      tokensBefore,
      reason: typeof event.reason === "string" ? event.reason : null,
    };
    publish();
  });

  pi.on("session_compact", (event, ctx) => {
    currentCtx = ctx;
    const prevTokensBefore = cockpit.compaction.tokensBefore;
    const tokensBefore =
      typeof event.compactionEntry?.tokensBefore === "number" &&
      Number.isFinite(event.compactionEntry.tokensBefore)
        ? event.compactionEntry.tokensBefore
        : prevTokensBefore;
    cockpit.compaction = {
      active: false,
      lastCompactedAt: Date.now(),
      tokensBefore,
      reason: typeof event.reason === "string" ? event.reason : null,
    };
    if (skillTracker.markCompacted()) {
      syncUi(ctx, true);
    }
    if (ctx.mode === "tui" && cockpitUi.isEnabled()) {
      const afterInfo = buildContextInfo(ctx);
      pi.appendEntry(COMPACT_CARD_ENTRY_TYPE, {
        tokensBefore,
        tokensAfter: afterInfo.tokens,
        contextWindow: afterInfo.contextWindow,
        reason: cockpit.compaction.reason,
        timestamp: cockpit.compaction.lastCompactedAt,
      } satisfies CompactionMilestoneData);
    }
    publish();
  });

  pi.on("agent_settled", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = false;
    if (cockpit.compaction.active) {
      cockpit.compaction.active = false;
    }
    cockpit.activeTools.clear();
    cockpit.pendingAsk = null;
    pendingAskToolCallId = null;
    cockpit.tokPerSecLive = false;
    cockpit.turnStartedAt = null;
    setCockpitPhase("idle");
    if (isSubagent) {
      flushSubagentTouchedSpool(true);
    } else {
      flushPersistence();
    }
    syncUi(ctx, true);
    publish(true);
  });

  pi.on("session_tree", (_event, ctx) => {
    const epoch = ++sessionEpoch;
    currentCtx = ctx;
    isWorking = false;
    lastCmdAck = null;
    if (!isSubagent) {
      flushPersistence();
    }
    preDispatchSnapshots.clear();
    pendingWritableByWorker.clear();
    pendingReadArgs.clear();
    costLedger?.resetCache();
    if (isSubagent) {
      const branch = ctx.sessionManager.getBranch();
      harnessStore.reset();
      harnessStore.setSelfTurnCount(countBranchUserTurns(ctx));
      touchedStore.restoreFromBranch(branch, ctx.cwd);
      restoreCockpitFromBranch(branch);
      skillTracker.rebuildFromBranch(branch, ctx.cwd);
      herdrBridge?.publishNow();
      if (ctx.mode === "tui") {
        cockpitUi.apply(ctx);
      }
      if (hasHerdr) {
        void harnessStore
          .resolveSelfParentAddress()
          .then((parentAddr) => {
            if (epoch === sessionEpoch && parentAddr) {
              flushSubagentTouchedSpool(false);
              herdrBridge?.publishNow();
            }
          })
          .catch(() => {});
      }
      return;
    }
    const trusted = isTrusted(ctx);
    const branch = ctx.sessionManager.getBranch();
    touchedStore.restoreFromBranch(branch, ctx.cwd);
    harnessStore.restoreFromBranch(branch, ctx.cwd, trusted);
    restoreCockpitFromBranch(branch);
    skillTracker.rebuildFromBranch(branch, ctx.cwd);
    if (ctx.mode === "tui") {
      cockpitUi.apply(ctx);
      startPoller(epoch);
    } else {
      stopPoller();
    }
    publish(true);
  });

  pi.on("session_shutdown", () => {
    recordCostLedger(undefined);
    if (isSubagent) {
      flushSubagentTouchedSpool(true);
    } else {
      flushPersistence();
    }
    sessionEpoch += 1;
    isWorking = false;
    stopPoller();
    cockpitUi.dispose();
    try {
      herdrBridge?.dispose();
    } finally {
      herdrBridge = undefined;
      currentCtx = undefined;
      preDispatchSnapshots.clear();
      pendingWritableByWorker.clear();
      pendingReadArgs.clear();
      harnessStore.reset();
      touchedStore.reset();
      skillTracker.clearLoaded();
      resetCockpit();
    }
  });
}
