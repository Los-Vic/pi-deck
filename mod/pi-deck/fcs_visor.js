import { div, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  withAlpha,
  monoFont,
  displayFont,
  deckPalette,
  buildStrokePath,
  buildPolygonFill,
  getCachedLinearGradient,
  renderOpticalGlow,
  renderInvertedPlate,
  renderSlashOverlay,
  renderCrispText,
  renderIndexTag,
  renderSmokedVisorWell,
  renderRegistrationMark,
} from "./chrome_primitives.js";
import {
  formatTokPerSec,
  formatCompactTokens,
  formatContextHeroPctParts,
  buildCenteredBiWingGyroGeometry,
  buildWingTxRateSeries,
  buildWingPhaseLogicTrace,
  computeTtftHealthCells,
  motionPolicy,
} from "./deck_model.js";

const GYRO_PATH_CACHE_MAX = 64;
const gyroPathCache = new Map();

function getCachedGyroEntry(key, buildFn) {
  if (gyroPathCache.has(key)) {
    const hit = gyroPathCache.get(key);
    gyroPathCache.delete(key);
    gyroPathCache.set(key, hit);
    return hit;
  }
  const built = buildFn();
  if (gyroPathCache.size >= GYRO_PATH_CACHE_MAX) {
    const oldestKey = gyroPathCache.keys().next().value;
    if (oldestKey !== undefined) gyroPathCache.delete(oldestKey);
  }
  gyroPathCache.set(key, built);
  return built;
}

function appendBezierWave(pb, coords) {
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
}

function buildDashedPolyline(points, width = 1.0, dash = [3, 4]) {
  if (!Array.isArray(points) || points.length < 2) return null;
  let pb = PathBuilder.stroke(width);
  if (typeof pb.dash_array === "function") pb = pb.dash_array(dash);
  pb = pb.move_to(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    pb = pb.line_to(points[i][0], points[i][1]);
  }
  return pb.build();
}

function buildBiWingGyroStaticPaths(compactAtPct = null, visorWidth = 260) {
  const gateKey =
    typeof compactAtPct === "number" && Number.isFinite(compactAtPct)
      ? Math.round(compactAtPct * 10)
      : "none";
  const bucketW = Math.round((Number(visorWidth) || 260) / 8) * 8;
  const key = `panoramic-holo-gyro-v2:${bucketW}:${gateKey}`;
  return getCachedGyroEntry(key, () => {
    const geo = buildCenteredBiWingGyroGeometry({
      pct: null,
      compactAtPct,
      toCompactPct: 100,
      visorWidth: bucketW,
    });
    const coreShieldPath = buildPolygonFill(geo.coreShieldPoly);
    const radarInnerPaths = geo.radarRingArcs
      .slice(0, 2)
      .map((pts) => buildDashedPolyline(pts, 0.9, [3, 4]))
      .filter(Boolean);
    const radarOuterPaths = geo.radarRingArcs
      .slice(2)
      .map((pts) => buildStrokePath(pts, 0.8, false))
      .filter(Boolean);
    const azimuthRayPaths = geo.azimuthRays
      .map((pts) => buildStrokePath(pts, 0.8, false))
      .filter(Boolean);
    const horizonWingPaths = geo.horizonWingLines
      .map((pts) => buildDashedPolyline(pts, 1.0, [3, 3]))
      .filter(Boolean);

    const segmentPaths = geo.segments.map((seg) => ({
      index: seg.index,
      coarse: seg.coarse,
      fillPath: buildPolygonFill(seg.poly),
      strokePath: buildStrokePath(seg.poly, 0.75, true),
    }));
    const fuelSocketPaths = geo.fuelSegments.map((fs) => ({
      index: fs.index,
      trackFillPath: buildPolygonFill(fs.trackPoly),
      trackStrokePath: buildStrokePath(fs.trackPoly, 0.65, true),
    }));
    const bezelArcPaths = geo.bezelArcs
      .map((pts) => buildStrokePath(pts, 1.0, false))
      .filter(Boolean);
    const innerLensPath = buildStrokePath(geo.innerLensArc, 0.85, false);
    const wingInnerPaths = geo.wingInnerArcs
      .map((pts) => buildStrokePath(pts, 1.25, false))
      .filter(Boolean);
    const wingOuterPaths = geo.wingOuterArcs
      .map((pts) => buildStrokePath(pts, 0.9, false))
      .filter(Boolean);
    const wingPitchPaths = geo.wingPitchTicks
      .map((wt) => ({
        isHorizon: wt.isHorizon,
        path: buildStrokePath(wt.pts, wt.isHorizon ? 1.4 : 0.95, false),
      }))
      .filter((wt) => Boolean(wt.path));
    const cornerSightPaths = geo.cornerSights
      .map((cs) => ({
        key: cs.key,
        path: buildStrokePath(cs.pts, 1.0, false),
      }))
      .filter((cs) => Boolean(cs.path));
    const splitGatePath = buildStrokePath(geo.splitGatePts, 1.4, false);
    const tickPaths = geo.ticks.map((tk) => ({
      pct: tk.pct,
      path: buildStrokePath(
        tk.pts,
        tk.pct === 50 || tk.pct === 75 || tk.pct === 100 ? 1.4 : 1.05,
        false,
      ),
    }));
    const minorTickPaths = geo.minorTicks
      .map((tk) => buildStrokePath(tk.pts, 0.85, false))
      .filter(Boolean);
    const compactionGatePath = geo.compactionGate
      ? buildStrokePath(geo.compactionGate.pts, 1.7, false)
      : null;

    return {
      geo,
      coreShieldPath,
      radarInnerPaths,
      radarOuterPaths,
      azimuthRayPaths,
      horizonWingPaths,
      segmentPaths,
      fuelSocketPaths,
      bezelArcPaths,
      innerLensPath,
      wingInnerPaths,
      wingOuterPaths,
      wingPitchPaths,
      cornerSightPaths,
      splitGatePath,
      tickPaths,
      minorTickPaths,
      compactionGatePath,
    };
  });
}

