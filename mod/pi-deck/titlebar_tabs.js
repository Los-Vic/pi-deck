// Cyber-avionics titlebar & tab strip (part: "tabs") + overflow tab menu (modal: "hidden-tabs")
// for pi-deck. Replaces Herdr's native rounded tab bar with chamfered industrial tabs,
// carbon-weave backdrop, tactical panel switches, and crisp window controls.

import { div, svg, image, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import {
  spaces,
  panes,
  checking,
  run,
  openOverlay,
  closeOverlay,
  props,
  theme,
  window,
  shared,
  setShared,
  layout,
  settings,
} from "herdr";
import {
  DECK_TEXTURE,
  withAlpha,
  monoFont,
  deckIcon,
  renderCheckerOverlay,
  renderGradientOverlay,
  renderChamferFrame,
  renderTopChamferTab,
  inkOn,
  mixHex,
  luminanceHex,
  SIDEBAR,
  DEFAULT_SIDEBAR_WIDTH,
  expanded,
  findNode,
  railWidth,
  sidebarMode,
  sidebarWidthKey,
  resizeSidebar,
  rememberWidth,
  toggleSidebar,
  hideSidebar,
  showSidebar,
} from "./chrome_primitives.js";
import { motionPolicy } from "./deck_model.js";

const cleanTitle = (s) =>
  (s ?? "")
    .replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "")
    .replace(/^\[ [!.] \] /, "")
    .trim();

const ACTIVE_TAB_H = 34;
const IDLE_TAB_H = 29;
const BAR_SLOT_H = 36;

