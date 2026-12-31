import { div, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  MONOLITH_SURFACE,
  withAlpha,
  monoFont,
  displayFont,
  deckPalette,
  buildStrokePath,
  buildPolygonFill,
  getCachedLinearGradient,
  renderGradientOverlay,
  renderOpticalGlow,
  renderCrispText,
  renderRegistrationMark,
} from "./chrome_primitives.js";
import { renderDiscretePipBar } from "./mecha_shapes.js";
import {
  renderRecessedGlass,
  renderOpticalLensShell,
  renderLensActionButton,
  wrapLazyHoverLens,
} from "./lens_primitives.js";
import {
  formatTokPerSec,
  formatCompactTokens,
  formatContextHeroPctParts,
  buildHeadroomFuelCells,
  buildWingTxRateSeries,
  buildWingPhaseLogicTrace,
  computeTtftHealthCells,
  motionPolicy,
  standbyBreathSpec,
  standbySpinMs,
  standbySweepSpec,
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

function buildBatchedPolygonFill(polys) {
  if (!Array.isArray(polys) || polys.length === 0) return null;
  let pb = null;
  for (const pts of polys) {
    if (!Array.isArray(pts) || pts.length < 3) continue;
    pb = (pb || PathBuilder.fill()).move_to(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      pb = pb.line_to(pts[i][0], pts[i][1]);
    }
    pb = pb.close();
  }
  return pb ? pb.build() : null;
}

function buildBatchedStrokePath(polylines, width, closed = false) {
  if (!Array.isArray(polylines) || polylines.length === 0) return null;
  let pb = null;
  for (const pts of polylines) {
    if (!Array.isArray(pts) || pts.length < 2) continue;
    pb = (pb || PathBuilder.stroke(width)).move_to(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      pb = pb.line_to(pts[i][0], pts[i][1]);
    }
    if (closed) pb = pb.close();
  }
  return pb ? pb.build() : null;
}

function formatCompactDuration(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "—";
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return `${mins}:${String(secs).padStart(2, "0")}`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h${String(mins % 60).padStart(2, "0")}m`;
}

function formatDutyDuration(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${formatCompactDuration(ms)} (${Math.round(ms)}ms)`;
}

function formatCompactTtft(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms >= 10000) return `${Math.round(ms / 1000)}s`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

function formatBareRate(val) {
  if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) return "—";
  if (val >= 100) return String(Math.round(val));
  if (val >= 10) return String(Math.round(val));
  return val.toFixed(1);
}

/**
 * Enlarged 4-Ring Isotropic Monumental Mecha Gyro Geometry (`MECHA-CORE v3`):
 *  - Ring 0: Full 360° 60-tooth aviation compass ring + 4 mechanical lock-claws (0°/90°/180°/270°)
 *  - Ring 1: Interrupted ballistic compass bezel + bilinear scale ticks + split gate
 *  - Ring 2: 32 radial trapezoid armor power plates (24 fine 0..50% + 8 coarse 50..100% overdrive)
 *  - Ring 3: 12 concentric curved `TO CMP` depleting fuel plates (2 banks of 6)
 */
function buildMonumentalGyroGeometry({
  pct = null,
  compactAtPct = null,
  toCompactPct = null,
  visorWidth = 260,
  tier1H = 192,
  tapeClearPx = 34,
} = {}) {
  const safeW =
    typeof visorWidth === "number" && Number.isFinite(visorWidth) && visorWidth > 80
      ? visorWidth
      : 260;
  const safeH = Math.max(150, Math.round(Number(tier1H) || 212));
  const canvasW = Math.max(160, Math.round(safeW));
  const cx = canvasW * 0.5;
  const cy = safeH * 0.46;

  const maxVertOuter = Math.min(cy - 7, safeH - cy - 22);
  const maxHorizOuter = Math.max(60, safeW * 0.5 - tapeClearPx);
  const maxAllowedR = Math.min(maxVertOuter, maxHorizOuter);
  // Ring ratios relative to bezel R: compassR = 1.075 * R, clawOuterR = 1.125 * R
  const outerR = Math.max(48, Math.min(84, Math.floor((maxAllowedR / 1.125) * 2) / 2));
  const compassR = outerR * 1.075;
  const clawOuterR = outerR * 1.125;
  const sizeTier = outerR < 65 ? "sm" : outerR >= 78 ? "lg" : "md";

  const startDeg = 132;
  const totalSweepDeg = 276; // 132° -> 408° (48°), symmetric 84° bottom aperture throat
  const kneePct = 50;
  const kneeS = 0.74;

  const hasPct = typeof pct === "number" && Number.isFinite(pct);
  const clampedPct = hasPct ? Math.max(0, Math.min(100, pct)) : 0;
  const gatePct =
    typeof compactAtPct === "number" && Number.isFinite(compactAtPct) && compactAtPct > 0
      ? compactAtPct
      : 50;

  const mapPctToS = (val) => {
    const p = Math.max(0, Math.min(100, Number(val) || 0));
    if (p <= kneePct) return (p / kneePct) * kneeS;
    return kneeS + ((p - kneePct) / (100 - kneePct)) * (1 - kneeS);
  };
  const degAtS = (s) => startDeg + s * totalSweepDeg;
  const degAtPct = (val) => degAtS(mapPctToS(val));

  const ptAt = (r, deg) => {
    const rad = (deg * Math.PI) / 180;
    const x = cx + r * Math.cos(rad);
    const y = cy + r * Math.sin(rad);
    return [`${((x / canvasW) * 100).toFixed(2)}%`, `${((y / safeH) * 100).toFixed(2)}%`];
  };
  const pxAt = (r, deg) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  };

  const buildArcQuad = (rInner, rOuter, d0, d1) => {
    const dm = (d0 + d1) * 0.5;
    return [
      ptAt(rInner, d0),
      ptAt(rInner, dm),
      ptAt(rInner, d1),
      ptAt(rOuter, d1),
      ptAt(rOuter, dm),
      ptAt(rOuter, d0),
    ];
  };

  const buildArcPolyline = (r, d0, d1, steps = 16) => {
    const n = Math.max(2, steps);
    const pts = [];
    for (let i = 0; i <= n; i++) {
      pts.push(ptAt(r, d0 + ((d1 - d0) * i) / n));
    }
    return pts;
  };

  const zoneForPct = (val) => {
    if (val >= gatePct) return "critical";
    if (val >= gatePct * 0.78) return "elevated";
    return "nominal";
  };

  // Ring 2: 32 Radial Trapezoid Armor Power Plates (24 fine + 8 coarse overdrive)
  const fineCount = 24;
  const coarseCount = 8;
  const powerRIn = outerR * 0.755;
  const powerROut = outerR * 0.92;
  const overdriveROut = outerR * 0.945;
  const fineEndDeg = degAtS(kneeS) - 1.5;
  const coarseStartDeg = degAtS(kneeS) + 1.5;
  const endDeg = startDeg + totalSweepDeg;
  const segments = [];

  for (let i = 0; i < fineCount; i++) {
    const p0 = (i / fineCount) * kneePct;
    const p1 = ((i + 1) / fineCount) * kneePct;
    const pMid = (p0 + p1) * 0.5;
    const span = fineEndDeg - startDeg;
    const d0 = startDeg + (i / fineCount) * span + 0.55;
    const d1 = startDeg + ((i + 1) / fineCount) * span - 0.55;
    const zone = zoneForPct(pMid);
    const fillRatio = !hasPct
      ? 0
      : clampedPct >= p1
        ? 1
        : clampedPct <= p0
          ? 0
          : (clampedPct - p0) / (p1 - p0);
    segments.push({
      index: i,
      coarse: false,
      zone,
      fillRatio,
      lit: hasPct && clampedPct > 0 && fillRatio > 0,
      poly: buildArcQuad(powerRIn, powerROut, d0, d1),
    });
  }

  for (let j = 0; j < coarseCount; j++) {
    const p0 = kneePct + (j / coarseCount) * (100 - kneePct);
    const p1 = kneePct + ((j + 1) / coarseCount) * (100 - kneePct);
    const pMid = (p0 + p1) * 0.5;
    const span = endDeg - coarseStartDeg;
    const d0 = coarseStartDeg + (j / coarseCount) * span + 0.85;
    const d1 = coarseStartDeg + ((j + 1) / coarseCount) * span - 0.85;
    const zone = zoneForPct(pMid);
    const fillRatio = !hasPct
      ? 0
      : clampedPct >= p1
        ? 1
        : clampedPct <= p0
          ? 0
          : (clampedPct - p0) / (p1 - p0);
    segments.push({
      index: fineCount + j,
      coarse: true,
      zone,
      fillRatio,
      lit: hasPct && clampedPct > 0 && fillRatio > 0,
      poly: buildArcQuad(powerRIn, overdriveROut, d0, d1),
    });
  }

  // Ring 3: 12 Concentric Curved TO CMP Depleting Fuel Plates (6 + bank gap + 6)
  const fuelRIn = outerR * 0.62;
  const fuelROut = outerR * 0.7;
  const fuelCellsModel =
    typeof toCompactPct === "number" && Number.isFinite(toCompactPct)
      ? buildHeadroomFuelCells(toCompactPct, 12)
      : buildHeadroomFuelCells(0, 12).map((c) => ({ ...c, full: false, partial: false, fillRatio: 0 }));
  const bankGapDeg = 3.6;
  const halfSweep = (totalSweepDeg - bankGapDeg) * 0.5;
  const fuelSegments = fuelCellsModel.map((cell, idx) => {
    const inRightBank = idx >= 6;
    const localIdx = inRightBank ? idx - 6 : idx;
    const bankBase = inRightBank ? startDeg + halfSweep + bankGapDeg : startDeg;
    const d0 = bankBase + (localIdx / 6) * halfSweep + 0.85;
    const d1 = bankBase + ((localIdx + 1) / 6) * halfSweep - 0.85;
    const dFill = cell.partial ? d0 + (d1 - d0) * Math.max(0.18, cell.fillRatio) : d1;
    return {
      index: idx,
      full: cell.full,
      partial: cell.partial,
      empty: cell.empty,
      fillRatio: cell.fillRatio,
      trackPoly: buildArcQuad(fuelRIn, fuelROut, d0, d1),
      fillPoly: cell.full || cell.partial ? buildArcQuad(fuelRIn, fuelROut, d0, dFill) : null,
    };
  });

  // Ring 0: Full 360° 60-tooth aviation compass ring + 4 mechanical lock-claws
  const compassTicks = [];
  for (let i = 0; i < 60; i++) {
    const deg = i * 6;
    const isCardinal = i % 15 === 0;
    const isMajor = i % 5 === 0;
    if (isCardinal) continue; // Framed by mechanical lock-claws
    const r0 = compassR - (isMajor ? 3.8 : 2.1);
    const r1 = compassR;
    compassTicks.push({
      isMajor,
      pts: [ptAt(r0, deg), ptAt(r1, deg)],
    });
  }
  const compassOuterArcs = [
    buildArcPolyline(compassR + 1.2, 12, 78, 14),
    buildArcPolyline(compassR + 1.2, 102, 168, 14),
    buildArcPolyline(compassR + 1.2, 192, 258, 14),
    buildArcPolyline(compassR + 1.2, 282, 348, 14),
  ];
  const compassSubArcs = [
    buildArcPolyline(compassR + 3.4, 24, 66, 10),
    buildArcPolyline(compassR + 3.4, 114, 156, 10),
    buildArcPolyline(compassR + 3.4, 204, 246, 10),
    buildArcPolyline(compassR + 3.4, 294, 336, 10),
  ];
  // Delicate precision cardinal witness brackets (0 / 180 / 270 deg)
  const lockClaws = [0, 180, 270].map((deg) => ({
    deg,
    poly: [
      ptAt(compassR - 1.5, deg - 3.6),
      ptAt(compassR - 1.5, deg + 3.6),
      ptAt(clawOuterR, deg + 1.8),
      ptAt(clawOuterR, deg - 1.8),
    ],
    notchPts: [ptAt(outerR + 2.0, deg), ptAt(compassR - 1.8, deg)],
  }));

  // Ring 1: Interrupted Outer Ballistic Compass Bezel + Inner Lens Ring
  const bezelArcs = [
    buildArcPolyline(outerR, 132, 206, 12),
    buildArcPolyline(outerR, 214, 333, 18),
    buildArcPolyline(outerR, 345, 408, 10),
  ];
  const innerLensArc = buildArcPolyline(outerR * 0.545, 0, 360, 32);
  const coreShieldPoly = buildArcPolyline(outerR + 1.5, 0, 350, 35);

  const splitDeg = degAtS(kneeS);
  const splitGatePts = [ptAt(powerRIn - 2, splitDeg), ptAt(outerR + 2.8, splitDeg)];

  const majorPcts = [0, 10, 20, 30, 40, 50, 75, 100];
  const ticks = majorPcts.map((p) => {
    const d = degAtPct(p);
    return {
      pct: p,
      deg: d,
      pts: [ptAt(outerR - 2.3, d), ptAt(outerR + 2.4, d)],
    };
  });
  const minorPcts = [5, 15, 25, 35, 45];
  const minorTicks = minorPcts.map((p) => {
    const d = degAtPct(p);
    return {
      pct: p,
      deg: d,
      pts: [ptAt(outerR - 1.4, d), ptAt(outerR + 1.1, d)],
    };
  });

  // Dynamic Compaction Gate Radial Locking Claw
  let compactionGate = null;
  if (
    typeof compactAtPct === "number" &&
    Number.isFinite(compactAtPct) &&
    compactAtPct > 5 &&
    compactAtPct <= 95
  ) {
    const gDeg = degAtPct(compactAtPct);
    const [gx, gy] = pxAt(outerR + 3.2, gDeg);
    compactionGate = {
      pct: compactAtPct,
      deg: gDeg,
      pts: [ptAt(fuelRIn - 1.8, gDeg), ptAt(outerR + 3.0, gDeg)],
      pinXPx: Number(gx.toFixed(1)),
      pinYPx: Number(gy.toFixed(1)),
    };
  }

  // Radial Laser Needle Blade
  let needle = null;
  if (hasPct && clampedPct > 0) {
    const nDeg = degAtPct(clampedPct);
    needle = {
      deg: nDeg,
      pts: [ptAt(fuelRIn - 2.5, nDeg), ptAt(outerR + 2.8, nDeg)],
    };
  }

  return {
    sizeTier,
    chamberH: safeH,
    canvasW,
    cx,
    cy,
    outerR,
    compassR,
    clawOuterR,
    powerRIn,
    powerROut,
    fuelRIn,
    fuelROut,
    segments,
    fuelSegments,
    compassTicks,
    compassOuterArcs,
    compassSubArcs,
    lockClaws,
    bezelArcs,
    innerLensArc,
    coreShieldPoly,
    splitGatePts,
    ticks,
    minorTicks,
    compactionGate,
    needle,
  };
}

function sampleArcPoints(cx, cy, r, startDeg, endDeg, canvasW, chamberH, steps = 20) {
  const n = Math.max(2, steps);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const rad = ((startDeg + ((endDeg - startDeg) * i) / n) * Math.PI) / 180;
    const x = cx + Math.cos(rad) * r;
    const y = cy + Math.sin(rad) * r;
    pts.push([`${((x / canvasW) * 100).toFixed(2)}%`, `${((y / chamberH) * 100).toFixed(2)}%`]);
  }
  return pts;
}

