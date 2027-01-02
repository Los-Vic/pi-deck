import {
  type Color,
  mixColors,
  parseColor,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";

export type AvionicsColorValue = string | { readonly kind: string; [key: string]: unknown };

export interface AvionicsThemeLike {
  fg(color: string, text: string): string;
  bold?(text: string): string;
  style?(
    text: string,
    options: {
      fg?: AvionicsColorValue;
      bg?: AvionicsColorValue;
      bold?: boolean;
      italic?: boolean;
      dim?: boolean;
    },
  ): string;
  colors?: Readonly<Record<string, AvionicsColorValue>>;
}

const FALLBACK_HEX: Readonly<Record<string, string>> = {
  accent: "#e35d3c",
  border: "#1d1d20",
  borderMuted: "#16171d",
  borderAccent: "#e35d3c",
  success: "#84aca0",
  error: "#c95956",
  warning: "#e08b58",
  muted: "#85837f",
  dim: "#5c606b",
  text: "#c4c2bc",
  toolTitle: "#eceae4",
  mdCode: "#84aca0",
  thinkingMax: "#d6a363",
  customMessageBg: "#07070a",
  toolSuccessBg: "#07070a",
  userMessageBg: "#0e0f14",
  errorSurface: "#1e1012",
};

const PARSED_CACHE = new Map<string, Color>();

function getCachedHexColor(hex: string): Color {
  const hit = PARSED_CACHE.get(hex);
  if (hit) return hit;
  const parsed = parseColor(hex);
  PARSED_CACHE.set(hex, parsed);
  return parsed;
}

function isColorObject(val: unknown): val is Color {
  if (!val || typeof val !== "object") return false;
  const kind = (val as { kind?: unknown }).kind;
  return kind === "rgb" || kind === "oklch" || kind === "indexed";
}

export function canUseTruecolorStyle(theme: AvionicsThemeLike): boolean {
  return typeof theme.style === "function" && Boolean(theme.colors);
}

export function resolveThemeColor(
  theme: AvionicsThemeLike,
  token: string,
  fallbackHex?: string,
): Color {
  const raw = theme.colors?.[token];
  if (isColorObject(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    try {
      return getCachedHexColor(raw.trim());
    } catch {
      // Fall through to fallback hex
    }
  }
  const fb = fallbackHex ?? FALLBACK_HEX[token] ?? "#b5b2ab";
  return getCachedHexColor(fb);
}

export function paintColor(
  theme: AvionicsThemeLike,
  text: string,
  color: Color,
  fallbackToken: string,
  opts?: { bold?: boolean; dim?: boolean; bg?: Color },
): string {
  if (!text) return "";
  if (typeof theme.style === "function") {
    return theme.style(text, {
      fg: color,
      bg: opts?.bg,
      bold: opts?.bold,
      dim: opts?.dim,
    });
  }
  const styled = theme.fg(fallbackToken, text);
  return opts?.bold && typeof theme.bold === "function" ? theme.bold(styled) : styled;
}

export function computeCompactionBudget(opts: {
  tokens: number | null;
  contextWindow: number | null;
  reserveTokens?: number | null;
  compactionEnabled?: boolean;
}): {
  hasCustomGate: boolean;
  compactAtTokens: number | null;
  compactAtPct: number | null;
  toCompactTokens: number | null;
  toCompactPct: number | null;
  spilloverTokens: number;
  isOverGate: boolean;
} {
  const { tokens, contextWindow, reserveTokens = null, compactionEnabled = true } = opts;
  const hasValidWin =
    typeof contextWindow === "number" && Number.isFinite(contextWindow) && contextWindow > 0;
  const hasValidReserve =
    typeof reserveTokens === "number" &&
    Number.isFinite(reserveTokens) &&
    reserveTokens > 0 &&
    hasValidWin &&
    reserveTokens < contextWindow;

  if (compactionEnabled !== false && hasValidWin && hasValidReserve) {
    const compactAtTokens = Math.max(1, contextWindow - reserveTokens);
    const compactAtPct = (compactAtTokens / contextWindow) * 100;
    const hasTokens = typeof tokens === "number" && Number.isFinite(tokens);
    const clampedTokens = hasTokens ? Math.max(0, tokens) : 0;
    const toCompactTokens = hasTokens
      ? Math.max(0, compactAtTokens - clampedTokens)
      : compactAtTokens;
    const toCompactPct = Math.max(0, Math.min(100, (toCompactTokens / compactAtTokens) * 100));
    const isOverGate = hasTokens && clampedTokens >= compactAtTokens;
    const spilloverTokens = isOverGate && hasTokens ? Math.max(0, clampedTokens - compactAtTokens) : 0;
    return {
      hasCustomGate: true,
      compactAtTokens,
      compactAtPct,
      toCompactTokens,
      toCompactPct,
      spilloverTokens,
      isOverGate,
    };
  }

  return {
    hasCustomGate: false,
    compactAtTokens: null,
    compactAtPct: compactionEnabled === false ? null : 50,
    toCompactTokens: null,
    toCompactPct: null,
    spilloverTokens: 0,
    isOverGate: false,
  };
}

export function phaseToneToken(phase: string, compacting = false): string {
  if (compacting) return "thinkingMax";
  switch (phase) {
    case "thinking":
      return "accent";
    case "streaming":
      return "mdCode";
    case "tool":
    case "waiting_sub":
      return "warning";
    case "blocked":
      return "error";
    default:
      return "accent";
  }
}

/**
 * Maps thinking level to stepped mecha bars:
 * `off` -> "", `minimal`/`low` -> "▂", `medium` -> "▂▄", `high`/`xhigh`/`max` -> "▂▄▆".
 * Colored with `thinkingMax` (xhigh/max) or `accent` when `theme` is provided.
 */
export function renderThinkingStepGlyph(
  level: string | null | undefined,
  theme?: AvionicsThemeLike,
): string {
  const norm = String(level ?? "off").trim().toLowerCase();
  let glyph = "";
  let token = "accent";
  if (norm === "minimal" || norm === "low") {
    glyph = "▂";
  } else if (norm === "medium") {
    glyph = "▂▄";
  } else if (norm === "high") {
    glyph = "▂▄▆";
  } else if (norm === "xhigh" || norm === "max") {
    glyph = "▂▄▆";
    token = "thinkingMax";
  }
  if (!glyph) return "";
  return theme ? theme.fg(token, glyph) : glyph;
}

export interface MechaRelaySpec {
  frames: readonly string[];
  intervalMs: number;
  toneToken: string;
}

/**
 * Generates discrete hard-edge mechanical stepped relay frames per cognitive phase.
 * Zero soft blur, zero aimless KITT ping-pong sweeping.
 */
export function buildMechaRelayFrames(
  phase: string,
  compacting = false,
  cells = 8,
  tokPerSec: number | null = null,
): MechaRelaySpec {
  const n = Math.max(4, Math.min(12, Math.floor(cells)));
  const toneToken = phaseToneToken(phase, compacting);

  if (compacting) {
    if (n === 4) {
      return {
        frames: ["█▁▁█", "▄██▄", "▁██▁", "▁██▁", "▁▁▁▁"],
        intervalMs: 145,
        toneToken,
      };
    }
    const frames: string[] = [];
    const half = Math.floor(n / 2);
    for (let step = 0; step < Math.max(1, half - 1); step++) {
      const arr = new Array<string>(n).fill("▁");
      arr[step] = "█";
      if (step + 1 < half) arr[step + 1] = "▄";
      arr[n - 1 - step] = "█";
      if (n - 2 - step >= half) arr[n - 2 - step] = "▄";
      frames.push(arr.join(""));
    }
    const lock = new Array<string>(n).fill("▁");
    if (half - 2 >= 0) lock[half - 2] = "▄";
    lock[half - 1] = "█";
    lock[half] = "█";
    if (half + 1 < n) lock[half + 1] = "▄";
    const core = new Array<string>(n).fill("▁");
    core[half - 1] = "█";
    core[half] = "█";
    frames.push(lock.join(""), core.join(""), core.join(""), "▁".repeat(n));
    return { frames, intervalMs: 140, toneToken };
  }

  if (phase === "blocked") {
    const on = new Array<string>(n).fill("▁");
    const pad = Math.max(1, Math.floor((n - Math.min(4, n - 2)) / 2));
    for (let i = pad; i < n - pad; i++) on[i] = "█";
    const onStr = on.join("");
    const offStr = "▁".repeat(n);
    return {
      frames: [onStr, offStr, onStr, offStr, offStr, offStr, offStr, offStr],
      intervalMs: 130,
      toneToken,
    };
  }

  if (phase === "streaming") {
    const rate = typeof tokPerSec === "number" && Number.isFinite(tokPerSec) && tokPerSec > 0 ? tokPerSec : 0;
    if (rate <= 0) {
      const idleA = new Array<string>(n).fill("▁");
      idleA[0] = "▇";
      return { frames: [idleA.join(""), "▁".repeat(n)], intervalMs: 240, toneToken };
    }
    const level = Math.max(1, Math.min(n, Math.round((Math.min(rate, 180) / 180) * n)));
    const steady = "▇".repeat(level) + "▁".repeat(n - level);
    const pulseArr = steady.split("");
    pulseArr[Math.min(n - 1, level - 1)] = "█";
    return { frames: [pulseArr.join(""), steady, steady], intervalMs: 150, toneToken };
  }

  if (phase === "tool" || phase === "waiting_sub") {
    const frames: string[] = [];
    for (let head = 0; head < n; head++) {
      const arr = new Array<string>(n).fill("▁");
      arr[head] = "▇";
      if (head - 1 >= 0) arr[head - 1] = "▄";
      frames.push(arr.join(""));
    }
    const tail = new Array<string>(n).fill("▁");
    tail[n - 1] = "▄";
    frames.push(tail.join(""), "▁".repeat(n));
    return { frames, intervalMs: 105, toneToken };
  }

  // Default: THINKING — FCS Dual-Pincer Center-Lock (symmetric convergence + dwell)
  const frames: string[] = [];
  const half = Math.floor(n / 2);
  for (let step = 0; step < half; step++) {
    const arr = new Array<string>(n).fill("▁");
    arr[step] = step === half - 1 ? "█" : "▇";
    arr[n - 1 - step] = step === half - 1 ? "█" : "▇";
    frames.push(arr.join(""));
  }
  const locked = frames[frames.length - 1] ?? "▁".repeat(n);
  frames.push(locked, locked, "▁".repeat(n));
  return { frames, intervalMs: 135, toneToken };
}

/**
 * Renders the recessed hard-edge mechanical relay micro-bezel `⎢▁▁▇▇▁▁▁▁⎥`.
 * Exact visible width equals `cells + 2`.
 */
export function renderHardwareRelayArray(
  opts: {
    phase: string;
    compacting?: boolean;
    tick: number;
    tokPerSec?: number | null;
    cells?: number;
  },
  theme: AvionicsThemeLike,
): string {
  const cells = Math.max(4, Math.min(12, Math.floor(opts.cells ?? 8)));
  const spec = buildMechaRelayFrames(
    opts.phase,
    Boolean(opts.compacting),
    cells,
    opts.tokPerSec ?? null,
  );
  const idx = ((Math.floor(opts.tick) % spec.frames.length) + spec.frames.length) % spec.frames.length;
  const frame = spec.frames[idx] ?? "▁".repeat(cells);
  const useTruecolor = canUseTruecolorStyle(theme);
  const bezelCol = useTruecolor ? resolveThemeColor(theme, "muted") : null;
  const socketCol = useTruecolor ? resolveThemeColor(theme, "border") : null;
  const litCol = useTruecolor ? resolveThemeColor(theme, spec.toneToken) : null;
  const coreCol = useTruecolor ? resolveThemeColor(theme, "toolTitle", "#dcd6ca") : null;

  let body = "";
  for (const ch of frame) {
    const isSocket = ch === "▁";
    const isHalf = ch === "▄";
    const isCore = ch === "█";
    if (useTruecolor && socketCol && litCol && coreCol) {
      if (isSocket) {
        body += paintColor(theme, ch, socketCol, "dim");
      } else if (isHalf) {
        body += paintColor(theme, ch, mixColors(socketCol, litCol, 0.65, "oklch"), spec.toneToken);
      } else if (isCore) {
        body += paintColor(theme, ch, mixColors(litCol, coreCol, 0.45, "oklch"), "toolTitle", { bold: true });
      } else {
        body += paintColor(theme, ch, litCol, spec.toneToken);
      }
    } else {
      body += isSocket
        ? theme.fg("dim", ch)
        : isCore
          ? theme.fg("toolTitle", ch)
          : theme.fg(spec.toneToken, ch);
    }
  }

  const leftBracket = useTruecolor && bezelCol ? paintColor(theme, "⎢", bezelCol, "muted") : theme.fg("muted", "⎢");
  const rightBracket = useTruecolor && bezelCol ? paintColor(theme, "⎥", bezelCol, "muted") : theme.fg("muted", "⎥");
  return leftBracket + body + rightBracket;
}

/**
 * Renders a calm dark-carbon horizontal rail with a compact recessed hard-edge
 * mechanical relay window docked cleanly on the right side.
 * Exact visible width is guaranteed to equal `gapWidth`.
 */
export function renderRelayRail(
  gapWidth: number,
  opts: {
    phase: string;
    compacting?: boolean;
    tick: number;
    tokPerSec?: number | null;
  },
  theme: AvionicsThemeLike,
): string {
  if (gapWidth <= 0) return "";
  const border = (s: string) => theme.fg("border", s);
  if (gapWidth < 9) {
    return border("─".repeat(gapWidth));
  }
  const cells = gapWidth >= 14 ? 8 : 4;
  const relay = renderHardwareRelayArray({ ...opts, cells }, theme);
  const relayW = cells + 2; // ⎢ + cells + ⎥
  const rightPad = gapWidth >= relayW + 4 ? 2 : 1;
  const leftRailW = Math.max(0, gapWidth - relayW - rightPad - 1);
  return border("─".repeat(leftRailW)) + " " + relay + (rightPad > 1 ? " " + border("─".repeat(rightPad - 1)) : border("─".repeat(rightPad)));
}

/**
 * @deprecated Kept as compatibility wrapper delegating to stepped hardware relay rail.
 */
export function renderLaserRail(
  gapWidth: number,
  phase01: number,
  accentToken: string,
  theme: AvionicsThemeLike,
): string {
  const phase =
    accentToken === "warning"
      ? "tool"
      : accentToken === "mdCode"
        ? "streaming"
        : accentToken === "error"
          ? "blocked"
          : "thinking";
  const tick = Math.floor((((phase01 % 1) + 1) % 1) * 16);
  return renderRelayRail(gapWidth, { phase, compacting: accentToken === "thinkingMax", tick }, theme);
}

/**
 * Renders an OKLCH horizontal gradient rule fading from `fromToken` to `toToken`.
 * Exact visible width equals `width`.
 */
export function renderGradientRule(
  width: number,
  fromToken: string,
  toToken: string,
  theme: AvionicsThemeLike,
  glyph = "─",
): string {
  if (width <= 0) return "";
  if (!canUseTruecolorStyle(theme) || width <= 2) {
    return theme.fg(toToken, glyph.repeat(width));
  }
  const c0 = resolveThemeColor(theme, fromToken);
  const c1 = resolveThemeColor(theme, toToken);
  // Quantize into at most 16 color buckets so ANSI stream stays super lightweight
  const buckets = Math.min(width, 16);
  let out = "";
  let pos = 0;
  for (let b = 0; b < buckets; b++) {
    const nextPos = Math.round(((b + 1) / buckets) * width);
    const len = nextPos - pos;
    if (len <= 0) continue;
    const t = buckets <= 1 ? 0 : b / (buckets - 1);
    const col = mixColors(c0, c1, t, "oklch");
    out += paintColor(theme, glyph.repeat(len), col, t < 0.35 ? fromToken : toToken);
    pos = nextPos;
  }
  return out;
}

const BRAILLE_LEFT_BITS = [0x40, 0x04, 0x02, 0x01] as const;
const BRAILLE_RIGHT_BITS = [0x80, 0x20, 0x10, 0x08] as const;

/**
 * Single-row 2x4 sub-pixel Unicode Braille sparkline.
 * Exact visible width equals `cols`.
 */
export function renderBrailleSparkline(
  samples: ReadonlyArray<number>,
  cols: number,
  colorToken: string,
  theme: AvionicsThemeLike,
): string {
  if (cols <= 0) return "";
  const needed = cols * 2;
  const clean = samples.filter((v) => typeof v === "number" && Number.isFinite(v) && v >= 0);
  if (clean.length === 0) {
    return theme.fg("dim", "⣀".repeat(cols));
  }

  // Tail-align samples to `needed` slots (pad left with 0)
  const slice = clean.length >= needed ? clean.slice(clean.length - needed) : [
    ...new Array<number>(needed - clean.length).fill(0),
    ...clean,
  ];
  const peak = Math.max(40, ...slice);
  const useTruecolor = canUseTruecolorStyle(theme);
  const baseCol = useTruecolor ? resolveThemeColor(theme, "border") : null;
  const hiCol = useTruecolor ? resolveThemeColor(theme, colorToken) : null;
  const crestCol = useTruecolor ? resolveThemeColor(theme, "toolTitle", "#dcd6ca") : null;

  let out = "";
  for (let c = 0; c < cols; c++) {
    const lv = slice[c * 2] ?? 0;
    const rv = slice[c * 2 + 1] ?? 0;
    const lLvl = lv <= 0 ? 0 : Math.max(1, Math.min(4, Math.round((lv / peak) * 4)));
    const rLvl = rv <= 0 ? 0 : Math.max(1, Math.min(4, Math.round((rv / peak) * 4)));

    let mask = 0;
    for (let b = 0; b < lLvl; b++) mask |= BRAILLE_LEFT_BITS[b]!;
    for (let b = 0; b < rLvl; b++) mask |= BRAILLE_RIGHT_BITS[b]!;
    if (mask === 0) mask = 0x40 | 0x80; // calm baseline dots ⣀

    const ch = String.fromCharCode(0x2800 + mask);
    const colPeak = Math.max(lv, rv) / peak;
    if (useTruecolor && baseCol && hiCol && crestCol) {
      const col =
        colPeak <= 0.02
          ? baseCol
          : colPeak >= 0.85
            ? mixColors(hiCol, crestCol, 0.45, "oklch")
            : mixColors(baseCol, hiCol, 0.35 + colPeak * 0.65, "oklch");
      out += paintColor(theme, ch, col, colorToken);
    } else {
      out += colPeak > 0.02 ? theme.fg(colorToken, ch) : theme.fg("dim", ch);
    }
  }
  return out;
}

/**
 * Multi-row sub-pixel Unicode Braille oscilloscope (rows * 4 vertical levels).
 * Each returned line has exact visibleWidth === cols.
 */
export function renderBrailleOscilloscope(
  samples: ReadonlyArray<number>,
  cols: number,
  rows: number,
  colorToken: string,
  theme: AvionicsThemeLike,
): string[] {
  const safeRows = Math.max(1, Math.floor(rows));
  if (cols <= 0) return new Array<string>(safeRows).fill("");

  const needed = cols * 2;
  const clean = samples.filter((v) => typeof v === "number" && Number.isFinite(v) && v >= 0);
  const values: number[] = [];
  if (clean.length === 0) {
    values.push(...new Array<number>(needed).fill(0));
  } else if (clean.length >= needed) {
    values.push(...clean.slice(clean.length - needed));
  } else {
    // Stretch & linearly interpolate recent history across oscilloscope width
    for (let i = 0; i < needed; i++) {
      const t = needed <= 1 ? 0 : (i / (needed - 1)) * (clean.length - 1);
      const lo = Math.floor(t);
      const hi = Math.min(clean.length - 1, lo + 1);
      const frac = t - lo;
      values.push((clean[lo] ?? 0) * (1 - frac) + (clean[hi] ?? 0) * frac);
    }
  }

  const totalLevels = safeRows * 4;
  const peak = Math.max(40, ...values);
  const useTruecolor = canUseTruecolorStyle(theme);
  const baseCol = useTruecolor ? resolveThemeColor(theme, "borderMuted") : null;
  const hiCol = useTruecolor ? resolveThemeColor(theme, colorToken) : null;
  const crestCol = useTruecolor ? resolveThemeColor(theme, "toolTitle", "#dcd6ca") : null;

  const lines: string[] = [];
  for (let row = 0; row < safeRows; row++) {
    // row 0 = top, row safeRows - 1 = bottom
    const rowFromBottom = safeRows - 1 - row;
    const rowMinLevel = rowFromBottom * 4;
    let line = "";
    for (let c = 0; c < cols; c++) {
      const lv = values[c * 2] ?? 0;
      const rv = values[c * 2 + 1] ?? 0;
      const lTotal = lv <= 0 ? 0 : Math.max(1, Math.min(totalLevels, Math.round((lv / peak) * totalLevels)));
      const rTotal = rv <= 0 ? 0 : Math.max(1, Math.min(totalLevels, Math.round((rv / peak) * totalLevels)));
      const lInRow = Math.max(0, Math.min(4, lTotal - rowMinLevel));
      const rInRow = Math.max(0, Math.min(4, rTotal - rowMinLevel));

      let mask = 0;
      for (let b = 0; b < lInRow; b++) mask |= BRAILLE_LEFT_BITS[b]!;
      for (let b = 0; b < rInRow; b++) mask |= BRAILLE_RIGHT_BITS[b]!;
      if (mask === 0 && rowFromBottom === 0) {
        mask = 0x40 | 0x80; // baseline reference rail
      }
      const ch = String.fromCharCode(0x2800 + mask);
      const isLit = lInRow > 0 || rInRow > 0;
      if (useTruecolor && baseCol && hiCol && crestCol) {
        if (!isLit) {
          line += paintColor(theme, ch, baseCol, "dim");
        } else {
          const elev = (rowFromBottom + Math.max(lInRow, rInRow) / 4) / safeRows;
          const col =
            elev > 0.78
              ? mixColors(hiCol, crestCol, (elev - 0.78) * 2.2, "oklch")
              : mixColors(baseCol, hiCol, 0.45 + elev * 0.55, "oklch");
          line += paintColor(theme, ch, col, colorToken);
        }
      } else {
        line += isLit ? theme.fg(colorToken, ch) : theme.fg("dim", ch);
      }
    }
    lines.push(line);
  }
  return lines;
}

/**
 * Depleting TO CMP fuel/oil cell strip (100% full -> drains right-to-left to 0%).
 * Exact visible width equals `slots` (plus 1 if `bankSplit` is true and slots >= 6).
 */
export function renderSegmentedFuelGauge(
  toCompactPct: number | null,
  slots: number,
  toneToken: string,
  theme: AvionicsThemeLike,
  bankSplit = false,
): string {
  const n = Math.max(1, Math.floor(slots));
  const clamped =
    typeof toCompactPct === "number" && Number.isFinite(toCompactPct)
      ? Math.max(0, Math.min(100, toCompactPct))
      : 0;
  const step = 100 / n;
  const useTruecolor = canUseTruecolorStyle(theme);
  const fullCol = useTruecolor ? resolveThemeColor(theme, toneToken) : null;
  const emptyCol = useTruecolor ? resolveThemeColor(theme, "border") : null;
  const halfIdx = bankSplit && n >= 6 ? Math.floor(n / 2) : -1;

  let out = "";
  for (let i = 0; i < n; i++) {
    if (i === halfIdx) {
      out += theme.fg("dim", " ");
    }
    const fillRatio = Math.max(0, Math.min(1, (clamped - i * step) / step));
    if (fillRatio >= 0.85) {
      out += useTruecolor && fullCol
        ? paintColor(theme, "▰", fullCol, toneToken)
        : theme.fg(toneToken, "▰");
    } else if (fillRatio >= 0.25) {
      if (useTruecolor && fullCol && emptyCol) {
        const mid = mixColors(emptyCol, fullCol, 0.55, "oklch");
        out += paintColor(theme, "▰", mid, toneToken);
      } else {
        out += theme.fg(toneToken, "▱");
      }
    } else {
      out += useTruecolor && emptyCol
        ? paintColor(theme, "▱", emptyCol, "dim")
        : theme.fg("dim", "▱");
    }
  }
  return out;
}

export function shortRoleCode(role: string): string {
  const clean = String(role || "WRK").trim().toUpperCase();
  if (!clean) return "WRK";
  if (clean.includes("SCOUT") || clean.includes("EXPLORE")) return "SCT";
  if (clean.includes("IMPL") || clean.includes("CODER") || clean.includes("BUILD")) return "IMP";
  if (clean.includes("REV") || clean.includes("AUDIT")) return "REV";
  if (clean.includes("PLAN") || clean.includes("ARCH")) return "PLN";
  if (clean.includes("TEST") || clean.includes("QA")) return "TST";
  if (clean.includes("DEBUG") || clean.includes("FIX")) return "DBG";
  if (clean.includes("DOC")) return "DOC";
  return clean.slice(0, 3);
}

export function isReadOnlyRoleName(role: string): boolean {
  const r = String(role || "").toLowerCase();
  return r.includes("scout") || r.includes("review") || r.includes("audit") || r.includes("readonly") || r.includes("explore");
}

/**
 * Compact magazine-style role blocks (`▮SCT ▮IMP ▮REV`) aligned with Monolith v2 sidebar.
 */
export function renderDispatchMagazine(
  items: ReadonlyArray<{ role: string; status?: string; queued?: boolean; dependsOn?: readonly unknown[] }>,
  theme: AvionicsThemeLike,
  maxItems = 6,
): string {
  if (!items || items.length === 0) return "";
  const shown = items.slice(0, Math.max(1, maxItems)).map((w) => {
    const code = shortRoleCode(w.role);
    const st = String(w.status || "").toLowerCase();
    if (st === "error" || st === "timeout" || st === "aborted" || st === "blocked") {
      return `${theme.fg("error", "▮")}${theme.fg("error", code)}`;
    }
    if (w.queued || st === "queued" || st === "pending") {
      return `${theme.fg("dim", "◌")}${theme.fg("muted", code)}`;
    }
    if (code === "REV") {
      return `${theme.fg("toolTitle", "▮")}${theme.fg("toolTitle", code)}`;
    }
    if (isReadOnlyRoleName(w.role)) {
      return `${theme.fg("mdCode", "▮")}${theme.fg("toolTitle", code)}`;
    }
    return `${theme.fg("accent", "▮")}${theme.fg("toolTitle", code)}`;
  });
  const extra = items.length > shown.length ? ` ${theme.fg("dim", `+${items.length - shown.length}`)}` : "";
  return shown.join(" ") + extra;
}

/**
 * Compact context tachometer bar with an amber compaction gate pin (`┃`).
 * Exact visible width equals `slots`.
 */
export function renderCompactionTachBar(
  percent: number,
  compactAtPct: number | null,
  slots: number,
  theme: AvionicsThemeLike,
): string {
  const n = Math.max(4, Math.floor(slots));
  const clamped = Math.max(0, Math.min(100, percent));
  const filled = Math.max(0, Math.min(n, Math.round((clamped / 100) * n)));
  const gateIdx =
    typeof compactAtPct === "number" &&
    Number.isFinite(compactAtPct) &&
    compactAtPct > 5 &&
    compactAtPct < 95
      ? Math.max(1, Math.min(n - 2, Math.round((compactAtPct / 100) * n)))
      : -1;

  const isOver = gateIdx >= 0 ? clamped >= compactAtPct! : clamped >= 85;
  const isWarn = gateIdx >= 0 ? clamped >= compactAtPct! * 0.78 : clamped >= 65;
  const fillToken = isOver ? "error" : isWarn ? "warning" : "accent";

  const useTruecolor = canUseTruecolorStyle(theme);
  const startCol = useTruecolor ? resolveThemeColor(theme, "accent") : null;
  const endCol = useTruecolor
    ? resolveThemeColor(theme, isOver ? "error" : isWarn ? "warning" : "mdCode")
    : null;
  const emptyCol = useTruecolor ? getCachedHexColor("#2a2d38") : null;

  let out = "";
  for (let i = 0; i < n; i++) {
    if (i === gateIdx) {
      out += theme.fg("warning", "┃");
      continue;
    }
    if (i < filled) {
      if (useTruecolor && startCol && endCol) {
        const t = n <= 1 ? 0 : i / (n - 1);
        const col = isOver ? endCol : mixColors(startCol, endCol, t, "oklch");
        out += paintColor(theme, "━", col, fillToken);
      } else {
        out += theme.fg(fillToken, "━");
      }
    } else {
      out += useTruecolor && emptyCol
        ? paintColor(theme, "─", emptyCol, "dim")
        : theme.fg("dim", "─");
    }
  }
  return out;
}

/**
 * Proportional green/crimson diff ratio bar matching Herdr's Touched Files panel.
 */
export function renderDiffRatioBar(
  added: number,
  removed: number,
  slots: number,
  theme: AvionicsThemeLike,
): string {
  const n = Math.max(3, Math.floor(slots));
  const a = Math.max(0, Math.floor(Number.isFinite(added) ? added : 0));
  const r = Math.max(0, Math.floor(Number.isFinite(removed) ? removed : 0));
  const total = a + r;
  if (total === 0) return theme.fg("dim", "─".repeat(n));
  if (a > 0 && r === 0) return theme.fg("success", "━".repeat(n));
  if (r > 0 && a === 0) return theme.fg("error", "━".repeat(n));
  const addSlots = Math.max(1, Math.min(n - 1, Math.round((a / total) * n)));
  const remSlots = n - addSlots;
  return theme.fg("success", "━".repeat(addSlots)) + theme.fg("error", "━".repeat(remSlots));
}

export interface CompactionMilestoneData {
  tokensBefore: number | null;
  tokensAfter: number | null;
  contextWindow: number | null;
  reason?: string | null;
  timestamp?: number;
}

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

export function formatCompactionCardLines(
  data: CompactionMilestoneData,
  width: number,
  theme: AvionicsThemeLike,
): string[] {
  const safeW = Math.max(24, width);
  const innerW = Math.max(16, safeW - 2);
  const rail = theme.fg("warning", "▍ ");
  const before = data.tokensBefore ?? null;
  const after = data.tokensAfter ?? null;
  const savedPct =
    before && before > 0 && after !== null && after >= 0
      ? Math.max(0, Math.min(99, Math.round(((before - after) / before) * 100)))
      : null;

  const reasonTag = data.reason ? ` · ${String(data.reason).toUpperCase()}` : "";
  const titleLeft =
    (typeof theme.bold === "function"
      ? theme.bold(theme.fg("toolTitle", "COMPACT"))
      : theme.fg("toolTitle", "COMPACT")) +
    theme.fg("dim", reasonTag);
  const statsRight =
    before !== null && after !== null
      ? `${theme.fg("muted", fmtTok(before))} ${theme.fg("dim", "→")} ${theme.fg("mdCode", fmtTok(after))}${
          savedPct !== null ? theme.fg("success", ` -${savedPct}%`) : ""
        }`
      : before !== null
        ? theme.fg("muted", fmtTok(before))
        : "";

  const win = data.contextWindow && data.contextWindow > 0 ? data.contextWindow : Math.max(before ?? 1, 1);
  const beforePct = before !== null ? Math.min(100, (before / win) * 100) : 80;
  const afterPct = after !== null ? Math.min(100, (after / win) * 100) : 15;
  const beforeBar = renderSegmentedFuelGauge(beforePct, 6, "warning", theme);
  const afterBar = renderSegmentedFuelGauge(afterPct, 6, "mdCode", theme);

  const railToken = "warning";
  const topRule = theme.fg(railToken, "▍") + theme.fg("border", "─".repeat(Math.max(0, safeW - 1)));
  const headGap = Math.max(1, innerW - visibleWidth(titleLeft) - visibleWidth(statsRight));
  const headLine = rail + truncateToWidth(
    visibleWidth(titleLeft) + visibleWidth(statsRight) + 1 <= innerW
      ? titleLeft + " ".repeat(headGap) + statsRight
      : `${titleLeft} ${statsRight}`,
    innerW,
    "…",
  );
  const gaugeLine = rail + truncateToWidth(
    `${beforeBar} ${theme.fg("accent", "»")} ${afterBar}`,
    innerW,
    "…",
  );
  const botRule = theme.fg(railToken, "▍") + theme.fg("border", "─".repeat(Math.max(0, safeW - 1)));

  return [topRule, headLine, gaugeLine, botRule];
}

export interface WaveWorkerSummary {
  role: string;
  title?: string;
  status: string;
  durationMs?: number | null;
}

export interface WaveSettlementData {
  workers: ReadonlyArray<WaveWorkerSummary>;
  durationMs?: number | null;
  added?: number;
  removed?: number;
  files?: number;
}

export function formatWaveSettlementCardLines(
  data: WaveSettlementData,
  width: number,
  theme: AvionicsThemeLike,
): string[] {
  const safeW = Math.max(24, width);
  const innerW = Math.max(16, safeW - 2);
  const workers = Array.isArray(data.workers) ? data.workers : [];
  const failed = workers.filter((w) => w.status === "error" || w.status === "timeout" || w.status === "aborted").length;
  const railToken = failed > 0 ? "warning" : "mdCode";
  const rail = theme.fg(railToken, "▍ ");

  const doneCount = workers.length - failed;
  const magazine = renderDispatchMagazine(workers, theme, 6);
  const titleLeft =
    (typeof theme.bold === "function"
      ? theme.bold(theme.fg("toolTitle", "WAVE"))
      : theme.fg("toolTitle", "WAVE")) +
    (magazine ? `  ${magazine}` : `  ${theme.fg("muted", String(workers.length))}`);
  const durStr =
    typeof data.durationMs === "number" && Number.isFinite(data.durationMs)
      ? ` · ${(data.durationMs / 1000).toFixed(1)}s`
      : "";
  const statusRight =
    (failed > 0
      ? theme.fg("warning", `${doneCount}/${workers.length}`)
      : theme.fg("success", `${doneCount}/${workers.length}`)) +
    theme.fg("dim", durStr);

  const topRule = theme.fg(railToken, "▍") + theme.fg("border", "─".repeat(Math.max(0, safeW - 1)));
  const headGap = Math.max(1, innerW - visibleWidth(titleLeft) - visibleWidth(statusRight));
  const headLine = rail + truncateToWidth(
    visibleWidth(titleLeft) + visibleWidth(statusRight) + 1 <= innerW
      ? titleLeft + " ".repeat(headGap) + statusRight
      : `${titleLeft} ${statusRight}`,
    innerW,
    "…",
  );
  const lanes = workers.slice(0, 4).map((w) => {
    const code = shortRoleCode(w.role);
    const ok = w.status !== "error" && w.status !== "timeout" && w.status !== "aborted";
    const block = theme.fg(ok ? (isReadOnlyRoleName(w.role) ? "mdCode" : "accent") : "error", "▮");
    const label = w.title ? ` ${theme.fg("muted", w.title)}` : "";
    const d =
      typeof w.durationMs === "number" && Number.isFinite(w.durationMs)
        ? theme.fg("dim", ` ${(w.durationMs / 1000).toFixed(1)}s`)
        : "";
    return `${rail}${block}${theme.fg(ok ? "toolTitle" : "error", code)}${label}${d}`;
  });
  const extraCount = workers.length > 4 ? workers.length - 4 : 0;
  if (extraCount > 0) {
    lanes.push(`${rail}${theme.fg("dim", `+${extraCount}`)}`);
  }
  if ((data.files ?? 0) > 0 || (data.added ?? 0) > 0 || (data.removed ?? 0) > 0) {
    const diffBar = renderDiffRatioBar(data.added ?? 0, data.removed ?? 0, 8, theme);
    lanes.push(
      rail +
        truncateToWidth(
          `${theme.fg("toolTitle", `${data.files ?? 0}F`)}  ${theme.fg("success", `+${data.added ?? 0}`)} ${theme.fg("error", `-${data.removed ?? 0}`)}  ${diffBar}`,
          innerW,
          "…",
        ),
    );
  }
  const botRule = theme.fg(railToken, "▍") + theme.fg("border", "─".repeat(Math.max(0, safeW - 1)));
  return [topRule, headLine, ...lanes.map((l) => truncateToWidth(l, safeW, "…")), botRule];
}
