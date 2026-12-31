// MONOLITH v2 Spaces panel & context menus for pi-deck.
// Preserves full Herdr workspace space capabilities (git repo/worktree discovery
// & switching, ahead/behind tracking, multi-machine support, drag-to-reorder,
// color marks, and rail mode) as a Hardware Sequencer Keycap Strip with
// right-outboard HoverCard Optical Lenses.

import { div, PathBuilder } from "gpui-kit";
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
  MONOLITH_SURFACE,
  withAlpha,
  monoFont,
  deckPalette,
  deckIcon,
  luminanceHex,
  formatShortcut,
  renderGradientOverlay,
} from "./chrome_primitives.js";
import {
  renderKeycap,
  renderOpticalLensShell,
  renderLensActionButton,
  wrapLazyHoverLens,
} from "./lens_primitives.js";
import { renderSectorCartridgeShell } from "./mecha_shapes.js";
import { motionPolicy, standbyBreathSpec } from "./deck_model.js";

const canPaint = typeof PathBuilder?.stroke === "function";
const _spacesHeaderHoverState = { activeId: null };

const RAIL_CELL = 32;
const FALLBACK = 60000;
const AT_ONCE = 6;
const KEYCAP_H = 30;
const NEW_KEYCAP_W = 26;

const base = (path) => String(path || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "";
const normPath = (p) => {
  const s = String(p || "").replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[a-zA-Z]:\//.test(s) ? s.toLowerCase() : s;
};
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare"
    ? base(common.slice(0, -own.length - 1))
    : own.replace(/\.git$/, "");
};

function parseWorktreesPorcelain(stdout) {
  const blocks = String(stdout || "")
    .trim()
    .split(/\n\s*\n/)
    .filter(Boolean);
  const out = [];
  for (const block of blocks) {
    let wtPath = null;
    let branch = null;
    let bare = false;
    let detached = false;
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("worktree ")) wtPath = line.slice(9).trim();
      else if (line.startsWith("branch ")) {
        branch = line.slice(7).trim().replace(/^refs\/heads\//, "");
      } else if (line === "bare") bare = true;
      else if (line === "detached") detached = true;
    }
    if (wtPath && !bare) {
      out.push({
        path: wtPath,
        branch: branch || (detached ? "(detached)" : base(wtPath)),
        detached,
      });
    }
  }
  return out;
}

function sequencerPerRow(count) {
  if (count <= 4) return Math.max(1, count);
  return count <= 6 ? 3 : 4;
}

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

function spaceActivity(w, ps) {
  const tabIds = new Set((w.tabs ?? []).map((tab) => tab.id));
  let hasBlocked = w.status === "blocked";
  let hasWorking = w.status === "working";
  let hasDone = w.status === "done";
  for (const p of ps) {
    if (!tabIds.has(p.tab)) continue;
    if (p.status === "blocked") hasBlocked = true;
    else if (p.status === "working") hasWorking = true;
    else if (p.status === "done") hasDone = true;
  }
  if (hasBlocked) return "blocked";
  if (hasWorking) return "working";
  if (hasDone) return "done";
  return "idle";
}

