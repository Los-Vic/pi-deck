import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, HoverCard, Popover } from "gpui-base";
import {
  MONOLITH_SURFACE,
  monoFont,
  displayFont,
  withAlpha,
  buildStrokePath,
  buildPolygonFill,
} from "./chrome_primitives.js";

function appendSlotItems(el, child, children) {
  let out = el;
  if (child !== undefined && child !== null && child !== false) {
    out = out.child(child);
  }
  if (Array.isArray(children)) {
    for (const item of children) {
      if (item !== undefined && item !== null && item !== false) {
        out = out.child(item);
      }
    }
  } else if (children !== undefined && children !== null && children !== false) {
    out = out.child(children);
  }
  return out;
}

function normalizeItems(slot) {
  if (slot === undefined || slot === null || slot === false) return [];
  if (Array.isArray(slot)) {
    return slot.filter((item) => item !== undefined && item !== null && item !== false);
  }
  return [slot];
}

function canPulseMotion(mp) {
  return Boolean(mp?.pulse ?? (mp?.ambient || mp?.enabled));
}

// ── MK-VIII // ZENITH CHRONO-SCOPE Faceted Polygonal Primitives ──────────────

const DIAMOND_PTS = [
  ["50%", "6%"],
  ["94%", "50%"],
  ["50%", "94%"],
  ["6%", "50%"],
];

/**
 * Computes true aspect-corrected percentage vertices [[xPct, yPct], ...] so
 * 45° chamfers stay geometrically true 45° at any button aspect ratio.
 */
export function buildFacetedPolygonPoints({
  widthPx = 76,
  heightPx = 28,
  bevelPx = 5.5,
  shape = "octagon",
  insetPx = 0,
} = {}) {
  const W = Math.max(20, Number(widthPx) || 76);
  const H = Math.max(14, Number(heightPx) || 28);
  const ins = Math.max(0, Number(insetPx) || 0);
  const x0 = (ins / W) * 100;
  const x1 = 100 - x0;
  const y0 = (ins / H) * 100;
  const y1 = 100 - y0;
  const fmt = (x, y) => [`${x.toFixed(2)}%`, `${y.toFixed(2)}%`];

  if (shape === "lozenge") {
    const tipPx = Math.min((H - ins * 2) * 0.48, Math.max(5, bevelPx * 1.35));
    const dx = Math.min(32, (tipPx / W) * 100);
    const ym = 50;
    return [
      fmt(x0 + dx, y0),
      fmt(x1 - dx, y0),
      fmt(x1, ym),
      fmt(x1 - dx, y1),
      fmt(x0 + dx, y1),
      fmt(x0, ym),
    ];
  }

  const b = Math.max(2, bevelPx - ins * 0.42);
  const dx = Math.min(28, (b / W) * 100);
  const dy = Math.min(40, (b / H) * 100);
  return [
    fmt(x0 + dx, y0),
    fmt(x1 - dx, y0),
    fmt(x1, y0 + dy),
    fmt(x1, y1 - dy),
    fmt(x1 - dx, y1),
    fmt(x0 + dx, y1),
    fmt(x0, y1 - dy),
    fmt(x0, y0 + dy),
  ];
}

const _jewelPathCache = new Map();
const _diamondPathCache = new Map();

/**
 * Renders a crisp 45° diamond reticle glyph (hollow or solid) using PathBuilder.
 */
export function renderDiamondGlyph({
  size = 6,
  color = "#84aca0",
  filled = false,
  strokeWidth = 1.0,
} = {}) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  if (!canPaint) {
    return div()
      .relative()
      .size(size)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .child(div().size(2).bg(color));
  }
  const cacheKey = `${Boolean(filled)}|${strokeWidth}`;
  let path = _diamondPathCache.get(cacheKey);
  if (path === undefined) {
    path = filled
      ? buildPolygonFill(DIAMOND_PTS)
      : buildStrokePath(DIAMOND_PTS, strokeWidth, true);
    if (_diamondPathCache.size >= 256) {
      _diamondPathCache.delete(_diamondPathCache.keys().next().value);
    }
    _diamondPathCache.set(cacheKey, path);
  }
  return div()
    .relative()
    .size(size)
    .flex_none()
    .when(Boolean(path), (el) =>
      el.child(globalThis.window.paint_path(path, color).absolute().inset_0()),
    );
}

/**
 * Paints an aspect-corrected faceted polygon (octagon or hexagonal lozenge)
 * with optional concentric solid inner jewel core separated by negative space.
 */
export function paintFacetedJewelCanvas({
  widthPx = 76,
  heightPx = 28,
  bevelPx = 5.5,
  shape = "octagon",
  outerFill = "#06070b",
  outerStroke = "#1e222e",
  outerStrokeW = 1.0,
  innerCoreFill = null,
  innerStroke = null,
  innerStrokeW = 0.85,
  innerInsetPx = 3,
} = {}) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  if (!canPaint) {
    return div()
      .absolute()
      .inset_0()
      .bg(innerCoreFill || outerFill);
  }

  const hasInner = Boolean(innerCoreFill);
  const hasInnerStroke = Boolean(innerStroke && innerStrokeW > 0);
  const cacheKey = `${Math.round(widthPx)}|${Math.round(heightPx)}|${bevelPx}|${shape}|${outerStrokeW}|${innerInsetPx}|${hasInner}|${hasInnerStroke}|${innerStrokeW}`;
  let cached = _jewelPathCache.get(cacheKey);
  if (!cached) {
    const outerInsetPx = Math.max(0.65, (Number(outerStrokeW) || 1) * 0.55);
    const outerVerts = buildFacetedPolygonPoints({
      widthPx,
      heightPx,
      bevelPx,
      shape,
      insetPx: outerInsetPx,
    });
    const outerFillPath = buildPolygonFill(outerVerts);
    const outerStrokePath =
      outerStrokeW > 0
        ? buildStrokePath(outerVerts, outerStrokeW, true)
        : null;

    let innerFillPath = null;
    let innerStrokePath = null;
    if (hasInner || hasInnerStroke) {
      const innerVerts = buildFacetedPolygonPoints({
        widthPx,
        heightPx,
        bevelPx,
        shape,
        insetPx: innerInsetPx,
      });
      if (hasInner) innerFillPath = buildPolygonFill(innerVerts);
      if (hasInnerStroke) innerStrokePath = buildStrokePath(innerVerts, innerStrokeW, true);
    }

    cached = { outerFillPath, outerStrokePath, innerFillPath, innerStrokePath };
    if (_jewelPathCache.size > 256) {
      _jewelPathCache.delete(_jewelPathCache.keys().next().value);
    }
    _jewelPathCache.set(cacheKey, cached);
  }

  const { outerFillPath, outerStrokePath, innerFillPath, innerStrokePath } = cached;

  return div()
    .absolute()
    .inset_0()
    .when(Boolean(outerFill && outerFillPath), (el) =>
      el.child(globalThis.window.paint_path(outerFillPath, outerFill).absolute().inset_0()),
    )
    .when(Boolean(outerStroke && outerStrokeW > 0 && outerStrokePath), (el) =>
      el.child(globalThis.window.paint_path(outerStrokePath, outerStroke).absolute().inset_0()),
    )
    .when(Boolean(innerCoreFill && innerFillPath), (el) =>
      el.child(globalThis.window.paint_path(innerFillPath, innerCoreFill).absolute().inset_0()),
    )
    .when(Boolean(innerStroke && !innerCoreFill && innerStrokePath), (el) =>
      el.child(globalThis.window.paint_path(innerStrokePath, innerStroke).absolute().inset_0()),
    );
}

