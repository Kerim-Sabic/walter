"""Static checks of the published folder (no browser). Python 3.10+, standard library only.

    python tests/verify_site.py [--live "<offline Live HTML>"] [--exports <folder with sample.bcfzip, all.bcfzip, bays.csv,
                                                                          elements.csv, od.csv saved by tests/full.cjs>]

1. Every resource file decodes to the size and SHA-256 in site/manifest.json; no file is missing or left over.
2. Unpatched resources equal the offline edition (with --live: compared resource by resource against the Live HTML).
3. The patched resources are exactly tools/patches.py applied to the offline resource (with --live).
4. No local path, account name or private material in any published file; no outside URL loaded by the site's code.
5. With --exports: the BCF, CSV and schedule files the browser produced are checked as meeting/live/verify.py did.
"""

from __future__ import annotations

import argparse
import base64
import csv
import gzip
import hashlib
import io
import json
import re
import sys
import xml.etree.ElementTree as et
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
sys.path.insert(0, str(ROOT / "tools"))
from build_site import ALLOW, PREFIX, scan_private  # noqa: E402
from patches import PATCHES  # noqa: E402


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def fail(msg: str) -> None:
    print("FAIL", msg)
    raise SystemExit(1)


def load(manifest: dict, name: str) -> bytes:
    e = manifest["assets"][name]
    return gzip.decompress((SITE / "a" / e["file"]).read_bytes())


def check_files(manifest: dict) -> None:
    files = {e["file"] for e in manifest["assets"].values()}
    present = {p.name for p in (SITE / "a").iterdir()}
    if files != present:
        fail(f"files missing {sorted(files - present)[:5]} / not in manifest {sorted(present - files)[:5]}")
    for name, e in manifest["assets"].items():
        raw = load(manifest, name)
        if len(raw) != e["bytes"] or sha(raw) != e["sha256"] or e["file"] != e["sha256"][:24] + ".bin":
            fail(f"{name}: decoded bytes do not match the manifest")
        hits = scan_private(name, raw)
        if hits:
            fail("private material: " + "; ".join(hits))
    for name, rec in manifest["patched"].items():
        if manifest["assets"][name]["sha256"] != rec["sha256"] or rec["original_sha256"] == rec["sha256"]:
            fail(f"patch record of {name} is inconsistent")
    print(f"1. {len(manifest['assets'])} resources decode to their recorded size and SHA-256; {len(files)} files, none extra")


def check_evidence(manifest: dict) -> None:
    def sheet(filename):
        text = load(manifest, "data/garage/" + filename).decode("utf-8-sig")
        return list(csv.DictReader(io.StringIO(text)))

    if load(manifest, "NOTICE.txt") != (SITE / "NOTICE.txt").read_bytes():
        fail("the downloadable credits differ from the public notice")
    ends = json.loads(load(manifest, "data/garage/ends.json"))
    services = json.loads(load(manifest, "data/garage/services.json"))
    end_rows = sheet("Ends.csv")
    gaps = sheet("Service-gaps.csv")
    if len(end_rows) != 14 or {r["element"] for r in end_rows} != set(ends):
        fail("the end schedule does not cover all 14 unresolved ends")
    for r in end_rows:
        part = r["element"]
        if r["local_url"] != f"#/a1?part={part}&end=1" or ends[part]["topic"] != r["topic_guid"]:
            fail(f"end link or BCF topic mismatch for {part}")
    expected = {(k, i + 1) for k, svc in services.items() for i in range(len(svc["zones"]))}
    if len(gaps) != 35 or {(r["group"], int(r["index"])) for r in gaps} != expected:
        fail("the gap schedule does not cover all 35 zones")
    for r in gaps:
        group, zone = r["group"], int(r["index"])
        xyz = services[group]["zones"][zone - 1]["xyz"]
        if r["url"] != f"#/a1?mode=gap&class={group}&zone={zone}" or xyz != [float(r["local_" + k]) for k in "xyz"]:
            fail(f"zone link or coordinates mismatch for {group} {zone}")
    print("   49 review routes match 14 end topics and 35 service zone positions")

    scores = json.loads(load(manifest, "scores.json"))
    model = load(manifest, "data/garage/Photonion-A1-detailed.ifc")
    parts = scores["parts"]
    if sha(model) != scores["ifc"] or scores["reverse"]["ifc_sha256"] != scores["ifc"]:
        fail("point checks refer to a different IFC")
    guids = set(re.findall(rb"= *IFC\w+\('([0-9A-Za-z_$]{22})'", model))
    expected_guids = {p["guid"].encode() for p in parts}
    if len(expected_guids) != 674 or not expected_guids.issubset(guids):
        fail("the detailed IFC is missing one or more of the 674 evidence elements")
    overall, pipe = scores["overall"], scores["services"]["pipe"]
    if (overall["within"][20], overall["rows"], pipe["within"][20], pipe["n"]) != (7199974, 7315306, 271683, 334062):
        fail("A1 surface or pipe-specific count mismatch at 20 mm")
    diameters = sheet("Diameter-register.csv")
    for group, total, passed in [("Pipes", 102, 30), ("Bends", 22, 2)]:
        ids = {p["id"] for p in parts if p["group"] == group}
        ok = {p["id"] for p in parts if p["group"] == group and p["evidence"] == "repeatable sections"}
        if len(ids) != total or len(ok) != passed or ok != {r["id"] for r in diameters if r["id"] in ids and r["status"] == "repeatable sections"}:
            fail("diameter evidence mismatch for " + group)
    print("   674 IFC identifiers, point counts at 20 mm and repeatable diameters (30 pipes, 2 bends) verified")


