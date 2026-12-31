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
- **Distinct Mecha Hardware Morphology (`mecha_shapes.js` + `lens_primitives.js`)**:
  - 3-layer progressive disclosure (*Dark Cockpit* silent baseline → interactive GPUI `HoverCard` optical lenses → `Popover`/Modal tactical lock) with zero explanatory prose clutter and unmistakable silhouette differentiation across every bay (`0px` hard corners, zero `.rounded(...)` boxes except tiny circular status dots).
  - **`SPACES` Top-Chamfered Sector Cartridges (`spaces_panel.js`)**: 30px industrial cartridges with 4px solid left color spine, top-right 45° chamfer, active bottom bus-bar glow, Git delta teeth, Worktree nesting, and right-outboard Space/Worktree Hover Lenses.
  - **`AGENTS` Slanted Unit Sync Pods (`main.js`)**: 36px parallelogram pods featuring bold unit callsign plates, live `speedHistory` ECG/heartbeat waves, 10-pip bilinear context fuel strips, and hover Mini-Cockpit Lenses (`[FOCUS]`, `[PIN]`, `[ABORT ◼]`).
- **3-Tier Monumental Mecha Core Visor (`fcs_visor.js`)**:
  - **FCS Master Switch Strip**: Recessed laser model plate (3px pulsing left blade + 3-bar stepped physical thinking indicator) paired with a 45° chamfered hatched **Armed Fire-Control Safety Toggle** (`PLAN ▾` / `EXEC ▾` / `DEEP ▾` Popover).
  - **Tier 1 · Upper 4-Ring Isotropic Gyro Core**: Enlarged 60-tooth aviation compass ring + 4 mechanical lock-claws, `reticle-watermark.svg` backdrop, 32 radial trapezoid armor power plates (`0..50%` fine / `50..100%` overdrive), 12 concentric curved `TO CMP` depleting headroom fuel plates, radial `CMP` locking claw, laser needle, and monumental `42–44px` readout flanked by **left (`tok/s`) & right (`cache %`) vertical calibrated HUD tapes**.
  - **Tier 2 · Dual-Channel Flight Black-Box Oscilloscope**: Full-width 50/50 split with real gradient-filled **TX Speed Mountain** (left) and **3-Rail Cognitive Phase Logic Analyzer** (right: Think vermilion / Tool sage / Stream amber).
  - **Tier 3 · Quad Micro-Instrument Strip**: Pure-graphic bare-number cells for **Burn** (`[$cost ◢]` + 5-bar Main vs Sub histogram, clicks into Cost Ledger), **TTFT Health Matrix** (6 discrete LEDs), **Tool Firepower** (`⚡ calls` + crimson `✕ errors` only when non-zero), and **Turn Chronometer** (`T#` + live elapsed timer while working).
  - Every zone wraps an interactive `HoverCard` optical lens (`[COMPACT]`, `[OPEN LEDGER ▸]`, latency/cache/freshness diagnostics).
- **HARNESS Armored Ordnance Bays (`harness_bay.js`)**:
  - **48px Dual-Chamfered Heavy Weapon Pods**: Custom `PathBuilder` vector mecha emblems (`SCT` radar sweep, `IMP` forged pincers, `REV` optical prism), top-right `+` sighting trigger mark, and 6-pip recessed bottom ammo/sortie rails; clicks open the task dispatch composer.
  - **Unit Magazine Strip & Live Worker Armor**: Stepped unit magazine blocks (`[◫]` Chrono Sequencer toggle, `[✕]` Purge), live worker expansion, DAG stage markers, blocked intercept strip, and unified Worker Hover Lenses.
  - **Live Worker Dossier Modal**: `watchFolder` + 1s timer, soft `ABORT ◼`, inline `STEER ▸` with closed-loop ack badges, `ask_user` decision preview, and 3 tabs (`Report` with `Quote to Main`, `Task`, `Files` with `Net`/`Latest` virtualized diff viewer).
