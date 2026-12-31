import { div, image, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, layoutOptions, run, setShared, settings, shared, window } from "herdr";

const NATIVE_CACHE_MAX = 256;
const _pathCache = new Map();
const _bgCache = new Map();
let _unitRectPath = null;
let _dashBusPath = null;

function lruGet(cache, key) {
  if (!cache.has(key)) return undefined;
  const val = cache.get(key);
  cache.delete(key);
  cache.set(key, val);
  return val;
}

function lruSet(cache, key, value) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= NATIVE_CACHE_MAX) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, value);
  return value;
}

function getUnitRectPath() {
  if (_unitRectPath) return _unitRectPath;
  _unitRectPath = PathBuilder.fill()
    .move_to("0%", "0%")
    .line_to("100%", "0%")
    .line_to("100%", "100%")
    .line_to("0%", "100%")
    .close()
    .build();
  return _unitRectPath;
}

export function getCachedLinearGradient(angle, fromColor, toColor, colorSpace = "oklab") {
  const key = `lg|${angle}|${fromColor}|${toColor}|${colorSpace}`;
  const hit = lruGet(_bgCache, key);
  if (hit !== undefined) return hit;
  let bg = Background.linear_gradient(angle, fromColor, toColor);
  if (colorSpace && typeof bg.color_space === "function") bg = bg.color_space(colorSpace);
  return lruSet(_bgCache, key, bg);
}

function getCachedStopGradient(angle, color0, stop0, color1, stop1, colorSpace = "oklab") {
  const s0 = Number(stop0);
  const s1 = Number(stop1);
  const hasStop = typeof Background?.stop === "function";
  const key = `sg|${angle}|${color0}|${s0}|${color1}|${s1}|${colorSpace}|${hasStop ? 1 : 0}`;
  const hit = lruGet(_bgCache, key);
  if (hit !== undefined) return hit;
  let bg = hasStop
    ? Background.linear_gradient(
        angle,
        Background.stop(color0, s0),
        Background.stop(color1, s1),
      )
    : Background.linear_gradient(angle, color0, color1);
  if (colorSpace && typeof bg.color_space === "function") bg = bg.color_space(colorSpace);
  return lruSet(_bgCache, key, bg);
}

function getCachedCheckerboard(color, size) {
  const key = `cb|${color}|${size}`;
  const hit = lruGet(_bgCache, key);
  if (hit !== undefined) return hit;
  return lruSet(_bgCache, key, Background.checkerboard(color, size));
}

export function getCachedPatternSlash(color, width, interval) {
  const key = `ps|${color}|${width}|${interval}`;
  const hit = lruGet(_bgCache, key);
  if (hit !== undefined) return hit;
  return lruSet(_bgCache, key, Background.pattern_slash(color, width, interval));
}

// Tiered texture tokens (global checkerboard retired for calm optical surfaces)
export const DECK_TEXTURE = {
  // L0: Outer chrome & structural chassis
  CHROME: null,
  CHROME_SIZE: 4,
  // L1: Primary cockpit & telemetry surfaces
  PANEL: null,
  PANEL_SIZE: 4,
  // L1.5: Secondary / quiet cards
  SUBTLE: null,
  SUBTLE_SIZE: 4,
  // L2: Active/focused highlight surfaces
  ACTIVE: "#ffffff03",
  ACTIVE_SIZE: 4,
};

// MONOLITH v2 3-tier Tactile Surface Affordance tokens
export const MONOLITH_SURFACE = {
  glassBg: "#040507",
  glassBorder: "#ffffff0c",
  baseBg: "#090b10",
  keycapBg: "#12151c",
  keycapBgHover: "#191d27",
  keycapTopEdge: "#ffffff20",
  keycapTopEdgeHover: "#ffffff52",
  keycapBotEdge: "#000000cc",
  keycapBorder: "#ffffff14",
  engagedBg: "#eceae4",
  engagedFg: "#07080c",
  lensBg: "#07080cf7",
  lensBorder: "#ffffff24",
};

export function deckPalette(t) {
  return {
    ink: "#ebe5d8",
    inkOnPlate: "#111113",
    plateBg: "#d8d2c6",
    cool: t?.ansi6 || "#7d9c91",
    steel: t?.ansi4 || "#989da6",
    hairline: withAlpha(t?.border, "58"),
    hairlineSoft: withAlpha(t?.border, "30"),
    wellBg: "#0b0b0c",
    glassFrom: "#17171a",
    glassTo: "#0b0b0d",
    carbonFrom: "#151517",
    carbonTo: "#0b0b0c",
  };
}

export function withAlpha(color, alphaHex) {
  if (typeof color !== "string") return color;
  const s = color.trim();
  if (s.startsWith("#") && (s.length === 7 || s.length === 9)) {
    return `${s.slice(0, 7)}${alphaHex}`;
  }
  return s;
}

function scaleAlphaHex(color, factor = 0.85) {
  if (typeof color !== "string") return color;
  const s = color.trim();
  if (s.startsWith("#") && s.length === 9) {
    const a = parseInt(s.slice(7, 9), 16);
    if (!Number.isFinite(a)) return s;
    const next = Math.max(0, Math.min(255, Math.round(a * factor)));
    return `${s.slice(0, 7)}${next.toString(16).padStart(2, "0")}`;
  }
  if (s.startsWith("#") && s.length === 7) {
    const next = Math.max(0, Math.min(255, Math.round(255 * factor)));
    return `${s}${next.toString(16).padStart(2, "0")}`;
  }
  return s;
}

function resolveRailLoop(leftRailPulse, isActive) {
  if (!isActive || !leftRailPulse) return null;
  if (typeof leftRailPulse === "object") {
    return {
      from: leftRailPulse.from ?? 0.45,
      to: leftRailPulse.to ?? 1.0,
      period: leftRailPulse.period ?? 1300,
      easing: leftRailPulse.easing ?? "ease-in-out",
    };
  }
  return { from: 0.45, to: 1.0, period: 1300, easing: "ease-in-out" };
}

export function textureTint(color, alphaHex = "08") {
  return withAlpha(color, alphaHex);
}

export function monoFont() {
  return String(settings().font_family ?? "JetBrains Mono");
}

export function displayFont() {
  const platform = window()?.platform;
  if (platform === "macos") return "Helvetica Neue";
  if (platform === "windows") return "Bahnschrift";
  return "Inter";
}

export function renderGrainOverlay(opacity = 0.45) {
  return image("mods/pi-deck/textures/grain.png")
    .absolute()
    .inset_0()
    .size_full()
    .opacity(opacity);
}

export function renderOpticalGlow(t, opts = {}) {
  const tone = opts?.tone ?? "accent";
  const opacity = typeof opts?.opacity === "number" ? opts.opacity : 0.32;
  const size = opts?.size ?? 140;
  const rawPulse = opts?.pulse;
  const pulseSpec =
    rawPulse && typeof rawPulse === "object"
      ? {
          from:
            typeof rawPulse.from === "number"
              ? rawPulse.from
              : Math.max(0.04, Number((opacity * 0.55).toFixed(3))),
          to: typeof rawPulse.to === "number" ? rawPulse.to : opacity,
          period: rawPulse.period ?? opts?.period ?? 2400,
          easing: rawPulse.easing ?? "ease-in-out",
        }
      : rawPulse
        ? {
            from:
              typeof opts?.minOpacity === "number"
                ? opts.minOpacity
                : Math.max(0.04, Number((opacity * 0.55).toFixed(3))),
            to: opacity,
            period: opts?.period ?? 2400,
            easing: "ease-in-out",
          }
        : null;

  let texture = "radial-glow-vermilion.png";
  if (tone === "alert") {
    texture = "radial-glow-alert.png";
  } else if (tone === "cool") {
    texture = "radial-glow-cyan.png";
  }

  return image(`mods/pi-deck/textures/${texture}`)
    .absolute()
    .size(size)
    .opacity(opacity)
    .when(opts?.left !== null && opts?.left !== undefined, (el) => el.left(opts.left))
    .when(opts?.top !== null && opts?.top !== undefined, (el) => el.top(opts.top))
    .when(opts?.right !== null && opts?.right !== undefined, (el) => el.right(opts.right))
    .when(opts?.bottom !== null && opts?.bottom !== undefined, (el) => el.bottom(opts.bottom))
    .when(Boolean(pulseSpec), (el) => el.loop("opacity", pulseSpec));
}

