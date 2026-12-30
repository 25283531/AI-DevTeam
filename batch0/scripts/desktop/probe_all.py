"""通过桌面壳控制 API 对已登录标签做五态探针，并落盘证据（B0-03~05 A1/A2）。

用法: python batch0/scripts/desktop/probe_all.py
输出: batch0/evidence/desktop-shell/<run_id>/<account>/... 与 probe-summary.json
"""
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]      # AI-devTeam/
B0 = ROOT / "batch0"

SELECTORS = {
    "chatgpt": {
        "input": ["#prompt-textarea", "div[contenteditable='true']", "textarea"],
        "send": ["button[data-testid='send-button']", "button[aria-label*='Send']"],
        "answer": ["div[data-message-author-role='assistant']"],
    },
    "gemini": {
        "input": ["div.ql-editor[contenteditable='true']", "rich-textarea div[contenteditable='true']", "div[contenteditable='true']"],
        "send": ["button.send-button", "button[aria-label*='Send']"],
        "answer": ["model-response", "message-content"],
    },
    "doubao": {
        "input": ["textarea[data-testid='chat_input_input']", "div[contenteditable='true']", "textarea"],
        "send": ["button[data-testid='chat_input_send_button']", "button[aria-label*='发送']"],
        "answer": ["div[data-testid='message_text_content']", "div[class*='message-content']"],
    },
}


def control():
    p = Path(os.environ["LOCALAPPDATA"]) / "ai-devteam" / "control.json"
    return json.loads(p.read_text(encoding="utf-8"))


def api(method, path, payload=None):
    c = control()
    url = f"http://127.0.0.1:{c['port']}{path}"
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Authorization": "Bearer " + c["token"], "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read().decode())


def main():
    run_id = "RUN-" + time.strftime("%Y%m%d-%H%M%S")
    outdir = B0 / "evidence" / "desktop-shell" / run_id
    outdir.mkdir(parents=True, exist_ok=True)

    tabs = api("GET", "/tabs")["tabs"]
    summary = {"run_id": run_id, "started_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "tabs": []}

    for t in tabs:
        tid, acct, plat = t["id"], t["accountId"], t["platform"]
        d = outdir / acct
        d.mkdir(parents=True, exist_ok=True)
        sel = SELECTORS.get(plat, {"input": ["textarea", "div[contenteditable='true']"], "send": []})
        probe = api("POST", f"/tabs/{tid}/probe", {"selectors": sel})
        text = api("POST", f"/tabs/{tid}/text", {}).get("text", "")
        (d / "dom.txt").write_text(text[:20000], encoding="utf-8")
        shot = api("POST", f"/tabs/{tid}/screenshot", {"path": str(d / "01-probe.png")})
        # 账号身份线索：页面文本里出现的邮箱/手机号掩码等
        info = api("POST", f"/tabs/{tid}/eval", {"js": """(() => {
          const txt = (document.body ? document.body.innerText : '');
          const m = txt.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g) || [];
          return { title: document.title, href: location.href, emails: [...new Set(m)].slice(0,5),
                   lsKeys: Object.keys(localStorage).slice(0,20), cookiesVisible: document.cookie.length };
        })()"""})
        rec = {
            "tab": tid, "accountId": acct, "platform": plat, "partition": t["partition"],
            "url": t["url"], "probe": probe, "screenshot": shot.get("path"), "identity": info.get("result"),
        }
        summary["tabs"].append(rec)
        (d / "probe.json").write_text(json.dumps(rec, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"[{plat:8s}] {acct:12s} -> {probe.get('state')} | title={probe.get('title')} | url={t['url']}")

    (outdir / "probe-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print("run_id:", run_id)
    print("evidence:", outdir)


if __name__ == "__main__":
    sys.exit(main())
