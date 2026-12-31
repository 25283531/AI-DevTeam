"""Stage Contract role validation.

Rules are intentionally deterministic and fail closed:
- exactly one developer;
- required reviewers are non-empty and cannot be browser adapters;
- developer cannot review their own stage as required;
- reviewer agent ids are unique;
- verify_commands are executable declarations, not booleans;
- data_egress=deny forbids browser advisory reviewers.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

REQUIRED_ADAPTER_KINDS = {"cli", "api_local"}
KNOWN_ADAPTER_KINDS = REQUIRED_ADAPTER_KINDS | {"browser", "api"}
REVIEWER_KINDS = {"required", "advisory"}


def validate_stage_contract(contract):
    errors = []
    if not isinstance(contract, dict):
        return ["contract must be an object"]

    developer = contract.get("developer")
    developer_id = None
    if not isinstance(developer, dict) or not developer.get("agent_id"):
        errors.append("developer.agent_id is required")
    else:
        developer_id = developer["agent_id"]
        if developer.get("adapter_kind") not in KNOWN_ADAPTER_KINDS:
            errors.append("developer.adapter_kind is invalid")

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
        if not agent_id:
            errors.append(f"{prefix}.agent_id is required")
            continue
        if agent_id in seen:
            errors.append(f"duplicate reviewer agent_id: {agent_id}")
        seen.add(agent_id)
        if adapter_kind not in KNOWN_ADAPTER_KINDS:
            errors.append(f"{prefix}.adapter_kind is invalid")
        if kind not in REVIEWER_KINDS:
            errors.append(f"{prefix}.kind must be required or advisory")
            continue
        if kind == "required":
            required.append(reviewer)
            if adapter_kind not in REQUIRED_ADAPTER_KINDS:
                errors.append(
                    f"required reviewer {agent_id} must use a local cli/api_local adapter; "
                    "browser reviewers are advisory until Batch 0 qualification"
                )
            if developer_id and agent_id == developer_id:
                errors.append("developer cannot be a required reviewer for the same stage")
        if contract.get("data_egress", "deny") == "deny" and adapter_kind == "browser":
            errors.append(
                f"browser reviewer {agent_id} is not allowed when data_egress=deny"
            )

    if not required:
        errors.append("BLOCKED:NO_REQUIRED_REVIEWER")

    verify_commands = contract.get("verify_commands")
    if not isinstance(verify_commands, list) or not verify_commands:
        errors.append("verify_commands must be a non-empty list")
    else:
        for index, command in enumerate(verify_commands):
            if not isinstance(command, dict) or not command.get("cmd"):
                errors.append(f"verify_commands[{index}].cmd is required")

    if contract.get("data_egress", "deny") not in {"deny", "allow"}:
        errors.append("data_egress must be deny or allow")

    return errors


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if len(argv) != 1:
        print("usage: stage_contract.py <contract.json>", file=sys.stderr)
        return 2
    contract = json.loads(Path(argv[0]).read_text(encoding="utf-8"))
    errors = validate_stage_contract(contract)
    if errors:
        for error in errors:
            print(f"ERROR: {error}")
        return 1
    print("STAGE CONTRACT OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
