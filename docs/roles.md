# AI DevTeam 角色定义

本文把立项章程中的角色口径收口成可执行规则。章程铁律优先：只有 Stage Contract 标为 `required` 的审查者参与门禁；v1.0 的 `required` 仅限可读全仓、可执行只读命令的本地 Agent 适配器；网页 AI 在 Batch 0 达标前一律为 `advisory`。

## 1. 完整项目角色

| 角色 | 谁承担 | 职责 | 权限边界 |
|---|---|---|---|
| 项目所有者 / 最终批准人 | 用户 | 定目标、裁决争议、批准合并与发布 | 唯一合并权限；自动推进阶段不等于自动合并 |
| 编排器 Orchestrator | 本地确定性程序 | 状态机、派发任务、收集证据、按规则判门禁 | 唯一能改变工作流状态；不含厂商 SDK；不执行模型输出中的命令 |
| 开发 Agent Developer | 一个 CLI/API Agent | 在独立 worktree 写代码、修复 findings、提交 commit | 只写自己的 worktree；不能改审查报告、事件日志和门禁状态；不能自审自过 |
| 必审审查者 Required Reviewer | 本地 CLI/API Agent | 独立审查同一 commit 与同一材料，输出结构化 verdict | 全仓只读、只读命令；不改代码、不 commit、不合并；其结论参与门禁 |
| 参考审查者 Advisory Reviewer | 网页 AI 账号 | 提供额外模型视角，审查本轮材料 | 只看本轮材料；不改代码、不跑测试、不参与门禁；BLOCKED 只记证据缺失 |
| 本地验证器 Verifier | 编排器调用的确定性工具 | 在 worktree 执行 `verify_commands`，记录 exit code、stdout、耗时 | 只执行 Stage Contract 预先声明的命令；开发者自述不作为证据 |
| 人工接管者 Human Operator | 用户 | 登录、验证码、平台异常、争议裁决 | 接管期间自动化暂停；完成后由探针重新确认状态 |
| 推送/发布执行者 | 用户或被授权的协作者 | 推分支、开 PR、按批准合并 | 只能执行已批准范围；开 PR 不等于合并 |

产品、架构、安全、测试等视角是审查 rubric 的维度，不单独占用一个 Agent 席位；同一 required 审查者必须按 rubric 覆盖正确性、安全、边界、并发、测试缺失和接口破坏性变更。这样避免角色过多导致每轮成本失控，同时不漏审。

## 2. 角色分配规则

1. 一个 Stage 只有一个 Developer，避免多人同时改同一 worktree。
2. Developer 不能同时担任本 Stage 的任何 Reviewer（required 或 advisory），也不能使用 browser 适配器——网页账号不能写代码；Developer 只能是 cli / api_local / api 适配器。
3. Required Reviewer 至少 1 个；目标形态为 2 个不同厂商的本地 CLI/API Agent。
4. Advisory Reviewer 可以有 0 到多个，网页账号默认且只能先进入这一层。
5. 同一厂商的多个账号不能冒充多家 required 审查者；门禁按 `agent_id` 去重，并应记录厂商/模型版本。
6. Required 集合为空时必须 `BLOCKED / NO_REQUIRED_REVIEWER`，禁止因空集合判通过。
7. 审查者降级、禁用或数据外发策略变化后，必须重新校验 Required 集合仍非空。
8. `data_egress: deny` 时 Developer 与全部 Reviewer 都只能使用本地 cli / api_local 适配器；网页 browser 与远程 api 适配器一律禁止（远程 API 同样会把材料发到本机之外）。
9. 网页平台只有在 Batch 0 稳定性、解析成功率、身份断言和注入测试达标，并经用户确认后，才可讨论升为 required；升格是项目级裁决，不是创建账号时随手选择。

## 3. 登录网页账号如何选角色

桌面端登录的每个网页账号，创建时只做三件事：

1. 选择平台，例如 ChatGPT、Gemini、豆包。
2. 填写唯一账号标识，例如 `chatgpt-work`；同一标识跨平台复用会被阻止，避免共用 session partition 串号。
3. 角色固定为 `advisory`，界面明确显示“网页账号 · 参考审查 · 不参与门禁”。

用户在应用内手动登录。登录成功只证明账号会话可用，不自动获得门禁席位。后续每个 Stage 在 Stage Contract 中从已登录账号里挑选 advisory 审查者，例如：

```json
{
  "developer": {"agent_id": "codex-dev", "adapter_kind": "cli"},
  "reviewers": [
    {"agent_id": "claude-reviewer", "adapter_kind": "cli", "kind": "required"},
    {"agent_id": "codex-reviewer", "adapter_kind": "cli", "kind": "required"},
    {"agent_id": "chatgpt-work", "adapter_kind": "browser", "kind": "advisory"},
    {"agent_id": "gemini-work", "adapter_kind": "browser", "kind": "advisory"}
  ],
  "verify_commands": [{"cmd": "npm test", "expect_exit": 0, "timeout_s": 300}],
  "data_egress": "allow"
}
```

也就是说：**账号创建时定身份隔离，Stage Contract 决定本轮席位**。网页账号不能在创建弹窗里自选 required；required 席位只能分配给合格的本地 CLI/API Agent。

## 4. 本项目当前协作分工

- 小屹：写代码与测试。
- 小江、小伟：审核代码与证据。
- 小光：推送分支、开 PR、同步审核结果。
- 用户：最终批准合并。

这组分工是本仓库的开发协作安排，不改变产品运行时角色：小江、小伟的审核意见在流程上对应 required review，小光的推送对应发布执行，小屹对应 Developer；最终合并仍由用户批准。
