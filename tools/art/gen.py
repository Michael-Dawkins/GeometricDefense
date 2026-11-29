#!/usr/bin/env python3
"""Generate the illustrated assets of Geometric Defense with OpenAI's image API.

Resumable and idempotent: an asset whose raw file art-src/<name>.png exists is skipped
unless `--force <name>` is given. Every API call is appended to tools/art/log.jsonl and
the running cost is checked against a hard budget before each call.

    python3 -I tools/art/gen.py --all                 # everything missing
    python3 -I tools/art/gen.py title cut-intro-1     # only these (if missing)
    python3 -I tools/art/gen.py --force title         # regenerate one (old raw kept in art-src/_old/)
    python3 -I tools/art/gen.py --list                # status + spend
"""
import argparse
import base64
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / "tools" / "art"
RAW = ROOT / "art-src"
LOG = ART / "log.jsonl"
KEY_FILE = Path.home() / ".config" / "mimamo" / "openai_api_key"
API = "https://api.openai.com/v1"
BUDGET = 7.43  # cumulative: waves 1+2 spent 3.43; wave 3 is capped at 4 on top of that

# US dollars per million tokens (same for sunburst and flare on this account).
PRICE = {"text_in": 5.0, "image_in": 8.0, "image_out": 30.0}
# Conservative fallback when the response carries no usage (medium quality).
FALLBACK_MEDIUM = {"1024x1024": 0.05, "1536x1024": 0.07, "1024x1536": 0.07}
QUALITY_FACTOR = {"low": 0.3, "medium": 1.0, "high": 4.0}

_lock = threading.Lock()
_reserved = 0.0


def fallback_cost(size, quality):
    return FALLBACK_MEDIUM.get(size, 0.07) * QUALITY_FACTOR.get(quality, 4.0)


def spent():
    total, calls = 0.0, 0
    if LOG.exists():
        for line in LOG.read_text().splitlines():
            if line.strip():
                total += json.loads(line).get("cost_usd", 0.0)
                calls += 1
    return total, calls


def cost_from_usage(usage, size, quality):
    if not usage or not usage.get("output_tokens"):
        return fallback_cost(size, quality), True
    d = usage.get("input_tokens_details") or {}
    inp = usage.get("input_tokens", 0)
    img_in = d.get("image_tokens", 0)
    txt_in = d.get("text_tokens", inp - img_in)
    c = (txt_in * PRICE["text_in"] + img_in * PRICE["image_in"]
         + usage["output_tokens"] * PRICE["image_out"]) / 1e6
    return c, False


def log_call(entry):
    with _lock:
        with LOG.open("a") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")


def multipart(fields, files):
    b = "----art" + uuid.uuid4().hex
    out = bytearray()
    for k, v in fields:
        out += f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    for k, name, data in files:
        out += (f'--{b}\r\nContent-Disposition: form-data; name="{k}"; filename="{name}"\r\n'
                f"Content-Type: image/png\r\n\r\n").encode() + data + b"\r\n"
    out += f"--{b}--\r\n".encode()
    return bytes(out), f"multipart/form-data; boundary={b}"


