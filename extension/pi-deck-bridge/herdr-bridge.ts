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

export const TELEMETRY_VERSION = 1;
const DEBOUNCE_MS = 100;
const CMD_POLL_MS = 1500;
const MAX_PROCESSED_CMD_IDS = 32;
const MAX_WORKER_TEXT_CHARS = 16_000;
const MAX_PATCH_CHARS = 64_000;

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
  updatedAt: number;
  status: "idle" | "working";
  model: TelemetryModelInfo | null;
  context: TelemetryContextInfo;
  turns: number;
  tierBar: { items: TierCommandView[]; isCustomModel: boolean };
  configuredRoles: string[];
  workers: Array<WorkerRecord & { taskFullResolved: string }>;
  touched: {
    currentTurn: number;
    totals: { files: number; added: number; removed: number };
    files: TouchedFileEntry[];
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
  updatedAt: number;
  status: "idle" | "working";
  model: TelemetryModelInfo | null;
  context: TelemetryContextInfo;
  turns: number;
  touched?: {
    totals: { files: number; added: number; removed: number };
    files: TouchedFileEntry[];
  };
}

export type TelemetrySnapshot = MainTelemetrySnapshot | SubagentTelemetrySnapshot;

export type BridgeCommand =
  | { id: string; type: "select_tier"; cmdName: string }
  | { id: string; type: "sync_workers" };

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
    };
  }

  return {
    tokens: null,
    contextWindow: modelWindow,
    percent: null,
    estimated: modelWindow !== null,
    cost,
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

function writeFileAtomic(targetPath: string, content: string): void {
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, "utf8");
    try {
      fs.renameSync(tmpPath, targetPath);
      return;
    } catch (renameErr) {
      const code = (renameErr as NodeJS.ErrnoException | undefined)?.code;
      if (code === "EPERM" || code === "EBUSY" || code === "EACCES") {
        fs.writeFileSync(targetPath, content, "utf8");
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // Ignore temp cleanup failure
        }
        return;
      }
      throw renameErr;
    }
  } catch {
    try {
      fs.writeFileSync(targetPath, content, "utf8");
    } catch {
      // Non-fatal telemetry write failure
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore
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

export class HerdrBridge {
  readonly terminalId: string;
  readonly isSubagent: boolean;
  readonly telemetryDir: string;
  readonly statePath: string;
  readonly cmdPath: string;
  private readonly cmdFileName: string;
  private readonly subTouchedPrefix: string;
  private readonly buildSnapshot: () => TelemetrySnapshot | null;
  private readonly onCommand?: (cmd: BridgeCommand) => void | Promise<void>;
  private readonly onSubagentTouched?: (payload: SubagentTouchedSpoolPayload) => void | Promise<void>;

  private debounceTimer?: ReturnType<typeof setTimeout>;
  private cmdPollTimer?: ReturnType<typeof setInterval>;
  private watcher?: fs.FSWatcher;
  private processedCmdIds: string[] = [];
  private disposed = false;

  constructor(opts: HerdrBridgeOptions) {
    this.terminalId = opts.terminalId;
    this.isSubagent = opts.isSubagent;
    this.buildSnapshot = opts.buildSnapshot;
    this.onCommand = opts.onCommand;
    this.onSubagentTouched = opts.onSubagentTouched;

    this.telemetryDir = getTelemetryDir();
    const safeId = safeTerminalFileId(opts.terminalId);
    this.statePath = path.join(this.telemetryDir, `${safeId}.json`);
    this.cmdFileName = `${safeId}.cmd.json`;
    this.cmdPath = path.join(this.telemetryDir, this.cmdFileName);
    this.subTouchedPrefix = `${safeId}.subtouched.`;

    this.ensureDir();
    if (!this.isSubagent && (this.onCommand || this.onSubagentTouched)) {
      this.startCommandInbox();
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
    let json: string;
    try {
      json = JSON.stringify(snapshot);
    } catch {
      return;
    }
    writeFileAtomic(this.statePath, json);
  }

  private startCommandInbox(): void {
    this.checkCommandFile();
    this.checkSubagentTouchedSpools();

    try {
      this.watcher = fs.watch(this.telemetryDir, { persistent: false }, (_eventType, filename) => {
        if (this.disposed) return;
        const name = filename ? String(filename) : "";
        if (!name || name === this.cmdFileName) {
          this.checkCommandFile();
        }
        if (!name || name.startsWith(this.subTouchedPrefix)) {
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
      this.checkSubagentTouchedSpools();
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

  private parseCommand(raw: unknown): BridgeCommand | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : null;
    if (!id) return null;

    if (obj.type === "select_tier" && typeof obj.cmdName === "string" && obj.cmdName.trim()) {
      return { id, type: "select_tier", cmdName: obj.cmdName.trim() };
    }
    if (obj.type === "sync_workers") {
      return { id, type: "sync_workers" };
    }
    return null;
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

    if (!rawText.trim()) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText.replace(/^\uFEFF/, ""));
    } catch {
      return;
    }

    const cmd = this.parseCommand(parsed);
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

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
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

    const files = [this.statePath, this.cmdPath, `${this.statePath}.${process.pid}.tmp`];
    for (const file of files) {
      try {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      } catch {
        // Best-effort cleanup
      }
    }

    if (!this.isSubagent) {
      try {
        const entries = fs.readdirSync(this.telemetryDir);
        for (const name of entries) {
          if (name.startsWith(this.subTouchedPrefix) && name.endsWith(".json")) {
            try {
              fs.unlinkSync(path.join(this.telemetryDir, name));
            } catch {
              // Best-effort cleanup
            }
          }
        }
      } catch {
        // Ignore
      }
    }
  }
}
