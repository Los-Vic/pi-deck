#!/usr/bin/env python3
"""Generate MK-XIV // Event Horizon Cosmic Solar Eclipse assets for pi-deck.

Produces:
  - Volumetric RGBA PNG textures in mod/pi-deck/textures/ (float64 + triangular dithering)
  - Precision mathematical vector SVGs in mod/pi-deck/icons/eclipse/
"""

from __future__ import annotations

import math
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "mod" / "pi-deck" / "textures"
SVG_DIR = ROOT / "mod" / "pi-deck" / "icons" / "eclipse"

TEX_DIR.mkdir(parents=True, exist_ok=True)
SVG_DIR.mkdir(parents=True, exist_ok=True)


def hex_to_rgb01(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array([int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float64)


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def save_dithered_rgba(rgb: np.ndarray, alpha: np.ndarray, out_path: Path, seed: int = 42) -> None:
    """Save float64 RGBA [0..1] with subtle triangular dithering (+/- 0.5/255)."""
    rng = np.random.default_rng(seed)
    h, w = alpha.shape
    # Triangular PDF noise in [-0.5, 0.5] / 255.0
    dither_rgb = (rng.random((h, w, 3)) + rng.random((h, w, 3)) - 1.0) * (0.5 / 255.0)
    dither_a = (rng.random((h, w)) + rng.random((h, w)) - 1.0) * (0.5 / 255.0)

    # Zero out dither where alpha is strictly zero so transparent borders stay spotless
    nonzero = alpha > 1e-5
    rgb_out = np.clip(rgb + np.where(nonzero[..., None], dither_rgb, 0.0), 0.0, 1.0)
    a_out = np.clip(alpha + np.where(nonzero, dither_a, 0.0), 0.0, 1.0)
    a_out = np.where(alpha <= 1e-5, 0.0, a_out)

    rgba = np.empty((h, w, 4), dtype=np.uint8)
    rgba[..., :3] = np.round(rgb_out * 255.0).astype(np.uint8)
    rgba[..., 3] = np.round(a_out * 255.0).astype(np.uint8)
    Image.fromarray(rgba, mode="RGBA").save(out_path, optimize=True)


# ─────────────────────────────────────────────────────────────────────────────
# A. Volumetric RGBA PNG Textures
# ─────────────────────────────────────────────────────────────────────────────

def generate_cosmos_field() -> None:
    """720x496 deep-space vacuum & subtle nebula dust veil."""
    W, H = 720, 496
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    nx = (xx + 0.5 - W * 0.5) / (H * 0.5)  # aspect-preserving centered coords
    ny = (yy + 0.5 - H * 0.5) / (H * 0.5)
    r = np.sqrt(nx * nx + ny * ny)

    # Oblique cosmic dust / Milky-Way veil tilted -23.5 deg (matches ecliptic axis)
    ang = math.radians(-23.5)
    ca, sa = math.cos(ang), math.sin(ang)
    rx = nx * ca - ny * sa
    ry = nx * sa + ny * ca

    # Layered smooth large-scale nebula undulations (asymmetric observatory dust clouds)
    cloud1 = 0.54 + 0.26 * np.sin(rx * 2.0 + 0.65) * np.cos(ry * 2.85 - 0.35)
    cloud2 = 0.50 + 0.30 * np.cos(rx * 3.4 - 1.15 + 0.65 * np.sin(ry * 2.3))
    cloud3 = 0.50 + 0.28 * np.sin(rx * 4.8 + 1.9) * np.cos(ry * 3.6 + 0.8)
    cloud_wisp = np.clip(0.46 * cloud1 + 0.34 * cloud2 + 0.20 * cloud3, 0.0, 1.0)

    band_sapphire = np.exp(-0.5 * ((ry - 0.05 * np.sin(rx * 2.2)) / 0.44) ** 2) * cloud_wisp
    band_jade = np.exp(-0.5 * ((ry + 0.11 * np.cos(rx * 1.85 + 0.55)) / 0.29) ** 2) * np.clip(0.65 * cloud2 + 0.35 * cloud3, 0.0, 1.0)
    # Asymmetric distant warm cosmic dust pockets along opposite diagonal flanks
    pocket_ne = np.exp(-0.5 * ((rx - 0.46) / 0.50) ** 2) * np.exp(-0.5 * ((ry + 0.08) / 0.26) ** 2) * cloud1
    pocket_sw = np.exp(-0.5 * ((rx + 0.62) / 0.42) ** 2) * np.exp(-0.5 * ((ry - 0.14) / 0.22) ** 2) * cloud3
    band_warm = np.clip(pocket_ne + 0.58 * pocket_sw, 0.0, 1.0)

    # Subtle ambient gravitational-well scatter around middle radius (r ~ 0.30..0.60 of height)
    r_frac_h = r * 0.5
    well = np.exp(-0.5 * ((r_frac_h - 0.43) / 0.16) ** 2)
    # Darken back toward pure abyss inside center (r < 0.24 of height)
    center_carve = smoothstep(0.18, 0.30, r_frac_h)

    # Smooth edge vignette fading completely to alpha=0 along all 4 borders (zero seams)
    ux = (xx + 0.5) / W
    uy = (yy + 0.5) / H
    edge_x = smoothstep(0.0, 0.12, ux) * smoothstep(0.0, 0.12, 1.0 - ux)
    edge_y = smoothstep(0.0, 0.12, uy) * smoothstep(0.0, 0.12, 1.0 - uy)
    vignette = edge_x * edge_y

    col_sapphire = hex_to_rgb01("#0d2330")
    col_jade = hex_to_rgb01("#112b2a")
    col_well = hex_to_rgb01("#0f2530")
    col_warm = hex_to_rgb01("#241614")

    a_sapphire = 0.16 * band_sapphire * center_carve
    a_jade = 0.12 * band_jade * center_carve
    a_warm = 0.10 * band_warm * center_carve
    a_well = 0.11 * well * center_carve

    alpha = np.clip(a_sapphire + a_jade + a_warm + a_well, 0.0, 0.24) * vignette
    weight_sum = a_sapphire + a_jade + a_warm + a_well + 1e-8
    rgb = (
        col_sapphire * a_sapphire[..., None]
        + col_jade * a_jade[..., None]
        + col_warm * a_warm[..., None]
        + col_well * a_well[..., None]
    ) / weight_sum[..., None]

    # ~36 deterministic subtle background micro-stars in outer negative space
    rng = np.random.default_rng(14001)
    cool_silver = hex_to_rgb01("#cfe4e2")
    warm_bone = hex_to_rgb01("#f0e4cc")

    # Corner text exclusion zones in 720x496 (2x of 360x248)
    def in_excluded_zone(px: float, py: float) -> bool:
        dist_h = math.hypot(px - W * 0.5, py - H * 0.5) / H
        if dist_h < 0.44:
            return True
        # Edge margin
        if px < W * 0.06 or px > W * 0.94 or py < H * 0.06 or py > H * 0.94:
            return True
        # 4 corner text zones (TX, CACHE, TO COMPACT, CMP AT)
        if px < 164 and py < 96:
            return True
        if px > 556 and py < 96:
            return True
        if px < 256 and py > 432:
            return True
        if px > 492 and py > 432:
            return True
        return False

    placed = 0
    attempts = 0
    while placed < 36 and attempts < 800:
        attempts += 1
        sx = float(rng.uniform(W * 0.07, W * 0.93))
        sy = float(rng.uniform(H * 0.07, H * 0.93))
        if in_excluded_zone(sx, sy):
            continue
        sigma = float(rng.uniform(0.7, 1.4))
        peak_a = float(rng.uniform(0.08, 0.30))
        tint = cool_silver if rng.random() < 0.72 else warm_bone

        x0 = max(0, int(sx - sigma * 4.0))
        x1 = min(W, int(sx + sigma * 4.0) + 1)
        y0 = max(0, int(sy - sigma * 4.0))
        y1 = min(H, int(sy + sigma * 4.0) + 1)
        patch_x = xx[y0:y1, x0:x1] - sx
        patch_y = yy[y0:y1, x0:x1] - sy
        g = np.exp(-0.5 * (patch_x * patch_x + patch_y * patch_y) / (sigma * sigma)) * peak_a
        g *= vignette[y0:y1, x0:x1]

        old_a = alpha[y0:y1, x0:x1]
        new_a = old_a + g * (1.0 - old_a)
        blend = np.where(new_a > 1e-8, g / np.maximum(new_a, 1e-8), 0.0)
        rgb[y0:y1, x0:x1] = rgb[y0:y1, x0:x1] * (1.0 - blend[..., None]) + tint * blend[..., None]
        alpha[y0:y1, x0:x1] = new_a
        placed += 1

    save_dithered_rgba(rgb, alpha, TEX_DIR / "eclipse-cosmos-field.png", seed=1401)


def generate_corona(
    out_name: str,
    rim_hex: str,
    inner_hex: str,
    mid_hex: str,
    outer_hex: str,
    seed: int,
) -> None:
    """512x512 volumetric total solar eclipse corona calibrated to u_rim = 0.415."""
    N = 512
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float64)
    nx = (xx + 0.5 - N * 0.5) / (N * 0.5)
    ny = (yy + 0.5 - N * 0.5) / (N * 0.5)
    u = np.sqrt(nx * nx + ny * ny)
    theta = np.arctan2(ny, nx)  # radians, -pi..pi

    u_rim = 0.415  # knife-edge Einstein photon sphere matching R=106 umbra edge

    # Dramatic crescent-to-shadow asymmetry around theta = -132 deg (upper-left ~10:30)
    diamond_center = math.radians(-132.0)
    ang_diff = np.arctan2(np.sin(theta - diamond_center), np.cos(theta - diamond_center))
    cos_asym = 0.5 + 0.5 * np.cos(ang_diff)  # 1.0 at -132 deg, 0.0 at +48 deg
    # Localized Diamond-Ring flare arc spanning ~65 deg FWHM
    diamond_flare = np.exp(-0.5 * (ang_diff / math.radians(27.5)) ** 2)
    diamond_wide = np.exp(-0.5 * (ang_diff / math.radians(62.0)) ** 2)

    # Razor-thin asymmetric Einstein Photon Ring (sigma = 0.0052)
    ring_asym = 0.25 + 0.24 * (cos_asym ** 1.45) + 0.34 * diamond_flare
    photon_ring = np.exp(-0.5 * ((u - u_rim) / 0.0052) ** 2) * np.clip(ring_asym, 0.22, 0.85)

    # Soft restrained inner bloom near rim (u = 0.42..0.48 stays translucent so Orbit 3 stays crisp)
    rim_halo = np.exp(-0.5 * ((u - (u_rim + 0.011)) / 0.024) ** 2) * (0.20 + 0.52 * diamond_wide + 0.38 * diamond_flare)

    # Longer, silkier feathery helmet streamers extending out to u = 0.45..0.93 along -23.5 deg
    du = np.maximum(0.0, u - u_rim)
    inv_pow_near = 1.0 / (1.0 + (du / 0.088) ** 1.90)
    inv_pow_plume = 1.0 / (1.0 + (du / 0.215) ** 1.55)

    ecliptic = math.radians(-23.5)
    plume_axis = np.power(0.5 + 0.5 * np.cos(2.0 * (theta - ecliptic)), 2.25)
    # Delicate fine solar-brush radial filaments
    filaments = (
        0.78
        + 0.19 * np.cos(7.0 * theta + 0.6)
        + 0.14 * np.cos(13.0 * theta - 1.1)
        + 0.10 * np.cos(19.0 * theta + 2.3)
        + 0.07 * np.cos(29.0 * theta - 0.4)
    )
    filaments = np.clip(filaments, 0.32, 1.32)

    streamer_near = inv_pow_near * (0.40 + 0.60 * plume_axis) * filaments * (0.58 + 0.42 * cos_asym)
    streamer_far = inv_pow_plume * plume_axis * filaments * (0.72 + 0.36 * diamond_wide)

    # Carve out pitch-dark interior inside u < 0.406
    inside_carve = smoothstep(0.400, 0.413, u)
    # Smooth radial envelope fading seamlessly to alpha = 0 by u = 0.97
    outer_env = 1.0 - smoothstep(0.74, 0.97, u)

    a_ring = photon_ring
    a_inner = 0.24 * rim_halo * inside_carve
    a_stream = (0.16 * streamer_near + 0.18 * streamer_far) * inside_carve
    alpha = np.clip(a_ring + a_inner + a_stream, 0.0, 0.90) * outer_env

    # Color ramp: pearlescent photon rim -> inner corona -> mid corona -> outer streamers
    c_rim = hex_to_rgb01(rim_hex)
    c_inner = hex_to_rgb01(inner_hex)
    c_mid = hex_to_rgb01(mid_hex)
    c_outer = hex_to_rgb01(outer_hex)

    t1 = smoothstep(0.0, 0.075, du)
    t2 = smoothstep(0.055, 0.26, du)
    t3 = smoothstep(0.22, 0.50, du)

    rgb = c_rim[None, None, :] * (1.0 - t1[..., None]) + c_inner[None, None, :] * t1[..., None]
    rgb = rgb * (1.0 - t2[..., None]) + c_mid[None, None, :] * t2[..., None]
    rgb = rgb * (1.0 - t3[..., None]) + c_outer[None, None, :] * t3[..., None]

    # Push the knife-edge photon ring & diamond flare toward pure luminous rim brightness
    ring_mix = np.clip(photon_ring * 1.15 + diamond_flare * rim_halo * 0.40, 0.0, 1.0)
    rgb = rgb * (1.0 - ring_mix[..., None]) + c_rim[None, None, :] * ring_mix[..., None]

    save_dithered_rgba(rgb, alpha, TEX_DIR / out_name, seed=seed)


def generate_umbra_core() -> None:
    """256x256 deep spherical obsidian occulting disc with subtle concave limb reflection."""
    N = 256
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float64)
    nx = (xx + 0.5 - N * 0.5) / (N * 0.5)
    ny = (yy + 0.5 - N * 0.5) / (N * 0.5)
    r = np.sqrt(nx * nx + ny * ny)

    # Pure abyssal core alpha ~0.96, feathering cleanly from r = 0.955 to 0 at r = 1.0
    alpha = 0.96 * (1.0 - smoothstep(0.952, 0.996, r))

    # Pure abyssal #020205 gravitational core with ultra-subtle concave limb reflection (r = 0.87..0.95 -> #091116)
    c_core = hex_to_rgb01("#020205")
    c_reflect = hex_to_rgb01("#091116")
    c_edge = hex_to_rgb01("#020204")

    # Gentle concave spherical specular sheen peaking near r ~ 0.915
    limb_band = smoothstep(0.84, 0.91, r) * (1.0 - smoothstep(0.925, 0.965, r))
    edge_dark = smoothstep(0.935, 0.97, r)

    rgb = c_core[None, None, :] * (1.0 - limb_band[..., None]) + c_reflect[None, None, :] * limb_band[..., None]
    rgb = rgb * (1.0 - edge_dark[..., None]) + c_edge[None, None, :] * edge_dark[..., None]

    save_dithered_rgba(rgb, alpha, TEX_DIR / "eclipse-umbra-core.png", seed=1406)


