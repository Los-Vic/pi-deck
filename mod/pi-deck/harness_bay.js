import { div, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, shared } from "herdr";
import {
  withAlpha,
  monoFont,
  displayFont,
  deckPalette,
  buildStrokePath,
  buildPolygonFill,
  buildChamferVertices,
  getCachedLinearGradient,
  renderGradientOverlay,
  renderSlashOverlay,
  renderInvertedPlate,
  renderIndexTag,
  renderSmokedVisorWell,
  toLayoutPx,
} from "./chrome_primitives.js";
import {
  roleVisual,
  isInprocWorker,
  formatDuration,
  formatCost,
  formatTokPerSec,
  computeContextTone,
  computeRoleGridColumns,
  summarizeRoleWorkers,
  buildWorkerTimeline,
  computeSequencerPeakConcurrency,
  computeSequencerBarLayout,
  formatSequencerRuler,
  formatSequencerLaneLabels,
  buildSequencerPhaseSegments,
  motionPolicy,
  extractSwarmCommonPrefix,
  computeHarnessPodGridColumns,
  formatPodToolBadge,
  buildPodTurnFuelCells,
  partitionHarnessDagStages,
  summarizeSwarmActivity,
  selectSequencerWindow,
} from "./deck_model.js";
import { contextBarColor, renderHardwareRelayArray } from "./avionics_viz.js";

const POD_PATH_CACHE_MAX = 48;
const podPathCache = new Map();

function getCachedPodPaths(cutX, cutY, dashed = false) {
  const key = `pod:${cutX}:${cutY}:${dashed ? 1 : 0}`;
  if (podPathCache.has(key)) {
    const hit = podPathCache.get(key);
    podPathCache.delete(key);
    podPathCache.set(key, hit);
    return hit;
  }
  const verts = buildChamferVertices(cutX, cutY, 0.4, 0.6);
  const fillPath = buildPolygonFill(verts);
  const strokePath = buildStrokePath(verts, 1.0, true, dashed ? [3, 3] : null);
  const bevelTR = buildStrokePath([verts[1], verts[2]], 1.35, false);
  const leftRail = buildStrokePath([verts[4], verts[5], verts[0]], 1.6, false);
  const topSpecular = buildStrokePath([verts[0], verts[1]], 0.9, false);
  const entry = { fillPath, strokePath, bevelTR, leftRail, topSpecular };
  if (podPathCache.size >= POD_PATH_CACHE_MAX) {
    const oldest = podPathCache.keys().next().value;
    if (oldest !== undefined) podPathCache.delete(oldest);
  }
  podPathCache.set(key, entry);
  return entry;
}

function resolveRoleColor(roleId, t, pal) {
  const rv = roleVisual(roleId);
  const norm = String(roleId ?? "").trim().toLowerCase();
  if (norm === "scout") return pal.cool;
  if (norm === "implementer" || norm === "impl") return t.accent;
  if (norm === "reviewer" || norm === "review" || norm === "rev") return t.ansi5;
  return t[rv.colorKey] ?? t.accent;
}

function resolveRoleShortCode(roleId) {
  const norm = String(roleId ?? "").trim().toLowerCase();
  if (norm === "scout") return "SCT";
  if (norm === "implementer" || norm === "impl") return "IMP";
  if (norm === "reviewer" || norm === "review" || norm === "rev") return "REV";
  const rv = roleVisual(roleId);
  return String(rv.short || roleId || "WRK").toUpperCase().slice(0, 3);
}

function resolveToolToneColor(tone, t, pal) {
  if (tone === "blocked") return t.blocked;
  if (tone === "warning") return t.ansi3 ?? t.working;
  if (tone === "accent") return t.accent;
  if (tone === "cool") return pal.cool;
  if (tone === "steel") return pal.steel;
  return t.working;
}

function workerPodKey(w, idx = 0) {
  return String(w?.id || w?.address || w?.termName || `pod-${idx}`);
}

function rawWorkerCallsign(w) {
  const rv = roleVisual(w?.role);
  if (typeof w?.title === "string" && w.title.trim()) return w.title.trim();
  if (typeof w?.termName === "string" && w.termName.trim()) return w.termName.trim();
  return String(rv.short || w?.role || "UNIT").toUpperCase();
}

function renderArmorPodShell({
  cutX = 6.5,
  cutY = 18,
  borderCol,
  accentCol,
  leftRailCol,
  fillFrom = "#0d1016ec",
  fillTo = "#07080cf4",
  isHovered = false,
  isDashed = false,
  isBlocked = false,
  pulseRail = false,
  canPaint = true,
}) {
  if (!canPaint) {
    return div()
      .absolute()
      .inset_0()
      .bg(fillFrom)
      .border_1()
      .border_color(borderCol);
  }
  const paths = getCachedPodPaths(cutX, cutY, isDashed);
  const fillBg = Background?.linear_gradient
    ? getCachedLinearGradient(145, fillFrom, fillTo, "oklab")
    : fillFrom;

  return div()
    .absolute()
    .inset_0()
    .when(Boolean(paths.fillPath), (el) =>
      el.child(globalThis.window.paint_path(paths.fillPath, fillBg).absolute().inset_0()),
    )
    .when(isBlocked, (el) =>
      el.child(renderSlashOverlay(withAlpha(accentCol, "1a"), 1.2, 7)),
    )
    .when(Boolean(paths.strokePath), (el) =>
      el.child(globalThis.window.paint_path(paths.strokePath, borderCol).absolute().inset_0()),
    )
    .when(Boolean(paths.topSpecular && !isDashed), (el) =>
      el.child(
        globalThis.window
          .paint_path(paths.topSpecular, isHovered ? "#ffffff22" : "#ffffff0e")
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(paths.bevelTR && accentCol && !isDashed), (el) =>
      el.child(globalThis.window.paint_path(paths.bevelTR, accentCol).absolute().inset_0()),
    )
    .when(Boolean(paths.leftRail && leftRailCol && !isDashed), (el) =>
      el.child(
        div()
          .absolute()
          .inset_0()
          .when(pulseRail, (r) =>
            r.loop("opacity", { from: 0.48, to: 1.0, period: 1150, easing: "ease-in-out" }),
          )
          .child(globalThis.window.paint_path(paths.leftRail, leftRailCol).absolute().inset_0()),
      ),
    );
}

function renderTurnFuelGauge(turn, maxTurnsHint, accentCol, cellsCount = 5) {
  const cells = buildPodTurnFuelCells(turn, maxTurnsHint, cellsCount);
  return h_flex()
    .flex_none()
    .items_center()
    .gap(1.5)
    .children(
      cells.map((st) =>
        div()
          .w(3)
          .h(6.5)
          .bg(
            st === "active"
              ? accentCol
              : st === "filled"
                ? withAlpha(accentCol, "88")
                : "#ffffff12",
          )
          .border_1()
          .border_color(st === "empty" ? "#ffffff1a" : withAlpha(accentCol, "aa")),
      ),
    );
}

function renderRolesTriggerStrip(deck, configuredRoles, workers, t, pal, mp) {
  if (!Array.isArray(configuredRoles) || configuredRoles.length === 0) return null;
  const validRoles = configuredRoles.filter((item) =>
    Boolean(typeof item === "string" ? item : item?.roleId || item?.id),
  );
  if (validRoles.length === 0) return null;
  const cols = computeRoleGridColumns(
    validRoles.length,
    Math.max(160, (deck.cockpitWidth ?? deck.panelWidth ?? 280) - 24),
  );
  const rows = [];
  for (let i = 0; i < validRoles.length; i += cols) {
    rows.push(validRoles.slice(i, i + cols));
  }
  const roleStats = summarizeRoleWorkers(validRoles, workers);

  const renderKey = (roleItem, colIdx) => {
    const roleId =
      typeof roleItem === "string" ? roleItem : roleItem?.roleId || roleItem?.id || "";
    const rv = roleVisual(roleId);
    const roleCol = resolveRoleColor(roleId, t, pal);
    const callsign = String(rv.short || roleId).toUpperCase();
    const stats = roleStats[roleId] ?? { live: 0, working: 0, blocked: 0, settled: 0, total: 0 };
    const isHovered = deck.hoveredRoleId === roleId;
    const hasLive = stats.live > 0;
    const isBlocked = stats.blocked > 0;
    const activeCol = isBlocked ? t.blocked : stats.working > 0 ? t.working : roleCol;

    return h_flex()
      .id(`deck-role-bay-${roleId}`)
      .relative()
      .flex_1()
      .min_w(0)
      .h(20)
      .overflow_hidden()
      .cursor_pointer()
      .when(colIdx > 0, (el) => el.border_l(1).border_color("#ffffff12"))
      .when(hasLive, (el) => el.bg(withAlpha(activeCol, "14")))
      .when(!hasLive && isHovered, (el) => el.bg("#ffffff0b"))
      .on_hover((hovered, cx) => {
        const prev = deck.hoveredRoleId;
        const next = hovered ? roleId : prev === roleId ? null : prev;
        if (next !== prev) {
          deck.hoveredRoleId = next;
          cx.notify();
        }
      })
      .tooltip(
        `Dispatch to ${roleId}${hasLive ? ` · ${stats.live} active` : stats.settled > 0 ? ` · ${stats.settled} ran` : ""}`,
      )
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        deck.openRoleDispatchModal(roleId, deck.targetId);
        cx.notify();
      })
      .child(
        div()
          .id(`deck-role-rail-${roleId}`)
          .absolute()
          .top(0)
          .left(0)
          .right(0)
          .h(1.5)
          .bg(hasLive ? activeCol : isHovered ? withAlpha(roleCol, "aa") : withAlpha(roleCol, "32"))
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
          .px(5.5)
          .gap(3.5)
          .items_center()
          .child(
            div()
              .flex_none()
              .font_family(monoFont())
              .text_size(8)
              .font_bold()
              .text_color(hasLive ? activeCol : isHovered ? roleCol : "#6d7482")
              .child(rv.glyph || "◈"),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .font_family(monoFont())
              .text_size(8)
              .font_bold()
              .text_color(isHovered || hasLive ? pal.ink : "#9ea4b0")
              .truncate()
              .child(callsign),
          )
          .child(
            isBlocked
              ? renderInvertedPlate({
                  label: `!${stats.blocked}`,
                  bg: t.blocked,
                  fg: pal.inkOnPlate,
                  size: 7.5,
                  px: 3.5,
                  py: 0.5,
                })
              : hasLive
                ? renderInvertedPlate({
                    label: String(stats.live),
                    bg: activeCol,
                    fg: pal.inkOnPlate,
                    size: 7.5,
                    px: 3.5,
                    py: 0.5,
                  })
                : stats.settled > 0
                  ? div()
                      .flex_none()
                      .font_family(monoFont())
                      .text_size(7.5)
                      .font_semibold()
                      .text_color(isHovered ? roleCol : "#5c6370")
                      .child(String(stats.settled))
                  : div()
                      .flex_none()
                      .font_family(monoFont())
                      .text_size(8)
                      .font_bold()
                      .text_color(isHovered ? roleCol : "#4f5662")
                      .child("+"),
          ),
      );
  };

  return v_flex()
    .relative()
    .w_full()
    .flex_none()
    .bg("#05060ae6")
    .border_b(1)
    .border_color("#ffffff10")
    .children(
      rows.map((rowItems, rowIdx) => {
        const padCount = validRoles.length > cols ? Math.max(0, cols - rowItems.length) : 0;
        const row = h_flex()
          .w_full()
          .when(rowIdx > 0, (r) => r.border_t(1).border_color("#ffffff0e"))
          .children(rowItems.map((item, colIdx) => renderKey(item, colIdx)));
        for (let p = 0; p < padCount; p++) {
          row.child(div().flex_1().border_l(1).border_color("#ffffff0e"));
        }
        return row;
      }),
    );
}

