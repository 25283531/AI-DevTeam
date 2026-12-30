# Batch 0 测试执行记录（test-execution-record）

- 执行日期：2026-12-30
- 执行者：Muse（本机执行环境）+ 主理人汇编
- 当前阶段：**T0 完成 · 确定性用例（H 组 / K 组）已执行 · 网页与 CLI 用例阻塞**
- 状态图例：`PASS` / `FAIL` / `BLOCKED`（缺前置）/ `NOT RUN`

## 1. T0 前置检查

| 项 | 结果 | 证据 |
|----|------|------|
| T0-1 内存 | ❌ 4.83GB 可用 < 8GB → R0-03 触发，并发降为 2+1 | `evidence/T0/env.md` |
| T0-2 磁盘 | ✅ 201GB | 同上 |
| T0-3 Git | ✅ 2.55.0 | 同上 |
| T0-4 Python | ✅ 3.13.14 | 同上 |
| T0-5 Playwright | ⚠️ 1.66.1 可用，自带 chromium 下载失败 → 用 `channel=chrome`（系统 Chrome 159） | 同上 |
| T0-6 网络 | ✅ chatgpt 200 / gemini 200 / doubao 302，出口 IP 137.184.228.85 | 同上 |
| T0-7 时钟 | ✅ | 同上 |
| T0-8 显示 | ❌ 1280×720 < 1920×1080 → 截图分段 | 同上 |

## 2. 已执行用例

| 用例 | 级别 | 命令 | 结果 | 证据 |
|------|------|------|------|------|
| TC-B0-70 合法夹具 4/4 | P0 | `validate_verdict.py --fixtures ...` | ✅ **VALID 4/4 PASS** | `evidence/TC-B0-70/run-20261230-135619/validate.log` |
| TC-B0-71 反例夹具 17/17 | P0 | 同上 `--invalid ...` | ✅ **INVALID 17/17 REJECTED**（17 条拒绝码与期望逐条匹配） | 同上 |
| TC-B0-73 门禁真值表 16/16 + 重算单测 5/5 | P0 | `gate_truth_table.py` | ✅ **16/16 MATCH · 5/5 PASS** | `evidence/TC-B0-73/run-20261230-135619/gate-truth-table.txt` |
| TC-B0-77 证据清单可校验 | P0 | `evidence_manifest.py --verify` | ✅ EVIDENCE MANIFEST OK (0 mismatch) | `evidence/TC-B0-77/run-20261230-140000/verify.log` |
| TC-B0-107 空 required fail-closed | P0 | `gate_truth_table.py` U5 | ✅ BLOCKED / NO_REQUIRED_REVIEWER | 同 TC-B0-73 日志 |
| TC-B0-108 门禁纯函数单测 5 组 | P0 | `gate_truth_table.py` RECOMPUTE UNIT | ✅ 5/5 PASS | 同上 |

> 说明：TC-B0-72（Schema 版本锁定）需在 B0-08 冻结时执行，当前 Schema `$id`/`x-schema-version` 已存在，manifest 冻结后复核。

## 3. 阻塞用例（按任务卡）

| 任务卡 | 状态 | 阻塞原因 | 解除条件 |
|--------|------|---------|---------|
| B0-01 Muse 可调用性 | BLOCKED | PATH / 常见目录 / npm -g 均未找到 `muse` | 用户提供 muse CLI 安装路径或安装 |
| B0-02 Codex CLI | BLOCKED | 同上（`codex` 未找到） | 用户提供 codex CLI |
| B0-03 ChatGPT 网页 | BLOCKED | 需专用测试账号 + 人工首次登录（M-13） | 用户提供测试账号并在专用 Profile 登录一次 |
| B0-04 Gemini 网页 | BLOCKED | 同上 | 同上 |
| B0-05 豆包网页 | BLOCKED | 同上 | 同上 |
| B0-06 三会话并行隔离 | BLOCKED | 依赖 B0-03~05 | 同上 |
| B0-07 材料同一性 | BLOCKED | 依赖 B0-03~05 | 同上 |
| B0-08 架构冻结 | 部分完成 | 契约/夹具/门禁已冻结；缺 `architecture-design.md` 与双审 | 依赖其余任务卡结论 |
| B0-N01~N08 产品阈值 | BLOCKED | 全部依赖真实网页平台 | 同上 |

## 4. 结论

- 确定性部分（Schema、夹具、门禁真值表、证据清单）**全部通过**，且证明了两条关键安全机制在代码层成立：
  - `verdict=PASS` + open P1 的假 PASS 被拒（INV-11）；
  - `verdict=PASS_WITH_NITS` + open P0 被门禁重算拦截（INV-17）；
  - `required=[]` 不会因 `all([])==True` 而放行（TC-B0-107）。
- 网页与 CLI 部分**未开始**（缺账号 / 缺 CLI），Batch 0 尚未通过 G0，**不得进入 P1**。