- **NEURAL BAY · Cognitive Matrix & Loaded Skills Cartridge Rack (`main.js` + `skill-tracker.ts`)**:
  - **30-Cell Cognitive Duty-Cycle Matrix**: 2×15 discrete LED spectrum visualizing real `phaseHistory` share (`THINK` / `TOOL` / `STREAM`) with hover millisecond breakdown.
  - **Loaded Skills Cartridge Rack**: Semiconductor dual-chamfered micro-chips with left metallic contact pins distinguishing **`full`** (`❖` cool cyan), **`partial`** (`◈` amber, truncated `SKILL.md` read), and **`compacted`** (`◇` muted pre-compaction state), plus supporting `refsRead` `+N` badges.
  - **Top Ruler & Catalog Lens**: Shows `❖ full/total` and a micro-slot LED dot array; hovering opens the **Available Skills Catalog Lens** (1-click draft `/skill:<name>`), and hovering any loaded chip shows description, scope, load source, refs, path, and `[DRAFT /skill]` / `[LOAD NOW]` actions.
- **`TOUCHED` Bottom Deck · Diff Hull Treemap & Overflow Cargo Mosaic (`main.js`)**:
  - Anchored at the very bottom beneath the Neural Bay so the skill rack stays pinned in a stable sightline.
  - **Interactive Diff Hull Treemap**: Pixel-snapped binary-split armor mosaic weighted by churn, hot-turn top edge pulses, worker attribution corner badges, and an anchored bottom-right **hatched overflow cargo micro-matrix** (`+N ◢`) with real-data colored sub-cells and an interactive **Overflow Cargo Lens** (click any hidden file to view diff or expand all).
  - Compact 22px diff barcode file rows with actor filter Popover (`[N ▾]`), live 10-line colored **Live Diff Loupe** (`@` quote / full diff), overflow fingerprint strip, and a bottom **`02` mecha chassis stencil bay** that fills spare vertical space cleanly.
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
- **五区机甲形态分化（`mecha_shapes.js` + `lens_primitives.js`）**：
  - 三层渐进披露（*Dark Cockpit* 静默基态 → 可交互 GPUI `HoverCard` 光学镜片 → `Popover`/弹窗战术锁定），削减冗余说明文字，让每个分区拥有一眼可辨的专属硬件轮廓（全界面 `0px` 硬朗直角，仅正圆指示灯保留 `.rounded_full()`）。
  - **`SPACES` 顶切角扇区卡带（`spaces_panel.js`）**：30px 工业卡带（4px 左侧实心色脊 + 右上 45° 切角 + 激活底母线光带 + Git 同步齿 + Worktree 归组 + 悬停 Space/Worktree 镜片）。
  - **`AGENTS` 斜切联队同步荚舱（`main.js`）**：36px 平行四边形荚舱，内置大字机号牌、实时 `speedHistory` 心电波形、10 格离散 Context 油量点阵与悬停迷你座舱镜片（`[FOCUS]` / `[PIN]` / `[ABORT ◼]`）。
- **三层巨型全景主球仪（`fcs_visor.js`）**：
  - **FCS 总控条**：凹槽激光模型铭牌（3px 脉冲左刀片 + 3 格物理阶梯思维光柱）搭配 45° 斜纹 **火控安全拨片**（`PLAN ▾` / `EXEC ▾` / `DEEP ▾` Popover）。
  - **Tier 1 · 上层 4 轨正圆陀螺仪**：外扩 60 齿航空罗盘圈 + 4 枚机械锁止卡爪、`reticle-watermark.svg` 暗纹、32 片梯形动力装甲扇（`0..50%` 高精度 / `50..100%` 超载）、12 格同心弯弧 `TO CMP` 燃料块、`CMP` 径向锁止爪、激光指针与 `42–44px` 中心读数，左右贴合 **推力（`tok/s`）与缓存（`cache %`）垂直刻度标尺**。
  - **Tier 2 · 中层双通道飞行黑匣子示波台**：左右 50/50 全宽实时波形——左半渐变填充 **TX 推力山峰图**，右半 **3 轨认知相位数字逻辑分析仪**（朱红 `THINK` / 青绿 `TOOL` / 琥珀 `STREAM`）。
  - **Tier 3 · 下层无字四联微缩副仪**：**燃烧**（`[$cost ◢]` + 5 柱成本图，点击直达账本）、**TTFT 6 颗 LED 健康矩阵**、**工具火力**（`⚡ calls` + 仅报错时亮红 `✕ errors`）、**轮次秒表**（`T#` + 运行态计时），全区均挂载可交互 `HoverCard` 光学镜片。