def call_api(asset, prompt, key):
    size, quality, model = asset["size"], asset["quality"], asset["model"]
    refs = asset.get("refs") or []
    if refs:
        fields = [("model", model), ("prompt", prompt), ("size", size), ("quality", quality),
                  ("n", "1"), ("output_format", "png")]
        if asset.get("transparent"):
            fields.append(("background", "transparent"))
        if asset.get("input_fidelity"):
            fields.append(("input_fidelity", asset["input_fidelity"]))
        files = [("image[]", f"ref-{i + 1}.png", (RAW / f"{r}.png").read_bytes())
                 for i, r in enumerate(refs)]
        body, ctype = multipart(fields, files)
        url = f"{API}/images/edits"
    else:
        payload = {"model": model, "prompt": prompt, "size": size, "quality": quality,
                   "n": 1, "output_format": "png"}
        if asset.get("transparent"):
            payload["background"] = "transparent"
        body, ctype = json.dumps(payload).encode(), "application/json"
        url = f"{API}/images/generations"
    req = urllib.request.Request(url, data=body, method="POST",
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": ctype})
    try:
        with urllib.request.urlopen(req, timeout=420) as resp:
            return json.loads(resp.read()), None
    except urllib.error.HTTPError as e:
        return None, f"HTTP {e.code}: {e.read().decode(errors='replace')[:600]}"
    except Exception as e:  # timeout, network: the call may have been billed
        return None, f"{type(e).__name__}: {e}"


def generate(asset, style, key):
    global _reserved
    name = asset["name"]
    est = fallback_cost(asset["size"], asset["quality"])
    with _lock:
        total, _ = spent()
        if total + _reserved + est > BUDGET:
            print(f"[{name}] SKIPPED: budget (spent {total:.2f} + reserved {_reserved:.2f} + {est:.2f} > {BUDGET})")
            return False
        _reserved += est
    prompt = asset["prompt"].strip() + "\n\nStyle: " + style[asset.get("style", "default")]
    t0 = time.time()
    try:
        value, err = call_api(asset, prompt, key)
        entry = {"time": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "asset": name, "model": asset["model"],
                 "size": asset["size"], "quality": asset["quality"],
                 "endpoint": "edits" if asset.get("refs") else "generations",
                 "seconds": round(time.time() - t0, 1)}
        if err:
            # A 4xx is not billed; anything else is logged at the conservative estimate.
            billed = not err.startswith("HTTP 4")
            entry.update(ok=False, error=err, cost_usd=est if billed else 0.0, cost_estimated=True)
            log_call(entry)
            print(f"[{name}] ERROR {err}")
            return False
        cost, estimated = cost_from_usage(value.get("usage"), asset["size"], asset["quality"])
        entry.update(ok=True, usage=value.get("usage"), cost_usd=round(cost, 5), cost_estimated=estimated)
        data = base64.b64decode(value["data"][0]["b64_json"])
        RAW.mkdir(exist_ok=True)
        dest = RAW / f"{name}.png"
        if dest.exists():
            old = RAW / "_old"
            old.mkdir(exist_ok=True)
            n = len(list(old.glob(f"{name}-*.png"))) + 1
            dest.rename(old / f"{name}-{n}.png")
        tmp = dest.with_suffix(".png.tmp")
        tmp.write_bytes(data)
        tmp.rename(dest)
        log_call(entry)
        print(f"[{name}] ok {entry['seconds']}s ${cost:.3f}")
        return True
    finally:
        with _lock:
            _reserved -= est


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("names", nargs="*")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--force", action="append", default=[])
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--jobs", type=int, default=4)
    a = ap.parse_args()

    cfg = json.loads((ART / "assets.json").read_text())
    defaults = cfg.get("defaults", {})
    assets = [{**defaults, **x} for x in cfg["assets"]]
    by_name = {x["name"]: x for x in assets}
    if a.list:
        for x in assets:
            print(f"{'done' if (RAW / (x['name'] + '.png')).exists() else '----'}  {x['name']}  {x['size']} {x['quality']}")
        t, c = spent()
        print(f"spent ${t:.2f} in {c} calls (budget ${BUDGET})")
        return
    wanted = list(by_name) if a.all else list(a.names) + a.force
    unknown = [n for n in wanted if n not in by_name]
    if unknown:
        sys.exit(f"unknown asset(s): {unknown}")
    todo = [by_name[n] for n in dict.fromkeys(wanted)
            if n in a.force or not (RAW / f"{n}.png").exists()]
    if not todo:
        print("nothing to do")
        return
    key = KEY_FILE.read_text().strip()
    # Assets with references wait for their references (second pass).
    first = [x for x in todo if not x.get("refs")]
    second = [x for x in todo if x.get("refs")]
    for batch in (first, second):
        batch = [x for x in batch if all((RAW / f"{r}.png").exists() for r in x.get("refs") or [])]
        with ThreadPoolExecutor(max_workers=a.jobs) as ex:
            list(ex.map(lambda x: generate(x, cfg["style"], key), batch))
    t, c = spent()
    print(f"spent ${t:.2f} in {c} calls (budget ${BUDGET})")


if __name__ == "__main__":
    main()
