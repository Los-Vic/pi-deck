import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const modelUrl = new URL("../mod/pi-deck/deck_model.js", import.meta.url).href;
const {
  safeTerminalFileId,
  isInprocWorker,
  buildPiAgentAddrSet,
  hasActivePiSignal,
  hasAgentExitedInTerminal,
  isPiLike,
  isValidTelemetrySnapshot,
  shouldRetainCachedTelemetryOnMiss,
  BOOT_PROGRAM_GRACE_MS,
  EXITED_TELEMETRY_GRACE_MS,
  isSubagentTerminal,
  resolveTargetOrchestrator,
  mergeWorkersWithLive,
  collectWorkerFiles,
  computeTelemetryFreshness,
  computeDiffRatio,
  buildWorkerTimeline,
  formatClockTime,
  formatPathTail,
  sampleArcPoints,
  partitionWorkers,
  mergeTouchedWithSubagents,
  parseUnifiedDiff,
  formatCompactTokens,
  formatCompactNum,
  formatDuration,
  formatCost,
  computeSessionCostRollup,
  roleVisual,
  formatAgeShort,
  cleanAgentTitle,
  buildGlobalAgentGroups,
  applyDetailToWorker,
  applyDetailToFiles,
  formatTokPerSec,
  formatTtft,
  mapBilinearContextPct,
  resolveCompactionReserveFromSettings,
  resolveCompactionBudget,
  formatContextHeroPctParts,
  formatAgentPhaseCallsign,
  computeContextTone,
  cockpitPhaseMeta,
  splitMetricParts,
  buildOscilloscopeSeries,
  DEFAULT_DECK_TITLE,
  resolveDeckTitle,
  splitDeckTitleSegments,
  LONG_TURN_NOTIFY_MS,
  computeDeckWindowTitle,
  detectDeckNotificationEvents,
  summarizeCostLedger,
  DECK_TYPE_SCALE,
  computeResponsiveTypeScale,
  resolveMotionMode,
  nextMotionMode,
  motionPolicy,
  standbyBreathSpec,
  standbySpinMs,
  ignitionPulseSpec,
  standbySweepSpec,
  phaseFramesSpec,
  buildMechaRelayFrames,
  buildMonolithicFcsSeamGeometry,
  buildEccentricGyroCoreGeometry,
  buildCenteredBiWingGyroGeometry,
  buildWingTxRateSeries,
  buildWingPhaseLogicTrace,
  extractSwarmCommonPrefix,
  computeHarnessPodGridColumns,
  formatPodToolBadge,
  buildPodTurnFuelCells,
  partitionHarnessDagStages,
  summarizeSwarmActivity,
  selectSequencerWindow,
  computeTtftHealthCells,
  computeScannerRange,
  computeTierSliderLayout,
  computePhaseAmbientKind,
  computeRoleGridColumns,
  summarizeRoleWorkers,
  computeSequencerPeakConcurrency,
  computeSequencerBarLayout,
  formatSequencerRuler,
  formatSequencerLaneLabels,
  computeDarkCockpitState,
  buildOscilloscopeWaveform,
  buildSequencerPhaseSegments,
  resolveFireControlState,
  resolveSoundMode,
  nextSoundMode,
  extractTouchedActors,
  filterTouchedFiles,
  resolveDrawerOpenState,
  toggleDrawerOverride,
  resolveWingOpenState,
  toggleWingOverride,
  partitionAgentPods,
  summarizeTurnPhaseSpectrum,
  buildMechaTachometerGeometry,
  buildHeadroomFuelCells,
} = await import(modelUrl);

test("safeTerminalFileId sanitizes unsafe filename chars", () => {
  assert.equal(safeTerminalFileId("t37"), "t37");
  assert.equal(safeTerminalFileId("remote/box:t9?a=b"), "remote_box_t9_a_b");
  assert.equal(safeTerminalFileId("node-1.sub_2"), "node-1.sub_2");
});

test("isSubagentTerminal detects --role argv, parent chain, and role pane names", () => {
  const parent = { address: "t1", state: "live", app: "pi" };
  const termByAddr = new Map([["t1", parent]]);
  assert.equal(isSubagentTerminal({ address: "t2", argv: ["pi", "--role", "scout"] }, null, termByAddr), true);
  assert.equal(isSubagentTerminal({ address: "t3", argv: ["pi", "--role=impl"] }, null, termByAddr), true);
  assert.equal(isSubagentTerminal({ address: "t4", argv: ["pi", "--", "--role", "ignored"] }, null, termByAddr), false);
  assert.equal(isSubagentTerminal({ address: "t5", parent: "t1" }, null, termByAddr), true);
  assert.equal(isSubagentTerminal({ address: "t6", parent: "t1" }, { name: "scout" }, termByAddr), true);
  assert.equal(isSubagentTerminal(parent, null, termByAddr), false);
});

test("resolveTargetOrchestrator walks parent chain, respects pin, and falls back by tab/space", () => {
  const spaces = [
    { id: "s1", name: "Space1", active: true, tabs: [{ id: "tab1", name: "1", active: true }, { id: "tab2", name: "2", active: false }] },
    { id: "s2", name: "Space2", active: false, tabs: [{ id: "tab3", name: "1", active: true }] },
  ];
  const panes = [
    { pane: "p1", terminal: "t1", tab: "tab1", app: "pi", name: "main" },
    { pane: "p2", terminal: "t2", tab: "tab1", app: "pi", name: "scout" },
    { pane: "p3", terminal: "t3", tab: "tab2", app: "pi", name: "other-main" },
    { pane: "p4", terminal: "t4", tab: "tab3", app: "pi", name: "space2-main" },
  ];
  const terminals = [
    { address: "t1", state: "live", app: "pi", status: "idle" },
    { address: "t2", state: "live", app: "pi", parent: "t1", argv: ["pi", "--role", "scout"] },
    { address: "t2b", state: "live", app: "pi", parent: "t2", argv: ["pi", "--role", "implementer"] },
    { address: "t3", state: "live", app: "pi", status: "working" },
    { address: "t4", state: "live", app: "pi", status: "idle" },
    { address: "t5", state: "live", app: "shell" },
  ];

  // Focusing grandchild subagent locks topmost main Pi t1
  const r1 = resolveTargetOrchestrator({ spaces, panes, focused: { terminal: "t2b", pane: null }, terminals });
  assert.equal(r1.targetId, "t1");
  assert.equal(r1.pinned, false);
  assert.equal(r1.orchestrators.length, 3);

  // Pinning t3 overrides focus
  const r2 = resolveTargetOrchestrator({ spaces, panes, focused: { terminal: "t1", pane: "p1" }, terminals, pinnedId: "t3" });
  assert.equal(r2.targetId, "t3");
  assert.equal(r2.pinned, true);

  // Cycle protection
  const cyclicTerms = [
    { address: "c1", state: "live", parent: "c2" },
    { address: "c2", state: "live", parent: "c1" },
  ];
  const r3 = resolveTargetOrchestrator({ spaces: [], panes: [], focused: { terminal: "c1" }, terminals: cyclicTerms });
  assert.equal(r3.targetId, null);

  // Non-Pi focus falls back to active tab main Pi
  const r4 = resolveTargetOrchestrator({ spaces, panes, focused: { terminal: "t5" }, terminals });
  assert.equal(r4.targetId, "t1");

  // No main Pi in active tab falls back to active space main Pi
  const r5 = resolveTargetOrchestrator({
    spaces,
    panes: panes.filter((p) => p.terminal !== "t1" && p.terminal !== "t2"),
    focused: { terminal: "t5" },
    terminals: terminals.filter((t) => t.address !== "t1" && t.address !== "t2" && t.address !== "t2b"),
  });
  assert.equal(r5.targetId, "t3");

  // Telemetry isSubagent:false marks orchestrator even without app="pi"
  const r6 = resolveTargetOrchestrator({
    spaces,
    panes: [{ pane: "px", terminal: "tx", tab: "tab1" }],
    focused: { terminal: "tx" },
    terminals: [{ address: "tx", state: "live" }],
    telemetryMap: { tx: { isSubagent: false, status: "working" } },
  });
  assert.equal(r6.targetId, "tx");
});

test("mergeWorkersWithLive merges subagent telemetry, live status, and appends extra children", () => {
  const telemetry = {
    workers: [
      {
        id: "call1:0",
        role: "scout",
        termName: "scout",
        address: "t2",
        status: "working",
        turn: 1,
        startedAt: 1000,
        taskFull: "find files",
        reportText: "",
      },
      {
        id: "call2:0",
        role: "reviewer",
        termName: "review",
        address: "t9",
        status: "completed",
        turn: 2,
        startedAt: 1000,
        finishedAt: 2000,
        reportText: "ok",
      },
    ],
  };
  const terminals = [
    { address: "t1", state: "live", app: "pi" },
    { address: "t2", state: "live", app: "pi", parent: "t1", status: "blocked" },
    { address: "t3", state: "live", app: "pi", parent: "t1", name: "impl", status: "working", labels: { role: "implementer", writable: "true" } },
  ];
  const panes = [{ pane: "p2", terminal: "t2" }];
  const subTelemetryMap = {
    t2: {
      isSubagent: true,
      turns: 4,
      context: { percent: 6.25, tokens: 62500, contextWindow: 1000000 },
      model: { provider: "google-vertex", id: "gemini-helium", thinking: "low" },
      status: "working",
    },
    t3: {
      isSubagent: true,
      role: { roleId: "implementer", writable: true, tierId: "fast" },
      turns: 2,
      context: { percent: 10.5, tokens: 105000, contextWindow: 1000000 },
      model: { provider: "google-vertex", id: "gemini-fast", thinking: "high" },
      status: "working",
    },
  };

  const merged = mergeWorkersWithLive({
    telemetry,
    orchestratorId: "t1",
    terminals,
    panes,
    subTelemetryMap,
  });

  assert.equal(merged.length, 3);
  const scout = merged.find((w) => w.address === "t2");
  assert.equal(scout.status, "blocked");
  assert.equal(scout.livePane, true);
  assert.equal(scout.turn, 4);
  assert.equal(scout.subTurns, 4);
  assert.equal(scout.subContextPercent, 6.25);
  assert.equal(scout.subModel, "gemini-helium");
  assert.equal(scout.subThinking, "low");

  const impl = merged.find((w) => w.address === "t3");
  assert.ok(impl);
  assert.equal(impl.syntheticChild, true);
  assert.equal(impl.role, "implementer");
  assert.equal(impl.writable, true);
  assert.equal(impl.livePane, false);
  assert.equal(impl.subModel, "gemini-fast");

  const rev = merged.find((w) => w.address === "t9");
  assert.equal(rev.isLive, false);
  assert.equal(rev.status, "completed");
});

test("parseUnifiedDiff handles multi-file combined diffs and untab", () => {
  const patch = [
    "=== a.js (M +1 -1) ===",
    "diff --git a/a.js b/a.js",
    "--- a/a.js",
    "+++ b/a.js",
    "@@ -1,3 +1,3 @@",
    " line1",
    "-\told",
    "+\tnew",
    "=== b.js (N +1 -0) ===",
    "@@ -0,0 +1,1 @@",
    "+added",
  ].join("\n");

  const parsed = parseUnifiedDiff(patch);
  assert.equal(parsed.rows.filter((r) => r.kind === "file").length, 5);
  assert.equal(parsed.rows.filter((r) => r.kind === "@").length, 2);
  const removed = parsed.rows.find((r) => r.kind === "-");
  assert.equal(removed.number, 2);
  assert.equal(removed.text, "    old");
  const added = parsed.rows.find((r) => r.kind === "+");
  assert.equal(added.number, 2);
  assert.equal(added.text, "    new");
  assert.ok(parsed.gutterChars >= 4);
  assert.ok(parsed.longest > 0);
});

test("formatting helpers and roleVisual", () => {
  assert.equal(formatCompactNum(999), "999");
  assert.equal(formatCompactNum(1500), "1.5k");
  assert.equal(formatCompactNum(24500), "25k");
  assert.equal(formatCompactTokens(null), "—");
  assert.equal(formatCompactTokens(128000), "128k");
  assert.equal(formatCompactTokens(1000000), "1.0M");
  assert.equal(formatCompactTokens(1048576), "1.05M");
  assert.equal(formatDuration(5000), "0:05");
  assert.equal(formatDuration(125000), "2:05");
  assert.equal(formatDuration(3660000), "1h01m");
  assert.equal(formatCost(null), null);
  assert.equal(formatCost(0.0023), "$0.0023");
  assert.equal(formatCost(0.1234), "$0.123");
  assert.equal(formatCost(2.5), "$2.50");
  assert.equal(roleVisual("scout").glyph, "◇");
  assert.equal(roleVisual("implementer").glyph, "◆");
  assert.equal(roleVisual("reviewer").glyph, "◈");
});

test("roleVisual assigns deterministic non-muted colors for custom roles and muted for empty", () => {
  const palette = new Set(["ansi2", "ansi3", "ansi4", "ansi5", "ansi6", "accent"]);
  const empty = roleVisual("");
  assert.deepEqual(empty, { glyph: "◈", short: "worker", colorKey: "muted" });
  assert.deepEqual(roleVisual(null), { glyph: "◈", short: "worker", colorKey: "muted" });

  const c1 = roleVisual("  Planner ");
  const c2 = roleVisual("planner");
  assert.deepEqual(c1, c2);
  assert.equal(c1.glyph, "◈");
  assert.equal(c1.short, "planner");
  assert.ok(palette.has(c1.colorKey), `Expected non-muted color, got ${c1.colorKey}`);

  const c3 = roleVisual("architect");
  assert.ok(palette.has(c3.colorKey));
  const c4 = roleVisual("tester");
  assert.ok(palette.has(c4.colorKey));
  // Determinism check across repeated calls
  assert.equal(roleVisual("tester").colorKey, c4.colorKey);
  assert.equal(roleVisual("architect").colorKey, c3.colorKey);
});

test("partitionWorkers splits live vs settled and tallies all status counts", () => {
  const workers = [
    { id: "w1", status: "working" },
    { id: "w2", status: "blocked" },
    { id: "wq", status: "working", dagState: "queued" },
    { id: "w3", status: "completed" },
    { id: "w4", status: "done" },
    { id: "w5", status: "error" },
    { id: "w6", status: "timeout" },
    { id: "w7", status: "aborted" },
  ];
  const res = partitionWorkers(workers);
  assert.deepEqual(
    res.live.map((w) => w.id),
    ["w1", "w2", "wq"],
  );
  assert.deepEqual(
    res.settled.map((w) => w.id),
    ["w3", "w4", "w5", "w6", "w7"],
  );
  assert.deepEqual(res.counts, {
    total: 8,
    live: 2,
    working: 1,
    blocked: 1,
    queued: 1,
    settled: 5,
    completed: 2,
    failed: 3,
  });
});

test("buildWorkerTimeline and selectSequencerWindow exclude queued workers", () => {
  const now = 100_000;
  const workers = [
    { id: "r1", status: "working", startedAt: now - 5_000 },
    { id: "q1", status: "working", dagState: "queued", startedAt: now - 4_000 },
    { id: "s1", status: "completed", startedAt: now - 10_000, finishedAt: now - 6_000 },
  ];
  const tl = buildWorkerTimeline(workers, now);
  assert.deepEqual(
    tl.items.map((it) => it.id),
    ["s1", "r1"],
  );
  assert.equal(computeSequencerPeakConcurrency(tl.items), 1);

  const win = selectSequencerWindow(workers, now, true);
  assert.deepEqual(
    win.map((w) => w.id),
    ["s1", "r1"],
  );
});

test("mergeTouchedWithSubagents merges missing subagent files, updates newer edits, and recomputes totals", () => {
  const mainTouched = {
    currentTurn: 3,
    totals: { files: 2, added: 10, removed: 2 },
    files: [
      {
        key: "c:/repo/a.js",
        absPath: "C:\\repo\\a.js",
        relPath: "a.js",
        mark: "M",
        added: 4,
        removed: 1,
        editCount: 1,
        lastTurn: 2,
        updatedAt: 1000,
        seq: 1,
        byWorker: false,
      },
      {
        key: "c:/repo/b.js",
        absPath: "C:\\repo\\b.js",
        relPath: "b.js",
        mark: "M",
        added: 6,
        removed: 1,
        editCount: 2,
        lastTurn: 3,
        updatedAt: 3000,
        seq: 2,
        byWorker: true,
        workerAddress: "t2",
        workerRole: "implementer",
      },
    ],
  };

  const subTelemetryMap = {
    t2: {
      parentAddress: "t1",
      role: { roleId: "implementer" },
      touched: {
        files: [
          // Newer update for a.js
          {
            key: "C:\\repo\\a.js",
            absPath: "C:\\repo\\a.js",
            relPath: "a.js",
            mark: "M",
            added: 7,
            removed: 2,
            editCount: 3,
            lastTurn: 1,
            updatedAt: 2500,
            seq: 10,
          },
          // Older update for b.js -> MUST be ignored
          {
            key: "c:/repo/b.js",
            absPath: "C:\\repo\\b.js",
            relPath: "b.js",
            mark: "M",
            added: 1,
            removed: 0,
            editCount: 1,
            lastTurn: 1,
            updatedAt: 2000,
            seq: 1,
          },
        ],
      },
    },
    t3: {
      parentAddress: "t1",
      role: { roleId: "scout" },
      touched: {
        files: [
          // New file only in subagent telemetry discovered via parentAddress
          {
            key: "c:/repo/c.js",
            absPath: "C:\\repo\\c.js",
            relPath: "c.js",
            mark: "N",
            added: 12,
            removed: 0,
            editCount: 1,
            lastTurn: 1,
            updatedAt: 4000,
            seq: 1,
          },
        ],
      },
    },
    // Different orchestrator -> MUST be excluded
    t9: {
      parentAddress: "other-orch",
      role: { roleId: "implementer" },
      touched: {
        files: [
          {
            key: "c:/repo/ignored.js",
            absPath: "C:\\repo\\ignored.js",
            relPath: "ignored.js",
            mark: "N",
            added: 99,
            removed: 0,
            editCount: 1,
            lastTurn: 1,
            updatedAt: 5000,
            seq: 1,
          },
        ],
      },
    },
  };

  const merged = mergeTouchedWithSubagents({
    mainTouched,
    subTelemetryMap,
    orchestratorId: "t1",
    workers: [{ address: "t2" }],
  });

  assert.equal(merged.currentTurn, 3);
  assert.equal(merged.files.length, 3);
  assert.deepEqual(
    merged.files.map((f) => f.relPath),
    ["c.js", "b.js", "a.js"],
  );
  assert.deepEqual(merged.totals, { files: 3, added: 25, removed: 3 });

  const fileA = merged.files.find((f) => f.relPath === "a.js");
  assert.equal(fileA.added, 7);
  assert.equal(fileA.removed, 2);
  assert.equal(fileA.editCount, 3);
  assert.equal(fileA.byWorker, true);
  assert.equal(fileA.workerAddress, "t2");
  assert.equal(fileA.workerRole, "implementer");
  assert.equal(fileA.lastTurn, 3);

  const fileB = merged.files.find((f) => f.relPath === "b.js");
  assert.equal(fileB.added, 6);
  assert.equal(fileB.editCount, 2);

  const fileC = merged.files.find((f) => f.relPath === "c.js");
  assert.equal(fileC.byWorker, true);
  assert.equal(fileC.workerAddress, "t3");
  assert.equal(fileC.workerRole, "scout");
  assert.equal(fileC.workerName, "scout");
  assert.equal(fileC.lastTurn, 3);
});

test("formatAgeShort formats sub-minute, minutes, hours, and days", () => {
  assert.equal(formatAgeShort(-100), "<1m");
  assert.equal(formatAgeShort(0), "<1m");
  assert.equal(formatAgeShort(59_999), "<1m");
  assert.equal(formatAgeShort(60_000), "1m");
  assert.equal(formatAgeShort(5 * 60_000), "5m");
  assert.equal(formatAgeShort(2 * 3_600_000 + 30 * 60_000), "2h");
  assert.equal(formatAgeShort(3 * 86_400_000 + 5 * 3_600_000), "3d");
});

test("cleanAgentTitle removes status glyphs and spinner prefixes", () => {
  assert.equal(cleanAgentTitle("⠋ Working on fix"), "Working on fix");
  assert.equal(cleanAgentTitle("[ ! ] Needs approval"), "Needs approval");
  assert.equal(cleanAgentTitle("✋ Waiting for input"), "Waiting for input");
  assert.equal(cleanAgentTitle("⏳ Building"), "Building");
  assert.equal(cleanAgentTitle("  (draft) PR review  "), "(draft) PR review");
  assert.equal(cleanAgentTitle("π - demo"), "demo");
  assert.equal(cleanAgentTitle("Pi – repo"), "repo");
});

test("buildGlobalAgentGroups handles priority sort, bubbling, dedup, pins, and space groups", () => {
  const spaces = [
    {
      id: "s1",
      name: "Core",
      tabs: [
        { id: "tab1", name: "1", named: false },
        { id: "tab2", name: "Refactor", named: true },
      ],
    },
    {
      id: "s2",
      name: "Docs",
      tabs: [
        { id: "tab3", name: "2", named: false },
        { id: "tab4", name: "Guide", named: true },
      ],
    },
  ];
  const panes = [
    { pane: "p1", terminal: "t1", tab: "tab1", app: "pi", program: { key: "pi", name: "Pi", agent: true }, title: "⠋ Main Orchestrator" },
    { pane: "p2", terminal: "t2", tab: "tab1", app: "pi", program: { key: "pi", name: "Pi", agent: true }, title: "Scout" },
    { pane: "p3", terminal: "t3", tab: "tab2", app: "claude", program: { key: "claude", name: "Claude", agent: true }, title: "Claude Code" },
    { pane: "p4", terminal: "t4", tab: "tab3", app: "pi", program: { key: "pi", name: "Pi", agent: true }, title: "~/docs" },
    { pane: "p5", terminal: "t5", tab: "tab4", app: "codex", program: { key: "codex", name: "Codex", agent: true }, title: "Codex CLI" },
  ];
  const terminals = [
    { address: "t1", state: "live", status: "working" },
    // Grandchild error under t2 -> bubbles to t1 as blocked!
    { address: "t2", state: "live", parent: "t1", status: "working" },
    { address: "t2b", state: "live", parent: "t2", status: "error" },
    // Subagent done under t3 (working) -> must NOT pull t3 out of working
    { address: "t3", state: "live", status: "working" },
    { address: "t3b", state: "live", parent: "t3", status: "done" },
    // Subagent done under t4 (idle) -> must NOT promote t4 to done
    { address: "t4", state: "live", status: "idle" },
    { address: "t4b", state: "live", parent: "t4", status: "done" },
    // Remote pinned agent
    { address: "box1/t5", state: "live", status: "idle" },
    // Dead child should be ignored
    { address: "t3-dead", state: "exited", parent: "t3", status: "error" },
  ];
  const agents = [
    { address: "t1", pane: "p1", space: "s1", space_name: "Core", tab: "tab1", app: "pi", program: { key: "pi", name: "Pi" }, status: "working", seq: 10 },
    // Nested subagent t2 is NOT pinned, must be deduped out of top level
    { address: "t2", pane: "p2", space: "s1", space_name: "Core", tab: "tab1", app: "pi", program: { key: "pi", name: "Pi" }, status: "working", seq: 11 },
    { address: "t3", pane: "p3", space: "s1", space_name: "Core", tab: "tab2", app: "claude", program: { key: "claude", name: "Claude" }, status: "working", seq: 12 },
    { address: "t4", pane: "p4", space: "s2", space_name: "Docs", tab: "tab3", app: "pi", program: { key: "pi", name: "Pi" }, status: "idle", seq: 20 },
    { address: "box1/t5", pane: "p5", space: "s2", space_name: "Docs", tab: "tab4", app: "codex", program: { key: "codex", name: "Codex" }, status: "idle", pinned: true, seq: 5 },
  ];
  const changedMap = {
    t1: { s: "working", at: 1000 },
    t3: { s: "working", at: 2000 },
    t4: { s: "idle", at: 500 },
    "box1/t5": { s: "idle", at: 100 },
  };

  // Priority mode
  const pri = buildGlobalAgentGroups({ agents, terminals, panes, spaces, sortMode: "priority", changedMap });
  assert.deepEqual(
    pri.ordered.map((x) => x.agent.address),
    ["box1/t5", "t1", "t3", "t4"],
  );
  assert.equal(pri.summary.total, 4);
  assert.equal(pri.summary.blocked, 1);
  assert.equal(pri.summary.working, 1);
  assert.equal(pri.summary.done, 0);
  assert.equal(pri.summary.idle, 2);

  const pinnedItem = pri.ordered[0];
  assert.equal(pinnedItem.machine, "box1");
  assert.equal(pinnedItem.isPi, false);
  assert.equal(pinnedItem.detail, "Guide");

  const t1Item = pri.ordered[1];
  assert.equal(t1Item.isPi, true);
  assert.equal(t1Item.liveChildCount, 2);
  assert.equal(t1Item.activeChildCount, 2);
  assert.equal(t1Item.blockedChildCount, 1);
  assert.equal(t1Item.topChildStatus, "blocked");
  assert.equal(t1Item.effectiveStatus, "blocked");

  const t3Item = pri.ordered[2];
  assert.equal(t3Item.effectiveStatus, "working");
  assert.equal(t3Item.liveChildCount, 1);
  assert.equal(t3Item.blockedChildCount, 0);
  assert.equal(t3Item.topChildStatus, "idle");

  const t4Item = pri.ordered[3];
  assert.equal(t4Item.effectiveStatus, "idle");
  assert.equal(t4Item.detail, null); // numeric tab "2" avoided

  assert.deepEqual(
    pri.groups.map((g) => g.label),
    ["Pinned", "Needs you", "Working", "Idle"],
  );

  // Grouped-by-space mode with interleaved spaces
  const interleavedAgents = [
    { ...agents[0], pinned: false }, // Core
    { ...agents[3], pinned: false }, // Docs
    { ...agents[2], pinned: false }, // Core
    agents[4], // Docs, pinned
  ];
  const grp = buildGlobalAgentGroups({
    agents: interleavedAgents,
    terminals,
    panes,
    spaces,
    sortMode: "grouped",
    changedMap,
  });
  assert.deepEqual(
    grp.groups.map((g) => ({ label: g.label, ids: g.members.map((m) => m.agent.address) })),
    [
      { label: "Pinned", ids: ["box1/t5"] },
      { label: "Core", ids: ["t1", "t3"] },
      { label: "Docs", ids: ["t4"] },
    ],
  );
  assert.deepEqual(
    grp.ordered.map((x) => x.agent.address),
    ["box1/t5", "t1", "t3", "t4"],
  );
});

test("buildGlobalAgentGroups keeps pinned nested subagent at top level and guards cycles", () => {
  const terminals = [
    { address: "a", state: "live", parent: "b", status: "working" },
    { address: "b", state: "live", parent: "a", status: "idle" },
    { address: "c", state: "live", parent: "a", status: "idle" },
  ];
  const agents = [
    { address: "a", status: "working", pinned: true, seq: 1 },
    { address: "b", status: "idle", seq: 2 },
    { address: "c", status: "idle", pinned: true, seq: 3 },
  ];
  const res = buildGlobalAgentGroups({ agents, terminals, sortMode: "priority" });
  // Pinned a and c must stay at top level; cycle must not hang
  const addrs = res.ordered.map((x) => x.agent.address);
  assert.ok(addrs.includes("a"));
  assert.ok(addrs.includes("c"));
  assert.equal(addrs.includes("b"), false);
});