function renderBlockedInterceptStrip(deck, blockedWorkers, now, t, mp) {
  if (!Array.isArray(blockedWorkers) || blockedWorkers.length === 0) return null;
  const w = blockedWorkers[0];
  const rv = roleVisual(w.role);
  const elapsedMs =
    typeof w.durationMs === "number"
      ? w.durationMs
      : Math.max(0, now - (w.startedAt ?? now));
  const ask = w.cockpit?.pendingAsk ?? null;
  const askSummary = ask
    ? String(ask.title || ask.prompt || "").replace(/\s+/g, " ").trim().slice(0, 56)
    : "";
  const label = askSummary
    ? `ASK // ${rv.short.toUpperCase()}: ${askSummary}`
    : blockedWorkers.length > 1
      ? `ALERT // ${blockedWorkers.length} UNITS BLOCKED (${rv.short.toUpperCase()})`
      : `ALERT // ${rv.short.toUpperCase()} [${w.title || w.termName}] BLOCKED`;

  return h_flex()
    .id(`deck-blocked-banner-${w.address || w.id}`)
    .relative()
    .w_full()
    .flex_none()
    .h(22)
    .px(7)
    .gap(5)
    .items_center()
    .overflow_hidden()
    .bg(withAlpha(t.blocked, "22"))
    .border_b(1)
    .border_color(withAlpha(t.blocked, "88"))
    .cursor_pointer()
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => {
      if (isInprocWorker(w)) {
        deck.openWorkerDossier(w);
      } else if (w.address) {
        run("agent.focus", { terminal: w.address });
      }
    })
    .child(renderSlashOverlay(withAlpha(t.blocked, "1c"), 1.2, 7))
    .child(
      div()
        .relative()
        .size(4.5)
        .flex_none()
        .bg(t.blocked)
        .when(mp.ambient, (d) =>
          d.loop("opacity", { from: 0.25, to: 1.0, period: 700, easing: "ease-in-out" }),
        ),
    )
    .child(
      div()
        .relative()
        .flex_1()
        .min_w(0)
        .font_family(monoFont())
        .text_size(8)
        .font_bold()
        .text_color(t.blocked)
        .truncate()
        .child(label),
    )
    .child(
      div()
        .relative()
        .flex_none()
        .font_family(monoFont())
        .text_size(8)
        .font_bold()
        .text_color(t.blocked)
        .child(formatDuration(elapsedMs)),
    );
}

