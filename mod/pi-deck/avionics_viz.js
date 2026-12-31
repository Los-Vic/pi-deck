import { div, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  withAlpha,
  monoFont,
  displayFont,
  deckPalette,
  buildStrokePath,
  buildPolygonFill,
  getCachedLinearGradient,
  renderGradientOverlay,
  renderOpticalGlow,
  renderInvertedPlate,
  renderSlashOverlay,
  renderCrispText,
  renderIndexTag,
  renderSmokedVisorWell,
  renderRegistrationMark,
} from "./chrome_primitives.js";
import {
  sampleArcPoints,
  formatTokPerSec,
  formatCompactTokens,
  formatContextHeroPctParts,
  buildOscilloscopeWaveform,
  buildMechaTachometerGeometry,
  buildHeadroomFuelCells,
  DECK_TYPE_SCALE,
  motionPolicy,
  computeScannerRange,
  buildMechaRelayFrames,
} from "./deck_model.js";

const ARC_PATH_CACHE_MAX = 128;
const arcPathCache = new Map();

function getCachedArcEntry(key, buildFn) {
  if (arcPathCache.has(key)) {
    const hit = arcPathCache.get(key);
    // Refresh insertion order for lightweight LRU eviction
    arcPathCache.delete(key);
    arcPathCache.set(key, hit);
    return hit;
  }
  const built = buildFn();
  if (arcPathCache.size >= ARC_PATH_CACHE_MAX) {
    const oldestKey = arcPathCache.keys().next().value;
    if (oldestKey !== undefined) arcPathCache.delete(oldestKey);
  }
  arcPathCache.set(key, built);
  return built;
}

const WAVEFORM_PATH_CACHE_MAX = 48;
const waveformPathCache = new Map();

function getCachedWaveformEntry(key, buildFn) {
  if (waveformPathCache.has(key)) {
    const hit = waveformPathCache.get(key);
    waveformPathCache.delete(key);
    waveformPathCache.set(key, hit);
    return hit;
  }
  const built = buildFn();
  if (waveformPathCache.size >= WAVEFORM_PATH_CACHE_MAX) {
    const oldestKey = waveformPathCache.keys().next().value;
    if (oldestKey !== undefined) waveformPathCache.delete(oldestKey);
  }
  waveformPathCache.set(key, built);
  return built;
}

export function statusBadgeColor(status, t) {
  if (status === "working") return t.working;
  if (status === "blocked") return t.blocked;
  if (status === "completed" || status === "done") return t.ansi2;
  if (status === "error") return t.ansi1;
  if (status === "timeout" || status === "aborted") return t.ansi3;
  return t.dim;
}

export function contextBarColor(percent, t) {
  if (typeof percent !== "number" || !Number.isFinite(percent)) return t.dim;
  if (percent >= 85) return t.ansi1;
  if (percent >= 70) return t.ansi3;
  return t.accent;
}

/**
 * Recessed hard-edge mechanical stepped hardware relay array (Mecha Motion 2.0).
 * Uses GPUI native `.frames()` for crisp zero-blur mechanical detents.
 */
export function renderHardwareRelayArray({
  color,
  phaseKey = "thinking",
  cells = 8,
  tokPerSec = 0,
  motionAllowed = true,
  size = 8.5,
} = {}) {
  const spec = buildMechaRelayFrames(phaseKey, cells, tokPerSec);
  const col = color || "#df6848";
  const staticFrame =
    spec.frames[Math.min(Math.floor(spec.frames.length / 2), spec.frames.length - 1)] ||
    spec.frames[0];
  return h_flex()
    .flex_none()
    .items_center()
    .px(3.5)
    .py(0.5)
    .bg("#050507ee")
    .border_1()
    .border_color(withAlpha(col, "48"))
    .child(
      div()
        .flex_none()
        .font_family(monoFont())
        .text_size(size)
        .font_bold()
        .text_color(col)
        .when(motionAllowed && spec.frames.length > 1, (el) =>
          el.frames(spec.frames, spec.intervalMs),
        )
        .child(motionAllowed ? spec.frames[0] : staticFrame),
    );
}

/**
 * @deprecated Retired soft ping-pong KITT scanner bar in Mecha Motion 2.0.
 */
export function renderScannerLaser() {
  return null;
}

export function renderHudCorners(color, size = 5) {
  return div()
    .absolute()
    .inset_0()
    .child(div().absolute().top(0).left(0).size(size).border_t(1).border_l(1).border_color(color))
    .child(div().absolute().top(0).right(0).size(size).border_t(1).border_r(1).border_color(color))
    .child(div().absolute().bottom(0).left(0).size(size).border_b(1).border_l(1).border_color(color))
    .child(div().absolute().bottom(0).right(0).size(size).border_b(1).border_r(1).border_color(color));
}

export function toPctPoints(points, w, h) {
  return points.map(([x, y]) => [
    `${((x / w) * 100).toFixed(2)}%`,
    `${((y / h) * 100).toFixed(2)}%`,
  ]);
}

function buildAvionicsTrackPaths(w, h, cx, cy, arcR, innerR, startDeg, totalSweep) {
  const key = `ag-track:${w}x${h}:${arcR}:${innerR}:${startDeg}:${totalSweep}`;
  return getCachedArcEntry(key, () => {
    const trackPts = toPctPoints(
      sampleArcPoints({ cx, cy, radius: arcR, startDeg, sweepDeg: totalSweep, steps: 34 }),
      w,
      h,
    );
    const innerPts = toPctPoints(
      sampleArcPoints({ cx, cy, radius: innerR, startDeg, sweepDeg: totalSweep, steps: 28 }),
      w,
      h,
    );
    return {
      trackPath: trackPts.length >= 2 ? buildStrokePath(trackPts, 3.6, false) : null,
      innerPath: innerPts.length >= 2 ? buildStrokePath(innerPts, 1.1, false, [3, 3]) : null,
    };
  });
}

function buildAvionicsValuePaths(w, h, cx, cy, arcR, startDeg, totalSweep, pctKey) {
  const key = `ag-val:${w}x${h}:${pctKey}`;
  return getCachedArcEntry(key, () => {
    const clampedPct = pctKey / 100;
    const valSweep = Math.max(7, (clampedPct / 100) * totalSweep);
    const valPts = toPctPoints(
      sampleArcPoints({ cx, cy, radius: arcR, startDeg, sweepDeg: valSweep, steps: 32 }),
      w,
      h,
    );
    const tipRad = ((startDeg + valSweep) * Math.PI) / 180;
    const tipPts = toPctPoints(
      [
        [cx + Math.cos(tipRad) * (arcR - 3.2), cy + Math.sin(tipRad) * (arcR - 3.2)],
        [cx + Math.cos(tipRad) * (arcR + 3.4), cy + Math.sin(tipRad) * (arcR + 3.4)],
      ],
      w,
      h,
    );
    return {
      glowPath: valPts.length >= 2 ? buildStrokePath(valPts, 8.8, false) : null,
      valPath: valPts.length >= 2 ? buildStrokePath(valPts, 3.6, false) : null,
      tipPath: tipPts.length >= 2 ? buildStrokePath(tipPts, 1.75, false) : null,
    };
  });
}

function buildMechaTachometerStaticPaths(compactAtPct = null) {
  const gateKey =
    typeof compactAtPct === "number" && Number.isFinite(compactAtPct)
      ? Math.round(compactAtPct * 10)
      : "none";
  const key = `mecha-tach-static-v2:${gateKey}`;
  return getCachedArcEntry(key, () => {
    const geo = buildMechaTachometerGeometry({ pct: null, compactAtPct });
    const segmentPaths = geo.segments.map((seg) => ({
      index: seg.index,
      coarse: Boolean(seg.coarse),
      zone: seg.zone,
      p0: seg.p0,
      p1: seg.p1,
      s0: seg.s0,
      s1: seg.s1,
      fillPath: buildPolygonFill(seg.poly),
      strokePath: buildStrokePath(seg.poly, 0.75, true),
    }));
    const splitGatePath = buildStrokePath(geo.splitGatePts, 1.35, false);
    const subRailPath = buildStrokePath(geo.subRailPts, 1.1, false);
    const overdriveRailPath = buildStrokePath(geo.overdriveRailPts, 1.1, false);
    const tickPaths = geo.ticks.map((tk) => ({
      pct: tk.pct,
      frac: tk.frac,
      label: tk.label,
      xPct: tk.xPct,
      topYPct: tk.topYPct,
      path: buildStrokePath(
        tk.pts,
        tk.pct === 50 || tk.pct === 75 || tk.pct === 100 ? 1.45 : 1.1,
        false,
      ),
    }));
    const minorTickPaths = (geo.minorTicks ?? []).map((tk) => ({
      pct: tk.pct,
      frac: tk.frac,
      xPct: tk.xPct,
      topYPct: tk.topYPct,
      path: buildStrokePath(tk.pts, 0.9, false),
    }));
    const compactionGatePath = geo.compactionGate
      ? buildStrokePath(geo.compactionGate.pts, 1.5, false)
      : null;
    return {
      segmentPaths,
      splitGatePath,
      subRailPath,
      overdriveRailPath,
      tickPaths,
      minorTickPaths,
      compactionGatePath,
      compactionGate: geo.compactionGate,
    };
  });
}

