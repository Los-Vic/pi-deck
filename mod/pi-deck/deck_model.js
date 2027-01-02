// Pure logic module for the Herdr pi-deck mod (zero Herdr/GPUI dependencies).

const KNOWN_ROLE_RE = /\b(scout|implementer|impl|reviewer|review)\b/i;
const HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)/;
const WIDE_GLYPH_RE =
  /[\p{Ideographic}\p{Emoji_Presentation}\p{Extended_Pictographic}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/gu;

export const BOOT_PROGRAM_GRACE_MS = 15_000;
export const EXITED_TELEMETRY_GRACE_MS = 3_000;

export function safeTerminalFileId(id) {
  return String(id ?? "").replace(/[^a-zA-Z0-9._-]/g, "_");
}

export function isInprocWorker(w) {
  return Boolean(
    w && (w.runtime === "inproc" || (typeof w.address === "string" && w.address.startsWith("inproc:"))),
  );
}

export function isLiveTerminal(term) {
  if (!term || !term.address) return false;
  if (term.state === undefined || term.state === null) return true;
  return term.state === "live";
}

function hasRoleArgv(term) {
  const argv = term?.argv;
  if (!Array.isArray(argv)) return false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") break;
    if (arg === "--role") return true;
    if (typeof arg === "string" && arg.startsWith("--role=")) return true;
  }
  return false;
}

export function buildPiAgentAddrSet(agents = []) {
  const set = new Set();
  if (!Array.isArray(agents)) return set;
  for (const a of agents) {
    if (!a?.address) continue;
    if (a.app === "pi" || (!a.app && a.program?.key === "pi")) {
      set.add(a.address);
    }
  }
  return set;
}

export function hasActivePiSignal(term, pane = null, piAgentAddrSet = null) {
  const addr = term?.address || pane?.terminal || null;
  if (addr && piAgentAddrSet instanceof Set && piAgentAddrSet.has(addr)) {
    return true;
  }
  const termReportApp =
    term?.report && typeof term.report === "object" ? term.report.app : null;
  const termStatusApp =
    term?.status && typeof term.status === "object" ? term.status.app : null;
  if (termReportApp === "pi" || termStatusApp === "pi") {
    return true;
  }

  // Herdr keeps `pane.app === "pi"` from static launch argv (`pwsh -NoExit -Command "& 'pi'"`)
  // even after Pi exits. Once an OSC 7501 session has reported (`term.reported === true`) and
  // its live status/report cleared to `null`, there is no active Pi signal.
  const statusCleared =
    term?.status == null &&
    (pane == null || pane?.status == null) &&
    termReportApp == null;
  if (statusCleared && term?.reported === true) {
    return false;
  }

  if (term?.app === "pi") {
    return true;
  }
  if (pane?.app === "pi") {
    const hasExplicitNullStatus = term?.status === null || pane?.status === null;
    if (!hasExplicitNullStatus) {
      return true;
    }
  }

  const hasNonPiApp =
    (typeof term?.app === "string" && term.app && term.app !== "pi") ||
    (typeof termReportApp === "string" && termReportApp && termReportApp !== "pi") ||
    (typeof termStatusApp === "string" && termStatusApp && termStatusApp !== "pi") ||
    (typeof pane?.app === "string" && pane.app && pane.app !== "pi");
  if (hasNonPiApp) return false;

  const hasPiProgram = term?.program?.key === "pi" || pane?.program?.key === "pi";
  if (hasPiProgram && (term?.status != null || pane?.status != null)) {
    return true;
  }
  return false;
}

export function hasAgentExitedInTerminal(term, pane = null, piAgentAddrSet = null) {
  if (!term) return false;
  if (hasActivePiSignal(term, pane, piAgentAddrSet)) return false;

  const termReportApp =
    term?.report && typeof term.report === "object" ? term.report.app : null;
  const termStatusApp =
    term?.status && typeof term.status === "object" ? term.status.app : null;
  const hasNonPiApp =
    (typeof term?.app === "string" && term.app && term.app !== "pi") ||
    (typeof termReportApp === "string" && termReportApp && termReportApp !== "pi") ||
    (typeof termStatusApp === "string" && termStatusApp && termStatusApp !== "pi") ||
    (typeof pane?.app === "string" && pane.app && pane.app !== "pi");
  if (hasNonPiApp) return true;

  // Herdr sets `term.reported = true` once an OSC 7501 agent reports status,
  // and resets `status` and `report` to `null` when that agent exits back to the shell.
  if (
    term.reported === true &&
    term.status == null &&
    termReportApp == null &&
    (pane == null || pane.status == null)
  ) {
    return true;
  }
  return false;
}

export function isPiLike(term, pane = null, piAgentAddrSet = null, now = Date.now()) {
  if (hasActivePiSignal(term, pane, piAgentAddrSet)) return true;
  if (hasAgentExitedInTerminal(term, pane, piAgentAddrSet)) return false;

  const hasPiProgram = term?.program?.key === "pi" || pane?.program?.key === "pi";
  if (!hasPiProgram) return false;

  // Terminals launched via Herdr's `+ -> Pi` (`pwsh -NoExit -Command "& 'pi'"`) keep
  // `program.key === "pi"` from `argv`. Before any agent reports (`reported === false`
  // and `status === null`), allow a bounded startup window for Pi to boot.
  const hasExplicitNullStatus = term?.status === null || pane?.status === null;
  if (hasExplicitNullStatus) {
    const startMs = Math.max(
      Number(term?.program_started_ms) || 0,
      Number(term?.created_ms) || 0,
    );
    if (startMs > 0 && now - startMs >= BOOT_PROGRAM_GRACE_MS) {
      return false;
    }
  }
  return true;
}

export function isValidTelemetrySnapshot(
  parsed,
  term = null,
  pane = null,
  piAgentAddrSet = null,
  now = Date.now(),
) {
  if (!parsed || typeof parsed !== "object" || parsed.version !== 1) return false;
  if (parsed.exited === true) return false;
  if (parsed.oscStatus === true && hasAgentExitedInTerminal(term, pane, piAgentAddrSet)) {
    const ageMs =
      typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt)
        ? Math.max(0, now - parsed.updatedAt)
        : Infinity;
    if (ageMs >= EXITED_TELEMETRY_GRACE_MS) {
      return false;
    }
  }
  return true;
}

export function shouldRetainCachedTelemetryOnMiss({
  term = null,
  pane = null,
  piAgentAddrSet = null,
  missCount = 1,
  maxMisses = 4,
} = {}) {
  if (!term || !isLiveTerminal(term)) return false;
  if (hasAgentExitedInTerminal(term, pane, piAgentAddrSet)) return false;
  const safeMax = Math.max(1, Math.floor(Number(maxMisses) || 4));
  const budget = hasActivePiSignal(term, pane, piAgentAddrSet)
    ? safeMax
    : Math.min(2, safeMax);
  return missCount <= budget;
}

export function isSubagentTerminal(
  term,
  pane,
  termByAddr = null,
  paneByTerm = null,
  piAgentAddrSet = null,
  now = Date.now(),
) {
  if (!term) return false;
  if (hasRoleArgv(term)) return true;

  const parentAddr = typeof term.parent === "string" && term.parent.trim() ? term.parent.trim() : null;
  if (parentAddr) {
    if (termByAddr) {
      const parentTerm = termByAddr.get(parentAddr);
      const parentPane = paneByTerm ? paneByTerm.get(parentAddr) : null;
      if (
        parentTerm &&
        isLiveTerminal(parentTerm) &&
        isPiLike(parentTerm, parentPane, piAgentAddrSet, now)
      ) {
        return true;
      }
      if (pane?.name && KNOWN_ROLE_RE.test(pane.name) && parentTerm && isLiveTerminal(parentTerm)) {
        return true;
      }
    } else {
      return true;
    }
  }
  return false;
}

function isMainPiCandidate(
  addr,
  termByAddr,
  paneByTerm,
  telemetryMap,
  piAgentAddrSet = null,
  now = Date.now(),
) {
  const term = termByAddr.get(addr);
  if (!term || !isLiveTerminal(term)) return false;
  const pane = paneByTerm.get(addr) ?? null;
  const tel = telemetryMap ? telemetryMap[addr] : null;
  if (tel) {
    if (tel.isSubagent === true) return false;
    if (tel.isSubagent === false) return true;
  }
  if (!isPiLike(term, pane, piAgentAddrSet, now)) return false;
  if (isSubagentTerminal(term, pane, termByAddr, paneByTerm, piAgentAddrSet, now)) return false;
  return true;
}

function normalizeTermStatus(raw) {
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object" && typeof raw.state === "string") return raw.state;
  return "idle";
}

function buildOrchestratorList(
  spacesList,
  panesList,
  termByAddr,
  paneByTerm,
  telemetryMap,
  piAgentAddrSet = null,
  now = Date.now(),
) {
  const activeSpace = spacesList.find((s) => s.active) ?? null;
  const spaceByTab = new Map();
  const tabById = new Map();
  for (const s of spacesList) {
    for (const tab of s.tabs ?? []) {
      spaceByTab.set(tab.id, s);
      tabById.set(tab.id, tab);
    }
  }

  const seen = new Set();
  const list = [];

  for (const [addr, term] of termByAddr.entries()) {
    if (!isMainPiCandidate(addr, termByAddr, paneByTerm, telemetryMap, piAgentAddrSet, now)) {
      continue;
    }
    seen.add(addr);
    const pane = paneByTerm.get(addr) ?? null;
    const space = pane ? spaceByTab.get(pane.tab) ?? null : null;
    const tab = pane ? tabById.get(pane.tab) ?? null : null;
    const tel = telemetryMap ? telemetryMap[addr] : null;
    list.push({
      address: addr,
      name: term.name || pane?.name || tel?.sessionName || addr,
      spaceId: space?.id ?? null,
      spaceName: space?.name ?? "",
      tabId: tab?.id ?? null,
      tabName: tab?.name ?? "",
      status: tel?.status || normalizeTermStatus(term.status),
      inActiveSpace: Boolean(activeSpace && space && space.id === activeSpace.id),
      cwd: tel?.cwd || pane?.cwd || term.cwd || "",
    });
  }

  // Sort: active space first, then working before idle, then address order
  list.sort((a, b) => {
    if (a.inActiveSpace !== b.inActiveSpace) return a.inActiveSpace ? -1 : 1;
    if (a.status === "working" && b.status !== "working") return -1;
    if (b.status === "working" && a.status !== "working") return 1;
    return a.address.localeCompare(b.address);
  });

  return list;
}

export function resolveTargetOrchestrator({
  spaces = [],
  panes = [],
  focused = null,
  terminals = [],
  agents = [],
  pinnedId = null,
  telemetryMap = {},
  now = Date.now(),
} = {}) {
  const spacesList = Array.isArray(spaces) ? spaces : [];
  const panesList = Array.isArray(panes) ? panes : [];
  const termsList = Array.isArray(terminals) ? terminals : [];
  const piAgentAddrSet = buildPiAgentAddrSet(agents);

  const termByAddr = new Map();
  for (const t of termsList) {
    if (t && t.address) termByAddr.set(t.address, t);
  }
  const paneByTerm = new Map();
  for (const p of panesList) {
    if (p && p.terminal) paneByTerm.set(p.terminal, p);
  }

  const orchestrators = buildOrchestratorList(
    spacesList,
    panesList,
    termByAddr,
    paneByTerm,
    telemetryMap,
    piAgentAddrSet,
    now,
  );

  // 1. Honor pinned terminal if it is still a live main Pi candidate
  if (
    pinnedId &&
    isMainPiCandidate(pinnedId, termByAddr, paneByTerm, telemetryMap, piAgentAddrSet, now)
  ) {
    return { targetId: pinnedId, pinned: true, orchestrators };
  }

  // 2. Walk up from focused terminal (or focused pane's terminal) along parent chain (max 8 hops)
  const focusedPane = focused?.pane
    ? panesList.find((p) => p.pane === focused.pane) ?? null
    : null;
  const focusAddr = focused?.terminal || focusedPane?.terminal || null;

  if (focusAddr && termByAddr.has(focusAddr)) {
    const visited = new Set();
    let cur = focusAddr;
    let topmostMainPi = null;
    for (let depth = 0; depth < 8 && cur && !visited.has(cur); depth++) {
      visited.add(cur);
      const term = termByAddr.get(cur);
      if (!term) break;
      if (isMainPiCandidate(cur, termByAddr, paneByTerm, telemetryMap, piAgentAddrSet, now)) {
        topmostMainPi = cur;
      }
      const parentAddr = typeof term.parent === "string" && term.parent.trim()
        ? term.parent.trim()
        : null;
      if (!parentAddr) break;
      cur = parentAddr;
    }
    if (topmostMainPi) {
      return { targetId: topmostMainPi, pinned: false, orchestrators };
    }
  }

  // 3. Fallback: main Pi in active tab
  const activeSpace = spacesList.find((s) => s.active) ?? null;
  const activeTab = (activeSpace?.tabs ?? []).find((t) => t.active) ?? null;
  if (activeTab) {
    for (const p of panesList) {
      if (p.tab === activeTab.id && p.terminal) {
        if (
          isMainPiCandidate(p.terminal, termByAddr, paneByTerm, telemetryMap, piAgentAddrSet, now)
        ) {
          return { targetId: p.terminal, pinned: false, orchestrators };
        }
      }
    }
  }

  // 4. Fallback: main Pi in active space
  if (activeSpace) {
    const tabIds = new Set((activeSpace.tabs ?? []).map((t) => t.id));
    for (const p of panesList) {
      if (tabIds.has(p.tab) && p.terminal) {
        if (
          isMainPiCandidate(p.terminal, termByAddr, paneByTerm, telemetryMap, piAgentAddrSet, now)
        ) {
          return { targetId: p.terminal, pinned: false, orchestrators };
        }
      }
    }
  }

  return { targetId: null, pinned: false, orchestrators };
}

function mapLiveStatusToWorkerStatus(liveStatus, currentStatus) {
  if (liveStatus === "working") return "working";
  if (liveStatus === "blocked") return "blocked";
  if (liveStatus === "error") return "error";
  if (liveStatus === "done" && (currentStatus === "working" || currentStatus === "blocked")) {
    return "completed";
  }
  return currentStatus;
}

function isActiveWorkerStatus(status) {
  return status === "working" || status === "blocked";
}

function shouldReplaceWorkerOwner(candidate, candidateIdx, current, currentIdx) {
  const candActive = isActiveWorkerStatus(candidate?.status);
  const currActive = isActiveWorkerStatus(current?.status);
  if (candActive !== currActive) return candActive;

  const candStart =
    typeof candidate?.startedAt === "number" && Number.isFinite(candidate.startedAt)
      ? candidate.startedAt
      : -Infinity;
  const currStart =
    typeof current?.startedAt === "number" && Number.isFinite(current.startedAt)
      ? current.startedAt
      : -Infinity;
  if (candStart !== currStart) return candStart > currStart;

  const candFin =
    typeof candidate?.finishedAt === "number" && Number.isFinite(candidate.finishedAt)
      ? candidate.finishedAt
      : candidate?.finishedAt == null
        ? Infinity
        : -Infinity;
  const currFin =
    typeof current?.finishedAt === "number" && Number.isFinite(current.finishedAt)
      ? current.finishedAt
      : current?.finishedAt == null
        ? Infinity
        : -Infinity;
  if (candFin !== currFin) return candFin > currFin;

  return candidateIdx < currentIdx;
}

export function mergeWorkersWithLive({
  telemetry = null,
  orchestratorId = null,
  terminals = [],
  panes = [],
  subTelemetryMap = {},
} = {}) {
  const termsList = Array.isArray(terminals) ? terminals : [];
  const panesList = Array.isArray(panes) ? panes : [];

  const termByAddr = new Map();
  for (const t of termsList) {
    if (t && t.address) termByAddr.set(t.address, t);
  }
  const paneAddrSet = new Set();
  for (const p of panesList) {
    if (p && p.terminal) paneAddrSet.add(p.terminal);
  }

  const knownAddrs = new Set();
  const baseWorkers = Array.isArray(telemetry?.workers) ? telemetry.workers : [];
  const ownerIndexByAddr = new Map();
  baseWorkers.forEach((w, idx) => {
    const addr = typeof w?.address === "string" && w.address ? w.address : null;
    if (!addr) return;
    if (!ownerIndexByAddr.has(addr)) {
      ownerIndexByAddr.set(addr, idx);
      return;
    }
    const curIdx = ownerIndexByAddr.get(addr);
    if (shouldReplaceWorkerOwner(w, idx, baseWorkers[curIdx], curIdx)) {
      ownerIndexByAddr.set(addr, idx);
    }
  });

  const merged = baseWorkers.map((w, idx) => {
    const addr = typeof w.address === "string" && w.address ? w.address : null;
    if (isInprocWorker(w)) {
      const status = w.status || "completed";
      const isLive = status === "working" || status === "blocked";
      const u = w.usage && typeof w.usage === "object" ? w.usage : null;
      const subContextPercent =
        typeof u?.contextPercent === "number" && Number.isFinite(u.contextPercent)
          ? u.contextPercent
          : null;
      const subContextTokens =
        typeof u?.contextTokens === "number" && Number.isFinite(u.contextTokens)
          ? u.contextTokens
          : null;
      const subContextWindow =
        typeof u?.contextWindow === "number" && Number.isFinite(u.contextWindow)
          ? u.contextWindow
          : null;
      const subCost =
        typeof u?.cost === "number" && Number.isFinite(u.cost) && u.cost >= 0 ? u.cost : null;
      const modFiles = Array.isArray(w.modifiedFiles)
        ? w.modifiedFiles.filter((f) => typeof f === "string" && f.trim())
        : [];
      const modCount =
        typeof w.modifiedFilesCount === "number" && Number.isFinite(w.modifiedFilesCount)
          ? Math.max(modFiles.length, w.modifiedFilesCount)
          : modFiles.length;
      const modelParts =
        typeof w.model === "string" && w.model.includes("/")
          ? w.model.split("/").slice(1).join("/").split(":")
          : [];
      const parsedModelId = modelParts[0] || null;
      const parsedThinking = modelParts[1] || null;
      const phaseHistory = Array.isArray(w.phaseHistory)
        ? w.phaseHistory
        : Array.isArray(w.cockpit?.phaseHistory)
          ? w.cockpit.phaseHistory
          : null;
      const mergedCockpit = w.cockpit
        ? {
            ...w.cockpit,
            ...(phaseHistory ? { phaseHistory } : {}),
            ...(typeof u?.tokPerSec === "number" && Number.isFinite(u.tokPerSec) && !w.cockpit.tokPerSec
              ? { tokPerSec: u.tokPerSec, tokPerSecLive: isLive }
              : {}),
          }
        : phaseHistory
          ? { phase: isLive ? "thinking" : "idle", activeTool: null, phaseHistory }
          : null;

      return {
        ...w,
        runtime: "inproc",
        status,
        isLive,
        livePane: false,
        liveStatus: isLive ? status : null,
        turn: w.turn ?? 0,
        subTurns: typeof w.turn === "number" ? w.turn : null,
        subContextPercent,
        subContextTokens,
        subContextWindow,
        ...(subCost !== null ? { subCost } : {}),
        ...(modCount > 0
          ? {
              subTouchedTotals: { files: modCount, added: 0, removed: 0 },
              ...(modFiles.length > 0 ? { modifiedFiles: modFiles } : {}),
            }
          : {}),
        subModel: parsedModelId,
        subThinking: parsedThinking,
        subStatus: isLive ? status : null,
        ...(w.isolation ? { isolation: w.isolation } : {}),
        ...(w.dagState ? { dagState: w.dagState } : {}),
        ...(phaseHistory ? { phaseHistory } : {}),
        ...(mergedCockpit ? { cockpit: mergedCockpit } : {}),
        taskFullResolved: w.taskFullResolved || w.taskFull || "",
        hasReport: Boolean(w.hasReport || (typeof w.reportText === "string" && w.reportText.trim())),
        hasTaskFull: Boolean(
          w.hasTaskFull ||
            (typeof w.taskFullResolved === "string" && w.taskFullResolved.trim()) ||
            (typeof w.taskFull === "string" && w.taskFull.trim()),
        ),
      };
    }
    if (addr) knownAddrs.add(addr);
    const liveTerm = addr ? termByAddr.get(addr) ?? null : null;
    const isTermLive = Boolean(liveTerm && isLiveTerminal(liveTerm));
    const isOwner = Boolean(addr && ownerIndexByAddr.get(addr) === idx);
    const isLive = Boolean(isOwner && isTermLive);
    const liveStatus = isLive ? normalizeTermStatus(liveTerm.status) : null;
    const subTel = addr && subTelemetryMap && isOwner ? subTelemetryMap[addr] ?? null : null;

    let status = w.status || "completed";
    if (isLive && liveStatus) {
      status = mapLiveStatusToWorkerStatus(liveStatus, status);
    } else if (!isLive && (status === "working" || status === "blocked") && liveTerm) {
      status = "completed";
    }

    const livePane = Boolean(isLive && paneAddrSet.has(addr));
    const subModel = subTel?.model?.id || null;
    const subThinking = subTel?.model?.thinking || null;
    const subTurns = typeof subTel?.turns === "number" ? subTel.turns : null;
    const subContextPercent = typeof subTel?.context?.percent === "number" ? subTel.context.percent : null;
    const subContextTokens = typeof subTel?.context?.tokens === "number" ? subTel.context.tokens : null;
    const subContextWindow = typeof subTel?.context?.contextWindow === "number" ? subTel.context.contextWindow : null;
    const subExtra = extractSubTelemetryExtra(subTel);
    const cockpit = subTel?.cockpit ?? w.cockpit ?? null;
    const lastCmdAck = subTel?.lastCmdAck ?? w.lastCmdAck ?? null;
    const liveLabelTitle =
      isOwner && typeof liveTerm?.labels?.title === "string" && liveTerm.labels.title.trim()
        ? liveTerm.labels.title.trim()
        : null;
    const resolvedTitle =
      (typeof w.title === "string" && w.title.trim() ? w.title.trim() : null) || liveLabelTitle;

    return {
      ...w,
      ...(resolvedTitle ? { title: resolvedTitle } : {}),
      status,
      isLive,
      livePane,
      liveStatus,
      turn: subTurns !== null && subTurns > (w.turn ?? 0) ? subTurns : (w.turn ?? 0),
      subTurns,
      subContextPercent,
      subContextTokens,
      subContextWindow,
      subModel,
      subThinking,
      subStatus: subTel?.status ?? null,
      ...subExtra,
      ...(cockpit ? { cockpit } : {}),
      ...(lastCmdAck ? { lastCmdAck } : {}),
      taskFullResolved: w.taskFullResolved || w.taskFull || "",
      hasReport: Boolean(w.hasReport || (typeof w.reportText === "string" && w.reportText.trim())),
      hasTaskFull: Boolean(
        w.hasTaskFull ||
          (typeof w.taskFullResolved === "string" && w.taskFullResolved.trim()) ||
          (typeof w.taskFull === "string" && w.taskFull.trim()),
      ),
    };
  });

  // Append any live child terminals with parent === orchestratorId not yet in telemetry.workers
  if (orchestratorId) {
    for (const t of termsList) {
      if (!isLiveTerminal(t)) continue;
      if (t.parent !== orchestratorId) continue;
      if (knownAddrs.has(t.address)) continue;

      const subTel = subTelemetryMap ? subTelemetryMap[t.address] ?? null : null;
      const role = subTel?.role?.roleId || t.labels?.role || (KNOWN_ROLE_RE.exec(t.name || "")?.[1]?.toLowerCase() ?? "worker");
      const rawLiveStatus = subTel?.status || normalizeTermStatus(t.status);
      const status =
        rawLiveStatus === "working"
          ? "working"
          : rawLiveStatus === "blocked"
            ? "blocked"
            : rawLiveStatus === "error"
              ? "error"
              : "completed";

      const childTitle =
        typeof t.labels?.title === "string" && t.labels.title.trim() ? t.labels.title.trim() : null;

      merged.push({
        id: `child:${t.address}`,
        callId: "",
        role,
        termName: t.name || t.address,
        ...(childTitle ? { title: childTitle } : {}),
        address: t.address,
        writable: Boolean(subTel?.role?.writable || t.labels?.writable === "true"),
        tier: subTel?.role?.tierId || "",
        model: subTel?.model ? `${subTel.model.provider}/${subTel.model.id}:${subTel.model.thinking}` : "",
        reused: false,
        status,
        isLive: true,
        livePane: paneAddrSet.has(t.address),
        liveStatus: rawLiveStatus,
        turn: typeof subTel?.turns === "number" ? subTel.turns : (typeof t.turn === "number" ? t.turn : 0),
        maxTurnsHint: subTel?.role?.maxTurnsHint,
        startedAt: typeof t.started_at === "number" ? t.started_at : Date.now(),
        finishedAt: status === "working" || status === "blocked" ? null : Date.now(),
        durationMs: null,
        taskPreview: childTitle || t.title || `${role} (${t.address})`,
        taskFull: "",
        taskFullResolved: "",
        taskFile: null,
        reportText: "",
        hasReport: false,
        hasTaskFull: false,
        subTurns: typeof subTel?.turns === "number" ? subTel.turns : null,
        subContextPercent: typeof subTel?.context?.percent === "number" ? subTel.context.percent : null,
        subContextTokens: typeof subTel?.context?.tokens === "number" ? subTel.context.tokens : null,
        subContextWindow: typeof subTel?.context?.contextWindow === "number" ? subTel.context.contextWindow : null,
        subModel: subTel?.model?.id || null,
        subThinking: subTel?.model?.thinking || null,
        subStatus: subTel?.status ?? null,
        ...extractSubTelemetryExtra(subTel),
        ...(subTel?.cockpit ? { cockpit: subTel.cockpit } : {}),
        ...(subTel?.lastCmdAck ? { lastCmdAck: subTel.lastCmdAck } : {}),
        syntheticChild: true,
      });
    }
  }

  // Active/blocked first, then settled
  const active = merged.filter((w) => w.status === "working" || w.status === "blocked");
  const settled = merged.filter((w) => w.status !== "working" && w.status !== "blocked");
  return [...active, ...settled];
}

