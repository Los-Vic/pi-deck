import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";
import type {
  SubagentRoleIdentity,
  TierCommandView,
  WorkerRecord,
} from "./harness-store.ts";
import type { SubagentTouchedSpoolPayload, TouchedFileEntry } from "./touched-store.ts";
import type { TelemetrySkillsSnapshot } from "./skill-tracker.ts";

export const TELEMETRY_VERSION = 1;
const DEBOUNCE_MS = 100;
const CMD_POLL_MS = 1500;
const MAX_PROCESSED_CMD_IDS = 32;
const MAX_WORKER_TEXT_CHARS = 16_000;
const MAX_PATCH_CHARS = 64_000;
const STALE_TMP_AGE_MS = 60 * 60 * 1000;
const STALE_DEAD_PID_MIN_AGE_MS = 5 * 60 * 1000;
const STALE_FALLBACK_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_CLEANUP_FILES_PER_BOOT = 200;

let atomicWriteSeq = 0;
const sleepSyncBuffer =
  typeof SharedArrayBuffer === "function" ? new Int32Array(new SharedArrayBuffer(4)) : null;

function sleepSyncMs(ms: number): void {
  if (!sleepSyncBuffer || ms <= 0) return;
  try {
    Atomics.wait(sleepSyncBuffer, 0, 0, ms);
  } catch {
    // Ignore environments where Atomics.wait is disallowed on main thread
  }
}

export interface TelemetryModelInfo {
  provider: string;
  id: string;
  thinking: string;
}

export interface TelemetryContextInfo {
  tokens: number | null;
  contextWindow: number | null;
  percent: number | null;
  estimated: boolean;
  cost: number | null;
  reserveTokens?: number | null;
  compactionEnabled?: boolean;
}

export interface WorkerDetailPayload {
  taskFull: string;
  taskFullResolved: string;
  reportText: string;
}

export interface TouchedFileDetailPayload {
  netPatch: string;
  latestPatch: string;
}

export interface TelemetryDetailSnapshot {
  version: 1;
  terminalId: string;
  updatedAt: number;
  workers: Record<string, WorkerDetailPayload>;
  touched: Record<string, TouchedFileDetailPayload>;
}

export type CockpitPhase = "idle" | "thinking" | "streaming" | "tool" | "waiting_sub" | "blocked";

export interface CockpitActiveTool {
  name: string;
  target: string | null;
  startedAt: number;
}

export interface CockpitPhaseHistoryItem {
  phase: CockpitPhase;
  startedAt: number;
  endedAt: number | null;
  toolName?: string;
}

export interface CockpitCompactionState {
  active: boolean;
  lastCompactedAt: number | null;
  tokensBefore: number | null;
  reason: string | null;
}

export interface CockpitPendingAsk {
  title?: string;
  prompt: string;
  questionCount: number;
  options: string[];
  startedAt: number;
}

export interface TelemetryCockpitMetrics {
  phase: CockpitPhase;
  phaseStartedAt: number | null;
  turnStartedAt: number | null;
  tokPerSec: number | null;
  tokPerSecLive: boolean;
  ttftMs: number | null;
  cacheHitPct: number | null;
  sessionCacheHitPct: number | null;
  toolCalls: number;
  toolErrors: number;
  activeTool: CockpitActiveTool | null;
  activeTools?: CockpitActiveTool[];
  phaseHistory?: CockpitPhaseHistoryItem[];
  compaction?: CockpitCompactionState;
  pendingAsk?: CockpitPendingAsk | null;
  speedHistory: number[];
}

export interface TelemetryCommandAck {
  id: string;
  type: BridgeCommand["type"];
  status: "ok" | "queued" | "rejected" | "error";
  message?: string;
  at: number;
}

export interface PromptShortcutView {
  name: string;
  description: string;
  argumentHint: string | null;
  scope: "project" | "global";
}

export interface MainTelemetrySnapshot {
  version: 1;
  terminalId: string;
  pid: number;
  isSubagent: false;
  role: null;
  parentAddress: null;
  cwd: string;
  sessionId: string;
  sessionName: string | null;
  ledgerKey?: string;
  startedAt?: number;
  oscStatus?: boolean;
  updatedAt: number;
  detailRevision?: number;
  status: "idle" | "working";
  model: TelemetryModelInfo | null;
  context: TelemetryContextInfo;
  turns: number;
  cockpit?: TelemetryCockpitMetrics;
  skills?: TelemetrySkillsSnapshot;
  lastCmdAck?: TelemetryCommandAck | null;
  tierBar: { items: TierCommandView[]; isCustomModel: boolean };
  promptBar?: PromptShortcutView[];
  configuredRoles: string[];
  workers: Array<
    WorkerRecord & {
      taskFullResolved: string;
      hasReport?: boolean;
      hasTaskFull?: boolean;
    }
  >;
  touched: {
    currentTurn: number;
    totals: { files: number; added: number; removed: number };
    files: Array<TouchedFileEntry & { hasPatch?: boolean }>;
  };
}