def check_code() -> None:
    for p in [SITE / "index.html", SITE / "live.js", SITE / "handoff.js", SITE / "live.css", SITE / "404.html", SITE / "_headers", SITE / "favicon.svg"]:
        data = p.read_bytes()
        hits = scan_private(p.name if p.suffix in (".html", ".txt") else "cover", data)
        if hits:
            fail("private material: " + "; ".join(hits))
        loads = re.findall(rb"""(?:src|href)=["'](https?:)?//""", data) + re.findall(rb"""(?:fetch|import)\(\s*["']https?:""", data) \
            + re.findall(rb"url\((?:'|\")?https?:", data)
        if loads:
            fail(f"{p.name} loads something from outside the site: {loads[:3]}")
    print("4. no private material in the published code; index.html, live.js and live.css load nothing from outside the site")


def check_live(manifest: dict, live: Path) -> None:
    seen = 0
    with live.open("rb") as f:
        for line in f:
            if not line.startswith(PREFIX):
                continue
            name = line.split(b'"', 4)[3].decode().removeprefix("asset-")
            raw = gzip.decompress(base64.b64decode(line.partition(b">")[2].rpartition(b"</script>")[0]))
            ours = load(manifest, name)
            if name in PATCHES:
                if sha(raw) != manifest["patched"][name]["original_sha256"]:
                    fail(f"{name}: the offline resource differs from the recorded original")
                if PATCHES[name][0](raw.decode("utf-8")).encode("utf-8") != ours:
                    fail(f"{name}: the published file is not the documented patch of the offline resource")
            elif raw != ours:
                fail(f"{name}: differs from the offline edition")
            seen += 1
    if seen != len(manifest["assets"]):
        fail(f"offline file has {seen} resources, the site {len(manifest['assets'])}")
    print(f"2-3. compared with {live.name}: {seen - len(PATCHES)} resources byte-identical, {len(PATCHES)} equal to the documented patches")


def vector(node):
    return [float(node.findtext(a)) for a in "XYZ"]


