import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, shared } from "herdr";
import {
  withAlpha,
  monoFont,
  deckPalette,
  renderBulkheadLabelRow,
  toLayoutPx,
} from "./chrome_primitives.js";
import {
  renderKeycap,
  renderObsidianLightKey,
  renderAnnunciatorPlate,
  renderTactilePushKey,
} from "./lens_primitives.js";
import {
  roleVisual,
  isInprocWorker,
  isQueuedWorker,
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
  partitionHarnessDagStages,
  summarizeSwarmActivity,
  selectSequencerWindow,
} from "./deck_model.js";
import { contextBarColor } from "./avionics_viz.js";
import { renderOrdnanceSwitchKey } from "./mecha_shapes.js";

function canPulseMotion(mp) {
  return Boolean(mp?.pulse ?? (mp?.ambient || mp?.enabled));
}

function resolveRoleColor(roleId, t, pal) {
  const norm = String(roleId ?? "").trim().toLowerCase();
  if (norm === "scout") return "#84aca0";
  if (norm === "implementer" || norm === "impl") return t.accent || "#e35d3c";
  if (norm === "reviewer" || norm === "review" || norm === "rev") return "#cbd5e1";
  return t.accent || "#e35d3c";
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
  if (tone === "blocked") return "#c95956";
  if (tone === "warning") return t.working || "#e08b58";
  if (tone === "accent") return t.accent || "#e35d3c";
  if (tone === "cool") return "#84aca0";
  if (tone === "steel") return pal.steel;
  return t.working || "#e08b58";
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

function clampText(raw, maxLen = 220) {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function renderMetricPill(label, col, bgCol = "#040406") {
  return div()
    .flex_none()
    .px(4)
    .py(1)
    .bg(bgCol)
    .border_1()
    .border_color(withAlpha(col, "88"))
    .font_family(monoFont())
    .text_size(8)
    .font_bold()
    .line_height(1.1)
    .text_color(col)
    .child(String(label ?? ""));
}

/**
 * Unified Floating Worker Optical Lens (replaces native tooltips & LOCK // strip).
 */
function renderWorkerOpticalLens({
  deck,
  w,
  allWorkers,
  mainTouched,
  now,
  t,
  pal,
}) {
  const roleCol = resolveRoleColor(w.role, t, pal);
  const roleShort = resolveRoleShortCode(w.role);
  const isInproc = isInprocWorker(w);
  const isOverlay = w.isolation === "overlay";
  const isLive = Boolean(w.status === "working" || w.status === "blocked" || w.dagState === "queued" || w.dagState === "verifying");
  const isBlocked = w.status === "blocked";
  const isQueued = w.dagState === "queued";
  const isBlockedReport = w.reportStatus === "blocked";
  const isSkipped = w.status === "skipped";
  const isOk = !isLive && (w.status === "completed" || w.status === "done") && !isBlockedReport;

  const modeTag = isInproc ? (isOverlay ? "INPROC · OVL" : "INPROC") : "PTY";
  const statusLabel = isBlocked
    ? "BLOCKED"
    : isQueued
      ? "QUEUED"
      : w.dagState === "verifying"
        ? "VERIFYING"
        : isLive
          ? "LIVE"
          : isBlockedReport
            ? "BLK RPT"
            : isOk
              ? "DONE"
              : isSkipped
                ? "SKIPPED"
                : String(w.status || "FAILED").toUpperCase();

  const statusCol = isBlocked || isBlockedReport
    ? "#c95956"
    : isQueued
      ? "#949ba8"
      : isLive
        ? t.working || "#e08b58"
        : isOk
          ? "#84aca0"
          : isSkipped
            ? "#9499a3"
            : "#c95956";

  const elapsedMs =
    typeof w.durationMs === "number"
      ? w.durationMs
      : Math.max(0, now - (w.startedAt ?? now));
  const durLabel =
    isQueued
      ? "WAIT"
      : w.status === "timeout"
        ? "T/O"
        : w.status === "aborted"
          ? "ABT"
          : isSkipped
            ? "SKIP"
            : formatDuration(elapsedMs);

  const toolBadge = isLive && !isQueued ? formatPodToolBadge(w) : null;
  const ctxPct =
    typeof w.subContextPercent === "number" && Number.isFinite(w.subContextPercent)
      ? Math.max(0, Math.min(100, w.subContextPercent))
      : null;
  const ctxCol = t[computeContextTone(ctxPct)] ?? contextBarColor(ctxPct, t);
  const tps = w.cockpit?.tokPerSec ?? w.usage?.tokPerSec;
  const costText = formatCost(w.subCost);
  const touchedCount = w.subTouchedTotals?.files ?? w.modifiedFilesCount ?? 0;

  const primaryDetail = isQueued
    ? w.taskPreview || "Waiting for upstream stage"
    : isLive
      ? toolBadge?.target
        ? `${toolBadge.verb} ${toolBadge.target}`
        : w.taskPreview || toolBadge?.verb || ""
      : w.skipReason || w.error || w.taskPreview || "";

  const secondaryDetail = isQueued
    ? Array.isArray(w.dependsOn) && w.dependsOn.length > 0
      ? `WAIT ◀ ${w.dependsOn.join(", ")}`
      : ""
    : isLive && toolBadge?.target && w.taskPreview
      ? clampText(w.taskPreview, 180)
      : "";

  const bodyItems = [];
  if (primaryDetail) {
    bodyItems.push(
      div()
        .w_full()
        .min_w(0)
        .text_size(9.5)
        .line_height(1.3)
        .text_color(isLive ? "#d8d6cf" : "#c4c1b8")
        .child(clampText(primaryDetail, 220)),
    );
  }
  if (secondaryDetail) {
    bodyItems.push(
      div()
        .w_full()
        .min_w(0)
        .text_size(8.5)
        .line_height(1.25)
        .text_color("#7e8592")
        .child(secondaryDetail),
    );
  }
  if (w.writable) {
    bodyItems.push(
      div()
        .font_family(monoFont())
        .text_size(8)
        .font_bold()
        .text_color("#84aca0")
        .child("RW WORKSPACE"),
    );
  }

  const metricPills = [];
  if (ctxPct !== null) metricPills.push(renderMetricPill(`CTX ${Math.round(ctxPct)}%`, ctxCol));
  if (typeof tps === "number" && tps > 0) metricPills.push(renderMetricPill(formatTokPerSec(tps), pal.cool));
  if (costText) metricPills.push(renderMetricPill(costText, "#d4d0c7"));
  if (touchedCount > 0) metricPills.push(renderMetricPill(`${touchedCount}F`, t.accent));
  if (w.turn > 0) metricPills.push(renderMetricPill(`T${w.turn}`, "#9aa1ae"));

  if (metricPills.length > 0) {
    bodyItems.push(
      h_flex()
        .w_full()
        .gap(3.5)
        .flex_wrap()
        .pt(2)
        .children(metricPills),
    );
  }

  const footerItems = [];
  if (isLive) {
    if (w.address && !isInproc) {
      footerItems.push(
        renderLensActionButton({
          id: `deck-lens-focus-${workerPodKey(w)}`,
          label: "FOCUS",
          accentCol: pal.cool,
          onClick: () => run("agent.focus", { terminal: w.address }),
          t,
          pal,
        }),
      );
    }
    footerItems.push(
      renderLensActionButton({
        id: `deck-lens-dossier-${workerPodKey(w)}`,
        label: "DOSSIER",
        accentCol: roleCol,
        primary: true,
        onClick: () => deck.openWorkerDossier(w, allWorkers, mainTouched),
        t,
        pal,
      }),
    );
    const canAbortInproc = isInproc && typeof deck?.abortWorkerTurn === "function" && (w.terminalId || w.address);
    const canKillPty = !isInproc && typeof deck?.killWorker === "function" && w.address;
    if (canAbortInproc || canKillPty) {
      footerItems.push(
        renderLensActionButton({
          id: `deck-lens-abort-${workerPodKey(w)}`,
          label: "ABORT ◼",
          danger: true,
          onClick: (_e, cx) => {
            if (canAbortInproc) {
              deck.abortWorkerTurn(w, cx);
            } else {
              deck.killWorker(w.address, cx);
            }
          },
          t,
          pal,
        }),
      );
    }
  } else {
    if (touchedCount > 0) {
      footerItems.push(
        renderLensActionButton({
          id: `deck-lens-files-${workerPodKey(w)}`,
          label: `FILES (${touchedCount})`,
          accentCol: t.accent,
          onClick: () => deck.openWorkerDossier(w, allWorkers, mainTouched),
          t,
          pal,
        }),
      );
    }
    footerItems.push(
      renderLensActionButton({
        id: `deck-lens-report-${workerPodKey(w)}`,
        label: "OPEN REPORT",
        accentCol: roleCol,
        primary: true,
        onClick: () => deck.openWorkerDossier(w, allWorkers, mainTouched),
        t,
        pal,
      }),
    );
  }

  return renderOpticalLensShell({
    width: 310,
    accentCol: isBlocked || isBlockedReport ? "#c95956" : isQueued ? "#7d8592" : isLive ? (t.working || "#e08b58") : roleCol,
    eyebrow: `${roleShort} // ${modeTag}`,
    title: rawWorkerCallsign(w),
    badge: h_flex()
      .flex_none()
      .items_center()
      .gap(4)
      .child(
        div()
          .px(4)
          .py(1)
          .bg("#040406")
          .border_1()
          .border_color(withAlpha(statusCol, "88"))
          .font_family(monoFont())
          .text_size(8)
          .font_bold()
          .line_height(1.1)
          .text_color(statusCol)
          .child(statusLabel),
      )
      .child(
        div()
          .font_family(monoFont())
          .text_size(8.5)
          .font_bold()
          .text_color("#9ea4b0")
          .child(durLabel),
      ),
    body: bodyItems,
    footer: footerItems,
    t,
    pal,
  });
}

/**
 * Row 1: Open Slanted Pylon Rack (`renderOrdnanceSwitchKey`).
 */
function renderRolesTriggerStrip(deck, configuredRoles, workers, t, pal, mp, chamberWidth = null) {
  if (!Array.isArray(configuredRoles) || configuredRoles.length === 0) return null;
  const validRoles = configuredRoles.filter((item) =>
    Boolean(typeof item === "string" ? item : item?.roleId || item?.id),
  );
  if (validRoles.length === 0) return null;

  const availableWidth =
    typeof chamberWidth === "number" && Number.isFinite(chamberWidth) && chamberWidth > 0
      ? chamberWidth
      : Math.max(160, (deck.cockpitWidth ?? deck.panelWidth ?? 280) - 36);
  const switchHeight = 54;

  const cols = computeRoleGridColumns(validRoles.length, availableWidth);
  const rows = [];
  for (let i = 0; i < validRoles.length; i += cols) {
    rows.push(validRoles.slice(i, i + cols));
  }
  const roleStats = summarizeRoleWorkers(validRoles, workers);

  const renderRoleKey = (roleItem) => {
    const isObj = roleItem && typeof roleItem === "object";
    const roleId = isObj ? roleItem.roleId || roleItem.id || "" : String(roleItem ?? "");
    const roleCol = resolveRoleColor(roleId, t, pal);
    const callsign = resolveRoleShortCode(roleId);
    const stats = roleStats[roleId] ?? { live: 0, working: 0, blocked: 0, queued: 0, settled: 0, total: 0 };
    const isHovered = deck.hoveredRoleId === roleId;
    const hasLive = stats.live > 0;
    const isBlocked = stats.blocked > 0;
    const activeCol = isBlocked ? t.blocked : stats.working > 0 ? t.working : stats.queued > 0 ? "#8a919e" : roleCol;

    const hintParts = [];
    if (isObj && roleItem.model) hintParts.push(String(roleItem.model));
    if (isObj && roleItem.writable) hintParts.push("RW");
    if (isObj && roleItem.permission) hintParts.push(String(roleItem.permission));

    const buildRoleLens = () =>
      renderOpticalLensShell({
        width: 260,
        accentCol: activeCol,
        eyebrow: "ROLE // DISPATCH",
        title: String(roleId).toUpperCase(),
        badge: isBlocked
          ? `!${stats.blocked} BLK`
          : hasLive
            ? (stats.queued > 0 ? `${stats.live} LIVE · +${stats.queued}Q` : `${stats.live} LIVE`)
            : stats.queued > 0
              ? `${stats.queued} QUE`
              : "READY",
        t,
        pal,
        body: [
          h_flex()
            .w_full()
            .gap(4)
            .flex_wrap()
            .child(renderMetricPill(`LIVE ${stats.live}`, hasLive ? activeCol : "#767e8c"))
            .when(stats.queued > 0, (el) =>
              el.child(renderMetricPill(`QUE ${stats.queued}`, "#949ba8")),
            )
            .child(renderMetricPill(`DONE ${stats.settled}`, stats.settled > 0 ? pal.cool : "#767e8c"))
            .when(stats.blocked > 0, (el) =>
              el.child(renderMetricPill(`BLK ${stats.blocked}`, t.blocked)),
            ),
          hintParts.length > 0
            ? div()
                .font_family(monoFont())
                .text_size(8.5)
                .text_color("#9ea4b0")
                .child(hintParts.join(" · "))
            : null,
          isObj && roleItem.description
            ? div()
                .text_size(8.5)
                .line_height(1.25)
                .text_color("#7d8592")
                .child(clampText(roleItem.description, 160))
            : null,
        ],
        footer: renderLensActionButton({
          id: `deck-role-lens-btn-${roleId}`,
          label: "DISPATCH ▸",
          accentCol: roleCol,
          primary: true,
          onClick: (_e, cx) => {
            deck.openRoleDispatchModal(roleId, deck.targetId);
            cx?.notify();
          },
          t,
          pal,
        }),
      });

    const switchKey = renderOrdnanceSwitchKey({
      id: `deck-role-bay-${roleId}`,
      code: callsign,
      liveCount: stats.live,
      queuedCount: stats.queued,
      blockedCount: stats.blocked,
      settledCount: stats.settled,
      accentCol: roleCol,
      blockedCol: "#c95956",
      hovered: isHovered,
      height: switchHeight,
      mp,
      onMouseDown: (_e, cx) => cx.stop_propagation(),
      onClick: (_e, cx) => {
        deck.openRoleDispatchModal(roleId, deck.targetId);
        cx.notify();
      },
      onHover: (hovered, cx) => {
        const prev = deck.hoveredRoleId;
        const next = hovered ? roleId : prev === roleId ? null : prev;
        if (next !== prev) {
          deck.hoveredRoleId = next;
          cx.notify();
        }
      },
    });

    return div()
      .flex_1()
      .min_w(0)
      .child(switchKey);
  };

  return v_flex()
    .w_full()
    .gap(0)
    .children(
      rows.map((rowItems, rowIdx) => {
        const padCount = validRoles.length > cols ? Math.max(0, cols - rowItems.length) : 0;
        const rowChildren = [];
        rowItems.forEach((item, idx) => {
          if (idx > 0) {
            rowChildren.push(div().w(1).h(28).flex_none().bg("#1d1d20"));
          }
          rowChildren.push(renderRoleKey(item));
        });
        for (let p = 0; p < padCount; p++) {
          rowChildren.push(div().w(1).h(28).flex_none().bg("#1d1d20"));
          rowChildren.push(div().flex_1().min_w(0));
        }
        return h_flex()
          .w_full()
          .items_center()
          .gap(0)
          .when(rowIdx === 0, (r) => r.border_t(1))
          .border_b(1)
          .border_color("#1d1d20")
          .bg("#040406")
          .children(rowChildren);
      }),
    );
}

/**
 * Backlit annunciator alert strip — rendered ONLY when `blockedWorkers.length > 0`.
 */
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
      ? `${blockedWorkers.length} BLOCKED · ${rv.short.toUpperCase()}`
      : `${rv.short.toUpperCase()} [${w.title || w.termName}] BLOCKED`;

  return renderAnnunciatorPlate({
    id: `deck-blocked-banner-${w.address || w.id}`,
    lit: true,
    fullWidth: true,
    height: 26,
    color: t.working || "#e59b42",
    striped: true,
    pulse: mp?.ambient
      ? { from: 0.2, to: 0.8, period: 740, easing: "ease-in-out" }
      : null,
    label,
    rightText: formatDuration(elapsedMs),
    cursor: true,
    onMouseDown: (_e, cx) => cx.stop_propagation(),
    onClick: () => {
      if (isInprocWorker(w)) {
        deck.openWorkerDossier(w);
      } else if (w.address) {
        run("agent.focus", { terminal: w.address });
      }
    },
  });
}

/**
 * Clean matte 30px live worker card with 2px top backlit role/status bar.
 */
function renderLiveArmorKeycap({
  deck,
  w,
  displayCallsign,
  allWorkers,
  mainTouched,
  now,
  t,
  pal,
  mp,
}) {
  const key = workerPodKey(w);
  const roleCol = resolveRoleColor(w.role, t, pal);
  const roleShort = resolveRoleShortCode(w.role);
  const isBlocked = w.status === "blocked";
  const isQueued = w.dagState === "queued";
  const isVerifying = w.dagState === "verifying";

  const elapsedMs =
    typeof w.durationMs === "number"
      ? w.durationMs
      : Math.max(0, now - (w.startedAt ?? now));
  const ctxPct =
    typeof w.subContextPercent === "number" && Number.isFinite(w.subContextPercent)
      ? Math.max(0, Math.min(100, w.subContextPercent))
      : null;
  const ctxCol = t[computeContextTone(ctxPct)] ?? contextBarColor(ctxPct, t);
  const toolBadge = formatPodToolBadge(w);
  const toolCol = resolveToolToneColor(toolBadge.tone, t, pal);
  const topBarCol = isBlocked
    ? "#c95956"
    : isVerifying
      ? (t.working || "#e08b58")
      : isQueued
        ? pal.steel
        : (t.working || "#e08b58");
  const statusText = isQueued ? "QUE" : isVerifying ? "VFY" : formatDuration(elapsedMs);
  const statusCol = isBlocked
    ? "#c95956"
    : isVerifying
      ? (t.working || "#e08b58")
      : isQueued
        ? "#8a919e"
        : (t.working || "#e08b58");

  const depHint =
    isQueued && Array.isArray(w.dependsOn) && w.dependsOn.length > 0 && displayCallsign.length <= 16
      ? `◀ ${String(w.dependsOn[0]).toUpperCase().slice(0, 10)}${w.dependsOn.length > 1 ? `+${w.dependsOn.length - 1}` : ""}`
      : null;

  const buildLens = () =>
    renderWorkerOpticalLens({
      deck,
      w,
      allWorkers,
      mainTouched,
      now,
      t,
      pal,
    });

  const pod = h_flex()
    .id(`deck-worker-${key}`)
    .relative()
    .w_full()
    .h(38)
    .px(10)
    .gap(7)
    .items_center()
    .overflow_hidden()
    .rounded(3)
    .bg(isQueued ? "#050608" : "#09090b")
    .border_1()
    .border_color(isQueued ? "#232630" : withAlpha(topBarCol, "78"))
    .cursor_pointer()
    .hover((h) => h.bg("#111114").border_color(isQueued ? "#8a919ea8" : "#cbd5e1a8"))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => deck.openWorkerDossier(w, allWorkers, mainTouched))
    // Role circle glyph + role code
    .child(
      isBlocked
        ? div()
            .size(6.5)
            .flex_none()
            .rounded_full()
            .bg(roleCol)
        : isQueued
          ? div()
              .id(`deck-worker-queued-${w.id || w.terminal}`)
              .size(8)
              .flex_none()
              .rounded_full()
              .border_1()
              .border_color(withAlpha(roleCol, "72"))
          : svg("mods/pi-deck/icons/eclipse/role-micro-orbit.svg")
              .id(`deck-worker-orbit-${w.id || w.terminal}`)
              .size(12)
              .flex_none()
              .text_color(roleCol)
              .when(Boolean(mp?.spin ?? true), (s) => s.spin(1400)),
    )
    .child(
      div()
        .relative()
        .flex_none()
        .font_family(monoFont())
        .text_size(10)
        .font_bold()
        .line_height(1)
        .text_color(isQueued ? "#6d7280" : roleCol)
        .child(roleShort),
    )
    // Callsign + Exposed Tool Target / optional dependency hint
    .child(
      h_flex()
        .relative()
        .flex_1()
        .min_w(0)
        .items_baseline()
        .gap(6)
        .overflow_hidden()
        .when(isQueued, (row) =>
          row
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .font_family(monoFont())
                .text_size(11)
                .font_bold()
                .text_color("#8b8d94")
                .child(displayCallsign.toUpperCase()),
            )
            .when(Boolean(depHint), (r) =>
              r.child(
                div()
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(8.5)
                  .text_color("#565b66")
                  .child(depHint),
              ),
            ),
        )
        .when(!isQueued, (row) =>
          row
            .child(
              div()
                .min_w(0)
                .truncate()
                .font_family(monoFont())
                .text_size(11)
                .font_bold()
                .text_color("#f4f1ea")
                .child(displayCallsign.toUpperCase()),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .font_family(monoFont())
                .text_size(10)
                .text_color(toolCol)
                .truncate()
                .child(`${toolBadge.verb}${toolBadge.target ? ` ${toolBadge.target}` : ""}`),
            ),
        ),
    )
    // Right Live Timer
    .child(
      div()
        .relative()
        .flex_none()
        .font_family(monoFont())
        .text_size(10.5)
        .font_bold()
        .text_color(statusCol)
        .child(statusText),
    )
    // Bottom centered rounded_full progress capsule (omitted for queued pods)
    .when(!isQueued, (el) =>
      el.child(
        div()
          .absolute()
          .left("16%")
          .right("16%")
          .bottom(2)
          .h(2)
          .rounded_full()
          .bg("#12151e")
          .overflow_hidden()
          .child(
            div()
              .id(`deck-worker-ctx-${w.id || w.terminal}`)
              .h_full()
              .rounded_full()
              .w(ctxPct !== null && ctxPct > 0 ? `${Math.max(8, Math.min(100, ctxPct)).toFixed(1)}%` : 0)
              .bg(ctxCol)
              .when(Boolean(mp?.spring ?? true), (b) =>
                b.spring("width", { response: 220, damping: 0.84 }),
              ),
          ),
      ),
    );

  return div()
    .flex_1()
    .min_w(0)
    .child(pod);
}