export function renderInvertedPlate({
  label,
  bg,
  fg,
  size = 9,
  px = 5,
  py = 1,
  font = null,
}) {
  return div()
    .flex_none()
    .px(px)
    .py(py)
    .bg(bg)
    .font_family(font || monoFont())
    .text_size(size)
    .font_bold()
    .line_height(1.15)
    .text_color(fg)
    .child(String(label ?? ""));
}

export function renderRegistrationMark(color, size = 5) {
  const mid = (size - 1) / 2;
  return div()
    .relative()
    .size(size)
    .flex_none()
    .child(div().absolute().left(0).top(mid).w(size).h(1).bg(color))
    .child(div().absolute().left(mid).top(0).w(1).h(size).bg(color));
}

export const toLayoutPx = (px) => px / Math.max(0.25, Number(settings()?.zoom) || 1);

export function deckIcon(name, size = 14) {
  return svg(`mods/pi-deck/icons/${name}.svg`).size(size).flex_none();
}

export function buildStrokePath(points, strokeW, closed = false, dashArray = null) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const key = `s|${strokeW}|${closed ? 1 : 0}|${Array.isArray(dashArray) ? dashArray.join(",") : ""}|${points.map((p) => `${p[0]},${p[1]}`).join(";")}`;
  const hit = lruGet(_pathCache, key);
  if (hit !== undefined) return hit;
  let pb = PathBuilder.stroke(strokeW);
  if (Array.isArray(dashArray) && typeof pb.dash_array === "function") {
    pb = pb.dash_array(dashArray);
  }
  pb = pb.move_to(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    pb = pb.line_to(points[i][0], points[i][1]);
  }
  if (closed) pb = pb.close();
  return lruSet(_pathCache, key, pb.build());
}

export function buildBatchedStrokePath(polylines, strokeW, closed = false) {
  if (!Array.isArray(polylines) || polylines.length === 0) return null;
  const valid = polylines.filter((pts) => Array.isArray(pts) && pts.length >= 2);
  if (valid.length === 0) return null;
  const key = `bs|${strokeW}|${closed ? 1 : 0}|${valid.map((pts) => pts.map((p) => `${p[0]},${p[1]}`).join(";")).join("|")}`;
  const hit = lruGet(_pathCache, key);
  if (hit !== undefined) return hit;
  let pb = PathBuilder.stroke(strokeW);
  for (const pts of valid) {
    pb = pb.move_to(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      pb = pb.line_to(pts[i][0], pts[i][1]);
    }
    if (closed) pb = pb.close();
  }
  return lruSet(_pathCache, key, pb.build());
}

