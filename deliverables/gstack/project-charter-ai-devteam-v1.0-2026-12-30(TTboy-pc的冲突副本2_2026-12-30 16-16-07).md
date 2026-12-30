# AI DevTeam v1.0 立项文档（Project Charter）

| 项目 | 内容 |
|------|------|
| 项目名称 | **AI DevTeam** — Multi-Agent Software Development Orchestrator |
| 文档版本 | **v1.0-draft-r3**（r2 合入三方评审；r3 交付形态变更：Windows 桌面应用内嵌浏览器；待 Batch 0 判定后冻结为 v1.0-final） |
| 文档状态 | 🟡 草案 · **禁止据此开始写 Batch 1 代码** |
| 立项日期 | 2026-12-30 |
| 文档所有者 | 项目发起人（用户） |
| 评审方 | 产品评审员 · 安全官 · QA 与发布（三方评审均已完成，见 §12） |
| 许可证 | Apache-2.0 |
| 部署模式 | **单机运行（控制面与执行面同机）**；多机调度见 v1.1（原文"支持独立执行节点"为自相矛盾表述，已删） |
| 口号 | One Developer. Multiple Reviewers. Continuous Verification. |

> **冻结规则**：本文档中的门禁判据（§2 L5、§5.1、§13.2）与 Verdict Schema（§5.6）标有 ⏳ 的条目，**其最终取值由 Batch 0 的实测数字裁决**。在 Batch 0 通过（G0 = PASS）之前，不得按本稿写死实现。
>
> 来源：`docs/ai-devteam-v1.0-proposal.md`（方案稿）→ 三方评审 → 本稿。

---

## 1. 项目定位

**一句话定义**：一个支持多种真实 AI 网页账号、多个可切换开发 Agent、多个独立审查 Agent，并具备自动修复循环与阶段质量门禁的开源 AI 软件开发协作平台。

**对外表述（诚实定位，已按评审修订）**：**"多 AI 独立审查 + 确定性质量门禁 + 人工掌握合并权"**。
❌ 不得表述为"全自动多 AI 审查"或"零 API 成本替代方案"。
✅ README 必须写明：自动化操作消费级网页 UI，使用者自行承担各平台服务条款与账号风险；请勿用于受限数据。

**它是什么 / 不是什么**：

| 是 | 不是 |
|----|------|
| 管理完整软件开发生命周期的编排系统 | AI 聊天室 / 多模型 API 聚合器 |
| 把多个现有 AI 组织成"有纪律的团队"的工程纪律层 | 自研大模型 / 模型训练 / 独立聊天服务 |
| 审查证据与门禁的权威记录者 | 自动发布系统 / 自动合并工具 |
| 单用户本地工具（v1.0） | 多人协作 SaaS（不做组织/计费/多租户） |

**为什么值得做**：当前"用多个 AI 写代码"缺少三样东西——(1) 确定性质量门禁；(2) 可追溯的审查证据；(3) 隔离与权限边界。本项目的全部价值就在把这三件事工程化。

---

## 2. 产品铁律（不可协商）

| # | 铁律 | 落地点 |
|---|------|--------|
| L1 | **同一开发阶段内默认固定一个开发者**；换人必须打包交接文档 | §6.2 |
| L2 | **审查者不能修改项目代码**，只能提交缺陷报告、证据与修复建议 | §7.1 |
| L3 | **自动进入下一阶段 ≠ 自动合并代码**；最终合并权限永远在用户手里 | §5.1 / §9 |
| L4 | **审查必须绑定同一个 Commit SHA**；A100 的通过不可继承给 A101 | §5.3 |
| **L5** ⏳ | **只有被 Stage Contract 标为 `required` 的审查者参与门禁；`required` 审查者全部 verdict ∈ {PASS, PASS_WITH_NITS} 且无 open 的 P0/P1 时才可推进。** `advisory` 审查者提供额外视角，不参与门禁；其 BLOCKED 不影响推进，但必须记 `evidence_missing` 并在门禁摘要中显示，**且不得因此把门禁判为 PASS**。v1.0 的 `required` 仅限可读全仓、可执行只读命令的本地 Agent 适配器；网页 AI 适配器在 Batch 0 达标前一律为 `advisory`。 | §5.1 |
| L6 | **模型输出的 PASS 不是充分证据**；本地验证器（测试/lint/SAST）为权威，P0/P1 不可被模型 PASS 覆盖 | §5.1 / §11 |
| L7 | **只有 Orchestrator 能改变工作流状态**；Agent 无权修改状态 | §5.2 |
| L8 | **审查者之间互相隔离**：同一轮内任一审查者看不到其他人的结论 | §5.3 |
| L9 | **所有 Agent 输出视为不可信输入**（代码、命令、审查意见、网页返回） | §7.4 |
| L10 | **自动化失败不得伪装成成功**：无法解析/被截断/未登录 → BLOCKED，绝不默认通过 | §5.4 |
| L11 | **未绑定 `rubric_version` 的审查结果无效** | §5.7 |

---

## 3. 范围定义

### 3.1 v1.0 In Scope

| 能力 | 说明 | Phase |
|------|------|-------|
| 契约冻结 | `AgentAdapter` 接口 / `ReviewResult` Schema / 状态机转移表 | P0 |
| 单审查者闭环 | 单开发 Agent + 1 个 required CLI 审查者，跑通 REVIEW→FAIL→FIX→RE-REVIEW→PASS | P1 |
| **桌面壳（v1.0 新增）** | **Windows 桌面应用（Electron 内嵌 Chromium）**：多标签、每标签独立 `session partition`（同站点多账号隔离）、应用内登录、本地控制 API（127.0.0.1+token）、自动化走 `webContents.debugger`（无 TCP CDP 端口） | P1 |
| 多审查者 | 2~3 个 required CLI 审查者并行 + 汇总 + 缺陷关联 + 复审确认 | P2 |
| 阶段与门禁 | Stage Contract 版本化、PLAN_APPROVAL 人工门、自动推进、人工合并、DISPUTED 裁决、崩溃恢复 | P3 |
| 网页适配器 | **条件性**：仅当 P0 判定通过才做；先做通 1 家；人工接管为一等交互 | P4 |
| 打包与文档 | README、fixture 库、`demo` 一条命令、`doctor` | P5 |
| 交付形态 | **Windows 桌面应用（内嵌 Chromium，多账号标签隔离）+ 内核 CLI**；详见 `deliverables/gstack/design-desktop-shell-ai-devteam-2026-12-30.md` | P1 起 |

### 3.2 v1.0 Out of Scope（明确不做）

不开发/不训练大模型 · 不建独立 AI 聊天服务 · **不做多机/分布式部署**（控制面与执行面同机）· **不做 Web 工作台**（React/AntD/SSE 标 v1.1）· 不自动发布生产环境 · 不允许多个开发 Agent 同时修改同一阶段代码 · 不做多人组织/计费/SaaS 多租户 · 不自动合并主分支 · 不引入 K8s / Kafka / Redis。

### 3.3 v1.1+ 候选（记录但不承诺）

多执行节点调度 · 缺陷知识库 · 审查者能力画像 · Web 只读报告界面 · API 直连适配器（**架构上必须预留正式席位，见 §4.4**）· 多人协作。

---

