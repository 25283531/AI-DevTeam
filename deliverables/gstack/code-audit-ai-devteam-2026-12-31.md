# AI DevTeam 代码审核报告（桌面壳 + Batch 0 脚本）

**日期**：2026-12-31
**场景**：全流程代码审核（安全审计 + 产品架构评审 + QA 质量审查 + 调查员缺陷定位）
**参与成员**：产品评审员 · 安全官 · QA 与发布负责人 · 调查员（主理人汇编）
**基线**：`7f18b98`（GitHub `25283531/AI-DevTeam` main，与本地 `origin/main` 一致）

---

## 📌 TL;DR（执行摘要）

- **整体结论**：🔴 **不通过（No-Go）作为 Batch 0-03~05 的执行载体**；作为 P1 最小桌面壳方向正确、可继续迭代。
- **阻止项（4 条 P0）**：① 导航白名单被 `loadURL` 整体绕过（含 `file://` → 任意本地文件读取）；② `accountId` 校验 fail-open（漏传即共享 `persist:acct-undefined` 分区）；③ 五态探针判据失真（未登录页可判 `AUTH_OK`，负面用例假绿灯）；④ 负向对照缺失 + `--smoke` 不隔离/可空转（QA-30 升 P0，M-20 假绿灯条例未执行）。
- **共同判断**：Electron 安全基线本身做得干净（contextIsolation / sandbox / webSecurity 全开、无 CDP TCP 端口、零扩展、`hostAllowed` 函数本体 24 例实测正确），**问题全部出在新写的壳层契约没有落到实际调用路径上**；Batch 0 确定性脚本质量高（gate 16/16+5/5、validate 4/4+17/17 实跑全绿）。
- **下一步**：先修 4 条 P0（≤1 人日）+ 并行启动 **B0-PLAN v1.3**（判据按桌面壳现实改写，QA 出）——在此之前 `batch0/evidence/desktop-shell/**` 一律标 **exploratory、不计入 G0-2/G0-3**；再进入 B0-03~05 实测。
- **三方独立性检验**：`/navigate` 白名单绕过由产品/安全/QA 三方独立命中（PRD-01 / SEC-01 / QA-30）；`AUTH_OK` 假阳性两方独立命中（PRD-14 / QA-01）；B0 基线未修订两方（PRD-11 / QA-37）；`--smoke` 污染三方（PRD-10 / SEC-12 / QA-32+34）。**无互相矛盾的建议。**

---

## 🎯 核心结论卡片

| 项目 | 内容 |
|------|------|
| Go / No-Go | 🔴 **No-Go for B0-03~05**（4 条 P0 必须先修）；🟡 条件 Go for P1 继续迭代 |
| 原始发现 | 112 条（安全 22 · 产品 25 · QA 38 · 调查员 27）→ 去重合并 **24 条** |
| 严重度分布 | 🔴 P0 ×4 · 🟠 P1 ×10 · 🟡 P2 ×10（另有若干 🟢 低风险建议） |
| 基础设施健康度 | `batch0/scripts` 确定性脚本 6.5~8/10（全绿可复现）；`desktop/src` 控制面 5/10（契约缺口集中） |
| 关键行动项 | 11 条（P0 4 条 + P1 6 条 + P2 1 条） |
| 建议负责人 | 修复：Muse（开发 Agent）；复核：QA 与发布负责人；裁决：用户（7 项待裁决 D-1~D-7） |

---

## 1. 各成员核心结论

### 🔍 产品评审员（产品 / 架构）
- **核心判断**：**条件 Go**。隔离模型方向正确，也有实测证据（4 个账号 3 个平台已登录、豆包双账号 cookie 哈希不同 `same_identity:false`、smoke 5/5）；但从「设计承诺」到「可信自动化」还差两层——安全契约没落地（`/navigate` 绕过白名单），B0 要测的 4 项能力（附件上传 / HAR / 选择器级 click-fill / 回答完成判定）壳里没有。
- **关键建议**：修 PRD-01 + PRD-03；把 15 家平台收回到 3 家（其余 `enabled:false`）；B0 能力补齐或明确降级并改 B0 判据（二选一，不许维持「卡写 Playwright、代码只做一半、证据只交一半」）。设计-实现对照 26 项：✅12 / 🟡11 / ❌4 / 🔴1。§9 认可 QA 的 `QA-30 = P0` 优先定级。

