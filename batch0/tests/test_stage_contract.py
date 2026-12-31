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


if __name__ == "__main__":
    unittest.main()