export function displayColumns(text) {
  const str = String(text ?? "");
  let columns = str.length;
  for (const glyph of str.match(WIDE_GLYPH_RE) ?? []) {
    if (glyph.length === 1) columns++;
  }
  return columns;
}

export function untab(text) {
  return String(text ?? "").replace(/[^\t]*\t/g, (s) =>
    s.slice(0, -1).padEnd((s.length - 1) - ((s.length - 1) % 4) + 4),
  );
}

export function parseUnifiedDiff(
  patchText,
  { maxLines = 2500, maxLineChars = 4000 } = {},
) {
  if (typeof patchText !== "string" || !patchText.trim()) {
    return { rows: [], longest: 0, gutterChars: 4 };
  }

  const normalized = patchText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n$/, "");
  if (!normalized) return { rows: [], longest: 0, gutterChars: 4 };

  const allLines = normalized.split("\n").slice(0, maxLines);
  let oldLine = 0;
  let newLine = 0;
  const rows = [];

  for (const raw of allLines) {
    const line = raw.length > maxLineChars ? `${raw.slice(0, maxLineChars)}… (line truncated)` : raw;

    if (
      line.startsWith("=== ") ||
      line.startsWith("====") ||
      line.startsWith("diff --git ") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ")
    ) {
      rows.push({ kind: "file", text: untab(line) });
      continue;
    }

    const match = HUNK_HEADER_RE.exec(line);
    if (match) {
      oldLine = Number(match[1]);
      newLine = Number(match[2]);
      rows.push({ kind: "@", text: untab(line) });
      continue;
    }

    const ch = line[0];
    if (ch === "-") {
      rows.push({ kind: "-", number: oldLine++, text: untab(line.slice(1)) || " " });
    } else if (ch === "+") {
      rows.push({ kind: "+", number: newLine++, text: untab(line.slice(1)) || " " });
    } else if (ch === " ") {
      oldLine++;
      rows.push({ kind: " ", number: newLine++, text: untab(line.slice(1)) || " " });
    } else {
      rows.push({ kind: "", text: untab(line) });
    }
  }

  const longest = Math.max(0, ...rows.map((r) => displayColumns(r.text)));
  const maxNumber = Math.max(0, ...rows.map((r) => r.number ?? 0));
  const gutterChars = Math.max(4, String(maxNumber).length);
  return { rows, longest, gutterChars };
}

export function formatCompactNum(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0) return "0";
  if (num < 1000) return String(Math.round(num));
  if (num < 10_000) return `${(num / 1000).toFixed(1)}k`;
  return `${Math.round(num / 1000)}k`;
}

