import { div, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  MONOLITH_SURFACE,
  withAlpha,
  monoFont,
  getCachedLinearGradient,
  buildStrokePath,
  buildPolygonFill,
  renderSlashOverlay,
} from "./chrome_primitives.js";
import {
  renderDiamondGlyph,
  paintFacetedJewelCanvas,
} from "./lens_primitives.js";

const SHAPE_CACHE_MAX = 64;
const _slashCache = new Map();

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, Number(val) || 0));
}

function pt(x, y) {
  return [`${Number(x).toFixed(1)}%`, `${Number(y).toFixed(1)}%`];
}

function canUsePaint(canPaint) {
  return Boolean(canPaint && globalThis.window?.paint_path);
}

function paintPath(path, bg) {
  return globalThis.window.paint_path(path, bg).absolute().inset_0();
}

function resolveLinearGrad(angle, fillFrom, fillTo) {
  if (fillTo && fillTo !== fillFrom && Background?.linear_gradient) {
    return getCachedLinearGradient(angle, fillFrom, fillTo, "oklab");
  }
  return fillFrom;
}

function getCachedSlashBg(color, width, interval) {
  if (!Background?.pattern_slash) return null;
  const key = `${color}|${width}|${interval}`;
  if (_slashCache.has(key)) {
    const hit = _slashCache.get(key);
    _slashCache.delete(key);
    _slashCache.set(key, hit);
    return hit;
  }
  if (_slashCache.size >= SHAPE_CACHE_MAX) {
    const oldest = _slashCache.keys().next().value;
    if (oldest !== undefined) _slashCache.delete(oldest);
  }
  const bg = Background.pattern_slash(color, width, interval);
  _slashCache.set(key, bg);
  return bg;
}

function buildClosedPolyStroke(verts, width) {
  return buildStrokePath(verts, width, true);
}

/**
 * 1. MK-X // BAUHAUS CHRONOGRAPH Orthogonal Sector Cartridge Shell.
 * Clean zero-jaggy surface with crisp border and precision circular working dot.
 */
export function renderSectorCartridgeShell({
  cutX = 4.5,
  cutY = 18,
  fillFrom = "#06070a",
  fillTo = "#040406",
  borderCol = "#1f2129",
  spineCol = "#e35d3c",
  active = false,
  working = false,
  workingCol = null,
  busBreath = null,
  canPaint = true,
} = {}) {
  const workIndicatorCol = workingCol || "#e08b58";
  const strokeCol = active ? withAlpha(spineCol, "b8") : borderCol;

  return div()
    .absolute()
    .inset_0()
    .bg(fillFrom)
    .border_1()
    .border_color(strokeCol)
    .when(working, (el) =>
      el.child(
        div()
          .absolute()
          .top(6)
          .right(8)
          .size(6)
          .rounded_full()
          .bg(workIndicatorCol),
      ),
    );
}

/**
 * 2. Parallelogram / Double-Bevel Slanted Unit Sync Pod Shell
 * Polygon: (skewPct, 0) -> (100, 0) -> (100-skewPct, 100) -> (0, 100)
 */