function buildMonumentalGyroStaticPaths({ compactAtPct = null, visorWidth = 260, tier1H = 192, tapeClearPx = 34 }) {
  const gateKey =
    typeof compactAtPct === "number" && Number.isFinite(compactAtPct)
      ? Math.round(compactAtPct * 10)
      : "none";
  const bucketW = Math.round((Number(visorWidth) || 260) / 8) * 8;
  const key = `mecha-core-v3-gyro:${bucketW}:${tier1H}:${tapeClearPx}:${gateKey}`;
  return getCachedGyroEntry(key, () => {
    const geo = buildMonumentalGyroGeometry({
      pct: null,
      compactAtPct,
      toCompactPct: 100,
      visorWidth: bucketW,
      tier1H,
      tapeClearPx,
    });
    const coreShieldPath = buildPolygonFill(geo.coreShieldPoly);
    const compassMajorTickPath = buildBatchedStrokePath(
      geo.compassTicks.filter((tk) => tk.isMajor).map((tk) => tk.pts),
      1.0,
      false,
    );
    const compassMinorTickPath = buildBatchedStrokePath(
      geo.compassTicks.filter((tk) => !tk.isMajor).map((tk) => tk.pts),
      0.65,
      false,
    );
    const compassOuterPath = buildBatchedStrokePath(geo.compassOuterArcs, 0.85, false);
    const compassSubPath = buildBatchedStrokePath(geo.compassSubArcs, 0.65, false);
    const lockClawFillPath = buildBatchedPolygonFill(geo.lockClaws.map((cl) => cl.poly));
    const lockClawStrokePath = buildBatchedStrokePath(
      geo.lockClaws.map((cl) => cl.poly),
      0.75,
      true,
    );
    const lockClawNotchPath = buildBatchedStrokePath(
      geo.lockClaws.map((cl) => cl.notchPts),
      1.15,
      false,
    );
    const segmentSocketFillPath = buildBatchedPolygonFill(geo.segments.map((seg) => seg.poly));
    const segmentSocketStrokePath = buildBatchedStrokePath(
      geo.segments.map((seg) => seg.poly),
      0.75,
      true,
    );
    const fuelSocketFillPath = buildBatchedPolygonFill(
      geo.fuelSegments.map((fs) => fs.trackPoly),
    );
    const fuelSocketStrokePath = buildBatchedStrokePath(
      geo.fuelSegments.map((fs) => fs.trackPoly),
      0.65,
      true,
    );
    const bezelArcPath = buildBatchedStrokePath(geo.bezelArcs, 1.05, false);
    const innerLensPath = buildStrokePath(geo.innerLensArc, 0.85, false);
    const splitGatePath = buildStrokePath(geo.splitGatePts, 1.45, false);
    const tickPaths = geo.ticks.map((tk) => ({
      pct: tk.pct,
      path: buildStrokePath(
        tk.pts,
        tk.pct === 50 || tk.pct === 75 || tk.pct === 100 ? 1.4 : 1.05,
        false,
      ),
    }));
    const minorTickPath = buildBatchedStrokePath(
      geo.minorTicks.map((tk) => tk.pts),
      0.85,
      false,
    );
    const compactionGatePath = geo.compactionGate
      ? buildStrokePath(geo.compactionGate.pts, 1.8, false)
      : null;
    const glassGlintTopPath = buildBatchedStrokePath(
      [sampleArcPoints(geo.cx, geo.cy, geo.outerR * 0.93, -138, -58, geo.canvasW, geo.chamberH, 24)],
      1.4,
      false,
    );
    const glassGlintBottomPath = buildBatchedStrokePath(
      [sampleArcPoints(geo.cx, geo.cy, geo.outerR * 0.89, 38, 86, geo.canvasW, geo.chamberH, 16)],
      0.9,
      false,
    );

    return {
      geo,
      coreShieldPath,
      compassMajorTickPath,
      compassMinorTickPath,
      compassOuterPath,
      compassSubPath,
      lockClawFillPath,
      lockClawStrokePath,
      lockClawNotchPath,
      segmentSocketFillPath,
      segmentSocketStrokePath,
      fuelSocketFillPath,
      fuelSocketStrokePath,
      bezelArcPath,
      innerLensPath,
      splitGatePath,
      tickPaths,
      minorTickPath,
      compactionGatePath,
      glassGlintTopPath,
      glassGlintBottomPath,
    };
  });
}

/**
 * Hairline Aerospace HUD Optical Field for Tier 1 (FCS Visor 3.0).
 * Zero chunky polygons: uses 0.75px viewfinder corner brackets, micro '+'
 * registration marks, broken horizontal sightlines, and a whisper-thin
 * bottom datum underline to create deep optical sight spatial framing.
 */
function buildOpticalFieldStaticPaths({
  visorWidth = 260,
  tier1H = 186,
  tapeW = 28,
  outerR = 78,
  compassR = 84,
  cy = 89,
}) {
  const W = Math.max(160, Math.round((Number(visorWidth) || 260) / 8) * 8);
  const H = Math.max(150, Math.round(Number(tier1H) || 186));
  const cx = W * 0.5;
  const key = `mecha-optical-field-v3:${W}:${H}:${tapeW}:${Math.round(outerR * 2)}`;
  return getCachedGyroEntry(key, () => {
    const p = (x, y) => [
      `${((x / W) * 100).toFixed(2)}%`,
      `${((y / H) * 100).toFixed(2)}%`,
    ];

    const railClearX = Math.max(26, tapeW + 7);
    const arm = 8;
    const insetY = 5;

    // 4 crisp 8px L-shaped optical viewfinder corner brackets (inset clear of HUD tapes)
    const viewfinderPaths = [
      buildStrokePath([p(railClearX, insetY + arm), p(railClearX, insetY), p(railClearX + arm, insetY)], 0.85, false),
      buildStrokePath([p(W - railClearX - arm, insetY), p(W - railClearX, insetY), p(W - railClearX, insetY + arm)], 0.85, false),
      buildStrokePath([p(railClearX, H - insetY - arm), p(railClearX, H - insetY), p(railClearX + arm, H - insetY)], 0.85, false),
      buildStrokePath([p(W - railClearX - arm, H - insetY), p(W - railClearX, H - insetY), p(W - railClearX, H - insetY - arm)], 0.85, false),
    ].filter(Boolean);

    // 4 delicate micro '+' registration crosshairs tucked cleanly into the 4 optical corners
    const cxOffX = railClearX + 12;
    const cxOffY = 17;
    const cr = 2.6;
    const crossCoords = [
      [cxOffX, cxOffY],
      [W - cxOffX, cxOffY],
      [cxOffX, H - cxOffY],
      [W - cxOffX, H - cxOffY],
    ];
    const crosshairPaths = [];
    for (const [qx, qy] of crossCoords) {
      const hLine = buildStrokePath([p(qx - cr, qy), p(qx + cr, qy)], 0.7, false);
      const vLine = buildStrokePath([p(qx, qy - cr), p(qx, qy + cr)], 0.7, false);
      if (hLine) crosshairPaths.push(hLine);
      if (vLine) crosshairPaths.push(vLine);
    }

    // Fine broken horizontal sightlines (0.75px) + 2 tiny datum ticks linking Gyro to HUD tapes
    const sightOuterL = railClearX - 1;
    const sightInnerL = Math.max(sightOuterL + 4, cx - compassR - 3);
    const sightOuterR = W - railClearX + 1;
    const sightInnerR = Math.min(sightOuterR - 4, cx + compassR + 3);
    const sightlinePaths = [];
    if (sightInnerL > sightOuterL + 3) {
      const midL = (sightOuterL + sightInnerL) * 0.5;
      sightlinePaths.push(
        buildStrokePath([p(sightOuterL, cy), p(midL - 2, cy)], 0.75, false),
        buildStrokePath([p(midL + 2, cy), p(sightInnerL, cy)], 0.75, false),
        buildStrokePath([p(sightOuterL + 2, cy - 16), p(sightOuterL + 6, cy - 16)], 0.65, false),
        buildStrokePath([p(sightOuterL + 2, cy + 16), p(sightOuterL + 6, cy + 16)], 0.65, false),
      );
    }
    if (sightOuterR > sightInnerR + 3) {
      const midR = (sightOuterR + sightInnerR) * 0.5;
      sightlinePaths.push(
        buildStrokePath([p(sightInnerR, cy), p(midR - 2, cy)], 0.75, false),
        buildStrokePath([p(midR + 2, cy), p(sightOuterR, cy)], 0.75, false),
        buildStrokePath([p(sightOuterR - 6, cy - 16), p(sightOuterR - 2, cy - 16)], 0.65, false),
        buildStrokePath([p(sightOuterR - 6, cy + 16), p(sightOuterR - 2, cy + 16)], 0.65, false),
      );
    }

    // Whisper-thin 12-o'clock top witness datum tick & 6-o'clock floating throat baseline hairline
    const topWitnessPath = buildStrokePath([p(cx, 2), p(cx, 7)], 0.8, false);
    const bottomBaselinePath = buildStrokePath([p(cx - 22, H - 3), p(cx + 22, H - 3)], 0.75, false);

    return {
      viewfinderPaths,
      crosshairPaths,
      sightlinePaths: sightlinePaths.filter(Boolean),
      topWitnessPath,
      bottomBaselinePath,
    };
  });
}

function renderLensMetricRow(label, value, valueCol = "#e6e3dc", labelCol = "#767e8c") {
  return h_flex()
    .w_full()
    .items_center()
    .justify_between()
    .gap(8)
    .child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(8.5)
        .font_semibold()
        .text_color(labelCol)
        .child(String(label ?? "")),
    )
    .child(
      div()
        .min_w(0)
        .font_family(monoFont())
        .text_size(9)
        .font_bold()
        .text_color(valueCol)
        .truncate()
        .child(String(value ?? "")),
    );
}

/**
 * Flanked Fighter-Jet Vertical Calibrated HUD Tape (ZERO English labels).
 */
function renderFighterHudTape({
  side = "left",
  width = 28,
  railH = 160,
  fillPct = 0,
  peakPct = null,
  topLabel = "",
  readout = "—",
  barColor,
  caretColor,
  peakColor = "#e5a64a",
  readoutColor,
  showFillBar = false,
  canPaint = true,
  dim = false,
  vernierSpec = null,
  vernierCol = "#94a3b8",
}) {
  const isLeft = side === "left";
  const safeRailH = Math.max(80, Math.round(Number(railH) || 160));
  const clamped = Math.max(0, Math.min(100, Number(fillPct) || 0));
  const clampedPeak =
    typeof peakPct === "number" && Number.isFinite(peakPct) && peakPct > 0
      ? Math.max(0, Math.min(100, peakPct))
      : null;
  const tickStops = [0, 8, 17, 25, 33, 42, 50, 58, 67, 75, 83, 92, 100];

  const caretTri = canPaint
    ? buildPolygonFill(
        isLeft
          ? [
              ["0%", "0%"],
              ["100%", "50%"],
              ["0%", "100%"],
            ]
          : [
              ["100%", "0%"],
              ["0%", "50%"],
              ["100%", "100%"],
            ],
      )
    : null;

  const caretBottomPx = Math.max(
    0,
    Math.min(safeRailH - 6, Math.round((clamped / 100) * safeRailH) - 3),
  );
  const peakBottomPx =
    clampedPeak !== null
      ? Math.max(0, Math.min(safeRailH - 2, Math.round((clampedPeak / 100) * safeRailH) - 1))
      : 0;

  return v_flex()
    .w(width)
    .h_full()
    .items_center()
    .justify_between()
    .pt(8)
    .pb(14)
    .gap(4)
    .opacity(dim ? 0.54 : 0.96)
    // Subtle micro top channel label (TX / HIT)
    .when(Boolean(topLabel), (el) =>
      el.child(
        div()
          .w_full()
          .flex()
          .justify_center()
          .font_family(monoFont())
          .text_size(7)
          .font_bold()
          .line_height(1)
          .text_color("#707a8a")
          .child(String(topLabel)),
      ),
    )
    // Vertical calibrated rail zone (exact px height for dead-center caret alignment)
    .child(
      div()
        .relative()
        .h(safeRailH)
        .w(16)
        // Track rail
        .child(
          div()
            .absolute()
            .top(0)
            .bottom(0)
            .when(isLeft, (el) => el.left(2))
            .when(!isLeft, (el) => el.right(2))
            .w(showFillBar ? 3.5 : 1.5)
            .bg("#ffffff12")
            .overflow_hidden()
            .when(clamped > 0, (el) =>
              el.child(
                div()
                  .absolute()
                  .left(0)
                  .right(0)
                  .bottom(0)
                  .h(`${clamped.toFixed(1)}%`)
                  .bg(barColor),
              ),
            ),
        )
        // Standby optical micro-vernier gliding silently along the calibrated rail
        .when(Boolean(vernierSpec) && clamped <= 0, (el) =>
          el.child(
            div()
              .absolute()
              .top(vernierSpec.from)
              .when(isLeft, (v) => v.left(1.5))
              .when(!isLeft, (v) => v.right(1.5))
              .w(2.5)
              .h(8)
              .bg(withAlpha(vernierCol, "88"))
              .loop("top", vernierSpec),
          ),
        )
        // Calibrated ticks
        .children(
          tickStops.map((stop) => {
            const isMajor = stop === 0 || stop === 50 || stop === 100;
            const isMid = stop === 25 || stop === 75;
            const tickW = isMajor ? 7.5 : isMid ? 5.5 : 3;
            const tickBottomPx = Math.max(
              0,
              Math.min(safeRailH - 1, Math.round((stop / 100) * safeRailH)),
            );
            return div()
              .absolute()
              .bottom(tickBottomPx)
              .when(isLeft, (el) => el.left(showFillBar ? 6.5 : 4.5))
              .when(!isLeft, (el) => el.right(showFillBar ? 6.5 : 4.5))
              .w(tickW)
              .h(1)
              .bg(isMajor ? "#ffffff40" : isMid ? "#ffffff24" : "#ffffff12");
          }),
        )
        // Optional subtle peak datum pin (left thrust tape)
        .when(clampedPeak !== null && !showFillBar, (el) =>
          el.child(
            div()
              .absolute()
              .bottom(peakBottomPx)
              .when(isLeft, (p) => p.left(0))
              .when(!isLeft, (p) => p.right(0))
              .w(9)
              .h(1.5)
              .bg(withAlpha(peakColor, "bb")),
          ),
        )
        // Sliding glowing triangle caret
        .when(clamped > 0, (el) =>
          el.child(
            div()
              .absolute()
              .bottom(caretBottomPx)
              .when(isLeft, (c) => c.left(showFillBar ? 7 : 5))
              .when(!isLeft, (c) => c.right(showFillBar ? 7 : 5))
              .w(6)
              .h(6)
              .when(Boolean(caretTri), (c) =>
                c.child(
                  globalThis.window
                    .paint_path(caretTri, caretColor)
                    .absolute()
                    .inset_0(),
                ),
              )
              .when(!caretTri, (c) =>
                c.child(div().absolute().top(2).left(0).w(6).h(2).bg(caretColor)),
              ),
          ),
        ),
    )
    // Bare crisp numeric readout (ZERO words)
    .child(
      div()
        .w_full()
        .flex()
        .justify_center()
        .font_family(monoFont())
        .text_size(width <= 24 ? 7.5 : 8)
        .font_bold()
        .line_height(1)
        .text_color(readoutColor || caretColor)
        .truncate()
        .child(String(readout ?? "—")),
    );
}

/**
 * Tier 2 Left Channel: Full half-width TX Speed Mountain Oscilloscope.
 */