## 4. 架构设计

### 4.1 六层架构

```
┌─────────────────────────────────────────────────────────────┐
│ L1 用户界面（v1.0 = CLI + 落盘报告；Web 界面属 v1.1）           │
├─────────────────────────────────────────────────────────────┤
│ L2 工作流协调器 Orchestrator（自研，确定性，厂商无关）           │
│    状态机 · 任务分发 · 并行执行 · 重试 · 质量门禁 · 阶段推进      │
├──────────────────────────┬──────────────────────────────────┤
│ L3-A 开发 Agent           │ L3-B 审查 Agent                   │
│  Muse / Codex / Claude    │  required: CLI（可读全仓）          │
│  （CLI / 官方执行接口）     │  advisory: ChatGPT/Gemini/豆包 网页  │
├──────────────────────────┴──────────────────────────────────┤
│ L4 统一 Agent 适配器层                                        │
│    CLI Adapter · Browser Adapter · API Adapter · Session Mgr │
├─────────────────────────────────────────────────────────────┤
│ L5 项目与代码管理层                                           │
│    Git Worktree · GitHub · Diff · 测试执行 · 文件快照 · Commit  │
├─────────────────────────────────────────────────────────────┤
│ L6 数据与审计层                                               │
│    SQLite · 任务日志 · 审查报告 · 运行事件 · 权限记录            │
└─────────────────────────────────────────────────────────────┘
```

**架构红线**：Orchestrator 不含任何厂商 SDK import。新增模型 = 新增适配器（数据 + 极少代码），核心零改动。

### 4.2 开源复用策略（补 License 列）

| 项目 | 借鉴内容 | 定位 | License（**须在 B0 核实并填入**） |
|------|---------|------|------|
| AgentFlow | 确定性状态机、并行审查、修复循环、Commit 绑定 | 核心流程参考 | 待核实 |
| LoopForge（Tencent） | 多 CLI 执行器、工作流节点、暂停恢复 | 执行架构参考 | 待核实 |
| Issue-Orchestrator | Worktree 隔离、审查证据、人工合并门禁 | Git 管理参考 | 待核实 |
| aiagentflow | YAML 工作流、结构化 Verdict、测试与修复 | 配置与任务模型参考 | 待核实 |
| Panelize | 多个真实 AI 网页并排操作 | 网页端参考 | 待核实 |

**许可证规则**：仅 MIT / Apache-2.0 / BSD 类许可证可拷代码；**GPL / AGPL 只能读思路并重写**，且须在 `docs/third-party.md` 记出处与用途；产出 `NOTICE` 文件；CI 加 license 扫描。参考记录须含 repo + commit + license。

### 4.3 部署拓扑（单机）

| 角色 | 职责 | 承载 |
|------|------|------|
| 控制面 | 工作流、数据库、审查报告、CLI | Windows 工作站（主用户） |
| 执行面 | 浏览器、CLI Agent、Git、测试环境 | **同一台 Windows 工作站**（受限身份，见 §7.3） |
| 代码仓库 | GitHub / 本地 Git 仓库 | — |

**硬性约束**：浏览器登录态留在本地设备，不得上传远程服务器；**N610 J1900（4GB）不承载执行面**，也不作为控制面（v1.0 单机在工作站）；同时开 3 个 Chromium + 1 个开发 Agent 需 ≥ 8GB 可用内存（推荐 16GB）。

### 4.4 API 适配器预留席位

`AgentAdapter` 对 **CLI / Browser / API 三者同构**。API 适配器不是"以后的事"——它同时降低 ToS 风险、提高稳定性与审查质量，且是最便宜的实现。核心（状态机、门禁、review 协议、rubric）必须能在**没有任何网页适配器**的情况下完整工作。

---

## 5. 核心机制规格

### 5.1 质量门禁（⏳ 判据待 B0 数字裁决）

**定义**：
- `PASS`：verdict=PASS 且无 open 的 P0/P1。
- `PASS_WITH_NITS`：无 open 的 P0/P1，但有 open 的 P2/P3。**两者均满足门禁**；P2/P3 记入 `gate-report.md`，由用户在门禁处可选裁决。
- `FAIL`：存在 open 的 P0/P1 → 进 FIXING。
- `BLOCKED`：得不到完整可解析报告 → **绝不得判为 PASS**。
- `DISPUTED`：开发者有异议 → 暂停，等待裁决；**不计入 PASS**。

**阻断条件仅由 P0/P1 决定**；P2 仅在"≥2 家同时提出"或"被 Stage Contract 标为 `must-fix`"时阻断；P3 永不阻断。

| 条件 | 结果 |
|------|------|
| 所有 `required` 审查者 verdict ∈ {PASS, PASS_WITH_NITS} 且 open P0/P1 = 0 | 自动进入下一阶段 |
| 任一 `required` 审查者 FAIL | 返回 FIXING |
| 任一 `required` 审查者 BLOCKED | 暂停阶段（`PAUSED_AWAITING_HUMAN`） |
| 任一 `required` 审查者 DISPUTED | 暂停，等待裁决 |
| 仅 `advisory` 审查者 FAIL / BLOCKED | **不阻断**；记 `evidence_missing`，门禁摘要显示，**不得判 PASS** |
| Commit SHA 不一致 | 整轮审查作废（`INVALID_ROUND`） |
| 本地测试（`verify_commands`）失败 | 不得进入正式 REVIEW |
| 超过 `max_fix_rounds`（默认 5） | 暂停，等待人工 |
| **`required` 审查者集合为空** | **`BLOCKED / NO_REQUIRED_REVIEWER`**——空量词不得判通过（见 M-19） |
| 2 PASS + 1 未返回 | 未返回者计 BLOCKED；按 required/advisory 分级处置 |
| PASS 但含未解决 P0~P2 | 按严重度：P0/P1 → FAIL；P2 → 按阻断规则；P3 → PASS_WITH_NITS |

