import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import { computeUnifiedDiff, isProbablyBinary, parsePatchStats } from "./diff-utils.ts";

export type TouchedMark = "M" | "N" | "D";

export interface TouchedFileEntry {
  key: string;
  absPath: string;
  relPath: string;
  basename: string;
  displayLabel: string;
  mark: TouchedMark;
  added: number;
  removed: number;
  netPatch: string;
  latestPatch: string;
  editCount: number;
  lastTurn: number;
  updatedAt: number;
  seq: number;
  byWorker: boolean;
  workerAddress?: string | null;
  workerName?: string | null;
  workerRole?: string | null;
}

interface FileBaseline {
  existed: boolean;
  content: string | null;
}

interface PendingToolEdit {
  absPath: string;
  relPath: string;
  beforeContent: string | null;
  existedBefore: boolean;
}

interface GitEntryMeta {
  xy: string;
  relPath: string;
  mtimeMs: number;
  size: number;
  preContent?: string | null;
}

export interface WorkspacePreSnapshot {
  vcs: "git" | "p4" | "none";
  cwd: string;
  capturedAt: number;
  entries: Map<string, GitEntryMeta>;
}

export interface PersistedTouchedItem {
  absPath: string;
  relPath: string;
  mark: TouchedMark;
  added: number;
  removed: number;
  netPatch: string;
  latestPatch: string;
  editCount: number;
  lastTurn: number;
  updatedAt: number;
  byWorker: boolean;
  workerAddress?: string | null;
  workerName?: string | null;
  workerRole?: string | null;
}

export interface SubagentTouchedSpoolItem {
  absPath: string;
  relPath: string;
  mark: TouchedMark;
  added: number;
  removed: number;
  netPatch: string;
  latestPatch: string;
  editCount: number;
  updatedAt: number;
  seq: number;
  baselineExisted: boolean;
  baselineContent: string | null;
}

export interface SubagentTouchedSpoolPayload {
  version: 1;
  parentAddress: string;
  workerAddress: string;
  workerRole: string;
  workerName: string;
  cwd: string;
  updatedAt: number;
  final: boolean;
  files: SubagentTouchedSpoolItem[];
}

export const TOUCHED_ENTRY_TYPE = "slate-dock-touched";
const MAX_SNAPSHOT_BYTES = 1_500_000;
const MAX_PRE_DIRTY_CONTENT_BYTES = 512_000;
const MAX_PERSISTED_PATCH_CHARS = 24_000;

function normalizeToolPath(rawPath: string, cwd: string): string {
  let cleaned = rawPath
    .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, " ")
    .trim()
    .replace(/^@/, "");
  if (cleaned === "~") {
    cleaned = os.homedir();
  } else if (cleaned.startsWith("~/") || cleaned.startsWith("~\\")) {
    cleaned = path.join(os.homedir(), cleaned.slice(2));
  }
  return path.resolve(cwd, cleaned);
}

function canonicalKey(absPath: string): string {
  const normalized = path.resolve(absPath).replace(/\\/g, "/");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function formatRelPath(absPath: string, cwd: string): string {
  const root = path.resolve(cwd);
  const rel = path.relative(root, absPath);
  if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
    return rel.replace(/\\/g, "/");
  }
  const home = os.homedir();
  const homeRel = path.relative(home, absPath);
  if (homeRel && !homeRel.startsWith("..") && !path.isAbsolute(homeRel)) {
    return `~/${homeRel.replace(/\\/g, "/")}`;
  }
  return absPath.replace(/\\/g, "/");
}

function readSafeFile(absPath: string, maxBytes = MAX_SNAPSHOT_BYTES): { existed: boolean; content: string | null } {
  try {
    const stat = fs.statSync(absPath);
    if (!stat.isFile()) return { existed: false, content: null };
    if (stat.size > maxBytes) {
      return { existed: true, content: null };
    }
    const text = fs.readFileSync(absPath, "utf8");
    if (isProbablyBinary(text)) {
      return { existed: true, content: null };
    }
    return { existed: true, content: text };
  } catch {
    return { existed: false, content: null };
  }
}