function renderPodGridRows({
  deck,
  stageWorkers,
  callsignMap,
  cols,
  allWorkers,
  mainTouched,
  now,
  t,
  pal,
  mp,
}) {
  const rows = [];
  for (let i = 0; i < stageWorkers.length; i += cols) {
    rows.push(stageWorkers.slice(i, i + cols));
  }

  return v_flex()
    .w_full()
    .gap(6)
    .children(
      rows.map((rowItems) => {
        const missing = cols > 1 ? Math.max(0, cols - rowItems.length) : 0;
        const row = h_flex()
          .w_full()
          .gap(6)
          .children(
            rowItems.map((w) =>
              renderLiveArmorKeycap({
                deck,
                w,
                displayCallsign: callsignMap.get(workerPodKey(w)) || rawWorkerCallsign(w),
                allWorkers,
                mainTouched,
                now,
                t,
                pal,
                mp,
              }),
            ),
          );
        for (let p = 0; p < missing; p++) {
          row.child(div().flex_1().min_w(0));
        }
        return row;
      }),
    );
}

/**
 * Row 2: Sleek Pure-Black Laser-Slit Magazine Capsule linked to HUD Reticle Readout Bar.
 */
function renderMagazineBlock({
  deck,
  w,
  maxDurMs,
  allWorkers,
  mainTouched,
  t,
  pal,
}) {
  const key = workerPodKey(w);
  const isBlockedReport = w.reportStatus === "blocked";
  const isSkipped = w.status === "skipped";
  const isOk = (w.status === "completed" || w.status === "done") && !isBlockedReport;
  const isErr = w.status === "error" || isBlockedReport;
  const isReticleLocked = deck?._harnessReticleKey === key;

  const idleSlitCol = isOk ? "#586965" : isErr ? "#6e3b3a" : "#50545f";
  const activeSlitCol = isOk ? "#84aca0" : isErr ? "#c95956" : "#9499a3";
  const slitCol = isReticleLocked ? activeSlitCol : idleSlitCol;

  const durMs = typeof w.durationMs === "number" && w.durationMs > 0 ? w.durationMs : 0;
  const durRatio = maxDurMs > 0 ? Math.max(0, Math.min(1, durMs / maxDurMs)) : 0.25;
  const capsuleW = Math.max(14, Math.min(34, isSkipped ? 14 : Math.round(14 + durRatio * 20)));

  return div()
    .id(`deck-settled-${key}`)
    .relative()
    .w(capsuleW)
    .h(7)
    .flex_none()
    .overflow_hidden()
    .rounded(1.5)
    .bg("#09090b")
    .border_1()
    .border_color(isReticleLocked ? activeSlitCol : "#1d1d20")
    .cursor_pointer()
    .hover((h) => h.border_color(activeSlitCol))
    .on_hover((over, cx) => {
      if (over === true && deck._harnessReticleKey !== key) {
        deck._harnessReticleKey = key;
        cx.notify();
      }
    })
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => deck.openWorkerDossier(w, allWorkers, mainTouched))
    // Bottom 2.5px solid status bar
    .child(
      div()
        .absolute()
        .left(0)
        .right(0)
        .bottom(0)
        .h(2.5)
        .bg(slitCol),
    );
}

