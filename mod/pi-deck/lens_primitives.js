import { div, Background, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, HoverCard, Popover } from "gpui-base";
import {
  MONOLITH_SURFACE,
  monoFont,
  displayFont,
  withAlpha,
  buildStrokePath,
  buildPolygonFill,
} from "./chrome_primitives.js";

let _lensUnitRectPath = null;
function getLensUnitRectPath() {
  if (_lensUnitRectPath) return _lensUnitRectPath;
  if (!PathBuilder?.fill) return null;
  _lensUnitRectPath = PathBuilder.fill()
    .move_to("0%", "0%")
    .line_to("100%", "0%")
    .line_to("100%", "100%")
    .line_to("0%", "100%")
    .close()
    .build();
  return _lensUnitRectPath;
}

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
 * BLACK-PANEL // RIM & BLADE Obsidian Light-Blade Switch.
 * 100% pure #040406 black interior in all states — expresses idle / hover / lit
 * exclusively via 1px Optical Bright Rims + 2px Emissive Light-Blades.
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
  height = 28,
  px = 8,
  flex1 = false,
  fullWidth = false,
  pulse = null,
  onClick,
  onMouseDown,
  onHover,
} = {}) {
  const isLit = Boolean(lit);
  const isHovered = Boolean(hovered);
  const canPaint = Boolean(globalThis.window?.paint_path);
  const tl = Math.max(0, Math.min(45, Number(cutTL) || 0));
  const br = Math.max(0, Math.min(45, Number(cutBR) || 0));
  const tlX = tl * 0.65;
  const brX = br * 0.65;
  const hasChamfer = (tl > 0 || br > 0) && canPaint;
  const side = bladeSide === "left" || bladeSide === "top" ? bladeSide : "bottom";
  const rimCol = isLit
    ? withAlpha(bladeCol, isHovered ? "e0" : "98")
    : isHovered
      ? "#cbd5e1b0"
      : "#1f2129";
  const hasValue = value !== null && value !== undefined && value !== "";
  const hasEyebrow = eyebrow !== null && eyebrow !== undefined && eyebrow !== "";

  let polyFill = null;
  let polyStroke = null;
  let topGlintStroke = null;
  if (hasChamfer) {
    const verts = [];
    if (tl > 0) {
      verts.push(["0.00%", `${tl.toFixed(2)}%`]);
      verts.push([`${tlX.toFixed(2)}%`, "0.00%"]);
    } else {
      verts.push(["0.00%", "0.00%"]);
    }
    verts.push(["100.00%", "0.00%"]);
    if (br > 0) {
      verts.push(["100.00%", `${(100 - br).toFixed(2)}%`]);
      verts.push([`${(100 - brX).toFixed(2)}%`, "100.00%"]);
    } else {
      verts.push(["100.00%", "100.00%"]);
    }
    verts.push(["0.00%", "100.00%"]);
    polyFill = buildPolygonFill(verts);
    polyStroke = buildStrokePath(verts, 1.0, true);
    if (!isLit && !isHovered) {
      const topStart = tl > 0 ? verts[1] : verts[0];
      const topEnd = tl > 0 ? verts[2] : verts[1];
      topGlintStroke = buildStrokePath([topStart, topEnd], 1.0, false);
    }
  }

  let el = div()
    .relative()
    .h(height)
    .overflow_hidden()
    .cursor_pointer()
    .bg(hasChamfer ? "#00000000" : "#040406")
    .when(!hasChamfer, (d) =>
      d
        .border_1()
        .border_color(rimCol)
        .hover((h) => h.border_color(isLit ? bladeCol : "#cbd5e1b0").text_color("#f4f1ea")),
    )
    .when(hasChamfer, (d) => d.hover((h) => h.text_color("#f4f1ea")))
    .when(hasChamfer && Boolean(polyFill), (d) =>
      d.child(globalThis.window.paint_path(polyFill, "#040406").absolute().inset_0()),
    );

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

  if (hasChamfer && polyStroke) {
    el = el.child(
      globalThis.window.paint_path(polyStroke, rimCol).absolute().inset_0(),
    );
  }
  if (hasChamfer && topGlintStroke) {
    el = el.child(
      globalThis.window.paint_path(topGlintStroke, "#ffffff1e").absolute().inset_0(),
    );
  }

  // Light-blade emitter or dormant optical slit
  const bladeTop = hasChamfer && tl > 0 ? `${tl.toFixed(2)}%` : 0;
  const bladeLeft = hasChamfer && tl > 0 ? `${tlX.toFixed(2)}%` : 0;
  const bladeRight = hasChamfer && br > 0 ? `${brX.toFixed(2)}%` : 0;
  if (isLit) {
    if (side === "left") {
      el = el
        .child(
          div()
            .absolute()
            .top(bladeTop)
            .bottom(0)
            .left(0)
            .w(2)
            .bg(bladeCol)
            .when(Boolean(pulse), (b) => b.loop("opacity", pulse)),
        )
        .child(div().absolute().top(bladeTop).bottom(0).left(0).w(1).bg("#ffffffa8"));
    } else if (side === "top") {
      el = el
        .child(
          div()
            .absolute()
            .top(0)
            .left(bladeLeft)
            .right(bladeRight)
            .h(2)
            .bg(bladeCol)
            .when(Boolean(pulse), (b) => b.loop("opacity", pulse)),
        )
        .child(div().absolute().top(0).left(bladeLeft).right(bladeRight).h(1).bg("#ffffffa8"));
    } else {
      el = el
        .child(
          div()
            .absolute()
            .bottom(0)
            .left(0)
            .right(bladeRight)
            .h(2)
            .bg(bladeCol)
            .when(Boolean(pulse), (b) => b.loop("opacity", pulse)),
        )
        .child(div().absolute().bottom(0).left(0).right(bladeRight).h(1).bg("#ffffffa8"));
    }
  } else {
    if (!hasChamfer && !isHovered) {
      el = el.child(div().absolute().top(0).left(0).right(0).h(1).bg("#ffffff1c"));
    }
    const dormantCol = isHovered ? "#686e7c" : "#282b34";
    if (side === "left") {
      el = el.child(div().absolute().top(bladeTop).bottom(0).left(0).w(1.5).bg(dormantCol));
    } else if (side === "top") {
      el = el.child(div().absolute().top(0).left(bladeLeft).right(bladeRight).h(1.5).bg(dormantCol));
    } else {
      el = el.child(div().absolute().bottom(0).left(0).right(bladeRight).h(1.5).bg(dormantCol));
    }
  }

  // Foreground content
  if (hasEyebrow) {
    const primaryText = hasValue ? value : label;
    el = el.child(
      v_flex()
        .relative()
        .size_full()
        .px(px)
        .justify_center()
        .gap(1)
        .child(
          div()
            .font_family(monoFont())
            .text_size(6.5)
            .font_bold()
            .line_height(1)
            .truncate()
            .text_color("#686662")
            .child(String(eyebrow)),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(9)
            .font_bold()
            .line_height(1.05)
            .truncate()
            .text_color(isLit || isHovered ? "#f4f1ea" : "#c8c6c0")
            .child(String(primaryText ?? "")),
        ),
    );
  } else {
    el = el.child(
      h_flex()
        .relative()
        .size_full()
        .px(px)
        .gap(5)
        .items_center()
        .when(hasValue, (r) => r.justify_between())
        .child(
          div()
            .flex_none()
            .font_family(monoFont())
            .text_size(8.5)
            .font_bold()
            .line_height(1)
            .text_color(isLit || isHovered ? "#f4f1ea" : "#8e939d")
            .child(String(label ?? "")),
        )
        .when(hasValue, (r) =>
          r.child(
            div()
              .min_w(0)
              .truncate()
              .font_family(monoFont())
              .text_size(8.5)
              .font_bold()
              .line_height(1)
              .text_color(isLit || isHovered ? "#f4f1ea" : "#c8c6c0")
              .child(String(value)),
          ),
        ),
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
    .border_color(isLit ? litBorderCol : "#1f2129");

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
    // 2.5px high-intensity top Emissive Light-Blade + 1px hot filament center
    el = el
      .child(
        div()
          .absolute()
          .top(0)
          .left(0)
          .right(0)
          .h(2.5)
          .bg(color)
          .when(Boolean(pulse), (b) => b.loop("opacity", pulse)),
      )
      .child(div().absolute().top(0.75).left(0).right(0).h(1).bg("#ffffffaa"));
  } else {
    // Dormant optical slit
    el = el.child(div().absolute().top(0).left(0).right(0).h(1.5).bg("#282b34"));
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
        .font_family(monoFont())
        .text_size(8)
        .font_bold()
        .line_height(1)
        .text_color(isLit ? "#f5f2ec" : "#34332f")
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
 * BLACK-PANEL // RIM & BLADE Asymmetric Stepped 45° Laser Light-Hood.
 * Mode 1: Full-width Caution Override on pure #040406 with dual top/bottom 2px light-blades.
 * Mode 2: Continuous kinked 2px laser light-blade across (0%,8%)->(54%,8%)->(60%,24%)->(100%,24%)
 *         + #ffffff99 filament core + left 2.5px × 10px emitter blade + inline THK / EXE / STR / CMP.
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
  const canPaint = Boolean(globalThis.window?.paint_path);

  let hood = v_flex()
    .id(id)
    .w_full()
    .flex_none()
    .bg("#040406")
    .border_b(1)
    .border_color("#181a22")
    .overflow_hidden();

  if (isOverride) {
    const isAsk = isIntercept;
    const overrideCol = isAsk ? streamCol : alertCol;
    const overrideLabel = isAsk
      ? "▲ INTERCEPT"
      : phase === "blocked"
        ? "◼ BLOCKED"
        : "⚠ OVERDRIVE";
    const overrideRight = isAsk
      ? pendingAsk?.title
        ? String(pendingAsk.title).toUpperCase().slice(0, 18)
        : "PILOT INPUT"
      : phase === "blocked"
        ? "HALTED"
        : "CTX CRITICAL";

    const overrideBar = h_flex()
      .id(`${id}-override`)
      .relative()
      .w_full()
      .h(36)
      .px(9)
      .items_center()
      .justify_between()
      .bg("#040406")
      .overflow_hidden()
      // Dual glowing top & bottom emissive light-blades (pure black interior)
      .child(div().absolute().top(0).left(0).right(0).h(2).bg(overrideCol))
      .child(div().absolute().top(0.5).left(0).right(0).h(1).bg("#ffffff99"))
      .child(div().absolute().bottom(0).left(0).right(0).h(2).bg(overrideCol))
      .child(div().absolute().bottom(0.5).left(0).right(0).h(1).bg("#ffffff88"))
      .child(
        div()
          .relative()
          .font_family(displayFont())
          .text_size(10.5)
          .font_bold()
          .line_height(1)
          .text_color("#f7f4ee")
          .child(overrideLabel),
      )
      .child(
        div()
          .relative()
          .flex_none()
          .font_family(monoFont())
          .text_size(8)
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

    const railPoints = [
      ["0.00%", "8.00%"],
      ["54.00%", "8.00%"],
      ["60.00%", "24.00%"],
      ["100.00%", "24.00%"],
    ];
    const railPath = canPaint
      ? buildStrokePath(railPoints, isLit ? 2.0 : 1.0, false)
      : null;
    const railGlowPath =
      canPaint && isLit ? buildStrokePath(railPoints, 4.5, false) : null;
    const filamentPath =
      canPaint && isLit
        ? buildStrokePath(
            [
              ["0.00%", "8.00%"],
              ["54.00%", "8.00%"],
            ],
            0.9,
            false,
          )
        : null;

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

    const microRow = h_flex()
      .flex_none()
      .items_center()
      .gap(6)
      .pt(13)
      .children(
        microDefs.map((m) => {
          const litMicro = activeKey === m.key;
          return v_flex()
            .id(`${id}-${m.key}`)
            .flex_none()
            .items_center()
            .gap(2)
            .child(div().w(6).h(2).bg(litMicro ? m.col : "#1e1e24"))
            .child(
              div()
                .font_family(monoFont())
                .text_size(7)
                .font_bold()
                .line_height(1)
                .text_color(litMicro ? m.col : "#363532")
                .child(m.label),
            );
        }),
      );

    let mainHood = div()
      .id(`${id}-hood`)
      .relative()
      .w_full()
      .h(38)
      .bg("#040406")
      .overflow_hidden();

    if (canPaint && railPath) {
      mainHood = mainHood
        .when(Boolean(railGlowPath), (el) =>
          el.child(
            globalThis.window
              .paint_path(railGlowPath, withAlpha(activeCol, "2e"))
              .absolute()
              .inset_0(),
          ),
        )
        .child(
          globalThis.window
            .paint_path(railPath, isLit ? activeCol : "#1d1d24")
            .absolute()
            .inset_0(),
        )
        .when(Boolean(filamentPath), (el) =>
          el.child(
            globalThis.window
              .paint_path(filamentPath, "#ffffff99")
              .absolute()
              .inset_0(),
          ),
        );
    } else {
      // Clean stepped div fallback
      const railCol = isLit ? activeCol : "#1d1d24";
      mainHood = mainHood
        .child(div().absolute().top(3).left(0).w("54%").h(isLit ? 2 : 1).bg(railCol))
        .child(div().absolute().top(9).left("54%").right(0).h(isLit ? 2 : 1).bg(railCol));
    }

    mainHood = mainHood.child(
      h_flex()
        .relative()
        .size_full()
        .px(9)
        .items_center()
        .justify_between()
        .child(
          h_flex()
            .flex_none()
            .items_center()
            .gap(6)
            .pt(5)
            .child(div().w(2.5).h(10).flex_none().bg(isLit ? activeCol : "#2c2c34"))
            .child(
              div()
                .font_family(displayFont())
                .text_size(10.5)
                .font_bold()
                .line_height(1)
                .text_color(isLit ? "#f4f1ea" : "#5c5a55")
                .child(headlineText),
            ),
        )
        .child(microRow),
    );

    hood = hood.child(mainHood);
  }

  if (activeTool) {
    let strip = h_flex()
      .relative()
      .w_full()
      .h(20)
      .px(9)
      .gap(6)
      .items_center()
      .bg("#040406")
      .border_t(1)
      .border_color("#181a22")
      .child(div().absolute().top(0).bottom(0).left(0).w(2).bg("#84aca0"))
      .child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(7.5)
          .font_bold()
          .line_height(1)
          .text_color("#84aca0")
          .child(String(activeTool.name || "TOOL").toUpperCase()),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .font_family(monoFont())
          .text_size(8)
          .text_color("#c8c6c0")
          .child(String(activeTool.target ?? "")),
      );
    if (
      activeToolElapsedText !== null &&
      activeToolElapsedText !== undefined &&
      activeToolElapsedText !== ""
    ) {
      strip = strip.child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(8)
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
 * BLACK-PANEL // RIM & BLADE Chamfered Obsidian Interlock Switch Bank.
 * Outer well is borderless pure #040406 so chamfered triggers float cleanly.
 */
export function renderInterlockKeyBank({
  id = "deck-interlock-bank",
  items = [],
  height = 30,
  orientation = "horizontal",
  flex1 = true,
} = {}) {
  const isVertical = orientation === "vertical";
  const canPaint = Boolean(globalThis.window?.paint_path);
  let well = (isVertical ? v_flex() : h_flex())
    .id(id)
    .p(0)
    .gap(4)
    .bg("#040406");

  if (flex1 && !isVertical) {
    well = well.flex_1().min_w(0);
  }

  const verts = [
    ["0.00%", "24.00%"],
    ["14.00%", "0.00%"],
    ["100.00%", "0.00%"],
    ["100.00%", "100.00%"],
    ["0.00%", "100.00%"],
  ];
  const polyFill = canPaint ? buildPolygonFill(verts) : null;
  const polyStroke = canPaint ? buildStrokePath(verts, 1.0, true) : null;
  const topGlint = canPaint
    ? buildStrokePath([verts[1], verts[2]], 1.0, false)
    : null;
  const bladeEdge = canPaint
    ? buildStrokePath([verts[4], verts[0], verts[1]], 2.5, false)
    : null;
  const bladeCore = canPaint
    ? buildStrokePath([verts[4], verts[0], verts[1]], 1.0, false)
    : null;
  const dormantSlit = canPaint
    ? buildStrokePath([verts[4], verts[0]], 1.5, false)
    : null;

  for (let i = 0; i < items.length; i++) {
    const item = items[i] || {};
    const keyId = item.id || `${id}-key-${i}`;
    const label = String(item.label ?? "");
    const latched = Boolean(item.latched);
    const queued = Boolean(item.queued);
    const isActive = latched || queued;
    const isHovered = Boolean(item.hovered);
    const accentCol = item.accentCol || "#e35d3c";
    const lampCol = queued ? "#e08b58" : accentCol;
    const displayLabel = queued ? `↻ ${label}` : label;
    const rimCol = isActive
      ? withAlpha(lampCol, isHovered ? "e0" : "98")
      : isHovered
        ? "#cbd5e1b0"
        : "#1f2129";
    const dormantSlitCol = isHovered ? "#686e7c" : "#282b34";

    let slot = div()
      .id(keyId)
      .relative()
      .h(height)
      .overflow_hidden()
      .cursor_pointer()
      .bg(canPaint ? "#00000000" : "#040406")
      .when(isVertical, (s) => s.w_full())
      .when(!isVertical, (s) => s.flex_1().min_w(0))
      .when(!canPaint, (s) =>
        s
          .border_1()
          .border_color(rimCol)
          .hover((h) => h.border_color(isActive ? lampCol : "#cbd5e1b0")),
      )
      .when(canPaint && Boolean(polyFill), (s) =>
        s.child(
          globalThis.window.paint_path(polyFill, "#040406").absolute().inset_0(),
        ),
      )
      .when(canPaint && Boolean(polyStroke), (s) =>
        s.child(
          globalThis.window.paint_path(polyStroke, rimCol).absolute().inset_0(),
        ),
      )
      .when(!isActive && !isHovered && canPaint && Boolean(topGlint), (s) =>
        s.child(
          globalThis.window.paint_path(topGlint, "#ffffff1e").absolute().inset_0(),
        ),
      );

    if (isActive) {
      if (canPaint && bladeEdge) {
        slot = slot
          .child(
            globalThis.window.paint_path(bladeEdge, lampCol).absolute().inset_0(),
          )
          .child(
            globalThis.window.paint_path(bladeCore, "#ffffffaa").absolute().inset_0(),
          );
      } else {
        slot = slot
          .child(div().absolute().top("24%").bottom(0).left(0).w(2.5).bg(lampCol))
          .child(div().absolute().top("24%").bottom(0).left(0).w(1).bg("#ffffffaa"));
      }
    } else {
      if (canPaint && dormantSlit) {
        slot = slot.child(
          globalThis.window.paint_path(dormantSlit, dormantSlitCol).absolute().inset_0(),
        );
      } else {
        slot = slot.child(
          div().absolute().top("24%").bottom(0).left(0).w(1.5).bg(dormantSlitCol),
        );
      }
    }

    slot = slot.child(
      h_flex()
        .relative()
        .size_full()
        .px(isVertical ? 8 : 6)
        .items_center()
        .justify_center()
        .child(
          div()
            .font_family(monoFont())
            .text_size(8.5)
            .font_bold()
            .line_height(1)
            .text_color(isActive || isHovered ? "#f4f1ea" : "#8e939d")
            .truncate()
            .child(displayLabel),
        ),
    );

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
 * BLACK-PANEL // RIM & BLADE Guarded [HALT] safety kill switch.
 * Safe: 100% pure #040406 black block, #181a21 border, #3e414a HALT.
 * Armed: 100% pure #040406 black block sliced by dual #c95956 crimson light-blades.
 */
export function renderGuardedKillSwitch({
  id = "deck-guarded-halt",
  armed = false,
  hovered = false,
  label = "HALT",
  height = 34,
  width = 58,
  onTrigger,
  onHover,
  mp,
  t,
} = {}) {
  const isHovered = Boolean(hovered);

  if (!armed) {
    return div()
      .id(id)
      .relative()
      .flex_none()
      .w(width)
      .h(height)
      .bg("#040406")
      .border_1()
      .border_color("#181a21")
      .overflow_hidden()
      .cursor_default()
      .child(
        div()
          .absolute()
          .inset_0()
          .flex()
          .items_center()
          .justify_center()
          .font_family(monoFont())
          .text_size(7.5)
          .font_bold()
          .line_height(1)
          .text_color("#3e414a")
          .child(String(label ?? "HALT")),
      );
  }

  const crimson = "#c95956";

  let el = div()
    .id(id)
    .relative()
    .flex_none()
    .w(width)
    .h(height)
    .bg("#040406")
    .border_1()
    .border_color(withAlpha(crimson, isHovered ? "e0" : "98"))
    .overflow_hidden()
    .cursor_pointer()
    .hover((h) => h.border_color("#e06c68"))
    // Dual glowing crimson light-blades (top & bottom) with hot filament cores
    .child(div().absolute().top(0).left(0).right(0).h(2).bg(crimson))
    .child(div().absolute().top(0.5).left(0).right(0).h(1).bg("#ffccc888"))
    .child(div().absolute().bottom(0).left(0).right(0).h(2).bg(crimson))
    .child(div().absolute().bottom(0.5).left(0).right(0).h(1).bg("#ffccc888"))
    .child(
      div()
        .absolute()
        .inset_0()
        .flex()
        .items_center()
        .justify_center()
        .font_family(monoFont())
        .text_size(8.5)
        .font_bold()
        .line_height(1)
        .text_color("#e27874")
        .child(`◼ ${String(label ?? "HALT")}`),
    )
    .on_mouse_down("left", (_e, cx) => {
      if (cx && typeof cx.stop_propagation === "function") cx.stop_propagation();
    })
    .on_click((e, cx) => {
      if (cx && typeof cx.stop_propagation === "function") cx.stop_propagation();
      if (typeof onTrigger === "function") onTrigger(e, cx);
    });

  if (typeof onHover === "function") {
    el = el.on_hover(onHover);
  }
  return el;
}