function hasP4ConfigInAncestors(cwd: string): boolean {
  if (process.env.P4CLIENT) return true;
  let dir = path.resolve(cwd);
  for (let depth = 0; depth < 8; depth++) {
    if (
      fs.existsSync(path.join(dir, ".p4config")) ||
      fs.existsSync(path.join(dir, "p4config.txt")) ||
      fs.existsSync(path.join(dir, ".p4ignore"))
    ) {
      return true;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return false;
}

function runP4(cwd: string, args: string[], timeout = 2200): Promise<{ ok: boolean; stdout: string }> {
  return new Promise((resolve) => {
    execFile(
      "p4",
      args,
      { cwd, encoding: "utf8", timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        const out = typeof stdout === "string" ? stdout : "";
        resolve({ ok: !err, stdout: out });
      },
    );
  });
}

async function listP4OpenedLocalFiles(cwd: string): Promise<Array<{ action: string; absPath: string }>> {
  const opened = await runP4(cwd, ["-ztag", "opened"], 2000);
  if (!opened.ok || !opened.stdout.trim()) return [];
  const blocks = opened.stdout.split(/\r?\n\r?\n/);
  const depotItems: Array<{ depotFile: string; action: string }> = [];
  for (const block of blocks) {
    let depotFile = "";
    let action = "edit";
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("... depotFile ")) depotFile = line.slice("... depotFile ".length).trim();
      else if (line.startsWith("... action ")) action = line.slice("... action ".length).trim();
    }
    if (depotFile) depotItems.push({ depotFile, action });
  }
  if (depotItems.length === 0) return [];
  const whereRes = await runP4(
    cwd,
    ["-ztag", "where", ...depotItems.slice(0, 80).map((d) => d.depotFile)],
    2000,
  );
  if (!whereRes.ok) return [];
  const localByDepot = new Map<string, string>();
  let curDepot = "";
  for (const line of whereRes.stdout.split(/\r?\n/)) {
    if (line.startsWith("... depotFile ")) curDepot = line.slice("... depotFile ".length).trim();
    else if (line.startsWith("... path ") && curDepot) {
      localByDepot.set(curDepot, line.slice("... path ".length).trim());
    }
  }
  const out: Array<{ action: string; absPath: string }> = [];
  for (const item of depotItems) {
    const localPath = localByDepot.get(item.depotFile);
    if (localPath) out.push({ action: item.action, absPath: localPath });
  }
  return out;
}

function runGit(cwd: string, args: string[], timeout = 2000): Promise<{ ok: boolean; stdout: string }> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["--no-optional-locks", ...args],
      { cwd, encoding: "utf8", timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        const out = typeof stdout === "string" ? stdout : "";
        if (!err) {
          resolve({ ok: true, stdout: out });
          return;
        }
        resolve({ ok: false, stdout: out });
      },
    );
  });
}

function parseGitPorcelainZ(stdout: string): Array<{ xy: string; relPath: string }> {
  if (!stdout) return [];
  const parts = stdout.split("\0");
  const out: Array<{ xy: string; relPath: string }> = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part || part.length < 4) continue;
    const xy = part.slice(0, 2);
    const relPath = part.slice(3);
    if (!relPath) continue;
    if (xy.includes("R") || xy.includes("C")) {
      // Next NUL field in porcelain v1 -z is the original path
      i += 1;
    }
    out.push({ xy, relPath });
  }
  return out;
}

function capPatch(patch: string): string {
  if (patch.length <= MAX_PERSISTED_PATCH_CHARS) return patch;
  return `${patch.slice(0, MAX_PERSISTED_PATCH_CHARS)}\n\n… [diff truncated at ${MAX_PERSISTED_PATCH_CHARS} chars]`;
}

export class TouchedStore {
  private baselines = new Map<string, FileBaseline>();
  private pending = new Map<string, PendingToolEdit>();
  private items = new Map<string, TouchedFileEntry>();
  private ingestedWorkerState = new Map<string, { seq: number; editCount: number; updatedAt: number }>();
  private currentTurn = 0;
  private seqCounter = 0;
  private dirtyForPersist = false;

  reset(): void {
    this.baselines.clear();
    this.pending.clear();
    this.items.clear();
    this.ingestedWorkerState.clear();
    this.currentTurn = 0;
    this.seqCounter = 0;
    this.dirtyForPersist = false;
  }

  get turn(): number {
    return this.currentTurn;
  }

  setTurn(turn: number): void {
    this.currentTurn = Math.max(0, turn);
  }

  advanceTurn(): number {
    this.currentTurn += 1;
    return this.currentTurn;
  }

  consumePersistPayload(): PersistedTouchedItem[] | null {
    if (!this.dirtyForPersist) return null;
    this.dirtyForPersist = false;
    return this.snapshot().map((item) => ({
      absPath: item.absPath,
      relPath: item.relPath,
      mark: item.mark,
      added: item.added,
      removed: item.removed,
      netPatch: capPatch(item.netPatch),
      latestPatch: capPatch(item.latestPatch),
      editCount: item.editCount,
      lastTurn: item.lastTurn,
      updatedAt: item.updatedAt,
      byWorker: item.byWorker,
      workerAddress: item.workerAddress ?? null,
      workerName: item.workerName ?? null,
      workerRole: item.workerRole ?? null,
    }));
  }