export function formatCompactTokens(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "—";
  const num = Number(n);
  if (num < 0) return "—";
  if (num < 1000) return String(Math.round(num));
  if (num < 1_000_000) {
    const k = num / 1000;
    return k < 10 ? `${k.toFixed(1)}k` : `${Math.round(k)}k`;
  }
  const m = num / 1_000_000;
  if (m < 10) {
    const rounded1 = Math.round(m * 10) / 10;
    const rounded2 = Math.round(m * 100) / 100;
    return `${Math.abs(rounded2 - rounded1) >= 0.005 ? m.toFixed(2) : m.toFixed(1)}M`;
  }
  return `${m.toFixed(0)}M`;
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms)) || Number(ms) < 0) {
    return "—";
  }
  const sec = Math.max(0, Math.floor(Number(ms) / 1000));
  if (sec < 60) return `0:${String(sec).padStart(2, "0")}`;
  if (sec < 3600) return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}h${String(m).padStart(2, "0")}m`;
}

export function formatCost(cost) {
  if (cost === null || cost === undefined || !Number.isFinite(Number(cost)) || Number(cost) < 0) {
    return null;
  }
  const num = Number(cost);
  if (num === 0) return "$0.00";
  if (num < 0.01) return `$${num.toFixed(4)}`;
  if (num < 1) return `$${num.toFixed(3)}`;
  return `$${num.toFixed(2)}`;
}

export function computeSessionCostRollup(mainCost, workers = [], subTelemetryMap = null) {
  const safeMain =
    mainCost !== null && mainCost !== undefined && typeof mainCost === "number" && Number.isFinite(mainCost) && mainCost >= 0
      ? mainCost
      : null;

  const costByKey = new Map();
  const list = Array.isArray(workers) ? workers : [];
  for (let i = 0; i < list.length; i++) {
    const w = list[i];
    if (!w) continue;
    const addr = typeof w.address === "string" && w.address.trim() ? w.address.trim() : null;
    const rawSubCost =
      typeof w.subCost === "number" && Number.isFinite(w.subCost) && w.subCost >= 0
        ? w.subCost
        : addr &&
            subTelemetryMap &&
            typeof subTelemetryMap[addr]?.context?.cost === "number" &&
            Number.isFinite(subTelemetryMap[addr].context.cost) &&
            subTelemetryMap[addr].context.cost >= 0
          ? subTelemetryMap[addr].context.cost
          : null;
    if (rawSubCost === null) continue;
    const key = isInprocWorker(w)
      ? `inproc:${w.id || `${addr || "w"}:${w.startedAt ?? i}`}`
      : addr
        ? `addr:${addr}`
        : `id:${w.id || i}`;
    const prev = costByKey.get(key);
    if (prev === undefined || rawSubCost > prev) {
      costByKey.set(key, rawSubCost);
    }
  }

  let subCost = 0;
  for (const v of costByKey.values()) {
    subCost += v;
  }
  const subCount = costByKey.size;
  const totalCost = safeMain === null && subCount === 0 ? null : (safeMain ?? 0) + subCost;

  return {
    mainCost: safeMain,
    subCost,
    subCount,
    totalCost,
  };
}

const CUSTOM_ROLE_COLORS = ["ansi2", "ansi3", "ansi4", "ansi5", "ansi6", "accent"];

export function roleVisual(role) {
  const r = String(role ?? "").trim().toLowerCase();
  if (!r) return { glyph: "◈", short: "worker", colorKey: "muted" };
  if (r === "scout") return { glyph: "◇", short: "scout", colorKey: "ansi6" };
  if (r === "implementer" || r === "impl") return { glyph: "◆", short: "impl", colorKey: "accent" };
  if (r === "reviewer" || r === "review") return { glyph: "◈", short: "rev", colorKey: "ansi5" };
  if (r === "unity-verifier" || r.endsWith("-verifier")) {
    return { glyph: "◈", short: "VERIFY", colorKey: "ansi6" };
  }
  let hash = 0;
  for (let i = 0; i < r.length; i++) {
    hash = ((hash << 5) - hash + r.charCodeAt(i)) | 0;
  }
  const colorKey = CUSTOM_ROLE_COLORS[Math.abs(hash) % CUSTOM_ROLE_COLORS.length];
  return { glyph: "◈", short: r, colorKey };
}

export function isQueuedWorker(w) {
  return Boolean(w && w.status === "working" && w.dagState === "queued");
}

export function partitionWorkers(workers = []) {
  const list = Array.isArray(workers) ? workers : [];
  const live = [];
  const settled = [];
  let working = 0;
  let blocked = 0;
  let queued = 0;
  let completed = 0;
  let failed = 0;

  for (const w of list) {
    if (!w) continue;
    const status = w.status;
    if (isQueuedWorker(w)) {
      live.push(w);
      queued++;
    } else if (status === "working" || status === "blocked") {
      live.push(w);
      if (status === "working") working++;
      else blocked++;
    } else {
      settled.push(w);
      if (status === "completed" || status === "done") completed++;
      else if (status === "error" || status === "timeout" || status === "aborted") failed++;
    }
  }

  return {
    live,
    settled,
    counts: {
      total: live.length + settled.length,
      live: working + blocked,
      working,
      blocked,
      queued,
      settled: settled.length,
      completed,
      failed,
    },
  };
}

function canonicalTouchedKey(file) {
  return String(file?.key || file?.absPath || file?.relPath || "")
    .replace(/\\/g, "/")
    .toLowerCase();
}

function normalizeNonNegCount(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function normalizeTouchedMark(mark) {
  return mark === "N" || mark === "D" ? mark : "M";
}

function normalizeTouchedEntry(file) {
  if (!file) return null;
  const key = canonicalTouchedKey(file);
  if (!key) return null;
  return {
    ...file,
    key,
    added: normalizeNonNegCount(file.added),
    removed: normalizeNonNegCount(file.removed),
    mark: normalizeTouchedMark(file.mark),
    editCount: Math.max(1, Math.floor(normalizeNonNegCount(file.editCount) || 1)),
  };
}

function extractSubTelemetryExtra(subTel) {
  const subProvider = subTel?.model?.provider || null;
  const subCost =
    typeof subTel?.context?.cost === "number" && Number.isFinite(subTel.context.cost)
      ? subTel.context.cost
      : null;
  const subUpdatedAt =
    typeof subTel?.updatedAt === "number" && Number.isFinite(subTel.updatedAt)
      ? subTel.updatedAt
      : null;

  const rawFiles = Array.isArray(subTel?.touched?.files) ? subTel.touched.files : [];
  const subTouchedFiles = [];
  let added = 0;
  let removed = 0;
  for (const f of rawFiles) {
    const normalized = normalizeTouchedEntry(f);
    if (!normalized) continue;
    subTouchedFiles.push(normalized);
    added += normalized.added;
    removed += normalized.removed;
  }

  let subTouchedTotals;
  if (subTouchedFiles.length > 0) {
    subTouchedTotals = { files: subTouchedFiles.length, added, removed };
  } else {
    const rt = subTel?.touched?.totals;
    if (
      rt &&
      typeof rt.files === "number" &&
      Number.isFinite(rt.files) &&
      typeof rt.added === "number" &&
      Number.isFinite(rt.added) &&
      typeof rt.removed === "number" &&
      Number.isFinite(rt.removed)
    ) {
      subTouchedTotals = {
        files: Math.max(0, rt.files),
        added: Math.max(0, rt.added),
        removed: Math.max(0, rt.removed),
      };
    } else {
      subTouchedTotals = { files: 0, added: 0, removed: 0 };
    }
  }

  return { subProvider, subCost, subUpdatedAt, subTouchedFiles, subTouchedTotals };
}

function hasNonEmptyNetPatch(file) {
  return typeof file?.netPatch === "string" && file.netPatch.trim().length > 0;
}

function pickNonEmptyPatch(primary, fallback) {
  if (typeof primary === "string" && primary.trim().length > 0) return primary;
  if (typeof fallback === "string" && fallback.trim().length > 0) return fallback;
  return "";
}

export function applyDetailToWorker(worker, detail) {
  if (!worker || !detail || typeof detail !== "object") return worker;
  const entry = worker.id && detail.workers ? detail.workers[worker.id] : null;
  if (!entry || typeof entry !== "object") return worker;
  const taskFull = pickNonEmptyPatch(entry.taskFull, worker.taskFull);
  const taskFullResolved = pickNonEmptyPatch(
    entry.taskFullResolved,
    pickNonEmptyPatch(worker.taskFullResolved, taskFull),
  );
  const reportText = pickNonEmptyPatch(entry.reportText, worker.reportText);
  return {
    ...worker,
    taskFull,
    taskFullResolved,
    reportText,
    hasReport: Boolean(worker.hasReport || reportText.trim()),
    hasTaskFull: Boolean(worker.hasTaskFull || taskFullResolved.trim() || taskFull.trim()),
  };
}

export function applyDetailToFiles(files = [], detailSources = []) {
  const list = Array.isArray(files) ? files : [];
  const sources = Array.isArray(detailSources) ? detailSources.filter((d) => d && typeof d === "object") : [];
  if (list.length === 0 || sources.length === 0) return list;

  return list.map((file) => {
    if (!file) return file;
    const key = canonicalTouchedKey(file);
    if (!key) return file;
    let netPatch = file.netPatch || "";
    let latestPatch = file.latestPatch || "";
    for (const src of sources) {
      const entry = src.touched ? src.touched[key] : null;
      if (!entry || typeof entry !== "object") continue;
      if (!netPatch.trim() && typeof entry.netPatch === "string" && entry.netPatch.trim()) {
        netPatch = entry.netPatch;
      }
      if (!latestPatch.trim() && typeof entry.latestPatch === "string" && entry.latestPatch.trim()) {
        latestPatch = entry.latestPatch;
      }
      if (netPatch.trim() && latestPatch.trim()) break;
    }
    if (netPatch === (file.netPatch || "") && latestPatch === (file.latestPatch || "")) {
      return file;
    }
    return {
      ...file,
      netPatch,
      latestPatch,
      hasPatch: Boolean(file.hasPatch || netPatch.trim() || latestPatch.trim()),
    };
  });
}

export function collectWorkerFiles({ worker = null, subTelemetry = null, mainTouched = null } = {}) {
  const map = new Map();

  const mergeEntry = (raw) => {
    const next = normalizeTouchedEntry(raw);
    if (!next) return;
    const existing = map.get(next.key);
    if (!existing) {
      map.set(next.key, next);
      return;
    }
    const maxEditCount = Math.max(existing.editCount, next.editCount);
    const nextTime = Number(next.updatedAt) || 0;
    const prevTime = Number(existing.updatedAt) || 0;
    let winner = existing;
    if (nextTime > prevTime) {
      winner = next;
    } else if (nextTime === prevTime && hasNonEmptyNetPatch(next) && !hasNonEmptyNetPatch(existing)) {
      winner = next;
    }
    const other = winner === existing ? next : existing;
    map.set(next.key, {
      ...winner,
      key: winner.key,
      added: winner.added,
      removed: winner.removed,
      mark: winner.mark,
      editCount: maxEditCount,
      netPatch: pickNonEmptyPatch(winner.netPatch, other.netPatch),
      latestPatch: pickNonEmptyPatch(winner.latestPatch, other.latestPatch),
    });
  };

  // Sources (a) subTelemetry?.touched?.files, or (b) worker?.subTouchedFiles if subTelemetry wasn't passed
  const primaryFiles = subTelemetry
    ? (Array.isArray(subTelemetry?.touched?.files) ? subTelemetry.touched.files : [])
    : (Array.isArray(worker?.subTouchedFiles) ? worker.subTouchedFiles : []);
  for (const f of primaryFiles) {
    mergeEntry(f);
  }

  // Source (c) mainTouched?.files attributed to worker.address
  const workerAddr = typeof worker?.address === "string" && worker.address.trim() ? worker.address : null;
  if (workerAddr && Array.isArray(mainTouched?.files)) {
    for (const f of mainTouched.files) {
      if (f && f.workerAddress === workerAddr) {
        mergeEntry(f);
      }
    }
  }

  const files = [...map.values()].sort((a, b) => {
    const timeDiff = (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
    if (timeDiff !== 0) return timeDiff;
    const seqDiff = (Number(b.seq) || 0) - (Number(a.seq) || 0);
    if (seqDiff !== 0) return seqDiff;
    const labelA = String(a.relPath || a.basename || a.key || "");
    const labelB = String(b.relPath || b.basename || b.key || "");
    return labelA.localeCompare(labelB);
  });

  let added = 0;
  let removed = 0;
  for (const f of files) {
    added += f.added;
    removed += f.removed;
  }

  return {
    files,
    totals: { files: files.length, added, removed },
  };
}

export function computeTelemetryFreshness(updatedAt, status, now = Date.now()) {
  if (typeof updatedAt !== "number" || !Number.isFinite(updatedAt) || updatedAt <= 0) {
    return { ageMs: null, label: "", stale: false };
  }
  const ageMs = Math.max(0, now - updatedAt);
  let label;
  if (ageMs < 5000) {
    label = "now";
  } else if (ageMs < 60_000) {
    label = `${Math.floor(ageMs / 1000)}s`;
  } else if (ageMs < 3_600_000) {
    label = `${Math.floor(ageMs / 60_000)}m`;
  } else {
    label = `${Math.floor(ageMs / 3_600_000)}h`;
  }
  const stale = Boolean(status === "working" && ageMs >= 60_000);
  return { ageMs, label, stale };
}

export function computeDiffRatio(added, removed, segments = 5) {
  const add = normalizeNonNegCount(added);
  const rem = normalizeNonNegCount(removed);
  const segs = Math.max(1, Math.floor(Number.isFinite(Number(segments)) ? Number(segments) : 5));
  const total = add + rem;
  if (total === 0) {
    return { addedSegs: 0, removedSegs: 0, neutralSegs: segs, addPct: 0, remPct: 0, total: 0 };
  }
  const addPct = (add / total) * 100;
  const remPct = (rem / total) * 100;
  if (add > 0 && rem === 0) {
    return { addedSegs: segs, removedSegs: 0, neutralSegs: 0, addPct, remPct, total };
  }
  if (rem > 0 && add === 0) {
    return { addedSegs: 0, removedSegs: segs, neutralSegs: 0, addPct, remPct, total };
  }
  if (segs === 1) {
    const addedSegs = add >= rem ? 1 : 0;
    return { addedSegs, removedSegs: 1 - addedSegs, neutralSegs: 0, addPct, remPct, total };
  }
  const addedSegs = Math.max(1, Math.min(segs - 1, Math.round((add / total) * segs)));
  const removedSegs = segs - addedSegs;
  return { addedSegs, removedSegs, neutralSegs: 0, addPct, remPct, total };
}

export function buildWorkerTimeline(workers = [], now = Date.now()) {
  const list = Array.isArray(workers) ? workers : [];
  const entries = [];
  for (let i = 0; i < list.length; i++) {
    const w = list[i];
    if (isQueuedWorker(w)) continue;
    if (!w || typeof w.startedAt !== "number" || !Number.isFinite(w.startedAt) || w.startedAt <= 0) {
      continue;
    }
    const startedAt = w.startedAt;
    const status = w.status || "completed";
    let endAt;
    if (status === "working" || status === "blocked") {
      endAt = Math.max(startedAt, now);
    } else if (typeof w.finishedAt === "number" && Number.isFinite(w.finishedAt) && w.finishedAt >= startedAt) {
      endAt = w.finishedAt;
    } else if (typeof w.durationMs === "number" && Number.isFinite(w.durationMs) && w.durationMs >= 0) {
      endAt = startedAt + w.durationMs;
    } else {
      endAt = startedAt;
    }
    entries.push({ worker: w, idx: i, status, startedAt, endAt });
  }

  if (entries.length < 1) {
    return { items: [], minStart: 0, maxEnd: 0, spanMs: 0 };
  }

  let minStart = entries[0].startedAt;
  let maxEnd = entries[0].endAt;
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].startedAt < minStart) minStart = entries[i].startedAt;
    if (entries[i].endAt > maxEnd) maxEnd = entries[i].endAt;
  }
  const spanMs = Math.max(1000, maxEnd - minStart);

  entries.sort((a, b) => a.startedAt - b.startedAt || a.idx - b.idx);

  const items = entries.map((e) => {
    const w = e.worker;
    const rawLeft = ((e.startedAt - minStart) / spanMs) * 100;
    const leftPct = Math.max(0, Math.min(96, rawLeft));
    const rawWidth = ((e.endAt - e.startedAt) / spanMs) * 100;
    const widthPct = Math.max(4, Math.min(100 - leftPct, rawWidth));
    return {
      id: w.id || w.address || w.termName,
      role: w.role || "worker",
      termName: w.termName || w.role || "worker",
      title: typeof w.title === "string" && w.title.trim() ? w.title.trim() : null,
      address: w.address || null,
      reused: Boolean(w.reused),
      status: e.status,
      startedAt: e.startedAt,
      endAt: e.endAt,
      durationMs: Math.max(0, e.endAt - e.startedAt),
      leftPct,
      widthPct,
    };
  });

  return { items, minStart, maxEnd, spanMs };
}

export function formatClockTime(ts) {
  if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) return "";
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function formatPathTail(cwd, maxParts = 2) {
  const fullPath = String(cwd ?? "").trim();
  if (!fullPath) return { name: "", shortPath: "", fullPath: "" };
  let norm = fullPath.replace(/\\/g, "/");
  if (norm !== "/" && !/^[A-Za-z]:\/$/.test(norm)) {
    norm = norm.replace(/\/+$/, "");
  }
  if (norm === "/" || /^[A-Za-z]:\/$/.test(norm)) {
    return { name: norm, shortPath: norm, fullPath };
  }
  const parts = norm.split("/").filter(Boolean);
  if (parts.length === 0) return { name: "/", shortPath: "/", fullPath };
  const count = Math.max(1, Math.floor(Number.isFinite(Number(maxParts)) ? Number(maxParts) : 2));
  const name = parts[parts.length - 1];
  const shortPath = parts.slice(-count).join("/");
  return { name, shortPath, fullPath };
}

export function sampleArcPoints({ cx, cy, radius, startDeg = -90, sweepDeg = 360, steps = 28 } = {}) {
  if (!(sweepDeg > 0) || !(radius > 0)) return [];
  const clampedSweep = Math.min(360, sweepDeg);
  const n = Math.max(2, Math.round((Math.abs(clampedSweep) / 360) * steps));
  const points = [];
  for (let i = 0; i <= n; i++) {
    const rad = ((startDeg + (clampedSweep * i) / n) * Math.PI) / 180;
    points.push([cx + Math.cos(rad) * radius, cy + Math.sin(rad) * radius]);
  }
  return points;
}

export function mergeTouchedWithSubagents({
  mainTouched = null,
  subTelemetryMap = {},
  orchestratorId = null,
  workers = [],
} = {}) {
  const map = new Map();
  const currentTurn = Number(mainTouched?.currentTurn) || 0;

  for (const f of mainTouched?.files ?? []) {
    if (!f) continue;
    const key = canonicalTouchedKey(f);
    if (!key) continue;
    map.set(key, {
      ...f,
      key,
      added: Number(f.added) || 0,
      removed: Number(f.removed) || 0,
      mark: f.mark === "N" || f.mark === "D" ? f.mark : "M",
    });
  }

  const subAddrs = new Set();
  for (const w of Array.isArray(workers) ? workers : []) {
    if (typeof w?.address === "string" && w.address) {
      subAddrs.add(w.address);
    }
  }
  const subMap = subTelemetryMap && typeof subTelemetryMap === "object" ? subTelemetryMap : {};
  if (orchestratorId) {
    for (const [addr, subTel] of Object.entries(subMap)) {
      if (subTel?.parentAddress === orchestratorId) {
        subAddrs.add(addr);
      }
    }
  }

  for (const addr of subAddrs) {
    const subTel = subMap[addr];
    const subFiles = subTel?.touched?.files;
    if (!Array.isArray(subFiles)) continue;
    for (const f of subFiles) {
      if (!f) continue;
      const key = canonicalTouchedKey(f);
      if (!key) continue;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          ...f,
          key,
          added: Number(f.added) || 0,
          removed: Number(f.removed) || 0,
          mark: f.mark === "N" || f.mark === "D" ? f.mark : "M",
          byWorker: true,
          workerAddress: f.workerAddress || addr,
          workerRole: f.workerRole || subTel?.role?.roleId || null,
          workerName: f.workerName || subTel?.role?.roleId || addr,
          lastTurn: Math.max(Number(f.lastTurn) || 0, currentTurn),
        });
      } else if ((Number(f.updatedAt) || 0) > (Number(existing.updatedAt) || 0)) {
        map.set(key, {
          ...existing,
          ...f,
          key,
          added: Number(f.added) || 0,
          removed: Number(f.removed) || 0,
          mark: f.mark === "N" || f.mark === "D" ? f.mark : "M",
          byWorker: true,
          editCount: Math.max(Number(existing.editCount) || 1, Number(f.editCount) || 1),
          workerAddress: f.workerAddress || existing.workerAddress || addr,
          workerRole: f.workerRole || existing.workerRole || subTel?.role?.roleId || null,
          workerName: f.workerName || existing.workerName || subTel?.role?.roleId || addr,
          lastTurn: Math.max(Number(existing.lastTurn) || 0, Number(f.lastTurn) || 0, currentTurn),
        });
      }
    }
  }

  const files = [...map.values()].sort((a, b) => {
    const turnDiff = (Number(b.lastTurn) || 0) - (Number(a.lastTurn) || 0);
    if (turnDiff !== 0) return turnDiff;
    const timeDiff = (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
    if (timeDiff !== 0) return timeDiff;
    return (Number(b.seq) || 0) - (Number(a.seq) || 0);
  });

  let added = 0;
  let removed = 0;
  for (const f of files) {
    added += Number(f.added) || 0;
    removed += Number(f.removed) || 0;
  }

  return {
    currentTurn,
    totals: { files: files.length, added, removed },
    files,
  };
}

const AGENT_STATUS_RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const AGENT_SECTIONS = { blocked: "Needs you", done: "Done", working: "Working", idle: "Idle" };

function agentUrgency(status) {
  return AGENT_STATUS_RANK[status] ?? 0;
}

export function formatAgeShort(ms) {
  const num = Number(ms);
  const clamped = Number.isFinite(num) && num > 0 ? num : 0;
  const minutes = Math.floor(clamped / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

export function cleanAgentTitle(s) {
  return String(s ?? "")
    .replace(
      /^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u,
      "",
    )
    .replace(/^(?:π|pi)\s*[-–—·]\s*/iu, "")
    .trim();
}

function buildAgentLabels(list, panesList, spacesList, spaceById) {
  const leads = new Map();
  for (const pane of panesList) {
    if (!pane?.terminal) continue;
    const lead = leads.get(pane.tab);
    if (!lead || (!lead.program?.agent && (pane.program?.agent || (!lead.focused && pane.focused)))) {
      leads.set(pane.tab, pane);
    }
  }
  const tabs = new Map();
  for (const s of spacesList) {
    for (const tab of s?.tabs ?? []) {
      if (tab?.id) tabs.set(tab.id, tab);
    }
  }
  const counts = new Map();
  for (const a of list) {
    if (a.tab) counts.set(a.tab, (counts.get(a.tab) ?? 0) + 1);
  }
  const labels = new Map();
  const seen = new Map();
  for (const a of list) {
    const spaceName = a.space_name || spaceById.get(a.space)?.name || "";
    const tab = tabs.get(a.tab);
    const many = (counts.get(a.tab) ?? 0) > 1;
    const lead = many ? a : leads.get(a.tab);
    const program = lead?.program?.name ?? a.program?.name;
    const rawTitle = lead?.title ?? a.title ?? "";
    const live = cleanAgentTitle(rawTitle);
    const isPath = /^[~/]|^[A-Za-z]:\\/.test(String(rawTitle).replace(/^[^\p{L}\p{N}~/]+/u, ""));
    const leadId = lead?.terminal ?? lead?.address ?? a.address;
    const leadKey = lead?.program?.key ?? a.program?.key;
    const telling =
      Boolean(live) &&
      live !== leadId &&
      live !== program &&
      !isPath &&
      !live.includes("@") &&
      live.toLowerCase() !== leadKey;
    const label = tab
      ? (tab.name === program || !tab.named || many) && telling
        ? live
        : tab.name
      : cleanAgentTitle(a.title) || a.program?.name || a.address || "";
    const detail = /^\d+$/.test(label) ? null : label;
    const key = JSON.stringify([spaceName, detail]);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    labels.set(a.address, { spaceName, label, detail, key });
  }
  for (const entry of labels.values()) {
    if (entry.detail === null && seen.get(entry.key) > 1) {
      entry.detail = entry.label;
    }
  }
  return labels;
}

export function buildGlobalAgentGroups({
  agents = [],
  terminals = [],
  panes = [],
  spaces = [],
  sortMode = "priority",
  changedMap = {},
} = {}) {
  const agentsList = Array.isArray(agents) ? agents.filter((a) => a && a.address) : [];
  const termsList = Array.isArray(terminals) ? terminals : [];
  const panesList = Array.isArray(panes) ? panes : [];
  const spacesList = Array.isArray(spaces) ? spaces : [];
  const changes = changedMap && typeof changedMap === "object" ? changedMap : {};

  const spaceById = new Map();
  for (const s of spacesList) {
    if (s?.id) spaceById.set(s.id, s);
  }

  const listedStatus = new Map();
  for (const a of agentsList) {
    listedStatus.set(a.address, normalizeTermStatus(a.status));
  }

  // Build parent -> live child terminals mapping
  const childrenByParent = new Map();
  for (const k of termsList) {
    if (!isLiveTerminal(k)) continue;
    const parentAddr = typeof k.parent === "string" && k.parent.trim() ? k.parent.trim() : null;
    if (!parentAddr) continue;
    if (!childrenByParent.has(parentAddr)) childrenByParent.set(parentAddr, []);
    childrenByParent.get(parentAddr).push(k);
  }

  const collectDescendants = (rootAddr) => {
    const out = [];
    const visited = new Set([rootAddr]);
    const walk = (parentAddr) => {
      const kids = childrenByParent.get(parentAddr) ?? [];
      for (const k of kids) {
        if (!k?.address || visited.has(k.address)) continue;
        visited.add(k.address);
        const rawStatus = listedStatus.get(k.address) ?? normalizeTermStatus(k.status);
        const bubbleStatus = rawStatus === "error" ? "blocked" : rawStatus === "done" ? "idle" : rawStatus;
        out.push({ terminal: k, rawStatus, bubbleStatus });
        walk(k.address);
      }
    };
    walk(rootAddr);
    return out;
  };

  const descendantsByAgent = new Map();
  const nested = new Set();
  for (const a of agentsList) {
    const kids = collectDescendants(a.address);
    descendantsByAgent.set(a.address, kids);
    for (const k of kids) {
      nested.add(k.terminal.address);
    }
  }

  const agentByAddr = new Map();
  for (const a of agentsList) {
    agentByAddr.set(a.address, a);
  }
  const parentByAddr = new Map();
  for (const k of termsList) {
    if (!isLiveTerminal(k)) continue;
    const parentAddr = typeof k.parent === "string" && k.parent.trim() ? k.parent.trim() : null;
    if (parentAddr) parentByAddr.set(k.address, parentAddr);
  }

  // Break non-pinned parent cycles so members do not all mark each other nested and vanish
  const forcedTopLevel = new Set();
  const checkedCycleNodes = new Set();
  for (const a of agentsList) {
    if (a.pinned || !nested.has(a.address) || checkedCycleNodes.has(a.address)) continue;
    const path = [];
    const indexByAddr = new Map();
    let cur = a.address;
    while (cur && !checkedCycleNodes.has(cur)) {
      if (indexByAddr.has(cur)) {
        const cycleAgents = path
          .slice(indexByAddr.get(cur))
          .filter((addr) => agentByAddr.has(addr));
        const hasTopOrPinned = cycleAgents.some(
          (addr) => agentByAddr.get(addr).pinned || !nested.has(addr),
        );
        if (cycleAgents.length > 0 && !hasTopOrPinned) {
          cycleAgents.sort((x, y) => x.localeCompare(y));
          forcedTopLevel.add(cycleAgents[0]);
        }
        break;
      }
      indexByAddr.set(cur, path.length);
      path.push(cur);
      cur = parentByAddr.get(cur) ?? null;
    }
    for (const addr of path) checkedCycleNodes.add(addr);
  }

  const labels = buildAgentLabels(agentsList, panesList, spacesList, spaceById);

  // Top-level filter: never duplicate nested subagents unless explicitly pinned or cycle representative
  const top = agentsList
    .filter((a) => a.pinned || forcedTopLevel.has(a.address) || !nested.has(a.address))
    .map((a) => {
      const kids = descendantsByAgent.get(a.address) ?? [];
      const rawSelfStatus = normalizeTermStatus(a.status);
      const selfStatus = rawSelfStatus === "error" ? "blocked" : rawSelfStatus;
      let activeChildCount = 0;
      let blockedChildCount = 0;
      let topChildStatus = null;
      let effectiveStatus = selfStatus;

      for (const k of kids) {
        if (k.rawStatus === "working" || k.rawStatus === "blocked" || k.rawStatus === "error") {
          activeChildCount++;
        }
        if (k.rawStatus === "blocked" || k.rawStatus === "error") {
          blockedChildCount++;
        }
        if (!topChildStatus || agentUrgency(k.bubbleStatus) > agentUrgency(topChildStatus)) {
          topChildStatus = k.bubbleStatus;
        }
        if (agentUrgency(k.bubbleStatus) > agentUrgency(effectiveStatus)) {
          effectiveStatus = k.bubbleStatus;
        }
      }

      const info = labels.get(a.address) ?? { spaceName: a.space_name || "", label: a.address, detail: null };
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      const isPi = a.app === "pi" || a.program?.key === "pi";

      return {
        agent: a,
        children: kids.map((k) => k.terminal),
        liveChildCount: kids.length,
        activeChildCount,
        blockedChildCount,
        topChildStatus,
        effectiveStatus,
        spaceName: info.spaceName,
        label: info.label,
        detail: info.detail,
        machine,
        isPi,
      };
    });

  const byPriority = sortMode !== "grouped";
  const changedAt = (addr) => {
    const at = changes[addr]?.at;
    return typeof at === "number" && Number.isFinite(at) ? at : 0;
  };
  const comparePriority = (x, y) =>
    agentUrgency(y.effectiveStatus) - agentUrgency(x.effectiveStatus) ||
    changedAt(y.agent.address) - changedAt(x.agent.address) ||
    (y.agent.seq ?? 0) - (x.agent.seq ?? 0);

  if (byPriority) {
    top.sort(comparePriority);
  }

  const pinned = top.filter((item) => item.agent.pinned);
  const rest = top.filter((item) => !item.agent.pinned);

  const groups = [];
  if (pinned.length > 0) {
    groups.push({ id: "pinned", label: "Pinned", state: null, members: pinned });
  }

  let orderedRest;
  if (byPriority) {
    for (const item of rest) {
      const section = item.effectiveStatus in AGENT_SECTIONS ? item.effectiveStatus : "idle";
      const id = `status-${section}`;
      if (groups.at(-1)?.id === id) {
        groups.at(-1).members.push(item);
      } else {
        groups.push({ id, label: AGENT_SECTIONS[section], state: section, members: [item] });
      }
    }
    orderedRest = rest;
  } else {
    const spaceBuckets = new Map();
    for (const item of rest) {
      const spaceKey = item.agent.space ?? (item.spaceName || "default");
      const id = `space-${spaceKey}`;
      if (!spaceBuckets.has(id)) {
        spaceBuckets.set(id, { id, label: item.spaceName || "Space", state: null, members: [] });
      }
      spaceBuckets.get(id).members.push(item);
    }
    orderedRest = [];
    for (const group of spaceBuckets.values()) {
      groups.push(group);
      orderedRest.push(...group.members);
    }
  }

  const ordered = [...pinned, ...orderedRest];
  const summary = { total: ordered.length, blocked: 0, working: 0, done: 0, idle: 0 };
  for (const item of ordered) {
    if (item.effectiveStatus === "blocked") summary.blocked++;
    else if (item.effectiveStatus === "working") summary.working++;
    else if (item.effectiveStatus === "done") summary.done++;
    else summary.idle++;
  }

  return { ordered, groups, summary };
}

export function formatTokPerSec(val) {
  if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) return "—";
  if (val >= 100) return `${Math.round(val)}/s`;
  if (val >= 10) return `${Math.round(val)}/s`;
  return `${val.toFixed(1)}/s`;
}

export function formatTtft(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const sec = ms / 1000;
  return sec >= 10 ? `${Math.round(sec)}s` : `${sec.toFixed(1)}s`;
}

export function mapBilinearContextPct(pct) {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return 0;
  const clamped = Math.max(0, Math.min(100, pct));
  if (clamped <= 50) return clamped * 1.5;
  return 75 + (clamped - 50) * 0.5;
}

export function resolveCompactionReserveFromSettings(
  settingsObj,
  provider = "",
  modelId = "",
) {
  if (!settingsObj || typeof settingsObj !== "object") {
    return { enabled: true, reserveTokens: null };
  }
  const compaction = settingsObj.compaction;
  if (compaction?.enabled === false) {
    return { enabled: false, reserveTokens: null };
  }
  const overrides = compaction?.modelOverrides;
  const candidates = [
    provider && modelId ? overrides?.[`${provider}/${modelId}`]?.reserveTokens : undefined,
    modelId ? overrides?.[modelId]?.reserveTokens : undefined,
    compaction?.reserveTokens,
  ];
  for (const val of candidates) {
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      return { enabled: true, reserveTokens: val };
    }
  }
  return { enabled: true, reserveTokens: null };
}

export function resolveCompactionBudget({
  tokens = null,
  contextWindow = null,
  reserveTokens = null,
  compactionEnabled = true,
} = {}) {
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
    const spilloverTokens =
      isOverGate && hasTokens ? Math.max(0, clampedTokens - compactAtTokens) : 0;
    return {
      hasCustomGate: true,
      compactionEnabled: true,
      compactAtTokens,
      compactAtPct,
      toCompactTokens,
      toCompactPct,
      spilloverTokens,
      isOverGate,
    };
  }

  const effectivePct = compactionEnabled === false ? null : 50;
  return {
    hasCustomGate: false,
    compactionEnabled: compactionEnabled !== false,
    compactAtTokens: null,
    compactAtPct: effectivePct,
    toCompactTokens: null,
    toCompactPct: null,
    spilloverTokens: 0,
    isOverGate: false,
  };
}

export function buildHeadroomFuelCells(pct, count = 12) {
  const n = Math.max(1, Math.floor(Number.isFinite(count) ? count : 12));
  const hasPct = typeof pct === "number" && Number.isFinite(pct);
  const clamped = hasPct ? Math.max(0, Math.min(100, pct)) : 0;
  const step = 100 / n;
  const cells = [];
  for (let i = 0; i < n; i++) {
    const start = i * step;
    const end = (i + 1) * step;
    const fillRatio = hasPct ? Math.max(0, Math.min(1, (clamped - start) / step)) : 0;
    cells.push({
      index: i,
      start,
      end,
      lit: fillRatio > 0,
      fillRatio,
      full: fillRatio >= 0.99,
      partial: fillRatio > 0 && fillRatio < 0.99,
    });
  }
  return cells;
}

export function formatContextHeroPctParts(pct) {
  if (typeof pct !== "number" || !Number.isFinite(pct)) {
    return { intText: "—", decText: "", unitText: "" };
  }
  const clamped = Math.max(0, Math.min(100, pct));
  if (clamped >= 99.95) {
    return { intText: "100", decText: "", unitText: "%" };
  }
  if (clamped === 0) {
    return { intText: "0", decText: ".0", unitText: "%" };
  }
  if (clamped > 0 && clamped < 0.1) {
    return { intText: "0", decText: ".1", unitText: "%" };
  }
  const fixed = clamped.toFixed(1);
  const dotIdx = fixed.indexOf(".");
  if (dotIdx === -1) {
    return { intText: fixed, decText: ".0", unitText: "%" };
  }
  return {
    intText: fixed.slice(0, dotIdx),
    decText: fixed.slice(dotIdx),
    unitText: "%",
  };
}

const TOOL_CALLSIGN_MAP = {
  herdr_dispatch: "DISPATCH",
  web_search: "SEARCH",
  fetch_content: "FETCH",
  get_search_content: "WEB_READ",
  source_check: "VERIFY",
  ask_user: "ASK_USER",
};

export function formatAgentPhaseCallsign({
  phase = null,
  activeToolName = null,
  isWorking = false,
  isBlocked = false,
  isCompacting = false,
  subtitle = "",
} = {}) {
  if (isBlocked) return "BLOCKED";
  if (isCompacting) return "COMPACT";
  if (isWorking && activeToolName) {
    const raw = String(activeToolName).trim();
    const mapped = TOOL_CALLSIGN_MAP[raw.toLowerCase()];
    return mapped || raw.toUpperCase();
  }
  if (isWorking) {
    const p = String(phase ?? "").trim().toLowerCase();
    if (p === "streaming") return "STREAM";
    if (p === "thinking") return "THINK";
    if (p === "waiting_sub") return "WAIT_SUB";
    if (p === "tool") return "TOOL";
    return "WORKING";
  }
  return subtitle || "IDLE";
}

export function computeContextTone(pct, compactAtPct = null) {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return "accent";
  if (typeof compactAtPct === "number" && Number.isFinite(compactAtPct) && compactAtPct > 0) {
    if (pct >= compactAtPct) return "blocked";
    if (pct >= compactAtPct * 0.78) return "working";
    return "accent";
  }
  if (pct >= 80) return "blocked";
  if (pct >= 60) return "working";
  return "accent";
}

export function cockpitPhaseMeta(cockpit, isWorking, liveWorkingSubs = 0) {
  if (cockpit === "blocked") {
    return { key: "blocked", label: "AWAIT INPUT", short: "WAIT", colorKey: "blocked", tone: "warn" };
  }
  const phase = cockpit?.phase || (isWorking ? "thinking" : "idle");
  if (phase === "blocked" || cockpit?.pendingAsk) {
    return { key: "blocked", label: "AWAIT INPUT", short: "WAIT", colorKey: "blocked", tone: "warn" };
  }
  if (!isWorking) {
    if (liveWorkingSubs > 0) {
      return { key: "waiting_sub", label: `WAIT SUB · ${liveWorkingSubs}`, colorKey: "accent" };
    }
    return { key: "idle", label: "IDLE", colorKey: "dim" };
  }
  switch (phase) {
    case "streaming":
      return { key: "streaming", label: "STREAM", colorKey: "working" };
    case "tool": {
      const toolName = cockpit?.activeTool?.name;
      return {
        key: "tool",
        label: toolName ? `TOOL · ${toolName}` : "TOOL",
        colorKey: "working",
      };
    }
    case "waiting_sub":
      return {
        key: "waiting_sub",
        label: liveWorkingSubs > 0 ? `SUB · ${liveWorkingSubs}` : "WAIT SUB",
        colorKey: "accent",
      };
    case "thinking":
    default:
      return { key: "thinking", label: "THINKING", colorKey: "accent" };
  }
}

export function splitMetricParts(kind, val) {
  if (typeof val !== "number" || !Number.isFinite(val)) {
    return { num: "—", unit: "" };
  }
  if (kind === "speed") {
    if (val <= 0) return { num: "—", unit: "" };
    return {
      num: val >= 10 ? String(Math.round(val)) : val.toFixed(1),
      unit: "tok/s",
    };
  }
  if (kind === "ttft") {
    if (val < 0) return { num: "—", unit: "" };
    if (val < 1000) return { num: String(Math.round(val)), unit: "ms" };
    const sec = val / 1000;
    return {
      num: sec >= 10 ? String(Math.round(sec)) : sec.toFixed(1),
      unit: "s",
    };
  }
  if (kind === "pct") {
    const clamped = Math.max(0, Math.min(100, Math.round(val)));
    return { num: String(clamped), unit: "%" };
  }
  return { num: String(val), unit: "" };
}

export function buildOscilloscopeSeries(history, liveVal = null, maxPoints = 10) {
  const clean = Array.isArray(history)
    ? history.filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0)
    : [];
  const raw = clean.slice(-maxPoints);
  if (typeof liveVal === "number" && Number.isFinite(liveVal) && liveVal > 0) {
    raw.push(liveVal);
    if (raw.length > maxPoints) raw.shift();
  }

  if (raw.length === 0) {
    return {
      values: [],
      normalized: [0.14, 0.18, 0.15, 0.2, 0.16, 0.18],
      peak: null,
      hasSignal: false,
    };
  }

  let series = raw;
  if (raw.length === 1) {
    const v = raw[0];
    series = [v * 0.28, v * 0.52, v * 0.44, v * 0.78, v];
  }

  const peak = Math.max(...raw, 1);
  const normalized = series.map((v) => Math.max(0.08, Math.min(1, v / peak)));
  return {
    values: raw,
    normalized,
    peak,
    hasSignal: true,
  };
}

export const DEFAULT_DECK_TITLE = "GRAY'S CONTROL CENTER";

export function resolveDeckTitle({ sharedTitle = null, propTitle = null } = {}) {
  if (typeof sharedTitle === "string") {
    const clean = sharedTitle.replace(/[\r\n\t]+/g, " ").trim();
    if (clean) return clean;
  }
  if (typeof propTitle === "string") {
    const clean = propTitle.replace(/[\r\n\t]+/g, " ").trim();
    if (clean) return clean;
  }
  return DEFAULT_DECK_TITLE;
}

export function splitDeckTitleSegments(title) {
  const raw = typeof title === "string" && title.trim() ? title.trim() : DEFAULT_DECK_TITLE;
  const slashIdx = raw.indexOf("//");
  if (slashIdx > 0) {
    const lead = raw.slice(0, slashIdx).trim();
    const rest = raw.slice(slashIdx + 2).trim();
    if (lead && rest) {
      return { lead, sep: "//", rest };
    }
  }
  const spaceIdx = raw.indexOf(" ");
  if (spaceIdx > 0) {
    const lead = raw.slice(0, spaceIdx).trim();
    const rest = raw.slice(spaceIdx + 1).trim();
    if (lead && rest) {
      return { lead, sep: null, rest };
    }
  }
  return { lead: null, sep: null, rest: raw };
}

export const LONG_TURN_NOTIFY_MS = 20_000;

export function computeDeckWindowTitle({
  project = null,
  mainWorking = false,
  liveWorkerCount = 0,
  blockedCount = 0,
} = {}) {
  const cleanProject = typeof project === "string" ? project.replace(/[\r\n\t]+/g, " ").trim() : "";
  if (!cleanProject) return null;
  const blocked = Math.max(0, Math.floor(Number(blockedCount) || 0));
  const live = Math.max(0, Math.floor(Number(liveWorkerCount) || 0));
  if (blocked > 0) return `[! BLOCKED] ${cleanProject} — Herdr`;
  if (mainWorking && live > 0) return `[WORKING · ${live}W] ${cleanProject} — Herdr`;
  if (live > 0) return `[${live}W LIVE] ${cleanProject} — Herdr`;
  if (mainWorking) return `[WORKING] ${cleanProject} — Herdr`;
  return `${cleanProject} — Herdr`;
}

const ALERT_WORKER_STATUSES = new Set(["blocked", "error", "timeout"]);

export function detectDeckNotificationEvents(prevSnap, nextSnap, now = Date.now()) {
  if (!prevSnap || !nextSnap) return [];
  if (prevSnap.terminalId && nextSnap.terminalId && prevSnap.terminalId !== nextSnap.terminalId) {
    return [];
  }
  const events = [];

  if (prevSnap.status === "working" && nextSnap.status === "idle") {
    const startedAt =
      typeof prevSnap.workingSince === "number" && Number.isFinite(prevSnap.workingSince) && prevSnap.workingSince > 0
        ? prevSnap.workingSince
        : typeof prevSnap.turnStartedAt === "number" && Number.isFinite(prevSnap.turnStartedAt) && prevSnap.turnStartedAt > 0
          ? prevSnap.turnStartedAt
          : null;
    if (startedAt !== null) {
      const durationMs = Math.max(0, now - startedAt);
      if (durationMs >= LONG_TURN_NOTIFY_MS) {
        events.push({
          kind: "turn_done",
          terminalId: nextSnap.terminalId || prevSnap.terminalId || null,
          project: nextSnap.project || prevSnap.project || null,
          durationMs,
          sound: "done",
        });
      }
    }
  }

  const prevAsk = prevSnap.pendingAsk ?? prevSnap.cockpit?.pendingAsk ?? null;
  const nextAsk = nextSnap.pendingAsk ?? nextSnap.cockpit?.pendingAsk ?? null;
  const askSignature = (ask) => {
    if (!ask) return "";
    if (typeof ask === "object") {
      return `${ask.startedAt ?? ""}|${ask.title ?? ""}|${ask.prompt ?? ""}`;
    }
    return String(ask);
  };
  if (nextAsk && askSignature(nextAsk) !== askSignature(prevAsk)) {
    events.push({
      kind: "pending_ask",
      terminalId: nextSnap.terminalId || prevSnap.terminalId || null,
      project: nextSnap.project || prevSnap.project || null,
      title: typeof nextAsk?.title === "string" ? nextAsk.title : "Input required",
      prompt: typeof nextAsk?.prompt === "string" ? nextAsk.prompt : "",
      sound: "blocked",
    });
  }

  const prevStates = prevSnap.workerStates && typeof prevSnap.workerStates === "object"
    ? prevSnap.workerStates
    : {};
  const nextStates = nextSnap.workerStates && typeof nextSnap.workerStates === "object"
    ? nextSnap.workerStates
    : {};
  const nextMeta = nextSnap.workerMeta && typeof nextSnap.workerMeta === "object"
    ? nextSnap.workerMeta
    : {};

  for (const [workerKey, status] of Object.entries(nextStates)) {
    if (!ALERT_WORKER_STATUSES.has(status)) continue;
    if (prevStates[workerKey] === status) continue;
    const meta = nextMeta[workerKey] || {};
    events.push({
      kind: "worker_alert",
      terminalId: nextSnap.terminalId || prevSnap.terminalId || null,
      workerAddress: meta.address || workerKey,
      role: meta.role || "worker",
      status,
      summary: typeof meta.summary === "string" ? meta.summary : "",
      sound: "blocked",
    });
  }

  return events;
}

function resolveLedgerCutoffMs(range, now) {
  if (range === "all") return 0;
  if (range === "30d") return now - 30 * 86_400_000;
  if (range === "today") {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  // default: 7d
  return now - 7 * 86_400_000;
}

function buildBreakdown(map, totalCost) {
  const rows = [];
  for (const [label, acc] of map.entries()) {
    const sharePct = totalCost > 0 ? Math.max(0, Math.min(100, (acc.cost / totalCost) * 100)) : 0;
    rows.push({
      label,
      cost: acc.cost,
      tokens: acc.tokens,
      count: acc.count,
      sharePct,
    });
  }
  rows.sort((a, b) => b.cost - a.cost || b.count - a.count || a.label.localeCompare(b.label));
  return rows;
}

export function summarizeCostLedger({
  entries = [],
  liveEntries = [],
  range = "7d",
  now = Date.now(),
} = {}) {
  const safeRange = range === "today" || range === "7d" || range === "30d" || range === "all"
    ? range
    : "7d";
  const merged = new Map();

  const ingest = (raw) => {
    if (!raw || typeof raw !== "object" || typeof raw.key !== "string" || !raw.key) return;
    const cost = typeof raw.cost === "number" && Number.isFinite(raw.cost) && raw.cost > 0 ? raw.cost : 0;
    const tokens = typeof raw.tokens === "number" && Number.isFinite(raw.tokens) && raw.tokens >= 0 ? raw.tokens : null;
    const updatedAt = typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
    const startedAt = typeof raw.startedAt === "number" && Number.isFinite(raw.startedAt) && raw.startedAt > 0
      ? raw.startedAt
      : updatedAt;
    const cacheHitPct = typeof raw.cacheHitPct === "number" && Number.isFinite(raw.cacheHitPct)
      ? Math.max(0, Math.min(100, raw.cacheHitPct))
      : null;

    const normalized = {
      ...raw,
      cost,
      tokens,
      turns: typeof raw.turns === "number" && Number.isFinite(raw.turns) && raw.turns >= 0 ? Math.floor(raw.turns) : 0,
      updatedAt,
      startedAt,
      cacheHitPct,
      project: typeof raw.project === "string" && raw.project.trim() ? raw.project.trim() : "unknown",
      modelId: typeof raw.modelId === "string" ? raw.modelId.trim() : "",
      tierId: typeof raw.tierId === "string" && raw.tierId.trim() ? raw.tierId.trim() : null,
      isSubagent: Boolean(raw.isSubagent),
    };

    const existing = merged.get(normalized.key);
    if (!existing) {
      merged.set(normalized.key, normalized);
      return;
    }

    const pickCost = normalized.cost >= existing.cost ? normalized.cost : existing.cost;
    const pickUpdated = Math.max(normalized.updatedAt, existing.updatedAt);
    const pickStarted = existing.startedAt > 0 && normalized.startedAt > 0
      ? Math.min(existing.startedAt, normalized.startedAt)
      : (existing.startedAt || normalized.startedAt);
    const pickNewer = normalized.updatedAt >= existing.updatedAt ? normalized : existing;
    const pickOther = pickNewer === normalized ? existing : normalized;

    merged.set(normalized.key, {
      ...pickOther,
      ...pickNewer,
      cost: pickCost,
      tokens: pickNewer.tokens !== null ? pickNewer.tokens : pickOther.tokens,
      turns: Math.max(existing.turns, normalized.turns),
      cacheHitPct: pickNewer.cacheHitPct !== null ? pickNewer.cacheHitPct : pickOther.cacheHitPct,
      startedAt: pickStarted,
      updatedAt: pickUpdated,
    });
  };

  if (Array.isArray(entries)) {
    for (const e of entries) ingest(e);
  }
  if (Array.isArray(liveEntries)) {
    for (const e of liveEntries) ingest(e);
  }

  const cutoff = resolveLedgerCutoffMs(safeRange, now);
  const filtered = [];
  for (const e of merged.values()) {
    if (e.updatedAt >= cutoff) filtered.push(e);
  }
  filtered.sort((a, b) => b.updatedAt - a.updatedAt);

  let totalCost = 0;
  let mainCost = 0;
  let subCost = 0;
  let totalTokens = 0;
  let mainCount = 0;
  let subCount = 0;
  let cacheSum = 0;
  let cacheWeight = 0;

  const projectMap = new Map();
  const tierModelMap = new Map();

  for (const e of filtered) {
    totalCost += e.cost;
    if (e.isSubagent) {
      subCost += e.cost;
      subCount += 1;
    } else {
      mainCost += e.cost;
      mainCount += 1;
    }
    if (e.tokens !== null) totalTokens += e.tokens;
    if (e.cacheHitPct !== null) {
      cacheSum += e.cacheHitPct;
      cacheWeight += 1;
    }

    const pKey = e.project || "unknown";
    const pAcc = projectMap.get(pKey) || { cost: 0, tokens: 0, count: 0 };
    pAcc.cost += e.cost;
    pAcc.tokens += e.tokens ?? 0;
    pAcc.count += 1;
    projectMap.set(pKey, pAcc);

    const tmKey = e.tierId ? `/${e.tierId}` : (e.modelId || "unknown");
    const tmAcc = tierModelMap.get(tmKey) || { cost: 0, tokens: 0, count: 0 };
    tmAcc.cost += e.cost;
    tmAcc.tokens += e.tokens ?? 0;
    tmAcc.count += 1;
    tierModelMap.set(tmKey, tmAcc);
  }

  const avgCacheHitPct = cacheWeight > 0 ? Math.round(cacheSum / cacheWeight) : null;

  return {
    range: safeRange,
    totalCost,
    mainCost,
    subCost,
    totalTokens,
    mainCount,
    subCount,
    avgCacheHitPct,
    byProject: buildBreakdown(projectMap, totalCost),
    byTierOrModel: buildBreakdown(tierModelMap, totalCost),
    recent: filtered.slice(0, 30),
  };
}

/**
 * Strict 5-level avionics typography scale (minimum readable floor >= 9px).
 */
export const DECK_TYPE_SCALE = Object.freeze({
  micro: 9,
  label: 10,
  body: 11.5,
  title: 13,
  hero: 16,
});

/**
 * Compute responsive 5-level typography scale from the live panel width.
 * Always preserves the >= 9px legibility floor.
 */
export function computeResponsiveTypeScale(panelWidth) {
  if (typeof panelWidth === "number" && Number.isFinite(panelWidth) && panelWidth > 0) {
    if (panelWidth < 240) {
      return {
        tier: "compact",
        compact: true,
        scale: 0.94,
        micro: 9,
        label: 9.5,
        body: 11,
        title: 12.5,
        hero: 15,
      };
    }
    if (panelWidth >= 285) {
      return {
        tier: "spacious",
        compact: false,
        scale: 1.06,
        micro: 9.5,
        label: 10.5,
        body: 12,
        title: 13.5,
        hero: 17,
      };
    }
  }
  return {
    tier: "standard",
    compact: false,
    scale: 1,
    micro: DECK_TYPE_SCALE.micro,
    label: DECK_TYPE_SCALE.label,
    body: DECK_TYPE_SCALE.body,
    title: DECK_TYPE_SCALE.title,
    hero: DECK_TYPE_SCALE.hero,
  };
}

/**
 * Normalize `pi-deck.motion` setting to "full" | "subtle" | "off".
 */
export function resolveMotionMode(raw) {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "off") return "off";
  if (s === "subtle") return "subtle";
  return "full";
}

/**
 * Cycle motion preference: full -> subtle -> off -> full.
 */
export function nextMotionMode(current) {
  const mode = resolveMotionMode(current);
  if (mode === "full") return "subtle";
  if (mode === "subtle") return "off";
  return "full";
}

/**
 * Expand a motion mode into fine-grained GPUI animation gates.
 */
export function motionPolicy(rawMode) {
  const mode = resolveMotionMode(rawMode);
  if (mode === "off") {
    return {
      mode,
      enabled: false,
      ambient: false,
      standby: "off",
      idleSpin: false,
      spring: false,
      transitions: false,
      spin: false,
      frames: false,
    };
  }
  if (mode === "subtle") {
    return {
      mode,
      enabled: true,
      ambient: false,
      standby: "subtle",
      idleSpin: false,
      spring: true,
      transitions: true,
      spin: true,
      frames: true,
    };
  }
  return {
    mode,
    enabled: true,
    ambient: true,
    standby: "full",
    idleSpin: true,
    spring: true,
    transitions: true,
    spin: true,
    frames: true,
  };
}

/**
 * Centralized native GPUI `.loop()` specs for persistent standby breathing.
 * Staggered non-resonant periods give the Dark Cockpit organic instrument life
 * while differentiating FULL (unmistakable multi-layer breathing) vs SUBTLE
 * (restrained core anchors) vs OFF (static null).
 */
export function standbyBreathSpec(mpOrMode, kind) {
  const mp =
    mpOrMode && typeof mpOrMode === "object"
      ? mpOrMode
      : motionPolicy(mpOrMode);
  const tier = mp?.standby ?? (mp?.ambient ? "full" : mp?.enabled ? "subtle" : "off");
  if (tier === "off") return null;

  const fullSpecs = {
    gyroGlow: { from: 0.06, to: 0.24, period: 3800, easing: "ease-in-out" },
    reticleBreath: { from: 0.09, to: 0.22, period: 4600, easing: "ease-in-out" },
    needleGlow: { from: 0.24, to: 0.92, period: 3200, easing: "ease-in-out" },
    leftRail: { from: 0.3, to: 1.0, period: 3500, easing: "ease-in-out" },
    modelBlade: { from: 0.22, to: 0.95, period: 3300, easing: "ease-in-out" },
    scopeProbe: { from: 0.1, to: 0.82, period: 2900, easing: "ease-in-out" },
    prismRim: { from: 0.24, to: 0.86, period: 4100, easing: "ease-in-out" },
    spaceBus: { from: 0.16, to: 1.0, period: 3700, easing: "ease-in-out" },
    footerDot: { from: 0.28, to: 1.0, period: 3500, easing: "ease-in-out" },
    motionKey: { from: 0.42, to: 1.0, period: 2300, easing: "ease-in-out" },
    rulerWidth: { from: 14, to: 48, period: 3900, easing: "ease-in-out" },
    rulerOpacity: { from: 0.42, to: 1.0, period: 3900, easing: "ease-in-out" },
    crosshairTick: { from: 0.18, to: 0.56, period: 4400, easing: "ease-in-out" },
    chinLed: { from: 0.28, to: 1.0, period: 2800, easing: "ease-in-out" },
  };

  const subtleSpecs = {
    gyroGlow: { from: 0.06, to: 0.14, period: 5400, easing: "ease-in-out" },
    reticleBreath: { from: 0.08, to: 0.14, period: 6000, easing: "ease-in-out" },
    needleGlow: { from: 0.34, to: 0.68, period: 4600, easing: "ease-in-out" },
    leftRail: { from: 0.55, to: 0.92, period: 5000, easing: "ease-in-out" },
    modelBlade: { from: 0.38, to: 0.72, period: 4800, easing: "ease-in-out" },
    spaceBus: { from: 0.34, to: 0.74, period: 5200, easing: "ease-in-out" },
    footerDot: { from: 0.48, to: 0.82, period: 5000, easing: "ease-in-out" },
    motionKey: { from: 0.48, to: 0.82, period: 4400, easing: "ease-in-out" },
    chinLed: { from: 0.45, to: 0.82, period: 4800, easing: "ease-in-out" },
  };

  const table = tier === "full" ? fullSpecs : subtleSpecs;
  return table[kind] ?? null;
}

/**
 * Resolve native GPUI `.spin(ms)` period for multi-speed orbital gyro SVGs.
 * Returns `null` when spinning is disabled for the current mode / state.
 */
export function standbySpinMs(mpOrMode, kind = "reticle", isWorking = false) {
  const mp =
    mpOrMode && typeof mpOrMode === "object"
      ? mpOrMode
      : motionPolicy(mpOrMode);
  if (!mp?.spin) return null;
  if (kind === "ignitionTurbine") {
    if (!isWorking) return null;
    return mp.mode === "full" ? 4600 : 7800;
  }
  if (kind === "outerOrbit") {
    if (isWorking) return mp.mode === "full" ? 16000 : 24000;
    return mp.idleSpin ? 56000 : null;
  }
  if (kind === "innerReticle") {
    if (isWorking) return mp.mode === "full" ? 8000 : 14000;
    return mp.idleSpin ? 22000 : null;
  }
  if (kind === "reticle") {
    if (isWorking) return mp.mode === "full" ? 11000 : 15000;
    return mp.idleSpin ? 30000 : null;
  }
  return null;
}

/**
 * MK-VI // PSYCHO-IGNITION native GPUI `.loop("opacity", ...)` pulse specs.
 * FULL mode drives high-energy ignition pulses; SUBTLE mode keeps calmer
 * ambient pulses and suppresses shift/paddle strobes; OFF returns null.
 */
export function ignitionPulseSpec(mpOrMode, kind) {
  const mp =
    mpOrMode && typeof mpOrMode === "object"
      ? mpOrMode
      : motionPolicy(mpOrMode);
  if (!mp?.enabled) return null;

  if (mp.ambient) {
    const fullSpecs = {
      canopyFlood: { from: 0.58, to: 1.0, period: 1450, easing: "ease-in-out" },
      shiftRedline: { from: 0.38, to: 1.0, period: 680, easing: "ease-in-out" },
      shiftBoost: { from: 0.5, to: 1.0, period: 920, easing: "ease-in-out" },
      sideRail: { from: 0.52, to: 1.0, period: 1180, easing: "ease-in-out" },
      turbineGlow: { from: 0.38, to: 0.84, period: 1320, easing: "ease-in-out" },
      coreAfterburner: { from: 0.34, to: 0.78, period: 1080, easing: "ease-in-out" },
      modePaddle: { from: 0.62, to: 1.0, period: 1280, easing: "ease-in-out" },
      haltStrobe: { from: 0.48, to: 1.0, period: 840, easing: "ease-in-out" },
    };
    return fullSpecs[kind] ?? null;
  }

  const subtleKinds = new Set([
    "canopyFlood",
    "sideRail",
    "turbineGlow",
    "coreAfterburner",
    "haltStrobe",
  ]);
  if (subtleKinds.has(kind)) {
    return { from: 0.68, to: 0.95, period: 2400, easing: "ease-in-out" };
  }
  return null;
}

/**
 * Resolve native GPUI `.loop("top", ...)` positional sweep specs for optical
 * HUD verniers & micro scanlines (enabled in FULL only to keep SUBTLE quiet).
 */
export function standbySweepSpec(mpOrMode, kind, minPx = 8, maxPx = 160) {
  const mp =
    mpOrMode && typeof mpOrMode === "object"
      ? mpOrMode
      : motionPolicy(mpOrMode);
  const tier = mp?.standby ?? (mp?.ambient ? "full" : mp?.enabled ? "subtle" : "off");
  if (tier !== "full") return null;
  const lo = Math.round(Number(minPx) || 0);
  const hi = Math.round(Number(maxPx) || 0);
  if (hi <= lo) return null;
  if (kind === "scanline") {
    return { from: lo, to: hi, period: 6800, easing: "ease-in-out" };
  }
  if (kind === "tapeLeft") {
    return { from: lo, to: hi, period: 5600, easing: "ease-in-out" };
  }
  if (kind === "tapeRight") {
    return { from: hi, to: lo, period: 7400, easing: "ease-in-out" };
  }
  return null;
}

/**
 * Return phase-differentiated native `.frames()` glyph sequences.
 */
export function phaseFramesSpec(phaseKey) {
  const k = typeof phaseKey === "string" ? phaseKey.trim().toLowerCase() : "";
  if (k === "tool" || k === "exec") {
    return { frames: ["▁", "▃", "▅", "▇", "▅", "▃"], intervalMs: 110 };
  }
  if (k === "streaming" || k === "stream") {
    return { frames: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴"], intervalMs: 95 };
  }
  if (k === "blocked" || k === "error" || k === "stale") {
    return { frames: ["◆", "◇", "◆", "◈"], intervalMs: 180 };
  }
  return { frames: ["◢", "◣", "◤", "◥"], intervalMs: 125 };
}

/**
 * Discrete hard-edge stepped hardware relay frames for Mecha Motion 2.0.
 * Zero soft blur, zero aimless KITT ping-pong sweeping.
 * Mirrors `buildMechaRelayFrames` in `extension/pi-deck-bridge/tui-avionics.ts`.
 */
export function buildMechaRelayFrames(phaseKey, cells = 8, tokPerSec = 0) {
  const n = Math.max(4, Math.min(12, Math.floor(Number(cells) || 8)));
  const k = typeof phaseKey === "string" ? phaseKey.trim().toLowerCase() : "";

  if (k === "compacting" || k === "compact") {
    if (n === 4) {
      return { frames: ["█▁▁█", "▄██▄", "▁██▁", "▁██▁", "▁▁▁▁"], intervalMs: 145 };
    }
    const frames = [];
    const half = Math.floor(n / 2);
    for (let step = 0; step < Math.max(1, half - 1); step++) {
      const arr = new Array(n).fill("▁");
      arr[step] = "█";
      if (step + 1 < half) arr[step + 1] = "▄";
      arr[n - 1 - step] = "█";
      if (n - 2 - step >= half) arr[n - 2 - step] = "▄";
      frames.push(arr.join(""));
    }
    const lock = new Array(n).fill("▁");
    if (half - 2 >= 0) lock[half - 2] = "▄";
    lock[half - 1] = "█";
    lock[half] = "█";
    if (half + 1 < n) lock[half + 1] = "▄";
    const core = new Array(n).fill("▁");
    core[half - 1] = "█";
    core[half] = "█";
    frames.push(lock.join(""), core.join(""), core.join(""), "▁".repeat(n));
    return { frames, intervalMs: 140 };
  }

  if (k === "blocked" || k === "error" || k === "stale") {
    const on = new Array(n).fill("▁");
    const pad = Math.max(1, Math.floor((n - Math.min(4, n - 2)) / 2));
    for (let i = pad; i < n - pad; i++) on[i] = "█";
    const onStr = on.join("");
    const offStr = "▁".repeat(n);
    return {
      frames: [onStr, offStr, onStr, offStr, offStr, offStr, offStr, offStr],
      intervalMs: 130,
    };
  }

  if (k === "streaming" || k === "stream") {
    const rate = typeof tokPerSec === "number" && Number.isFinite(tokPerSec) && tokPerSec > 0 ? tokPerSec : 0;
    if (rate <= 0) {
      const idleA = new Array(n).fill("▁");
      idleA[0] = "▇";
      return { frames: [idleA.join(""), "▁".repeat(n)], intervalMs: 240 };
    }
    const level = Math.max(1, Math.min(n, Math.round((Math.min(rate, 180) / 180) * n)));
    const steady = "▇".repeat(level) + "▁".repeat(n - level);
    const pulseArr = steady.split("");
    pulseArr[Math.min(n - 1, level - 1)] = "█";
    return { frames: [pulseArr.join(""), steady, steady], intervalMs: 150 };
  }

  if (k === "tool" || k === "exec" || k === "waiting_sub") {
    const frames = [];
    for (let head = 0; head < n; head++) {
      const arr = new Array(n).fill("▁");
      arr[head] = "▇";
      if (head - 1 >= 0) arr[head - 1] = "▄";
      frames.push(arr.join(""));
    }
    const tail = new Array(n).fill("▁");
    tail[n - 1] = "▄";
    frames.push(tail.join(""), "▁".repeat(n));
    return { frames, intervalMs: 105 };
  }

  // Default THINKING: FCS dual-pincer center-lock convergence + dwell
  const frames = [];
  const half = Math.floor(n / 2);
  for (let step = 0; step < half; step++) {
    const arr = new Array(n).fill("▁");
    arr[step] = step === half - 1 ? "█" : "▇";
    arr[n - 1 - step] = step === half - 1 ? "█" : "▇";
    frames.push(arr.join(""));
  }
  const locked = frames[frames.length - 1] || "▁".repeat(n);
  frames.push(locked, locked, "▁".repeat(n));
  return { frames, intervalMs: 135 };
}

/**
 * Compute horizontal laser sweep bounds for a container of arbitrary width.
 * Supports optional asymmetric `padRight` (e.g. to stop cleanly before a top-right chamfer).
 */
export function computeScannerRange(containerWidth, laserWidth = 64, padLeft = 4, padRight = undefined) {
  const w =
    typeof containerWidth === "number" && Number.isFinite(containerWidth) && containerWidth > 0
      ? containerWidth
      : 240;
  const lw =
    typeof laserWidth === "number" && Number.isFinite(laserWidth) && laserWidth > 0
      ? laserWidth
      : 64;
  const pl =
    typeof padLeft === "number" && Number.isFinite(padLeft) && padLeft >= 0
      ? padLeft
      : 4;
  const hasExplicitRight = padRight !== undefined;
  const pr =
    typeof padRight === "number" && Number.isFinite(padRight) && padRight >= 0
      ? padRight
      : pl;
  return {
    from: pl,
    to: hasExplicitRight
      ? Math.max(pl, Math.round(w - lw - pr))
      : Math.max(pl + 12, Math.round(w - lw - pr)),
  };
}

/**
 * Compute spring-animated top emitter bar geometry for single-row Tier switchers (1..4 items).
 */
export function computeTierSliderLayout(tierCount, activeIndex, containerWidth, gap = 4) {
  if (
    !Number.isInteger(tierCount) ||
    tierCount < 1 ||
    tierCount > 4 ||
    !Number.isInteger(activeIndex) ||
    activeIndex < 0 ||
    activeIndex >= tierCount ||
    typeof containerWidth !== "number" ||
    !Number.isFinite(containerWidth) ||
    containerWidth <= 20
  ) {
    return null;
  }
  const slotW = (containerWidth - gap * (tierCount - 1)) / tierCount;
  if (slotW <= 8) return null;
  const inset = Math.max(4, Math.round(slotW * 0.18));
  const left = Math.round(activeIndex * (slotW + gap) + inset);
  const width = Math.max(8, Math.round(slotW - inset * 2));
  return { left, width, slotWidth: slotW };
}

/**
 * Classify the Cockpit card ambient optical wash from phase, activity, and context load.
 */
export function computePhaseAmbientKind(phaseKey, isWorking, contextPct) {
  if (typeof contextPct === "number" && Number.isFinite(contextPct) && contextPct >= 85) {
    return "danger";
  }
  const k = typeof phaseKey === "string" ? phaseKey.trim().toLowerCase() : "";
  if (k === "blocked" || k === "error" || k === "stale") return "blocked";
  if (!isWorking) return "idle";
  if (k === "tool" || k === "exec") return "tool";
  if (k === "streaming" || k === "stream") return "streaming";
  return "thinking";
}

function normalizeRoleKey(role) {
  const r = String(role ?? "").trim().toLowerCase();
  if (r === "impl" || r === "implementer") return "implementer";
  if (r === "rev" || r === "review" || r === "reviewer") return "reviewer";
  return r;
}

/**
 * Choose compact grid columns for HARNESS role launch bays so 1..3 roles sit in a single row.
 */
export function computeRoleGridColumns(roleCount, panelWidth) {
  const n = Number.isFinite(Number(roleCount)) ? Math.floor(Number(roleCount)) : 0;
  if (n <= 1) return 1;
  if (n === 2) return 2;
  const w = typeof panelWidth === "number" && Number.isFinite(panelWidth) && panelWidth > 0 ? panelWidth : 280;
  if (n === 3) return w < 225 ? 2 : 3;
  return w < 235 ? 2 : 3;
}

/**
 * Aggregate live/working/blocked/settled counts per configured HARNESS role (alias-aware).
 */
export function summarizeRoleWorkers(configuredRoles = [], workers = []) {
  const roles = Array.isArray(configuredRoles) ? configuredRoles : [];
  const list = Array.isArray(workers) ? workers : [];
  const summary = {};
  const keyToRoleIds = new Map();

  for (const item of roles) {
    const roleId = typeof item === "string" ? item : item?.roleId || item?.id || "";
    if (!roleId || Object.prototype.hasOwnProperty.call(summary, roleId)) continue;
    summary[roleId] = { roleId, live: 0, working: 0, blocked: 0, queued: 0, settled: 0, total: 0 };
    const norm = normalizeRoleKey(roleId);
    if (!keyToRoleIds.has(norm)) keyToRoleIds.set(norm, []);
    keyToRoleIds.get(norm).push(roleId);
  }

  for (const w of list) {
    if (!w) continue;
    const norm = normalizeRoleKey(w.role);
    const targets = keyToRoleIds.get(norm);
    if (!targets) continue;
    const isQueued = isQueuedWorker(w);
    const isWorking = !isQueued && w.status === "working";
    const isBlocked = w.status === "blocked";
    for (const rid of targets) {
      const bucket = summary[rid];
      bucket.total += 1;
      if (isQueued) bucket.queued += 1;
      else if (isWorking) {
        bucket.working += 1;
        bucket.live += 1;
      } else if (isBlocked) {
        bucket.blocked += 1;
        bucket.live += 1;
      } else {
        bucket.settled += 1;
      }
    }
  }

  return summary;
}

/**
 * Compute maximum simultaneous active workers in a sequencer timeline via sweep-line.
 */
export function computeSequencerPeakConcurrency(items = []) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  const events = [];
  let validCount = 0;

  for (const it of items) {
    if (!it || typeof it.startedAt !== "number" || !Number.isFinite(it.startedAt)) continue;
    validCount += 1;
    const start = it.startedAt;
    const end =
      typeof it.endAt === "number" && Number.isFinite(it.endAt) && it.endAt >= start
        ? it.endAt
        : start;
    if (end > start) {
      events.push([start, 1], [end, -1]);
    }
  }

  if (validCount === 0) return 0;
  if (events.length === 0) return 1;

  // End (-1) before Start (+1) on timestamp ties so contiguous back-to-back runs stay peak 1.
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  let active = 0;
  let peak = 1;
  for (const [, delta] of events) {
    active += delta;
    if (active > peak) peak = active;
  }
  return peak;
}

/**
 * Compute pixel-aligned left/width/right for a spring-interpolated sequencer signal bar.
 */
export function computeSequencerBarLayout(leftPct, widthPct, trackWidthPx, minBarPx = 6) {
  if (typeof trackWidthPx !== "number" || !Number.isFinite(trackWidthPx) || trackWidthPx <= 12) {
    return null;
  }
  const tw = Math.round(trackWidthPx);
  const lp = Math.max(0, Math.min(100, Number.isFinite(Number(leftPct)) ? Number(leftPct) : 0));
  const wp = Math.max(0, Math.min(100, Number.isFinite(Number(widthPct)) ? Number(widthPct) : 0));
  const minW = Math.max(2, Math.min(tw, Math.round(Number.isFinite(Number(minBarPx)) ? Number(minBarPx) : 6)));
  const left = Math.max(0, Math.min(tw - minW, Math.round((lp / 100) * tw)));
  const width = Math.max(minW, Math.min(tw - left, Math.round((wp / 100) * tw)));
  return { left, width, right: left + width };
}

/**
 * Format 3 concise time-axis ruler labels (start / mid / end) for the Chrono Sequencer.
 */
export function formatSequencerRuler(spanMs, hasLive = false) {
  const span = typeof spanMs === "number" && Number.isFinite(spanMs) && spanMs > 0 ? spanMs : 0;
  const fmtNeg = (ms) => {
    if (!(ms > 0)) return "-0s";
    const sec = Math.max(1, Math.round(ms / 1000));
    if (sec < 60) return `-${sec}s`;
    const min = Math.round(ms / 60_000);
    if (min < 60) return `-${min}m`;
    return `-${(ms / 3_600_000).toFixed(1).replace(/\.0$/, "")}h`;
  };
  return {
    start: fmtNeg(span),
    mid: span > 0 ? fmtNeg(span / 2) : "",
    end: hasLive ? "NOW" : "END",
  };
}

const HERDR_BARE_ADDRESS_RE = /^(?:[^/]+\/)?t[0-9a-z]+$/i;
const DEFAULT_ROLE_TERMINAL_ALIASES = new Map([
  ["scout", new Set(["scout"])],
  ["implementer", new Set(["implementer", "impl"])],
  ["impl", new Set(["implementer", "impl"])],
  ["reviewer", new Set(["reviewer", "review", "rev"])],
  ["review", new Set(["reviewer", "review", "rev"])],
]);

function resolveWorkerSequencerBaseLabel(w) {
  const title = typeof w?.title === "string" ? w.title.trim() : "";
  if (title) return title;

  const role = String(w?.role ?? "").trim();
  const roleLower = role.toLowerCase();
  const rv = roleVisual(role);
  const shortLower = String(rv.short ?? "worker").toLowerCase();

  const termName = typeof w?.termName === "string" ? w.termName.trim() : "";
  const termLower = termName.toLowerCase();
  const defaultAliases = DEFAULT_ROLE_TERMINAL_ALIASES.get(roleLower);
  const isDefaultTerm =
    !termName ||
    termLower === roleLower ||
    termLower === shortLower ||
    (defaultAliases ? defaultAliases.has(termLower) : false) ||
    HERDR_BARE_ADDRESS_RE.test(termName) ||
    (typeof w?.address === "string" && w.address && termLower === w.address.toLowerCase());

  if (!isDefaultTerm) {
    return termName.toUpperCase();
  }
  return String(rv.short || "worker").toUpperCase();
}

function workerSequencerKey(w, fallbackIdx) {
  const id = w?.id || w?.address || w?.termName || `w${fallbackIdx}`;
  const started = typeof w?.startedAt === "number" && Number.isFinite(w.startedAt) ? w.startedAt : fallbackIdx;
  return `${id}-${started}`;
}

/**
 * Compute semantic, disambiguated lane labels for the Chrono Sequencer (`SEQ // TRACE`).
 *
 * Priority:
 *   1. Explicit task `title` (from `herdr_dispatch({ title })` / Herdr `title` label)
 *   2. Custom semantic Herdr `termName` (e.g. `SCOUT-2`, `CL-AUDIT`) — never bare `t45` addresses
 *   3. Role short code (`IMPL`, `SCOUT`, `REV`, etc.)
 *
 * Repeated base labels across the session are chronologically numbered (`SCOUT#1`..`SCOUT#4`);
 * reused terminals retain a trailing `*` marker.
 */
