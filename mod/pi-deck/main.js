import { View, div, svg, image, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, ScrollHandle, v_virtual_list, Input, InputState } from "gpui-base";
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
  setWindowTitle,
  playSound,
  checking,
} from "herdr";
import {
  MONOLITH_SURFACE,
  deckPalette,
  withAlpha,
  monoFont,
  displayFont,
  toLayoutPx,
  renderGradientOverlay,
  renderGrainOverlay,
  renderInvertedPlate,
  renderSlashOverlay,
  renderChamferFrame,
  renderCarbonCockpitFrame,
  renderBayArmorFrame,
  renderHazardChevronStrip,
  renderBottomChamferTrough,
  renderTopChamferTab,
  renderDashedBusLine,
  renderCrispText,
  renderIndexTag,
  renderBayHeader,
  renderBayStatusPill,
  SIDEBAR,
  DEFAULT_SIDEBAR_WIDTH,
  expanded,
  rememberWidth,
  findNode,
} from "./chrome_primitives.js";
import {
  DeckSpaceList,
  DeckSidebarMenu,
  renderSpacesSectionHeader,
} from "./spaces_panel.js";
import {
  renderSidebarSearch,
  renderSidebarTop,
  renderSidebarFooter,
} from "./sidebar_chrome.js";
import { DeckTitlebarTabs } from "./titlebar_tabs.js";
import { DeckPaneHeader } from "./pane_header.js";
import {
  safeTerminalFileId,
  isInprocWorker,
  buildPiAgentAddrSet,
  hasAgentExitedInTerminal,
  isPiLike,
  isValidTelemetrySnapshot,
  shouldRetainCachedTelemetryOnMiss,
  EXITED_TELEMETRY_GRACE_MS,
  resolveTargetOrchestrator,
  mergeWorkersWithLive,
  collectWorkerFiles,
  computeTelemetryFreshness,
  computeDiffRatio,
  buildWorkerTimeline,
  formatClockTime,
  formatPathTail,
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
  formatTokPerSec,
  formatTtft,
  mapBilinearContextPct,
  resolveCompactionReserveFromSettings,
  resolveCompactionBudget,
  formatAgentPhaseCallsign,
  computeContextTone,
  cockpitPhaseMeta,
  splitMetricParts,
  buildOscilloscopeSeries,
  DEFAULT_DECK_TITLE,
  resolveDeckTitle,
  splitDeckTitleSegments,
  computeDeckWindowTitle,
  detectDeckNotificationEvents,
  summarizeCostLedger,
  DECK_TYPE_SCALE,
  computeResponsiveTypeScale,
  resolveMotionMode,
  nextMotionMode,
  motionPolicy,
  standbyBreathSpec,
  phaseFramesSpec,
  computeScannerRange,
  computePhaseAmbientKind,
  computeRoleGridColumns,
  summarizeRoleWorkers,
  computeSequencerPeakConcurrency,
  computeSequencerBarLayout,
  formatSequencerRuler,
  formatSequencerLaneLabels,
  computeDarkCockpitState,
  buildSequencerPhaseSegments,
  resolveFireControlState,
  resolveSoundMode,
  nextSoundMode,
  extractTouchedActors,
  filterTouchedFiles,
  resolveDrawerOpenState,
  toggleDrawerOverride,
  resolveWingOpenState,
  toggleWingOverride,
  partitionAgentPods,
  summarizeTurnPhaseSpectrum,
} from "./deck_model.js";
import {
  statusBadgeColor,
  contextBarColor,
  renderHardwareRelayArray,
  renderMonolithicFcsVisor,
  renderDiffStatBar,
  overlaySubTelemetryOntoWorker,
} from "./avionics_viz.js";
import {
  splitRelPath,
  openFileExternal,
  renderWorkerModalView,
  renderDiffModalView,
  renderTitleModalView,
  renderCommandModalView,
  renderDispatchModalView,
  renderLedgerModalView,
} from "./deck_modals.js";
import { renderHarnessOpticalBay } from "./harness_bay.js";
import {
  renderKeycap,
  renderRecessedGlass,
  renderOpticalLensShell,
  renderLensActionButton,
  wrapLazyHoverLens,
  wrapLazyPopoverLens,
  renderDiffBarcode,
} from "./lens_primitives.js";
import {
  renderSlantedPodShell,
  renderArmedToggleShell,
  renderMiniHeartbeatWave,
  renderDiscretePipBar,
  computeDiffTreemapRects,
  renderSkillChipShell,
} from "./mecha_shapes.js";

const FOLDS_STORAGE_KEY = "pi-deck.folds";
const AGENTS_CHANGED_STORAGE_KEY = "pi-deck.agents.changed";
const TICK_INTERVAL_MS = 1000;
const AGENTS_AGE_TICK_MS = 30000;
const CONFIRM_KILL_MS = 3500;
const MAX_READ_SUBAGENTS = 24;
const TELEMETRY_RETRY_DELAYS_MS = [250, 600, 1500, 3000];

function renderChassisBusConnector({ active = false, accentCol = "#e35d3c" } = {}) {
  const busCol = active ? withAlpha(accentCol, "55") : "#ffffff16";
  const rivetCol = active ? withAlpha(accentCol, "3a") : "#ffffff12";
  return div()
    .relative()
    .w_full()
    .h(10)
    .flex_none()
    // Left primary vertical bus aligned to Bay index badge center axis
    .child(div().absolute().left(21).top(0).bottom(0).w(1.5).bg(busCol))
    // Centered horizontal micro-tick across the bus axis
    .child(div().absolute().left(18).top(4.5).w(7).h(1).bg(busCol))
    // Right restrained auxiliary rivet line
    .child(div().absolute().right(21).top(2).w(1).h(6).bg(rivetCol));
}

const rowHeight = (size) => Math.ceil(size * 1.8);
const charWidth = (size) => size * 0.64;

let _chassisCornerAccentPath = undefined;
function getChassisCornerAccentPath(canPaint) {
  if (!canPaint || !globalThis.window?.paint_path) return null;
  if (_chassisCornerAccentPath === undefined) {
    _chassisCornerAccentPath = PathBuilder.fill()
      .move_to("100%", "0%")
      .line_to("100%", "100%")
      .line_to("0%", "100%")
      .close()
      .build();
  }
  return _chassisCornerAccentPath;
}

function telemetryDir() {
  return `${home().replace(/\\/g, "/")}/.pi/agent/herdr-telemetry`;
}