export function buildChamferVertices(cutX = 4, cutY = 12, insetX = 0, insetY = 0) {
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

export function buildPolygonFill(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return null;
  const key = `f|${pts.map((p) => `${p[0]},${p[1]}`).join(";")}`;
  const hit = lruGet(_pathCache, key);
  if (hit !== undefined) return hit;
  let pb = PathBuilder.fill().move_to(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    pb = pb.line_to(pts[i][0], pts[i][1]);
  }
  return lruSet(_pathCache, key, pb.close().build());
}

export function renderGradientOverlay(angle, fromColor, toColor) {
  if (!globalThis.window?.paint_path) return div().absolute().inset_0();
  const rect = getUnitRectPath();
  const bg = getCachedLinearGradient(angle, fromColor, toColor, "oklab");
  return globalThis.window
    .paint_path(rect, bg)
    .absolute()
    .inset_0();
}

export function renderCheckerOverlay(color = DECK_TEXTURE.CHROME, size = DECK_TEXTURE.CHROME_SIZE) {
  if (!color || !globalThis.window?.paint_path || !Background?.checkerboard) {
    return div().absolute().inset_0();
  }
  const rect = getUnitRectPath();
  const bg = getCachedCheckerboard(color, size);
  return globalThis.window
    .paint_path(rect, bg)
    .absolute()
    .inset_0();
}

export function renderSlashOverlay(color, width = 1.5, interval = 8) {
  if (!globalThis.window?.paint_path || !Background?.pattern_slash) {
    return div().absolute().inset_0();
  }
  const rect = getUnitRectPath();
  const bg = getCachedPatternSlash(color, width, interval);
  return globalThis.window
    .paint_path(rect, bg)
    .absolute()
    .inset_0();
}

export function renderChamferFrame({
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
  checkerSize = DECK_TEXTURE.PANEL_SIZE,
  specularRim = true,
  topWashCol = null,
  topWashStop = 0.28,
  quiet = false,
  active = true,
  engaged,
}) {
  const isActive = typeof engaged === "boolean" ? engaged : active !== false;
  if (!globalThis.window?.paint_path) {
    return div()
      .absolute()
      .inset_0()
      .bg(fillFrom)
      .border_1()
      .border_color(borderCol);
  }
  const ix = 0.25;
  const iy = 0.35;
  const verts = buildChamferVertices(cutX, cutY, ix, iy);
  const [x0, y0] = verts[0];
  const polyFill = buildPolygonFill(verts);
  const polyStroke = buildStrokePath(verts, borderW, true);

  let fillBg = fillFrom;
  if (fillTo && Background?.linear_gradient) {
    fillBg = Background.linear_gradient(fillAngle, fillFrom, fillTo);
    if (typeof fillBg.color_space === "function") fillBg = fillBg.color_space("oklab");
  }

  let topWashBg = null;
  if (polyFill && topWashCol && Background?.linear_gradient) {
    const stopPct = Math.max(0.05, Math.min(1, Number(topWashStop) || 0.28));
    if (typeof Background.stop === "function") {
      topWashBg = Background.linear_gradient(
        180,
        Background.stop(topWashCol, 0),
        Background.stop(withAlpha(topWashCol, "00"), stopPct),
      );
    } else {
      topWashBg = Background.linear_gradient(180, topWashCol, withAlpha(topWashCol, "00"));
    }
    if (typeof topWashBg.color_space === "function") topWashBg = topWashBg.color_space("oklab");
  }

  let specularPath = null;
  let specularBg = "#ffffff10";
  if (specularRim && !quiet) {
    specularPath = buildStrokePath([verts[0], verts[1], verts[2]], 1.0, false);
    if (Background?.linear_gradient) {
      specularBg = Background.linear_gradient(90, "#ffffff10", "#ffffff00");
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
    // Clean mitered vector rail: bottom-left bevel up the left edge to the 90° top-left corner
    leftEmitterRail = buildStrokePath(
      [verts[4], verts[5], verts[0]],
      1.3,
      false,
    );
  }

  if (accentCol && !quiet) {
    bevelTopRight = buildStrokePath([verts[1], verts[2]], 1.25, false);
    if (!leftRailCol) {
      bevelBottomLeft = buildStrokePath([verts[4], verts[5]], 1.25, false);
      cornerTopLeft = buildStrokePath(
        [
          [x0, `${tlY.toFixed(2)}%`],
          [x0, y0],
          [`${tlX.toFixed(2)}%`, y0],
        ],
        1.25,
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
          .paint_path(polyFill, Background.checkerboard(checkerCol, checkerSize))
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
    .when(Boolean(polyFill && topWashBg), (el) =>
      el.child(globalThis.window.paint_path(polyFill, topWashBg).absolute().inset_0()),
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
    .when(Boolean(leftEmitterRail), (el) => {
      const railLoop = resolveRailLoop(leftRailPulse, isActive && !quiet);
      return el.child(
        globalThis.window
          .paint_path(leftEmitterRail, leftRailCol)
          .absolute()
          .inset_0()
          .when(Boolean(railLoop), (r) => r.loop("opacity", railLoop)),
      );
    });
}

export function renderHazardChevronStrip({
  width = 34,
  height = 3,
  col,
  bg = "#09090b",
} = {}) {
  const canPaint = Boolean(globalThis.window?.paint_path && Background?.pattern_slash);
  return div()
    .relative()
    .w(width)
    .h(height)
    .flex_none()
    .overflow_hidden()
    .bg(canPaint ? bg : withAlpha(col, "88"))
    .when(canPaint, (el) =>
      el.child(
        globalThis.window
          .paint_path(getUnitRectPath(), getCachedPatternSlash(col, 2.5, 5))
          .absolute()
          .inset_0(),
      ),
    );
}

/**
 * Authentic 4-layer Matte Dry 2x2 Twill Carbon Fiber + CNC Machined Bezel cockpit frame.
 */
export function renderCarbonCockpitFrame({
  cutX = 4.5,
  cutY = 2.6,
  fillFrom,
  fillTo = null,
  borderCol,
  accentCol = null,
  leftRailCol = null,
  leftRailPulse = false,
  slashCol = null,
  topWashCol = null,
  topWashStop = 0.28,
  active = true,
  engaged,
}) {
  const isActive = typeof engaged === "boolean" ? engaged : active !== false;
  if (!globalThis.window?.paint_path) {
    return div()
      .absolute()
      .inset_0()
      .bg(fillFrom)
      .border_1()
      .border_color(borderCol);
  }

  const ix = 0.25;
  const iy = 0.35;
  const verts = buildChamferVertices(cutX, cutY, ix, iy);

  // Layer 1: Graphite Composite Base (165° deep matte graphite gradient, oklab)
  const polyFill = buildPolygonFill(verts);
  let fillBg = fillFrom;
  if (fillTo && Background?.linear_gradient) {
    fillBg = getCachedLinearGradient(165, fillFrom, fillTo, "oklab");
  }

  // Layer 2: 2x2 Diagonal Twill Carbon Fiber Weave Matrix (phase-locked, zero moiré)
  const twillHighlightBg =
    polyFill && Background?.pattern_slash
      ? getCachedPatternSlash("#ffffff0f", 3, 6)
      : null;
  const weftInterlockBg =
    polyFill && Background?.checkerboard
      ? getCachedCheckerboard("#00000050", 3)
      : null;
  const interTowGrooveBg =
    polyFill && Background?.pattern_slash
      ? getCachedPatternSlash("#0000002c", 1.2, 6)
      : null;

  // Layer 2.5: Large-Area 45° Cross-Chassis Two-Tone Racing / Mecha Vinyl Decal
  const pctPt = (x, y) => [`${x.toFixed(2)}%`, `${y.toFixed(2)}%`];
  const xLeft = ix;
  const xRight = 100 - ix;
  const yTop = iy;
  const vinylSlope = 0.46;
  const wideVinylBand = buildPolygonFill([
    pctPt(58.0, yTop),
    verts[1],
    verts[2],
    pctPt(xRight, 7.5),
    pctPt(xLeft, 7.5 + vinylSlope * (xRight - xLeft)),
    pctPt(xLeft, yTop + vinylSlope * (58.0 - xLeft)),
  ]);
  const wideVinylBg = accentCol ? withAlpha(accentCol, "18") : "#ffffff12";
  const companionRacingStripe = buildPolygonFill([
    pctPt(xRight, 9.5),
    pctPt(xRight, 11.4),
    pctPt(xLeft, 11.4 + vinylSlope * (xRight - xLeft)),
    pctPt(xLeft, 9.5 + vinylSlope * (xRight - xLeft)),
  ]);
  const upperPinStripe = buildStrokePath(
    [
      pctPt(54.5, yTop),
      pctPt(xLeft, yTop + vinylSlope * (54.5 - xLeft)),
    ],
    1.8,
    false,
  );
  const upperPinStripeCol = accentCol ? withAlpha(accentCol, "5c") : "#ffffff28";
  const counterTopRight = pctPt(xRight, 62.0);
  const counterTopLeft = pctPt(72.0, 62.0 + vinylSlope * (xRight - 72.0));
  const counterDecalBlock = buildPolygonFill([
    counterTopRight,
    pctPt(xRight, 68.0),
    pctPt(72.0, 68.0 + vinylSlope * (xRight - 72.0)),
    counterTopLeft,
  ]);
  const counterDecalBg = accentCol ? withAlpha(accentCol, "16") : "#ffffff0e";
  const counterDecalEdge = buildStrokePath([counterTopRight, counterTopLeft], 1.2, false);
  const counterDecalEdgeCol = accentCol ? withAlpha(accentCol, "55") : "#ffffff20";

  // Layer 3: Alert Slash + Optional Explicit State Wash (no muddy clearcoat fog washes)
  const alertSlashBg =
    polyFill && slashCol && Background?.pattern_slash
      ? getCachedPatternSlash(slashCol, 1.4, 8)
      : null;
  let topWashBg = null;
  if (polyFill && topWashCol && Background?.linear_gradient) {
    const stopPct = Math.max(0.05, Math.min(1, Number(topWashStop) || 0.28));
    topWashBg = getCachedStopGradient(
      180,
      topWashCol,
      0,
      withAlpha(topWashCol, "00"),
      stopPct,
      "oklab",
    );
  }

  // Layer 4: CNC Machined Anodized Metal Bezel
  const polyStroke = buildStrokePath(verts, 1.2, true);
  // RG Gundam armor panel line along right inner margin (45° dogleg seam)
  const panelTopY = Math.max(10, Math.min(20, iy + cutY + 7.5));
  const darkGrooves = buildBatchedStrokePath(
    [
      [
        [`${(ix + 0.35).toFixed(2)}%`, `${(iy + 0.55).toFixed(2)}%`],
        [`${Math.max(ix + 0.35, 100 - ix - cutX - 0.15).toFixed(2)}%`, `${(iy + 0.55).toFixed(2)}%`],
      ],
      [
        ["97.60%", `${panelTopY.toFixed(2)}%`],
        ["97.60%", "50.00%"],
        ["96.40%", "53.00%"],
        ["96.40%", "84.00%"],
      ],
    ],
    1.1,
    false,
  );
  const topCatchBevel = buildStrokePath([verts[0], verts[1]], 1.0, false);
  const topCatchBevelBg = Background?.linear_gradient
    ? getCachedLinearGradient(90, "#ffffff20", "#ffffff05", "oklab")
    : "#ffffff20";
  const highlightStrokes = buildBatchedStrokePath(
    [
      [verts[3], verts[4]],
      [
        ["97.95%", `${panelTopY.toFixed(2)}%`],
        ["97.95%", "50.00%"],
        ["96.75%", "53.00%"],
        ["96.75%", "84.00%"],
      ],
    ],
    0.75,
    false,
  );
  const bevelTopRight = accentCol ? buildStrokePath([verts[1], verts[2]], 1.6, false) : null;
  // Upper-right RG shoulder-armor companion decal stripe + micro inner accent tick
  const chamferX1 = 100 - ix - cutX;
  const chamferY1 = iy;
  const chamferX2 = 100 - ix;
  const chamferY2 = iy + cutY;
  const chamferYScale = Math.max(0.4, Math.min(1.8, cutY / 2.6));
  const companionDx = 1.2;
  const companionDy = 0.7 * chamferYScale;
  const companionStripe = buildStrokePath(
    [
      [`${Math.max(ix, chamferX1 - companionDx).toFixed(2)}%`, `${(chamferY1 + companionDy).toFixed(2)}%`],
      [`${Math.max(ix, chamferX2 - companionDx).toFixed(2)}%`, `${(chamferY2 + companionDy).toFixed(2)}%`],
    ],
    1.1,
    false,
  );
  const tickDx = 1.5;
  const tickDy = 0.85 * chamferYScale;
  const tickT0 = 0.06;
  const tickT1 = 0.36;
  const companionAccentTick = accentCol
    ? buildStrokePath(
        [
          [
            `${Math.max(ix, chamferX1 - tickDx + cutX * tickT0).toFixed(2)}%`,
            `${(chamferY1 + tickDy + cutY * tickT0).toFixed(2)}%`,
          ],
          [
            `${Math.max(ix, chamferX1 - tickDx + cutX * tickT1).toFixed(2)}%`,
            `${(chamferY1 + tickDy + cutY * tickT1).toFixed(2)}%`,
          ],
        ],
        1.4,
        false,
      )
    : null;
  const leftEmitterRail = leftRailCol
    ? buildStrokePath([verts[4], verts[5], verts[0]], 1.6, false)
    : null;
  const fastenerCol = withAlpha(borderCol, "66");

  return div()
    .absolute()
    .inset_0()
    // Layer 1: Graphite Composite Base
    .when(Boolean(polyFill), (el) =>
      el.child(globalThis.window.paint_path(polyFill, fillBg).absolute().inset_0()),
    )
    // Layer 2: 2x2 Twill Carbon Fiber Weave Matrix
    .when(Boolean(twillHighlightBg), (el) =>
      el.child(globalThis.window.paint_path(polyFill, twillHighlightBg).absolute().inset_0()),
    )
    .when(Boolean(weftInterlockBg), (el) =>
      el.child(globalThis.window.paint_path(polyFill, weftInterlockBg).absolute().inset_0()),
    )
    .when(Boolean(interTowGrooveBg), (el) =>
      el.child(globalThis.window.paint_path(polyFill, interTowGrooveBg).absolute().inset_0()),
    )
    // Layer 2.5: Large-Area Cross-Chassis Racing Vinyl Decal
    .when(Boolean(wideVinylBand), (el) =>
      el.child(globalThis.window.paint_path(wideVinylBand, wideVinylBg).absolute().inset_0()),
    )
    .when(Boolean(companionRacingStripe), (el) =>
      el.child(globalThis.window.paint_path(companionRacingStripe, "#ffffff0d").absolute().inset_0()),
    )
    .when(Boolean(upperPinStripe), (el) =>
      el.child(globalThis.window.paint_path(upperPinStripe, upperPinStripeCol).absolute().inset_0()),
    )
    .when(Boolean(counterDecalBlock), (el) =>
      el.child(globalThis.window.paint_path(counterDecalBlock, counterDecalBg).absolute().inset_0()),
    )
    .when(Boolean(counterDecalEdge), (el) =>
      el.child(globalThis.window.paint_path(counterDecalEdge, counterDecalEdgeCol).absolute().inset_0()),
    )
    // Layer 3: Alert Slash + Optional State Wash
    .when(Boolean(alertSlashBg), (el) =>
      el.child(globalThis.window.paint_path(polyFill, alertSlashBg).absolute().inset_0()),
    )
    .when(Boolean(topWashBg), (el) =>
      el.child(globalThis.window.paint_path(polyFill, topWashBg).absolute().inset_0()),
    )
    // Layer 4: CNC Machined Anodized Metal Bezel
    .when(Boolean(polyStroke), (el) =>
      el.child(globalThis.window.paint_path(polyStroke, borderCol).absolute().inset_0()),
    )
    .when(Boolean(darkGrooves), (el) =>
      el.child(globalThis.window.paint_path(darkGrooves, "#000000cc").absolute().inset_0()),
    )
    .when(Boolean(topCatchBevel), (el) =>
      el.child(globalThis.window.paint_path(topCatchBevel, topCatchBevelBg).absolute().inset_0()),
    )
    .when(Boolean(highlightStrokes), (el) =>
      el.child(globalThis.window.paint_path(highlightStrokes, "#ffffff12").absolute().inset_0()),
    )
    .when(Boolean(companionStripe), (el) =>
      el.child(globalThis.window.paint_path(companionStripe, withAlpha("#ffffff", "2e")).absolute().inset_0()),
    )
    .when(Boolean(companionAccentTick), (el) =>
      el.child(globalThis.window.paint_path(companionAccentTick, withAlpha(accentCol, "88")).absolute().inset_0()),
    )
    .when(Boolean(bevelTopRight), (el) =>
      el.child(globalThis.window.paint_path(bevelTopRight, accentCol).absolute().inset_0()),
    )
    .when(Boolean(leftEmitterRail), (el) => {
      const railLoop = resolveRailLoop(leftRailPulse, isActive);
      return el.child(
        globalThis.window
          .paint_path(leftEmitterRail, leftRailCol)
          .absolute()
          .inset_0()
          .when(Boolean(railLoop), (r) => r.loop("opacity", railLoop)),
      );
    })
    // Crisp top-left CNC corner micro-fastener dot
    .child(div().absolute().top(5).left(5).size(2.5).rounded_full().bg(fastenerCol));
}

export const renderGlassCockpitFrame = renderCarbonCockpitFrame;

/**
 * Cohesive mecha armor panel frames for Bays 02 ("harness"), 03 ("neural"),
 * and 04 ("workspace"), matching the 4-layer material vocabulary, opacity
 * discipline, and CNC bezel quality of Bay 01's `renderCarbonCockpitFrame`.
 */
export function renderBayArmorFrame({
  variant = "harness",
  cutX,
  cutY,
  fillFrom,
  fillTo,
  borderCol,
  accentCol = null,
  leftRailCol = null,
  leftRailPulse = false,
  active = true,
  engaged,
  alertMode = null,
  t = null,
} = {}) {
  const isAlertIntercept = alertMode === "intercept";
  const isAlertOverdrive = alertMode === "overdrive";
  const isAlert = isAlertIntercept || isAlertOverdrive;
  const alertAccentCol = isAlertOverdrive
    ? t?.ansi1 || "#e05252"
    : isAlertIntercept
      ? t?.working || "#d99b52"
      : null;
  const alertBorderCol = isAlertOverdrive
    ? withAlpha(alertAccentCol, "96")
    : isAlertIntercept
      ? withAlpha(alertAccentCol, "8c")
      : null;
  const isActive = isAlert ? true : typeof engaged === "boolean" ? engaged : active !== false;
  const mode = variant === "neural" || variant === "workspace" ? variant : "harness";

  const defaults =
    mode === "neural"
      ? { cutX: 3.4, cutY: 9.0, fillFrom: "#10141a", fillTo: "#07090e", gradAngle: 155, strokeW: 1.1 }
      : mode === "workspace"
        ? { cutX: 3.8, cutY: 5.2, fillFrom: "#121318", fillTo: "#06070b", gradAngle: 170, strokeW: 1.15 }
        : { cutX: 3.8, cutY: 6.2, fillFrom: "#13151a", fillTo: "#08090d", gradAngle: 165, strokeW: 1.15 };

  const resolvedCutX = Number.isFinite(cutX) ? cutX : defaults.cutX;
  const resolvedCutY = Number.isFinite(cutY) ? cutY : defaults.cutY;
  const resolvedFillFrom = fillFrom || defaults.fillFrom;
  const resolvedFillTo = fillTo === undefined ? defaults.fillTo : fillTo;
  const baseBorderCol = borderCol || "#ffffff1c";
  const resolvedBorderCol = alertBorderCol || (isActive ? baseBorderCol : scaleAlphaHex(baseBorderCol, 0.85));
  const resolvedAccentCol = alertAccentCol || accentCol;
  const resolvedLeftRailCol = alertAccentCol || leftRailCol;
  const dimTex = (hex) => (isActive ? hex : scaleAlphaHex(hex, 0.85));

  if (!globalThis.window?.paint_path) {
    return div()
      .absolute()
      .inset_0()
      .bg(resolvedFillFrom)
      .border_1()
      .border_color(resolvedBorderCol);
  }

  const ix = 0.25;
  const iy = 0.35;
  const pctPt = (x, y) => [`${x.toFixed(2)}%`, `${y.toFixed(2)}%`];
  const xLeft = ix;
  const xRight = 100 - ix;
  const yTop = iy;
  const yBottom = 100 - iy;

  const verts = buildChamferVertices(resolvedCutX, resolvedCutY, ix, iy);
  const polyFill = buildPolygonFill(verts);

  // Layer 1: Matte Composite Base Gradient
  let fillBg = resolvedFillFrom;
  if (resolvedFillTo && Background?.linear_gradient) {
    fillBg = getCachedLinearGradient(defaults.gradAngle, resolvedFillFrom, resolvedFillTo, "oklab");
  }

  // Layer 2: Variant-Specific Surface Texture Stack
  const textureBgs = [];
  if (polyFill) {
    if (mode === "harness") {
      if (Background?.checkerboard) textureBgs.push(getCachedCheckerboard(dimTex("#00000046"), 4));
      if (Background?.pattern_slash) {
        textureBgs.push(getCachedPatternSlash(dimTex("#ffffff0a"), 1.2, 8));
        textureBgs.push(getCachedPatternSlash(dimTex("#0000002e"), 1.0, 4));
      }
    } else if (mode === "neural") {
      if (Background?.checkerboard) textureBgs.push(getCachedCheckerboard(dimTex("#ffffff07"), 2));
      if (Background?.pattern_slash) textureBgs.push(getCachedPatternSlash(dimTex("#0000002c"), 1.0, 5));
    } else {
      if (Background?.pattern_slash) {
        textureBgs.push(getCachedPatternSlash(dimTex("#ffffff09"), 2.0, 11));
        textureBgs.push(getCachedPatternSlash(dimTex("#00000036"), 1.4, 11));
      }
      if (Background?.checkerboard) textureBgs.push(getCachedCheckerboard(dimTex("#00000028"), 5));
    }
  }

  // Layer 2.5: Variant-Specific Paint / Livery Decals
  const liveryLayers = [];
  if (mode === "harness") {
    // Upper-right stepped horizontal-to-diagonal ordnance wedge
    const wedge = buildPolygonFill([
      pctPt(64.0, yTop),
      verts[1],
      verts[2],
      pctPt(xRight, 26.0),
      pctPt(77.0, 26.0),
      pctPt(64.0, 12.0),
    ]);
    const wedgeBg = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "1c" : "0c") : dimTex("#ffffff0a");
    const wedgeEdge = buildStrokePath(
      [pctPt(64.0, yTop), pctPt(64.0, 12.0), pctPt(77.0, 26.0), pctPt(xRight, 26.0)],
      1.4,
      false,
    );
    const wedgeEdgeCol = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "68" : "34") : dimTex("#ffffff1c");
    const wedgeCompanion = buildStrokePath(
      [pctPt(62.8, yTop), pctPt(62.8, 12.8), pctPt(76.2, 27.6), pctPt(xRight, 27.6)],
      0.85,
      false,
    );
    // Lower-left angled counter-chevron corner block
    const counter = buildPolygonFill([
      pctPt(xLeft, 76.0),
      pctPt(19.0, 76.0),
      pctPt(28.0, yBottom),
      verts[4],
      verts[5],
    ]);
    const counterBg = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "18" : "09") : dimTex("#ffffff08");
    const counterEdge = buildStrokePath(
      [pctPt(xLeft, 76.0), pctPt(19.0, 76.0), pctPt(28.0, yBottom)],
      1.1,
      false,
    );
    const counterEdgeCol = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "5c" : "2a") : dimTex("#ffffff18");

    if (wedge) liveryLayers.push([wedge, wedgeBg]);
    if (wedgeEdge) liveryLayers.push([wedgeEdge, wedgeEdgeCol]);
    if (wedgeCompanion) liveryLayers.push([wedgeCompanion, dimTex("#ffffff0b")]);
    if (counter) liveryLayers.push([counter, counterBg]);
    if (counterEdge) liveryLayers.push([counterEdge, counterEdgeCol]);
  } else if (mode === "neural") {
    // Right-side stepped trapezoidal optical data-bus collar
    const collar = buildPolygonFill([
      pctPt(74.0, yTop),
      verts[1],
      verts[2],
      verts[3],
      pctPt(64.0, yBottom),
      pctPt(64.0, 72.0),
      pctPt(74.0, 52.0),
    ]);
    const collarBg = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "1a" : "0a") : dimTex("#7d9c910c");
    // Dual stepped optical telemetry traces
    const trace1 = buildStrokePath(
      [pctPt(58.0, 22.0), pctPt(72.0, 22.0), pctPt(78.0, 38.0), pctPt(xRight - 1.0, 38.0)],
      1.3,
      false,
    );
    const trace1Col = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "60" : "2c") : dimTex("#7d9c9132");
    const trace2 = buildStrokePath(
      [pctPt(60.0, 27.5), pctPt(70.5, 27.5), pctPt(76.5, 43.5), pctPt(xRight - 1.0, 43.5)],
      0.8,
      false,
    );
    // Left-edge notched vertical cartridge index band
    const indexBand = buildPolygonFill([
      pctPt(xLeft, 16.0),
      pctPt(3.2, 22.0),
      pctPt(3.2, 66.0),
      pctPt(xLeft, 72.0),
    ]);
    const indexBandBg = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "1c" : "0a") : dimTex("#7d9c910c");

    if (collar) liveryLayers.push([collar, collarBg]);
    if (trace1) liveryLayers.push([trace1, trace1Col]);
    if (trace2) liveryLayers.push([trace2, dimTex("#ffffff14")]);
    if (indexBand) liveryLayers.push([indexBand, indexBandBg]);
  } else {
    // Lower-left to bottom-center angled cargo hull fascia
    const fascia = buildPolygonFill([
      pctPt(xLeft, 74.0),
      pctPt(24.0, 74.0),
      pctPt(52.0, yBottom),
      verts[4],
      verts[5],
    ]);
    const fasciaBg = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "1a" : "0a") : dimTex("#d8d2c60c");
    const fasciaEdge = buildStrokePath(
      [pctPt(xLeft, 74.0), pctPt(24.0, 74.0), pctPt(52.0, yBottom)],
      1.4,
      false,
    );
    const fasciaEdgeCol = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "5e" : "2a") : dimTex("#d8d2c624");
    const fasciaCompanion = buildStrokePath(
      [pctPt(xLeft, 76.2), pctPt(23.0, 76.2), pctPt(49.2, yBottom)],
      0.8,
      false,
    );
    // Upper-right stepped stenciled corner livery tab
    const tab = buildPolygonFill([
      pctPt(76.0, yTop),
      verts[1],
      verts[2],
      pctPt(xRight, 14.0),
      pctPt(82.5, 14.0),
      pctPt(76.0, 4.5),
    ]);
    const tabBg = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "16" : "09") : dimTex("#d8d2c609");
    const tabEdge = buildStrokePath(
      [pctPt(76.0, yTop), pctPt(76.0, 4.5), pctPt(82.5, 14.0), pctPt(xRight, 14.0)],
      1.1,
      false,
    );
    const tabEdgeCol = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "52" : "24") : dimTex("#d8d2c61e");

    if (fascia) liveryLayers.push([fascia, fasciaBg]);
    if (fasciaEdge) liveryLayers.push([fasciaEdge, fasciaEdgeCol]);
    if (fasciaCompanion) liveryLayers.push([fasciaCompanion, dimTex("#ffffff0c")]);
    if (tab) liveryLayers.push([tab, tabBg]);
    if (tabEdge) liveryLayers.push([tabEdge, tabEdgeCol]);
  }

  // Layer 4: CNC Bezel & Recessed Seams (batched dark grooves & highlight rims)
  const polyStroke = buildStrokePath(verts, defaults.strokeW, true);
  const topCatchBevelFrom = isAlert
    ? withAlpha(alertAccentCol, "2a")
    : isActive
      ? "#ffffff24"
      : "#ffffff10";
  const topCatchBevelTo = isAlert
    ? withAlpha(alertAccentCol, "04")
    : isActive
      ? "#ffffff04"
      : "#ffffff02";
  const topCatchBevel = buildStrokePath([verts[0], verts[1]], 1.0, false);
  const topCatchBevelBg = Background?.linear_gradient
    ? getCachedLinearGradient(90, topCatchBevelFrom, topCatchBevelTo)
    : topCatchBevelFrom;
  const innerTopBevelCatchlight = buildStrokePath(
    [
      pctPt(ix + 0.4, iy + 0.4),
      pctPt(Math.max(ix + 0.4, xRight - resolvedCutX - 0.2), iy + 0.4),
    ],
    1.0,
    false,
  );
  const bevelTopRight = resolvedAccentCol ? buildStrokePath([verts[1], verts[2]], 1.6, false) : null;
  const bevelTopRightCol = resolvedAccentCol ? withAlpha(resolvedAccentCol, isActive ? "d8" : "58") : null;

  const darkGroovePolylines = [
    [
      pctPt(ix + 0.35, iy + 0.55),
      pctPt(Math.max(ix + 0.35, xRight - resolvedCutX - 0.15), iy + 0.55),
    ],
  ];
  const highlightPolylines = [[verts[3], verts[4]]];
  const accentSeamLayers = [];

  if (mode === "harness") {
    // Dual vertical hangar bulkhead rib seams (left x=2.2%, right x=97.8%)
    darkGroovePolylines.push([pctPt(2.2, 14.0), pctPt(2.2, 82.0)]);
    darkGroovePolylines.push([pctPt(97.8, 18.0), pctPt(97.8, 86.0)]);
    highlightPolylines.push([pctPt(2.55, 14.0), pctPt(2.55, 82.0)]);
    highlightPolylines.push([pctPt(98.15, 18.0), pctPt(98.15, 86.0)]);
  } else if (mode === "neural") {
    // Upper-right chamfer companion accent tick
    const chamferX1 = xRight - resolvedCutX;
    const chamferY1 = iy;
    const chamferYScale = Math.max(0.4, Math.min(2.4, resolvedCutY / 2.6));
    const tickDx = 1.5;
    const tickDy = 0.85 * chamferYScale;
    const companionTick = resolvedAccentCol
      ? buildStrokePath(
          [
            pctPt(Math.max(ix, chamferX1 - tickDx + resolvedCutX * 0.08), chamferY1 + tickDy + resolvedCutY * 0.08),
            pctPt(Math.max(ix, chamferX1 - tickDx + resolvedCutX * 0.4), chamferY1 + tickDy + resolvedCutY * 0.4),
          ],
          1.3,
          false,
        )
      : null;
    if (companionTick) accentSeamLayers.push([companionTick, withAlpha(resolvedAccentCol, isActive ? "99" : "44")]);
    // Horizontal recessed bus seam groove near y=34% (right side x=66%..97%)
    darkGroovePolylines.push([pctPt(66.0, 34.0), pctPt(97.0, 34.0)]);
    highlightPolylines.push([pctPt(66.0, 35.2), pctPt(97.0, 35.2)]);
  } else {
    // Lower-right dogleg hull plate seam (x=97.2% -> 62% -> 95.8% -> 92%)
    darkGroovePolylines.push([pctPt(97.2, 24.0), pctPt(97.2, 62.0), pctPt(95.8, 65.5), pctPt(95.8, 92.0)]);
    highlightPolylines.push([pctPt(97.55, 24.0), pctPt(97.55, 62.0), pctPt(96.15, 65.5), pctPt(96.15, 92.0)]);
  }

  const darkGrooves = buildBatchedStrokePath(darkGroovePolylines, 1.05, false);
  const highlightStrokes = buildBatchedStrokePath(highlightPolylines, 0.7, false);

  const leftEmitterRail = resolvedLeftRailCol
    ? buildStrokePath([verts[4], verts[5], verts[0]], 1.6, false)
    : null;
  const fastenerCol = withAlpha(resolvedBorderCol, "66");

  const dot = (vPos, hPos) => {
    const d = div().absolute().size(2.5).rounded_full().bg(fastenerCol);
    if (vPos === "top") d.top(5);
    else d.bottom(5);
    if (hPos === "left") d.left(5);
    else d.right(hPos === "right-inset" ? 10 : 5);
    return d;
  };

  const frame = div()
    .absolute()
    .inset_0()
    // Layer 1: Base Gradient
    .when(Boolean(polyFill), (el) =>
      el.child(globalThis.window.paint_path(polyFill, fillBg).absolute().inset_0()),
    );

  // Layer 2: Surface Textures
  for (const bg of textureBgs) {
    frame.child(globalThis.window.paint_path(polyFill, bg).absolute().inset_0());
  }

  // Layer 2.5: Paint / Livery
  for (const [path, paint] of liveryLayers) {
    frame.child(globalThis.window.paint_path(path, paint).absolute().inset_0());
  }

  // Layer 4: CNC Bezel & Seams
  frame
    .when(Boolean(polyStroke), (el) =>
      el.child(globalThis.window.paint_path(polyStroke, resolvedBorderCol).absolute().inset_0()),
    )
    .when(Boolean(darkGrooves), (el) =>
      el.child(globalThis.window.paint_path(darkGrooves, "#000000cc").absolute().inset_0()),
    )
    .when(Boolean(topCatchBevel), (el) =>
      el.child(globalThis.window.paint_path(topCatchBevel, topCatchBevelBg).absolute().inset_0()),
    )
    .when(Boolean(innerTopBevelCatchlight), (el) =>
      el.child(globalThis.window.paint_path(innerTopBevelCatchlight, topCatchBevelBg).absolute().inset_0()),
    )
    .when(Boolean(highlightStrokes), (el) =>
      el.child(globalThis.window.paint_path(highlightStrokes, dimTex("#ffffff12")).absolute().inset_0()),
    );

  for (const [path, paint] of accentSeamLayers) {
    frame.child(globalThis.window.paint_path(path, paint).absolute().inset_0());
  }

  frame
    .when(Boolean(bevelTopRight), (el) =>
      el.child(globalThis.window.paint_path(bevelTopRight, bevelTopRightCol).absolute().inset_0()),
    )
    .when(Boolean(leftEmitterRail), (el) => {
      const railLoop = resolveRailLoop(leftRailPulse, isActive);
      return el.child(
        globalThis.window
          .paint_path(leftEmitterRail, resolvedLeftRailCol)
          .absolute()
          .inset_0()
          .when(Boolean(railLoop), (r) => r.loop("opacity", railLoop)),
      );
    });

  // CNC Corner Micro-Fastener Dots
  if (mode === "harness") {
    frame.child(dot("top", "left")).child(dot("bottom", "right"));
  } else if (mode === "neural") {
    frame.child(dot("top", "left")).child(dot("top", "right-inset"));
  } else {
    frame
      .child(dot("top", "left"))
      .child(dot("top", "right-inset"))
      .child(dot("bottom", "left"))
      .child(dot("bottom", "right"));
  }

  return frame;
}