export function formatSequencerLaneLabels(items = [], allWorkers = null) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];

  const sourcePool = Array.isArray(allWorkers) && allWorkers.length > 0 ? allWorkers : list;
  const deduped = [];
  const seenKeys = new Set();

  const addCandidate = (w, fallbackIdx) => {
    if (!w || typeof w !== "object") return;
    const key = workerSequencerKey(w, fallbackIdx);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const startedAt =
      typeof w.startedAt === "number" && Number.isFinite(w.startedAt) ? w.startedAt : fallbackIdx;
    deduped.push({ key, w, startedAt, order: deduped.length });
  };

  sourcePool.forEach((w, idx) => addCandidate(w, idx));
  list.forEach((w, idx) => addCandidate(w, sourcePool.length + idx));

  deduped.sort((a, b) => a.startedAt - b.startedAt || a.order - b.order);

  const countByBase = new Map();
  const ordinalByKey = new Map();
  const baseByKey = new Map();

  for (const entry of deduped) {
    const base = resolveWorkerSequencerBaseLabel(entry.w);
    const norm = base.toLowerCase();
    const nextOrdinal = (countByBase.get(norm) ?? 0) + 1;
    countByBase.set(norm, nextOrdinal);
    ordinalByKey.set(entry.key, nextOrdinal);
    baseByKey.set(entry.key, base);
  }

  return list.map((item, idx) => {
    const key = workerSequencerKey(item, idx);
    const base = baseByKey.get(key) ?? resolveWorkerSequencerBaseLabel(item);
    const norm = base.toLowerCase();
    const total = countByBase.get(norm) ?? 1;
    const ordinal = ordinalByKey.get(key) ?? 1;
    const numbered = total > 1 ? `${base}#${ordinal}` : base;
    return item?.reused ? `${numbered}*` : numbered;
  });
}

