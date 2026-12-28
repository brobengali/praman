from __future__ import annotations

import math
import subprocess
import wave
from pathlib import Path
from typing import Callable

import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H = 1280, 720
FPS = 30
FFMPEG = (
    r"C:\Users\rahul\AppData\Local\Microsoft\WinGet\Packages"
    r"\Gyan.FFmpeg.Essentials_Microsoft.Winget.Source_8wekyb3d8bbwe"
    r"\ffmpeg-9.0.1-essentials_build\bin\ffmpeg.exe"
)

INK = (15, 23, 42)
WHITE = (255, 255, 255)
CREAM = (250, 248, 240)
GOLD = (250, 204, 21)
RED = (185, 28, 28)
RED_DARK = (140, 18, 18)
BLUE = (29, 78, 216)
BLUE_DARK = (20, 52, 150)
GREEN = (21, 128, 61)
MUTED = (71, 85, 105)


def _font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        ["C:/Windows/Fonts/impact.ttf", "C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/segoeuib.ttf"]
        if bold
        else ["C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf"]
    )
    for p in candidates:
        if Path(p).exists():
            return ImageFont.truetype(p, size=size)
    return ImageFont.load_default()


def _mono(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for p in ["C:/Windows/Fonts/consolab.ttf", "C:/Windows/Fonts/consola.ttf"]:
        if Path(p).exists():
            return ImageFont.truetype(p, size=size)
    return _font(size, bold=True)


F_HERO = _font(84, bold=True)
F_H1 = _font(46, bold=True)
F_H2 = _font(28, bold=True)
F_CARD_TITLE = _font(20, bold=True)
F_BODY = _font(19, bold=False)
F_BADGE = _font(15, bold=True)
F_MONO_LG = _mono(28)
F_MONO = _mono(19)


def _make_sunburst_bg(c1: tuple[int, int, int], c2: tuple[int, int, int], n_rays: int = 24) -> Image.Image:
    """Pre-render a comic-book radial sunburst + halftone background."""
    yy, xx = np.mgrid[0:H, 0:W]
    cx, cy = W * 0.5, H * 0.52
    angles = np.arctan2(yy - cy, xx - cx)
    ray_idx = np.floor(((angles + math.pi) / (2 * math.pi)) * n_rays).astype(np.int32)
    mask = (ray_idx % 2) == 0

    arr = np.zeros((H, W, 3), dtype=np.uint8)
    arr[mask] = c1
    arr[~mask] = c2

    # Subtle Ben-Day halftone dots every 18px
    dot_mask = ((xx % 18) < 3) & ((yy % 18) < 3)
    arr[dot_mask] = np.clip(arr[dot_mask].astype(np.int16) - 18, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, mode="RGB")


BG_RED = _make_sunburst_bg(RED, RED_DARK)
BG_BLUE = _make_sunburst_bg(BLUE, BLUE_DARK)
BG_GOLD = _make_sunburst_bg((234, 179, 8), (202, 138, 4))


def _comic_box(
    draw: ImageDraw.ImageDraw,
    xy: tuple[int, int, int, int],
    fill: tuple[int, int, int] = WHITE,
    outline: tuple[int, int, int] = INK,
    width: int = 4,
    shadow: int = 7,
) -> None:
    x1, y1, x2, y2 = xy
    if shadow > 0:
        draw.rectangle([x1 + shadow, y1 + shadow, x2 + shadow, y2 + shadow], fill=INK)
    draw.rectangle([x1, y1, x2, y2], fill=fill, outline=outline, width=width)


def _header_strip(draw: ImageDraw.ImageDraw, left: str, right: str) -> None:
    _comic_box(draw, (32, 20, 420, 56), fill=GOLD, width=3, shadow=4)
    draw.text((46, 29), left, fill=INK, font=F_BADGE)
    _comic_box(draw, (W - 340, 20, W - 32, 56), fill=WHITE, width=3, shadow=4)
    draw.text((W - 322, 29), right, fill=INK, font=F_BADGE)


def _comic_title(draw: ImageDraw.ImageDraw, x: int, y: int, text: str, font: ImageFont.ImageFont, fill: tuple[int, int, int] = GOLD) -> None:
    draw.text((x + 5, y + 5), text, fill=INK, font=font)
    draw.text((x, y), text, fill=fill, font=font)


def _load_invoice_thumb(size: tuple[int, int]) -> Image.Image:
    p = Path("data/pramaan_stress/images/INV-2026-0000.png")
    if p.exists():
        im = Image.open(p).convert("RGB")
        return im.resize(size, Image.Resampling.LANCZOS)
    im = Image.new("RGB", size, WHITE)
    d = ImageDraw.Draw(im)
    d.text((30, 40), "INV-2026-0000\nTotal: ₹14,160", fill=INK, font=F_H2)
    return im


INV_PANEL = _load_invoice_thumb((480, 560))


def render_scene_1(t: float, dur: float) -> Image.Image:
    img = BG_RED.copy()
    draw = ImageDraw.Draw(img)
    _header_strip(draw, "PRAMAAN  •  ZERO SILENT ERRORS", "EVERY VALUE EARNS TRUST")
    _comic_title(draw, 44, 78, "PRAMAAN", F_HERO, fill=GOLD)

    # Speech bubble
    _comic_box(draw, (44, 210, 660, 470), fill=WHITE, width=4, shadow=8)
    lines = [
        "THE JSON IS 100% VALID.",
        "EVERY FIELD IS FILLED.",
        "",
        "SO WHY DID WE JUST OVERPAY",
        "BY Rs. 1,27,440 ON ONE INVOICE?",
    ]
    cy = 240
    for idx, ln in enumerate(lines):
        if t > idx * 0.6:
            col = RED if "1,27,440" in ln else INK
            draw.text((76, cy), ln, fill=col, font=F_H2 if idx >= 3 else F_BODY)
        cy += 40

    # Bottom caption pill
    _comic_box(draw, (44, 520, 660, 610), fill=(15, 23, 42), outline=GOLD, width=3, shadow=6)
    draw.text((64, 548), "INV-2026-0042  •  PRINTED Rs. 14,160 | AI READ Rs. 1,41,600", fill=GOLD, font=F_BADGE)

    # Right comic panel: actual invoice + pulsing error box
    _comic_box(draw, (710, 84, 1230, 676), fill=CREAM, width=5, shadow=9)
    img.paste(INV_PANEL, (730, 100))
    if t > 2.0:
        pulse = 3 + int(2 * math.sin(t * 6))
        draw.rectangle([1070, 456, 1188, 494], outline=RED, width=pulse)
        _comic_box(draw, (740, 588, 1200, 654), fill=RED, width=3, shadow=4)
        draw.text((764, 608), "SILENT 10x ERROR: Rs. 1,41,600", fill=WHITE, font=F_CARD_TITLE)
    return img


def render_scene_2(t: float, dur: float) -> Image.Image:
    img = BG_GOLD.copy()
    draw = ImageDraw.Draw(img)
    _header_strip(draw, "ONE INVOICE  •  THREE FAILURE MODES", "WHY SCHEMA CHECKS FAIL")
    _comic_title(draw, 44, 78, "VALID JSON CAN STILL LIE", F_H1, fill=WHITE)

    cards = [
        ("01 • MISSING DECIMAL", "Rs. 14,160 -> Rs. 1,41,600", "10x silent extraction error", RED, 0.4),
        ("02 • STAMP OCCLUSION", "PAID STAMP COVERS TOTAL", "Model guesses; must ABSTAIN", BLUE, 3.2),
        ("03 • SOURCE TYPO", "VENDOR BILL HAS BAD MATH", "Flag discrepancy; don't fake-fix", (180, 83, 9), 6.4),
    ]
    for i, (tag, big, sub, col, start_t) in enumerate(cards):
        x1 = 44 + i * 404
        x2 = x1 + 380
        _comic_box(draw, (x1, 175, x2, 650), fill=WHITE, width=5, shadow=8)
        _comic_box(draw, (x1 + 18, 196, x2 - 18, 248), fill=col, width=3, shadow=0)
        draw.text((x1 + 30, 212), tag, fill=WHITE, font=F_BADGE)
        if t >= start_t:
            draw.text((x1 + 24, 300), big, fill=INK, font=F_CARD_TITLE)
            draw.text((x1 + 24, 370), sub, fill=MUTED, font=F_BODY)
            _comic_box(draw, (x1 + 24, 520, x2 - 24, 608), fill=CREAM, width=3, shadow=4)
            draw.text((x1 + 42, 550), "B0 VANILLA ACCEPTS ALL 3", fill=RED, font=F_BADGE)
    return img


def render_scene_3(t: float, dur: float) -> Image.Image:
    img = BG_BLUE.copy()
    draw = ImageDraw.Draw(img)
    _header_strip(draw, "TRACK 3  •  ZERO SILENT ERRORS", "PATRAM 1.5 VERIFIER")
    _comic_title(draw, 44, 74, "MEET PRAMAAN", F_HERO, fill=GOLD)

    boxes = [
        ("01  PATRAM 1.5", "Extract JSON + confidences"),
        ("02  HARD RULES", "INR commas, GSTIN, dates, math"),
        ("03  CONSTRAINT GRAPH", "Pinpoint the exact suspect field"),
        ("04  TARGETED RETRY", "1x crop re-read or ABSTAIN"),
    ]
    for i, (title, desc) in enumerate(boxes):
        col_i = i % 2
        row_i = i // 2
        x1 = 44 + col_i * 316
        y1 = 196 + row_i * 170
        _comic_box(draw, (x1, y1, x1 + 296, y1 + 144), fill=WHITE, width=4, shadow=6)
        draw.text((x1 + 20, y1 + 24), title, fill=BLUE, font=F_CARD_TITLE)
        draw.text((x1 + 20, y1 + 70), desc, fill=INK, font=F_BODY)

    # Right showcase panel
    _comic_box(draw, (700, 92, 1236, 540), fill=CREAM, width=5, shadow=8)
    img.paste(INV_PANEL.resize((420, 420), Image.Resampling.LANCZOS), (758, 106))

    # Bottom 4-step progress bar
    steps = ["01 EXTRACT", "02 VERIFY", "03 DECIDE", "04 EVIDENCE"]
    active = min(3, int((t / max(0.1, dur)) * 4))
    for i, st in enumerate(steps):
        sx1 = 44 + i * 302
        fill = GOLD if i == active else WHITE
        _comic_box(draw, (sx1, 586, sx1 + 284, 660), fill=fill, width=4, shadow=5)
        draw.text((sx1 + 28, 610), st, fill=INK, font=F_CARD_TITLE)
    return img


def render_scene_4(t: float, dur: float) -> Image.Image:
    img = BG_GOLD.copy()
    draw = ImageDraw.Draw(img)
    _header_strip(draw, "STEP 02  •  DETERMINISTIC VERIFICATION", "HARD RULES + CROP RETRY")
    _comic_title(draw, 44, 72, "CATCH. LOCALIZE. RECOVER.", F_H1, fill=INK)

    # Left: Hard Rules
    _comic_box(draw, (44, 152, 620, 664), fill=WHITE, width=5, shadow=8)
    draw.text((68, 174), "HARD RULE ENGINE", fill=INK, font=F_H2)
    rules = [
        ("Indian Number Parse", "1,41,600 -> 141600", True),
        ("GSTIN Mod-36 Checksum", "29AABCB...1Z2", True),
        ("Line-Item Subtotal", "12 x 1,000 = 12,000", True),
        ("Grand Total Equation", "12,000 + 2,160 != 1,41,600", False),
        ("Crop Sharpness Proxy", "Laplacian Variance Check", True),
    ]
    ry = 240
    for idx, (name, detail, ok) in enumerate(rules):
        if t > idx * 0.8:
            badge_col = GREEN if ok else RED
            badge_txt = "PASS" if ok else "FAIL"
            _comic_box(draw, (68, ry, 592, ry + 66), fill=CREAM, width=2, shadow=0)
            draw.text((84, ry + 10), name, fill=INK, font=F_CARD_TITLE)
            draw.text((84, ry + 36), detail, fill=MUTED, font=F_MONO)
            _comic_box(draw, (496, ry + 14, 578, ry + 50), fill=badge_col, width=2, shadow=0)
            draw.text((512, ry + 22), badge_txt, fill=WHITE, font=F_BADGE)
        ry += 80

    # Right: Targeted Retry Recovery
    _comic_box(draw, (656, 152, 1236, 664), fill=WHITE, width=5, shadow=8)
    draw.text((684, 174), "1x TARGETED REGION RETRY", fill=BLUE, font=F_H2)
    _comic_box(draw, (684, 240, 1208, 360), fill=(254, 242, 242), outline=RED, width=3, shadow=0)
    draw.text((706, 258), "INITIAL EXTRACTION (SUSPECT)", fill=RED, font=F_BADGE)
    draw.text((706, 294), "total = Rs. 1,41,600", fill=INK, font=F_MONO_LG)

    if t > 4.5:
        _comic_box(draw, (684, 396, 1208, 524), fill=(240, 253, 244), outline=GREEN, width=3, shadow=0)
        draw.text((706, 414), "CROPPED RE-READ -> CORRECTED", fill=GREEN, font=F_BADGE)
        draw.text((706, 452), "total = Rs. 14,160  [ACCEPT]", fill=INK, font=F_MONO_LG)

    _comic_box(draw, (684, 562, 1208, 636), fill=GOLD, width=3, shadow=4)
    draw.text((712, 586), "SOURCE TYPO? FLAGGED AS REVIEW, NEVER FAKE-FIXED", fill=INK, font=F_BADGE)
    return img


def render_scene_5(t: float, dur: float) -> Image.Image:
    img = BG_BLUE.copy()
    draw = ImageDraw.Draw(img)
    _header_strip(draw, "PRAMAAN-STRESS  •  52 HELD-OUT PAGES", "MEASURED RESULTS (MOCK)")
    _comic_title(draw, 44, 72, "SILENT ERROR RATE: 11.22% -> 0.00%", F_H1, fill=GOLD)

    _comic_box(draw, (44, 152, 1236, 616), fill=WHITE, width=5, shadow=8)
    rows = [
        ("B0  Vanilla Patram", 11.22, "100.0% cov", RED),
        ("B1  Improved Prompt", 5.77, "100.0% cov", (217, 119, 6)),
        ("B2  Hard Rules Only", 2.13, "90.38% cov", BLUE),
        ("B3  Rules + Selective", 0.00, "88.46% cov", GREEN),
        ("B4  B3 + Targeted Retry", 0.00, "89.42% cov  •  1.58 calls/doc", GREEN),
    ]
    ry = 186
    for idx, (label, ser, meta, col) in enumerate(rows):
        prog = max(0.0, min(1.0, (t - idx * 1.1) / 0.8))
        draw.text((68, ry + 14), label, fill=INK, font=F_CARD_TITLE)
        bar_max = 380
        bar_w = int((ser / 12.0) * bar_max * prog)
        _comic_box(draw, (346, ry + 12, 346 + bar_max, ry + 48), fill=CREAM, width=2, shadow=0)
        if bar_w > 0:
            draw.rectangle([348, ry + 14, 348 + bar_w, ry + 46], fill=col)
        draw.text((748, ry + 16), f"{ser:.2f}% SER ({meta})", fill=col, font=F_MONO)
        ry += 82

    _comic_box(draw, (44, 634, 1236, 686), fill=INK, outline=GOLD, width=2, shadow=0)
    draw.text(
        (68, 650),
        "NOTE: Results from deterministic mock Patram client (MOCK_PATRAM=1). Clopper-Pearson 95% CI upper bound = 1.31%.",
        fill=GOLD,
        font=F_BADGE,
    )
    return img


def render_scene_6(t: float, dur: float) -> Image.Image:
    img = BG_BLUE.copy()
    draw = ImageDraw.Draw(img)
    _header_strip(draw, "OPEN SOURCE  •  TRACK 3  •  PATRAM 1.5", "BUILT FOR ZERO SILENT ERRORS")
    _comic_title(draw, 54, 120, "PRAMAAN", F_HERO, fill=GOLD)

    _comic_box(draw, (54, 250, 700, 390), fill=WHITE, width=4, shadow=8)
    draw.text((84, 300), "Every extracted value must earn its trust.", fill=INK, font=F_H2)

    _comic_box(draw, (54, 434, 700, 536), fill=GOLD, width=4, shadow=8)
    draw.text((86, 468), "praman-lovat.vercel.app", fill=INK, font=F_H1)

    _comic_box(draw, (740, 110, 1226, 620), fill=CREAM, width=5, shadow=9)
    img.paste(INV_PANEL.resize((446, 480), Image.Resampling.LANCZOS), (760, 125))
    return img


def _wav_duration(path: Path) -> float:
    with wave.open(str(path), "rb") as w:
        return w.getnframes() / float(w.getframerate())


def main() -> None:
    assets = Path("outputs/promo_assets")
    scenes: list[tuple[Callable[[float, float], Image.Image], Path, float]] = []
    renderers = [render_scene_1, render_scene_2, render_scene_3, render_scene_4, render_scene_5, render_scene_6]

    for i, fn in enumerate(renderers, start=1):
        wav = assets / f"vo_{i}.wav"
        dur = _wav_duration(wav) + 0.7
        scenes.append((fn, wav, dur))

    part_mp4s: list[Path] = []
    for idx, (fn, wav, dur) in enumerate(scenes, start=1):
        out_part = assets / f"part_{idx}.mp4"
        part_mp4s.append(out_part)
        n_frames = int(round(dur * FPS))
        cmd = [
            FFMPEG,
            "-y",
            "-f", "rawvideo",
            "-vcodec", "rawvideo",
            "-s", f"{W}x{H}",
            "-pix_fmt", "rgb24",
            "-r", str(FPS),
            "-i", "-",
            "-i", str(wav),
            "-c:v", "libx264",
            "-pix_fmt", "yuv420p",
            "-af", "apad",
            "-c:a", "aac",
            "-b:a", "192k",
            "-t", f"{dur:.3f}",
            str(out_part),
        ]
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        assert proc.stdin is not None
        for f_idx in range(n_frames):
            t = f_idx / FPS
            frame = fn(t, dur)
            proc.stdin.write(frame.tobytes())
        proc.stdin.close()
        proc.wait()
        print(f"Rendered {out_part} ({dur:.2f}s)")

    concat_list = assets / "concat.txt"
    concat_list.write_text("\n".join(f"file '{p.name}'" for p in part_mp4s), encoding="utf-8")
    final_mp4 = Path("outputs/pramaan-promo.mp4")
    subprocess.run(
        [FFMPEG, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list), "-c", "copy", str(final_mp4)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    print(f"DONE: {final_mp4}")


if __name__ == "__main__":
    main()
