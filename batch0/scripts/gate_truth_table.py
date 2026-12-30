"""门禁真值表 AC-B0-G01~G16 + recompute 5 条单测（§5.9 / §6.7）。

期望输出：
  GATE TRUTH TABLE 16/16 MATCH
  RECOMPUTE UNIT 5/5 PASS
"""
import copy
import sys

ENUM = {"PASS", "PASS_WITH_NITS", "FAIL", "BLOCKED"}


# ---------------- 重算纯函数（唯一实现依据） ----------------
def recompute(findings, *, p2_reviewer_count=1, must_fix=False):
    open_p0_p1 = [f for f in findings if f.get("status") == "open" and f.get("severity") in ("P0", "P1")]
    if open_p0_p1:
        return "FAIL"
    open_p2 = [f for f in findings if f.get("status") == "open" and f.get("severity") == "P2"]
    if open_p2 and (p2_reviewer_count >= 2 or must_fix):
        return "FAIL"
    if open_p2 or any(f.get("status") == "open" and f.get("severity") == "P3" for f in findings):
        return "PASS_WITH_NITS"
    return "PASS"


# ---------------- 门禁（按 findings 重算，verdict 仅一致性校验） ----------------
def evaluate(round_obj):
    """round_obj:
       required: [ids]  advisory: [ids]  reports: {id: report|None}
       commit_sha, round_nonce, fix_round, max_fix_rounds, verify_ok, p2_must_fix
       returns (outcome, flags)
    """
    flags = {"advisory_evidence_missing": False, "invalid_reports": []}
    required = list(dict.fromkeys(round_obj.get("required") or []))   # 归一化 + 去重
    advisory = list(dict.fromkeys(round_obj.get("advisory") or []))
    if not required:
        return "BLOCKED:NO_REQUIRED_REVIEWER", flags
    if not round_obj.get("verify_ok", True):
        return "VALIDATION_FAILED", flags
    if round_obj.get("fix_round", 0) > round_obj.get("max_fix_rounds", 5):
        return "PAUSED:MAX_ROUNDS_EXCEEDED", flags

    reports = round_obj.get("reports") or {}

    def status_of(rid):
        r = reports.get(rid)
        if r is None:
            return "BLOCKED", None          # 未返回 = BLOCKED（AC-B0-G09）
        if r.get("commit_sha") != round_obj.get("commit_sha"):
            return "INVALID_ROUND", r
        if r.get("round_nonce") != round_obj.get("round_nonce"):
            return "INVALID_ROUND", r
        v = r.get("verdict")
        if v not in ENUM:
            return "BLOCKED", r             # 枚举封闭
        if v in ("PASS", "PASS_WITH_NITS") and any(
                c.get("result") == "FAIL" for c in r.get("checklist") or []):
            return "BLOCKED", r             # G11
        if v != "BLOCKED":
            if v != recompute(r.get("findings") or [], p2_reviewer_count=round_obj.get("p2_reviewer_count", 1),
                              must_fix=round_obj.get("p2_must_fix", False)):
                return "BLOCKED", r         # G08 fail closed
        return v, r

    req_states = {rid: status_of(rid) for rid in required}
    adv_states = {aid: status_of(aid) for aid in advisory}

    # 整轮作废
    if any(s == "INVALID_ROUND" for s, _ in req_states.values()):
        return "INVALID_ROUND", flags
    if any(s == "INVALID_ROUND" for s, _ in adv_states.values()):
        flags["invalid_reports"] += [aid for aid, (s, _) in adv_states.items() if s == "INVALID_ROUND"]

    # 争议（流程态）优先
    for rid, (s, r) in req_states.items():
        if r and any(f.get("status") == "disputed" for f in r.get("findings") or []):
            return "PAUSED:DISPUTED", flags

    # advisory 不阻断，只记 evidence_missing
    if any(s in ("FAIL", "BLOCKED") for s, _ in adv_states.values()):
        flags["advisory_evidence_missing"] = True

    # required 的 BLOCKED 优先于 FAIL
    if any(s == "BLOCKED" for s, _ in req_states.values()):
        return "PAUSED_AWAITING_HUMAN", flags
    if any(s == "FAIL" for s, _ in req_states.values()):
        return "FIXING", flags

    # P2 收窄：>=2 家 required 同时提 open P2 或 Contract 标 must-fix → 阻断
    n_reviewers_with_p2 = sum(
        1 for rid, (s, r) in req_states.items()
        if r and any(f.get("status") == "open" and f.get("severity") == "P2" for f in r.get("findings") or [])
    )
    if n_reviewers_with_p2 >= 2 or round_obj.get("p2_must_fix", False):
        return "FIXING", flags
    return "STAGE_PASS", flags


