import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, shared } from "herdr";
import {
  MONOLITH_SURFACE,
  withAlpha,
  monoFont,
  deckPalette,
  renderGradientOverlay,
  renderSlashOverlay,
  renderInvertedPlate,
  renderBayHeader,
  renderBayStatusPill,
  toLayoutPx,
} from "./chrome_primitives.js";
import {
  renderRecessedGlass,
  renderKeycap,
  renderOpticalLensShell,
  renderLensActionButton,
  wrapLazyHoverLens,
} from "./lens_primitives.js";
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
  partitionHarnessDagStages,
  summarizeSwarmActivity,
  selectSequencerWindow,
} from "./deck_model.js";
import { contextBarColor, renderHardwareRelayArray } from "./avionics_viz.js";
import {
  renderOrdnancePodShell,
  renderRoleEmblemVector,
} from "./mecha_shapes.js";

const canPaint = typeof PathBuilder?.stroke === "function";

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

function clampText(raw, maxLen = 220) {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function renderMetricPill(label, col, bgCol = "#0c0f15") {
  return div()
    .flex_none()
    .px(4)
    .py(1)
    .bg(bgCol)
    .border_1()
    .border_color(withAlpha(col, "48"))
    .font_family(monoFont())
    .text_size(8)
    .font_bold()
    .line_height(1.1)
    .text_color(col)
    .child(String(label ?? ""));
}

/**
 * Lazy-on-hover wrapper around `wrapLazyHoverLens` so optical lens trees are
 * only built when their trigger is hovered, sharing the global
 * `deck._activeHoverLensId` slot across bays without redundant `over === false`
 * repaints.
 */
function wrapLazyHarnessLens(
  deck,
  {
    id,
    trigger,
    buildContent,
    anchor = "top_left",
    openDelay = 120,
    closeDelay = 220,
    wrapTrigger = false,
  },
) {
  const wiredTrigger =
    deck && trigger && wrapTrigger
      ? div().id(`${id}-hit`).w_full().child(trigger)
      : trigger;
  return wrapLazyHoverLens({
    owner: deck,
    stateKey: "_activeHoverLensId",
    id,
    trigger: wiredTrigger,
    buildContent,
    anchor,
    openDelay,
    closeDelay,
  });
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
  const isBlockedReport = w.reportStatus === "blocked";
  const isSkipped = w.status === "skipped";
  const isOk = !isLive && (w.status === "completed" || w.status === "done") && !isBlockedReport;

  const modeTag = isInproc ? (isOverlay ? "INPROC · OVL" : "INPROC") : "PTY";
  const statusLabel = isBlocked
    ? "BLOCKED"
    : w.dagState === "queued"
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
    ? t.blocked
    : isLive
      ? t.working
      : isOk
        ? t.ansi2
        : isSkipped
          ? pal.steel
          : t.ansi1;

  const elapsedMs =
    typeof w.durationMs === "number"
      ? w.durationMs
      : Math.max(0, now - (w.startedAt ?? now));
  const durLabel =
    w.status === "timeout"
      ? "T/O"
      : w.status === "aborted"
        ? "ABT"
        : isSkipped
          ? "SKIP"
          : formatDuration(elapsedMs);

  const toolBadge = isLive ? formatPodToolBadge(w) : null;
  const ctxPct =
    typeof w.subContextPercent === "number" && Number.isFinite(w.subContextPercent)
      ? Math.max(0, Math.min(100, w.subContextPercent))
      : null;
  const ctxCol = t[computeContextTone(ctxPct)] ?? contextBarColor(ctxPct, t);
  const tps = w.cockpit?.tokPerSec ?? w.usage?.tokPerSec;
  const costText = formatCost(w.subCost);
  const touchedCount = w.subTouchedTotals?.files ?? w.modifiedFilesCount ?? 0;

  const primaryDetail = isLive
    ? toolBadge?.target
      ? `${toolBadge.verb} ${toolBadge.target}`
      : w.taskPreview || toolBadge?.verb || ""
    : w.skipReason || w.error || w.taskPreview || "";

  const secondaryDetail =
    isLive && toolBadge?.target && w.taskPreview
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
        .text_color(t.ansi2)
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
    accentCol: isBlocked || isBlockedReport ? t.blocked : isLive ? t.working : roleCol,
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
          .bg(withAlpha(statusCol, "20"))
          .border_1()
          .border_color(withAlpha(statusCol, "66"))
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
 * Row 1: 56px Heavy Armored Weapon Bays (`Ordnance Pods`, 52px on very narrow widths)
 * with custom vector role emblems, mechanical corner launch glyph `+┐`,
 * and recessed discrete ammo pip rail.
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
  const isVeryNarrow = availableWidth < 225;
  const podHeight = isVeryNarrow ? 52 : 56;
  const emblemSize = isVeryNarrow ? 18 : 20;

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
    const stats = roleStats[roleId] ?? { live: 0, working: 0, blocked: 0, settled: 0, total: 0 };
    const isHovered = deck.hoveredRoleId === roleId;
    const hasLive = stats.live > 0;
    const isBlocked = stats.blocked > 0;
    const activeCol = isBlocked ? t.blocked : stats.working > 0 ? t.working : roleCol;
    const isEngaged = hasLive || isHovered;
    const pipFilled = Math.min(6, hasLive ? stats.live : stats.settled);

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
            ? `${stats.live} LIVE`
            : "READY",
        t,
        pal,
        body: [
          h_flex()
            .w_full()
            .gap(4)
            .flex_wrap()
            .child(renderMetricPill(`LIVE ${stats.live}`, hasLive ? activeCol : "#767e8c"))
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

    const pod = v_flex()
      .id(`deck-role-bay-${roleId}`)
      .w_full()
      .h(podHeight)
      .relative()
      .overflow_hidden()
      .cursor_pointer()
      .hover((h) => h.bg(withAlpha(roleCol, "12")))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        deck.openRoleDispatchModal(roleId, deck.targetId);
        cx.notify();
      })
      .on_hover((hovered, cx) => {
        const prev = deck.hoveredRoleId;
        const next = hovered ? roleId : prev === roleId ? null : prev;
        if (next !== prev) {
          deck.hoveredRoleId = next;
          cx.notify();
        }
      })
      // Dual-chamfered 45° heavy armor shell
      .child(
        renderOrdnancePodShell({
          cutX: 11,
          cutY: 18,
          fillFrom: hasLive ? "#1d2232" : isHovered ? "#1a1f2d" : "#141822",
          fillTo: hasLive ? "#0e121c" : isHovered ? "#0c0f17" : "#0a0d13",
          borderCol: isHovered ? withAlpha(roleCol, "88") : "#ffffff1c",
          accentCol: activeCol,
          active: isEngaged,
          canPaint,
        }),
      )
      // Subtle pulsing top live bar inside chamfered top armor cap
      .when(hasLive && mp.ambient, (el) => {
        const scanW = 34;
        return el
          .child(
            div()
              .id(`deck-role-rail-${roleId}`)
              .absolute()
              .top(0)
              .left("11%")
              .right(1)
              .h(2)
              .bg(activeCol)
              .loop("opacity", {
                from: 0.4,
                to: 1.0,
                period: isBlocked ? 700 : 1200,
                easing: "ease-in-out",
              }),
          )
          .child(
            div()
              .absolute()
              .top(0)
              .left(-scanW)
              .w(scanW)
              .h(1.5)
              .bg(withAlpha(roleCol, "dd"))
              .loop("left", { from: -scanW, to: 112, period: 1150, easing: "linear" }),
          );
      })
      // Top-right warm-up reticle dot when live or settled
      .when(hasLive || stats.settled > 0, (el) =>
        el.child(
          div()
            .absolute()
            .top(6.5)
            .right(18)
            .size(2.5)
            .rounded_full()
            .bg(hasLive ? roleCol : withAlpha(roleCol, "66")),
        ),
      )
      // Top-right crisp mechanical corner launch glyph `+┐`
      .child(
        div()
          .absolute()
          .top(4)
          .right(7)
          .font_family(monoFont())
          .text_size(8)
          .font_bold()
          .line_height(1)
          .text_color(isHovered ? roleCol : hasLive ? activeCol : "#7f8797")
          .child("+┐"),
      )
      // Upper Armored Chamber: custom vector emblem + mecha callsign + live/blocked plate
      .child(
        h_flex()
          .relative()
          .flex_1()
          .min_h(0)
          .w_full()
          .px(10)
          .pt(isVeryNarrow ? 8 : 10)
          .pb(isVeryNarrow ? 3 : 4)
          .gap(5)
          .items_center()
          .child(
            renderRoleEmblemVector({
              roleId,
              color: activeCol,
              size: emblemSize,
              active: isEngaged,
              canPaint,
            }),
          )
          .child(
            h_flex()
              .min_w(0)
              .flex_1()
              .items_center()
              .gap(3.5)
              .child(
                div()
                  .min_w(0)
                  .truncate()
                  .font_family(monoFont())
                  .text_size(isVeryNarrow ? 9.5 : 10)
                  .font_bold()
                  .line_height(1)
                  .text_color(isEngaged ? "#eceae4" : "#c2c6ce")
                  .child(callsign),
              )
              .when(isBlocked, (el) =>
                el.child(
                  div()
                    .flex_none()
                    .child(
                      renderInvertedPlate({
                        label: `!${stats.blocked}`,
                        bg: t.blocked,
                        fg: pal.inkOnPlate,
                        size: 7.5,
                        px: 3,
                        py: 0.5,
                      }),
                    ),
                ),
              )
              .when(!isBlocked && hasLive, (el) =>
                el.child(
                  div()
                    .flex_none()
                    .child(
                      renderInvertedPlate({
                        label: String(stats.live),
                        bg: activeCol,
                        fg: pal.inkOnPlate,
                        size: 7.5,
                        px: 3,
                        py: 0.5,
                      }),
                    ),
                ),
              ),
          ),
      )
      // Lower Recessed Ammo Rail: 6 discrete sortie/ammo charge pips (optical crystal ridge)
      .child(
        h_flex()
          .relative()
          .flex_none()
          .h(isVeryNarrow ? 12 : 14)
          .w_full()
          .px(10)
          .pb(isVeryNarrow ? 3 : 4)
          .items_center()
          .child(
            (() => {
              const total = 6;
              const fillCount = Math.max(0, Math.min(total, Math.round(Number(pipFilled) || 0)));
              const activePipCol = hasLive ? activeCol : withAlpha(roleCol, "bb");
              let rail = h_flex().w_full().items_center().gap(2.5);
              for (let i = 0; i < total; i++) {
                const isLit = i < fillCount;
                const pip = isLit
                  ? div()
                      .relative()
                      .flex_1()
                      .h(4)
                      .overflow_hidden()
                      .bg(activePipCol)
                      .child(div().absolute().top(0).left(0).right(0).h(1).bg("#ffffff42"))
                  : div().flex_1().h(4).bg("#ffffff12");
                rail = rail.child(pip);
              }
              return rail;
            })(),
          ),
      );

    return div()
      .flex_1()
      .min_w(0)
      .child(
        wrapLazyHarnessLens(deck, {
          id: `deck-role-lens-${roleId}`,
          anchor: "top_left",
          trigger: pod,
          wrapTrigger: true,
          buildContent: buildRoleLens,
        }),
      );
  };

  return v_flex()
    .w_full()
    .gap(8)
    .children(
      rows.map((rowItems) => {
        const padCount = validRoles.length > cols ? Math.max(0, cols - rowItems.length) : 0;
        const row = h_flex()
          .w_full()
          .gap(8)
          .children(rowItems.map((item) => renderRoleKey(item)));
        for (let p = 0; p < padCount; p++) {
          row.child(div().flex_1().min_w(0));
        }
        return row;
      }),
    );
}