function renderTxSpeedMountainChannel({
  heightPx = 46,
  series,
  isLive = false,
  isWorking = false,
  isAlert = false,
  canPaint = true,
  motion,
  t,
}) {
  const accentCol = isLive ? t.working : t.accent;
  const active = isWorking || isAlert;
  const baselinePct = 82.0;
  const ceilPct = 18.0;
  const rangePct = baselinePct - ceilPct;
  const q1Pct = baselinePct - rangePct * 0.25;
  const midPct = baselinePct - rangePct * 0.5;
  const q3Pct = baselinePct - rangePct * 0.75;

  let areaPath = null;
  let glowPath = null;
  let linePath = null;
  let midRailPath = null;
  let faintGridPaths = [];
  let baseRailPath = null;
  let lastPt = null;
  let dropTicks = [];

  if (canPaint) {
    midRailPath = buildDashedPolyline(
      [
        ["0.0%", `${midPct.toFixed(1)}%`],
        ["100.0%", `${midPct.toFixed(1)}%`],
      ],
      0.85,
      [3, 4],
    );
    const vertGridPaths = getCachedGyroEntry("scope_vert_grid_3_07", () =>
      [25, 50, 75]
        .map((xp) =>
          buildStrokePath(
            [
              [`${xp}.0%`, "0.0%"],
              [`${xp}.0%`, "100.0%"],
            ],
            0.7,
            false,
          ),
        )
        .filter(Boolean),
    );
    faintGridPaths = [
      buildStrokePath(
        [
          ["0.0%", `${q1Pct.toFixed(1)}%`],
          ["100.0%", `${q1Pct.toFixed(1)}%`],
        ],
        0.6,
        false,
      ),
      buildStrokePath(
        [
          ["0.0%", `${q3Pct.toFixed(1)}%`],
          ["100.0%", `${q3Pct.toFixed(1)}%`],
        ],
        0.6,
        false,
      ),
      ...vertGridPaths,
    ].filter(Boolean);
    baseRailPath = buildStrokePath(
      [
        ["0.0%", `${baselinePct.toFixed(1)}%`],
        ["100.0%", `${baselinePct.toFixed(1)}%`],
      ],
      0.95,
      false,
    );

    if (series.hasSignal) {
      const wfKey = `wf|${baselinePct}|${rangePct}|${series.normalized.map((v) => v.toFixed(3)).join(",")}`;
      const cached = getCachedGyroEntry(wfKey, () => {
        const n = series.normalized.length;
        const coords =
          n === 1
            ? [
                [1.5, baselinePct - series.normalized[0] * rangePct],
                [96.5, baselinePct - series.normalized[0] * rangePct],
              ]
            : series.normalized.map((v, i) => [
                1.5 + (i / (n - 1)) * 95.0,
                baselinePct - v * rangePct,
              ]);
        const pt = coords[coords.length - 1];
        let polyArea = PathBuilder.fill().move_to(
          `${coords[0][0].toFixed(1)}%`,
          `${baselinePct.toFixed(1)}%`,
        );
        let polyLine = PathBuilder.stroke(1.5).move_to(
          `${coords[0][0].toFixed(1)}%`,
          `${coords[0][1].toFixed(1)}%`,
        );
        let polyGlow = PathBuilder.stroke(3.4).move_to(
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
        const aPath = polyArea
          .line_to(`${coords[coords.length - 1][0].toFixed(1)}%`, `${baselinePct.toFixed(1)}%`)
          .close()
          .build();
        const gPath = polyGlow.build();
        const lPath = polyLine.build();

        const ticks = [];
        const step = Math.max(1, Math.ceil(coords.length / 10));
        for (let i = 0; i < coords.length; i += step) {
          const [x, y] = coords[i];
          if (baselinePct - y < 5) continue;
          const p = buildStrokePath(
            [
              [`${x.toFixed(1)}%`, `${y.toFixed(1)}%`],
              [`${x.toFixed(1)}%`, `${baselinePct.toFixed(1)}%`],
            ],
            0.7,
            false,
          );
          if (p) ticks.push(p);
        }
        return { areaPath: aPath, glowPath: gPath, linePath: lPath, dropTicks: ticks, lastPt: pt };
      });
      areaPath = cached.areaPath;
      glowPath = cached.glowPath;
      linePath = cached.linePath;
      dropTicks = cached.dropTicks;
      lastPt = cached.lastPt;
    }
  }

  let fillBg = withAlpha(accentCol, isLive ? "38" : "24");
  if (canPaint && Background?.linear_gradient) {
    fillBg = getCachedLinearGradient(
      180,
      withAlpha(accentCol, isLive ? "54" : "30"),
      withAlpha(accentCol, "03"),
      "oklab",
    );
  }

  const dotTop = lastPt
    ? Math.max(4, Math.min(Math.max(4, heightPx - 8), Math.round((lastPt[1] / 100) * heightPx) - 3))
    : Math.max(4, Math.min(Math.max(4, heightPx - 8), Math.round(heightPx * 0.5) - 3));

  return div()
    .relative()
    .w_full()
    .h_full()
    .overflow_hidden()
    .child(
      div()
        .absolute()
        .inset_0()
        .opacity(active ? 1.0 : 0.35)
        .children(
          faintGridPaths.map((p) =>
            globalThis.window.paint_path(p, "#ffffff08").absolute().inset_0(),
          ),
        )
        .when(Boolean(midRailPath), (el) =>
          el.child(globalThis.window.paint_path(midRailPath, "#ffffff14").absolute().inset_0()),
        )
        .when(Boolean(baseRailPath), (el) =>
          el.child(globalThis.window.paint_path(baseRailPath, "#ffffff22").absolute().inset_0()),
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
              .paint_path(glowPath, withAlpha(accentCol, isLive ? "42" : "1e"))
              .absolute()
              .inset_0(),
          ),
        )
        .when(Boolean(linePath), (el) =>
          el.child(
            globalThis.window
              .paint_path(linePath, withAlpha(accentCol, isLive ? "f8" : "d8"))
              .absolute()
              .inset_0(),
          ),
        )
        .when(series.hasSignal && lastPt !== null, (el) => {
          const probeBreath =
            isLive && motion.ambient
              ? { from: 0.45, to: 1.0, period: 950, easing: "ease-in-out" }
              : null;
          return el.child(
            div()
              .absolute()
              .right(3)
              .top(dotTop)
              .w(7)
              .h(7)
              .flex()
              .items_center()
              .justify_center()
              .child(
                div()
                  .absolute()
                  .w(7)
                  .h(7)
                  .rounded_full()
                  .bg(withAlpha(accentCol, "38"))
                  .when(Boolean(probeBreath), (h) => h.loop("opacity", probeBreath)),
              )
              .child(div().w(3).h(3).rounded_full().bg("#f8fafc")),
          );
        })
        .when(!series.hasSignal, (el) =>
          el.child(
            div()
              .absolute()
              .right(3)
              .bottom(5)
              .size(7)
              .flex()
              .items_center()
              .justify_center()
              .child(
                div()
                  .absolute()
                  .inset_0()
                  .rounded_full()
                  .bg(withAlpha(accentCol, "38")),
              )
              .child(div().size(2).rounded_full().bg(withAlpha(accentCol, "aa"))),
          ),
        ),
    );
}

/**
 * Tier 2 Right Channel: Full half-width 3-Rail Cognitive Logic Analyzer.
 */
function renderPhaseLogicAnalyzerChannel({
  heightPx = 46,
  trace,
  isWorking = false,
  isAlert = false,
  canPaint = true,
  motion,
  t,
  pal,
}) {
  const floorPct = 82.0;
  const ceilPct = 18.0;
  const rangePct = floorPct - ceilPct;
  const yForLevel = (lvl) => floorPct - lvl * rangePct;
  const active = isWorking || isAlert;

  const colorForPhase = (p) => {
    const k = String(p || "idle").toLowerCase();
    if (k === "blocked") return t.blocked;
    if (k === "streaming") return t.working;
    if (k === "compacting") return t.warning || t.ansi3 || t.working;
    if (k === "tool") return pal.cool;
    if (k === "thinking") return t.accent;
    return "#5d6470";
  };

  // 3 distinct rail tracks: low=Think vermilion, mid=Tool cyan/sage, high=Stream amber
  const railDefs = [
    { lvl: 0.24, col: t.accent },
    { lvl: 0.58, col: pal.cool },
    { lvl: 0.9, col: t.working },
  ];

  const railPaths = canPaint
    ? railDefs
        .map((rd) => ({
          col: rd.col,
          path: buildDashedPolyline(
            [
              ["0.0%", `${yForLevel(rd.lvl).toFixed(1)}%`],
              ["100.0%", `${yForLevel(rd.lvl).toFixed(1)}%`],
            ],
            0.8,
            [3, 4],
          ),
        }))
        .filter((r) => Boolean(r.path))
    : [];
  const vertGridPaths = canPaint
    ? getCachedGyroEntry("scope_vert_grid_3_07", () =>
        [25, 50, 75]
          .map((xp) =>
            buildStrokePath(
              [
                [`${xp}.0%`, "0.0%"],
                [`${xp}.0%`, "100.0%"],
              ],
              0.7,
              false,
            ),
          )
          .filter(Boolean),
      )
    : [];
  const floorPath = canPaint
    ? buildStrokePath(
        [
          ["0.0%", `${floorPct.toFixed(1)}%`],
          ["100.0%", `${floorPct.toFixed(1)}%`],
        ],
        0.95,
        false,
      )
    : null;

  let phaseBatches = [];
  let lastY = floorPct;
  let lastCol = colorForPhase(trace.latestPhase);

  if (canPaint && trace.hasSignal && trace.segments.length > 0) {
    const phaseKey =
      `phaseLogic|${floorPct}|` +
      trace.segments
        .map(
          (seg) =>
            `${seg.phase}:${Math.round(seg.u0 * 1000)}:${Math.round(seg.u1 * 1000)}:${seg.level}`,
        )
        .join(",");
    const cached = getCachedGyroEntry(phaseKey, () => {
      const grouped = new Map();
      let prevY = floorPct;
      let prevPhase = trace.latestPhase;
      for (let i = 0; i < trace.segments.length; i++) {
        const seg = trace.segments[i];
        const x0 = seg.u0 * 96.0 + 1.5;
        const x1 = seg.u1 * 96.0 + 1.5;
        const y = yForLevel(seg.level);
        const fillPoly = [
          [`${x0.toFixed(2)}%`, `${y.toFixed(2)}%`],
          [`${x1.toFixed(2)}%`, `${y.toFixed(2)}%`],
          [`${x1.toFixed(2)}%`, `${floorPct.toFixed(2)}%`],
          [`${x0.toFixed(2)}%`, `${floorPct.toFixed(2)}%`],
        ];
        const capPts = [
          [`${x0.toFixed(2)}%`, `${y.toFixed(2)}%`],
          [`${x1.toFixed(2)}%`, `${y.toFixed(2)}%`],
        ];
        const edgePts =
          i > 0
            ? [
                [`${x0.toFixed(2)}%`, `${prevY.toFixed(2)}%`],
                [`${x0.toFixed(2)}%`, `${y.toFixed(2)}%`],
              ]
            : null;
        let bucket = grouped.get(seg.phase);
        if (!bucket) {
          bucket = { phase: seg.phase, fills: [], caps: [], edges: [] };
          grouped.set(seg.phase, bucket);
        }
        bucket.fills.push(fillPoly);
        bucket.caps.push(capPts);
        if (edgePts) bucket.edges.push(edgePts);
        prevY = y;
        prevPhase = seg.phase;
      }
      const batches = [];
      for (const bucket of grouped.values()) {
        batches.push({
          phase: bucket.phase,
          fillPath: buildBatchedPolygonFill(bucket.fills),
          edgePath:
            bucket.edges.length > 0
              ? buildBatchedStrokePath(bucket.edges, 1.15, false)
              : null,
          capPath: buildBatchedStrokePath(bucket.caps, 1.8, false),
        });
      }
      return { batches, lastY: prevY, lastPhase: prevPhase };
    });
    phaseBatches = cached.batches;
    lastY = cached.lastY;
    lastCol = colorForPhase(cached.lastPhase);
  }

  const dotTop = Math.max(
    4,
    Math.min(Math.max(4, heightPx - 8), Math.round((lastY / 100) * heightPx) - 3),
  );

  return div()
    .relative()
    .w_full()
    .h_full()
    .overflow_hidden()
    .opacity(active ? 1.0 : 0.32)
    .children(
      vertGridPaths.map((p) =>
        globalThis.window.paint_path(p, "#ffffff08").absolute().inset_0(),
      ),
    )
    .children(
      railPaths.map((rp) =>
        globalThis.window
          .paint_path(rp.path, withAlpha(rp.col, "22"))
          .absolute()
          .inset_0(),
      ),
    )
    // Pure graphic left-edge rail datum pips (low=Think, mid=Tool, high=Stream)
    .children(
      railDefs.map((rd) =>
        div()
          .absolute()
          .left(0)
          .top(Math.max(2, Math.round((yForLevel(rd.lvl) / 100) * heightPx) - 2))
          .w(2.5)
          .h(4)
          .bg(withAlpha(rd.col, "90")),
      ),
    )
    .when(Boolean(floorPath), (el) =>
      el.child(globalThis.window.paint_path(floorPath, "#ffffff22").absolute().inset_0()),
    )
    .children(
      phaseBatches
        .map((b) =>
          b.fillPath
            ? globalThis.window
                .paint_path(
                  b.fillPath,
                  withAlpha(colorForPhase(b.phase), b.phase === "thinking" ? "1f" : "2d"),
                )
                .absolute()
                .inset_0()
            : null,
        )
        .filter(Boolean),
    )
    .children(
      phaseBatches
        .map((b) =>
          b.edgePath
            ? globalThis.window
                .paint_path(b.edgePath, withAlpha(colorForPhase(b.phase), "98"))
                .absolute()
                .inset_0()
            : null,
        )
        .filter(Boolean),
    )
    .children(
      phaseBatches
        .map((b) =>
          b.capPath
            ? globalThis.window
                .paint_path(b.capPath, withAlpha(colorForPhase(b.phase), "f4"))
                .absolute()
                .inset_0()
            : null,
        )
        .filter(Boolean),
    )
    .when(trace.hasSignal, (el) => {
      const probeBreath =
        (isWorking || isAlert) && motion.ambient
          ? { from: 0.45, to: 1.0, period: 950, easing: "ease-in-out" }
          : null;
      return el.child(
        div()
          .absolute()
          .right(3)
          .top(dotTop)
          .w(7)
          .h(7)
          .flex()
          .items_center()
          .justify_center()
          .child(
            div()
              .absolute()
              .w(7)
              .h(7)
              .rounded_full()
              .bg(withAlpha(lastCol, "38"))
              .when(Boolean(probeBreath), (h) => h.loop("opacity", probeBreath)),
          )
          .child(div().w(3).h(3).rounded_full().bg("#f8fafc")),
      );
    })
    .when(!trace.hasSignal, (el) => {
      const idleCol = pal?.cool || t.accent;
      return el.child(
        div()
          .absolute()
          .right(3)
          .bottom(5)
          .size(7)
          .flex()
          .items_center()
          .justify_center()
          .child(
            div()
              .absolute()
              .inset_0()
              .rounded_full()
              .bg(withAlpha(idleCol, "38")),
          )
          .child(div().size(2).rounded_full().bg(withAlpha(idleCol, "aa"))),
      );
    });
}

/**
 * Tiny 5-bar Main vs Sub mini histogram for Tier 3 Burn cell.
 */
function renderMiniCostHistogram({
  hasSubCostBar = false,
  mainCostPct = 0,
  subCostPct = 0,
  totalCostNum = 0,
  mainCol,
  subCol,
}) {
  const heights = [3, 5, 7, 5, 4];
  const hasAny = totalCostNum > 0;
  let subBars = 0;
  if (hasSubCostBar && subCostPct > 0) {
    subBars = Math.max(1, Math.min(4, Math.round((subCostPct / 100) * 5)));
  }
  const mainBars = hasAny ? 5 - subBars : 0;

  return h_flex()
    .flex_none()
    .items_end()
    .h(7)
    .gap(1)
    .children(
      heights.map((barH, idx) => {
        let col = "#ffffff18";
        if (hasAny) {
          col =
            idx < mainBars
              ? withAlpha(mainCol, mainCostPct >= 80 || !hasSubCostBar ? "cc" : "b0")
              : withAlpha(subCol, "cc");
        }
        return div().w(2).h(barH).bg(col);
      }),
    );
}