function renderLeftTxRateWing({
  leftPx,
  topPx,
  widthPx,
  heightPx,
  series,
  isLive,
  isWorking,
  canPaint,
  motion,
  t,
  pal,
}) {
  if (widthPx < 28) return null;
  const plotH = Math.max(28, heightPx - 12);
  const accentCol = isLive ? t.working : t.accent;
  const baselinePct = 90.0;
  const ceilPct = 14.0;
  const rangePct = baselinePct - ceilPct;
  const midPct = baselinePct - rangePct * 0.5;

  let areaPath = null;
  let glowPath = null;
  let linePath = null;
  let midRailPath = null;
  let baseRailPath = null;
  let lastPt = null;
  const dropTicks = [];

  if (canPaint) {
    midRailPath = buildDashedPolyline(
      [
        ["0.0%", `${midPct.toFixed(1)}%`],
        ["100.0%", `${midPct.toFixed(1)}%`],
      ],
      0.85,
      [2, 3],
    );
    baseRailPath = buildStrokePath(
      [
        ["0.0%", `${baselinePct.toFixed(1)}%`],
        ["100.0%", `${baselinePct.toFixed(1)}%`],
      ],
      0.9,
      false,
    );

    if (series.hasSignal) {
      const n = series.normalized.length;
      const coords =
        n === 1
          ? [
              [2.0, baselinePct - series.normalized[0] * rangePct],
              [96.0, baselinePct - series.normalized[0] * rangePct],
            ]
          : series.normalized.map((v, i) => [
              2.0 + (i / (n - 1)) * 94.0,
              baselinePct - v * rangePct,
            ]);
      lastPt = coords[coords.length - 1];
      // Hard-edge straight-line avionics polyline (zero cubic-Bezier overshoot below 0 baseline!)
      let polyArea = PathBuilder.fill().move_to(
        `${coords[0][0].toFixed(1)}%`,
        `${baselinePct.toFixed(1)}%`,
      );
      let polyLine = PathBuilder.stroke(1.45).move_to(
        `${coords[0][0].toFixed(1)}%`,
        `${coords[0][1].toFixed(1)}%`,
      );
      let polyGlow = PathBuilder.stroke(3.0).move_to(
        `${coords[0][0].toFixed(1)}%`,
        `${coords[0][1].toFixed(1)}%`,
      );
      for (let i = 0; i < coords.length; i++) {
        const [x, y] = coords[i];
        polyArea = polyArea.line_to(`${x.toFixed(1)}%`, `${y.toFixed(1)}%`);
        if (i > 0) {
          polyLine = polyLine.line_to(`${x.toFixed(1)}%`, `${y.toFixed(1)}%`);
          polyGlow = polyGlow.line_to(`${x.toFixed(1)}%`, `${y.toFixed(1)}%`);
        }
      }
      areaPath = polyArea
        .line_to(`${coords[coords.length - 1][0].toFixed(1)}%`, `${baselinePct.toFixed(1)}%`)
        .close()
        .build();
      glowPath = polyGlow.build();
      linePath = polyLine.build();

      const step = Math.max(1, Math.ceil(coords.length / 8));
      for (let i = 0; i < coords.length; i += step) {
        const [x, y] = coords[i];
        if (baselinePct - y < 4) continue;
        const p = buildStrokePath(
          [
            [`${x.toFixed(1)}%`, `${y.toFixed(1)}%`],
            [`${x.toFixed(1)}%`, `${baselinePct.toFixed(1)}%`],
          ],
          0.75,
          false,
        );
        if (p) dropTicks.push(p);
      }
    }
  }

  let fillBg = withAlpha(accentCol, "28");
  if (canPaint && Background?.linear_gradient) {
    fillBg = Background.linear_gradient(
      180,
      withAlpha(accentCol, isLive ? "46" : "2c"),
      withAlpha(accentCol, "03"),
    );
    if (typeof fillBg.color_space === "function") fillBg = fillBg.color_space("oklab");
  }

  const tip = series.hasSignal
    ? `TX rate history (old → new, ${series.pointCount} samples) · Latest ${formatTokPerSec(series.latest)} · Peak ${formatTokPerSec(series.peak)}`
    : "TX rate history · Standby (no output samples yet)";
  const rightMeta = series.hasSignal
    ? widthPx >= 78
      ? `PK ${Math.round(series.peak)}`
      : `${Math.round(series.peak)}`
    : "STBY";

  const dotTop = lastPt
    ? Math.max(2, Math.min(plotH - 6, Math.round((lastPt[1] / 100) * plotH) - 3))
    : Math.round(plotH * 0.5) - 3;

  return v_flex()
    .id("deck-wing-tx-rate")
    .absolute()
    .left(leftPx)
    .top(topPx)
    .w(widthPx)
    .h(heightPx)
    .gap(2)
    .tooltip(tip)
    // Micro Header (`TX` ← left | `PK xxx` → right)
    .child(
      h_flex()
        .w_full()
        .h(10)
        .px(1)
        .items_center()
        .justify_between()
        .child(
          h_flex()
            .items_center()
            .gap(2.5)
            .child(
              div()
                .font_family(monoFont())
                .text_size(6.5)
                .font_bold()
                .text_color(series.hasSignal ? withAlpha(accentCol, "cc") : "#646b77")
                .child("TX"),
            )
            .when(widthPx >= 64, (el) =>
              el.child(
                div()
                  .font_family(monoFont())
                  .text_size(6)
                  .text_color("#5b626e")
                  .child("→"),
              ),
            ),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(6.5)
            .font_semibold()
            .text_color(series.hasSignal ? "#8c93a0" : "#555c67")
            .child(rightMeta),
        ),
    )
    // Unipolar Real Speed Area Graph
    .child(
      div()
        .relative()
        .w_full()
        .h(plotH)
        .when(Boolean(midRailPath), (el) =>
          el.child(
            globalThis.window.paint_path(midRailPath, "#ffffff14").absolute().inset_0(),
          ),
        )
        .when(Boolean(baseRailPath), (el) =>
          el.child(
            globalThis.window.paint_path(baseRailPath, "#ffffff1e").absolute().inset_0(),
          ),
        )
        .when(Boolean(areaPath), (el) =>
          el.child(globalThis.window.paint_path(areaPath, fillBg).absolute().inset_0()),
        )
        .children(
          dropTicks.map((p) =>
            globalThis.window
              .paint_path(p, withAlpha(accentCol, "20"))
              .absolute()
              .inset_0(),
          ),
        )
        .when(Boolean(glowPath), (el) =>
          el.child(
            globalThis.window
              .paint_path(glowPath, withAlpha(accentCol, isLive ? "38" : "1c"))
              .absolute()
              .inset_0(),
          ),
        )
        .when(Boolean(linePath), (el) =>
          el.child(
            globalThis.window
              .paint_path(linePath, withAlpha(accentCol, isLive ? "f0" : "c4"))
              .absolute()
              .inset_0(),
          ),
        )
        .when(series.hasSignal && lastPt !== null, (el) =>
          el.child(
            div()
              .absolute()
              .right(1)
              .top(dotTop)
              .size(6)
              .flex()
              .items_center()
              .justify_center()
              .when(isLive && isWorking && motion.ambient, (d) =>
                d.child(
                  div()
                    .absolute()
                    .inset_0()
                    .rounded_full()
                    .bg(withAlpha(accentCol, "55"))
                    .loop("opacity", { from: 0.2, to: 0.95, period: 950, easing: "ease-in-out" }),
                ),
              )
              .child(div().size(2.5).rounded_full().bg(isLive ? "#ffffff" : accentCol)),
          ),
        )
        .when(!series.hasSignal && widthPx >= 48, (el) =>
          el.child(
            div()
              .absolute()
              .right(2)
              .bottom(12)
              .font_family(monoFont())
              .text_size(6)
              .text_color("#4e5561")
              .child("50% PK"),
          ),
        ),
    );
}

