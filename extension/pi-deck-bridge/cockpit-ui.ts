import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CustomEditor, type ExtensionContext, type ToolRenderers } from "@earendil-works/pi-coding-agent";
import { type Component, type TUI, Text, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { CockpitActiveTool, CockpitPhase } from "./herdr-bridge.ts";
import {
  deriveSkillNameFromPath,
  detectReadTruncated,
  type TelemetryLoadedSkill,
} from "./skill-tracker.ts";
import {
  buildMechaRelayFrames,
  computeCompactionBudget,
  isReadOnlyRoleName,
  phaseToneToken,
  renderBrailleSparkline,
  renderCompactionTachBar,
  renderDiffRatioBar,
  renderDispatchMagazine,
  renderThinkingStepGlyph,
} from "./tui-avionics.ts";

export const DEFAULT_DECK_TITLE = "GRAY'S CONTROL CENTER";
const HARNESS_WIDGET_KEY = "pi-deck-harness";
const RELAY_TICK_MS = 120;
const PHASE_DETENT_FLASH_MS = 160;
export const COCKPIT_TOOL_NAMES = new Set<string>([
  "bash",
  "read",
  "edit",
  "write",
  "herdr_dispatch",
  "grep",
  "find",
  "ls",
  "ask_user",
  "herdr_report",
  "web_search",
  "fetch_content",
]);
const RADAR_FRAMES = ["▁▄", "▄▆", "▆▄", "▄▁"] as const;
const RADAR_INTERVAL_MS = 130;
const WORKING_MSG_THROTTLE_MS = 350;
const GIT_BRANCH_CACHE_TTL_MS = 3000;
const ANSI_ESCAPE_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g;

export function sanitizeSingleLine(input: unknown): string {
  if (typeof input !== "string") return "";
  return input
    .replace(ANSI_ESCAPE_RE, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\x00-\x1f\x7f]/g, "")
    .trim();
}

function hasSetText(value: unknown): value is { setText: (s: string) => void } {
  return Boolean(value && typeof (value as { setText?: unknown }).setText === "function");
}

export type ThemeColorValue = string | { readonly kind: string; [key: string]: unknown };

export type CockpitUiMode = "full" | "minimal";

export interface ThemeLike {
  fg(color: string, text: string): string;
  bold?(text: string): string;
  style?(
    text: string,
    options: {
      fg?: ThemeColorValue;
      bg?: ThemeColorValue;
      bold?: boolean;
      italic?: boolean;
      dim?: boolean;
    },
  ): string;
  colors?: Readonly<Record<string, ThemeColorValue>>;
}

function boldText(theme: ThemeLike, text: string): string {
  return typeof theme.bold === "function" ? theme.bold(text) : text;
}

const FALLBACK_DARK_RGB = Object.freeze({ kind: "rgb", r: 4, g: 4, b: 6 });

export function renderInvertedPlate(
  theme: ThemeLike,
  text: string,
  bgToken: string,
  fallbackFgToken = bgToken,
): string {
  const bgColor = theme.colors ? theme.colors[bgToken] : undefined;
  if (typeof theme.style === "function" && theme.colors && bgColor !== undefined) {
    const darkInk =
      theme.colors.toolSuccessBg ||
      theme.colors.customMessageBg ||
      (typeof bgColor === "string" ? "#040406" : FALLBACK_DARK_RGB);
    return theme.style(text, { fg: darkInk, bg: bgColor, bold: true });
  }
  const s = theme.fg(fallbackFgToken, text);
  return typeof theme.bold === "function" ? theme.bold(s) : s;
}

export interface CockpitLiveWorker {
  role: string;
  termName: string;
  title?: string;
  status: "working" | "blocked";
  startedAt: number;
  queued?: boolean;
}

export interface CockpitHeaderInput {
  deckTitle: string;
  isSubagent: boolean;
  terminalId: string;
  roleId?: string | null;
  writable?: boolean;
  parentAddress?: string | null;
  activeTier?: string | null;
  cwd: string;
  gitBranch?: string | null;
  modelId: string;
  thinkingLevel: string;
  loadedSkills?: ReadonlyArray<TelemetryLoadedSkill>;
}

export interface CockpitFooterInput {
  cwd: string;
  gitBranch?: string | null;
  terminalId: string;
  liveWorkers: number;
  queuedWorkers?: number;
  contextPercent: number | null;
  contextTokens: number | null;
  contextWindow: number | null;
  reserveTokens?: number | null;
  compactionEnabled?: boolean;
  cacheHitPct: number | null;
  tokPerSec: number | null;
  speedHistory?: ReadonlyArray<number>;
  totalCost: number;
  modelId: string;
  thinkingLevel: string;
  minimal?: boolean;
  isWorking?: boolean;
}

export interface CockpitEditorBorderInput {
  isSubagent: boolean;
  terminalId: string;
  modelId?: string | null;
  roleId?: string | null;
  writable?: boolean;
  thinkingLevel: string;
  activeTier?: string | null;
  isBashMode: boolean;
  isWorking?: boolean;
  relayTick?: number;
  laserPhase?: number;
  phase?: CockpitPhase;
  compacting?: boolean;
  tokPerSec?: number | null;
}

export interface CockpitEditorBottomMeta {
  phase?: CockpitPhase;
  phaseElapsedMs?: number | null;
  tokPerSec?: number | null;
  speedHistory?: ReadonlyArray<number>;
  compacting?: boolean;
  activeToolName?: string | null;
  phaseFlash?: boolean;
}

export interface CockpitToolSkillMeta {
  name: string;
  status?: "running" | "full" | "partial";
}

export interface CockpitToolState {
  isRunning: boolean;
  isError: boolean;
  durationMs: number | undefined;
  diffAdded?: number;
  diffRemoved?: number;
  exitCode?: number | null;
  skillMeta?: CockpitToolSkillMeta;
}

export interface CockpitUiTelemetrySource {
  isSubagent: boolean;
  terminalId: string;
  isWorking(): boolean;
  getPhase(): CockpitPhase;
  getPhaseStartedAt?: () => number | null;
  isCompacting?: () => boolean;
  getTokPerSec(): number | null;
  getSpeedHistory?: () => ReadonlyArray<number>;
  getCacheHitPct(): number | null;
  getActiveTool(): CockpitActiveTool | null;
  getCompactionConfig?: (ctx: ExtensionContext) => { enabled: boolean; reserveTokens: number | null };
  getRoleId(ctx: ExtensionContext): string | null;
  isRoleWritable(ctx: ExtensionContext): boolean;
  getParentAddress(): string | null;
  getActiveTier(ctx: ExtensionContext): string | null;
  getLiveWorkerCount(): number;
  getQueuedWorkerCount?: () => number;
  getLiveWorkers?: () => ReadonlyArray<CockpitLiveWorker>;
  getLoadedSkills?: () => ReadonlyArray<TelemetryLoadedSkill>;
  resolveSkillForReadPath?: (rawPath: string, cwd: string) => { name: string } | null;
  getSkillStatus?: (name: string) => "full" | "partial" | "compacted" | null;
  getEditorPaddingX?: () => number | undefined;
}

export function loadCockpitUiConfig(): { enabled: boolean; mode: CockpitUiMode } {
  try {
    const raw = fs.readFileSync(getCockpitUiConfigPath(), "utf8");
    const parsed = JSON.parse(raw) as { enabled?: unknown; mode?: unknown };
    const enabled = typeof parsed.enabled === "boolean" ? parsed.enabled : true;
    const mode: CockpitUiMode = parsed.mode === "minimal" ? "minimal" : "full";
    return { enabled, mode };
  } catch {
    return { enabled: true, mode: "full" };
  }
}

export function saveCockpitUiConfig(enabled: boolean, mode: CockpitUiMode): void {
  const cfgPath = getCockpitUiConfigPath();
  try {
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
    fs.writeFileSync(cfgPath, JSON.stringify({ enabled, mode }, null, 2) + "\n", "utf8");
  } catch {
    // Non-fatal: keep runtime state even if filesystem is read-only
  }
}

function resolveAgentDir(): string {
  return process.env.PI_CODING_AGENT_DIR?.trim() || path.join(os.homedir(), ".pi", "agent");
}

export function getCockpitUiConfigPath(): string {
  return path.join(resolveAgentDir(), "cockpit-ui.json");
}

export function loadCockpitUiEnabled(): boolean {
  return loadCockpitUiConfig().enabled;
}

export function saveCockpitUiEnabled(enabled: boolean): void {
  saveCockpitUiConfig(enabled, loadCockpitUiConfig().mode);
}