test("buildGlobalAgentGroups normalizes top-level error status to blocked", () => {
  const terminals = [{ address: "err1", state: "live", status: "error" }];
  const agents = [{ address: "err1", status: "error", seq: 1 }];
  const res = buildGlobalAgentGroups({ agents, terminals, sortMode: "priority" });
  assert.equal(res.ordered.length, 1);
  assert.equal(res.ordered[0].effectiveStatus, "blocked");
  assert.equal(res.summary.blocked, 1);
  assert.equal(res.summary.idle, 0);
  assert.deepEqual(res.groups.map((g) => g.label), ["Needs you"]);
});

test("buildGlobalAgentGroups retains a deterministic representative for unpinned parent cycles", () => {
  const terminals = [
    { address: "y", state: "live", parent: "x", status: "error" },
    { address: "x", state: "live", parent: "y", status: "idle" },
  ];
  const agents = [
    { address: "y", status: "error", seq: 2 },
    { address: "x", status: "idle", seq: 1 },
  ];
  const res = buildGlobalAgentGroups({ agents, terminals, sortMode: "priority" });
  assert.equal(res.ordered.length, 1);
  assert.equal(res.ordered[0].agent.address, "x");
  assert.equal(res.ordered[0].effectiveStatus, "blocked");
  assert.equal(res.ordered[0].liveChildCount, 1);
  assert.equal(res.summary.blocked, 1);
});

test("mergeTouchedWithSubagents normalizes missing key, numeric stats, and mark", () => {
  const merged = mergeTouchedWithSubagents({
    mainTouched: {
      currentTurn: 1,
      files: [
        {
          absPath: "C:\\repo\\main-no-key.js",
          relPath: "main-no-key.js",
          mark: "?",
          added: "bad",
          removed: null,
          updatedAt: 1000,
        },
        {
          relPath: "shared-no-key.js",
          mark: "M",
          added: 2,
          removed: 1,
          updatedAt: 1000,
        },
      ],
    },
    subTelemetryMap: {
      t2: {
        parentAddress: "t1",
        role: { roleId: "implementer" },
        touched: {
          files: [
            {
              absPath: "C:\\repo\\sub-no-key.js",
              relPath: "sub-no-key.js",
              mark: "X",
              added: undefined,
              removed: "NaN",
              updatedAt: 3000,
            },
            {
              relPath: "shared-no-key.js",
              mark: "D",
              added: "3",
              removed: 0,
              updatedAt: 2000,
            },
          ],
        },
      },
    },
    orchestratorId: "t1",
    workers: [{ address: "t2" }],
  });

  assert.equal(merged.files.length, 3);
  const keys = merged.files.map((f) => f.key);
  assert.equal(new Set(keys).size, 3);
  assert.ok(keys.every((k) => typeof k === "string" && k.length > 0 && !k.includes("undefined")));

  const mainFile = merged.files.find((f) => f.relPath === "main-no-key.js");
  assert.equal(mainFile.key, "c:/repo/main-no-key.js");
  assert.equal(mainFile.mark, "M");
  assert.equal(mainFile.added, 0);
  assert.equal(mainFile.removed, 0);

  const subFile = merged.files.find((f) => f.relPath === "sub-no-key.js");
  assert.equal(subFile.key, "c:/repo/sub-no-key.js");
  assert.equal(subFile.mark, "M");
  assert.equal(subFile.added, 0);
  assert.equal(subFile.removed, 0);

  const sharedFile = merged.files.find((f) => f.relPath === "shared-no-key.js");
  assert.equal(sharedFile.key, "shared-no-key.js");
  assert.equal(sharedFile.mark, "D");
  assert.equal(sharedFile.added, 3);
  assert.equal(sharedFile.removed, 0);

  assert.deepEqual(merged.totals, { files: 3, added: 3, removed: 0 });
});

test("mergeWorkersWithLive enriches subProvider, subCost, subUpdatedAt, subTouchedFiles, and subTouchedTotals", () => {
  const telemetry = {
    workers: [
      { id: "w1", role: "implementer", termName: "impl", address: "t2", status: "working", turn: 1, startedAt: 1000 },
      { id: "w2", role: "scout", termName: "scout", address: "t4", status: "completed", turn: 1, startedAt: 1000 },
    ],
  };
  const terminals = [
    { address: "t1", state: "live", app: "pi" },
    { address: "t2", state: "live", app: "pi", parent: "t1", status: "working" },
    { address: "t3", state: "live", app: "pi", parent: "t1", name: "review", status: "working" },
  ];
  const subTelemetryMap = {
    t2: {
      model: { provider: "google-vertex", id: "gemini-pro", thinking: "high" },
      context: { cost: 0.042, percent: 12, tokens: 12000, contextWindow: 100000 },
      updatedAt: 1700000005000,
      touched: {
        files: [
          {
            absPath: "C:\\repo\\src\\a.js",
            relPath: "src/a.js",
            basename: "a.js",
            displayLabel: "src/a.js",
            added: "10",
            removed: -3,
            mark: "X",
            editCount: 2,
            netPatch: "@@ -1 +1 @@\n-old\n+new",
            latestPatch: "+new",
            updatedAt: 1700000004000,
            seq: 5,
            byWorker: true,
            workerAddress: "t2",
            workerRole: "implementer",
            workerName: "impl",
          },
          {
            absPath: "C:\\repo\\src\\b.js",
            relPath: "src/b.js",
            added: 4,
            removed: 2,
            mark: "N",
          },
        ],
        totals: { files: 99, added: 999, removed: 999 },
      },
    },
    t3: {
      model: { provider: "anthropic", id: "claude-sonnet", thinking: "medium" },
      context: { cost: Number.NaN, percent: 5 },
      updatedAt: 1700000006000,
      touched: {
        files: [],
        totals: { files: 2, added: 7, removed: 1 },
      },
    },
  };

  const merged = mergeWorkersWithLive({
    telemetry,
    orchestratorId: "t1",
    terminals,
    panes: [],
    subTelemetryMap,
  });

  const impl = merged.find((w) => w.address === "t2");
  assert.equal(impl.subProvider, "google-vertex");
  assert.equal(impl.subCost, 0.042);
  assert.equal(impl.subUpdatedAt, 1700000005000);
  assert.equal(impl.subTouchedFiles.length, 2);
  assert.equal(impl.subTouchedFiles[0].key, "c:/repo/src/a.js");
  assert.equal(impl.subTouchedFiles[0].added, 10);
  assert.equal(impl.subTouchedFiles[0].removed, 0);
  assert.equal(impl.subTouchedFiles[0].mark, "M");
  assert.equal(impl.subTouchedFiles[0].editCount, 2);
  assert.equal(impl.subTouchedFiles[0].netPatch, "@@ -1 +1 @@\n-old\n+new");
  assert.equal(impl.subTouchedFiles[0].latestPatch, "+new");
  assert.equal(impl.subTouchedFiles[0].basename, "a.js");
  assert.equal(impl.subTouchedFiles[0].displayLabel, "src/a.js");
  assert.equal(impl.subTouchedFiles[0].seq, 5);
  assert.equal(impl.subTouchedFiles[0].workerAddress, "t2");
  assert.deepEqual(impl.subTouchedTotals, { files: 2, added: 14, removed: 2 });

  const child = merged.find((w) => w.address === "t3");
  assert.equal(child.syntheticChild, true);
  assert.equal(child.subProvider, "anthropic");
  assert.equal(child.subCost, null);
  assert.equal(child.subUpdatedAt, 1700000006000);
  assert.deepEqual(child.subTouchedFiles, []);
  assert.deepEqual(child.subTouchedTotals, { files: 2, added: 7, removed: 1 });

  const settled = merged.find((w) => w.address === "t4");
  assert.equal(settled.subProvider, null);
  assert.equal(settled.subCost, null);
  assert.equal(settled.subUpdatedAt, null);
  assert.deepEqual(settled.subTouchedFiles, []);
  assert.deepEqual(settled.subTouchedTotals, { files: 0, added: 0, removed: 0 });
});

test("collectWorkerFiles handles priority, fallback to worker.subTouchedFiles and mainTouched, dedup, sorting, and empty case", () => {
  assert.deepEqual(collectWorkerFiles({}), {
    files: [],
    totals: { files: 0, added: 0, removed: 0 },
  });

  // subTelemetry takes priority over worker.subTouchedFiles; ties broken by non-empty netPatch; max editCount preserved
  const r1 = collectWorkerFiles({
    worker: {
      address: "t2",
      subTouchedFiles: [
        { key: "c:/repo/stale.js", relPath: "stale.js", added: 99, removed: 0, updatedAt: 9000 },
      ],
    },
    subTelemetry: {
      touched: {
        files: [
          {
            absPath: "C:\\repo\\a.js",
            relPath: "a.js",
            added: 5,
            removed: 1,
            mark: "M",
            editCount: 2,
            netPatch: "",
            updatedAt: 2000,
            seq: 1,
          },
          {
            absPath: "C:\\repo\\b.js",
            relPath: "b.js",
            added: 3,
            removed: 0,
            mark: "N",
            editCount: 1,
            updatedAt: 3000,
            seq: 2,
          },
          {
            absPath: "C:\\repo\\c.js",
            relPath: "c.js",
            added: 1,
            removed: 1,
            mark: "?",
            editCount: 1,
            updatedAt: 3000,
            seq: 2,
          },
        ],
      },
    },
    mainTouched: {
      files: [
        // Same key and same updatedAt as a.js, but has non-empty netPatch & higher editCount -> wins patch & editCount
        {
          key: "c:/repo/a.js",
          relPath: "a.js",
          added: 6,
          removed: 2,
          mark: "M",
          editCount: 4,
          netPatch: "@@ -1 +1 @@\n+x",
          updatedAt: 2000,
          seq: 1,
          workerAddress: "t2",
        },
        // Same key as b.js, older updatedAt -> keeps b.js stats but preserves max editCount (5)
        {
          key: "c:/repo/b.js",
          relPath: "b.js",
          added: 1,
          removed: 1,
          mark: "M",
          editCount: 5,
          updatedAt: 1000,
          seq: 1,
          workerAddress: "t2",
        },
        // Attributed only in mainTouched to t2
        {
          key: "c:/repo/d.js",
          relPath: "d.js",
          added: 8,
          removed: 3,
          mark: "D",
          editCount: 1,
          updatedAt: 4000,
          seq: 1,
          workerAddress: "t2",
        },
        // Belongs to another worker -> excluded
        {
          key: "c:/repo/other.js",
          relPath: "other.js",
          added: 50,
          removed: 50,
          updatedAt: 9999,
          workerAddress: "t9",
        },
      ],
    },
  });

  assert.deepEqual(
    r1.files.map((f) => f.relPath),
    ["d.js", "b.js", "c.js", "a.js"],
  );
  assert.deepEqual(r1.totals, { files: 4, added: 18, removed: 6 });

  const fileA = r1.files.find((f) => f.relPath === "a.js");
  assert.equal(fileA.netPatch, "@@ -1 +1 @@\n+x");
  assert.equal(fileA.added, 6);
  assert.equal(fileA.removed, 2);
  assert.equal(fileA.editCount, 4);

  const fileB = r1.files.find((f) => f.relPath === "b.js");
  assert.equal(fileB.added, 3);
  assert.equal(fileB.removed, 0);
  assert.equal(fileB.editCount, 5);

  const fileC = r1.files.find((f) => f.relPath === "c.js");
  assert.equal(fileC.mark, "M");

  // When subTelemetry is not passed, falls back to worker.subTouchedFiles
  const r2 = collectWorkerFiles({
    worker: {
      address: "t2",
      subTouchedFiles: [
        { absPath: "C:\\repo\\cached.js", relPath: "cached.js", added: 2, removed: 1, updatedAt: 1000 },
      ],
    },
  });
  assert.deepEqual(r2.files.map((f) => f.relPath), ["cached.js"]);
  assert.deepEqual(r2.totals, { files: 1, added: 2, removed: 1 });
});

test("computeTelemetryFreshness formats labels and marks stale only when working and >=60s", () => {
  const now = 10_000_000;
  assert.deepEqual(computeTelemetryFreshness(null, "working", now), { ageMs: null, label: "", stale: false });
  assert.deepEqual(computeTelemetryFreshness(0, "working", now), { ageMs: null, label: "", stale: false });
  assert.deepEqual(computeTelemetryFreshness(Number.NaN, "working", now), { ageMs: null, label: "", stale: false });
  assert.deepEqual(computeTelemetryFreshness(now + 5000, "working", now), { ageMs: 0, label: "now", stale: false });
  assert.deepEqual(computeTelemetryFreshness(now - 4999, "working", now), { ageMs: 4999, label: "now", stale: false });
  assert.deepEqual(computeTelemetryFreshness(now - 5000, "working", now), { ageMs: 5000, label: "5s", stale: false });
  assert.deepEqual(computeTelemetryFreshness(now - 59_999, "working", now), { ageMs: 59_999, label: "59s", stale: false });
  assert.deepEqual(computeTelemetryFreshness(now - 60_000, "working", now), { ageMs: 60_000, label: "1m", stale: true });
  assert.deepEqual(computeTelemetryFreshness(now - 60_000, "completed", now), { ageMs: 60_000, label: "1m", stale: false });
  assert.deepEqual(computeTelemetryFreshness(now - 7_200_000, "working", now), { ageMs: 7_200_000, label: "2h", stale: true });
});

test("computeDiffRatio handles zero, add-only, remove-only, mixed clamping, and segments bounds", () => {
  assert.deepEqual(computeDiffRatio(0, 0), {
    addedSegs: 0,
    removedSegs: 0,
    neutralSegs: 5,
    addPct: 0,
    remPct: 0,
    total: 0,
  });
  assert.deepEqual(computeDiffRatio(-5, Number.NaN, 0), {
    addedSegs: 0,
    removedSegs: 0,
    neutralSegs: 1,
    addPct: 0,
    remPct: 0,
    total: 0,
  });
  assert.deepEqual(computeDiffRatio(10, 0, 5), {
    addedSegs: 5,
    removedSegs: 0,
    neutralSegs: 0,
    addPct: 100,
    remPct: 0,
    total: 10,
  });
  assert.deepEqual(computeDiffRatio(0, 8, 5), {
    addedSegs: 0,
    removedSegs: 5,
    neutralSegs: 0,
    addPct: 0,
    remPct: 100,
    total: 8,
  });
  // Mixed with extreme ratio still clamps to at least 1 segment each
  const heavyAdd = computeDiffRatio(99, 1, 5);
  assert.equal(heavyAdd.addedSegs, 4);
  assert.equal(heavyAdd.removedSegs, 1);
  assert.equal(heavyAdd.neutralSegs, 0);
  assert.equal(heavyAdd.addPct, 99);
  assert.equal(heavyAdd.remPct, 1);
  assert.equal(heavyAdd.total, 100);

  const heavyRem = computeDiffRatio(1, 99, 5);
  assert.equal(heavyRem.addedSegs, 1);
  assert.equal(heavyRem.removedSegs, 4);
  assert.equal(heavyRem.neutralSegs, 0);

  const balanced = computeDiffRatio(3, 2, 5);
  assert.equal(balanced.addedSegs, 3);
  assert.equal(balanced.removedSegs, 2);
});

test("buildWorkerTimeline handles empty, single, multi-worker spans, live workers, and 4% min width", () => {
  assert.deepEqual(buildWorkerTimeline([], 10_000), { items: [], minStart: 0, maxEnd: 0, spanMs: 0 });
  assert.deepEqual(buildWorkerTimeline([{ id: "bad", startedAt: 0 }], 10_000), {
    items: [],
    minStart: 0,
    maxEnd: 0,
    spanMs: 0,
  });

  // Single worker with zero duration clamps spanMs to 1000 and widthPct to 4%
  const single = buildWorkerTimeline([{ id: "s1", role: "scout", startedAt: 5000, status: "completed" }], 6000);
  assert.equal(single.items.length, 1);
  assert.equal(single.minStart, 5000);
  assert.equal(single.maxEnd, 5000);
  assert.equal(single.spanMs, 1000);
  assert.equal(single.items[0].leftPct, 0);
  assert.equal(single.items[0].widthPct, 4);

  // Multi-worker timeline sorted chronologically, live worker extending to now, tiny bar clamped to 4%
  const now = 101_000;
  const multi = buildWorkerTimeline(
    [
      { id: "late", role: "reviewer", startedAt: 100_000, durationMs: 100, status: "completed" },
      { id: "live", role: "implementer", address: "t2", startedAt: 51_000, status: "working" },
      { id: "first", role: "scout", termName: "scout-1", startedAt: 1_000, finishedAt: 21_000, status: "completed" },
      { id: "ignored", startedAt: null },
    ],
    now,
  );
  assert.equal(multi.minStart, 1_000);
  assert.equal(multi.maxEnd, 101_000);
  assert.equal(multi.spanMs, 100_000);
  assert.deepEqual(
    multi.items.map((x) => x.id),
    ["first", "live", "late"],
  );
  assert.equal(multi.items[0].leftPct, 0);
  assert.equal(multi.items[0].widthPct, 20);
  assert.equal(multi.items[0].durationMs, 20_000);
  assert.equal(multi.items[1].leftPct, 50);
  assert.equal(multi.items[1].widthPct, 50);
  assert.equal(multi.items[1].endAt, now);
  assert.equal(multi.items[2].leftPct, 96); // clamped to <= 96
  assert.equal(multi.items[2].widthPct, 4); // clamped to >= 4 and <= 100 - leftPct
});

test("formatClockTime, formatPathTail, and sampleArcPoints", () => {
  assert.equal(formatClockTime(null), "");
  assert.equal(formatClockTime(0), "");
  assert.equal(formatClockTime(Number.NaN), "");
  const ts = new Date(2025, 0, 2, 9, 5, 7).getTime();
  assert.equal(formatClockTime(ts), "09:05:07");

  assert.deepEqual(formatPathTail(""), { name: "", shortPath: "", fullPath: "" });
  assert.deepEqual(formatPathTail("C:\\Users\\demo"), {
    name: "demo",
    shortPath: "Users/demo",
    fullPath: "C:\\Users\\demo",
  });
  assert.deepEqual(formatPathTail("C:\\Users\\demo\\proj\\", 3), {
    name: "proj",
    shortPath: "Users/demo/proj",
    fullPath: "C:\\Users\\demo\\proj\\",
  });
  assert.deepEqual(formatPathTail("/home/alice/repo/"), {
    name: "repo",
    shortPath: "alice/repo",
    fullPath: "/home/alice/repo/",
  });
  assert.deepEqual(formatPathTail("/"), { name: "/", shortPath: "/", fullPath: "/" });
  assert.deepEqual(formatPathTail("C:\\"), { name: "C:/", shortPath: "C:/", fullPath: "C:\\" });

  assert.deepEqual(sampleArcPoints({ cx: 10, cy: 10, radius: 5, sweepDeg: 0 }), []);
  assert.deepEqual(sampleArcPoints({ cx: 10, cy: 10, radius: 0, sweepDeg: 180 }), []);

  const q = sampleArcPoints({ cx: 0, cy: 0, radius: 10, startDeg: -90, sweepDeg: 90, steps: 28 });
  assert.equal(q.length, Math.max(2, Math.round((90 / 360) * 28)) + 1);
  assert.ok(Math.abs(q[0][0] - 0) < 1e-9);
  assert.ok(Math.abs(q[0][1] - -10) < 1e-9);
  assert.ok(Math.abs(q.at(-1)[0] - 10) < 1e-9);
  assert.ok(Math.abs(q.at(-1)[1] - 0) < 1e-9);

  const full = sampleArcPoints({ cx: 5, cy: 5, radius: 10, startDeg: 0, sweepDeg: 400, steps: 16 });
  assert.equal(full.length, 17);
  assert.ok(Math.abs(full[0][0] - 15) < 1e-9);
  assert.ok(Math.abs(full[0][1] - 5) < 1e-9);
  assert.ok(Math.abs(full.at(-1)[0] - 15) < 1e-9);
  assert.ok(Math.abs(full.at(-1)[1] - 5) < 1e-9);
});

test("mergeWorkersWithLive attributes live reused singleton terminal only to the active/newest owner", () => {
  const telemetry = {
    workers: [
      {
        id: "run-new",
        role: "implementer",
        termName: "impl",
        address: "t7",
        reused: true,
        status: "working",
        turn: 1,
        startedAt: 5000,
        finishedAt: null,
        durationMs: null,
        reportText: "",
      },
      {
        id: "run-old",
        role: "implementer",
        termName: "impl",
        address: "t7",
        reused: false,
        status: "completed",
        turn: 3,
        startedAt: 1000,
        finishedAt: 3000,
        durationMs: 2000,
        reportText: "first run report",
      },
      {
        id: "run-oldest",
        role: "implementer",
        termName: "impl",
        address: "t7",
        reused: false,
        status: "error",
        turn: 2,
        startedAt: 500,
        finishedAt: 900,
        durationMs: 400,
        reportText: "failed early run",
      },
    ],
  };
  const terminals = [
    { address: "t1", state: "live", app: "pi" },
    { address: "t7", state: "live", app: "pi", parent: "t1", status: "blocked" },
  ];
  const panes = [{ pane: "p7", terminal: "t7" }];
  const subTelemetryMap = {
    t7: {
      isSubagent: true,
      turns: 6,
      context: { percent: 25, tokens: 25000, contextWindow: 100000, cost: 0.12 },
      model: { provider: "google-vertex", id: "gemini-new", thinking: "high" },
      status: "working",
      updatedAt: 9999,
      touched: {
        files: [{ absPath: "C:\\repo\\new.js", relPath: "new.js", added: 3, removed: 0, mark: "M" }],
      },
    },
  };

  const merged = mergeWorkersWithLive({ telemetry, orchestratorId: "t1", terminals, panes, subTelemetryMap });
  assert.equal(merged.length, 3);

  const newest = merged.find((w) => w.id === "run-new");
  assert.equal(newest.isLive, true);
  assert.equal(newest.livePane, true);
  assert.equal(newest.liveStatus, "blocked");
  assert.equal(newest.status, "blocked");
  assert.equal(newest.turn, 6);
  assert.equal(newest.subModel, "gemini-new");
  assert.equal(newest.subTouchedTotals.files, 1);

  const old = merged.find((w) => w.id === "run-old");
  assert.equal(old.isLive, false);
  assert.equal(old.livePane, false);
  assert.equal(old.liveStatus, null);
  assert.equal(old.status, "completed");
  assert.equal(old.turn, 3);
  assert.equal(old.durationMs, 2000);
  assert.equal(old.reportText, "first run report");
  assert.equal(old.subModel, null);
  assert.equal(old.subCost, null);
  assert.equal(old.subTouchedTotals.files, 0);

  const oldest = merged.find((w) => w.id === "run-oldest");
  assert.equal(oldest.isLive, false);
  assert.equal(oldest.livePane, false);
  assert.equal(oldest.liveStatus, null);
  assert.equal(oldest.status, "error");
  assert.equal(oldest.turn, 2);
  assert.equal(oldest.durationMs, 400);
  assert.equal(oldest.reportText, "failed early run");
  assert.equal(oldest.subModel, null);

  // When no record is active, owner is chosen by highest startedAt (tie-break by finishedAt desc)
  const settledOnly = mergeWorkersWithLive({
    telemetry: {
      workers: [
        { id: "s-old", address: "t8", status: "completed", startedAt: 1000, finishedAt: 2000, turn: 1 },
        { id: "s-mid", address: "t8", status: "completed", startedAt: 3000, finishedAt: 4000, turn: 2 },
        { id: "s-tie-new", address: "t8", status: "completed", startedAt: 3000, finishedAt: 5000, turn: 3 },
      ],
    },
    orchestratorId: "t1",
    terminals: [{ address: "t8", state: "live", app: "pi", parent: "t1", status: "working" }],
    panes: [{ pane: "p8", terminal: "t8" }],
    subTelemetryMap: {},
  });
  assert.equal(settledOnly.find((w) => w.id === "s-tie-new").isLive, true);
  assert.equal(settledOnly.find((w) => w.id === "s-tie-new").status, "working");
  assert.equal(settledOnly.find((w) => w.id === "s-mid").isLive, false);
  assert.equal(settledOnly.find((w) => w.id === "s-mid").status, "completed");
  assert.equal(settledOnly.find((w) => w.id === "s-old").isLive, false);
  assert.equal(settledOnly.find((w) => w.id === "s-old").status, "completed");
});

test("collectWorkerFiles preserves non-empty netPatch and latestPatch when newer entry has empty patch", () => {
  const res = collectWorkerFiles({
    worker: { address: "t2" },
    subTelemetry: {
      touched: {
        files: [
          {
            key: "c:/repo/file.js",
            relPath: "file.js",
            added: 2,
            removed: 1,
            mark: "M",
            editCount: 1,
            netPatch: "@@ -1 +1 @@\n-old\n+new",
            latestPatch: "@@ -1 +1 @@\n-v1\n+v2",
            updatedAt: 1000,
          },
        ],
      },
    },
    mainTouched: {
      files: [
        {
          key: "c:/repo/file.js",
          relPath: "file.js",
          added: 5,
          removed: 2,
          mark: "M",
          editCount: 2,
          netPatch: "",
          latestPatch: "   ",
          updatedAt: 2000,
          workerAddress: "t2",
        },
      ],
    },
  });

  assert.equal(res.files.length, 1);
  assert.equal(res.files[0].added, 5);
  assert.equal(res.files[0].removed, 2);
  assert.equal(res.files[0].editCount, 2);
  assert.equal(res.files[0].netPatch, "@@ -1 +1 @@\n-old\n+new");
  assert.equal(res.files[0].latestPatch, "@@ -1 +1 @@\n-v1\n+v2");
});

test("computeSessionCostRollup sums main cost and deduplicated subagent costs", () => {
  const workers = [
    { id: "w1", address: "t2", subCost: 0.5 },
    // Reused singleton terminal sharing address t2: must not double-count
    { id: "w2", address: "t2", subCost: 0.5 },
    // Higher cumulative cost on same address wins
    { id: "w3", address: "t3", subCost: 0.25 },
    { id: "w4", address: "t3", subCost: 0.75 },
    // Fallback to subTelemetryMap when worker.subCost is null
    { id: "w5", address: "t4", subCost: null },
    // Worker without address uses id key
    { id: "w6", address: null, subCost: 0.1 },
    // Invalid costs are ignored
    { id: "w7", address: "t5", subCost: Number.NaN },
  ];
  const subTelemetryMap = {
    t4: { context: { cost: 0.4 } },
    // Unrelated orphaned entry not in workers must not be included
    t99: { context: { cost: 99 } },
  };

  const r = computeSessionCostRollup(10.5, workers, subTelemetryMap);
  assert.equal(r.mainCost, 10.5);
  assert.equal(r.subCount, 4);
  assert.ok(Math.abs(r.subCost - 1.75) < 1e-9);
  assert.ok(Math.abs(r.totalCost - 12.25) < 1e-9);

  // Handles missing main cost and empty workers
  const empty = computeSessionCostRollup(null, [], {});
  assert.equal(empty.mainCost, null);
  assert.equal(empty.subCount, 0);
  assert.equal(empty.subCost, 0);
  assert.equal(empty.totalCost, null);

  // Handles subagent-only cost when main cost is missing
  const subOnly = computeSessionCostRollup(undefined, [{ id: "w1", address: "t2", subCost: 0.3 }], {});
  assert.equal(subOnly.mainCost, null);
  assert.equal(subOnly.subCount, 1);
  assert.ok(Math.abs(subOnly.totalCost - 0.3) < 1e-9);
});

