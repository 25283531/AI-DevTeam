# AI DevTeam v1.0 立项评审报告（Kickoff Review）

**日期**：2026-12-30
**场景**：立项评审 + 正式立项文档冻结 + Batch 0 执行计划
**参与成员**：产品评审员 · 安全官 · QA 与发布（3 位成员 + 主理人汇编）
**输入**：`docs/ai-devteam-v1.0-proposal.md`（用户提交的方案稿）

---

## 📌 TL;DR（执行摘要）

- **整体结论**：🟡 **条件 Go**（Conditional Go）——架构方向正确，但有 9 项 P0 必须先改，改完才可冻结立项文档。
- **阻塞项数量**：9 项 P0（产品 5 + 安全 3 + 排期 1）
- **最尖锐的一句话**（来自产品评审）：*把 §2 L5 的"所有指定审查者必须 PASS"改成"所有 required 审查者 verdict ∈ {PASS, PASS_WITH_NITS} 且无 open 的 P0/P1"，并给 Batch 0 加一条"带已知缺陷的 fixture 召回率测试"。前一句让门禁收敛，后一句让产品价值可被证明。*
- **最尖锐的一句话**（来自安全审计）：*如果 Batch 0 只验证"网页 AI 能不能跑通"，而不验证"结果能不能被伪造、开发 Agent 能不能越权"，那么 Batch 1–3 会全部建立在一个错误的信任假设上——届时修的不是一个 bug，是进程模型。*
- **下一步**：① 用户确认 9 项 P0 的改法并签字冻结 `v1.0-final`；② 把 `docs/batch0-execution-plan.md` 交 Muse 执行；③ 全程只用专用测试账号。

---

## 🎯 核心结论卡片

| 项目 | 内容 |
|------|------|
| Go / No-Go | 🟡 **条件 Go**（三条 Go 条件缺一改判 No-Go：C1 审查者分级 / C2 阻断只由 P0/P1 决定 / C3 先交付价值再叠规模） |
| 严重度分布 | 🔴 10 / 🟠 19 / 🟡 8 / 🟢 8（明确背书、不要动的条款） |
| 关键行动项 | 12 条（P0 6 条 + P1 6 条） |
| 建议负责人 | 用户（决策+签字）· Muse（Batch 0 执行）· Gemini/ChatGPT（双审） |
| 交付物 | 立项文档 v1.0-draft-r2 · Batch 0 执行计划（1435 行）· 本报告 |

---

## 1. 各成员核心结论

### 🔍 产品评审员（产品官）
- **核心判断**：**条件 Go**。方案的工程判断质量明显高于常见"第一版"（确定性状态机、Commit 绑定、四态语义、人工握合并权、"worktree 不是沙箱"的自觉），**这 8 条全部背书、一个字不改**。
- **两处结构性问题**：
  - **A. 把最脆的一层放在了最核心位置**——已有 Muse / Codex / Claude CLI 本身就是三家不同厂商的审查者，且能读全仓、能跑命令、走订阅不额外计费；网页版唯一独有收益只是"拿到本地没有 CLI 入口的模型"。用接近 100% 的脆弱性换 30% 的模型多样性，v1.0 不划算 → **审查者必须分 `required`（CLI，参与门禁）/ `advisory`（网页，不参与门禁）**。
  - **B. 门禁判据数学上跑不通**——`unanimity + P2 阻断 + 三家概率性网页审查者`：p=0.7 时三家全 PASS 仅 34%；b=0.15 时一轮内至少一家 BLOCKED 39%，且"暂停"是全量暂停。**这是算术不是运气**，产品会事实上永远停在"等待人工"。
- **关键建议**：B0 增加 ground truth 评测（B0-09）+ 判定稳定性（B0-10）+ 配额（B0-11）+ 脱敏（B0-12）+ 时间账单（B0-13）+ 测试账号（B0-14）；B0-07"三审查者收到相同 diff"是**空验证**，替换为 07a 硬上限表 + 07b grounding；补 `rubric.v1.md`、`verify_commands`、Kill Criteria K1~K4；Batch 顺序改 Phase 重排（首次价值从第 4 批提前到第 1 批）。