### 🛡️ 安全官（OWASP + STRIDE 代码审计）
- **核心判断**：**有 1 个阻断级问题（SEC-01），不可交给编排器驱动**。Electron 基线（contextIsolation / sandbox / nodeIntegration / webSecurity 全开、标签页不注 preload、无 CDP TCP 端口、零扩展、白名单函数逻辑正确 24 例实测）做得干净；**问题全部出在壳层：白名单只挂在两个事件上，没挂在真正会走的调用路径上**。
- **关键建议**：立即修 6 条（≤1 人日）：`navigate`/`create` 走 `hostAllowed` + `did-start-navigation` 兜底；补 `will-redirect`；`/screenshot` 基准目录；`will-download` + permission deny；清掉证据目录里的 `control.json` + token ACL/删档/审计日志；smoke 补负向用例。SEC-23 补测确认「IP 字面量进 `extraHosts` 对任何平台都放行」（目前仅 custom 可注入），修复点须落在 `net.isIP` 一律拒。红线对齐：M-02、M-11 **违背**；M-01/M-03/M-04/M-06/M-10/M-13/M-20 部分；其余满足或不适用。

### ✅ QA 与发布负责人（质量 / 测试）
- **核心判断**：**未达到「可进入 B0-03~05 实测」的质量门槛**，差距在测试资产而非主流程。唯一自动化门 `--smoke` 断言过弱且可空转通过；五态探针判据过弱；B0-03~05 六项能力只有「长材料粘贴」能跑半程；证据链两处可被「追加即通过」中和。
- **关键建议**：第 0 批证据卫生（verify 计 ADDED、`.gitignore`、requirements.lock、`broadcast` 带 activeId）→ 第 1 批探针判据重写 + 生命周期事件 + `/type` 回读 + smoke 隔离扩断言 → 第 2 批补六项能力脚本 → 第 3 批门禁加固 + mutation → 第 4 批收尾。**负向对照集升 P0（QA-30）**：安全负面用例 16 条（原 10 + 新 6）、每条配「关保护变红」mutation。G0-1~G0-13 当前 **0 条满足**。

### 🔧 调查员（代码级缺陷 / 根因）
- **核心判断**：代码健康度 **6.5/10**。`batch0/scripts` 确定性脚本与夹具质量高（gate 16/16+5/5、validate 4/4+17/17、make_fixtures 在临时目录重放逐字节一致）；缺陷集中在 `desktop/src` 控制面：校验边界 fail-open + 运行态状态无单一事实源 + 探针五态与 plan §A4 不一致。
- **关键建议**：修复顺序 INV-01 → INV-02 → INV-04+06 → INV-03 → INV-07+08 → INV-05 → INV-12+13 → 其余 P2 → P3。实测复现：`ensure(undefined)` 生成 `persist:acct-undefined`；`hostAllowed` 14 例中 `[::1]`/`169.254.169.254`/`0.0.0.0` 在 custom 平台放行。

---

## 2. 综合审查发现（去重合并后按严重度排序，24 条）

> 每条标注来源成员与编号（安全 SEC / 产品 PRD / QA / 调查员 INV），完整证据见各成员原始报告。位置均为基线 `7f18b98` 下的 `file:line`。

### 🔴 P0 — 阻断（4 条，B0-03~05 实测前必须修）