/**
 * Dual-layer crisp foreground text with a hard 1px drop shadow for high contrast
 * over dark carbon/decal surfaces (zero GPUI text_shadow dependency).
 */
export function renderCrispText({
  text,
  font = null,
  size = 14,
  weight = 700,
  lineHeight = 1.05,
  color,
  shadowColor = "#000000e6",
  truncate = false,
} = {}) {
  const f = font || displayFont();
  const s = String(text ?? "");
  return div()
    .relative()
    .min_w(0)
    .child(
      div()
        .absolute()
        .top(1)
        .left(1)
        .right(-1)
        .font_family(f)
        .text_size(size)
        .line_height(lineHeight)
        .font_weight(weight)
        .text_color(shadowColor)
        .when(truncate, (d) => d.truncate())
        .when(!truncate, (d) => d.whitespace_nowrap())
        .child(s),
    )
    .child(
      div()
        .relative()
        .font_family(f)
        .text_size(size)
        .line_height(lineHeight)
        .font_weight(weight)
        .text_color(color)
        .when(truncate, (d) => d.w_full().truncate())
        .when(!truncate, (d) => d.whitespace_nowrap())
        .child(s),
    );
}

/**
 * Compact HUD index label with a vertical accent pip bar.
 */
/**
 * Unified mecha Bay header row shared across Bays 01–04.
 * Guarantees identical `w(20) h(15)` index badge, `// LABEL` baseline,
 * connecting hairline rule, and right-aligned status slot.
 */