function renderLiveArmorPod({
  deck,
  w,
  displayCallsign,
  cols,
  allWorkers,
  mainTouched,
  now,
  t,
  pal,
  mp,
  canPaint,
}) {
  const key = workerPodKey(w);
  const roleCol = resolveRoleColor(w.role, t, pal);
  const roleShort = resolveRoleShortCode(w.role);
  const isBlocked = w.status === "blocked";
  const isInproc = isInprocWorker(w);
  const isOverlay = w.isolation === "overlay";
  const isQueued = w.dagState === "queued";
  const isVerifying = w.dagState === "verifying";
  const isHovered = deck.hoveredPodKey === key;
  const confirmingKill = deck.confirmKillAddr === w.address;

  const elapsedMs =
    typeof w.durationMs === "number"
      ? w.durationMs
      : Math.max(0, now - (w.startedAt ?? now));

  const ctxPct =
    typeof w.subContextPercent === "number" && Number.isFinite(w.subContextPercent)
      ? Math.max(0, Math.min(100, w.subContextPercent))
      : null;
  const ctxCol = t[computeContextTone(ctxPct)] ?? contextBarColor(ctxPct, t);
  const touchedCount = w.subTouchedTotals?.files ?? w.modifiedFilesCount ?? 0;

  const toolBadge = formatPodToolBadge(w);
  const toolCol = resolveToolToneColor(toolBadge.tone, t, pal);
  const podAccent = isBlocked
    ? t.blocked
    : isVerifying
      ? (t.ansi3 ?? t.working)
      : isQueued
        ? pal.steel
        : roleCol;

  const isCompact3 = cols >= 3;
  const isHero1 = cols === 1;
  const podH = isCompact3 ? 42 : isHero1 ? 56 : 51;
  const cutX = isCompact3 ? 8.5 : isHero1 ? 3.2 : 6.2;
  const cutY = isCompact3 ? 21 : 18;

  const modeGlyph = isInproc
    ? isOverlay
      ? "⚡OVL"
      : "⚡"
    : w.address
      ? String(w.address).split("/").pop().slice(0, 6)
      : "PTY";
  const modeCol = isInproc ? (isOverlay ? t.accent : pal.cool) : "#7f8794";

  const statusText = isQueued
    ? "QUEUE"
    : isVerifying
      ? "VRFY"
      : formatDuration(elapsedMs);
  const statusCol = isBlocked
    ? t.blocked
    : isVerifying
      ? (t.ansi3 ?? t.working)
      : isQueued
        ? pal.steel
        : t.working;

  const depLabel =
    isQueued && Array.isArray(w.dependsOn) && w.dependsOn.length > 0
      ? `← ${w.dependsOn.slice(0, 2).join(",")}`
      : null;

  const ptyMicroBtn = (id, label, tip, danger, onClick) =>
    div()
      .id(id)
      .h(13)
      .px(3.5)
      .bg(danger ? withAlpha(t.ansi1, "28") : "#0b0d12ee")
      .border_1()
      .border_color(danger ? withAlpha(t.ansi1, "99") : "#ffffff28")
      .font_family(monoFont())
      .text_size(7.5)
      .font_bold()
      .text_color(danger ? t.ansi1 : pal.ink)
      .flex()
      .items_center()
      .cursor_pointer()
      .tooltip(tip)
      .hover((s) =>
        s
          .border_color(danger ? t.ansi1 : t.accent)
          .bg(danger ? withAlpha(t.ansi1, "40") : withAlpha(t.accent, "28")),
      )
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        onClick(cx);
      })
      .child(label);

  const showPtyHoverActions = Boolean(isHovered && w.isLive && w.address && !isInproc);

  const tooltipLines = [
    rawWorkerCallsign(w),
    `${String(w.role || "worker").toUpperCase()} · ${isInproc ? (isOverlay ? "INPROC·OVERLAY" : "INPROC") : w.address || "PTY"}${w.writable ? " · RW" : ""}`,
    w.turn > 0 ? `Turn ${w.turn}${w.maxTurnsHint ? `/${w.maxTurnsHint}` : ""}` : null,
    toolBadge.target ? `${toolBadge.verb} ${toolBadge.target}` : toolBadge.verb,
    ctxPct !== null ? `Context ${Math.round(ctxPct)}%` : null,
    w.taskPreview || null,
  ]
    .filter(Boolean)
    .join(" · ");

  return v_flex()
    .id(`deck-worker-${key}`)
    .relative()
    .flex_1()
    .min_w(0)
    .h(podH)
    .overflow_hidden()
    .cursor_pointer()
    .tooltip(tooltipLines)
    .on_hover((hovered, cx) => {
      const prev = deck.hoveredPodKey;
      const next = hovered ? key : prev === key ? null : prev;
      if (next !== prev) {
        deck.hoveredPodKey = next;
        cx.notify();
      }
    })
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => deck.openWorkerDossier(w, allWorkers, mainTouched))
    .child(
      renderArmorPodShell({
        cutX,
        cutY,
        borderCol: isHovered
          ? withAlpha(podAccent, "cc")
          : isQueued
            ? "#ffffff20"
            : withAlpha(podAccent, isBlocked ? "aa" : "58"),
        accentCol: isHovered ? podAccent : withAlpha(podAccent, "99"),
        leftRailCol: podAccent,
        fillFrom: isHovered ? "#131720f2" : isQueued ? "#08090de0" : "#0c0f15ec",
        fillTo: isHovered ? "#090b10f6" : "#06070bf2",
        isHovered,
        isDashed: isQueued,
        isBlocked,
        pulseRail: !isQueued && mp.ambient,
        canPaint,
      }),
    )
    // Hover corner sight pip at top-left
    .when(isHovered, (el) =>
      el.child(
        div()
          .absolute()
          .top(0)
          .left(0)
          .size(4)
          .border_t(1.2)
          .border_l(1.2)
          .border_color(podAccent),
      ),
    )
    // Pod body
    .child(
      v_flex()
        .relative()
        .flex_1()
        .min_w(0)
        .pl(6.5)
        .pr(isCompact3 ? 5 : 6.5)
        .pt(isCompact3 ? 3.5 : 4)
        .pb(3)
        .justify_between()
        // Row 1: Role + Mode + Turn + Elapsed
        .child(
          h_flex()
            .w_full()
            .min_w(0)
            .gap(3)
            .items_center()
            .child(
              isQueued
                ? div()
                    .flex_none()
                    .font_family(monoFont())
                    .text_size(7)
                    .font_bold()
                    .text_color(pal.steel)
                    .child("◇")
                : div()
                    .size(3.5)
                    .flex_none()
                    .bg(statusCol)
                    .when(mp.ambient, (d) =>
                      d.loop("opacity", {
                        from: 0.3,
                        to: 1.0,
                        period: isBlocked ? 650 : 1050,
                        easing: "ease-in-out",
                      }),
                    ),
            )
            .child(
              div()
                .flex_none()
                .font_family(monoFont())
                .text_size(7)
                .font_bold()
                .text_color(roleCol)
                .child(roleShort),
            )
            .when(!isCompact3, (r) =>
              r.child(
                div()
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(6.5)
                  .font_bold()
                  .text_color(modeCol)
                  .child(modeGlyph),
              ),
            )
            .when(w.writable && !isCompact3, (r) =>
              r.child(
                div()
                  .flex_none()
                  .size(3)
                  .bg(t.ansi2)
                  .tooltip("Writable (RW)"),
              ),
            )
            .child(div().flex_1())
            .when(w.turn > 0 && !isCompact3, (r) =>
              r.child(
                div()
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(7)
                  .font_semibold()
                  .text_color("#7d8592")
                  .child(`T${w.turn}`),
              ),
            )
            .child(
              div()
                .flex_none()
                .font_family(monoFont())
                .text_size(7.5)
                .font_bold()
                .text_color(statusCol)
                .child(statusText),
            ),
        )
        // Row 2: Stripped unique callsign (+ inline snippet for hero 1-col pod)
        .child(
          h_flex()
            .w_full()
            .min_w(0)
            .gap(5)
            .items_center()
            .child(
              div()
                .when(isHero1, (d) => d.flex_none(), (d) => d.flex_1())
                .min_w(0)
                .font_family(monoFont())
                .text_size(isCompact3 ? 8.5 : 9.5)
                .font_bold()
                .text_color(isQueued ? "#8b929e" : pal.ink)
                .truncate()
                .child(displayCallsign.toUpperCase()),
            )
            .when(isHero1 && Boolean(w.taskPreview), (r) =>
              r.child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(8.5)
                  .text_color("#7d8592")
                  .truncate()
                  .child(w.taskPreview),
              ),
            ),
        )
        // Row 3: Active Tool Verb / Deps + Turn Fuel Cells (or PTY Hover Actions)
        .child(
          h_flex()
            .w_full()
            .min_w(0)
            .gap(3.5)
            .items_center()
            .when(showPtyHoverActions, (r) =>
              r
                .child(
                  ptyMicroBtn(`dw-f-${key}`, "◎", "Focus pane", false, () =>
                    run("agent.focus", { terminal: w.address }),
                  ),
                )
                .child(
                  ptyMicroBtn(`dw-p-${key}`, "◫", "Peek pane", false, () =>
                    run("terminal.peek", { terminal: w.address }),
                  ),
                )
                .child(
                  ptyMicroBtn(
                    `dw-k-${key}`,
                    confirmingKill ? "KILL?" : "×",
                    confirmingKill ? "Confirm kill" : "Kill worker pane",
                    confirmingKill,
                    (cx) => deck.killWorker(w.address, cx),
                  ),
                )
                .child(div().flex_1()),
            )
            .when(!showPtyHoverActions, (r) =>
              r
                .child(
                  h_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(2.5)
                    .items_center()
                    .child(
                      div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(7)
                        .font_bold()
                        .text_color(depLabel ? pal.steel : toolCol)
                        .child(depLabel ? depLabel : `▸ ${toolBadge.verb}`),
                    )
                    .when(isHero1 && Boolean(toolBadge.target), (sub) =>
                      sub.child(
                        div()
                          .flex_1()
                          .min_w(0)
                          .font_family(monoFont())
                          .text_size(7.5)
                          .text_color("#8b929e")
                          .truncate()
                          .child(toolBadge.target),
                      ),
                    )
                    .when(touchedCount > 0 && !isCompact3, (sub) =>
                      sub.child(
                        div()
                          .flex_none()
                          .px(2.5)
                          .bg(withAlpha(t.accent, "22"))
                          .font_family(monoFont())
                          .text_size(6.5)
                          .font_bold()
                          .text_color(t.accent)
                          .child(`${touchedCount}F`),
                      ),
                    ),
                )
                .when(!isCompact3 && !isQueued, (sub) =>
                  sub.child(
                    renderTurnFuelGauge(
                      w.turn,
                      w.maxTurnsHint,
                      isVerifying ? (t.ansi3 ?? t.working) : toolCol,
                      isHero1 ? 6 : 5,
                    ),
                  ),
                )
                .when(isCompact3 && w.turn > 0, (sub) =>
                  sub.child(
                    div()
                      .flex_none()
                      .font_family(monoFont())
                      .text_size(6.5)
                      .text_color("#7d8592")
                      .child(`T${w.turn}`),
                  ),
                ),
            ),
        ),
    )
    // Bottom 2px flush Context% energy bar (or subtle energy rail)
    .child(
      div()
        .relative()
        .w_full()
        .h(2)
        .bg("#040507dd")
        .when(ctxPct !== null && ctxPct > 0, (bar) =>
          bar.child(
            div()
              .id(`deck-worker-ctx-${key}`)
              .h_full()
              .w(`${Math.max(4, Math.min(100, ctxPct)).toFixed(1)}%`)
              .bg(ctxCol),
          ),
        )
        .when((ctxPct === null || ctxPct <= 0) && !isQueued, (bar) =>
          bar.child(
            div()
              .h_full()
              .w(isVerifying ? "100%" : "28%")
              .bg(withAlpha(podAccent, "44")),
          ),
        ),
    );
}

function renderEmptyBaySlot(deck, configuredRoles, cols, t, pal, canPaint) {
  const defaultRoleItem = Array.isArray(configuredRoles) && configuredRoles.length > 0 ? configuredRoles[0] : null;
  const defaultRoleId =
    typeof defaultRoleItem === "string"
      ? defaultRoleItem
      : defaultRoleItem?.roleId || defaultRoleItem?.id || "scout";
  const isCompact3 = cols >= 3;
  const podH = isCompact3 ? 42 : 51;
  const cutX = isCompact3 ? 8.5 : 6.2;
  const cutY = isCompact3 ? 21 : 18;

  return v_flex()
    .id("deck-harness-empty-bay")
    .relative()
    .flex_1()
    .min_w(0)
    .h(podH)
    .items_center()
    .justify_center()
    .gap(2)
    .overflow_hidden()
    .cursor_pointer()
    .tooltip(`Quick dispatch to ${defaultRoleId}`)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      deck.openRoleDispatchModal(defaultRoleId, deck.targetId);
      cx.notify();
    })
    .child(
      renderArmorPodShell({
        cutX,
        cutY,
        borderCol: "#ffffff18",
        accentCol: null,
        leftRailCol: null,
        fillFrom: "#05060a99",
        fillTo: "#040508b0",
        isDashed: true,
        canPaint,
      }),
    )
    .child(
      div()
        .relative()
        .font_family(monoFont())
        .text_size(7.5)
        .font_bold()
        .text_color("#535a66")
        .child("+ DISPATCH"),
    )
    .when(!isCompact3, (el) =>
      el.child(
        div()
          .relative()
          .font_family(monoFont())
          .text_size(6.5)
          .text_color("#3c424c")
          .child("EMPTY BAY"),
      ),
    );
}

