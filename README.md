# AI DevTeam

**Multi-Agent Software Development Orchestrator** — 多 AI 协同软件开发与自动化质量审查平台

> One Developer. Multiple Reviewers. Continuous Verification.

当前状态：**立项评审完成，v1.0-draft-r3 待签字冻结**；交付形态已按用户要求改为 **Windows 桌面应用（Electron 内嵌浏览器，多账号标签隔离）**；Batch 0 确定性部分（Schema / 门禁 / 夹具）已通过，网页部分待桌面壳建成后继续。

---

## 文档地图

| 文档 | 路径 | 说明 |
|------|------|------|
| 立项评审报告 | `deliverables/gstack/kickoff-review-ai-devteam-2026-12-30.md` | 三方评审汇编：37 条发现（🔴10 / 🟠19 / 🟡8 / 🟢8），结论 **条件 Go** |
| 立项文档 v1.0-draft-r2 | `deliverables/gstack/project-charter-ai-devteam-v1.0-2026-12-30.md` | 定位、10+1 条铁律、六层架构、运行时质量门、安全红线 M-01~M-20、Phase 路线图、AC-01~19 |
| Batch 0 执行基线 | `docs/batch0-execution-plan.md` | 16 张任务卡、79 条用例、G0-1~G0-13 通过判定、双审提示词、Verdict 夹具 |
| 方案稿（输入基线） | `docs/ai-devteam-v1.0-proposal.md` | 项目发起人提交的 v1.0 技术方案 |
| 三方原始产出 | `deliverables/gstack/_raw/` | 产品评审 889 行 · 安全审计 557 行 · QA 计划 1789 行 |
| **桌面应用设计（ADR-009）** | `deliverables/gstack/design-desktop-shell-ai-devteam-2026-12-30.md` | Windows 桌面应用：Electron 内嵌 Chromium、多账号标签、`session partition` 隔离、`webContents.debugger` 自动化 |

## 一页结论

- **结论**：🟡 条件 Go — 架构方向正确，10 项 P0 必须先改，改完才能冻结 `v1.0-final`
- **三条 Go 条件**（缺一改判 No-Go）：
  1. 审查者分级 `required`（CLI，参与门禁）/ `advisory`（网页，不参与门禁）
  2. 阻断只由 P0/P1 决定；**门禁由 `findings` 重算**，`verdict` 仅一致性校验，矛盾即 BLOCKED
  3. value-first 重排：P0 契约冻结 → P1 walking skeleton → P2 多审查者 → P3 阶段门禁 → P4 网页适配器（条件性）→ P5 打包
- **先做 Batch 0**，不要直接让 Muse 写完整系统。

## 安全红线（节选）

- M-01 审查用浏览器必须**专用 Profile**（独立 user-data-dir、零扩展、不复用日常浏览器）
- M-03 开发 Agent 的 OS 身份不得能写 `.ai-team/`、SQLite、事件日志、审查报告
- M-08 出网前**硬性脱敏门禁**：对组装完成的载荷做内容扫描，命中即阻断
- M-14 模型 PASS 非充分证据；本地验证器为权威
- M-17 门禁由 findings 重算；M-19 空量词 fail-closed；M-20 假绿灯负向对照

## 许可证

Apache-2.0（见 `LICENSE`，待补）。

> ⚠️ 网页适配器自动化操作消费级网页 UI，使用者自行承担各平台服务条款与账号风险；请勿用于受限数据。