export function renderContextHeroGauge(
  {
    pct,
    tokensText = "—",
    winText = "—",
    freeText = "",
    statusLabel = null,
    color,
    secondaryColor,
    isWorking = false,
    t,
    ts = DECK_TYPE_SCALE,
    mp = null,
  },
  extras = {},
) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const pal = deckPalette(t);
  const motion = mp ?? motionPolicy("full");
  const h = 108;

  const hasPct = typeof pct === "number" && Number.isFinite(pct);
  const clampedPct = hasPct ? Math.max(0, Math.min(100, pct)) : 0;
  const hasValue = hasPct && clampedPct > 0;

  const compaction = extras?.compaction ?? null;
  const compactionBudget = extras?.compactionBudget ?? null;
  const isCompactionDisabled = compactionBudget?.compactionEnabled === false;
  const hasExplicitGate =
    typeof extras?.compactAtPct === "number" && Number.isFinite(extras.compactAtPct);
  const effectiveGatePct = hasExplicitGate
    ? extras.compactAtPct
    : compactionBudget?.hasCustomGate &&
        typeof compactionBudget.compactAtPct === "number" &&
        Number.isFinite(compactionBudget.compactAtPct)
      ? compactionBudget.compactAtPct
      : null;
  const gatePct = effectiveGatePct !== null && effectiveGatePct > 0 ? effectiveGatePct : 50;
  const gateTag =
    extras?.gateLabel ||
    (compactionBudget?.hasCustomGate && compactionBudget.compactAtPct !== null
      ? `CMP ${Math.round(compactionBudget.compactAtPct)}%`
      : null);
  const isOverGate = Boolean(compactionBudget?.hasCustomGate && compactionBudget?.isOverGate);

  const nowTs =
    typeof extras?.now === "number" && Number.isFinite(extras.now) ? extras.now : Date.now();
  const isCompactActive = Boolean(compaction?.active);
  const recentlyCompacted =
    !isCompactActive &&
    typeof compaction?.lastCompactedAt === "number" &&
    Number.isFinite(compaction.lastCompactedAt) &&
    nowTs >= compaction.lastCompactedAt &&
    nowTs - compaction.lastCompactedAt <= 2800;
  const isCompactState = isCompactActive || recentlyCompacted;

  const alertCol = t.blocked || t.ansi1;
  const resolvedStatus = isCompactActive
    ? "COMPACTING"
    : statusLabel ||
      (!hasPct
        ? "STANDBY"
        : isCompactionDisabled
          ? clampedPct >= 80
            ? "CRITICAL"
            : clampedPct >= 60
              ? "ELEVATED"
              : "NOMINAL"
          : isOverGate || clampedPct >= gatePct
            ? "OVERDRIVE"
            : clampedPct >= gatePct * 0.78
              ? "PRE-CMP"
              : "NOMINAL");
  const statusColor =
    resolvedStatus === "OVERDRIVE" || resolvedStatus === "CRITICAL"
      ? alertCol
      : resolvedStatus === "PRE-CMP" || resolvedStatus === "ELEVATED"
        ? t.working
        : resolvedStatus === "STANDBY"
          ? t.dim
          : pal.cool;

  const activeColor = isCompactActive ? t.working : color || pal.cool;
  const isCritTone =
    hasPct && (isCompactionDisabled ? clampedPct >= 80 : isOverGate || clampedPct >= gatePct);
  const isElevTone =
    hasPct &&
    !isCritTone &&
    (isCompactionDisabled ? clampedPct >= 60 : clampedPct >= gatePct * 0.78);
  const heroPctColor = !hasPct
    ? t.dim
    : isCritTone
      ? alertCol
      : isElevTone
        ? t.working
        : pal.ink;
  const headroomColor = !hasPct
    ? t.dim
    : isCritTone
      ? alertCol
      : isElevTone
        ? t.working
        : pal.cool;

  const tachGeo = buildMechaTachometerGeometry({
    pct: hasPct ? clampedPct : null,
    compactAtPct: effectiveGatePct,
  });
  const staticPaths = canPaint ? buildMechaTachometerStaticPaths(effectiveGatePct) : null;

  let nominalBg = isCompactActive ? t.working : t.accent;
  if (!isCompactActive && canPaint && Background?.linear_gradient) {
    nominalBg = getCachedLinearGradient(90, t.accent, pal.cool, "oklab");
  }

  const needleGlowPath =
    canPaint && hasValue && tachGeo.needle
      ? buildStrokePath(tachGeo.needle.pts, 4.5, false)
      : null;
  const needleCorePath =
    canPaint && hasValue && tachGeo.needle
      ? buildStrokePath(tachGeo.needle.pts, 1.8, false)
      : null;

  const tickTint = (pctVal) => {
    if (pctVal === 75 || pctVal === 100) return withAlpha(alertCol, "d8");
    if (pctVal === 50) return withAlpha("#abb2bf", "cc");
    return withAlpha(t.muted, "77");
  };

  const labelTicks = (staticPaths?.tickPaths ?? tachGeo.ticks).filter(
    (tk) =>
      tk.pct === 10 ||
      tk.pct === 20 ||
      tk.pct === 30 ||
      tk.pct === 40 ||
      tk.pct === 50 ||
      tk.pct === 75,
  );

  const heroPctParts = formatContextHeroPctParts(hasPct ? clampedPct : null);
  const cornerCol = withAlpha(activeColor, isWorking ? "aa" : "58");
  const freeBadgeLabel = String(freeText ?? "")
    .replace(/\s*FREE$/i, "")
    .trim();

  const hasCustomToCompact =
    Boolean(compactionBudget?.hasCustomGate) &&
    !isOverGate &&
    compactionBudget.toCompactTokens !== null &&
    compactionBudget.toCompactTokens !== undefined;
  const bottomPlateLabel = hasCustomToCompact
    ? "TO CMP"
    : isOverGate
      ? "OVER CMP"
      : "FREE";
  const bottomPlateValue = hasCustomToCompact
    ? formatCompactTokens(compactionBudget.toCompactTokens)
    : isOverGate
      ? `+${formatCompactTokens(compactionBudget.spilloverTokens ?? 0)}`
      : freeBadgeLabel || freeText;
  const bottomPlateColor = isOverGate ? alertCol : headroomColor;
  const headroomFillPct = hasCustomToCompact
    ? typeof compactionBudget.toCompactPct === "number" &&
      Number.isFinite(compactionBudget.toCompactPct)
      ? Math.max(0, Math.min(100, compactionBudget.toCompactPct))
      : compactionBudget.compactAtTokens > 0
        ? Math.max(
            0,
            Math.min(
              100,
              (compactionBudget.toCompactTokens / compactionBudget.compactAtTokens) * 100,
            ),
          )
        : null
    : isOverGate
      ? 0
      : hasPct
        ? Math.max(0, Math.min(100, 100 - clampedPct))
        : null;
  const hasHeadroomGauge = typeof headroomFillPct === "number" && Number.isFinite(headroomFillPct);
  const headroomFuelCells = hasHeadroomGauge ? buildHeadroomFuelCells(headroomFillPct, 12) : [];

  return v_flex()
    .relative()
    .w_full()
    .pb(2)
    // Top HUD Header Row
    .child(
      h_flex()
        .w_full()
        .items_center()
        .justify_between()
        .gap(6)
        .child(
          h_flex()
            .min_w(0)
            .items_center()
            .gap(4)
            .child(
              renderIndexTag({
                label: gateTag ? "CONTEXT" : "CONTEXT // LOAD",
                pipCol: activeColor,
                textCol: "#c8c3b8",
                size: 8.5,
              }),
            )
            .when(isWorking, (el) =>
              el.child(
                div()
                  .size(4)
                  .rounded_full()
                  .bg(t.working)
                  .when(motion.ambient, (d) =>
                    d.loop("opacity", { from: 0.25, to: 1.0, period: 900, easing: "ease-in-out" }),
                  ),
              ),
            ),
        )
        .child(
          h_flex()
            .flex_none()
            .items_center()
            .gap(4)
            .when(!isCompactActive && Boolean(gateTag), (el) =>
              el.child(
                div()
                  .flex_none()
                  .px(4)
                  .py(0.5)
                  .bg("#090a0dc8")
                  .border_1()
                  .border_color("#ffffff18")
                  .font_family(monoFont())
                  .text_size(7.5)
                  .font_semibold()
                  .text_color("#98a0ad")
                  .child(gateTag),
              ),
            )
            .child(
              isCompactActive
                ? div()
                    .when(motion.ambient, (b) =>
                      b.loop("opacity", { from: 0.45, to: 1.0, period: 760, easing: "ease-in-out" }),
                    )
                    .child(
                      renderInvertedPlate({
                        label: "COMPACTING",
                        bg: t.working,
                        fg: pal.inkOnPlate,
                        size: 7.5,
                        px: 4.5,
                        py: 1,
                      }),
                    )
                : h_flex()
                    .flex_none()
                    .items_center()
                    .gap(3.5)
                    .px(5)
                    .py(1)
                    .bg("#07070ad8")
                    .border_1()
                    .border_color(withAlpha(statusColor, "58"))
                    .child(div().size(3.5).flex_none().bg(statusColor))
                    .child(
                      div()
                        .font_family(monoFont())
                        .text_size(8)
                        .font_bold()
                        .text_color(statusColor)
                        .child(resolvedStatus),
                    ),
            ),
        ),
    )
    // Dual-Scale GT-Mecha Wide Angular Tachometer Bay (24 fine + 6 coarse overdrive)
    .child(
      div()
        .relative()
        .w_full()
        .h(h)
        .mt(4)
        .overflow_hidden()
        // Smoked obsidian chamfered optical backing well
        .child(
          renderSmokedVisorWell({
            cutX: 3.2,
            cutY: 8.5,
            fillFrom: "#060608e2",
            fillTo: "#0b0b0fd8",
            borderCol: withAlpha(activeColor, isWorking ? "72" : "44"),
            accentCol: withAlpha(activeColor, "aa"),
          }),
        )
        // Subtle vertical optical graticule lines
        .child(div().absolute().top(6).bottom(6).left("34%").w(1).bg("#ffffff07"))
        .child(div().absolute().top(6).bottom(6).left("67%").w(1).bg("#ffffff07"))
        // 4-Corner compact mecha targeting brackets
        .child(div().absolute().top(0).left(0).size(6).border_t(1.2).border_l(1.2).border_color(cornerCol))
        .child(div().absolute().top(0).right(0).size(6).border_t(1.2).border_r(1.2).border_color(cornerCol))
        .child(div().absolute().bottom(0).left(0).size(6).border_b(1.2).border_l(1.2).border_color(cornerCol))
        .child(div().absolute().bottom(0).right(0).size(6).border_b(1.2).border_r(1.2).border_color(cornerCol))
        // Optical glow following laser needle (or subtle left ambient glow when standby)
        .child(
          hasValue && tachGeo.needle
            ? renderOpticalGlow(t, {
                tone: isCompactState ? "cool" : isCritTone ? "alert" : "accent",
                opacity: isWorking ? 0.30 : 0.16,
                size: 96,
                left: `${Math.max(-8, Math.min(72, tachGeo.needle.xPct - 18)).toFixed(1)}%`,
                top: -16,
                pulse: (isWorking || isCompactState) && motion.ambient,
                period: isCompactState ? 1100 : 2200,
              })
            : renderOpticalGlow(t, {
                tone: isCompactState ? "cool" : "accent",
                opacity: isWorking ? 0.18 : 0.07,
                size: 108,
                left: -12,
                top: 16,
                pulse: (isWorking || isCompactState) && motion.ambient,
                period: 2400,
              }),
        )
        // 30 dual-scale tachometer segment cells (24 fine left + 6 coarse overdrive right)
        .when(Boolean(canPaint && staticPaths), (el) =>
          el
            .children(
              staticPaths.segmentPaths
                .map((sp) =>
                  sp.fillPath
                    ? globalThis.window
                        .paint_path(sp.fillPath, sp.coarse ? "#181316cc" : "#14161bcc")
                        .absolute()
                        .inset_0()
                    : null,
                )
                .filter(Boolean),
            )
            .children(
              staticPaths.segmentPaths
                .map((sp) =>
                  sp.strokePath
                    ? globalThis.window
                        .paint_path(sp.strokePath, sp.coarse ? "#ffffff16" : "#ffffff18")
                        .absolute()
                        .inset_0()
                    : null,
                )
                .filter(Boolean),
            )
            // 50% mechanical dual-rail split gate divider
            .when(Boolean(staticPaths.splitGatePath), (sub) =>
              sub.child(
                globalThis.window
                  .paint_path(staticPaths.splitGatePath, withAlpha(pal.steel, "66"))
                  .absolute()
                  .inset_0(),
              ),
            )
            // Lit tachometer segments colored by zone
            .children(
              staticPaths.segmentPaths
                .map((sp, i) => {
                  const seg = tachGeo.segments[i];
                  if (!sp.fillPath || !seg || !seg.lit || seg.fillRatio < 0.15) return null;
                  const segBg = isCompactActive
                    ? t.working
                    : seg.zone === "critical"
                      ? alertCol
                      : seg.zone === "elevated"
                        ? t.working
                        : nominalBg;
                  const segOpacity = seg.fillRatio >= 0.99 ? 1.0 : Math.max(0.38, seg.fillRatio);
                  return globalThis.window
                    .paint_path(sp.fillPath, segBg)
                    .absolute()
                    .inset_0()
                    .when(segOpacity < 0.99, (p) => p.opacity(segOpacity));
                })
                .filter(Boolean),
            )
            // Continuous precision left sub-rail
            .when(Boolean(staticPaths.subRailPath), (sub) =>
              sub.child(
                globalThis.window
                  .paint_path(staticPaths.subRailPath, withAlpha(pal.steel, "48"))
                  .absolute()
                  .inset_0(),
              ),
            )
            // Right overdrive rail with locking hook
            .when(Boolean(staticPaths.overdriveRailPath), (sub) =>
              sub.child(
                globalThis.window
                  .paint_path(staticPaths.overdriveRailPath, withAlpha(alertCol, "44"))
                  .absolute()
                  .inset_0(),
              ),
            )
            // Minor precision sub-ticks (5, 15, 25, 35, 45)
            .children(
              staticPaths.minorTickPaths
                .filter((tk) => Boolean(tk.path))
                .map((tk) =>
                  globalThis.window
                    .paint_path(tk.path, withAlpha(t.muted, "48"))
                    .absolute()
                    .inset_0(),
                ),
            )
            // Major vector scale ticks (10, 20, 30, 40, 50, 75, 100)
            .children(
              staticPaths.tickPaths
                .filter((tk) => Boolean(tk.path))
                .map((tk) =>
                  globalThis.window
                    .paint_path(tk.path, tickTint(tk.pct))
                    .absolute()
                    .inset_0(),
                ),
            )
            // Dynamic compaction gate locking pin
            .when(Boolean(staticPaths.compactionGatePath), (sub) =>
              sub.child(
                globalThis.window
                  .paint_path(staticPaths.compactionGatePath, withAlpha(t.working, "e6"))
                  .absolute()
                  .inset_0(),
              ),
            ),
        )
        // Graceful fallback bar when paint_path is unavailable
        .when(!canPaint, (el) =>
          el.child(
            div()
              .absolute()
              .left(12)
              .right(12)
              .top(18)
              .h(12)
              .bg("#14161bcc")
              .border_1()
              .border_color("#ffffff18")
              .overflow_hidden()
              .when(hasValue, (b) =>
                b.child(div().h_full().w(`${clampedPct.toFixed(1)}%`).bg(activeColor)),
              ),
          ),
        )
        // Micro scale numbers positioned along the top flat section
        .children(
          labelTicks.map((tk) => {
            const lblCol =
              tk.pct === 75
                ? withAlpha(alertCol, "d0")
                : tk.pct === 50
                  ? "#abb2bf"
                  : "#7d8490";
            return div()
              .absolute()
              .top(1)
              .line_height(1.0)
              .left(`${Math.max(0, tk.xPct - 2.2).toFixed(1)}%`)
              .font_family(monoFont())
              .text_size(7)
              .font_semibold()
              .text_color(lblCol)
              .child(tk.label);
          }),
        )
        // Amber compaction gate micro anchor marker below the sub-rail
        .when(Boolean(tachGeo.compactionGate), (el) =>
          el.child(
            div()
              .absolute()
              .left(`${Math.max(0, tachGeo.compactionGate.xPct - 1.4).toFixed(2)}%`)
              .top(`${tachGeo.compactionGate.yPct.toFixed(2)}%`)
              .font_family(monoFont())
              .text_size(6)
              .line_height(1.0)
              .font_bold()
              .text_color(t.working)
              .child("▲"),
          ),
        )
        // Dual-layer laser needle blade cutting across the active segment
        .when(Boolean(needleGlowPath), (el) =>
          el.child(
            globalThis.window
              .paint_path(needleGlowPath, withAlpha(activeColor, "55"))
              .absolute()
              .inset_0()
              .when(isWorking && motion.ambient, (g) =>
                g.loop("opacity", { from: 0.4, to: 1.0, period: 950, easing: "ease-in-out" }),
              ),
          ),
        )
        .when(Boolean(needleCorePath), (el) =>
          el.child(
            globalThis.window
              .paint_path(needleCorePath, "#ffffff")
              .absolute()
              .inset_0(),
          ),
        )
        // Lower-Left Primary Readout Bay (dual-weight decimal readout)
        .child(
          v_flex()
            .absolute()
            .left(10)
            .bottom(8)
            .items_start()
            .child(
              h_flex()
                .items_baseline()
                .gap(0.5)
                .child(
                  renderCrispText({
                    text: heroPctParts.intText,
                    font: displayFont(),
                    size: heroPctParts.intText.length >= 3 ? 26 : 30,
                    weight: 800,
                    lineHeight: 0.94,
                    color: heroPctColor,
                  }),
                )
                .when(Boolean(heroPctParts.decText), (el) =>
                  el.child(
                    div()
                      .font_family(monoFont())
                      .text_size(14)
                      .line_height(0.95)
                      .font_bold()
                      .text_color(withAlpha(heroPctColor, "bb"))
                      .child(heroPctParts.decText),
                  ),
                )
                .when(Boolean(heroPctParts.unitText), (el) =>
                  el.child(
                    div()
                      .font_family(monoFont())
                      .text_size(11)
                      .line_height(0.95)
                      .font_bold()
                      .text_color("#8c93a0")
                      .child(heroPctParts.unitText),
                  ),
                ),
            )
            .child(
              div()
                .mt(2)
                .font_family(monoFont())
                .text_size(7.5)
                .font_semibold()
                .text_color("#7e8591")
                .child(`CTX // ${winText !== "—" ? winText : "UTIL"}`),
            ),
        )
        // Center optical vernier divider
        .child(
          div()
            .absolute()
            .left("40%")
            .top(48)
            .bottom(10)
            .w(1)
            .bg("#ffffff12")
            .child(div().absolute().top(0).left(-0.5).size(2).bg(activeColor)),
        )
        // Lower-Right Secondary Telemetry Bay (Used / CMP + Headroom Plate)
        .child(
          v_flex()
            .absolute()
            .left("44%")
            .right(10)
            .top(47)
            .bottom(8)
            .justify_between()
            .items_end()
            .child(
              h_flex()
                .w_full()
                .min_w(0)
                .items_baseline()
                .justify_between()
                .gap(4)
                .child(
                  h_flex()
                    .min_w(0)
                    .items_baseline()
                    .gap(2.5)
                    .child(
                      div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(7.5)
                        .font_semibold()
                        .text_color("#7e8591")
                        .child("USED"),
                    )
                    .child(
                      div()
                        .min_w(0)
                        .truncate()
                        .font_family(monoFont())
                        .text_size(10.5)
                        .font_bold()
                        .text_color(pal.ink)
                        .child(tokensText),
                    ),
                )
                .child(
                  compactionBudget?.hasCustomGate && compactionBudget.compactAtTokens !== null
                    ? div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(9)
                        .font_bold()
                        .text_color(withAlpha(t.working, "dd"))
                        .child(`CMP ${formatCompactTokens(compactionBudget.compactAtTokens)}`)
                    : div()
                        .flex_none()
                        .font_family(monoFont())
                        .text_size(9.5)
                        .font_semibold()
                        .text_color("#939aa6")
                        .child(`/ ${winText}`),
                ),
            )
            .when(isCompactActive, (el) =>
              el.child(
                div()
                  .when(motion.ambient, (b) =>
                    b.loop("opacity", { from: 0.45, to: 1.0, period: 700, easing: "ease-in-out" }),
                  )
                  .child(
                    renderInvertedPlate({
                      label: "COMPACTING",
                      bg: t.working,
                      fg: pal.inkOnPlate,
                      size: 8,
                      px: 6,
                      py: 2,
                    }),
                  ),
              ),
            )
            .when(!isCompactActive && Boolean(bottomPlateValue), (el) =>
              el.child(
                v_flex()
                  .w_full()
                  .gap(3.5)
                  // Header row: TO CMP label + remaining token readout (fully decoupled from bar)
                  .child(
                    h_flex()
                      .w_full()
                      .min_w(0)
                      .items_baseline()
                      .justify_between()
                      .gap(4)
                      .child(
                        h_flex()
                          .flex_none()
                          .items_center()
                          .gap(3.5)
                          .child(div().size(3.5).flex_none().bg(bottomPlateColor))
                          .child(
                            div()
                              .font_family(monoFont())
                              .text_size(7.5)
                              .font_semibold()
                              .text_color(isOverGate ? alertCol : "#8a919e")
                              .child(bottomPlateLabel),
                          ),
                      )
                      .child(
                        div()
                          .min_w(0)
                          .truncate()
                          .font_family(monoFont())
                          .text_size(10)
                          .font_bold()
                          .text_color(bottomPlateColor)
                          .child(bottomPlateValue),
                      ),
                  )
                  // 12-cell segmented mecha fuel/oil gauge (6+6 banks, drains right-to-left)
                  .when(hasHeadroomGauge, (box) =>
                    box.child(
                      h_flex()
                        .w_full()
                        .h(11)
                        .px(2.5)
                        .py(2)
                        .gap(1.5)
                        .items_center()
                        .bg("#040406dc")
                        .border_1()
                        .border_color(withAlpha(bottomPlateColor, isOverGate ? "78" : "40"))
                        .children(
                          headroomFuelCells.map((cell) => {
                            const isBankSplit = cell.index === 5;
                            if (cell.full) {
                              return div()
                                .flex_1()
                                .h_full()
                                .bg(bottomPlateColor)
                                .when(!hasPct, (c) => c.opacity(0.45))
                                .when(isBankSplit, (c) => c.mr(1.5));
                            }
                            if (cell.partial) {
                              return div()
                                .flex_1()
                                .h_full()
                                .bg("#14161bcc")
                                .border_1()
                                .border_color("#ffffff16")
                                .overflow_hidden()
                                .when(isBankSplit, (c) => c.mr(1.5))
                                .child(
                                  div()
                                    .h_full()
                                    .w(`${Math.max(14, Math.round(cell.fillRatio * 100))}%`)
                                    .bg(bottomPlateColor)
                                    .when(!hasPct, (c) => c.opacity(0.45)),
                                );
                            }
                            return div()
                              .flex_1()
                              .h_full()
                              .bg("#14161bcc")
                              .border_1()
                              .border_color(isOverGate ? withAlpha(alertCol, "2a") : "#ffffff12")
                              .when(isBankSplit, (c) => c.mr(1.5));
                          }),
                        ),
                    ),
                  ),
              ),
            ),
        ),
    );
}