test("applyDetailToWorker and applyDetailToFiles hydrate split detail snapshots without overwriting existing text", () => {
  const summaryWorker = {
    id: "w1",
    role: "scout",
    taskFull: "",
    taskFullResolved: "",
    reportText: "",
    hasReport: true,
    hasTaskFull: true,
  };
  const detail = {
    version: 1,
    workers: {
      w1: {
        taskFull: "raw task",
        taskFullResolved: "resolved task",
        reportText: "full report body",
      },
    },
    touched: {
      "src/app.ts": {
        netPatch: "@@ -1 +1 @@\n+net",
        latestPatch: "@@ -1 +1 @@\n+latest",
      },
    },
  };

  const hydratedWorker = applyDetailToWorker(summaryWorker, detail);
  assert.equal(hydratedWorker.taskFull, "raw task");
  assert.equal(hydratedWorker.taskFullResolved, "resolved task");
  assert.equal(hydratedWorker.reportText, "full report body");
  assert.equal(hydratedWorker.hasReport, true);
  assert.equal(hydratedWorker.hasTaskFull, true);

  const files = [
    { key: "src/app.ts", relPath: "src/app.ts", netPatch: "", latestPatch: "", hasPatch: true },
    { key: "src/legacy.ts", relPath: "src/legacy.ts", netPatch: "+keep", latestPatch: "+keep-latest" },
  ];
  const hydratedFiles = applyDetailToFiles(files, [detail]);
  assert.equal(hydratedFiles[0].netPatch, "@@ -1 +1 @@\n+net");
  assert.equal(hydratedFiles[0].latestPatch, "@@ -1 +1 @@\n+latest");
  assert.equal(hydratedFiles[1].netPatch, "+keep");
  assert.equal(hydratedFiles[1].latestPatch, "+keep-latest");
});

test("cockpit formatting and phase helpers handle live phases, thresholds, and missing values", () => {
  assert.equal(formatTokPerSec(null), "—");
  assert.equal(formatTokPerSec(0), "—");
  assert.equal(formatTokPerSec(6.44), "6.4/s");
  assert.equal(formatTokPerSec(68.7), "69/s");

  assert.equal(formatTtft(null), "—");
  assert.equal(formatTtft(420), "420ms");
  assert.equal(formatTtft(1340), "1.3s");
  assert.equal(formatTtft(12400), "12s");

  assert.equal(computeContextTone(30), "accent");
  assert.equal(computeContextTone(65), "working");
  assert.equal(computeContextTone(85), "blocked");

  assert.deepEqual(cockpitPhaseMeta(null, false, 0), { key: "idle", label: "IDLE", colorKey: "dim" });
  assert.deepEqual(cockpitPhaseMeta(null, false, 2), {
    key: "waiting_sub",
    label: "WAIT SUB · 2",
    colorKey: "accent",
  });
  assert.deepEqual(cockpitPhaseMeta({ phase: "streaming" }, true, 0), {
    key: "streaming",
    label: "STREAM",
    colorKey: "working",
  });
  assert.deepEqual(cockpitPhaseMeta({ phase: "tool", activeTool: { name: "bash" } }, true, 0), {
    key: "tool",
    label: "TOOL · bash",
    colorKey: "working",
  });

  assert.deepEqual(splitMetricParts("speed", null), { num: "—", unit: "" });
  assert.deepEqual(splitMetricParts("speed", 339.4), { num: "339", unit: "tok/s" });
  assert.deepEqual(splitMetricParts("ttft", 420), { num: "420", unit: "ms" });
  assert.deepEqual(splitMetricParts("ttft", 4410), { num: "4.4", unit: "s" });
  assert.deepEqual(splitMetricParts("pct", 98.7), { num: "99", unit: "%" });

  const oscEmpty = buildOscilloscopeSeries([], null);
  assert.equal(oscEmpty.hasSignal, false);
  assert.equal(oscEmpty.peak, null);
  assert.equal(oscEmpty.normalized.length, 6);

  const oscSingle = buildOscilloscopeSeries([200], null);
  assert.equal(oscSingle.hasSignal, true);
  assert.equal(oscSingle.peak, 200);
  assert.equal(oscSingle.normalized.length, 5);
  assert.equal(oscSingle.normalized[4], 1);

  const oscMulti = buildOscilloscopeSeries([100, 300, 150], 400);
  assert.equal(oscMulti.hasSignal, true);
  assert.equal(oscMulti.peak, 400);
  assert.equal(oscMulti.normalized.length, 4);
});

test("resolveDeckTitle and splitDeckTitleSegments support configurable masthead title", () => {
  assert.equal(DEFAULT_DECK_TITLE, "GRAY'S CONTROL CENTER");
  assert.equal(resolveDeckTitle(), "GRAY'S CONTROL CENTER");
  assert.equal(resolveDeckTitle({ sharedTitle: "  ", propTitle: "PI DECK" }), "PI DECK");
  assert.equal(
    resolveDeckTitle({ sharedTitle: "CUSTOM OPS", propTitle: "PI DECK" }),
    "CUSTOM OPS",
  );

  assert.deepEqual(splitDeckTitleSegments("GRAY'S CONTROL CENTER"), {
    lead: "GRAY'S",
    sep: null,
    rest: "CONTROL CENTER",
  });
  assert.deepEqual(splitDeckTitleSegments("PI // DECK"), {
    lead: "PI",
    sep: "//",
    rest: "DECK",
  });
  assert.deepEqual(splitDeckTitleSegments("NEXUS"), {
    lead: null,
    sep: null,
    rest: "NEXUS",
  });
});

test("exiting Pi in a live shell clears cached telemetry immediately while preserving lock/wake transient misses", () => {
  const now = 1_800_000_000_000;

  // 1. Active Pi session (e.g. during lock/wake or Windows atomic rename contention):
  //    Herdr still reports status="idle" / app="pi" / agents() entry.
  const activeTerm = {
    address: "t3x",
    state: "live",
    program: { key: "pi", name: "Pi", agent: true },
    status: "idle",
    reported: true,
    created_ms: now - 600_000,
  };
  const activePane = {
    pane: "p1",
    terminal: "t3x",
    tab: "tab1",
    app: "pi",
    status: "idle",
    program: { key: "pi", name: "Pi", agent: true },
  };
  const activeAgents = [{ address: "t3x", app: "pi", status: "idle" }];
  const activePiSet = buildPiAgentAddrSet(activeAgents);

  assert.equal(hasActivePiSignal(activeTerm, activePane, activePiSet), true);
  assert.equal(hasAgentExitedInTerminal(activeTerm, activePane, activePiSet), false);
  assert.equal(
    shouldRetainCachedTelemetryOnMiss({
      term: activeTerm,
      pane: activePane,
      piAgentAddrSet: activePiSet,
      missCount: 1,
      maxMisses: 4,
    }),
    true,
  );
  assert.equal(
    shouldRetainCachedTelemetryOnMiss({
      term: activeTerm,
      pane: activePane,
      piAgentAddrSet: activePiSet,
      missCount: 4,
      maxMisses: 4,
    }),
    true,
  );
  // Bounded eviction even for active signal once retry budget is exhausted
  assert.equal(
    shouldRetainCachedTelemetryOnMiss({
      term: activeTerm,
      pane: activePane,
      piAgentAddrSet: activePiSet,
      missCount: 5,
      maxMisses: 4,
    }),
    false,
  );
  // Idle lock screen for hours with untouched telemetry file stays valid
  assert.equal(
    isValidTelemetrySnapshot(
      { version: 1, isSubagent: false, oscStatus: true, updatedAt: now - 3_600_000 },
      activeTerm,
      activePane,
      activePiSet,
      now,
    ),
    true,
  );

  // 2. User exits Pi inside a Herdr `+ -> Pi` shell (`pwsh -NoExit -Command "& 'pi'"`):
  //    Shell stays live, `program.key` stays "pi" AND `pane.app` stays "pi" from argv,
  //    while `reported === true`, `report === null`, `status === null`, `program.agent === false`,
  //    and `agents()` drops `t3x`.
  const exitedTerm = {
    address: "t3x",
    state: "live",
    program: { key: "pi", name: "Pi", agent: false },
    report: null,
    status: null,
    reported: true,
    created_ms: now - 600_000,
  };
  const exitedPane = {
    pane: "p1",
    terminal: "t3x",
    tab: "tab1",
    app: "pi",
    status: null,
    program: { key: "pi", name: "Pi", agent: false },
  };
  const emptyPiSet = buildPiAgentAddrSet([]);

  assert.equal(hasActivePiSignal(exitedTerm, exitedPane, emptyPiSet), false);
  assert.equal(hasAgentExitedInTerminal(exitedTerm, exitedPane, emptyPiSet), true);
  assert.equal(isPiLike(exitedTerm, exitedPane, emptyPiSet, now), false);
  assert.equal(
    shouldRetainCachedTelemetryOnMiss({
      term: exitedTerm,
      pane: exitedPane,
      piAgentAddrSet: emptyPiSet,
      missCount: 1,
      maxMisses: 4,
    }),
    false,
  );

  // Even if `t3x` was pinned, resolveTargetOrchestrator must release it once Pi exited
  const spaces = [{ id: "s1", active: true, tabs: [{ id: "tab1", active: true }] }];
  const resolvedAfterExit = resolveTargetOrchestrator({
    spaces,
    panes: [exitedPane],
    focused: { terminal: "t3x", pane: "p1" },
    terminals: [exitedTerm],
    agents: [],
    pinnedId: "t3x",
    telemetryMap: {},
    now,
  });
  assert.equal(resolvedAfterExit.targetId, null);
  assert.equal(resolvedAfterExit.pinned, false);
  assert.equal(resolvedAfterExit.orchestrators.length, 0);

  // 3. Brand-new `+ -> Pi` tab during initial boot (`reported === false`, within BOOT_PROGRAM_GRACE_MS)
  const bootingTerm = {
    address: "t9",
    state: "live",
    program: { key: "pi", name: "Pi", agent: true },
    status: null,
    reported: false,
    created_ms: now - 800,
  };
  const bootingPane = {
    pane: "p9",
    terminal: "t9",
    tab: "tab1",
    app: null,
    status: null,
    program: { key: "pi", name: "Pi", agent: true },
  };
  assert.equal(isPiLike(bootingTerm, bootingPane, emptyPiSet, now), true);
  assert.equal(
    isPiLike(bootingTerm, bootingPane, emptyPiSet, now + BOOT_PROGRAM_GRACE_MS + 100),
    false,
  );

  // 4. Hard crash (`kill -9` / Task Manager) leaving zombie telemetry file or tombstone on disk
  assert.equal(
    isValidTelemetrySnapshot({ version: 1, exited: true }, activeTerm, activePane, activePiSet, now),
    false,
  );
  // Fresh restart (< EXITED_TELEMETRY_GRACE_MS) before OSC 7501 handshake completes is accepted
  assert.equal(
    isValidTelemetrySnapshot(
      { version: 1, isSubagent: false, oscStatus: true, updatedAt: now - 200 },
      exitedTerm,
      exitedPane,
      emptyPiSet,
      now,
    ),
    true,
  );
  // Zombie file older than EXITED_TELEMETRY_GRACE_MS after agent exit is rejected
  assert.equal(
    isValidTelemetrySnapshot(
      {
        version: 1,
        isSubagent: false,
        oscStatus: true,
        updatedAt: now - EXITED_TELEMETRY_GRACE_MS - 100,
      },
      exitedTerm,
      exitedPane,
      emptyPiSet,
      now,
    ),
    false,
  );
});

test("computeDeckWindowTitle formats all operational states and returns null without project", () => {
  assert.equal(computeDeckWindowTitle({}), null);
  assert.equal(computeDeckWindowTitle({ project: "  " }), null);
  assert.equal(
    computeDeckWindowTitle({ project: "AdventureRPG" }),
    "AdventureRPG — Herdr",
  );
  assert.equal(
    computeDeckWindowTitle({ project: "AdventureRPG", mainWorking: true }),
    "[WORKING] AdventureRPG — Herdr",
  );
  assert.equal(
    computeDeckWindowTitle({ project: "AdventureRPG", liveWorkerCount: 2 }),
    "[2W LIVE] AdventureRPG — Herdr",
  );
  assert.equal(
    computeDeckWindowTitle({ project: "AdventureRPG", mainWorking: true, liveWorkerCount: 3 }),
    "[WORKING · 3W] AdventureRPG — Herdr",
  );
  assert.equal(
    computeDeckWindowTitle({ project: "AdventureRPG", mainWorking: true, liveWorkerCount: 2, blockedCount: 1 }),
    "[! BLOCKED] AdventureRPG — Herdr",
  );
});

test("detectDeckNotificationEvents suppresses initial hydration, short turns, and unchanged worker states", () => {
  const now = 1_800_000_100_000;

  // Initial hydration must never emit notifications
  assert.deepEqual(
    detectDeckNotificationEvents(null, {
      terminalId: "t1",
      project: "Proj",
      status: "idle",
      workerStates: { t2: "blocked" },
    }, now),
    [],
  );

  // Short turn (< LONG_TURN_NOTIFY_MS) does not notify
  assert.deepEqual(
    detectDeckNotificationEvents(
      {
        terminalId: "t1",
        project: "Proj",
        status: "working",
        turnStartedAt: now - (LONG_TURN_NOTIFY_MS - 500),
        workerStates: { t2: "blocked" },
      },
      {
        terminalId: "t1",
        project: "Proj",
        status: "idle",
        workerStates: { t2: "blocked" },
      },
      now,
    ),
    [],
  );

  // Long turn + newly blocked & errored workers emit both event kinds
  const events = detectDeckNotificationEvents(
    {
      terminalId: "t1",
      project: "Proj",
      status: "working",
      turnStartedAt: now - LONG_TURN_NOTIFY_MS - 5000,
      workerStates: { t2: "working", t3: "completed" },
    },
    {
      terminalId: "t1",
      project: "Proj",
      status: "idle",
      workerStates: { t2: "blocked", t3: "error" },
      workerMeta: {
        t2: { address: "t2", role: "implementer", summary: "awaiting approval" },
        t3: { address: "t3", role: "scout", summary: "timeout hit" },
      },
    },
    now,
  );
  assert.equal(events.length, 3);
  assert.deepEqual(events[0], {
    kind: "turn_done",
    terminalId: "t1",
    project: "Proj",
    durationMs: LONG_TURN_NOTIFY_MS + 5000,
    sound: "done",
  });
  assert.deepEqual(events[1], {
    kind: "worker_alert",
    terminalId: "t1",
    workerAddress: "t2",
    role: "implementer",
    status: "blocked",
    summary: "awaiting approval",
    sound: "blocked",
  });
  assert.deepEqual(events[2], {
    kind: "worker_alert",
    terminalId: "t1",
    workerAddress: "t3",
    role: "scout",
    status: "error",
    summary: "timeout hit",
    sound: "blocked",
  });
});

test("summarizeCostLedger merges live entries without double-counting, filters ranges, and sorts breakdowns", () => {
  const now = new Date(2026, 11, 27, 15, 0, 0).getTime();
  const todayMorning = new Date(2026, 11, 27, 9, 0, 0).getTime();
  const twoDaysAgo = now - 2 * 86_400_000;
  const tenDaysAgo = now - 10 * 86_400_000;
  const fortyDaysAgo = now - 40 * 86_400_000;

  const entries = [
    {
      key: "main:s1",
      project: "Alpha",
      isSubagent: false,
      tierId: "plan",
      modelId: "m-plan",
      cost: 2.0,
      tokens: 1000,
      turns: 3,
      cacheHitPct: 80,
      startedAt: todayMorning - 1000,
      updatedAt: todayMorning,
    },
    {
      key: "sub:t2:s2",
      project: "Alpha",
      isSubagent: true,
      tierId: "fast",
      modelId: "m-fast",
      cost: 1.0,
      tokens: 500,
      turns: 2,
      cacheHitPct: 60,
      startedAt: twoDaysAgo,
      updatedAt: twoDaysAgo,
    },
    {
      key: "main:s3",
      project: "Beta",
      isSubagent: false,
      tierId: null,
      modelId: "m-beta",
      cost: 3.0,
      tokens: 2000,
      turns: 4,
      cacheHitPct: null,
      startedAt: tenDaysAgo,
      updatedAt: tenDaysAgo,
    },
    {
      key: "main:s4",
      project: "Old",
      isSubagent: false,
      tierId: "deep",
      modelId: "m-old",
      cost: 10.0,
      tokens: 5000,
      turns: 10,
      cacheHitPct: 90,
      startedAt: fortyDaysAgo,
      updatedAt: fortyDaysAgo,
    },
  ];
  const liveEntries = [
    // Newer higher-cost live update for main:s1 must overwrite, NOT add
    {
      key: "main:s1",
      project: "Alpha",
      isSubagent: false,
      tierId: "plan",
      modelId: "m-plan",
      cost: 3.0,
      tokens: 1500,
      turns: 5,
      cacheHitPct: 90,
      startedAt: todayMorning,
      updatedAt: now,
    },
  ];

  const today = summarizeCostLedger({ entries, liveEntries, range: "today", now });
  assert.equal(today.mainCount, 1);
  assert.equal(today.subCount, 0);
  assert.equal(today.totalCost, 3.0);
  assert.equal(today.totalTokens, 1500);
  assert.equal(today.avgCacheHitPct, 90);
  assert.equal(today.recent[0].startedAt, todayMorning - 1000);

  const week = summarizeCostLedger({ entries, liveEntries, range: "7d", now });
  assert.equal(week.mainCount, 1);
  assert.equal(week.subCount, 1);
  assert.equal(week.totalCost, 4.0);
  assert.equal(week.mainCost, 3.0);
  assert.equal(week.subCost, 1.0);
  assert.equal(week.avgCacheHitPct, 75);
  assert.equal(week.byTierOrModel[0].label, "/plan");
  assert.equal(week.byTierOrModel[0].sharePct, 75);
  assert.equal(week.byTierOrModel[1].label, "/fast");
  assert.equal(week.byTierOrModel[1].sharePct, 25);

  const month = summarizeCostLedger({ entries, liveEntries, range: "30d", now });
  assert.equal(month.totalCost, 7.0);
  assert.equal(month.byProject[0].label, "Alpha");
  assert.equal(month.byProject[1].label, "Beta");

  const all = summarizeCostLedger({ entries, liveEntries, range: "all", now });
  assert.equal(all.totalCost, 17.0);
  assert.equal(all.byProject[0].label, "Old");
});

test("detectDeckNotificationEvents prefers workingSince over shorter final turnStartedAt", () => {
  const now = 1_000_000;
  const prevSnap = {
    terminalId: "t1",
    project: "AdventureRPG",
    status: "working",
    workingSince: now - 35_000,
    turnStartedAt: now - 4_000,
    workerStates: {},
    workerMeta: {},
  };
  const nextSnap = {
    terminalId: "t1",
    project: "AdventureRPG",
    status: "idle",
    workingSince: null,
    turnStartedAt: null,
    workerStates: {},
    workerMeta: {},
  };
  const events = detectDeckNotificationEvents(prevSnap, nextSnap, now);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "turn_done");
  assert.equal(events[0].durationMs, 35_000);
});

test("roleVisual compacts unity-verifier and *-verifier to VERIFY", () => {
  assert.deepEqual(roleVisual("unity-verifier"), {
    glyph: "◈",
    short: "VERIFY",
    colorKey: "ansi6",
  });
  assert.deepEqual(roleVisual("doc-verifier"), {
    glyph: "◈",
    short: "VERIFY",
    colorKey: "ansi6",
  });
});

test("computeResponsiveTypeScale enforces >= 9px floor and 3 width tiers", () => {
  assert.equal(DECK_TYPE_SCALE.micro, 9);
  const compact = computeResponsiveTypeScale(210);
  assert.equal(compact.tier, "compact");
  assert.equal(compact.compact, true);
  assert.ok(compact.micro >= 9);

  const standard = computeResponsiveTypeScale(260);
  assert.equal(standard.tier, "standard");
  assert.equal(standard.body, 11.5);
  assert.equal(standard.hero, 16);

  const spacious = computeResponsiveTypeScale(310);
  assert.equal(spacious.tier, "spacious");
  assert.equal(spacious.hero, 17);

  assert.equal(computeResponsiveTypeScale(null).tier, "standard");
  assert.equal(computeResponsiveTypeScale(NaN).tier, "standard");
});

test("resolveMotionMode, nextMotionMode and motionPolicy gate animation channels", () => {
  assert.equal(resolveMotionMode(undefined), "full");
  assert.equal(resolveMotionMode(" SUBTLE "), "subtle");
  assert.equal(resolveMotionMode("off"), "off");
  assert.equal(resolveMotionMode("invalid"), "full");

  assert.equal(nextMotionMode("full"), "subtle");
  assert.equal(nextMotionMode("subtle"), "off");
  assert.equal(nextMotionMode("off"), "full");

  assert.equal(motionPolicy("full").ambient, true);
  assert.equal(motionPolicy("full").standby, "full");
  assert.equal(motionPolicy("full").idleSpin, true);
  assert.equal(motionPolicy("full").spring, true);
  assert.equal(motionPolicy("subtle").ambient, false);
  assert.equal(motionPolicy("subtle").standby, "subtle");
  assert.equal(motionPolicy("subtle").idleSpin, false);
  assert.equal(motionPolicy("subtle").spring, true);
  assert.equal(motionPolicy("off").enabled, false);
  assert.equal(motionPolicy("off").standby, "off");
  assert.equal(motionPolicy("off").idleSpin, false);
  assert.equal(motionPolicy("off").spring, false);
});

test("standbyBreathSpec and standbySpinMs stratify FULL, SUBTLE, and OFF persistent breathing", () => {
  const fullMp = motionPolicy("full");
  const subtleMp = motionPolicy("subtle");
  const offMp = motionPolicy("off");

  // FULL enables all 14 persistent standby channels with strict LoopPolicy keys
  const fullKinds = [
    "gyroGlow",
    "reticleBreath",
    "needleGlow",
    "leftRail",
    "modelBlade",
    "scopeProbe",
    "prismRim",
    "spaceBus",
    "footerDot",
    "motionKey",
    "rulerWidth",
    "rulerOpacity",
    "crosshairTick",
    "chinLed",
  ];
  for (const kind of fullKinds) {
    const spec = standbyBreathSpec(fullMp, kind);
    assert.ok(spec, `FULL should enable ${kind}`);
    assert.deepEqual(Object.keys(spec).sort(), ["easing", "from", "period", "to"]);
    assert.ok(spec.to > spec.from, `${kind} should swing upward`);
    assert.ok(spec.period >= 1000, `${kind} period should be calm`);
  }

  // SUBTLE keeps restrained core anchors (slower & lower amplitude) and drops peripheral loops
  const fullGlow = standbyBreathSpec(fullMp, "gyroGlow");
  const subtleGlow = standbyBreathSpec(subtleMp, "gyroGlow");
  assert.ok(subtleGlow);
  assert.ok(subtleGlow.period > fullGlow.period);
  assert.ok(subtleGlow.to - subtleGlow.from < fullGlow.to - fullGlow.from);
  assert.equal(standbyBreathSpec(subtleMp, "scopeProbe"), null);
  assert.equal(standbyBreathSpec(subtleMp, "prismRim"), null);
  assert.equal(standbyBreathSpec(subtleMp, "rulerWidth"), null);
  assert.equal(standbyBreathSpec(subtleMp, "rulerOpacity"), null);
  assert.equal(standbyBreathSpec(subtleMp, "crosshairTick"), null);
  assert.ok(standbyBreathSpec(subtleMp, "leftRail"));
  assert.ok(standbyBreathSpec(subtleMp, "spaceBus"));
  assert.ok(standbyBreathSpec(subtleMp, "motionKey"));
  assert.ok(standbyBreathSpec(subtleMp, "chinLed"));

  // OFF disables every channel completely
  for (const kind of fullKinds) {
    assert.equal(standbyBreathSpec(offMp, kind), null);
  }
  assert.equal(standbyBreathSpec(fullMp, "unknownKind"), null);

  // Dual-speed orbital spins: FULL spins outerOrbit (56s) + innerReticle (22s) when idle;
  // SUBTLE spins only when working; OFF never spins
  assert.equal(standbySpinMs(fullMp, "outerOrbit", false), 56000);
  assert.equal(standbySpinMs(fullMp, "outerOrbit", true), 16000);
  assert.equal(standbySpinMs(fullMp, "innerReticle", false), 22000);
  assert.equal(standbySpinMs(fullMp, "innerReticle", true), 8000);
  assert.equal(standbySpinMs(subtleMp, "outerOrbit", false), null);
  assert.equal(standbySpinMs(subtleMp, "outerOrbit", true), 24000);
  assert.equal(standbySpinMs(subtleMp, "innerReticle", false), null);
  assert.equal(standbySpinMs(subtleMp, "innerReticle", true), 14000);
  assert.equal(standbySpinMs(offMp, "outerOrbit", true), null);
  assert.equal(standbySpinMs(offMp, "innerReticle", true), null);
  assert.equal(standbySpinMs(fullMp, "reticle", false), 30000);
  assert.equal(standbySpinMs(fullMp, "reticle", true), 11000);

  // MK-VI ignitionTurbine spin: working-only in FULL (4600) and SUBTLE (7800), null when idle or OFF
  assert.equal(standbySpinMs(fullMp, "ignitionTurbine", false), null);
  assert.equal(standbySpinMs(fullMp, "ignitionTurbine", true), 4600);
  assert.equal(standbySpinMs(subtleMp, "ignitionTurbine", false), null);
  assert.equal(standbySpinMs(subtleMp, "ignitionTurbine", true), 7800);
  assert.equal(standbySpinMs(offMp, "ignitionTurbine", true), null);

  // MK-VI ignitionPulseSpec across FULL, SUBTLE, and OFF modes
  const fullPulseKinds = [
    "canopyFlood",
    "shiftRedline",
    "shiftBoost",
    "sideRail",
    "turbineGlow",
    "coreAfterburner",
    "modePaddle",
    "haltStrobe",
  ];
  for (const kind of fullPulseKinds) {
    const spec = ignitionPulseSpec(fullMp, kind);
    assert.ok(spec, `FULL should enable ignitionPulseSpec(${kind})`);
    assert.deepEqual(Object.keys(spec).sort(), ["easing", "from", "period", "to"]);
    assert.ok(spec.to > spec.from, `${kind} pulse should swing upward`);
    assert.equal(ignitionPulseSpec(offMp, kind), null, `OFF should disable ${kind}`);
  }
  assert.equal(ignitionPulseSpec(fullMp, "unknownKind"), null);
  for (const kind of ["canopyFlood", "sideRail", "turbineGlow", "coreAfterburner", "haltStrobe"]) {
    assert.deepEqual(ignitionPulseSpec(subtleMp, kind), {
      from: 0.68,
      to: 0.95,
      period: 2400,
      easing: "ease-in-out",
    });
  }
  assert.equal(ignitionPulseSpec(subtleMp, "shiftRedline"), null);
  assert.equal(ignitionPulseSpec(subtleMp, "shiftBoost"), null);
  assert.equal(ignitionPulseSpec(subtleMp, "modePaddle"), null);

  // Positional sweeps (optical scanline + counter-phase HUD rail verniers) are FULL-only
  const scan = standbySweepSpec(fullMp, "scanline", 10, 170);
  assert.deepEqual(scan, { from: 10, to: 170, period: 6800, easing: "ease-in-out" });
  const leftV = standbySweepSpec(fullMp, "tapeLeft", 6, 138);
  const rightV = standbySweepSpec(fullMp, "tapeRight", 6, 138);
  assert.equal(leftV.from, 6);
  assert.equal(leftV.to, 138);
  assert.equal(rightV.from, 138);
  assert.equal(rightV.to, 6);
  assert.equal(standbySweepSpec(subtleMp, "scanline", 10, 170), null);
  assert.equal(standbySweepSpec(offMp, "tapeLeft", 6, 138), null);
  assert.equal(standbySweepSpec(fullMp, "scanline", 100, 50), null);
});