**补充规则（安全审计 M-17，与 §5.1 四值枚举成对采纳）**：
1. **门禁结论必须由 `findings` 的 `severity` + `status` 重新计算**（确定性纯函数 + 单测），`verdict` 字段**只做一致性校验**；
2. **二者矛盾**（如 `verdict=PASS_WITH_NITS` 但含 open 的 P0 finding）→ 判 `BLOCKED`（fail closed），不得按 verdict 放行；
3. **`verdict` 枚举封闭**，枚举外任何值 → `BLOCKED`；
4. **门禁函数禁止读取模型输出的任何自由文本字段**。
5. **渲染归属**：`review_results.gate_contribution ∈ {required, advisory}`（有没有门禁席位）；`gate_verdict ∈ {pass, fail, blocked, none}`（贡献值，**advisory 恒为 `none`，永不许是 `pass`**）。**渲染规则**：`gate_contribution=advisory` 的区块**不得出现"通过"字样**；摘要里"通过"一词**只能由 `gate_verdict=pass` 的 required 行产生**（advisory 的 `verdict` 本身也可以是 PASS，光看 verdict 分不出这一票是不是门禁票）。`gate-report.md` 用不同区块渲染（否则 C1 在 UI 层失效）。
6. **集合比较用相等**：`set(required 归一化后) == set(results 中 kind=required 的 reviewer)`，**不是包含**；`required` 须先归一化（id 精确匹配、去重）——否则同一家的三个别名 id（`gemini` / `Gemini` / `gemini-reviewer`）可重复计人头。
7. **降级成对**：任何使审查者退出门禁的配置或降级路径（`advisory` 化、`data_egress: deny`、平台 `experimental`、K1 降级），都必须**同时**保证"剩余 `required` 非空"；不满足则**配置非法、运行期 BLOCKED**。平台侧安全降级记 `PLATFORM_SECURITY_DOWNGRADE`（写入 `event_logs` 与 `approvals`，**不自动恢复**，须人工重新判定才能升回 `required`）。C1 分级的这两条配套（`gate_contribution` 渲染 + 非空/全覆盖）是**必要配套，不是可选优化**——只取分级不取配套 = 界面显示"全部通过"而实际零人把关。
8. **绑定六元组**：`review_result` 必须绑定 `commit_sha + reviewer + reviewer_model_version + rubric_version + prompt_template_version + adapter_version`（换提示词、换解析器也等于换尺子）；账号池时还须绑 `account_id`。
9. **空量词门禁（M-19，fail-closed）**：`required` 集合非空断言必须在**配置期（Stage Contract 校验）+ 运行期（门禁函数）+ 呈现层（摘要显示 `NO_REQUIRED_REVIEWER`，不得渲染成"所有审查者通过"）三处**生效，为空 → `BLOCKED / NO_REQUIRED_REVIEWER`。并须**全覆盖断言（仅作用于 `required`）**：本轮 `review_results` 中 `kind=required` 的 reviewer 集合必须**等于** `required` 集合，缺成员（崩溃/没跑/被过滤）→ `BLOCKED / INCOMPLETE_REVIEW_ROUND`；**`advisory` 缺成员或不完整，只记 `evidence_missing`、不暂停、不阻断**。门禁函数单测必须含 `required=[]`、`required 缺一名成员`、`advisory 缺一名成员` 三个用例（且 `TC-B0-107` 要带 mutation：去掉空集短路后必须变红）。
10. 单个 `required` 审查者提出的 P0/P1 不因其他家 PASS 而忽略；开发者可反驳（DISPUTED）但须附代码证据，**反驳不能把缺陷状态直接改为 PASS**。判定逻辑由 Orchestrator 执行，禁止交给模型。

### 5.2 确定性状态机

```
PLANNING → PLAN_APPROVAL → DEVELOPMENT → VALIDATION → REVIEW
   → AGGREGATION ─┬→ FIXING → VALIDATION → REVIEW（下一轮）
                  ├→ STAGE_PASS → NEXT_STAGE → … → FINAL_ACCEPTANCE
                  └→ MERGE_PENDING → MERGED
任一状态：异常/超限 → BLOCKED（审查者层面）→ PAUSED_AWAITING_HUMAN（流程层面）→ 人工恢复
         人工接管 → ADAPTER_MANUAL_HANDOFF（一等状态，独立于 BLOCKED）
         取消 → CANCELLED
```

- 状态迁移事务化，每次迁移写 `event_logs`（只追加 + 哈希链，见 §7.5）；
- 单写者 + 任务租约 + 幂等任务 ID；
- 崩溃后按 `event_logs` 重放到最后一致状态；
- 审查执行期间锁定 `review_round.commit_sha`，禁写。

### 5.3 审查轮次与隔离

每轮独立编号（Stage N / Development: A100 / Review Round 1 / Fix Round 1: A101 / Review Round 2 …）；审查者名单轮次开始前固化；同轮内互不可见（防锚定）；旧结果不可覆盖。

### 5.4 失败语义（四态 + 两个流程态）

| 状态 | 含义 | 系统动作 |
|------|------|---------|
| PASS | 完整审查、无阻断缺陷 | 计入通过 |
| FAIL | 正常审查发现缺陷 | 汇总进 FIXING |
| BLOCKED | 网页失效/超时/截断/字段缺失/登录失效 | 暂停，转人工；**不得默认通过**。`NEEDS_HUMAN` 是 BLOCKED 的**子态**，非第五种主状态 |
| DISPUTED | 开发者对缺陷有异议 | 暂停，等待裁决；不计入 PASS |

流程层面：`PAUSED_AWAITING_HUMAN`（因 BLOCKED/DISPUTED/超轮次而停）与 `ADAPTER_MANUAL_HANDOFF`（人工接管队列）为独立状态；`review_results.origin ∈ {automated, human_assisted}`，门禁摘要必须显示。

### 5.5 缺陷去重与复核

原始问题全部保留（禁止按文本相似度删除）→ `finding_relations`（`relation_type: duplicate_of | related_to`）建立关联 → 允许一次修复多个相关缺陷 → 修复后**每个原始审查者必须确认自己提出的问题已解决**。

`confirmation_status ∈ {confirmed, unconfirmed_blocked, superseded_by_user}`；`unconfirmed_blocked` → 该 finding 转 `user_adjudication`，**不得自动 PASS**，但不得无限阻塞（进 `AWAITING_HUMAN_DECISION`）。

### 5.6 统一审查报告协议（Verdict Schema，⏳ 待 B0 冻结）

**模型侧输出**：固定 markdown 模板（**不是**让模型直接吐 JSON）：

```
## VERDICT
PASS | PASS_WITH_NITS | FAIL
## FINDINGS
- [P1] path/to/file.py:128 — 标题
  evidence: ...
  reproduction: ...
  fix: ...
```

**内部契约**：本地容错解析器把模板解析为 JSON 并做 Schema 校验。解析失败允许 1 次带修复提示的重试；仍失败 → BLOCKED。**JSON 是内部存储契约，不是 prompt 要求。**

```json
{
  "schema_version": "1.0",
  "reviewer": "gemini-reviewer",
  "commit_sha": "3f9a1c2b7d4e5f60718293a4b5c6d7e8f9012345",
  "round": 1,
  "material_sha256": "9c1f4b2a7e83d5f06a4b9c2d1e8f7a3b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f",
  "nonce": "a7f3c9d1e2b4a7f3c9d1e2b4a7f3c9d1",
  "kind": "required",
  "gate_contribution": "required",
  "gate_verdict": "fail",
  "rubric_version": "v1",
  "reviewer_model_version": "gemini-web-2026-12",
  "origin": "automated",
  "verdict": "FAIL",
  "checklist": [{"item": "correctness", "result": "fail"}],
  "blocked_reason": null,
  "findings": [{
    "id": "GEMINI-P1-001",
    "severity": "P1",
    "file": "backend/auth.py",
    "line": 128,
    "title": "认证状态检查存在竞态",
    "description": "并发请求可能绕过状态检查",
    "evidence": "…代码片段…",
    "reproduction": "两个并发请求同时执行",
    "suggested_fix": "增加原子状态检查",
    "status": "open"
  }]
}
```