export interface SubagentTelemetrySnapshot {
  version: 1;
  terminalId: string;
  pid: number;
  isSubagent: true;
  role: SubagentRoleIdentity | null;
  parentAddress: string | null;
  cwd: string;
  sessionId?: string;
  ledgerKey?: string;
  startedAt?: number;
  oscStatus?: boolean;
  updatedAt: number;
  detailRevision?: number;
  status: "idle" | "working";
  model: TelemetryModelInfo | null;
  context: TelemetryContextInfo;
  turns: number;
  cockpit?: TelemetryCockpitMetrics;
  skills?: TelemetrySkillsSnapshot;
  lastCmdAck?: TelemetryCommandAck | null;
  touched?: {
    totals: { files: number; added: number; removed: number };
    files: Array<TouchedFileEntry & { hasPatch?: boolean }>;
  };
}

export type TelemetrySnapshot = MainTelemetrySnapshot | SubagentTelemetrySnapshot;

export type BridgeCommand =
  | { id: string; type: "select_tier"; cmdName: string }
  | { id: string; type: "sync_workers" }
  | { id: string; type: "abort_turn" }
  | { id: string; type: "steer_turn"; text: string; deliverAs?: "steer" | "followUp" }
  | { id: string; type: "run_slash"; command: string; args?: string; mode?: "send" | "draft" }
  | {
      id: string;
      type: "dispatch_role";
      roleId: string;
      task: string;
      mode?: "send" | "draft";
      waitMode?: "sync" | "async";
      runtime?: "auto" | "inproc" | "pty";
      isolation?: "overlay" | "none";
      contextFiles?: string[];
    }
  | { id: string; type: "apply_bundle"; bundleId: string; changelist?: string }
  | { id: string; type: "quote_to_main"; text: string; sourceLabel?: string };

export interface HerdrBridgeOptions {
  terminalId: string;
  isSubagent: boolean;
  buildSnapshot: () => TelemetrySnapshot | null;
  onCommand?: (cmd: BridgeCommand) => void | Promise<void>;
  onSubagentTouched?: (payload: SubagentTouchedSpoolPayload) => void | Promise<void>;
}

function resolveAgentDir(): string {
  return process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".pi", "agent");
}

export function getTelemetryDir(): string {
  return path.join(resolveAgentDir(), "herdr-telemetry");
}

export function safeTerminalFileId(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, "_");
}

