import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list, TextView, Input, InputState } from "gpui-base";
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
  checking,
} from "herdr";
import {
  safeTerminalFileId,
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
  formatTokPerSec,
  formatTtft,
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
  phaseFramesSpec,
  computeScannerRange,
  computeTierSliderLayout,
  computePhaseAmbientKind,
  computeRoleGridColumns,
  summarizeRoleWorkers,
  computeSequencerPeakConcurrency,
  computeSequencerBarLayout,
  formatSequencerRuler,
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

function agentStatusMark(status, t, compact = false, mp = null) {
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
  let bg = Background.linear_gradient(angle, fromColor, toColor);
  if (typeof bg.color_space === "function") bg = bg.color_space("oklab");
  return globalThis.window
    .paint_path(rect, bg)
    .absolute()
    .inset_0();
}

function renderSlashOverlay(color, width = 1.5, interval = 8) {
  if (!globalThis.window?.paint_path || !Background?.pattern_slash) {
    return div().absolute().inset_0();
  }
  const rect = PathBuilder.fill()
    .move_to("0%", "0%")
    .line_to("100%", "0%")
    .line_to("100%", "100%")
    .line_to("0%", "100%")
    .close()
    .build();
  return globalThis.window
    .paint_path(rect, Background.pattern_slash(color, width, interval))
    .absolute()
    .inset_0();
}

function buildChamferVertices(cutX = 4, cutY = 12, insetX = 0, insetY = 0) {
  const cx = Math.max(0, Math.min(45, cutX));
  const cy = Math.max(0, Math.min(45, cutY));
  const ix = Math.max(0, Math.min(4, insetX));
  const iy = Math.max(0, Math.min(6, insetY));
  const x0 = ix;
  const x1 = 100 - ix;
  const y0 = iy;
  const y1 = 100 - iy;
  return [
    [`${x0.toFixed(2)}%`, `${y0.toFixed(2)}%`],
    [`${Math.max(x0, x1 - cx).toFixed(2)}%`, `${y0.toFixed(2)}%`],
    [`${x1.toFixed(2)}%`, `${Math.min(y1, y0 + cy).toFixed(2)}%`],
    [`${x1.toFixed(2)}%`, `${y1.toFixed(2)}%`],
    [`${Math.min(x1, x0 + cx).toFixed(2)}%`, `${y1.toFixed(2)}%`],
    [`${x0.toFixed(2)}%`, `${Math.max(y0, y1 - cy).toFixed(2)}%`],
  ];
}

function buildPolygonFill(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return null;
  let pb = PathBuilder.fill().move_to(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    pb = pb.line_to(pts[i][0], pts[i][1]);
  }
  return pb.close().build();
}

function renderChamferFrame({
  cutX = 4,
  cutY = 12,
  fillFrom,
  fillTo = null,
  fillAngle = 135,
  borderCol,
  accentCol = null,
  borderW = 1,
  leftRailCol = null,
  leftRailPulse = false,
  slashCol = null,
  checkerCol = null,
  specularRim = true,
}) {
  if (!globalThis.window?.paint_path) {
    return div()
      .absolute()
      .inset_0()
      .bg(fillFrom)
      .border_1()
      .border_color(borderCol);
  }
  const ix = Math.max(0.28, Math.min(1.2, cutX * 0.065));
  const iy = Math.max(0.28, Math.min(1.8, cutY * 0.065));
  const verts = buildChamferVertices(cutX, cutY, ix, iy);
  const [x0, y0] = verts[0];
  const polyFill = buildPolygonFill(verts);
  const polyStroke = buildStrokePath(verts, borderW, true);

  let fillBg = fillFrom;
  if (fillTo && Background?.linear_gradient) {
    fillBg = Background.linear_gradient(fillAngle, fillFrom, fillTo);
    if (typeof fillBg.color_space === "function") fillBg = fillBg.color_space("oklab");
  }

  let specularPath = null;
  let specularBg = "#ffffff1c";
  if (specularRim) {
    specularPath = buildStrokePath([verts[0], verts[1], verts[2]], 1.0, false);
    if (Background?.linear_gradient) {
      specularBg = Background.linear_gradient(90, "#ffffff1c", "#ffffff00");
      if (typeof specularBg.color_space === "function") specularBg = specularBg.color_space("oklab");
    }
  }

  let bevelTopRight = null;
  let bevelBottomLeft = null;
  let cornerTopLeft = null;
  let leftEmitterRail = null;
  const tlY = Math.min(38, Math.max(12, cutY * 1.8));
  const tlX = Math.min(20, Math.max(6, cutX * 2.2));

  if (leftRailCol) {
    // Continuous mitered vector rail: bottom-left bevel -> left edge -> 90° top-left corner
    leftEmitterRail = buildStrokePath(
      [verts[4], verts[5], verts[0], [`${tlX.toFixed(2)}%`, y0]],
      2.0,
      false,
    );
  }

  if (accentCol) {
    bevelTopRight = buildStrokePath([verts[1], verts[2]], 1.7, false);
    if (!leftRailCol) {
      bevelBottomLeft = buildStrokePath([verts[4], verts[5]], 1.7, false);
      cornerTopLeft = buildStrokePath(
        [
          [x0, `${tlY.toFixed(2)}%`],
          [x0, y0],
          [`${tlX.toFixed(2)}%`, y0],
        ],
        1.6,
        false,
      );
    }
  }

  return div()
    .absolute()
    .inset_0()
    .when(Boolean(polyFill), (el) =>
      el.child(globalThis.window.paint_path(polyFill, fillBg).absolute().inset_0()),
    )
    .when(Boolean(polyFill && checkerCol && Background?.checkerboard), (el) =>
      el.child(
        globalThis.window
          .paint_path(polyFill, Background.checkerboard(checkerCol, 4))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(polyFill && slashCol && Background?.pattern_slash), (el) =>
      el.child(
        globalThis.window
          .paint_path(polyFill, Background.pattern_slash(slashCol, 1.4, 8))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(polyStroke), (el) =>
      el.child(globalThis.window.paint_path(polyStroke, borderCol).absolute().inset_0()),
    )
    .when(Boolean(specularPath), (el) =>
      el.child(globalThis.window.paint_path(specularPath, specularBg).absolute().inset_0()),
    )
    .when(Boolean(bevelTopRight), (el) =>
      el.child(globalThis.window.paint_path(bevelTopRight, accentCol).absolute().inset_0()),
    )
    .when(Boolean(bevelBottomLeft), (el) =>
      el.child(globalThis.window.paint_path(bevelBottomLeft, accentCol).absolute().inset_0()),
    )
    .when(Boolean(cornerTopLeft), (el) =>
      el.child(globalThis.window.paint_path(cornerTopLeft, accentCol).absolute().inset_0()),
    )
    .when(Boolean(leftEmitterRail), (el) =>
      el.child(
        globalThis.window
          .paint_path(leftEmitterRail, leftRailCol)
          .absolute()
          .inset_0()
          .when(leftRailPulse, (r) =>
            r.loop("opacity", { from: 0.45, to: 1.0, period: 1300, easing: "ease-in-out" }),
          ),
      ),
    );
}

function renderDashedBusLine(lineCol, nodeCol = null, opts = null) {
  const active = Boolean(opts?.active);
  const packetCol = opts?.packetCol || nodeCol || lineCol;
  const mp = opts?.mp ?? null;
  const canPaint = Boolean(globalThis.window?.paint_path);
  let dashPath = null;
  if (canPaint) {
    let pb = PathBuilder.stroke(1.0);
    if (typeof pb.dash_array === "function") pb = pb.dash_array([4, 3]);
    dashPath = pb.move_to("0%", "50%").line_to("100%", "50%").build();
  }
  const dotColor = nodeCol || lineCol;
  return h_flex()
    .flex_1()
    .min_w(8)
    .mx(2)
    .items_center()
    .gap(2)
    .child(div().size(2.5).flex_none().bg(dotColor))
    .child(
      div()
        .relative()
        .flex_1()
        .h(6)
        .overflow_hidden()
        .when(Boolean(dashPath), (el) =>
          el.child(globalThis.window.paint_path(dashPath, lineCol).absolute().inset_0()),
        )
        .when(!dashPath, (el) =>
          el.child(div().absolute().top(2.5).left(0).right(0).h(1).bg(lineCol)),
        )
        .when(active && Boolean(mp?.ambient), (el) =>
          el.child(
            div()
              .absolute()
              .top(2)
              .left(0)
              .w(10)
              .h(2)
              .bg(packetCol)
              .loop("left", { from: 0, to: 64, period: 1600, easing: "ease-in-out" }),
          ),
        ),
    )
    .child(div().size(2.5).flex_none().bg(dotColor));
}

function renderScannerLaser(color, containerWidth = 240, width = 64, period = 2100) {
  const { from, to } = computeScannerRange(containerWidth, width, 4);
  return div()
    .absolute()
    .top(0)
    .left(from)
    .w(width)
    .h(1.5)
    .loop("left", { from, to, period, easing: "ease-in-out" })
    .child(renderGradientOverlay(90, withAlpha(color, "00"), color))
    .child(
      div()
        .absolute()
        .top(0)
        .right(0)
        .w(12)
        .h_full()
        .bg("#ffffffaa"),
    );
}

function renderHudCorners(color, size = 5) {
  return div()
    .absolute()
    .inset_0()
    .child(div().absolute().top(0).left(0).size(size).border_t(1).border_l(1).border_color(color))
    .child(div().absolute().top(0).right(0).size(size).border_t(1).border_r(1).border_color(color))
    .child(div().absolute().bottom(0).left(0).size(size).border_b(1).border_l(1).border_color(color))
    .child(div().absolute().bottom(0).right(0).size(size).border_b(1).border_r(1).border_color(color));
}

function buildStrokePath(points, strokeW, closed = false, dashArray = null) {
  if (!Array.isArray(points) || points.length < 2) return null;
  let pb = PathBuilder.stroke(strokeW);
  if (Array.isArray(dashArray) && typeof pb.dash_array === "function") {
    pb = pb.dash_array(dashArray);
  }
  pb = pb.move_to(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    pb = pb.line_to(points[i][0], points[i][1]);
  }
  if (closed) pb = pb.close();
  return pb.build();
}

function toPctPoints(points, w, h) {
  return points.map(([x, y]) => [
    `${((x / w) * 100).toFixed(2)}%`,
    `${((y / h) * 100).toFixed(2)}%`,
  ]);
}

const toLayoutPx = (px) => px / Math.max(0.25, Number(settings()?.zoom) || 1);

function renderAvionicsGauge({
  pct,
  tokensText,
  winText,
  color,
  secondaryColor,
  isWorking,
  t,
  ts = DECK_TYPE_SCALE,
  mp = null,
}) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const w = 84;
  const h = 82;
  const cx = 42;
  const cy = 40;
  const startDeg = 140;
  const totalSweep = 260;
  const arcR = 27.5;
  const innerR = 20.5;
  const hasValue = typeof pct === "number" && Number.isFinite(pct) && pct > 0;
  const clampedPct = hasValue ? Math.max(0, Math.min(100, pct)) : 0;
  const valSweep = hasValue ? Math.max(7, (clampedPct / 100) * totalSweep) : 0;
  const motion = mp ?? motionPolicy("full");

  const trackPts = canPaint
    ? toPctPoints(
        sampleArcPoints({ cx, cy, radius: arcR, startDeg, sweepDeg: totalSweep, steps: 34 }),
        w,
        h,
      )
    : [];
  const trackPath = trackPts.length >= 2 ? buildStrokePath(trackPts, 4.4, false) : null;

  const innerPts = canPaint
    ? toPctPoints(
        sampleArcPoints({ cx, cy, radius: innerR, startDeg, sweepDeg: totalSweep, steps: 28 }),
        w,
        h,
      )
    : [];
  const innerPath = innerPts.length >= 2 ? buildStrokePath(innerPts, 1.1, false, [3, 3]) : null;

  const valPts =
    canPaint && hasValue
      ? toPctPoints(
          sampleArcPoints({ cx, cy, radius: arcR, startDeg, sweepDeg: valSweep, steps: 32 }),
          w,
          h,
        )
      : [];
  const glowPath = valPts.length >= 2 ? buildStrokePath(valPts, 10.0, false) : null;
  const valPath = valPts.length >= 2 ? buildStrokePath(valPts, 4.2, false) : null;

  const tipRad = ((startDeg + valSweep) * Math.PI) / 180;
  const tipPts =
    canPaint && hasValue
      ? toPctPoints(
          [
            [cx + Math.cos(tipRad) * (arcR - 3.2), cy + Math.sin(tipRad) * (arcR - 3.2)],
            [cx + Math.cos(tipRad) * (arcR + 3.4), cy + Math.sin(tipRad) * (arcR + 3.4)],
          ],
          w,
          h,
        )
      : [];
  const tipPath = tipPts.length >= 2 ? buildStrokePath(tipPts, 1.75, false) : null;

  let arcBg = color;
  if (canPaint && Background?.linear_gradient) {
    arcBg = Background.linear_gradient(135, color, secondaryColor || color);
    if (typeof arcBg.color_space === "function") arcBg = arcBg.color_space("oklab");
  }

  const pctNum = pct !== null && pct !== undefined ? String(Math.round(clampedPct)) : "—";

  return div()
    .relative()
    .w(w)
    .h(h)
    .flex_none()
    // Outer gyroscope SVG tick ring aligned to exact (cx, cy) center
    .child(
      svg("mods/pi-deck/icons/reactor-ticks.svg")
        .absolute()
        .left(cx - 39)
        .top(cy - 39)
        .size(78)
        .text_color(withAlpha(color, isWorking ? "88" : "3d"))
        .when(motion.spin && (isWorking || motion.ambient), (s) =>
          s.spin(isWorking ? 4500 : 18000),
        ),
    )
    .when(Boolean(innerPath), (el) =>
      el.child(
        globalThis.window
          .paint_path(innerPath, withAlpha(isWorking ? t.working : t.accent, "50"))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(trackPath), (el) =>
      el.child(
        globalThis.window
          .paint_path(trackPath, withAlpha(t.background, "f2"))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(glowPath), (el) =>
      el.child(
        globalThis.window
          .paint_path(glowPath, withAlpha(color, "32"))
          .absolute()
          .inset_0()
          .when(isWorking && motion.ambient, (g) =>
            g.loop("opacity", { from: 0.4, to: 1.0, period: 1400, easing: "ease-in-out" }),
          ),
      ),
    )
    .when(Boolean(valPath), (el) =>
      el.child(globalThis.window.paint_path(valPath, arcBg).absolute().inset_0()),
    )
    .when(Boolean(tipPath), (el) =>
      el.child(globalThis.window.paint_path(tipPath, t.foreground).absolute().inset_0()),
    )
    .when(!canPaint, (el) =>
      el.child(
        div()
          .absolute()
          .left(11)
          .top(9)
          .size(62)
          .rounded_full()
          .border(4)
          .border_color(hasValue ? color : t.raised),
      ),
    )
    // Center readout (percentage cleanly centered at cy - 2)
    .child(
      h_flex()
        .absolute()
        .top(0)
        .left(0)
        .right(0)
        .h(76)
        .items_center()
        .justify_center()
        .child(
          h_flex()
            .items_baseline()
            .gap(0.5)
            .child(
              div()
                .font_family(monoFont())
                .text_size(ts.hero)
                .line_height(1.05)
                .font_extrabold()
                .text_color(pct !== null && pct !== undefined ? t.foreground : t.dim)
                .child(pctNum),
            )
            .when(pct !== null && pct !== undefined, (el) =>
              el.child(
                div()
                  .font_family(monoFont())
                  .text_size(ts.micro)
                  .font_bold()
                  .text_color(color)
                  .child("%"),
              ),
            ),
        ),
    )
    // Bottom docked token capacity plate (two-tone split)
    .child(
      h_flex()
        .absolute()
        .bottom(0)
        .left(0)
        .right(0)
        .justify_center()
        .child(
          h_flex()
            .px(4)
            .py(0.5)
            .bg(withAlpha(t.background, "d8"))
            .border_t(1)
            .border_color(withAlpha(color, "55"))
            .font_family(monoFont())
            .text_size(ts.micro)
            .font_medium()
            .items_center()
            .child(div().text_color(t.foreground).child(tokensText))
            .child(div().text_color(t.dim).child("/"))
            .child(div().text_color(t.muted).child(winText)),
        ),
    );
}

function renderOscilloscopeVisor({
  osc,
  turns,
  toolCalls,
  toolErrors,
  freshness,
  isWorking,
  t,
  ts = DECK_TYPE_SCALE,
  mp = null,
  visorWidth = 220,
}) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const waveCol = isWorking ? t.working : t.accent;
  const altCol = t.ansi6 || t.accent;
  const pts = osc.normalized;
  const motion = mp ?? motionPolicy("full");
  const safeVisorW = typeof visorWidth === "number" && Number.isFinite(visorWidth) && visorWidth > 40 ? visorWidth : 220;

  let areaPath = null;
  let glowStroke = null;
  let crestStroke = null;
  let midGridStroke = null;
  let lastCoord = null;
  const stemEls = [];

  if (canPaint && pts.length >= 2) {
    const coords = pts.map((v, i) => {
      const xPct = (i / (pts.length - 1)) * 100;
      const yPct = 90 - v * 50;
      return [xPct, yPct];
    });
    lastCoord = coords[coords.length - 1];

    const appendSmoothCurve = (pb) => {
      pb = pb.move_to(`${coords[0][0].toFixed(1)}%`, `${coords[0][1].toFixed(1)}%`);
      for (let i = 1; i < coords.length; i++) {
        const [x0, y0] = coords[i - 1];
        const [x1, y1] = coords[i];
        const mx = ((x0 + x1) / 2).toFixed(1);
        pb = pb.cubic_bezier_to(
          `${x1.toFixed(1)}%`,
          `${y1.toFixed(1)}%`,
          `${mx}%`,
          `${y0.toFixed(1)}%`,
          `${mx}%`,
          `${y1.toFixed(1)}%`,
        );
      }
      return pb;
    };

    areaPath = appendSmoothCurve(PathBuilder.fill())
      .line_to("100%", "100%")
      .line_to("0%", "100%")
      .close()
      .build();

    glowStroke = appendSmoothCurve(PathBuilder.stroke(4.5)).build();
    crestStroke = appendSmoothCurve(PathBuilder.stroke(1.8)).build();

    let gridPb = PathBuilder.stroke(1.0);
    if (typeof gridPb.dash_array === "function") gridPb = gridPb.dash_array([3, 4]);
    midGridStroke = gridPb.move_to("0%", "64%").line_to("100%", "64%").build();

    // Discrete vertical spectrum stems under the Bezier wave
    if (osc.hasSignal) {
      for (let i = 1; i < coords.length - 1; i++) {
        const [x, y] = coords[i];
        const stem = buildStrokePath(
          [
            [`${x.toFixed(1)}%`, `${y.toFixed(1)}%`],
            [`${x.toFixed(1)}%`, "96%"],
          ],
          1.0,
          false,
        );
        if (stem) {
          stemEls.push(
            globalThis.window
              .paint_path(stem, withAlpha(waveCol, "26"))
              .absolute()
              .inset_0(),
          );
        }
      }
    }
  }

  let fillBg = withAlpha(waveCol, osc.hasSignal ? "38" : "14");
  let lineBg = waveCol;
  if (canPaint && Background?.linear_gradient) {
    fillBg = Background.linear_gradient(
      180,
      withAlpha(waveCol, osc.hasSignal ? "4c" : "18"),
      withAlpha(waveCol, "02"),
    );
    if (typeof fillBg.color_space === "function") fillBg = fillBg.color_space("oklab");

    lineBg = Background.linear_gradient(90, withAlpha(altCol, "dd"), waveCol);
    if (typeof lineBg.color_space === "function") lineBg = lineBg.color_space("oklab");
  }

  const tipTxt = osc.peak
    ? `Spectrum & throughput waveform · Peak ${formatTokPerSec(osc.peak)}`
    : "Spectrum & throughput visor (standby)";

  const playheadTop = lastCoord ? Math.max(4, Math.min(34, Math.round((lastCoord[1] / 100) * 42))) : 20;

  return div()
    .relative()
    .w_full()
    .h(42)
    .overflow_hidden()
    .tooltip(tipTxt)
    .child(
      renderChamferFrame({
        cutX: 2.8,
        cutY: 16,
        fillFrom: withAlpha(t.background, "f4"),
        fillTo: withAlpha(t.surface, "dd"),
        fillAngle: 180,
        borderCol: withAlpha(t.border, "bb"),
        accentCol: isWorking ? t.working : withAlpha(t.accent, "77"),
        checkerCol: "#ffffff04",
      }),
    )
    // Graticule time-base divisions
    .child(div().absolute().top(0).bottom(0).left("25%").w(1).bg(withAlpha(t.border, "22")))
    .child(div().absolute().top(0).bottom(0).left("50%").w(1).bg(withAlpha(t.border, "30")))
    .child(div().absolute().top(0).bottom(0).left("75%").w(1).bg(withAlpha(t.border, "22")))
    .when(Boolean(midGridStroke), (el) =>
      el.child(
        globalThis.window
          .paint_path(midGridStroke, withAlpha(t.border, "50"))
          .absolute()
          .inset_0(),
      ),
    )
    // Subtle vertical scan sweep beam while working
    .when(isWorking && motion.ambient, (el) =>
      el.child(
        div()
          .absolute()
          .top(0)
          .bottom(0)
          .left(0)
          .w(28)
          .loop("left", {
            from: 0,
            to: Math.max(40, safeVisorW - 28),
            period: 2600,
            easing: "linear",
          })
          .child(renderGradientOverlay(90, withAlpha(waveCol, "00"), withAlpha(waveCol, "14"))),
      ),
    )
    .when(Boolean(areaPath), (el) =>
      el.child(globalThis.window.paint_path(areaPath, fillBg).absolute().inset_0()),
    )
    .children(stemEls)
    .when(Boolean(glowStroke), (el) =>
      el.child(
        globalThis.window
          .paint_path(glowStroke, withAlpha(waveCol, osc.hasSignal ? "30" : "10"))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(crestStroke), (el) =>
      el.child(globalThis.window.paint_path(crestStroke, lineBg).absolute().inset_0()),
    )
    // Dual-layer live playhead reticle at rightmost sample point
    .when(pts.length > 0 && isWorking, (el) =>
      el.child(
        div()
          .absolute()
          .right(3)
          .top(playheadTop - 4)
          .size(8)
          .flex()
          .items_center()
          .justify_center()
          .child(
            div()
              .absolute()
              .inset_0()
              .rounded_full()
              .bg(withAlpha(waveCol, "44"))
              .when(motion.ambient, (h) =>
                h.loop("opacity", { from: 0.2, to: 0.9, period: 1100, easing: "ease-in-out" }),
              ),
          )
          .child(div().size(3.5).rounded_full().bg("#ffffff")),
      ),
    )
    // Floating FUI telemetry overlay
    .child(
      h_flex()
        .absolute()
        .top(3.5)
        .left(7)
        .right(8)
        .gap(4)
        .items_center()
        .child(
          div()
            .font_family(monoFont())
            .text_size(ts.micro)
            .font_bold()
            .text_color(waveCol)
            .when(isWorking && motion.ambient, (d) =>
              d.loop("opacity", { from: 0.35, to: 1.0, period: 1000, easing: "ease-in-out" }),
            )
            .child("◈"),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(ts.micro)
            .font_bold()
            .text_color(t.foreground)
            .child(`${turns}T`),
        )
        .when(toolCalls > 0, (el) =>
          el.child(
            h_flex()
              .gap(2.5)
              .items_center()
              .font_family(monoFont())
              .text_size(ts.micro)
              .child(div().text_color(withAlpha(waveCol, "aa")).child("//"))
              .child(div().text_color(t.muted).child(`${toolCalls} OPS`))
              .when(toolErrors > 0, (e) =>
                e.child(
                  div()
                    .px(3)
                    .bg(withAlpha(t.blocked, "28"))
                    .border_l(1.5)
                    .border_color(t.blocked)
                    .text_size(ts.micro)
                    .font_bold()
                    .text_color(t.blocked)
                    .child(`${toolErrors}E`),
                ),
              ),
          ),
        )
        .child(div().flex_1())
        .when(Boolean(osc.peak), (el) =>
          el.child(
            div()
              .font_family(monoFont())
              .text_size(ts.micro)
              .font_bold()
              .text_color(waveCol)
              .child(`PK ${formatTokPerSec(osc.peak)}`),
          ),
        )
        .when(freshness?.stale, (el) =>
          el.child(
            div()
              .px(3.5)
              .bg(withAlpha(t.ansi3, "28"))
              .font_family(monoFont())
              .text_size(ts.micro)
              .font_bold()
              .text_color(t.ansi3)
              .child(`STALE ${freshness.label}`),
          ),
        )
        .when(!freshness?.stale && Boolean(freshness?.label), (el) =>
          el.child(
            div()
              .font_family(monoFont())
              .text_size(ts.micro)
              .text_color(t.muted)
              .child(freshness.label),
          ),
        ),
    );
}

function renderContextRing(pct, size, strokeW, color, trackColor, labelText, labelSize, t) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const radius = (size - strokeW) / 2;
  const trackPts = canPaint
    ? toPctPoints(
        sampleArcPoints({
          cx: size / 2,
          cy: size / 2,
          radius,
          startDeg: -90,
          sweepDeg: 360,
          steps: 32,
        }),
        size,
        size,
      )
    : [];
  const trackPath = trackPts.length >= 2 ? buildStrokePath(trackPts, strokeW, true) : null;
  const hasValue = typeof pct === "number" && Number.isFinite(pct) && pct > 0;
  const sweepDeg = hasValue ? Math.max(8, Math.min(360, (pct / 100) * 360)) : 0;
  const valuePts =
    canPaint && hasValue
      ? toPctPoints(
          sampleArcPoints({
            cx: size / 2,
            cy: size / 2,
            radius,
            startDeg: -90,
            sweepDeg,
            steps: 32,
          }),
          size,
          size,
        )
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

function renderDiffStatBar(added, removed, t) {
  const a = Math.max(0, Number(added) || 0);
  const r = Math.max(0, Number(removed) || 0);
  const tot = a + r;
  if (tot <= 0) {
    return div().w(20).h(3.5).flex_none().bg(withAlpha(t.raised, "aa"));
  }
  const addPct = Math.max(a > 0 ? 15 : 0, Math.min(100, (a / tot) * 100));
  const remPct = Math.max(0, 100 - addPct);
  return h_flex()
    .w(22)
    .h(3.5)
    .flex_none()
    .overflow_hidden()
    .bg(withAlpha(t.background, "cc"))
    .gap(1)
    .when(addPct > 0, (el) => el.child(div().h_full().w(`${addPct.toFixed(0)}%`).bg(t.ansi2)))
    .when(remPct > 0, (el) => el.child(div().h_full().w(`${remPct.toFixed(0)}%`).bg(t.ansi1)));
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
      this.quotedReport = false;
      this.quotedReportTask = null;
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
    this.agentChanged = loadAgentChanged();
    this.pendingPins = new Map();
    this.writingPins = new Set();
    this.hoveredAgent = null;
    this.hoveredTouchedKey = null;
    this.hoveredSettledKey = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
    this.seqTrackWidth = null;
    this.panelWidth = null;
    this.cockpitWidth = null;
    this.tierRowWidth = null;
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
    this.switcherOpen = false;
    this.tierBusyCmd = null;
    this.queuedTierCmd = null;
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
        } else if (cmd === "theme") {
          this.cycleTheme(cx);
        } else if (cmd === "ledger") {
          this.openLedgerModal();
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
    if (!checking() && !this.modal && this.lastWindowTitle !== null) {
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

  sendBridgeCommand(
    targetId,
    cmdBody,
    cx,
    errorTitle = "Command failed",
    onFinally = null,
    onSuccess = null,
  ) {
    if (!targetId || !cmdBody) {
      if (typeof onFinally === "function") onFinally();
      return;
    }
    const cmdPath = `${telemetryDir()}/${safeTerminalFileId(targetId)}.cmd.json`;
    const payload = JSON.stringify({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...cmdBody,
    });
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

  cycleMotionMode(cx) {
    const next = nextMotionMode(shared("pi-deck.motion"));
    setShared("pi-deck.motion", next);
    cx.notify();
  }

  cycleTheme(cx) {
    const curAccent = String(theme()?.accent || "").toLowerCase();
    const isVermilion = curAccent === "#df6848" || curAccent === "#e56b4e";
    const nextTheme = isVermilion ? "grays-platinum" : "grays-vermilion";
    run("app.theme", { name: nextTheme });
    if (this.targetId) {
      this.sendBridgeCommand(
        this.targetId,
        { type: "set_theme", theme: nextTheme },
        cx,
        null,
      );
    }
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
          this.archiveShowAll = false;
          this.switcherOpen = false;
          this.hoveredRoleId = null;
          this.hoveredSeqId = null;
          this.hoveredArchiveHeader = false;
          this.hoveredSettledKey = null;
          this.hoveredTouchedKey = null;
          this.selectedDiffKey = null;
          this.selectedDiffTitle = "";
          this.selectedDiffAbsPath = null;
          this.selectedDiffNet = "";
          this.selectedDiffLatest = "";
          this.diffParsed = { rows: [], longest: 0, gutterChars: 4 };
          if (this.queuedTierCmd && this.queuedTierCmd.targetId !== resolved.targetId) {
            this.queuedTierCmd = null;
          }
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

        // Flush queued tier switch once target returns to idle
        if (
          this.queuedTierCmd &&
          resolved.targetId === this.queuedTierCmd.targetId &&
          targetTel &&
          targetTel.status !== "working" &&
          !this.tierBusyCmd
        ) {
          const pendingCmd = this.queuedTierCmd.cmdName;
          this.queuedTierCmd = null;
          this.selectTier(pendingCmd, cx);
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
          for (const ev of events) {
            if (ev.kind === "turn_done") {
              if (!winActive || focusedTerm !== ev.terminalId) {
                notify({
                  title: `${ev.project || ev.terminalId || "Pi"} · Turn Complete`,
                  body: `Completed in ${formatDuration(ev.durationMs)}`,
                  level: "success",
                  action: ev.terminalId ? { name: "agent.focus", args: { terminal: ev.terminalId } } : undefined,
                });
              }
            } else if (ev.kind === "worker_alert") {
              const roleLabel = String(ev.role || "worker").toUpperCase();
              const focusAddr = ev.workerAddress || ev.terminalId;
              notify({
                title: `${roleLabel} · ${String(ev.status).toUpperCase()}`,
                body: ev.summary ? String(ev.summary).slice(0, 120) : (ev.workerAddress || "Check worker status"),
                level: ev.status === "blocked" ? "warning" : "error",
                action: focusAddr ? { name: "agent.focus", args: { terminal: focusAddr } } : undefined,
              });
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
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
    this.folds = { ...this.folds, [section]: !this.folds[section] };
    saveFolds(this.folds);
    cx.notify();
  }

  selectTier(cmdName, cx) {
    const tel = this.currentTelemetry();
    if (!this.targetId || !tel) return;
    if (tel.status === "working") {
      if (
        this.queuedTierCmd &&
        this.queuedTierCmd.targetId === this.targetId &&
        this.queuedTierCmd.cmdName === cmdName
      ) {
        this.queuedTierCmd = null;
      } else {
        this.queuedTierCmd = { targetId: this.targetId, cmdName };
      }
      cx.notify();
      return;
    }
    if (this.tierBusyCmd) return;
    this.queuedTierCmd = null;
    this.tierBusyCmd = cmdName;
    cx.notify();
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

  cleanSettledWorkers(addrs, cx) {
    if (this.cleaningWorkers || !Array.isArray(addrs) || addrs.length === 0) return;
    this.cleaningWorkers = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await Promise.all(addrs.map((addr) => hc(["kill", addr]).catch(() => null)));
      } finally {
        this.cleaningWorkers = false;
        if (!this.closed) this.refreshAll(cx, false);
      }
    });
  }

  openWorkerDossier(worker, allWorkers = null, mainTouched = null) {
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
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
        if (targetWorkerAddr) subAddrSet.add(targetWorkerAddr);
        if (mainTel && Array.isArray(mainTel.workers)) {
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
                  ? svg("mods/pi-deck/icons/spinner.svg")
                      .size(10)
                      .text_color(statusCol)
                      .when((this._mp ?? motionPolicy(shared("pi-deck.motion"))).spin, (s) => s.spin(900))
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
            e
              .when(Boolean(this.orchestratorId), (q) =>
                q.child(
                  div()
                    .id("dw-quote-report")
                    .relative()
                    .h(22)
                    .px(9)
                    .font_family(monoFont())
                    .text_size(9.5)
                    .font_bold()
                    .text_color(this.quotedReport ? t.ansi2 : t.foreground)
                    .overflow_hidden()
                    .flex()
                    .items_center()
                    .cursor_pointer()
                    .hover((s) => s.bg(withAlpha(t.accent, "22")).text_color(t.foreground))
                    .child(
                      renderChamferFrame({
                        cutX: 10,
                        cutY: 26,
                        fillFrom: this.quotedReport
                          ? withAlpha(t.ansi2, "24")
                          : withAlpha(t.accent, "32"),
                        fillTo: withAlpha(t.surface, "cc"),
                        borderCol: this.quotedReport ? t.ansi2 : t.accent,
                        accentCol: this.quotedReport ? t.ansi2 : t.accent,
                      }),
                    )
                    .on_click((_e, cx) => this.quoteModalReport(w, cx))
                    .child(
                      div()
                        .relative()
                        .child(this.quotedReport ? "Quoted ✓" : "Quote to Main"),
                    ),
                ),
              )
              .child(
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

  renderSectionHeader({ index = null, id, open, title, count, right = null, onClick, t, busActive = false, busCol = null }) {
    const ts = this._ts ?? computeResponsiveTypeScale(this.panelWidth);
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
    const stop = (_e, cx) => cx.stop_propagation();
    const safeCount = Number.isFinite(Number(count)) ? Number(count) : 0;
    return h_flex()
      .id(id)
      .h(24)
      .px(2)
      .gap(4.5)
      .flex_none()
      .items_center()
      .cursor_pointer()
      .hover((s) => s.bg(withAlpha(t.accent, "14")))
      .on_mouse_down("left", stop)
      .on_click(onClick)
      .child(
        div()
          .font_family(monoFont())
          .text_size(ts.micro)
          .font_bold()
          .text_color(open ? t.accent : t.muted)
          .child(open ? "▾" : "▸"),
      )
      .when(Boolean(index), (el) =>
        el.child(
          div()
            .font_family(monoFont())
            .text_size(ts.label)
            .font_semibold()
            .text_color(t.muted)
            .child(index),
        ),
      )
      .child(
        div()
          .text_size(ts.label)
          .font_bold()
          .text_color(t.foreground)
          .child(title),
      )
      .child(
        div()
          .relative()
          .h(15)
          .px(5)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .overflow_hidden()
          .child(
            renderChamferFrame({
              cutX: 18,
              cutY: 28,
              fillFrom: safeCount > 0 ? withAlpha(t.accent, "1c") : withAlpha(t.background, "99"),
              borderCol: safeCount > 0 ? withAlpha(t.accent, "66") : withAlpha(t.border, "99"),
            }),
          )
          .child(
            div()
              .font_family(monoFont())
              .text_size(ts.micro)
              .font_bold()
              .text_color(safeCount > 0 ? t.accent : t.muted)
              .child(String(safeCount)),
          ),
      )
      .child(
        renderDashedBusLine(withAlpha(t.border, "88"), withAlpha(t.accent, "88"), {
          active: busActive,
          packetCol: busCol || t.working,
          mp,
        }),
      )
      .when(Boolean(right), (el) => el.child(right));
  }

  renderSessionCard(tel, workers, _workerCounts, _touchedTotals, now, t) {
    const ts = this._ts ?? computeResponsiveTypeScale(this.panelWidth);
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
    const modelName = tel.model?.id || "No model";
    const providerName = tel.model?.provider || "";
    const isCustomModel = Boolean(tel.tierBar?.isCustomModel);
    const thinking = tel.model?.thinking || "";
    const turns = typeof tel.turns === "number" ? tel.turns : 0;
    const costRollup = computeSessionCostRollup(tel.context?.cost, workers, this.subTelemetryMap);
    const totalCostText = formatCost(costRollup.totalCost);
    const mainCostText = formatCost(costRollup.mainCost);
    const subCostText = costRollup.subCount > 0 ? formatCost(costRollup.subCost) : null;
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
    const ctxToneKey = computeContextTone(pct);
    const barCol = t[ctxToneKey] ?? contextBarColor(pct, t);
    const arcSecondaryCol =
      ctxToneKey === "blocked" ? t.ansi1 : ctxToneKey === "working" ? t.ansi3 : t.ansi6 || t.accent;
    const tierItems = Array.isArray(tel.tierBar?.items) ? tel.tierBar.items : [];
    const isWorking = tel.status === "working";
    const primaryGlow = isWorking ? t.working : t.accent;
    const pathTail = formatPathTail(tel.cwd, 2);
    const freshness = computeTelemetryFreshness(tel.updatedAt, tel.status, now);

    // Cockpit flight metrics & split hero readouts
    const cockpit = tel.cockpit ?? null;
    const speedVal = typeof cockpit?.tokPerSec === "number" ? cockpit.tokPerSec : null;
    const speedParts = splitMetricParts("speed", speedVal);
    const speedLive = Boolean(isWorking && cockpit?.tokPerSecLive && speedVal !== null);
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
        : cachePct >= 70
          ? (t.done ?? t.ansi2)
          : cachePct >= 30
            ? t.foreground
            : t.muted;
    const cacheBarCol =
      cachePct !== null && cachePct < 30 ? withAlpha(t.muted, "88") : cacheCol;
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

    // Compute normalized 0..100 filament intensities for the 4 HUD channels
    const thrptFill =
      speedVal !== null && speedVal > 0
        ? Math.max(12, Math.min(100, (speedVal / Math.max(osc.peak || speedVal, 100)) * 100))
        : 0;
    const latencyFill =
      ttftMs !== null && ttftMs >= 0
        ? Math.max(14, Math.min(100, 100 - Math.min(86, (ttftMs / 8000) * 86)))
        : 0;
    const cacheFill = cachePct !== null ? Math.max(8, Math.min(100, cachePct)) : 0;
    const burnFill =
      typeof costRollup.totalCost === "number" && costRollup.totalCost > 0
        ? Math.max(16, Math.min(100, Math.log10(1 + costRollup.totalCost * 4) * 58))
        : 0;

    const queuedForTarget =
      this.queuedTierCmd && this.queuedTierCmd.targetId === this.targetId
        ? this.queuedTierCmd.cmdName
        : null;

    const liveWorkingSubs = Array.isArray(workers)
      ? workers.filter((w) => w.status === "working").length
      : 0;
    const phaseMeta = cockpitPhaseMeta(cockpit, isWorking, liveWorkingSubs);
    const ambientKind = computePhaseAmbientKind(phaseMeta?.key, isWorking, pct);
    const ambientColor =
      ambientKind === "danger"
        ? t.ansi1
        : ambientKind === "blocked"
          ? t.blocked
          : ambientKind === "tool"
            ? t.working
            : ambientKind === "streaming"
              ? t.accent
              : ambientKind === "thinking"
                ? t.ansi6 || t.accent
                : null;
    const activeToolFrames = phaseFramesSpec(phaseMeta?.key || "tool");
    const highlightedTierIdx = tierItems.findIndex((item) =>
      queuedForTarget ? item.cmdName === queuedForTarget : Boolean(item.active),
    );
    const tierSlider =
      tierItems.length > 0 && tierItems.length <= 4 && highlightedTierIdx >= 0
        ? computeTierSliderLayout(tierItems.length, highlightedTierIdx, this.tierRowWidth, 4)
        : null;
    const tierSliderCol = queuedForTarget ? t.working : t.accent;

    const hairline = withAlpha(t.border, "77");
    const hudCell = ({
      id = null,
      label,
      num,
      unit = "",
      valueCol,
      barPct = 0,
      barColor = t.accent,
      badge = null,
      tooltipText = "",
      liveDot = false,
      onClick = null,
    }) =>
      v_flex()
        .when(Boolean(id), (el) => el.id(id))
        .flex_1()
        .min_w(0)
        .px(7)
        .pt(4)
        .pb(3.5)
        .gap(1.5)
        .when(Boolean(tooltipText), (el) => el.tooltip(tooltipText))
        .when(typeof onClick === "function", (el) =>
          el
            .cursor_pointer()
            .hover((s) => s.bg(withAlpha(t.accent, "12")))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(onClick),
        )
        .child(
          h_flex()
            .w_full()
            .gap(3.5)
            .items_center()
            .child(
              div()
                .font_family(monoFont())
                .text_size(ts.label)
                .font_semibold()
                .text_color(t.muted)
                .child(label),
            )
            .when(liveDot, (el) =>
              el.child(
                div()
                  .size(4.5)
                  .rounded_full()
                  .bg(t.working)
                  .when(mp.ambient, (d) =>
                    d.loop("opacity", { from: 0.25, to: 1.0, period: 850, easing: "ease-in-out" }),
                  ),
              ),
            )
            .child(div().flex_1())
            .when(Boolean(badge) && !ts.compact, (el) =>
              el.child(
                div()
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(ts.micro)
                  .text_color(t.muted)
                  .child(badge),
              ),
            ),
        )
        .child(
          h_flex()
            .w_full()
            .min_w(0)
            .items_baseline()
            .gap(2)
            .child(
              div()
                .min_w(0)
                .font_family(monoFont())
                .text_size(Math.max(12, ts.hero - 1))
                .line_height(1.05)
                .font_bold()
                .text_color(valueCol)
                .truncate()
                .child(num),
            )
            .when(Boolean(unit), (el) =>
              el.child(
                div()
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(ts.micro)
                  .font_semibold()
                  .text_color(t.muted)
                  .child(unit),
              ),
            ),
        )
        // Micro intensity filament
        .child(
          div()
            .w_full()
            .h(1.5)
            .bg(withAlpha(t.border, "55"))
            .overflow_hidden()
            .when(barPct > 0, (b) =>
              b.child(
                div()
                  .id(`deck-hud-bar-${label}`)
                  .h_full()
                  .w(`${barPct.toFixed(0)}%`)
                  .bg(barColor)
                  .when(mp.spring, (el) => el.spring("width", { response: 320, damping: 0.85 }))
                  .when(!mp.spring && mp.transitions, (el) =>
                    el.transition("width", { duration: 240, easing: "ease-out" }),
                  ),
              ),
            ),
        );

    return div()
      .id("deck-cockpit-card")
      .on_size_change((sz, cx) => {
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
      .child(
        renderChamferFrame({
          cutX: 4.5,
          cutY: 4.8,
          fillFrom: isWorking ? withAlpha(t.raised, "cc") : withAlpha(t.surface, "f8"),
          fillTo: withAlpha(t.background, "f8"),
          fillAngle: 160,
          borderCol: isWorking ? withAlpha(t.border, "ee") : withAlpha(t.border, "bb"),
          accentCol: t.accent,
          leftRailCol: isWorking ? t.working : t.accent,
          leftRailPulse: isWorking && mp.ambient,
          slashCol:
            ambientKind === "danger" || ambientKind === "blocked"
              ? withAlpha(t.ansi1, "14")
              : null,
          checkerCol: "#ffffff04",
        }),
      )
      // Phase-driven ambient optical wash at top of cockpit card
      .when(Boolean(ambientColor), (el) =>
        el.child(
          div()
            .absolute()
            .top(0)
            .left(0)
            .right(0)
            .h(48)
            .child(
              renderGradientOverlay(
                180,
                withAlpha(ambientColor, ambientKind === "danger" ? "18" : "12"),
                withAlpha(ambientColor, "00"),
              ),
            ),
        ),
      )
      // Top 30fps GPU sweeping laser scanner while working
      .when(isWorking && mp.ambient, (el) =>
        el.child(renderScannerLaser(t.working, this.cockpitWidth ?? 240, 68, 2100)),
      )
      // Main cockpit payload
      .child(
        v_flex()
          .relative()
          .w_full()
          .min_w(0)
          .pl(11)
          .pr(9)
          .py(9)
          .gap(7)
          // Row 1: Cyber Eyebrow + Hero Model Identity + Chamfered Cognitive Core Module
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
                  .child(
                    h_flex()
                      .gap(4)
                      .items_center()
                      .min_w(0)
                      .font_family(monoFont())
                      .child(
                        div()
                          .flex_none()
                          .text_size(ts.label)
                          .font_semibold()
                          .text_color(t.muted)
                          .child("CORE"),
                      )
                      .when(Boolean(providerName), (p) =>
                        p
                          .child(div().text_size(ts.micro).text_color(t.dim).child("//"))
                          .child(
                            div()
                              .min_w(0)
                              .text_size(ts.label)
                              .text_color(t.muted)
                              .truncate()
                              .child(String(providerName).toUpperCase()),
                          ),
                      )
                      .when(isCustomModel, (p) =>
                        p.child(
                          div()
                            .flex_none()
                            .px(3)
                            .bg(withAlpha(t.ansi3, "24"))
                            .text_size(ts.micro)
                            .font_bold()
                            .text_color(t.ansi3)
                            .child("CUSTOM"),
                        ),
                      ),
                  )
                  .child(
                    h_flex()
                      .w_full()
                      .min_w(0)
                      .gap(5)
                      .items_baseline()
                      .child(
                        div()
                          .min_w(0)
                          .font_family(monoFont())
                          .text_size(ts.title)
                          .line_height(1.15)
                          .font_extrabold()
                          .text_color(t.foreground)
                          .truncate()
                          .child(modelName),
                      )
                      .when(Boolean(pathTail.name), (p) =>
                        p.child(
                          div()
                            .flex_1()
                            .min_w(0)
                            .font_family(monoFont())
                            .text_size(ts.micro)
                            .text_color(t.muted)
                            .truncate()
                            .tooltip(tel.cwd || pathTail.fullPath)
                            .child(`◫ ${pathTail.name}`),
                        ),
                      ),
                  ),
              )
              .when(Boolean(thinking), (e) =>
                e.child(
                  h_flex()
                    .relative()
                    .flex_none()
                    .h(20)
                    .px(7)
                    .gap(3.5)
                    .items_center()
                    .overflow_hidden()
                    .child(
                      renderChamferFrame({
                        cutX: 16,
                        cutY: 26,
                        fillFrom: withAlpha(t.accent, "20"),
                        fillTo: withAlpha(t.background, "cc"),
                        borderCol: withAlpha(t.accent, "77"),
                        accentCol: t.accent,
                      }),
                    )
                    .child(
                      div()
                        .font_family(monoFont())
                        .text_size(ts.micro)
                        .font_bold()
                        .text_color(t.accent)
                        .child("◈"),
                    )
                    .child(
                      div()
                        .font_family(monoFont())
                        .text_size(ts.label)
                        .font_bold()
                        .text_color(t.foreground)
                        .child(String(thinking).toUpperCase()),
                    ),
                ),
              ),
          )
          // Row 2: Orbital Reactor Core + 2x2 Filament Holo-Matrix
          .child(
            h_flex()
              .w_full()
              .gap(6)
              .items_center()
              .child(
                div()
                  .flex_none()
                  .tooltip(
                    `Context ${tel.context?.estimated ? "~" : ""}${tokensText} / ${winText}${
                      remainingText ? ` (${remainingText})` : ""
                    }`,
                  )
                  .child(
                    renderAvionicsGauge({
                      pct,
                      tokensText: `${tel.context?.estimated ? "~" : ""}${tokensText}`,
                      winText,
                      color: barCol,
                      secondaryColor: arcSecondaryCol,
                      isWorking,
                      t,
                      ts,
                      mp,
                    }),
                  ),
              )
              .child(
                div()
                  .relative()
                  .flex_1()
                  .min_w(0)
                  .overflow_hidden()
                  .child(
                    renderChamferFrame({
                      cutX: 5,
                      cutY: 10,
                      fillFrom: withAlpha(t.background, "f0"),
                      fillTo: withAlpha(t.surface, "cc"),
                      borderCol: withAlpha(t.border, "bb"),
                      accentCol: withAlpha(t.accent, "77"),
                    }),
                  )
                  .child(
                    v_flex()
                      .relative()
                      .w_full()
                      .child(
                        h_flex()
                          .w_full()
                          .border_b(1)
                          .border_color(hairline)
                          .child(
                            hudCell({
                              label: "THRPT",
                              num: speedParts.num,
                              unit: speedParts.unit,
                              valueCol:
                                speedVal !== null ? (speedLive ? t.working : t.foreground) : t.dim,
                              barPct: thrptFill,
                              barColor: speedLive ? t.working : t.accent,
                              tooltipText: speedLive
                                ? `Live output throughput: ${formatTokPerSec(speedVal)}`
                                : speedVal !== null
                                  ? `Latest turn throughput: ${formatTokPerSec(speedVal)}`
                                  : "Output throughput (tok/s)",
                              liveDot: speedLive,
                            }),
                          )
                          .child(div().w(1).flex_none().bg(hairline))
                          .child(
                            hudCell({
                              label: "LATENCY",
                              num: ttftParts.num,
                              unit: ttftParts.unit,
                              valueCol:
                                ttftMs !== null
                                  ? ttftMs > 5000
                                    ? t.working
                                    : t.foreground
                                  : t.dim,
                              barPct: latencyFill,
                              barColor: ttftMs !== null && ttftMs > 5000 ? t.working : t.ansi6 || t.accent,
                              tooltipText: "Time to first token (TTFT)",
                            }),
                          ),
                      )
                      .child(
                        h_flex()
                          .w_full()
                          .child(
                            hudCell({
                              label: "CACHE",
                              num: cacheParts.num,
                              unit: cacheParts.unit,
                              valueCol: cacheCol,
                              barPct: cacheFill,
                              barColor: cacheBarCol,
                              badge: cacheSub,
                              tooltipText: cacheTooltip,
                            }),
                          )
                          .child(div().w(1).flex_none().bg(hairline))
                          .child(
                            hudCell({
                              id: "deck-burn-ledger",
                              label: "BURN",
                              num: totalCostText || "—",
                              unit: subCostText ? "Σ" : "",
                              valueCol: totalCostText ? t.foreground : t.dim,
                              barPct: burnFill,
                              barColor: subCostText ? t.ansi5 : t.accent,
                              badge: subCostText || null,
                              tooltipText: costTooltip
                                ? `${costTooltip} · Click to open Cost Ledger`
                                : "Session cost · Click to open Cost Ledger",
                              onClick: () => this.openLedgerModal(),
                            }),
                          ),
                      ),
                  ),
              ),
          )
          // Row 3 (conditional): Chamfered Tactical Tool Scanner Blade
          .when(Boolean(activeTool), (el) =>
            el.child(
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
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(ts.micro)
                        .font_bold()
                        .text_color(t.working)
                        .when(mp.frames, (f) =>
                          f.frames(activeToolFrames.frames, activeToolFrames.intervalMs),
                        )
                        .child(activeToolFrames.frames[0]),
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
          )
          // Row 4: Dual-Trace Spectrum & Bezier Waveform Visor
          .child(
            renderOscilloscopeVisor({
              osc,
              turns,
              toolCalls,
              toolErrors,
              freshness,
              isWorking,
              t,
              ts,
              mp,
              visorWidth: this.cockpitWidth ? this.cockpitWidth - 22 : 220,
            }),
          )
          // Row 5 (conditional): Main vs Sub Cost Ratio Filament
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
                h_flex()
                  .w_full()
                  .h(3)
                  .bg(withAlpha(t.background, "cc"))
                  .overflow_hidden()
                  .gap(1)
                  .tooltip(costTooltip)
                  .when(mainPct > 0, (b) =>
                    b.child(
                      div()
                        .id("deck-cost-bar-main")
                        .h_full()
                        .w(`${Math.max(2, mainPct).toFixed(1)}%`)
                        .bg(t.accent)
                        .when(mp.spring, (s) => s.spring("width", { response: 320, damping: 0.85 }))
                        .when(!mp.spring && mp.transitions, (s) =>
                          s.transition("width", { duration: 240, easing: "ease-out" }),
                        ),
                    ),
                  )
                  .when(subPct > 0, (b) =>
                    b.child(
                      div()
                        .id("deck-cost-bar-sub")
                        .h_full()
                        .w(`${Math.max(2, subPct).toFixed(1)}%`)
                        .bg(t.ansi5)
                        .when(mp.spring, (s) => s.spring("width", { response: 320, damping: 0.85 }))
                        .when(!mp.spring && mp.transitions, (s) =>
                          s.transition("width", { duration: 240, easing: "ease-out" }),
                        ),
                    ),
                  ),
              );
            },
          )
          // Row 6: Chamfered Fire-Control Mode Switcher
          .when(tierItems.length > 0, (e) =>
            e.child(
              v_flex()
                .w_full()
                .gap(3)
                .child(
                  h_flex()
                    .id("deck-tier-row")
                    .on_size_change((sz, cx) => {
                      const w = toLayoutPx(sz.width);
                      if (Math.abs((this.tierRowWidth ?? 0) - w) >= 4) {
                        this.tierRowWidth = w;
                        cx.notify();
                      }
                    })
                    .relative()
                    .w_full()
                    .gap(4)
                    .when(tierItems.length > 4, (row) => row.flex_wrap())
                    .children(
                      tierItems.map((item) => {
                        const active = Boolean(item.active);
                        const busy = this.tierBusyCmd === item.cmdName;
                        const queued = queuedForTarget === item.cmdName;
                        const tip = [
                          item.description,
                          `${item.provider}/${item.model} (${item.thinking})`,
                          queued
                            ? "Armed: engages automatically on turn settle (click to disarm)"
                            : isWorking && !active
                              ? "Click to arm tier switch for end of turn"
                              : null,
                        ]
                          .filter(Boolean)
                          .join(" · ");
                        const labelText = `/${String(item.cmdName).toUpperCase()}`;
                        return div()
                          .id(`deck-tier-${item.cmdName}`)
                          .relative()
                          .flex_1()
                          .min_w(0)
                          .h(24)
                          .px(tierItems.length > 4 ? 3 : 4)
                          .font_family(monoFont())
                          .text_size(ts.body)
                          .overflow_hidden()
                          .flex()
                          .items_center()
                          .justify_center()
                          .cursor_pointer()
                          .when(active && !queued, (btn) =>
                            btn
                              .text_color(t.foreground)
                              .font_bold()
                              .child(
                                renderChamferFrame({
                                  cutX: 8,
                                  cutY: 26,
                                  fillFrom: withAlpha(t.raised, "f4"),
                                  fillTo: withAlpha(t.surface, "ee"),
                                  fillAngle: 180,
                                  borderCol: withAlpha(t.accent, "99"),
                                  accentCol: t.accent,
                                }),
                              )
                              .when(!tierSlider, (b) =>
                                b.child(
                                  div()
                                    .absolute()
                                    .top(0)
                                    .left("22%")
                                    .right("22%")
                                    .h(2)
                                    .bg(t.accent),
                                ),
                              ),
                          )
                          .when(queued, (btn) =>
                            btn
                              .text_color(t.working)
                              .font_bold()
                              .child(
                                renderChamferFrame({
                                  cutX: 8,
                                  cutY: 26,
                                  fillFrom: withAlpha(t.working, "28"),
                                  fillTo: withAlpha(t.background, "cc"),
                                  fillAngle: 180,
                                  borderCol: withAlpha(t.working, "99"),
                                  accentCol: t.working,
                                  slashCol: withAlpha(t.working, "1c"),
                                }),
                              )
                              .when(!tierSlider, (b) =>
                                b.child(
                                  div()
                                    .absolute()
                                    .top(0)
                                    .left("18%")
                                    .right("18%")
                                    .h(2)
                                    .bg(t.working)
                                    .when(mp.ambient, (bar) =>
                                      bar.loop("opacity", {
                                        from: 0.3,
                                        to: 1.0,
                                        period: 800,
                                        easing: "ease-in-out",
                                      }),
                                    ),
                                ),
                              ),
                          )
                          .when(!active && !queued, (btn) =>
                            btn
                              .text_color(t.muted)
                              .hover((s) => s.text_color(t.foreground))
                              .child(
                                renderChamferFrame({
                                  cutX: 8,
                                  cutY: 26,
                                  fillFrom: withAlpha(t.background, "cc"),
                                  borderCol: withAlpha(t.border, "aa"),
                                  accentCol: null,
                                }),
                              ),
                          )
                          .tooltip(tip)
                          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                          .on_click((_e, cx) => this.selectTier(item.cmdName, cx))
                          .child(
                            busy
                              ? svg("mods/pi-deck/icons/spinner.svg")
                                  .size(10)
                                  .text_color(t.accent)
                                  .when(mp.spin, (s) => s.spin(900))
                              : div()
                                  .relative()
                                  .min_w(0)
                                  .truncate()
                                  .child(queued ? `↻ ${labelText}` : labelText),
                          );
                      }),
                    )
                    .when(Boolean(tierSlider), (row) =>
                      row.child(
                        div()
                          .id("deck-tier-slider")
                          .absolute()
                          .top(0)
                          .left(tierSlider.left)
                          .w(tierSlider.width)
                          .h(2)
                          .bg(tierSliderCol)
                          .when(mp.spring, (el) =>
                            el
                              .spring("left", { response: 220, damping: 0.78 })
                              .spring("width", { response: 220, damping: 0.78 }),
                          )
                          .when(Boolean(queuedForTarget) && mp.ambient, (el) =>
                            el.loop("opacity", {
                              from: 0.3,
                              to: 1.0,
                              period: 800,
                              easing: "ease-in-out",
                            }),
                          ),
                      ),
                    ),
                )
                .when(Boolean(queuedForTarget), (el) =>
                  el.child(
                    div()
                      .font_family(monoFont())
                      .text_size(ts.label)
                      .font_bold()
                      .text_color(t.working)
                      .child(`ARMED // /${String(queuedForTarget).toUpperCase()} ENGAGES ON SETTLE`),
                  ),
                ),
            ),
          )
          // Row 7 (conditional): Prompt Shortcut Launch Bar
          .when(Array.isArray(tel.promptBar) && tel.promptBar.length > 0, (e) =>
            e.child(this.renderPromptBar(tel.promptBar, t)),
          ),
      );
  }

  renderPromptBar(promptBar, t) {
    if (!Array.isArray(promptBar) || promptBar.length === 0) return null;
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
            .font_family(monoFont())
            .text_size(9)
            .font_semibold()
            .text_color(isProject ? t.foreground : t.muted)
            .overflow_hidden()
            .flex()
            .items_center()
            .cursor_pointer()
            .hover((s) => s.bg(withAlpha(t.accent, "18")).text_color(t.foreground))
            .tooltip(tip)
            .child(
              renderChamferFrame({
                cutX: 6,
                cutY: 22,
                fillFrom: isProject ? withAlpha(t.raised, "ee") : withAlpha(t.background, "cc"),
                borderCol: isProject ? withAlpha(t.accent, "66") : withAlpha(t.border, "99"),
                accentCol: isProject ? withAlpha(t.accent, "88") : null,
                leftRailCol: isProject ? t.accent : null,
              }),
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
                .relative()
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
    const validRoles = configuredRoles.filter((item) =>
      Boolean(typeof item === "string" ? item : item?.roleId || item?.id),
    );
    if (validRoles.length === 0) return null;
    const cols = computeRoleGridColumns(validRoles.length, this.panelWidth);
    const estBayW = Math.max(24, ((this.panelWidth || 260) - 24) / Math.max(1, cols));
    const railHoverW = Math.max(16, Math.min(44, Math.round(estBayW * 0.62)));
    const railLiveW = Math.max(12, Math.min(30, Math.round(estBayW * 0.44)));
    const rows = [];
    for (let i = 0; i < validRoles.length; i += cols) {
      rows.push(validRoles.slice(i, i + cols));
    }
    const roleStats = summarizeRoleWorkers(validRoles, workers);
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));

    const renderBay = (roleItem) => {
      const roleId =
        typeof roleItem === "string" ? roleItem : roleItem?.roleId || roleItem?.id || "";
      const rv = roleVisual(roleId);
      const dotCol = t[rv.colorKey] ?? t.accent;
      const callsign = String(rv.short || roleId).toUpperCase();
      const stats = roleStats[roleId] ?? { live: 0, working: 0, blocked: 0, settled: 0, total: 0 };
      const isHovered = this.hoveredRoleId === roleId;
      const hasLive = stats.live > 0;
      const isBlocked = stats.blocked > 0;
      const activeCol = isBlocked ? t.blocked : stats.working > 0 ? t.working : dotCol;

      return h_flex()
        .id(`deck-role-bay-${roleId}`)
        .relative()
        .flex_1()
        .min_w(0)
        .h(24)
        .overflow_hidden()
        .cursor_pointer()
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
          renderChamferFrame({
            cutX: 7,
            cutY: 24,
            fillFrom: isHovered
              ? withAlpha(activeCol, "20")
              : hasLive
                ? withAlpha(activeCol, "14")
                : withAlpha(t.surface, "ee"),
            fillTo: withAlpha(t.background, "d4"),
            fillAngle: 110,
            borderCol: isHovered || hasLive ? withAlpha(activeCol, "aa") : withAlpha(t.border, "aa"),
            accentCol: isHovered || hasLive ? activeCol : withAlpha(dotCol, "99"),
            slashCol: null,
            specularRim: true,
          }),
        )
        .child(
          div()
            .id(`deck-role-rail-${roleId}`)
            .absolute()
            .top(0)
            .left(6)
            .h(1.5)
            .w(isHovered ? railHoverW : hasLive ? railLiveW : 0)
            .bg(activeCol)
            .when(mp.spring, (d) => d.spring("width", { response: 210, damping: 0.85 })),
        )
        .when(hasLive, (el) =>
          el.child(
            div()
              .absolute()
              .left(0)
              .right(0)
              .bottom(0)
              .h(6)
              .child(renderGradientOverlay(180, "#00000000", withAlpha(activeCol, "24")))
              .when(mp.ambient, (d) =>
                d.loop("opacity", {
                  from: 0.35,
                  to: 0.95,
                  period: isBlocked ? 700 : 1200,
                  easing: "ease-in-out",
                }),
              ),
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
                .text_color(activeCol)
                .child(rv.glyph || "◈"),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .font_family(monoFont())
                .text_size(9)
                .font_bold()
                .text_color(isHovered || hasLive ? t.foreground : withAlpha(t.foreground, "dd"))
                .truncate()
                .child(callsign),
            )
            .child(
              isBlocked
                ? div()
                    .flex_none()
                    .font_family(monoFont())
                    .text_size(9)
                    .font_bold()
                    .text_color(t.blocked)
                    .when(mp.ambient, (d) =>
                      d.loop("opacity", { from: 0.3, to: 1.0, period: 700, easing: "ease-in-out" }),
                    )
                    .child(`!${stats.blocked}`)
                : stats.working > 0
                  ? h_flex()
                      .flex_none()
                      .items_center()
                      .gap(2.5)
                      .child(
                        div()
                          .size(4)
                          .rounded(2)
                          .bg(t.working)
                          .when(mp.ambient, (d) =>
                            d.loop("opacity", {
                              from: 0.35,
                              to: 1.0,
                              period: 1050,
                              easing: "ease-in-out",
                            }),
                          ),
                      )
                      .child(
                        div()
                          .font_family(monoFont())
                          .text_size(9)
                          .font_bold()
                          .text_color(t.working)
                          .child(String(stats.working)),
                      )
                  : div()
                      .flex_none()
                      .font_family(monoFont())
                      .text_size(9)
                      .font_bold()
                      .text_color(isHovered ? dotCol : t.dim)
                      .child("▸"),
            ),
        );
    };

    return v_flex()
      .w_full()
      .flex_none()
      .gap(4)
      .children(
        rows.map((rowItems) => {
          const padCount = configuredRoles.length > cols ? Math.max(0, cols - rowItems.length) : 0;
          const row = h_flex().w_full().gap(4.5).children(rowItems.map(renderBay));
          for (let p = 0; p < padCount; p++) row.child(div().flex_1());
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
        if (w.address) run("agent.focus", { terminal: w.address });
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
            blockedWorkers.length > 1
              ? `ALERT // ${blockedWorkers.length} UNITS BLOCKED (${rv.short.toUpperCase()})`
              : `ALERT // ${rv.short.toUpperCase()} [${w.address || w.termName}] BLOCKED`,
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
    const recentWorkers = [...workers]
      .filter((w) => w && typeof w.startedAt === "number" && Number.isFinite(w.startedAt) && w.startedAt > 0)
      .sort((a, b) => a.startedAt - b.startedAt)
      .slice(-6);
    if (recentWorkers.length < 2) return null;
    const timeline = buildWorkerTimeline(recentWorkers, now);
    if (timeline.items.length < 2) return null;
    const items = [...timeline.items].reverse();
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
    const headerAccent = hasBlocked ? t.blocked : hasLive ? t.working : t.accent;
    const beamW = hasLive ? 28 : 22;

    return v_flex()
      .relative()
      .w_full()
      .flex_none()
      .overflow_hidden()
      .px(8)
      .py(7)
      .gap(4.5)
      .child(
        renderChamferFrame({
          cutX: 3.5,
          cutY: 12,
          fillFrom: withAlpha(t.background, "d8"),
          fillTo: withAlpha(t.surface, "96"),
          fillAngle: 145,
          borderCol: hasLive ? withAlpha(headerAccent, "66") : withAlpha(t.border, "99"),
          accentCol: withAlpha(headerAccent, "bb"),
          checkerCol: withAlpha(headerAccent, "05"),
          specularRim: true,
        }),
      )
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
                  .rounded(2.5)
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
              .left(46)
              .right(34)
              .overflow_hidden()
              .on_size_change((sz, cx) => {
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
              const workerObj = workerByKey.get(`${item.id}-${item.startedAt}`) ?? null;
              const shortLabel = item.address
                ? `${item.address}${workerObj?.reused ? "*" : ""}`
                : rv.short.toUpperCase();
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
                .child(
                  renderGradientOverlay(
                    90,
                    withAlpha(barCol, isHovered ? "55" : "38"),
                    withAlpha(barCol, isHovered ? "ee" : "cc"),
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
                  `${item.termName} (${item.role})${item.address ? ` · ${item.address}` : ""}${workerObj?.reused ? " · reused" : ""} · ${formatDuration(item.durationMs)} · ${item.status}`,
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
                    .w(34)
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
          .pl(46)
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

    const btnKey = w.id || w.address || w.termName;
    const cardBtn = (id, label, danger, onClick) =>
      div()
        .id(id)
        .relative()
        .h(18)
        .px(6)
        .font_family(monoFont())
        .text_size(9)
        .font_bold()
        .text_color(danger ? t.ansi1 : t.foreground)
        .overflow_hidden()
        .flex()
        .items_center()
        .cursor_pointer()
        .child(
          renderChamferFrame({
            cutX: 14,
            cutY: 28,
            fillFrom: danger ? withAlpha(t.ansi1, "2c") : withAlpha(t.background, "cc"),
            borderCol: danger ? withAlpha(t.ansi1, "99") : withAlpha(roleCol, "55"),
            accentCol: danger ? t.ansi1 : roleCol,
          }),
        )
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onClick(cx);
        })
        .child(div().relative().child(label));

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
          slashCol: "#ffffff05",
        }),
      )
      .when(mp.ambient, (el) =>
        el.child(
          renderScannerLaser(
            podAccent,
            this.cockpitWidth ? this.cockpitWidth - 16 : 200,
            56,
            isBlocked ? 1200 : 1900,
          ),
        ),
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
                  const spec = phaseFramesSpec(isBlocked ? "blocked" : "streaming");
                  return isBlocked
                    ? div()
                        .size(6)
                        .flex_none()
                        .bg(t.blocked)
                        .when(mp.ambient, (d) =>
                          d.loop("opacity", { from: 0.3, to: 1.0, period: 750, easing: "ease-in-out" }),
                        )
                    : div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(9.5)
                        .font_bold()
                        .text_color(t.working)
                        .when(mp.frames, (f) => f.frames(spec.frames, spec.intervalMs))
                        .child(spec.frames[0]);
                })(),
              )
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .font_family(monoFont())
                  .text_size(10.5)
                  .font_bold()
                  .text_color(t.foreground)
                  .truncate()
                  .child(String(w.termName || rv.short).toUpperCase()),
              )
              .when(Boolean(w.address), (el) =>
                el.child(
                  div()
                    .flex_none()
                    .px(4)
                    .bg(withAlpha(roleCol, "24"))
                    .border_l(1.5)
                    .border_color(roleCol)
                    .font_family(monoFont())
                    .text_size(9)
                    .font_bold()
                    .text_color(roleCol)
                    .child(w.address),
                ),
              )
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
                div()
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
              .when(Boolean(w.isLive && w.address), (e) =>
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
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
    const isHovered = this.hoveredTouchedKey === file.key;
    const rowHighlight = selected ? t.accent : isHot ? t.accent : null;

    return h_flex()
      .id(`deck-file-${file.key}`)
      .relative()
      .h(26)
      .flex_none()
      .px(6)
      .gap(4.5)
      .items_center()
      .overflow_hidden()
      .cursor_pointer()
      .when(!selected, (e) =>
        e.hover((s) => s.bg(withAlpha(t.raised, "99"))),
      )
      .on_hover((over, cx) => {
        const prev = this.hoveredTouchedKey;
        const next = over ? file.key : prev === file.key ? null : prev;
        if (next !== prev) {
          this.hoveredTouchedKey = next;
          cx.notify();
        }
      })
      .when(Boolean(rowHighlight), (e) =>
        e.child(
          renderChamferFrame({
            cutX: 2.2,
            cutY: 24,
            fillFrom: selected ? withAlpha(t.raised, "f0") : withAlpha(t.surface, "bb"),
            fillTo: withAlpha(t.background, "44"),
            fillAngle: 90,
            borderCol: selected ? withAlpha(t.accent, "88") : withAlpha(t.border, "bb"),
            accentCol: selected ? t.accent : withAlpha(t.accent, "77"),
          }),
        ),
      )
      .when(Boolean(file.absPath), (e) => e.drag_paths([file.absPath]))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => this.selectFileDiff(file, cx))
      .child(
        div()
          .id(`deck-touched-blade-${file.relPath || file.key}`)
          .w(2)
          .h(selected || isHot || isHovered ? 16 : 0)
          .flex_none()
          .bg(selected || isHot || isHovered ? t.accent : withAlpha(t.border, "66"))
          .when(mp.spring, (el) => el.spring("height", { response: 200, damping: 0.82 })),
      )
      .child(
        h_flex()
          .size(14)
          .flex_none()
          .items_center()
          .justify_center()
          .bg(withAlpha(markColor, "20"))
          .border_l(1.5)
          .border_color(markColor)
          .font_family(monoFont())
          .text_size(9)
          .font_bold()
          .text_color(markColor)
          .child(file.mark),
      )
      .child(
        h_flex()
          .relative()
          .flex_1()
          .min_w(0)
          .overflow_hidden()
          .when(Boolean(dir), (el) =>
            el
              .child(
                div()
                  .min_w(0)
                  .font_family(monoFont())
                  .text_size(10)
                  .text_color(t.dim)
                  .truncate()
                  .child(dir),
              )
              .child(
                div()
                  .min_w(0)
                  .text_size(11.5)
                  .font_medium()
                  .text_color(isHot || selected ? t.foreground : t.muted)
                  .truncate()
                  .child(name),
              ),
          )
          .when(!dir, (el) =>
            el.child(
              div()
                .flex_1()
                .min_w(0)
                .text_size(11.5)
                .font_medium()
                .text_color(isHot || selected ? t.foreground : t.muted)
                .truncate()
                .child(name),
            ),
          ),
      )
      .when(file.editCount > 1, (e) =>
        e.child(
          div()
            .flex_none()
            .px(3)
            .bg(withAlpha(t.background, "aa"))
            .border_1()
            .border_color(withAlpha(t.border, "88"))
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
            .font_family(monoFont())
            .text_size(9.5)
            .text_color(workerCol)
            .tooltip(workerTip)
            .child("◆"),
        ),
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
              .child(file.added > 0 ? `+${formatCompactNum(file.added)}` : "—"),
          )
          .child(
            div()
              .text_color(file.removed > 0 ? t.ansi1 : t.dim)
              .child(file.removed > 0 ? `-${formatCompactNum(file.removed)}` : "—"),
          ),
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
          ? `${item.activeChildCount} LIVE`
          : `${item.liveChildCount} SUB`;
      const subColor = t[item.topChildStatus] ?? t.dim;
      const isAgentWorking = item.effectiveStatus === "working";
      const isAgentBlocked = item.effectiveStatus === "blocked";
      const bladeTone = isAgentBlocked
        ? t.blocked
        : isAgentWorking
          ? t.working
          : t.accent;

      const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
      const ts = this._ts ?? computeResponsiveTypeScale(this.panelWidth);
      const blockedSpec = phaseFramesSpec("blocked");
      const workingSpec = phaseFramesSpec("streaming");
      const cyberStatusEl = isAgentBlocked
        ? div()
            .flex_none()
            .font_family(monoFont())
            .text_size(ts.micro)
            .font_bold()
            .text_color(t.blocked)
            .when(mp.ambient, (d) =>
              d.loop("opacity", { from: 0.3, to: 1.0, period: 750, easing: "ease-in-out" }),
            )
            .when(mp.frames, (f) => f.frames(blockedSpec.frames, blockedSpec.intervalMs))
            .child(blockedSpec.frames[0])
        : isAgentWorking
          ? div()
              .flex_none()
              .font_family(monoFont())
              .text_size(ts.micro)
              .font_bold()
              .text_color(t.working)
              .when(mp.frames, (f) => f.frames(workingSpec.frames, workingSpec.intervalMs))
              .child(workingSpec.frames[0])
          : item.effectiveStatus === "done"
            ? div()
                .flex_none()
                .font_family(monoFont())
                .text_size(ts.micro)
                .text_color(t.done || t.ansi2)
                .child("◆")
            : div()
                .flex_none()
                .font_family(monoFont())
                .text_size(ts.micro)
                .text_color(t.muted)
                .child("◇");

      return h_flex()
        .id(`deck-agent-${a.address}`)
        .relative()
        .h(29)
        .px(6)
        .gap(5)
        .flex_none()
        .items_center()
        .overflow_hidden()
        .cursor_pointer()
        .tooltip([item.spaceName, item.detail, agentModel, item.machine, a.address].filter(Boolean).join(" · "))
        .on_hover((over, cx) => {
          const prev = this.hoveredAgent;
          const next = over ? a.address : prev === a.address ? null : prev;
          if (next !== prev) {
            this.hoveredAgent = next;
            cx.notify();
          }
        })
        .on_mouse_down("left", stop)
        .on_click(() => {
          this.pinnedId = null;
          if (a.pane) run("pane.focus", { pane: a.pane });
          else run("agent.focus", { terminal: a.address });
        })
        .child(
          renderChamferFrame({
            cutX: 2.5,
            cutY: 24,
            fillFrom: isSelected
              ? withAlpha(t.raised, "ee")
              : isHovered
                ? withAlpha(t.raised, "aa")
                : withAlpha(t.surface, "70"),
            fillTo: isSelected
              ? withAlpha(t.surface, "cc")
              : isHovered
                ? withAlpha(t.surface, "88")
                : withAlpha(t.background, "55"),
            fillAngle: 95,
            borderCol: isSelected
              ? withAlpha(bladeTone, "77")
              : isHovered
                ? withAlpha(t.border, "cc")
                : withAlpha(t.border, "66"),
            accentCol: isSelected ? bladeTone : isHovered ? withAlpha(t.accent, "99") : null,
            slashCol: null,
          }),
        )
        .child(
          div()
            .id(`deck-agent-blade-${a.address}`)
            .w(2)
            .h(isSelected || isHovered ? 16 : 0)
            .flex_none()
            .bg(isSelected ? bladeTone : t.accent)
            .when(mp.spring, (el) => el.spring("height", { response: 200, damping: 0.82 }))
            .when(isSelected && isAgentWorking && mp.ambient, (b) =>
              b.loop("opacity", { from: 0.4, to: 1.0, period: 1100, easing: "ease-in-out" }),
            ),
        )
        .when(Boolean(pic), (el) => el.child(pic))
        .child(
          h_flex()
            .flex_none()
            .h(15)
            .px(4)
            .items_center()
            .bg(isSelected ? withAlpha(bladeTone, "28") : withAlpha(t.background, "aa"))
            .border_l(1.5)
            .border_color(isSelected ? bladeTone : withAlpha(t.border, "99"))
            .font_family(monoFont())
            .text_size(9)
            .font_bold()
            .text_color(isSelected ? bladeTone : t.dim)
            .child(a.address),
        )
        .child(
          h_flex()
            .relative()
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
                .text_size(11.5)
                .when(isSelected, (el) => el.font_bold())
                .text_color(item.effectiveStatus === "idle" && !isSelected ? t.muted : t.foreground)
                .child(title || a.address),
            )
            .when(Boolean(subtitle), (el) =>
              el.child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .font_family(monoFont())
                  .text_size(10)
                  .text_color(t.dim)
                  .child(`// ${subtitle}`),
              ),
            ),
        )
        .when(Boolean(item.machine), (el) =>
          el.child(
            div()
              .flex_none()
              .font_family(monoFont())
              .text_size(9)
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
              .flex()
              .items_center()
              .bg(withAlpha(subColor, "22"))
              .border_l(1.5)
              .border_color(subColor)
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .text_color(subColor)
              .child(subBadgeText),
          ),
        )
        .when(isHovered, (el) =>
          el.child(
            div()
              .id(`deck-agent-pin-${a.address}`)
              .p(2)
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
                svg(`mods/pi-deck/icons/${a.pinned ? "pin-off" : "pin"}.svg`).size(11.5),
              ),
          ),
        )
        .when(!isHovered, (el) =>
          el.child(
            div()
              .flex_none()
              .font_family(monoFont())
              .text_size(9.5)
              .text_color(t.dim)
              .child(ageText),
          ),
        )
        .child(cyberStatusEl);
    };

    const listChildren = [];
    for (const group of groups) {
      if (showGroupHeaders) {
        listChildren.push(
          h_flex()
            .h(19)
            .px(5)
            .gap(5)
            .flex_none()
            .items_center()
            .font_family(monoFont())
            .text_size(9)
            .font_bold()
            .text_color(group.state === "blocked" ? t.blocked : group.state === "working" ? t.working : t.dim)
            .child(div().truncate().child(String(group.label).toUpperCase()))
            .child(div().text_color(t.dim).child(`[${group.members.length}]`)),
        );
      }
      for (const item of group.members) {
        listChildren.push(renderRow(item));
      }
    }

    const agentsRight =
      summary.blocked > 0
        ? h_flex()
            .relative()
            .h(16)
            .px(5.5)
            .flex_none()
            .items_center()
            .overflow_hidden()
            .child(
              renderChamferFrame({
                cutX: 14,
                cutY: 28,
                fillFrom: withAlpha(t.blocked, "2a"),
                borderCol: withAlpha(t.blocked, "88"),
                accentCol: t.blocked,
              }),
            )
            .child(
              div()
                .relative()
                .font_family(monoFont())
                .text_size(9)
                .font_bold()
                .text_color(t.blocked)
                .child(`${summary.blocked} ALERT`),
            )
        : summary.working > 0
          ? h_flex()
              .relative()
              .h(16)
              .px(5.5)
              .flex_none()
              .items_center()
              .overflow_hidden()
              .child(
                renderChamferFrame({
                  cutX: 14,
                  cutY: 28,
                  fillFrom: withAlpha(t.working, "22"),
                  borderCol: withAlpha(t.working, "77"),
                  accentCol: t.working,
                }),
              )
              .child(
                div()
                  .relative()
                  .font_family(monoFont())
                  .text_size(9)
                  .font_bold()
                  .text_color(t.working)
                  .child(`${summary.working} ACTIVE`),
              )
          : div().font_family(monoFont()).text_size(9).text_color(t.dim).child("IDLE");

    return v_flex()
      .w_full()
      .flex_none()
      .gap(4.5)
      .child(
        this.renderSectionHeader({
          index: "01",
          id: "deck-agents-header",
          open: isOpen,
          title: "AGENTS",
          count: summary.total,
          right: agentsRight,
          onClick: (_e, cx) => this.toggleFold("agents", cx),
          t,
          busActive: summary.working > 0,
          busCol: t.working,
        }),
      )
      .when(isOpen && summary.total === 0, (el) =>
        el.child(
          div()
            .relative()
            .px(8)
            .py(6)
            .overflow_hidden()
            .child(
              renderChamferFrame({
                cutX: 3,
                cutY: 22,
                fillFrom: withAlpha(t.surface, "88"),
                borderCol: withAlpha(t.border, "88"),
              }),
            )
            .child(
              div()
                .relative()
                .font_family(monoFont())
                .text_size(9.5)
                .text_color(t.dim)
                .child("NO UPLINKS DETECTED"),
            ),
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
                .gap(3)
                .when(shouldScroll, (list) => list.max_h(172).overflow_y_scroll())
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
                  .rounded(7)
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
    const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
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

  openTitleModal() {
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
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
    const close = () => {
      const id = props()?.overlay;
      if (id) closeOverlay(id);
    };
    const actionBtn = (id, label, primary, onClick) =>
      div()
        .id(id)
        .relative()
        .h(26)
        .px(11)
        .font_family(monoFont())
        .text_size(9.5)
        .font_bold()
        .text_color(primary ? t.foreground : t.muted)
        .overflow_hidden()
        .flex()
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(withAlpha(t.accent, "18")).text_color(t.foreground))
        .child(
          renderChamferFrame({
            cutX: 10,
            cutY: 26,
            fillFrom: primary ? withAlpha(t.accent, "32") : withAlpha(t.surface, "cc"),
            fillTo: primary ? withAlpha(t.surface, "cc") : null,
            borderCol: primary ? t.accent : withAlpha(t.border, "99"),
            accentCol: primary ? t.accent : null,
          }),
        )
        .on_click(onClick)
        .child(div().relative().child(label));

    return v_flex()
      .id("deck-title-modal")
      .track_focus(this.modalFocus)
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
      .bg(t.background)
      .text_color(t.foreground)
      .overflow_hidden()
      .child(
        renderChamferFrame({
          cutX: 3.5,
          cutY: 7,
          fillFrom: withAlpha(t.accent, "16"),
          fillTo: withAlpha(t.surface, "f4"),
          borderCol: withAlpha(t.accent, "66"),
          accentCol: t.accent,
          leftRailCol: t.accent,
        }),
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
          .child(
            div()
              .font_family(monoFont())
              .text_size(9)
              .text_color(t.dim)
              .child("ESC"),
          ),
      )
      .child(
        div()
          .relative()
          .font_family(monoFont())
          .text_size(9)
          .text_color(t.muted)
          .child(`DEFAULT: ${DEFAULT_DECK_TITLE}  (TIP: USE // FOR SPLIT ACCENT)`),
      )
      .when(Boolean(this.titleInput), (el) =>
        el.child(
          div()
            .relative()
            .w_full()
            .child(
              Input.new(this.titleInput)
                .h(32)
                .px(9)
                .border_1()
                .border_color(this.titleFocused ? t.accent : withAlpha(t.border, "aa"))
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
            actionBtn("deck-title-reset", "RESET DEFAULT", false, () =>
              this.submitTitleModal(true),
            ),
          )
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(actionBtn("deck-title-cancel", "CANCEL", false, close))
              .child(
                actionBtn("deck-title-save", "APPLY", true, () =>
                  this.submitTitleModal(false),
                ),
              ),
          ),
      );
  }

  openCommandModal(item, targetId) {
    if (!item?.name) return;
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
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
    const close = () => {
      const id = props()?.overlay;
      if (id) closeOverlay(id);
    };
    const isProject = this.commandScope === "project";
    const actionBtn = (id, label, primary, onClick) =>
      div()
        .id(id)
        .relative()
        .h(26)
        .px(11)
        .font_family(monoFont())
        .text_size(9.5)
        .font_bold()
        .text_color(primary ? t.foreground : t.muted)
        .overflow_hidden()
        .flex()
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(withAlpha(t.accent, "18")).text_color(t.foreground))
        .child(
          renderChamferFrame({
            cutX: 10,
            cutY: 26,
            fillFrom: primary ? withAlpha(t.accent, "32") : withAlpha(t.surface, "cc"),
            fillTo: primary ? withAlpha(t.surface, "cc") : null,
            borderCol: primary ? t.accent : withAlpha(t.border, "99"),
            accentCol: primary ? t.accent : null,
          }),
        )
        .on_click(onClick)
        .child(div().relative().child(label));

    return v_flex()
      .id("deck-command-modal")
      .track_focus(this.modalFocus)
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
      .bg(t.background)
      .text_color(t.foreground)
      .overflow_hidden()
      .child(
        renderChamferFrame({
          cutX: 3.5,
          cutY: 7,
          fillFrom: withAlpha(t.accent, "16"),
          fillTo: withAlpha(t.surface, "f4"),
          borderCol: withAlpha(t.accent, "66"),
          accentCol: t.accent,
          leftRailCol: t.accent,
        }),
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
                  .child(`EXECUTE // /${String(this.commandName).toUpperCase()}`),
              )
              .child(
                div()
                  .px(4)
                  .py(0.5)
                  .bg(isProject ? withAlpha(t.accent, "22") : withAlpha(t.raised, "cc"))
                  .text_size(9)
                  .font_bold()
                  .text_color(isProject ? t.accent : t.dim)
                  .child(isProject ? "PROJECT" : "GLOBAL"),
              ),
          )
          .child(
            div()
              .font_family(monoFont())
              .text_size(9)
              .text_color(t.dim)
              .child("ESC"),
          ),
      )
      .child(
        div()
          .relative()
          .font_family(monoFont())
          .text_size(9)
          .text_color(t.muted)
          .truncate()
          .child(this.commandDesc || "Enter optional arguments and execute or save to draft."),
      )
      .when(Boolean(this.commandInput), (el) =>
        el.child(
          div()
            .relative()
            .w_full()
            .child(
              Input.new(this.commandInput)
                .h(32)
                .px(9)
                .border_1()
                .border_color(this.commandFocused ? t.accent : withAlpha(t.border, "aa"))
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
          .child(`PREVIEW: /${this.commandName}${this.commandArgs?.trim() ? ` ${this.commandArgs.trim()}` : ""}`),
      )
      .child(div().flex_1())
      .child(
        h_flex()
          .relative()
          .w_full()
          .items_center()
          .justify_between()
          .child(
            actionBtn("deck-cmd-draft", "TO DRAFT", false, (_e, cx) =>
              this.submitCommandModal("draft", cx),
            ),
          )
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(actionBtn("deck-cmd-cancel", "CANCEL", false, close))
              .child(
                actionBtn("deck-cmd-exec", "EXECUTE", true, (_e, cx) =>
                  this.submitCommandModal("send", cx),
                ),
              ),
          ),
      );
  }

  openRoleDispatchModal(roleId, targetId) {
    if (!roleId) return;
    this.hoveredSettledKey = null;
    this.hoveredTouchedKey = null;
    this.hoveredRoleId = null;
    this.hoveredSeqId = null;
    this.hoveredArchiveHeader = false;
    openOverlay({
      mod: "pi-deck",
      kind: "dialog",
      width: 480,
      height: 246,
      props: {
        modal: "dispatch",
        roleId,
        targetId: targetId || this.targetId || null,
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
    const close = () => {
      const id = props()?.overlay;
      if (id) closeOverlay(id);
    };
    const rv = roleVisual(this.dispatchRoleId);
    const roleCol = t[rv.colorKey] ?? t.accent;
    const actionBtn = (id, label, primary, onClick) =>
      div()
        .id(id)
        .relative()
        .h(26)
        .px(11)
        .font_family(monoFont())
        .text_size(9.5)
        .font_bold()
        .text_color(primary ? t.foreground : t.muted)
        .overflow_hidden()
        .flex()
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(withAlpha(roleCol, "18")).text_color(t.foreground))
        .child(
          renderChamferFrame({
            cutX: 10,
            cutY: 26,
            fillFrom: primary ? withAlpha(roleCol, "32") : withAlpha(t.surface, "cc"),
            fillTo: primary ? withAlpha(t.surface, "cc") : null,
            borderCol: primary ? roleCol : withAlpha(t.border, "99"),
            accentCol: primary ? roleCol : null,
          }),
        )
        .on_click(onClick)
        .child(div().relative().child(label));

    return v_flex()
      .id("deck-dispatch-modal")
      .track_focus(this.modalFocus)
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
      .bg(t.background)
      .text_color(t.foreground)
      .overflow_hidden()
      .child(
        renderChamferFrame({
          cutX: 3.5,
          cutY: 7,
          fillFrom: withAlpha(roleCol, "16"),
          fillTo: withAlpha(t.surface, "f4"),
          borderCol: withAlpha(roleCol, "66"),
          accentCol: roleCol,
          leftRailCol: roleCol,
        }),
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
                  .child(`DISPATCH // ${String(this.dispatchRoleId).toUpperCase()}`),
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
          .child(`Sends a herdr_dispatch request for "${this.dispatchRoleId}" (wait: true) to the main orchestrator.`),
      )
      .when(Boolean(this.dispatchInput), (el) =>
        el.child(
          div()
            .relative()
            .w_full()
            .child(
              Input.new(this.dispatchInput)
                .h(34)
                .px(9)
                .border_1()
                .border_color(this.dispatchFocused ? roleCol : withAlpha(t.border, "aa"))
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
            actionBtn("deck-disp-draft", "TO DRAFT", false, (_e, cx) =>
              this.submitDispatchModal("draft", cx),
            ),
          )
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(actionBtn("deck-disp-cancel", "CANCEL", false, close))
              .child(
                actionBtn("deck-disp-send", "DISPATCH", true, (_e, cx) =>
                  this.submitDispatchModal("send", cx),
                ),
              ),
          ),
      );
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
    const close = () => {
      const id = props()?.overlay;
      if (id) closeOverlay(id);
    };
    const summary = summarizeCostLedger({
      entries: this.ledgerEntries,
      liveEntries: this.ledgerLiveEntries,
      range: this.ledgerRange,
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
        .overflow_hidden()
        .child(
          renderChamferFrame({
            cutX: 5,
            cutY: 16,
            fillFrom: withAlpha(t.surface, "ee"),
            fillTo: withAlpha(t.background, "cc"),
            borderCol: withAlpha(t.border, "aa"),
            accentCol: withAlpha(col, "88"),
          }),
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
          div()
            .relative()
            .font_family(monoFont())
            .text_size(16)
            .font_bold()
            .text_color(col)
            .truncate()
            .child(value),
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
                    (() => {
                      const mp = this._mp ?? motionPolicy(shared("pi-deck.motion"));
                      return div()
                        .id(`deck-ledger-bar-${prefix}-${idx}`)
                        .h_full()
                        .w(`${Math.max(item.cost > 0 ? 3 : 0, Math.round(item.sharePct))}%`)
                        .bg(barColor)
                        .when(mp.spring, (b) => b.spring("width", { response: 320, damping: 0.85 }))
                        .when(!mp.spring && mp.transitions, (b) =>
                          b.transition("width", { duration: 240, easing: "ease-out" }),
                        );
                    })(),
                  ),
              ),
          ),
        );

    return v_flex()
      .id("deck-ledger-modal")
      .track_focus(this.modalFocus)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          close();
          cx.stop_propagation();
        } else if (e.key === "1") {
          this.ledgerRange = "today";
          cx.notify();
        } else if (e.key === "2") {
          this.ledgerRange = "7d";
          cx.notify();
        } else if (e.key === "3") {
          this.ledgerRange = "30d";
          cx.notify();
        } else if (e.key === "4") {
          this.ledgerRange = "all";
          cx.notify();
        }
      })
      .size_full()
      .p(16)
      .gap(12)
      .bg(t.background)
      .text_color(t.foreground)
      .overflow_hidden()
      // Header
      .child(
        h_flex()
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
                  const active = this.ledgerRange === r.id;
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
                      this.ledgerRange = r.id;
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
                  .on_click((_e, cx) => this.refreshLedgerModal(cx))
                  .child(this.ledgerLoading ? "…" : "↻"),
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
              formatCost(summary.totalCost) || "$0.00",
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
              topProject ? `${formatCost(topProject.cost) || "$0.00"} (${Math.round(topProject.sharePct)}%)` : "No data",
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
          .child(renderBarList("BY TIER / MODEL", summary.byTierOrModel, t.ansi5 || t.accent, "model")),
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
                                .text_color(e.isSubagent ? (t.ansi5 || t.accent) : t.accent)
                                .child(e.isSubagent ? (e.role || "SUB").toUpperCase().slice(0, 6) : "MAIN"),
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
                                .child(e.tierId ? `/${e.tierId}` : (e.modelId || "—")),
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
                                .text_color(e.cacheHitPct !== null && e.cacheHitPct >= 70 ? t.ansi2 : t.dim)
                                .child(e.cacheHitPct !== null ? `${Math.round(e.cacheHitPct)}%` : "—"),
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
      );
  }

  render(cx) {
    const t = theme();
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
      agents: liveAgents,
      pinnedId: this.pinnedId,
      telemetryMap: this.telemetryMap,
      now,
    });

    const nextSig = this.computeSignature(ctxData, liveAgents);
    if (!checking() && nextSig !== this.loadedSig && !this.loadPending) {
      this.refreshAll(cx, false);
    }

    if (sidebarNarrow) {
      this.stopTickTimer();
      return this.renderRail(
        agentData,
        nonPiTarget ? null : resolved.targetId,
        nonPiTarget?.agent?.address ?? null,
        t,
      );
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
    this.ensureTickTimer(workerCounts.live > 0 || tel?.status === "working", cx);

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
            .relative()
            .h(16)
            .px(5.5)
            .flex_none()
            .items_center()
            .overflow_hidden()
            .child(
              renderChamferFrame({
                cutX: 14,
                cutY: 28,
                fillFrom: withAlpha(t.blocked, "2a"),
                borderCol: withAlpha(t.blocked, "88"),
                accentCol: t.blocked,
              }),
            )
            .child(
              div()
                .relative()
                .font_family(monoFont())
                .text_size(ts.micro)
                .font_bold()
                .text_color(t.blocked)
                .child(`${workerCounts.blocked} BLOCKED`),
            )
        : workerCounts.live > 0
          ? h_flex()
              .relative()
              .h(16)
              .px(5.5)
              .flex_none()
              .items_center()
              .overflow_hidden()
              .child(
                renderChamferFrame({
                  cutX: 14,
                  cutY: 28,
                  fillFrom: withAlpha(t.working, "24"),
                  borderCol: withAlpha(t.working, "77"),
                  accentCol: t.working,
                }),
              )
              .child(
                div()
                  .relative()
                  .font_family(monoFont())
                  .text_size(ts.micro)
                  .font_bold()
                  .text_color(t.working)
                  .child(`${workerCounts.live} LIVE`),
              )
          : workerCounts.settled > 0
            ? div().font_family(monoFont()).text_size(ts.micro).text_color(t.muted).child(`${workerCounts.settled} ARCHIVED`)
            : div().font_family(monoFont()).text_size(ts.micro).text_color(t.muted).child("STANDBY");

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

    return v_flex()
      .id("pi-deck-root")
      .on_size_change((sz, cx) => {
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
      .when(!isSidebar && (isFloat || !bare), (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      // Futuristic Cyber-Avionics Command Masthead
      .child(
        h_flex()
          .relative()
          .h(31)
          .flex_none()
          .px(9)
          .gap(4)
          .items_center()
          .border_b(1)
          .border_color(withAlpha(t.border, "cc"))
          .overflow_hidden()
          .child(
            renderGradientOverlay(90, "#ffffff07", "#00000000"),
          )
          .child(
            div()
              .absolute()
              .bottom(0)
              .left(0)
              .w(26)
              .h(1.5)
              .bg(t.accent),
          )
          .child(svg("mods/pi-deck/deck.svg").size(12.5).flex_none().text_color(t.accent))
          .child(
            h_flex()
              .id("deck-masthead-title")
              .min_w(0)
              .px(2.5)
              .py(1)
              .gap(3.5)
              .items_center()
              .font_family(monoFont())
              .text_size(10)
              .font_bold()
              .cursor_pointer()
              .hover((s) => s.bg(withAlpha(t.accent, "16")))
              .tooltip(`${deckTitle} · Click to configure title`)
              .on_mouse_down("left", stop)
              .on_click(() => this.openTitleModal())
              .when(Boolean(titleSegs.lead), (el) =>
                el.child(div().flex_none().text_color(t.accent).child(titleSegs.lead)),
              )
              .when(Boolean(titleSegs.sep), (el) =>
                el.child(div().flex_none().text_size(9.5).text_color(t.accent).child(titleSegs.sep)),
              )
              .child(
                div()
                  .min_w(0)
                  .truncate()
                  .text_color(t.foreground)
                  .child(titleSegs.rest),
              ),
          )
          .child(
            h_flex()
              .flex_none()
              .ml(1)
              .px(3.5)
              .h(14)
              .gap(2.5)
              .items_center()
              .bg(withAlpha(t.accent, "16"))
              .border_l(1.5)
              .border_color(t.accent)
              .child(
                div()
                  .size(4)
                  .bg(mainWorking ? t.working : t.ansi2)
                  .when(mp.ambient, (d) =>
                    d.loop("opacity", { from: 0.35, to: 1.0, period: 1600, easing: "ease-in-out" }),
                  ),
              )
              .child(
                div()
                  .font_family(monoFont())
                  .text_size(ts.micro)
                  .font_bold()
                  .text_color(t.muted)
                  .child(mainWorking ? "ENGAGED" : "SYS.OK"),
              ),
          )
          .child(div().flex_1())
          .child(
            div()
              .id("deck-motion-toggle")
              .size(22)
              .rounded(5)
              .flex()
              .items_center()
              .justify_center()
              .font_family(monoFont())
              .text_size(ts.label)
              .font_bold()
              .text_color(mp.mode === "full" ? t.accent : mp.mode === "subtle" ? t.muted : t.dim)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(motionTip)
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => this.cycleMotionMode(cx))
              .child(motionGlyph),
          )
          .child(
            div()
              .id("deck-theme-toggle")
              .size(22)
              .rounded(5)
              .flex()
              .items_center()
              .justify_center()
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .tooltip(
                String(t.accent || "").toLowerCase() === "#df6848" ||
                  String(t.accent || "").toLowerCase() === "#e56b4e"
                  ? "Theme: Vermilion (click for Platinum)"
                  : "Theme: Platinum (click for Vermilion)",
              )
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => this.cycleTheme(cx))
              .child(
                div()
                  .size(10)
                  .rounded(5)
                  .border_1()
                  .border_color(withAlpha(t.muted, "aa"))
                  .flex()
                  .items_center()
                  .justify_center()
                  .child(
                    div()
                      .size(5)
                      .rounded(3)
                      .bg(
                        String(t.accent || "").toLowerCase() === "#df6848" ||
                          String(t.accent || "").toLowerCase() === "#e56b4e"
                          ? "#df6848"
                          : "#d8d8e0",
                      ),
                  ),
              ),
          )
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
                  ? svg("mods/pi-deck/icons/spinner.svg")
                      .size(12)
                      .text_color(t.accent)
                      .when(mp.spin, (s) => s.spin(900))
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
              // Zone 2: Explicit 02 // COCKPIT scope header
              .child(
                v_flex()
                  .w_full()
                  .flex_none()
                  .gap(6)
                  .child(
                    h_flex()
                      .w_full()
                      .h(24)
                      .px(2)
                      .gap(4.5)
                      .items_center()
                      .child(
                        div()
                          .font_family(monoFont())
                          .text_size(9)
                          .font_bold()
                          .text_color(t.accent)
                          .child("◈"),
                      )
                      .child(
                        div()
                          .font_family(monoFont())
                          .text_size(ts.label)
                          .font_semibold()
                          .text_color(t.muted)
                          .child("02"),
                      )
                      .child(
                        div()
                          .text_size(ts.label)
                          .font_bold()
                          .text_color(t.foreground)
                          .child("COCKPIT"),
                      )
                      .when(Boolean(headerBadgeAddr), (el) =>
                        el.child(
                          h_flex()
                            .id("deck-target-badge")
                            .relative()
                            .h(17)
                            .px(5.5)
                            .gap(4)
                            .items_center()
                            .overflow_hidden()
                            .font_family(monoFont())
                            .text_size(9)
                            .font_bold()
                            .text_color(t.foreground)
                            .cursor_pointer()
                            .child(
                              renderChamferFrame({
                                cutX: 14,
                                cutY: 28,
                                fillFrom: withAlpha(t.accent, "1c"),
                                borderCol: !nonPiTarget && resolved.pinned ? t.accent : withAlpha(t.accent, "66"),
                                accentCol: !nonPiTarget && resolved.pinned ? t.accent : null,
                              }),
                            )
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
                                this.hoveredSettledKey = null;
                                this.hoveredTouchedKey = null;
                                this.hoveredRoleId = null;
                                this.hoveredSeqId = null;
                                this.hoveredArchiveHeader = false;
                                this.refreshAll(cx, true);
                              } else if (activeSpaceOrchs.length > 1) {
                                this.switcherOpen = !this.switcherOpen;
                                cx.notify();
                              }
                            })
                            .child(
                              (!nonPiTarget && mainWorking) || headerBadgeStatus === "working"
                                ? svg("mods/pi-deck/icons/spinner.svg")
                                    .size(9)
                                    .text_color(t.working)
                                    .when(mp.spin, (s) => s.spin(900))
                                : div().size(4.5).bg(statusBadgeColor(headerBadgeStatus, t)),
                            )
                            .child(div().relative().child(headerBadgeAddr))
                            .when(!nonPiTarget && resolved.pinned, (e) =>
                              e.child(svg("mods/pi-deck/icons/pin.svg").size(9).text_color(t.accent)),
                            ),
                        ),
                      )
                      .child(
                        renderDashedBusLine(withAlpha(t.border, "88"), withAlpha(t.accent, "88"), {
                          active: mainWorking || headerBadgeStatus === "working",
                          packetCol: t.working,
                          mp,
                        }),
                      )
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
                      .when(Boolean(headerBadgeAddr) && (Boolean(nonPiTarget) || activeSpaceOrchs.length <= 1), (el) => {
                        if (!nonPiTarget && tel) {
                          const isW = tel.status === "working";
                          const phaseMeta = cockpitPhaseMeta(tel.cockpit ?? null, isW, workerCounts.working ?? 0);
                          const phaseCol = t[phaseMeta.colorKey] ?? t.dim;
                          const phaseElapsedMs =
                            isW && typeof tel.cockpit?.phaseStartedAt === "number"
                              ? Math.max(0, now - tel.cockpit.phaseStartedAt)
                              : isW && typeof tel.cockpit?.turnStartedAt === "number"
                                ? Math.max(0, now - tel.cockpit.turnStartedAt)
                                : null;
                          const phaseText =
                            phaseElapsedMs !== null && phaseMeta.key !== "idle"
                              ? `${phaseMeta.label} · ${formatDuration(phaseElapsedMs)}`
                              : phaseMeta.label;
                          return el.child(
                            h_flex()
                              .relative()
                              .flex_none()
                              .h(18)
                              .px(6.5)
                              .gap(4)
                              .items_center()
                              .overflow_hidden()
                              .child(
                                renderChamferFrame({
                                  cutX: 9,
                                  cutY: 28,
                                  fillFrom:
                                    phaseMeta.key === "idle"
                                      ? withAlpha(t.background, "99")
                                      : withAlpha(phaseCol, "26"),
                                  borderCol:
                                    phaseMeta.key === "idle"
                                      ? withAlpha(t.border, "99")
                                      : withAlpha(phaseCol, "88"),
                                  accentCol: phaseMeta.key === "idle" ? null : phaseCol,
                                  slashCol:
                                    phaseMeta.key === "idle" ? null : withAlpha(phaseCol, "16"),
                                }),
                              )
                              .child(
                                div()
                                  .size(4.5)
                                  .bg(phaseCol)
                                  .when(phaseMeta.key !== "idle" && mp.ambient, (d) =>
                                    d.loop("opacity", {
                                      from: 0.3,
                                      to: 1.0,
                                      period: 950,
                                      easing: "ease-in-out",
                                    }),
                                  ),
                              )
                              .child(
                                div()
                                  .relative()
                                  .font_family(monoFont())
                                  .text_size(ts.micro)
                                  .font_bold()
                                  .text_color(phaseMeta.key === "idle" ? t.muted : phaseCol)
                                  .child(phaseText),
                              ),
                          );
                        }
                        return el.child(
                          div()
                            .text_size(10)
                            .text_color(headerBadgeStatus === "working" ? t.working : t.dim)
                            .child(headerBadgeStatus === "working" ? "working" : "idle"),
                        );
                      }),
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
                                this.hoveredSettledKey = null;
                                this.hoveredTouchedKey = null;
                                this.hoveredRoleId = null;
                                this.hoveredSeqId = null;
                                this.hoveredArchiveHeader = false;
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
                          index: "03",
                          id: "deck-harness-header",
                          open: this.folds.harness,
                          title: "HARNESS",
                          count: workerCounts.total,
                          right: harnessRight,
                          onClick: (_e, cx) => this.toggleFold("harness", cx),
                          t,
                          busActive: workerCounts.live > 0,
                          busCol: t.working,
                        }),
                      )
                      .when(this.folds.harness, (e) => {
                        const rolesDock = this.renderRolesDock(tel?.configuredRoles, workers, t);
                        const timelineCard =
                          workerCounts.total > 0 ? this.renderHarnessTimeline(workers, now, t) : null;
                        const blockedWorkers = liveWorkers.filter((w) => w.status === "blocked");
                        const blockedBanner =
                          workerCounts.total > 0 ? this.renderBlockedBanner(blockedWorkers, now, t) : null;
                        const cleanableAddrs = [
                          ...new Set(
                            settledWorkers
                              .filter((w) => w.isLive && !w.writable && typeof w.address === "string" && w.address)
                              .map((w) => w.address),
                          ),
                        ];
                        if (settledWorkers.length === 0 && this.hoveredArchiveHeader) {
                          this.hoveredArchiveHeader = false;
                        }
                        return e.child(
                          v_flex()
                            .w_full()
                            .gap(6)
                            .when(Boolean(rolesDock), (grp) => grp.child(rolesDock))
                            .when(Boolean(blockedBanner), (grp) => grp.child(blockedBanner))
                            .when(liveWorkers.length > 0, (grp) =>
                              grp
                                .when(settledWorkers.length > 0, (hdr) =>
                                  hdr.child(
                                    div()
                                      .px(4)
                                      .font_family(monoFont())
                                      .text_size(9)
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
                            .when(Boolean(timelineCard), (grp) => grp.child(timelineCard))
                            .when(settledWorkers.length > 0, (grp) =>
                              grp
                                .child(
                                  h_flex()
                                    .id("deck-harness-settled-header")
                                    .relative()
                                    .h(24)
                                    .px(7)
                                    .gap(5)
                                    .items_center()
                                    .overflow_hidden()
                                    .cursor_pointer()
                                    .on_hover((hovered, cx) => {
                                      const prev = this.hoveredArchiveHeader;
                                      if (hovered !== prev) {
                                        this.hoveredArchiveHeader = hovered;
                                        cx.notify();
                                      }
                                    })
                                    .on_mouse_down("left", stop)
                                    .on_click((_e, cx) => this.toggleFold("harnessSettled", cx))
                                    .child(
                                      renderChamferFrame({
                                        cutX: 3,
                                        cutY: 16,
                                        fillFrom: withAlpha(t.surface, "cc"),
                                        borderCol: withAlpha(t.border, "99"),
                                        specularRim: this.hoveredArchiveHeader,
                                      }),
                                    )
                                    .child(
                                      div()
                                        .absolute()
                                        .left(0)
                                        .top(0)
                                        .bottom(0)
                                        .w(2)
                                        .flex()
                                        .items_center()
                                        .child(
                                          div()
                                            .id("deck-archive-blade")
                                            .w(2)
                                            .h(
                                              this.folds.harnessSettled
                                                ? 12
                                                : this.hoveredArchiveHeader
                                                  ? 9
                                                  : 0,
                                            )
                                            .bg(t.accent)
                                            .when(mp.spring, (d) =>
                                              d.spring("height", { response: 200, damping: 0.85 }),
                                            ),
                                        ),
                                    )
                                    .child(
                                      div()
                                        .font_family(monoFont())
                                        .text_size(9)
                                        .font_bold()
                                        .text_color(t.dim)
                                        .child(this.folds.harnessSettled ? "▾" : "▸"),
                                    )
                                    .child(
                                      div()
                                        .font_family(monoFont())
                                        .text_size(9.5)
                                        .font_bold()
                                        .text_color(t.muted)
                                        .child("ARCHIVE"),
                                    )
                                    .child(
                                      div()
                                        .px(4)
                                        .bg(withAlpha(t.background, "aa"))
                                        .font_family(monoFont())
                                        .text_size(9)
                                        .font_bold()
                                        .text_color(t.muted)
                                        .child(String(workerCounts.settled)),
                                    )
                                    .child(div().flex_1())
                                    .when(cleanableAddrs.length > 0, (s) =>
                                      s.child(
                                        div()
                                          .id("deck-harness-clean")
                                          .relative()
                                          .h(17)
                                          .px(6)
                                          .font_family(monoFont())
                                          .text_size(9)
                                          .font_bold()
                                          .text_color(t.accent)
                                          .overflow_hidden()
                                          .flex()
                                          .items_center()
                                          .cursor_pointer()
                                          .tooltip(`Purge ${cleanableAddrs.length} settled read-only pane(s)`)
                                          .on_mouse_down("left", stop)
                                          .on_click((_ev, cx) => {
                                            cx.stop_propagation();
                                            this.cleanSettledWorkers(cleanableAddrs, cx);
                                          })
                                          .child(
                                            renderChamferFrame({
                                              cutX: 14,
                                              cutY: 28,
                                              fillFrom: withAlpha(t.accent, "24"),
                                              borderCol: withAlpha(t.accent, "88"),
                                              accentCol: t.accent,
                                            }),
                                          )
                                          .child(
                                            div()
                                              .relative()
                                              .child(this.cleaningWorkers ? "…" : `PURGE ${cleanableAddrs.length}`),
                                          ),
                                      ),
                                    )
                                    .when(workerCounts.completed > 0, (s) =>
                                      s.child(
                                        div()
                                          .font_family(monoFont())
                                          .text_size(9)
                                          .font_bold()
                                          .text_color(t.ansi2)
                                          .child(`✓${workerCounts.completed}`),
                                      ),
                                    )
                                    .when(workerCounts.failed > 0, (s) =>
                                      s.child(
                                        div()
                                          .font_family(monoFont())
                                          .text_size(9)
                                          .font_bold()
                                          .text_color(t.ansi1)
                                          .child(`✕${workerCounts.failed}`),
                                      ),
                                    ),
                                )
                                .when(this.folds.harnessSettled, (list) => {
                                  const ARCHIVE_PREVIEW_LIMIT = 4;
                                  const visibleSettled = this.archiveShowAll
                                    ? settledWorkers
                                    : settledWorkers.slice(0, ARCHIVE_PREVIEW_LIMIT);
                                  const hiddenArchiveCount = Math.max(
                                    0,
                                    settledWorkers.length - visibleSettled.length,
                                  );
                                  return list.child(
                                    v_flex()
                                      .relative()
                                      .overflow_hidden()
                                      .p(3.5)
                                      .gap(1.5)
                                      .child(
                                        renderChamferFrame({
                                          cutX: 3.2,
                                          cutY: 8,
                                          fillFrom: withAlpha(t.surface, "cc"),
                                          borderCol: withAlpha(t.border, "88"),
                                        }),
                                      )
                                      .children(
                                        visibleSettled.map((w) =>
                                          this.renderSettledWorkerRow(w, workers, tel?.touched ?? null, t),
                                        ),
                                      )
                                      .when(settledWorkers.length > ARCHIVE_PREVIEW_LIMIT, (grp) =>
                                        grp.child(
                                          h_flex()
                                            .id("deck-archive-toggle")
                                            .relative()
                                            .h(20)
                                            .w_full()
                                            .mt(1)
                                            .px(6)
                                            .items_center()
                                            .justify_center()
                                            .overflow_hidden()
                                            .cursor_pointer()
                                            .hover((s) => s.bg(withAlpha(t.raised, "aa")))
                                            .on_mouse_down("left", stop)
                                            .on_click((_e, cx) => {
                                              cx.stop_propagation();
                                              this.archiveShowAll = !this.archiveShowAll;
                                              cx.notify();
                                            })
                                            .child(
                                              renderChamferFrame({
                                                cutX: 2.5,
                                                cutY: 5,
                                                borderCol: withAlpha(t.border, "aa"),
                                              }),
                                            )
                                            .child(
                                              div()
                                                .font_family(monoFont())
                                                .text_size(9)
                                                .text_color(t.muted)
                                                .child(
                                                  this.archiveShowAll
                                                    ? `▴ SHOW RECENT ${ARCHIVE_PREVIEW_LIMIT}`
                                                    : `▾ +${hiddenArchiveCount} OLDER RUNS`,
                                                ),
                                            ),
                                        ),
                                      ),
                                  );
                                }),
                            ),
                        );
                      }),
                  )
                  // TOUCHED section
                  .child(
                    v_flex()
                      .w_full()
                      .gap(4.5)
                      .child(
                        this.renderSectionHeader({
                          index: "04",
                          id: "deck-touched-header",
                          open: this.folds.touched,
                          title: "TOUCHED",
                          count: touchedTotals.files,
                          right:
                            touchedFiles.length === 0
                              ? div().font_family(monoFont()).text_size(9).text_color(t.dim).child("CLEAN")
                              : h_flex()
                                  .id("deck-touched-all")
                                  .relative()
                                  .h(18)
                                  .px(6.5)
                                  .gap(4)
                                  .items_center()
                                  .overflow_hidden()
                                  .cursor_pointer()
                                  .tooltip("View combined diff matrix")
                                  .on_mouse_down("left", stop)
                                  .on_click((_e, cx) => {
                                    cx.stop_propagation();
                                    this.selectCombinedDiff(touchedFiles, cx);
                                  })
                                  .child(
                                    renderChamferFrame({
                                      cutX: 9,
                                      cutY: 28,
                                      fillFrom:
                                        this.selectedDiffKey === "__all__"
                                          ? withAlpha(t.accent, "28")
                                          : withAlpha(t.background, "aa"),
                                      borderCol:
                                        this.selectedDiffKey === "__all__"
                                          ? t.accent
                                          : withAlpha(t.border, "aa"),
                                      accentCol: this.selectedDiffKey === "__all__" ? t.accent : null,
                                    }),
                                  )
                                  .child(renderDiffStatBar(touchedTotals.added, touchedTotals.removed, t))
                                  .child(
                                    h_flex()
                                      .relative()
                                      .gap(3)
                                      .font_family(monoFont())
                                      .text_size(9)
                                      .font_bold()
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
                            .relative()
                            .overflow_hidden()
                            .p(4)
                            .gap(2)
                            .child(
                              renderChamferFrame({
                                cutX: 3.2,
                                cutY: 3.8,
                                fillFrom: withAlpha(t.surface, "cc"),
                                fillTo: withAlpha(t.background, "88"),
                                fillAngle: 180,
                                borderCol: withAlpha(t.border, "99"),
                                accentCol: withAlpha(t.accent, "66"),
                              }),
                            )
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