test("phaseFramesSpec differentiates tool, streaming, blocked, and thinking phases", () => {
  assert.equal(phaseFramesSpec("tool").frames[0], "▁");
  assert.equal(phaseFramesSpec("streaming").frames[0], "⠋");
  assert.equal(phaseFramesSpec("blocked").frames[0], "◆");
  assert.equal(phaseFramesSpec("thinking").frames[0], "◢");
});

test("computeScannerRange adapts to container width, supports asymmetric padRight, and falls back safely", () => {
  assert.deepEqual(computeScannerRange(300, 68, 4), { from: 4, to: 228 });
  assert.deepEqual(computeScannerRange(80, 68, 4), { from: 4, to: 16 });
  assert.deepEqual(computeScannerRange(null, 68, 4), { from: 4, to: 168 });
  // Asymmetric right padding (e.g. chamfered top-right inset) never exceeds w - lw - padRight
  assert.deepEqual(computeScannerRange(300, 68, 4, 20), { from: 4, to: 212 });
  assert.deepEqual(computeScannerRange(80, 68, 4, 20), { from: 4, to: 4 });
});

test("computeTierSliderLayout computes exact single-row emitter coordinates", () => {
  const layout = computeTierSliderLayout(3, 1, 248, 4);
  assert.ok(layout);
  assert.equal(layout.slotWidth, 80);
  assert.equal(layout.left, 98);
  assert.equal(layout.width, 52);

  assert.equal(computeTierSliderLayout(5, 0, 300, 4), null);
  assert.equal(computeTierSliderLayout(3, -1, 248, 4), null);
  assert.equal(computeTierSliderLayout(3, 0, 15, 4), null);
});

test("computePhaseAmbientKind prioritizes danger context and blocked state", () => {
  assert.equal(computePhaseAmbientKind("thinking", true, 90), "danger");
  assert.equal(computePhaseAmbientKind("blocked", true, 40), "blocked");
  assert.equal(computePhaseAmbientKind("tool", true, 40), "tool");
  assert.equal(computePhaseAmbientKind("streaming", true, 40), "streaming");
  assert.equal(computePhaseAmbientKind("thinking", true, 40), "thinking");
  assert.equal(computePhaseAmbientKind("thinking", false, 40), "idle");
});

test("computeRoleGridColumns keeps 1..3 roles on a single row unless very narrow", () => {
  assert.equal(computeRoleGridColumns(1, 280), 1);
  assert.equal(computeRoleGridColumns(2, 280), 2);
  assert.equal(computeRoleGridColumns(3, 280), 3);
  assert.equal(computeRoleGridColumns(3, 210), 2);
  assert.equal(computeRoleGridColumns(5, 280), 3);
  assert.equal(computeRoleGridColumns(5, 220), 2);
});

test("summarizeRoleWorkers aggregates live, working, blocked, queued, and settled counts with role aliases", () => {
  const res = summarizeRoleWorkers(
    ["scout", "implementer", "implementer", "reviewer"],
    [
      { role: "scout", status: "completed" },
      { role: "impl", status: "working" },
      { role: "impl", status: "working", dagState: "queued" },
      { role: "implementer", status: "blocked" },
      { role: "review", status: "completed" },
      { role: "reviewer", status: "error" },
    ],
  );
  assert.deepEqual(res.scout, { roleId: "scout", live: 0, working: 0, blocked: 0, queued: 0, settled: 1, total: 1 });
  assert.deepEqual(res.implementer, { roleId: "implementer", live: 2, working: 1, blocked: 1, queued: 1, settled: 0, total: 3 });
  assert.deepEqual(res.reviewer, { roleId: "reviewer", live: 0, working: 0, blocked: 0, queued: 0, settled: 2, total: 2 });
});

test("computeSequencerPeakConcurrency handles contiguous, overlapping, and zero-duration spans", () => {
  assert.equal(computeSequencerPeakConcurrency([]), 0);
  assert.equal(computeSequencerPeakConcurrency([{ startedAt: 100, endAt: 100 }]), 1);
  // Contiguous [0,10] + [10,20] => peak 1
  assert.equal(
    computeSequencerPeakConcurrency([
      { startedAt: 0, endAt: 10 },
      { startedAt: 10, endAt: 20 },
    ]),
    1,
  );
  // Overlapping 3 lanes
  assert.equal(
    computeSequencerPeakConcurrency([
      { startedAt: 0, endAt: 50 },
      { startedAt: 10, endAt: 40 },
      { startedAt: 20, endAt: 30 },
    ]),
    3,
  );
});

test("computeSequencerBarLayout clamps coordinates safely within track bounds", () => {
  assert.equal(computeSequencerBarLayout(0, 50, 10), null);
  assert.equal(computeSequencerBarLayout(0, 50, null), null);
  assert.deepEqual(computeSequencerBarLayout(25, 50, 200, 6), { left: 50, width: 100, right: 150 });
  // Tiny bar at right edge stays inside track with minBarPx
  assert.deepEqual(computeSequencerBarLayout(99, 1, 160, 6), { left: 154, width: 6, right: 160 });
});

test("formatSequencerRuler formats seconds, minutes, hours, and live vs settled end markers", () => {
  assert.deepEqual(formatSequencerRuler(0, false), { start: "-0s", mid: "", end: "END" });
  assert.deepEqual(formatSequencerRuler(40_000, true), { start: "-40s", mid: "-20s", end: "NOW" });
  assert.deepEqual(formatSequencerRuler(59_600, false), { start: "-1m", mid: "-30s", end: "END" });
  assert.deepEqual(formatSequencerRuler(3_580_000, false), { start: "-1h", mid: "-30m", end: "END" });
  assert.deepEqual(formatSequencerRuler(12 * 60_000, false), { start: "-12m", mid: "-6m", end: "END" });
  assert.deepEqual(formatSequencerRuler(2 * 3_600_000, true), { start: "-2h", mid: "-1h", end: "NOW" });
});

test("formatSequencerLaneLabels prefers title, then semantic termName, then numbered role code (never bare tXX)", () => {
  // Exact real-world scenario: 4 sequential unnamed scouts + 1 implementer, displayed newest-first
  const sessionWorkers = [
    { id: "w1", role: "scout", termName: "scout", address: "t41", startedAt: 1000, reused: false },
    { id: "w2", role: "scout", termName: "scout", address: "t42", startedAt: 2000, reused: false },
    { id: "w3", role: "scout", termName: "scout", address: "t43", startedAt: 3000, reused: false },
    { id: "w4", role: "scout", termName: "scout", address: "t44", startedAt: 4000, reused: false },
    { id: "w5", role: "implementer", termName: "impl", address: "t45", startedAt: 5000, reused: false },
  ];
  const displayNewestFirst = [...sessionWorkers].reverse();
  assert.deepEqual(formatSequencerLaneLabels(displayNewestFirst, sessionWorkers), [
    "IMPL",
    "SCOUT#4",
    "SCOUT#3",
    "SCOUT#2",
    "SCOUT#1",
  ]);

  // Explicit task title, custom Herdr termName, bare address fallback, and reused marker
  const mixed = [
    { id: "m1", role: "scout", termName: "scout-2", address: "t51", startedAt: 100, reused: false },
    { id: "m2", role: "implementer", termName: "impl", title: "排序修复", address: "t52", startedAt: 200, reused: true },
    { id: "m3", role: "reviewer", termName: "t53", address: "t53", startedAt: 300, reused: false },
    { id: "m4", role: "scout", termName: "cl-audit", title: "CL71252审计", address: "t54", startedAt: 400, reused: false },
  ];
  assert.deepEqual(formatSequencerLaneLabels(mixed, mixed), [
    "SCOUT-2",
    "排序修复*",
    "REV",
    "CL71252审计",
  ]);

  // Numbering stays stable across full session when items is only the latest slice
  const slice = sessionWorkers.slice(-2).reverse(); // [w5, w4]
  assert.deepEqual(formatSequencerLaneLabels(slice, sessionWorkers), ["IMPL", "SCOUT#4"]);
});

test("mergeWorkersWithLive hydrates worker title from live terminal labels", () => {
  const merged = mergeWorkersWithLive({
    telemetry: {
      workers: [
        { id: "w1", role: "implementer", termName: "impl", address: "t9", status: "working", startedAt: 1000 },
      ],
    },
    orchestratorId: "t1",
    terminals: [
      { address: "t9", state: "live", status: "working", parent: "t1", labels: { role: "implementer", title: "排序修复" } },
      { address: "t10", state: "live", status: "working", parent: "t1", name: "scout-2", labels: { role: "scout", title: "日志溯源" } },
    ],
    panes: [{ terminal: "t9" }, { terminal: "t10" }],
  });
  assert.equal(merged[0].title, "排序修复");
  assert.equal(merged[1].title, "日志溯源");
  assert.equal(merged[1].taskPreview, "日志溯源");
});

// ── Phase 2 unit tests ──

test("computeDarkCockpitState classifies alert, engaged, and cruise states", () => {
  const now = 1_000_000;
  // Calm cruise
  assert.equal(
    computeDarkCockpitState({ status: "idle", updatedAt: now - 1000, context: { percent: 30 } }, [], now).mode,
    "cruise",
  );
  // Engaged: main working / compacting / worker working
  assert.equal(
    computeDarkCockpitState({ status: "working", updatedAt: now - 1000 }, [], now).mode,
    "engaged",
  );
  assert.equal(
    computeDarkCockpitState({ status: "idle", cockpit: { compaction: { active: true } } }, [], now).mode,
    "engaged",
  );
  assert.equal(
    computeDarkCockpitState({ status: "idle" }, [{ status: "working" }], now).mode,
    "engaged",
  );
  // Alert: blocked/error/timeout worker, pendingAsk, stale telemetry, >=85% context
  assert.equal(
    computeDarkCockpitState({ status: "idle" }, [{ status: "blocked" }], now).reason,
    "worker_alert",
  );
  assert.equal(
    computeDarkCockpitState({ status: "idle" }, [{ status: "timeout" }], now).mode,
    "alert",
  );
  assert.equal(
    computeDarkCockpitState({ status: "working", cockpit: { pendingAsk: { title: "Go?" } } }, [], now).reason,
    "pending_ask",
  );
  assert.equal(
    computeDarkCockpitState({ status: "working", updatedAt: now - 65_000 }, [], now).reason,
    "telemetry_stale",
  );
  assert.equal(
    computeDarkCockpitState({ status: "idle", context: { percent: 85 } }, [], now).reason,
    "context_danger",
  );
});

test("cockpitPhaseMeta handles blocked phase and pendingAsk while keeping existing phases intact", () => {
  const blocked = { key: "blocked", label: "AWAIT INPUT", short: "WAIT", colorKey: "blocked", tone: "warn" };
  assert.deepEqual(cockpitPhaseMeta({ phase: "blocked" }, true, 0), blocked);
  assert.deepEqual(cockpitPhaseMeta({ phase: "blocked" }, false, 0), blocked);
  assert.deepEqual(cockpitPhaseMeta({ phase: "tool", pendingAsk: { title: "Confirm?" } }, true, 0), blocked);
  assert.deepEqual(cockpitPhaseMeta("blocked"), blocked);
});

test("buildOscilloscopeWaveform produces bounded multi-phase waveforms", () => {
  const now = 10_000;
  const checkBounds = (wf) => {
    assert.equal(wf.primary.length, 12);
    assert.equal(wf.secondary.length, 12);
    for (const v of [...wf.primary, ...wf.secondary]) {
      assert.ok(v >= 0 && v <= 1, `out of bounds: ${v}`);
    }
    assert.equal(typeof wf.peakLabel, "string");
  };

  // Compacting (active)
  const compActive = buildOscilloscopeWaveform({ compaction: { active: true } }, now, 12);
  assert.equal(compActive.mode, "compacting");
  checkBounds(compActive);

  // Compacting (recently completed within 2500ms)
  const compRecent = buildOscilloscopeWaveform({ compaction: { active: false, lastCompactedAt: now - 1200 } }, now, 12);
  assert.equal(compRecent.mode, "compacting");
  checkBounds(compRecent);

  // Blocked
  const blockedWf = buildOscilloscopeWaveform({ pendingAsk: { title: "Ask" } }, now, 12);
  assert.equal(blockedWf.mode, "blocked");
  checkBounds(blockedWf);

  // Streaming
  const streamWf = buildOscilloscopeWaveform({ phase: "streaming", speedHistory: [20, 40, 80], tokPerSec: 100 }, now, 12);
  assert.equal(streamWf.mode, "streaming");
  assert.equal(streamWf.peakLabel, "100/s");
  checkBounds(streamWf);

  // Thinking advances each second
  const thinkA = buildOscilloscopeWaveform({ phase: "thinking" }, now, 12);
  const thinkB = buildOscilloscopeWaveform({ phase: "thinking" }, now + 1000, 12);
  assert.equal(thinkA.mode, "thinking");
  assert.notDeepEqual(thinkA.primary, thinkB.primary);
  checkBounds(thinkA);
  assert.ok(thinkA.primary.every((v) => v >= 0.17 && v <= 0.47));

  // Tool adjusts with concurrency
  const tool1 = buildOscilloscopeWaveform({ phase: "tool", activeTool: { name: "bash" }, activeTools: [{ name: "bash" }] }, now, 12);
  const tool3 = buildOscilloscopeWaveform({ phase: "tool", activeTools: [{ name: "read" }, { name: "grep" }, { name: "edit" }] }, now, 12);
  assert.equal(tool1.mode, "tool");
  assert.equal(tool1.peakLabel, "BASH");
  assert.equal(tool3.peakLabel, "TOOL×3");
  assert.ok(Math.max(...tool3.primary) > Math.max(...tool1.primary));
  checkBounds(tool1);
  checkBounds(tool3);

  // Idle baseline
  const idleWf = buildOscilloscopeWaveform(null, now, 12);
  assert.equal(idleWf.mode, "idle");
  assert.ok(idleWf.primary.every((v) => v <= 0.1));
  checkBounds(idleWf);
});

test("buildSequencerPhaseSegments clips, categorizes, merges adjacent, and collapses slivers", () => {
  assert.deepEqual(buildSequencerPhaseSegments([], 0, 100), []);
  assert.deepEqual(buildSequencerPhaseSegments([{ phase: "thinking", startedAt: 10, endedAt: 20 }], 100, 100), []);

  const segs = buildSequencerPhaseSegments(
    [
      { phase: "thinking", startedAt: 0, endedAt: 20 },
      { phase: "thinking", startedAt: 20, endedAt: 30 }, // adjacent same kind -> merged
      { phase: "tool", startedAt: 30, endedAt: 50, toolName: "read" },
      { phase: "tool", startedAt: 50, endedAt: 50.8, toolName: "bash" }, // 0.8% sliver -> absorbed
      { phase: "tool", startedAt: 51, endedAt: 70, toolName: "edit" },
      { phase: "tool", startedAt: 70, endedAt: 85, toolName: "bash" },
      { phase: "tool", startedAt: 85, endedAt: 95, toolName: "ask_user" },
      { phase: "streaming", startedAt: 95, endedAt: 140 }, // clipped to 100
    ],
    10,
    110,
  );
  assert.deepEqual(
    segs.map((s) => s.kind),
    ["thinking", "tool_read", "tool_write", "tool_exec", "blocked", "streaming"],
  );
  assert.equal(Math.round(segs[0].leftPct), 0);
  assert.equal(Math.round(segs[0].widthPct), 20);
  assert.equal(Math.round(segs[segs.length - 1].leftPct + segs[segs.length - 1].widthPct), 100);
  assert.ok(segs.every((s) => s.widthPct >= 1.5));
});

test("resolveFireControlState tracks armed, engaged, rejected, and idle transitions", () => {
  const now = 50_000;
  assert.equal(resolveFireControlState(null, null, now).state, "idle");

  // Pending unacked command within 3000ms -> armed
  assert.deepEqual(
    resolveFireControlState(null, { id: "c1", type: "steer", at: now - 1000, message: "Sending" }, now),
    { state: "armed", cmdId: "c1", cmdType: "steer", message: "Sending" },
  );
  // Stale pending command (> 3000ms) -> idle
  assert.equal(
    resolveFireControlState(null, { id: "c1", type: "steer", at: now - 4000 }, now).state,
    "idle",
  );
  // Queued ack within 15000ms -> armed
  assert.equal(
    resolveFireControlState({ id: "c2", type: "tier", status: "queued", at: now - 10_000 }, null, now).state,
    "armed",
  );
  assert.equal(
    resolveFireControlState({ id: "c2", type: "tier", status: "queued", at: now - 16_000 }, null, now).state,
    "idle",
  );
  // Ok ack matching pending cmd -> engaged
  assert.equal(
    resolveFireControlState(
      { id: "c1", type: "steer", status: "ok", at: now - 500, message: "Applied" },
      { id: "c1", type: "steer", at: now - 800 },
      now,
    ).state,
    "engaged",
  );
  // Expired ok ack -> idle
  assert.equal(
    resolveFireControlState({ id: "c1", type: "steer", status: "ok", at: now - 3000 }, null, now, 2400).state,
    "idle",
  );
  // Rejected / error ack within TTL -> rejected
  assert.equal(
    resolveFireControlState({ id: "c3", type: "dispatch", status: "rejected", at: now - 500 }, null, now).state,
    "rejected",
  );
  assert.equal(
    resolveFireControlState({ id: "c4", type: "dispatch", status: "error", at: now - 500 }, null, now).state,
    "rejected",
  );
});

test("resolveSoundMode, nextSoundMode, and pending_ask notification sound", () => {
  assert.equal(resolveSoundMode(undefined), "off");
  assert.equal(resolveSoundMode("loud"), "off");
  assert.equal(resolveSoundMode("subtle"), "subtle");
  assert.equal(nextSoundMode("off"), "subtle");
  assert.equal(nextSoundMode("subtle"), "off");

  const ask = { title: "Deploy?", prompt: "Ship now?", startedAt: 100 };
  const events = detectDeckNotificationEvents(
    { terminalId: "t1", project: "Proj", status: "working", workerStates: {} },
    { terminalId: "t1", project: "Proj", status: "working", cockpit: { pendingAsk: ask }, workerStates: {} },
    1000,
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "pending_ask");
  assert.equal(events[0].sound, "blocked");

  // Same pendingAsk does not re-notify
  assert.deepEqual(
    detectDeckNotificationEvents(
      { terminalId: "t1", project: "Proj", status: "working", cockpit: { pendingAsk: ask }, workerStates: {} },
      { terminalId: "t1", project: "Proj", status: "working", cockpit: { pendingAsk: ask }, workerStates: {} },
      2000,
    ),
    [],
  );
});

test("extractTouchedActors and filterTouchedFiles support real mergeTouchedWithSubagents fields and aliases", () => {
  const files = [
    { key: "a.js", relPath: "a.js" },
    { key: "b.js", relPath: "b.js", byWorker: true, workerRole: "implementer", workerAddress: "t2" },
    { key: "c.js", relPath: "c.js", byWorker: true, workerRole: "implementer", workerAddress: "t3" },
    { key: "d.js", relPath: "d.js", actors: ["scout", "main"] },
  ];
  const actors = extractTouchedActors(files);
  assert.deepEqual(actors, [
    { id: "all", label: "ALL", count: 4 },
    { id: "main", label: "MAIN", count: 2 },
    { id: "implementer", label: "IMPLEMENTER", count: 2 },
    { id: "scout", label: "SCOUT", count: 1 },
  ]);
  assert.equal(filterTouchedFiles(files, "all").length, 4);
  assert.equal(filterTouchedFiles(files, "").length, 4);
  assert.deepEqual(filterTouchedFiles(files, "implementer").map((f) => f.key), ["b.js", "c.js"]);
  assert.deepEqual(filterTouchedFiles(files, "main").map((f) => f.key), ["a.js", "d.js"]);
  assert.deepEqual(filterTouchedFiles(files, "scout").map((f) => f.key), ["d.js"]);
});

test("mergeWorkersWithLive preserves cockpit and lastCmdAck on existing and synthetic workers", () => {
  const subCockpit = { phase: "blocked", pendingAsk: { title: "Need input" } };
  const subAck = { id: "cmd-1", type: "steer_turn", status: "ok", at: 500 };
  const merged = mergeWorkersWithLive({
    telemetry: {
      workers: [
        { id: "w1", role: "implementer", address: "t2", status: "working", cockpit: { phase: "thinking" } },
      ],
    },
    orchestratorId: "t1",
    terminals: [
      { address: "t2", state: "live", status: "working", parent: "t1" },
      { address: "t3", state: "live", status: "working", parent: "t1", labels: { role: "scout" } },
    ],
    panes: [],
    subTelemetryMap: {
      t2: { status: "blocked", cockpit: subCockpit, lastCmdAck: subAck },
      t3: { status: "working", cockpit: { phase: "tool" }, lastCmdAck: { id: "cmd-2", type: "abort", status: "queued", at: 600 } },
    },
  });
  const w1 = merged.find((w) => w.address === "t2");
  const w2 = merged.find((w) => w.address === "t3");
  assert.deepEqual(w1.cockpit, subCockpit);
  assert.deepEqual(w1.lastCmdAck, subAck);
  assert.deepEqual(w2.cockpit, { phase: "tool" });
  assert.equal(w2.lastCmdAck.id, "cmd-2");
});

test("resolveDrawerOpenState and toggleDrawerOverride manage breathing drawers with state transitions", () => {
  // Default auto-breathing
  assert.equal(resolveDrawerOpenState(null, false), false);
  assert.equal(resolveDrawerOpenState(null, true), true);

  // User manually expands while dormant (false -> open: true forActive: false)
  const manualOpen = toggleDrawerOverride(null, false);
  assert.deepEqual(manualOpen, { open: true, forActive: false });
  assert.equal(resolveDrawerOpenState(manualOpen, false), true);

  // User manually collapses while dormant -> stays collapsed while dormant, but auto-deploys when active!
  const manualClosed = toggleDrawerOverride(manualOpen, false);
  assert.deepEqual(manualClosed, { open: false, forActive: false });
  assert.equal(resolveDrawerOpenState(manualClosed, false), false);
  assert.equal(resolveDrawerOpenState(manualClosed, true), true);
});

test("resolveWingOpenState and toggleWingOverride default open and auto-reopen on active workers", () => {
  // Default open regardless of active worker state
  assert.equal(resolveWingOpenState(null, false), true);
  assert.equal(resolveWingOpenState(null, true), true);
  assert.equal(resolveWingOpenState(undefined, false), true);
  assert.equal(resolveWingOpenState({}, false), true);

  // Manual collapse while idle stays collapsed while idle, then auto-reopens when live workers appear
  const idleCollapse = toggleWingOverride(null, false);
  assert.deepEqual(idleCollapse, { open: false, forActive: false });
  assert.equal(resolveWingOpenState(idleCollapse, false), false);
  assert.equal(resolveWingOpenState(idleCollapse, true), true);

  // Manual reopen while idle
  const idleReopen = toggleWingOverride(idleCollapse, false);
  assert.deepEqual(idleReopen, { open: true, forActive: false });
  assert.equal(resolveWingOpenState(idleReopen, false), true);

  // Manual collapse while active stays collapsed while active, resets to open when back to idle
  const activeCollapse = toggleWingOverride(idleCollapse, true);
  assert.deepEqual(activeCollapse, { open: false, forActive: true });
  assert.equal(resolveWingOpenState(activeCollapse, true), false);
  assert.equal(resolveWingOpenState(activeCollapse, false), true);
});

test("partitionAgentPods auto-hides single bound agent and buckets idle overflow", () => {
  assert.equal(partitionAgentPods([], "t1").hidden, true);

  // Single agent already bound to Cockpit -> zero-redundancy hidden
  const single = [{ agent: { address: "t40" }, effectiveStatus: "idle", liveChildCount: 0 }];
  const singleRes = partitionAgentPods(single, "t40");
  assert.equal(singleRes.hidden, true);
  assert.equal(singleRes.singleMerged, true);

  // Single agent NOT bound to Cockpit (or has live children) -> stays visible
  assert.equal(partitionAgentPods(single, "t99").hidden, false);

  // 6 agents with 1 working + 1 selected + 4 idle -> 4 visible pods + 2 overflow idle
  const six = [
    { agent: { address: "t1" }, effectiveStatus: "working" },
    { agent: { address: "t2" }, effectiveStatus: "idle" },
    { agent: { address: "t3" }, effectiveStatus: "idle" },
    { agent: { address: "t4" }, effectiveStatus: "idle" },
    { agent: { address: "t5" }, effectiveStatus: "idle" },
    { agent: { address: "t6" }, effectiveStatus: "idle" },
  ];
  const res6 = partitionAgentPods(six, "t2", { maxPods: 4, showIdleOverflow: false });
  assert.equal(res6.hidden, false);
  assert.equal(res6.visiblePods.length, 4);
  assert.equal(res6.overflowIdle.length, 2);

  // Expanding overflow shows all 6
  const expanded6 = partitionAgentPods(six, "t2", { maxPods: 4, showIdleOverflow: true });
  assert.equal(expanded6.visiblePods.length, 6);
  assert.equal(expanded6.overflowIdle.length, 0);
});

test("summarizeTurnPhaseSpectrum aggregates thinking, tool, and streaming durations", () => {
  assert.equal(summarizeTurnPhaseSpectrum({ phaseHistory: [] }).hasData, false);

  const spec = summarizeTurnPhaseSpectrum({
    phaseHistory: [
      { phase: "thinking", startedAt: 1000, endedAt: 3000 },
      { phase: "tool", startedAt: 3000, endedAt: 7000 },
      { phase: "streaming", startedAt: 7000, endedAt: null },
    ],
    isWorking: true,
    now: 9000,
  });
  assert.equal(spec.hasData, true);
  assert.equal(spec.totalMs, 8000);
  assert.equal(spec.segments.length, 3);
  const summaryText = spec.summaryText;
  assert.match(summaryText, /THINK.*TOOL.*GEN/);
});