export function renderAvionicsGauge(
  {
    pct,
    tokensText,
    winText,
    freeText = "",
    color,
    secondaryColor,
    isWorking,
    t,
    ts = DECK_TYPE_SCALE,
    mp = null,
    compaction: inlineCompaction = null,
    now: inlineNow = null,
  },
  opts = {},
) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const pal = deckPalette(t);
  const w = 102;
  const h = 98;
  const cx = 51;
  const cy = 44;
  const startDeg = 140;
  const totalSweep = 260;
  const arcR = 34;
  const innerR = 25.5;
  const hasValue = typeof pct === "number" && Number.isFinite(pct) && pct > 0;
  const clampedPct = hasValue ? Math.max(0, Math.min(100, pct)) : 0;
  const pctKey = hasValue ? Math.round(clampedPct * 100) : 0;
  const motion = mp ?? motionPolicy("full");

  const compaction = opts?.compaction ?? inlineCompaction ?? null;
  const nowTs =
    typeof opts?.now === "number" && Number.isFinite(opts.now)
      ? opts.now
      : typeof inlineNow === "number" && Number.isFinite(inlineNow)
        ? inlineNow
        : Date.now();
  const isCompactActive = Boolean(compaction?.active);
  const recentlyCompacted =
    !isCompactActive &&
    typeof compaction?.lastCompactedAt === "number" &&
    Number.isFinite(compaction.lastCompactedAt) &&
    nowTs >= compaction.lastCompactedAt &&
    nowTs - compaction.lastCompactedAt <= 2800;
  const isCompactState = isCompactActive || recentlyCompacted;
  const compactAccent = isCompactActive
    ? t.info || t.ansi6 || t.accent
    : t.warning || t.ansi3 || t.blocked;

  const { trackPath, innerPath } = canPaint
    ? buildAvionicsTrackPaths(w, h, cx, cy, arcR, innerR, startDeg, totalSweep)
    : { trackPath: null, innerPath: null };

  const { glowPath, valPath, tipPath } =
    canPaint && hasValue
      ? buildAvionicsValuePaths(w, h, cx, cy, arcR, startDeg, totalSweep, pctKey)
      : { glowPath: null, valPath: null, tipPath: null };

  const ringColor = isCompactState ? compactAccent : color;
  let arcBg = ringColor;
  if (canPaint && Background?.linear_gradient) {
    arcBg = Background.linear_gradient(
      135,
      ringColor,
      isCompactState ? color || compactAccent : secondaryColor || ringColor,
    );
    if (typeof arcBg.color_space === "function") arcBg = arcBg.color_space("oklab");
  }

  const innerRingColor = isCompactState
    ? withAlpha(compactAccent, "cc")
    : withAlpha(isWorking ? t.working : t.accent, "50");

  const pctNum = pct !== null && pct !== undefined ? String(Math.round(clampedPct)) : "—";

  return div()
    .relative()
    .w(w)
    .h(h)
    .flex_none()
    // Soft optical radial glow behind reactor ring
    .child(
      renderOpticalGlow(t, {
        tone: isCompactState ? "cool" : clampedPct >= 85 ? "alert" : "accent",
        opacity: isCompactState ? 0.52 : isWorking ? 0.44 : 0.16,
        size: 108,
        left: cx - 54,
        top: cy - 54,
        pulse: (isWorking || isCompactState) && motion.ambient,
        period: isCompactState ? 1100 : 2400,
      }),
    )
    // Outer gyroscope SVG tick ring aligned to exact (cx, cy) center
    .child(
      svg("mods/pi-deck/icons/reactor-ticks.svg")
        .absolute()
        .left(cx - 46)
        .top(cy - 46)
        .size(92)
        .text_color(withAlpha(ringColor, isCompactState ? "bb" : isWorking ? "78" : "2c"))
        .when(motion.spin && (isWorking || isCompactState || motion.ambient), (s) =>
          s.spin(isCompactState ? 2200 : isWorking ? 4500 : 18000),
        ),
    )
    .when(Boolean(innerPath), (el) =>
      el.child(
        globalThis.window
          .paint_path(innerPath, innerRingColor)
          .absolute()
          .inset_0()
          .when(isCompactState && motion.ambient, (g) =>
            g.loop("opacity", { from: 0.35, to: 1.0, period: 820, easing: "ease-in-out" }),
          ),
      ),
    )
    .when(Boolean(trackPath), (el) =>
      el.child(
        globalThis.window
          .paint_path(trackPath, withAlpha(t.background, "f2"))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(glowPath), (el) =>
      el.child(
        globalThis.window
          .paint_path(glowPath, withAlpha(ringColor, isCompactState ? "55" : "32"))
          .absolute()
          .inset_0()
          .when((isWorking || isCompactState) && motion.ambient, (g) =>
            g.loop("opacity", {
              from: isCompactState ? 0.3 : 0.4,
              to: 1.0,
              period: isCompactState ? 780 : 1400,
              easing: "ease-in-out",
            }),
          ),
      ),
    )
    .when(Boolean(valPath), (el) =>
      el.child(globalThis.window.paint_path(valPath, arcBg).absolute().inset_0()),
    )
    .when(Boolean(tipPath), (el) =>
      el.child(globalThis.window.paint_path(tipPath, t.foreground).absolute().inset_0()),
    )
    .when(!canPaint, (el) =>
      el.child(
        div()
          .absolute()
          .left(cx - 37)
          .top(cy - 37)
          .size(74)
          .rounded_full()
          .border(4)
          .border_color(hasValue ? ringColor : t.raised),
      ),
    )
    // Center readout (percentage + remaining free headroom)
    .child(
      h_flex()
        .absolute()
        .top(0)
        .left(0)
        .right(0)
        .h(80)
        .items_center()
        .justify_center()
        .child(
          h_flex()
            .items_baseline()
            .gap(0.5)
            .child(
              div()
                .font_family(displayFont())
                .text_size(Math.max(24, ts.hero + 7))
                .line_height(1.0)
                .font_weight(800)
                .text_color(pct !== null && pct !== undefined ? pal.ink : t.dim)
                .child(pctNum),
            )
            .when(pct !== null && pct !== undefined, (el) =>
              el.child(
                div()
                  .font_family(monoFont())
                  .text_size(8.5)
                  .font_weight(400)
                  .text_color(withAlpha(ringColor, "cc"))
                  .child("%"),
              ),
            ),
        ),
    )
    .when(!isCompactState && Boolean(freeText), (el) =>
      el.child(
        h_flex()
          .absolute()
          .bottom(17)
          .left(0)
          .right(0)
          .justify_center()
          .child(
            div()
              .font_family(monoFont())
              .text_size(8)
              .font_semibold()
              .text_color(clampedPct >= 75 ? t.working : pal.cool)
              .child(freeText),
          ),
      ),
    )
    // Compaction implosion pulse plate
    .when(isCompactState, (el) =>
      el.child(
        h_flex()
          .absolute()
          .bottom(17)
          .left(0)
          .right(0)
          .justify_center()
          .child(
            div()
              .when(motion.ambient, (b) =>
                b.loop("opacity", { from: 0.45, to: 1.0, period: 700, easing: "ease-in-out" }),
              )
              .child(
                renderInvertedPlate({
                  label: isCompactActive ? "COMPACT" : "FLUSH",
                  bg: compactAccent,
                  fg: pal.inkOnPlate,
                  size: 8.5,
                  px: 4,
                  py: 0.5,
                }),
              ),
          ),
      ),
    )
    // Minimalist de-boxed bottom token readout
    .child(
      h_flex()
        .absolute()
        .bottom(2)
        .left(0)
        .right(0)
        .justify_center()
        .child(
          h_flex()
            .font_family(monoFont())
            .text_size(ts.micro)
            .font_medium()
            .items_center()
            .child(div().text_color(pal.ink).child(tokensText))
            .child(div().text_color(t.dim).child("/"))
            .child(div().text_color(t.muted).child(winText)),
        ),
    );
}