// ── Phase 2: Dark Cockpit, EEG Waveform, Sequencer Micro-Spectrum, Fire Control, Sound & Touched Actors ──

export function computeDarkCockpitState(tel, workers = [], now = Date.now()) {
  const workerList = Array.isArray(workers) ? workers : [];
  const hasAlertWorker = workerList.some((w) => ALERT_WORKER_STATUSES.has(w?.status));
  if (hasAlertWorker) {
    return {
      mode: "alert",
      sectionRestOpacity: 0.98,
      activeBorderBoost: 1.0,
      calmBorderAlpha: "92",
      reason: "worker_alert",
    };
  }
  if (tel?.cockpit?.pendingAsk) {
    return {
      mode: "alert",
      sectionRestOpacity: 0.98,
      activeBorderBoost: 1.0,
      calmBorderAlpha: "92",
      reason: "pending_ask",
    };
  }
  const freshness = computeTelemetryFreshness(tel?.updatedAt, tel?.status, now);
  if (tel?.stale === true || freshness.stale) {
    return {
      mode: "alert",
      sectionRestOpacity: 0.98,
      activeBorderBoost: 1.0,
      calmBorderAlpha: "92",
      reason: "telemetry_stale",
    };
  }
  const ctxPct = typeof tel?.context?.percent === "number" && Number.isFinite(tel.context.percent)
    ? tel.context.percent
    : null;
  if (ctxPct !== null && ctxPct >= 85) {
    return {
      mode: "alert",
      sectionRestOpacity: 0.98,
      activeBorderBoost: 1.0,
      calmBorderAlpha: "92",
      reason: "context_danger",
    };
  }

  if (tel?.cockpit?.compaction?.active) {
    return {
      mode: "engaged",
      sectionRestOpacity: 1.0,
      activeBorderBoost: 0.92,
      calmBorderAlpha: "66",
      reason: "compacting",
    };
  }
  if (tel?.status === "working") {
    return {
      mode: "engaged",
      sectionRestOpacity: 1.0,
      activeBorderBoost: 0.92,
      calmBorderAlpha: "66",
      reason: "main_working",
    };
  }
  if (workerList.some((w) => w?.status === "working" && !isQueuedWorker(w))) {
    return {
      mode: "engaged",
      sectionRestOpacity: 1.0,
      activeBorderBoost: 0.92,
      calmBorderAlpha: "66",
      reason: "worker_working",
    };
  }

  return {
    mode: "cruise",
    sectionRestOpacity: 0.80,
    activeBorderBoost: 0.50,
    calmBorderAlpha: "36",
    reason: "calm",
  };
}

export function buildOscilloscopeWaveform(cockpit, now = Date.now(), pointCount = 12) {
  const count = Math.max(4, Math.floor(Number(pointCount) || 12));
  const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
  const ts = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
  const comp = cockpit?.compaction;
  const recentlyCompacted =
    typeof comp?.lastCompactedAt === "number" &&
    Number.isFinite(comp.lastCompactedAt) &&
    ts >= comp.lastCompactedAt &&
    ts - comp.lastCompactedAt <= 2500;
  const phase = cockpit?.phase || "idle";
  const primary = [];
  const secondary = [];

  if (comp?.active || recentlyCompacted) {
    const center = (count - 1) / 2;
    const drift = Math.floor(ts / 600) * 0.45;
    for (let i = 0; i < count; i++) {
      const normDist = center > 0 ? Math.abs(i - center) / center : 0;
      const env = 0.22 + normDist * 0.66;
      const wave = 0.5 + 0.5 * Math.cos(i * 1.15 - drift);
      primary.push(clamp01(0.14 + env * wave * 0.72));
      secondary.push(clamp01(0.1 + (1 - normDist * 0.5) * (0.5 + 0.5 * Math.sin(i * 0.9 + drift)) * 0.35));
    }
    return {
      mode: "compacting",
      primary,
      secondary,
      peakLabel: comp?.active ? "COMPACT" : "FLUSH",
    };
  }

  if (cockpit?.pendingAsk || phase === "blocked") {
    for (let i = 0; i < count; i++) {
      const pos = count > 1 ? i / (count - 1) : 0;
      const p1 = Math.exp(-(((pos - 0.3) / 0.09) ** 2));
      const p2 = Math.exp(-(((pos - 0.68) / 0.09) ** 2));
      const pulse = Math.max(p1, p2 * 0.88);
      primary.push(clamp01(0.12 + pulse * 0.78));
      secondary.push(clamp01(0.08 + pulse * 0.45));
    }
    return {
      mode: "blocked",
      primary,
      secondary,
      peakLabel: "WAIT",
    };
  }

  const liveSpeed =
    typeof cockpit?.tokPerSec === "number" && Number.isFinite(cockpit.tokPerSec) && cockpit.tokPerSec > 0
      ? cockpit.tokPerSec
      : null;
  if (phase === "streaming" || liveSpeed !== null) {
    const osc = buildOscilloscopeSeries(cockpit?.speedHistory, liveSpeed, count);
    const src = osc.hasSignal ? osc.normalized : [0.22, 0.38, 0.56, 0.48, 0.72, 0.64];
    for (let i = 0; i < count; i++) {
      const t = count > 1 ? (i / (count - 1)) * (src.length - 1) : 0;
      const lo = Math.floor(t);
      const hi = Math.min(src.length - 1, lo + 1);
      const frac = t - lo;
      const p = src[lo] * (1 - frac) + src[hi] * frac;
      primary.push(clamp01(p));
      secondary.push(clamp01(0.12 + p * 0.42 + Math.sin(i * 0.85) * 0.08));
    }
    const peakVal = osc.peak ?? liveSpeed;
    return {
      mode: "streaming",
      primary,
      secondary,
      peakLabel: peakVal && peakVal > 0 ? formatTokPerSec(peakVal) : "STREAM",
    };
  }

  if (phase === "thinking") {
    const step = Math.floor(ts / 1000);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + step * 0.65;
      const breath = 0.5 + 0.5 * Math.sin(angle);
      primary.push(clamp01(0.18 + breath * 0.28));
      secondary.push(clamp01(0.12 + (0.5 + 0.5 * Math.cos(angle * 0.5 + 0.6)) * 0.2));
    }
    return {
      mode: "thinking",
      primary,
      secondary,
      peakLabel: "THINK",
    };
  }

  if (phase === "tool") {
    const concurrency = Math.max(1, Array.isArray(cockpit?.activeTools) ? cockpit.activeTools.length : 1);
    const period = concurrency >= 3 ? 2 : concurrency === 2 ? 3 : 4;
    const highWidth = Math.min(period - 1, Math.max(1, Math.round(period * (0.4 + Math.min(concurrency, 4) * 0.1))));
    const highAmp = clamp01(0.5 + Math.min(concurrency, 4) * 0.065);
    const lowAmp = 0.2;
    const shift = Math.floor(ts / 700) % period;
    for (let i = 0; i < count; i++) {
      const isHigh = (i + shift) % period < highWidth;
      primary.push(isHigh ? highAmp : lowAmp);
      secondary.push(isHigh ? clamp01(lowAmp + 0.08) : clamp01(highAmp * 0.55));
    }
    const toolLabel = cockpit?.activeTool?.name
      ? String(cockpit.activeTool.name).toUpperCase().slice(0, 8)
      : "TOOL";
    return {
      mode: "tool",
      primary,
      secondary,
      peakLabel: concurrency > 1 ? `TOOL×${concurrency}` : toolLabel,
    };
  }

  for (let i = 0; i < count; i++) {
    primary.push(clamp01(0.055 + (i % 3 === 0 ? 0.015 : 0.005)));
    secondary.push(0.04);
  }
  return {
    mode: "idle",
    primary,
    secondary,
    peakLabel: "IDLE",
  };
}

const TOOL_READ_RE = /^(read|grep|find|ls|web_search|fetch_content|get_search_content|source_check)$/i;
const TOOL_WRITE_RE = /^(edit|write)$/i;
const TOOL_BLOCKED_RE = /^ask_user$/i;

function classifyPhaseSegmentKind(item) {
  const phase = typeof item?.phase === "string" ? item.phase.toLowerCase() : "";
  if (phase === "blocked") return "blocked";
  if (phase === "thinking") return "thinking";
  if (phase === "streaming") return "streaming";
  if (phase === "tool") {
    const toolName = String(item?.toolName || item?.tool || item?.name || "").trim();
    if (TOOL_BLOCKED_RE.test(toolName)) return "blocked";
    if (TOOL_READ_RE.test(toolName)) return "tool_read";
    if (TOOL_WRITE_RE.test(toolName)) return "tool_write";
    return "tool_exec";
  }
  return null;
}