### 🛡️ 安全官（STRIDE + OWASP Top 10 审计）
- **核心判断**：**有硬伤，可修，不必推翻架构**。方案的安全直觉是可信的（四条关键判断多数同类项目根本想不到），但**这四条目前是标语不是机制**——全文没有一处定义由谁、在哪个环节、用什么数据结构、以什么失败模式强制执行。OWASP 统计：完整覆盖 0 / 部分 5 / **缺失 5**（A02 加密、A03 注入、A05 配置、A06 组件、A10 SSRF）。
- **三处 Critical**：
  - **H-1** 审计产物与被审对象同权 → 开发 Agent 可直接写一份 `verdict:PASS` 或改 `event_logs`，**产品唯一价值主张归零**；
  - **H-2** 伪造 PASS 在格式上是"合法"的 → 缺 `nonce` / `material_sha256` / 编排器盖章；
  - **H-3** 开发 Agent 以用户身份在 Windows 工作站运行 = 等同用户本人（可读 Profile、DPAPI 解密 Cookie、读 SSH key、写 `.git/hooks`）。
- **关键建议**：15 条 Must 红线 + 16 条 S0 验证项 + 最低可行隔离（独立 OS 标准用户 `aidev-agent`，1–2 天）；**安全不能全放 B5**（B1 建 DB、B2 定 Schema、B3 spawn Agent 都会把"同用户全权"写死进代码），应前移为 **P0 架构约束 + P1 最小实现**，B5 只留加固与演练。

### ✅ QA 与发布（质量门神）
- **核心判断**：Batch 0 可以做成可执行、可二值判定的计划；立场是"**在没有证明可行之前，不许开始建系统**"，且"某平台不可自动化"是**合法交付**。
- **关键交付**：8 张任务卡（B0-01~08，含 DoD 与降级路径）、57 条 `TC-B0` 用例（含 15 条负面集）、3 套双审提示词模板、Verdict 夹具（合法 3 + 反例 15）、风险清单模板 R0-01~08、Gate G0 八条二值判定。
- **关键建议**：**Batch 0 最容易翻车的 3 个点**——① 把"人工每次扶一把"写成"可自动化"（报告造假）；② 删掉 FAIL 记录后"重跑直到通过"；③ 在 `config.yaml` 里偷改参数让用例过（改了必须新起 round）。

---

## 2. 综合审查发现（去重合并，按严重度排序）

