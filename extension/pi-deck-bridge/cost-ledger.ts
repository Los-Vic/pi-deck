import fs from "node:fs";
import path from "node:path";
import { getTelemetryDir, safeTerminalFileId, tryWriteFileAtomic } from "./herdr-bridge.ts";

export const COST_LEDGER_VERSION = 1;
export const MAX_COST_LEDGER_ENTRIES = 400;
const LOCK_STALE_MS = 10_000;
const LOCK_MAX_RETRIES = 5;

const ledgerSleepBuffer =
  typeof SharedArrayBuffer === "function" ? new Int32Array(new SharedArrayBuffer(4)) : null;

function sleepSyncMs(ms: number): void {
  if (!ledgerSleepBuffer || ms <= 0) return;
  try {
    Atomics.wait(ledgerSleepBuffer, 0, 0, ms);
  } catch {
    // Ignore environments where Atomics.wait is disallowed on main thread
  }
}

export interface CostLedgerEntry {
  key: string;
  sessionId: string;
  terminalId: string;
  isSubagent: boolean;
  parentAddress: string | null;
  role: string | null;
  cwd: string;
  project: string;
  sessionName: string | null;
  provider: string;
  modelId: string;
  tierId: string | null;
  startedAt: number;
  updatedAt: number;
  turns: number;
  tokens: number | null;
  cost: number;
  cacheHitPct: number | null;
}

export interface CostLedgerDocument {
  version: 1;
  updatedAt: number;
  entries: CostLedgerEntry[];
}

export interface CostLedgerUpsertInput {
  sessionId: string;
  terminalId: string;
  isSubagent: boolean;
  parentAddress: string | null;
  role: string | null;
  cwd: string;
  sessionName: string | null;
  provider: string;
  modelId: string;
  tierId: string | null;
  turns: number;
  tokens: number | null;
  cost: number | null;
  cacheHitPct: number | null;
  now?: number;
  bootStartedAt?: number;
  pid?: number;
}

export function extractProjectName(cwd: string): string {
  const norm = String(cwd || "")
    .replace(/\\/g, "/")
    .replace(/\/+$/, "");
  if (!norm) return "unknown";
  const parts = norm.split("/").filter(Boolean);
  return parts[parts.length - 1] || norm;
}

export function buildCostLedgerKey({
  isSubagent,
  sessionId,
  terminalId,
  bootStartedAt,
  pid = process.pid,
}: {
  isSubagent: boolean;
  sessionId: string;
  terminalId: string;
  bootStartedAt: number;
  pid?: number;
}): string {
  const safeTerm = safeTerminalFileId(terminalId || "term");
  const cleanSession = String(sessionId || "").trim();
  if (isSubagent) {
    return `sub:${safeTerm}:${cleanSession || `${pid}:${bootStartedAt}`}`;
  }
  return `main:${cleanSession || `${safeTerm}:${bootStartedAt}`}`;
}

function normalizeNonNegNumber(val: unknown): number {
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : 0;
}

function normalizeOptionalNonNeg(val: unknown): number | null {
  return typeof val === "number" && Number.isFinite(val) && val >= 0 ? val : null;
}

function normalizePct(val: unknown): number | null {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  return Math.max(0, Math.min(100, Math.round(val)));
}

function entrySignature(e: CostLedgerEntry): string {
  const roundedCost = Math.round(e.cost * 1_000_000);
  return [
    e.key,
    e.turns,
    e.tokens ?? -1,
    roundedCost,
    e.cacheHitPct ?? -1,
    e.modelId,
    e.provider,
    e.tierId ?? "",
    e.sessionName ?? "",
  ].join("|");
}

export class CostLedgerStore {
  readonly filePath: string;
  readonly lockPath: string;
  readonly bootStartedAt: number;
  private readonly dirPath: string;
  private lastWrittenSigByKey = new Map<string, string>();

  constructor(customDir?: string, bootStartedAt = Date.now()) {
    this.dirPath = customDir ? path.resolve(customDir) : getTelemetryDir();
    this.filePath = path.join(this.dirPath, "cost-ledger.json");
    this.lockPath = path.join(this.dirPath, "cost-ledger.lock");
    this.bootStartedAt = bootStartedAt;
  }

  resetCache(): void {
    this.lastWrittenSigByKey.clear();
  }