function appendBezierWave(pb, coords) {
  pb = pb.move_to(`${coords[0][0].toFixed(1)}%`, `${coords[0][1].toFixed(1)}%`);
  for (let i = 1; i < coords.length; i++) {
    const [x0, y0] = coords[i - 1];
    const [x1, y1] = coords[i];
    const mx = ((x0 + x1) / 2).toFixed(1);
    pb = pb.cubic_bezier_to(
      `${x1.toFixed(1)}%`,
      `${y1.toFixed(1)}%`,
      `${mx}%`,
      `${y0.toFixed(1)}%`,
      `${mx}%`,
      `${y1.toFixed(1)}%`,
    );
  }
  return pb;
}

export function renderOscilloscopeVisor({
  osc,
  cockpit = null,
  now = Date.now(),
  turns,
  toolCalls,
  toolErrors,
  freshness,
  isWorking,
  t,
  ts = DECK_TYPE_SCALE,
  mp = null,
  visorWidth = 220,
}) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const pal = deckPalette(t);
  const motion = mp ?? motionPolicy("full");
  const safeVisorW =
    typeof visorWidth === "number" && Number.isFinite(visorWidth) && visorWidth > 40
      ? visorWidth
      : 220;

  const hasLegacySignal = Boolean(osc?.hasSignal);
  const effectiveCockpit =
    cockpit && typeof cockpit === "object"
      ? hasLegacySignal && !Array.isArray(cockpit.speedHistory)
        ? { ...cockpit, speedHistory: osc.normalized }
        : cockpit
      : {
          phase: isWorking ? "streaming" : "idle",
          tokPerSec: hasLegacySignal ? (osc?.peak ?? 1) : null,
          speedHistory: hasLegacySignal ? (osc?.normalized ?? []) : [],
        };

  const wave = buildOscilloscopeWaveform(effectiveCockpit, now, 12);
  const primaryPts = Array.isArray(wave.primary) && wave.primary.length >= 2
    ? wave.primary
    : Array.isArray(osc?.normalized)
      ? osc.normalized
      : [];
  const secondaryPts = Array.isArray(wave.secondary) && wave.secondary.length >= 2
    ? wave.secondary
    : [];
  const hasWaveSignal = wave.mode !== "idle" || hasLegacySignal;

  const modeColorMap = {
    streaming: isWorking ? t.working : t.accent,
    thinking: t.accent,
    tool: t.ansi6 || t.working,
    compacting: effectiveCockpit?.compaction?.active
      ? t.info || t.ansi6 || t.accent
      : t.warning || t.ansi3 || t.blocked,
    blocked: t.blocked,
    idle: t.accent,
  };
  const waveCol = modeColorMap[wave.mode] || (isWorking ? t.working : t.accent);
  const altCol = wave.mode === "blocked" ? t.warning || t.ansi3 || t.blocked : pal.cool;

  const activeTools = Array.isArray(effectiveCockpit?.activeTools)
    ? effectiveCockpit.activeTools.filter(Boolean)
    : [];
  const extraToolCount = activeTools.length > 1 ? activeTools.length : 0;
  const secondaryToolName = extraToolCount > 1
    ? String(activeTools[1]?.name || "").trim().slice(0, 10)
    : "";

  let areaPath = null;
  let glowStroke = null;
  let crestStroke = null;
  let harmonicStroke = null;
  let midGridStroke = null;
  let lastCoord = null;
  const stemEls = [];

  const visorH = 42;
  if (canPaint && primaryPts.length >= 2) {
    const pKey = primaryPts.map((v) => v.toFixed(3)).join(",");
    const sKey = secondaryPts.length >= 2 ? secondaryPts.map((v) => v.toFixed(3)).join(",") : "";
    const wfKey = `bz|${hasWaveSignal ? 1 : 0}|${pKey}|${sKey}`;
    const cached = getCachedWaveformEntry(wfKey, () => {
      const coords = primaryPts.map((v, i) => [
        (i / (primaryPts.length - 1)) * 100,
        92 - v * 52,
      ]);
      const lCoord = coords[coords.length - 1];

      const aPath = appendBezierWave(PathBuilder.fill(), coords)
        .line_to("100%", "100%")
        .line_to("0%", "100%")
        .close()
        .build();

      const gStroke = appendBezierWave(PathBuilder.stroke(4.5), coords).build();
      const cStroke = appendBezierWave(PathBuilder.stroke(1.8), coords).build();

      let hStroke = null;
      if (secondaryPts.length >= 2) {
        const secCoords = secondaryPts.map((v, i) => [
          (i / (secondaryPts.length - 1)) * 100,
          92 - v * 46,
        ]);
        hStroke = appendBezierWave(PathBuilder.stroke(1.2), secCoords).build();
      }

      let gridPb = PathBuilder.stroke(1.0);
      if (typeof gridPb.dash_array === "function") gridPb = gridPb.dash_array([3, 4]);
      const mGridStroke = gridPb.move_to("0%", "66%").line_to("100%", "66%").build();

      const sPaths = [];
      if (hasWaveSignal) {
        for (let i = 1; i < coords.length - 1; i++) {
          const [x, y] = coords[i];
          const stem = buildStrokePath(
            [
              [`${x.toFixed(1)}%`, `${y.toFixed(1)}%`],
              [`${x.toFixed(1)}%`, "96%"],
            ],
            1.0,
            false,
          );
          if (stem) sPaths.push(stem);
        }
      }
      return {
        areaPath: aPath,
        glowStroke: gStroke,
        crestStroke: cStroke,
        harmonicStroke: hStroke,
        midGridStroke: mGridStroke,
        lastCoord: lCoord,
        stemPaths: sPaths,
      };
    });

    areaPath = cached.areaPath;
    glowStroke = cached.glowStroke;
    crestStroke = cached.crestStroke;
    harmonicStroke = cached.harmonicStroke;
    midGridStroke = cached.midGridStroke;
    lastCoord = cached.lastCoord;

    for (const stem of cached.stemPaths) {
      stemEls.push(
        globalThis.window
          .paint_path(stem, withAlpha(waveCol, "26"))
          .absolute()
          .inset_0(),
      );
    }
  }

  let fillBg = withAlpha(waveCol, hasWaveSignal ? "38" : "14");
  let lineBg = waveCol;
  if (canPaint && Background?.linear_gradient) {
    fillBg = Background.linear_gradient(
      180,
      withAlpha(waveCol, hasWaveSignal ? "4c" : "18"),
      withAlpha(waveCol, "02"),
    );
    if (typeof fillBg.color_space === "function") fillBg = fillBg.color_space("oklab");

    lineBg = Background.linear_gradient(90, withAlpha(altCol, "dd"), waveCol);
    if (typeof lineBg.color_space === "function") lineBg = lineBg.color_space("oklab");
  }

  const peakLabelText =
    wave.mode === "streaming" && osc?.peak
      ? `PK ${formatTokPerSec(osc.peak)}`
      : wave.mode !== "idle" && wave.peakLabel
        ? wave.peakLabel
        : osc?.peak
          ? `PK ${formatTokPerSec(osc.peak)}`
          : "";

  const tipTxt =
    wave.mode === "compacting"
      ? "Context compaction implosion waveform"
      : wave.mode === "blocked"
        ? "Blocked — awaiting user input"
        : wave.mode === "tool"
          ? `Active tool execution waveform${extraToolCount > 1 ? ` (×${extraToolCount} concurrent)` : ""}`
          : wave.mode === "thinking"
            ? "Reasoning phase harmonic waveform"
            : osc?.peak
              ? `Spectrum & throughput waveform · Peak ${formatTokPerSec(osc.peak)}`
              : "Spectrum & throughput visor (standby)";

  const playheadTop = lastCoord
    ? Math.max(12, Math.min(visorH - 7, Math.round((lastCoord[1] / 100) * visorH)))
    : Math.round(visorH * 0.66);

  // Razor-thin Tektronix 1px vertical sampling cursor (no fuzzy gradient ribbon)
  const innerTrackW = Math.max(40, safeVisorW - 2);
  const sweepRange = computeScannerRange(innerTrackW, 1, 2, 2);
  const showScanSweep = (isWorking || wave.mode === "compacting" || wave.mode === "blocked") && motion.ambient;
  const isAlertWave = wave.mode === "blocked" || wave.mode === "compacting";
  const showPlayhead = primaryPts.length > 0 && (isWorking || isAlertWave);
  const bloomTone =
    wave.mode === "blocked"
      ? "alert"
      : wave.mode === "tool" || wave.mode === "compacting"
        ? "cool"
        : "accent";

  return div()
    .relative()
    .w_full()
    .h(visorH)
    .overflow_hidden()
    .bg("#07070ad8")
    .border_1()
    .border_color(pal.hairline)
    .tooltip(tipTxt)
    // Standby calibration crosshair reticle when oscilloscope has no live signal
    .when(!hasWaveSignal, (el) =>
      el.child(
        div()
          .absolute()
          .inset_0()
          .flex()
          .items_center()
          .justify_center()
          .child(renderRegistrationMark(withAlpha(pal.steel, "38"), 7)),
      ),
    )
    // Recessed optical CRT glass rim: top inset shadow + bottom highlight
    .child(div().absolute().top(0).left(0).right(0).h(1).bg("#00000088"))
    .child(div().absolute().bottom(0).left(0).right(0).h(1).bg("#ffffff12"))
    // Crisp 3px micro corner ticks (top-left & bottom-right)
    .child(
      div()
        .absolute()
        .top(0)
        .left(0)
        .size(3)
        .border_t(1)
        .border_l(1)
        .border_color(withAlpha(waveCol, "66")),
    )
    .child(
      div()
        .absolute()
        .bottom(0)
        .right(0)
        .size(3)
        .border_b(1)
        .border_r(1)
        .border_color(withAlpha(waveCol, "66")),
    )
    // Whisper-light diagonal hatch ONLY in blocked or compacting mode
    .when(isAlertWave, (el) =>
      el.child(renderSlashOverlay(withAlpha(waveCol, "10"), 1.2, 9)),
    )
    // Tektronix vertical graticule time-base division hairlines
    .child(div().absolute().top(0).bottom(0).left("25%").w(1).bg(withAlpha(pal.steel, "1a")))
    .child(div().absolute().top(0).bottom(0).left("50%").w(1).bg(withAlpha(pal.steel, "1a")))
    .child(div().absolute().top(0).bottom(0).left("75%").w(1).bg(withAlpha(pal.steel, "1a")))
    .when(Boolean(midGridStroke), (el) =>
      el.child(
        globalThis.window
          .paint_path(midGridStroke, withAlpha(t.border, "50"))
          .absolute()
          .inset_0(),
      ),
    )
    // Razor-thin 1px Tektronix vertical time-base cursor (hard edge, zero blur)
    .when(showScanSweep, (el) =>
      el.child(
        div()
          .absolute()
          .top(1)
          .bottom(1)
          .left(1)
          .right(1)
          .overflow_hidden()
          .child(
            div()
              .absolute()
              .top(0)
              .bottom(0)
              .left(sweepRange.from)
              .w(1)
              .bg(withAlpha(waveCol, "42"))
              .loop("left", {
                from: sweepRange.from,
                to: sweepRange.to,
                period: wave.mode === "compacting" ? 1300 : 2800,
                easing: "linear",
              }),
          ),
      ),
    )
    .when(Boolean(areaPath), (el) =>
      el.child(globalThis.window.paint_path(areaPath, fillBg).absolute().inset_0()),
    )
    .children(stemEls)
    // Secondary harmonic trace at 40% opacity (cool contrast against warm primary)
    .when(Boolean(harmonicStroke), (el) =>
      el.child(
        globalThis.window
          .paint_path(harmonicStroke, withAlpha(altCol, "66"))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(glowStroke), (el) =>
      el.child(
        globalThis.window
          .paint_path(glowStroke, withAlpha(waveCol, hasWaveSignal ? "30" : "10"))
          .absolute()
          .inset_0(),
      ),
    )
    .when(Boolean(crestStroke), (el) =>
      el.child(globalThis.window.paint_path(crestStroke, lineBg).absolute().inset_0()),
    )
    // Soft phosphor sweep wake trailing behind the right-side active playhead
    .when(isWorking && canPaint && Boolean(Background?.linear_gradient), (el) =>
      el.child(
        div()
          .absolute()
          .top(1)
          .bottom(1)
          .right(7)
          .w(36)
          .child(renderGradientOverlay(90, withAlpha(waveCol, "00"), withAlpha(waveCol, "1c"))),
      ),
    )
    // Playhead phosphor bloom
    .when(isWorking || isAlertWave, (el) =>
      el.child(
        renderOpticalGlow(t, {
          tone: bloomTone,
          opacity: 0.34,
          size: 44,
          right: -12,
          top: playheadTop - 22,
        }),
      ),
    )
    // Dual-layer live playhead reticle at rightmost sample point
    .when(showPlayhead, (el) =>
      el.child(
        div()
          .absolute()
          .right(3)
          .top(playheadTop - 4)
          .size(8)
          .flex()
          .items_center()
          .justify_center()
          .child(
            div()
              .absolute()
              .inset_0()
              .rounded_full()
              .bg(withAlpha(waveCol, "44"))
              .when(motion.ambient, (h) =>
                h.loop("opacity", { from: 0.2, to: 0.9, period: 1100, easing: "ease-in-out" }),
              ),
          )
          .child(div().size(3.5).rounded_full().bg("#ffffff")),
      ),
    )
    // Floating FUI telemetry overlay
    .child(
      h_flex()
        .absolute()
        .top(3.5)
        .left(7)
        .right(8)
        .gap(4)
        .items_center()
        .child(
          div()
            .font_family(monoFont())
            .text_size(ts.micro)
            .font_bold()
            .text_color(waveCol)
            .when(hasWaveSignal && motion.ambient, (d) =>
              d.loop("opacity", { from: 0.35, to: 1.0, period: 1000, easing: "ease-in-out" }),
            )
            .child("◈"),
        )
        .child(
          div()
            .font_family(monoFont())
            .text_size(ts.micro)
            .font_bold()
            .text_color(pal.ink)
            .child(`${turns}T`),
        )
        .when(toolCalls > 0 || extraToolCount > 1, (el) =>
          el.child(
            h_flex()
              .gap(2.5)
              .items_center()
              .font_family(monoFont())
              .text_size(ts.micro)
              .child(div().text_color(withAlpha(pal.steel, "88")).child("//"))
              .when(toolCalls > 0, (tc) =>
                tc.child(div().text_color(t.muted).child(`${toolCalls} OPS`)),
              )
              .when(extraToolCount > 1, (cc) =>
                cc
                  .child(
                    div()
                      .px(3)
                      .bg(withAlpha(waveCol, "28"))
                      .border_1()
                      .border_color(withAlpha(waveCol, "88"))
                      .font_bold()
                      .text_color(waveCol)
                      .tooltip(
                        activeTools
                          .map((item) => item?.name)
                          .filter(Boolean)
                          .join(", "),
                      )
                      .child(`×${extraToolCount}`),
                  )
                  .when(Boolean(secondaryToolName), (sn) =>
                    sn.child(
                      div()
                        .text_color(t.dim)
                        .truncate()
                        .child(`+${secondaryToolName}`),
                    ),
                  ),
              )
              .when(toolErrors > 0, (e) =>
                e.child(
                  div()
                    .px(3)
                    .bg(withAlpha(t.blocked, "28"))
                    .border_l(1.5)
                    .border_color(t.blocked)
                    .text_size(ts.micro)
                    .font_bold()
                    .text_color(t.blocked)
                    .child(`${toolErrors}E`),
                ),
              ),
          ),
        )
        .child(div().flex_1())
        .when(Boolean(peakLabelText), (el) =>
          el.child(
            div()
              .font_family(monoFont())
              .text_size(ts.micro)
              .font_bold()
              .text_color(waveCol)
              .child(peakLabelText),
          ),
        )
        .when(freshness?.stale, (el) =>
          el.child(
            div()
              .px(3.5)
              .bg(withAlpha(t.ansi3, "28"))
              .font_family(monoFont())
              .text_size(ts.micro)
              .font_bold()
              .text_color(t.ansi3)
              .child(`STALE ${freshness.label}`),
          ),
        )
        .when(!freshness?.stale && Boolean(freshness?.label), (el) =>
          el.child(
            div()
              .font_family(monoFont())
              .text_size(ts.micro)
              .text_color(t.muted)
              .child(freshness.label),
          ),
        ),
    );
}

