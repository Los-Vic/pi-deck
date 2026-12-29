// Cyber-avionics pane header (part: "pane") for pi-deck.
// Preserves full Herdr pane header capabilities (program icon, title/name, cwd + git branch,
// zoomed badge, agent status, split/zoom/close buttons, and program_background contrast adaptation).

import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, shared, theme, home } from "herdr";
import { motionPolicy } from "./deck_model.js";
import {
  DECK_TEXTURE,
  withAlpha,
  monoFont,
  deckIcon,
  renderCheckerOverlay,
  renderGradientOverlay,
  renderChamferFrame,
  programInk,
  luminanceHex,
} from "./chrome_primitives.js";

function programIcon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint
    ? svg(p.icon).size(size).flex_none().text_color(color)
    : image(p.icon).w(size).h(size).flex_none();
}

export function formatPaneFolder(cwd) {
  if (!cwd) return "";
  const h = home().replace(/\\/g, "/");
  const normalized = String(cwd).replace(/\\/g, "/");
  return normalized === h
    ? "~"
    : normalized.startsWith(h + "/")
      ? "~" + normalized.slice(h.length)
      : cwd;
}

export class DeckPaneHeader {
  constructor() {
    this.hovered = false;
  }

  actionButton(t, id, iconName, label, command, args, danger = false) {
    return h_flex()
      .id(id)
      .relative()
      .size(22)
      .flex_none()
      .items_center()
      .justify_center()
      .overflow_hidden()
      .text_color(danger ? t.dim : t.muted)
      .hover((s) =>
        s
          .bg(danger ? withAlpha(t.ansi1, "32") : withAlpha(t.accent, "20"))
          .text_color(danger ? t.ansi1 : t.foreground),
      )
      .cursor_pointer()
      .tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(
        renderChamferFrame({
          cutX: 14,
          cutY: 22,
          fillFrom: withAlpha(t.surface, "cc"),
          borderCol: withAlpha(t.border, "99"),
          accentCol: danger ? withAlpha(t.ansi1, "88") : withAlpha(t.accent, "77"),
          specularRim: false,
        }),
      )
      .child(div().relative().child(deckIcon(iconName, 12)));
  }

  render() {
    const pane = props()?.pane;
    const all = panes();
    const p = all.find((item) => item.pane === pane);
    if (!p) return div();

    const base = theme();
    const canSpin = motionPolicy(shared("pi-deck.motion")).spin;
    const background = p.program_background;
    const t = background ? programInk(base, background) : base;
    const darkBg = !background || luminanceHex(background) < 0.25;

    const title =
      p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title)
        ? p.title
        : null;
    const name =
      p.name ||
      ((p.program?.agent || p.program?.shell) && p.program.name) ||
      title ||
      p.program?.name ||
      "terminal";
    const pic = programIcon(
      p.program,
      13,
      p.focused ? t.foreground : t.dim,
    );
    const st = p.status;
    const cwdText = formatPaneFolder(p.cwd);
    const accentBar =
      st === "blocked"
        ? t.blocked
        : st === "working"
          ? t.working
          : t.accent;