/**
 * Dark Cockpit alert strip — rendered ONLY when `blockedWorkers.length > 0`.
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

  return h_flex()
    .id(`deck-blocked-banner-${w.address || w.id}`)
    .relative()
    .w_full()
    .flex_none()
    .h(22)
    .px(8)
    .gap(6)
    .items_center()
    .overflow_hidden()
    .bg(withAlpha(t.blocked, "24"))
    .border_1()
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
        .rounded_full()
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
        .text_size(7.5)
        .font_bold()
        .text_color(t.blocked)
        .child(formatDuration(elapsedMs)),
    );
}

/**
 * Compact 26px Raised Live Armor Keycap for active workers.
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
  const podAccent = isBlocked
    ? t.blocked
    : isVerifying
      ? (t.ansi3 ?? t.working)
      : isQueued
        ? pal.steel
        : roleCol;
  const statusText = isQueued ? "QUE" : isVerifying ? "VFY" : formatDuration(elapsedMs);
  const statusCol = isBlocked
    ? t.blocked
    : isVerifying
      ? (t.ansi3 ?? t.working)
      : isQueued
        ? pal.steel
        : t.working;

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
    .h(30)
    .pl(9)
    .pr(8)
    .gap(6)
    .items_center()
    .overflow_hidden()
    .bg(isBlocked ? withAlpha(t.blocked, "18") : isQueued ? "#0c0f15" : MONOLITH_SURFACE.keycapBg)
    .border_l(1)
    .border_r(1)
    .border_color(isBlocked ? withAlpha(t.blocked, "88") : MONOLITH_SURFACE.keycapBorder)
    .cursor_pointer()
    .hover((h) => h.bg(MONOLITH_SURFACE.keycapBgHover).border_color(withAlpha(podAccent, "aa")))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => deck.openWorkerDossier(w, allWorkers, mainTouched))
    // 1px top specular bevel & bottom shadow edge
    .child(div().absolute().top(0).left(0).right(0).h(1).bg(MONOLITH_SURFACE.keycapTopEdge))
    .child(div().absolute().bottom(0).left(0).right(0).h(1).bg(MONOLITH_SURFACE.keycapBotEdge))
    // Left 3px pulsing role/status blade
    .child(
      div()
        .absolute()
        .left(0)
        .top(0)
        .bottom(0)
        .w(3)
        .bg(podAccent)
        .when(!isQueued && mp.ambient, (b) =>
          b.loop("opacity", {
            from: 0.42,
            to: 1.0,
            period: isBlocked ? 680 : 1150,
            easing: "ease-in-out",
          }),
        ),
    )
    // Role short code
    .child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(7.5)
        .font_bold()
        .text_color(roleCol)
        .child(roleShort),
    )
    // Concise stripped callsign
    .child(
      div()
        .flex_1()
        .min_w(0)
        .font_family(monoFont())
        .text_size(8.5)
        .font_bold()
        .text_color(isQueued ? "#8b929e" : pal.ink)
        .truncate()
        .child(displayCallsign.toUpperCase()),
    )
    // Live tool verb badge
    .child(
      div()
        .flex_none()
        .px(3)
        .py(0.5)
        .bg(withAlpha(toolCol, "1a"))
        .font_family(monoFont())
        .text_size(6.5)
        .font_bold()
        .text_color(toolCol)
        .child(isQueued ? "WAIT" : toolBadge.verb),
    )
    // Elapsed time
    .child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(7.5)
        .font_bold()
        .text_color(statusCol)
        .child(statusText),
    )
    // Animated 2px bottom progress / context pulse rail
    .child(
      div()
        .absolute()
        .left(3)
        .right(0)
        .bottom(0)
        .h(2)
        .bg("#050608e0")
        .child(
          div()
            .id(`deck-worker-ctx-${key}`)
            .h_full()
            .w(
              ctxPct !== null && ctxPct > 0
                ? `${Math.max(8, Math.min(100, ctxPct)).toFixed(1)}%`
                : isVerifying
                  ? "100%"
                  : "40%",
            )
            .bg(ctxPct !== null && ctxPct > 0 ? ctxCol : withAlpha(podAccent, "88"))
            .when(!isQueued && mp.ambient, (bar) =>
              bar.loop("opacity", {
                from: 0.45,
                to: 1.0,
                period: isBlocked ? 700 : 1350,
                easing: "ease-in-out",
              }),
            ),
        ),
    );

  return div()
    .flex_1()
    .min_w(0)
    .child(
      wrapLazyHarnessLens(deck, {
        id: `deck-live-lens-${key}`,
        anchor: "top_left",
        trigger: pod,
        buildContent: buildLens,
      }),
    );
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
 * Row 2: Tactile 14px Unit Magazine Block (`▮▮▮▯▮▮▮▮✕▮`) linked to HUD Reticle Readout Bar.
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
  const roleCol = resolveRoleColor(w.role, t, pal);
  const isBlockedReport = w.reportStatus === "blocked";
  const isSkipped = w.status === "skipped";
  const isOk = (w.status === "completed" || w.status === "done") && !isBlockedReport;
  const isFailed = !isOk && !isSkipped && !isBlockedReport;
  const isReticleLocked = deck?._harnessReticleKey === key;

  const durMs = typeof w.durationMs === "number" && w.durationMs > 0 ? w.durationMs : 0;
  const durRatio = maxDurMs > 0 ? Math.max(0.18, Math.min(1, durMs / maxDurMs)) : 0.45;

  const bodyBg = isReticleLocked
    ? isBlockedReport
      ? withAlpha(t.blocked, "5c")
      : isFailed
        ? withAlpha(t.ansi1, "6a")
        : isSkipped
          ? "#131720"
          : "#1c2d29"
    : isBlockedReport
      ? withAlpha(t.blocked, "38")
      : isFailed
        ? withAlpha(t.ansi1, "44")
        : isSkipped
          ? "#07090d"
          : "#111c1a";
  const hoverBorder = isBlockedReport
    ? t.blocked
    : isFailed
      ? t.ansi1
      : isSkipped
        ? pal.steel
        : t.ansi2;
  const borderCol = isReticleLocked
    ? isBlockedReport || isFailed
      ? hoverBorder
      : "#f4f2ecaa"
    : isBlockedReport
      ? withAlpha(t.blocked, "88")
      : isFailed
        ? withAlpha(t.ansi1, "99")
        : isSkipped
          ? "#ffffff22"
          : "#ffffff18";

  return div()
    .id(`deck-settled-${key}`)
    .relative()
    .w(15)
    .h(14)
    .flex_none()
    .overflow_hidden()
    .bg(bodyBg)
    .border_1()
    .border_color(borderCol)
    .cursor_pointer()
    .flex()
    .items_center()
    .justify_center()
    .hover((h) => h.border_color(hoverBorder).bg(isFailed ? withAlpha(t.ansi1, "66") : isBlockedReport ? withAlpha(t.blocked, "55") : "#192925"))
    .on_hover((over, cx) => {
      if (over === true && deck._harnessReticleKey !== key) {
        deck._harnessReticleKey = key;
        cx.notify();
      }
    })
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => deck.openWorkerDossier(w, allWorkers, mainTouched))
    // Top 2px role-color rail (overridden by bright white reticle cap when locked)
    .child(div().absolute().top(0).left(0).right(0).h(2).bg(isSkipped ? withAlpha(roleCol, "55") : roleCol))
    .when(isReticleLocked, (el) =>
      el.child(div().absolute().top(0).left(0).right(0).h(2).bg("#f4f2ec")),
    )
    // Subtle 1px specular sheen & bottom shadow edge
    .when(!isSkipped, (el) =>
      el
        .child(div().absolute().top(2).left(0).right(0).h(1).bg("#ffffff14"))
        .child(div().absolute().bottom(0).left(0).right(0).h(1).bg("#000000cc")),
    )
    // Outcome visual signifier inside cartridge
    .when(isOk, (el) =>
      el.child(
        div()
          .absolute()
          .left(2)
          .bottom(2)
          .h(2)
          .w(`${Math.round(durRatio * 74)}%`)
          .bg(withAlpha(t.ansi2, "cc")),
      ),
    )
    .when(isFailed, (el) =>
      el.child(
        div()
          .mt(1.5)
          .font_family(monoFont())
          .text_size(8)
          .font_bold()
          .line_height(1)
          .text_color(t.ansi1)
          .child("✕"),
      ),
    )
    .when(isBlockedReport, (el) =>
      el.child(
        div()
          .mt(1.5)
          .font_family(monoFont())
          .text_size(8)
          .font_bold()
          .line_height(1)
          .text_color(t.blocked)
          .child("!"),
      ),
    )
    .when(isSkipped, (el) =>
      el.child(
        div()
          .mt(1)
          .w(6)
          .h(1)
          .bg("#4f5662"),
      ),
    );
}

/**
 * Compact 20px HUD Optical Reticle Readout Bar directly below the Unit Magazine strip.
 */
