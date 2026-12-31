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
- **Lossless Performance & Dark Cockpit Architecture (`lens_primitives.js` + `main.js` + `fcs_visor.js` + `harness_bay.js` + `spaces_panel.js`)**:
  - Globally exclusive lazy `HoverCard` / `Popover` wrappers (`wrapLazyHoverLens` / `wrapLazyPopoverLens`): at most **one** optical lens tree is built per frame, `leave` never triggers redundant `cx.notify()` re-renders, and closed popovers cost zero construction.
  - Zero-jitter 20px **HUD Reticle Readout Bars** for high-frequency zones (`⊹ MAGAZINE READY` in Harness, `⊹ RETICLE READY` in Workspace) — hovering tiles switches the readout without jitter, and leaving the zone automatically clears the selection.
  - Deep caching: `buildMonumentalGyroGeometry`, sapphire glass glint arcs, batched phase logic analyzer and Ring 2/3 `PathBuilder` paths via `getCachedGyroEntry`; agent/worker/touched aggregation signature caches and per-bay ViewModel caches; single-slot treemap rect cache; 1s git polling (`1s`) with idle tick timer stop.
  - Dark Cockpit idle policy: persistent `.loop()` animations are gated to working/alert states; standby keeps only a slow outer orbit and core glow, lighting up scanlines, probes and rail pulses on activity.
- **4-Bay Modular Mecha Chassis & Unified Chrome (`chrome_primitives.js` + `mecha_shapes.js` + `lens_primitives.js`)**:
  - 3-layer progressive disclosure (*Dark Cockpit* silent baseline → interactive GPUI `HoverCard` optical lenses → `Popover`/Modal tactical lock) with sharp `0px` hard corners (only tiny circular status dots use `.rounded_full()`).
  - Spacious outer rhythm (`p(12) gap(14)`, responsive down to `p(9) gap(10)` on narrow panes) separating four self-contained armored bays, each aligned to the exact same `px(12) pt(10) pb(12)` padding, `w(2) h(12)` top-left corner tick, and shared **`renderBayHeader` / `renderBayStatusPill`** primitives (fixed `w(20) h(15)` index badge `01`–`04`, `// LABEL`, connecting rule, and right-aligned `15px` status capsules) — connected by a **4-bay mechanical chassis interconnect bus** with vertical trunk line and micro ticks.
  - **`SPACES` Top-Chamfered Sector Cartridges (`spaces_panel.js`)**: 30px industrial cartridges with 4px solid left color spine, top-right 45° chamfer, `S01`/`S02` sector micro-tags, active bottom bus-bar glow with `10px` upward light bloom, Git delta teeth, Worktree nesting, and lazy Space/Worktree Hover Lenses.
  - **`AGENTS` Slanted Unit Sync Pods (`main.js`)**: 36px parallelogram pods featuring bold unit callsign plates, live `speedHistory` ECG/heartbeat waves, 10-pip bilinear context fuel strips, and lazy Mini-Cockpit Lenses (`[FOCUS]`, `[PIN]`, `[ABORT ◼]`).
- **Bay `01 // FCS OPTICS` · Master Switch & Monolithic Gyro Visor (`fcs_visor.js`)**:
  - **FCS Master Switch Strip**: `h(32)` recessed laser model plate (3px pulsing left blade + 3-bar stepped physical thinking indicator with enhanced off-slot contrast) paired with a solid CNC **Fire-Control Safety Toggle** (`PLAN ▾` / `EXEC ▾` / `DEEP ▾` Popover with top bevel catchlight, bottom shadow lip and knurled left grip).
  - **Tier 1 · Upper 4-Ring Isotropic Gyro Core (`196/212px`)**: 60-tooth aviation compass ring + 4 mechanical lock-claws, `reticle-watermark.svg` backdrop, 32 radial trapezoid armor power plates, 12 concentric curved `TO CMP` fuel plates, radial `CMP` locking claw, laser needle + sapphire glass glint arcs, aviation split-decimal percentage readout, and left (`TX`) & right (`HIT`) vertical HUD tapes.
  - **Tier 2 · Dual Recessed Telemetry Sub-Chambers (`76px`)**: **`TX RATE`** gradient polyline and **`PHASE`** 3-rail cognitive logic analyzer with cached 4-division oscilloscope gridlines and dual-layer phosphor live dots.
  - **Cognitive Phase Chromatic Lock**: in active/blocked states, the needle, core glow, reticles, scanlines and status capsule shift color in real time (`THINK` vermilion / `TOOL` cool cyan / `STREAM` amber / `BLOCKED` alert red), while Context segments keep capacity semantics.
  - **Integrated 30-Cell Phase Duty-Cycle Ribbon** with lazy HoverCard breakdown.
  - **Tier 3 · 4-Column Two-Line Instrument Strip**: **`COST`** (split integer/decimal aviation typography, clicks into Cost Ledger), **`TTFT`**, **`TOOLS`**, and **`TURN`**, each with a centered `1px` semantic micro-cap line.