function renderPodGridRows({
  deck,
  stageWorkers,
  callsignMap,
  cols,
  configuredRoles,
  allWorkers,
  mainTouched,
  now,
  t,
  pal,
  mp,
  canPaint,
  showEmptySlot = true,
}) {
  const rows = [];
  for (let i = 0; i < stageWorkers.length; i += cols) {
    rows.push(stageWorkers.slice(i, i + cols));
  }

  return v_flex()
    .w_full()
    .gap(cols >= 3 ? 3 : 4)
    .children(
      rows.map((rowItems, rowIdx) => {
        const isLastRow = rowIdx === rows.length - 1;
        const missing = cols > 1 ? Math.max(0, cols - rowItems.length) : 0;
        const row = h_flex()
          .w_full()
          .gap(cols >= 3 ? 3 : 4)
          .children(
            rowItems.map((w) =>
              renderLiveArmorPod({
                deck,
                w,
                displayCallsign: callsignMap.get(workerPodKey(w)) || rawWorkerCallsign(w),
                cols,
                allWorkers,
                mainTouched,
                now,
                t,
                pal,
                mp,
                canPaint,
              }),
            ),
          );
        if (missing > 0) {
          if (isLastRow && showEmptySlot && missing === 1) {
            row.child(renderEmptyBaySlot(deck, configuredRoles, cols, t, pal, canPaint));
          } else {
            for (let p = 0; p < missing; p++) {
              row.child(div().flex_1().min_w(0));
            }
          }
        }
        return row;
      }),
    );
}

function renderBatchMetaStrip(deck, workers, t, pal, mp) {
  // Find latest inproc worker carrying changelist / bundle / conflicts / verifySummary
  let changelist = null;
  let pendingBundle = null;
  let conflictCount = 0;
  let verifySummary = null;
  let totalModFiles = 0;

  for (let i = workers.length - 1; i >= 0; i--) {
    const w = workers[i];
    if (!w) continue;
    if (!changelist && w.changelist) changelist = w.changelist;
    if (!pendingBundle && w.bundlePending && w.bundleId) pendingBundle = w.bundleId;
    if (conflictCount === 0 && Array.isArray(w.conflicts) && w.conflicts.length > 0) {
      conflictCount = w.conflicts.length;
    }
    if (!verifySummary && w.verifySummary) verifySummary = w.verifySummary;
    if (typeof w.modifiedFilesCount === "number" && w.modifiedFilesCount > 0) {
      totalModFiles += w.modifiedFilesCount;
    }
  }

  if (!changelist && !pendingBundle && conflictCount === 0 && !verifySummary) {
    return null;
  }

  const hasAlert = Boolean(pendingBundle || conflictCount > 0 || verifySummary?.passed === false);
  const stripCol = hasAlert ? t.blocked : verifySummary?.passed ? t.ansi2 : pal.cool;

  return h_flex()
    .relative()
    .w_full()
    .px(7)
    .py(3.5)
    .gap(5)
    .items_center()
    .flex_wrap()
    .bg(hasAlert ? withAlpha(t.blocked, "14") : "#06080de8")
    .border_t(1)
    .border_color(withAlpha(stripCol, "44"))
    .when(Boolean(changelist), (el) =>
      el.child(
        div()
          .flex_none()
          .px(4)
          .py(0.5)
          .bg(withAlpha(pal.cool, "1c"))
          .border_1()
          .border_color(withAlpha(pal.cool, "66"))
          .font_family(monoFont())
          .text_size(7.5)
          .font_bold()
          .text_color(pal.cool)
          .child(`⬡ P4 CL#${changelist}`),
      ),
    )
    .when(totalModFiles > 0, (el) =>
      el.child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(7.5)
          .font_semibold()
          .text_color("#98a0ad")
          .child(`${totalModFiles}F OVL`),
      ),
    )
    .when(Boolean(verifySummary), (el) => {
      const ok = verifySummary.passed;
      const rep = verifySummary.repairTurnsUsed > 0 ? ` · R${verifySummary.repairTurnsUsed}` : "";
      const col = ok ? t.ansi2 : t.blocked;
      return el.child(
        div()
          .flex_none()
          .px(4)
          .py(0.5)
          .bg(withAlpha(col, "1c"))
          .border_1()
          .border_color(withAlpha(col, "66"))
          .font_family(monoFont())
          .text_size(7.5)
          .font_bold()
          .text_color(col)
          .tooltip(
            ok
              ? `Post-merge verify passed${rep}`
              : `Verify failed: ${verifySummary.failedCommand || "check dossier"}`,
          )
          .child(ok ? `✓ VERIFIED${rep}` : `✕ VERIFY FAIL${rep}`),
      );
    })
    .when(conflictCount > 0, (el) =>
      el.child(
        div()
          .flex_none()
          .px(4)
          .py(0.5)
          .bg(withAlpha(t.blocked, "22"))
          .border_1()
          .border_color(withAlpha(t.blocked, "88"))
          .font_family(monoFont())
          .text_size(7.5)
          .font_bold()
          .text_color(t.blocked)
          .child(`⚠ ${conflictCount} CONFLICT`),
      ),
    )
    .child(div().flex_1())
    .when(Boolean(pendingBundle), (el) =>
      el.child(
        div()
          .id(`deck-apply-bundle-${pendingBundle}`)
          .flex_none()
          .h(16)
          .px(5)
          .bg(t.accent)
          .font_family(monoFont())
          .text_size(7.5)
          .font_bold()
          .text_color(pal.inkOnPlate)
          .flex()
          .items_center()
          .cursor_pointer()
          .tooltip(`Replay lossless CoW recovery bundle (${pendingBundle}) via /workers apply`)
          .hover((s) => s.opacity(0.88))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => {
            cx.stop_propagation();
            deck.applyOverlayBundle?.(pendingBundle, changelist, cx);
          })
          .child(`APPLY BUNDLE ▸`),
      ),
    );
}

function renderTargetLockLoupe(hoveredWorker, liveWorkers, swarmSummary, t, pal) {
  let prefix = "SWARM //";
  let prefixCol = "#727987";
  let bodyText = "STANDBY · CLICK ROLE TO DISPATCH";
  let bodyCol = "#6d7482";
  let rightMeta = "";

  if (hoveredWorker) {
    const tool = formatPodToolBadge(hoveredWorker);
    const fullName = rawWorkerCallsign(hoveredWorker);
    const isLive = hoveredWorker.status === "working" || hoveredWorker.status === "blocked";
    prefix = "LOCK //";
    prefixCol = isLive ? t.working : pal.cool;
    const detail = isLive
      ? tool.target
        ? `${tool.verb} ${tool.target}`
        : hoveredWorker.taskPreview || tool.verb
      : hoveredWorker.skipReason || hoveredWorker.taskPreview || hoveredWorker.status;
    bodyText = `${fullName} · ${detail}`;
    bodyCol = pal.ink;
    const parts = [];
    if (typeof hoveredWorker.subContextPercent === "number") {
      parts.push(`${Math.round(hoveredWorker.subContextPercent)}%`);
    }
    const tps = hoveredWorker.cockpit?.tokPerSec ?? hoveredWorker.usage?.tokPerSec;
    if (typeof tps === "number" && tps > 0) parts.push(formatTokPerSec(tps));
    if (!isLive && typeof hoveredWorker.subCost === "number") {
      parts.push(formatCost(hoveredWorker.subCost));
    }
    rightMeta = parts.join(" · ");
  } else if (liveWorkers.length > 0) {
    prefix = "SWARM //";
    prefixCol = swarmSummary.blockedCount > 0 ? t.blocked : t.working;
    const modeTag =
      swarmSummary.inprocCount > 0 && swarmSummary.ptyCount > 0
        ? `INPROC ${swarmSummary.inprocCount} · PTY ${swarmSummary.ptyCount}`
        : swarmSummary.inprocCount > 0
          ? `INPROC ×${swarmSummary.inprocCount}`
          : `PTY ×${swarmSummary.ptyCount}`;
    bodyText = [modeTag, swarmSummary.toolMix].filter(Boolean).join(" · ");
    bodyCol = "#9ea4b0";
    rightMeta = swarmSummary.totalTokPerSec ? formatTokPerSec(swarmSummary.totalTokPerSec) : "HOVER POD";
  }

  return h_flex()
    .relative()
    .w_full()
    .h(20)
    .px(7)
    .gap(4.5)
    .items_center()
    .bg("#040507ee")
    .border_t(1)
    .border_color("#ffffff0f")
    .child(div().w(2).h(7).flex_none().bg(prefixCol))
    .child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(7)
        .font_bold()
        .text_color(prefixCol)
        .child(prefix),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .font_family(monoFont())
        .text_size(7.5)
        .text_color(bodyCol)
        .truncate()
        .child(bodyText),
    )
    .when(Boolean(rightMeta), (el) =>
      el.child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(7)
          .font_semibold()
          .text_color("#7d8592")
          .child(rightMeta),
      ),
    );
}

