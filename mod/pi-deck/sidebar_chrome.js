// MONOLITH v2 sidebar chrome: 26px calibration brow bar (part: "top")
// and quiet 20px recessed bottom rail (part: "foot") for pi-deck.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  agents,
  keys,
  machines,
  openOverlay,
  run,
  setShared,
  shared,
  spaces,
  updates,
  window,
} from "herdr";
import {
  MONOLITH_SURFACE,
  withAlpha,
  monoFont,
  deckPalette,
  deckIcon,
  formatShortcut,
  sidebarMode,
  toggleSidebar,
} from "./chrome_primitives.js";
import {
  renderKeycap,
  renderOpticalLensShell,
  renderLensActionButton,
  wrapLazyPopoverLens,
  renderDiamondGlyph,
  paintFacetedJewelCanvas,
} from "./lens_primitives.js";
import {
  motionPolicy,
  nextMotionMode,
  nextSoundMode,
  resolveMotionMode,
  resolveSoundMode,
  standbyBreathSpec,
} from "./deck_model.js";

const _chromePopoverState = { activeId: null };

function stopProp(_e, cx) {
  cx?.stop_propagation?.();
}

function compactShortcut(keysStr, mac) {
  const formatted = formatShortcut(keysStr, mac);
  if (!formatted) return mac ? "⌘K" : "^P";
  return formatted
    .replace(/Ctrl\+/g, "^")
    .replace(/Alt\+/g, "⌥")
    .replace(/Super\+/g, "◆");
}

function openMachinesPopup() {
  openOverlay({
    mod: "pi-deck",
    kind: "popup",
    frame: "none",
    width: 236,
    height: 310,
    props: { modal: "machines-menu" },
  });
}

function systemStatusInfo(t) {
  const sp = spaces();
  const ms = machines();
  const remoteNames = [
    ...new Set([
      ...sp.map((s) => s.machine).filter(Boolean),
      ...ms.map((m) => m.name).filter(Boolean),
    ]),
  ].sort();
  const activeSpace = sp.find((s) => s.active) ?? null;
  const activeMachine = activeSpace?.machine ?? null;
  const anyBlocked = sp.some((s) => s.status === "blocked");
  const anyWorking = sp.some((s) => s.status === "working");
  const { app, mode } = updates();
  const hasUpdate = Boolean(
    app?.ready || (app?.available && !(mode === "auto" && app?.downloading)),
  );
  const dotCol = anyBlocked
    ? "#c95956"
    : anyWorking
      ? t.working || "#e08b58"
      : "#84aca0";

  const machineRows = [
    {
      name: "LOCAL",
      connected: true,
      count: sp.filter((s) => !s.machine).length,
      active: !activeMachine,
    },
    ...remoteNames.map((name) => {
      const m = ms.find((k) => k.name === name);
      return {
        name: name.toUpperCase(),
        connected: m ? m.layout === "ready" || m.state === "connected" : true,
        state: m?.state ?? m?.layout ?? "ready",
        count: sp.filter((s) => s.machine === name).length,
        active: activeMachine === name,
      };
    }),
  ];

  return {
    sp,
    activeSpace,
    activeMachine,
    remoteNames,
    anyBlocked,
    anyWorking,
    hasUpdate,
    dotCol,
    machineRows,
  };
}

function buildMotionSoundRow(t, pal, idPrefix = "deck-sys-lens") {
  return h_flex()
    .w_full()
    .gap(4)
    .child(
      renderLensActionButton({
        id: `${idPrefix}-motion`,
        label: "MOTION · " + resolveMotionMode(shared("pi-deck.motion")).toUpperCase(),
        t,
        pal,
        onClick: (_e, cx) => {
          setShared("pi-deck.motion", nextMotionMode(shared("pi-deck.motion")));
          cx?.notify?.();
        },
      }),
    )
    .child(
      renderLensActionButton({
        id: `${idPrefix}-sound`,
        label: "SOUND · " + resolveSoundMode(shared("pi-deck.sound")).toUpperCase(),
        t,
        pal,
        onClick: (_e, cx) => {
          setShared("pi-deck.sound", nextSoundMode(shared("pi-deck.sound")));
          cx?.notify?.();
        },
      }),
    );
}

