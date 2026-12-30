import { div, image, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, layoutOptions, run, setShared, settings, shared, window } from "herdr";
import { detectDeckThemeVariant } from "./deck_model.js";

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

function getCachedLinearGradient(angle, fromColor, toColor, colorSpace = "oklab") {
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

function getCachedPatternSlash(color, width, interval) {
  const key = `ps|${color}|${width}|${interval}`;
  const hit = lruGet(_bgCache, key);
  if (hit !== undefined) return hit;
  return lruSet(_bgCache, key, Background.pattern_slash(color, width, interval));
}

export function resolveDeckThemeVariant(t) {
  return detectDeckThemeVariant(t?.accent);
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

export function deckPalette(t) {
  const variant = resolveDeckThemeVariant(t);
  const isAmethyst = variant === "amethyst";
  return {
    variant,
    ink: isAmethyst ? "#dfd6d8" : "#ded8cc",
    inkOnPlate: isAmethyst ? "#141115" : "#111113",
    plateBg: isAmethyst ? "#d9cfd1" : "#d8d2c6",
    cool: t?.ansi6 || (isAmethyst ? "#829e93" : "#7d9c91"),
    steel: t?.ansi4 || (isAmethyst ? "#988eb0" : "#989da6"),
    hairline: withAlpha(t?.border, "58"),
    hairlineSoft: withAlpha(t?.border, "30"),
    wellBg: isAmethyst ? "#0c0a0d" : "#0b0b0c",
    glassFrom: isAmethyst ? "#18141c" : "#17171a",
    glassTo: isAmethyst ? "#0b090e" : "#0b0b0d",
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
  const pulse = Boolean(opts?.pulse);
  const period = opts?.period ?? 2400;
  const variant = resolveDeckThemeVariant(t);

  let texture = "radial-glow-vermilion.png";
  if (tone === "alert") {
    texture = "radial-glow-alert.png";
  } else if (tone === "cool") {
    texture = "radial-glow-cyan.png";
  } else if (variant === "amethyst") {
    texture = "radial-glow-amethyst.png";
  }

  return image(`mods/pi-deck/textures/${texture}`)
    .absolute()
    .size(size)
    .opacity(opacity)
    .when(opts?.left !== null && opts?.left !== undefined, (el) => el.left(opts.left))
    .when(opts?.top !== null && opts?.top !== undefined, (el) => el.top(opts.top))
    .when(opts?.right !== null && opts?.right !== undefined, (el) => el.right(opts.right))
    .when(opts?.bottom !== null && opts?.bottom !== undefined, (el) => el.bottom(opts.bottom))
    .when(pulse, (el) =>
      el.loop("opacity", {
        from: Math.max(0.04, Number((opacity * 0.55).toFixed(3))),
        to: opacity,
        period,
        easing: "ease-in-out",
      }),
    );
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
}) {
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

/**
 * Authentic 4-layer smoked optical glass / fighter MFD cockpit frame.
 */
export function renderGlassCockpitFrame({
  cutX = 4.5,
  cutY = 4.8,
  fillFrom,
  fillTo = null,
  borderCol,
  accentCol = null,
  leftRailCol = null,
  leftRailPulse = false,
  slashCol = null,
  topWashCol = null,
  topWashStop = 0.30,
  isWorking = false,
  isAlert = false,
}) {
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
  const [x1, y1] = verts[3];

  // Layer 1: Smoked Crystal Cavity (165° deep smoked gradient, oklab)
  const polyFill = buildPolygonFill(verts);
  let fillBg = fillFrom;
  if (fillTo && Background?.linear_gradient) {
    fillBg = getCachedLinearGradient(165, fillFrom, fillTo, "oklab");
  }

  // Layer 2: Diagonal Optical Glass Reflection Plane / Glaze
  // GPUI Background.linear_gradient takes 2 stops, so pair the full diagonal plane
  // with an upper-left mid sheen sub-plane to achieve crisp #ffffff12/#ffffff18 -> #ffffff05 -> #ffffff00 falloff.
  const glazeVerts = [
    [x0, y0],
    ["70.00%", y0],
    [x0, "46.00%"],
  ];
  const glazePoly = buildPolygonFill(glazeVerts);
  const glazeTopCol = isWorking ? "#ffffff18" : isAlert ? "#ffffff14" : "#ffffff12";
  const glazeMidCol = "#ffffff05";
  const glazeInnerVerts = [
    [x0, y0],
    ["48.00%", y0],
    [x0, "30.00%"],
  ];
  const glazeInnerPoly = buildPolygonFill(glazeInnerVerts);

  let glazeBg = glazeTopCol;
  let glazeInnerBg = glazeMidCol;
  if (Background?.linear_gradient) {
    glazeBg = getCachedStopGradient(138, glazeTopCol, 0, "#ffffff00", 0.85, "oklab");
    glazeInnerBg = getCachedStopGradient(138, glazeMidCol, 0, "#ffffff00", 0.92, "oklab");
  }

  // Ultra-thin optical sheen crease along the diagonal reflection edge
  const glazeCrease = buildStrokePath([["70.00%", y0], [x0, "46.00%"]], 0.75, false);

  // Soft counter-reflection sheen in lower-right corner
  const counterVerts = [
    [x1, y1],
    ["46.00%", y1],
    [x1, "62.00%"],
  ];
  const counterPoly = buildPolygonFill(counterVerts);
  let counterBg = "#ffffff07";
  if (Background?.linear_gradient) {
    counterBg = getCachedStopGradient(318, "#ffffff07", 0, "#ffffff00", 0.78, "oklab");
  }

  // Layer 3: Sub-surface Top Wash (never suppressed in cruise/idle) & Optional Alert Slash
  let topWashBg = null;
  if (polyFill && topWashCol && Background?.linear_gradient) {
    const stopPct = Math.max(0.05, Math.min(1, Number(topWashStop) || 0.30));
    topWashBg = getCachedStopGradient(180, topWashCol, 0, withAlpha(topWashCol, "00"), stopPct, "oklab");
  }

  // Layer 4: Fresnel Specular Rim + Recessed Glass Thickness Bevel + Always-On Accent Chamfers
  const polyStroke = buildStrokePath(verts, 1.1, true);
  const topInnerShadow = buildStrokePath(
    [
      [`${(ix + 0.35).toFixed(2)}%`, `${(iy + 0.55).toFixed(2)}%`],
      [`${Math.max(ix + 0.35, 100 - ix - cutX - 0.15).toFixed(2)}%`, `${(iy + 0.55).toFixed(2)}%`],
    ],
    1.0,
    false,
  );

  const fresnelTop = buildStrokePath([verts[0], verts[1]], 1.2, false);
  let fresnelTopBg = "#ffffff34";
  if (Background?.linear_gradient) {
    fresnelTopBg = getCachedLinearGradient(90, "#ffffff34", "#ffffff10", "oklab");
  }

  const fresnelBottom = buildStrokePath([verts[3], verts[4]], 0.85, false);
  const bevelTopRight = accentCol ? buildStrokePath([verts[1], verts[2]], 1.5, false) : null;
  const leftEmitterRail = leftRailCol
    ? buildStrokePath([verts[4], verts[5], verts[0]], 1.6, false)
    : null;

  return div()
    .absolute()
    .inset_0()
    // Layer 1: Smoked Crystal Cavity
    .when(Boolean(polyFill), (el) =>
      el.child(globalThis.window.paint_path(polyFill, fillBg).absolute().inset_0()),
    )
    // Layer 2: Diagonal Optical Glass Reflection Plane + Crease + Counter-Reflection
    .when(Boolean(glazePoly), (el) =>
      el.child(globalThis.window.paint_path(glazePoly, glazeBg).absolute().inset_0()),
    )
    .when(Boolean(glazeInnerPoly), (el) =>
      el.child(globalThis.window.paint_path(glazeInnerPoly, glazeInnerBg).absolute().inset_0()),
    )
    .when(Boolean(glazeCrease), (el) =>
      el.child(globalThis.window.paint_path(glazeCrease, "#ffffff0d").absolute().inset_0()),
    )
    .when(Boolean(counterPoly), (el) =>
      el.child(globalThis.window.paint_path(counterPoly, counterBg).absolute().inset_0()),
    )
    // Layer 3: Optional Alert Slash + Always-On Sub-surface Top Wash
    .when(Boolean(polyFill && slashCol && Background?.pattern_slash), (el) =>
      el.child(
        globalThis.window
          .paint_path(polyFill, getCachedPatternSlash(slashCol, 1.4, 8))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(polyFill && topWashBg), (el) =>
      el.child(globalThis.window.paint_path(polyFill, topWashBg).absolute().inset_0()),
    )
    // Layer 4: Outer Border + Inner Thickness Bevel + Always-On Fresnel Rims + Accent Chamfers
    .when(Boolean(polyStroke), (el) =>
      el.child(globalThis.window.paint_path(polyStroke, borderCol).absolute().inset_0()),
    )
    .when(Boolean(topInnerShadow), (el) =>
      el.child(globalThis.window.paint_path(topInnerShadow, "#000000b8").absolute().inset_0()),
    )
    .when(Boolean(fresnelTop), (el) =>
      el.child(globalThis.window.paint_path(fresnelTop, fresnelTopBg).absolute().inset_0()),
    )
    .when(Boolean(fresnelBottom), (el) =>
      el.child(globalThis.window.paint_path(fresnelBottom, "#ffffff16").absolute().inset_0()),
    )
    .when(Boolean(bevelTopRight), (el) =>
      el.child(globalThis.window.paint_path(bevelTopRight, accentCol).absolute().inset_0()),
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
    fillBg = Background.linear_gradient(180, fillFrom, fillTo);
    if (typeof fillBg.color_space === "function") fillBg = fillBg.color_space("oklab");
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
        )
        .when(canAnimate, (el) =>
          el.child(
            div()
              .absolute()
              .top(2)
              .left(0)
              .w(10)
              .h(2)
              .bg(packetCol)
              .loop("left", { from: 0, to: travelMax, period: 1600, easing: "ease-in-out" }),
          ),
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