test("mapBilinearContextPct maps 0..50% to 0..75% and 50..100% to 75..100% with clamping", () => {
  assert.equal(mapBilinearContextPct(null), 0);
  assert.equal(mapBilinearContextPct(NaN), 0);
  assert.equal(mapBilinearContextPct(-10), 0);
  assert.equal(mapBilinearContextPct(0), 0);
  assert.equal(mapBilinearContextPct(10), 15);
  assert.equal(mapBilinearContextPct(25), 37.5);
  assert.equal(mapBilinearContextPct(50), 75);
  assert.equal(mapBilinearContextPct(75), 87.5);
  assert.equal(mapBilinearContextPct(100), 100);
  assert.equal(mapBilinearContextPct(150), 100);
});

test("resolveCompactionReserveFromSettings resolves model overrides, fallback, and disabled state", () => {
  assert.deepEqual(resolveCompactionReserveFromSettings(null), { enabled: true, reserveTokens: null });
  assert.deepEqual(
    resolveCompactionReserveFromSettings({ compaction: { enabled: false, reserveTokens: 200000 } }),
    { enabled: false, reserveTokens: null },
  );
  const cfg = {
    compaction: {
      reserveTokens: 16384,
      modelOverrides: {
        "google-vertex/gemini-helium": { reserveTokens: 600000 },
        "claude-sonnet": { reserveTokens: 400000 },
      },
    },
  };
  assert.deepEqual(
    resolveCompactionReserveFromSettings(cfg, "google-vertex", "gemini-helium"),
    { enabled: true, reserveTokens: 600000 },
  );
  assert.deepEqual(
    resolveCompactionReserveFromSettings(cfg, "anthropic", "claude-sonnet"),
    { enabled: true, reserveTokens: 400000 },
  );
  assert.deepEqual(
    resolveCompactionReserveFromSettings(cfg, "openai", "gpt-5"),
    { enabled: true, reserveTokens: 16384 },
  );
  assert.deepEqual(
    resolveCompactionReserveFromSettings({ compaction: { reserveTokens: -1 } }),
    { enabled: true, reserveTokens: null },
  );
});

test("resolveCompactionBudget computes custom gate, headroom, spillover, and defaults", () => {
  const custom = resolveCompactionBudget({
    tokens: 150000,
    contextWindow: 1000000,
    reserveTokens: 600000,
    compactionEnabled: true,
  });
  assert.equal(custom.hasCustomGate, true);
  assert.equal(custom.compactAtTokens, 400000);
  assert.equal(custom.compactAtPct, 40);
  assert.equal(custom.toCompactTokens, 250000);
  assert.equal(custom.toCompactPct, 62.5);
  assert.equal(custom.spilloverTokens, 0);
  assert.equal(custom.isOverGate, false);

  const standby = resolveCompactionBudget({
    tokens: null,
    contextWindow: 1000000,
    reserveTokens: 600000,
    compactionEnabled: true,
  });
  assert.equal(standby.toCompactTokens, 400000);
  assert.equal(standby.toCompactPct, 100);

  const over = resolveCompactionBudget({
    tokens: 450000,
    contextWindow: 1000000,
    reserveTokens: 600000,
    compactionEnabled: true,
  });
  assert.equal(over.toCompactTokens, 0);
  assert.equal(over.toCompactPct, 0);
  assert.equal(over.spilloverTokens, 50000);
  assert.equal(over.isOverGate, true);

  const fallback = resolveCompactionBudget({ tokens: 100000, contextWindow: 1000000 });
  assert.equal(fallback.hasCustomGate, false);
  assert.equal(fallback.compactionEnabled, true);
  assert.equal(fallback.compactAtPct, 50);
  assert.equal(fallback.compactAtTokens, null);
  assert.equal(fallback.toCompactTokens, null);
  assert.equal(fallback.toCompactPct, null);
  assert.equal(fallback.spilloverTokens, 0);

  const disabled = resolveCompactionBudget({
    tokens: 100000,
    contextWindow: 1000000,
    reserveTokens: 600000,
    compactionEnabled: false,
  });
  assert.equal(disabled.hasCustomGate, false);
  assert.equal(disabled.compactionEnabled, false);
  assert.equal(disabled.compactAtPct, null);
  assert.equal(disabled.toCompactPct, null);
  assert.equal(disabled.spilloverTokens, 0);
});

test("buildHeadroomFuelCells produces full, draining partial, and empty discrete fuel cells", () => {
  const full = buildHeadroomFuelCells(100, 12);
  assert.equal(full.length, 12);
  assert.ok(full.every((c) => c.full && c.lit && !c.partial));

  const mid = buildHeadroomFuelCells(62.5, 12); // 7.5 cells -> 7 full, 1 half, 4 empty
  assert.equal(mid.filter((c) => c.full).length, 7);
  assert.equal(mid.filter((c) => c.partial).length, 1);
  assert.equal(mid[7].partial, true);
  assert.ok(Math.abs(mid[7].fillRatio - 0.5) < 1e-9);
  assert.equal(mid.filter((c) => !c.lit).length, 4);

  const empty = buildHeadroomFuelCells(0, 12);
  assert.ok(empty.every((c) => !c.lit && !c.full && !c.partial && c.fillRatio === 0));

  const invalid = buildHeadroomFuelCells(null, 12);
  assert.ok(invalid.every((c) => !c.lit && c.fillRatio === 0));
});

test("formatContextHeroPctParts splits integer, decimal, and unit with immediate non-zero feedback", () => {
  assert.deepEqual(formatContextHeroPctParts(null), { intText: "—", decText: "", unitText: "" });
  assert.deepEqual(formatContextHeroPctParts(0), { intText: "0", decText: ".0", unitText: "%" });
  assert.deepEqual(formatContextHeroPctParts(0.02), { intText: "0", decText: ".1", unitText: "%" });
  assert.deepEqual(formatContextHeroPctParts(6.84), { intText: "6", decText: ".8", unitText: "%" });
  assert.deepEqual(formatContextHeroPctParts(24.02), { intText: "24", decText: ".0", unitText: "%" });
  assert.deepEqual(formatContextHeroPctParts(99.96), { intText: "100", decText: "", unitText: "%" });
  assert.deepEqual(formatContextHeroPctParts(120), { intText: "100", decText: "", unitText: "%" });
});

test("formatAgentPhaseCallsign avoids truncating streaming to STREAMIN and maps long tool names", () => {
  assert.equal(formatAgentPhaseCallsign({ isBlocked: true, isWorking: true, phase: "streaming" }), "BLOCKED");
  assert.equal(formatAgentPhaseCallsign({ isCompacting: true, isWorking: true }), "COMPACT");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, phase: "streaming" }), "STREAM");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, phase: "thinking" }), "THINK");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, phase: "waiting_sub" }), "WAIT_SUB");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, phase: "tool" }), "TOOL");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true }), "WORKING");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, activeToolName: "herdr_dispatch" }), "DISPATCH");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, activeToolName: "web_search" }), "SEARCH");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, activeToolName: "fetch_content" }), "FETCH");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, activeToolName: "get_search_content" }), "WEB_READ");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, activeToolName: "source_check" }), "VERIFY");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, activeToolName: "ask_user" }), "ASK_USER");
  assert.equal(formatAgentPhaseCallsign({ isWorking: true, activeToolName: "custom_long_tool" }), "CUSTOM_LONG_TOOL");
  assert.equal(formatAgentPhaseCallsign({ isWorking: false, subtitle: "Tab A" }), "Tab A");
  assert.equal(formatAgentPhaseCallsign({ isWorking: false }), "IDLE");
});

test("computeContextTone stays backward compatible and adapts to custom compactAtPct", () => {
  assert.equal(computeContextTone(30), "accent");
  assert.equal(computeContextTone(65), "working");
  assert.equal(computeContextTone(85), "blocked");

  assert.equal(computeContextTone(20, 38), "accent");
  assert.equal(computeContextTone(30, 38), "working");
  assert.equal(computeContextTone(37.9, 38), "working");
  assert.equal(computeContextTone(38, 38), "blocked");
  assert.equal(computeContextTone(42, 38), "blocked");
  assert.equal(computeContextTone(50, 38), "blocked");
  assert.equal(computeContextTone(70, 65), "blocked");
  // compactionEnabled: false passes null -> physical thresholds 60/80
  assert.equal(computeContextTone(45, null), "accent");
  assert.equal(computeContextTone(60, null), "working");
  assert.equal(computeContextTone(80, null), "blocked");
});

test("buildMechaTachometerGeometry computes dual-scale 24+6=30 segments, split gate, and compaction anchor", () => {
  // Standby (null)
  const standby = buildMechaTachometerGeometry({ pct: null });
  assert.equal(standby.segments.length, 30);
  assert.equal(standby.fineCount, 24);
  assert.equal(standby.coarseCount, 6);
  assert.equal(standby.segments.filter((s) => !s.coarse).length, 24);
  assert.equal(standby.segments.filter((s) => s.coarse).length, 6);
  assert.equal(standby.hasPct, false);
  assert.equal(standby.needle, null);
  assert.equal(standby.compactionGate, null);
  assert.ok(standby.segments.every((s) => s.lit === false && s.fillRatio === 0));
  assert.deepEqual(standby.splitGatePts, [["74.85%", "14.20%"], ["74.85%", "35.20%"]]);
  assert.equal(standby.subRailPts.length, 3);
  assert.equal(standby.overdriveRailPts.length, 3);
  assert.equal(standby.ticks.length, 7);
  assert.equal(standby.minorTicks.length, 5);

  // Standby (0%)
  const zero = buildMechaTachometerGeometry({ pct: 0 });
  assert.equal(zero.segments.length, 30);
  assert.equal(zero.needle, null);
  assert.ok(zero.segments.every((s) => s.lit === false));

  // Monotonic X across all 30 segments; slope before kneePct=10, flat 30.2% after
  for (let i = 1; i < standby.segments.length; i++) {
    const prev = standby.segments[i - 1];
    const cur = standby.segments[i];
    assert.ok(cur.x0 > prev.x1, `x should increase at seg ${i}`);
    if (cur.p1 <= standby.kneePct) {
      assert.ok(cur.botY0 < prev.botY0, `botY should climb before knee at seg ${i}`);
    } else if (cur.p0 >= standby.kneePct) {
      assert.equal(cur.botY0, 30.2);
      assert.equal(cur.botY1, 30.2);
    }
  }

  // Three-zone height progression with custom compactAtPct=38
  const gated = buildMechaTachometerGeometry({ pct: 32, compactAtPct: 38 });
  assert.ok(gated.compactionGate);
  assert.equal(gated.compactionGate.pct, 38);
  assert.ok(gated.compactionGate.xPct > 50 && gated.compactionGate.xPct < 74);
  assert.equal(gated.compactionGate.pts.length, 2);
  assert.equal(gated.compactionGate.yPct, 33.7);
  assert.deepEqual(gated.compactionGate.pts[0][1], "30.80%");
  assert.deepEqual(gated.compactionGate.pts[1][1], "33.60%");
  // Segments above custom gate 38% (even < 50%) are critical
  assert.ok(gated.segments.some((s) => s.pMid >= 38 && s.pMid < 50 && s.zone === "critical"));
  assert.ok(gated.segments.some((s) => s.zone === "elevated" && s.lit));
  assert.ok(gated.segments.every((s) => s.zone !== "critical" || !s.lit));

  // Boundary compactAtPct=95 still generates compactionGate
  const gated95 = buildMechaTachometerGeometry({ pct: 90, compactAtPct: 95 });
  assert.ok(gated95.compactionGate);
  assert.equal(gated95.compactionGate.pct, 95);

  const nom = gated.segments.find((s) => s.zone === "nominal");
  const elev = gated.segments.find((s) => s.zone === "elevated");
  const crit = gated.segments.find((s) => s.zone === "critical");
  assert.ok(nom && elev && crit);
  assert.equal(elev.heightPct, 11.8);
  assert.equal(crit.heightPct, 14.0);
  assert.ok(crit.heightPct > elev.heightPct && elev.heightPct > nom.heightPct);

  // Lit states: 50% lights all 24 fine segments and 0 coarse overdrive blocks
  const g50 = buildMechaTachometerGeometry({ pct: 50 });
  assert.ok(g50.needle !== null);
  assert.equal(g50.clampedPct, 50);
  assert.equal(g50.segments.filter((s) => !s.coarse && s.lit).length, 24);
  assert.equal(g50.segments.filter((s) => s.coarse && s.lit).length, 0);
  assert.equal(g50.segments[0].lit, true);
  assert.equal(g50.segments[0].fillRatio, 1);
  assert.equal(g50.segments[29].lit, false);

  // 75% lights half of overdrive blocks
  const g75 = buildMechaTachometerGeometry({ pct: 75 });
  assert.equal(g75.segments.filter((s) => s.coarse && s.lit).length, 3);

  // 120% clamps to 100% and lights all 30 segments
  const g120 = buildMechaTachometerGeometry({ pct: 120 });
  assert.equal(g120.clampedPct, 100);
  assert.ok(g120.needle !== null);
  assert.ok(g120.segments.every((s) => s.lit === true && s.fillRatio === 1));
});

test("isInprocWorker and mergeWorkersWithLive handle active and settled inproc DAG nodes", () => {
  assert.equal(isInprocWorker(null), false);
  assert.equal(isInprocWorker({ address: "t1", runtime: "pty" }), false);
  assert.equal(isInprocWorker({ address: "inproc:plan_a" }), true);
  assert.equal(isInprocWorker({ address: "custom", runtime: "inproc" }), true);

  const merged = mergeWorkersWithLive({
    telemetry: {
      workers: [
        {
          id: "c1:0",
          address: "inproc:plan_a",
          role: "scout",
          termName: "plan_a",
          status: "working",
          runtime: "inproc",
          isolation: "none",
          dagState: "queued",
          turn: 2,
          taskFull: "inspect",
        },
        {
          id: "c1:1",
          address: "inproc:impl_b",
          role: "implementer",
          termName: "impl_b",
          status: "completed",
          runtime: "inproc",
          isolation: "overlay",
          turn: 4,
          reportText: "Done!",
        },
      ],
    },
    orchestratorId: "orch1",
    terminals: [],
    panes: [{ terminal: "inproc:plan_a" }],
    subTelemetryMap: {},
  });

  assert.equal(merged.length, 2);
  const w0 = merged[0];
  assert.equal(w0.runtime, "inproc");
  assert.equal(w0.isLive, true);
  assert.equal(w0.livePane, false);
  assert.equal(w0.status, "working");
  assert.equal(w0.dagState, "queued");
  assert.equal(w0.isolation, "none");
  assert.equal(w0.turn, 2);

  const w1 = merged[1];
  assert.equal(w1.runtime, "inproc");
  assert.equal(w1.isLive, false);
  assert.equal(w1.livePane, false);
  assert.equal(w1.status, "completed");
  assert.equal(w1.isolation, "overlay");
  assert.equal(w1.hasReport, true);
  assert.equal(w1.turn, 4);
});

test("buildMechaRelayFrames generates 5 discrete stepped mechanical cadences for 8-cell and 4-cell arrays", () => {
  // Thinking: FCS dual-pincer center-lock
  const think = buildMechaRelayFrames("thinking", 8);
  assert.equal(think.frames[0], "▇▁▁▁▁▁▁▇");
  assert.equal(think.frames[3], "▁▁▁██▁▁▁");

  // Tool: strictly unidirectional stepped relay
  const tool = buildMechaRelayFrames("tool", 8);
  assert.equal(tool.frames[0], "▇▁▁▁▁▁▁▁");
  assert.equal(tool.frames[1], "▄▇▁▁▁▁▁▁");
  assert.equal(tool.frames.at(-1), "▁▁▁▁▁▁▁▁");

  // Streaming: real data-driven tok/s TX bus level
  const streamLow = buildMechaRelayFrames("streaming", 8, 25);
  const streamHigh = buildMechaRelayFrames("streaming", 8, 160);
  const countLit = (s) => [...s].filter((c) => c === "▇" || c === "█").length;
  assert.ok(countLit(streamHigh.frames[0]) > countLit(streamLow.frames[0]));

  // Compacting: inward compression pistons (8-cell & 4-cell)
  const comp8 = buildMechaRelayFrames("compacting", 8);
  assert.equal(comp8.frames[0], "█▄▁▁▁▁▄█");
  assert.ok(comp8.frames.some((f) => f.includes("██")));
  const comp4 = buildMechaRelayFrames("compacting", 4);
  assert.equal(comp4.frames[0], "█▁▁█");

  // Blocked: 2-beat Master Caution hard strobe
  const blk = buildMechaRelayFrames("blocked", 8);
  assert.equal(blk.frames.length, 8);
  assert.ok(blk.frames[0].includes("█"));
  assert.ok(!blk.frames[1].includes("█"));
  assert.ok(blk.frames[2].includes("█"));
  assert.ok(!blk.frames[5].includes("█"));
});

test("buildMonolithicFcsSeamGeometry and computeTtftHealthCells compute unified visor coordinates and latency pips", () => {
  const seam = buildMonolithicFcsSeamGeometry({ upperSplitPct: 40, lowerSplitPct: 50 });
  assert.equal(seam.upperJointXPct, 40);
  assert.equal(seam.lowerJointXPct, 50);
  assert.equal(seam.primaryPts.length, 4);
  assert.deepEqual(seam.primaryPts[1], ["40.00%", "14.00%"]);
  assert.deepEqual(seam.accentBridgePts[3], ["50.00%", "86.00%"]);

  assert.deepEqual(computeTtftHealthCells(null), { active: false, count: 4, litCount: 0, tone: "dim" });
  assert.deepEqual(computeTtftHealthCells(420, 4), { active: true, count: 4, litCount: 4, tone: "cool" });
  assert.deepEqual(computeTtftHealthCells(1400, 4), { active: true, count: 4, litCount: 3, tone: "cool" });
  assert.deepEqual(computeTtftHealthCells(2600, 4), { active: true, count: 4, litCount: 2, tone: "steel" });
  assert.deepEqual(computeTtftHealthCells(5200, 4), { active: true, count: 4, litCount: 1, tone: "warn" });
});

test("buildEccentricGyroCoreGeometry computes 3-ring isotropic gyro and crescent curve-hugging callout indents", () => {
  const g = buildEccentricGyroCoreGeometry({
    pct: 22.5,
    compactAtPct: 28,
    toCompactPct: 68,
    compactMode: false,
  });
  assert.equal(g.segments.length, 28); // 21 fine + 7 coarse overdrive
  assert.equal(g.fuelSegments.length, 12); // 6 + 6 concentric fuel plates
  assert.ok(g.segments.some((s) => s.lit));
  assert.ok(g.fuelSegments.some((f) => f.full));
  assert.ok(g.compactionGate !== null);
  assert.ok(g.needle !== null);

  // Verify the 4 callout indents form a true crescent curve (shoulder < equator > jaw)
  assert.equal(g.callouts.length, 4);
  const [cBurn, cCache, cThrpt, cTtft] = g.callouts;
  assert.ok(cCache.leftPx > cBurn.leftPx, "CACHE at equator should step further right than BURN at top shoulder");
  assert.ok(cThrpt.leftPx > cTtft.leftPx, "THRPT near equator should step further right than TTFT at bottom jaw");
});

test("buildCenteredBiWingGyroGeometry centers 3-ring gyro at cx=50% with symmetric lateral bi-wings and 4 X-reticle sights", () => {
  const g = buildCenteredBiWingGyroGeometry({
    pct: 27.3,
    compactAtPct: 28,
    toCompactPct: 42,
    visorWidth: 292,
  });
  assert.equal(g.sizeTier, "lg");
  assert.equal(g.cx, g.canvasW * 0.5, "Gyro core must be 100% centered horizontally");
  assert.equal(g.cy, g.chamberH * 0.5, "Gyro core must be 100% centered vertically");
  assert.equal(g.segments.length, 28);
  assert.equal(g.fuelSegments.length, 12);
  assert.equal(g.wingInnerArcs.length, 2);
  assert.equal(g.wingOuterArcs.length, 2);
  assert.equal(g.wingPitchTicks.length, 6);
  assert.equal(g.cornerSights.length, 4);
  assert.equal(g.radarRingArcs.length, 4);
  assert.equal(g.azimuthRays.length, 4);
  assert.ok(g.coreShieldPoly.length >= 30);
  assert.ok(g.horizonWingLines.length === 2);
  assert.ok(g.compactionGate !== null);
  assert.ok(g.needle !== null);
});

test("buildWingTxRateSeries preserves unmodulated real speedHistory and peak normalization", () => {
  const empty = buildWingTxRateSeries([], null, null, 20);
  assert.equal(empty.hasSignal, false);
  assert.equal(empty.pointCount, 0);

  const live = buildWingTxRateSeries([20, 40, 80], 100, 100, 20);
  assert.equal(live.hasSignal, true);
  assert.equal(live.pointCount, 4);
  assert.equal(live.peak, 100);
  assert.equal(live.latest, 100);
  assert.deepEqual(live.normalized, [0.2, 0.4, 0.8, 1.0]);

  const refPeak = buildWingTxRateSeries([25, 50], null, 200, 20);
  assert.equal(refPeak.peak, 200);
  assert.deepEqual(refPeak.normalized, [0.125, 0.25]);
});

test("buildWingPhaseLogicTrace maps real phaseHistory durations to ordered 3-rail logic levels", () => {
  const idle = buildWingPhaseLogicTrace([], "idle", null, 10_000, 16);
  assert.equal(idle.hasSignal, false);
  assert.equal(idle.count, 0);

  const trace = buildWingPhaseLogicTrace(
    [
      { phase: "thinking", startedAt: 1000, endedAt: 3000 },
      { phase: "tool", toolName: "bash", startedAt: 3000, endedAt: 4200 },
      { phase: "streaming", startedAt: 4200, endedAt: 7000 },
    ],
    "streaming",
    null,
    7000,
    16,
  );
  assert.equal(trace.hasSignal, true);
  assert.equal(trace.count, 3);
  assert.equal(trace.segments[0].u0, 0);
  assert.equal(trace.segments[2].u1, 1);
  assert.ok(trace.segments[0].level < trace.segments[1].level, "THINK rail < TOOL rail");
  assert.ok(trace.segments[1].level < trace.segments[2].level, "TOOL rail < STREAM rail");
  assert.equal(trace.segments[1].label, "BASH");
  assert.ok(trace.tooltip.includes("THINK") && trace.tooltip.includes("BASH") && trace.tooltip.includes("STREAM"));
});

test("HARNESS // BAY 2.0: extractSwarmCommonPrefix, adaptive pod grid, tool badges, fuel cells, DAG stages & sequencer live zoom", () => {
  const pref = extractSwarmCommonPrefix([
    "ef-audit-sched-clock",
    "ef-audit-pool-reset",
    "ef-audit-life-destroy",
    "ef-audit-attr-determ",
    "ef-audit-asset-scan",
  ]);
  assert.equal(pref.prefix, "EF-AUDIT");
  assert.deepEqual(pref.labels, [
    "sched-clock",
    "pool-reset",
    "life-destroy",
    "attr-determ",
    "asset-scan",
  ]);
  const noPref = extractSwarmCommonPrefix(["alpha-task", "beta-task"]);
  assert.equal(noPref.prefix, null);

  assert.equal(computeHarnessPodGridColumns(1, 260), 1);
  assert.equal(computeHarnessPodGridColumns(5, 260), 2);
  assert.equal(computeHarnessPodGridColumns(7, 260), 3);
  assert.equal(computeHarnessPodGridColumns(7, 210), 2);

  assert.deepEqual(
    formatPodToolBadge({ cockpit: { activeTool: { name: "read EffectProcessStepBase.cs", target: null } } }),
    { verb: "READ", target: "EffectProcessStepBase.cs", tone: "cool" },
  );
  assert.deepEqual(
    formatPodToolBadge({ cockpit: { activeTool: { name: "$ npm test", target: null } } }),
    { verb: "BASH", target: "npm test", tone: "working" },
  );
  assert.deepEqual(
    formatPodToolBadge({ cockpit: { activeTool: { name: "edit", target: "GameEffect.cs" } } }),
    { verb: "EDIT", target: "GameEffect.cs", tone: "accent" },
  );

  assert.deepEqual(buildPodTurnFuelCells(0, 10, 5), ["empty", "empty", "empty", "empty", "empty"]);
  assert.deepEqual(buildPodTurnFuelCells(6, 10, 5), ["filled", "filled", "active", "empty", "empty"]);

  const flat = partitionHarnessDagStages([
    { id: "a", termName: "a", status: "working" },
    { id: "b", termName: "b", status: "working" },
  ]);
  assert.equal(flat, null);

  const stages = partitionHarnessDagStages([
    { id: "w1", nodeId: "scout", status: "working" },
    { id: "w2", nodeId: "impl1", dependsOn: ["scout"], dagState: "queued", status: "working" },
    { id: "w3", nodeId: "impl2", dependsOn: ["scout"], dagState: "queued", status: "working" },
  ]);
  assert.equal(stages.length, 2);
  assert.equal(stages[0].label, "STAGE 01 // SINGLE");
  assert.equal(stages[1].label, "STAGE 02 // QUEUED");

  const summary = summarizeSwarmActivity([
    { runtime: "inproc", isolation: "overlay", status: "working", cockpit: { activeTool: { name: "read", target: "a.cs" }, tokPerSec: 60 } },
    { runtime: "inproc", isolation: "none", status: "working", dagState: "verifying", verifyStatus: "npm test", cockpit: { activeTool: { name: "verify/merge", target: "npm test" } } },
  ]);
  assert.equal(summary.inprocCount, 2);
  assert.equal(summary.overlayCount, 1);
  assert.equal(summary.verifyingCount, 1);
  assert.equal(summary.verifyStatus, "npm test");
  assert.equal(summary.totalTokPerSec, 60);

  // Live zoom drops old -10m settled run when active wave has >=2 workers
  const now = 1_000_000;
  const seqWin = selectSequencerWindow(
    [
      { id: "old", status: "completed", startedAt: now - 600_000, finishedAt: now - 540_000 },
      { id: "l1", status: "working", startedAt: now - 45_000 },
      { id: "l2", status: "working", startedAt: now - 44_000 },
    ],
    now,
    true,
  );
  assert.deepEqual(seqWin.map((w) => w.id), ["l1", "l2"]);

  // Inproc usage & multi-dispatch cost rollup without address collision
  const merged = mergeWorkersWithLive({
    telemetry: {
      workers: [
        { id: "c1:0", address: "inproc:scout", runtime: "inproc", status: "completed", model: "google-vertex/gemini-4-neon:high", usage: { cost: 0.05, contextPercent: 14 }, modifiedFiles: ["a.ts"] },
        { id: "c2:0", address: "inproc:scout", runtime: "inproc", status: "completed", model: "google-vertex/gemini-4-neon:high", usage: { cost: 0.07, contextPercent: 22 } },
      ],
    },
    terminals: [],
    panes: [],
  });
  assert.equal(merged[0].subCost, 0.05);
  assert.equal(merged[0].subContextPercent, 14);
  assert.equal(merged[0].subTouchedTotals.files, 1);
  assert.equal(merged[0].subModel, "gemini-4-neon");
  const rollup = computeSessionCostRollup(1.0, merged);
  assert.ok(Math.abs(rollup.subCost - 0.12) < 1e-9, "distinct inproc dispatches with same node name must sum costs");
});

