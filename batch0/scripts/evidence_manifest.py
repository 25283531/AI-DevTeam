"""证据清单生成与校验（§2.3 / D0-06 配套）。

用法：
  python batch0/scripts/evidence_manifest.py --generate
  python batch0/scripts/evidence_manifest.py --verify
期望输出（verify）：EVIDENCE MANIFEST OK (N files, 0 mismatch)
"""
import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]     # batch0/
EVID = ROOT / "evidence"
MANIFEST = ROOT / "reports" / "evidence-manifest.json"


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def scan():
    items = []
    for p in sorted(EVID.rglob("*")):
        if p.is_file():
            rel = p.relative_to(ROOT).as_posix()
            items.append({"path": rel, "sha256": sha256_file(p), "bytes": p.stat().st_size})
    return items


def generate():
    items = scan()
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps({
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "root": "batch0/",
        "file_count": len(items),
        "files": items,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"EVIDENCE MANIFEST GENERATED ({len(items)} files) -> {MANIFEST.as_posix()}")
    return 0


def verify():
    if not MANIFEST.exists():
        print("EVIDENCE MANIFEST MISSING")
        return 1
    old = json.loads(MANIFEST.read_text(encoding="utf-8"))
    old_map = {i["path"]: i["sha256"] for i in old["files"]}
    cur = {i["path"]: i["sha256"] for i in scan()}
    missing = sorted(set(old_map) - set(cur))
    added = sorted(set(cur) - set(old_map))
    changed = sorted(k for k in set(old_map) & set(cur) if old_map[k] != cur[k])
    mismatch = len(missing) + len(changed)
    for k in missing:
        print(f"  MISSING  {k}")
    for k in changed:
        print(f"  CHANGED  {k}")
    for k in added:
        print(f"  ADDED    {k} (not in manifest; 需 --generate 重新冻结)")
    print(f"EVIDENCE MANIFEST {'OK' if mismatch == 0 else 'FAIL'} ({len(cur)} files, {mismatch} mismatch)")
    return 0 if mismatch == 0 else 1


def main() -> int:
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--generate", action="store_true")
    g.add_argument("--verify", action="store_true")
    a = ap.parse_args()
    return generate() if a.generate else verify()


if __name__ == "__main__":
    sys.exit(main())
