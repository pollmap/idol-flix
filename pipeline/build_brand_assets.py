"""Deterministic brand logo, composite lockup, PWA icon, favicon, and OG generator for IDOLFLIX.

Produces all 27 transparent group logos (guaranteed crisp on #141414 with
average opaque luminance >= 0.35), composite header lockup (840x200),
multi-size favicon.ico, PWA icons (16, 32, 180, 192, 512), and OG banner (1200x630).

Zero .svg files are ever written into web/public/ or web/dist/.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = REPO_ROOT / "pipeline" / ".cache" / "brand_src"
WEB_PUBLIC = REPO_ROOT / "web" / "public"
BRAND_DIR = WEB_PUBLIC / "brand"
ICONS_DIR = WEB_PUBLIC / "icons"

WIKI_HEADERS = {
    "User-Agent": "IDOLFLIX-AssetBuilder/1.0 (https://github.com/pollmap/idol-flix)"
}
WEB_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    )
}

BG_DARK = (11, 11, 13, 255)  # #0B0B0D (IDOL ARCHIVE obsidian)
BG_ELEVATED = (20, 20, 24, 255)  # #141418
HAIRLINE = (46, 46, 54, 255)  # #2E2E36
CRIMSON = (229, 9, 20, 255)  # legacy constant retained for compat
INK_PRIMARY = (245, 242, 235, 255)  # #F5F2EB
INK_SECONDARY = (196, 196, 204, 255)  # #C4C4CC
INK_MUTED = (138, 138, 148, 255)  # #8A8A94

GROUP_ORDER: Tuple[str, ...] = (
    "kiiikiii",
    "illit",
    "ive",
    "izone",
)

ANCHOR_GROUPS: Tuple[str, ...] = GROUP_ORDER

GROUP_ACCENTS: Dict[str, str] = {
    "kiiikiii": "#C83E63",
    "illit": "#5B72E8",
    "ive": "#B89328",
    "izone": "#C9587D",
}

GROUP_DISPLAY_NAMES: Dict[str, str] = {
    "kiiikiii": "KiiiKiii",
    "illit": "ILLIT",
    "ive": "IVE",
    "izone": "IZ*ONE",
}

# Verified Wikimedia / Wikipedia endpoints used if cache is missing
SOURCE_SPECS: Dict[str, Tuple[str, str]] = {
    "kiiikiii": ("wiki", "https://commons.wikimedia.org/w/api.php|File:KiiiKiii_logo.svg"),
    "illit": ("wiki", "https://en.wikipedia.org/w/api.php|File:Illit logo.svg"),
    "ive": ("wiki", "https://en.wikipedia.org/w/api.php|File:Ive logo (Black).svg"),
    "izone": ("wiki", "https://en.wikipedia.org/w/api.php|File:IZONE Logo.png"),
}

MIN_LUMINANCE = 0.35


def _hex_to_rgba(hex_color: str, alpha: int = 255) -> Tuple[int, int, int, int]:
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), alpha)


def compute_opaque_luminance(img: Image.Image) -> float:
    """Compute mean relative luminance across pixels with alpha > 40."""
    arr = np.asarray(img.convert("RGBA"), dtype=np.float32)
    alpha = arr[:, :, 3]
    mask = alpha > 40.0
    if not np.any(mask):
        return 0.0
    rgb = arr[mask, :3] / 255.0
    lum = 0.2126 * rgb[:, 0] + 0.7152 * rgb[:, 1] + 0.0722 * rgb[:, 2]
    return float(np.mean(lum))


def _load_font(candidates: Iterable[str], size: int) -> ImageFont.FreeTypeFont:
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def _load_korean_font(bold: bool, size: int) -> ImageFont.FreeTypeFont:
    candidates = (
        [r"C:\Windows\Fonts\malgunbd.ttf", r"C:\Windows\Fonts\NanumGothicBold.ttf"]
        if bold
        else [r"C:\Windows\Fonts\malgun.ttf", r"C:\Windows\Fonts\NanumGothic.ttf"]
    )
    return _load_font(candidates, size)


def _load_display_font(size: int) -> ImageFont.FreeTypeFont:
    return _load_font(
        [
            r"C:\Windows\Fonts\ariblk.ttf",
            r"C:\Windows\Fonts\impact.ttf",
            r"C:\Windows\Fonts\GILSANUB.TTF",
            r"C:\Windows\Fonts\malgunbd.ttf",
        ],
        size,
    )


def _ensure_raw_source(group_id: str) -> Optional[Path]:
    """Return cached raw PNG path, fetching politely if absent."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    # Special preferred file for blackpink
    if group_id == "blackpink":
        ko_path = CACHE_DIR / "blackpink_ko_raw.png"
        if ko_path.exists():
            return ko_path
    raw_path = CACHE_DIR / f"{group_id}_raw.png"
    if raw_path.exists():
        return raw_path

    spec = SOURCE_SPECS.get(group_id)
    if not spec:
        return None
    kind, target = spec
    try:
        if kind == "direct":
            resp = requests.get(target, headers=WEB_HEADERS, timeout=15)
            if resp.status_code == 200 and len(resp.content) > 500:
                raw_path.write_bytes(resp.content)
                return raw_path
        elif kind == "wiki":
            api_url, title = target.split("|", 1)
            r = requests.get(
                api_url,
                params={
                    "action": "query",
                    "titles": title,
                    "prop": "imageinfo",
                    "iiprop": "url|size|mime",
                    "iiurlwidth": 840,
                    "format": "json",
                },
                headers=WIKI_HEADERS,
                timeout=15,
            )
            for p in r.json().get("query", {}).get("pages", {}).values():
                for ii in p.get("imageinfo", []):
                    dl_url = ii.get("thumburl") or ii.get("url")
                    if not dl_url:
                        continue
                    resp = requests.get(dl_url, headers=WIKI_HEADERS, timeout=20)
                    if resp.status_code == 200 and len(resp.content) > 500:
                        out = (CACHE_DIR / "blackpink_ko_raw.png") if group_id == "blackpink" else raw_path
                        out.write_bytes(resp.content)
                        return out
    except Exception:
        return None
    return None


