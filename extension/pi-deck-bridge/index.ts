import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { HARNESS_ENTRY_TYPE, HarnessStore } from "./harness-store.ts";
import {
  buildContextInfo,
  buildModelInfo,
  HerdrBridge,
  sanitizeTouchedFileForTelemetry,
  sanitizeWorkerForTelemetry,
  TELEMETRY_VERSION,
  writeSubagentTouchedSpool,
  type BridgeCommand,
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
  if (!HC_TERMINAL_ID) return;

  const harnessStore = new HarnessStore();
  const isSubagent = harnessStore.isSubagent;
  const touchedStore = new TouchedStore();
  const preDispatchSnapshots = new Map<string, Promise<WorkspacePreSnapshot>>();
  const pendingWritableByWorker = new Map<string, WorkspacePreSnapshot>();

  let sessionEpoch = 0;
  let isWorking = false;
  let currentCtx: ExtensionContext | undefined;
  let hcPollTimer: ReturnType<typeof setInterval> | undefined;
  let herdrBridge: HerdrBridge | undefined;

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

  const publish = (immediate = false): void => {
    if (immediate) herdrBridge?.publishNow();
    else herdrBridge?.schedulePublish();
  };

  const flushSubagentTouchedSpool = (isFinal: boolean): void => {
    if (!isSubagent) return;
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

    if (isSubagent) {
      const role = harnessStore.getRoleIdentity(ctx.cwd, trusted);
      const parentAddress = role?.parentAddress ?? process.env.HC_PARENT_TERMINAL_ID?.trim() ?? null;
      return {
        version: TELEMETRY_VERSION,
        terminalId: HC_TERMINAL_ID,
        pid: process.pid,
        isSubagent: true,
        role,
        parentAddress,
        cwd: ctx.cwd,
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
      updatedAt: Date.now(),
      status,
      model,
      context,
      turns: harnessStore.selfTurns,
      tierBar,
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
    if (isSubagent) return;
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
    if (herdrBridge) return;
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

    if (isSubagent) {
      harnessStore.reset();
      harnessStore.setSelfTurnCount(countBranchUserTurns(ctx));
      touchedStore.restoreFromBranch(ctx.sessionManager.getBranch(), ctx.cwd);
      ensureHerdrBridge();
      herdrBridge?.publishNow();
      void harnessStore
        .resolveSelfParentAddress()
        .then((parentAddr) => {
          if (epoch === sessionEpoch && parentAddr) {
            flushSubagentTouchedSpool(false);
            herdrBridge?.publishNow();
          }
        })
        .catch(() => {});
      return;
    }

    const trusted = isTrusted(ctx);
    const branch = ctx.sessionManager.getBranch();
    touchedStore.restoreFromBranch(branch, ctx.cwd);
    harnessStore.restoreFromBranch(branch, ctx.cwd, trusted);
    ensureHerdrBridge();
    herdrBridge?.publishNow();

    if (ctx.mode === "tui") {
      startPoller(epoch);
      void harnessStore
        .syncLiveTerminals(ctx.cwd, trusted)
        .then(({ changed, newlySettledWorkers }) => {
          if (epoch !== sessionEpoch) return;
          if (newlySettledWorkers.length > 0) consumeWritableSnapshots(newlySettledWorkers, epoch);
          if (changed) publish(true);
        })
        .catch(() => {});
    }
  });

  pi.on("agent_start", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = true;
    herdrBridge?.schedulePublish();
  });

  pi.on("turn_start", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = true;
    herdrBridge?.schedulePublish();
  });

  pi.on("turn_end", (_event, ctx) => {
    currentCtx = ctx;
    herdrBridge?.schedulePublish();
  });

  pi.on("agent_end", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = false;
    if (isSubagent) flushSubagentTouchedSpool(true);
    herdrBridge?.schedulePublish();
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
    if (event.toolName === "edit" || event.toolName === "write") {
      touchedStore.captureBeforeTool(event.toolCallId, event.toolName, event.args, ctx.cwd);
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
    }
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
    if (event.toolName === "edit" || event.toolName === "write") {
      if (touchedStore.finalizeAfterTool(event.toolCallId, event.isError)) {
        if (isSubagent) {
          flushSubagentTouchedSpool(false);
          publish(true);
        } else {
          publish();
        }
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
    }
  });

  pi.on("model_select", (_event, ctx) => {
    currentCtx = ctx;
    publish(true);
  });

  pi.on("thinking_level_select", (_event, ctx) => {
    currentCtx = ctx;
    publish(true);
  });

  pi.on("agent_settled", (_event, ctx) => {
    currentCtx = ctx;
    isWorking = false;
    if (isSubagent) {
      flushSubagentTouchedSpool(true);
    } else {
      flushPersistence();
    }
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
    if (isSubagent) {
      harnessStore.reset();
      harnessStore.setSelfTurnCount(countBranchUserTurns(ctx));
      touchedStore.restoreFromBranch(ctx.sessionManager.getBranch(), ctx.cwd);
      herdrBridge?.publishNow();
      void harnessStore
        .resolveSelfParentAddress()
        .then((parentAddr) => {
          if (epoch === sessionEpoch && parentAddr) {
            flushSubagentTouchedSpool(false);
            herdrBridge?.publishNow();
          }
        })
        .catch(() => {});
      return;
    }
    const trusted = isTrusted(ctx);
    const branch = ctx.sessionManager.getBranch();
    touchedStore.restoreFromBranch(branch, ctx.cwd);
    harnessStore.restoreFromBranch(branch, ctx.cwd, trusted);
    if (ctx.mode === "tui") {
      startPoller(epoch);
    } else {
      stopPoller();
    }
    publish(true);
  });

  pi.on("session_shutdown", () => {
    if (isSubagent) {
      flushSubagentTouchedSpool(true);
    } else {
      flushPersistence();
    }
    sessionEpoch += 1;
    isWorking = false;
    stopPoller();
    try {
      herdrBridge?.dispose();
    } finally {
      herdrBridge = undefined;
      currentCtx = undefined;
      preDispatchSnapshots.clear();
      pendingWritableByWorker.clear();
      harnessStore.reset();
      touchedStore.reset();
    }
  });
}