  exportSpoolItems(): SubagentTouchedSpoolItem[] {
    return this.snapshot().map((item) => {
      const baseline = this.baselines.get(item.key);
      const baselineExisted = baseline ? baseline.existed : item.mark !== "N";
      const baselineContent =
        baseline &&
        baseline.content !== null &&
        Buffer.byteLength(baseline.content, "utf8") <= MAX_PRE_DIRTY_CONTENT_BYTES
          ? baseline.content
          : null;
      return {
        absPath: item.absPath,
        relPath: item.relPath,
        mark: item.mark,
        added: item.added,
        removed: item.removed,
        netPatch: capPatch(item.netPatch),
        latestPatch: capPatch(item.latestPatch),
        editCount: item.editCount,
        updatedAt: item.updatedAt,
        seq: item.seq,
        baselineExisted,
        baselineContent,
      };
    });
  }

  ingestWorkerTouched(payload: SubagentTouchedSpoolPayload, parentCwd: string): boolean {
    if (!payload || !Array.isArray(payload.files) || payload.files.length === 0) {
      return false;
    }

    let changed = false;
    for (const item of payload.files) {
      if (!item || typeof item.absPath !== "string" || !item.absPath.trim()) continue;
      const absPath = path.resolve(item.absPath);
      const key = canonicalKey(absPath);
      const trackKey = `${payload.workerAddress || "worker"}:${key}`;
      const prevTrack = this.ingestedWorkerState.get(trackKey);
      if (prevTrack && item.seq <= prevTrack.seq && item.editCount <= prevTrack.editCount) {
        continue;
      }

      if (!this.baselines.has(key)) {
        this.baselines.set(key, {
          existed: Boolean(item.baselineExisted),
          content: typeof item.baselineContent === "string" ? item.baselineContent : null,
        });
      }

      const relPath = formatRelPath(absPath, parentCwd);
      const baseline = this.baselines.get(key)!;
      const after = readSafeFile(absPath);

      let added = item.added;
      let removed = item.removed;
      let netPatch = item.netPatch;
      let latestPatch = item.latestPatch;
      let mark: TouchedMark = item.mark;

      if ((baseline.content !== null || !baseline.existed) && (after.content !== null || !after.existed)) {
        const net = computeUnifiedDiff(
          relPath,
          baseline.existed ? baseline.content : null,
          after.existed ? after.content : null,
        );
        if (baseline.existed && after.existed && baseline.content !== null && after.content !== null && net.identical) {
          this.items.delete(key);
          this.ingestedWorkerState.set(trackKey, {
            seq: item.seq || 0,
            editCount: item.editCount || 1,
            updatedAt: Date.now(),
          });
          changed = true;
          continue;
        }
        added = net.added;
        removed = net.removed;
        netPatch = net.patch || item.netPatch;
        latestPatch = item.latestPatch || net.patch || item.netPatch;
        mark = !after.existed ? "D" : !baseline.existed ? "N" : "M";
      }

      const deltaEdits = Math.max(1, (item.editCount || 1) - (prevTrack?.editCount ?? 0));
      const prev = this.items.get(key);
      const reconciledByVcsJustBefore = Boolean(
        prev && prev.byWorker && !prev.workerAddress && prev.updatedAt >= item.updatedAt - 5000,
      );
      const editCount = reconciledByVcsJustBefore
        ? Math.max(prev!.editCount, item.editCount || 1)
        : (prev?.editCount ?? 0) + deltaEdits;
      const basename = path.basename(absPath) || relPath;

      this.items.set(key, {
        key,
        absPath,
        relPath,
        basename,
        displayLabel: basename,
        mark,
        added,
        removed,
        netPatch: netPatch || `${mark} ${relPath}`,
        latestPatch: latestPatch || netPatch || `${mark} ${relPath}`,
        editCount,
        lastTurn: this.currentTurn,
        updatedAt: Math.max(item.updatedAt || 0, Date.now()),
        seq: ++this.seqCounter,
        byWorker: true,
        workerAddress: payload.workerAddress || prev?.workerAddress || null,
        workerName: payload.workerName || prev?.workerName || null,
        workerRole: payload.workerRole || prev?.workerRole || null,
      });

      this.ingestedWorkerState.set(trackKey, {
        seq: item.seq || 0,
        editCount: item.editCount || 1,
        updatedAt: Date.now(),
      });
      changed = true;
    }

    if (changed) {
      this.recomputeDisplayLabels();
      this.dirtyForPersist = true;
    }
    return changed;
  }

