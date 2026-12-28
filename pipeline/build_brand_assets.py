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

BG_DARK = (20, 20, 20, 255)  # #141414
CRIMSON = (229, 9, 20, 255)  # #E50914
INK_PRIMARY = (245, 242, 235, 255)  # #F5F2EB
INK_MUTED = (182, 178, 170, 255)

GROUP_ORDER: Tuple[str, ...] = (
    "kiiikiii",
    "ive",
    "monsta_x",
    "illit",
    "seventeen",
    "bts",
    "txt",
    "enhypen",
    "newjeans",
    "boynextdoor",
    "tws",
    "shinee",
    "red_velvet",
    "nct_dream",
    "aespa",
    "riize",
    "hearts2hearts",
    "twice",
    "stray_kids",
    "itzy",
    "nmixx",
    "blackpink",
    "babymonster",
    "izone",
    "stayc",
    "idle",
    "zb1",
)

ANCHOR_GROUPS: Tuple[str, ...] = (
    "kiiikiii",
    "illit",
    "ive",
    "seventeen",
    "shinee",
    "izone",
    "stayc",
)

GROUP_ACCENTS: Dict[str, str] = {
    "kiiikiii": "#F472B6",
    "ive": "#E11D48",
    "monsta_x": "#DC2626",
    "illit": "#FB7185",
    "seventeen": "#93C5FD",
    "bts": "#A855F7",
    "txt": "#38BDF8",
    "enhypen": "#F97316",
    "newjeans": "#60A5FA",
    "boynextdoor": "#34D399",
    "tws": "#5BB2FF",
    "shinee": "#79E5D8",
    "red_velvet": "#F8A8C0",
    "nct_dream": "#B7E43A",
    "aespa": "#93B7FF",
    "riize": "#FFB067",
    "hearts2hearts": "#FF9EB5",
    "twice": "#FF5FA2",
    "stray_kids": "#E62129",
    "itzy": "#FF2E93",
    "nmixx": "#38BDF8",
    "blackpink": "#F48FB1",
    "babymonster": "#E53935",
    "izone": "#F06292",
    "stayc": "#FF5E7E",
    "idle": "#EF4444",
    "zb1": "#5CA0FF",
}

GROUP_DISPLAY_NAMES: Dict[str, str] = {
    "kiiikiii": "KiiiKiii",
    "ive": "IVE",
    "monsta_x": "MONSTA X",
    "illit": "ILLIT",
    "seventeen": "SEVENTEEN",
    "bts": "BTS",
    "txt": "TXT",
    "enhypen": "ENHYPEN",
    "newjeans": "NewJeans",
    "boynextdoor": "BOYNEXTDOOR",
    "tws": "TWS",
    "shinee": "SHINee",
    "red_velvet": "Red Velvet",
    "nct_dream": "NCT DREAM",
    "aespa": "aespa",
    "riize": "RIIZE",
    "hearts2hearts": "Hearts2Hearts",
    "twice": "TWICE",
    "stray_kids": "Stray Kids",
    "itzy": "ITZY",
    "nmixx": "NMIXX",
    "blackpink": "BLACKPINK",
    "babymonster": "BABYMONSTER",
    "izone": "IZ*ONE",
    "stayc": "STAYC",
    "idle": "i-dle",
    "zb1": "ZB1",
}

