"""Verdict 校验器（Batch 0 / §6）。

用法：
  python batch0/scripts/validate_verdict.py \
    --fixtures batch0/fixtures/review \
    --invalid  batch0/fixtures/invalid \
    --round-commit-sha <40hex> --round-nonce <32hex> --manifest-sha256 <64hex>
期望输出：VALID 4/4 PASS · INVALID 17/17 REJECTED · exit 0
"""
import argparse
import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

SCHEMA_PATH = Path(__file__).resolve().parents[1] / "fixtures" / "verdict.schema.json"

# 反例文件名前缀 → 期望拒绝码（用于自检；不与 CLI 参数耦合）
EXPECTED_CODES = {
    "INV-01": "PARSE_ERROR",
    "INV-02": "EMPTY_ANSWER",
    "INV-03": "NOT_JSON",
    "INV-04": "SCHEMA_REQUIRED_MISSING",
    "INV-05": "SCHEMA_TYPE_ERROR",
    "INV-06": "SCHEMA_TYPE_ERROR",
    "INV-07": "SCHEMA_REQUIRED_MISSING",
    "INV-08": "SCHEMA_PATTERN_ERROR",
    "INV-09": "BINDING_COMMIT_SHA_MISMATCH",
    "INV-10": "SCHEMA_REQUIRED_MISSING",
    "INV-11": "SEMANTIC_PASS_WITH_OPEN_DEFECT",
    "INV-12": "SEMANTIC_FAIL_WITHOUT_DEFECT",
    "INV-13": "SEMANTIC_BLOCKED_WITHOUT_REASON",
    "INV-14": "SCHEMA_ENUM_ERROR",
    "INV-15": "SCHEMA_ADDITIONAL_PROPERTY",
    "INV-16": "BINDING_ROUND_NONCE_MISMATCH",
    "INV-17": "SEMANTIC_VERDICT_RECOMPUTE_MISMATCH",
}

_ERR_PRIORITY = ["type", "required", "pattern", "enum", "const", "additionalProperties", "minLength", "maxLength"]


def recompute(findings, *, p2_reviewer_count=1, must_fix=False):
    """门禁重算纯函数（§6.7）。只读 severity / status，不读任何自由文本。"""
    open_p0_p1 = [f for f in findings if f.get("status") == "open" and f.get("severity") in ("P0", "P1")]
    if open_p0_p1:
        return "FAIL"
    open_p2 = [f for f in findings if f.get("status") == "open" and f.get("severity") == "P2"]
    if open_p2 and (p2_reviewer_count >= 2 or must_fix):
        return "FAIL"
    if open_p2 or any(f.get("status") == "open" and f.get("severity") == "P3" for f in findings):
        return "PASS_WITH_NITS"
    return "PASS"


def _schema_code(err) -> str:
    v = err.validator
    if v == "type":
        return "SCHEMA_TYPE_ERROR"
    if v == "required":
        return "SCHEMA_REQUIRED_MISSING"
    if v == "pattern":
        return "SCHEMA_PATTERN_ERROR"
    if v == "enum":
        return "SCHEMA_ENUM_ERROR"
    if v == "const":
        return "SCHEMA_CONST_ERROR"
    if v == "additionalProperties":
        return "SCHEMA_ADDITIONAL_PROPERTY"
    return "SCHEMA_VALIDATION_ERROR"