def check_pack(manifest: dict, out: Path) -> None:
    with zipfile.ZipFile(out / "handoff.zip") as z:
        if z.testzip() is not None or len(z.namelist()) != 17:
            fail("damaged or incomplete handoff")
        checks = {name: digest for digest, name in (line.split("  ", 1) for line in z.read("SHA256SUMS.txt").decode().splitlines())}
        if len(checks) != 16 or set(checks) != set(z.namelist()) - {"SHA256SUMS.txt"}:
            fail("incomplete or duplicate archive checksums")
        study = json.loads(load(manifest, "complete.json"))
        bays = list(csv.DictReader(io.StringIO(z.read("Evidence/Bay-review.csv").decode("utf-8-sig"))))
        host = bays[0]["review_url"].split("#")[0]
        if len(bays) != 7 or not re.fullmatch(r"http://127\.0\.0\.1:\d+/", host) or host + "#/a1" not in z.read("START-HERE.txt").decode():
            fail("review pack failed to use the test host")
        for row, bay in zip(bays, study["bays"]):
            minimum = bay["minimum"]
            height = round(minimum["xyz"][2] * 1000)
            if (row["bay"] != bay["id"] or int(row["minimum_z_mm"]) != height or row["example_height_mm"] != "2400"
                    or int(row["margin_mm"]) != height - 2400 or row["limiting_elements"].split() != minimum["ids"]
                    or row["review_url"] != f"{host}#/clearance?bay={bay['id']}&limit=2400"):
                fail("bay review mismatch " + row["bay"])
        for name, digest in checks.items():
            data = z.read(name)
            if sha(data) != digest:
                fail("export hash mismatch for " + name)
            if name in {"START-HERE.txt", "Evidence/Bay-review.csv"}:
                continue
            key = name.rsplit("/", 1)[-1]
            if key in {"Ends.csv", "Service-gaps.csv"}:
                if data.count((host + "#/a1?").encode()) != (14 if key == "Ends.csv" else 35):
                    fail("missing site links in " + name)
                data = data.replace((host + "#/a1?").encode(), b"#/a1?")
            source = key if key in manifest["assets"] else "data/garage/" + key
            if data != load(manifest, source):
                fail("pack differs from source " + key)
        with zipfile.ZipFile(io.BytesIO(z.read("Pipe-end review/Ends.bcfzip"))) as bcf:
            base = z.read("Pipe-end review/Photonion.ifc").decode()
            model = z.read("Photonion-A1-detailed.ifc").decode()
            for r in csv.DictReader(io.StringIO(z.read("Pipe-end review/Ends.csv").decode("utf-8-sig"))):
                folder = r["topic_guid"] + "/"
                topic = et.fromstring(bcf.read(folder + "markup.bcf"))
                view = et.fromstring(bcf.read(folder + topic.findtext("Viewpoints/Viewpoint")))
                component = view.find("Components/Selection/Component")
                if (topic.findtext("Header/File/Filename") != "Photonion.ifc" or topic.find("Topic").get("Guid") != r["topic_guid"]
                        or component.get("IfcGuid") != r["ifc_guid"] or component.findtext("AuthoringToolId") != r["element"]
                        or not all("'" + r["ifc_guid"] + "'" in doc for doc in (base, model))):
                    fail("BCF issue does not match " + r["element"])
    print("5. browser ZIP verified with 17 entries, 16 checksums, 56 review links and 14 BCF topics tied to both IFC files")