def _render_typographic_fallback(group_id: str) -> Image.Image:
    """2x-supersampled transparent typographic emblem fallback if network & cache are absent."""
    w, h = 840, 320
    canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    text = GROUP_DISPLAY_NAMES[group_id]
    accent = _hex_to_rgba(GROUP_ACCENTS[group_id])
    font = _load_display_font(120)
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    while tw > w - 80 and font.size > 40:
        font = _load_display_font(font.size - 8)
        bbox = draw.textbbox((0, 0), text, font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x = (w - tw) // 2 - bbox[0]
    y = (h - th) // 2 - bbox[1] - 10
    draw.text((x, y), text, font=font, fill=INK_PRIMARY)
    bar_w = min(tw, 260)
    bx = (w - bar_w) // 2
    by = (h + th) // 2 + 12
    draw.rounded_rectangle((bx, by, bx + bar_w, by + 10), radius=5, fill=accent)
    return canvas


def _matte_black_background(img: Image.Image, lo: int = 16, hi: int = 56) -> Image.Image:
    """Remove pure/near-black RGB studio background via smooth luminance ramp."""
    arr = np.asarray(img.convert("RGBA"), dtype=np.float32)
    max_c = np.max(arr[:, :, :3], axis=2)
    ramp = np.clip((max_c - lo) / float(hi - lo), 0.0, 1.0)
    arr[:, :, 3] = np.minimum(arr[:, :, 3], ramp * 255.0)
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")


def _process_group_raw(group_id: str, raw_img: Image.Image) -> Image.Image:
    """Apply group-specific matting and #141414 dark-contrast luminance enhancement."""
    img = raw_img.convert("RGBA")

    if group_id == "blackpink":
        # Remove black interior & matte while keeping iconic pink frame and lettering
        arr = np.asarray(img, dtype=np.float32)
        max_c = np.max(arr[:, :, :3], axis=2)
        ramp = np.clip((max_c - 20.0) / 36.0, 0.0, 1.0)
        arr[:, :, 3] = ramp * 255.0
        # Ensure pure bright pink (#F596B8) on opaque regions
        mask = arr[:, :, 3] > 20
        arr[mask, 0] = np.maximum(arr[mask, 0], 244.0)
        arr[mask, 1] = np.clip(arr[mask, 1], 140.0, 175.0)
        arr[mask, 2] = np.maximum(arr[mask, 2], 182.0)
        img = Image.fromarray(arr.astype(np.uint8), mode="RGBA")

    elif group_id == "stayc":
        img = _matte_black_background(img, lo=14, hi=52)

    elif group_id == "seventeen":
        arr = np.asarray(img.convert("L"), dtype=np.float32)
        alpha = np.clip((arr - 22.0) / 72.0, 0.0, 1.0) * 255.0
        out = np.zeros((arr.shape[0], arr.shape[1], 4), dtype=np.float32)
        out[:, :, 0] = INK_PRIMARY[0]
        out[:, :, 1] = INK_PRIMARY[1]
        out[:, :, 2] = INK_PRIMARY[2]
        out[:, :, 3] = alpha
        img = Image.fromarray(out.astype(np.uint8), mode="RGBA")

    elif group_id == "shinee":
        # Crop strictly to the iconic SHINee diamond wordmark (exclude 'Official Website' on right)
        # In the 1228x108 source, 'SHINee' occupies x=[0..566]
        w, h = img.size
        crop_x = min(w, round(w * 0.464))
        img = img.crop((0, 0, crop_x, h))
        bbox = img.getbbox()
        if bbox:
            img = img.crop(bbox)
        # Upscale 2x and lightly dilate hairline strokes so it reads crisply on #141414 & at navbar scale
        img = img.resize((img.width * 2, img.height * 2), Image.Resampling.LANCZOS)
        pad = 12
        padded = Image.new("RGBA", (img.width + pad * 2, img.height + pad * 2), (0, 0, 0, 0))
        padded.paste(img, (pad, pad))
        alpha_dil = padded.getchannel("A").filter(ImageFilter.MaxFilter(5))
        pearl = Image.new("RGBA", padded.size, (121, 229, 216, 0))  # SHINee Pearl Aqua #79E5D8
        pearl.putalpha(alpha_dil)
        img = pearl

    elif group_id == "itzy":
        # Preserve vibrant pink dot on 'i' while converting black ink letters to #F5F2EB
        arr = np.asarray(img, dtype=np.float32)
        rgb = arr[:, :, :3]
        sat = np.max(rgb, axis=2) - np.min(rgb, axis=2)
        lum = (0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]) / 255.0
        neutral_dark = (arr[:, :, 3] > 20) & (sat < 45.0) & (lum < 0.45)
        arr[neutral_dark, 0] = INK_PRIMARY[0]
        arr[neutral_dark, 1] = INK_PRIMARY[1]
        arr[neutral_dark, 2] = INK_PRIMARY[2]
        img = Image.fromarray(arr.astype(np.uint8), mode="RGBA")

    elif group_id == "stray_kids":
        # Upscale 2x then invert dark ink to crisp #F5F2EB while keeping brush edge contrast
        img = img.resize((img.width * 2, img.height * 2), Image.Resampling.LANCZOS)
        arr = np.asarray(img, dtype=np.float32)
        rgb = arr[:, :, :3]
        lum = (0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]) / 255.0
        # Map dark ink (lum=0) -> #F5F2EB, bright highlights (lum=1) -> soft silver #B8C0CC
        t = np.clip(lum, 0.0, 1.0)
        mask = arr[:, :, 3] > 10
        arr[mask, 0] = INK_PRIMARY[0] * (1.0 - 0.25 * t[mask])
        arr[mask, 1] = INK_PRIMARY[1] * (1.0 - 0.22 * t[mask])
        arr[mask, 2] = INK_PRIMARY[2] * (1.0 - 0.16 * t[mask])
        img = Image.fromarray(arr.astype(np.uint8), mode="RGBA")

    elif group_id in ("zb1", "tws"):
        # Lift deep royal/cobalt blue to bright luminous sky-cobalt while preserving blue hue
        arr = np.asarray(img, dtype=np.float32)
        target_rgb = np.array([96.0, 172.0, 255.0], dtype=np.float32)
        mask = arr[:, :, 3] > 10
        arr[mask, 0] = target_rgb[0]
        arr[mask, 1] = target_rgb[1]
        arr[mask, 2] = target_rgb[2]
        img = Image.fromarray(arr.astype(np.uint8), mode="RGBA")

    elif group_id == "newjeans":
        # Lift deep navy/black NewJeans script to crisp ice-white #EEF4FF & thicken outline for legibility
        pad = 8
        padded = Image.new("RGBA", (img.width + pad * 2, img.height + pad * 2), (0, 0, 0, 0))
        padded.paste(img, (pad, pad))
        alpha_thick = padded.getchannel("A").filter(ImageFilter.MaxFilter(5))
        bright = Image.new("RGBA", padded.size, (240, 244, 252, 0))
        bright.putalpha(alpha_thick)
        img = bright

    # Universal dark-ink inversion guard for any remaining dark logos
    if compute_opaque_luminance(img) < MIN_LUMINANCE:
        arr = np.asarray(img, dtype=np.float32)
        rgb = arr[:, :, :3]
        sat = np.max(rgb, axis=2) - np.min(rgb, axis=2)
        lum = (0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]) / 255.0
        dark_mask = (arr[:, :, 3] > 10) & (lum < 0.45)
        # Neutral dark ink -> crisp #F5F2EB; chromatic dark ink -> lifted bright tone
        neutral = dark_mask & (sat < 35.0)
        chromatic = dark_mask & (sat >= 35.0)
        arr[neutral, 0] = INK_PRIMARY[0]
        arr[neutral, 1] = INK_PRIMARY[1]
        arr[neutral, 2] = INK_PRIMARY[2]
        if np.any(chromatic):
            arr[chromatic, :3] = np.clip(arr[chromatic, :3] * 0.45 + 150.0, 0.0, 255.0)
        img = Image.fromarray(arr.astype(np.uint8), mode="RGBA")

    # Final safety luminance lift if still near threshold
    lum_after = compute_opaque_luminance(img)
    if lum_after < MIN_LUMINANCE:
        arr = np.asarray(img, dtype=np.float32)
        mask = arr[:, :, 3] > 10
        arr[mask, :3] = np.clip(arr[mask, :3] * 0.4 + 153.0, 0.0, 255.0)
        img = Image.fromarray(arr.astype(np.uint8), mode="RGBA")

    return img