export function readDeckTitle(): string {
  try {
    const sharedPath = path.join(os.homedir(), ".config", "herdr-app", "shared.json");
    const raw = fs.readFileSync(sharedPath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const title = parsed["pi-deck.title"];
    if (typeof title === "string") {
      const clean = sanitizeSingleLine(title);
      if (clean) return clean;
    }
  } catch {
    // Fallback to default title
  }
  return DEFAULT_DECK_TITLE;
}

export function formatTokensCompact(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${m >= 10 ? Math.round(m) : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    const k = tokens / 1_000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(k >= 10 ? 0 : 1)}k`;
  }
  return String(Math.round(tokens));
}

export function formatDurationCompact(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatReactorBar(percent: number, slots = 8): string {
  const clamped = Math.max(0, Math.min(100, percent));
  const filled = Math.max(0, Math.min(slots, Math.round((clamped / 100) * slots)));
  return "━".repeat(filled) + "─".repeat(Math.max(0, slots - filled));
}

export function formatToolPath(rawPath: string, cwd: string): string {
  const trimmed = sanitizeSingleLine(rawPath);
  if (!trimmed) return "";
  if (cwd) {
    try {
      const abs = path.isAbsolute(trimmed) ? trimmed : path.resolve(cwd, trimmed);
      const rel = path.relative(cwd, abs);
      if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
        return sanitizeSingleLine(rel.replace(/\\/g, "/"));
      }
    } catch {
      // Fall through to normalized path
    }
  }
  return sanitizeSingleLine(trimmed.replace(/\\/g, "/"));
}

function cwdBaseName(cwd: string): string {
  const cleanCwd = sanitizeSingleLine(cwd);
  if (!cleanCwd) return "workspace";
  return sanitizeSingleLine(path.basename(cleanCwd) || cleanCwd) || "workspace";
}

function buildDottedFill(gapWidth: number): string {
  if (gapWidth <= 0) return "";
  if (gapWidth < 7) return "─".repeat(gapWidth);
  const inner = "···";
  const sideLeft = Math.floor((gapWidth - inner.length) / 2);
  const sideRight = gapWidth - inner.length - sideLeft;
  return "─".repeat(sideLeft) + inner + "─".repeat(sideRight);
}

function buildFramedLine(
  left: string,
  right: string,
  width: number,
  borderStyle: (s: string) => string,
  dottedFill = false,
  customFill?: (gapWidth: number) => string,
): string {
  if (width <= 0) return "";
  const leftW = visibleWidth(left);
  const rightW = visibleWidth(right);

  if (leftW + rightW <= width) {
    const gap = width - leftW - rightW;
    if (gap <= 0) return left + right;
    const fill = customFill ? customFill(gap) : borderStyle(dottedFill ? buildDottedFill(gap) : "─".repeat(gap));
    return left + fill + right;
  }

  // Need to truncate gracefully so total visibleWidth === width (or <= width when tiny)
  const minRightBudget = Math.min(rightW, Math.max(0, Math.floor(width * 0.45)));
  const fittedRight = rightW > minRightBudget ? truncateToWidth(right, minRightBudget, "") : right;
  const actualRightW = visibleWidth(fittedRight);
  const leftBudget = Math.max(0, width - actualRightW);
  const fittedLeft = leftW > leftBudget ? truncateToWidth(left, leftBudget, "") : left;
  const actualLeftW = visibleWidth(fittedLeft);
  const gap = Math.max(0, width - actualLeftW - actualRightW);
  const fill = gap > 0 ? (customFill ? customFill(gap) : borderStyle("─".repeat(gap))) : "";
  return fittedLeft + fill + fittedRight;
}

function ensureWidthExact(line: string, width: number, fillChar = "─", borderStyle?: (s: string) => string): string {
  if (width <= 0) return "";
  const w = visibleWidth(line);
  if (w === width) return line;
  if (w > width) return truncateToWidth(line, width, "");
  const pad = fillChar.repeat(width - w);
  return line + (borderStyle ? borderStyle(pad) : pad);
}

export function formatHeaderLines(
  input: CockpitHeaderInput,
  width: number,
  theme: ThemeLike,
): string[] {
  if (width <= 0) return [""];
  const border = (s: string) => theme.fg("border", s);
  const accent = (s: string) => theme.fg("accent", s);
  const dim = (s: string) => theme.fg("dim", s);
  const muted = (s: string) => theme.fg("muted", s);
  const toolTitle = (s: string) => theme.fg("toolTitle", s);
  const code = (s: string) => theme.fg("mdCode", s);

  const modelLabel = sanitizeSingleLine(input.modelId || "unknown") || "unknown";
  const wsName = cwdBaseName(input.cwd);
  const cleanBranch = sanitizeSingleLine(input.gitBranch);
  const branchSeg = cleanBranch ? " " + code(`(${cleanBranch})`) : "";
  const cleanDeckTitle = sanitizeSingleLine(input.deckTitle) || DEFAULT_DECK_TITLE;

  const buildSkillChipCandidates = (): string[] => {
    const raw = input.loadedSkills;
    if (!raw || raw.length === 0) return [];
    const full = raw.filter((s) => s.status === "full");
    const partial = raw.filter((s) => s.status === "partial");
    const compacted = raw.filter((s) => s.status === "compacted");
    if (full.length > 0) {
      const n1 = sanitizeSingleLine(full[0]!.name);
      if (full.length === 1) {
        return [code(`❖ ${n1}`), code("❖ 1")];
      }
      if (full.length === 2) {
        const n2 = sanitizeSingleLine(full[1]!.name);
        return [code(`❖ ${n1} · ${n2}`), code(`❖ ${n1} +1`), code("❖ 2")];
      }
      return [code(`❖ ${n1} +${full.length - 1}`), code(`❖ ${full.length}`)];
    }
    if (partial.length > 0) {
      const warn = (s: string) => theme.fg("warning", s);
      const n1 = sanitizeSingleLine(partial[0]!.name);
      if (partial.length === 1) {
        return [warn(`◈ ${n1}`), warn("◈ 1")];
      }
      return [warn(`◈ ${n1} +${partial.length - 1}`), warn(`◈ ${partial.length}`)];
    }
    if (compacted.length > 0) {
      return [dim(`◇ ${compacted.length}`)];
    }
    return [];
  };

  let left: string;
  let rightBase: string;
  const stepGlyph = renderThinkingStepGlyph(sanitizeSingleLine(input.thinkingLevel), theme);
  const thinkStepSeg = stepGlyph ? " " + stepGlyph : "";

  if (input.isSubagent) {
    const roleUpper = sanitizeSingleLine(input.roleId || "WORKER").toUpperCase() || "WORKER";
    const modeTag = input.writable ? "R/W" : "R/O";
    const roleTone = input.writable ? "warning" : "mdCode";
    const cleanParent = sanitizeSingleLine(input.parentAddress);
    const parentSeg = cleanParent ? "  " + dim(`↑${cleanParent}`) : "";
    left =
      theme.fg(roleTone, "▍") +
      " " +
      boldText(theme, theme.fg(roleTone, roleUpper)) +
      dim(`·${modeTag}`) +
      "  " +
      toolTitle(wsName) +
      branchSeg +
      " ";
    rightBase = muted(modelLabel) + thinkStepSeg + parentSeg;
  } else {
    const cleanTier = sanitizeSingleLine(input.activeTier);
    const tierSeg = cleanTier
      ? dim(" · ") + boldText(theme, accent(`/${cleanTier.toUpperCase()}`))
      : "";
    left =
      accent("▍") +
      " " +
      boldText(theme, toolTitle(cleanDeckTitle)) +
      dim(" · ") +
      muted(wsName) +
      branchSeg +
      " ";
    rightBase = muted(modelLabel) + thinkStepSeg + tierSeg;
  }

  let skillSeg = "";
  const skillCandidates = buildSkillChipCandidates();
  if (skillCandidates.length > 0) {
    const baseRightW = visibleWidth(" " + rightBase);
    const leftW = visibleWidth(left);
    for (const candidate of skillCandidates) {
      const seg = candidate + "  ";
      if (leftW + visibleWidth(seg) + baseRightW <= width) {
        skillSeg = seg;
        break;
      }
    }
  }
  const right = " " + skillSeg + rightBase;

  const line1 = ensureWidthExact(
    buildFramedLine(left, right, width, border, false),
    width,
    "─",
    border,
  );
  return [line1];
}

export function formatEditorTopBorder(
  width: number,
  hiddenLineCount: number,
  input: CockpitEditorBorderInput,
  borderColor: (str: string) => string,
  theme: ThemeLike,
): string {
  if (width <= 0) return "";
  const border = (s: string) => theme.fg("border", s);
  const dim = (s: string) => theme.fg("dim", s);
  const muted = (s: string) => theme.fg("muted", s);

  if (width < 12) {
    return ensureWidthExact(border("─".repeat(width)), width, "─", border);
  }

  const hiddenSeg = hiddenLineCount > 0 ? dim(` ↑${hiddenLineCount}`) : "";
  const cleanTermId = sanitizeSingleLine(input.terminalId);
  const cleanModel = sanitizeSingleLine(input.modelId || "").replace(/^[^/]+\//, "");
  const activeTone = phaseToneToken(input.phase ?? "thinking", Boolean(input.compacting));
  const working = Boolean(input.isWorking);

  let left: string;
  if (input.isSubagent) {
    const roleUpper = sanitizeSingleLine(input.roleId || "WORKER").toUpperCase() || "WORKER";
    const roleTone = working ? activeTone : input.writable ? "warning" : "mdCode";
    const mark = working ? theme.fg(activeTone, "▍") + " " : borderColor("─ ");
    left = mark + theme.fg(roleTone, `[${roleUpper}]`) + hiddenSeg + " ";
  } else if (cleanTermId) {
    const mark = working ? theme.fg(activeTone, "▍") + " " : borderColor("─ ");
    const coord = working ? theme.fg(activeTone, cleanTermId) : dim(cleanTermId);
    const modelSeg =
      cleanModel && cleanModel !== "unknown" && width >= 62
        ? dim(" · ") + (working ? muted(cleanModel) : dim(cleanModel))
        : "";
    left = mark + coord + modelSeg + hiddenSeg + " ";
  } else {
    left = working
      ? theme.fg(activeTone, "▍") + hiddenSeg + " "
      : hiddenSeg
        ? borderColor("─") + hiddenSeg + " "
        : borderColor("─");
  }

  const thinkingUpper = sanitizeSingleLine(input.thinkingLevel || "off").toUpperCase() || "OFF";
  const cleanTier = sanitizeSingleLine(input.activeTier);
  const rightItems: string[] = [];
  if (input.isBashMode) {
    rightItems.push(boldText(theme, theme.fg("success", "! BASH")));
  } else {
    if (thinkingUpper !== "OFF") {
      const thinkStep = renderThinkingStepGlyph(thinkingUpper, theme);
      const thinkText = muted(thinkingUpper);
      rightItems.push(thinkStep ? `${thinkStep} ${thinkText}` : thinkText);
    }
    if (cleanTier) {
      rightItems.push(boldText(theme, theme.fg("accent", `/${cleanTier.toUpperCase()}`)));
    }
  }
  const rightBadge = rightItems.join(dim(" · "));
  const right =
    width >= 30 && rightBadge
      ? " " + rightBadge + borderColor(" ─")
      : borderColor(" ─");

  const safeRight =
    rightBadge && visibleWidth(right) > Math.floor(width * 0.55)
      ? rightBadge + borderColor(" ─")
      : right;
  return ensureWidthExact(
    buildFramedLine(left, safeRight, width, border, false),
    width,
    "─",
    border,
  );
}

export function formatEditorBottomBorder(
  width: number,
  hiddenLineCount: number,
  isWorking: boolean,
  borderColor: (str: string) => string,
  theme: ThemeLike,
  meta?: CockpitEditorBottomMeta,
): string {
  if (width <= 0) return "";
  const border = (s: string) => theme.fg("border", s);
  const dim = (s: string) => theme.fg("dim", s);
  const muted = (s: string) => theme.fg("muted", s);

  if (width < 12) {
    return ensureWidthExact(border("─".repeat(width)), width, "─", border);
  }

  const hiddenSeg = hiddenLineCount > 0 ? dim(` ↓${hiddenLineCount}`) : "";

  // Idle state (Dark Cockpit): clean calm MK-V horizontal rule (/hud lives once in footer).
  if (!isWorking) {
    const left = hiddenSeg ? borderColor("─") + hiddenSeg + " " : borderColor("─");
    const right = borderColor("─");
    return ensureWidthExact(buildFramedLine(left, right, width, border, false), width, "─", border);
  }

  // Working state: Engraved Inline Laser Telemetry (keep solid plate strictly for BLOCKED alert).
  const elapsedSec =
    typeof meta?.phaseElapsedMs === "number" &&
    Number.isFinite(meta.phaseElapsedMs) &&
    meta.phaseElapsedMs >= 100
      ? ` · ${(meta.phaseElapsedMs / 1000).toFixed(1)}s`
      : "";
  let phaseVerb = "EXEC";
  let phaseDetail = elapsedSec;
  let plateToken = "warning";
  let isBlocked = false;
  if (meta?.compacting) {
    phaseVerb = "COMPACT";
    phaseDetail = elapsedSec;
    plateToken = "thinkingMax";
  } else if (meta?.phase && meta.phase !== "idle") {
    if (meta.phase === "thinking") {
      phaseVerb = "THINK";
      phaseDetail = elapsedSec;
      plateToken = "accent";
    } else if (meta.phase === "streaming") {
      phaseVerb = "STREAM";
      phaseDetail =
        typeof meta.tokPerSec === "number" && Number.isFinite(meta.tokPerSec) && meta.tokPerSec > 0
          ? ` · ${Math.round(meta.tokPerSec)} t/s`
          : elapsedSec;
      plateToken = "mdCode";
    } else if (meta.phase === "blocked") {
      isBlocked = true;
      plateToken = "error";
    } else if (meta.phase === "tool" || meta.phase === "waiting_sub") {
      const toolTag = meta.activeToolName
        ? ` · ${sanitizeSingleLine(meta.activeToolName).toUpperCase().slice(0, 12)}`
        : "";
      phaseVerb = "EXEC";
      phaseDetail = `${toolTag}${elapsedSec}`;
      plateToken = "warning";
    }
  }
  const flashToken = meta?.phaseFlash ? "toolTitle" : plateToken;
  const left = isBlocked
    ? borderColor("─") +
      renderInvertedPlate(theme, " ▲ BLOCKED ", "error", "error") +
      hiddenSeg +
      " "
    : borderColor("─ ") +
      theme.fg(flashToken, "▍") +
      " " +
      boldText(theme, theme.fg(plateToken, phaseVerb)) +
      dim(phaseDetail) +
      hiddenSeg +
      " ";

  const speedSamples = meta?.speedHistory ?? [];
  const hasLiveRate = typeof meta?.tokPerSec === "number" && Number.isFinite(meta.tokPerSec) && meta.tokPerSec > 0;
  const showSpark = width >= 48 && (speedSamples.length > 0 || hasLiveRate);
  const sparkTone = phaseToneToken(meta?.phase ?? "streaming", Boolean(meta?.compacting));
  const sparkSeg = showSpark
    ? renderBrailleSparkline(
        hasLiveRate ? [...speedSamples, meta!.tokPerSec!] : speedSamples,
        6,
        sparkTone,
        theme,
      ) + " "
    : "";

  const right =
    width >= 30
      ? " " + sparkSeg + dim("ESC") + borderColor(" ─")
      : borderColor(" ─");

  return ensureWidthExact(buildFramedLine(left, right, width, border, false), width, "─", border);
}

export function sumBranchCost(branch: readonly unknown[]): number {
  let total = 0;
  for (const raw of branch) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as { type?: unknown; message?: unknown };
    if (entry.type !== "message" || !entry.message || typeof entry.message !== "object") continue;
    const msg = entry.message as { role?: unknown; usage?: unknown };
    if (msg.role !== "assistant" || !msg.usage || typeof msg.usage !== "object") continue;
    const cost = (msg.usage as { cost?: unknown }).cost;
    if (cost && typeof cost === "object") {
      const c = (cost as { total?: unknown }).total;
      if (typeof c === "number" && Number.isFinite(c) && c > 0) {
        total += c;
      }
    }
  }
  return total;
}

function formatSplitCost(cost: number, theme: ThemeLike): string {
  const fixed = cost.toFixed(2);
  const dot = fixed.indexOf(".");
  if (dot === -1) return theme.fg("toolTitle", `$${fixed}`);
  return theme.fg("toolTitle", `$${fixed.slice(0, dot)}`) + theme.fg("muted", fixed.slice(dot));
}

export function formatFooterLine(
  input: CockpitFooterInput,
  width: number,
  theme: ThemeLike,
): string {
  if (width <= 0) return "";
  const dim = (s: string) => theme.fg("dim", s);
  const muted = (s: string) => theme.fg("muted", s);
  const warn = (s: string) => theme.fg("warning", s);
  const err = (s: string) => theme.fg("error", s);
  const toolTitle = (s: string) => theme.fg("toolTitle", s);

  const wsName = cwdBaseName(input.cwd);
  const ctxPct =
    typeof input.contextPercent === "number" && Number.isFinite(input.contextPercent)
      ? Math.max(0, Math.min(100, Math.round(input.contextPercent)))
      : null;
  const budget = computeCompactionBudget({
    tokens: input.contextTokens,
    contextWindow: input.contextWindow,
    reserveTokens: input.reserveTokens ?? null,
    compactionEnabled: input.compactionEnabled ?? true,
  });
  const isOver = budget.hasCustomGate && budget.compactAtPct !== null && ctxPct !== null
    ? budget.isOverGate || ctxPct >= budget.compactAtPct
    : ctxPct !== null && ctxPct >= 85;
  const isNear = budget.hasCustomGate && budget.compactAtPct !== null && ctxPct !== null
    ? !isOver && ctxPct >= budget.compactAtPct * 0.78
    : !isOver && ctxPct !== null && ctxPct >= 70;
  const ctxColor = isOver ? err : isNear ? warn : muted;

  const padOuter = width >= 44;
  const innerWidth = padOuter ? width - 4 : width;
  const wrapOuter = (inner: string): string => (padOuter ? "  " + inner + "  " : inner);

  // Left: <folder> + optional branch + swarm status micro-indicator (no solid plates!)
  const cleanBranch = sanitizeSingleLine(input.gitBranch);
  const branchSeg = cleanBranch && innerWidth >= 88 ? dim(" · ") + dim(cleanBranch) : "";
  const wsSeg = muted(wsName);
  const liveW = Math.max(0, Math.floor(input.liveWorkers || 0));
  const queuedW = Math.max(0, Math.floor(input.queuedWorkers || 0));
  const workersSeg =
    liveW > 0 && queuedW > 0
      ? `  ${theme.fg("accent", "●")} ${theme.fg("accent", `${liveW}L`)}${dim("·")}${muted(`${queuedW}Q`)}`
      : liveW > 0
        ? `  ${theme.fg("accent", "●")} ${theme.fg("accent", `${liveW}L`)}`
        : queuedW > 0
          ? `  ${dim("◌")} ${muted(`${queuedW}Q`)}`
          : "";
  const leftFull = wsSeg + branchSeg + workersSeg;
  const leftCompact = wsSeg + workersSeg;

  // Center Chronograph Scale: single crisp slider bar + explicit micro-stencils
  const ctxBarFull =
    ctxPct !== null
      ? `${dim("CTX")} ${ctxColor(`${ctxPct}%`)} ${renderCompactionTachBar(ctxPct, budget.compactAtPct, 8, theme)}`
      : "";
  const ctxBarCompact =
    ctxPct !== null
      ? `${ctxColor(`${ctxPct}%`)} ${renderCompactionTachBar(ctxPct, budget.compactAtPct, 6, theme)}`
      : "";
  const ctxPctOnly = ctxPct !== null ? ctxColor(`${ctxPct}%`) : "";

  const cacheSeg =
    typeof input.cacheHitPct === "number" && Number.isFinite(input.cacheHitPct) && input.cacheHitPct > 0
      ? `${dim("HIT")} ${muted(`${Math.round(input.cacheHitPct)}%`)}`
      : "";

  const showLiveSpeed =
    (input.isWorking ?? true) &&
    typeof input.tokPerSec === "number" &&
    Number.isFinite(input.tokPerSec) &&
    input.tokPerSec > 0;
  const speedSeg = showLiveSpeed
    ? (() => {
        const samples =
          Array.isArray(input.speedHistory) && input.speedHistory.length > 0
            ? [...input.speedHistory, input.tokPerSec!]
            : [input.tokPerSec!];
        return `${renderBrailleSparkline(samples, 4, "mdCode", theme)} ${theme.fg("mdCode", `${Math.round(input.tokPerSec!)} t/s`)}`;
      })()
    : "";

  // Right: $<cost> · /hud (minimal; details live in /hud)
  const costSeg = input.totalCost > 0 ? formatSplitCost(input.totalCost, theme) : "";
  const hudHint = dim("/hud");
  const rightFull = costSeg ? `${costSeg}${dim(" · ")}${hudHint}` : hudHint;
  const rightCostOnly = costSeg || hudHint;

  const joinPresent = (parts: string[], glue: string) => parts.filter(Boolean).join(glue);
  const centerSep = dim("  ·  ");
  const midFull = joinPresent([ctxBarFull, cacheSeg, speedSeg], centerSep);
  const midNoSpeed = joinPresent([ctxBarFull, cacheSeg], centerSep);
  const midCompact = joinPresent([ctxBarCompact, speedSeg], centerSep);

  const variants: Array<{ left: string; mid: string; right: string }> = input.minimal
    ? [
        { left: leftCompact, mid: ctxBarCompact, right: rightCostOnly },
        { left: leftCompact, mid: ctxPctOnly, right: costSeg },
        { left: wsSeg, mid: ctxPctOnly, right: costSeg },
        { left: wsSeg, mid: "", right: costSeg },
      ]
    : innerWidth >= 56
      ? [
          { left: leftFull, mid: midFull, right: rightFull },
          { left: leftCompact, mid: midFull, right: rightFull },
          { left: leftCompact, mid: midNoSpeed, right: rightFull },
          { left: leftCompact, mid: ctxBarFull, right: rightFull },
          { left: leftCompact, mid: midCompact, right: rightCostOnly },
          { left: leftCompact, mid: ctxBarCompact, right: rightCostOnly },
          { left: wsSeg, mid: ctxPctOnly, right: costSeg },
        ]
      : [
          { left: leftCompact, mid: ctxPctOnly, right: costSeg },
          { left: wsSeg, mid: ctxPctOnly, right: costSeg },
          { left: wsSeg, mid: "", right: costSeg },
        ];

  for (const v of variants) {
    const leftW = visibleWidth(v.left);
    const midW = visibleWidth(v.mid);
    const rightW = visibleWidth(v.right);
    const minSepW =
      (v.left && v.mid ? 2 : 0) +
      (v.mid && v.right ? 2 : 0) +
      (!v.mid && v.left && v.right ? 2 : 0);

    if (leftW + midW + rightW + minSepW <= innerWidth) {
      const remaining = innerWidth - (leftW + midW + rightW);
      if (v.mid) {
        const leftGap = Math.max(2, Math.floor(remaining / 2));
        const rightGap = Math.max(2, remaining - leftGap);
        return wrapOuter(v.left + " ".repeat(leftGap) + v.mid + " ".repeat(rightGap) + v.right);
      }
      if (v.left && v.right) {
        return wrapOuter(v.left + " ".repeat(remaining) + v.right);
      }
      return wrapOuter(joinPresent([v.left, v.mid, v.right], " "));
    }
  }

  const tight = joinPresent([wsSeg, ctxPctOnly, costSeg], dim("  "));
  return wrapOuter(truncateToWidth(tight, innerWidth, "…"));
}

function truncateTextSingleLine(raw: unknown, maxLen: number): string {
  const s = sanitizeSingleLine(raw).replace(/\s+/g, " ");
  if (!s) return "";
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

export function summarizeToolTarget(toolName: string, args: unknown, cwd: string): { label: string; detail: string } {
  const a = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
  const rawPath = typeof a.file_path === "string" ? a.file_path : typeof a.path === "string" ? a.path : "";
  switch (toolName) {
    case "bash": {
      const cmd = truncateTextSingleLine(a.command, 72);
      const timeout = typeof a.timeout === "number" && Number.isFinite(a.timeout) && a.timeout > 0 ? ` [${a.timeout}s]` : "";
      return { label: "BASH", detail: cmd + timeout };
    }
    case "read": {
      const p = rawPath ? formatToolPath(rawPath, cwd) : "";
      const hasOffset = typeof a.offset === "number" && Number.isFinite(a.offset);
      const hasLimit = typeof a.limit === "number" && Number.isFinite(a.limit);
      let range = "";
      if (hasOffset && hasLimit) range = ` [L${a.offset}..+${a.limit}]`;
      else if (hasOffset) range = ` [L${a.offset}..]`;
      else if (hasLimit) range = ` [L1..${a.limit}]`;
      return { label: "READ", detail: p + range };
    }
    case "edit": {
      const p = rawPath ? formatToolPath(rawPath, cwd) : "";
      const count = Array.isArray(a.edits) && a.edits.length > 1 ? ` [×${a.edits.length}]` : "";
      return { label: "EDIT", detail: p + count };
    }
    case "write": {
      const p = rawPath ? formatToolPath(rawPath, cwd) : "";
      return { label: "WRITE", detail: p };
    }
    case "herdr_dispatch": {
      let target = "";
      if (Array.isArray(a.workers) && a.workers.length > 0) {
        const roleCounts = new Map<string, number>();
        for (const w of a.workers) {
          if (!w || typeof w !== "object") continue;
          const rawRole = (w as Record<string, unknown>).role;
          const roleName = typeof rawRole === "string" && sanitizeSingleLine(rawRole)
            ? sanitizeSingleLine(rawRole).toUpperCase()
            : "";
          if (roleName) roleCounts.set(roleName, (roleCounts.get(roleName) ?? 0) + 1);
        }
        const roleSummary = [...roleCounts.entries()]
          .slice(0, 3)
          .map(([r, c]) => (c > 1 ? `${r}×${c}` : r))
          .join("+");
        target = `${a.workers.length} WORKERS${roleSummary ? ` (${roleSummary})` : ""}`;
      } else {
        const role = typeof a.role === "string" && sanitizeSingleLine(a.role)
          ? sanitizeSingleLine(a.role).toUpperCase()
          : "WORKER";
        const title = truncateTextSingleLine(a.title, 36);
        target = title ? `${role} · ${title}` : role;
      }
      const mode = a.wait === false ? " [ASYNC]" : " [WAIT]";
      return { label: "DISPATCH", detail: target + mode };
    }
    case "grep": {
      const pat = truncateTextSingleLine(a.pattern, 48);
      const p = rawPath ? formatToolPath(rawPath, cwd) : "";
      const detail = pat && p ? `${pat} (${p})` : pat || p;
      return { label: "GREP", detail };
    }
    case "find": {
      const pat = truncateTextSingleLine(a.pattern, 48);
      const p = rawPath ? formatToolPath(rawPath, cwd) : "";
      const detail = pat && p ? `${pat} (${p})` : pat || p;
      return { label: "FIND", detail };
    }
    case "ls": {
      const p = rawPath ? formatToolPath(rawPath, cwd) : ".";
      return { label: "LS", detail: p };
    }
    case "ask_user": {
      const title = truncateTextSingleLine(a.title, 56);
      const questions = Array.isArray(a.questions) ? a.questions : [];
      const firstQ =
        questions[0] && typeof questions[0] === "object"
          ? (questions[0] as Record<string, unknown>)
          : null;
      const firstPrompt = firstQ ? truncateTextSingleLine(firstQ.prompt ?? firstQ.label, 56) : "";
      const fallbackPrompt = truncateTextSingleLine(a.prompt, 56);
      const detail = title || firstPrompt || fallbackPrompt;
      return { label: "ASK", detail };
    }
    case "herdr_report": {
      const status = typeof a.status === "string" && sanitizeSingleLine(a.status)
        ? sanitizeSingleLine(a.status).toUpperCase()
        : "";
      const summary = truncateTextSingleLine(a.summary, 48);
      const detail = status && summary ? `[${status}] ${summary}` : status ? `[${status}]` : summary;
      return { label: "REPORT", detail };
    }
    case "web_search": {
      const queries = Array.isArray(a.queries) ? a.queries : [];
      const q = truncateTextSingleLine(a.query ?? queries[0], 56);
      const extra = queries.length > 1 ? ` (+${queries.length - 1})` : "";
      return { label: "SEARCH", detail: q + extra };
    }
    case "fetch_content": {
      const urls = Array.isArray(a.urls) ? a.urls : [];
      const u = truncateTextSingleLine(a.url ?? urls[0], 56);
      const extra = urls.length > 1 ? ` (+${urls.length - 1})` : "";
      return { label: "FETCH", detail: u + extra };
    }
    default:
      return { label: sanitizeSingleLine(toolName).toUpperCase(), detail: "" };
  }
}

const COLD_READ_TOOLS = new Set<string>([
  "read",
  "grep",
  "find",
  "ls",
  "web_search",
  "fetch_content",
  "get_search_content",
  "source_check",
]);
const WARM_WRITE_TOOLS = new Set<string>(["edit", "write"]);

function countTextLines(text: unknown): number {
  if (typeof text !== "string" || text.length === 0) return 0;
  return text.split(/\r?\n/).length;
}

export function estimateToolDiffCounts(
  toolName: string,
  args: unknown,
): { added: number; removed: number } | null {
  if (!args || typeof args !== "object") return null;
  const a = args as Record<string, unknown>;
  if (toolName === "write") {
    const lines = countTextLines(a.content);
    return lines > 0 ? { added: lines, removed: 0 } : null;
  }
  if (toolName === "edit") {
    const edits = Array.isArray(a.edits)
      ? a.edits
      : typeof a.oldText === "string" || typeof a.newText === "string"
        ? [{ oldText: a.oldText, newText: a.newText }]
        : [];
    let added = 0;
    let removed = 0;
    for (const e of edits) {
      if (!e || typeof e !== "object") continue;
      const rec = e as Record<string, unknown>;
      const oldLines = typeof rec.oldText === "string" ? rec.oldText.split(/\r?\n/) : [];
      const newLines = typeof rec.newText === "string" ? rec.newText.split(/\r?\n/) : [];
      let p = 0;
      while (p < oldLines.length && p < newLines.length && oldLines[p] === newLines[p]) p++;
      let s = 0;
      while (
        s < oldLines.length - p &&
        s < newLines.length - p &&
        oldLines[oldLines.length - 1 - s] === newLines[newLines.length - 1 - s]
      ) {
        s++;
      }
      removed += Math.max(0, oldLines.length - p - s);
      added += Math.max(0, newLines.length - p - s);
    }
    if (added > 0 || removed > 0) return { added, removed };
  }
  return null;
}

function extractDispatchRoleItems(
  args: unknown,
  isRunning = false,
): Array<{ role: string; queued?: boolean }> {
  if (!args || typeof args !== "object") return [];
  const a = args as Record<string, unknown>;
  const list = Array.isArray(a.workers)
    ? a.workers
    : Array.isArray(a.nodes)
      ? a.nodes
      : null;
  if (list && list.length > 0) {
    const items: Array<{ role: string; queued?: boolean }> = [];
    for (const w of list) {
      if (!w || typeof w !== "object") continue;
      const rec = w as Record<string, unknown>;
      const r = rec.role;
      const hasDeps = Array.isArray(rec.dependsOn) && rec.dependsOn.length > 0;
      items.push({
        role: typeof r === "string" && sanitizeSingleLine(r) ? sanitizeSingleLine(r) : "worker",
        queued: isRunning && hasDeps,
      });
    }
    return items;
  }
  if (typeof a.role === "string" && sanitizeSingleLine(a.role)) {
    return [{ role: sanitizeSingleLine(a.role) }];
  }
  return [];
}

export function formatToolCallHeader(
  toolName: string,
  args: unknown,
  state: CockpitToolState,
  cwd: string,
  theme: ThemeLike,
): string {
  const isBash = toolName === "bash";
  const hasExitCode = typeof state.exitCode === "number" && Number.isFinite(state.exitCode);
  const isNotableDuration =
    typeof state.durationMs === "number" &&
    Number.isFinite(state.durationMs) &&
    (!isBash || state.isError || (hasExitCode && state.exitCode !== 0) || state.durationMs >= 250);
  const durationText = isNotableDuration
    ? theme.fg("dim", ` · ${formatDurationCompact(state.durationMs!)}`)
    : "";

  // Skill cartridge header for `read` targeting SKILL.md
  let skillMeta = state.skillMeta;
  if (!skillMeta && toolName === "read" && args && typeof args === "object") {
    const a = args as Record<string, unknown>;
    const rawPath = typeof a.file_path === "string" ? a.file_path : typeof a.path === "string" ? a.path : "";
    const derived = rawPath ? deriveSkillNameFromPath(rawPath) : null;
    if (derived) {
      skillMeta = {
        name: derived,
        status: state.isRunning ? "running" : "full",
      };
    }
  }
  if (toolName === "read" && skillMeta?.name) {
    const sName = sanitizeSingleLine(skillMeta.name);
    if (state.isError) {
      const rail = theme.fg("error", "▍");
      const errPlate = renderInvertedPlate(theme, "[ERR]", "error", "error");
      return `${rail} ${errPlate} ${theme.fg("error", "[SKILL]")} ${theme.fg("muted", sName)}${durationText}`;
    }
    if (state.isRunning || skillMeta.status === "running") {
      const rail = theme.fg("warning", "▍");
      const glyph = theme.fg("warning", "◢");
      const badge = theme.fg("warning", "[SKILL]");
      return `${rail} ${glyph} ${badge} ${theme.fg("toolTitle", sName)}${durationText}`;
    }
    if (skillMeta.status === "partial") {
      const rail = theme.fg("warning", "▍");
      const glyph = theme.fg("warning", "◇");
      const badge = theme.fg("warning", "[SKILL]");
      return `${rail} ${glyph} ${badge} ${theme.fg("toolTitle", sName)}${theme.fg("warning", " · PARTIAL")}${durationText}`;
    }
    const rail = theme.fg("mdCode", "▍");
    const glyph = theme.fg("mdCode", "❖");
    const badge = theme.fg("mdCode", "[SKILL]");
    return `${rail} ${glyph} ${badge} ${theme.fg("toolTitle", sName)}${theme.fg("mdCode", " · FULL")}${durationText}`;
  }

  const { label, detail } = summarizeToolTarget(toolName, args, cwd);
  const sep = detail ? " " : "";

  let metricSuffix = "";
  if (
    (typeof state.diffAdded === "number" && state.diffAdded > 0) ||
    (typeof state.diffRemoved === "number" && state.diffRemoved > 0)
  ) {
    const add = Math.max(0, state.diffAdded ?? 0);
    const rem = Math.max(0, state.diffRemoved ?? 0);
    const parts: string[] = [];
    if (add > 0) parts.push(theme.fg("success", `+${add}`));
    if (rem > 0) parts.push(theme.fg("error", `-${rem}`));
    metricSuffix = `  ${parts.join(" ")} ${renderDiffRatioBar(add, rem, 6, theme)}`;
  } else if (isBash && hasExitCode && state.exitCode !== 0) {
    // Dark Cockpit rule: silent on exit 0, illuminate red [ERR N] ONLY on non-zero exit code!
    metricSuffix = `  ${renderInvertedPlate(theme, `[ERR ${state.exitCode}]`, "error", "error")}`;
  } else if (toolName === "herdr_dispatch") {
    const mag = renderDispatchMagazine(extractDispatchRoleItems(args, state.isRunning), theme, 5);
    if (mag) metricSuffix = `  ${mag}`;
  }

  if (state.isError) {
    const rail = theme.fg("error", "▍");
    const errTag = hasExitCode && state.exitCode !== 0 ? `[ERR ${state.exitCode}]` : "[ERR]";
    const errPlate = renderInvertedPlate(theme, errTag, "error", "error");
    const labelText = theme.fg("error", label);
    const detailText = detail ? theme.fg("muted", detail) : "";
    const showMetric = !(isBash && hasExitCode && state.exitCode !== 0);
    return `${rail} ${errPlate} ${labelText}${sep}${detailText}${showMetric ? metricSuffix : ""}${durationText}`;
  }

  const isCold = COLD_READ_TOOLS.has(toolName);
  const isWarm = WARM_WRITE_TOOLS.has(toolName);
  const categoryGlyph = isCold
    ? "◎"
    : isWarm
      ? "◆"
      : toolName === "herdr_dispatch"
        ? "▮"
        : toolName === "ask_user"
          ? "▲"
          : "▸";
  const glyph = state.isRunning
    ? theme.fg("warning", "◢")
    : isCold
      ? theme.fg("mdCode", categoryGlyph)
      : toolName === "ask_user"
        ? theme.fg("warning", categoryGlyph)
        : theme.fg("success", categoryGlyph);

  let rail: string;
  let labelText: string;
  let detailText: string;

  if (toolName === "herdr_dispatch") {
    rail = theme.fg("accent", "▍");
    labelText = boldText(theme, theme.fg("accent", label));
    detailText = detail ? theme.fg("toolTitle", detail) : "";
  } else if (toolName === "ask_user") {
    rail = theme.fg("warning", "▍");
    labelText = boldText(theme, theme.fg("warning", label));
    detailText = detail ? theme.fg("toolTitle", detail) : "";
  } else if (isWarm) {
    rail = theme.fg("accent", "▍");
    labelText = boldText(theme, theme.fg("accent", label));
    detailText = detail ? theme.fg("toolTitle", detail) : "";
  } else if (isCold) {
    rail = theme.fg("mdCode", "▍");
    labelText = theme.fg("mdCode", label);
    detailText = detail ? theme.fg("muted", detail) : "";
  } else {
    rail = theme.fg("warning", "▍");
    labelText = theme.fg("toolTitle", label);
    detailText = detail ? theme.fg("muted", detail) : "";
  }

  return `${rail} ${glyph} ${labelText}${sep}${detailText}${metricSuffix}${durationText}`;
}

function formatElapsedMinSec(ms: number): string {
  const safeMs = Number.isFinite(ms) ? ms : 0;
  const totalSec = Math.max(0, Math.floor(safeMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function isReadOnlyWorkerRole(role: string): boolean {
  return isReadOnlyRoleName(role);
}

export function formatHarnessWidgetLine(
  workers: ReadonlyArray<CockpitLiveWorker>,
  now: number,
  width: number,
  theme: ThemeLike,
): string {
  if (!workers || workers.length === 0 || width <= 0) return "";
  const prefix =
    "  " +
    theme.fg("accent", "▍ ") +
    boldText(theme, theme.fg("toolTitle", "HARNESS LIVE"));
  const glue = theme.fg("dim", "  ·  ");

  const items = workers.map((w) => {
    const rawRole = sanitizeSingleLine(w.role || "WORKER").toUpperCase() || "WORKER";
    const shortRole = rawRole === "IMPLEMENTER" ? "IMPL" : rawRole;
    const rawLabel = sanitizeSingleLine(w.title || w.termName || w.role);
    const label = rawLabel.length > 28 ? `${rawLabel.slice(0, 27)}…` : rawLabel;
    if (w.queued) {
      return `${theme.fg("dim", "◌")} ${theme.fg("dim", shortRole)}${label ? " " + theme.fg("dim", label) : ""}${theme.fg("dim", " (QUE)")}`;
    }
    const elapsed = formatElapsedMinSec(now - w.startedAt);
    const timePart = theme.fg("dim", ` (${elapsed})`);

    if (w.status === "blocked") {
      return `${theme.fg("error", "▲")} ${theme.fg("error", shortRole)}${label ? " " + theme.fg("muted", label) : ""}${timePart}`;
    }
    if (isReadOnlyWorkerRole(rawRole)) {
      return `${theme.fg("mdCode", "◇")} ${theme.fg("mdCode", shortRole)}${label ? " " + theme.fg("muted", label) : ""}${timePart}`;
    }
    return `${theme.fg("accent", "●")} ${theme.fg("accent", shortRole)}${label ? " " + theme.fg("muted", label) : ""}${timePart}`;
  });

  const line = `${prefix}${glue}${items.join(glue)}`;
  return visibleWidth(line) > width ? truncateToWidth(line, width, "…") : line;
}

export class CockpitEditor extends CustomEditor {
  private readonly hostTui: TUI;
  private readonly getBorderInput: () => CockpitEditorBorderInput;
  private readonly getBottomMeta?: () => CockpitEditorBottomMeta;
  private readonly isWorkingFn: () => boolean;
  private readonly getUiTheme: () => ThemeLike;
  private relayTimer: ReturnType<typeof setInterval> | null = null;
  private relayStartedAt = 0;
  private lastPhaseKey = "";
  private phaseChangedAt = 0;

  constructor(
    tui: ConstructorParameters<typeof CustomEditor>[0],
    editorTheme: ConstructorParameters<typeof CustomEditor>[1],
    keybindings: ConstructorParameters<typeof CustomEditor>[2],
    options: {
      getBorderInput: () => CockpitEditorBorderInput;
      getBottomMeta?: () => CockpitEditorBottomMeta;
      isWorking: () => boolean;
      getUiTheme: () => ThemeLike;
      paddingX?: number;
    },
  ) {
    super(tui, editorTheme, keybindings, { paddingX: Math.max(2, options.paddingX ?? 2) });
    this.hostTui = tui;
    this.getBorderInput = options.getBorderInput;
    this.getBottomMeta = options.getBottomMeta;
    this.isWorkingFn = options.isWorking;
    this.getUiTheme = options.getUiTheme;
  }

  override setPaddingX(padding: number): void {
    const safe = Number.isFinite(padding) ? Math.floor(padding) : 0;
    super.setPaddingX(Math.max(2, safe));
  }

  syncAnimation(working: boolean): void {
    if (working) {
      if (!this.relayTimer) {
        this.relayStartedAt = Date.now();
        this.relayTimer = setInterval(() => {
          if (!this.isWorkingFn()) {
            this.stopAnimation();
            this.hostTui.requestRender();
            return;
          }
          this.hostTui.requestRender();
        }, RELAY_TICK_MS);
        this.relayTimer.unref?.();
      }
    } else if (this.relayTimer) {
      this.stopAnimation();
      this.lastPhaseKey = "";
      this.hostTui.requestRender();
    }
  }

  stopAnimation(): void {
    if (this.relayTimer) {
      clearInterval(this.relayTimer);
      this.relayTimer = null;
    }
  }

  protected override renderTopBorder(width: number, hiddenLineCount: number): string {
    const input = this.getBorderInput();
    const isBashMode = this.getText().startsWith("!");
    const working = this.isWorkingFn();
    this.syncAnimation(working);
    const now = Date.now();
    const curPhaseKey = `${input.compacting ? "compacting" : input.phase ?? "idle"}`;
    if (working && curPhaseKey !== this.lastPhaseKey) {
      if (this.lastPhaseKey !== "") {
        this.phaseChangedAt = now;
      }
      this.lastPhaseKey = curPhaseKey;
    }
    let relayTick: number | undefined;
    if (working) {
      const spec = buildMechaRelayFrames(
        input.phase ?? "thinking",
        Boolean(input.compacting),
        8,
        input.tokPerSec ?? null,
      );
      relayTick = Math.floor(Math.max(0, now - this.relayStartedAt) / spec.intervalMs);
    }
    return formatEditorTopBorder(
      width,
      hiddenLineCount,
      { ...input, isBashMode, isWorking: working, relayTick },
      (s) => this.borderColor(s),
      this.getUiTheme(),
    );
  }

  protected override renderBottomBorder(width: number, hiddenLineCount: number): string {
    const working = this.isWorkingFn();
    const meta = this.getBottomMeta?.();
    const phaseFlash =
      working &&
      this.phaseChangedAt > 0 &&
      Date.now() - this.phaseChangedAt < PHASE_DETENT_FLASH_MS;
    return formatEditorBottomBorder(
      width,
      hiddenLineCount,
      working,
      (s) => this.borderColor(s),
      this.getUiTheme(),
      meta ? { ...meta, phaseFlash } : undefined,
    );
  }
}

export class CockpitUiController {
  private enabled: boolean;
  private mode: CockpitUiMode;
  private deckTitle: string;
  private readonly telemetry: CockpitUiTelemetrySource;
  private mounted = false;
  private harnessWidgetMounted = false;
  private currentCtx: ExtensionContext | undefined;
  private ourEditorFactory: ReturnType<ExtensionContext["ui"]["getEditorComponent"]> | undefined;
  private activeEditor: CockpitEditor | undefined;
  private workingRowHidden = false;
  private lastWorkingMsg = "";
  private lastWorkingMsgAt = 0;
  private lastIndicatorTheme: ThemeLike | undefined;
  private cachedGitBranch: string | null = null;
  private cachedGitBranchCwd = "";
  private cachedGitBranchAt = 0;

  constructor(telemetry: CockpitUiTelemetrySource) {
    this.telemetry = telemetry;
    const cfg = loadCockpitUiConfig();
    this.enabled = cfg.enabled;
    this.mode = cfg.mode;
    this.deckTitle = readDeckTitle();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getMode(): CockpitUiMode {
    return this.mode;
  }

  refreshDeckTitle(): void {
    this.deckTitle = readDeckTitle();
  }

  syncHarnessWidget(ctx: ExtensionContext, force = false): void {
    if (ctx.mode !== "tui" || !this.enabled) return;
    if (typeof ctx.ui.setWidget !== "function") return;
    const live = this.telemetry.getLiveWorkers?.() ?? [];
    if (live.length > 0) {
      if (!this.harnessWidgetMounted || force) {
        ctx.ui.setWidget(
          HARNESS_WIDGET_KEY,
          (_tui, fallbackTheme) => ({
            render: (width: number) => {
              const workers = this.telemetry.getLiveWorkers?.() ?? [];
              if (workers.length === 0) return [];
              const activeTheme = ctx.ui.theme ?? fallbackTheme;
              return [formatHarnessWidgetLine(workers, Date.now(), width, activeTheme)];
            },
            invalidate: () => {},
          }),
          { placement: "aboveEditor" },
        );
        this.harnessWidgetMounted = true;
      }
    } else if (this.harnessWidgetMounted) {
      ctx.ui.setWidget(HARNESS_WIDGET_KEY, undefined);
      this.harnessWidgetMounted = false;
    }
  }

  private updateRadarIndicator(ctx: ExtensionContext, force = false): void {
    if (ctx.mode !== "tui" || !this.enabled) return;
    if (!force && this.lastIndicatorTheme === ctx.ui.theme) return;
    this.lastIndicatorTheme = ctx.ui.theme;
    ctx.ui.setWorkingIndicator({
      frames: RADAR_FRAMES.map((f) => ctx.ui.theme.fg("warning", f)),
      intervalMs: RADAR_INTERVAL_MS,
    });
  }

  syncWorkingState(ctx: ExtensionContext, force = false): void {
    if (ctx.mode !== "tui" || !this.enabled) return;
    this.updateRadarIndicator(ctx, force);
    this.syncHarnessWidget(ctx, force);

    const working = this.telemetry.isWorking();
    this.activeEditor?.syncAnimation(working);
    if (!working) {
      if (this.lastWorkingMsg !== "" || force) {
        this.lastWorkingMsg = "";
        ctx.ui.setWorkingMessage();
      }
      return;
    }

    const phase = this.telemetry.getPhase();
    let msg = "";
    if (phase === "thinking") {
      msg = "THINK · 深度推演中…";
    } else if (phase === "streaming") {
      const rate = this.telemetry.getTokPerSec();
      msg = rate !== null && rate > 0
        ? `STREAM · 生成响应 · ${Math.round(rate)} tok/s`
        : "STREAM · 生成响应中…";
    } else if (phase === "blocked") {
      const activeTool = this.telemetry.getActiveTool();
      const target = activeTool?.target ? ` · ${sanitizeSingleLine(activeTool.target)}` : "";
      msg = `BLOCKED · 等待用户响应${target}`;
    } else if (phase === "tool" || phase === "waiting_sub") {
      const activeTool = this.telemetry.getActiveTool();
      if (activeTool) {
        const nameUpper = sanitizeSingleLine(activeTool.name).toUpperCase();
        const cleanTarget = sanitizeSingleLine(activeTool.target);
        const target = cleanTarget ? ` · ${cleanTarget}` : "";
        msg = `EXEC · ${nameUpper}${target}`;
      } else {
        msg = phase === "waiting_sub" ? "EXEC · 等待子智能体响应…" : "EXEC · 执行工具中…";
      }
    }

    const now = Date.now();
    if (!force && msg === this.lastWorkingMsg) return;
    if (!force && phase === "streaming" && now - this.lastWorkingMsgAt < WORKING_MSG_THROTTLE_MS) return;

    this.lastWorkingMsg = msg;
    this.lastWorkingMsgAt = now;
    if (msg) ctx.ui.setWorkingMessage(msg);
    else ctx.ui.setWorkingMessage();
  }

  apply(ctx: ExtensionContext): void {
    if (ctx.mode !== "tui") return;
    if (!this.enabled) {
      this.restore(ctx);
      return;
    }

    this.deckTitle = readDeckTitle();
    this.mounted = true;
    this.currentCtx = ctx;

    ctx.ui.setHiddenThinkingLabel("◈ NEURAL TRACE");
    this.updateRadarIndicator(ctx, true);
    this.syncWorkingState(ctx, true);

    // 1. Tactical Header
    ctx.ui.setHeader((tui, fallbackTheme) => {
      let cachedWidth = 0;
      let cachedLines: string[] = [];
      let cachedKey = "";
      let cachedTheme: ThemeLike | undefined;
      return {
        render: (width: number) => {
          const activeTheme = ctx.ui.theme ?? fallbackTheme;
          const gitBranch = this.readBranchFallback(ctx);
          const modelId = ctx.model?.id || "unknown";
          const thinkingLevel = ctx.thinkingLevel || "off";
          const roleId = this.telemetry.isSubagent ? this.telemetry.getRoleId(ctx) : null;
          const writable = this.telemetry.isSubagent ? this.telemetry.isRoleWritable(ctx) : false;
          const parentAddress = this.telemetry.isSubagent ? this.telemetry.getParentAddress() : null;
          const activeTier = this.telemetry.isSubagent ? null : this.telemetry.getActiveTier(ctx);
          const loadedSkills = this.telemetry.getLoadedSkills?.() ?? [];
          const skillsKey = loadedSkills.map((s) => `${s.name}:${s.status}`).join(",");
          const key = `${width}|${this.deckTitle}|${ctx.cwd}|${gitBranch}|${modelId}|${thinkingLevel}|${roleId}|${writable}|${parentAddress}|${activeTier}|${skillsKey}`;
          if (key === cachedKey && width === cachedWidth && cachedTheme === activeTheme) {
            return cachedLines;
          }
          cachedWidth = width;
          cachedKey = key;
          cachedTheme = activeTheme;
          cachedLines = formatHeaderLines(
            {
              deckTitle: this.deckTitle,
              isSubagent: this.telemetry.isSubagent,
              terminalId: this.telemetry.terminalId,
              roleId,
              writable,
              parentAddress,
              activeTier,
              cwd: ctx.cwd,
              gitBranch,
              modelId,
              thinkingLevel,
              loadedSkills,
            },
            width,
            activeTheme,
          );
          return cachedLines;
        },
        invalidate: () => {
          cachedWidth = 0;
          cachedKey = "";
          cachedTheme = undefined;
          cachedLines = [];
          void tui;
        },
      };
    });

    // 2. Fire-control CustomEditor (do not clobber another extension's editor)
    const currentEditor = ctx.ui.getEditorComponent();
    if (!currentEditor || currentEditor === this.ourEditorFactory) {
      const rawPad = this.telemetry.getEditorPaddingX?.();
      const paddingX = typeof rawPad === "number" && Number.isFinite(rawPad) && rawPad >= 2 ? Math.floor(rawPad) : 2;
      const factory: NonNullable<ReturnType<ExtensionContext["ui"]["getEditorComponent"]>> = (
        tui,
        editorTheme,
        keybindings,
      ) => {
        this.activeEditor?.stopAnimation();
        const ed = new CockpitEditor(tui, editorTheme, keybindings, {
          paddingX,
          getBorderInput: () => ({
            isSubagent: this.telemetry.isSubagent,
            terminalId: this.telemetry.terminalId,
            modelId: ctx.model?.id || null,
            roleId: this.telemetry.isSubagent ? this.telemetry.getRoleId(ctx) : null,
            writable: this.telemetry.isSubagent ? this.telemetry.isRoleWritable(ctx) : false,
            thinkingLevel: ctx.thinkingLevel || "off",
            activeTier: this.telemetry.isSubagent ? null : this.telemetry.getActiveTier(ctx),
            isBashMode: false,
            phase: this.telemetry.getPhase(),
            compacting: this.telemetry.isCompacting?.() ?? false,
            tokPerSec: this.telemetry.getTokPerSec(),
          }),
          getBottomMeta: () => {
            const startedAt = this.telemetry.getPhaseStartedAt?.() ?? null;
            return {
              phase: this.telemetry.getPhase(),
              phaseElapsedMs: startedAt !== null ? Math.max(0, Date.now() - startedAt) : null,
              tokPerSec: this.telemetry.getTokPerSec(),
              speedHistory: this.telemetry.getSpeedHistory?.() ?? [],
              compacting: this.telemetry.isCompacting?.() ?? false,
              activeToolName: this.telemetry.getActiveTool()?.name ?? null,
            };
          },
          isWorking: () => this.telemetry.isWorking() || (typeof ctx.isIdle === "function" && !ctx.isIdle()),
          getUiTheme: () => ctx.ui.theme,
        });
        this.activeEditor = ed;
        return ed;
      };
      this.ourEditorFactory = factory;
      ctx.ui.setEditorComponent(factory);
      if (this.mode === "full" && typeof ctx.ui.setWorkingVisible === "function") {
        ctx.ui.setWorkingVisible(false);
        this.workingRowHidden = true;
      } else if (this.workingRowHidden && typeof ctx.ui.setWorkingVisible === "function") {
        ctx.ui.setWorkingVisible(true);
        this.workingRowHidden = false;
      }
    }

    // 3. Single-line high-density avionics Footer
    ctx.ui.setFooter((tui, fallbackTheme, footerData) => {
      const unsubscribe = footerData.onBranchChange(() => {
        this.cachedGitBranchAt = 0;
        tui.requestRender();
      });
      return {
        render: (width: number) => {
          const activeTheme = ctx.ui.theme ?? fallbackTheme;
          const gitBranch = footerData.getGitBranch();
          this.cachedGitBranch = gitBranch ?? null;
          this.cachedGitBranchCwd = ctx.cwd;
          this.cachedGitBranchAt = Date.now();
          let totalCost = 0;
          try {
            totalCost = sumBranchCost(ctx.sessionManager.getBranch());
          } catch {
            totalCost = 0;
          }
          let contextPercent: number | null = null;
          let contextTokens: number | null = null;
          let contextWindow: number | null = null;
          try {
            const usage = ctx.getContextUsage();
            if (usage) {
              contextPercent = typeof usage.percent === "number" ? usage.percent : null;
              contextTokens = typeof usage.tokens === "number" ? usage.tokens : null;
              contextWindow = typeof usage.contextWindow === "number" ? usage.contextWindow : null;
            }
          } catch {
            // Keep nulls
          }
          const compCfg = this.telemetry.getCompactionConfig?.(ctx);

          return [
            formatFooterLine(
              {
                cwd: ctx.cwd,
                gitBranch,
                terminalId: this.telemetry.terminalId,
                liveWorkers: this.telemetry.getLiveWorkerCount(),
                queuedWorkers: this.telemetry.getQueuedWorkerCount?.() ?? 0,
                contextPercent,
                contextTokens,
                contextWindow,
                reserveTokens: compCfg?.reserveTokens ?? null,
                compactionEnabled: compCfg?.enabled ?? true,
                cacheHitPct: this.telemetry.getCacheHitPct(),
                tokPerSec: this.telemetry.getTokPerSec(),
                speedHistory: this.telemetry.getSpeedHistory?.() ?? [],
                totalCost,
                modelId: ctx.model?.id || "unknown",
                thinkingLevel: ctx.thinkingLevel || "off",
                minimal: this.mode === "minimal",
                isWorking: this.telemetry.isWorking(),
              },
              width,
              activeTheme,
            ),
          ];
        },
        invalidate: () => {},
        dispose: () => {
          unsubscribe();
        },
      };
    });

    this.syncHarnessWidget(ctx, true);
  }

  restore(ctx: ExtensionContext): void {
    if (ctx.mode !== "tui") return;
    this.mounted = false;
    this.activeEditor?.stopAnimation();
    this.activeEditor = undefined;
    this.lastWorkingMsg = "";
    this.lastIndicatorTheme = undefined;
    ctx.ui.setHeader(undefined);
    ctx.ui.setFooter(undefined);
    if (this.harnessWidgetMounted && typeof ctx.ui.setWidget === "function") {
      ctx.ui.setWidget(HARNESS_WIDGET_KEY, undefined);
    }
    this.harnessWidgetMounted = false;
    if (this.ourEditorFactory && ctx.ui.getEditorComponent() === this.ourEditorFactory) {
      ctx.ui.setEditorComponent(undefined);
      this.ourEditorFactory = undefined;
    }
    if (this.workingRowHidden && typeof ctx.ui.setWorkingVisible === "function") {
      ctx.ui.setWorkingVisible(true);
      this.workingRowHidden = false;
    }
    ctx.ui.setWorkingIndicator();
    ctx.ui.setWorkingMessage();
    ctx.ui.setHiddenThinkingLabel();
  }

  wrapToolRenderer(toolName: string, next: () => ToolRenderers | undefined): ToolRenderers | undefined {
    const base = next();
    if (!base) return undefined;
    if (!COCKPIT_TOOL_NAMES.has(toolName) || !this.enabled) {
      return base;
    }
    return {
      ...base,
      ...(toolName === "edit" && base.renderResult
        ? {
            renderResult: (result, options, fallbackTheme, context) => {
              if (!this.enabled) {
                return base.renderResult!(result, options, fallbackTheme, context);
              }
              const liveTheme = this.currentCtx?.ui.theme ?? fallbackTheme;
              const res = base.renderResult!(result, options, liveTheme, context);
              const diff = estimateToolDiffCounts("edit", context.args);
              const headerLine = formatToolCallHeader(
                "edit",
                context.args,
                {
                  isRunning: Boolean(options?.isPartial),
                  isError: Boolean(context.isError || (result as { isError?: unknown })?.isError),
                  durationMs: context.durationMs,
                  diffAdded: diff?.added,
                  diffRemoved: diff?.removed,
                },
                context.cwd,
                liveTheme,
              );
              const callComp = (
                context.state as
                  | { callComponent?: { children?: unknown[]; __cockpitHeaderLine?: string } }
                  | undefined
              )?.callComponent;
              if (callComp) {
                callComp.__cockpitHeaderLine = headerLine;
                const first = callComp.children?.[0];
                if (hasSetText(first)) {
                  first.setText(headerLine);
                }
              }
              return res;
            },
          }
        : {}),
      ...(toolName === "bash" && base.renderResult
        ? {
            renderResult: (result, options, fallbackTheme, context) => {
              if (!this.enabled) {
                return base.renderResult!(result, options, fallbackTheme, context);
              }
              const liveTheme = this.currentCtx?.ui.theme ?? fallbackTheme;
              const res = base.renderResult!(result, options, liveTheme, context);
              if (!options?.isPartial) {
                const details = (result as { details?: { exitCode?: unknown } })?.details;
                let exitCode: number | null =
                  typeof details?.exitCode === "number" && Number.isFinite(details.exitCode)
                    ? details.exitCode
                    : null;
                if (exitCode === null) {
                  const isErr = Boolean(context.isError || (result as { isError?: unknown })?.isError);
                  const firstContent = (result as { content?: Array<{ type?: string; text?: string }> })?.content?.[0];
                  const m =
                    firstContent?.type === "text" && typeof firstContent.text === "string"
                      ? /exit code:\s*(\d+)/i.exec(firstContent.text)
                      : null;
                  if (m) exitCode = Number(m[1]);
                  else if (!isErr) exitCode = 0;
                }
                const headerLine = formatToolCallHeader(
                  "bash",
                  context.args,
                  {
                    isRunning: false,
                    isError: Boolean(context.isError || (result as { isError?: unknown })?.isError),
                    durationMs: context.durationMs,
                    exitCode,
                  },
                  context.cwd,
                  liveTheme,
                );
                const callComp = (context.state as { callComponent?: unknown } | undefined)?.callComponent;
                if (hasSetText(callComp)) {
                  callComp.setText(headerLine);
                }
              }
              return res;
            },
          }
        : {}),
      ...(toolName === "read" && base.renderResult
        ? {
            renderResult: (result, options, fallbackTheme, context) => {
              if (!this.enabled) {
                return base.renderResult!(result, options, fallbackTheme, context);
              }
              const liveTheme = this.currentCtx?.ui.theme ?? fallbackTheme;
              const res = base.renderResult!(result, options, liveTheme, context);
              if (!options?.isPartial) {
                const a = context.args && typeof context.args === "object"
                  ? (context.args as Record<string, unknown>)
                  : {};
                const rawPath = typeof a.file_path === "string" ? a.file_path : typeof a.path === "string" ? a.path : "";
                const resolved = rawPath
                  ? (this.telemetry.resolveSkillForReadPath?.(rawPath, context.cwd) ??
                      (() => {
                        const d = deriveSkillNameFromPath(rawPath);
                        return d ? { name: d } : null;
                      })())
                  : null;
                if (resolved) {
                  const contentArr = (result as { content?: Array<{ type?: string; text?: string }> })?.content;
                  const resultText = Array.isArray(contentArr)
                    ? contentArr
                        .map((c) => (c?.type === "text" && typeof c.text === "string" ? c.text : ""))
                        .filter(Boolean)
                        .join("\n")
                    : "";
                  const trackedStatus = this.telemetry.getSkillStatus?.(resolved.name);
                  const status: "full" | "partial" =
                    trackedStatus === "full"
                      ? "full"
                      : trackedStatus === "partial" || detectReadTruncated(resultText)
                        ? "partial"
                        : "full";
                  const headerLine = formatToolCallHeader(
                    "read",
                    context.args,
                    {
                      isRunning: false,
                      isError: Boolean(context.isError || (result as { isError?: unknown })?.isError),
                      durationMs: context.durationMs,
                      skillMeta: { name: resolved.name, status },
                    },
                    context.cwd,
                    liveTheme,
                  );
                  const callComp = (context.state as { callComponent?: unknown } | undefined)?.callComponent;
                  if (hasSetText(callComp)) {
                    callComp.setText(headerLine);
                  }
                }
              }
              return res;
            },
          }
        : {}),
      renderCall: (args, liveTheme, context) => {
        const isRunning =
          context.isPartial ||
          (context.executionStarted && context.durationMs === undefined && !context.isError);
        const diff =
          toolName === "edit" || toolName === "write"
            ? estimateToolDiffCounts(toolName, args)
            : null;
        let skillMeta: CockpitToolSkillMeta | undefined;
        if (toolName === "read" && args && typeof args === "object") {
          const a = args as Record<string, unknown>;
          const rawPath = typeof a.file_path === "string" ? a.file_path : typeof a.path === "string" ? a.path : "";
          const resolved = rawPath
            ? (this.telemetry.resolveSkillForReadPath?.(rawPath, context.cwd) ??
                (() => {
                  const d = deriveSkillNameFromPath(rawPath);
                  return d ? { name: d } : null;
                })())
            : null;
          if (resolved) {
            const trackedStatus = this.telemetry.getSkillStatus?.(resolved.name);
            skillMeta = {
              name: resolved.name,
              status: isRunning ? "running" : trackedStatus === "partial" ? "partial" : "full",
            };
          }
        }
        const headerLine = formatToolCallHeader(
          toolName,
          args,
          {
            isRunning,
            isError: context.isError,
            durationMs: context.durationMs,
            diffAdded: diff?.added,
            diffRemoved: diff?.removed,
            ...(skillMeta ? { skillMeta } : {}),
          },
          context.cwd,
          liveTheme,
        );

        if (toolName === "edit") {
          const box = base.renderCall ? base.renderCall(args, liveTheme, context) : undefined;
          if (box) {
            const boxRec = box as unknown as {
              children?: unknown[];
              render: (width: number) => string[];
              __cockpitPatched?: boolean;
              __cockpitHeaderLine?: string;
            };
            boxRec.__cockpitHeaderLine = headerLine;
            const first = boxRec.children?.[0];
            if (hasSetText(first)) {
              first.setText(headerLine);
            }
            if (!boxRec.__cockpitPatched && typeof boxRec.render === "function") {
              const origRender = boxRec.render.bind(box);
              boxRec.__cockpitPatched = true;
              boxRec.render = (width: number): string[] => {
                if (this.enabled) {
                  const curFirst = boxRec.children?.[0];
                  if (hasSetText(curFirst) && typeof boxRec.__cockpitHeaderLine === "string") {
                    curFirst.setText(boxRec.__cockpitHeaderLine);
                  }
                }
                return origRender(width);
              };
            }
            return box;
          }
          const lc = context.lastComponent;
          const text = hasSetText(lc) ? lc : new Text("", 0, 0);
          text.setText(headerLine);
          return text as unknown as Component;
        }

        if (toolName === "write" && base.renderCall) {
          const stateObj =
            context.state && typeof context.state === "object"
              ? (context.state as Record<string, unknown>)
              : undefined;
          const innerCtx = stateObj
            ? { ...context, lastComponent: stateObj.__baseWriteComp as Component | undefined }
            : context;
          const baseComp = base.renderCall(args, liveTheme, innerCtx);
          if (stateObj) {
            stateObj.__baseWriteComp = baseComp;
          }
          if (baseComp) {
            const hasReadableText =
              hasSetText(baseComp) && typeof (baseComp as { text?: unknown }).text === "string";
            if (hasReadableText) {
              const rawText = (baseComp as { text: string }).text;
              const nl = rawText.indexOf("\n");
              baseComp.setText(nl === -1 ? "_" : "_" + rawText.slice(nl));
            }
            return {
              invalidate: () => {
                baseComp.invalidate?.();
              },
              render: (width: number): string[] => {
                const rendered = baseComp.render(width);
                if (rendered.length === 0) return rendered;
                const fittedHeader = truncateToWidth(headerLine, width);
                if (hasReadableText) {
                  const lines = [...rendered];
                  lines[0] = fittedHeader;
                  return lines;
                }
                const emptyIdx = rendered.findIndex((l) => l.trim() === "");
                if (emptyIdx > 1) {
                  return [fittedHeader, ...rendered.slice(emptyIdx)];
                }
                const lines = [...rendered];
                lines[0] = fittedHeader;
                return lines;
              },
            };
          }
        }

        // bash, read, herdr_dispatch: invoke base.renderCall first (e.g. bash starts its elapsed timer)
        const comp = base.renderCall ? base.renderCall(args, liveTheme, context) : undefined;
        if (hasSetText(comp)) {
          comp.setText(headerLine);
          return comp as unknown as Component;
        }
        const lc = context.lastComponent;
        const text = hasSetText(lc) ? lc : new Text("", 0, 0);
        text.setText(headerLine);
        return text as unknown as Component;
      },
    };
  }

  handleToggleCommand(rawArgs: string, ctx: ExtensionContext): void {
    const arg = rawArgs.trim().toLowerCase();
    let nextEnabled = this.enabled;
    let nextMode: CockpitUiMode = this.mode;
    if (arg === "on") {
      nextEnabled = true;
      nextMode = "full";
    } else if (arg === "minimal") {
      nextEnabled = true;
      nextMode = "minimal";
    } else if (arg === "off") {
      nextEnabled = false;
    } else if (arg === "" || arg === "toggle") {
      nextEnabled = !this.enabled;
    } else {
      if (ctx.mode === "tui") {
        ctx.ui.notify("用法: /cockpit-ui [on|off|minimal|toggle]", "warning");
      }
      return;
    }

    this.enabled = nextEnabled;
    this.mode = nextMode;
    saveCockpitUiConfig(nextEnabled, nextMode);
    if (ctx.mode === "tui") {
      if (nextEnabled) {
        this.apply(ctx);
        ctx.ui.notify(
          nextMode === "minimal" ? "Cockpit UI 已启用（minimal 模式）" : "Cockpit UI 已启用",
          "info",
        );
      } else {
        this.restore(ctx);
        ctx.ui.notify("Cockpit UI 已关闭，已恢复原生界面", "info");
      }
    }
  }

  private readBranchFallback(ctx: ExtensionContext): string | null {
    const now = Date.now();
    if (this.cachedGitBranchCwd === ctx.cwd && now - this.cachedGitBranchAt < GIT_BRANCH_CACHE_TTL_MS) {
      return this.cachedGitBranch;
    }
    let branch: string | null = null;
    try {
      const gitPath = path.join(ctx.cwd, ".git");
      const stat = fs.statSync(gitPath);
      let gitDir: string | null = null;
      if (stat.isDirectory()) {
        gitDir = gitPath;
      } else if (stat.isFile()) {
        const pointer = fs.readFileSync(gitPath, "utf8").trim();
        const match = /^gitdir:\s*(.+)$/i.exec(pointer);
        if (match && match[1]) {
          const rawDir = match[1].trim();
          gitDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(ctx.cwd, rawDir);
        }
      }
      if (gitDir) {
        const headPath = path.join(gitDir, "HEAD");
        const content = fs.readFileSync(headPath, "utf8").trim();
        if (content.startsWith("ref: refs/heads/")) {
          branch = content.slice("ref: refs/heads/".length);
        } else {
          branch = content ? content.slice(0, 7) : null;
        }
      }
    } catch {
      branch = null;
    }
    this.cachedGitBranch = branch;
    this.cachedGitBranchCwd = ctx.cwd;
    this.cachedGitBranchAt = now;
    return branch;
  }

  dispose(): void {
    this.activeEditor?.stopAnimation();
    this.activeEditor = undefined;
    if (this.harnessWidgetMounted && this.currentCtx?.mode === "tui") {
      try {
        this.currentCtx.ui.setWidget?.(HARNESS_WIDGET_KEY, undefined);
      } catch {
        // Non-fatal during shutdown
      }
    }
    this.mounted = false;
    this.harnessWidgetMounted = false;
    this.workingRowHidden = false;
    this.currentCtx = undefined;
    this.lastWorkingMsg = "";
    this.lastIndicatorTheme = undefined;
  }
}