function renderMagazineReticleBar({ deck, settledWorkers, t, pal }) {
  const reticleKey = deck._harnessReticleKey;
  const target = reticleKey
    ? settledWorkers.find((w) => workerPodKey(w) === reticleKey) || null
    : null;

  if (!target) {
    return h_flex()
      .relative()
      .w_full()
      .h(20)
      .pl(8)
      .pr(6)
      .items_center()
      .bg("#07090d")
      .border_1()
      .border_color("#ffffff16")
      .overflow_hidden()
      .child(div().absolute().top(0).bottom(0).left(0).w(2).bg(withAlpha(pal.steel, "88")))
      .child(
        div()
          .w_full()
          .min_w(0)
          .font_family(monoFont())
          .text_size(8)
          .text_color("#94a3b8")
          .truncate()
          .child(`⊹ MAGAZINE READY // ${settledWorkers.length} SETTLED · CLICK CELL FOR DOSSIER`),
      );
  }

  const isBlockedReport = target.reportStatus === "blocked";
  const isSkipped = target.status === "skipped";
  const isOk = (target.status === "completed" || target.status === "done") && !isBlockedReport;
  const statusCol = isBlockedReport
    ? t.blocked
    : isOk
      ? t.ansi2
      : isSkipped
        ? pal.steel
        : t.ansi1;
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
    .relative()
    .w_full()
    .h(20)
    .pl(8)
    .pr(6)
    .gap(5)
    .items_center()
    .bg("#07090d")
    .border_1()
    .border_color(withAlpha(statusCol, "44"))
    .overflow_hidden()
    .child(div().absolute().top(0).bottom(0).left(0).right(0).bg(withAlpha(statusCol, "10")))
    .child(div().absolute().top(0).bottom(0).left(0).w(2).bg(statusCol))
    .child(
      div()
        .w(3.5)
        .h(3.5)
        .flex_none()
        .rounded_full()
        .bg(statusCol)
        .loop("opacity", { from: 0.3, to: 1.0, period: 900, easing: "ease-in-out" }),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .font_family(monoFont())
        .text_size(8)
        .text_color("#f4f2ec")
        .truncate()
        .child(`⊹ ${roleShort} ${titleText} · ${statusLabel} · ${durLabel} · [CLICK DOSSIER]`),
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

  const hasAlert = Boolean(pendingBundle || conflictCount > 0 || verifySummary?.passed === false);
  const stripCol = hasAlert ? t.blocked : verifySummary?.passed ? t.ansi2 : pal.cool;

  return h_flex()
    .relative()
    .w_full()
    .px(6)
    .py(5)
    .gap(6)
    .items_center()
    .flex_wrap()
    .bg(hasAlert ? withAlpha(t.blocked, "14") : "#06080de8")
    .border_t(1)
    .border_color(withAlpha(stripCol, "44"))
    .when(Boolean(changelist), (el) =>
      el.child(renderMetricPill(`⬡ CL#${changelist}`, pal.cool)),
    )
    .when(totalModFiles > 0, (el) =>
      el.child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(7)
          .font_semibold()
          .text_color("#98a0ad")
          .child(`${totalModFiles}F OVL`),
      ),
    )
    .when(Boolean(verifySummary), (el) => {
      const ok = verifySummary.passed;
      const rep = verifySummary.repairTurnsUsed > 0 ? ` · R${verifySummary.repairTurnsUsed}` : "";
      return el.child(renderMetricPill(ok ? `✓ VFY${rep}` : `✕ VFY${rep}`, ok ? t.ansi2 : t.blocked));
    })
    .when(conflictCount > 0, (el) =>
      el.child(renderMetricPill(`⚠ ${conflictCount} CNF`, t.blocked)),
    )
    .child(div().flex_1())
    .when(Boolean(pendingBundle), (el) =>
      el.child(
        renderKeycap({
          id: `deck-apply-bundle-${pendingBundle}`,
          height: 16,
          px: 5,
          engaged: true,
          engagedBg: t.accent,
          engagedFg: pal.inkOnPlate,
          onMouseDown: (_e, cx) => cx.stop_propagation(),
          onClick: (_e, cx) => {
            cx.stop_propagation();
            deck.applyOverlayBundle?.(pendingBundle, changelist, cx);
          },
          child: div()
            .font_family(monoFont())
            .text_size(7)
            .font_bold()
            .text_color(pal.inkOnPlate)
            .child("APPLY ▸"),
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
    .border_t(1)
    .border_color("#ffffff0e")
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
              .bg("#ffffff0c")
              .font_family(monoFont())
              .text_size(6.5)
              .text_color("#98a0ad")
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
                .text_color(liveZoom ? headerAccent : "#8b929e")
                .child(liveZoom ? "WAVE" : "ALL"),
            }),
          ),
        )
        .child(
          div()
            .px(3)
            .bg(peakConcurrency >= 2 ? withAlpha(headerAccent, "1c") : "#ffffff0c")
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
            .text_color("#8b929e")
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
            )
            .when(hasLive && mp.ambient && Boolean(deck.seqTrackWidth) && deck.seqTrackWidth > 44, (el) => {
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

            if (!workerObj) return rowEl;
            return wrapLazyHarnessLens(deck, {
              id: `deck-seq-lens-${laneKey}`,
              anchor: "top_left",
              trigger: rowEl,
              wrapTrigger: true,
              buildContent: () =>
                renderWorkerOpticalLens({
                  deck,
                  w: workerObj,
                  allWorkers: workers,
                  mainTouched: deck.currentTelemetry()?.touched ?? null,
                  now,
                  t,
                  pal,
                }),
            });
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

  const wingBlocked = resolvedWorkerCounts.blocked > 0;
  const wingLive = resolvedWorkerCounts.live > 0;
  const chamberAccent = wingBlocked
    ? t.blocked
    : wingLive
      ? t.working
      : resolvedWorkerCounts.settled > 0
        ? t.accent
        : pal.cool;

  const canShowSeq = workers.length >= 2;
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
  const bayStatusLabel = wingBlocked
    ? `${resolvedWorkerCounts.blocked} BLOCKED`
    : wingLive
      ? `${resolvedWorkerCounts.live} LIVE`
      : "STANDBY";
  const bayStatusCol = wingBlocked
    ? t.blocked
    : wingLive
      ? t.working
      : "#6d7583";
  const baySummaryLabel =
    wingLive || wingBlocked
      ? resolvedWorkerCounts.settled > 0
        ? `${resolvedWorkerCounts.live}L · ${resolvedWorkerCounts.settled}D`
        : roleCount > 0
          ? `${roleCount} ${roleCount === 1 ? "ROLE" : "ROLES"}`
          : ""
      : resolvedWorkerCounts.settled > 0
        ? `${resolvedWorkerCounts.settled} DONE`
        : roleCount > 0
          ? `${roleCount} ${roleCount === 1 ? "ROLE" : "ROLES"}`
          : "";

  const maxSettledDurMs = settledWorkers.reduce(
    (mx, w) => Math.max(mx, typeof w.durationMs === "number" && w.durationMs > 0 ? w.durationMs : 0),
    0,
  );
  const hasRow2 = settledWorkers.length > 0;

  // Compact icon keycaps on right end of magazine row
  const seqToggleKey = canShowSeq
    ? wrapLazyHarnessLens(deck, {
        id: "deck-seq-toggle-lens",
        anchor: "top_left",
        trigger: renderKeycap({
          id: "deck-harness-mode-seq",
          height: 15,
          px: 4,
          engaged: viewMode === "seq",
          engagedBg: chamberAccent,
          engagedFg: pal.inkOnPlate,
          active: viewMode === "seq",
          accentCol: chamberAccent,
          onMouseDown: (_e, cx) => cx.stop_propagation(),
          onClick: (_e, cx) => {
            cx.stop_propagation();
            deck.harnessViewMode = viewMode === "seq" ? "pods" : "seq";
            cx.notify();
          },
          child: div()
            .font_family(monoFont())
            .text_size(8.5)
            .font_bold()
            .line_height(1)
            .text_color(viewMode === "seq" ? pal.inkOnPlate : "#9ea4b0")
            .child("◫"),
        }),
        buildContent: () =>
          renderOpticalLensShell({
            width: 220,
            accentCol: chamberAccent,
            eyebrow: "VIEW // SEQUENCER",
            title: viewMode === "seq" ? "CHRONO SEQ ACTIVE" : "TOGGLE CHRONO SEQ",
            badge: `${workers.length} RUNS`,
            t,
            pal,
            body: div()
              .text_size(8.5)
              .line_height(1.25)
              .text_color("#9ea4b0")
              .child("Switch between compact dock view and parallel timeline lanes."),
          }),
      })
    : null;

  const purgeKey = cleanableAddrs.length > 0
    ? wrapLazyHarnessLens(deck, {
        id: "deck-purge-lens",
        anchor: "top_left",
        trigger: renderKeycap({
          id: "deck-harness-clean",
          height: 15,
          px: 4,
          active: true,
          accentCol: t.ansi1,
          onMouseDown: (_e, cx) => cx.stop_propagation(),
          onClick: (_ev, cx) => {
            cx.stop_propagation();
            deck.cleanSettledWorkers(cleanableAddrs, cx);
          },
          child: div()
            .font_family(monoFont())
            .text_size(8.5)
            .font_bold()
            .line_height(1)
            .text_color(t.ansi1)
            .child(deck.cleaningWorkers ? "…" : "✕"),
        }),
        buildContent: () =>
          renderOpticalLensShell({
            width: 240,
            accentCol: t.ansi1,
            eyebrow: "CLEANUP // PANES",
            title: `PURGE ${cleanableAddrs.length} SETTLED`,
            badge: "RO",
            t,
            pal,
            body: div()
              .text_size(8.5)
              .line_height(1.25)
              .text_color("#9ea4b0")
              .child(`Close ${cleanableAddrs.length} settled read-only worker pane(s).`),
            footer: renderLensActionButton({
              id: "deck-lens-btn-purge",
              label: "PURGE",
              danger: true,
              onClick: (_ev, cx) => deck.cleanSettledWorkers(cleanableAddrs, cx),
              t,
              pal,
            }),
          }),
      })
    : null;

  const abortSwarmKey = hasLiveInproc
    ? wrapLazyHarnessLens(deck, {
        id: "deck-abort-swarm-lens",
        anchor: "top_left",
        trigger: renderKeycap({
          id: "deck-harness-abort-swarm",
          height: 15,
          px: 4,
          active: true,
          accentCol: t.ansi1,
          onMouseDown: (_e, cx) => cx.stop_propagation(),
          onClick: (_e, cx) => {
            cx.stop_propagation();
            deck.abortMainTurn(cx);
          },
          child: div()
            .font_family(monoFont())
            .text_size(8)
            .font_bold()
            .line_height(1)
            .text_color(t.ansi1)
            .child("◼"),
        }),
        buildContent: () =>
          renderOpticalLensShell({
            width: 230,
            accentCol: t.ansi1,
            eyebrow: "SWARM // CONTROL",
            title: "ABORT INPROC SWARM",
            badge: `${swarmSummary.inprocCount} LIVE`,
            t,
            pal,
            body: div()
              .text_size(8.5)
              .line_height(1.25)
              .text_color("#9ea4b0")
              .child("Send soft-abort (abort_turn) to active inproc workers."),
            footer: renderLensActionButton({
              id: "deck-lens-btn-abort-swarm",
              label: "ABORT ◼",
              danger: true,
              onClick: (_e, cx) => deck.abortMainTurn(cx),
              t,
              pal,
            }),
          }),
      })
    : null;

  const hasActionKeys = Boolean(abortSwarmKey || seqToggleKey || purgeKey);
  const compactBayHeader = chamberWidth < 250 || (hasActionKeys && chamberWidth < 270);
  const hasActiveOrBlocked = liveWorkers.length > 0 || blockedWorkers.length > 0;
  const bay2Active = wingLive || wingBlocked || hasActiveOrBlocked;
  const bay2ActiveCol = wingBlocked ? t.blocked : wingLive ? t.working : t.accent;
  const bay2Pulse =
    hasActiveOrBlocked && mp.ambient
      ? {
          from: 0.3,
          to: 1.0,
          period: wingBlocked ? 700 : 1200,
          easing: "ease-in-out",
        }
      : null;

  return v_flex()
    .id("deck-harness-visor")
    .relative()
    .w_full()
    .gap(10)
    // Unified 18px Bay 02 Mecha Header Row
    .child(
      renderBayHeader({
        id: "deck-bay02-header",
        index: "02",
        label: compactBayHeader ? "HARNESS" : "HARNESS BAY",
        active: bay2Active,
        activeCol: bay2ActiveCol,
        right: [
          !compactBayHeader && baySummaryLabel && !bay2Active
            ? div()
                .flex_none()
                .font_family(monoFont())
                .text_size(7)
                .font_bold()
                .line_height(1)
                .text_color("#6d7583")
                .child(baySummaryLabel)
            : null,
          abortSwarmKey,
          seqToggleKey,
          purgeKey,
          renderBayStatusPill({
            label: bayStatusLabel,
            color: bay2Active ? bayStatusCol : "#6d7583",
            dotColor: bay2Active ? bayStatusCol : "#525a68",
            borderColor: bay2Active ? withAlpha(bayStatusCol, "55") : "#ffffff14",
            pulse: bay2Pulse,
          }),
        ],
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
                h_flex()
                  .w_full()
                  .px(8)
                  .py(4)
                  .gap(6)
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
                      .text_size(7)
                      .font_bold()
                      .text_color(t.ansi3 ?? t.working)
                      .truncate()
                      .child(
                        `VERIFY // ${swarmSummary.verifyStatus || "RECONCILING OVERLAY"}`,
                      ),
                  ),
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
            .border_color("#ffffff0e")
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