export function renderSlantedPodShell({
  skewPct = 7,
  fillFrom = "#06070a",
  fillTo = "#040406",
  borderCol = "#ffffff1a",
  accentCol = null,
  glowCol = null,
  engaged = false,
  canPaint = true,
} = {}) {
  const sk = clamp(skewPct, 0, 28);
  const usePaint = canUsePaint(canPaint);
  const solidFill = engaged ? accentCol || MONOLITH_SURFACE.engagedBg : fillFrom;
  const strokeCol = engaged
    ? accentCol
      ? "#ffffff8c"
      : "#ffffffaa"
    : borderCol;
  const notchCol = engaged
    ? "#05070b99"
    : accentCol
      ? withAlpha(accentCol, "cc")
      : "#ffffff40";

  if (!usePaint) {
    return div()
      .absolute()
      .inset_0()
      .bg(solidFill)
      .border_1()
      .border_color(strokeCol)
      .child(div().absolute().left(4).top(0).w(8).h(2).bg(notchCol))
      .child(div().absolute().right(4).bottom(0).w(8).h(2).bg(notchCol));
  }

  const ix = 0.25;
  const iy = 0.5;
  const verts = [
    pt(sk + ix, iy),
    pt(100 - ix, iy),
    pt(100 - sk - ix, 100 - iy),
    pt(ix, 100 - iy),
  ];
  const polyFill = buildPolygonFill(verts);
  const polyStroke = buildClosedPolyStroke(verts, engaged ? 1.35 : 1.0);

  // Crisp 2px mechanical docking notches on top-left and bottom-right edges
  const tlNotchX0 = clamp(sk + 2.0, ix, 90);
  const tlNotchX1 = clamp(sk + 11.0, tlNotchX0 + 2, 95);
  const brNotchX1 = clamp(100 - sk - 2.0, 10, 100 - ix);
  const brNotchX0 = clamp(100 - sk - 11.0, 5, brNotchX1 - 2);
  const topLeftNotch = buildStrokePath(
    [pt(tlNotchX0, 2.8), pt(tlNotchX1, 2.8)],
    2.0,
    false,
  );
  const bottomRightNotch = buildStrokePath(
    [pt(brNotchX0, 97.2), pt(brNotchX1, 97.2)],
    2.0,
    false,
  );

  return div()
    .absolute()
    .inset_0()
    .when(Boolean(polyFill), (el) => el.child(paintPath(polyFill, solidFill)))
    .when(Boolean(polyStroke), (el) => el.child(paintPath(polyStroke, strokeCol)))
    .when(Boolean(topLeftNotch), (el) => el.child(paintPath(topLeftNotch, notchCol)))
    .when(Boolean(bottomRightNotch), (el) =>
      el.child(paintPath(bottomRightNotch, notchCol)),
    );
}

/**
 * 3. Heavy 45° Armored Weapon Bay Pod Shell
 * Chamfered top-left AND bottom-right corners:
 * (cutX, 0) -> (100, 0) -> (100, 100-cutY) -> (100-cutX, 100) -> (0, 100) -> (0, cutY)
 */
export function renderOrdnancePodShell({
  cutX = 12,
  cutY = 22,
  fillFrom = "#0a0a0e",
  fillTo = "#060608",
  borderCol = "#ffffff1c",
  accentCol = "#e35d3c",
  active = false,
  canPaint = true,
} = {}) {
  const cx = clamp(cutX, 2, 40);
  const cy = clamp(cutY, 4, 48);
  const usePaint = canUsePaint(canPaint);
  const outlineCol = active ? withAlpha(accentCol, "b8") : borderCol;
  const capCol = active ? accentCol : withAlpha(accentCol, "aa");

  if (!usePaint) {
    return div()
      .absolute()
      .inset_0()
      .bg(fillFrom)
      .border_1()
      .border_color(outlineCol)
      .child(div().absolute().left(0).right(0).top(0).h(2).bg(capCol))
      .child(
        div()
          .absolute()
          .left(1)
          .right(1)
          .bottom(1)
          .h(8)
          .bg("#040507aa")
          .child(div().absolute().left(0).right(0).top(0).h(1).bg("#ffffff10")),
      )
      .child(
        div()
          .absolute()
          .top(4)
          .right(4)
          .w(4)
          .h(4)
          .child(div().absolute().top(0).left(0).right(0).h(1).bg(capCol))
          .child(div().absolute().top(0).bottom(0).right(0).w(1).bg(capCol)),
      );
  }

  const ix = 0.25;
  const iy = 0.4;
  const verts = [
    pt(cx, iy),
    pt(100 - ix, iy),
    pt(100 - ix, 100 - cy),
    pt(100 - cx, 100 - iy),
    pt(ix, 100 - iy),
    pt(ix, cy),
  ];
  const polyFill = buildPolygonFill(verts);
  const polyStroke = buildClosedPolyStroke(verts, active ? 1.35 : 1.0);
  const fillBg = resolveLinearGrad(165, fillFrom, fillTo);
  const topCapBar = buildStrokePath(
    [pt(cx, iy + 0.9), pt(100 - ix, iy + 0.9)],
    2.0,
    false,
  );
  const tlChamferAccent = active
    ? buildStrokePath([verts[5], verts[0]], 1.4, false)
    : null;
  const brChamferAccent = active
    ? buildStrokePath([verts[2], verts[3]], 1.2, false)
    : null;

  // Clipped bottom ammo-rail band matching the bottom-right chamfer slope
  const railCut = clamp(cx * 0.55, 2, 24);
  const railVerts = [
    pt(0, 0),
    pt(100, 0),
    pt(100 - railCut, 100),
    pt(0, 100),
  ];
  const ammoRailPoly = buildPolygonFill(railVerts);

  return div()
    .absolute()
    .inset_0()
    .when(Boolean(polyFill), (el) => el.child(paintPath(polyFill, fillBg)))
    // Recessed bottom ammo-rail band (8px high, #040507aa)
    .child(
      div()
        .absolute()
        .left(1)
        .right(1)
        .bottom(1)
        .h(8)
        .when(Boolean(ammoRailPoly), (el) =>
          el.child(paintPath(ammoRailPoly, "#040507aa")),
        )
        .when(!ammoRailPoly, (el) => el.bg("#040507aa"))
        .child(div().absolute().left(0).right(0).top(0).h(1).bg("#ffffff10")),
    )
    .when(Boolean(polyStroke), (el) => el.child(paintPath(polyStroke, outlineCol)))
    // Top 2px accent armor cap bar
    .when(Boolean(topCapBar), (el) => el.child(paintPath(topCapBar, capCol)))
    .when(Boolean(tlChamferAccent), (el) =>
      el.child(paintPath(tlChamferAccent, accentCol)),
    )
    .when(Boolean(brChamferAccent), (el) =>
      el.child(paintPath(brChamferAccent, withAlpha(accentCol, "cc"))),
    )
    // Crisp 4px corner registration notch (top-right inner L-mark)
    .child(
      div()
        .absolute()
        .top(4)
        .right(4)
        .w(4)
        .h(4)
        .child(
          div()
            .absolute()
            .top(0)
            .left(0)
            .right(0)
            .h(1)
            .bg(active ? accentCol : "#ffffff44"),
        )
        .child(
          div()
            .absolute()
            .top(0)
            .bottom(0)
            .right(0)
            .w(1)
            .bg(active ? accentCol : "#ffffff44"),
        ),
    )
    // Crisp 4px bottom-left armor datum tick
    .child(
      div()
        .absolute()
        .bottom(3)
        .left(4)
        .w(4)
        .h(2)
        .bg(withAlpha(accentCol, active ? "ee" : "66")),
    );
}