export function renderContextRing(pct, size, strokeW, color, trackColor, labelText, labelSize, t) {
  const canPaint = Boolean(globalThis.window?.paint_path);
  const radius = (size - strokeW) / 2;
  const hasValue = typeof pct === "number" && Number.isFinite(pct) && pct > 0;
  const pctKey = hasValue ? Math.round(Math.max(0, Math.min(100, pct)) * 100) : 0;

  const trackPath = canPaint
    ? getCachedArcEntry(`cr-track:${size}:${strokeW}`, () => {
        const trackPts = toPctPoints(
          sampleArcPoints({
            cx: size / 2,
            cy: size / 2,
            radius,
            startDeg: -90,
            sweepDeg: 360,
            steps: 32,
          }),
          size,
          size,
        );
        return trackPts.length >= 2 ? buildStrokePath(trackPts, strokeW, true) : null;
      })
    : null;

  const valuePath =
    canPaint && hasValue
      ? getCachedArcEntry(`cr-val:${size}:${strokeW}:${pctKey}`, () => {
          const sweepDeg = Math.max(8, Math.min(360, ((pctKey / 100) / 100) * 360));
          const valuePts = toPctPoints(
            sampleArcPoints({
              cx: size / 2,
              cy: size / 2,
              radius,
              startDeg: -90,
              sweepDeg,
              steps: 32,
            }),
            size,
            size,
          );
          return valuePts.length >= 2
            ? buildStrokePath(valuePts, strokeW, sweepDeg >= 359.5)
            : null;
        })
      : null;

  return div()
    .relative()
    .size(size)
    .flex_none()
    .when(Boolean(trackPath), (el) =>
      el.child(globalThis.window.paint_path(trackPath, trackColor).absolute().inset_0()),
    )
    .when(Boolean(valuePath), (el) =>
      el.child(globalThis.window.paint_path(valuePath, color).absolute().inset_0()),
    )
    .when(!canPaint, (el) =>
      el.child(
        div()
          .absolute()
          .inset_0()
          .rounded_full()
          .border(strokeW)
          .border_color(hasValue ? color : trackColor),
      ),
    )
    .child(
      h_flex()
        .absolute()
        .inset_0()
        .items_center()
        .justify_center()
        .font_family(monoFont())
        .text_size(labelSize)
        .font_semibold()
        .text_color(pct !== null && pct !== undefined ? color : t.dim)
        .child(labelText),
    );
}

