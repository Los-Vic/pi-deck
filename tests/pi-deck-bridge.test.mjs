import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const extDir = fileURLToPath(new URL("../extension/pi-deck-bridge", import.meta.url));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pi-deck-bridge-test-"));
const fakeAgentDir = path.join(tmpRoot, "agent");
const parentCwd = path.join(tmpRoot, "parent-ws");
const otherDir = path.join(tmpRoot, "outside-ws");
fs.mkdirSync(fakeAgentDir, { recursive: true });
fs.mkdirSync(parentCwd, { recursive: true });
fs.mkdirSync(otherDir, { recursive: true });

process.env.PI_CODING_AGENT_DIR = fakeAgentDir;

// Register a tiny loader hook so standalone Node can resolve Pi packages locally or stub them in CI.
const { registerHooks } = await import("node:module");
const piTuiStubUrl =
  "data:text/javascript," +
  encodeURIComponent(
    "export const visibleWidth = (s) => { const clean = String(s).replace(/\\x1b\\[[0-9;]*m/g, ''); let w = 0; for (const ch of clean) { w += ch.charCodeAt(0) > 0x2e80 ? 2 : 1; } return w; };\n" +
    "export const truncateToWidth = (s, w, ell = '…') => { const clean = String(s); if (visibleWidth(clean) <= w) return clean; let out = ''; for (const ch of clean) { if (visibleWidth(out + ch) > Math.max(0, w - visibleWidth(ell))) break; out += ch; } return out + (w >= visibleWidth(ell) ? ell : ''); };\n" +
    "export const parseColor = (hex) => { const h = String(hex).replace(/^#/, ''); const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h; if (!/^[0-9a-fA-F]{6}$/.test(full)) throw new Error(`Invalid color: ${hex}`); const n = parseInt(full, 16); return { kind: 'rgb', r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; };\n" +
    "export const mixColors = (a, b, t = 0.5) => { const u = Math.max(0, Math.min(1, Number(t) || 0)); return { kind: 'rgb', r: Math.round((a?.r ?? 0) + ((b?.r ?? 0) - (a?.r ?? 0)) * u), g: Math.round((a?.g ?? 0) + ((b?.g ?? 0) - (a?.g ?? 0)) * u), b: Math.round((a?.b ?? 0) + ((b?.b ?? 0) - (a?.b ?? 0)) * u) }; };\n" +
    "export const matchesKey = (data, key) => (key === 'escape' ? data === '\\x1b' || data === '\\x1b[27u' : data === key);\n" +
    "export class Text { constructor(text = '') { this.text = text; } setText(t) { this.text = t; } render() { return String(this.text).split('\\n'); } invalidate() {} }\n",
  );
const piAgentStubUrl =
  "data:text/javascript," +
  encodeURIComponent(
    "export class CustomEditor { constructor(tui, theme, kb) { this.tui = tui; this.theme = theme; this.kb = kb; this.borderColor = (s) => s; } getText() { return ''; } renderTopBorder() { return ''; } renderBottomBorder() { return ''; } }\n",
  );

function findPiNodeModules() {
  if (process.env.PI_NODE_MODULES && fs.existsSync(process.env.PI_NODE_MODULES)) {
    return process.env.PI_NODE_MODULES;
  }
  const releasesDir = path.join(os.homedir(), ".pi", "agent", "install", "releases");
  if (!fs.existsSync(releasesDir)) return null;
  const entries = fs.readdirSync(releasesDir).sort().reverse();
  for (const name of entries) {
    const candidate = path.join(releasesDir, name, "node_modules");
    if (fs.existsSync(path.join(candidate, "@earendil-works", "pi-tui", "dist", "index.js"))) {
      return candidate;
    }
  }
  return null;
}