/**
 * Compact 20px HUD Optical Reticle Readout Bar directly below the Unit Magazine strip.
 */
function renderMagazineReticleBar({ deck, settledWorkers, t, pal, mp }) {
  const reticleKey = deck._harnessReticleKey;
  const target = reticleKey
    ? settledWorkers.find((w) => workerPodKey(w) === reticleKey) || null
    : null;

  if (!target) {
    return h_flex()
      .id("deck-magazine-reticle")
      .relative()
      .w_full()
      .h(22)
      .px(2)
      .gap(6)
      .items_center()
      .bg("#040406")
      .overflow_hidden()
      .child(
        div()
          .size(5)
          .flex_none()
          .rounded_full()
          .border_1()
          .border_color("#454a58"),
      )
      .child(
        div()
          .w_full()
          .min_w(0)
          .font_family(monoFont())
          .text_size(9.5)
          .text_color("#767572")
          .truncate()
          .child(`${settledWorkers.length} SETTLED · CLICK CELL FOR DOSSIER`),
      );
  }

  const isBlockedReport = target.reportStatus === "blocked";
  const isSkipped = target.status === "skipped";
  const isOk = (target.status === "completed" || target.status === "done") && !isBlockedReport;
  const statusCol = isOk
    ? "#84aca0"
    : target.status === "error" || isBlockedReport
      ? "#c95956"
      : "#9499a3";
  const statusLabel = isBlockedReport
    ? "BLK RPT"
    : isOk
      ? "DONE"
      : isSkipped
        ? "SKIPPED"
        : String(target.status || "FAILED").toUpperCase();
  const roleShort = resolveRoleShortCode(target.role);
  const titleText = clampText(
    String(target.title || target.taskPreview || target.name || rawWorkerCallsign(target) || "WORKER")
      .replace(/\s+/g, " ")
      .trim(),
    44,
  );
  const durMs = typeof target.durationMs === "number" && target.durationMs > 0 ? target.durationMs : 0;
  const durLabel =
    target.status === "timeout"
      ? "T/O"
      : target.status === "aborted"
        ? "ABT"
        : isSkipped
          ? "SKIP"
          : formatDuration(durMs);

  return h_flex()
    .id("deck-magazine-reticle")
    .relative()
    .w_full()
    .h(22)
    .px(2)
    .gap(6)
    .items_center()
    .bg("#040406")
    .overflow_hidden()
    .child(
      div()
        .size(5)
        .flex_none()
        .rounded_full()
        .bg(statusCol),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .font_family(monoFont())
        .text_size(10)
        .text_color("#f0ede6")
        .truncate()
        .child(`${roleShort} ${titleText} · ${statusLabel} · ${durLabel} · [CLICK DOSSIER]`),
    );
}