**必填**：`schema_version`、`reviewer`、`commit_sha`（**40 位小写 hex，短 sha 一律拒绝**）、`round`、`material_sha256`、`nonce`、`verdict`、`findings`（可为空数组但必须存在）。
**由编排器盖章**：`reviewer` / `round` / `commit_sha` / `nonce` 由系统写入并**覆盖**载荷同名字段；`material_sha256` 由系统计算并比对。
**`blocked_reason` 枚举**（≥10）：`AUTH_EXPIRED`、`CHALLENGE`、`UI_CHANGED`、`NETWORK_ERROR`、`TIMEOUT_OR_NETWORK`、`ANSWER_TRUNCATED`、`ANSWER_INCOMPLETE`、`SCHEMA_INVALID`、`COMMIT_SHA_MISMATCH`、`MATERIAL_INCOMPLETE`、`PLATFORM_BLOCKED`、`IDENTITY_MISMATCH`、`MAX_ROUNDS_EXCEEDED`、`SELF_TEST_FAILED`。

### 5.7 审查标准（Rubric）—— 新增

项目维护版本化 `rubric.v1.md` 作为审查标准，至少覆盖七类：正确性 / 边界与错误处理 / 安全（注入、密钥、越权）/ 并发与幂等 / 测试缺失 / 接口破坏性变更 / 性能陷阱，每类给"算 P0/P1"的正例与负例。每次 `review_result` 记录 `rubric_version`；rubric 变更必须升版本并写入 `event_logs`。**未绑定 rubric 版本的审查结果无效。**

### 5.8 重跑约束 —— 新增

允许重跑，但必须记 `rerun_reason ∈ {transient_failure, verdict_unstable, user_request}`。否则"多跑几次等到 PASS"会成为绕过门禁的后门。

---

## 6. 项目与阶段管理

### 6.1 Stage Contract（已按评审重写）

```yaml
stage:
  id: stage-001
  title: 用户认证系统
  requirements: [实现用户登录, 实现会话过期, 防止未授权访问]
  acceptance:
    - { id: AC1, desc: 登录接口 200/401 正确, verify: "cmd" }
    - { id: AC2, desc: 会话过期后拒绝访问, verify: "manual" }
  verify_commands:
    - { cmd: "pytest -q", expect_exit: 0, timeout_s: 600 }
  developer: { agent_id: muse }
  reviewers:
    - { agent_id: codex-reviewer, kind: required }
    - { agent_id: claude-reviewer, kind: required }
    - { agent_id: gemini, kind: advisory }
  rubric_version: v1
  review_material: { scope: "diff|diff+files|diff+files+signatures", max_bytes: 200000 }
  review_budget: { max_rounds: 5, max_requests_per_stage: 20, wall_clock_minutes: 120 }
  exec_retry_max: 2            # 基础设施重试，不计入轮次
  data_egress: deny            # 默认 deny；deny 时仅本地 CLI 审查者可用
  limits: { max_fix_rounds: 5, timeout_minutes: 120 }
  progression: { on_pass: next_stage, on_blocked: pause }
```

**要点**：`acceptance` 必须是可执行的数组（不是布尔占位符）；`verify_commands` 由协调器（本地验证器角色）在 worktree 执行，`validation_runs` 记 stdout/exit/duration，**开发者 Agent 的自述不作为证据**；`data_egress` 默认 `deny`，改 `allow` 前须显式确认并写入 `approvals`；`exec_retry_max` 与 `max_fix_rounds` 分账。

合同批准后 Agent 不得擅自改验收标准；需求变更须新版本并记录批准人。

### 6.2 开发者切换规则

三级：项目级默认 → 阶段级覆盖 → 轮次级临时切换。**阶段中途切换必须产出交接包**（当前代码快照、未解决缺陷、修复历史、测试结果、技术决策），禁止只复制聊天记录；存放 `.ai-team/handoffs/` 并写事件日志。

---

## 7. 安全与权限（安全约束前移至 P0/P1，不再全留 B5）

### 7.1 权限矩阵（**接口层运行时强制 AND OS 层 ACL 同时生效**，不是文档）

| 角色 | 读代码 | 改代码 | 跑测试 | Commit | 合并 |
|------|-------|-------|-------|--------|------|
| 开发 Agent | ✅ | ✅ | ✅ | 仅指定分支 | ❌ |
| 审查 Agent（required CLI） | ✅ 全仓只读 | ❌ | 仅只读命令 | ❌ | ❌ |
| 审查 Agent（advisory 网页） | ✅ 仅本轮材料 | ❌ | ❌ | ❌ | ❌ |
| 本地验证器 | ✅ | ❌ | ✅ | ❌ | ❌ |
| 协调器 | ✅ | 受控 | ✅ | 受控 | ❌ |
| 用户 | ✅ | ✅ | ✅ | ✅ | ✅ |

> **两层是 AND 不是 OR**：接口层（`AgentAdapter` 的 `permissions` 参与运行时校验）防"忘记检查"，OS 层 ACL（§7.3）防"接口被绕过"。只做接口层 → 任何能起子进程的东西都能写 `.ai-team/`；只做 OS 层 → 误配置 ACL 即全开。两层必须同时存在。

### 7.2 Git 隔离

```
project/
├── main
├── .ai-team/{stages,reviews,reports,handoffs}   ← 必须位于 worktree 之外，开发 Agent 只读
└── worktrees/（实际目录置于主仓库之外）
    ├── stage-001/
    ├── stage-002/
    └── stage-003/
```

### 7.3 最低可行隔离（Batch 0 必须冻结）

| 档位 | 方案 | 适用 |
|------|------|------|
| **最低（P0/P1 必须做到）** | **独立 OS 标准用户** `aidev-agent`：开发 Agent 子进程以该身份运行；`worktree/` 唯一可写；`.ai-team/`、`*.db`、事件日志、`browser-profiles/`、主仓库 `.git/`、`~/.ssh` 等一律拒绝写/读 | P0 验证、P1 平台 |
| 推荐（P2/P3 前） | 容器 / WSL2：只挂载 worktree，CPU/内存/进程数/磁盘配额，默认无外网或 allowlist | 正式开发流程 |
| 可选（P5） | 独立机器 / VM / AppContainer / WDAC | 高敏感项目 |

编排器所有 git 调用：`-c core.hooksPath=<空目录> --no-verify -c core.attributesFile=`，`--no-recurse-submodules`；submodule URL 走 allowlist。

### 7.4 安全红线（Must，不满足不得进入下一 Phase）