function normalizeRoleKey(roleId) {
  const id = String(roleId ?? "").trim().toLowerCase();
  if (id === "scout" || id === "sct") return "scout";
  if (id === "implementer" || id === "impl" || id === "imp") return "implementer";
  if (id === "reviewer" || id === "rev" || id === "verify") return "reviewer";
  return "custom";
}

function arcPoints(cx, cy, r, startDeg, endDeg, steps) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const deg = startDeg + ((endDeg - startDeg) * i) / steps;
    const rad = (deg * Math.PI) / 180;
    out.push(pt(cx + r * Math.cos(rad), cy + r * Math.sin(rad)));
  }
  return out;
}

/**
 * 4. Custom PathBuilder Vector Mecha Role Emblem
 * scout/sct: Radar Sweep Fan
 * implementer/impl/imp: Twin Forged Armor Pincers / Anvil Diamond
 * reviewer/rev/verify: Optical Prism Reticle
 * custom: Hexagonal Core Prism
 */
export function renderRoleEmblemVector({
  roleId,
  color = "#e35d3c",
  size = 18,
  active = false,
  canPaint = true,
} = {}) {
  const kind = normalizeRoleKey(roleId);
  const usePaint = canUsePaint(canPaint);

  if (!usePaint) {
    const glyph =
      kind === "scout" ? "◈" : kind === "implementer" ? "◆" : "◇";
    return div()
      .relative()
      .size(size)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .font_family(monoFont())
      .text_size(Math.max(9, Math.round(size * 0.78)))
      .line_height(1)
      .text_color(color)
      .child(glyph);
  }

  const layers = [];
  const mainStrokeW = active ? 1.5 : 1.2;
  const dimCol = withAlpha(color, active ? "88" : "52");
  const fillSoft = withAlpha(color, active ? "5c" : "30");

  if (kind === "scout") {
    // Outer partial radar octagon/arc ring (open sweep segment on bottom-left)
    const outerArc = buildStrokePath(arcPoints(50, 50, 42, -145, 130, 8), mainStrokeW, false);
    // 60° wedge fill sweeping upper-right quadrant
    const wedgeVerts = [pt(50, 50), ...arcPoints(50, 50, 40, -72, -12, 4)];
    const wedgeFill = buildPolygonFill(wedgeVerts);
    const wedgeEdge = buildStrokePath(
      [wedgeVerts[0], wedgeVerts[1]],
      1.3,
      false,
    );
    // Crosshair ticks
    const tickN = buildStrokePath([pt(50, 4), pt(50, 20)], 1.0, false);
    const tickS = buildStrokePath([pt(50, 80), pt(50, 96)], 1.0, false);
    const tickW = buildStrokePath([pt(4, 50), pt(20, 50)], 1.0, false);
    const tickE = buildStrokePath([pt(80, 50), pt(96, 50)], 1.0, false);
    // Center beacon diamond
    const beacon = buildPolygonFill([
      pt(50, 39),
      pt(61, 50),
      pt(50, 61),
      pt(39, 50),
    ]);

    if (wedgeFill) layers.push(paintPath(wedgeFill, fillSoft));
    if (outerArc) layers.push(paintPath(outerArc, dimCol));
    if (wedgeEdge) layers.push(paintPath(wedgeEdge, color));
    if (tickN) layers.push(paintPath(tickN, dimCol));
    if (tickS) layers.push(paintPath(tickS, dimCol));
    if (tickW) layers.push(paintPath(tickW, dimCol));
    if (tickE) layers.push(paintPath(tickE, dimCol));
    if (beacon) layers.push(paintPath(beacon, color));
  } else if (kind === "implementer") {
    // Twin forged armor pincers framing a sharp anvil diamond core
    const leftBladeVerts = [
      pt(42, 12),
      pt(27, 12),
      pt(7, 50),
      pt(27, 88),
      pt(42, 88),
      pt(24, 50),
    ];
    const rightBladeVerts = [
      pt(58, 12),
      pt(73, 12),
      pt(93, 50),
      pt(73, 88),
      pt(58, 88),
      pt(76, 50),
    ];
    const coreVerts = [pt(50, 25), pt(65, 50), pt(50, 75), pt(35, 50)];

    const leftFill = buildPolygonFill(leftBladeVerts);
    const leftStroke = buildClosedPolyStroke(leftBladeVerts, 1.15);
    const rightFill = buildPolygonFill(rightBladeVerts);
    const rightStroke = buildClosedPolyStroke(rightBladeVerts, 1.15);
    const coreFill = buildPolygonFill(coreVerts);
    const coreStroke = buildClosedPolyStroke(coreVerts, 1.2);

    if (leftFill) layers.push(paintPath(leftFill, fillSoft));
    if (leftStroke) layers.push(paintPath(leftStroke, color));
    if (rightFill) layers.push(paintPath(rightFill, fillSoft));
    if (rightStroke) layers.push(paintPath(rightStroke, color));
    if (coreFill) layers.push(paintPath(coreFill, active ? color : withAlpha(color, "bb")));
    if (coreStroke) layers.push(paintPath(coreStroke, color));
  } else if (kind === "reviewer") {
    // Optical prism reticle: nested rotated diamonds + sight ticks + aperture
    const outerVerts = [pt(50, 8), pt(92, 50), pt(50, 92), pt(8, 50)];
    const innerVerts = [pt(50, 24), pt(76, 50), pt(50, 76), pt(24, 50)];
    const apertureVerts = [pt(50, 41), pt(59, 50), pt(50, 59), pt(41, 50)];

    const outerStroke = buildClosedPolyStroke(outerVerts, mainStrokeW);
    const innerFill = buildPolygonFill(innerVerts);
    const innerStroke = buildClosedPolyStroke(innerVerts, 1.1);
    const apertureFill = buildPolygonFill(apertureVerts);
    const sightL = buildStrokePath([pt(2, 50), pt(22, 50)], 1.25, false);
    const sightR = buildStrokePath([pt(78, 50), pt(98, 50)], 1.25, false);
    const sightT = buildStrokePath([pt(50, 2), pt(50, 22)], 1.25, false);
    const sightB = buildStrokePath([pt(50, 78), pt(50, 98)], 1.25, false);

    if (innerFill) layers.push(paintPath(innerFill, fillSoft));
    if (outerStroke) layers.push(paintPath(outerStroke, dimCol));
    if (innerStroke) layers.push(paintPath(innerStroke, color));
    if (sightL) layers.push(paintPath(sightL, color));
    if (sightR) layers.push(paintPath(sightR, color));
    if (sightT) layers.push(paintPath(sightT, color));
    if (sightB) layers.push(paintPath(sightB, color));
    if (apertureFill) layers.push(paintPath(apertureFill, color));
  } else {
    // Hexagonal Core Prism
    const hexVerts = [
      pt(50, 8),
      pt(88, 28),
      pt(88, 72),
      pt(50, 92),
      pt(12, 72),
      pt(12, 28),
    ];
    const coreVerts = [
      pt(50, 29),
      pt(70, 40),
      pt(70, 60),
      pt(50, 71),
      pt(30, 60),
      pt(30, 40),
    ];
    const hexStroke = buildClosedPolyStroke(hexVerts, mainStrokeW);
    const coreFill = buildPolygonFill(coreVerts);
    const coreStroke = buildClosedPolyStroke(coreVerts, 1.0);
    const ribT = buildStrokePath([hexVerts[0], coreVerts[0]], 1.0, false);
    const ribBR = buildStrokePath([hexVerts[2], coreVerts[2]], 1.0, false);
    const ribBL = buildStrokePath([hexVerts[4], coreVerts[4]], 1.0, false);

    if (coreFill) layers.push(paintPath(coreFill, active ? color : fillSoft));
    if (hexStroke) layers.push(paintPath(hexStroke, color));
    if (coreStroke) layers.push(paintPath(coreStroke, active ? color : dimCol));
    if (ribT) layers.push(paintPath(ribT, dimCol));
    if (ribBR) layers.push(paintPath(ribBR, dimCol));
    if (ribBL) layers.push(paintPath(ribBL, dimCol));
  }

  let container = div().relative().size(size).flex_none();
  for (let i = 0; i < layers.length; i++) {
    container = container.child(layers[i]);
  }
  return container;
}