export function renderDiffStatBar(added, removed, t, maxChurn = 0) {
  const a = Math.max(0, Number(added) || 0);
  const r = Math.max(0, Number(removed) || 0);
  const tot = a + r;
  const barW = 28;
  if (tot <= 0) {
    return div().w(barW).h(3.5).flex_none().bg(withAlpha(t.background, "cc"));
  }
  const safeMax = Number(maxChurn) > 0 ? Number(maxChurn) : 0;
  const fillRatio = safeMax > 0 ? Math.max(0.18, Math.min(1, Math.sqrt(tot / safeMax))) : 1;
  const fillPx = safeMax > 0 ? Math.max(5, Math.min(barW, Math.round(barW * fillRatio))) : barW;

  if (a > 0 && r > 0) {
    const usable = Math.max(2, fillPx - 1);
    const addPx = Math.max(1, Math.min(usable - 1, Math.round((a / tot) * usable)));
    const remPx = Math.max(1, usable - addPx);
    return h_flex()
      .w(barW)
      .h(3.5)
      .flex_none()
      .overflow_hidden()
      .bg(withAlpha(t.background, "cc"))
      .child(div().w(addPx).h_full().flex_none().bg(t.ansi2))
      .child(div().w(1).h_full().flex_none().bg(withAlpha(t.background, "f2")))
      .child(div().w(remPx).h_full().flex_none().bg(t.ansi1));
  }

  return h_flex()
    .w(barW)
    .h(3.5)
    .flex_none()
    .overflow_hidden()
    .bg(withAlpha(t.background, "cc"))
    .child(div().w(fillPx).h_full().flex_none().bg(a > 0 ? t.ansi2 : t.ansi1));
}