function renderFacetedStatusChip(label, col, _widthPx = 56) {
  return h_flex()
    .relative()
    .flex_none()
    .h(22)
    .px(8)
    .items_center()
    .justify_center()
    .rounded(3)
    .bg("#09090b")
    .border_1()
    .border_color(withAlpha(col, "78"))
    .child(
      div()
        .relative()
        .font_family(monoFont())
        .text_size(9)
        .font_bold()
        .line_height(1)
        .text_color(col)
        .child(String(label ?? "")),
    );
}

function renderBatchMetaStrip(deck, workers, t, pal) {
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

  return h_flex()
    .relative()
    .w_full()
    .px(6)
    .py(5)
    .gap(6)
    .items_center()
    .flex_wrap()
    .bg("#040406")
    .border_t(1)
    .border_color("#1b1c23")
    .when(Boolean(changelist), (el) =>
      el.child(renderFacetedStatusChip(`CL#${changelist}`, "#9499a3", 64)),
    )
    .when(totalModFiles > 0, (el) =>
      el.child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(9.5)
          .font_bold()
          .text_color("#7c808b")
          .child(`${totalModFiles}F OVL`),
      ),
    )
    .when(Boolean(verifySummary), (el) => {
      const ok = verifySummary.passed;
      const rep = verifySummary.repairTurnsUsed > 0 ? ` · R${verifySummary.repairTurnsUsed}` : "";
      return el.child(
        renderFacetedStatusChip(
          ok ? `✓ VFY${rep}` : `✕ VFY${rep}`,
          ok ? "#84aca0" : "#c95956",
          rep ? 72 : 52,
        ),
      );
    })
    .when(conflictCount > 0, (el) =>
      el.child(renderFacetedStatusChip(`! ${conflictCount} CNF`, "#c95956", 58)),
    )
    .child(div().flex_1())
    .when(Boolean(pendingBundle), (el) =>
      el.child(
        renderObsidianLightKey({
          id: `deck-apply-bundle-${pendingBundle}`,
          label: "APPLY ▸",
          lit: true,
          hovered: deck._hoveredSwitchId === "deck-apply-bundle-" + pendingBundle,
          bladeCol: t.accent || "#e35d3c",
          bladeSide: "bottom",
          cutBR: 18,
          height: 18,
          px: 6,
          onMouseDown: (_e, cx) => cx.stop_propagation(),
          onHover: (over, cx) => {
            const id = "deck-apply-bundle-" + pendingBundle;
            const next = over ? id : deck._hoveredSwitchId === id ? null : deck._hoveredSwitchId;
            if (deck._hoveredSwitchId !== next) {
              deck._hoveredSwitchId = next;
              cx?.notify?.();
            }
          },
          onClick: (_e, cx) => {
            cx.stop_propagation();
            deck.applyOverlayBundle?.(pendingBundle, changelist, cx);
          },
        }),
      ),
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
    .px(2)
    .py(6)
    .gap(6)
    .bg("#040406")
    .border_t(1)
    .border_color("#1b1b21")
    .child(
      h_flex()
        .w_full()
        .items_center()
        .gap(4)
        .child(
          div()
            .font_family(monoFont())
            .text_size(7)
            .font_bold()
            .text_color(headerAccent)
            .child(hasLive ? "SEQ // LIVE" : "SEQ"),
        )
        .when(Boolean(seqPrefix), (el) =>
          el.child(
            div()
              .px(3)
              .bg("#040406")
              .border_1()
              .border_color("#1b1b21")
              .font_family(monoFont())
              .text_size(6.5)
              .text_color("#8a8880")
              .child(seqPrefix),
          ),
        )
        .child(div().flex_1())
        .when((hasLive && workers.length > recentWorkers.length) || !liveZoom, (el) =>
          el.child(
            renderKeycap({
              id: "deck-seq-zoom-toggle",
              height: 15,
              px: 4,
              active: liveZoom,
              accentCol: headerAccent,
              onMouseDown: (_e, cx) => cx.stop_propagation(),
              onClick: (_e, cx) => {
                cx.stop_propagation();
                deck.seqLiveZoom = !liveZoom;
                cx.notify();
              },
              child: div()
                .font_family(monoFont())
                .text_size(6.5)
                .font_bold()
                .text_color(liveZoom ? headerAccent : "#686660")
                .child(liveZoom ? "WAVE" : "ALL"),
            }),
          ),
        )
        .child(
          div()
            .px(3)
            .bg("#040406")
            .when(peakConcurrency >= 2, (el) =>
              el.border_1().border_color(withAlpha(headerAccent, "88")),
            )
            .font_family(monoFont())
            .text_size(7)
            .font_bold()
            .text_color(peakConcurrency >= 2 ? headerAccent : t.muted)
            .child(`×${peakConcurrency}`),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(7)
            .font_bold()
            .text_color("#686660")
            .child(formatDuration(timeline.spanMs)),
        ),
    )
    .child(
      v_flex()
        .relative()
        .w_full()
        .gap(4)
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
              if (deck.closed) return;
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
            ),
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
                ? (t.working || "#e08b58")
                : item.status === "blocked"
                  ? "#c95956"
                  : item.status === "error"
                    ? "#c95956"
                    : item.status === "skipped"
                      ? pal.steel
                      : item.status === "timeout" || item.status === "aborted"
                        ? "#9499a3"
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
                el.bg(withAlpha(barCol, isHovered ? "ee" : "cc")),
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

            const rowEl = h_flex()
              .id(`deck-tl-${laneKey}`)
              .relative()
              .w_full()
              .h(17)
              .items_center()
              .cursor_pointer()
              .when(isHovered, (el) => el.bg(withAlpha(barCol, "12")))
              .on_hover((hovered, cx) => {
                const prev = deck.hoveredSeqId;
                const next = hovered ? laneKey : prev === laneKey ? null : prev;
                if (next !== prev) {
                  deck.hoveredSeqId = next;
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
                  .h(8)
                  .bg("#040406")
                  .border_1()
                  .border_color(isHovered ? withAlpha(barCol, "77") : "#1b1b21")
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
                  .text_color(isHovered || isLive ? pal.ink : "#686660")
                  .child(formatDuration(item.durationMs)),
              );

            return rowEl;
          }),
        ),
    )
    .child(
      h_flex()
        .w_full()
        .pl(66)
        .pr(32)
        .items_center()
        .child(div().font_family(monoFont()).text_size(7).text_color("#5c5a55").child(ruler.start))
        .child(div().flex_1())
        .child(div().font_family(monoFont()).text_size(7).text_color("#5c5a55").child(ruler.mid))
        .child(div().flex_1())
        .child(
          div()
            .font_family(monoFont())
            .text_size(7)
            .font_bold()
            .text_color(hasLive ? headerAccent : "#5c5a55")
            .child(ruler.end),
        ),
    );
}

