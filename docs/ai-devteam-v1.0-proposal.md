# AI DevTeam v1.0 技术方案（用户提交稿 · 评审输入）

> 状态：方案设计阶段，尚未实施、尚未部署。以下为项目发起人提交的 v1.0 技术方案全文要点，作为立项评审与 Batch 0 拆解的输入。

## 0. 项目定位

开源 AI 软件开发协作平台：支持多种真实 AI 网页账号、多个可切换开发 Agent、多个独立审查 Agent，具备自动修复循环与阶段质量门禁，可管理完整软件开发生命周期。

- 暂定名称：**AI DevTeam** — Multi-Agent Software Development Orchestrator
- 定位：多 AI 协同软件开发与自动化质量审查平台
- 口号：One Developer. Multiple Reviewers. Continuous Verification.
- 许可证：Apache-2.0
- 部署模式：Local-first，自托管优先，支持独立执行节点

## 1. 已确定的产品规则

| 项目 | 决定 |
|------|------|
| 开发者 | 可切换 Muse、Codex、Claude 等 |
| 审查者 | Gemini、ChatGPT、豆包等，可配置多个 |
| 审查方式 | 所有审查者并行独立审查 |
| 审查标准 | 所有指定审查者必须通过 |
| 修复方式 | 开发 Agent 接收全部问题并修复 |
| 复审方式 | 修复后所有审查者重新并行审核 |
| 阶段推进 | 全部通过后自动进入下一阶段 |
| 最终合并 | 必须人工批准 |
| 代码管理 | Git 分支、Commit、Diff |
| 过程记录 | 每轮开发、审查、修复均留档 |

三条固定原则：
1. 开发 Agent 可更换，但同一开发阶段内默认固定一个开发者，避免上下文断裂。
2. 审查者不能修改项目代码，只能提交缺陷报告、证据和修复建议。
3. 自动进入下一阶段 ≠ 自动合并代码；最终合并权限始终由用户掌握。

## 2. 六层架构

1. **用户操作界面**：项目管理 / 阶段管理 / Agent 配置 / 实时任务状态 / 审查报告
2. **工作流协调器 Orchestrator**：状态机 / 任务分发 / 并行执行 / 重试 / 质量门禁 / 阶段推进
3. **A 开发 Agent**：Muse / Codex / Claude Code / 其他 CLI Agent
4. **B 审查 Agent**：ChatGPT 网页 / Gemini 网页 / 豆包网页 / 其他
5. **统一 Agent 适配器**：CLI Adapter / Browser Adapter / MCP Adapter / Session Manager
6. **项目与代码管理**：Git Worktree / GitHub / Diff / 测试执行 / 文件快照 / Commit
7. **数据与审计**：SQLite/PostgreSQL / 任务日志 / 审查报告 / 运行事件 / 权限记录

核心原则：**Orchestrator 不依赖任何一家 AI 厂商**；新增模型只需加适配器，不改核心工作流。

## 3. 开源复用策略

不把单个项目当整系统基础，而是分别借鉴：

| 项目 | 复用部分 | 定位 |
|------|---------|------|
| AgentFlow | 确定性状态机、并行审查、修复循环 | 核心流程参考 |
| LoopForge (Tencent) | 多种 CLI 执行器、工作流节点、暂停恢复 | 执行架构参考 |
| Issue-Orchestrator | Worktree 隔离、审查证据、人工合并门禁 | Git 管理参考 |
| aiagentflow | YAML 工作流、结构化 Verdict、测试和修复 | 配置与任务模型参考 |
| Panelize | 多个真实 AI 网页并排操作 | 网页端参考 |

结论：核心调度器自研；Git 与 CLI Agent 管理借鉴成熟项目；网页 AI 接入单独开发适配器。

## 4. 核心模块设计

### 4.1 Agent 注册与适配器
统一抽象为 Agent，不强制相同接入方式。开发 Agent：Muse（CLI/官方本地执行接口）、Codex（CLI/ACP）、Claude Code（CLI）。审查 Agent：ChatGPT/Gemini/豆包（网页浏览器适配器）、Muse（CLI 只读审查会话）。

配置示例（字段以 Schema 固定）：
```yaml
agent:
  id: gemini-reviewer
  name: Gemini
  role: reviewer
  adapter: browser
  platform: gemini
  enabled: true
  permissions:
    read_repository: true
    write_repository: false
    execute_commands: false
  review_policy:
    must_pass: true
```

### 4.2 网页 AI 接入
Playwright 为浏览器自动化基础，但不写进工作流核心；独立 Browser Adapter。每平台独立浏览器 Profile，首次用户手动登录，之后复用已登录会话；自动打开页面、发送审查任务与代码材料、识别回答完整性、提取结构化结果、保存原始回答/附件/会话链接。