export function renderBayHeader({
  id,
  index,
  label,
  active = false,
  activeCol = "#e35d3c",
  right = null,
} = {}) {
  const rightItems = Array.isArray(right) ? right.filter(Boolean) : right ? [right] : [];
  const row = h_flex()
    .w_full()
    .h(18)
    .flex_none()
    .items_center()
    .gap(6)
    .overflow_hidden();
  if (id) row.id(id);
  row
    .child(
      h_flex()
        .flex_none()
        .items_center()
        .gap(5)
        .child(
          div()
            .flex_none()
            .w(20)
            .h(15)
            .flex()
            .items_center()
            .justify_center()
            .bg(active ? withAlpha(activeCol, "18") : "#05070c")
            .border_1()
            .border_color(active ? withAlpha(activeCol, "66") : "#ffffff24")
            .font_family(monoFont())
            .text_size(7)
            .font_bold()
            .line_height(1)
            .text_color(active ? activeCol : "#8c94a3")
            .child(String(index ?? "")),
        )
        .child(
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(8)
            .font_bold()
            .line_height(1)
            .text_color("#8c94a3")
            .child(`// ${String(label ?? "")}`),
        ),
    )
    .child(div().flex_1().min_w(0).h(1).bg("#ffffff12"));
  if (rightItems.length > 0) {
    row.child(
      h_flex()
        .flex_none()
        .items_center()
        .gap(4)
        .children(rightItems),
    );
  }
  return row;
}