  private acquireLock(): number | null {
    try {
      fs.mkdirSync(this.dirPath, { recursive: true });
    } catch {
      return null;
    }
    for (let attempt = 0; attempt <= LOCK_MAX_RETRIES; attempt++) {
      try {
        const fd = fs.openSync(this.lockPath, "wx");
        try {
          fs.writeFileSync(fd, `${process.pid}:${Date.now()}`, "utf8");
        } catch {
          // Non-fatal metadata write
        }
        return fd;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code !== "EEXIST") {
          if (attempt < LOCK_MAX_RETRIES) {
            sleepSyncMs(15 * (attempt + 1));
            continue;
          }
          return null;
        }
        try {
          const stat = fs.statSync(this.lockPath);
          if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
            fs.unlinkSync(this.lockPath);
            continue;
          }
        } catch (statErr) {
          const sc = (statErr as NodeJS.ErrnoException | undefined)?.code;
          if (sc === "ENOENT") continue;
        }
        if (attempt < LOCK_MAX_RETRIES) {
          sleepSyncMs(15 * (attempt + 1));
        }
      }
    }
    return null;
  }

  private releaseLock(fd: number): void {
    try {
      fs.closeSync(fd);
    } catch {
      // Ignore
    }
    try {
      fs.unlinkSync(this.lockPath);
    } catch {
      // Ignore
    }
  }

  readDocument(): CostLedgerDocument | null {
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, "utf8");
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === "ENOENT") {
        return { version: COST_LEDGER_VERSION, updatedAt: 0, entries: [] };
      }
      return null;
    }
    try {
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, "")) as Partial<CostLedgerDocument>;
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.entries)) {
        return null;
      }
      const entries = parsed.entries.filter(
        (e): e is CostLedgerEntry =>
          Boolean(e) &&
          typeof e === "object" &&
          typeof (e as CostLedgerEntry).key === "string" &&
          (e as CostLedgerEntry).key.length > 0,
      );
      return {
        version: COST_LEDGER_VERSION,
        updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
        entries,
      };
    } catch {
      return null;
    }
  }

  upsert(input: CostLedgerUpsertInput): boolean {
    const cost = normalizeNonNegNumber(input.cost);
    const tokens = normalizeOptionalNonNeg(input.tokens);
    const turns = Math.max(0, Math.floor(normalizeNonNegNumber(input.turns)));
    if (cost <= 0 && (tokens ?? 0) <= 0 && turns <= 0) {
      return false;
    }

    const now = typeof input.now === "number" && Number.isFinite(input.now) ? input.now : Date.now();
    const bootAt =
      typeof input.bootStartedAt === "number" && Number.isFinite(input.bootStartedAt)
        ? input.bootStartedAt
        : this.bootStartedAt;
    const key = buildCostLedgerKey({
      isSubagent: input.isSubagent,
      sessionId: input.sessionId,
      terminalId: input.terminalId,
      bootStartedAt: bootAt,
      pid: input.pid ?? process.pid,
    });

    const candidate: CostLedgerEntry = {
      key,
      sessionId: String(input.sessionId || "").trim(),
      terminalId: String(input.terminalId || "").trim(),
      isSubagent: Boolean(input.isSubagent),
      parentAddress: input.parentAddress ? String(input.parentAddress).trim() : null,
      role: input.role ? String(input.role).trim() : null,
      cwd: String(input.cwd || ""),
      project: extractProjectName(input.cwd || ""),
      sessionName: input.sessionName ? String(input.sessionName).trim() : null,
      provider: String(input.provider || ""),
      modelId: String(input.modelId || ""),
      tierId: input.tierId ? String(input.tierId).trim() : null,
      startedAt: bootAt,
      updatedAt: now,
      turns,
      tokens,
      cost,
      cacheHitPct: normalizePct(input.cacheHitPct),
    };

    const nextSig = entrySignature(candidate);
    if (this.lastWrittenSigByKey.get(key) === nextSig) {
      return false;
    }

    const lockFd = this.acquireLock();
    if (lockFd === null) {
      return false;
    }

    try {
      const doc = this.readDocument();
      if (!doc) {
        return false;
      }
      const existingIdx = doc.entries.findIndex((e) => e.key === key);
      if (existingIdx >= 0) {
        const prev = doc.entries[existingIdx];
        const prevStart =
          typeof prev.startedAt === "number" && Number.isFinite(prev.startedAt) && prev.startedAt > 0
            ? prev.startedAt
            : bootAt;
        candidate.startedAt = Math.min(prevStart, bootAt);
        if (candidate.cost === 0 && typeof prev.cost === "number" && prev.cost > 0) {
          candidate.cost = prev.cost;
        }
        if (candidate.tokens === null && typeof prev.tokens === "number") {
          candidate.tokens = prev.tokens;
        }
        if (candidate.turns === 0 && typeof prev.turns === "number" && prev.turns > 0) {
          candidate.turns = prev.turns;
        }
        if (candidate.cacheHitPct === null && typeof prev.cacheHitPct === "number") {
          candidate.cacheHitPct = prev.cacheHitPct;
        }
        const mergedSig = entrySignature(candidate);
        if (entrySignature(prev) === mergedSig) {
          this.lastWrittenSigByKey.set(key, mergedSig);
          return false;
        }
        doc.entries[existingIdx] = candidate;
      } else {
        doc.entries.push(candidate);
      }

      doc.entries.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
      if (doc.entries.length > MAX_COST_LEDGER_ENTRIES) {
        doc.entries.length = MAX_COST_LEDGER_ENTRIES;
      }
      doc.updatedAt = now;

      const ok = tryWriteFileAtomic(this.filePath, JSON.stringify(doc));
      if (ok) {
        this.lastWrittenSigByKey.set(key, entrySignature(candidate));
        return true;
      }
      return false;
    } finally {
      this.releaseLock(lockFd);
    }
  }
}
