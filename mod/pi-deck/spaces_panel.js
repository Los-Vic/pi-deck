// Cyber-avionics Spaces panel & context menus for pi-deck.
// Preserves full Herdr workspace space capabilities (git repo/worktree grouping,
// ahead/behind tracking, multi-machine support, drag-to-reorder, color marks,
// and rail mode) in pi-deck's chamfered carbon-weave visual language.

import { div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import {
  spaces,
  machines,
  panes,
  keys,
  run,
  openOverlay,
  closeOverlay,
  exec,
  hc,
  props,
  shared,
  setShared,
  watchFolder,
  window,
  checking,
  layoutOptions,
} from "herdr";
import {
  withAlpha,
  monoFont,
  displayFont,
  deckPalette,
  deckIcon,
  luminanceHex,
  formatShortcut,
  renderOpticalGlow,
} from "./chrome_primitives.js";

const RAIL_CELL = 32;
const FALLBACK = 60000;
const AT_ONCE = 6;

const base = (path) => path.replace(/\/+$/, "").split("/").pop();
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare"
    ? base(common.slice(0, -own.length - 1))
    : own.replace(/\.git$/, "");
};

async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

export function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

function spaceLocations(sp, ps) {
  const spaceByTab = new Map();
  const cwdBySpace = new Map();
  for (const s of sp) for (const tab of s.tabs ?? []) spaceByTab.set(tab.id, s.id);
  for (const pane of ps) {
    const id = spaceByTab.get(pane.tab);
    if (id && pane.cwd && !cwdBySpace.has(id)) cwdBySpace.set(id, pane.cwd);
  }
  const locations = sp.map((s) => {
    const machine = s.machine ?? null;
    const cwd = cwdBySpace.get(s.id) ?? s.folder;
    return { machine, cwd, key: JSON.stringify([machine, cwd]) };
  });
  return { spaceByTab, locations };
}

export const PALETTE = [
  ["ansi6", "Cyan"],
  ["ansi3", "Yellow"],
  ["ansi4", "Blue"],
  ["ansi5", "Magenta"],
  ["ansi2", "Green"],
  ["ansi1", "Red"],
];
export const DEFAULT_COLOR = PALETTE[0][0];

const STRONG_BY_VARIANT = {
  vermilion: {
    ansi6: "#7d9c91",
    ansi3: "#d6a363",
    ansi4: "#989da6",
    ansi5: "#b8847a",
    ansi2: "#7fa882",
    ansi1: "#d65d5a",
  },
  amethyst: {
    ansi6: "#829e93",
    ansi3: "#d69f5e",
    ansi4: "#988eb0",
    ansi5: "#9967a6",
    ansi2: "#82a683",
    ansi1: "#cc666c",
  },
};

function strongPalette(t) {
  const pal = deckPalette(t);
  return STRONG_BY_VARIANT[pal.variant] ?? STRONG_BY_VARIANT.amethyst;
}

const lettersOn = () => layoutOptions().space_marks === "letter";

const colorFill = (t, color) =>
  typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
    ? color
    : t[color ?? DEFAULT_COLOR] ?? t[DEFAULT_COLOR];

export const markFill = (t, color) =>
  (lettersOn() && strongPalette(t)[color ?? DEFAULT_COLOR]) || colorFill(t, color);

const EMOJI =
  /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

const railCell = (el) => h_flex().flex_none().justify_center().child(el);