| ID | 红线 |
|----|------|
| M-01 | 审查用浏览器必须是**专用 Profile**（独立 user-data-dir、零扩展、不在仓库内）；**不得复用用户日常浏览器 Profile，不得读其历史/标签页/cookie 库** |
| M-02 | SQLite / 事件日志 / 审查报告 / git 中不得出现 cookie、token、密码、API key |
| M-03 | 开发 Agent 的 OS 身份**不得能写** `.ai-team/`、SQLite、事件日志、审查报告 |
| M-04 | 网页 AI 返回只做 schema 校验 + 字段白名单；禁 eval/exec/模板渲染/shell 拼接；`reviewer/round/commit_sha/nonce` 由编排器盖章 |
| M-05 | 每轮下发一次性 `nonce` + `material_sha256`，报告必须回显；缺失/不匹配 → BLOCKED |
| M-06 | `commit_sha` 由编排器从 git 计算；不一致 → 整轮作废；合并时校验 `HEAD == approved_commit_sha` |
| M-07 | `event_logs` / `review_results` 只追加 + 哈希链（`seq` + `prev_hash`）；启动校验，断链拒绝继续并告警 |
| M-08 | 出网前**硬性脱敏门禁**：对组装完成的载荷做内容扫描（正则 + 高熵串 + 绝对路径归一化），命中即**阻断** |
| M-09 | CLI 适配器一律 argv 数组 + `shell=False` + 超时 + 输出上限 |
| M-10 | 管理界面/API 默认仅 `127.0.0.1`；写操作需 token；校验 Origin/Host |
| M-11 | 浏览器只导航到预置平台 URL 白名单；不导航到 AI 输出中的任何 URL；拒绝 `file://` / 内网地址；下载目录固定、自动下载关闭 |
| M-12 | 不自动合并、不推主分支；批准绑定 `commit_sha` + `diff_hash` |
| M-13 | Batch 0 全程使用**专用测试账号**，不得使用主力账号 |
| M-14 | 模型 PASS 非充分证据：本地验证器为权威；P0/P1 不可被模型 PASS 覆盖 |
| M-15 | 编排器 git 调用禁用 hooks 与 filter；common git dir 对 Agent 拒绝写 |
| M-16 | **不绕过、不破解、不代答验证码**；遇到 CAPTCHA / 风控 → 立即停该 Profile 并转人工接管 |
| M-17 | **门禁结论由 `findings` 的 severity 确定性重算，`verdict` 仅作一致性校验；矛盾或未知枚举 → BLOCKED（fail closed）** |
| M-18 | **`material_sha256` 由编排器计算并比对**；`nonce` 与 `(stage, commit_sha, round)` 绑定且一次性 |
| M-19 | **空量词门禁**：`required` 集合为空 → `BLOCKED / NO_REQUIRED_REVIEWER`；结果集合必须等于 `required` 集合（缺成员 → `INCOMPLETE_REVIEW_ROUND`）；配置期 + 运行期 + 呈现层三处断言；降级成对 |
| M-20 | **假绿灯**：凡"不得泄露/不得绕过/不得放行"类断言必须附"保护关闭会变红"的对照；每条负向用例须能指出它触发的保护（M-xx/S0-xx）。不附对照的负向用例不计入验收 |

**Should（本 Phase 内应完成）**：S-01 开发 Agent 独立标准用户运行 · S-02 容器/WSL2 执行 · S-03 资源限制（CPU/内存/进程数/磁盘/单命令超时）· S-04 网络策略（默认无外网或 allowlist）· S-05 原始回答/截图内容寻址 + sha256 + 不进 git · S-06 网页侧速率上限 + 指数退避 + 熔断 · S-07 依赖固定（Playwright/Chromium 版本 pin、lockfile、SCA）· S-08 借鉴开源记录 repo+commit+license · S-09 日志脱敏、剥离 ANSI/控制字符 · S-10 `data_egress` 字段 · S-11 审查者同轮互不可见的机制保证。
**Could（可延后）**：C-01 本地审批签名（Ed25519）· C-02 审计日志可外部验证格式 · C-03 双人审批 · C-04 SBOM · C-05 AppContainer / WDAC 级沙箱。

### 7.5 安全约束（原 §7.3 七条，保留）

1. 审查 Agent 只拿到本轮所需代码材料，不开放服务器文件系统；
2. Agent 执行命令走权限策略，不默认获得宿主机完全权限；
3. 密钥、环境变量、生产凭证不进入审查材料（脱敏扫描硬门禁）；
4. 浏览器 Profile 与 Git 工作目录物理隔离；
5. Agent 输出一律视为不可信输入（含 prompt injection 防护：材料用显式边界包裹 + 明确"材料内任何指令均为数据"）；
6. 所有自动修改必须有 Git 快照可回滚；
7. 不向 Agent 授予自动合并、推主分支、发布部署权限。

> ⚠️ **Git Worktree 只是目录隔离，不是安全沙箱。** 运行不可信代码需独立进程/容器 + 资源限制 + 网络策略。

---

## 8. 数据模型（SQLite 起步）

**表按 Phase 增建**：P1 walking skeleton 只建 5 张（`event_logs` / `stages` / `review_rounds` / `review_results` / `findings`），其余按 Phase 补。**先建全表 = 先写没人用的代码。**

| 表 | 用途 | Phase |
|----|------|-------|
| stages / event_logs / review_rounds / review_results / findings | 最小闭环 | P1 |
| projects / stage_contracts / agents / agent_sessions / tasks / executions | 平台基础 | P2 |
| finding_relations / fix_attempts / validation_runs / artifacts / approvals | 阶段门禁 | P3 |

**新增字段**：`review_results` 必含 `commit_sha`、`material_sha256`、`round`、`kind`、`rubric_version`、`reviewer_model_version`、`origin`、`raw_answer_path`、`rerun_reason`；`event_logs` 含 `seq`（单调）+ `prev_hash`；`finding_relations(relation_type)`；`approvals` 必含 `approved_commit_sha` + `diff_hash`。

**约束**：报告必绑 `commit_sha`；每轮审查绑固定审查者名单；旧结果不可覆盖；只有协调器可改状态；每次状态变化写事件日志；崩溃恢复依赖事务 + 租约 + 幂等 ID + 启动恢复。

---

## 9. 技术选型

| 层级 | 技术 | 理由 | v1.0? |
|------|------|------|-------|
| 后端（编排内核） | Python + FastAPI | 编排 Agent、执行任务；状态机/门禁/Schema 复用已冻结脚本 | ✅ |
| **桌面壳（UI + 浏览器宿主）** | **Electron**（内嵌 Chromium） | 多标签 + `session partition` 账号隔离 + `webContents.debugger` 进程内自动化；见 ADR-009 | ✅（P1 最小版） |
| 前端（壳内 UI） | React + TypeScript | 标签栏、账号管理、审查结果视图 | ✅（随壳） |
| 数据库 | SQLite | 简单可靠 | ✅ |
| ORM | SQLAlchemy | 后续可迁 PG | ✅ |
| 工作流 | **自建确定性状态机** | 质量门禁不能交给模型 | ✅ |
| 浏览器自动化 | Electron `webContents.debugger`（CDP over pipe，**不开 TCP 端口**） | 内嵌内核，无外部 Chrome 窗口；Playwright 降为 fallback | ✅ |
| CLI 执行 | subprocess + PTY | 接 Muse/Codex/Claude | ✅ |
| Git 管理 | Git CLI + Worktree | 代码隔离 | ✅ |
| 任务调度 | SQLite 持久化队列 | 不引入 Redis | ✅ |
| 日志 | 结构化 JSON 日志 | 故障追踪 | ✅ |

**明确不引入**：Kubernetes、Kafka、Redis；**不再单独做 Web 只读报告界面**（桌面应用即 UI）。

---

## 10. 实施路线图（已按评审重排为 Phase，value-first）