/**
 * PI-DECK // MECHA-CORE v3 — Monumental Mecha Core MFD (~284–296px tall)
 *
 * 3-Tier unified recessed obsidian optical chassis:
 *  - Tier 1 (h 188–192): Watermark reticle + enlarged 4-ring isotropic gyro
 *                        + flanked fighter-jet vertical calibrated HUD tapes
 *  - Tier 2 (h 64):      50%/50% full-width dual-channel flight black-box oscilloscope
 *                        (TX Speed Mountain + 3-Rail Cognitive Logic Analyzer)
 *  - Tier 3 (h 28):      Quad micro-instrument strip (Burn / TTFT Matrix / Tool Firepower / Turn & Chrono)
 *  + Bottom 2.5px tri-color phase spectrum prism rim.
 */
export function renderMonolithicFcsVisor({
  tel = null,
  pct,
  tokensText = "—",
  winText = "—",
  freeText = "",
  contextTooltip = "",
  statusLabel = null,
  color,
  compaction = null,
  compactionBudget = null,
  budget = null,
  costRollup = null,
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
  onOpenCostLedger = null,
  onCompact = null,
  deck = null,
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
  turns = null,
  turnStartedAt = null,
  sessionStartedAt = null,
  now = Date.now(),
  isWorking = false,
  tacticalAlert = null,
  visorWidth = 260,
  t,
  pal: palProp = null,
  mp = null,
}) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const pal = palProp ?? deckPalette(t);
  const motion = mp ?? motionPolicy("full");
  const safeVisorW =
    typeof visorWidth === "number" && Number.isFinite(visorWidth) && visorWidth > 80
      ? visorWidth
      : 260;
  const isNarrow = safeVisorW < 236;
  const tier1H = isNarrow ? 196 : 212;
  const tier2H = 76;
  const tier2WaveH = tier2H - 30;
  const tier3H = isNarrow ? 44 : 46;
  const tapeW = isNarrow ? 25 : 29;
  const tapeClearPx = tapeW + 3;
  const bucketW = Math.round(safeVisorW / 8) * 8;

  const resolvedTel =
    tel ??
    (typeof deck?.currentTelemetry === "function"
      ? deck.currentTelemetry()
      : deck?.targetId && deck?.telemetryMap
        ? deck.telemetryMap[deck.targetId] ?? null
        : null);
  const resolvedCockpit = cockpit ?? resolvedTel?.cockpit ?? null;
  const resolvedBudget = compactionBudget ?? budget ?? null;
  const resolvedCompaction = compaction ?? resolvedCockpit?.compaction ?? null;

  const resolvedCostNum =
    typeof totalCostNum === "number" && Number.isFinite(totalCostNum) && totalCostNum > 0
      ? totalCostNum
      : typeof costRollup?.totalCost === "number" && Number.isFinite(costRollup.totalCost) && costRollup.totalCost > 0
        ? costRollup.totalCost
        : typeof totalCostText === "string"
          ? parseFloat(totalCostText.replace(/[^0-9.]/g, "")) || 0
          : 0;
  const resolvedTurns =
    typeof turns === "number" && Number.isFinite(turns)
      ? turns
      : typeof resolvedTel?.turns === "number" && Number.isFinite(resolvedTel.turns)
        ? resolvedTel.turns
        : null;
  const resolvedTurnStart =
    typeof turnStartedAt === "number" && Number.isFinite(turnStartedAt)
      ? turnStartedAt
      : typeof resolvedCockpit?.turnStartedAt === "number" &&
          Number.isFinite(resolvedCockpit.turnStartedAt)
        ? resolvedCockpit.turnStartedAt
        : null;
  const resolvedSessionStart =
    typeof sessionStartedAt === "number" && Number.isFinite(sessionStartedAt)
      ? sessionStartedAt
      : typeof resolvedTel?.startedAt === "number" && Number.isFinite(resolvedTel.startedAt)
        ? resolvedTel.startedAt
        : null;

  const openLedgerFn =
    typeof onOpenLedger === "function"
      ? onOpenLedger
      : typeof onOpenCostLedger === "function"
        ? onOpenCostLedger
        : typeof deck?.openLedgerModal === "function"
          ? () => deck.openLedgerModal()
          : null;

  const compactActionFn =
    typeof onCompact === "function"
      ? (_e, cx) => onCompact(cx)
      : typeof deck?.sendBridgeCommand === "function" && deck?.targetId
        ? (_e, cx) =>
            deck.sendBridgeCommand(deck.targetId, { type: "compact" }, cx, "Compact failed")
        : null;

  // ── 1. Reactor & Compaction Budget ────────────────────────────────────────
  const effectivePct =
    typeof pct === "number" && Number.isFinite(pct)
      ? pct
      : typeof resolvedTel?.context?.percent === "number" &&
          Number.isFinite(resolvedTel.context.percent)
        ? resolvedTel.context.percent
        : null;
  const hasPct = typeof effectivePct === "number" && Number.isFinite(effectivePct);
  const clampedPct = hasPct ? Math.max(0, Math.min(100, effectivePct)) : 0;
  const hasValue = hasPct && clampedPct > 0;
  const isCompactionDisabled = resolvedBudget?.compactionEnabled === false;
  const effectiveGatePct =
    resolvedBudget?.hasCustomGate &&
    typeof resolvedBudget.compactAtPct === "number" &&
    Number.isFinite(resolvedBudget.compactAtPct)
      ? resolvedBudget.compactAtPct
      : null;
  const gatePct = effectiveGatePct !== null && effectiveGatePct > 0 ? effectiveGatePct : 50;
  const gateTag =
    resolvedBudget?.hasCustomGate && resolvedBudget.compactAtPct !== null
      ? `CMP ${Math.round(resolvedBudget.compactAtPct)}%`
      : null;
  const isOverGate = Boolean(resolvedBudget?.hasCustomGate && resolvedBudget?.isOverGate);

  const isCompactActive = Boolean(resolvedCompaction?.active);
  const recentlyCompacted =
    !isCompactActive &&
    typeof resolvedCompaction?.lastCompactedAt === "number" &&
    Number.isFinite(resolvedCompaction.lastCompactedAt) &&
    now >= resolvedCompaction.lastCompactedAt &&
    now - resolvedCompaction.lastCompactedAt <= 2800;
  const isCompactState = isCompactActive || recentlyCompacted;

  const alertCol = t.blocked || t.ansi1 || "#e05252";
  const interceptCol = t.working || t.ansi3 || "#d99b52";
  const isInterceptAlert = tacticalAlert === "intercept";
  const isOverdriveAlert = tacticalAlert === "overdrive";
  const tacticalAccentCol = isOverdriveAlert
    ? alertCol
    : isInterceptAlert
      ? interceptCol
      : null;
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

  const activeColor = isCompactActive ? t.working : color || pal.cool;
  const cockpitPhase = String(resolvedCockpit?.phase || "").toLowerCase();
  const isBlocked = Boolean(resolvedCockpit?.pendingAsk || cockpitPhase === "blocked");
  const isPhaseLocked = Boolean(isWorking || isBlocked || isCompactActive);
  const phaseChromaticCol = !isPhaseLocked
    ? "#cbd5e1"
    : isBlocked
      ? alertCol
      : isCompactActive
        ? "#e2e8f0"
        : cockpitPhase === "thinking"
          ? t.accent || "#e35d3c"
          : cockpitPhase === "tool"
            ? pal.cool || t.ansi6 || "#6cc4d4"
            : cockpitPhase === "streaming"
              ? t.working || t.ansi3 || "#d99b52"
              : activeColor;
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
    Boolean(resolvedBudget?.hasCustomGate) &&
    !isOverGate &&
    resolvedBudget.toCompactTokens !== null &&
    resolvedBudget.toCompactTokens !== undefined;
  const fuelLabel = hasCustomToCompact ? "TO CMP" : isOverGate ? "OVER" : "FREE";
  const fuelValText = hasCustomToCompact
    ? formatCompactTokens(resolvedBudget.toCompactTokens)
    : isOverGate
      ? `+${formatCompactTokens(resolvedBudget.spilloverTokens ?? 0)}`
      : freeBadgeLabel || freeText || "—";
  const fuelColor = isOverGate ? alertCol : headroomColor;
  const headroomFillPct = hasCustomToCompact
    ? typeof resolvedBudget.toCompactPct === "number" &&
      Number.isFinite(resolvedBudget.toCompactPct)
      ? Math.max(0, Math.min(100, resolvedBudget.toCompactPct))
      : resolvedBudget.compactAtTokens > 0
        ? Math.max(
            0,
            Math.min(
              100,
              (resolvedBudget.toCompactTokens / resolvedBudget.compactAtTokens) * 100,
            ),
          )
        : null
    : isOverGate
      ? 0
      : hasPct
        ? Math.max(0, Math.min(100, 100 - clampedPct))
        : null;

  const pctKey = hasPct ? Math.round(clampedPct * 10) : "null";
  const gateKey = effectiveGatePct != null ? Math.round(effectiveGatePct * 10) : "none";
  const headroomKey = headroomFillPct != null ? Math.round(headroomFillPct * 10) : "none";
  const geoKey = `gyroGeo|${pctKey}|${gateKey}|${headroomKey}|${bucketW}|${tier1H}|${tapeClearPx}`;
  const gyroGeo = getCachedGyroEntry(geoKey, () =>
    buildMonumentalGyroGeometry({
      pct: hasPct ? clampedPct : null,
      compactAtPct: effectiveGatePct,
      toCompactPct: headroomFillPct,
      visorWidth: bucketW,
      tier1H,
      tapeClearPx,
    }),
  );
  const staticPaths = canPaint
    ? buildMonumentalGyroStaticPaths({
        compactAtPct: effectiveGatePct,
        visorWidth: bucketW,
        tier1H,
        tapeClearPx,
      })
    : null;
  const opticalFieldPaths = canPaint
    ? buildOpticalFieldStaticPaths({
        visorWidth: bucketW,
        tier1H,
        tapeW,
        outerR: gyroGeo.outerR,
        compassR: gyroGeo.compassR,
        cy: gyroGeo.cy,
      })
    : null;

  let nominalBg = isCompactActive ? t.working : t.accent;
  if (!isCompactActive && canPaint && Background?.linear_gradient) {
    nominalBg = getCachedLinearGradient(135, t.accent, pal.cool, "oklab");
  }

  const needlePaths =
    canPaint && hasValue && gyroGeo.needle
      ? getCachedGyroEntry(`gyroNeedle|${geoKey}`, () => ({
          glow: buildStrokePath(gyroGeo.needle.pts, 5.0, false),
          core: buildStrokePath(gyroGeo.needle.pts, 1.9, false),
        }))
      : null;
  const needleGlowPath = needlePaths?.glow || null;
  const needleCorePath = needlePaths?.core || null;

  const isAwake = Boolean(isWorking || isCritTone);
  const auxDividerCol = isAwake ? "#ffffff10" : "#ffffff0c";
  const auxBorderCol = isAwake ? "#ffffff12" : "#ffffff0e";

  const tickTint = (pctVal) => {
    if (pctVal === 75 || pctVal === 100) return withAlpha(alertCol, isAwake ? "dc" : "ba");
    if (pctVal === 50) return withAlpha("#abb2bf", isAwake ? "cc" : "aa");
    return withAlpha(t.muted, isAwake ? "72" : "5c");
  };

  const heroPctParts = formatContextHeroPctParts(hasPct ? clampedPct : null);
  const cornerCol = tacticalAccentCol
    ? withAlpha(tacticalAccentCol, isOverdriveAlert ? "e6" : "d8")
    : withAlpha(isPhaseLocked ? phaseChromaticCol : activeColor, isWorking ? "b8" : "48");
  const isAlertWave = Boolean(
    isBlocked ||
      isCompactActive ||
      freshness?.stale,
  );
  const clawCol = isCompactActive
    ? "#e2e8f0"
    : isCompactState
      ? t.working
      : isCritTone || isBlocked
        ? alertCol
        : isPhaseLocked
          ? phaseChromaticCol
          : pal.steel;

  // ── 2. Series, Tapes & Quad Micro-Instrument Data ─────────────────────────
  const resolvedToolCalls =
    typeof toolCalls === "number" && Number.isFinite(toolCalls)
      ? toolCalls
      : typeof resolvedCockpit?.toolCalls === "number"
        ? resolvedCockpit.toolCalls
        : 0;
  const resolvedToolErrors =
    typeof toolErrors === "number" && Number.isFinite(toolErrors)
      ? toolErrors
      : typeof resolvedCockpit?.toolErrors === "number"
        ? resolvedCockpit.toolErrors
        : 0;
  const activeTool = resolvedCockpit?.activeTool ?? null;
  const activeToolsList = Array.isArray(resolvedCockpit?.activeTools)
    ? resolvedCockpit.activeTools
    : activeTool
      ? [activeTool]
      : [];

  const ttftCells = computeTtftHealthCells(ttftMs, 6);
  const ttftCellColor =
    ttftCells.tone === "warn"
      ? t.working
      : ttftCells.tone === "steel"
        ? pal.steel
        : pal.cool;
  const ttftBareText = formatCompactTtft(ttftMs);

  const thrptDenom = Math.max(peakSpeedVal ?? 0, speedActive ? speedVal ?? 0 : 0, 80);
  const thrptBarPct =
    speedActive && speedVal > 0
      ? Math.max(6, Math.min(100, (speedVal / thrptDenom) * 100))
      : peakSpeedVal !== null && peakSpeedVal > 0
        ? Math.max(6, Math.min(100, (peakSpeedVal / thrptDenom) * 100))
        : 0;
  const thrptPeakPinPct =
    peakSpeedVal !== null && peakSpeedVal > 0
      ? Math.max(6, Math.min(100, (peakSpeedVal / thrptDenom) * 100))
      : null;
  const leftTapeReadout = speedActive
    ? formatBareRate(speedVal)
    : peakSpeedVal !== null && peakSpeedVal > 0
      ? formatBareRate(peakSpeedVal)
      : "—";
  const rightTapeReadout =
    cachePct !== null && Number.isFinite(cachePct)
      ? `${Math.round(cachePct)}%`
      : "—";
  const effectiveCacheFill =
    typeof cacheFill === "number" && Number.isFinite(cacheFill) && cacheFill > 0
      ? Math.max(0, Math.min(100, cacheFill))
      : cachePct !== null && Number.isFinite(cachePct)
        ? Math.max(0, Math.min(100, cachePct))
        : 0;

  const hasLegacySignal = Boolean(osc?.hasSignal);
  const rawSpeedHistory =
    resolvedCockpit &&
    Array.isArray(resolvedCockpit.speedHistory) &&
    resolvedCockpit.speedHistory.length > 0
      ? resolvedCockpit.speedHistory
      : hasLegacySignal && Array.isArray(osc?.normalized)
        ? osc.normalized.map((v) => v * (osc?.peak ?? 1))
        : [];
  const txRateSeries = buildWingTxRateSeries(
    rawSpeedHistory,
    speedLive ? speedVal : null,
    peakSpeedVal,
    32,
  );
  const oscBareRate = speedActive
    ? `${formatBareRate(speedVal)}/s`
    : peakSpeedVal !== null && peakSpeedVal > 0
      ? `${formatBareRate(peakSpeedVal)}/s`
      : "—";

  const phaseLogicTrace = buildWingPhaseLogicTrace(
    resolvedCockpit?.phaseHistory,
    resolvedCockpit?.phase || (isWorking ? "streaming" : "idle"),
    activeTool?.name || null,
    now,
    24,
  );

  const turnLabel =
    resolvedTurns !== null
      ? `T${String(Math.max(0, Math.floor(resolvedTurns))).padStart(2, "0")}`
      : "T—";
  const liveTurnElapsedMs =
    isWorking && resolvedTurnStart !== null && now >= resolvedTurnStart
      ? now - resolvedTurnStart
      : null;
  const liveTurnElapsedText =
    liveTurnElapsedMs !== null ? formatCompactDuration(liveTurnElapsedMs) : null;
  const sessionAgeText =
    resolvedSessionStart !== null && now >= resolvedSessionStart
      ? formatCompactDuration(now - resolvedSessionStart)
      : null;

  const segColor = (key) => {
    if (key === "thinking") return t.accent;
    if (key === "tool") return pal.cool;
    return t.working;
  };

  // Hero readout sizing (42px–44px monumental target on md/lg)
  const heroIs3Digit = heroPctParts.intText.length >= 3;
  const heroFontSize = heroIs3Digit
    ? isNarrow
      ? 26
      : gyroGeo.sizeTier === "lg"
        ? 34
        : 31
    : isNarrow
      ? 36
      : gyroGeo.sizeTier === "lg"
        ? 44
        : 42;
  const heroTopOffset = Math.round(gyroGeo.cy - heroFontSize * 0.56);
  const coreHitR = Math.round(gyroGeo.outerR);

  // ── 3. Floating Optical Lenses (HoverCard contents, lazy-on-hover) ────────
  const wrapLazyLens = ({
    id,
    trigger,
    buildContent,
    anchor = "top_left",
    openDelay = 120,
    closeDelay = 220,
  }) =>
    wrapLazyHoverLens({
      owner: deck,
      stateKey: "_activeHoverLensId",
      id,
      trigger,
      buildContent,
      anchor,
      openDelay,
      closeDelay,
    });

  const buildCtxLens = () => {
    const ctxToneCol = isCritTone ? alertCol : isElevTone ? t.working : pal.cool;
    return renderOpticalLensShell({
    width: 280,
    accentCol: ctxToneCol,
    eyebrow: "CONTEXT // COMPACTION",
    title: hasPct ? `${heroPctParts.intText}${heroPctParts.decText}% UTILIZED` : "STANDBY",
    badge: resolvedStatus,
    t,
    pal,
    body: [
      div()
        .w_full()
        .h(4)
        .bg("#ffffff10")
        .overflow_hidden()
        .when(hasPct && clampedPct > 0, (b) =>
          b.child(div().h_full().w(`${Math.max(2, clampedPct).toFixed(1)}%`).bg(ctxToneCol)),
        ),
      v_flex()
        .w_full()
        .gap(3.5)
        .child(renderLensMetricRow("TOKENS", `${tokensText} / ${winText}`, pal.ink))
        .child(
          renderLensMetricRow(
            "CMP GATE",
            isCompactionDisabled ? "DISABLED" : gateTag || "AUTO",
            isCompactionDisabled ? t.dim : t.working,
          ),
        )
        .child(renderLensMetricRow(fuelLabel, fuelValText, fuelColor))
        .when(Boolean(freshness?.stale && freshness?.label), (el) =>
          el.child(renderLensMetricRow("FRESHNESS", `STALE ${freshness.label}`, t.ansi3)),
        ),
      contextTooltip
        ? div()
            .w_full()
            .text_size(8.5)
            .line_height(1.25)
            .text_color("#7d8592")
            .child(String(contextTooltip))
        : null,
    ],
    footer: compactActionFn
      ? renderLensActionButton({
          id: "deck-lens-btn-compact",
          label: "COMPACT",
          accentCol: t.working,
          primary: isCritTone || isOverGate,
          onClick: compactActionFn,
          t,
          pal,
        })
      : null,
    });
  };

  const buildThrptLens = () => renderOpticalLensShell({
    width: 272,
    accentCol: speedLive ? t.working : pal.steel,
    eyebrow: "TX // THROUGHPUT",
    title: speedActive
      ? formatTokPerSec(speedVal)
      : peakSpeedVal !== null
        ? `PK ${formatTokPerSec(peakSpeedVal)}`
        : "STANDBY",
    badge: speedLive ? "LIVE" : speedActive ? "LAST" : "IDLE",
    t,
    pal,
    body: [
      div()
        .w_full()
        .h(3.5)
        .bg("#ffffff10")
        .overflow_hidden()
        .when(thrptBarPct > 0, (b) =>
          b.child(
            div()
              .h_full()
              .w(`${thrptBarPct.toFixed(0)}%`)
              .bg(speedLive ? t.working : pal.steel),
          ),
        ),
      v_flex()
        .w_full()
        .gap(3.5)
        .child(
          renderLensMetricRow(
            "RATE",
            speedActive
              ? `${speedParts.num} ${speedParts.unit}`
              : idlePeakParts
                ? `${idlePeakParts.num} tok/s (PK)`
                : "0.0 tok/s",
            speedLive ? t.working : pal.ink,
          ),
        )
        .child(
          renderLensMetricRow(
            "PEAK",
            peakSpeedVal !== null ? formatTokPerSec(peakSpeedVal) : "—",
            "#c4bfb5",
          ),
        )
        .child(
          renderLensMetricRow(
            "TTFT",
            ttftMs !== null ? `${ttftParts.num}${ttftParts.unit ? ` ${ttftParts.unit}` : ""}` : "—",
            ttftMs !== null && ttftMs > 5000 ? t.working : pal.cool,
          ),
        )
        .child(
          renderLensMetricRow(
            "SAMPLES / OPS",
            `${txRateSeries.pointCount}s · ${resolvedToolCalls}T${resolvedToolErrors > 0 ? ` · ${resolvedToolErrors}E` : ""}`,
            resolvedToolErrors > 0 ? t.blocked : "#9aa1ae",
          ),
        ),
    ],
  });

  const latestPhaseLabel = String(phaseLogicTrace?.latestPhase || "idle").toUpperCase();
  const buildPhaseLens = () => {
    const recentPhaseSegs = Array.isArray(phaseLogicTrace?.segments)
      ? phaseLogicTrace.segments.slice(-6)
      : [];
    return renderOpticalLensShell({
    width: 280,
    accentCol:
      latestPhaseLabel === "BLOCKED"
        ? t.blocked
        : latestPhaseLabel === "STREAMING"
          ? t.working
          : latestPhaseLabel === "TOOL"
            ? pal.cool
            : t.accent,
    eyebrow: "PHASE // SPECTRUM",
    title: latestPhaseLabel,
    badge: phaseSpectrum?.hasData ? `${phaseSpectrum.segments.length} ACTIVE` : "IDLE",
    t,
    pal,
    body: [
      phaseSpectrum?.hasData &&
      Array.isArray(phaseSpectrum.segments) &&
      phaseSpectrum.segments.length > 0
        ? v_flex()
            .w_full()
            .gap(4)
            .child(
              h_flex()
                .w_full()
                .h(6)
                .gap(1)
                .bg("#ffffff0c")
                .overflow_hidden()
                .children(
                  phaseSpectrum.segments.map((seg) =>
                    div().h_full().w(`${seg.pct}%`).bg(segColor(seg.key)),
                  ),
                ),
            )
            .child(
              h_flex()
                .w_full()
                .items_center()
                .gap(8)
                .flex_wrap()
                .children(
                  phaseSpectrum.segments.map((seg) =>
                    h_flex()
                      .items_center()
                      .gap(3)
                      .child(div().size(4).bg(segColor(seg.key)))
                      .child(
                        div()
                          .font_family(monoFont())
                          .text_size(8.5)
                          .font_bold()
                          .text_color("#d8d5ce")
                          .child(`${seg.label} ${Math.round(seg.pct)}%`),
                      )
                      .child(
                        div()
                          .font_family(monoFont())
                          .text_size(8)
                          .text_color("#767e8c")
                          .child(seg.durLabel),
                      ),
                  ),
                ),
            )
        : div()
            .text_size(8.5)
            .text_color("#767e8c")
            .child("No phase distribution recorded yet."),
      recentPhaseSegs.length > 0
        ? v_flex()
            .w_full()
            .gap(2.5)
            .pt(2)
            .border_t(1)
            .border_color("#ffffff10")
            .child(
              div()
                .font_family(monoFont())
                .text_size(7.5)
                .font_bold()
                .text_color("#68707d")
                .child("RECENT SEQUENCE"),
            )
            .child(
              h_flex()
                .w_full()
                .gap(2.5)
                .flex_wrap()
                .children(
                  recentPhaseSegs.map((seg) => {
                    const sc =
                      seg.phase === "blocked"
                        ? t.blocked
                        : seg.phase === "streaming"
                          ? t.working
                          : seg.phase === "tool"
                            ? pal.cool
                            : seg.phase === "thinking"
                              ? t.accent
                              : "#68707d";
                    return div()
                      .px(3.5)
                      .py(1)
                      .bg(withAlpha(sc, "20"))
                      .border_1()
                      .border_color(withAlpha(sc, "55"))
                      .font_family(monoFont())
                      .text_size(7.5)
                      .font_bold()
                      .text_color(sc)
                      .child(seg.label || String(seg.phase || "").toUpperCase());
                  }),
                ),
            )
        : null,
    ],
    });
  };

  const costShortDisplay =
    totalCostText && costInt !== "—" ? `${costInt}${costDec}` : "$0.00";
  const buildBurnLens = () => {
    const costDisplayText = totalCostText ? `${costInt}${costDec}` : "$0.00";
    return renderOpticalLensShell({
    width: 268,
    accentCol: t.accent,
    eyebrow: "COST // SESSION BURN",
    title: costDisplayText,
    badge: ledger24hText ? `24H ${ledger24hText}` : undefined,
    t,
    pal,
    body: [
      hasSubCostBar
        ? v_flex()
            .w_full()
            .gap(3.5)
            .child(
              h_flex()
                .w_full()
                .h(5)
                .gap(1)
                .bg("#ffffff10")
                .overflow_hidden()
                .when(mainCostPct > 0, (b) =>
                  b.child(
                    div()
                      .h_full()
                      .w(`${Math.max(4, mainCostPct).toFixed(0)}%`)
                      .bg(t.accent),
                  ),
                )
                .when(subCostPct > 0, (b) =>
                  b.child(
                    div()
                      .h_full()
                      .w(`${Math.max(4, subCostPct).toFixed(0)}%`)
                      .bg(pal.cool),
                  ),
                ),
            )
            .child(renderLensMetricRow("MAIN SHARE", `${Math.round(mainCostPct)}%`, t.accent))
            .child(
              renderLensMetricRow(
                "SUB / WORKERS",
                `${Math.round(subCostPct)}%${subCostText ? ` · ${subCostText}` : ""}`,
                pal.cool,
              ),
            )
        : renderLensMetricRow("TOTAL", costDisplayText, pal.ink),
      ledger24hText ? renderLensMetricRow("24H LEDGER", ledger24hText, "#c4bfb5") : null,
      costTooltip
        ? div()
            .w_full()
            .text_size(8.5)
            .line_height(1.25)
            .text_color("#7d8592")
            .child(String(costTooltip))
        : null,
    ],
    footer: openLedgerFn
      ? renderLensActionButton({
          id: "deck-lens-btn-ledger",
          label: "OPEN LEDGER ▸",
          accentCol: t.accent,
          primary: true,
          onClick: () => openLedgerFn(),
          t,
          pal,
        })
      : null,
    });
  };

  const buildCacheLens = () => {
    const cacheDisplayText = cachePct !== null ? `${cacheParts.num}${cacheParts.unit}` : "--%";
    return renderOpticalLensShell({
    width: 264,
    accentCol: cacheBarCol || pal.cool,
    eyebrow: "CACHE // LATENCY",
    title: cacheDisplayText,
    badge: ttftMs !== null ? `${ttftParts.num}${ttftParts.unit ? ` ${ttftParts.unit}` : ""}` : "TTFT —",
    t,
    pal,
    body: [
      div()
        .w_full()
        .h(4)
        .bg("#ffffff10")
        .overflow_hidden()
        .when(effectiveCacheFill > 0, (b) =>
          b.child(
            div()
              .h_full()
              .w(`${Math.max(2, Math.min(100, effectiveCacheFill)).toFixed(0)}%`)
              .bg(cacheBarCol || pal.cool),
          ),
        ),
      v_flex()
        .w_full()
        .gap(3.5)
        .child(renderLensMetricRow("HIT RATE", cacheDisplayText, cacheBarCol || pal.ink))
        .when(Boolean(cacheSub), (el) =>
          el.child(renderLensMetricRow("SESSION AVG", String(cacheSub), "#c4bfb5")),
        )
        .child(
          h_flex()
            .w_full()
            .items_center()
            .justify_between()
            .gap(8)
            .child(
              div()
                .font_family(monoFont())
                .text_size(8.5)
                .font_semibold()
                .text_color("#767e8c")
                .child("TTFT HEALTH"),
            )
            .child(
              div()
                .w(44)
                .flex_none()
                .child(
                  renderDiscretePipBar({
                    filled: ttftCells.litCount,
                    total: ttftCells.count,
                    activeCol: ttftCellColor,
                    emptyCol: "#ffffff12",
                    height: 6,
                    gap: 2,
                  }),
                ),
            ),
        )
        .child(
          renderLensMetricRow(
            "TTFT",
            ttftMs !== null ? `${ttftParts.num}${ttftParts.unit ? ` ${ttftParts.unit}` : ""}` : "—",
            ttftCellColor,
          ),
        ),
      cacheTooltip
        ? div()
            .w_full()
            .text_size(8.5)
            .line_height(1.25)
            .text_color("#7d8592")
            .child(String(cacheTooltip))
        : null,
    ],
    });
  };

  const buildToolLens = () => {
    const errorRatePct =
      resolvedToolCalls > 0
        ? Math.round((resolvedToolErrors / resolvedToolCalls) * 100)
        : 0;
    return renderOpticalLensShell({
    width: 264,
    accentCol: resolvedToolErrors > 0 ? alertCol : pal.cool,
    eyebrow: "TOOLS // FIREPOWER",
    title: `${resolvedToolCalls} CALLS`,
    badge:
      resolvedToolErrors > 0
        ? `${resolvedToolErrors} ERR`
        : activeToolsList.length > 0
          ? `${activeToolsList.length} LIVE`
          : "NOMINAL",
    t,
    pal,
    body: [
      v_flex()
        .w_full()
        .gap(3.5)
        .child(renderLensMetricRow("TOTAL CALLS", String(resolvedToolCalls), pal.ink))
        .child(
          renderLensMetricRow(
            "ERRORS",
            resolvedToolErrors > 0 ? `${resolvedToolErrors} (${errorRatePct}%)` : "0 (0%)",
            resolvedToolErrors > 0 ? alertCol : pal.cool,
          ),
        )
        .child(
          renderLensMetricRow(
            "CONCURRENCY",
            activeToolsList.length > 0 ? `${activeToolsList.length} ACTIVE` : "IDLE",
            activeToolsList.length > 0 ? t.working : "#767e8c",
          ),
        )
        .when(Boolean(activeTool?.name), (el) =>
          el.child(
            renderLensMetricRow(
              "ACTIVE TOOL",
              activeTool.target
                ? `${activeTool.name} · ${activeTool.target}`
                : String(activeTool.name),
              t.working,
            ),
          ),
        ),
    ],
    });
  };

  const buildTurnLens = () => {
    const freshnessStateLabel = freshness?.stale
      ? `STALE ${freshness.label || ""}`.trim()
      : freshness?.label
        ? `LIVE · ${freshness.label}`
        : isWorking
          ? "ACTIVE"
          : "READY";
    return renderOpticalLensShell({
    width: 256,
    accentCol: freshness?.stale ? t.ansi3 : isWorking ? t.accent : pal.steel,
    eyebrow: "CHRONO // FRESHNESS",
    title: resolvedTurns !== null ? `TURN ${String(resolvedTurns).padStart(2, "0")}` : "TURN —",
    badge: freshness?.stale ? "STALE" : isWorking ? "RUN" : "IDLE",
    t,
    pal,
    body: [
      v_flex()
        .w_full()
        .gap(3.5)
        .child(renderLensMetricRow("TURN COUNT", turnLabel, pal.ink))
        .child(
          renderLensMetricRow(
            "ELAPSED",
            liveTurnElapsedText ?? "—",
            isWorking && liveTurnElapsedText ? t.accent : "#767e8c",
          ),
        )
        .when(Boolean(sessionAgeText), (el) =>
          el.child(renderLensMetricRow("SESSION AGE", sessionAgeText, "#c4bfb5")),
        )
        .child(
          renderLensMetricRow(
            "FRESHNESS",
            freshnessStateLabel,
            freshness?.stale ? t.ansi3 : pal.cool,
          ),
        ),
    ],
    });
  };

  // ── 4. Assemble 3-Tier Monumental Mecha Core MFD ──────────────────────────

  return renderRecessedGlass({
    id: "deck-monolithic-visor",
    bg: MONOLITH_SURFACE.glassBg,
    borderCol: tacticalAccentCol
      ? withAlpha(tacticalAccentCol, isOverdriveAlert ? "a8" : "94")
      : isAlertWave
        ? withAlpha(alertCol, "66")
        : isPhaseLocked
          ? withAlpha(phaseChromaticCol, "4a")
          : MONOLITH_SURFACE.glassBorder,
    child: v_flex()
      .relative()
      .w_full()
      .overflow_hidden()
      // ═══ TIER 1 · Upper Monumental 4-Ring Gyro Core (`h 180–186`) ═════════
      .child(
        div()
          .relative()
          .w_full()
          .h(tier1H)
          .overflow_hidden()
          // Oversized wide-angle outer azimuth orbit SVG (naturally cropped top & bottom for optical sight depth)
          .child(
            (() => {
              const outerOrbitSize = Math.round(gyroGeo.outerR * 2.86);
              const outerOrbitSpin = standbySpinMs(motion, "outerOrbit", isWorking);
              return div()
                .absolute()
                .inset_0()
                .flex()
                .items_center()
                .justify_center()
                .opacity(isWorking ? 0.3 : 0.2)
                .child(
                  svg("mods/pi-deck/icons/gyro-outer-orbit.svg")
                    .size(outerOrbitSize)
                    .text_color(isPhaseLocked ? phaseChromaticCol : "#94a3b8")
                    .when(Boolean(outerOrbitSpin), (s) => s.spin(outerOrbitSpin)),
                );
            })(),
          )
          // Hairline Aerospace HUD Optical Field (0.75px L-brackets, '+' crosshairs, horizontal sightlines)
          .when(Boolean(canPaint && opticalFieldPaths), (el) => {
            const fieldCol = tacticalAccentCol
              ? withAlpha(tacticalAccentCol, isOverdriveAlert ? "66" : "58")
              : isAlertWave
                ? withAlpha(alertCol, "48")
                : isPhaseLocked
                  ? withAlpha(phaseChromaticCol, "38")
                  : "#ffffff20";
            const crossBreath = isAwake ? standbyBreathSpec(motion, "crosshairTick") : null;
            return el.child(
              div()
                .absolute()
                .inset_0()
                .children(
                  opticalFieldPaths.viewfinderPaths.map((p) =>
                    globalThis.window.paint_path(p, fieldCol).absolute().inset_0(),
                  ),
                )
                .children(
                  opticalFieldPaths.sightlinePaths.map((p) =>
                    globalThis.window
                      .paint_path(p, isAwake ? "#ffffff1a" : "#ffffff14")
                      .absolute()
                      .inset_0(),
                  ),
                )
                .when(Boolean(opticalFieldPaths.topWitnessPath), (sub) =>
                  sub.child(
                    globalThis.window
                      .paint_path(opticalFieldPaths.topWitnessPath, fieldCol)
                      .absolute()
                      .inset_0(),
                  ),
                )
                .when(Boolean(opticalFieldPaths.bottomBaselinePath), (sub) =>
                  sub.child(
                    globalThis.window
                      .paint_path(opticalFieldPaths.bottomBaselinePath, isAwake ? "#ffffff1c" : "#ffffff16")
                      .absolute()
                      .inset_0(),
                  ),
                )
                .child(
                  div()
                    .absolute()
                    .inset_0()
                    .opacity(isWorking ? 0.45 : 0.28)
                    .when(Boolean(crossBreath), (c) =>
                      c.loop("opacity", crossBreath),
                    )
                    .children(
                      opticalFieldPaths.crosshairPaths.map((p) =>
                        globalThis.window
                          .paint_path(p, isPhaseLocked ? phaseChromaticCol : "#cbd5e1")
                          .absolute()
                          .inset_0(),
                      ),
                    ),
                ),
            );
          })
          // Subtle 1px optical vernier scanline slowly sweeping the visor chamber (awake / alert only)
          .when(isAwake && Boolean(standbySweepSpec(motion, "scanline", 10, tier1H - 28)), (el) => {
            const scanSpec = standbySweepSpec(motion, "scanline", 10, tier1H - 28);
            const scanEdge = "#00000000";
            const scanPeak = isPhaseLocked
              ? withAlpha(phaseChromaticCol, "2c")
              : "#cbd5e11c";
            return el.child(
              h_flex()
                .id("deck-visor-scanline")
                .absolute()
                .left(tapeW + 8)
                .right(tapeW + 8)
                .top(scanSpec.from)
                .h(1)
                .loop("top", scanSpec)
                .child(
                  div()
                    .relative()
                    .flex_1()
                    .h_full()
                    .child(
                      canPaint && Background?.linear_gradient
                        ? renderGradientOverlay(90, scanEdge, scanPeak)
                        : div().size_full().bg(scanPeak),
                    ),
                )
                .child(
                  div()
                    .relative()
                    .flex_1()
                    .h_full()
                    .child(
                      canPaint && Background?.linear_gradient
                        ? renderGradientOverlay(90, scanPeak, scanEdge)
                        : div().size_full().bg(scanPeak),
                    ),
                ),
            );
          })
          // Subtle 6px corner registration ticks
          .child(
            div()
              .absolute()
              .top(0)
              .left(0)
              .size(6)
              .border_t(1)
              .border_l(1)
              .border_color(cornerCol),
          )
          .child(
            div()
              .absolute()
              .top(0)
              .right(0)
              .size(6)
              .border_t(1)
              .border_r(1)
              .border_color(cornerCol),
          )
          // Inner orbital tracking reticle SVG (22s dual-speed gyro nested inside core aperture)
          .child(
            (() => {
              const innerReticleSize = Math.round(gyroGeo.outerR * 1.44);
              const innerSpin = isAwake ? standbySpinMs(motion, "innerReticle", isWorking) : null;
              const reticleBreath = isWorking
                ? motion.ambient
                  ? { from: 0.14, to: 0.3, period: 2200, easing: "ease-in-out" }
                  : standbyBreathSpec(motion, "reticleBreath")
                : standbyBreathSpec(motion, "reticleBreath");
              return div()
                .absolute()
                .inset_0()
                .flex()
                .items_center()
                .justify_center()
                .pb(Math.max(0, Math.round((tier1H * 0.5 - gyroGeo.cy) * 2)))
                .opacity(isWorking ? 0.24 : 0.16)
                .when(Boolean(reticleBreath), (el) => el.loop("opacity", reticleBreath))
                .child(
                  svg("mods/pi-deck/icons/gyro-inner-reticle.svg")
                    .size(innerReticleSize)
                    .text_color(isPhaseLocked ? phaseChromaticCol : "#cbd5e1")
                    .when(Boolean(innerSpin), (s) => s.spin(innerSpin)),
                );
            })(),
          )
          // Centered Enlarged 4-Ring Isotropic Mecha Gyro Assembly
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
                  .when(Boolean(canPaint && staticPaths?.coreShieldPath), (el) =>
                    el.child(
                      globalThis.window
                        .paint_path(staticPaths.coreShieldPath, "#040507c8")
                        .absolute()
                        .inset_0(),
                    ),
                  )
                  .child(
                    (() => {
                      const idleGlowSpec = standbyBreathSpec(motion, "gyroGlow");
                      const activeGlowSpec =
                        (isWorking || isCompactState) && motion.ambient
                          ? {
                              from: isCompactState ? 0.2 : 0.18,
                              to: isCompactState ? 0.48 : 0.4,
                              period: isCompactState ? 1100 : 1900,
                              easing: "ease-in-out",
                            }
                          : idleGlowSpec;
                      return renderOpticalGlow(t, {
                        tone: isBlocked || isOverdriveAlert
                          ? "alert"
                          : isCompactActive || cockpitPhase === "tool" || isCompactState
                            ? "cool"
                            : isCritTone
                              ? "alert"
                              : "accent",
                        opacity: isPhaseLocked
                          ? 0.36
                          : activeGlowSpec
                            ? activeGlowSpec.to
                            : 0.14,
                        size: Math.round(gyroGeo.outerR * 2.05),
                        left: Math.round(gyroGeo.cx - gyroGeo.outerR * 1.025),
                        top: Math.round(gyroGeo.cy - gyroGeo.outerR * 1.025),
                        pulse: activeGlowSpec,
                      });
                    })(),
                  )
                  .when(Boolean(canPaint && staticPaths), (el) =>
                    el
                      // Ring 0: Delicate double-arc aviation compass bezel + 60-tooth ticks + fine cardinal notches (batched)
                      .when(Boolean(staticPaths.compassOuterPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(
                              staticPaths.compassOuterPath,
                              isPhaseLocked
                                ? withAlpha(phaseChromaticCol, "54")
                                : isCritTone
                                  ? withAlpha(alertCol, "44")
                                  : "#ffffff1a",
                            )
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.compassSubPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.compassSubPath, isAwake ? "#ffffff10" : "#ffffff0c")
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.compassMinorTickPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(
                              staticPaths.compassMinorTickPath,
                              withAlpha("#ffffff", isWorking ? "26" : isCritTone ? "22" : "13"),
                            )
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.compassMajorTickPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(
                              staticPaths.compassMajorTickPath,
                              withAlpha("#cbd5e1", isWorking ? "7a" : isCritTone ? "68" : "3a"),
                            )
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.lockClawFillPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(
                              staticPaths.lockClawFillPath,
                              withAlpha(clawCol, isWorking ? "70" : "2c"),
                            )
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.lockClawStrokePath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(
                              staticPaths.lockClawStrokePath,
                              withAlpha(clawCol, isWorking ? "c8" : "50"),
                            )
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.lockClawNotchPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(
                              staticPaths.lockClawNotchPath,
                              withAlpha(clawCol, isWorking ? "dc" : "60"),
                            )
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      // Ring 1: Interrupted ballistic compass bezel + inner lens ring
                      .when(Boolean(staticPaths.bezelArcPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.bezelArcPath, isAwake ? "#ffffff23" : "#ffffff1c")
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.innerLensPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.innerLensPath, isAwake ? "#ffffff10" : "#ffffff0c")
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      // Ring 2 sockets: 32 radial trapezoid armor power plates (batched into 2 paths)
                      .when(Boolean(staticPaths.segmentSocketFillPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.segmentSocketFillPath, "#14151ce0")
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.segmentSocketStrokePath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.segmentSocketStrokePath, isAwake ? "#ffffff14" : "#ffffff10")
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      // Ring 2 lit armor segments (batched & cached by geoKey + colorSig)
                      .children(
                        (() => {
                          const colorSig = `${isCompactActive ? 1 : 0}|${alertCol}|${t.working}|${typeof nominalBg === "string" ? nominalBg : `grad:${t.accent}:${pal.cool}`}`;
                          const cached = getCachedGyroEntry(
                            `gyroRing2|${geoKey}|${colorSig}`,
                            () => {
                              const fullByColor = new Map();
                              const partials = [];
                              for (const seg of gyroGeo.segments) {
                                if (!seg || !seg.lit || seg.fillRatio < 0.14) continue;
                                const segBg = isCompactActive
                                  ? t.working
                                  : seg.zone === "critical"
                                    ? alertCol
                                    : seg.zone === "elevated"
                                      ? t.working
                                      : nominalBg;
                                if (seg.fillRatio >= 0.99) {
                                  let arr = fullByColor.get(segBg);
                                  if (!arr) {
                                    arr = [];
                                    fullByColor.set(segBg, arr);
                                  }
                                  arr.push(seg.poly);
                                } else {
                                  const p = buildPolygonFill(seg.poly);
                                  if (p) {
                                    partials.push({
                                      path: p,
                                      bg: segBg,
                                      opacity: Math.max(0.4, seg.fillRatio),
                                    });
                                  }
                                }
                              }
                              const full = [];
                              for (const [color, polys] of fullByColor) {
                                const batched = buildBatchedPolygonFill(polys);
                                if (batched) full.push({ path: batched, bg: color });
                              }
                              return { full, partials };
                            },
                          );
                          const els = cached.full.map((item) =>
                            globalThis.window
                              .paint_path(item.path, item.bg)
                              .absolute()
                              .inset_0(),
                          );
                          for (const item of cached.partials) {
                            els.push(
                              globalThis.window
                                .paint_path(item.path, item.bg)
                                .absolute()
                                .inset_0()
                                .opacity(item.opacity),
                            );
                          }
                          return els;
                        })(),
                      )
                      // Ring 3 sockets: 12 concentric curved TO CMP depleting fuel plates (batched into 2 paths)
                      .when(Boolean(staticPaths.fuelSocketFillPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.fuelSocketFillPath, "#0d0f15e4")
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.fuelSocketStrokePath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(
                              staticPaths.fuelSocketStrokePath,
                              isOverGate ? withAlpha(alertCol, "2e") : "#ffffff11",
                            )
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      // Ring 3 lit & draining TO CMP fuel cells (batched & cached by geoKey + fuelColor)
                      .children(
                        (() => {
                          const cached = getCachedGyroEntry(
                            `gyroRing3|${geoKey}|${fuelColor}`,
                            () => {
                              const byColor = new Map();
                              for (const fs of gyroGeo.fuelSegments) {
                                if (!fs.full && !fs.partial) continue;
                                const poly = fs.full ? fs.trackPoly : fs.fillPoly;
                                if (!poly) continue;
                                let arr = byColor.get(fuelColor);
                                if (!arr) {
                                  arr = [];
                                  byColor.set(fuelColor, arr);
                                }
                                arr.push(poly);
                              }
                              const full = [];
                              for (const [color, polys] of byColor) {
                                const batched = buildBatchedPolygonFill(polys);
                                if (batched) full.push({ path: batched, color });
                              }
                              return { full };
                            },
                          );
                          return cached.full.map((item) =>
                            globalThis.window
                              .paint_path(item.path, item.color)
                              .absolute()
                              .inset_0()
                              .when(!hasPct, (p) => p.opacity(0.45)),
                          );
                        })(),
                      )
                      .when(Boolean(staticPaths.splitGatePath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.splitGatePath, withAlpha(pal.steel, "88"))
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.minorTickPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.minorTickPath, withAlpha(t.muted, isAwake ? "38" : "2e"))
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
                      .when(Boolean(staticPaths.compactionGatePath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.compactionGatePath, withAlpha(t.working, "f4"))
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(needleGlowPath), (sub) => {
                        const needleBreath =
                          isPhaseLocked && motion.ambient
                            ? { from: 0.45, to: 1.0, period: 1100, easing: "ease-in-out" }
                            : standbyBreathSpec(motion, "needleGlow");
                        return sub.child(
                          globalThis.window
                            .paint_path(
                              needleGlowPath,
                              withAlpha(
                                isPhaseLocked ? phaseChromaticCol : activeColor,
                                isPhaseLocked ? "88" : "78",
                              ),
                            )
                            .absolute()
                            .inset_0()
                            .when(Boolean(needleBreath), (g) => g.loop("opacity", needleBreath)),
                        );
                      })
                      .when(Boolean(needleCorePath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(
                              needleCorePath,
                              isPhaseLocked ? phaseChromaticCol : "#ffffff",
                            )
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      // Sapphire curved glass optical specular & inner reflection arcs (cached)
                      .when(Boolean(staticPaths.glassGlintTopPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.glassGlintTopPath, isAwake ? "#ffffff1a" : "#ffffff12")
                            .absolute()
                            .inset_0(),
                        ),
                      )
                      .when(Boolean(staticPaths.glassGlintBottomPath), (sub) =>
                        sub.child(
                          globalThis.window
                            .paint_path(staticPaths.glassGlintBottomPath, isAwake ? "#ffffff0c" : "#ffffff08")
                            .absolute()
                            .inset_0(),
                        ),
                      ),
                  )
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
                  .child(
                    div()
                      .absolute()
                      .inset_0()
                      .flex()
                      .items_center()
                      .justify_center()
                      .child(renderRegistrationMark("#ffffff14", 8)),
                  )
                  // Monumental Center Readout (42px–44px) — alert badge ONLY on compacting / stale
                  .child(
                    v_flex()
                      .absolute()
                      .left(0)
                      .right(0)
                      .top(heroTopOffset)
                      .items_center()
                      .gap(3)
                      .child(
                        h_flex()
                          .items_end()
                          .gap(0)
                          .child(
                            renderCrispText({
                              text: heroPctParts.intText,
                              font: displayFont(),
                              size: heroFontSize,
                              weight: 800,
                              lineHeight: 0.9,
                              color: heroPctColor,
                            }),
                          )
                          .when(Boolean(heroPctParts.decText), (el) =>
                            el.child(
                              div()
                                .mb(2.5)
                                .font_family(monoFont())
                                .text_size(isNarrow ? 10.5 : 12.5)
                                .line_height(1.0)
                                .font_bold()
                                .text_color(withAlpha(heroPctColor, "99"))
                                .child(heroPctParts.decText),
                            ),
                          )
                          .when(Boolean(heroPctParts.unitText), (el) =>
                            el.child(
                              div()
                                .mb(3)
                                .ml(0.5)
                                .font_family(monoFont())
                                .text_size(isNarrow ? 8.5 : 9)
                                .line_height(1.0)
                                .font_bold()
                                .text_color(withAlpha("#94a3b8", "78"))
                                .child(heroPctParts.unitText),
                            ),
                          ),
                      )
                      .when(isCompactActive, (el) =>
                        el.child(
                          div()
                            .px(4)
                            .py(0.5)
                            .bg(withAlpha(t.working, "28"))
                            .border_1()
                            .border_color(withAlpha(t.working, "88"))
                            .font_family(monoFont())
                            .text_size(7)
                            .font_bold()
                            .text_color(t.working)
                            .when(motion.ambient, (b) =>
                              b.loop("opacity", {
                                from: 0.4,
                                to: 1.0,
                                period: 760,
                                easing: "ease-in-out",
                              }),
                            )
                            .child("COMPACTING"),
                        ),
                      )
                      .when(
                        !isCompactActive && Boolean(freshness?.stale && freshness?.label),
                        (el) =>
                          el.child(
                            div()
                              .px(3.5)
                              .py(0.5)
                              .bg(withAlpha(t.ansi3, "28"))
                              .border_1()
                              .border_color(withAlpha(t.ansi3, "66"))
                              .font_family(monoFont())
                              .text_size(6.5)
                              .font_bold()
                              .text_color(t.ansi3)
                              .child(`STALE ${freshness.label}`),
                          ),
                      ),
                  )
                  // Optical Probe Zone 1: Center Gyro Core → Context & Compaction Lens
                  .child(
                    div()
                      .absolute()
                      .left(Math.max(0, Math.round(gyroGeo.cx - coreHitR)))
                      .top(Math.max(0, Math.round(gyroGeo.cy - coreHitR)))
                      .w(coreHitR * 2)
                      .h(coreHitR * 2)
                      .child(
                        wrapLazyLens({
                          id: "deck-visor-lens-ctx",
                          anchor: "top_left",
                          trigger: div()
                            .id("deck-visor-hit-ctx")
                            .w_full()
                            .h_full()
                            .cursor_pointer()
                            .hover((h) => h.bg("#ffffff06")),
                          buildContent: buildCtxLens,
                        }),
                      ),
                  ),
              ),
          )
          // Bottom 84° Throat — Recessed Telemetry Status Micro-Capsule + Micro Bus-Beat
          .child(
            (() => {
              const rawPhase = String(
                isCompactActive
                  ? "COMPACT"
                  : resolvedCockpit?.pendingAsk || resolvedCockpit?.phase === "blocked"
                    ? "BLOCKED"
                    : resolvedCockpit?.phase || (isWorking ? "ACTIVE" : "IDLE"),
              ).toUpperCase();
              const chinPhaseText =
                rawPhase === "STREAMING"
                  ? "STREAM"
                  : rawPhase === "THINKING"
                    ? "THINK"
                    : rawPhase;
              const chinCol = isPhaseLocked
                ? phaseChromaticCol
                : tacticalAccentCol
                  ? tacticalAccentCol
                  : isCompactState
                    ? t.working
                    : pal.cool;
              const chinBorderCol = tacticalAccentCol
                ? withAlpha(tacticalAccentCol, isOverdriveAlert ? "88" : "7a")
                : isAlertWave
                  ? withAlpha(alertCol, "55")
                  : isPhaseLocked
                    ? withAlpha(chinCol, "66")
                    : "#ffffff18";
              const chinLedLoop =
                (isPhaseLocked || isAlertWave || Boolean(tacticalAccentCol)) && motion.ambient
                  ? {
                      from: 0.25,
                      to: 1.0,
                      period: isInterceptAlert || isOverdriveAlert || isAlertWave ? 680 : 950,
                      easing: "ease-in-out",
                    }
                  : null;
              const chinBudgetText =
                fuelValText && fuelValText !== "—" ? String(fuelValText) : "READY";
              const showMicroBeat = motion.mode === "full" && motion.frames;
              return h_flex()
                .absolute()
                .left(0)
                .right(0)
                .bottom(7)
                .items_center()
                .justify_center()
                .child(
                  h_flex()
                    .id("deck-visor-chin-pod")
                    .h(16)
                    .px(7)
                    .gap(4)
                    .items_center()
                    .justify_center()
                    .bg("#04060ae6")
                    .border_1()
                    .border_color(chinBorderCol)
                    .child(
                      div()
                        .size(3.5)
                        .flex_none()
                        .rounded_full()
                        .bg(chinCol)
                        .when(Boolean(chinLedLoop), (d) => d.loop("opacity", chinLedLoop)),
                    )
                    .child(
                      div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(7.5)
                        .font_bold()
                        .line_height(1)
                        .text_color(
                          isPhaseLocked || isAlertWave || Boolean(tacticalAccentCol)
                            ? chinCol
                            : "#9ca3b0",
                        )
                        .child(chinPhaseText),
                    )
                    .child(
                      div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(7)
                        .line_height(1)
                        .text_color("#ffffff28")
                        .child("·"),
                    )
                    .child(
                      div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(7.5)
                        .font_bold()
                        .line_height(1)
                        .text_color(isWorking || isAlertWave ? fuelColor : "#7a8494")
                        .child(chinBudgetText),
                    )
                    .when(showMicroBeat, (el) =>
                      el.child(
                        div()
                          .flex_none()
                          .font_family(monoFont())
                          .text_size(7)
                          .line_height(1)
                          .text_color(withAlpha(chinCol, isWorking ? "cc" : "66"))
                          .frames(["▁", "▂", "▃", "▂"], isWorking ? 180 : 440)
                          .child("▁"),
                      ),
                    ),
                );
            })(),
          )
          // Left Fighter-Jet Vertical Calibrated HUD Tape (Thrust tok/s)
          .child(
            div()
              .absolute()
              .left(0)
              .top(0)
              .bottom(0)
              .w(tapeW)
              .child(
                wrapLazyLens({
                  id: "deck-visor-lens-tape-tx",
                  anchor: "top_left",
                  trigger: div()
                    .id("deck-tape-tx")
                    .w_full()
                    .h_full()
                    .cursor_pointer()
                    .hover((h) => h.bg("#ffffff08"))
                    .child(
                      renderFighterHudTape({
                        side: "left",
                        width: tapeW,
                        railH: tier1H - 48,
                        topLabel: "TX",
                        fillPct: thrptBarPct,
                        peakPct: thrptPeakPinPct,
                        readout: leftTapeReadout,
                        barColor: speedLive
                          ? withAlpha(t.working, "99")
                          : withAlpha(pal.steel, "58"),
                        caretColor: speedLive ? t.working : speedActive ? "#d8d5ce" : "#767e8c",
                        peakColor: t.working,
                        readoutColor: speedLive
                          ? t.working
                          : speedActive
                            ? "#d8d5ce"
                            : "#767e8c",
                        showFillBar: false,
                        canPaint,
                        dim: !isWorking && !isAlertWave,
                        vernierSpec: isAwake ? standbySweepSpec(motion, "tapeLeft", 6, tier1H - 60) : null,
                        vernierCol: pal.steel,
                      }),
                    ),
                  buildContent: buildThrptLens,
                }),
              ),
          )
          // Right Fighter-Jet Vertical Calibrated HUD Tape (Cache %)
          .child(
            div()
              .absolute()
              .right(0)
              .top(0)
              .bottom(0)
              .w(tapeW)
              .child(
                wrapLazyLens({
                  id: "deck-visor-lens-tape-cache",
                  anchor: "top_left",
                  trigger: div()
                    .id("deck-tape-cache")
                    .w_full()
                    .h_full()
                    .cursor_pointer()
                    .hover((h) => h.bg("#ffffff08"))
                    .child(
                      renderFighterHudTape({
                        side: "right",
                        width: tapeW,
                        railH: tier1H - 48,
                        topLabel: "HIT",
                        fillPct: effectiveCacheFill,
                        readout: rightTapeReadout,
                        barColor: withAlpha(cacheBarCol || pal.cool, "cc"),
                        caretColor: cacheBarCol || pal.cool,
                        readoutColor: cachePct !== null ? pal.cool : "#767e8c",
                        showFillBar: true,
                        canPaint,
                        dim: !isWorking && !isAlertWave && cachePct === null,
                        vernierSpec: isAwake ? standbySweepSpec(motion, "tapeRight", 6, tier1H - 60) : null,
                        vernierCol: pal.cool,
                      }),
                    ),
                  buildContent: buildCacheLens,
                }),
              ),
          ),
      )
      // ═══ Lower Telemetry Deck (Tier 2 + Duty-Cycle Ribbon + Tier 3) ═══════
      .child(
        v_flex()
          .w_full()
          .px(0)
          .pt(8)
          .pb(0)
          .border_t(1)
          .border_color(auxDividerCol)
          // ═══ TIER 2 · Dual Recessed Telemetry Sub-Chambers (`h 76`) ═══════
          .child(
            h_flex()
              .w_full()
              .h(tier2H)
              .gap(8)
              // Left Sub-Chamber: TX RATE Oscilloscope → Throughput & TTFT Lens
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .h_full()
                  .child(
                    wrapLazyLens({
                      id: "deck-visor-lens-tx",
                      anchor: "top_left",
                      trigger: v_flex()
                        .id("deck-wing-tx-rate")
                        .w_full()
                        .h(tier2H)
                        .px(8)
                        .py(6)
                        .gap(4)
                        .bg("#05070c")
                        .border_1()
                        .border_color("#ffffff12")
                        .cursor_pointer()
                        .hover((h) => h.bg("#0b0f17").border_color("#ffffff22"))
                        .child(
                          h_flex()
                            .w_full()
                            .h(12)
                            .flex_none()
                            .items_center()
                            .justify_between()
                            .gap(4)
                            .child(
                              div()
                                .flex_none()
                                .font_family(monoFont())
                                .text_size(7)
                                .font_bold()
                                .line_height(1)
                                .text_color("#6e7684")
                                .child("TX RATE"),
                            )
                            .child(
                              div()
                                .min_w(0)
                                .font_family(monoFont())
                                .text_size(7.5)
                                .font_bold()
                                .line_height(1)
                                .text_color(
                                  speedLive
                                    ? t.working
                                    : txRateSeries.hasSignal
                                      ? "#c4bfb5"
                                      : "#5e6573",
                                )
                                .truncate()
                                .child(oscBareRate),
                            ),
                        )
                        .child(
                          div()
                            .flex_1()
                            .min_h(0)
                            .w_full()
                            .overflow_hidden()
                            .child(
                              renderTxSpeedMountainChannel({
                                heightPx: tier2WaveH,
                                series: txRateSeries,
                                isLive: speedLive,
                                isWorking,
                                isAlert: isAlertWave || isCritTone,
                                canPaint,
                                motion,
                                t,
                              }),
                            ),
                        ),
                      buildContent: buildThrptLens,
                    }),
                  ),
              )
              // Right Sub-Chamber: PHASE Logic Analyzer → Phase Spectrum Lens
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .h_full()
                  .child(
                    (() => {
                      const phaseHeaderTag =
                        latestPhaseLabel === "STREAMING"
                          ? "STREAM"
                          : latestPhaseLabel === "THINKING"
                            ? "THINK"
                            : latestPhaseLabel === "COMPACTING"
                              ? "COMPACT"
                              : latestPhaseLabel === "IDLE"
                                ? "STBY"
                                : latestPhaseLabel;
                      const phaseHeaderCol =
                        latestPhaseLabel === "BLOCKED"
                          ? alertCol
                          : latestPhaseLabel === "STREAMING"
                            ? t.working
                            : latestPhaseLabel === "TOOL"
                              ? pal.cool
                              : latestPhaseLabel === "THINKING"
                                ? t.accent
                                : latestPhaseLabel === "COMPACTING"
                                  ? t.warning || t.ansi3 || t.working
                                  : "#5e6573";
                      return wrapLazyLens({
                        id: "deck-visor-lens-phase",
                        anchor: "top_left",
                        trigger: v_flex()
                          .id("deck-wing-phase-logic")
                          .w_full()
                          .h(tier2H)
                          .px(8)
                          .py(6)
                          .gap(4)
                          .bg("#05070c")
                          .border_1()
                          .border_color("#ffffff12")
                          .cursor_pointer()
                          .hover((h) => h.bg("#0b0f17").border_color("#ffffff22"))
                          .child(
                            h_flex()
                              .w_full()
                              .h(12)
                              .flex_none()
                              .items_center()
                              .justify_between()
                              .gap(4)
                              .child(
                                div()
                                  .flex_none()
                                  .font_family(monoFont())
                                  .text_size(7)
                                  .font_bold()
                                  .line_height(1)
                                  .text_color("#6e7684")
                                  .child("PHASE"),
                              )
                              .child(
                                div()
                                  .min_w(0)
                                  .font_family(monoFont())
                                  .text_size(7)
                                  .font_bold()
                                  .line_height(1)
                                  .text_color(phaseHeaderCol)
                                  .truncate()
                                  .child(phaseHeaderTag),
                              ),
                          )
                          .child(
                            div()
                              .flex_1()
                              .min_h(0)
                              .w_full()
                              .overflow_hidden()
                              .child(
                                renderPhaseLogicAnalyzerChannel({
                                  heightPx: tier2WaveH,
                                  trace: phaseLogicTrace,
                                  isWorking,
                                  isAlert: isAlertWave || isCritTone,
                                  canPaint,
                                  motion,
                                  t,
                                  pal,
                                }),
                              ),
                          ),
                        buildContent: buildPhaseLens,
                      });
                    })(),
                  ),
              ),
          )
          // ═══ Integrated Phase Duty-Cycle Optical Ribbon (30 micro-segments) ═══
          .child(
            (() => {
              const safeSpectrum =
                phaseSpectrum && typeof phaseSpectrum === "object" ? phaseSpectrum : null;
              const segList =
                safeSpectrum?.hasData && Array.isArray(safeSpectrum.segments)
                  ? safeSpectrum.segments
                  : [];
              const segByKey = new Map();
              for (const s of segList) {
                if (s && s.key) segByKey.set(s.key, s);
              }
              const thinkSeg = segByKey.get("thinking") || { ms: 0, pct: 0, durLabel: "0ms" };
              const toolSeg = segByKey.get("tool") || { ms: 0, pct: 0, durLabel: "0ms" };
              const streamSeg = segByKey.get("streaming") || { ms: 0, pct: 0, durLabel: "0ms" };
              const totalMs =
                typeof safeSpectrum?.totalMs === "number" && safeSpectrum.totalMs > 0
                  ? safeSpectrum.totalMs
                  : thinkSeg.ms + toolSeg.ms + streamSeg.ms;
              const hasDutyData = Boolean(safeSpectrum?.hasData && totalMs > 0);
              const totalCells = 30;
              const cellCols = new Array(totalCells).fill("#ffffff10");
              if (hasDutyData) {
                const defs = [
                  { ms: thinkSeg.ms, col: t.accent },
                  { ms: toolSeg.ms, col: pal.cool || t.ansi6 },
                  { ms: streamSeg.ms, col: t.ansi3 || t.working },
                ].filter((d) => d.ms > 0);
                if (defs.length > 0) {
                  const raw = defs.map((d) =>
                    Math.max(1, Math.round((d.ms / totalMs) * totalCells)),
                  );
                  let sum = raw.reduce((a, b) => a + b, 0);
                  while (sum > totalCells) {
                    let maxIdx = 0;
                    for (let i = 1; i < raw.length; i++) {
                      if (raw[i] > raw[maxIdx]) maxIdx = i;
                    }
                    if (raw[maxIdx] <= 1) break;
                    raw[maxIdx] -= 1;
                    sum -= 1;
                  }
                  while (sum < totalCells) {
                    let maxIdx = 0;
                    for (let i = 1; i < defs.length; i++) {
                      if (defs[i].ms > defs[maxIdx].ms) maxIdx = i;
                    }
                    raw[maxIdx] += 1;
                    sum += 1;
                  }
                  let cursor = 0;
                  for (let i = 0; i < defs.length; i++) {
                    for (let j = 0; j < raw[i] && cursor < totalCells; j++) {
                      cellCols[cursor++] = defs[i].col;
                    }
                  }
                }
              }

              return div()
                .w_full()
                .mt(6)
                .child(
                  wrapLazyLens({
                    id: "deck-duty-matrix-lens",
                    anchor: "top_left",
                    openDelay: 120,
                    closeDelay: 200,
                    trigger: h_flex()
                      .id("deck-duty-cycle-matrix")
                      .w_full()
                      .h(7)
                      .px(4)
                      .items_center()
                      .gap(1.5)
                      .bg("#04060a")
                      .border_1()
                      .border_color("#ffffff12")
                      .cursor_pointer()
                      .hover((h) => h.border_color("#ffffff26"))
                      .children(
                        cellCols.map((col) => div().flex_1().h(3).bg(col)),
                      ),
                    buildContent: () => {
                      const fmtDutyPct = (ms) =>
                        totalMs > 0 ? `${Math.round((ms / totalMs) * 100)}%` : "0%";
                      return renderOpticalLensShell({
                        width: 264,
                        accentCol: isWorking ? t.working : pal.cool,
                        eyebrow: "TELEMETRY // DUTY CYCLE",
                        title: hasDutyData ? formatCompactDuration(totalMs) : "STANDBY",
                        badge: isWorking ? "LIVE" : "IDLE",
                        t,
                        pal,
                        body: [
                          h_flex()
                            .w_full()
                            .items_center()
                            .justify_between()
                            .text_size(9)
                            .child(
                              div()
                                .text_color(t.accent)
                                .font_bold()
                                .child(`THINK ${fmtDutyPct(thinkSeg.ms)}`),
                            )
                            .child(div().text_color(pal.ink).child(formatDutyDuration(thinkSeg.ms))),
                          h_flex()
                            .w_full()
                            .items_center()
                            .justify_between()
                            .text_size(9)
                            .child(
                              div()
                                .text_color(pal.cool || t.ansi6)
                                .font_bold()
                                .child(`TOOL ${fmtDutyPct(toolSeg.ms)}`),
                            )
                            .child(div().text_color(pal.ink).child(formatDutyDuration(toolSeg.ms))),
                          h_flex()
                            .w_full()
                            .items_center()
                            .justify_between()
                            .text_size(9)
                            .child(
                              div()
                                .text_color(t.ansi3 || t.working)
                                .font_bold()
                                .child(`STREAM ${fmtDutyPct(streamSeg.ms)}`),
                            )
                            .child(div().text_color(pal.ink).child(formatDutyDuration(streamSeg.ms))),
                        ],
                      });
                    },
                  }),
                );
            })(),
          )
          // ═══ TIER 3 · Single-Row 4-Col Two-Line Tactical Strip (`h 44–46`) ═══
          .child(
            h_flex()
              .w_full()
              .h(tier3H)
              .mt(10)
              .bg("#06080d")
              .border_1()
              .border_color(auxBorderCol)
              // Cell 1 · COST
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .h_full()
                  .child(
                    wrapLazyLens({
                      id: "deck-visor-lens-burn",
                      anchor: "top_left",
                      trigger: v_flex()
                        .id("deck-burn-ledger")
                        .relative()
                        .overflow_hidden()
                        .w_full()
                        .h_full()
                        .py(5)
                        .px(isNarrow ? 3 : 4)
                        .gap(4)
                        .items_center()
                        .justify_center()
                        .cursor_pointer()
                        .hover((h) => h.bg("#ffffff08"))
                        .on_mouse_down("left", (_e, cx) => {
                          if (cx && typeof cx.stop_propagation === "function")
                            cx.stop_propagation();
                        })
                        .on_click(() => {
                          if (openLedgerFn) openLedgerFn();
                        })
                        .child(
                          div()
                            .absolute()
                            .top(0)
                            .left("36%")
                            .right("36%")
                            .h(1)
                            .bg(withAlpha(t.working || "#d99b52", isAwake ? "96" : "48")),
                        )
                        .child(
                          div()
                            .font_family(monoFont())
                            .text_size(7.5)
                            .font_bold()
                            .line_height(1)
                            .text_color("#6e7684")
                            .child("COST"),
                        )
                        .child(
                          h_flex()
                            .w_full()
                            .gap(isNarrow ? 2.5 : 3.5)
                            .items_center()
                            .justify_center()
                            .child(
                              (() => {
                                const baseSize = isNarrow ? 9 : 10;
                                const baseCol = resolvedCostNum > 0 ? pal.ink : "#68707d";
                                const costMatch = String(costShortDisplay ?? "").match(
                                  /^(\$?\d+)(\.\d+)$/,
                                );
                                if (costMatch) {
                                  return h_flex()
                                    .min_w(0)
                                    .items_baseline()
                                    .child(
                                      div()
                                        .font_family(monoFont())
                                        .text_size(baseSize)
                                        .font_bold()
                                        .line_height(1)
                                        .text_color(baseCol)
                                        .child(costMatch[1]),
                                    )
                                    .child(
                                      div()
                                        .font_family(monoFont())
                                        .text_size(baseSize - 1.5)
                                        .font_bold()
                                        .line_height(1)
                                        .text_color(withAlpha(baseCol, "88"))
                                        .child(costMatch[2]),
                                    );
                                }
                                return div()
                                  .min_w(0)
                                  .font_family(monoFont())
                                  .text_size(baseSize)
                                  .font_bold()
                                  .line_height(1)
                                  .text_color(baseCol)
                                  .truncate()
                                  .child(costShortDisplay);
                              })(),
                            )
                            .child(
                              renderMiniCostHistogram({
                                hasSubCostBar,
                                mainCostPct,
                                subCostPct,
                                totalCostNum: resolvedCostNum,
                                mainCol: t.accent,
                                subCol: pal.cool,
                              }),
                            ),
                        )
                        .child(
                          div()
                            .absolute()
                            .bottom(1)
                            .right(2)
                            .font_family(monoFont())
                            .text_size(5.5)
                            .line_height(1)
                            .text_color(withAlpha(t.accent, resolvedCostNum > 0 ? "bb" : "44"))
                            .child("◢"),
                        ),
                      buildContent: buildBurnLens,
                    }),
                  ),
              )
              // Cell 2 · TTFT
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .h_full()
                  .border_l(1)
                  .border_color(auxDividerCol)
                  .child(
                    wrapLazyLens({
                      id: "deck-visor-lens-cache",
                      anchor: "top_left",
                      trigger: v_flex()
                        .id("deck-ttft-matrix-cell")
                        .relative()
                        .overflow_hidden()
                        .w_full()
                        .h_full()
                        .py(5)
                        .px(isNarrow ? 3 : 4)
                        .gap(4)
                        .items_center()
                        .justify_center()
                        .cursor_pointer()
                        .hover((h) => h.bg("#ffffff08"))
                        .child(
                          div()
                            .absolute()
                            .top(0)
                            .left("36%")
                            .right("36%")
                            .h(1)
                            .bg(
                              ttftMs === null || ttftCells.tone === "dim"
                                ? "#ffffff1c"
                                : ttftCells.tone === "cool"
                                  ? t.ansi2 || "#4ade80"
                                  : ttftCells.tone === "steel"
                                    ? t.working || "#d99b52"
                                    : alertCol,
                            ),
                        )
                        .child(
                          div()
                            .font_family(monoFont())
                            .text_size(7.5)
                            .font_bold()
                            .line_height(1)
                            .text_color("#6e7684")
                            .child("TTFT"),
                        )
                        .child(
                          h_flex()
                            .w_full()
                            .gap(isNarrow ? 2.5 : 3.5)
                            .items_center()
                            .justify_center()
                            .child(
                              div()
                                .w(isNarrow ? 16 : 20)
                                .flex_none()
                                .child(
                                  renderDiscretePipBar({
                                    filled: ttftCells.litCount,
                                    total: ttftCells.count,
                                    activeCol: ttftCellColor,
                                    emptyCol: "#ffffff14",
                                    height: 6,
                                    gap: 1.5,
                                  }),
                                ),
                            )
                            .child(
                              div()
                                .min_w(0)
                                .font_family(monoFont())
                                .text_size(isNarrow ? 9 : 10)
                                .font_bold()
                                .line_height(1)
                                .text_color(ttftMs !== null ? ttftCellColor : "#5e6573")
                                .truncate()
                                .child(ttftBareText),
                            ),
                        ),
                      buildContent: buildCacheLens,
                    }),
                  ),
              )
              // Cell 3 · TOOLS
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .h_full()
                  .border_l(1)
                  .border_color(auxDividerCol)
                  .child(
                    wrapLazyLens({
                      id: "deck-visor-lens-tools",
                      anchor: "top_left",
                      trigger: v_flex()
                        .id("deck-tool-firepower-cell")
                        .relative()
                        .overflow_hidden()
                        .w_full()
                        .h_full()
                        .py(5)
                        .px(isNarrow ? 3 : 4)
                        .gap(4)
                        .items_center()
                        .justify_center()
                        .cursor_pointer()
                        .hover((h) => h.bg("#ffffff08"))
                        .child(
                          div()
                            .absolute()
                            .top(0)
                            .left("36%")
                            .right("36%")
                            .h(1)
                            .bg(
                              resolvedToolErrors > 0
                                ? alertCol
                                : isAwake
                                  ? withAlpha(pal.cool, "80")
                                  : "#ffffff1c",
                            ),
                        )
                        .child(
                          div()
                            .font_family(monoFont())
                            .text_size(7.5)
                            .font_bold()
                            .line_height(1)
                            .text_color("#6e7684")
                            .child("TOOLS"),
                        )
                        .child(
                          h_flex()
                            .w_full()
                            .gap(isNarrow ? 2.5 : 3.5)
                            .items_center()
                            .justify_center()
                            .child(
                              div()
                                .flex_none()
                                .font_family(monoFont())
                                .text_size(isNarrow ? 8.5 : 9)
                                .line_height(1)
                                .text_color(
                                  activeToolsList.length > 0
                                    ? t.working
                                    : resolvedToolCalls > 0
                                      ? pal.cool
                                      : "#525965",
                                )
                                .child("⚡"),
                            )
                            .child(
                              div()
                                .min_w(0)
                                .font_family(monoFont())
                                .text_size(isNarrow ? 9 : 10)
                                .font_bold()
                                .line_height(1)
                                .text_color(resolvedToolCalls > 0 ? pal.ink : "#5e6573")
                                .truncate()
                                .child(String(resolvedToolCalls)),
                            )
                            .when(resolvedToolErrors > 0, (el) =>
                              el.child(
                                div()
                                  .flex_none()
                                  .px(2.5)
                                  .py(0.5)
                                  .bg(withAlpha(alertCol, "2a"))
                                  .border_1()
                                  .border_color(withAlpha(alertCol, "77"))
                                  .font_family(monoFont())
                                  .text_size(7)
                                  .font_bold()
                                  .line_height(1)
                                  .text_color(alertCol)
                                  .child(`✕${resolvedToolErrors}`),
                              ),
                            ),
                        ),
                      buildContent: buildToolLens,
                    }),
                  ),
              )
              // Cell 4 · TURN
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .h_full()
                  .border_l(1)
                  .border_color(auxDividerCol)
                  .child(
                    wrapLazyLens({
                      id: "deck-visor-lens-turn",
                      anchor: "top_left",
                      trigger: v_flex()
                        .id("deck-turn-chrono-cell")
                        .relative()
                        .overflow_hidden()
                        .w_full()
                        .h_full()
                        .py(5)
                        .px(isNarrow ? 3 : 4)
                        .gap(4)
                        .items_center()
                        .justify_center()
                        .cursor_pointer()
                        .hover((h) => h.bg("#ffffff08"))
                        .child(
                          div()
                            .absolute()
                            .top(0)
                            .left("36%")
                            .right("36%")
                            .h(1)
                            .bg(isWorking ? withAlpha(phaseChromaticCol, "cc") : "#ffffff1c"),
                        )
                        .child(
                          div()
                            .font_family(monoFont())
                            .text_size(7.5)
                            .font_bold()
                            .line_height(1)
                            .text_color("#6e7684")
                            .child("TURN"),
                        )
                        .child(
                          h_flex()
                            .w_full()
                            .gap(isNarrow ? 2.5 : 3.5)
                            .items_center()
                            .justify_center()
                            .child(
                              div()
                                .flex_none()
                                .font_family(monoFont())
                                .text_size(isNarrow ? 9 : 10)
                                .font_bold()
                                .line_height(1)
                                .text_color(resolvedTurns !== null ? pal.ink : "#5e6573")
                                .child(turnLabel),
                            )
                            .when(Boolean(isWorking && liveTurnElapsedText), (el) =>
                              el.child(
                                div()
                                  .min_w(0)
                                  .font_family(monoFont())
                                  .text_size(isNarrow ? 7.5 : 8)
                                  .font_bold()
                                  .line_height(1)
                                  .text_color(t.accent)
                                  .truncate()
                                  .child(liveTurnElapsedText),
                              ),
                            )
                            .when(!isWorking && Boolean(freshness?.stale), (el) =>
                              el.child(div().size(3.5).flex_none().rounded_full().bg(t.ansi3)),
                            ),
                        ),
                      buildContent: buildTurnLens,
                    }),
                  ),
              ),
          ),
      )
  });
}