必须有人工接管机制：自动模式失败时在工作台显示待处理任务，用户手动完成交互再提交结果。不把 Cookie 导入服务端，不把登录凭证写入项目配置；会话数据限本机访问。

### 4.3 统一审查报告协议（结构化 JSON）
字段：reviewer、commit_sha、verdict（PASS/FAIL/BLOCKED）、findings[{id, severity P0-P3, file, line, title, description, evidence, reproduction, suggested_fix, status open/fixed/disputed/accepted}]。
- 无问题也必须显式返回 PASS；
- 结果无法解析、回答截断、缺必填字段 → BLOCKED，**不得默认通过**。

## 5. 工作流状态机（确定性，不由 AI 决定下一步）

状态：PLANNING → PLAN_APPROVAL → DEVELOPMENT → VALIDATION → REVIEW → AGGREGATION → FIXING → STAGE_PASS → NEXT_STAGE → FINAL_ACCEPTANCE → MERGE_PENDING → MERGED；异常分支 BLOCKED。

关键细节：
1. **审查必须基于同一个 Commit**（A100 的通过状态不可继承给 A101）。
2. **审查轮次可追溯**：每轮独立编号（Review Round 1/2…，Fix Round 1/2…）。
3. **失败与异常分离**：FAIL=正常缺陷；BLOCKED=网页失效/超时/结果不完整，暂停待处理；PASS=完整通过；DISPUTED=开发者异议，进争议处理，不算 PASS。

### 5.1 质量门禁
| 条件 | 结果 |
|------|------|
| 所有审查者 PASS | 自动进入下一阶段 |
| 任一 FAIL | 返回修复 |
| 任一 BLOCKED | 暂停阶段 |
| 任一 DISPUTED | 暂停等待裁决 |
| Commit SHA 不一致 | 整轮审查作废 |
| 本地测试失败 | 不得进入正式审查 |
| 超过最大修复轮次 | 暂停等待人工 |

单个审查者提出的 P1 不因其他家通过而忽略；开发者可反驳但需代码证据，反驳不能直接把缺陷改为 PASS。

### 5.2 缺陷去重与复核
保留全部原始问题 → 识别可能重复 → 建立关联关系 → 允许一次修复多个相关问题 → 修复后要求**每个原始审查者确认自己提出的问题已解决**。禁止按文字相似度简单删除。

## 6. 项目与阶段

两级：Project / Stage。每阶段有冻结的 Stage Contract（requirements / acceptance / developer / reviewers / limits max_fix_rounds=5、timeout_minutes=120 / progression on_pass=next_stage、on_blocked=pause）。合同批准后 Agent 不得擅自改验收标准；需求变化须新版本并记录批准人。

开发者切换：项目级默认 / 阶段级覆盖 / 轮次级临时切换。阶段中途切换必须打包交接文档（当前代码、未解决问题、修复历史、测试结果、技术决策），不能只复制聊天记录。

## 7. Git 与代码安全

每任务独立 Git Worktree；实际 worktree 目录放在主仓库之外。`.ai-team/` 存 stages / reviews / reports / handoffs。

权限矩阵：
| 角色 | 读代码 | 改代码 | 跑测试 | Commit | 合并 |
|------|-------|-------|-------|--------|------|
| 开发 Agent | 是 | 是 | 是 | 指定分支 | 否 |
| 网页审查 Agent | 是 | 否 | 否 | 否 | 否 |
| 本地验证器 | 是 | 否 | 是 | 否 | 否 |
| 协调器 | 是 | 受控 | 是 | 受控 | 否 |
| 用户 | 是 | 是 | 是 | 是 | 是 |

安全约束：审查 Agent 只拿本轮所需代码材料，不开放服务器文件系统；命令执行走权限策略；密钥/环境变量/生产凭证不进审查材料；浏览器 Profile 与 Git 工作目录隔离；Agent 输出一律视为不可信输入；自动修改必须有 Git 快照可回滚；不授予 Agent 自动合并/推主分支/发布权限。**Git Worktree 只是目录隔离，不是安全沙箱**，运行不可信代码需独立进程或容器 + 资源限制 + 网络策略。

## 8. 数据库（SQLite 起步）

表：projects、stages、stage_contracts、agents、agent_sessions、tasks、executions、review_rounds、review_results、findings、finding_relations、fix_attempts、validation_runs、artifacts、approvals、event_logs。

约束：审查报告必须绑 commit_sha；每轮审查绑确定审查者名单且中途不可变；旧审查结果不可覆盖；只有协调器能改工作流状态；每次状态变化写事件日志。崩溃恢复：事务式状态转换、任务租约、幂等任务 ID、启动恢复。

## 9. 技术选型