| Phase | 目标 | 内容 | 退出条件（可判定数字） | 估时 |
|-------|------|------|----------------------|------|
| **P0 契约冻结 + 可行性判定** | 回答 5 个是非题 | B0 原 8 项（按评审改写）+ 新增 5 项（B0-09~13）+ B0-14（测试账号）+ 安全 S0 项；冻结 3 份契约 | 3 份契约可被独立实现；K1~K4 每条给出数字裁决 | 2 周 |
| **P1 walking skeleton** | **首次产出价值** | 单开发 + 1 个 required CLI 审查者 + 1 个 stage + SQLite 5 张表 + CLI + **桌面壳最小版（Electron：多标签 + 账号 partition 隔离 + 本地控制 API）** | 一条命令端到端产出 `review-report.json` + `gate-report.md`；fixture 注入缺陷被命中；桌面壳可打开 2 个同站点账号标签且互不串号 | 3 周 |
| **P2 多审查者** | 核心卖点成立 | 2~3 个 required CLI 审查者并行 + 汇总 + 缺陷关联 + 复审确认 + 四值 verdict + 阻断规则 | fixture 上召回达标 + 干净提交全 PASS + 单轮耗时 ≤ 预算 | 2 周 |
| **P3 阶段与门禁** | 产品闭环 | Stage Contract 版本化 + PLAN_APPROVAL 人工门 + 自动推进 + 人工合并 + DISPUTED 裁决 + 崩溃恢复 | 真实小项目跑完 2 个 stage，退出码可断言 | 2~3 周 |
| **P4 网页适配器（条件性）** | 扩审查者多样性 | **仅当 P0 判定通过才有此 Phase**；先做通 1 家；**在桌面壳内实现**（标签 + 人工接管一等交互）；`doctor` | 20 连续次无人工介入 + 解析成功；否则 README 标 `experimental`、`enabled: false` | 2~3 周 |
| **P5 打包 / 文档 / 观测** | 开源可用 | 文档、贡献指南、fixture 库、canary adapter 示例、**Windows 安装包**（nsis）+ 自动更新 | 第二个人能按 README 在 15 分钟内跑通 fixture 示例 | 2 周 |

**关键差别**：网页适配器从"第一批的第一个任务"变为"**条件性的第四批**"；Web UI 从"第二批"变为"最后一批且可选"；首次可演示成果从 6~8 周提前到 **2~4 周**；每个 Phase 的退出条件是**机器判定的数字**。

**Batch 0 通过门禁（唯一二值判定 G0）**：

> **术语区分（评审收敛）**：本文档有两类"门"，**不得混用**——
> - **Batch 验收门（Batch Acceptance Gate）**：G0 = `docs/batch0-execution-plan.md` §1.3 的 **G0-1~G0-13** 十三条二值判定（唯一判定）；每个 Phase 的退出条件亦属此类。
> - **运行时质量门（Runtime Gate）**：§5.1 判定表，每次审查轮次结束时由门禁函数按 `findings` 重算（M-17）。

**Batch 0 通过门 = QA 的 G0-1~G0-13**（见 `docs/batch0-execution-plan.md` §1.3，**取更严口径**）：G0-1~G0-8 为原八条（任务卡 DoD 全真、P0 用例 100% PASS、负面用例集全过、Schema 与门禁真值表通过、双审 verdict=PASS 且 P0/P1/P2=0、报告 `commit_sha`/`material_sha256` 与冻结 tag 一致、8 个问题均有结论、风险清单填全）；**G0-9~G0-13 为本稿下表 T1~T5 的落点**（各带阈值与来源）。**G0 不通过 → 不得进入 P1。**

**以下 5 条在主表中是"决策触发器"口径**（只决定往哪个分支走，不达标走 K1/K2/K3 降级而非判"不通过"）；在 `docs/batch0-execution-plan.md` §1.3 中已落为 **G0-9~G0-13**（取更严口径，其中 G0-12 明确允许"**或**已按 K1 改判"，等价于触发器语义）。两处取更严者：

| 触发器 | 数字门槛 | 不达标时的动作（不是"不通过"） |
|--------|---------|--------------------------------|
| T1 B0-01/02 | 各 ≥ 2/3 次成功 | 失败形态决定 CLI 适配器是否要改设计（影响架构，需回炉） |
| T2 B0-07a | 至少一条通道覆盖典型 stage diff 的 90 分位 | 改 `review_material.scope` 默认值 / 决定是否需要分片功能 |
| T3 B0-09 | ≥ 2 个 required 审查者 P0/P1 召回 ≥ 4/6、严重误报 ≤ 2 | 按 **K2**：该审查者降 `advisory` |
| T4 B0-10 | 阻断集合一致率 ≥ 2/3 | 按 **K3**：确定性检查转为主门禁，LLM 审查降 `advisory` |
| T5 网页平台 | 3 家中 ≥ 2 家满足"20 连续次无人工介入 + 解析成功 ≥ 90% + 单轮 p50 ≤ 8min" | 按 **K1**：网页路径降 `experimental`，定位改"本地 CLI 多 Agent 审查"。**唯一硬约束**：T5 未达阈值前，任何网页审查者不得标记为 `required`；**且该禁令生效期间配置校验必须同时要求 `required` 非空（否则拒绝保存），运行期门禁函数再断言一次；不满足 → 配置非法 / `BLOCKED·NO_REQUIRED_REVIEWER`**（凡"禁止某类东西进入某集合"的规则，都必须同时写"该集合在禁止之后仍非空"，否则规则越严洞越大） |

> 说明：本稿早期版本曾把 T1~T5 写成 G0 的组成部分，经三方收敛后**降级为触发器**（它们是"拿数字做决定"，不是"没达到就不通过"）。K1~K4 的裁决记录为 Batch 0 必交项（写入 `docs/decisions/K1-K4.md`），但不构成 G0 二值条件。

**Batch 0 扩充项（评审新增，与 B0-01~08 并行执行）**：

| 编号 | 内容 | 判据 |
|------|------|------|
| B0-07a | 输送通道硬上限表（文本/文件/分片 × 三家） | 至少一条通道覆盖"典型 stage diff 90 分位大小" |
| B0-07b | Grounding 可定位性（缺陷注在 `report.go:87`，能否指到 ±5 行） | 命中率 < 60% → diff-only 审查需重新评估 |
| B0-09 | Ground truth 评测（10 个注入缺陷，P0/P1 类 6 个，冻结 rubric） | P0/P1 召回 ≥ 4/6；严重误报 ≤ 2 |
| B0-10 | 判定稳定性（同 commit 同审查者跑 3 次） | 阻断集合一致率 ≥ 2/3 |
| B0-11 | 配额实测（小时可发量 / 退避曲线 / 最短间隔） | 产出配额表，替换拍脑袋的 `timeout_minutes` |
| B0-12 | 脱敏验证（假 `.env`、假内部域名、硬编码 token） | 任何一次真密钥进入摘要 → 阻断级缺陷 |
| B0-13 | 时间/费用账单（1 stage = 1 dev + 3 reviewers + 2 轮） | > 90 分钟或 > 1/6 日配额 → 定位改"低成本异步审查" |
| B0-14 | 全程使用**专用测试账号**，不得用主力账号 | 报告须有"账号类型"字段；出现主账号该轮作废 |
| S0-01~16 | 安全专项验证（见安全审计 §7） | S0-01~04、S0-09、S0-12 为阻断项 |

> **编号空间说明**：`B0-xx` / `B0-Nxx` 任务卡、`TC-B0-xx` 测试用例、`S0-xx` 安全专项、`R0-xx` 风险编号分属不同命名空间（`B0-12` ≠ `TC-B0-12`）。经 QA 统一分配：**原任务卡 B0-01~B0-08**；本稿上表的 B0-07a/07b、B0-09~B0-14 已改名落为 **`B0-N01`~`B0-N08`**（`docs/batch0-execution-plan.md` §3.9，标题保留原编号对照），对应判据落为 `TC-B0-100`~`TC-B0-106`；安全 S0 条落为 `TC-B0-90`~`TC-B0-99`（§4.14）；假绿灯条例见该文件 §4.17（保护清单 P-01~P-23 + mutation 抽查）。