test("renderCrispText prevents shadow layer wrapping with right(-1) and whitespace_nowrap/truncate", async () => {
  const { registerHooks } = await import("node:module");
  const gpuiKitStub =
    "data:text/javascript," +
    encodeURIComponent(
      `const mk = (kind) => {
        const node = {
          kind,
          calls: [],
          children: [],
          when(cond, fn) { if (cond) fn(proxy); return proxy; },
          child(c) { node.children.push(c); return proxy; },
        };
        const proxy = new Proxy(node, {
          get(target, prop) {
            if (prop in target) return target[prop];
            return (...args) => { target.calls.push([String(prop), ...args]); return proxy; };
          },
        });
        return proxy;
      };
      export const div = () => mk("div");
      export const image = () => mk("image");
      export const svg = () => mk("svg");
      export const PathBuilder = { fill: () => mk("path"), stroke: () => mk("path") };
      export const Background = {
        linear_gradient: (...args) => ({ type: "linear_gradient", args }),
        pattern_slash: (...args) => ({ type: "pattern_slash", args }),
        checkerboard: (...args) => ({ type: "checkerboard", args }),
      };`,
    );
  const gpuiBaseStub =
    "data:text/javascript," +
    encodeURIComponent("export const h_flex = () => ({}); export const v_flex = () => ({});");
  const herdrStub =
    "data:text/javascript," +
    encodeURIComponent(
      "export const layout = {}; export const layoutOptions = {}; export const run = () => {}; export const setShared = () => {}; export const settings = () => ({ font_family: 'Mono' }); export const shared = () => null; export const window = () => ({});",
    );

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "gpui-kit") return { url: gpuiKitStub, shortCircuit: true };
      if (specifier === "gpui-base") return { url: gpuiBaseStub, shortCircuit: true };
      if (specifier === "herdr") return { url: herdrStub, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
  let renderCrispText;
  try {
    const chromeUrl = new URL("../mod/pi-deck/chrome_primitives.js", import.meta.url).href;
    ({ renderCrispText } = await import(chromeUrl));
  } finally {
    hooks.deregister();
  }

  const hasCall = (node, name, ...args) =>
    node.calls.some(([n, ...a]) => n === name && a.length === args.length && a.every((v, i) => v === args[i]));

  // Normal mode (truncate: false)
  const normal = renderCrispText({ text: "13", font: "Mono", size: 28, color: "#fff" });
  const [normalShadow, normalFg] = normal.children;
  assert.ok(hasCall(normalShadow, "right", -1), "shadow layer must set right(-1)");
  assert.ok(hasCall(normalShadow, "whitespace_nowrap"), "shadow layer must set whitespace_nowrap when truncate=false");
  assert.ok(!hasCall(normalShadow, "truncate"), "shadow layer must not truncate when truncate=false");
  assert.ok(hasCall(normalFg, "whitespace_nowrap"), "foreground layer must set whitespace_nowrap when truncate=false");
  assert.ok(!hasCall(normalFg, "truncate"), "foreground layer must not truncate when truncate=false");

  // Truncate mode (truncate: true)
  const truncated = renderCrispText({ text: "LONG TEXT", font: "Mono", size: 12, color: "#fff", truncate: true });
  const [truncShadow, truncFg] = truncated.children;
  assert.ok(hasCall(truncShadow, "right", -1), "shadow layer must set right(-1) when truncate=true");
  assert.ok(hasCall(truncShadow, "truncate"), "shadow layer must call truncate() when truncate=true");
  assert.ok(!hasCall(truncShadow, "whitespace_nowrap"), "shadow layer must not set whitespace_nowrap when truncate=true");
  assert.ok(hasCall(truncFg, "w_full"), "foreground layer must call w_full() when truncate=true");
  assert.ok(hasCall(truncFg, "truncate"), "foreground layer must call truncate() when truncate=true");
  assert.ok(!hasCall(truncFg, "whitespace_nowrap"), "foreground layer must not set whitespace_nowrap when truncate=true");
});

test("renderBayArmorFrame renders distinct harness/neural/workspace armor layers and fallback", async () => {
  const { registerHooks } = await import("node:module");
  const gpuiKitStub =
    "data:text/javascript," +
    encodeURIComponent(
      `const mk = (kind) => {
        const node = {
          kind,
          calls: [],
          children: [],
          when(cond, fn) { if (cond) fn(proxy); return proxy; },
          child(c) { node.children.push(c); return proxy; },
          build() { return { kind, calls: [...target.calls] }; },
        };
        const target = node;
        const proxy = new Proxy(node, {
          get(t, prop) {
            if (prop in t) return t[prop];
            return (...args) => { t.calls.push([String(prop), ...args]); return proxy; };
          },
        });
        return proxy;
      };
      export const div = () => mk("div");
      export const image = () => mk("image");
      export const svg = () => mk("svg");
      export const PathBuilder = { fill: () => mk("fill"), stroke: () => mk("stroke") };
      export const Background = {
        linear_gradient: (...args) => ({ type: "linear_gradient", args }),
        pattern_slash: (...args) => ({ type: "pattern_slash", args }),
        checkerboard: (...args) => ({ type: "checkerboard", args }),
      };`,
    );
  const gpuiBaseStub =
    "data:text/javascript," +
    encodeURIComponent("export const h_flex = () => ({}); export const v_flex = () => ({});");
  const herdrStub =
    "data:text/javascript," +
    encodeURIComponent(
      "export const layout = {}; export const layoutOptions = {}; export const run = () => {}; export const setShared = () => {}; export const settings = () => ({ font_family: 'Mono' }); export const shared = () => null; export const window = () => ({});",
    );

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "gpui-kit") return { url: gpuiKitStub, shortCircuit: true };
      if (specifier === "gpui-base") return { url: gpuiBaseStub, shortCircuit: true };
      if (specifier === "herdr") return { url: herdrStub, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });

  const prevWindow = globalThis.window;
  let renderBayArmorFrame;
  try {
    const chromeUrl = new URL("../mod/pi-deck/chrome_primitives.js?armor-test", import.meta.url).href;
    ({ renderBayArmorFrame } = await import(chromeUrl));
  } finally {
    hooks.deregister();
  }

  try {
    // Fallback mode (no paint_path)
    globalThis.window = {};
    for (const variant of ["harness", "neural", "workspace"]) {
      const fb = renderBayArmorFrame({ variant, borderCol: "#ffffff22" });
      assert.equal(fb.kind, "div");
      assert.ok(fb.calls.some(([n]) => n === "border_1"), `${variant} fallback must set border_1`);
      assert.ok(
        fb.calls.some(([n, c]) => n === "border_color" && c === "#ffffff22"),
        `${variant} fallback must apply borderCol`,
      );
      assert.equal(fb.children.length, 0, `${variant} fallback must not emit painted children`);
    }

    // Painted mode (purified MK-IV matte anodized plate)
    const mkPainter = () => {
      const painted = [];
      const paint_path = (path, paint) => {
        painted.push({ path, paint });
        const n = {
          kind: "painted",
          calls: [],
          when(cond, fn) { if (cond) fn(p); return p; },
        };
        const p = new Proxy(n, {
          get(t, prop) {
            if (prop in t) return t[prop];
            return (...args) => { t.calls.push([String(prop), ...args]); return p; };
          },
        });
        return p;
      };
      return { painted, paint_path };
    };

    const sigs = {};
    for (const variant of ["harness", "neural", "workspace"]) {
      const { painted, paint_path } = mkPainter();
      globalThis.window = { paint_path };
      const frame = renderBayArmorFrame({
        variant,
        borderCol: "#ffffff30",
        accentCol: "#e35d3c",
        leftRailCol: "#e35d3c",
        leftRailPulse: variant === "harness",
        active: true,
      });
      assert.ok(painted.length >= 6, `${variant} should emit clean matte armor stack`);
      const bgKeys = painted
        .filter((e) => e.paint && typeof e.paint === "object")
        .map((e) => JSON.stringify(e.paint));
      assert.ok(bgKeys.some((k) => k.includes("linear_gradient")), `${variant} must use linear_gradient base`);
      assert.ok(!bgKeys.some((k) => k.includes("checkerboard")), `${variant} must not emit noisy checkerboard texture`);
      assert.ok(!bgKeys.some((k) => k.includes("pattern_slash")), `${variant} must not emit noisy pattern_slash texture`);
      const fasteners = frame.children.filter((c) => c?.kind === "div");
      assert.equal(fasteners.length, 0, `${variant} must not emit corner micro-fastener rivet dots`);
      const pathSig = painted.map((e) => JSON.stringify(e.path?.calls ?? []));
      sigs[variant] = JSON.stringify({ bgKeys, pathCount: painted.length, pathSig });
    }

    assert.notEqual(sigs.harness, sigs.neural, "harness and neural must have distinct seam geometries");
    assert.notEqual(sigs.harness, sigs.workspace, "harness and workspace must have distinct seam geometries");
    assert.notEqual(sigs.neural, sigs.workspace, "neural and workspace must have distinct seam geometries");
  } finally {
    globalThis.window = prevWindow;
  }
});

