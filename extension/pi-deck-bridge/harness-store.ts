import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";

export type WorkerStatus =
  | "working"
  | "blocked"
  | "completed"
  | "timeout"
  | "aborted"
  | "error";

export interface TierCommandView {
  cmdName: string;
  tierId: string;
  provider: string;
  model: string;
  thinking: string;
  description?: string;
  active: boolean;
}

export interface SubagentRoleIdentity {
  roleId: string;
  writable: boolean;
  tierId: string;
  maxTurnsHint?: number;
  parentAddress: string | null;
}

export interface WorkerRecord {
  id: string;
  callId: string;
  role: string;
  termName: string;
  title?: string;
  address: string | null;
  writable: boolean;
  tier: string;
  model: string;
  reused: boolean;
  status: WorkerStatus;
  livePane: boolean;
  turn: number;
  maxTurnsHint?: number;
  startedAt: number;
  finishedAt: number | null;
  durationMs: number | null;
  taskPreview: string;
  taskFull: string;
  taskFile: string | null;
  reportText: string;
}

interface RawHarnessLayer {
  commands?: Record<string, string | { tier?: string; description?: string } | null>;
  tiers?: Record<string, { provider?: string; model?: string; thinking?: string } | null>;
  roles?: Record<
    string,
    | {
        description?: string;
        tier?: string;
        thinking?: string;
        terminal?: string;
        writable?: boolean;
        singleton?: boolean;
        maxTurnsHint?: number;
      }
    | null
  >;
  layout?: {
    autoCloseOnDone?: boolean;
  };
}

export interface EffectiveHarnessConfig {
  commands: Array<{ cmdName: string; tierId: string; description?: string }>;
  tiers: Record<string, { provider: string; model: string; thinking: string }>;
  roles: Record<
    string,
    {
      roleId: string;
      tier: string;
      terminal: string;
      writable: boolean;
      singleton: boolean;
      maxTurnsHint?: number;
    }
  >;
  autoCloseOnDone: boolean;
}

export const HARNESS_ENTRY_TYPE = "slate-dock-harness";

const HC_MESSAGE_RE = /<hc\s+from="([^"]+)"[^>]*>([\s\S]*?)<\/hc>/g;

function getAgentDir(): string {
  return process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".pi", "agent");
}

export function detectSubagentRole(argv: readonly string[] = process.argv): string | null {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") break;
    if (arg === "--role" && i + 1 < argv.length) {
      const val = argv[i + 1]?.trim();
      if (val && !val.startsWith("-")) return val;
    }
    if (arg && arg.startsWith("--role=")) {
      const val = arg.slice("--role=".length).trim();
      if (val) return val;
    }
  }
  return null;
}

function readLayerSafe(filePath: string): RawHarnessLayer | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as RawHarnessLayer)
      : null;
  } catch {
    return null;
  }
}

function fileMtimeSafe(filePath: string): number {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return -1;
  }
}

export function summarizeTaskOneLine(rawTask: string): string {
  if (!rawTask) return "sub-agent task";
  const lines = rawTask
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("```") && !l.startsWith("---"));

  for (const line of lines) {
    // Strip markdown heading / bullet / bold markers for clean 1-line display
    const cleaned = line
      .replace(/^#+\s*/, "")
      .replace(/^[-*•]\s*/, "")
      .replace(/^\d+\.\s*/, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
    if (
      cleaned.length >= 3 &&
      !cleaned.startsWith("Task Specification") &&
      !cleaned.startsWith("预算约束：") &&
      !cleaned.includes("hc send ")
    ) {
      return cleaned;
    }
  }
  return lines[0]?.slice(0, 80) || "sub-agent task";
}

function extractTextFromMessageContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && (part as { type?: unknown }).type === "text") {
        const t = (part as { text?: unknown }).text;
        return typeof t === "string" ? t : "";
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function runCommandJson<T>(cmd: string, args: string[], timeout = 2000): Promise<T | null> {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { encoding: "utf8", timeout, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout || !stdout.trim()) {
          resolve(null);
          return;
        }
        try {
          resolve(JSON.parse(stdout) as T);
        } catch {
          resolve(null);
        }
      },
    );
  });
}

function runCommandText(cmd: string, args: string[], timeout = 2500): Promise<{ ok: boolean; stdout: string }> {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { encoding: "utf8", timeout, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        resolve({ ok: !err, stdout: typeof stdout === "string" ? stdout : "" });
      },
    );
  });
}

