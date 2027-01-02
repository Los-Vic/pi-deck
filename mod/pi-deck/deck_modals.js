import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list, TextView, Input } from "gpui-base";
import {
  closeOverlay,
  exec,
  notify,
  props,
  run,
  settings,
  shared,
  window,
} from "herdr";
import {
  withAlpha,
  monoFont,
  renderGradientOverlay,
} from "./chrome_primitives.js";
import {
  isInprocWorker,
  parseUnifiedDiff,
  formatCompactNum,
  formatCompactTokens,
  formatDuration,
  formatCost,
  roleVisual,
  computeTelemetryFreshness,
  formatClockTime,
  formatTokPerSec,
  cockpitPhaseMeta,
  DEFAULT_DECK_TITLE,
  summarizeCostLedger,
  motionPolicy,
  resolveFireControlState,
} from "./deck_model.js";
import {
  statusBadgeColor,
  contextBarColor,
  renderContextRing,
  renderDiffStatBar,
  renderTurnPips,
} from "./avionics_viz.js";

const rowHeight = (size) => Math.ceil(size * 1.8);
const charWidth = (size) => size * 0.64;

export function splitRelPath(relPath) {
  const s = String(relPath ?? "").replace(/\\/g, "/");
  const idx = s.lastIndexOf("/");
  if (idx < 0) return { dir: "", name: s };
  return { dir: s.slice(0, idx + 1), name: s.slice(idx + 1) };
}

function externalOpenSpec(absPath) {
  const plat = window()?.platform;
  if (plat === "windows") {
    return { cmd: "rundll32.exe", args: ["url.dll,FileProtocolHandler", absPath] };
  }
  if (plat === "macos") return { cmd: "open", args: [absPath] };
  return { cmd: "xdg-open", args: [absPath] };
}