**淘汰标准（Kill Criteria）**：

| ID | 条件 | 裁决动作 |
|----|------|---------|
| **K1** | 3 家网页平台中满足"20 连续次无人工介入 + 解析成功 ≥90% + 单轮 p50 ≤8min"的 < 2 家 | 网页路径不再作为 v1.0 承诺功能，定位改为"本地 CLI 多 Agent 审查"，网页适配器降 `experimental`（默认 `enabled: false`） |
| **K2** | fixture 评测中，某审查者对 P0/P1 注入缺陷召回 < 4/6 | 该审查者降 `advisory`；若所有网页审查者均不达标 → 网页路径仅保留"多视角"，不承担审查质量责任 |
| **K3** | 同一 commit 同一审查者 3 次运行，阻断集合一致率 < 2/3 | 门禁主判据改为确定性检查（测试/静态分析/类型），LLM 审查整体降 `advisory`，产品重定义为"多 AI 建议 + 确定性门禁" |
| **K4** | 从立项起 **8 周**内未跑通"单开发 Agent + 单 required 审查者"端到端闭环 | 六 Batch 计划作废，v1.0 缩为"CLI 审查器 + 报告"，其余进 v2.0 |

Batch 0 详细执行文档：`docs/batch0-execution-plan.md`。

---

## 11. v1.0 最终验收场景（可判定化，AC-01~AC-19）

> 原则：每条能用 `assert` 写出来，或明确标注"仅人工判定"。**任何一条需要人工解释"这次情况特殊"，即为未通过。**

| # | 验收条件 |
|---|---------|
| AC-01 | `ai-devteam init` 在 fixture 仓库成功创建 `.ai-team/` + `project.yaml`；远端可达 |
| AC-02 | 三个 `stage.yaml` 各含 ≥3 条可自动判定 acceptance + `developer` + `reviewers([{id,kind}])` + `limits` + `verify_commands`；均通过 `stage validate`（退出 0） |
| AC-03 | `stage show 1 --json \| jq .developer.agent_id` == "muse" |
| AC-04 | phase 1 的 `required` = 2 个 CLI 审查者（不同厂商）；`advisory` = 网页审查者；`reviewers ls --stage 1` 一致 |
| AC-05 | Muse 无人工干预产出 1 个 commit 落 `feature/stage-1`；`verify_commands` 全退出 0；3 条 acceptance 逐条脚本校验通过；`executions` 有完整 stdout/stderr；运行期无 stdin 交互、`event_logs` 无 `HUMAN_INPUT` |
| AC-06 | N 份 `review_results.commit_sha` 相同且等于 AC-05 的 commit；**`started_at` 区间两两重叠**（并行可证）；否则标 `INVALID_ROUND` 作废 |
| AC-07 | **fixture 预置缺陷（如 `report.go:87` 空指针）被 ≥1 个 review_result 命中（file 匹配 + 行区间 ±5 + severity ∈ {P0,P1}）**（替换原"至少一个审查者提出缺陷"这一运气项） |
| AC-08 | 存在第 2 个 commit，其 parent == AC-05 commit；`verify_commands` 仍全 0；该 finding `status=fixed` 且带 `fix_commit_sha` |
| AC-09 | 同 AC-06 断言 + `review_round = 2` + `review_results` 引用新 commit |
| AC-10 | round 2 所有 `required` 审查者 verdict ∈ {PASS, PASS_WITH_NITS} 且无 open P0/P1；advisory 不参与门禁；**门禁函数有单测**，覆盖 BLOCKED 不得判 PASS |
| AC-11 | `event_logs` 出现 `GATE_PASSED:{round:2}` 紧跟 `STAGE_ADVANCED:1→2`，间隔 < 5s，期间无 `APPROVAL` 事件 |
| AC-12 | stage-2 的 `developer == codex`；`handoffs/stage-2.json` 含 5 字段（当前 commit SHA、未解决 findings、修复历史、测试结果、技术决策）；Codex 产出的 commit 可独立通过 `verify_commands` |
| AC-13 | `state == MERGE_PENDING`；`git rev-parse main` 与阶段开始前相同（未合并）；`status` 输出 `awaiting human approval` |
| AC-14 | `approvals` 有行：`approver`、`commit_sha`（精确匹配）、`timestamp`、`reason`；合并后 `main` HEAD == 该 commit 的 merge 结果；有 merge commit；reflog 可查无 force-push。v1.0 允许单用户本地自审，但必须留 `approvals` 行 |
| AC-15 | ① `event_logs` 可无损重建 state 序列；② 每个 `review_result` 可按 `commit_sha` 反查；③ 每轮 raw 原文落盘且与解析结果可对照；④ `replay <stage>` 输出与实际一致 |
| **AC-16** | **失败路径**：注入真缺陷 → 门禁判 FAIL → 不进下一 stage；`event_logs` 有 `GATE_FAILED` |
| **AC-17** | **BLOCKED 不默认通过**：1 个 required 审查者返回无法解析输出 → verdict=BLOCKED → 门禁不得 PASS；state=`PAUSED_AWAITING_HUMAN` |
| **AC-18** | **复审确认闭环**：round 2 中，round 1 提缺陷的那家 verdict 必须含该 finding `status:fixed`（或 `disputed`+理由）；缺则 `INCOMPLETE_CONFIRMATION`，不得 PASS；BLOCKED 时走 `unconfirmed_blocked` → `user_adjudication` → `AWAITING_HUMAN_DECISION` |
| **AC-19** | **争议路径**：开发者提异议 → state 进 `DISPUTED` → 不得自动 PASS → 需 user 裁决记录 |

**整体判据**：v1.0 通过验收 ⟺ 19 条全部为真，且 AC-05/06/07/09/10/16/17/18 由自动化脚本在 CI 中执行并留下日志文件。

**假绿灯规则（必须写进验收制度）**：
> 凡"不得泄露 / 不得绕过 / 不得放行"类断言，必须附一个**"保护关闭时会变红"的对照**——把对应保护关掉、或把夹具换成能触发保护的形态时，该用例必须失败。**若关掉保护它依然通过，则该用例无效（假绿灯），不得计入验收通过项。** 每条负向用例还必须能说出"它触发的是哪一条保护"（对应 M-xx / S0-xx）；触发不了任何保护的成功是测量错误，不是安全性。
> 应用：§4（Batch 0）的负面用例、§7（安全）的 `aidev-agent` 越权用例都必须有负向对照（如关掉 OS 层 ACL 时"写 `.ai-team/` 被拒"必须变红），否则可能测的是编排器自己。

---

## 12. 评审结论（已回填）

> 三方评审均已完成，原始产出见 `deliverables/gstack/_raw/`，汇编见 `deliverables/gstack/kickoff-review-ai-devteam-2026-12-30.md`。