const PREFLIGHT_DISPATCH_REJECTION_PATTERNS: readonly RegExp[] = [
  /批量派单冲突/,
  /正在执行任务（working）/,
  /非法终端名/,
  /未找到角色/,
  /提示词文件不存在/,
  /不能同时传入\s*`workers`/,
  /`workers`\s*必须为非空数组/,
  /请提供顶层\s*`role`\s*与\s*`task`/,
  /缺少\s*\$HC_TERMINAL_ID/,
  /禁止嵌套派发|allowNestedDispatch/i,
  /Validation failed for tool\s+"herdr_dispatch"/i,
  /Invalid arguments/i,
];

/**
 * Returns true when `herdr_dispatch` failed during pre-flight parameter/rule validation
 * before any worker terminal was launched, so placeholder entries should not pollute
 * HARNESS trace/archive history as phantom `0:00` error runs.
 */
export function isPreFlightDispatchRejection(errText: string): boolean {
  const s = typeof errText === "string" ? errText.trim() : "";
  if (!s) return false;
  return PREFLIGHT_DISPATCH_REJECTION_PATTERNS.some((re) => re.test(s));
}

export class HarnessStore {
  private readonly selfRole: string | null;
  private readonly parentAddress: string | null;
  private resolvedParentAddress: string | null = process.env.HC_PARENT_TERMINAL_ID?.trim() || null;
  private configCache?: {
    checkedAt: number;
    cwd: string;
    trusted: boolean;
    globalMtime: number;
    projectMtime: number;
    value: EffectiveHarnessConfig;
  };

  private workers: WorkerRecord[] = [];
  private activeDispatchCallIds = new Map<string, string[]>();
  private dirtyForPersist = false;
  private pollInFlight = false;
  private selfTurnCount = 0;

  constructor() {
    this.selfRole = detectSubagentRole();
    this.parentAddress = process.env.HC_TERMINAL_ID || null;
  }

  get isSubagent(): boolean {
    return this.selfRole !== null;
  }

  get selfParentAddress(): string | null {
    return this.resolvedParentAddress;
  }

  async resolveSelfParentAddress(): Promise<string | null> {
    if (!this.isSubagent) return null;
    if (this.resolvedParentAddress) return this.resolvedParentAddress;
    const selfId = process.env.HC_TERMINAL_ID?.trim();
    if (!selfId) return null;
    const res = await runCommandJson<{ parent?: string | null; labels?: Record<string, string> }>(
      "hc",
      ["get", selfId, "--json"],
      1800,
    );
    const p =
      (res?.parent && res.parent.trim()) ||
      (res?.labels?.["orchestrator.parent"] && res.labels["orchestrator.parent"].trim()) ||
      null;
    this.resolvedParentAddress = p;
    return p;
  }

  reset(): void {
    this.workers = [];
    this.activeDispatchCallIds.clear();
    this.dirtyForPersist = false;
    this.selfTurnCount = 0;
  }

  setSelfTurnCount(turns: number): void {
    this.selfTurnCount = Math.max(0, turns);
  }

  get selfTurns(): number {
    return this.selfTurnCount;
  }

