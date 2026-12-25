import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

export interface DiffStats {
  added: number;
  removed: number;
}

export interface ComputedDiff extends DiffStats {
  patch: string;
  identical: boolean;
}

const CONTEXT_LINES = 3;
const MAX_LCS_CELLS = 1_200_000;

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  // Drop trailing empty element caused by final newline so line counts match git diff
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

export function isProbablyBinary(text: string): boolean {
  const sample = text.slice(0, 8192);
  return sample.includes("\0");
}

type EditOp =
  | { kind: "equal"; oldLine: number; newLine: number; text: string }
  | { kind: "delete"; oldLine: number; text: string }
  | { kind: "insert"; newLine: number; text: string };

/**
 * Compute unified diff + exact added/removed counts with prefix/suffix trimming
 * and a bounded LCS matrix so large files never stall the TUI thread.
 */
export function computeUnifiedDiff(
  labelPath: string,
  oldContent: string | null,
  newContent: string | null,
): ComputedDiff {
  if (oldContent === newContent) {
    return { added: 0, removed: 0, patch: "", identical: true };
  }

  if ((oldContent && isProbablyBinary(oldContent)) || (newContent && isProbablyBinary(newContent))) {
    return {
      added: 0,
      removed: 0,
      patch: `Binary file ${labelPath} changed`,
      identical: false,
    };
  }

  const oldLines = oldContent === null ? [] : splitLines(oldContent);
  const newLines = newContent === null ? [] : splitLines(newContent);

  if (oldContent !== null && newContent !== null && oldLines.length === newLines.length) {
    let same = true;
    for (let i = 0; i < oldLines.length; i++) {
      if (oldLines[i] !== newLines[i]) {
        same = false;
        break;
      }
    }
    if (same) {
      return { added: 0, removed: 0, patch: "", identical: true };
    }
  }

  // Fast path: newly created file
  if (oldContent === null) {
    const added = newLines.length;
    const header = [
      `--- /dev/null`,
      `+++ b/${labelPath}`,
      added > 0 ? `@@ -0,0 +1,${added} @@` : `@@ -0,0 +0,0 @@`,
      ...newLines.map((l) => `+${l}`),
    ];
    return { added, removed: 0, patch: header.join("\n"), identical: false };
  }

  // Fast path: deleted file
  if (newContent === null) {
    const removed = oldLines.length;
    const header = [
      `--- a/${labelPath}`,
      `+++ /dev/null`,
      removed > 0 ? `@@ -1,${removed} +0,0 @@` : `@@ -0,0 +0,0 @@`,
      ...oldLines.map((l) => `-${l}`),
    ];
    return { added: 0, removed, patch: header.join("\n"), identical: false };
  }

  // Trim common prefix & suffix
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > prefix && newEnd > prefix && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }

  const midOld = oldLines.slice(prefix, oldEnd);
  const midNew = newLines.slice(prefix, newEnd);
  const n = midOld.length;
  const m = midNew.length;

  const ops: EditOp[] = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ kind: "equal", oldLine: i + 1, newLine: i + 1, text: oldLines[i]! });
  }

  if (n === 0) {
    for (let j = 0; j < m; j++) {
      ops.push({ kind: "insert", newLine: prefix + j + 1, text: midNew[j]! });
    }
  } else if (m === 0) {
    for (let i = 0; i < n; i++) {
      ops.push({ kind: "delete", oldLine: prefix + i + 1, text: midOld[i]! });
    }
  } else if (n * m <= MAX_LCS_CELLS) {
    // Exact LCS over trimmed middle window
    const width = m + 1;
    const dp = new Int32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      const rowOffset = i * width;
      const nextRowOffset = (i + 1) * width;
      const oLine = midOld[i];
      for (let j = m - 1; j >= 0; j--) {
        if (oLine === midNew[j]) {
          dp[rowOffset + j] = dp[nextRowOffset + j + 1]! + 1;
        } else {
          const down = dp[nextRowOffset + j]!;
          const right = dp[rowOffset + j + 1]!;
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midOld[i] === midNew[j]) {
        ops.push({
          kind: "equal",
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
          text: midOld[i]!,
        });
        i++;
        j++;
      } else if (dp[(i + 1) * width + j]! >= dp[i * width + j + 1]!) {
        ops.push({ kind: "delete", oldLine: prefix + i + 1, text: midOld[i]! });
        i++;
      } else {
        ops.push({ kind: "insert", newLine: prefix + j + 1, text: midNew[j]! });
        j++;
      }
    }
    while (i < n) {
      ops.push({ kind: "delete", oldLine: prefix + i + 1, text: midOld[i]! });
      i++;
    }
    while (j < m) {
      ops.push({ kind: "insert", newLine: prefix + j + 1, text: midNew[j]! });
      j++;
    }
  } else {
    // Fallback linear hash-anchor diff for huge mid-sections (> ~1100x1100 changed block)
    for (let i = 0; i < n; i++) {
      ops.push({ kind: "delete", oldLine: prefix + i + 1, text: midOld[i]! });
    }
    for (let j = 0; j < m; j++) {
      ops.push({ kind: "insert", newLine: prefix + j + 1, text: midNew[j]! });
    }
  }

  const suffixCount = oldLines.length - oldEnd;
  for (let k = 0; k < suffixCount; k++) {
    ops.push({
      kind: "equal",
      oldLine: oldEnd + k + 1,
      newLine: newEnd + k + 1,
      text: oldLines[oldEnd + k]!,
    });
  }

  let added = 0;
  let removed = 0;
  const changeIndices: number[] = [];
  for (let idx = 0; idx < ops.length; idx++) {
    const op = ops[idx]!;
    if (op.kind === "insert") {
      added++;
      changeIndices.push(idx);
    } else if (op.kind === "delete") {
      removed++;
      changeIndices.push(idx);
    }
  }

  if (changeIndices.length === 0) {
    return { added: 0, removed: 0, patch: "", identical: true };
  }

  // Group into unified hunks with CONTEXT_LINES
  const hunks: Array<{ start: number; end: number }> = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - CONTEXT_LINES);
    const end = Math.min(ops.length - 1, idx + CONTEXT_LINES);
    const prev = hunks[hunks.length - 1];
    if (prev && start <= prev.end + 1) {
      prev.end = Math.max(prev.end, end);
    } else {
      hunks.push({ start, end });
    }
  }

  const out: string[] = [`--- a/${labelPath}`, `+++ b/${labelPath}`];
  for (const hunk of hunks) {
    let oldStart = 0;
    let oldCount = 0;
    let newStart = 0;
    let newCount = 0;
    const body: string[] = [];

    for (let idx = hunk.start; idx <= hunk.end; idx++) {
      const op = ops[idx]!;
      if (op.kind === "equal") {
        if (oldStart === 0) oldStart = op.oldLine;
        if (newStart === 0) newStart = op.newLine;
        oldCount++;
        newCount++;
        body.push(` ${op.text}`);
      } else if (op.kind === "delete") {
        if (oldStart === 0) oldStart = op.oldLine;
        oldCount++;
        body.push(`-${op.text}`);
      } else {
        if (newStart === 0) newStart = op.newLine;
        newCount++;
        body.push(`+${op.text}`);
      }
    }
    if (oldStart === 0) oldStart = 1;
    if (newStart === 0) newStart = 1;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, ...body);
  }

  return { added, removed, patch: out.join("\n"), identical: false };
}

