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
- **4-Bay Modular Mecha Chassis & Unified Chrome (`chrome_primitives.js` + `mecha_shapes.js` + `lens_primitives.js`)**:
  - 3-layer progressive disclosure (*Dark Cockpit* silent baseline → interactive GPUI `HoverCard` optical lenses → `Popover`/Modal tactical lock) with sharp `0px` hard corners (only tiny circular status dots use `.rounded_full()`).
  - Spacious outer rhythm (`p(12) gap(14)`, responsive down to `p(9) gap(10)` on narrow panes) separating four self-contained armored bays, each aligned to the exact same `px(12) pt(10) pb(12)` padding, `w(2) h(12)` top-left corner tick, and shared **`renderBayHeader` / `renderBayStatusPill`** primitives (fixed `w(20) h(15)` index badge `01`–`04`, `// LABEL`, connecting rule, and right-aligned `15px` status capsules).
  - **`SPACES` Top-Chamfered Sector Cartridges (`spaces_panel.js`)**: 30px industrial cartridges with 4px solid left color spine, top-right 45° chamfer, active bottom bus-bar glow, Git delta teeth, Worktree nesting, and right-outboard Space/Worktree Hover Lenses.
  - **`AGENTS` Slanted Unit Sync Pods (`main.js`)**: 36px parallelogram pods featuring bold unit callsign plates, live `speedHistory` ECG/heartbeat waves, 10-pip bilinear context fuel strips, and hover Mini-Cockpit Lenses (`[FOCUS]`, `[PIN]`, `[ABORT ◼]`).
- **Bay `01 // FCS OPTICS` · Master Switch & Monolithic Gyro Visor (`fcs_visor.js`)**:
  - **FCS Master Switch Strip** (inside Bay 01, separated by a `12px` machined hairline zone): `h(32)` recessed laser model plate (3px pulsing left blade + 3-bar stepped physical thinking indicator) paired with a 45° chamfered hatched **Armed Fire-Control Safety Toggle** (`PLAN ▾` / `EXEC ▾` / `DEEP ▾` Popover).
  - **Tier 1 · Upper 4-Ring Isotropic Gyro Core (`196/212px`)**: 60-tooth aviation compass ring + 4 mechanical lock-claws, `reticle-watermark.svg` backdrop, 32 radial trapezoid armor power plates (`0..50%` fine / `50..100%` overdrive), 12 concentric curved `TO CMP` depleting headroom fuel plates, radial `CMP` locking claw, laser needle, sharp `0px` bottom status capsule, and **left (`TX`, `tok/s`) & right (`HIT`, `cache %`) vertical calibrated HUD tapes** aligned flush to the visor edges.
  - **Tier 2 · Dual Recessed Telemetry Sub-Chambers (`76px`)**: Two separated recessed channels (`gap(8)`, `px(8) py(6)`) with micro-headers and headroom-constrained waveforms—**`TX RATE`** gradient polyline (left) and **`PHASE`** 3-rail cognitive logic analyzer (right: Think vermilion / Tool sage / Stream amber).
  - **Integrated 30-Cell Phase Duty-Cycle Ribbon**: Single-row segmented optical ribbon tucked cleanly between Tier 2 and Tier 3 visualizing real `phaseHistory` share (`THINK` / `TOOL` / `STREAM`) with an interactive HoverCard breakdown (duplicate bottom spectrum rim removed).
  - **Tier 3 · Single-Row 4-Column Two-Line Instrument Strip (`44/46px`)**: Labeled two-line cells for **`COST`** (`$cost` + 5-bar Main vs Sub histogram, clicks into Cost Ledger), **`TTFT`** (6 discrete LEDs + latency), **`TOOLS`** (`⚡ calls` + crimson `✕ errors` only when non-zero), and **`TURN`** (`T#` + live elapsed timer while working).
