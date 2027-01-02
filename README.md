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
- **Pure `#040406` Neutral Obsidian & Zero Fog (`lens_primitives.js` + `chrome_primitives.js`)**:
  - Exact match to pure carbon black `#040406` across chrome, cockpit, spaces, and bays.
  - Removed the `grain.png` overlay haze and all blue-cast slate hexes (`#161a24` / `#080a10` → neutral `#1d1d20` / `#040406`), pairing neutral bone/titanium inks with mineral accents.
- **Bauhaus Chronograph `Square + Circle` Grid & Magnetic Light-Beams (`fcs_visor.js` + `harness_bay.js` + `spaces_panel.js`)**:
  - Zero jagged `PathBuilder` polygons on UI buttons: flush orthogonal hairline-partitioned architectural grids (`PLAN | DEEP | EXEC`, `THK | EXE | STR`, `SCOUT | IMPLEMENT | REVIEW`, `COST | TTFT | TOOLS`, `S01 | S02 | +`) paired with `rounded_full()` precision circles and shared spring-animated magnetic sliding capsule beams.
  - `HALT` flips into a bold solid `#d94e47` inverted monolith block with `#040406` etched ink while armed.
- **MK-XIV // Event Horizon Cosmic Solar Eclipse Reactor (`mod/pi-deck/icons/eclipse/`, `mod/pi-deck/textures/`, `fcs_visor.js`)**:
  - Full-chamber deep-space nebula veil (`eclipse-cosmos-field.png`, `-23.5°` abyssal sapphire-teal + warm dust pockets, zero border seams) + dual-depth twinkling astronomical 4-point diffraction starfields (`starfield-far.svg` / `starfield-near.svg`, out-of-phase `5.4s` / `7.1s` breathing).
  - Volumetric asymmetric Solar Eclipse corona (`eclipse-corona-standby.png` pearl-jade Diamond Ring at `-132°`, `eclipse-corona-solar.png` bone-gold/amber/vermilion when active/gate, `eclipse-corona-critical.png` rose-ivory/crimson/garnet when `>=85%` or blocked) paired with concave spherical obsidian umbra occluder (`eclipse-umbra-core.png`) and razor-thin Einstein photon ring.
  - Three concentric orbits + harmonic multi-period celestial precession (no tilted/horizontal ecliptic or accretion-disc orbit):
    - **Orbit 1**: outer continuous `280°` context corona (`R=166`, `corona-01..48.svg`) using a **non-uniform logarithmic gravity-well scale** (`contextPctToOrbitRatio`, `K=14`): `0–40%` context occupies ~70% of the arc (`20%` at 12:00, `30%` at 1:00, `40%` at 1:50), paired with a **progressive eclipse taper** (`8.5px` full width tapering smoothly to `3.0px` past the 68% arc), three-stage chromatic rhythm (`#e35d3c` → `#e2744a` → `#e08b58` → `#c95956`), a diameter-synced tip pearl (`7px → 4.5px`), and `vernier-gravity-ticks.svg` radial vernier ticks.
    - **Orbit 2**: middle `TO COMPACT` remaining headroom ring (`R=143`, `compact-01..48.svg`, mineral jade `#84aca0` turning tungsten below 22% remaining, paired with `TO COMPACT` legend).
    - **Orbit 3**: inner motion orbit (`R=118`, `standby-moonlet.svg` `6.8s/rev` clockwise celestial moonlet + antipodal counter-arc in standby, switching to `comet-orbit.svg` `1.8s/rev` high-energy comet on ignition; comet hue tracks live phase).
    - **Outer & mid-gap celestial layers**: outer astrolabe (`celestial-astrolabe.svg`, `R=189`, `58s/rev`) and mid-gap dotted dust track & micro-satellites (`celestial-nodes.svg`, `R=154.5`, `29s/rev`).
  - Reproducible procedural asset generator: `scripts/generate-cosmic-reactor-assets.py` (`numpy` + `PIL` float64 with `±0.5/255` triangular dithering).
  - Four Leica viewfinder corner readouts (`TX`, `CACHE`, `TO COMPACT`, `CMP AT`) and a 3-column telemetry triad (`COST | TTFT | TOOLS`).
- **Harmonic Breathing, Capacitive Hover & Telemetry Kinetics (`MK-XIII`)**:
  - `sRGB` gamma-calibrated standby breathing (`opacity: 0.14 ↔ 1.0`, `2.8s–3.0s`) on the reactor breath bar/aura/arc pearls, brand & host dots, `STANDBY` mineral-jade lens, active magnetic beams, and loaded skill dots.
  - Capacitive spring pre-sense bars on hover for inactive space tabs, mode keys, ordnance switches, skills, and workspace summary bar (full-chamber reactor hover expands the center breath bar `26px → 46px`).
  - Live `● TX` pulse beacon, spinning `role-micro-orbit.svg` (`1.4s`) and charge bars on live sub-agents, and `.spring("width")` diff proportion bar in workspace — all GPU-native (0% idle JS wakeups).
