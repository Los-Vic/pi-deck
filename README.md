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
- **MONOLITH // MK-IV & OBSIDIAN // BLADE Pure-Black Cockpit Architecture (`lens_primitives.js` + `chrome_primitives.js` + `mecha_shapes.js`)**:
  - **`BLACK-PANEL // RIM & BLADE`**: flush interlocking matte pure-black (`#040406`) bulkhead plates (`renderBulkheadSection`, `renderDoglegSeam`) mounted on `3px` dark rack rails — zero floating card stream (`p(12) gap(14)` / `renderBayHeader` removed) and zero decorative vinyl, checkerboard, rivet, barcode, or watermark clutter.
  - **0% interior fill tint policy**: every button, tab, switch, pylon, treemap tile, magazine capsule, and file row preserves a 100% pure `#040406` black interior across idle, hover, active, and selected states; state is expressed strictly via `1px` optical bright rims (`#1e2028` → `#cbd5e1b0` hover / `withAlpha(accent, "98")` active) and `2px–2.5px` emissive light-blades (`renderObsidianLightKey`, `renderAnnunciatorPlate`, `renderInterlockKeyBank`, `renderGuardedKillSwitch`, `renderOrdnanceSwitchKey`).
  - **`GYRO-LOCKED CHROMATIC SYSTEM` (`GYRO_CHROMATIC`)**: locks the entire sidebar to the Context gyro's mineral spectrum — Obsidian black (`#040406`), Brushed Titanium & Bone ink (`#343741` → `#5c606b` → `#9499a3` → `#eceae4`), Warm Vermilion (`#e35d3c`) / Tungsten (`#e08b58`), Mineral Ice (`#84aca0`), and Ember (`#c95956`). **Thermal Recency Law**: only current-turn hot or selected items light up Vermilion; settled history and completed magazine capsules recede to muted Mineral Slate (`#586965`), Ember Rust (`#6e3b3a`), or Titanium.
- **SPACES & AGENTS (`spaces_panel.js` + `main.js`)**:
  - **`SPACES`**: pure-black chamfered sector blades with a single `2px` bottom Light-Blade on the active space (no orange wash or heavy left spine), Git delta teeth, Worktree nesting, and lazy Space/Worktree Hover Lenses.
  - **`AGENTS`**: pure-black rectangular unit keys with Bright Rim + `2px` Light-Blades, live `speedHistory` waveforms, 10-pip bilinear context fuel strips, and lazy Mini-Cockpit Lenses (`[FOCUS]`, `[PIN]`, `[ABORT ◼]`).
- **Upper Flight & Fire-Control Console (`fcs_visor.js`)**:
  - **Stepped 45° Kinked Laser Light-Hood (`renderMasterAnnunciatorBank`)**: replaces the 4-box annunciator grid with a continuous kinked 45° laser light-guide spanning the hood, borderless inline `THK · EXE · STR` micro-index, integrated tool laser line, and full-width dual-blade caution override (`INTERCEPT` / `BLOCKED` / `OVERDRIVE`) with lazy `renderPhaseSpectrumOpticalLens` hover lens.
  - **Asymmetric Panoramic Split Sight (`renderMonolithicFcsVisor`)**: Left pure-obsidian (`#040406`) 4-ring isotropic gyro sight (`160px` diameter with compact bottom-corner `TX`/`HIT` readouts and lazy thrust / duty-cycle / phase-spectrum optical hover lenses) paired side-by-side with a Right vertical stepped 45°-chamfered pure-black mode trigger column (`PLAN` / `DEEP` / `EXEC`) + dual-crimson-blade guarded `◼ HALT` kill switch (`renderGuardedKillSwitch`).
  - **45° Stepped Dogleg Seam + Laser Model Strip**: `renderDoglegSeam` with a glowing diagonal blade transitioning into an **Asymmetric Lower Instrument Shelf** — Left hero `BURN` pure-black chamfered light-key (`renderObsidianLightKey`, clicks into Cost Ledger), center borderless staggered `TTFT` / `TURN` / `TOOLS` engraving, and right compact chamfered `CMP` / `CMD▾|HUD` keys.
  - **Cognitive Phase Chromatic Lock**: in active/blocked states, the laser needle, core glow, reticles, scanlines, and status indicators shift across the gyro mineral spectrum (`THINK` vermilion / `TOOL` mineral ice / `STREAM` tungsten / `BLOCKED` ember), while Context segments keep capacity semantics.