export function renderTurnPips(turn, maxTurnsHint, color, t) {
  const safeTurn =
    typeof turn === "number" && Number.isFinite(turn) && turn > 0 ? Math.floor(turn) : 0;
  const safeMax =
    typeof maxTurnsHint === "number" && Number.isFinite(maxTurnsHint) && maxTurnsHint > 0
      ? Math.floor(maxTurnsHint)
      : 0;
  if (safeMax > 0 && safeMax <= 8) {
    const over = safeTurn > safeMax;
    const fillCol = over ? t.ansi3 : color;
    const pills = [];
    for (let i = 0; i < safeMax; i++) {
      pills.push(
        div()
          .w(7)
          .h(4)
          .bg(i < safeTurn ? fillCol : t.raised),
      );
    }
    return h_flex().gap(2).flex_none().items_center().children(pills);
  }
  if (safeMax > 8) {
    const over = safeTurn > safeMax;
    const fillPct = Math.min(100, (safeTurn / safeMax) * 100);
    return div()
      .w(44)
      .h(4)
      .flex_none()
      .bg(t.raised)
      .overflow_hidden()
      .when(fillPct > 0, (el) =>
        el.child(div().h_full().w(`${Math.max(4, fillPct)}%`).bg(over ? t.ansi3 : color)),
      );
  }
  if (safeTurn > 0) {
    const count = Math.min(safeTurn, 6);
    const pips = [];
    for (let i = 0; i < count; i++) {
      pips.push(div().w(4).h(4).bg(color));
    }
    return h_flex().gap(2).flex_none().items_center().children(pips);
  }
  return null;
}

