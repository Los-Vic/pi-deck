import { div, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  withAlpha,
  monoFont,
  displayFont,
  deckPalette,
  buildStrokePath,
  buildPolygonFill,
  getCachedLinearGradient,
  renderCrispText,
  renderRegistrationMark,
  renderDoglegSeam,
} from "./chrome_primitives.js";
import { renderDiscretePipBar } from "./mecha_shapes.js";
import {
  renderOpticalLensShell,
  renderLensActionButton,
  wrapLazyPopoverLens,
  renderObsidianLightKey,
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
  standbySpinMs,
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
  const cy = safeH * 0.5;

  const maxVertOuter = Math.min(cy - 14, safeH - cy - 14);
  const maxHorizOuter = Math.max(66, safeW * 0.5 - tapeClearPx);
  const maxAllowedR = Math.min(maxVertOuter, maxHorizOuter);
  // Ring ratios relative to bezel R: compassR = 1.075 * R, clawOuterR = 1.125 * R, celestial orbitR ~ 1.24 * R
  const outerR = Math.max(52, Math.min(100, Math.floor((maxAllowedR / 1.24) * 2) / 2));
  const compassR = outerR * 1.075;
  const clawOuterR = outerR * 1.125;
  const sizeTier = outerR < 68 ? "sm" : outerR >= 84 ? "lg" : "md";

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
    const equatorRingPath = buildDashedPolyline(
      sampleArcPoints(geo.cx, geo.cy, geo.outerR * 0.60, 0, 360, geo.canvasW, geo.chamberH, 48),
      0.8,
      [3, 4],
    );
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
      equatorRingPath,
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
    if (k === "blocked") return "#c95956";
    if (k === "streaming") return t.working || "#e08b58";
    if (k === "compacting") return "#cbd5e1";
    if (k === "tool") return "#84aca0";
    if (k === "thinking") return t.accent || "#e35d3c";
    return "#5d6470";
  };

  // 3 distinct rail tracks: low=Think vermilion, mid=Tool mineral ice, high=Stream tungsten
  const railDefs = [
    { lvl: 0.24, col: t.accent || "#e35d3c" },
    { lvl: 0.58, col: "#84aca0" },
    { lvl: 0.9, col: t.working || "#e08b58" },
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

function renderDiamondGlyph({ size = 5, color = "#e08b58", filled = true } = {}) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const paths = canPaint
    ? getCachedGyroEntry("mk9-diamond-glyph", () => ({
        stroke: buildStrokePath(
          [
            ["50.0%", "8.0%"],
            ["92.0%", "50.0%"],
            ["50.0%", "92.0%"],
            ["8.0%", "50.0%"],
          ],
          1.0,
          true,
        ),
        fill: buildPolygonFill([
          ["50.0%", "0.0%"],
          ["100.0%", "50.0%"],
          ["50.0%", "100.0%"],
          ["0.0%", "50.0%"],
        ]),
      }))
    : null;
  return div()
    .relative()
    .size(size)
    .flex_none()
    .when(Boolean(canPaint && paths), (d) =>
      d.child(
        globalThis.window
          .paint_path(filled ? paths.fill : paths.stroke, color)
          .absolute()
          .inset_0(),
      ),
    );
}

/**
 * MK-IX // CELESTIAL ASTROLABE Multi-Ring Planetary Telemetry Orbits.
 *  - Primary Planetary Orbit: `orbitR = compassR + 8.5`
 *  - Outer Whisper Halo: `haloR = compassR + 14.5`
 *  - Left Hemisphere TX Orbit (`130° .. 230°`, full 100° arc) + 11 radial stadia ticks
 *  - Right Hemisphere HIT Orbit (`-50° .. +50°`, full 100° arc) + 11 radial stadia ticks
 */