function buildSystemLens(t, pal, info, titleText) {
  const stateLabel = info.anyBlocked
    ? "ATTENTION"
    : info.anyWorking
      ? "ACTIVE"
      : "NOMINAL";
  const badgeLabel = info.hasUpdate ? "UPDATE" : `${info.sp.length} SPC`;
  return renderOpticalLensShell({
    width: 280,
    accentCol: info.hasUpdate ? t.accent : info.dotCol,
    eyebrow: `SYSTEM // ${stateLabel}`,
    title: titleText,
    badge: badgeLabel,
    t,
    pal,
    body: [
      v_flex()
        .w_full()
        .gap(3)
        .children(
          info.machineRows.slice(0, 6).map((m) =>
            h_flex()
              .w_full()
              .items_center()
              .justify_between()
              .gap(6)
              .px(5)
              .py(3)
              .bg(m.active ? "#ffffff08" : "#00000000")
              .border_l(1.5)
              .border_color(m.active ? t.accent : "#ffffff12")
              .child(
                h_flex()
                  .min_w(0)
                  .items_center()
                  .gap(5)
                  .child(
                    div()
                      .size(4.5)
                      .flex_none()
                      .rounded_full()
                      .bg(m.connected ? "#84aca0" : t.dim),
                  )
                  .child(
                    div()
                      .font_family(monoFont())
                      .text_size(9.5)
                      .font_bold()
                      .text_color(m.active ? pal.ink : t.foreground)
                      .truncate()
                      .child(m.name),
                  ),
              )
              .child(
                div()
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(8.5)
                  .text_color(t.dim)
                  .child(`${m.count}S`),
              ),
          ),
        ),
      info.hasUpdate
        ? div()
            .w_full()
            .px(6)
            .py(3)
            .bg(withAlpha(t.accent, "18"))
            .border_l(2)
            .border_color(t.accent)
            .font_family(monoFont())
            .text_size(8.5)
            .font_bold()
            .text_color(t.accent)
            .child("UPDATE READY · OPEN SETTINGS")
        : null,
      buildMotionSoundRow(t, pal, "deck-sys-lens"),
    ],
    footer: [
      renderLensActionButton({
        id: "deck-brand-lens-new-space",
        label: "+ NEW SPACE",
        t,
        pal,
        onClick: () => run("space.new"),
      }),
      renderLensActionButton({
        id: "deck-brand-lens-settings",
        label: "APP SETTINGS ▸",
        primary: info.hasUpdate,
        accentCol: t.accent,
        t,
        pal,
        onClick: () => run("app.settings"),
      }),
    ],
  });
}

function buildMachinesLens(t, pal, info) {
  return renderOpticalLensShell({
    width: 268,
    accentCol: info.remoteNames.length > 0 ? pal.cool : t.accent,
    eyebrow: "HOST // MACHINES",
    title: info.activeMachine ? info.activeMachine.toUpperCase() : "LOCAL HOST",
    badge: `${info.machineRows.length}`,
    t,
    pal,
    body: [
      v_flex()
        .w_full()
        .gap(2.5)
        .children(
          info.machineRows.slice(0, 6).map((m) =>
            h_flex()
              .w_full()
              .items_center()
              .justify_between()
              .gap(6)
              .px(5)
              .py(3)
              .bg(m.active ? "#ffffff08" : "#00000000")
              .border_l(1.5)
              .border_color(m.active ? t.accent : "#ffffff12")
              .child(
                h_flex()
                  .min_w(0)
                  .items_center()
                  .gap(5)
                  .child(
                    div()
                      .size(4.5)
                      .flex_none()
                      .rounded_full()
                      .bg(m.connected ? "#84aca0" : t.dim),
                  )
                  .child(
                    div()
                      .font_family(monoFont())
                      .text_size(9.5)
                      .font_bold()
                      .text_color(m.active ? pal.ink : t.foreground)
                      .truncate()
                      .child(m.name),
                  ),
              )
              .child(
                div()
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(8.5)
                  .text_color(t.dim)
                  .child(m.connected ? `${m.count}S` : "OFF"),
              ),
          ),
        ),
    ],
    footer: [
      renderLensActionButton({
        id: "deck-footer-lens-add-machine",
        label: "+ MACHINE",
        t,
        pal,
        onClick: () => run("mod.open", { name: "machine-add" }),
      }),
      renderLensActionButton({
        id: "deck-footer-lens-switch-machine",
        label: "SWITCH",
        primary: true,
        accentCol: t.accent,
        t,
        pal,
        onClick: openMachinesPopup,
      }),
    ],
  });
}

function buildCompactActionLens(t, pal, { id, eyebrow, title, badge, actionLabel, onAction }) {
  return renderOpticalLensShell({
    width: 210,
    accentCol: t.accent,
    eyebrow,
    title,
    badge,
    t,
    pal,
    footer: actionLabel
      ? [
          renderLensActionButton({
            id,
            label: actionLabel,
            primary: true,
            accentCol: t.accent,
            t,
            pal,
            onClick: onAction,
          }),
        ]
      : [],
  });
}