/**
 * 5. 45° Chamfered Fire-Control Safety Toggle Shell
 * Polygon: (8, 0) -> (100, 0) -> (92, 100) -> (0, 100)
 */
export function renderArmedToggleShell({
  fillCol = "#e35d3c",
  stripeCol = "#00000028",
  borderCol = "#ffffff44",
  active = true,
  canPaint = true,
} = {}) {
  const usePaint = canUsePaint(canPaint);

  if (!usePaint) {
    return div()
      .absolute()
      .inset_0()
      .bg(fillCol)
      .border_1()
      .border_color(borderCol)
      .child(
        div()
          .absolute()
          .left(0)
          .right(0)
          .top(0)
          .h(1)
          .bg(active ? "#ffffff66" : "#ffffff24"),
      );
  }

  const ix = 0.4;
  const iy = 0.8;
  const verts = [
    pt(8 + ix, iy),
    pt(100 - ix, iy),
    pt(92 - ix, 100 - iy),
    pt(ix, 100 - iy),
  ];
  const polyFill = buildPolygonFill(verts);
  const polyStroke = buildClosedPolyStroke(verts, active ? 1.3 : 1.0);
  const specularRim = buildStrokePath([verts[0], verts[1]], 1.2, false);
  const slashBg = stripeCol ? getCachedSlashBg(stripeCol, 1.4, 7) : null;

  return div()
    .absolute()
    .inset_0()
    .when(Boolean(polyFill), (el) => el.child(paintPath(polyFill, fillCol)))
    .when(Boolean(polyFill && slashBg), (el) =>
      el.child(paintPath(polyFill, slashBg)),
    )
    .when(!polyFill && Boolean(stripeCol), (el) =>
      el.child(renderSlashOverlay(stripeCol, 1.4, 7)),
    )
    .when(Boolean(polyStroke), (el) => el.child(paintPath(polyStroke, borderCol)))
    .when(Boolean(specularRim), (el) =>
      el.child(paintPath(specularRim, active ? "#ffffff66" : "#ffffff24")),
    );
}