- **Bay `02 // HARNESS BAY` · Standalone Swarm Dock (`harness_bay.js`)**:
  - Unified `02 // HARNESS BAY` header with `[◼]` abort / `[◫]` Chrono Sequencer toggle / `[✕]` purge keys + status capsule.
  - **56px Dual-Chamfered Heavy Weapon Pods (`gap(8)`)**: Custom `PathBuilder` emblems (`SCT` / `IMP` / `REV`), `+┐` sighting mark with thermal pilot dots, 6-pip **optical crystal ammo rails** (1px highlight ridges on lit cells), and GPU charge sweep line on active roles.
  - **Unit Magazine Strip, Live Worker Armor & Dossier Modal**: magazine blocks with reticle cap highlight, 20px **HUD Reticle Readout Bar** (auto-clears when leaving zone), live worker expansion, and `watchFolder` + 1s Worker Dossier Modal.
- **Bay `03 // NEURAL SKILLS` · Loaded Skills Cartridge Rack (`main.js` + `skill-tracker.ts`)**:
  - **Adaptive Pneumatic Hatch**: collapses to a `24px` standby bar (`03 // NEURAL SKILLS ··· 0/N STANDBY ▾`) when zero skills are loaded (click to expand/collapse); automatically expands into the full rack when `SKILL.md` is loaded.
  - Dual-chamfered `23px` semiconductor micro-chips (`full` / `partial` / `compacted`), `refsRead` `+N` badges and lazy Catalog / Chip Hover Lenses.
- **Bay `04 // WORKSPACE` · Unified Diff Hull & Chassis Standby Bay (`main.js`)**:
  - **Clean state**: calm obsidian bay with `04 // WORKSPACE` header, `CLEAN` pill, centered `+ 0 DIFFS // WORKSPACE CLEAN` reticle, `UNIT // XX` barcode and `02` watermark.
  - **Populated state**: `04 // WORKSPACE` header (actor filter + conditional `N FILES +A -R`), overview diff barcode, **Diff Hull Treemap** with `2px` diff ratio bars and large-tile `+A -R` readouts, 20px **RETICLE Readout Bar**, two-tier file rows (bright filename + dim parent directory) and `48px` chassis nameplate footer.
- **Full-Window Tactical Alert & Avionics Cohesion**:
  - Global **Tactical Alert modes** propagate across all 4 bays + visor: `intercept` (amber, for `ask_user` / blocked workers) and `overdrive` (deep red, for Context ≥ 80% or worker errors).
  - Active tab fire-control underline, focused pane-header accent bar, top-bar `PI-DECK` link breathing lamp, unified top rails + split-dollar typography across Worker / Diff / Cost Ledger modals, and a compact avionics capsule (phase lamp + vertical Context gauge + `W#` badge) in collapsed rail mode.