- **Bay `02 // HARNESS BAY` · Standalone Swarm Dock (`harness_bay.js`)**:
  - Detached into its own single-framed armored bay with a unified `02 // HARNESS BAY` header, right-aligned `[◼]` abort / `[◫]` Chrono Sequencer toggle / `[✕]` purge keys + status capsule, and compact narrow-width overflow protection.
  - **56px Dual-Chamfered Heavy Weapon Pods (`gap(8)`)**: Custom `PathBuilder` vector mecha emblems (`SCT` radar sweep, `IMP` forged pincers, `REV` optical prism), top-right `+┐` sighting mark, and 6-pip recessed bottom ammo/sortie rails; clicks open the task dispatch composer.
  - **Unit Magazine Strip, Live Worker Armor & Dossier Modal**: Stepped unit magazine blocks, live worker expansion (`30px` armor keycaps, DAG stage markers, blocked intercept strip), and a full `watchFolder` + 1s Worker Dossier Modal (`ABORT ◼`, `STEER ▸`, `ask_user` preview, `Report`/`Task`/`Files`).
- **Bay `03 // NEURAL SKILLS` · Loaded Skills Cartridge Rack (`main.js` + `skill-tracker.ts`)**:
  - Standalone armored rack with unified `03 // NEURAL SKILLS` header, `full/total` + slot LED dot capsule, and a spacious `44px` standby reticle well (`⊹ NO CARTRIDGE LOADED ⊹`).
  - Dual-chamfered `23px` semiconductor micro-chips (`gap(6)`) distinguishing **`full`** (`❖` cool cyan), **`partial`** (`◈` amber, truncated `SKILL.md` read), and **`compacted`** (`◇` muted pre-compaction state), plus `refsRead` `+N` badges and interactive Catalog / Chip Hover Lenses.
- **Bay `04 // WORKSPACE` · Unified Diff Hull & Chassis Standby Bay (`main.js`)**:
  - **Clean state**: Unifies the clean indicator and chassis backdrop into one calm obsidian bay (`flex_1`, `min_h(140)`) featuring the `04 // WORKSPACE` header, `CLEAN` pill, centered `+ 0 DIFFS // WORKSPACE CLEAN` reticle, bottom-left `UNIT // XX` barcode, and right-weighted `02` watermark.
  - **Populated state**: Armored bay containing the `04 // WORKSPACE` header (actor filter + `N FILES +A -R`), overview diff barcode, interactive **Diff Hull Treemap** with **hatched overflow cargo micro-matrix** (`+N ◢` + Overflow Cargo Lens), `26px` file rows with **Live Diff Loupe**, and a compact `48px` chassis nameplate footer below.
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
- **4 舱模块化机甲骨架与统一原语（`chrome_primitives.js` + `mecha_shapes.js` + `lens_primitives.js`）**：
  - 三层渐进披露（*Dark Cockpit* 静默基态 → 可交互 GPUI `HoverCard` 光学镜片 → `Popover`/弹窗战术锁定），全界面 `0px` 硬朗直角（仅正圆指示灯保留 `.rounded_full()`）。
  - 舒展外容器节奏（`p(12) gap(14)`，窄屏回落 `p(9) gap(10)`），将侧栏拆分为 4 个独立装甲舱；统一 `px(12) pt(10) pb(12)` 内边距、`w(2) h(12)` 左上角标，并由共享原语 **`renderBayHeader` / `renderBayStatusPill`** 驱动定宽 `w(20) h(15)` 编号方块（`01`–`04`）、`// LABEL`、细连接线与右侧 `15px` 状态胶囊，保证像素级垂直对齐。
  - **`SPACES` 顶切角扇区卡带（`spaces_panel.js`）**：30px 工业卡带（4px 左侧实心色脊 + 右上 45° 切角 + 激活底母线光带 + Git 同步齿 + Worktree 归组 + 悬停 Space/Worktree 镜片）。
  - **`AGENTS` 斜切联队同步荚舱（`main.js`）**：36px 平行四边形荚舱，内置大字机号牌、实时 `speedHistory` 心电波形、10 格离散 Context 油量点阵与悬停迷你座舱镜片（`[FOCUS]` / `[PIN]` / `[ABORT ◼]`）。