export function truncateText(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, maxChars)}\n\n… [truncated at ${maxChars} chars]`;
}

export function extractBranchCost(entries: readonly SessionEntry[]): number | null {
  let total = 0;
  let seen = false;

  const addCost = (usage: unknown): void => {
    if (!usage || typeof usage !== "object") return;
    const cost = (usage as { cost?: unknown }).cost;
    if (!cost || typeof cost !== "object") return;
    const val = (cost as { total?: unknown }).total;
    if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
      total += val;
      seen = true;
    }
  };

  for (const entry of entries) {
    if (entry.type === "message") {
      const msg = entry.message as { role?: string; usage?: unknown };
      if (msg.role === "assistant" || msg.role === "toolResult") {
        addCost(msg.usage);
      }
    } else if (
      entry.type === "compaction" ||
      entry.type === "branch_summary" ||
      entry.type === "usage"
    ) {
      addCost((entry as { usage?: unknown }).usage);
    }
  }

  return seen ? total : null;
}

interface CompactionSettingsCache {
  path: string;
  mtimeMs: number;
  raw: Record<string, unknown> | null;
}

let compactionSettingsCache: CompactionSettingsCache | null = null;

function readCompactionSettings(
  provider: string,
  modelId: string,
): { configured: boolean; enabled: boolean; reserveTokens: number | null } {
  const settingsPath = path.join(resolveAgentDir(), "settings.json");
  let stat: fs.Stats;
  try {
    stat = fs.statSync(settingsPath);
  } catch {
    compactionSettingsCache = null;
    return { configured: false, enabled: true, reserveTokens: null };
  }

  let parsed: Record<string, unknown> | null = null;
  if (
    compactionSettingsCache &&
    compactionSettingsCache.path === settingsPath &&
    compactionSettingsCache.mtimeMs === stat.mtimeMs
  ) {
    parsed = compactionSettingsCache.raw;
  } else {
    try {
      const rawText = fs.readFileSync(settingsPath, "utf8");
      const json = JSON.parse(rawText.replace(/^\uFEFF/, ""));
      parsed = json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }
    compactionSettingsCache = { path: settingsPath, mtimeMs: stat.mtimeMs, raw: parsed };
  }

  const compaction =
    parsed?.compaction && typeof parsed.compaction === "object" && !Array.isArray(parsed.compaction)
      ? (parsed.compaction as Record<string, unknown>)
      : null;
  if (!compaction) {
    return { configured: false, enabled: true, reserveTokens: null };
  }
  if (compaction.enabled === false) {
    return { configured: true, enabled: false, reserveTokens: null };
  }

  const overrides =
    compaction.modelOverrides &&
    typeof compaction.modelOverrides === "object" &&
    !Array.isArray(compaction.modelOverrides)
      ? (compaction.modelOverrides as Record<string, { reserveTokens?: unknown } | undefined>)
      : null;
  const candidates = [
    provider && modelId ? overrides?.[`${provider}/${modelId}`]?.reserveTokens : undefined,
    modelId ? overrides?.[modelId]?.reserveTokens : undefined,
    compaction.reserveTokens,
  ];
  for (const val of candidates) {
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      return { configured: true, enabled: true, reserveTokens: val };
    }
  }
  return { configured: true, enabled: true, reserveTokens: null };
}

export function buildContextInfo(ctx: ExtensionContext): TelemetryContextInfo {
  let cost: number | null = null;
  try {
    cost = extractBranchCost(ctx.sessionManager.getBranch());
  } catch {
    cost = null;
  }

  let usage: { tokens: number | null; contextWindow: number; percent: number | null } | undefined;
  try {
    usage = ctx.getContextUsage();
  } catch {
    usage = undefined;
  }

  const modelWindow =
    typeof ctx.model?.contextWindow === "number" &&
    Number.isFinite(ctx.model.contextWindow) &&
    ctx.model.contextWindow > 0
      ? ctx.model.contextWindow
      : null;

  const compactionExtras = (() => {
    if (!ctx.model) return null;
    const cfg = readCompactionSettings(ctx.model.provider || "", ctx.model.id || "");
    if (!cfg.configured) return null;
    return {
      reserveTokens: cfg.reserveTokens,
      compactionEnabled: cfg.enabled,
    };
  })();

  if (usage) {
    const contextWindow =
      typeof usage.contextWindow === "number" &&
      Number.isFinite(usage.contextWindow) &&
      usage.contextWindow > 0
        ? usage.contextWindow
        : modelWindow;
    const tokens =
      typeof usage.tokens === "number" && Number.isFinite(usage.tokens)
        ? usage.tokens
        : null;
    const percent =
      typeof usage.percent === "number" && Number.isFinite(usage.percent)
        ? usage.percent
        : tokens !== null && contextWindow !== null && contextWindow > 0
          ? (tokens / contextWindow) * 100
          : null;
    return {
      tokens,
      contextWindow,
      percent,
      estimated: tokens === null && contextWindow !== null,
      cost,
      ...(compactionExtras ?? {}),
    };
  }

  return {
    tokens: null,
    contextWindow: modelWindow,
    percent: null,
    estimated: modelWindow !== null,
    cost,
    ...(compactionExtras ?? {}),
  };
}

export function buildModelInfo(ctx: ExtensionContext): TelemetryModelInfo | null {
  if (!ctx.model) return null;
  return {
    provider: ctx.model.provider,
    id: ctx.model.id,
    thinking: ctx.thinkingLevel ?? "off",
  };
}

export function sanitizeWorkerForTelemetry(
  worker: WorkerRecord,
  taskFullResolved: string,
): WorkerRecord & { taskFullResolved: string } {
  return {
    ...worker,
    taskFull: truncateText(worker.taskFull || "", MAX_WORKER_TEXT_CHARS),
    reportText: truncateText(worker.reportText || "", MAX_WORKER_TEXT_CHARS),
    taskFullResolved: truncateText(taskFullResolved || "", MAX_WORKER_TEXT_CHARS),
  };
}

export function sanitizeTouchedFileForTelemetry(file: TouchedFileEntry): TouchedFileEntry {
  return {
    ...file,
    netPatch: truncateText(file.netPatch || "", MAX_PATCH_CHARS),
    latestPatch: truncateText(file.latestPatch || "", MAX_PATCH_CHARS),
  };
}

export function tryWriteFileAtomic(targetPath: string, content: string): boolean {
  const seq = (atomicWriteSeq = (atomicWriteSeq + 1) & 0x7fffffff);
  const tmpPath = `${targetPath}.${process.pid}.${seq}.tmp`;
  const retryDelays = [10, 20, 35, 50];
  try {
    fs.writeFileSync(tmpPath, content, "utf8");
    let lastRenameErr: unknown = null;
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        fs.renameSync(tmpPath, targetPath);
        return true;
      } catch (renameErr) {
        lastRenameErr = renameErr;
        const code = (renameErr as NodeJS.ErrnoException | undefined)?.code;
        if (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") {
          throw renameErr;
        }
        if (attempt < retryDelays.length) {
          sleepSyncMs(retryDelays[attempt]);
        }
      }
    }
    const code = (lastRenameErr as NodeJS.ErrnoException | undefined)?.code;
    if (code === "EPERM" || code === "EBUSY" || code === "EACCES") {
      fs.writeFileSync(targetPath, content, "utf8");
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Ignore temp cleanup failure
      }
      return true;
    }
    throw lastRenameErr;
  } catch {
    let fallbackOk = false;
    try {
      fs.writeFileSync(targetPath, content, "utf8");
      fallbackOk = true;
    } catch {
      // Non-fatal telemetry write failure
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore
    }
    return fallbackOk;
  }
}

export function writeFileAtomic(targetPath: string, content: string): void {
  tryWriteFileAtomic(targetPath, content);
}

function unlinkFileWithRetry(targetPath: string, tombstoneOnLock = false): void {
  const retryDelays = [10, 20, 35, 50];
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      fs.unlinkSync(targetPath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === "ENOENT") return;
      lastErr = err;
      if (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") {
        break;
      }
      if (attempt < retryDelays.length) {
        sleepSyncMs(retryDelays[attempt]);
      }
    }
  }
  const code = (lastErr as NodeJS.ErrnoException | undefined)?.code;
  if (tombstoneOnLock && (code === "EPERM" || code === "EBUSY" || code === "EACCES")) {
    try {
      fs.writeFileSync(targetPath, '{"version":1,"exited":true}', "utf8");
    } catch {
      // Ignore tombstone fallback failure
    }
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // Ignore final unlink failure; tombstone prevents stale parse
    }
  }
}

function canonicalTouchedKey(file: { key?: string; absPath?: string; relPath?: string }): string {
  return String(file.key || file.absPath || file.relPath || "")
    .replace(/\\/g, "/")
    .toLowerCase();
}

function splitSnapshotToSummaryAndDetail(snapshot: TelemetrySnapshot): {
  summary: TelemetrySnapshot;
  detailPayload: {
    workers: Record<string, WorkerDetailPayload>;
    touched: Record<string, TouchedFileDetailPayload>;
  };
  hasDetail: boolean;
} {
  const workersDetail: Record<string, WorkerDetailPayload> = {};
  const touchedDetail: Record<string, TouchedFileDetailPayload> = {};
  let hasDetail = false;

  if (snapshot.isSubagent) {
    const rawFiles = snapshot.touched?.files ?? [];
    const summaryFiles = rawFiles.map((f) => {
      const key = canonicalTouchedKey(f);
      const netPatch = f.netPatch || "";
      const latestPatch = f.latestPatch || "";
      const hasPatch = Boolean(netPatch.trim() || latestPatch.trim());
      if (key && hasPatch) {
        touchedDetail[key] = { netPatch, latestPatch };
        hasDetail = true;
      }
      return {
        ...f,
        netPatch: "",
        latestPatch: "",
        hasPatch,
      };
    });
    const summary: SubagentTelemetrySnapshot = {
      ...snapshot,
      touched: snapshot.touched
        ? {
            totals: snapshot.touched.totals,
            files: summaryFiles,
          }
        : undefined,
    };
    return {
      summary,
      detailPayload: { workers: workersDetail, touched: touchedDetail },
      hasDetail,
    };
  }

  const summaryWorkers = snapshot.workers.map((w) => {
    const taskFull = w.taskFull || "";
    const taskFullResolved = w.taskFullResolved || "";
    const reportText = w.reportText || "";
    const hasReport = Boolean(reportText.trim());
    const hasTaskFull = Boolean(taskFullResolved.trim() || taskFull.trim());
    if (w.id && (hasReport || hasTaskFull)) {
      workersDetail[w.id] = { taskFull, taskFullResolved, reportText };
      hasDetail = true;
    }
    return {
      ...w,
      taskFull: "",
      taskFullResolved: "",
      reportText: "",
      hasReport,
      hasTaskFull,
    };
  });

  const summaryFiles = snapshot.touched.files.map((f) => {
    const key = canonicalTouchedKey(f);
    const netPatch = f.netPatch || "";
    const latestPatch = f.latestPatch || "";
    const hasPatch = Boolean(netPatch.trim() || latestPatch.trim());
    if (key && hasPatch) {
      touchedDetail[key] = { netPatch, latestPatch };
      hasDetail = true;
    }
    return {
      ...f,
      netPatch: "",
      latestPatch: "",
      hasPatch,
    };
  });

  const summary: MainTelemetrySnapshot = {
    ...snapshot,
    workers: summaryWorkers,
    touched: {
      ...snapshot.touched,
      files: summaryFiles,
    },
  };

  return {
    summary,
    detailPayload: { workers: workersDetail, touched: touchedDetail },
    hasDetail,
  };
}

function isPidDead(pid: unknown): boolean {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    return code === "ESRCH";
  }
}

export function cleanupStaleTelemetryFiles(
  telemetryDir: string,
  keepSafeId: string,
  now = Date.now(),
): void {
  let entries: string[];
  try {
    entries = fs.readdirSync(telemetryDir);
  } catch {
    return;
  }

  let removed = 0;
  const deadBaseIds = new Set<string>();

  for (const name of entries) {
    if (removed >= MAX_CLEANUP_FILES_PER_BOOT) break;
    if (name === "cost-ledger.json" || name === "cost-ledger.lock") continue;
    if (name.startsWith(`${keepSafeId}.`)) continue;
    const fullPath = path.join(telemetryDir, name);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    const ageMs = now - stat.mtimeMs;

    if (name.endsWith(".tmp")) {
      if (ageMs >= STALE_TMP_AGE_MS) {
        try {
          fs.unlinkSync(fullPath);
          removed++;
        } catch {
          // Ignore
        }
      }
      continue;
    }

    if (
      !name.endsWith(".json") ||
      name.endsWith(".detail.json") ||
      name.endsWith(".cmd.json") ||
      name.includes(".subtouched.")
    ) {
      continue;
    }

    if (ageMs < STALE_DEAD_PID_MIN_AGE_MS) continue;

    let shouldDelete = false;
    try {
      const raw = fs.readFileSync(fullPath, "utf8");
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, "")) as {
        pid?: unknown;
        exited?: unknown;
      };
      if (parsed?.exited === true || isPidDead(parsed?.pid)) {
        shouldDelete = true;
      } else if (
        ageMs >= STALE_FALLBACK_AGE_MS &&
        !(typeof parsed?.pid === "number" && Number.isInteger(parsed.pid) && parsed.pid > 0)
      ) {
        shouldDelete = true;
      }
    } catch {
      shouldDelete = ageMs >= STALE_TMP_AGE_MS;
    }

    if (shouldDelete) {
      const baseId = name.slice(0, -".json".length);
      deadBaseIds.add(baseId);
      try {
        fs.unlinkSync(fullPath);
        removed++;
      } catch {
        // Ignore
      }
    }
  }

  for (const baseId of deadBaseIds) {
    if (removed >= MAX_CLEANUP_FILES_PER_BOOT) break;
    for (const suffix of [".detail.json", ".cmd.json"]) {
      const p = path.join(telemetryDir, `${baseId}${suffix}`);
      try {
        if (fs.existsSync(p)) {
          fs.unlinkSync(p);
          removed++;
        }
      } catch {
        // Ignore
      }
    }
  }
}

export function writeSubagentTouchedSpool(
  parentAddress: string,
  payload: SubagentTouchedSpoolPayload,
): void {
  const dir = getTelemetryDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // Non-fatal
  }
  const filePath = path.join(
    dir,
    `${safeTerminalFileId(parentAddress)}.subtouched.${safeTerminalFileId(payload.workerAddress)}.json`,
  );
  let json: string;
  try {
    json = JSON.stringify(payload);
  } catch {
    return;
  }
  writeFileAtomic(filePath, json);
}

const PROMPT_NAME_PATTERN = /^[a-z0-9][a-z0-9_:-]{0,63}$/i;
const ROLE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,47}$/i;
const PROMPT_CACHE_TTL_MS = 3000;

interface PromptCacheEntry {
  expiresAt: number;
  items: PromptShortcutView[];
}

const promptShortcutCache = new Map<string, PromptCacheEntry>();

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parsePromptFrontmatter(content: string): { description: string; argumentHint: string | null } {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n") && normalized !== "---") {
    return { description: "", argumentHint: null };
  }
  const endIdx = normalized.indexOf("\n---", 3);
  if (endIdx < 0) {
    return { description: "", argumentHint: null };
  }
  const block = normalized.slice(4, endIdx);
  let description = "";
  let argumentHint: string | null = null;
  for (const rawLine of block.split("\n")) {
    const colonIdx = rawLine.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = rawLine.slice(0, colonIdx).trim();
    const val = stripQuotes(rawLine.slice(colonIdx + 1));
    if (key === "description" && val) {
      description = val.slice(0, 240);
    } else if ((key === "argument-hint" || key === "argumentHint") && val) {
      argumentHint = val.slice(0, 160);
    }
  }
  return { description, argumentHint };
}

function scanPromptDir(dir: string, scope: "project" | "global", out: Map<string, PromptShortcutView>): void {
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.endsWith(".md")) continue;
    const name = entry.slice(0, -3);
    if (!PROMPT_NAME_PATTERN.test(name)) continue;
    const fullPath = path.join(dir, entry);
    let raw: string;
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      raw = fs.readFileSync(fullPath, "utf8");
    } catch {
      continue;
    }
    const { description, argumentHint } = parsePromptFrontmatter(raw);
    out.set(name, { name, description, argumentHint, scope });
  }
}

export function discoverPromptShortcuts(
  cwd: string,
  trusted: boolean,
  homeDir?: string,
): PromptShortcutView[] {
  const safeCwd = typeof cwd === "string" ? cwd.trim() : "";
  const agentDir = homeDir
    ? path.join(path.resolve(homeDir), ".pi", "agent")
    : resolveAgentDir();
  const cacheKey = `${safeCwd}::${trusted ? "1" : "0"}::${agentDir}`;
  const now = Date.now();
  const cached = promptShortcutCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.items.map((item) => ({ ...item }));
  }

  const byName = new Map<string, PromptShortcutView>();
  const globalDir = path.join(agentDir, "prompts");
  scanPromptDir(globalDir, "global", byName);

  if (trusted && safeCwd) {
    const projectDir = path.join(safeCwd, ".pi", "prompts");
    scanPromptDir(projectDir, "project", byName);
  }

  const items = [...byName.values()].sort((a, b) => {
    if (a.scope !== b.scope) return a.scope === "project" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  if (promptShortcutCache.size > 32) {
    promptShortcutCache.clear();
  }
  promptShortcutCache.set(cacheKey, { expiresAt: now + PROMPT_CACHE_TTL_MS, items });
  return items.map((item) => ({ ...item }));
}

export function parseBridgeCommand(raw: string): BridgeCommand | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : null;
  if (!id) return null;

  if (obj.type === "select_tier" && typeof obj.cmdName === "string" && obj.cmdName.trim()) {
    return { id, type: "select_tier", cmdName: obj.cmdName.trim() };
  }
  if (obj.type === "sync_workers") {
    return { id, type: "sync_workers" };
  }
  if (obj.type === "abort_turn") {
    return { id, type: "abort_turn" };
  }
  if (obj.type === "steer_turn" && typeof obj.text === "string") {
    const text = obj.text
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
      .trim()
      .slice(0, 8000);
    if (!text) return null;
    const deliverAs: "steer" | "followUp" = obj.deliverAs === "followUp" ? "followUp" : "steer";
    return { id, type: "steer_turn", text, deliverAs };
  }
  if (obj.type === "run_slash" && typeof obj.command === "string") {
    const command = obj.command.trim();
    if (!PROMPT_NAME_PATTERN.test(command)) return null;
    const mode: "send" | "draft" = obj.mode === "draft" ? "draft" : "send";
    const out: BridgeCommand = { id, type: "run_slash", command, mode };
    if (typeof obj.args === "string") {
      const cleanedArgs = obj.args
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
        .trim()
        .slice(0, 2000);
      if (cleanedArgs) out.args = cleanedArgs;
    }
    return out;
  }
  if (obj.type === "dispatch_role" && typeof obj.roleId === "string" && typeof obj.task === "string") {
    const roleId = obj.roleId.trim();
    if (!ROLE_ID_PATTERN.test(roleId)) return null;
    const task = obj.task
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
      .trim()
      .slice(0, 8000);
    if (!task) return null;
    const mode: "send" | "draft" = obj.mode === "draft" ? "draft" : "send";
    const waitMode: "sync" | "async" = obj.waitMode === "async" ? "async" : "sync";
    const out: Extract<BridgeCommand, { type: "dispatch_role" }> = {
      id,
      type: "dispatch_role",
      roleId,
      task,
      mode,
      waitMode,
    };
    if (obj.runtime === "auto" || obj.runtime === "inproc" || obj.runtime === "pty") {
      out.runtime = obj.runtime;
    }
    if (obj.isolation === "overlay" || obj.isolation === "none") {
      out.isolation = obj.isolation;
    }
    if (Array.isArray(obj.contextFiles)) {
      const cleanedFiles = obj.contextFiles
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 512))
        .filter(Boolean)
        .slice(0, 12);
      if (cleanedFiles.length > 0) {
        out.contextFiles = cleanedFiles;
      }
    }
    return out;
  }
  if (obj.type === "apply_bundle" && typeof obj.bundleId === "string") {
    const bundleId = obj.bundleId.trim();
    if (!/^[a-zA-Z0-9._-]{1,80}$/.test(bundleId)) return null;
    const out: Extract<BridgeCommand, { type: "apply_bundle" }> = {
      id,
      type: "apply_bundle",
      bundleId,
    };
    if (typeof obj.changelist === "string" || typeof obj.changelist === "number") {
      const cl = String(obj.changelist).trim();
      if (/^[a-zA-Z0-9_-]{1,32}$/.test(cl)) out.changelist = cl;
    }
    return out;
  }
  if (obj.type === "quote_to_main" && typeof obj.text === "string") {
    const text = obj.text
      .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
      .trim()
      .slice(0, 32000);
    if (!text) return null;
    const out: BridgeCommand = { id, type: "quote_to_main", text };
    if (typeof obj.sourceLabel === "string") {
      const cleanedLabel = obj.sourceLabel
        .replace(/[\x00-\x1f\x7f]/g, "")
        .trim()
        .slice(0, 120);
      if (cleanedLabel) out.sourceLabel = cleanedLabel;
    }
    return out;
  }
  return null;
}

export class HerdrBridge {
  readonly terminalId: string;
  readonly isSubagent: boolean;
  readonly telemetryDir: string;
  readonly statePath: string;
  readonly detailPath: string;
  readonly cmdPath: string;
  private readonly safeId: string;
  private readonly cmdFileName: string;
  private readonly subTouchedPrefix: string;
  private readonly buildSnapshot: () => TelemetrySnapshot | null;
  private readonly onCommand?: (cmd: BridgeCommand) => void | Promise<void>;
  private readonly onSubagentTouched?: (payload: SubagentTouchedSpoolPayload) => void | Promise<void>;
  private readonly handleProcessExit = (): void => {
    this.dispose();
  };

  private debounceTimer?: ReturnType<typeof setTimeout>;
  private cleanupTimer?: ReturnType<typeof setTimeout>;
  private cmdPollTimer?: ReturnType<typeof setInterval>;
  private watcher?: fs.FSWatcher;
  private processedCmdIds: string[] = [];
  private lastDetailPayloadJson = "";
  private detailRevision = 0;
  private disposed = false;

  constructor(opts: HerdrBridgeOptions) {
    this.terminalId = opts.terminalId;
    this.isSubagent = opts.isSubagent;
    this.buildSnapshot = opts.buildSnapshot;
    this.onCommand = opts.onCommand;
    this.onSubagentTouched = opts.onSubagentTouched;

    this.telemetryDir = getTelemetryDir();
    const safeId = safeTerminalFileId(opts.terminalId);
    this.safeId = safeId;
    this.statePath = path.join(this.telemetryDir, `${safeId}.json`);
    this.detailPath = path.join(this.telemetryDir, `${safeId}.detail.json`);
    this.cmdFileName = `${safeId}.cmd.json`;
    this.cmdPath = path.join(this.telemetryDir, this.cmdFileName);
    this.subTouchedPrefix = `${safeId}.subtouched.`;

    process.on("exit", this.handleProcessExit);
    this.ensureDir();
    if (this.onCommand || (!this.isSubagent && this.onSubagentTouched)) {
      this.startCommandInbox();
    }
    if (!this.isSubagent) {
      this.cleanupTimer = setTimeout(() => {
        this.cleanupTimer = undefined;
        if (this.disposed) return;
        cleanupStaleTelemetryFiles(this.telemetryDir, safeId);
      }, 1500);
      this.cleanupTimer.unref?.();
    }
  }

  private ensureDir(): void {
    try {
      fs.mkdirSync(this.telemetryDir, { recursive: true });
    } catch {
      // Non-fatal
    }
  }

  schedulePublish(): void {
    if (this.disposed) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      this.publishNow();
    }, DEBOUNCE_MS);
    this.debounceTimer.unref?.();
  }

  publishNow(): void {
    if (this.disposed) return;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
    let snapshot: TelemetrySnapshot | null = null;
    try {
      snapshot = this.buildSnapshot();
    } catch {
      return;
    }
    if (!snapshot) return;

    this.ensureDir();
    const { summary, detailPayload, hasDetail } = splitSnapshotToSummaryAndDetail(snapshot);

    if (hasDetail || this.lastDetailPayloadJson) {
      let detailPayloadJson: string;
      try {
        detailPayloadJson = JSON.stringify(detailPayload);
      } catch {
        detailPayloadJson = "";
      }
      if (detailPayloadJson && detailPayloadJson !== this.lastDetailPayloadJson) {
        const detailDoc: TelemetryDetailSnapshot = {
          version: TELEMETRY_VERSION,
          terminalId: this.terminalId,
          updatedAt: snapshot.updatedAt,
          workers: detailPayload.workers,
          touched: detailPayload.touched,
        };
        try {
          writeFileAtomic(this.detailPath, JSON.stringify(detailDoc));
          this.lastDetailPayloadJson = detailPayloadJson;
          this.detailRevision += 1;
        } catch {
          // Non-fatal detail write failure
        }
      }
    }

    summary.detailRevision = this.detailRevision;

    let json: string;
    try {
      json = JSON.stringify(summary);
    } catch {
      return;
    }
    writeFileAtomic(this.statePath, json);
  }

  private startCommandInbox(): void {
    this.checkCommandFile();
    if (!this.isSubagent && this.onSubagentTouched) {
      this.checkSubagentTouchedSpools();
    }

    try {
      this.watcher = fs.watch(this.telemetryDir, { persistent: false }, (_eventType, filename) => {
        if (this.disposed) return;
        const name = filename ? String(filename) : "";
        if (!name || name === this.cmdFileName) {
          this.checkCommandFile();
        }
        if (!this.isSubagent && this.onSubagentTouched && (!name || name.startsWith(this.subTouchedPrefix))) {
          this.checkSubagentTouchedSpools();
        }
      });
      this.watcher.on("error", () => {
        // Ignore watch errors; polling interval acts as safety net
      });
    } catch {
      // Ignore watch setup failure; polling interval acts as safety net
    }

    this.cmdPollTimer = setInterval(() => {
      if (this.disposed) return;
      this.checkCommandFile();
      if (!this.isSubagent && this.onSubagentTouched) {
        this.checkSubagentTouchedSpools();
      }
    }, CMD_POLL_MS);
    this.cmdPollTimer.unref?.();
  }

  private checkSubagentTouchedSpools(): void {
    if (this.disposed || this.isSubagent || !this.onSubagentTouched) return;
    let entries: string[];
    try {
      entries = fs.readdirSync(this.telemetryDir);
    } catch {
      return;
    }

    for (const name of entries) {
      if (!name.startsWith(this.subTouchedPrefix) || !name.endsWith(".json") || name.endsWith(".tmp")) {
        continue;
      }
      const fullPath = path.join(this.telemetryDir, name);
      let rawText: string;
      try {
        rawText = fs.readFileSync(fullPath, "utf8");
      } catch {
        continue;
      }
      try {
        fs.unlinkSync(fullPath);
      } catch {
        // Best effort delete
      }
      if (!rawText.trim()) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText.replace(/^\uFEFF/, ""));
      } catch {
        continue;
      }
      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        (parsed as { version?: unknown }).version !== 1 ||
        !Array.isArray((parsed as { files?: unknown }).files)
      ) {
        continue;
      }
      try {
        const result = this.onSubagentTouched(parsed as SubagentTouchedSpoolPayload);
        if (result && typeof (result as Promise<void>).then === "function") {
          void (result as Promise<void>).catch(() => {});
        }
      } catch {
        // Non-fatal spool ingest error
      }
    }
  }

  private rememberCmdId(id: string): boolean {
    if (this.processedCmdIds.includes(id)) return false;
    this.processedCmdIds.push(id);
    if (this.processedCmdIds.length > MAX_PROCESSED_CMD_IDS) {
      this.processedCmdIds.splice(0, this.processedCmdIds.length - MAX_PROCESSED_CMD_IDS);
    }
    return true;
  }

  private checkCommandFile(): void {
    if (this.disposed || !this.onCommand) return;
    if (!fs.existsSync(this.cmdPath)) return;

    let rawText: string;
    try {
      rawText = fs.readFileSync(this.cmdPath, "utf8");
    } catch {
      return;
    }

    try {
      fs.unlinkSync(this.cmdPath);
    } catch {
      // Best effort delete
    }

    const cmd = parseBridgeCommand(rawText);
    if (!cmd) return;
    if (!this.rememberCmdId(cmd.id)) return;

    try {
      const result = this.onCommand(cmd);
      if (result && typeof (result as Promise<void>).then === "function") {
        void (result as Promise<void>)
          .catch(() => {})
          .finally(() => {
            if (!this.disposed) this.publishNow();
          });
      }
    } catch {
      // Non-fatal command error
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    process.off("exit", this.handleProcessExit);

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
    if (this.cleanupTimer) {
      clearTimeout(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
    if (this.cmdPollTimer) {
      clearInterval(this.cmdPollTimer);
      this.cmdPollTimer = undefined;
    }
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        // Ignore
      }
      this.watcher = undefined;
    }

    unlinkFileWithRetry(this.statePath, true);
    unlinkFileWithRetry(this.detailPath, false);
    unlinkFileWithRetry(this.cmdPath, false);

    const stateTmpPrefix = `${this.safeId}.json.${process.pid}.`;
    const detailTmpPrefix = `${this.safeId}.detail.json.${process.pid}.`;
    try {
      const entries = fs.readdirSync(this.telemetryDir);
      for (const name of entries) {
        const isOwnTmp =
          name.endsWith(".tmp") &&
          (name.startsWith(stateTmpPrefix) || name.startsWith(detailTmpPrefix));
        const isSubSpool =
          !this.isSubagent && name.startsWith(this.subTouchedPrefix) && name.endsWith(".json");
        if (isOwnTmp || isSubSpool) {
          unlinkFileWithRetry(path.join(this.telemetryDir, name), false);
        }
      }
    } catch {
      // Ignore
    }
  }
}