/**
 * 6. Compact Mini Oscilloscope / Sync-Rate Heartbeat ECG Wave
 */
export function renderMiniHeartbeatWave({
  series = [],
  color = "#e35d3c",
  active = false,
  width = 44,
  height = 14,
  canPaint = true,
} = {}) {
  const usePaint = canUsePaint(canPaint);

  if (!active) {
    if (!usePaint) {
      return div()
        .relative()
        .w(width)
        .h(height)
        .flex_none()
        .opacity(0.28)
        .child(
          div()
            .absolute()
            .left(1)
            .right(1)
            .top(Math.floor(height / 2))
            .h(1)
            .bg(color),
        )
        .child(
          div()
            .absolute()
            .left(Math.floor(width / 2))
            .top(Math.floor(height * 0.32))
            .w(1)
            .h(Math.max(3, Math.round(height * 0.36)))
            .bg(color),
        );
    }

    const baseLine = buildStrokePath([pt(2, 50), pt(98, 50)], 1.0, false);
    const midTick = buildStrokePath([pt(50, 32), pt(50, 68)], 1.0, false);
    return div()
      .relative()
      .w(width)
      .h(height)
      .flex_none()
      .opacity(0.28)
      .when(Boolean(baseLine), (el) => el.child(paintPath(baseLine, color)))
      .when(Boolean(midTick), (el) => el.child(paintPath(midTick, color)));
  }

  // Active: normalize real series or use crisp 7-point stepped live pulse
  let rawPts = null;
  if (Array.isArray(series) && series.length >= 2) {
    const nums = series.map((v) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    });
    const minV = Math.min(...nums);
    const maxV = Math.max(...nums);
    const span = maxV - minV;
    rawPts = nums.map((v, idx) => {
      const x = 3 + (88 * idx) / (nums.length - 1);
      const y = span > 0 ? 84 - ((v - minV) / span) * 68 : 50;
      return [x, y];
    });
  } else {
    rawPts = [
      [3, 56],
      [20, 56],
      [32, 20],
      [44, 82],
      [58, 40],
      [72, 56],
      [91, 56],
    ];
  }

  const lastPt = rawPts[rawPts.length - 1];
  const dotTop = Math.max(0, Math.round((lastPt[1] / 100) * height - 1.5));

  if (!usePaint) {
    return div()
      .relative()
      .w(width)
      .h(height)
      .flex_none()
      .child(
        div()
          .absolute()
          .left(1)
          .right(4)
          .top(Math.floor(height / 2))
          .h(1)
          .bg(color),
      )
      .child(div().absolute().right(0).top(dotTop).size(3).bg(color));
  }

  const linePts = rawPts.map(([x, y]) => pt(x, y));
  const areaPts = [
    pt(rawPts[0][0], 92),
    ...linePts,
    pt(rawPts[rawPts.length - 1][0], 92),
  ];
  const areaFill = buildPolygonFill(areaPts);
  const glowPath = buildStrokePath(linePts, 2.8, false);
  const wavePath = buildStrokePath(linePts, 1.35, false);

  return div()
    .relative()
    .w(width)
    .h(height)
    .flex_none()
    .when(Boolean(areaFill), (el) =>
      el.child(paintPath(areaFill, withAlpha(color, "22"))),
    )
    .when(Boolean(glowPath), (el) =>
      el.child(paintPath(glowPath, withAlpha(color, "30"))),
    )
    .when(Boolean(wavePath), (el) => el.child(paintPath(wavePath, color)))
    // Right-edge live dot (0px corners)
    .child(div().absolute().right(0).top(dotTop).size(3).bg(color));
}