const piModulesDir = findPiNodeModules();
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@earendil-works/pi-coding-agent") {
      if (piModulesDir) {
        return nextResolve(pathToFileURL(path.join(piModulesDir, "@earendil-works/pi-coding-agent/dist/index.js")).href, context);
      }
      return { url: piAgentStubUrl, shortCircuit: true };
    }
    if (specifier === "@earendil-works/pi-tui") {
      if (piModulesDir) {
        return nextResolve(pathToFileURL(path.join(piModulesDir, "@earendil-works/pi-tui/dist/index.js")).href, context);
      }
      return { url: piTuiStubUrl, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { TouchedStore, TOUCHED_ENTRY_TYPE } = await import(pathToFileURL(path.join(extDir, "touched-store.ts")).href);
const {
  HerdrBridge,
  parseBridgeCommand,
  discoverPromptShortcuts,
  writeSubagentTouchedSpool,
  getTelemetryDir,
  safeTerminalFileId,
  cleanupStaleTelemetryFiles,
} = await import(
  pathToFileURL(path.join(extDir, "herdr-bridge.ts")).href
);
const { CostLedgerStore, MAX_COST_LEDGER_ENTRIES } = await import(
  pathToFileURL(path.join(extDir, "cost-ledger.ts")).href
);
const { HarnessStore, HARNESS_ENTRY_TYPE, isPreFlightDispatchRejection } = await import(pathToFileURL(path.join(extDir, "harness-store.ts")).href);
const {
  CockpitEditor,
  CockpitUiController,
  COCKPIT_TOOL_NAMES,
  sanitizeSingleLine,
  summarizeToolTarget,
  formatHeaderLines,
  formatEditorTopBorder,
  formatEditorBottomBorder,
  formatFooterLine,
  formatToolCallHeader,
  formatReactorBar,
  formatHarnessWidgetLine,
  renderInvertedPlate,
  estimateToolDiffCounts,
  loadCockpitUiConfig,
  getCockpitUiConfigPath,
} = await import(pathToFileURL(path.join(extDir, "cockpit-ui.ts")).href);
const {
  computeCompactionBudget,
  buildMechaRelayFrames,
  renderHardwareRelayArray,
  renderRelayRail,
  renderLaserRail,
  renderGradientRule,
  renderBrailleSparkline,
  renderBrailleOscilloscope,
  renderSegmentedFuelGauge,
  renderCompactionTachBar,
  renderDiffRatioBar,
  renderThinkingStepGlyph,
  formatCompactionCardLines,
  formatWaveSettlementCardLines,
} = await import(pathToFileURL(path.join(extDir, "tui-avionics.ts")).href);
const { renderHudOverlayLines, TacticalHudOverlay, computePhaseDutyCycle } = await import(
  pathToFileURL(path.join(extDir, "hud-overlay.ts")).href
);
const { SkillTracker, normalizeSkillPath, detectReadTruncated, canonicalSkillName } = await import(
  pathToFileURL(path.join(extDir, "skill-tracker.ts")).href
);
const { default: piDeckBridgeExtension } = await import(pathToFileURL(path.join(extDir, "index.ts")).href);
const { visibleWidth: tuiVisibleWidth, Text: TuiText } = await import("@earendil-works/pi-tui");

const results = [];
async function test(name, fn) {
  await fn();
  results.push(`PASS: ${name}`);
}

try {
  // 1. Subagent export + Parent ingest + outside parent cwd
  await test("exportSpoolItems & ingestWorkerTouched (incl. outside cwd)", () => {
    const fileA = path.join(otherDir, "outside.txt");
    fs.writeFileSync(fileA, "line1\nline2\n", "utf8");

    const workerStore = new TouchedStore();
    workerStore.captureBeforeTool("c1", "edit", { path: fileA }, otherDir);
    fs.writeFileSync(fileA, "line1\nline2-mod\nline3\n", "utf8");
    assert.equal(workerStore.finalizeAfterTool("c1", false), true);

    const spoolItems = workerStore.exportSpoolItems();
    assert.equal(spoolItems.length, 1);
    assert.equal(spoolItems[0].baselineExisted, true);
    assert.equal(spoolItems[0].baselineContent, "line1\nline2\n");
    assert.equal(spoolItems[0].editCount, 1);

    const parentStore = new TouchedStore();
    const changed = parentStore.ingestWorkerTouched(
      {
        version: 1,
        parentAddress: "p1",
        workerAddress: "w1",
        workerRole: "implementer",
        workerName: "impl",
        cwd: otherDir,
        updatedAt: Date.now(),
        final: false,
        files: spoolItems,
      },
      parentCwd,
    );
    assert.equal(changed, true);

    const snap = parentStore.snapshot();
    assert.equal(snap.length, 1);
    assert.equal(snap[0].byWorker, true);
    assert.equal(snap[0].workerAddress, "w1");
    assert.equal(snap[0].workerRole, "implementer");
    assert.equal(snap[0].workerName, "impl");
    assert.equal(snap[0].mark, "M");
    assert.equal(snap[0].editCount, 1);
    assert.equal(snap[0].added, 2);
    assert.equal(snap[0].removed, 1);
  });

  // 2. Idempotency
  await test("ingestWorkerTouched is idempotent for same seq/editCount", () => {
    const fileB = path.join(parentCwd, "b.txt");
    fs.writeFileSync(fileB, "hello\n", "utf8");

    const workerStore = new TouchedStore();
    workerStore.captureBeforeTool("c1", "edit", { path: fileB }, parentCwd);
    fs.writeFileSync(fileB, "hello world\n", "utf8");
    workerStore.finalizeAfterTool("c1", false);
    const payload = {
      version: 1,
      parentAddress: "p1",
      workerAddress: "w1",
      workerRole: "implementer",
      workerName: "impl",
      cwd: parentCwd,
      updatedAt: Date.now(),
      final: false,
      files: workerStore.exportSpoolItems(),
    };

    const parentStore = new TouchedStore();
    assert.equal(parentStore.ingestWorkerTouched(payload, parentCwd), true);
    assert.equal(parentStore.ingestWorkerTouched(payload, parentCwd), false);
    assert.equal(parentStore.snapshot()[0].editCount, 1);

    // Second edit increments deltaEdits properly
    workerStore.captureBeforeTool("c2", "edit", { path: fileB }, parentCwd);
    fs.writeFileSync(fileB, "hello world!\nagain\n", "utf8");
    workerStore.finalizeAfterTool("c2", false);
    payload.files = workerStore.exportSpoolItems();
    assert.equal(parentStore.ingestWorkerTouched(payload, parentCwd), true);
    assert.equal(parentStore.snapshot()[0].editCount, 2);
  });

  // 3. Parent + subagent editing same file
  await test("parent + subagent editing same file preserves session baseline", () => {
    const fileC = path.join(parentCwd, "shared.txt");
    fs.writeFileSync(fileC, "base1\nbase2\nbase3\n", "utf8");

    const parentStore = new TouchedStore();
    parentStore.captureBeforeTool("p1", "edit", { path: fileC }, parentCwd);
    fs.writeFileSync(fileC, "parent1\nbase2\nbase3\n", "utf8");
    parentStore.finalizeAfterTool("p1", false);

    const workerStore = new TouchedStore();
    workerStore.captureBeforeTool("w1", "edit", { path: fileC }, parentCwd);
    fs.writeFileSync(fileC, "parent1\nbase2\nworker3\n", "utf8");
    workerStore.finalizeAfterTool("w1", false);

    assert.equal(
      parentStore.ingestWorkerTouched(
        {
          version: 1,
          parentAddress: "p1",
          workerAddress: "w1",
          workerRole: "implementer",
          workerName: "impl",
          cwd: parentCwd,
          updatedAt: Date.now(),
          final: true,
          files: workerStore.exportSpoolItems(),
        },
        parentCwd,
      ),
      true,
    );

    const item = parentStore.snapshot()[0];
    assert.equal(item.mark, "M");
    assert.equal(item.editCount, 2);
    // Net diff vs session baseline ("base1\nbase2\nbase3\n") -> 2 removed, 2 added
    assert.equal(item.added, 2);
    assert.equal(item.removed, 2);
    assert.ok(item.netPatch.includes("-base1"));
    assert.ok(item.netPatch.includes("+parent1"));
    assert.ok(item.netPatch.includes("-base3"));
    assert.ok(item.netPatch.includes("+worker3"));
  });

  // 4. Revert to baseline drops entry
  await test("revert-to-baseline drops entry from TouchedStore", () => {
    const fileD = path.join(parentCwd, "revert.txt");
    fs.writeFileSync(fileD, "orig\n", "utf8");

    const workerStore = new TouchedStore();
    workerStore.captureBeforeTool("c1", "edit", { path: fileD }, parentCwd);
    fs.writeFileSync(fileD, "changed\n", "utf8");
    workerStore.finalizeAfterTool("c1", false);

    const parentStore = new TouchedStore();
    assert.equal(
      parentStore.ingestWorkerTouched(
        {
          version: 1,
          parentAddress: "p1",
          workerAddress: "w1",
          workerRole: "implementer",
          workerName: "impl",
          cwd: parentCwd,
          updatedAt: Date.now(),
          final: false,
          files: workerStore.exportSpoolItems(),
        },
        parentCwd,
      ),
      true,
    );
    assert.equal(parentStore.snapshot().length, 1);

    // Worker reverts content back to baseline; send updated spool item with higher seq
    fs.writeFileSync(fileD, "orig\n", "utf8");
    const revertPayload = {
      version: 1,
      parentAddress: "p1",
      workerAddress: "w1",
      workerRole: "implementer",
      workerName: "impl",
      cwd: parentCwd,
      updatedAt: Date.now(),
      final: true,
      files: [
        {
          absPath: fileD,
          relPath: "revert.txt",
          mark: "M",
          added: 0,
          removed: 0,
          netPatch: "",
          latestPatch: "",
          editCount: 2,
          updatedAt: Date.now(),
          seq: 99,
          baselineExisted: true,
          baselineContent: "orig\n",
        },
      ],
    };
    assert.equal(parentStore.ingestWorkerTouched(revertPayload, parentCwd), true);
    assert.equal(parentStore.snapshot().length, 0);
  });

  // 5. Persistence preserves workerAddress, workerName, workerRole
  await test("consumePersistPayload & restoreFromBranch preserve worker metadata", () => {
    const fileP = path.join(parentCwd, "persist.txt");
    fs.writeFileSync(fileP, "1\n", "utf8");
    const s1 = new TouchedStore();
    s1.ingestWorkerTouched(
      {
        version: 1,
        parentAddress: "p1",
        workerAddress: "w42",
        workerRole: "implementer",
        workerName: "impl-1",
        cwd: parentCwd,
        updatedAt: Date.now(),
        final: true,
        files: [
          {
            absPath: fileP,
            relPath: "persist.txt",
            mark: "N",
            added: 1,
            removed: 0,
            netPatch: "+1",
            latestPatch: "+1",
            editCount: 1,
            updatedAt: Date.now(),
            seq: 1,
            baselineExisted: false,
            baselineContent: null,
          },
        ],
      },
      parentCwd,
    );

    const payload = s1.consumePersistPayload();
    assert.ok(payload && payload.length === 1);
    assert.equal(payload[0].workerAddress, "w42");
    assert.equal(payload[0].workerName, "impl-1");
    assert.equal(payload[0].workerRole, "implementer");

    const s2 = new TouchedStore();
    s2.restoreFromBranch([{ type: "custom", customType: TOUCHED_ENTRY_TYPE, data: { turn: 2, items: payload } }], parentCwd);
    const restored = s2.snapshot();
    assert.equal(restored.length, 1);
    assert.equal(restored[0].workerAddress, "w42");
    assert.equal(restored[0].workerName, "impl-1");
    assert.equal(restored[0].workerRole, "implementer");
  });

  // 6. Non-VCS ~/ and C:\ path extraction + no overwrite of freshly ingested spool item
  await test("non-VCS report path extraction supports ~/ and C:\\ paths and skips spool overwrite", async () => {
    const winFile = path.join(otherDir, "winfile.txt");
    fs.writeFileSync(winFile, "alpha\nbeta\n", "utf8");

    const homeTempDir = fs.mkdtempSync(path.join(os.homedir(), ".pi-deck-test-"));
    const homeFile = path.join(homeTempDir, "homefile.txt");
    fs.writeFileSync(homeFile, "gamma\ndelta\n", "utf8");
    const tildePath = `~/${path.relative(os.homedir(), homeFile).replace(/\\/g, "/")}`;

    const pre = {
      vcs: "none",
      cwd: parentCwd,
      capturedAt: Date.now() - 100,
      entries: new Map(),
    };

    try {
      const store = new TouchedStore();
      // Pre-ingest winFile via direct worker spool so it should NOT be overwritten by fallback
      store.ingestWorkerTouched(
        {
          version: 1,
          parentAddress: "p1",
          workerAddress: "w1",
          workerRole: "implementer",
          workerName: "impl",
          cwd: otherDir,
          updatedAt: Date.now(),
          final: true,
          files: [
            {
              absPath: winFile,
              relPath: "winfile.txt",
              mark: "M",
              added: 1,
              removed: 0,
              netPatch: "@@ exact spool patch @@",
              latestPatch: "@@ exact spool patch @@",
              editCount: 1,
              updatedAt: Date.now(),
              seq: 1,
              baselineExisted: true,
              baselineContent: "alpha\n",
            },
          ],
        },
        parentCwd,
      );

      const report = `Modified \`${winFile}\` and ${tildePath} successfully.`;
      const changed = await store.reconcileWorkspacePostSnapshot(pre, report);
      assert.equal(changed, true);

      const snap = store.snapshot();
      const homeEntry = snap.find((x) => path.resolve(x.absPath) === path.resolve(homeFile));
      const winEntry = snap.find((x) => path.resolve(x.absPath) === path.resolve(winFile));
      assert.ok(homeEntry, "Expected ~/ path to be extracted");
      assert.ok(winEntry, "Expected C:\\ path entry to exist");
      assert.equal(winEntry.editCount, 1, "Should not double-count freshly ingested spool entry");
      assert.equal(winEntry.workerAddress, "w1");
      assert.equal(winEntry.latestPatch, "@@ exact spool patch @@", "Should preserve spool latestPatch");
      assert.ok(winEntry.netPatch.includes("+beta"), "Should retain computed netPatch from spool ingest");
    } finally {
      fs.rmSync(homeTempDir, { recursive: true, force: true });
    }
  });

  // 7. HerdrBridge spool write + parent consumption + subagent dispose preserves spool + main dispose cleans up
  await test("HerdrBridge spool handoff & dispose cleanup semantics", async () => {
    const parentId = "parent-test-1";
    const workerId = "worker-test-1";
    const spoolPath = path.join(
      getTelemetryDir(),
      `${safeTerminalFileId(parentId)}.subtouched.${safeTerminalFileId(workerId)}.json`,
    );

    const payload = {
      version: 1,
      parentAddress: parentId,
      workerAddress: workerId,
      workerRole: "implementer",
      workerName: "impl",
      cwd: parentCwd,
      updatedAt: Date.now(),
      final: true,
      files: [
        {
          absPath: path.join(parentCwd, "x.ts"),
          relPath: "x.ts",
          mark: "N",
          added: 5,
          removed: 0,
          netPatch: "+export const x = 1;",
          latestPatch: "+export const x = 1;",
          editCount: 1,
          updatedAt: Date.now(),
          seq: 1,
          baselineExisted: false,
          baselineContent: null,
        },
      ],
    };

    const subBridge = new HerdrBridge({
      terminalId: workerId,
      isSubagent: true,
      buildSnapshot: () => null,
    });
    writeSubagentTouchedSpool(parentId, payload);
    assert.equal(fs.existsSync(spoolPath), true);

    // Subagent dispose MUST NOT delete spool file
    subBridge.dispose();
    assert.equal(fs.existsSync(spoolPath), true, "Subagent dispose must preserve .subtouched. spool file");

    // Parent consumes spool on startup
    const received = [];
    const mainBridge = new HerdrBridge({
      terminalId: parentId,
      isSubagent: false,
      buildSnapshot: () => null,
      onSubagentTouched: (p) => {
        received.push(p);
      },
    });
    assert.equal(received.length, 1);
    assert.equal(received[0].workerAddress, workerId);
    assert.equal(fs.existsSync(spoolPath), false, "Parent should unlink consumed spool file");

    // Write another leftover spool and verify main dispose cleans it up
    writeSubagentTouchedSpool(parentId, { ...payload, workerAddress: "leftover-worker" });
    const leftoverPath = path.join(
      getTelemetryDir(),
      `${safeTerminalFileId(parentId)}.subtouched.leftover-worker.json`,
    );
    assert.equal(fs.existsSync(leftoverPath), true);
    mainBridge.dispose();
    assert.equal(fs.existsSync(leftoverPath), false, "Main dispose should clean up leftover .subtouched. files");
  });

  // 8. HarnessStore parentAddress resolution from env
  await test("HarnessStore exposes selfParentAddress & getRoleIdentity.parentAddress", async () => {
    const prevRole = process.argv.slice();
    const prevParent = process.env.HC_PARENT_TERMINAL_ID;
    try {
      process.argv.push("--role", "implementer");
      process.env.HC_PARENT_TERMINAL_ID = "t39";
      const hs = new HarnessStore();
      assert.equal(hs.isSubagent, true);
      assert.equal(hs.selfParentAddress, "t39");
      assert.equal(await hs.resolveSelfParentAddress(), "t39");
      const role = hs.getRoleIdentity(parentCwd, false);
      assert.equal(role?.parentAddress, "t39");
    } finally {
      process.argv.splice(0, process.argv.length, ...prevRole);
      if (prevParent === undefined) delete process.env.HC_PARENT_TERMINAL_ID;
      else process.env.HC_PARENT_TERMINAL_ID = prevParent;
    }
  });

  // 9. finalizeAfterTool preserves worker attribution metadata
  await test("finalizeAfterTool preserves workerAddress, workerName, workerRole", () => {
    const fileW = path.join(parentCwd, "worker-then-parent.txt");
    fs.writeFileSync(fileW, "v1\n", "utf8");

    const store = new TouchedStore();
    store.ingestWorkerTouched(
      {
        version: 1,
        parentAddress: "p1",
        workerAddress: "w77",
        workerRole: "implementer",
        workerName: "impl-77",
        cwd: parentCwd,
        updatedAt: Date.now(),
        final: true,
        files: [
          {
            absPath: fileW,
            relPath: "worker-then-parent.txt",
            mark: "M",
            added: 1,
            removed: 1,
            netPatch: "-v0\n+v1",
            latestPatch: "-v0\n+v1",
            editCount: 1,
            updatedAt: Date.now(),
            seq: 1,
            baselineExisted: true,
            baselineContent: "v0\n",
          },
        ],
      },
      parentCwd,
    );

    store.captureBeforeTool("parent-edit-1", "edit", { path: fileW }, parentCwd);
    fs.writeFileSync(fileW, "v2\n", "utf8");
    assert.equal(store.finalizeAfterTool("parent-edit-1", false), true);

    const entry = store.snapshot()[0];
    assert.equal(entry.byWorker, true);
    assert.equal(entry.workerAddress, "w77");
    assert.equal(entry.workerName, "impl-77");
    assert.equal(entry.workerRole, "implementer");
    assert.equal(entry.editCount, 2);
  });

  // 10. ingestWorkerTouched avoids double-counting editCount after recent VCS reconcile
  await test("ingestWorkerTouched does not over-increment editCount after recent VCS entry", async () => {
    const fileV = path.join(otherDir, "vcs-first.txt");
    fs.writeFileSync(fileV, "one\ntwo\n", "utf8");
    const pre = {
      vcs: "none",
      cwd: parentCwd,
      capturedAt: Date.now() - 100,
      entries: new Map(),
    };
    const store = new TouchedStore();
    assert.equal(await store.reconcileWorkspacePostSnapshot(pre, `Updated \`${fileV}\``), true);
    const before = store.snapshot()[0];
    assert.equal(before.byWorker, true);
    assert.equal(before.workerAddress ?? null, null);
    assert.equal(before.editCount, 1);

    const changed = store.ingestWorkerTouched(
      {
        version: 1,
        parentAddress: "p1",
        workerAddress: "w88",
        workerRole: "implementer",
        workerName: "impl-88",
        cwd: otherDir,
        updatedAt: Date.now(),
        final: true,
        files: [
          {
            absPath: fileV,
            relPath: "vcs-first.txt",
            mark: "M",
            added: 2,
            removed: 0,
            netPatch: "+one\n+two",
            latestPatch: "+one\n+two",
            editCount: 1,
            updatedAt: Date.now(),
            seq: 1,
            baselineExisted: false,
            baselineContent: null,
          },
        ],
      },
      parentCwd,
    );
    assert.equal(changed, true);
    const after = store.snapshot()[0];
    assert.equal(after.editCount, 1);
    assert.equal(after.workerAddress, "w88");
  });

  // 11. HerdrBridge splits summary & detail, bumps detailRevision only on detail change, and cleans stale files
  await test("HerdrBridge splits summary/detail files and cleans up stale telemetry", () => {
    let reportText = "initial report";
    let turns = 1;
    const bridge = new HerdrBridge({
      terminalId: "t_split",
      isSubagent: false,
      buildSnapshot: () => ({
        version: 1,
        terminalId: "t_split",
        pid: process.pid,
        isSubagent: false,
        role: null,
        parentAddress: null,
        cwd: parentCwd,
        sessionId: "sess-split",
        sessionName: null,
        updatedAt: Date.now(),
        status: "idle",
        model: { provider: "p", id: "m", thinking: "low" },
        context: { tokens: 100, contextWindow: 1000, percent: 10, estimated: false, cost: 0.01 },
        turns,
        tierBar: { items: [], isCustomModel: false },
        configuredRoles: [],
        workers: [
          {
            id: "w1",
            callId: "c1",
            role: "scout",
            termName: "scout",
            address: "t_sub",
            writable: false,
            tier: "lite",
            model: "m",
            reused: false,
            status: "completed",
            turn: 1,
            startedAt: 1,
            finishedAt: 2,
            durationMs: 1,
            taskPreview: "preview",
            taskFull: "full raw",
            taskFullResolved: "full resolved",
            taskFile: null,
            reportText,
          },
        ],
        touched: {
          currentTurn: 1,
          totals: { files: 1, added: 1, removed: 0 },
          files: [
            {
              key: "src/a.ts",
              relPath: "src/a.ts",
              absPath: path.join(parentCwd, "src/a.ts"),
              basename: "a.ts",
              mark: "M",
              added: 1,
              removed: 0,
              editCount: 1,
              lastTurn: 1,
              updatedAt: 10,
              seq: 1,
              netPatch: "@@ -1 +1 @@\n+hello",
              latestPatch: "@@ -1 +1 @@\n+hello",
            },
          ],
        },
      }),
    });

    bridge.publishNow();
    const s1 = JSON.parse(fs.readFileSync(bridge.statePath, "utf8"));
    const d1 = JSON.parse(fs.readFileSync(bridge.detailPath, "utf8"));
    assert.equal(s1.detailRevision, 1);
    assert.equal(s1.workers[0].reportText, "");
    assert.equal(s1.workers[0].hasReport, true);
    assert.equal(s1.touched.files[0].netPatch, "");
    assert.equal(s1.touched.files[0].hasPatch, true);
    assert.equal(d1.workers.w1.reportText, "initial report");
    assert.equal(d1.touched["src/a.ts"].netPatch, "@@ -1 +1 @@\n+hello");

    turns = 2;
    bridge.publishNow();
    const s2 = JSON.parse(fs.readFileSync(bridge.statePath, "utf8"));
    assert.equal(s2.turns, 2);
    assert.equal(s2.detailRevision, 1);

    reportText = "updated report";
    bridge.publishNow();
    const s3 = JSON.parse(fs.readFileSync(bridge.statePath, "utf8"));
    const d3 = JSON.parse(fs.readFileSync(bridge.detailPath, "utf8"));
    assert.equal(s3.detailRevision, 2);
    assert.equal(d3.workers.w1.reportText, "updated report");

    const staleState = path.join(bridge.telemetryDir, "t_dead.json");
    const staleDetail = path.join(bridge.telemetryDir, "t_dead.detail.json");
    fs.writeFileSync(staleState, JSON.stringify({ version: 1, pid: 99999999 }), "utf8");
    fs.writeFileSync(staleDetail, JSON.stringify({ version: 1 }), "utf8");
    const oldDate = new Date(Date.now() - 10 * 60 * 1000);
    fs.utimesSync(staleState, oldDate, oldDate);

    cleanupStaleTelemetryFiles(bridge.telemetryDir, safeTerminalFileId("t_split"));
    assert.equal(fs.existsSync(staleState), false);
    assert.equal(fs.existsSync(staleDetail), false);
    assert.equal(fs.existsSync(bridge.statePath), true);

    bridge.dispose();
    assert.equal(fs.existsSync(bridge.statePath), false);
    assert.equal(fs.existsSync(bridge.detailPath), false);
  });

  // Dry-carbon base helper (max(R,G,B) - min(R,G,B) <= 18 for cool slate dry-carbon)
  const assertNeutralHex = (hex, label) => {
    const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex);
    assert.ok(m, `${label} must be #rrggbb: ${hex}`);
    const r = parseInt(m[1], 16);
    const g = parseInt(m[2], 16);
    const b = parseInt(m[3], 16);
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    assert.ok(spread <= 18, `${label} (${hex}) is not dry-carbon (RGB spread ${spread} > 18)`);
  };

  // Theme schema validation tests (grays-vermilion)
  for (const themeName of ["grays-vermilion"]) {
    const assertBaseHex = assertNeutralHex;
    const baseDesc = "neutral carbon base";
    await test(`themes/${themeName}.json satisfies Pi Theme Schema and ${baseDesc}`, async () => {
      const themePath = fileURLToPath(new URL(`../themes/${themeName}.json`, import.meta.url));
      const theme = JSON.parse(fs.readFileSync(themePath, "utf8"));

      const allowedTopKeys = new Set(["$schema", "name", "appearance", "vars", "colors", "export"]);
      for (const key of Object.keys(theme)) {
        assert.ok(allowedTopKeys.has(key), `unexpected top-level key: ${key}`);
      }
      assert.equal(theme.name, themeName);
      assert.equal(theme.appearance, "dark");

      const requiredColors = [
        "accent", "border", "borderAccent", "borderMuted", "success", "error", "warning",
        "muted", "dim", "text", "thinkingText", "selectedBg",
        "userMessageBg", "userMessageText", "customMessageBg", "customMessageText", "customMessageLabel",
        "toolPendingBg", "toolSuccessBg", "toolErrorBg", "toolTitle", "toolOutput",
        "mdHeading", "mdLink", "mdLinkUrl", "mdCode", "mdCodeBlock", "mdCodeBlockBorder",
        "mdQuote", "mdQuoteBorder", "mdHr", "mdListBullet",
        "toolDiffAdded", "toolDiffRemoved", "toolDiffContext",
        "syntaxComment", "syntaxKeyword", "syntaxFunction", "syntaxVariable", "syntaxString",
        "syntaxNumber", "syntaxType", "syntaxOperator", "syntaxPunctuation",
        "thinkingOff", "thinkingMinimal", "thinkingLow", "thinkingMedium", "thinkingHigh", "thinkingXhigh",
        "bashMode",
      ];
      const optionalColors = ["scrollbarTrack", "scrollbarThumb", "searchMatchBg", "searchMatchText", "thinkingMax"];
      const allowedColors = new Set([...requiredColors, ...optionalColors]);

      for (const req of requiredColors) {
        assert.ok(Object.prototype.hasOwnProperty.call(theme.colors, req), `missing required color: ${req}`);
      }
      for (const key of Object.keys(theme.colors)) {
        assert.ok(allowedColors.has(key), `unexpected color key: ${key}`);
        const val = theme.colors[key];
        assert.equal(typeof val, "string");
        if (!val.startsWith("#") && val !== "") {
          assert.ok(Object.prototype.hasOwnProperty.call(theme.vars, val), `unresolved var ref "${val}" for "${key}"`);
        }
      }

      if (piModulesDir) {
        const schemaModPath = path.join(
          piModulesDir,
          "@earendil-works",
          "pi-coding-agent",
          "dist",
          "modes",
          "interactive",
          "theme",
          "theme-schema.js",
        );
        if (fs.existsSync(schemaModPath)) {
          const { validateThemeJson } = await import(pathToFileURL(schemaModPath).href);
          validateThemeJson(`${themeName}.json`, theme);
        }
      }

      for (const varKey of ["void", "carbon", "slate", "slateRaised"]) {
        assertBaseHex(theme.vars[varKey], `${themeName}.vars.${varKey}`);
      }
      assert.equal(theme.colors.mdHeading, "silkSilver", "thermal scarcity: mdHeading should be silkSilver");
      assert.equal(theme.colors.mdListBullet, "textDim", "thermal scarcity: mdListBullet should be textDim");
      assert.equal(theme.colors.userMessageBg, "#08090d", "userMessageBg should be recessed obsidian #08090d");
      const agentThemePath = path.join(os.homedir(), ".pi", "agent", "themes", `${themeName}.json`);
      if (fs.existsSync(agentThemePath)) {
        const agentTheme = JSON.parse(fs.readFileSync(agentThemePath, "utf8"));
        assert.deepEqual(agentTheme, theme, `${agentThemePath} must match ${themePath}`);
      }
      assert.equal(theme.vars.void, "#040406");
      assert.equal(theme.vars.carbon, "#07070a");
      assert.equal(theme.vars.slate, "#0e0f14");
      assert.equal(theme.vars.slateRaised, "#181a22");
      assert.equal(theme.vars.silkSilver, "#eceae4");
      assert.equal(theme.vars.vermilion, "#e35d3c");
      assert.equal(theme.vars.vermilionBright, "#df6848");
      for (const expKey of ["pageBg", "cardBg", "infoBg"]) {
        assertBaseHex(theme.export[expKey], `${themeName}.export.${expKey}`);
      }
    });

    await test(`themes/herdr-${themeName}.json satisfies Herdr theme format and ${baseDesc}`, () => {
      const herdrThemePath = fileURLToPath(new URL(`../themes/herdr-${themeName}.json`, import.meta.url));
      const herdrTheme = JSON.parse(fs.readFileSync(herdrThemePath, "utf8"));
      const hex6 = /^#[0-9a-fA-F]{6}$/;
      const hex6or8 = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;

      for (const key of ["background", "foreground", "selection", "cursor"]) {
        assert.match(herdrTheme[key], hex6, `top-level "${key}" must be #rrggbb`);
      }
      assert.ok(Array.isArray(herdrTheme.ansi) && herdrTheme.ansi.length === 16, "ansi must have 16 colors");
      for (let i = 0; i < 16; i++) {
        assert.match(herdrTheme.ansi[i], hex6, `ansi[${i}] must be #rrggbb`);
      }
      assert.ok(herdrTheme.colors && typeof herdrTheme.colors === "object", "colors map required");
      for (const [key, val] of Object.entries(herdrTheme.colors)) {
        assert.match(val, hex6or8, `colors.${key} must be #rrggbb or #rrggbbaa`);
      }
      for (const baseKey of ["chrome", "canvas", "background", "surface", "popover", "raised"]) {
        assertBaseHex(herdrTheme.colors[baseKey], `herdr-${themeName}.colors.${baseKey}`);
      }
      assertBaseHex(herdrTheme.background, `herdr-${themeName}.background`);
      assert.equal(herdrTheme.colors.chrome, "#040406");
      assert.equal(herdrTheme.colors.background, "#040406");
      assert.equal(herdrTheme.colors.popover, "#09090d");
      assert.equal(herdrTheme.colors.raised, "#14151a");
      assert.equal(herdrTheme.colors.foreground, "#eceae4");
      assert.equal(herdrTheme.colors.accent, "#e35d3c");
    });
  }

  // Cockpit UI width & CJK safety tests
  await test("cockpit-ui formatters respect width bounds (incl. narrow & CJK)", () => {
    const plainTheme = {
      fg: (_color, text) => text,
    };
    const borderColor = (s) => s;
    const cjkCwd = path.resolve(tmpRoot, "项目", "AdventureRPG中文测试目录");

    for (const width of [36, 52, 70, 120]) {
      const mainHeader = formatHeaderLines(
        {
          deckTitle: "GRAY'S CONTROL CENTER",
          isSubagent: false,
          terminalId: "t3x",
          activeTier: "plan",
          cwd: cjkCwd,
          gitBranch: "feature/cockpit-ui",
          modelId: "gemini-helium",
          thinkingLevel: "high",
        },
        width,
        plainTheme,
      );
      assert.equal(mainHeader.length, 1);
      for (const line of mainHeader) {
        assert.equal(tuiVisibleWidth(line), width, `mainHeader width ${tuiVisibleWidth(line)} !== ${width}: ${line}`);
      }
      if (width >= 70) {
        assert.ok(mainHeader[0].startsWith("▍ GRAY'S CONTROL CENTER"));
        assert.ok(mainHeader[0].includes("▂▄▆"));
        assert.ok(!mainHeader[0].includes("//"));
        assert.ok(!mainHeader[0].includes("MAIN"));
        assert.ok(mainHeader[0].includes("/PLAN"));
        assert.ok(!mainHeader[0].includes("[PLAN]"));
      }

      const subHeader = formatHeaderLines(
        {
          deckTitle: "GRAY'S CONTROL CENTER",
          isSubagent: true,
          terminalId: "t9a",
          roleId: "implementer",
          writable: true,
          parentAddress: "t3x",
          cwd: cjkCwd,
          gitBranch: "main",
          modelId: "gemini-helium",
          thinkingLevel: "medium",
        },
        width,
        plainTheme,
      );
      assert.equal(subHeader.length, 1);
      for (const line of subHeader) {
        assert.equal(tuiVisibleWidth(line), width, `subHeader width ${tuiVisibleWidth(line)} !== ${width}: ${line}`);
      }
      if (width >= 70) {
        assert.ok(subHeader[0].startsWith("▍ IMPLEMENTER·R/W"));
        assert.ok(subHeader[0].includes("▂▄"));
        assert.ok(subHeader[0].includes("↑t3x"));
        assert.ok(!subHeader[0].includes("//"));
        assert.ok(!subHeader[0].includes("[IMPLEMENTER · R/W]"));
      }

      const topBorderMain = formatEditorTopBorder(
        width,
        2,
        {
          isSubagent: false,
          terminalId: "t3x",
          modelId: "google-vertex/gemini-4-neon",
          thinkingLevel: "high",
          activeTier: "plan",
          isBashMode: false,
        },
        borderColor,
        plainTheme,
      );
      assert.equal(tuiVisibleWidth(topBorderMain), width, `topBorderMain width mismatch at ${width}`);
      assert.ok(!topBorderMain.includes("COMMAND"));
      if (width >= 70) {
        assert.ok(topBorderMain.includes("· gemini-4-neon"));
      }
      if (width >= 40) {
        assert.ok(topBorderMain.includes("▂▄▆ HIGH"));
        assert.ok(topBorderMain.includes("/PLAN"));
        assert.ok(!topBorderMain.includes("[▂▄▆ HIGH]"));
        assert.ok(!topBorderMain.includes("[/PLAN]"));
      }

      const topBorderOff = formatEditorTopBorder(
        width,
        0,
        {
          isSubagent: false,
          terminalId: "t3x",
          thinkingLevel: "off",
          isBashMode: false,
        },
        borderColor,
        plainTheme,
      );
      assert.ok(!topBorderOff.includes("[OFF]"));

      const topBorderBash = formatEditorTopBorder(
        width,
        0,
        {
          isSubagent: true,
          terminalId: "t9a",
          roleId: "scout",
          writable: false,
          thinkingLevel: "low",
          isBashMode: true,
        },
        borderColor,
        plainTheme,
      );
      assert.equal(tuiVisibleWidth(topBorderBash), width, `topBorderBash width mismatch at ${width}`);
      assert.ok(topBorderBash.includes("! BASH"));

      const botBorder = formatEditorBottomBorder(width, 3, true, borderColor, plainTheme);
      assert.equal(tuiVisibleWidth(botBorder), width, `botBorder width mismatch at ${width}`);
      assert.ok(botBorder.includes("▍ EXEC"));
      if (width >= 36) assert.ok(botBorder.includes("ESC"));
      assert.ok(!botBorder.includes("TRANSMIT"));

      const botIdle = formatEditorBottomBorder(width, 0, false, borderColor, plainTheme);
      assert.equal(tuiVisibleWidth(botIdle), width, `botIdle width mismatch at ${width}`);
      assert.ok(!botIdle.includes("READY"));
      assert.ok(!botIdle.includes("TRANSMIT"));
      assert.ok(!botIdle.includes("/hud"));

      const footer = formatFooterLine(
        {
          cwd: cjkCwd,
          gitBranch: "main",
          terminalId: "t3x",
          liveWorkers: 2,
          contextPercent: 13,
          contextTokens: 133000,
          contextWindow: 1000000,
          cacheHitPct: 98,
          tokPerSec: 62,
          totalCost: 16.58,
          modelId: "gemini-helium",
          thinkingLevel: "high",
        },
        width,
        plainTheme,
      );
      assert.ok(tuiVisibleWidth(footer) <= width, `footer width ${tuiVisibleWidth(footer)} > ${width}: ${footer}`);
      assert.ok(!footer.includes("\n"));
      assert.ok(!footer.includes("CMP "));
      assert.ok(!footer.includes("CH "));
      assert.ok(!footer.includes("▰"));
    }

    const bashLine = formatToolCallHeader(
      "bash",
      { command: "echo\nhello\nworld", timeout: 30 },
      { isRunning: true, isError: false, durationMs: undefined },
      cjkCwd,
      plainTheme,
    );
    assert.ok(bashLine.startsWith("▍ ◢ BASH echo hello world [30s]"));

    const readLine = formatToolCallHeader(
      "read",
      { path: path.join(cjkCwd, "src/index.ts"), offset: 20, limit: 50 },
      { isRunning: false, isError: false, durationMs: 42 },
      cjkCwd,
      plainTheme,
    );
    assert.ok(readLine.includes("▍ ◎ READ src/index.ts [L20..+50] · 42ms"));

    const editLine = formatToolCallHeader(
      "edit",
      { path: path.join(cjkCwd, "a.ts"), edits: [{ oldText: "1", newText: "2" }, { oldText: "3", newText: "4" }] },
      { isRunning: false, isError: true, durationMs: 1250 },
      cjkCwd,
      plainTheme,
    );
    assert.ok(editLine.includes("▍ [ERR] EDIT a.ts [×2] · 1.3s"));

    const dispatchLine = formatToolCallHeader(
      "herdr_dispatch",
      { workers: [{ role: "scout" }, { role: "implementer" }], wait: false },
      { isRunning: false, isError: false, durationMs: 300 },
      cjkCwd,
      plainTheme,
    );
    assert.ok(dispatchLine.includes("▍ ▮ DISPATCH 2 WORKERS (SCOUT+IMPLEMENTER) [ASYNC]"));
    assert.ok(dispatchLine.includes("▮SCT ▮IMP"));
    assert.ok(dispatchLine.includes("· 300ms"));

    // file_path alias support
    const readAliasLine = formatToolCallHeader(
      "read",
      { file_path: path.join(cjkCwd, "src/alias.ts") },
      { isRunning: false, isError: false, durationMs: 12 },
      cjkCwd,
      plainTheme,
    );
    assert.ok(readAliasLine.includes("▍ ◎ READ src/alias.ts · 12ms"));
  });

  // Narrow widths (1..35), emoji, newline, and ANSI injection safety tests
  await test("cockpit-ui sanitizes ANSI/newlines and holds width bounds for width 1..35", () => {
    const plainTheme = {
      fg: (_color, text) => text,
    };
    const borderColor = (s) => s;
    const evil = "\x1b[31mRED\x1b[0m\x1b]0;title\x07\nLINE2\r\t🚀\x00CTRL";
    const cleaned = sanitizeSingleLine(evil);
    assert.equal(cleaned.includes("\x1b"), false);
    assert.equal(cleaned.includes("\n"), false);
    assert.equal(cleaned.includes("\r"), false);
    assert.equal(cleaned.includes("\t"), false);
    assert.equal(cleaned.includes("\x00"), false);
    assert.ok(cleaned.includes("RED") && cleaned.includes("LINE2") && cleaned.includes("🚀"));

    for (let width = 1; width <= 35; width++) {
      const header = formatHeaderLines(
        {
          deckTitle: evil,
          isSubagent: width % 2 === 0,
          terminalId: "t\n1\x1b[32m",
          roleId: "impl\r\n🚀",
          writable: true,
          parentAddress: "p\n0",
          activeTier: "plan\n",
          cwd: `D:/${evil}/ws`,
          gitBranch: `feat/${evil}`,
          modelId: `model-${evil}`,
          thinkingLevel: "high\n",
        },
        width,
        plainTheme,
      );
      for (const line of header) {
        const noReset = line.replace(/\x1b\[0m/g, "");
        assert.equal(line.includes("\n"), false, `header newline leak at width ${width}`);
        assert.equal(line.includes("\r"), false, `header CR leak at width ${width}`);
        assert.equal(noReset.includes("\x1b"), false, `header ANSI leak at width ${width}`);
        assert.ok(tuiVisibleWidth(line) <= width, `header overflow at width ${width}: ${tuiVisibleWidth(line)}`);
      }

      const top = formatEditorTopBorder(
        width,
        5,
        {
          isSubagent: width % 2 === 1,
          terminalId: "t\n1",
          roleId: evil,
          writable: false,
          thinkingLevel: "high",
          activeTier: "deep",
          isBashMode: width % 3 === 0,
        },
        borderColor,
        plainTheme,
      );
      assert.equal(top.includes("\n"), false, `topBorder newline leak at width ${width}`);
      assert.equal(top.replace(/\x1b\[0m/g, "").includes("\x1b"), false, `topBorder ANSI leak at width ${width}`);
      assert.ok(tuiVisibleWidth(top) <= width, `topBorder overflow at width ${width}: ${tuiVisibleWidth(top)}`);

      const bot = formatEditorBottomBorder(width, 2, true, borderColor, plainTheme);
      assert.equal(bot.includes("\n"), false, `botBorder newline leak at width ${width}`);
      assert.ok(tuiVisibleWidth(bot) <= width, `botBorder overflow at width ${width}: ${tuiVisibleWidth(bot)}`);

      const footer = formatFooterLine(
        {
          cwd: `D:/${evil}`,
          gitBranch: evil,
          terminalId: `t${evil}`,
          liveWorkers: 3,
          contextPercent: 88,
          contextTokens: 880000,
          contextWindow: 1000000,
          cacheHitPct: 95,
          tokPerSec: 42,
          totalCost: 9.99,
          modelId: evil,
          thinkingLevel: "high",
        },
        width,
        plainTheme,
      );
      assert.equal(footer.includes("\n"), false, `footer newline leak at width ${width}`);
      assert.equal(footer.includes("\r"), false, `footer CR leak at width ${width}`);
      assert.equal(footer.replace(/\x1b\[0m/g, "").includes("\x1b"), false, `footer ANSI leak at width ${width}`);
      assert.ok(tuiVisibleWidth(footer) <= width, `footer overflow at width ${width}: ${tuiVisibleWidth(footer)}`);
    }

    const toolLine = formatToolCallHeader(
      "bash",
      { command: `echo ${evil}` },
      { isRunning: true, isError: false, durationMs: undefined },
      parentCwd,
      plainTheme,
    );
    assert.equal(toolLine.includes("\n"), false);
    assert.equal(toolLine.includes("\r"), false);
    assert.equal(toolLine.includes("\x1b"), false);
  });

  // wrapToolRenderer contract preservation tests
  await test("wrapToolRenderer preserves edit Box, write preview, bash timer, and handles non-Text lastComponent", () => {
    const plainTheme = { fg: (_c, s) => s };
    const controller = new CockpitUiController({
      isSubagent: false,
      terminalId: "t1",
      isWorking: () => false,
      getPhase: () => "idle",
      getTokPerSec: () => null,
      getCacheHitPct: () => null,
      getActiveTool: () => null,
      getRoleId: () => null,
      isRoleWritable: () => false,
      getParentAddress: () => null,
      getActiveTier: () => null,
      getLiveWorkerCount: () => 0,
    });
    if (!controller.isEnabled()) {
      controller.handleToggleCommand("on", { mode: "rpc", ui: {} });
    }

    // edit: returns Box with children[0] = title Text, children[1] = diff preview
    const editTitle = new TuiText("old edit title", 0, 0);
    const editDiff = { render: () => ["-old", "+new"], invalidate() {} };
    const editBox = { children: [editTitle, editDiff], render: () => [editTitle.render()[0], ...editDiff.render()], invalidate() {} };
    const wrappedEdit = controller.wrapToolRenderer("edit", () => ({
      renderCall: () => editBox,
    }));
    const editRes = wrappedEdit.renderCall(
      { path: path.join(parentCwd, "foo.ts") },
      plainTheme,
      { cwd: parentCwd, isPartial: false, executionStarted: true, isError: false, durationMs: 10, state: {} },
    );
    assert.equal(editRes, editBox, "edit must return original Box instance");
    assert.equal(editBox.children[1], editDiff, "edit must preserve diff child");
    assert.ok(editTitle.render()[0].includes("◆ EDIT foo.ts"));

    // write: preserves lines[1..N] code preview while replacing line 0
    const writeState = {};
    let writeRenderCalls = 0;
    const writeInner = {
      render: () => ["write bar.ts", "const x = 1;", "export default x;"],
      invalidate() {},
    };
    const wrappedWrite = controller.wrapToolRenderer("write", () => ({
      renderCall: (_args, _theme, ctx) => {
        writeRenderCalls++;
        assert.equal(ctx.lastComponent, writeRenderCalls > 1 ? writeInner : undefined);
        return writeInner;
      },
    }));
    const writeRes1 = wrappedWrite.renderCall(
      { path: path.join(parentCwd, "bar.ts") },
      plainTheme,
      { cwd: parentCwd, isPartial: false, executionStarted: true, isError: false, durationMs: 5, state: writeState },
    );
    const lines = writeRes1.render(80);
    assert.equal(lines.length, 3);
    assert.ok(lines[0].includes("◆ WRITE bar.ts"));
    assert.equal(lines[1], "const x = 1;");
    assert.equal(lines[2], "export default x;");
    wrappedWrite.renderCall(
      { path: path.join(parentCwd, "bar.ts") },
      plainTheme,
      { cwd: parentCwd, isPartial: false, executionStarted: true, isError: false, durationMs: 5, state: writeState },
    );
    assert.equal(writeState.__baseWriteComp, writeInner);

    // bash: calls base.renderCall so elapsed timer state is started, and handles non-Text lastComponent safely
    const bashState = {};
    const wrappedBash = controller.wrapToolRenderer("bash", () => ({
      renderCall: (_args, _theme, ctx) => {
        ctx.state.startedAt = 123456;
        return { render: () => ["$ ls"], invalidate() {} }; // non-Text component (no setText)
      },
    }));
    const bashRes = wrappedBash.renderCall(
      { command: "ls" },
      plainTheme,
      {
        cwd: parentCwd,
        isPartial: true,
        executionStarted: true,
        isError: false,
        durationMs: undefined,
        state: bashState,
        lastComponent: { render: () => ["not a text"], invalidate() {} },
      },
    );
    assert.equal(bashState.startedAt, 123456, "bash must invoke base.renderCall to set startedAt");
    assert.ok(bashRes.render(80)[0].includes("◢ BASH ls"));

    // edit: renderResult rebuilding callComponent.children keeps EDIT // header,
    // and box.render re-applies header if async diff swaps children[0]
    const editState = {};
    const editBox2 = {
      children: [new TuiText("native edit header", 0, 0), { render: () => ["diff-1"], invalidate() {} }],
      render(w) {
        return [...this.children[0].render(w), ...this.children[1].render(w)];
      },
      invalidate() {},
    };
    const wrappedEdit2 = controller.wrapToolRenderer("edit", () => ({
      renderCall: (_args, _theme, ctx) => {
        ctx.state.callComponent = editBox2;
        return editBox2;
      },
      renderResult: (_result, _options, _theme, ctx) => {
        // Simulate edit.js rebuilding callComponent.children[0] with native text
        ctx.state.callComponent.children = [
          new TuiText("edit rebuilt-native.ts", 0, 0),
          { render: () => ["diff-final"], invalidate() {} },
        ];
        return new TuiText("ok", 0, 0);
      },
    }));
    const editArgs2 = { path: path.join(parentCwd, "rebuilt.ts") };
    const editRes2 = wrappedEdit2.renderCall(editArgs2, plainTheme, {
      cwd: parentCwd,
      isPartial: true,
      executionStarted: true,
      isError: false,
      durationMs: undefined,
      state: editState,
    });
    assert.ok(editRes2.render(80)[0].includes("◢ EDIT rebuilt.ts"));
    // Simulate async diff callback swapping children[0] directly before render
    editBox2.children[0] = new TuiText("async native header", 0, 0);
    assert.ok(editRes2.render(80)[0].includes("◢ EDIT rebuilt.ts"), "box.render guard must keep header");
    // Now renderResult rebuilds children[0]
    wrappedEdit2.renderResult(
      { content: [{ type: "text", text: "ok" }] },
      { isPartial: false, expanded: false },
      plainTheme,
      { args: editArgs2, cwd: parentCwd, isError: false, durationMs: 42, state: editState },
    );
    const editAfterResult = editBox2.render(80);
    assert.ok(editAfterResult[0].includes("◆ EDIT rebuilt.ts"), "renderResult must keep blade EDIT header");
    assert.ok(editAfterResult[0].includes("42ms"));
    assert.equal(editAfterResult[1], "diff-final");

    // write: ultra-long path + narrow width (36) must not leave wrapped path fragments
    const longRelPath = "very/deeply/nested/directory/structure/for/testing/extremely-long-filename-component.ts";
    const longWriteText = new TuiText(
      `write ${longRelPath}\n\nconst alpha = 1;\nconst beta = 2;\nexport { alpha, beta };`,
      0,
      0,
    );
    const wrappedWriteLong = controller.wrapToolRenderer("write", () => ({
      renderCall: () => longWriteText,
    }));
    const writeLongComp = wrappedWriteLong.renderCall(
      { path: path.join(parentCwd, longRelPath) },
      plainTheme,
      { cwd: parentCwd, isPartial: false, executionStarted: true, isError: false, durationMs: 12, state: {} },
    );
    const narrowLines = writeLongComp.render(36);
    assert.ok(narrowLines[0].includes("WRITE "), "first line should be blade header");
    assert.equal(narrowLines[1].trim(), "", "blank separator line should follow header directly");
    assert.equal(narrowLines[2].trim(), "const alpha = 1;");
    assert.equal(narrowLines[3].trim(), "const beta = 2;");
    assert.equal(narrowLines[4].trim(), "export { alpha, beta };");
    assert.equal(
      narrowLines.slice(1).some((l) => l.includes("deeply") || l.includes("filename-component")),
      false,
      "no wrapped path fragments should remain in lines[1..]",
    );
  });

  // Column-2 vertical rail alignment tests
  await test("cockpit-ui aligns top rail, editor paddingX, bottom rail, and footer at column 2 (width 80)", () => {
    const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
    const ansiTheme = { fg: (_color, text) => `\x1b[33m${text}\x1b[0m` };
    const borderColor = (s) => `\x1b[90m${s}\x1b[0m`;
    const width = 80;

    const topMain = stripAnsi(
      formatEditorTopBorder(
        width,
        0,
        {
          isSubagent: false,
          terminalId: "t3x",
          thinkingLevel: "high",
          activeTier: "plan",
          isBashMode: false,
        },
        borderColor,
        ansiTheme,
      ),
    );
    assert.equal(tuiVisibleWidth(topMain), width);
    assert.equal(topMain.indexOf("t3x"), 2, `topMain coordinate should be at column 2, got: ${JSON.stringify(topMain)}`);
    assert.ok(topMain.endsWith(" ─"), `topMain should end with ' ─', got: ${JSON.stringify(topMain)}`);

    const topSub = stripAnsi(
      formatEditorTopBorder(
        width,
        0,
        {
          isSubagent: true,
          terminalId: "t9a",
          roleId: "implementer",
          writable: true,
          thinkingLevel: "medium",
          isBashMode: false,
        },
        borderColor,
        ansiTheme,
      ),
    );
    assert.equal(tuiVisibleWidth(topSub), width);
    assert.equal(topSub.indexOf("[IMPLEMENTER]"), 2, `topSub role tag should be at column 2, got: ${JSON.stringify(topSub)}`);

    const botIdle = stripAnsi(formatEditorBottomBorder(width, 0, false, borderColor, ansiTheme));
    assert.equal(tuiVisibleWidth(botIdle), width);
    assert.ok(!botIdle.includes("/hud"), `botIdle should not duplicate /hud: ${JSON.stringify(botIdle)}`);
    assert.equal(botIdle, "─".repeat(width), `botIdle should be a clean horizontal rule: ${JSON.stringify(botIdle)}`);
    assert.ok(!botIdle.includes("READY"));
    assert.ok(!botIdle.includes("TRANSMIT"));

    const botWorking = stripAnsi(formatEditorBottomBorder(width, 0, true, borderColor, ansiTheme));
    assert.equal(tuiVisibleWidth(botWorking), width);
    assert.equal(botWorking.indexOf("▍"), 2, `botWorking ▍ should be at column 2, got: ${JSON.stringify(botWorking)}`);
    assert.ok(botWorking.includes("▍ EXEC"), `botWorking should show ▍ EXEC, got: ${JSON.stringify(botWorking)}`);
    assert.ok(botWorking.endsWith("ESC ─"), `botWorking right keycap mismatch: ${JSON.stringify(botWorking)}`);

    const footer = stripAnsi(
      formatFooterLine(
        {
          cwd: "D:/UnityProjects/AdventureRPG",
          gitBranch: "main",
          terminalId: "t3x",
          liveWorkers: 0,
          contextPercent: 25,
          contextTokens: 250000,
          contextWindow: 1000000,
          cacheHitPct: 90,
          tokPerSec: 45,
          totalCost: 1.23,
          modelId: "gemini-helium",
          thinkingLevel: "high",
          isWorking: true,
        },
        width,
        ansiTheme,
      ),
    );
    assert.equal(tuiVisibleWidth(footer), width);
    assert.equal(footer.indexOf("AdventureRPG"), 2, `footer folder should be at column 2, got: ${JSON.stringify(footer)}`);
    assert.ok(footer.endsWith("/hud  "), `footer should end with '/hud  ', got: ${JSON.stringify(footer)}`);
    assert.ok(!footer.includes("● "), `footer should hide live worker indicator when 0, got: ${JSON.stringify(footer)}`);
    assert.ok(!footer.includes("[⚡"), `footer should not use inverted [⚡ badge, got: ${JSON.stringify(footer)}`);
    assert.ok(!footer.includes("CH "), `footer should omit CH label, got: ${JSON.stringify(footer)}`);
    assert.ok(!footer.includes("HIGH"), `footer should omit duplicate thinking level, got: ${JSON.stringify(footer)}`);
    assert.ok(footer.includes("CTX 25%"), `footer should show labeled CTX 25%, got: ${JSON.stringify(footer)}`);
    assert.ok(footer.includes("HIT 90%"), `footer should show labeled HIT 90%, got: ${JSON.stringify(footer)}`);
    assert.ok(footer.includes("45 t/s"), `footer should show live speed when working, got: ${JSON.stringify(footer)}`);

    const footerWide = stripAnsi(
      formatFooterLine(
        {
          cwd: "D:/UnityProjects/AdventureRPG",
          gitBranch: "main",
          terminalId: "t3x",
          liveWorkers: 1,
          queuedWorkers: 1,
          contextPercent: 25,
          contextTokens: 250000,
          contextWindow: 1000000,
          cacheHitPct: 90,
          tokPerSec: 45,
          totalCost: 1.23,
          modelId: "gemini-helium",
          thinkingLevel: "high",
          isWorking: false,
        },
        140,
        ansiTheme,
      ),
    );
    assert.ok(footerWide.includes("● 1L·1Q"), `footerWide should show ● 1L·1Q when live+queued workers > 0, got: ${JSON.stringify(footerWide)}`);
    assert.ok(!footerWide.includes("[⚡"), `footerWide must not use solid [⚡ plate, got: ${JSON.stringify(footerWide)}`);
    assert.ok(footerWide.includes("$1.23 · /hud"), `footerWide right side should show cost · /hud, got: ${JSON.stringify(footerWide)}`);
    assert.ok(!footerWide.includes("gemini-helium"), `footerWide should omit duplicate modelId, got: ${JSON.stringify(footerWide)}`);
    assert.ok(!footerWide.includes("45 t/s"), `footerWide should hide live speed when idle, got: ${JSON.stringify(footerWide)}`);

    const footerQueuedOnly = stripAnsi(
      formatFooterLine(
        {
          cwd: "D:/UnityProjects/AdventureRPG",
          gitBranch: "main",
          terminalId: "t3x",
          liveWorkers: 0,
          queuedWorkers: 1,
          contextPercent: 25,
          contextTokens: 250000,
          contextWindow: 1000000,
          cacheHitPct: 90,
          tokPerSec: null,
          totalCost: 1.23,
          modelId: "gemini-helium",
          thinkingLevel: "high",
          isWorking: false,
        },
        140,
        ansiTheme,
      ),
    );
    assert.ok(footerQueuedOnly.includes("◌ 1Q"), `footerQueuedOnly should show ◌ 1Q, got: ${JSON.stringify(footerQueuedOnly)}`);

    // Middle fill of formatEditorTopBorder must use calm theme border color, not highlighted borderColor
    const taggedTheme = {
      fg: (color, text) => (color === "border" ? `\x1b[38;5;240m${text}\x1b[0m` : text),
      bold: (text) => text,
    };
    const taggedBorderColor = (s) => `\x1b[38;5;208m${s}\x1b[0m`;
    const topColored = formatEditorTopBorder(
      80,
      0,
      {
        isSubagent: false,
        terminalId: "t3x",
        thinkingLevel: "high",
        activeTier: "deep",
        isBashMode: false,
      },
      taggedBorderColor,
      taggedTheme,
    );
    assert.ok(
      topColored.startsWith("\x1b[38;5;208m─ \x1b[0m"),
      `topColored should keep left anchor in borderColor: ${JSON.stringify(topColored)}`,
    );
    assert.ok(
      topColored.endsWith("\x1b[38;5;208m ─\x1b[0m"),
      `topColored should keep right anchor in borderColor: ${JSON.stringify(topColored)}`,
    );
    assert.ok(
      /\x1b\[38;5;240m─+\x1b\[0m/.test(topColored),
      `topColored middle fill should use calm theme 'border' color without dots: ${JSON.stringify(topColored)}`,
    );

    // Footer omits 0% cache and omits $0.00 when totalCost is 0
    const footerZero = stripAnsi(
      formatFooterLine(
        {
          cwd: "D:/UnityProjects/AdventureRPG",
          gitBranch: "main",
          terminalId: "t3x",
          liveWorkers: 0,
          contextPercent: 25,
          contextTokens: 250000,
          contextWindow: 1000000,
          cacheHitPct: 0,
          tokPerSec: 45,
          totalCost: 0,
          modelId: "gemini-helium",
          thinkingLevel: "high",
        },
        width,
        ansiTheme,
      ),
    );
    assert.ok(!footerZero.includes("CH 0%"), `footerZero should omit CH 0%, got: ${JSON.stringify(footerZero)}`);
    assert.ok(!footerZero.includes("$0.00"), `footerZero should omit $0.00, got: ${JSON.stringify(footerZero)}`);
    assert.ok(!footerZero.includes("HIGH"), `footerZero should omit duplicate HIGH, got: ${JSON.stringify(footerZero)}`);

    // CockpitEditor default paddingX === 2 renders empty text line with 2-col left padding
    const stubTui = { requestRender() {}, terminal: { rows: 40, columns: width } };
    const stubEditorTheme = {
      borderColor: (s) => s,
      selectList: {
        selectedPrefix: (s) => s,
        selectedText: (s) => s,
        description: (s) => s,
        scrollInfo: (s) => s,
        noMatch: (s) => s,
      },
    };
    const stubKb = { matches: () => false };
    const editor = new CockpitEditor(stubTui, stubEditorTheme, stubKb, {
      getBorderInput: () => ({
        isSubagent: false,
        terminalId: "t3x",
        thinkingLevel: "high",
        isBashMode: false,
      }),
      isWorking: () => false,
      getUiTheme: () => ansiTheme,
    });
    if (typeof editor.render === "function") {
      const rendered = editor.render(width).map(stripAnsi);
      assert.ok(rendered.length >= 3, `expected >= 3 rendered editor lines, got ${rendered.length}`);
      assert.equal(rendered[0].indexOf("t3x"), 2, `editor top border coordinate should be at column 2`);
      assert.ok(rendered[1].startsWith("  "), `editor empty input line should start with 2 spaces, got: ${JSON.stringify(rendered[1])}`);
      assert.ok(!rendered[rendered.length - 1].includes("/hud"), `editor idle bottom border should not duplicate /hud`);
      assert.equal(rendered[rendered.length - 1], "─".repeat(width), `editor idle bottom border should be a clean horizontal rule`);
    }
  });

  // CockpitUiController restore() safety & non-TUI zero calls
  await test("CockpitUiController restore() preserves third-party editor and non-TUI makes zero UI calls", () => {
    const telemetry = {
      isSubagent: false,
      terminalId: "t1",
      isWorking: () => false,
      getPhase: () => "idle",
      getTokPerSec: () => null,
      getCacheHitPct: () => null,
      getActiveTool: () => null,
      getRoleId: () => null,
      isRoleWritable: () => false,
      getParentAddress: () => null,
      getActiveTier: () => null,
      getLiveWorkerCount: () => 0,
    };
    const controller = new CockpitUiController(telemetry);

    // Non-TUI mode must do zero UI calls
    let uiCalls = 0;
    const rpcCtx = {
      mode: "rpc",
      ui: new Proxy({}, { get: () => () => { uiCalls++; } }),
    };
    controller.apply(rpcCtx);
    controller.restore(rpcCtx);
    controller.syncWorkingState(rpcCtx, true);
    assert.equal(uiCalls, 0);

    // Restore when ourEditorFactory was never mounted must NOT clear third-party editor
    const thirdPartyEditor = () => ({});
    let currentEditor = thirdPartyEditor;
    let setEditorCalls = 0;
    const tuiCtx = {
      mode: "tui",
      cwd: parentCwd,
      model: { id: "m" },
      thinkingLevel: "off",
      isIdle: () => true,
      sessionManager: { getBranch: () => [] },
      getContextUsage: () => null,
      ui: {
        theme: { fg: (_c, s) => s },
        setHeader() {},
        setFooter() {},
        getEditorComponent: () => currentEditor,
        setEditorComponent: (f) => { setEditorCalls++; currentEditor = f; },
        setWorkingIndicator() {},
        setWorkingMessage() {},
        setHiddenThinkingLabel() {},
        notify() {},
      },
    };
    controller.restore(tuiCtx);
    assert.equal(setEditorCalls, 0);
    assert.equal(currentEditor, thirdPartyEditor);
  });

  await test("HerdrBridge dispose removes sequenced tmp files and unregisters exit hook, and cleanupStaleTelemetryFiles preserves live PIDs", () => {
    const exitBefore = process.listenerCount("exit");
    const termId = "t-exit-clean";
    const bridge = new HerdrBridge({
      terminalId: termId,
      isSubagent: false,
      buildSnapshot: () => ({
        version: 1,
        terminalId: termId,
        pid: process.pid,
        isSubagent: false,
        role: null,
        parentAddress: null,
        cwd: parentCwd,
        sessionId: "s-clean",
        sessionName: null,
        oscStatus: true,
        updatedAt: Date.now(),
        status: "idle",
        model: null,
        context: { tokens: 0, contextWindow: 1000, percent: 0, estimated: false, cost: null },
        turns: 0,
        tierBar: { items: [], isCustomModel: false },
        configuredRoles: [],
        workers: [],
        touched: { currentTurn: 0, totals: { files: 0, added: 0, removed: 0 }, files: [] },
      }),
    });
    assert.equal(process.listenerCount("exit"), exitBefore + 1);
    bridge.publishNow();
    assert.equal(fs.existsSync(bridge.statePath), true);

    const leakedTmp = `${bridge.statePath}.${process.pid}.7.tmp`;
    fs.writeFileSync(leakedTmp, "partial", "utf8");

    bridge.dispose();
    assert.equal(process.listenerCount("exit"), exitBefore);
    assert.equal(fs.existsSync(bridge.statePath), false);
    assert.equal(fs.existsSync(leakedTmp), false);

    // cleanupStaleTelemetryFiles removes exited tombstones while preserving >24h live-PID files
    const telDir = getTelemetryDir();
    const tombstonePath = path.join(telDir, "t-tombstone.json");
    const liveLongPath = path.join(telDir, "t-live-long.json");
    fs.writeFileSync(tombstonePath, '{"version":1,"exited":true}', "utf8");
    fs.writeFileSync(liveLongPath, JSON.stringify({ version: 1, pid: process.pid }), "utf8");
    const oldTime = new Date(Date.now() - 30 * 60 * 60 * 1000);
    fs.utimesSync(tombstonePath, oldTime, oldTime);
    fs.utimesSync(liveLongPath, oldTime, oldTime);

    cleanupStaleTelemetryFiles(telDir, "t-other");
    assert.equal(fs.existsSync(tombstonePath), false);
    assert.equal(fs.existsSync(liveLongPath), true);
    fs.unlinkSync(liveLongPath);
  });

  await test("parseBridgeCommand validates run_slash, dispatch_role, and quote_to_main", () => {
    // run_slash
    assert.deepEqual(
      parseBridgeCommand(
        JSON.stringify({ id: "r1", type: "run_slash", command: "verify", args: "  --fast\x00\x07  " }),
      ),
      { id: "r1", type: "run_slash", command: "verify", mode: "send", args: "--fast" },
    );
    assert.deepEqual(
      parseBridgeCommand(
        JSON.stringify({ id: "r2", type: "run_slash", command: "doccheck", mode: "draft" }),
      ),
      { id: "r2", type: "run_slash", command: "doccheck", mode: "draft" },
    );
    assert.equal(
      parseBridgeCommand(JSON.stringify({ id: "r3", type: "run_slash", command: "../bad" })),
      null,
    );
    const longArgs = parseBridgeCommand(
      JSON.stringify({ id: "r4", type: "run_slash", command: "cmd:sub", args: "x".repeat(2500) }),
    );
    assert.equal(longArgs.args.length, 2000);

    // dispatch_role
    assert.deepEqual(
      parseBridgeCommand(
        JSON.stringify({ id: "d1", type: "dispatch_role", roleId: "implementer", task: "  fix bug  " }),
      ),
      { id: "d1", type: "dispatch_role", roleId: "implementer", task: "fix bug", mode: "send", waitMode: "sync" },
    );
    assert.equal(
      parseBridgeCommand(JSON.stringify({ id: "d2", type: "dispatch_role", roleId: "bad role", task: "x" })),
      null,
    );
    assert.equal(
      parseBridgeCommand(JSON.stringify({ id: "d3", type: "dispatch_role", roleId: "scout", task: "   " })),
      null,
    );
    const longTask = parseBridgeCommand(
      JSON.stringify({ id: "d4", type: "dispatch_role", roleId: "scout", task: "t".repeat(9000), mode: "draft" }),
    );
    assert.equal(longTask.task.length, 8000);
    assert.equal(longTask.mode, "draft");

    // quote_to_main
    assert.deepEqual(
      parseBridgeCommand(
        JSON.stringify({ id: "q1", type: "quote_to_main", text: "  report body  ", sourceLabel: "SCOUT\nT2" }),
      ),
      { id: "q1", type: "quote_to_main", text: "report body", sourceLabel: "SCOUTT2" },
    );
    assert.equal(
      parseBridgeCommand(JSON.stringify({ id: "q2", type: "quote_to_main", text: "   " })),
      null,
    );
    const longQuote = parseBridgeCommand(
      JSON.stringify({ id: "q3", type: "quote_to_main", text: "q".repeat(35000), sourceLabel: "L".repeat(200) }),
    );
    assert.equal(longQuote.text.length, 32000);
    assert.equal(longQuote.sourceLabel.length, 120);
  });

  await test("discoverPromptShortcuts scans global/project prompts, respects trusted flag, and sorts", () => {
    const fakeHome = path.join(tmpRoot, "prompt-home");
    const globalDir = path.join(fakeHome, ".pi", "agent", "prompts");
    const projCwd = path.join(tmpRoot, "prompt-proj");
    const projDir = path.join(projCwd, ".pi", "prompts");
    fs.mkdirSync(globalDir, { recursive: true });
    fs.mkdirSync(projDir, { recursive: true });

    fs.writeFileSync(
      path.join(globalDir, "zeta.md"),
      "---\ndescription: Global zeta\nargumentHint: \"<target>\"\n---\nbody",
      "utf8",
    );
    fs.writeFileSync(
      path.join(globalDir, "shared.md"),
      "---\ndescription: Global shared\n---\nbody",
      "utf8",
    );
    fs.writeFileSync(path.join(globalDir, "bad name!.md"), "---\ndescription: invalid\n---", "utf8");

    fs.writeFileSync(
      path.join(projDir, "shared.md"),
      "---\ndescription: \"Project shared\"\nargument-hint: \"[scope]\"\n---\nbody",
      "utf8",
    );
    fs.writeFileSync(
      path.join(projDir, "alpha.md"),
      "---\ndescription: Project alpha\n---\nbody",
      "utf8",
    );

    const untrusted = discoverPromptShortcuts(projCwd, false, fakeHome);
    assert.deepEqual(
      untrusted.map((x) => `${x.scope}:${x.name}`),
      ["global:shared", "global:zeta"],
    );

    const trusted = discoverPromptShortcuts(projCwd, true, fakeHome);
    assert.deepEqual(
      trusted.map((x) => `${x.scope}:${x.name}`),
      ["project:alpha", "project:shared", "global:zeta"],
    );
    const sharedItem = trusted.find((x) => x.name === "shared");
    assert.equal(sharedItem.description, "Project shared");
    assert.equal(sharedItem.argumentHint, "[scope]");
    const zetaItem = trusted.find((x) => x.name === "zeta");
    assert.equal(zetaItem.argumentHint, "<target>");
  });

  await test("CostLedgerStore upserts idempotently, preserves earliest startedAt, and caps at 400 entries", () => {
    const ledgerDir = path.join(tmpRoot, "ledger-test");
    const store = new CostLedgerStore(ledgerDir, 1000);

    // Zero usage does not create file
    assert.equal(
      store.upsert({
        sessionId: "empty",
        terminalId: "t1",
        isSubagent: false,
        parentAddress: null,
        role: null,
        cwd: parentCwd,
        sessionName: null,
        provider: "p",
        modelId: "m",
        tierId: null,
        turns: 0,
        tokens: 0,
        cost: 0,
        cacheHitPct: null,
        now: 1000,
      }),
      false,
    );
    assert.equal(fs.existsSync(store.filePath), false);

    // First valid write
    assert.equal(
      store.upsert({
        sessionId: "s1",
        terminalId: "t1",
        isSubagent: false,
        parentAddress: null,
        role: null,
        cwd: parentCwd,
        sessionName: "Main Run",
        provider: "google-vertex",
        modelId: "gemini-helium",
        tierId: "plan",
        turns: 2,
        tokens: 5000,
        cost: 0.12,
        cacheHitPct: 88,
        now: 2000,
        bootStartedAt: 1000,
      }),
      true,
    );

    // Identical signature skips disk write
    assert.equal(
      store.upsert({
        sessionId: "s1",
        terminalId: "t1",
        isSubagent: false,
        parentAddress: null,
        role: null,
        cwd: parentCwd,
        sessionName: "Main Run",
        provider: "google-vertex",
        modelId: "gemini-helium",
        tierId: "plan",
        turns: 2,
        tokens: 5000,
        cost: 0.12,
        cacheHitPct: 88,
        now: 3000,
        bootStartedAt: 2500,
      }),
      false,
    );

    // Updated cost keeps earliest startedAt
    assert.equal(
      store.upsert({
        sessionId: "s1",
        terminalId: "t1",
        isSubagent: false,
        parentAddress: null,
        role: null,
        cwd: parentCwd,
        sessionName: "Main Run",
        provider: "google-vertex",
        modelId: "gemini-helium",
        tierId: "plan",
        turns: 3,
        tokens: 8000,
        cost: 0.25,
        cacheHitPct: 91,
        now: 4000,
        bootStartedAt: 3500,
      }),
      true,
    );
    const doc1 = store.readDocument();
    assert.equal(doc1.entries.length, 1);
    assert.equal(doc1.entries[0].startedAt, 1000);
    assert.equal(doc1.entries[0].updatedAt, 4000);
    assert.equal(doc1.entries[0].cost, 0.25);

    // Cap at MAX_COST_LEDGER_ENTRIES (400)
    for (let i = 0; i < MAX_COST_LEDGER_ENTRIES + 15; i++) {
      store.upsert({
        sessionId: `cap-${i}`,
        terminalId: "t9",
        isSubagent: false,
        parentAddress: null,
        role: null,
        cwd: parentCwd,
        sessionName: null,
        provider: "p",
        modelId: "m",
        tierId: null,
        turns: 1,
        tokens: 100,
        cost: 0.01,
        cacheHitPct: null,
        now: 10_000 + i,
      });
    }
    const docCap = store.readDocument();
    assert.equal(docCap.entries.length, MAX_COST_LEDGER_ENTRIES);
    assert.equal(docCap.entries[0].sessionId, `cap-${MAX_COST_LEDGER_ENTRIES + 14}`);
  });

  await test("cleanupStaleTelemetryFiles preserves cost-ledger.json and cost-ledger.lock", () => {
    const cleanDir = path.join(tmpRoot, "cleanup-ledger-keep");
    fs.mkdirSync(cleanDir, { recursive: true });
    const ledgerPath = path.join(cleanDir, "cost-ledger.json");
    const lockPath = path.join(cleanDir, "cost-ledger.lock");
    const deadPath = path.join(cleanDir, "dead999.json");
    fs.writeFileSync(ledgerPath, JSON.stringify({ version: 1, updatedAt: 1, entries: [] }), "utf8");
    fs.writeFileSync(lockPath, "99999:1", "utf8");
    fs.writeFileSync(deadPath, JSON.stringify({ version: 1, pid: 999999, exited: true }), "utf8");
    const oldTime = new Date(Date.now() - 48 * 60 * 60 * 1000);
    fs.utimesSync(ledgerPath, oldTime, oldTime);
    fs.utimesSync(lockPath, oldTime, oldTime);
    fs.utimesSync(deadPath, oldTime, oldTime);

    cleanupStaleTelemetryFiles(cleanDir, "keepme");
    assert.equal(fs.existsSync(ledgerPath), true, "cost-ledger.json must not be deleted");
    assert.equal(fs.existsSync(lockPath), true, "cost-ledger.lock must not be deleted");
    assert.equal(fs.existsSync(deadPath), false, "dead telemetry json should be cleaned");
  });

  await test("CostLedgerStore does not overwrite corrupt ledger JSON on upsert", () => {
    const corruptDir = path.join(tmpRoot, "ledger-corrupt");
    fs.mkdirSync(corruptDir, { recursive: true });
    const ledgerPath = path.join(corruptDir, "cost-ledger.json");
    const corruptContent = "{not valid json";
    fs.writeFileSync(ledgerPath, corruptContent, "utf8");

    const store = new CostLedgerStore(corruptDir, 1000);
    assert.equal(store.readDocument(), null);
    assert.equal(
      store.upsert({
        sessionId: "s-new",
        terminalId: "t1",
        isSubagent: false,
        parentAddress: null,
        role: null,
        cwd: parentCwd,
        sessionName: "New Run",
        provider: "p",
        modelId: "m",
        tierId: "fast",
        turns: 1,
        tokens: 500,
        cost: 0.05,
        cacheHitPct: 50,
        now: 2000,
      }),
      false,
    );
    assert.equal(fs.readFileSync(ledgerPath, "utf8"), corruptContent);
  });

  await test("parseBridgeCommand strips ANSI and control chars from quote_to_main", () => {
    const cmd = parseBridgeCommand(
      JSON.stringify({
        id: "q1",
        type: "quote_to_main",
        text: "\x1b[32mhello\x1b[0m\x07\n\tworld",
        sourceLabel: "impl\x07",
      }),
    );
    assert.equal(cmd?.type, "quote_to_main");
    assert.equal(cmd?.text, "hello\n\tworld");
    assert.equal(cmd?.sourceLabel, "impl");
  });

  await test("HarnessStore captures and persists worker title across dispatch lifecycle and branch restore", () => {
    const store = new HarnessStore();
    store.onDispatchStart(
      "call-title-1",
      { role: "scout", task: "audit CL 71252 in detail", title: "CL71252审计" },
      parentCwd,
      false,
    );
    assert.equal(store.snapshot()[0]?.title, "CL71252审计");

    const updated = store.onDispatchUpdate("call-title-1", {
      details: {
        phase: "wait-done",
        terminals: [{ role: "scout", terminal: "scout-2", address: "t77", title: "CL71252复核" }],
      },
    });
    assert.equal(updated, true);
    assert.equal(store.snapshot()[0]?.termName, "scout-2");
    assert.equal(store.snapshot()[0]?.title, "CL71252复核");

    store.onDispatchEnd(
      "call-title-1",
      {
        details: {
          status: "completed",
          role: "scout",
          terminal: "scout-2",
          address: "t77",
          title: "CL71252终审",
          waitResult: { message: "done" },
        },
      },
      false,
      1200,
      parentCwd,
      false,
    );
    const persisted = store.consumePersistPayload();
    assert.ok(persisted && persisted.length === 1);
    assert.equal(persisted[0].title, "CL71252终审");

    const restored = new HarnessStore();
    restored.restoreFromBranch(
      [{ type: "custom", customType: "slate-dock-harness", data: { workers: persisted } }],
      parentCwd,
      false,
    );
    assert.equal(restored.snapshot()[0]?.title, "CL71252终审");
  });

  // Phase 1 tests: abort_turn, steer_turn, upgraded dispatch_role
  await test("parseBridgeCommand validates abort_turn, steer_turn, and upgraded dispatch_role", () => {
    // abort_turn
    assert.deepEqual(
      parseBridgeCommand(JSON.stringify({ id: "a1", type: "abort_turn" })),
      { id: "a1", type: "abort_turn" },
    );
    assert.equal(parseBridgeCommand(JSON.stringify({ id: "   ", type: "abort_turn" })), null);

    // steer_turn
    assert.deepEqual(
      parseBridgeCommand(JSON.stringify({ id: "s1", type: "steer_turn", text: "  check edge case\x00  " })),
      { id: "s1", type: "steer_turn", text: "check edge case", deliverAs: "steer" },
    );
    assert.deepEqual(
      parseBridgeCommand(JSON.stringify({ id: "s2", type: "steer_turn", text: "next step", deliverAs: "followUp" })),
      { id: "s2", type: "steer_turn", text: "next step", deliverAs: "followUp" },
    );
    assert.equal(parseBridgeCommand(JSON.stringify({ id: "s3", type: "steer_turn", text: "   " })), null);
    assert.equal(parseBridgeCommand(JSON.stringify({ id: "s4", type: "steer_turn", text: 123 })), null);
    const longSteer = parseBridgeCommand(
      JSON.stringify({ id: "s5", type: "steer_turn", text: "a".repeat(9000) }),
    );
    assert.equal(longSteer?.text.length, 8000);

    // dispatch_role with waitMode + contextFiles
    const manyFiles = Array.from({ length: 15 }, (_, i) => `  src/f${i}.ts  `);
    manyFiles.splice(2, 0, "", "   ", 42, null);
    const upgraded = parseBridgeCommand(
      JSON.stringify({
        id: "d5",
        type: "dispatch_role",
        roleId: "reviewer",
        task: "review patch",
        mode: "draft",
        waitMode: "async",
        contextFiles: manyFiles,
      }),
    );
    assert.equal(upgraded?.waitMode, "async");
    assert.equal(upgraded?.mode, "draft");
    assert.equal(upgraded?.contextFiles?.length, 12);
    assert.equal(upgraded?.contextFiles?.[0], "src/f0.ts");
    assert.equal(upgraded?.contextFiles?.[11], "src/f11.ts");

    // invalid waitMode falls back to sync; empty contextFiles omitted
    const fallbackDispatch = parseBridgeCommand(
      JSON.stringify({
        id: "d6",
        type: "dispatch_role",
        roleId: "scout",
        task: "inspect",
        waitMode: "weird",
        contextFiles: ["", "   "],
      }),
    );
    assert.equal(fallbackDispatch?.waitMode, "sync");
    assert.equal(Object.prototype.hasOwnProperty.call(fallbackDispatch, "contextFiles"), false);
  });

  // Phase 1 tests: snapshot preserves extended cockpit fields & Subagent command inbox
  await test("HerdrBridge preserves Subagent cockpit/lastCmdAck and starts subagent command inbox", async () => {
    const extendedCockpit = {
      phase: "blocked",
      phaseStartedAt: 100,
      turnStartedAt: 50,
      tokPerSec: 42.5,
      tokPerSecLive: false,
      ttftMs: 220,
      cacheHitPct: 80,
      sessionCacheHitPct: 75,
      toolCalls: 3,
      toolErrors: 1,
      activeTool: { name: "ask_user", target: "Confirm?", startedAt: 100 },
      activeTools: [
        { name: "read", target: "a.ts", startedAt: 80 },
        { name: "ask_user", target: "Confirm?", startedAt: 100 },
      ],
      phaseHistory: [
        { phase: "thinking", startedAt: 50, endedAt: 80 },
        { phase: "tool", startedAt: 80, endedAt: 100, toolName: "read" },
        { phase: "blocked", startedAt: 100, endedAt: null, toolName: "ask_user" },
      ],
      compaction: {
        active: true,
        lastCompactedAt: 20,
        tokensBefore: 120000,
        reason: "threshold",
      },
      pendingAsk: {
        title: "Confirm?",
        prompt: "Proceed with refactor?",
        questionCount: 1,
        options: ["★ Yes", "No"],
        startedAt: 100,
      },
      speedHistory: [40, 42.5],
    };
    const ack = {
      id: "cmd-99",
      type: "steer_turn",
      status: "queued",
      message: "Queued after current turn",
      at: 123,
    };
    const received = [];
    const subBridge = new HerdrBridge({
      terminalId: "t_sub_phase1",
      isSubagent: true,
      onCommand: (cmd) => {
        received.push(cmd);
      },
      buildSnapshot: () => ({
        version: 1,
        terminalId: "t_sub_phase1",
        pid: process.pid,
        isSubagent: true,
        role: { roleId: "implementer", writable: true, tierId: "mid", parentAddress: "t_main" },
        parentAddress: "t_main",
        cwd: parentCwd,
        sessionId: "sess-sub-1",
        updatedAt: Date.now(),
        status: "working",
        model: { provider: "p", id: "m", thinking: "high" },
        context: { tokens: 1000, contextWindow: 10000, percent: 10, estimated: false, cost: 0.02 },
        turns: 1,
        cockpit: extendedCockpit,
        lastCmdAck: ack,
        touched: {
          totals: { files: 1, added: 2, removed: 0 },
          files: [
            {
              key: "src/s.ts",
              relPath: "src/s.ts",
              absPath: path.join(parentCwd, "src/s.ts"),
              basename: "s.ts",
              mark: "M",
              added: 2,
              removed: 0,
              editCount: 1,
              lastTurn: 1,
              updatedAt: 10,
              seq: 1,
              netPatch: "+a\n+b",
              latestPatch: "+a\n+b",
            },
          ],
        },
      }),
    });

    try {
      subBridge.publishNow();
      const parsed = JSON.parse(fs.readFileSync(subBridge.statePath, "utf8"));
      assert.deepEqual(parsed.cockpit, extendedCockpit);
      assert.deepEqual(parsed.lastCmdAck, ack);
      assert.equal(parsed.touched.files[0].hasPatch, true);
      assert.equal(parsed.touched.files[0].netPatch, "");

      // Subagent command inbox must receive commands
      fs.writeFileSync(
        subBridge.cmdPath,
        JSON.stringify({ id: "sub-abort-1", type: "abort_turn" }),
        "utf8",
      );
      await new Promise((r) => setTimeout(r, 1700));
      assert.equal(received.length, 1);
      assert.deepEqual(received[0], { id: "sub-abort-1", type: "abort_turn" });
    } finally {
      subBridge.dispose();
    }
  });

  // Phase 1 tests: cockpit-ui new tool names & worktree .git branch fallback
  await test("cockpit-ui supports new tool headers and worktree .git file branch fallback", () => {
    const plainTheme = { fg: (_c, s) => s };
    for (const tool of ["grep", "find", "ls", "ask_user", "herdr_report", "web_search", "fetch_content"]) {
      assert.equal(COCKPIT_TOOL_NAMES.has(tool), true, `COCKPIT_TOOL_NAMES missing ${tool}`);
    }

    assert.deepEqual(
      summarizeToolTarget("grep", { pattern: "fooBar", path: path.join(parentCwd, "src") }, parentCwd),
      { label: "GREP", detail: "fooBar (src)" },
    );
    assert.deepEqual(
      summarizeToolTarget("find", { pattern: "*.ts", path: path.join(parentCwd, "ext") }, parentCwd),
      { label: "FIND", detail: "*.ts (ext)" },
    );
    assert.deepEqual(
      summarizeToolTarget("ls", { path: path.join(parentCwd, "dir") }, parentCwd),
      { label: "LS", detail: "dir" },
    );
    assert.equal(
      summarizeToolTarget("ask_user", { title: "Pick mode" }, parentCwd).detail,
      "Pick mode",
    );
    assert.equal(
      summarizeToolTarget("ask_user", { questions: [{ prompt: "Which branch?" }] }, parentCwd).detail,
      "Which branch?",
    );
    assert.deepEqual(
      summarizeToolTarget("herdr_report", { status: "done", summary: "All green" }, parentCwd),
      { label: "REPORT", detail: "[DONE] All green" },
    );
    assert.deepEqual(
      summarizeToolTarget("web_search", { queries: ["pi deck", "herdr"] }, parentCwd),
      { label: "SEARCH", detail: "pi deck (+1)" },
    );
    assert.deepEqual(
      summarizeToolTarget("fetch_content", { url: "https://example.com/a" }, parentCwd),
      { label: "FETCH", detail: "https://example.com/a" },
    );

    assert.ok(
      formatToolCallHeader(
        "grep",
        { pattern: "needle" },
        { isRunning: false, isError: false, durationMs: 15 },
        parentCwd,
        plainTheme,
      ).includes("▍ ◎ GREP needle · 15ms"),
    );

    // Worktree .git file with relative and absolute gitdir pointers
    const wtRoot = path.join(tmpRoot, "wt-test");
    const relWorktree = path.join(wtRoot, "wt-rel");
    const relGitDir = path.join(wtRoot, "meta", "worktrees", "wt-rel");
    const absWorktree = path.join(wtRoot, "wt-abs");
    const absGitDir = path.join(wtRoot, "meta", "worktrees", "wt-abs");
    fs.mkdirSync(relWorktree, { recursive: true });
    fs.mkdirSync(relGitDir, { recursive: true });
    fs.mkdirSync(absWorktree, { recursive: true });
    fs.mkdirSync(absGitDir, { recursive: true });

    fs.writeFileSync(path.join(relWorktree, ".git"), "gitdir: ../meta/worktrees/wt-rel\n", "utf8");
    fs.writeFileSync(path.join(relGitDir, "HEAD"), "ref: refs/heads/feat/wt-relative\n", "utf8");
    fs.writeFileSync(path.join(absWorktree, ".git"), `gitdir: ${absGitDir}\n`, "utf8");
    fs.writeFileSync(path.join(absGitDir, "HEAD"), "0123456789abcdef0123456789abcdef01234567\n", "utf8");

    const controller = new CockpitUiController({
      isSubagent: false,
      terminalId: "t_wt",
      isWorking: () => false,
      getPhase: () => "idle",
      getTokPerSec: () => null,
      getCacheHitPct: () => null,
      getActiveTool: () => null,
      getRoleId: () => null,
      isRoleWritable: () => false,
      getParentAddress: () => null,
      getActiveTier: () => null,
      getLiveWorkerCount: () => 0,
    });
    if (!controller.isEnabled()) {
      controller.handleToggleCommand("on", { mode: "rpc", ui: {} });
    }

    const captureHeader = (cwd) => {
      let captured = null;
      controller.apply({
        mode: "tui",
        cwd,
        model: { id: "m" },
        thinkingLevel: "off",
        isIdle: () => true,
        sessionManager: { getBranch: () => [] },
        getContextUsage: () => null,
        ui: {
          theme: plainTheme,
          setHeader: (fn) => {
            captured = fn({ requestRender() {} }, plainTheme);
          },
          setFooter() {},
          getEditorComponent: () => undefined,
          setEditorComponent() {},
          setWorkingIndicator() {},
          setWorkingMessage() {},
          setHiddenThinkingLabel() {},
          notify() {},
        },
      });
      return captured.render(120).join("\n");
    };

    assert.ok(captureHeader(relWorktree).includes("(feat/wt-relative)"), "relative worktree gitdir branch missing");
    assert.ok(captureHeader(absWorktree).includes("(0123456)"), "absolute worktree detached SHA missing");
  });

  // Phase 1 tests: end-to-end runtime hooks & closed-loop commands via index.ts
  await test("piDeckBridgeExtension tracks pendingAsk, compaction, activeTools, and closed-loop acks", async () => {
    const prevTerm = process.env.HC_TERMINAL_ID;
    const prevParent = process.env.HC_PARENT_TERMINAL_ID;
    const prevArgv = process.argv.slice();
    const handlers = new Map();
    const sentMessages = [];
    let abortedCount = 0;
    let modelSwitched = null;
    let thinkingSwitched = null;
    let idleFlag = true;

    const fakePi = {
      on: (name, fn) => {
        handlers.set(name, fn);
      },
      registerCommand() {},
      registerToolRenderer() {},
      appendEntry() {},
      setModel: async (m) => {
        modelSwitched = m;
        return true;
      },
      setThinkingLevel: (lvl) => {
        thinkingSwitched = lvl;
      },
      sendUserMessage: async (text, opts) => {
        sentMessages.push({ text, opts });
      },
      exec: async () => ({ code: 0, stdout: "", stderr: "" }),
    };

    const projDir = path.join(tmpRoot, "ext-e2e-proj");
    fs.mkdirSync(path.join(projDir, ".pi"), { recursive: true });
    fs.writeFileSync(
      path.join(projDir, ".pi", "harness.json"),
      JSON.stringify({
        tiers: { fast: { provider: "p", model: "fast-m", thinking: "low" } },
        commands: { fast: "fast" },
        roles: {},
      }),
      "utf8",
    );

    const makeCtx = () => ({
      mode: "tui",
      cwd: projDir,
      isProjectTrusted: () => true,
      model: { provider: "p", id: "base-m", contextWindow: 100000 },
      thinkingLevel: "high",
      isIdle: () => idleFlag,
      abort: () => {
        abortedCount += 1;
      },
      modelRegistry: {
        find: (provider, id) => (provider === "p" && id === "fast-m" ? { provider, id } : undefined),
      },
      sessionManager: {
        getBranch: () => [],
        getSessionId: () => "sess-e2e",
        getSessionName: () => "e2e",
      },
      getContextUsage: () => ({ tokens: 1000, contextWindow: 100000, percent: 1 }),
      ui: {
        theme: { fg: (_c, s) => s },
        setHeader() {},
        setFooter() {},
        getEditorComponent: () => undefined,
        setEditorComponent() {},
        setWorkingIndicator() {},
        setWorkingMessage() {},
        setHiddenThinkingLabel() {},
        setEditorText() {},
        getEditorText: () => "",
        notify() {},
        setTheme: () => ({ success: true }),
      },
    });

    try {
      process.env.HC_TERMINAL_ID = "t_e2e_main";
      delete process.env.HC_PARENT_TERMINAL_ID;
      piDeckBridgeExtension(fakePi);

      const ctx = makeCtx();
      const statePath = path.join(getTelemetryDir(), `${safeTerminalFileId("t_e2e_main")}.json`);
      const cmdPath = path.join(getTelemetryDir(), `${safeTerminalFileId("t_e2e_main")}.cmd.json`);
      const readSnap = () => JSON.parse(fs.readFileSync(statePath, "utf8"));

      await handlers.get("session_start")({}, ctx);
      await handlers.get("agent_start")({}, ctx);

      // ask_user sets pendingAsk + blocked phase
      await handlers.get("tool_execution_start")(
        {
          toolCallId: "t1",
          toolName: "read",
          args: { path: "a.ts" },
        },
        ctx,
      );
      await new Promise((r) => setTimeout(r, 15));
      await handlers.get("tool_execution_start")(
        {
          toolCallId: "ask1",
          toolName: "ask_user",
          args: {
            title: "Deploy?",
            questions: [
              {
                prompt: "Proceed to prod?",
                options: [
                  { label: "Ship it", recommended: true },
                  { label: "Hold" },
                ],
              },
            ],
          },
        },
        ctx,
      );
      // Publish via compaction event
      await handlers.get("session_before_compact")(
        { preparation: { tokensBefore: 88000 }, reason: "threshold" },
        ctx,
      );
      await new Promise((r) => setTimeout(r, 160));
      let snap = readSnap();
      assert.equal(snap.cockpit.phase, "blocked");
      assert.equal(snap.cockpit.activeTool.name, "ask_user");
      assert.equal(snap.cockpit.activeTools.length, 2);
      assert.equal(snap.cockpit.activeTools[0].name, "read");
      assert.equal(snap.cockpit.activeTools[1].name, "ask_user");
      assert.equal(snap.cockpit.pendingAsk.title, "Deploy?");
      assert.equal(snap.cockpit.pendingAsk.prompt, "Proceed to prod?");
      assert.deepEqual(snap.cockpit.pendingAsk.options, ["★ Ship it", "Hold"]);
      assert.equal(snap.cockpit.compaction.active, true);
      assert.equal(snap.cockpit.compaction.tokensBefore, 88000);
      assert.equal(snap.cockpit.compaction.reason, "threshold");
      assert.ok(Array.isArray(snap.cockpit.phaseHistory) && snap.cockpit.phaseHistory.length >= 2);

      // tool_execution_end clears pendingAsk; session_compact clears active
      await handlers.get("tool_execution_end")(
        { toolCallId: "ask1", toolName: "ask_user", isError: false, durationMs: 50 },
        ctx,
      );
      await handlers.get("session_compact")(
        { compactionEntry: { tokensBefore: 90000 }, reason: "threshold" },
        ctx,
      );
      await new Promise((r) => setTimeout(r, 160));
      snap = readSnap();
      assert.equal(snap.cockpit.pendingAsk, null);
      assert.equal(snap.cockpit.compaction.active, false);
      assert.equal(snap.cockpit.compaction.tokensBefore, 90000);
      assert.ok(typeof snap.cockpit.compaction.lastCompactedAt === "number");

      // Busy select_tier returns queued ack; busy dispatch_role queues with wait:false & contextFiles
      idleFlag = false;
      fs.writeFileSync(cmdPath, JSON.stringify({ id: "tier-busy", type: "select_tier", cmdName: "fast" }), "utf8");
      await new Promise((r) => setTimeout(r, 1700));
      snap = readSnap();
      assert.equal(snap.lastCmdAck.id, "tier-busy");
      assert.equal(snap.lastCmdAck.status, "queued");
      assert.equal(modelSwitched?.id, "fast-m");
      assert.equal(thinkingSwitched, "low");

      fs.writeFileSync(
        cmdPath,
        JSON.stringify({
          id: "disp-async",
          type: "dispatch_role",
          roleId: "scout",
          task: "find bug",
          mode: "send",
          waitMode: "async",
          contextFiles: ["src/a.ts", "src/b.ts"],
        }),
        "utf8",
      );
      await new Promise((r) => setTimeout(r, 1700));
      snap = readSnap();
      assert.equal(snap.lastCmdAck.id, "disp-async");
      assert.equal(snap.lastCmdAck.status, "queued");
      assert.equal(sentMessages[0].opts?.deliverAs, "followUp");
      assert.ok(sentMessages[0].text.includes("wait: false"));
      assert.ok(sentMessages[0].text.includes("src/a.ts"));

      // abort_turn aborts active turn
      fs.writeFileSync(cmdPath, JSON.stringify({ id: "ab-1", type: "abort_turn" }), "utf8");
      await new Promise((r) => setTimeout(r, 1700));
      snap = readSnap();
      assert.equal(abortedCount, 1);
      assert.equal(snap.lastCmdAck.id, "ab-1");
      assert.equal(snap.lastCmdAck.status, "ok");

      // session_before_compact aborted without session_compact clears compaction.active on agent_end / agent_settled / agent_start / turn_start
      await handlers.get("session_before_compact")(
        { preparation: { tokensBefore: 91000 }, reason: "threshold" },
        ctx,
      );
      await new Promise((r) => setTimeout(r, 160));
      assert.equal(readSnap().cockpit.compaction.active, true);
      await handlers.get("agent_end")({}, ctx);
      await new Promise((r) => setTimeout(r, 160));
      assert.equal(readSnap().cockpit.compaction.active, false);

      await handlers.get("session_before_compact")(
        { preparation: { tokensBefore: 92000 }, reason: "threshold" },
        ctx,
      );
      await new Promise((r) => setTimeout(r, 160));
      assert.equal(readSnap().cockpit.compaction.active, true);
      await handlers.get("agent_settled")({}, ctx);
      assert.equal(readSnap().cockpit.compaction.active, false);

      await handlers.get("session_before_compact")(
        { preparation: { tokensBefore: 93000 }, reason: "threshold" },
        ctx,
      );
      await new Promise((r) => setTimeout(r, 160));
      assert.equal(readSnap().cockpit.compaction.active, true);
      await handlers.get("agent_start")({}, ctx);
      await new Promise((r) => setTimeout(r, 160));
      assert.equal(readSnap().cockpit.compaction.active, false);

      await handlers.get("session_before_compact")(
        { preparation: { tokensBefore: 94000 }, reason: "threshold" },
        ctx,
      );
      await new Promise((r) => setTimeout(r, 160));
      assert.equal(readSnap().cockpit.compaction.active, true);
      await handlers.get("turn_start")({}, ctx);
      await new Promise((r) => setTimeout(r, 160));
      assert.equal(readSnap().cockpit.compaction.active, false);

      // session_tree clears stale lastCmdAck from previous branch
      assert.equal(readSnap().lastCmdAck.id, "ab-1");
      await handlers.get("session_tree")({}, ctx);
      assert.equal(readSnap().lastCmdAck, null);

      handlers.get("session_shutdown")();

      // Subagent rejects dispatch_role with lastCmdAck.status === "rejected"
      handlers.clear();
      process.env.HC_TERMINAL_ID = "t_e2e_sub";
      process.env.HC_PARENT_TERMINAL_ID = "t_e2e_main";
      process.argv.push("--role", "implementer");
      piDeckBridgeExtension(fakePi);
      const subStatePath = path.join(getTelemetryDir(), `${safeTerminalFileId("t_e2e_sub")}.json`);
      const subCmdPath = path.join(getTelemetryDir(), `${safeTerminalFileId("t_e2e_sub")}.cmd.json`);
      await handlers.get("session_start")({}, ctx);
      fs.writeFileSync(
        subCmdPath,
        JSON.stringify({ id: "sub-disp-deny", type: "dispatch_role", roleId: "scout", task: "nope" }),
        "utf8",
      );
      await new Promise((r) => setTimeout(r, 1700));
      const subSnap = JSON.parse(fs.readFileSync(subStatePath, "utf8"));
      assert.equal(subSnap.isSubagent, true);
      assert.ok(subSnap.cockpit);
      assert.equal(subSnap.lastCmdAck.id, "sub-disp-deny");
      assert.equal(subSnap.lastCmdAck.status, "rejected");

      // Subagent allows steer_turn and tracks cacheHitPct from message_end
      await handlers.get("message_end")(
        {
          message: {
            role: "assistant",
            usage: { input: 20, cacheRead: 80, cacheWrite: 0, output: 10 },
          },
        },
        ctx,
      );
      await new Promise((r) => setTimeout(r, 150));
      const sentBefore = sentMessages.length;
      fs.writeFileSync(
        subCmdPath,
        JSON.stringify({ id: "sub-steer-ok", type: "steer_turn", text: "focus here" }),
        "utf8",
      );
      await new Promise((r) => setTimeout(r, 1700));
      const subSnap2 = JSON.parse(fs.readFileSync(subStatePath, "utf8"));
      assert.equal(subSnap2.cockpit.cacheHitPct, 80);
      assert.equal(subSnap2.cockpit.sessionCacheHitPct, 80);
      assert.equal(subSnap2.lastCmdAck.id, "sub-steer-ok");
      assert.equal(subSnap2.lastCmdAck.status, "ok");
      assert.equal(sentMessages.length, sentBefore + 1);
      assert.equal(sentMessages[sentMessages.length - 1].text, "focus here");

      handlers.get("session_shutdown")();
    } finally {
      process.argv.splice(0, process.argv.length, ...prevArgv);
      if (prevTerm === undefined) delete process.env.HC_TERMINAL_ID;
      else process.env.HC_TERMINAL_ID = prevTerm;
      if (prevParent === undefined) delete process.env.HC_PARENT_TERMINAL_ID;
      else process.env.HC_PARENT_TERMINAL_ID = prevParent;
    }
  });

  await test("HarnessStore drops pre-flight rejected dispatches while keeping real runtime launch errors", () => {
    assert.equal(
      isPreFlightDispatchRejection('批量派单冲突：单例角色 "implementer"（singleton: true）在同一批次中最多只能出现 1 次。'),
      true,
    );
    assert.equal(
      isPreFlightDispatchRejection('终端 "impl" (t6b) 正在执行任务（working），已拒绝覆盖发送。'),
      true,
    );
    assert.equal(isPreFlightDispatchRejection("hc run failed: connection refused"), false);
    assert.equal(isPreFlightDispatchRejection("DAG 依赖存在环路: a -> b -> a"), true);

    const store = new HarnessStore();
    // 1. Pre-flight batch singleton rejection before any terminal address is assigned -> dropped cleanly
    store.onDispatchStart(
      "call-preflight",
      {
        workers: [
          { role: "implementer", task: "part 1", title: "w1" },
          { role: "implementer", task: "part 2", title: "w2" },
          { role: "implementer", task: "part 3", title: "w3" },
        ],
      },
      parentCwd,
      true,
    );
    assert.equal(store.snapshot().length, 3);
    const res1 = store.onDispatchEnd(
      "call-preflight",
      {
        content: [
          {
            type: "text",
            text: '批量派单冲突：单例角色 "implementer"（singleton: true）在同一批次中最多只能出现 1 次。',
          },
        ],
      },
      true,
      5,
      parentCwd,
      true,
    );
    assert.equal(res1.changed, true);
    assert.equal(store.snapshot().length, 0);

    // 2. Real launch/runtime error -> still recorded as error
    store.onDispatchStart(
      "call-runtime-err",
      { role: "implementer", task: "real fail", title: "real-fail" },
      parentCwd,
      true,
    );
    store.onDispatchEnd(
      "call-runtime-err",
      { content: [{ type: "text", text: "hc run failed: exit code 1" }] },
      true,
      1200,
      parentCwd,
      true,
    );
    assert.equal(store.snapshot().length, 1);
    assert.equal(store.snapshot()[0].status, "error");
    assert.equal(store.snapshot()[0].title, "real-fail");

    // 3. Error after a terminal address was already assigned -> kept even if message looks like conflict
    store.onDispatchStart(
      "call-started-err",
      { role: "scout", task: "started fail", title: "started-fail" },
      parentCwd,
      true,
    );
    store.onDispatchUpdate("call-started-err", {
      details: { phase: "running", terminals: [{ role: "scout", terminal: "scout", address: "t99" }] },
    });
    store.onDispatchEnd(
      "call-started-err",
      { content: [{ type: "text", text: '终端 "scout" (t99) 正在执行任务（working）' }] },
      true,
      500,
      parentCwd,
      true,
    );
    assert.equal(store.snapshot().length, 2);
    const startedRec = store.snapshot().find((w) => w.callId === "call-started-err");
    assert.ok(startedRec);
    assert.equal(startedRec.status, "error");
    assert.equal(startedRec.address, "t99");

    // 4. v2 inproc DAG pre-flight rejection drops ghost records despite pre-filled inproc:* addresses
    const countBeforeDag = store.snapshot().length;
    store.onDispatchStart(
      "call-dag-preflight",
      {
        nodes: [
          { id: "a", role: "scout", task: "task a", dependsOn: ["b"] },
          { id: "b", role: "scout", task: "task b", dependsOn: ["a"] },
        ],
      },
      parentCwd,
      true,
    );
    assert.equal(store.snapshot().length, countBeforeDag + 2);
    const dagPreRes = store.onDispatchEnd(
      "call-dag-preflight",
      { content: [{ type: "text", text: "DAG 依赖存在环路: a -> b -> a" }] },
      true,
      3,
      parentCwd,
      true,
    );
    assert.equal(dagPreRes.changed, true);
    assert.equal(store.snapshot().length, countBeforeDag);
    assert.equal(
      store.snapshot().some((w) => w.callId === "call-dag-preflight"),
      false,
    );
  });

  // 2.0 Aesthetic Upgrade tests
  await test("renderInvertedPlate uses truecolor theme.style/colors (string & Color object) and falls back cleanly", () => {
    // 1. Mock stub with hex string colors
    const hexCalls = [];
    const hexTheme = {
      fg: (c, s) => `[fg:${c}:${s}]`,
      bold: (s) => `[B:${s}]`,
      colors: { accent: "#df6848", toolSuccessBg: "#171719" },
      style: (text, opts) => {
        hexCalls.push({ text, opts });
        return `[S:${opts.fg}@${opts.bg}:${opts.bold}:${text}]`;
      },
    };
    const hexPlate = renderInvertedPlate(hexTheme, " MAIN ", "accent", "accent");
    assert.equal(hexPlate, "[S:#171719@#df6848:true: MAIN ]");
    assert.equal(hexCalls[0].opts.bold, true);

    // 2. Mock stub matching real Pi Color objects (no toolSuccessBg -> falls back to RGB object, never hex string!)
    const objAccent = { kind: "rgb", r: 223, g: 104, b: 72 };
    const objCalls = [];
    const realShapeTheme = {
      fg: (c, s) => s,
      bold: (s) => s,
      colors: { accent: objAccent },
      style: (text, opts) => {
        objCalls.push({ text, opts });
        return `OBJ:${text}`;
      },
    };
    assert.equal(renderInvertedPlate(realShapeTheme, " /PLAN ", "accent", "accent"), "OBJ: /PLAN ");
    assert.deepEqual(objCalls[0].opts.fg, { kind: "rgb", r: 4, g: 4, b: 6 });
    assert.equal(objCalls[0].opts.bg, objAccent);

    // 3. Fallback without theme.style
    const fallbackTheme = {
      fg: (c, s) => `<${c}:${s}>`,
      bold: (s) => `*${s}*`,
    };
    assert.equal(renderInvertedPlate(fallbackTheme, " ! BASH ", "mdCode", "success"), "*<success: ! BASH >*");

    // 4. Fallback without theme.style or theme.bold
    const minimalTheme = { fg: (c, s) => `<${c}:${s}>` };
    assert.equal(renderInvertedPlate(minimalTheme, " ERR ", "error"), "<error: ERR >");
  });

  await test("formatToolCallHeader renders cold/warm dual-spectrum channels, dispatch title, ask plate, and ERR plate", () => {
    const taggedTheme = {
      fg: (c, s) => `<${c}:${s}>`,
      bold: (s) => `**${s}**`,
      colors: { accent: "#df6848", warning: "#e68a56", error: "#d65d5a", toolSuccessBg: "#171719" },
      style: (text, opts) => `[PLATE:${opts.bg}:${text}]`,
    };

    const readHdr = formatToolCallHeader(
      "read",
      { path: path.join(parentCwd, "src/app.ts") },
      { isRunning: false, isError: false, durationMs: 18 },
      parentCwd,
      taggedTheme,
    );
    assert.ok(readHdr.startsWith("<mdCode:▍> <mdCode:◎> <mdCode:READ>"));
    assert.ok(readHdr.includes("<muted:src/app.ts>"));

    const editHdr = formatToolCallHeader(
      "edit",
      { path: path.join(parentCwd, "src/app.ts") },
      { isRunning: false, isError: false, durationMs: 32 },
      parentCwd,
      taggedTheme,
    );
    assert.ok(editHdr.startsWith("<accent:▍> <success:◆> **<accent:EDIT>**"));
    assert.ok(editHdr.includes("<toolTitle:src/app.ts>"));

    const bashDoneHdr = formatToolCallHeader(
      "bash",
      { command: "echo ok" },
      { isRunning: false, isError: false, durationMs: 20, exitCode: 0 },
      parentCwd,
      taggedTheme,
    );
    assert.ok(bashDoneHdr.startsWith("<warning:▍> <success:▸> <toolTitle:BASH>"));

    const askDoneHdr = formatToolCallHeader(
      "ask_user",
      { title: "Select mode" },
      { isRunning: false, isError: false, durationMs: 120 },
      parentCwd,
      taggedTheme,
    );
    assert.ok(askDoneHdr.startsWith("<warning:▍> <warning:▲> **<warning:ASK>**"));
    assert.ok(!askDoneHdr.includes("[PLATE:"));

    const dispatchDoneHdr = formatToolCallHeader(
      "herdr_dispatch",
      { role: "scout", title: "scan" },
      { isRunning: false, isError: false, durationMs: 200 },
      parentCwd,
      taggedTheme,
    );
    assert.ok(dispatchDoneHdr.startsWith("<accent:▍> <success:▮> **<accent:DISPATCH>**"));
    assert.ok(!dispatchDoneHdr.includes("[PLATE:"));

    const srcCheckHdr = formatToolCallHeader(
      "source_check",
      {},
      { isRunning: false, isError: false, durationMs: 5 },
      parentCwd,
      taggedTheme,
    );
    assert.ok(srcCheckHdr.startsWith("<mdCode:▍> <mdCode:◎> <mdCode:SOURCE_CHECK>"));

    const dispatchSingle = formatToolCallHeader(
      "herdr_dispatch",
      { role: "implementer", title: "cockpit-tui-2.0", wait: true },
      { isRunning: true, isError: false, durationMs: undefined },
      parentCwd,
      taggedTheme,
    );
    assert.ok(dispatchSingle.includes("**<accent:DISPATCH>**"));
    assert.ok(!dispatchSingle.includes("[PLATE:"));
    assert.ok(dispatchSingle.includes("IMPLEMENTER · cockpit-tui-2.0 [WAIT]"));
    assert.ok(dispatchSingle.includes("<accent:▮><toolTitle:IMP>"));

    const dispatchDag = formatToolCallHeader(
      "herdr_dispatch",
      {
        nodes: [
          { id: "s1", role: "scout" },
          { id: "i1", role: "implementer", dependsOn: ["s1"] },
        ],
      },
      { isRunning: true, isError: false, durationMs: undefined },
      parentCwd,
      taggedTheme,
    );
    assert.ok(dispatchDag.includes("<mdCode:▮><toolTitle:SCT>"));
    assert.ok(dispatchDag.includes("<dim:◌><muted:IMP>"));

    const askHdr = formatToolCallHeader(
      "ask_user",
      { title: "Select mode" },
      { isRunning: true, isError: false, durationMs: undefined },
      parentCwd,
      taggedTheme,
    );
    assert.ok(askHdr.includes("**<warning:ASK>**"));
    assert.ok(!askHdr.includes("[PLATE:"));
    assert.ok(askHdr.includes("<toolTitle:Select mode>"));

    const errHdr = formatToolCallHeader(
      "bash",
      { command: "false" },
      { isRunning: false, isError: true, durationMs: 90, exitCode: 2 },
      parentCwd,
      taggedTheme,
    );
    assert.ok(errHdr.startsWith("<error:▍> [PLATE:#d65d5a:[ERR 2]] <error:BASH>"));
  });

  await test("formatHarnessWidgetLine formats live workers with width clamping and CockpitUiController mounts/clears widget", () => {
    const plainTheme = { fg: (_c, s) => s };
    const now = 100_000;
    const workers = [
      { role: "implementer", termName: "impl-1", title: "cockpit-crt-2.0", status: "working", startedAt: now - 24_000 },
      { role: "scout", termName: "scout-1", title: "audit", status: "working", startedAt: now - 11_000 },
      { role: "reviewer", termName: "rev-1", title: "gate", status: "blocked", startedAt: now - 65_000 },
    ];
    const line = formatHarnessWidgetLine(workers, now, 120, plainTheme);
    assert.ok(line.startsWith("  ▍ HARNESS LIVE"));
    assert.ok(line.includes("● IMPL cockpit-crt-2.0 (0:24)"));
    assert.ok(line.includes("◇ SCOUT audit (0:11)"));
    assert.ok(line.includes("▲ REVIEWER gate (1:05)"));
    assert.ok(tuiVisibleWidth(line) <= 120);

    const queuedLine = formatHarnessWidgetLine(
      [
        { role: "implementer", termName: "impl-q", title: "stage-02", status: "working", startedAt: now - 147_000, queued: true },
        { role: "scout", termName: "scout-1", title: "audit", status: "working", startedAt: now - 11_000 },
      ],
      now,
      120,
      plainTheme,
    );
    assert.ok(queuedLine.includes("◌ IMPL stage-02 (QUE)"));
    assert.ok(!queuedLine.includes("2:27"));
    assert.ok(queuedLine.includes("◇ SCOUT audit (0:11)"));

    const clamped = formatHarnessWidgetLine(workers, now, 32, plainTheme);
    assert.ok(tuiVisibleWidth(clamped) <= 32);

    assert.equal(formatHarnessWidgetLine([], now, 80, plainTheme), "");

    // Controller mount/clear lifecycle via setWidget
    let liveList = [];
    const widgetCalls = [];
    const controller = new CockpitUiController({
      isSubagent: false,
      terminalId: "t_w",
      isWorking: () => false,
      getPhase: () => "idle",
      getTokPerSec: () => null,
      getCacheHitPct: () => null,
      getActiveTool: () => null,
      getRoleId: () => null,
      isRoleWritable: () => false,
      getParentAddress: () => null,
      getActiveTier: () => null,
      getLiveWorkerCount: () => liveList.length,
      getLiveWorkers: () => liveList,
    });
    const tuiCtx = {
      mode: "tui",
      cwd: parentCwd,
      model: { id: "m" },
      thinkingLevel: "off",
      isIdle: () => true,
      sessionManager: { getBranch: () => [] },
      getContextUsage: () => null,
      ui: {
        theme: plainTheme,
        setHeader() {},
        setFooter() {},
        getEditorComponent: () => undefined,
        setEditorComponent() {},
        setWorkingIndicator() {},
        setWorkingMessage() {},
        setHiddenThinkingLabel() {},
        setWidget: (key, factory, opts) => {
          widgetCalls.push({ key, factory, opts });
        },
        notify() {},
      },
    };
    if (!controller.isEnabled()) controller.handleToggleCommand("on", tuiCtx);

    // Idle with 0 live workers -> widget NOT mounted
    controller.apply(tuiCtx);
    assert.equal(widgetCalls.length, 0);

    // Live worker appears -> mounted aboveEditor
    liveList = [workers[0]];
    controller.syncHarnessWidget(tuiCtx);
    assert.equal(widgetCalls.length, 1);
    assert.equal(widgetCalls[0].key, "pi-deck-harness");
    assert.deepEqual(widgetCalls[0].opts, { placement: "aboveEditor" });
    const renderedWidget = widgetCalls[0].factory({}, plainTheme).render(100);
    assert.equal(renderedWidget.length, 1);
    assert.ok(renderedWidget[0].includes("HARNESS LIVE"));

    // All workers finish -> cleared immediately
    liveList = [];
    controller.syncHarnessWidget(tuiCtx);
    assert.equal(widgetCalls.length, 2);
    assert.equal(widgetCalls[1].factory, undefined);

    // Mounted again then restore() clears it
    liveList = [workers[1]];
    controller.syncHarnessWidget(tuiCtx);
    assert.equal(widgetCalls.length, 3);
    controller.restore(tuiCtx);
    assert.equal(widgetCalls.length, 4);
    assert.equal(widgetCalls[3].key, "pi-deck-harness");
    assert.equal(widgetCalls[3].factory, undefined);
  });

  await test("/cockpit-ui minimal mode persists cleanly, stays backwards-compatible, and renders minimal footer", () => {
    const cfgPath = getCockpitUiConfigPath();
    // Legacy config without mode defaults to full
    fs.writeFileSync(cfgPath, JSON.stringify({ enabled: true }), "utf8");
    assert.deepEqual(loadCockpitUiConfig(), { enabled: true, mode: "full" });

    // Format reactor bar uses crisp hairline glyphs
    assert.equal(formatReactorBar(50, 8), "━━━━────");

    const plainTheme = { fg: (_c, s) => s };
    let capturedFooter = null;
    const notices = [];
    const tuiCtx = {
      mode: "tui",
      cwd: parentCwd,
      model: { id: "gemini-helium" },
      thinkingLevel: "high",
      isIdle: () => true,
      sessionManager: { getBranch: () => [] },
      getContextUsage: () => ({ percent: 25, tokens: 250000, contextWindow: 1000000 }),
      ui: {
        theme: plainTheme,
        setHeader() {},
        setFooter: (fn) => {
          capturedFooter = fn(
            { requestRender() {} },
            plainTheme,
            { onBranchChange: () => () => {}, getGitBranch: () => "main" },
          );
        },
        getEditorComponent: () => undefined,
        setEditorComponent() {},
        setWorkingIndicator() {},
        setWorkingMessage() {},
        setHiddenThinkingLabel() {},
        notify: (msg) => notices.push(msg),
      },
    };
    const controller = new CockpitUiController({
      isSubagent: false,
      terminalId: "t_min",
      isWorking: () => false,
      getPhase: () => "idle",
      getTokPerSec: () => 58,
      getCacheHitPct: () => 92,
      getActiveTool: () => null,
      getRoleId: () => null,
      isRoleWritable: () => false,
      getParentAddress: () => null,
      getActiveTier: () => null,
      getLiveWorkerCount: () => 1,
    });

    controller.handleToggleCommand("minimal", tuiCtx);
    assert.equal(controller.isEnabled(), true);
    assert.equal(controller.getMode(), "minimal");
    assert.deepEqual(loadCockpitUiConfig(), { enabled: true, mode: "minimal" });
    const minLine = capturedFooter.render(100)[0];
    assert.equal(minLine.indexOf(path.basename(parentCwd)), 2);
    assert.ok(minLine.includes("25%"));
    assert.ok(!minLine.includes("CTX"), "minimal footer must omit CTX");
    assert.ok(!minLine.includes("CH"), "minimal footer must omit CH");
    assert.ok(!minLine.includes("tok/s"), "minimal footer must omit tok/s");
    assert.ok(!minLine.includes("gemini-helium"), "minimal footer must omit modelId");
    assert.ok(!minLine.includes("92%"), "minimal footer must omit cache pct");

    // Switching back to "on" restores full mode
    controller.handleToggleCommand("on", tuiCtx);
    assert.equal(controller.getMode(), "full");
    assert.deepEqual(loadCockpitUiConfig(), { enabled: true, mode: "full" });
    const fullLine = capturedFooter.render(140)[0];
    assert.ok(fullLine.includes("92%"), "full footer shows quiet cache pct");
    assert.ok(fullLine.includes("━"), "full footer shows tachometer bar");
    assert.ok(!fullLine.includes("▰"), "full footer omits duplicate fuel gauge");
    assert.ok(!fullLine.includes("CH 92%"), "full footer omits CH abbreviation");
    assert.ok(!fullLine.includes("58 tok/s"), "full footer hides live speed when idle");
    assert.ok(!fullLine.includes("gemini-helium"), "full footer omits duplicate modelId");
    assert.ok(fullLine.includes("/hud"), "full footer ends with /hud");

    // Split integer/decimal luminance in cost
    const taggedTheme = { fg: (c, s) => `<${c}:${s}>` };
    const costLine = formatFooterLine(
      {
        cwd: parentCwd,
        gitBranch: "main",
        terminalId: "t_min",
        liveWorkers: 0,
        contextPercent: 25,
        contextTokens: 250000,
        contextWindow: 1000000,
        cacheHitPct: 92,
        tokPerSec: 58,
        totalCost: 16.58,
        modelId: "gemini-helium",
        thinkingLevel: "high",
        minimal: true,
      },
      90,
      taggedTheme,
    );
    assert.ok(costLine.includes("<toolTitle:$16><muted:.58>"), `expected split cost luminance, got: ${costLine}`);
    assert.ok(notices.some((n) => n.includes("minimal")));
  });

  await test("HarnessStore handles v2 inproc DAG lifecycle (nodes, updates, end, restoreFromBranch backfill)", async () => {
    const store = new HarnessStore();
    const callId = "call_v2_dag_1";
    const startArgs = {
      nodes: [
        { id: "plan_a", role: "scout", task: "Inspect repo layout" },
        { id: "impl_b", role: "implementer", task: "Apply feature patch", dependsOn: ["plan_a"] },
      ],
      verify: ["npm test"],
    };

    // isWritableDispatch recognizes nodes
    assert.equal(store.isWritableDispatch(startArgs, parentCwd, false), true);
    assert.equal(store.isWritableDispatch({ nodes: [{ role: "scout", task: "read" }] }, parentCwd, false), false);

    // onDispatchStart pre-creates inproc records and marks dependent node as queued
    store.onDispatchStart(callId, startArgs, parentCwd, false);
    const snapStart = store.snapshot();
    assert.equal(snapStart.length, 2);
    const planRec = snapStart.find((w) => w.termName === "plan_a");
    const implRec = snapStart.find((w) => w.termName === "impl_b");
    assert.ok(planRec && implRec);
    assert.equal(planRec.runtime, "inproc");
    assert.equal(planRec.address, "inproc:plan_a");
    assert.equal(planRec.livePane, false);
    assert.equal(planRec.isolation, "none");
    assert.equal(planRec.dagState, undefined);
    assert.equal(implRec.runtime, "inproc");
    assert.equal(implRec.address, "inproc:impl_b");
    assert.equal(implRec.livePane, false);
    assert.equal(implRec.isolation, "overlay");
    assert.equal(implRec.dagState, "queued");

    // onDispatchUpdate streams running + turn + activity, awaiting_flush, completed
    const changed1 = store.onDispatchUpdate(callId, {
      details: {
        terminals: [
          { address: "inproc:plan_a", status: "running", activity: "grep", turn: 2, startedAt: 1000 },
          { address: "inproc:impl_b", status: "pending" },
        ],
      },
    });
    assert.equal(changed1, true);
    assert.equal(planRec.turn, 2);
    assert.equal(planRec.startedAt, 1000);
    assert.equal(planRec.dagState, undefined);
    assert.equal(planRec.cockpit?.phase, "tool");
    assert.equal(planRec.cockpit?.activeTool?.name, "grep");
    assert.equal(implRec.dagState, "queued");

    store.onDispatchUpdate(callId, {
      details: {
        terminals: [
          { address: "inproc:plan_a", status: "completed", finishedAt: 3500 },
          { address: "inproc:impl_b", status: "awaiting_flush", turn: 4, startedAt: 4000 },
        ],
      },
    });
    assert.equal(planRec.status, "completed");
    assert.equal(planRec.durationMs, 2500);
    assert.equal(planRec.cockpit, undefined);
    assert.equal(implRec.dagState, "verifying");
    assert.equal(implRec.cockpit?.activeTool?.name, "verify/merge");

    // Queued node transitioning to running without explicit startedAt resets startedAt to update time;
    // queued node transitioning directly to skipped reports durationMs = 0 (until overridden by onDispatchEnd).
    const qStore = new HarnessStore();
    qStore.onDispatchStart(
      "call-dag-queued-timer",
      {
        nodes: [
          { id: "plan_a", role: "scout", task: "Plan" },
          { id: "impl_b", role: "implementer", task: "Implement", dependsOn: ["plan_a"] },
          { id: "rev_c", role: "reviewer", task: "Review", dependsOn: ["impl_b"] },
        ],
      },
      parentCwd,
      false,
    );
    const qSnap = qStore.snapshot();
    const qImpl = qSnap.find((w) => w.termName === "impl_b");
    const qRev = qSnap.find((w) => w.termName === "rev_c");
    assert.ok(qImpl && qRev);
    const fakeDispatchTime = Date.now() - 120_000;
    qImpl.startedAt = fakeDispatchTime;
    qRev.startedAt = fakeDispatchTime;
    assert.equal(qImpl.dagState, "queued");
    assert.equal(qRev.dagState, "queued");

    // Stay pending first
    qStore.onDispatchUpdate("call-dag-queued-timer", {
      details: {
        terminals: [
          { address: "inproc:plan_a", status: "running", turn: 1 },
          { address: "inproc:impl_b", status: "pending" },
          { address: "inproc:rev_c", status: "pending" },
        ],
      },
    });
    assert.equal(qImpl.startedAt, fakeDispatchTime);

    // impl_b enters running without startedAt -> resets to current time
    const beforeRun = Date.now();
    qStore.onDispatchUpdate("call-dag-queued-timer", {
      details: {
        terminals: [
          { address: "inproc:plan_a", status: "completed", finishedAt: beforeRun },
          { address: "inproc:impl_b", status: "running", turn: 1, activity: "thinking" },
          { address: "inproc:rev_c", status: "skipped", finishedAt: beforeRun },
        ],
      },
    });
    const afterRun = Date.now();
    assert.equal(qImpl.dagState, undefined);
    assert.ok(
      qImpl.startedAt >= beforeRun && qImpl.startedAt <= afterRun,
      `expected queued->running startedAt reset to [${beforeRun}, ${afterRun}], got ${qImpl.startedAt}`,
    );
    assert.equal(qRev.status, "skipped");
    assert.equal(qRev.dagState, undefined);
    assert.equal(qRev.durationMs, 0);

    // onDispatchEnd explicit durationMs still overrides
    qStore.onDispatchEnd(
      "call-dag-queued-timer",
      {
        details: {
          workers: [
            { terminal: "plan_a", address: "inproc:plan_a", runtime: "inproc", status: "completed", durationMs: 500 },
            { terminal: "impl_b", address: "inproc:impl_b", runtime: "inproc", status: "completed", durationMs: 1200 },
            { terminal: "rev_c", address: "inproc:rev_c", runtime: "inproc", status: "skipped", durationMs: 42 },
          ],
        },
      },
      false,
      2000,
      parentCwd,
      false,
    );
    assert.equal(qRev.durationMs, 42);

    // onDispatchEnd extracts report, turns, durationMs, livePane: false
    const endRes = store.onDispatchEnd(
      callId,
      {
        details: {
          workers: [
            {
              terminal: "plan_a",
              address: "inproc:plan_a",
              runtime: "inproc",
              isolation: "none",
              status: "completed",
              turns: 3,
              startedAt: 1000,
              finishedAt: 3600,
              durationMs: 2600,
              report: "Found 3 target files.",
            },
            {
              terminal: "impl_b",
              address: "inproc:impl_b",
              runtime: "inproc",
              isolation: "overlay",
              status: "skipped",
              turns: 0,
              skipReason: "Upstream gate failed",
            },
          ],
        },
      },
      false,
      9999,
      parentCwd,
      false,
    );
    assert.equal(endRes.changed, true);
    assert.equal(planRec.status, "completed");
    assert.equal(planRec.livePane, false);
    assert.equal(planRec.turn, 3);
    assert.equal(planRec.durationMs, 2600);
    assert.equal(planRec.reportText, "Found 3 target files.");
    assert.equal(planRec.dagState, undefined);
    assert.equal(planRec.cockpit, undefined);
    assert.equal(implRec.status, "skipped");
    assert.equal(implRec.skipReason, "Upstream gate failed");
    assert.equal(implRec.livePane, false);
    assert.equal(implRec.reportText, "Upstream gate failed");

    // focusWorkerPane & fetchLiveTailOutput fast-return for inproc
    assert.equal(await store.focusWorkerPane(planRec), false);
    assert.equal(await store.fetchLiveTailOutput(planRec), null);

    // restoreFromBranch repairs historical inproc record missing taskFull / reportText
    const store2 = new HarnessStore();
    store2.restoreFromBranch(
      [
        {
          type: "custom",
          customType: HARNESS_ENTRY_TYPE,
          id: "c1",
          parentId: null,
          timestamp: "2026-01-01T00:00:00Z",
          data: {
            workers: [
              {
                id: `${callId}:0`,
                callId,
                role: "scout",
                termName: "plan_a",
                address: "inproc:plan_a",
                writable: false,
                tier: "lite",
                model: "m",
                reused: false,
                status: "completed",
                livePane: false,
                runtime: "inproc",
                turn: 0,
                startedAt: 1000,
                finishedAt: 2000,
                durationMs: 1000,
                taskPreview: "old",
                taskFull: "",
                taskFile: null,
                reportText: "",
              },
            ],
          },
        },
        {
          type: "message",
          id: "m1",
          parentId: "c1",
          timestamp: "2026-01-01T00:00:01Z",
          message: {
            role: "assistant",
            content: [{ type: "toolCall", id: callId, name: "herdr_dispatch", arguments: startArgs }],
          },
        },
        {
          type: "message",
          id: "m2",
          parentId: "m1",
          timestamp: "2026-01-01T00:00:02Z",
          message: {
            role: "toolResult",
            toolCallId: callId,
            toolName: "herdr_dispatch",
            isError: false,
            content: [{ type: "text", text: "ok" }],
            details: {
              workers: [
                {
                  terminal: "plan_a",
                  address: "inproc:plan_a",
                  runtime: "inproc",
                  status: "completed",
                  turns: 5,
                  report: "Backfilled report text",
                },
              ],
            },
          },
        },
      ],
      parentCwd,
      false,
    );
    const repaired = store2.snapshot().find((w) => w.address === "inproc:plan_a");
    assert.ok(repaired);
    assert.equal(repaired.taskFull, "Inspect repo layout");
    assert.equal(repaired.reportText, "Backfilled report text");
    assert.equal(repaired.turn, 5);
    assert.equal(repaired.livePane, false);
  });

  await test("tui-avionics OKLCH primitives hold exact widths and render Braille/fuel/laser/milestone cards", () => {
    const richTheme = {
      fg: (_c, t) => t,
      bold: (t) => t,
      style: (t, opts) => (opts?.fg ? `\x1b[38;2;223;104;72m${t}\x1b[0m` : t),
      colors: {
        accent: "#df6848",
        border: "#2e2e33",
        borderMuted: "#222226",
        warning: "#e68a56",
        error: "#d65d5a",
        success: "#7fa882",
        mdCode: "#7d9c91",
        toolTitle: "#dcd6ca",
        thinkingMax: "#d6a363",
        customMessageBg: "#171719",
      },
    };
    const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");

    // Mecha Motion 2.0 discrete hard-edge hardware relay array & rail (zero soft KITT blur)
    const relay = renderRelayRail(24, { phase: "thinking", tick: 3 }, richTheme);
    assert.equal(tuiVisibleWidth(relay), 24);
    assert.ok(relay.includes("\x1b[38;2;"));
    assert.ok(stripAnsi(relay).includes("⎢") && stripAnsi(relay).includes("⎥"));
    assert.ok(stripAnsi(relay).includes("█"));
    assert.equal(tuiVisibleWidth(renderLaserRail(24, 0.25, "accent", richTheme)), 24);

    // All 5 mechanical cadences
    const fThink = buildMechaRelayFrames("thinking", false, 8);
    assert.equal(fThink.frames[0], "▇▁▁▁▁▁▁▇");
    assert.equal(fThink.frames[3], "▁▁▁██▁▁▁");
    const fTool = buildMechaRelayFrames("tool", false, 8);
    assert.equal(fTool.frames[0], "▇▁▁▁▁▁▁▁");
    assert.equal(fTool.frames[2], "▁▄▇▁▁▁▁▁");
    const fStream = buildMechaRelayFrames("streaming", false, 8, 135);
    assert.ok(fStream.frames[0].includes("█") && fStream.frames[1].startsWith("▇▇▇▇▇"));
    const fCompact = buildMechaRelayFrames("thinking", true, 8);
    assert.equal(fCompact.frames[0], "█▄▁▁▁▁▄█");
    assert.ok(fCompact.frames.some((fr) => fr.includes("██")));
    const fBlocked = buildMechaRelayFrames("blocked", false, 8);
    assert.equal(fBlocked.frames.length, 8);
    assert.ok(fBlocked.frames[0].includes("█") && !fBlocked.frames[1].includes("█") && fBlocked.frames[2].includes("█"));
    assert.equal(tuiVisibleWidth(renderHardwareRelayArray({ phase: "tool", tick: 1, cells: 8 }, richTheme)), 10);

    // Gradient rule exact width
    assert.equal(tuiVisibleWidth(renderGradientRule(30, "accent", "border", richTheme)), 30);

    // Braille sparkline & multi-row oscilloscope
    const spark = renderBrailleSparkline([20, 45, 90, 140, 80, 110], 6, "mdCode", richTheme);
    assert.equal(tuiVisibleWidth(spark), 6);
    const osc = renderBrailleOscilloscope([30, 80, 160, 120, 200], 20, 3, "accent", richTheme);
    assert.equal(osc.length, 3);
    for (const row of osc) assert.equal(tuiVisibleWidth(row), 20);

    // Depleting TO CMP fuel gauge & bank split
    const fuelFull = stripAnsi(renderSegmentedFuelGauge(100, 12, "mdCode", richTheme, true));
    assert.equal(tuiVisibleWidth(fuelFull), 13); // 6 + space + 6
    assert.equal(fuelFull, "▰▰▰▰▰▰ ▰▰▰▰▰▰");
    const fuelEmpty = stripAnsi(renderSegmentedFuelGauge(0, 6, "error", richTheme));
    assert.equal(fuelEmpty, "▱▱▱▱▱▱");

    // Compaction tach bar with bold gate pin ┃
    const tach = stripAnsi(renderCompactionTachBar(12, 30, 10, richTheme));
    assert.equal(tuiVisibleWidth(tach), 10);
    assert.ok(tach.includes("┃"));

    // Compaction budget helper
    const b = computeCompactionBudget({ tokens: 100000, contextWindow: 1000000, reserveTokens: 700000 });
    assert.equal(b.hasCustomGate, true);
    assert.equal(b.compactAtTokens, 300000);
    assert.equal(b.toCompactTokens, 200000);
    assert.ok(Math.abs(b.toCompactPct - (200000 / 300000) * 100) < 0.01);

    // Diff ratio bar
    assert.equal(tuiVisibleWidth(renderDiffRatioBar(12, 4, 8, richTheme)), 8);

    // Stepped thinking glyph mapping (v3 mecha-core)
    assert.equal(renderThinkingStepGlyph("off"), "");
    assert.equal(renderThinkingStepGlyph(""), "");
    assert.equal(renderThinkingStepGlyph(null), "");
    assert.equal(renderThinkingStepGlyph("minimal"), "▂");
    assert.equal(renderThinkingStepGlyph("low"), "▂");
    assert.equal(renderThinkingStepGlyph("medium"), "▂▄");
    assert.equal(renderThinkingStepGlyph("high"), "▂▄▆");
    assert.equal(renderThinkingStepGlyph("xhigh"), "▂▄▆");
    assert.equal(renderThinkingStepGlyph("max"), "▂▄▆");
    const taggedStepTheme = { fg: (tok, s) => `<${tok}:${s}>` };
    assert.equal(renderThinkingStepGlyph("off", taggedStepTheme), "");
    assert.equal(renderThinkingStepGlyph("low", taggedStepTheme), "<accent:▂>");
    assert.equal(renderThinkingStepGlyph("medium", taggedStepTheme), "<accent:▂▄>");
    assert.equal(renderThinkingStepGlyph("high", taggedStepTheme), "<accent:▂▄▆>");
    assert.equal(renderThinkingStepGlyph("max", taggedStepTheme), "<thinkingMax:▂▄▆>");

    // Borderless zero-token settlement cards
    const compLines = formatCompactionCardLines(
      { tokensBefore: 299000, tokensAfter: 42000, contextWindow: 1048576, reason: "threshold" },
      72,
      richTheme,
    );
    assert.equal(compLines.length, 4);
    assert.ok(stripAnsi(compLines[0]).includes("─"));
    assert.ok(stripAnsi(compLines[1]).includes("▍ COMPACT"));
    assert.ok(stripAnsi(compLines[1]).includes("-86%"));
    assert.ok(stripAnsi(compLines[2]).includes("»"));
    assert.ok(stripAnsi(compLines[3]).includes("─"));

    const waveLines = formatWaveSettlementCardLines(
      {
        workers: [
          { role: "scout", title: "scan", status: "completed", durationMs: 4200 },
          { role: "implementer", title: "patch", status: "completed", durationMs: 8100 },
        ],
        durationMs: 9500,
        files: 3,
        added: 48,
        removed: 12,
      },
      72,
      richTheme,
    );
    assert.ok(waveLines.length >= 5);
    assert.ok(stripAnsi(waveLines[0]).includes("─"));
    assert.ok(stripAnsi(waveLines[1]).includes("▍ WAVE"));
    assert.ok(stripAnsi(waveLines[1]).includes("▮SCT ▮IMP"));
    assert.ok(stripAnsi(waveLines[waveLines.length - 1]).includes("─"));
  });

  await test("cockpit-ui 3.0 laser borders, TO CMP fuel footer, diff tool headers, and /hud overlay", async () => {
    const richTheme = {
      fg: (_c, t) => t,
      bold: (t) => t,
      style: (t, opts) => (opts?.fg ? `\x1b[38;2;223;104;72m${t}\x1b[0m` : t),
      colors: {
        accent: "#df6848",
        border: "#2e2e33",
        borderMuted: "#222226",
        warning: "#e68a56",
        error: "#d65d5a",
        success: "#7fa882",
        mdCode: "#7d9c91",
        toolTitle: "#dcd6ca",
        thinkingMax: "#d6a363",
        customMessageBg: "#171719",
      },
    };
    const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");

    // Quiet top border lights up left blade when working; bottom border drives 0.1s chrono + sparkline + [ESC]
    const topRelay = formatEditorTopBorder(
      84,
      0,
      {
        isSubagent: false,
        terminalId: "t40",
        thinkingLevel: "high",
        activeTier: "plan",
        isBashMode: false,
        isWorking: true,
        relayTick: 3,
        phase: "thinking",
      },
      (s) => s,
      richTheme,
    );
    assert.equal(tuiVisibleWidth(topRelay), 84);
    assert.ok(!stripAnsi(topRelay).includes("⎢"));
    assert.ok(stripAnsi(topRelay).startsWith("▍ t40"));

    const botChrono = formatEditorBottomBorder(
      84,
      0,
      true,
      (s) => s,
      richTheme,
      { phase: "thinking", phaseElapsedMs: 420 },
    );
    assert.equal(tuiVisibleWidth(botChrono), 84);
    assert.ok(stripAnsi(botChrono).includes("▍ THINK · 0.4s"));
    assert.ok(stripAnsi(botChrono).includes("ESC"));

    const botLive = formatEditorBottomBorder(
      84,
      0,
      true,
      (s) => s,
      richTheme,
      { phase: "streaming", tokPerSec: 118, speedHistory: [40, 80, 110, 118] },
    );
    assert.equal(tuiVisibleWidth(botLive), 84);
    assert.ok(stripAnsi(botLive).includes("▍ STREAM · 118 t/s"));

    const botBlocked = formatEditorBottomBorder(
      84,
      0,
      true,
      (s) => s,
      richTheme,
      { phase: "blocked" },
    );
    assert.equal(tuiVisibleWidth(botBlocked), 84);
    assert.ok(stripAnsi(botBlocked).includes("▲ BLOCKED"));

    // Chronograph single-track footer with CTX, ┃ compaction pin, HIT 96%, and NO ▰ fuel bar
    const mirrorFooter = stripAnsi(
      formatFooterLine(
        {
          cwd: "C:/Users/Think",
          gitBranch: "main",
          terminalId: "t40",
          liveWorkers: 0,
          contextPercent: 9,
          contextTokens: 94000,
          contextWindow: 1048576,
          reserveTokens: 750000,
          compactionEnabled: true,
          cacheHitPct: 96,
          tokPerSec: 95,
          speedHistory: [45, 72, 95],
          totalCost: 1.48,
          modelId: "gemini-4-neon",
          thinkingLevel: "high",
          isWorking: true,
        },
        140,
        richTheme,
      ),
    );
    assert.equal(tuiVisibleWidth(mirrorFooter), 140);
    assert.ok(!mirrorFooter.includes("CMP "), `expected no CMP in footer: ${mirrorFooter}`);
    assert.ok(mirrorFooter.includes("CTX 9%"), `expected labeled CTX 9% in mirrorFooter: ${mirrorFooter}`);
    assert.ok(mirrorFooter.includes("HIT 96%"), `expected labeled HIT 96% in mirrorFooter: ${mirrorFooter}`);
    assert.ok(mirrorFooter.includes("┃"), `expected compaction pin ┃ in mirrorFooter: ${mirrorFooter}`);
    assert.ok(!mirrorFooter.includes("▰"), `expected no second ▰ fuel bar in single-line footer: ${mirrorFooter}`);

    // Tool diff count estimation + header rendering
    const diff = estimateToolDiffCounts("edit", {
      edits: [{ oldText: "a\nb\nc", newText: "a\nx\ny\nz\nc" }],
    });
    assert.deepEqual(diff, { added: 3, removed: 1 });
    const editHdr = stripAnsi(
      formatToolCallHeader(
        "edit",
        { path: "src/app.ts" },
        { isRunning: false, isError: false, durationMs: 120, diffAdded: 3, diffRemoved: 1 },
        "",
        richTheme,
      ),
    );
    assert.ok(editHdr.includes("+3") && editHdr.includes("-1"));

    // Bash exit 0: silent (no EXIT 0, short duration hidden); notable duration shown; non-zero shows [ERR N]
    const bashSilent = stripAnsi(
      formatToolCallHeader(
        "bash",
        { command: "npm test" },
        { isRunning: false, isError: false, durationMs: 80, exitCode: 0 },
        "",
        richTheme,
      ),
    );
    assert.ok(!bashSilent.includes("EXIT 0"));
    assert.ok(!bashSilent.includes("ERR"));
    assert.ok(!bashSilent.includes("80ms"));

    const bashNotable = stripAnsi(
      formatToolCallHeader(
        "bash",
        { command: "npm test" },
        { isRunning: false, isError: false, durationMs: 420, exitCode: 0 },
        "",
        richTheme,
      ),
    );
    assert.ok(!bashNotable.includes("EXIT 0"));
    assert.ok(bashNotable.includes("420ms"));

    const bashFail = stripAnsi(
      formatToolCallHeader(
        "bash",
        { command: "npm test" },
        { isRunning: false, isError: true, durationMs: 420, exitCode: 1 },
        "",
        richTheme,
      ),
    );
    assert.ok(bashFail.includes("[ERR 1]"));

    // /hud Optical-Lens Overlay rendering & keyboard shortcuts
    const hudSnap = {
      deckTitle: "PI-DECK",
      terminalId: "t40",
      modelId: "gemini-4-neon",
      provider: "google-vertex",
      thinkingLevel: "high",
      phase: "streaming",
      isWorking: true,
      tokens: 94000,
      contextWindow: 1048576,
      percent: 8.96,
      reserveTokens: 750000,
      compactionEnabled: true,
      tokPerSec: 112,
      cacheHitPct: 96,
      totalCost: 1.48,
      speedHistory: [35, 62, 88, 120, 95, 112],
      liveWorkerCount: 2,
      workers: [
        { role: "scout", status: "working" },
        { role: "implementer", status: "working" },
      ],
      touchedFiles: [{ path: "mod/pi-deck/avionics_viz.js", added: 106, removed: 18 }],
      tiers: [
        { cmdName: "plan", active: true },
        { cmdName: "deep", active: false },
        { cmdName: "exec", active: false },
      ],
    };
    for (const w of [58, 72, 86]) {
      const hudLines = renderHudOverlayLines(hudSnap, w, richTheme);
      assert.ok(hudLines.length >= 12);
      for (const l of hudLines) {
        assert.equal(tuiVisibleWidth(l), w, `hud line width mismatch at ${w}: ${stripAnsi(l)}`);
      }
      assert.ok(hudLines.some((l) => stripAnsi(l).includes("FUEL")));
      assert.ok(hudLines.some((l) => stripAnsi(l).includes("▮SCT ▮IMP")));
      assert.ok(
        hudLines.some((l) =>
          stripAnsi(l).includes("[1] PLAN  [2] DEEP  [3] EXEC   [C] COMPACT   [ESC] CLOSE"),
        ),
        `expected hardware keycap bottom bar at width ${w}`,
      );
      assert.ok(!stripAnsi(hudLines[0]).includes("┌"));
      assert.ok(!hudLines.some((l) => stripAnsi(l).includes("DUTY")), "legacy hudSnap omits duty-cycle bar");
    }

    // /hud v3 Cognitive Phase Duty-Cycle Bar from phaseHistory & precomputed phaseDutyCycle
    const dutyFromHist = computePhaseDutyCycle({
      isWorking: false,
      phaseHistory: [
        { phase: "thinking", startedAt: 0, endedAt: 500 },
        { phase: "tool", startedAt: 500, endedAt: 800, toolName: "read" },
        { phase: "streaming", startedAt: 800, endedAt: 1000 },
      ],
    });
    assert.deepEqual(dutyFromHist, { thinkPct: 50, toolPct: 30, streamPct: 20 });

    const taggedHudTheme = {
      fg: (c, t) => `<${c}:${t}>`,
      bold: (t) => t,
    };
    const hudWithDuty = {
      ...hudSnap,
      phaseHistory: [
        { phase: "thinking", startedAt: 0, endedAt: 500 },
        { phase: "tool", startedAt: 500, endedAt: 800, toolName: "edit" },
        { phase: "streaming", startedAt: 800, endedAt: 1000 },
      ],
    };
    for (const w of [50, 58, 72, 86]) {
      const lines = renderHudOverlayLines(hudWithDuty, w, richTheme);
      for (const l of lines) {
        assert.equal(tuiVisibleWidth(l), w, `hud duty line width mismatch at ${w}: ${stripAnsi(l)}`);
      }
      const dutyIdx = lines.findIndex((l) => stripAnsi(l).includes("DUTY"));
      assert.ok(dutyIdx > 0, `expected DUTY legend row at width ${w}`);
      const legendPlain = stripAnsi(lines[dutyIdx]);
      assert.ok(legendPlain.includes("THINK 50%"));
      assert.ok(legendPlain.includes("TOOL 30%"));
      assert.ok(legendPlain.includes("STREAM 20%"));
      const barPlain = stripAnsi(lines[dutyIdx + 1]);
      assert.ok(barPlain.includes("█") && barPlain.includes("▓"));
    }
    const taggedDutyLines = renderHudOverlayLines(
      { ...hudSnap, phaseDutyCycle: { thinkPct: 40, toolPct: 35, streamPct: 25 } },
      200,
      taggedHudTheme,
    );
    const barTagged = taggedDutyLines[taggedDutyLines.findIndex((l) => l.includes("DUTY")) + 1];
    assert.ok(barTagged.includes("<accent:█"));
    assert.ok(barTagged.includes("<mdCode:▓"));
    assert.ok(barTagged.includes("<warning:█"));

    let actionResult = undefined;
    const overlay = new TacticalHudOverlay({
      getSnapshot: () => hudSnap,
      theme: richTheme,
      keybindings: { matches: () => false },
      done: (a) => {
        actionResult = a;
      },
    });
    overlay.handleInput("2");
    assert.deepEqual(actionResult, { type: "tier", cmdName: "deep" });
    overlay.handleInput("c");
    assert.deepEqual(actionResult, { type: "compact" });
    overlay.handleInput("q");
    assert.equal(actionResult, null);

    // End-to-end /hud command handler via piDeckBridgeExtension (verifies real touchedStore.snapshot() shape)
    const regCommands = new Map();
    const fakePi = {
      on() {},
      registerCommand(name, def) {
        regCommands.set(name, def);
      },
      registerToolRenderer() {},
      registerEntryRenderer() {},
      appendEntry() {},
      sendUserMessage: async () => {},
      setModel: async () => true,
      setThinkingLevel() {},
    };
    piDeckBridgeExtension(fakePi);
    const hudCmd = regCommands.get("hud");
    assert.ok(hudCmd, "hud command should be registered");
    let renderedHudLines = [];
    await hudCmd.handler("", {
      mode: "tui",
      cwd: tmpRoot,
      isProjectTrusted: () => false,
      model: { provider: "google-vertex", id: "gemini-4-neon", contextWindow: 1000000 },
      thinkingLevel: "high",
      sessionManager: { getBranch: () => [] },
      getContextUsage: () => ({ tokens: 120000, contextWindow: 1000000, percent: 12 }),
      compact() {},
      ui: {
        notify() {},
        custom: async (factory) => {
          let resolved;
          const comp = factory(
            { requestRender() {} },
            richTheme,
            { matches: () => false },
            (val) => {
              resolved = val;
            },
          );
          renderedHudLines = comp.render(76);
          comp.handleInput("q");
          return resolved;
        },
      },
    });
    assert.ok(renderedHudLines.length >= 10);
    for (const l of renderedHudLines) {
      assert.equal(tuiVisibleWidth(l), 76);
    }
  });

  await test("HarnessStore & parseBridgeCommand support inproc activity parsing, phaseHistory, usage, overlay/CL/verify/bundle & dispatch runtime", async () => {
    const cmd1 = parseBridgeCommand(
      JSON.stringify({
        id: "c_rt",
        type: "dispatch_role",
        roleId: "implementer",
        task: "Refactor effect clock",
        runtime: "inproc",
        isolation: "overlay",
        waitMode: "sync",
      }),
    );
    assert.equal(cmd1?.type, "dispatch_role");
    assert.equal(cmd1?.runtime, "inproc");
    assert.equal(cmd1?.isolation, "overlay");

    const cmd2 = parseBridgeCommand(
      JSON.stringify({
        id: "c_bdl",
        type: "apply_bundle",
        bundleId: "bundle-9f2a",
        changelist: "71252",
      }),
    );
    assert.deepEqual(cmd2, {
      id: "c_bdl",
      type: "apply_bundle",
      bundleId: "bundle-9f2a",
      changelist: "71252",
    });
    assert.equal(
      parseBridgeCommand(JSON.stringify({ id: "bad", type: "apply_bundle", bundleId: "../evil" })),
      null,
    );

    const store = new HarnessStore();
    const callId = "call_inproc_rich";
    store.onDispatchStart(
      callId,
      {
        nodes: [
          { id: "n1", role: "scout", title: "ef-audit-sched-clock", task: "Audit clock" },
          { id: "n2", role: "implementer", title: "ef-audit-fix", task: "Fix clock", dependsOn: ["n1"] },
        ],
        verify: ["npm test"],
      },
      parentCwd,
      false,
    );
    store.onDispatchUpdate(callId, {
      details: {
        verifyStatus: "Auto-repair #1/2 (read Clock.cs)",
        terminals: [
          {
            id: "n1",
            address: "inproc:n1",
            status: "running",
            activity: "read EffectProcessStepBase.cs",
            turn: 2,
            startedAt: 1000,
            usage: { cost: 0.042, contextPercent: 18.5, contextTokens: 185000, contextWindow: 1000000, tokPerSec: 84.5 },
          },
          {
            id: "n2",
            address: "inproc:n2",
            status: "awaiting_flush",
            turn: 3,
            startedAt: 2000,
            modifiedFilesCount: 2,
          },
        ],
      },
    });
    const [r1, r2] = store.snapshot();
    assert.equal(r1.cockpit?.activeTool?.name, "read");
    assert.equal(r1.cockpit?.activeTool?.target, "EffectProcessStepBase.cs");
    assert.equal(r1.usage?.cost, 0.042);
    assert.equal(r1.usage?.contextPercent, 18.5);
    assert.ok(Array.isArray(r1.phaseHistory) && r1.phaseHistory.length === 1);
    assert.ok(Array.isArray(r1.activityLog) && r1.activityLog.length === 1);
    assert.deepEqual(r2.dependsOn, ["n1"]);
    assert.equal(r2.verifyStatus, "Auto-repair #1/2 (read Clock.cs)");
    assert.equal(r2.modifiedFilesCount, 2);

    store.onDispatchEnd(
      callId,
      {
        details: {
          changelist: "71252",
          bundleId: "bundle-9f2a",
          flushError: "P4 auth expired",
          conflicts: [{ relPath: "Assets/Clock.cs", summary: "Overlapping edit" }],
          verify: [{ passed: false, repairTurnsUsed: 2, failedCommand: "npm test", failureOutput: "AssertionError" }],
          workers: [
            {
              id: "n1",
              role: "scout",
              runtime: "inproc",
              status: "completed",
              reportStatus: "blocked",
              turns: 2,
              usage: { cost: 0.055, contextPercent: 21 },
              report: "Need clarification",
            },
            {
              id: "n2",
              role: "implementer",
              runtime: "inproc",
              isolation: "overlay",
              status: "completed",
              turns: 4,
              modifiedFiles: ["Assets/Clock.cs", "Assets/Pool.cs"],
              usage: { cost: 0.12, contextPercent: 34 },
              report: "Patched 2 files",
            },
          ],
        },
      },
      false,
      5000,
      parentCwd,
      false,
    );
    assert.equal(r1.reportStatus, "blocked");
    assert.equal(r2.changelist, "71252");
    assert.equal(r2.bundleId, "bundle-9f2a");
    assert.equal(r2.bundlePending, true);
    assert.equal(r2.verifySummary?.passed, false);
    assert.equal(r2.verifySummary?.repairTurnsUsed, 2);
    assert.equal(r2.conflicts?.length, 1);
    assert.deepEqual(r2.modifiedFiles, ["Assets/Clock.cs", "Assets/Pool.cs"]);
  });

  // Loaded Skills Tracking: SkillTracker unit tests
  await test("SkillTracker handles catalog sync, read full/partial/multi-chunk, refsRead, slash/xml, compaction, and branch rebuild", () => {
    assert.equal(canonicalSkillName("skill:herdr-core:2"), "herdr-core");
    assert.equal(canonicalSkillName("lark-doc"), "lark-doc");
    assert.equal(
      normalizeSkillPath("C:\\Users\\Think\\.pi\\skills\\herdr-core\\SKILL.md"),
      normalizeSkillPath("/c/Users/Think/.pi/skills/herdr-core/SKILL.md"),
    );
    assert.equal(
      normalizeSkillPath("./skills/foo/SKILL.md", "C:\\proj"),
      normalizeSkillPath("c:/proj/skills/foo/SKILL.md"),
    );
    assert.equal(detectReadTruncated("[120 more lines in file. Use offset=51 to continue.]"), true);
    assert.equal(detectReadTruncated("Showing lines 1-50 of 120"), true);
    assert.equal(detectReadTruncated("Showing lines 1-120 of 120"), false);
    assert.equal(detectReadTruncated("Output truncated to 50KB"), true);
    assert.equal(detectReadTruncated("# Complete skill doc"), false);

    const tracker = new SkillTracker();
    tracker.syncCatalogFromCommands([
      {
        name: "skill:herdr-core:1",
        description: "Orchestrate workers safely",
        source: "skill",
        sourceInfo: {
          path: "C:\\Users\\Think\\.pi\\skills\\herdr-core\\SKILL.md",
          baseDir: "C:\\Users\\Think\\.pi\\skills\\herdr-core",
          scope: "user",
        },
      },
      {
        name: "non-skill-cmd",
        source: "extension",
      },
    ]);
    tracker.syncCatalogFromSystemPrompt([
      {
        name: "lark-doc",
        description: "Lark document automation " + "x".repeat(160),
        filePath: "c:/Users/Think/.pi/skills/lark-doc/SKILL.md",
      },
      {
        name: "p4-helper",
        path: "/c/proj/.pi/skills/p4-helper/SKILL.md",
        scope: "project",
      },
    ]);

    const catSnap = tracker.snapshot();
    assert.equal(catSnap.availableCount, 3);
    assert.equal(catSnap.fullCount, 0);
    assert.equal(catSnap.partialCount, 0);
    assert.equal(catSnap.compactedCount, 0);
    assert.equal(catSnap.available[0].name, "herdr-core");
    assert.equal(catSnap.available[1].name, "lark-doc");
    assert.ok(catSnap.available[1].description.length <= 140);
    assert.equal(catSnap.available[2].name, "p4-helper");

    // Partial read then multi-chunk read to EOF upgrades to full
    const r1 = tracker.recordReadToolEnd({
      path: "/c/Users/Think/.pi/skills/herdr-core/SKILL.md",
      offset: 1,
      limit: 50,
      resultText: "# Herdr\n[80 more lines in file. Use offset=51 to continue.]",
      isError: false,
      now: 100,
    });
    assert.deepEqual(r1, { skillName: "herdr-core", status: "partial", isSkillFile: true });
    assert.equal(tracker.snapshot().partialCount, 1);

    // Supporting ref read inside loaded skill baseDir
    const ref1 = tracker.recordReadToolEnd({
      path: "C:\\Users\\Think\\.pi\\skills\\herdr-core\\refs\\usage.md",
      resultText: "usage guide",
      isError: false,
      now: 110,
    });
    assert.deepEqual(ref1, { skillName: "herdr-core", status: "partial", isSkillFile: false });
    // Duplicate ref is ignored
    assert.equal(
      tracker.recordReadToolEnd({
        path: "c:/Users/Think/.pi/skills/herdr-core/refs/usage.md",
        resultText: "usage guide",
        isError: false,
        now: 115,
      }),
      null,
    );

    // Second chunk reaches EOF -> upgrades to full!
    const r2 = tracker.recordReadToolEnd({
      path: "C:\\Users\\Think\\.pi\\skills\\herdr-core\\SKILL.md",
      offset: 51,
      limit: 100,
      resultText: "## End of doc",
      isError: false,
      now: 120,
    });
    assert.deepEqual(r2, { skillName: "herdr-core", status: "full", isSkillFile: true });
    // Already-full must never downgrade on subsequent partial read
    const r3 = tracker.recordReadToolEnd({
      path: "C:\\Users\\Think\\.pi\\skills\\herdr-core\\SKILL.md",
      offset: 1,
      limit: 10,
      resultText: "Showing lines 1-10 of 120",
      isError: false,
      now: 130,
    });
    assert.equal(r3?.status, "full");
    assert.deepEqual(tracker.snapshot().loaded[0].refsRead, ["refs/usage.md"]);

    // Fallback SKILL.md outside catalog
    const rFallback = tracker.recordReadToolEnd({
      path: "/tmp/custom-skills/my-custom/SKILL.md",
      resultText: "# Custom",
      isError: false,
      now: 140,
    });
    assert.deepEqual(rFallback, { skillName: "my-custom", status: "full", isSkillFile: true });

    // Error read returns null
    assert.equal(
      tracker.recordReadToolEnd({
        path: "/tmp/custom-skills/broken/SKILL.md",
        resultText: "ENOENT",
        isError: true,
        now: 145,
      }),
      null,
    );

    // Slash input
    assert.equal(tracker.recordSlashInput("/skill:lark-doc summarize this", 150), true);
    assert.equal(tracker.getLoadedStatus("lark-doc"), "full");
    assert.equal(tracker.recordSlashInput("not a skill command", 151), false);

    // Compaction marks full & partial as compacted and preserves refsRead
    assert.equal(tracker.markCompacted(), true);
    const cmpSnap = tracker.snapshot();
    assert.equal(cmpSnap.fullCount, 0);
    assert.equal(cmpSnap.partialCount, 0);
    assert.equal(cmpSnap.compactedCount, 3);
    const herdrCmp = cmpSnap.loaded.find((x) => x.name === "herdr-core");
    assert.deepEqual(herdrCmp?.refsRead, ["refs/usage.md"]);

    // Post-compaction partial read resets status to partial, full read upgrades back to full
    const postPartial = tracker.recordReadToolEnd({
      path: "C:\\Users\\Think\\.pi\\skills\\herdr-core\\SKILL.md",
      offset: 1,
      limit: 20,
      resultText: "Showing lines 1-20 of 100",
      isError: false,
      now: 200,
    });
    assert.equal(postPartial?.status, "partial");

    // Branch rebuild replays user <skill>, assistant read toolCall, toolResult, and compaction
    tracker.rebuildFromBranch(
      [
        {
          type: "message",
          timestamp: 1000,
          message: {
            role: "user",
            content: [{ type: "text", text: '<skill name="p4-helper" location="/c/proj/.pi/skills/p4-helper/SKILL.md">\nbody\n</skill>' }],
          },
        },
        {
          type: "compaction",
          timestamp: 1500,
        },
        {
          type: "message",
          timestamp: 2000,
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc_r1",
                name: "read",
                arguments: { path: "c:/Users/Think/.pi/skills/herdr-core/SKILL.md" },
              },
              {
                type: "toolCall",
                id: "tc_r2",
                name: "read",
                arguments: { path: "c:/Users/Think/.pi/skills/lark-doc/SKILL.md", offset: 1, limit: 30 },
              },
            ],
          },
        },
        {
          type: "message",
          timestamp: 2100,
          message: {
            role: "toolResult",
            toolCallId: "tc_r1",
            toolName: "read",
            content: [{ type: "text", text: "# full herdr doc" }],
            isError: false,
          },
        },
        {
          type: "message",
          timestamp: 2200,
          message: {
            role: "toolResult",
            toolCallId: "tc_r2",
            toolName: "read",
            content: [{ type: "text", text: "[50 more lines in file]" }],
            isError: false,
          },
        },
      ],
      "C:\\proj",
    );
    const rebuilt = tracker.snapshot();
    assert.equal(rebuilt.fullCount, 1);
    assert.equal(rebuilt.partialCount, 1);
    assert.equal(rebuilt.compactedCount, 1);
    assert.deepEqual(
      rebuilt.loaded.map((x) => [x.name, x.status]),
      [
        ["herdr-core", "full"],
        ["lark-doc", "partial"],
        ["p4-helper", "compacted"],
      ],
    );
  });

  // Loaded Skills UI: formatHeaderLines, formatToolCallHeader, renderHudOverlayLines
  await test("Cockpit TUI & /hud render loaded skills cleanly with exact widths", () => {
    const plainTheme = { fg: (_c, s) => s };
    const baseHeader = {
      deckTitle: "GRAY'S CONTROL CENTER",
      isSubagent: false,
      terminalId: "t3x",
      activeTier: "plan",
      cwd: parentCwd,
      gitBranch: "main",
      modelId: "gemini-helium",
      thinkingLevel: "high",
    };

    // 0 skills -> Dark Cockpit silence
    const h0 = formatHeaderLines({ ...baseHeader, loadedSkills: [] }, 100, plainTheme)[0];
    assert.equal(tuiVisibleWidth(h0), 100);
    assert.ok(!h0.includes("❖") && !h0.includes("◈") && !h0.includes("◇"));

    // 1 full skill
    const h1 = formatHeaderLines(
      { ...baseHeader, loadedSkills: [{ name: "herdr-core", status: "full", via: "read", filePath: "", loadedAt: 1 }] },
      110,
      plainTheme,
    )[0];
    assert.equal(tuiVisibleWidth(h1), 110);
    assert.ok(h1.includes("❖ herdr-core"));

    // 2 full skills
    const h2 = formatHeaderLines(
      {
        ...baseHeader,
        loadedSkills: [
          { name: "herdr-core", status: "full", via: "read", filePath: "", loadedAt: 2 },
          { name: "lark-doc", status: "full", via: "command", filePath: "", loadedAt: 1 },
        ],
      },
      120,
      plainTheme,
    )[0];
    assert.equal(tuiVisibleWidth(h2), 120);
    assert.ok(h2.includes("❖ herdr-core · lark-doc"));

    // 3 full skills -> ❖ newest +2
    const h3 = formatHeaderLines(
      {
        ...baseHeader,
        loadedSkills: [
          { name: "herdr-core", status: "full", via: "read", filePath: "", loadedAt: 3 },
          { name: "lark-doc", status: "full", via: "command", filePath: "", loadedAt: 2 },
          { name: "p4-helper", status: "full", via: "read", filePath: "", loadedAt: 1 },
        ],
      },
      110,
      plainTheme,
    )[0];
    assert.equal(tuiVisibleWidth(h3), 110);
    assert.ok(h3.includes("❖ herdr-core +2"));

    // Narrow width graceful degradation (exact width held)
    const hNarrow = formatHeaderLines(
      {
        ...baseHeader,
        loadedSkills: [
          { name: "herdr-core", status: "full", via: "read", filePath: "", loadedAt: 2 },
          { name: "lark-doc", status: "full", via: "command", filePath: "", loadedAt: 1 },
        ],
      },
      52,
      plainTheme,
    )[0];
    assert.equal(tuiVisibleWidth(hNarrow), 52);

    // Partial & Compacted fallback glyphs
    const hPart = formatHeaderLines(
      { ...baseHeader, loadedSkills: [{ name: "herdr-core", status: "partial", via: "read", filePath: "", loadedAt: 1 }] },
      110,
      plainTheme,
    )[0];
    assert.ok(hPart.includes("◈ herdr-core"));
    const hCmp = formatHeaderLines(
      { ...baseHeader, loadedSkills: [{ name: "herdr-core", status: "compacted", via: "read", filePath: "", loadedAt: 1 }] },
      110,
      plainTheme,
    )[0];
    assert.ok(hCmp.includes("◇ 1"));

    // formatToolCallHeader skill cartridge headers
    const skRun = formatToolCallHeader(
      "read",
      { path: "C:/skills/herdr-core/SKILL.md" },
      { isRunning: true, isError: false, durationMs: undefined },
      parentCwd,
      plainTheme,
    );
    assert.equal(skRun, "▍ ◢ [SKILL] herdr-core");

    const skFull = formatToolCallHeader(
      "read",
      { path: "C:/skills/herdr-core/SKILL.md" },
      { isRunning: false, isError: false, durationMs: 38 },
      parentCwd,
      plainTheme,
    );
    assert.equal(skFull, "▍ ❖ [SKILL] herdr-core · FULL · 38ms");

    const skPart = formatToolCallHeader(
      "read",
      { path: "C:/skills/herdr-core/SKILL.md" },
      { isRunning: false, isError: false, durationMs: 45, skillMeta: { name: "herdr-core", status: "partial" } },
      parentCwd,
      plainTheme,
    );
    assert.equal(skPart, "▍ ◇ [SKILL] herdr-core · PARTIAL · 45ms");

    // renderHudOverlayLines SKILLS section across [50, 58, 72, 86]
    const hudSnap = {
      deckTitle: "GRAY'S CONTROL CENTER",
      terminalId: "t3x",
      modelId: "gemini-helium",
      provider: "google-vertex",
      thinkingLevel: "high",
      phase: "streaming",
      isWorking: true,
      tokens: 180000,
      contextWindow: 1000000,
      percent: 18,
      reserveTokens: 40000,
      compactionEnabled: true,
      tokPerSec: 75,
      cacheHitPct: 92,
      totalCost: 2.34,
      speedHistory: [40, 55, 68, 75],
      phaseHistory: [{ phase: "thinking", startedAt: 1000, endedAt: 2000 }],
      liveWorkerCount: 0,
      touchedFiles: [],
      tiers: [{ cmdName: "plan", active: true }],
      skills: {
        availableCount: 8,
        fullCount: 2,
        partialCount: 1,
        compactedCount: 1,
        loaded: [
          { name: "herdr-core", status: "full", via: "read", filePath: "", loadedAt: 4 },
          { name: "lark-doc", status: "full", via: "command", filePath: "", loadedAt: 3 },
          { name: "p4-helper", status: "partial", via: "read", filePath: "", loadedAt: 2 },
          { name: "unity-audio", status: "compacted", via: "read", filePath: "", loadedAt: 1 },
        ],
        available: [],
      },
    };
    for (const width of [50, 58, 72, 86]) {
      const lines = renderHudOverlayLines(hudSnap, width, plainTheme);
      const skillsHeader = lines.find((l) => l.includes("SKILLS"));
      assert.ok(skillsHeader, `SKILLS header missing at width ${width}`);
      assert.ok(skillsHeader.includes("2 / 8"));
      assert.ok(skillsHeader.includes("1 PART"));
      assert.ok(skillsHeader.includes("1 CMP"));
      const chipRow = lines.find((l) => l.includes("❖ herdr-core"));
      assert.ok(chipRow, `SKILLS chip row missing at width ${width}`);
      for (const l of lines) {
        assert.equal(tuiVisibleWidth(l), width, `HUD line width ${tuiVisibleWidth(l)} !== ${width}: ${l}`);
      }
    }
  });

  await test("piDeckBridgeExtension records completed inproc workers into cost-ledger.json", async () => {
    const prevTerm = process.env.HC_TERMINAL_ID;
    const prevParent = process.env.HC_PARENT_TERMINAL_ID;
    const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
    const ledgerAgentDir = path.join(tmpRoot, "inproc-ledger-agent");
    fs.mkdirSync(ledgerAgentDir, { recursive: true });
    process.env.PI_CODING_AGENT_DIR = ledgerAgentDir;
    process.env.HC_TERMINAL_ID = "t_main_inproc";
    delete process.env.HC_PARENT_TERMINAL_ID;

    const handlers = new Map();
    const fakePi = {
      on: (name, fn) => {
        handlers.set(name, fn);
      },
      registerCommand() {},
      registerToolRenderer() {},
      appendEntry() {},
      setModel: async () => true,
      setThinkingLevel() {},
      getThinkingLevel: () => "high",
      sendUserMessage() {},
      exec: async () => ({ code: 0, stdout: "", stderr: "" }),
    };

    const fakeCtx = {
      cwd: parentCwd,
      mode: "print",
      hasUI: false,
      model: { provider: "google-vertex", id: "gemini-4-neon", contextWindow: 1000000 },
      thinkingLevel: "high",
      getContextUsage: () => ({ tokens: 20000, contextWindow: 1000000, percent: 2 }),
      sessionManager: {
        getSessionId: () => "sess-parent-inproc",
        getSessionName: () => "Parent Session",
        getBranch: () => [],
      },
      modelRegistry: { getAll: () => [] },
      isIdle: () => true,
      abort() {},
    };

    try {
      piDeckBridgeExtension(fakePi);
      await handlers.get("session_start")?.({}, fakeCtx);

      await handlers.get("tool_execution_start")?.(
        {
          toolCallId: "tc-inproc-batch",
          toolName: "herdr_dispatch",
          args: {
            nodes: [
              { id: "r1", role: "reviewer", task: "audit 1" },
              { id: "r2", role: "scout", task: "scan 2" },
            ],
          },
        },
        fakeCtx,
      );

      await handlers.get("tool_execution_end")?.(
        {
          toolCallId: "tc-inproc-batch",
          toolName: "herdr_dispatch",
          isError: false,
          durationMs: 12000,
          result: {
            details: {
              status: "completed",
              workers: [
                {
                  id: "r1",
                  status: "completed",
                  runtime: "inproc",
                  role: "reviewer",
                  terminal: "review",
                  address: "inproc:r1",
                  tier: "plan",
                  model: "google-vertex/gemini-4-neon:medium",
                  title: "audit-r1",
                  startedAt: 1798700000000,
                  finishedAt: 1798700009000,
                  durationMs: 9000,
                  turns: 4,
                  usage: {
                    cost: 0.42,
                    contextPercent: 8,
                    contextTokens: 80000,
                    contextWindow: 1000000,
                    outputTokens: 3200,
                    totalTokens: 92000,
                    cacheHitPct: 85,
                  },
                  report: "ok",
                },
                {
                  id: "r2",
                  status: "completed",
                  runtime: "inproc",
                  role: "scout",
                  terminal: "scout",
                  address: "inproc:r2",
                  tier: "lite",
                  model: "google-vertex/gemini-helium:medium",
                  startedAt: 1798700000100,
                  finishedAt: 1798700005100,
                  durationMs: 5000,
                  turns: 3,
                  usage: {
                    cost: 0.11,
                    contextPercent: 3,
                    contextTokens: 30000,
                    contextWindow: 1000000,
                    outputTokens: 1200,
                    totalTokens: 34000,
                    cacheHitPct: 79,
                  },
                  report: "ok",
                },
              ],
            },
          },
        },
        fakeCtx,
      );

      const ledgerFile = path.join(ledgerAgentDir, "herdr-telemetry", "cost-ledger.json");
      assert.ok(fs.existsSync(ledgerFile), "cost-ledger.json should be written");
      const doc = JSON.parse(fs.readFileSync(ledgerFile, "utf8"));
      const inprocEntries = doc.entries.filter((e) => e.isSubagent && e.terminalId.startsWith("inproc:"));
      assert.equal(inprocEntries.length, 2, `Expected 2 inproc entries, got ${JSON.stringify(doc.entries)}`);

      const r1 = inprocEntries.find((e) => e.role === "reviewer");
      assert.ok(r1);
      assert.equal(r1.parentAddress, "t_main_inproc");
      assert.equal(r1.provider, "google-vertex");
      assert.equal(r1.modelId, "gemini-4-neon");
      assert.equal(r1.tierId, "plan");
      assert.equal(r1.turns, 4);
      assert.equal(r1.tokens, 92000);
      assert.equal(r1.cost, 0.42);
      assert.equal(r1.cacheHitPct, 85);
      assert.equal(r1.sessionName, "audit-r1");

      const r2 = inprocEntries.find((e) => e.role === "scout");
      assert.ok(r2);
      assert.equal(r2.provider, "google-vertex");
      assert.equal(r2.modelId, "gemini-helium");
      assert.equal(r2.tokens, 34000);
      assert.equal(r2.cost, 0.11);
      assert.equal(r2.cacheHitPct, 79);
    } finally {
      await handlers.get("session_shutdown")?.({}, fakeCtx);
      if (prevTerm === undefined) delete process.env.HC_TERMINAL_ID;
      else process.env.HC_TERMINAL_ID = prevTerm;
      if (prevParent === undefined) delete process.env.HC_PARENT_TERMINAL_ID;
      else process.env.HC_PARENT_TERMINAL_ID = prevParent;
      if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
    }
  });

  console.log(results.join("\n"));
  console.log(`\nALL ${results.length} TESTS PASSED`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