- **Pi Agent TUI v3, Skill Tracking & `/hud` Overlay (`extension/pi-deck-bridge/` + `themes/`)**:
  - Matching `grays-vermilion` matte-carbon & vermilion theme across Pi 1.12 and Herdr.
  - Single-line dark-cockpit Header with `◢▍` mecha emblem, stepped thinking bars (`▂▄▆`), and live cyan **`❖ <skill>`** chip badge (silent when 0 loaded; `◈` partial / `◇` compacted).
  - Quiet stationary idle Editor rails that illuminate dynamically with `[▂▄▆ HIGH]` / phase plate / `0.1s` stopwatch / Braille `tok/s` / `[ESC]` only while working; abbreviation-free graphic Footer with `CMP` gate pin (`┃`) and `TO CMP` fuel gauge (`▰▰▰▰▱▱`).
  - Geometric tool-call category glyphs (`◎` inspect / `◆` forge / `▸` execute / `▮` dispatch / `▲` decision), silent bash exit 0 vs inverted `[ERR N]`, diff ratio barcodes on `edit`/`write`, and **`[SKILL]` cartridge headers** (`FULL` / `PARTIAL`) when reading `SKILL.md`.
  - **`/hud` Optical Overlay**: Floating borderless MFD featuring the **3-color Cognitive Phase Duty-Cycle Bar**, **`SKILLS` loaded chip row**, context/fuel telemetry, active workers, `[1]/[2]/[3]` tier switching, and `[C]` compaction.
- **Window-Level Notifications, Ledger & Full-Window Chrome**:
  - Edge-triggered Herdr notifications (`≥20s` background turn completion, `ask_user`, blocked/error/timeout workers), optional subtle sound cues (`pi-deck.sound`), and live OS window title status.
  - Persistent cross-session **Cost & Cache Ledger** accessible via the top `$` micro-key or Cockpit `[$cost ◢]` cell (`TODAY`/`7D`/`30D`/`ALL`, cache hit %, project/model shares).
  - Full-window multi-part chrome (`part: "top" | "spaces" | "foot" | "tabs" | "pane"`) with zero external icon dependencies (bundled in `mod/pi-deck/icons/`).
  - Runtime mode control via `/cockpit-ui [full|minimal|off|toggle]` (`~/.pi/agent/cockpit-ui.json`); title syncs with `"pi-deck.title"` in `~/.config/herdr-app/shared.json`.

### 中文
- **无损性能与 Dark Cockpit 架构（`lens_primitives.js` + `main.js` + `fcs_visor.js` + `harness_bay.js` + `spaces_panel.js`）**：
  - 全局互斥懒加载 `HoverCard` / `Popover`（`wrapLazyHoverLens` / `wrapLazyPopoverLens`）：任意时刻全侧栏最多仅构建 **1 棵** 浮窗树，离开不触发冗余 `cx.notify()` 重绘，关闭态 Popover 零构建开销。
  - 高频区 `20px` **HUD 光学瞄准读数条**（Harness `⊹ MAGAZINE READY`、Workspace `⊹ RETICLE READY`）：方块间切换零抖动，鼠标移出区域自动取消锁定。
  - 深度缓存：`buildMonumentalGyroGeometry`、蓝宝石玻璃反光弧、合批 PHASE 逻辑分析仪与 Ring 2/3 路径均走 `getCachedGyroEntry`；Agent/Worker/Touched 聚合签名缓存与按 Bay 独立 ViewModel 缓存；Treemap 单槽缓存；`gitTimer` 降频 `1000ms` 与空闲停表。
  - Dark Cockpit 待机策略：常驻 `.loop()` 动画仅在运行/警戒态点亮，待机仅保留慢速外轨与核心微光。
- **4 舱模块化机甲骨架与统一原语（`chrome_primitives.js` + `mecha_shapes.js` + `lens_primitives.js`）**：
  - 三层渐进披露（*Dark Cockpit* 静默基态 → 可交互 GPUI `HoverCard` 光学镜片 → `Popover`/弹窗战术锁定），全界面 `0px` 硬朗直角（仅正圆指示灯保留 `.rounded_full()`）。
  - 舒展外容器节奏（`p(12) gap(14)`，窄屏回落 `p(9) gap(10)`），4 舱由 **机械总线骨架**（左侧竖向母线 + 横向微刻度）连成一体；共享 **`renderBayHeader` / `renderBayStatusPill`** 驱动定宽编号方块 `01`–`04`、`// LABEL` 与状态胶囊。
  - **`SPACES` 顶切角扇区卡带（`spaces_panel.js`）**：30px 工业卡带（4px 左侧实心色脊 + 右上 45° 切角 + `S01`/`S02` 序号微标 + 激活底母线中心高光与 `10px` 向上导光微晕 + Git 同步齿 + Worktree 归组 + 懒加载 Hover Lenses）。
  - **`AGENTS` 斜切联队同步荚舱（`main.js`）**：36px 平行四边形荚舱，大字机号牌、实时 `speedHistory` 心电波形、10 格 Context 油量点阵与懒加载迷你座舱镜片（`[FOCUS]` / `[PIN]` / `[ABORT ◼]`）。
