import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CockpitUiController, sanitizeSingleLine } from "./cockpit-ui.ts";
import { buildCostLedgerKey, CostLedgerStore } from "./cost-ledger.ts";
import { HARNESS_ENTRY_TYPE, HarnessStore } from "./harness-store.ts";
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
  type CockpitPhase,
  type TelemetryCockpitMetrics,
  type TelemetrySnapshot,
} from "./herdr-bridge.ts";
import {
  TOUCHED_ENTRY_TYPE,
  TouchedStore,
  type WorkspacePreSnapshot,
} from "./touched-store.ts";

type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
const VALID_THINKING = new Set<string>(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
const HC_POLL_INTERVAL_MS = 1800;
const STREAM_PUBLISH_THROTTLE_MS = 450;
const MAX_SPEED_HISTORY = 10;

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
  const costLedger = hasHerdr ? new CostLedgerStore() : undefined;
  const preDispatchSnapshots = new Map<string, Promise<WorkspacePreSnapshot>>();
  const pendingWritableByWorker = new Map<string, WorkspacePreSnapshot>();

  let sessionEpoch = 0;
  let isWorking = false;
  let currentCtx: ExtensionContext | undefined;
  let hcPollTimer: ReturnType<typeof setInterval> | undefined;
  let herdrBridge: HerdrBridge | undefined;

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
    speedHistory: [] as number[],
    lastStreamPublishAt: 0,
  };

  const setCockpitPhase = (nextPhase: CockpitPhase, now = Date.now()): boolean => {
    if (cockpit.phase === nextPhase) return false;
    cockpit.phase = nextPhase;
    cockpit.phaseStartedAt = nextPhase === "idle" ? null : now;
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
    let activeTool: CockpitActiveTool | null = null;
    for (const tool of cockpit.activeTools.values()) {
      activeTool = tool;
    }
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

    const cacheHitPct = isSubagent ? null : (getSessionCacheHitPct() ?? cockpit.cacheHitPct ?? null);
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

  const publish = (immediate = false): void => {
    if (!hasHerdr) return;
    recordCostLedger();
    if (immediate) herdrBridge?.publishNow();
    else herdrBridge?.schedulePublish();
  };

  const getActiveTool = (): CockpitActiveTool | null => {
    let activeTool: CockpitActiveTool | null = null;
    for (const tool of cockpit.activeTools.values()) {
      activeTool = tool;
    }
    return activeTool;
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
    getTokPerSec: () => cockpit.tokPerSec,
    getCacheHitPct: () => cockpit.cacheHitPct ?? getSessionCacheHitPct(),
    getActiveTool,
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
      return harnessStore.snapshot().filter((w) => w.status === "working" || w.status === "blocked").length;
    },
    getEditorPaddingX: () => {
      const rawPad = (pi as { getSettings?: () => { editorPaddingX?: unknown } }).getSettings?.()?.editorPaddingX;
      return typeof rawPad === "number" && Number.isFinite(rawPad) && rawPad >= 2 ? Math.floor(rawPad) : 2;
    },
  });

  const DECK_THEME_AMETHYST = "grays-amethyst";
  const DECK_THEME_VERMILION = "grays-vermilion";
  const VALID_DECK_THEMES = new Set([DECK_THEME_AMETHYST, DECK_THEME_VERMILION]);

  const getPiSettingsPath = (): string => {
    const agentDir = process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".pi", "agent");
    return path.join(agentDir, "settings.json");
  };

  const readCurrentPiTheme = (): string | null => {
    try {
      const settingsPath = getPiSettingsPath();
      if (!fs.existsSync(settingsPath)) return null;
      const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
      return typeof parsed.theme === "string" ? parsed.theme : null;
    } catch {
      return null;
    }
  };

  const applyDeckTheme = async (
    themeName: string,
    ctx: ExtensionContext,
    syncHerdr: boolean,
  ): Promise<void> => {
    if (!VALID_DECK_THEMES.has(themeName)) {
      const safeName = sanitizeSingleLine(themeName).slice(0, 64);
      ctx.ui.notify(
        `未知主题 "${safeName}"，可选：amethyst (${DECK_THEME_AMETHYST}) / vermilion (${DECK_THEME_VERMILION})`,
        "warning",
      );
      return;
    }
    const res = ctx.ui.setTheme(themeName);
    if (!res.success) {
      ctx.ui.notify(`切换主题失败: ${res.error || themeName}`, "warning");
      return;
    }
    if (syncHerdr && Boolean(HC_TERMINAL_ID)) {
      try {
        const execRes = await pi.exec("herdr-app", ["do", "app.theme", "--name", themeName]);
        if (execRes.code === 0) {
          ctx.ui.notify(`已三端同步切换主题 → ${themeName}`, "info");
          return;
        }
      } catch {
        // Fall through to Pi-only notification
      }
    }
    ctx.ui.notify(`已切换 Pi 主题 → ${themeName}`, "info");
  };

  pi.registerCommand("cockpit-ui", {
    description: "Toggle Pi Deck tactical Cockpit TUI chrome (on|off|toggle)",
    handler: async (args, ctx) => {
      cockpitUi.handleToggleCommand(args ?? "", ctx);
    },
  });

  pi.registerCommand("cockpit-theme", {
    description: "Sync Pi + settings.json + Herdr theme (amethyst|vermilion)",
    handler: async (args, ctx) => {
      const token = (args ?? "").trim().toLowerCase();
      let nextTheme: string;
      if (!token) {
        const cur = readCurrentPiTheme();
        nextTheme = cur === DECK_THEME_VERMILION ? DECK_THEME_AMETHYST : DECK_THEME_VERMILION;
      } else if (
        token === "amethyst" ||
        token === "purple" ||
        token === "violet" ||
        token === "a" ||
        token === DECK_THEME_AMETHYST
      ) {
        nextTheme = DECK_THEME_AMETHYST;
      } else if (token === "vermilion" || token === "c" || token === DECK_THEME_VERMILION) {
        nextTheme = DECK_THEME_VERMILION;
      } else {
        ctx.ui.notify("用法：/cockpit-theme [amethyst|vermilion]", "warning");
        return;
      }
      await applyDeckTheme(nextTheme, ctx, true);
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

  const handleSelectTier = async (cmdName: string): Promise<void> => {
    const ctx = liveContext();
    if (!ctx || ctx.mode !== "tui") return;
    if (typeof ctx.isIdle === "function" && !ctx.isIdle()) {
      ctx.ui.notify("当前回合运行中，请待回合结束后切换档位", "warning");
      return;
    }

    const cfg = harnessStore.getConfig(ctx.cwd, isTrusted(ctx));
    const cmdSpec = cfg.commands.find((c) => c.cmdName === cmdName);
    if (!cmdSpec) return;
    const tier = cfg.tiers[cmdSpec.tierId];
    if (!tier) {
      ctx.ui.notify(`未找到档位 "${cmdSpec.tierId}" 配置`, "warning");
      return;
    }

    const model = ctx.modelRegistry.find(tier.provider, tier.model);
    if (!model) {
      ctx.ui.notify(`模型未注册: ${tier.provider}/${tier.model}`, "warning");
      return;
    }

    const ok = await pi.setModel(model);
    if (!ok) {
      ctx.ui.notify(`无法切换至 ${tier.provider}/${tier.model}`, "warning");
      return;
    }
    const thinking: ThinkingLevel = VALID_THINKING.has(tier.thinking)
      ? (tier.thinking as ThinkingLevel)
      : "high";
    pi.setThinkingLevel(thinking);
    publish(true);
    ctx.ui.notify(`已切换 /${cmdName} → ${tier.model} (${thinking})`, "info");
  };

  const handleBridgeCommand = async (cmd: BridgeCommand): Promise<void> => {
    const ctx = liveContext();
    if (!ctx || isSubagent) return;
    if (cmd.type === "select_tier") {
      await handleSelectTier(cmd.cmdName);
      return;
    }
    if (cmd.type === "set_theme") {
      await applyDeckTheme(cmd.theme, ctx, false);
      return;
    }
    if (cmd.type === "sync_workers") {
      try {
        const { newlySettledWorkers } = await harnessStore.syncLiveTerminals(ctx.cwd, isTrusted(ctx));
        if (newlySettledWorkers.length > 0) {
          consumeWritableSnapshots(newlySettledWorkers, sessionEpoch);
        }
      } catch {
        // Ignore sync error
      }
      herdrBridge?.publishNow();
      return;
    }
    if (ctx.mode !== "tui") return;
    if (cmd.type === "run_slash") {
      const line = cmd.args ? `/${cmd.command} ${cmd.args}` : `/${cmd.command}`;
      const preview = sanitizeSingleLine(line);
      const shortPreview = preview.length > 80 ? `${preview.slice(0, 79)}…` : preview;
      if (cmd.mode === "draft") {
        ctx.ui.setEditorText(line);
        ctx.ui.notify(`已填入草稿: ${shortPreview}`, "info");
        return;
      }
      const busy = isWorking || (typeof ctx.isIdle === "function" && !ctx.isIdle());
      pi.sendUserMessage(line, {
        expandPromptTemplates: true,
        ...(busy ? { deliverAs: "followUp" } : {}),
      });
      ctx.ui.notify(busy ? `已加入队列: ${shortPreview}` : `已执行: ${shortPreview}`, "info");
      return;
    }
    if (cmd.type === "dispatch_role") {
      const promptText = `请使用 herdr_dispatch 派发角色 "${cmd.roleId}"（传 wait: true 同步等待回报）执行以下任务：\n\n${cmd.task}`;
      if (cmd.mode === "draft") {
        ctx.ui.setEditorText(promptText);
        ctx.ui.notify(`已填入派发草稿: ${cmd.roleId}`, "info");
        return;
      }
      const busy = isWorking || (typeof ctx.isIdle === "function" && !ctx.isIdle());
      pi.sendUserMessage(promptText, busy ? { deliverAs: "followUp" } : undefined);
      ctx.ui.notify(busy ? `已队列派发请求: ${cmd.roleId}` : `已发起派发: ${cmd.roleId}`, "info");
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
          if (changed) publish();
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
      onCommand: isSubagent ? undefined : handleBridgeCommand,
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
    preDispatchSnapshots.clear();
    pendingWritableByWorker.clear();
    costLedger?.resetCache();

    if (isSubagent) {
      harnessStore.reset();
      harnessStore.setSelfTurnCount(countBranchUserTurns(ctx));
      touchedStore.restoreFromBranch(ctx.sessionManager.getBranch(), ctx.cwd);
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
            if (changed) publish(true);
          })
          .catch(() => {});
      }
    }
  });

  pi.on("agent_start", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = true;
    if (!isSubagent) {
      const now = Date.now();
      cockpit.turnStartedAt = now;
      cockpit.streamRequestAt = now;
      cockpit.firstTokenAt = null;
      cockpit.streamChars = 0;
      cockpit.tokPerSecLive = false;
      setCockpitPhase("thinking", now);
    }
    syncUi(ctx, true);
    herdrBridge?.schedulePublish();
  });

  pi.on("turn_start", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = true;
    if (!isSubagent) {
      const now = Date.now();
      cockpit.turnStartedAt = now;
      cockpit.streamRequestAt = now;
      cockpit.firstTokenAt = null;
      cockpit.streamChars = 0;
      cockpit.tokPerSecLive = false;
      if (cockpit.activeTools.size === 0) setCockpitPhase("thinking", now);
    }
    syncUi(ctx, true);
    herdrBridge?.schedulePublish();
  });

  pi.on("turn_end", (_event, ctx) => {
    currentCtx = ctx;
    if (!isSubagent) {
      cockpit.tokPerSecLive = false;
    }
    recordCostLedger(ctx);
    syncUi(ctx);
    herdrBridge?.schedulePublish();
  });

  pi.on("agent_end", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = false;
    if (isSubagent) {
      flushSubagentTouchedSpool(true);
    } else {
      cockpit.activeTools.clear();
      cockpit.tokPerSecLive = false;
      cockpit.turnStartedAt = null;
      setCockpitPhase("idle");
    }
    syncUi(ctx, true);
    herdrBridge?.schedulePublish();
  });

  pi.on("message_start", (event, ctx) => {
    currentCtx = ctx;
    if (isSubagent) return;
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
    if (isSubagent) return;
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

  pi.on("before_agent_start", (event, ctx) => {
    currentCtx = ctx;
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
    if (isSubagent) {
      herdrBridge?.schedulePublish();
      return;
    }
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
      const text = extractMessageText(event.message.content);
      const inbound = harnessStore.observeInboundText(text);
      if (inbound.matched) {
        consumeWritableSnapshots(inbound.matchedWorkers, sessionEpoch);
        publish();
        return;
      }
    }
    herdrBridge?.schedulePublish();
  });

  pi.on("tool_execution_start", (event, ctx) => {
    currentCtx = ctx;
    if (!isSubagent) {
      const now = Date.now();
      cockpit.toolCalls += 1;
      cockpit.activeTools.set(event.toolCallId, {
        name: event.toolName,
        target: extractToolTarget(event.toolName, event.args),
        startedAt: now,
      });
      setCockpitPhase(event.toolName === "herdr_dispatch" ? "waiting_sub" : "tool", now);
      syncUi(ctx, true);
    }
    if (event.toolName === "edit" || event.toolName === "write") {
      touchedStore.captureBeforeTool(event.toolCallId, event.toolName, event.args, ctx.cwd);
      if (!isSubagent) herdrBridge?.schedulePublish();
      return;
    }
    if (isSubagent) return;
    if (event.toolName === "herdr_dispatch") {
      const trusted = isTrusted(ctx);
      harnessStore.onDispatchStart(event.toolCallId, event.args, ctx.cwd, trusted);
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
        publish();
      }
    }
  });

  pi.on("tool_execution_end", (event, ctx) => {
    currentCtx = ctx;
    if (!isSubagent) {
      cockpit.activeTools.delete(event.toolCallId);
      if (event.isError) cockpit.toolErrors += 1;
      if (cockpit.activeTools.size > 0) {
        let lastToolName = "";
        for (const t of cockpit.activeTools.values()) lastToolName = t.name;
        setCockpitPhase(lastToolName === "herdr_dispatch" ? "waiting_sub" : "tool");
      } else if (isWorking) {
        const now = Date.now();
        cockpit.streamRequestAt = now;
        cockpit.firstTokenAt = null;
        cockpit.streamChars = 0;
        setCockpitPhase("thinking", now);
      }
      syncUi(ctx, true);
    }
    if (event.toolName === "edit" || event.toolName === "write") {
      if (touchedStore.finalizeAfterTool(event.toolCallId, event.isError)) {
        if (isSubagent) {
          flushSubagentTouchedSpool(false);
          publish(true);
        } else {
          publish();
        }
      } else if (!isSubagent) {
        herdrBridge?.schedulePublish();
      }
      return;
    }
    if (isSubagent) return;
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
      if (changed) publish(true);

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

  pi.on("agent_settled", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = false;
    if (isSubagent) {
      flushSubagentTouchedSpool(true);
    } else {
      cockpit.activeTools.clear();
      cockpit.tokPerSecLive = false;
      cockpit.turnStartedAt = null;
      setCockpitPhase("idle");
      flushPersistence();
    }
    syncUi(ctx, true);
    publish(true);
  });

  pi.on("session_tree", (_event, ctx) => {
    const epoch = ++sessionEpoch;
    currentCtx = ctx;
    isWorking = false;
    if (!isSubagent) {
      flushPersistence();
    }
    preDispatchSnapshots.clear();
    pendingWritableByWorker.clear();
    costLedger?.resetCache();
    if (isSubagent) {
      harnessStore.reset();
      harnessStore.setSelfTurnCount(countBranchUserTurns(ctx));
      touchedStore.restoreFromBranch(ctx.sessionManager.getBranch(), ctx.cwd);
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
      harnessStore.reset();
      touchedStore.reset();
      resetCockpit();
    }
  });
}