function loadFolds() {
  try {
    const raw = localStorage.getItem(FOLDS_STORAGE_KEY);
    if (!raw) {
      return {
        spacesExpanded: false,
        agents: false,
        agentsOverflow: false,
        harnessWingOverride: null,
        harnessSettled: false,
        touchedOverride: null,
      };
    }
    const parsed = JSON.parse(raw);
    return {
      spacesExpanded: parsed?.spacesExpanded === true,
      agents: parsed?.agents === true,
      agentsOverflow: parsed?.agentsOverflow === true,
      harnessWingOverride:
        parsed?.harnessWingOverride && typeof parsed.harnessWingOverride === "object"
          ? parsed.harnessWingOverride
          : null,
      harnessSettled: parsed?.harnessSettled === true,
      touchedOverride:
        parsed?.touchedOverride && typeof parsed.touchedOverride === "object"
          ? parsed.touchedOverride
          : null,
    };
  } catch {
    return {
      spacesExpanded: false,
      agents: false,
      agentsOverflow: false,
      harnessWingOverride: null,
      harnessSettled: false,
      touchedOverride: null,
    };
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

function agentStatusMark(status, t, compact = false, mp = null) {
  if (status === "blocked") {
    return h_flex()
      .h(16)
      .px(compact ? 4 : 5)
      .flex_none()
      .items_center()
      .justify_center()
      .bg(withAlpha(t.blocked, "28"))
      .text_color(t.blocked)
      .text_size(9.5)
      .font_semibold()
      .when(compact, (el) => el.tooltip("Needs you"))
      .child(compact ? "!" : "Needs you");
  }
  const slot = h_flex().w(14).flex_none().items_center().justify_center();
  if (status === "working") {
    const canSpin = !mp || mp.spin;
    return slot.child(
      svg("mods/pi-deck/icons/spinner.svg")
        .size(12)
        .text_color(t.working)
        .when(canSpin, (s) => s.spin(900)),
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

function buildCombinedPatch(files, mode) {
  if (!Array.isArray(files) || files.length === 0) return "";
  return files
    .map((f) => {
      const body = mode === "latest" ? (f.latestPatch || f.netPatch || "") : (f.netPatch || "");
      return `=== ${f.relPath} (${f.mark} +${f.added} -${f.removed}) ===\n${body}`;
    })
    .join("\n\n");
}


export default class PiDeck extends View {
  init(_props, cx) {
    this.closed = false;
    const opts = props() ?? {};
    this.modal = opts.modal ?? null;
    this.part = opts.part ?? null;

    if (this.modal === "space-menu" || this.modal === "machines-menu") {
      this.sidebarMenu = new DeckSidebarMenu(opts, cx);
      return;
    }

    if (this.modal === "hidden-tabs") {
      this.titlebarTabs = new DeckTitlebarTabs(cx, opts);
      return;
    }

    if (this.part === "top" || this.part === "foot") {
      return;
    }

    if (this.part === "spaces") {
      this.spacesList = new DeckSpaceList(cx, !checking());
      this.spacesScroll = ScrollHandle.new();
      this.revealedSpace = null;
      this.revealedSpaceAt = -1;
      this.spacesNarrow = false;
      return;
    }

    if (this.part === "tabs") {
      this.titlebarTabs = new DeckTitlebarTabs(cx, opts);
      return;
    }

    if (this.part === "pane") {
      this.paneHeader = new DeckPaneHeader();
      return;
    }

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
      this.quotedReport = false;
      this.quotedReportTask = null;
      this.modalConfirmKill = false;
      this.modalConfirmKillTask = null;
      this.pendingCmdByTerminal = new Map();
      this.workerSteerOpen = false;
      this.workerSteerDraft = "";
      this.workerSteerFocused = false;
      this.workerSteerInput = null;
      this.modalFocus = cx.focus_handle();
      this.modalFocus.focus();
      if (!checking()) {
        this.workerSteerInput = InputState.new({
          value: "",
          placeholder: "Steer worker turn...",
        });
        this.workerSteerInput.on("change", (_e, cx) => {
          this.workerSteerDraft = this.workerSteerInput?.value() ?? "";
          cx.notify();
        });
        this.workerSteerInput.on("submit", (_e, cx) => this.submitWorkerSteer(this.worker, cx));
        this.workerSteerInput.on("focus", (_e, cx) => {
          this.workerSteerFocused = true;
          cx.notify();
        });
        this.workerSteerInput.on("blur", (_e, cx) => {
          this.workerSteerFocused = false;
          cx.notify();
        });
      }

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

    if (this.modal === "title") {
      const initialTitle =
        typeof props()?.currentTitle === "string" && props().currentTitle.trim()
          ? props().currentTitle.trim()
          : resolveDeckTitle({
              sharedTitle: shared("pi-deck.title"),
              propTitle: null,
            });
      this.titleDraft = initialTitle;
      this.titleFocused = true;
      this.modalFocus = cx.focus_handle();
      if (!checking()) {
        this.titleInput = InputState.new({
          value: initialTitle,
          placeholder: DEFAULT_DECK_TITLE,
        });
        if (initialTitle) {
          this.titleInput.set_selected_range({ start: 0, end: initialTitle.length });
        }
        this.titleInput.on("change", (_e, cx) => {
          this.titleDraft = this.titleInput?.value() ?? "";
          cx.notify();
        });
        this.titleInput.on("submit", () => this.submitTitleModal());
        this.titleInput.on("focus", (_e, cx) => {
          this.titleFocused = true;
          cx.notify();
        });
        this.titleInput.on("blur", (_e, cx) => {
          this.titleFocused = false;
          cx.notify();
        });
        this.titleInput.focus();
        this.titleFocusTask = cx.timer.after(80, () => {
          if (!this.closed) this.titleInput?.focus();
        });
      }
      return;
    }

    if (this.modal === "command") {
      this.commandName = String(props()?.command ?? "");
      this.commandHint = props()?.argumentHint ? String(props().argumentHint) : "";
      this.commandDesc = props()?.description ? String(props().description) : "";
      this.commandScope = props()?.scope === "project" ? "project" : "global";
      this.commandTargetId = props()?.targetId ?? null;
      this.commandArgs = "";
      this.commandFocused = true;
      this.modalSubmitting = false;
      this.modalFocus = cx.focus_handle();
      if (!checking()) {
        this.commandInput = InputState.new({
          value: "",
          placeholder: this.commandHint || "optional arguments...",
        });
        this.commandInput.on("change", (_e, cx) => {
          this.commandArgs = this.commandInput?.value() ?? "";
          cx.notify();
        });
        this.commandInput.on("submit", (_e, cx) => this.submitCommandModal("send", cx));
        this.commandInput.on("focus", (_e, cx) => {
          this.commandFocused = true;
          cx.notify();
        });
        this.commandInput.on("blur", (_e, cx) => {
          this.commandFocused = false;
          cx.notify();
        });
        this.commandInput.focus();
        this.commandFocusTask = cx.timer.after(80, () => {
          if (!this.closed) this.commandInput?.focus();
        });
      }
      return;
    }

    if (this.modal === "dispatch") {
      this.dispatchRoleId = String(props()?.roleId ?? "worker");
      this.dispatchTargetId = props()?.targetId ?? null;
      this.dispatchTask = "";
      this.dispatchWaitMode = "sync";
      this.dispatchRuntime = "auto";
      this.dispatchIsolation = "default";
      this.dispatchContextFiles = new Set();
      this.dispatchCandidateFiles = Array.isArray(props()?.candidateFiles)
        ? props().candidateFiles.slice(0, 8)
        : [];
      this.pendingCmdByTerminal = new Map();
      this.dispatchFocused = true;
      this.modalSubmitting = false;
      this.modalFocus = cx.focus_handle();
      if (!checking()) {
        this.dispatchInput = InputState.new({
          value: "",
          placeholder: `Describe task for ${this.dispatchRoleId}...`,
        });
        this.dispatchInput.on("change", (_e, cx) => {
          this.dispatchTask = this.dispatchInput?.value() ?? "";
          cx.notify();
        });
        this.dispatchInput.on("submit", (_e, cx) => this.submitDispatchModal("send", cx));
        this.dispatchInput.on("focus", (_e, cx) => {
          this.dispatchFocused = true;
          cx.notify();
        });
        this.dispatchInput.on("blur", (_e, cx) => {
          this.dispatchFocused = false;
          cx.notify();
        });
        this.dispatchInput.focus();
        this.dispatchFocusTask = cx.timer.after(80, () => {
          if (!this.closed) this.dispatchInput?.focus();
        });
      }
      return;
    }

    if (this.modal === "ledger") {
      this.ledgerRange = "7d";
      this.ledgerEntries = [];
      this.ledgerLiveEntries = Array.isArray(props()?.liveEntries) ? props().liveEntries : [];
      this.ledgerLoading = false;
      this.modalFocus = cx.focus_handle();
      this.modalFocus.focus();
      if (!checking()) {
        this.refreshLedgerModal(cx);
      }
      return;
    }

    // Main panel / floating window state
    this.folds = loadFolds();
    this._prevLiveWorkerCount = 0;
    this.spacesList = null;
    this.ledgerEntries = [];
    this.ledger24hTotal = null;
    this.ledgerLastReadAt = 0;
    this.piSettings = null;
    this.piSettingsLoadedAt = 0;
    this.agentChanged = loadAgentChanged();
    this.pendingPins = new Map();
    this.writingPins = new Set();
    this.hoveredAgent = null;
    this.hoveredTouchedKey = null;
    this.lastHoveredTouchedKey = null;
    this._activeHoverLensId = null;
    this._activePopoverId = null;
    this._treemapCache = null;
    this._agentGroupsCache = null;
    this._workersMergeCache = null;
    this._touchedMergeCache = null;
    this._skillsBayExpanded = false;
    this._workspaceReticleKey = null;
    this._skillsVmCache = null;
    this._workspaceVmCache = null;
    this.hoveredSettledKey = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredPodKey = null;
    this.harnessViewMode = "pods";
    this.seqLiveZoom = true;
    this.hoveredArchiveHeader = false;
    this.seqTrackWidth = null;
    this.panelWidth = null;
    this.cockpitWidth = null;
    this.ageTickTask = null;
    this.pinnedId = null;
    this.orchestrators = [];
    this.targetId = null;
    this.isPinned = false;
    this.telemetryMap = {};
    this.subTelemetryMap = {};
    this.telemetryMissCount = {};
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
    this.zombieVerifyTask = null;
    this.lastVisible = window()?.visible !== false;
    this.tickTask = null;
    this.confirmKillAddr = null;
    this.confirmKillUntil = 0;
    this.confirmKillTask = null;
    this.tierBusyCmd = null;
    this.pendingCmdByTerminal = new Map();
    this.dispatchWaitMode = "sync";
    this.dispatchContextFiles = new Set();
    this.touchedActorFilter = "all";
    this.touchedShowAll = false;
    this._loupeFetchedKeys = new Set();
    this._loupePreviewCache = new Map();
    this.panelFocus = cx.focus_handle();
    this.cleaningWorkers = false;
    this.archiveShowAll = false;
    this.prevNotifySnap = null;
    this.lastWindowTitle = null;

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
        } else if (cmd === "title") {
          this.openTitleModal();
        } else if (cmd === "ledger") {
          this.openLedgerModal();
        } else if (cmd === "sound") {
          this.cycleSoundMode(cx);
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
    this.zombieVerifyTask?.cancel();
    this.zombieVerifyTask = null;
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
    this.quotedReportTask?.cancel();
    this.quotedReportTask = null;
    this.modalConfirmKillTask?.cancel();
    this.modalConfirmKillTask = null;
    this.titleFocusTask?.cancel();
    this.titleFocusTask = null;
    this.titleInput?.release();
    this.titleInput = null;
    this.commandFocusTask?.cancel();
    this.commandFocusTask = null;
    this.commandInput?.release();
    this.commandInput = null;
    this.dispatchFocusTask?.cancel();
    this.dispatchFocusTask = null;
    this.dispatchInput?.release();
    this.dispatchInput = null;
    this.workerSteerInput?.release();
    this.workerSteerInput = null;
    this.workerSteerOpen = false;
    this.spacesList?.dispose();
    this.spacesList = null;
    this.titlebarTabs?.dispose();
    this.titlebarTabs = null;
    if (!checking() && !this.modal && !this.part && this.lastWindowTitle !== null) {
      try {
        setWindowTitle(null);
      } catch {
        // Ignore title reset errors
      }
      this.lastWindowTitle = null;
    }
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

  getPendingCmdFor(termId) {
    if (!termId || !this.pendingCmdByTerminal) return null;
    return this.pendingCmdByTerminal.get(termId) ?? null;
  }

  sendBridgeCommand(
    targetId,
    cmdBody,
    cx,
    errorTitle = "Command failed",
    onFinally = null,
    onSuccess = null,
  ) {
    if (!targetId || !cmdBody || checking()) {
      if (typeof onFinally === "function") onFinally();
      return;
    }
    const cmdId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const cmdPath = `${telemetryDir()}/${safeTerminalFileId(targetId)}.cmd.json`;
    const payload = JSON.stringify({
      id: cmdId,
      ...cmdBody,
    });
    if (!this.pendingCmdByTerminal) this.pendingCmdByTerminal = new Map();
    this.pendingCmdByTerminal.set(targetId, {
      id: cmdId,
      type: cmdBody.type ?? null,
      at: Date.now(),
      meta: cmdBody,
    });
    cx?.notify?.();
    cx.spawn(async (cx) => {
      let succeeded = false;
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
        succeeded = true;
      } catch (e) {
        if (errorTitle) {
          notify({
            title: errorTitle,
            body: String(e?.message ?? e),
            level: "error",
          });
        }
      } finally {
        if (succeeded && typeof onSuccess === "function") onSuccess();
        if (typeof onFinally === "function") onFinally();
        if (!this.closed) cx.notify();
      }
    });
  }

  abortMainTurn(cx) {
    if (!this.targetId) return;
    this.sendBridgeCommand(this.targetId, { type: "abort_turn" }, cx, "Abort turn failed");
    cx?.notify();
  }

  abortWorkerTurn(w, cx) {
    const targetTermId = w?.terminalId || w?.address || null;
    if (!targetTermId) return;
    this.sendBridgeCommand(targetTermId, { type: "abort_turn" }, cx, "Abort worker failed");
    cx?.notify();
  }

  toggleWorkerSteer(wOrCx, maybeCx) {
    const cx = maybeCx ?? (typeof wOrCx?.notify === "function" ? wOrCx : null);
    this.workerSteerOpen = !this.workerSteerOpen;
    if (this.workerSteerOpen && !checking()) {
      this.workerSteerInput?.focus?.();
    }
    cx?.notify();
  }

  submitWorkerSteer(w, cx) {
    const targetTermId = w?.terminalId || w?.address || null;
    const text = String(this.workerSteerInput?.value?.() ?? this.workerSteerDraft ?? "").trim();
    if (!targetTermId || !text) return;
    this.sendBridgeCommand(
      targetTermId,
      { type: "steer_turn", text, deliverAs: "steer" },
      cx,
      "Steer worker failed",
    );
    this.workerSteerDraft = "";
    this.workerSteerInput?.set_value?.("");
    this.workerSteerOpen = false;
    cx?.notify();
  }

  setDispatchWaitMode(mode, cx) {
    this.dispatchWaitMode = mode === "async" ? "async" : "sync";
    cx?.notify();
  }

  setDispatchRuntime(mode, cx) {
    this.dispatchRuntime = mode === "inproc" || mode === "pty" ? mode : "auto";
    cx?.notify();
  }

  setDispatchIsolation(mode, cx) {
    this.dispatchIsolation = mode === "overlay" || mode === "none" ? mode : "default";
    cx?.notify();
  }

  applyOverlayBundle(bundleId, changelist, cx) {
    const target = this.orchestratorId || this.targetId;
    if (!target || !bundleId) return;
    this.sendBridgeCommand(
      target,
      {
        type: "apply_bundle",
        bundleId: String(bundleId),
        ...(changelist ? { changelist: String(changelist) } : {}),
      },
      cx,
      `Apply bundle ${bundleId} failed`,
    );
  }

  getDispatchCandidateFiles() {
    if (Array.isArray(this.dispatchCandidateFiles)) {
      return this.dispatchCandidateFiles.slice(0, 8);
    }
    if (!this.targetId) return [];
    const tel = this.telemetryMap?.[this.targetId] ?? null;
    const workers = this.currentWorkers();
    const merged = mergeTouchedWithSubagents({
      mainTouched: tel?.touched ?? null,
      subTelemetryMap: this.subTelemetryMap,
      orchestratorId: this.targetId,
      workers,
    });
    return (merged?.files ?? [])
      .map((f) => f?.relPath)
      .filter((p) => typeof p === "string" && p.trim())
      .slice(0, 8);
  }

  toggleDispatchContextFile(relPath, cx) {
    if (!relPath) return;
    if (!(this.dispatchContextFiles instanceof Set)) {
      this.dispatchContextFiles = new Set();
    }
    if (this.dispatchContextFiles.has(relPath)) {
      this.dispatchContextFiles.delete(relPath);
    } else {
      this.dispatchContextFiles.add(relPath);
    }
    cx?.notify();
  }

  cycleMotionMode(cx) {
    const next = nextMotionMode(shared("pi-deck.motion"));
    setShared("pi-deck.motion", next);
    cx.notify();
  }

  cycleSoundMode(cx) {
    const next = nextSoundMode(shared("pi-deck.sound"));
    setShared("pi-deck.sound", next);
    cx?.notify();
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
    const paneByTerm = new Map();
    for (const p of panesList) {
      if (p?.terminal) paneByTerm.set(p.terminal, p);
    }
    const agentByAddr = new Map();
    for (const a of allAgents) {
      if (a?.address) agentByAddr.set(a.address, a);
    }
    const piAgentAddrSet = buildPiAgentAddrSet(allAgents);
    const itemByAddr = new Map();
    for (const item of agentData.ordered) {
      itemByAddr.set(item.agent.address, item);
    }

    const now = Date.now();
    const visited = new Set();
    let cur = focusAddr;
    let matchedNonPi = null;
    for (let depth = 0; depth < 8 && cur && !visited.has(cur); depth++) {
      visited.add(cur);
      const term = termByAddr.get(cur);
      const pane = paneByTerm.get(cur) ?? null;
      const agent = agentByAddr.get(cur);
      const tel = this.telemetryMap[cur];
      const isPi =
        tel?.isSubagent === false ||
        piAgentAddrSet.has(cur) ||
        isPiLike(term, pane, piAgentAddrSet, now);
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

  async loadDetailForTerminal(terminalId, expectedRev = null, cacheObj = null, sessionKey = "") {
    if (!terminalId) return null;
    const cache = cacheObj ?? this.detailCache;
    const liveTel =
      cacheObj == null
        ? (this.telemetryMap[terminalId] ?? this.subTelemetryMap[terminalId] ?? null)
        : null;
    const effSession =
      sessionKey ||
      liveTel?.sessionId ||
      (typeof liveTel?.pid === "number" ? String(liveTel.pid) : "");
    const cached = cache[terminalId];
    if (
      cached &&
      (!effSession || !cached.sessionKey || cached.sessionKey === effSession) &&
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
      cache[terminalId] = {
        rev: expectedRev ?? parsed.updatedAt ?? 0,
        sessionKey: effSession,
        data: parsed,
      };
      return parsed;
    }
    if (cached && (!effSession || !cached.sessionKey || cached.sessionKey === effSession)) {
      return cached.data;
    }
    return null;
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

  computeSignature(ctxData, liveAgents = null) {
    const terms = ctxData.terminals ?? [];
    const panesList = ctxData.panes ?? [];
    const agentsList = Array.isArray(liveAgents) ? liveAgents : (agents() ?? []);
    const paneByTerm = new Map();
    for (const p of panesList) {
      if (p?.terminal) paneByTerm.set(p.terminal, p);
    }
    const liveIds = terms
      .filter((t) => t && t.address && (t.state === undefined || t.state === "live"))
      .map((t) => {
        const pane = paneByTerm.get(t.address);
        const termApp =
          t.app ||
          (t.report && typeof t.report === "object" ? t.report.app : "") ||
          (t.status && typeof t.status === "object" ? t.status.app : "") ||
          "";
        const termProg = t.program?.key || "";
        const paneApp = pane?.app || "";
        const paneProg = pane?.program?.key || "";
        const hasStatus = t.status != null || pane?.status != null ? "1" : "0";
        const reported = t.reported ? "1" : "0";
        const isAgent = t.program?.agent || pane?.program?.agent ? "1" : "0";
        return `${t.address}:${t.parent ?? ""}:${termApp}:${termProg}:${paneApp}:${paneProg}:${hasStatus}:${reported}:${isAgent}`;
      })
      .sort()
      .join(",");
    const agentSig = agentsList
      .filter((a) => a?.address)
      .map((a) => `${a.address}:${a.app || a.program?.key || ""}`)
      .sort()
      .join(",");
    return `${this.pinnedId ?? ""}|${ctxData.focused?.terminal ?? ""}|${ctxData.focused?.pane ?? ""}|${liveIds}|${agentSig}`;
  }

  scheduleZombieVerify(delayMs, cx) {
    if (this.closed || checking() || this.modal) return;
    if (window()?.visible === false) return;
    this.zombieVerifyTask?.cancel();
    this.zombieVerifyTask = cx.timer.after(Math.max(100, delayMs), (cx) => {
      this.zombieVerifyTask = null;
      if (this.closed || window()?.visible === false) return;
      this.refreshAll(cx, false);
    });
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
        const now = Date.now();
        const ctxData = this.collectContext();
        const liveAgents = agents() ?? [];
        const piAgentAddrSet = buildPiAgentAddrSet(liveAgents);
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
        for (const a of liveAgents) {
          if (a?.address && liveAddrSet.has(a.address)) {
            candidateSet.add(a.address);
          }
        }
        for (const t of liveTerms) {
          const pane = paneByTerm.get(t.address);
          if (isPiLike(t, pane, piAgentAddrSet, now)) {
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

        // Read candidate telemetry JSONs in parallel; preserve previous cache only on genuine transient read misses
        const nextMainMap = {};
        const nextSubMap = {};
        const nextMissCount = {};
        let hadReadMiss = false;
        let zombieVerifyDelayMs = null;
        const maxMisses = TELEMETRY_RETRY_DELAYS_MS.length;

        const recordZombieWindow = (parsed, term, pane) => {
          if (
            parsed?.oscStatus === true &&
            hasAgentExitedInTerminal(term, pane, piAgentAddrSet) &&
            typeof parsed.updatedAt === "number" &&
            Number.isFinite(parsed.updatedAt)
          ) {
            const ageMs = Math.max(0, now - parsed.updatedAt);
            if (ageMs < EXITED_TELEMETRY_GRACE_MS) {
              const remainMs = EXITED_TELEMETRY_GRACE_MS - ageMs + 60;
              zombieVerifyDelayMs =
                zombieVerifyDelayMs === null
                  ? remainMs
                  : Math.min(zombieVerifyDelayMs, remainMs);
            }
          }
        };

        const candidateIds = [...candidateSet];
        const candidateTexts = await Promise.all(
          candidateIds.map((id) =>
            readTextFile(`${dir}/${safeTerminalFileId(id)}.json`).catch(() => null),
          ),
        );
        candidateIds.forEach((id, i) => {
          const term = termByAddr.get(id) ?? null;
          const pane = paneByTerm.get(id) ?? null;
          const parsed = parseJsonSafe(candidateTexts[i]);
          if (isValidTelemetrySnapshot(parsed, term, pane, piAgentAddrSet, now)) {
            if (parsed.isSubagent) nextSubMap[id] = parsed;
            else nextMainMap[id] = parsed;
            recordZombieWindow(parsed, term, pane);
            return;
          }
          // Only retain cached telemetry when the read itself missed (`parsed === null`),
          // the terminal did not exit its Pi session, and consecutive misses are within budget.
          if (parsed === null && liveAddrSet.has(id)) {
            const prevCached = this.telemetryMap[id] ?? this.subTelemetryMap[id] ?? null;
            if (prevCached) {
              const missCount = (this.telemetryMissCount[id] ?? 0) + 1;
              if (
                shouldRetainCachedTelemetryOnMiss({
                  term,
                  pane,
                  piAgentAddrSet,
                  missCount,
                  maxMisses,
                })
              ) {
                if (this.telemetryMap[id]) nextMainMap[id] = this.telemetryMap[id];
                else if (this.subTelemetryMap[id]) nextSubMap[id] = this.subTelemetryMap[id];
                nextMissCount[id] = missCount;
                hadReadMiss = true;
              }
            }
          }
        });

        const resolved = resolveTargetOrchestrator({
          ...ctxData,
          agents: liveAgents,
          pinnedId: this.pinnedId,
          telemetryMap: nextMainMap,
          now,
        });

        // Also read subagent telemetry for target's workers and child terminals
        const subIds = new Set();
        const targetTel = resolved.targetId ? nextMainMap[resolved.targetId] : null;
        if (targetTel && Array.isArray(targetTel.workers)) {
          for (const w of targetTel.workers) {
            if (w?.address && !isInprocWorker(w) && !nextSubMap[w.address]) subIds.add(w.address);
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
            const term = termByAddr.get(id) ?? null;
            const pane = paneByTerm.get(id) ?? null;
            const parsed = parseJsonSafe(subTexts[i]);
            if (isValidTelemetrySnapshot(parsed, term, pane, piAgentAddrSet, now)) {
              if (parsed.isSubagent) nextSubMap[id] = parsed;
              else nextMainMap[id] = parsed;
              recordZombieWindow(parsed, term, pane);
            } else if (parsed === null && liveAddrSet.has(id) && this.subTelemetryMap[id]) {
              const missCount = (this.telemetryMissCount[id] ?? 0) + 1;
              if (
                shouldRetainCachedTelemetryOnMiss({
                  term,
                  pane,
                  piAgentAddrSet,
                  missCount,
                  maxMisses,
                })
              ) {
                nextSubMap[id] = this.subTelemetryMap[id];
                nextMissCount[id] = missCount;
                hadReadMiss = true;
              }
            }
          });
        }

        if (this.closed) return;
        this.telemetryMap = nextMainMap;
        this.subTelemetryMap = nextSubMap;
        this.telemetryMissCount = nextMissCount;

        for (const cachedDetailId of Object.keys(this.detailCache)) {
          if (!nextMainMap[cachedDetailId] && !nextSubMap[cachedDetailId]) {
            delete this.detailCache[cachedDetailId];
          }
        }

        if (this.pinnedId && !resolved.pinned && !hadReadMiss) {
          this.pinnedId = null;
        }
        if (this.targetId !== resolved.targetId) {
          this._prevLiveWorkerCount = 0;
          this.archiveShowAll = false;
          this.hoveredRoleId = null;
          this.hoveredSeqId = null;
          this.hoveredArchiveHeader = false;
          this.hoveredSettledKey = null;
          this.hoveredTouchedKey = null;
          this._workspaceReticleKey = null;
          this._activeHoverLensId = null;
          this._activePopoverId = null;
          this.selectedDiffKey = null;
          this.selectedDiffTitle = "";
          this.selectedDiffAbsPath = null;
          this.selectedDiffNet = "";
          this.selectedDiffLatest = "";
          this.diffParsed = { rows: [], longest: 0, gutterChars: 4 };
          this.touchedActorFilter = "all";
        }
        this.targetId = resolved.targetId;
        this.isPinned = resolved.pinned;
        this.orchestrators = resolved.orchestrators;
        this.loadedSig = this.computeSignature(ctxData, liveAgents);

        if (zombieVerifyDelayMs !== null) {
          this.scheduleZombieVerify(zombieVerifyDelayMs, cx);
        } else {
          this.zombieVerifyTask?.cancel();
          this.zombieVerifyTask = null;
        }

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

        // 2.3 Long-turn/worker notifications & dynamic OS window title (main panel only)
        if (!this.modal && !props()?.overlay && !checking()) {
          const projectName = targetTel?.cwd ? formatPathTail(targetTel.cwd, 1).name : null;
          const workerStates = {};
          const workerMeta = {};
          let liveWorkerCount = 0;
          let blockedCount = 0;
          for (const w of mergedWorkers) {
            const key = w.address || w.id;
            if (key) {
              workerStates[key] = w.status;
              workerMeta[key] = {
                address: w.address || null,
                role: w.role || "worker",
                summary: w.taskPreview || w.reportText || "",
              };
            }
            if (w.status === "working" || w.status === "blocked") liveWorkerCount += 1;
            if (w.status === "blocked") blockedCount += 1;
          }
          const nextNotifySnap = targetTel
            ? {
                terminalId: resolved.targetId,
                project: projectName,
                status: targetTel.status || "idle",
                turnStartedAt: targetTel.cockpit?.turnStartedAt ?? null,
                workingSince: this.prevNotifySnap?.terminalId === resolved.targetId && targetTel.status === "working"
                  ? (this.prevNotifySnap?.workingSince ?? Date.now())
                  : (targetTel.status === "working" ? Date.now() : null),
                pendingAsk: targetTel.cockpit?.pendingAsk ?? null,
                workerStates,
                workerMeta,
              }
            : null;
          const events = detectDeckNotificationEvents(this.prevNotifySnap, nextNotifySnap, Date.now());
          const winActive = window()?.active !== false;
          const focusedTerm =
            ctxData.focused?.terminal ||
            ctxData.panes.find((p) => p.focused)?.terminal ||
            null;
          const soundEnabled = !checking() && resolveSoundMode(shared("pi-deck.sound")) === "subtle";
          for (const ev of events) {
            if (ev.kind === "turn_done") {
              if (!winActive || focusedTerm !== ev.terminalId) {
                notify({
                  title: `${ev.project || ev.terminalId || "Pi"} · Turn Complete`,
                  body: `Completed in ${formatDuration(ev.durationMs)}`,
                  level: "success",
                  action: ev.terminalId ? { name: "agent.focus", args: { terminal: ev.terminalId } } : undefined,
                });
                if (soundEnabled && ev.sound) {
                  try {
                    playSound(ev.sound);
                  } catch {
                    // Ignore audio errors
                  }
                }
              }
            } else if (ev.kind === "pending_ask") {
              notify({
                title: `${ev.project || ev.terminalId || "Pi"} · ${ev.title || "Input Required"}`,
                body: ev.prompt ? String(ev.prompt).slice(0, 120) : "Decision required in main session",
                level: "warning",
                action: ev.terminalId ? { name: "agent.focus", args: { terminal: ev.terminalId } } : undefined,
              });
              if (soundEnabled && ev.sound) {
                try {
                  playSound(ev.sound);
                } catch {
                  // Ignore audio errors
                }
              }
            } else if (ev.kind === "worker_alert") {
              const roleLabel = String(ev.role || "worker").toUpperCase();
              const focusAddr =
                ev.workerAddress && !String(ev.workerAddress).startsWith("inproc:")
                  ? ev.workerAddress
                  : ev.terminalId;
              notify({
                title: `${roleLabel} · ${String(ev.status).toUpperCase()}`,
                body: ev.summary ? String(ev.summary).slice(0, 120) : (ev.workerAddress || "Check worker status"),
                level: ev.status === "blocked" ? "warning" : "error",
                action: focusAddr ? { name: "agent.focus", args: { terminal: focusAddr } } : undefined,
              });
              if (soundEnabled && ev.sound) {
                try {
                  playSound(ev.sound);
                } catch {
                  // Ignore audio errors
                }
              }
            }
          }
          this.prevNotifySnap = nextNotifySnap;

          const nextTitle = computeDeckWindowTitle({
            project: projectName,
            mainWorking: targetTel?.status === "working",
            liveWorkerCount,
            blockedCount,
          });
          if (nextTitle !== this.lastWindowTitle) {
            try {
              setWindowTitle(nextTitle);
            } catch {
              // Ignore title errors
            }
            this.lastWindowTitle = nextTitle;
          }
        }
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
        if (force || now - (this.ledgerLastReadAt || 0) >= 12_000) {
          this.ledgerLastReadAt = now;
          try {
            const rawLedger = await readTextFile(`${dir}/cost-ledger.json`);
            const parsedLedger = parseJsonSafe(rawLedger);
            const entries = Array.isArray(parsedLedger?.entries) ? parsedLedger.entries : [];
            if (!this.closed) this.ledgerEntries = entries;
            const summary24h = summarizeCostLedger({
              entries,
              liveEntries: this.collectLiveLedgerEntries(),
              range: "24h",
              now,
            });
            this.ledger24hTotal =
              typeof summary24h?.totalCost === "number" ? summary24h.totalCost : null;
          } catch {
            // Ignore missing or unreadable ledger
          }
        }
        if (force || !this.piSettingsLoadedAt || now - this.piSettingsLoadedAt >= 10_000) {
          try {
            const settingsPath = `${home().replace(/\\/g, "/")}/.pi/agent/settings.json`;
            const rawSettings = await readTextFile(settingsPath).catch(() => null);
            if (rawSettings === null) {
              this.piSettings = null;
            } else {
              const parsedSettings = parseJsonSafe(rawSettings);
              this.piSettings =
                parsedSettings && typeof parsedSettings === "object" && !Array.isArray(parsedSettings)
                  ? parsedSettings
                  : null;
            }
          } catch {
            this.piSettings = null;
          } finally {
            this.piSettingsLoadedAt = now;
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
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
    this._activeHoverLensId = null;
    this._activePopoverId = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
    this.folds = { ...this.folds, [section]: !this.folds[section] };
    saveFolds(this.folds);
    cx.notify();
  }

  toggleBreathingDrawer(overrideKey, autoActive, cx) {
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
    this._activeHoverLensId = null;
    this._activePopoverId = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
    const nextOverride = toggleDrawerOverride(this.folds?.[overrideKey] ?? null, autoActive);
    this.folds = { ...this.folds, [overrideKey]: nextOverride };
    saveFolds(this.folds);
    cx.notify();
  }

  toggleHarnessWing(hasActiveWorkers, cx) {
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
    this._activeHoverLensId = null;
    this._activePopoverId = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
    const nextOverride = toggleWingOverride(this.folds?.harnessWingOverride ?? null, hasActiveWorkers);
    this.folds = { ...this.folds, harnessWingOverride: nextOverride };
    saveFolds(this.folds);
    cx.notify();
  }

  selectTier(cmdName, cx) {
    const tel = this.currentTelemetry();
    if (!this.targetId || !tel || this.tierBusyCmd) return;
    this.tierBusyCmd = cmdName;
    cx?.notify();
    this.sendBridgeCommand(
      this.targetId,
      { type: "select_tier", cmdName },
      cx,
      "Tier switch failed",
      () => {
        this.tierBusyCmd = null;
      },
    );
  }

  killWorker(addr, cx) {
    if (!addr || String(addr).startsWith("inproc:")) return;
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

  cleanSettledWorkers(addrs, cx) {
    const filtered = Array.isArray(addrs)
      ? addrs.filter((addr) => addr && !String(addr).startsWith("inproc:"))
      : [];
    if (this.cleaningWorkers || filtered.length === 0) return;
    this.cleaningWorkers = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await Promise.all(filtered.map((addr) => hc(["kill", addr]).catch(() => null)));
      } finally {
        this.cleaningWorkers = false;
        if (!this.closed) this.refreshAll(cx, false);
      }
    });
  }

  openWorkerDossier(worker, allWorkers = null, mainTouched = null) {
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
    this._activeHoverLensId = null;
    this._activePopoverId = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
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

        const rawMainTel = parseJsonSafe(mainText);
        const mainTel =
          rawMainTel && rawMainTel.version === 1 && rawMainTel.exited !== true ? rawMainTel : null;
        const subAddrSet = new Set();
        if (targetWorkerAddr && !isInprocWorker(this.worker)) subAddrSet.add(targetWorkerAddr);
        if (mainTel && Array.isArray(mainTel.workers)) {
          for (const w of mainTel.workers) {
            if (typeof w?.address === "string" && w.address && !isInprocWorker(w)) {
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
          if (parsed && parsed.version === 1 && parsed.exited !== true) {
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
    this.quotedReport = false;
    this.quotedReportTask?.cancel();
    this.quotedReportTask = null;
    this.workerSteerOpen = false;
    this.workerSteerDraft = "";
    this.workerSteerInput?.set_value?.("");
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
    if (!addr || String(addr).startsWith("inproc:")) return;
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

  quoteModalReport(worker, cx) {
    if (!worker?.reportText || !this.orchestratorId) return;
    const roleLabel = String(worker.role || "worker").toUpperCase();
    const addrLabel = worker.address ? ` ${worker.address}` : "";
    const sourceLabel = `${roleLabel}${addrLabel} REPORT`;
    this.sendBridgeCommand(
      this.orchestratorId,
      {
        type: "quote_to_main",
        text: String(worker.reportText),
        sourceLabel,
      },
      cx,
      "Quote to Main failed",
    );
    this.quotedReport = true;
    this.quotedReportTask?.cancel();
    this.quotedReportTask = cx.timer.after(1800, (cx) => {
      if (!this.closed) {
        this.quotedReport = false;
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
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
    this._workspaceReticleKey = null;
    this._activeHoverLensId = null;
    this._activePopoverId = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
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
    return renderWorkerModalView(this, t);
  }

  renderDiffModal(t) {
    return renderDiffModalView(this, t);
  }

  renderSectionHeader({ index = null, id, open, title, count, right = null, onClick, t, busActive = false, busCol = null }) {
    const pal = deckPalette(t);
    const ts = this._ts ?? computeResponsiveTypeScale(this.panelWidth);
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
    const darkState = this._darkState ?? { mode: "cruise", sectionRestOpacity: 1.0, calmBorderAlpha: "88" };
    const isEmpty = (Number.isFinite(Number(count)) ? Number(count) : 0) === 0 && !busActive;
    const stop = (_e, cx) => cx.stop_propagation();
    const safeCount = Number.isFinite(Number(count)) ? Number(count) : 0;
    return h_flex()
      .id(id)
      .h(24)
      .px(0)
      .gap(4.5)
      .flex_none()
      .items_center()
      .cursor_pointer()
      .when(isEmpty, (el) => el.opacity(0.58))
      .hover((s) => s.bg(withAlpha(t.foreground, "0a")))
      .on_mouse_down("left", stop)
      .on_click(onClick)
      .child(
        div()
          .w(8)
          .flex_none()
          .font_family(monoFont())
          .text_size(ts.micro)
          .font_bold()
          .text_color(open ? pal.steel : t.dim)
          .child(open ? "▾" : "▸"),
      )
      .when(Boolean(index), (el) =>
        el.child(
          div()
            .font_family(monoFont())
            .text_size(9.5)
            .font_semibold()
            .text_color(pal.steel)
            .child(index),
        ),
      )
      .child(
        div()
          .font_family(displayFont())
          .text_size(10.5)
          .font_weight(700)
          .text_color(isEmpty ? t.muted : pal.ink)
          .child(title),
      )
      .child(
        div()
          .font_family(monoFont())
          .text_size(9.5)
          .text_color(busActive ? t.accent : t.dim)
          .child(String(safeCount)),
      )
      .child(
        renderDashedBusLine(
          busActive ? withAlpha(t.accent, "66") : pal.hairlineSoft,
          busActive ? withAlpha(t.accent, "88") : pal.hairlineSoft,
          {
            active: busActive,
            packetCol: busCol || t.working,
            busWidth: this.panelWidth ? Math.max(48, Math.round(this.panelWidth * 0.36)) : 96,
            motionAllowed: mp.ambient,
            mp,
          },
        ),
      )
      .when(Boolean(right), (el) => el.child(right));
  }

  renderSessionCard(tel, workers, _workerCounts, _touchedTotals, now, t, tacticalAlert = null) {
    const pal = deckPalette(t);
    const ts = this._ts ?? computeResponsiveTypeScale(this.panelWidth);
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
    const cardCutY = tel?.status === "working" ? 2.2 : 3.0;
    const modelName = tel.model?.id || "No model";
    const providerName = tel.model?.provider || "";
    const isCustomModel = Boolean(tel.tierBar?.isCustomModel);
    const thinking = tel.model?.thinking || "";
    const thinkingLower = String(thinking).toLowerCase();
    const isThinkingActive =
      Boolean(thinkingLower) &&
      thinkingLower !== "off" &&
      thinkingLower !== "minimal" &&
      thinkingLower !== "none";
    const turns = typeof tel.turns === "number" ? tel.turns : 0;
    const costRollup = computeSessionCostRollup(tel.context?.cost, workers, this.subTelemetryMap);
    const totalCostText = formatCost(costRollup.totalCost);
    const mainCostText = formatCost(costRollup.mainCost);
    const subCostText = costRollup.subCount > 0 ? formatCost(costRollup.subCost) : null;
    const costSplitMatch =
      typeof totalCostText === "string"
        ? /^(\$?\d+)(\.\d+.*)$/.exec(totalCostText)
        : null;
    const costInt = costSplitMatch ? costSplitMatch[1] : totalCostText || "—";
    const costDec = costSplitMatch ? costSplitMatch[2] : "";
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
    const compactionCfg =
      tel.context?.reserveTokens !== undefined
        ? {
            enabled: tel.context?.compactionEnabled !== false,
            reserveTokens: tel.context.reserveTokens,
          }
        : resolveCompactionReserveFromSettings(this.piSettings, providerName, tel.model?.id || "");
    const compactionBudget = resolveCompactionBudget({
      tokens: tel.context?.tokens ?? null,
      contextWindow: tel.context?.contextWindow ?? null,
      reserveTokens: compactionCfg.reserveTokens,
      compactionEnabled: compactionCfg.enabled,
    });
    const ctxToneKey = computeContextTone(pct, compactionBudget.compactAtPct);
    const barCol = t[ctxToneKey] ?? contextBarColor(pct, t);
    const arcSecondaryCol =
      ctxToneKey === "blocked" ? t.ansi1 : ctxToneKey === "working" ? t.ansi3 : t.ansi6 || t.accent;
    const tierItems = Array.isArray(tel.tierBar?.items) ? tel.tierBar.items : [];
    const hasPromptBar = Array.isArray(tel.promptBar) && tel.promptBar.length > 0;
    const isWorking = tel.status === "working";
    const pathTail = formatPathTail(tel.cwd, 2);
    const freshness = computeTelemetryFreshness(tel.updatedAt, tel.status, now);

    // Cockpit flight metrics & split hero readouts
    const cockpit = tel.cockpit ?? null;
    const speedVal = typeof cockpit?.tokPerSec === "number" ? cockpit.tokPerSec : null;
    const speedParts = splitMetricParts("speed", speedVal);
    const speedLive = Boolean(isWorking && cockpit?.tokPerSecLive && speedVal !== null);
    const speedActive = speedVal !== null && speedVal > 0;
    const ttftMs = typeof cockpit?.ttftMs === "number" ? cockpit.ttftMs : null;
    const ttftParts = splitMetricParts("ttft", ttftMs);
    const cachePct =
      typeof cockpit?.cacheHitPct === "number"
        ? cockpit.cacheHitPct
        : typeof cockpit?.sessionCacheHitPct === "number"
          ? cockpit.sessionCacheHitPct
          : null;
    const sessionCachePct =
      typeof cockpit?.sessionCacheHitPct === "number" ? cockpit.sessionCacheHitPct : null;
    const cacheParts = splitMetricParts("pct", cachePct);
    const cacheSub =
      sessionCachePct !== null && cachePct !== null && sessionCachePct !== cachePct
        ? `${Math.round(sessionCachePct)}%`
        : null;
    const cacheCol =
      cachePct === null
        ? t.dim
        : cachePct < 30
          ? t.muted
          : pal.cool;
    const cacheBarCol =
      cachePct !== null && cachePct < 30 ? withAlpha(t.muted, "88") : pal.cool;
    const cacheTooltip =
      cachePct !== null
        ? [
            cockpit?.cacheHitPct !== null && cockpit?.cacheHitPct !== undefined
              ? `Last turn prompt cache hit: ${cockpit.cacheHitPct}%`
              : null,
            sessionCachePct !== null ? `Session average cache hit: ${sessionCachePct}%` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : "Prompt cache hit ratio";
    const toolCalls = typeof cockpit?.toolCalls === "number" ? cockpit.toolCalls : 0;
    const toolErrors = typeof cockpit?.toolErrors === "number" ? cockpit.toolErrors : 0;
    const activeTool = isWorking ? cockpit?.activeTool ?? null : null;
    const activeToolElapsedMs =
      activeTool && typeof activeTool.startedAt === "number"
        ? Math.max(0, now - activeTool.startedAt)
        : null;

    const osc = buildOscilloscopeSeries(cockpit?.speedHistory, speedLive ? speedVal : null, 10);
    const peakSpeedVal =
      typeof cockpit?.peakTokPerSec === "number" && cockpit.peakTokPerSec > 0
        ? cockpit.peakTokPerSec
        : typeof osc?.peak === "number" && osc.peak > 0
          ? osc.peak
          : null;
    const idlePeakParts = peakSpeedVal !== null ? splitMetricParts("speed", peakSpeedVal) : null;

    const cacheFill = cachePct !== null ? Math.max(8, Math.min(100, cachePct)) : 0;

    const pendingCmd = this.getPendingCmdFor(this.targetId);
    const fireState = resolveFireControlState(tel?.lastCmdAck, pendingCmd, now);
    const armedTierCmd =
      fireState.state === "armed" && fireState.cmdType === "select_tier"
        ? (pendingCmd?.meta?.cmdName ?? null)
        : null;
    const darkState = this._darkState ?? computeDarkCockpitState(tel, workers, now);
    const pendingAsk = cockpit?.pendingAsk ?? null;

    const liveWorkingSubs = Array.isArray(workers)
      ? workers.filter((w) => w.status === "working").length
      : 0;
    const phaseMeta = cockpitPhaseMeta(cockpit, isWorking, liveWorkingSubs);
    const ambientKind = computePhaseAmbientKind(phaseMeta?.key, isWorking, pct);
    const activeToolFrames = phaseFramesSpec(phaseMeta?.key || "tool");
    const phaseLaserCol =
      phaseMeta?.key === "thinking"
        ? (t.accent || "#e35d3c")
        : phaseMeta?.key === "tool"
          ? (pal.cool || "#6fa4b8")
          : phaseMeta?.key === "streaming"
            ? (t.working || "#e5a64d")
            : (t.working || t.accent || "#e35d3c");

    const isCompacting = Boolean(cockpit?.compaction?.active);
    const isCompactionDisabled = compactionBudget.compactionEnabled === false;
    const gatePct = compactionBudget.compactAtPct ?? 50;
    const contextStatusLabel = isCompacting
      ? "COMPACTING"
      : pct === null
        ? "STANDBY"
        : isCompactionDisabled
          ? pct >= 80
            ? "CRITICAL"
            : pct >= 60
              ? "ELEVATED"
              : "NOMINAL"
          : compactionBudget.isOverGate || pct >= gatePct
            ? "OVERDRIVE"
            : pct >= gatePct * 0.78
              ? "PRE-CMP"
              : "NOMINAL";
    const freeShortText =
      typeof tel.context?.tokens === "number" &&
      Number.isFinite(tel.context.tokens) &&
      typeof tel.context?.contextWindow === "number" &&
      Number.isFinite(tel.context.contextWindow)
        ? `${formatCompactTokens(Math.max(0, tel.context.contextWindow - tel.context.tokens))} FREE`
        : "";
    const ledger24hText =
      typeof this.ledger24hTotal === "number" &&
      Number.isFinite(this.ledger24hTotal) &&
      this.ledger24hTotal > 0
        ? formatCost(this.ledger24hTotal)
        : null;
    const phaseSpectrum = summarizeTurnPhaseSpectrum({
      phaseHistory: cockpit?.phaseHistory,
      phase: cockpit?.phase,
      phaseStartedAt: cockpit?.phaseStartedAt,
      isWorking,
      now,
    });
    const hasSubCostBar =
      costRollup.subCount > 0 &&
      typeof costRollup.totalCost === "number" &&
      costRollup.totalCost > 0;
    const mainCostPct = hasSubCostBar
      ? Math.max(0, Math.min(100, ((costRollup.mainCost ?? 0) / costRollup.totalCost) * 100))
      : 0;
    const subCostPct = hasSubCostBar
      ? Math.max(0, Math.min(100 - mainCostPct, (costRollup.subCost / costRollup.totalCost) * 100))
      : 0;

    const unitDecalPath = "mods/pi-deck/icons/mecha-unit-02.svg";
    const unitDecalColor =
      darkState.mode === "alert"
        ? t.blocked
        : isWorking
          ? t.working
          : t.accent;

    return div()
      .id("deck-cockpit-card")
      .on_size_change((sz, cx) => {
        if (this.closed) return;
        const w = toLayoutPx(sz.width);
        if (Math.abs((this.cockpitWidth ?? 0) - w) >= 4) {
          this.cockpitWidth = w;
          cx.notify();
        }
      })
      .relative()
      .w_full()
      .flex_none()
      .overflow_hidden()
      .shadow_xl()
      .child(
        renderCarbonCockpitFrame({
          cutX: 4.5,
          cutY: cardCutY,
          fillFrom: pal.carbonFrom,
          fillTo: pal.carbonTo,
          borderCol:
            darkState.mode === "alert"
              ? withAlpha(t.blocked, "99")
              : isWorking
                ? withAlpha(t.working, "88")
                : withAlpha(t.accent, "5c"),
          accentCol:
            darkState.mode === "alert"
              ? t.blocked
              : isWorking
                ? t.working
                : t.accent,
          leftRailCol:
            darkState.mode === "alert"
              ? t.blocked
              : isWorking
                ? t.working
                : withAlpha(t.accent, "e8"),
          leftRailPulse:
            (isWorking || darkState.mode === "alert") && mp.ambient
              ? {
                  from: 0.4,
                  to: 1.0,
                  period: darkState.mode === "alert" ? 720 : 1200,
                  easing: "ease-in-out",
                }
              : standbyBreathSpec(mp, "leftRail"),
          slashCol:
            ambientKind === "danger" || ambientKind === "blocked" || pendingAsk
              ? withAlpha(t.ansi1, "14")
              : null,
          topWashCol: null,
        }),
      )
      // Giant edge-bleed stenciled mecha unit decal (cropped cleanly by #deck-cockpit-card overflow_hidden)
      .child(
        svg(unitDecalPath)
          .absolute()
          .right(-14)
          .top(138)
          .w(196)
          .h(134)
          .text_color(unitDecalColor)
          .opacity(0.24),
      )
      // Upper-right NERV armor-lock hazard strip (tucked cleanly inside pt(11) top margin)
      .child(
        div()
          .absolute()
          .top(2.5)
          .right(22)
          .child(
            renderHazardChevronStrip({
              width: 32,
              height: 3,
              col: withAlpha(
                darkState.mode === "alert"
                  ? t.blocked
                  : isWorking
                    ? t.working
                    : t.accent,
                "cc",
              ),
            }),
          ),
      )
      // Main cockpit payload: Bay 01 · FCS OPTICS (Header + Master Switch + Monolithic Visor)
      .child(
        v_flex()
          .relative()
          .w_full()
          .min_w(0)
          .px(12)
          .pt(10)
          .pb(12)
          .gap(0)
          // Bay 01 Stencil Header (18px)
          .child(
            (() => {
              const isAlert = darkState.mode === "alert" || Boolean(pendingAsk);
              const bay1Active = isWorking || isAlert;
              const bay1Status = isAlert ? "ALERT" : isWorking ? "ENGAGED" : "STANDBY";
              const bay1Col = isAlert ? t.blocked : isWorking ? t.working : "#6d7583";
              const bay1Accent = isAlert ? t.blocked : isWorking ? t.working : t.accent;
              const bay1Pulse =
                bay1Active && mp.ambient
                  ? {
                      from: 0.3,
                      to: 1.0,
                      period: isAlert ? 700 : 1100,
                      easing: "ease-in-out",
                    }
                  : null;
              return renderBayHeader({
                id: "deck-bay01-header",
                index: "01",
                label: "FCS OPTICS",
                active: bay1Active,
                activeCol: bay1Accent,
                right: renderBayStatusPill({
                  label: bay1Status,
                  color: bay1Col,
                  dotColor: bay1Active ? bay1Col : "#525a68",
                  borderColor: bay1Active ? withAlpha(bay1Col, "55") : "#ffffff14",
                  pulse: bay1Pulse,
                }),
              });
            })(),
          )
          .child(div().w_full().h(8).flex_none())
          // Row 1: 32px FCS Master Switch Control Strip (Recessed Laser Model Plate + Chamfered Armed Toggle)
          .child(
            (() => {
              const canPaint = typeof PathBuilder?.stroke === "function";
              const stop = (_e, cx) => cx.stop_propagation();
              const activeTier = tierItems.find((x) => Boolean(x.active)) ?? null;
              const armedTier = armedTierCmd
                ? tierItems.find((x) => x.cmdName === armedTierCmd) ?? null
                : null;
              const hasDetentPopover = tierItems.length > 0 || hasPromptBar || isWorking;
              const bladeIdleBreath = standbyBreathSpec(mp, "modelBlade");
              const modelLedCol = pendingAsk
                ? t.blocked
                : isWorking
                  ? t.working
                  : bladeIdleBreath
                    ? withAlpha(t.accent, "cc")
                    : "#4f5766";
              const modelBladeLoop =
                (isWorking || Boolean(pendingAsk)) && mp.ambient
                  ? {
                      from: 0.3,
                      to: 1.0,
                      period: pendingAsk ? 720 : 950,
                      easing: "ease-in-out",
                    }
                  : bladeIdleBreath;
              const isPinnedNow = Boolean(this.pinnedId && this.targetId === this.pinnedId);
              const compactAction = (cx) => {
                if (!this.targetId) return;
                this.sendBridgeCommand(
                  this.targetId,
                  { type: "run_slash", command: "compact", mode: "send" },
                  cx,
                  "Compact failed",
                );
              };

              const thinkingBarsLit = (() => {
                if (!thinkingLower || thinkingLower === "off" || thinkingLower === "none") return 0;
                if (thinkingLower === "minimal" || thinkingLower === "low") return 1;
                if (thinkingLower === "medium") return 2;
                return 3;
              })();
              const thinkingBarCol = isWorking
                ? phaseLaserCol
                : (t.accent || "#e35d3c");

              const modelKeycap = h_flex()
                .id("deck-model-identity-keycap")
                .w_full()
                .h(30)
                .relative()
                .bg("#05070b")
                .border_1()
                .border_color("#ffffff16")
                .px(9)
                .gap(6)
                .items_center()
                .overflow_hidden()
                .cursor_pointer()
                .hover((s) => s.bg("#0c0f17").border_color("#ffffff30"))
                // Left 3px full-height pulsing status blade
                .child(
                  div()
                    .absolute()
                    .left(0)
                    .top(0)
                    .bottom(0)
                    .w(3)
                    .bg(modelLedCol)
                    .when(Boolean(modelBladeLoop), (d) =>
                      d.loop("opacity", modelBladeLoop),
                    ),
                )
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .truncate()
                    .font_family(displayFont())
                    .text_size(11.5)
                    .font_weight(700)
                    .line_height(1.1)
                    .text_color("#eceae4")
                    .child(modelName),
                )
                // Right: 3-Bar Stepped Physical Thinking Indicator (4px, 8px, 12px)
                .child(
                  h_flex()
                    .items_end()
                    .gap(1.5)
                    .flex_none()
                    .h(12)
                    .child(
                      div()
                        .w(2.5)
                        .h(4)
                        .bg(thinkingBarsLit >= 1 ? thinkingBarCol : "#ffffff1a")
                        .when(thinkingBarsLit < 1, (b) => b.border_1().border_color("#ffffff12")),
                    )
                    .child(
                      div()
                        .w(2.5)
                        .h(8)
                        .bg(thinkingBarsLit >= 2 ? thinkingBarCol : "#ffffff1a")
                        .when(thinkingBarsLit < 2, (b) => b.border_1().border_color("#ffffff12")),
                    )
                    .child(
                      div()
                        .w(2.5)
                        .h(12)
                        .bg(thinkingBarsLit >= 3 ? thinkingBarCol : "#ffffff1a")
                        .when(thinkingBarsLit < 3, (b) => b.border_1().border_color("#ffffff12")),
                    ),
                );

              const buildModelLensContent = () =>
                renderOpticalLensShell({
                width: 310,
                accentCol: pendingAsk ? t.blocked : isWorking ? t.working : t.accent,
                eyebrow: `${providerName ? String(providerName).toUpperCase() : "MODEL"}${
                  turns > 0 ? ` · T#${String(turns).padStart(2, "0")}` : ""
                }`,
                title: modelName,
                badge: isCustomModel
                  ? "CUSTOM"
                  : pendingAsk
                    ? "ASK USER"
                    : isWorking
                      ? "LIVE"
                      : "IDLE",
                t,
                pal,
                body: [
                  h_flex()
                    .w_full()
                    .items_center()
                    .justify_between()
                    .gap(6)
                    .text_size(9.5)
                    .child(
                      div()
                        .text_color(t.muted)
                        .child(`Thinking: ${thinking ? String(thinking).toUpperCase() : "OFF"}`),
                    )
                    .when(Boolean(this.targetId), (el) =>
                      el.child(
                        div()
                          .text_color(isPinnedNow ? t.accent : pal.steel)
                          .child(isPinnedNow ? `[${this.targetId} · PINNED]` : `[${this.targetId}]`),
                      ),
                    ),
                  Boolean(tel.cwd || pathTail.fullPath)
                    ? div()
                        .w_full()
                        .truncate()
                        .text_size(9)
                        .text_color("#9096a2")
                        .child(tel.cwd || pathTail.fullPath)
                    : null,
                  h_flex()
                    .w_full()
                    .items_center()
                    .justify_between()
                    .gap(6)
                    .text_size(9)
                    .child(
                      div()
                        .text_color(freshness?.stale ? t.blocked : t.dim)
                        .child(
                          freshness?.stale
                            ? `Telemetry stale (${freshness.label || "old"})`
                            : `Sync: ${freshness?.label || "live"}`,
                        ),
                    )
                    .when(isCustomModel, (el) =>
                      el.child(
                        div()
                          .px(3)
                          .bg(withAlpha(t.ansi3, "22"))
                          .font_bold()
                          .text_color(t.ansi3)
                          .child("OUTSIDE TIER"),
                      ),
                    ),
                ],
                footer: [
                  isWorking && this.targetId
                    ? renderLensActionButton({
                        id: "deck-main-abort",
                        label: "ABORT ◼",
                        danger: true,
                        onClick: (_e, cx) => this.abortMainTurn(cx),
                        t,
                        pal,
                      })
                    : null,
                  this.targetId
                    ? renderLensActionButton({
                        id: "deck-model-lens-compact",
                        label: "COMPACT",
                        onClick: (_e, cx) => compactAction(cx),
                        t,
                        pal,
                      })
                    : null,
                  renderLensActionButton({
                    id: "deck-model-lens-ledger",
                    label: "LEDGER",
                    primary: false,
                    onClick: () => this.openLedgerModal(),
                    t,
                    pal,
                  }),
                ],
              });

              let tierDetentEl = null;
              if (hasDetentPopover) {
                const detentLabel = armedTierCmd
                  ? `↻ ${String(armedTierCmd).toUpperCase()}`
                  : activeTier
                    ? String(activeTier.cmdName).toUpperCase()
                    : tierItems.length > 0
                      ? "TIER"
                      : "CMD";
                const detentBg = armedTierCmd
                  ? t.working
                  : activeTier
                    ? t.accent
                    : undefined;
                const isDetentActive = Boolean(armedTierCmd || activeTier);
                const detentTrigger = h_flex()
                  .id("deck-tier-detent-switch")
                  .relative()
                  .flex_none()
                  .h(30)
                  .pl(10)
                  .pr(8)
                  .gap(4)
                  .items_center()
                  .cursor_pointer()
                  .overflow_hidden()
                  .hover((s) => s.opacity(0.9))
                  .child(
                    renderArmedToggleShell({
                      fillCol: detentBg || "#1a1f2b",
                      stripeCol: isDetentActive ? "#00000028" : "#ffffff08",
                      borderCol: isDetentActive ? "#ffffff55" : "#ffffff24",
                      active: isDetentActive,
                      canPaint,
                    }),
                  )
                  .child(div().absolute().top(0).left(0).right(0).h(1).bg("#ffffff3a"))
                  .child(div().absolute().bottom(0).left(0).right(0).h(1).bg("#00000046"))
                  .child(
                    h_flex()
                      .absolute()
                      .left(3.5)
                      .top("50%")
                      .mt(-4)
                      .gap(1)
                      .child(div().w(1).h(8).bg("#00000038"))
                      .child(div().w(1).h(8).bg("#ffffff24")),
                  )
                  .when(Boolean(armedTierCmd), (el) =>
                    el.child(
                      div()
                        .relative()
                        .size(4)
                        .flex_none()
                        .rounded_full()
                        .bg(pal.inkOnPlate)
                        .when(mp.ambient, (d) =>
                          d.loop("opacity", {
                            from: 0.25,
                            to: 1.0,
                            period: 650,
                            easing: "ease-in-out",
                          }),
                        ),
                    ),
                  )
                  .child(
                    div()
                      .relative()
                      .font_family(monoFont())
                      .text_size(9.5)
                      .font_bold()
                      .line_height(1.0)
                      .text_color(isDetentActive ? pal.inkOnPlate : pal.ink)
                      .child(detentLabel),
                  )
                  .child(
                    div()
                      .relative()
                      .font_family(monoFont())
                      .text_size(8.5)
                      .line_height(1.0)
                      .text_color(isDetentActive ? pal.inkOnPlate : "#9ea4b0")
                      .child("▾"),
                  );

                const fcCol =
                  fireState.state === "armed"
                    ? t.working
                    : fireState.state === "engaged"
                      ? (t.done ?? t.ansi2)
                      : t.ansi1;
                const fcLabel =
                  fireState.state === "armed"
                    ? "ARMED"
                    : fireState.state === "engaged"
                      ? "ENGAGED"
                      : "REJECTED";
                const fcDetail = fireState.message
                  ? ` · ${fireState.message}`
                  : fireState.cmdType
                    ? ` · ${String(fireState.cmdType).toUpperCase()}`
                    : "";

                const activeCaptionTier = armedTier || activeTier;
                const buildTierPopoverContent = () =>
                  renderOpticalLensShell({
                  width: 256,
                  accentCol: armedTierCmd ? t.working : t.accent,
                  eyebrow: "FIRE CONTROL // MODE",
                  title: activeTier
                    ? `/${String(activeTier.cmdName).toUpperCase()}`
                    : tierItems.length > 0
                      ? "CUSTOM MODEL"
                      : "SESSION COMMANDS",
                  badge: fireState.state !== "idle" ? fcLabel : null,
                  t,
                  pal,
                  body: [
                    tierItems.length > 0
                      ? v_flex()
                          .w_full()
                          .gap(4)
                          .child(
                            h_flex()
                              .id("deck-tier-row")
                              .w_full()
                              .flex_wrap()
                              .gap(4)
                              .children(
                                tierItems.map((item) => {
                                  const active = Boolean(item.active);
                                  const busy = this.tierBusyCmd === item.cmdName;
                                  const queued = armedTierCmd === item.cmdName;
                                  const labelText = `/${String(item.cmdName).toUpperCase()}`;
                                  return renderKeycap({
                                    id: `deck-tier-${item.cmdName}`,
                                    height: 22,
                                    px: 7,
                                    gap: 3,
                                    flex1: tierItems.length <= 4,
                                    engaged: (active && !queued) || queued,
                                    engagedBg: queued ? t.working : t.accent,
                                    engagedFg: pal.inkOnPlate,
                                    active: false,
                                    onMouseDown: stop,
                                    onClick: (_e, cx) => {
                                      cx?.stop_propagation?.();
                                      this.selectTier(item.cmdName, cx);
                                    },
                                    child: busy
                                      ? svg("mods/pi-deck/icons/spinner.svg")
                                          .size(10)
                                          .text_color(active || queued ? pal.inkOnPlate : t.accent)
                                          .when(mp.spin, (s) => s.spin(900))
                                      : div()
                                          .font_family(monoFont())
                                          .text_size(9.5)
                                          .font_bold()
                                          .text_color(
                                            active || queued ? pal.inkOnPlate : pal.ink,
                                          )
                                          .truncate()
                                          .child(queued ? `↻ ${labelText}` : labelText),
                                  });
                                }),
                              ),
                          )
                          .when(Boolean(activeCaptionTier), (el) =>
                            el.child(
                              div()
                                .w_full()
                                .text_size(8.5)
                                .text_color(t.muted)
                                .truncate()
                                .child(
                                  [
                                    `${activeCaptionTier.provider}/${activeCaptionTier.model}`,
                                    activeCaptionTier.thinking
                                      ? `(${activeCaptionTier.thinking})`
                                      : null,
                                  ]
                                    .filter(Boolean)
                                    .join(" "),
                                ),
                            ),
                          )
                      : null,
                    fireState.state !== "idle"
                      ? h_flex()
                          .w_full()
                          .px(6)
                          .py(3)
                          .gap(5)
                          .items_center()
                          .border_l(2)
                          .border_color(fcCol)
                          .bg(withAlpha(fcCol, "18"))
                          .child(
                            div()
                              .size(4)
                              .flex_none()
                              .rounded_full()
                              .bg(fcCol),
                          )
                          .child(
                            div()
                              .flex_1()
                              .min_w(0)
                              .text_size(8.5)
                              .font_bold()
                              .text_color(fcCol)
                              .truncate()
                              .child(`${fcLabel}${fcDetail}`),
                          )
                      : null,
                    isWorking
                      ? h_flex()
                          .w_full()
                          .pt(2)
                          .border_t(1)
                          .border_color("#ffffff12")
                          .child(
                            renderKeycap({
                              id: "deck-popover-abort-turn",
                              height: 22,
                              px: 8,
                              fullWidth: true,
                              active: true,
                              accentCol: t.ansi1 || t.blocked,
                              onMouseDown: stop,
                              onClick: (_e, cx) => {
                                cx?.stop_propagation?.();
                                this.abortMainTurn(cx);
                              },
                              child: h_flex()
                                .w_full()
                                .justify_center()
                                .items_center()
                                .font_family(monoFont())
                                .text_size(9)
                                .font_bold()
                                .text_color(t.ansi1 || t.blocked)
                                .child("ABORT TURN ◼"),
                            }),
                          )
                      : null,
                    hasPromptBar
                      ? v_flex()
                          .w_full()
                          .pt(3)
                          .gap(3)
                          .border_t(1)
                          .border_color("#ffffff12")
                          .child(
                            div()
                              .text_size(8)
                              .font_bold()
                              .text_color(t.dim)
                              .child("PROMPTS"),
                          )
                          .child(
                            h_flex()
                              .w_full()
                              .flex_wrap()
                              .gap(4)
                              .children(
                                tel.promptBar.map((item) => {
                                  const isProject = item.scope === "project";
                                  const hasHint = Boolean(item.argumentHint);
                                  return renderKeycap({
                                    id: `deck-prompt-${item.name}`,
                                    height: 20,
                                    px: 6,
                                    gap: 3,
                                    active: isProject,
                                    accentCol: isProject ? t.accent : undefined,
                                    onMouseDown: (e, cx) => {
                                      cx?.stop_propagation?.();
                                      if (e?.button === "right") {
                                        this.openCommandModal(item, this.targetId);
                                      }
                                    },
                                    onClick: (_e, cx) => {
                                      cx?.stop_propagation?.();
                                      if (hasHint) {
                                        this.openCommandModal(item, this.targetId);
                                      } else {
                                        this.sendBridgeCommand(
                                          this.targetId,
                                          { type: "run_slash", command: item.name, mode: "send" },
                                          cx,
                                          `/${item.name} failed`,
                                        );
                                      }
                                    },
                                    child: div()
                                      .font_family(monoFont())
                                      .text_size(8.5)
                                      .font_semibold()
                                      .text_color(isProject ? pal.ink : t.muted)
                                      .child(
                                        `▸ /${String(item.name).toUpperCase()}${hasHint ? "…" : ""}`,
                                      ),
                                  });
                                }),
                              ),
                          )
                      : null,
                  ],
                });

                tierDetentEl = wrapLazyPopoverLens({
                  owner: this,
                  stateKey: "_activePopoverId",
                  id: "deck-tier-popover",
                  anchor: "bottom_right",
                  trigger: detentTrigger,
                  buildContent: buildTierPopoverContent,
                });
              }

              const fcStripCol =
                fireState.state === "armed"
                  ? t.working
                  : fireState.state === "engaged"
                    ? (t.done ?? t.ansi2)
                    : t.ansi1;
              const fcStripLabel =
                fireState.state === "armed"
                  ? "ARMED"
                  : fireState.state === "engaged"
                    ? "ENGAGED"
                    : "REJECTED";
              const fcStripDetail = fireState.message
                ? ` · ${fireState.message}`
                : fireState.cmdType
                  ? ` · ${String(fireState.cmdType).toUpperCase()}`
                  : "";

              return v_flex()
                .w_full()
                .min_w(0)
                .gap(4)
                .child(
                  h_flex()
                    .w_full()
                    .h(32)
                    .min_w(0)
                    .gap(8)
                    .items_center()
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .child(
                          wrapLazyHoverLens({
                            owner: this,
                            stateKey: "_activeHoverLensId",
                            id: "deck-model-identity-lens",
                            anchor: "top_left",
                            openDelay: 120,
                            closeDelay: 220,
                            trigger: modelKeycap,
                            buildContent: buildModelLensContent,
                          }),
                        ),
                    )
                    .when(Boolean(tierDetentEl), (row) => row.child(tierDetentEl)),
                )
                .when(fireState.state !== "idle", (wrap) =>
                  wrap.child(
                    h_flex()
                      .id("deck-fire-control-status")
                      .w_full()
                      .h(16)
                      .px(5)
                      .gap(4)
                      .items_center()
                      .border_l(2)
                      .border_color(fcStripCol)
                      .bg(withAlpha(fcStripCol, "18"))
                      .child(
                        div()
                          .size(4)
                          .rounded_full()
                          .flex_none()
                          .bg(fcStripCol)
                          .when(fireState.state === "armed" && mp.ambient, (d) =>
                            d.loop("opacity", {
                              from: 0.25,
                              to: 1.0,
                              period: 650,
                              easing: "ease-in-out",
                            }),
                          ),
                      )
                      .child(
                        div()
                          .flex_1()
                          .min_w(0)
                          .font_family(monoFont())
                          .text_size(8.5)
                          .font_bold()
                          .text_color(fcStripCol)
                          .truncate()
                          .child(`${fcStripLabel}${fcStripDetail}`),
                      ),
                  ),
                );
            })(),
          )
          // Crisp 12px machined breathing zone between Master Switch and FCS Visor
          .child(
            v_flex()
              .w_full()
              .h(12)
              .flex_none()
              .justify_center()
              .child(div().w_full().h(1).bg("#ffffff12"))
              .child(div().w_full().h(1).bg("#00000066")),
          )
          // Row 2: Monolithic FCS Visor (Reactor Tachometer + Coaxial BURN×CACHE Bus + Fused Kinetic Scope)
          .child(
            renderMonolithicFcsVisor({
              tel,
              pct,
              tokensText: `${tel.context?.estimated ? "~" : ""}${tokensText}`,
              winText,
              freeText: freeShortText,
              contextTooltip: `Context ${tel.context?.estimated ? "~" : ""}${tokensText} / ${winText}${
                remainingText ? ` (${remainingText})` : ""
              }`,
              statusLabel: contextStatusLabel,
              color: barCol,
              compaction: cockpit?.compaction,
              compactionBudget,
              budget: compactionBudget,
              costRollup,
              turns,
              turnStartedAt: cockpit?.turnStartedAt ?? null,
              sessionStartedAt: tel?.startedAt ?? null,
              totalCostText,
              costInt,
              costDec,
              subCostText,
              ledger24hText,
              costTooltip,
              hasSubCostBar,
              mainCostPct,
              subCostPct,
              totalCostNum: costRollup.totalCost ?? 0,
              onOpenLedger: () => this.openLedgerModal(),
              onOpenCostLedger: () => this.openLedgerModal(),
              onCompact: (cx) => {
                if (!this.targetId) return;
                this.sendBridgeCommand(
                  this.targetId,
                  { type: "run_slash", command: "compact", mode: "send" },
                  cx,
                  "Compact failed",
                );
              },
              deck: this,
              cachePct,
              cacheParts,
              cacheSub,
              cacheFill,
              cacheBarCol,
              cacheTooltip,
              speedVal,
              speedParts,
              speedLive,
              speedActive,
              peakSpeedVal,
              idlePeakParts,
              ttftMs,
              ttftParts,
              toolCalls,
              toolErrors,
              osc,
              cockpit,
              freshness,
              phaseSpectrum,
              now,
              isWorking,
              tacticalAlert,
              visorWidth: this.cockpitWidth ? Math.max(180, this.cockpitWidth - 26) : 220,
              t,
              ts,
              mp,
            }),
          )
          // Row 3 (conditional): Chamfered Tactical Tool Scanner Blade
          .when(Boolean(activeTool), (el) =>
            el.child(
              v_flex()
                .w_full()
                .gap(0)
                .child(div().w_full().h(10).flex_none())
                .child(
              h_flex()
                .relative()
                .w_full()
                .h(24)
                .overflow_hidden()
                .child(
                  renderChamferFrame({
                    cutX: 2.6,
                    cutY: 25,
                    fillFrom: withAlpha(t.raised, "dd"),
                    fillTo: withAlpha(t.surface, "ee"),
                    fillAngle: 95,
                    borderCol: withAlpha(t.working, "55"),
                    accentCol: t.working,
                    slashCol: "#ffffff06",
                  }),
                )
                .when(isWorking && mp.ambient, (el) => {
                  const laserW = 64;
                  const laserEnd = Math.max(180, (this.panelWidth || 280) - 24);
                  return el.child(
                    div()
                      .absolute()
                      .top(0)
                      .left(-laserW)
                      .w(laserW)
                      .h(1.5)
                      .bg(phaseLaserCol)
                      .loop("left", {
                        from: -laserW,
                        to: laserEnd,
                        period: 1350,
                        easing: "linear",
                      }),
                  );
                })
                .child(
                  h_flex()
                    .relative()
                    .flex_1()
                    .min_w(0)
                    .px(7)
                    .gap(5)
                    .items_center()
                    .child(
                      div()
                        .size(4)
                        .flex_none()
                        .bg(t.working)
                        .when(mp.ambient, (d) =>
                          d.loop("opacity", { from: 0.35, to: 1.0, period: 950, easing: "ease-in-out" }),
                        ),
                    )
                    .child(
                      div()
                        .flex_none()
                        .px(4)
                        .bg(withAlpha(t.working, "28"))
                        .border_l(1.5)
                        .border_color(t.working)
                        .font_family(monoFont())
                        .text_size(ts.micro)
                        .font_bold()
                        .text_color(t.working)
                        .child(String(activeTool.name).toUpperCase()),
                    )
                    .when(Boolean(activeTool.target), (e) =>
                      e.child(
                        div()
                          .flex_1()
                          .min_w(0)
                          .font_family(monoFont())
                          .text_size(ts.label)
                          .text_color(t.foreground)
                          .truncate()
                          .child(activeTool.target),
                      ),
                    )
                    .when(!activeTool.target, (e) => e.child(div().flex_1()))
                    .when(activeToolElapsedMs !== null, (e) =>
                      e.child(
                        div()
                          .flex_none()
                          .font_family(monoFont())
                          .text_size(ts.label)
                          .font_bold()
                          .text_color(t.working)
                          .child(formatDuration(activeToolElapsedMs)),
                      ),
                    ),
                ),
                ),
            ),
          )
          // Row 3.5 (conditional): ask_user Inline Decision Alert Card
          .when(Boolean(pendingAsk), (el) => {
            const askOpts = Array.isArray(pendingAsk?.options) ? pendingAsk.options.slice(0, 6) : [];
            return el.child(
              v_flex()
                .w_full()
                .gap(0)
                .child(div().w_full().h(10).flex_none())
                .child(
              v_flex()
                .id("deck-pending-ask-card")
                .relative()
                .w_full()
                .overflow_hidden()
                .p(8)
                .gap(5)
                .child(
                  renderChamferFrame({
                    cutX: 3.2,
                    cutY: 10,
                    fillFrom: withAlpha(t.blocked, "22"),
                    fillTo: withAlpha(t.background, "f2"),
                    borderCol: withAlpha(t.blocked, "aa"),
                    accentCol: t.blocked,
                    slashCol: withAlpha(t.blocked, "14"),
                  }),
                )
                .child(
                  h_flex()
                    .relative()
                    .w_full()
                    .gap(5)
                    .items_center()
                    .child(
                      div()
                        .size(5)
                        .rounded_full()
                        .flex_none()
                        .bg(t.blocked)
                        .when(mp.ambient, (d) =>
                          d.loop("opacity", { from: 0.3, to: 1.0, period: 750, easing: "ease-in-out" }),
                        ),
                    )
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .font_family(monoFont())
                        .text_size(9.5)
                        .font_bold()
                        .text_color(t.blocked)
                        .truncate()
                        .child(pendingAsk.title || "DECISION REQUIRED // ASK_USER"),
                    )
                    .when((pendingAsk.questionCount ?? 1) > 1, (q) =>
                      q.child(
                        div()
                          .flex_none()
                          .font_family(monoFont())
                          .text_size(9)
                          .font_bold()
                          .text_color(t.muted)
                          .child(`${pendingAsk.questionCount}Q`),
                      ),
                    ),
                )
                .when(Boolean(pendingAsk.prompt), (q) =>
                  q.child(
                    div()
                      .relative()
                      .w_full()
                      .text_size(10.5)
                      .text_color(t.foreground)
                      .child(String(pendingAsk.prompt)),
                  ),
                )
                .when(askOpts.length > 0, (q) =>
                  q.child(
                    h_flex()
                      .relative()
                      .w_full()
                      .flex_wrap()
                      .gap(3.5)
                      .children(
                        askOpts.map((opt, idx) =>
                          div()
                            .id(`deck-ask-opt-${idx}`)
                            .px(5)
                            .py(1.5)
                            .border_1()
                            .border_color(withAlpha(t.blocked, "66"))
                            .bg(withAlpha(t.background, "cc"))
                            .font_family(monoFont())
                            .text_size(9)
                            .text_color(t.foreground)
                            .child(String(opt)),
                        ),
                      ),
                  ),
                )
                .child(
                  h_flex()
                    .relative()
                    .w_full()
                    .justify_end()
                    .child(
                      div()
                        .id("deck-ask-focus-btn")
                        .relative()
                        .h(20)
                        .px(8)
                        .overflow_hidden()
                        .font_family(monoFont())
                        .text_size(9)
                        .font_bold()
                        .text_color(t.foreground)
                        .flex()
                        .items_center()
                        .cursor_pointer()
                        .hover((s) => s.bg(withAlpha(t.blocked, "33")))
                        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                        .on_click(() => {
                          if (this.targetId) run("agent.focus", { terminal: this.targetId });
                        })
                        .child(
                          renderChamferFrame({
                            cutX: 12,
                            cutY: 26,
                            fillFrom: withAlpha(t.blocked, "38"),
                            borderCol: t.blocked,
                            accentCol: t.blocked,
                          }),
                        )
                        .child(div().relative().child("FOCUS TO ANSWER ▸")),
                    ),
                ),
                ),
            );
          }),
      );
  }

  renderPromptBar(promptBar, t) {
    if (!Array.isArray(promptBar) || promptBar.length === 0) return null;
    const pal = deckPalette(t);
    return h_flex()
      .w_full()
      .gap(4)
      .flex_wrap()
      .children(
        promptBar.map((item) => {
          const isProject = item.scope === "project";
          const hasHint = Boolean(item.argumentHint);
          const tip = [
            item.description,
            hasHint ? `Args: ${item.argumentHint}` : "Click to run · Right-click to draft",
            isProject ? "Project prompt" : "Global prompt",
          ]
            .filter(Boolean)
            .join(" · ");
          return div()
            .id(`deck-prompt-${item.name}`)
            .relative()
            .flex_none()
            .h(20)
            .px(6)
            .bg(withAlpha(t.surface, "88"))
            .border_1()
            .border_color(isProject ? withAlpha(t.accent, "44") : pal.hairlineSoft)
            .font_family(monoFont())
            .text_size(9)
            .font_semibold()
            .text_color(isProject ? pal.ink : t.muted)
            .flex()
            .items_center()
            .cursor_pointer()
            .hover((s) =>
              s
                .bg(withAlpha(t.foreground, "0d"))
                .border_color(pal.hairline)
                .text_color(pal.ink),
            )
            .tooltip(tip)
            .when(isProject, (el) =>
              el.child(
                div()
                  .absolute()
                  .left(0)
                  .top(0)
                  .bottom(0)
                  .w(2)
                  .bg(withAlpha(t.accent, "99")),
              ),
            )
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_mouse_down("right", (_e, cx) => {
              cx.stop_propagation();
              this.openCommandModal(item, this.targetId);
            })
            .on_click((_e, cx) => {
              if (hasHint) {
                this.openCommandModal(item, this.targetId);
              } else {
                this.sendBridgeCommand(
                  this.targetId,
                  { type: "run_slash", command: item.name, mode: "send" },
                  cx,
                  `/${item.name} failed`,
                );
              }
            })
            .child(
              div()
                .flex()
                .items_center()
                .gap(3)
                .child(
                  div()
                    .text_color(isProject ? t.accent : t.dim)
                    .child("▸"),
                )
                .child(
                  div().child(
                    `/${String(item.name).toUpperCase()}${hasHint ? "…" : ""}`,
                  ),
                ),
            );
        }),
      );
  }

  renderRolesDock(configuredRoles, workers, t) {
    if (!Array.isArray(configuredRoles) || configuredRoles.length === 0) return null;
    const pal = deckPalette(t);
    const validRoles = configuredRoles.filter((item) =>
      Boolean(typeof item === "string" ? item : item?.roleId || item?.id),
    );
    if (validRoles.length === 0) return null;
    const cols = computeRoleGridColumns(
      validRoles.length,
      Math.max(160, (this.cockpitWidth ?? this.panelWidth ?? 280) - 22),
    );
    const rows = [];
    for (let i = 0; i < validRoles.length; i += cols) {
      rows.push(validRoles.slice(i, i + cols));
    }
    const roleStats = summarizeRoleWorkers(validRoles, workers);
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));

    const renderBay = (roleItem, colIdx) => {
      const roleId =
        typeof roleItem === "string" ? roleItem : roleItem?.roleId || roleItem?.id || "";
      const rv = roleVisual(roleId);
      const roleLower = String(roleId).trim().toLowerCase();
      const roleCol =
        roleLower === "scout"
          ? pal.cool
          : roleLower === "implementer" || roleLower === "impl"
            ? t.accent
            : roleLower === "reviewer" || roleLower === "review"
              ? t.ansi5
              : (t[rv.colorKey] ?? t.accent);
      const callsign = String(rv.short || roleId).toUpperCase();
      const stats = roleStats[roleId] ?? { live: 0, working: 0, blocked: 0, settled: 0, total: 0 };
      const isHovered = this.hoveredRoleId === roleId;
      const hasLive = stats.live > 0;
      const isBlocked = stats.blocked > 0;
      const activeCol = isBlocked ? t.blocked : stats.working > 0 ? t.working : roleCol;

      return h_flex()
        .id(`deck-role-bay-${roleId}`)
        .relative()
        .flex_1()
        .min_w(0)
        .h(26)
        .overflow_hidden()
        .cursor_pointer()
        .when(colIdx > 0, (el) => el.border_l(1).border_color(pal.hairlineSoft))
        .when(hasLive, (el) => el.bg(withAlpha(activeCol, "14")))
        .when(!hasLive && isHovered, (el) => el.bg(withAlpha(t.foreground, "0a")))
        .on_hover((hovered, cx) => {
          const prev = this.hoveredRoleId;
          const next = hovered ? roleId : prev === roleId ? null : prev;
          if (next !== prev) {
            this.hoveredRoleId = next;
            cx.notify();
          }
        })
        .tooltip(
          `Dispatch to ${roleId}${hasLive ? ` · ${stats.live} active` : stats.settled > 0 ? ` · ${stats.settled} ran` : ""}`,
        )
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          this.openRoleDispatchModal(roleId, this.targetId);
          cx.notify();
        })
        .child(
          div()
            .id(`deck-role-rail-${roleId}`)
            .absolute()
            .top(0)
            .left(0)
            .right(0)
            .h(2)
            .bg(hasLive ? activeCol : isHovered ? withAlpha(roleCol, "aa") : withAlpha(roleCol, "38"))
            .when(hasLive && mp.ambient, (d) =>
              d.loop("opacity", {
                from: 0.45,
                to: 1.0,
                period: isBlocked ? 700 : 1200,
                easing: "ease-in-out",
              }),
            ),
        )
        .child(
          h_flex()
            .relative()
            .flex_1()
            .min_w(0)
            .px(6)
            .gap(4)
            .items_center()
            .child(
              div()
                .flex_none()
                .font_family(monoFont())
                .text_size(9)
                .font_bold()
                .text_color(hasLive ? activeCol : isHovered ? roleCol : pal.steel)
                .child(rv.glyph || "◈"),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .font_family(displayFont())
                .text_size(10)
                .font_weight(700)
                .text_color(isHovered || hasLive ? pal.ink : "#b4b0a6")
                .truncate()
                .child(callsign),
            )
            .child(
              isBlocked
                ? div()
                    .flex_none()
                    .when(mp.ambient, (d) =>
                      d.loop("opacity", { from: 0.45, to: 1.0, period: 700, easing: "ease-in-out" }),
                    )
                    .child(
                      renderInvertedPlate({
                        label: `!${stats.blocked}`,
                        bg: t.blocked,
                        fg: pal.inkOnPlate,
                        size: 8.5,
                        px: 4,
                        py: 0.5,
                      }),
                    )
                : stats.working > 0
                  ? div()
                      .flex_none()
                      .when(mp.ambient, (d) =>
                        d.loop("opacity", {
                          from: 0.5,
                          to: 1.0,
                          period: 1050,
                          easing: "ease-in-out",
                        }),
                      )
                      .child(
                        renderInvertedPlate({
                          label: String(stats.working),
                          bg: t.working,
                          fg: pal.inkOnPlate,
                          size: 8.5,
                          px: 4,
                          py: 0.5,
                        }),
                      )
                  : hasLive
                    ? renderInvertedPlate({
                        label: String(stats.live),
                        bg: activeCol,
                        fg: pal.inkOnPlate,
                        size: 8.5,
                        px: 4,
                        py: 0.5,
                      })
                    : stats.settled > 0
                      ? div()
                          .flex_none()
                          .font_family(monoFont())
                          .text_size(8.5)
                          .font_semibold()
                          .text_color(isHovered ? roleCol : t.dim)
                          .child(String(stats.settled))
                      : div()
                          .flex_none()
                          .font_family(monoFont())
                          .text_size(9)
                          .font_bold()
                          .text_color(isHovered ? roleCol : t.dim)
                          .child("▸"),
            ),
        );
    };

    return v_flex()
      .relative()
      .w_full()
      .flex_none()
      .bg("#07070ad4")
      .border_1()
      .border_color(pal.hairline)
      .overflow_hidden()
      .child(div().absolute().top(0).left(0).right(0).h(1).bg("#000000aa"))
      .children(
        rows.map((rowItems, rowIdx) => {
          const padCount = validRoles.length > cols ? Math.max(0, cols - rowItems.length) : 0;
          const row = h_flex()
            .w_full()
            .when(rowIdx > 0, (r) => r.border_t(1).border_color(pal.hairlineSoft))
            .children(rowItems.map((item, colIdx) => renderBay(item, colIdx)));
          for (let p = 0; p < padCount; p++) {
            row.child(div().flex_1().border_l(1).border_color(pal.hairlineSoft));
          }
          return row;
        }),
      );
  }

  renderBlockedBanner(blockedWorkers, now, t) {
    if (!Array.isArray(blockedWorkers) || blockedWorkers.length === 0) return null;
    const w = blockedWorkers[0];
    const rv = roleVisual(w.role);
    const elapsedMs =
      typeof w.durationMs === "number"
        ? w.durationMs
        : Math.max(0, now - (w.startedAt ?? now));
    return h_flex()
      .id(`deck-blocked-banner-${w.address || w.id}`)
      .relative()
      .w_full()
      .flex_none()
      .h(27)
      .px(8)
      .gap(6)
      .items_center()
      .overflow_hidden()
      .cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => {
        if (isInprocWorker(w)) {
          this.openWorkerDossier(w);
        } else if (w.address) {
          run("agent.focus", { terminal: w.address });
        }
      })
      .child(
        renderChamferFrame({
          cutX: 3,
          cutY: 24,
          fillFrom: withAlpha(t.blocked, "28"),
          fillTo: withAlpha(t.background, "cc"),
          borderCol: withAlpha(t.blocked, "99"),
          accentCol: t.blocked,
          slashCol: withAlpha(t.blocked, "20"),
        }),
      )
      .child(
        div()
          .size(6)
          .flex_none()
          .bg(t.blocked)
          .when((this._mp ?? motionPolicy(shared("pi-deck.motion"))).ambient, (d) =>
            d.loop("opacity", { from: 0.3, to: 1.0, period: 750, easing: "ease-in-out" }),
          ),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .font_family(monoFont())
          .text_size(9.5)
          .font_bold()
          .text_color(t.blocked)
          .truncate()
          .child(
            (() => {
              const ask = w.cockpit?.pendingAsk ?? null;
              const askSummary = ask
                ? String(ask.title || ask.prompt || "").replace(/\s+/g, " ").trim().slice(0, 60)
                : "";
              if (askSummary) {
                return `ASK // ${rv.short.toUpperCase()}: ${askSummary}`;
              }
              return blockedWorkers.length > 1
                ? `ALERT // ${blockedWorkers.length} UNITS BLOCKED (${rv.short.toUpperCase()})`
                : `ALERT // ${rv.short.toUpperCase()} [${w.address || w.termName}] BLOCKED`;
            })(),
          ),
      )
      .child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(9.5)
          .font_bold()
          .text_color(t.blocked)
          .child(formatDuration(elapsedMs)),
      );
  }

  renderHarnessTimeline(workers, now, t) {
    if (!Array.isArray(workers) || workers.length < 2) return null;
    const pal = deckPalette(t);
    const recentWorkers = [...workers]
      .filter((w) => w && typeof w.startedAt === "number" && Number.isFinite(w.startedAt) && w.startedAt > 0)
      .sort((a, b) => a.startedAt - b.startedAt)
      .slice(-6);
    if (recentWorkers.length < 2) return null;
    const timeline = buildWorkerTimeline(recentWorkers, now);
    if (timeline.items.length < 2) return null;
    const items = [...timeline.items].reverse();
    const laneLabels = formatSequencerLaneLabels(items, workers);
    const workerByKey = new Map();
    for (const w of recentWorkers) {
      const id = w.id || w.address || w.termName;
      if (id) workerByKey.set(`${id}-${w.startedAt}`, w);
    }

    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
    const hasLive = items.some((it) => it.status === "working" || it.status === "blocked");
    const hasBlocked = items.some((it) => it.status === "blocked");
    const peakConcurrency = computeSequencerPeakConcurrency(items);
    const ruler = formatSequencerRuler(timeline.spanMs, hasLive);
    const headerAccent = hasBlocked ? t.blocked : hasLive ? t.working : pal.steel;
    const beamW = hasLive ? 28 : 22;
    const tickCol = withAlpha(pal.steel, "55");

    return v_flex()
      .relative()
      .w_full()
      .flex_none()
      .overflow_hidden()
      .bg(pal.wellBg)
      .border_1()
      .border_color(hasLive ? withAlpha(headerAccent, "66") : pal.hairline)
      .px(8)
      .py(7)
      .gap(4.5)
      // Top inset shadow hairline
      .child(div().absolute().top(0).left(0).right(0).h(1).bg("#00000088"))
      // 3px optical corner ticks
      .child(div().absolute().top(0).left(0).w(3).h(1).bg(tickCol))
      .child(div().absolute().top(0).left(0).w(1).h(3).bg(tickCol))
      .child(div().absolute().top(0).right(0).w(3).h(1).bg(tickCol))
      .child(div().absolute().top(0).right(0).w(1).h(3).bg(tickCol))
      .child(div().absolute().bottom(0).left(0).w(3).h(1).bg(tickCol))
      .child(div().absolute().bottom(0).left(0).w(1).h(3).bg(tickCol))
      .child(div().absolute().bottom(0).right(0).w(3).h(1).bg(tickCol))
      .child(div().absolute().bottom(0).right(0).w(1).h(3).bg(tickCol))
      .child(
        h_flex()
          .relative()
          .w_full()
          .items_center()
          .gap(5)
          .child(
            hasLive
              ? div()
                  .size(4.5)
                  .rounded_full()
                  .bg(headerAccent)
                  .when(mp.ambient, (d) =>
                    d.loop("opacity", {
                      from: 0.3,
                      to: 1.0,
                      period: hasBlocked ? 700 : 1050,
                      easing: "ease-in-out",
                    }),
                  )
              : div()
                  .font_family(monoFont())
                  .text_size(9)
                  .font_bold()
                  .text_color(t.accent)
                  .child("◇"),
          )
          .child(
            div()
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .text_color(headerAccent)
              .child(hasLive ? "SEQ // LIVE" : "SEQ // TRACE"),
          )
          .when(hasLive && mp.frames, (el) =>
            el.child(
              div()
                .font_family(monoFont())
                .text_size(9)
                .text_color(withAlpha(headerAccent, "bb"))
                .frames(["▸▹", "▹▸", "▸▸", "▹▹"], 360)
                .child("▸▹"),
            ),
          )
          .child(div().flex_1())
          .child(
            div()
              .px(4)
              .py(0.5)
              .bg(peakConcurrency >= 2 ? withAlpha(headerAccent, "1c") : withAlpha(t.surface, "aa"))
              .border_1()
              .border_color(
                peakConcurrency >= 2 ? withAlpha(headerAccent, "66") : withAlpha(t.border, "66"),
              )
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .text_color(peakConcurrency >= 2 ? headerAccent : t.muted)
              .child(`×${peakConcurrency}`),
          )
          .child(
            div()
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .text_color(t.muted)
              .child(formatDuration(timeline.spanMs)),
          ),
      )
      .child(
        v_flex()
          .relative()
          .w_full()
          .gap(3)
          .child(
            div()
              .id("deck-seq-grid")
              .absolute()
              .top(0)
              .bottom(0)
              .left(64)
              .right(34)
              .overflow_hidden()
              .on_size_change((sz, cx) => {
                if (this.closed) return;
                const w = toLayoutPx(sz.width);
                if (Math.abs((this.seqTrackWidth ?? 0) - w) >= 4) {
                  this.seqTrackWidth = w;
                  cx.notify();
                }
              })
              .children(
                [0, 25, 50, 75, 100].map((pct) => {
                  const tick = div()
                    .absolute()
                    .top(0)
                    .bottom(0)
                    .w(1)
                    .bg(withAlpha(t.border, pct === 50 ? "55" : "30"));
                  return pct === 100
                    ? tick.right(0)
                    : pct === 0
                      ? tick.left(0)
                      : tick.left(`${pct}%`);
                }),
              )
              .when(hasLive, (el) =>
                el
                  .child(
                    div()
                      .absolute()
                      .top(0)
                      .bottom(0)
                      .right(0)
                      .w(1.5)
                      .bg(headerAccent)
                      .when(mp.ambient, (d) =>
                        d.loop("opacity", {
                          from: 0.45,
                          to: 1.0,
                          period: 1100,
                          easing: "ease-in-out",
                        }),
                      ),
                  )
                  .child(
                    div()
                      .absolute()
                      .top(0)
                      .bottom(0)
                      .right(1)
                      .w(16)
                      .child(renderGradientOverlay(90, "#00000000", withAlpha(headerAccent, "28"))),
                  ),
              )
              .when(mp.ambient && Boolean(this.seqTrackWidth) && this.seqTrackWidth > 44, (el) => {
                const beamPeak = withAlpha(hasLive ? headerAccent : t.accent, hasLive ? "22" : "10");
                const halfBeam = Math.max(8, Math.round(beamW / 2));
                return el.child(
                  div()
                    .absolute()
                    .top(0)
                    .bottom(0)
                    .w(halfBeam * 2)
                    .child(
                      div()
                        .absolute()
                        .top(0)
                        .bottom(0)
                        .left(0)
                        .w(halfBeam)
                        .child(renderGradientOverlay(90, "#00000000", beamPeak)),
                    )
                    .child(
                      div()
                        .absolute()
                        .top(0)
                        .bottom(0)
                        .right(0)
                        .w(halfBeam)
                        .child(renderGradientOverlay(90, beamPeak, "#00000000")),
                    )
                    .loop("left", {
                      from: -halfBeam * 2,
                      to: Math.round(this.seqTrackWidth),
                      period: hasLive ? 2800 : 5400,
                      easing: "linear",
                    }),
                );
              }),
          )
          .children(
            items.map((item, idx) => {
              const laneKey = `${item.id || "w"}-${item.startedAt}-${idx}`;
              const rv = roleVisual(item.role);
              const roleCol = t[rv.colorKey] ?? t.accent;
              const isLive = item.status === "working" || item.status === "blocked";
              const isHovered = this.hoveredSeqId === laneKey;
              const workerObj = workerByKey.get(`${item.id}-${item.startedAt}`) ?? null;
              const roleLower = String(item.role || "").toLowerCase();
              const isReadOrScout =
                roleLower.includes("scout") ||
                roleLower.includes("research") ||
                roleLower.includes("explor") ||
                rv.short === "SCOUT" ||
                workerObj?.writable === false;
              const barCol =
                item.status === "working"
                  ? t.working
                  : item.status === "blocked"
                    ? t.blocked
                    : item.status === "error"
                      ? t.ansi1
                      : item.status === "timeout" || item.status === "aborted"
                        ? t.ansi3
                        : isReadOrScout
                          ? pal.cool
                          : pal.steel;
              const shortLabel = laneLabels[idx] || rv.short.toUpperCase();
              const phaseSegs = buildSequencerPhaseSegments(
                workerObj?.cockpit?.phaseHistory,
                item.startedAt,
                item.endAt ?? now,
              );
              const phaseSegColor = (kind) => {
                if (kind === "thinking") return withAlpha(pal.steel, "cc");
                if (kind === "tool_read") return pal.cool;
                if (kind === "tool_write") return t.accent;
                if (kind === "tool_exec") return t.working;
                if (kind === "streaming") return t.working;
                if (kind === "blocked") return t.blocked;
                return barCol;
              };
              const barGeom = computeSequencerBarLayout(
                item.leftPct,
                item.widthPct,
                this.seqTrackWidth,
                6,
              );
              const bar = div()
                .id(`deck-seq-bar-${laneKey}`)
                .absolute()
                .top(0)
                .bottom(0)
                .bg(withAlpha(barCol, isHovered ? "44" : "2c"))
                .when(phaseSegs.length === 0, (el) =>
                  el.child(
                    renderGradientOverlay(
                      90,
                      withAlpha(barCol, isHovered ? "55" : "38"),
                      withAlpha(barCol, isHovered ? "ee" : "cc"),
                    ),
                  ),
                )
                .when(phaseSegs.length > 0, (el) =>
                  el.children(
                    phaseSegs.map((seg) =>
                      div()
                        .absolute()
                        .top(0)
                        .bottom(0)
                        .left(`${seg.leftPct.toFixed(1)}%`)
                        .w(`${Math.max(1.5, seg.widthPct).toFixed(1)}%`)
                        .bg(phaseSegColor(seg.kind)),
                    ),
                  ),
                )
                .child(
                  div()
                    .absolute()
                    .top(0)
                    .bottom(0)
                    .left(0)
                    .w(1.5)
                    .bg(withAlpha(barCol, "ee")),
                )
                .child(
                  isLive
                    ? div()
                        .absolute()
                        .top(0)
                        .bottom(0)
                        .right(0)
                        .w(2.5)
                        .bg(t.foreground)
                        .when(mp.ambient, (d) =>
                          d.loop("opacity", {
                            from: 0.38,
                            to: 1.0,
                            period: item.status === "blocked" ? 700 : 1000,
                            easing: "ease-in-out",
                          }),
                        )
                    : item.status === "error" ||
                        item.status === "timeout" ||
                        item.status === "aborted"
                      ? div().absolute().top(0).bottom(0).right(0).w(2).bg(barCol)
                      : div()
                          .absolute()
                          .top(0)
                          .bottom(0)
                          .right(0)
                          .w(1.5)
                          .bg(withAlpha(t.foreground, isHovered ? "dd" : "88")),
                );
              if (barGeom) {
                bar
                  .left(barGeom.left)
                  .w(barGeom.width)
                  .when(mp.spring, (d) =>
                    d
                      .spring("left", { response: 300, damping: 0.86 })
                      .spring("width", { response: 300, damping: 0.86 }),
                  );
              } else {
                bar.left(`${item.leftPct.toFixed(1)}%`).w(`${item.widthPct.toFixed(1)}%`);
              }

              return h_flex()
                .id(`deck-tl-${laneKey}`)
                .relative()
                .w_full()
                .h(15)
                .gap(0)
                .items_center()
                .cursor_pointer()
                .when(isHovered, (el) => el.bg(withAlpha(barCol, "10")))
                .on_hover((hovered, cx) => {
                  const prev = this.hoveredSeqId;
                  const next = hovered ? laneKey : prev === laneKey ? null : prev;
                  if (next !== prev) {
                    this.hoveredSeqId = next;
                    cx.notify();
                  }
                })
                .tooltip(
                  [
                    item.title || `${item.termName} (${item.role})`,
                    item.title ? `${item.termName} (${item.role})` : null,
                    item.address,
                    workerObj?.reused ? "reused" : null,
                    formatDuration(item.durationMs),
                    item.status,
                    workerObj?.taskPreview && workerObj.taskPreview !== item.title
                      ? workerObj.taskPreview
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                )
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => {
                  if (workerObj) {
                    this.openWorkerDossier(workerObj, workers, this.currentTelemetry()?.touched ?? null);
                    cx.notify();
                  }
                })
                .child(
                  div()
                    .w(2)
                    .h(15)
                    .mr(4)
                    .flex_none()
                    .flex()
                    .items_center()
                    .child(
                      div()
                        .id(`deck-seq-blade-${laneKey}`)
                        .w(2)
                        .h(isHovered ? 13 : isLive ? 9 : 0)
                        .bg(barCol)
                        .when(mp.spring, (d) =>
                          d.spring("height", { response: 190, damping: 0.85 }),
                        ),
                    ),
                )
                .child(
                  div()
                    .w(52)
                    .mr(5)
                    .flex_none()
                    .font_family(monoFont())
                    .text_size(9)
                    .font_bold()
                    .text_color(isHovered ? t.foreground : roleCol)
                    .truncate()
                    .child(shortLabel),
                )
                .child(
                  div()
                    .relative()
                    .flex_1()
                    .h(8)
                    .bg(withAlpha(t.background, "eb"))
                    .border_1()
                    .border_color(isHovered ? withAlpha(barCol, "66") : withAlpha(t.border, "55"))
                    .overflow_hidden()
                    .child(
                      div()
                        .absolute()
                        .left(0)
                        .right(0)
                        .top(3)
                        .h(1)
                        .bg(withAlpha(t.border, "26")),
                    )
                    .child(bar),
                )
                .child(
                  div()
                    .w(28)
                    .ml(5)
                    .flex_none()
                    .flex()
                    .justify_end()
                    .overflow_hidden()
                    .font_family(monoFont())
                    .text_size(9)
                    .font_bold()
                    .text_color(isHovered || isLive ? t.foreground : t.muted)
                    .truncate()
                    .child(formatDuration(item.durationMs)),
                );
            }),
          ),
      )
      .child(
        h_flex()
          .relative()
          .w_full()
          .pl(64)
          .pr(34)
          .pt(1)
          .items_center()
          .child(
            div()
              .font_family(monoFont())
              .text_size(9)
              .text_color(t.dim)
              .child(ruler.start),
          )
          .child(div().flex_1())
          .child(
            div()
              .font_family(monoFont())
              .text_size(9)
              .text_color(t.dim)
              .child(ruler.mid),
          )
          .child(div().flex_1())
          .child(
            (() => {
              const endEl = div()
                .font_family(monoFont())
                .text_size(9)
                .text_color(hasLive ? headerAccent : t.dim)
                .child(ruler.end);
              return hasLive ? endEl.font_bold() : endEl;
            })(),
          ),
      );
  }

  renderLiveWorkerCard(w, allWorkers, mainTouched, t) {
    const rv = roleVisual(w.role);
    const roleCol = t[rv.colorKey] ?? t.accent;
    const isBlocked = w.status === "blocked";
    const isInproc = isInprocWorker(w);
    const isQueued = w.dagState === "queued";
    const isVerifying = w.dagState === "verifying";
    const elapsedMs =
      typeof w.durationMs === "number"
        ? w.durationMs
        : Math.max(0, Date.now() - (w.startedAt ?? Date.now()));
    const confirmingKill = this.confirmKillAddr === w.address;
    const ctxPct =
      typeof w.subContextPercent === "number" && Number.isFinite(w.subContextPercent)
        ? Math.max(0, Math.min(100, w.subContextPercent))
        : null;
    const ctxCol = t[computeContextTone(ctxPct)] ?? contextBarColor(ctxPct, t);
    const touchedCount = w.subTouchedTotals?.files ?? 0;

    const pal = deckPalette(t);
    const btnKey = w.id || w.address || w.termName;
    const cardBtn = (id, label, danger, onClick) =>
      div()
        .id(id)
        .h(18)
        .px(6)
        .font_family(monoFont())
        .text_size(9)
        .font_semibold()
        .text_color(danger ? t.ansi1 : t.muted)
        .bg(danger ? withAlpha(t.ansi1, "1e") : pal.wellBg)
        .border_1()
        .border_color(danger ? withAlpha(t.ansi1, "77") : pal.hairline)
        .hover((s) =>
          s
            .bg(danger ? withAlpha(t.ansi1, "32") : withAlpha(t.surface, "ee"))
            .border_color(danger ? t.ansi1 : withAlpha(t.accent, "66"))
            .text_color(danger ? t.ansi1 : pal.ink),
        )
        .flex()
        .items_center()
        .cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onClick(cx);
        })
        .child(label);

    const podAccent = isBlocked ? t.blocked : roleCol;
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));

    return v_flex()
      .id(`deck-worker-${btnKey}`)
      .relative()
      .w_full()
      .flex_none()
      .overflow_hidden()
      .cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.openWorkerDossier(w, allWorkers, mainTouched))
      .child(
        renderChamferFrame({
          cutX: 3.4,
          cutY: 11.5,
          fillFrom: withAlpha(t.raised, "dd"),
          fillTo: withAlpha(t.surface, "f2"),
          fillAngle: 135,
          borderCol: withAlpha(podAccent, "66"),
          accentCol: podAccent,
          leftRailCol: podAccent,
          leftRailPulse: mp.ambient,
          checkerCol: null,
          slashCol: isBlocked ? withAlpha(t.blocked, "18") : null,
        }),
      )
      .child(
        v_flex()
          .relative()
          .w_full()
          .min_w(0)
          .px(9)
          .py(7)
          .gap(4.5)
          // Row 1: Role + Name + Address + RW/RO + Elapsed
          .child(
            h_flex()
              .w_full()
              .gap(5)
              .items_center()
              .child(
                (() => {
                  const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
                  return isQueued
                    ? div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(9.5)
                        .font_bold()
                        .text_color(pal.steel)
                        .child("◇")
                    : isBlocked
                      ? div()
                          .size(5.5)
                          .flex_none()
                          .bg(t.blocked)
                          .when(mp.ambient, (d) =>
                            d.loop("opacity", { from: 0.3, to: 1.0, period: 750, easing: "ease-in-out" }),
                          )
                      : div()
                          .size(5)
                          .flex_none()
                          .bg(t.working)
                          .when(mp.ambient, (d) =>
                            d.loop("opacity", { from: 0.35, to: 1.0, period: 1050, easing: "ease-in-out" }),
                          );
                })(),
              )
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .font_family(monoFont())
                  .text_size(10.5)
                  .font_bold()
                  .text_color(pal.ink)
                  .truncate()
                  .child(w.title || String(w.termName || rv.short).toUpperCase()),
              )
              .when(isInproc || Boolean(w.address), (el) => {
                const badgeCol = isInproc ? pal.cool : roleCol;
                const badgeLabel = isInproc
                  ? w.isolation === "overlay"
                    ? "⚡ INPROC·OVL"
                    : "⚡ INPROC"
                  : w.address;
                return el.child(
                  div()
                    .flex_none()
                    .px(4)
                    .bg(withAlpha(badgeCol, isInproc ? "1c" : "24"))
                    .border_l(1.5)
                    .border_color(badgeCol)
                    .font_family(monoFont())
                    .text_size(9)
                    .font_bold()
                    .text_color(badgeCol)
                    .child(badgeLabel),
                );
              })
              .child(
                div()
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(9)
                  .font_bold()
                  .text_color(w.writable ? t.ansi2 : t.dim)
                  .child(w.writable ? "RW" : "RO"),
              )
              .child(
                isQueued
                  ? div()
                      .flex_none()
                      .font_family(monoFont())
                      .text_size(9)
                      .font_bold()
                      .text_color(pal.steel)
                      .child("QUEUED")
                  : isVerifying
                    ? div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(9)
                        .font_bold()
                        .text_color(t.ansi3 ?? t.warning ?? t.blocked)
                        .when(mp.ambient, (d) =>
                          d.loop("opacity", { from: 0.45, to: 1.0, period: 700, easing: "ease-in-out" }),
                        )
                        .child("VERIFY")
                    : div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(9.5)
                        .font_bold()
                        .text_color(isBlocked ? t.blocked : t.working)
                        .child(formatDuration(elapsedMs)),
              ),
          )
          // Row 2: Task preview
          .when(Boolean(w.taskPreview), (e) =>
            e.child(
              div()
                .w_full()
                .text_size(10.5)
                .text_color(t.muted)
                .truncate()
                .child(w.taskPreview),
            ),
          )
          // Row 3: Compact metadata (left) + Actions (right)
          .child(
            h_flex()
              .w_full()
              .gap(5)
              .items_center()
              .child(
                h_flex()
                  .flex_1()
                  .min_w(0)
                  .gap(5)
                  .items_center()
                  .font_family(monoFont())
                  .text_size(9)
                  .text_color(t.dim)
                  .when(w.turn > 0, (el) =>
                    el.child(
                      div()
                        .flex_none()
                        .text_color(t.muted)
                        .child(`T${w.turn}${w.maxTurnsHint ? `/${w.maxTurnsHint}` : ""}`),
                    ),
                  )
                  .when(touchedCount > 0, (el) =>
                    el.child(
                      div()
                        .flex_none()
                        .text_color(t.muted)
                        .child(`${touchedCount}F`),
                    ),
                  )
                  .when(Boolean(w.cockpit?.activeTool?.name), (el) => {
                    const toolCount = Array.isArray(w.cockpit?.activeTools)
                      ? w.cockpit.activeTools.length
                      : 1;
                    return el.child(
                      div()
                        .flex_none()
                        .px(3)
                        .bg(withAlpha(t.working, "20"))
                        .text_color(t.working)
                        .font_bold()
                        .child(
                          `${String(w.cockpit.activeTool.name).toUpperCase()}${toolCount > 1 ? ` ×${toolCount}` : ""}`,
                        ),
                    );
                  })
                  .when(
                    typeof w.cockpit?.tokPerSec === "number" &&
                      Number.isFinite(w.cockpit.tokPerSec) &&
                      w.cockpit.tokPerSec > 0,
                    (el) =>
                      el.child(
                        div()
                          .flex_none()
                          .text_color(w.cockpit.tokPerSecLive ? t.working : t.muted)
                          .child(formatTokPerSec(w.cockpit.tokPerSec)),
                      ),
                  )
                  .when(Boolean(w.subModel), (el) =>
                    el.child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .truncate()
                        .child(w.subModel),
                    ),
                  ),
              )
              .when(Boolean(w.isLive && w.address && !isInproc), (e) =>
                e.child(
                  h_flex()
                    .flex_none()
                    .gap(3.5)
                    .items_center()
                    .child(
                      cardBtn(`dw-f-${btnKey}`, "FOCUS", false, () =>
                        run("agent.focus", { terminal: w.address }),
                      ),
                    )
                    .child(
                      cardBtn(`dw-p-${btnKey}`, "PEEK", false, () =>
                        run("terminal.peek", { terminal: w.address }),
                      ),
                    )
                    .child(
                      cardBtn(
                        `dw-k-${btnKey}`,
                        confirmingKill ? "KILL?" : "×",
                        confirmingKill,
                        (cx) => this.killWorker(w.address, cx),
                      ),
                    ),
                ),
              )
              .when(isInproc, (e) =>
                e.child(
                  cardBtn(`dw-i-${btnKey}`, "INSPECT ▸", false, () =>
                    this.openWorkerDossier(w, allWorkers, mainTouched),
                  ),
                ),
              ),
          ),
      )
      // Bottom 2.5px flush context progress bar with spring physics
      .when(ctxPct !== null && ctxPct > 0, (el) =>
        el.child(
          div()
            .relative()
            .w_full()
            .h(2.5)
            .bg(withAlpha(t.background, "cc"))
            .tooltip(`Worker context: ${Math.round(ctxPct)}%`)
            .child(
              (() => {
                const ctxBarPct = Math.max(4, ctxPct);
                const ctxTrackW =
                  typeof this.cockpitWidth === "number" && this.cockpitWidth > 0
                    ? Math.max(40, Math.round(this.cockpitWidth))
                    : null;
                const barEl = div()
                  .id(`deck-worker-ctx-${w.key || w.terminalId || w.id || w.address || w.termName}`)
                  .h_full()
                  .bg(ctxCol);
                if (ctxTrackW !== null) {
                  return barEl
                    .w(Math.max(4, Math.round((ctxTrackW * ctxBarPct) / 100)))
                    .when(mp.spring, (b) => b.spring("width", { response: 320, damping: 0.85 }));
                }
                return barEl.w(`${ctxBarPct}%`);
              })(),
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
    const isInproc = isInprocWorker(w);
    const displayAddr = isInproc ? "INPROC" : w.address;
    const rowSummary =
      (w.title && w.taskPreview && w.taskPreview !== w.role && w.taskPreview !== w.title
        ? `${w.title} · ${w.taskPreview}`
        : w.title) ||
      (w.taskPreview && w.taskPreview !== w.role ? w.taskPreview : "") ||
      (termDistinct ? w.termName : "") ||
      displayAddr ||
      w.termName ||
      w.role ||
      "worker";
    const touchedCount = w.subTouchedTotals?.files ?? 0;
    const costText = formatCost(w.subCost);
    const rowTip = [w.title, w.termName || w.role, displayAddr, costText, w.taskPreview].filter(Boolean).join(" · ");

    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
    const ts = this._ts ?? computeResponsiveTypeScale(this.panelWidth);
    const settledKey = w.id || w.address || w.termName;
    const isHovered = this.hoveredSettledKey === settledKey;

    return h_flex()
      .id(`deck-settled-${settledKey}`)
      .h(25)
      .px(6)
      .gap(5.5)
      .flex_none()
      .items_center()
      .cursor_pointer()
      .hover((s) => s.bg(withAlpha(t.accent, "16")))
      .on_hover((over, cx) => {
        const prev = this.hoveredSettledKey;
        const next = over ? settledKey : prev === settledKey ? null : prev;
        if (next !== prev) {
          this.hoveredSettledKey = next;
          cx.notify();
        }
      })
      .when(Boolean(rowTip), (e) => e.tooltip(rowTip))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.openWorkerDossier(w, allWorkers, mainTouched))
      .child(
        div()
          .id(`deck-settled-blade-${w.key || w.terminalId || w.id || w.address || w.termName}`)
          .w(2)
          .h(isHovered ? 16 : 0)
          .flex_none()
          .bg(roleCol)
          .when(mp.spring, (el) => el.spring("height", { response: 200, damping: 0.82 })),
      )
      .child(svg(outcomeIcon).size(9.5).flex_none().text_color(outcomeCol))
      .child(
        div()
          .w(36)
          .flex_none()
          .font_family(monoFont())
          .text_size(ts.micro)
          .font_bold()
          .text_color(roleCol)
          .truncate()
          .child(rv.short.toUpperCase()),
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
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(9)
            .text_color(t.muted)
            .child(`${touchedCount}F`),
        ),
      )
      .when(Boolean(costText), (e) =>
        e.child(
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(9)
            .text_color(t.dim)
            .child(costText),
        ),
      )
      .when(Boolean(w.isLive), (e) =>
        e.child(
          div()
            .size(4.5)
            .flex_none()
            .bg(t.accent)
            .tooltip("Pane still open"),
        ),
      )
      .child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(9)
          .text_color(t.dim)
          .child(durationText),
      );
  }

  resolveTouchedLoupePatch(file) {
    let patchText = file?.latestPatch || file?.netPatch || "";
    if (!patchText.trim() && this.detailCache) {
      const details = Object.values(this.detailCache)
        .map((c) => c?.data)
        .filter(Boolean);
      if (details.length > 0) {
        const [hydrated] = applyDetailToFiles([file], details);
        patchText = hydrated?.latestPatch || hydrated?.netPatch || "";
      }
    }
    return patchText;
  }

  maybeHydrateLoupePatch(file, cx) {
    if (!file || file.hasPatch === false) return;
    if (this.resolveTouchedLoupePatch(file).trim()) return;
    const targets = this.collectDiffDetailTargets([file]);
    if (!targets.length) return;
    if (!this._loupeFetchedKeys) this._loupeFetchedKeys = new Set();
    const revKey = targets
      .map((id) => {
        const tel = this.telemetryMap[id] ?? this.subTelemetryMap[id] ?? null;
        return `${id}:${tel?.detailRevision ?? 0}`;
      })
      .join("|");
    const fetchKey = `${file.key}@@${revKey}`;
    if (this._loupeFetchedKeys.has(fetchKey)) return;
    this._loupeFetchedKeys.add(fetchKey);
    cx.spawn(async (cx) => {
      await Promise.all(
        targets.map((id) => {
          const tel = this.telemetryMap[id] ?? this.subTelemetryMap[id] ?? null;
          return this.loadDetailForTerminal(id, tel?.detailRevision ?? null);
        }),
      );
      if (!this.closed) cx.notify();
    });
  }

  buildTouchedOverflowLoupe(files, t) {
    const pal = deckPalette(t);
    const items = Array.isArray(files) ? files : [];
    const totalAdd = items.reduce((s, f) => s + Math.max(0, Number(f.added) || 0), 0);
    const totalDel = items.reduce((s, f) => s + Math.max(0, Number(f.removed) || 0), 0);
    const shown = items.slice(0, 12);
    const extraCount = Math.max(0, items.length - shown.length);

    return renderOpticalLensShell({
      width: 304,
      accentCol: t.ansi3,
      eyebrow: "TOUCHED // OVERFLOW",
      title: `+${items.length} FILES`,
      badge: `+${totalAdd} -${totalDel}`,
      t,
      pal,
      body: [
        v_flex()
          .w_full()
          .gap(1)
          .children(
            shown.map((f) => {
              const { name } = splitRelPath(f.displayLabel || f.relPath || f.basename);
              const markColor = f.mark === "N" ? t.ansi2 : f.mark === "D" ? t.ansi1 : t.ansi3;
              const add = Math.max(0, Number(f.added) || 0);
              const del = Math.max(0, Number(f.removed) || 0);
              return h_flex()
                .id(`deck-overflow-row-${f.key}`)
                .w_full()
                .h(18)
                .px(4)
                .gap(5)
                .items_center()
                .cursor_pointer()
                .hover((s) => s.bg("#ffffff0e"))
                .on_mouse_down("left", (_e, cx) => cx?.stop_propagation?.())
                .on_click((_ev, cx) => this.selectFileDiff(f, cx))
                .child(div().w(2.5).h(10).flex_none().bg(markColor))
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .font_family(monoFont())
                    .text_size(8.5)
                    .line_height(1.2)
                    .text_color("#eceae4")
                    .truncate()
                    .child(name),
                )
                .child(
                  div()
                    .flex_none()
                    .font_family(monoFont())
                    .text_size(7.5)
                    .text_color(t.ansi2)
                    .child(add > 0 ? `+${add}` : ""),
                )
                .child(
                  div()
                    .flex_none()
                    .font_family(monoFont())
                    .text_size(7.5)
                    .text_color(t.ansi1)
                    .child(del > 0 ? `-${del}` : ""),
                );
            }),
          )
          .when(extraCount > 0, (el) =>
            el.child(
              div()
                .w_full()
                .pt(2)
                .px(4)
                .font_family(monoFont())
                .text_size(7.5)
                .text_color(t.muted)
                .child(`… +${extraCount} more in list`),
            ),
          ),
      ],
      footer: h_flex()
        .w_full()
        .justify_end()
        .child(
          renderLensActionButton({
            id: "deck-overflow-lens-expand",
            label: "EXPAND ALL ▾",
            t,
            pal,
            onClick: (_ev, cx) => {
              cx?.stop_propagation?.();
              this.touchedShowAll = true;
              cx.notify();
            },
          }),
        ),
    });
  }

  buildTouchedFileLoupe(file, t, opts = {}) {
    const pal = deckPalette(t);
    const { name } = splitRelPath(file.displayLabel || file.relPath || file.basename);
    const markColor = file.mark === "N" ? t.ansi2 : file.mark === "D" ? t.ansi1 : t.ansi3;
    const workerCol = file.workerRole ? (t[roleVisual(file.workerRole).colorKey] ?? t.accent) : t.accent;
    const actorLabel = file.byWorker
      ? String(file.workerRole || "SUB").toUpperCase()
      : "MAIN";
    const fullPath = file.relPath || file.displayLabel || name;
    const isPreviewActive =
      opts.isPreviewActive === true ||
      this.hoveredTouchedKey === file.key ||
      this.lastHoveredTouchedKey === file.key ||
      (opts.lensId && this._activeHoverLensId === opts.lensId);
    if (!isPreviewActive) {
      return div();
    }
    let previewRows = [];
    {
      const patchText = this.resolveTouchedLoupePatch(file);
      if (patchText && patchText.trim()) {
        const cacheKey = `${file.key}|${patchText.length}|${patchText.slice(0, 48)}|${patchText.slice(-48)}`;
        const cache = this._loupePreviewCache ?? (this._loupePreviewCache = new Map());
        if (cache.has(cacheKey)) {
          previewRows = cache.get(cacheKey);
        } else {
          const parsed = parseUnifiedDiff(patchText, { maxLines: 64, maxLineChars: 140 });
          const skipRe = /^(index |new file mode |deleted file mode |similarity index |rename from |rename to )/;
          previewRows = parsed.rows
            .filter((row) => row.kind !== "file" && !skipRe.test(String(row.text || "")))
            .slice(0, 10);
          if (cache.size >= 48) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
          }
          cache.set(cacheKey, previewRows);
        }
      }
    }

    const headerTitle = file.editCount > 1 ? `${name} ×${file.editCount}` : name;

    return renderOpticalLensShell({
      width: 350,
      accentCol: file.byWorker ? workerCol : markColor,
      t,
      pal,
      body: [
        h_flex()
          .w_full()
          .items_center()
          .gap(6)
          .pb(4)
          .border_b(1)
          .border_color("#ffffff12")
          .child(
            div()
              .flex_none()
              .px(3.5)
              .py(0.5)
              .bg(markColor)
              .font_family(monoFont())
              .text_size(8.5)
              .font_bold()
              .text_color(pal.inkOnPlate)
              .child(file.mark || "M"),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .font_family(monoFont())
              .text_size(10.5)
              .font_bold()
              .text_color(pal.ink)
              .child(headerTitle),
          )
          .child(
            div()
              .flex_none()
              .px(4)
              .py(0.5)
              .bg(MONOLITH_SURFACE.glassBg)
              .border_1()
              .border_color(withAlpha(file.byWorker ? workerCol : pal.steel, "66"))
              .font_family(monoFont())
              .text_size(8)
              .font_bold()
              .text_color(file.byWorker ? workerCol : pal.steel)
              .child(actorLabel),
          ),
        h_flex()
          .w_full()
          .items_center()
          .justify_between()
          .gap(6)
          .font_family(monoFont())
          .text_size(9)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_color("#9096a2")
              .child(fullPath),
          )
          .child(
            h_flex()
              .flex_none()
              .gap(4)
              .font_bold()
              .child(
                div()
                  .text_color(file.added > 0 ? t.ansi2 : t.dim)
                  .child(`+${file.added || 0}`),
              )
              .child(
                div()
                  .text_color(file.removed > 0 ? t.ansi1 : t.dim)
                  .child(`-${file.removed || 0}`),
              ),
          ),
        renderRecessedGlass({
          padding: 4,
          child:
            previewRows.length > 0
              ? v_flex()
                  .w_full()
                  .gap(0)
                  .children(
                    previewRows.map((row) => {
                      const isAdd = row.kind === "+";
                      const isDel = row.kind === "-";
                      const isHunk = row.kind === "@";
                      const prefix = isAdd ? "+" : isDel ? "-" : isHunk ? "" : " ";
                      return div()
                        .w_full()
                        .px(4)
                        .font_family(monoFont())
                        .text_size(9)
                        .line_height(1.33)
                        .truncate()
                        .when(isAdd, (el) =>
                          el.bg(withAlpha(t.ansi2, "14")).text_color(t.ansi2),
                        )
                        .when(isDel, (el) =>
                          el.bg(withAlpha(t.ansi1, "14")).text_color(t.ansi1),
                        )
                        .when(isHunk, (el) => el.text_color("#7a869a"))
                        .when(!isAdd && !isDel && !isHunk, (el) =>
                          el.text_color("#8d94a0"),
                        )
                        .child(`${prefix}${row.text ?? ""}`);
                    }),
                  )
              : div()
                  .w_full()
                  .px(4)
                  .py(3)
                  .font_family(monoFont())
                  .text_size(9)
                  .text_color("#7d8592")
                  .child("Click to inspect full diff"),
        }).w_full(),
      ],
      footer: [
        this.targetId && file.relPath
          ? renderLensActionButton({
              id: `deck-file-quote-${file.key}`,
              label: "@ QUOTE",
              onClick: (_e, cx) => {
                this.sendBridgeCommand(
                  this.targetId,
                  {
                    type: "quote_to_main",
                    text: `@${file.relPath} `,
                    sourceLabel: file.relPath,
                  },
                  cx,
                  "Quote path failed",
                );
              },
              t,
              pal,
            })
          : null,
        renderLensActionButton({
          id: `deck-file-full-diff-${file.key}`,
          label: "FULL DIFF ▸",
          primary: true,
          onClick: (_e, cx) => this.selectFileDiff(file, cx),
          t,
          pal,
        }),
      ],
    });
  }

  renderTouchedFileRow(file, currentTurn, t, maxChurn = 0) {
    const pal = deckPalette(t);
    const isHot = currentTurn > 0 && file.lastTurn >= currentTurn;
    const { name } = splitRelPath(file.displayLabel || file.relPath || file.basename);
    const rawPath = String(file.relPath || file.displayLabel || name || "").replace(/\\/g, "/");
    const pathParts = rawPath.split("/").filter(Boolean);
    const fileName = pathParts.length > 0 ? pathParts[pathParts.length - 1] : name;
    const parentParts = pathParts.length > 1 ? pathParts.slice(0, -1) : [];
    let dirTail = parentParts.join("/");
    if (dirTail.length > 18 && parentParts.length > 2) {
      dirTail = parentParts.slice(-2).join("/");
    }
    if (dirTail.length > 20 && parentParts.length > 1) {
      dirTail = parentParts[parentParts.length - 1];
    }
    const markColor = file.mark === "N" ? t.ansi2 : file.mark === "D" ? t.ansi1 : t.ansi3;
    const selected = this.selectedDiffKey === file.key;
    const workerCol = file.workerRole ? (t[roleVisual(file.workerRole).colorKey] ?? t.accent) : t.accent;
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
    const isHovered = this._workspaceReticleKey === file.key;
    const bladeH = selected ? 18 : isHot || isHovered ? 15 : 10;

    return h_flex()
      .id(`deck-file-${file.key}`)
      .relative()
      .w_full()
      .h(26)
      .flex_none()
      .px(7)
      .py(4)
      .gap(6)
      .items_center()
      .overflow_hidden()
      .cursor_pointer()
      .bg("#05070b")
      .border_1()
      .border_color("#ffffff0c")
      .when(selected, (e) => e.bg(MONOLITH_SURFACE.keycapBgHover).border_color("#ffffff24"))
      .when(!selected, (e) =>
        e.hover((s) => s.bg(MONOLITH_SURFACE.keycapBgHover).border_color("#ffffff1c")),
      )
      .when(Boolean(file.absPath), (e) => e.drag_paths([file.absPath]))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_hover((over, cx) => {
        if (this.closed || !over) return;
        if (this._workspaceReticleKey !== file.key) {
          this._workspaceReticleKey = file.key;
          cx.notify();
        }
      })
      .on_click((_e, cx) => this.selectFileDiff(file, cx))
      .child(
        file.byWorker
          ? v_flex()
              .id(`deck-touched-blade-${file.relPath || file.key}`)
              .w(2.5)
              .h(bladeH)
              .flex_none()
              .overflow_hidden()
              .when(mp.spring, (el) => el.spring("height", { response: 200, damping: 0.82 }))
              .child(div().w_full().flex_1().bg(markColor))
              .child(div().w_full().flex_1().bg(workerCol))
          : div()
              .id(`deck-touched-blade-${file.relPath || file.key}`)
              .w(2.5)
              .h(bladeH)
              .flex_none()
              .bg(markColor)
              .when(mp.spring, (el) => el.spring("height", { response: 200, damping: 0.82 })),
      )
      .child(
        h_flex()
          .min_w(0)
          .flex_1()
          .items_baseline()
          .gap(4)
          .overflow_hidden()
          .child(
            div()
              .flex_none()
              .text_size(11)
              .font_medium()
              .text_color(pal.ink)
              .child(fileName),
          )
          .when(Boolean(dirTail), (el) =>
            el.child(
              div()
                .min_w(0)
                .text_size(8.5)
                .text_color("#64748b")
                .truncate()
                .child(dirTail),
            ),
          ),
      )
      .child(
        renderDiffBarcode({
          added: file.added,
          removed: file.removed,
          maxChurn,
          width: 46,
          height: 5,
          t,
        }),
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

  renderAgentsSection(agentData, targetId, nonPiAddr, _sortMode, now, t) {
    const canPaint = typeof PathBuilder?.stroke === "function";
    const pal = deckPalette(t);
    const { ordered } = agentData;
    const stop = (_e, cx) => cx.stop_propagation();
    const activeBoundAddr = nonPiAddr || targetId || null;
    const isManualPin = Boolean(!nonPiAddr && targetId && this.pinnedId && targetId === this.pinnedId);
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));

    const podParts = partitionAgentPods(ordered, activeBoundAddr, {
      maxPods: 4,
      showIdleOverflow: this.folds.agentsOverflow,
    });

    // Zero-redundancy: hide completely when 0 agents or when only 1 agent exists and is already in the Cockpit
    if (podParts.hidden) {
      return null;
    }

    const vis = podParts.visiblePods;

    const focusAgent = (a) => {
      this.pinnedId = null;
      if (a.pane) run("pane.focus", { pane: a.pane });
      else run("agent.focus", { terminal: a.address });
    };

    const renderPod = (item) => {
      const a = item.agent;
      const isSelected = isManualPin
        ? a.address === targetId
        : Boolean(a.focused || (activeBoundAddr && a.address === activeBoundAddr));
      const title = item.spaceName || item.label || item.detail || a.address;
      const subtitle =
        item.detail && item.detail !== title ? item.detail : null;
      const agentTel = item.isPi ? this.telemetryMap[a.address] ?? null : null;
      const agentModel = agentTel?.model?.id || "";
      const agentTokens = agentTel?.context?.tokens ?? null;
      const agentCtxWin = agentTel?.context?.contextWindow ?? null;
      const agentCtxPct =
        typeof agentTel?.context?.percent === "number" &&
        Number.isFinite(agentTel.context.percent)
          ? Math.max(0, Math.min(100, agentTel.context.percent))
          : null;
      const agentCompCfg =
        agentTel?.context?.reserveTokens !== undefined
          ? {
              enabled: agentTel.context?.compactionEnabled !== false,
              reserveTokens: agentTel.context.reserveTokens,
            }
          : resolveCompactionReserveFromSettings(
              this.piSettings,
              agentTel?.model?.provider || "",
              agentTel?.model?.id || "",
            );
      const agentBudget = resolveCompactionBudget({
        tokens: agentTokens,
        contextWindow: agentCtxWin,
        reserveTokens: agentCompCfg.reserveTokens,
        compactionEnabled: agentCompCfg.enabled,
      });
      const agentCompactPct = agentBudget.compactAtPct;
      const agentToneKey = computeContextTone(agentCtxPct, agentCompactPct);
      const agentCtxBarColor = t[agentToneKey] ?? contextBarColor(agentCtxPct, t);
      const changedAt = this.agentChanged[a.address]?.at ?? now;
      const ageText = formatAgeShort(now - changedAt);
      const isAgentWorking = item.effectiveStatus === "working";
      const isAgentBlocked = item.effectiveStatus === "blocked";
      const statusLabel = isAgentBlocked
        ? "ASK USER"
        : isAgentWorking
          ? "WORKING"
          : item.effectiveStatus === "done"
            ? "DONE"
            : "IDLE";
      const statusTone = isAgentBlocked
        ? t.blocked
        : isAgentWorking
          ? t.working
          : item.effectiveStatus === "done"
            ? (t.done ?? t.ansi2)
            : pal.steel;

      const phaseStr = formatAgentPhaseCallsign({
        phase: agentTel?.cockpit?.phase ?? null,
        activeToolName: agentTel?.cockpit?.activeTool?.name ?? null,
        isWorking: isAgentWorking,
        isBlocked: isAgentBlocked,
        isCompacting: Boolean(agentTel?.cockpit?.compaction?.active),
        subtitle: subtitle || "",
      });

      const rawAddr = String(a.address || "");
      const plateMatch = /^t([a-z0-9]+)$/i.exec(rawAddr);
      const callsign = plateMatch ? plateMatch[1].toUpperCase() : rawAddr;
      const podAccentCol = isAgentBlocked
        ? t.blocked
        : isSelected
          ? isAgentWorking
            ? t.working
            : t.accent
          : isAgentWorking
            ? t.working
            : null;
      const pipFilled =
        agentCtxPct !== null
          ? Math.max(
              agentCtxPct > 0 ? 1 : 0,
              Math.round((mapBilinearContextPct(agentCtxPct) / 100) * 10),
            )
          : 0;

      const trigger = v_flex()
        .id(`deck-agent-${a.address}`)
        .relative()
        .w_full()
        .h(36)
        .px(10)
        .py(4)
        .justify_between()
        .overflow_hidden()
        .cursor_pointer()
        .on_mouse_down("left", stop)
        .on_click(() => focusAgent(a))
        .hover((s) => s.opacity(0.92))
        .child(
          renderSlantedPodShell({
            skewPct: 8,
            fillFrom: isSelected ? "#202534" : "#10131b",
            fillTo: isSelected ? "#11141e" : "#080a0f",
            borderCol: isSelected
              ? isAgentWorking
                ? withAlpha(t.working, "bb")
                : "#ffffff48"
              : "#ffffff18",
            accentCol: podAccentCol,
            engaged: isAgentBlocked,
            canPaint,
          }),
        )
        // Top row: Mecha Unit Number Plate + live ECG heartbeat wave
        .child(
          h_flex()
            .relative()
            .w_full()
            .items_center()
            .justify_between()
            .gap(4)
            .child(
              isSelected || isAgentBlocked
                ? div()
                    .flex_none()
                    .h(14)
                    .px(4)
                    .flex()
                    .items_center()
                    .justify_center()
                    .bg(isAgentBlocked ? pal.inkOnPlate : "#eceae4")
                    .font_family(monoFont())
                    .text_size(9.5)
                    .font_bold()
                    .line_height(1.0)
                    .text_color(isAgentBlocked ? t.blocked : "#0b0d13")
                    .child(callsign)
                : div()
                    .flex_none()
                    .h(14)
                    .flex()
                    .items_center()
                    .font_family(monoFont())
                    .text_size(10)
                    .font_bold()
                    .line_height(1.0)
                    .text_color(isAgentWorking ? "#eceae4" : "#9ea4b0")
                    .child(callsign),
            )
            .child(
              renderMiniHeartbeatWave({
                series: agentTel?.cockpit?.speedHistory || [],
                color: isAgentBlocked
                  ? pal.inkOnPlate
                  : isAgentWorking
                    ? t.working
                    : t.accent,
                active: isAgentWorking,
                width: 40,
                height: 13,
                canPaint,
              }),
            ),
        )
        // Bottom row: 10 discrete context fuel pips
        .child(
          div()
            .relative()
            .w_full()
            .child(
              renderDiscretePipBar({
                filled: pipFilled,
                total: 10,
                activeCol: isAgentBlocked ? pal.inkOnPlate : agentCtxBarColor,
                emptyCol: isAgentBlocked ? "#00000033" : "#ffffff14",
                height: 3,
                gap: 1.5,
              }),
            ),
        );

      const buildLensContent = () =>
        renderOpticalLensShell({
        width: 290,
        accentCol: statusTone,
        eyebrow: `${a.address}${item.machine ? ` // ${item.machine}` : ""} · ${ageText}`,
        title,
        badge: statusLabel,
        t,
        pal,
        body: [
          agentModel
            ? h_flex()
                .w_full()
                .items_center()
                .justify_between()
                .gap(6)
                .text_size(9.5)
                .child(div().text_color(t.dim).child("MODEL"))
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .text_right()
                    .truncate()
                    .font_bold()
                    .text_color(pal.ink)
                    .child(agentModel),
                )
            : null,
          agentCtxPct !== null
            ? v_flex()
                .w_full()
                .gap(3)
                .child(
                  h_flex()
                    .w_full()
                    .items_center()
                    .justify_between()
                    .text_size(9)
                    .child(
                      div()
                        .text_color(t.dim)
                        .child(`CTX ${Math.round(agentCtxPct)}%`),
                    )
                    .child(
                      div()
                        .text_color("#9ea4b0")
                        .child(
                          `${formatCompactTokens(agentTokens)} / ${formatCompactTokens(agentCtxWin)}`,
                        ),
                    ),
                )
                .child(
                  div()
                    .w_full()
                    .h(4)
                    .bg(MONOLITH_SURFACE.glassBg)
                    .border_1()
                    .border_color(MONOLITH_SURFACE.glassBorder)
                    .overflow_hidden()
                    .child(
                      div()
                        .h_full()
                        .w(`${Math.max(3, Math.min(100, agentCtxPct)).toFixed(0)}%`)
                        .bg(agentCtxBarColor),
                    ),
                )
            : null,
          h_flex()
            .w_full()
            .items_center()
            .justify_between()
            .gap(6)
            .text_size(9)
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_color(isAgentBlocked ? t.blocked : isAgentWorking ? t.working : t.muted)
                .child(phaseStr || "—"),
            )
            .when(item.liveChildCount > 0, (el) =>
              el.child(
                div()
                  .flex_none()
                  .font_bold()
                  .text_color(t[item.topChildStatus] ?? pal.cool)
                  .child(
                    `${item.liveChildCount} ${item.liveChildCount === 1 ? "SUB" : "SUBS"}${
                      item.activeChildCount > 0 ? ` (${item.activeChildCount} LIVE)` : ""
                    }`,
                  ),
              ),
            ),
          subtitle
            ? div()
                .w_full()
                .truncate()
                .text_size(8.5)
                .text_color(t.dim)
                .child(subtitle)
            : null,
        ],
        footer: [
          renderLensActionButton({
            id: `deck-agent-lens-focus-${a.address}`,
            label: "FOCUS",
            onClick: () => focusAgent(a),
            t,
            pal,
          }),
          renderLensActionButton({
            id: `deck-agent-pin-${a.address}`,
            label: a.pinned ? "UNPIN" : "PIN",
            onClick: (_e, cx) => this.toggleAgentPin(a, cx),
            t,
            pal,
          }),
          isAgentWorking
            ? renderLensActionButton({
                id: `deck-agent-lens-abort-${a.address}`,
                label: "ABORT ◼",
                danger: true,
                onClick: (_e, cx) => {
                  this.sendBridgeCommand(
                    a.address,
                    { type: "abort_turn" },
                    cx,
                    "Abort turn failed",
                  );
                },
                t,
                pal,
              })
            : null,
        ],
      });

      return div()
        .flex_1()
        .min_w(0)
        .child(
          wrapLazyHoverLens({
            owner: this,
            stateKey: "_activeHoverLensId",
            id: `deck-agent-lens-${a.address}`,
            anchor: "top_left",
            openDelay: 120,
            closeDelay: 220,
            trigger: trigger.w_full(),
            buildContent: buildLensContent,
          }),
        );
    };

    const hasOverflow = podParts.overflowIdle.length > 0;
    const canCollapseOverflow = this.folds.agentsOverflow && ordered.length > 4;

    const overflowKeycap = hasOverflow
      ? wrapLazyHoverLens({
          owner: this,
          stateKey: "_activeHoverLensId",
          id: "deck-agents-overflow-lens",
          anchor: "top_left",
          openDelay: 120,
          closeDelay: 200,
          trigger: renderKeycap({
            id: "deck-agents-overflow-toggle",
            height: 36,
            px: 5,
            gap: 2,
            onMouseDown: stop,
            onClick: (_e, cx) => this.toggleFold("agentsOverflow", cx),
            child: div()
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .text_color(t.muted)
              .child(`+${podParts.overflowIdle.length}`),
          }),
          buildContent: () =>
            renderOpticalLensShell({
            width: 240,
            eyebrow: "AGENTS // OVERFLOW",
            title: `${podParts.overflowIdle.length} idle agent${podParts.overflowIdle.length === 1 ? "" : "s"}`,
            t,
            pal,
            body: podParts.overflowIdle.slice(0, 8).map((x) =>
              h_flex()
                .w_full()
                .items_center()
                .justify_between()
                .gap(6)
                .text_size(9)
                .child(div().font_bold().text_color(pal.ink).child(x.agent.address))
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .truncate()
                    .text_right()
                    .text_color(t.dim)
                    .child(x.spaceName || x.label || "idle"),
                ),
            ),
            footer: [
              renderLensActionButton({
                id: "deck-agents-overflow-expand",
                label: "EXPAND ALL",
                primary: true,
                onClick: (_e, cx) => this.toggleFold("agentsOverflow", cx),
                t,
                pal,
              }),
            ],
          }),
        })
      : canCollapseOverflow
        ? renderKeycap({
            id: "deck-agents-overflow-toggle",
            height: 36,
            px: 5,
            gap: 2,
            onMouseDown: stop,
            onClick: (_e, cx) => this.toggleFold("agentsOverflow", cx),
            child: div()
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .text_color(t.muted)
              .child("▴"),
          })
        : null;

    return h_flex()
      .id("deck-agents-pods")
      .w_full()
      .flex_none()
      .gap(3)
      .items_center()
      .when(canCollapseOverflow, (el) => el.flex_wrap())
      .children(vis.map(renderPod))
      .when(Boolean(overflowKeycap), (el) => el.child(overflowKeycap));
  }

  renderMechaChassisFooter(targetId, t, minHeight = 80, opts = {}) {
    const clean = Boolean(opts?.clean);
    const compact = Boolean(opts?.compact);
    const pal = deckPalette(t);
    const canPaint = typeof PathBuilder?.stroke === "function";
    const rawTarget = String(targetId || "").trim();
    const unitMatch = /^t([a-z0-9]+)$/i.exec(rawTarget);
    const unitStamp = rawTarget
      ? (unitMatch ? unitMatch[1] : rawTarget).toUpperCase()
      : "02";
    const cornerAccentPath = getChassisCornerAccentPath(canPaint);
    const barcodeWidths = [6, 2, 4, 1.5, 5, 2, 8, 2, 4, 1.5];

    const compactWorkspaceHeader = (this.panelWidth ?? 296) < 250;
    const regCorner = (top, left) =>
      div()
        .absolute()
        .when(top, (e) => e.top(clean ? 38 : 5))
        .when(!top, (e) => e.bottom(5))
        .when(left, (e) => e.left(5))
        .when(!left, (e) => e.right(5))
        .size(6)
        .child(
          div()
            .absolute()
            .left(0)
            .right(0)
            .when(top, (e) => e.top(0))
            .when(!top, (e) => e.bottom(0))
            .h(1)
            .bg("#ffffff24"),
        )
        .child(
          div()
            .absolute()
            .top(0)
            .bottom(0)
            .when(left, (e) => e.left(0))
            .when(!left, (e) => e.right(0))
            .w(1)
            .bg("#ffffff24"),
        );

    const chassis = renderRecessedGlass({
      id: "deck-chassis-footer",
      bg: clean ? "#00000000" : "#040507",
      borderCol: clean ? "#00000000" : "#ffffff12",
      children: [
        clean
          ? renderBayArmorFrame({
              variant: "workspace",
              fillFrom: "#111318",
              fillTo: "#06080c",
              borderCol: "#ffffff1c",
              accentCol: pal.plateBg,
              leftRailCol: "#ffffff28",
              active: false,
            })
          : renderSlashOverlay("#ffffff04", 1.0, 10),
        // Subtle top-left Bay 04 accent tick matching Bays 02 & 03
        clean
          ? div()
              .absolute()
              .top(0)
              .left(0)
              .w(2)
              .h(12)
              .bg("#ffffff24")
          : null,
        clean
          ? div()
              .relative()
              .w_full()
              .px(12)
              .pt(10)
              .child(
                renderBayHeader({
                  id: "deck-touched-clean-strip",
                  index: "04",
                  label: compactWorkspaceHeader ? "FILES" : "WORKSPACE",
                  active: false,
                  right: renderBayStatusPill({
                    label: "CLEAN",
                    color: "#6d7583",
                    dotColor: "#525a68",
                  }),
                }),
              )
          : null,
        regCorner(true, true),
        regCorner(true, false),
        regCorner(false, true),
        regCorner(false, false),
        // Subtle centered standby reticle when workspace is clean
        clean
          ? v_flex()
              .absolute()
              .top(34)
              .bottom(30)
              .left(0)
              .right(0)
              .items_center()
              .justify_center()
              .gap(5)
              .child(
                h_flex()
                  .items_center()
                  .gap(6)
                  .child(div().w(12).h(1).bg("#ffffff12"))
                  .child(
                    div()
                      .font_family(monoFont())
                      .text_size(8)
                      .font_bold()
                      .line_height(1)
                      .text_color("#4c5463")
                      .child("+ 0 DIFFS // WORKSPACE CLEAN"),
                  )
                  .child(div().w(12).h(1).bg("#ffffff12")),
              )
          : null,
        // Right-weighted low-opacity Mecha Unit stencil
        div()
          .absolute()
          .right(12)
          .bottom(compact ? 1 : 2)
          .opacity(0.11)
          .child(
            svg("mods/pi-deck/icons/mecha-unit-02.svg")
              .w(compact ? 72 : 104)
              .h(compact ? 42 : 70)
              .text_color(t.accent),
          ),
        // Left-bottom unit stamp + decorative precision barcode
        v_flex()
          .absolute()
          .left(12)
          .bottom(compact ? 8 : 9)
          .gap(3)
          .child(
            div()
              .font_family(monoFont())
              .text_size(7.5)
              .font_bold()
              .line_height(1.0)
              .text_color("#434a57")
              .child(`UNIT // ${unitStamp}`),
          )
          .child(
            h_flex()
              .h(3)
              .gap(1.5)
              .items_center()
              .children(
                barcodeWidths.map((bw) =>
                  div().w(bw).h(3).bg("#ffffff1c"),
                ),
              ),
          ),
        // Bold bottom-right 8px vermilion 45° corner accent
        div()
          .absolute()
          .right(0)
          .bottom(0)
          .size(8)
          .when(Boolean(cornerAccentPath), (el) =>
            el.child(
              globalThis.window
                .paint_path(cornerAccentPath, t.accent)
                .absolute()
                .inset_0(),
            ),
          )
          .when(!cornerAccentPath, (el) => el.bg(t.accent)),
      ],
    }).w_full();

    return compact
      ? chassis.flex_none().h(minHeight)
      : chassis.flex_1().min_h(minHeight);
  }

  renderSkillsCartridgeRack(tel, targetId, t, now = Date.now(), tacticalAlert = null) {
    const canPaint = typeof PathBuilder?.stroke === "function";
    const pal = deckPalette(t);
    const stop = (_e, cx) => cx.stop_propagation();
    const cyanCol = "#5fb399";
    const amberCol = "#e5a93c";
    const dimSlateCol = "#525a68";

    const skills = tel?.skills && typeof tel.skills === "object" ? tel.skills : null;
    const rawLoaded = Array.isArray(skills?.loaded) ? skills.loaded : [];
    const available = Array.isArray(skills?.available) ? skills.available : [];
    const availableCount = Number.isFinite(Number(skills?.availableCount))
      ? Math.max(0, Number(skills.availableCount))
      : available.length;
    const skillsUpdatedAt = skills?.updatedAt ?? tel?.updatedAt ?? "";
    const skillsVmSig = `${targetId ?? ""}|${skillsUpdatedAt}|${rawLoaded.length}|${availableCount}`;

    let skillsVm;
    if (this._skillsVmCache && this._skillsVmCache.sig === skillsVmSig) {
      skillsVm = this._skillsVmCache.vm;
    } else {
      const fullCount = Number.isFinite(Number(skills?.fullCount))
        ? Math.max(0, Number(skills.fullCount))
        : rawLoaded.filter((s) => s?.status === "full").length;
      const partialCount = Number.isFinite(Number(skills?.partialCount))
        ? Math.max(0, Number(skills.partialCount))
        : rawLoaded.filter((s) => s?.status === "partial").length;
      const compactedCount = Number.isFinite(Number(skills?.compactedCount))
        ? Math.max(0, Number(skills.compactedCount))
        : rawLoaded.filter((s) => s?.status === "compacted").length;

      const statusRank = { full: 3, partial: 2, compacted: 1 };
      const sortedLoaded = [...rawLoaded].sort((a, b) => {
        const sa = statusRank[a?.status] || 3;
        const sb = statusRank[b?.status] || 3;
        if (sa !== sb) return sb - sa;
        return String(a?.name || "").localeCompare(String(b?.name || ""));
      });
      const loadedStatusByName = new Map();
      for (const sk of sortedLoaded) {
        if (!sk || !sk.name) continue;
        const st = sk.status === "partial" || sk.status === "compacted" ? sk.status : "full";
        const prev = loadedStatusByName.get(sk.name);
        if (!prev || (statusRank[st] || 0) > (statusRank[prev] || 0)) {
          loadedStatusByName.set(sk.name, st);
        }
      }
      skillsVm = {
        fullCount,
        partialCount,
        compactedCount,
        loadedCount: sortedLoaded.length,
        catalogCount: availableCount,
        sortedLoaded,
        loadedStatusByName,
      };
      this._skillsVmCache = { sig: skillsVmSig, vm: skillsVm };
    }
    const {
      fullCount,
      partialCount,
      compactedCount,
      loadedCount,
      catalogCount,
      sortedLoaded: loaded,
      loadedStatusByName,
    } = skillsVm;

    const compactSkillsHeader = (this.panelWidth ?? 296) < 250;
    if (loadedCount === 0 && !this._skillsBayExpanded) {
      return v_flex()
        .id("deck-skills-rack")
        .relative()
        .w_full()
        .h(24)
        .flex_none()
        .px(10)
        .py(4)
        .justify_center()
        .overflow_hidden()
        .cursor_pointer()
        .hover((s) => s.opacity(0.92))
        .on_mouse_down("left", stop)
        .on_click((_ev, cx) => {
          cx?.stop_propagation?.();
          this._skillsBayExpanded = true;
          cx.notify();
        })
        .child(
          renderBayArmorFrame({
            variant: "neural",
            bay: "neural",
            fillFrom: "#10141a",
            fillTo: "#07090e",
            borderCol: "#ffffff1c",
            accentCol: pal.cool,
            leftRailCol: withAlpha(pal.cool, "48"),
            active: false,
            alertMode: tacticalAlert,
          }),
        )
        .child(
          h_flex()
            .relative()
            .w_full()
            .items_center()
            .gap(4)
            // 3×3px mechanical lock indicator dot (cold cyan when loaded, dark steel when empty)
            .child(
              div()
                .size(3)
                .flex_none()
                .bg(loadedCount > 0 ? pal.cool : "#ffffff2c"),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .child(
                  renderBayHeader({
                    id: "deck-skills-collapsed-header",
                    index: "03",
                    label: compactSkillsHeader ? "SKILLS" : "NEURAL SKILLS",
                    active: false,
                    activeCol: "#5c6472",
                    right: renderBayStatusPill({
                      showDot: false,
                      borderColor: "#ffffff14",
                      children: [
                        div().w(1).h(9).flex_none().bg("#ffffff1c"),
                        div()
                          .flex_none()
                          .font_family(monoFont())
                          .text_size(7)
                          .font_bold()
                          .line_height(1)
                          .text_color("#7d8592")
                          .child(`0/${catalogCount} STANDBY ▾`),
                      ],
                    }),
                  }),
                ),
            ),
        );
    }

    const buildCatalogLens = () => {
      const cap = 14;
      const shown = available.slice(0, cap);
      const overflow = Math.max(0, available.length - shown.length);
      const lensAccent =
        fullCount > 0 ? cyanCol : partialCount > 0 ? amberCol : pal.steel;

      const bodyItems =
        shown.length === 0
          ? [
              div()
                .font_family(monoFont())
                .text_size(9)
                .text_color(t.dim)
                .child(
                  skills
                    ? "No discovered skills reported for this session."
                    : "Skill telemetry unavailable (reload extension).",
                ),
            ]
          : [
              ...shown.map((sk, idx) => {
                const st = loadedStatusByName.get(sk?.name) || "idle";
                const pillLabel =
                  st === "full"
                    ? "FULL"
                    : st === "partial"
                      ? "PART"
                      : st === "compacted"
                        ? "CMP"
                        : "IDLE";
                const pillCol =
                  st === "full"
                    ? cyanCol
                    : st === "partial"
                      ? amberCol
                      : st === "compacted"
                        ? "#6c7484"
                        : "#5c6472";
                const pillBg =
                  st === "full"
                    ? withAlpha(cyanCol, "20")
                    : st === "partial"
                      ? withAlpha(amberCol, "1e")
                      : "#ffffff08";
                const skName = String(sk?.name || "unknown");
                const skDesc = String(sk?.description || "").trim();

                return h_flex()
                  .id(`deck-skill-catalog-row-${idx}-${skName}`)
                  .w_full()
                  .min_w(0)
                  .gap(5)
                  .px(4)
                  .py(3)
                  .items_start()
                  .bg("#07090f")
                  .border_1()
                  .border_color("#ffffff0e")
                  .cursor_pointer()
                  .hover((s) => s.bg("#101520").border_color(withAlpha(pillCol, "70")))
                  .on_mouse_down("left", stop)
                  .on_click((_ev, cx) => {
                    cx?.stop_propagation?.();
                    if (!targetId) return;
                    this.sendBridgeCommand(
                      targetId,
                      { type: "run_slash", command: `skill:${skName}`, mode: "draft" },
                      cx,
                      "Skill draft failed",
                    );
                  })
                  .child(
                    div()
                      .flex_none()
                      .w(30)
                      .px(2)
                      .py(1)
                      .bg(pillBg)
                      .border_1()
                      .border_color(withAlpha(pillCol, "44"))
                      .font_family(monoFont())
                      .text_size(7.5)
                      .font_bold()
                      .line_height(1.0)
                      .text_color(pillCol)
                      .child(pillLabel),
                  )
                  .child(
                    v_flex()
                      .flex_1()
                      .min_w(0)
                      .gap(1)
                      .child(
                        div()
                          .w_full()
                          .truncate()
                          .font_family(monoFont())
                          .text_size(9)
                          .font_bold()
                          .line_height(1.1)
                          .text_color(st === "idle" ? pal.ink : pillCol === cyanCol ? "#eceae4" : st === "partial" ? "#e5c88a" : "#9aa3b2")
                          .child(skName),
                      )
                      .when(Boolean(skDesc), (col) =>
                        col.child(
                          div()
                            .w_full()
                            .truncate()
                            .font_family(monoFont())
                            .text_size(8)
                            .line_height(1.15)
                            .text_color("#7b8494")
                            .child(skDesc),
                        ),
                      ),
                  );
              }),
              ...(overflow > 0
                ? [
                    div()
                      .pt(2)
                      .font_family(monoFont())
                      .text_size(8)
                      .text_color("#6c7484")
                      .child(`+${overflow} more skills`),
                  ]
                : []),
            ];

      return renderOpticalLensShell({
        width: 304,
        accentCol: lensAccent,
        eyebrow: "NEURAL // SKILL CATALOG",
        title: skills
          ? `${fullCount} FULL · ${availableCount} TOTAL`
          : "CATALOG STANDBY",
        badge: "SKILLS",
        t,
        pal,
        body: bodyItems,
      });
    };

    const buildSkillDetailLens = (sk, chipKey) => {
      const st = sk?.status === "partial" || sk?.status === "compacted" ? sk.status : "full";
      const accentCol = st === "full" ? cyanCol : st === "partial" ? amberCol : "#6c7484";
      const badgeLabel = st === "full" ? "FULL" : st === "partial" ? "PARTIAL" : "PRE-CMP";
      const skName = String(sk?.name || "unknown");
      const scopeLabel = String(sk?.scope || "LOCAL").toUpperCase();
      const viaLabel =
        sk?.via === "command"
          ? "/skill:"
          : sk?.via === "history"
            ? "HIST"
            : "READ";
      const ageLabel =
        typeof sk?.loadedAt === "number" && sk.loadedAt > 0
          ? formatAgeShort(Math.max(0, now - sk.loadedAt))
          : "—";
      const refs = Array.isArray(sk?.refsRead) ? sk.refsRead.filter(Boolean) : [];
      const shownRefs = refs.slice(0, 4);
      const tailPath = sk?.filePath ? formatPathTail(sk.filePath, 3).shortPath : "";
      const desc = String(sk?.description || "").trim();

      const bodyItems = [];
      if (desc) {
        bodyItems.push(
          div()
            .w_full()
            .font_family(monoFont())
            .text_size(8.5)
            .line_height(1.25)
            .text_color("#c4c9d4")
            .child(desc),
        );
      }

      bodyItems.push(
        h_flex()
          .w_full()
          .items_center()
          .justify_between()
          .pt(2)
          .border_t(1)
          .border_color("#ffffff10")
          .font_family(monoFont())
          .text_size(8.5)
          .child(
            h_flex()
              .gap(4)
              .items_center()
              .child(div().text_color(t.dim).child("VIA"))
              .child(div().text_color(pal.ink).font_bold().child(viaLabel)),
          )
          .child(
            h_flex()
              .gap(4)
              .items_center()
              .child(div().text_color(t.dim).child("AGE"))
              .child(div().text_color(pal.ink).font_bold().child(ageLabel)),
          ),
      );

      if (st === "compacted") {
        bodyItems.push(
          div()
            .w_full()
            .px(5)
            .py(3)
            .bg("#0e1118")
            .border_l(2)
            .border_color("#6c7484")
            .font_family(monoFont())
            .text_size(8)
            .line_height(1.2)
            .text_color("#8b94a4")
            .child("Loaded before last compaction · reload to refresh verbatim instructions"),
        );
      } else if (st === "partial") {
        bodyItems.push(
          div()
            .w_full()
            .px(5)
            .py(3)
            .bg(withAlpha(amberCol, "14"))
            .border_l(2)
            .border_color(amberCol)
            .font_family(monoFont())
            .text_size(8)
            .line_height(1.2)
            .text_color("#e5c88a")
            .child("Partially read (truncated) · full SKILL.md not yet in context"),
        );
      }

      if (shownRefs.length > 0) {
        bodyItems.push(
          v_flex()
            .w_full()
            .gap(2)
            .pt(2)
            .border_t(1)
            .border_color("#ffffff10")
            .child(
              div()
                .font_family(monoFont())
                .text_size(7.5)
                .font_bold()
                .text_color(cyanCol)
                .child(`REFS READ (${refs.length})`),
            )
            .children(
              shownRefs.map((refPath) =>
                div()
                  .w_full()
                  .truncate()
                  .font_family(monoFont())
                  .text_size(8)
                  .text_color("#9ca6b6")
                  .child(`· ${String(refPath)}`),
              ),
            )
            .when(refs.length > shownRefs.length, (col) =>
              col.child(
                div()
                  .font_family(monoFont())
                  .text_size(7.5)
                  .text_color("#6c7484")
                  .child(`+${refs.length - shownRefs.length} more`),
              ),
            ),
        );
      }

      if (tailPath) {
        bodyItems.push(
          div()
            .w_full()
            .truncate()
            .pt(2)
            .border_t(1)
            .border_color("#ffffff0e")
            .font_family(monoFont())
            .text_size(7.5)
            .text_color("#636c7a")
            .child(tailPath),
        );
      }

      return renderOpticalLensShell({
        width: 296,
        accentCol,
        eyebrow: `SKILL // ${scopeLabel}`,
        title: skName,
        badge: badgeLabel,
        t,
        pal,
        body: bodyItems,
        footer: [
          renderLensActionButton({
            id: `deck-skill-draft-${chipKey}`,
            label: "DRAFT /skill",
            accentCol,
            onClick: (_ev, cx) => {
              if (!targetId) return;
              this.sendBridgeCommand(
                targetId,
                { type: "run_slash", command: `skill:${skName}`, mode: "draft" },
                cx,
                "Skill draft failed",
              );
            },
            t,
            pal,
          }),
          renderLensActionButton({
            id: `deck-skill-load-${chipKey}`,
            label: "LOAD NOW",
            primary: true,
            accentCol,
            onClick: (_ev, cx) => {
              if (!targetId) return;
              this.sendBridgeCommand(
                targetId,
                { type: "run_slash", command: `skill:${skName}`, mode: "send" },
                cx,
                "Skill load failed",
              );
            },
            t,
            pal,
          }),
        ],
      });
    };

    // Micro-Slot LED Dot Array (up to 18 square 3.5×3.5px dots)
    const maxSlots = 18;
    const totalDots = Math.min(
      maxSlots,
      Math.max(availableCount, fullCount + partialCount + compactedCount),
    );
    const slotCols = [];
    for (let i = 0; i < totalDots; i++) {
      if (i < fullCount) slotCols.push(cyanCol);
      else if (i < fullCount + partialCount) slotCols.push(amberCol);
      else if (i < fullCount + partialCount + compactedCount) slotCols.push("#4b5362");
      else slotCols.push("#ffffff14");
    }

    const glyphCol =
      fullCount > 0 ? cyanCol : partialCount > 0 ? amberCol : "#5c6472";
    const countText = skills ? `${fullCount}/${availableCount}` : "—";

    const hasLoadedSkills = fullCount > 0 || partialCount > 0;
    const rulerTrigger = renderBayHeader({
      id: "deck-skills-ruler",
      index: "03",
      label: compactSkillsHeader ? "SKILLS" : "NEURAL SKILLS",
      active: hasLoadedSkills,
      activeCol: glyphCol,
      right: renderBayStatusPill({
        showDot: false,
        borderColor: hasLoadedSkills ? withAlpha(glyphCol, "44") : "#ffffff14",
        children: [
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(7)
            .font_bold()
            .line_height(1)
            .text_color(fullCount > 0 ? "#eceae4" : partialCount > 0 ? "#e5c88a" : "#7d8592")
            .child(countText),
          partialCount > 0
            ? div()
                .flex_none()
                .font_family(monoFont())
                .text_size(7)
                .font_bold()
                .line_height(1)
                .text_color(amberCol)
                .child(`+${partialCount}`)
            : null,
          h_flex()
            .items_center()
            .gap(1.5)
            .children(slotCols.map((col) => div().size(3).bg(col))),
        ],
      }),
    })
      .cursor_pointer()
      .hover((s) => s.opacity(0.92))
      .when(loadedCount === 0 && this._skillsBayExpanded, (hdr) =>
        hdr.on_mouse_down("left", stop).on_click((_ev, cx) => {
          cx?.stop_propagation?.();
          this._skillsBayExpanded = false;
          cx.notify();
        }),
      );

    const rulerEl = div()
      .w_full()
      .child(
        wrapLazyHoverLens({
          owner: this,
          stateKey: "_activeHoverLensId",
          id: "deck-skills-catalog-lens",
          anchor: "top_left",
          openDelay: 120,
          closeDelay: 220,
          trigger: rulerTrigger,
          buildContent: () => buildCatalogLens(),
        }),
      );

    let bodyEl;
    if (loaded.length === 0) {
      const reticleCorner = (top, left) =>
        div()
          .absolute()
          .when(top, (e) => e.top(4))
          .when(!top, (e) => e.bottom(4))
          .when(left, (e) => e.left(4))
          .when(!left, (e) => e.right(4))
          .size(5)
          .child(
            div()
              .absolute()
              .left(0)
              .right(0)
              .when(top, (e) => e.top(0))
              .when(!top, (e) => e.bottom(0))
              .h(1)
              .bg("#ffffff1c"),
          )
          .child(
            div()
              .absolute()
              .top(0)
              .bottom(0)
              .when(left, (e) => e.left(0))
              .when(!left, (e) => e.right(0))
              .w(1)
              .bg("#ffffff1c"),
          );

      const emptySlotTrigger = h_flex()
        .id("deck-skills-empty-bay")
        .relative()
        .w_full()
        .h(44)
        .px(8)
        .items_center()
        .justify_center()
        .bg("#04060a")
        .border_1()
        .border_color("#ffffff0e")
        .cursor_pointer()
        .hover((s) => s.bg("#080b12").border_color("#ffffff1c"))
        .child(reticleCorner(true, true))
        .child(reticleCorner(true, false))
        .child(reticleCorner(false, true))
        .child(reticleCorner(false, false))
        // Subtle top/bottom center reticle ticks
        .child(div().absolute().top(0).left("50%").w(1).h(4).bg("#ffffff16"))
        .child(div().absolute().bottom(0).left("50%").w(1).h(4).bg("#ffffff16"))
        .child(
          h_flex()
            .items_center()
            .gap(6)
            .child(div().w(10).h(1).bg("#ffffff12"))
            .child(
              div()
                .font_family(monoFont())
                .text_size(8)
                .font_bold()
                .line_height(1.0)
                .text_color(dimSlateCol)
                .child(skills ? "⊹ NO CARTRIDGE LOADED ⊹" : "—"),
            )
            .child(div().w(10).h(1).bg("#ffffff12")),
        );

      bodyEl = div()
        .w_full()
        .child(
          wrapLazyHoverLens({
            owner: this,
            stateKey: "_activeHoverLensId",
            id: "deck-skills-empty-catalog-lens",
            anchor: "top_left",
            openDelay: 120,
            closeDelay: 220,
            trigger: emptySlotTrigger,
            buildContent: () => buildCatalogLens(),
          }),
        );
    } else {
      const nameCounts = new Map();
      const chips = loaded.map((sk) => {
        const rawName = String(sk?.name || "unknown");
        const count = (nameCounts.get(rawName) || 0) + 1;
        nameCounts.set(rawName, count);
        const chipKey = count > 1 ? `${rawName}-${count}` : rawName;
        const st = sk?.status === "partial" || sk?.status === "compacted" ? sk.status : "full";
        const isFull = st === "full";
        const isPartial = st === "partial";
        const leadingGlyph = isFull ? "❖" : isPartial ? "◈" : "◇";
        const glyphColor = isFull ? cyanCol : isPartial ? amberCol : "#656e7e";
        const labelColor = isFull ? "#eceae4" : isPartial ? "#e5c88a" : "#78808f";
        const refsCount = Array.isArray(sk?.refsRead) ? sk.refsRead.length : 0;

        const chipEl = h_flex()
          .id(`deck-skill-chip-${chipKey}`)
          .relative()
          .h(23)
          .pl(7)
          .pr(7)
          .gap(4)
          .items_center()
          .overflow_hidden()
          .cursor_pointer()
          .hover((s) => s.opacity(0.92))
          .on_mouse_down("left", stop)
          .child(
            renderSkillChipShell({
              status: st,
              accentCol: cyanCol,
              canPaint,
            }),
          )
          .child(
            div()
              .relative()
              .flex_none()
              .font_family(monoFont())
              .text_size(8.5)
              .line_height(1.0)
              .text_color(glyphColor)
              .child(leadingGlyph),
          )
          .child(
            div()
              .relative()
              .max_w(130)
              .truncate()
              .font_family(monoFont())
              .text_size(9)
              .when(isFull, (el) => el.font_bold())
              .line_height(1.0)
              .text_color(labelColor)
              .child(rawName),
          )
          .when(refsCount > 0, (el) =>
            el.child(
              div()
                .relative()
                .flex_none()
                .font_family(monoFont())
                .text_size(7.5)
                .font_bold()
                .line_height(1.0)
                .text_color(cyanCol)
                .child(`+${refsCount}`),
            ),
          );

        return wrapLazyHoverLens({
          owner: this,
          stateKey: "_activeHoverLensId",
          id: `deck-skill-lens-${chipKey}`,
          anchor: "top_left",
          openDelay: 120,
          closeDelay: 220,
          trigger: chipEl,
          buildContent: () => buildSkillDetailLens(sk, chipKey),
        });
      });

      bodyEl = h_flex()
        .w_full()
        .flex_wrap()
        .gap(6)
        .p(7)
        .bg("#04060a")
        .border_1()
        .border_color("#ffffff0e")
        .children(chips);
    }

    return v_flex()
      .id("deck-skills-rack")
      .relative()
      .w_full()
      .flex_none()
      .px(12)
      .pt(10)
      .pb(12)
      .gap(10)
      .overflow_hidden()
      .child(
        renderBayArmorFrame({
          variant: "neural",
          bay: "neural",
          fillFrom: "#10141a",
          fillTo: "#07090e",
          borderCol: hasLoadedSkills ? withAlpha(glyphCol, "58") : "#ffffff1c",
          accentCol: hasLoadedSkills ? glyphCol : pal.cool,
          leftRailCol: hasLoadedSkills ? glyphCol : withAlpha(pal.cool, "48"),
          active: hasLoadedSkills,
          alertMode: tacticalAlert,
        }),
      )
      .child(
        v_flex()
          .relative()
          .w_full()
          .gap(10)
          .child(rulerEl)
          .child(bodyEl),
      );
  }

  renderNeuralSkillsBay(tel, targetId, now, t, tacticalAlert = null) {
    // Duty-cycle matrix now lives inside Bay 01 (fcs_visor.js).
    // Bay 03 houses the self-contained Neural Skills Cartridge Rack frame.
    const skillsRackEl = this.renderSkillsCartridgeRack(tel, targetId, t, now, tacticalAlert);

    return v_flex()
      .id("deck-neural-bay")
      .w_full()
      .flex_none()
      .child(skillsRackEl);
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
      .relative()
      .w_full()
      .flex_none()
      .p(10)
      .gap(6)
      .overflow_hidden()
      .child(
        renderChamferFrame({
          cutX: 4,
          cutY: 12,
          fillFrom: withAlpha(statusCol, "1c"),
          fillTo: withAlpha(t.surface, "ee"),
          borderCol: withAlpha(statusCol, "66"),
          accentCol: statusCol,
          checkerCol: null,
          quiet: true,
        }),
      )
      .child(
        h_flex()
          .relative()
          .w_full()
          .gap(7)
          .items_center()
          .when(Boolean(pic), (el) => el.child(pic))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .text_size(12.5)
              .font_bold()
              .truncate()
              .child(subtitle && subtitle !== progName ? `${progName} // ${subtitle}` : progName),
          )
          .child(
            div()
              .flex_none()
              .px(5)
              .py(1)
              .bg(withAlpha(statusCol, "24"))
              .border_l(1.5)
              .border_color(statusCol)
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .text_color(statusCol)
              .child(String(status).toUpperCase()),
          ),
      )
      .when(Boolean(cwd), (el) =>
        el.child(
          div()
            .relative()
            .font_family(monoFont())
            .text_size(9.5)
            .text_color(t.dim)
            .truncate()
            .child(cwd),
        ),
      )
      .child(
        h_flex()
          .relative()
          .w_full()
          .gap(6)
          .items_center()
          .child(
            div()
              .flex_1()
              .min_w(0)
              .font_family(monoFont())
              .text_size(9.5)
              .text_color(t.muted)
              .truncate()
              .child([item.spaceName, a.address].filter(Boolean).join(" // ")),
          )
          .child(
            div()
              .id(`deck-nonpi-focus-${a.address}`)
              .relative()
              .h(19)
              .px(7)
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .text_color(t.foreground)
              .overflow_hidden()
              .flex()
              .items_center()
              .cursor_pointer()
              .child(
                renderChamferFrame({
                  cutX: 12,
                  cutY: 28,
                  fillFrom: withAlpha(t.accent, "20"),
                  borderCol: withAlpha(t.accent, "77"),
                  accentCol: t.accent,
                }),
              )
              .on_mouse_down("left", stop)
              .on_click(() => {
                if (a.pane) run("pane.focus", { pane: a.pane });
                else run("agent.focus", { terminal: a.address });
              })
              .child(div().relative().child("FOCUS")),
          ),
      );
  }

  renderNonPiHarness(children, t) {
    if (!Array.isArray(children) || children.length === 0) return null;
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
    const stop = (_e, cx) => cx.stop_propagation();
    const activeCount = children.filter(
      (c) => c.status === "working" || c.status === "blocked" || c.status === "error",
    ).length;

    const btn = (id, label, danger, onClick) =>
      div()
        .id(id)
        .h(20)
        .px(6)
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
          index: "03",
          id: "deck-harness-header-nonpi",
          open: this.folds.harness,
          title: "HARNESS",
          count: children.length,
          right: div()
            .font_family(monoFont())
            .text_size(9)
            .font_bold()
            .text_color(activeCount > 0 ? t.working : t.dim)
            .child(activeCount > 0 ? `${activeCount} LIVE` : `${children.length} SUB`),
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
                  .bg(t.surface)
                  .border_1()
                  .border_color(status === "working" ? withAlpha(t.working, "55") : status === "blocked" ? withAlpha(t.blocked, "66") : t.border)
                  .child(
                    h_flex()
                      .w_full()
                      .gap(6)
                      .items_center()
                      .child(agentStatusMark(status === "completed" ? "done" : status, t, true, mp))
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
      .relative()
      .p(12)
      .gap(4)
      .overflow_hidden()
      .child(
        renderChamferFrame({
          cutX: 4,
          cutY: 14,
          fillFrom: withAlpha(t.surface, "ee"),
          fillTo: withAlpha(t.background, "dd"),
          borderCol: withAlpha(t.border, "bb"),
          accentCol: withAlpha(t.accent, "66"),
          checkerCol: null,
          quiet: true,
        }),
      )
      .child(
        div()
          .relative()
          .text_size(12)
          .text_color(t.muted)
          .child("No agent focused in this tab or space."),
      )
      .child(
        div()
          .relative()
          .text_size(11)
          .text_color(t.dim)
          .child("Select any agent in AGENTS above to inspect its session, harness, and changes."),
      );
  }

  renderRail(agentData, targetId, nonPiAddr, t, inlineSpaces = false, allSpaces = []) {
    const pal = deckPalette(t);
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
    const ordered = agentData.ordered ?? [];
    const activeBoundAddr = nonPiAddr || targetId || null;
    const isManualPin = Boolean(!nonPiAddr && targetId && this.pinnedId && targetId === this.pinnedId);
    const stop = (_e, cx) => cx.stop_propagation();
    const spaceRailRows =
      inlineSpaces && this.spacesList ? this.spacesList.rows(t, true, allSpaces) : [];
    const tel = targetId ? this.telemetryMap[targetId] ?? null : null;
    const hasCtxPct =
      typeof tel?.context?.percent === "number" && Number.isFinite(tel.context.percent);
    const ctxPct = hasCtxPct ? Math.max(0, Math.min(100, tel.context.percent)) : 0;
    const ctxCol = hasCtxPct
      ? (t[computeContextTone(ctxPct)] ?? contextBarColor(ctxPct, t))
      : pal.steel;
    const rawPhase = String(tel?.cockpit?.phase || "").toLowerCase();
    const isBlocked =
      tel?.status === "blocked" ||
      tel?.status === "error" ||
      Boolean(tel?.cockpit?.pendingAsk);
    const isWorking = !isBlocked && tel?.status === "working";
    const phaseLabel = isBlocked
      ? "BLOCKED"
      : !isWorking
        ? "IDLE"
        : rawPhase === "tool"
          ? "TOOL"
          : rawPhase === "streaming"
            ? "STREAM"
            : rawPhase === "compacting"
              ? "COMPACT"
              : "THINK";
    const phaseCol = isBlocked
      ? t.blocked
      : !isWorking
        ? pal.steel
        : rawPhase === "tool"
          ? pal.cool
          : rawPhase === "streaming"
            ? t.working
            : rawPhase === "compacting"
              ? (t.warning || t.ansi3 || t.working)
              : t.accent;
    const liveWorkerCount = Array.isArray(tel?.workers)
      ? tel.workers.filter((w) => w && (w.status === "working" || w.status === "blocked")).length
      : 0;

    return v_flex()
      .id("pi-deck-rail")
      .relative()
      .size_full()
      .min_h(0)
      .text_size(12)
      .overflow_hidden()
      .bg(t.chrome)
      .child(renderGrainOverlay(0.28))
      .when(spaceRailRows.length > 0, (el) =>
        el.child(
          v_flex()
            .id("deck-rail-spaces")
            .flex_none()
            .pt(6)
            .pb(5)
            .gap(3)
            .border_b(1)
            .border_color(pal.hairline)
            .children(spaceRailRows),
        ),
      )
      .when(Boolean(targetId), (el) =>
        el.child(
          h_flex()
            .flex_none()
            .justify_center()
            .pt(6)
            .pb(5)
            .border_b(1)
            .border_color(pal.hairline)
            .child(
              v_flex()
                .id("deck-rail-avionics-capsule")
                .items_center()
                .gap(4)
                .py(5)
                .px(3)
                .bg("#0b0d13")
                .border_1()
                .border_color("#ffffff16")
                .tooltip(
                  [
                    phaseLabel,
                    hasCtxPct ? `CTX ${Math.round(ctxPct)}%` : "CTX --",
                    liveWorkerCount > 0 ? `${liveWorkerCount} LIVE WORKER${liveWorkerCount > 1 ? "S" : ""}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                )
                .child(
                  div()
                    .id("deck-rail-phase-lamp")
                    .w(5)
                    .h(5)
                    .rounded_full()
                    .bg(phaseCol)
                    .when((isWorking || isBlocked) && mp.ambient, (d) =>
                      d.loop("opacity", { from: 0.35, to: 1.0, period: 1100, easing: "ease-in-out" }),
                    ),
                )
                .child(
                  div()
                    .w(6)
                    .h(26)
                    .relative()
                    .bg("#ffffff10")
                    .overflow_hidden()
                    .child(
                      div()
                        .absolute()
                        .bottom(0)
                        .left(0)
                        .right(0)
                        .h(`${hasCtxPct ? Math.max(4, Math.min(100, Math.round(ctxPct))) : 4}%`)
                        .bg(ctxCol),
                    ),
                )
                .child(
                  div()
                    .font_family(monoFont())
                    .text_size(8)
                    .text_color(hasCtxPct ? pal.ink : t.dim)
                    .child(hasCtxPct ? `${Math.round(ctxPct)}%` : "--"),
                )
                .when(liveWorkerCount > 0, (c) =>
                  c.child(
                    div()
                      .px(2)
                      .bg(withAlpha(t.working, "22"))
                      .border_1()
                      .border_color(withAlpha(t.working, "66"))
                      .font_family(monoFont())
                      .text_size(7.5)
                      .font_bold()
                      .text_color(t.working)
                      .child(`W${liveWorkerCount}`),
                  ),
                ),
            ),
        ),
      )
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
                    .child(agentStatusMark(item.effectiveStatus, t, true, mp)),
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

  openTitleModal() {
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
    this._activeHoverLensId = null;
    this._activePopoverId = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
    const currentTitle = resolveDeckTitle({
      sharedTitle: shared("pi-deck.title"),
      propTitle: props()?.title,
    });
    openOverlay({
      mod: "pi-deck",
      kind: "dialog",
      width: 390,
      height: 196,
      props: {
        modal: "title",
        currentTitle,
      },
    });
  }

  submitTitleModal(resetDefault = false) {
    const next = resetDefault
      ? null
      : String(this.titleDraft ?? "").replace(/[\r\n\t]+/g, " ").trim() || null;
    setShared("pi-deck.title", next);
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  renderTitleModal(t) {
    return renderTitleModalView(this, t);
  }

  openCommandModal(item, targetId) {
    if (!item?.name) return;
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
    this._activeHoverLensId = null;
    this._activePopoverId = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
    openOverlay({
      mod: "pi-deck",
      kind: "dialog",
      width: 440,
      height: 224,
      props: {
        modal: "command",
        command: item.name,
        description: item.description || "",
        argumentHint: item.argumentHint || "",
        scope: item.scope || "global",
        targetId: targetId || this.targetId || null,
      },
    });
  }

  submitCommandModal(mode = "send", cx) {
    if (this.modalSubmitting) return;
    if (!this.commandName || !this.commandTargetId) {
      const id = props()?.overlay;
      if (id) closeOverlay(id);
      return;
    }
    const args = String(this.commandArgs ?? "").trim();
    const cmdBody = {
      type: "run_slash",
      command: this.commandName,
      mode: mode === "draft" ? "draft" : "send",
      ...(args ? { args } : {}),
    };
    this.modalSubmitting = true;
    this.sendBridgeCommand(
      this.commandTargetId,
      cmdBody,
      cx,
      `/${this.commandName} failed`,
      () => {
        this.modalSubmitting = false;
      },
      () => {
        const id = props()?.overlay;
        if (id) closeOverlay(id);
      },
    );
  }

  renderCommandModal(t) {
    return renderCommandModalView(this, t);
  }

  openRoleDispatchModal(roleId, targetId) {
    if (!roleId) return;
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
    this._activeHoverLensId = null;
    this._activePopoverId = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
    this.dispatchContextFiles = new Set();
    this.dispatchWaitMode = "sync";
    this.dispatchRuntime = "auto";
    this.dispatchIsolation = "default";
    const resolvedTarget = targetId || this.targetId || null;
    const candidateFiles = this.getDispatchCandidateFiles();
    openOverlay({
      mod: "pi-deck",
      kind: "dialog",
      width: 480,
      height: 360,
      props: {
        modal: "dispatch",
        roleId,
        targetId: resolvedTarget,
        candidateFiles,
      },
    });
  }

  submitDispatchModal(mode = "send", cx) {
    if (this.modalSubmitting) return;
    const task = String(this.dispatchTask ?? "").trim();
    if (!task) {
      notify({
        title: "Task required",
        body: "Please enter a task description before dispatching.",
        level: "warning",
      });
      return;
    }
    if (!this.dispatchTargetId || !this.dispatchRoleId) {
      const id = props()?.overlay;
      if (id) closeOverlay(id);
      return;
    }
    this.modalSubmitting = true;
    this.sendBridgeCommand(
      this.dispatchTargetId,
      {
        type: "dispatch_role",
        roleId: this.dispatchRoleId,
        task,
        mode: mode === "draft" ? "draft" : "send",
        waitMode: this.dispatchWaitMode === "async" ? "async" : "sync",
        ...(this.dispatchRuntime && this.dispatchRuntime !== "auto"
          ? { runtime: this.dispatchRuntime }
          : {}),
        ...(this.dispatchIsolation === "overlay" || this.dispatchIsolation === "none"
          ? { isolation: this.dispatchIsolation }
          : {}),
        contextFiles: Array.from(this.dispatchContextFiles ?? []),
      },
      cx,
      `Dispatch ${this.dispatchRoleId} failed`,
      () => {
        this.modalSubmitting = false;
      },
      () => {
        const id = props()?.overlay;
        if (id) closeOverlay(id);
      },
    );
  }

  renderDispatchModal(t) {
    return renderDispatchModalView(this, t);
  }

  collectLiveLedgerEntries() {
    const entries = [];
    const pushSnap = (tel, fallbackAddr) => {
      if (!tel || typeof tel !== "object") return;
      const cost =
        typeof tel.context?.cost === "number" && Number.isFinite(tel.context.cost)
          ? tel.context.cost
          : 0;
      const tokens =
        typeof tel.context?.tokens === "number" && Number.isFinite(tel.context.tokens)
          ? tel.context.tokens
          : null;
      const turns = typeof tel.turns === "number" && Number.isFinite(tel.turns) ? tel.turns : 0;
      if (cost <= 0 && (tokens ?? 0) <= 0 && turns <= 0) return;

      const isSub = Boolean(tel.isSubagent);
      const termId = String(tel.terminalId || fallbackAddr || "term");
      const safeTerm = safeTerminalFileId(termId);
      const sessId = String(tel.sessionId || "").trim();
      const updatedAt = typeof tel.updatedAt === "number" ? tel.updatedAt : Date.now();
      const startedAt =
        typeof tel.startedAt === "number" && Number.isFinite(tel.startedAt) && tel.startedAt > 0
          ? tel.startedAt
          : updatedAt;
      const key =
        typeof tel.ledgerKey === "string" && tel.ledgerKey.trim()
          ? tel.ledgerKey.trim()
          : isSub
            ? `sub:${safeTerm}:${sessId || `${tel.pid || 0}:${startedAt}`}`
            : `main:${sessId || `${safeTerm}:${startedAt}`}`;
      const project = tel.cwd ? formatPathTail(tel.cwd, 1).name : "unknown";
      const tierId = isSub
        ? (tel.role?.tierId ?? null)
        : (tel.tierBar?.items?.find((i) => i.active)?.tierId ?? null);
      entries.push({
        key,
        sessionId: sessId,
        terminalId: termId,
        isSubagent: isSub,
        parentAddress: tel.parentAddress ?? null,
        role: isSub ? (tel.role?.roleId ?? null) : null,
        cwd: tel.cwd || "",
        project,
        sessionName: tel.sessionName ?? null,
        provider: tel.model?.provider || "",
        modelId: tel.model?.id || "",
        tierId,
        startedAt,
        updatedAt,
        turns,
        tokens,
        cost,
        cacheHitPct: tel.cockpit?.sessionCacheHitPct ?? tel.cockpit?.cacheHitPct ?? null,
      });
    };

    for (const [addr, tel] of Object.entries(this.telemetryMap || {})) {
      pushSnap(tel, addr);
    }
    for (const [addr, tel] of Object.entries(this.subTelemetryMap || {})) {
      pushSnap(tel, addr);
    }
    return entries;
  }

  openLedgerModal() {
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
    this._workspaceReticleKey = null;
    this._activeHoverLensId = null;
    this._activePopoverId = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
    openOverlay({
      mod: "pi-deck",
      kind: "dialog",
      width: 0.74,
      height: 0.78,
      props: {
        modal: "ledger",
        liveEntries: this.collectLiveLedgerEntries(),
      },
    });
  }

  refreshLedgerModal(cx) {
    if (this.closed || this.modal !== "ledger" || checking()) return;
    this.ledgerLoading = true;
    cx.notify();
    const ledgerPath = `${telemetryDir()}/cost-ledger.json`;
    cx.spawn(async (cx) => {
      try {
        const raw = await readTextFile(ledgerPath);
        if (this.closed) return;
        const parsed = parseJsonSafe(raw);
        this.ledgerEntries = Array.isArray(parsed?.entries) ? parsed.entries : [];
      } catch {
        if (!this.closed) this.ledgerEntries = [];
      } finally {
        this.ledgerLoading = false;
        if (!this.closed) cx.notify();
      }
    });
  }

  renderLedgerModal(t) {
    return renderLedgerModalView(this, t);
  }

  renderSpacesPart(t, narrow, mac, width) {
    const searchRow = mac && !narrow && !window()?.fullscreen;
    const allSpaces = spaces();
    const spaceRows = this.spacesList.rows(t, narrow, allSpaces);
    const active = allSpaces.find((s) => s.active)?.id;
    if (
      active !== this.revealedSpace ||
      this.spacesList.activeAt !== this.revealedSpaceAt ||
      this.spacesNarrow !== narrow
    ) {
      this.revealedSpace = active;
      this.revealedSpaceAt = this.spacesList.activeAt;
      this.spacesNarrow = narrow;
      if (this.spacesList.activeAt >= 0) {
        this.spacesScroll.scroll_to_item(this.spacesList.activeAt);
      }
    }
    const cancelDrag = (cx) => {
      if (this.spacesList.pressed === null) return;
      this.spacesList.pressed = this.spacesList.over = null;
      cx.notify();
    };
    return v_flex()
      .id("deck-spaces-part")
      .relative()
      .size_full()
      .min_h(0)
      .overflow_hidden()
      .text_size(12.5)
      .text_color(t.foreground)
      .bg(t.chrome)
      .child(renderGrainOverlay(0.28))
      .on_window_mouse_move((e, cx) => {
        if (e.pressed_button !== "left") cancelDrag(cx);
      })
      .when(searchRow, (el) =>
        el.child(
          h_flex()
            .relative()
            .flex_none()
            .px(8)
            .pt(6)
            .pb(2)
            .child(renderSidebarSearch(t, mac, width)),
        ),
      )
      .child(
        div()
          .relative()
          .child(
            renderSpacesSectionHeader({
              count: allSpaces.length,
              narrow,
              t,
            }),
          ),
      )
      .child(
        v_flex()
          .id("deck-spaces-list")
          .relative()
          .flex_1()
          .min_h(0)
          .px(narrow ? 0 : 8)
          .pb(6)
          .gap(3)
          .overflow_y_scrollbar()
          .mode("hover")
          .track_scroll(this.spacesScroll)
          .on_size_change((size, cx) => {
            if (this.closed || !this.spacesList || this.spacesList.activeAt < 0) return;
            const h = toLayoutPx(size.height);
            if (Math.abs((this._spacesListHeight ?? 0) - h) < 2) return;
            this._spacesListHeight = h;
            this.spacesScroll.scroll_to_item(this.spacesList.activeAt);
            cx.notify();
          })
          .on_mouse_up("left", (_e, cx) => cancelDrag(cx))
          .children(spaceRows),
      );
  }

  render(cx) {
    const t = theme();
    if (this.sidebarMenu) return this.sidebarMenu.render(t);
    if (this.modal === "hidden-tabs" && this.titlebarTabs) {
      return this.titlebarTabs.render(cx);
    }
    if (this.part === "tabs" && this.titlebarTabs) {
      return this.titlebarTabs.render(cx);
    }
    if (this.part === "pane" && this.paneHeader) {
      return this.paneHeader.render();
    }
    if (this.part === "top" || this.part === "foot" || this.part === "spaces") {
      const root = layout();
      const node = findNode(root, SIDEBAR.id);
      const width = node?.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
      const narrow = !expanded(width);
      const mac = window()?.platform === "macos";
      if (this.part === "top") {
        rememberWidth(root, node);
        return renderSidebarTop(t, narrow, mac, width);
      }
      if (this.part === "foot") {
        return renderSidebarFooter(t, narrow);
      }
      return this.spacesList
        ? this.renderSpacesPart(t, narrow, mac, width)
        : div().size_full();
    }

    const ts = computeResponsiveTypeScale(this.panelWidth);
    const mp = motionPolicy(shared("pi-deck.motion"));
    this._ts = ts;
    this._mp = mp;
    if (this.modal === "worker") return this.renderWorkerModal(t);
    if (this.modal === "diff") return this.renderDiffModal(t);
    if (this.modal === "title") return this.renderTitleModal(t);
    if (this.modal === "command") return this.renderCommandModal(t);
    if (this.modal === "dispatch") return this.renderDispatchModal(t);
    if (this.modal === "ledger") return this.renderLedgerModal(t);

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
    const agentChangedSig = Object.entries(this.agentChanged)
      .map(([addr, entry]) => `${addr}:${entry?.s ?? entry?.status ?? ""}:${entry?.at ?? 0}`)
      .join(",");
    const agentSig = [
      sortMode,
      liveAgents
        .map(
          (a) =>
            `${a?.address ?? ""}:${a?.status ?? ""}:${a?.title ?? ""}:${a?.pinned ? 1 : 0}:${a?.paneId ?? a?.pane ?? ""}`,
        )
        .join("|"),
      ctxData.focused?.pane ?? ctxData.focused?.terminal ?? "",
      ctxData.terminals?.length ?? 0,
      ctxData.spaces?.length ?? 0,
      agentChangedSig,
    ].join("||");
    let agentData;
    if (this._agentGroupsCache && this._agentGroupsCache.sig === agentSig) {
      agentData = this._agentGroupsCache.data;
    } else {
      agentData = buildGlobalAgentGroups({
        agents: liveAgents,
        terminals: ctxData.terminals,
        panes: ctxData.panes,
        spaces: ctxData.spaces,
        sortMode,
        changedMap: this.agentChanged,
      });
      this._agentGroupsCache = { sig: agentSig, data: agentData };
    }
    if (!checking() && !isFloat) {
      setAgentOrder(agentData.ordered.map((x) => x.agent.address));
    }

    const nonPiTarget = this.resolveFocusedNonPi(ctxData, liveAgents, agentData);
    const resolved = resolveTargetOrchestrator({
      ...ctxData,
      agents: liveAgents,
      pinnedId: this.pinnedId,
      telemetryMap: this.telemetryMap,
      now,
    });

    const nextSig = this.computeSignature(ctxData, liveAgents);
    if (!checking() && nextSig !== this.loadedSig && !this.loadPending) {
      this.refreshAll(cx, false);
    }

    const standaloneSpacesNode = isSidebar ? findNode(layout(), "spaces") : null;
    const inlineSpaces = Boolean(
      isSidebar && (!standaloneSpacesNode || standaloneSpacesNode.hidden),
    );
    if (inlineSpaces && !this.spacesList && !this.closed) {
      this.spacesList = new DeckSpaceList(cx, !checking());
    } else if (!inlineSpaces && this.spacesList) {
      this.spacesList.dispose();
      this.spacesList = null;
    }

    if (sidebarNarrow) {
      this.stopTickTimer();
      return this.renderRail(
        agentData,
        nonPiTarget ? null : resolved.targetId,
        nonPiTarget?.agent?.address ?? null,
        t,
        inlineSpaces,
        ctxData.spaces,
      );
    }

    const targetId = nonPiTarget ? null : resolved.targetId;
    const tel = targetId ? this.telemetryMap[targetId] ?? null : null;
    if (!checking() && targetId && !tel && !this.loadPending) {
      this.scheduleTelemetryRetry(cx);
    }
    let workers;
    let workerParts;
    if (targetId) {
      const subMap = this.subTelemetryMap && typeof this.subTelemetryMap === "object"
        ? this.subTelemetryMap
        : {};
      const subWorkerSigParts = [];
      const seenSubAddrs = new Set();
      if (Array.isArray(tel?.workers)) {
        for (const w of tel.workers) {
          const addr = w?.address;
          if (!addr || seenSubAddrs.has(addr)) continue;
          seenSubAddrs.add(addr);
          subWorkerSigParts.push(`${addr}:${subMap[addr]?.updatedAt ?? ""}`);
        }
      }
      for (const [addr, subTel] of Object.entries(subMap)) {
        if (subTel?.parentAddress === targetId && !seenSubAddrs.has(addr)) {
          seenSubAddrs.add(addr);
          subWorkerSigParts.push(`${addr}:${subTel?.updatedAt ?? ""}`);
        }
      }
      const termSig = (Array.isArray(ctxData.terminals) ? ctxData.terminals : [])
        .map((k) => {
          const st = typeof k?.status === "object" ? k.status?.state ?? "" : k?.status ?? "";
          return `${k?.address ?? k?.id ?? ""}:${k?.state ?? ""}:${st}:${k?.title ?? ""}`;
        })
        .join("|");
      const paneSig = (Array.isArray(ctxData.panes) ? ctxData.panes : [])
        .map((p) => {
          const st = typeof p?.status === "object" ? p.status?.state ?? "" : p?.status ?? "";
          return `${p?.terminal ?? p?.id ?? ""}:${st}:${p?.title ?? ""}`;
        })
        .join("|");
      const workersSig = [
        targetId,
        tel?.updatedAt ?? "",
        tel?.workers?.length ?? 0,
        tel?.harness?.workers?.length ?? 0,
        tel?.harness?.updatedAt ?? "",
        subWorkerSigParts.join(","),
        termSig,
        paneSig,
      ].join("||");
      if (this._workersMergeCache && this._workersMergeCache.sig === workersSig) {
        workers = this._workersMergeCache.workers;
        workerParts = this._workersMergeCache.workerParts;
      } else {
        workers = mergeWorkersWithLive({
          telemetry: tel,
          orchestratorId: targetId,
          terminals: ctxData.terminals,
          panes: ctxData.panes,
          subTelemetryMap: this.subTelemetryMap,
        });
        workerParts = partitionWorkers(workers);
        this._workersMergeCache = { sig: workersSig, workers, workerParts };
      }
    } else {
      workers = [];
      workerParts = partitionWorkers(workers);
    }
    const { live: liveWorkers, settled: settledWorkers, counts: workerCounts } = workerParts;
    const resolvedWorkerCounts = workerCounts;
    const blockedWorkers = liveWorkers.filter((w) => w?.status === "blocked");
    const hasIntercept = Boolean(tel?.cockpit?.pendingAsk || blockedWorkers.length > 0);
    const hasOverdrive = Boolean(
      (typeof tel?.contextPercent === "number" && tel.contextPercent >= 80) ||
        (typeof tel?.context?.percent === "number" && tel.context.percent >= 80) ||
        (resolvedWorkerCounts?.error || 0) > 0,
    );
    const tacticalAlert = hasIntercept ? "intercept" : hasOverdrive ? "overdrive" : null;
    const currLiveCount = liveWorkers.length;
    if (this._prevLiveWorkerCount > 0 && currLiveCount === 0 && settledWorkers.length > 0) {
      this.folds = { ...this.folds, harnessSettled: true };
    }
    this._prevLiveWorkerCount = currLiveCount;
    const hasHarnessWing =
      !nonPiTarget &&
      Boolean(targetId) &&
      Boolean(tel) &&
      (Boolean(tel?.configuredRoles?.length) || (resolvedWorkerCounts?.total ?? 0) > 0);
    const harnessAutoActive =
      (resolvedWorkerCounts?.live ?? 0) > 0 || (resolvedWorkerCounts?.blocked ?? 0) > 0;
    const harnessWingOpen = hasHarnessWing
      ? resolveWingOpenState(this.folds?.harnessWingOverride ?? null, harnessAutoActive)
      : false;
    const darkState = computeDarkCockpitState(tel, workers, now);
    this._darkState = darkState;
    this.ensureTickTimer(workerCounts.live > 0 || tel?.status === "working", cx);

    const touchedSubSigParts = [];
    const seenTouchedAddrs = new Set();
    const touchedSubMap = this.subTelemetryMap && typeof this.subTelemetryMap === "object"
      ? this.subTelemetryMap
      : {};
    for (const w of workers) {
      const addr = w?.address ?? "";
      const key = w?.id ?? addr;
      const subTel = addr ? touchedSubMap[addr] : null;
      if (addr) seenTouchedAddrs.add(addr);
      touchedSubSigParts.push(
        `${key}:${subTel?.updatedAt ?? ""}:${subTel?.touched?.updatedAt ?? ""}:${subTel?.touched?.files?.length ?? 0}`,
      );
    }
    if (targetId) {
      for (const [addr, subTel] of Object.entries(touchedSubMap)) {
        if (subTel?.parentAddress === targetId && !seenTouchedAddrs.has(addr)) {
          seenTouchedAddrs.add(addr);
          touchedSubSigParts.push(
            `${addr}:${subTel?.updatedAt ?? ""}:${subTel?.touched?.updatedAt ?? ""}:${subTel?.touched?.files?.length ?? 0}`,
          );
        }
      }
    }
    const touchedSig = [
      targetId ?? "",
      tel?.touched?.updatedAt ?? "",
      tel?.touched?.currentTurn ?? 0,
      tel?.touched?.files?.length ?? 0,
      touchedSubSigParts.join(","),
    ].join("||");
    let touchedData;
    if (this._touchedMergeCache && this._touchedMergeCache.sig === touchedSig) {
      touchedData = this._touchedMergeCache.touchedData;
    } else {
      touchedData = mergeTouchedWithSubagents({
        mainTouched: tel?.touched ?? null,
        subTelemetryMap: this.subTelemetryMap,
        orchestratorId: targetId,
        workers,
      });
      this._touchedMergeCache = { sig: touchedSig, touchedData };
    }
    const touchedFiles = touchedData.files;
    const touchedTotals = touchedData.totals;
    const currentTurn = touchedData.currentTurn;

    const mainWorking = tel?.status === "working";
    const headerBadgeAddr = nonPiTarget ? nonPiTarget.agent.address : targetId;
    const headerBadgeStatus = nonPiTarget
      ? nonPiTarget.effectiveStatus
      : tel?.status || "idle";

    const stop = (_e, cx) => cx.stop_propagation();

    const deckTitle = resolveDeckTitle({
      sharedTitle: shared("pi-deck.title"),
      propTitle: props()?.title,
    });
    const titleSegs = splitDeckTitleSegments(deckTitle);
    const motionGlyph = mp.mode === "full" ? "◈" : mp.mode === "subtle" ? "◇" : "·";
    const motionTip = `Motion: ${mp.mode.toUpperCase()} (click to cycle)`;
    const soundMode = resolveSoundMode(shared("pi-deck.sound"));
    const soundGlyph = soundMode === "subtle" ? "♪" : "⊘";
    const soundTip = `Sound: ${soundMode.toUpperCase()} (click to toggle)`;
    const pal = deckPalette(t);
    const stateToneCol =
      darkState.mode === "alert"
        ? t.blocked
        : darkState.mode === "engaged"
          ? t.accent
          : pal.steel;
    const earPaintCol =
      !nonPiTarget && darkState.mode === "alert"
        ? t.blocked
        : (!nonPiTarget && mainWorking) || headerBadgeStatus === "working"
          ? t.working
          : t.accent;
    const isPinnedTarget = !nonPiTarget && resolved.pinned;

    const agentsEl = this.renderAgentsSection(
      agentData,
      targetId,
      nonPiTarget?.agent?.address ?? null,
      sortMode,
      now,
      t,
    );

    return v_flex()
      .id("pi-deck-root")
      .relative()
      .when(Boolean(this.panelFocus), (el) => el.track_focus(this.panelFocus))
      .on_key_down((e, cx) => {
        if (
          this.modal ||
          e.modifiers?.control ||
          e.modifiers?.platform ||
          e.modifiers?.alt ||
          e.modifiers?.shift
        ) {
          return;
        }
        const k = String(e.key || "").toLowerCase();
        if (k === "r") {
          this.refreshAll(cx, true);
          cx.stop_propagation();
        } else if (k === "l") {
          this.openLedgerModal();
          cx.stop_propagation();
        }
      })
      .when(mp.transitions, (el) =>
        el.transition("opacity", { duration: 220, easing: "ease-out" }),
      )
      .on_size_change((sz, cx) => {
        if (this.closed) return;
        const w = toLayoutPx(sz.width);
        if (Math.abs((this.panelWidth ?? 0) - w) >= 4) {
          this.panelWidth = w;
          cx.notify();
        }
      })
      .size_full()
      .min_h(0)
      .overflow_hidden()
      .text_color(t.foreground)
      .text_size(12.5)
      .when(isSidebar || bare, (el) => el.bg(t.chrome))
      .when(!isSidebar && (isFloat || !bare), (el) => el.bg(t.background).border_1().border_color(t.border))
      .child(renderGrainOverlay(0.28))
      // Ultra-minimal utility strip (18px right-aligned micro-instrument bar in sidebar mode)
      .child(
        (() => {
          const makeUtilKey = ({
            id,
            label,
            icon,
            active = false,
            accentCol,
            eyebrow,
            title,
            badge,
            body,
            labelLoop = null,
            onClick,
          }) =>
            wrapLazyHoverLens({
              owner: this,
              stateKey: "_activeHoverLensId",
              id: `${id}-lens`,
              anchor: "top_left",
              openDelay: 180,
              closeDelay: 180,
              trigger: renderKeycap({
                id,
                height: isSidebar ? 14 : 15,
                px: icon ? 3 : 4,
                gap: 0,
                active,
                accentCol: accentCol || t.accent,
                onMouseDown: stop,
                onClick,
                child: icon
                  ? icon
                  : div()
                      .font_family(monoFont())
                      .text_size(isSidebar ? 8 : 8.5)
                      .font_bold()
                      .line_height(1.0)
                      .text_color(active ? (accentCol || t.accent) : t.muted)
                      .when(Boolean(labelLoop), (el) => el.loop("opacity", labelLoop))
                      .child(label),
              }),
              buildContent: () =>
                renderOpticalLensShell({
                width: 210,
                accentCol: accentCol || t.accent,
                eyebrow,
                title,
                badge,
                body,
                t,
                pal,
              }),
            });

          const rulerWidthLoop = standbyBreathSpec(mp, "rulerWidth");
          const rulerOpacityLoop = standbyBreathSpec(mp, "rulerOpacity");
          const rulerCol =
            darkState.mode === "alert"
              ? t.blocked
              : mp.mode === "full"
                ? t.accent
                : stateToneCol;

          return h_flex()
            .id("deck-utility-strip")
            .relative()
            .h(isSidebar ? 18 : 20)
            .flex_none()
            .px(6)
            .gap(3)
            .items_center()
            .bg(isSidebar ? "#06070b" : MONOLITH_SURFACE.glassBg)
            .border_b(1)
            .border_color("#ffffff0c")
            .overflow_hidden()
            // Precision 1.5px optical datum breath ruler (expands width + opacity in FULL mode)
            .child(
              div()
                .id("deck-optical-breath-ruler")
                .absolute()
                .bottom(0)
                .left(6)
                .w(rulerWidthLoop ? rulerWidthLoop.from : mp.mode === "subtle" ? 16 : 12)
                .h(rulerWidthLoop ? 1.5 : 1)
                .when(Boolean(rulerWidthLoop), (r) => r.loop("width", rulerWidthLoop))
                .child(
                  div()
                    .size_full()
                    .bg(mp.mode === "off" ? withAlpha(rulerCol, "66") : rulerCol)
                    .when(Boolean(rulerOpacityLoop), (r) => r.loop("opacity", rulerOpacityLoop)),
                ),
            )
            .when(!isSidebar, (bar) =>
              bar
                .child(
                  svg("mods/pi-deck/icons/emblem-deck.svg")
                    .size(10)
                    .flex_none()
                    .text_color(
                      darkState.mode === "cruise"
                        ? pal.steel
                        : darkState.mode === "alert"
                          ? t.blocked
                          : t.accent,
                    ),
                )
                .child(
                  h_flex()
                    .id("deck-masthead-title")
                    .min_w(0)
                    .px(2)
                    .gap(3)
                    .items_center()
                    .font_family(displayFont())
                    .text_size(9.5)
                    .font_weight(700)
                    .cursor_pointer()
                    .hover((s) => s.bg(MONOLITH_SURFACE.keycapBgHover))
                    .on_mouse_down("left", stop)
                    .on_click(() => this.openTitleModal())
                    .when(Boolean(titleSegs.lead), (el) =>
                      el.child(div().flex_none().text_color(pal.ink).child(titleSegs.lead)),
                    )
                    .when(Boolean(titleSegs.sep), (el) =>
                      el.child(div().flex_none().text_size(8.5).text_color(pal.steel).child(titleSegs.sep)),
                    )
                    .child(
                      div()
                        .min_w(0)
                        .truncate()
                        .text_color(t.muted)
                        .child(titleSegs.rest),
                    ),
                ),
            )
            .when(isSidebar && darkState.mode === "alert", (bar) =>
              bar.child(
                h_flex()
                  .id("deck-masthead-title")
                  .min_w(0)
                  .px(2)
                  .gap(3)
                  .items_center()
                  .cursor_pointer()
                  .hover((s) => s.bg(MONOLITH_SURFACE.keycapBgHover))
                  .on_mouse_down("left", stop)
                  .on_click(() => this.openTitleModal())
                  .child(
                    div()
                      .size(4)
                      .flex_none()
                      .rounded_full()
                      .bg(t.blocked),
                  )
                  .child(
                    div()
                      .font_family(monoFont())
                      .text_size(7.5)
                      .font_bold()
                      .line_height(1.0)
                      .text_color(t.blocked)
                      .child("ALERT"),
                  ),
              ),
            )
            .child(div().flex_1())
            .child(
              makeUtilKey({
                id: "deck-motion-toggle",
                label: motionGlyph,
                active: mp.mode !== "off",
                accentCol:
                  mp.mode === "full"
                    ? t.accent
                    : mp.mode === "subtle"
                      ? pal.cool
                      : t.muted,
                labelLoop: standbyBreathSpec(mp, "motionKey"),
                eyebrow: "PREFS // MOTION",
                title: `Motion: ${mp.mode.toUpperCase()}`,
                badge: "CYCLE",
                body: [
                  div()
                    .font_family(monoFont())
                    .text_size(9)
                    .text_color(t.muted)
                    .child(
                      mp.mode === "full"
                        ? "FULL · All cockpit breathing, gyro patrol & optical ruler"
                        : mp.mode === "subtle"
                          ? "SUBTLE · Slow core anchors only (quiet focus)"
                          : "OFF · Zero animations (completely static)",
                    ),
                ],
                onClick: (_e, cx) => this.cycleMotionMode(cx),
              }),
            )
            .child(
              makeUtilKey({
                id: "deck-sound-toggle",
                label: soundGlyph,
                active: soundMode === "subtle",
                eyebrow: "PREFS // AUDIO",
                title: `Sound: ${soundMode.toUpperCase()}`,
                badge: "TOGGLE",
                onClick: (_e, cx) => this.cycleSoundMode(cx),
              }),
            )
            .child(
              makeUtilKey({
                id: "deck-ledger-shortcut",
                label: "$",
                eyebrow: "TELEMETRY // LEDGER",
                title: "Open Cost Ledger",
                badge: "L",
                onClick: () => this.openLedgerModal(),
              }),
            )
            .child(
              makeUtilKey({
                id: "deck-refresh",
                eyebrow: "SYNC // REFRESH",
                title: "Refresh telemetry",
                badge: "R",
                onClick: (_e, cx) => this.refreshAll(cx, true),
                icon: this.loading
                  ? svg("mods/pi-deck/icons/spinner.svg")
                      .size(9.5)
                      .text_color(t.accent)
                      .when(mp.spin, (s) => s.spin(900))
                  : svg("mods/pi-deck/refresh.svg").size(9.5).text_color(t.muted),
              }),
            )
            .child(
              makeUtilKey({
                id: "deck-settings-shortcut",
                label: "⚙",
                eyebrow: "SYSTEM // PREFS",
                title: "Deck & Herdr settings",
                onClick: () => run("app.settings"),
              }),
            )
            .when(isFloat, (el) =>
              el.child(
                makeUtilKey({
                  id: "deck-float-close",
                  eyebrow: "WINDOW",
                  title: "Close overlay",
                  onClick: () => {
                    const id = props()?.overlay;
                    if (id) closeOverlay(id);
                  },
                  icon: svg("mods/pi-deck/icons/x.svg").size(9.5).text_color(t.muted),
                }),
              ),
            );
        })(),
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
              .p((this.panelWidth ?? 296) < 250 ? 9 : isSidebar ? 12 : 14)
              .gap((this.panelWidth ?? 296) < 250 ? 10 : isSidebar ? 14 : 16)
              // Layer 1A: Monolithic Spaces Switchboard (Focus Capsule + Micro-Pips)
              .when(Boolean(inlineSpaces && this.spacesList), (body) =>
                body.child(
                  this.spacesList.renderSwitchboard(
                    t,
                    ctxData.spaces,
                    Boolean(this.folds.spacesExpanded),
                    (_e, cx) => this.toggleFold("spacesExpanded", cx),
                  ),
                ),
              )
              // Layer 1B: 22px Fused Signal Rail (auto-hides when single focused agent)
              .when(Boolean(agentsEl), (body) => body.child(agentsEl))
              // Layer 2: Unified Mecha Chassis Stack (Bay 01 → Bus → Bay 02 → Bus → Bay 03 → Bus → Bay 04)
              .child(
                (() => {
                  const busBay1Active =
                    darkState.mode === "alert" ||
                    tel?.status === "working" ||
                    Boolean(tel?.cockpit?.activeTool);
                  const busBay1Col =
                    darkState.mode === "alert"
                      ? t.blocked
                      : tel?.status === "working"
                        ? t.working
                        : t.accent;
                  const busBay2Active =
                    resolvedWorkerCounts.blocked > 0 || resolvedWorkerCounts.live > 0;
                  const busBay2Col =
                    resolvedWorkerCounts.blocked > 0
                      ? t.blocked
                      : resolvedWorkerCounts.live > 0
                        ? t.working
                        : t.accent;
                  const busBay3Active =
                    Array.isArray(tel?.skills?.loaded) && tel.skills.loaded.length > 0;
                  const busBay3Col = busBay3Active ? (pal.cool || t.accent) : t.accent;

                  return v_flex()
                    .id("deck-chassis-stack")
                    .w_full()
                    .flex_none()
                    .gap(0)
                    .child(
                      v_flex()
                        .w_full()
                        .flex_none()
                        .gap(0)
                        // Flush compact badge bar ONLY for non-Pi focused targets
                        .when(Boolean(nonPiTarget && headerBadgeAddr), (el) =>
                          el.child(
                            h_flex()
                              .w_full()
                              .h(18)
                              .px(5)
                              .gap(4)
                              .items_center()
                              .bg(MONOLITH_SURFACE.glassBg)
                              .border_t(1)
                              .border_l(1)
                              .border_r(1)
                              .border_color(MONOLITH_SURFACE.glassBorder)
                              .font_family(monoFont())
                              .text_size(8.5)
                              .child(
                                div()
                                  .size(4)
                                  .rounded_full()
                                  .bg(statusBadgeColor(headerBadgeStatus, t)),
                              )
                              .child(div().font_bold().text_color(pal.ink).child(headerBadgeAddr))
                              .child(div().flex_1())
                              .child(
                                div()
                                  .font_bold()
                                  .text_color(headerBadgeStatus === "working" ? t.working : pal.steel)
                                  .child(headerBadgeStatus === "working" ? "WORKING" : "IDLE"),
                              ),
                          ),
                        )
                        // Flush cockpit / focused session card
                        .when(Boolean(nonPiTarget), (el) =>
                          el.child(this.renderNonPiCard(nonPiTarget, t)),
                        )
                        .when(!nonPiTarget && !targetId, (el) => el.child(this.renderEmptyState(t)))
                        .when(!nonPiTarget && Boolean(targetId) && Boolean(tel), (e) =>
                          e.child(this.renderSessionCard(tel, workers, workerCounts, touchedTotals, now, t, tacticalAlert)),
                        )
                        .when(!nonPiTarget && Boolean(targetId) && !tel, (e) =>
                          e.child(
                            div()
                              .p(8)
                              .bg(MONOLITH_SURFACE.glassBg)
                              .border_1()
                              .border_color(MONOLITH_SURFACE.glassBorder)
                              .font_family(monoFont())
                              .text_size(10)
                              .text_color(t.dim)
                              .child(`Waiting for telemetry from ${targetId}…`),
                          ),
                        ),
                    )
                    .when(hasHarnessWing, (el) => {
                      const wingBlocked = resolvedWorkerCounts.blocked > 0;
                      const wingLive = resolvedWorkerCounts.live > 0;
                      const bayAccent = wingBlocked
                        ? t.blocked
                        : wingLive
                          ? t.working
                          : t.accent;
                      return el
                        .child(
                          renderChassisBusConnector({
                            active: busBay1Active || busBay2Active,
                            accentCol: wingBlocked ? t.blocked : wingLive ? t.working : busBay1Col,
                          }),
                        )
                        .child(
                          v_flex()
                            .id("deck-harness-bay-shell")
                            .relative()
                            .w_full()
                            .flex_none()
                            .px(12)
                            .pt(10)
                            .pb(12)
                            .overflow_hidden()
                            .child(
                              renderBayArmorFrame({
                                variant: "harness",
                                fillFrom: "#13151a",
                                fillTo: "#07090e",
                                borderCol: wingBlocked
                                  ? withAlpha(t.blocked, "88")
                                  : wingLive
                                    ? withAlpha(t.working, "70")
                                    : "#ffffff1c",
                                accentCol: bayAccent,
                                leftRailCol:
                                  wingBlocked || wingLive ? bayAccent : withAlpha(bayAccent, "55"),
                                leftRailPulse: (wingBlocked || wingLive) && mp.ambient,
                                active: wingBlocked || wingLive,
                                alertMode: tacticalAlert,
                              }),
                            )
                            // NERV armor-lock hazard chevron strip aligned to right(12)
                            .child(
                              div()
                                .absolute()
                                .top(2.5)
                                .right(12)
                                .child(
                                  renderHazardChevronStrip({
                                    width: 28,
                                    height: 3,
                                    col: withAlpha(bayAccent, "b8"),
                                  }),
                                ),
                            )
                            .child(
                              div()
                                .relative()
                                .w_full()
                                .child(
                                  renderHarnessOpticalBay({
                                    deck: this,
                                    tel,
                                    workers,
                                    liveWorkers,
                                    settledWorkers,
                                    resolvedWorkerCounts,
                                    harnessWingOpen,
                                    harnessAutoActive,
                                    now,
                                    t,
                                  }),
                                ),
                            ),
                        );
                    })
                    .when(Boolean(nonPiTarget && nonPiTarget.children?.length > 0), (el) =>
                      el
                        .child(renderChassisBusConnector({ active: false, accentCol: t.accent }))
                        .child(this.renderNonPiHarness(nonPiTarget.children, t)),
                    )
                    .when(!nonPiTarget && Boolean(targetId), (el) =>
                      el
                        .child(
                          renderChassisBusConnector({
                            active: hasHarnessWing
                              ? busBay2Active || busBay3Active
                              : busBay1Active || busBay3Active,
                            accentCol: hasHarnessWing
                              ? busBay2Active
                                ? busBay2Col
                                : busBay3Col
                              : busBay1Active
                                ? busBay1Col
                                : busBay3Col,
                          }),
                        )
                        // Bay 03: NEURAL SKILLS Cartridge Rack
                        .child(this.renderNeuralSkillsBay(tel, targetId, now, t, tacticalAlert))
                        .child(
                          renderChassisBusConnector({
                            active: busBay3Active || touchedFiles.length > 0,
                            accentCol: busBay3Active ? busBay3Col : t.ansi3 || t.accent,
                          }),
                        )
                        // Bay 04: WORKSPACE (unified clean obsidian bay when empty, armored list + 48px footer when populated)
                        .child(
                    (() => {
                      const touchedAutoActive = touchedFiles.length > 0;
                      const touchedOpen = resolveDrawerOpenState(
                        this.folds.touchedOverride,
                        touchedAutoActive,
                      );
                      if (touchedFiles.length === 0) {
                        return this.renderMechaChassisFooter(targetId, t, 140, {
                          clean: true,
                        });
                      }

                      const wsVmSig = `${targetId ?? ""}|${tel?.touched?.updatedAt ?? ""}|${touchedFiles.length}|${this.touchedActorFilter ?? "all"}|${this.touchedShowAll ? 1 : 0}`;
                      let wsVm;
                      if (this._workspaceVmCache && this._workspaceVmCache.sig === wsVmSig) {
                        wsVm = this._workspaceVmCache.vm;
                      } else {
                        const actors = extractTouchedActors(touchedFiles);
                        const activeActor =
                          actors.some((a) => a.id === this.touchedActorFilter)
                            ? this.touchedActorFilter
                            : "all";
                        const isFiltered = activeActor !== "all";
                        const filteredTouched = filterTouchedFiles(touchedFiles, activeActor);
                        const filteredAdded = filteredTouched.reduce(
                          (sum, f) => sum + Math.max(0, Number(f.added) || 0),
                          0,
                        );
                        const filteredRemoved = filteredTouched.reduce(
                          (sum, f) => sum + Math.max(0, Number(f.removed) || 0),
                          0,
                        );
                        const filteredTotals = {
                          files: filteredTouched.length,
                          added: filteredAdded,
                          removed: filteredRemoved,
                          churn: filteredAdded + filteredRemoved,
                        };
                        const maxChurn = Math.max(
                          1,
                          ...filteredTouched.map((f) => (Number(f.added) || 0) + (Number(f.removed) || 0)),
                        );
                        const hasOverflowFiles = filteredTouched.length > 5;
                        const visibleRows =
                          !this.touchedShowAll && hasOverflowFiles
                            ? filteredTouched.slice(0, 5)
                            : filteredTouched;
                        const overflowFiles =
                          !this.touchedShowAll && hasOverflowFiles
                            ? filteredTouched.slice(5)
                            : [];
                        wsVm = {
                          actors,
                          activeActor,
                          isFiltered,
                          filteredTouched,
                          filteredTotals,
                          maxChurn,
                          hasOverflowFiles,
                          visibleRows,
                          overflowFiles,
                        };
                        this._workspaceVmCache = { sig: wsVmSig, vm: wsVm };
                      }
                      const {
                        actors: touchedActors,
                        activeActor,
                        isFiltered,
                        filteredTouched,
                        filteredTotals,
                        maxChurn,
                        hasOverflowFiles,
                        visibleRows,
                        overflowFiles,
                      } = wsVm;
                      const filteredAdded = filteredTotals.added;
                      const filteredRemoved = filteredTotals.removed;
                      const totalFilteredChurn = filteredTotals.churn;
                      const maxTreemapTiles = 9;
                      const treemapKey = `${maxTreemapTiles}|${filteredTouched.length}|${filteredTouched
                        .map((f) => `${f.key}:${f.added || 0}:${f.removed || 0}:${f.mark || ""}`)
                        .join(",")}`;
                      let treemapRects;
                      if (this._treemapCache && this._treemapCache.key === treemapKey) {
                        treemapRects = this._treemapCache.rects;
                      } else {
                        treemapRects = computeDiffTreemapRects(filteredTouched, {
                          maxTiles: maxTreemapTiles,
                        });
                        this._treemapCache = { key: treemapKey, rects: treemapRects };
                      }

                      const filterTrigger = renderKeycap({
                        id: "deck-touched-filter-keycap",
                        height: 15,
                        px: 5,
                        gap: 3,
                        signifier: "caret",
                        engaged: isFiltered,
                        engagedBg: t.accent,
                        engagedFg: pal.inkOnPlate,
                        signifierCol: isFiltered ? pal.inkOnPlate : "#7a8290",
                        child: div()
                          .font_family(monoFont())
                          .text_size(9)
                          .font_bold()
                          .line_height(1.0)
                          .text_color(isFiltered ? pal.inkOnPlate : pal.ink)
                          .child(String(filteredTouched.length)),
                      });

                      const buildFilterPopover = () =>
                        renderOpticalLensShell({
                        width: 224,
                        accentCol: isFiltered ? t.accent : pal.steel,
                        eyebrow: "TOUCHED // ACTOR FILTER",
                        title: isFiltered
                          ? `Filtered: ${String(activeActor).toUpperCase()}`
                          : `All actors (${touchedTotals.files})`,
                        t,
                        pal,
                        body: [
                          h_flex()
                            .w_full()
                            .flex_wrap()
                            .gap(4)
                            .children(
                              touchedActors.map((actor) => {
                                const on = activeActor === actor.id;
                                return renderKeycap({
                                  id: `deck-touched-actor-${actor.id}`,
                                  height: 20,
                                  px: 6,
                                  gap: 3,
                                  engaged: on,
                                  engagedBg: t.accent,
                                  engagedFg: pal.inkOnPlate,
                                  onMouseDown: stop,
                                  onClick: (_ev, cx) => {
                                    cx?.stop_propagation?.();
                                    this.touchedActorFilter = actor.id;
                                    cx.notify();
                                  },
                                  child: div()
                                    .font_family(monoFont())
                                    .text_size(8.5)
                                    .font_bold()
                                    .text_color(on ? pal.inkOnPlate : pal.ink)
                                    .child(`${actor.label} ${actor.count}`),
                                });
                              }),
                            ),
                        ],
                        footer: [
                          renderLensActionButton({
                            id: "deck-touched-toggle-open",
                            label: touchedOpen ? "HIDE" : "SHOW",
                            onClick: (_ev, cx) =>
                              this.toggleBreathingDrawer("touchedOverride", touchedAutoActive, cx),
                            t,
                            pal,
                          }),
                          renderLensActionButton({
                            id: "deck-touched-all",
                            label: "ALL DIFF ▸",
                            primary: true,
                            onClick: (_ev, cx) => this.selectCombinedDiff(filteredTouched, cx),
                            t,
                            pal,
                          }),
                        ],
                      });

                      const compactWorkspaceHeader = (this.panelWidth ?? 296) < 250;
                      return v_flex()
                        .id("deck-workspace-bay")
                        .relative()
                        .w_full()
                        .flex_none()
                        .px(12)
                        .pt(10)
                        .pb(12)
                        .gap(10)
                        .overflow_hidden()
                        .child(
                          renderBayArmorFrame({
                            variant: "workspace",
                            fillFrom: "#121318",
                            fillTo: "#06070b",
                            borderCol: withAlpha(t.accent, "48"),
                            accentCol: t.accent,
                            leftRailCol: withAlpha(t.accent, "b0"),
                            active: filteredTouched.length > 0,
                            alertMode: tacticalAlert,
                          }),
                        )
                        // Unified 18px Bay 04 Header Bar: `04 // WORKSPACE` · actor filter + `<N> FILES +A -R`
                        .child(
                          renderBayHeader({
                            id: "deck-touched-header",
                            index: "04",
                            label: compactWorkspaceHeader ? "FILES" : "WORKSPACE",
                            active: true,
                            activeCol: t.accent,
                            right: [
                              wrapLazyPopoverLens({
                                owner: this,
                                stateKey: "_activePopoverId",
                                id: "deck-touched-filter-popover",
                                anchor: "bottom_right",
                                trigger: filterTrigger,
                                buildContent: buildFilterPopover,
                              }),
                              renderBayStatusPill({
                                showDot: false,
                                borderColor: "#ffffff12",
                                children: [
                                  div()
                                    .flex_none()
                                    .font_family(monoFont())
                                    .text_size(7)
                                    .font_bold()
                                    .line_height(1)
                                    .text_color("#9ea4b0")
                                    .child(
                                      compactWorkspaceHeader
                                        ? `${filteredTouched.length}`
                                        : `${filteredTouched.length} ${
                                            filteredTouched.length === 1 ? "FILE" : "FILES"
                                          }`,
                                    ),
                                  ...(filteredAdded > 0
                                    ? [
                                        div()
                                          .flex_none()
                                          .font_family(monoFont())
                                          .text_size(7)
                                          .font_bold()
                                          .line_height(1)
                                          .text_color(t.ansi2)
                                          .child(`+${formatCompactNum(filteredAdded)}`),
                                      ]
                                    : []),
                                  ...(filteredRemoved > 0
                                    ? [
                                        div()
                                          .flex_none()
                                          .font_family(monoFont())
                                          .text_size(7)
                                          .font_bold()
                                          .line_height(1)
                                          .text_color(t.ansi1)
                                          .child(`-${formatCompactNum(filteredRemoved)}`),
                                      ]
                                    : []),
                                ],
                              })
                                .cursor_pointer()
                                .hover((s) => s.border_color("#ffffff2c"))
                                .on_mouse_down("left", stop)
                                .on_click((_e, cx) =>
                                  this.toggleBreathingDrawer("touchedOverride", touchedAutoActive, cx),
                                ),
                            ],
                          }),
                        )
                        // Overview diff churn bar row aligned flush to Bay 04 12px inner edges
                        .child(
                          h_flex()
                            .id("deck-touched-overview-bar")
                            .w_full()
                            .h(18)
                            .px(8)
                            .items_center()
                            .justify_center()
                            .bg("#05070b")
                            .border_1()
                            .border_color("#ffffff10")
                            .cursor_pointer()
                            .hover((s) => s.bg("#0a0e16"))
                            .on_mouse_down("left", stop)
                            .on_click((_e, cx) => {
                              cx.stop_propagation();
                              this.selectCombinedDiff(filteredTouched, cx);
                            })
                            .child(
                              renderDiffBarcode({
                                added: filteredAdded,
                                removed: filteredRemoved,
                                maxChurn: totalFilteredChurn,
                                width: Math.max(80, Math.min(320, Math.round((this.panelWidth ?? 296) - 66))),
                                height: 5,
                                t,
                              }),
                            ),
                        )
                        .when(touchedOpen, (e) => {
                          const treemapH = 78;
                          const treemapInnerH = treemapH - 2;
                          return e.child(
                            v_flex()
                              .id("deck-workspace-interactive-zone")
                              .w_full()
                              .gap(8)
                              .on_hover((over, cx) => {
                                if (!this.closed && !over && this._workspaceReticleKey !== null) {
                                  this._workspaceReticleKey = null;
                                  cx.notify();
                                }
                              })
                              .child(
                                div()
                                  .id("deck-touched-treemap")
                                .relative()
                                .w_full()
                                .h(treemapH)
                                .bg("#040507")
                                .border_1()
                                .border_color("#ffffff12")
                                .overflow_hidden()
                                .children(
                                  treemapRects.map((r, rIdx) => {
                                    const y0 = Math.round((r.yPct / 100) * treemapInnerH);
                                    const y1 = Math.round(((r.yPct + r.hPct) / 100) * treemapInnerH);
                                    const tileH = Math.max(8, y1 - y0 - 2);
                                    const posWrap = div()
                                      .absolute()
                                      .left(`${r.xPct.toFixed(2)}%`)
                                      .top(y0 + 1)
                                      .w(`${r.wPct.toFixed(2)}%`)
                                      .h(tileH)
                                      .px(1)
                                      .overflow_hidden();

                                    if (r.isOverflow) {
                                      const ovFiles = Array.isArray(r.item.files) ? r.item.files : [];
                                      const ovMax = Math.max(
                                        1,
                                        ...ovFiles.map(
                                          (ov) =>
                                            Math.max(0, Number(ov?.added) || 0) +
                                            Math.max(0, Number(ov?.removed) || 0),
                                        ),
                                      );
                                      const ovCells = ovFiles.slice(0, 16);
                                      const ovTrigger = div()
                                        .id(`deck-treemap-overflow-${rIdx}`)
                                        .relative()
                                        .w_full()
                                        .h(tileH)
                                        .bg("#080a0f")
                                        .border_1()
                                        .border_color("#ffffff22")
                                        .overflow_hidden()
                                        .cursor_pointer()
                                        .hover((s) => s.bg("#121620").border_color("#ffffff55"))
                                        .on_mouse_down("left", stop)
                                        .on_click((_ev, cx) => {
                                          cx?.stop_propagation?.();
                                          this.touchedShowAll = true;
                                          cx.notify();
                                        })
                                        // Subtle hatched cargo bay backing
                                        .child(renderSlashOverlay("#ffffff0c", 1.0, 5))
                                        // Real-data colored sub-mosaic of hidden files
                                        .child(
                                          h_flex()
                                            .absolute()
                                            .inset(2)
                                            .flex_wrap()
                                            .gap(1.5)
                                            .content_start()
                                            .overflow_hidden()
                                            .children(
                                              ovCells.map((ov) => {
                                                const ovMarkCol =
                                                  ov.mark === "N"
                                                    ? t.ansi2
                                                    : ov.mark === "D"
                                                      ? t.ansi1
                                                      : t.ansi3;
                                                const ovChurn =
                                                  Math.max(0, Number(ov?.added) || 0) +
                                                  Math.max(0, Number(ov?.removed) || 0);
                                                const alpha =
                                                  ovChurn >= ovMax * 0.7
                                                    ? "bb"
                                                    : ovChurn >= ovMax * 0.35
                                                      ? "80"
                                                      : "52";
                                                return div()
                                                  .w(5)
                                                  .h(5)
                                                  .flex_none()
                                                  .bg(withAlpha(ovMarkCol, alpha));
                                              }),
                                            ),
                                        )
                                        // Crisp corner-anchored overflow badge + chamfer cue
                                        .child(
                                          h_flex()
                                            .absolute()
                                            .right(1)
                                            .top("50%")
                                            .mt(-6)
                                            .px(3)
                                            .h(12)
                                            .gap(2)
                                            .items_center()
                                            .bg("#040507e0")
                                            .border_t(1)
                                            .border_l(1)
                                            .border_color("#ffffff2c")
                                            .child(
                                              div()
                                                .font_family(monoFont())
                                                .text_size(7.5)
                                                .font_bold()
                                                .line_height(1.1)
                                                .text_color("#eceae4")
                                                .child(`+${r.item.count}`),
                                            )
                                            .child(
                                              div()
                                                .font_family(monoFont())
                                                .text_size(6)
                                                .line_height(1.0)
                                                .text_color(t.ansi3)
                                                .child("◢"),
                                            ),
                                        );

                                      return posWrap.child(ovTrigger);
                                    }

                                    const f = r.item;
                                    const markColor =
                                      f.mark === "N"
                                        ? t.ansi2
                                        : f.mark === "D"
                                          ? t.ansi1
                                          : t.ansi3;
                                    const isHot = currentTurn > 0 && f.lastTurn >= currentTurn;
                                    const isSelected = this.selectedDiffKey === f.key;
                                    const isReticleLocked = this._workspaceReticleKey === f.key;
                                    const totalChurn = Math.max(1, (f.added || 0) + (f.removed || 0));
                                    const addPct = Math.round(((f.added || 0) / totalChurn) * 100);
                                    const remPct = 100 - addPct;
                                    const workerCol = f.workerRole
                                      ? (t[roleVisual(f.workerRole).colorKey] ?? t.accent)
                                      : t.accent;
                                    const { name } = splitRelPath(
                                      f.displayLabel || f.relPath || f.basename,
                                    );
                                    const isShortTile = r.hPct < 24;
                                    const showName = r.wPct >= 20 && tileH >= 14;
                                    const showPct = r.wPct >= 26 && tileH >= 28;
                                    const showDiffStats =
                                      r.wPct >= 36 &&
                                      r.hPct >= 40 &&
                                      (f.added > 0 || f.removed > 0);

                                    const tileEl = v_flex()
                                      .id(`deck-treemap-${f.key}`)
                                      .relative()
                                      .w_full()
                                      .h(tileH)
                                      .px(3.5)
                                      .when(isShortTile, (el) => el.pt(1.5).pb(3))
                                      .when(!isShortTile, (el) => el.py(2))
                                      .justify_between()
                                      .overflow_hidden()
                                      .cursor_pointer()
                                      .bg(withAlpha(markColor, isSelected ? "3c" : isHot ? "28" : "18"))
                                      .border_1()
                                      .border_color(
                                        isSelected
                                          ? "#eceae4aa"
                                          : isReticleLocked
                                            ? (markColor || "#f4f2ecaa")
                                            : isHot
                                              ? withAlpha(markColor, "cc")
                                              : withAlpha(markColor, "52"),
                                      )
                                      .hover((s) =>
                                        s
                                          .bg(withAlpha(markColor, "38"))
                                          .border_color(withAlpha(markColor, "ee")),
                                      )
                                      .on_mouse_down("left", stop)
                                      .on_click((_ev, cx) => this.selectFileDiff(f, cx))
                                      .when(isReticleLocked, (el) =>
                                        el
                                          .child(
                                            div()
                                              .absolute()
                                              .inset_0()
                                              .bg("#ffffff10"),
                                          )
                                          .child(
                                            div()
                                              .absolute()
                                              .top(0)
                                              .left(0)
                                              .right(0)
                                              .h(1.5)
                                              .bg(markColor || "#f4f2ec"),
                                          ),
                                      )
                                      .when(!isReticleLocked && isHot && mp.ambient, (el) =>
                                        el.child(
                                          div()
                                            .absolute()
                                            .top(0)
                                            .left(0)
                                            .right(0)
                                            .h(1.5)
                                            .bg(markColor)
                                            .loop("opacity", {
                                              from: 0.35,
                                              to: 1.0,
                                              period: 900,
                                              easing: "ease-in-out",
                                            }),
                                        ),
                                      )
                                      .child(
                                        h_flex()
                                          .absolute()
                                          .bottom(0)
                                          .left(0)
                                          .right(0)
                                          .h(isShortTile ? 1.5 : 2)
                                          .child(
                                            div()
                                              .w(`${addPct}%`)
                                              .h_full()
                                              .bg(t.ansi2 || "#7fa882"),
                                          )
                                          .child(
                                            div()
                                              .w(`${remPct}%`)
                                              .h_full()
                                              .bg(t.ansi1 || "#d65d5a"),
                                          ),
                                      )
                                      .when(Boolean(f.byWorker), (el) =>
                                        el.child(
                                          div()
                                            .absolute()
                                            .top(0)
                                            .left(0)
                                            .size(3.5)
                                            .bg(workerCol),
                                        ),
                                      )
                                      .when(showName, (el) =>
                                        el.child(
                                          div()
                                            .relative()
                                            .w_full()
                                            .truncate()
                                            .font_family(monoFont())
                                            .text_size(8)
                                            .font_bold()
                                            .line_height(1.2)
                                            .text_color("#eceae4")
                                            .child(name),
                                        ),
                                      )
                                      .when(showPct, (el) =>
                                        el.child(
                                          div()
                                            .relative()
                                            .font_family(monoFont())
                                            .text_size(7.5)
                                            .font_bold()
                                            .line_height(1.1)
                                            .text_color(withAlpha(markColor, "ee"))
                                            .child(`${Math.round(r.sharePct)}%`),
                                        ),
                                      )
                                      .when(showDiffStats, (el) =>
                                        el.child(
                                          h_flex()
                                            .absolute()
                                            .bottom(4)
                                            .right(5)
                                            .gap(3)
                                            .items_center()
                                            .when(f.added > 0, (row) =>
                                              row.child(
                                                div()
                                                  .font_family(monoFont())
                                                  .text_size(7.5)
                                                  .font_semibold()
                                                  .line_height(1)
                                                  .text_color(withAlpha(t.ansi2 || "#7fa882", "b8"))
                                                  .child(`+${f.added}`),
                                              ),
                                            )
                                            .when(f.removed > 0, (row) =>
                                              row.child(
                                                div()
                                                  .font_family(monoFont())
                                                  .text_size(7.5)
                                                  .font_semibold()
                                                  .line_height(1)
                                                  .text_color(withAlpha(t.ansi1 || "#d65d5a", "b8"))
                                                  .child(`-${f.removed}`),
                                              ),
                                            ),
                                        ),
                                      );

                                    return posWrap.child(
                                      tileEl.on_hover((over, cx) => {
                                        if (this.closed || !over) return;
                                        if (this._workspaceReticleKey !== f.key) {
                                          this._workspaceReticleKey = f.key;
                                          cx.notify();
                                        }
                                      }),
                                    );
                                  }),
                                ),
                            )
                            .child(
                              (() => {
                                const rf = this._workspaceReticleKey
                                  ? filteredTouched.find((f) => f.key === this._workspaceReticleKey) || null
                                  : null;
                                const rfMark = rf ? rf.mark || "M" : null;
                                const rfColor = rf
                                  ? rfMark === "N"
                                    ? t.ansi2
                                    : rfMark === "D"
                                      ? t.ansi1
                                      : t.ansi3
                                  : "#ffffff22";
                                const rfPath = rf
                                  ? rf.relPath || rf.displayLabel || rf.basename || ""
                                  : "";
                                const rfAdded = rf ? Math.max(0, Number(rf.added) || 0) : 0;
                                const rfRemoved = rf ? Math.max(0, Number(rf.removed) || 0) : 0;

                                return h_flex()
                                  .id("deck-workspace-reticle-bar")
                                  .w_full()
                                  .h(20)
                                  .pr(6)
                                  .gap(5)
                                  .items_center()
                                  .bg(rf ? withAlpha(rfColor, "10") : "#07090d")
                                  .border_1()
                                  .border_color(rf ? withAlpha(rfColor, "44") : "#ffffff12")
                                  .overflow_hidden()
                                  .child(
                                    div()
                                      .w(2)
                                      .h_full()
                                      .flex_none()
                                      .bg(rf ? rfColor : "#ffffff22"),
                                  )
                                  .when(Boolean(rf), (bar) =>
                                    bar
                                      .cursor_pointer()
                                      .hover((s) => s.bg("#0c1018"))
                                      .on_mouse_down("left", stop)
                                      .on_click((_ev, cx) => this.selectFileDiff(rf, cx))
                                      .child(
                                        (() => {
                                          const dot = div()
                                            .size(3.5)
                                            .rounded_full()
                                            .flex_none()
                                            .bg(rfColor);
                                          return mp.ambient
                                            ? dot.loop("opacity", {
                                                from: 0.3,
                                                to: 1.0,
                                                period: 900,
                                                easing: "ease-in-out",
                                              })
                                            : dot;
                                        })(),
                                      )
                                      .child(
                                        div()
                                          .flex_none()
                                          .font_family(monoFont())
                                          .text_size(8)
                                          .font_bold()
                                          .text_color(rfColor)
                                          .child(`⊹ [${rfMark}]`),
                                      )
                                      .child(
                                        div()
                                          .flex_1()
                                          .min_w(0)
                                          .truncate()
                                          .font_family(monoFont())
                                          .text_size(8)
                                          .text_color("#eceae4")
                                          .child(rfPath),
                                      )
                                      .child(
                                        div()
                                          .flex_none()
                                          .font_family(monoFont())
                                          .text_size(8)
                                          .font_bold()
                                          .text_color(t.ansi2)
                                          .child(`+${rfAdded}`),
                                      )
                                      .child(
                                        div()
                                          .flex_none()
                                          .font_family(monoFont())
                                          .text_size(8)
                                          .font_bold()
                                          .text_color(t.ansi1)
                                          .child(`-${rfRemoved}`),
                                      )
                                      .child(
                                        div()
                                          .flex_none()
                                          .font_family(monoFont())
                                          .text_size(7.5)
                                          .font_bold()
                                          .text_color(t.accent)
                                          .child("[DIFF]"),
                                      ),
                                  )
                                  .when(!rf, (bar) =>
                                    bar.child(
                                      div()
                                        .w_full()
                                        .truncate()
                                        .font_family(monoFont())
                                        .text_size(8)
                                        .text_color("#6c7484")
                                        .child(
                                          `⊹ RETICLE READY // ${filteredTouched.length} FILES · CLICK FOR DIFF`,
                                        ),
                                    ),
                                  );
                              })(),
                            )
                            .child(
                              v_flex()
                                .relative()
                                .w_full()
                                .gap(4)
                                .children(
                                  visibleRows.map((f) =>
                                    this.renderTouchedFileRow(f, currentTurn, t, maxChurn),
                                  ),
                                )
                              .when(overflowFiles.length > 0, (list) =>
                                list.child(
                                  h_flex()
                                    .id("deck-touched-fingerprint-strip")
                                    .w_full()
                                    .h(22)
                                    .px(6)
                                    .gap(4)
                                    .items_center()
                                    .justify_between()
                                    .bg("#05070b")
                                    .border_1()
                                    .border_color("#ffffff0e")
                                    .child(
                                      h_flex()
                                        .flex_1()
                                        .min_w(0)
                                        .gap(2)
                                        .items_center()
                                        .overflow_hidden()
                                        .children(
                                          overflowFiles.slice(0, 14).map((f) => {
                                            const markColor =
                                              f.mark === "N"
                                                ? t.ansi2
                                                : f.mark === "D"
                                                  ? t.ansi1
                                                  : t.ansi3;
                                            const workerCol = f.workerRole
                                              ? (t[roleVisual(f.workerRole).colorKey] ?? t.accent)
                                              : t.accent;
                                            const barEl = (
                                              f.byWorker
                                                ? v_flex()
                                                    .id(`deck-touched-fp-${f.key}`)
                                                    .w(8)
                                                    .h(10)
                                                    .flex_none()
                                                    .overflow_hidden()
                                                    .cursor_pointer()
                                                    .child(div().w_full().flex_1().bg(markColor))
                                                    .child(div().w_full().h(3).bg(workerCol))
                                                : div()
                                                    .id(`deck-touched-fp-${f.key}`)
                                                    .w(8)
                                                    .h(10)
                                                    .flex_none()
                                                    .bg(markColor)
                                                    .cursor_pointer()
                                            )
                                              .hover((s) => s.opacity(0.85))
                                              .on_mouse_down("left", stop)
                                              .on_hover((over, cx) => {
                                                if (this.closed || !over) return;
                                                if (this._workspaceReticleKey !== f.key) {
                                                  this._workspaceReticleKey = f.key;
                                                  cx.notify();
                                                }
                                              })
                                              .on_click((_ev, cx) => this.selectFileDiff(f, cx));

                                            return barEl;
                                          }),
                                        ),
                                    )
                                    .child(
                                      renderKeycap({
                                        id: "deck-touched-show-all",
                                        height: 15,
                                        px: 5,
                                        onMouseDown: stop,
                                        onClick: (_ev, cx) => {
                                          cx?.stop_propagation?.();
                                          this.touchedShowAll = true;
                                          cx.notify();
                                        },
                                        child: div()
                                          .font_family(monoFont())
                                          .text_size(8)
                                          .font_bold()
                                          .text_color(pal.ink)
                                          .child(`+${overflowFiles.length}`),
                                      }),
                                    ),
                                ),
                              )
                              .when(this.touchedShowAll && hasOverflowFiles, (list) =>
                                list.child(
                                  h_flex()
                                    .w_full()
                                    .h(20)
                                    .px(4)
                                    .items_center()
                                    .justify_end()
                                    .bg(MONOLITH_SURFACE.baseBg)
                                    .border_t(1)
                                    .border_color("#ffffff0a")
                                    .child(
                                      renderKeycap({
                                        id: "deck-touched-show-top8",
                                        height: 15,
                                        px: 5,
                                        onMouseDown: stop,
                                        onClick: (_ev, cx) => {
                                          cx?.stop_propagation?.();
                                          this.touchedShowAll = false;
                                          cx.notify();
                                        },
                                        child: div()
                                          .font_family(monoFont())
                                          .text_size(8)
                                          .font_bold()
                                          .text_color(t.muted)
                                          .child("▴ TOP 5"),
                                      }),
                                    ),
                                ),
                              ),
                            ),
                          );
                        });
                    })(),
                  )
                  // Sleek compact 48px Mecha Chassis Footer when Workspace Bay is populated
                  .when(touchedFiles.length > 0, (el) =>
                    el.child(
                      this.renderMechaChassisFooter(targetId, t, 48, {
                        compact: true,
                      }),
                    ),
                  ),
                  );
                })(),
              ),
          )
          .child(Scrollbar.vertical("deck-main-scroll").absolute().inset_0()),
      )
      // Inline virtual-list diff view (floating window / non-sidebar mode)
      .when(!isSidebar && Boolean(this.selectedDiffKey && targetId && !nonPiTarget), (el) => el.child(this.renderInlineDiff(t)));
  }
}
