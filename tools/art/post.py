#!/usr/bin/env python3
"""Post-process raw PNGs (art-src/) into optimised WebP finals (public/assets/art/) + manifest.json,
and build review contact sheets in art-src/.

    python3 -I tools/art/post.py            # finals + manifest + contact sheets
    python3 -I tools/art/post.py --sheets   # contact sheets only
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "art-src"
OUT = ROOT / "public" / "assets" / "art"
FINAL = {  # kind -> (width, height, alpha, max bytes)
    "portrait": (768, 1152, True, 250_000),
    "boss": (512, 512, True, 250_000),
    "title": (1920, 1280, False, 450_000),
    "map": (1920, 1280, False, 450_000),
    "battle": (1920, 1280, False, 450_000),
    "cutscene": (1920, 1280, False, 450_000),
    "location": (1920, 1280, False, 450_000),
    "ui": (1920, 1280, False, 450_000),
    "codex": (640, 640, False, 120_000),
    "icon": (256, 256, True, 40_000),
    "logo": (1600, None, True, 200_000),  # cropped to its content + margin, height follows
}


def side_fade(w, h, frac=0.07):
    """Alpha ramp on the left and right edges: shoulders cut by the frame fade out instead of ending in a hard line."""
    n = int(w * frac)
    row = [min(255, round(255 * min(x, w - 1 - x) / n)) for x in range(w)]
    return Image.frombytes("L", (w, 1), bytes(row)).resize((w, h))


def assets():
    return json.loads((ROOT / "tools" / "art" / "assets.json").read_text())["assets"]


def finals():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = []
    for a in assets():
        src = RAW / f"{a['name']}.png"
        if not src.exists():
            print(f"MISSING {a['name']}")
            continue
        w, h, alpha, limit = FINAL[a["kind"]]
        limit = a.get("max_bytes", limit)
        im = Image.open(src).convert("RGBA" if alpha else "RGB")
        if h is None:
            box = im.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
            m = round(0.04 * (box[2] - box[0]))
            im = im.crop((max(0, box[0] - m), max(0, box[1] - m), min(im.width, box[2] + m), min(im.height, box[3] + m)))
            h = round(w * im.height / im.width)
        elif im.width * h != im.height * w:
            raise SystemExit(f"{a['name']}: aspect ratio {im.size} does not match {w}x{h}")
        im = im.resize((w, h), Image.LANCZOS)
        if alpha:
            lo, hi = im.getchannel("A").getextrema()
            if lo != 0 or hi < 200:
                raise SystemExit(f"{a['name']}: no real transparency (alpha {lo}..{hi})")
        if a["kind"] == "portrait":
            im.putalpha(ImageChops.multiply(im.getchannel("A"), side_fade(w, h)))
        dest = OUT / f"{a['name']}.webp"
        for q in (82, 78, 74, 70, 65, 60, 55):
            im.save(dest, "WEBP", quality=q, method=6, alpha_quality=90)
            if dest.stat().st_size <= limit:
                break
        print(f"{a['name']:28s} {w}x{h} q{q} {dest.stat().st_size / 1024:6.0f} KB")
        manifest.append({"name": a["name"], "file": dest.name, "width": w, "height": h,
                         "kind": a["kind"], "alpha": alpha})
    (OUT / "manifest.json").write_text(json.dumps({"assets": manifest}, indent=2) + "\n")


def sheet(names, cols, cell, dest, bg=(28, 30, 40)):
    names = [n for n in names if (RAW / f"{n}.png").exists()]
    if not names:
        return
    rows = -(-len(names) // cols)
    out = Image.new("RGB", (cols * cell[0], rows * cell[1]), bg)
    for i, n in enumerate(names):
        im = Image.open(RAW / f"{n}.png").convert("RGBA").resize(cell, Image.LANCZOS)
        out.paste(im, ((i % cols) * cell[0], (i // cols) * cell[1]), im)
    out.save(RAW / dest, quality=88)


def sheets():
    a = assets()
    by = lambda k: [x["name"] for x in a if x["kind"] == k]
    sheet(by("portrait"), 6, (320, 480), "_sheet-portraits.jpg")
    sheet(by("title") + by("map") + by("battle"), 3, (512, 341), "_sheet-places.jpg")
    sheet(by("cutscene"), 3, (512, 341), "_sheet-cutscenes.jpg")
    sheet(by("location") + by("ui"), 3, (640, 427), "_sheet-locations.jpg")
    sheet([n for n in by("battle") if n.startswith("battle-")], 3, (640, 427), "_sheet-battles.jpg")
    sheet(by("codex"), 6, (320, 320), "_sheet-codex.jpg")
    sheet(by("icon") * 2, 4, (256, 256), "_sheet-icons.jpg")


if __name__ == "__main__":
    if "--sheets" not in sys.argv:
        finals()
    sheets()