- **HARNESS 重装武器挂架（`harness_bay.js`）**：
  - **48px 双切角装甲挂架**：定制 `PathBuilder` 矢量角色纹章（`SCT` 扫描雷达 / `IMP` 双刃锻造钳 / `REV` 光学菱镜）、右上 `+` 击发准星与底部 6 格弹药/出击计数格，点击打开任务派发弹窗。
  - **蜂群弹匣轨与实时装甲**：支持 `[◫]` Chrono Sequencer 时序视图切换、`[✕]` 一键清理只读窗格、DAG 阶段标记、阻塞拦截条与统一 Worker 悬停镜片。
  - **实时 Worker 二级窗口**：`watchFolder` + 1s 走表，支持 `ABORT ◼` 软中断、`STEER ▸` 纠偏与闭环回执、`ask_user` 预览及 `Report`（含 `Quote to Main`）/ `Task` / `Files`（`Net`/`Latest` Diff）三标签页。
- **NEURAL BAY · 认知算力矩阵与 Skill 神经芯片舱（`main.js` + `skill-tracker.ts`）**：
  - **30 格认知算力占比 LED 矩阵**：基于真实 `phaseHistory` 的 2×15 点阵光谱，悬停显示精确百分比与耗时。
  - **Skill 神经芯片插槽舱（取代原 7 日 Burn 柱图）**：双微切角半导体微芯片与左侧金属触针，精准区分 **`full`**（`❖` 冷青）、**`partial`**（`◈` 琥珀，截断读取 `SKILL.md`）与 **`compacted`**（`◇` 哑灰，压缩前旧加载），并带附属文档 `+N` 徽标。
  - **顶沿槽位标尺与目录镜片**：展示 `❖ full/total` 与微缩槽位 LED 点阵；悬停打开 **Available Skills Catalog 镜片**（点击一键填入 `/skill:<name>` 草稿），悬停芯片查看描述、作用域、来源、附属文件、路径与 `[DRAFT /skill]` / `[LOAD NOW]` 操作。
- **`TOUCHED` 置底战术舱 · Diff Hull Treemap 与斜纹溢出微矩阵（`main.js`）**：
  - 移至侧栏最底部，让上方的 Skill 芯片舱保持固定视觉锚点、不被改动列表挤飞。
  - **交互式 Diff Hull Treemap**：按像素对齐的二进制切分装甲热力矩阵，支持本轮热点脉冲边、子智能体归属角标，以及停靠在右下角的 **斜纹溢出货物微矩阵（`+N ◢`）**——用真实隐藏文件的着色微格点阵替代空洞黑砖，悬停浮出 **Overflow Cargo Lens** 可直达任意隐藏文件 Diff 或一键展开。
  - 22px 变更条码文件行（`[N ▾]` 归属筛选 Popover + 10 行着色 **Live Diff Loupe** + `@` 引用）+ 溢出指纹条 + 底部 `02` 机甲线框待机舱自然填满余量。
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
├── mod/pi-deck/                 # Herdr GPUI mod (main, fcs_visor, harness_bay, mecha_shapes, lens_primitives, spaces_panel, sidebar_chrome, icons/)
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