    return h_flex()
      .id(`deck-pane-head-${pane}`)
      .relative()
      .size_full()
      .px(12)
      .gap(7)
      .items_center()
      .overflow_hidden()
      .when(!background, (el) => el.bg(t.background))
      .border_b(1)
      .border_color(
        p.focused
          ? withAlpha(base.border, "cc")
          : withAlpha(base.border, "66"),
      )
      .font_family(monoFont())
      .text_size(11)
      .when(darkBg, (el) =>
        el.child(
          renderCheckerOverlay(
            p.focused ? DECK_TEXTURE.SUBTLE : DECK_TEXTURE.CHROME,
          ),
        ),
      )
      .when(p.focused && !background, (el) =>
        el
          .child(
            renderGradientOverlay(
              90,
              withAlpha(accentBar, "14"),
              "#00000000",
            ),
          )
          .child(
            div()
              .absolute()
              .top(0)
              .bottom(0)
              .left(0)
              .w(2.5)
              .bg(accentBar),
          ),
      )
      .on_hover((hovered, cx) => {
        if (this.hovered !== hovered) {
          this.hovered = hovered;
          cx.notify();
        }
      })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) =>
        el.child(
          div()
            .relative()
            .flex_none()
            .opacity(p.focused || background ? 1 : 0.6)
            .child(pic),
        ),
      )
      .child(
        div()
          .relative()
          .flex_none()
          .truncate()
          .max_w(240)
          .font_bold()
          .text_color(p.focused ? t.foreground : t.muted)
          .child(name),
      )
      .when(Boolean(p.terminal), (el) =>
        el.child(
          div()
            .relative()
            .flex_none()
            .px(4)
            .py(0.5)
            .bg(withAlpha(base.surface, darkBg ? "cc" : "33"))
            .border_l(1.5)
            .border_color(p.focused ? accentBar : withAlpha(t.dim, "88"))
            .text_size(9)
            .font_bold()
            .text_color(p.focused ? accentBar : t.dim)
            .child(p.terminal),
        ),
      )
      .when(p.zoomed, (el) =>
        el.child(
          h_flex()
            .id(`deck-ph-zoomed-${pane}`)
            .relative()
            .flex_none()
            .h(18)
            .px(6)
            .gap(4)
            .items_center()
            .overflow_hidden()
            .bg(withAlpha(t.accent, "24"))
            .border_1()
            .border_color(withAlpha(t.accent, "88"))
            .text_size(9.5)
            .font_bold()
            .text_color(t.accent)
            .cursor_pointer()
            .hover((s) => s.bg(withAlpha(t.accent, "38")))
            .tooltip("Show all panes")
            .on_click((_e, cx) => {
              cx.stop_propagation();
              run("pane.zoom", { pane });
            })
            .child(deckIcon("unzoom", 11))
            .child(
              `ZOOMED // ${all.filter((o) => o.tab === p.tab).length}P`,
            ),
        ),
      )
      .child(
        div()
          .relative()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(10)
          .text_color(t.dim)
          .child(p.branch ? `${cwdText} // ${p.branch}` : cwdText),
      )
      .when(st === "working", (el) =>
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
      .when(st === "blocked", (el) =>
        el.child(
          div()
            .relative()
            .flex_none()
            .px(5)
            .h(17)
            .flex()
            .items_center()
            .bg(withAlpha(t.blocked, "28"))
            .border_l(1.5)
            .border_color(t.blocked)
            .text_size(9)
            .font_bold()
            .text_color(t.blocked)
            .child("NEEDS YOU"),
        ),
      )
      .when(st === "done", (el) =>
        el.child(div().relative().size(6).flex_none().bg(t.done)),
      )
      .when(this.hovered, (el) =>
        el.child(
          h_flex()
            .relative()
            .gap(3)
            .flex_none()
            .items_center()
            .child(
              this.actionButton(
                t,
                `deck-ph-r-${pane}`,
                "split-right",
                "Split right",
                "pane.split",
                { direction: "right", pane },
              ),
            )
            .child(
              this.actionButton(
                t,
                `deck-ph-d-${pane}`,
                "split-down",
                "Split down",
                "pane.split",
                { direction: "down", pane },
              ),
            )
            .child(
              this.actionButton(
                t,
                `deck-ph-z-${pane}`,
                p.zoomed ? "unzoom" : "zoom",
                p.zoomed ? "Unzoom pane" : "Zoom pane",
                "pane.zoom",
                { pane },
              ),
            )
            .child(
              this.actionButton(
                t,
                `deck-ph-x-${pane}`,
                "x",
                "Close pane",
                "pane.close",
                { pane },
                true,
              ),
            ),
        ),
      );
  }
}
