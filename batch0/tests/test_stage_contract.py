import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from stage_contract import validate_stage_contract


def valid_contract():
    return {
        "developer": {"agent_id": "codex-dev", "adapter_kind": "cli"},
        "reviewers": [
            {"agent_id": "claude-reviewer", "adapter_kind": "cli", "kind": "required"},
            {"agent_id": "chatgpt-work", "adapter_kind": "browser", "kind": "advisory"},
        ],
        "verify_commands": [{"cmd": "npm test", "expect_exit": 0, "timeout_s": 300}],
        "data_egress": "allow",
    }


class StageContractTest(unittest.TestCase):
    def test_valid_contract(self):
        self.assertEqual(validate_stage_contract(valid_contract()), [])

    def test_browser_cannot_be_required(self):
        contract = valid_contract()
        contract["reviewers"][1]["kind"] = "required"
        errors = validate_stage_contract(contract)
        self.assertTrue(any("browser reviewers are advisory" in e for e in errors))

    def test_empty_required_fails_closed(self):
        contract = valid_contract()
        contract["reviewers"] = [contract["reviewers"][1]]
        errors = validate_stage_contract(contract)
        self.assertIn("BLOCKED:NO_REQUIRED_REVIEWER", errors)

    def test_developer_cannot_be_required_reviewer(self):
        contract = valid_contract()
        contract["reviewers"][0]["agent_id"] = "codex-dev"
        errors = validate_stage_contract(contract)
        self.assertTrue(any("developer cannot" in e for e in errors))

    def test_data_egress_deny_blocks_browser_advisory(self):
        contract = valid_contract()
        contract["data_egress"] = "deny"
        errors = validate_stage_contract(contract)
        self.assertTrue(any("data_egress=deny" in e for e in errors))

    # --- 小江 must-fix 3: data_egress=deny also blocks remote api adapters
    def test_data_egress_deny_blocks_remote_api_advisory(self):
        contract = valid_contract()
        contract["data_egress"] = "deny"
        contract["reviewers"][1] = {"agent_id": "api-reviewer", "adapter_kind": "api", "kind": "advisory"}
        errors = validate_stage_contract(contract)
        self.assertTrue(any("data_egress=deny" in e for e in errors))

    def test_data_egress_deny_blocks_remote_api_required_and_developer(self):
        contract = valid_contract()
        contract["data_egress"] = "deny"
        contract["developer"] = {"agent_id": "codex-dev", "adapter_kind": "api"}
        contract["reviewers"] = [
            {"agent_id": "api-reviewer", "adapter_kind": "api", "kind": "required"},
        ]
        errors = validate_stage_contract(contract)
        self.assertTrue(any("developer adapter is not allowed when data_egress=deny" in e for e in errors))
        self.assertTrue(any("api reviewer api-reviewer is not allowed when data_egress=deny" in e for e in errors))

    def test_data_egress_deny_allows_local_only(self):
        contract = valid_contract()
        contract["data_egress"] = "deny"
        contract["reviewers"][1] = {"agent_id": "local-advisory", "adapter_kind": "api_local", "kind": "advisory"}
        self.assertEqual(validate_stage_contract(contract), [])

    def test_data_egress_missing_defaults_to_deny(self):
        contract = valid_contract()
        del contract["data_egress"]
        errors = validate_stage_contract(contract)  # browser advisory present
        self.assertTrue(any("data_egress=deny" in e for e in errors))

    # --- 小江 must-fix 4: malformed types fail closed, never crash
    def test_malformed_types_do_not_crash(self):
        malformed = [
            None, [], "x", 42, True,
            {"developer": "codex-dev"},
            {"developer": {"agent_id": ["x"], "adapter_kind": "cli"}},
            {"developer": {"agent_id": "d", "adapter_kind": ["cli"]}},
            {"developer": {"agent_id": "d", "adapter_kind": {"k": 1}}},
            {"developer": {"agent_id": 7, "adapter_kind": "cli"}},
            {"developer": {"agent_id": "  ", "adapter_kind": "cli"}},
            {"reviewers": "claude-reviewer"},
            {"reviewers": [None, "x", []]},
            {"reviewers": [{"agent_id": ["a"], "adapter_kind": "cli", "kind": "required"}]},
            {"reviewers": [{"agent_id": "a", "adapter_kind": ["cli"], "kind": "required"}]},
            {"reviewers": [{"agent_id": "a", "adapter_kind": "cli", "kind": ["required"]}]},
            {"data_egress": ["deny"]},
            {"data_egress": {"mode": "deny"}},
            {"data_egress": None},
            {"verify_commands": "npm test"},
            {"verify_commands": [None, "npm test", {"cmd": ["npm", "test"]},
                                 {"cmd": "npm test", "expect_exit": "0"},
                                 {"cmd": "npm test", "expect_exit": True},
                                 {"cmd": "npm test", "timeout_s": "300"},
                                 {"cmd": "npm test", "timeout_s": -1},
                                 {"cmd": "npm test", "timeout_s": True}]},
        ]
        for contract in malformed:
            with self.subTest(contract=repr(contract)):
                errors = validate_stage_contract(contract)
                self.assertTrue(errors)

    def test_valid_contract_with_typed_verify_fields(self):
        contract = valid_contract()
        contract["verify_commands"] = [{"cmd": "npm test", "expect_exit": 0, "timeout_s": 12.5}]
        self.assertEqual(validate_stage_contract(contract), [])

    # --- 小江复审残留: timeout_s must be finite and capped
    def test_timeout_s_rejects_non_finite_and_over_limit(self):
        for bad in [float("nan"), float("inf"), float("-inf"), 0, -0.5,
                    3601, 86400, 10 ** 400]:
            contract = valid_contract()
            contract["verify_commands"] = [{"cmd": "npm test", "timeout_s": bad}]
            errors = validate_stage_contract(contract)
            self.assertTrue(any("timeout_s" in e for e in errors), repr(bad))

    def test_timeout_s_accepts_boundary_values(self):
        for good in [1, 12.5, 3599, 3600]:
            contract = valid_contract()
            contract["verify_commands"] = [{"cmd": "npm test", "timeout_s": good}]
            self.assertEqual(validate_stage_contract(contract), [], repr(good))

    # --- 小江 must-fix 5: developer constraints
    def test_developer_cannot_be_advisory_reviewer(self):
        contract = valid_contract()
        contract["reviewers"][1] = {"agent_id": "codex-dev", "adapter_kind": "cli", "kind": "advisory"}
        errors = validate_stage_contract(contract)
        self.assertTrue(any("developer cannot be a reviewer" in e for e in errors))

    def test_developer_cannot_use_browser_adapter(self):
        contract = valid_contract()
        contract["developer"] = {"agent_id": "chatgpt-work", "adapter_kind": "browser"}
        contract["reviewers"][1]["agent_id"] = "gemini-work"
        errors = validate_stage_contract(contract)
        self.assertTrue(any("browser accounts cannot write code" in e for e in errors))

    def test_developer_missing_or_malformed(self):
        for developer in [None, {}, {"adapter_kind": "cli"}, {"agent_id": "d"},
                          {"agent_id": "d", "adapter_kind": "carrier-pigeon"}]:
            contract = valid_contract()
            contract["developer"] = developer
            with self.subTest(developer=repr(developer)):
                self.assertTrue(validate_stage_contract(contract))


if __name__ == "__main__":
    unittest.main()