  getConfig(cwd: string, trusted: boolean): EffectiveHarnessConfig {
    const now = Date.now();
    if (
      this.configCache &&
      this.configCache.cwd === cwd &&
      this.configCache.trusted === trusted &&
      now - this.configCache.checkedAt < 3000
    ) {
      return this.configCache.value;
    }

    const globalPath = path.join(getAgentDir(), "harness.json");
    const projectPath = path.join(cwd, ".pi", "harness.json");
    const globalMtime = fileMtimeSafe(globalPath);
    const projectMtime = trusted ? fileMtimeSafe(projectPath) : -1;

    if (
      this.configCache &&
      this.configCache.cwd === cwd &&
      this.configCache.trusted === trusted &&
      this.configCache.globalMtime === globalMtime &&
      this.configCache.projectMtime === projectMtime
    ) {
      this.configCache.checkedAt = now;
      return this.configCache.value;
    }

    const commandsMap = new Map<string, { tierId: string; description?: string }>([
      ["plan", { tierId: "plan", description: "切换至规划/审查档位" }],
      ["deep", { tierId: "deep", description: "切换至深度推理档位" }],
      ["exec", { tierId: "fast", description: "切换至快速执行档位" }],
    ]);
    const tiers: EffectiveHarnessConfig["tiers"] = {};
    const roles: EffectiveHarnessConfig["roles"] = {
      scout: { roleId: "scout", tier: "lite", terminal: "scout", writable: false, singleton: false, maxTurnsHint: 12 },
      implementer: { roleId: "implementer", tier: "fast", terminal: "impl", writable: true, singleton: true },
      reviewer: { roleId: "reviewer", tier: "plan", terminal: "review", writable: false, singleton: true, maxTurnsHint: 12 },
    };
    let autoCloseOnDone = true;

    const layers = [readLayerSafe(globalPath), trusted ? readLayerSafe(projectPath) : null];
    for (const layer of layers) {
      if (!layer) continue;
      if (typeof layer.layout?.autoCloseOnDone === "boolean") {
        autoCloseOnDone = layer.layout.autoCloseOnDone;
      }
      if (layer.commands) {
        for (const [cmd, spec] of Object.entries(layer.commands)) {
          if (spec === null) {
            commandsMap.delete(cmd);
          } else if (typeof spec === "string") {
            commandsMap.set(cmd, { tierId: spec });
          } else if (spec && typeof spec.tier === "string") {
            commandsMap.set(cmd, { tierId: spec.tier, description: spec.description });
          }
        }
      }
      if (layer.tiers) {
        for (const [tierId, spec] of Object.entries(layer.tiers)) {
          if (spec === null) {
            delete tiers[tierId];
            continue;
          }
          const prev = tiers[tierId];
          const provider = spec?.provider ?? prev?.provider;
          const model = spec?.model ?? prev?.model;
          const thinking = spec?.thinking ?? prev?.thinking ?? "high";
          if (provider && model) {
            tiers[tierId] = { provider, model, thinking };
          }
        }
      }
      if (layer.roles) {
        for (const [roleId, spec] of Object.entries(layer.roles)) {
          if (spec === null) {
            delete roles[roleId];
            continue;
          }
          const prev = roles[roleId];
          roles[roleId] = {
            roleId,
            tier: spec?.tier ?? prev?.tier ?? "fast",
            terminal: spec?.terminal ?? prev?.terminal ?? roleId,
            writable: typeof spec?.writable === "boolean" ? spec.writable : (prev?.writable ?? false),
            singleton: typeof spec?.singleton === "boolean" ? spec.singleton : (prev?.singleton ?? false),
            maxTurnsHint:
              typeof spec?.maxTurnsHint === "number" && spec.maxTurnsHint >= 1
                ? Math.floor(spec.maxTurnsHint)
                : prev?.maxTurnsHint,
          };
        }
      }
    }

    const value: EffectiveHarnessConfig = {
      commands: [...commandsMap.entries()].map(([cmdName, v]) => ({
        cmdName,
        tierId: v.tierId,
        description: v.description,
      })),
      tiers,
      roles,
      autoCloseOnDone,
    };

    this.configCache = {
      checkedAt: now,
      cwd,
      trusted,
      globalMtime,
      projectMtime,
      value,
    };
    return value;
  }

  getRoleIdentity(cwd: string, trusted: boolean): SubagentRoleIdentity | null {
    if (!this.selfRole) return null;
    const cfg = this.getConfig(cwd, trusted);
    const spec = cfg.roles[this.selfRole];
    return {
      roleId: this.selfRole,
      writable: spec?.writable ?? false,
      tierId: spec?.tier ?? "fast",
      maxTurnsHint: spec?.maxTurnsHint,
      parentAddress: this.resolvedParentAddress,
    };
  }

