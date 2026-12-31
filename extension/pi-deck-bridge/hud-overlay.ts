import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import {
  type Component,
  matchesKey,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";
import {
  type AvionicsThemeLike,
  computeCompactionBudget,
  phaseToneToken,
  renderBrailleOscilloscope,
  renderDiffRatioBar,
  renderGradientRule,
  renderSegmentedFuelGauge,
} from "./tui-avionics.ts";

export interface HudTouchedFileItem {
  path: string;
  added: number;
  removed: number;
}

export interface HudTierItem {
  cmdName: string;
  active: boolean;
}

export interface HudOverlaySnapshot {
  deckTitle: string;
  terminalId: string;
  modelId: string;
  provider: string;
  thinkingLevel: string;
  phase: string;
  isWorking: boolean;
  tokens: number | null;
  contextWindow: number | null;
  percent: number | null;
  reserveTokens: number | null;
  compactionEnabled: boolean;
  tokPerSec: number | null;
  cacheHitPct: number | null;
  totalCost: number;
  speedHistory: ReadonlyArray<number>;
  liveWorkerCount: number;
  touchedFiles: ReadonlyArray<HudTouchedFileItem>;
  tiers: ReadonlyArray<HudTierItem>;
}

export type HudOverlayAction =
  | { type: "tier"; cmdName: string }
  | { type: "compact" };

function fmtTok(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${m >= 10 ? Math.round(m) : m.toFixed(1)}M`;
  }
  if (n >= 1_000) {
    const k = n / 1_000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(k >= 10 ? 0 : 1)}k`;
  }
  return String(Math.round(n));
}

function padExact(text: string, width: number): string {
  if (width <= 0) return "";
  const w = visibleWidth(text);
  if (w === width) return text;
  if (w > width) return truncateToWidth(text, width, "…");
  return text + " ".repeat(width - w);
}

function bold(theme: AvionicsThemeLike, text: string): string {
  return typeof theme.bold === "function" ? theme.bold(text) : text;
}

function renderDualRateHudTachometer(
  pct: number | null,
  compactAtPct: number | null,
  innerW: number,
  theme: AvionicsThemeLike,
): { barLine: string; scaleLine: string } {
  const safeW = Math.max(24, innerW);
  const fineCols = Math.max(12, Math.floor((safeW - 1) * 0.72));
  const coarseCols = Math.max(4, safeW - 1 - fineCols);
  const hasPct = typeof pct === "number" && Number.isFinite(pct);
  const clamped = hasPct ? Math.max(0, Math.min(100, pct)) : 0;
  const gate = typeof compactAtPct === "number" && Number.isFinite(compactAtPct) ? compactAtPct : 50;

  const pctToCol = (p: number): number => {
    const cp = Math.max(0, Math.min(100, p));
    if (cp <= 50) {
      return Math.min(fineCols - 1, Math.round((cp / 50) * (fineCols - 1)));
    }
    return fineCols + 1 + Math.min(coarseCols - 1, Math.round(((cp - 50) / 50) * (coarseCols - 1)));
  };

  const needleCol = hasPct && clamped > 0 ? pctToCol(clamped) : -1;
  const gateCol =
    typeof compactAtPct === "number" && Number.isFinite(compactAtPct) && compactAtPct > 5 && compactAtPct <= 95
      ? pctToCol(compactAtPct)
      : -1;

  let bar = "";
  for (let col = 0; col < safeW; col++) {
    if (col === fineCols) {
      bar += theme.fg("muted", "│");
      continue;
    }
    const cellPct =
      col < fineCols
        ? ((col + 0.5) / fineCols) * 50
        : 50 + ((col - fineCols - 0.5) / coarseCols) * 50;
    const isLit = hasPct && clamped > 0 && cellPct <= clamped;
    const tone =
      cellPct >= gate ? "error" : cellPct >= gate * 0.78 ? "warning" : "accent";
    if (col === needleCol) {
      bar += bold(theme, theme.fg("toolTitle", "┃"));
    } else if (isLit) {
      bar += theme.fg(tone, "█");
    } else {
      bar += theme.fg("border", col > fineCols ? "░" : "▒");
    }
  }

  // Scale & amber ▲ compaction gate marker line
  const chars = new Array<string>(safeW).fill(" ");
  const placeLabel = (pos: number, lbl: string) => {
    if (pos < 0 || pos + lbl.length > safeW) return;
    for (let i = 0; i < lbl.length; i++) chars[pos + i] = lbl[i]!;
  };
  placeLabel(0, "0");
  placeLabel(Math.max(1, Math.floor(fineCols * 0.5) - 1), "25");
  placeLabel(Math.max(0, fineCols - 1), "50");
  placeLabel(Math.max(fineCols + 1, safeW - 3), "100");

  let scaleLine = "";
  for (let i = 0; i < safeW; i++) {
    if (i === gateCol) {
      scaleLine += theme.fg("warning", "▲");
    } else {
      const ch = chars[i]!;
      scaleLine += ch === " " ? " " : theme.fg("dim", ch);
    }
  }

  return { barLine: bar, scaleLine };
}

