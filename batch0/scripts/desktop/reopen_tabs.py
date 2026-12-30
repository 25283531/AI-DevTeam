"""重启桌面壳后，按账号注册表重新打开标签并等待加载（开发期辅助）。"""
import json
import os
import time
import urllib.request
from pathlib import Path


def control():
    p = Path(os.environ["LOCALAPPDATA"]) / "ai-devteam" / "control.json"
    return json.loads(p.read_text(encoding="utf-8"))


def api(method, path, payload=None, timeout=120):
    c = control()
    req = urllib.request.Request(f"http://127.0.0.1:{c['port']}{path}",
                                 data=(json.dumps(payload).encode() if payload is not None else None),
                                 method=method,
                                 headers={"Authorization": "Bearer " + c["token"], "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode())


def main():
    accs = json.loads((Path(os.environ["LOCALAPPDATA"]) / "ai-devteam" / "accounts.json").read_text(encoding="utf-8"))["accounts"]
    existing = {t["accountId"] for t in api("GET", "/tabs")["tabs"]}
    for aid, a in accs.items():
        if aid in existing:
            continue
        t = api("POST", "/tabs", {"accountId": aid, "platform": a["platform"]})
        print("opened", aid, a["platform"], t["id"])
    time.sleep(6)
    for t in api("GET", "/tabs")["tabs"]:
        print("tab:", t["platform"], t["accountId"], t["url"], "loading=", t["loading"])


if __name__ == "__main__":
    main()