后端 Python + FastAPI；前端 React + TypeScript；UI Ant Design；数据库 SQLite；ORM SQLAlchemy；工作流自建确定性状态机；浏览器自动化 Playwright；CLI 执行 subprocess + PTY；Git 管理 Git CLI + Worktree；实时通信 SSE/WebSocket；任务调度 SQLite 持久化队列；日志结构化 JSON。第一版不引入 K8s / Kafka / Redis。

部署拓扑：控制节点（管理界面、工作流、数据库、审查报告）+ 执行节点（浏览器、CLI、Git、测试环境）+ 代码仓库。N610 J1900（4GB）只作轻量控制节点；实际执行放 Windows 工作站或资源更充足的 Linux 主机；浏览器登录态留在本地桌面设备。

## 10. 分批实施计划（六个 Batch）

- **Batch 0 技术验证与架构冻结**：B0-01 Muse 可调用；B0-02 Codex CLI；B0-03 ChatGPT 网页；B0-04 Gemini 网页；B0-05 豆包网页；B0-06 多浏览器会话互不串；B0-07 文件输入（三个审查者收到相同 Diff）；B0-08 冻结架构设计。特别注意 B0-03~05 必须真实验证网页登录、长代码输入、附件上传、完整回答提取、超时恢复。交付：技术验证报告、架构设计文档、风险清单。
- **Batch 1 基础管理平台**：B1-01~B1-10（项目/阶段/Agent 注册/适配器接口/Worktree/任务执行记录/SQLite/Web 管理界面/状态机与事件日志/重启恢复）。
- **Batch 2 多 AI 并行审查**：B2-01~B2-11（Playwright 执行器、独立 Profile、三平台适配器、统一分发、并行与超时、结果提取、Verdict Schema、原始存档、人工接管）。
- **Batch 3 开发—审核—修复闭环**：B3-01~B3-12（开发调度器、Muse/Codex Adapter、Diff 收集、意见汇总、缺陷关联、反馈、测试、复审、轮次上限、暂停通知）。
- **Batch 4 阶段管理与自动推进**：B4-01~B4-10。
- **Batch 5 安全与稳定性**：B5-01~B5-12。

## 11. 全局验收与测试制度

每个 Batch：实现者提交代码与测试记录 → Gemini 独立审查 → ChatGPT 独立审查 → 其他指定审查者独立审查 → 全部通过才算完成 → 有问题返工复审 → 用户批准后合并主分支。

缺陷等级：P0 严重安全/数据破坏/系统不可用（阻断）；P1 核心功能错误/安全漏洞（阻断）；P2 重要边界/可靠性问题（阻断，除非明确裁决）；P3 低风险改进（记录，不默认阻断）。模型输出的 PASS 不是充分证据，必须结合测试结果、Commit SHA、报告完整性。

## 12. v1.0 明确不做

不自研/不训练大模型；不做独立 AI 聊天服务；不要求接入所有厂商 API；不自动发布生产环境；不允许多个开发 Agent 同时改同一阶段代码；不做多人组织/计费/SaaS 多租户；不自动合并主分支。

## 13. v1.0 最终验收场景

建 GitHub 项目 → 建三个阶段 → 指定 Muse 为第一阶段开发者、Gemini/ChatGPT/豆包为审查者 → Muse 独立完成第一阶段 → 三审查者并行审查同一 Commit → 至少一个审查者提出缺陷 → Muse 修复 → 三审查者重新并行审查 → 全部通过 → 自动推进第二阶段 → 第二阶段可切换 Codex → 最终阶段通过后等待人工合并 → 用户批准后合并 → 全程可查历史与报告。

## 14. 立项建议

新建独立项目，不塞进 Penpal 或光屿仓库。**先完成 Batch 0，不要直接让 Muse 写完整系统**。Batch 0 最关键的问题：ChatGPT / Gemini / 豆包网页版能否在不使用 API 的情况下，稳定完成自动提交代码、接收完整回答、结果提取。

下一步：把方案冻结为 `AI DevTeam v1.0` 正式立项文档，再单独制定 Batch 0 的详细执行任务、测试用例和双审验收标准，交给 Muse 实施验证。

## 最终技术决策表

| 决策项 | 方案 |
|--------|------|
| 核心调度 | 自研确定性 Orchestrator |
| 开发 Agent | CLI / 官方执行接口适配 |
| 审查 Agent | 真实网页登录优先 |
| 并行机制 | 独立浏览器会话 |
| 代码隔离 | Git Worktree |
| 缺陷协议 | 统一结构化 JSON |
| 数据存储 | SQLite 起步 |
| 工作流 | 确定性状态机 |
| 质量门禁 | 全部指定审查者 PASS |
| 阶段推进 | 自动 |
| 最终合并 | 人工批准 |
| 实施方式 | 六个 Batch，逐批双审 |