  resolveTierBar(
    cwd: string,
    trusted: boolean,
    activeProvider: string | undefined,
    activeModelId: string | undefined,
    activeThinking: string | undefined,
  ): { items: TierCommandView[]; isCustomModel: boolean } {
    const cfg = this.getConfig(cwd, trusted);
    let anyActive = false;
    const items: TierCommandView[] = [];

    for (const cmd of cfg.commands) {
      const tier = cfg.tiers[cmd.tierId];
      if (!tier) continue;
      const modelMatch =
        Boolean(activeProvider && activeModelId) &&
        tier.provider === activeProvider &&
        tier.model === activeModelId;
      // Prefer exact model + thinking match when two commands share a model
      const active = modelMatch;
      if (active) anyActive = true;
      items.push({
        cmdName: cmd.cmdName,
        tierId: cmd.tierId,
        provider: tier.provider,
        model: tier.model,
        thinking: tier.thinking,
        description: cmd.description,
        active,
      });
    }

    // Disambiguate if multiple commands point to the same provider/model with different thinking
    const activeCount = items.filter((x) => x.active).length;
    if (activeCount > 1 && activeThinking) {
      const exactExists = items.some((x) => x.active && x.thinking === activeThinking);
      if (exactExists) {
        for (const item of items) {
          if (item.active && item.thinking !== activeThinking) {
            item.active = false;
          }
        }
      }
    }

    return {
      items,
      isCustomModel: Boolean(activeModelId) && items.length > 0 && !anyActive,
    };
  }

  isWritableDispatch(args: unknown, cwd: string, trusted: boolean): boolean {
    if (!args || typeof args !== "object") return false;
    const cfg = this.getConfig(cwd, trusted);
    const raw = args as { role?: unknown; workers?: unknown };
    if (Array.isArray(raw.workers)) {
      return raw.workers.some((w) => {
        const r = w && typeof w === "object" ? (w as { role?: unknown }).role : undefined;
        return typeof r === "string" && cfg.roles[r]?.writable === true;
      });
    }
    return typeof raw.role === "string" && cfg.roles[raw.role]?.writable === true;
  }

  onDispatchStart(callId: string, args: unknown, cwd: string, trusted: boolean): void {
    if (!args || typeof args !== "object") return;
    const cfg = this.getConfig(cwd, trusted);
    const raw = args as {
      role?: unknown;
      task?: unknown;
      name?: unknown;
      title?: unknown;
      workers?: Array<{ role?: unknown; task?: unknown; name?: unknown; title?: unknown }>;
    };

    const rawSpecs = Array.isArray(raw.workers)
      ? raw.workers
      : typeof raw.role === "string"
        ? [{ role: raw.role, task: raw.task, name: raw.name, title: raw.title }]
        : [];

    const createdIds: string[] = [];
    const now = Date.now();

    rawSpecs.forEach((spec, idx) => {
      const role = typeof spec?.role === "string" ? spec.role : "worker";
      const task = typeof spec?.task === "string" ? spec.task : "";
      const roleCfg = cfg.roles[role];
      const baseTerm = roleCfg?.terminal ?? role;
      const customName = typeof spec?.name === "string" && spec.name.trim() ? spec.name.trim() : undefined;
      const title =
        typeof spec?.title === "string" && spec.title.trim()
          ? spec.title.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40)
          : undefined;
      const termName = roleCfg?.singleton
        ? baseTerm
        : customName ?? (rawSpecs.length > 1 ? `${baseTerm}-${idx + 1}` : baseTerm);

      const tierId = roleCfg?.tier ?? "fast";
      const tierSpec = cfg.tiers[tierId];
      const id = `${callId}:${idx}`;
      createdIds.push(id);

      const record: WorkerRecord = {
        id,
        callId,
        role,
        termName,
        ...(title ? { title } : {}),
        address: null,
        writable: roleCfg?.writable ?? false,
        tier: tierId,
        model: tierSpec ? `${tierSpec.provider}/${tierSpec.model}:${tierSpec.thinking}` : tierId,
        reused: false,
        status: "working",
        livePane: true,
        turn: 0,
        maxTurnsHint: roleCfg?.maxTurnsHint,
        startedAt: now,
        finishedAt: null,
        durationMs: null,
        taskPreview: summarizeTaskOneLine(task),
        taskFull: task,
        taskFile: null,
        reportText: "",
      };
      this.workers.push(record);
    });