export async function openFileExternal(absPath) {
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

function renderChamferActionBtn({ id, label, primary = false, accentCol, t, onClick }) {
  return div()
    .id(id)
    .relative()
    .h(26)
    .px(11)
    .font_family(monoFont())
    .text_size(9.5)
    .font_bold()
    .text_color(primary ? t.foreground : t.muted)
    .bg("#08080a")
    .border_1()
    .border_color(primary ? withAlpha(accentCol, "88") : "#1f2129")
    .rounded(3)
    .overflow_hidden()
    .flex()
    .items_center()
    .cursor_pointer()
    .hover((s) =>
      s
        .bg("#101116")
        .border_color(primary ? accentCol : "#cbd5e1b0")
        .text_color(t.foreground),
    )
    .when(primary, (el) =>
      el.child(
        div()
          .absolute()
          .bottom(0)
          .left(0)
          .right(0)
          .h(1.5)
          .bg(accentCol),
      ),
    )
    .on_click(onClick)
    .child(div().relative().child(label));
}

function resolveMotion(deck) {
  return deck?._mp ?? motionPolicy(shared("pi-deck.motion"));
}

function renderFireControlBadge(fireState, t, mp) {
  if (!fireState || fireState.state === "idle") return null;
  const col =
    fireState.state === "engaged"
      ? t.ansi2
      : fireState.state === "rejected"
        ? t.ansi1
        : t.working;
  const label =
    fireState.state === "engaged"
      ? "ENGAGED"
      : fireState.state === "rejected"
        ? "REJECTED"
        : "ARMED";
  return div()
    .flex_none()
    .h(20)
    .px(6)
    .border_1()
    .border_color(withAlpha(col, "aa"))
    .bg(withAlpha(col, "22"))
    .font_family(monoFont())
    .text_size(9)
    .font_bold()
    .text_color(col)
    .flex()
    .items_center()
    .when(Boolean(fireState.message), (el) => el.tooltip(fireState.message))
    .when(fireState.state === "armed" && mp.ambient, (el) =>
      el.loop("opacity", { from: 0.45, to: 1.0, period: 650, easing: "ease-in-out" }),
    )
    .child(label);
}

function hasSelectedContextFile(selected, relPath) {
  if (!selected || !relPath) return false;
  if (selected instanceof Set) return selected.has(relPath);
  if (Array.isArray(selected)) return selected.includes(relPath);
  return false;
}

function resolveWorkerModalTopColor(status, t) {
  const s = String(status ?? "").toLowerCase();
  if (s === "blocked") return t.working || "#d99b52";
  if (s === "error" || s === "failed" || s === "timeout") return t.ansi1 || "#e05252";
  if (s === "done" || s === "completed") return "#84aca0";
  if (s === "working" || s === "running") return t.ansi6 || t.accent || "#e35d3c";
  return t.accent || "#e35d3c";
}

function modalTopRailNodes(accentCol) {
  return [
    div()
      .absolute()
      .top(0)
      .left(0)
      .right(0)
      .h(1.5)
      .bg(withAlpha(accentCol, "88")),
    div()
      .absolute()
      .top(0)
      .left("28%")
      .right("28%")
      .h(1.5)
      .bg(accentCol),
    div()
      .absolute()
      .top(8)
      .left(0)
      .w(2)
      .h(12)
      .bg(accentCol),
  ];
}

function renderSplitDollar(text, size, color) {
  const raw = String(text ?? "");
  const m = raw.match(/^(\$?\d+)(\.\d+)$/);
  if (!m) {
    return div()
      .font_family(monoFont())
      .text_size(size)
      .font_bold()
      .text_color(color)
      .truncate()
      .child(raw);
  }
  return h_flex()
    .items_baseline()
    .gap(0.5)
    .font_family(monoFont())
    .child(
      div()
        .text_size(size)
        .font_bold()
        .text_color(color)
        .child(m[1]),
    )
    .child(
      div()
        .text_size(Math.max(8, size - 2))
        .font_bold()
        .text_color(withAlpha(color, "88"))
        .child(m[2]),
    );
}

export function renderWorkerModalView(deck, t) {
  const w = deck.worker ?? {};
  const rv = roleVisual(w.role);
  const roleCol = t[rv.colorKey] ?? t.accent;
  const mp = resolveMotion(deck);
  const close = () => closeOverlay(props().overlay);
  const now = Date.now();
  const isQueuedStatus = w.dagState === "queued";
  const isLiveStatus = (w.status === "working" && !isQueuedStatus) || w.status === "blocked";
  const elapsedMs =
    typeof w.durationMs === "number"
      ? w.durationMs
      : isLiveStatus && typeof w.startedAt === "number"
        ? Math.max(0, now - w.startedAt)
        : typeof w.startedAt === "number" && typeof w.finishedAt === "number"
          ? Math.max(0, w.finishedAt - w.startedAt)
          : null;
  const statusCol = isQueuedStatus ? t.muted : statusBadgeColor(w.status, t);
  const size = settings().font_size ?? 13;
  const filesData = deck.workerFilesData ?? { files: [], totals: { files: 0, added: 0, removed: 0 } };
  const selectedFile = deck.modalSelectedFileKey
    ? filesData.files.find((f) => f.key === deck.modalSelectedFileKey) ?? null
    : null;
  const modalParsed = deck.modalFileDiffParsed ?? { rows: [], longest: 0, gutterChars: 4 };
  const modalGutterW = Math.ceil(modalParsed.gutterChars * charWidth(size)) + 2;

  const modalWorkers = Array.isArray(deck.modalWorkers) ? deck.modalWorkers : [];
  const currentIdx = modalWorkers.findIndex((mw) =>
    w.id ? mw.id === w.id : Boolean(w.address && mw.address === w.address),
  );
  const goPrev = (cx) => {
    if (modalWorkers.length <= 1) return;
    const idx = currentIdx >= 0 ? (currentIdx - 1 + modalWorkers.length) % modalWorkers.length : 0;
    deck.switchModalWorker(modalWorkers[idx], cx);
  };
  const goNext = (cx) => {
    if (modalWorkers.length <= 1) return;
    const idx = currentIdx >= 0 ? (currentIdx + 1) % modalWorkers.length : 0;
    deck.switchModalWorker(modalWorkers[idx], cx);
  };

  const cockpit = w.cockpit && typeof w.cockpit === "object" ? w.cockpit : null;
  const pendingAsk = cockpit?.pendingAsk && typeof cockpit.pendingAsk === "object"
    ? cockpit.pendingAsk
    : null;
  const activeToolsList = (() => {
    if (Array.isArray(cockpit?.activeTools) && cockpit.activeTools.length > 0) {
      return cockpit.activeTools.filter(Boolean);
    }
    if (cockpit?.activeTool && typeof cockpit.activeTool === "object") {
      return [cockpit.activeTool];
    }
    return [];
  })();
  const phaseMeta = cockpit ? cockpitPhaseMeta(cockpit, isLiveStatus) : null;
  const phaseCol = phaseMeta ? t[phaseMeta.colorKey] ?? t.accent : t.dim;
  const cockpitCachePct =
    typeof cockpit?.sessionCacheHitPct === "number" && Number.isFinite(cockpit.sessionCacheHitPct)
      ? Math.round(cockpit.sessionCacheHitPct)
      : typeof cockpit?.cacheHitPct === "number" && Number.isFinite(cockpit.cacheHitPct)
        ? Math.round(cockpit.cacheHitPct)
        : null;
  const fireTargetId = w.terminalId ?? w.address ?? null;
  const pendingCmd = fireTargetId ? deck.getPendingCmdFor?.(fireTargetId) ?? null : null;
  const fireState = resolveFireControlState(w.lastCmdAck ?? null, pendingCmd, now);
  const isInproc = isInprocWorker(w);
  const canSoftControl = Boolean(w.address && w.isLive && isLiveStatus && !isInproc);
  const steerExpanded = Boolean(deck.workerSteerOpen && canSoftControl);

  const actionBtn = (id, label, danger, onClick, opts = {}) => {
    const toneCol = danger ? t.ansi1 : opts.accent ? opts.accent : t.border;
    const textCol = danger ? t.ansi1 : opts.accent ? opts.accent : t.muted;
    const bgCol = danger
      ? withAlpha(t.ansi1, "24")
      : opts.accent
        ? withAlpha(opts.accent, "1f")
        : t.raised;
    return div()
      .id(id)
      .h(24)
      .px(8)
      .border_1()
      .border_color(toneCol)
      .bg(bgCol)
      .text_size(10.5)
      .when(Boolean(opts.mono), (el) => el.font_family(monoFont()))
      .font_medium()
      .text_color(textCol)
      .flex()
      .items_center()
      .flex_none()
      .cursor_pointer()
      .hover((s) =>
        s
          .bg(danger ? withAlpha(t.ansi1, "36") : opts.accent ? withAlpha(opts.accent, "32") : t.hover)
          .text_color(danger ? t.ansi1 : t.foreground),
      )
      .when(Boolean(opts.tooltip), (el) => el.tooltip(opts.tooltip))
      .on_click(onClick)
      .child(label);
  };

  const modeBtn = (id, label) => {
    const on = deck.modalFileDiffMode === id;
    return div()
      .id(`dw-diff-mode-${id}`)
      .h(22)
      .px(8)
      .border_1()
      .border_color(on ? t.accent : t.border)
      .bg(on ? withAlpha(t.accent, "22") : t.raised)
      .text_size(10.5)
      .text_color(on ? t.accent : t.muted)
      .flex()
      .items_center()
      .cursor_pointer()
      .on_click((_e, cx) => {
        deck.modalFileDiffMode = id;
        deck.syncModalSelectedFile();
        cx.notify();
      })
      .child(label);
  };

  const tabBtn = (id, label, icon, extra = null) => {
    const active = deck.workerTab === id;
    return h_flex()
      .id(`deck-modal-tab-${id}`)
      .h(26)
      .px(10)
      .gap(5)
      .text_size(12)
      .font_medium()
      .items_center()
      .cursor_pointer()
      .when(active, (e) =>
        e.bg(t.selected).border_1().border_color(t.border).text_color(t.foreground),
      )
      .when(!active, (e) => e.text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => {
        deck.workerTab = id;
        if (id === "files") deck.syncModalSelectedFile();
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
  const clockRange = isQueuedStatus
    ? "queued"
    : startClock
      ? `${startClock} → ${endClock || (isLiveStatus ? "live" : "—")}`
      : "—";

  const tile = (eyebrow, rightNode, bodyNode) =>
    v_flex()
      .relative()
      .flex_1()
      .min_w(0)
      .px(10)
      .py(7)
      .gap(4)
      .bg("#07080b")
      .border_1()
      .border_color("#1b1d24")
      .rounded(3)
      .overflow_hidden()
      .child(
        div()
          .absolute()
          .top(0)
          .left(0)
          .right(0)
          .h(1.5)
          .bg(withAlpha(roleCol, "55")),
      )
      .child(
        h_flex()
          .relative()
          .w_full()
          .gap(5)
          .items_center()
          .child(div().text_size(9).font_semibold().text_color(t.dim).child(eyebrow))
          .child(div().flex_1())
          .when(Boolean(rightNode), (e) => e.child(rightNode)),
      )
      .child(div().relative().child(bodyNode));

  const taskMd = w.taskFullResolved || w.taskFull || w.taskPreview || "";
  const taskFileBase = w.taskFile ? splitRelPath(w.taskFile).name : "";

  return v_flex()
    .id("deck-worker-modal")
    .track_focus(deck.modalFocus)
    .relative()
    .size_full()
    .min_h(0)
    .bg("#040406")
    .border_1()
    .border_color("#1d1d20")
    .text_color(t.foreground)
    .overflow_hidden()
    .child(div().absolute().top(0).left(0).right(0).h(2).bg(roleCol))
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        if (deck.workerSteerOpen) {
          if (typeof deck.toggleWorkerSteer === "function") {
            deck.toggleWorkerSteer(w, cx);
          } else {
            deck.workerSteerOpen = false;
            cx.notify();
          }
          return;
        }
        close();
        return;
      }
      if (deck.workerSteerFocused) {
        return;
      }
      if (e.modifiers?.control || e.modifiers?.platform || e.modifiers?.alt) {
        return;
      }
      if (e.key === "1") {
        cx.stop_propagation();
        deck.workerTab = "report";
        cx.notify();
      } else if (e.key === "2") {
        cx.stop_propagation();
        deck.workerTab = "task";
        cx.notify();
      } else if (e.key === "3") {
        cx.stop_propagation();
        deck.workerTab = "files";
        deck.syncModalSelectedFile();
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
        .border_color("#1d1d20")
        .bg("#040406")
        .overflow_hidden()
        .child(renderGradientOverlay(90, withAlpha(roleCol, "16"), withAlpha(t.background, "00")))
        .child(
          h_flex()
            .h(22)
            .px(7)
            .gap(4)
            .flex_none()
            .items_center()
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
            .child(w.title || w.termName || w.role || "Worker"),
        )
        .child(
          h_flex()
            .h(20)
            .px(7)
            .gap(5)
            .flex_none()
            .items_center()
            .border_1()
            .border_color(withAlpha(statusCol, "55"))
            .bg(withAlpha(statusCol, "22"))
            .text_size(10.5)
            .font_medium()
            .text_color(statusCol)
            .child(
              isQueuedStatus
                ? div().size(6).rounded_full().border_1().border_color(statusCol)
                : w.status === "working"
                  ? svg("mods/pi-deck/icons/spinner.svg")
                      .size(10)
                      .text_color(statusCol)
                      .when(mp.spin, (s) => s.spin(900))
                  : div().size(6).rounded_full().bg(statusCol),
            )
            .child(isQueuedStatus ? "queued" : String(w.status || "unknown")),
        )
        .when(Boolean(w.address), (e) =>
          e.child(
            div()
              .flex_none()
              .px(5)
              .py(1)
              .border_1()
              .border_color(withAlpha(t.border, "77"))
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
            .border_1()
            .border_color(w.writable ? withAlpha(t.ansi2, "55") : withAlpha(t.border, "55"))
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
              .border_1()
              .border_color(withAlpha(t.accent, "55"))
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
              .bg(t.surface)
              .border_1()
              .border_color(t.border)
              .child(
                div()
                  .id("dw-prev")
                  .size(20)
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
        .when(isInproc, (e) =>
          e
            .child(
              div()
                .h(24)
                .px(8)
                .border_1()
                .border_color(withAlpha(t.accent, "66"))
                .bg(withAlpha(t.accent, "18"))
                .font_family(monoFont())
                .text_size(9.5)
                .font_bold()
                .text_color(t.accent)
                .flex()
                .items_center()
                .flex_none()
                .child(
                  w.isolation === "overlay"
                    ? "⚡ INPROC · CoW OVERLAY"
                    : "⚡ INPROC SESSION",
                ),
            )
            .when(Boolean(w.changelist), (cl) =>
              cl.child(
                div()
                  .h(24)
                  .px(7)
                  .border_1()
                  .border_color(withAlpha(t.ansi6 || t.accent, "66"))
                  .bg(withAlpha(t.ansi6 || t.accent, "18"))
                  .font_family(monoFont())
                  .text_size(9.5)
                  .font_bold()
                  .text_color(t.ansi6 || t.accent)
                  .flex()
                  .items_center()
                  .flex_none()
                  .child(`⬡ P4 CL#${w.changelist}`),
              ),
            )
            .when(isLiveStatus, (ab) =>
              ab.child(
                actionBtn(
                  "dw-inproc-abort",
                  "ABORT SWARM ◼",
                  true,
                  (_ev, cx) => deck.abortMainTurn?.(cx),
                  {
                    mono: true,
                    tooltip: "Soft-abort active inproc dispatch via main turn AbortSignal",
                  },
                ),
              ),
            )
            .when(Boolean(w.bundlePending && w.bundleId), (bd) =>
              bd.child(
                actionBtn(
                  "dw-apply-bundle",
                  "APPLY BUNDLE ▸",
                  false,
                  (_ev, cx) => deck.applyOverlayBundle?.(w.bundleId, w.changelist, cx),
                  {
                    accent: t.accent,
                    mono: true,
                    tooltip: `Replay CoW recovery bundle ${w.bundleId} via /workers apply`,
                  },
                ),
              ),
            ),
        )
        .when(Boolean(w.address && w.isLive && !isInproc), (e) =>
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
            .when(canSoftControl, (sc) =>
              sc
                .child(renderFireControlBadge(fireState, t, mp))
                .child(
                  actionBtn(
                    "dw-abort",
                    "ABORT ◼",
                    false,
                    (_e, cx) => deck.abortWorkerTurn?.(w, cx),
                    {
                      accent: t.warning || t.ansi3 || t.blocked,
                      mono: true,
                      tooltip: "Soft interrupt current turn (abort_turn)",
                    },
                  ),
                )
                .child(
                  actionBtn(
                    "dw-steer-toggle",
                    "STEER ▸",
                    false,
                    (_e, cx) => {
                      if (typeof deck.toggleWorkerSteer === "function") {
                        deck.toggleWorkerSteer(w, cx);
                      } else {
                        deck.workerSteerOpen = !deck.workerSteerOpen;
                        cx?.notify?.();
                      }
                    },
                    {
                      accent: t.accent,
                      mono: true,
                      tooltip: "Send inline steering instruction (steer_turn)",
                    },
                  ),
                ),
            )
            .child(
              actionBtn(
                "dw-kill",
                deck.modalConfirmKill ? "Kill?" : "Kill",
                deck.modalConfirmKill,
                (_e, cx) => deck.killModalWorker(w.address, cx),
              ),
            ),
        )
        .child(
          div()
            .id("dw-close")
            .size(24)
            .border_1()
            .border_color(withAlpha(t.border, "55"))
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
    // Inline Steer Command Strip (collapsible)
    .when(steerExpanded, (el) =>
      el.child(
        h_flex()
          .w_full()
          .flex_none()
          .px(14)
          .py(7)
          .gap(8)
          .items_center()
          .bg(withAlpha(t.accent, "10"))
          .border_b(1)
          .border_color(withAlpha(t.accent, "66"))
          .child(
            div()
              .flex_none()
              .font_family(monoFont())
              .text_size(9.5)
              .font_bold()
              .text_color(t.accent)
              .child("STEER //"),
          )
          .when(Boolean(deck.workerSteerInput), (inp) =>
            inp.child(
              div()
                .flex_1()
                .min_w(0)
                .child(
                  Input.new(deck.workerSteerInput)
                    .h(26)
                    .px(8)
                    .border_1()
                    .border_color(t.accent)
                    .bg(withAlpha(t.background, "f2"))
                    .font_family(monoFont())
                    .text_size(11)
                    .text_color(t.foreground),
                ),
            ),
          )
          .when(!deck.workerSteerInput, (placeholder) =>
            placeholder.child(
              div()
                .flex_1()
                .min_w(0)
                .font_family(monoFont())
                .text_size(10)
                .text_color(t.muted)
                .child("Steer input initializing…"),
            ),
          )
          .child(
            renderChamferActionBtn({
              id: "dw-steer-send",
              label: "SEND",
              primary: true,
              accentCol: t.accent,
              t,
              onClick: (_e, cx) => deck.submitWorkerSteer?.(w, cx),
            }),
          )
          .child(
            actionBtn("dw-steer-cancel", "CANCEL", false, (_e, cx) => {
              if (typeof deck.toggleWorkerSteer === "function") {
                deck.toggleWorkerSteer(w, cx);
              } else {
                deck.workerSteerOpen = false;
                cx?.notify?.();
              }
            }, { mono: true }),
          ),
      ),
    )
    // High-SNR ask_user Blocked Summary Card
    .when(Boolean(pendingAsk), (el) => {
      const warnCol = t.blocked || t.warning || t.ansi3;
      const askOptions = Array.isArray(pendingAsk.options)
        ? pendingAsk.options.filter((o) => typeof o === "string" && o.trim())
        : [];
      return el.child(
        div()
          .relative()
          .w_full()
          .flex_none()
          .px(14)
          .pt(10)
          .child(
            v_flex()
              .relative()
              .w_full()
              .px(12)
              .py(9)
              .gap(6)
              .bg("#07080b")
              .border_1()
              .border_color(warnCol)
              .overflow_hidden()
              .child(
                div()
                  .absolute()
                  .top(0)
                  .bottom(0)
                  .left(0)
                  .w(2)
                  .bg(warnCol),
              )
              .child(
                h_flex()
                  .relative()
                  .w_full()
                  .gap(8)
                  .items_center()
                  .child(
                    div()
                      .flex_none()
                      .px(5)
                      .py(1)
                      .bg(withAlpha(warnCol, "30"))
                      .border_1()
                      .border_color(warnCol)
                      .font_family(monoFont())
                      .text_size(9)
                      .font_bold()
                      .text_color(warnCol)
                      .when(mp.ambient, (b) =>
                        b.loop("opacity", { from: 0.45, to: 1.0, period: 900, easing: "ease-in-out" }),
                      )
                      .child("ASK_USER"),
                  )
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .font_family(monoFont())
                      .text_size(11)
                      .font_bold()
                      .text_color(t.foreground)
                      .truncate()
                      .child(pendingAsk.title || "AWAITING USER INPUT"),
                  )
                  .when(Boolean(w.address && !isInproc), (btnWrap) =>
                    btnWrap.child(
                      renderChamferActionBtn({
                        id: "dw-ask-focus",
                        label: "FOCUS TO ANSWER ▸",
                        primary: true,
                        accentCol: warnCol,
                        t,
                        onClick: () => {
                          close();
                          run("agent.focus", { terminal: w.address });
                        },
                      }),
                    ),
                  ),
              )
              .when(Boolean(pendingAsk.prompt), (p) =>
                p.child(
                  div()
                    .relative()
                    .text_size(11.5)
                    .text_color(t.foreground)
                    .child(String(pendingAsk.prompt)),
                ),
              )
              .when(askOptions.length > 0, (optRow) =>
                optRow.child(
                  h_flex()
                    .relative()
                    .w_full()
                    .gap(5)
                    .flex_wrap()
                    .children(
                      askOptions.slice(0, 8).map((opt) => {
                        const isRec = opt.trim().startsWith("★") || /recommended/i.test(opt);
                        return div()
                          .px(7)
                          .py(2)
                          .border_1()
                          .border_color(isRec ? warnCol : withAlpha(t.border, "aa"))
                          .bg(isRec ? withAlpha(warnCol, "28") : withAlpha(t.surface, "dd"))
                          .font_family(monoFont())
                          .text_size(9.5)
                          .font_semibold()
                          .text_color(isRec ? t.foreground : t.muted)
                          .child(opt);
                      }),
                    ),
                ),
              ),
          ),
      );
    })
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
                  .bg(t.raised)
                  .border_1()
                  .border_color(withAlpha(t.border, "66"))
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
                        .bg(t.raised)
                        .border_1()
                        .border_color(withAlpha(t.border, "66"))
                        .text_size(9)
                        .text_color(t.muted)
                        .child(w.subThinking),
                    ),
                  ),
              )
              .when(Boolean(w.subProvider), (e) =>
                e.child(
                  div().text_size(9.5).text_color(t.dim).truncate().child(w.subProvider),
                ),
              ),
          ),
        )
        // Tile 2: CONTEXT
        .child(
          tile(
            "CONTEXT",
            costText
              ? div().font_family(monoFont()).text_size(9.5).text_color(t.muted).child(costText)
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
                  9,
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
                      ? w.livePane
                        ? "live · pane open"
                        : "live · background"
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
    // Layer 2.5: Sub-Agent Live Flight Telemetry Strip
    .when(Boolean(cockpit), (el) =>
      el.child(
        h_flex()
          .w_full()
          .flex_none()
          .px(14)
          .py(6)
          .gap(12)
          .items_center()
          .bg(withAlpha(t.background, "f6"))
          .border_b(1)
          .border_color(withAlpha(t.border, "aa"))
          .font_family(monoFont())
          .text_size(9.5)
          .child(
            h_flex()
              .flex_none()
              .gap(4)
              .items_center()
              .child(div().text_color(t.dim).child("PHASE"))
              .child(
                div()
                  .px(4)
                  .border_1()
                  .border_color(withAlpha(phaseCol, "88"))
                  .bg(withAlpha(phaseCol, "1f"))
                  .font_bold()
                  .text_color(phaseCol)
                  .child(phaseMeta?.label || "IDLE"),
              ),
          )
          .child(
            h_flex()
              .flex_none()
              .gap(4)
              .items_center()
              .child(div().text_color(t.dim).child("TOK/S"))
              .child(
                div()
                  .font_bold()
                  .text_color(cockpit.tokPerSecLive ? t.working : t.foreground)
                  .child(
                    typeof cockpit.tokPerSec === "number" && cockpit.tokPerSec > 0
                      ? formatTokPerSec(cockpit.tokPerSec)
                      : "—",
                  ),
              ),
          )
          .child(
            h_flex()
              .flex_none()
              .gap(4)
              .items_center()
              .child(div().text_color(t.dim).child("CACHE"))
              .child(
                div()
                  .font_bold()
                  .text_color(
                    cockpitCachePct !== null && cockpitCachePct >= 70 ? t.ansi2 : t.foreground,
                  )
                  .child(cockpitCachePct !== null ? `${cockpitCachePct}%` : "—"),
              ),
          )
          .child(div().w(1).h(12).flex_none().bg(withAlpha(t.border, "77")))
          .child(
            h_flex()
              .flex_1()
              .min_w(0)
              .gap(5)
              .items_center()
              .overflow_hidden()
              .child(div().flex_none().text_color(t.dim).child("ACTIVE TOOLS"))
              .when(activeToolsList.length === 0, (none) =>
                none.child(div().text_color(t.dim).child("—")),
              )
              .when(activeToolsList.length > 0, (toolsWrap) =>
                toolsWrap.child(
                  h_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(4)
                    .items_center()
                    .children(
                      activeToolsList.slice(0, 4).map((tool) => {
                        const tName = String(tool?.name || "tool");
                        const tElapsed =
                          typeof tool?.startedAt === "number" && Number.isFinite(tool.startedAt)
                            ? formatDuration(Math.max(0, now - tool.startedAt))
                            : "";
                        return h_flex()
                          .flex_none()
                          .px(5)
                          .py(0.5)
                          .gap(3)
                          .items_center()
                          .border_1()
                          .border_color(withAlpha(t.working, "66"))
                          .bg(withAlpha(t.working, "1a"))
                          .when(Boolean(tool?.target), (el2) => el2.tooltip(String(tool.target)))
                          .child(div().font_bold().text_color(t.working).child(tName))
                          .when(Boolean(tElapsed), (d) =>
                            d.child(div().text_color(t.muted).child(tElapsed)),
                          );
                      }),
                    )
                    .when(activeToolsList.length > 4, (more) =>
                      more.child(
                        div()
                          .flex_none()
                          .text_color(t.dim)
                          .child(`+${activeToolsList.length - 4}`),
                      ),
                    ),
                ),
              ),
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
            w.reportText ? div().size(5).rounded_full().bg(t.ansi2) : null,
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
                  .border_1()
                  .border_color(withAlpha(t.border, "77"))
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
                    .child(
                      div().text_color(t.ansi2).child(`+${formatCompactNum(filesData.totals.added)}`),
                    )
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
        .when(deck.workerTab === "report" && Boolean(w.reportText), (e) =>
          e
            .when(Boolean(deck.orchestratorId), (q) =>
              q.child(
                div()
                  .id("dw-quote-report")
                  .relative()
                  .h(22)
                  .px(9)
                  .font_family(monoFont())
                  .text_size(9.5)
                  .font_bold()
                  .text_color(deck.quotedReport ? t.ansi2 : t.foreground)
                  .bg("#08080a")
                  .border_1()
                  .border_color(deck.quotedReport ? t.ansi2 : withAlpha(t.accent, "88"))
                  .rounded(3)
                  .overflow_hidden()
                  .flex()
                  .items_center()
                  .cursor_pointer()
                  .hover((s) =>
                    s
                      .bg("#101116")
                      .border_color(deck.quotedReport ? t.ansi2 : t.accent)
                      .text_color(t.foreground),
                  )
                  .child(
                    div()
                      .absolute()
                      .bottom(0)
                      .left(0)
                      .right(0)
                      .h(1.5)
                      .bg(deck.quotedReport ? t.ansi2 : t.accent),
                  )
                  .on_click((_e, cx) => deck.quoteModalReport(w, cx))
                  .child(
                    div().relative().child(deck.quotedReport ? "Quoted ✓" : "Quote to Main"),
                  ),
              ),
            )
            .child(
              actionBtn(
                "dw-copy-report",
                deck.copiedReport ? "Copied ✓" : "Copy",
                false,
                (_e, cx) => deck.copyModalReport(w.reportText, cx),
              ),
            ),
        )
        .when(deck.workerTab === "task" && Boolean(w.taskFile), (e) =>
          e.child(actionBtn("dw-open-spec", "Open Spec", false, () => openFileExternal(w.taskFile))),
        )
        .when(deck.workerTab === "files" && Boolean(selectedFile), (e) =>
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
        .when(deck.workerTab === "report", (e) =>
          e
            .child(
              div()
                .id("dw-report-scroll")
                .absolute()
                .inset_0()
                .overflow_y_scroll()
                .p(14)
                .child(
                  v_flex()
                    .w_full()
                    .gap(10)
                    // Inproc DAG / Overlay / Verify / Conflict metadata summary card
                    .when(
                      Boolean(
                        (Array.isArray(w.dependsOn) && w.dependsOn.length > 0) ||
                          w.skipReason ||
                          w.verifySummary ||
                          (Array.isArray(w.conflicts) && w.conflicts.length > 0) ||
                          (Array.isArray(w.modifiedFiles) && w.modifiedFiles.length > 0),
                      ),
                      (meta) =>
                        meta.child(
                          v_flex()
                            .w_full()
                            .p(10)
                            .gap(6)
                            .bg(withAlpha(t.surface, "ee"))
                            .border_1()
                            .border_color(withAlpha(t.border, "aa"))
                            .font_family(monoFont())
                            .text_size(10)
                            .when(Array.isArray(w.dependsOn) && w.dependsOn.length > 0, (r) =>
                              r.child(
                                h_flex()
                                  .gap(6)
                                  .items_center()
                                  .child(div().text_color(t.dim).child("DEPENDS ON"))
                                  .child(
                                    div()
                                      .font_bold()
                                      .text_color(t.foreground)
                                      .child(w.dependsOn.join(" → ")),
                                  ),
                              ),
                            )
                            .when(Boolean(w.skipReason), (r) =>
                              r.child(
                                div()
                                  .text_color(t.ansi3 || t.muted)
                                  .child(`⊘ SKIPPED: ${w.skipReason}`),
                              ),
                            )
                            .when(Boolean(w.verifySummary), (r) => {
                              const vs = w.verifySummary;
                              const col = vs.passed ? t.ansi2 : t.blocked;
                              return r.child(
                                v_flex()
                                  .gap(3)
                                  .child(
                                    div()
                                      .font_bold()
                                      .text_color(col)
                                      .child(
                                        vs.passed
                                          ? `✓ VERIFY GATE PASSED${vs.repairTurnsUsed > 0 ? ` (auto-repaired in ${vs.repairTurnsUsed} turn${vs.repairTurnsUsed > 1 ? "s" : ""})` : ""}`
                                          : `✕ VERIFY GATE FAILED${vs.failedCommand ? `: ${vs.failedCommand}` : ""}${vs.repairTurnsUsed > 0 ? ` (${vs.repairTurnsUsed} repair turns used)` : ""}`,
                                      ),
                                  )
                                  .when(Boolean(!vs.passed && vs.failureOutput), (out) =>
                                    out.child(
                                      div()
                                        .p(6)
                                        .bg(withAlpha(t.background, "ee"))
                                        .border_1()
                                        .border_color(withAlpha(t.blocked, "66"))
                                        .text_size(9.5)
                                        .text_color(t.muted)
                                        .child(String(vs.failureOutput).slice(0, 600)),
                                    ),
                                  ),
                              );
                            })
                            .when(Array.isArray(w.conflicts) && w.conflicts.length > 0, (r) =>
                              r.child(
                                v_flex()
                                  .gap(2)
                                  .child(
                                    div()
                                      .font_bold()
                                      .text_color(t.blocked)
                                      .child(`⚠ 3-WAY MERGE CONFLICTS (${w.conflicts.length})`),
                                  )
                                  .children(
                                    w.conflicts.slice(0, 8).map((c) =>
                                      div()
                                        .text_size(9.5)
                                        .text_color(t.muted)
                                        .child(`· ${c.relPath}${c.summary ? ` — ${c.summary}` : ""}`),
                                    ),
                                  ),
                              ),
                            )
                            .when(Array.isArray(w.modifiedFiles) && w.modifiedFiles.length > 0, (r) =>
                              r.child(
                                v_flex()
                                  .gap(2)
                                  .child(
                                    div()
                                      .text_color(t.dim)
                                      .child(`OVERLAY MODIFIED FILES (${w.modifiedFiles.length})`),
                                  )
                                  .children(
                                    w.modifiedFiles.slice(0, 12).map((f) =>
                                      div()
                                        .text_size(9.5)
                                        .text_color(t.accent)
                                        .child(`· ${f}`),
                                    ),
                                  ),
                              ),
                            ),
                        ),
                    )
                    // Report Markdown OR Live Flight Recorder Trace OR Empty State
                    .child(
                      w.reportText
                        ? TextView.markdown("dw-report-md", String(w.reportText))
                            .selectable(true)
                            .raw_html(false)
                        : Array.isArray(w.activityLog) && w.activityLog.length > 0
                          ? v_flex()
                              .w_full()
                              .p(12)
                              .gap(6)
                              .bg(withAlpha(t.surface, "f2"))
                              .border_1()
                              .border_color(withAlpha(t.working, "55"))
                              .child(
                                h_flex()
                                  .w_full()
                                  .items_center()
                                  .justify_between()
                                  .child(
                                    div()
                                      .font_family(monoFont())
                                      .text_size(10)
                                      .font_bold()
                                      .text_color(t.working)
                                      .child("⌖ LIVE FLIGHT RECORDER // ACTIVITY TRACE"),
                                  )
                                  .child(
                                    div()
                                      .font_family(monoFont())
                                      .text_size(9.5)
                                      .text_color(t.dim)
                                      .child(`${w.activityLog.length} events`),
                                  ),
                              )
                              .children(
                                [...w.activityLog].reverse().slice(0, 20).map((ev) =>
                                  h_flex()
                                    .w_full()
                                    .gap(8)
                                    .items_center()
                                    .font_family(monoFont())
                                    .text_size(10)
                                    .child(
                                      div()
                                        .w(42)
                                        .flex_none()
                                        .text_color(t.dim)
                                        .child(formatClockTime(ev.at)),
                                    )
                                    .child(
                                      div()
                                        .w(26)
                                        .flex_none()
                                        .font_bold()
                                        .text_color(t.muted)
                                        .child(`T${ev.turn || 0}`),
                                    )
                                    .child(
                                      div()
                                        .flex_none()
                                        .px(4)
                                        .bg(withAlpha(ev.tool ? t.working : t.accent, "20"))
                                        .font_bold()
                                        .text_color(ev.tool ? t.working : t.muted)
                                        .child(String(ev.tool || ev.phase || "THINK").toUpperCase()),
                                    )
                                    .when(Boolean(ev.target), (tg) =>
                                      tg.child(
                                        div()
                                          .flex_1()
                                          .min_w(0)
                                          .text_color(t.foreground)
                                          .truncate()
                                          .child(String(ev.target)),
                                      ),
                                    ),
                                ),
                              )
                          : v_flex()
                              .relative()
                              .p(16)
                              .gap(4)
                              .bg("#07080b")
                              .border_1()
                              .border_color("#1b1d24")
                              .rounded(3)
                              .overflow_hidden()
                              .child(
                                div()
                                  .absolute()
                                  .top(0)
                                  .left(0)
                                  .right(0)
                                  .h(1.5)
                                  .bg(withAlpha(t.accent, "66")),
                              )
                              .child(
                                div()
                                  .relative()
                                  .text_size(12.5)
                                  .font_medium()
                                  .text_color(t.muted)
                                  .child("No report received yet."),
                              )
                              .child(
                                div()
                                  .relative()
                                  .text_size(11.5)
                                  .text_color(t.dim)
                                  .child(
                                    isLiveStatus
                                      ? "This worker is still running; its report will appear here automatically."
                                      : "No summary report was recorded for this run.",
                                  ),
                              ),
                    ),
                ),
            )
            .child(Scrollbar.vertical("dw-report-scroll").absolute().inset_0()),
        )
        .when(deck.workerTab === "task", (e) =>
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
        .when(deck.workerTab === "files", (e) => {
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
                      .child(renderDiffStatBar(filesData.totals.added, filesData.totals.removed, t))
                      .child(
                        h_flex()
                          .gap(3)
                          .font_family(monoFont())
                          .text_size(10)
                          .child(
                            div()
                              .text_color(t.ansi2)
                              .child(`+${formatCompactNum(filesData.totals.added)}`),
                          )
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
                                .cursor_pointer()
                                .when(active, (el) =>
                                  el.bg(t.selected).border_l(2).border_color(t.accent),
                                )
                                .hover((s) => s.bg(t.hover))
                                .on_click((_ev, cx) => {
                                  deck.modalSelectedFileKey = file.key;
                                  deck.syncModalSelectedFile();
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
                                        .border_1()
                                        .border_color(withAlpha(markCol, "66"))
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
                                          .border_1()
                                          .border_color(withAlpha(t.border, "66"))
                                          .bg(t.raised)
                                          .font_family(monoFont())
                                          .text_size(9)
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
                                    .child(renderDiffStatBar(file.added, file.removed, t))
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
                                          .map((r) =>
                                            deck.diffRow(r, modalParsed.gutterChars, t, size),
                                          ),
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
    )
    .children(modalTopRailNodes(resolveWorkerModalTopColor(w.status, t)));
}

export function renderDiffModalView(deck, t) {
  const size = settings().font_size ?? 13;
  const close = () => closeOverlay(props().overlay);
  const parsed = deck.modalDiffParsed ?? { rows: [], longest: 0, gutterChars: 4 };
  const gutterW = Math.ceil(parsed.gutterChars * charWidth(size)) + 2;

  const modeBtn = (id, label) => {
    const on = deck.diffMode === id;
    return div()
      .id(`dm-mode-${id}`)
      .h(22)
      .px(8)
      .border_1()
      .border_color(on ? t.accent : t.border)
      .bg(on ? withAlpha(t.accent, "22") : t.raised)
      .text_size(11)
      .text_color(on ? t.accent : t.muted)
      .flex()
      .items_center()
      .cursor_pointer()
      .on_click((_e, cx) => {
        deck.diffMode = id;
        deck.modalDiffParsed = parseUnifiedDiff(
          id === "latest" ? deck.diffLatestPatch : deck.diffNetPatch,
        );
        cx.notify();
      })
      .child(label);
  };

  return v_flex()
    .id("deck-diff-modal")
    .track_focus(deck.modalFocus)
    .relative()
    .size_full()
    .min_h(0)
    .bg(t.background)
    .text_color(t.foreground)
    .overflow_hidden()
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        close();
      }
    })
    .child(
      h_flex()
        .relative()
        .h(40)
        .flex_none()
        .px(12)
        .gap(8)
        .items_center()
        .border_b(1)
        .border_color("#1d1d20")
        .bg("#040406")
        .overflow_hidden()
        .child(div().absolute().top(0).left(0).right(0).h(2).bg(t.accent))
        .child(
          div()
            .relative()
            .flex_1()
            .min_w(0)
            .text_size(12.5)
            .font_medium()
            .truncate()
            .child(deck.diffTitle),
        )
        .child(modeBtn("net", "Net"))
        .child(modeBtn("latest", "Latest"))
        .when(Boolean(deck.diffAbsPath), (e) =>
          e.child(
            div()
              .id("dm-open")
              .h(22)
              .px(8)
              .border_1()
              .border_color(t.border)
              .text_size(11)
              .text_color(t.muted)
              .flex()
              .items_center()
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click(() => {
                openFileExternal(deck.diffAbsPath);
              })
              .child("Open"),
          ),
        )
        .child(
          div()
            .id("dm-close")
            .size(24)
            .border_1()
            .border_color(withAlpha(t.border, "55"))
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
                            .map((r) => deck.diffRow(r, parsed.gutterChars, t, size)),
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
              .child(deck.diffLoading ? "Loading diff…" : "No diff content available."),
          ),
        ),
    )
    .children(modalTopRailNodes(t.accent || "#e35d3c"));
}

export function renderTitleModalView(deck, t) {
  const close = () => {
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  };

  return v_flex()
    .id("deck-title-modal")
    .track_focus(deck.modalFocus)
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        close();
        cx.stop_propagation();
      }
    })
    .relative()
    .size_full()
    .p(16)
    .gap(10)
    .bg("#040406")
    .border_1()
    .border_color("#1d1d20")
    .text_color(t.foreground)
    .overflow_hidden()
    .child(div().absolute().top(0).left(0).right(0).h(2).bg(t.accent))
    .child(
      div()
        .absolute()
        .top(0)
        .bottom(0)
        .left(0)
        .w(2)
        .bg(t.accent),
    )
    .child(
      h_flex()
        .relative()
        .items_center()
        .justify_between()
        .child(
          h_flex()
            .gap(5)
            .items_center()
            .font_family(monoFont())
            .child(div().text_size(10).text_color(t.accent).child("◈"))
            .child(
              div()
                .text_size(10.5)
                .font_bold()
                .text_color(t.foreground)
                .child("CONFIGURE // DECK MASTHEAD"),
            ),
        )
        .child(div().font_family(monoFont()).text_size(9).text_color(t.dim).child("ESC")),
    )
    .child(
      div()
        .relative()
        .font_family(monoFont())
        .text_size(9)
        .text_color(t.muted)
        .child(`DEFAULT: ${DEFAULT_DECK_TITLE}  (TIP: USE // FOR SPLIT ACCENT)`),
    )
    .when(Boolean(deck.titleInput), (el) =>
      el.child(
        div()
          .relative()
          .w_full()
          .child(
            Input.new(deck.titleInput)
              .h(32)
              .px(9)
              .border_1()
              .border_color(deck.titleFocused ? t.accent : withAlpha(t.border, "aa"))
              .bg(withAlpha(t.background, "ee"))
              .font_family(monoFont())
              .text_size(11.5)
              .text_color(t.foreground),
          ),
      ),
    )
    .child(div().flex_1())
    .child(
      h_flex()
        .relative()
        .w_full()
        .items_center()
        .justify_between()
        .child(
          renderChamferActionBtn({
            id: "deck-title-reset",
            label: "RESET DEFAULT",
            accentCol: t.accent,
            t,
            onClick: () => deck.submitTitleModal(true),
          }),
        )
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .child(
              renderChamferActionBtn({
                id: "deck-title-cancel",
                label: "CANCEL",
                accentCol: t.accent,
                t,
                onClick: close,
              }),
            )
            .child(
              renderChamferActionBtn({
                id: "deck-title-save",
                label: "APPLY",
                primary: true,
                accentCol: t.accent,
                t,
                onClick: () => deck.submitTitleModal(false),
              }),
            ),
        ),
    );
}

export function renderCommandModalView(deck, t) {
  const close = () => {
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  };
  const isProject = deck.commandScope === "project";

  return v_flex()
    .id("deck-command-modal")
    .track_focus(deck.modalFocus)
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        close();
        cx.stop_propagation();
      }
    })
    .relative()
    .size_full()
    .p(16)
    .gap(10)
    .bg("#040406")
    .border_1()
    .border_color("#1d1d20")
    .text_color(t.foreground)
    .overflow_hidden()
    .child(div().absolute().top(0).left(0).right(0).h(2).bg(t.accent))
    .child(
      div()
        .absolute()
        .top(0)
        .bottom(0)
        .left(0)
        .w(2)
        .bg(t.accent),
    )
    .child(
      h_flex()
        .relative()
        .items_center()
        .justify_between()
        .child(
          h_flex()
            .gap(5)
            .items_center()
            .font_family(monoFont())
            .child(div().text_size(10).text_color(t.accent).child("▸"))
            .child(
              div()
                .text_size(10.5)
                .font_bold()
                .text_color(t.foreground)
                .child(`EXECUTE // /${String(deck.commandName).toUpperCase()}`),
            )
            .child(
              div()
                .px(4)
                .py(0.5)
                .border_1()
                .border_color(isProject ? withAlpha(t.accent, "66") : withAlpha(t.border, "55"))
                .bg(isProject ? withAlpha(t.accent, "22") : withAlpha(t.raised, "cc"))
                .text_size(9)
                .font_bold()
                .text_color(isProject ? t.accent : t.dim)
                .child(isProject ? "PROJECT" : "GLOBAL"),
            ),
        )
        .child(div().font_family(monoFont()).text_size(9).text_color(t.dim).child("ESC")),
    )
    .child(
      div()
        .relative()
        .font_family(monoFont())
        .text_size(9)
        .text_color(t.muted)
        .truncate()
        .child(deck.commandDesc || "Enter optional arguments and execute or save to draft."),
    )
    .when(Boolean(deck.commandInput), (el) =>
      el.child(
        div()
          .relative()
          .w_full()
          .child(
            Input.new(deck.commandInput)
              .h(32)
              .px(9)
              .border_1()
              .border_color(deck.commandFocused ? t.accent : withAlpha(t.border, "aa"))
              .bg(withAlpha(t.background, "ee"))
              .font_family(monoFont())
              .text_size(11.5)
              .text_color(t.foreground),
          ),
      ),
    )
    .child(
      div()
        .relative()
        .font_family(monoFont())
        .text_size(9)
        .text_color(t.dim)
        .child(
          `PREVIEW: /${deck.commandName}${deck.commandArgs?.trim() ? ` ${deck.commandArgs.trim()}` : ""}`,
        ),
    )
    .child(div().flex_1())
    .child(
      h_flex()
        .relative()
        .w_full()
        .items_center()
        .justify_between()
        .child(
          renderChamferActionBtn({
            id: "deck-cmd-draft",
            label: "TO DRAFT",
            accentCol: t.accent,
            t,
            onClick: (_e, cx) => deck.submitCommandModal("draft", cx),
          }),
        )
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .child(
              renderChamferActionBtn({
                id: "deck-cmd-cancel",
                label: "CANCEL",
                accentCol: t.accent,
                t,
                onClick: close,
              }),
            )
            .child(
              renderChamferActionBtn({
                id: "deck-cmd-exec",
                label: "EXECUTE",
                primary: true,
                accentCol: t.accent,
                t,
                onClick: (_e, cx) => deck.submitCommandModal("send", cx),
              }),
            ),
        ),
    );
}

export function renderDispatchModalView(deck, t) {
  const close = () => {
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  };
  const rv = roleVisual(deck.dispatchRoleId);
  const roleCol = t[rv.colorKey] ?? t.accent;
  const waitMode = deck.dispatchWaitMode === "async" ? "async" : "sync";
  const runtimeMode =
    deck.dispatchRuntime === "inproc" || deck.dispatchRuntime === "pty"
      ? deck.dispatchRuntime
      : "auto";
  const isolationMode =
    deck.dispatchIsolation === "overlay" || deck.dispatchIsolation === "none"
      ? deck.dispatchIsolation
      : "default";
  const candidateFiles = (deck.getDispatchCandidateFiles?.() ?? []).slice(0, 8);
  const selectedContext = deck.dispatchContextFiles ?? null;

  const chipBtn = (id, active, label, onClick) =>
    div()
      .id(id)
      .h(20)
      .px(7)
      .border_1()
      .border_color(active ? roleCol : withAlpha(t.border, "99"))
      .bg(active ? withAlpha(roleCol, "2b") : withAlpha(t.surface, "cc"))
      .font_family(monoFont())
      .text_size(8.5)
      .font_bold()
      .text_color(active ? t.foreground : t.muted)
      .flex()
      .items_center()
      .cursor_pointer()
      .hover((s) => s.bg(withAlpha(roleCol, "1a")).text_color(t.foreground))
      .on_click(onClick)
      .child(label);

  const fireModeBtn = (mode, label) =>
    chipBtn(`deck-disp-mode-${mode}`, waitMode === mode, label, (_e, cx) =>
      deck.setDispatchWaitMode?.(mode, cx),
    );

  return v_flex()
    .id("deck-dispatch-modal")
    .track_focus(deck.modalFocus)
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        close();
        cx.stop_propagation();
      }
    })
    .relative()
    .size_full()
    .p(16)
    .gap(9)
    .bg("#040406")
    .border_1()
    .border_color("#1d1d20")
    .text_color(t.foreground)
    .overflow_hidden()
    .child(div().absolute().top(0).left(0).right(0).h(2).bg(roleCol))
    .child(
      div()
        .absolute()
        .top(0)
        .bottom(0)
        .left(0)
        .w(2)
        .bg(roleCol),
    )
    .child(
      h_flex()
        .relative()
        .items_center()
        .justify_between()
        .child(
          h_flex()
            .gap(5)
            .items_center()
            .font_family(monoFont())
            .child(div().text_size(10).text_color(roleCol).child(rv.glyph || "◈"))
            .child(
              div()
                .text_size(10.5)
                .font_bold()
                .text_color(t.foreground)
                .child(`DISPATCH // ${String(deck.dispatchRoleId).toUpperCase()}`),
            ),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(9)
            .text_color(t.dim)
            .child("ENTER · SEND  /  ESC"),
        ),
    )
    .child(
      div()
        .relative()
        .font_family(monoFont())
        .text_size(9)
        .text_color(t.muted)
        .child(
          `Sends a herdr_dispatch request for "${deck.dispatchRoleId}" (wait: ${waitMode === "sync" ? "true" : "false"}) to the main orchestrator.`,
        ),
    )
    // FIRE MODE + RUNTIME Switcher
    .child(
      h_flex()
        .relative()
        .w_full()
        .gap(5)
        .items_center()
        .flex_wrap()
        .child(
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(8.5)
            .font_bold()
            .text_color(t.dim)
            .child("MODE"),
        )
        .child(fireModeBtn("sync", "SYNC"))
        .child(fireModeBtn("async", "ASYNC"))
        .child(div().w(1).h(12).mx(2).bg(withAlpha(t.border, "66")))
        .child(
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(8.5)
            .font_bold()
            .text_color(t.dim)
            .child("RUNTIME"),
        )
        .child(
          chipBtn("deck-disp-rt-auto", runtimeMode === "auto", "AUTO", (_e, cx) =>
            deck.setDispatchRuntime?.("auto", cx),
          ),
        )
        .child(
          chipBtn("deck-disp-rt-inproc", runtimeMode === "inproc", "⚡ INPROC", (_e, cx) =>
            deck.setDispatchRuntime?.("inproc", cx),
          ),
        )
        .child(
          chipBtn("deck-disp-rt-pty", runtimeMode === "pty", "◫ PTY", (_e, cx) =>
            deck.setDispatchRuntime?.("pty", cx),
          ),
        ),
    )
    // Optional CoW ISOLATION Switcher (when runtime is auto or inproc)
    .when(runtimeMode !== "pty", (el) =>
      el.child(
        h_flex()
          .relative()
          .w_full()
          .gap(5)
          .items_center()
          .child(
            div()
              .flex_none()
              .font_family(monoFont())
              .text_size(8.5)
              .font_bold()
              .text_color(t.dim)
              .child("ISOLATION"),
          )
          .child(
            chipBtn("deck-disp-iso-default", isolationMode === "default", "ROLE DEFAULT", (_e, cx) =>
              deck.setDispatchIsolation?.("default", cx),
            ),
          )
          .child(
            chipBtn("deck-disp-iso-overlay", isolationMode === "overlay", "CoW OVERLAY", (_e, cx) =>
              deck.setDispatchIsolation?.("overlay", cx),
            ),
          )
          .child(
            chipBtn("deck-disp-iso-none", isolationMode === "none", "DIRECT", (_e, cx) =>
              deck.setDispatchIsolation?.("none", cx),
            ),
          ),
      ),
    )
    // Optional CONTEXT FILES multi-select chips
    .when(candidateFiles.length > 0, (el) =>
      el.child(
        h_flex()
          .relative()
          .w_full()
          .gap(4)
          .items_center()
          .flex_wrap()
          .child(
            div()
              .flex_none()
              .pr(2)
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .text_color(t.dim)
              .child("CONTEXT FILES"),
          )
          .children(
            candidateFiles.map((entry, idx) => {
              const relPath = typeof entry === "string" ? entry : entry?.relPath || "";
              if (!relPath) return null;
              const base = splitRelPath(relPath).name || relPath;
              const active = hasSelectedContextFile(selectedContext, relPath);
              return div()
                .id(`deck-disp-ctx-${idx}`)
                .h(18)
                .px(6)
                .border_1()
                .border_color(active ? roleCol : withAlpha(t.border, "88"))
                .bg(active ? withAlpha(roleCol, "28") : withAlpha(t.background, "cc"))
                .font_family(monoFont())
                .text_size(9)
                .font_medium()
                .text_color(active ? t.foreground : t.muted)
                .flex()
                .items_center()
                .cursor_pointer()
                .tooltip(relPath)
                .hover((s) => s.bg(withAlpha(roleCol, "1a")).text_color(t.foreground))
                .on_click((_e, cx) => deck.toggleDispatchContextFile?.(relPath, cx))
                .child(active ? `✓ ${base}` : base);
            }),
          ),
      ),
    )
    .when(Boolean(deck.dispatchInput), (el) =>
      el.child(
        div()
          .relative()
          .w_full()
          .child(
            Input.new(deck.dispatchInput)
              .h(34)
              .px(9)
              .border_1()
              .border_color(deck.dispatchFocused ? roleCol : withAlpha(t.border, "aa"))
              .bg(withAlpha(t.background, "ee"))
              .font_family(monoFont())
              .text_size(11.5)
              .text_color(t.foreground),
          ),
      ),
    )
    .child(div().flex_1())
    .child(
      h_flex()
        .relative()
        .w_full()
        .items_center()
        .justify_between()
        .child(
          renderChamferActionBtn({
            id: "deck-disp-draft",
            label: "TO DRAFT",
            accentCol: roleCol,
            t,
            onClick: (_e, cx) => deck.submitDispatchModal("draft", cx),
          }),
        )
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .child(
              renderChamferActionBtn({
                id: "deck-disp-cancel",
                label: "CANCEL",
                accentCol: roleCol,
                t,
                onClick: close,
              }),
            )
            .child(
              renderChamferActionBtn({
                id: "deck-disp-send",
                label: "DISPATCH",
                primary: true,
                accentCol: roleCol,
                t,
                onClick: (_e, cx) => deck.submitDispatchModal("send", cx),
              }),
            ),
        ),
    );
}