| # | 严重度 | 类别 | 位置 | 问题 | 建议 | 来源 |
|---|--------|------|------|------|------|------|
| 1 | 🔴 P0 | 产品/门禁 | §2 L5、§5.1、§13.2 | 门禁判据数学上不收敛（unanimity + P2 阻断 + 三家概率性网页审查者） | L5′ 只 `required` 参与门禁；verdict 四值；P2 仅 ≥2 家或 `must-fix` 才阻断 | 产品 |
| 2 | 🔴 P0 | 产品/定位 | §3.1、§4.2 | 网页版被放在核心路径，而其独有收益仅"多两三个模型视角" | 审查者分 `required`(CLI) / `advisory`(网页)；核心必须能在无网页适配器时完整工作 | 产品 |
| 3 | 🔴 P0 | 安全/完整性 | §7.2 | 审计产物（`.ai-team/`、DB、事件日志）与被审对象同权，开发 Agent 可改写审查结论 | 移出 worktree；对 Agent OS 身份只读/不可见；`review_results` 只 INSERT | 安全 F-01 |
| 4 | 🔴 P0 | 安全/完整性 | §5.6 | 伪造 PASS 在格式上合法（缺 nonce / material_sha256 / 盖章） | 每轮一次性 nonce + 材料哈希 + 编排器盖章；缺失/不匹配 → BLOCKED | 安全 F-02 |
| 5 | 🔴 P0 | 安全/隔离 | §7.3 | 开发 Agent 以用户身份运行 = 用户本人 | Batch 0 定死最低隔离：独立 OS 标准用户 `aidev-agent` + 文件 ACL | 安全 F-03 |
| 6 | 🔴 P0 | 产品/验证 | §10 B0 | Batch 0 只验"管道能通电"，无 ground truth；B0-07 是空验证 | 新增 B0-09~14，替换 B0-07 为 07a/07b | 产品 |
| 7 | 🔴 P0 | 产品/协议 | §5.6 | 强迫模型直接输出严格 JSON，三家大概率 BLOCKED | 模型输出固定 markdown 模板 + 本地容错解析器产出 JSON | 产品 |
| 8 | 🔴 P0 | 产品/排期 | §10 | 单人 6 个 Batch，价值首次出现在第 4 批 | Phase 重排（P0 契约 → P1 walking skeleton → … → P4 网页条件性） | 产品 |
| 9 | 🔴 P0 | 安全/排期 | §10 | 安全（权限最小化/脱敏/隔离执行）全排 B5，但 P1 就要跑不可信代码 | 前移为 P0 架构约束 + P1 最小实现，B5 只留加固与演练 | 安全 + 产品 |
| 10 | 🟠 P1 | 产品/标准 | §5.6 | "审查什么"没定义（缺 rubric），三家自由发挥 → 噪声/无法比较 | 新增版本化 `rubric.v1.md`（七类），`review_result` 记 `rubric_version` | 产品 |
| 11 | 🟠 P1 | 产品/验证 | §5.1 | `verify_commands` 缺失，测试由谁跑不清，等于被考的人自己打分 | Stage Contract 必填 `verify_commands`，协调器执行；Agent 自述不作证据 | 产品 |
| 12 | 🟠 P1 | 产品/模块 | §5 | 审查材料构造器（Review Material Builder）无 Batch 认领 | 归 P1，作为 `AgentAdapter.prepare()`；脱敏默认开启并产出 `redaction_report` | 产品 |
| 13 | 🟠 P1 | 产品/死锁 | §5.5 | 复审确认在审查者 BLOCKED/超时时死锁 | `confirmation_status` 三值；`unconfirmed_blocked` → `user_adjudication`，不无限阻塞 | 产品 |
| 14 | 🟠 P1 | 产品/治理 | §10 | 没有淘汰标准（Kill Criteria） | 新增 K1~K4，写入 §10 | 产品 |
| 15 | 🟠 P1 | 文档/自洽 | 页眉 vs §3.2 | 页眉承诺"支持独立执行节点"与 §3.2"不做跨机器分布式调度"自相矛盾 | 页眉改"单机；多机见 v1.1"（已改） | 产品 |
| 16 | 🟠 P1 | 产品/状态机 | §5.4 | 人工接管被当异常处理，实际是网页适配器的常态路径（b=0.15 → 60%+ 概率至少接管一次） | 诚实定性"半自动通道"；`ADAPTER_MANUAL_HANDOFF` 一等状态；`origin` 字段 | 产品 |
| 17 | 🟠 P1 | 产品/预算 | §6.1 | 无时长/配额预算，无"一个 stage 的代价"账单 | B0-13；Stage Contract 增 `review_budget` | 产品 |
| 18 | 🟠 P1 | 合规 | §4.2 | 开源复用表 5 个项目全部没标 License | 加 License 列 + "仅 MIT/Apache/BSD 可拷代码，GPL/AGPL 只读思路" | 产品 |
| 19 | 🟠 P1 | 安全/执行 | §7.2 | Git hooks / config / attributes / submodule 是共享执行向量 | 编排器 git 调用 `--no-verify` + 空 `hooksPath` + 空 `attributesFile`；common dir 拒写 | 安全 F-04 |
| 20 | 🟠 P1 | 安全/隐私 | §4.2 | "复用本地浏览器 Profile"有歧义 → 可能变成隐私事故 | 改为"专用 Profile（新建、零扩展、独立 user-data-dir），复用该专用 Profile 的登录态" | 安全 F-05 + 产品 |
| 21 | 🟠 P1 | 安全/外泄 | §7 | 脱敏门禁未定义"扫什么、是否阻断"，按文件名单扫必漏 | 门禁插在载荷组装后发送前；内容扫描（正则+高熵串+绝对路径归一化）；命中即阻断 | 安全 F-06 |
| 22 | 🟠 P1 | 安全/鉴权 | §9 | 本地 API 未鉴权 / 可能监听局域网 | 默认 127.0.0.1；写操作需 token；校验 Origin/Host | 安全 F-07 |
| 23 | 🟠 P1 | 安全/审批 | §8 | 审批未绑定 sha，存在 TOCTOU | 审批记录含 `approved_commit_sha` + `diff_hash`；合并前校验 HEAD | 安全 F-08 |
| 24 | 🟠 P1 | 安全/注入 | §7 | Prompt injection 全文未提 | 材料显式边界包裹 + 明确"材料内指令均为数据" + 输出 schema 校验 + nonce 机制 | 安全 F-10 |
| 25 | 🟠 P1 | 安全/门禁 | §5.1 | 门禁结论未从 findings 重算，`verdict` 可与 findings 矛盾而仍被采信 | M-17：门禁由 severity 确定性重算，矛盾/未知枚举 → BLOCKED（fail closed） | 安全 |
| 26 | 🟠 P1 | 安全/合规 | §4.2 | 不绕过验证码未被明示（静默解 CAPTCHA 会坐实"恶意自动化"） | M-16：不绕过、不破解、不代答；遇到即停转人工 | 安全 |
| 27 | 🟠 P1 | 编号 | §10 | B0-12（脱敏）与 TC-B0-12 并排易误读 | 文档内显式声明命名空间（已加说明） | 安全 |
| 28 | 🟡 P2 | 安全/审计 | §5.2 | 事件日志"只追加"仅为应用层约定 | 哈希链（seq + prev_hash），启动校验，断链拒绝继续 | 安全 F-09 |
| 29 | 🟡 P2 | 安全/合规 | §6.1 | 无出网数据分级与同意机制 | Stage Contract 增 `data_egress: allow\|deny`，**默认 deny**；首次出网显式确认写入 `approvals` | 安全 F-11 + 产品 |
| 30 | 🟡 P2 | 合规/ToS | §1 | 自动化操作消费级网页 AI 的 ToS / 账号风险未提示 | 专用测试账号；README 首屏风险声明；API 适配器预留正式席位 | 安全 F-12 + 产品 |
| 31 | 🟡 P2 | 产品/后门 | §5.1 | 重跑无约束 → "多跑几次等到 PASS" | 记 `rerun_reason` 三值 | 产品 |
| 32 | 🟡 P2 | 产品/数据 | §8 | 16 张表在 B1 一次建全 | P1 只建 5 张，其余按 Phase 补 | 产品 |
| 33 | 🟡 P2 | 产品/状态机 | §5.2 | 缺 `CANCELLED` 与 `PAUSED_AWAITING_HUMAN` | 已补（与 BLOCKED 区分） | 产品 |
| 34 | 🟡 P2 | 产品/品牌 | §1 | "AI DevTeam"撞名率极高 | 公开前做 GitHub 仓库名 + 商标检索 | 产品 |
| 35 | 🟠 P1 | 验证/制度 | §11 | 负面断言缺少"保护关闭会变红"的对照，可能测的是编排器自己而非保护 | **假绿灯规则（M-20）**：凡"不得泄露/不得绕过/不得放行"类断言必须附对照；关掉保护仍通过 → 该用例无效 | 安全 |
| 36 | 🔴 P0 | 门禁/边界 | §5.1 | **空量词 fail-open**：`required=[]` 时 `all([])==True` 会让"零审查"判 PASS；`data_egress: deny` 或平台降级到 0 required 时默认配置即可触发（同类：required 缺一名成员被跳过） | **M-19**：`required` 非空 + 全覆盖断言（`NO_REQUIRED_REVIEWER` / `INCOMPLETE_REVIEW_ROUND`），配置期/运行期/呈现层三处生效；降级必须成对（剩余 required 非空） | 产品 + 安全 |
| 37 | 🟡 P2 | 术语 | §10、§13 | "门禁"一词同时指"Batch 验收门"与"运行时质量门"，易混 | 已拆分术语：Batch 验收门（G0-1~G0-8 二值判定）vs 运行时质量门（§5.1 判定表）；B0 的 T1~T5 从 G0 降为"决策触发器" | 产品 |