| # | 严重度 | 类别 | 位置 | 问题描述 | 建议 | 来源 |
|---|--------|------|------|---------|------|------|
| C-01 | 🔴 P0 | 安全/契约 | `tabs.js:72-75`、`main.js:107`、`main.js:115-119`、`tabs.js:55-66` | **导航白名单被程序化 `loadURL` 整体绕过**。`hostAllowed()` 全仓仅 2 个调用点（`will-navigate` / window.open），而 Electron 45.8.3 明确「programmatic loadURL 不触发 will-navigate」；`/tabs/:id/navigate`、创建标签的 `opts.url` 全部裸调 `loadURL`，`will-redirect` 也未监听。**`file://` 被接受 → 配合 `/text` 可读任意本地文件**（.env / id_rsa / control.json）；可把已登录标签导航到任意域（含 http/内网）。README 却写「受平台白名单约束」。违背 M-11 | 把白名单收敛到唯一入口 `TabManager.navigate(id,url)`：`create` 与 `/navigate` 先过 `hostAllowed`（失败 400 `blocked_by_whitelist`）；补 `will-redirect` + `will-frame-navigate` + `did-start-navigation` 兜底；smoke 补负向（站外 URL / `file://` / 302 跳站外 / 注释掉 `hostAllowed` 必须变红）；README 假承诺同步改 | SEC-01/02 · PRD-01 · INV-02 · QA-13/30 |
| C-02 | 🔴 P0 | 安全/隔离 | `accounts.js:13-16`、`accounts.js:43-55`、`tabs.js:38-43` | **`accountId` 校验 fail-open**：`ID_RE.test(undefined/null/123/['a'])` 全为 `true`（Node 实测）→ `POST /tabs {"platform":"chatgpt"}` 漏传 accountId 静默创建 `persist:acct-undefined` 共享分区（无 id 脏记录）。另 `partition` 只由 accountId 决定、`ensure()` 不校验跨平台重名 → `work@chatgpt` 与 `work@gemini` 共用同一 cookie jar，注册表仍记旧平台。核心账号隔离模型失效 | 校验前强转+类型检查（拒绝非字符串/空/null 及非法字符）；`ensure()` 校验 platform 冲突（或 partition 键改 `<platform>/<accountId>`）；`POST /tabs` 缺 accountId 返回 400；补 Node 单测覆盖 undefined/null/数字/数组/跨平台同名；**账号命名规范须在下一轮采集前定死**（改 accountId = 换 partition = 要重新登录，QA-38） | INV-01/11 · SEC-06/09 · PRD-03 · QA-23/38 |
| C-03 | 🔴 P0 | 门禁证据/假绿灯 | `tabs.js:154-157`（probe 五态） | **五态探针判据失真 → 门禁证据假绿灯**：`AUTH_OK` 只要求输入框选择器命中（未登录落地页也有 composer，会被判 `AUTH_OK`）；`AUTH_EXPIRED` 文本分支被 `&& !info.hasInput` 反向短路；`hasSend` 算了不用；`NETWORK_ERROR` 实际不可达（无 `did-fail-load`/HTTP 码采集，错误页落到 `UI_CHANGED`）；`IDENTITY_MISMATCH` 完全未实现；`CHALLENGE` 用裸 `challenge` 子串过宽。TC-B0-13/14/15、B0-06 DoD#6（P0 用例）全会被假绿灯放过；**现有三平台 `AUTH_OK` 证据在修好前强度不足，不能作为 B0-03 A2/A3 定论** | 重写判据：`AUTH_OK` = 输入区命中 **且** 发送按钮命中 **且** 无 password 输入 **且** 无登录按钮/文案；补 `did-fail-load` 与 `webRequest` 失败采集；实现 `IDENTITY_MISMATCH`；`CHALLENGE` 改精确容器/文案+URL 特征；按设计迁回 Python 侧并加 fixture 单测；用真实登出态各测 1 次；给「负向控件」加 mutation | QA-01/02/30 · INV-03 · PRD-14 · SEC-15 |
| C-08 | 🔴 P0 | 测试有效性/隔离 | `main.js`（`--smoke`）、smoke 断言、`platforms.js` | **负向对照缺失 + `--smoke` 不隔离/可空转**（QA-30 升 P0）：5 条断言全正向、无一条白名单/负向对照（违背 M-20 假绿灯条例），且 `controlInfo` 为空时静默跳过控制检查仍 `passed=true`；`--smoke` 写真实 `%LOCALAPPDATA%` 注册表（实测冒烟期间 accounts 2→3，含真实账号一起被写；后经人工删注册表但 `acct-smoke-*` 分区仍残留，磁盘 6 分区 vs 注册表 4 条已漂移）、覆盖运行中实例的 control.json；`reopen_tabs.py` 还会把 `smoke-a/b` 当真实账号重开 | `--smoke` 用独立 `userData`（临时目录）并清理；控制检查不可跳过；补负向断言（无/错 token 401、站外 URL 拦、`file://` 拦、302 拦、注册表不污染），并用本地 `data:text/html` 跑离线子集；安全负面用例集 10→16 条 + 每条「关保护变红」mutation | SEC-12/21 · PRD-10/19 · QA-03/06/30/32/34 · INV-06 |

### 🟠 P1 — 重要（10 条，本周内修）