# ─────────────────────────────────────────────────────────────────────────────
# B. Precision Mathematical Vector SVGs
# ─────────────────────────────────────────────────────────────────────────────

def svg_starfield(out_name: str, stars: list[tuple[float, float, float, float]], crosses: list[tuple[float, float, float, float]], const_lines: list[tuple[float, float, float, float]], const_opacity: float) -> None:
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 248" width="360" height="248">'
    ]
    for x1, y1, x2, y2 in const_lines:
        parts.append(
            f'  <line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#ffffff" stroke-width="0.45" stroke-opacity="{const_opacity:.2f}"/>'
        )
    for cx, cy, r, op in stars:
        parts.append(
            f'  <circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r:.2f}" fill="#ffffff" fill-opacity="{op:.2f}"/>'
        )
    for cx, cy, arm, op in crosses:
        w = arm * 0.16
        d = (
            f"M {cx:.2f} {cy - arm:.2f} "
            f"Q {cx + w:.2f} {cy - w:.2f} {cx + arm:.2f} {cy:.2f} "
            f"Q {cx + w:.2f} {cy + w:.2f} {cx:.2f} {cy + arm:.2f} "
            f"Q {cx - w:.2f} {cy + w:.2f} {cx - arm:.2f} {cy:.2f} "
            f"Q {cx - w:.2f} {cy - w:.2f} {cx:.2f} {cy - arm:.2f} Z"
        )
        parts.append(
            f'  <path d="{d}" fill="#ffffff" fill-opacity="{op:.2f}"/>'
        )
        parts.append(
            f'  <circle cx="{cx:.1f}" cy="{cy:.1f}" r="0.7" fill="#ffffff" fill-opacity="{min(0.88, op + 0.28):.2f}"/>'
        )
    parts.append("</svg>\n")
    (SVG_DIR / out_name).write_text("\n".join(parts), encoding="utf-8")


