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
  renderDispatchMagazine,
  renderGradientRule,
  renderSegmentedFuelGauge,
} from "./tui-avionics.ts";
import type { TelemetrySkillsSnapshot } from "./skill-tracker.ts";

export interface HudTouchedFileItem {
  path: string;
  added: number;
  removed: number;
}

export interface HudTierItem {
  cmdName: string;
  active: boolean;
}

export interface HudWorkerItem {
  role: string;
  status?: string;
}

export interface HudPhaseHistoryItem {
  phase: string;
  startedAt: number;
  endedAt: number | null;
  toolName?: string;
}

export interface HudPhaseDutyCycle {
  thinkPct: number;
  toolPct: number;
  streamPct: number;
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
  phaseHistory?: ReadonlyArray<HudPhaseHistoryItem>;
  phaseDutyCycle?: HudPhaseDutyCycle;
  liveWorkerCount: number;
  workers?: ReadonlyArray<HudWorkerItem>;
  touchedFiles: ReadonlyArray<HudTouchedFileItem>;
  tiers: ReadonlyArray<HudTierItem>;
  skills?: TelemetrySkillsSnapshot;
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

function normalizeDutyCycleTriplet(rawThink: number, rawTool: number, rawStream: number): HudPhaseDutyCycle | null {
  const safeT = Number.isFinite(rawThink) && rawThink > 0 ? rawThink : 0;
  const safeO = Number.isFinite(rawTool) && rawTool > 0 ? rawTool : 0;
  const safeS = Number.isFinite(rawStream) && rawStream > 0 ? rawStream : 0;
  const total = safeT + safeO + safeS;
  if (total <= 0) return null;

  let thinkPct = Math.round((safeT / total) * 100);
  let toolPct = Math.round((safeO / total) * 100);
  let streamPct = Math.round((safeS / total) * 100);
  const diff = 100 - (thinkPct + toolPct + streamPct);
  if (diff !== 0) {
    if (thinkPct >= toolPct && thinkPct >= streamPct) thinkPct = Math.max(0, thinkPct + diff);
    else if (toolPct >= thinkPct && toolPct >= streamPct) toolPct = Math.max(0, toolPct + diff);
    else streamPct = Math.max(0, streamPct + diff);
  }
  return { thinkPct, toolPct, streamPct };
}

export function computePhaseDutyCycle(
  snap: Pick<HudOverlaySnapshot, "phaseDutyCycle" | "phaseHistory" | "isWorking">,
  now = Date.now(),
): HudPhaseDutyCycle | null {
  if (snap.phaseDutyCycle) {
    return normalizeDutyCycleTriplet(
      snap.phaseDutyCycle.thinkPct,
      snap.phaseDutyCycle.toolPct,
      snap.phaseDutyCycle.streamPct,
    );
  }
  const history = snap.phaseHistory;
  if (!Array.isArray(history) || history.length === 0) return null;

  let thinkMs = 0;
  let toolMs = 0;
  let streamMs = 0;
  for (const entry of history) {
    if (!entry || typeof entry.startedAt !== "number" || !Number.isFinite(entry.startedAt)) continue;
    const end =
      typeof entry.endedAt === "number" && Number.isFinite(entry.endedAt) && entry.endedAt >= entry.startedAt
        ? entry.endedAt
        : snap.isWorking
          ? Math.max(entry.startedAt, now)
          : entry.startedAt;
    const dur = Math.max(0, end - entry.startedAt);
    if (dur <= 0) continue;
    if (entry.phase === "thinking" || entry.phase === "compacting") {
      thinkMs += dur;
    } else if (entry.phase === "tool" || entry.phase === "waiting_sub") {
      toolMs += dur;
    } else if (entry.phase === "streaming") {
      streamMs += dur;
    }
  }
  return normalizeDutyCycleTriplet(thinkMs, toolMs, streamMs);
}

function renderPhaseDutyCycle(
  duty: HudPhaseDutyCycle,
  innerW: number,
  theme: AvionicsThemeLike,
): { legendLine: string; barLine: string } {
  const safeW = Math.max(12, innerW);
  const ink = (s: string) => theme.fg("toolTitle", s);
  const muted = (s: string) => theme.fg("muted", s);

  const channels = [
    { key: "think", label: "THINK", pct: duty.thinkPct, token: "accent", glyph: "█" },
    { key: "tool", label: "TOOL", pct: duty.toolPct, token: "mdCode", glyph: "▓" },
    { key: "stream", label: "STREAM", pct: duty.streamPct, token: "warning", glyph: "█" },
  ] as const;

  const active = channels.filter((c) => c.pct > 0);
  let barLine = "";
  if (active.length === 0) {
    barLine = theme.fg("border", "░".repeat(safeW));
  } else {
    const sumPct = active.reduce((acc, c) => acc + c.pct, 0) || 100;
    const cols = active.map((c) => Math.max(1, Math.round((c.pct / sumPct) * safeW)));
    let delta = safeW - cols.reduce((acc, n) => acc + n, 0);
    while (delta !== 0) {
      let bestIdx = 0;
      for (let i = 1; i < cols.length; i++) {
        if (delta > 0 ? active[i]!.pct > active[bestIdx]!.pct : cols[i]! > cols[bestIdx]!) {
          bestIdx = i;
        }
      }
      if (delta < 0 && cols[bestIdx]! <= 1) break;
      cols[bestIdx] = cols[bestIdx]! + (delta > 0 ? 1 : -1);
      delta += delta > 0 ? -1 : 1;
    }
    barLine = active.map((c, i) => theme.fg(c.token, c.glyph.repeat(Math.max(0, cols[i]!)))).join("");
  }

  const legendLeft = muted("DUTY");
  const legendRight = channels
    .map((c) => `${theme.fg(c.token, c.glyph)} ${ink(c.label)} ${muted(`${c.pct}%`)}`)
    .join("  ");
  const gap = Math.max(1, safeW - visibleWidth(legendLeft) - visibleWidth(legendRight));
  const legendLine =
    visibleWidth(legendLeft) + visibleWidth(legendRight) + 1 <= safeW
      ? legendLeft + " ".repeat(gap) + legendRight
      : legendRight;

  return { legendLine, barLine };
}

export function renderHudOverlayLines(
  snap: HudOverlaySnapshot,
  width: number,
  theme: AvionicsThemeLike,
): string[] {
  const safeW = Math.max(44, width);
  const innerW = safeW - 2; // "▍ " + inner (borderless optical lens)
  const border = (s: string) => theme.fg("border", s);
  const accent = (s: string) => theme.fg("accent", s);
  const dim = (s: string) => theme.fg("dim", s);
  const muted = (s: string) => theme.fg("muted", s);
  const ink = (s: string) => theme.fg("toolTitle", s);

  const phaseToken = phaseToneToken(snap.phase, false);
  const phaseLabel = snap.isWorking ? snap.phase.toUpperCase() : "IDLE";
  const lensRow = (content: string, bladeToken = "border"): string =>
    theme.fg(bladeToken, "▍") + " " + padExact(content, innerW);

  const budget = computeCompactionBudget({
    tokens: snap.tokens,
    contextWindow: snap.contextWindow,
    reserveTokens: snap.reserveTokens,
    compactionEnabled: snap.compactionEnabled,
  });

  // Top optical gradient ruler (borderless lens, no 4-sided box chrome)
  const lines: string[] = [renderGradientRule(safeW, "accent", "border", theme, "━")];

  // Header strip
  const title =
    bold(theme, ink("PI-DECK")) +
    (snap.terminalId ? dim(` · ${snap.terminalId}`) : "");
  const thinkUpper = (snap.thinkingLevel || "off").toUpperCase();
  const thinkPlate = thinkUpper !== "OFF" ? dim(" · ") + ink(`[${thinkUpper}]`) : "";
  const rightStatus = theme.fg(phaseToken, `● ${phaseLabel}`) + thinkPlate;
  const headGap = Math.max(1, innerW - visibleWidth(title) - visibleWidth(rightStatus));
  lines.push(lensRow(title + " ".repeat(headGap) + rightStatus, "accent"));

  // Identity + magazine worker summary
  const idLeft = `${muted(snap.modelId || "unknown")}${snap.provider ? dim(` · ${snap.provider}`) : ""}`;
  const workerMag =
    Array.isArray(snap.workers) && snap.workers.length > 0
      ? renderDispatchMagazine(snap.workers, theme, 5)
      : snap.liveWorkerCount > 0
        ? theme.fg("warning", `▮ ×${snap.liveWorkerCount}`)
        : "";
  const idGap = Math.max(1, innerW - visibleWidth(idLeft) - visibleWidth(workerMag));
  lines.push(lensRow(workerMag ? idLeft + " ".repeat(idGap) + workerMag : idLeft, "border"));
  lines.push(renderGradientRule(safeW, "border", "border", theme));

  // Section 1: Dual-rate Context tachometer + 6-cell fuel gauge
  const pctStr =
    typeof snap.percent === "number" && Number.isFinite(snap.percent)
      ? `${snap.percent.toFixed(1)}%`
      : "—";
  const ctxHeadLeft =
    bold(theme, theme.fg(budget.isOverGate ? "error" : "toolTitle", pctStr)) +
    muted(`  ${fmtTok(snap.tokens)} / ${fmtTok(snap.contextWindow)}`);
  const ctxHeadRight = budget.hasCustomGate && budget.compactAtPct !== null
    ? theme.fg("warning", `▲ ${Math.round(budget.compactAtPct)}% (${fmtTok(budget.compactAtTokens)})`)
    : "";
  const ctxGap = Math.max(1, innerW - visibleWidth(ctxHeadLeft) - visibleWidth(ctxHeadRight));
  lines.push(lensRow(ctxHeadRight ? ctxHeadLeft + " ".repeat(ctxGap) + ctxHeadRight : ctxHeadLeft, budget.isOverGate ? "error" : "accent"));

  const tach = renderDualRateHudTachometer(snap.percent, budget.compactAtPct, innerW, theme);
  lines.push(lensRow(tach.barLine));
  lines.push(lensRow(tach.scaleLine));

  // 6-cell depleting fuel gauge aligned with sidebar & footer geometry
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
  const fuelLabel = budget.isOverGate ? "OVER" : "FUEL";
  const fuelVal = budget.isOverGate
    ? `+${fmtTok(budget.spilloverTokens)}`
    : budget.hasCustomGate
      ? fmtTok(budget.toCompactTokens)
      : snap.contextWindow && snap.tokens !== null
        ? fmtTok(Math.max(0, snap.contextWindow - snap.tokens))
        : "—";
  const fuelCells = renderSegmentedFuelGauge(fuelPct, 6, fuelTone, theme);
  const fuelRowLeft = `${muted(fuelLabel)}  ${fuelCells}`;
  const fuelRowRight =
    bold(theme, theme.fg(fuelTone, fuelVal)) +
    (fuelPct !== null ? dim(` ${Math.round(fuelPct)}%`) : "");
  const fuelGap = Math.max(1, innerW - visibleWidth(fuelRowLeft) - visibleWidth(fuelRowRight));
  lines.push(lensRow(fuelRowLeft + " ".repeat(fuelGap) + fuelRowRight, fuelTone));

  lines.push(renderGradientRule(safeW, "border", "border", theme));

  // Section 2: 3-row Braille oscilloscope waveform + compact telemetry
  const peakSpeed = snap.speedHistory.length > 0 ? Math.max(...snap.speedHistory, snap.tokPerSec ?? 0) : (snap.tokPerSec ?? 0);
  const rightStackW = Math.min(20, Math.max(14, Math.floor(innerW * 0.30)));
  const oscCols = Math.max(12, innerW - rightStackW - 3);
  const oscSamples =
    snap.tokPerSec && snap.tokPerSec > 0
      ? [...snap.speedHistory, snap.tokPerSec]
      : snap.speedHistory;
  const oscRows = renderBrailleOscilloscope(oscSamples, oscCols, 3, phaseToken, theme);
  const statLines = [
    `${dim("SPD")}  ${bold(theme, ink(snap.tokPerSec ? `${Math.round(snap.tokPerSec)} t/s` : peakSpeed > 0 ? `pk ${Math.round(peakSpeed)}` : "—"))}`,
    `${dim("HIT")}  ${theme.fg("mdCode", snap.cacheHitPct !== null ? `${Math.round(snap.cacheHitPct)}%` : "—")}`,
    `${dim("USD")}  ${bold(theme, ink(`$${snap.totalCost.toFixed(2)}`))}`,
  ];
  for (let r = 0; r < 3; r++) {
    lines.push(lensRow(`${oscRows[r]} ${border("│")} ${statLines[r]}`));
  }

  // Section 2b: Cognitive Phase Duty-Cycle Bar (optional, mirrors v3 sidebar Logic Analyzer)
  const duty = computePhaseDutyCycle(snap);
  if (duty) {
    lines.push(renderGradientRule(safeW, "border", "border", theme));
    const { legendLine, barLine } = renderPhaseDutyCycle(duty, innerW, theme);
    lines.push(lensRow(legendLine, "accent"));
    lines.push(lensRow(barLine, "border"));
  }

  // Section 2c: Loaded Skills Matrix (mirrors catalog / active status)
  if (snap.skills && (snap.skills.loaded.length > 0 || snap.skills.availableCount > 0)) {
    lines.push(renderGradientRule(safeW, "border", "border", theme));
    const sk = snap.skills;
    const skLeft = muted("SKILLS");
    const countParts = [
      `${theme.fg(sk.fullCount > 0 ? "mdCode" : "toolTitle", String(sk.fullCount))}${muted(` / ${sk.availableCount}`)}`,
    ];
    if (sk.partialCount > 0) countParts.push(theme.fg("warning", `${sk.partialCount} PART`));
    if (sk.compactedCount > 0) countParts.push(dim(`${sk.compactedCount} CMP`));
    const skRight = countParts.join(dim(" · "));
    const skGap = Math.max(1, innerW - visibleWidth(skLeft) - visibleWidth(skRight));
    lines.push(lensRow(skLeft + " ".repeat(skGap) + skRight, sk.fullCount > 0 ? "mdCode" : sk.partialCount > 0 ? "warning" : "border"));

    if (sk.loaded.length > 0) {
      const chips = sk.loaded.map((item) => {
        const cleanName = item.name.replace(/[\r\n\t]+/g, " ").trim();
        if (item.status === "full") return theme.fg("mdCode", `❖ ${cleanName}`);
        if (item.status === "partial") return theme.fg("warning", `◈ ${cleanName}`);
        return dim(`◇ ${cleanName}`);
      });
      let row = "";
      let shown = 0;
      for (let i = 0; i < chips.length; i++) {
        const chip = chips[i]!;
        const rest = chips.length - (i + 1);
        const suffix = rest > 0 ? dim(`  +${rest}`) : "";
        const candidate = row ? `${row}  ${chip}` : chip;
        if (visibleWidth(candidate) + visibleWidth(suffix) <= innerW) {
          row = candidate;
          shown = i + 1;
        } else {
          if (shown === 0) {
            const budget = Math.max(1, innerW - visibleWidth(suffix));
            row = truncateToWidth(chip, budget, "…");
            shown = 1;
          }
          break;
        }
      }
      const remaining = chips.length - shown;
      if (remaining > 0) {
        row = `${row}${dim(`  +${remaining}`)}`;
      }
      lines.push(lensRow(row, "border"));
    }
  }

  // Section 3: Magazine active/worker summary (if workers present)
  if (snap.liveWorkerCount > 0 || (Array.isArray(snap.workers) && snap.workers.length > 0)) {
    const magContent =
      Array.isArray(snap.workers) && snap.workers.length > 0
        ? renderDispatchMagazine(snap.workers, theme, 8)
        : theme.fg("warning", `▮ ×${snap.liveWorkerCount}`);
    const wLabel = dim("WORKERS");
    const wGap = Math.max(1, innerW - visibleWidth(wLabel) - visibleWidth(magContent));
    lines.push(lensRow(wLabel + " ".repeat(wGap) + magContent, "warning"));
  }

  // Section 4: Barcode Touched files list
  if (snap.touchedFiles.length > 0) {
    lines.push(renderGradientRule(safeW, "border", "border", theme));
    for (const f of snap.touchedFiles.slice(0, 4)) {
      const bar = renderDiffRatioBar(f.added, f.removed, 8, theme);
      const stats = `${theme.fg("success", `+${f.added}`)} ${theme.fg("error", `-${f.removed}`)} ${bar}`;
      const pathBudget = Math.max(10, innerW - visibleWidth(stats) - 2);
      const p = truncateToWidth(f.path, pathBudget, "…");
      const gap = Math.max(1, innerW - visibleWidth(p) - visibleWidth(stats));
      lines.push(lensRow(`${muted(p)}${" ".repeat(gap)}${stats}`));
    }
  }

  // Hardware keycap bottom bar
  lines.push(renderGradientRule(safeW, "border", "accent", theme));
  const tierHints = snap.tiers
    .slice(0, 3)
    .map((t, idx) => {
      const label = `[${idx + 1}] ${t.cmdName.toUpperCase()}`;
      return t.active ? bold(theme, accent(label)) : muted(label);
    })
    .join("  ");
  const actionHints = [tierHints, muted("[C] COMPACT"), dim("[ESC] CLOSE")]
    .filter(Boolean)
    .join("   ");
  lines.push(lensRow(actionHints, "accent"));
  lines.push(renderGradientRule(safeW, "accent", "border", theme, "━"));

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
