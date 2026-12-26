import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list, TextView } from "gpui-base";
import {
  spaces,
  panes,
  focused,
  agents,
  terminals,
  home,
  readTextFile,
  writeTextFile,
  watchFolder,
  hc,
  exec,
  run,
  notify,
  theme,
  settings,
  window,
  props,
  shared,
  setShared,
  setAgentOrder,
  layout,
  openOverlay,
  closeOverlay,
  nextCommand,
  checking,
} from "herdr";
import {
  safeTerminalFileId,
  resolveTargetOrchestrator,
  mergeWorkersWithLive,
  collectWorkerFiles,
  computeTelemetryFreshness,
  computeDiffRatio,
  buildWorkerTimeline,
  formatClockTime,
  formatPathTail,
  sampleArcPoints,
  partitionWorkers,
  mergeTouchedWithSubagents,
  parseUnifiedDiff,
  formatCompactNum,
  formatCompactTokens,
  formatDuration,
  formatCost,
  computeSessionCostRollup,
  roleVisual,
  formatAgeShort,
  buildGlobalAgentGroups,
  applyDetailToWorker,
  applyDetailToFiles,
} from "./deck_model.js";

const FOLDS_STORAGE_KEY = "pi-deck.folds";
const AGENTS_CHANGED_STORAGE_KEY = "pi-deck.agents.changed";
const TICK_INTERVAL_MS = 1000;
const AGENTS_AGE_TICK_MS = 30000;
const CONFIRM_KILL_MS = 3500;
const MAX_READ_SUBAGENTS = 24;
const TELEMETRY_RETRY_DELAYS_MS = [250, 600, 1500, 3000];

const rowHeight = (size) => Math.ceil(size * 1.8);
const charWidth = (size) => size * 0.64;

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function telemetryDir() {
  return `${home().replace(/\\/g, "/")}/.pi/agent/herdr-telemetry`;
}

function loadFolds() {
  try {
    const raw = localStorage.getItem(FOLDS_STORAGE_KEY);
    if (!raw) return { agents: false, harness: true, harnessSettled: false, touched: true };
    const parsed = JSON.parse(raw);
    return {
      // `agents` stores collapsed state (false = expanded by default)
      agents: parsed?.agents === true,
      harness: parsed?.harness !== false,
      harnessSettled: parsed?.harnessSettled === true,
      touched: parsed?.touched !== false,
    };
  } catch {
    return { agents: false, harness: true, harnessSettled: false, touched: true };
  }
}

