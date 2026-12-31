"""Stage Contract role validation.

Rules are intentionally deterministic and fail closed:
- exactly one developer, with a typed agent_id and a code-writing adapter
  (cli / api_local / api; never browser — a web account cannot write code);
- developer cannot double as any reviewer (required or advisory);
- required reviewers are non-empty and use local cli/api_local adapters only;
- reviewer agent ids are unique;
- verify_commands are executable declarations, not booleans;
- data_egress=deny forbids every remote adapter (browser and remote api)
  for developer and reviewers alike — only local cli/api_local may run;
- malformed field types produce clean errors, never uncaught exceptions.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

LOCAL_ADAPTER_KINDS = {"cli", "api_local"}
KNOWN_ADAPTER_KINDS = LOCAL_ADAPTER_KINDS | {"browser", "api"}
DEVELOPER_ADAPTER_KINDS = LOCAL_ADAPTER_KINDS | {"api"}
REVIEWER_KINDS = {"required", "advisory"}
# A single verify command may run at most one hour; anything longer is a
# contract error, not a licence to hang the stage indefinitely.
MAX_TIMEOUT_S = 3600


def _is_nonempty_str(value):
    return isinstance(value, str) and bool(value.strip())


def _adapter_error(prefix, adapter_kind, allowed):
    """Return an error string if adapter_kind is malformed or not allowed."""
    if not isinstance(adapter_kind, str):
        return f"{prefix}.adapter_kind must be a string"
    if adapter_kind not in KNOWN_ADAPTER_KINDS:
        return f"{prefix}.adapter_kind is invalid"
    if adapter_kind not in allowed:
        return None  # known but disallowed here; caller phrases the reason
    return ""


def validate_stage_contract(contract):
    errors = []
    if not isinstance(contract, dict):
        return ["contract must be an object"]

    # data_egress first: it constrains every adapter below. Missing = deny.
    data_egress = contract.get("data_egress", "deny")
    if not isinstance(data_egress, str) or data_egress not in {"deny", "allow"}:
        errors.append("data_egress must be deny or allow")
        data_egress = "deny"  # fail closed for the checks below
    egress_deny = data_egress == "deny"

    # --- developer: exactly one, typed, code-writing adapter, no self-review
    developer = contract.get("developer")
    developer_id = None
    if not isinstance(developer, dict):
        errors.append("developer must be an object")
    else:
        if not _is_nonempty_str(developer.get("agent_id")):
            errors.append("developer.agent_id is required and must be a non-empty string")
        else:
            developer_id = developer["agent_id"]
        adapter_kind = developer.get("adapter_kind")
        err = _adapter_error("developer", adapter_kind, DEVELOPER_ADAPTER_KINDS)
        if err:
            errors.append(err)
        elif isinstance(adapter_kind, str) and adapter_kind not in DEVELOPER_ADAPTER_KINDS:
            errors.append(
                "developer.adapter_kind must be cli, api_local or api; "
                "browser accounts cannot write code"
            )
        elif egress_deny and isinstance(adapter_kind, str) and adapter_kind not in LOCAL_ADAPTER_KINDS:
            errors.append(
                "developer adapter is not allowed when data_egress=deny; "
                "only local cli/api_local adapters may run"
            )

    # --- reviewers
    reviewers = contract.get("reviewers")
    if not isinstance(reviewers, list) or not reviewers:
        errors.append("reviewers must be a non-empty list")
        reviewers = []

    seen = set()
    required = []
    for index, reviewer in enumerate(reviewers):
        prefix = f"reviewers[{index}]"
        if not isinstance(reviewer, dict):
            errors.append(f"{prefix} must be an object")
            continue
        agent_id = reviewer.get("agent_id")
        adapter_kind = reviewer.get("adapter_kind")
        kind = reviewer.get("kind")
        if not _is_nonempty_str(agent_id):
            errors.append(f"{prefix}.agent_id is required and must be a non-empty string")
            continue
        if agent_id in seen:
            errors.append(f"duplicate reviewer agent_id: {agent_id}")
        seen.add(agent_id)
        if developer_id and agent_id == developer_id:
            errors.append("developer cannot be a reviewer for the same stage")
        err = _adapter_error(prefix, adapter_kind, KNOWN_ADAPTER_KINDS)
        if err:
            errors.append(err)
            adapter_kind = None
        if not isinstance(kind, str) or kind not in REVIEWER_KINDS:
            errors.append(f"{prefix}.kind must be required or advisory")
            continue
        if kind == "required":
            required.append(reviewer)
            if adapter_kind is not None and adapter_kind not in LOCAL_ADAPTER_KINDS:
                errors.append(
                    f"required reviewer {agent_id} must use a local cli/api_local adapter; "
                    "browser reviewers are advisory until Batch 0 qualification"
                )
        if egress_deny and adapter_kind is not None and adapter_kind not in LOCAL_ADAPTER_KINDS:
            errors.append(
                f"{adapter_kind} reviewer {agent_id} is not allowed when data_egress=deny; "
                "only local cli/api_local adapters may run"
            )

    if not required:
        errors.append("BLOCKED:NO_REQUIRED_REVIEWER")

    # --- verify_commands: typed executable declarations
    verify_commands = contract.get("verify_commands")
    if not isinstance(verify_commands, list) or not verify_commands:
        errors.append("verify_commands must be a non-empty list")
    else:
        for index, command in enumerate(verify_commands):
            prefix = f"verify_commands[{index}]"
            if not isinstance(command, dict):
                errors.append(f"{prefix} must be an object")
                continue
            if not _is_nonempty_str(command.get("cmd")):
                errors.append(f"{prefix}.cmd is required and must be a non-empty string")
            if "expect_exit" in command:
                expect_exit = command["expect_exit"]
                if not isinstance(expect_exit, int) or isinstance(expect_exit, bool):
                    errors.append(f"{prefix}.expect_exit must be an integer")
            if "timeout_s" in command:
                timeout_s = command["timeout_s"]
                if (not isinstance(timeout_s, (int, float))
                        or isinstance(timeout_s, bool)
                        or timeout_s <= 0
                        or timeout_s > MAX_TIMEOUT_S
                        or not math.isfinite(timeout_s)):
                    errors.append(
                        f"{prefix}.timeout_s must be a finite positive number "
                        f"no greater than {MAX_TIMEOUT_S}")

    return errors


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if len(argv) != 1:
        print("usage: stage_contract.py <contract.json>", file=sys.stderr)
        return 2
    try:
        contract = json.loads(Path(argv[0]).read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        print(f"ERROR: cannot read stage contract: {exc}")
        return 1
    errors = validate_stage_contract(contract)
    if errors:
        for error in errors:
            print(f"ERROR: {error}")
        return 1
    print("STAGE CONTRACT OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