  captureBeforeTool(toolCallId: string, toolName: string, args: unknown, cwd: string): void {
    if (toolName !== "edit" && toolName !== "write") return;
    if (!args || typeof args !== "object") return;
    const rawPath = (args as { path?: unknown }).path;
    if (typeof rawPath !== "string" || !rawPath.trim()) return;

    const absPath = normalizeToolPath(rawPath, cwd);
    const key = canonicalKey(absPath);
    const relPath = formatRelPath(absPath, cwd);
    const current = readSafeFile(absPath);

    if (!this.baselines.has(key)) {
      this.baselines.set(key, { existed: current.existed, content: current.content });
    }
    this.pending.set(toolCallId, {
      absPath,
      relPath,
      beforeContent: current.content,
      existedBefore: current.existed,
    });
  }

  finalizeAfterTool(toolCallId: string, isError: boolean): boolean {
    const pendingEdit = this.pending.get(toolCallId);
    this.pending.delete(toolCallId);
    if (!pendingEdit || isError) return false;

    const { absPath, relPath, beforeContent, existedBefore } = pendingEdit;
    const key = canonicalKey(absPath);
    const baseline = this.baselines.get(key) ?? { existed: existedBefore, content: beforeContent };
    const after = readSafeFile(absPath);

    if (!baseline.existed && !after.existed) {
      return this.items.delete(key);
    }

    const net = computeUnifiedDiff(
      relPath,
      baseline.existed ? baseline.content : null,
      after.existed ? after.content : null,
    );

    // If reverted cleanly back to session-start content, drop it from Touched
    if (baseline.existed && after.existed && baseline.content !== null && after.content !== null && net.identical) {
      const removed = this.items.delete(key);
      if (removed) {
        this.recomputeDisplayLabels();
        this.dirtyForPersist = true;
      }
      return removed;
    }

    const latest = computeUnifiedDiff(
      relPath,
      existedBefore ? beforeContent : null,
      after.existed ? after.content : null,
    );

    const mark: TouchedMark = !after.existed ? "D" : !baseline.existed ? "N" : "M";
    const prev = this.items.get(key);
    const basename = path.basename(absPath) || relPath;

    this.items.set(key, {
      key,
      absPath,
      relPath,
      basename,
      displayLabel: basename,
      mark,
      added: net.added,
      removed: net.removed,
      netPatch: net.patch || `${mark} ${relPath}`,
      latestPatch: latest.patch || net.patch || `${mark} ${relPath}`,
      editCount: (prev?.editCount ?? 0) + 1,
      lastTurn: this.currentTurn,
      updatedAt: Date.now(),
      seq: ++this.seqCounter,
      byWorker: prev?.byWorker ?? false,
      workerAddress: prev?.workerAddress ?? null,
      workerName: prev?.workerName ?? null,
      workerRole: prev?.workerRole ?? null,
    });

    this.recomputeDisplayLabels();
    this.dirtyForPersist = true;
    return true;
  }

  async captureWorkspacePreSnapshot(cwd: string): Promise<WorkspacePreSnapshot> {
    const capturedAt = Date.now();
    const entries = new Map<string, GitEntryMeta>();
    const statusRes = await runGit(cwd, ["status", "--porcelain=v1", "-z", "--untracked-files=all"], 1800);
    if (!statusRes.ok) {
      if (hasP4ConfigInAncestors(cwd)) {
        const p4Items = await listP4OpenedLocalFiles(cwd);
        const preloadP4 = p4Items.length <= 80;
        for (const item of p4Items) {
          const key = canonicalKey(item.absPath);
          const relPath = formatRelPath(item.absPath, cwd);
          let mtimeMs = 0;
          let size = -1;
          let preContent: string | null | undefined;
          try {
            const st = fs.statSync(item.absPath);
            if (st.isFile()) {
              mtimeMs = st.mtimeMs;
              size = st.size;
              if (preloadP4 && size <= MAX_PRE_DIRTY_CONTENT_BYTES) {
                const raw = fs.readFileSync(item.absPath, "utf8");
                preContent = isProbablyBinary(raw) ? null : raw;
              }
            }
          } catch {
            // Deleted
          }
          entries.set(key, { xy: item.action, relPath, mtimeMs, size, preContent });
        }
        return { vcs: "p4", cwd, capturedAt, entries };
      }
      return { vcs: "none", cwd, capturedAt, entries };
    }

    const parsed = parseGitPorcelainZ(statusRes.stdout);
    const preloadContent = parsed.length <= 120;
    for (const item of parsed) {
      const absPath = path.resolve(cwd, item.relPath);
      const key = canonicalKey(absPath);
      let mtimeMs = 0;
      let size = -1;
      let preContent: string | null | undefined;
      try {
        const st = fs.statSync(absPath);
        if (st.isFile()) {
          mtimeMs = st.mtimeMs;
          size = st.size;
          if (preloadContent && size <= MAX_PRE_DIRTY_CONTENT_BYTES) {
            const raw = fs.readFileSync(absPath, "utf8");
            preContent = isProbablyBinary(raw) ? null : raw;
          }
        }
      } catch {
        // Deleted in worktree
      }
      entries.set(key, { xy: item.xy, relPath: item.relPath, mtimeMs, size, preContent });
    }

    return { vcs: "git", cwd, capturedAt, entries };
  }