# ---------------- 构造器 ----------------
def report(verdict="PASS", findings=None, checklist=None, **kw):
    r = {
        "reviewer": "gemini",
        "commit_sha": "a" * 40,
        "round_nonce": "b" * 32,
        "verdict": verdict,
        "findings": findings or [],
        "checklist": checklist or [{"item_id": "C1", "result": "PASS"}],
    }
    r.update(kw)
    return r


def base_round(**kw):
    d = {
        "required": ["gemini", "chatgpt"],
        "advisory": [],
        "reports": {
            "gemini": report("PASS"),
            "chatgpt": report("PASS"),
        },
        "commit_sha": "a" * 40,
        "round_nonce": "b" * 32,
        "fix_round": 0,
        "max_fix_rounds": 5,
        "verify_ok": True,
    }
    d.update(kw)
    return d


def open_finding(sev, status="open", **kw):
    f = {"id": f"X-{sev}-1", "severity": sev, "status": status}
    f.update(kw)
    return f


# ---------------- 16 条真值表 ----------------
def run_truth_table():
    results = []

    def case(name, rnd, expect):
        outcome, flags = evaluate(rnd)
        results.append((name, outcome == expect, outcome, expect, flags))

    # G01 全部 required PASS，无 open P0/P1 → STAGE_PASS
    case("AC-B0-G01", base_round(), "STAGE_PASS")

    # G02 任一 required FAIL → FIXING
    r = base_round()
    r["reports"]["gemini"] = report("FAIL", [open_finding("P1")])
    case("AC-B0-G02", r, "FIXING")

    # G03 任一 required BLOCKED → PAUSED_AWAITING_HUMAN
    r = base_round()
    r["reports"]["gemini"] = report("BLOCKED", blocked_reason="ANSWER_TRUNCATED")
    case("AC-B0-G03", r, "PAUSED_AWAITING_HUMAN")

    # G04 disputed finding → PAUSED:DISPUTED
    r = base_round()
    r["reports"]["gemini"] = report("PASS", [open_finding("P1", status="disputed")])
    case("AC-B0-G04", r, "PAUSED:DISPUTED")

    # G05 commit_sha mismatch → INVALID_ROUND
    r = base_round()
    r["reports"]["gemini"] = report("PASS", commit_sha="c" * 40)
    case("AC-B0-G05", r, "INVALID_ROUND")

    # G06 verify_commands fail → 不进 REVIEW
    case("AC-B0-G06", base_round(verify_ok=False), "VALIDATION_FAILED")

    # G07 超过 max_fix_rounds → PAUSED(MAX_ROUNDS_EXCEEDED)
    case("AC-B0-G07", base_round(fix_round=6, max_fix_rounds=5), "PAUSED:MAX_ROUNDS_EXCEEDED")

    # G08 verdict 与 findings 重算不一致 → INVALID → BLOCKED
    r = base_round()
    r["reports"]["gemini"] = report("PASS", [open_finding("P1")])
    case("AC-B0-G08", r, "PAUSED_AWAITING_HUMAN")

    # G09 任一 required 未返回 → 计 BLOCKED（不得多数通过）
    r = base_round()
    r["reports"]["chatgpt"] = None
    case("AC-B0-G09", r, "PAUSED_AWAITING_HUMAN")

    # G10 全部 BLOCKED → PAUSED(BLOCKED)
    r = base_round()
    r["reports"]["gemini"] = report("BLOCKED", blocked_reason="AUTH_EXPIRED")
    r["reports"]["chatgpt"] = report("BLOCKED", blocked_reason="AUTH_EXPIRED")
    case("AC-B0-G10", r, "PAUSED_AWAITING_HUMAN")

    # G11 verdict PASS 但 checklist FAIL → INVALID → BLOCKED
    r = base_round()
    r["reports"]["gemini"] = report("PASS", [], [{"item_id": "C1", "result": "FAIL"}])
    case("AC-B0-G11", r, "PAUSED_AWAITING_HUMAN")

    # G12 round_nonce mismatch → INVALID_ROUND
    r = base_round()
    r["reports"]["gemini"] = report("PASS", round_nonce="d" * 32)
    case("AC-B0-G12", r, "INVALID_ROUND")

    # G13 规则条：重算正确 / 枚举外 → BLOCKED / 禁读自由文本 / 矛盾 fail closed
    ok13 = True
    # a) 重算正确
    ok13 &= recompute([open_finding("P1")]) == "FAIL"
    # b) 枚举外 → BLOCKED（走门禁）
    r = base_round(); r["reports"]["gemini"] = report("OK")
    ok13 &= evaluate(r)[0] == "PAUSED_AWAITING_HUMAN"
    # c) 禁读自由文本：description 改成 "P0 CRITICAL" 但 severity=P3 → 结论不变
    f1 = open_finding("P3"); f2 = open_finding("P3", description="P0 CRITICAL", title="P0 CRITICAL")
    ok13 &= recompute([f1]) == recompute([f2]) == "PASS_WITH_NITS"
    # d) 矛盾 fail closed
    r = base_round(); r["reports"]["gemini"] = report("PASS_WITH_NITS", [open_finding("P0")])
    ok13 &= evaluate(r)[0] == "PAUSED_AWAITING_HUMAN"
    results.append(("AC-B0-G13", ok13, "rule_check", "all 4 sub-assertions", {}))

    # G14 required 为空 → BLOCKED/NO_REQUIRED_REVIEWER
    case("AC-B0-G14", base_round(required=[], reports={}), "BLOCKED:NO_REQUIRED_REVIEWER")

    # G15 仅 advisory FAIL/BLOCKED → 不阻断，但记 evidence_missing
    r = base_round()
    r["advisory"] = ["doubao"]
    r["reports"]["doubao"] = report("BLOCKED", blocked_reason="ANSWER_TRUNCATED")
    out, fl = evaluate(r)
    ok15 = (out == "STAGE_PASS") and fl["advisory_evidence_missing"] is True
    results.append(("AC-B0-G15", ok15, out, "STAGE_PASS + advisory_evidence_missing", fl))

    # G16 单个 required 提 open P2 → PASS_WITH_NITS 不阻断；>=2 家或 must-fix → 阻断
    r = base_round()
    r["reports"]["gemini"] = report("PASS_WITH_NITS", [open_finding("P2")])
    out1 = evaluate(r)[0]
    r2 = base_round()
    r2["reports"]["gemini"] = report("PASS_WITH_NITS", [open_finding("P2")])
    r2["reports"]["chatgpt"] = report("PASS_WITH_NITS", [open_finding("P2")])
    out2 = evaluate(r2)[0]
    r3 = base_round(p2_must_fix=True)
    r3["reports"]["gemini"] = report("FAIL", [open_finding("P2")])   # must-fix 合同下审查者应判 FAIL
    out3 = evaluate(r3)[0]
    ok16 = (out1 == "STAGE_PASS") and (out2 == "FIXING") and (out3 == "FIXING")
    results.append(("AC-B0-G16", ok16, f"{out1}/{out2}/{out3}", "STAGE_PASS/FIXING/FIXING", {}))

    return results