export function formatTabLabel(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = cleanTitle(lead.title);
  const isPath = /^[~/]|^[A-Za-z]:\\/.test(
    (lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""),
  );
  const telling =
    live &&
    live !== lead.terminal &&
    live !== prog &&
    !isPath &&
    !live.includes("@") &&
    live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

function shownPanel(panel, body) {
  return panel && !panel.hidden ? body?.active ?? null : null;
}

function savedPanels() {
  try {
    const panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
    if (panels && typeof panels === "object" && !Array.isArray(panels)) {
      return panels;
    }
  } catch {}
  return {};
}

export class DeckTitlebarTabs {
  constructor(cx, options) {
    if (options?.modal === "hidden-tabs") {
      this.menu = {
        ids: Array.isArray(options.hidden) ? options.hidden : [],
        at: 0,
        focus: cx.focus_handle(),
        scroll: ScrollHandle.new(),
      };
      this.menu.focus.focus();
      return;
    }
    this.pressed = null;
    this.hoveredTab = null;
    this.scroll = ScrollHandle.new();
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    this.shown = [];
    this.widths = new Map();
    this.edges = { left: [], right: [] };
    this.rowWidth = undefined;
    this.measuring = null;
    this.pending = null;
    this.space = undefined;
    this.selected = undefined;
    this.selectedIndex = -1;
    this.shape = "";
    this.sidebarMode = undefined;
  }

  dispose() {
    this.measuring?.cancel?.();
    this.measuring = null;
  }

  measure(cx) {
    if (!this.shown.length || this.measuring) return;
    this.measuring = cx.timer.after(30, (cx) => {
      this.measuring = null;
      const next = this.hidden();
      const key = (e) => `${e.left}|${e.right}`;
      if (key(next) !== key(this.edges)) {
        this.edges = next;
        cx.notify();
      }
    });
  }

  hidden() {
    const off = this.scroll.offset().x;
    const view = this.scroll.viewport_size().width;
    const left = [];
    const right = [];
    if (view <= 0) return { left, right };
    let x = 0;
    for (const { id } of this.shown) {
      const w = this.widths.get(id);
      if (w === undefined) return this.edges;
      if (x < off - 1) left.unshift(id);
      else if (x + w > off + view + 1) right.push(id);
      x += w;
    }
    return { left, right };
  }

  savePanel(spaceId, value) {
    const panels = savedPanels();
    if (checking() || panels[spaceId] === value) return;
    localStorage.setItem(
      "panels",
      JSON.stringify({ ...panels, [spaceId]: value }),
    );
  }

  showPanel(value, cx) {
    const pending = { want: value };
    this.pending = pending;
    cx.timer.after(1000, (cx) => {
      if (this.pending !== pending) return;
      this.pending = null;
      cx.notify();
    });
    if (value) {
      run("layout.select", { stack: "panel-body", child: value });
      run("layout.show", { id: "panel" });
    } else {
      run("layout.hide", { id: "panel" });
    }
  }

  choosePanel(space, value, cx) {
    if (space) this.savePanel(space.id, value);
    this.showPanel(value, cx);
  }

  syncSidebar(sidebar) {
    const previous = this.sidebarMode;
    const mode = (this.sidebarMode = sidebarMode());
    if (!sidebar) return;

    const width = sidebar.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
    if (
      mode === "hide" &&
      !expanded(width) &&
      (previous === "rail" || sidebar.hidden)
    ) {
      if (previous === "rail" && !sidebar.hidden) hideSidebar();
      const remembered = shared(sidebarWidthKey());
      resizeSidebar(
        expanded(remembered) ? remembered : DEFAULT_SIDEBAR_WIDTH,
      );
    } else if (mode === "rail" && previous === "hide" && sidebar.hidden) {
      if (expanded(width)) setShared(sidebarWidthKey(), width);
      resizeSidebar(railWidth());
      showSidebar();
    }
  }

  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) {
        run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      }
      return;
    }
    const s = this.swipe;
    const now = Date.now();
    if (
      e.touch_phase === "started" ||
      now - s.at > 250 ||
      e.delta.y * s.acc < 0
    ) {
      Object.assign(s, { acc: 0, steps: 0 });
    }
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  syncPanel(space, panel, body, enabled, cx) {
    if (!space || !panel) return;
    const now = shownPanel(panel, body);
    const stored = savedPanels()[space.id];
    if (space.id !== this.space) {
      const switching = this.space !== undefined;
      this.space = space.id;
      this.pending = null;
      const want = enabled.includes(stored) ? stored : null;
      if (switching && want !== now) {
        this.showPanel(want, cx);
        return;
      }
    }
    if (this.pending && this.pending.want !== now) return;
    this.pending = null;
    if (now !== null || typeof stored !== "string" || enabled.includes(stored)) {
      this.savePanel(space.id, now);
    }
  }

  renderMenu(t) {
    const close = () => closeOverlay(props().overlay);
    const canSpin = motionPolicy(shared("pi-deck.motion")).spin;
    const allPanes = panes();
    const tabs = (spaces().find((s) => s.active)?.tabs ?? []).filter((tab) =>
      this.menu.ids.includes(tab.id),
    );
    const pick = (tab) => {
      close();
      run("tab.select", { id: tab.id });
    };
    return v_flex()
      .id("deck-hidden-tabs")
      .relative()
      .track_focus(this.menu.focus)
      .w_full()
      .min_h(0)
      .p(6)
      .gap(2)
      .bg(t.popover)
      .text_color(t.foreground)
      .font_family(monoFont())
      .text_size(11)
      .overflow_hidden()
      .child(
        renderChamferFrame({
          cutX: 4,
          cutY: 6,
          fillFrom: withAlpha(t.popover, "f8"),
          fillTo: withAlpha(t.background, "fa"),
          borderCol: withAlpha(t.accent, "77"),
          accentCol: t.accent,
          leftRailCol: t.accent,
          checkerCol: DECK_TEXTURE.PANEL,
        }),
      )
      .child(
        h_flex()
          .relative()
          .h(20)
          .px(6)
          .mb(2)
          .items_center()
          .border_b(1)
          .border_color(withAlpha(t.border, "99"))
          .child(
            div()
              .text_size(9)
              .font_bold()
              .text_color(t.accent)
              .child(`OVERFLOW // ${tabs.length} TABS`),
          ),
      )
      .when(tabs.length > 8, (el) =>
        el
          .h(280)
          .overflow_y_scrollbar()
          .mode("hover")
          .track_scroll(this.menu.scroll),
      )
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          close();
        } else if ((e.key === "up" || e.key === "down") && tabs.length) {
          this.menu.at =
            (this.menu.at + (e.key === "down" ? 1 : tabs.length - 1)) %
            tabs.length;
          if (tabs.length > 8) this.menu.scroll.scroll_to_item(this.menu.at);
        } else if (e.key === "enter") {
          if (tabs[this.menu.at]) pick(tabs[this.menu.at]);
        } else {
          return;
        }
        cx.stop_propagation();
        cx.notify();
      })
      .children(
        tabs.map((tab, i) => {
          const lead =
            allPanes.find((p) => p.tab === tab.id && p.program?.agent) ??
            allPanes.find((p) => p.tab === tab.id);
          const program = lead?.program;
          const focused = i === this.menu.at;
          return h_flex()
            .id(`deck-hidden-tab-${tab.id}`)
            .relative()
            .h(28)
            .px(8)
            .gap(8)
            .items_center()
            .flex_none()
            .text_color(t.foreground)
            .when(focused, (el) =>
              el
                .bg(withAlpha(t.accent, "24"))
                .border_l(2)
                .border_color(t.accent),
            )
            .hover((s) => s.bg(withAlpha(t.raised, "cc")))
            .cursor_pointer()
            .on_click(() => pick(tab))
            .child(
              div()
                .size(13)
                .flex_none()
                .when(Boolean(program?.icon), (el) =>
                  el.child(
                    program.tint
                      ? svg(program.icon).size(13).text_color(t.muted)
                      : image(program.icon).size(13),
                  ),
                ),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .child(formatTabLabel(tab, lead)),
            )
            .when(tab.status === "working", (el) =>
              el.child(
                deckIcon("spinner", 11)
                  .text_color(t.working)
                  .when(canSpin, (s) => s.spin(900)),
              ),
            )
            .when(tab.status === "blocked" || tab.status === "done", (el) =>
              el.child(div().size(5.5).flex_none().bg(t[tab.status])),
            );
        }),
      );
  }

  render(cx) {
    const t = theme();
    if (this.menu) return this.renderMenu(t);
    const canSpin = motionPolicy(shared("pi-deck.motion")).spin;

    const space = spaces().find((p) => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex((tab) => tab.active);
    const selected = shown[active]?.id;
    const allPanes = panes();
    const root = layout();
    const sidebar = findNode(root, SIDEBAR.id);
    const w = window();
    rememberWidth(root, sidebar);
    this.syncSidebar(sidebar);

    const leftMargin = findNode(root, "sheet-left-margin");
    if (
      leftMargin &&
      Boolean(leftMargin.hidden) === Boolean(sidebar?.hidden)
    ) {
      run(sidebar?.hidden ? "layout.show" : "layout.hide", {
        id: "sheet-left-margin",
      });
    }

    const zoom = Math.max(0.25, Number(settings()?.zoom) || 1);
    const lightsPadding =
      w?.platform === "macos" &&
      w.titlebar === "none" &&
      !w.fullscreen &&
      root?.traffic_lights
        ? Math.max(
            0,
            (root.traffic_lights[0] + 64) / zoom -
              (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0),
          )
        : 0;

    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }

    const baseEnabled = shared("workspace.panels") ?? ["files", "changes"];
    const extras = ["p4"];
    const enabled = Array.isArray(baseEnabled)
      ? [
          ...baseEnabled.filter((id) => id !== "deck"),
          ...extras.filter((id) => !baseEnabled.includes(id)),
        ]
      : ["files", "changes", "p4"];

    const panel = findNode(root, "panel");
    const body = findNode(root, "panel-body");
    const windows = w?.platform === "windows";
    const rowWidth = (this.rowWidth ?? Infinity) / zoom;
    const captions = w?.buttons ? 3 * (windows ? 30 : 24) + 2 * 4 + 14 : 0;
    const restore = sidebar?.hidden ? 30 : 0;
    const compact =
      rowWidth - Math.max(8, lightsPadding) - 10 - captions - restore - 28 < 90;
    const baseLeft = sidebar?.hidden ? 8 : 0;
    const left = Math.max(compact ? 4 : baseLeft, lightsPadding);
    const right = compact ? 4 : 8;
    const captionWidth = w?.buttons && compact ? 3 * 22 + 2 * 3 : captions;
    const tabRoom = rowWidth - left - right - restore - captionWidth - 28;
    const panelWidths =
      (enabled.includes("files") ? 66 : 0) +
      (enabled.includes("changes") ? 84 : 0) +
      (enabled.includes("p4") ? 50 : 0);
    const iconWidths =
      enabled.filter(
        (panelId) =>
          panelId === "files" || panelId === "changes" || panelId === "p4",
      ).length * 30;
    const panelLabels = tabRoom >= 110 + panelWidths;
    const panelIcons = panelLabels || tabRoom >= 110 + iconWidths;
    const tabWidth =
      tabRoom - (panelLabels ? panelWidths : panelIcons ? iconWidths : 0);
    const narrowTab = tabWidth < 145;

    const stop = (_e, cx) => cx.stop_propagation();

    const iconActionBtn = (id, iconEl, label, action, danger = false, size = 26) =>
      h_flex()
        .id(id)
        .relative()
        .size(size)
        .flex_none()
        .items_center()
        .justify_center()
        .overflow_hidden()
        .text_color(t.muted)
        .hover((s) =>
          s
            .bg(danger ? withAlpha(t.ansi1, "40") : withAlpha(t.accent, "1c"))
            .text_color(danger ? t.ansi1 : t.foreground),
        )
        .cursor_pointer()
        .accessibility_label(label)
        .tooltip(label)
        .on_mouse_down("left", stop)
        .on_click(action)
        .child(
          renderChamferFrame({
            cutX: 14,
            cutY: 22,
            fillFrom: withAlpha(t.surface, "cc"),
            borderCol: danger
              ? withAlpha(t.border, "aa")
              : withAlpha(t.border, "99"),
            accentCol: danger ? withAlpha(t.ansi1, "88") : withAlpha(t.accent, "66"),
            checkerCol: DECK_TEXTURE.SUBTLE,
            specularRim: false,
          }),
        )
        .child(div().relative().child(iconEl));

    const onSheet = allPanes.filter((p) => p.tab === selected);
    const sheetColor =
      (onSheet.find((p) => p.zoomed) ??
        (onSheet.length === 1 ? onSheet[0] : null))?.program_background ?? null;
    const sheetInk = sheetColor && inkOn(sheetColor);
    const closeInk = sheetColor && mixHex(sheetColor, sheetInk, 0.72);
    const darkSheet = !sheetColor || luminanceHex(sheetColor) < 0.25;

    const item = (c, i) => {
      const lead =
        allPanes.find((p) => p.tab === c.id && p.program?.agent) ??
        allPanes.find((p) => p.tab === c.id);
      const program = lead?.program;
      const name = formatTabLabel(c, lead);
      const hovered = this.hoveredTab === c.id;
      const ink = c.active
        ? sheetInk ?? t.foreground
        : hovered
          ? t.foreground
          : t.muted;
      const squeeze = c.active && narrowTab;
      const tabTopAccent = c.active
        ? c.status === "blocked"
          ? t.blocked
          : c.status === "working"
            ? t.working
            : t.accent
        : hovered
          ? withAlpha(t.accent, "88")
          : null;

      return h_flex()
        .id(`deck-tab-slot-${c.id}`)
        .relative()
        .h(BAR_SLOT_H)
        .items_end()
        .mr(3)
        .flex_none()
        .on_size_change((size, cx) => {
          this.widths.set(c.id, size.width / zoom);
          if (i <= active) {
            this.scroll.scroll_to_item(active);
            cx.notify();
          }
          this.measure(cx);
        })
        .child(
          h_flex()
            .id(`deck-tab-${c.id}`)
            .relative()
            .h(c.active ? ACTIVE_TAB_H : IDLE_TAB_H)
            .px(squeeze ? 6 : 11)
            .gap(squeeze ? 4 : 6)
            .items_center()
            .flex_none()
            .overflow_hidden()
            .font_family(monoFont())
            .text_size(11)
            .when(c.active, (el) =>
              el
                .font_bold()
                .when(Number.isFinite(tabWidth), (tb) =>
                  tb
                    .max_w(Math.max(48, tabWidth - (compact ? 0 : 14)))
                    .tooltip(name),
                ),
            )
            .text_color(ink)
            .cursor_pointer()
            .on_hover((over, cx) => {
              const next = over
                ? c.id
                : this.hoveredTab === c.id
                  ? null
                  : this.hoveredTab;
              if (next !== this.hoveredTab) {
                this.hoveredTab = next;
                cx.notify();
              }
            })
            .on_mouse_down("left", (e, cx) => {
              cx.stop_propagation();
              this.pressed = c.id;
              if (e.click_count === 2) run("tab.rename", { id: c.id });
            })
            .on_mouse_up("left", () => {
              const from = this.pressed;
              this.pressed = null;
              if (
                from &&
                from !== c.id &&
                shown.some((tab) => tab.id === from)
              ) {
                run("tab.move", { id: from, index: i + 1 });
              } else {
                run("tab.select", { id: c.id });
              }
            })
            .on_mouse_down("right", (_e, cx) => {
              cx.stop_propagation();
              openOverlay({
                mod: "menu",
                kind: "popup",
                width: 200,
                props: { tab: "tab", target: { id: c.id, space: space.id } },
              });
            })
            .child(
              renderTopChamferTab({
                cutX: squeeze ? 6 : 8,
                cutY: 26,
                fillFrom: c.active
                  ? sheetColor ?? t.background
                  : hovered
                    ? withAlpha(t.raised, "dd")
                    : withAlpha(t.surface, "b8"),
                fillTo: c.active
                  ? null
                  : withAlpha(t.background, "aa"),
                borderCol: c.active
                  ? withAlpha(t.border, "ee")
                  : hovered
                    ? withAlpha(t.border, "cc")
                    : withAlpha(t.border, "77"),
                topAccentCol: tabTopAccent,
                bevelCol: c.active ? tabTopAccent : hovered ? withAlpha(t.accent, "77") : null,
                checkerCol:
                  c.active && !sheetColor
                    ? DECK_TEXTURE.PANEL
                    : c.active && darkSheet
                      ? DECK_TEXTURE.SUBTLE
                      : !c.active
                        ? hovered
                          ? DECK_TEXTURE.PANEL
                          : DECK_TEXTURE.SUBTLE
                        : null,
                openBottom: c.active,
              }),
            )
            .when(Boolean(program?.icon), (el) =>
              el.child(
                div()
                  .relative()
                  .flex_none()
                  .opacity(c.active ? 1 : 0.65)
                  .child(
                    program.tint
                      ? svg(program.icon).size(13).text_color(ink)
                      : image(program.icon).size(13),
                  ),
              ),
            )
            .child(
              div()
                .relative()
                .min_w(0)
                .max_w(168)
                .truncate()
                .child(name),
            )
            .when(!squeeze && Boolean(c.zoomed), (el) =>
              el.child(
                div()
                  .relative()
                  .child(deckIcon("unzoom", 11).text_color(t.accent)),
              ),
            )
            .when(!squeeze && c.status === "working", (el) =>
              el.child(
                div()
                  .relative()
                  .child(
                    deckIcon("spinner", 11)
                      .text_color(t.working)
                      .when(canSpin, (s) => s.spin(900)),
                  ),
              ),
            )
            .when(
              !squeeze && (c.status === "blocked" || c.status === "done"),
              (el) =>
                el.child(
                  div()
                    .relative()
                    .size(5.5)
                    .flex_none()
                    .bg(t[c.status]),
                ),
            )
            .when(c.active && !squeeze, (el) =>
              el.child(
                div()
                  .id(`deck-tab-close-${c.id}`)
                  .relative()
                  .flex_none()
                  .p(2)
                  .text_color(closeInk ?? t.dim)
                  .hover((s) => s.text_color(t.ansi1))
                  .accessibility_label("Close tab")
                  .tooltip("Close tab")
                  .on_mouse_down("left", stop)
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    run("tab.close", { id: c.id });
                  })
                  .child(deckIcon("x", 11)),
              ),
            ),
        );
    };

    this.shown = shown;
    const ids = new Set(shown.map((tab) => tab.id));
    for (const id of this.widths.keys()) {
      if (!ids.has(id)) this.widths.delete(id);
    }
    if (!shown.length) {
      this.measuring?.cancel?.();
      this.measuring = null;
      this.edges = { left: [], right: [] };
    }
    const shape = `${[...ids]}|${selected}|${this.rowWidth}`;
    if (shape !== this.shape) {
      this.shape = shape;
      this.measure(cx);
    }
    const hiddenLeft = this.edges.left.filter((id) => ids.has(id));
    const hiddenRight = this.edges.right.filter((id) => ids.has(id));

    const more = (side, hidden) =>
      div()
        .h(BAR_SLOT_H)
        .self_end()
        .flex_none()
        .flex()
        .items_center()
        .when(side === "left", (el) => el.mr(4))
        .when(side === "right", (el) => el.ml(3).mr(4))
        .child(
          h_flex()
            .id(`deck-more-${side}`)
            .relative()
            .h(22)
            .px(7)
            .items_center()
            .overflow_hidden()
            .font_family(monoFont())
            .text_size(10)
            .font_bold()
            .text_color(t.accent)
            .hover((s) => s.text_color(t.foreground))
            .cursor_pointer()
            .accessibility_label(`${hidden.length} more tabs`)
            .tooltip(`${hidden.length} more tabs`)
            .on_mouse_down("left", stop)
            .on_click(() =>
              openOverlay({
                mod: "pi-deck",
                kind: "popup",
                frame: "none",
                width: 230,
                height: Math.min(320, hidden.length * 30 + 36),
                props: { modal: "hidden-tabs", hidden },
              }),
            )
            .child(
              renderChamferFrame({
                cutX: 14,
                cutY: 26,
                fillFrom: withAlpha(t.raised, "ee"),
                borderCol: withAlpha(t.accent, "88"),
                accentCol: t.accent,
                checkerCol: DECK_TEXTURE.SUBTLE,
              }),
            )
            .child(
              div()
                .relative()
                .child(
                  side === "left" ? `‹ ${hidden.length}` : `${hidden.length} ›`,
                ),
            ),
        );

    const rect = PathBuilder.fill()
      .move_to("0%", "0%")
      .line_to("100%", "0%")
      .line_to("100%", "100%")
      .line_to("0%", "100%")
      .close()
      .build();
    const fade = (side) =>
      div()
        .absolute()
        .top(0)
        .h_full()
        .w(28)
        .when(side === "left", (el) => el.left(0))
        .when(side === "right", (el) => el.right(0))
        .child(
          globalThis.window
            .paint_path(
              rect,
              Background.linear_gradient(
                side === "left" ? 270 : 90,
                `${t.chrome}00`,
                t.chrome,
              ),
            )
            .absolute()
            .top(0)
            .left(0)
            .size_full(),
        );

    this.syncPanel(space, panel, body, enabled, cx);

    const panelButton = (id, label, iconName) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex()
        .id(`deck-panel-${id}`)
        .relative()
        .h(25)
        .px(panelLabels ? 8 : 6)
        .gap(5)
        .flex_none()
        .items_center()
        .overflow_hidden()
        .accessibility_label(label)
        .when(!panelLabels, (el) => el.tooltip(label))
        .font_family(monoFont())
        .text_size(9.5)
        .font_bold()
        .text_color(on ? t.foreground : t.muted)
        .hover((s) => s.text_color(t.foreground))
        .cursor_pointer()
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => this.choosePanel(space, on ? null : id, cx))
        .child(
          renderChamferFrame({
            cutX: 8,
            cutY: 26,
            fillFrom: on
              ? withAlpha(t.accent, "28")
              : withAlpha(t.surface, "cc"),
            fillTo: withAlpha(t.background, "aa"),
            borderCol: on ? t.accent : withAlpha(t.border, "99"),
            accentCol: on ? t.accent : withAlpha(t.accent, "55"),
            leftRailCol: on ? t.accent : null,
            checkerCol: on ? DECK_TEXTURE.PANEL : DECK_TEXTURE.SUBTLE,
          }),
        )
        .child(
          div()
            .relative()
            .child(deckIcon(iconName, 12).text_color(on ? t.accent : t.muted)),
        )
        .when(panelLabels, (el) =>
          el.child(div().relative().child(label.toUpperCase())),
        );
    };

    const windowIcon = (name) =>
      deckIcon(`win-${name}`, windows && !compact ? 14 : 12);
    const captionSize = compact ? 22 : windows ? 26 : 24;

    return h_flex()
      .id("deck-titlebar-tabs")
      .relative()
      .size_full()
      .min_w(0)
      .pl(left)
      .pr(right)
      .overflow_hidden()
      .child(renderCheckerOverlay(DECK_TEXTURE.CHROME))
      .child(renderGradientOverlay(180, "#ffffff06", "#00000000"))
      .on_size_change(({ width }, cx) => {
        if (width === this.rowWidth) return;
        this.rowWidth = width;
        cx.notify();
      })
      .on_window_mouse_move((e) => {
        if (e.pressed_button !== "left") this.pressed = null;
      })
      .on_mouse_up("left", () => {
        this.pressed = null;
      })
      .on_scroll_wheel((e, cx) => {
        this.wheel(e);
        this.measure(cx);
      })
      .when(Boolean(sidebar?.hidden), (el) =>
        el.child(
          h_flex()
            .relative()
            .h(BAR_SLOT_H)
            .self_end()
            .mr(5)
            .flex_none()
            .items_center()
            .child(
              iconActionBtn(
                "deck-restore-sidebar",
                deckIcon("sidebar", 13),
                "Show sidebar",
                toggleSidebar,
                false,
                25,
              ),
            ),
        ),
      )
      .when(hiddenLeft.length > 0, (el) => el.child(more("left", hiddenLeft)))
      .child(
        div()
          .relative()
          .flex_initial()
          .min_w(0)
          .h_full()
          .child(
            h_flex()
              .id("deck-tab-scroll")
              .h_full()
              .items_end()
              .overflow_x_scroll()
              .track_scroll(this.scroll)
              .on_size_change((_size, cx) => {
                if (active >= 0) {
                  this.scroll.scroll_to_item(active);
                  cx.notify();
                }
                this.measure(cx);
              })
              .children(shown.map(item)),
          )
          .when(hiddenLeft.length > 0, (el) => el.child(fade("left")))
          .when(hiddenRight.length > 0, (el) => el.child(fade("right"))),
      )
      .when(hiddenRight.length > 0, (el) => el.child(more("right", hiddenRight)))
      .child(
        div()
          .relative()
          .h(BAR_SLOT_H)
          .self_end()
          .ml(2)
          .flex_none()
          .flex()
          .items_center()
          .child(
            iconActionBtn(
              "deck-tab-new",
              deckIcon("plus", 13),
              "New tab",
              () =>
                openOverlay({
                  mod: "new-menu",
                  kind: "popup",
                  width: 250,
                  height: 512,
                }),
              false,
              25,
            ),
          ),
      )
      .child(div().flex_1())
      .child(
        h_flex()
          .relative()
          .h(BAR_SLOT_H)
          .self_end()
          .gap(4)
          .flex_none()
          .items_center()
          .when(panelIcons && enabled.includes("files"), (el) =>
            el.child(panelButton("files", "Files", "files")),
          )
          .when(panelIcons && enabled.includes("changes"), (el) =>
            el.child(panelButton("changes", "Changes", "git-compare")),
          )
          .when(panelIcons && enabled.includes("p4"), (el) =>
            el.child(panelButton("p4", "P4", "layers")),
          )
          .when(w?.buttons, (el) =>
            el.child(
              h_flex()
                .ml(compact ? 2 : 10)
                .gap(compact ? 3 : 4)
                .flex_none()
                .items_center()
                .child(
                  iconActionBtn(
                    "deck-win-min",
                    windowIcon("min"),
                    "Minimize",
                    () => run("window.minimize"),
                    false,
                    captionSize,
                  ),
                )
                .child(
                  iconActionBtn(
                    "deck-win-max",
                    windowIcon(w.maximized ? "restore" : "max"),
                    w.maximized ? "Restore" : "Maximize",
                    () => run("window.maximize"),
                    false,
                    captionSize,
                  ),
                )
                .child(
                  iconActionBtn(
                    "deck-win-close",
                    windowIcon("close"),
                    "Close window",
                    () => run("window.close"),
                    true,
                    captionSize,
                  ),
                ),
            ),
          ),
      );
  }
}