function renderDockedChip({ deck, w, displayCallsign, allWorkers, mainTouched, t, pal }) {
  const key = workerPodKey(w);
  const roleCol = resolveRoleColor(w.role, t, pal);
  const roleShort = resolveRoleShortCode(w.role);
  const isOk = (w.status === "completed" || w.status === "done") && w.reportStatus !== "blocked";
  const isSkipped = w.status === "skipped";
  const isBlockedReport = w.reportStatus === "blocked";
  const outcomeGlyph = isBlockedReport ? "!" : isOk ? "✓" : isSkipped ? "⊘" : "✕";
  const outcomeCol = isBlockedReport
    ? t.blocked
    : isOk
      ? t.ansi2
      : isSkipped
        ? pal.steel
        : w.status === "error"
          ? t.ansi1
          : t.ansi3;
  const durationText =
    w.status === "timeout"
      ? "t/o"
      : w.status === "aborted"
        ? "abt"
        : isSkipped
          ? "skip"
          : formatDuration(w.durationMs);
  const costText = formatCost(w.subCost);
  const touchedCount = w.subTouchedTotals?.files ?? w.modifiedFilesCount ?? 0;
  const isHovered = deck.hoveredPodKey === key;

  return h_flex()
    .id(`deck-settled-${key}`)
    .relative()
    .flex_1()
    .min_w(0)
    .h(23)
    .pl(6.5)
    .pr(5)
    .gap(3.5)
    .items_center()
    .overflow_hidden()
    .bg(isHovered ? "#131722f2" : "#080a0fe6")
    .border_1()
    .border_color(isHovered ? withAlpha(roleCol, "88") : "#ffffff16")
    .cursor_pointer()
    .tooltip(
      [
        rawWorkerCallsign(w),
        roleShort,
        isBlockedReport ? "BLOCKED REPORT" : w.status,
        costText,
        touchedCount > 0 ? `${touchedCount}F` : null,
        w.taskPreview,
      ]
        .filter(Boolean)
        .join(" · "),
    )
    .on_hover((over, cx) => {
      const prev = deck.hoveredPodKey;
      const next = over ? key : prev === key ? null : prev;
      if (next !== prev) {
        deck.hoveredPodKey = next;
        cx.notify();
      }
    })
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => deck.openWorkerDossier(w, allWorkers, mainTouched))
    // Crisp 2px left role energy rail (without tinting the calm outer hairline)
    .child(
      div()
        .absolute()
        .left(0)
        .top(0)
        .bottom(0)
        .w(2)
        .bg(isHovered ? roleCol : withAlpha(roleCol, "88")),
    )
    .child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(8)
        .font_bold()
        .text_color(outcomeCol)
        .child(outcomeGlyph),
    )
    .child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(7)
        .font_bold()
        .text_color(roleCol)
        .child(roleShort),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .font_family(monoFont())
        .text_size(8)
        .text_color(isHovered ? pal.ink : "#9ea4b0")
        .truncate()
        .child(displayCallsign),
    )
    .when(touchedCount > 0, (el) =>
      el.child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(7)
          .text_color(t.accent)
          .child(`${touchedCount}F`),
      ),
    )
    .when(Boolean(costText), (el) =>
      el.child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(7)
          .text_color("#6c7380")
          .child(costText),
      ),
    )
    .child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(7)
        .text_color("#7d8592")
        .child(durationText),
    );
}

function renderInChamberSequencer(deck, workers, now, t, pal, mp) {
  const liveZoom = deck.seqLiveZoom !== false;
  const recentWorkers = selectSequencerWindow(workers, now, liveZoom);
  if (recentWorkers.length < 2) return null;
  const timeline = buildWorkerTimeline(recentWorkers, now);
  if (timeline.items.length < 2) return null;
  const items = [...timeline.items].reverse();
  const rawLaneLabels = formatSequencerLaneLabels(items, workers);
  const { prefix: seqPrefix, labels: strippedLaneLabels } = extractSwarmCommonPrefix(rawLaneLabels);

  const workerByKey = new Map();
  for (const w of recentWorkers) {
    const id = w.id || w.address || w.termName;
    if (id) workerByKey.set(`${id}-${w.startedAt}`, w);
  }

  const hasLive = items.some((it) => it.status === "working" || it.status === "blocked");
  const hasBlocked = items.some((it) => it.status === "blocked");
  const peakConcurrency = computeSequencerPeakConcurrency(items);
  const ruler = formatSequencerRuler(timeline.spanMs, hasLive);
  const headerAccent = hasBlocked ? t.blocked : hasLive ? t.working : pal.steel;
  const beamW = hasLive ? 26 : 20;

  return v_flex()
    .relative()
    .w_full()
    .px(7)
    .py(6)
    .gap(4)
    .child(
      h_flex()
        .w_full()
        .items_center()
        .gap(4)
        .child(
          div()
            .font_family(monoFont())
            .text_size(7.5)
            .font_bold()
            .text_color(headerAccent)
            .child(hasLive ? "SEQ // LIVE" : "SEQ // TRACE"),
        )
        .when(Boolean(seqPrefix), (el) =>
          el.child(
            div()
              .px(3)
              .bg("#ffffff0c")
              .font_family(monoFont())
              .text_size(7)
              .text_color("#98a0ad")
              .child(seqPrefix),
          ),
        )
        .child(div().flex_1())
        .when(hasLive && workers.length > recentWorkers.length || !liveZoom, (el) =>
          el.child(
            div()
              .id("deck-seq-zoom-toggle")
              .px(3.5)
              .py(0.5)
              .bg(liveZoom ? withAlpha(headerAccent, "22") : "#ffffff0c")
              .border_1()
              .border_color(liveZoom ? withAlpha(headerAccent, "66") : "#ffffff1c")
              .font_family(monoFont())
              .text_size(6.5)
              .font_bold()
              .text_color(liveZoom ? headerAccent : "#8b929e")
              .cursor_pointer()
              .tooltip("Toggle Live-Wave Zoom vs Full Session Timeline")
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => {
                cx.stop_propagation();
                deck.seqLiveZoom = !liveZoom;
                cx.notify();
              })
              .child(liveZoom ? "WAVE" : "ALL"),
          ),
        )
        .child(
          div()
            .px(3.5)
            .bg(peakConcurrency >= 2 ? withAlpha(headerAccent, "1c") : "#ffffff0c")
            .border_1()
            .border_color(peakConcurrency >= 2 ? withAlpha(headerAccent, "66") : "#ffffff18")
            .font_family(monoFont())
            .text_size(7.5)
            .font_bold()
            .text_color(peakConcurrency >= 2 ? headerAccent : t.muted)
            .child(`×${peakConcurrency}`),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(7.5)
            .font_bold()
            .text_color("#8b929e")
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
            .left(66)
            .right(32)
            .overflow_hidden()
            .on_size_change((sz, cx) => {
              const w = toLayoutPx(sz.width);
              if (Math.abs((deck.seqTrackWidth ?? 0) - w) >= 4) {
                deck.seqTrackWidth = w;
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
                  .bg(withAlpha(t.border, pct === 50 ? "48" : "24"));
                return pct === 100
                  ? tick.right(0)
                  : pct === 0
                    ? tick.left(0)
                    : tick.left(`${pct}%`);
              }),
            )
            .when(hasLive, (el) =>
              el.child(
                div()
                  .absolute()
                  .top(0)
                  .bottom(0)
                  .right(0)
                  .w(1.5)
                  .bg(headerAccent),
              ),
            )
            .when(mp.ambient && Boolean(deck.seqTrackWidth) && deck.seqTrackWidth > 44, (el) => {
              const beamPeak = withAlpha(hasLive ? headerAccent : t.accent, hasLive ? "20" : "10");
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
                    to: Math.round(deck.seqTrackWidth),
                    period: hasLive ? 2800 : 5400,
                    easing: "linear",
                  }),
              );
            }),
        )
        .children(
          items.map((item, idx) => {
            const laneKey = `${item.id || "w"}-${item.startedAt}-${idx}`;
            const roleCol = resolveRoleColor(item.role, t, pal);
            const isLive = item.status === "working" || item.status === "blocked";
            const isHovered = deck.hoveredSeqId === laneKey;
            const workerObj = workerByKey.get(`${item.id}-${item.startedAt}`) ?? null;
            const barCol =
              item.status === "working"
                ? t.working
                : item.status === "blocked"
                  ? t.blocked
                  : item.status === "error"
                    ? t.ansi1
                    : item.status === "skipped"
                      ? pal.steel
                      : item.status === "timeout" || item.status === "aborted"
                        ? t.ansi3
                        : roleCol;
            const shortLabel = strippedLaneLabels[idx] || rawLaneLabels[idx] || resolveRoleShortCode(item.role);
            const phaseHistory = workerObj?.phaseHistory ?? workerObj?.cockpit?.phaseHistory ?? null;
            const phaseSegs = buildSequencerPhaseSegments(
              phaseHistory,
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
              deck.seqTrackWidth,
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
                  .right(0)
                  .w(isLive ? 2 : 1.5)
                  .bg(isLive ? pal.ink : withAlpha(pal.ink, "77")),
              );

            if (barGeom) {
              bar.left(barGeom.left).w(barGeom.width);
            } else {
              bar.left(`${item.leftPct.toFixed(1)}%`).w(`${item.widthPct.toFixed(1)}%`);
            }

            return h_flex()
              .id(`deck-tl-${laneKey}`)
              .relative()
              .w_full()
              .h(14)
              .items_center()
              .cursor_pointer()
              .when(isHovered, (el) => el.bg(withAlpha(barCol, "12")))
              .on_hover((hovered, cx) => {
                const prev = deck.hoveredSeqId;
                const next = hovered ? laneKey : prev === laneKey ? null : prev;
                if (next !== prev) {
                  deck.hoveredSeqId = next;
                  if (workerObj) {
                    deck.hoveredPodKey = hovered ? workerPodKey(workerObj) : null;
                  }
                  cx.notify();
                }
              })
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => {
                if (workerObj) {
                  deck.openWorkerDossier(workerObj, workers, deck.currentTelemetry()?.touched ?? null);
                  cx.notify();
                }
              })
              .child(
                div()
                  .w(62)
                  .mr(4)
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(7.5)
                  .font_bold()
                  .text_color(isHovered ? pal.ink : roleCol)
                  .truncate()
                  .child(shortLabel.toUpperCase()),
              )
              .child(
                div()
                  .relative()
                  .flex_1()
                  .h(7)
                  .bg("#05060ae6")
                  .border_1()
                  .border_color(isHovered ? withAlpha(barCol, "77") : "#ffffff16")
                  .overflow_hidden()
                  .child(bar),
              )
              .child(
                div()
                  .w(28)
                  .ml(4)
                  .flex_none()
                  .flex()
                  .justify_end()
                  .font_family(monoFont())
                  .text_size(7.5)
                  .font_bold()
                  .text_color(isHovered || isLive ? pal.ink : "#7d8592")
                  .child(formatDuration(item.durationMs)),
              );
          }),
        ),
    )
    .child(
      h_flex()
        .w_full()
        .pl(66)
        .pr(32)
        .items_center()
        .child(div().font_family(monoFont()).text_size(7).text_color("#5c6370").child(ruler.start))
        .child(div().flex_1())
        .child(div().font_family(monoFont()).text_size(7).text_color("#5c6370").child(ruler.mid))
        .child(div().flex_1())
        .child(
          div()
            .font_family(monoFont())
            .text_size(7)
            .font_bold()
            .text_color(hasLive ? headerAccent : "#5c6370")
            .child(ruler.end),
        ),
    );
}