/**
 * Unified 15px mecha status capsule placed in the right slot of `renderBayHeader`.
 */
export function renderBayStatusPill({
  label = null,
  color = "#6d7583",
  dotColor = null,
  showDot = true,
  borderColor = null,
  bg = "#05070c",
  pulse = null,
  children = null,
} = {}) {
  const pill = h_flex()
    .flex_none()
    .h(15)
    .px(5)
    .gap(4)
    .items_center()
    .bg(bg)
    .border_1()
    .border_color(borderColor || "#ffffff14");
  if (showDot && dotColor !== false) {
    let dot = div().size(3.5).flex_none().rounded_full().bg(dotColor || color);
    if (pulse) dot = dot.loop("opacity", pulse);
    pill.child(dot);
  }
  if (label !== null && label !== undefined && label !== "") {
    pill.child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(7)
        .font_bold()
        .line_height(1)
        .text_color(color)
        .child(String(label)),
    );
  }
  if (Array.isArray(children)) {
    for (const c of children) if (c) pill.child(c);
  } else if (children) {
    pill.child(children);
  }
  return pill;
}

export function renderIndexTag({
  label,
  pipCol,
  textCol = "#c4bfb4",
  size = 8.5,
} = {}) {
  return h_flex()
    .flex_none()
    .items_center()
    .gap(3.5)
    .child(div().w(2).h(7).flex_none().bg(pipCol))
    .child(
      div()
        .font_family(monoFont())
        .text_size(size)
        .font_bold()
        .text_color(textCol)
        .child(String(label ?? "")),
    );
}