def generate_starfields() -> None:
    # Exclusion zones: center r < 104 around (180, 124), and corners:
    # TL x<82,y<48 | TR x>278,y<48 | BL x<128,y>216 | BR x>246,y>216
    far_stars = [
        # Left flank
        (26, 78, 0.9, 0.42), (48, 96, 0.65, 0.30), (34, 134, 1.0, 0.50),
        (60, 152, 0.7, 0.28), (18, 168, 0.85, 0.38), (52, 188, 0.6, 0.26),
        (38, 206, 0.9, 0.44), (72, 114, 0.65, 0.25), (14, 110, 0.75, 0.32),
        (98, 24, 0.8, 0.36), (118, 16, 0.6, 0.28),
        # Right flank
        (332, 72, 0.95, 0.48), (308, 88, 0.7, 0.32), (344, 116, 0.8, 0.35),
        (318, 138, 1.05, 0.56), (298, 162, 0.65, 0.28), (336, 178, 0.85, 0.42),
        (312, 198, 0.7, 0.30), (348, 154, 0.6, 0.26), (254, 22, 0.85, 0.38),
        (288, 60, 0.65, 0.29), (266, 202, 0.75, 0.34),
    ]
    far_crosses = [
        (42, 112, 3.6, 0.44),
        (326, 102, 4.2, 0.54),
        (22, 190, 2.8, 0.36),
    ]
    far_const = [
        (26, 78, 42, 112),
        (42, 112, 34, 134),
    ]
    svg_starfield("starfield-far.svg", far_stars, far_crosses, far_const, 0.09)

    near_stars = [
        # Left flank (complementary coords)
        (16, 62, 0.8, 0.36), (62, 68, 0.7, 0.30), (22, 122, 0.95, 0.46),
        (46, 146, 0.65, 0.26), (70, 176, 0.85, 0.40), (28, 174, 0.6, 0.25),
        (108, 36, 0.75, 0.32), (16, 202, 0.7, 0.30),
        # Right flank
        (342, 58, 0.85, 0.40), (300, 74, 0.65, 0.28), (334, 128, 0.9, 0.44),
        (304, 148, 0.75, 0.32), (346, 192, 0.8, 0.38), (294, 188, 0.7, 0.30),
        (262, 34, 0.9, 0.42), (324, 206, 0.65, 0.26),
    ]
    near_crosses = [
        (56, 198, 2.6, 0.34),
        (338, 162, 3.8, 0.48),
    ]
    near_const = [
        (326, 102, 334, 128),
        (334, 128, 338, 162),
    ]
    svg_starfield("starfield-near.svg", near_stars, near_crosses, near_const, 0.09)