**🟢 明确背书、不要动的 8 条**（产品评审）：确定性状态机 / Commit 绑定 / FAIL-BLOCKED-DISPUTED 三分 / 不得默认通过 / 禁止按文本相似度删缺陷 / 人工握合并权 + worktree 非沙箱的自觉 / 先做 Batch 0 / 审查者互不可见。

**三方共识**：三方独立识别到的"架构级不可补救点"（回答不可信 / profile 串号 / worktree 非沙箱）与安全官 H-1/H-2/H-3 一一对应——可作为立项证据引用。

---

## 📦 交付清单

| # | 文件 | 说明 |
|---|------|------|
| 1 | `deliverables/gstack/project-charter-ai-devteam-v1.0-2026-12-30.md` | **立项文档 v1.0-draft-r2**（已合入三方意见：L5′、四值 verdict、required/advisory、rubric、Kill Criteria、AC-01~19、Phase 重排、M-01~M-18 安全红线、ADR 重写） |
| 2 | `docs/batch0-execution-plan.md` | **Batch 0 执行基线**（1798 行，QA v1.2：16 张任务卡（B0-01~08 + B0-N01~N08）、79 条用例（含安全对抗 TC-B0-90~99、产品阈值 TC-B0-100~106、假绿灯 mutation TC-B0-107~110）、G0-1~G0-13 十三条通过判定、双审提示词、Verdict 夹具、风险模板） |
| 3 | `deliverables/gstack/kickoff-review-ai-devteam-2026-12-30.md` | 本报告 |
| 4 | `docs/ai-devteam-v1.0-proposal.md` | 方案稿（输入基线，未改动） |
| 5 | `deliverables/gstack/_raw/*.md` | 三方成员原始产出（产品评审 560 行 / 安全审计 472 行 / QA 计划 1427 行） |