/**
 * Chamfered smoked obsidian optical backing well (~85% opacity) that tames
 * underlying chassis decals while letting subtle livery show through.
 */
export function renderSmokedVisorWell({
  cutX = 3.2,
  cutY = 8.5,
  fillFrom = "#060608e0",
  fillTo = "#0a0a0dd6",
  borderCol,
  accentCol = null,
} = {}) {
  if (!globalThis.window?.paint_path) {
    return div()
      .absolute()
      .inset_0()
      .bg(fillFrom)
      .border_1()
      .border_color(borderCol);
  }
  const verts = buildChamferVertices(cutX, cutY, 0.25, 0.35);
  const polyFill = buildPolygonFill(verts);
  const polyStroke = buildStrokePath(verts, 1.0, true);
  const fillBg = Background?.linear_gradient
    ? getCachedLinearGradient(180, fillFrom, fillTo, "oklab")
    : fillFrom;
  const topGroove = buildStrokePath(
    [
      ["0.80%", "1.10%"],
      [`${Math.max(1, 99.75 - cutX - 0.5).toFixed(2)}%`, "1.10%"],
    ],
    1.0,
    false,
  );
  const bottomLip = buildStrokePath(
    [
      [`${Math.min(99, 0.25 + cutX + 0.5).toFixed(2)}%`, "99.10%"],
      ["99.20%", "99.10%"],
    ],
    0.9,
    false,
  );
  const bevelTR = accentCol ? buildStrokePath([verts[1], verts[2]], 1.4, false) : null;
  const bevelBL = accentCol ? buildStrokePath([verts[4], verts[5]], 1.4, false) : null;

  return div()
    .absolute()
    .inset_0()
    .when(Boolean(polyFill), (el) =>
      el.child(globalThis.window.paint_path(polyFill, fillBg).absolute().inset_0()),
    )
    .when(Boolean(polyStroke), (el) =>
      el.child(globalThis.window.paint_path(polyStroke, borderCol).absolute().inset_0()),
    )
    .when(Boolean(topGroove), (el) =>
      el.child(globalThis.window.paint_path(topGroove, "#000000dd").absolute().inset_0()),
    )
    .when(Boolean(bottomLip), (el) =>
      el.child(globalThis.window.paint_path(bottomLip, "#ffffff14").absolute().inset_0()),
    )
    .when(Boolean(bevelTR), (el) =>
      el.child(globalThis.window.paint_path(bevelTR, accentCol).absolute().inset_0()),
    )
    .when(Boolean(bevelBL), (el) =>
      el.child(globalThis.window.paint_path(bevelBL, accentCol).absolute().inset_0()),
    );
}

/**
 * Recessed lower hardware trough clipped to match a bottom-left chamfered cockpit card,
 * inset slightly so the outer border stroke, left emitter rail, and bottom Fresnel rim stay crisp.
 */
export function renderBottomChamferTrough({
  cutX = 4.5,
  cutY = 26,
  fillCol,
  seamCol,
  insetShadowCol = "#00000077",
}) {
  const cx = Math.max(0, Math.min(45, cutX));
  const cy = Math.max(0, Math.min(80, cutY));
  if (!globalThis.window?.paint_path) {
    return div()
      .absolute()
      .inset_0()
      .child(
        div()
          .absolute()
          .left(1.5)
          .right(1.5)
          .top(0)
          .bottom(1.5)
          .bg(fillCol),
      )
      .when(Boolean(seamCol), (el) =>
        el.child(div().absolute().left(2).right(2).top(0).h(1).bg(seamCol)),
      )
      .when(Boolean(insetShadowCol), (el) =>
        el.child(div().absolute().left(2).right(2).top(1).h(1).bg(insetShadowCol)),
      );
  }
  const verts = [
    ["0.00%", "0.00%"],
    ["100.00%", "0.00%"],
    ["100.00%", "100.00%"],
    [`${cx.toFixed(2)}%`, "100.00%"],
    ["0.00%", `${Math.max(0, 100 - cy).toFixed(2)}%`],
  ];
  const polyFill = buildPolygonFill(verts);
  return div()
    .absolute()
    .inset_0()
    .when(Boolean(polyFill), (el) =>
      el.child(
        div()
          .absolute()
          .left(1.5)
          .right(1.5)
          .top(0)
          .bottom(1.5)
          .child(globalThis.window.paint_path(polyFill, fillCol).absolute().inset_0()),
      ),
    )
    .when(Boolean(seamCol), (el) =>
      el.child(div().absolute().left(2).right(2).top(0).h(1).bg(seamCol)),
    )
    .when(Boolean(insetShadowCol), (el) =>
      el.child(div().absolute().left(2).right(2).top(1).h(1).bg(insetShadowCol)),
    );
}

/**
 * Top-chamfered industrial tab plate: square bottom edge so the active tab fuses seamlessly
 * into the 0px right-angle terminal sheet underneath.
 */