| # | 严重度 | 类别 | 位置 | 问题描述 | 建议 | 来源 |
|---|--------|------|------|---------|------|------|
| C-04 | 🟠 P1 | 安全/凭据 | `main.js:185`、`batch0/evidence/desktop-shell/.../control.json` | 控制 token 明文落盘、无 ACL（icacls 实测无 DENY，同用户/开发 Agent 可读）→ 拿 token 即可 `/eval` 在已登录页面执行任意 JS（A1 账号接管）；**且证据目录里已躺着一份有效 48-hex token（`run-20261230-164229/control.json`，属未登记的 17 个 ADDED 文件之一，不在冻结清单内）** → M-02 字面违背；`/eval` 类路由无审计日志 | 清理证据目录里的 control.json 及后续证据脱敏（token 字段剔除）；`icacls` 对 `ai-devteam` 目录设当前用户专用 ACL；control.json 退出即删；`/eval` 记录 `{ts,tabId,bytes,sha256}` 审计日志 | SEC-05 · PRD-10/17 |
| C-05 | 🟠 P1 | 安全/路径 | `tabs.js:123`（`fs.writeFileSync(filePath, ...)`） | `/screenshot` 的 `path` 零校验：可写任意绝对/相对路径（覆盖 accounts.json / control.json / 源码 / 其它应用配置），错误回显含绝对路径 | `/screenshot` 只接受 `name`（落在 `baseDir()/shots/`），拒绝绝对路径与 `..`；错误只回错误码 | SEC-03 · PRD-10/17 |
| C-06 | 🟠 P1 | 安全/M-11 | 全仓无 `will-download` / `setDownloadPath` / `setPermissionRequestHandler` | M-11 的「下载目录固定、自动下载关闭」实现为 0；未注册 permission handler 时 Electron 默认放行 media/geolocation/notifications/display-capture/local-network 等权限 | 注册 `will-download`（默认 deny 或落到专用目录）、`setPermissionRequestHandler` / `setPermissionCheckHandler` 默认 deny（仅按需白名单）；新增 3 条 TC（redirect / download / permission） | SEC-04 · PRD-18 · QA-31 |
| C-07 | 🟠 P1 | 生命周期/持久化 | `main.js`（无 `requestSingleInstanceLock`）、`accounts.js`、`control.json` | 无单实例锁：双开互相覆盖 `control.json`（端口/token）并争同一 `userData`；`accounts.json` 非原子写 + load 失败静默回退空表 → 坏文件整表被覆盖；control.json 退出不删、启动不清理（现场残留已死 pid 32660）；多实例丢更新已有现场证据（17:30 smoke 记录 17:39 消失） | 加 `requestSingleInstanceLock`；注册表原子写（临时文件+rename）+ 读失败先备份不静默清空；control.json 退出删除/启动清理，客户端先校 pid 存活 | INV-04/17 · SEC-11 · PRD-02 · QA-04 |
| C-09 | 🟠 P1 | 功能/B0 能力 | 壳层缺能力（对照 batch0-plan B0-03 A7/A8/A10/A14、DoD#8 与 B0-06） | **B0-03~05 六项能力只有「长材料粘贴」能跑半程**：无附件上传、无 HAR/网络抓包、无选择器级 click/fill（`/type` 无目标不 focus）、无「等待回答稳定/静默期」原语、无超时/retry/`BLOCKED` 映射、无 `REVIEWER_ID` 身份解析；`/type` 无后置回读断言（返回 `{ok:true, chars}` 但可能一个字没进去，QA-05，与 C-03 同根因：默认值站在成功一边） | 二选一：① 最小补齐 `/click /fill /upload(CDP DOM.setFileInputFiles) /wait /net(webRequest 记录)` + `/type` 回读；② 按桌面壳现实改 B0 判据（纯文本通道、JSON 请求日志、降级 P2），QA 出 B0-PLAN v1.3、用户签字。**不许维持现状含糊** | PRD-06 · QA-12/05 |
| C-10 | 🟠 P1 | 隔离/白名单配置 | `platforms.js`（`AUTH_HOSTS`、hosts）、`accounts.js`、`tabs.js` | 白名单配置过宽/过泛：`AUTH_HOSTS` 全局对所有平台放行（实测 `hostAllowed('https://accounts.google.com/','doubao')===true`）；平台 hosts 放进 UGC/泛社区域（`googleusercontent.com`、`storage.googleapis.com`、`qq.com`、`x.com`、`facebook.com`、`taobao.com` 等）→ 白名单接近不设防；`custom` 平台把用户 URL 的 hostname 直接灌回 `extraHosts`，内网判定漏掉 `[::1]` / `169.254.169.254` / `100.64.0.1` / `0.0.0.0` / `[fe80::1]` 实测放行（SEC-23；IP 字面量进 `extraHosts` 对任何平台都放行，目前仅 custom 可注入）；再叠加 C-02 的跨平台共用 partition → 登录态可混用 | `AUTH_HOSTS` 下沉为「各平台声明的登录域」；主机白名单改为具体主机名而非注册域名后缀；UGC 域移出；内网判定改 `net.isIP(host)` 一律拒（不要枚举私网段）；`custom` 只收域名并过同一校验；`extraHosts` 不可由页面侧 IPC 传入 | SEC-07/08/23 · PRD-03/08 · INV-14 |
| C-11 | 🟠 P1 | 门禁正确性 | `validate_verdict.py:43-53`、`gate_truth_table.py:14-23`、`gate_truth_table.py` | 门禁/重算存在 fail-open 路径与口径分叉：`recompute([{severity:"critical",status:"open"}])`→PASS 实测；大小写/别名未归一化（`"p1"`/`"Open"`、「缺 findings 键」均返回 `STAGE_PASS`；`gemini` + `gemini-reviewer` 计 2 票）；缺 `INCOMPLETE_REVIEW_ROUND` 规则；`p2_reviewer_count=2` 把 G16 的 FIXING 变 PAUSED；`recompute` 双实现 + `p2_reviewer_count` 语义分叉；charter §5.1 明文要求的「required 缺成员 / advisory 缺成员」两条单测缺失；真值表期望内嵌同文件无 mutation | 抽公共 `recompute` 模块单源；统一大小写/去空白/枚举封闭；补 `INCOMPLETE_REVIEW_ROUND` 与集合相等（归一化后）；补两条必做单测 + mutation 抽查（去掉短路/放开枚举必须变红） | QA-10/11/36 · INV-13 |
| C-12 | 🟠 P1 | 证据完整性 | `evidence_manifest.py`（--verify） | **`--verify` 忽略 `ADDED`**：实跑输出 17 个 `ADDED` 仍 `OK (23 files, 0 mismatch)` exit 0 → 证据可被任意追加不报警；README 的「先 --generate 再 --verify」流程在 evidence 被 gitignore 的新机器上会把清单重写成 0 文件仍 OK，冻结校验可被中和 | `ADDED` 也计入失败（`mismatch = missing + changed + added`），另给默认关闭的 `--allow-added`；冻结清单只由显式 `--freeze` 生成并注明须 review | QA-09/35 · SEC-14 · INV-12 |
| C-13 | 🟠 P1 | 产品/恢复 | `main.js`、`accounts.js`、`reopen_tabs.py`、`newtab.js` | 无标签/会话恢复、无账号管理（删除/重命名/查看）：每次启动空窗口（只能靠开发脚本重开）；账号注册表用户不可见不可删（删标签不删 partition，cookie 仍在盘上）；注册表不存 `url`/`extraHosts` → 自定义 URL 账号重启即失联，`reopen_tabs.py` 遇 custom 直接 500 中断整条重开 | 持久化每账号 `url`/`extraHosts` 并恢复上次标签；增加账号管理（至少删除含清理 partition + 列表可见）；`reopen_tabs` 对 custom 容错不中断 | PRD-04/05 · INV-10 · QA-33 |
| C-14 | 🟠 P1 | 文档/基线 | `docs/batch0-execution-plan.md` | B0 执行基线未按 ADR-009 修订，仅在头部加了一行横幅；B0-03 A1 的通过标准仍写「profile 目录非空」（桌面壳已无 profile）、能力条目仍是 Playwright 时代写法 → 现阶段桌面壳证据在 G0 里无判据可落 | 由 QA 出 B0-PLAN v1.3（判据按桌面壳现实改写 + 覆盖 A1/A8-HAR/A14-截断/control.json 交接 + 6 条新安全负面用例）；**v1.3 前 desktop-shell 证据一律标 exploratory、不计入 G0-2/G0-3** | PRD-11 · QA-37 |