function letterMark(name, fill, size, textSize) {
  const safeFill = typeof fill === "string" && fill ? fill : "#829e93";
  const isVeryDark =
    /^#[0-9a-f]{6}$/i.test(safeFill) && luminanceHex(safeFill) < 0.06;
  const fg = isVeryDark ? "#dad6d0" : safeFill;
  return h_flex()
    .size(size)
    .flex_none()
    .bg(withAlpha(safeFill, "22"))
    .border_l(1.5)
    .border_color(safeFill)
    .items_center()
    .justify_center()
    .font_family(monoFont())
    .text_size(textSize)
    .font_bold()
    .text_color(fg)
    .child(EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?"));
}

function statusGlyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

function statusTone(t, status) {
  return t[status] ?? t.unknown ?? t.dim;
}

export async function coreMachines() {
  const result = await hc(["machine", "ls", "--json"]);
  return result.code === 0
    ? (JSON.parse(result.stdout).machines ?? []).filter((m) => !m.temporary)
    : null;
}

export class DeckSpaceList {
  constructor(cx, persist) {
    this.persist = persist;
    this.git = {};
    this.checked = {};
    this.unsure = new Set();
    this.pending = new Set();
    this.busy = {};
    this.ready = {};
    this.at = {};
    this.watching = new Map();
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.hoveredId = null;
    this.activeAt = -1;
    this.machines = [];
    this.machinesLoaded = false;
    this.copiedLogin = null;
    try {
      this.reconnecting = JSON.parse(
        localStorage.getItem("machines.reconnecting") ?? "{}",
      );
      if (
        !this.reconnecting ||
        typeof this.reconnecting !== "object" ||
        Array.isArray(this.reconnecting)
      ) {
        this.reconnecting = {};
      }
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch {
      this.reconnecting = {};
    }
    try {
      this.folded = new Set(
        JSON.parse(localStorage.getItem("machines.folded") ?? "[]"),
      );
    } catch {
      this.folded = new Set();
    }
    if (checking()) return;
    this.refreshMachines(cx);
    this.machinesTimer = cx.timer.every(15000, (cx) => {
      if (window()?.visible) this.refreshMachines(cx);
    });
    this.gitTimer = cx.timer.every(250, (cx) => {
      if (window()?.visible) this.checkNew(cx);
    });
  }

  dispose() {
    this.machinesTimer?.cancel?.();
    this.gitTimer?.cancel?.();
    for (const pending of this.watching.values()) {
      try {
        pending.cancel();
      } catch {}
    }
    this.watching.clear();
  }

  save(key, value) {
    if (this.persist) localStorage.setItem(key, JSON.stringify(value));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    const ms = machines();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes(), ms);
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now, ms)) {
      cx.notify();
    }
  }

  due(now, sp, ps, ms) {
    const { spaceByTab, locations } = spaceLocations(sp, ps);
    const at = Object.fromEntries(sp.map((s, i) => [s.id, locations[i].key]));
    const placeByKey = new Map();
    for (const loc of locations) if (loc.cwd) placeByKey.set(loc.key, loc.machine);
    const keysSet = new Set(placeByKey.keys());
    for (const k of Object.keys(this.git)) {
      if (!keysSet.has(k)) {
        delete this.git[k];
        delete this.checked[k];
        this.unsure.delete(k);
      }
    }
    const repos = new Set(
      Object.values(this.git)
        .filter(Boolean)
        .map((g) => g.repo),
    );
    for (const [repo, pending] of this.watching) {
      if (!repos.has(JSON.stringify([null, repo]))) {
        this.watching.delete(repo);
        pending.cancel();
      }
    }
    const due = new Set([...keysSet].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) {
      if (this.at[id] && this.at[id] !== k && keysSet.has(k)) due.add(k);
    }
    this.at = at;
    const busy = {};
    for (const p of ps) {
      const space = spaceByTab.get(p.tab);
      if (!p.terminal || !space) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) {
        this.sameRepo(at[space], keysSet).forEach((k) => due.add(k));
      }
    }
    this.busy = busy;
    const returned = new Set();
    for (const m of ms) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) returned.add(m.name);
      this.ready[m.name] = ready;
    }
    const active = window()?.active;
    for (const [key, machine] of placeByKey) {
      if (returned.has(machine)) due.add(key);
      if (
        active &&
        (this.git[key] || this.unsure.has(key)) &&
        !this.folded.has(machine) &&
        now - (this.checked[key] ?? 0) > FALLBACK
      ) {
        due.add(key);
      }
    }
    return due;
  }

  sameRepo(key, keysSet) {
    const repo = this.git[key]?.repo;
    return [
      key,
      ...(repo ? [...keysSet].filter((k) => this.git[k]?.repo === repo) : []),
    ];
  }

  refreshMachines(cx) {
    cx.spawn(async (cx) => {
      try {
        const known = await coreMachines();
        if (known) {
          this.machines = known;
          this.machinesLoaded = true;
          let repaired = false;
          for (const machine of known) {
            if (
              machine.state !== "connected" ||
              !Object.hasOwn(this.reconnecting, machine.name)
            ) {
              continue;
            }
            if (this.reconnecting[machine.name].busy) continue;
            delete this.reconnecting[machine.name];
            repaired = true;
          }
          if (repaired) this.save("machines.reconnecting", this.reconnecting);
        }
      } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return (
      machine?.state === "unreachable" &&
      /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "")
    );
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = (this.reconnecting[name] ??= { machine, removed: false });
    state.busy = true;
    state.error = null;
    this.save("machines.reconnecting", this.reconnecting);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const ask = async (args) => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try {
              error = JSON.parse(r.stdout || r.stderr).error?.message;
            } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          this.save("machines.reconnecting", this.reconnecting);
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        this.save("machines.folded", [...this.folded]);
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      this.save("machines.reconnecting", this.reconnecting);
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  refreshGit(keysSet, cx) {
    for (const k of keysSet) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const batch = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(
          Array.from({ length: Math.min(AT_ONCE, batch.length) }, async () => {
            while (next < batch.length) await this.check(batch[next++], cx);
          }),
        );
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], {
          cwd,
          on,
        }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
          cwd,
          on,
        }),
      );
      if (r.code !== 0 || common.code !== 0) {
        if (
          !/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)
        ) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else {
          this.git[key] = null;
        }
        return;
      }
      const top = r.stdout.replace(/\n$/, "");
      const repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], {
          cwd,
          on,
        }),
      );
      const name = repoName(repo);
      const [ahead, behind] =
        counts.code === 0
          ? counts.stdout.trim().split(/\s+/).map(Number)
          : [0, 0];
      const info = {
        name,
        branch:
          branch.code === 0
            ? branch.stdout.trim().replace(/^refs\/heads\//, "")
            : "(detached)",
        ahead,
        behind,
        repo: JSON.stringify([on, repo]),
        linked: repo !== `${top}/.git`,
      };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const matched = Object.keys(this.git).filter(
            (k) => this.git[k]?.repo === mine,
          );
          if (!matched.length) break;
          this.refreshGit(matched, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    openOverlay({
      mod: "pi-deck",
      kind: "popup",
      frame: "none",
      width: 224,
      height: 268,
      props: { modal: "space-menu", space: w.id },
    });
  }

  orderingDue(now, ms) {
    return (
      this.ordering &&
      now - this.ordering.at >= 1000 &&
      this.ordering.machines.every((name) =>
        ms.some((m) => m.name === name && m.layout === "ready"),
      )
    );
  }

  ordered(sp, ms) {
    const { locations } = spaceLocations(sp, panes());
    const now = Date.now();
    const list = sp.map((w, i) => {
      const key = locations[i].key;
      if (
        !this.shown.has(w.id) &&
        (key in this.git || now - (this.born[w.id] ??= now) > 1500)
      ) {
        this.shown.add(w.id);
      }
      return { w, i, g: this.git[key] ?? null };
    });
    const mains = new Set(
      list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo),
    );
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const worktrees = new Map();
    for (const r of list) {
      if (!nested(r)) continue;
      if (!worktrees.has(r.g.repo)) worktrees.set(r.g.repo, []);
      worktrees.get(r.g.repo).push({ ...r, tree: true });
    }
    const out = [];
    const placed = new Set();
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: false });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      for (const k of worktrees.get(r.g.repo) ?? []) out.push(k);
    }
    const order = sp.map((w) => w.id);
    const target = out.map((r) => r.w.id);
    const key = JSON.stringify([order, target, ms]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(now, ms)) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter((r) => this.shown.has(r.w.id));
  }

  tile({ w, i, g, tree }, t, fill, fromIndex, sp, slotNum = i + 1) {
    const pal = deckPalette(t);
    const on = w.active;
    const hovered = this.hoveredId === w.id;
    const emoji = EMOJI.exec(w.name)?.[0];
    const letters = lettersOn();
    const tabCount = Array.isArray(w.tabs) ? w.tabs.length : 0;
    const displayName =
      emoji && !tree ? w.name.slice(emoji.length).trimStart() : w.name;
    const rawPath = (place(w, panes()) || w.folder || "").replace(/\\/g, "/").replace(/\/+$/, "");
    const pathSegs = rawPath ? rawPath.split("/").filter(Boolean) : [];
    const pathLast = pathSegs[pathSegs.length - 1] || "";
    const pathParent = pathSegs.length >= 2 ? pathSegs[pathSegs.length - 2] : "";
    const folderSub = !rawPath
      ? w.machine
        ? w.machine.toUpperCase()
        : "LOCAL"
      : displayName === "~"
        ? "HOME"
        : pathLast.toLowerCase() === displayName.toLowerCase() && pathParent
          ? `${pathParent}/${pathLast}`
          : pathLast || rawPath;
    const subLabel = g ? g.branch || g.name || "git" : folderSub;
    const statusDotColor =
      w.status === "blocked"
        ? t.blocked
        : w.status === "working"
          ? t.working
          : w.status === "done"
            ? t.ansi2
            : on
              ? t.accent
              : withAlpha(pal.steel, "55");
    const statusDotSize =
      w.status === "blocked" ||
      w.status === "working" ||
      w.status === "done" ||
      on
        ? 5
        : 4;
    const statusLabel =
      w.status === "blocked" ||
      w.status === "working" ||
      w.status === "done"
        ? w.status
        : on
          ? "active"
          : "idle";
    const gitSummary = g
      ? [
          g.name && g.branch
            ? `${g.name} (${g.branch})`
            : g.branch || g.name || "git",
          g.ahead > 0 ? `↑${g.ahead}` : null,
          g.behind > 0 ? `↓${g.behind}` : null,
        ]
          .filter(Boolean)
          .join(" ")
      : null;
    const tooltipText = [
      w.name,
      rawPath || w.folder || null,
      gitSummary,
      tabCount > 0 ? `${tabCount} ${tabCount === 1 ? "tab" : "tabs"}` : null,
      statusLabel,
    ]
      .filter(Boolean)
      .join(" · ");

    return v_flex()
      .relative()
      .id(`deck-space-${w.id}`)
      .h(42)
      .flex_1()
      .min_w(0)
      .px(7)
      .py(4)
      .justify_between()
      .overflow_hidden()
      .border_1()
      .when(on, (el) =>
        el
          .bg(withAlpha(t.surface, hovered ? "cc" : "99"))
          .border_color(hovered ? withAlpha(t.accent, "88") : pal.hairline),
      )
      .when(!on, (el) =>
        el
          .bg(withAlpha(t.surface, hovered ? "a8" : "48"))
          .border_color(hovered ? pal.hairline : pal.hairlineSoft),
      )
      .cursor_pointer()
      .tooltip(tooltipText)
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .on_hover((over, cx) => {
        const next = over ? w.id : this.hoveredId === w.id ? null : this.hoveredId;
        if (next !== this.hoveredId) {
          this.hoveredId = next;
          cx.notify();
        }
      })
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        if (this.pressed === null) return;
        const source = sp.find((s) => s.id === this.pressed);
        const over =
          source && (source.machine ?? null) === (w.machine ?? null)
            ? w.id
            : null;
        if (this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex((s) => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) {
          run("space.select", { id: w.id });
        }
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.menu(w);
      })
      .when(on, (el) =>
        el
          .child(
            renderOpticalGlow(t, {
              tone: w.status === "blocked" ? "alert" : "accent",
              opacity: 0.16,
              size: 78,
              right: -22,
              top: -22,
            }),
          )
          .child(div().absolute().top(0).bottom(0).left(0).w(2).bg(t.accent)),
      )
      .when(
        this.pressed !== null && this.over === w.id && this.pressed !== w.id,
        (el) =>
          el.child(
            div()
              .absolute()
              .top(0)
              .bottom(0)
              .w(2)
              .bg(t.accent)
              .when(fromIndex > i, (line) => line.left(0))
              .when(fromIndex < i, (line) => line.right(0)),
          ),
      )
      .child(
        h_flex()
          .relative()
          .w_full()
          .items_center()
          .justify_between()
          .gap(4)
          .child(
            h_flex()
              .items_center()
              .gap(4.5)
              .min_w(0)
              .when(Boolean(tree), (el) =>
                el.child(
                  deckIcon("branch", 11).text_color(on ? pal.cool : t.dim),
                ),
              )
              .when(!tree && letters, (el) =>
                el.child(letterMark(w.name, fill, 14, 8.5)),
              )
              .when(!tree && !letters, (el) =>
                el.child(
                  emoji
                    ? div().text_size(10).line_height(1).flex_none().child(emoji)
                    : div().size(10).flex_none().bg(fill),
                ),
              )
              .child(
                div()
                  .flex_none()
                  .font_family(monoFont())
                  .text_size(8.5)
                  .line_height(1)
                  .text_color(on ? pal.steel : t.dim)
                  .child(String(slotNum).padStart(2, "0")),
              ),
          )
          .child(
            h_flex()
              .items_center()
              .gap(4)
              .flex_none()
              .when(tabCount > 0, (el) =>
                el.child(
                  div()
                    .flex_none()
                    .font_family(monoFont())
                    .text_size(8.5)
                    .line_height(1)
                    .text_color(on ? pal.cool : t.dim)
                    .child(`${tabCount}T`),
                ),
              )
              .child(
                div()
                  .size(statusDotSize)
                  .flex_none()
                  .bg(statusDotColor),
              ),
          ),
      )
      .child(
        h_flex()
          .relative()
          .w_full()
          .min_w(0)
          .items_baseline()
          .justify_between()
          .gap(4)
          .child(
            div()
              .min_w(0)
              .flex_1()
              .truncate()
              .font_family(displayFont())
              .text_size(11.5)
              .line_height(1.1)
              .font_weight(on ? 700 : 600)
              .text_color(on || hovered ? pal.ink : t.foreground)
              .child(displayName),
          )
          .child(
            h_flex()
              .flex_none()
              .max_w(64)
              .items_center()
              .gap(2.5)
              .font_family(monoFont())
              .text_size(8.5)
              .line_height(1.05)
              .child(
                div()
                  .min_w(0)
                  .truncate()
                  .text_color(
                    g
                      ? on
                        ? pal.cool
                        : withAlpha(pal.cool, "aa")
                      : t.dim,
                  )
                  .child(subLabel),
              )
              .when(Boolean(g && g.ahead > 0), (el) =>
                el.child(
                  div().flex_none().text_color(t.ansi2).child(`↑${g.ahead}`),
                ),
              )
              .when(Boolean(g && g.behind > 0), (el) =>
                el.child(
                  div().flex_none().text_color(t.ansi3).child(`↓${g.behind}`),
                ),
              ),
          ),
      );
  }

  compact({ w }, t, fill) {
    const pal = deckPalette(t);
    const emoji = EMOJI.exec(w.name)?.[0];
    return railCell(
      h_flex()
        .id(`deck-space-rail-${w.id}`)
        .relative()
        .w(RAIL_CELL)
        .h(26)
        .justify_center()
        .items_center()
        .bg(w.active ? withAlpha(t.surface, "d0") : withAlpha(t.surface, "44"))
        .border_1()
        .border_color(w.active ? pal.hairline : pal.hairlineSoft)
        .hover((s) => s.bg(withAlpha(t.surface, "aa")).border_color(pal.hairline))
        .cursor_pointer()
        .when(w.active, (el) =>
          el.child(div().absolute().top(0).bottom(0).left(0).w(2).bg(t.accent)),
        )
        .on_click(() => run("space.select", { id: w.id }))
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          this.menu(w);
        })
        .tooltip(w.name)
        .child(
          div()
            .relative()
            .child(
              lettersOn()
                ? letterMark(w.name, fill, 17, 9.5)
                : emoji
                  ? div().text_size(13).child(emoji)
                  : div()
                      .size(9)
                      .bg(fill)
                      .opacity(w.active ? 1 : 0.72),
            ),
        )
        .child(
          div()
            .absolute()
            .right(2)
            .text_size(9.5)
            .text_color(statusTone(t, w.status))
            .child(statusGlyph(w.status)),
        ),
    );
  }

  grouped(t, collapsed, sp, ms, colors) {
    const pal = deckPalette(t);
    const rows = this.ordered(sp, ms);
    const fromIndex =
      this.pressed === null ? -1 : sp.findIndex((s) => s.id === this.pressed);
    const drawCompact = (r) => this.compact(r, t, markFill(t, colors[r.w.id]));
    const newSlot = (machineName, passMachine) => {
      const slotKey = machineName ?? "local";
      return h_flex()
        .id(`deck-space-new-slot-${slotKey}`)
        .h(42)
        .flex_1()
        .min_w(0)
        .items_center()
        .justify_center()
        .gap(4)
        .border_1()
        .border_color(pal.hairlineSoft)
        .font_family(monoFont())
        .text_size(9.5)
        .font_semibold()
        .text_color(t.dim)
        .hover((s) =>
          s
            .bg(withAlpha(t.surface, "66"))
            .border_color(pal.hairline)
            .text_color(pal.ink),
        )
        .cursor_pointer()
        .tooltip(machineName ? `New space on ${machineName}` : "New space")
        .on_click(() =>
          passMachine
            ? run("space.new", { machine: machineName ?? "" })
            : run("space.new"),
        )
        .child(deckIcon("plus", 10))
        .child("NEW");
    };
    const renderItems = (list, machineName, passMachine) => {
      if (collapsed) return list.map(drawCompact);
      const paired = [];
      for (let idx = 0; idx < list.length; idx += 2) {
        const a = list[idx];
        const b = list[idx + 1];
        const pair = h_flex()
          .w_full()
          .gap(5)
          .flex_none()
          .child(
            this.tile(a, t, markFill(t, colors[a.w.id]), fromIndex, sp, idx + 1),
          );
        if (b) {
          pair.child(
            this.tile(b, t, markFill(t, colors[b.w.id]), fromIndex, sp, idx + 2),
          );
        } else {
          pair.child(newSlot(machineName, passMachine));
        }
        paired.push(pair);
      }
      return paired;
    };
    this.activeAt = -1;
    let before = 0;
    const remote = [
      ...new Set([
        ...rows.map((r) => r.w.machine).filter(Boolean),
        ...this.machines.map((m) => m.name),
        ...Object.keys(this.reconnecting),
      ]),
    ].sort();
    const loading = (m) => {
      const layoutState = ms.find((k) => k.name === m)?.layout;
      return (
        layoutState === "loading" ||
        (!layoutState &&
          this.machines.some(
            (k) => k.name === m && k.state === "connected",
          )) ||
        sp.some((s) => (s.machine ?? null) === m && !this.shown.has(s.id))
      );
    };
    const loadingRow = (m) =>
      h_flex()
        .id(`deck-machine-loading-${m ?? "local"}`)
        .h(26)
        .flex_none()
        .px(collapsed ? 0 : 8)
        .items_center()
        .when(collapsed, (el) => el.justify_center())
        .font_family(monoFont())
        .text_size(10)
        .text_color(t.dim)
        .child(collapsed ? "…" : "SYNCING…");

    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      const activeIdx = rows.findIndex((r) => r.w.active);
      this.activeAt =
        activeIdx < 0 ? -1 : collapsed ? activeIdx : Math.floor(activeIdx / 2);
      return renderItems(rows, null, false);
    }

    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find((k) => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login =
        machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const iconEl = deckIcon(m ? "server" : "monitor", 12);
      const badge = div()
        .absolute()
        .right(-2)
        .bottom(-2)
        .size(5.5)
        .border_1()
        .border_color(t.chrome)
        .bg(connected ? t.ansi2 : t.dim);
      const head = h_flex()
        .id(`deck-machine-${m ?? "local"}`)
        .h(24)
        .flex_none()
        .px(collapsed ? 0 : 6)
        .gap(6)
        .items_center()
        .font_family(monoFont())
        .text_size(9.5)
        .text_color(t.dim)
        .when(collapsed, (el) =>
          el
            .mt(4)
            .w(RAIL_CELL)
            .justify_center()
            .tooltip(
              login
                ? `${m} needs a login: run ${login}. Click for settings.`
                : m
                  ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}`
                  : "This computer",
            ),
        )
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) {
            run("app.settings", { section: "machines" });
            return;
          }
          folded ? this.folded.delete(m) : this.folded.add(m);
          this.save("machines.folded", [...this.folded]);
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, (el) =>
          el.child(
            div()
              .id(`deck-machine-logout-${m}`)
              .flex_none()
              .text_color(t.blocked)
              .tooltip("Agents stop when you disconnect. Click for the fix.")
              .on_click((_e, cx) => {
                cx.stop_propagation();
                openOverlay({ mod: "machine-add", kind: "dialog", width: 560 });
              })
              .child("⚠"),
          ),
        )
        .when(!collapsed, (el) => el.child(iconEl))
        .when(collapsed, (el) =>
          el.child(
            div()
              .relative()
              .flex_none()
              .child(iconEl)
              .when(Boolean(m), (e) => e.child(badge)),
          ),
        )
        .when(!collapsed, (el) =>
          el
            .child(
              div()
                .flex_1()
                .truncate()
                .font_bold()
                .child((m ?? "LOCAL").toUpperCase()),
            )
            .when(!connected && !rebuilt && !login, (e) =>
              e.child(
                div()
                  .flex_none()
                  .child(
                    (machine?.state ?? "asleep")
                      .replace(/_/g, " ")
                      .toUpperCase(),
                  ),
              ),
            )
            .when(rebuilt, (e) =>
              e.child(
                h_flex()
                  .flex_none()
                  .gap(3)
                  .items_center()
                  .child(
                    div()
                      .max_w(130)
                      .truncate()
                      .child(repair?.error || "REBUILT ·"),
                  )
                  .child(
                    div()
                      .id(`deck-machine-connect-${m}`)
                      .text_color(repair?.error ? t.blocked : t.accent)
                      .hover((s) => s.text_color(t.foreground))
                      .tooltip(
                        repair?.error ||
                          "This machine was rebuilt or replaced. Click to connect.",
                      )
                      .on_click((_e, cx) => {
                        cx.stop_propagation();
                        this.reconnect(machine, cx);
                      })
                      .child(repair?.busy ? "LINKING…" : "CONNECT"),
                  ),
              ),
            )
            .when(connected, (e) =>
              e.child(
                div()
                  .id(`deck-machine-add-${m ?? "local"}`)
                  .flex_none()
                  .px(4)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    run("space.new", { machine: m ?? "" });
                  })
                  .child("+"),
              ),
            )
            .child(div().size(5).flex_none().bg(connected ? t.ansi2 : t.dim))
            .child(deckIcon(`chevron-${folded ? "right" : "down"}`, 10)),
        );

      const empty = h_flex()
        .id(`deck-machine-new-${m ?? "local"}`)
        .h(26)
        .flex_none()
        .px(collapsed ? 0 : 8)
        .gap(6)
        .items_center()
        .font_family(monoFont())
        .text_size(10)
        .text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .cursor_pointer()
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, (el) =>
          el
            .w(RAIL_CELL)
            .justify_center()
            .tooltip(`New space on ${m ?? "this computer"}`)
            .child(
              h_flex()
                .size(18)
                .border_1()
                .border_color(t.dim)
                .items_center()
                .justify_center()
                .child(deckIcon("plus", 10)),
            ),
        )
        .when(!collapsed, (el) =>
          el.child(deckIcon("plus", 11)).child("NEW SPACE"),
        );

      if (!collapsed && rebuilt) {
        before += 1;
        return [head];
      }
      const cell = collapsed ? railCell : (el) => el;
      const guidance =
        !collapsed && login
          ? [
              v_flex()
                .px(8)
                .pb(6)
                .gap(3)
                .flex_none()
                .font_family(monoFont())
                .child(
                  div()
                    .text_size(9.5)
                    .text_color(t.blocked)
                    .child("AUTH REQUIRED // RUN:"),
                )
                .child(
                  h_flex()
                    .gap(5)
                    .items_center()
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .truncate()
                        .tooltip(login)
                        .text_size(9.5)
                        .text_color(t.muted)
                        .child(login),
                    )
                    .child(
                      div()
                        .id(`deck-machine-login-copy-${m}`)
                        .flex_none()
                        .px(5)
                        .py(1.5)
                        .border_1()
                        .border_color(t.border)
                        .text_size(9)
                        .text_color(t.foreground)
                        .bg(t.raised)
                        .cursor_pointer()
                        .hover((s) => s.bg(t.hover))
                        .on_click((_e, cx) => {
                          cx.stop_propagation();
                          cx.write_to_clipboard(login);
                          this.copiedLogin = login;
                          cx.notify();
                        })
                        .child(this.copiedLogin === login ? "COPIED" : "COPY"),
                    ),
                ),
            ]
          : [];
      const items = [
        cell(head),
        ...guidance,
        ...(folded
          ? []
          : mine.length
            ? renderItems(mine, m, true)
            : [loading(m) ? loadingRow(m) : cell(empty)]),
      ];
      const first = folded ? -1 : mine.findIndex((r) => r.w.active);
      const firstRow =
        first < 0 ? -1 : collapsed ? first : Math.floor(first / 2);
      if (firstRow >= 0) this.activeAt = before + 1 + guidance.length + firstRow;
      before += items.length;
      return items;
    });
  }

  ensureColors(sp, ms) {
    const colors = { ...(shared("space.colors") ?? {}) };
    let changed = false;
    if (
      sp.length &&
      this.machinesLoaded &&
      ms.length &&
      ms.every((m) => m.layout === "ready") &&
      this.machines.every(
        (m) =>
          m.state === "connected" && ms.some((slot) => slot.name === m.name),
      )
    ) {
      const ids = new Set(sp.map((p) => p.id));
      for (const id of Object.keys(colors)) {
        if (ids.has(id)) continue;
        delete colors[id];
        changed = true;
      }
    }
    const counts = new Map(PALETTE.map(([token]) => [token, 0]));
    for (const color of Object.values(colors)) {
      if (counts.has(color)) counts.set(color, counts.get(color) + 1);
    }
    for (const p of sp) {
      if (colors[p.id] || p.name === "~") continue;
      let color = DEFAULT_COLOR;
      for (const [token, count] of counts) {
        if (count < counts.get(color)) color = token;
      }
      colors[p.id] = color;
      counts.set(color, counts.get(color) + 1);
      changed = true;
    }
    if (changed && this.persist) setShared("space.colors", colors);
    return colors;
  }

  rows(t, collapsed, sp) {
    const ms = machines();
    const colors = this.ensureColors(sp, ms);
    return this.grouped(t, collapsed, sp, ms, colors);
  }

  renderSwitchboard(t, sp, isExpanded, onToggle) {
    const pal = deckPalette(t);
    const ms = machines();
    const colors = this.ensureColors(sp, ms);
    const orderedRows = this.ordered(sp, ms);
    const stop = (_e, cx) => cx.stop_propagation();

    if (orderedRows.length === 0) {
      return h_flex()
        .id("deck-spaces-switchboard-empty")
        .w_full()
        .h(26)
        .px(6)
        .items_center()
        .justify_between()
        .bg(withAlpha(t.surface, "55"))
        .border_1()
        .border_color(pal.hairlineSoft)
        .child(
          div()
            .font_family(monoFont())
            .text_size(9.5)
            .text_color(t.muted)
            .child("NO WORKSPACE"),
        )
        .child(
          h_flex()
            .id("deck-switchboard-new-empty")
            .h(18)
            .px(5)
            .gap(3)
            .items_center()
            .cursor_pointer()
            .text_color(t.muted)
            .hover((s) => s.text_color(pal.ink))
            .on_mouse_down("left", stop)
            .on_click(() => run("space.new"))
            .child(deckIcon("plus", 10))
            .child(div().font_family(monoFont()).text_size(9).child("NEW")),
        );
    }

    if (isExpanded) {
      const gridRows = this.grouped(t, false, sp, ms, colors);
      return v_flex()
        .id("deck-spaces-switchboard-open")
        .w_full()
        .flex_none()
        .gap(4)
        .child(
          h_flex()
            .w_full()
            .h(22)
            .items_center()
            .justify_between()
            .gap(6)
            .child(
              h_flex()
                .id("deck-spaces-collapse-btn")
                .h(20)
                .px(4)
                .gap(4.5)
                .items_center()
                .cursor_pointer()
                .hover((s) => s.bg(withAlpha(t.foreground, "0a")))
                .tooltip("Collapse spaces to focus capsule")
                .on_mouse_down("left", stop)
                .on_click(onToggle)
                .child(
                  div()
                    .font_family(monoFont())
                    .text_size(9)
                    .font_bold()
                    .text_color(pal.steel)
                    .child("▴"),
                )
                .child(
                  div()
                    .font_family(displayFont())
                    .text_size(10)
                    .font_weight(700)
                    .text_color(pal.ink)
                    .child("SPACES"),
                )
                .child(
                  div()
                    .font_family(monoFont())
                    .text_size(9)
                    .text_color(t.dim)
                    .child(String(orderedRows.length)),
                ),
            )
            .child(div().flex_1().h(1).bg(pal.hairlineSoft))
            .child(
              h_flex()
                .id("deck-spaces-inline-new")
                .h(18)
                .px(6)
                .gap(3)
                .flex_none()
                .items_center()
                .bg(withAlpha(t.surface, "66"))
                .border_1()
                .border_color(pal.hairlineSoft)
                .font_family(monoFont())
                .text_size(9)
                .font_semibold()
                .text_color(t.muted)
                .hover((s) =>
                  s
                    .bg(withAlpha(t.surface, "cc"))
                    .border_color(pal.hairline)
                    .text_color(pal.ink),
                )
                .cursor_pointer()
                .tooltip("New space")
                .on_mouse_down("left", stop)
                .on_click(() => run("space.new"))
                .child(deckIcon("plus", 10))
                .child("NEW"),
            ),
        )
        .child(
          v_flex()
            .w_full()
            .gap(4)
            .children(gridRows),
        );
    }

    const activeIdx = Math.max(0, orderedRows.findIndex((r) => r.w.active));
    const activeRow = orderedRows[activeIdx];
    const activeSpace = activeRow.w;
    const activeFill = markFill(t, colors[activeSpace.id]);
    const activeEmoji = EMOJI.exec(activeSpace.name)?.[0];
    const activeName =
      activeEmoji && !activeRow.tree
        ? activeSpace.name.slice(activeEmoji.length).trimStart()
        : activeSpace.name;
    const activeSub = activeRow.g
      ? activeRow.g.branch || activeRow.g.name || "git"
      : activeName === "~"
        ? "HOME"
        : activeSpace.machine
          ? activeSpace.machine.toUpperCase()
          : "";

    const otherEntries = orderedRows
      .map((row, idx) => ({ row, slotNum: idx + 1 }))
      .filter((_, idx) => idx !== activeIdx);
    const maxInlinePips = 3;
    const visiblePips = otherEntries.slice(0, maxInlinePips);
    const hiddenPipCount = Math.max(0, otherEntries.length - visiblePips.length);

    return h_flex()
      .id("deck-spaces-switchboard")
      .w_full()
      .h(28)
      .flex_none()
      .gap(3.5)
      .items_center()
      // Left: Focus Space Capsule (click to expand Bento drawer)
      .child(
        h_flex()
          .id("deck-space-focus-pill")
          .relative()
          .h(26)
          .flex_1()
          .min_w(0)
          .pl(7)
          .pr(6)
          .gap(5)
          .items_center()
          .overflow_hidden()
          .bg(withAlpha(t.surface, "99"))
          .border_1()
          .border_color(pal.hairline)
          .hover((s) =>
            s
              .bg(withAlpha(t.surface, "e8"))
              .border_color(withAlpha(t.accent, "99")),
          )
          .cursor_pointer()
          .tooltip(
            `${activeSpace.name}${activeSub ? ` · ${activeSub}` : ""} · Click to expand all spaces (${orderedRows.length})`,
          )
          .on_mouse_down("left", stop)
          .on_click(onToggle)
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            this.menu(activeSpace);
          })
          .child(div().absolute().left(0).top(0).bottom(0).w(2).bg(t.accent))
          .child(letterMark(activeSpace.name, activeFill, 14, 8.5))
          .child(
            div()
              .min_w(0)
              .flex_1()
              .truncate()
              .font_family(displayFont())
              .text_size(11.5)
              .font_weight(700)
              .text_color(pal.ink)
              .child(activeName || "~"),
          )
          .when(Boolean(activeSub), (el) =>
            el.child(
              div()
                .flex_none()
                .max_w(58)
                .truncate()
                .font_family(monoFont())
                .text_size(8.5)
                .text_color(activeRow.g ? pal.cool : t.dim)
                .child(activeSub),
            ),
          )
          .child(
            div()
              .flex_none()
              .font_family(monoFont())
              .text_size(8.5)
              .text_color(t.muted)
              .child("▾"),
          ),
      )
      // Right: Micro-Pips for instant 1-click switching to other spaces
      .children(
        visiblePips.map(({ row, slotNum }) => {
          const sw = row.w;
          const pipDotCol =
            sw.status === "blocked"
              ? t.blocked
              : sw.status === "working"
                ? t.working
                : sw.status === "done"
                  ? t.ansi2
                  : null;
          const pipFill = markFill(t, colors[sw.id]);
          const shortCode = String(slotNum).padStart(2, "0");
          const tabCnt = Array.isArray(sw.tabs) ? sw.tabs.length : 0;
          const tip = [
            `${shortCode} · ${sw.name}`,
            row.g?.branch || null,
            tabCnt > 0 ? `${tabCnt}T` : null,
            sw.status && sw.status !== "idle" ? sw.status.toUpperCase() : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return h_flex()
            .id(`deck-space-pip-${sw.id}`)
            .relative()
            .h(26)
            .min_w(24)
            .px(5)
            .gap(3)
            .flex_none()
            .items_center()
            .justify_center()
            .bg(withAlpha(t.surface, "66"))
            .border_1()
            .border_color(pipDotCol ? withAlpha(pipDotCol, "55") : pal.hairlineSoft)
            .hover((s) =>
              s
                .bg(withAlpha(t.surface, "d0"))
                .border_color(pipFill)
                .text_color(pal.ink),
            )
            .cursor_pointer()
            .tooltip(tip)
            .on_mouse_down("left", stop)
            .on_click(() => run("space.select", { id: sw.id }))
            .on_mouse_down("right", (_e, cx) => {
              cx.stop_propagation();
              this.menu(sw);
            })
            .child(
              div()
                .font_family(monoFont())
                .text_size(9)
                .font_semibold()
                .text_color(pipDotCol ? pal.ink : t.muted)
                .child(shortCode),
            )
            .when(Boolean(pipDotCol), (el) =>
              el.child(div().size(4).rounded_full().flex_none().bg(pipDotCol)),
            );
        }),
      )
      .when(hiddenPipCount > 0, (el) =>
        el.child(
          h_flex()
            .id("deck-space-pip-more")
            .h(26)
            .px(4.5)
            .flex_none()
            .items_center()
            .justify_center()
            .bg(withAlpha(t.surface, "55"))
            .border_1()
            .border_color(pal.hairlineSoft)
            .font_family(monoFont())
            .text_size(8.5)
            .text_color(t.muted)
            .hover((s) => s.bg(withAlpha(t.surface, "cc")).text_color(pal.ink))
            .cursor_pointer()
            .tooltip(`Show +${hiddenPipCount} more spaces`)
            .on_mouse_down("left", stop)
            .on_click(onToggle)
            .child(`+${hiddenPipCount}`),
        ),
      )
      .child(
        h_flex()
          .id("deck-space-pip-new")
          .h(26)
          .w(22)
          .flex_none()
          .items_center()
          .justify_center()
          .bg(withAlpha(t.surface, "48"))
          .border_1()
          .border_color(pal.hairlineSoft)
          .text_color(t.muted)
          .hover((s) =>
            s
              .bg(withAlpha(t.surface, "cc"))
              .border_color(pal.hairline)
              .text_color(pal.ink),
          )
          .cursor_pointer()
          .tooltip("New space")
          .on_mouse_down("left", stop)
          .on_click(() => run("space.new"))
          .child(deckIcon("plus", 10)),
      );
  }
}

export function renderSpacesSectionHeader({ count, narrow, t }) {
  const pal = deckPalette(t);
  const stop = (_e, cx) => cx.stop_propagation();
  if (narrow) {
    return h_flex()
      .h(28)
      .flex_none()
      .items_center()
      .justify_center()
      .child(
        h_flex()
          .id("deck-new-space-rail")
          .size(24)
          .items_center()
          .justify_center()
          .bg(withAlpha(t.surface, "66"))
          .border_1()
          .border_color(pal.hairlineSoft)
          .text_color(t.muted)
          .hover((s) =>
            s
              .bg(withAlpha(t.surface, "d0"))
              .border_color(pal.hairline)
              .text_color(pal.ink),
          )
          .cursor_pointer()
          .tooltip("New space")
          .on_mouse_down("left", stop)
          .on_click(() => run("space.new"))
          .child(deckIcon("plus", 13)),
      );
  }

  return h_flex()
    .relative()
    .h(26)
    .flex_none()
    .px(8)
    .gap(6)
    .items_center()
    .child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(9.5)
        .font_semibold()
        .text_color(pal.steel)
        .child("00"),
    )
    .child(
      div()
        .flex_none()
        .font_family(displayFont())
        .text_size(10)
        .font_bold()
        .text_color(pal.ink)
        .child("SPACES"),
    )
    .when(count > 0, (el) =>
      el.child(
        div()
          .flex_none()
          .font_family(monoFont())
          .text_size(9)
          .text_color(t.dim)
          .child(String(count)),
      ),
    )
    .child(div().flex_1().h(1).mx(2).bg(pal.hairlineSoft))
    .child(
      h_flex()
        .id("deck-new-space")
        .h(18)
        .px(6)
        .gap(3)
        .flex_none()
        .items_center()
        .justify_center()
        .bg(withAlpha(t.surface, "55"))
        .border_1()
        .border_color(pal.hairlineSoft)
        .font_family(monoFont())
        .text_size(9)
        .font_semibold()
        .text_color(t.muted)
        .hover((s) =>
          s
            .bg(withAlpha(t.surface, "cc"))
            .border_color(pal.hairline)
            .text_color(pal.ink),
        )
        .cursor_pointer()
        .tooltip("New space")
        .on_mouse_down("left", stop)
        .on_click(() => run("space.new"))
        .child(deckIcon("plus", 10))
        .child("NEW"),
    );
}

// ── Cyber-avionics Popup Menu (Space context menu + Machine switcher) ──────

function machinesFromSpaces() {
  const result = new Map([[null, null]]);
  for (const space of spaces()) {
    const name = space.machine ?? null;
    if (!result.get(name) || space.active) result.set(name, space);
  }
  return result;
}

export class DeckSidebarMenu {
  constructor(options, cx) {
    this.options = options;
    this.at = 0;
    this.colors = false;
    this.colorAt = -1;
    this.focus = cx.focus_handle();
    this.focus.focus();

    if (options.modal !== "space-menu") {
      this.scroll = ScrollHandle.new();
      cx.spawn(async (cx) => {
        try {
          this.coreMachines = await coreMachines();
          cx.notify();
        } catch {}
      });
      return;
    }

    const space = spaces().find((s) => s.id === options.space);
    const cwd = space && place(space, panes());
    if (!cwd) return;
    cx.spawn(async (cx) => {
      try {
        const on = space.machine;
        const [top, common] = await Promise.all([
          exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], {
            cwd,
            on,
          }),
          exec(
            "git",
            ["rev-parse", "--path-format=absolute", "--git-common-dir"],
            { cwd, on },
          ),
        ]);
        if (top.code === 0 && common.code === 0) {
          this.git =
            common.stdout.replace(/\n$/, "") ===
            `${top.stdout.replace(/\n$/, "")}/.git`
              ? "main"
              : "linked";
          cx.notify();
        }
      } catch {}
    });
  }

  machinesItems() {
    const close = () => closeOverlay(props().overlay);
    const active = spaces().find((s) => s.active)?.machine ?? null;
    const next = machinesFromSpaces();
    const names = new Set(
      [...machines(), ...(this.coreMachines ?? [])]
        .map((m) => m.name)
        .filter(Boolean),
    );
    for (const remote of [...names].sort()) {
      if (!next.has(remote)) next.set(remote, null);
    }
    return [
      ...[...next].map(([name, space]) => ({
        label: name ? name.toUpperCase() : "LOCAL // THIS COMPUTER",
        icon: name ? "server" : "monitor",
        checked: name === active,
        action: () => {
          close();
          if (space) run("space.select", { id: space.id });
          else run("space.new", { machine: name ?? "" });
        },
      })),
      {
        label: "Add machine",
        icon: "plus",
        separated: true,
        action: () => {
          close();
          run("mod.open", { name: "machine-add" });
        },
      },
      {
        label: "Manage machines",
        icon: "settings",
        action: () => {
          close();
          run("app.settings", { section: "machines" });
        },
      },
    ];
  }

  spaceItems() {
    const { space: id } = this.options;
    const mac = window()?.platform === "macos";
    const command = (label, iconName, name) => ({
      label,
      icon: iconName,
      hint: formatShortcut(
        keys().find(
          (b) =>
            b.section === "global" &&
            (b.action === name || b.action === `${name}:${id}`),
        )?.keys,
        mac,
      ),
      action: () => {
        closeOverlay(props().overlay);
        run(name, { id });
      },
    });
    const worktree = (label, action) => ({
      label,
      icon: "git-branch",
      action: () => {
        closeOverlay(props().overlay);
        openOverlay({
          mod: "worktree",
          kind: "dialog",
          ...(action === "open"
            ? { width: 560, height: 480 }
            : { width: 440, height: 260 }),
          props: { space: id, action },
        });
      },
    });
    return [
      command("Rename", "square-pen", "space.rename"),
      ...(this.git
        ? [
            worktree("New worktree", "new"),
            worktree("Open worktree", "open"),
          ]
        : []),
      ...(this.git === "linked" ? [worktree("Remove worktree", "remove")] : []),
      {
        label: "Color",
        icon: "circle-check",
        action: () => {
          this.colors = !this.colors;
          this.colorAt = -1;
        },
      },
      { ...command("Close", "x", "space.close"), separated: true, danger: true },
    ];
  }

  chooseColor(token) {
    const id = this.options.space;
    if (spaces().some((s) => s.id === id)) {
      setShared("space.colors", {
        ...(shared("space.colors") ?? {}),
        [id]: token,
      });
    }
    closeOverlay(props().overlay);
  }

  render(t) {
    const pal = deckPalette(t);
    const isSpace = this.options.modal === "space-menu";
    const menu = isSpace ? this.spaceItems() : this.machinesItems();
    const selected = shared("space.colors")?.[this.options.space] ?? DEFAULT_COLOR;

    return v_flex()
      .id("deck-sidebar-menu")
      .relative()
      .track_focus(this.focus)
      .w_full()
      .min_h(0)
      .p(6)
      .gap(2)
      .bg(t.popover)
      .border_1()
      .border_color(withAlpha(t.border, "cc"))
      .text_color(t.foreground)
      .font_family(monoFont())
      .text_size(11)
      .overflow_hidden()
      .child(div().absolute().top(0).left(0).right(0).h(1).bg(withAlpha(t.accent, "88")))
      .child(
        h_flex()
          .relative()
          .h(20)
          .px(6)
          .mb(2)
          .items_center()
          .justify_between()
          .border_b(1)
          .border_color(pal.hairline)
          .child(
            div()
              .text_size(9)
              .font_bold()
              .text_color(pal.steel)
              .child(isSpace ? "SPACE // ACTIONS" : "HOST // MACHINES"),
          ),
      )
      .when(Boolean(this.scroll) && menu.length > 8, (el) =>
        el
          .h(280)
          .overflow_y_scrollbar()
          .mode("hover")
          .track_scroll(this.scroll),
      )
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          if (this.colors) {
            this.colors = false;
            this.colorAt = -1;
          } else {
            closeOverlay(props().overlay);
          }
        } else if (e.key === "up" || e.key === "down") {
          this.colorAt = -1;
          this.at =
            (this.at + (e.key === "down" ? 1 : menu.length - 1)) % menu.length;
          this.scroll?.scroll_to_item(this.at);
        } else if (this.colors && (e.key === "left" || e.key === "right")) {
          const count = PALETTE.length;
          this.colorAt =
            this.colorAt < 0
              ? e.key === "right"
                ? 0
                : count - 1
              : (this.colorAt + (e.key === "right" ? 1 : count - 1)) % count;
        } else if (e.key === "enter") {
          if (this.colors && this.colorAt >= 0) {
            this.chooseColor(PALETTE[this.colorAt][0]);
          } else {
            menu[this.at]?.action();
          }
        } else {
          return;
        }
        cx.stop_propagation();
        cx.notify();
      })
      .children(
        menu.flatMap((item, i) => {
          const color = item.label === "Color";
          const focused = i === this.at;
          const row = h_flex()
            .id(`deck-menu-item-${i}`)
            .relative()
            .h(28)
            .px(8)
            .gap(8)
            .items_center()
            .flex_none()
            .text_color(item.danger ? t.ansi1 : t.foreground)
            .when(focused, (el) =>
              el
                .bg(item.danger ? withAlpha(t.ansi1, "24") : withAlpha(t.accent, "24"))
                .border_l(2)
                .border_color(item.danger ? t.ansi1 : t.accent),
            )
            .hover((s) =>
              s.bg(item.danger ? withAlpha(t.ansi1, "20") : withAlpha(t.raised, "cc")),
            )
            .cursor_pointer()
            .on_click((_e, cx) => {
              this.at = i;
              item.action();
              cx.notify();
            })
            .child(
              deckIcon(item.icon, 13).text_color(
                item.danger ? t.ansi1 : focused ? t.accent : t.muted,
              ),
            )
            .child(div().flex_1().truncate().child(item.label))
            .when(Boolean(item.hint), (el) =>
              el.child(
                div()
                  .flex_none()
                  .text_size(9.5)
                  .text_color(t.dim)
                  .child(item.hint),
              ),
            )
            .when(item.checked, (el) =>
              el.child(deckIcon("check", 12).text_color(t.accent)),
            )
            .when(color, (el) =>
              el.child(
                deckIcon(`chevron-${this.colors ? "down" : "right"}`, 10).text_color(
                  t.dim,
                ),
              ),
            );
          if (item.separated) {
            return [
              v_flex()
                .relative()
                .flex_none()
                .child(div().mx(4).my(3).h(1).bg(withAlpha(t.border, "aa")))
                .child(row),
            ];
          }
          if (!color || !this.colors) return [row];
          return [
            row,
            h_flex()
              .relative()
              .h(30)
              .px(6)
              .gap(4)
              .items_center()
              .children(
                PALETTE.map(([token, name], j) =>
                  h_flex()
                    .id(`deck-swatch-${token}`)
                    .size(26)
                    .items_center()
                    .justify_center()
                    .tooltip(name)
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover))
                    .when(j === this.colorAt, (el) =>
                      el.border_1().border_color(t.accent),
                    )
                    .on_click(() => this.chooseColor(token))
                    .child(
                      h_flex()
                        .size(16)
                        .items_center()
                        .justify_center()
                        .bg(markFill(t, token))
                        .when(token === selected, (el) =>
                          el.child(deckIcon("check", 11).text_color(t.chrome)),
                        ),
                    ),
                ),
              ),
          ];
        }),
      );
  }
}