export function buildSequencerPhaseSegments(phaseHistory, startAt, endAt) {
  if (!Array.isArray(phaseHistory) || phaseHistory.length === 0) return [];
  const start = Number(startAt);
  const end = Number(endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
  const span = end - start;

  const raw = [];
  for (const item of phaseHistory) {
    if (!item || typeof item !== "object") continue;
    const kind = classifyPhaseSegmentKind(item);
    if (!kind) continue;
    const itemStart = Number(item.startedAt);
    if (!Number.isFinite(itemStart)) continue;
    const itemEnd = item.endedAt === null || item.endedAt === undefined ? end : Number(item.endedAt);
    if (!Number.isFinite(itemEnd)) continue;
    const s = Math.max(start, itemStart);
    const e = Math.min(end, itemEnd);
    if (e <= s) continue;
    raw.push({
      leftPct: Math.max(0, Math.min(100, ((s - start) / span) * 100)),
      widthPct: Math.max(0, Math.min(100, ((e - s) / span) * 100)),
      kind,
    });
  }
  if (raw.length === 0) return [];

  raw.sort((a, b) => a.leftPct - b.leftPct);

  // Merge adjacent segments of the same kind
  const sameMerged = [];
  for (const seg of raw) {
    const prev = sameMerged[sameMerged.length - 1];
    if (prev && prev.kind === seg.kind && seg.leftPct <= prev.leftPct + prev.widthPct + 0.05) {
      const right = Math.min(100, Math.max(prev.leftPct + prev.widthPct, seg.leftPct + seg.widthPct));
      prev.widthPct = right - prev.leftPct;
    } else {
      sameMerged.push({ ...seg });
    }
  }

  // Collapse sub-1.5% micro slivers into neighbors
  const MIN_WIDTH_PCT = 1.5;
  const out = [];
  for (const seg of sameMerged) {
    if (seg.widthPct < MIN_WIDTH_PCT && out.length > 0) {
      const prev = out[out.length - 1];
      const right = Math.min(100, Math.max(prev.leftPct + prev.widthPct, seg.leftPct + seg.widthPct));
      prev.widthPct = right - prev.leftPct;
    } else {
      out.push(seg);
    }
  }
  if (out.length > 1 && out[0].widthPct < MIN_WIDTH_PCT) {
    const first = out.shift();
    const right = Math.min(100, out[0].leftPct + out[0].widthPct);
    out[0].leftPct = first.leftPct;
    out[0].widthPct = right - first.leftPct;
  }

  return out;
}

export function resolveFireControlState(lastCmdAck, pendingLocalCmd, now = Date.now(), ackTtlMs = 2400) {
  const ts = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
  const ttl = typeof ackTtlMs === "number" && Number.isFinite(ackTtlMs) && ackTtlMs >= 0 ? ackTtlMs : 2400;

  if (pendingLocalCmd && typeof pendingLocalCmd === "object") {
    const pendingId = pendingLocalCmd.id ?? null;
    const isAcked = Boolean(
      lastCmdAck &&
        pendingId &&
        lastCmdAck.id === pendingId &&
        lastCmdAck.status &&
        lastCmdAck.status !== "queued",
    );
    const pendingAt = pendingLocalCmd.at ?? pendingLocalCmd.startedAt;
    const pendingFresh =
      typeof pendingAt === "number" && Number.isFinite(pendingAt) ? ts - pendingAt <= 3000 : true;
    if (!isAcked && pendingFresh) {
      return {
        state: "armed",
        cmdId: pendingId,
        cmdType: pendingLocalCmd.type ?? null,
        message: typeof pendingLocalCmd.message === "string" ? pendingLocalCmd.message : "",
      };
    }
  }

  if (lastCmdAck && typeof lastCmdAck === "object") {
    const ackAt = lastCmdAck.at;
    const ackAge = typeof ackAt === "number" && Number.isFinite(ackAt) ? ts - ackAt : Infinity;
    const cmdId = lastCmdAck.id ?? null;
    const cmdType = lastCmdAck.type ?? null;
    const message = typeof lastCmdAck.message === "string" ? lastCmdAck.message : "";
    if (lastCmdAck.status === "queued" && ackAge <= 15_000) {
      return { state: "armed", cmdId, cmdType, message };
    }
    if (lastCmdAck.status === "ok" && ackAge <= ttl) {
      return { state: "engaged", cmdId, cmdType, message };
    }
    if ((lastCmdAck.status === "rejected" || lastCmdAck.status === "error") && ackAge <= ttl) {
      return { state: "rejected", cmdId, cmdType, message };
    }
  }

  return { state: "idle", cmdId: null, cmdType: null, message: "" };
}

export function resolveSoundMode(raw) {
  return raw === "subtle" ? "subtle" : "off";
}

export function nextSoundMode(raw) {
  return resolveSoundMode(raw) === "subtle" ? "off" : "subtle";
}

function collectFileActors(file) {
  const actors = [];
  const push = (raw) => {
    const s = typeof raw === "string" ? raw.trim() : "";
    if (!s) return;
    const id = s.toLowerCase();
    if (!actors.some((a) => a.id === id)) {
      actors.push({ id, label: s.toUpperCase() });
    }
  };
  if (file?.byWorker || file?.workerRole || file?.workerAddress || file?.workerName) {
    push(file.workerRole || file.workerName || file.workerAddress);
  }
  if (Array.isArray(file?.actors)) {
    for (const a of file.actors) push(typeof a === "string" ? a : a?.id || a?.role || a?.label);
  }
  if (Array.isArray(file?.roles)) {
    for (const r of file.roles) push(r);
  }
  if (typeof file?.editedBy === "string") {
    push(file.editedBy);
  } else if (Array.isArray(file?.editedBy)) {
    for (const e of file.editedBy) push(e);
  }
  if (actors.length === 0) {
    actors.push({ id: "main", label: "MAIN" });
  }
  return actors;
}

export function extractTouchedActors(files = []) {
  const list = Array.isArray(files) ? files : [];
  const counts = new Map();
  const labels = new Map();
  for (const file of list) {
    if (!file || typeof file !== "object") continue;
    for (const actor of collectFileActors(file)) {
      counts.set(actor.id, (counts.get(actor.id) ?? 0) + 1);
      if (!labels.has(actor.id)) labels.set(actor.id, actor.label);
    }
  }
  const rest = [...counts.entries()]
    .map(([id, count]) => ({ id, label: labels.get(id) ?? id.toUpperCase(), count }))
    .sort((a, b) => {
      if (a.id === "main") return -1;
      if (b.id === "main") return 1;
      return b.count - a.count || a.id.localeCompare(b.id);
    });
  return [{ id: "all", label: "ALL", count: list.length }, ...rest];
}

export function filterTouchedFiles(files = [], actorId = "all") {
  const list = Array.isArray(files) ? files : [];
  const norm = typeof actorId === "string" ? actorId.trim().toLowerCase() : "";
  if (!norm || norm === "all") return list;
  return list.filter((file) => {
    if (!file || typeof file !== "object") return false;
    return collectFileActors(file).some((a) => a.id === norm);
  });
}

/**
 * State-driven breathing drawer resolver.
 * Auto-deploys when `autoActive` is true and auto-collapses when false,
 * while respecting a manual user override until `autoActive` transitions.
 */
export function resolveDrawerOpenState(overrideEntry, autoActive) {
  const active = Boolean(autoActive);
  if (
    overrideEntry &&
    typeof overrideEntry === "object" &&
    typeof overrideEntry.open === "boolean" &&
    typeof overrideEntry.forActive === "boolean"
  ) {
    if (overrideEntry.forActive === active) {
      return overrideEntry.open;
    }
  }
  return active;
}

export function toggleDrawerOverride(overrideEntry, autoActive) {
  const active = Boolean(autoActive);
  const currentOpen = resolveDrawerOpenState(overrideEntry, active);
  return { open: !currentOpen, forActive: active };
}

/**
 * Default-open breathing wing resolver (e.g. embedded HARNESS Wing inside Cockpit).
 * Opens by default even when idle; honors manual user collapse while
 * `hasActiveWorkers` is unchanged, and auto-reopens when active workers appear.
 */
export function resolveWingOpenState(overrideEntry, hasActiveWorkers) {
  const active = Boolean(hasActiveWorkers);
  if (
    overrideEntry &&
    typeof overrideEntry === "object" &&
    typeof overrideEntry.open === "boolean" &&
    typeof overrideEntry.forActive === "boolean"
  ) {
    if (overrideEntry.forActive === active) {
      return overrideEntry.open;
    }
  }
  return true;
}

export function toggleWingOverride(overrideEntry, hasActiveWorkers) {
  const active = Boolean(hasActiveWorkers);
  const currentOpen = resolveWingOpenState(overrideEntry, active);
  return { open: !currentOpen, forActive: active };
}

/**
 * Partition global ordered agents into 2-column tactical blade pods + idle overflow drawer,
 * and auto-hide when only 1 agent exists and is already bound to the Cockpit below.
 */
export function partitionAgentPods(ordered = [], targetId = null, opts = {}) {
  const list = Array.isArray(ordered) ? ordered : [];
  const maxPods =
    typeof opts?.maxPods === "number" && opts.maxPods >= 2 ? opts.maxPods : 4;
  const expandOverflow = Boolean(opts?.showIdleOverflow);

  if (list.length === 0) {
    return { hidden: true, singleMerged: false, visiblePods: [], overflowIdle: [] };
  }

  if (
    list.length === 1 &&
    targetId &&
    list[0]?.agent?.address === targetId &&
    (list[0]?.liveChildCount ?? 0) === 0
  ) {
    return { hidden: true, singleMerged: true, visiblePods: [], overflowIdle: [] };
  }

  if (list.length <= maxPods || expandOverflow) {
    return { hidden: false, singleMerged: false, visiblePods: list, overflowIdle: [] };
  }

  const mustShow = [];
  const optionalIdle = [];
  for (const item of list) {
    const addr = item?.agent?.address;
    const status = item?.effectiveStatus;
    const isCritical =
      addr === targetId ||
      Boolean(item?.agent?.pinned) ||
      status === "working" ||
      status === "blocked" ||
      (item?.activeChildCount ?? 0) > 0;
    if (isCritical) {
      mustShow.push(item);
    } else {
      optionalIdle.push(item);
    }
  }

  const targetCount = Math.max(mustShow.length, maxPods);
  const alignedTarget =
    targetCount % 2 === 1 && mustShow.length + optionalIdle.length > targetCount
      ? targetCount + 1
      : targetCount;
  const fillSlots = Math.max(0, alignedTarget - mustShow.length);
  const visibleSet = new Set([
    ...mustShow,
    ...optionalIdle.slice(0, fillSlots),
  ]);
  const visiblePods = list.filter((item) => visibleSet.has(item));
  const overflowIdle = list.filter((item) => !visibleSet.has(item));

  return {
    hidden: false,
    singleMerged: false,
    visiblePods,
    overflowIdle,
  };
}

/**
 * Aggregate `cockpit.phaseHistory` (+ active live phase) into a proportional
 * 3-channel flight spectrum: THINKING / TOOL / STREAMING.
 */
export function summarizeTurnPhaseSpectrum({
  phaseHistory = null,
  phase = null,
  phaseStartedAt = null,
  isWorking = false,
  now = Date.now(),
} = {}) {
  const safeNow = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
  const buckets = { thinking: 0, tool: 0, streaming: 0 };
  const history = Array.isArray(phaseHistory) ? phaseHistory : [];
  let hasOpenMatch = false;

  const addBucket = (rawPhase, durMs) => {
    if (!(durMs > 0) || !Number.isFinite(durMs)) return;
    if (rawPhase === "thinking" || rawPhase === "compacting") {
      buckets.thinking += durMs;
    } else if (rawPhase === "tool") {
      buckets.tool += durMs;
    } else if (rawPhase === "streaming") {
      buckets.streaming += durMs;
    }
  };

  for (const entry of history) {
    if (!entry || typeof entry.startedAt !== "number") continue;
    const end =
      typeof entry.endedAt === "number" && entry.endedAt >= entry.startedAt
        ? entry.endedAt
        : isWorking
          ? safeNow
          : entry.startedAt;
    if (entry.endedAt === null || entry.endedAt === undefined) {
      hasOpenMatch = true;
    }
    addBucket(entry.phase, Math.max(0, end - entry.startedAt));
  }

  if (
    isWorking &&
    !hasOpenMatch &&
    typeof phaseStartedAt === "number" &&
    safeNow > phaseStartedAt
  ) {
    addBucket(phase, safeNow - phaseStartedAt);
  }

  const totalMs = buckets.thinking + buckets.tool + buckets.streaming;
  if (totalMs < 40) {
    return { hasData: false, totalMs: 0, segments: [], summaryText: "" };
  }

  const defs = [
    { key: "thinking", label: "THINK", ms: buckets.thinking },
    { key: "tool", label: "TOOL", ms: buckets.tool },
    { key: "streaming", label: "GEN", ms: buckets.streaming },
  ].filter((d) => d.ms > 0);

  const rawPcts = defs.map((d) => Math.max(6, (d.ms / totalMs) * 100));
  const pctSum = rawPcts.reduce((a, b) => a + b, 0) || 100;
  const segments = defs.map((d, i) => ({
    ...d,
    pct: Number(((rawPcts[i] / pctSum) * 100).toFixed(1)),
    durLabel: formatDuration(d.ms),
  }));

  const summaryText = segments.map((s) => `${s.label} ${s.durLabel}`).join(" · ");
  return {
    hasData: true,
    totalMs,
    segments,
    summaryText,
  };
}

/**
 * Pure geometry builder for the dual-scale GT-Mecha swept-wing tachometer.
 * Left bay (0..50%): 24 high-resolution fine segments.
 * Right bay (50..100%): 6 wide overdrive compression blocks.
 * Operates in 0..100 percentage coordinate space (zero GPUI dependencies).
 */
export function buildMechaTachometerGeometry(opts = {}) {
  const { pct = null, compactAtPct = null } = opts ?? {};
  const fineCount = 24;
  const coarseCount = 6;
  const slantX = 1.05;
  const kneePct = 10;
  const fineLeft = 3.5;
  const fineRight = 73.5;
  const coarseLeft = 76.2;
  const coarseRight = 96.5;
  const baseBotY = 30.2;
  const startBotY = 48.0;

  const clampPct = (v) => Math.max(0, Math.min(100, v));

  const xAtPct = (p) => {
    const cp = clampPct(p);
    if (cp <= 50) {
      return fineLeft + (cp / 50) * (fineRight - fineLeft);
    }
    return coarseLeft + ((cp - 50) / 50) * (coarseRight - coarseLeft);
  };

  const botYAtPct = (p) => {
    const cp = clampPct(p);
    if (cp <= kneePct) {
      return startBotY - (cp / kneePct) * (startBotY - baseBotY);
    }
    return baseBotY;
  };

  const gatePct =
    typeof compactAtPct === "number" &&
    Number.isFinite(compactAtPct) &&
    compactAtPct > 5 &&
    compactAtPct <= 95
      ? compactAtPct
      : 50;

  const critThreshold = gatePct;
  const elevThreshold = gatePct * 0.78;

  const zoneForPct = (p) =>
    p >= critThreshold ? "critical" : p >= elevThreshold ? "elevated" : "nominal";

  const heightForZone = (zone, pMid) => {
    if (zone === "critical") return 14.0;
    if (zone === "elevated") return 11.8;
    return pMid >= 25 ? 10.4 : 9.6;
  };

  const hasPct = typeof pct === "number" && Number.isFinite(pct);
  const clampedPct = hasPct ? clampPct(pct) : 0;

  const segments = [];

  // Left fine bay: 0..50% (24 narrow high-density segments)
  const fineSlot = (fineRight - fineLeft) / fineCount;
  const fineGap = 0.62;
  const finePctStep = 50 / fineCount;

  for (let i = 0; i < fineCount; i++) {
    const p0 = i * finePctStep;
    const p1 = (i + 1) * finePctStep;
    const pMid = (p0 + p1) * 0.5;
    const zone = zoneForPct(pMid);
    const heightPct = heightForZone(zone, pMid);
    const x0 = fineLeft + i * fineSlot + fineGap * 0.5;
    const x1 = fineLeft + (i + 1) * fineSlot - fineGap * 0.5;
    const pAtX0 = ((x0 - fineLeft) / (fineRight - fineLeft)) * 50;
    const pAtX1 = ((x1 - fineLeft) / (fineRight - fineLeft)) * 50;
    const botY0 = botYAtPct(pAtX0);
    const botY1 = botYAtPct(pAtX1);
    const topY0 = botY0 - heightPct;
    const topY1 = botY1 - heightPct;
    const poly = [
      [`${x0.toFixed(2)}%`, `${botY0.toFixed(2)}%`],
      [`${(x0 + slantX).toFixed(2)}%`, `${topY0.toFixed(2)}%`],
      [`${(x1 + slantX).toFixed(2)}%`, `${topY1.toFixed(2)}%`],
      [`${x1.toFixed(2)}%`, `${botY1.toFixed(2)}%`],
    ];
    const lit = hasPct && clampedPct > p0;
    const fillRatio = lit ? Math.min(1, (clampedPct - p0) / Math.max(1e-6, p1 - p0)) : 0;

    segments.push({
      index: i,
      coarse: false,
      p0,
      p1,
      pMid,
      s0: p0 / 100,
      s1: p1 / 100,
      mid: pMid / 100,
      zone,
      heightPct,
      x0,
      x1,
      botY0,
      botY1,
      topY0,
      topY1,
      poly,
      lit,
      fillRatio,
    });
  }

  // Right overdrive bay: 50..100% (6 wide heavy blocks)
  const coarseSlot = (coarseRight - coarseLeft) / coarseCount;
  const coarseGap = 0.86;
  const coarsePctStep = 50 / coarseCount;

  for (let j = 0; j < coarseCount; j++) {
    const i = fineCount + j;
    const p0 = 50 + j * coarsePctStep;
    const p1 = 50 + (j + 1) * coarsePctStep;
    const pMid = (p0 + p1) * 0.5;
    const zone = zoneForPct(pMid);
    const heightPct = heightForZone(zone, pMid);
    const x0 = coarseLeft + j * coarseSlot + coarseGap * 0.5;
    const x1 = coarseLeft + (j + 1) * coarseSlot - coarseGap * 0.5;
    const botY0 = baseBotY;
    const botY1 = baseBotY;
    const topY0 = botY0 - heightPct;
    const topY1 = botY1 - heightPct;
    const poly = [
      [`${x0.toFixed(2)}%`, `${botY0.toFixed(2)}%`],
      [`${(x0 + slantX).toFixed(2)}%`, `${topY0.toFixed(2)}%`],
      [`${(x1 + slantX).toFixed(2)}%`, `${topY1.toFixed(2)}%`],
      [`${x1.toFixed(2)}%`, `${botY1.toFixed(2)}%`],
    ];
    const lit = hasPct && clampedPct > p0;
    const fillRatio = lit ? Math.min(1, (clampedPct - p0) / Math.max(1e-6, p1 - p0)) : 0;

    segments.push({
      index: i,
      coarse: true,
      p0,
      p1,
      pMid,
      s0: p0 / 100,
      s1: p1 / 100,
      mid: pMid / 100,
      zone,
      heightPct,
      x0,
      x1,
      botY0,
      botY1,
      topY0,
      topY1,
      poly,
      lit,
      fillRatio,
    });
  }

  const splitGatePts = [
    ["74.85%", "14.20%"],
    ["74.85%", "35.20%"],
  ];

  const subRailPts = [
    ["3.50%", "51.60%"],
    ["17.70%", "33.60%"],
    ["73.60%", "33.60%"],
  ];

  const overdriveRailPts = [
    ["76.10%", "33.60%"],
    ["96.50%", "33.60%"],
    ["98.00%", "37.80%"],
  ];

  const majorTickPcts = [10, 20, 30, 40, 50, 75, 100];
  const ticks = majorTickPcts.map((pctVal) => {
    const x = xAtPct(pctVal);
    const botY = botYAtPct(pctVal);
    const zone = zoneForPct(pctVal);
    const topY = botY - heightForZone(zone, pctVal);
    return {
      pct: pctVal,
      frac: pctVal / 100,
      label: pctVal === 100 ? "" : `${pctVal}`,
      xPct: Number((x + slantX).toFixed(2)),
      topYPct: Number(topY.toFixed(2)),
      pts: [
        [`${(x + slantX).toFixed(2)}%`, `${(topY - 1.2).toFixed(2)}%`],
        [`${(x + slantX + 0.3).toFixed(2)}%`, `${(topY - 3.3).toFixed(2)}%`],
      ],
    };
  });

  const minorTickPcts = [5, 15, 25, 35, 45];
  const minorTicks = minorTickPcts.map((pctVal) => {
    const x = xAtPct(pctVal);
    const botY = botYAtPct(pctVal);
    const zone = zoneForPct(pctVal);
    const topY = botY - heightForZone(zone, pctVal);
    return {
      pct: pctVal,
      frac: pctVal / 100,
      xPct: Number((x + slantX).toFixed(2)),
      topYPct: Number(topY.toFixed(2)),
      pts: [
        [`${(x + slantX).toFixed(2)}%`, `${(topY - 1.0).toFixed(2)}%`],
        [`${(x + slantX + 0.25).toFixed(2)}%`, `${(topY - 2.3).toFixed(2)}%`],
      ],
    };
  });

  let compactionGate = null;
  if (
    typeof compactAtPct === "number" &&
    Number.isFinite(compactAtPct) &&
    compactAtPct > 5 &&
    compactAtPct <= 95
  ) {
    const gateXPct = Number(xAtPct(compactAtPct).toFixed(2));
    const gateBotY = botYAtPct(compactAtPct);
    compactionGate = {
      pct: compactAtPct,
      xPct: gateXPct,
      yPct: Number((gateBotY + 3.5).toFixed(2)),
      pts: [
        [`${gateXPct.toFixed(2)}%`, `${(gateBotY + 0.6).toFixed(2)}%`],
        [`${gateXPct.toFixed(2)}%`, `${(gateBotY + 3.4).toFixed(2)}%`],
      ],
    };
  }

  let needle = null;
  if (hasPct && clampedPct > 0) {
    const xS = xAtPct(clampedPct);
    const botYS = botYAtPct(clampedPct);
    const topYS = botYS - heightForZone(zoneForPct(clampedPct), clampedPct);
    needle = {
      pts: [
        [`${(xS - 0.25).toFixed(2)}%`, `${(botYS + 2.6).toFixed(2)}%`],
        [`${(xS + slantX + 0.25).toFixed(2)}%`, `${(topYS - 2.6).toFixed(2)}%`],
      ],
      xPct: Number((xS + slantX * 0.5).toFixed(2)),
      yPct: Number(((botYS + topYS) * 0.5).toFixed(2)),
    };
  }

  return {
    kneePct,
    kneeS: kneePct / 100,
    slantX,
    fineCount,
    coarseCount,
    gatePct,
    hasPct,
    clampedPct,
    segments,
    splitGatePts,
    subRailPts,
    overdriveRailPts,
    ticks,
    minorTicks,
    compactionGate,
    needle,
  };
}

/**
 * Vector stepped bulkhead seam geometry for the Monolithic FCS Visor.
 * Bridges the upper Reactor vernier (`upperSplitPct`, default 40%) diagonally
 * into the lower Coaxial Bus / Kinetic Scope axis (`lowerSplitPct`, default 50%).
 */
export function buildMonolithicFcsSeamGeometry({
  upperSplitPct = 40,
  lowerSplitPct = 50,
} = {}) {
  const u =
    typeof upperSplitPct === "number" && Number.isFinite(upperSplitPct)
      ? Math.max(20, Math.min(60, upperSplitPct))
      : 40;
  const l =
    typeof lowerSplitPct === "number" && Number.isFinite(lowerSplitPct)
      ? Math.max(u + 4, Math.min(80, lowerSplitPct))
      : 50;
  const bevelEnd = Number(Math.min(l, u + 4.5).toFixed(2));
  return {
    upperJointXPct: u,
    lowerJointXPct: l,
    bevelEndXPct: bevelEnd,
    primaryPts: [
      ["0.40%", "14.00%"],
      [`${u.toFixed(2)}%`, "14.00%"],
      [`${bevelEnd.toFixed(2)}%`, "86.00%"],
      ["99.60%", "86.00%"],
    ],
    accentBridgePts: [
      [`${Math.max(0, u - 3).toFixed(2)}%`, "14.00%"],
      [`${u.toFixed(2)}%`, "14.00%"],
      [`${bevelEnd.toFixed(2)}%`, "86.00%"],
      [`${l.toFixed(2)}%`, "86.00%"],
    ],
  };
}

/**
 * Discrete 4-cell TTFT latency health indicator for the Fused Kinetic Scope HUD.
 */
export function computeTtftHealthCells(ttftMs, count = 4) {
  const n = Math.max(2, Math.min(8, Math.floor(Number(count) || 4)));
  if (typeof ttftMs !== "number" || !Number.isFinite(ttftMs) || ttftMs < 0) {
    return { active: false, count: n, litCount: 0, tone: "dim" };
  }
  if (ttftMs <= 800) {
    return { active: true, count: n, litCount: n, tone: "cool" };
  }
  if (ttftMs <= 1800) {
    return { active: true, count: n, litCount: Math.max(1, n - 1), tone: "cool" };
  }
  if (ttftMs <= 3500) {
    return { active: true, count: n, litCount: Math.max(1, Math.ceil(n * 0.5)), tone: "steel" };
  }
  return { active: true, count: n, litCount: 1, tone: "warn" };
}

/**
 * Pure polar-to-percentage geometry builder for the Eccentric 3-Ring Mecha Gyro Core
 * + 4 curve-hugging 45° vector HUD callout leader lines (Plan B).
 *
 * Maps all vector coordinates into an exact fixed-pixel `[canvasW × chamberH]` box so circles
 * remain 100% isotropic (zero oval distortion) at every sidebar width.
 */
export function buildEccentricGyroCoreGeometry({
  pct = null,
  compactAtPct = null,
  toCompactPct = null,
  compactMode = false,
  visorWidth = null,
} = {}) {
  const isLarge =
    !compactMode && typeof visorWidth === "number" && Number.isFinite(visorWidth) && visorWidth >= 272;
  const chamberH = compactMode ? 136 : isLarge ? 164 : 150;
  const cx = compactMode ? 64 : isLarge ? 83 : 73;
  const cy = compactMode ? 68 : isLarge ? 81 : 75;
  const outerR = compactMode ? 57.5 : isLarge ? 73.0 : 65.0;
  const canvasW = compactMode ? 140 : isLarge ? 178 : 158;

  const startDeg = 132;
  const totalSweepDeg = 276; // 132° -> 408° (48°), symmetric 84° open bottom throat
  const kneePct = 50;
  const kneeS = 0.74; // 0..50% gets 74% of angular sweep (204.2°), 50..100% gets 26% (71.8°)

  const hasPct = typeof pct === "number" && Number.isFinite(pct);
  const clampedPct = hasPct ? Math.max(0, Math.min(100, pct)) : 0;
  const gatePct =
    typeof compactAtPct === "number" && Number.isFinite(compactAtPct) && compactAtPct > 0
      ? compactAtPct
      : 50;

  const mapPctToS = (val) => {
    const p = Math.max(0, Math.min(100, Number(val) || 0));
    if (p <= kneePct) return (p / kneePct) * kneeS;
    return kneeS + ((p - kneePct) / (100 - kneePct)) * (1 - kneeS);
  };
  const degAtS = (s) => startDeg + s * totalSweepDeg;
  const degAtPct = (val) => degAtS(mapPctToS(val));

  const ptAt = (r, deg) => {
    const rad = (deg * Math.PI) / 180;
    const x = cx + r * Math.cos(rad);
    const y = cy + r * Math.sin(rad);
    return [`${((x / canvasW) * 100).toFixed(2)}%`, `${((y / chamberH) * 100).toFixed(2)}%`];
  };
  const pxAt = (r, deg) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  };

  const buildArcQuad = (rInner, rOuter, d0, d1) => {
    const dm = (d0 + d1) * 0.5;
    return [
      ptAt(rInner, d0),
      ptAt(rInner, dm),
      ptAt(rInner, d1),
      ptAt(rOuter, d1),
      ptAt(rOuter, dm),
      ptAt(rOuter, d0),
    ];
  };

  const buildArcPolyline = (r, d0, d1, steps = 16) => {
    const n = Math.max(2, steps);
    const pts = [];
    for (let i = 0; i <= n; i++) {
      pts.push(ptAt(r, d0 + ((d1 - d0) * i) / n));
    }
    return pts;
  };

  const zoneForPct = (val) => {
    if (val >= gatePct) return "critical";
    if (val >= gatePct * 0.78) return "elevated";
    return "nominal";
  };

  // Ring 2: 28 Radial Trapezoid Armor Power Plates (21 fine + 7 coarse overdrive)
  const fineCount = 21;
  const coarseCount = 7;
  const powerRIn = outerR * 0.765;
  const powerROut = outerR * 0.915;
  const overdriveROut = outerR * 0.935;
  const fineEndDeg = degAtS(kneeS) - 1.6;
  const coarseStartDeg = degAtS(kneeS) + 1.6;
  const endDeg = startDeg + totalSweepDeg;
  const segments = [];

  for (let i = 0; i < fineCount; i++) {
    const p0 = (i / fineCount) * kneePct;
    const p1 = ((i + 1) / fineCount) * kneePct;
    const pMid = (p0 + p1) * 0.5;
    const span = fineEndDeg - startDeg;
    const d0 = startDeg + (i / fineCount) * span + 0.65;
    const d1 = startDeg + ((i + 1) / fineCount) * span - 0.65;
    const zone = zoneForPct(pMid);
    const fillRatio = !hasPct
      ? 0
      : clampedPct >= p1
        ? 1
        : clampedPct <= p0
          ? 0
          : (clampedPct - p0) / (p1 - p0);
    segments.push({
      index: i,
      coarse: false,
      zone,
      fillRatio,
      lit: hasPct && clampedPct > 0 && fillRatio > 0,
      poly: buildArcQuad(powerRIn, powerROut, d0, d1),
    });
  }

  for (let j = 0; j < coarseCount; j++) {
    const p0 = kneePct + (j / coarseCount) * (100 - kneePct);
    const p1 = kneePct + ((j + 1) / coarseCount) * (100 - kneePct);
    const pMid = (p0 + p1) * 0.5;
    const span = endDeg - coarseStartDeg;
    const d0 = coarseStartDeg + (j / coarseCount) * span + 0.9;
    const d1 = coarseStartDeg + ((j + 1) / coarseCount) * span - 0.9;
    const zone = zoneForPct(pMid);
    const fillRatio = !hasPct
      ? 0
      : clampedPct >= p1
        ? 1
        : clampedPct <= p0
          ? 0
          : (clampedPct - p0) / (p1 - p0);
    segments.push({
      index: fineCount + j,
      coarse: true,
      zone,
      fillRatio,
      lit: hasPct && clampedPct > 0 && fillRatio > 0,
      poly: buildArcQuad(powerRIn, overdriveROut, d0, d1),
    });
  }

  // Ring 3: 12 Concentric Curved TO CMP Depleting Fuel Plates (6 + bank gap + 6)
  const fuelRIn = outerR * 0.635;
  const fuelROut = outerR * 0.71;
  const fuelCellsModel =
    typeof toCompactPct === "number" && Number.isFinite(toCompactPct)
      ? buildHeadroomFuelCells(toCompactPct, 12)
      : buildHeadroomFuelCells(0, 12).map((c) => ({ ...c, full: false, partial: false, fillRatio: 0 }));
  const bankGapDeg = 3.6;
  const halfSweep = (totalSweepDeg - bankGapDeg) * 0.5;
  const fuelSegments = fuelCellsModel.map((cell, idx) => {
    const inRightBank = idx >= 6;
    const localIdx = inRightBank ? idx - 6 : idx;
    const bankBase = inRightBank ? startDeg + halfSweep + bankGapDeg : startDeg;
    const d0 = bankBase + (localIdx / 6) * halfSweep + 0.85;
    const d1 = bankBase + ((localIdx + 1) / 6) * halfSweep - 0.85;
    const dFill = cell.partial ? d0 + (d1 - d0) * Math.max(0.18, cell.fillRatio) : d1;
    return {
      index: idx,
      full: cell.full,
      partial: cell.partial,
      empty: cell.empty,
      fillRatio: cell.fillRatio,
      trackPoly: buildArcQuad(fuelRIn, fuelROut, d0, d1),
      fillPoly: cell.full || cell.partial ? buildArcQuad(fuelRIn, fuelROut, d0, dFill) : null,
    };
  });

  // Ring 1: Interrupted Outer Ballistic Compass Arcs + Inner Lens Reticle + Ticks
  const bezelArcs = [
    buildArcPolyline(outerR, 132, 206, 12),
    buildArcPolyline(outerR, 214, 333, 18),
    buildArcPolyline(outerR, 345, 408, 10),
  ];
  const innerLensArc = buildArcPolyline(outerR * 0.555, 0, 360, 28);

  const splitDeg = degAtS(kneeS);
  const splitGatePts = [ptAt(powerRIn - 2, splitDeg), ptAt(outerR + 2.5, splitDeg)];

  const majorPcts = [0, 10, 20, 30, 40, 50, 75, 100];
  const ticks = majorPcts.map((p) => {
    const d = degAtPct(p);
    const [lx, ly] = pxAt(outerR + 5.8, d);
    return {
      pct: p,
      deg: d,
      pts: [ptAt(outerR - 2.2, d), ptAt(outerR + 2.2, d)],
      labelXPx: Number(lx.toFixed(1)),
      labelYPx: Number(ly.toFixed(1)),
    };
  });
  const minorPcts = [5, 15, 25, 35, 45];
  const minorTicks = minorPcts.map((p) => {
    const d = degAtPct(p);
    return {
      pct: p,
      deg: d,
      pts: [ptAt(outerR - 1.3, d), ptAt(outerR + 1.0, d)],
    };
  });

  // Dynamic Compaction Gate Radial Claw
  let compactionGate = null;
  if (
    typeof compactAtPct === "number" &&
    Number.isFinite(compactAtPct) &&
    compactAtPct > 5 &&
    compactAtPct <= 95
  ) {
    const gDeg = degAtPct(compactAtPct);
    const [gx, gy] = pxAt(outerR + 3.2, gDeg);
    compactionGate = {
      pct: compactAtPct,
      deg: gDeg,
      pts: [ptAt(fuelRIn - 1.5, gDeg), ptAt(outerR + 2.8, gDeg)],
      pinXPx: Number(gx.toFixed(1)),
      pinYPx: Number(gy.toFixed(1)),
    };
  }

  // Radial Laser Needle Blade
  let needle = null;
  if (hasPct && clampedPct > 0) {
    const nDeg = degAtPct(clampedPct);
    const [nx, ny] = pxAt((powerRIn + powerROut) * 0.5, nDeg);
    needle = {
      deg: nDeg,
      pts: [ptAt(fuelRIn - 2.5, nDeg), ptAt(outerR + 2.4, nDeg)],
      xPx: Number(nx.toFixed(1)),
      yPx: Number(ny.toFixed(1)),
    };
  }

  // 4 Curve-Hugging 45° Vector HUD Callout Leader Lines (exact Euclidean circle intersection)
  const anchorR = outerR + 1.2;
  const rowHeightPx = compactMode ? 26 : isLarge ? 31 : 29;
  const shelfYs = compactMode
    ? [30, 62, 95, 127]
    : isLarge
      ? [36, 75, 114, 153]
      : [33, 69, 105, 140];
  const keys = ["burn", "cache", "thrpt", "ttft"];

  const callouts = keys.map((key, idx) => {
    const shelfY = shelfYs[idx];
    let ptsPx;
    let anchorX;
    let anchorY;
    let elbowX;

    if (idx < 3) {
      const diag = idx === 0 ? 8 : 6.5;
      anchorY = shelfY - diag;
      const dy = anchorY - cy;
      const dx = Math.sqrt(Math.max(16, anchorR * anchorR - dy * dy));
      anchorX = cx + dx;
      elbowX = Math.round(anchorX + diag);
      ptsPx = [
        [anchorX, anchorY],
        [elbowX, shelfY],
      ];
    } else {
      // Bottom-right jaw: anchor near the 48° terminal lug, dogleg cleanly to match Tier 0 symmetry
      const [lugX, lugY] = pxAt(anchorR, endDeg);
      anchorX = lugX;
      anchorY = lugY;
      const diag = Math.max(4, shelfY - lugY);
      elbowX = Math.round(lugX + Math.min(10, diag * 0.55));
      ptsPx = [
        [lugX, lugY],
        [elbowX, shelfY],
      ];
    }

    const stubPts = ptsPx.map(([x, y]) => [
      `${((x / canvasW) * 100).toFixed(2)}%`,
      `${((y / chamberH) * 100).toFixed(2)}%`,
    ]);

    return {
      key,
      index: idx,
      anchorXPx: Number(anchorX.toFixed(1)),
      anchorYPx: Number(anchorY.toFixed(1)),
      elbowXPx: elbowX,
      shelfYPx: shelfY,
      rowTopPx: shelfY - rowHeightPx,
      rowHeightPx,
      leftPx: elbowX,
      stubPts,
    };
  });

  return {
    sizeTier: compactMode ? "sm" : isLarge ? "lg" : "md",
    chamberH,
    canvasW,
    cx,
    cy,
    outerR,
    powerRIn,
    powerROut,
    fuelRIn,
    fuelROut,
    startDeg,
    totalSweepDeg,
    hasPct,
    clampedPct,
    gatePct,
    segments,
    fuelSegments,
    bezelArcs,
    innerLensArc,
    splitGatePts,
    ticks,
    minorTicks,
    compactionGate,
    needle,
    callouts,
  };
}