/**
 * Render the twin smoked-obsidian optical chamber `HARNESS // BAY` matching `CORE // REACTOR`.
 */
export function renderHarnessOpticalBay({
  deck,
  tel,
  workers,
  liveWorkers,
  settledWorkers,
  resolvedWorkerCounts,
  harnessWingOpen,
  harnessAutoActive,
  now,
  t,
}) {
  const pal = deckPalette(t);
  const mp = deck._mp ?? motionPolicy(shared("pi-deck.motion"));
  const canPaint = Boolean(globalThis.window?.paint_path);

  const wingBlocked = resolvedWorkerCounts.blocked > 0;
  const wingLive = resolvedWorkerCounts.live > 0;
  const chamberAccent = wingBlocked
    ? t.blocked
    : wingLive
      ? t.working
      : resolvedWorkerCounts.settled > 0
        ? t.accent
        : pal.cool;
  const cornerCol = withAlpha(chamberAccent, wingLive ? "aa" : "58");

  const wingStatusText = wingBlocked
    ? `${resolvedWorkerCounts.blocked} ALERT`
    : wingLive
      ? `${resolvedWorkerCounts.live} LIVE`
      : resolvedWorkerCounts.settled > 0
        ? `${resolvedWorkerCounts.settled} DONE`
        : "READY";

  const quickRoles = Array.isArray(tel?.configuredRoles)
    ? tel.configuredRoles.slice(0, (deck.cockpitWidth ?? deck.panelWidth ?? 280) < 255 ? 3 : 4)
    : [];

  const canShowSeq = workers.length >= 2;
  const viewMode = canShowSeq && deck.harnessViewMode === "seq" ? "seq" : "pods";

  const blockedWorkers = harnessWingOpen ? liveWorkers.filter((w) => w.status === "blocked") : [];
  const swarmSummary = summarizeSwarmActivity(liveWorkers);
  const hasLiveInproc = swarmSummary.inprocCount > 0;

  const cleanableAddrs = harnessWingOpen
    ? [
        ...new Set(
          settledWorkers
            .filter(
              (w) =>
                w.isLive &&
                !w.writable &&
                !isInprocWorker(w) &&
                typeof w.address === "string" &&
                w.address,
            )
            .map((w) => w.address),
        ),
      ]
    : [];

  // Smart common-prefix extraction for live pods (and settled docked chips)
  const rawLiveNames = liveWorkers.map((w) => rawWorkerCallsign(w));
  const { prefix: livePrefix, labels: liveStripped } = extractSwarmCommonPrefix(rawLiveNames);
  const liveCallsignMap = new Map();
  liveWorkers.forEach((w, idx) => {
    liveCallsignMap.set(workerPodKey(w, idx), liveStripped[idx] || rawLiveNames[idx]);
  });

  const chamberWidth = Math.max(180, (deck.cockpitWidth ?? deck.panelWidth ?? 280) - 24);
  const podCols = computeHarnessPodGridColumns(liveWorkers.length, chamberWidth);
  const dagStages = partitionHarnessDagStages(liveWorkers);

  // Resolve hovered worker for Target Lock Loupe
  const hoveredWorker = deck.hoveredPodKey
    ? workers.find((w, idx) => workerPodKey(w, idx) === deck.hoveredPodKey) ?? null
    : null;

  // Compute total archived cost for the archive seam
  const settledTotalCost = settledWorkers.reduce(
    (sum, w) => sum + (typeof w.subCost === "number" && Number.isFinite(w.subCost) ? w.subCost : 0),
    0,
  );

  // Mode toggle pill helper (razor-sharp military stencil labels matching CORE // REACTOR)
  const modePill = (modeKey, label, tip) => {
    const active = viewMode === modeKey;
    return div()
      .id(`deck-harness-mode-${modeKey}`)
      .h(14)
      .px(4)
      .bg(active ? withAlpha(chamberAccent, "28") : "#08090de0")
      .border_1()
      .border_color(active ? withAlpha(chamberAccent, "88") : "#ffffff18")
      .font_family(monoFont())
      .text_size(6.5)
      .font_bold()
      .text_color(active ? pal.ink : "#6d7482")
      .flex()
      .items_center()
      .cursor_pointer()
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        deck.harnessViewMode = modeKey;
        cx.notify();
      })
      .child(label);
  };

  return v_flex()
    .id("deck-harness-visor")
    .relative()
    .w_full()
    .overflow_hidden()
    // Single continuous chamfered smoked-obsidian optical chassis (exact twin of CORE // REACTOR)
    .child(
      renderSmokedVisorWell({
        cutX: 3.2,
        cutY: 4.4,
        fillFrom: "#050508f2",
        fillTo: "#090b10ea",
        borderCol: withAlpha(chamberAccent, wingLive ? "78" : "48"),
        accentCol: withAlpha(chamberAccent, "bb"),
      }),
    )
    .child(div().absolute().top(0).left(0).size(6).border_t(1.2).border_l(1.2).border_color(cornerCol))
    .child(div().absolute().bottom(0).right(0).size(6).border_b(1.2).border_r(1.2).border_color(cornerCol))
    // Subtle optical diagonal micro-hatch
    .child(renderSlashOverlay(wingBlocked ? withAlpha(t.blocked, "0c") : "#ffffff04", 1.0, 11))
    // ── BROW BEZEL (21px, exact twin of CORE // REACTOR) ──────────────────
    .child(
      h_flex()
        .id("deck-harness-header")
        .relative()
        .w_full()
        .h(21)
        .pl(9)
        .pr(10)
        .items_center()
        .justify_between()
        .gap(4)
        .child(div().absolute().bottom(0).left(2).right(2).h(1).bg("#ffffff0e"))
        .child(
          h_flex()
            .id("deck-harness-toggle")
            .flex_1()
            .min_w(0)
            .h_full()
            .items_center()
            .gap(4)
            .cursor_pointer()
            .tooltip(harnessWingOpen ? "Collapse Harness bay" : "Expand Harness bay")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => deck.toggleHarnessWing(harnessAutoActive, cx))
            .child(
              renderIndexTag({
                label: "HARNESS // BAY",
                pipCol: chamberAccent,
                textCol: "#cfc9be",
                size: 8,
              }),
            )
            .child(
              div()
                .flex_none()
                .font_family(monoFont())
                .text_size(7.5)
                .text_color("#727987")
                .child(harnessWingOpen ? "▾" : "▸"),
            )
            .when(resolvedWorkerCounts.total > 0, (el) =>
              el.child(
                div()
                  .flex_none()
                  .px(3)
                  .bg("#0a0b0fd8")
                  .border_1()
                  .border_color("#ffffff16")
                  .font_family(monoFont())
                  .text_size(7)
                  .font_bold()
                  .text_color("#98a0ad")
                  .child(String(resolvedWorkerCounts.total)),
              ),
            ),
        )
        // Collapsed quick-dispatch chips
        .when(!harnessWingOpen && quickRoles.length > 0, (hdr) =>
          hdr.child(
            h_flex()
              .flex_none()
              .gap(2.5)
              .items_center()
              .children(
                quickRoles.map((rItem) => {
                  const roleId =
                    typeof rItem === "string" ? rItem : rItem?.roleId || rItem?.id || "";
                  return h_flex()
                    .id(`deck-quick-role-${roleId}`)
                    .h(14)
                    .px(3.5)
                    .items_center()
                    .bg("#090b10d8")
                    .border_1()
                    .border_color("#ffffff18")
                    .font_family(monoFont())
                    .text_size(7)
                    .font_bold()
                    .text_color("#98a0ad")
                    .hover((s) =>
                      s
                        .bg(withAlpha(t.accent, "24"))
                        .border_color(withAlpha(t.accent, "88"))
                        .text_color(pal.ink),
                    )
                    .cursor_pointer()
                    .tooltip(`Quick dispatch to ${roleId}`)
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      deck.openRoleDispatchModal(roleId, deck.targetId);
                      cx.notify();
                    })
                    .child(`+${resolveRoleShortCode(roleId)}`);
                }),
              ),
          ),
        )
        // Expanded right controls: [PODS | SEQ] + Abort Swarm (inproc) + Status
        .when(harnessWingOpen || quickRoles.length === 0, (hdr) =>
          hdr.child(
            h_flex()
              .flex_none()
              .items_center()
              .gap(3.5)
              .when(harnessWingOpen && canShowSeq, (el) =>
                el.child(
                  h_flex()
                    .gap(1.5)
                    .items_center()
                    .child(modePill("pods", "BAY", "Tactical Armor Pod Matrix"))
                    .child(modePill("seq", "SEQ", "Chrono Sequencer Oscilloscope")),
                ),
              )
              .when(harnessWingOpen && hasLiveInproc, (el) =>
                el.child(
                  div()
                    .id("deck-harness-abort-swarm")
                    .h(14)
                    .px(3.5)
                    .bg(withAlpha(t.ansi1, "20"))
                    .border_1()
                    .border_color(withAlpha(t.ansi1, "77"))
                    .font_family(monoFont())
                    .text_size(7.5)
                    .font_bold()
                    .text_color(t.ansi1)
                    .flex()
                    .items_center()
                    .cursor_pointer()
                    .tooltip("Soft-abort active inproc swarm (abort_turn)")
                    .hover((s) => s.bg(withAlpha(t.ansi1, "38")).border_color(t.ansi1))
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      deck.abortMainTurn(cx);
                    })
                    .child("◼"),
                ),
              )
              .child(
                h_flex()
                  .flex_none()
                  .items_center()
                  .gap(2.5)
                  .child(
                    div()
                      .size(3.5)
                      .bg(chamberAccent)
                      .when(wingLive && mp.ambient, (d) =>
                        d.loop("opacity", {
                          from: 0.3,
                          to: 1.0,
                          period: wingBlocked ? 700 : 1050,
                          easing: "ease-in-out",
                        }),
                      ),
                  )
                  .child(
                    div()
                      .font_family(monoFont())
                      .text_size(7.5)
                      .font_bold()
                      .text_color(chamberAccent)
                      .child(wingStatusText),
                  ),
              ),
          ),
        ),
    )
    // ── EXPANDED OPTICAL BAY INTERIOR ─────────────────────────────────────
    .when(harnessWingOpen, (body) =>
      body
        // Recessed Role Trigger Strip
        .when(Boolean(tel?.configuredRoles?.length), (el) =>
          el.child(renderRolesTriggerStrip(deck, tel.configuredRoles, workers, t, pal, mp)),
        )
        // Blocked Alert Intercept Strip
        .when(blockedWorkers.length > 0, (el) =>
          el.child(renderBlockedInterceptStrip(deck, blockedWorkers, now, t, mp)),
        )
        // View Mode: PODS
        .when(viewMode === "pods", (el) =>
          el
            // Live Swarm Matrix
            .when(liveWorkers.length > 0, (grp) =>
              grp.child(
                v_flex()
                  .relative()
                  .w_full()
                  .px(7)
                  .py(6)
                  .gap(4.5)
                  // Sortie Common-Prefix Micro-Header (when prefix detected or overlay active)
                  .when(Boolean(livePrefix || swarmSummary.overlayCount > 0), (sub) =>
                    sub.child(
                      h_flex()
                        .w_full()
                        .items_center()
                        .justify_between()
                        .gap(4)
                        .child(
                          h_flex()
                            .min_w(0)
                            .items_center()
                            .gap(3.5)
                            .child(
                              div()
                                .font_family(monoFont())
                                .text_size(7)
                                .font_bold()
                                .text_color(livePrefix ? pal.cool : "#727987")
                                .truncate()
                                .child(
                                  livePrefix
                                    ? `SORTIE // ${livePrefix}`
                                    : `SWARM // ${liveWorkers.length} UNITS`,
                                ),
                            )
                            .when(swarmSummary.overlayCount > 0, (ov) =>
                              ov.child(
                                div()
                                  .px(3)
                                  .bg(withAlpha(t.accent, "20"))
                                  .font_family(monoFont())
                                  .text_size(6.5)
                                  .font_bold()
                                  .text_color(t.accent)
                                  .child(`CoW OVL ×${swarmSummary.overlayCount}`),
                              ),
                            ),
                        )
                        .when(Boolean(swarmSummary.toolMix), (sub2) =>
                          sub2.child(
                            div()
                              .flex_none()
                              .font_family(monoFont())
                              .text_size(6.5)
                              .text_color("#6d7482")
                              .child(swarmSummary.toolMix),
                          ),
                        ),
                    ),
                  )
                  // Either DAG Staged Grid or Flat Parallel Grid
                  .when(Boolean(dagStages), (sub) =>
                    sub.children(
                      dagStages.map((stg, stgIdx) =>
                        v_flex()
                          .w_full()
                          .gap(3.5)
                          .child(
                            h_flex()
                              .w_full()
                              .items_center()
                              .gap(4)
                              .when(stgIdx > 0, (r) => r.pt(1.5))
                              .child(
                                div()
                                  .flex_none()
                                  .font_family(monoFont())
                                  .text_size(6.5)
                                  .font_bold()
                                  .text_color(
                                    stg.anyVerifying
                                      ? (t.ansi3 ?? t.working)
                                      : stg.allQueued
                                        ? "#6d7482"
                                        : pal.cool,
                                  )
                                  .child(stg.label),
                              )
                              .child(div().flex_1().h(1).bg("#ffffff10")),
                          )
                          .child(
                            renderPodGridRows({
                              deck,
                              stageWorkers: stg.workers,
                              callsignMap: liveCallsignMap,
                              cols: computeHarnessPodGridColumns(stg.workers.length, chamberWidth),
                              configuredRoles: tel?.configuredRoles,
                              allWorkers: workers,
                              mainTouched: tel?.touched ?? null,
                              now,
                              t,
                              pal,
                              mp,
                              canPaint,
                              showEmptySlot: false,
                            }),
                          ),
                      ),
                    ),
                  )
                  .when(!dagStages, (sub) =>
                    sub.child(
                      renderPodGridRows({
                        deck,
                        stageWorkers: liveWorkers,
                        callsignMap: liveCallsignMap,
                        cols: podCols,
                        configuredRoles: tel?.configuredRoles,
                        allWorkers: workers,
                        mainTouched: tel?.touched ?? null,
                        now,
                        t,
                        pal,
                        mp,
                        canPaint,
                        showEmptySlot: true,
                      }),
                    ),
                  )
                  // Live Verify / Auto-Repair Pulse Gate
                  .when(swarmSummary.verifyingCount > 0, (sub) =>
                    sub.child(
                      h_flex()
                        .w_full()
                        .px(6)
                        .py(3)
                        .gap(5)
                        .items_center()
                        .bg(withAlpha(t.ansi3 ?? t.working, "16"))
                        .border_1()
                        .border_color(withAlpha(t.ansi3 ?? t.working, "66"))
                        .child(
                          renderHardwareRelayArray({
                            color: t.ansi3 ?? t.working,
                            phaseKey: "tool",
                            cells: 4,
                            motionAllowed: mp.frames,
                            size: 7.5,
                          }),
                        )
                        .child(
                          div()
                            .flex_1()
                            .min_w(0)
                            .font_family(monoFont())
                            .text_size(7.5)
                            .font_bold()
                            .text_color(t.ansi3 ?? t.working)
                            .truncate()
                            .child(
                              `VERIFY GATE // ${swarmSummary.verifyStatus || "RECONCILING OVERLAY & VERIFYING"}`,
                            ),
                        ),
                    ),
                  ),
              ),
            )
            // When LIVE === 0 but settled workers exist: unified DOCKED hangar (zero duplication!)
            .when(liveWorkers.length === 0 && settledWorkers.length > 0, (grp) => {
              const DOCKED_PREVIEW_LIMIT = 4;
              const visibleDocked = deck.archiveShowAll
                ? settledWorkers
                : settledWorkers.slice(0, DOCKED_PREVIEW_LIMIT);
              const hiddenDockedCount = Math.max(0, settledWorkers.length - visibleDocked.length);
              const rawDockedNames = visibleDocked.map((w) => rawWorkerCallsign(w));
              const { labels: dockedStripped } = extractSwarmCommonPrefix(rawDockedNames);
              const dockedRows = [];
              for (let i = 0; i < visibleDocked.length; i += 2) {
                dockedRows.push(visibleDocked.slice(i, i + 2));
              }
              return grp.child(
                v_flex()
                  .relative()
                  .w_full()
                  .px(7)
                  .py(5.5)
                  .gap(3.5)
                  .child(
                    h_flex()
                      .w_full()
                      .items_center()
                      .gap(4)
                      .child(
                        div()
                          .font_family(monoFont())
                          .text_size(6.5)
                          .font_bold()
                          .text_color("#727987")
                          .child(
                            deck.archiveShowAll
                              ? `DOCKED // ALL ${visibleDocked.length}`
                              : `DOCKED // RECENT ${visibleDocked.length}`,
                          ),
                      )
                      .when(settledTotalCost > 0, (c) =>
                        c.child(
                          div()
                            .font_family(monoFont())
                            .text_size(7)
                            .text_color("#68707d")
                            .child(formatCost(settledTotalCost)),
                        ),
                      )
                      .child(div().flex_1())
                      .when(cleanableAddrs.length > 0, (s) =>
                        s.child(
                          div()
                            .id("deck-harness-clean")
                            .h(14)
                            .px(4.5)
                            .bg(withAlpha(t.accent, "24"))
                            .border_1()
                            .border_color(withAlpha(t.accent, "88"))
                            .font_family(monoFont())
                            .text_size(7)
                            .font_bold()
                            .text_color(t.accent)
                            .flex()
                            .items_center()
                            .cursor_pointer()
                            .tooltip(`Purge ${cleanableAddrs.length} settled read-only pane(s)`)
                            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                            .on_click((_ev, cx) => {
                              cx.stop_propagation();
                              deck.cleanSettledWorkers(cleanableAddrs, cx);
                            })
                            .child(deck.cleaningWorkers ? "…" : `PURGE ${cleanableAddrs.length}`),
                        ),
                      )
                      .when(resolvedWorkerCounts.completed > 0, (s) =>
                        s.child(
                          div()
                            .font_family(monoFont())
                            .text_size(7)
                            .font_bold()
                            .text_color(t.ansi2)
                            .child(`✓${resolvedWorkerCounts.completed}`),
                        ),
                      )
                      .when(resolvedWorkerCounts.failed > 0, (s) =>
                        s.child(
                          div()
                            .font_family(monoFont())
                            .text_size(7)
                            .font_bold()
                            .text_color(t.ansi1)
                            .child(`✕${resolvedWorkerCounts.failed}`),
                        ),
                      ),
                  )
                  .children(
                    dockedRows.map((rowItems, rIdx) => {
                      const row = h_flex()
                        .w_full()
                        .gap(3.5)
                        .children(
                          rowItems.map((w, cIdx) =>
                            renderDockedChip({
                              deck,
                              w,
                              displayCallsign: dockedStripped[rIdx * 2 + cIdx] || rawWorkerCallsign(w),
                              allWorkers: workers,
                              mainTouched: tel?.touched ?? null,
                              t,
                              pal,
                            }),
                          ),
                        );
                      if (rowItems.length === 1 && visibleDocked.length > 1) {
                        row.child(div().flex_1().min_w(0));
                      }
                      return row;
                    }),
                  )
                  .when(settledWorkers.length > DOCKED_PREVIEW_LIMIT, (more) =>
                    more.child(
                      h_flex()
                        .id("deck-archive-toggle")
                        .w_full()
                        .h(16)
                        .items_center()
                        .justify_center()
                        .bg("#080a0fe0")
                        .border_1()
                        .border_color("#ffffff14")
                        .cursor_pointer()
                        .hover((s) => s.bg("#131720ee"))
                        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                        .on_click((_e, cx) => {
                          cx.stop_propagation();
                          deck.archiveShowAll = !deck.archiveShowAll;
                          cx.notify();
                        })
                        .child(
                          div()
                            .font_family(monoFont())
                            .text_size(7)
                            .font_bold()
                            .text_color("#7d8592")
                            .child(
                              deck.archiveShowAll
                                ? `▴ RECENT ${DOCKED_PREVIEW_LIMIT}`
                                : `▾ +${hiddenDockedCount} OLDER RUNS`,
                            ),
                        ),
                    ),
                  ),
              );
            }),
        )
        // View Mode: SEQ (In-Chamber Chrono Sequencer)
        .when(viewMode === "seq", (el) =>
          el.child(renderInChamberSequencer(deck, workers, now, t, pal, mp)),
        )
        // Overlay / P4 CL / Verify / Recovery Bundle Batch Metadata Strip
        .when(workers.length > 0, (el) => {
          const metaStrip = renderBatchMetaStrip(deck, workers, t, pal, mp);
          return metaStrip ? el.child(metaStrip) : el;
        })
        // Bottom Target Lock / Swarm Telemetry Loupe
        .when(workers.length > 0, (el) =>
          el.child(renderTargetLockLoupe(hoveredWorker, liveWorkers, swarmSummary, t, pal)),
        )
        // Compact Archive Seam (ONLY when liveWorkers > 0 and settledWorkers > 0 — zero duplication when idle!)
        .when(
          settledWorkers.length > 0 && liveWorkers.length > 0,
          (el) => {
            const ARCHIVE_PREVIEW_LIMIT = 4;
            const visibleSettled = deck.archiveShowAll
              ? settledWorkers
              : settledWorkers.slice(0, ARCHIVE_PREVIEW_LIMIT);
            const hiddenArchiveCount = Math.max(0, settledWorkers.length - visibleSettled.length);
            const rawSettledNames = visibleSettled.map((w) => rawWorkerCallsign(w));
            const { labels: settledStripped } = extractSwarmCommonPrefix(rawSettledNames);

            return el
              .child(
                h_flex()
                  .id("deck-harness-settled-header")
                  .relative()
                  .w_full()
                  .h(20)
                  .px(7)
                  .gap(4.5)
                  .items_center()
                  .bg("#06070be8")
                  .border_t(1)
                  .border_color("#ffffff12")
                  .cursor_pointer()
                  .hover((s) => s.bg("#0d1017ee"))
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click((_e, cx) => deck.toggleFold("harnessSettled", cx))
                  .child(
                    div()
                      .font_family(monoFont())
                      .text_size(7.5)
                      .font_bold()
                      .text_color("#727987")
                      .child(deck.folds.harnessSettled ? "▾" : "▸"),
                  )
                  .child(
                    div()
                      .font_family(monoFont())
                      .text_size(7.5)
                      .font_bold()
                      .text_color("#98a0ad")
                      .child("ARCHIVE"),
                  )
                  .child(
                    div()
                      .px(3)
                      .bg("#ffffff0c")
                      .font_family(monoFont())
                      .text_size(7)
                      .font_bold()
                      .text_color("#8b929e")
                      .child(String(resolvedWorkerCounts.settled)),
                  )
                  .when(settledTotalCost > 0, (sub) =>
                    sub.child(
                      div()
                        .font_family(monoFont())
                        .text_size(7)
                        .text_color("#68707d")
                        .child(formatCost(settledTotalCost)),
                    ),
                  )
                  .child(div().flex_1())
                  .when(cleanableAddrs.length > 0, (s) =>
                    s.child(
                      div()
                        .id("deck-harness-clean")
                        .h(14)
                        .px(4.5)
                        .bg(withAlpha(t.accent, "24"))
                        .border_1()
                        .border_color(withAlpha(t.accent, "88"))
                        .font_family(monoFont())
                        .text_size(7)
                        .font_bold()
                        .text_color(t.accent)
                        .flex()
                        .items_center()
                        .cursor_pointer()
                        .tooltip(`Purge ${cleanableAddrs.length} settled read-only pane(s)`)
                        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                        .on_click((_ev, cx) => {
                          cx.stop_propagation();
                          deck.cleanSettledWorkers(cleanableAddrs, cx);
                        })
                        .child(deck.cleaningWorkers ? "…" : `PURGE ${cleanableAddrs.length}`),
                    ),
                  )
                  .when(resolvedWorkerCounts.completed > 0, (s) =>
                    s.child(
                      div()
                        .font_family(monoFont())
                        .text_size(7.5)
                        .font_bold()
                        .text_color(t.ansi2)
                        .child(`✓${resolvedWorkerCounts.completed}`),
                    ),
                  )
                  .when(resolvedWorkerCounts.failed > 0, (s) =>
                    s.child(
                      div()
                        .font_family(monoFont())
                        .text_size(7.5)
                        .font_bold()
                        .text_color(t.ansi1)
                        .child(`✕${resolvedWorkerCounts.failed}`),
                    ),
                  ),
              )
              .when(deck.folds.harnessSettled, (list) => {
                const chipRows = [];
                for (let i = 0; i < visibleSettled.length; i += 2) {
                  chipRows.push(visibleSettled.slice(i, i + 2));
                }
                return list.child(
                  v_flex()
                    .w_full()
                    .px(7)
                    .py(4.5)
                    .gap(3)
                    .bg("#05060ae6")
                    .border_t(1)
                    .border_color("#ffffff0a")
                    .children(
                      chipRows.map((rowItems, rIdx) => {
                        const row = h_flex()
                          .w_full()
                          .gap(3)
                          .children(
                            rowItems.map((w, cIdx) =>
                              renderDockedChip({
                                deck,
                                w,
                                displayCallsign:
                                  settledStripped[rIdx * 2 + cIdx] || rawWorkerCallsign(w),
                                allWorkers: workers,
                                mainTouched: tel?.touched ?? null,
                                t,
                                pal,
                              }),
                            ),
                          );
                        if (rowItems.length === 1 && visibleSettled.length > 1) {
                          row.child(div().flex_1().min_w(0));
                        }
                        return row;
                      }),
                    )
                    .when(settledWorkers.length > ARCHIVE_PREVIEW_LIMIT, (grp) =>
                      grp.child(
                        h_flex()
                          .id("deck-archive-toggle")
                          .w_full()
                          .h(16)
                          .items_center()
                          .justify_center()
                          .bg("#090b10e0")
                          .border_1()
                          .border_color("#ffffff14")
                          .cursor_pointer()
                          .hover((s) => s.bg("#131720ee"))
                          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                          .on_click((_e, cx) => {
                            cx.stop_propagation();
                            deck.archiveShowAll = !deck.archiveShowAll;
                            cx.notify();
                          })
                          .child(
                            div()
                              .font_family(monoFont())
                              .text_size(7.5)
                              .text_color("#8b929e")
                              .child(
                                deck.archiveShowAll
                                  ? `▴ RECENT ${ARCHIVE_PREVIEW_LIMIT}`
                                  : `▾ +${hiddenArchiveCount} OLDER`,
                              ),
                          ),
                      ),
                    ),
                );
              });
          },
        ),
    );
}
