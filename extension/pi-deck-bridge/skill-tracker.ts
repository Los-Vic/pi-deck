import path from "node:path";

export type SkillScope = "user" | "project" | "temporary" | "unknown";
export type SkillLoadStatus = "full" | "partial" | "compacted";
export type SkillLoadVia = "read" | "command" | "history";

export interface TelemetrySkillCatalogItem {
  name: string;
  description?: string;
  filePath: string;
  baseDir?: string;
  scope?: SkillScope;
}

export interface TelemetryLoadedSkill {
  name: string;
  status: SkillLoadStatus;
  via: SkillLoadVia;
  filePath: string;
  baseDir?: string;
  scope?: SkillScope;
  description?: string;
  loadedAt: number;
  refsRead?: string[];
}

export interface TelemetrySkillsSnapshot {
  availableCount: number;
  fullCount: number;
  partialCount: number;
  compactedCount: number;
  loaded: TelemetryLoadedSkill[];
  available: TelemetrySkillCatalogItem[];
}

export interface ReadToolEndInput {
  path?: string | null;
  offset?: number | null;
  limit?: number | null;
  resultText?: string | null;
  isError?: boolean;
  cwd?: string;
  now?: number;
}

export interface ReadToolEndResult {
  skillName: string;
  status: SkillLoadStatus;
  isSkillFile: boolean;
}

export interface ResolvedSkillMatch {
  name: string;
  filePath: string;
  baseDir?: string;
}

interface InternalLoadedSkill extends TelemetryLoadedSkill {
  sawStart: boolean;
  sawEnd: boolean;
}

const MAX_AVAILABLE_ITEMS = 64;
const MAX_DESCRIPTION_LEN = 140;
const MAX_REFS_READ = 12;

const VALID_SCOPES = new Set<SkillScope>(["user", "project", "temporary", "unknown"]);
const STATUS_RANK: Record<SkillLoadStatus, number> = {
  full: 0,
  partial: 1,
  compacted: 2,
};