---

## ✅ 行动清单

| # | 行动 | 负责方 | 紧急度 | 期望完成 |
|---|------|--------|--------|---------|
| 1 | 确认 9 项 P0 的改法（门禁判据 L5′、审查者分级、安全三条 Critical、Batch 0 扩充、协议改模板、Phase 重排、安全前移），签字冻结 `v1.0-final` | 用户 | **P0** | 立项当天 |
| 2 | 落实最低隔离：新建 Windows 标准用户 `aidev-agent` + 文件 ACL（worktree 可写、`.ai-team/`/DB/Profile 拒绝） | 用户 + Muse | **P0** | Batch 0 开始前 |
| 3 | 准备三平台**专用测试账号**（不得用主力账号）+ 三个专用浏览器 Profile（独立 user-data-dir、零扩展） | 用户 | **P0** | Batch 0 开始前 |
| 4 | 执行 Batch 0：B0-01~08 + 07a/07b + B0-09~14 + S0-01~16，产出 `technical-validation-report.md` / `architecture-design.md` / `risk-register.md` / `b0-freeze-manifest.json` | Muse | **P0** | 2 周 |
| 5 | 按 G0 八条 + ①~⑦ 判定 Batch 0；K1~K4 每条给出数字裁决 | 用户 + Gemini/ChatGPT 双审 | **P0** | Batch 0 结束后 |
| 6 | 补 `rubric.v1.md`（七类 + 正反例），随 Stage Contract 冻结 | Muse | P1 | P1 开始前 |
| 7 | 核实 5 个借鉴项目的 License 并填入 §4.2；建 `docs/third-party.md` 与 `NOTICE` | 用户 | P1 | P1 |
| 8 | 实现 P1 walking skeleton：单开发 + 1 required CLI 审查者 + 1 stage + 5 张表 + CLI，跑通 REVIEW→FAIL→FIX→RE-REVIEW→PASS | Muse | P1 | 立项后 4 周内 |
| 9 | 把安全红线 M-01~M-18 落成接口层运行时校验（权限矩阵、脱敏门禁、盖章、nonce、`--no-verify`） | Muse | P1 | P1 |
| 10 | 建 `docs/legal/tos-notes.md`：**只记录各平台 ToS 的事实性条款摘要，不做"能否用"的法律结论**；结论待人工/法务判断 | 用户 | P1 | P2 前 |
| 11 | 建立 fixture 库 `fixtures/mini`（3 个仓库 + 10 个注入缺陷，带 file:line 标注） | Muse | P1 | P1 |
| 12 | 项目公开前做 GitHub 仓库名 + 商标检索（"AI DevTeam"撞名率极高） | 用户 | P2 | P5 前 |