def arc_path(cx: float, cy: float, r: float, deg_start: float, deg_end: float) -> str:
    r0 = math.radians(deg_start)
    r1 = math.radians(deg_end)
    x0, y0 = cx + r * math.cos(r0), cy + r * math.sin(r0)
    x1, y1 = cx + r * math.cos(r1), cy + r * math.sin(r1)
    large = 1 if abs(deg_end - deg_start) > 180.0 else 0
    sweep = 1 if deg_end > deg_start else 0
    return f"M {x0:.2f} {y0:.2f} A {r:.2f} {r:.2f} 0 {large} {sweep} {x1:.2f} {y1:.2f}"


def generate_celestial_astrolabe() -> None:
    """400x400 outer deep-space celestial meridian ring at R = 189."""
    cx, cy, R = 200.0, 200.0, 189.0
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">'
    ]
    # 4 broken meridian arc quadrants leaving breathing gaps near cardinal markers
    for q_start in (10.0, 100.0, 190.0, 280.0):
        d = arc_path(cx, cy, R, q_start, q_start + 70.0)
        parts.append(
            f'  <path fill="none" stroke="#ffffff" stroke-width="0.7" stroke-opacity="0.22" stroke-linecap="round" d="{d}"/>'
        )
    # 72 micro-degree astrolabe hairlines (every 5 deg)
    for i in range(72):
        deg = i * 5.0
        rad = math.radians(deg)
        is_cardinal = (i % 18 == 0)
        is_major = (i % 6 == 0)
        r_in = 186.5
        r_out = 193.5 if is_cardinal else (191.5 if is_major else 190.5)
        op = 0.42 if is_cardinal else (0.26 if is_major else 0.14)
        sw = 0.9 if is_cardinal else 0.65
        x0, y0 = cx + r_in * math.cos(rad), cy + r_in * math.sin(rad)
        x1, y1 = cx + r_out * math.cos(rad), cy + r_out * math.sin(rad)
        parts.append(
            f'  <line x1="{x0:.2f}" y1="{y0:.2f}" x2="{x1:.2f}" y2="{y1:.2f}" stroke="#ffffff" stroke-width="{sw}" stroke-opacity="{op:.2f}"/>'
        )
    # 4 crisp minimal open-diamond cardinal pointers at R = 194.5
    for deg in (0.0, 90.0, 180.0, 270.0):
        rad = math.radians(deg)
        dx, dy = cx + 194.5 * math.cos(rad), cy + 194.5 * math.sin(rad)
        parts.append(
            f'  <polygon points="{dx:.2f},{dy - 2.6:.2f} {dx + 2.6:.2f},{dy:.2f} {dx:.2f},{dy + 2.6:.2f} {dx - 2.6:.2f},{dy:.2f}" fill="none" stroke="#ffffff" stroke-width="0.85" stroke-opacity="0.48"/>'
        )
    # 2 asymmetric distant outer Lagrange satellites at 38 deg and 218 deg
    for deg in (38.0, 218.0):
        rad = math.radians(deg)
        sx, sy = cx + R * math.cos(rad), cy + R * math.sin(rad)
        whisker = arc_path(cx, cy, R, deg - 15.0, deg - 2.0)
        parts.append(
            f'  <path fill="none" stroke="#ffffff" stroke-width="0.9" stroke-opacity="0.22" stroke-linecap="round" d="{whisker}"/>'
        )
        parts.append(
            f'  <circle cx="{sx:.2f}" cy="{sy:.2f}" r="4.2" fill="none" stroke="#ffffff" stroke-width="0.7" stroke-opacity="0.25"/>'
        )
        parts.append(
            f'  <circle cx="{sx:.2f}" cy="{sy:.2f}" r="1.6" fill="#ffffff" fill-opacity="0.72"/>'
        )
    parts.append("</svg>\n")
    (SVG_DIR / "celestial-astrolabe.svg").write_text("\n".join(parts), encoding="utf-8")


