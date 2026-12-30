"""Batch 0 浏览器 Profile 启动器（§2.2 硬规则：专用 Profile、独立 user-data-dir、仓库外）。

用法：
  python batch0/scripts/browser/launch_profile.py --platform chatgpt --timeout 1200
  python batch0/scripts/browser/launch_profile.py --all --timeout 1800 --close-flag batch0/tmp/close-login.flag
"""
import argparse
import json
import os
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]          # AI-devTeam/
B0 = ROOT / "batch0"
PLATFORMS = {
    "chatgpt": "https://chatgpt.com/",
    "gemini": "https://gemini.google.com/app",
    "doubao": "https://www.doubao.com/chat/",
}


def profile_root() -> Path:
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return Path(base) / "ai-devteam" / "browser-profiles"


def assert_isolation(root: Path):
    """三个 profile 目录必须互不嵌套、不在仓库内、不是系统默认 Chrome 目录。"""
    repo = ROOT.resolve()
    p = root.resolve()
    assert repo not in p.parents and p != repo, f"profile root 不得在仓库内: {p}"
    dirs = [p / k for k in PLATFORMS]
    for i, a in enumerate(dirs):
        for b in dirs[i + 1:]:
            assert a != b and a not in b.parents and b not in a.parents, f"profile 目录嵌套: {a} vs {b}"
    default_chrome = Path(os.environ.get("LOCALAPPDATA", "")) / "Google" / "Chrome" / "User Data"
    assert p != default_chrome, "不得使用系统默认 Chrome 用户目录"
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--platform", choices=list(PLATFORMS))
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--timeout", type=int, default=900)
    ap.add_argument("--close-flag", default="batch0/tmp/close-login.flag")
    a = ap.parse_args()
    targets = list(PLATFORMS) if a.all else [a.platform]
    assert targets and all(targets), "must give --platform or --all"

    root = profile_root()
    assert_isolation(root)
    root.mkdir(parents=True, exist_ok=True)
    (B0 / "tmp").mkdir(parents=True, exist_ok=True)
    flag = (ROOT / a.close_flag).resolve()
    if flag.exists():
        flag.unlink()

    from playwright.sync_api import sync_playwright

    status_path = B0 / "tmp" / "login-status.json"
    status = {"started_at": datetime.now().isoformat(timespec="seconds"), "profiles": {k: str(root / k) for k in targets}}
    status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[login] profile_root = {root}")
    print(f"[login] targets = {targets}  timeout={a.timeout}s  close_flag={flag}")
    print("[login] 请在打开的窗口中完成登录；完成后告诉我（或 touch close flag）")

    with sync_playwright() as p:
        ctxs = []
        for k in targets:
            udd = str(root / k)
            ctx = p.chromium.launch_persistent_context(
                udd, channel="chrome", headless=False, no_viewport=True,
                args=["--no-first-run", "--no-default-browser-check", "--disable-features=Translate"])
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            try:
                page.goto(PLATFORMS[k], timeout=60000, wait_until="domcontentloaded")
            except Exception as e:  # noqa
                print(f"[login] {k} goto warn: {e}")
            ctxs.append((k, ctx, page))
            print(f"[login] opened {k}: {page.url}")
            time.sleep(1.5)

        t0 = time.time()
        while time.time() - t0 < a.timeout:
            if flag.exists():
                print("[login] close flag detected, closing browsers")
                break
            time.sleep(1)
        for k, ctx, _ in ctxs:
            try:
                ctx.close()
            except Exception:
                pass
    status["closed_at"] = datetime.now().isoformat(timespec="seconds")
    status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2), encoding="utf-8")
    print("[login] closed")


if __name__ == "__main__":
    sys.exit(main())