export function renderLedgerModalView(deck, t) {
  const close = () => {
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  };
  const mp = resolveMotion(deck);
  const summary = summarizeCostLedger({
    entries: deck.ledgerEntries,
    liveEntries: deck.ledgerLiveEntries,
    range: deck.ledgerRange,
    now: Date.now(),
  });
  const ranges = [
    { id: "today", label: "TODAY", key: "1" },
    { id: "7d", label: "7D", key: "2" },
    { id: "30d", label: "30D", key: "3" },
    { id: "all", label: "ALL", key: "4" },
  ];
  const topProject = summary.byProject[0] ?? null;

  const kpiCard = (label, value, sub, col) =>
    v_flex()
      .relative()
      .flex_1()
      .min_w(0)
      .p(10)
      .gap(3)
      .bg("#07080b")
      .border_1()
      .border_color("#1b1d24")
      .rounded(3)
      .overflow_hidden()
      .child(
        div()
          .absolute()
          .top(0)
          .left(0)
          .right(0)
          .h(1.5)
          .bg(withAlpha(col, "88")),
      )
      .child(
        div()
          .relative()
          .font_family(monoFont())
          .text_size(9)
          .font_bold()
          .text_color(t.dim)
          .child(label),
      )
      .child(
        typeof value === "string"
          ? div()
              .relative()
              .font_family(monoFont())
              .text_size(16)
              .font_bold()
              .text_color(col)
              .truncate()
              .child(value)
          : div().relative().min_w(0).child(value),
      )
      .child(
        div()
          .relative()
          .font_family(monoFont())
          .text_size(9)
          .text_color(t.muted)
          .truncate()
          .child(sub),
      );

  const renderBarList = (title, items, barColor, prefix) =>
    v_flex()
      .flex_1()
      .min_w(0)
      .p(10)
      .gap(6)
      .bg(withAlpha(t.surface, "cc"))
      .border_1()
      .border_color(withAlpha(t.border, "99"))
      .child(
        div()
          .font_family(monoFont())
          .text_size(9)
          .font_bold()
          .text_color(t.dim)
          .child(title),
      )
      .when(items.length === 0, (e) =>
        e.child(
          div()
            .font_family(monoFont())
            .text_size(9.5)
            .text_color(t.dim)
            .child("No entries in range."),
        ),
      )
      .children(
        items.slice(0, 6).map((item, idx) =>
          v_flex()
            .w_full()
            .gap(2)
            .child(
              h_flex()
                .w_full()
                .items_center()
                .gap(6)
                .font_family(monoFont())
                .text_size(9.5)
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .text_color(t.foreground)
                    .truncate()
                    .child(item.label),
                )
                .child(
                  div()
                    .flex_none()
                    .text_color(t.muted)
                    .child(formatCost(item.cost) || "$0.00"),
                )
                .child(
                  div()
                    .flex_none()
                    .w(34)
                    .text_right()
                    .text_color(t.dim)
                    .child(`${Math.round(item.sharePct)}%`),
                ),
            )
            .child(
              div()
                .relative()
                .w_full()
                .h(3.5)
                .bg(withAlpha(t.raised, "ee"))
                .child(
                  div()
                    .id(`deck-ledger-bar-${prefix}-${idx}`)
                    .h_full()
                    .w(`${Math.max(item.cost > 0 ? 3 : 0, Math.round(item.sharePct))}%`)
                    .bg(barColor)
                    .when(mp.spring, (b) => b.spring("width", { response: 320, damping: 0.85 }))
                    .when(!mp.spring && mp.transitions, (b) =>
                      b.transition("width", { duration: 240, easing: "ease-out" }),
                    ),
                ),
            ),
        ),
      );

  return v_flex()
    .id("deck-ledger-modal")
    .track_focus(deck.modalFocus)
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        close();
        cx.stop_propagation();
      } else if (e.key === "1") {
        deck.ledgerRange = "today";
        cx.notify();
      } else if (e.key === "2") {
        deck.ledgerRange = "7d";
        cx.notify();
      } else if (e.key === "3") {
        deck.ledgerRange = "30d";
        cx.notify();
      } else if (e.key === "4") {
        deck.ledgerRange = "all";
        cx.notify();
      }
    })
    .relative()
    .size_full()
    .p(16)
    .gap(12)
    .bg("#040406")
    .border_1()
    .border_color("#1d1d20")
    .text_color(t.foreground)
    .overflow_hidden()
    .child(div().absolute().top(0).left(0).right(0).h(2).bg(t.accent))
    // Header
    .child(
      h_flex()
        .relative()
        .w_full()
        .items_center()
        .justify_between()
        .gap(10)
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .font_family(monoFont())
            .child(div().text_size(11).text_color(t.accent).child("◈"))
            .child(
              div()
                .text_size(12)
                .font_bold()
                .text_color(t.foreground)
                .child("COST LEDGER // CROSS-SESSION BURN"),
            ),
        )
        .child(
          h_flex()
            .gap(4)
            .items_center()
            .children(
              ranges.map((r) => {
                const active = deck.ledgerRange === r.id;
                return div()
                  .id(`ledger-range-${r.id}`)
                  .h(22)
                  .px(8)
                  .font_family(monoFont())
                  .text_size(9)
                  .font_bold()
                  .flex()
                  .items_center()
                  .cursor_pointer()
                  .bg(active ? withAlpha(t.accent, "28") : withAlpha(t.surface, "cc"))
                  .border_1()
                  .border_color(active ? t.accent : withAlpha(t.border, "aa"))
                  .text_color(active ? t.foreground : t.muted)
                  .on_click((_e, cx) => {
                    deck.ledgerRange = r.id;
                    cx.notify();
                  })
                  .child(r.label);
              }),
            )
            .child(
              div()
                .id("ledger-refresh")
                .h(22)
                .px(8)
                .font_family(monoFont())
                .text_size(9)
                .font_bold()
                .flex()
                .items_center()
                .cursor_pointer()
                .bg(withAlpha(t.surface, "cc"))
                .border_1()
                .border_color(withAlpha(t.border, "aa"))
                .text_color(t.muted)
                .hover((s) => s.text_color(t.foreground))
                .on_click((_e, cx) => deck.refreshLedgerModal(cx))
                .child(deck.ledgerLoading ? "…" : "↻"),
            )
            .child(
              div()
                .id("ledger-close")
                .h(22)
                .px(8)
                .font_family(monoFont())
                .text_size(9)
                .font_bold()
                .flex()
                .items_center()
                .cursor_pointer()
                .bg(withAlpha(t.surface, "cc"))
                .border_1()
                .border_color(withAlpha(t.border, "aa"))
                .text_color(t.muted)
                .hover((s) => s.text_color(t.foreground))
                .on_click(close)
                .child("ESC"),
            ),
        ),
    )
    // KPI Row
    .child(
      h_flex()
        .w_full()
        .gap(8)
        .child(
          kpiCard(
            "TOTAL BURN",
            renderSplitDollar(formatCost(summary.totalCost) || "$0.00", 16, t.foreground || "#eef0f4"),
            `Main ${formatCost(summary.mainCost) || "$0.00"} · Sub ${formatCost(summary.subCost) || "$0.00"}`,
            t.accent,
          ),
        )
        .child(
          kpiCard(
            "AVG CACHE HIT",
            summary.avgCacheHitPct !== null ? `${summary.avgCacheHitPct}%` : "—",
            `${formatCompactTokens(summary.totalTokens)} total tokens`,
            t.ansi2,
          ),
        )
        .child(
          kpiCard(
            "SESSIONS / SUBS",
            `${summary.mainCount} / ${summary.subCount}`,
            `Range: ${String(summary.range).toUpperCase()}`,
            t.ansi6 || t.accent,
          ),
        )
        .child(
          kpiCard(
            "TOP PROJECT",
            topProject ? topProject.label : "—",
            topProject
              ? `${formatCost(topProject.cost) || "$0.00"} (${Math.round(topProject.sharePct)}%)`
              : "No data",
            t.foreground,
          ),
        ),
    )
    // Middle 2-column Breakdowns
    .child(
      h_flex()
        .w_full()
        .gap(8)
        .child(renderBarList("BY PROJECT", summary.byProject, t.accent, "proj"))
        .child(
          renderBarList("BY TIER / MODEL", summary.byTierOrModel, t.ansi5 || t.accent, "model"),
        ),
    )
    // Bottom Recent Sessions list
    .child(
      v_flex()
        .flex_1()
        .min_h(0)
        .w_full()
        .bg(withAlpha(t.surface, "cc"))
        .border_1()
        .border_color(withAlpha(t.border, "99"))
        .child(
          h_flex()
            .w_full()
            .px(10)
            .py(6)
            .border_b(1)
            .border_color(withAlpha(t.border, "88"))
            .font_family(monoFont())
            .text_size(9)
            .font_bold()
            .text_color(t.dim)
            .child(div().w(68).child("TIME"))
            .child(div().w(58).child("TYPE"))
            .child(div().flex_1().min_w(0).child("PROJECT / SESSION"))
            .child(div().w(120).child("TIER / MODEL"))
            .child(div().w(54).text_right().child("TURNS"))
            .child(div().w(64).text_right().child("CACHE"))
            .child(div().w(72).text_right().child("COST")),
        )
        .child(
          div()
            .relative()
            .flex_1()
            .min_h(0)
            .child(
              div()
                .id("ledger-recent-scroll")
                .absolute()
                .inset_0()
                .overflow_y_scroll()
                .children(
                  summary.recent.length === 0
                    ? [
                        div()
                          .p(14)
                          .font_family(monoFont())
                          .text_size(10)
                          .text_color(t.dim)
                          .child("No sessions recorded for this time range."),
                      ]
                    : summary.recent.map((e, idx) =>
                        h_flex()
                          .w_full()
                          .px(10)
                          .py(5)
                          .gap(4)
                          .items_center()
                          .border_b(1)
                          .border_color(withAlpha(t.border, "33"))
                          .when(idx % 2 === 1, (row) => row.bg(withAlpha(t.background, "55")))
                          .font_family(monoFont())
                          .text_size(9.5)
                          .child(
                            div()
                              .w(68)
                              .flex_none()
                              .text_color(t.dim)
                              .child(formatClockTime(e.updatedAt) || "—"),
                          )
                          .child(
                            div()
                              .w(58)
                              .flex_none()
                              .font_bold()
                              .text_color(e.isSubagent ? t.ansi5 || t.accent : t.accent)
                              .child(
                                e.isSubagent
                                  ? (e.role || "SUB").toUpperCase().slice(0, 6)
                                  : "MAIN",
                              ),
                          )
                          .child(
                            div()
                              .flex_1()
                              .min_w(0)
                              .text_color(t.foreground)
                              .truncate()
                              .child(e.sessionName ? `${e.project} · ${e.sessionName}` : e.project),
                          )
                          .child(
                            div()
                              .w(120)
                              .flex_none()
                              .text_color(t.muted)
                              .truncate()
                              .child(e.tierId ? `/${e.tierId}` : e.modelId || "—"),
                          )
                          .child(
                            div()
                              .w(54)
                              .flex_none()
                              .text_right()
                              .text_color(t.muted)
                              .child(String(e.turns ?? 0)),
                          )
                          .child(
                            div()
                              .w(64)
                              .flex_none()
                              .text_right()
                              .text_color(
                                e.cacheHitPct !== null && e.cacheHitPct >= 70 ? t.ansi2 : t.dim,
                              )
                              .child(
                                e.cacheHitPct !== null ? `${Math.round(e.cacheHitPct)}%` : "—",
                              ),
                          )
                          .child(
                            div()
                              .w(72)
                              .flex_none()
                              .text_right()
                              .font_bold()
                              .text_color(t.foreground)
                              .child(formatCost(e.cost) || "$0.00"),
                          ),
                      ),
                ),
            )
            .child(Scrollbar.vertical("ledger-recent-scroll").absolute().inset_0()),
        ),
    )
    .children(modalTopRailNodes(t.working || "#d99b52"));
}