/**
 * Pure polar-to-percentage geometry builder for the Centered Panoramic Bi-Wing Mecha Gyro
 * (`((  ◯  ))` centered 3-ring isotropic reactor + twin lateral pitch-ladder wings +
 * 4 radial X-reticle corner aiming ticks).
 */
export function buildCenteredBiWingGyroGeometry({
  pct = null,
  compactAtPct = null,
  toCompactPct = null,
  visorWidth = 260,
} = {}) {
  const safeW =
    typeof visorWidth === "number" && Number.isFinite(visorWidth) && visorWidth > 80
      ? visorWidth
      : 260;
  const sizeTier = safeW < 242 ? "sm" : safeW >= 274 ? "lg" : "md";

  const chamberH = sizeTier === "sm" ? 152 : sizeTier === "lg" ? 180 : 166;
  const outerR = sizeTier === "sm" ? 60.5 : sizeTier === "lg" ? 75.0 : 68.0;
  const wingR1 = outerR + (sizeTier === "sm" ? 9.5 : sizeTier === "lg" ? 12.5 : 11.0);
  const wingR2 = outerR + (sizeTier === "sm" ? 17.5 : sizeTier === "lg" ? 22.5 : 19.5);
  // Full-width isotropic vector canvas (`canvasW = safeW`) so outer polar radar arcs
  // and horizon extensions span the entire visor backdrop seamlessly without clipping!
  const canvasW = Math.max(160, Math.round(safeW));
  const cx = canvasW * 0.5;
  const cy = chamberH * 0.5;

  const startDeg = 132;
  const totalSweepDeg = 276; // 132° -> 408° (48°), symmetric 84° bottom aperture throat
  const kneePct = 50;
  const kneeS = 0.74;

  const hasPct = typeof pct === "number" && Number.isFinite(pct);
  const clampedPct = hasPct ? Math.max(0, Math.min(100, pct)) : 0;
  const gatePct =
    typeof compactAtPct === "number" && Number.isFinite(compactAtPct) && compactAtPct > 0
      ? compactAtPct
      : 50;

  const mapPctToS = (val) => {
    const p = Math.max(0, Math.min(100, Number(val) || 0));
    if (p <= kneePct) return (p / kneePct) * kneeS;
    return kneeS + ((p - kneePct) / (100 - kneePct)) * (1 - kneeS);
  };
  const degAtS = (s) => startDeg + s * totalSweepDeg;
  const degAtPct = (val) => degAtS(mapPctToS(val));

  const ptAt = (r, deg) => {
    const rad = (deg * Math.PI) / 180;
    const x = cx + r * Math.cos(rad);
    const y = cy + r * Math.sin(rad);
    return [`${((x / canvasW) * 100).toFixed(2)}%`, `${((y / chamberH) * 100).toFixed(2)}%`];
  };
  const pxAt = (r, deg) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  };

  const buildArcQuad = (rInner, rOuter, d0, d1) => {
    const dm = (d0 + d1) * 0.5;
    return [
      ptAt(rInner, d0),
      ptAt(rInner, dm),
      ptAt(rInner, d1),
      ptAt(rOuter, d1),
      ptAt(rOuter, dm),
      ptAt(rOuter, d0),
    ];
  };

  const buildArcPolyline = (r, d0, d1, steps = 16) => {
    const n = Math.max(2, steps);
    const pts = [];
    for (let i = 0; i <= n; i++) {
      pts.push(ptAt(r, d0 + ((d1 - d0) * i) / n));
    }
    return pts;
  };

  const zoneForPct = (val) => {
    if (val >= gatePct) return "critical";
    if (val >= gatePct * 0.78) return "elevated";
    return "nominal";
  };

  // Ring 2: 28 Muscular Radial Trapezoid Armor Plates (21 fine + 7 coarse overdrive)
  const fineCount = 21;
  const coarseCount = 7;
  const powerRIn = outerR * 0.755;
  const powerROut = outerR * 0.92;
  const overdriveROut = outerR * 0.94;
  const fineEndDeg = degAtS(kneeS) - 1.6;
  const coarseStartDeg = degAtS(kneeS) + 1.6;
  const endDeg = startDeg + totalSweepDeg;
  const segments = [];

  for (let i = 0; i < fineCount; i++) {
    const p0 = (i / fineCount) * kneePct;
    const p1 = ((i + 1) / fineCount) * kneePct;
    const pMid = (p0 + p1) * 0.5;
    const span = fineEndDeg - startDeg;
    const d0 = startDeg + (i / fineCount) * span + 0.65;
    const d1 = startDeg + ((i + 1) / fineCount) * span - 0.65;
    const zone = zoneForPct(pMid);
    const fillRatio = !hasPct
      ? 0
      : clampedPct >= p1
        ? 1
        : clampedPct <= p0
          ? 0
          : (clampedPct - p0) / (p1 - p0);
    segments.push({
      index: i,
      coarse: false,
      zone,
      fillRatio,
      lit: hasPct && clampedPct > 0 && fillRatio > 0,
      poly: buildArcQuad(powerRIn, powerROut, d0, d1),
    });
  }

  for (let j = 0; j < coarseCount; j++) {
    const p0 = kneePct + (j / coarseCount) * (100 - kneePct);
    const p1 = kneePct + ((j + 1) / coarseCount) * (100 - kneePct);
    const pMid = (p0 + p1) * 0.5;
    const span = endDeg - coarseStartDeg;
    const d0 = coarseStartDeg + (j / coarseCount) * span + 0.9;
    const d1 = coarseStartDeg + ((j + 1) / coarseCount) * span - 0.9;
    const zone = zoneForPct(pMid);
    const fillRatio = !hasPct
      ? 0
      : clampedPct >= p1
        ? 1
        : clampedPct <= p0
          ? 0
          : (clampedPct - p0) / (p1 - p0);
    segments.push({
      index: fineCount + j,
      coarse: true,
      zone,
      fillRatio,
      lit: hasPct && clampedPct > 0 && fillRatio > 0,
      poly: buildArcQuad(powerRIn, overdriveROut, d0, d1),
    });
  }

  // Ring 3: 12 Concentric Curved TO CMP Depleting Fuel Plates (6 + bank gap + 6)
  const fuelRIn = outerR * 0.62;
  const fuelROut = outerR * 0.7;
  const fuelCellsModel =
    typeof toCompactPct === "number" && Number.isFinite(toCompactPct)
      ? buildHeadroomFuelCells(toCompactPct, 12)
      : buildHeadroomFuelCells(0, 12).map((c) => ({ ...c, full: false, partial: false, fillRatio: 0 }));
  const bankGapDeg = 3.6;
  const halfSweep = (totalSweepDeg - bankGapDeg) * 0.5;
  const fuelSegments = fuelCellsModel.map((cell, idx) => {
    const inRightBank = idx >= 6;
    const localIdx = inRightBank ? idx - 6 : idx;
    const bankBase = inRightBank ? startDeg + halfSweep + bankGapDeg : startDeg;
    const d0 = bankBase + (localIdx / 6) * halfSweep + 0.85;
    const d1 = bankBase + ((localIdx + 1) / 6) * halfSweep - 0.85;
    const dFill = cell.partial ? d0 + (d1 - d0) * Math.max(0.18, cell.fillRatio) : d1;
    return {
      index: idx,
      full: cell.full,
      partial: cell.partial,
      empty: cell.empty,
      fillRatio: cell.fillRatio,
      trackPoly: buildArcQuad(fuelRIn, fuelROut, d0, d1),
      fillPoly: cell.full || cell.partial ? buildArcQuad(fuelRIn, fuelROut, d0, dFill) : null,
    };
  });

  // Ring 1: Interrupted Outer Ballistic Compass Bezel + Inner Lens Ring
  const bezelArcs = [
    buildArcPolyline(outerR, 132, 206, 12),
    buildArcPolyline(outerR, 214, 333, 18),
    buildArcPolyline(outerR, 345, 408, 10),
  ];
  const innerLensArc = buildArcPolyline(outerR * 0.54, 0, 360, 28);

  // Smoked-Obsidian Optical Core Shield disk (`r = outerR + 2.8`) that masks the
  // through-passing holographic waveform behind the Gyro Core for crystal-clear contrast
  const coreShieldPoly = buildArcPolyline(outerR + 2.8, 0, 350, 35);

  // Outer Polar Radar Range Arcs & Azimuth Rays etched into the left/right visor backdrop
  const radarR1 = outerR + (sizeTier === "sm" ? 28 : sizeTier === "lg" ? 36 : 32);
  const radarR2 = outerR + (sizeTier === "sm" ? 41 : sizeTier === "lg" ? 53 : 47);
  const radarRingArcs = [
    buildArcPolyline(radarR1, 148, 212, 14),
    buildArcPolyline(radarR1, 328, 392, 14),
    buildArcPolyline(radarR2, 156, 204, 12),
    buildArcPolyline(radarR2, 336, 384, 12),
  ];
  const azimuthRays = [160, 200, 340, 20].map((d) => [
    ptAt(wingR2 + 3, d),
    ptAt(radarR2 + 6, d),
  ]);
  // Interrupted Artificial Horizon Wing Extensions bridging `wingR2` out to the Vertical HUD Tapes
  const tapeInsetPx = 21;
  const leftHorizonStartX = Math.max(tapeInsetPx, cx - radarR2 - 14);
  const rightHorizonEndX = Math.min(canvasW - tapeInsetPx, cx + radarR2 + 14);
  const leftWingOuterX = cx - (wingR2 + 4.5);
  const rightWingOuterX = cx + (wingR2 + 4.5);
  const horizonWingLines = [];
  if (leftWingOuterX - leftHorizonStartX > 6) {
    horizonWingLines.push([
      [`${((leftHorizonStartX / canvasW) * 100).toFixed(2)}%`, "50.00%"],
      [`${((leftWingOuterX / canvasW) * 100).toFixed(2)}%`, "50.00%"],
    ]);
  }
  if (rightHorizonEndX - rightWingOuterX > 6) {
    horizonWingLines.push([
      [`${((rightWingOuterX / canvasW) * 100).toFixed(2)}%`, "50.00%"],
      [`${((rightHorizonEndX / canvasW) * 100).toFixed(2)}%`, "50.00%"],
    ]);
  }

  // Twin Symmetric Lateral Bi-Wing Brackets `((  ◯  ))` (equatorial ±22° / ±13°, clear of 4 corners)
  const wingInnerArcs = [
    buildArcPolyline(wingR1, 158, 202, 10),
    buildArcPolyline(wingR1, 338, 382, 10),
  ];
  const wingOuterArcs = [
    buildArcPolyline(wingR2, 167, 193, 8),
    buildArcPolyline(wingR2, 347, 373, 8),
  ];
  const wingPitchTicks = [];
  for (const baseDeg of [180, 360]) {
    for (const offset of [-14, 0, 14]) {
      const d = baseDeg + offset;
      const isHorizon = offset === 0;
      wingPitchTicks.push({
        isHorizon,
        pts: [
          ptAt(wingR1 - (isHorizon ? 3.2 : 2.0), d),
          ptAt(isHorizon ? wingR2 + 4.2 : wingR1 + 2.2, d),
        ],
      });
    }
  }

  // 4 Radial X-Reticle Corner Sight Ticks pointing toward TL / TR / BL / BR corner callouts
  const cornerSightAngles = [
    { key: "burn", deg: 222 },
    { key: "cache", deg: 318 },
    { key: "thrpt", deg: 138 },
    { key: "ttft", deg: 42 },
  ];
  const cornerSights = cornerSightAngles.map((cs) => ({
    key: cs.key,
    deg: cs.deg,
    pts: [ptAt(outerR + 3.5, cs.deg), ptAt(outerR + 10.5, cs.deg)],
  }));

  const splitDeg = degAtS(kneeS);
  const splitGatePts = [ptAt(powerRIn - 2, splitDeg), ptAt(outerR + 2.5, splitDeg)];

  const majorPcts = [0, 10, 20, 30, 40, 50, 75, 100];
  const ticks = majorPcts.map((p) => {
    const d = degAtPct(p);
    const [lx, ly] = pxAt(outerR + 5.8, d);
    return {
      pct: p,
      deg: d,
      pts: [ptAt(outerR - 2.2, d), ptAt(outerR + 2.2, d)],
      labelXPx: Number(lx.toFixed(1)),
      labelYPx: Number(ly.toFixed(1)),
    };
  });
  const minorPcts = [5, 15, 25, 35, 45];
  const minorTicks = minorPcts.map((p) => {
    const d = degAtPct(p);
    return {
      pct: p,
      deg: d,
      pts: [ptAt(outerR - 1.3, d), ptAt(outerR + 1.0, d)],
    };
  });

  // Dynamic Compaction Gate Radial Locking Claw
  let compactionGate = null;
  if (
    typeof compactAtPct === "number" &&
    Number.isFinite(compactAtPct) &&
    compactAtPct > 5 &&
    compactAtPct <= 95
  ) {
    const gDeg = degAtPct(compactAtPct);
    const [gx, gy] = pxAt(outerR + 3.2, gDeg);
    compactionGate = {
      pct: compactAtPct,
      deg: gDeg,
      pts: [ptAt(fuelRIn - 1.5, gDeg), ptAt(outerR + 2.8, gDeg)],
      pinXPx: Number(gx.toFixed(1)),
      pinYPx: Number(gy.toFixed(1)),
    };
  }

  // Radial Laser Needle Blade
  let needle = null;
  if (hasPct && clampedPct > 0) {
    const nDeg = degAtPct(clampedPct);
    const [nx, ny] = pxAt((powerRIn + powerROut) * 0.5, nDeg);
    needle = {
      deg: nDeg,
      pts: [ptAt(fuelRIn - 2.5, nDeg), ptAt(outerR + 2.6, nDeg)],
      xPx: Number(nx.toFixed(1)),
      yPx: Number(ny.toFixed(1)),
    };
  }

  return {
    sizeTier,
    chamberH,
    canvasW,
    cx,
    cy,
    outerR,
    wingR1,
    wingR2,
    powerRIn,
    powerROut,
    fuelRIn,
    fuelROut,
    startDeg,
    totalSweepDeg,
    hasPct,
    clampedPct,
    gatePct,
    segments,
    fuelSegments,
    bezelArcs,
    innerLensArc,
    coreShieldPoly,
    radarRingArcs,
    azimuthRays,
    horizonWingLines,
    wingInnerArcs,
    wingOuterArcs,
    wingPitchTicks,
    cornerSights,
    splitGatePts,
    ticks,
    minorTicks,
    compactionGate,
    needle,
  };
}