export function renderHudOverlayLines(
  snap: HudOverlaySnapshot,
  width: number,
  theme: AvionicsThemeLike,
): string[] {
  const safeW = Math.max(44, width);
  const innerW = safeW - 4; // "│ " + inner + " │"
  const border = (s: string) => theme.fg("border", s);
  const accent = (s: string) => theme.fg("accent", s);
  const dim = (s: string) => theme.fg("dim", s);
  const muted = (s: string) => theme.fg("muted", s);
  const ink = (s: string) => theme.fg("toolTitle", s);

  const frameRow = (content: string): string =>
    border("│ ") + padExact(content, innerW) + border(" │");

  const budget = computeCompactionBudget({
    tokens: snap.tokens,
    contextWindow: snap.contextWindow,
    reserveTokens: snap.reserveTokens,
    compactionEnabled: snap.compactionEnabled,
  });

  const phaseToken = phaseToneToken(snap.phase, false);
  const phaseLabel = snap.isWorking ? snap.phase.toUpperCase() : "STANDBY";

  // Top frame
  const title =
    accent("◈ ") +
    bold(theme, ink("PI-DECK // TACTICAL HUD")) +
    (snap.terminalId ? muted(` [${snap.terminalId}]`) : "");
  const rightStatus =
    theme.fg(phaseToken, `● ${phaseLabel}`) +
    dim(" · ") +
    ink(snap.thinkingLevel.toUpperCase());
  const topTitleW = visibleWidth(title);
  const topRightW = visibleWidth(rightStatus);
  const topFillW = Math.max(1, safeW - 4 - topTitleW - topRightW);
  const topFrame =
    accent("┌─ ") +
    title +
    " " +
    renderGradientRule(Math.max(1, topFillW - 2), "accent", "border", theme) +
    " " +
    rightStatus +
    accent(" ─┐");

  const lines: string[] = [truncateToWidth(topFrame, safeW, "")];

  // Identity row
  const idLeft = `${bold(theme, ink(snap.modelId || "unknown"))}  ${dim(snap.provider.toUpperCase())}`;
  const idRight =
    snap.liveWorkerCount > 0
      ? theme.fg("warning", `◆ ${snap.liveWorkerCount} LIVE WORKERS`)
      : dim("SOLO FLIGHT");
  const idGap = Math.max(1, innerW - visibleWidth(idLeft) - visibleWidth(idRight));
  lines.push(frameRow(idLeft + " ".repeat(idGap) + idRight));
  lines.push(frameRow(renderGradientRule(innerW, "accent", "border", theme)));

  // Section 1: Dual-rate Context Tachometer + 12-cell TO CMP Fuel Gauge
  const pctStr =
    typeof snap.percent === "number" && Number.isFinite(snap.percent)
      ? `${snap.percent.toFixed(1)}%`
      : "—";
  const ctxHeadLeft =
    accent("▸ ") +
    bold(theme, ink("CONTEXT REACTOR")) +
    `  ${bold(theme, theme.fg(budget.isOverGate ? "error" : "toolTitle", pctStr))}` +
    dim(`  ${fmtTok(snap.tokens)} / ${fmtTok(snap.contextWindow)}`);
  const ctxHeadRight = budget.hasCustomGate && budget.compactAtPct !== null
    ? theme.fg("warning", `CMP ${Math.round(budget.compactAtPct)}% (${fmtTok(budget.compactAtTokens)})`)
    : dim("AUTO");
  const ctxGap = Math.max(1, innerW - visibleWidth(ctxHeadLeft) - visibleWidth(ctxHeadRight));
  lines.push(frameRow(ctxHeadLeft + " ".repeat(ctxGap) + ctxHeadRight));

  const tach = renderDualRateHudTachometer(snap.percent, budget.compactAtPct, innerW, theme);
  lines.push(frameRow(tach.barLine));
  lines.push(frameRow(tach.scaleLine));

  // 12-cell depleting TO CMP fuel strip
  const fuelPct = budget.hasCustomGate
    ? budget.toCompactPct
    : typeof snap.percent === "number"
      ? Math.max(0, Math.min(100, 100 - snap.percent))
      : null;
  const fuelTone = budget.isOverGate
    ? "error"
    : fuelPct !== null && fuelPct <= 22
      ? "warning"
      : "mdCode";
  const fuelLabel = budget.isOverGate ? "OVER CMP" : budget.hasCustomGate ? "TO CMP  " : "FREE    ";
  const fuelVal = budget.isOverGate
    ? `+${fmtTok(budget.spilloverTokens)}`
    : budget.hasCustomGate
      ? fmtTok(budget.toCompactTokens)
      : snap.contextWindow && snap.tokens !== null
        ? fmtTok(Math.max(0, snap.contextWindow - snap.tokens))
        : "—";
  const fuelCells = renderSegmentedFuelGauge(fuelPct, 12, fuelTone, theme, true);
  const fuelRowLeft = `${theme.fg(fuelTone, "▪")} ${muted(fuelLabel)} ${fuelCells}`;
  const fuelRowRight = bold(theme, theme.fg(fuelTone, fuelVal)) + (fuelPct !== null ? dim(` (${Math.round(fuelPct)}%)`) : "");
  const fuelGap = Math.max(1, innerW - visibleWidth(fuelRowLeft) - visibleWidth(fuelRowRight));
  lines.push(frameRow(fuelRowLeft + " ".repeat(fuelGap) + fuelRowRight));

  lines.push(frameRow(renderGradientRule(innerW, "border", "border", theme)));

  // Section 2: 3-row Braille Throughput Oscilloscope + Live Telemetry Stack
  const oscHeadLeft = accent("▸ ") + bold(theme, ink("THROUGHPUT OSCILLOSCOPE"));
  const peakSpeed = snap.speedHistory.length > 0 ? Math.max(...snap.speedHistory, snap.tokPerSec ?? 0) : (snap.tokPerSec ?? 0);
  const oscHeadRight = peakSpeed > 0 ? dim(`PEAK ${Math.round(peakSpeed)} tok/s`) : dim("IDLE");
  const oscGap = Math.max(1, innerW - visibleWidth(oscHeadLeft) - visibleWidth(oscHeadRight));
  lines.push(frameRow(oscHeadLeft + " ".repeat(oscGap) + oscHeadRight));

  const rightStackW = Math.min(24, Math.max(18, Math.floor(innerW * 0.36)));
  const oscCols = Math.max(12, innerW - rightStackW - 3);
  const oscSamples =
    snap.tokPerSec && snap.tokPerSec > 0
      ? [...snap.speedHistory, snap.tokPerSec]
      : snap.speedHistory;
  const oscRows = renderBrailleOscilloscope(oscSamples, oscCols, 3, phaseToken, theme);
  const statLines = [
    `${dim("SPEED ")} ${bold(theme, ink(snap.tokPerSec ? `${Math.round(snap.tokPerSec)} tok/s` : "—"))}`,
    `${dim("CACHE ")} ${theme.fg("mdCode", snap.cacheHitPct !== null ? `${Math.round(snap.cacheHitPct)}%` : "—")}`,
    `${dim("BURN  ")} ${bold(theme, ink(`$${snap.totalCost.toFixed(2)}`))}`,
  ];
  for (let r = 0; r < 3; r++) {
    lines.push(frameRow(`${oscRows[r]} ${border("│")} ${statLines[r]}`));
  }

  // Section 3: Touched Files Heat Strip (if any)
  if (snap.touchedFiles.length > 0) {
    lines.push(frameRow(renderGradientRule(innerW, "border", "border", theme)));
    lines.push(
      frameRow(
        accent("▸ ") +
          bold(theme, ink(`TOUCHED FILES (${snap.touchedFiles.length})`)),
      ),
    );
    for (const f of snap.touchedFiles.slice(0, 4)) {
      const bar = renderDiffRatioBar(f.added, f.removed, 8, theme);
      const stats = `${theme.fg("success", `+${f.added}`)} ${theme.fg("error", `-${f.removed}`)} ${bar}`;
      const pathBudget = Math.max(10, innerW - visibleWidth(stats) - 2);
      const p = truncateToWidth(f.path, pathBudget, "…");
      const gap = Math.max(1, innerW - visibleWidth(p) - visibleWidth(stats));
      lines.push(frameRow(`${muted(p)}${" ".repeat(gap)}${stats}`));
    }
  }

  // Bottom action bar
  const tierHints = snap.tiers
    .slice(0, 3)
    .map((t, idx) =>
      t.active
        ? bold(theme, accent(`[${idx + 1}] /${t.cmdName}`))
        : muted(`[${idx + 1}] /${t.cmdName}`),
    )
    .join("  ");
  const actionHints = [tierHints, muted("[C] Compact"), dim("[Esc/Q] Close")]
    .filter(Boolean)
    .join("  ");
  const botFillW = Math.max(1, safeW - 4 - visibleWidth(actionHints));
  const botFrame =
    accent("└─ ") +
    actionHints +
    " " +
    renderGradientRule(Math.max(1, botFillW - 1), "border", "accent", theme) +
    accent("┘");
  lines.push(truncateToWidth(botFrame, safeW, ""));

  return lines;
}