function ledColor(t, activity) {
  if (activity === "blocked") return "#c95956";
  if (activity === "working") return t.working || "#e08b58";
  if (activity === "done") return "#84aca0";
  return null;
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

const STRONG_PALETTE = {
  ansi6: "#84aca0",
  ansi3: "#e08b58",
  ansi4: "#9499a3",
  ansi5: "#b8847a",
  ansi2: "#84aca0",
  ansi1: "#c95956",
};

const lettersOn = () => layoutOptions().space_marks === "letter";

const colorFill = (t, color) =>
  typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
    ? color
    : t[color ?? DEFAULT_COLOR] ?? t[DEFAULT_COLOR];

export const markFill = (t, color) =>
  (lettersOn() && STRONG_PALETTE[color ?? DEFAULT_COLOR]) || colorFill(t, color);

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

function stopProp(_e, cx) {
  cx?.stop_propagation?.();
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
    this.lensHoveredId = null;
    this.lastLensId = null;
    this.hoveredNewSlot = null;
    this._activeSpaceLensId = null;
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
    this.gitTimer = cx.timer.every(1000, (cx) => {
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
      let worktrees = [];
      try {
        const wtRes = await exec("git", ["worktree", "list", "--porcelain"], {
          cwd,
          on,
        });
        if (wtRes.code === 0 && wtRes.stdout) {
          worktrees = parseWorktreesPorcelain(wtRes.stdout);
        }
      } catch {}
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
        top,
        repo: JSON.stringify([on, repo]),
        linked: repo !== `${top}/.git`,
        worktrees,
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

  collectWorktrees(w, g, sp, ps) {
    if (!g) return [];
    const machine = w.machine ?? null;
    const byPath = new Map();
    for (const s of sp) {
      if ((s.machine ?? null) !== machine) continue;
      const cwd = place(s, ps);
      if (cwd) byPath.set(normPath(cwd), s);
    }
    const currentTop = normPath(g.top || place(w, ps) || w.folder || "");
    const items = [];
    const seen = new Set();

    if (Array.isArray(g.worktrees) && g.worktrees.length > 1) {
      for (const wt of g.worktrees) {
        const np = normPath(wt.path);
        if (seen.has(np)) continue;
        seen.add(np);
        const matchedSpace = byPath.get(np) ?? null;
        items.push({
          label: wt.branch || base(wt.path),
          path: wt.path,
          isCurrent: np === currentTop,
          space: matchedSpace,
        });
      }
    } else {
      // Fall back to open sibling spaces sharing the same git repo
      for (const s of sp) {
        if ((s.machine ?? null) !== machine) continue;
        const loc = JSON.stringify([machine, place(s, ps)]);
        const sg = this.git[loc];
        if (!sg || sg.repo !== g.repo) continue;
        const np = normPath(sg.top || place(s, ps));
        if (seen.has(np)) continue;
        seen.add(np);
        items.push({
          label: sg.branch || s.name,
          path: sg.top || place(s, ps),
          isCurrent: s.id === w.id,
          space: s,
        });
      }
    }
    return items.length > 1 ? items : [];
  }

  buildSpaceLens({ w, g, t, pal, fill, activity, sp, ps, tabCount, rawPath }) {
    const hostTag = w.machine ? w.machine.toUpperCase() : "LOCAL";
    const statusTag =
      activity !== "idle" ? activity.toUpperCase() : w.active ? "ACTIVE" : "SPACE";
    const eyebrow = `${hostTag} // ${statusTag}`;
    const badge = tabCount > 0 ? `${tabCount}T` : w.active ? "ON" : null;
    const showDetails =
      this._activeSpaceLensId === `deck-space-lens-${w.id}` ||
      this._activeSpaceLensId === `deck-space-rail-lens-${w.id}` ||
      this.hoveredId === w.id ||
      this.lensHoveredId === w.id ||
      this.lastLensId === w.id;
    const worktrees = showDetails ? this.collectWorktrees(w, g, sp, ps) : [];
    const tabsList = showDetails && Array.isArray(w.tabs) ? w.tabs : [];

    const body = [];

    // 1. Full folder path
    if (rawPath) {
      body.push(
        h_flex()
          .w_full()
          .items_center()
          .gap(5)
          .child(deckIcon("folder", 10.5).text_color(t.dim))
          .child(
            div()
              .min_w(0)
              .flex_1()
              .truncate()
              .font_family(monoFont())
              .text_size(9)
              .text_color(t.muted)
              .child(rawPath),
          ),
      );
    }

    // 2. Git branch & ahead/behind row
    if (g) {
      body.push(
        h_flex()
          .w_full()
          .items_center()
          .justify_between()
          .gap(6)
          .px(6)
          .py(4)
          .bg(MONOLITH_SURFACE.glassBg)
          .border_1()
          .border_color(MONOLITH_SURFACE.glassBorder)
          .child(
            h_flex()
              .min_w(0)
              .flex_1()
              .items_center()
              .gap(5)
              .child(deckIcon("branch", 10.5).text_color(pal.cool))
              .child(
                div()
                  .min_w(0)
                  .truncate()
                  .font_family(monoFont())
                  .text_size(9.5)
                  .font_bold()
                  .text_color(pal.cool)
                  .child(g.branch || g.name || "git"),
              ),
          )
          .child(
            h_flex()
              .flex_none()
              .items_center()
              .gap(4)
              .font_family(monoFont())
              .text_size(9)
              .font_bold()
              .when(g.ahead > 0, (el) =>
                el.child(div().text_color("#84aca0").child(`↑${g.ahead}`)),
              )
              .when(g.behind > 0, (el) =>
                el.child(div().text_color(t.working || "#e08b58").child(`↓${g.behind}`)),
              )
              .when(g.ahead === 0 && g.behind === 0, (el) =>
                el.child(div().text_color(t.dim).child("SYNC")),
              ),
          ),
      );
    }

    // 3. Interactive sibling Worktrees list
    if (worktrees.length > 0) {
      body.push(
        v_flex()
          .w_full()
          .gap(2.5)
          .child(
            h_flex()
              .w_full()
              .items_center()
              .justify_between()
              .child(
                div()
                  .font_family(monoFont())
                  .text_size(8)
                  .font_bold()
                  .text_color(t.dim)
                  .child("WORKTREES"),
              )
              .child(
                div()
                  .font_family(monoFont())
                  .text_size(8)
                  .text_color(t.dim)
                  .child(String(worktrees.length)),
              ),
          )
          .children(
            worktrees.slice(0, 6).map((wt, idx) =>
              h_flex()
                .id(`deck-wt-row-${w.id}-${idx}`)
                .w_full()
                .h(21)
                .px(6)
                .gap(5)
                .items_center()
                .justify_between()
                .bg(wt.isCurrent ? "#ffffff0b" : MONOLITH_SURFACE.glassBg)
                .border_l(2)
                .border_color(
                  wt.isCurrent
                    ? fill
                    : wt.space
                      ? withAlpha(pal.cool, "77")
                      : "#ffffff14",
                )
                .hover((s) => s.bg("#121217"))
                .cursor_pointer()
                .on_mouse_down("left", stopProp)
                .on_click((_e, cx) => {
                  cx?.stop_propagation?.();
                  if (wt.space) {
                    run("space.select", { id: wt.space.id });
                  } else {
                    openOverlay({
                      mod: "worktree",
                      kind: "dialog",
                      width: 560,
                      height: 480,
                      props: { space: w.id, action: "open" },
                    });
                  }
                })
                .child(
                  h_flex()
                    .min_w(0)
                    .flex_1()
                    .items_center()
                    .gap(4.5)
                    .child(
                      deckIcon("git-branch", 9.5).text_color(
                        wt.isCurrent ? fill : pal.cool,
                      ),
                    )
                    .child(
                      div()
                        .min_w(0)
                        .truncate()
                        .font_family(monoFont())
                        .text_size(9)
                        .font_weight(wt.isCurrent ? 700 : 500)
                        .text_color(wt.isCurrent ? pal.ink : t.foreground)
                        .child(wt.label),
                    ),
                )
                .child(
                  div()
                    .flex_none()
                    .font_family(monoFont())
                    .text_size(8)
                    .text_color(
                      wt.isCurrent ? fill : wt.space ? t.muted : t.dim,
                    )
                    .child(wt.isCurrent ? "NOW" : wt.space ? "GO" : "OPEN"),
                ),
            ),
          ),
      );
    }

    // 4. Compact Tabs summary (clickable to jump straight to tab)
    if (tabsList.length > 0) {
      body.push(
        v_flex()
          .w_full()
          .gap(2)
          .child(
            div()
              .font_family(monoFont())
              .text_size(8)
              .font_bold()
              .text_color(t.dim)
              .child(`TABS (${tabsList.length})`),
          )
          .children(
            tabsList.slice(0, 4).map((tab, idx) => {
              const tabDot = ledColor(t, tab.status);
              const tabTitle = tab.name || `Tab ${idx + 1}`;
              return h_flex()
                .id(`deck-space-lens-tab-${w.id}-${tab.id}`)
                .w_full()
                .h(19)
                .px(5)
                .gap(5)
                .items_center()
                .justify_between()
                .bg(tab.active ? "#ffffff09" : "#00000000")
                .hover((s) => s.bg("#121217"))
                .cursor_pointer()
                .on_mouse_down("left", stopProp)
                .on_click((_e, cx) => {
                  cx?.stop_propagation?.();
                  if (!w.active) run("space.select", { id: w.id });
                  run("tab.select", { id: tab.id });
                })
                .child(
                  h_flex()
                    .min_w(0)
                    .flex_1()
                    .items_center()
                    .gap(5)
                    .child(
                      div()
                        .size(3.5)
                        .flex_none()
                        .rounded_full()
                        .bg(tabDot || (tab.active ? fill : "#ffffff24")),
                    )
                    .child(
                      div()
                        .min_w(0)
                        .truncate()
                        .font_family(monoFont())
                        .text_size(9)
                        .text_color(tab.active ? pal.ink : t.muted)
                        .child(tabTitle),
                    ),
                )
                .when(Boolean(tab.active), (el) =>
                  el.child(
                    div()
                      .flex_none()
                      .font_family(monoFont())
                      .text_size(7.5)
                      .font_bold()
                      .text_color(fill)
                      .child("●"),
                  ),
                );
            }),
          ),
      );
    }

    const footer = [
      renderLensActionButton({
        id: `deck-space-lens-menu-${w.id}`,
        label: "MENU ⋯",
        t,
        pal,
        onClick: () => this.menu(w),
      }),
      renderLensActionButton({
        id: `deck-space-lens-newtab-${w.id}`,
        label: "+ NEW TAB",
        t,
        pal,
        onClick: () => {
          if (!w.active) run("space.select", { id: w.id });
          openOverlay({
            mod: "new-menu",
            kind: "popup",
            width: 250,
            height: 512,
          });
        },
      }),
    ];
    if (!w.active) {
      footer.push(
        renderLensActionButton({
          id: `deck-space-lens-switch-${w.id}`,
          label: "SWITCH",
          primary: true,
          accentCol: fill,
          t,
          pal,
          onClick: () => run("space.select", { id: w.id }),
        }),
      );
    }

    return renderOpticalLensShell({
      width: 300,
      accentCol: fill,
      eyebrow,
      title: w.name || "~",
      badge,
      body,
      footer,
      t,
      pal,
    })
      .id(`deck-space-lens-shell-${w.id}`)
      .on_hover((over, cx) => {
      const next = over
        ? w.id
        : this.lensHoveredId === w.id
          ? null
          : this.lensHoveredId;
      if (over) this.lastLensId = w.id;
      if (next !== this.lensHoveredId) {
        this.lensHoveredId = next;
        cx.notify();
      }
    });
  }

  tile({ w, i, g, tree }, t, fill, fromIndex, sp, slotNum = i + 1) {
    const pal = deckPalette(t);
    const ps = panes();
    const on = Boolean(w.active);
    const emoji = EMOJI.exec(w.name)?.[0];
    const displayName =
      emoji && !tree ? w.name.slice(emoji.length).trimStart() : w.name;
    const rawPath = (place(w, ps) || w.folder || "")
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");
    const tabCount = Array.isArray(w.tabs) ? w.tabs.length : 0;
    const activity = spaceActivity(w, ps);
    const dotCol = ledColor(t, activity);
    const activeAccent =
      activity === "blocked"
        ? "#c95956"
        : activity === "working"
          ? t.working || "#e08b58"
          : on
            ? t.accent || "#e35d3c"
            : activity === "done"
              ? "#84aca0"
              : "#5c606b";
    const hasAhead = Boolean(g && g.ahead > 0);
    const hasBehind = Boolean(g && g.behind > 0);
    const hasGitDelta = hasAhead || hasBehind;
    const isDragTarget =
      this.pressed !== null && this.over === w.id && this.pressed !== w.id;
    const isHovered = this.hoveredId === w.id;
    const slotLabel = `S${String(slotNum).padStart(2, "0")}`;

    const cartridge = h_flex()
      .id(`deck-space-${w.id}`)
      .relative()
      .w_full()
      .h(KEYCAP_H)
      .pl(8)
      .pr(7)
      .gap(3.5)
      .items_center()
      .justify_center()
      .overflow_hidden()
      .cursor_pointer()
      .child(
        (() => {
          const mp = this._frameMp ?? motionPolicy(shared("pi-deck.motion"));
          return renderSectorCartridgeShell({
            cutX: 12,
            cutY: 32,
            fillFrom: "#040406",
            fillTo: "#040406",
            borderCol: on
              ? withAlpha(fill, isHovered ? "d8" : "94")
              : isHovered
                ? "#cbd5e1b0"
                : "#1e2028",
            spineCol: on ? fill : "#1e2028",
            active: on,
            busBreath: on ? standbyBreathSpec(mp, "spaceBus") : null,
            canPaint,
          });
        })(),
      )
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.45))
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
      .when(isDragTarget, (el) =>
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
      // Subtle sector index micro-badge inside top-left chamfer shoulder
      .child(
        div()
          .absolute()
          .top(1.5)
          .left(6)
          .font_family(monoFont())
          .text_size(6.5)
          .line_height(1)
          .text_color(on ? withAlpha(fill, "cc") : "#ffffff2c")
          .child(slotLabel),
      )
      // Minimal content inside cartridge: optional branch icon for linked worktree + concise space name
      .when(Boolean(tree), (el) =>
        el.child(
          deckIcon("branch", 8.5)
            .relative()
            .text_color(on ? pal.cool : t.dim),
        ),
      )
      .child(
        div()
          .relative()
          .min_w(0)
          .truncate()
          .font_family(monoFont())
          .text_size(10)
          .font_weight(on ? 700 : 500)
          .line_height(1)
          .text_color(on ? "#f4f1ea" : isHovered ? "#c8c5be" : "#6e6c67")
          .child(displayName || String(slotNum)),
      )
      // Dark Cockpit 3.5px LED cleanly inside top-right chamfered shoulder (unlit when idle)
      .when(Boolean(dotCol), (el) => {
        const mp = this._frameMp ?? motionPolicy(shared("pi-deck.motion"));
        return el.child(
          div()
            .absolute()
            .top(4)
            .right(9)
            .size(3.5)
            .rounded_full()
            .bg(dotCol)
            .when((activity === "working" || activity === "blocked") && mp.ambient, (led) =>
              led.loop("opacity", {
                from: 0.35,
                to: 1.0,
                period: activity === "blocked" ? 720 : 1100,
                easing: "ease-in-out",
              }),
            ),
        );
      })
      // Bottom git delta tooth notches seated cleanly above the 2px bottom bus bar
      .when(hasGitDelta, (el) =>
        el.child(
          h_flex()
            .absolute()
            .bottom(3)
            .left(8)
            .h(2)
            .gap(1)
            .when(hasAhead, (b) =>
              b.child(div().w(6).h(2).bg("#84aca0")),
            )
            .when(hasBehind, (b) =>
              b.child(div().w(6).h(2).bg(t.working || "#e08b58")),
            ),
        ),
      )
      // BLACK-PANEL // RIM & BLADE: zero interior wash, zero left spine
      .when(!on, (el) =>
        el.child(
          div()
            .absolute()
            .bottom(0)
            .left(0)
            .right(0)
            .h(1.5)
            .bg(
              activity === "working" || activity === "blocked"
                ? fill
                : "#262832",
            ),
        ),
      )
      .when(on, (el) =>
        el
          .child(div().absolute().bottom(0).left(0).right(0).h(2).bg(fill))
          .child(
            div()
              .absolute()
              .bottom(1)
              .left(6)
              .right(6)
              .h(1)
              .bg("#ffffff88"),
          ),
      );

    return div()
      .flex_1()
      .min_w(0)
      .child(
        wrapLazyHoverLens({
          owner: this,
          stateKey: "_activeSpaceLensId",
          id: `deck-space-lens-${w.id}`,
          anchor: "top_left",
          openDelay: 150,
          closeDelay: 420,
          trigger: cartridge,
          onHover: (over, cx) => {
            const next = over ? w.id : this.hoveredId === w.id ? null : this.hoveredId;
            if (over) this.lastLensId = w.id;
            if (next !== this.hoveredId) {
              this.hoveredId = next;
              cx.notify();
            }
          },
          buildContent: () =>
            this.buildSpaceLens({
              w,
              g,
              t,
              pal,
              fill,
              activity,
              sp,
              ps,
              tabCount,
              rawPath,
            }),
        }),
      );
  }

  compact(r, t, fill, sp) {
    const { w, g } = r;
    const pal = deckPalette(t);
    const ps = panes();
    const emoji = EMOJI.exec(w.name)?.[0];
    const activity = spaceActivity(w, ps);
    const dotCol = ledColor(t, activity);
    const rawPath = (place(w, ps) || w.folder || "")
      .replace(/\\/g, "/")
      .replace(/\/+$/, "");
    const tabCount = Array.isArray(w.tabs) ? w.tabs.length : 0;

    const railAccent =
      activity === "blocked"
        ? "#c95956"
        : activity === "working"
          ? t.working || "#e08b58"
          : w.active
            ? t.accent || "#e35d3c"
            : activity === "done"
              ? "#84aca0"
              : "#5c606b";
    const trigger = renderKeycap({
      id: `deck-space-rail-${w.id}`,
      active: w.active,
      accentCol: railAccent,
      height: 26,
      px: 0,
      gap: 0,
      onClick: () => run("space.select", { id: w.id }),
    })
      .w(RAIL_CELL)
      .justify_center()
      .bg("#040406")
      .border_1()
      .border_color(w.active ? "#e35d3ca8" : "#1e2028")
      .hover((h) =>
        h.bg("#040406").border_color(w.active ? "#e35d3ca8" : "#cbd5e1a8"),
      )
      .when(w.active, (el) =>
        el.child(div().absolute().top(0).bottom(0).left(0).w(2).bg(railAccent)),
      )
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.menu(w);
      })
      .child(
        div()
          .relative()
          .child(
            lettersOn()
              ? letterMark(w.name, fill, 17, 9.5)
              : emoji
                ? div().text_size(12).child(emoji)
                : div()
                    .size(8)
                    .bg(fill)
                    .opacity(w.active ? 1 : 0.72),
          ),
      )
      .when(Boolean(dotCol), (el) => {
        const mp = motionPolicy(shared("pi-deck.motion"));
        return el.child(
          div()
            .absolute()
            .top(3)
            .right(3)
            .size(3.5)
            .rounded_full()
            .bg(dotCol)
            .when(activity === "working" && mp.ambient, (led) =>
              led.loop("opacity", {
                from: 0.35,
                to: 1.0,
                period: 1100,
                easing: "ease-in-out",
              }),
            ),
        );
      });

    return railCell(
      wrapLazyHoverLens({
        owner: this,
        stateKey: "_activeSpaceLensId",
        id: `deck-space-rail-lens-${w.id}`,
        anchor: "top_left",
        openDelay: 140,
        closeDelay: 420,
        trigger,
        onHover: (over) => {
          if (over) this.lastLensId = w.id;
        },
        buildContent: () =>
          this.buildSpaceLens({
            w,
            g,
            t,
            pal,
            fill,
            activity,
            sp,
            ps,
            tabCount,
            rawPath,
          }),
      }),
    );
  }

  newSpaceKeycap(t, pal, machineName, passMachine) {
    const slotKey = machineName ?? "local";
    const isHovered = this.hoveredNewSlot === slotKey;
    const create = () =>
      passMachine
        ? run("space.new", { machine: machineName ?? "" })
        : run("space.new");

    const trigger = h_flex()
      .id(`deck-space-new-slot-${slotKey}`)
      .relative()
      .w(NEW_KEYCAP_W)
      .h(KEYCAP_H)
      .flex_none()
      .items_center()
      .justify_center()
      .overflow_hidden()
      .cursor_pointer()
      .child(
        renderSectorCartridgeShell({
          cutX: 28,
          cutY: 28,
          fillFrom: "#040406",
          fillTo: "#040406",
          borderCol: isHovered ? "#cbd5e1b0" : "#1e2028",
          spineCol: isHovered ? "#cbd5e1b0" : "#1e2028",
          active: false,
          canPaint,
        }),
      )
      .on_mouse_down("left", stopProp)
      .on_click((_e, cx) => {
        cx?.stop_propagation?.();
        create();
      })
      .child(
        deckIcon("plus", 11)
          .relative()
          .pl(2)
          .text_color(isHovered ? "#f4f1ea" : "#9499a3"),
      );

    return wrapLazyHoverLens({
      owner: this,
      stateKey: "_activeSpaceLensId",
      id: `deck-space-new-lens-${slotKey}`,
      anchor: "top_right",
      openDelay: 180,
      closeDelay: 180,
      trigger,
      onHover: (over, cx) => {
        const next = over
          ? slotKey
          : this.hoveredNewSlot === slotKey
            ? null
            : this.hoveredNewSlot;
        if (next !== this.hoveredNewSlot) {
          this.hoveredNewSlot = next;
          cx.notify();
        }
      },
      buildContent: () =>
        renderOpticalLensShell({
          width: 220,
          accentCol: t.accent,
          eyebrow: machineName ? `${machineName.toUpperCase()} // SPACE` : "LOCAL // SPACE",
          title: machineName ? `New space on ${machineName}` : "Create new space",
          t,
          pal,
          footer: [
            renderLensActionButton({
              id: `deck-space-new-lens-btn-${slotKey}`,
              label: "+ NEW SPACE",
              primary: true,
              accentCol: t.accent,
              t,
              pal,
              onClick: create,
            }),
          ],
        }),
    });
  }

  renderSequencerRows(list, t, colors, fromIndex, sp, machineName, passMachine) {
    const pal = deckPalette(t);
    const trailingPlus = this.newSpaceKeycap(t, pal, machineName, passMachine);

    if (list.length === 0) {
      return [
        h_flex()
          .w_full()
          .gap(3)
          .flex_none()
          .items_center()
          .child(trailingPlus),
      ];
    }

    const perRow = sequencerPerRow(list.length);
    const rowEls = [];
    for (let idx = 0; idx < list.length; idx += perRow) {
      const slice = list.slice(idx, idx + perRow);
      const isLast = idx + perRow >= list.length;
      let row = h_flex()
        .w_full()
        .gap(3)
        .flex_none()
        .items_center()
        .children(
          slice.map((item, offset) =>
            this.tile(
              item,
              t,
              markFill(t, colors[item.w.id]),
              fromIndex,
              sp,
              idx + offset + 1,
            ),
          ),
        );
      if (isLast) {
        row = row.child(trailingPlus);
      }
      rowEls.push(row);
    }
    return rowEls;
  }

  grouped(t, collapsed, sp, ms, colors) {
    const pal = deckPalette(t);
    const rows = this.ordered(sp, ms);
    const fromIndex =
      this.pressed === null ? -1 : sp.findIndex((s) => s.id === this.pressed);
    const drawCompact = (r) => this.compact(r, t, markFill(t, colors[r.w.id]), sp);
    const renderItems = (list, machineName, passMachine) => {
      if (collapsed) return list.map(drawCompact);
      return this.renderSequencerRows(
        list,
        t,
        colors,
        fromIndex,
        sp,
        machineName,
        passMachine,
      );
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
        .h(22)
        .flex_none()
        .px(collapsed ? 0 : 4)
        .items_center()
        .when(collapsed, (el) => el.justify_center())
        .font_family(monoFont())
        .text_size(9)
        .text_color(t.dim)
        .child(collapsed ? "…" : "SYNCING…");

    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      const activeIdx = rows.findIndex((r) => r.w.active);
      const perRow = sequencerPerRow(rows.length);
      this.activeAt =
        activeIdx < 0 ? -1 : collapsed ? activeIdx : Math.floor(activeIdx / perRow);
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
      const iconEl = deckIcon(m ? "server" : "monitor", 10);
      const dot = div()
        .size(4)
        .flex_none()
        .rounded_full()
        .bg(connected ? "#84aca0" : t.dim);

      const head = h_flex()
        .id(`deck-machine-${m ?? "local"}`)
        .h(collapsed ? 22 : 16)
        .flex_none()
        .px(collapsed ? 0 : 2)
        .gap(4)
        .items_center()
        .font_family(monoFont())
        .text_size(8.5)
        .text_color(t.dim)
        .when(collapsed, (el) => el.mt(3).w(RAIL_CELL).justify_center())
        .cursor_pointer()
        .hover((s) => s.text_color(pal.ink))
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
              .on_click((_e, cx) => {
                cx.stop_propagation();
                openOverlay({ mod: "machine-add", kind: "dialog", width: 560 });
              })
              .child("⚠"),
          ),
        )
        .when(collapsed, (el) =>
          el.child(
            div()
              .relative()
              .flex_none()
              .child(iconEl)
              .when(Boolean(m), (e) =>
                e.child(
                  div()
                    .absolute()
                    .right(-2)
                    .bottom(-2)
                    .size(4.5)
                    .rounded_full()
                    .bg(connected ? "#84aca0" : t.dim),
                ),
              ),
          ),
        )
        .when(!collapsed, (el) =>
          el
            .child(dot)
            .child(
              div()
                .flex_none()
                .font_bold()
                .text_color(connected ? t.muted : t.dim)
                .child((m ?? "LOCAL").toUpperCase()),
            )
            .child(div().flex_1().h(1).bg("#ffffff0c"))
            .when(!connected && !rebuilt && !login, (e) =>
              e.child(
                div()
                  .flex_none()
                  .text_size(8)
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
                      .max_w(110)
                      .truncate()
                      .child(repair?.error || "REBUILT"),
                  )
                  .child(
                    div()
                      .id(`deck-machine-connect-${m}`)
                      .text_color(repair?.error ? t.blocked : t.accent)
                      .hover((s) => s.text_color(t.foreground))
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
                  .px(3)
                  .hover((s) => s.text_color(pal.ink))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    run("space.new", { machine: m ?? "" });
                  })
                  .child("+"),
              ),
            )
            .child(deckIcon(`chevron-${folded ? "right" : "down"}`, 8.5)),
        );

      const headEl = collapsed
        ? wrapLazyHoverLens({
            owner: this,
            stateKey: "_activeSpaceLensId",
            id: `deck-machine-rail-lens-${m ?? "local"}`,
            anchor: "top_left",
            openDelay: 180,
            closeDelay: 180,
            trigger: head,
            buildContent: () =>
              renderOpticalLensShell({
                width: 240,
                accentCol: connected ? "#84aca0" : "#c95956",
                eyebrow: login ? "HOST // AUTH" : "HOST // MACHINE",
                title: m ? m.toUpperCase() : "LOCAL HOST",
                badge: connected ? "ON" : (machine?.state ?? "ASLEEP").toUpperCase(),
                t,
                pal,
                body: login
                  ? [
                      div()
                        .font_family(monoFont())
                        .text_size(9)
                        .text_color(t.blocked)
                        .child(login),
                    ]
                  : [],
                footer: login
                  ? [
                      renderLensActionButton({
                        id: `deck-machine-rail-settings-${m}`,
                        label: "SETTINGS",
                        primary: true,
                        accentCol: t.accent,
                        t,
                        pal,
                        onClick: () => run("app.settings", { section: "machines" }),
                      }),
                    ]
                  : [],
              }),
          })
        : head;

      const empty = collapsed
        ? railCell(
            wrapLazyHoverLens({
              owner: this,
              stateKey: "_activeSpaceLensId",
              id: `deck-machine-empty-lens-${m ?? "local"}`,
              anchor: "top_left",
              openDelay: 180,
              closeDelay: 180,
              trigger: renderKeycap({
                id: `deck-machine-new-${m ?? "local"}`,
                height: 22,
                px: 0,
                gap: 0,
                onClick: () => run("space.new", { machine: m ?? "" }),
                child: deckIcon("plus", 10).text_color(t.muted),
              })
                .w(24)
                .justify_center(),
              buildContent: () =>
                renderOpticalLensShell({
                  width: 210,
                  accentCol: t.accent,
                  eyebrow: "SPACE // NEW",
                  title: `New on ${m ?? "local"}`,
                  t,
                  pal,
                  footer: [
                    renderLensActionButton({
                      id: `deck-machine-empty-btn-${m ?? "local"}`,
                      label: "+ NEW SPACE",
                      primary: true,
                      accentCol: t.accent,
                      t,
                      pal,
                      onClick: () => run("space.new", { machine: m ?? "" }),
                    }),
                  ],
                }),
            }),
          )
        : h_flex()
            .w_full()
            .gap(3)
            .flex_none()
            .items_center()
            .child(this.newSpaceKeycap(t, pal, m, true));

      if (!collapsed && rebuilt) {
        before += 1;
        return [headEl];
      }
      const cell = collapsed ? railCell : (el) => el;
      const guidance =
        !collapsed && login
          ? [
              v_flex()
                .px(4)
                .pb(4)
                .gap(3)
                .flex_none()
                .font_family(monoFont())
                .child(
                  div()
                    .text_size(8.5)
                    .text_color(t.blocked)
                    .child("AUTH REQUIRED:"),
                )
                .child(
                  h_flex()
                    .gap(4)
                    .items_center()
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .truncate()
                        .text_size(8.5)
                        .text_color(t.muted)
                        .child(login),
                    )
                    .child(
                      renderKeycap({
                        id: `deck-machine-login-copy-${m}`,
                        height: 18,
                        px: 6,
                        gap: 0,
                        onClick: (_e, cx) => {
                          cx.stop_propagation();
                          cx.write_to_clipboard(login);
                          this.copiedLogin = login;
                          cx.notify();
                        },
                        child: div()
                          .font_family(monoFont())
                          .text_size(8.5)
                          .font_bold()
                          .text_color(pal.ink)
                          .child(this.copiedLogin === login ? "COPIED" : "COPY"),
                      }),
                    ),
                ),
            ]
          : [];
      const items = [
        cell(headEl),
        ...guidance,
        ...(folded
          ? []
          : mine.length
            ? renderItems(mine, m, true)
            : [loading(m) ? loadingRow(m) : empty]),
      ];
      const first = folded ? -1 : mine.findIndex((r) => r.w.active);
      const perRow = sequencerPerRow(mine.length);
      const firstRow =
        first < 0 ? -1 : collapsed ? first : Math.floor(first / perRow);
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

  renderSwitchboard(t, sp, _isExpanded, _onToggle) {
    this._frameMp = motionPolicy(shared("pi-deck.motion"));
    const pal = deckPalette(t);
    const ms = machines();
    const colors = this.ensureColors(sp, ms);
    const orderedRows = this.ordered(sp, ms);

    if (orderedRows.length === 0) {
      return h_flex()
        .id("deck-spaces-switchboard-empty")
        .w_full()
        .flex_none()
        .gap(3)
        .bg("#040406")
        .items_center()
        .child(this.newSpaceKeycap(t, pal, null, false));
    }

    const stripRows = this.grouped(t, false, sp, ms, colors);
    return v_flex()
      .id("deck-spaces-switchboard")
      .w_full()
      .flex_none()
      .gap(3)
      .bg("#040406")
      .children(stripRows);
  }
}