- **Bay `01 // FCS OPTICS` · 总控条与三层全景主球仪（`fcs_visor.js`）**：
  - **FCS 总控条**：`h(32)` 凹槽激光模型铭牌（3px 脉冲左刀片 + 高低对比 3 格阶梯思维光柱）搭配实体 CNC 金属 **火控安全拨片**（顶部金属倒角高光、底部暗影收口、左侧防滑压花齿，点击 `PLAN ▾` / `EXEC ▾` / `DEEP ▾` Popover）。
  - **Tier 1 · 上层 4 轨正圆陀螺仪**：60 齿航空罗盘圈 + 4 枚机械锁止卡爪、32 片梯形动力装甲扇、12 格同心弯弧 `TO CMP` 燃料块、`CMP` 径向锁止爪、激光指针 + 蓝宝石弧面玻璃反光弧、航空仪表分层百分比读数，左右贴齐的 `TX`（`tok/s`）与 `HIT`（`cache %`）垂直刻度标尺。
  - **Tier 2 · 双独立凹槽波形通道**：左半 **`TX RATE`** 推力折线，右半 **`PHASE`** 3 轨认知相位逻辑分析仪（缓存 4 等分示波器刻线 + 双层荧光活点）。
  - **认知相位实时色温联动**：运行/阻塞态下激光指针、核心微光、准星、扫描线与状态胶囊实时随相位变色（`THINK` 朱红 / `TOOL` 冷青 / `STREAM` 熔琥珀 / `BLOCKED` 警戒红），Context 扇区保持容量告警语义。
  - **内置 30 格 Duty-Cycle 光学带**（懒加载 HoverCard 详情）。
  - **Tier 3 · 单排 4 列双行微缩副仪**：**`COST`**（整数亮白 + 小数微缩分层排版，点击直达账本）、**`TTFT`**、**`TOOLS`**、**`TURN`**，每列顶部配居中语义微标线。
- **Bay `02 // HARNESS BAY` · 独立蜂群武器舱（`harness_bay.js`）**：
  - 统一 `02 // HARNESS BAY` 舱头与 `[◼]` 中断 / `[◫]` 时序切换 / `[✕]` 清理按键 + 状态胶囊。
  - **56px 双切角重装武器舱**：矢量纹章（`SCT` / `IMP` / `REV`）、`+┐` 击发准星与热机微光点、6 格**光学晶体弹药轨**（亮起格顶部 `1px` 高光脊）与活跃角色 GPU 充能扫描线。
  - **弹匣轨、实时装甲与二级窗口**：弹匣块准星盖帽高亮、`20px` **HUD 弹匣瞄准读数条**（移出区域自动解锁）、实时 Worker 装甲卡与 `watchFolder` + 1s 详情弹窗。
- **Bay `03 // NEURAL SKILLS` · 神经芯片插槽舱（`main.js` + `skill-tracker.ts`）**：
  - **气动伸缩舱门**：无加载 Skill 时自动收束为 `24px` 待机微条（`03 // NEURAL SKILLS ··· 0/N STANDBY ▾`，点击可展开/收起）；一旦加载 `SKILL.md` 即自动气动展开完整插槽舱。
  - 双切角 `23px` 半导体微芯片（`full` / `partial` / `compacted`）、`refsRead` `+N` 徽标与懒加载 Catalog / 单芯片 Hover Lenses。
