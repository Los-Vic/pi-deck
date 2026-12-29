// Cyber-avionics sidebar chrome: top command/search bar (part: "top")
// and bottom machine/settings strip (part: "foot") for pi-deck.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import {
  keys,
  openOverlay,
  run,
  spaces,
  updates,
  window,
} from "herdr";
import {
  DECK_TEXTURE,
  withAlpha,
  monoFont,
  deckIcon,
  renderCheckerOverlay,
  renderGradientOverlay,
  renderChamferFrame,
  formatShortcut,
  sidebarMode,
  toggleSidebar,
} from "./chrome_primitives.js";

function stopProp(_e, cx) {
  cx.stop_propagation();
}

function chromeButton(t, id, glyph, label, action, accent = false) {
  return h_flex()
    .id(id)
    .relative()
    .size(26)
    .flex_none()
    .items_center()
    .justify_center()
    .overflow_hidden()
    .text_color(accent ? t.accent : t.muted)
    .hover((s) => s.text_color(t.foreground))
    .cursor_pointer()
    .tooltip(label)
    .on_mouse_down("left", stopProp)
    .on_click(action)
    .child(
      renderChamferFrame({
        cutX: 14,
        cutY: 22,
        fillFrom: withAlpha(t.surface, "ee"),
        fillTo: withAlpha(t.background, "cc"),
        borderCol: accent ? withAlpha(t.accent, "88") : withAlpha(t.border, "aa"),
        accentCol: accent ? t.accent : withAlpha(t.accent, "77"),
        checkerCol: DECK_TEXTURE.SUBTLE,
      }),
    )
    .child(div().relative().child(deckIcon(glyph, 13)));
}

export function renderSidebarSearch(t, mac, width) {
  const hint = formatShortcut(
    keys().find((k) => k.section === "global" && k.action === "app.palette")?.keys,
    mac,
  );
  return h_flex()
    .id("deck-sidebar-search")
    .relative()
    .h(26)
    .flex_1()
    .min_w(0)
    .items_center()
    .px(8)
    .gap(6)
    .overflow_hidden()
    .font_family(monoFont())
    .text_color(t.muted)
    .hover((s) => s.text_color(t.foreground))
    .cursor_pointer()
    .tooltip("Search or run command")
    .on_mouse_down("left", stopProp)
    .on_click(() => run("app.palette"))
    .child(
      renderChamferFrame({
        cutX: 4,
        cutY: 24,
        fillFrom: withAlpha(t.surface, "f2"),
        fillTo: withAlpha(t.background, "e0"),
        fillAngle: 120,
        borderCol: withAlpha(t.border, "bb"),
        accentCol: withAlpha(t.accent, "99"),
        leftRailCol: withAlpha(t.accent, "bb"),
        checkerCol: DECK_TEXTURE.PANEL,
      }),
    )
    .child(div().relative().child(deckIcon("search", 12).text_color(t.accent)))
    .child(
      div()
        .relative()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(10)
        .font_semibold()
        .child("CMD // SEARCH"),
    )
    .when(Boolean(hint) && width >= 210, (el) =>
      el.child(
        div()
          .relative()
          .flex_none()
          .px(4)
          .py(1)
          .bg(withAlpha(t.background, "cc"))
          .border_1()
          .border_color(withAlpha(t.border, "99"))
          .text_size(8.5)
          .text_color(t.dim)
          .child(hint),
      ),
    );
}

export function renderSidebarTop(t, narrow, mac, width) {
  const label = narrow
    ? "Expand sidebar"
    : sidebarMode() === "hide"
      ? "Hide sidebar"
      : "Fold sidebar";
  const toggle = chromeButton(
    t,
    "deck-sidebar-toggle",
    "sidebar",
    label,
    toggleSidebar,
  );
  const hasLights = mac && !window()?.fullscreen;

  const shell = h_flex()
    .id("deck-sidebar-top")
    .relative()
    .size_full()
    .overflow_hidden()
    .border_b(1)
    .border_color(withAlpha(t.border, "99"))
    .child(renderCheckerOverlay(DECK_TEXTURE.CHROME))
    .child(renderGradientOverlay(180, "#ffffff06", "#00000000"));

  if (narrow) {
    return hasLights && window()?.titlebar === "none"
      ? shell.justify_center()
      : shell.pt(10).items_center().justify_center().child(toggle);
  }

  if (hasLights) {
    return shell.pt(10).pr(8).items_center().justify_end().child(toggle);
  }

  return shell
    .pt(10)
    .pl(9)
    .pr(8)
    .gap(5)
    .items_center()
    .child(renderSidebarSearch(t, mac, width))
    .child(toggle);
}

export function renderSidebarFooter(t, narrow) {
  const machine = spaces().find((s) => s.active)?.machine ?? null;
  const label = machine ? machine.toUpperCase() : "LOCAL // HOST";
  const openMachines = () =>
    openOverlay({
      mod: "pi-deck",
      kind: "popup",
      frame: "none",
      width: 236,
      height: 310,
      props: { modal: "machines-menu" },
    });
  const { app, mode } = updates();
  const hasUpdate = Boolean(
    app.ready || (app.available && !(mode === "auto" && app.downloading)),
  );

  const settingsBtn = chromeButton(
    t,
    "deck-sidebar-settings",
    "settings",
    "Settings",
    () => run("app.settings"),
    hasUpdate,
  ).when(hasUpdate, (el) =>
    el.child(
      div()
        .absolute()
        .top(2)
        .right(2)
        .size(4.5)
        .bg(t.accent),
    ),
  );

  const shell = h_flex()
    .id("deck-sidebar-footer")
    .relative()
    .size_full()
    .overflow_hidden()
    .border_t(1)
    .border_color(withAlpha(t.border, "cc"))
    .child(renderCheckerOverlay(DECK_TEXTURE.CHROME))
    .child(renderGradientOverlay(90, withAlpha(t.accent, "0c"), "#00000000"));

  if (narrow) {
    return shell
      .items_center()
      .justify_center()
      .gap(2)
      .child(
        chromeButton(
          t,
          "deck-sidebar-machines-rail",
          machine ? "server" : "monitor",
          label,
          openMachines,
        ).w(20).h(22),
      )
      .child(settingsBtn.w(20).h(22));
  }

  return shell
    .px(8)
    .gap(6)
    .items_center()
    .justify_between()
    .child(
      h_flex()
        .id("deck-sidebar-machines")
        .relative()
        .h(23)
        .flex_1()
        .min_w(0)
        .px(7)
        .gap(6)
        .items_center()
        .overflow_hidden()
        .font_family(monoFont())
        .text_size(9.5)
        .font_semibold()
        .text_color(t.muted)
        .hover((s) => s.text_color(t.foreground))
        .cursor_pointer()
        .tooltip("Switch machine")
        .on_mouse_down("left", stopProp)
        .on_click(openMachines)
        .child(
          renderChamferFrame({
            cutX: 4,
            cutY: 24,
            fillFrom: withAlpha(t.surface, "dd"),
            fillTo: withAlpha(t.background, "cc"),
            borderCol: withAlpha(t.border, "99"),
            accentCol: withAlpha(t.accent, "77"),
            checkerCol: DECK_TEXTURE.SUBTLE,
          }),
        )
        .child(div().relative().size(5).flex_none().bg(t.ansi2))
        .child(
          div()
            .relative()
            .child(deckIcon(machine ? "server" : "monitor", 12)),
        )
        .child(div().relative().flex_1().min_w(0).truncate().child(label))
        .child(div().relative().child(deckIcon("chevron-down", 10))),
    )
    .child(settingsBtn.size(23));
}