function renderRightPhaseLogicWing({
  leftPx,
  topPx,
  widthPx,
  heightPx,
  trace,
  isWorking,
  canPaint,
  motion,
  t,
  pal,
}) {
  if (widthPx < 28) return null;
  const plotH = Math.max(28, heightPx - 12);
  const floorPct = 92.0;
  const ceilPct = 12.0;
  const rangePct = floorPct - ceilPct;
  const yForLevel = (lvl) => floorPct - lvl * rangePct;

  const colorForPhase = (p) => {
    const k = String(p || "idle").toLowerCase();
    if (k === "blocked") return t.blocked;
    if (k === "streaming") return t.working;
    if (k === "compacting") return t.warning || t.ansi3 || t.working;
    if (k === "tool") return pal.cool;
    if (k === "thinking") return t.accent;
    return "#5d6470";
  };

  // 3 calibrated digital rail guides (THINK low, TOOL mid, STREAM high)
  const railPaths = canPaint
    ? [0.24, 0.58, 0.90]
        .map((lvl) =>
          buildDashedPolyline(
            [
              ["0.0%", `${yForLevel(lvl).toFixed(1)}%`],
              ["100.0%", `${yForLevel(lvl).toFixed(1)}%`],
            ],
            0.75,
            [2, 3],
          ),
        )
        .filter(Boolean)
    : [];
  const floorPath = canPaint
    ? buildStrokePath(
        [
          ["0.0%", `${floorPct.toFixed(1)}%`],
          ["100.0%", `${floorPct.toFixed(1)}%`],
        ],
        0.9,
        false,
      )
    : null;

  const segDraws = [];
  let lastY = floorPct;
  let lastCol = colorForPhase(trace.latestPhase);

  if (canPaint && trace.hasSignal) {
    for (let i = 0; i < trace.segments.length; i++) {
      const seg = trace.segments[i];
      const x0 = seg.u0 * 96.0 + 1.0;
      const x1 = seg.u1 * 96.0 + 1.0;
      const y = yForLevel(seg.level);
      const col = colorForPhase(seg.phase);
      const fillPoly = [
        [`${x0.toFixed(2)}%`, `${y.toFixed(2)}%`],
        [`${x1.toFixed(2)}%`, `${y.toFixed(2)}%`],
        [`${x1.toFixed(2)}%`, `${floorPct.toFixed(2)}%`],
        [`${x0.toFixed(2)}%`, `${floorPct.toFixed(2)}%`],
      ];
      const fillPath = buildPolygonFill(fillPoly);
      const capPath = buildStrokePath(
        [
          [`${x0.toFixed(2)}%`, `${y.toFixed(2)}%`],
          [`${x1.toFixed(2)}%`, `${y.toFixed(2)}%`],
        ],
        1.7,
        false,
      );
      const edgePath =
        i > 0
          ? buildStrokePath(
              [
                [`${x0.toFixed(2)}%`, `${lastY.toFixed(2)}%`],
                [`${x0.toFixed(2)}%`, `${y.toFixed(2)}%`],
              ],
              1.05,
              false,
            )
          : null;
      segDraws.push({ fillPath, capPath, edgePath, col, phase: seg.phase });
      lastY = y;
      lastCol = col;
    }
  }

  const latestShort =
    trace.hasSignal && trace.segments.length > 0
      ? trace.segments[trace.segments.length - 1].label
      : "IDLE";
  const dotTop = Math.max(2, Math.min(plotH - 6, Math.round((lastY / 100) * plotH) - 3));

  return v_flex()
    .id("deck-wing-phase-logic")
    .absolute()
    .left(leftPx)
    .top(topPx)
    .w(widthPx)
    .h(heightPx)
    .gap(2)
    .tooltip(trace.tooltip)
    // Micro Header (`PHASE` ← left | current state → right)
    .child(
      h_flex()
        .w_full()
        .h(10)
        .px(1)
        .items_center()
        .justify_between()
        .child(
          div()
            .font_family(monoFont())
            .text_size(6.5)
            .font_bold()
            .text_color(trace.hasSignal ? withAlpha(lastCol, "cc") : "#646b77")
            .child(widthPx >= 72 ? "PHASE" : "PH"),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(6.5)
            .font_semibold()
            .text_color(trace.hasSignal ? lastCol : "#555c67")
            .child(latestShort),
        ),
    )
    // Digital Logic Analyzer Orthogonal Step Trace
    .child(
      div()
        .relative()
        .w_full()
        .h(plotH)
        .children(
          railPaths.map((p) =>
            globalThis.window.paint_path(p, "#ffffff10").absolute().inset_0(),
          ),
        )
        .when(Boolean(floorPath), (el) =>
          el.child(globalThis.window.paint_path(floorPath, "#ffffff1e").absolute().inset_0()),
        )
        .children(
          segDraws
            .map((sd) =>
              sd.fillPath
                ? globalThis.window
                    .paint_path(sd.fillPath, withAlpha(sd.col, sd.phase === "thinking" ? "1e" : "2c"))
                    .absolute()
                    .inset_0()
                : null,
            )
            .filter(Boolean),
        )
        .children(
          segDraws
            .map((sd) =>
              sd.edgePath
                ? globalThis.window
                    .paint_path(sd.edgePath, withAlpha(sd.col, "90"))
                    .absolute()
                    .inset_0()
                : null,
            )
            .filter(Boolean),
        )
        .children(
          segDraws
            .map((sd) =>
              sd.capPath
                ? globalThis.window
                    .paint_path(sd.capPath, withAlpha(sd.col, "ee"))
                    .absolute()
                    .inset_0()
                : null,
            )
            .filter(Boolean),
        )
        .when(trace.hasSignal, (el) =>
          el.child(
            div()
              .absolute()
              .right(1)
              .top(dotTop)
              .size(6)
              .flex()
              .items_center()
              .justify_center()
              .when(isWorking && motion.ambient, (d) =>
                d.child(
                  div()
                    .absolute()
                    .inset_0()
                    .rounded_full()
                    .bg(withAlpha(lastCol, "55"))
                    .loop("opacity", { from: 0.2, to: 0.95, period: 950, easing: "ease-in-out" }),
                ),
              )
              .child(div().size(2.5).rounded_full().bg(isWorking ? "#ffffff" : lastCol)),
          ),
        ),
    );
}

function renderVerticalHudTape({
  side = "left",
  fillPct = 0,
  barColor,
  caretColor,
  tooltip = "",
}) {
  const isLeft = side === "left";
  const clamped = Math.max(0, Math.min(100, Number(fillPct) || 0));
  const tickStops = [0, 17, 33, 50, 67, 83, 100];

  return div()
    .absolute()
    .top(44)
    .bottom(43)
    .when(isLeft, (el) => el.left(9))
    .when(!isLeft, (el) => el.right(9))
    .w(10)
    .tooltip(tooltip)
    // Outer vertical plasma spine (`1.5px`)
    .child(
      div()
        .absolute()
        .top(0)
        .bottom(0)
        .when(isLeft, (el) => el.left(0))
        .when(!isLeft, (el) => el.right(0))
        .w(1.5)
        .bg("#ffffff14")
        .overflow_hidden()
        .when(clamped > 0, (el) =>
          el.child(
            div()
              .absolute()
              .left(0)
              .right(0)
              .bottom(0)
              .h(`${clamped.toFixed(0)}%`)
              .bg(barColor),
          ),
        ),
    )
    // 7 calibrated inward-pointing vernier pitch ticks (`50%` horizon tick longer & brighter)
    .children(
      tickStops.map((stop) => {
        const isCenter = stop === 50;
        const isEnd = stop === 0 || stop === 100;
        const tickW = isCenter ? 7 : isEnd ? 5.5 : 3.5;
        return div()
          .absolute()
          .bottom(`${stop}%`)
          .when(isLeft, (el) => el.left(2))
          .when(!isLeft, (el) => el.right(2))
          .w(tickW)
          .h(1)
          .bg(isCenter ? "#ffffff36" : isEnd ? "#ffffff24" : "#ffffff14");
      }),
    )
    // Live sliding telemetry altitude caret (`6px × 2px`)
    .when(clamped > 0, (el) =>
      el.child(
        div()
          .absolute()
          .bottom(`${Math.max(2, Math.min(97, clamped)).toFixed(0)}%`)
          .when(isLeft, (c) => c.left(0))
          .when(!isLeft, (c) => c.right(0))
          .w(6.5)
          .h(2)
          .bg(caretColor),
      ),
    );
}

/**
 * UNDIVIDED PANORAMIC HOLO-WAVE BI-WING GYRO FCS VISOR
 * (全息穿堂地平能量波 + 战机垂直刻度立柱 + 极坐标蚀刻分划 + 中置双翼三轨陀螺仪)
 *
 * Single undivided optical viewport (`chamberH = 152..180px`):
 * - Z0: Smoked carbon micro-hatch + etched polar radar range arcs + dashed artificial horizon
 * - Z1: Full-width dual-harmonic holographic energy waveform passing along the horizon
 * - Z2: Left (`THRPT`) & Right (`CACHE`) fighter-jet vertical calibrated pitch/level tapes
 * - Z3: Circular Smoked-Obsidian Optical Core Shield (`#06070ce8`) eclipsing the wave behind
 *       the Gyro Core so foreground plates & `33px` numerals retain 100% razor contrast
 * - Z4: Centered 276° 3-ring isotropic Gyro Core + Twin Symmetric Lateral Bi-Wings `((  ◯  ))`
 * - Z5: 4 Subordinate Corner Viewfinder Brackets (`BURN`, `CACHE`, `THRPT`, `TTFT`) +
 *       Bottom 2.5px Tri-Color Phase Spectrum Prism Rim
 */