function buildCelestialOrbitPaths(gyroGeo, txNormPct = 0, cachePct = 0) {
  const { cx, cy, compassR, canvasW, chamberH } = gyroGeo;
  const orbitR = compassR + 8.5;
  const haloR = compassR + 14.5;

  const leftGuidePts = sampleArcPoints(cx, cy, orbitR, 130, 230, canvasW, chamberH, 28);
  const rightGuidePts = sampleArcPoints(cx, cy, orbitR, -50, 50, canvasW, chamberH, 28);
  const leftHaloPts = sampleArcPoints(cx, cy, haloR, 140, 220, canvasW, chamberH, 22);
  const rightHaloPts = sampleArcPoints(cx, cy, haloR, -40, 40, canvasW, chamberH, 22);

  const ptPct = (r, deg) => {
    const rad = (deg * Math.PI) / 180;
    const x = cx + Math.cos(rad) * r;
    const y = cy + Math.sin(rad) * r;
    return [`${((x / canvasW) * 100).toFixed(2)}%`, `${((y / chamberH) * 100).toFixed(2)}%`];
  };
  const ptPx = (r, deg) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + Math.cos(rad) * r, cy + Math.sin(rad) * r];
  };

  // 11 radial stadia ticks per hemisphere (every 10°), major 5.5px at 180° / 0°
  const tickPolylines = [];
  for (let i = 0; i <= 10; i++) {
    const lDeg = 130 + i * 10;
    const lMajor = lDeg === 180;
    tickPolylines.push([
      ptPct(orbitR + 1.5, lDeg),
      ptPct(orbitR + (lMajor ? 5.5 : 4.2), lDeg),
    ]);
    const rDeg = -50 + i * 10;
    const rMajor = rDeg === 0;
    tickPolylines.push([
      ptPct(orbitR + 1.5, rDeg),
      ptPct(orbitR + (rMajor ? 5.5 : 4.2), rDeg),
    ]);
  }

  const txClamped = Math.max(0, Math.min(100, Number(txNormPct) || 0));
  const hitClamped = Math.max(0, Math.min(100, Number(cachePct) || 0));

  const degTx = 230 - (100 * txClamped) / 100;
  const degHit = 50 - (100 * hitClamped) / 100;

  const [txSatX, txSatY] = ptPx(orbitR, degTx);
  const [hitSatX, hitSatY] = ptPx(orbitR, degHit);

  const leftSweepPath =
    txClamped > 0
      ? buildStrokePath(
          sampleArcPoints(
            cx,
            cy,
            orbitR,
            degTx,
            230,
            canvasW,
            chamberH,
            Math.max(4, Math.round((txClamped / 100) * 28)),
          ),
          2.2,
          false,
        )
      : null;

  const rightSweepPath =
    hitClamped > 0
      ? buildStrokePath(
          sampleArcPoints(
            cx,
            cy,
            orbitR,
            degHit,
            50,
            canvasW,
            chamberH,
            Math.max(4, Math.round((hitClamped / 100) * 28)),
          ),
          2.2,
          false,
        )
      : null;

  return {
    orbitR,
    haloR,
    guidePath: buildBatchedStrokePath([leftGuidePts, rightGuidePts], 0.95, false),
    haloPath: buildBatchedStrokePath([leftHaloPts, rightHaloPts], 0.75, false),
    tickPath: buildBatchedStrokePath(tickPolylines, 0.85, false),
    leftSweepPath,
    leftSweepCol: txClamped > 75 ? "#e35d3c" : "#e08b58",
    rightSweepPath,
    rightSweepCol: "#84aca0",
    txSatX,
    txSatY,
    hitSatX,
    hitSatY,
    txActive: txClamped > 0,
    hitActive: hitClamped > 0,
  };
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
 * Lazy optical hover lens for Master Annunciator Bank:
 * displays full 3-color phase duty-cycle bar, 3-rail logic analyzer trace,
 * and recent phase sequence tags.
 */