export function renderSpacesSectionHeader({ count: _count, narrow, t }) {
  const pal = deckPalette(t);
  if (narrow) {
    const railNew = renderKeycap({
      id: "deck-new-space-rail",
      height: 22,
      px: 0,
      gap: 0,
      onMouseDown: stopProp,
      onClick: () => run("space.new"),
      child: deckIcon("plus", 11).text_color(t.muted),
    })
      .w(24)
      .justify_center();

    return h_flex()
      .h(26)
      .flex_none()
      .items_center()
      .justify_center()
      .child(
        wrapLazyHoverLens({
          owner: _spacesHeaderHoverState,
          stateKey: "activeId",
          id: "deck-new-space-rail-lens",
          anchor: "top_left",
          openDelay: 180,
          closeDelay: 180,
          trigger: railNew,
          buildContent: () =>
            renderOpticalLensShell({
              width: 210,
              accentCol: t.accent,
              eyebrow: "SPACE // ACTION",
              title: "Create new space",
              t,
              pal,
              footer: [
                renderLensActionButton({
                  id: "deck-new-space-rail-lens-btn",
                  label: "+ NEW SPACE",
                  primary: true,
                  accentCol: t.accent,
                  t,
                  pal,
                  onClick: () => run("space.new"),
                }),
              ],
            }),
        }),
      );
  }

  // Sequencer Keycap Strip carries its own trailing [+] keycap — keep header invisible.
  return div().w_full().h(1).flex_none().bg("#ffffff0c");
}