function loadAgentChanged() {
  try {
    const raw = localStorage.getItem(AGENTS_CHANGED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {
    // Ignore storage errors
  }
  return {};
}

function saveAgentChanged(changed) {
  try {
    localStorage.setItem(AGENTS_CHANGED_STORAGE_KEY, JSON.stringify(changed));
  } catch {
    // Ignore storage errors
  }
}

function appIcon(program, size, t, dim = false) {
  if (!program?.icon) return null;
  return program.tint
    ? svg(program.icon).size(size).flex_none().text_color(dim ? t.muted : t.foreground)
    : image(program.icon).size(size).flex_none();
}

function agentStatusMark(status, t, compact = false) {
  if (status === "blocked") {
    return h_flex()
      .h(16)
      .px(compact ? 4 : 5)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(4)
      .bg(withAlpha(t.blocked, "28"))
      .text_color(t.blocked)
      .text_size(9.5)
      .font_semibold()
      .when(compact, (el) => el.tooltip("Needs you"))
      .child(compact ? "!" : "Needs you");
  }
  const slot = h_flex().w(14).flex_none().items_center().justify_center();
  if (status === "working") {
    return slot.child(
      svg("mods/pi-deck/icons/spinner.svg").size(12).text_color(t.working).spin(900),
    );
  }
  const dot = div().size(7).rounded_full();
  if (status === "done") return slot.child(dot.bg(t.done ?? t.ansi2));
  return slot.child(dot.border(1.5).border_color(t.idle ?? t.dim));
}

function saveFolds(folds) {
  try {
    localStorage.setItem(FOLDS_STORAGE_KEY, JSON.stringify(folds));
  } catch {
    // Ignore storage errors
  }
}

function parseJsonSafe(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

function splitRelPath(relPath) {
  const s = String(relPath ?? "").replace(/\\/g, "/");
  const idx = s.lastIndexOf("/");
  if (idx < 0) return { dir: "", name: s };
  return { dir: s.slice(0, idx + 1), name: s.slice(idx + 1) };
}

function externalOpenSpec(absPath) {
  const plat = window()?.platform;
  if (plat === "windows") return { cmd: "rundll32.exe", args: ["url.dll,FileProtocolHandler", absPath] };
  if (plat === "macos") return { cmd: "open", args: [absPath] };
  return { cmd: "xdg-open", args: [absPath] };
}

async function openFileExternal(absPath) {
  if (!absPath) return;
  const { cmd, args } = externalOpenSpec(absPath);
  try {
    const res = await exec(cmd, args, { timeout: 10000 });
    if (res.code !== 0) {
      notify({
        title: "Open failed",
        body: (res.stderr || res.stdout || cmd).trim(),
        level: "error",
      });
    }
  } catch (e) {
    notify({ title: "Open failed", body: String(e?.message ?? e), level: "error" });
  }
}

function buildCombinedPatch(files, mode) {
  if (!Array.isArray(files) || files.length === 0) return "";
  return files
    .map((f) => {
      const body = mode === "latest" ? (f.latestPatch || f.netPatch || "") : (f.netPatch || "");
      return `=== ${f.relPath} (${f.mark} +${f.added} -${f.removed}) ===\n${body}`;
    })
    .join("\n\n");
}

function statusBadgeColor(status, t) {
  if (status === "working") return t.working;
  if (status === "blocked") return t.blocked;
  if (status === "completed" || status === "done") return t.ansi2;
  if (status === "error") return t.ansi1;
  if (status === "timeout" || status === "aborted") return t.ansi3;
  return t.dim;
}

function withAlpha(color, alphaHex) {
  if (typeof color !== "string") return color;
  const s = color.trim();
  if (s.startsWith("#") && (s.length === 7 || s.length === 9)) {
    return `${s.slice(0, 7)}${alphaHex}`;
  }
  return s;
}

function contextBarColor(percent, t) {
  if (typeof percent !== "number" || !Number.isFinite(percent)) return t.dim;
  if (percent >= 85) return t.ansi1;
  if (percent >= 70) return t.ansi3;
  return t.accent;
}

function monoFont() {
  return String(settings().font_family ?? "JetBrains Mono");
}

function renderGradientOverlay(angle, fromColor, toColor) {
  if (!globalThis.window?.paint_path) return div().absolute().inset_0();
  const rect = PathBuilder.fill()
    .move_to("0%", "0%")
    .line_to("100%", "0%")
    .line_to("100%", "100%")
    .line_to("0%", "100%")
    .close()
    .build();
  return globalThis.window
    .paint_path(rect, Background.linear_gradient(angle, fromColor, toColor))
    .absolute()
    .inset_0();
}

function buildStrokePath(points, strokeW, closed = false) {
  if (!Array.isArray(points) || points.length < 2) return null;
  let pb = PathBuilder.stroke(strokeW).move_to(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    pb = pb.line_to(points[i][0], points[i][1]);
  }
  if (closed) pb = pb.close();
  return pb.build();
}

function renderContextRing(pct, size, strokeW, color, trackColor, labelText, labelSize, t) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const radius = (size - strokeW) / 2;
  const trackPts = sampleArcPoints({
    cx: size / 2,
    cy: size / 2,
    radius,
    startDeg: -90,
    sweepDeg: 360,
    steps: 32,
  });
  const trackPath = canPaint ? buildStrokePath(trackPts, strokeW, true) : null;
  const hasValue = typeof pct === "number" && Number.isFinite(pct) && pct > 0;
  const sweepDeg = hasValue ? Math.max(8, Math.min(360, (pct / 100) * 360)) : 0;
  const valuePts =
    canPaint && hasValue
      ? sampleArcPoints({
          cx: size / 2,
          cy: size / 2,
          radius,
          startDeg: -90,
          sweepDeg,
          steps: 32,
        })
      : [];
  const valuePath = valuePts.length >= 2 ? buildStrokePath(valuePts, strokeW, sweepDeg >= 359.5) : null;

  return div()
    .relative()
    .size(size)
    .flex_none()
    .when(Boolean(trackPath), (el) =>
      el.child(globalThis.window.paint_path(trackPath, trackColor).absolute().inset_0()),
    )
    .when(Boolean(valuePath), (el) =>
      el.child(globalThis.window.paint_path(valuePath, color).absolute().inset_0()),
    )
    .when(!canPaint, (el) =>
      el.child(
        div()
          .absolute()
          .inset_0()
          .rounded_full()
          .border(strokeW)
          .border_color(hasValue ? color : trackColor),
      ),
    )
    .child(
      h_flex()
        .absolute()
        .inset_0()
        .items_center()
        .justify_center()
        .font_family(monoFont())
        .text_size(labelSize)
        .font_semibold()
        .text_color(pct !== null && pct !== undefined ? color : t.dim)
        .child(labelText),
    );
}

function renderDiffStatBar(added, removed, t, segments = 5) {
  const ratio = computeDiffRatio(added, removed, segments);
  const blocks = [];
  for (let i = 0; i < ratio.addedSegs; i++) blocks.push(t.ansi2);
  for (let i = 0; i < ratio.removedSegs; i++) blocks.push(t.ansi1);
  for (let i = 0; i < ratio.neutralSegs; i++) blocks.push(t.raised);
  return h_flex()
    .gap(1.5)
    .flex_none()
    .items_center()
    .children(blocks.map((col) => div().w(4).h(6).rounded(1.5).bg(col)));
}

function renderTurnPips(turn, maxTurnsHint, color, t) {
  const safeTurn =
    typeof turn === "number" && Number.isFinite(turn) && turn > 0 ? Math.floor(turn) : 0;
  const safeMax =
    typeof maxTurnsHint === "number" && Number.isFinite(maxTurnsHint) && maxTurnsHint > 0
      ? Math.floor(maxTurnsHint)
      : 0;
  if (safeMax > 0 && safeMax <= 8) {
    const over = safeTurn > safeMax;
    const fillCol = over ? t.ansi3 : color;
    const pills = [];
    for (let i = 0; i < safeMax; i++) {
      pills.push(
        div()
          .w(7)
          .h(4)
          .rounded(2)
          .bg(i < safeTurn ? fillCol : t.raised),
      );
    }
    return h_flex().gap(2).flex_none().items_center().children(pills);
  }
  if (safeMax > 8) {
    const over = safeTurn > safeMax;
    const fillPct = Math.min(100, (safeTurn / safeMax) * 100);
    return div()
      .w(44)
      .h(4)
      .flex_none()
      .rounded(2)
      .bg(t.raised)
      .overflow_hidden()
      .when(fillPct > 0, (el) =>
        el.child(div().h_full().w(`${Math.max(4, fillPct)}%`).rounded(2).bg(over ? t.ansi3 : color)),
      );
  }
  if (safeTurn > 0) {
    const count = Math.min(safeTurn, 6);
    const dots = [];
    for (let i = 0; i < count; i++) {
      dots.push(div().size(4).rounded_full().bg(color));
    }
    return h_flex().gap(2).flex_none().items_center().children(dots);
  }
  return null;
}

function overlaySubTelemetryOntoWorker(worker, subTel) {
  if (!worker || !subTel) return worker;
  const subTurns = typeof subTel?.turns === "number" ? subTel.turns : null;
  const subCost =
    typeof subTel?.context?.cost === "number" && Number.isFinite(subTel.context.cost)
      ? subTel.context.cost
      : worker.subCost ?? null;
  const subUpdatedAt =
    typeof subTel?.updatedAt === "number" && Number.isFinite(subTel.updatedAt)
      ? subTel.updatedAt
      : worker.subUpdatedAt ?? null;
  return {
    ...worker,
    turn: subTurns !== null && subTurns > (worker.turn ?? 0) ? subTurns : (worker.turn ?? 0),
    subTurns: subTurns ?? worker.subTurns ?? null,
    subModel: subTel?.model?.id || worker.subModel || null,
    subThinking: subTel?.model?.thinking || worker.subThinking || null,
    subProvider: subTel?.model?.provider || worker.subProvider || null,
    subCost,
    subContextPercent:
      typeof subTel?.context?.percent === "number"
        ? subTel.context.percent
        : worker.subContextPercent ?? null,
    subContextTokens:
      typeof subTel?.context?.tokens === "number"
        ? subTel.context.tokens
        : worker.subContextTokens ?? null,
    subContextWindow:
      typeof subTel?.context?.contextWindow === "number"
        ? subTel.context.contextWindow
        : worker.subContextWindow ?? null,
    subUpdatedAt,
    subStatus: subTel?.status ?? worker.subStatus ?? null,
  };
}

export default class PiDeck extends View {
  init(_props, cx) {
    this.closed = false;
    this.modal = props()?.modal ?? null;

    if (this.modal === "worker") {
      this.worker = props()?.worker ?? null;
      this.modalWorkers = Array.isArray(props()?.workers)
        ? props().workers
        : this.worker
          ? [this.worker]
          : [];
      this.orchestratorId = props()?.orchestratorId ?? null;
      this.modalMainTouched = props()?.mainTouched ?? null;
      this.modalSubTelemetry = props()?.subTelemetry ?? null;
      this.workerFilesData = collectWorkerFiles({
        worker: this.worker,
        subTelemetry: this.modalSubTelemetry,
        mainTouched: this.modalMainTouched,
      });
      this.workerTab =
        this.worker?.reportText || this.worker?.hasReport
          ? "report"
          : this.workerFilesData.files.length > 0
            ? "files"
            : "task";
      this.modalDetailCache = {};
      this.modalSelectedFileKey = null;
      this.modalFileDiffMode = "net";
      this.modalFileDiffParsed = { rows: [], longest: 0, gutterChars: 4 };
      this.syncModalSelectedFile();
      this.modalRefreshSeq = 0;
      this.modalRefreshPending = false;
      this.modalRefreshQueued = false;
      this.modalWatchHandle = null;
      this.modalWatchRetryTask = null;
      this.modalTickTask = null;
      this.modalWatching = false;
      this.copiedReport = false;
      this.copiedReportTask = null;
      this.modalConfirmKill = false;
      this.modalConfirmKillTask = null;
      this.modalFocus = cx.focus_handle();
      this.modalFocus.focus();

      if (!checking()) {
        this.modalTickTask = cx.timer.every(TICK_INTERVAL_MS, (cx) => {
          if (this.closed) {
            this.modalTickTask?.cancel();
            this.modalTickTask = null;
            return;
          }
          if (this.worker?.status === "working" || this.worker?.status === "blocked") {
            cx.notify();
          }
        });
        this.startModalWatch(cx);
        this.refreshWorkerModal(cx);
      }
      return;
    }

    if (this.modal === "diff") {
      this.diffTitle = props()?.title ?? "Diff";
      this.diffAbsPath = props()?.absPath ?? null;
      this.diffNetPatch = props()?.netPatch ?? "";
      this.diffLatestPatch = props()?.latestPatch ?? this.diffNetPatch;
      this.diffMode = props()?.diffMode === "latest" ? "latest" : "net";
      this.diffLoading = false;
      this.modalDiffParsed = parseUnifiedDiff(
        this.diffMode === "latest" ? this.diffLatestPatch : this.diffNetPatch,
      );
      this.modalFocus = cx.focus_handle();
      this.modalFocus.focus();

      const detailTargets = Array.isArray(props()?.detailTargets) ? props().detailTargets : [];
      const combinedFiles = Array.isArray(props()?.combinedFiles) ? props().combinedFiles : null;
      const fileMeta = props()?.fileMeta ?? null;
      const needsHydrate =
        !checking() &&
        detailTargets.length > 0 &&
        !this.diffNetPatch.trim() &&
        !this.diffLatestPatch.trim() &&
        (Boolean(fileMeta) || Boolean(combinedFiles && combinedFiles.length > 0));
      if (needsHydrate) {
        this.diffLoading = true;
        cx.spawn(async (cx) => {
          try {
            const dir = telemetryDir();
            const details = (
              await Promise.all(
                detailTargets.map((id) =>
                  readTextFile(`${dir}/${safeTerminalFileId(id)}.detail.json`)
                    .then(parseJsonSafe)
                    .catch(() => null),
                ),
              )
            ).filter((d) => d && d.version === 1);
            if (this.closed) return;
            if (combinedFiles && combinedFiles.length > 0) {
              const hydrated = applyDetailToFiles(combinedFiles, details);
              this.diffNetPatch = buildCombinedPatch(hydrated, "net");
              this.diffLatestPatch = buildCombinedPatch(hydrated, "latest");
            } else if (fileMeta) {
              const [hydrated] = applyDetailToFiles([fileMeta], details);
              if (hydrated) {
                this.diffNetPatch = hydrated.netPatch || "";
                this.diffLatestPatch = hydrated.latestPatch || hydrated.netPatch || "";
              }
            }
            this.modalDiffParsed = parseUnifiedDiff(
              this.diffMode === "latest" ? this.diffLatestPatch : this.diffNetPatch,
            );
          } finally {
            this.diffLoading = false;
            if (!this.closed) cx.notify();
          }
        });
      }
      return;
    }

    // Main panel / floating window state
    this.folds = loadFolds();
    this.agentChanged = loadAgentChanged();
    this.pendingPins = new Map();
    this.writingPins = new Set();
    this.hoveredAgent = null;
    this.ageTickTask = null;
    this.pinnedId = null;
    this.orchestrators = [];
    this.targetId = null;
    this.isPinned = false;
    this.telemetryMap = {};
    this.subTelemetryMap = {};
    this.detailCache = {};
    this.loadedSig = "";
    this.loadPending = false;
    this.reloadQueued = false;
    this.reloadForce = false;
    this.loading = false;
    this.watching = false;
    this.watchHandle = null;
    this.watchRetryTask = null;
    this.retryTask = null;
    this.retryAttempt = 0;
    this.lastVisible = window()?.visible !== false;
    this.tickTask = null;
    this.confirmKillAddr = null;
    this.confirmKillUntil = 0;
    this.confirmKillTask = null;
    this.switcherOpen = false;
    this.tierBusyCmd = null;

    // Inline diff state
    this.selectedDiffKey = null;
    this.selectedDiffTitle = "";
    this.selectedDiffAbsPath = null;
    this.selectedDiffNet = "";
    this.selectedDiffLatest = "";
    this.diffMode = "net";
    this.diffParsed = { rows: [], longest: 0, gutterChars: 4 };

    if (checking()) return;

    this.ageTickTask = cx.timer.every(AGENTS_AGE_TICK_MS, (cx) => {
      if (this.closed) {
        this.ageTickTask?.cancel();
        this.ageTickTask = null;
        return;
      }
      if (checking()) return;
      const resumed = this.handleVisibilityTransition(cx);
      if (resumed) return;
      if (window()?.visible !== false) {
        if (this.targetId && !this.telemetryMap[this.targetId] && !this.loadPending) {
          this.refreshAll(cx, false);
        } else if (agents().length > 0) {
          cx.notify();
        }
      }
    });

    cx.spawn(async (cx) => {
      while (!this.closed) {
        const cmd = await nextCommand();
        if (this.closed) break;
        if (cmd === "refresh") {
          this.refreshAll(cx, true);
        }
        cx.notify();
      }
    });

    this.startWatch(cx);
    this.refreshAll(cx, true);
  }

  async close() {
    this.closed = true;
    this.watchHandle?.cancel();
    this.watchHandle = null;
    this.watchRetryTask?.cancel();
    this.watchRetryTask = null;
    this.retryTask?.cancel();
    this.retryTask = null;
    this.tickTask?.cancel();
    this.tickTask = null;
    this.ageTickTask?.cancel();
    this.ageTickTask = null;
    this.confirmKillTask?.cancel();
    this.confirmKillTask = null;
    this.modalWatchHandle?.cancel();
    this.modalWatchHandle = null;
    this.modalWatchRetryTask?.cancel();
    this.modalWatchRetryTask = null;
    this.modalTickTask?.cancel();
    this.modalTickTask = null;
    this.copiedReportTask?.cancel();
    this.copiedReportTask = null;
    this.modalConfirmKillTask?.cancel();
    this.modalConfirmKillTask = null;
  }

  applyPendingPins(list) {
    return list.map((agent) => {
      const request = this.pendingPins.get(agent.address);
      if (!request?.visible) return agent;
      if (request.accepted && agent.pinned === request.pinned) {
        this.pendingPins.delete(agent.address);
        return agent;
      }
      return { ...agent, pinned: request.pinned };
    });
  }

  trackAgentChanges(list, now) {
    let dirty = false;
    for (const a of list) {
      const status = a.status === "done" ? "idle" : a.status;
      const previous = this.agentChanged[a.address];
      if ((previous?.s ?? previous?.status) === status) continue;
      this.agentChanged[a.address] = { s: status, at: now };
      dirty = true;
    }
    if (!dirty) return;
    const addresses = new Set(list.map((a) => a.address));
    for (const [address, entry] of Object.entries(this.agentChanged)) {
      if (!addresses.has(address) && now - (entry?.at ?? 0) > 30 * 86400000) {
        delete this.agentChanged[address];
      }
    }
    if (!checking()) saveAgentChanged(this.agentChanged);
  }

  toggleAgentPin(agent, cx) {
    if (!agent?.address) return;
    const request = this.pendingPins.get(agent.address);
    const currentlyPinned = request?.visible ? request.pinned : Boolean(agent.pinned);
    this.writeAgentPin(agent.address, !currentlyPinned, cx);
  }

  writeAgentPin(address, pinned, cx) {
    const request = { pinned, accepted: false, visible: true };
    this.pendingPins.set(address, request);
    this.hoveredAgent = null;
    cx.notify();

    cx.timer.after(4000, (cx) => {
      if (this.closed || this.pendingPins.get(address) !== request) return;
      request.visible = false;
      if (request.accepted) this.pendingPins.delete(address);
      cx.notify();
    });

    if (this.writingPins.has(address)) return;
    this.writingPins.add(address);
    cx.spawn(async (cx) => {
      try {
        for (let next = this.pendingPins.get(address); next && !this.closed; next = this.pendingPins.get(address)) {
          let accepted = false;
          try {
            const result = await hc(["label", address, `herdr.pinned=${next.pinned ? "1" : ""}`]);
            accepted = result.code === 0;
          } catch {
            accepted = false;
          }
          if (this.closed || this.pendingPins.get(address) !== next) continue;
          if (accepted && next.visible) next.accepted = true;
          else this.pendingPins.delete(address);
          cx.notify();
          break;
        }
      } finally {
        this.writingPins.delete(address);
      }
    });
  }

  toggleSortMode(cx) {
    const current = shared("agents.sort") === "grouped" ? "grouped" : "priority";
    setShared("agents.sort", current === "grouped" ? "priority" : "grouped");
    cx.notify();
  }

  resolveFocusedNonPi(ctxData, allAgents, agentData) {
    if (this.pinnedId) return null;
    const panesList = ctxData.panes ?? [];
    const termsList = ctxData.terminals ?? [];
    const focusedPane = ctxData.focused?.pane
      ? panesList.find((p) => p.pane === ctxData.focused.pane) ?? null
      : null;
    const focusAddr = ctxData.focused?.terminal || focusedPane?.terminal || null;
    if (!focusAddr) return null;

    const termByAddr = new Map();
    for (const term of termsList) {
      if (term?.address) termByAddr.set(term.address, term);
    }
    const agentByAddr = new Map();
    for (const a of allAgents) {
      if (a?.address) agentByAddr.set(a.address, a);
    }
    const itemByAddr = new Map();
    for (const item of agentData.ordered) {
      itemByAddr.set(item.agent.address, item);
    }

    const visited = new Set();
    let cur = focusAddr;
    let matchedNonPi = null;
    for (let depth = 0; depth < 8 && cur && !visited.has(cur); depth++) {
      visited.add(cur);
      const term = termByAddr.get(cur);
      const agent = agentByAddr.get(cur);
      const tel = this.telemetryMap[cur];
      const isPi =
        tel?.isSubagent === false ||
        term?.app === "pi" ||
        term?.program?.key === "pi" ||
        agent?.app === "pi" ||
        agent?.program?.key === "pi";
      if (isPi) return null;
      if (agent) matchedNonPi = agent;
      const parentAddr = typeof term?.parent === "string" && term.parent.trim() ? term.parent.trim() : null;
      if (!parentAddr) break;
      cur = parentAddr;
    }

    if (!matchedNonPi) return null;
    const item = itemByAddr.get(matchedNonPi.address);
    if (item) return item;

    // Fallback when non-Pi agent is somehow nested under a non-agent parent
    const children = [];
    const childVisited = new Set([matchedNonPi.address]);
    const walk = (parentAddr) => {
      for (const term of termsList) {
        if (!term || term.state !== "live" || term.parent !== parentAddr) continue;
        if (childVisited.has(term.address)) continue;
        childVisited.add(term.address);
        children.push(term);
        walk(term.address);
      }
    };
    walk(matchedNonPi.address);
    return {
      agent: matchedNonPi,
      children,
      liveChildCount: children.length,
      activeChildCount: children.filter((c) => c.status === "working" || c.status === "blocked" || c.status === "error").length,
      blockedChildCount: children.filter((c) => c.status === "blocked" || c.status === "error").length,
      topChildStatus: null,
      effectiveStatus: matchedNonPi.status || "idle",
      spaceName: matchedNonPi.space_name || "",
      label: matchedNonPi.tab_name || matchedNonPi.title || matchedNonPi.address,
      detail: matchedNonPi.tab_name || matchedNonPi.title || null,
      machine: matchedNonPi.address.includes("/") ? matchedNonPi.address.split("/")[0] : null,
      isPi: false,
    };
  }

  stopTickTimer() {
    if (this.tickTask) {
      this.tickTask.cancel();
      this.tickTask = null;
    }
  }

  ensureTickTimer(hasActive, cx) {
    if (this.closed || checking() || this.modal) return;
    const visible = window()?.visible !== false;
    if (!hasActive || !visible) {
      this.stopTickTimer();
      return;
    }
    if (this.tickTask) return;
    this.tickTask = cx.timer.every(TICK_INTERVAL_MS, (cx) => {
      if (this.closed) {
        this.stopTickTimer();
        return;
      }
      if (window()?.visible === false) {
        this.stopTickTimer();
        return;
      }
      const workers = this.currentWorkers();
      if (!workers.some((w) => w.status === "working" || w.status === "blocked")) {
        this.stopTickTimer();
        cx.notify();
        return;
      }
      cx.notify();
    });
  }

  startWatch(cx, isRetry = false) {
    if (this.closed || this.watching || checking()) return;
    this.watching = true;
    const dir = telemetryDir();
    cx.spawn(async (cx) => {
      let needsRecoveryRefresh = isRetry;
      try {
        while (!this.closed) {
          this.watchHandle = watchFolder(dir);
          if (needsRecoveryRefresh) {
            needsRecoveryRefresh = false;
            this.refreshAll(cx, true);
          }
          const changed = await this.watchHandle;
          this.watchHandle = null;
          if (this.closed) break;
          if (Array.isArray(changed) && changed.length > 0) {
            this.refreshAll(cx, false);
          }
        }
      } catch {
        this.watchHandle = null;
        if (!this.closed) {
          this.watching = false;
          this.watchRetryTask = cx.timer.after(3000, (cx) => {
            this.watchRetryTask = null;
            this.startWatch(cx, true);
          });
        }
      } finally {
        if (this.closed) this.watching = false;
      }
    });
  }

  restartWatch(cx) {
    if (this.closed || checking() || this.modal) return;
    this.watchHandle?.cancel();
    this.watchHandle = null;
    this.watchRetryTask?.cancel();
    this.watchRetryTask = null;
    this.watching = false;
    this.startWatch(cx, false);
  }

  handleVisibilityTransition(cx) {
    if (this.closed || checking() || this.modal) return false;
    const nowVisible = window()?.visible !== false;
    if (nowVisible === this.lastVisible) return false;
    this.lastVisible = nowVisible;
    if (!nowVisible) {
      this.stopTickTimer();
      return false;
    }
    // Window just became visible again (e.g. after screen lock or minimize)
    this.retryAttempt = 0;
    this.retryTask?.cancel();
    this.retryTask = null;
    this.restartWatch(cx);
    this.refreshAll(cx, true);
    return true;
  }

  scheduleTelemetryRetry(cx) {
    if (this.closed || checking() || this.modal) return;
    if (window()?.visible === false) return;
    if (this.retryTask) return;
    if (this.retryAttempt >= TELEMETRY_RETRY_DELAYS_MS.length) return;
    const delayMs = TELEMETRY_RETRY_DELAYS_MS[this.retryAttempt++];
    this.retryTask = cx.timer.after(delayMs, (cx) => {
      this.retryTask = null;
      if (this.closed || window()?.visible === false) return;
      this.refreshAll(cx, false);
    });
  }

  async loadDetailForTerminal(terminalId, expectedRev = null, cacheObj = null) {
    if (!terminalId) return null;
    const cache = cacheObj ?? this.detailCache;
    const cached = cache[terminalId];
    if (
      cached &&
      (expectedRev === null ||
        expectedRev === undefined ||
        cached.rev === expectedRev)
    ) {
      return cached.data;
    }
    const dir = telemetryDir();
    const raw = await readTextFile(`${dir}/${safeTerminalFileId(terminalId)}.detail.json`).catch(
      () => null,
    );
    const parsed = parseJsonSafe(raw);
    if (parsed && parsed.version === 1) {
      cache[terminalId] = { rev: expectedRev ?? parsed.updatedAt ?? 0, data: parsed };
      return parsed;
    }
    return cached?.data ?? null;
  }

  collectDiffDetailTargets(files) {
    const ids = new Set();
    if (this.targetId) ids.add(this.targetId);
    for (const f of Array.isArray(files) ? files : []) {
      if (typeof f?.workerAddress === "string" && f.workerAddress) {
        ids.add(f.workerAddress);
      }
    }
    return [...ids];
  }

  collectContext() {
    return {
      spaces: spaces(),
      panes: panes(),
      focused: focused(),
      terminals: terminals(),
    };
  }

  computeSignature(ctxData) {
    const terms = ctxData.terminals ?? [];
    const panesList = ctxData.panes ?? [];
    const paneByTerm = new Map();
    for (const p of panesList) {
      if (p?.terminal) paneByTerm.set(p.terminal, p);
    }
    const liveIds = terms
      .filter((t) => t && t.address && (t.state === undefined || t.state === "live"))
      .map((t) => {
        const pane = paneByTerm.get(t.address);
        const appKey = t.app || t.program?.key || "";
        const paneApp = pane?.app || pane?.program?.key || "";
        return `${t.address}:${t.parent ?? ""}:${appKey}:${paneApp}`;
      })
      .sort()
      .join(",");
    return `${this.pinnedId ?? ""}|${ctxData.focused?.terminal ?? ""}|${ctxData.focused?.pane ?? ""}|${liveIds}`;
  }

  refreshAll(cx, force = false) {
    if (this.closed || this.modal || checking()) return;
    if (this.loadPending) {
      this.reloadQueued = true;
      this.reloadForce = this.reloadForce || force;
      return;
    }
    this.loadPending = true;
    if (force) this.loading = true;

    const dir = telemetryDir();
    cx.spawn(async (cx) => {
      try {
        const ctxData = this.collectContext();
        const terms = ctxData.terminals ?? [];
        const panesList = ctxData.panes ?? [];
        const liveTerms = terms.filter((t) => t && t.address && (t.state === undefined || t.state === "live"));
        const liveAddrSet = new Set(liveTerms.map((t) => t.address));

        // Identify candidate Pi terminals (plus pinned, cached live, agents, and focused ancestor chain)
        const candidateSet = new Set();
        if (this.pinnedId) candidateSet.add(this.pinnedId);
        for (const cachedId of Object.keys(this.telemetryMap)) {
          if (liveAddrSet.has(cachedId)) candidateSet.add(cachedId);
        }
        const termByAddr = new Map();
        for (const t of terms) {
          if (t?.address) termByAddr.set(t.address, t);
        }
        const paneByTerm = new Map();
        const paneById = new Map();
        for (const p of panesList) {
          if (p?.terminal) paneByTerm.set(p.terminal, p);
          if (p?.pane) paneById.set(p.pane, p);
        }
        for (const a of agents() ?? []) {
          if (a?.address && liveAddrSet.has(a.address)) {
            candidateSet.add(a.address);
          }
        }
        for (const t of liveTerms) {
          const pane = paneByTerm.get(t.address);
          if (
            t.app === "pi" ||
            t.program?.key === "pi" ||
            pane?.app === "pi" ||
            pane?.program?.key === "pi"
          ) {
            candidateSet.add(t.address);
          }
        }
        const focusedSeeds = [];
        if (ctxData.focused?.terminal) focusedSeeds.push(ctxData.focused.terminal);
        const focusedPane = ctxData.focused?.pane ? paneById.get(ctxData.focused.pane) : null;
        if (focusedPane?.terminal) focusedSeeds.push(focusedPane.terminal);
        for (const seed of focusedSeeds) {
          let cur = seed;
          const visited = new Set();
          for (let depth = 0; cur && depth <= 8 && !visited.has(cur); depth++) {
            visited.add(cur);
            candidateSet.add(cur);
            cur = termByAddr.get(cur)?.parent ?? null;
          }
        }

        // Read candidate telemetry JSONs in parallel; preserve previous cache on transient read miss
        const nextMainMap = {};
        const nextSubMap = {};
        let hadReadMiss = false;
        const candidateIds = [...candidateSet];
        const candidateTexts = await Promise.all(
          candidateIds.map((id) =>
            readTextFile(`${dir}/${safeTerminalFileId(id)}.json`).catch(() => null),
          ),
        );
        candidateIds.forEach((id, i) => {
          const parsed = parseJsonSafe(candidateTexts[i]);
          if (parsed && parsed.version === 1) {
            if (parsed.isSubagent) nextSubMap[id] = parsed;
            else nextMainMap[id] = parsed;
            return;
          }
          if (liveAddrSet.has(id)) {
            if (this.telemetryMap[id]) {
              nextMainMap[id] = this.telemetryMap[id];
              hadReadMiss = true;
            } else if (this.subTelemetryMap[id]) {
              nextSubMap[id] = this.subTelemetryMap[id];
              hadReadMiss = true;
            }
          }
        });

        const resolved = resolveTargetOrchestrator({
          ...ctxData,
          pinnedId: this.pinnedId,
          telemetryMap: nextMainMap,
        });

        // Also read subagent telemetry for target's workers and child terminals
        const subIds = new Set();
        const targetTel = resolved.targetId ? nextMainMap[resolved.targetId] : null;
        if (targetTel && Array.isArray(targetTel.workers)) {
          for (const w of targetTel.workers) {
            if (w?.address && !nextSubMap[w.address]) subIds.add(w.address);
          }
        }
        if (resolved.targetId) {
          for (const t of liveTerms) {
            if (t.parent === resolved.targetId && !nextSubMap[t.address]) {
              subIds.add(t.address);
            }
          }
        }
        const subList = [...subIds].slice(0, MAX_READ_SUBAGENTS);
        if (subList.length > 0) {
          const subTexts = await Promise.all(
            subList.map((id) =>
              readTextFile(`${dir}/${safeTerminalFileId(id)}.json`).catch(() => null),
            ),
          );
          subList.forEach((id, i) => {
            const parsed = parseJsonSafe(subTexts[i]);
            if (parsed && parsed.version === 1) {
              if (parsed.isSubagent) nextSubMap[id] = parsed;
              else nextMainMap[id] = parsed;
            } else if (liveAddrSet.has(id) && this.subTelemetryMap[id]) {
              nextSubMap[id] = this.subTelemetryMap[id];
              hadReadMiss = true;
            }
          });
        }

        if (this.closed) return;
        this.telemetryMap = nextMainMap;
        this.subTelemetryMap = nextSubMap;
        this.targetId = resolved.targetId;
        this.isPinned = resolved.pinned;
        this.orchestrators = resolved.orchestrators;
        this.loadedSig = this.computeSignature(ctxData);

        const missingTargetTel = Boolean(resolved.targetId && !nextMainMap[resolved.targetId]);
        if (missingTargetTel || hadReadMiss) {
          this.scheduleTelemetryRetry(cx);
        } else {
          this.retryAttempt = 0;
          this.retryTask?.cancel();
          this.retryTask = null;
        }

        // Keep inline diff in sync if file still exists or was updated
        const mergedWorkers = resolved.targetId
          ? mergeWorkersWithLive({
              telemetry: targetTel,
              orchestratorId: resolved.targetId,
              terminals: ctxData.terminals,
              panes: ctxData.panes,
              subTelemetryMap: nextSubMap,
            })
          : [];
        const mergedTouched = mergeTouchedWithSubagents({
          mainTouched: targetTel?.touched ?? null,
          subTelemetryMap: nextSubMap,
          orchestratorId: resolved.targetId,
          workers: mergedWorkers,
        });
        if (this.selectedDiffKey && mergedTouched.files.length > 0) {
          const detailIds = this.collectDiffDetailTargets(mergedTouched.files);
          const details = (
            await Promise.all(
              detailIds.map((id) => {
                const tel = nextMainMap[id] ?? nextSubMap[id] ?? null;
                return this.loadDetailForTerminal(id, tel?.detailRevision ?? null);
              }),
            )
          ).filter(Boolean);
          if (this.closed) return;
          const hydratedFiles = applyDetailToFiles(mergedTouched.files, details);
          if (this.selectedDiffKey !== "__all__") {
            const found = hydratedFiles.find((f) => f.key === this.selectedDiffKey);
            if (found) {
              this.selectedDiffNet = found.netPatch || "";
              this.selectedDiffLatest = found.latestPatch || found.netPatch || "";
              this.selectedDiffAbsPath = found.absPath || null;
              this.rebuildInlineDiff();
            }
          } else {
            this.selectedDiffNet = buildCombinedPatch(hydratedFiles, "net");
            this.selectedDiffLatest = buildCombinedPatch(hydratedFiles, "latest");
            this.rebuildInlineDiff();
          }
        }
      } finally {
        this.loadPending = false;
        this.loading = false;
        if (!this.closed) {
          cx.notify();
          if (this.reloadQueued) {
            const nextForce = this.reloadForce;
            this.reloadQueued = false;
            this.reloadForce = false;
            this.refreshAll(cx, nextForce);
          }
        }
      }
    });
  }

  currentTelemetry() {
    if (!this.targetId) return null;
    return this.telemetryMap[this.targetId] ?? null;
  }

  currentWorkers() {
    const tel = this.currentTelemetry();
    if (!this.targetId) return [];
    return mergeWorkersWithLive({
      telemetry: tel,
      orchestratorId: this.targetId,
      terminals: terminals(),
      panes: panes(),
      subTelemetryMap: this.subTelemetryMap,
    });
  }

  toggleFold(section, cx) {
    this.folds = { ...this.folds, [section]: !this.folds[section] };
    saveFolds(this.folds);
    cx.notify();
  }

  selectTier(cmdName, cx) {
    const tel = this.currentTelemetry();
    if (!this.targetId || !tel) return;
    if (tel.status === "working") {
      notify({
        title: "Pi busy",
        body: "主会话运行中，请待回合结束后切换档位",
        level: "warning",
      });
      return;
    }
    if (this.tierBusyCmd) return;
    this.tierBusyCmd = cmdName;
    const cmdPath = `${telemetryDir()}/${safeTerminalFileId(this.targetId)}.cmd.json`;
    const payload = JSON.stringify({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: "select_tier",
      cmdName,
    });
    cx.notify();

    cx.spawn(async (cx) => {
      try {
        let lastErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const prev = await readTextFile(cmdPath);
            await writeTextFile(cmdPath, payload, prev);
            lastErr = null;
            break;
          } catch (e) {
            lastErr = e;
            if (attempt < 2) await cx.sleep(30);
          }
        }
        if (lastErr) throw lastErr;
      } catch (e) {
        notify({
          title: "Tier switch failed",
          body: String(e?.message ?? e),
          level: "error",
        });
      } finally {
        this.tierBusyCmd = null;
        if (!this.closed) cx.notify();
      }
    });
  }

  killWorker(addr, cx) {
    if (!addr) return;
    const now = Date.now();
    if (this.confirmKillAddr !== addr || now >= this.confirmKillUntil) {
      this.confirmKillAddr = addr;
      this.confirmKillUntil = now + CONFIRM_KILL_MS;
      this.confirmKillTask?.cancel();
      this.confirmKillTask = cx.timer.after(CONFIRM_KILL_MS + 50, (cx) => {
        if (this.confirmKillAddr === addr && Date.now() >= this.confirmKillUntil) {
          this.confirmKillAddr = null;
          this.confirmKillUntil = 0;
          cx.notify();
        }
      });
      cx.notify();
      return;
    }
    this.confirmKillAddr = null;
    this.confirmKillUntil = 0;
    this.confirmKillTask?.cancel();
    this.confirmKillTask = null;
    cx.spawn(async (cx) => {
      const res = await hc(["kill", addr]);
      if (res.code !== 0) {
        notify({
          title: `Kill ${addr} failed`,
          body: (res.stderr || res.stdout || "hc kill failed").trim(),
          level: "error",
        });
      }
      if (!this.closed) this.refreshAll(cx, false);
    });
  }

  openWorkerDossier(worker, allWorkers = null, mainTouched = null) {
    openOverlay({
      mod: "pi-deck",
      kind: "dialog",
      width: 0.78,
      height: 0.82,
      props: {
        modal: "worker",
        worker,
        workers: allWorkers ?? this.currentWorkers(),
        orchestratorId: this.targetId,
        mainTouched: mainTouched ?? this.currentTelemetry()?.touched ?? null,
        subTelemetry: worker?.address ? (this.subTelemetryMap[worker.address] ?? null) : null,
      },
    });
  }

  syncModalSelectedFile() {
    const files = this.workerFilesData?.files ?? [];
    if (files.length === 0) {
      this.modalSelectedFileKey = null;
      this.modalFileDiffParsed = { rows: [], longest: 0, gutterChars: 4 };
      return;
    }
    let found = this.modalSelectedFileKey
      ? files.find((f) => f.key === this.modalSelectedFileKey)
      : null;
    if (!found) {
      found = files[0];
      this.modalSelectedFileKey = found.key;
    }
    const patch =
      this.modalFileDiffMode === "latest"
        ? (found.latestPatch || found.netPatch || "")
        : (found.netPatch || "");
    this.modalFileDiffParsed = parseUnifiedDiff(patch);
  }

  startModalWatch(cx, isRetry = false) {
    if (this.closed || this.modalWatching || checking()) return;
    this.modalWatching = true;
    const dir = telemetryDir();
    cx.spawn(async (cx) => {
      let needsRecovery = isRetry;
      try {
        while (!this.closed) {
          this.modalWatchHandle = watchFolder(dir);
          if (needsRecovery) {
            needsRecovery = false;
            this.refreshWorkerModal(cx);
          }
          const changed = await this.modalWatchHandle;
          this.modalWatchHandle = null;
          if (this.closed) break;
          if (Array.isArray(changed) && changed.length > 0) {
            this.refreshWorkerModal(cx);
          }
        }
      } catch {
        this.modalWatchHandle = null;
        if (!this.closed) {
          this.modalWatching = false;
          this.modalWatchRetryTask = cx.timer.after(3000, (cx) => {
            this.modalWatchRetryTask = null;
            this.startModalWatch(cx, true);
          });
        }
      } finally {
        if (this.closed) this.modalWatching = false;
      }
    });
  }

  refreshWorkerModal(cx, _force = false) {
    if (this.closed || this.modal !== "worker" || checking()) return;
    if (this.modalRefreshPending) {
      this.modalRefreshQueued = true;
      return;
    }
    this.modalRefreshPending = true;
    const reqSeq = ++this.modalRefreshSeq;
    const dir = telemetryDir();
    const orchId = this.orchestratorId;
    const targetWorkerId = this.worker?.id ?? null;
    const targetWorkerAddr = this.worker?.address ?? null;

    cx.spawn(async (cx) => {
      try {
        const mainText = orchId
          ? await readTextFile(`${dir}/${safeTerminalFileId(orchId)}.json`).catch(() => null)
          : null;
        if (this.closed || reqSeq !== this.modalRefreshSeq) return;

        const mainTel = parseJsonSafe(mainText);
        const subAddrSet = new Set();
        if (targetWorkerAddr) subAddrSet.add(targetWorkerAddr);
        if (mainTel && mainTel.version === 1 && Array.isArray(mainTel.workers)) {
          for (const w of mainTel.workers) {
            if (typeof w?.address === "string" && w.address) {
              subAddrSet.add(w.address);
            }
          }
        }
        const subAddrs = [...subAddrSet].slice(0, MAX_READ_SUBAGENTS);
        const subTexts = await Promise.all(
          subAddrs.map((addr) =>
            readTextFile(`${dir}/${safeTerminalFileId(addr)}.json`).catch(() => null),
          ),
        );
        if (this.closed || reqSeq !== this.modalRefreshSeq) return;

        const subMap = {};
        subAddrs.forEach((addr, i) => {
          const parsed = parseJsonSafe(subTexts[i]);
          if (parsed && parsed.version === 1) {
            subMap[addr] = parsed;
          }
        });

        const subTel = targetWorkerAddr ? subMap[targetWorkerAddr] ?? null : null;

        if (mainTel && mainTel.version === 1) {
          const merged = mergeWorkersWithLive({
            telemetry: mainTel,
            orchestratorId: orchId,
            terminals: terminals(),
            panes: panes(),
            subTelemetryMap: subMap,
          });
          this.modalWorkers = merged;
          this.modalMainTouched = mainTel.touched ?? null;
          const matched =
            (targetWorkerId ? merged.find((w) => w.id === targetWorkerId) : null) ??
            (targetWorkerAddr ? merged.find((w) => w.address === targetWorkerAddr) : null);
          if (matched) {
            this.worker = matched;
          }
        }

        const sharedWithNewerOwner = Boolean(
          targetWorkerAddr &&
            this.modalWorkers.some(
              (mw) => mw.address === targetWorkerAddr && mw.id !== this.worker?.id && mw.isLive,
            ),
        );
        if (subTel && subTel.version === 1 && !sharedWithNewerOwner) {
          this.modalSubTelemetry = subTel;
          if (this.worker) {
            this.worker = overlaySubTelemetryOntoWorker(this.worker, subTel);
          }
        } else {
          this.modalSubTelemetry = null;
        }

        const [mainDetail, subDetail] = await Promise.all([
          orchId
            ? this.loadDetailForTerminal(
                orchId,
                mainTel?.detailRevision ?? null,
                this.modalDetailCache,
              )
            : Promise.resolve(null),
          targetWorkerAddr && !sharedWithNewerOwner
            ? this.loadDetailForTerminal(
                targetWorkerAddr,
                subTel?.detailRevision ?? null,
                this.modalDetailCache,
              )
            : Promise.resolve(null),
        ]);
        if (this.closed || reqSeq !== this.modalRefreshSeq) return;

        if (mainDetail && this.worker) {
          this.worker = applyDetailToWorker(this.worker, mainDetail);
        }

        const rawFilesData = collectWorkerFiles({
          worker: this.worker,
          subTelemetry: this.modalSubTelemetry,
          mainTouched: this.modalMainTouched,
        });
        this.workerFilesData = {
          ...rawFilesData,
          files: applyDetailToFiles(rawFilesData.files, [subDetail, mainDetail]),
        };
        this.syncModalSelectedFile();
      } finally {
        this.modalRefreshPending = false;
        if (!this.closed) {
          if (this.modalRefreshQueued) {
            this.modalRefreshQueued = false;
            this.refreshWorkerModal(cx);
          } else {
            cx.notify();
          }
        }
      }
    });
  }

  switchModalWorker(nextWorker, cx) {
    if (!nextWorker) return;
    this.modalRefreshSeq++;
    this.worker = nextWorker;
    this.modalSubTelemetry = null;
    this.modalSelectedFileKey = null;
    this.modalConfirmKill = false;
    this.modalConfirmKillTask?.cancel();
    this.modalConfirmKillTask = null;
    this.copiedReport = false;
    this.copiedReportTask?.cancel();
    this.copiedReportTask = null;
    this.workerFilesData = collectWorkerFiles({
      worker: this.worker,
      subTelemetry: this.modalSubTelemetry,
      mainTouched: this.modalMainTouched,
    });
    this.syncModalSelectedFile();

    // Switch tab sensibly only if current tab has no data
    const hasReport = Boolean(this.worker?.reportText || this.worker?.hasReport);
    const hasTask = Boolean(
      this.worker?.taskFullResolved ||
        this.worker?.taskFull ||
        this.worker?.hasTaskFull ||
        this.worker?.taskPreview,
    );
    const hasFiles = this.workerFilesData.files.length > 0;
    if (
      (this.workerTab === "report" && !hasReport) ||
      (this.workerTab === "task" && !hasTask) ||
      (this.workerTab === "files" && !hasFiles)
    ) {
      this.workerTab = hasReport ? "report" : hasFiles ? "files" : "task";
    }
    cx.notify();
    this.refreshWorkerModal(cx);
  }

  killModalWorker(addr, cx) {
    if (!addr) return;
    if (!this.modalConfirmKill) {
      this.modalConfirmKill = true;
      this.modalConfirmKillTask?.cancel();
      this.modalConfirmKillTask = cx.timer.after(CONFIRM_KILL_MS, (cx) => {
        if (!this.closed && this.modalConfirmKill) {
          this.modalConfirmKill = false;
          cx.notify();
        }
      });
      cx.notify();
      return;
    }
    this.modalConfirmKill = false;
    this.modalConfirmKillTask?.cancel();
    this.modalConfirmKillTask = null;
    cx.spawn(async (cx) => {
      const res = await hc(["kill", addr]);
      if (res.code !== 0) {
        notify({
          title: `Kill ${addr} failed`,
          body: (res.stderr || res.stdout || "hc kill failed").trim(),
          level: "error",
        });
      }
      if (!this.closed) this.refreshWorkerModal(cx);
    });
  }

  copyModalReport(text, cx) {
    if (!text) return;
    cx.write_to_clipboard(String(text));
    this.copiedReport = true;
    this.copiedReportTask?.cancel();
    this.copiedReportTask = cx.timer.after(1800, (cx) => {
      if (!this.closed) {
        this.copiedReport = false;
        cx.notify();
      }
    });
    cx.notify();
  }

  rebuildInlineDiff() {
    const patch = this.diffMode === "latest" ? this.selectedDiffLatest : this.selectedDiffNet;
    this.diffParsed = parseUnifiedDiff(patch);
  }

  openDiffDialog({
    title,
    absPath = null,
    netPatch = "",
    latestPatch = netPatch,
    diffMode = "net",
    detailTargets = [],
    fileMeta = null,
    combinedFiles = null,
  }) {
    openOverlay({
      mod: "pi-deck",
      kind: "dialog",
      width: 0.84,
      height: 0.84,
      props: {
        modal: "diff",
        title,
        absPath,
        netPatch,
        latestPatch,
        diffMode,
        detailTargets,
        fileMeta,
        combinedFiles,
      },
    });
  }

  selectFileDiff(file, cx) {
    const detailTargets = this.collectDiffDetailTargets([file]);
    if (props()?.sidebar === true) {
      this.openDiffDialog({
        title: file.relPath || file.basename || "File",
        absPath: file.absPath || null,
        netPatch: file.netPatch || "",
        latestPatch: file.latestPatch || file.netPatch || "",
        diffMode: "net",
        detailTargets,
        fileMeta: file,
      });
      return;
    }
    if (this.selectedDiffKey === file.key) {
      this.selectedDiffKey = null;
      this.diffParsed = { rows: [], longest: 0, gutterChars: 4 };
      cx.notify();
      return;
    }
    this.selectedDiffKey = file.key;
    this.selectedDiffTitle = file.relPath || file.basename || "File";
    this.selectedDiffAbsPath = file.absPath || null;
    this.selectedDiffNet = file.netPatch || "";
    this.selectedDiffLatest = file.latestPatch || file.netPatch || "";
    this.diffMode = "net";
    this.rebuildInlineDiff();
    cx.notify();

    if (!this.selectedDiffNet.trim() && !this.selectedDiffLatest.trim() && detailTargets.length > 0) {
      const targetKey = file.key;
      cx.spawn(async (cx) => {
        const details = (
          await Promise.all(
            detailTargets.map((id) => {
              const tel = this.telemetryMap[id] ?? this.subTelemetryMap[id] ?? null;
              return this.loadDetailForTerminal(id, tel?.detailRevision ?? null);
            }),
          )
        ).filter(Boolean);
        if (this.closed || this.selectedDiffKey !== targetKey) return;
        const [hydrated] = applyDetailToFiles([file], details);
        if (hydrated) {
          this.selectedDiffNet = hydrated.netPatch || "";
          this.selectedDiffLatest = hydrated.latestPatch || hydrated.netPatch || "";
          this.rebuildInlineDiff();
          cx.notify();
        }
      });
    }
  }

  selectCombinedDiff(files, cx) {
    if (!Array.isArray(files) || files.length === 0) return;
    const detailTargets = this.collectDiffDetailTargets(files);
    const missingAnyPatch = files.some((f) => !(f.netPatch || "").trim() && f.hasPatch !== false);
    if (props()?.sidebar === true) {
      this.openDiffDialog({
        title: `All ${files.length} touched files`,
        absPath: null,
        netPatch: missingAnyPatch ? "" : buildCombinedPatch(files, "net"),
        latestPatch: missingAnyPatch ? "" : buildCombinedPatch(files, "latest"),
        diffMode: "net",
        detailTargets,
        combinedFiles: files,
      });
      return;
    }
    if (this.selectedDiffKey === "__all__") {
      this.selectedDiffKey = null;
      this.diffParsed = { rows: [], longest: 0, gutterChars: 4 };
      cx.notify();
      return;
    }
    this.selectedDiffKey = "__all__";
    this.selectedDiffTitle = `All ${files.length} touched files`;
    this.selectedDiffAbsPath = null;
    this.selectedDiffNet = buildCombinedPatch(files, "net");
    this.selectedDiffLatest = buildCombinedPatch(files, "latest");
    this.diffMode = "net";
    this.rebuildInlineDiff();
    cx.notify();

    if (files.some((f) => !(f.netPatch || "").trim()) && detailTargets.length > 0) {
      cx.spawn(async (cx) => {
        const details = (
          await Promise.all(
            detailTargets.map((id) => {
              const tel = this.telemetryMap[id] ?? this.subTelemetryMap[id] ?? null;
              return this.loadDetailForTerminal(id, tel?.detailRevision ?? null);
            }),
          )
        ).filter(Boolean);
        if (this.closed || this.selectedDiffKey !== "__all__") return;
        const hydrated = applyDetailToFiles(files, details);
        this.selectedDiffNet = buildCombinedPatch(hydrated, "net");
        this.selectedDiffLatest = buildCombinedPatch(hydrated, "latest");
        this.rebuildInlineDiff();
        cx.notify();
      });
    }
  }

  expandDiffModal() {
    if (!this.selectedDiffKey) return;
    this.openDiffDialog({
      title: this.selectedDiffTitle,
      absPath: this.selectedDiffAbsPath,
      netPatch: this.selectedDiffNet,
      latestPatch: this.selectedDiffLatest,
      diffMode: this.diffMode,
    });
  }

  diffRow(row, gutterChars, t, size) {
    const height = rowHeight(size);
    const gutterW = Math.ceil(gutterChars * charWidth(size)) + 2;
    if (row.kind === "file") {
      return div()
        .w_full()
        .px(10)
        .h(height)
        .flex_none()
        .truncate()
        .bg(withAlpha(t.accent, "1f"))
        .text_color(t.accent)
        .font_medium()
        .child(row.text);
    }
    if (row.kind === "@") {
      return div()
        .w_full()
        .px(10)
        .h(height)
        .flex_none()
        .truncate()
        .bg(t.raised)
        .text_color(t.dim)
        .child(row.text);
    }
    return h_flex()
      .w_full()
      .h(height)
      .flex_none()
      .gap(10)
      .when(row.kind === "+", (e) => e.bg(withAlpha(t.ansi2, "1c")))
      .when(row.kind === "-", (e) => e.bg(withAlpha(t.ansi1, "1c")))
      .child(
        div()
          .w(gutterW)
          .flex_none()
          .text_right()
          .text_color(t.dim)
          .child(row.number === undefined ? "" : String(row.number)),
      )
      .child(div().flex_1().min_w(0).truncate().child(row.text));
  }

  renderWorkerModal(t) {
    const w = this.worker ?? {};
    const rv = roleVisual(w.role);
    const roleCol = t[rv.colorKey] ?? t.accent;
    const close = () => closeOverlay(props().overlay);
    const now = Date.now();
    const isLiveStatus = w.status === "working" || w.status === "blocked";
    const elapsedMs =
      typeof w.durationMs === "number"
        ? w.durationMs
        : isLiveStatus && typeof w.startedAt === "number"
          ? Math.max(0, now - w.startedAt)
          : typeof w.startedAt === "number" && typeof w.finishedAt === "number"
            ? Math.max(0, w.finishedAt - w.startedAt)
            : null;
    const statusCol = statusBadgeColor(w.status, t);
    const size = settings().font_size ?? 13;
    const filesData = this.workerFilesData ?? { files: [], totals: { files: 0, added: 0, removed: 0 } };
    const selectedFile = this.modalSelectedFileKey
      ? filesData.files.find((f) => f.key === this.modalSelectedFileKey) ?? null
      : null;
    const modalParsed = this.modalFileDiffParsed ?? { rows: [], longest: 0, gutterChars: 4 };
    const modalGutterW = Math.ceil(modalParsed.gutterChars * charWidth(size)) + 2;

    const modalWorkers = Array.isArray(this.modalWorkers) ? this.modalWorkers : [];
    const currentIdx = modalWorkers.findIndex(
      (mw) => (w.id ? mw.id === w.id : Boolean(w.address && mw.address === w.address)),
    );
    const goPrev = (cx) => {
      if (modalWorkers.length <= 1) return;
      const idx = currentIdx >= 0 ? (currentIdx - 1 + modalWorkers.length) % modalWorkers.length : 0;
      this.switchModalWorker(modalWorkers[idx], cx);
    };
    const goNext = (cx) => {
      if (modalWorkers.length <= 1) return;
      const idx = currentIdx >= 0 ? (currentIdx + 1) % modalWorkers.length : 0;
      this.switchModalWorker(modalWorkers[idx], cx);
    };

    const actionBtn = (id, label, danger, onClick) =>
      div()
        .id(id)
        .h(24)
        .px(8)
        .rounded(5)
        .border_1()
        .border_color(danger ? t.ansi1 : t.border)
        .bg(danger ? withAlpha(t.ansi1, "24") : t.raised)
        .text_size(11)
        .text_color(danger ? t.ansi1 : t.muted)
        .flex()
        .items_center()
        .flex_none()
        .cursor_pointer()
        .hover((s) => s.bg(danger ? withAlpha(t.ansi1, "36") : t.hover).text_color(danger ? t.ansi1 : t.foreground))
        .on_click(onClick)
        .child(label);

    const modeBtn = (id, label) => {
      const on = this.modalFileDiffMode === id;
      return div()
        .id(`dw-diff-mode-${id}`)
        .h(22)
        .px(8)
        .rounded(4)
        .border_1()
        .border_color(on ? t.accent : t.border)
        .bg(on ? withAlpha(t.accent, "22") : t.raised)
        .text_size(10.5)
        .text_color(on ? t.accent : t.muted)
        .flex()
        .items_center()
        .cursor_pointer()
        .on_click((_e, cx) => {
          this.modalFileDiffMode = id;
          this.syncModalSelectedFile();
          cx.notify();
        })
        .child(label);
    };

    const tabBtn = (id, label, icon, extra = null) => {
      const active = this.workerTab === id;
      return h_flex()
        .id(`deck-modal-tab-${id}`)
        .h(26)
        .px(10)
        .gap(5)
        .rounded(6)
        .text_size(12)
        .font_medium()
        .items_center()
        .cursor_pointer()
        .when(active, (e) =>
          e.bg(t.selected).border_1().border_color(t.border).text_color(t.foreground),
        )
        .when(!active, (e) => e.text_color(t.muted).hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => {
          this.workerTab = id;
          if (id === "files") this.syncModalSelectedFile();
          cx.notify();
        })
        .child(svg(icon).size(12).flex_none().text_color(active ? t.accent : t.dim))
        .child(label)
        .when(Boolean(extra), (e) => e.child(extra));
    };

    const ctxPct =
      typeof w.subContextPercent === "number" && Number.isFinite(w.subContextPercent)
        ? Math.max(0, Math.min(100, w.subContextPercent))
        : null;
    const ctxCol = contextBarColor(ctxPct, t);
    const ctxTokens = formatCompactTokens(w.subContextTokens);
    const ctxWin = formatCompactTokens(w.subContextWindow);
    const costText = formatCost(w.subCost);
    const startClock = formatClockTime(w.startedAt);
    const endClock = w.finishedAt ? formatClockTime(w.finishedAt) : "";
    const clockRange = startClock
      ? `${startClock} → ${endClock || (isLiveStatus ? "live" : "—")}`
      : "—";

    const tile = (eyebrow, rightNode, bodyNode) =>
      v_flex()
        .flex_1()
        .min_w(0)
        .px(10)
        .py(7)
        .gap(4)
        .rounded(7)
        .bg(t.background)
        .border_1()
        .border_color(t.border)
        .child(
          h_flex()
            .w_full()
            .gap(5)
            .items_center()
            .child(
              div()
                .text_size(9)
                .font_semibold()
                .text_color(t.dim)
                .child(eyebrow),
            )
            .child(div().flex_1())
            .when(Boolean(rightNode), (e) => e.child(rightNode)),
        )
        .child(bodyNode);

    const taskMd = w.taskFullResolved || w.taskFull || w.taskPreview || "";
    const taskFileBase = w.taskFile ? splitRelPath(w.taskFile).name : "";

    return v_flex()
      .id("deck-worker-modal")
      .track_focus(this.modalFocus)
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          cx.stop_propagation();
          close();
          return;
        }
        if (e.modifiers?.control || e.modifiers?.platform || e.modifiers?.alt) {
          return;
        }
        if (e.key === "1") {
          cx.stop_propagation();
          this.workerTab = "report";
          cx.notify();
        } else if (e.key === "2") {
          cx.stop_propagation();
          this.workerTab = "task";
          cx.notify();
        } else if (e.key === "3") {
          cx.stop_propagation();
          this.workerTab = "files";
          this.syncModalSelectedFile();
          cx.notify();
        } else if (e.key === "[") {
          cx.stop_propagation();
          goPrev(cx);
        } else if (e.key === "]") {
          cx.stop_propagation();
          goNext(cx);
        }
      })
      // Layer 1: Identity & Actions Bar
      .child(
        h_flex()
          .relative()
          .h(48)
          .flex_none()
          .px(14)
          .gap(8)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .overflow_hidden()
          .child(renderGradientOverlay(90, withAlpha(roleCol, "16"), withAlpha(t.background, "00")))
          .child(
            h_flex()
              .h(22)
              .px(7)
              .gap(4)
              .flex_none()
              .items_center()
              .rounded(5)
              .bg(withAlpha(roleCol, "24"))
              .border_1()
              .border_color(withAlpha(roleCol, "55"))
              .text_size(11)
              .font_semibold()
              .text_color(roleCol)
              .child(`${rv.glyph} ${w.role || rv.short}`),
          )
          .child(
            div()
              .min_w(0)
              .text_size(14)
              .font_semibold()
              .text_color(t.foreground)
              .truncate()
              .child(w.termName || w.role || "Worker"),
          )
          .child(
            h_flex()
              .h(20)
              .px(7)
              .gap(5)
              .flex_none()
              .items_center()
              .rounded(10)
              .bg(withAlpha(statusCol, "22"))
              .text_size(10.5)
              .font_medium()
              .text_color(statusCol)
              .child(
                w.status === "working"
                  ? svg("mods/pi-deck/icons/spinner.svg").size(10).text_color(statusCol).spin(900)
                  : div().size(6).rounded_full().bg(statusCol),
              )
              .child(String(w.status || "unknown")),
          )
          .when(Boolean(w.address), (e) =>
            e.child(
              div()
                .flex_none()
                .px(5)
                .py(1)
                .rounded(4)
                .bg(t.raised)
                .font_family(monoFont())
                .text_size(10)
                .text_color(t.muted)
                .child(w.address),
            ),
          )
          .child(
            div()
              .flex_none()
              .px(5)
              .py(1)
              .rounded(4)
              .bg(w.writable ? withAlpha(t.ansi2, "1f") : t.raised)
              .text_size(9.5)
              .font_semibold()
              .text_color(w.writable ? t.ansi2 : t.dim)
              .child(w.writable ? "R/W" : "R/O"),
          )
          .when(Boolean(w.reused), (e) =>
            e.child(
              div()
                .flex_none()
                .px(5)
                .py(1)
                .rounded(4)
                .bg(withAlpha(t.accent, "1f"))
                .text_size(9.5)
                .font_medium()
                .text_color(t.accent)
                .child("reused"),
            ),
          )
          .child(div().flex_1())
          .when(modalWorkers.length > 1, (e) =>
            e.child(
              h_flex()
                .flex_none()
                .gap(2)
                .items_center()
                .px(3)
                .py(2)
                .rounded(6)
                .bg(t.surface)
                .border_1()
                .border_color(t.border)
                .child(
                  div()
                    .id("dw-prev")
                    .size(20)
                    .rounded(4)
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(12)
                    .text_color(t.muted)
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .tooltip("Previous worker ([)")
                    .on_click((_e, cx) => goPrev(cx))
                    .child("‹"),
                )
                .child(
                  div()
                    .px(4)
                    .font_family(monoFont())
                    .text_size(10)
                    .text_color(t.dim)
                    .child(`${currentIdx >= 0 ? currentIdx + 1 : 1}/${modalWorkers.length}`),
                )
                .child(
                  div()
                    .id("dw-next")
                    .size(20)
                    .rounded(4)
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(12)
                    .text_color(t.muted)
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .tooltip("Next worker (])")
                    .on_click((_e, cx) => goNext(cx))
                    .child("›"),
                ),
            ),
          )
          .when(Boolean(w.address && w.isLive), (e) =>
            e
              .child(
                actionBtn("dw-focus", "Focus", false, () => {
                  close();
                  run("agent.focus", { terminal: w.address });
                }),
              )
              .child(
                actionBtn("dw-peek", "Peek", false, () => {
                  close();
                  run("terminal.peek", { terminal: w.address });
                }),
              )
              .child(
                actionBtn(
                  "dw-kill",
                  this.modalConfirmKill ? "Kill?" : "Kill",
                  this.modalConfirmKill,
                  (_e, cx) => this.killModalWorker(w.address, cx),
                ),
              ),
          )
          .child(
            div()
              .id("dw-close")
              .size(24)
              .rounded(5)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .tooltip("Close (Esc)")
              .on_click(close)
              .child(svg("mods/pi-deck/icons/x.svg").size(13).text_color(t.muted)),
          ),
      )
      // Layer 2: Structured 4-Tile Telemetry Strip
      .child(
        h_flex()
          .w_full()
          .flex_none()
          .px(14)
          .py(10)
          .gap(8)
          .bg(t.surface)
          .border_b(1)
          .border_color(t.border)
          // Tile 1: MODEL
          .child(
            tile(
              "MODEL",
              w.tier
                ? div()
                    .px(4)
                    .rounded(3)
                    .bg(t.raised)
                    .text_size(9)
                    .text_color(t.muted)
                    .child(w.tier)
                : null,
              v_flex()
                .min_w(0)
                .gap(2)
                .child(
                  h_flex()
                    .gap(5)
                    .items_center()
                    .min_w(0)
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .text_size(11.5)
                        .font_semibold()
                        .text_color(t.foreground)
                        .truncate()
                        .child(w.subModel || w.model || "—"),
                    )
                    .when(Boolean(w.subThinking), (e) =>
                      e.child(
                        div()
                          .flex_none()
                          .px(4)
                          .rounded(3)
                          .bg(t.raised)
                          .text_size(9)
                          .text_color(t.muted)
                          .child(w.subThinking),
                      ),
                    ),
                )
                .when(Boolean(w.subProvider), (e) =>
                  e.child(
                    div()
                      .text_size(9.5)
                      .text_color(t.dim)
                      .truncate()
                      .child(w.subProvider),
                  ),
                ),
            ),
          )
          // Tile 2: CONTEXT
          .child(
            tile(
              "CONTEXT",
              costText
                ? div()
                    .font_family(monoFont())
                    .text_size(9.5)
                    .text_color(t.muted)
                    .child(costText)
                : null,
              h_flex()
                .gap(8)
                .items_center()
                .child(
                  renderContextRing(
                    ctxPct,
                    30,
                    3,
                    ctxCol,
                    t.raised,
                    ctxPct !== null ? `${Math.round(ctxPct)}%` : "—",
                    8.5,
                    t,
                  ),
                )
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(1)
                    .child(
                      div()
                        .font_family(monoFont())
                        .text_size(10.5)
                        .font_medium()
                        .text_color(t.foreground)
                        .truncate()
                        .child(`${ctxTokens} / ${ctxWin}`),
                    )
                    .child(
                      div()
                        .text_size(9.5)
                        .text_color(t.dim)
                        .truncate()
                        .child(
                          typeof w.subContextTokens === "number" &&
                            typeof w.subContextWindow === "number"
                            ? `${formatCompactTokens(Math.max(0, w.subContextWindow - w.subContextTokens))} left`
                            : "no context snapshot",
                        ),
                    ),
                ),
            ),
          )
          // Tile 3: TURNS
          .child(
            tile(
              "TURNS",
              div()
                .font_family(monoFont())
                .text_size(10.5)
                .font_semibold()
                .text_color(t.foreground)
                .child(`t${w.turn ?? 0}${w.maxTurnsHint ? `/${w.maxTurnsHint}` : ""}`),
              v_flex()
                .min_w(0)
                .gap(4)
                .child(
                  renderTurnPips(w.turn, w.maxTurnsHint, roleCol, t) ??
                    div().text_size(9.5).text_color(t.dim).child("—"),
                )
                .child(
                  div()
                    .text_size(9.5)
                    .text_color(t.dim)
                    .truncate()
                    .child(
                      w.isLive
                        ? (w.livePane ? "live · pane open" : "live · background")
                        : "session closed",
                    ),
                ),
            ),
          )
          // Tile 4: TIMING
          .child(
            tile(
              "TIMING",
              div()
                .font_family(monoFont())
                .text_size(10.5)
                .font_semibold()
                .text_color(isLiveStatus ? statusCol : t.foreground)
                .child(elapsedMs !== null ? formatDuration(elapsedMs) : "—"),
              v_flex()
                .min_w(0)
                .gap(2)
                .child(
                  div()
                    .font_family(monoFont())
                    .text_size(10)
                    .text_color(t.dim)
                    .truncate()
                    .child(clockRange),
                )
                .when(Boolean(w.subUpdatedAt), (e) => {
                  const fr = computeTelemetryFreshness(w.subUpdatedAt, w.status, now);
                  return e.child(
                    div()
                      .text_size(9.5)
                      .text_color(fr.stale ? t.ansi3 : t.dim)
                      .truncate()
                      .child(fr.stale ? `stale · ${fr.label}` : `updated ${fr.label}`),
                  );
                }),
            ),
          ),
      )
      // Tabs Bar
      .child(
        h_flex()
          .h(38)
          .flex_none()
          .px(14)
          .gap(6)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .bg(t.surface)
          .child(
            tabBtn(
              "report",
              "Report",
              "mods/pi-deck/icons/file-text.svg",
              w.reportText
                ? div().size(5).rounded_full().bg(t.ansi2)
                : null,
            ),
          )
          .child(tabBtn("task", "Task", "mods/pi-deck/icons/layers.svg"))
          .child(
            tabBtn(
              "files",
              "Files",
              "mods/pi-deck/icons/files.svg",
              h_flex()
                .gap(4)
                .items_center()
                .child(
                  div()
                    .px(5)
                    .rounded(8)
                    .bg(t.raised)
                    .text_size(9.5)
                    .font_medium()
                    .text_color(filesData.totals.files > 0 ? t.foreground : t.dim)
                    .child(String(filesData.totals.files)),
                )
                .when(filesData.totals.files > 0, (e) =>
                  e.child(
                    h_flex()
                      .gap(3)
                      .font_family(monoFont())
                      .text_size(9.5)
                      .child(div().text_color(t.ansi2).child(`+${formatCompactNum(filesData.totals.added)}`))
                      .child(
                        div()
                          .text_color(filesData.totals.removed > 0 ? t.ansi1 : t.dim)
                          .child(`-${formatCompactNum(filesData.totals.removed)}`),
                      ),
                  ),
                ),
            ),
          )
          .child(div().flex_1())
          .when(this.workerTab === "report" && Boolean(w.reportText), (e) =>
            e.child(
              actionBtn(
                "dw-copy-report",
                this.copiedReport ? "Copied ✓" : "Copy",
                false,
                (_e, cx) => this.copyModalReport(w.reportText, cx),
              ),
            ),
          )
          .when(this.workerTab === "task" && Boolean(w.taskFile), (e) =>
            e.child(
              actionBtn("dw-open-spec", "Open Spec", false, () =>
                openFileExternal(w.taskFile),
              ),
            ),
          )
          .when(this.workerTab === "files" && Boolean(selectedFile), (e) =>
            e
              .child(modeBtn("net", "Net"))
              .child(modeBtn("latest", "Latest"))
              .when(Boolean(selectedFile?.absPath), (el) =>
                el.child(
                  actionBtn("dw-file-open", "Open", false, () =>
                    openFileExternal(selectedFile.absPath),
                  ),
                ),
              ),
          ),
      )
      // Content Area
      .child(
        div()
          .flex_1()
          .min_h(0)
          .relative()
          .when(this.workerTab === "report", (e) =>
            e
              .child(
                div()
                  .id("dw-report-scroll")
                  .absolute()
                  .inset_0()
                  .overflow_y_scroll()
                  .p(14)
                  .child(
                    w.reportText
                      ? TextView.markdown("dw-report-md", String(w.reportText))
                          .selectable(true)
                          .raw_html(false)
                      : v_flex()
                          .p(16)
                          .gap(4)
                          .rounded(8)
                          .bg(t.surface)
                          .border_1()
                          .border_color(t.border)
                          .child(
                            div()
                              .text_size(12.5)
                              .font_medium()
                              .text_color(t.muted)
                              .child("No report received yet."),
                          )
                          .child(
                            div()
                              .text_size(11.5)
                              .text_color(t.dim)
                              .child(
                                isLiveStatus
                                  ? "This worker is still running; its report will appear here automatically."
                                  : "No summary report was recorded for this run.",
                              ),
                          ),
                  ),
              )
              .child(Scrollbar.vertical("dw-report-scroll").absolute().inset_0()),
          )
          .when(this.workerTab === "task", (e) =>
            e.child(
              v_flex()
                .size_full()
                .min_h(0)
                .when(Boolean(w.taskFile), (bar) =>
                  bar.child(
                    h_flex()
                      .h(28)
                      .flex_none()
                      .px(14)
                      .gap(6)
                      .items_center()
                      .bg(t.surface)
                      .border_b(1)
                      .border_color(t.border)
                      .tooltip(w.taskFile)
                      .child(svg("mods/pi-deck/icons/file-text.svg").size(11).text_color(t.dim))
                      .child(
                        div()
                          .flex_1()
                          .min_w(0)
                          .font_family(monoFont())
                          .text_size(10.5)
                          .text_color(t.muted)
                          .truncate()
                          .child(taskFileBase || w.taskFile),
                      ),
                  ),
                )
                .child(
                  div()
                    .flex_1()
                    .min_h(0)
                    .relative()
                    .child(
                      div()
                        .id("dw-task-scroll")
                        .absolute()
                        .inset_0()
                        .overflow_y_scroll()
                        .p(14)
                        .child(
                          taskMd
                            ? TextView.markdown("dw-task-md", String(taskMd))
                                .selectable(true)
                                .raw_html(false)
                            : div()
                                .text_size(12)
                                .text_color(t.dim)
                                .child("No task specification recorded."),
                        ),
                    )
                    .child(Scrollbar.vertical("dw-task-scroll").absolute().inset_0()),
                ),
            ),
          )
          .when(this.workerTab === "files", (e) => {
            if (filesData.files.length === 0) {
              return e.child(
                v_flex()
                  .size_full()
                  .items_center()
                  .justify_center()
                  .gap(6)
                  .p(24)
                  .child(svg("mods/pi-deck/icons/files.svg").size(26).text_color(t.dim))
                  .child(
                    div()
                      .text_size(13)
                      .font_medium()
                      .text_color(t.muted)
                      .child("No files modified by this worker."),
                  )
                  .when(!w.writable, (el) =>
                    el.child(
                      div()
                        .text_size(11.5)
                        .text_color(t.dim)
                        .child(`This role (${w.role || "worker"}) runs in read-only mode.`),
                    ),
                  ),
              );
            }

            return e.child(
              h_flex()
                .size_full()
                .min_h(0)
                // Left master file list
                .child(
                  v_flex()
                    .w(250)
                    .flex_none()
                    .h_full()
                    .min_h(0)
                    .border_r(1)
                    .border_color(t.border)
                    .bg(t.surface)
                    .child(
                      h_flex()
                        .h(30)
                        .flex_none()
                        .px(10)
                        .gap(6)
                        .items_center()
                        .border_b(1)
                        .border_color(t.border)
                        .child(
                          div()
                            .text_size(10.5)
                            .font_semibold()
                            .text_color(t.muted)
                            .child(`${filesData.totals.files} files`),
                        )
                        .child(div().flex_1())
                        .child(renderDiffStatBar(filesData.totals.added, filesData.totals.removed, t, 5))
                        .child(
                          h_flex()
                            .gap(3)
                            .font_family(monoFont())
                            .text_size(10)
                            .child(div().text_color(t.ansi2).child(`+${formatCompactNum(filesData.totals.added)}`))
                            .child(
                              div()
                                .text_color(filesData.totals.removed > 0 ? t.ansi1 : t.dim)
                                .child(`-${formatCompactNum(filesData.totals.removed)}`),
                            ),
                        ),
                    )
                    .child(
                      div()
                        .flex_1()
                        .min_h(0)
                        .relative()
                        .child(
                          v_flex()
                            .id("dw-files-list")
                            .absolute()
                            .inset_0()
                            .overflow_y_scroll()
                            .p(4)
                            .gap(2)
                            .children(
                              filesData.files.map((file) => {
                                const { dir, name } = splitRelPath(
                                  file.displayLabel || file.relPath || file.basename,
                                );
                                const markCol =
                                  file.mark === "N" ? t.ansi2 : file.mark === "D" ? t.ansi1 : t.ansi3;
                                const active = selectedFile?.key === file.key;
                                return v_flex()
                                  .id(`dw-file-item-${file.key}`)
                                  .w_full()
                                  .flex_none()
                                  .px(6)
                                  .py(5)
                                  .gap(3)
                                  .rounded(5)
                                  .cursor_pointer()
                                  .when(active, (el) => el.bg(t.selected))
                                  .hover((s) => s.bg(t.hover))
                                  .on_click((_ev, cx) => {
                                    this.modalSelectedFileKey = file.key;
                                    this.syncModalSelectedFile();
                                    cx.notify();
                                  })
                                  .child(
                                    h_flex()
                                      .w_full()
                                      .gap(5)
                                      .items_center()
                                      .child(
                                        h_flex()
                                          .size(14)
                                          .flex_none()
                                          .items_center()
                                          .justify_center()
                                          .rounded(3)
                                          .bg(withAlpha(markCol, "22"))
                                          .text_size(9)
                                          .font_semibold()
                                          .text_color(markCol)
                                          .child(file.mark),
                                      )
                                      .child(
                                        div()
                                          .flex_1()
                                          .min_w(0)
                                          .text_size(11.5)
                                          .font_medium()
                                          .text_color(active ? t.foreground : t.muted)
                                          .truncate()
                                          .child(name || file.relPath),
                                      )
                                      .when(file.editCount > 1, (el) =>
                                        el.child(
                                          div()
                                            .flex_none()
                                            .px(4)
                                            .rounded(3)
                                            .bg(t.raised)
                                            .font_family(monoFont())
                                            .text_size(8.5)
                                            .text_color(t.dim)
                                            .child(`×${file.editCount}`),
                                        ),
                                      ),
                                  )
                                  .child(
                                    h_flex()
                                      .w_full()
                                      .pl(19)
                                      .gap(5)
                                      .items_center()
                                      .child(
                                        div()
                                          .flex_1()
                                          .min_w(0)
                                          .text_size(9.5)
                                          .text_color(t.dim)
                                          .truncate()
                                          .child(dir || "./"),
                                      )
                                      .child(renderDiffStatBar(file.added, file.removed, t, 4))
                                      .child(
                                        h_flex()
                                          .flex_none()
                                          .gap(3)
                                          .font_family(monoFont())
                                          .text_size(9.5)
                                          .child(
                                            div()
                                              .text_color(file.added > 0 ? t.ansi2 : t.dim)
                                              .child(`+${formatCompactNum(file.added)}`),
                                          )
                                          .child(
                                            div()
                                              .text_color(file.removed > 0 ? t.ansi1 : t.dim)
                                              .child(`-${formatCompactNum(file.removed)}`),
                                          ),
                                      ),
                                  );
                              }),
                            ),
                        )
                        .child(Scrollbar.vertical("dw-files-list").absolute().inset_0()),
                    ),
                )
                // Right detail diff viewer
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .h_full()
                    .min_h(0)
                    .child(
                      h_flex()
                        .h(30)
                        .flex_none()
                        .px(10)
                        .gap(6)
                        .items_center()
                        .bg(t.raised)
                        .border_b(1)
                        .border_color(t.border)
                        .child(
                          div()
                            .flex_1()
                            .min_w(0)
                            .font_family(monoFont())
                            .text_size(10.5)
                            .text_color(t.muted)
                            .truncate()
                            .child(selectedFile?.relPath || selectedFile?.basename || ""),
                        ),
                    )
                    .child(
                      div()
                        .flex_1()
                        .min_h(0)
                        .relative()
                        .font_family(monoFont())
                        .text_size(size)
                        .when(modalParsed.rows.length > 0, (el) =>
                          el
                            .child(
                              div()
                                .id("dw-file-diff-x")
                                .size_full()
                                .overflow_x_scrollbar()
                                .child(
                                  div()
                                    .w_full()
                                    .min_w(
                                      Math.max(
                                        320,
                                        modalParsed.longest * charWidth(size) + modalGutterW + 24,
                                      ),
                                    )
                                    .h_full()
                                    .child(
                                      v_virtual_list(
                                        "dw-file-diff",
                                        modalParsed.rows.length,
                                        rowHeight(size),
                                        (i) => String(i),
                                        (range) =>
                                          modalParsed.rows
                                            .slice(range.start, range.end)
                                            .map((r) => this.diffRow(r, modalParsed.gutterChars, t, size)),
                                      ).size_full(),
                                    ),
                                ),
                            )
                            .child(
                              Scrollbar.vertical("dw-file-diff")
                                .viewport_from_layout()
                                .absolute()
                                .inset_0(),
                            ),
                        )
                        .when(modalParsed.rows.length === 0, (el) =>
                          el.child(
                            div()
                              .p(14)
                              .text_size(12)
                              .text_color(t.dim)
                              .child("No diff content available for this file."),
                          ),
                        ),
                    ),
                ),
            );
          }),
      );
  }

  renderDiffModal(t) {
    const size = settings().font_size ?? 13;
    const close = () => closeOverlay(props().overlay);
    const parsed = this.modalDiffParsed ?? { rows: [], longest: 0, gutterChars: 4 };
    const gutterW = Math.ceil(parsed.gutterChars * charWidth(size)) + 2;

    const modeBtn = (id, label) => {
      const on = this.diffMode === id;
      return div()
        .id(`dm-mode-${id}`)
        .h(22)
        .px(8)
        .rounded(4)
        .border_1()
        .border_color(on ? t.accent : t.border)
        .bg(on ? withAlpha(t.accent, "22") : t.raised)
        .text_size(11)
        .text_color(on ? t.accent : t.muted)
        .flex()
        .items_center()
        .cursor_pointer()
        .on_click((_e, cx) => {
          this.diffMode = id;
          this.modalDiffParsed = parseUnifiedDiff(
            id === "latest" ? this.diffLatestPatch : this.diffNetPatch,
          );
          cx.notify();
        })
        .child(label);
    };

    return v_flex()
      .id("deck-diff-modal")
      .track_focus(this.modalFocus)
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          cx.stop_propagation();
          close();
        }
      })
      .child(
        h_flex()
          .h(40)
          .flex_none()
          .px(12)
          .gap(8)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .bg(t.surface)
          .child(div().flex_1().min_w(0).text_size(12.5).font_medium().truncate().child(this.diffTitle))
          .child(modeBtn("net", "Net"))
          .child(modeBtn("latest", "Latest"))
          .when(Boolean(this.diffAbsPath), (e) =>
            e.child(
              div()
                .id("dm-open")
                .h(22)
                .px(8)
                .rounded(4)
                .border_1()
                .border_color(t.border)
                .text_size(11)
                .text_color(t.muted)
                .flex()
                .items_center()
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_click(() => {
                  openFileExternal(this.diffAbsPath);
                })
                .child("Open"),
            ),
          )
          .child(
            div()
              .id("dm-close")
              .size(24)
              .rounded(5)
              .flex()
              .items_center()
              .justify_center()
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_click(close)
              .child(svg("mods/pi-deck/icons/x.svg").size(13).text_color(t.muted)),
          ),
      )
      .child(
        div()
          .flex_1()
          .min_h(0)
          .relative()
          .font_family(settings().font_family ?? "JetBrains Mono")
          .text_size(size)
          .when(parsed.rows.length > 0, (e) =>
            e
              .child(
                div()
                  .id("dm-diff-x")
                  .size_full()
                  .overflow_x_scrollbar()
                  .child(
                    div()
                      .w_full()
                      .min_w(Math.max(400, parsed.longest * charWidth(size) + gutterW + 24))
                      .h_full()
                      .child(
                        v_virtual_list(
                          "dm-diff-list",
                          parsed.rows.length,
                          rowHeight(size),
                          (i) => String(i),
                          (range) =>
                            parsed.rows
                              .slice(range.start, range.end)
                              .map((r) => this.diffRow(r, parsed.gutterChars, t, size)),
                        ).size_full(),
                      ),
                  ),
              )
              .child(Scrollbar.vertical("dm-diff-list").viewport_from_layout().absolute().inset_0()),
          )
          .when(parsed.rows.length === 0, (e) =>
            e.child(
              div()
                .p(14)
                .text_size(12)
                .text_color(t.dim)
                .child(this.diffLoading ? "Loading diff…" : "No diff content available."),
            ),
          ),
      );
  }

  renderSectionHeader({ id, open, title, count, right = null, onClick, t }) {
    const stop = (_e, cx) => cx.stop_propagation();
    const safeCount = Number.isFinite(Number(count)) ? Number(count) : 0;
    return h_flex()
      .id(id)
      .h(24)
      .px(4)
      .gap(5)
      .flex_none()
      .items_center()
      .rounded(5)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", stop)
      .on_click(onClick)
      .child(
        svg(
          open
            ? "mods/pi-deck/icons/chevron-down.svg"
            : "mods/pi-deck/icons/chevron-right.svg",
        )
          .size(11)
          .flex_none()
          .text_color(t.dim),
      )
      .child(
        div()
          .text_size(10.5)
          .font_semibold()
          .text_color(t.muted)
          .child(title),
      )
      .child(
        h_flex()
          .h(16)
          .px(5)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(8)
          .bg(t.raised)
          .text_size(10)
          .font_medium()
          .text_color(safeCount > 0 ? t.muted : t.dim)
          .child(String(safeCount)),
      )
      .child(div().flex_1())
      .when(Boolean(right), (el) => el.child(right));
  }

  renderSessionCard(tel, workers, workerCounts, touchedTotals, now, t) {
    const modelName = tel.model?.id || "No model";
    const providerName = tel.model?.provider || "";
    const isCustomModel = Boolean(tel.tierBar?.isCustomModel);
    const thinking = tel.model?.thinking || "";
    const turns = typeof tel.turns === "number" ? tel.turns : 0;
    const costRollup = computeSessionCostRollup(tel.context?.cost, workers, this.subTelemetryMap);
    const totalCostText = formatCost(costRollup.totalCost);
    const mainCostText = formatCost(costRollup.mainCost);
    const subCostText = costRollup.subCount > 0 ? formatCost(costRollup.subCost) : null;
    const costDisplayText = totalCostText ? (subCostText ? `Σ ${totalCostText}` : totalCostText) : null;
    const costTooltip =
      totalCostText && subCostText
        ? `Total ${totalCostText} (Main ${mainCostText ?? "$0.00"} + Sub ${subCostText} · ${costRollup.subCount} ${costRollup.subCount === 1 ? "worker" : "workers"})`
        : totalCostText
          ? `Session cost ${totalCostText}`
          : "";
    const pct =
      typeof tel.context?.percent === "number" && Number.isFinite(tel.context.percent)
        ? Math.max(0, Math.min(100, tel.context.percent))
        : null;
    const tokensText = formatCompactTokens(tel.context?.tokens);
    const winText = formatCompactTokens(tel.context?.contextWindow);
    const remainingText =
      typeof tel.context?.tokens === "number" &&
      Number.isFinite(tel.context.tokens) &&
      typeof tel.context?.contextWindow === "number" &&
      Number.isFinite(tel.context.contextWindow)
        ? `${formatCompactTokens(Math.max(0, tel.context.contextWindow - tel.context.tokens))} left`
        : "";
    const barCol = contextBarColor(pct, t);
    const tierItems = Array.isArray(tel.tierBar?.items) ? tel.tierBar.items : [];
    const configuredRoles = Array.isArray(tel.configuredRoles) ? tel.configuredRoles : [];
    const isWorking = tel.status === "working";
    const railColor = isWorking ? t.working : withAlpha(t.accent, "bb");
    const pathTail = formatPathTail(tel.cwd, 2);
    const freshness = computeTelemetryFreshness(tel.updatedAt, tel.status, now);
    const safeCounts = workerCounts ?? { total: 0, live: 0, blocked: 0 };
    const safeTouched = touchedTotals ?? { files: 0, added: 0, removed: 0 };

    return h_flex()
      .w_full()
      .flex_none()
      .rounded(9)
      .bg(t.surface)
      .border_1()
      .border_color(isWorking ? withAlpha(t.working, "55") : t.border)
      .overflow_hidden()
      .shadow_xs()
      // Left 3px semantic status rail
      .child(div().w(3).flex_none().bg(railColor))
      // Right content
      .child(
        v_flex()
          .relative()
          .flex_1()
          .min_w(0)
          .p(10)
          .gap(8)
          .overflow_hidden()
          .child(renderGradientOverlay(135, withAlpha(isWorking ? t.working : t.accent, "14"), withAlpha(t.surface, "00")))
          // Row 1: Model & Provider + thinking badge
          .child(
            h_flex()
              .w_full()
              .gap(6)
              .items_center()
              .child(
                v_flex()
                  .flex_1()
                  .min_w(0)
                  .gap(1)
                  .when(Boolean(providerName) || isCustomModel, (el) =>
                    el.child(
                      h_flex()
                        .gap(5)
                        .items_center()
                        .min_w(0)
                        .when(Boolean(providerName), (p) =>
                          p.child(
                            div()
                              .min_w(0)
                              .text_size(9.5)
                              .text_color(t.dim)
                              .truncate()
                              .child(providerName),
                          ),
                        )
                        .when(isCustomModel, (p) =>
                          p.child(
                            div()
                              .flex_none()
                              .px(4)
                              .rounded(3)
                              .bg(withAlpha(t.ansi3, "22"))
                              .text_size(9)
                              .font_medium()
                              .text_color(t.ansi3)
                              .child("custom"),
                          ),
                        ),
                    ),
                  )
                  .child(
                    div()
                      .w_full()
                      .min_w(0)
                      .text_size(12.5)
                      .font_semibold()
                      .text_color(t.foreground)
                      .truncate()
                      .child(modelName),
                  ),
              )
              .when(Boolean(thinking), (e) =>
                e.child(
                  div()
                    .flex_none()
                    .px(6)
                    .py(2)
                    .rounded(4)
                    .bg(t.raised)
                    .border_1()
                    .border_color(t.border)
                    .text_size(9.5)
                    .font_medium()
                    .text_color(t.muted)
                    .child(thinking),
                ),
              ),
          )
          // Row 2: Project / Session / Telemetry Freshness
          .when(Boolean(pathTail.name || tel.sessionName || freshness.label), (e) =>
            e.child(
              h_flex()
                .w_full()
                .gap(5)
                .items_center()
                .when(Boolean(pathTail.name), (el) =>
                  el.child(
                    h_flex()
                      .min_w(0)
                      .gap(3.5)
                      .items_center()
                      .tooltip(tel.cwd || pathTail.fullPath)
                      .child(svg("mods/pi-deck/icons/folder.svg").size(10.5).flex_none().text_color(t.dim))
                      .child(
                        div()
                          .min_w(0)
                          .text_size(10.5)
                          .text_color(t.muted)
                          .truncate()
                          .child(pathTail.name),
                      ),
                  ),
                )
                .when(Boolean(tel.sessionName), (el) =>
                  el.child(
                    div()
                      .min_w(0)
                      .text_size(10.5)
                      .text_color(t.dim)
                      .truncate()
                      .tooltip(tel.sessionId ? `${tel.sessionName} (${tel.sessionId})` : tel.sessionName)
                      .child(pathTail.name ? `· ${tel.sessionName}` : tel.sessionName),
                  ),
                )
                .child(div().flex_1())
                .when(freshness.stale, (el) =>
                  el.child(
                    h_flex()
                      .h(16)
                      .px(5)
                      .flex_none()
                      .items_center()
                      .rounded(4)
                      .bg(withAlpha(t.ansi3, "28"))
                      .text_color(t.ansi3)
                      .text_size(9.5)
                      .font_semibold()
                      .tooltip("Telemetry has not updated while session reports working")
                      .child(`stale · ${freshness.label}`),
                  ),
                )
                .when(!freshness.stale && Boolean(freshness.label), (el) =>
                  el.child(
                    h_flex()
                      .flex_none()
                      .gap(3)
                      .items_center()
                      .child(svg("mods/pi-deck/icons/clock.svg").size(9.5).text_color(t.dim))
                      .child(
                        div()
                          .font_family(monoFont())
                          .text_size(9.5)
                          .text_color(t.dim)
                          .child(freshness.label),
                      ),
                  ),
                ),
            ),
          )
          // Row 3: Visual Telemetry Core (Donut Ring + Metrics + Downstream Roll-up + Threshold Bar)
          .child(
            v_flex()
              .w_full()
              .gap(6)
              .child(
                h_flex()
                  .w_full()
                  .gap(10)
                  .items_center()
                  .child(
                    renderContextRing(
                      pct,
                      42,
                      4,
                      barCol,
                      t.raised,
                      pct !== null ? `${Math.round(pct)}%` : "—",
                      10,
                      t,
                    ),
                  )
                  .child(
                    v_flex()
                      .flex_1()
                      .min_w(0)
                      .gap(5)
                      // Tokens line
                      .child(
                        h_flex()
                          .w_full()
                          .gap(5)
                          .items_center()
                          .child(
                            div()
                              .min_w(0)
                              .font_family(monoFont())
                              .text_size(10.5)
                              .font_medium()
                              .text_color(t.foreground)
                              .truncate()
                              .child(`${tel.context?.estimated ? "~" : ""}${tokensText} / ${winText}`),
                          )
                          .child(div().flex_1())
                          .when(Boolean(remainingText), (el) =>
                            el.child(
                              div()
                                .flex_none()
                                .font_family(monoFont())
                                .text_size(9.5)
                                .text_color(t.dim)
                                .child(remainingText),
                            ),
                          ),
                      )
                      // Stats & downstream roll-up line
                      .child(
                        h_flex()
                          .w_full()
                          .gap(5)
                          .items_center()
                          .flex_wrap()
                          .child(
                            h_flex()
                              .h(16)
                              .px(4.5)
                              .flex_none()
                              .items_center()
                              .rounded(4)
                              .bg(t.raised)
                              .font_family(monoFont())
                              .text_size(9.5)
                              .text_color(t.muted)
                              .child(`${turns}t`),
                          )
                          .when(Boolean(costDisplayText), (el) =>
                            el.child(
                              div()
                                .id("deck-session-cost")
                                .flex_none()
                                .font_family(monoFont())
                                .text_size(9.5)
                                .text_color(subCostText ? t.foreground : t.muted)
                                .when(Boolean(costTooltip), (c) => c.tooltip(costTooltip))
                                .child(costDisplayText),
                            ),
                          )
                          .child(div().flex_1())
                          .when(safeCounts.total > 0, (el) => {
                            const subCol =
                              safeCounts.blocked > 0
                                ? t.blocked
                                : safeCounts.live > 0
                                  ? t.working
                                  : t.muted;
                            return el.child(
                              h_flex()
                                .h(16)
                                .px(4.5)
                                .flex_none()
                                .items_center()
                                .rounded(4)
                                .bg(withAlpha(subCol, "20"))
                                .text_size(9.5)
                                .font_medium()
                                .text_color(subCol)
                                .child(
                                  safeCounts.live > 0
                                    ? `${safeCounts.live} live`
                                    : `${safeCounts.total} sub`,
                                ),
                            );
                          })
                          .when(safeTouched.files > 0, (el) =>
                            el.child(
                              h_flex()
                                .h(16)
                                .px(4.5)
                                .gap(3)
                                .flex_none()
                                .items_center()
                                .rounded(4)
                                .bg(t.raised)
                                .font_family(monoFont())
                                .text_size(9.5)
                                .child(
                                  div()
                                    .text_color(safeTouched.added > 0 ? t.ansi2 : t.dim)
                                    .child(`+${formatCompactNum(safeTouched.added)}`),
                                )
                                .child(
                                  div()
                                    .text_color(safeTouched.removed > 0 ? t.ansi1 : t.dim)
                                    .child(`-${formatCompactNum(safeTouched.removed)}`),
                                ),
                            ),
                          ),
                      ),
                  ),
              )
              // Main vs Sub Cost Breakdown Bar (replaces redundant linear context bar; donut ring stays above)
              .when(
                costRollup.subCount > 0 &&
                  typeof costRollup.totalCost === "number" &&
                  costRollup.totalCost > 0,
                (el) => {
                  const mainShare = ((costRollup.mainCost ?? 0) / costRollup.totalCost) * 100;
                  const subShare = (costRollup.subCost / costRollup.totalCost) * 100;
                  const mainPct = Math.max(0, Math.min(100, mainShare));
                  const subPct = Math.max(0, Math.min(100 - mainPct, subShare));
                  return el.child(
                    v_flex()
                      .w_full()
                      .gap(3.5)
                      .child(
                        h_flex()
                          .w_full()
                          .h(5)
                          .rounded(2.5)
                          .bg(t.raised)
                          .overflow_hidden()
                          .gap(1)
                          .when(mainPct > 0, (b) =>
                            b.child(div().h_full().w(`${Math.max(2, mainPct).toFixed(1)}%`).bg(t.accent)),
                          )
                          .when(subPct > 0, (b) =>
                            b.child(div().h_full().w(`${Math.max(2, subPct).toFixed(1)}%`).bg(t.ansi5)),
                          ),
                      )
                      .child(
                        h_flex()
                          .w_full()
                          .gap(6)
                          .items_center()
                          .tooltip(costTooltip)
                          .child(
                            h_flex()
                              .gap(3)
                              .items_center()
                              .child(div().size(5).rounded_full().bg(t.accent))
                              .child(
                                div()
                                  .font_family(monoFont())
                                  .text_size(9)
                                  .text_color(t.dim)
                                  .child(`main ${mainCostText ?? "$0.00"}`),
                              ),
                          )
                          .child(div().flex_1())
                          .child(
                            h_flex()
                              .gap(3)
                              .items_center()
                              .child(div().size(5).rounded_full().bg(t.ansi5))
                              .child(
                                div()
                                  .font_family(monoFont())
                                  .text_size(9)
                                  .text_color(t.dim)
                                  .child(`sub ${subCostText} (${costRollup.subCount})`),
                              ),
                          ),
                      ),
                  );
                },
              ),
          )
          // Row 4: Configured Role Color Legend
          .when(configuredRoles.length > 0, (e) =>
            e.child(
              h_flex()
                .w_full()
                .gap(6)
                .items_center()
                .flex_wrap()
                .child(
                  div()
                    .text_size(9)
                    .font_semibold()
                    .text_color(t.dim)
                    .child("ROLES"),
                )
                .children(
                  configuredRoles.map((roleItem) => {
                    const roleId = typeof roleItem === "string" ? roleItem : roleItem?.roleId || roleItem?.id || "";
                    const rv = roleVisual(roleId);
                    const dotCol = t[rv.colorKey] ?? t.muted;
                    return h_flex()
                      .gap(3)
                      .items_center()
                      .flex_none()
                      .child(div().size(6).rounded_full().bg(dotCol))
                      .child(
                        div()
                          .text_size(9.5)
                          .text_color(t.muted)
                          .child(rv.short),
                      );
                  }),
                ),
            ),
          )
          // Row 5: Segmented Control Tier Bar (all items)
          .when(tierItems.length > 0, (e) =>
            e.child(
              h_flex()
                .w_full()
                .p(2)
                .gap(2)
                .rounded(7)
                .bg(t.raised)
                .border_1()
                .border_color(t.border)
                .when(tierItems.length > 4, (row) => row.flex_wrap())
                .children(
                  tierItems.map((item) => {
                    const active = Boolean(item.active);
                    const busy = this.tierBusyCmd === item.cmdName;
                    const tip = [
                      item.description,
                      `${item.provider}/${item.model} (${item.thinking})`,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return div()
                      .id(`deck-tier-${item.cmdName}`)
                      .flex_1()
                      .min_w(0)
                      .h(22)
                      .px(tierItems.length > 4 ? 3 : 4)
                      .rounded(5)
                      .text_size(11)
                      .flex()
                      .items_center()
                      .justify_center()
                      .cursor_pointer()
                      .when(active, (btn) =>
                        btn
                          .bg(withAlpha(t.accent, "24"))
                          .border_1()
                          .border_color(withAlpha(t.accent, "88"))
                          .text_color(t.accent)
                          .font_semibold()
                          .hover((s) => s.bg(withAlpha(t.accent, "30"))),
                      )
                      .when(!active, (btn) =>
                        btn
                          .text_color(t.muted)
                          .hover((s) => s.bg(t.hover).text_color(t.foreground)),
                      )
                      .tooltip(tip)
                      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                      .on_click((_e, cx) => this.selectTier(item.cmdName, cx))
                      .child(
                        busy
                          ? svg("mods/pi-deck/icons/spinner.svg").size(10).text_color(t.accent).spin(900)
                          : div().min_w(0).truncate().child(`/${item.cmdName}`),
                      );
                  }),
                ),
            ),
          ),
      );
  }

  renderHarnessTimeline(workers, now, t) {
    if (!Array.isArray(workers) || workers.length < 2) return null;
    const recentWorkers = [...workers]
      .filter((w) => w && typeof w.startedAt === "number" && Number.isFinite(w.startedAt) && w.startedAt > 0)
      .sort((a, b) => a.startedAt - b.startedAt)
      .slice(-6);
    if (recentWorkers.length < 2) return null;
    const timeline = buildWorkerTimeline(recentWorkers, now);
    if (timeline.items.length < 2) return null;
    // Display newest-first to align with the Settled list order below
    const items = [...timeline.items].reverse();
    const workerById = new Map();
    for (const w of recentWorkers) {
      const id = w.id || w.address || w.termName;
      if (id) workerById.set(id, w);
    }

    return v_flex()
      .w_full()
      .flex_none()
      .rounded(7)
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .p(6)
      .gap(4)
      .child(
        h_flex()
          .w_full()
          .items_center()
          .child(
            div()
              .text_size(9.5)
              .font_semibold()
              .text_color(t.dim)
              .child("TIMELINE"),
          )
          .child(div().flex_1())
          .child(
            div()
              .font_family(monoFont())
              .text_size(9.5)
              .text_color(t.dim)
              .child(formatDuration(timeline.spanMs)),
          ),
      )
      .children(
        items.map((item) => {
          const rv = roleVisual(item.role);
          const roleCol = t[rv.colorKey] ?? t.accent;
          const barCol =
            item.status === "working"
              ? t.working
              : item.status === "blocked"
                ? t.blocked
                : item.status === "error"
                  ? t.ansi1
                  : item.status === "timeout" || item.status === "aborted"
                    ? t.ansi3
                    : roleCol;
          const workerObj = workerById.get(item.id) ?? null;
          const shortLabel = item.address
            ? `${item.address}${workerObj?.reused ? "*" : ""}`
            : rv.short;
          return h_flex()
            .id(`deck-tl-${item.id}`)
            .w_full()
            .h(12)
            .gap(5)
            .items_center()
            .cursor_pointer()
            .tooltip(
              `${item.termName} (${item.role})${item.address ? ` · ${item.address}` : ""}${workerObj?.reused ? " · reused" : ""} · ${formatDuration(item.durationMs)} · ${item.status}`,
            )
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => {
              if (workerObj) this.openWorkerDossier(workerObj, workers, this.currentTelemetry()?.touched ?? null);
            })
            .child(
              div()
                .w(36)
                .flex_none()
                .font_family(monoFont())
                .text_size(9)
                .text_color(roleCol)
                .truncate()
                .child(shortLabel),
            )
            .child(
              div()
                .relative()
                .flex_1()
                .h(6)
                .rounded(3)
                .bg(t.raised)
                .overflow_hidden()
                .child(
                  div()
                    .absolute()
                    .top(0)
                    .bottom(0)
                    .left(`${item.leftPct.toFixed(1)}%`)
                    .w(`${item.widthPct.toFixed(1)}%`)
                    .rounded(3)
                    .bg(barCol),
                ),
            );
        }),
      );
  }

  renderLiveWorkerCard(w, allWorkers, mainTouched, t) {
    const rv = roleVisual(w.role);
    const roleCol = t[rv.colorKey] ?? t.accent;
    const isBlocked = w.status === "blocked";
    const elapsedMs =
      typeof w.durationMs === "number"
        ? w.durationMs
        : Math.max(0, Date.now() - (w.startedAt ?? Date.now()));
    const confirmingKill = this.confirmKillAddr === w.address;
    const ctxPct =
      typeof w.subContextPercent === "number" && Number.isFinite(w.subContextPercent)
        ? Math.max(0, Math.min(100, w.subContextPercent))
        : null;
    const ctxCol = contextBarColor(ctxPct, t);
    const touchedCount = w.subTouchedTotals?.files ?? 0;

    const statusIcon = isBlocked
      ? div().w(12).flex_none().text_size(11).text_color(t.blocked).child("▲")
      : svg("mods/pi-deck/icons/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);

    const btnKey = w.id || w.address || w.termName;
    const cardBtn = (id, label, danger, onClick) =>
      div()
        .id(id)
        .h(20)
        .px(6)
        .rounded(4)
        .border_1()
        .border_color(danger ? t.ansi1 : t.border)
        .bg(danger ? withAlpha(t.ansi1, "24") : t.raised)
        .text_size(10)
        .text_color(danger ? t.ansi1 : t.muted)
        .flex()
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(danger ? withAlpha(t.ansi1, "36") : t.hover).text_color(danger ? t.ansi1 : t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onClick(cx);
        })
        .child(label);

    return h_flex()
      .id(`deck-worker-${btnKey}`)
      .w_full()
      .flex_none()
      .rounded(8)
      .bg(t.surface)
      .border_1()
      .border_color(isBlocked ? withAlpha(t.blocked, "66") : withAlpha(t.working, "55"))
      .overflow_hidden()
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.openWorkerDossier(w, allWorkers, mainTouched))
      .child(div().w(2.5).flex_none().bg(isBlocked ? t.blocked : t.working))
      .child(
        v_flex()
          .relative()
          .flex_1()
          .min_w(0)
          .px(8)
          .py(6)
          .gap(4)
          .overflow_hidden()
          .child(renderGradientOverlay(135, withAlpha(isBlocked ? t.blocked : t.working, "14"), withAlpha(t.surface, "00")))
          .child(
            h_flex()
              .w_full()
              .gap(5)
              .items_center()
              .child(statusIcon)
              .child(
                h_flex()
                  .h(16)
                  .px(5)
                  .flex_none()
                  .items_center()
                  .rounded(4)
                  .bg(withAlpha(roleCol, "22"))
                  .text_size(9.5)
                  .font_medium()
                  .text_color(roleCol)
                  .child(`${rv.glyph} ${rv.short}`),
              )
              .child(
                div()
                  .flex_none()
                  .px(3.5)
                  .rounded(3)
                  .bg(w.writable ? withAlpha(t.ansi2, "1c") : t.raised)
                  .text_size(8.5)
                  .font_semibold()
                  .text_color(w.writable ? t.ansi2 : t.dim)
                  .child(w.writable ? "R/W" : "R/O"),
              )
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(11.5)
                  .font_medium()
                  .text_color(t.foreground)
                  .truncate()
                  .child(w.termName || w.role),
              )
              .child(
                div()
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(10)
                  .text_color(isBlocked ? t.blocked : t.working)
                  .child(formatDuration(elapsedMs)),
              ),
          )
          // Visual metrics row
          .child(
            h_flex()
              .pl(17)
              .gap(5)
              .items_center()
              .min_w(0)
              .when(w.turn > 0, (el) =>
                el
                  .child(renderTurnPips(w.turn, w.maxTurnsHint, roleCol, t) ?? div())
                  .child(
                    div()
                      .flex_none()
                      .font_family(monoFont())
                      .text_size(9.5)
                      .text_color(t.muted)
                      .child(`t${w.turn}${w.maxTurnsHint ? `/${w.maxTurnsHint}` : ""}`),
                  ),
              )
              .when(ctxPct !== null, (el) =>
                el.child(
                  h_flex()
                    .flex_none()
                    .gap(3)
                    .items_center()
                    .child(
                      div()
                        .w(36)
                        .h(4)
                        .rounded(2)
                        .bg(t.raised)
                        .overflow_hidden()
                        .when(ctxPct > 0, (bar) =>
                          bar.child(
                            div()
                              .h_full()
                              .w(`${Math.max(4, ctxPct)}%`)
                              .rounded(2)
                              .bg(ctxCol),
                          ),
                        ),
                    )
                    .child(
                      div()
                        .font_family(monoFont())
                        .text_size(9.5)
                        .text_color(t.dim)
                        .child(`${Math.round(ctxPct)}%`),
                    ),
                ),
              )
              .when(touchedCount > 0, (el) =>
                el.child(
                  h_flex()
                    .flex_none()
                    .gap(2)
                    .px(3.5)
                    .rounded(3)
                    .bg(t.raised)
                    .items_center()
                    .child(svg("mods/pi-deck/icons/files.svg").size(9).text_color(t.muted))
                    .child(
                      div()
                        .font_family(monoFont())
                        .text_size(9.5)
                        .text_color(t.muted)
                        .child(String(touchedCount)),
                    ),
                ),
              )
              .when(Boolean(w.subModel), (el) =>
                el.child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .text_size(9.5)
                    .text_color(t.dim)
                    .truncate()
                    .child(w.subModel),
                ),
              ),
          )
          .when(Boolean(w.taskPreview), (e) =>
            e.child(
              div()
                .pl(17)
                .text_size(10.5)
                .text_color(t.muted)
                .truncate()
                .child(w.taskPreview),
            ),
          )
          .when(Boolean(w.isLive && w.address), (e) =>
            e.child(
              h_flex()
                .pl(17)
                .pt(1)
                .gap(4)
                .items_center()
                .child(
                  cardBtn(`dw-f-${btnKey}`, "Focus", false, () =>
                    run("agent.focus", { terminal: w.address }),
                  ),
                )
                .child(
                  cardBtn(`dw-p-${btnKey}`, "Peek", false, () =>
                    run("terminal.peek", { terminal: w.address }),
                  ),
                )
                .child(
                  cardBtn(
                    `dw-k-${btnKey}`,
                    confirmingKill ? "Kill?" : "Kill",
                    confirmingKill,
                    (cx) => this.killWorker(w.address, cx),
                  ),
                ),
            ),
          ),
      );
  }

  renderSettledWorkerRow(w, allWorkers, mainTouched, t) {
    const rv = roleVisual(w.role);
    const roleCol = t[rv.colorKey] ?? t.muted;
    const isOk = w.status === "completed" || w.status === "done";
    const outcomeIcon = isOk ? "mods/pi-deck/icons/check.svg" : "mods/pi-deck/icons/x.svg";
    const outcomeCol = isOk ? t.ansi2 : w.status === "error" ? t.ansi1 : t.ansi3;
    const durationText =
      w.status === "timeout"
        ? "timeout"
        : w.status === "aborted"
          ? "aborted"
          : formatDuration(w.durationMs);
    const termDistinct =
      Boolean(w.termName) &&
      w.termName.toLowerCase() !== rv.short.toLowerCase() &&
      w.termName.toLowerCase() !== String(w.role ?? "").toLowerCase();
    const rowSummary =
      (w.taskPreview && w.taskPreview !== w.role ? w.taskPreview : "") ||
      (termDistinct ? w.termName : "") ||
      w.address ||
      w.termName ||
      w.role ||
      "worker";
    const touchedCount = w.subTouchedTotals?.files ?? 0;
    const costText = formatCost(w.subCost);
    const rowTip = [w.termName || w.role, w.address, costText, w.taskPreview].filter(Boolean).join(" · ");

    return h_flex()
      .id(`deck-settled-${w.id || w.address || w.termName}`)
      .h(24)
      .px(5)
      .gap(5)
      .flex_none()
      .items_center()
      .rounded(5)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .when(Boolean(rowTip), (e) => e.tooltip(rowTip))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.openWorkerDossier(w, allWorkers, mainTouched))
      .child(svg(outcomeIcon).size(10.5).flex_none().text_color(outcomeCol))
      .child(
        h_flex()
          .h(15)
          .px(4)
          .flex_none()
          .items_center()
          .rounded(3)
          .bg(withAlpha(roleCol, "1c"))
          .text_size(9.5)
          .font_medium()
          .text_color(roleCol)
          .child(rv.short),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .text_size(11)
          .text_color(t.muted)
          .truncate()
          .child(rowSummary),
      )
      .when(touchedCount > 0, (e) =>
        e.child(
          h_flex()
            .flex_none()
            .gap(2)
            .px(3.5)
            .h(15)
            .rounded(3)
            .bg(t.raised)
            .items_center()
            .child(svg("mods/pi-deck/icons/files.svg").size(9.5).text_color(t.dim))
            .child(
              div()
                .font_family(monoFont())
                .text_size(9.5)
                .text_color(t.muted)
                .child(String(touchedCount)),
            ),
        ),
      )
      .when(Boolean(costText), (e) =>
        e.child(
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(9.5)
            .text_color(t.dim)
            .child(costText),
        ),
      )
      .when(Boolean(w.isLive), (e) =>
        e.child(
          div()
            .size(5)
            .flex_none()
            .rounded_full()
            .bg(t.accent)
            .tooltip("Pane still open"),
        ),
      )
      .child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(10)
          .text_color(t.dim)
          .child(durationText),
      );
  }

  renderTouchedFileRow(file, currentTurn, t) {
    const isHot = currentTurn > 0 && file.lastTurn >= currentTurn;
    const { dir, name } = splitRelPath(file.displayLabel || file.relPath || file.basename);
    const markColor = file.mark === "N" ? t.ansi2 : file.mark === "D" ? t.ansi1 : t.ansi3;
    const selected = this.selectedDiffKey === file.key;
    const workerCol = file.workerRole ? (t[roleVisual(file.workerRole).colorKey] ?? t.accent) : t.accent;
    const workerTip = file.byWorker
      ? `Modified by ${file.workerRole || "sub-agent"}${
          file.workerName && file.workerName !== file.workerRole ? ` (${file.workerName})` : ""
        }`
      : "";

    return h_flex()
      .id(`deck-file-${file.key}`)
      .h(26)
      .flex_none()
      .px(5)
      .gap(4)
      .items_center()
      .rounded(5)
      .cursor_pointer()
      .when(selected, (e) => e.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .when(Boolean(file.absPath), (e) => e.drag_paths([file.absPath]))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => this.selectFileDiff(file, cx))
      .child(
        div()
          .w(2.5)
          .h(14)
          .rounded(2)
          .flex_none()
          .when(isHot, (e) => e.bg(t.accent)),
      )
      .child(
        h_flex()
          .size(15)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(3)
          .bg(withAlpha(markColor, "22"))
          .text_size(9.5)
          .font_semibold()
          .text_color(markColor)
          .child(file.mark),
      )
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .when(Boolean(dir), (el) =>
            el
              .child(div().min_w(0).text_size(11).text_color(t.dim).truncate().child(dir))
              .child(
                div()
                  .flex_none()
                  .max_w("75%")
                  .min_w(0)
                  .text_size(12)
                  .text_color(isHot ? t.foreground : t.muted)
                  .truncate()
                  .child(name),
              ),
          )
          .when(!dir, (el) =>
            el.child(
              div()
                .flex_1()
                .min_w(0)
                .text_size(12)
                .text_color(isHot ? t.foreground : t.muted)
                .truncate()
                .child(name),
            ),
          ),
      )
      .when(file.editCount > 1, (e) =>
        e.child(
          div()
            .flex_none()
            .px(3.5)
            .rounded(3)
            .bg(t.raised)
            .font_family(monoFont())
            .text_size(9)
            .text_color(t.dim)
            .child(`×${file.editCount}`),
        ),
      )
      .when(Boolean(file.byWorker), (e) =>
        e.child(
          div()
            .flex_none()
            .text_size(10)
            .text_color(workerCol)
            .tooltip(workerTip)
            .child("◆"),
        ),
      )
      .child(renderDiffStatBar(file.added, file.removed, t, 4))
      .child(
        h_flex()
          .flex_none()
          .gap(3)
          .font_family(monoFont())
          .text_size(10)
          .child(div().text_color(file.added > 0 ? t.ansi2 : t.dim).child(file.added > 0 ? `+${formatCompactNum(file.added)}` : "—"))
          .child(div().text_color(file.removed > 0 ? t.ansi1 : t.dim).child(file.removed > 0 ? `-${formatCompactNum(file.removed)}` : "—")),
      );
  }

  renderInlineDiff(t) {
    const size = settings().font_size ?? 13;
    const parsed = this.diffParsed;
    const gutterW = Math.ceil(parsed.gutterChars * charWidth(size)) + 2;
    const modePill = (id, label) => {
      const on = this.diffMode === id;
      return div()
        .id(`deck-diff-mode-${id}`)
        .h(20)
        .px(6)
        .rounded(4)
        .border_1()
        .border_color(on ? t.accent : t.border)
        .bg(on ? withAlpha(t.accent, "22") : t.raised)
        .text_size(10)
        .text_color(on ? t.accent : t.muted)
        .flex()
        .items_center()
        .cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          this.diffMode = id;
          this.rebuildInlineDiff();
          cx.notify();
        })
        .child(label);
    };
    const smallBtn = (id, label, onClick) =>
      div()
        .id(id)
        .h(20)
        .px(6)
        .rounded(4)
        .border_1()
        .border_color(t.border)
        .text_size(10)
        .text_color(t.muted)
        .flex()
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(onClick)
        .child(label);

    return v_flex()
      .flex_1()
      .min_h(120)
      .border_t(1)
      .border_color(t.border)
      .child(
        h_flex()
          .h(28)
          .flex_none()
          .px(8)
          .gap(5)
          .items_center()
          .bg(t.raised)
          .border_b(1)
          .border_color(t.border)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .text_size(11)
              .text_color(t.muted)
              .truncate()
              .child(this.selectedDiffTitle),
          )
          .child(modePill("net", "Net"))
          .child(modePill("latest", "Latest"))
          .child(smallBtn("deck-diff-expand", "Expand", () => this.expandDiffModal()))
          .when(Boolean(this.selectedDiffAbsPath), (e) =>
            e.child(smallBtn("deck-diff-open", "Open", () => openFileExternal(this.selectedDiffAbsPath))),
          )
          .child(
            div()
              .id("deck-diff-close")
              .size(20)
              .rounded(4)
              .flex()
              .items_center()
              .justify_center()
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => {
                this.selectedDiffKey = null;
                this.diffParsed = { rows: [], longest: 0, gutterChars: 4 };
                cx.notify();
              })
              .child(svg("mods/pi-deck/icons/x.svg").size(12).text_color(t.dim)),
          ),
      )
      .child(
        div()
          .flex_1()
          .min_h(0)
          .relative()
          .font_family(settings().font_family ?? "JetBrains Mono")
          .text_size(Math.max(10.5, size - 1))
          .when(parsed.rows.length > 0, (e) =>
            e
              .child(
                div()
                  .id("deck-diff-x")
                  .size_full()
                  .overflow_x_scrollbar()
                  .child(
                    div()
                      .w_full()
                      .min_w(Math.max(280, parsed.longest * charWidth(size) + gutterW + 20))
                      .h_full()
                      .child(
                        v_virtual_list(
                          "deck-diff",
                          parsed.rows.length,
                          rowHeight(size),
                          (i) => String(i),
                          (range) =>
                            parsed.rows
                              .slice(range.start, range.end)
                              .map((r) => this.diffRow(r, parsed.gutterChars, t, size)),
                        ).size_full(),
                      ),
                  ),
              )
              .child(Scrollbar.vertical("deck-diff").viewport_from_layout().absolute().inset_0()),
          )
          .when(parsed.rows.length === 0, (e) =>
            e.child(div().p(10).text_size(11.5).text_color(t.dim).child("No text diff available.")),
          ),
      );
  }

  renderAgentsSection(agentData, targetId, nonPiAddr, sortMode, now, t) {
    const { ordered, groups, summary } = agentData;
    const isOpen = !this.folds.agents;
    const byPriority = sortMode !== "grouped";
    const stop = (_e, cx) => cx.stop_propagation();
    const showGroupHeaders =
      groups.length > 1 ||
      (!byPriority && groups.length > 0) ||
      (groups.length === 1 && groups[0].members.length > 3);

    const visualRows = ordered.length + (showGroupHeaders ? groups.length : 0);
    const shouldScroll = visualRows > 5;
    const activeBoundAddr = nonPiAddr || targetId || null;
    const isManualPin = Boolean(!nonPiAddr && targetId && this.pinnedId && targetId === this.pinnedId);

    const renderRow = (item) => {
      const a = item.agent;
      const isSelected = isManualPin
        ? a.address === targetId
        : Boolean(a.focused || (activeBoundAddr && a.address === activeBoundAddr));
      const full = byPriority || a.pinned;
      const title = full ? item.spaceName || item.label : item.detail ?? item.label;
      const subtitle = full && item.detail && item.detail !== title ? item.detail : null;
      const agentTel = item.isPi ? this.telemetryMap[a.address] ?? null : null;
      const agentModel = agentTel?.model?.id || "";
      const pic = appIcon(a.program, 14, t, item.effectiveStatus === "idle" && !isSelected);
      const changedAt = this.agentChanged[a.address]?.at ?? now;
      const ageText = formatAgeShort(now - changedAt);
      const isHovered = this.hoveredAgent === a.address;
      const subBadgeText =
        item.activeChildCount > 0
          ? `${item.activeChildCount} live`
          : `${item.liveChildCount} sub`;
      const subColor = t[item.topChildStatus] ?? t.dim;
      const compactBlocked = item.liveChildCount > 0 || Boolean(item.machine);

      return h_flex()
        .id(`deck-agent-${a.address}`)
        .h(28)
        .px(5)
        .gap(5)
        .flex_none()
        .items_center()
        .rounded(6)
        .when(isSelected, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .cursor_pointer()
        .tooltip([item.spaceName, item.detail, agentModel, item.machine, a.address].filter(Boolean).join(" · "))
        .on_hover((over, cx) => {
          if (over) this.hoveredAgent = a.address;
          else if (this.hoveredAgent === a.address) this.hoveredAgent = null;
          cx.notify();
        })
        .on_mouse_down("left", stop)
        .on_click(() => {
          this.pinnedId = null;
          if (a.pane) run("pane.focus", { pane: a.pane });
          else run("agent.focus", { terminal: a.address });
        })
        .child(
          div()
            .w(2.5)
            .h(14)
            .rounded(2)
            .flex_none()
            .when(isSelected, (el) => el.bg(t.accent)),
        )
        .when(Boolean(pic), (el) => el.child(pic))
        .child(
          h_flex()
            .flex_none()
            .h(15)
            .px(3.5)
            .items_center()
            .rounded(3)
            .bg(isSelected ? withAlpha(t.accent, "22") : t.raised)
            .font_family(monoFont())
            .text_size(9)
            .text_color(isSelected ? t.accent : t.dim)
            .child(a.address),
        )
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .items_center()
            .gap(4)
            .child(
              div()
                .min_w(0)
                .when(Boolean(subtitle), (el) => el.max_w(140))
                .when(!subtitle, (el) => el.flex_1())
                .truncate()
                .text_size(12)
                .when(isSelected, (el) => el.font_medium())
                .text_color(item.effectiveStatus === "idle" && !isSelected ? t.muted : t.foreground)
                .child(title || a.address),
            )
            .when(Boolean(subtitle), (el) =>
              el.child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(11)
                  .text_color(t.dim)
                  .child(`· ${subtitle}`),
              ),
            ),
        )
        .when(Boolean(item.machine), (el) =>
          el.child(
            div()
              .flex_none()
              .text_size(9.5)
              .text_color(t.dim)
              .child(item.machine),
          ),
        )
        .when(item.liveChildCount > 0, (el) =>
          el.child(
            div()
              .flex_none()
              .h(15)
              .px(4)
              .rounded(4)
              .flex()
              .items_center()
              .bg(withAlpha(subColor, "20"))
              .text_size(9.5)
              .font_medium()
              .text_color(subColor)
              .child(subBadgeText),
          ),
        )
        .when(isHovered, (el) =>
          el.child(
            div()
              .id(`deck-agent-pin-${a.address}`)
              .p(2)
              .rounded(4)
              .flex_none()
              .text_color(a.pinned ? t.accent : t.dim)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(a.pinned ? "Unpin" : "Pin to the top")
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                this.toggleAgentPin(a, cx);
              })
              .child(
                svg(`mods/pi-deck/icons/${a.pinned ? "pin-off" : "pin"}.svg`).size(12),
              ),
          ),
        )
        .when(!isHovered, (el) =>
          el.child(
            div()
              .flex_none()
              .text_size(10.5)
              .text_color(t.dim)
              .child(ageText),
          ),
        )
        .child(agentStatusMark(item.effectiveStatus, t, compactBlocked));
    };

    const listChildren = [];
    for (const group of groups) {
      if (showGroupHeaders) {
        listChildren.push(
          h_flex()
            .h(20)
            .px(6)
            .gap(5)
            .flex_none()
            .items_center()
            .text_size(10)
            .font_medium()
            .text_color(group.state === "blocked" ? t.blocked : group.state === "working" ? t.working : t.dim)
            .child(div().truncate().child(group.label))
            .child(div().text_color(t.dim).child(String(group.members.length))),
        );
      }
      for (const item of group.members) {
        listChildren.push(renderRow(item));
      }
    }

    const agentsRight =
      summary.blocked > 0
        ? h_flex()
            .h(16)
            .px(5)
            .flex_none()
            .items_center()
            .rounded(4)
            .bg(withAlpha(t.blocked, "28"))
            .text_size(9.5)
            .font_semibold()
            .text_color(t.blocked)
            .child(`${summary.blocked} need you`)
        : summary.working > 0
          ? div()
              .text_size(10)
              .font_medium()
              .text_color(t.working)
              .child(`${summary.working} working`)
          : null;

    return v_flex()
      .w_full()
      .flex_none()
      .gap(4)
      .child(
        this.renderSectionHeader({
          id: "deck-agents-header",
          open: isOpen,
          title: "AGENTS",
          count: summary.total,
          right: agentsRight,
          onClick: (_e, cx) => this.toggleFold("agents", cx),
          t,
        }),
      )
      .when(isOpen && summary.total === 0, (el) =>
        el.child(
          div()
            .px(8)
            .py(6)
            .rounded(6)
            .bg(t.surface)
            .border_1()
            .border_color(t.border)
            .text_size(11)
            .text_color(t.dim)
            .child("No active agents."),
        ),
      )
      .when(isOpen && summary.total > 0, (el) =>
        el.child(
          div()
            .w_full()
            .flex_none()
            .relative()
            .child(
              v_flex()
                .id("deck-agents-list")
                .w_full()
                .gap(1)
                .when(shouldScroll, (list) => list.max_h(168).overflow_y_scroll())
                .children(listChildren),
            )
            .when(shouldScroll, (wrap) =>
              wrap.child(Scrollbar.vertical("deck-agents-list").absolute().inset_0()),
            ),
        ),
      );
  }

  renderNonPiCard(item, t) {
    const a = item.agent;
    const stop = (_e, cx) => cx.stop_propagation();
    const pic = appIcon(a.program, 16, t);
    const progName = a.program?.name || a.app || "Agent";
    const status = item.effectiveStatus || a.status || "idle";
    const statusCol = statusBadgeColor(status, t);
    const subtitle = item.detail || item.label || "";
    const cwd = a.cwd || "";

    return v_flex()
      .w_full()
      .flex_none()
      .p(10)
      .gap(6)
      .rounded(8)
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .child(
        h_flex()
          .w_full()
          .gap(7)
          .items_center()
          .when(Boolean(pic), (el) => el.child(pic))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .text_size(12.5)
              .font_medium()
              .truncate()
              .child(subtitle && subtitle !== progName ? `${progName} · ${subtitle}` : progName),
          )
          .child(
            div()
              .flex_none()
              .px(5)
              .py(1)
              .rounded(4)
              .bg(withAlpha(statusCol, "22"))
              .text_size(10)
              .font_medium()
              .text_color(statusCol)
              .child(String(status)),
          ),
      )
      .when(Boolean(cwd), (el) =>
        el.child(
          div()
            .text_size(10.5)
            .text_color(t.dim)
            .truncate()
            .child(cwd),
        ),
      )
      .child(
        h_flex()
          .w_full()
          .gap(6)
          .items_center()
          .child(
            div()
              .flex_1()
              .min_w(0)
              .text_size(10.5)
              .text_color(t.muted)
              .truncate()
              .child([item.spaceName, a.address].filter(Boolean).join(" · ")),
          )
          .child(
            div()
              .id(`deck-nonpi-focus-${a.address}`)
              .h(20)
              .px(7)
              .rounded(4)
              .border_1()
              .border_color(t.border)
              .bg(t.raised)
              .text_size(10)
              .text_color(t.muted)
              .flex()
              .items_center()
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_mouse_down("left", stop)
              .on_click(() => {
                if (a.pane) run("pane.focus", { pane: a.pane });
                else run("agent.focus", { terminal: a.address });
              })
              .child("Focus"),
          ),
      );
  }

  renderNonPiHarness(children, t) {
    if (!Array.isArray(children) || children.length === 0) return null;
    const stop = (_e, cx) => cx.stop_propagation();
    const activeCount = children.filter(
      (c) => c.status === "working" || c.status === "blocked" || c.status === "error",
    ).length;

    const btn = (id, label, danger, onClick) =>
      div()
        .id(id)
        .h(20)
        .px(6)
        .rounded(4)
        .border_1()
        .border_color(danger ? t.ansi1 : t.border)
        .bg(danger ? withAlpha(t.ansi1, "24") : t.raised)
        .text_size(10)
        .text_color(danger ? t.ansi1 : t.muted)
        .flex()
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(danger ? withAlpha(t.ansi1, "36") : t.hover).text_color(danger ? t.ansi1 : t.foreground))
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onClick(cx);
        })
        .child(label);

    return v_flex()
      .w_full()
      .gap(6)
      .child(
        this.renderSectionHeader({
          id: "deck-harness-header-nonpi",
          open: this.folds.harness,
          title: "HARNESS",
          count: children.length,
          right: div()
            .text_size(10)
            .text_color(activeCount > 0 ? t.working : t.dim)
            .child(activeCount > 0 ? `${activeCount} live` : `${children.length} sub`),
          onClick: (_e, cx) => this.toggleFold("harness", cx),
          t,
        }),
      )
      .when(this.folds.harness, (el) =>
        el.child(
          v_flex()
            .gap(5)
            .children(
              children.map((child) => {
                const rawStatus = child.status || "idle";
                const status = rawStatus === "error" ? "blocked" : rawStatus;
                const confirmingKill = this.confirmKillAddr === child.address;
                const pic = appIcon(child.program, 13, t);
                return v_flex()
                  .id(`deck-nonpi-child-${child.address}`)
                  .w_full()
                  .flex_none()
                  .px(8)
                  .py(6)
                  .gap(4)
                  .rounded(7)
                  .bg(t.surface)
                  .border_1()
                  .border_color(status === "working" ? withAlpha(t.working, "55") : status === "blocked" ? withAlpha(t.blocked, "66") : t.border)
                  .child(
                    h_flex()
                      .w_full()
                      .gap(6)
                      .items_center()
                      .child(agentStatusMark(status === "completed" ? "done" : status, t, true))
                      .when(Boolean(pic), (e) => e.child(pic))
                      .child(
                        div()
                          .flex_1()
                          .min_w(0)
                          .text_size(12)
                          .font_medium()
                          .truncate()
                          .child(child.name || child.title || child.program?.name || child.address),
                      )
                      .child(div().flex_none().text_size(10).text_color(t.dim).child(child.address)),
                  )
                  .child(
                    h_flex()
                      .pl(20)
                      .gap(4)
                      .items_center()
                      .child(
                        btn(`dnp-f-${child.address}`, "Focus", false, () =>
                          run("agent.focus", { terminal: child.address }),
                        ),
                      )
                      .child(
                        btn(`dnp-p-${child.address}`, "Peek", false, () =>
                          run("terminal.peek", { terminal: child.address }),
                        ),
                      )
                      .child(
                        btn(
                          `dnp-k-${child.address}`,
                          confirmingKill ? "Kill?" : "Kill",
                          confirmingKill,
                          (cx) => this.killWorker(child.address, cx),
                        ),
                      ),
                  );
              }),
            ),
        ),
      );
  }

  renderEmptyState(t) {
    return v_flex()
      .p(12)
      .gap(4)
      .rounded(8)
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .child(
        div()
          .text_size(12)
          .text_color(t.muted)
          .child("No agent focused in this tab or space."),
      )
      .child(
        div()
          .text_size(11)
          .text_color(t.dim)
          .child("Select any agent in AGENTS above to inspect its session, harness, and changes."),
      );
  }

  renderRail(agentData, targetId, nonPiAddr, t) {
    const ordered = agentData.ordered ?? [];
    const activeBoundAddr = nonPiAddr || targetId || null;
    const isManualPin = Boolean(!nonPiAddr && targetId && this.pinnedId && targetId === this.pinnedId);
    const stop = (_e, cx) => cx.stop_propagation();

    return v_flex()
      .id("pi-deck-rail")
      .size_full()
      .min_h(0)
      .text_size(12)
      .child(
        v_flex()
          .id("deck-rail-agents")
          .flex_1()
          .min_h(0)
          .pt(6)
          .gap(2)
          .overflow_y_scrollbar()
          .mode("hover")
          .children(
            ordered.map((item, i) => {
              const a = item.agent;
              const isSelected = isManualPin
                ? a.address === targetId
                : Boolean(a.focused || (activeBoundAddr && a.address === activeBoundAddr));
              const pic = appIcon(a.program, 15, t, item.effectiveStatus === "idle" && !isSelected);
              const tip = [item.spaceName, item.detail, item.machine, a.address].filter(Boolean).join(" · ");
              return h_flex()
                .flex_none()
                .justify_center()
                .child(
                  h_flex()
                    .id(`deck-rail-agent-${a.address}`)
                    .w(36)
                    .h(26)
                    .px(1)
                    .gap(3)
                    .rounded(6)
                    .flex_none()
                    .items_center()
                    .cursor_pointer()
                    .when(isSelected, (el) => el.bg(t.selected))
                    .hover((s) => s.bg(t.hover))
                    .tooltip(tip)
                    .on_mouse_down("left", stop)
                    .on_click(() => {
                      this.pinnedId = null;
                      if (a.pane) run("pane.focus", { pane: a.pane });
                      else run("agent.focus", { terminal: a.address });
                    })
                    .child(
                      h_flex()
                        .flex_1()
                        .min_w(0)
                        .justify_end()
                        .child(
                          pic ??
                            div()
                              .text_color(isSelected ? t.foreground : t.muted)
                              .child(String(i + 1)),
                        ),
                    )
                    .child(agentStatusMark(item.effectiveStatus, t, true)),
                );
            }),
          ),
      )
      .child(
        h_flex()
          .h(28)
          .flex_none()
          .items_center()
          .justify_center()
          .child(
            div()
              .id("deck-rail-expand")
              .px(6)
              .py(2)
              .rounded(4)
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip("Expand sidebar")
              .on_mouse_down("left", stop)
              .on_click(() => {
                run("layout.resize", { id: "sidebar", px: shared("sidebar.width") ?? 296 });
              })
              .child("»"),
          ),
      );
  }

  render(cx) {
    const t = theme();
    if (this.modal === "worker") return this.renderWorkerModal(t);
    if (this.modal === "diff") return this.renderDiffModal(t);

    this.handleVisibilityTransition(cx);

    const bare = props()?.bare === true;
    const isFloat = Boolean(props()?.overlay);
    const isSidebar = props()?.sidebar === true;
    const sidebarNode = isSidebar ? findNode(layout(), "sidebar") : null;
    const sidebarNarrow = isSidebar && (sidebarNode?.size?.px ?? Infinity) < 160;
    const ctxData = this.collectContext();
    const now = Date.now();
    const sortMode = shared("agents.sort") === "grouped" ? "grouped" : "priority";
    const liveAgents = this.applyPendingPins(agents());
    this.trackAgentChanges(liveAgents, now);
    const agentData = buildGlobalAgentGroups({
      agents: liveAgents,
      terminals: ctxData.terminals,
      panes: ctxData.panes,
      spaces: ctxData.spaces,
      sortMode,
      changedMap: this.agentChanged,
    });
    if (!checking() && !isFloat) {
      setAgentOrder(agentData.ordered.map((x) => x.agent.address));
    }

    const nonPiTarget = this.resolveFocusedNonPi(ctxData, liveAgents, agentData);
    const resolved = resolveTargetOrchestrator({
      ...ctxData,
      pinnedId: this.pinnedId,
      telemetryMap: this.telemetryMap,
    });
    if (sidebarNarrow) {
      this.stopTickTimer();
      return this.renderRail(
        agentData,
        nonPiTarget ? null : resolved.targetId,
        nonPiTarget?.agent?.address ?? null,
        t,
      );
    }

    const nextSig = this.computeSignature(ctxData);
    if (!checking() && nextSig !== this.loadedSig && !this.loadPending) {
      this.refreshAll(cx, false);
    }

    const targetId = nonPiTarget ? null : resolved.targetId;
    const orchestrators = resolved.orchestrators;
    const activeSpaceOrchs = orchestrators.filter((o) => o.inActiveSpace);
    const tel = targetId ? this.telemetryMap[targetId] ?? null : null;
    if (!checking() && targetId && !tel && !this.loadPending) {
      this.scheduleTelemetryRetry(cx);
    }
    const workers = targetId
      ? mergeWorkersWithLive({
          telemetry: tel,
          orchestratorId: targetId,
          terminals: ctxData.terminals,
          panes: ctxData.panes,
          subTelemetryMap: this.subTelemetryMap,
        })
      : [];
    const workerParts = partitionWorkers(workers);
    const { live: liveWorkers, settled: settledWorkers, counts: workerCounts } = workerParts;
    this.ensureTickTimer(workerCounts.live > 0, cx);

    const touchedData = mergeTouchedWithSubagents({
      mainTouched: tel?.touched ?? null,
      subTelemetryMap: this.subTelemetryMap,
      orchestratorId: targetId,
      workers,
    });
    const touchedFiles = touchedData.files;
    const touchedTotals = touchedData.totals;
    const currentTurn = touchedData.currentTurn;

    const harnessRight =
      workerCounts.blocked > 0
        ? h_flex()
            .h(16)
            .px(5)
            .flex_none()
            .items_center()
            .rounded(4)
            .bg(withAlpha(t.blocked, "28"))
            .text_size(9.5)
            .font_semibold()
            .text_color(t.blocked)
            .child(`${workerCounts.blocked} blocked`)
        : workerCounts.live > 0
          ? h_flex()
              .h(16)
              .px(5)
              .flex_none()
              .items_center()
              .rounded(4)
              .bg(withAlpha(t.working, "24"))
              .text_size(9.5)
              .font_semibold()
              .text_color(t.working)
              .child(`${workerCounts.live} live`)
          : workerCounts.settled > 0
            ? div().text_size(10).text_color(t.dim).child(`${workerCounts.settled} settled`)
            : div().text_size(10).text_color(t.dim).child("idle");

    const mainWorking = tel?.status === "working";
    const headerBadgeAddr = nonPiTarget ? nonPiTarget.agent.address : targetId;
    const headerBadgeStatus = nonPiTarget
      ? nonPiTarget.effectiveStatus
      : tel?.status || "idle";

    const stop = (_e, cx) => cx.stop_propagation();

    return v_flex()
      .id("pi-deck")
      .size_full()
      .min_h(0)
      .overflow_hidden()
      .text_color(t.foreground)
      .text_size(12.5)
      .when(!isSidebar && (isFloat || !bare), (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      // Lightweight Deck Header Bar
      .child(
        h_flex()
          .h(28)
          .flex_none()
          .px(10)
          .gap(6)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .child(svg("mods/pi-deck/deck.svg").size(13).flex_none().text_color(t.accent))
          .child(div().text_size(12).font_semibold().text_color(t.foreground).child("Deck"))
          .child(div().flex_1())
          .child(
            div()
              .id("deck-sort-toggle")
              .size(22)
              .rounded(5)
              .flex()
              .items_center()
              .justify_center()
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(
                sortMode === "grouped"
                  ? "Grouped by Space (click for Priority sort)"
                  : "Priority sort (click for Space groups)",
              )
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => this.toggleSortMode(cx))
              .child(
                svg(
                  sortMode === "grouped"
                    ? "mods/pi-deck/icons/layers.svg"
                    : "mods/pi-deck/icons/clock.svg",
                )
                  .size(12),
              ),
          )
          .child(
            div()
              .id("deck-refresh")
              .size(22)
              .rounded(5)
              .flex()
              .items_center()
              .justify_center()
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip("Refresh Deck")
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => this.refreshAll(cx, true))
              .child(
                this.loading
                  ? svg("mods/pi-deck/icons/spinner.svg").size(12).text_color(t.accent).spin(900)
                  : svg("mods/pi-deck/refresh.svg").size(12),
              ),
          )
          .when(isFloat, (el) =>
            el.child(
              div()
                .id("deck-float-close")
                .size(22)
                .rounded(5)
                .flex()
                .items_center()
                .justify_center()
                .cursor_pointer()
                .text_color(t.dim)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .tooltip("Close window")
                .on_mouse_down("left", stop)
                .on_click(() => {
                  const id = props()?.overlay;
                  if (id) closeOverlay(id);
                })
                .child(svg("mods/pi-deck/icons/x.svg").size(12)),
            ),
          ),
      )
      // Main scrollable body
      .child(
        div()
          .flex_1()
          .min_h(80)
          .relative()
          .child(
            v_flex()
              .id("deck-main-scroll")
              .absolute()
              .inset_0()
              .overflow_y_scroll()
              .p(isSidebar ? 8 : 10)
              .gap(isSidebar ? 8 : 10)
              // Zone 1: Global AGENTS
              .child(
                this.renderAgentsSection(
                  agentData,
                  targetId,
                  nonPiTarget?.agent?.address ?? null,
                  sortMode,
                  now,
                  t,
                ),
              )
              .child(div().h(1).w_full().flex_none().my(1).bg(t.border))
              // Zone 2: Explicit SESSION scope header
              .child(
                v_flex()
                  .w_full()
                  .flex_none()
                  .gap(6)
                  .child(
                    h_flex()
                      .w_full()
                      .h(22)
                      .px(2)
                      .gap(6)
                      .items_center()
                      .child(div().w(2.5).h(11).rounded(2).flex_none().bg(t.accent))
                      .child(
                        div()
                          .text_size(10.5)
                          .font_semibold()
                          .text_color(t.muted)
                          .child("SESSION"),
                      )
                      .when(Boolean(headerBadgeAddr), (el) =>
                        el.child(
                          h_flex()
                            .id("deck-target-badge")
                            .h(20)
                            .px(6)
                            .gap(4)
                            .items_center()
                            .rounded(5)
                            .bg(t.raised)
                            .border_1()
                            .border_color(!nonPiTarget && resolved.pinned ? t.accent : t.border)
                            .text_size(10.5)
                            .text_color(t.muted)
                            .cursor_pointer()
                            .tooltip(
                              nonPiTarget
                                ? `Focused ${nonPiTarget.agent.program?.name || "agent"} (${headerBadgeAddr})`
                                : resolved.pinned
                                  ? "Pinned (click to unpin)"
                                  : activeSpaceOrchs.length > 1
                                    ? "Auto-bound to orchestrator (click to switch)"
                                    : "Auto-bound to orchestrator",
                            )
                            .on_mouse_down("left", stop)
                            .on_click((_e, cx) => {
                              if (nonPiTarget) return;
                              if (resolved.pinned) {
                                this.pinnedId = null;
                                this.refreshAll(cx, true);
                              } else if (activeSpaceOrchs.length > 1) {
                                this.switcherOpen = !this.switcherOpen;
                                cx.notify();
                              }
                            })
                            .child(
                              (!nonPiTarget && mainWorking) || headerBadgeStatus === "working"
                                ? svg("mods/pi-deck/icons/spinner.svg").size(10).text_color(t.working).spin(900)
                                : div().size(6).rounded(3).bg(statusBadgeColor(headerBadgeStatus, t)),
                            )
                            .child(headerBadgeAddr)
                            .when(!nonPiTarget && resolved.pinned, (e) =>
                              e.child(svg("mods/pi-deck/icons/pin.svg").size(10).text_color(t.accent)),
                            ),
                        ),
                      )
                      .child(div().flex_1())
                      .when(!nonPiTarget && activeSpaceOrchs.length > 1, (el) =>
                        el.child(
                          div()
                            .id("deck-switcher-btn")
                            .h(20)
                            .px(6)
                            .rounded(5)
                            .border_1()
                            .border_color(this.switcherOpen ? t.accent : t.border)
                            .bg(this.switcherOpen ? withAlpha(t.accent, "18") : t.raised)
                            .text_size(10)
                            .text_color(this.switcherOpen ? t.accent : t.muted)
                            .flex()
                            .items_center()
                            .cursor_pointer()
                            .hover((s) => s.bg(t.hover))
                            .tooltip("Switch main Pi session")
                            .on_mouse_down("left", stop)
                            .on_click((_e, cx) => {
                              this.switcherOpen = !this.switcherOpen;
                              cx.notify();
                            })
                            .child(`${activeSpaceOrchs.length} Pi ▾`),
                        ),
                      )
                      .when(Boolean(headerBadgeAddr) && (Boolean(nonPiTarget) || activeSpaceOrchs.length <= 1), (el) =>
                        el.child(
                          div()
                            .text_size(10)
                            .text_color(headerBadgeStatus === "working" ? t.working : t.dim)
                            .child(headerBadgeStatus === "working" ? "working" : "idle"),
                        ),
                      ),
                  )
                  .when(!nonPiTarget && this.switcherOpen && activeSpaceOrchs.length > 1, (el) =>
                    el.child(
                      v_flex()
                        .flex_none()
                        .p(4)
                        .gap(2)
                        .rounded(7)
                        .bg(t.surface)
                        .border_1()
                        .border_color(t.border)
                        .children(
                          activeSpaceOrchs.map((o) =>
                            h_flex()
                              .id(`deck-pin-${o.address}`)
                              .px(7)
                              .py(4)
                              .gap(6)
                              .items_center()
                              .rounded(5)
                              .bg(o.address === targetId ? t.selected : "#00000000")
                              .cursor_pointer()
                              .hover((s) => s.bg(t.hover))
                              .on_mouse_down("left", stop)
                              .on_click((_e, cx) => {
                                this.pinnedId = o.address;
                                this.switcherOpen = false;
                                this.refreshAll(cx, true);
                              })
                              .child(div().size(6).rounded(3).bg(statusBadgeColor(o.status, t)))
                              .child(div().text_size(11).font_medium().child(o.address))
                              .child(
                                div()
                                  .flex_1()
                                  .min_w(0)
                                  .text_size(10.5)
                                  .text_color(t.dim)
                                  .truncate()
                                  .child([o.tabName, o.name !== o.address ? o.name : ""].filter(Boolean).join(" · ")),
                              ),
                          ),
                        ),
                    ),
                  ),
              )
              // Focused session deep-dive
              .when(Boolean(nonPiTarget), (el) =>
                el
                  .child(this.renderNonPiCard(nonPiTarget, t))
                  .when(nonPiTarget.children?.length > 0, (e) =>
                    e.child(this.renderNonPiHarness(nonPiTarget.children, t)),
                  ),
              )
              .when(!nonPiTarget && !targetId, (el) => el.child(this.renderEmptyState(t)))
              .when(!nonPiTarget && Boolean(targetId), (el) =>
                el
                  .when(Boolean(tel), (e) =>
                    e.child(this.renderSessionCard(tel, workers, workerCounts, touchedTotals, now, t)),
                  )
                  .when(!tel, (e) =>
                    e.child(
                      div()
                        .p(10)
                        .rounded(7)
                        .bg(t.surface)
                        .border_1()
                        .border_color(t.border)
                        .text_size(11.5)
                        .text_color(t.dim)
                        .child(`Waiting for telemetry from ${targetId}…`),
                    ),
                  )
                  // HARNESS section
                  .child(
                    v_flex()
                      .w_full()
                      .gap(6)
                      .child(
                        this.renderSectionHeader({
                          id: "deck-harness-header",
                          open: this.folds.harness,
                          title: "HARNESS",
                          count: workerCounts.total,
                          right: harnessRight,
                          onClick: (_e, cx) => this.toggleFold("harness", cx),
                          t,
                        }),
                      )
                      .when(this.folds.harness && workerCounts.total > 0, (e) => {
                        const timelineCard = this.renderHarnessTimeline(workers, now, t);
                        return e.child(
                          v_flex()
                            .w_full()
                            .gap(6)
                            .when(Boolean(timelineCard), (grp) => grp.child(timelineCard))
                            .when(liveWorkers.length > 0, (grp) =>
                              grp
                                .when(settledWorkers.length > 0, (hdr) =>
                                  hdr.child(
                                    div()
                                      .px(4)
                                      .text_size(9.5)
                                      .font_semibold()
                                      .text_color(t.working)
                                      .child(`LIVE · ${liveWorkers.length}`),
                                  ),
                                )
                                .child(
                                  v_flex()
                                    .gap(5)
                                    .children(
                                      liveWorkers.map((w) =>
                                        this.renderLiveWorkerCard(w, workers, tel?.touched ?? null, t),
                                      ),
                                    ),
                                ),
                            )
                            .when(settledWorkers.length > 0, (grp) =>
                              grp
                                .child(
                                  h_flex()
                                    .id("deck-harness-settled-header")
                                    .h(24)
                                    .px(7)
                                    .gap(5)
                                    .items_center()
                                    .rounded(6)
                                    .bg(t.surface)
                                    .border_1()
                                    .border_color(t.border)
                                    .cursor_pointer()
                                    .hover((s) => s.bg(t.hover))
                                    .on_mouse_down("left", stop)
                                    .on_click((_e, cx) => this.toggleFold("harnessSettled", cx))
                                    .child(
                                      svg(
                                        this.folds.harnessSettled
                                          ? "mods/pi-deck/icons/chevron-down.svg"
                                          : "mods/pi-deck/icons/chevron-right.svg",
                                      )
                                        .size(11)
                                        .flex_none()
                                        .text_color(t.dim),
                                    )
                                    .child(
                                      div()
                                        .text_size(10.5)
                                        .font_medium()
                                        .text_color(t.muted)
                                        .child("Settled"),
                                    )
                                    .child(
                                      h_flex()
                                        .h(16)
                                        .px(5)
                                        .flex_none()
                                        .items_center()
                                        .justify_center()
                                        .rounded(8)
                                        .bg(t.raised)
                                        .text_size(10)
                                        .font_medium()
                                        .text_color(t.muted)
                                        .child(String(workerCounts.settled)),
                                    )
                                    .child(div().flex_1())
                                    .when(workerCounts.completed > 0, (s) =>
                                      s.child(
                                        div()
                                          .text_size(10)
                                          .text_color(t.ansi2)
                                          .child(`✓ ${workerCounts.completed}`),
                                      ),
                                    )
                                    .when(workerCounts.failed > 0, (s) =>
                                      s.child(
                                        div()
                                          .text_size(10)
                                          .text_color(t.ansi1)
                                          .child(`✕ ${workerCounts.failed}`),
                                      ),
                                    ),
                                )
                                .when(this.folds.harnessSettled, (list) =>
                                  list.child(
                                    v_flex()
                                      .rounded(7)
                                      .bg(t.surface)
                                      .border_1()
                                      .border_color(t.border)
                                      .p(3)
                                      .gap(1)
                                      .children(
                                        settledWorkers.map((w) =>
                                          this.renderSettledWorkerRow(w, workers, tel?.touched ?? null, t),
                                        ),
                                      ),
                                  ),
                                ),
                            ),
                        );
                      }),
                  )
                  // TOUCHED section
                  .child(
                    v_flex()
                      .w_full()
                      .gap(4)
                      .child(
                        this.renderSectionHeader({
                          id: "deck-touched-header",
                          open: this.folds.touched,
                          title: "TOUCHED",
                          count: touchedTotals.files,
                          right:
                            touchedFiles.length === 0
                              ? div().text_size(10).text_color(t.dim).child("clean")
                              : h_flex()
                                  .id("deck-touched-all")
                                  .h(18)
                                  .px(6)
                                  .gap(4)
                                  .items_center()
                                  .rounded(4)
                                  .bg(t.raised)
                                  .border_1()
                                  .border_color(this.selectedDiffKey === "__all__" ? t.accent : t.border)
                                  .text_size(10)
                                  .cursor_pointer()
                                  .hover((s) => s.bg(t.selected))
                                  .tooltip("View combined diff")
                                  .on_mouse_down("left", stop)
                                  .on_click((_e, cx) => {
                                    cx.stop_propagation();
                                    this.selectCombinedDiff(touchedFiles, cx);
                                  })
                                  .child(renderDiffStatBar(touchedTotals.added, touchedTotals.removed, t, 5))
                                  .child(
                                    h_flex()
                                      .gap(3)
                                      .font_family(monoFont())
                                      .text_size(10)
                                      .child(div().text_color(t.ansi2).child(`+${formatCompactNum(touchedTotals.added)}`))
                                      .child(
                                        div()
                                          .text_color(touchedTotals.removed > 0 ? t.ansi1 : t.dim)
                                          .child(touchedTotals.removed > 0 ? `-${formatCompactNum(touchedTotals.removed)}` : "—"),
                                      ),
                                  ),
                          onClick: (_e, cx) => this.toggleFold("touched", cx),
                          t,
                        }),
                      )
                      .when(this.folds.touched && touchedFiles.length > 0, (e) =>
                        e.child(
                          v_flex()
                            .rounded(8)
                            .bg(t.surface)
                            .border_1()
                            .border_color(t.border)
                            .p(3)
                            .gap(1)
                            .children(touchedFiles.map((f) => this.renderTouchedFileRow(f, currentTurn, t))),
                        ),
                      ),
                  ),
              ),
          )
          .child(Scrollbar.vertical("deck-main-scroll").absolute().inset_0()),
      )
      // Inline virtual-list diff view (floating window / non-sidebar mode)
      .when(!isSidebar && Boolean(this.selectedDiffKey && targetId && !nonPiTarget), (el) => el.child(this.renderInlineDiff(t)));
  }
}