- **HARNESS Bay (`harness_bay.js`)**:
  - **`65°`-slanted parallelogram black pylon blades** (`renderOrdnanceSwitchKey`: `SCT` `#84aca0` / `IMP` `#e35d3c` / `REV` `#cbd5e1`) with Bright Rim + bottom Light-Blades and live active charge lines.
  - Sleek icon-free `10px` pure-black laser-slit magazine capsules (settled capsules recede to Mineral Slate / Ember Rust), borderless pure-black `VFY` / `OVL` / `APPLY▸` bar, `20px` **HUD Reticle Readout Bar** (`⊹ MAGAZINE READY`, auto-clears on leave), live worker expansion, and `watchFolder` + 1s Worker Dossier Modal.
- **NEURAL SKILLS Bay (`main.js` + `skill-tracker.ts`)**:
  - Flush bulkhead hatch that collapses to a silent standby bar when zero skills are loaded (click to expand/collapse) and expands automatically into the pure-black skill chip rack (`renderSkillChipShell`) when `SKILL.md` is loaded (`full` / `partial` / `compacted`, `refsRead` `+N` badges, and lazy Catalog / Chip Hover Lenses).
- **WORKSPACE Bay (`main.js`)**:
  - **Populated state**: pure-black **Diff Hull Treemap** with zero interior washes, **Thermal Recency** (hot/selected `#e35d3c` rim/top blade vs settled `#5c606b` titanium), Gyro Mineral diff blades (`#84aca0` added / `#c95956` removed), `20px` **RETICLE Readout Bar**, pure-black two-tier file rows, and sleek `10×8px` laser-slit fingerprint capsules.
  - **Clean state**: silent matte pure-black `#040406` blanking plate with tone-on-tone `UNIT // XX` stamp.
- **Unified Pure-Black Chrome & Tactical Alert Cohesion**:
  - Pure-black `#040406` sidebar top/bottom bezels (`sidebar_chrome.js` + `titlebar_tabs.js`), active tabs with a single `2px` bottom Light-Blade (no gradient wash), and compact `MOTION` / `SOUND` controls in both `PI-DECK` and settings lenses.
  - Global **Tactical Alert modes** propagate across bulkhead plates + visor: `intercept` (`ask_user` / blocked workers) and `overdrive` (Context ≥ 80% or worker errors); unified modals (`deck_modals.js`) and compact collapsed rail avionics capsule.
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
- **MONOLITH // MK-IV 与 OBSIDIAN // BLADE 纯黑驾驶舱架构（`lens_primitives.js` + `chrome_primitives.js` + `mecha_shapes.js`）**：
  - **`BLACK-PANEL // RIM & BLADE`**：纯黑哑光（`#040406`）齐平咬合舱壁板（`renderBulkheadSection`、`renderDoglegSeam`）嵌入 `3px` 深色机架导轨，彻底移除浮动卡片流（`p(12) gap(14)` / `renderBayHeader`）、装饰贴纸、棋盘格、铆钉、条码与暗纹水印。
  - **0% 内部填充染色策略**：所有按键、标签页、拨片、挂架、Treemap 方块、弹匣胶囊与文件行在待机 / 悬停 / 激活 / 选中全态下均保持 100% 纯黑 `#040406` 内腔，状态完全通过 `1px` 光学亮边（`#1e2028` → 悬停 `#cbd5e1b0` / 激活 `withAlpha(accent, "98")`）与 `2px–2.5px` 发光光刃（`renderObsidianLightKey`、`renderAnnunciatorPlate`、`renderInterlockKeyBank`、`renderGuardedKillSwitch`、`renderOrdnanceSwitchKey`）表达。
  - **`GYRO-LOCKED CHROMATIC SYSTEM`（`GYRO_CHROMATIC`）**：全侧栏锁定 Context 陀螺仪矿物色谱——黑曜石黑（`#040406`）、拉丝钛与骨白字阶（`#343741` → `#5c606b` → `#9499a3` → `#eceae4`）、暖朱红（`#e35d3c`）/ 钨丝琥珀（`#e08b58`）、矿物冰青（`#84aca0`）与余烬红（`#c95956`）。**热衰退律（Thermal Recency Law）**：仅当前回合热点或选中项点亮朱红；已落定历史与完成弹匣自动退暗至矿物板岩（`#586965`）、余烬铁锈（`#6e3b3a`）或钛灰。
- **SPACES 与 AGENTS（`spaces_panel.js` + `main.js`）**：
  - **`SPACES`**：纯黑切角扇区刃片，激活态仅亮底部一条 `2px` 光刃（无橙底晕染或粗左脊），保留 Git 同步齿、Worktree 归组与懒加载 Hover Lenses。
  - **`AGENTS`**：纯黑矩形单元键（亮边 + `2px` 光刃），实时 `speedHistory` 波形、10 格 Context 油量点阵与懒加载迷你座舱镜片（`[FOCUS]` / `[PIN]` / `[ABORT ◼]`）。