// ── MONOLITH v2 Popup Menu (Space context menu + Machine switcher) ──────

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
      .bg(MONOLITH_SURFACE.lensBg)
      .border_1()
      .border_color(MONOLITH_SURFACE.lensBorder)
      .text_color(t.foreground)
      .font_family(monoFont())
      .text_size(11)
      .overflow_hidden()
      .child(div().absolute().top(0).left(0).right(0).h(1.5).bg(t.accent))
      .child(
        h_flex()
          .relative()
          .h(20)
          .px(6)
          .mb(2)
          .items_center()
          .justify_between()
          .border_b(1)
          .border_color("#ffffff14")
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
            .text_color(item.danger ? "#c95956" : t.foreground)
            .when(focused, (el) =>
              el
                .bg(item.danger ? withAlpha("#c95956", "24") : withAlpha(t.accent, "24"))
                .border_l(2)
                .border_color(item.danger ? "#c95956" : t.accent),
            )
            .hover((s) =>
              s.bg(item.danger ? withAlpha("#c95956", "20") : withAlpha(t.raised, "cc")),
            )
            .cursor_pointer()
            .on_click((_e, cx) => {
              this.at = i;
              item.action();
              cx.notify();
            })
            .child(
              deckIcon(item.icon, 13).text_color(
                item.danger ? "#c95956" : focused ? t.accent : t.muted,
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
                .child(div().mx(4).my(3).h(1).bg("#ffffff14"))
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
                PALETTE.map(([token], j) =>
                  h_flex()
                    .id(`deck-swatch-${token}`)
                    .size(26)
                    .items_center()
                    .justify_center()
                    .cursor_pointer()
                    .hover((s) => s.bg("#121217"))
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
