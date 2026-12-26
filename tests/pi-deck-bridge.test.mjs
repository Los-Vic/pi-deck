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
    "export const visibleWidth = (s) => String(s).length;\nexport const truncateToWidth = (s, w) => (String(s).length > w ? String(s).slice(0, w) : String(s));\n",
  );
const piAgentStubUrl = "data:text/javascript,export {};\n";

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
  writeSubagentTouchedSpool,
  getTelemetryDir,
  safeTerminalFileId,
  cleanupStaleTelemetryFiles,
} = await import(
  pathToFileURL(path.join(extDir, "herdr-bridge.ts")).href
);
const { HarnessStore } = await import(pathToFileURL(path.join(extDir, "harness-store.ts")).href);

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

  console.log(results.join("\n"));
  console.log(`\nALL ${results.length} TESTS PASSED`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