/**
 * 7. Discrete Rectangular Armor / Fuel / Ammo Pip Bar (0px corners)
 */
export function renderDiscretePipBar({
  filled = 0,
  total = 6,
  activeCol = "#e35d3c",
  emptyCol = "#ffffff14",
  warnCol = null,
  warnFrom = null,
  height = 3.5,
  gap = 2,
} = {}) {
  const count = Math.max(0, Math.floor(Number(total) || 0));
  const fillCount = Math.max(0, Math.min(count, Math.round(Number(filled) || 0)));
  let row = h_flex().w_full().items_center().gap(gap);
  for (let i = 0; i < count; i++) {
    const isFilled = i < fillCount;
    const isWarn =
      isFilled && warnCol != null && warnFrom != null && i >= warnFrom;
    const col = isFilled ? (isWarn ? warnCol : activeCol) : emptyCol;
    row = row.child(div().flex_1().h(height).bg(col));
  }
  return row;
}

/**
 * 8. Deterministic Binary-Split Diff Treemap Layout (pure, zero GPUI usage)
 * Returns rects normalized to [0..100] percentage coordinates.
 */
export function computeDiffTreemapRects(files, opts = {}) {
  if (!Array.isArray(files) || files.length === 0) return [];
  const maxTiles = Math.max(1, Math.floor(Number(opts?.maxTiles) || 9));

  const weighted = files.map((file, idx) => {
    const added = Math.max(0, Number(file?.added) || 0);
    const removed = Math.max(0, Number(file?.removed) || 0);
    const weight = Math.max(1, added + removed);
    return {
      item: file,
      isOverflow: false,
      weight,
      key: String(file?.key ?? ""),
      idx,
    };
  });

  weighted.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    const kc = a.key.localeCompare(b.key);
    if (kc !== 0) return kc;
    return a.idx - b.idx;
  });

  let tiles;
  if (weighted.length > maxTiles) {
    const keepCount = maxTiles - 1;
    const kept = weighted.slice(0, keepCount);
    const rest = weighted.slice(keepCount);
    const overflowWeight = rest.reduce((acc, entry) => acc + entry.weight, 0);
    const overflowTile = {
      item: {
        isOverflow: true,
        count: rest.length,
        files: rest.map((entry) => entry.item),
        weight: overflowWeight,
      },
      isOverflow: true,
      weight: overflowWeight,
      key: "",
      idx: weighted.length,
    };
    // Keep overflow anchored last so binary-split parks it neatly in the bottom-right corner
    // instead of sorting it into the middle of the primary armor mosaic.
    tiles = [...kept, overflowTile];
  } else {
    tiles = weighted;
  }

  const totalWeight = tiles.reduce((acc, t) => acc + t.weight, 0);
  const out = [];

  function subdivide(slice, x, y, w, h) {
    if (slice.length === 0) return;
    if (slice.length === 1) {
      const only = slice[0];
      out.push({
        item: only.item,
        isOverflow: only.isOverflow,
        weight: only.weight,
        sharePct: (only.weight / totalWeight) * 100,
        xPct: x,
        yPct: y,
        wPct: w,
        hPct: h,
      });
      return;
    }

    let sum = 0;
    for (let i = 0; i < slice.length; i++) sum += slice[i].weight;
    const target = sum / 2;

    let acc = 0;
    let splitIdx = 1;
    let bestDiff = Infinity;
    for (let i = 0; i < slice.length - 1; i++) {
      acc += slice[i].weight;
      const diff = Math.abs(acc - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        splitIdx = i + 1;
      }
    }

    let leftSum = 0;
    for (let i = 0; i < splitIdx; i++) leftSum += slice[i].weight;
    const ratio = leftSum / sum;
    const leftSlice = slice.slice(0, splitIdx);
    const rightSlice = slice.slice(splitIdx);

    if (w >= h) {
      const leftW = w * ratio;
      subdivide(leftSlice, x, y, leftW, h);
      subdivide(rightSlice, x + leftW, y, w - leftW, h);
    } else {
      const topH = h * ratio;
      subdivide(leftSlice, x, y, w, topH);
      subdivide(rightSlice, x, y + topH, w, h - topH);
    }
  }

  subdivide(tiles, 0, 0, 100, 100);
  return out;
}