const SLASH_SKILL_RE = /^\s*\/skill:([^\s]+)/;
const XML_SKILL_TAG_RE = /<skill\s+name="([^"]+)"(?:[^>]*\blocation="([^"]+)")?[^>]*>/gi;
const MORE_LINES_RE = /\[\d+\s+more lines in file/i;
const USE_OFFSET_RE = /Use offset=\d+ to continue/i;
const OUTPUT_TRUNCATED_RE = /Output truncated/i;
const SHOWING_LINES_RE = /Showing lines (\d+)-(\d+) of (\d+)/i;

function toSlashPath(raw: string): string {
  const s = raw.trim().replace(/\\/g, "/");
  const msys = /^\/([a-zA-Z])(\/.*)?$/.exec(s);
  if (msys) {
    return `${msys[1]}:${msys[2] || "/"}`;
  }
  return s;
}

function isDrivePath(p: string): boolean {
  return /^[a-zA-Z]:\//.test(p);
}

function trimTrailingSlash(p: string): string {
  if (p === "/" || /^[a-zA-Z]:\/$/.test(p)) return p;
  return p.replace(/\/+$/, "");
}

function resolveToSlashPath(p: string, cwd?: string): string {
  const normP = toSlashPath(p);
  if (!normP) return "";

  let resolved: string;
  if (isDrivePath(normP)) {
    resolved = path.win32.normalize(normP).replace(/\\/g, "/");
  } else if (normP.startsWith("/")) {
    resolved = path.posix.normalize(normP);
  } else if (cwd && cwd.trim()) {
    const normCwd = toSlashPath(cwd);
    if (isDrivePath(normCwd)) {
      resolved = path.win32.resolve(normCwd, normP).replace(/\\/g, "/");
    } else {
      resolved = path.posix.resolve(normCwd, normP);
    }
  } else {
    resolved = path.posix.normalize(normP);
  }
  return trimTrailingSlash(resolved);
}

export function normalizeSkillPath(p: string, cwd?: string): string {
  if (typeof p !== "string") return "";
  const resolved = resolveToSlashPath(p, cwd);
  if (!resolved) return "";
  if (process.platform === "win32" || isDrivePath(resolved)) {
    return resolved.toLowerCase();
  }
  return resolved;
}

function dirnameSlash(p: string): string {
  const s = toSlashPath(p);
  if (!s) return "";
  const idx = s.lastIndexOf("/");
  if (idx <= 0) return idx === 0 ? "/" : "";
  if (idx === 2 && /^[a-zA-Z]:/.test(s)) return s.slice(0, 3);
  return s.slice(0, idx);
}

export function canonicalSkillName(raw: string): string {
  let name = raw.trim();
  if (name.toLowerCase().startsWith("skill:")) {
    name = name.slice(6);
  }
  name = name.replace(/:\d+$/, "").trim();
  return name;
}

export function deriveSkillNameFromPath(rawPath: string): string | null {
  const s = trimTrailingSlash(toSlashPath(rawPath));
  if (!s) return null;
  const parts = s.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const last = parts[parts.length - 1]!;
  if (last.toLowerCase() !== "skill.md") return null;
  const parent = parts[parts.length - 2]!;
  return parent && !parent.endsWith(":") ? parent : null;
}

export function detectReadTruncated(resultText: string | null | undefined): boolean {
  if (typeof resultText !== "string" || !resultText) return false;
  if (MORE_LINES_RE.test(resultText)) return true;
  if (USE_OFFSET_RE.test(resultText)) return true;
  if (OUTPUT_TRUNCATED_RE.test(resultText)) return true;
  const m = SHOWING_LINES_RE.exec(resultText);
  if (m) {
    const endLine = Number(m[2]);
    const totalLines = Number(m[3]);
    if (Number.isFinite(endLine) && Number.isFinite(totalLines) && endLine < totalLines) {
      return true;
    }
  }
  return false;
}

function normalizeScope(raw: unknown): SkillScope | undefined {
  if (typeof raw === "string" && VALID_SCOPES.has(raw as SkillScope)) {
    return raw as SkillScope;
  }
  return undefined;
}

function trimDescription(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  return clean.length > MAX_DESCRIPTION_LEN
    ? `${clean.slice(0, MAX_DESCRIPTION_LEN - 1)}…`
    : clean;
}

function extractContentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => {
      if (typeof block === "string") return block;
      if (block && typeof block === "object" && (block as { type?: unknown }).type === "text") {
        const t = (block as { text?: unknown }).text;
        return typeof t === "string" ? t : "";
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function extractEntryTimestamp(entry: Record<string, unknown>, msg?: Record<string, unknown>): number {
  if (msg && typeof msg.timestamp === "number" && Number.isFinite(msg.timestamp)) {
    return msg.timestamp;
  }
  if (typeof entry.timestamp === "number" && Number.isFinite(entry.timestamp)) {
    return entry.timestamp;
  }
  if (typeof entry.timestamp === "string") {
    const parsed = Date.parse(entry.timestamp);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

export class SkillTracker {
  private readonly catalog = new Map<string, TelemetrySkillCatalogItem>();
  private readonly pathIndex = new Map<string, string>();
  private readonly loaded = new Map<string, InternalLoadedSkill>();

  private rebuildPathIndex(): void {
    this.pathIndex.clear();
    for (const item of this.catalog.values()) {
      const normFile = normalizeSkillPath(item.filePath);
      if (normFile) {
        this.pathIndex.set(normFile, item.name);
      }
      if (item.baseDir) {
        const normSkillMd = normalizeSkillPath(`${item.baseDir}/SKILL.md`);
        if (normSkillMd && !this.pathIndex.has(normSkillMd)) {
          this.pathIndex.set(normSkillMd, item.name);
        }
      }
    }
  }

  private upsertCatalogItem(item: TelemetrySkillCatalogItem): void {
    const name = canonicalSkillName(item.name);
    if (!name) return;
    const prev = this.catalog.get(name);
    const filePath = item.filePath || prev?.filePath || "";
    const baseDir = item.baseDir || (filePath ? dirnameSlash(filePath) : prev?.baseDir);
    const description = item.description ?? prev?.description;
    const scope = item.scope ?? prev?.scope;
    this.catalog.set(name, {
      name,
      filePath,
      ...(baseDir ? { baseDir } : {}),
      ...(description ? { description } : {}),
      ...(scope ? { scope } : {}),
    });
  }

  syncCatalogFromCommands(commands: unknown): void {
    if (!Array.isArray(commands)) return;
    let changed = false;
    for (const raw of commands) {
      if (!raw || typeof raw !== "object") continue;
      const c = raw as {
        name?: unknown;
        description?: unknown;
        source?: unknown;
        sourceInfo?: { path?: unknown; baseDir?: unknown; scope?: unknown };
      };
      if (c.source !== "skill" || typeof c.name !== "string") continue;
      const name = canonicalSkillName(c.name);
      if (!name) continue;
      const filePath = typeof c.sourceInfo?.path === "string" ? c.sourceInfo.path.trim() : "";
      const rawBase = typeof c.sourceInfo?.baseDir === "string" ? c.sourceInfo.baseDir.trim() : "";
      const baseDir = rawBase || (filePath ? dirnameSlash(filePath) : undefined);
      const description = trimDescription(c.description);
      const scope = normalizeScope(c.sourceInfo?.scope);
      this.upsertCatalogItem({ name, filePath, baseDir, description, scope });
      changed = true;
    }
    if (changed) {
      this.rebuildPathIndex();
    }
  }

  syncCatalogFromSystemPrompt(skills: unknown): void {
    if (!Array.isArray(skills)) return;
    let changed = false;
    for (const raw of skills) {
      if (!raw || typeof raw !== "object") continue;
      const s = raw as {
        name?: unknown;
        description?: unknown;
        filePath?: unknown;
        path?: unknown;
        baseDir?: unknown;
        scope?: unknown;
      };
      const filePath =
        typeof s.filePath === "string" && s.filePath.trim()
          ? s.filePath.trim()
          : typeof s.path === "string" && s.path.trim()
            ? s.path.trim()
            : "";
      const rawName = typeof s.name === "string" ? s.name : "";
      const name = canonicalSkillName(rawName) || (filePath ? deriveSkillNameFromPath(filePath) ?? "" : "");
      if (!name) continue;
      const rawBase = typeof s.baseDir === "string" ? s.baseDir.trim() : "";
      const baseDir = rawBase || (filePath ? dirnameSlash(filePath) : undefined);
      const description = trimDescription(s.description);
      const scope = normalizeScope(s.scope);
      this.upsertCatalogItem({ name, filePath, baseDir, description, scope });
      changed = true;
    }
    if (changed) {
      this.rebuildPathIndex();
    }
  }

  private findCatalogNameByPath(rawPath: string, cwd?: string): string | null {
    const norm = normalizeSkillPath(rawPath, cwd);
    if (!norm) return null;
    const direct = this.pathIndex.get(norm);
    if (direct) return direct;
    for (const item of this.catalog.values()) {
      const f = normalizeSkillPath(item.filePath);
      if (f && f === norm) return item.name;
      if (item.baseDir) {
        const md = normalizeSkillPath(`${item.baseDir}/SKILL.md`);
        if (md && md === norm) return item.name;
      }
    }
    return null;
  }

  resolveSkillForReadPath(rawPath: string, cwd?: string): ResolvedSkillMatch | null {
    if (typeof rawPath !== "string" || !rawPath.trim()) return null;
    const catName = this.findCatalogNameByPath(rawPath, cwd);
    if (catName) {
      const item = this.catalog.get(catName);
      if (item) {
        return {
          name: item.name,
          filePath: item.filePath || resolveToSlashPath(rawPath, cwd),
          ...(item.baseDir ? { baseDir: item.baseDir } : {}),
        };
      }
    }
    const derived = deriveSkillNameFromPath(rawPath);
    if (!derived) return null;
    const filePath = resolveToSlashPath(rawPath, cwd);
    const baseDir = dirnameSlash(filePath);
    return {
      name: derived,
      filePath,
      ...(baseDir ? { baseDir } : {}),
    };
  }

  private markLoadedFull(
    rawName: string,
    via: SkillLoadVia,
    now: number,
    location?: string,
  ): boolean {
    const name = canonicalSkillName(rawName);
    if (!name) return false;
    const cat = this.catalog.get(name);
    const prev = this.loaded.get(name);
    const filePath = cat?.filePath || location || prev?.filePath || "";
    const baseDir = cat?.baseDir || (filePath ? dirnameSlash(filePath) : prev?.baseDir);
    const scope = cat?.scope ?? prev?.scope;
    const description = cat?.description ?? prev?.description;

    const changed = !prev || prev.status !== "full" || prev.via !== via || !prev.sawStart || !prev.sawEnd;
    this.loaded.set(name, {
      name,
      status: "full",
      via,
      filePath,
      ...(baseDir ? { baseDir } : {}),
      ...(scope ? { scope } : {}),
      ...(description ? { description } : {}),
      loadedAt: now,
      ...(prev?.refsRead && prev.refsRead.length > 0 ? { refsRead: [...prev.refsRead] } : {}),
      sawStart: true,
      sawEnd: true,
    });
    return changed;
  }

  recordSlashInput(text: string, now = Date.now()): boolean {
    if (typeof text !== "string" || !text) return false;
    const m = SLASH_SKILL_RE.exec(text);
    if (!m || !m[1]) return false;
    return this.markLoadedFull(m[1], "command", now);
  }

  recordMessageContent(content: unknown, now = Date.now()): boolean {
    const text = extractContentText(content);
    if (!text) return false;
    let changed = false;
    XML_SKILL_TAG_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = XML_SKILL_TAG_RE.exec(text)) !== null) {
      const name = m[1];
      const location = m[2];
      if (name) {
        if (this.markLoadedFull(name, "command", now, location)) {
          changed = true;
        }
      }
    }
    return changed;
  }

  recordReadToolEnd(input: ReadToolEndInput): ReadToolEndResult | null {
    if (input.isError) return null;
    const rawPath = typeof input.path === "string" ? input.path.trim() : "";
    if (!rawPath) return null;

    const now = typeof input.now === "number" && Number.isFinite(input.now) ? input.now : Date.now();
    const skillMatch = this.resolveSkillForReadPath(rawPath, input.cwd);

    if (skillMatch) {
      const name = skillMatch.name;
      const cat = this.catalog.get(name);
      const prev = this.loaded.get(name);
      const offset = typeof input.offset === "number" && Number.isFinite(input.offset) ? input.offset : 0;
      const isStart = !offset || offset <= 1;
      const truncated = detectReadTruncated(input.resultText);
      const isEnd = !truncated;

      const sawStart = (prev?.sawStart ?? false) || isStart;
      const sawEnd = (prev?.sawEnd ?? false) || isEnd;

      let status: SkillLoadStatus;
      if (prev && prev.status === "full") {
        status = "full";
      } else if (!truncated && (sawStart || isStart)) {
        status = "full";
      } else if (sawStart && sawEnd) {
        status = "full";
      } else {
        status = "partial";
      }

      const filePath = cat?.filePath || skillMatch.filePath || prev?.filePath || rawPath;
      const baseDir = cat?.baseDir || skillMatch.baseDir || (filePath ? dirnameSlash(filePath) : prev?.baseDir);
      const scope = cat?.scope ?? prev?.scope;
      const description = cat?.description ?? prev?.description;

      this.loaded.set(name, {
        name,
        status,
        via: prev?.via === "command" ? "command" : "read",
        filePath,
        ...(baseDir ? { baseDir } : {}),
        ...(scope ? { scope } : {}),
        ...(description ? { description } : {}),
        loadedAt: now,
        ...(prev?.refsRead && prev.refsRead.length > 0 ? { refsRead: [...prev.refsRead] } : {}),
        sawStart,
        sawEnd,
      });

      return { skillName: name, status, isSkillFile: true };
    }

    // Supporting references check: strictly inside a loaded catalog skill's baseDir
    const resolvedSlash = resolveToSlashPath(rawPath, input.cwd);
    const normResolved = normalizeSkillPath(rawPath, input.cwd);
    if (!normResolved) return null;

    let bestSkill: TelemetrySkillCatalogItem | null = null;
    let bestNormBase = "";
    for (const item of this.catalog.values()) {
      if (!item.baseDir) continue;
      if (!this.loaded.has(item.name)) continue;
      const normBase = normalizeSkillPath(item.baseDir);
      if (!normBase) continue;
      const prefix = normBase.endsWith("/") ? normBase : `${normBase}/`;
      if (normResolved.startsWith(prefix) && normBase.length > bestNormBase.length) {
        bestSkill = item;
        bestNormBase = normBase;
      }
    }

    if (!bestSkill) return null;
    const entry = this.loaded.get(bestSkill.name)!;
    const prefixLen = bestNormBase.endsWith("/") ? bestNormBase.length : bestNormBase.length + 1;
    const rel = resolvedSlash.slice(prefixLen);
    if (!rel) return null;

    const refs = entry.refsRead ? [...entry.refsRead] : [];
    const relCmp = process.platform === "win32" || isDrivePath(resolvedSlash) ? rel.toLowerCase() : rel;
    const exists = refs.some((r) =>
      process.platform === "win32" || isDrivePath(resolvedSlash) ? r.toLowerCase() === relCmp : r === relCmp,
    );
    if (!exists && refs.length < MAX_REFS_READ) {
      refs.push(rel);
      entry.refsRead = refs;
      return { skillName: bestSkill.name, status: entry.status, isSkillFile: false };
    }
    return null;
  }

  markCompacted(): boolean {
    let changed = false;
    for (const entry of this.loaded.values()) {
      if (entry.status === "full" || entry.status === "partial") {
        entry.status = "compacted";
        entry.sawStart = false;
        entry.sawEnd = false;
        changed = true;
      }
    }
    return changed;
  }

  clearLoaded(): void {
    this.loaded.clear();
  }

  rebuildFromBranch(entries: unknown, cwd?: string): void {
    this.loaded.clear();
    if (!Array.isArray(entries)) return;

    const readArgsByCallId = new Map<string, { path?: string; offset?: number; limit?: number }>();

    for (const raw of entries) {
      if (!raw || typeof raw !== "object") continue;
      const entry = raw as Record<string, unknown>;

      if (entry.type === "compaction") {
        this.markCompacted();
        continue;
      }

      if (entry.type !== "message" || !entry.message || typeof entry.message !== "object") {
        continue;
      }
      const msg = entry.message as Record<string, unknown>;
      const role = msg.role;
      const ts = extractEntryTimestamp(entry, msg);

      if (role === "user") {
        this.recordMessageContent(msg.content, ts);
        continue;
      }

      if (role === "assistant" && Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (!block || typeof block !== "object") continue;
          const b = block as Record<string, unknown>;
          if ((b.type === "toolCall" || b.type === "tool_use") && b.name === "read") {
            const id = typeof b.id === "string" ? b.id : "";
            const args =
              b.arguments && typeof b.arguments === "object"
                ? (b.arguments as Record<string, unknown>)
                : b.input && typeof b.input === "object"
                  ? (b.input as Record<string, unknown>)
                  : b.args && typeof b.args === "object"
                    ? (b.args as Record<string, unknown>)
                    : null;
            if (id && args) {
              const p =
                typeof args.path === "string"
                  ? args.path
                  : typeof args.file_path === "string"
                    ? args.file_path
                    : undefined;
              const offset = typeof args.offset === "number" && Number.isFinite(args.offset) ? args.offset : undefined;
              const limit = typeof args.limit === "number" && Number.isFinite(args.limit) ? args.limit : undefined;
              readArgsByCallId.set(id, { path: p, offset, limit });
            }
          }
        }
        continue;
      }

      if (role === "toolResult" && msg.toolName === "read") {
        const callId = typeof msg.toolCallId === "string" ? msg.toolCallId : "";
        const args = callId ? readArgsByCallId.get(callId) : undefined;
        if (args?.path) {
          const resultText = extractContentText(msg.content);
          this.recordReadToolEnd({
            path: args.path,
            offset: args.offset,
            limit: args.limit,
            resultText,
            isError: msg.isError === true,
            cwd,
            now: ts,
          });
        }
      }
    }
  }

  getLoadedStatus(name: string): SkillLoadStatus | null {
    const entry = this.loaded.get(canonicalSkillName(name));
    return entry ? entry.status : null;
  }

  snapshot(): TelemetrySkillsSnapshot {
    let fullCount = 0;
    let partialCount = 0;
    let compactedCount = 0;

    const loadedList: TelemetryLoadedSkill[] = [];
    for (const entry of this.loaded.values()) {
      if (entry.status === "full") fullCount += 1;
      else if (entry.status === "partial") partialCount += 1;
      else compactedCount += 1;

      loadedList.push({
        name: entry.name,
        status: entry.status,
        via: entry.via,
        filePath: entry.filePath,
        ...(entry.baseDir ? { baseDir: entry.baseDir } : {}),
        ...(entry.scope ? { scope: entry.scope } : {}),
        ...(entry.description ? { description: entry.description } : {}),
        loadedAt: entry.loadedAt,
        ...(entry.refsRead && entry.refsRead.length > 0 ? { refsRead: [...entry.refsRead] } : {}),
      });
    }

    loadedList.sort((a, b) => {
      const rankDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
      if (rankDiff !== 0) return rankDiff;
      return b.loadedAt - a.loadedAt;
    });

    const available = [...this.catalog.values()]
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
      .slice(0, MAX_AVAILABLE_ITEMS)
      .map((item) => ({
        name: item.name,
        filePath: item.filePath,
        ...(item.baseDir ? { baseDir: item.baseDir } : {}),
        ...(item.scope ? { scope: item.scope } : {}),
        ...(item.description ? { description: trimDescription(item.description) } : {}),
      }));

    return {
      availableCount: this.catalog.size,
      fullCount,
      partialCount,
      compactedCount,
      loaded: loadedList,
      available,
    };
  }
}
