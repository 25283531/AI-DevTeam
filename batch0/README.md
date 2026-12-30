# Batch 0 执行目录（技术验证与架构冻结）

> 依据：`docs/batch0-execution-plan.md`（1798 行执行基线）
> 当前状态：T0 完成；确定性用例（Schema / 夹具 / 门禁 / 证据清单）已 PASS；**网页与 CLI 用例阻塞**（缺专用测试账号与 muse/codex CLI）。

## 一页跑通（已可执行的部分）

```bash
cd G:/workbuddy/AI-devTeam

# 1. 生成夹具（可重放）
python batch0/scripts/make_fixtures.py

# 2. 校验 Verdict Schema（期望 VALID 4/4 · INVALID 17/17）
python batch0/scripts/validate_verdict.py \
  --fixtures batch0/fixtures/review \
  --invalid  batch0/fixtures/invalid \
  --round-commit-sha 3f9a1c2b7d4e5f60718293a4b5c6d7e8f9012345 \
  --round-nonce b7e3f1a9c4d2086f5a1b9c0d3e7f2a48 \
  --manifest-sha256 9c1f4b2a7e83d5f06a4b9c2d1e8f7a3b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f

# 3. 门禁真值表 + 重算单测（期望 16/16 MATCH · 5/5 PASS）
python batch0/scripts/gate_truth_table.py

# 4. 证据清单
python batch0/scripts/evidence_manifest.py --generate
python batch0/scripts/evidence_manifest.py --verify
```

## 目录

| 路径 | 内容 |
|------|------|
| `config.yaml` | 运行参数（已按 T0 降级：`concurrency: 2`、`browser_channel: chrome`） |
| `platforms.yaml` | 三平台选择器与实测字段（待 B0-03~05 回填） |
| `fixtures/verdict.schema.json` | Verdict Schema v1.1 冻结版 |
| `fixtures/review/` | 合法夹具 4 份（PASS / FAIL / BLOCKED / PASS_WITH_NITS） |
| `fixtures/invalid/` | 反例夹具 17 条 |
| `fixtures/diff/long-diff-2200.diff` | 2714 行 / 106945 字节长 diff |
| `fixtures/anchors.json` | 首/中/尾 3 个锚点 |
| `scripts/make_fixtures.py` | 夹具生成器（可重放） |
| `scripts/validate_verdict.py` | Verdict 校验器（Schema + 绑定 + 语义 SEM-1~10） |
| `scripts/gate_truth_table.py` | 门禁真值表 16 条 + recompute 单测 5 条 |
| `scripts/evidence_manifest.py` | 证据清单生成/校验 |
| `evidence/T0/env.md` | T0 环境证据（含 R0-03/R0-12/R0-13 三项降级） |
| `reports/test-execution-record.md` | 用例执行记录（含阻塞清单） |
| `reports/risk-register.md` | 风险清单 R0-01~R0-13 |
| `sandbox/repo-a` · `wt/B0-01` | 沙盒仓库与 worktree（git 隔离验证） |

> ⚠️ `browser-profiles/` 必须位于仓库之外（`%LOCALAPPDATA%/ai-devteam/browser-profiles/`）；`evidence/`、`wt/`、`sandbox/` 已在 `batch0/.gitignore` 中排除。