export class TacticalHudOverlay implements Component {
  private readonly getSnapshot: () => HudOverlaySnapshot;
  private readonly theme: AvionicsThemeLike;
  private readonly keybindings: KeybindingsManager;
  private readonly done: (action: HudOverlayAction | null) => void;
  private cachedWidth = 0;
  private cachedLines: string[] | null = null;

  constructor(opts: {
    getSnapshot: () => HudOverlaySnapshot;
    theme: AvionicsThemeLike;
    keybindings: KeybindingsManager;
    done: (action: HudOverlayAction | null) => void;
  }) {
    this.getSnapshot = opts.getSnapshot;
    this.theme = opts.theme;
    this.keybindings = opts.keybindings;
    this.done = opts.done;
  }

  render(width: number): string[] {
    if (this.cachedLines && this.cachedWidth === width) {
      return this.cachedLines;
    }
    this.cachedWidth = width;
    this.cachedLines = renderHudOverlayLines(this.getSnapshot(), width, this.theme);
    return this.cachedLines;
  }

  handleInput(data: string): void {
    if (
      this.keybindings.matches(data, "tui.select.cancel") ||
      matchesKey(data, "escape") ||
      data === "q" ||
      data === "Q"
    ) {
      this.done(null);
      return;
    }
    const snap = this.getSnapshot();
    if (data === "1" || data === "2" || data === "3") {
      const idx = Number(data) - 1;
      const tier = snap.tiers[idx];
      if (tier) {
        this.done({ type: "tier", cmdName: tier.cmdName });
      }
      return;
    }
    if (data === "c" || data === "C") {
      this.done({ type: "compact" });
    }
  }

  invalidate(): void {
    this.cachedWidth = 0;
    this.cachedLines = null;
  }
}