/**
 * 9. MK-X // BAUHAUS CHRONOGRAPH Orthogonal Skill Chip Shell.
 * Clean zero-jaggy orthogonal surface.
 */
export function renderSkillChipShell({
  status = "full",
  accentCol = "#84aca0",
  canPaint = true,
} = {}) {
  const mode =
    status === "partial"
      ? "partial"
      : status === "compacted"
        ? "compacted"
        : "full";
  const isFull = mode === "full";
  const isPartial = mode === "partial";
  const amberCol = "#9499a3";
  const borderCol = isFull
    ? withAlpha(accentCol, "78")
    : isPartial
      ? withAlpha(amberCol, "72")
      : "#1d212d";

  return div()
    .absolute()
    .inset_0()
    .bg("#06070b")
    .border_1()
    .border_color(borderCol);
}

/**
 * 10. MK-X // BAUHAUS CHRONOGRAPH Architectural Ordnance Cell.
 * Eyebrow role dot + label, bold 15px metric, bottom centered capsule light-bar.
 */
export function renderOrdnanceSwitchKey({
  id,
  code,
  liveCount = 0,
  queuedCount = 0,
  blockedCount = 0,
  settledCount = 0,
  accentCol = "#e35d3c",
  blockedCol = "#c95956",
  hovered = false,
  height = 54,
  mp = null,
  onClick,
  onMouseDown,
  onHover,
} = {}) {
  const live = Math.max(0, Number(liveCount) || 0);
  const queued = Math.max(0, Number(queuedCount) || 0);
  const blocked = Math.max(0, Number(blockedCount) || 0);
  const settled = Math.max(0, Number(settledCount) || 0);
  const isBlocked = blocked > 0;
  const hasLive = live > 0 || isBlocked;
  const isQueuedOnly = !hasLive && queued > 0;
  const lampCol = isBlocked ? blockedCol : accentCol;
  const isHovered = Boolean(hovered);
  const canSpin = mp ? Boolean(mp.spin) : true;
  const canSpring = mp ? Boolean(mp.spring) : true;
  const canPulse = mp ? Boolean(mp.pulse ?? (mp.ambient || mp.enabled)) : true;

  const roleEyebrow =
    code === "SCT"
      ? "SCOUT"
      : code === "IMP"
        ? "IMPLEMENT"
        : code === "REV"
          ? "REVIEW"
          : code === "VER"
            ? "VERIFY"
            : String(code ?? "");

  const metricText = isBlocked
    ? `!${blocked}`
    : live > 0
      ? `${live} LIVE`
      : queued > 0
        ? `${queued} QUE`
        : settled > 0
          ? String(settled)
          : "—";

  const metricCol = isBlocked
    ? blockedCol
    : live > 0
      ? lampCol
      : queued > 0
        ? "#949ba8"
        : settled > 0
          ? "#f5f2eb"
          : "#3c3b39";

  let el = v_flex()
    .relative()
    .w_full()
    .h(height)
    .px(10)
    .py(6)
    .justify_between()
    .bg(hasLive ? "#0b0b0d" : isQueuedOnly ? "#07080b" : "#040406")
    .hover((h) => h.bg("#0e0e11"))
    .overflow_hidden()
    .cursor_pointer()
    .child(
      h_flex()
        .w_full()
        .items_center()
        .gap(5)
        .child(
          live > 0 && !isBlocked
            ? svg("mods/pi-deck/icons/eclipse/role-micro-orbit.svg")
                .id(`${id}-live-orbit`)
                .size(12)
                .flex_none()
                .text_color(lampCol)
                .when(canSpin, (s) => s.spin(1400))
            : isQueuedOnly
              ? div()
                  .id(`${id}-queued-ring`)
                  .size(7)
                  .flex_none()
                  .rounded_full()
                  .border_1()
                  .border_color(isHovered ? "#b4bac6" : "#7d8592")
              : div()
                  .size(6)
                  .flex_none()
                  .rounded_full()
                  .bg(hasLive ? lampCol : withAlpha(accentCol, isHovered ? "ee" : "98")),
        )
        .child(
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(9)
            .font_bold()
            .line_height(1)
            .text_color(hasLive || isHovered ? "#c8c5be" : isQueuedOnly ? "#9ea4b0" : "#767572")
            .child(roleEyebrow),
        ),
    )
    .child(
      h_flex()
        .w_full()
        .items_baseline()
        .justify_between()
        .child(
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(16)
            .font_bold()
            .line_height(1)
            .text_color(metricCol)
            .child(metricText),
        )
        .when(hasLive && queued > 0, (row) =>
          row.child(
            div()
              .id(`${id}-queued-sub`)
              .flex_none()
              .px(3.5)
              .py(1)
              .rounded(2)
              .bg("#06070a")
              .border_1()
              .border_color("#2a2e39")
              .font_family(monoFont())
              .text_size(8.5)
              .font_bold()
              .line_height(1)
              .text_color("#949ba8")
              .child(`+${queued}Q`),
          ),
        )
        .when(isQueuedOnly && settled > 0, (row) =>
          row.child(
            div()
              .id(`${id}-settled-sub`)
              .flex_none()
              .font_family(monoFont())
              .text_size(9.5)
              .font_bold()
              .line_height(1)
              .text_color("#686660")
              .child(`${settled}D`),
          ),
        ),
    )
    .child(
      h_flex()
        .absolute()
        .bottom(0)
        .left(0)
        .right(0)
        .justify_center()
        .child(
          div()
            .id(`${id}-energy-bar`)
            .h(hasLive ? 3 : isQueuedOnly ? 2 : hovered ? 2.5 : 2)
            .w(hasLive ? 84 : isQueuedOnly ? (hovered ? 52 : 28) : hovered ? 48 : 12)
            .rounded_full()
            .bg(hasLive ? lampCol : isQueuedOnly ? (hovered ? "#8a919e" : "#3a3f4d") : hovered ? accentCol : "#222226")
            .when(canSpring, (b) =>
              b.spring("width", { response: 210, damping: 0.8 }),
            )
            .when(hasLive && canPulse, (b) =>
              b.loop("opacity", {
                from: 0.28,
                to: 1.0,
                period: 1200,
                easing: "ease-in-out",
              }),
            ),
        ),
    );

  if (id !== undefined && id !== null && id !== "") {
    el = el.id(id);
  }
  if (typeof onMouseDown === "function") {
    el = el.on_mouse_down("left", onMouseDown);
  }
  if (typeof onClick === "function") {
    el = el.on_click(onClick);
  }
  if (typeof onHover === "function") {
    el = el.on_hover(onHover);
  }
  return el;
}