- **`0` `HoverCard` Click-to-Open Lenses (`lens_primitives.js`)**:
  - Removed all 26 hover-auto popups across the sidebar; core metrics (`TX`, `CACHE`, `TO COMPACT`, `CMP AT`, model/thinking, role live counts, skill status, workspace summary) sit directly on panel surfaces.
  - Secondary details open on click via `wrapLazyPopoverLens` (zero construction cost while closed).
- **`O(1)` Workspace Summary Capsule (`WORKSPACE`)**:
  - Replaced the old treemap/file list with a constant `~14`-node `36px` summary capsule (`leadName`, `+N`, spring proportional add/del bar, `DIFF` pill) that opens up to 8 rows of changed files or the full `ALL DIFF` modal on click.
- **Pi Agent TUI v3, Skill Tracking & `/hud` Overlay (`extension/pi-deck-bridge/` + `themes/`)**:
  - Matching `grays-vermilion` theme across Pi 1.12 and Herdr, single-line header with `❖ <skill>` badges (`full` / `partial` / `compacted`), quiet idle / dynamic active editor rails, graphic footer (`CMP` pin + `TO CMP` fuel gauge), tool-call glyphs, `[SKILL]` cartridge headers, and the floating `/hud` overlay.
- **Unified Chrome, Cost Ledger & Notifications**:
  - Full-window multi-part chrome (`part: "top" | "spaces" | "foot" | "tabs" | "pane"`), cross-session **Cost & Cache Ledger** (`TODAY`/`7D`/`30D`/`ALL`), edge-triggered Herdr notifications with optional sound cues (`pi-deck.sound`), `/cockpit-ui [full|minimal|off|toggle]`, and title sync via `"pi-deck.title"` in `~/.config/herdr-app/shared.json`.

### 中文
- **纯 `#040406` 中性黑曜石与零雾化（`lens_primitives.js` + `chrome_primitives.js`）**：
  - 侧栏、外框、Spaces 与各舱位统一对齐纯碳黑 `#040406`。
  - 移除 `grain.png` 叠加雾层与所有偏蓝板岩色值（`#161a24` / `#080a10` → 中性 `#1d1d20` / `#040406`），以中性骨白/钛灰字阶搭配矿物强调色。
- **包豪斯计时码表「方+圆」网格与磁吸光束（`fcs_visor.js` + `harness_bay.js` + `spaces_panel.js`）**：
  - UI 按键彻底告别锯齿 `PathBuilder` 多边形：采用齐平正交细线建筑网格（`PLAN | DEEP | EXEC`、`THK | EXE | STR`、`SCOUT | IMPLEMENT | REVIEW`、`COST | TTFT | TOOLS`、`S01 | S02 | +`），搭配 `rounded_full()` 精密圆形与共享弹簧磁吸滑动胶囊光束。
  - `HALT` 在就绪态翻转为醒目的 `#d94e47` 反白实心块配 `#040406` 镂刻文字。
- **MK-XIV // 视界深空日全食反应堆（`mod/pi-deck/icons/eclipse/`、`mod/pi-deck/textures/`、`fcs_visor.js`）**：
  - 全腔深空星云帷幕（`eclipse-cosmos-field.png`，`-23.5°` 深渊蓝青叠加暖尘袋，零边界接缝）+ 双层异相闪烁天文四角衍射星场（`starfield-far.svg` / `starfield-near.svg`，`5.4s` / `7.1s` 呼吸周期）。
  - 体积感非对称日全食日冕（`eclipse-corona-standby.png` `-132°` 珍珠玉绿钻石环、`eclipse-corona-solar.png` 运行/门控态骨金-琥珀-朱红、`eclipse-corona-critical.png` `>=85%` 或阻塞态玫白-绯红-石榴红），叠加凹球面黑曜石本影遮挡盘（`eclipse-umbra-core.png`）与发丝级爱因斯坦光子环。
  - 三重同心轨道 + 谐波多周期天体进动（按设计精简已移除倾斜/水平黄道或吸积盘轨道）：
    - **Orbit 1**：外圈连续 `280°` 上下文日冕环（`R=166`，`corona-01..48.svg`），采用**非均匀对数引力刻度**（`contextPctToOrbitRatio`，`K=14`）：`0–40%` 上下文占据约 `70%` 弧长（`20%` 位于 `12:00` 顶死点、`30%` 位于 `1:00`、`40%` 位于 `1:50`），叠加**星蚀渐细尾翼**（前 `68%` 弧长保持 `8.5px` 饱满电晕，之后平滑收束至 `3.0px`）、三阶色温节奏（`#e35d3c` → `#e2744a` → `#e08b58` → `#c95956`）、随渐细同步收束的流光珠（`7px → 4.5px`），以及外缘 `vernier-gravity-ticks.svg` 游标引力刻度。
    - **Orbit 2**：中圈 `TO COMPACT` 剩余裕量环（`R=143`，`compact-01..48.svg`，矿物玉绿 `#84aca0`，剩余低于 22% 时转钨丝琥珀，配 `TO COMPACT` 图例）。
    - **Orbit 3**：内圈运动轨道（`R=118`，待机运行 `standby-moonlet.svg` `6.8s/圈` 顺时针天体小月与对径反弧；点火时切换为 `comet-orbit.svg` `1.8s/圈` 高能彗星；彗星色相实时映射当前执行阶段）。
    - **外层与中缝天体层**：外圈星盘（`celestial-astrolabe.svg`，`R=189`，`58s/圈`）与中缝点状星尘轨及微卫星（`celestial-nodes.svg`，`R=154.5`，`29s/圈`）。
  - 可复现程序化资产生成脚本：`scripts/generate-cosmic-reactor-assets.py`（`numpy` + `PIL` float64 浮点管线 + `±0.5/255` 三角抖动）。
  - 四角徕卡取景器读数（`TX`、`CACHE`、`TO COMPACT`、`CMP AT`）与三列遥测读数条（`COST | TTFT | TOOLS`）。