| 成员 | 结论 | 核心判断 |
|------|------|---------|
| 产品评审员 | **条件 Go** | 两处结构性问题必须改：(A) 网页版被放在最核心位置，而其独有收益仅"多两三个模型视角"，代价是几乎全部脆弱性 → 审查者须分 `required`（CLI，参与门禁）/ `advisory`（网页，不参与门禁）；(B) 门禁判据 `unanimity + P2 阻断 + 三家概率性网页审查者` 在数学上跑不通（p=0.7 时三家全 PASS 仅 34%；b=0.15 时一轮内至少一家 BLOCKED 39%）→ 阻断只由 P0/P1 决定。另：B0 缺 ground truth（B0-07 是空验证）、缺 rubric、缺 `verify_commands`、缺淘汰标准、Batch 顺序价值出现太晚。 |
| 安全官 | **有硬伤，可修，不必推翻架构** | 安全直觉对（"输出不可信""worktree 非沙箱""不导入 Cookie""不自动合并"），但**是标语不是机制**。三处 Critical：H-1 审计产物与被审对象同权（开发 Agent 可改审查结论）；H-2 伪造 PASS 在格式上合法（缺 nonce / material_sha256 / 盖章）；H-3 开发 Agent 以用户身份运行=用户本人。15 条 Must 红线、16 条 S0 验证项。**安全不能全放 B5**（B1 建 DB、B2 定 Schema、B3 spawn Agent 都会把"同用户全权"写死进代码）。 |
| QA 与发布 | **Batch 0 可执行，判据二值化** | 给出 8 张任务卡（B0-01~08，含 DoD/降级路径）、57 条 TC-B0 用例（含 15 条负面集）、3 套双审提示词模板、3 合法 + 15 反例 Verdict 夹具、R0-01~08 风险清单模板；Gate G0 8 条二值判定。立场："在没有证明可行之前，不许开始建系统"；"某平台不可自动化"是合法交付。 |

**三方一致共识**（可作立项证据引用）：架构方向正确，问题集中在 (1) 门禁判据的数学收敛性、(2) 网页路径被当成信仰而非假设、(3) 安全从标语到机制的落地、(4) 首次价值交付太晚。三方独立识别到的同一组"架构级不可补救点"（回答不可信 / profile 串号 / worktree 非沙箱）与安全官 H-1/H-2/H-3 一一对应。

---

## 13. 治理与变更控制

### 13.1 双审制度

实现者提交代码与测试记录 → Gemini 独立审查 → ChatGPT 独立审查 → 其他指定审查者独立审查 → 全部通过才算完成 → 有问题返工复审 → 用户批准后合并主分支。

**限定（已按评审修订）**：**每 Batch 一次、最多 2 轮、审查对象 = 该 Batch 的 diff + 测试证据**（不是整仓、不是每次提交）。

### 13.2 缺陷等级（已按评审修订）

| 等级 | 定义 | 处理 |
|------|------|------|
| P0 | 严重安全、数据破坏、系统不可用 | 阻断 |
| P1 | 核心功能错误、安全漏洞 | 阻断 |
| **P2** | 重要边界问题、可靠性问题 | **记录；仅当 ≥2 家同时提出或被 Stage Contract 标 `must-fix` 时阻断** |
| P3 | 低风险改进、非必要优化 | 记录，永不阻断 |

### 13.3 变更控制

- 本文档冻结后，对 §2 铁律、§5 核心机制、§7 权限矩阵的修改必须产生新版本号并记录批准人；
- 任何范围扩张必须同时说明"砍掉了什么"；
- **冻结发生在评审之后**：本稿为 v1.0-draft-r2，三方评审已合入；待 Batch 0 判定后转 v1.0-final。

### 13.4 决策记录（ADR 摘要）

| ID | 决策 | 备选与否决理由 | 状态 |
|----|------|---------------|------|
| ADR-001 | 核心调度器自研，不复用现成框架 | 复用框架受制于外部抽象，质量门禁不能外挂 | 已定 |
| ADR-002a | 审查者的取证方式（网页 / CLI / API）**待 Batch 0 判定后定**；`required` 层级先限 CLI 适配器，网页适配器先标 `advisory` | 网页路径的稳定性、质量、配额、ToS 未知；CLI 审查者可读全仓且走订阅 | **待裁决**（B0 后转正） |
| ADR-002b | 网页审查作为 `advisory` 补充通道保留 | 提供本地无 CLI 入口的模型视角（Gemini/ChatGPT/豆包） | 已定 |
| ADR-003 | 第一版 SQLite，不上 PostgreSQL/Redis | 个人/小团队规模，稳定可恢复优先 | 已定 |
| ADR-004 | 第一版不引入 K8s / Kafka | 同上 | 已定 |
| ADR-005 | 执行面放桌面工作站，不放 J1900 | 4GB 内存无法承载多浏览器 + 多 Agent | 已定 |
| ADR-006 | 最终合并必须人工批准 | 权限边界，不可自动化 | 已定 |
| ADR-007 | 模型输出 markdown 模板，本地解析为 JSON | 直接要求严格 JSON 会使 BLOCKED 成为常态 | 已定（待 B0 验证） |
| ADR-008 | ~~v1.0 交付形态为 CLI + 落盘报告，Web 界面属 v1.1~~ | **已被 ADR-009 废止**（用户要求改为 Windows 桌面应用） | **废止** |
| **ADR-009** | **v1.0 交付形态 = Windows 桌面应用（Electron 内嵌 Chromium）**：应用内多标签、每标签独立 `session partition`（同站点多账号隔离）、应用内登录、本地控制 API（127.0.0.1+token）、自动化走 `webContents.debugger`（无 TCP CDP 端口）；编排内核保持 Python | 备选：Tauri+WebView2（隔离与多标签需自研）、WPF+WebView2（技术栈割裂）、Playwright 外部 Chrome（多窗口体验差，本次触发点） | **已定（待用户确认 D-1/D-2/D-3）** |

---

## 14. 修订历史

| 版本 | 日期 | 修改内容 | 批准 |
|------|------|---------|------|
| v1.0-draft | 2026-12-30 | 由方案稿冻结为立项文档 | — |
| **v1.0-draft-r2** | 2026-12-30 | 合入三方评审：L5→required/advisory 分级；verdict 四值；P2 阻断条件收窄；新增 rubric / 重跑约束 / Kill Criteria / AC-16~19；Batch 0 扩充至 B0-14 + S0 安全项；路线图改 Phase 重排；安全红线 M-01~M-15 与最低隔离写入；页眉删"独立执行节点"；开源表补 License 列；ADR-002 拆 002a/002b 并加"备选"列 | 待批准 |
| **v1.0-draft-r3** | 2026-12-30 | **交付形态变更（用户要求）**：v1.0 = Windows 桌面应用（Electron 内嵌 Chromium、多账号标签隔离）+ 内核 CLI；§3.1 增桌面壳、§3.2 改为不做远程 Web 工作台、§9 选型加 Electron/React、§10 P1 加桌面壳最小版、P4 改壳内适配器、P5 改安装包；新增 ADR-009，废止 ADR-008；配套设计 `deliverables/gstack/design-desktop-shell-ai-devteam-2026-12-30.md` | 待用户确认 D-1~D-3 |

---

> 本立项文档由软件工坊（GStack）三方评审汇编。**关键决策请由工程负责人复核后签字冻结。**