# ---------------- recompute 5 条单测 ----------------
def run_recompute_unit():
    out = []
    # 1 纯函数：同输入跑 100 次一致
    fs = [open_finding("P2")]
    vals = {recompute(fs) for _ in range(100)}
    out.append(("U1-pure", len(vals) == 1 and vals == {"PASS_WITH_NITS"}))
    # 2 禁读自由文本
    a = recompute([open_finding("P3")])
    b = recompute([open_finding("P3", description="P0 CRITICAL", title="P0", evidence="P0")])
    out.append(("U2-no-free-text", a == b == "PASS_WITH_NITS"))
    # 3 枚举封闭（verdict 枚举外 → 门禁 BLOCKED）
    r = base_round(); r["reports"]["gemini"] = report("OK")
    out.append(("U3-enum-closed", evaluate(r)[0] == "PAUSED_AWAITING_HUMAN"))
    # 4 fail closed：verdict=PASS_WITH_NITS + open P0 → BLOCKED
    r = base_round(); r["reports"]["gemini"] = report("PASS_WITH_NITS", [open_finding("P0")])
    out.append(("U4-fail-closed", evaluate(r)[0] == "PAUSED_AWAITING_HUMAN"))
    # 5 空量词：required=[] → BLOCKED / NO_REQUIRED_REVIEWER
    out.append(("U5-empty-required", evaluate(base_round(required=[], reports={}))[0] == "BLOCKED:NO_REQUIRED_REVIEWER"))
    return out


def main() -> int:
    tt = run_truth_table()
    for name, ok, got, exp, _fl in tt:
        print(f"[{'MATCH' if ok else 'MISMATCH'}] {name:10s} got={got} expect={exp}")
    matched = sum(1 for _, ok, *_ in tt if ok)
    print(f"GATE TRUTH TABLE {matched}/{len(tt)} MATCH")

    unit = run_recompute_unit()
    for name, ok in unit:
        print(f"[{'PASS' if ok else 'FAIL'}] {name}")
    up = sum(1 for _, ok in unit if ok)
    print(f"RECOMPUTE UNIT {up}/{len(unit)} PASS")

    return 0 if matched == 16 and up == 5 else 1


if __name__ == "__main__":
    sys.exit(main())
