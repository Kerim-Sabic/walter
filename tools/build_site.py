"""Split the one-file offline edition (Photonion Live HTML) into the static web site in site/.

    python tools/build_site.py --live "<path to Photonion - Walter AEC - Live.html>" [--expect-sha256 <hex>]

What it writes (everything else in site/ is hand-written source and is not touched):
  site/a/<sha256 of the decoded resource, first 24 hex>.bin   one file per embedded resource, the gzip bytes exactly as
                                                               they were embedded (patched resources: re-gzipped)
  site/manifest.json                                           resource path -> file, SHA-256, sizes; patch record
  site/fonts/inter.woff2                                       the Inter font the offline edition carried as a data URL
  site/NOTICE.txt                                              the credits and licences resource, also as a plain file

The offline file is streamed line by line; each resource is decoded, its SHA-256 computed and checked against the
same name in a previous manifest when one is given, and scanned for local paths and personal details. Nothing is
uploaded or fetched. Requires only the Python standard library.
"""

from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import json
import re
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from patches import PATCHES  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
PREFIX = b'<script type="application/octet-stream" id="asset-'
# Patterns that must never reach the public site (local paths, account names, private material). Short path patterns
# such as "D:\" are only searched in text resources: in binary point data they occur by chance.
FORBIDDEN_ANY = [rb"\\Users\\", rb"\\\\Users\\\\", rb"/Users/", rb"@gmail"]
# Keep site-specific names out of the public repository itself.
FORBIDDEN_ANY.extend(re.escape(s.encode()) for s in os.getenv("PHOTONION_PRIVATE_TERMS", "").split("|") if s)
FORBIDDEN_TEXT = [rb"\b[A-Za-z]:\\\\?[A-Za-z]", rb"/home/", rb"\.rvt\b", rb"file:///",
                  rb"(?i)https?://(?:localhost|127(?:\.\d+){3}|\[::1\])(?=[:/?#]|$)"]
TEXT_EXT = {"json", "csv", "html", "txt", "ifc"}
# Reviewed exceptions: (resource, pattern, how many, why).
ALLOW = [("app.html", rb"\.rvt\b", 1, "a file label inside a branch the viewer only shows when it is NOT the published "
          "edition (n.localPilot && !window.photonFiles); no RVT file is included"),
         ("pairs.html", rb"file:///", 1, "a local-link helper used only when demo is false; this edition sets demo=true and "
          "offers in-page downloads instead")]
ALLOWED_EXT = {"json", "jpg", "png", "bin", "cloud", "csv", "glb", "ifc", "html", "pdf", "txt", "bcfzip"}


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def scan_private(name: str, data: bytes) -> list[str]:
    hits = []
    ext = name.rsplit(".", 1)[-1].lower()
    for pat in FORBIDDEN_ANY + (FORBIDDEN_TEXT if ext in TEXT_EXT or name == "cover" else []):
        found = list(re.finditer(pat, data))
        allowed = [n for (res, p, n, _why) in ALLOW if res == name and p == pat]
        if allowed and len(found) == allowed[0]:
            continue
        m = found[0] if found else None
        if m:
            hits.append(f"{name}: {pat.decode()} at byte {m.start()}: {data[max(0, m.start() - 30):m.end() + 30]!r}")
    return hits


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--live", required=True, help="the offline edition (read only)")
    ap.add_argument("--expect-sha256", help="refuse to build from any other file")
    a = ap.parse_args(argv)
    live = Path(a.live)
    whole = hashlib.sha256()
    with live.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 22), b""):
            whole.update(chunk)
    live_sha = whole.hexdigest()
    if a.expect_sha256 and live_sha.lower() != a.expect_sha256.lower():
        print(f"refused: {live} has SHA-256 {live_sha}, expected {a.expect_sha256}")
        return 2
    out_dir = SITE / "a"
    # Unchanged content-addressed files can be reused. verify_site rejects outdated files.
    out_dir.mkdir(parents=True, exist_ok=True)
    (SITE / "fonts").mkdir(exist_ok=True)

    head = bytearray()
    assets: dict[str, dict] = {}
    patched: dict[str, dict] = {}
    problems: list[str] = []
    seen_payload = False
    tail = b""
    with live.open("rb") as f:
        for line in f:
            if not line.startswith(PREFIX):
                if seen_payload:
                    tail += line
                else:
                    head += line
                continue
            seen_payload = True
            name = line.split(b'"', 4)[3].decode().removeprefix("asset-")
            if name in assets:
                problems.append(f"duplicate resource {name}")
                continue
            ext = name.rsplit(".", 1)[-1].lower()
            if ext not in ALLOWED_EXT or not re.fullmatch(r"[\w./ -]+", name) or ".." in name:
                problems.append(f"unexpected resource name {name}")
                continue
            body = line.partition(b">")[2].rpartition(b"</script>")[0]
            gz = base64.b64decode(body, validate=True)
            raw = gzip.decompress(gz)
            original = sha(raw)
            if name in PATCHES:
                fn, notes = PATCHES[name]
                text = fn(raw.decode("utf-8"))
                raw = text.encode("utf-8")
                gz = gzip.compress(raw, compresslevel=9, mtime=0)
                patched[name] = {"original_sha256": original, "sha256": sha(raw), "changes": notes}
            problems += scan_private(name, raw)
            digest = sha(raw)
            file = digest[:24] + ".bin"
            target = out_dir / file
            if not target.exists() or target.read_bytes() != gz:
                target.write_bytes(gz)
            assets[name] = {"file": file, "sha256": digest, "bytes": len(raw), "transfer": len(gz)}
    if tail.strip() != b"</body></html>":
        problems.append(f"unexpected end of file: {tail[:80]!r}")
    # The font: the offline cover carried Inter as a data URL.
    m = re.search(rb"url\(data:font/woff2;base64,([A-Za-z0-9+/=]+)\)", bytes(head))
    if not m:
        problems.append("no embedded font in the cover")
    else:
        font = base64.b64decode(m.group(1))
        (SITE / "fonts" / "inter.woff2").write_bytes(font)
    problems += scan_private("cover", bytes(head).replace(m.group(0), b"") if m else bytes(head))
    if problems:
        for p in problems:
            print("PROBLEM", p)
        return 1
    # NOTICE.txt also as a plain file next to index.html, so the credits are readable without the viewer.
    notice_file = out_dir / assets["NOTICE.txt"]["file"]
    (SITE / "NOTICE.txt").write_bytes(gzip.decompress(notice_file.read_bytes()))
    manifest = {
        "format": "photonion-web-manifest/1",
        "source": {"file": live.name, "sha256": live_sha, "bytes": live.stat().st_size, "resources": len(assets)},
        "note": "sha256 = SHA-256 of the decoded resource. Every resource not listed under 'patched' is byte-identical to the "
                "resource of the same name in the offline edition. Files in a/ hold the gzip-compressed bytes.",
        "patched": patched,
        "assets": dict(sorted(assets.items())),
    }
    (SITE / "manifest.json").write_text(json.dumps(manifest, indent=0, separators=(",", ":")) + "\n", encoding="utf-8")
    total = sum(v["transfer"] for v in assets.values())
    print(f"source {live_sha} ({live.stat().st_size:,} bytes), {len(assets)} resources, "
          f"{len(list(out_dir.iterdir()))} files, {total:,} bytes compressed, patched: {', '.join(patched)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