- **Bay `01 // FCS OPTICS` · 总控条与三层全景主球仪（`fcs_visor.js`）**：
  - **FCS 总控条**（位于 01 舱内，下方留出 `12px` 呼吸分隔带）：`h(32)` 凹槽激光模型铭牌（3px 脉冲左刀片 + 3 格物理阶梯思维光柱）搭配 45° 斜纹 **火控安全拨片**（`PLAN ▾` / `EXEC ▾` / `DEEP ▾` Popover）。
  - **Tier 1 · 上层 4 轨正圆陀螺仪（`196/212px`）**：60 齿航空罗盘圈 + 4 枚机械锁止卡爪、`reticle-watermark.svg` 暗纹、32 片梯形动力装甲扇（`0..50%` 高精度 / `50..100%` 超载）、12 格同心弯弧 `TO CMP` 燃料块、`CMP` 径向锁止爪、激光指针、锐角状态微胶囊，左右贴齐边缘的 **`TX`（`tok/s`）与 `HIT`（`cache %`）垂直刻度标尺**。
  - **Tier 2 · 双独立凹槽波形通道（`76px`）**：左右独立凹槽（`gap(8)`、`px(8) py(6)`），带通道微标并限制波形绘制留白——左半 **`TX RATE`** 推力折线，右半 **`PHASE`** 3 轨认知相位逻辑分析仪（朱红 `THINK` / 青绿 `TOOL` / 琥珀 `STREAM`）。
  - **内置 30 格 Duty-Cycle 光学带**：收编至 Tier 2 与 Tier 3 之间，单行分段呈现真实 `phaseHistory` 占比并挂载 HoverCard 详情（已移除底部重复 2.5px 彩条）。
  - **Tier 3 · 单排 4 列双行微缩副仪（`44/46px`）**：上行灰标 + 下行清晰主值，涵盖 **`COST`**（`$cost` + 5 柱成本图，点击直达账本）、**`TTFT`**（6 颗 LED + 延迟）、**`TOOLS`**（`⚡ calls` + 仅报错时亮红 `✕ errors`）、**`TURN`**（`T#` + 运行态计时）。
- **Bay `02 // HARNESS BAY` · 独立蜂群武器舱（`harness_bay.js`）**：
  - 独立单框装甲舱，内置统一 `02 // HARNESS BAY` 舱头，右侧集成 `[◼]` 中断 / `[◫]` 时序切换 / `[✕]` 清理按键与状态胶囊（窄屏自动紧凑防溢出）。
  - **56px 双切角重装武器舱（`gap(8)`）**：定制 `PathBuilder` 矢量角色纹章（`SCT` / `IMP` / `REV`）、右上 `+┐` 击发准星与底部 6 格弹药/出击计数格，点击打开任务派发弹窗。
  - **弹匣轨、实时装甲与二级窗口**：步进弹匣块、`30px` 实时 Worker 装甲卡（DAG 阶段标记、阻塞拦截条）与 `watchFolder` + 1s 走表详情弹窗（`ABORT ◼` / `STEER ▸` / `ask_user` / `Report` / `Task` / `Files`）。
- **Bay `03 // NEURAL SKILLS` · 神经芯片插槽舱（`main.js` + `skill-tracker.ts`）**：
  - 独立装甲舱，统一 `03 // NEURAL SKILLS` 舱头与 `full/total` + 点阵胶囊，空态为 `44px` 留白准星（`⊹ NO CARTRIDGE LOADED ⊹`）。
  - 双切角 `23px` 半导体微芯片（`gap(6)`）区分 **`full`**（`❖` 冷青）、**`partial`**（`◈` 琥珀）与 **`compacted`**（`◇` 哑灰），附带 `refsRead` `+N` 徽标、Catalog 目录镜片与单芯片悬停详情。
- **Bay `04 // WORKSPACE` · 融合底舱与 Diff Hull Treemap（`main.js`）**：
  - **Clean 状态**：与底部机甲待机板合二为一（`flex_1`, `min_h(140)`），包含 `04 // WORKSPACE` 舱头、`CLEAN` 胶囊、居中 `+ 0 DIFFS // WORKSPACE CLEAN` 准星、左下 `UNIT // XX` 条码与右下 `02` 暗纹水印。
  - **Populated 状态**：独立装甲文件舱，含 `04 // WORKSPACE` 舱头（归属筛选 + `N FILES +A -R`）、概览条码、交互式 **Diff Hull Treemap** 与 **斜纹溢出微矩阵（`+N ◢`）**、`26px` 舒展文件行（**Live Diff Loupe**），下方衔接紧凑 `48px` 底铭牌。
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