### 🟡 P2 — 一般（10 条，随迭代清理）

| # | 严重度 | 类别 | 位置 | 问题描述 | 建议 | 来源 |
|---|--------|------|------|---------|------|------|
| C-15 | 🟡 P2 | 存储/设计偏离 | `main.js`（无 `setPath`） | 会话数据实际落在 **Roaming** `%APPDATA%\ai-devteam-desktop\Partitions\*`（实测 6 个分区），与设计 §2.1 的 `%LOCALAPPDATA%\ai-devteam\accounts\<id>\` 不符；企业域环境会被漫游同步 | 启动时 `app.setPath('userData', ...)` 指向 `%LOCALAPPDATA%\ai-devteam\data` 并处理旧目录迁移；ACL 收紧 | SEC-10 · PRD-10 |
| C-16 | 🟡 P2 | 健壮性 | `tabs.js`（debugger / probe）、`main.js` | `/type` 无后置回读断言；`/key` 对字母不产生输入（code 死变量）；`webContents.debugger` 只 attach 不 detach（泄漏/500）；`probe()` 等 `did-stop-loading` 无超时无销毁保护（可永久挂起 HTTP 请求）；`/type`/`/enter` 无超时 | 输入后回读 DOM 确认；按 key 映射 keyCode/char；用后 `detach`；probe 加 timeout + `isDestroyed()` 保护；错误映射 409/500 明确化 | QA-05/25 · INV-07/08/09 |
| C-17 | 🟡 P2 | 控制 API 契约 | `main.js`（路由分支） | 契约不全：无 `GET /accounts`、无错误码规范、无超时/幂等约定；`DELETE`/`activate` 对不存在标签恒回 200 `ok:true`；未知标签 500 而非 404；无 Origin/Host/Content-Type 校验（与设计 §2.2 承诺不符）；请求体用字符串 `+=` 拼 Buffer（UTF-8 多字节可切坏）且无大小上限；异常消息原样外泄 | 统一 `{code,message}` 错误体与 400/404/409 语义；补 `/accounts`；校验 Origin/Host/Content-Type 与 body 大小上限；用 Buffer 数组拼接 | PRD-09 · QA-07/28 · SEC-13 · INV-15/16 |
| C-18 | 🟡 P2 | 架构边界 | `tabs.js`（probe）、`platforms.js`、`batch0/platforms.yaml`、`probe_all.py`、`launch_profile.py` | 五态探针（业务语义）内嵌在桌面壳，违背设计 §2.3；平台/选择器定义在四处各一份（`platforms.js` / `platforms.yaml` / `probe_all.SELECTORS` / `launch_profile.py`），且**两个 yaml 无任何代码读取**（仅 schema 与 anchors 被引用） | 探针判据移回 Python 侧（`adapter_states.py`）并读单一平台定义源；yaml 要么接入要么删掉 | PRD-07 · QA-16 · INV-23 |
| C-19 | 🟡 P2 | 范围/产品决策 | `platforms.js`（16 平台） | 15 家平台一次铺开、13 家零实测（只 3 家有 evidence）；`muse` 平台 URL（muse.ai，"Muse (Meta)"）存疑需用户确认；这相当于把上一轮已否掉的「网页路径信仰」以产品化形式请回 | 先收敛到 3 家已验证平台 + 自定义 URL，其余标 `enabled:false` 占位；`muse` 待用户给准确地址后再启用；与 C-10 合并为同一张「导航白名单与内网拒绝」工单 | PRD-08 · SEC-08/23 |
| C-20 | 🟡 P2 | 可观测性 | `tabs.js` / `main.js`（事件监听） | 生命周期事件缺失：加载失败、渲染进程崩溃、无响应、证书错误全部静默；导航被拦/加载失败对用户与编排器都不可见 | 监听 `did-fail-load`/`render-process-gone`/`unresponsive`/`certificate-error` 并暴露给控制 API 与 UI 状态 | PRD-12 · QA-08 |
| C-21 | 🟡 P2 | 证据/仓库卫生 | `batch0/tmp/*`、`.gitignore`、`batch0/evidence` | `batch0/tmp/login-status.json` 与 `close-login.flag` 被 git 跟踪（含本机路径/用户名）；`__pycache__` 未 ignore（跑一次脚本就出现未跟踪文件，直接打红 TC-B0-97 的 status 断言）；证据采集含账号侧敏感数据（邮箱/会话内容）无脱敏、无哈希绑定；`probe_all.py` 过度采集身份信息；`launch_profile.py` 用 `assert` 做安全断言（`-O` 失效） | 清理 git 跟踪的 tmp 产物 + 加 `.gitignore`；证据脱敏 + sha256；`assert` 改显式 `if not ...: raise` | SEC-15/19 · QA-17/27 · PRD-16 |
| C-22 | 🟡 P2 | 前端/UX | `renderer.js`、`newtab.js` | `broadcast()` 不带 `activeId`，renderer 用 `state.activeId`（启动为 null 且永不更新）→ 标签栏 active 高亮永不生效（每 tab 已有 `t.active`，一行可修）；新建弹窗错误直出 Electron 英文原文、正则不解释、静默 lowercase；标签栏不显示页面标题/loading/失败态 | broadcast 带 `activeId` 或改用 `t.active`；前端先校验并给中文提示，按错误码映射文案；补标题/loading 态 | INV-05 · QA-24 · PRD-13/21 |
| C-23 | 🟡 P2 | 依赖/文档一致性 | `desktop/README.md`、`batch0/README.md`、schema | 文档与代码漂移：README 称 `/navigate` 受白名单约束（实际没有）、4 个新端点没写进去；缺 `requirements.lock.txt`、README 未写 `pip install jsonschema`；schema 自称 1.0 而 README/G0-4 称 v1.1 冻结，`b0-freeze-manifest.json` 不存在；`validate_verdict.py` 硬编码 `4/17` 且未知前缀反例自动通过；BOM verdict 返回 `NOT_JSON` | 修 README/版本口径一致；补 requirements.lock；validate_verdict 动态计数、未知前缀计失败、读文件用 `utf-8-sig` | PRD-15/23/25 · QA-18/19/26 · INV-20/22 |
| C-24 | 🟡 P2 | 其他代码缺陷 | `main.js`、`tabs.js`、`validate_verdict.py` | 调查员列出的剩余小缺陷：`app.whenReady().then(async…)` 无 `.catch()`（启动异常静默悬挂）；`describe()` 未判 `isDestroyed()`（主窗关后 API 竞态）；`tabs.close()` 空 catch 吞异常；`tab-<4B hex>` 32 位 id 可碰撞；创建标签即 3 次广播；`recompute` 两处实现重复（已并 C-11） | 逐条按 INV-18~22 修复；加顶层 reject 处理与 `isDestroyed()` 检查 | INV-18/19/21 · QA-26/29 |

---

## 3. 需要用户裁决 / 确认的事项

| # | 问题 | 影响 | 建议 |
|---|------|------|------|
| D-1 | 已登录的 4 个账号（`pdszxh` / `hyil5078` / `5205` / `1835205`）是否为 **B0-N08 要求的专用测试账号**？ | 若是主力账号，相关轮次按 B0-N08 作废；账号命名规范还须在下一轮采集前定死（改 accountId = 换 partition = 要重登，QA-38） | 请确认；建议注册表加 `account_type: test\|main` 字段强制标记；并定死账号命名规范 |
| D-2 | `muse` 平台到底是哪个产品、准确 URL？ | 当前 `muse.ai`（标 Muse (Meta)）未核实 | 给准确地址前建议 `enabled:false` |
| D-3 | ADR-009 的 D-1/D-2/D-3 是否已签字（charter §13.4 与设计文档头部仍标「待确认」，但代码已按 Electron+Python+砍 Web 落地） | 文档与事实不一致 | 签字确认并把 ADR-009 状态改为「已采纳」 |
| D-4 | 同一账号在两份 partition 同时登录会不会互踢（S0-19 / B0-06 A10 / R0-10）本轮无人测；设计 §2.1 自己也写「仍需实测」 | 决定「一个账号能不能开两个标签」 | 排下一轮实测（豆包已双账号可做） |
| D-5 | 存储落 `%LOCALAPPDATA%`（按设计）还是 `%APPDATA%`（现状） | 「登录态不出本机」的具体体现，企业域会漫游 | 按设计改 `%LOCALAPPDATA%`（见 C-15） |
| D-6 | B0-03~05 能力缺口：**补齐**（补附件/HAR/click-fill/wait/net）还是 **按桌面壳现实改 B0 判据**（纯文本通道、JSON 请求日志降级 P2）？ | 决定 B0 计划能否执行 | 二选一，不许维持现状；无论选哪个都需 QA 出 B0-PLAN v1.3 |
| D-7 | 平台列表是否收回到 3 家已验证平台（其余 `enabled:false`）？ | 范围控制 / 上一轮 C3 value-first 的一致性 | 建议收敛（C-19） |

---

## ✅ 行动清单（11 条）

> **工单合并建议**（安全官）：导航入口收口 = C-01；白名单与内网拒绝 = C-10 + C-19；控制面硬约束 = C-04/C-05/C-06/C-17；隔离与注册表 = C-02/C-07/C-08/C-15；证据与红线机制 = C-12/C-21 + 负向用例。避免同一个洞修两遍。

| # | 行动 | 负责方 | 紧急度 | 对应发现 |
|---|------|--------|--------|---------|
| 1 | 收敛导航白名单到 `TabManager.navigate` 唯一入口（create + /navigate 过 `hostAllowed`），补 `will-redirect`/`will-frame-navigate`/`did-start-navigation`，smoke 补负向（站外/file:///302）+ mutation | Muse | **P0** | C-01 |
| 2 | 修 `accounts.ensure` 校验 fail-open（类型/正则/空值）与跨平台重名冲突（`net.isIP` 拒字面量、partition 键或校验），补 Node 单测；采集前定死命名规范 | Muse | **P0** | C-02 |
| 3 | 重写五态探针判据（`AUTH_OK` 双条件、`NETWORK_ERROR` 可达到、`IDENTITY_MISMATCH`），并用真实登出态各测一次；修 `/type` 回读 | Muse + QA 复核 | **P0** | C-03 |
| 4 | 清掉证据目录里的 control.json；token 落盘 ACL 收紧 + 退出删除；`/eval` 加审计日志 | Muse | P1 | C-04 |
| 5 | `/screenshot` 改基准目录只收 name；补 `will-download` 与 permission handler 默认 deny | Muse | P1 | C-05·C-06 |
| 6 | 加单实例锁；注册表原子写 + 失败不静默清空；control.json 生命周期；`--smoke` 用独立 userData；补负向对照用例（白名单/file:// /302/无 token）与「关保护变红」mutation；负面用例集扩 16 条 | Muse + QA | **P0** | C-07·C-08 |
| 7 | `evidence_manifest --verify` 把 `ADDED` 计入失败；README 校验顺序修正；清理 git 跟踪的 tmp 产物 + `__pycache__` ignore | Muse | P1 | C-12·C-21 |
| 8 | 门禁 `recompute` 单源化 + 枚举/大小写归一化 + `INCOMPLETE_REVIEW_ROUND` + 两条必做单测 + mutation | Muse + QA 复核 | P1 | C-11 |
| 9 | 裁决 D-6 后：**B0-PLAN v1.3 与第 1 批探针重写并行启动**（判据按桌面壳现实改写、新增 6 条安全负面用例使负面用例集 10→16 条、逐条要求 §4.17 关保护变红对照、覆盖 control.json 交接与 A1/A8-HAR/A14-截断）；同时补齐 B0-03~05 能力（/click /fill /upload /wait /net + /type 回读）**或**改判据；v1.3 前 desktop-shell 证据一律标 exploratory、不计入 G0-2/G0-3 | 用户裁决 → QA → Muse | P1 | C-09·C-14 |
| 10 | 收敛平台列表（3 家 + 自定义，其余 enabled:false）；AUTH_HOSTS 下沉、hosts 去 UGC 域；账号注册表存 url + 账号管理 + 会话恢复；`net.isIP` 拒 IP 字面量 | Muse | P1 | C-10·C-13·C-19 |
| 11 | 清理 P2（C-15~C-24）：userData 落 LOCALAPPDATA、控制 API 契约、探针迁移、生命周期事件、文档一致性、剩余小缺陷 | Muse | P2 | C-15~C-24 |

---

## ⚠️ 待完善 / 已知局限

- **4 位成员均未启动 Electron 实例**：审的是静态代码 + 确定性脚本实跑（gate 16/16+5/5、validate 4/4+17/17、make_fixtures 重放 24 文件 sha256 全等）+ Node 复现（`ensure(undefined)`、`ID_RE`、`hostAllowed` 边界 24+10 例、`--verify` ADDED、BOM）。标注「未运行验证」的运行时结论需修复后实测确认。
- **真实登录态负样本未采集**：现有证据只有 `AUTH_OK`（4 个账号），`AUTH_EXPIRED`/`CHALLENGE`/`UI_CHANGED`/`NETWORK_ERROR` 均无实测样本（QA-01 的假绿灯是静态推断 + 现有样本支持，需登出态实测闭合）。**三平台 `AUTH_OK` 证据（`RUN-20261230-174405`）在探针修好前强度不足，不能作为 B0-03 A2/A3 定论**；同站双账号的 cookie 哈希隔离证据（`doubao-isolation-check.json`，`same_identity:false`）不受探针判据影响，结论仍成立。
- **M-13 账号性质未核**：4 个已登录账号是否专用测试账号待用户确认（D-1）；若为主力账号，相关轮次按 B0-N08 作废。
- **两个 yaml 配置文件无代码读取**（`platforms.yaml` / `config.yaml`），当前实际生效配置在 `platforms.js` / `main.js` 常量里 —— 这是本轮审核的发现之一（C-18），也意味着本轮未测试 yaml→代码 的驱动路径。
- **证据口径**：B0-PLAN v1.3 出台前，`batch0/evidence/desktop-shell/**` 一律视为 exploratory，**不计入 G0-2/G0-3**（产品、QA、安全三方一致口径）。
- **数据泄漏提示**：`batch0/evidence/.../control.json` 含活动 token（未进 git、在 `.gitignore` 覆盖范围内，但在证据目录中且不在冻结清单内）——建议立即清除；`batch0/tmp/login-status.json` 含本机路径且被 git 跟踪（SEC-19）。
- 报告不粘贴 token/cookie 原值；证据文件引用仅记字段名与长度。
- 本轮审核对象是**代码与既有证据**，不含对 GitHub Actions/CI 的审核（当前无 CI）。

---

## 📚 成员产出索引

| 成员 | 报告 | 行数 | 发现数 |
|------|------|------|--------|
| gstack-security-officer（安全官） | `deliverables/gstack/_raw/code-review-security-2026-12-31.md` | 556 | 22（P0×1 / P1×4 / P2×11 / 🟢×6）+ §7 与产品交叉核对 + §8 与 QA 交叉核对 |
| gstack-product-reviewer（产品评审员） | `deliverables/gstack/_raw/code-review-product-2026-12-31.md` | 369 | 25（P0×1 / P1×9 / P2×9 / 🟢×6）+ 设计-实现对照 26 项 + Q1~Q7 + §8 与安全官交叉核对 + §9 与 QA 交叉核对 |
| gstack-qa-lead（QA 与发布负责人） | `deliverables/gstack/_raw/code-review-qa-2026-12-31.md` | 490 | 38（P0×2 / P1×14 / P2×18 / P3×4，含附录 B 跨评审 QA-30~38）+ G0 预估 + 修复批次 + 负面用例集 10→16 条建议 |
| gstack-investigator（调查员） | `deliverables/gstack/_raw/code-review-investigator-2026-12-31.md` | 382 | 27（P0×2 / P1×2 / P2×12 / P3×11）+ Q-1~Q-19 |

**交叉核对**：安全官 ↔ 产品评审 10 条安全项 **9 条同源、无冲突**，两条精度修正（私网 IP 靠默认拒绝挡住、`tabs:create` 桥可用但字段截断）已并入；安全官补测追加 **SEC-23**（custom 的 `extraHosts` 放行 IP 字面量）。QA 复核两份后追加 QA-30~38 并更正两处事实口径（`control.json` 属 ADDED 非冻结清单；smoke 分区残留 6 vs 注册表 4）。产品 §9 认可 `QA-30 = P0` 定级并以 QA 口径为准。**三方口径已一致，无待解矛盾。**

---

> 本报告由软件工坊 AI 协作生成，关键决策请由工程负责人复核。