/**
 * Pure unipolar real throughput history series for the Left Wing `TX RATE` plot.
 * Zero fake sine modulation and zero edge tapering — every vertex represents a real
 * sample from `speedHistory` (plus optional live `tokPerSec` appended at the right edge).
 */
export function buildWingTxRateSeries(
  speedHistory,
  liveSpeed = null,
  referencePeak = null,
  maxPoints = 22,
) {
  const limit = Math.max(4, Math.min(48, Math.floor(Number(maxPoints) || 22)));
  const raw = Array.isArray(speedHistory)
    ? speedHistory.filter((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)
    : [];
  const hasLive = typeof liveSpeed === "number" && Number.isFinite(liveSpeed) && liveSpeed > 0;
  const combined = hasLive ? [...raw, liveSpeed] : raw;
  const samples = combined.slice(-limit);
  const hasPositive = samples.some((v) => v > 0);
  if (samples.length === 0 || !hasPositive) {
    return {
      hasSignal: false,
      samples: [],
      normalized: [],
      peak: 0,
      latest: 0,
      latestNorm: 0,
      pointCount: 0,
    };
  }
  const sampleMax = Math.max(...samples);
  const refPeak =
    typeof referencePeak === "number" && Number.isFinite(referencePeak) && referencePeak > 0
      ? referencePeak
      : 0;
  const peak = Math.max(1, sampleMax, refPeak);
  const normalized = samples.map((v) => Math.max(0, Math.min(1, v / peak)));
  const latest = samples[samples.length - 1];
  return {
    hasSignal: true,
    samples,
    normalized,
    peak,
    latest,
    latestNorm: normalized[normalized.length - 1],
    pointCount: samples.length,
  };
}

/**
 * Pure time-proportional digital logic analyzer trace for the Right Wing `PHASE PULSE` plot.
 * Maps real `cockpit.phaseHistory` segments to discrete horizontal rails:
 *   idle (0.06) < thinking (0.24) < tool (0.58) < compacting (0.76) < streaming (0.90) < blocked (0.98)
 */
export function buildWingPhaseLogicTrace(
  phaseHistory,
  currentPhase = "idle",
  activeToolName = null,
  now = Date.now(),
  maxSegments = 16,
) {
  const ts = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
  const limit = Math.max(4, Math.min(28, Math.floor(Number(maxSegments) || 16)));
  const levelForPhase = (p) => {
    const k = String(p || "idle").toLowerCase();
    if (k === "blocked") return 0.98;
    if (k === "streaming") return 0.90;
    if (k === "compacting") return 0.76;
    if (k === "tool") return 0.58;
    if (k === "thinking") return 0.24;
    return 0.06;
  };
  const labelForItem = (item) => {
    const k = String(item.phase || "idle").toLowerCase();
    if (k === "tool" && item.toolName) return String(item.toolName).toUpperCase().slice(0, 10);
    if (k === "streaming") return "STREAM";
    if (k === "thinking") return "THINK";
    if (k === "compacting") return "CMPCT";
    if (k === "blocked") return "ASK";
    return "IDLE";
  };

  const rawItems = Array.isArray(phaseHistory)
    ? phaseHistory
        .filter((it) => it && typeof it === "object" && typeof it.phase === "string")
        .map((it) => {
          const phase = String(it.phase).toLowerCase();
          const start =
            typeof it.startedAt === "number" && Number.isFinite(it.startedAt)
              ? it.startedAt
              : ts - 1000;
          const end =
            typeof it.endedAt === "number" && Number.isFinite(it.endedAt)
              ? Math.max(start, it.endedAt)
              : Math.max(start, ts);
          return {
            phase,
            toolName: it.toolName ? String(it.toolName) : null,
            startedAt: start,
            endedAt: end,
            durationMs: Math.max(120, end - start),
          };
        })
    : [];

  let items = rawItems.slice(-limit);
  const curKey = String(currentPhase || "idle").toLowerCase();
  const last = items[items.length - 1];
  if (
    curKey !== "idle" &&
    (!last || (last.phase !== curKey && last.endedAt < ts - 250))
  ) {
    items.push({
      phase: curKey,
      toolName: activeToolName ? String(activeToolName) : null,
      startedAt: ts - 600,
      endedAt: ts,
      durationMs: 600,
    });
    if (items.length > limit) items = items.slice(-limit);
  }

  if (items.length === 0) {
    return {
      hasSignal: false,
      segments: [],
      count: 0,
      latestPhase: "idle",
      tooltip: "Phase logic trace · Standby",
    };
  }

  // Softly compress duration (`pow(ms, 0.55)`) so brief 150ms tool bursts remain legible
  // alongside multi-second thinking/streaming spans while preserving relative duration order.
  const weights = items.map((it) => Math.max(14, Math.pow(it.durationMs, 0.55)));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const minW = Math.min(0.055, 0.65 / items.length);
  const rawWidths = weights.map((w) => Math.max(minW, w / totalWeight));
  const widthSum = rawWidths.reduce((a, b) => a + b, 0) || 1;

  let cursor = 0;
  const segments = items.map((it, idx) => {
    const w = rawWidths[idx] / widthSum;
    const u0 = cursor;
    const u1 = idx === items.length - 1 ? 1.0 : Math.min(1.0, cursor + w);
    cursor = u1;
    const label = labelForItem(it);
    return {
      phase: it.phase,
      toolName: it.toolName,
      label,
      durationMs: it.durationMs,
      level: levelForPhase(it.phase),
      u0: Number(u0.toFixed(4)),
      u1: Number(u1.toFixed(4)),
    };
  });

  const summary = segments
    .slice(-5)
    .map((s) => `${s.label} ${(s.durationMs / 1000).toFixed(1)}s`)
    .join(" → ");

  return {
    hasSignal: true,
    segments,
    count: segments.length,
    latestPhase: segments[segments.length - 1].phase,
    tooltip: `Phase pulse (old → new): ${summary}`,
  };
}

// ── HARNESS // UNIT BAY 2.0: Swarm Prefix, Adaptive Pod Grid, DAG Stages & Telemetry ──

/**
 * Extract a delimiter-bounded common prefix across a swarm of worker labels
 * (e.g. `["ef-audit-sched-clock", "ef-audit-pool-reset"]` -> prefix `"EF-AUDIT"`,
 * suffixes `["sched-clock", "pool-reset"]`) so pods and sequencer lanes stay legible.
 */
export function extractSwarmCommonPrefix(rawLabels = []) {
  const list = Array.isArray(rawLabels) ? rawLabels.map((s) => String(s ?? "").trim()) : [];
  if (list.length < 2) {
    return { prefix: null, rawPrefix: "", labels: list };
  }

  const nonEmpty = list.filter(Boolean);
  if (nonEmpty.length < 2) {
    return { prefix: null, rawPrefix: "", labels: list };
  }

  // Tokenize each label into prefix candidates ending on a clean delimiter (`-`, `_`, `/`, `:`, ` `)
  const candidateCounts = new Map();
  const DELIM_RE = /[-_/: ]+/g;
  for (const label of nonEmpty) {
    const seen = new Set();
    DELIM_RE.lastIndex = 0;
    let m;
    while ((m = DELIM_RE.exec(label)) !== null) {
      const endIdx = m.index + m[0].length;
      const head = label.slice(0, m.index).trim();
      const tail = label.slice(endIdx).trim();
      if (head.length < 3 || tail.length < 2) continue;
      const rawCand = label.slice(0, endIdx);
      const norm = rawCand.toLowerCase();
      if (seen.has(norm)) continue;
      seen.add(norm);
      const prev = candidateCounts.get(norm);
      if (prev) {
        prev.count += 1;
      } else {
        candidateCounts.set(norm, { raw: rawCand, head, count: 1 });
      }
    }
  }

  const minMatches = Math.max(2, Math.ceil(nonEmpty.length * 0.6));
  let best = null;
  for (const entry of candidateCounts.values()) {
    if (entry.count < minMatches) continue;
    if (
      !best ||
      entry.raw.length > best.raw.length ||
      (entry.raw.length === best.raw.length && entry.count > best.count)
    ) {
      best = entry;
    }
  }

  if (!best) {
    return { prefix: null, rawPrefix: "", labels: list };
  }

  const normBest = best.raw.toLowerCase();
  const stripped = list.map((lbl) => {
    if (lbl.toLowerCase().startsWith(normBest)) {
      const rest = lbl.slice(best.raw.length).trim();
      if (rest.length >= 2) return rest;
    }
    return lbl;
  });

  return {
    prefix: best.head.toUpperCase(),
    rawPrefix: best.raw,
    labels: stripped,
  };
}

/**
 * Choose adaptive column count for HARNESS // UNIT BAY chamfered armor pods:
 * - 1 worker -> 1 full-width hero pod
 * - 2..6 workers -> 2-column tactical armor pods
 * - 7+ workers -> 3-column high-density micro-pods (when width >= 235px)
 */
export function computeHarnessPodGridColumns(workerCount, chamberWidth = 260) {
  const n = Number.isFinite(Number(workerCount)) ? Math.floor(Number(workerCount)) : 0;
  const w =
    typeof chamberWidth === "number" && Number.isFinite(chamberWidth) && chamberWidth > 0
      ? chamberWidth
      : 260;
  if (n <= 1) return 1;
  if (n >= 7) return w >= 235 ? 3 : 2;
  return w < 190 ? 1 : 2;
}

/**
 * Parse a worker's active tool (handling both structured `{ name, target }`
 * and legacy single-string `"read EffectProcessStepBase.cs"` / `"$ npm test"`).
 */
export function formatPodToolBadge(worker) {
  const activeTool = worker?.cockpit?.activeTool ?? null;
  if (activeTool && typeof activeTool.name === "string" && activeTool.name.trim()) {
    const rawName = activeTool.name.trim();
    let verb = rawName;
    let target =
      typeof activeTool.target === "string" && activeTool.target.trim()
        ? activeTool.target.trim()
        : null;
    if (!target) {
      if (rawName.startsWith("$ ")) {
        verb = "bash";
        target = rawName.slice(2).trim() || null;
      } else {
        const sp = rawName.indexOf(" ");
        if (sp > 0) {
          verb = rawName.slice(0, sp).trim();
          target = rawName.slice(sp + 1).trim() || null;
        }
      }
    }
    const lower = verb.toLowerCase();
    const shortVerb =
      lower === "verify/merge"
        ? "VERIFY"
        : lower === "herdr_report"
          ? "REPORT"
          : lower === "herdr_dispatch"
            ? "DISPATCH"
            : lower === "powershell"
              ? "SHELL"
              : verb.toUpperCase().slice(0, 8);
    const tone =
      lower === "verify/merge"
        ? "warning"
        : lower === "edit" || lower === "write"
          ? "accent"
          : lower === "read" || lower === "grep" || lower === "find" || lower === "ls"
            ? "cool"
            : "working";
    return { verb: shortVerb, target, tone };
  }
  const phase = String(worker?.cockpit?.phase ?? "").toLowerCase();
  if (phase === "streaming") return { verb: "STREAM", target: null, tone: "working" };
  if (phase === "blocked") return { verb: "BLOCKED", target: null, tone: "blocked" };
  if (phase === "thinking") return { verb: "THINK", target: null, tone: "steel" };
  if (worker?.dagState === "queued") return { verb: "QUEUED", target: null, tone: "steel" };
  if (worker?.dagState === "verifying") return { verb: "VERIFY", target: worker.verifyStatus || null, tone: "warning" };
  return { verb: "ACTIVE", target: null, tone: "working" };
}

/**
 * Build discrete mechanical turn/budget fuel cells (`"filled" | "active" | "empty"`)
 * for compact HARNESS armor pods.
 */
export function buildPodTurnFuelCells(turn = 0, maxTurnsHint = null, cellCount = 5) {
  const count = Math.max(3, Math.min(8, Math.floor(Number(cellCount) || 5)));
  const t = Math.max(0, Math.floor(Number(turn) || 0));
  const cap =
    typeof maxTurnsHint === "number" && Number.isFinite(maxTurnsHint) && maxTurnsHint > 0
      ? Math.max(1, maxTurnsHint)
      : Math.max(8, t + 2);
  const ratio = Math.max(0, Math.min(1, t / cap));
  const lit = t === 0 ? 0 : Math.max(1, Math.min(count, Math.ceil(ratio * count)));
  const cells = [];
  for (let i = 0; i < count; i++) {
    if (i < lit - 1) cells.push("filled");
    else if (i === lit - 1 && lit > 0) cells.push("active");
    else cells.push("empty");
  }
  return cells;
}

/**
 * Partition active workers into topological DAG stages when any worker carries `dependsOn`.
 * Returns `null` for flat parallel batches without dependencies.
 */
export function partitionHarnessDagStages(workers = []) {
  const list = Array.isArray(workers) ? workers.filter(Boolean) : [];
  const hasAnyDep = list.some((w) => Array.isArray(w.dependsOn) && w.dependsOn.length > 0);
  if (!hasAnyDep || list.length < 2) return null;

  const byNodeId = new Map();
  for (const w of list) {
    const key = String(w.nodeId || w.termName || w.id || "").trim();
    if (key) byNodeId.set(key, w);
  }

  const depthMemo = new Map();
  const visiting = new Set();
  const getDepth = (w) => {
    const idKey = w.id || w.nodeId || w.termName;
    if (depthMemo.has(idKey)) return depthMemo.get(idKey);
    if (visiting.has(idKey)) return 0;
    visiting.add(idKey);
    const deps = Array.isArray(w.dependsOn) ? w.dependsOn : [];
    let d = 0;
    for (const dep of deps) {
      const up = byNodeId.get(String(dep).trim());
      if (up) {
        d = Math.max(d, getDepth(up) + 1);
      } else {
        // Depends on an already-settled or external upstream node -> stage >= 1
        d = Math.max(d, 1);
      }
    }
    visiting.delete(idKey);
    depthMemo.set(idKey, d);
    return d;
  };

  const buckets = new Map();
  for (const w of list) {
    const depth = getDepth(w);
    if (!buckets.has(depth)) buckets.set(depth, []);
    buckets.get(depth).push(w);
  }

  const sortedDepths = Array.from(buckets.keys()).sort((a, b) => a - b);
  return sortedDepths.map((depth, idx) => {
    const stageWorkers = buckets.get(depth);
    const allQueued = stageWorkers.every((w) => w.dagState === "queued");
    const anyVerifying = stageWorkers.some((w) => w.dagState === "verifying");
    const tag = allQueued
      ? "QUEUED"
      : anyVerifying
        ? "VERIFY"
        : stageWorkers.length > 1
          ? "PARALLEL"
          : "SINGLE";
    return {
      stage: idx + 1,
      label: `STAGE ${String(idx + 1).padStart(2, "0")} // ${tag}`,
      allQueued,
      anyVerifying,
      workers: stageWorkers,
    };
  });
}

/**
 * Aggregate live swarm telemetry for the HARNESS // BAY sortie header & footer loupe.
 */
export function summarizeSwarmActivity(liveWorkers = []) {
  const list = Array.isArray(liveWorkers) ? liveWorkers.filter(Boolean) : [];
  let inprocCount = 0;
  let ptyCount = 0;
  let overlayCount = 0;
  let verifyingCount = 0;
  let queuedCount = 0;
  let blockedCount = 0;
  let totalTokPerSec = 0;
  let verifyStatus = null;
  const verbCounts = new Map();

  for (const w of list) {
    if (isInprocWorker(w)) inprocCount++;
    else ptyCount++;
    if (w.isolation === "overlay") overlayCount++;
    if (w.dagState === "verifying") {
      verifyingCount++;
      if (!verifyStatus && typeof w.verifyStatus === "string" && w.verifyStatus.trim()) {
        verifyStatus = w.verifyStatus.trim();
      }
    }
    if (w.dagState === "queued") queuedCount++;
    if (w.status === "blocked") blockedCount++;
    const tps = w.cockpit?.tokPerSec ?? w.usage?.tokPerSec;
    if (typeof tps === "number" && Number.isFinite(tps) && tps > 0) {
      totalTokPerSec += tps;
    }
    const badge = formatPodToolBadge(w);
    verbCounts.set(badge.verb, (verbCounts.get(badge.verb) ?? 0) + 1);
  }

  const toolMix = Array.from(verbCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([v, c]) => `${c} ${v}`)
    .join(" · ");

  return {
    totalLive: list.length,
    inprocCount,
    ptyCount,
    overlayCount,
    verifyingCount,
    queuedCount,
    blockedCount,
    totalTokPerSec: totalTokPerSec > 0 ? Math.round(totalTokPerSec * 10) / 10 : null,
    toolMix,
    verifyStatus,
  };
}

/**
 * Filter workers for the Chrono Sequencer: when `liveZoom` is true and live workers
 * exist, keep only live workers (plus any settled worker overlapping the live wave)
 * so an old `-10m` run does not crush active parallel bars into tiny slivers.
 */
export function selectSequencerWindow(workers = [], now = Date.now(), liveZoom = true) {
  const valid = (Array.isArray(workers) ? workers : [])
    .filter((w) => w && !isQueuedWorker(w) && typeof w.startedAt === "number" && Number.isFinite(w.startedAt) && w.startedAt > 0)
    .sort((a, b) => a.startedAt - b.startedAt);
  if (valid.length < 2) return valid;
  const live = valid.filter((w) => w.status === "working" || w.status === "blocked");
  if (!liveZoom || live.length === 0) {
    return valid.slice(-6);
  }
  const earliestLive = Math.min(...live.map((w) => w.startedAt));
  // Keep live workers + settled workers that finished within 15s of the live wave start
  const wave = valid.filter((w) => {
    if (w.status === "working" || w.status === "blocked") return true;
    const endAt = typeof w.finishedAt === "number" ? w.finishedAt : w.startedAt + (w.durationMs ?? 0);
    return endAt >= earliestLive - 15_000;
  });
  return (wave.length >= 2 ? wave : valid).slice(-6);
}