- **上层飞行与火控控制台（`fcs_visor.js`）**：
  - **阶梯式 45° 折角激光灯罩（`renderMasterAnnunciatorBank`）**：以贯穿灯罩的连续 45° 折角激光导光带取代 4 格信号灯矩阵，配无边框行内 `THK · EXE · STR` 微索引、一体化工具激光线与全宽双光刃警戒覆盖栏（`INTERCEPT` / `BLOCKED` / `OVERDRIVE`，支持懒加载 `renderPhaseSpectrumOpticalLens` 悬停镜片）。
  - **非对称全景分体瞄准具（`renderMonolithicFcsVisor`）**：左侧纯黑曜石 `#040406` 4 轨正圆陀螺仪（`160px` 直径，底角紧凑 `TX`/`HIT` 读数与推力/占空比/相位谱懒加载光学悬停镜片），右侧并排垂直阶梯 45° 切角纯黑模式扳机列（`PLAN` / `DEEP` / `EXEC`）与双绯红光刃防误触 `◼ HALT` 急停开关（`renderGuardedKillSwitch`）。
  - **45° 阶梯折线接缝 + 激光模型铭牌条**：发光斜刃 `renderDoglegSeam` 过渡至**非对称下层仪表架**——左侧主角 `BURN` 纯黑切角光键（`renderObsidianLightKey`，点击直达账本），中间无边框错落铭刻 `TTFT` / `TURN` / `TOOLS`，右侧紧凑切角 `CMP` / `CMD▾|HUD` 按键。
  - **认知相位色温锁定**：运行/阻塞态下激光指针、核心微光、准星、扫描线与状态指示随陀螺仪矿物色谱实时切换（`THINK` 朱红 / `TOOL` 矿物冰青 / `STREAM` 钨丝琥珀 / `BLOCKED` 余烬红），Context 扇区保持容量语义。
- **HARNESS 挂架舱（`harness_bay.js`）**：
  - **`65°` 倾角平行四边形纯黑挂架刃片**（`renderOrdnanceSwitchKey`：`SCT` `#84aca0` / `IMP` `#e35d3c` / `REV` `#cbd5e1`），亮边 + 底部光刃与活跃充能扫描线。
  - 简洁无图标 `10px` 纯黑激光狭缝弹匣胶囊（已落定胶囊退暗至矿物板岩 / 余烬铁锈）、无边框纯黑 `VFY` / `OVL` / `APPLY▸` 条、`20px` **HUD 弹匣瞄准读数条**（移出区域自动解锁）、实时 Worker 装甲展开与 `watchFolder` + 1s 详情弹窗。
- **NEURAL SKILLS 舱（`main.js` + `skill-tracker.ts`）**：
  - 齐平舱壁舱门：零加载时收束为静默待机微条（点击可展开/收起），加载 `SKILL.md` 后自动展开纯黑芯片架（`renderSkillChipShell`，支持 `full` / `partial` / `compacted`、`refsRead` `+N` 徽标与懒加载 Catalog / 单芯片 Hover Lenses）。
- **WORKSPACE 舱（`main.js`）**：
  - **Populated 状态**：零内染纯黑 **Diff Hull Treemap**，**热衰退律**（热点/选中 `#e35d3c` 亮边/顶刃 vs 落定 `#5c606b` 钛灰）、陀螺矿物增删光刃（`#84aca0` 新增 / `#c95956` 删除）、`20px` **实时瞄准读数条**、纯黑双层路径文件行与简洁 `10×8px` 激光狭缝指纹胶囊。
  - **Clean 状态**：静默纯黑哑光 `#040406` 盲板（同色微浮雕 `UNIT // XX` 钢印）。
- **统一纯黑 Chrome 与战术警戒联动**：
  - 纯黑 `#040406` 侧栏顶/底边框（`sidebar_chrome.js` + `titlebar_tabs.js`），激活标签页仅保留 `2px` 底部光刃（无渐变底晕），`PI-DECK` 与设置镜片内均集成紧凑 `MOTION` / `SOUND` 控制。
  - 全局 **战术警戒模式** 联动各舱壁与主球仪：`intercept`（`ask_user` / 阻塞子 Agent）与 `overdrive`（Context ≥ 80% 或 worker 报错）；统一弹窗（`deck_modals.js`）与折叠窄边轨迷你航电状态胶囊。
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