export function renderMonolithicFcsVisor({
  pct,
  tokensText = "—",
  winText = "—",
  freeText = "",
  contextTooltip = "",
  statusLabel = null,
  color,
  compaction = null,
  compactionBudget = null,
  totalCostText = null,
  costInt = "—",
  costDec = "",
  subCostText = null,
  ledger24hText = null,
  costTooltip = "",
  hasSubCostBar = false,
  mainCostPct = 0,
  subCostPct = 0,
  totalCostNum = 0,
  onOpenLedger = null,
  cachePct = null,
  cacheParts = { num: "--", unit: "%" },
  cacheSub = null,
  cacheFill = 0,
  cacheBarCol = null,
  cacheTooltip = "",
  speedVal = null,
  speedParts = { num: "0.0", unit: "tok/s" },
  speedLive = false,
  speedActive = false,
  peakSpeedVal = null,
  idlePeakParts = null,
  ttftMs = null,
  ttftParts = { num: "---", unit: "ms" },
  toolCalls = 0,
  toolErrors = 0,
  osc = null,
  cockpit = null,
  freshness = null,
  phaseSpectrum = null,
  now = Date.now(),
  isWorking = false,
  visorWidth = 260,
  t,
  mp = null,
}) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const pal = deckPalette(t);
  const motion = mp ?? motionPolicy("full");
  const safeVisorW =
    typeof visorWidth === "number" && Number.isFinite(visorWidth) && visorWidth > 80
      ? visorWidth
      : 260;
  const bucketW = Math.round(safeVisorW / 8) * 8;

  // ── 1. Reactor & Compaction Budget ────────────────────────────────────────
  const hasPct = typeof pct === "number" && Number.isFinite(pct);
  const clampedPct = hasPct ? Math.max(0, Math.min(100, pct)) : 0;
  const hasValue = hasPct && clampedPct > 0;
  const isCompactionDisabled = compactionBudget?.compactionEnabled === false;
  const effectiveGatePct =
    compactionBudget?.hasCustomGate &&
    typeof compactionBudget.compactAtPct === "number" &&
    Number.isFinite(compactionBudget.compactAtPct)
      ? compactionBudget.compactAtPct
      : null;
  const gatePct = effectiveGatePct !== null && effectiveGatePct > 0 ? effectiveGatePct : 50;
  const gateTag =
    compactionBudget?.hasCustomGate && compactionBudget.compactAtPct !== null
      ? `CMP ${Math.round(compactionBudget.compactAtPct)}%`
      : null;
  const isOverGate = Boolean(compactionBudget?.hasCustomGate && compactionBudget?.isOverGate);

  const isCompactActive = Boolean(compaction?.active);
  const recentlyCompacted =
    !isCompactActive &&
    typeof compaction?.lastCompactedAt === "number" &&
    Number.isFinite(compaction.lastCompactedAt) &&
    now >= compaction.lastCompactedAt &&
    now - compaction.lastCompactedAt <= 2800;
  const isCompactState = isCompactActive || recentlyCompacted;

  const alertCol = t.blocked || t.ansi1;
  const resolvedStatus = isCompactActive
    ? "COMPACTING"
    : statusLabel ||
      (!hasPct
        ? "STANDBY"
        : isCompactionDisabled
          ? clampedPct >= 80
            ? "CRITICAL"
            : clampedPct >= 60
              ? "ELEVATED"
              : "NOMINAL"
          : isOverGate || clampedPct >= gatePct
            ? "OVERDRIVE"
            : clampedPct >= gatePct * 0.78
              ? "PRE-CMP"
              : "NOMINAL");
  const statusColor =
    resolvedStatus === "OVERDRIVE" || resolvedStatus === "CRITICAL"
      ? alertCol
      : resolvedStatus === "PRE-CMP" || resolvedStatus === "ELEVATED"
        ? t.working
        : resolvedStatus === "STANDBY"
          ? t.dim
          : pal.cool;

  const activeColor = isCompactActive ? t.working : color || pal.cool;
  const isCritTone =
    hasPct && (isCompactionDisabled ? clampedPct >= 80 : isOverGate || clampedPct >= gatePct);
  const isElevTone =
    hasPct &&
    !isCritTone &&
    (isCompactionDisabled ? clampedPct >= 60 : clampedPct >= gatePct * 0.78);
  const heroPctColor = !hasPct
    ? t.dim
    : isCritTone
      ? alertCol
      : isElevTone
        ? t.working
        : pal.ink;
  const headroomColor = !hasPct
    ? t.dim
    : isCritTone
      ? alertCol
      : isElevTone
        ? t.working
        : pal.cool;

  const freeBadgeLabel = String(freeText ?? "")
    .replace(/\s*FREE$/i, "")
    .trim();
  const hasCustomToCompact =
    Boolean(compactionBudget?.hasCustomGate) &&
    !isOverGate &&
    compactionBudget.toCompactTokens !== null &&
    compactionBudget.toCompactTokens !== undefined;
  const fuelLabel = hasCustomToCompact ? "TO CMP" : isOverGate ? "OVER" : "FREE";
  const fuelValText = hasCustomToCompact
    ? formatCompactTokens(compactionBudget.toCompactTokens)
    : isOverGate
      ? `+${formatCompactTokens(compactionBudget.spilloverTokens ?? 0)}`
      : freeBadgeLabel || freeText;
  const fuelColor = isOverGate ? alertCol : headroomColor;
  const headroomFillPct = hasCustomToCompact
    ? typeof compactionBudget.toCompactPct === "number" &&
      Number.isFinite(compactionBudget.toCompactPct)
      ? Math.max(0, Math.min(100, compactionBudget.toCompactPct))
      : compactionBudget.compactAtTokens > 0
        ? Math.max(
            0,
            Math.min(
              100,
              (compactionBudget.toCompactTokens / compactionBudget.compactAtTokens) * 100,
            ),
          )
        : null
    : isOverGate
      ? 0
      : hasPct
        ? Math.max(0, Math.min(100, 100 - clampedPct))
        : null;

  const gyroGeo = buildCenteredBiWingGyroGeometry({
    pct: hasPct ? clampedPct : null,
    compactAtPct: effectiveGatePct,
    toCompactPct: headroomFillPct,
    visorWidth: bucketW,
  });
  const isLargeGyro = gyroGeo.sizeTier === "lg";
  const isSmallGyro = gyroGeo.sizeTier === "sm";
  const staticPaths = canPaint ? buildBiWingGyroStaticPaths(effectiveGatePct, bucketW) : null;

  let nominalBg = isCompactActive ? t.working : t.accent;
  if (!isCompactActive && canPaint && Background?.linear_gradient) {
    nominalBg = getCachedLinearGradient(135, t.accent, pal.cool, "oklab");
  }

  const needleGlowPath =
    canPaint && hasValue && gyroGeo.needle
      ? buildStrokePath(gyroGeo.needle.pts, 4.8, false)
      : null;
  const needleCorePath =
    canPaint && hasValue && gyroGeo.needle
      ? buildStrokePath(gyroGeo.needle.pts, 1.85, false)
      : null;

  const tickTint = (pctVal) => {
    if (pctVal === 75 || pctVal === 100) return withAlpha(alertCol, "d8");
    if (pctVal === 50) return withAlpha("#abb2bf", "cc");
    return withAlpha(t.muted, "6e");
  };

  const heroPctParts = formatContextHeroPctParts(hasPct ? clampedPct : null);
  const cornerCol = withAlpha(activeColor, isWorking ? "aa" : "58");
  const wingAccentCol = isCompactState
    ? t.working
    : isCritTone
      ? alertCol
      : isWorking
        ? t.working
        : activeColor;

  // ── 2. Vertical Tapes, Corner Viewfinder Tags & Through-Core Holo-Wave ────
  const ttftCells = computeTtftHealthCells(ttftMs, 3);
  const ttftCellColor =
    ttftCells.tone === "warn"
      ? t.working
      : ttftCells.tone === "steel"
        ? pal.steel
        : pal.cool;
  const thrptBarPct =
    peakSpeedVal !== null && peakSpeedVal > 0
      ? Math.max(
          10,
          Math.min(
            100,
            ((speedActive ? speedVal : peakSpeedVal) / Math.max(peakSpeedVal, 80)) * 100,
          ),
        )
      : speedActive && speedVal > 0
        ? Math.max(12, Math.min(100, (speedVal / 140) * 100))
        : 0;

  const thrptShortUnit = String(speedParts.unit || "tok/s").replace("tok/s", "/s");
  const subSilver = "#c4bfb5";
  const subLabelCol = "#727987";

  const thrptTip = speedLive
    ? `Live throughput: ${formatTokPerSec(speedVal)}${peakSpeedVal !== null ? ` · Peak ${formatTokPerSec(peakSpeedVal)}` : ""}`
    : speedActive
      ? `Latest turn throughput: ${formatTokPerSec(speedVal)}${peakSpeedVal !== null ? ` · Peak ${formatTokPerSec(peakSpeedVal)}` : ""}`
      : peakSpeedVal !== null
        ? `Standby · Peak throughput ${formatTokPerSec(peakSpeedVal)}`
        : "Output throughput (tok/s) · Standby";

  const ttftTip = [
    ttftMs !== null
      ? `Time to first token (TTFT): ${ttftParts.num}${ttftParts.unit ? ` ${ttftParts.unit}` : ""}`
      : "Time to first token (TTFT)",
    toolCalls > 0 ? `${toolCalls} tool ${toolCalls === 1 ? "op" : "ops"}` : null,
    toolErrors > 0 ? `${toolErrors} ${toolErrors === 1 ? "error" : "errors"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const hasLegacySignal = Boolean(osc?.hasSignal);
  const rawSpeedHistory =
    cockpit && Array.isArray(cockpit.speedHistory) && cockpit.speedHistory.length > 0
      ? cockpit.speedHistory
      : hasLegacySignal && Array.isArray(osc?.normalized)
        ? osc.normalized.map((v) => v * (osc?.peak ?? 1))
        : [];
  const txRateSeries = buildWingTxRateSeries(
    rawSpeedHistory,
    speedLive ? speedVal : null,
    peakSpeedVal,
    22,
  );
  const phaseLogicTrace = buildWingPhaseLogicTrace(
    cockpit?.phaseHistory,
    cockpit?.phase || (isWorking ? "streaming" : "idle"),
    cockpit?.activeTool?.name || null,
    now,
    18,
  );

  // Exact horizontal wing slots nestled between the Left/Right Vertical HUD Tapes and Bi-Wings
  const tapeInnerEdge = 22;
  const wingClearance = gyroGeo.wingR2 + 6;
  const leftWingW = Math.max(0, Math.floor(safeVisorW * 0.5 - wingClearance - tapeInnerEdge));
  const rightWingLeft = Math.ceil(safeVisorW * 0.5 + wingClearance);
  const rightWingW = Math.max(0, Math.floor(safeVisorW - tapeInnerEdge - rightWingLeft));
  const wingPlotH = isSmallGyro ? 48 : isLargeGyro ? 56 : 52;
  const wingPlotTop = Math.round(gyroGeo.chamberH * 0.5 - wingPlotH * 0.5 - 3);

  const isAlertWave = Boolean(
    cockpit?.pendingAsk || cockpit?.phase === "blocked" || isCompactActive,
  );
  const waveCol = cockpit?.pendingAsk || cockpit?.phase === "blocked"
    ? t.blocked
    : isCompactActive
      ? t.warning || t.ansi3 || t.working
      : t.accent;

  const segColor = (key) => {
    if (key === "thinking") return t.accent;
    if (key === "tool") return pal.cool;
    return t.working;
  };

  return v_flex()
    .id("deck-monolithic-visor")
    .relative()
    .w_full()
    .overflow_hidden()
    // Single continuous chamfered smoked-obsidian optical chassis
    .child(
      renderSmokedVisorWell({
        cutX: 3.2,
        cutY: 4.4,
        fillFrom: "#050508f2",
        fillTo: "#090b10ea",
        borderCol: withAlpha(activeColor, isWorking ? "78" : "48"),
        accentCol: withAlpha(activeColor, "bb"),
      }),
    )
    .child(div().absolute().top(0).left(0).size(6).border_t(1.2).border_l(1.2).border_color(cornerCol))
    .child(div().absolute().bottom(0).right(0).size(6).border_b(1.2).border_r(1.2).border_color(cornerCol))
    // ── BROW BEZEL: Integrated Core Header Strip ────────────────────────────
    .child(
      h_flex()
        .relative()
        .w_full()
        .h(21)
        .pl(9)
        .pr(14)
        .items_center()
        .justify_between()
        .gap(5)
        .tooltip(contextTooltip || `Context ${tokensText} / ${winText}`)
        .child(div().absolute().bottom(0).left(2).right(2).h(1).bg("#ffffff0e"))
        .child(
          h_flex()
            .min_w(0)
            .items_center()
            .gap(4)
            .child(
              renderIndexTag({
                label: gateTag ? "CORE // REACTOR" : "CORE // GYRO",
                pipCol: activeColor,
                textCol: "#cfc9be",
                size: 8,
              }),
            )
            .when(isWorking, (el) =>
              el.child(
                div()
                  .size(3.5)
                  .bg(t.working)
                  .when(motion.ambient, (d) =>
                    d.loop("opacity", { from: 0.3, to: 1.0, period: 950, easing: "ease-in-out" }),
                  ),
              ),
            ),
        )
        .child(
          h_flex()
            .flex_none()
            .items_center()
            .gap(4)
            .when(!isCompactActive && Boolean(gateTag), (el) =>
              el.child(
                div()
                  .flex_none()
                  .px(3.5)
                  .py(0.5)
                  .bg("#0a0b0fd8")
                  .border_1()
                  .border_color("#ffffff16")
                  .font_family(monoFont())
                  .text_size(7.5)
                  .font_semibold()
                  .text_color("#98a0ad")
                  .child(gateTag),
              ),
            )
            .child(
              isCompactActive
                ? div()
                    .when(motion.ambient, (b) =>
                      b.loop("opacity", { from: 0.45, to: 1.0, period: 760, easing: "ease-in-out" }),
                    )
                    .child(
                      renderInvertedPlate({
                        label: "COMPACTING",
                        bg: t.working,
                        fg: pal.inkOnPlate,
                        size: 7.5,
                        px: 4.5,
                        py: 1,
                      }),
                    )
                : h_flex()
                    .flex_none()
                    .items_center()
                    .gap(2.5)
                    .child(div().size(3).bg(statusColor))
                    .child(
                      div()
                        .font_family(monoFont())
                        .text_size(7.5)
                        .font_bold()
                        .text_color(statusColor)
                        .child(resolvedStatus),
                    ),
            ),
        ),
    )
    // ── UNDIVIDED PANORAMIC HOLOGRAPHIC GYRO CHAMBER ─────────────────────────
    .child(
      div()
        .relative()
        .w_full()
        .h(gyroGeo.chamberH)
        .overflow_hidden()
        // Z-0: Smoked optical glass diagonal micro-hatch + subtle rangefinder graticules
        .child(renderSlashOverlay(isAlertWave ? withAlpha(waveCol, "0d") : "#ffffff04", 1.0, 11))
        .child(div().absolute().top(6).bottom(6).left("22%").w(1).bg("#ffffff06"))
        .child(div().absolute().top(6).bottom(6).left("78%").w(1).bg("#ffffff06"))
        // Z-2: Left (`THRPT`) & Right (`CACHE`) Fighter-Jet Vertical Calibrated HUD Tapes
        .child(
          renderVerticalHudTape({
            side: "left",
            fillPct: thrptBarPct,
            barColor: speedLive ? withAlpha(t.working, "aa") : withAlpha(pal.steel, "66"),
            caretColor: speedLive ? t.working : "#9ca3af",
            tooltip: thrptTip,
          }),
        )
        .child(
          renderVerticalHudTape({
            side: "right",
            fillPct: cacheFill,
            barColor: withAlpha(cacheBarCol || pal.cool, "90"),
            caretColor: cacheBarCol || pal.cool,
            tooltip: cacheTooltip,
          }),
        )
        // Z-3 & Z-4: Centered Isotropic Radar + Core Shield + Bi-Wing 3-Ring Gyro Assembly
        .child(
          div()
            .absolute()
            .inset_0()
            .flex()
            .items_center()
            .justify_center()
            .child(
              div()
                .relative()
                .w(gyroGeo.canvasW)
                .h(gyroGeo.chamberH)
                .tooltip(contextTooltip || `Context ${tokensText} / ${winText}`)
                .when(Boolean(canPaint && staticPaths), (el) =>
                  el
                    // Etched Polar Radar Range Arcs, Azimuth Rays & Dashed Horizon Extensions
                    .children(
                      staticPaths.radarOuterPaths.map((p) =>
                        globalThis.window.paint_path(p, "#ffffff0c").absolute().inset_0(),
                      ),
                    )
                    .children(
                      staticPaths.radarInnerPaths.map((p) =>
                        globalThis.window.paint_path(p, "#ffffff14").absolute().inset_0(),
                      ),
                    )
                    .children(
                      staticPaths.azimuthRayPaths.map((p) =>
                        globalThis.window.paint_path(p, "#ffffff0e").absolute().inset_0(),
                      ),
                    )
                    .children(
                      staticPaths.horizonWingPaths.map((p) =>
                        globalThis.window
                          .paint_path(p, withAlpha(wingAccentCol, isWorking ? "3c" : "24"))
                          .absolute()
                          .inset_0(),
                      ),
                    )
                    // Z-3: Circular Smoked-Obsidian Optical Core Shield (`#06070ce8`)
                    // Cleanly masks the through-passing holographic waveform behind the Gyro Core!
                    .when(Boolean(staticPaths.coreShieldPath), (sub) =>
                      sub.child(
                        globalThis.window
                          .paint_path(staticPaths.coreShieldPath, "#06070ce8")
                          .absolute()
                          .inset_0(),
                      ),
                    ),
                )
                // Centered optical core glow inside the shielded bullseye
                .child(
                  renderOpticalGlow(t, {
                    tone: isCompactState ? "cool" : isCritTone ? "alert" : "accent",
                    opacity: isWorking ? 0.28 : 0.14,
                    size: isLargeGyro ? 132 : 112,
                    left: gyroGeo.cx - (isLargeGyro ? 66 : 56),
                    top: gyroGeo.cy - (isLargeGyro ? 66 : 56),
                    pulse: (isWorking || isCompactState) && motion.ambient,
                    period: isCompactState ? 1100 : 2300,
                  }),
                )
                .when(Boolean(canPaint && staticPaths), (el) =>
                  el
                    // Twin Symmetric Lateral Bi-Wing Brackets `((  ◯  ))`
                    .child(
                      div()
                        .absolute()
                        .inset_0()
                        .when((isWorking || isCompactState) && motion.ambient, (w) =>
                          w.loop("opacity", {
                            from: 0.45,
                            to: 1.0,
                            period: isCompactState ? 900 : 1650,
                            easing: "ease-in-out",
                          }),
                        )
                        .children(
                          staticPaths.wingOuterPaths.map((p) =>
                            globalThis.window
                              .paint_path(p, withAlpha(pal.steel, isWorking ? "40" : "28"))
                              .absolute()
                              .inset_0(),
                          ),
                        )
                        .children(
                          staticPaths.wingInnerPaths.map((p) =>
                            globalThis.window
                              .paint_path(p, withAlpha(wingAccentCol, isWorking ? "88" : "4c"))
                              .absolute()
                              .inset_0(),
                          ),
                        )
                        .children(
                          staticPaths.wingPitchPaths.map((wt) =>
                            globalThis.window
                              .paint_path(
                                wt.path,
                                wt.isHorizon
                                  ? withAlpha(wingAccentCol, isWorking ? "b0" : "70")
                                  : "#ffffff2c",
                              )
                              .absolute()
                              .inset_0(),
                          ),
                        ),
                    )
                    // 4 Radial X-Reticle Corner Sight Ticks
                    .children(
                      staticPaths.cornerSightPaths.map((cs) =>
                        globalThis.window.paint_path(cs.path, "#ffffff26").absolute().inset_0(),
                      ),
                    )
                    // Ring 1: Interrupted outer ballistic compass bezel + inner lens ring
                    .children(
                      staticPaths.bezelArcPaths.map((p) =>
                        globalThis.window.paint_path(p, "#ffffff26").absolute().inset_0(),
                      ),
                    )
                    .when(Boolean(staticPaths.innerLensPath), (sub) =>
                      sub.child(
                        globalThis.window
                          .paint_path(staticPaths.innerLensPath, "#ffffff14")
                          .absolute()
                          .inset_0(),
                      ),
                    )
                    // Ring 2 sockets: 28 muscular radial trapezoid armor plates
                    .children(
                      staticPaths.segmentPaths
                        .map((sp) =>
                          sp.fillPath
                            ? globalThis.window
                                .paint_path(sp.fillPath, sp.coarse ? "#191316e0" : "#13151be0")
                                .absolute()
                                .inset_0()
                            : null,
                        )
                        .filter(Boolean),
                    )
                    .children(
                      staticPaths.segmentPaths
                        .map((sp) =>
                          sp.strokePath
                            ? globalThis.window
                                .paint_path(sp.strokePath, "#ffffff1a")
                                .absolute()
                                .inset_0()
                            : null,
                        )
                        .filter(Boolean),
                    )
                    // Ring 2 lit power segments
                    .children(
                      staticPaths.segmentPaths
                        .map((sp, i) => {
                          const seg = gyroGeo.segments[i];
                          if (!sp.fillPath || !seg || !seg.lit || seg.fillRatio < 0.14) return null;
                          const segBg = isCompactActive
                            ? t.working
                            : seg.zone === "critical"
                              ? alertCol
                              : seg.zone === "elevated"
                                ? t.working
                                : nominalBg;
                          const op = seg.fillRatio >= 0.99 ? 1.0 : Math.max(0.4, seg.fillRatio);
                          return globalThis.window
                            .paint_path(sp.fillPath, segBg)
                            .absolute()
                            .inset_0()
                            .when(op < 0.99, (p) => p.opacity(op));
                        })
                        .filter(Boolean),
                    )
                    // Ring 3 sockets: 12 concentric curved TO CMP fuel plates
                    .children(
                      staticPaths.fuelSocketPaths
                        .map((fs) =>
                          fs.trackFillPath
                            ? globalThis.window
                                .paint_path(fs.trackFillPath, "#101218e4")
                                .absolute()
                                .inset_0()
                            : null,
                        )
                        .filter(Boolean),
                    )
                    .children(
                      staticPaths.fuelSocketPaths
                        .map((fs) =>
                          fs.trackStrokePath
                            ? globalThis.window
                                .paint_path(
                                  fs.trackStrokePath,
                                  isOverGate ? withAlpha(alertCol, "36") : "#ffffff16",
                                )
                                .absolute()
                                .inset_0()
                            : null,
                        )
                        .filter(Boolean),
                    )
                    // Ring 3 lit & draining TO CMP fuel cells
                    .children(
                      gyroGeo.fuelSegments
                        .map((fs, i) => {
                          if (!fs.full && !fs.partial) return null;
                          const fillPath = fs.full
                            ? staticPaths.fuelSocketPaths[i]?.trackFillPath
                            : fs.fillPoly
                              ? buildPolygonFill(fs.fillPoly)
                              : null;
                          if (!fillPath) return null;
                          return globalThis.window
                            .paint_path(fillPath, fuelColor)
                            .absolute()
                            .inset_0()
                            .when(!hasPct, (p) => p.opacity(0.45));
                        })
                        .filter(Boolean),
                    )
                    // 50% split gate & radial scale ticks
                    .when(Boolean(staticPaths.splitGatePath), (sub) =>
                      sub.child(
                        globalThis.window
                          .paint_path(staticPaths.splitGatePath, withAlpha(pal.steel, "84"))
                          .absolute()
                          .inset_0(),
                      ),
                    )
                    .children(
                      staticPaths.minorTickPaths.map((p) =>
                        globalThis.window
                          .paint_path(p, withAlpha(t.muted, "4a"))
                          .absolute()
                          .inset_0(),
                      ),
                    )
                    .children(
                      staticPaths.tickPaths
                        .filter((tk) => Boolean(tk.path))
                        .map((tk) =>
                          globalThis.window
                            .paint_path(tk.path, tickTint(tk.pct))
                            .absolute()
                            .inset_0(),
                        ),
                    )
                    // Dynamic Amber Compaction Gate Radial Locking Claw
                    .when(Boolean(staticPaths.compactionGatePath), (sub) =>
                      sub.child(
                        globalThis.window
                          .paint_path(staticPaths.compactionGatePath, withAlpha(t.working, "f2"))
                          .absolute()
                          .inset_0(),
                      ),
                    )
                    // Radial Laser Needle Blade
                    .when(Boolean(needleGlowPath), (sub) =>
                      sub.child(
                        globalThis.window
                          .paint_path(needleGlowPath, withAlpha(activeColor, "60"))
                          .absolute()
                          .inset_0()
                          .when(isWorking && motion.ambient, (g) =>
                            g.loop("opacity", {
                              from: 0.45,
                              to: 1.0,
                              period: 1100,
                              easing: "ease-in-out",
                            }),
                          ),
                      ),
                    )
                    .when(Boolean(needleCorePath), (sub) =>
                      sub.child(
                        globalThis.window.paint_path(needleCorePath, "#ffffff").absolute().inset_0(),
                      ),
                    ),
                )
                // Amber Compaction Gate outer perimeter locking stud
                .when(Boolean(gyroGeo.compactionGate), (el) =>
                  el.child(
                    div()
                      .absolute()
                      .left(gyroGeo.compactionGate.pinXPx - 2)
                      .top(gyroGeo.compactionGate.pinYPx - 2)
                      .size(4)
                      .bg(t.working),
                  ),
                )
                // Subtle outer compass degree/pct markers at 20% and 50% split gate
                .children(
                  gyroGeo.ticks
                    .filter((tk) => tk.pct === 20 || tk.pct === 50)
                    .map((tk) =>
                      div()
                        .absolute()
                        .left(Math.max(2, tk.labelXPx - 5))
                        .top(Math.max(1, tk.labelYPx - 4))
                        .font_family(monoFont())
                        .text_size(6.5)
                        .line_height(1.0)
                        .font_semibold()
                        .text_color(tk.pct === 50 ? "#9aa1ae" : "#6c7380")
                        .child(`${tk.pct}`),
                    ),
                )
                // Gyro Bullseye Center Reticle & Dominant Hero Readout (`cx = 50%`)
                .child(
                  div()
                    .absolute()
                    .inset_0()
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(renderRegistrationMark("#ffffff14", 8)),
                )
                .child(
                  v_flex()
                    .absolute()
                    .left(0)
                    .right(0)
                    .top(gyroGeo.cy - (isSmallGyro ? 20 : isLargeGyro ? 26 : 23))
                    .items_center()
                    .gap(2.5)
                    .child(
                      h_flex()
                        .items_end()
                        .gap(0)
                        .child(
                          renderCrispText({
                            text: heroPctParts.intText,
                            font: displayFont(),
                            size:
                              heroPctParts.intText.length >= 3
                                ? isSmallGyro
                                  ? 21
                                  : isLargeGyro
                                    ? 28
                                    : 25
                                : isSmallGyro
                                  ? 25
                                  : isLargeGyro
                                    ? 34
                                    : 29,
                            weight: 800,
                            lineHeight: 0.92,
                            color: heroPctColor,
                          }),
                        )
                        .when(Boolean(heroPctParts.decText), (el) =>
                          el.child(
                            div()
                              .mb(1.5)
                              .font_family(monoFont())
                              .text_size(isSmallGyro ? 11.5 : 13.5)
                              .line_height(1.0)
                              .font_bold()
                              .text_color(withAlpha(heroPctColor, "bb"))
                              .child(heroPctParts.decText),
                          ),
                        )
                        .when(Boolean(heroPctParts.unitText), (el) =>
                          el.child(
                            div()
                              .mb(2)
                              .ml(0.5)
                              .font_family(monoFont())
                              .text_size(10)
                              .line_height(1.0)
                              .font_bold()
                              .text_color("#8c93a0")
                              .child(heroPctParts.unitText),
                          ),
                        ),
                    )
                    .when(Boolean(fuelValText), (el) =>
                      el.child(
                        h_flex()
                          .items_center()
                          .gap(2.5)
                          .child(div().size(3).bg(fuelColor))
                          .child(
                            div()
                              .font_family(monoFont())
                              .text_size(8)
                              .font_bold()
                              .text_color(fuelColor)
                              .child(`${fuelLabel} ${fuelValText}`),
                          ),
                      ),
                    ),
                )
                // Bottom 84° Open-Throat Aperture Readout (USED / CMP)
                .child(
                  h_flex()
                    .absolute()
                    .left(0)
                    .right(0)
                    .bottom(isSmallGyro ? 6 : 8)
                    .justify_center()
                    .items_center()
                    .gap(2)
                    .font_family(monoFont())
                    .text_size(7.5)
                    .child(div().font_bold().text_color("#cfd4de").child(tokensText))
                    .child(div().text_color("#686f7c").child("/"))
                    .child(
                      div()
                        .font_semibold()
                        .text_color(
                          compactionBudget?.hasCustomGate && compactionBudget.compactAtTokens !== null
                            ? withAlpha(t.working, "dd")
                            : "#8d94a2",
                        )
                        .child(
                          compactionBudget?.hasCustomGate && compactionBudget.compactAtTokens !== null
                            ? formatCompactTokens(compactionBudget.compactAtTokens)
                            : winText,
                        ),
                    ),
                ),
            ),
        )
        // ── Z-5: REAL-DATA DUAL-WING FLIGHT RECORDERS + CORNER VIEWFINDER TAGS ─
        .when(leftWingW >= 28, (el) => {
          const leftWing = renderLeftTxRateWing({
            leftPx: tapeInnerEdge,
            topPx: wingPlotTop,
            widthPx: leftWingW,
            heightPx: wingPlotH,
            series: txRateSeries,
            isLive: speedLive,
            isWorking,
            canPaint,
            motion,
            t,
            pal,
          });
          return leftWing ? el.child(leftWing) : el;
        })
        .when(rightWingW >= 28, (el) => {
          const rightWing = renderRightPhaseLogicWing({
            leftPx: rightWingLeft,
            topPx: wingPlotTop,
            widthPx: rightWingW,
            heightPx: wingPlotH,
            trace: phaseLogicTrace,
            isWorking,
            canPaint,
            motion,
            t,
            pal,
          });
          return rightWing ? el.child(rightWing) : el;
        })
        // Top-Left Corner: BURN (Interactive Cost Ledger Trigger)
        .child(
          v_flex()
            .id("deck-burn-ledger")
            .absolute()
            .left(8)
            .top(6)
            .pl(4.5)
            .pr(4)
            .py(1.5)
            .gap(1.5)
            .items_start()
            .border_l(1.5)
            .border_color(withAlpha(t.accent, "90"))
            .cursor_pointer()
            .hover((s) => s.bg("#ffffff0c"))
            .tooltip(
              [
                costTooltip || "Session cost",
                ledger24hText ? `24h total burn: ${ledger24hText}` : null,
                "Click to open Cost Ledger",
              ]
                .filter(Boolean)
                .join(" · "),
            )
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => {
              if (typeof onOpenLedger === "function") onOpenLedger();
            })
            .child(
              h_flex()
                .items_center()
                .gap(2.5)
                .child(
                  div()
                    .font_family(monoFont())
                    .text_size(6.5)
                    .font_bold()
                    .text_color(subLabelCol)
                    .child("BURN"),
                )
                .when(Boolean(subCostText), (el) =>
                  el.child(
                    div()
                      .font_family(monoFont())
                      .text_size(6.5)
                      .font_bold()
                      .text_color(t.accent)
                      .child("Σ"),
                  ),
                ),
            )
            .child(
              totalCostText
                ? h_flex()
                    .items_baseline()
                    .gap(0)
                    .child(
                      div()
                        .font_family(displayFont())
                        .text_size(11)
                        .line_height(1.0)
                        .font_weight(700)
                        .text_color(subSilver)
                        .child(costInt),
                    )
                    .when(Boolean(costDec), (el) =>
                      el.child(
                        div()
                          .font_family(monoFont())
                          .text_size(8)
                          .line_height(1.0)
                          .text_color("#7e8592")
                          .child(costDec),
                      ),
                    )
                : div()
                    .font_family(displayFont())
                    .text_size(11)
                    .line_height(1.0)
                    .font_weight(700)
                    .text_color("#686f7c")
                    .child("$0.00"),
            )
            .child(
              hasSubCostBar
                ? h_flex()
                    .w(28)
                    .h(1.5)
                    .bg("#ffffff12")
                    .overflow_hidden()
                    .gap(1)
                    .when(mainCostPct > 0, (b) =>
                      b.child(
                        div()
                          .id("deck-cost-bar-main")
                          .h_full()
                          .w(`${Math.max(4, mainCostPct).toFixed(0)}%`)
                          .bg(withAlpha(t.accent, "aa")),
                      ),
                    )
                    .when(subCostPct > 0, (b) =>
                      b.child(
                        div()
                          .id("deck-cost-bar-sub")
                          .h_full()
                          .w(`${Math.max(4, subCostPct).toFixed(0)}%`)
                          .bg(withAlpha(pal.cool, "aa")),
                      ),
                    )
                : div()
                    .w(28)
                    .h(1.5)
                    .bg("#ffffff12")
                    .overflow_hidden()
                    .when(totalCostNum > 0, (b) =>
                      b.child(div().w_full().h_full().bg(withAlpha(t.accent, "88"))),
                    ),
            ),
        )
        // Top-Right Corner: CACHE
        .child(
          v_flex()
            .absolute()
            .right(8)
            .top(6)
            .pr(4.5)
            .pl(4)
            .py(1.5)
            .gap(1.5)
            .items_end()
            .border_r(1.5)
            .border_color(withAlpha(cacheBarCol || pal.cool, "90"))
            .tooltip(cacheTooltip)
            .child(
              div()
                .font_family(monoFont())
                .text_size(6.5)
                .font_bold()
                .text_color(subLabelCol)
                .child("CACHE"),
            )
            .child(
              div()
                .font_family(displayFont())
                .text_size(11)
                .line_height(1.0)
                .font_weight(700)
                .text_color(cachePct !== null ? subSilver : "#686f7c")
                .child(cachePct !== null ? `${cacheParts.num}${cacheParts.unit}` : "--%"),
            )
            .child(
              div()
                .w(28)
                .h(1.5)
                .bg("#ffffff12")
                .overflow_hidden()
                .when(cacheFill > 0, (b) =>
                  b.child(
                    div()
                      .id("deck-hud-bar-CACHE")
                      .h_full()
                      .w(`${cacheFill.toFixed(0)}%`)
                      .bg(withAlpha(cacheBarCol || pal.cool, "88")),
                  ),
                ),
            ),
        )
        // Bottom-Left Corner: THRPT
        .child(
          v_flex()
            .absolute()
            .left(8)
            .bottom(9)
            .pl(4.5)
            .pr(4)
            .py(1.5)
            .gap(1.5)
            .items_start()
            .border_l(1.5)
            .border_color(speedLive ? t.working : withAlpha(pal.steel, "78"))
            .tooltip(thrptTip)
            .child(
              speedActive
                ? h_flex()
                    .items_baseline()
                    .gap(1)
                    .child(
                      div()
                        .font_family(displayFont())
                        .text_size(11)
                        .line_height(1.0)
                        .font_weight(700)
                        .text_color(speedLive ? pal.ink : subSilver)
                        .child(speedParts.num),
                    )
                    .child(
                      div()
                        .font_family(monoFont())
                        .text_size(7)
                        .text_color("#7e8592")
                        .child(thrptShortUnit),
                    )
                : h_flex()
                    .items_baseline()
                    .gap(1)
                    .when(idlePeakParts !== null, (el) =>
                      el.child(
                        div()
                          .font_family(monoFont())
                          .text_size(6.5)
                          .font_bold()
                          .text_color("#686f7c")
                          .child("PK"),
                      ),
                    )
                    .child(
                      div()
                        .font_family(displayFont())
                        .text_size(10.5)
                        .line_height(1.0)
                        .font_weight(700)
                        .text_color(idlePeakParts !== null ? "#8e95a2" : "#686f7c")
                        .child(idlePeakParts !== null ? idlePeakParts.num : "0.0"),
                    )
                    .child(
                      div()
                        .font_family(monoFont())
                        .text_size(7)
                        .text_color("#686f7c")
                        .child("/s"),
                    ),
            )
            .child(
              h_flex()
                .items_center()
                .gap(2.5)
                .child(
                  div()
                    .font_family(monoFont())
                    .text_size(6.5)
                    .font_bold()
                    .text_color(subLabelCol)
                    .child("THRPT"),
                )
                .when(speedLive, (el) =>
                  el.child(
                    div()
                      .size(3)
                      .bg(t.working)
                      .when(motion.ambient, (d) =>
                        d.loop("opacity", { from: 0.25, to: 1.0, period: 850, easing: "ease-in-out" }),
                      ),
                  ),
                ),
            ),
        )
        // Bottom-Right Corner: TTFT + Ops/Error Viewfinder Tag
        .child(
          v_flex()
            .absolute()
            .right(8)
            .bottom(9)
            .pr(4.5)
            .pl(4)
            .py(1.5)
            .gap(1.5)
            .items_end()
            .border_r(1.5)
            .border_color(
              toolErrors > 0 ? withAlpha(t.blocked, "aa") : withAlpha(ttftCellColor, "80"),
            )
            .tooltip(ttftTip)
            .child(
              h_flex()
                .items_center()
                .gap(2.5)
                .when(toolErrors > 0, (e) =>
                  e.child(
                    div()
                      .px(2)
                      .bg(withAlpha(t.blocked, "2a"))
                      .font_family(monoFont())
                      .text_size(6.5)
                      .font_bold()
                      .text_color(t.blocked)
                      .child(`${toolErrors}E`),
                  ),
                )
                .child(
                  ttftMs !== null
                    ? h_flex()
                        .items_baseline()
                        .gap(1)
                        .child(
                          div()
                            .font_family(displayFont())
                            .text_size(11)
                            .line_height(1.0)
                            .font_weight(700)
                            .text_color(ttftMs > 5000 ? t.working : subSilver)
                            .child(ttftParts.num),
                        )
                        .when(Boolean(ttftParts.unit), (el) =>
                          el.child(
                            div()
                              .font_family(monoFont())
                              .text_size(7)
                              .text_color("#7e8592")
                              .child(ttftParts.unit),
                          ),
                        )
                    : div()
                        .font_family(displayFont())
                        .text_size(10.5)
                        .line_height(1.0)
                        .font_weight(700)
                        .text_color("#686f7c")
                        .child("--- ms"),
                ),
            )
            .child(
              h_flex()
                .items_center()
                .gap(2)
                .when(toolCalls > 0, (el) =>
                  el.child(
                    div()
                      .font_family(monoFont())
                      .text_size(6.5)
                      .text_color("#626976")
                      .child(`${toolCalls}T ·`),
                  ),
                )
                .child(
                  div()
                    .font_family(monoFont())
                    .text_size(6.5)
                    .font_bold()
                    .text_color(subLabelCol)
                    .child("TTFT"),
                ),
            ),
        )
        // Freshness alert stamp if stale
        .when(Boolean(freshness?.stale && freshness?.label), (el) =>
          el.child(
            div()
              .absolute()
              .top(4)
              .left("50%")
              .ml(-22)
              .px(2.5)
              .bg(withAlpha(t.ansi3, "28"))
              .font_family(monoFont())
              .text_size(6.5)
              .font_bold()
              .text_color(t.ansi3)
              .child(`STALE ${freshness.label}`),
          ),
        )
        // Bottom 2.5px Tri-Color Optical Phase Spectrum Prism Rim
        .when(
          Boolean(
            phaseSpectrum?.hasData &&
              Array.isArray(phaseSpectrum.segments) &&
              phaseSpectrum.segments.length > 0,
          ),
          (el) =>
            el.child(
              h_flex()
                .id("deck-turn-phase-spectrum")
                .absolute()
                .bottom(1.5)
                .left(10)
                .right(2)
                .h(2.5)
                .gap(1)
                .overflow_hidden()
                .tooltip(`Turn phase distribution: ${phaseSpectrum.summaryText}`)
                .children(
                  phaseSpectrum.segments.map((seg) =>
                    div()
                      .h_full()
                      .w(`${seg.pct}%`)
                      .bg(withAlpha(segColor(seg.key), isWorking ? "ee" : "bb")),
                  ),
                ),
            ),
        ),
    );
}