export function overlaySubTelemetryOntoWorker(worker, subTel) {
  if (!worker || !subTel) return worker;
  const subTurns = typeof subTel?.turns === "number" ? subTel.turns : null;
  const subCost =
    typeof subTel?.context?.cost === "number" && Number.isFinite(subTel.context.cost)
      ? subTel.context.cost
      : worker.subCost ?? null;
  const subUpdatedAt =
    typeof subTel?.updatedAt === "number" && Number.isFinite(subTel.updatedAt)
      ? subTel.updatedAt
      : worker.subUpdatedAt ?? null;
  return {
    ...worker,
    turn: subTurns !== null && subTurns > (worker.turn ?? 0) ? subTurns : (worker.turn ?? 0),
    subTurns: subTurns ?? worker.subTurns ?? null,
    subModel: subTel?.model?.id || worker.subModel || null,
    subThinking: subTel?.model?.thinking || worker.subThinking || null,
    subProvider: subTel?.model?.provider || worker.subProvider || null,
    subCost,
    subContextPercent:
      typeof subTel?.context?.percent === "number"
        ? subTel.context.percent
        : worker.subContextPercent ?? null,
    subContextTokens:
      typeof subTel?.context?.tokens === "number"
        ? subTel.context.tokens
        : worker.subContextTokens ?? null,
    subContextWindow:
      typeof subTel?.context?.contextWindow === "number"
        ? subTel.context.contextWindow
        : worker.subContextWindow ?? null,
    subUpdatedAt,
    subStatus: subTel?.status ?? worker.subStatus ?? null,
    cockpit: subTel?.cockpit ?? worker.cockpit ?? null,
    lastCmdAck: subTel?.lastCmdAck ?? worker.lastCmdAck ?? null,
  };
}

export function renderTurnPhaseSpectrum({ spectrum, isWorking, t }) {
  if (!spectrum || !spectrum.hasData || !Array.isArray(spectrum.segments) || spectrum.segments.length === 0) {
    return null;
  }
  const pal = deckPalette(t);
  const segColor = (key) => {
    if (key === "thinking") return t.accent;
    if (key === "tool") return pal.cool;
    return t.working;
  };
  return h_flex()
    .id("deck-turn-phase-spectrum")
    .w_full()
    .gap(5)
    .items_center()
    .tooltip(`Turn phase distribution: ${spectrum.summaryText}`)
    .child(
      h_flex()
        .flex_1()
        .min_w(48)
        .h(5)
        .gap(1)
        .p(0.5)
        .bg(pal.wellBg)
        .border_1()
        .border_color(pal.hairlineSoft)
        .overflow_hidden()
        .children(
          spectrum.segments.map((seg) =>
            div()
              .h_full()
              .w(`${seg.pct}%`)
              .bg(withAlpha(segColor(seg.key), isWorking ? "ee" : "bb")),
          ),
        ),
    )
    .child(
      div()
        .flex_none()
        .max_w(150)
        .truncate()
        .font_family(monoFont())
        .text_size(8.5)
        .text_color(t.muted)
        .child(spectrum.summaryText),
    );
}

export { renderMonolithicFcsVisor, renderPhaseSpectrumOpticalLens } from "./fcs_visor.js";