    if (createdIds.length > 0) {
      this.activeDispatchCallIds.set(callId, createdIds);
    }
  }

  onDispatchUpdate(callId: string, partialResult: unknown): boolean {
    const ids = this.activeDispatchCallIds.get(callId);
    if (!ids || !partialResult || typeof partialResult !== "object") return false;
    const details = (partialResult as { details?: unknown }).details;
    if (!details || typeof details !== "object") return false;

    const d = details as {
      phase?: unknown;
      terminals?: Array<{ role?: string; terminal?: string; address?: string; title?: string }>;
    };
    if (!Array.isArray(d.terminals)) return false;

    let changed = false;
    for (let i = 0; i < d.terminals.length; i++) {
      const t = d.terminals[i];
      const targetId = ids[i];
      if (!t || !targetId) continue;
      const rec = this.workers.find((w) => w.id === targetId);
      if (!rec) continue;
      if (typeof t.terminal === "string" && t.terminal !== rec.termName) {
        rec.termName = t.terminal;
        changed = true;
      }
      if (typeof t.address === "string" && t.address !== rec.address) {
        rec.address = t.address;
        changed = true;
      }
      if (typeof t.title === "string" && t.title.trim() && t.title.trim() !== rec.title) {
        rec.title = t.title.trim().slice(0, 40);
        changed = true;
      }
    }
    return changed;
  }

  onDispatchEnd(
    callId: string,
    result: unknown,
    isError: boolean,
    durationMs: number | undefined,
    cwd: string,
    trusted: boolean,
  ): {
    changed: boolean;
    combinedReports: string;
    writableWorkers: Array<{ termName: string; address: string | null; status: WorkerStatus }>;
  } {
    const ids = this.activeDispatchCallIds.get(callId) ?? [];
    this.activeDispatchCallIds.delete(callId);
    const now = Date.now();
    const cfg = this.getConfig(cwd, trusted);

    let detailsObj: Record<string, unknown> | null = null;
    if (result && typeof result === "object") {
      const d = (result as { details?: unknown }).details;
      if (d && typeof d === "object" && !Array.isArray(d)) {
        detailsObj = d as Record<string, unknown>;
      } else {
        const text = extractTextFromMessageContent((result as { content?: unknown }).content);
        if (text.trim().startsWith("{")) {
          try {
            detailsObj = JSON.parse(text) as Record<string, unknown>;
          } catch {
            // plain error string
          }
        }
      }
    }

    if (isError || !detailsObj) {
      const errText = result && typeof result === "object"
        ? extractTextFromMessageContent((result as { content?: unknown }).content)
        : String(result ?? "Dispatch failed");
      const matchedRecs = ids
        .map((id) => this.workers.find((w) => w.id === id))
        .filter((w): w is WorkerRecord => Boolean(w));
      const anyStarted = matchedRecs.some((w) => Boolean(w.address));

      if (!anyStarted && isPreFlightDispatchRejection(errText)) {
        const idSet = new Set(ids);
        const before = this.workers.length;
        this.workers = this.workers.filter((w) => !idSet.has(w.id));
        const removed = before - this.workers.length;
        if (removed > 0) this.dirtyForPersist = true;
        return { changed: removed > 0, combinedReports: "", writableWorkers: [] };
      }

      for (const rec of matchedRecs) {
        rec.status = "error";
        rec.livePane = false;
        rec.finishedAt = now;
        rec.durationMs = durationMs ?? Math.max(0, now - rec.startedAt);
        rec.reportText = errText;
      }
      this.dirtyForPersist = true;
      return { changed: matchedRecs.length > 0, combinedReports: "", writableWorkers: [] };
    }

    const rawWorkers = Array.isArray(detailsObj.workers)
      ? (detailsObj.workers as Array<Record<string, unknown>>)
      : [detailsObj];

    const reports: string[] = [];
    const writableWorkers: Array<{ termName: string; address: string | null; status: WorkerStatus }> = [];

    rawWorkers.forEach((w, idx) => {
      const id = ids[idx] ?? `${callId}:${idx}`;
      let rec = this.workers.find((x) => x.id === id);
      const role = typeof w.role === "string" ? w.role : (rec?.role ?? "worker");
      const roleCfg = cfg.roles[role];
      if (!rec) {
        rec = {
          id,
          callId,
          role,
          termName: typeof w.terminal === "string" ? w.terminal : (roleCfg?.terminal ?? role),
          address: typeof w.address === "string" ? w.address : null,
          writable: roleCfg?.writable ?? false,
          tier: typeof w.tier === "string" ? w.tier : (roleCfg?.tier ?? "fast"),
          model: typeof w.model === "string" ? w.model : "",
          reused: Boolean(w.reused),
          status: "completed",
          livePane: false,
          turn: 0,
          maxTurnsHint: roleCfg?.maxTurnsHint,
          startedAt: now - (durationMs ?? 0),
          finishedAt: now,
          durationMs: durationMs ?? null,
          taskPreview: role,
          taskFull: "",
          taskFile: typeof w.taskFile === "string" ? w.taskFile : null,
          reportText: "",
        };
        this.workers.push(rec);
      }

      if (typeof w.terminal === "string") rec.termName = w.terminal;
      if (typeof w.title === "string" && w.title.trim()) rec.title = w.title.trim().slice(0, 40);
      if (typeof w.address === "string") rec.address = w.address;
      if (typeof w.tier === "string") rec.tier = w.tier;
      if (typeof w.model === "string") rec.model = w.model;
      if (typeof w.reused === "boolean") rec.reused = w.reused;
      if (typeof w.taskFile === "string") rec.taskFile = w.taskFile;

      const rawStatus = typeof w.status === "string" ? w.status : "completed";
      if (rawStatus === "dispatched") {
        // Async background dispatch (`wait: false`) — remains live & working!
        rec.status = "working";
        rec.livePane = true;
      } else {
        rec.status =
          rawStatus === "timeout"
            ? "timeout"
            : rawStatus === "aborted"
              ? "aborted"
              : "completed";
        rec.finishedAt = now;
        rec.durationMs = durationMs ?? Math.max(0, now - rec.startedAt);
        // Writable singletons stay open under autoCloseOnDone unless killed; read-only close
        rec.livePane = cfg.autoCloseOnDone ? rec.writable : true;
      }

      const waitRes = w.waitResult && typeof w.waitResult === "object"
        ? (w.waitResult as Record<string, unknown>)
        : undefined;
      if (waitRes && typeof waitRes.turn === "number" && waitRes.turn > rec.turn) {
        rec.turn = waitRes.turn;
      }

      const inlineMsg =
        typeof waitRes?.message === "string"
          ? waitRes.message
          : typeof w.tailOutput === "string"
            ? w.tailOutput
            : "";
      if (inlineMsg && !rec.reportText) {
        rec.reportText = inlineMsg.trim();
      }
      if (rec.reportText) reports.push(rec.reportText);
      if (rec.writable) {
        writableWorkers.push({
          termName: rec.termName,
          address: rec.address,
          status: rec.status,
        });
      }
    });

    this.dirtyForPersist = true;
    return { changed: true, combinedReports: reports.join("\n"), writableWorkers };
  }

  /**
   * Match `<hc from="t2f scout">...</hc>` messages arriving in the parent session
   * and attach the full report text to the corresponding WorkerRecord.
   */
  observeInboundText(text: string): {
    matched: boolean;
    extractedReports: string[];
    matchedWorkers: Array<{ termName: string; address: string | null; writable: boolean; report: string }>;
  } {
    if (!text.includes("<hc ")) return { matched: false, extractedReports: [], matchedWorkers: [] };
    let matched = false;
    const extractedReports: string[] = [];
    const matchedWorkers: Array<{ termName: string; address: string | null; writable: boolean; report: string }> = [];
    HC_MESSAGE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = HC_MESSAGE_RE.exec(text)) !== null) {
      const fromAttr = (m[1] ?? "").trim();
      const body = (m[2] ?? "").trim();
      if (!body) continue;
      extractedReports.push(body);

      const tokens = fromAttr.split(/\s+/).filter(Boolean);
      const addrToken = tokens[0];
      const nameToken = tokens[1] ?? tokens[0];

      // Match most recent worker matching address or terminal name
      for (let i = this.workers.length - 1; i >= 0; i--) {
        const w = this.workers[i]!;
        if (
          (addrToken && w.address === addrToken) ||
          (nameToken && w.termName === nameToken)
        ) {
          w.reportText = body;
          if (w.status === "working" || w.status === "blocked") {
            w.status = "completed";
            w.finishedAt = Date.now();
            w.durationMs = Math.max(0, w.finishedAt - w.startedAt);
          }
          matched = true;
          this.dirtyForPersist = true;
          matchedWorkers.push({
            termName: w.termName,
            address: w.address,
            writable: w.writable,
            report: body,
          });
          break;
        }
      }
    }
    return { matched, extractedReports, matchedWorkers };
  }

  hasActiveWorkers(): boolean {
    return this.workers.some((w) => w.status === "working" || w.status === "blocked");
  }

  consumePersistPayload(): WorkerRecord[] | null {
    if (!this.dirtyForPersist) return null;
    this.dirtyForPersist = false;
    return this.workers.slice(-24).map((w) => ({
      ...w,
      taskFull: w.taskFull.slice(0, 12_000),
      reportText: w.reportText.slice(0, 24_000),
    }));
  }

  restoreFromBranch(entries: readonly SessionEntry[], cwd: string, trusted: boolean): void {
    this.reset();
    let userTurns = 0;

    // Reconstruct from branch toolCalls + toolResults + <hc from="..."> user messages
    for (const entry of entries) {
      if (entry.type === "custom" && entry.customType === HARNESS_ENTRY_TYPE) {
        const data = entry.data as { workers?: unknown } | undefined;
        if (data && Array.isArray(data.workers)) {
          this.workers = (data.workers as WorkerRecord[]).map((w) => ({
            ...w,
            status: w.status === "working" || w.status === "blocked" ? "completed" : w.status,
          }));
        }
        continue;
      }
      if (entry.type !== "message") continue;
      const msg = entry.message;
      if (msg.role === "user") {
        userTurns += 1;
        const text = extractTextFromMessageContent(msg.content);
        this.observeInboundText(text);
      } else if (msg.role === "assistant") {
        for (const block of msg.content) {
          if (block.type === "toolCall" && block.name === "herdr_dispatch") {
            // Skip if already restored from custom entry
            if (!this.workers.some((w) => w.callId === block.id)) {
              this.onDispatchStart(block.id, block.arguments, cwd, trusted);
            }
          }
        }
      } else if (msg.role === "toolResult" && msg.toolName === "herdr_dispatch") {
        if (this.activeDispatchCallIds.has(msg.toolCallId)) {
          this.onDispatchEnd(
            msg.toolCallId,
            { content: msg.content, details: (msg as { details?: unknown }).details },
            msg.isError,
            (msg as { durationMs?: number }).durationMs,
            cwd,
            trusted,
          );
        }
      }
    }

    this.selfTurnCount = userTurns;
    this.dirtyForPersist = false;
  }

  /**
   * Poll `hc` for live child terminal turns & statuses. Safe, bounded, non-reentrant.
   */
  async syncLiveTerminals(
    cwd: string,
    trusted: boolean,
  ): Promise<{
    changed: boolean;
    newlySettledWorkers: Array<{ termName: string; address: string | null; writable: boolean; report: string }>;
  }> {
    if (this.pollInFlight || !this.parentAddress || this.isSubagent) {
      return { changed: false, newlySettledWorkers: [] };
    }
    this.pollInFlight = true;
    try {
      const ls = await runCommandJson<{ terminals?: Array<{ address: string; state?: string }> }>(
        "hc",
        ["ls", "--label", `orchestrator.parent=${this.parentAddress}`, "--all", "--json"],
        2000,
      );
      const list = (ls?.terminals ?? []).filter((t) => t.address !== this.parentAddress);
      if (list.length === 0) {
        let changed = false;
        for (const w of this.workers) {
          if (w.livePane && w.status !== "working") {
            w.livePane = false;
            changed = true;
          }
        }
        return { changed, newlySettledWorkers: [] };
      }

      const details = await Promise.all(
        list.map((t) =>
          runCommandJson<{
            address?: string;
            name?: string | null;
            state?: string;
            status?: string | { state?: string } | null;
            turn?: number;
            labels?: Record<string, string>;
          }>("hc", ["get", t.address, "--json"], 1800),
        ),
      );

      const cfg = this.getConfig(cwd, trusted);
      let changed = false;
      const liveSet = new Set<string>();
      const newlySettledWorkers: Array<{
        termName: string;
        address: string | null;
        writable: boolean;
        report: string;
      }> = [];

      for (const d of details) {
        if (!d?.address) continue;
        const isLive = d.state === "live";
        if (isLive) liveSet.add(d.address);

        const rawStatus = typeof d.status === "string"
          ? d.status
          : d.status && typeof d.status === "object" && typeof d.status.state === "string"
            ? d.status.state
            : null;
        const turn = typeof d.turn === "number" ? d.turn : 0;
        const termName = d.name || d.address;
        const role = d.labels?.role || "worker";
        const labelTitle =
          typeof d.labels?.title === "string" && d.labels.title.trim()
            ? d.labels.title.trim().slice(0, 40)
            : undefined;

        // Match most recent record by address (critical when singleton workers are reused!), or by pending termName
        let rec =
          [...this.workers].reverse().find((w) => w.address === d.address) ??
          [...this.workers].reverse().find((w) => !w.address && w.termName === termName);

        if (!rec && isLive) {
          // Adopt an existing child terminal launched earlier in Herdr
          const roleCfg = cfg.roles[role];
          rec = {
            id: `adopted:${d.address}`,
            callId: "",
            role,
            termName,
            ...(labelTitle ? { title: labelTitle } : {}),
            address: d.address,
            writable: d.labels?.writable === "true" || Boolean(roleCfg?.writable),
            tier: roleCfg?.tier ?? "fast",
            model: "",
            reused: false,
            status: rawStatus === "working" ? "working" : rawStatus === "blocked" ? "blocked" : "completed",
            livePane: true,
            turn,
            maxTurnsHint: roleCfg?.maxTurnsHint,
            startedAt: Date.now(),
            finishedAt: rawStatus === "working" ? null : Date.now(),
            durationMs: null,
            taskPreview: labelTitle || `${role} (${d.address})`,
            taskFull: "",
            taskFile: null,
            reportText: "",
          };
          this.workers.push(rec);
          changed = true;
          continue;
        }

        if (!rec) continue;
        if (labelTitle && labelTitle !== rec.title) {
          rec.title = labelTitle;
          changed = true;
        }
        if (!rec.address) {
          rec.address = d.address;
          changed = true;
        }
        if (rec.livePane !== isLive) {
          rec.livePane = isLive;
          changed = true;
        }
        if (turn > rec.turn) {
          rec.turn = turn;
          changed = true;
        }
        if (rec.status === "working" || rec.status === "blocked") {
          const nextStatus: WorkerStatus = !isLive
            ? "completed"
            : rawStatus === "blocked"
              ? "blocked"
              : rawStatus === "error"
                ? "error"
                : rawStatus === "done" || (rawStatus === "idle" && turn > 0 && !this.activeDispatchCallIds.has(rec.callId))
                  ? "completed"
                  : "working";
          if (nextStatus !== rec.status) {
            rec.status = nextStatus;
            if (nextStatus !== "working" && nextStatus !== "blocked") {
              if (!rec.finishedAt) {
                rec.finishedAt = Date.now();
                rec.durationMs = Math.max(0, rec.finishedAt - rec.startedAt);
              }
              newlySettledWorkers.push({
                termName: rec.termName,
                address: rec.address,
                writable: rec.writable,
                report: rec.reportText || "",
              });
            }
            changed = true;
          }
        }
      }

      for (const w of this.workers) {
        if (w.address && w.livePane && !liveSet.has(w.address)) {
          w.livePane = false;
          changed = true;
        }
      }

      return { changed, newlySettledWorkers };
    } finally {
      this.pollInFlight = false;
    }
  }

  async focusWorkerPane(worker: WorkerRecord): Promise<boolean> {
    const target = worker.address || worker.termName;
    if (!target) return false;
    const primary = await runCommandText("herdr-app", ["do", "pane.focus", "--terminal", target], 2200);
    if (primary.ok) return true;
    const fallback = await runCommandText("herdr-app", ["do", "agent.focus", "--terminal", target], 2200);
    return fallback.ok;
  }

  async fetchLiveTailOutput(worker: WorkerRecord, lines = 100): Promise<string | null> {
    const target = worker.address || worker.termName;
    if (!target) return null;
    const res = await runCommandText("hc", ["read", target, "--lines", String(lines)], 2500);
    return res.ok && res.stdout.trim() ? res.stdout.trim() : null;
  }

  readFullTaskSpec(worker: WorkerRecord): string {
    if (worker.taskFile) {
      try {
        if (fs.existsSync(worker.taskFile)) {
          return fs.readFileSync(worker.taskFile, "utf8");
        }
      } catch {
        // Fall back to in-memory taskFull
      }
    }
    return worker.taskFull || worker.taskPreview || "No task specification recorded.";
  }

  snapshot(): WorkerRecord[] {
    // Active/blocked workers first (in launch order), then most recent settled workers
    const active = this.workers.filter((w) => w.status === "working" || w.status === "blocked");
    const settled = this.workers.filter((w) => w.status !== "working" && w.status !== "blocked").reverse();
    return [...active, ...settled];
  }
}
