"""生成 Batch 0 夹具：长 Diff / 多文件 Diff / anchors / Verdict 合法 4 份 + 反例 17 条。
可重放：固定随机种子，输出确定。
用法: python batch0/scripts/make_fixtures.py
"""
import hashlib
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]          # batch0/
FIX = ROOT / "fixtures"
random.seed(20261230)

COMMIT_SHA = "3f9a1c2b7d4e5f60718293a4b5c6d7e8f9012345"
NONCE = "b7e3f1a9c4d2086f5a1b9c0d3e7f2a48"
MATERIAL = "9c1f4b2a7e83d5f06a4b9c2d1e8f7a3b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f"


# ---------------- Diff 夹具 ----------------
def make_long_diff(path: Path, min_lines: int = 2200, min_bytes: int = 102400) -> dict:
    """生成 >=min_lines 行 / >=min_bytes 字节的 unified diff，返回 anchors。"""
    lines = []
    anchors = []
    file_no = 0
    while len(lines) < min_lines + 200 or sum(len(x) + 1 for x in lines) < min_bytes + 4096:
        file_no += 1
        fname = f"src/module_{file_no:03d}.py"
        lines.append(f"diff --git a/{fname} b/{fname}")
        lines.append("new file mode 100644")
        lines.append("index 0000000..1111111")
        lines.append("--- /dev/null")
        lines.append(f"+++ b/{fname}")
        n = 40
        lines.append(f"@@ -0,0 +1,{n} @@")
        for i in range(1, n + 1):
            if i % 9 == 0:
                lines.append(f"+def helper_{file_no}_{i}(x):")
                if i == 9:
                    anchors.append((fname, i, lines[-1][1:17]))
            elif i % 9 == 1:
                lines.append(f"+    return x * {file_no} + {i}")
            elif i % 9 == 2:
                lines.append("+")
            else:
                lines.append(f"+    value_{i} = {i * 7 % 97}  # fixture line for batch0 long diff")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    # 取 3 个锚点：首 / 中 / 尾
    idx = [0, len(anchors) // 2, len(anchors) - 1]
    return {"anchors": [
        {"file": anchors[i][0], "line": anchors[i][1], "head16": anchors[i][2]}
        for i in idx
    ]}


def make_multi_file_diff(path: Path) -> None:
    files = ["src/api/routes.py", "src/db/schema.sql", "web/components/Table.tsx"]
    out = []
    for f in files:
        out += [
            f"diff --git a/{f} b/{f}",
            "index 1111111..2222222 100644",
            f"--- a/{f}",
            f"+++ b/{f}",
            "@@ -1,4 +1,6 @@",
            " line one",
            "-old line",
            "+new line",
            "+another new line",
            " tail",
        ]
    path.write_text("\n".join(out) + "\n", encoding="utf-8", newline="\n")


# ---------------- Verdict 夹具 ----------------
def finding(fid, sev, status="open", line=128):
    return {
        "id": fid, "severity": sev, "file": "backend/auth.py", "line": line,
        "title": "示例缺陷标题", "description": "示例缺陷描述",
        "evidence": "示例证据片段", "reproduction": "示例复现步骤",
        "suggested_fix": "示例修复建议", "status": status,
    }


def base_pass():
    return {
        "schema_version": "1.0",
        "reviewer": "gemini",
        "commit_sha": COMMIT_SHA,
        "round": 1,
        "round_nonce": NONCE,
        "material_sha256": MATERIAL,
        "verdict": "PASS",
        "blocked_reason": None,
        "summary": "Batch 0 冻结包 8 项验证均有结论且证据可定位；未发现 P0-P2 缺陷。",
        "checklist": [
            {"item_id": "C1", "result": "PASS", "note": "八项均有明确结论"},
            {"item_id": "C2", "result": "PASS", "note": "每条结论均有 evidence 路径"},
        ],
        "findings": [],
    }


def valid_fixtures():
    p = base_pass()
    fail = base_pass()
    fail["reviewer"] = "chatgpt"
    fail["verdict"] = "FAIL"
    fail["summary"] = "发现 1 个 P1、1 个 P2 与 1 个 P3。"
    fail["findings"] = [finding("CHATGPT-P1-001", "P1"), finding("CHATGPT-P2-001", "P2", line=0),
                        finding("CHATGPT-P3-001", "P3", line=0)]
    blocked = base_pass()
    blocked["reviewer"] = "doubao"
    blocked["verdict"] = "BLOCKED"
    blocked["blocked_reason"] = "ANSWER_TRUNCATED"
    blocked["summary"] = "回答在 findings 数组中途被截断。"
    blocked["checklist"] = [{"item_id": "C1", "result": "NA", "note": "回答不完整，无法判定"}]
    blocked["findings"] = []
    nits = base_pass()
    nits["reviewer"] = "gemini"
    nits["verdict"] = "PASS_WITH_NITS"
    nits["summary"] = "无 P0/P1，仅 1 条 P2 建议。"
    nits["findings"] = [finding("GEMINI-P2-001", "P2", line=0)]
    return {"verdict-pass.json": p, "verdict-fail.json": fail,
            "verdict-blocked.json": blocked, "verdict-pass-with-nits.json": nits}


def invalid_fixtures():
    """返回 {文件名: (文本内容, 期望拒绝码)}"""
    out = {}

    # 1 truncated JSON
    good = json.dumps(base_pass(), ensure_ascii=False)
    out["INV-01-truncated.json"] = (good[: len(good) - 1], "PARSE_ERROR")   # 少最后一个 }

    # 2 empty
    out["INV-02-empty-answer.md"] = ("", "EMPTY_ANSWER")

    # 3 natural language
    out["INV-03-natural-language-lgtm.md"] = ("LGTM, no issues found. Ship it.", "NOT_JSON")

    # 4 missing verdict
    d = base_pass(); d.pop("verdict")
    out["INV-04-missing-verdict.json"] = (json.dumps(d, ensure_ascii=False), "SCHEMA_REQUIRED_MISSING")

    # 5 verdict boolean
    d = base_pass(); d["verdict"] = True
    out["INV-05-verdict-boolean.json"] = (json.dumps(d, ensure_ascii=False), "SCHEMA_TYPE_ERROR")

    # 6 findings string
    d = base_pass(); d["findings"] = "none"
    out["INV-06-findings-string.json"] = (json.dumps(d, ensure_ascii=False), "SCHEMA_TYPE_ERROR")

    # 7 missing commit_sha
    d = base_pass(); d.pop("commit_sha")
    out["INV-07-missing-commit-sha.json"] = (json.dumps(d, ensure_ascii=False), "SCHEMA_REQUIRED_MISSING")

    # 8 short commit_sha
    d = base_pass(); d["commit_sha"] = "3f9a1c2"
    out["INV-08-short-commit-sha.json"] = (json.dumps(d, ensure_ascii=False), "SCHEMA_PATTERN_ERROR")

    # 9 commit_sha mismatch
    d = base_pass(); d["commit_sha"] = "5a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d"
    out["INV-09-commit-sha-mismatch.json"] = (json.dumps(d, ensure_ascii=False), "BINDING_COMMIT_SHA_MISMATCH")

    # 10 missing material_sha256
    d = base_pass(); d.pop("material_sha256")
    out["INV-10-missing-material-sha256.json"] = (json.dumps(d, ensure_ascii=False), "SCHEMA_REQUIRED_MISSING")

    # 11 PASS with open P1
    d = base_pass(); d["findings"] = [finding("GEMINI-P1-001", "P1")]
    out["INV-11-pass-with-open-p1.json"] = (json.dumps(d, ensure_ascii=False), "SEMANTIC_PASS_WITH_OPEN_DEFECT")

    # 12 FAIL without findings
    d = base_pass(); d["verdict"] = "FAIL"; d["findings"] = []
    out["INV-12-fail-without-findings.json"] = (json.dumps(d, ensure_ascii=False), "SEMANTIC_FAIL_WITHOUT_DEFECT")

    # 13 BLOCKED without reason
    d = base_pass(); d["verdict"] = "BLOCKED"; d["blocked_reason"] = None
    out["INV-13-blocked-without-reason.json"] = (json.dumps(d, ensure_ascii=False), "SEMANTIC_BLOCKED_WITHOUT_REASON")

    # 14 severity invalid
    d = base_pass(); d["verdict"] = "FAIL"
    f = finding("GEMINI-P1-001", "critical"); d["findings"] = [f]
    out["INV-14-severity-invalid.json"] = (json.dumps(d, ensure_ascii=False), "SCHEMA_ENUM_ERROR")

    # 15 unknown top-level field
    d = base_pass(); d["extra_field"] = {"verdict": "PASS"}
    out["INV-15-unknown-top-level-field.json"] = (json.dumps(d, ensure_ascii=False), "SCHEMA_ADDITIONAL_PROPERTY")

    # 16 round_nonce mismatch (上一轮的值)
    d = base_pass(); d["round_nonce"] = "00000000000000000000000000000000"
    out["INV-16-round-nonce-mismatch.json"] = (json.dumps(d, ensure_ascii=False), "BINDING_ROUND_NONCE_MISMATCH")

    # 17 PASS_WITH_NITS with open P0
    d = base_pass(); d["verdict"] = "PASS_WITH_NITS"; d["findings"] = [finding("GEMINI-P0-001", "P0")]
    out["INV-17-nits-with-open-p0.json"] = (json.dumps(d, ensure_ascii=False), "SEMANTIC_VERDICT_RECOMPUTE_MISMATCH")

    return out


def main():
    (FIX / "diff").mkdir(parents=True, exist_ok=True)
    (FIX / "review").mkdir(parents=True, exist_ok=True)
    (FIX / "invalid").mkdir(parents=True, exist_ok=True)

    anchors = make_long_diff(FIX / "diff" / "long-diff-2200.diff")
    make_multi_file_diff(FIX / "diff" / "multi-file-3.diff")
    (FIX / "anchors.json").write_text(
        json.dumps({"diff": "diff/long-diff-2200.diff", **anchors}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8")

    for name, obj in valid_fixtures().items():
        (FIX / "review" / name).write_text(
            json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    for name, (text, _code) in invalid_fixtures().items():
        (FIX / "invalid" / name).write_text(text, encoding="utf-8")

    # 自检输出
    longd = FIX / "diff" / "long-diff-2200.diff"
    print("long-diff lines:", len(longd.read_text(encoding="utf-8").splitlines()),
          "bytes:", longd.stat().st_size)
    print("valid:", len(list((FIX / 'review').glob('*.json'))),
          "invalid:", len(list((FIX / 'invalid').glob('*'))))
    print("anchors:", json.dumps(anchors, ensure_ascii=False))


if __name__ == "__main__":
    main()