def generate_celestial_nodes() -> None:
    """400x400 mid-gap orbital dust track at R = 154.5."""
    cx, cy, R = 200.0, 200.0, 154.5
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">',
        f'  <circle cx="{cx:.1f}" cy="{cy:.1f}" r="{R:.1f}" fill="none" stroke="#ffffff" stroke-width="0.8" stroke-dasharray="1.4 7.8" stroke-opacity="0.18"/>',
    ]
    nodes = [(18.0, 1.5, 0.72), (147.0, 1.1, 0.62), (268.0, 0.9, 0.56)]
    for deg, r_core, op in nodes:
        rad = math.radians(deg)
        nx, ny = cx + R * math.cos(rad), cy + R * math.sin(rad)
        # Tapered 12-deg trailing micro-wake
        w1 = arc_path(cx, cy, R, deg - 12.0, deg - 5.5)
        w2 = arc_path(cx, cy, R, deg - 5.5, deg - 1.0)
        parts.append(
            f'  <path fill="none" stroke="#ffffff" stroke-width="0.8" stroke-opacity="{op * 0.22:.2f}" stroke-linecap="round" d="{w1}"/>'
        )
        parts.append(
            f'  <path fill="none" stroke="#ffffff" stroke-width="1.15" stroke-opacity="{op * 0.45:.2f}" stroke-linecap="round" d="{w2}"/>'
        )
        parts.append(
            f'  <circle cx="{nx:.2f}" cy="{ny:.2f}" r="{r_core * 2.5:.2f}" fill="none" stroke="#ffffff" stroke-width="0.65" stroke-opacity="{op * 0.35:.2f}"/>'
        )
        parts.append(
            f'  <circle cx="{nx:.2f}" cy="{ny:.2f}" r="{r_core:.2f}" fill="#ffffff" fill-opacity="{op:.2f}"/>'
        )
    parts.append("</svg>\n")
    (SVG_DIR / "celestial-nodes.svg").write_text("\n".join(parts), encoding="utf-8")


