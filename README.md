# pi-deck

[![Tests](https://github.com/Los-Vic/pi-deck/actions/workflows/test.yml/badge.svg)](https://github.com/Los-Vic/pi-deck/actions/workflows/test.yml)

A sidebar cockpit mod for [Herdr](https://github.com/herdr-dev/herdr-app) paired with a lightweight telemetry bridge extension for [Pi](https://github.com/earendil-works/pi).

面向 **Herdr** 的侧栏驾驶舱 Mod，搭配 **Pi** 轻量级遥测桥接扩展使用：集中展示多会话状态、主/子会话上下文与总花费、子 agent 时间轴与实时详情、以及本次会话改动的统一 Diff。

<p align="center">
  <img src="assets/deck-sidebar.png" alt="pi-deck sidebar and Pi TUI cockpit" width="100%" />
</p>

---

## Features / 功能亮点

### English
- **Multi-Session AGENTS List**: Priority or grouped view with compact terminal ID badges (`t39`, `t40`), duplicate title cleanup, live child counts, pin-to-top, and status highlighting.
- **Panoramic Holo-Wave Bi-Wing Gyro Cockpit (`fcs_visor.js`)**:
  - Zoom-invariant GPUI chamfered polygon frames and numbered dashed bus headers (`AGENTS`, `COCKPIT`, `HARNESS`, `TOUCHED`).
  - Provider eyebrow, model ID, thinking badge, and `custom` model indicator when outside configured tiers; project folder basename, session name, telemetry freshness clock, and **stale detection** (warns when `working` stops updating for ≥60s).
  - **Centered 276° 3-Ring Isotropic Gyro Core + Twin Pitch-Ladder Bi-Wings `((  ◯  ))`** (`PathBuilder` + `paint_path`, LRU-cached geometry): bilinear scale (`0..50%` high-resolution travel + `50..100%` overdrive), **28 radial trapezoid armor power plates**, **12 concentric curved `TO CMP` depleting headroom fuel plates**, radial `CMP` compaction gate locking claw, white laser needle, and dominant centered `34px` readout (`Compaction Implosion` pulse during `session_compact`).
  - **5-Stratum Holographic Visor Backdrop & Real Dual-Wing Flight Recorders**: Smoked micro-hatch & etched concentric polar radar range arcs around a circular smoked-obsidian Optical Core Shield, flanked by **Left Wing `TX` real unmodulated `tok/s` history polyline** (`50% PK` datum + zero-overshoot hard-edge spikes + live peak) and **Right Wing `PH` real `phaseHistory` 3-rail digital logic analyzer pulse trace** (`THINK` low vermilion / `TOOL` mid sage / `STREAM` high amber / `BLOCKED` alert red, hover for exact phase sequence), **Left (`THRPT`) & Right (`CACHE`) Fighter-Jet Vertical Calibrated HUD Tapes** with live sliding altitude carets, **4 Subordinate Corner Viewfinder Brackets** (`BURN`, `CACHE`, `THRPT`, `TTFT`), and an embedded 2.5px **Tri-Color Turn Phase Spectrum** prism rim.
  - **Total Cost Roll-up (`Σ`) & Cross-Session Cost Ledger**: Sums the main session cost plus deduplicated subagent costs with a **Main vs Sub cost breakdown bar**; click the top-left `BURN` viewfinder bracket (or run `Pi Deck: Open Cost Ledger`) to open the persistent **Cost & Cache Ledger** (`TODAY` / `7D` / `30D` / `ALL` rollups, average cache hit %, project & tier/model share bars, and recent session history).
  - Chamfered fire-control **Tier switcher** (`/plan`, `/deep`, `/exec`, etc., including armed busy-turn queueing) and **Prompt Launch Bar** (auto-discovers global `~/.pi/agent/prompts/*.md` and trusted project `.pi/prompts/*.md` shortcuts for 1-click execution or argument/draft launch).
  - **Window-Level Notifications, Micro-Acoustics & Dynamic Title**: Edge-triggered Herdr notifications (with click-to-focus) when long turns (`≥20s`) finish in the background, `ask_user` prompts appear, or workers hit `blocked`/`error`/`timeout`, optional subtle sound cues (`pi-deck.sound`, off by default), plus live OS window title status (`[WORKING · 2W] <project> — Herdr`).
  - **Dark Cockpit, Closed-Loop Soft Control & Inline `ask_user`**: Cruise/engaged/alert dynamic contrast, direct `ABORT ◼` turn stop and worker `STEER` controls, inline `ask_user` decision cards with `FOCUS TO ANSWER ▸`, live fire-control acknowledgements (`ARMED` / `ENGAGED` / `REJECTED`), and busy-safe direct tier switching.
  - **Clean Exit vs Lock/Wake Resilience**: Clears cached cockpit state immediately when Pi exits back to a live shell (ignoring sticky `pane.app`/`program.key="pi"` and expiring zombie snapshots), while preserving bounded retries across lock/wake.
- **HARNESS Orchestration View**:
  - **Interactive `ROLES` Dispatch Bays**: Persistent role callsign bays (`DISPATCH ▸`) that open a tactical task composer with `SYNC` / `ASYNC` mode toggle and candidate touched-file context chips.
  - **Mini Gantt Timeline & Phase Spectrum**: Shows up to 6 recent worker runs aligned newest-first with the Settled list, short terminal labels, reused run markers (`*`), and per-lane phase spectrum segments (`thinking`, `tool_read`, `tool_write`, `tool_exec`, `streaming`, `blocked`).
  - Live worker cards with `R/W` / `R/O` badges, turn progress pips, mini context bar, live tool name/concurrency & `tok/s`, touched file count, and Focus / Peek / Kill (2-click confirm) actions.
  - Settled worker rows showing role badge, summary, file count, cost, duration, and **one-click purge** for settled read-only panes.
- **Live Worker Dossier Modal** (click any worker):
  - Auto-refreshes via `watchFolder` + 1s live timer.
  - **Structured header & live subagent flight strip**: identity & actions bar (with live **`ABORT ◼`** soft stop and inline **`STEER ▸`** prompt bar + closed-loop `ARMED` / `ENGAGED` ack badge) + 4 telemetry tiles (`MODEL`, `CONTEXT`, `TURNS`, `TIMING`) + live subagent `cockpit` strip (`PHASE`, `TOK/S`, `CACHE %`, concurrent `ACTIVE TOOLS`) and `ask_user` decision preview card.
  - **3 Tabs**: `Report` (Markdown + one-click `Copy` and **`Quote to Main`** to paste sanitized findings into the main Pi editor), `Task` (spec Markdown + Open Spec), and **`Files`** (master-detail list of files modified by that worker + virtualized `Net`/`Latest` diff viewer).
  - Keyboard shortcuts: `Esc` collapse steer / close, `1`/`2`/`3` switch tabs, `[`/`]` prev/next worker (`r` refresh, `l` ledger in sidebar).
- **TOUCHED Unified Ledger**:
  - Merges main session and subagent file edits with role attribution dots, multi-actor filter chips (`ALL` / `MAIN` / roles), one-click `@` path quote to main input, `×N` edit count chips, GitHub-style proportional diffstat bars, and inline/modal unified diff viewing.
- **Full-Window Cyber-Avionics Chrome (`part: "top" | "spaces" | "foot" | "tabs" | "pane"`)**:
  - Single-mod multi-part takeover for the entire Herdr window: sidebar command/search bar, `00 // SPACES` list (with Git worktree nesting, ahead/behind counts, multi-machine support, drag-to-reorder, and chamfered context menus), machine/settings footer, chamfered titlebar/tab strip (with overflow menu, panel switches, and window controls), and focused pane headers — all unified with a tiered carbon-weave micro-checkerboard backdrop and crisp 0px right-angle framing (zero `.rounded(...)` boxes; only circular status dots/rings use `.rounded_full()`).
- **Zero External Icon Dependencies**: All required SVG icons are bundled in `mod/pi-deck/icons/`.
- **Pi TUI 3.0 & `/hud` Tactical Overlay (`grays-vermilion` + `/cockpit-ui` + `/hud`)**:
  - Matching Pi 1.12 and Herdr dry-carbon & vermilion theme (`grays-vermilion`).
  - Truecolor OKLCH gradient 2-line tactical header (distinguishing `MAIN` vs `SUBAGENT POD`), calm stationary dark-carbon top editor datum rail, and live **bottom-left inverted phase plate + `0.1s` digital tactical chronometer** (`◆ THINKING · 0.4s`, `◆ EXEC · BASH · 1.8s`, `◆ STREAM · 118 t/s`) paired with a 6-column Braille `tok/s` sparkline.
  - Mirrored single-line avionics footer with dynamic `CMP` gate pin (`┃`) + **6-cell `TO CMP` depleting headroom fuel gauge** (`▰▰▰▰▱▱`), tactical tool-call headers (including proportional `+add/-del` diff ratio bars on `edit`/`write` and `EXIT` code badges on `bash`), and zero-token visual settlement cards for `session_compact` and multi-worker waves.
  - **Floating `/hud` Tactical Overlay**: Run `/hud` inside Pi to open a centered chamfered holographic MFD displaying full context/compaction fuel telemetry, active harness workers, recent touched files, `[1]/[2]/[3]` 1-key tier switching, and `[C]` manual compaction.
  - Runtime mode control via `/cockpit-ui [full|minimal|off|toggle]` (persisted to `~/.pi/agent/cockpit-ui.json`, enabled by default); header title syncs with `"pi-deck.title"` in `~/.config/herdr-app/shared.json`.

### 中文
- **AGENTS 多会话列表**：支持按优先级/按空间分组，显示短终端地址徽标（`t39` / `t40`）、清理冗余前缀、活跃子会话徽标、置顶与状态高亮。
- **COCKPIT 全息双翼陀螺仪座舱（`fcs_visor.js`）**：
  - 缩放无关的 GPUI 切角多边形边框与编号虚线总线标题（`AGENTS`、`COCKPIT`、`HARNESS`、`TOUCHED`）。
  - 展示 provider 眉标、模型 ID、thinking 档位、`custom` 模型徽标、项目目录、会话名、遥测新鲜度及 **stale 告警**（`working` 状态超过 60s 未更新自动提醒）。
  - **100% 中置 276° 三轨正圆陀螺仪 + 对称双翼俯仰护翼 `((  ◯  ))`**（基于 GPUI `PathBuilder` + `paint_path` 与 LRU 几何缓存）：支持双线性量程（`0..50%` 高精度主行程 + `50..100%` 超载区）、**28 片放射梯形动力装甲扇片**、**12 格同心弯弧 `TO CMP` 递减油量内环**、`CMP` 琥珀径向锁止卡爪、双层径向激光指针与 **34px 超重中心主读数**。
  - **五层全息光学分划与真实双翼飞行黑匣子**：烟熏微米斜纹、大半径同心极坐标雷达测距暗环与圆形黑曜石防穿透遮罩盘，左右两翼直读真实遥测——**左翼 `TX` 无调制硬边直线 `tok/s` 历史折线**（含 `50% PK` 基准线、零下冲尖峰与实时峰值）与 **右翼 `PH` 真实 `phaseHistory` 三轨数字逻辑分析仪阶梯脉冲图**（朱红低轨 `THINK` / 青绿中轨 `TOOL` / 琥珀高轨 `STREAM` / 告警红 `BLOCKED`，悬停可看最近阶段序列）；搭配桥接上下挂架的**左右战机垂直刻度立柱**（左立柱实时映射 `THRPT` 推力游标，右立柱实时映射 `CACHE` 命中游标）、**四角微缩取景器挂架**（`BURN` / `CACHE` / `THRPT` / `TTFT`）及底沿 2.5px **三色认知光谱棱镜条**。
  - **主/子总花费汇总（`Σ`）与跨会话成本账本（`Cost Ledger`）**：自动累加主会话与去重后的子会话花费，配合 **Main vs Sub 成本占比条**；点击左上角 `BURN` 取景器挂架（或命令面板 `Pi Deck: Open Cost Ledger`）即可打开跨会话成本与缓存账本（支持 `TODAY` / `7D` / `30D` / `ALL` 统计、平均缓存命中率、项目与档位/模型占比条及最近会话流水）。
  - 切角火控 **Tier 档位切换栏**（支持忙碌轮次预装排队）与 **Prompt 快捷发射条**（自动扫描全局 `~/.pi/agent/prompts/*.md` 与授信项目 `.pi/prompts/*.md`，支持无参一键触发与带参/草稿弹窗发射）。
  - **长耗时后台通知、微声学提示与动态窗口标题**：连续运行 `≥20s` 后台完成、主会话触发 `ask_user` 决策或子会话进入 `blocked`/`error`/`timeout` 时弹出可点击跳转的原生通知，支持可选微声学提示（`pi-deck.sound`，默认关闭），并实时同步系统窗口标题状态（如 `[WORKING · 2W] <project> — Herdr`）。
  - **Dark Cockpit 暗舱张力、闭环软控与内联 `ask_user`**：随巡航/工作/告警动态调节边框对比度；支持主/子会话软中断 `ABORT ◼`、子会话 `STEER` 纠偏、内联 `ask_user` 决策卡（含 `FOCUS TO ANSWER ▸`）、火控回执微徽标（`ARMED` / `ENGAGED` / `REJECTED`），以及忙碌态直发 Tier 切换。
  - **退出即清理与休眠/唤醒容错**：当 Pi 在终端中退出回到 shell 时立即清空缓存的驾驶舱状态（忽略残留的 `pane.app`/`program.key="pi"` 并过期僵尸快照），同时保留系统锁屏/唤醒时的瞬态重试保护。
- **HARNESS 编排视图**：
  - **常驻可交互 `ROLES` 派发舱位**：点击任意角色舱位（`DISPATCH ▸`）即可弹出轻量任务卡，支持 `SYNC` / `ASYNC` 模式切换与最近改动文件芯片勾选。
  - **迷你 Gantt 时间轴与相位微光谱**：展示最近 6 次 worker 运行，按最新在前与 Settled 列表一一对应，带短终端标、复用标记（`*`），以及按 `thinking`/`tool_read`/`tool_write`/`tool_exec`/`streaming`/`blocked` 着色的相位微光谱条。
  - 实时 worker 卡片包含 `R/W` / `R/O` 权限标、轮次进度点、迷你上下文条、实时工具名/并发数与 `tok/s`、改动文件数及 `Focus / Peek / Kill（二次确认）` 操作。
  - Settled 列表同时展示角色、摘要、改动文件数、花费、耗时，并支持 **一键清理已结束的只读子窗格**。
- **实时 Worker 二级窗口**（点击任意 worker）：
  - 基于 `watchFolder` + 1s 走表实时更新，内置请求序号防竞态。
  - **结构化头部与子会话实时遥测带**：身份与操作栏（支持运行态软中断 **`ABORT ◼`**、内联纠偏输入条 **`STEER ▸`** 及闭环回执徽标）+ 4 格指标卡（`MODEL` / `CONTEXT` / `TURNS` / `TIMING`）+ 子会话实时 `cockpit` 飞行遥测条与 `ask_user` 阻塞摘要卡。
  - **3 个标签页**：`Report`（Markdown + 一键复制 + **`Quote to Main` 一键回填主会话输入框**）、`Task`（任务全文 + 打开 Spec 文件）、**`Files`**（该子 agent 的改动文件清单 + 虚拟列表 `Net`/`Latest` Diff 视图）。
  - 快捷键：`Esc` 收起纠偏条/关闭、`1`/`2`/`3` 切标签、`[`/`]` 切换上/下一个 worker（侧栏主视图支持 `r` 刷新、`l` 打开账本）。
- **TOUCHED 统一改动账本**：
  - 自动合并主会话与子会话的文件改动，带角色归属色点、多角色归属筛选条（`ALL` / `MAIN` / 各角色）、一键 `@` 引用文件路径到主输入框、`×N` 编辑次数、比例 diffstat 条与内联/弹窗 Diff 浏览。
- **全窗口赛博航电 Chrome 接管（`part: "top" | "spaces" | "foot" | "tabs" | "pane"`）**：
  - 单 Mod 多 `part` 统一接管整个 Herdr 窗口：侧栏搜索/折叠顶栏、`00 // SPACES` 空间列表（完整保留 Git worktree 归组、ahead/behind、多机支持、拖拽排序与切角右键菜单）、底部机器/设置条、切角标题栏与标签页（含溢出菜单、右侧面板开关与窗口三键）、以及窗格标题栏；全界面覆盖分级碳纤维微棋盘底纹与硬朗 0px 直角边框（全 Mod 仅正圆指示灯/圆环保留 `.rounded_full()`）。
- **零外部图标依赖**：所需 SVG 图标已内置在 `mod/pi-deck/icons/`。
- **Pi TUI 3.0 与 `/hud` 战术平显浮窗（`grays-vermilion` + `/cockpit-ui` + `/hud`）**：
  - 干碳黑与博朗朱红双端统一暗色主题 `grays-vermilion`。
  - 真彩 OKLCH 渐变 2 行战术抬头铭牌（区分 `MAIN` 与 `SUBAGENT POD`）、100% 沉稳静止的暗碳编辑器顶边基准线，以及底边左侧**反白阶段铭牌 + `0.1s` 实时高精度战术数字秒表**（`◆ THINKING · 0.4s` / `◆ EXEC · BASH · 1.8s` / `◆ STREAM · 118 t/s`）与右侧 6 列盲文实时 `tok/s` 微波形。
  - 镜像对齐的单行航电 Footer（内置动态 `CMP` 门限卡针 `┃` + **6 格 `TO CMP` 递减油量槽** `▰▰▰▰▱▱`）、12 类高频工具调用头战术化（含 `edit`/`write` 增删比例条与 `bash` 非零退出码 `EXIT` 徽标），以及零 Token 开销的上下文压缩结算卡与子智能体波次结算卡。
  - **`/hud` 全息战术平显浮窗**：在 Pi 内输入 `/hud` 即可呼出居中悬浮的战术 MFD 面板，一览完整上下文/油量预算、活跃子智能体、改动文件清单，并支持 `[1]/[2]/[3]` 一键切档与 `[C]` 触发压缩。
  - 支持 `/cockpit-ui [full|minimal|off|toggle]` 实时切换档位并持久化到 `~/.pi/agent/cockpit-ui.json`（默认开启）；Header 标题自动同步 `~/.config/herdr-app/shared.json` 中的 `"pi-deck.title"`。

---

## Repository Structure / 目录结构

```text
pi-deck/
├── mod/pi-deck/                 # Herdr GPUI mod (main, fcs_visor, avionics_viz, deck_modals, chrome & icons/)
├── extension/pi-deck-bridge/    # Pi TUI 3.0, /hud overlay, telemetry & command bridge
├── themes/
│   ├── grays-vermilion.json       # Pi 1.12 dark theme (Matte Carbon & Vermilion)
│   └── herdr-grays-vermilion.json # Herdr app & terminal theme (Matte Carbon & Vermilion)
├── examples/
│   ├── pi-deck-layout.json      # Full-window Herdr layout (unified chrome + 0px corners)
│   ├── layout-snippet.json      # Minimal Herdr sidebar block snippet
│   └── harness.example.json     # Optional tiers/roles config template
├── tests/
│   ├── pi-deck.test.mjs         # Pure model unit tests
│   └── pi-deck-bridge.test.mjs  # Bridge & touched-store unit tests
├── scripts/
│   ├── install.sh               # macOS / Linux installer (--link for symlink)
│   └── install.ps1              # Windows PowerShell installer (-Link for symlink)
└── assets/
    └── deck-sidebar.png
```

---

## Installation / 安装步骤

### Prerequisites / 前置要求
- **Herdr** (`herdr-app`)
- **Pi** coding agent (`@earendil-works/pi-coding-agent`)
- Telemetry is exchanged via local JSON files under `~/.pi/agent/herdr-telemetry/` (no background server or port required).

### 1. Install Mod + Bridge Extension / 安装 Mod 与扩展

**macOS / Linux:**
```bash
git clone https://github.com/Los-Vic/pi-deck.git
cd pi-deck
bash scripts/install.sh          # copy mode
# or: bash scripts/install.sh --link   # symlink mode for development
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/Los-Vic/pi-deck.git
cd pi-deck
.\scripts\install.ps1            # copy mode
# or: .\scripts\install.ps1 -Link      # symlink mode for development
```

This installs:
- Mod → `~/.config/herdr-app/mods/pi-deck`
- Extension → `~/.pi/agent/extensions/pi-deck-bridge` (or `$PI_CODING_AGENT_DIR/extensions/pi-deck-bridge`)
- Pi Theme → `~/.pi/agent/themes/grays-vermilion.json` (enable with `"theme": "grays-vermilion"` in `~/.pi/agent/settings.json`)
- Herdr Theme → `~/.config/herdr-app/themes/grays-vermilion.json`

### 2. Mount `pi-deck` in Your Herdr Layout / 在 Herdr 布局中挂载侧栏或全窗口布局

- **Full-window unified layout (recommended)**: Copy [`examples/pi-deck-layout.json`](examples/pi-deck-layout.json) to `~/.config/herdr-app/layouts/pi-deck.json` and switch to it via `herdr-app do layout.switch --name pi-deck` to have `pi-deck` render the sidebar top/spaces/footer, titlebar tabs, and pane headers in one unified style.
- **Sidebar-only mode**: Add the block from [`examples/layout-snippet.json`](examples/layout-snippet.json) into your personal Herdr layout sidebar (if you use a shipped layout, clone it first with `herdr-app do layout.clone --name main --as my-layout`):

```json
{
  "id": "deck",
  "type": "block",
  "content": {
    "mod": "pi-deck",
    "props": {
      "bare": true,
      "sidebar": true
    }
  },
  "size": {
    "weight": 3
  },
  "min": 180
}
```

> Note: Sidebar collapse-to-rail expects the sidebar container node ID in your layout to be `"sidebar"` (falls back gracefully if absent).
>
> 说明：侧栏折叠依赖布局中侧栏容器节点的 id 为 `"sidebar"`（不存在时也会安全回退）。

### 3. (Optional) Configure Tiers & Roles / （可选）配置档位与角色

Copy [`examples/harness.example.json`](examples/harness.example.json) to `~/.pi/agent/harness.json` (or `<project>/.pi/harness.json`) and customize your provider/model/thinking tiers and role definitions.

Restart Pi (or reload extensions) and Herdr reloads the mod automatically.

---

## Development & Tests / 开发与测试

```bash
# Run pure model + bridge tests (Node 22.6+ / Node 24)
node --test tests/pi-deck.test.mjs && node tests/pi-deck-bridge.test.mjs

# Validate mod against your local Herdr app
herdr-app check ~/.config/herdr-app/mods/pi-deck
herdr-app status
```

> Note on compatibility: `pi-deck-bridge` keeps the historical session entry types `slate-dock-harness` and `slate-dock-touched` to preserve existing branch history.

---

## License

[MIT](LICENSE)