export function parsePatchStats(patch: string): DiffStats {
  let added = 0;
  let removed = 0;
  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) added++;
    else if (line.startsWith("-")) removed++;
  }
  return { added, removed };
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;

/**
 * Render unified diff lines with aligned dual gutter line numbers & semantic theme colors.
 */
export function renderStyledPatchLines(patch: string, width: number, theme: Theme): string[] {
  if (!patch.trim()) {
    return [theme.fg("muted", "  No textual differences.")];
  }

  const rawLines = patch.replace(/\r\n/g, "\n").split("\n");
  const styled: string[] = [];
  let oldLn = 0;
  let newLn = 0;
  const showGutter = width >= 48;

  for (const raw of rawLines) {
    const clean = raw.replace(/\t/g, "  ");
    if (clean.startsWith("---") || clean.startsWith("+++") || clean.startsWith("diff ") || clean.startsWith("index ")) {
      styled.push(truncateToWidth(theme.fg("dim", ` ${clean}`), width, "…"));
      continue;
    }

    const hunkMatch = HUNK_RE.exec(clean);
    if (hunkMatch) {
      oldLn = Number.parseInt(hunkMatch[1]!, 10);
      newLn = Number.parseInt(hunkMatch[2]!, 10);
      if (styled.length > 0) styled.push("");
      styled.push(truncateToWidth(theme.fg("accent", ` ${clean}`), width, "…"));
      continue;
    }

    if (clean.startsWith("+")) {
      const gutter = showGutter
        ? theme.fg("dim", `${"".padStart(4)} ${String(newLn).padStart(4)} `)
        : " ";
      newLn++;
      const prefixWidth = visibleWidth(gutter);
      const body = truncateToWidth(clean, Math.max(1, width - prefixWidth), "…");
      styled.push(gutter + theme.fg("toolDiffAdded", body));
    } else if (clean.startsWith("-")) {
      const gutter = showGutter
        ? theme.fg("dim", `${String(oldLn).padStart(4)} ${"".padStart(4)} `)
        : " ";
      oldLn++;
      const prefixWidth = visibleWidth(gutter);
      const body = truncateToWidth(clean, Math.max(1, width - prefixWidth), "…");
      styled.push(gutter + theme.fg("toolDiffRemoved", body));
    } else {
      const isContext = clean.startsWith(" ");
      const gutter = showGutter && isContext && (oldLn > 0 || newLn > 0)
        ? theme.fg("dim", `${String(oldLn).padStart(4)} ${String(newLn).padStart(4)} `)
        : " ";
      if (isContext && (oldLn > 0 || newLn > 0)) {
        oldLn++;
        newLn++;
      }
      const prefixWidth = visibleWidth(gutter);
      const body = truncateToWidth(clean, Math.max(1, width - prefixWidth), "…");
      styled.push(gutter + theme.fg("toolDiffContext", body));
    }
  }

  return styled;
}