function microToggleKeycap(t, pal, narrow, anchor = "top_right") {
  const mode = sidebarMode();
  const label = narrow
    ? "Expand sidebar"
    : mode === "hide"
      ? "Hide sidebar"
      : "Fold sidebar";
  const trigger = h_flex()
    .id("deck-sidebar-toggle")
    .relative()
    .w(24)
    .h(24)
    .items_center()
    .justify_center()
    .rounded(3)
    .bg("#0b0b0d")
    .border_1()
    .border_color("#202024")
    .overflow_hidden()
    .cursor_pointer()
    .hover((h) => h.bg("#121215").border_color("#3e3e44"))
    .on_mouse_down("left", stopProp)
    .on_click(toggleSidebar)
    .child(deckIcon("sidebar", 11).relative().text_color(t.muted));

  return trigger;
}

export function renderSidebarSearch(t, mac, width) {
  const pal = deckPalette(t);
  const rawKeys = keys().find(
    (k) => k.section === "global" && k.action === "app.palette",
  )?.keys;
  const fullHint = formatShortcut(rawKeys, mac) || (mac ? "⌘K" : "Ctrl+P");
  const shortGlyph = compactShortcut(rawKeys, mac);
  const showGlyphText = typeof width !== "number" || width >= 175;

  const trigger = h_flex()
    .id("deck-sidebar-search")
    .relative()
    .h(24)
    .px(showGlyphText ? 7 : 5)
    .gap(4)
    .items_center()
    .justify_center()
    .rounded(3)
    .bg("#0b0b0d")
    .border_1()
    .border_color("#202024")
    .overflow_hidden()
    .cursor_pointer()
    .hover((h) => h.bg("#121215").border_color("#3e3e44"))
    .on_mouse_down("left", stopProp)
    .on_click(() => run("app.palette"))
    .child(deckIcon("search", 10).relative().text_color(t.muted))
    .when(showGlyphText, (el) =>
      el.child(
        div()
          .relative()
          .flex_none()
          .font_family(monoFont())
          .text_size(9.5)
          .font_bold()
          .line_height(1)
          .text_color(pal.ink)
          .child(shortGlyph),
      ),
    );

  return trigger;
}

export function renderSidebarTop(t, narrow, mac, width) {
  const pal = deckPalette(t);
  const hasLights = mac && !window()?.fullscreen;
  const info = systemStatusInfo(t);
  const titleText = String(shared("pi-deck.title") || "PI-DECK");

  const shell = h_flex()
    .id("deck-sidebar-top")
    .relative()
    .size_full()
    .min_h(34)
    .overflow_hidden()
    .bg("#040406")
    .border_b(1)
    .border_color("#1d1d20");

  if (narrow) {
    return hasLights && window()?.titlebar === "none"
      ? shell.justify_center()
      : shell
          .items_center()
          .justify_center()
          .child(microToggleKeycap(t, pal, true, "top_left"));
  }

  if (hasLights) {
    return shell
      .pr(10)
      .items_center()
      .justify_end()
      .child(microToggleKeycap(t, pal, false, "top_right"));
  }

  const agentList = typeof agents === "function" ? agents() : [];
  const hasWorkingAgent =
    Array.isArray(agentList) &&
    agentList.some((a) => a?.status === "working" || a?.status === "running");
  const barCol = hasWorkingAgent ? (t.working || "#e08b58") : (t.accent || "#e35d3c");
  const mp = motionPolicy(shared("pi-deck.motion") || "full");
  const canPulse = Boolean(mp.ambient || mp.enabled);
  const isBusy = Boolean(info.anyWorking || info.anyBlocked || hasWorkingAgent);

  const brandKeycap = h_flex()
    .id("deck-sidebar-brand")
    .relative()
    .h(24)
    .px(8)
    .gap(6)
    .items_center()
    .rounded(3)
    .bg("#0b0b0d")
    .border_1()
    .border_color(hasWorkingAgent ? withAlpha(barCol, "99") : "#202024")
    .overflow_hidden()
    .cursor_pointer()
    .hover((h) => h.bg("#121215").border_color("#3e3e44"))
    .on_mouse_down("left", stopProp)
    .on_click(() => run("app.settings"))
    .child(
      div()
        .id("deck-brand-pulse-dot")
        .flex_none()
        .size(6)
        .rounded_full()
        .bg(barCol)
        .when(canPulse, (d) =>
          d.loop(
            "opacity",
            isBusy
              ? { from: 0.22, to: 1.0, period: 1100, easing: "ease-in-out" }
              : { from: 0.18, to: 1.0, period: 3000, easing: "ease-in-out" },
          ),
        ),
    )
    .child(
      div()
        .relative()
        .min_w(0)
        .max_w(122)
        .truncate()
        .font_family(monoFont())
        .text_size(10.5)
        .font_bold()
        .line_height(1)
        .text_color("#eae7e0")
        .child(titleText),
    );

  const brandWithLens = wrapLazyPopoverLens({
    owner: _chromePopoverState,
    stateKey: "activeId",
    id: "deck-sidebar-brand-popover",
    anchor: "bottom_left",
    trigger: brandKeycap,
    buildContent: () => buildSystemLens(t, pal, info, titleText),
  });

  return shell
    .px(10)
    .gap(6)
    .items_center()
    .justify_between()
    .child(brandWithLens)
    .child(
      h_flex()
        .flex_none()
        .items_center()
        .gap(4)
        .child(renderSidebarSearch(t, mac, width))
        .child(microToggleKeycap(t, pal, false, "top_right")),
    );
}

