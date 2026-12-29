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
- **Cyber-Cockpit HUD & Live Flight Telemetry**:
  - Zoom-invariant GPUI chamfered polygon frames and numbered dashed bus headers (`AGENTS`, `COCKPIT`, `HARNESS`, `TOUCHED`).
  - Provider eyebrow, model ID, thinking badge, and `custom` model indicator when outside configured tiers.
  - Project folder basename, session name, telemetry freshness clock, and **stale detection** (warns when `working` stops updating for ≥60s).
  - Orbital **Context Reactor Ring** (`PathBuilder` + `paint_path`, LRU-cached geometry) with exact `tokens / window`, remaining capacity, and **Compaction Implosion** pulse state (`session_before_compact` / `session_compact`).
  - **2×2 Live Flight Telemetry Matrix & Multi-Phase EEG Dual-Trace Visor**: Live phase indicator, `tok/s` (buffered-reasoning anchor guard), TTFT, prompt cache hit ratio (neutral cold-cache styling), concurrent `activeTools` (`×N`) target/timer, plus throughput spectrum and dual-harmonic cubic-Bezier EEG traces across `streaming`, `thinking`, `tool`, `compacting`, and `blocked` phases.
  - **Total Cost Roll-up (`Σ`) & Cross-Session Cost Ledger**: Sums the main session cost plus deduplicated subagent costs with a **Main vs Sub cost breakdown bar**; click the `BURN` cell (or run `Pi Deck: Open Cost Ledger`) to open the persistent **Cost & Cache Ledger** (`TODAY` / `7D` / `30D` / `ALL` rollups, average cache hit %, project & tier/model share bars, and recent session history).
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
- **Dual Flagship Themes (`grays-amethyst` / `grays-vermilion` + `/cockpit-theme` + `/cockpit-ui`)**:
  - Matching Pi 1.12 and Herdr dark themes: `grays-amethyst` (Obsidian Amethyst) and `grays-vermilion` (Matte Carbon & Braun Vermilion), synced across Pi TUI, `settings.json`, and Herdr via `/cockpit-theme [amethyst|vermilion]` or the top-bar theme dial.
  - Tactical 3-line header (distinguishing main session vs subagent pods), rotating radar working indicator (`◢ ◣ ◤ ◥`), fire-control `CustomEditor` borders, single-line responsive avionics footer, and tactical tool-call headers (`bash`, `read`, `edit`, `write`, `grep`, `find`, `ls`, `herdr_dispatch`, `herdr_report`, `ask_user`, `web_search`, `fetch_content`) while preserving native tool outputs and diffs.
  - Runtime toggle via `/cockpit-ui [on|off|toggle]` (persisted to `~/.pi/agent/cockpit-ui.json`, enabled by default).
  - Header title automatically follows `"pi-deck.title"` in `~/.config/herdr-app/shared.json` (defaults to `"GRAY'S CONTROL CENTER"`).

### 中文
- **AGENTS 多会话列表**：支持按优先级/按空间分组，显示短终端地址徽标（`t39` / `t40`）、清理冗余前缀、活跃子会话徽标、置顶与状态高亮。
- **COCKPIT 赛博驾驶舱 HUD 与实时飞行遥测**：
  - 缩放无关的 GPUI 切角多边形边框与编号虚线总线标题（`AGENTS`、`COCKPIT`、`HARNESS`、`TOUCHED`）。
  - 展示 provider 眉标、模型 ID、thinking 档位、自定义模型（`custom`）徽标。
  - 展示项目目录、会话名、遥测新鲜度及 **stale 告警**（`working` 状态超过 60s 未更新自动提醒）。
  - 基于 GPUI `PathBuilder` + `paint_path`（内置原生 `Path` / `Background` LRU 缓存）绘制 **轨道反应堆上下文环形进度图**，精确对齐 `tokens / window` 与剩余容量，并在上下文压缩（`session_compact`）时呈现 **向心坍缩聚变脉冲（`COMPACT`）**。
  - **2×2 实时飞行遥测矩阵与多相位 EEG 双轨示波视窗**：实时阶段引擎、输出速度 `tok/s`（含缓冲推理锚点防护）、首字延迟 TTFT、缓存命中率（冷缓存中性配色不误报）、并发活跃工具（`×N`）/计时，以及覆盖 `streaming` / `thinking` / `tool` / `compacting` / `blocked` 全认知相位的主副双轨三次贝塞尔谐波曲线。
  - **主/子总花费汇总（`Σ`）与跨会话成本账本（`Cost Ledger`）**：自动累加主会话与子会话花费（对复用终端去重避免重复计算），配合 **Main vs Sub 成本占比条**；点击 `BURN` 单元格（或命令面板 `Pi Deck: Open Cost Ledger`）可打开跨会话成本与缓存账本（支持 `TODAY` / `7D` / `30D` / `ALL` 统计、平均缓存命中率、按项目与档位/模型占比条及最近会话流水）。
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
- **双旗舰暗色主题（`grays-amethyst` / `grays-vermilion` + `/cockpit-theme` + `/cockpit-ui`）**：
  - 提供暗紫曜石 `grays-amethyst` 与博朗赤橙 `grays-vermilion` 两套双端（Pi + Herdr）暗色主题，支持 `/cockpit-theme [amethyst|vermilion]` 与顶栏切色按钮三端一键同步切换。
  - 集成 3 行战术启动铭牌 Header（主会话 / 子智能体 pod 一眼可辨）、旋转雷达流式指示器（`◢ ◣ ◤ ◥`）、火控台 `CustomEditor` 边框、单行响应式航电 Footer 与 12 类高频工具调用头战术化（`bash`、`read`、`edit`、`write`、`grep`、`find`、`ls`、`herdr_dispatch`、`herdr_report`、`ask_user`、`web_search`、`fetch_content`，完整保留原生输出框与 Diff 高亮）。
  - 支持 `/cockpit-ui [on|off|toggle]` 实时开关并持久化到 `~/.pi/agent/cockpit-ui.json`（默认开启）。
  - Header 标题自动同步 `~/.config/herdr-app/shared.json` 中的 `"pi-deck.title"`（默认 `"GRAY'S CONTROL CENTER"`）。

---

## Repository Structure / 目录结构

```text
pi-deck/
├── mod/pi-deck/                 # Herdr GPUI mod (main, avionics_viz, deck_modals, chrome & icons/)
├── extension/pi-deck-bridge/    # Pi telemetry, command bridge & Cockpit TUI
├── themes/
│   ├── grays-amethyst.json        # Pi 1.12 dark theme (Obsidian Amethyst)
│   ├── herdr-grays-amethyst.json  # Herdr app & terminal theme (Obsidian Amethyst)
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
- Pi Themes → `~/.pi/agent/themes/grays-vermilion.json` (default), `~/.pi/agent/themes/grays-amethyst.json` (enable with `"theme": "grays-vermilion"` in `~/.pi/agent/settings.json` or `/cockpit-theme`)
- Herdr Themes → `~/.config/herdr-app/themes/grays-amethyst.json`, `~/.config/herdr-app/themes/grays-vermilion.json`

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