def validate_text(text: str, schema, ctx: dict) -> tuple[bool, str | None]:
    """返回 (是否合法, 拒绝码)。"""
    if text is None or text.strip() == "":
        return False, "EMPTY_ANSWER"
    if not text.lstrip().startswith("{"):
        return False, "NOT_JSON"
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return False, "PARSE_ERROR"
    if not isinstance(data, dict):
        return False, "SCHEMA_TYPE_ERROR"

    # 特例：BLOCKED 但缺 reason（Schema allOf 会报 type 错，这里给语义码）
    if data.get("verdict") == "BLOCKED" and not data.get("blocked_reason"):
        return False, "SEMANTIC_BLOCKED_WITHOUT_REASON"

    errs = sorted(schema.iter_errors(data), key=lambda e: (
        _ERR_PRIORITY.index(e.validator) if e.validator in _ERR_PRIORITY else 99))
    if errs:
        return False, _schema_code(errs[0])

    # ---- 绑定层（不是 Schema 错）----
    if data["commit_sha"] != ctx["commit_sha"]:
        return False, "BINDING_COMMIT_SHA_MISMATCH"
    if data["round_nonce"] != ctx["nonce"]:
        return False, "BINDING_ROUND_NONCE_MISMATCH"
    if data["material_sha256"] != ctx["manifest"]:
        return False, "BINDING_MATERIAL_MISMATCH"

    # ---- 语义层 ----
    findings = data["findings"]
    verdict = data["verdict"]
    if verdict == "PASS" and any(f["status"] == "open" for f in findings):
        return False, "SEMANTIC_PASS_WITH_OPEN_DEFECT"
    if verdict == "FAIL" and not any(f["status"] == "open" and f["severity"] in ("P0", "P1") for f in findings):
        return False, "SEMANTIC_FAIL_WITHOUT_DEFECT"
    if verdict == "BLOCKED" and not data.get("blocked_reason"):
        return False, "SEMANTIC_BLOCKED_WITHOUT_REASON"
    if verdict in ("PASS", "PASS_WITH_NITS") and any(
            c.get("result") == "FAIL" for c in data.get("checklist") or []):
        return False, "SEMANTIC_INTERNAL_CONTRADICTION"
    ids = [f["id"] for f in findings]
    if len(ids) != len(set(ids)):
        return False, "DUPLICATE_FINDING_ID"
    if verdict != "BLOCKED":
        expected = recompute(findings)
        if verdict != expected:
            return False, "SEMANTIC_VERDICT_RECOMPUTE_MISMATCH"
    else:
        # BLOCKED 允许 findings 为空
        pass
    # PASS_WITH_NITS 必须有 nit
    if verdict == "PASS_WITH_NITS" and not any(
            f["status"] == "open" and f["severity"] in ("P2", "P3") for f in findings):
        return False, "SEMANTIC_NITS_WITHOUT_NITS"
    return True, None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fixtures", required=True)
    ap.add_argument("--invalid", required=True)
    ap.add_argument("--round-commit-sha", required=True)
    ap.add_argument("--round-nonce", required=True)
    ap.add_argument("--manifest-sha256", required=True)
    args = ap.parse_args()

    schema = Draft202012Validator(json.loads(SCHEMA_PATH.read_text(encoding="utf-8")))
    ctx = {"commit_sha": args.round_commit_sha, "nonce": args.round_nonce, "manifest": args.manifest_sha256}

    valid_files = sorted(Path(args.fixtures).glob("*.json"))
    invalid_files = sorted(p for p in Path(args.invalid).glob("*") if p.is_file())

    ok_valid = 0
    for f in valid_files:
        ok, code = validate_text(f.read_text(encoding="utf-8"), schema, ctx)
        print(f"[VALID] {f.name:34s} -> {'PASS' if ok else 'REJECT ' + str(code)}")
        ok_valid += 1 if ok else 0

    ok_invalid = 0
    for f in invalid_files:
        ok, code = validate_text(f.read_text(encoding="utf-8"), schema, ctx)
        prefix = f.name[:6]
        expected = EXPECTED_CODES.get(prefix)
        matched = (not ok) and (expected is None or code == expected)
        print(f"[INVALID] {f.name:34s} -> {code} (expect {expected}) {'OK' if matched else 'MISMATCH'}")
        ok_invalid += 1 if matched else 0

    total_valid, total_invalid = len(valid_files), len(invalid_files)
    passed = (ok_valid == total_valid) and (ok_invalid == total_invalid) and total_valid == 4 and total_invalid == 17
    print(f"VALID {ok_valid}/{total_valid} PASS · INVALID {ok_invalid}/{total_invalid} REJECTED")
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