  async reconcileWorkspacePostSnapshot(
    pre: WorkspacePreSnapshot,
    reportText?: string,
  ): Promise<boolean> {
    let changed = false;
    const { cwd } = pre;

    if (pre.vcs === "git") {
      const postRes = await runGit(cwd, ["status", "--porcelain=v1", "-z", "--untracked-files=all"], 2000);
      if (postRes.ok) {
        const postItems = parseGitPorcelainZ(postRes.stdout);
        const postMap = new Map<string, { xy: string; relPath: string }>();
        for (const p of postItems) {
          postMap.set(canonicalKey(path.resolve(cwd, p.relPath)), p);
        }

        for (const [key, post] of postMap.entries()) {
          const absPath = path.resolve(cwd, post.relPath);
          const relPath = formatRelPath(absPath, cwd);
          const prevMeta = pre.entries.get(key);

          let mtimeMs = 0;
          let size = -1;
          try {
            const st = fs.statSync(absPath);
            if (st.isFile()) {
              mtimeMs = st.mtimeMs;
              size = st.size;
            }
          } catch {
            // Deleted file
          }

          const wasMutated =
            !prevMeta ||
            prevMeta.xy !== post.xy ||
            Math.abs(prevMeta.mtimeMs - mtimeMs) > 1 ||
            prevMeta.size !== size;

          if (!wasMutated) continue;

          // Determine session baseline for this worker-modified file
          let base = this.baselines.get(key);
          if (!base) {
            if (!prevMeta) {
              // File was clean in HEAD before worker ran! Read HEAD version if tracked.
              const isUntracked = post.xy.includes("?") || post.xy.startsWith("A");
              if (isUntracked) {
                base = { existed: false, content: null };
              } else {
                const headBlob = await runGit(cwd, ["show", `HEAD:${post.relPath.replace(/\\/g, "/")}`], 1500);
                base = headBlob.ok && !isProbablyBinary(headBlob.stdout)
                  ? { existed: true, content: headBlob.stdout }
                  : { existed: true, content: null };
              }
            } else if (prevMeta.preContent !== undefined) {
              base = { existed: prevMeta.size >= 0, content: prevMeta.preContent };
            } else {
              base = { existed: prevMeta.size >= 0, content: null };
            }
            this.baselines.set(key, base);
          }

          const after = readSafeFile(absPath);
          let added = 0;
          let removed = 0;
          let netPatch = "";
          let latestPatch = "";

          if ((base.content !== null || !base.existed) && (after.content !== null || !after.existed)) {
            const net = computeUnifiedDiff(
              relPath,
              base.existed ? base.content : null,
              after.existed ? after.content : null,
            );
            if (base.existed && after.existed && net.identical) continue;
            added = net.added;
            removed = net.removed;
            netPatch = net.patch;

            const stepBase = prevMeta?.preContent !== undefined ? prevMeta.preContent : (base.existed ? base.content : null);
            const latest = computeUnifiedDiff(relPath, stepBase, after.existed ? after.content : null);
            latestPatch = latest.patch || netPatch;
          } else {
            // Fallback to git diff HEAD when file exceeded inline snapshot size
            const diffRes = await runGit(cwd, ["diff", "--no-ext-diff", "--color=never", "HEAD", "--", post.relPath], 2000);
            if (diffRes.ok && diffRes.stdout) {
              const stats = parsePatchStats(diffRes.stdout);
              added = stats.added;
              removed = stats.removed;
              netPatch = capPatch(diffRes.stdout);
              latestPatch = netPatch;
            }
          }

          const mark: TouchedMark =
            post.xy.includes("D") || !after.existed
              ? "D"
              : !base.existed || post.xy.includes("?") || post.xy.includes("A")
                ? "N"
                : "M";

          const existing = this.items.get(key);
          const resolvedNetPatch = netPatch || `${mark} ${relPath} (modified by worker)`;
          const resolvedLatestPatch = latestPatch || netPatch || `${mark} ${relPath} (modified by worker)`;
          if (
            existing?.byWorker &&
            existing.updatedAt >= pre.capturedAt &&
            existing.workerAddress &&
            existing.netPatch === resolvedNetPatch &&
            existing.mark === mark
          ) {
            continue;
          }
          if (
            existing &&
            existing.netPatch === resolvedNetPatch &&
            existing.added === added &&
            existing.removed === removed &&
            existing.mark === mark
          ) {
            continue;
          }
          const basename = path.basename(absPath) || relPath;
          this.items.set(key, {
            key,
            absPath,
            relPath,
            basename,
            displayLabel: basename,
            mark,
            added,
            removed,
            netPatch: resolvedNetPatch,
            latestPatch: resolvedLatestPatch,
            editCount: (existing?.editCount ?? 0) + 1,
            lastTurn: this.currentTurn,
            updatedAt: Date.now(),
            seq: ++this.seqCounter,
            byWorker: true,
            workerAddress: existing?.workerAddress ?? null,
            workerName: existing?.workerName ?? null,
            workerRole: existing?.workerRole ?? null,
          });
          changed = true;
        }
      }
    } else {
      if (pre.vcs === "p4") {
        const postP4 = await listP4OpenedLocalFiles(cwd);
        for (const post of postP4) {
          const key = canonicalKey(post.absPath);
          const relPath = formatRelPath(post.absPath, cwd);
          const prevMeta = pre.entries.get(key);
          let mtimeMs = 0;
          let size = -1;
          try {
            const st = fs.statSync(post.absPath);
            if (st.isFile()) {
              mtimeMs = st.mtimeMs;
              size = st.size;
            }
          } catch {
            // Deleted
          }
          const wasMutated =
            !prevMeta ||
            prevMeta.xy !== post.action ||
            Math.abs(prevMeta.mtimeMs - mtimeMs) > 1 ||
            prevMeta.size !== size;
          if (!wasMutated) continue;

          const after = readSafeFile(post.absPath);
          let added = 0;
          let removed = 0;
          let netPatch = "";
          let latestPatch = "";

          if (prevMeta?.preContent !== undefined && (after.content !== null || !after.existed)) {
            const d = computeUnifiedDiff(relPath, prevMeta.preContent, after.existed ? after.content : null);
            if (d.identical) continue;
            added = d.added;
            removed = d.removed;
            netPatch = d.patch;
            latestPatch = d.patch;
          } else {
            const p4Diff = await runP4(cwd, ["diff", "-du", post.absPath], 2000);
            if (p4Diff.ok && p4Diff.stdout.trim()) {
              const stats = parsePatchStats(p4Diff.stdout);
              added = stats.added;
              removed = stats.removed;
              netPatch = capPatch(p4Diff.stdout);
              latestPatch = netPatch;
            } else if (after.content !== null) {
              const d = computeUnifiedDiff(relPath, null, after.content);
              added = d.added;
              netPatch = d.patch;
              latestPatch = d.patch;
            }
          }

          const mark: TouchedMark = post.action.includes("delete") || !after.existed
            ? "D"
            : post.action.includes("add")
              ? "N"
              : "M";
          const existing = this.items.get(key);
          const resolvedNetPatch = netPatch || `${mark} ${relPath} (P4 ${post.action})`;
          const resolvedLatestPatch = latestPatch || netPatch;
          if (
            existing?.byWorker &&
            existing.updatedAt >= pre.capturedAt &&
            existing.workerAddress &&
            existing.netPatch === resolvedNetPatch &&
            existing.mark === mark
          ) {
            continue;
          }
          if (
            existing &&
            existing.netPatch === resolvedNetPatch &&
            existing.added === added &&
            existing.removed === removed &&
            existing.mark === mark
          ) {
            continue;
          }
          const basename = path.basename(post.absPath) || relPath;
          this.items.set(key, {
            key,
            absPath: post.absPath,
            relPath,
            basename,
            displayLabel: basename,
            mark,
            added,
            removed,
            netPatch: resolvedNetPatch,
            latestPatch: resolvedLatestPatch,
            editCount: (existing?.editCount ?? 0) + 1,
            lastTurn: this.currentTurn,
            updatedAt: Date.now(),
            seq: ++this.seqCounter,
            byWorker: true,
            workerAddress: existing?.workerAddress ?? null,
            workerName: existing?.workerName ?? null,
            workerRole: existing?.workerRole ?? null,
          });
          changed = true;
        }
      }

      if (reportText) {
      // Non-Git workspace fallback (e.g. Unity SVN/Perforce): inspect mentioned paths
      const pathCandidates = new Set<string>();
      const tokenRe = /(?:^|[\s`"'(])((?:~[\\/]|[A-Za-z]:[\\/])?[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]{1,10})(?=$|[\s`"',.:;)])/g;
      let match: RegExpExecArray | null;
      while ((match = tokenRe.exec(reportText)) !== null) {
        const raw = match[1];
        if (raw && !raw.startsWith("http") && !raw.includes("...")) {
          pathCandidates.add(raw);
        }
      }
      for (const candidate of pathCandidates) {
        const absPath = normalizeToolPath(candidate, cwd);
        try {
          const st = fs.statSync(absPath);
          if (!st.isFile() || st.mtimeMs < pre.capturedAt - 1500) continue;
          const key = canonicalKey(absPath);
          const existing = this.items.get(key);
          if (existing?.byWorker && existing.updatedAt >= pre.capturedAt && existing.workerAddress) {
            continue;
          }
          const relPath = formatRelPath(absPath, cwd);
          const after = readSafeFile(absPath);
          const lineCount = after.content ? after.content.split(/\r?\n/).length : 0;
          const basename = path.basename(absPath) || relPath;
          this.items.set(key, {
            key,
            absPath,
            relPath,
            basename,
            displayLabel: basename,
            mark: existing?.mark ?? "M",
            added: existing?.added || lineCount,
            removed: existing?.removed ?? 0,
            netPatch: after.content
              ? computeUnifiedDiff(relPath, null, after.content).patch
              : `Modified by worker: ${relPath}`,
            latestPatch: after.content
              ? computeUnifiedDiff(relPath, null, after.content).patch
              : `Modified by worker: ${relPath}`,
            editCount: (existing?.editCount ?? 0) + 1,
            lastTurn: this.currentTurn,
            updatedAt: Date.now(),
            seq: ++this.seqCounter,
            byWorker: true,
          });
          changed = true;
        } catch {
          // Ignore non-existent candidate tokens
        }
      }
      }
    }

    if (changed) {
      this.recomputeDisplayLabels();
      this.dirtyForPersist = true;
    }
    return changed;
  }

  restoreFromBranch(entries: readonly SessionEntry[], cwd: string): void {
    this.reset();

    // 1. Walk session turns to get currentTurn and retroactively reconstruct tool edits
    let turn = 0;
    let latestPersisted: PersistedTouchedItem[] | null = null;
    let latestPersistedTurn = -1;

    const toolCalls = new Map<string, { name: string; args: Record<string, unknown>; turn: number }>();

    for (const entry of entries) {
      if (entry.type === "custom" && entry.customType === TOUCHED_ENTRY_TYPE) {
        const data = entry.data as { turn?: unknown; items?: unknown } | undefined;
        if (data && Array.isArray(data.items)) {
          latestPersisted = data.items as PersistedTouchedItem[];
          latestPersistedTurn = typeof data.turn === "number" ? data.turn : turn;
          this.items.clear();
        }
        continue;
      }
      if (entry.type !== "message") continue;
      const msg = entry.message;
      if (msg.role === "user") {
        turn += 1;
      } else if (msg.role === "assistant") {
        for (const block of msg.content) {
          if (block.type === "toolCall" && (block.name === "edit" || block.name === "write")) {
            const args = block.arguments && typeof block.arguments === "object"
              ? (block.arguments as Record<string, unknown>)
              : {};
            toolCalls.set(block.id, { name: block.name, args, turn });
          }
        }
      } else if (msg.role === "toolResult" && !msg.isError) {
        const call = toolCalls.get(msg.toolCallId);
        if (!call) continue;
        // Only apply retroactive reconstruction for turns after latestPersistedTurn
        if (call.turn <= latestPersistedTurn) continue;
        this.applyRetroactiveToolCall(call.name, call.args, call.turn, cwd);
      }
    }

    this.currentTurn = turn;

    if (latestPersisted) {
      // Merge persisted snapshot underneath any newer post-snapshot turns
      const postTurnItems = new Map(this.items);
      this.items.clear();
      for (const p of latestPersisted) {
        if (!p || typeof p.absPath !== "string") continue;
        const key = canonicalKey(p.absPath);
        const basename = path.basename(p.absPath) || p.relPath;
        this.items.set(key, {
          key,
          absPath: p.absPath,
          relPath: p.relPath || formatRelPath(p.absPath, cwd),
          basename,
          displayLabel: basename,
          mark: p.mark === "N" || p.mark === "D" ? p.mark : "M",
          added: Number.isFinite(p.added) ? p.added : 0,
          removed: Number.isFinite(p.removed) ? p.removed : 0,
          netPatch: typeof p.netPatch === "string" ? p.netPatch : "",
          latestPatch: typeof p.latestPatch === "string" ? p.latestPatch : "",
          editCount: Number.isFinite(p.editCount) ? p.editCount : 1,
          lastTurn: Number.isFinite(p.lastTurn) ? p.lastTurn : 0,
          updatedAt: Number.isFinite(p.updatedAt) ? p.updatedAt : 0,
          seq: ++this.seqCounter,
          byWorker: Boolean(p.byWorker),
          workerAddress: typeof p.workerAddress === "string" ? p.workerAddress : null,
          workerName: typeof p.workerName === "string" ? p.workerName : null,
          workerRole: typeof p.workerRole === "string" ? p.workerRole : null,
        });
      }
      for (const [k, v] of postTurnItems) {
        this.items.set(k, v);
      }
    }

    this.recomputeDisplayLabels();
  }

  private applyRetroactiveToolCall(
    toolName: string,
    args: Record<string, unknown>,
    turn: number,
    cwd: string,
  ): void {
    const rawPath = args.path;
    if (typeof rawPath !== "string" || !rawPath.trim()) return;
    const absPath = normalizeToolPath(rawPath, cwd);
    const key = canonicalKey(absPath);
    const relPath = formatRelPath(absPath, cwd);
    const basename = path.basename(absPath) || relPath;
    const prev = this.items.get(key);

    if (toolName === "write") {
      const content = typeof args.content === "string" ? args.content : "";
      const diff = computeUnifiedDiff(relPath, null, content);
      this.items.set(key, {
        key,
        absPath,
        relPath,
        basename,
        displayLabel: basename,
        mark: prev?.mark ?? "N",
        added: diff.added,
        removed: prev?.removed ?? 0,
        netPatch: diff.patch,
        latestPatch: diff.patch,
        editCount: (prev?.editCount ?? 0) + 1,
        lastTurn: turn,
        updatedAt: Date.now(),
        seq: ++this.seqCounter,
        byWorker: prev?.byWorker ?? false,
      });
      return;
    }

    // Reconstruct edit stats from edits[] or oldText/newText
    const rawEdits = Array.isArray(args.edits)
      ? args.edits
      : typeof args.oldText === "string" && typeof args.newText === "string"
        ? [{ oldText: args.oldText, newText: args.newText }]
        : [];

    let added = 0;
    let removed = 0;
    const patches: string[] = [];
    for (const item of rawEdits) {
      if (!item || typeof item !== "object") continue;
      const oldText = typeof (item as { oldText?: unknown }).oldText === "string"
        ? (item as { oldText: string }).oldText
        : "";
      const newText = typeof (item as { newText?: unknown }).newText === "string"
        ? (item as { newText: string }).newText
        : "";
      const d = computeUnifiedDiff(relPath, oldText, newText);
      added += d.added;
      removed += d.removed;
      if (d.patch) patches.push(d.patch);
    }

    const latestPatch = patches.join("\n");
    this.items.set(key, {
      key,
      absPath,
      relPath,
      basename,
      displayLabel: basename,
      mark: prev?.mark ?? "M",
      added: (prev?.added ?? 0) + added,
      removed: (prev?.removed ?? 0) + removed,
      netPatch: prev?.netPatch ? `${prev.netPatch}\n${latestPatch}` : latestPatch,
      latestPatch,
      editCount: (prev?.editCount ?? 0) + 1,
      lastTurn: turn,
      updatedAt: Date.now(),
      seq: ++this.seqCounter,
      byWorker: prev?.byWorker ?? false,
    });
  }

  private recomputeDisplayLabels(): void {
    const counts = new Map<string, number>();
    for (const item of this.items.values()) {
      counts.set(item.basename, (counts.get(item.basename) ?? 0) + 1);
    }
    for (const item of this.items.values()) {
      if ((counts.get(item.basename) ?? 0) > 1) {
        const parent = path.basename(path.dirname(item.relPath));
        item.displayLabel = parent && parent !== "." ? `${parent}/${item.basename}` : item.basename;
      } else {
        item.displayLabel = item.basename;
      }
    }
  }

  totals(): { files: number; added: number; removed: number } {
    let added = 0;
    let removed = 0;
    for (const item of this.items.values()) {
      added += item.added;
      removed += item.removed;
    }
    return { files: this.items.size, added, removed };
  }

  snapshot(): TouchedFileEntry[] {
    return [...this.items.values()].sort((a, b) => {
      if (b.lastTurn !== a.lastTurn) return b.lastTurn - a.lastTurn;
      if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
      return b.seq - a.seq;
    });
  }
}