/**
 * MONOLITH v2 — Independent Bay 02 Mecha Module (`renderHarnessOpticalBay`)
 *
 * Inside recessed obsidian glass with integrated 18px Bay 02 header:
 *   Header: `[02]` + `HARNESS BAY` stencil + status badge | summary + `[◼][◫][✕]`
 *   Row 1 : 56px Heavy Armored Ordnance Weapon Bays (52px narrow) with vector emblems & ammo pips
 *   Live  : Dynamic expansion into 30px raised live armor keycaps (DAG-aware + Verify Gate)
 *   Row 2 : Dedicated tactile Unit Magazine Strip (`▮▮▮▯▮▮▮▮✕▮`) when settled units exist
 */
export function renderHarnessOpticalBay({
  deck,
  tel,
  workers,
  liveWorkers,
  settledWorkers,
  resolvedWorkerCounts,
  harnessWingOpen: _harnessWingOpen,
  harnessAutoActive: _harnessAutoActive,
  now,
  t,
}) {
  const pal = deckPalette(t);
  const mp = deck._mp ?? motionPolicy(shared("pi-deck.motion"));

  const liveCount = resolvedWorkerCounts.live ?? 0;
  const blockedCount = resolvedWorkerCounts.blocked ?? 0;
  const queuedCount = resolvedWorkerCounts.queued ?? 0;
  const settledCount = resolvedWorkerCounts.settled ?? 0;
  const wingBlocked = blockedCount > 0;
  const wingLive = liveCount > 0;
  const wingQueued = queuedCount > 0;
  const chamberAccent = wingBlocked
    ? t.blocked
    : wingLive
      ? t.working
      : wingQueued
        ? "#7d8592"
        : settledCount > 0
          ? t.accent
          : pal.cool;

  const canShowSeq = workers.filter((w) => w && !isQueuedWorker(w)).length >= 2;
  const viewMode = canShowSeq && deck.harnessViewMode === "seq" ? "seq" : "pods";

  const blockedWorkers = liveWorkers.filter((w) => w.status === "blocked");
  const swarmSummary = summarizeSwarmActivity(liveWorkers);
  const hasLiveInproc = swarmSummary.inprocCount > 0;

  const cleanableAddrs = [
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
  ];

  const rawLiveNames = liveWorkers.map((w) => rawWorkerCallsign(w));
  const { labels: liveStripped } = extractSwarmCommonPrefix(rawLiveNames);
  const liveCallsignMap = new Map();
  liveWorkers.forEach((w, idx) => {
    liveCallsignMap.set(workerPodKey(w, idx), liveStripped[idx] || rawLiveNames[idx]);
  });

  const chamberWidth = Math.max(160, (deck.cockpitWidth ?? deck.panelWidth ?? 280) - 26);
  const podCols = computeHarnessPodGridColumns(liveWorkers.length, chamberWidth);
  const dagStages = partitionHarnessDagStages(liveWorkers);

  const roleCount = Array.isArray(tel?.configuredRoles)
    ? tel.configuredRoles.filter((item) =>
        Boolean(typeof item === "string" ? item : item?.roleId || item?.id),
      ).length
    : 0;
  const baySummaryLabel =
    wingLive || wingBlocked || wingQueued
      ? queuedCount > 0 || settledCount > 0
        ? [
            liveCount > 0 ? `${liveCount}L` : null,
            queuedCount > 0 ? `${queuedCount}Q` : null,
            settledCount > 0 ? `${settledCount}D` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : roleCount > 0
          ? `${roleCount} ${roleCount === 1 ? "ROLE" : "ROLES"}`
          : ""
      : settledCount > 0
        ? `${settledCount} DONE`
        : roleCount > 0
          ? `${roleCount} ${roleCount === 1 ? "ROLE" : "ROLES"}`
          : "";

  const maxSettledDurMs = settledWorkers.reduce(
    (mx, w) => Math.max(mx, typeof w.durationMs === "number" && w.durationMs > 0 ? w.durationMs : 0),
    0,
  );
  const hasRow2 = settledWorkers.length > 0;

  // Clean Square+Circle SDF micro-buttons on right end of bulkhead header row
  const makeHeaderMicroOctagon = ({ id, glyph, color, stroke = "#222226", innerFill = null, onClick }) =>
    h_flex()
      .id(id)
      .relative()
      .flex_none()
      .h(22)
      .px(7)
      .items_center()
      .justify_center()
      .rounded(3)
      .bg(innerFill || "#09090b")
      .border_1()
      .border_color(stroke)
      .cursor_pointer()
      .hover((s) => s.bg(innerFill || "#111114").border_color("#3e3e44"))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(onClick)
      .child(
        div()
          .relative()
          .font_family(monoFont())
          .text_size(9.5)
          .font_bold()
          .line_height(1)
          .text_color(color)
          .child(glyph),
      );

  const seqToggleKey = canShowSeq
    ? makeHeaderMicroOctagon({
        id: "deck-harness-mode-seq",
        glyph: "◫",
        color: viewMode === "seq" ? "#040406" : "#9ea4b0",
        stroke: viewMode === "seq" ? chamberAccent : "#222226",
        innerFill: viewMode === "seq" ? chamberAccent : null,
        onClick: (_e, cx) => {
          cx.stop_propagation();
          deck.harnessViewMode = viewMode === "seq" ? "pods" : "seq";
          cx.notify();
        },
      })
    : null;

  const purgeKey = cleanableAddrs.length > 0
    ? makeHeaderMicroOctagon({
        id: "deck-harness-clean",
        glyph: deck.cleaningWorkers ? "…" : "✕",
        color: "#c95956",
        stroke: "#222226",
        onClick: (_ev, cx) => {
          cx.stop_propagation();
          deck.cleanSettledWorkers(cleanableAddrs, cx);
        },
      })
    : null;

  const abortSwarmKey = hasLiveInproc
    ? makeHeaderMicroOctagon({
        id: "deck-harness-abort-swarm",
        glyph: "◼",
        color: "#c95956",
        stroke: "#222226",
        onClick: (_e, cx) => {
          cx.stop_propagation();
          deck.abortMainTurn(cx);
        },
      })
    : null;

  const hasActionKeys = Boolean(abortSwarmKey || seqToggleKey || purgeKey);
  const compactBayHeader = chamberWidth < 250 || (hasActionKeys && chamberWidth < 270);
  const hasBlocked = wingBlocked || blockedWorkers.length > 0;
  const hasRunningOrBlocked = hasBlocked || wingLive;
  const bay2Active = hasRunningOrBlocked || wingQueued;
  const bay2ActiveCol = hasBlocked
    ? "#c95956"
    : wingLive
      ? (t.accent || "#e35d3c")
      : wingQueued
        ? "#8a919e"
        : "#5c606b";
  const bay2StatusTag = bay2Active
    ? h_flex()
        .id("deck-harness-status-pill")
        .relative()
        .flex_none()
        .h(22)
        .px(8)
        .gap(4.5)
        .items_center()
        .rounded(3)
        .bg(hasRunningOrBlocked ? withAlpha(bay2ActiveCol, "1f") : "#07080b")
        .border_1()
        .border_color(hasRunningOrBlocked ? withAlpha(bay2ActiveCol, "88") : "#2e323d")
        .child(
          hasRunningOrBlocked
            ? div()
                .size(5.5)
                .flex_none()
                .rounded_full()
                .bg(bay2ActiveCol)
            : div()
                .id("deck-harness-status-queued-ring")
                .size(6)
                .flex_none()
                .rounded_full()
                .border_1()
                .border_color("#8a919e"),
        )
        .when(hasRunningOrBlocked, (pill) =>
          pill
            .child(
              div()
                .relative()
                .font_family(monoFont())
                .text_size(9)
                .font_bold()
                .line_height(1)
                .text_color(bay2ActiveCol)
                .child(hasBlocked ? `! ${blockedCount || blockedWorkers.length} BLK` : `${liveCount} LIVE`),
            )
            .when(wingQueued, (p) =>
              p
                .child(
                  div()
                    .font_family(monoFont())
                    .text_size(8.5)
                    .font_bold()
                    .line_height(1)
                    .text_color("#4b505c")
                    .child("·"),
                )
                .child(
                  div()
                    .font_family(monoFont())
                    .text_size(9)
                    .font_bold()
                    .line_height(1)
                    .text_color("#949ba8")
                    .child(`${queuedCount} QUE`),
                ),
            ),
        )
        .when(!hasRunningOrBlocked, (pill) =>
          pill.child(
            div()
              .relative()
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .line_height(1)
              .text_color("#949ba8")
              .child(`${queuedCount} QUE`),
          ),
        )
    : null;

  const isWorking = tel?.status === "working";
  const activeTool = isWorking ? (tel?.cockpit?.activeTool ?? null) : null;
  const activeToolElapsedMs =
    activeTool && typeof activeTool.startedAt === "number"
      ? Math.max(0, now - activeTool.startedAt)
      : null;
  const activeToolElapsedText =
    activeToolElapsedMs !== null ? formatDuration(activeToolElapsedMs) : null;

  let activeToolStrip = null;
  if (activeTool) {
    let strip = h_flex()
      .id("deck-harness-active-tool")
      .relative()
      .w_full()
      .h(28)
      .px(10)
      .gap(7)
      .items_center()
      .bg("#08080a")
      .border_1()
      .border_color("#1a1a1d")
      .rounded(3)
      .overflow_hidden()
      .child(
        div()
          .id("deck-harness-tool-dot")
          .size(6)
          .flex_none()
          .rounded_full()
          .bg("#84aca0")
          .when(canPulseMotion(mp), (d) =>
            d.loop("opacity", {
              from: 0.22,
              to: 1.0,
              period: 950,
              easing: "ease-in-out",
            }),
          ),
      )
      .child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(10)
          .font_bold()
          .line_height(1)
          .text_color("#84aca0")
          .child(String(activeTool.name || "TOOL").toUpperCase()),
      )
      .child(
        div()
          .relative()
          .flex_1()
          .min_w(0)
          .truncate()
          .font_family(monoFont())
          .text_size(10.5)
          .text_color("#dcd9d2")
          .child(String(activeTool.target ?? "")),
      );
    if (
      activeToolElapsedText !== null &&
      activeToolElapsedText !== undefined &&
      activeToolElapsedText !== ""
    ) {
      strip = strip.child(
        div()
          .relative()
          .flex_none()
          .font_family(monoFont())
          .text_size(10)
          .font_bold()
          .text_color("#84aca0")
          .child(String(activeToolElapsedText)),
      );
    }
    activeToolStrip = strip;
  }

  return v_flex()
    .id("deck-harness-visor")
    .relative()
    .w_full()
    .gap(10)
    .when(Boolean(activeToolStrip), (el) => el.child(activeToolStrip))
    // MK-VII Industrial Bulkhead Label Row
    .child(
      renderBulkheadLabelRow({
        id: "deck-bay02-header",
        label: compactBayHeader ? "HARNESS" : "HARNESS // ORDNANCE",
        tag: baySummaryLabel || (workers.length === 0 ? "READY" : null),
        active: bay2Active,
        accentCol: bay2ActiveCol,
        right: [bay2StatusTag, abortSwarmKey, seqToggleKey, purgeKey],
      }),
    )
      // Row 1: Tactile Raised Role Launch Keycaps
      .when(Boolean(tel?.configuredRoles?.length), (el) =>
        el.child(renderRolesTriggerStrip(deck, tel.configuredRoles, workers, t, pal, mp, chamberWidth)),
      )
      // Dark Cockpit Alert: ONLY visible when blockedWorkers.length > 0
      .when(blockedWorkers.length > 0, (el) =>
        el.child(renderBlockedInterceptStrip(deck, blockedWorkers, now, t, mp)),
      )
      // Dynamic Expansion: Live Workers (when liveWorkers.length > 0)
      .when(liveWorkers.length > 0 && viewMode === "pods", (grp) =>
        grp.child(
          v_flex()
            .w_full()
            .gap(8)
            .when(Boolean(dagStages), (sub) =>
              sub.children(
                dagStages.map((stg, stgIdx) =>
                  v_flex()
                    .w_full()
                    .gap(5)
                    .child(
                      h_flex()
                        .w_full()
                        .items_center()
                        .gap(5)
                        .when(stgIdx > 0, (r) => r.pt(2))
                        .child(
                          div()
                            .flex_none()
                            .font_family(monoFont())
                            .text_size(6.5)
                            .font_bold()
                            .text_color(
                              stg.anyVerifying
                                ? (t.working || "#e08b58")
                                : stg.allQueued
                                  ? "#6d7482"
                                  : pal.cool,
                            )
                            .child(stg.label),
                        )
                        .child(div().flex_1().h(1).bg("#1b1b21")),
                    )
                    .child(
                      renderPodGridRows({
                        deck,
                        stageWorkers: stg.workers,
                        callsignMap: liveCallsignMap,
                        cols: computeHarnessPodGridColumns(stg.workers.length, chamberWidth),
                        allWorkers: workers,
                        mainTouched: tel?.touched ?? null,
                        now,
                        t,
                        pal,
                        mp,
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
                  allWorkers: workers,
                  mainTouched: tel?.touched ?? null,
                  now,
                  t,
                  pal,
                  mp,
                }),
              ),
            )
            .when(swarmSummary.verifyingCount > 0, (sub) =>
              sub.child(
                renderAnnunciatorPlate({
                  lit: true,
                  fullWidth: true,
                  height: 24,
                  color: "#84aca0",
                  label: "VERIFY // " + (swarmSummary.verifyStatus || "RECONCILING OVERLAY"),
                  rightText: String(swarmSummary.verifyingCount),
                }),
              ),
            ),
        ),
      )
      // In-Chamber Chrono Sequencer (toggled by `[◫]` in Bay 02 header)
      .when(viewMode === "seq", (el) => {
        const seq = renderInChamberSequencer(deck, workers, now, t, pal, mp);
        return seq ? el.child(seq) : el;
      })
      // Row 2: Dedicated tactile Unit Magazine Strip + HUD Reticle Readout Bar
      .when(hasRow2, (el) =>
        el.child(
          v_flex()
            .w_full()
            .pt(6)
            .border_t(1)
            .border_color("#1b1b21")
            .child(
              v_flex()
                .id("deck-harness-magazine-zone")
                .w_full()
                .gap(4)
                .on_hover((over, cx) => {
                  if (!deck.closed && !over && deck._harnessReticleKey !== null) {
                    deck._harnessReticleKey = null;
                    cx.notify();
                  }
                })
                .child(
                  h_flex()
                    .w_full()
                    .min_h(18)
                    .items_center()
                    .gap(4)
                    .flex_wrap()
                    .children(
                      settledWorkers.map((w) =>
                        renderMagazineBlock({
                          deck,
                          w,
                          maxDurMs: maxSettledDurMs,
                          allWorkers: workers,
                          mainTouched: tel?.touched ?? null,
                          t,
                          pal,
                        }),
                      ),
                    ),
                )
                .child(
                  renderMagazineReticleBar({
                    deck,
                    settledWorkers,
                    t,
                    pal,
                    mp,
                  }),
                ),
            ),
        ),
      )
      // Overlay / P4 CL / Verify / Recovery Bundle Batch Metadata Strip
      .when(workers.length > 0, (el) => {
        const metaStrip = renderBatchMetaStrip(deck, workers, t, pal);
        return metaStrip ? el.child(metaStrip) : el;
      });
}