- **谐波呼吸、电容悬停与遥测动效（`MK-XIII`）**：
  - 反应堆呼吸条/光晕/弧珠、品牌与主机圆点、`STANDBY` 玉绿指示镜片、激活磁吸光束及已加载技能点均采用 `sRGB` 伽马校准待机呼吸（`opacity: 0.14 ↔ 1.0`，`2.8s–3.0s`）。
  - 未激活空间标签、模式键、挂架开关、技能芯片与工作区摘要条支持悬停电容弹簧预感应条（悬停整个反应堆主腔时中心呼吸条由 `26px` 展开至 `46px`）。
  - 实时 `● TX` 脉冲信标、运行态子智能体旋转 `role-micro-orbit.svg`（`1.4s`）与充能条、工作区 `.spring("width")` 增删比例条——全部原生 GPU 驱动（待机 0% JS 唤醒）。
- **`0` `HoverCard` 点击展开镜片（`lens_primitives.js`）**：
  - 移除全侧栏全部 26 处悬停自动弹窗；核心指标（`TX`、`CACHE`、`TO COMPACT`、`CMP AT`、模型/思考档位、角色实时计数、技能状态、工作区摘要）直接铭刻于面板表面。
  - 次要详情通过 `wrapLazyPopoverLens` 点击展开（关闭态零构建开销）。
- **`O(1)` 工作区摘要胶囊（`WORKSPACE`）**：
  - 以恒定约 `14` 节点的 `36px` 摘要胶囊（`leadName`、`+N`、弹簧比例增删条、`DIFF` 胶囊）取代旧版 Treemap 与长文件列表，点击可展开最多 8 行变更文件或打开完整 `ALL DIFF` 弹窗。
- **Pi Agent TUI v3、Skill 追踪与 `/hud` 浮窗（`extension/pi-deck-bridge/` + `themes/`）**：
  - 双端统一的 `grays-vermilion` 主题、单行 Header 内置 `❖ <skill>` 徽标（`full` / `partial` / `compacted`）、待机静默/运行点亮 Editor 边框、图形化 Footer（`CMP` 卡针 + `TO CMP` 油量槽）、工具分类符、`[SKILL]` 装载头以及 `/hud` 浮窗。
- **统一 Chrome、账本与通知**：
  - 单 Mod 多 `part` 接管全窗口 Chrome（`top` / `spaces` / `foot` / `tabs` / `pane`）、跨会话 **Cost & Cache Ledger**（`TODAY`/`7D`/`30D`/`ALL`）、边沿触发原生通知与可选微声学提示（`pi-deck.sound`）、`/cockpit-ui [full|minimal|off|toggle]`，标题同步 `~/.config/herdr-app/shared.json` 中的 `"pi-deck.title"`。

---

## Repository Structure / 目录结构

```text
pi-deck/
├── mod/pi-deck/                 # Herdr GPUI mod (main, chrome_primitives, fcs_visor, harness_bay, mecha_shapes, lens_primitives, spaces_panel, sidebar_chrome)
│   ├── icons/eclipse/           # Eclipse corona/compact arcs, celestial-astrolabe.svg, celestial-nodes.svg, starfield-far/near.svg, standby-moonlet.svg, comet-orbit.svg, vernier-gravity-ticks.svg
│   └── textures/                # eclipse-cosmos-field.png, eclipse-corona-{standby,solar,critical}.png, eclipse-umbra-core.png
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
│   ├── generate-cosmic-reactor-assets.py # Procedural MK-XIV nebula, corona & umbra texture generator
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