export function renderSidebarFooter(t, narrow) {
  const pal = deckPalette(t);
  const info = systemStatusInfo(t);
  const isMulti = info.remoteNames.length > 0;
  const hostLabel = info.activeMachine
    ? info.activeMachine.toUpperCase()
    : isMulti
      ? `LOCAL · ${info.machineRows.length}`
      : "LOCAL";

  const settingsTrigger = renderKeycap({
    id: "deck-sidebar-settings",
    height: 15,
    px: 4,
    gap: 0,
    active: info.hasUpdate,
    accentCol: t.accent,
    onMouseDown: stopProp,
    onClick: () => run("app.settings"),
    children: [
      deckIcon("settings", 9.5).text_color(info.hasUpdate ? t.accent : t.muted),
      info.hasUpdate
        ? div()
            .absolute()
            .top(1)
            .right(1)
            .size(3.5)
            .rounded_full()
            .bg(t.accent)
        : null,
    ],
  })
    .w(narrow ? 18 : 20)
    .justify_center();

  const settingsWithLens = settingsTrigger;

  const shell = h_flex()
    .id("deck-sidebar-footer")
    .relative()
    .size_full()
    .min_h(26)
    .overflow_hidden()
    .bg("#040406")
    .border_t(1)
    .border_color("#1d1d20");

  if (narrow) {
    const railHost = renderKeycap({
      id: "deck-sidebar-machines-rail",
      height: 15,
      px: 3,
      gap: 0,
      onMouseDown: stopProp,
      onClick: openMachinesPopup,
      child: deckIcon(info.activeMachine ? "server" : "monitor", 9.5).text_color(
        t.muted,
      ),
    })
      .w(18)
      .justify_center();

    return shell
      .items_center()
      .justify_center()
      .gap(2)
      .child(railHost)
      .child(settingsWithLens);
  }

  const mp = motionPolicy(shared("pi-deck.motion") || "full");
  const canPulse = Boolean(mp.ambient || mp.enabled);

  const machineTrigger = h_flex()
    .id("deck-sidebar-machines")
    .relative()
    .h(20)
    .px(6)
    .gap(6)
    .items_center()
    .rounded(3)
    .bg("#040406")
    .border_1()
    .border_color("#202024")
    .overflow_hidden()
    .cursor_pointer()
    .hover((h) => h.bg("#121215").border_color("#3e3e44"))
    .on_mouse_down("left", stopProp)
    .on_click(openMachinesPopup)
    .child(
      div()
        .id("deck-host-pulse-dot")
        .flex_none()
        .size(6)
        .rounded_full()
        .bg("#84aca0")
        .when(canPulse, (d) =>
          d.loop("opacity", {
            from: 0.18,
            to: 1.0,
            period: 3000,
            easing: "ease-in-out",
          }),
        ),
    )
    .child(
      div()
        .relative()
        .min_w(0)
        .max_w(160)
        .truncate()
        .font_family(monoFont())
        .text_size(9.5)
        .font_bold()
        .line_height(1)
        .text_color(isMulti || info.activeMachine ? pal.ink : t.muted)
        .child(hostLabel),
    );

  return shell
    .px(10)
    .gap(4)
    .items_center()
    .justify_between()
    .child(machineTrigger)
    .child(settingsWithLens);
}