export function renderPhaseSpectrumOpticalLens({
  osc,
  cockpit,
  phaseSpectrum,
  isWorking = false,
  tacticalAlert = null,
  mp = null,
  t,
  pal: palProp,
} = {}) {
  const pal = palProp || deckPalette(t);
  const canPaint = Boolean(globalThis.window?.paint_path);
  const motion = mp || { ambient: false, frames: false, spin: false, mode: "minimal" };
  const phaseLogicTrace = buildWingPhaseLogicTrace(
    cockpit?.phaseHistory ?? osc?.phaseHistory,
    cockpit?.phase || (isWorking ? "streaming" : "idle"),
    cockpit?.activeTool?.name || null,
    Date.now(),
    24,
  );
  const latestPhaseLabel = String(phaseLogicTrace?.latestPhase || "idle").toUpperCase();
  const recentPhaseSegs = Array.isArray(phaseLogicTrace?.segments)
    ? phaseLogicTrace.segments.slice(-6)
    : [];
  const segColor = (key) => {
    if (key === "thinking") return t.accent || "#e35d3c";
    if (key === "tool") return "#84aca0";
    if (key === "compacting") return "#cbd5e1";
    if (key === "blocked") return "#c95956";
    return t.working || "#e08b58";
  };
  const accentCol =
    latestPhaseLabel === "BLOCKED"
      ? "#c95956"
      : latestPhaseLabel === "STREAMING"
        ? t.working || "#e08b58"
        : latestPhaseLabel === "TOOL"
          ? "#84aca0"
          : latestPhaseLabel === "COMPACTING"
            ? "#cbd5e1"
            : t.accent || "#e35d3c";

  return renderOpticalLensShell({
    width: 280,
    accentCol,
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
      div()
        .w_full()
        .h(46)
        .bg("#040406")
        .border_1()
        .border_color("#ffffff12")
        .px(6)
        .py(4)
        .overflow_hidden()
        .child(
          renderPhaseLogicAnalyzerChannel({
            heightPx: 36,
            trace: phaseLogicTrace,
            isWorking,
            isAlert: Boolean(tacticalAlert),
            canPaint,
            motion,
            t,
            pal,
          }),
        ),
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
                        ? "#c95956"
                        : seg.phase === "streaming"
                          ? t.working || "#e08b58"
                          : seg.phase === "compacting"
                            ? "#cbd5e1"
                            : seg.phase === "tool"
                              ? "#84aca0"
                              : seg.phase === "thinking"
                                ? t.accent || "#e35d3c"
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
}

/**
 * PI-DECK // MK-VIII // ZENITH CHRONO-SCOPE Visor & Click-Popover Lenses
 *
 * Pure negative-space obsidian astrolabe gyroscope flanked by delicate curved
 * polar horizon vernier arcs and 4 diamond cardinal reticles, paired with a
 * full-width dual-channel vector oscilloscope and clean Zen lower shelf.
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
  rightRackEl = null,
  rightRackWidth = 78,
  driveBridgeEl = null,
  modelStripEl = null,
  actionKeysEl = null,
  hoveredSwitchId = null,
  onHoverSwitch = null,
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
  const hasSplitRack = Boolean(rightRackEl) && safeVisorW >= 224;
  const effectiveGyroW = hasSplitRack
    ? Math.max(136, safeVisorW - rightRackWidth - 20)
    : safeVisorW;
  const tier1H = isNarrow ? 224 : 248;
  const dialSize = Math.min(tier1H - 12, Math.max(176, effectiveGyroW - 28));
  const tapeClearPx = isNarrow ? 12 : 14;
  const bucketW = Math.round(effectiveGyroW / 8) * 8;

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
      ? "#c95956"
      : isCompactActive
        ? "#ebe5d8"
        : cockpitPhase === "thinking"
          ? "#e35d3c"
          : cockpitPhase === "tool"
            ? "#84aca0"
            : cockpitPhase === "streaming"
              ? "#e08b58"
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

  const nominalBg = isCompactActive ? t.working : t.accent || "#e35d3c";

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

  // Hero readout sizing (MK-IX enlarged center sanctuary)
  const heroIs3Digit = heroPctParts.intText.length >= 3;
  const heroFontSize = heroIs3Digit
    ? gyroGeo.sizeTier === "lg"
      ? 32
      : gyroGeo.sizeTier === "md"
        ? 28
        : 24
    : gyroGeo.sizeTier === "lg"
      ? 40
      : gyroGeo.sizeTier === "md"
        ? 35
        : 30;
  const heroDecFontSize = gyroGeo.sizeTier === "lg" ? 16 : 14;
  const heroTopOffset = Math.round(gyroGeo.cy - heroFontSize * 0.62);
  const coreHitR = Math.round(gyroGeo.outerR);

  // ── 3. Click-to-Open Optical Popover Lenses (lazy-on-click) ───────────────
  const wrapLazyLens = ({
    id,
    trigger,
    buildContent,
    anchor = "bottom_left",
  }) =>
    wrapLazyPopoverLens({
      owner: deck,
      stateKey: "_activePopoverId",
      id,
      trigger,
      buildContent,
      anchor,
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
        .h(46)
        .bg("#040406")
        .border_1()
        .border_color("#ffffff12")
        .px(6)
        .py(4)
        .overflow_hidden()
        .child(
          renderTxSpeedMountainChannel({
            heightPx: 36,
            series: txRateSeries,
            isLive: speedLive,
            isWorking,
            isAlert: isAlertWave || isCritTone,
            canPaint,
            motion,
            t,
          }),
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

  const costShortDisplay =
    totalCostText && costInt !== "—" ? `${costInt}${costDec}` : "$0.00";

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

  const buildDiagnosticsLens = () => {
    const errorRatePct =
      resolvedToolCalls > 0
        ? Math.round((resolvedToolErrors / resolvedToolCalls) * 100)
        : 0;
    const freshnessStateLabel = freshness?.stale
      ? `STALE ${freshness.label || ""}`.trim()
      : freshness?.label
        ? `LIVE · ${freshness.label}`
        : isWorking
          ? "ACTIVE"
          : "READY";
    const diagAccent = isBlocked
      ? "#c95956"
      : isPhaseLocked
        ? phaseChromaticCol
        : resolvedToolErrors > 0
          ? alertCol
          : pal.cool;
    return renderOpticalLensShell({
      width: 272,
      accentCol: diagAccent,
      eyebrow: "DIAGNOSTICS // SESSION",
      title: resolvedTurns !== null ? `TURN ${String(resolvedTurns).padStart(2, "0")}` : "TURN —",
      badge: freshness?.stale ? "STALE" : isWorking ? "RUN" : "IDLE",
      t,
      pal,
      body: [
        v_flex()
          .w_full()
          .gap(3.5)
          .child(
            renderLensMetricRow(
              "TTFT",
              ttftMs !== null
                ? `${ttftParts.num}${ttftParts.unit ? ` ${ttftParts.unit}` : ""}`
                : "—",
              ttftCellColor,
            ),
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
          .child(div().w_full().h(1).bg("#ffffff10"))
          .child(
            renderLensMetricRow(
              "ELAPSED",
              liveTurnElapsedText ?? "—",
              isWorking && liveTurnElapsedText ? phaseChromaticCol : "#767e8c",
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
          )
          .child(div().w_full().h(1).bg("#ffffff10"))
          .child(renderLensMetricRow("TOOL CALLS", String(resolvedToolCalls), pal.ink))
          .child(
            renderLensMetricRow(
              "TOOL ERRORS",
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

  // ── 4. Assemble MK-XII // TRIPLE SOLAR ECLIPSE Reactor ─────────────────
  const txNormPct = Math.max(0, Math.min(100, Number(thrptBarPct) || 0));
  const hitNormPct =
    cachePct !== null && Number.isFinite(cachePct)
      ? Math.max(0, Math.min(100, cachePct))
      : 0;
  const txActive = Boolean(speedActive || txNormPct > 0);
  const scopeTxReadout =
    leftTapeReadout === "IDLE" || leftTapeReadout === "—" || !leftTapeReadout
      ? "0.0"
      : leftTapeReadout;
  const scopeHitReadout = rightTapeReadout === "—" ? "0%" : rightTapeReadout;

  const coronaStep =
    hasPct && clampedPct > 0
      ? Math.max(1, Math.min(48, Math.round((clampedPct / 100) * 48)))
      : 0;
  const ctxRingCol =
    clampedPct >= 85
      ? "#c95956"
      : isCompactActive || clampedPct >= gatePct
        ? "#e08b58"
        : t.accent || "#e35d3c";

  const dialCx = dialSize * 0.5;
  const dialCy = dialSize * 0.5;
  const coronaR = dialSize * (166 / 400);
  const gateDeg = 130 + (280 * Math.min(100, Math.max(5, gatePct))) / 100;
  const gateRad = (gateDeg * Math.PI) / 180;
  const gateX = dialCx + coronaR * Math.cos(gateRad);
  const gateY = dialCy + coronaR * Math.sin(gateRad);

  const tipDeg = 130 + (280 * coronaStep) / 48;
  const tipRad = (tipDeg * Math.PI) / 180;
  const tipX = dialCx + coronaR * Math.cos(tipRad);
  const tipY = dialCy + coronaR * Math.sin(tipRad);

  // Orbit 2 — Middle COMPACT Remaining Headroom Ring (R = 143)
  const effectiveCmpCeiling = isCompactionDisabled ? 100 : Math.max(5, gatePct);
  const compactRemainingRatio = isCompactActive
    ? 0
    : !hasPct
      ? 1
      : Math.max(0, Math.min(1, (effectiveCmpCeiling - clampedPct) / effectiveCmpCeiling));
  const compactStep =
    compactRemainingRatio > 0
      ? Math.max(1, Math.min(48, Math.round(compactRemainingRatio * 48)))
      : 0;
  const compactRingCol = !hasPct
    ? "#84aca078"
    : compactRemainingRatio <= 0.22
      ? "#e08b58"
      : "#84aca0";
  const compactPearlCol = !hasPct
    ? "#a8c7be"
    : compactRemainingRatio <= 0.22
      ? "#f5cfa8"
      : "#d4ebe4";
  const compactR = dialSize * (143 / 400);
  const cmpTipDeg = 130 + (280 * compactStep) / 48;
  const cmpTipRad = (cmpTipDeg * Math.PI) / 180;
  const cmpTipX = dialCx + compactR * Math.cos(cmpTipRad);
  const cmpTipY = dialCy + compactR * Math.sin(cmpTipRad);
  const cmpOriginRad = (130 * Math.PI) / 180;
  const cmpOriginX = dialCx + compactR * Math.cos(cmpOriginRad);
  const cmpOriginY = dialCy + compactR * Math.sin(cmpOriginRad);
  const auraInset = Math.round(dialSize * 0.235);
  const canPulse = Boolean(motion.pulse ?? (motion.ambient || motion.enabled));
  const isDialHovered = Boolean(deck?._visorDialHovered);

  const txCalloutTrigger = v_flex()
    .id("deck-scope-tx-trigger")
    .gap(2)
    .cursor_pointer()
    .hover((h) => h.opacity(0.85))
    .child(
      h_flex()
        .items_center()
        .gap(4.5)
        .child(
          div()
            .id("deck-tx-live-beacon")
            .size(5.5)
            .rounded_full()
            .bg(txActive ? (txNormPct > 75 ? "#e35d3c" : "#e08b58") : "#2c2c30")
            .when(txActive && canPulse, (d) =>
              d.loop("opacity", {
                from: 0.35,
                to: 1.0,
                period: 900,
                easing: "ease-in-out",
              }),
            ),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(9)
            .font_bold()
            .line_height(1)
            .text_color("#767572")
            .child("TX"),
        ),
    )
    .child(
      h_flex()
        .items_baseline()
        .gap(0)
        .child(
          div()
            .font_family(monoFont())
            .text_size(15.5)
            .font_bold()
            .line_height(1)
            .text_color(txActive ? "#f5f2eb" : "#4a4947")
            .child(scopeTxReadout),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(10)
            .line_height(1)
            .text_color("#767572")
            .child(" t/s"),
        ),
    );

  const hitCalloutTrigger = v_flex()
    .id("deck-scope-hit-trigger")
    .items_end()
    .gap(2)
    .cursor_pointer()
    .hover((h) => h.opacity(0.85))
    .child(
      div()
        .font_family(monoFont())
        .text_size(9)
        .font_bold()
        .line_height(1)
        .text_color("#767572")
        .child("CACHE"),
    )
    .child(
      div()
        .font_family(monoFont())
        .text_size(15.5)
        .font_bold()
        .line_height(1)
        .text_color(hitNormPct > 0 ? "#84aca0" : "#4a4947")
        .child(scopeHitReadout),
    );

  const mkxiHeroFontSize = heroIs3Digit
    ? isNarrow
      ? 28
      : 34
    : isNarrow
      ? 36
      : 44;
  const mkxiHeroDecFontSize = isNarrow ? 14 : 17;
  const mkxiCoreHitR = Math.round(dialSize * 0.34);

  const gyroSightEl = div()
    .id("deck-gyro-sight-chamber")
    .relative()
    .w_full()
    .h(tier1H)
    .overflow_hidden()
    .on_hover((over, cx) => {
      if (deck && Boolean(deck._visorDialHovered) !== Boolean(over)) {
        deck._visorDialHovered = Boolean(over);
        cx?.notify?.();
      }
    })
    // Centered Triple Solar Eclipse Chamber
    .child(
      div()
        .absolute()
        .inset_0()
        .flex()
        .items_center()
        .justify_center()
        .child(
          div()
            .id("deck-solar-eclipse-dial")
            .relative()
            .size(dialSize)
            .on_hover((over, cx) => {
              if (deck && Boolean(deck._visorDialHovered) !== Boolean(over)) {
                deck._visorDialHovered = Boolean(over);
                cx?.notify?.();
              }
            })
            // Orbit 1: Outer Total Context Corona Track (R = 166)
            .child(
              svg("mods/pi-deck/icons/eclipse/corona-track.svg")
                .absolute()
                .inset_0()
                .size(dialSize)
                .text_color("#161619"),
            )
            // Orbit 1: Compaction Gate Hairline Bead
            .child(
              div()
                .id("deck-corona-gate-bead")
                .absolute()
                .left(Math.round(gateX - 2.5))
                .top(Math.round(gateY - 2.5))
                .size(5)
                .rounded_full()
                .bg("#333338"),
            )
            // Orbit 1: Outer Continuous Corona Active Arc
            .when(coronaStep > 0, (el) =>
              el.child(
                svg(
                  `mods/pi-deck/icons/eclipse/corona-${String(coronaStep).padStart(2, "0")}.svg`,
                )
                  .absolute()
                  .inset_0()
                  .size(dialSize)
                  .text_color(ctxRingCol),
              ),
            )
            // Orbit 1: Leading Corona Tip Pearl
            .when(coronaStep > 0, (el) =>
              el.child(
                div()
                  .id("deck-corona-tip-pearl")
                  .absolute()
                  .left(Math.round(tipX - 3.5))
                  .top(Math.round(tipY - 3.5))
                  .size(7)
                  .rounded_full()
                  .bg("#f6f3ec")
                  .when(Boolean(motion.spring), (p) =>
                    p
                      .spring("left", { response: 220, damping: 0.84 })
                      .spring("top", { response: 220, damping: 0.84 }),
                  )
                  .when(!isPhaseLocked && canPulse, (p) =>
                    p.loop("opacity", {
                      from: 0.22,
                      to: 1.0,
                      period: 2800,
                      easing: "ease-in-out",
                    }),
                  )
                  .when(isPhaseLocked && canPulse, (p) =>
                    p.loop("opacity", {
                      from: 0.45,
                      to: 1.0,
                      period: 1100,
                      easing: "ease-in-out",
                    }),
                  ),
              ),
            )
            // Orbit 2: Middle COMPACT Remaining Headroom Track (R = 143)
            .child(
              svg("mods/pi-deck/icons/eclipse/compact-track.svg")
                .absolute()
                .inset_0()
                .size(dialSize)
                .text_color("#131316"),
            )
            // Orbit 2: Middle COMPACT Remaining Active Arc
            .when(compactStep > 0, (el) =>
              el.child(
                svg(
                  `mods/pi-deck/icons/eclipse/compact-${String(compactStep).padStart(2, "0")}.svg`,
                )
                  .absolute()
                  .inset_0()
                  .size(dialSize)
                  .text_color(compactRingCol),
              ),
            )
            // Orbit 2: Leading Compact Remaining Tip Pearl
            .when(compactStep > 0, (el) =>
              el.child(
                div()
                  .id("deck-compact-tip-pearl")
                  .absolute()
                  .left(Math.round(cmpTipX - 2.75))
                  .top(Math.round(cmpTipY - 2.75))
                  .size(5.5)
                  .rounded_full()
                  .bg(compactPearlCol)
                  .when(Boolean(motion.spring), (p) =>
                    p
                      .spring("left", { response: 220, damping: 0.84 })
                      .spring("top", { response: 220, damping: 0.84 }),
                  )
                  .when(!isPhaseLocked && canPulse, (p) =>
                    p.loop("opacity", {
                      from: 0.20,
                      to: 1.0,
                      period: 2800,
                      easing: "ease-in-out",
                    }),
                  ),
              ),
            )
            // Orbit 2: Depleted / Overdrive Warning Origin Pearl at 130°
            .when(compactStep === 0 && hasPct, (el) =>
              el.child(
                div()
                  .id("deck-compact-tip-pearl")
                  .absolute()
                  .left(Math.round(cmpOriginX - 2.75))
                  .top(Math.round(cmpOriginY - 2.75))
                  .size(5.5)
                  .rounded_full()
                  .bg("#d95450")
                  .when(canPulse, (p) =>
                    p.loop("opacity", {
                      from: 0.35,
                      to: 1.0,
                      period: 1200,
                      easing: "ease-in-out",
                    }),
                  ),
              ),
            )
            // Orbit 3: Inner Celestial Motion Orbit (R = 118, stable .id prevents stopwatch reset)
            .when(Boolean(isPhaseLocked && motion.spin), (el) =>
              el.child(
                div()
                  .id("deck-eclipse-comet-wrap")
                  .absolute()
                  .inset_0()
                  .flex()
                  .items_center()
                  .justify_center()
                  .child(
                    svg("mods/pi-deck/icons/eclipse/comet-orbit.svg")
                      .id("deck-eclipse-comet-svg")
                      .size(dialSize)
                      .text_color(phaseChromaticCol)
                      .spin(1800),
                  ),
              ),
            )
            .when(!isPhaseLocked || !motion.spin, (el) =>
              el.child(
                div()
                  .id("deck-eclipse-standby-wrap")
                  .absolute()
                  .inset_0()
                  .flex()
                  .items_center()
                  .justify_center()
                  .child(
                    svg("mods/pi-deck/icons/eclipse/standby-moonlet.svg")
                      .id("deck-eclipse-standby-svg")
                      .size(dialSize)
                      .text_color("#96cfc0")
                      .when(Boolean(motion.spin), (s) => s.spin(6800)),
                  ),
              ),
            )
            // Subtle Breathing Inner Aura Rim
            .child(
              div()
                .id("deck-eclipse-aura-rim")
                .absolute()
                .left(auraInset)
                .top(auraInset)
                .right(auraInset)
                .bottom(auraInset)
                .rounded_full()
                .border_1()
                .border_color(
                  isPhaseLocked
                    ? withAlpha(phaseChromaticCol, isDialHovered ? "99" : "58")
                    : isDialHovered
                      ? "#9ad4c5cc"
                      : "#84aca088",
                )
                .when(!isPhaseLocked && canPulse, (r) =>
                  r.loop("opacity", {
                    from: 0.14,
                    to: 0.96,
                    period: 2800,
                    easing: "ease-in-out",
                  }),
                )
                .when(isPhaseLocked && canPulse, (r) =>
                  r.loop("opacity", {
                    from: 0.35,
                    to: 1.0,
                    period: 1400,
                    easing: "ease-in-out",
                  }),
                ),
            )
            // Center Pure #040406 Solar Sanctuary
            .child(
              div()
                .absolute()
                .inset_0()
                .flex()
                .items_center()
                .justify_center()
                .child(
                  v_flex()
                    .items_center()
                    .gap(5)
                    .child(
                      h_flex()
                        .items_end()
                        .gap(0)
                        .child(
                          renderCrispText({
                            text: heroPctParts.intText,
                            font: displayFont(),
                            size: mkxiHeroFontSize,
                            weight: 800,
                            lineHeight: 0.9,
                            color: "#f5f2eb",
                          }),
                        )
                        .when(Boolean(heroPctParts.decText), (el) =>
                          el.child(
                            div()
                              .mb(2)
                              .font_family(monoFont())
                              .text_size(mkxiHeroDecFontSize)
                              .line_height(1.0)
                              .font_bold()
                              .text_color("#787774")
                              .child(heroPctParts.decText),
                          ),
                        )
                        .when(Boolean(heroPctParts.unitText), (el) =>
                          el.child(
                            div()
                              .mb(2)
                              .ml(1)
                              .font_family(monoFont())
                              .text_size(mkxiHeroDecFontSize)
                              .line_height(1.0)
                              .font_bold()
                              .text_color("#787774")
                              .child(heroPctParts.unitText),
                          ),
                        ),
                    )
                    // Token Ratio
                    .child(
                      div()
                        .font_family(monoFont())
                        .text_size(11)
                        .font_bold()
                        .line_height(1)
                        .text_color("#8c8a85")
                        .child(`${tokensText} / ${winText}`),
                    )
                    // Centered Corona Breath Bar
                    .child(
                      div()
                        .id("deck-eclipse-breath-bar")
                        .w(isPhaseLocked ? (isDialHovered ? 52 : 38) : (isDialHovered ? 46 : 26))
                        .h(3)
                        .rounded_full()
                        .bg(isPhaseLocked ? phaseChromaticCol : "#84aca0")
                        .when(Boolean(motion.spring), (b) =>
                          b.spring("width", { response: 240, damping: 0.82 }),
                        )
                        .when(!isPhaseLocked && canPulse, (b) =>
                          b.loop("opacity", {
                            from: 0.14,
                            to: 1.0,
                            period: 2800,
                            easing: "ease-in-out",
                          }),
                        )
                        .when(isPhaseLocked && canPulse, (b) =>
                          b.loop("opacity", {
                            from: 0.32,
                            to: 1.0,
                            period: 1200,
                            easing: "ease-in-out",
                          }),
                        ),
                    ),
                ),
            )
            // Optical Probe Zone 1: Center Core → Context & Compaction Popover
            .child(
              div()
                .absolute()
                .left(Math.max(0, Math.round(dialCx - mkxiCoreHitR)))
                .top(Math.max(0, Math.round(dialCy - mkxiCoreHitR)))
                .w(mkxiCoreHitR * 2)
                .h(mkxiCoreHitR * 2)
                .child(
                  wrapLazyLens({
                    id: "deck-visor-popover-ctx",
                    anchor: "top_left",
                    trigger: div()
                      .id("deck-visor-hit-ctx")
                      .w_full()
                      .h_full()
                      .rounded_full()
                      .cursor_pointer()
                      .hover((h) => h.bg("#ffffff06"))
                      .on_hover((over, cx) => {
                        if (deck && Boolean(deck._visorDialHovered) !== Boolean(over)) {
                          deck._visorDialHovered = Boolean(over);
                          cx?.notify?.();
                        }
                      }),
                    buildContent: buildCtxLens,
                  }),
                ),
            ),
        ),
    )
    // Clean Leica Viewfinder 4-Corner Pairings (Zero Clutter)
    .child(
      div()
        .absolute()
        .top(10)
        .left(12)
        .child(
          wrapLazyLens({
            id: "deck-visor-popover-tx",
            anchor: "top_left",
            trigger: txCalloutTrigger,
            buildContent: buildThrptLens,
          }),
        ),
    )
    .child(
      div()
        .absolute()
        .top(10)
        .right(12)
        .child(
          wrapLazyLens({
            id: "deck-visor-popover-cache",
            anchor: "top_left",
            trigger: hitCalloutTrigger,
            buildContent: buildCacheLens,
          }),
        ),
    )
    .child(
      h_flex()
        .absolute()
        .bottom(8)
        .left(12)
        .items_center()
        .gap(4)
        .child(div().size(5).rounded_full().bg(compactRingCol))
        .child(
          div()
            .font_family(monoFont())
            .text_size(8.5)
            .font_bold()
            .line_height(1)
            .text_color("#6e6d6a")
            .child("TO COMPACT"),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(11.5)
            .font_bold()
            .line_height(1)
            .text_color(fuelColor)
            .child(fuelValText || `${Math.round(compactRemainingRatio * 100)}%`),
        ),
    )
    .child(
      h_flex()
        .absolute()
        .bottom(8)
        .right(12)
        .items_baseline()
        .gap(4)
        .child(
          div()
            .font_family(monoFont())
            .text_size(8.5)
            .font_bold()
            .line_height(1)
            .text_color("#5e5d5a")
            .child("CMP AT"),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(11.5)
            .font_bold()
            .line_height(1)
            .text_color("#8a8884")
            .child(`${Math.round(gatePct)}%`),
        ),
    );

  const upperSplitEl = hasSplitRack
    ? h_flex()
        .w_full()
        .px(7)
        .pt(6)
        .pb(4)
        .gap(6)
        .items_center()
        .bg("#040406")
        .child(gyroSightEl.flex_1().min_w(0))
        .child(div().flex_none().w(rightRackWidth).child(rightRackEl))
    : v_flex()
        .w_full()
        .bg("#040406")
        .child(gyroSightEl.w_full())
        .when(Boolean(rightRackEl), (el) =>
          el.child(div().w_full().px(7).pb(6).child(rightRackEl)),
        );

  return v_flex()
    .id("deck-monolithic-visor")
    .relative()
    .w_full()
    .bg("#040406")
    .overflow_hidden()
    // Subtle 1px top inner shadow for flush viewport recess
    .child(div().absolute().top(0).left(0).right(0).h(1).bg("#000000aa"))
    // ═══ UPPER · MK-XI Solar Eclipse Zero-Cut-Line Reactor ═══════════════
    .child(upperSplitEl)
    // ═══ DRIVE BRIDGE · Seamless Full-Bleed Mode Bridge Slot ═════════════
    .when(Boolean(driveBridgeEl), (el) =>
      el.child(
        div()
          .id("deck-drive-mode-bridge")
          .w_full()
          .bg("#040406")
          .child(driveBridgeEl),
      ),
    )
    // ═══ MIDDLE · Model Strip ════════════════════════════════════════════
    .when(Boolean(modelStripEl), (el) =>
      el.child(
        div()
          .w_full()
          .border_t(1)
          .border_color("#1d1d20")
          .bg("#040406")
          .child(modelStripEl),
      ),
    )
    // ═══ LOWER · 3-Column Telemetry Triad (COST | TTFT | TOOLS) ══════════
    .child((() => {
      const ttftValueText =
        ttftMs !== null ? `${ttftParts.num}${ttftParts.unit || ""}` : "—";

      const costColEl = v_flex()
        .id("deck-burn-ledger")
        .flex_1()
        .min_w(0)
        .pr(10)
        .gap(3)
        .cursor_pointer()
        .hover((h) => h.opacity(0.85))
        .on_click(() => {
          if (openLedgerFn) openLedgerFn();
        })
        .child(
          h_flex()
            .gap(4)
            .items_center()
            .child(
              div()
                .size(5)
                .rounded_full()
                .bg(resolvedCostNum > 0 ? "#e08b58" : "#3a3936"),
            )
            .child(
              div()
                .font_family(monoFont())
                .text_size(9)
                .font_bold()
                .line_height(1)
                .text_color("#767572")
                .child("COST"),
            ),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(15.5)
            .font_bold()
            .line_height(1)
            .text_color("#f5f2eb")
            .child(costShortDisplay),
        );

      const ttftTurnColEl = div()
        .flex_1()
        .min_w(0)
        .child(
          wrapLazyLens({
            id: "deck-visor-popover-counters",
            anchor: "top_left",
            trigger: v_flex()
              .id("deck-counters-well")
              .w_full()
              .px(10)
              .gap(3)
              .cursor_pointer()
              .hover((h) => h.opacity(0.85))
              .child(
                div()
                  .id("deck-turn-chrono-cell")
                  .font_family(monoFont())
                  .text_size(9)
                  .font_bold()
                  .line_height(1)
                  .text_color(isWorking ? phaseChromaticCol : "#767572")
                  .child(`TTFT · ${turnLabel}`),
              )
              .child(
                h_flex()
                  .id("deck-ttft-matrix-cell")
                  .items_baseline()
                  .gap(0)
                  .child(
                    div()
                      .font_family(monoFont())
                      .text_size(15.5)
                      .font_bold()
                      .line_height(1)
                      .text_color(ttftMs !== null ? "#f5f2eb" : "#585754")
                      .child(ttftValueText),
                  )
                  .when(Boolean(liveTurnElapsedText), (el) =>
                    el.child(
                      div()
                        .font_family(monoFont())
                        .text_size(12)
                        .font_bold()
                        .line_height(1)
                        .text_color("#c8c5be")
                        .child(` · ${liveTurnElapsedText}`),
                    ),
                  ),
              ),
            buildContent: buildDiagnosticsLens,
          }),
        );

      const toolsColEl = v_flex()
        .id("deck-tool-firepower-cell")
        .flex_none()
        .min_w(64)
        .pl(10)
        .items_end()
        .gap(3)
        .child(
          div()
            .font_family(monoFont())
            .text_size(9)
            .font_bold()
            .line_height(1)
            .text_color("#767572")
            .child("TOOLS"),
        )
        .child(
          h_flex()
            .items_baseline()
            .gap(0)
            .child(
              div()
                .font_family(monoFont())
                .text_size(15.5)
                .font_bold()
                .line_height(1)
                .text_color("#f5f2eb")
                .child(String(resolvedToolCalls)),
            )
            .when(resolvedToolErrors > 0, (el) =>
              el.child(
                div()
                  .font_family(monoFont())
                  .text_size(12.5)
                  .font_bold()
                  .line_height(1)
                  .text_color("#c95956")
                  .child(` !${resolvedToolErrors}`),
              ),
            ),
        );

      const triadRowEl = h_flex()
        .w_full()
        .h(54)
        .px(12)
        .py(6)
        .items_center()
        .border_t(1)
        .border_b(1)
        .border_color("#1d1d20")
        .bg("#040406")
        .child(costColEl)
        .child(div().w(1).h(26).flex_none().bg("#1d1d20"))
        .child(ttftTurnColEl)
        .child(div().w(1).h(26).flex_none().bg("#1d1d20"))
        .child(toolsColEl);

      if (actionKeysEl) {
        return v_flex()
          .w_full()
          .bg("#040406")
          .child(triadRowEl)
          .child(
            h_flex()
              .w_full()
              .px(12)
              .py(5)
              .bg("#040406")
              .justify_end()
              .child(actionKeysEl),
          );
      }

      return triadRowEl;
    })());
}