- **Bay `04 // WORKSPACE` · 融合底舱与 Diff Hull Treemap（`main.js`）**：
  - **Clean 状态**：冷静暗舱，含 `04 // WORKSPACE` 舱头、`CLEAN` 胶囊、居中 `+ 0 DIFFS // WORKSPACE CLEAN` 准星、`UNIT // XX` 条码与 `02` 暗纹水印。
  - **Populated 状态**：`04 // WORKSPACE` 舱头（Actor 筛选 + 按需 `N FILES +A -R`）、概览条码、**Diff Hull Treemap**（底部 `2px` 增删比例光条 + 大块内嵌 `+A -R` 读数）、`20px` **实时瞄准读数条**、双层路径文件行（文件名亮白 / 父目录尾段暗灰）与 `48px` 底铭牌。
- **全窗口战术警戒与航电视觉统一**：
  - 全局 **战术警戒模式** 联动全 4 舱与球仪：`intercept`（琥珀拦截，`ask_user` / 阻塞子 Agent）与 `overdrive`（深红过载，Context ≥ 80% 或 worker 报错）。
  - 激活标签页底部火控底线、聚焦窗格头机甲竖标、顶栏 `PI-DECK` 联机呼吸灯、Worker / Diff / Cost Ledger 三大弹窗统一火控顶线与分层金额排版、折叠窄边轨迷你航电状态胶囊（相位灯 + 垂直 Context 能量槽 + `W#` 徽标）。
- **Pi Agent TUI v3、Skill 追踪与 `/hud` 浮窗（`extension/pi-deck-bridge/` + `themes/`）**：
  - 双端统一的 `grays-vermilion` 干碳与朱红暗舱主题。
  - 单行 Header 融入 `◢▍` 机甲纹章、`▂▄▆` 阶梯思维光柱与冷青色 **`❖ <skill>`** 完全加载微标（0 加载静默，部分 `◈` / 压缩 `◇`）。
  - 待机静默、运行态动态点亮的 Editor 框线（`[▂▄▆ HIGH]` + 阶段铭牌 + `0.1s` 秒表 + 盲文 `tok/s` + `[ESC]`）与无冗余缩写纯图形 Footer（`CMP` 卡针 `┃` + `TO CMP` 油量槽 `▰▰▰▰▱▱`）。
  - 专属几何工具分类符（`◎` 检视 / `◆` 锻造 / `▸` 执行 / `▮` 派发 / `▲` 决策）、Bash 0 退出静默 vs 红底 `[ERR N]`、增删比例条码，以及读取 `SKILL.md` 时的 **`[SKILL]` 芯片装载头**（`FULL` / `PARTIAL`）。
  - **`/hud` 光学浮窗**：内置 **3 色 Cognitive Phase Duty-Cycle Bar**、**`SKILLS` 已加载芯片行**、上下文/油量预算、活跃子智能体、`[1]/[2]/[3]` 切档与 `[C]` 压缩。
- **通知、账本与全窗口 Chrome 接管**：
  - 支持长耗时（`≥20s`）后台完成、`ask_user` 及子智能体异常的原生点击跳转通知、可选微声学提示（`pi-deck.sound`）与动态窗口标题。
  - 跨会话 **Cost & Cache Ledger** 可通过顶栏 `$` 微键或主球仪 `[$cost ◢]` 一键打开（`TODAY`/`7D`/`30D`/`ALL`、缓存命中率、项目与模型占比）。
  - 单 Mod 多 `part` 统一接管全窗口 Chrome（`top` / `spaces` / `foot` / `tabs` / `pane`），零外部图标依赖（全部内置于 `mod/pi-deck/icons/`）。
  - 支持 `/cockpit-ui [full|minimal|off|toggle]`（持久化至 `~/.pi/agent/cockpit-ui.json`），抬头标题同步 `~/.config/herdr-app/shared.json` 中的 `"pi-deck.title"`。

---

## Repository Structure / 目录结构

```text
pi-deck/
├── mod/pi-deck/                 # Herdr GPUI mod (main, chrome_primitives, fcs_visor, harness_bay, mecha_shapes, lens_primitives, spaces_panel, sidebar_chrome, icons/)
├── extension/pi-deck-bridge/    # Pi TUI v3, skill-tracker, /hud overlay, telemetry & command bridge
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