export function renderTopChamferTab({
  cutX = 8,
  cutY = 26,
  fillFrom,
  fillTo = null,
  borderCol,
  topAccentCol = null,
  bevelCol = null,
  checkerCol = null,
  checkerSize = DECK_TEXTURE.PANEL_SIZE,
  carbonWeave = false,
  openBottom = false,
}) {
  if (!globalThis.window?.paint_path) {
    return div()
      .absolute()
      .inset_0()
      .bg(fillFrom)
      .border_1()
      .border_color(borderCol);
  }
  const cx = Math.max(0, Math.min(30, cutX));
  const cy = Math.max(0, Math.min(45, cutY));
  const verts = [
    ["0.40%", "1.50%"],
    [`${(99.6 - cx).toFixed(2)}%`, "1.50%"],
    ["99.60%", `${(1.5 + cy).toFixed(2)}%`],
    ["99.60%", "100.00%"],
    ["0.40%", "100.00%"],
  ];
  const polyFill = buildPolygonFill(verts);
  const borderPts = openBottom ? [verts[4], verts[0], verts[1], verts[2], verts[3]] : verts;
  const polyStroke = buildStrokePath(borderPts, 1, !openBottom);
  const topBar = topAccentCol ? buildStrokePath([verts[0], verts[1]], 2.0, false) : null;
  const bevelStroke = bevelCol ? buildStrokePath([verts[1], verts[2]], 1.8, false) : null;

  let fillBg = fillFrom;
  if (fillTo && Background?.linear_gradient) {
    fillBg = getCachedLinearGradient(180, fillFrom, fillTo, "oklab");
  }

  return div()
    .absolute()
    .inset_0()
    .when(Boolean(polyFill), (el) =>
      el.child(globalThis.window.paint_path(polyFill, fillBg).absolute().inset_0()),
    )
    .when(Boolean(polyFill && carbonWeave && Background?.pattern_slash), (el) =>
      el.child(
        globalThis.window
          .paint_path(polyFill, getCachedPatternSlash("#ffffff10", 3, 6))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(polyFill && carbonWeave && Background?.checkerboard), (el) =>
      el.child(
        globalThis.window
          .paint_path(polyFill, getCachedCheckerboard("#00000046", 3))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(polyFill && carbonWeave && Background?.pattern_slash), (el) =>
      el.child(
        globalThis.window
          .paint_path(polyFill, getCachedPatternSlash("#00000028", 1.2, 6))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(polyFill && checkerCol && Background?.checkerboard), (el) =>
      el.child(
        globalThis.window
          .paint_path(polyFill, getCachedCheckerboard(checkerCol, checkerSize))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(polyStroke), (el) =>
      el.child(globalThis.window.paint_path(polyStroke, borderCol).absolute().inset_0()),
    )
    .when(Boolean(topBar), (el) =>
      el.child(globalThis.window.paint_path(topBar, topAccentCol).absolute().inset_0()),
    )
    .when(Boolean(bevelStroke), (el) =>
      el.child(globalThis.window.paint_path(bevelStroke, bevelCol).absolute().inset_0()),
    );
}

export function renderDashedBusLine(lineCol, nodeCol = null, opts = {}) {
  const active = Boolean(opts?.active);
  const showNodes = active && opts?.showNodes !== false;
  if (!active) {
    return h_flex()
      .flex_1()
      .min_w(8)
      .mx(2)
      .items_center()
      .child(div().flex_1().h(1).bg(lineCol));
  }
  const packetCol = opts?.packetCol || nodeCol || lineCol;
  const mp = opts?.mp ?? null;
  const canAnimate =
    opts?.motionAllowed !== false &&
    (opts?.motionAllowed === true || Boolean(mp?.ambient));
  const travelMax = Math.max(24, Math.round((Number(opts?.busWidth) || 96) - 16));
  const canPaint = Boolean(globalThis.window?.paint_path);
  let dashPath = null;
  if (canPaint) {
    if (!_dashBusPath) {
      let pb = PathBuilder.stroke(1.0);
      if (typeof pb.dash_array === "function") pb = pb.dash_array([4, 3]);
      _dashBusPath = pb.move_to("0%", "50%").line_to("100%", "50%").build();
    }
    dashPath = _dashBusPath;
  }
  const dotColor = nodeCol || lineCol;
  return h_flex()
    .flex_1()
    .min_w(8)
    .mx(2)
    .items_center()
    .gap(2)
    .when(showNodes, (el) => el.child(div().size(2.5).flex_none().bg(dotColor)))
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
        ),
    )
    .when(showNodes, (el) => el.child(div().size(2.5).flex_none().bg(dotColor)));
}

// ── Shared color contrast utilities (for program_background adaptation) ──────

export function luminanceHex(hex) {
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) return 0;
  const lin = (v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function inkOn(hex) {
  const light = luminanceHex(hex);
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? "#000000" : "#ffffff";
}

export function mixHex(background, foreground, weight) {
  if (
    typeof background !== "string" ||
    typeof foreground !== "string" ||
    background.length < 7 ||
    foreground.length < 7
  ) {
    return foreground;
  }
  return (
    "#" +
    [1, 3, 5]
      .map((i) => {
        const base = parseInt(background.slice(i, i + 2), 16);
        const ink = parseInt(foreground.slice(i, i + 2), 16);
        return Math.round(base + (ink - base) * weight)
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}

export function programInk(baseTheme, background) {
  const fg = inkOn(background);
  return {
    ...baseTheme,
    foreground: fg,
    muted: mixHex(background, fg, 0.85),
    dim: mixHex(background, fg, 0.65),
    hover: mixHex(background, fg, 0.12),
    accent: fg,
    working: fg,
    blocked: fg,
    done: fg,
  };
}

// ── Shared shortcut formatter (mirrors Herdr's workspace-chrome formatting) ──

export function formatShortcut(keysStr, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"],
    ["alt", "alt"],
    ["shift", "shift"],
    ["fn", "function"],
    ["cmd", "platform"],
    ["super", "platform"],
    ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([
    ...Object.entries(labels),
    ["escape", "Esc"],
    ["pageup", "Page Up"],
    ["pagedown", "Page Down"],
  ]);
  const lowerAscii = (text) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

  return (keysStr ?? "")
    .split(/\p{White_Space}+/u)
    .filter(Boolean)
    .map((stroke) => {
      const parts = stroke.split("-");
      const held = new Set();
      let key;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const lower = lowerAscii(part);
        const mod = modifier.get(lower);
        if (mod) {
          held.add(mod);
        } else if (i === parts.length - 1) {
          if (/^[A-Z]$/.test(part)) held.add("shift");
          key = lower;
        } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
          key = "-";
          break;
        } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
          key = part;
          i++;
        } else {
          return stroke;
        }
      }
      if (key === undefined) {
        key = ["shift", "control", "alt", "platform", "function"].find((mod) => held.has(mod));
        if (key === undefined) return stroke;
        held.delete(key);
      }
      const first = [...key][0] ?? "";
      const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
      return [
        ...Object.keys(labels)
          .filter((mod) => held.has(mod))
          .map((mod) => labels[mod]),
        label,
      ].join(mac ? "" : "+");
    })
    .join(", ");
}

// ── Shared sidebar layout control (compatible with Herdr main / td layouts) ──

export const SIDEBAR = { id: "sidebar" };
export const DEFAULT_SIDEBAR_WIDTH = 296;
export const expanded = (width) => typeof width === "number" && width >= 160;
export const railWidth = () => (window()?.platform === "macos" ? 76 : 44);
export const sidebarMode = () => (layoutOptions().sidebar_button === "hide" ? "hide" : "rail");
export const sidebarWidthKey = (name = shared("layout")) =>
  JSON.stringify(["sidebar.width", name]);
export const resizeSidebar = (px) => run("layout.resize", { ...SIDEBAR, px });

const MARGIN = { id: "sheet-left-margin" };
export const hideSidebar = () => {
  run("layout.hide", SIDEBAR);
  run("layout.show", MARGIN);
};
export const showSidebar = () => {
  run("layout.show", SIDEBAR);
  run("layout.hide", MARGIN);
};

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export function rememberWidth(root, sidebar) {
  if (!sidebar || (!sidebar.hidden && expanded(sidebar.size?.px))) return;
  const key = sidebarWidthKey();
  if (expanded(shared(key))) return;
  const source = root?.cloned_from?.name;
  const inherited = [
    sidebar.size?.px,
    source ? shared(sidebarWidthKey(source)) : null,
    shared("sidebar.width"),
  ].find(expanded);
  if (inherited !== undefined) setShared(key, inherited);
}

export function toggleSidebar() {
  const root = layout();
  const sidebar = findNode(root, SIDEBAR.id);
  if (!sidebar) return;
  const width = sidebar.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
  if (sidebar.hidden || !expanded(width)) {
    rememberWidth(root, sidebar);
    const remembered = shared(sidebarWidthKey());
    resizeSidebar(
      expanded(width)
        ? width
        : expanded(remembered)
          ? remembered
          : DEFAULT_SIDEBAR_WIDTH,
    );
    if (sidebar.hidden) showSidebar();
    return;
  }
  setShared(sidebarWidthKey(), width);
  if (sidebarMode() === "hide") hideSidebar();
  else resizeSidebar(railWidth());
}
