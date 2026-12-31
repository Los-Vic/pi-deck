import { div } from "gpui-kit";
import { h_flex, v_flex, HoverCard, Popover } from "gpui-base";
import { MONOLITH_SURFACE, monoFont, withAlpha } from "./chrome_primitives.js";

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
  const plateFg = engagedFg || MONOLITH_SURFACE.engagedFg;
  const topBevelCol = engaged
    ? "#ffffff88"
    : active && accentCol
      ? accentCol
      : MONOLITH_SURFACE.keycapTopEdge;
  const botEdgeCol = engaged ? "#00000044" : MONOLITH_SURFACE.keycapBotEdge;
  const sideBorderCol = engaged ? plateBg : MONOLITH_SURFACE.keycapBorder;
  const hoverBorderCol = engaged
    ? plateBg
    : active && accentCol
      ? accentCol
      : MONOLITH_SURFACE.keycapTopEdgeHover;

  let el = h_flex()
    .relative()
    .h(height)
    .px(px)
    .gap(gap)
    .items_center()
    .overflow_hidden()
    .bg(engaged ? plateBg : MONOLITH_SURFACE.keycapBg)
    .border_l(1)
    .border_r(1)
    .border_color(sideBorderCol);

  if (engaged) {
    el = el.text_color(plateFg);
  } else {
    el = el.hover((h) =>
      h.bg(MONOLITH_SURFACE.keycapBgHover).border_color(hoverBorderCol),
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

  // Independent 1px top specular bevel & 1px bottom shadow edge
  el = el
    .child(div().absolute().top(0).left(0).right(0).h(1).bg(topBevelCol))
    .child(div().absolute().bottom(0).left(0).right(0).h(1).bg(botEdgeCol));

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
    ? MONOLITH_SURFACE.engagedFg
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
    engagedFg: MONOLITH_SURFACE.engagedFg,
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
  const addCol = t?.ansi2 || "#7fa882";
  const remCol = t?.ansi1 || "#d65d5a";

  const track = h_flex()
    .w(width)
    .h(height)
    .flex_none()
    .overflow_hidden()
    .bg("#ffffff0d");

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