---

## ⚠️ 待完善 / 已知局限

1. **Prompt injection 无法被彻底消除**——nonce、材料哈希、schema 白名单、盖章只能降低伪造成功率并让伪造**可检测**，不能保证 0 风险；因此本地验证器（测试/lint/SAST）必须始终是权威。
2. **设计阶段审计**：所有安全发现均为设计层推断、未经实测；**S0-xx 未跑完前不得当作已证实结论对外引用**。
3. **网页 AI 是黑盒**，输出格式随时可变；平台改版即可能导致 BLOCKED 风暴。
4. **ToS 与封号风险不可技术消除**，只能专用账号 + 速率控制 + 知情同意缓解；本报告不构成法律意见。
5. **同机信任边界无法做到零信任**——最低档隔离只防误操作与普通越权，不防有针对性的本机攻击者。
6. **单人产能是本项目最大单点风险**（产品评审信心：Low）——K4 设了 8 周止损点。
7. 本次未覆盖：Web 前端 XSS/CSRF 具体实现（尚无代码）、依赖 CVE 具体版本（尚无 lockfile）、开源许可证兼容性的法律判断（需法务）。
8. 安全审计中 D-1~D-6 六个待冻结决策（OS 身份、`.ai-team/` 位置与哈希链、Schema 加 nonce/material_sha256、脱敏门禁插入点、Profile 目录约定、管理界面绑定与鉴权）**已并入立项文档，但最终取值仍待用户签字确认**。
9. **协作过程中的文件同步事故**：本轮三名成员同时改写共享文件时产生过 1 个冲突副本（`batch0-plan-... (冲突副本)`），已核对主文件完整后删除副本；主文件以 `_raw/` 与 `docs/batch0-execution-plan.md` 为准。事故本身不影响任何结论，但提醒：后续多 Agent 并行写同一文件时应一文件一写者。

---

## 📚 成员产出索引

- **gstack-product-reviewer（产品官）**：`deliverables/gstack/_raw/product-review-2026-12-30.md`（含 §11 增补条款 9/10、B0-14）
- **gstack-security-officer（安全官）**：`deliverables/gstack/_raw/security-audit-2026-12-30.md`（STRIDE 六类 + OWASP 对照 + 12 Findings + M-01~M-18 + S0-01~16）
- **gstack-qa-lead（质量门神）**：`deliverables/gstack/_raw/batch0-plan-2026-12-30.md`（= `docs/batch0-execution-plan.md` 正文）
- **主理人汇编**：本报告 + 立项文档 v1.0-draft-r2 + Batch 0 转正稿

---

> 本报告由软件工坊 AI 协作生成，关键决策请由工程负责人复核。