def generate_orbit3_svgs() -> None:
    """Refined cosmic polish of standby-moonlet.svg & comet-orbit.svg (viewBox 400x400, R=118)."""
    cx, cy, R = 200.0, 200.0, 118.0

    # standby-moonlet.svg: 7-step tapered lunar wake, 4-point glint inside (200,82), L4/L5 shepherd specks
    m_parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">',
        f'  <circle cx="{cx:.0f}" cy="{cy:.0f}" r="{R:.0f}" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-opacity="0.16"/>',
    ]
    wake_steps = [
        (-102, 2.0, 0.08),
        (-86, 2.2, 0.16),
        (-69, 2.5, 0.26),
        (-52, 2.8, 0.40),
        (-36, 3.1, 0.56),
        (-22, 3.4, 0.72),
        (-10, 3.8, 0.88),
    ]
    for offset_deg, sw, op in wake_steps:
        d = arc_path(cx, cy, R, -90.0 + offset_deg, -90.0)
        m_parts.append(
            f'  <path fill="none" stroke="#ffffff" stroke-width="{sw:.1f}" stroke-opacity="{op:.2f}" stroke-linecap="round" d="{d}"/>'
        )
    # Antipodal counter-arc & marker
    m_parts.append(
        f'  <path fill="none" stroke="#ffffff" stroke-width="1.9" stroke-opacity="0.26" stroke-linecap="round" d="{arc_path(cx, cy, R, 68.0, 112.0)}"/>'
    )
    m_parts.append(f'  <circle cx="200" cy="318" r="2.2" fill="#ffffff" fill-opacity="0.52"/>')
    # L4/L5 shepherd dust specks at +/-120 deg from moonlet (-90 deg -> 30 deg, -210 deg)
    for deg in (30.0, 150.0):
        rad = math.radians(deg)
        lx, ly = cx + R * math.cos(rad), cy + R * math.sin(rad)
        m_parts.append(f'  <circle cx="{lx:.2f}" cy="{ly:.2f}" r="3.0" fill="none" stroke="#ffffff" stroke-width="0.6" stroke-opacity="0.22"/>')
        m_parts.append(f'  <circle cx="{lx:.2f}" cy="{ly:.2f}" r="1.3" fill="#ffffff" fill-opacity="0.48"/>')
    # Moonlet halo & core with delicate 4-point star glint at (200, 82)
    m_parts.extend([
        '  <circle cx="200" cy="82" r="10.8" fill="#ffffff" fill-opacity="0.20"/>',
        '  <circle cx="200" cy="82" r="6.4" fill="#ffffff" fill-opacity="0.46"/>',
        '  <circle cx="200" cy="82" r="4.0" fill="#ffffff"/>',
        '  <line x1="192.5" y1="82" x2="207.5" y2="82" stroke="#ffffff" stroke-width="0.9" stroke-opacity="0.78" stroke-linecap="round"/>',
        '  <line x1="200" y1="74.5" x2="200" y2="89.5" stroke="#ffffff" stroke-width="0.9" stroke-opacity="0.78" stroke-linecap="round"/>',
        '</svg>\n',
    ])
    (SVG_DIR / "standby-moonlet.svg").write_text("\n".join(m_parts), encoding="utf-8")

    # comet-orbit.svg: relativistic head at (200,82) with twin ionized wake filaments & antipodal harmonic echo
    c_parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">',
        f'  <circle cx="{cx:.0f}" cy="{cy:.0f}" r="{R:.0f}" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-opacity="0.14"/>',
    ]
    comet_steps = [
        (-195, 2.0, 0.08),
        (-155, 2.3, 0.14),
        (-120, 2.6, 0.23),
        (-86, 2.9, 0.35),
        (-54, 3.2, 0.50),
        (-30, 3.6, 0.70),
        (-13, 4.0, 0.90),
    ]
    for offset_deg, sw, op in comet_steps:
        d = arc_path(cx, cy, R, -90.0 + offset_deg, -90.0)
        c_parts.append(
            f'  <path fill="none" stroke="#ffffff" stroke-width="{sw:.1f}" stroke-opacity="{op:.2f}" stroke-linecap="round" d="{d}"/>'
        )
    # Twin subtle ionized wake filaments flanking the main orbit
    c_parts.append(
        f'  <path fill="none" stroke="#ffffff" stroke-width="0.9" stroke-opacity="0.32" stroke-linecap="round" d="{arc_path(cx, cy, R + 3.2, -162.0, -90.0)}"/>'
    )
    c_parts.append(
        f'  <path fill="none" stroke="#ffffff" stroke-width="0.85" stroke-opacity="0.28" stroke-linecap="round" d="{arc_path(cx, cy, R - 3.0, -148.0, -90.0)}"/>'
    )
    # Antipodal harmonic echo arc
    c_parts.append(
        f'  <path fill="none" stroke="#ffffff" stroke-width="1.5" stroke-opacity="0.24" stroke-linecap="round" d="{arc_path(cx, cy, R, 72.0, 108.0)}"/>'
    )
    c_parts.append(f'  <circle cx="200" cy="318" r="1.8" fill="#ffffff" fill-opacity="0.46"/>')
    # Luminous relativistic head at (200, 82)
    c_parts.extend([
        '  <circle cx="200" cy="82" r="10.5" fill="#ffffff" fill-opacity="0.22"/>',
        '  <circle cx="200" cy="82" r="6.8" fill="#ffffff" fill-opacity="0.48"/>',
        '  <circle cx="200" cy="82" r="4.4" fill="#ffffff"/>',
        '  <line x1="191.5" y1="82" x2="208.5" y2="82" stroke="#ffffff" stroke-width="1.0" stroke-opacity="0.82" stroke-linecap="round"/>',
        '  <line x1="200" y1="73.5" x2="200" y2="90.5" stroke="#ffffff" stroke-width="1.0" stroke-opacity="0.82" stroke-linecap="round"/>',
        '</svg>\n',
    ])
    (SVG_DIR / "comet-orbit.svg").write_text("\n".join(c_parts), encoding="utf-8")


def main() -> None:
    generate_cosmos_field()
    generate_corona(
        "eclipse-corona-standby.png",
        rim_hex="#f0faf7",
        inner_hex="#82baa9",
        mid_hex="#547e8e",
        outer_hex="#26404d",
        seed=1402,
    )
    generate_corona(
        "eclipse-corona-solar.png",
        rim_hex="#fff3db",
        inner_hex="#ea924c",
        mid_hex="#d44e32",
        outer_hex="#662015",
        seed=1403,
    )
    generate_corona(
        "eclipse-corona-critical.png",
        rim_hex="#ffe4df",
        inner_hex="#dc544e",
        mid_hex="#a62d31",
        outer_hex="#6e1b22",
        seed=1404,
    )
    generate_umbra_core()

    generate_starfields()
    generate_celestial_astrolabe()
    generate_celestial_nodes()
    generate_orbit3_svgs()
    print("Generated MK-XIV cosmic solar eclipse assets successfully.")


if __name__ == "__main__":
    main()