test("MK-XI // SOLAR ECLIPSE primitives: bulkheads, dogleg seam, pure obsidian cells, magnetic beams, inverted halt monolith, ordnance switch", async () => {
  const { registerHooks } = await import("node:module");
  const gpuiKitStub =
    "data:text/javascript," +
    encodeURIComponent(
      `const mk = (kind, arg = null) => {
        const node = {
          kind,
          arg,
          calls: [],
          kids: [],
          when(cond, fn) { if (cond) fn(proxy); return proxy; },
          hover(fn) { fn(mk("hover")); return proxy; },
          child(c) { node.kids.push(c); return proxy; },
          children(arr) { if (Array.isArray(arr)) node.kids.push(...arr); return proxy; },
          build() { return { kind, calls: [...node.calls] }; },
        };
        const proxy = new Proxy(node, {
          get(t, prop) {
            if (prop === "cursor") throw new TypeError("unknown element method 'cursor'");
            if (prop in t) return t[prop];
            return (...args) => { t.calls.push([String(prop), ...args]); return proxy; };
          },
        });
        return proxy;
      };
      export const div = () => mk("div");
      export const image = () => mk("image");
      export const svg = (p) => mk("svg", p);
      export const PathBuilder = { fill: () => mk("fill"), stroke: () => mk("stroke") };
      export const Background = {
        stop: (col, pct) => ({ type: "stop", col, pct }),
        linear_gradient: (...args) => ({ type: "linear_gradient", args }),
        pattern_slash: (...args) => ({ type: "pattern_slash", args }),
        checkerboard: (...args) => ({ type: "checkerboard", args }),
      };`,
    );
  const gpuiBaseStub =
    "data:text/javascript," +
    encodeURIComponent(
      `const mk = (kind) => {
        const node = {
          kind,
          calls: [],
          kids: [],
          when(cond, fn) { if (cond) fn(proxy); return proxy; },
          hover(fn) { fn(mk("hover")); return proxy; },
          child(c) { node.kids.push(c); return proxy; },
          children(arr) { if (Array.isArray(arr)) node.kids.push(...arr); return proxy; },
        };
        const proxy = new Proxy(node, {
          get(t, prop) {
            if (prop in t) return t[prop];
            return (...args) => { t.calls.push([String(prop), ...args]); return proxy; };
          },
        });
        return proxy;
      };
      export const h_flex = () => mk("h_flex");
      export const v_flex = () => mk("v_flex");
      export const HoverCard = {};
      export const Popover = { new: (id) => mk("Popover").id(id) };`,
    );
  const herdrStub =
    "data:text/javascript," +
    encodeURIComponent(
      "export const layout = {}; export const layoutOptions = {}; export const run = () => {}; export const setShared = () => {}; export const settings = () => ({ font_family: 'Mono' }); export const shared = () => null; export const window = () => ({});",
    );

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "gpui-kit") return { url: gpuiKitStub, shortCircuit: true };
      if (specifier === "gpui-base") return { url: gpuiBaseStub, shortCircuit: true };
      if (specifier === "herdr") return { url: herdrStub, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });

  const prevWindow = globalThis.window;
  let chromeMod;
  let lensMod;
  let shapesMod;
  try {
    chromeMod = await import(new URL("../mod/pi-deck/chrome_primitives.js?mk4-test", import.meta.url).href);
    lensMod = await import(new URL("../mod/pi-deck/lens_primitives.js?mk4-test", import.meta.url).href);
    shapesMod = await import(new URL("../mod/pi-deck/mecha_shapes.js?mk4-test", import.meta.url).href);
  } finally {
    hooks.deregister();
  }

  const hasCall = (node, name, ...args) =>
    node?.calls?.some(([n, ...a]) => n === name && a.length === args.length && a.every((v, i) => v === args[i]));

  const findAll = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (pred(node)) out.push(node);
    if (Array.isArray(node.kids)) {
      for (const c of node.kids) findAll(c, pred, out);
    }
    return out;
  };

  const hasText = (root, text) =>
    findAll(root, (n) => Array.isArray(n.kids) && n.kids.includes(text)).length > 0;

  try {
    const painted = [];
    globalThis.window = {
      paint_path: (path, paint) => {
        painted.push({ path, paint });
        const n = { kind: "painted", calls: [], kids: [], when(cond, fn) { if (cond) fn(p); return p; } };
        const p = new Proxy(n, {
          get(t, prop) {
            if (prop in t) return t[prop];
            return (...args) => { t.calls.push([String(prop), ...args]); return p; };
          },
        });
        return p;
      },
    };

    // MONOLITH_SURFACE BLACK-PANEL // RIM & BLADE pure obsidian tokens
    assert.equal(chromeMod.MONOLITH_SURFACE.glassBg, "#040406");
    assert.equal(chromeMod.MONOLITH_SURFACE.baseBg, "#040406");
    assert.equal(chromeMod.MONOLITH_SURFACE.keycapBg, "#040406");
    assert.equal(chromeMod.MONOLITH_SURFACE.keycapBgHover, "#040406");
    assert.equal(chromeMod.MONOLITH_SURFACE.keycapTopEdge, "#ffffff1e");
    assert.equal(chromeMod.MONOLITH_SURFACE.keycapTopEdgeHover, "#cbd5e1b0");
    assert.equal(chromeMod.MONOLITH_SURFACE.keycapBorder, "#1e2028");
    assert.equal(chromeMod.MONOLITH_SURFACE.chassisBg, "#040406");
    assert.equal(chromeMod.MONOLITH_SURFACE.bulkheadBg, "#040406");
    assert.equal(chromeMod.MONOLITH_SURFACE.blankingBg, "#040406");
    assert.equal(chromeMod.MONOLITH_SURFACE.seamShadow, "#010102");
    assert.equal(chromeMod.MONOLITH_SURFACE.deadFrontBg, "#040406");
    assert.equal(chromeMod.MONOLITH_SURFACE.deadFrontBorder, "#1a1c23");
    assert.equal(chromeMod.MONOLITH_SURFACE.switchWellBg, "#040406");
    assert.equal(chromeMod.MONOLITH_SURFACE.switchCapBg, "#040406");
    assert.equal(chromeMod.MONOLITH_SURFACE.switchCapHover, "#040406");

    // renderBulkheadSection (MK-XI slimmed hairline rail & #1d1d20 neutral carbon top seam)
    const sec = chromeMod.renderBulkheadSection({
      id: "sec-1",
      topSeam: true,
      bottomSeam: true,
      leftRailCol: "#e35d3c",
      active: true,
      child: { kind: "marker" },
    });
    assert.ok(hasCall(sec, "id", "sec-1"));
    assert.ok(hasCall(sec, "bg", "#040406"));
    assert.ok(sec.kids.some((c) => hasCall(c, "bg", "#1d1d20") && hasCall(c, "h", 1)));
    assert.ok(sec.kids.some((c) => hasCall(c, "bg", "#000000") && hasCall(c, "h", 1)));
    assert.ok(sec.kids.some((c) => hasCall(c, "bg", "#e35d3c") && hasCall(c, "w", 1)));
    assert.ok(sec.kids.some((c) => c?.kind === "marker"));

    // renderBulkheadLabelRow (MK-XI rounded_full 6.5px dot, 10.5px label, 9.5px tag, #1d1d20 neutral carbon rule)
    const labelRowIdle = chromeMod.renderBulkheadLabelRow({
      id: "lbl-idle",
      label: "status",
      tag: "01",
      active: false,
    });
    assert.ok(hasCall(labelRowIdle, "id", "lbl-idle"));
    assert.ok(
      findAll(labelRowIdle, (n) => hasCall(n, "size", 6.5) && hasCall(n, "rounded_full") && hasCall(n, "border_color", "#3d3c3a")).length === 1,
      "inactive bulkhead label row must render 6.5px rounded_full hollow circle",
    );
    assert.ok(
      findAll(labelRowIdle, (n) => hasCall(n, "text_size", 10.5) && hasText(n, "STATUS")).length === 1,
      "bulkhead label row must render 10.5px uppercase label",
    );
    assert.ok(
      findAll(labelRowIdle, (n) => hasCall(n, "text_size", 9.5) && hasText(n, "01")).length === 1,
      "bulkhead label row must render 9.5px tag",
    );
    assert.ok(
      findAll(labelRowIdle, (n) => hasCall(n, "h", 1) && hasCall(n, "bg", "#1d1d20")).length === 1,
      "bulkhead label row must render #1d1d20 neutral carbon hairline rule",
    );
    const labelRowActive = chromeMod.renderBulkheadLabelRow({
      label: "active",
      active: true,
      accentCol: "#e35d3c",
    });
    assert.ok(
      findAll(labelRowActive, (n) => hasCall(n, "size", 6.5) && hasCall(n, "rounded_full") && hasCall(n, "bg", "#e35d3c")).length === 1,
      "active bulkhead label row must render filled 6.5px rounded_full accent circle",
    );

    // renderDoglegSeam (painted: ≥4 vector paths incl. #171a23 hairline, accent thread, #ebe5d8 datum tick)
    painted.length = 0;
    const dogleg = chromeMod.renderDoglegSeam({ height: 12, splitPct: 44, accentCol: "#e35d3c" });
    assert.ok(hasCall(dogleg, "h", 12));
    assert.ok(hasCall(dogleg, "bg", "#040406"));
    assert.ok(painted.length >= 4, "dogleg seam should paint lower polygon, hairline, accent thread, and datum tick");
    assert.ok(painted.some((e) => e.paint === "#171a23"), "dogleg seam hairline must be #171a23");
    assert.ok(painted.some((e) => e.paint === "#e35d3c"), "dogleg seam must ignite solid accent thread");
    assert.ok(painted.some((e) => e.paint === "#ebe5d8"), "dogleg seam must paint #ebe5d8 datum tick");

    // renderDoglegSeam (fallback)
    globalThis.window = {};
    const doglegFb = chromeMod.renderDoglegSeam({ height: 10, lowerBg: "#040406" });
    assert.ok(hasCall(doglegFb, "bg", "#040406"));
    assert.equal(doglegFb.kids.length, 1);

    // Restore painter
    globalThis.window = {
      paint_path: (path, paint) => {
        painted.push({ path, paint });
        const n = { kind: "painted", calls: [], kids: [], when(cond, fn) { if (cond) fn(p); return p; } };
        const p = new Proxy(n, {
          get(t, prop) {
            if (prop in t) return t[prop];
            return (...args) => { t.calls.push([String(prop), ...args]); return p; };
          },
        });
        return p;
      },
    };

    // Faceted polygon helper sanity: 8-sided octagon & 6-sided lozenge
    assert.equal(lensMod.buildFacetedPolygonPoints({ shape: "octagon" }).length, 8);
    assert.equal(lensMod.buildFacetedPolygonPoints({ shape: "lozenge" }).length, 6);

    // renderObsidianLightKey: MK-X orthogonal cell (h=34), 11px bold label, rounded_full capsule light-bar, ZERO paint_path
    painted.length = 0;
    const lightKeyOff = lensMod.renderObsidianLightKey({
      id: "lk-off",
      label: "MODE",
      lit: false,
      bladeSide: "left",
    });
    assert.equal(painted.length, 0, "lightKeyOff must emit ZERO paint_path calls");
    assert.ok(!painted.some((e) => e.paint?.type === "linear_gradient"), "lightKeyOff must emit ZERO linear_gradient");
    assert.ok(!painted.some((e) => e.paint?.type === "pattern_slash"), "lightKeyOff must emit ZERO pattern_slash");
    assert.ok(hasCall(lightKeyOff, "bg", "#040406"));
    assert.ok(hasCall(lightKeyOff, "h", 34), "MK-XI default light key height must be 34");
    assert.ok(hasCall(lightKeyOff, "border_1"), "orthogonal light key must use crisp border_1");
    assert.ok(hasCall(lightKeyOff, "border_color", "#1d1d20"), "unlit light key must use #1d1d20 neutral carbon border");
    assert.ok(
      findAll(lightKeyOff, (n) => hasCall(n, "text_size", 11) && hasCall(n, "font_bold") && hasText(n, "MODE")).length === 1,
      "unlit light key must render 11px bold label",
    );
    assert.ok(
      findAll(lightKeyOff, (n) => hasCall(n, "w", 12) && hasCall(n, "h", 2) && hasCall(n, "rounded_full") && hasCall(n, "bg", "#222226")).length === 1,
      "unlit light key must render w(12) rounded_full centered capsule light-bar",
    );

    painted.length = 0;
    const lightKeyHover = lensMod.renderObsidianLightKey({
      id: "lk-hover",
      label: "MODE",
      lit: false,
      hovered: true,
      bladeSide: "left",
    });
    assert.equal(painted.length, 0, "lightKeyHover must emit ZERO paint_path calls");
    assert.ok(hasCall(lightKeyHover, "bg", "#040406"), "hovered light key must stay pure #040406 black");
    assert.ok(
      findAll(lightKeyHover, (n) => hasCall(n, "id", "lk-hover-bar") && hasCall(n, "w", 28) && hasCall(n, "h", 2.5) && hasCall(n, "rounded_full") && hasCall(n, "bg", "#e35d3ccc")).length === 1,
      "hovered light key must expand capsule light-bar to w(28) h(2.5) and brighten to #e35d3ccc",
    );

    painted.length = 0;
    const lightKeyLit = lensMod.renderObsidianLightKey({
      id: "lk-on",
      eyebrow: "MODEL",
      value: "gemini-helium",
      lit: true,
      bladeCol: "#5cd6b3",
      bladeSide: "left",
      pulse: { from: 0.4, to: 1, period: 1000, easing: "ease-in-out" },
    });
    assert.equal(painted.length, 0, "lightKeyLit must emit ZERO paint_path calls");
    assert.ok(!painted.some((e) => e.paint?.type === "linear_gradient"), "lit light key must paint ZERO linear_gradient washes");
    assert.ok(!painted.some((e) => e.paint?.type === "pattern_slash"), "lit light key must NOT paint pattern_slash");
    assert.ok(hasCall(lightKeyLit, "bg", "#040406"), "lit light key must stay pure #040406 black");
    assert.ok(hasCall(lightKeyLit, "h", 34), "MK-XI default light key height must be 34");
    assert.ok(hasCall(lightKeyLit, "border_color", "#5cd6b366"), "lit light key must tint border_color");
    assert.ok(
      findAll(lightKeyLit, (n) => hasCall(n, "text_size", 11) && hasCall(n, "font_bold") && hasText(n, "gemini-helium")).length === 1,
      "lit light key must render 11px bold value label",
    );
    assert.ok(
      findAll(lightKeyLit, (n) => hasCall(n, "w", 26) && hasCall(n, "h", 2) && hasCall(n, "rounded_full") && hasCall(n, "bg", "#5cd6b3")).length === 1,
      "lit light key must render w(26) rounded_full centered capsule light-bar",
    );

    // renderAnnunciatorPlate dead-front vs lit Scheme B (ZERO gradient, ZERO slash)
    painted.length = 0;
    const plateOff = lensMod.renderAnnunciatorPlate({ label: "THINK", lit: false, color: "#e35d3c" });
    assert.ok(hasCall(plateOff, "bg", "#040406"));
    assert.ok(plateOff.kids.some((c) => hasCall(c, "bg", "#262932") && hasCall(c, "h", 1.5)));
    assert.equal(painted.length, 0, "dead-front plate must not paint phosphor gradient");

    const plateLit = lensMod.renderAnnunciatorPlate({
      label: "EXEC",
      lit: true,
      color: "#5cd6b3",
      striped: true,
      pulse: { from: 0.2, to: 0.8, period: 900, easing: "ease-in-out" },
    });
    assert.ok(hasCall(plateLit, "bg", "#040406"), "lit annunciator plate must stay pure #040406 black");
    assert.ok(hasCall(plateLit, "border_color", "#5cd6b398"), "lit annunciator plate must show 1px colored bright rim");
    assert.ok(
      plateLit.kids.some((c) => hasCall(c, "bg", "#5cd6b3") && hasCall(c, "h", 3)),
      "lit plate must ignite 3px solid top bar",
    );
    assert.ok(
      plateLit.kids.some((c) => hasCall(c, "bg", "#5cd6b3") && hasCall(c, "w", 4)),
      "lit plate must ignite 4px solid left block",
    );
    assert.ok(
      !painted.some((e) => e.paint?.type === "linear_gradient"),
      "lit plate must paint ZERO linear_gradient washes",
    );
    assert.ok(
      !painted.some((e) => e.paint?.type === "pattern_slash"),
      "lit plate must NOT paint pattern_slash",
    );

    // renderMasterAnnunciatorBank: MK-XI architectural header (h=44), #1d1d20 seam, 8px rounded_full lens, 12.5px bold text, magnetic sliding phase beam, ZERO paint_path
    painted.length = 0;
    const bankIdle = lensMod.renderMasterAnnunciatorBank({
      phase: "idle",
      isWorking: false,
      mp: { spring: true, ambient: true },
    });
    assert.equal(painted.length, 0, "bankIdle must emit ZERO paint_path calls");
    assert.ok(!painted.some((e) => e.paint?.type === "linear_gradient"), "idle annunciator bank must paint ZERO linear_gradient wash");
    assert.ok(!painted.some((e) => e.paint?.type === "pattern_slash"), "idle annunciator bank must emit ZERO pattern_slash");
    assert.ok(hasCall(bankIdle, "bg", "#040406"));
    assert.ok(hasCall(bankIdle, "border_color", "#1d1d20"), "annunciator bank must use #1d1d20 neutral carbon seam");
    assert.ok(hasCall(bankIdle.kids[0], "h", 44), "MK-XI idle annunciator main hood must be h(44)");
    assert.ok(
      findAll(bankIdle, (n) =>
        hasCall(n, "id", "deck-master-annunciator-lens") &&
        hasCall(n, "size", 8) &&
        hasCall(n, "rounded_full") &&
        hasCall(n, "border_color", "#84aca0") &&
        n?.calls?.some(([name, prop, opts]) => name === "loop" && prop === "opacity" && opts?.period === 2800),
      ).length === 1,
      "idle bank must render 8px rounded_full standby lens circle with 2800ms opacity breath",
    );
    assert.ok(
      findAll(bankIdle, (n) => hasCall(n, "text_size", 12.5) && hasCall(n, "font_bold") && hasText(n, "STANDBY")).length === 1,
      "idle bank must render 12.5px bold STANDBY headline",
    );
    assert.ok(
      hasText(bankIdle, "THK") && hasText(bankIdle, "EXE") && hasText(bankIdle, "STR"),
      "idle hood should show inline THK / EXE / STR micro-cells",
    );
    assert.ok(
      findAll(bankIdle, (n) => hasCall(n, "id", "deck-master-annunciator-phase-beam") && hasCall(n, "w", 0) && n?.calls?.some(([name, prop]) => name === "spring" && prop === "left")).length === 1,
      "idle hood must mount shared magnetic phase beam with spring('left') at w(0)",
    );

    painted.length = 0;
    const bankStd = lensMod.renderMasterAnnunciatorBank({
      phase: "thinking",
      isWorking: true,
      activeTool: { name: "read", target: "foo.js" },
      activeToolElapsedText: "1.2s",
      turnElapsedText: "4.2s",
      mp: { frames: true, spring: true },
    });
    assert.equal(painted.length, 0, "bankStd must emit ZERO paint_path calls");
    assert.ok(!painted.some((e) => e.paint?.type === "linear_gradient"), "active hood must paint ZERO linear_gradient wash");
    assert.ok(!painted.some((e) => e.paint?.type === "pattern_slash"), "active hood must NOT paint pattern_slash");
    assert.ok(hasCall(bankStd, "bg", "#040406"));
    assert.equal(bankStd.kids.length, 1, "standard bank must only render 44px main hood with no active tool strip");
    assert.ok(hasCall(bankStd.kids[0], "h", 44), "MK-XI annunciator main hood must be h(44)");
    assert.equal(
      findAll(bankStd, (n) => hasCall(n, "id", "deck-master-annunciator-tool-dot")).length,
      0,
      "annunciator bank must not render active tool pulsing dot",
    );
    assert.ok(
      !hasText(bankStd, "foo.js"),
      "annunciator bank must not render active tool target",
    );
    assert.ok(
      findAll(bankStd, (n) => hasCall(n, "size", 8) && hasCall(n, "rounded_full") && hasCall(n, "bg", "#e35d3c")).length === 1,
      "active bank must render filled 8px rounded_full lens circle",
    );
    assert.ok(
      findAll(bankStd, (n) => hasCall(n, "text_size", 12.5) && hasCall(n, "font_bold") && hasText(n, "THINKING")).length === 1,
      "thinking hood should show 12.5px bold THINKING headline",
    );
    assert.ok(
      findAll(bankStd, (n) => n?.calls?.some(([name]) => name === "frames")).length > 0,
      "active bank must render double-pulse .frames() beacon",
    );
    assert.ok(
      hasText(bankStd, "THK") && hasText(bankStd, "EXE") && hasText(bankStd, "STR"),
      "hood should show inline THK / EXE / STR micro-cells",
    );
    assert.ok(
      findAll(bankStd, (n) =>
        hasCall(n, "id", "deck-master-annunciator-phase-beam") &&
        hasCall(n, "w", 20) &&
        hasCall(n, "bg", "#e35d3c") &&
        n?.calls?.some(([name, prop]) => name === "spring" && prop === "left") &&
        n?.calls?.some(([name, prop]) => name === "spring" && prop === "width"),
      ).length === 1,
      "active hood must ignite magnetic sliding phase beam (w=20) with spring('left') and spring('width')",
    );

    painted.length = 0;
    const bankOverride = lensMod.renderMasterAnnunciatorBank({
      pendingAsk: { title: "Approve edit" },
      tacticalAlert: "intercept",
      mp: { frames: true },
    });
    assert.equal(painted.length, 0, "bankOverride must emit ZERO paint_path calls");
    assert.equal(bankOverride.kids.length, 1);
    const overrideBar = bankOverride.kids[0];
    assert.ok(hasCall(overrideBar, "id", "deck-master-annunciator-override"));
    assert.ok(hasCall(overrideBar, "h", 44), "override channel must be h(44)");
    assert.ok(
      findAll(overrideBar, (n) => n?.calls?.some(([name]) => name === "frames")).length > 0,
      "override bank must render double-pulse .frames() beacon",
    );

    // renderInterlockKeyBank: MK-XI flush cells (h=46), 1px x 18px #1d1d20 hairlines, 12.5px bold labels, shared magnetic sliding beams, ZERO paint_path
    painted.length = 0;
    const interlockH = lensMod.renderInterlockKeyBank({
      energized: true,
      bankWidthPx: 216,
      mp: { spring: true },
      items: [
        { id: "k-off", label: "PLAN", latched: false },
        { id: "k-hov", label: "REV", latched: false, hovered: true },
        { id: "k-on", label: "EXEC", latched: true },
      ],
    });
    assert.equal(painted.length, 0, "interlockH must emit ZERO paint_path calls");
    assert.ok(!painted.some((e) => e.paint?.type === "linear_gradient"), "interlock bank must paint ZERO linear_gradient washes");
    assert.ok(!painted.some((e) => e.paint?.type === "pattern_slash"), "interlock bank must NOT paint pattern_slash");
    assert.equal(interlockH.kind, "h_flex");
    assert.ok(hasCall(interlockH, "bg", "#040406"), "interlock well must use #040406 bg");
    assert.ok(hasCall(interlockH, "h", 46), "MK-XI interlock bank height must be 46");
    assert.ok(
      interlockH.kids.filter((c) => hasCall(c, "w", 1) && hasCall(c, "h", 18) && hasCall(c, "bg", "#1d1d20")).length === 2,
      "3 flush interlock cells must be separated by 2 crisp 1px x 18px #1d1d20 neutral carbon hairlines",
    );
    const kOff = interlockH.kids.find((c) => hasCall(c, "id", "k-off"));
    const kHov = interlockH.kids.find((c) => hasCall(c, "id", "k-hov"));
    const kOn = interlockH.kids.find((c) => hasCall(c, "id", "k-on"));
    assert.ok(hasCall(kOff, "h", 46) && hasCall(kOn, "h", 46), "MK-XI interlock cells must be h(46)");
    assert.ok(
      findAll(interlockH, (n) => hasCall(n, "text_size", 12.5) && hasCall(n, "font_bold")).length === 3,
      "all interlock cells must render 12.5px bold labels",
    );
    assert.ok(
      findAll(kOff, (n) =>
        hasCall(n, "id", "k-off-detent") &&
        hasCall(n, "w", 10) &&
        hasCall(n, "h", 1.5) &&
        hasCall(n, "bg", "#222226") &&
        hasCall(n, "opacity", 1) &&
        n?.calls?.some(([name, prop]) => name === "spring" && prop === "width"),
      ).length === 1,
      "inactive interlock cell must mount capacitive 10px x 1.5px #222226 detent tick with spring('width')",
    );
    assert.ok(
      findAll(kHov, (n) =>
        hasCall(n, "id", "k-hov-detent") &&
        hasCall(n, "w", 36) &&
        hasCall(n, "h", 2.5) &&
        hasCall(n, "bg", "#e35d3ccc") &&
        hasCall(n, "opacity", 1) &&
        n?.calls?.some(([name, prop]) => name === "spring" && prop === "width"),
      ).length === 1,
      "inactive hovered interlock cell must expand capacitive detent tick to 36px x 2.5px #e35d3ccc with spring('width')",
    );
    assert.ok(
      findAll(kOn, (n) => hasCall(n, "id", "k-on-detent") && hasCall(n, "opacity", 0)).length === 1,
      "active interlock cell must keep detent permanently mounted at opacity(0)",
    );
    const beamLive = findAll(interlockH, (n) =>
      hasCall(n, "id", "deck-interlock-bank-magnetic-beam") &&
      hasCall(n, "rounded_full") &&
      hasCall(n, "bg", "#e35d3c") &&
      n?.calls?.some(([name, prop]) => name === "spring" && prop === "left") &&
      n?.calls?.some(([name, prop]) => name === "spring" && prop === "width"),
    );
    const topBeamLive = findAll(interlockH, (n) =>
      hasCall(n, "id", "deck-interlock-bank-magnetic-top-beam") &&
      hasCall(n, "top", 0) &&
      hasCall(n, "h", 2) &&
      hasCall(n, "bg", "#e35d3c") &&
      n?.calls?.some(([name, prop]) => name === "spring" && prop === "left") &&
      n?.calls?.some(([name, prop]) => name === "spring" && prop === "width"),
    );
    assert.equal(beamLive.length, 1, "horizontal interlock bank must mount shared magnetic bottom beam with spring('left') & spring('width')");
    assert.equal(topBeamLive.length, 1, "horizontal interlock bank must mount shared magnetic top beam with spring('left') & spring('width')");
    assert.ok(hasCall(beamLive[0], "w", 58), "energized magnetic beam must expand to slotW - 14 (72 - 14 = 58)");
    assert.ok(hasCall(topBeamLive[0], "w", 72), "energized magnetic top beam must expand to full slotW (72)");

    // Standby latched interlock key: narrower magnetic bottom beam, top beam collapsed to w(0)
    painted.length = 0;
    const interlockStandby = lensMod.renderInterlockKeyBank({
      energized: false,
      bankWidthPx: 216,
      mp: { spring: true, ambient: true },
      items: [
        { id: "k-sb-0", label: "PLAN", latched: true },
        { id: "k-sb-1", label: "REV", latched: false },
        { id: "k-sb-2", label: "EXEC", latched: false },
      ],
    });
    assert.equal(painted.length, 0, "interlockStandby must emit ZERO paint_path calls");
    assert.ok(
      findAll(interlockStandby, (n) =>
        hasCall(n, "id", "deck-interlock-bank-magnetic-beam") &&
        hasCall(n, "w", 35) &&
        n?.calls?.some(([name, prop]) => name === "spring" && prop === "left") &&
        n?.calls?.some(([name, prop]) => name === "spring" && prop === "width") &&
        n?.calls?.some(([name, prop, opts]) => name === "loop" && prop === "opacity" && opts?.period === 2800),
      ).length === 1,
      "standby latched interlock bank must contract magnetic beam to ~48% of slotW (35) with 2800ms opacity breath",
    );
    assert.ok(
      findAll(interlockStandby, (n) =>
        hasCall(n, "id", "deck-interlock-bank-magnetic-top-beam") &&
        hasCall(n, "w", 0),
      ).length === 1,
      "standby latched interlock bank must collapse magnetic top beam to w(0)",
    );

    const interlockV = lensMod.renderInterlockKeyBank({
      id: "stack-v",
      orientation: "vertical",
      items: [
        { id: "v-1", label: "A", latched: false },
        { id: "v-2", label: "B", latched: true },
      ],
    });
    assert.equal(interlockV.kind, "v_flex");
    assert.ok(hasCall(interlockV.kids[0], "w_full"));

    // renderGuardedKillSwitch: MK-XI right architectural cell (h=46, w=88), #040406 safe -> solid #d94e47 inverted monolith with #040406 ink when armed, ZERO paint_path
    painted.length = 0;
    const haltSafe = lensMod.renderGuardedKillSwitch({ armed: false, mp: { spring: true } });
    assert.equal(painted.length, 0, "haltSafe must emit ZERO paint_path calls");
    assert.ok(!painted.some((e) => e.paint?.type === "pattern_slash"), "safe guard must NOT draw pattern_slash hatch");
    assert.ok(!painted.some((e) => e.paint?.type === "linear_gradient"), "safe guard must NOT paint linear_gradient wash");
    assert.ok(hasCall(haltSafe, "h", 46), "MK-XI guarded kill switch height must be 46");
    assert.ok(hasCall(haltSafe, "w", 88), "MK-XI guarded kill switch width must be 88");
    assert.ok(hasCall(haltSafe, "bg", "#040406"), "safe kill switch must use pure #040406 bg");
    assert.ok(hasCall(haltSafe, "border_color", "#1d1d20"), "safe kill switch must use #1d1d20 neutral border");
    assert.ok(hasCall(haltSafe, "cursor_default"));
    assert.ok(
      findAll(haltSafe, (n) => hasCall(n, "size", 7) && hasCall(n, "rounded_full") && hasCall(n, "border_color", "#3a3a3e")).length === 1,
      "safe kill switch must render 7px rounded_full hollow circle",
    );
    assert.ok(
      findAll(haltSafe, (n) => hasCall(n, "text_size", 11.5) && hasCall(n, "text_color", "#4a4947") && hasText(n, "HALT")).length === 1,
      "safe kill switch must render 11.5px muted HALT label",
    );

    let triggered = false;
    painted.length = 0;
    const haltArmed = lensMod.renderGuardedKillSwitch({
      armed: true,
      mp: { spring: true },
      onTrigger: () => { triggered = true; },
    });
    assert.equal(painted.length, 0, "haltArmed must emit ZERO paint_path calls");
    assert.ok(!painted.some((e) => e.paint?.type === "linear_gradient"), "armed halt switch must paint ZERO linear_gradient wash");
    assert.ok(!painted.some((e) => e.paint?.type === "pattern_slash"), "armed halt switch must NOT paint pattern_slash");
    assert.ok(hasCall(haltArmed, "h", 46) && hasCall(haltArmed, "w", 88));
    assert.ok(hasCall(haltArmed, "bg", "#d94e47"), "armed halt switch must render solid #d94e47 monolith block");
    assert.ok(hasCall(haltArmed, "border_color", "#d94e47"));
    assert.ok(hasCall(haltArmed, "cursor_pointer"));
    assert.ok(
      findAll(haltArmed, (n) => hasCall(n, "size", 7.5) && hasCall(n, "bg", "#040406")).length === 1,
      "armed kill switch must render inverted #040406 7.5px stop block",
    );
    assert.ok(
      findAll(haltArmed, (n) => hasCall(n, "text_size", 12) && hasCall(n, "font_weight", 800) && hasCall(n, "text_color", "#040406") && hasText(n, "HALT")).length === 1,
      "armed kill switch must render 12px weight 800 inverted #040406 HALT label",
    );
    const clickCall = haltArmed.calls.find(([n]) => n === "on_click");
    assert.ok(clickCall, "armed halt switch must wire on_click");
    clickCall[1]({}, { stop_propagation() {} });
    assert.equal(triggered, true);

    // renderOrdnanceSwitchKey: MK-XI architectural cell (h=54), SCOUT/IMPLEMENT/REVIEW eyebrows (9px bold + 6px dot), 16px bold metric, live bottom energy bar, ZERO paint_path
    painted.length = 0;
    const swIdle = shapesMod.renderOrdnanceSwitchKey({ id: "sw-sct", code: "SCT", liveCount: 0, settledCount: 3 });
    assert.equal(painted.length, 0, "swIdle must emit ZERO paint_path calls");
    assert.ok(!painted.some((e) => e.paint?.type === "linear_gradient"), "idle latch must NOT paint linear_gradient wash");
    assert.ok(!painted.some((e) => e.paint?.type === "pattern_slash"), "idle latch must NOT paint pattern_slash");
    assert.ok(hasCall(swIdle, "id", "sw-sct"));
    assert.ok(hasCall(swIdle, "h", 54), "MK-XI ordnance switch height must be 54");
    assert.ok(hasCall(swIdle, "bg", "#040406"), "idle ordnance switch must use pure #040406 bg");
    assert.ok(
      findAll(swIdle, (n) => hasCall(n, "size", 6) && hasCall(n, "rounded_full")).length === 1,
      "ordnance switch must render 6px rounded_full eyebrow dot",
    );
    assert.ok(
      findAll(swIdle, (n) => hasCall(n, "text_size", 9) && hasCall(n, "font_bold") && hasText(n, "SCOUT")).length === 1,
      "SCT code must map to 9px bold SCOUT eyebrow",
    );
    assert.ok(
      findAll(swIdle, (n) => hasCall(n, "text_size", 16) && hasCall(n, "font_bold") && hasText(n, "3")).length === 1,
      "idle latch must show 16px bold settled count",
    );
    assert.ok(
      findAll(swIdle, (n) =>
        hasCall(n, "id", "sw-sct-energy-bar") &&
        hasCall(n, "w", 12) &&
        hasCall(n, "h", 2) &&
        hasCall(n, "rounded_full") &&
        n?.calls?.some(([name, prop]) => name === "spring" && prop === "width"),
      ).length === 1,
      "idle unhovered ordnance switch must permanently mount w(12) energy bar with spring('width')",
    );

    painted.length = 0;
    const swHover = shapesMod.renderOrdnanceSwitchKey({ id: "sw-sct-h", code: "SCT", hovered: true });
    assert.equal(painted.length, 0, "swHover must emit ZERO paint_path calls");
    assert.ok(
      findAll(swHover, (n) =>
        hasCall(n, "id", "sw-sct-h-energy-bar") &&
        hasCall(n, "w", 48) &&
        hasCall(n, "h", 2.5) &&
        hasCall(n, "rounded_full") &&
        n?.calls?.some(([name, prop]) => name === "spring" && prop === "width"),
      ).length === 1,
      "hovered ordnance switch must expand energy bar to w(48) h(2.5) with spring('width')",
    );

    painted.length = 0;
    const swLive = shapesMod.renderOrdnanceSwitchKey({ id: "sw-imp", code: "IMP", liveCount: 2, accentCol: "#e35d3c" });
    assert.equal(painted.length, 0, "swLive must emit ZERO paint_path calls");
    assert.ok(!painted.some((e) => e.paint?.type === "linear_gradient"), "live latch must paint ZERO linear_gradient wash");
    assert.ok(!painted.some((e) => e.paint?.type === "pattern_slash"), "live latch must NOT paint pattern_slash");
    assert.ok(hasCall(swLive, "h", 54), "MK-XI live ordnance switch height must be 54");
    assert.ok(hasCall(swLive, "bg", "#0b0b0d"), "live ordnance switch must use #0b0b0d elevated carbon bg");
    assert.ok(
      findAll(swLive, (n) =>
        n.kind === "svg" &&
        n.arg === "mods/pi-deck/icons/eclipse/role-micro-orbit.svg" &&
        hasCall(n, "id", "sw-imp-live-orbit") &&
        hasCall(n, "size", 12) &&
        hasCall(n, "spin", 1400),
      ).length === 1,
      "live ordnance switch must mount role-micro-orbit.svg spinning at 1400ms",
    );
    assert.ok(
      findAll(swLive, (n) => hasCall(n, "text_size", 9) && hasCall(n, "font_bold") && hasText(n, "IMPLEMENT")).length === 1,
      "IMP code must map to 9px bold IMPLEMENT eyebrow",
    );
    assert.ok(
      findAll(swLive, (n) => hasCall(n, "text_size", 16) && hasCall(n, "font_bold") && hasText(n, "2 LIVE")).length === 1,
      "live latch must show 16px bold '2 LIVE' metric",
    );
    assert.ok(
      findAll(swLive, (n) =>
        hasCall(n, "id", "sw-imp-energy-bar") &&
        hasCall(n, "w", 84) &&
        hasCall(n, "h", 3) &&
        hasCall(n, "rounded_full") &&
        hasCall(n, "bg", "#e35d3c") &&
        n?.calls?.some(([name, prop]) => name === "spring" && prop === "width") &&
        n?.calls?.some(([name, prop, opts]) => name === "loop" && prop === "opacity" && opts?.period === 1200),
      ).length === 1,
      "live ordnance switch must render w(84) 3px rounded_full energy bar with spring('width') and 1200ms opacity loop",
    );

    // Mixed live + queued switch key
    painted.length = 0;
    const swMixed = shapesMod.renderOrdnanceSwitchKey({
      id: "sw-imp-mix",
      code: "IMP",
      liveCount: 1,
      queuedCount: 1,
      accentCol: "#e35d3c",
    });
    assert.ok(hasText(swMixed, "1 LIVE"), "mixed switch must render '1 LIVE'");
    assert.ok(
      findAll(swMixed, (n) => hasCall(n, "id", "sw-imp-mix-queued-sub") && hasText(n, "+1Q")).length === 1,
      "mixed switch must render #sw-imp-mix-queued-sub with '+1Q'",
    );
    assert.ok(
      findAll(swMixed, (n) =>
        n.kind === "svg" &&
        n.arg === "mods/pi-deck/icons/eclipse/role-micro-orbit.svg" &&
        hasCall(n, "id", "sw-imp-mix-live-orbit") &&
        hasCall(n, "spin", 1400),
      ).length === 1,
      "mixed switch must keep spinning role-micro-orbit.svg",
    );
    assert.ok(
      findAll(swMixed, (n) =>
        hasCall(n, "id", "sw-imp-mix-energy-bar") &&
        hasCall(n, "w", 84) &&
        n?.calls?.some(([name, prop]) => name === "loop" && prop === "opacity"),
      ).length === 1,
      "mixed switch must keep pulsing w(84) energy bar",
    );

    // Pure-queued switch key (standby mode)
    painted.length = 0;
    const swQueued = shapesMod.renderOrdnanceSwitchKey({
      id: "sw-q",
      code: "REV",
      liveCount: 0,
      queuedCount: 2,
      settledCount: 1,
    });
    assert.ok(hasCall(swQueued, "bg", "#07080b"), "pure-queued switch must use #07080b standby bg");
    assert.ok(
      findAll(swQueued, (n) => hasCall(n, "id", "sw-q-queued-ring")).length === 1,
      "pure-queued switch must render #sw-q-queued-ring hollow ring",
    );
    assert.equal(
      findAll(swQueued, (n) => n.kind === "svg" && n.arg === "mods/pi-deck/icons/eclipse/role-micro-orbit.svg").length,
      0,
      "pure-queued switch must NOT render role-micro-orbit.svg",
    );
    assert.ok(hasText(swQueued, "2 QUE"), "pure-queued switch must render '2 QUE' metric");
    assert.ok(
      findAll(swQueued, (n) => hasCall(n, "id", "sw-q-settled-sub") && hasText(n, "1D")).length === 1,
      "pure-queued switch with settled workers must render #sw-q-settled-sub with '1D'",
    );
    assert.ok(
      findAll(swQueued, (n) =>
        hasCall(n, "id", "sw-q-energy-bar") &&
        hasCall(n, "w", 28) &&
        !n?.calls?.some(([name, prop]) => name === "loop" && prop === "opacity"),
      ).length === 1,
      "pure-queued switch must render static w(28) bar without opacity loop",
    );

    painted.length = 0;
    const swBlocked = shapesMod.renderOrdnanceSwitchKey({ id: "sw-rev", code: "REV", blockedCount: 1 });
    assert.equal(painted.length, 0, "swBlocked must emit ZERO paint_path calls");
    assert.ok(
      findAll(swBlocked, (n) => hasCall(n, "text_size", 9) && hasCall(n, "font_bold") && hasText(n, "REVIEW")).length === 1,
      "REV code must map to 9px bold REVIEW eyebrow",
    );
    assert.ok(
      findAll(swBlocked, (n) => hasCall(n, "text_size", 16) && hasCall(n, "font_bold") && hasText(n, "!1")).length === 1,
      "blocked latch must show 16px bold '!1' metric",
    );

    // renderSectorCartridgeShell: MK-XI orthogonal border_1 shell, ZERO paint_path
    painted.length = 0;
    const cartActive = shapesMod.renderSectorCartridgeShell({ active: true, spineCol: "#e35d3c" });
    assert.equal(painted.length, 0, "MK-X sector cartridge shell must emit ZERO paint_path calls");
    assert.ok(hasCall(cartActive, "border_1"), "active sector cartridge shell must use orthogonal border_1");
    assert.ok(hasCall(cartActive, "border_color", "#e35d3cb8"), "active sector cartridge shell must tint border_color");
  } finally {
    globalThis.window = prevWindow;
  }
});