# Verified Wikimedia / Wikipedia / Official source endpoints used if cache is missing
SOURCE_SPECS: Dict[str, Tuple[str, str]] = {
    "kiiikiii": ("wiki", "https://commons.wikimedia.org/w/api.php|File:KiiiKiii_logo.svg"),
    "ive": ("wiki", "https://en.wikipedia.org/w/api.php|File:Ive logo (Black).svg"),
    "monsta_x": ("wiki", "https://commons.wikimedia.org/w/api.php|File:Monsta X logo.svg"),
    "illit": ("wiki", "https://en.wikipedia.org/w/api.php|File:Illit logo.svg"),
    "seventeen": ("wiki", "https://commons.wikimedia.org/w/api.php|File:Seventeen new logo.jpg"),
    "bts": ("wiki", "https://commons.wikimedia.org/w/api.php|File:BTS_logo.svg"),
    "txt": ("wiki", "https://commons.wikimedia.org/w/api.php|File:TXT_Logo.png"),
    "enhypen": ("wiki", "https://commons.wikimedia.org/w/api.php|File:Enhypen_logo.svg"),
    "newjeans": ("wiki", "https://en.wikipedia.org/w/api.php|File:NewJeans Logo 1.svg"),
    "boynextdoor": ("wiki", "https://en.wikipedia.org/w/api.php|File:BOYNEXTDOOR Logo.png"),
    "tws": ("wiki", "https://commons.wikimedia.org/w/api.php|File:TWS LOGO.png"),
    "shinee": ("direct", "https://shinee.jp/images/8bdf0559d01e7009cfa3dbf13df331ac45b18d02.png"),
    "red_velvet": ("wiki", "https://commons.wikimedia.org/w/api.php|File:Red_Velvet_-_Summer_Magic_logo.svg"),
    "nct_dream": ("wiki", "https://commons.wikimedia.org/w/api.php|File:NCT_DREAM_logo.png"),
    "aespa": ("wiki", "https://en.wikipedia.org/w/api.php|File:Logo of Aespa (black).svg"),
    "riize": ("wiki", "https://commons.wikimedia.org/w/api.php|File:RIIZE_LOGO.svg"),
    "hearts2hearts": ("wiki", "https://commons.wikimedia.org/w/api.php|File:Hearts2Hearts logotype.svg"),
    "twice": ("wiki", "https://en.wikipedia.org/w/api.php|File:Logo of TWICE.svg"),
    "stray_kids": ("wiki", "https://ko.wikipedia.org/w/api.php|File:Stray Kids Logo 01.png"),
    "itzy": ("wiki", "https://en.wikipedia.org/w/api.php|File:Itzy logo.png"),
    "nmixx": ("wiki", "https://en.wikipedia.org/w/api.php|File:NMIXX logo.svg"),
    "blackpink": ("wiki", "https://ko.wikipedia.org/w/api.php|File:Logo of Blackpink.svg"),
    "babymonster": ("wiki", "https://commons.wikimedia.org/w/api.php|File:Babymonster_Logo.svg"),
    "izone": ("wiki", "https://en.wikipedia.org/w/api.php|File:IZONE Logo.png"),
    "stayc": ("wiki", "https://commons.wikimedia.org/w/api.php|File:STAYC logo.png"),
    "idle": ("wiki", "https://en.wikipedia.org/w/api.php|File:I-dle logo.svg"),
    "zb1": ("wiki", "https://commons.wikimedia.org/w/api.php|File:Zerobaseone Logo.png"),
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
    """Build and verify all 27 transparent group PNGs in web/public/brand/{group_id}.png."""
    BRAND_DIR.mkdir(parents=True, exist_ok=True)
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


def build_anchor_collage(target_w: int = 500, target_h: int = 330) -> Image.Image:
    """Build 2-row micro-collage of the 7 anchor logos (kiiikiii, illit, ive, seventeen, shinee, izone, stayc)."""
    row1 = _build_row_strip(
        ("kiiikiii", "illit", "ive"),
        max_widths_px={"kiiikiii": 250, "illit": 220, "ive": 155},
        target_heights_px={"kiiikiii": 106, "illit": 90, "ive": 116},
        overlap_ratio=-0.05,
        halo_filter_size=11,
        shadow_blur=2.4,
    )
    row2 = _build_row_strip(
        ("seventeen", "shinee", "izone", "stayc"),
        max_widths_px={"seventeen": 168, "shinee": 230, "izone": 195, "stayc": 215},
        target_heights_px={"seventeen": 116, "shinee": 86, "izone": 106, "stayc": 94},
        overlap_ratio=-0.04,
        halo_filter_size=11,
        shadow_blur=2.4,
    )

    norm_w = 1240
    r1 = row1.resize((norm_w, max(1, round(row1.height * norm_w / row1.width))), Image.Resampling.LANCZOS)
    r2 = row2.resize((norm_w, max(1, round(row2.height * norm_w / row2.width))), Image.Resampling.LANCZOS)

    overlap_y = round(min(r1.height, r2.height) * 0.02)
    pad = 36
    stack = Image.new("RGBA", (norm_w + pad * 2, r1.height + r2.height - overlap_y + pad * 2), (0, 0, 0, 0))
    r2_haloed, r2_pad = _render_layer_with_halo(
        r2, halo_filter_size=9, halo_color=BG_DARK, shadow_blur=2.2, shadow_offset=(0, 3), shadow_alpha=240
    )
    stack.alpha_composite(r1, dest=(pad, pad))
    stack.alpha_composite(r2_haloed, dest=(pad - r2_pad, pad + r1.height - overlap_y - r2_pad))

    sb = stack.getbbox()
    assert sb is not None
    trimmed = stack.crop(sb)
    return _scale_to_fit(trimmed, target_w, target_h)


def build_horizontal_lockup(target_size: Tuple[int, int] = (840, 200)) -> Image.Image:
    """Build 2x-supersampled IDOLFLIX composite header lockup (anchor collage + crimson badge + wordmark)."""
    ss = 2
    out_w, out_h = target_size
    W, H = out_w * ss, out_h * ss  # 1680x400

    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)

    # Left: 7-anchor micro-collage badge framed with subtle cinema glow
    collage = build_anchor_collage(target_w=540, target_h=340)
    cx = 26
    cy = (H - collage.height) // 2

    # Subtle crimson cinema aura behind the anchor collage
    aura = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ad = ImageDraw.Draw(aura)
    ax, ay = cx + collage.width // 2, H // 2
    for i in range(10, 0, -1):
        rx = round(290 * (i / 10))
        ry = round(170 * (i / 10))
        a = round(22 * ((1 - i / 10) ** 1.4))
        if a > 0:
            ad.ellipse((ax - rx, ay - ry, ax + rx, ay + ry), fill=(229, 9, 20, a))
    canvas.alpha_composite(aura)
    canvas.alpha_composite(collage, dest=(cx, cy))

    # Divider crimson accent bar
    div_x = cx + collage.width + 36
    draw.rounded_rectangle((div_x, 86, div_x + 8, H - 86), radius=4, fill=CRIMSON)

    # Right: Bold IDOLFLIX cinema wordmark + crimson badge pill
    wm_x = div_x + 36
    font_idol = _load_font(
        [r"C:\Windows\Fonts\ariblk.ttf", r"C:\Windows\Fonts\impact.ttf"],
        178,
    )
    # Render 'IDOL' in crisp #F5F2EB and 'FLIX' in cinema crimson #E50914 with #141414 halo
    wm_layer = Image.new("RGBA", (W - wm_x, H), (0, 0, 0, 0))
    wmd = ImageDraw.Draw(wm_layer)

    b_idol = wmd.textbbox((0, 0), "IDOL", font=font_idol)
    b_flix = wmd.textbbox((0, 0), "FLIX", font=font_idol)
    idol_w = b_idol[2] - b_idol[0]
    word_h = max(b_idol[3] - b_idol[1], b_flix[3] - b_flix[1])
    total_w = idol_w + (b_flix[2] - b_flix[0]) + 10
    if wm_x + total_w > W - 24:
        # Fit comfortably
        font_idol = _load_font([r"C:\Windows\Fonts\ariblk.ttf", r"C:\Windows\Fonts\impact.ttf"], 156)
        b_idol = wmd.textbbox((0, 0), "IDOL", font=font_idol)
        b_flix = wmd.textbbox((0, 0), "FLIX", font=font_idol)
        idol_w = b_idol[2] - b_idol[0]
        word_h = max(b_idol[3] - b_idol[1], b_flix[3] - b_flix[1])

    wy = 54 - b_idol[1]
    wmd.text((-b_idol[0], wy), "IDOL", font=font_idol, fill=INK_PRIMARY)
    wmd.text((idol_w + 8 - b_flix[0], wy), "FLIX", font=font_idol, fill=CRIMSON)

    # Bottom crimson cinema badge + Korean subtitle (legible even at h-7/h-8 navbar scale)
    badge_y = 54 + word_h + 22
    font_sub = _load_korean_font(bold=True, size=48)
    badge_text = "K-POP 27"
    font_badge = _load_font([r"C:\Windows\Fonts\ariblk.ttf", r"C:\Windows\Fonts\arialbd.ttf"], 36)
    bb = wmd.textbbox((0, 0), badge_text, font=font_badge)
    bw = (bb[2] - bb[0]) + 40
    bh = 56
    wmd.rounded_rectangle((0, badge_y, bw, badge_y + bh), radius=12, fill=CRIMSON)
    wmd.text((20 - bb[0], badge_y + (bh - (bb[3] - bb[1])) // 2 - bb[1] - 1), badge_text, font=font_badge, fill=INK_PRIMARY)

    sub_text = "아이돌플릭스"
    sb = wmd.textbbox((0, 0), sub_text, font=font_sub)
    wmd.text((bw + 22 - sb[0], badge_y + (bh - (sb[3] - sb[1])) // 2 - sb[1] - 2), sub_text, font=font_sub, fill=(235, 232, 224, 255))

    wm_bbox = wm_layer.getbbox()
    if wm_bbox:
        wm_trimmed = wm_layer.crop(wm_bbox)
        wm_haloed, wm_pad = _render_layer_with_halo(
            wm_trimmed, halo_filter_size=9, halo_color=BG_DARK, shadow_blur=2.0, shadow_offset=(0, 3), shadow_alpha=235
        )
        wy_dest = (H - wm_trimmed.height) // 2 - wm_pad
        canvas.alpha_composite(wm_haloed, dest=(wm_x - wm_pad, wy_dest))

    return canvas.resize(target_size, Image.Resampling.LANCZOS)


def _draw_crimson_glow_bg(size: Tuple[int, int], bar_height_ratio: float = 0.04) -> Image.Image:
    w, h = size
    bg = Image.new("RGBA", (w, h), BG_DARK)

    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    cx, cy = w // 2, round(h * 0.28)
    max_r = round(max(w, h) * 0.62)
    steps = 18
    for i in range(steps, 0, -1):
        r = round(max_r * (i / steps))
        alpha = round(38 * ((1 - i / steps) ** 1.7))
        if alpha > 0:
            gd.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(229, 9, 20, alpha))
    bg.alpha_composite(glow)

    if bar_height_ratio > 0:
        bar_h = max(2, round(h * bar_height_ratio))
        draw = ImageDraw.Draw(bg)
        draw.rectangle((0, h - bar_h, w, h), fill=CRIMSON)

    return bg


def build_square_emblem_icon(size: int, maskable: bool = True) -> Image.Image:
    """Build 2x-supersampled IDOLFLIX emblem icon (7-anchor collage + crimson IF cinema badge)."""
    ss = 2 if size >= 180 else 4
    S = size * ss
    canvas = _draw_crimson_glow_bg((S, S), bar_height_ratio=0.04)

    safe_ratio = 0.78 if maskable else 0.86
    safe_w = round(S * safe_ratio)
    safe_h = round(S * safe_ratio)

    # Top: bold IDOLFLIX mini mark; Middle/Bottom: 7-anchor collage
    collage = build_anchor_collage(target_w=safe_w, target_h=round(safe_h * 0.64))
    font_mark = _load_font([r"C:\Windows\Fonts\ariblk.ttf", r"C:\Windows\Fonts\impact.ttf"], round(S * 0.165))
    tmp = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    td = ImageDraw.Draw(tmp)
    b1 = td.textbbox((0, 0), "IDOL", font=font_mark)
    b2 = td.textbbox((0, 0), "FLIX", font=font_mark)
    w1, h1 = b1[2] - b1[0], b1[3] - b1[1]
    w2, h2 = b2[2] - b2[0], b2[3] - b2[1]
    gap = max(2, round(S * 0.012))
    total_w = w1 + gap + w2
    wx = (S - total_w) // 2
    top_pad = round((S - (max(h1, h2) + round(S * 0.06) + collage.height)) * 0.46)

    td.text((wx - b1[0], top_pad - b1[1]), "IDOL", font=font_mark, fill=INK_PRIMARY)
    td.text((wx + w1 + gap - b2[0], top_pad - b2[1]), "FLIX", font=font_mark, fill=CRIMSON)
    canvas.alpha_composite(tmp)

    cy = top_pad + max(h1, h2) + round(S * 0.06)
    cx = (S - collage.width) // 2
    canvas.alpha_composite(collage, dest=(cx, cy))

    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def build_tiny_favicon(size: int) -> Image.Image:
    """Build pixel-snapped crisp 5-agency cinema mosaic + crimson cinema bar for 16/32/48px."""
    # 5 agency accent tiles + crimson center mark
    tiles: Tuple[Tuple[str, ...], ...] = (
        ("kiiikiii", "ive", "illit"),
        ("seventeen", "shinee", "twice"),
        ("blackpink", "izone", "stayc"),
    )
    if size == 16:
        canvas = Image.new("RGBA", (16, 16), BG_DARK)
        draw = ImageDraw.Draw(canvas)
        draw.rectangle((0, 14, 15, 15), fill=CRIMSON)
        col_x = (2, 6, 10)
        row_y = (2, 6, 10)
        for r_idx, row in enumerate(tiles):
            for c_idx, gid in enumerate(row):
                x0 = col_x[c_idx]
                y0 = row_y[r_idx]
                draw.rectangle((x0, y0, x0 + 3, y0 + 2), fill=_hex_to_rgba(GROUP_ACCENTS[gid]))
        return canvas

    ss = 4
    S = size * ss
    canvas = Image.new("RGBA", (S, S), BG_DARK)
    draw = ImageDraw.Draw(canvas)
    bar_h = max(ss, round(S * 0.085))
    draw.rectangle((0, S - bar_h, S, S), fill=CRIMSON)

    pad_x = round(S * 0.10)
    pad_top = round(S * 0.10)
    pad_bot = round(S * 0.16)
    uw = S - pad_x * 2
    uh = S - pad_top - pad_bot
    tw = round(uw * 0.28)
    th = round(uh * 0.27)
    sx = round((uw - tw) / 2)
    sy = round((uh - th) / 2)
    rad = max(ss, round(min(tw, th) * 0.24))

    for r_idx, row in enumerate(tiles):
        for c_idx, gid in enumerate(row):
            x0 = pad_x + c_idx * sx
            y0 = pad_top + r_idx * sy
            draw.rounded_rectangle((x0, y0, x0 + tw, y0 + th), radius=rad, fill=_hex_to_rgba(GROUP_ACCENTS[gid]))

    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def build_og_image(size: Tuple[int, int] = (1200, 630)) -> Image.Image:
    """Build 1200x630 OpenGraph banner showcasing #141414 cinema backdrop, IDOLFLIX emblem, and anchor logo grid."""
    w, h = size
    canvas = _draw_crimson_glow_bg((w, h), bar_height_ratio=0.016)

    # Secondary soft rose/gold radial glow
    glow2 = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    g2d = ImageDraw.Draw(glow2)
    for i in range(12, 0, -1):
        r = round(380 * (i / 12))
        alpha = round(18 * ((1 - i / 12) ** 1.6))
        if alpha > 0:
            g2d.ellipse((w - 180 - r, h - 120 - r, w - 180 + r, h - 120 + r), fill=(244, 114, 182, alpha))
    canvas.alpha_composite(glow2)
    draw = ImageDraw.Draw(canvas)

    # Top pill badge
    font_pill = _load_korean_font(bold=True, size=20)
    pill_text = "IDOLFLIX · 아이돌플릭스 · 5대 기획사 27개 대표 그룹"
    pb = draw.textbbox((0, 0), pill_text, font=font_pill)
    pw = pb[2] - pb[0] + 54
    ph = 44
    px = (w - pw) // 2
    py = 36
    draw.rounded_rectangle(
        (px, py, px + pw, py + ph),
        radius=22,
        fill=(28, 28, 28, 235),
        outline=(245, 242, 235, 52),
        width=1,
    )
    draw.ellipse((px + 18, py + 17, px + 28, py + 27), fill=CRIMSON)
    draw.text((px + 38 - pb[0], py + (ph - (pb[3] - pb[1])) // 2 - pb[1] - 1), pill_text, font=font_pill, fill=INK_PRIMARY)

    # Main composite emblem
    lockup = build_horizontal_lockup(target_size=(924, 220))
    canvas.alpha_composite(lockup, dest=((w - lockup.width) // 2, 100))

    # Secondary showcase strip: 10 additional major group logos across 5 agencies
    showcase_ids = (
        "bts", "txt", "newjeans", "aespa", "riize",
        "twice", "stray_kids", "blackpink", "babymonster", "zb1",
    )
    strip = _build_row_strip(
        showcase_ids,
        max_widths_px={gid: 112 for gid in showcase_ids},
        target_heights_px={gid: 44 for gid in showcase_ids},
        overlap_ratio=-0.12,
        halo_filter_size=7,
        shadow_blur=1.6,
    )
    strip_fit = _scale_to_fit(strip, 1040, 56)
    canvas.alpha_composite(strip_fit, dest=((w - strip_fit.width) // 2, 340))

    # Main Korean headline
    font_title = _load_korean_font(bold=True, size=40)
    headline = "K-POP 27개 대표 그룹 · 공식 영상 & 덕질 아카이브"
    hb = draw.textbbox((0, 0), headline, font=font_title)
    hw = hb[2] - hb[0]
    draw.text(((w - hw) // 2 - hb[0], 426 - hb[1]), headline, font=font_title, fill=INK_PRIMARY)

    # Subtitle
    font_sub = _load_korean_font(bold=False, size=22)
    sub = "입덕 코스 · 활동 타임라인 · 덕질 사전 · 5대 기획사 유니버스 (STARSHIP · HYBE · SM · JYP · YG & Premier)"
    sb = draw.textbbox((0, 0), sub, font=font_sub)
    sw = sb[2] - sb[0]
    draw.text(((w - sw) // 2 - sb[0], 490 - sb[1]), sub, font=font_sub, fill=INK_MUTED)

    # 27-group color accent bar strip
    bar_w = 24
    bar_gap = 10
    total_w = len(GROUP_ORDER) * bar_w + (len(GROUP_ORDER) - 1) * bar_gap
    dx = (w - total_w) // 2
    dy = 548
    for gid in GROUP_ORDER:
        draw.rounded_rectangle(
            (dx, dy, dx + bar_w, dy + 6),
            radius=3,
            fill=_hex_to_rgba(GROUP_ACCENTS[gid]),
        )
        dx += bar_w + bar_gap

    return canvas.convert("RGB")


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