def normalize_logo_canvas(
    logo: Image.Image,
    canvas_size: Tuple[int, int] = (420, 160),
    pad_x: int = 18,
    pad_y: int = 12,
) -> Image.Image:
    """Tight-crop transparent logo and center cleanly inside normalized RGBA canvas."""
    img = logo.convert("RGBA")
    bbox = img.getbbox()
    if bbox:
        img = img.crop(bbox)
    cw, ch = canvas_size
    avail_w = max(1, cw - pad_x * 2)
    avail_h = max(1, ch - pad_y * 2)
    scale = min(avail_w / img.width, avail_h / img.height)
    nw = max(1, round(img.width * scale))
    nh = max(1, round(img.height * scale))
    resized = img.resize((nw, nh), Image.Resampling.LANCZOS)

    out = Image.new("RGBA", canvas_size, (0, 0, 0, 0))
    out.alpha_composite(resized, dest=((cw - nw) // 2, (ch - nh) // 2))
    return out


def build_all_group_logos() -> Dict[str, float]:
    """Build and verify the 4 active transparent group PNGs in web/public/brand/{group_id}.png and prune unused."""
    BRAND_DIR.mkdir(parents=True, exist_ok=True)
    allowed_names = {f"{gid}.png" for gid in GROUP_ORDER} | {"idolflix-logo.png", "og-image.png"}
    for existing in list(BRAND_DIR.glob("*.png")):
        if existing.name not in allowed_names:
            existing.unlink()

    luminances: Dict[str, float] = {}
    for gid in GROUP_ORDER:
        raw_path = _ensure_raw_source(gid)
        if raw_path is not None and raw_path.exists():
            with Image.open(raw_path) as im:
                processed = _process_group_raw(gid, im)
        else:
            processed = _render_typographic_fallback(gid)

        normalized = normalize_logo_canvas(processed, canvas_size=(420, 160))
        lum = compute_opaque_luminance(normalized)
        if lum < MIN_LUMINANCE:
            raise RuntimeError(f"{gid}.png luminance {lum:.3f} < {MIN_LUMINANCE}")
        out_path = BRAND_DIR / f"{gid}.png"
        normalized.save(out_path, format="PNG", optimize=True)
        luminances[gid] = lum
    return luminances


def _load_trimmed_logo(group_id: str) -> Image.Image:
    path = BRAND_DIR / f"{group_id}.png"
    if not path.exists():
        raise FileNotFoundError(f"Missing generated group logo: {path}")
    img = Image.open(path).convert("RGBA")
    bbox = img.getbbox()
    if bbox is not None:
        img = img.crop(bbox)
    return img


def _scale_to_fit(img: Image.Image, max_w: int, max_h: int) -> Image.Image:
    scale = min(max_w / img.width, max_h / img.height)
    return img.resize(
        (max(1, round(img.width * scale)), max(1, round(img.height * scale))),
        Image.Resampling.LANCZOS,
    )


def _scale_to_height(img: Image.Image, target_h: int) -> Image.Image:
    w, h = img.size
    target_w = max(1, round(w * target_h / h))
    return img.resize((target_w, target_h), Image.Resampling.LANCZOS)


def _render_layer_with_halo(
    layer: Image.Image,
    halo_filter_size: int = 9,
    halo_color: Tuple[int, int, int, int] = BG_DARK,
    shadow_blur: float = 2.0,
    shadow_offset: Tuple[int, int] = (0, 2),
    shadow_alpha: int = 235,
) -> Tuple[Image.Image, int]:
    """Return ``(composited_halo_shadow_layer, pad)`` with dilated dark contour & drop shadow strictly behind ``layer``."""
    pad = halo_filter_size + int(shadow_blur * 3) + max(abs(shadow_offset[0]), abs(shadow_offset[1])) + 4
    w, h = layer.size
    cw, ch = w + pad * 2, h + pad * 2

    padded_alpha = Image.new("L", (cw, ch), 0)
    padded_alpha.paste(layer.getchannel("A"), (pad, pad))

    shadow_alpha_mask = padded_alpha.filter(ImageFilter.MaxFilter(max(3, halo_filter_size - 2)))
    if shadow_blur > 0:
        shadow_alpha_mask = shadow_alpha_mask.filter(ImageFilter.GaussianBlur(shadow_blur))
    shadow_alpha_mask = shadow_alpha_mask.point(lambda a: round(a * shadow_alpha / 255))
    shadow_layer = Image.new("RGBA", (cw, ch), (10, 10, 10, 0))
    shadow_layer.putalpha(shadow_alpha_mask)

    dilated_alpha = padded_alpha.filter(ImageFilter.MaxFilter(halo_filter_size))
    dilated_alpha = dilated_alpha.filter(ImageFilter.GaussianBlur(0.7))
    halo_layer = Image.new("RGBA", (cw, ch), halo_color[:3] + (0,))
    halo_layer.putalpha(dilated_alpha)

    out = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    if shadow_offset != (0, 0):
        shifted = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        shifted.alpha_composite(shadow_layer, dest=shadow_offset)
        out.alpha_composite(shifted)
    else:
        out.alpha_composite(shadow_layer)
    out.alpha_composite(halo_layer)
    out.alpha_composite(layer, dest=(pad, pad))
    return out, pad


def _build_row_strip(
    group_ids: Tuple[str, ...],
    max_widths_px: Dict[str, int],
    target_heights_px: Dict[str, int],
    overlap_ratio: float = 0.06,
    halo_filter_size: int = 9,
    shadow_blur: float = 2.0,
) -> Image.Image:
    tmp_w = 3400
    tmp_h = 420
    tmp = Image.new("RGBA", (tmp_w, tmp_h), (0, 0, 0, 0))
    cursor_x = 120
    center_y = tmp_h // 2

    for idx, gid in enumerate(group_ids):
        raw = _load_trimmed_logo(gid)
        layer = _scale_to_fit(raw, max_widths_px.get(gid, 280), target_heights_px.get(gid, 130))
        lw, lh = layer.size
        haloed, pad = _render_layer_with_halo(
            layer,
            halo_filter_size=halo_filter_size,
            halo_color=BG_DARK,
            shadow_blur=shadow_blur,
            shadow_offset=(0, 3),
            shadow_alpha=235,
        )
        y = center_y - lh // 2
        tmp.alpha_composite(haloed, dest=(cursor_x - pad, y - pad))
        if idx < len(group_ids) - 1:
            cursor_x += round(lw * (1.0 - overlap_ratio))

    bbox = tmp.getbbox()
    assert bbox is not None
    return tmp.crop(bbox)


def build_anchor_collage(target_w: int = 760, target_h: int = 180) -> Image.Image:
    """Build clean single-row lockup strip of the 4 active group logos."""
    row = _build_row_strip(
        GROUP_ORDER,
        max_widths_px={"kiiikiii": 240, "illit": 200, "ive": 150, "izone": 200},
        target_heights_px={"kiiikiii": 96, "illit": 84, "ive": 100, "izone": 94},
        overlap_ratio=-0.32,
        halo_filter_size=9,
        shadow_blur=2.0,
    )
    return _scale_to_fit(row, target_w, target_h)


def build_horizontal_lockup(target_size: Tuple[int, int] = (840, 200)) -> Image.Image:
    """Build 2x-supersampled minimal editorial IDOL ARCHIVE transparent wordmark PNG."""
    ss = 2
    out_w, out_h = target_size
    W, H = out_w * ss, out_h * ss  # 1680x400

    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)

    font_bold = _load_font(
        [
            r"C:\Windows\Fonts\segoeuib.ttf",
            r"C:\Windows\Fonts\bahnschrift.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
        ],
        156,
    )
    font_light = _load_font(
        [
            r"C:\Windows\Fonts\segoeuisl.ttf",
            r"C:\Windows\Fonts\segoeui.ttf",
            r"C:\Windows\Fonts\arial.ttf",
        ],
        156,
    )
    t1, t2 = "IDOL", "ARCHIVE"
    b1 = draw.textbbox((0, 0), t1, font=font_bold)
    b2 = draw.textbbox((0, 0), t2, font=font_light)
    w1, h1 = b1[2] - b1[0], b1[3] - b1[1]
    w2, h2 = b2[2] - b2[0], b2[3] - b2[1]
    gap = 40
    total_w = w1 + gap + w2
    sx = (W - total_w) // 2
    cy = H // 2

    draw.text((sx - b1[0], cy - h1 // 2 - b1[1]), t1, font=font_bold, fill=INK_PRIMARY)
    draw.text((sx + w1 + gap - b2[0], cy - h2 // 2 - b2[1]), t2, font=font_light, fill=INK_SECONDARY)

    return canvas.resize(target_size, Image.Resampling.LANCZOS)


def _draw_editorial_dark_bg(size: Tuple[int, int]) -> Image.Image:
    """Flat high-contrast #0B0B0D editorial canvas (zero neon glow or red bars)."""
    return Image.new("RGBA", size, BG_DARK)


def build_square_emblem_icon(size: int, maskable: bool = True) -> Image.Image:
    """Build 2x-supersampled clean typographic 'IA' monogram PWA icon on #0B0B0D."""
    ss = 2 if size >= 180 else 4
    S = size * ss
    canvas = _draw_editorial_dark_bg((S, S))
    draw = ImageDraw.Draw(canvas)

    # Subtle inset editorial frame inside safe area
    margin = round(S * (0.12 if maskable else 0.08))
    rad = round(S * 0.16)
    draw.rounded_rectangle(
        (margin, margin, S - margin, S - margin),
        radius=rad,
        fill=BG_ELEVATED,
        outline=(54, 54, 64, 255),
        width=max(2, round(S * 0.008)),
    )

    # Bold geometric 'IA' monogram
    font_mono = _load_font(
        [
            r"C:\Windows\Fonts\segoeuib.ttf",
            r"C:\Windows\Fonts\bahnschrift.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
        ],
        round(S * (0.37 if maskable else 0.42)),
    )
    mono = "IA"
    mb = draw.textbbox((0, 0), mono, font=font_mono)
    mw, mh = mb[2] - mb[0], mb[3] - mb[1]
    mx = (S - mw) // 2 - mb[0]
    my = round(S * 0.42) - mh // 2 - mb[1]
    draw.text((mx, my), mono, font=font_mono, fill=INK_PRIMARY)

    # Clean fine horizontal hairline rule
    rule_w = round(S * 0.34)
    rule_h = max(2, round(S * 0.008))
    rx0 = (S - rule_w) // 2
    ry = round(S * 0.65)
    draw.rectangle((rx0, ry, rx0 + rule_w, ry + rule_h), fill=(110, 110, 122, 255))

    # Crisp micro tracked subtitle 'IDOL ARCHIVE'
    font_sub = _load_font(
        [
            r"C:\Windows\Fonts\segoeuib.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
        ],
        max(14, round(S * 0.056)),
    )
    sub = "IDOL ARCHIVE"
    sb = draw.textbbox((0, 0), sub, font=font_sub)
    sw, sh = sb[2] - sb[0], sb[3] - sb[1]
    draw.text(((S - sw) // 2 - sb[0], round(S * 0.72) - sh // 2 - sb[1]), sub, font=font_sub, fill=INK_SECONDARY)

    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def build_tiny_favicon(size: int) -> Image.Image:
    """Build crisp high-contrast 'IA' monogram favicon for 16/32/48px browser tabs."""
    ss = 4
    S = size * ss
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)

    rad = round(S * 0.22)
    draw.rounded_rectangle(
        (0, 0, S - 1, S - 1),
        radius=rad,
        fill=BG_DARK,
        outline=(70, 70, 82, 255),
        width=max(2, ss),
    )

    font_mono = _load_font(
        [
            r"C:\Windows\Fonts\segoeuib.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
        ],
        round(S * 0.54),
    )
    mono = "IA"
    mb = draw.textbbox((0, 0), mono, font=font_mono)
    mw, mh = mb[2] - mb[0], mb[3] - mb[1]
    mx = (S - mw) // 2 - mb[0]
    my = (S - mh) // 2 - mb[1] - round(S * 0.02)
    draw.text((mx, my), mono, font=font_mono, fill=INK_PRIMARY)

    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def _rounded_mask(size: Tuple[int, int], radius: int) -> Image.Image:
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return mask


def _draw_bottom_scrim(tile_w: int, tile_h: int, scrim_h: int, max_alpha: int = 215) -> Image.Image:
    """Smooth dark bottom gradient overlay for crisp logo legibility over photography."""
    scrim = Image.new("RGBA", (tile_w, tile_h), (0, 0, 0, 0))
    arr = np.zeros((tile_h, tile_w, 4), dtype=np.uint8)
    y_start = max(0, tile_h - scrim_h)
    span = max(1, tile_h - y_start)
    t = np.linspace(0.0, 1.0, span, dtype=np.float32) ** 1.45
    alpha_col = np.clip(t * max_alpha, 0, 255).astype(np.uint8)
    arr[y_start:, :, 0] = 11
    arr[y_start:, :, 1] = 11
    arr[y_start:, :, 2] = 13
    arr[y_start:, :, 3] = alpha_col[:, None]
    return Image.fromarray(arr, mode="RGBA")


def build_og_image(size: Tuple[int, int] = (1200, 630)) -> Image.Image:
    """Build 2x-supersampled 1200x630 editorial IDOL ARCHIVE OG banner showcasing all 4 official hero covers."""
    ss = 2
    W, H = size[0] * ss, size[1] * ss  # 2400x1260
    canvas = _draw_editorial_dark_bg((W, H))
    draw = ImageDraw.Draw(canvas)

    # Subtle outer editorial frame border
    draw.rectangle((0, 0, W - 1, H - 1), outline=(32, 32, 38, 255), width=2)

    # --- Left Editorial Column (x = 96 .. 820) ---
    lx = 96
    font_eyebrow = _load_font([r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arialbd.ttf"], 28)
    font_title_b = _load_font([r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\bahnschrift.ttf", r"C:\Windows\Fonts\arialbd.ttf"], 144)
    font_title_l = _load_font([r"C:\Windows\Fonts\segoeuisl.ttf", r"C:\Windows\Fonts\segoeui.ttf", r"C:\Windows\Fonts\arial.ttf"], 132)
    font_groups = _load_font([r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arialbd.ttf"], 34)
    font_ko_main = _load_korean_font(bold=True, size=40)
    font_ko_sub = _load_korean_font(bold=False, size=32)
    font_url = _load_font([r"C:\Windows\Fonts\segoeui.ttf", r"C:\Windows\Fonts\arial.ttf"], 28)

    # Eyebrow
    draw.text((lx, 176), "K-POP OFFICIAL ARCHIVE", font=font_eyebrow, fill=INK_MUTED)

    # Stacked editorial title: IDOL / ARCHIVE
    b_idol = draw.textbbox((0, 0), "IDOL", font=font_title_b)
    draw.text((lx - b_idol[0], 238 - b_idol[1]), "IDOL", font=font_title_b, fill=INK_PRIMARY)
    b_arch = draw.textbbox((0, 0), "ARCHIVE", font=font_title_l)
    draw.text((lx - b_arch[0], 394 - b_arch[1]), "ARCHIVE", font=font_title_l, fill=INK_SECONDARY)

    # Clean hairline separator
    draw.rectangle((lx, 566, lx + 160, 570), fill=(96, 96, 108, 255))

    # Active 4 groups line
    draw.text((lx, 622), "KiiiKiii · ILLIT · IVE · IZ*ONE", font=font_groups, fill=INK_PRIMARY)

    # Concise Korean editorial summary
    draw.text((lx, 696), "공식 영상 · 4K 직캠 · 컨셉별 프로필", font=font_ko_main, fill=INK_SECONDARY)
    draw.text((lx, 758), "디스코그래피 · 10,000+ 고화질 포토", font=font_ko_sub, fill=INK_MUTED)

    # Bottom clean 4-group mini logo strip inside left column
    strip_y = 890
    strip_x = lx
    logo_heights = {"kiiikiii": 44, "illit": 34, "ive": 46, "izone": 44}
    logo_maxw = {"kiiikiii": 152, "illit": 134, "ive": 90, "izone": 134}
    for gid in GROUP_ORDER:
        lg = _load_trimmed_logo(gid)
        lg = _scale_to_fit(lg, logo_maxw[gid], logo_heights[gid])
        ly = strip_y + (52 - lg.height) // 2
        canvas.alpha_composite(lg, dest=(strip_x, ly))
        strip_x += lg.width + 42

    # Quiet URL footer
    draw.text((lx, 1044), "pollmap.github.io/idol-flix", font=font_url, fill=(104, 104, 116, 255))

    # --- Right 2x2 Official Full-Member Concept Cover Grid (exact 16:10 tiles!) ---
    # Each tile: 720 x 450 (exact 16:10), gutter 28px -> total 1468 x 928, right margin 76px
    tw, th = 720, 450
    gap = 28
    gx0 = W - 76 - (tw * 2 + gap)  # 856
    gy0 = (H - (th * 2 + gap)) // 2  # 166
    tile_rad = 26

    for idx, gid in enumerate(GROUP_ORDER):
        r, c = divmod(idx, 2)
        tx = gx0 + c * (tw + gap)
        ty = gy0 + r * (th + gap)

        hero_path = WEB_PUBLIC / "media" / gid / "hero.jpg"
        if not hero_path.exists():
            hero_path = WEB_PUBLIC / "media" / gid / "group" / "01.jpg"

        if hero_path.exists():
            with Image.open(hero_path) as raw:
                im = raw.convert("RGB")
                # Fit exact 16:10 with upper-biased framing so zero heads are clipped
                src_ar = im.width / float(im.height)
                dst_ar = tw / float(th)
                if src_ar > dst_ar:
                    cw = round(im.height * dst_ar)
                    x0 = (im.width - cw) // 2
                    im = im.crop((x0, 0, x0 + cw, im.height))
                else:
                    ch = round(im.width / dst_ar)
                    y0 = round((im.height - ch) * 0.25)
                    im = im.crop((0, y0, im.width, y0 + ch))
                tile = im.resize((tw, th), Image.Resampling.LANCZOS).convert("RGBA")
        else:
            tile = Image.new("RGBA", (tw, th), BG_ELEVATED)

        # Subtle bottom gradient + crisp transparent group logo with soft drop-shadow in bottom-left
        scrim = _draw_bottom_scrim(tw, th, scrim_h=185, max_alpha=232)
        tile.alpha_composite(scrim)

        lg = _load_trimmed_logo(gid)
        lg = _scale_to_fit(lg, 184 if gid != "ive" else 98, 56)
        # Soft dark shadow strictly behind corner logo for bright-outfit contrast
        lg_shadow = Image.new("RGBA", (lg.width + 16, lg.height + 16), (0, 0, 0, 0))
        sh_alpha = Image.new("L", lg_shadow.size, 0)
        sh_alpha.paste(lg.getchannel("A"), (8, 10))
        sh_alpha = sh_alpha.filter(ImageFilter.GaussianBlur(4.0)).point(lambda a: round(a * 0.85))
        sh_layer = Image.new("RGBA", lg_shadow.size, (8, 8, 10, 0))
        sh_layer.putalpha(sh_alpha)
        lg_shadow.alpha_composite(sh_layer)
        lg_shadow.alpha_composite(lg, dest=(8, 8))
        tile.alpha_composite(lg_shadow, dest=(22, th - lg.height - 28))

        # Apply clean rounded corners and subtle 2px border
        rounded = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
        mask = _rounded_mask((tw, th), tile_rad)
        rounded.paste(tile, (0, 0), mask)
        canvas.alpha_composite(rounded, dest=(tx, ty))
        draw.rounded_rectangle(
            (tx, ty, tx + tw - 1, ty + th - 1),
            radius=tile_rad,
            outline=(255, 255, 255, 28),
            width=2,
        )

    return canvas.resize(size, Image.Resampling.LANCZOS).convert("RGB")


def main() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    BRAND_DIR.mkdir(parents=True, exist_ok=True)

    luminances = build_all_group_logos()
    min_gid = min(luminances, key=luminances.get)  # type: ignore[arg-type]
    print(f"Built {len(luminances)} group logos (min luminance: {min_gid}={luminances[min_gid]:.3f})")

    lockup = build_horizontal_lockup(target_size=(840, 200))
    lockup_path = BRAND_DIR / "idolflix-logo.png"
    lockup.save(lockup_path, format="PNG", optimize=True)

    icon_512 = build_square_emblem_icon(512, maskable=True)
    icon_512.save(ICONS_DIR / "icon-512.png", format="PNG", optimize=True)

    icon_192 = build_square_emblem_icon(192, maskable=True)
    icon_192.save(ICONS_DIR / "icon-192.png", format="PNG", optimize=True)

    apple_180 = build_square_emblem_icon(180, maskable=False)
    apple_180.save(ICONS_DIR / "apple-touch-icon-180.png", format="PNG", optimize=True)

    fav_16 = build_tiny_favicon(16)
    fav_16.save(ICONS_DIR / "favicon-16.png", format="PNG", optimize=True)

    fav_32 = build_tiny_favicon(32)
    fav_32.save(ICONS_DIR / "favicon-32.png", format="PNG", optimize=True)

    fav_48 = build_tiny_favicon(48)
    fav_48.save(
        WEB_PUBLIC / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
        append_images=[fav_16, fav_32],
    )

    og = build_og_image((1200, 630))
    og.save(WEB_PUBLIC / "og-image.png", format="PNG", optimize=True)

    svgs = list(WEB_PUBLIC.rglob("*.svg"))
    if svgs:
        raise RuntimeError(f"Unexpected .svg files found in web/public: {svgs}")

    print("Generated IDOLFLIX brand assets successfully:")
    for p in (
        lockup_path,
        ICONS_DIR / "icon-512.png",
        ICONS_DIR / "icon-192.png",
        ICONS_DIR / "apple-touch-icon-180.png",
        ICONS_DIR / "favicon-32.png",
        ICONS_DIR / "favicon-16.png",
        WEB_PUBLIC / "favicon.ico",
        WEB_PUBLIC / "og-image.png",
    ):
        print(f"  - {p.relative_to(REPO_ROOT)} ({p.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