test("MK-XII Triple Solar Eclipse SVGs and renderMonolithicFcsVisor triple-orbit contract", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { registerHooks } = await import("node:module");

  const eclipseDir = fileURLToPath(
    new URL("../mod/pi-deck/icons/eclipse/", import.meta.url),
  );
  const requiredSvgs = [
    "vernier-gravity-ticks.svg",
    "corona-track.svg",
    "corona-01.svg",
    "corona-48.svg",
    "compact-track.svg",
    "compact-01.svg",
    "compact-48.svg",
    "standby-moonlet.svg",
    "comet-orbit.svg",
  ];
  for (const name of requiredSvgs) {
    const full = path.join(eclipseDir, name);
    assert.ok(fs.existsSync(full), `missing Triple Solar Eclipse asset: ${name}`);
    const content = fs.readFileSync(full, "utf8");
    assert.ok(content.includes('viewBox="0 0 400 400"'), `${name} must use 400x400 viewBox`);
  }
  assert.ok(
    fs.readFileSync(path.join(eclipseDir, "standby-moonlet.svg"), "utf8").includes('r="118"'),
    "standby-moonlet.svg must use R=118 inner orbit",
  );
  assert.ok(
    fs.readFileSync(path.join(eclipseDir, "comet-orbit.svg"), "utf8").includes('r="118"'),
    "comet-orbit.svg must use R=118 inner orbit",
  );
  const microOrbitPath = path.join(eclipseDir, "role-micro-orbit.svg");
  assert.ok(fs.existsSync(microOrbitPath), "missing MK-XIII asset: role-micro-orbit.svg");
  assert.ok(
    fs.readFileSync(microOrbitPath, "utf8").includes('viewBox="0 0 24 24"'),
    "role-micro-orbit.svg must use 24x24 viewBox",
  );

  const gpuiKitStub =
    "data:text/javascript," +
    encodeURIComponent(`
      const mk = (kind, arg = null) => {
        const node = { kind, arg, calls: [], kids: [] };
        const proxy = new Proxy(node, {
          get(target, prop) {
            if (prop === "kind" || prop === "arg" || prop === "calls" || prop === "kids") return target[prop];
            if (prop === "when") return (cond, fn) => { if (cond) fn(proxy); return proxy; };
            if (prop === "child") return (c) => { if (c != null) target.kids.push(c); return proxy; };
            if (prop === "children") return (arr) => { for (const c of arr || []) if (c != null) target.kids.push(c); return proxy; };
            return (...args) => { target.calls.push([String(prop), ...args]); return proxy; };
          },
        });
        return proxy;
      };
      export const div = () => mk("div");
      export const svg = (p) => mk("svg", p);
      export const image = (p) => mk("image", p);
      export const PathBuilder = class { move_to() { return this; } line_to() { return this; } build() { return {}; } };
      export const Background = { LinearGradient: () => ({}), Color: (c) => c };
    `);
  const gpuiBaseStub =
    "data:text/javascript," +
    encodeURIComponent(`
      const mk = (kind, arg = null) => {
        const node = { kind, arg, calls: [], kids: [] };
        const proxy = new Proxy(node, {
          get(target, prop) {
            if (prop === "kind" || prop === "arg" || prop === "calls" || prop === "kids") return target[prop];
            if (prop === "when") return (cond, fn) => { if (cond) fn(proxy); return proxy; };
            if (prop === "child") return (c) => { if (c != null) target.kids.push(c); return proxy; };
            if (prop === "children") return (arr) => { for (const c of arr || []) if (c != null) target.kids.push(c); return proxy; };
            return (...args) => { target.calls.push([String(prop), ...args]); return proxy; };
          },
        });
        return proxy;
      };
      export const h_flex = () => mk("h_flex");
      export const v_flex = () => mk("v_flex");
      export const HoverCard = {};
      export const Popover = { new: (id) => mk("Popover").id(id) };
    `);
  const herdrStub =
    "data:text/javascript," +
    encodeURIComponent(
      "export const layout = {}; export const layoutOptions = {}; export const run = () => {}; export const setShared = () => {}; export const settings = () => ({ font_family: 'Mono' }); export const shared = () => null; export const window = () => ({});",
    );

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "gpui-kit") return { url: gpuiKitStub, shortCircuit: true };
      if (specifier === "gpui-base") return { url: gpuiBaseStub, shortCircuit: true };
      if (specifier === "herdr") return { url: herdrStub, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });

  let visorMod;
  try {
    visorMod = await import(new URL("../mod/pi-deck/fcs_visor.js?mk12-test", import.meta.url).href);
  } finally {
    hooks.deregister();
  }

  const walk = (node, out = [], seen = new Set()) => {
    if (!node || typeof node !== "object" || seen.has(node)) return out;
    seen.add(node);
    out.push(node);
    if (Array.isArray(node.kids)) {
      for (const k of node.kids) walk(k, out, seen);
    }
    if (Array.isArray(node.calls)) {
      for (const c of node.calls) {
        if ((c[0] === "content" || c[0] === "trigger") && c[1] && typeof c[1] === "object") {
          walk(c[1], out, seen);
        }
      }
    }
    return out;
  };
  const hasCall = (n, name, ...args) =>
    Array.isArray(n?.calls) &&
    n.calls.some(([k, ...a]) => k === name && a.length === args.length && a.every((v, i) => v === args[i]));

  const baseProps = {
    visorWidth: 360,
    tokensText: "40k",
    winText: "200k",
    t: {
      bg: "#040406",
      ink: "#f5f2eb",
      dim: "#6e6d6a",
      muted: "#5e5d5a",
      accent: "#e35d3c",
      working: "#e08b58",
      blocked: "#c95956",
    },
    tel: { context: { percent: 20, tokens: 40000, contextWindow: 200000 } },
    compactionBudget: {
      hasCustomGate: true,
      compactAtPct: 50,
      compactAtTokens: 100000,
      toCompactTokens: 60000,
      toCompactPct: 60,
      compactionEnabled: true,
      isOverGate: false,
    },
    motionMode: "full",
  };

  // Standby mode: moonlet 6.8s spin + compact remaining ring + 2.8s deep breathing
  const standbyTree = visorMod.renderMonolithicFcsVisor({
    ...baseProps,
    isWorking: false,
    cockpit: { phase: "idle" },
  });
  const standbyNodes = walk(standbyTree);
  assert.ok(
    standbyNodes.some((n) => n.kind === "svg" && n.arg === "mods/pi-deck/icons/eclipse/vernier-gravity-ticks.svg"),
    "visor must mount vernier-gravity-ticks.svg",
  );
  assert.ok(
    standbyNodes.some((n) => n.kind === "svg" && n.arg === "mods/pi-deck/icons/eclipse/compact-track.svg"),
    "standby visor must mount compact-track.svg",
  );
  assert.ok(
    standbyNodes.some((n) => n.kind === "svg" && /^mods\/pi-deck\/icons\/eclipse\/compact-\d{2}\.svg$/.test(String(n.arg))),
    "standby visor must mount active compact-XX.svg arc",
  );
  assert.ok(
    standbyNodes.some((n) => hasCall(n, "id", "deck-compact-tip-pearl")),
    "standby visor must mount #deck-compact-tip-pearl",
  );
  assert.ok(
    standbyNodes.some(
      (n) =>
        n.kind === "svg" &&
        n.arg === "mods/pi-deck/icons/eclipse/standby-moonlet.svg" &&
        hasCall(n, "spin", 6800),
    ),
    "standby visor must mount standby-moonlet.svg spinning at 6800ms",
  );
  assert.ok(
    standbyNodes.some(
      (n) =>
        hasCall(n, "id", "deck-eclipse-aura-rim") &&
        Array.isArray(n.calls) &&
        n.calls.some(([k, prop, opts]) => k === "loop" && prop === "opacity" && opts?.period === 2800),
    ),
    "standby visor must breathe #deck-eclipse-aura-rim with 2800ms period",
  );
  assert.ok(
    standbyNodes.some(
      (n) =>
        hasCall(n, "id", "deck-eclipse-breath-bar") &&
        Array.isArray(n.calls) &&
        n.calls.some(([k, prop, opts]) => k === "loop" && prop === "opacity" && opts?.period === 2800),
    ),
    "standby visor must breathe #deck-eclipse-breath-bar with 2800ms period",
  );
  assert.ok(
    standbyNodes.some((n) => Array.isArray(n.calls) && n.calls.some(([k, v]) => k === "child" && v === "TO COMPACT")) ||
      standbyNodes.some((n) => Array.isArray(n.kids) && n.kids.includes("TO COMPACT")),
    "standby visor must label bottom-left callout TO COMPACT",
  );

  // Working mode: comet 1.8s spin
  const workingTree = visorMod.renderMonolithicFcsVisor({
    ...baseProps,
    isWorking: true,
    cockpit: { phase: "thinking" },
  });
  const workingNodes = walk(workingTree);
  assert.ok(
    workingNodes.some(
      (n) =>
        n.kind === "svg" &&
        n.arg === "mods/pi-deck/icons/eclipse/comet-orbit.svg" &&
        hasCall(n, "spin", 1800),
    ),
    "working visor must mount comet-orbit.svg spinning at 1800ms",
  );

  // MK-XIII: capacitive _visorDialHovered expansion (w(26 -> 46)) & #deck-tx-live-beacon
  assert.ok(
    standbyNodes.some((n) => hasCall(n, "id", "deck-eclipse-breath-bar") && hasCall(n, "w", 26)),
    "unhovered standby visor must render #deck-eclipse-breath-bar at w(26)",
  );
  assert.ok(
    standbyNodes.some((n) => hasCall(n, "id", "deck-tx-live-beacon") && hasCall(n, "size", 5.5) && hasCall(n, "rounded_full")),
    "visor must mount #deck-tx-live-beacon 5.5px rounded_full dot",
  );
  const hoveredTree = visorMod.renderMonolithicFcsVisor({
    ...baseProps,
    isWorking: false,
    cockpit: { phase: "idle" },
    deck: { _visorDialHovered: true },
    speedActive: true,
    speedVal: 60,
  });
  const hoveredNodes = walk(hoveredTree);
  assert.ok(
    hoveredNodes.some((n) => hasCall(n, "id", "deck-eclipse-breath-bar") && hasCall(n, "w", 46)),
    "hovered standby visor must expand #deck-eclipse-breath-bar to w(46)",
  );
  assert.ok(
    hoveredNodes.some(
      (n) =>
        hasCall(n, "id", "deck-tx-live-beacon") &&
        Array.isArray(n.calls) &&
        n.calls.some(([k, prop, opts]) => k === "loop" && prop === "opacity" && opts?.period === 900),
    ),
    "active TX visor must pulse #deck-tx-live-beacon opacity at 900ms",
  );

  // D + B: Non-linear gravity mapping (contextPctToOrbitRatio)
  const ratio = visorMod.contextPctToOrbitRatio;
  assert.equal(typeof ratio, "function", "fcs_visor.js must export contextPctToOrbitRatio");
  assert.equal(ratio(0), 0, "contextPctToOrbitRatio(0) must be 0");
  assert.equal(ratio(100), 1, "contextPctToOrbitRatio(100) must be 1");
  let prev = -1;
  for (let p = 0; p <= 100; p += 5) {
    const cur = ratio(p);
    assert.ok(cur > prev, `contextPctToOrbitRatio must be strictly monotonic at p=${p} (${cur} <= ${prev})`);
    prev = cur;
  }
  const r20 = ratio(20);
  assert.ok(r20 >= 0.47 && r20 <= 0.52, `contextPctToOrbitRatio(20) expected in [0.47, 0.52], got ${r20}`);
  const r40 = ratio(40);
  assert.ok(r40 >= 0.68 && r40 <= 0.72, `contextPctToOrbitRatio(40) expected in [0.68, 0.72], got ${r40}`);
  assert.ok(
    fs.readFileSync(path.join(eclipseDir, "corona-track.svg"), "utf8").includes('fill="#ffffff"'),
    "corona-track.svg must use filled tapered ribbon path",
  );
  assert.ok(
    fs.readFileSync(path.join(eclipseDir, "corona-48.svg"), "utf8").includes('fill="#ffffff"'),
    "corona-48.svg must use filled tapered ribbon path",
  );

  // MK-XIV: Event Horizon Cosmic Solar Eclipse textures & vector layers
  const texturesDir = path.join(path.dirname(eclipseDir), "..", "textures");
  for (const texFile of [
    "eclipse-cosmos-field.png",
    "eclipse-corona-standby.png",
    "eclipse-corona-solar.png",
    "eclipse-corona-critical.png",
    "eclipse-umbra-core.png",
  ]) {
    assert.ok(
      fs.existsSync(path.join(texturesDir, texFile)),
      `missing MK-XIV cosmic texture: ${texFile}`,
    );
  }
  for (const svgFile of [
    "starfield-far.svg",
    "starfield-near.svg",
    "celestial-astrolabe.svg",
    "celestial-nodes.svg",
  ]) {
    assert.ok(
      fs.existsSync(path.join(eclipseDir, svgFile)),
      `missing MK-XIV cosmic SVG: ${svgFile}`,
    );
  }

  assert.ok(
    standbyNodes.some((n) => n.kind === "image" && n.arg === "mods/pi-deck/textures/eclipse-cosmos-field.png"),
    "standby visor must mount eclipse-cosmos-field.png",
  );
  assert.ok(
    standbyNodes.some((n) => n.kind === "image" && n.arg === "mods/pi-deck/textures/eclipse-corona-standby.png"),
    "standby visor must mount eclipse-corona-standby.png",
  );
  assert.ok(
    standbyNodes.some((n) => n.kind === "image" && n.arg === "mods/pi-deck/textures/eclipse-umbra-core.png"),
    "standby visor must mount eclipse-umbra-core.png",
  );
  assert.ok(
    standbyNodes.some((n) => n.kind === "svg" && n.arg === "mods/pi-deck/icons/eclipse/starfield-far.svg"),
    "standby visor must mount starfield-far.svg",
  );
  assert.ok(
    standbyNodes.some((n) => n.kind === "svg" && n.arg === "mods/pi-deck/icons/eclipse/starfield-near.svg"),
    "standby visor must mount starfield-near.svg",
  );
  assert.ok(
    standbyNodes.some(
      (n) =>
        n.kind === "svg" &&
        n.arg === "mods/pi-deck/icons/eclipse/celestial-astrolabe.svg" &&
        hasCall(n, "spin", 58000),
    ),
    "standby visor must mount celestial-astrolabe.svg spinning at 58000ms",
  );
  assert.ok(
    standbyNodes.some(
      (n) =>
        n.kind === "svg" &&
        n.arg === "mods/pi-deck/icons/eclipse/celestial-nodes.svg" &&
        hasCall(n, "spin", 29000),
    ),
    "standby visor must mount celestial-nodes.svg spinning at 29000ms",
  );
  // Tilted horizontal/diagonal satellite orbit layers must not be mounted
  for (const removedPath of [
    "mods/pi-deck/textures/eclipse-accretion-disc.png",
    "mods/pi-deck/icons/eclipse/ecliptic-plane-back.svg",
    "mods/pi-deck/icons/eclipse/ecliptic-plane-front.svg",
  ]) {
    assert.ok(
      !standbyNodes.some((n) => n.arg === removedPath),
      `removed ecliptic/accretion layer must not be mounted: ${removedPath}`,
    );
  }

  // Working / Solar ignition switches volumetric corona texture
  assert.ok(
    workingNodes.some((n) => n.kind === "image" && n.arg === "mods/pi-deck/textures/eclipse-corona-solar.png"),
    "working visor must switch to eclipse-corona-solar.png",
  );

  // Critical / Overdrive switches volumetric corona texture
  const criticalTree = visorMod.renderMonolithicFcsVisor({
    ...baseProps,
    tel: { context: { percent: 90, tokens: 180000, contextWindow: 200000 } },
    isWorking: false,
    cockpit: { phase: "idle" },
  });
  const criticalNodes = walk(criticalTree);
  assert.ok(
    criticalNodes.some((n) => n.kind === "image" && n.arg === "mods/pi-deck/textures/eclipse-corona-critical.png"),
    "critical visor (pct >= 85) must switch to eclipse-corona-critical.png",
  );
});

test("renderHarnessOpticalBay mounts active tool strip above #deck-bay02-header when working", async () => {
  const { registerHooks } = await import("node:module");
  const mkStub = () =>
    "data:text/javascript," +
    encodeURIComponent(
      `const mk = (kind, arg) => {
        const node = {
          kind,
          arg,
          calls: [],
          kids: [],
          when(cond, fn) { if (cond) fn(proxy); return proxy; },
          child(c) { if (c !== undefined && c !== null && c !== false) node.kids.push(c); return proxy; },
          children(arr) { if (Array.isArray(arr)) for (const c of arr) if (c !== undefined && c !== null && c !== false) node.kids.push(c); return proxy; },
        };
        const proxy = new Proxy(node, {
          get(t, prop) {
            if (prop in t) return t[prop];
            return (...args) => { t.calls.push([String(prop), ...args]); return proxy; };
          },
        });
        return proxy;
      };
      export const div = (a) => mk("div", a);
      export const svg = (a) => mk("svg", a);
      export const image = (a) => mk("image", a);
      export const PathBuilder = class { move_to() { return this; } line_to() { return this; } arc_to() { return this; } close() { return this; } build() { return {}; } };
      export const Background = { linear: () => ({}), solid: () => ({}), pattern_slash: () => ({}) };
      export const h_flex = () => mk("h_flex");
      export const v_flex = () => mk("v_flex");
      export const HoverCard = {};
      export const Popover = { new: (id) => mk("Popover").id(id) };
      export const layout = {};
      export const layoutOptions = {};
      export const run = () => {};
      export const setShared = () => {};
      export const shared = () => null;
      export const settings = () => ({ font_family: "Mono" });
      export const window = () => ({});`,
    );
  const stubUrl = mkStub();
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "gpui-kit" || specifier === "gpui-base" || specifier === "herdr") {
        return { url: stubUrl, shortCircuit: true };
      }
      if (specifier === "./chrome_primitives.js") {
        return {
          url: new URL("../mod/pi-deck/chrome_primitives.js?active-tool-test", import.meta.url).href,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });
  let harnessMod;
  try {
    harnessMod = await import(new URL("../mod/pi-deck/harness_bay.js?active-tool-test", import.meta.url).href);
  } finally {
    hooks.deregister();
  }

  const hasCall = (node, name, ...args) =>
    node?.calls?.some(([n, ...a]) => n === name && a.length === args.length && a.every((v, i) => v === args[i]));
  const findAll = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (pred(node)) out.push(node);
    if (Array.isArray(node.kids)) {
      for (const c of node.kids) findAll(c, pred, out);
    }
    return out;
  };
  const hasText = (root, text) =>
    findAll(root, (n) => Array.isArray(n.kids) && n.kids.includes(text)).length > 0;

  const now = 1_700_000_000_000;
  const baseProps = {
    deck: {
      cockpitWidth: 280,
      panelWidth: 286,
      harnessViewMode: "pods",
      _mp: { enabled: true, pulse: true, ambient: true, frames: true, spring: true },
    },
    workers: [],
    liveWorkers: [],
    settledWorkers: [],
    resolvedWorkerCounts: { blocked: 0, live: 0, settled: 0 },
    harnessWingOpen: false,
    harnessAutoActive: false,
    now,
    t: {
      accent: "#e35d3c",
      working: "#e08b58",
      blocked: "#c95956",
      surface: "#0c0c0e",
      muted: "#646873",
      border: "#1d1d20",
      text: "#e5e3dc",
      textMuted: "#8d929c",
    },
  };

  const workingTree = harnessMod.renderHarnessOpticalBay({
    ...baseProps,
    tel: {
      status: "working",
      cockpit: {
        activeTool: {
          name: "bash",
          target: "npm test",
          startedAt: now - 2300,
        },
      },
    },
  });

  assert.ok(hasCall(workingTree, "id", "deck-harness-visor"));
  assert.ok(workingTree.kids.length >= 2, "visor must contain tool strip and header row");
  const firstChild = workingTree.kids[0];
  assert.ok(
    hasCall(firstChild, "id", "deck-harness-active-tool"),
    "first child of #deck-harness-visor must be #deck-harness-active-tool",
  );
  assert.ok(hasText(firstChild, "BASH"), "active tool strip must show uppercase tool name");
  assert.ok(hasText(firstChild, "npm test"), "active tool strip must show tool target");
  assert.ok(hasText(firstChild, formatDuration(2300)), "active tool strip must show formatted elapsed duration");
  assert.ok(
    findAll(
      firstChild,
      (n) =>
        hasCall(n, "id", "deck-harness-tool-dot") &&
        n.calls?.some(
          ([name, prop, opts]) =>
            name === "loop" &&
            prop === "opacity" &&
            opts?.from === 0.22 &&
            opts?.to === 1.0 &&
            opts?.period === 950,
        ),
    ).length === 1,
    "active tool strip must render #deck-harness-tool-dot with 950ms opacity loop",
  );

  // Active tool strip must precede #deck-bay02-header
  const stripIdx = workingTree.kids.findIndex((c) => hasCall(c, "id", "deck-harness-active-tool"));
  const headerIdx = workingTree.kids.findIndex((c) =>
    findAll(c, (n) => hasCall(n, "id", "deck-bay02-header")).length > 0,
  );
  assert.equal(stripIdx, 0, "strip must be at index 0");
  assert.ok(headerIdx > stripIdx, "#deck-bay02-header must follow #deck-harness-active-tool");

  // Idle / no activeTool renders no strip
  const idleTree = harnessMod.renderHarnessOpticalBay({
    ...baseProps,
    tel: { status: "idle", cockpit: { activeTool: { name: "bash", target: "npm test", startedAt: now - 1000 } } },
  });
  assert.equal(
    findAll(idleTree, (n) => hasCall(n, "id", "deck-harness-active-tool")).length,
    0,
    "idle bay must not render #deck-harness-active-tool",
  );
  assert.equal(
    findAll(idleTree, (n) => hasCall(n, "id", "deck-harness-tool-dot")).length,
    0,
    "idle bay must not render #deck-harness-tool-dot",
  );
  assert.ok(
    findAll(idleTree.kids[0], (n) => hasCall(n, "id", "deck-bay02-header")).length > 0,
    "idle bay first child must be #deck-bay02-header",
  );

  // Mixed live + queued + completed state
  const mixedWorkers = [
    { id: "imp1", role: "implementer", status: "working", dagStage: 0, startedAt: now - 3000, taskPreview: "Edit core" },
    { id: "imp2", role: "implementer", status: "working", dagState: "queued", dagStage: 1, dependsOn: ["imp1"], startedAt: now - 1000, taskPreview: "Follow up" },
    { id: "sct1", role: "scout", status: "completed", startedAt: now - 9000, finishedAt: now - 5000, durationMs: 4000 },
    { id: "sct2", role: "scout", status: "completed", startedAt: now - 8000, finishedAt: now - 4000, durationMs: 4000 },
  ];
  const mixedTree = harnessMod.renderHarnessOpticalBay({
    ...baseProps,
    tel: { status: "working", configuredRoles: ["scout", "implementer"] },
    workers: mixedWorkers,
    liveWorkers: mixedWorkers.slice(0, 2),
    settledWorkers: mixedWorkers.slice(2),
    resolvedWorkerCounts: { total: 4, live: 1, working: 1, blocked: 0, queued: 1, settled: 2, completed: 2, failed: 0 },
  });
  const mixedPill = findAll(mixedTree, (n) => hasCall(n, "id", "deck-harness-status-pill"));
  assert.equal(mixedPill.length, 1, "mixed bay must render #deck-harness-status-pill");
  assert.ok(hasText(mixedPill[0], "1 LIVE"), "status pill must contain '1 LIVE'");
  assert.ok(hasText(mixedPill[0], "1 QUE"), "status pill must contain '1 QUE'");
  assert.ok(hasText(mixedTree, "1L · 1Q · 2D"), "header sub-tag must show '1L · 1Q · 2D'");

  const queuedPod = findAll(mixedTree, (n) => hasCall(n, "id", "deck-worker-imp2"));
  assert.equal(queuedPod.length, 1, "queued worker pod must be rendered");
  assert.equal(
    findAll(queuedPod[0], (n) => hasCall(n, "id", "deck-worker-queued-imp2")).length,
    1,
    "queued pod must render static ring #deck-worker-queued-imp2",
  );
  assert.equal(
    findAll(queuedPod[0], (n) => n.kind === "svg" && n.arg === "mods/pi-deck/icons/eclipse/role-micro-orbit.svg").length,
    0,
    "queued pod must NOT render role-micro-orbit.svg",
  );
  assert.equal(hasText(queuedPod[0], "QUEUED"), false, "queued pod must NOT render duplicate 'QUEUED' text alongside 'QUE'");
  assert.equal(
    findAll(queuedPod[0], (n) => hasCall(n, "id", "deck-worker-ctx-imp2")).length,
    0,
    "queued pod must omit bottom progress bar",
  );

  // Pure-queued state
  const pureQueuedWorkers = [
    { id: "impq", role: "implementer", status: "working", dagState: "queued", dagStage: 0, startedAt: now - 1000, taskPreview: "Waiting" },
  ];
  const pureQueuedTree = harnessMod.renderHarnessOpticalBay({
    ...baseProps,
    tel: { status: "idle", configuredRoles: ["implementer"] },
    workers: pureQueuedWorkers,
    liveWorkers: pureQueuedWorkers,
    settledWorkers: [],
    resolvedWorkerCounts: { total: 1, live: 0, working: 0, blocked: 0, queued: 1, settled: 0, completed: 0, failed: 0 },
  });
  const purePill = findAll(pureQueuedTree, (n) => hasCall(n, "id", "deck-harness-status-pill"));
  assert.equal(purePill.length, 1, "pure-queued bay must render #deck-harness-status-pill");
  assert.equal(
    findAll(purePill[0], (n) => hasCall(n, "id", "deck-harness-status-queued-ring")).length,
    1,
    "pure-queued status pill must render #deck-harness-status-queued-ring",
  );
  assert.ok(hasText(purePill[0], "1 QUE"), "pure-queued status pill must show '1 QUE'");
  assert.equal(hasText(purePill[0], "LIVE"), false, "pure-queued status pill must NOT show 'LIVE'");
});

test("Track 2: Obsidian monolith modals and main.js eliminate renderChamferFrame, renderCheckerOverlay, and DECK_TEXTURE", async () => {
  const fs = await import("node:fs");
  const deckModalsSrc = fs.readFileSync(new URL("../mod/pi-deck/deck_modals.js", import.meta.url), "utf8");
  const mainSrc = fs.readFileSync(new URL("../mod/pi-deck/main.js", import.meta.url), "utf8");

  for (const [name, src] of [
    ["deck_modals.js", deckModalsSrc],
    ["main.js", mainSrc],
  ]) {
    assert.equal(
      src.includes("renderChamferFrame"),
      false,
      `${name} must not contain any renderChamferFrame import or call`,
    );
    assert.equal(
      src.includes("renderCheckerOverlay"),
      false,
      `${name} must not contain any renderCheckerOverlay import or call`,
    );
    assert.equal(
      src.includes("DECK_TEXTURE"),
      false,
      `${name} must not contain any DECK_TEXTURE import or reference`,
    );
  }
});

test("Track 2: fcs_visor.js aligns TO COMPACT and CMP AT bottom readouts with items_baseline and #666460", async () => {
  const fs = await import("node:fs");
  const visorSrc = fs.readFileSync(new URL("../mod/pi-deck/fcs_visor.js", import.meta.url), "utf8");
  const toCompactIdx = visorSrc.indexOf('"TO COMPACT"');
  const cmpAtIdx = visorSrc.indexOf('"CMP AT"');
  assert.ok(toCompactIdx > 0, "fcs_visor.js must render TO COMPACT label");
  assert.ok(cmpAtIdx > toCompactIdx, "fcs_visor.js must render CMP AT label after TO COMPACT");

  const toCompactBlock = visorSrc.slice(Math.max(0, toCompactIdx - 420), toCompactIdx + 40);
  const cmpAtBlock = visorSrc.slice(Math.max(0, cmpAtIdx - 420), cmpAtIdx + 40);

  assert.ok(toCompactBlock.includes(".items_baseline()"), "TO COMPACT container must use .items_baseline()");
  assert.ok(toCompactBlock.includes('text_color("#666460")'), "TO COMPACT label must use #666460");
  assert.ok(cmpAtBlock.includes(".items_baseline()"), "CMP AT container must use .items_baseline()");
  assert.ok(cmpAtBlock.includes('text_color("#666460")'), "CMP AT label must use #666460");
});

test("Track 2: main.js #deck-chassis-stack mounts min_h_full and #deck-workspace-summary-bar uses +NF tag and toggles #deck-workspace-inline-list", async () => {
  const fs = await import("node:fs");
  const mainSrc = fs.readFileSync(new URL("../mod/pi-deck/main.js", import.meta.url), "utf8");

  const stackIdx = mainSrc.indexOf('.id("deck-chassis-stack")');
  assert.ok(stackIdx > 0, "main.js must define #deck-chassis-stack");
  const stackBlock = mainSrc.slice(stackIdx, stackIdx + 200);
  assert.ok(stackBlock.includes(".min_h_full()"), "#deck-chassis-stack must mount .min_h_full()");

  const wsBarIdx = mainSrc.indexOf('.id("deck-workspace-summary-bar")');
  assert.ok(wsBarIdx > 0, "main.js must define #deck-workspace-summary-bar");
  const wsSection = mainSrc.slice(wsBarIdx, wsBarIdx + 4000);
  assert.ok(wsSection.includes('this._workspaceExpanded = !this._workspaceExpanded'), "summary bar must toggle _workspaceExpanded on click");
  assert.ok(wsSection.includes('.id("deck-ws-more-files-tag")'), "summary bar must render #deck-ws-more-files-tag");
  assert.ok(wsSection.includes("+${filteredTouched.length - 1}F"), "more-files tag must format count with F suffix");

  const inlineListIdx = mainSrc.indexOf('.id("deck-workspace-inline-list")');
  assert.ok(inlineListIdx > 0, "main.js must render #deck-workspace-inline-list when expanded");
  const inlineBlock = mainSrc.slice(inlineListIdx, inlineListIdx + 9500);
  assert.ok(inlineBlock.includes('deck-ws-inline-file-'), "inline list must render clickable file rows");
  assert.ok(inlineBlock.includes('"deck-ws-inline-more"'), "inline list must render overflow footer row when >6 files");
  assert.ok(inlineBlock.includes("this.selectCombinedDiff(filteredTouched, cx)"), "inline overflow footer must open combined diff");
});