def check_exports(manifest: dict, out: Path) -> None:
    check_pack(manifest, out)
    d = json.loads(load(manifest, "complete.json"))
    ifc = load(manifest, "data/garage/Photonion-A1-detailed.ifc").decode("utf-8")
    for fname, limit in [("sample", 2400), ("all", 3000)]:
        with zipfile.ZipFile(out / (fname + ".bcfzip")) as z:
            if z.testzip() is not None:
                fail("BCF CRC")
            if et.fromstring(z.read("bcf.version")).get("VersionId") != "2.1":
                fail("BCF version")
            bays = [b for b in d["bays"] if round(b["minimum"]["xyz"][2] * 1000) < limit]
            if len(z.namelist()) != 3 * len(bays) + 1:
                fail(f"BCF {fname}: {len(z.namelist())} entries for {len(bays)} bays")
            for b in bays:
                m = b["minimum"]
                base = m["topic"] + "/"
                xml = et.fromstring(z.read(base + "markup.bcf"))
                if xml.find("Header/File").get("IfcProject") != d["project"] or xml.find("Header/File/Filename").text != "Photonion-A1-detailed.ifc":
                    fail("BCF header")
                if xml.find("Topic").get("Guid") != m["topic"] or b["id"] not in xml.findtext("Topic/Title") or str(limit) not in xml.findtext("Topic/Description"):
                    fail("BCF topic")
                view = et.fromstring(z.read(base + xml.findtext("Viewpoints/Viewpoint")))
                if z.read(base + xml.findtext("Viewpoints/Snapshot")) != load(manifest, b["id"] + "-model.png"):
                    fail("BCF snapshot differs from the stored bay image")
                links = view.findall("Components/Selection/Component")
                if sorted(c.findtext("AuthoringToolId") for c in links) != sorted(m["ids"]):
                    fail("BCF selection")
                for c in links:
                    guid = c.get("IfcGuid")
                    if "'" + guid + "'" not in ifc or not any(o["id"] == c.findtext("AuthoringToolId") and o["guid"] == guid for o in d["parts"]):
                        fail("BCF GUID not in the IFC")
                cam = view.find("PerspectiveCamera")
                eye, fw, up = vector(cam.find("CameraViewPoint")), vector(cam.find("CameraDirection")), vector(cam.find("CameraUpVector"))
                dot = sum(a * b for a, b in zip(up, fw))
                norm = lambda v: sum(x * x for x in v) ** .5  # noqa: E731
                to = [a - b for a, b in zip(m["xyz"], eye)]
                cross = [to[1] * fw[2] - to[2] * fw[1], to[2] * fw[0] - to[0] * fw[2], to[0] * fw[1] - to[1] * fw[0]]
                if abs(dot) > 1e-9 or abs(norm(up) - 1) > 1e-9 or abs(norm(fw) - 1) > 1e-9 or norm(cross) > 1e-8:
                    fail("BCF camera does not look at the low point")
                if any(abs(a - b) > 1e-9 for a, b in zip(vector(view.find("Lines/Line/EndPoint")), m["xyz"])):
                    fail("BCF line end")
        print(f"5. BCF {fname}: ZIP CRC, XML, cameras, snapshots and IFC identifiers checked, limit {limit} mm, {len(bays)} issues")

    def sheet(name):
        return list(csv.DictReader(io.StringIO((out / name).read_text(encoding="utf-8-sig"))))
    bays = sheet("bays.csv")
    if len(bays) != 7 or sum(int(b["margin_mm"]) < 0 for b in bays) != 5:
        fail("bays.csv: expected 7 bays, 5 below 2,400 mm")
    for row, b in zip(bays, d["bays"]):
        if row["bay"] != b["id"] or row["ifc_sha256"] != d["ifc"] or int(row["minimum_mm"]) != round(b["minimum"]["xyz"][2] * 1000):
            fail("bays.csv row " + row["bay"])
    elements, od = sheet("elements.csv"), sheet("od.csv")
    if len(elements) != 674 or len({r["ifc_guid"] for r in elements}) != 674:
        fail("elements.csv: expected 674 distinct elements")
    if sum(int(r["nearest_points"]) for r in elements) != 7315306 or sum(int(r["within_tolerance"]) for r in elements) != 7199974:
        fail("elements.csv point totals")
    scores = json.loads(load(manifest, "scores.json"))
    if {r["id"] for r in od} != {o["id"] for o in scores["parts"] if o["group"] == "Pipes" and o["evidence"] == "repeatable sections"}:
        fail("od.csv selection")
    if not all(r["tolerance_mm"] == "5" and r["observed_od_mm"] for r in od):
        fail("od.csv tolerance")
    print(f"5. schedules: {len(bays)} bays (5 below 2,400 mm), {len(elements)} elements (7,199,974 of 7,315,306 points within tolerance), "
          f"{len(od)} repeatable straight sections")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--live")
    ap.add_argument("--exports")
    a = ap.parse_args()
    manifest = json.loads((SITE / "manifest.json").read_text(encoding="utf-8"))
    check_files(manifest)
    check_evidence(manifest)
    check_code()
    if a.live:
        check_live(manifest, Path(a.live))
    if a.exports:
        check_exports(manifest, Path(a.exports))
    print("PASS verify_site")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