/**
 * Tier 1: Deep obsidian recessed display surface (#040507), subtle inner hairline
 * border, zero raised top bevel, zero rounded corners.
 */
export function renderRecessedGlass({
  id,
  children,
  child,
  bg,
  borderCol,
  padding,
} = {}) {
  let el = div()
    .relative()
    .bg(bg || MONOLITH_SURFACE.glassBg)
    .border_1()
    .border_color(borderCol || MONOLITH_SURFACE.glassBorder)
    .overflow_hidden();

  if (id !== undefined && id !== null && id !== "") {
    el = el.id(id);
  }
  if (padding !== undefined && padding !== null) {
    el = el.p(padding);
  }
  return appendSlotItems(el, child, children);
}

/**
 * Tier 2/3: Tactile hardware keycap with independent 1px top specular bevel,
 * 1px bottom shadow edge, subtle side border, hover snap, optional engaged
 * solid plate state, and non-verbal micro-signifiers ("plus" | "caret" | "chamfer").
 */
export function renderKeycap({
  id,
  active = false,
  engaged = false,
  engagedBg,
  engagedFg,
  accentCol,
  height = 22,
  px = 6,
  gap = 4,
  signifier = null,
  signifierCol,
  flex1 = false,
  fullWidth = false,
  cursor = true,
  onClick,
  onMouseDown,
  onHover,
  child,
  children,
} = {}) {
  const plateBg = engagedBg || MONOLITH_SURFACE.engagedBg;
  const plateFg = engagedFg || "#f4f1ea";
  const rimCol = engaged
    ? withAlpha(plateBg, "a8")
    : active && accentCol
      ? withAlpha(accentCol, "98")
      : "#1e2028";

  let el = h_flex()
    .relative()
    .h(height)
    .px(px)
    .gap(gap)
    .items_center()
    .overflow_hidden()
    .bg("#040406")
    .border_1()
    .border_color(rimCol);

  if (engaged) {
    el = el.text_color(plateFg).hover((h) => h.border_color(plateBg));
  } else {
    el = el.hover((h) =>
      h
        .bg("#040406")
        .border_color(active && accentCol ? accentCol : "#cbd5e1b0")
        .text_color("#f4f1ea"),
    );
  }

  if (id !== undefined && id !== null && id !== "") {
    el = el.id(id);
  }
  if (flex1) {
    el = el.flex_1().min_w(0);
  } else {
    el = el.flex_none();
  }
  if (fullWidth) {
    el = el.w_full();
  }
  if (cursor) {
    el = el.cursor_pointer();
  }

  // Light-blade or subtle top catchlight (zero interior fill wash)
  if (engaged) {
    el = el.child(div().absolute().left(0).right(0).bottom(0).h(2).bg(plateBg));
  } else if (active && accentCol) {
    el = el.child(div().absolute().left(0).right(0).bottom(0).h(1.5).bg(accentCol));
  } else {
    el = el.child(div().absolute().top(0).left(0).right(0).h(1).bg("#ffffff1c"));
  }

  el = appendSlotItems(el, child, children);

  if (signifier === "plus") {
    el = el.child(
      div()
        .absolute()
        .top(1)
        .right(3)
        .font_family(monoFont())
        .text_size(8.5)
        .font_bold()
        .line_height(1)
        .text_color(signifierCol || (engaged ? plateFg : "#8b93a2"))
        .child("+"),
    );
  } else if (signifier === "caret") {
    el = el.child(
      div()
        .flex_none()
        .when(flex1 || fullWidth, (c) => c.ml_auto())
        .font_family(monoFont())
        .text_size(7)
        .line_height(1)
        .text_color(signifierCol || (engaged ? plateFg : "#7a8290"))
        .child("▾"),
    );
  } else if (signifier === "chamfer") {
    el = el.child(
      div()
        .absolute()
        .bottom(0)
        .right(1)
        .font_family(monoFont())
        .text_size(6)
        .line_height(1)
        .text_color(signifierCol || (engaged ? plateFg : "#5b6270"))
        .child("◢"),
    );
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

/**
 * Floating Optical Lens shell for HoverCard / Popover content.
 * Dark carbon obsidian surface, 1px crisp outer border, top 1.5px accent
 * hairline, subtle left optical reticle tick, optional header/footer slots.
 */
export function renderOpticalLensShell({
  width = 300,
  maxWidth,
  accentCol,
  eyebrow,
  title,
  badge,
  body,
  footer,
  t,
  pal,
} = {}) {
  const accent = accentCol || t?.accent || "#e35d3c";
  const inkCol = pal?.ink || t?.foreground || "#eceae4";
  const hasHeader = Boolean(eyebrow || title || badge);
  const bodyItems = normalizeItems(body);
  const footerItems = normalizeItems(footer);

  let el = v_flex()
    .relative()
    .w(width)
    .overflow_hidden()
    .bg(MONOLITH_SURFACE.lensBg)
    .border_1()
    .border_color(MONOLITH_SURFACE.lensBorder)
    .font_family(monoFont());

  if (maxWidth !== undefined && maxWidth !== null) {
    el = el.max_w(maxWidth);
  }

  // Top 1.5px accent hairline & left optical reticle tick
  el = el
    .child(div().absolute().top(0).left(0).right(0).h(1.5).bg(accent))
    .child(div().absolute().top(8).left(0).w(2).h(8).bg(withAlpha(accent, "cc")));

  if (hasHeader) {
    const headerLeft = v_flex()
      .min_w(0)
      .flex_1()
      .gap(1)
      .when(Boolean(eyebrow), (h) =>
        h.child(
          div()
            .font_family(monoFont())
            .text_size(8.5)
            .font_bold()
            .line_height(1.1)
            .text_color(withAlpha(accent, "cc"))
            .truncate()
            .child(String(eyebrow)),
        ),
      )
      .when(Boolean(title), (h) =>
        h.child(
          div()
            .font_family(monoFont())
            .text_size(10.5)
            .font_bold()
            .line_height(1.15)
            .text_color(inkCol)
            .truncate()
            .child(String(title)),
        ),
      );

    let headerRow = h_flex()
      .w_full()
      .items_center()
      .justify_between()
      .gap(6)
      .px(10)
      .pt(8)
      .pb(6)
      .border_b(1)
      .border_color("#ffffff12")
      .child(headerLeft);

    if (badge !== undefined && badge !== null && badge !== false) {
      const badgeEl =
        typeof badge === "string" || typeof badge === "number"
          ? div()
              .flex_none()
              .px(4)
              .py(1)
              .bg(MONOLITH_SURFACE.glassBg)
              .border_1()
              .border_color(MONOLITH_SURFACE.glassBorder)
              .font_family(monoFont())
              .text_size(8.5)
              .font_bold()
              .line_height(1.1)
              .text_color(withAlpha(accent, "ee"))
              .child(String(badge))
          : badge;
      headerRow = headerRow.child(badgeEl);
    }

    el = el.child(headerRow);
  }

  if (bodyItems.length > 0) {
    let bodyBox = v_flex().w_full().min_w(0).px(10).py(8).gap(5);
    for (const item of bodyItems) {
      bodyBox = bodyBox.child(item);
    }
    el = el.child(bodyBox);
  }

  if (footerItems.length > 0) {
    let footerBar = h_flex()
      .w_full()
      .items_center()
      .justify_end()
      .gap(4)
      .px(8)
      .py(6)
      .bg("#050609")
      .border_t(1)
      .border_color("#ffffff12");
    for (const item of footerItems) {
      footerBar = footerBar.child(item);
    }
    el = el.child(footerBar);
  }

  return el;
}

/**
 * Compact 20px tactile keycap button designed for HoverCard / Popover footers.
 * Stops mouse-down and click propagation so actions do not leak through overlays.
 */
export function renderLensActionButton({
  id,
  label,
  accentCol,
  danger = false,
  primary = false,
  onClick,
  t,
  pal,
} = {}) {
  const dangerCol = t?.ansi1 || "#d65d5a";
  const resolvedAccent = danger ? dangerCol : accentCol || t?.accent || MONOLITH_SURFACE.engagedBg;
  const fgCol = primary
    ? "#f4f1ea"
    : danger
      ? dangerCol
      : pal?.ink || t?.foreground || "#d8d6cf";

  return renderKeycap({
    id,
    height: 20,
    px: 8,
    gap: 4,
    engaged: primary,
    engagedBg: resolvedAccent,
    engagedFg: "#f4f1ea",
    active: danger || Boolean(accentCol),
    accentCol: resolvedAccent,
    onMouseDown: (_e, cx) => {
      if (cx && typeof cx.stop_propagation === "function") {
        cx.stop_propagation();
      }
    },
    onClick:
      typeof onClick === "function"
        ? (e, cx) => {
            if (cx && typeof cx.stop_propagation === "function") {
              cx.stop_propagation();
            }
            onClick(e, cx);
          }
        : undefined,
    child: div()
      .font_family(monoFont())
      .text_size(9)
      .font_bold()
      .line_height(1.1)
      .text_color(fgCol)
      .child(String(label ?? "")),
  });
}

/**
 * Native GPUI HoverCard wrapper for floating Optical Lenses.
 *
 * Anchor semantics (gpui::Anchor): `anchor` selects which corner/edge of the
 * floating card is pinned to the trigger. Defaults to `"top_left"` so the
 * card extends rightward and downward from left-sidebar triggers; callers can
 * override (e.g. `"top_right"`, `"right_center"`, `"bottom_left"`), and GPUI
 * clamps the surface inside window bounds either way.
 *
 * Note: `HoverCard` owns its own open state (no `.open(...)` prop) and wraps
 * `content` in an internal hover-tracking container so moving the pointer
 * onto the card keeps it open. `content` must be an Element (not a factory).
 */
export function wrapHoverLens({
  id,
  trigger,
  content,
  anchor = "top_left",
  openDelay = 120,
  closeDelay = 220,
} = {}) {
  if (!content || typeof HoverCard?.new !== "function") {
    return trigger;
  }
  return HoverCard.new(id)
    .anchor(anchor)
    .open_delay(openDelay)
    .close_delay(closeDelay)
    .trigger(trigger)
    .content(content);
}

/**
 * Lazy HoverCard wrapper that defers building `content` until the trigger is
 * hovered. Keeps the active lens id sticky on `over === false` so moving from
 * the trigger into the floating card never tears it down, and switching from A
 * to B only triggers a single repaint.
 */
export function wrapLazyHoverLens({
  owner,
  stateKey = "_activeHoverLensId",
  id,
  trigger,
  buildContent,
  anchor = "top_left",
  openDelay = 120,
  closeDelay = 220,
  onHover,
  hoverHighlight = false,
} = {}) {
  const applyHoverHighlight = (el) => {
    if (!hoverHighlight || typeof el?.hover !== "function") return el;
    const bgCol = typeof hoverHighlight === "string" ? hoverHighlight : "#ffffff0d";
    return el.hover((h) => h.bg(bgCol));
  };
  if (!owner || typeof buildContent !== "function") {
    return wrapHoverLens({
      id,
      anchor,
      openDelay,
      closeDelay,
      trigger: applyHoverHighlight(trigger),
      content: typeof buildContent === "function" ? buildContent() : undefined,
    });
  }
  const isActive = owner[stateKey] === id;
  const highlightedTrigger = applyHoverHighlight(trigger);
  const wiredTrigger =
    typeof highlightedTrigger?.on_hover === "function"
      ? highlightedTrigger.on_hover((over, cx) => {
          if (owner.closed) return;
          if (over === true && owner[stateKey] !== id) {
            owner[stateKey] = id;
            cx?.notify?.();
          }
          if (typeof onHover === "function") {
            onHover(over, cx);
          }
        })
      : highlightedTrigger;

  return wrapHoverLens({
    id,
    anchor,
    openDelay,
    closeDelay,
    trigger: wiredTrigger,
    content: isActive ? buildContent() : div(),
  });
}

/**
 * Native GPUI Popover wrapper for click-opened Optical Lenses.
 *
 * Controlled vs uncontrolled: in gpui-base, calling `.open(bool)` puts the
 * Popover into controlled mode. We only call `.open(open)` when `open` is a
 * boolean; otherwise `.default_open(defaultOpen)` is passed when boolean.
 */
export function wrapPopoverLens({
  id,
  trigger,
  content,
  anchor = "bottom_right",
  open,
  defaultOpen,
  onOpenChange,
  overlayClosable = true,
} = {}) {
  if (!content || typeof Popover?.new !== "function") {
    return trigger;
  }
  let el = Popover.new(id)
    .anchor(anchor)
    .overlay_closable(Boolean(overlayClosable));

  if (typeof open === "boolean") {
    el = el.open(open);
  } else if (typeof defaultOpen === "boolean") {
    el = el.default_open(defaultOpen);
  }
  if (typeof onOpenChange === "function") {
    el = el.on_open_change(onOpenChange);
  }

  return el.trigger(trigger).content(content);
}

/**
 * Controlled lazy Popover wrapper that only builds `content` while open.
 */
export function wrapLazyPopoverLens({
  owner,
  stateKey = "_activePopoverId",
  id,
  trigger,
  buildContent,
  anchor = "bottom_right",
  overlayClosable = true,
} = {}) {
  const isOpen = Boolean(owner && owner[stateKey] === id);
  return wrapPopoverLens({
    id,
    trigger,
    anchor,
    overlayClosable,
    open: isOpen,
    onOpenChange: (nextOpen, cx) => {
      if (!owner || owner.closed) return;
      const next = nextOpen
        ? id
        : owner[stateKey] === id
          ? null
          : owner[stateKey];
      if (next !== owner[stateKey]) {
        owner[stateKey] = next;
        cx?.notify?.();
      }
    },
    content: isOpen && typeof buildContent === "function" ? buildContent() : div(),
  });
}

/**
 * Normalized proportional green/red diff barcode with zero text labels.
 * Total bar width scales against `maxChurn` (minimum 4px when churn > 0),
 * split into solid addition/deletion segments over a recessed track.
 */
export function renderDiffBarcode({
  added = 0,
  removed = 0,
  maxChurn = 0,
  width = 48,
  height = 5,
  t,
} = {}) {
  const a = Math.max(0, Number(added) || 0);
  const r = Math.max(0, Number(removed) || 0);
  const churn = a + r;
  const addCol = "#84aca0";
  const remCol = "#c95956";

  const track = h_flex()
    .w(width)
    .h(height)
    .flex_none()
    .overflow_hidden()
    .bg("#16171e");

  if (churn <= 0) {
    return track;
  }

  const denom = Math.max(churn, Number(maxChurn) || 0, 1);
  const barW = Math.min(width, Math.max(4, Math.round((churn / denom) * width)));

  let addW = 0;
  let remW = 0;
  if (a > 0 && r > 0) {
    addW = Math.round((a / churn) * barW);
    if (barW >= 2) {
      addW = Math.max(1, Math.min(barW - 1, addW));
    }
    remW = Math.max(0, barW - addW);
  } else if (a > 0) {
    addW = barW;
  } else {
    remW = barW;
  }

  return track
    .when(addW > 0, (el) => el.child(div().w(addW).h_full().flex_none().bg(addCol)))
    .when(remW > 0, (el) => el.child(div().w(remW).h_full().flex_none().bg(remCol)));
}

/**
 * MK-X // BAUHAUS CHRONOGRAPH Orthogonal Architectural Cell Key.
 * Crisp square cell + centered capsule light-bar, zero polygon jaggies.
 */
export function renderObsidianLightKey({
  id,
  label,
  value = null,
  eyebrow = null,
  lit = false,
  hovered = false,
  bladeCol = "#e35d3c",
  bladeSide = "bottom",
  cutTL = 0,
  cutBR = 0,
  width = null,
  height = 34,
  px = 10,
  flex1 = false,
  fullWidth = false,
  pulse = null,
  mp = null,
  onClick,
  onMouseDown,
  onHover,
} = {}) {
  const isLit = Boolean(lit);
  const isHovered = Boolean(hovered);
  const hasValue = value !== null && value !== undefined && value !== "";
  const hasEyebrow = eyebrow !== null && eyebrow !== undefined && eyebrow !== "";

  let el = v_flex()
    .relative()
    .h(height)
    .px(px)
    .items_center()
    .justify_center()
    .gap(4)
    .overflow_hidden()
    .cursor_pointer()
    .bg("#040406")
    .border_1()
    .border_color(isLit ? withAlpha(bladeCol, "66") : "#1d1d20")
    .hover((h) => h.bg("#0e0e11"))
    .when(Boolean(width) && !flex1 && !fullWidth, (d) => d.w(width));

  if (id !== undefined && id !== null && id !== "") {
    el = el.id(id);
  }
  if (flex1) {
    el = el.flex_1().min_w(0);
  } else if (fullWidth) {
    el = el.w_full();
  } else {
    el = el.flex_none();
  }

  const barCol = isLit
    ? bladeCol
    : isHovered
      ? withAlpha(bladeCol, "cc")
      : "#222226";
  const labelCol = isLit ? "#f5f2eb" : isHovered ? "#e8e5de" : "#767572";
  const capsuleBar = div()
    .id(`${id}-bar`)
    .h(!isLit && isHovered ? 2.5 : 2)
    .w(isLit ? (isHovered ? 34 : 26) : isHovered ? 28 : 12)
    .rounded_full()
    .bg(barCol)
    .when(Boolean(mp?.spring), (b) =>
      b.spring("width", { response: 200, damping: 0.8 }),
    )
    .when(isLit && canPulseMotion(mp), (b) =>
      b.loop("opacity", {
        from: 0.24,
        to: 1.0,
        period: 2800,
        easing: "ease-in-out",
      }),
    );

  if (hasEyebrow) {
    const primaryText = hasValue ? value : label;
    el = el
      .child(
        div()
          .font_family(monoFont())
          .text_size(8.5)
          .font_bold()
          .line_height(1)
          .truncate()
          .text_color("#767572")
          .child(String(eyebrow)),
      )
      .child(
        div()
          .font_family(monoFont())
          .text_size(11)
          .font_bold()
          .line_height(1)
          .truncate()
          .text_color(labelCol)
          .child(String(primaryText ?? "")),
      )
      .child(capsuleBar);
  } else if (hasValue) {
    el = el
      .child(
        h_flex()
          .w_full()
          .gap(6)
          .items_center()
          .justify_between()
          .child(
            div()
              .flex_none()
              .font_family(monoFont())
              .text_size(11)
              .font_bold()
              .line_height(1)
              .text_color(labelCol)
              .child(String(label ?? "")),
          )
          .child(
            div()
              .min_w(0)
              .truncate()
              .font_family(monoFont())
              .text_size(11)
              .font_bold()
              .line_height(1)
              .text_color(isLit || isHovered ? "#f5f2eb" : "#c8c6c0")
              .child(String(value)),
          ),
      )
      .child(capsuleBar);
  } else {
    el = el
      .child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(11)
          .font_bold()
          .line_height(1)
          .text_color(labelCol)
          .child(String(label ?? "")),
      )
      .child(capsuleBar);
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

/**
 * BLACK-PANEL // RIM & BLADE Annunciator Plate.
 * 100% pure #040406 black interior in both unlit and lit states + 2.5px top Light-Blade.
 */
export function renderAnnunciatorPlate({
  id,
  label,
  sublabel = null,
  rightText = null,
  indexTag = null,
  lit = false,
  color = "#e35d3c",
  inkOnLit = null,
  height = 28,
  flex1 = false,
  fullWidth = false,
  px = 8,
  pulse = null,
  striped = false,
  cursor = false,
  onClick,
  onMouseDown,
} = {}) {
  const isLit = Boolean(lit);
  const hasIndex = indexTag !== null && indexTag !== undefined && indexTag !== "";
  const hasSub = sublabel !== null && sublabel !== undefined && sublabel !== "";
  const hasRight = rightText !== null && rightText !== undefined && rightText !== "";
  const centerLabel = hasIndex && !hasSub && !hasRight;
  const litTextCol = inkOnLit || "#f4f1ea";
  const litBorderCol = withAlpha(color, "98");

  let el = h_flex()
    .relative()
    .h(height)
    .px(px)
    .gap(5)
    .items_center()
    .justify_between()
    .overflow_hidden()
    .bg("#040406")
    .border_1()
    .border_color(isLit ? litBorderCol : "#1e2028");

  if (centerLabel) {
    el = el.justify_center().pt(5);
  }
  if (id !== undefined && id !== null && id !== "") {
    el = el.id(id);
  }
  if (flex1) {
    el = el.flex_1().min_w(0);
  } else {
    el = el.flex_none();
  }
  if (fullWidth) {
    el = el.w_full();
  }
  if (cursor || typeof onClick === "function") {
    el = el.cursor_pointer();
  }

  if (isLit) {
    // 100% opaque solid top optical bar + left 4px solid block
    el = el
      .child(div().absolute().top(0).left(0).right(0).h(3).bg(color))
      .child(div().absolute().top(0).bottom(0).left(0).w(4).bg(color));
  } else {
    // Dead-front dormant optical slot
    el = el.child(div().absolute().top(0).left(0).right(0).h(1.5).bg("#262932"));
  }

  if (hasIndex) {
    el = el.child(
      div()
        .absolute()
        .top(3.5)
        .left(4)
        .font_family(monoFont())
        .text_size(6.5)
        .font_bold()
        .line_height(1)
        .text_color(isLit ? withAlpha(color, "aa") : "#2c2b28")
        .child(String(indexTag)),
    );
  }

  const labelEl = div()
    .relative()
    .min_w(0)
    .truncate()
    .font_family(monoFont())
    .text_size(isLit ? 9.5 : 9)
    .font_bold()
    .line_height(1)
    .text_color(isLit ? litTextCol : "#464540")
    .child(String(label ?? ""));

  const leftGroup = hasSub
    ? v_flex()
        .relative()
        .min_w(0)
        .gap(1)
        .child(labelEl)
        .child(
          div()
            .font_family(monoFont())
            .text_size(7.5)
            .line_height(1)
            .truncate()
            .text_color(isLit ? "#c8c5be" : "#34332f")
            .child(String(sublabel)),
        )
    : labelEl;

  el = el.child(leftGroup);

  if (rightText !== null && rightText !== undefined && rightText !== "") {
    el = el.child(
      div()
        .relative()
        .flex_none()
        .when(isLit, (b) => b.px(4).py(1).bg(color))
        .font_family(monoFont())
        .text_size(8)
        .font_bold()
        .line_height(1)
        .text_color(isLit ? "#040406" : "#34332f")
        .child(String(rightText)),
    );
  }

  if (typeof onMouseDown === "function") {
    el = el.on_mouse_down("left", onMouseDown);
  }
  if (typeof onClick === "function") {
    el = el.on_click(onClick);
  }

  return el;
}

/**
 * MK-X // BAUHAUS CHRONOGRAPH Asymmetric 62:38 Architectural Header.
 * Flush orthogonal grid with rounded_full precision lens and centered micro capsule bars.
 */
export function renderMasterAnnunciatorBank({
  id = "deck-master-annunciator",
  phase = "idle",
  isWorking = false,
  isCompacting = false,
  pendingAsk = null,
  tacticalAlert = null,
  activeTool = null,
  activeToolElapsedText = null,
  turnElapsedText = null,
  widthPx = 280,
  cursor = false,
  mp = null,
  t,
  pal,
} = {}) {
  const thinkCol = t?.accent || "#e35d3c";
  const execCol = "#84aca0";
  const streamCol = t?.working || "#e08b58";
  const alertCol = t?.blocked || "#c95956";

  const isIntercept = Boolean(pendingAsk) || tacticalAlert === "intercept";
  const isOverdriveOrBlocked = phase === "blocked" || tacticalAlert === "overdrive";
  const isOverride = isIntercept || isOverdriveOrBlocked;

  let hood = v_flex()
    .id(id)
    .w_full()
    .flex_none()
    .bg("#040406")
    .border_b(1)
    .border_color("#1d1d20")
    .overflow_hidden();

  if (isOverride) {
    const isAsk = isIntercept;
    const overrideCol = isAsk ? streamCol : alertCol;
    const overrideLabel = isAsk
      ? "INTERCEPT"
      : phase === "blocked"
        ? "BLOCKED"
        : "OVERDRIVE";
    const overrideRight = isAsk
      ? pendingAsk?.title
        ? String(pendingAsk.title).toUpperCase().slice(0, 18)
        : "PILOT INPUT"
      : phase === "blocked"
        ? "HALTED"
        : "CTX CRITICAL";

    const strobeBeacon = div()
      .w(10)
      .flex_none()
      .font_family(monoFont())
      .text_size(10)
      .font_bold()
      .line_height(1)
      .text_color(overrideCol)
      .child("●")
      .when(Boolean(mp?.frames), (s) =>
        s.frames(["●", " ", "●", " ", " ", " ", " ", " "], 110),
      );

    const overrideBar = h_flex()
      .id(`${id}-override`)
      .relative()
      .w_full()
      .h(44)
      .px(12)
      .items_center()
      .justify_between()
      .bg("#0b0607")
      .border_b(1)
      .border_color(overrideCol)
      .overflow_hidden()
      .child(
        h_flex()
          .flex_none()
          .items_center()
          .gap(8)
          .child(div().size(8).flex_none().rounded_full().bg(overrideCol))
          .child(
            div()
              .font_family(monoFont())
              .text_size(12)
              .font_bold()
              .line_height(1)
              .text_color(overrideCol)
              .child(overrideLabel),
          )
          .child(strobeBeacon),
      )
      .child(
        div()
          .relative()
          .flex_none()
          .font_family(monoFont())
          .text_size(10)
          .font_bold()
          .line_height(1)
          .text_color(overrideCol)
          .child(overrideRight),
      );

    hood = hood.child(overrideBar);
  } else {
    const isLit = Boolean(isWorking || isCompacting);
    const activeKey = isCompacting
      ? "cmp"
      : !isWorking
        ? null
        : phase === "tool"
          ? "exec"
          : phase === "streaming"
            ? "stream"
            : "think";
    const activeCol =
      activeKey === "exec"
        ? execCol
        : activeKey === "stream" || activeKey === "cmp"
          ? streamCol
          : thinkCol;
    const headlineText = isCompacting
      ? "COMPACTING"
      : !isWorking
        ? "STANDBY"
        : phase === "tool"
          ? "EXECUTING"
          : phase === "streaming"
            ? "STREAMING"
            : "THINKING";

    const lensDot = div()
      .id(`${id}-lens`)
      .size(8)
      .flex_none()
      .rounded_full()
      .when(isLit, (d) => d.bg(activeCol))
      .when(!isLit, (d) => d.border(1.5).border_color("#84aca0").bg("#84aca033"))
      .when(!isLit && canPulseMotion(mp), (d) =>
        d.loop("opacity", {
          from: 0.16,
          to: 0.96,
          period: 2800,
          easing: "ease-in-out",
        }),
      )
      .when(isLit && canPulseMotion(mp), (d) =>
        d.loop("opacity", {
          from: 0.28,
          to: 1.0,
          period: 1100,
          easing: "ease-in-out",
        }),
      );

    const leftCluster = h_flex()
      .flex_1()
      .min_w(0)
      .gap(8)
      .items_center()
      .child(lensDot)
      .child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(12.5)
          .font_bold()
          .line_height(1)
          .text_color(isLit ? "#f5f2eb" : "#767572")
          .child(headlineText),
      );

    if (isLit) {
      leftCluster.child(
        div()
          .w(8)
          .flex_none()
          .font_family(monoFont())
          .text_size(10)
          .font_bold()
          .line_height(1)
          .text_color(activeCol)
          .child("•")
          .when(Boolean(mp?.frames), (s) =>
            s.frames(["•", " ", "•", " ", " ", " ", " ", " ", " ", " "], 115),
          ),
      );
      if (turnElapsedText) {
        leftCluster.child(
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(11.5)
            .font_bold()
            .line_height(1)
            .text_color("#d8d5ce")
            .child(String(turnElapsedText)),
        );
      }
    }

    const microDefs = isCompacting
      ? [
          { key: "think", label: "THK", col: thinkCol },
          { key: "exec", label: "EXE", col: execCol },
          { key: "cmp", label: "CMP", col: streamCol },
        ]
      : [
          { key: "think", label: "THK", col: thinkCol },
          { key: "exec", label: "EXE", col: execCol },
          { key: "stream", label: "STR", col: streamCol },
        ];

    const phaseIdx =
      activeKey === "exec"
        ? 1
        : activeKey === "stream" || activeKey === "cmp"
          ? 2
          : 0;
    const phaseBeamW = isLit ? 20 : 0;
    const phaseBeamLeft = phaseIdx * 34 + Math.round((34 - phaseBeamW) / 2);

    const microRow = h_flex()
      .id(`${id}-micro-bank`)
      .relative()
      .w(102)
      .h(30)
      .flex_none()
      .gap(0)
      .items_center()
      .children(
        microDefs.map((m) => {
          const litMicro = activeKey === m.key;
          return v_flex()
            .id(`${id}-${m.key}`)
            .w(34)
            .h(30)
            .flex_none()
            .items_center()
            .justify_center()
            .pb(4)
            .child(
              div()
                .font_family(monoFont())
                .text_size(9)
                .font_bold()
                .line_height(1)
                .text_color(litMicro ? "#f5f2eb" : "#52514f")
                .child(m.label),
            );
        }),
      )
      .child(
        div()
          .id(`${id}-phase-beam`)
          .absolute()
          .bottom(3)
          .left(phaseBeamLeft)
          .w(phaseBeamW)
          .h(2)
          .rounded_full()
          .bg(activeCol)
          .when(Boolean(mp?.spring), (b) =>
            b
              .spring("left", { response: 200, damping: 0.8 })
              .spring("width", { response: 200, damping: 0.82 }),
          ),
      );

    const mainHood = h_flex()
      .id(`${id}-hood`)
      .relative()
      .w_full()
      .h(44)
      .px(12)
      .items_center()
      .justify_between()
      .gap(8)
      .bg("#040406")
      .overflow_hidden()
      .when(cursor, (el) => el.cursor_pointer().hover((h) => h.bg("#0d0d0f")))
      .child(leftCluster)
      .child(div().w(1).h(20).flex_none().bg("#1d1d20"))
      .child(microRow);

    hood = hood.child(mainHood);
  }

  if (activeTool) {
    let strip = h_flex()
      .relative()
      .w_full()
      .h(28)
      .px(12)
      .gap(7)
      .items_center()
      .bg("#08080a")
      .border_t(1)
      .border_color("#1a1a1d")
      .overflow_hidden()
      .child(
        div()
          .id(`${id}-tool-dot`)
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
    hood = hood.child(strip);
  }

  return hood;
}

/**
 * MK-X // BAUHAUS CHRONOGRAPH Flush Architectural Interlock Switch Bank.
 * Zero gaps between cells, partitioned by crisp 20px inset hairlines,
 * centered capsule light-bars with spring width animation.
 */
export function renderInterlockKeyBank({
  id = "deck-interlock-bank",
  items = [],
  height = 46,
  bankWidthPx = 216,
  orientation = "horizontal",
  energized = false,
  mp = null,
  flex1 = true,
} = {}) {
  const isVertical = orientation === "vertical";
  let well = (isVertical ? v_flex() : h_flex())
    .id(id)
    .relative()
    .bg("#040406")
    .overflow_hidden()
    .when(!isVertical, (el) => el.h(height).items_center());

  if (flex1 && !isVertical) {
    well = well.flex_1().min_w(0);
  }

  const count = Math.max(1, items.length);
  const activeIndex = Math.max(0, items.findIndex((it) => Boolean(it?.latched)));
  const activeItem = items[activeIndex] || items[0] || {};
  const activeLampCol = activeItem?.queued
    ? "#e08b58"
    : activeItem?.accentCol || "#e35d3c";
  const isLiveBank = Boolean(energized && activeItem?.latched);
  const slotW = Math.max(44, Math.floor(bankWidthPx / count));
  const beamW = isLiveBank
    ? Math.max(36, slotW - 14)
    : Math.min(44, Math.max(24, Math.round(slotW * 0.48)));
  const beamH = isLiveBank ? 3.5 : 3;
  const beamLeft = Math.round(activeIndex * slotW + (slotW - beamW) / 2);
  const topW = isLiveBank ? slotW : 0;
  const topLeft = Math.round(activeIndex * slotW + (slotW - topW) / 2);

  const N = items.length;
  for (let i = 0; i < N; i++) {
    if (i > 0) {
      well = well.child(
        isVertical
          ? div().w_full().h(1).flex_none().bg("#1d1d20")
          : div().w(1).h(18).flex_none().bg("#1d1d20"),
      );
    }

    const item = items[i] || {};
    const keyId = item.id || `${id}-key-${i}`;
    const label = String(item.label ?? "");
    const latched = Boolean(item.latched);
    const queued = Boolean(item.queued);
    const isActive = latched || queued;
    const isHovered = Boolean(item.hovered);
    const isLiveCore = Boolean(energized && latched);
    const accentCol = item.accentCol || "#e35d3c";
    const lampCol = queued ? "#e08b58" : accentCol;
    const displayLabel = queued ? `↻ ${label}` : label;

    let slot = v_flex()
      .id(keyId)
      .relative()
      .h(height)
      .items_center()
      .justify_center()
      .cursor_pointer()
      .bg(isLiveCore ? "#0c0909" : "#040406")
      .hover((h) => h.bg("#0e0e11"))
      .when(!isVertical, (s) => s.flex_1().min_w(0).pb(4))
      .when(isVertical, (s) => s.w_full().gap(5));

    slot = slot.child(
      div()
        .font_family(monoFont())
        .text_size(12.5)
        .font_bold()
        .line_height(1)
        .text_color(
          isActive ? "#f5f2eb" : isHovered ? "#dfddd6" : "#706f6c",
        )
        .truncate()
        .child(displayLabel),
    );

    if (isVertical) {
      slot = slot.child(
        div()
          .id(`${keyId}-bar`)
          .w(isLiveCore ? 42 : isActive ? 26 : isHovered ? 18 : 10)
          .h(isActive ? 3 : 1.5)
          .rounded_full()
          .bg(isActive ? lampCol : isHovered ? "#52514f" : "#1c1c1f")
          .when(Boolean(mp?.spring), (b) =>
            b.spring("width", { response: 210, damping: 0.82 }),
          ),
      );
    } else {
      slot = slot.child(
        h_flex()
          .absolute()
          .bottom(4.5)
          .left(0)
          .right(0)
          .justify_center()
          .child(
            div()
              .id(`${keyId}-detent`)
              .w(!isActive && isHovered ? 36 : 10)
              .h(!isActive && isHovered ? 2.5 : 1.5)
              .rounded_full()
              .bg(!isActive && isHovered ? withAlpha(lampCol, "cc") : "#222226")
              .opacity(isActive ? 0 : 1)
              .when(Boolean(mp?.spring), (d) =>
                d.spring("width", { response: 200, damping: 0.8 }),
              ),
          ),
      );
    }

    if (typeof item.onMouseDown === "function") {
      slot = slot.on_mouse_down("left", item.onMouseDown);
    }
    if (typeof item.onClick === "function") {
      slot = slot.on_click(item.onClick);
    }
    if (typeof item.onHover === "function") {
      slot = slot.on_hover(item.onHover);
    }
    well = well.child(slot);
  }

  if (!isVertical) {
    well = well
      .child(
        div()
          .id(`${id}-magnetic-top-beam`)
          .absolute()
          .top(0)
          .left(topLeft)
          .w(topW)
          .h(2)
          .bg(activeLampCol)
          .when(Boolean(mp?.spring), (b) =>
            b
              .spring("left", { response: 210, damping: 0.78 })
              .spring("width", { response: 210, damping: 0.82 }),
          ),
      )
      .child(
        div()
          .id(`${id}-magnetic-beam`)
          .absolute()
          .bottom(4)
          .left(beamLeft)
          .w(beamW)
          .h(beamH)
          .rounded_full()
          .bg(activeLampCol)
          .when(Boolean(mp?.spring), (b) =>
            b
              .spring("left", { response: 210, damping: 0.78 })
              .spring("width", { response: 210, damping: 0.82 }),
          )
          .when(!isLiveBank && canPulseMotion(mp), (b) =>
            b.loop("opacity", {
              from: 0.22,
              to: 1.0,
              period: 2800,
              easing: "ease-in-out",
            }),
          )
          .when(isLiveBank && canPulseMotion(mp), (b) =>
            b.loop("opacity", {
              from: 0.38,
              to: 1.0,
              period: 1200,
              easing: "ease-in-out",
            }),
          ),
      );
  }

  return well;
}

/**
 * BLACK-PANEL // RIM & BLADE Momentary Push-Switch with 2px bottom light-blade.
 */
export function renderTactilePushKey({
  id,
  label,
  value = null,
  ledCol = null,
  ledLit = false,
  height = 24,
  px = 6,
  flex1 = false,
  fullWidth = false,
  onClick,
  onMouseDown,
} = {}) {
  const isLit = Boolean(ledLit);
  const lampCol = ledCol || "#e35d3c";
  const hasValue = value !== null && value !== undefined && value !== "";

  let slot = div()
    .relative()
    .h(height)
    .bg("#040406")
    .border_1()
    .border_color(isLit ? withAlpha(lampCol, "98") : "#1f2129")
    .overflow_hidden()
    .cursor_pointer()
    .hover((h) => h.border_color(isLit ? lampCol : "#cbd5e1b0").text_color("#f4f1ea"));

  if (id !== undefined && id !== null && id !== "") {
    slot = slot.id(id);
  }
  if (flex1) {
    slot = slot.flex_1().min_w(0);
  } else if (fullWidth) {
    slot = slot.w_full();
  } else {
    slot = slot.flex_none();
  }

  if (!isLit) {
    slot = slot.child(div().absolute().top(0).left(0).right(0).h(1).bg("#ffffff1c"));
  }

  // Bottom 2px light-blade
  slot = slot.child(
    div()
      .absolute()
      .bottom(0)
      .left(0)
      .right(0)
      .h(isLit ? 2 : 1.5)
      .bg(isLit ? lampCol : "#282b34"),
  );
  if (isLit) {
    slot = slot.child(
      div().absolute().bottom(0).left(0).right(0).h(1).bg("#ffffffa8"),
    );
  }

  let row = h_flex()
    .relative()
    .size_full()
    .px(px)
    .gap(5)
    .items_center()
    .when(hasValue, (el) => el.justify_between())
    .child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(8)
        .font_bold()
        .line_height(1)
        .text_color(isLit ? "#f4f1ea" : "#8e939d")
        .child(String(label ?? "")),
    );

  if (hasValue) {
    row = row.child(
      div()
        .min_w(0)
        .truncate()
        .font_family(monoFont())
        .text_size(8.5)
        .font_bold()
        .line_height(1)
        .text_color(isLit ? "#f4f1ea" : "#c8c6c0")
        .child(String(value)),
    );
  }

  slot = slot.child(row);

  if (typeof onMouseDown === "function") {
    slot = slot.on_mouse_down("left", onMouseDown);
  }
  if (typeof onClick === "function") {
    slot = slot.on_click(onClick);
  }
  return slot;
}

/**
 * MK-X // BAUHAUS CHRONOGRAPH Paired Right Architectural Kill Switch Cell.
 * Flush divider, precision circular lens, top armed hairline, centered capsule light-bar.
 */
export function renderGuardedKillSwitch({
  id = "deck-guarded-halt",
  armed = false,
  hovered = false,
  label = "HALT",
  height = 46,
  width = 88,
  onTrigger,
  onHover,
  mp,
  t,
} = {}) {
  const labelText = String(label ?? "HALT");
  const isArmed = Boolean(armed);

  let el = h_flex()
    .id(id)
    .relative()
    .flex_none()
    .w(width)
    .h(height)
    .border_l(1)
    .border_color(isArmed ? "#d94e47" : "#1d1d20")
    .bg(isArmed ? "#d94e47" : "#040406")
    .items_center()
    .justify_center()
    .gap(5)
    .overflow_hidden()
    .when(isArmed, (e) => e.cursor_pointer().hover((h) => h.bg("#e85b54")))
    .when(!isArmed, (e) => e.cursor_default())
    .child(
      isArmed
        ? div().size(7.5).flex_none().rounded(1.5).bg("#040406")
        : div().size(7).flex_none().rounded_full().border_1().border_color("#3a3a3e"),
    )
    .child(
      div()
        .font_family(monoFont())
        .text_size(isArmed ? 12 : 11.5)
        .font_weight(isArmed ? 800 : 700)
        .line_height(1)
        .text_color(isArmed ? "#040406" : "#4a4947")
        .child(labelText),
    );

  if (isArmed) {
    el = el
      .on_mouse_down("left", (_e, cx) => {
        if (cx && typeof cx.stop_propagation === "function") cx.stop_propagation();
      })
      .on_click((e, cx) => {
        if (cx && typeof cx.stop_propagation === "function") cx.stop_propagation();
        if (typeof onTrigger === "function") onTrigger(e, cx);
      });
  }

  if (typeof onHover === "function") {
    el = el.on_hover(onHover);
  }
  return el;
}
