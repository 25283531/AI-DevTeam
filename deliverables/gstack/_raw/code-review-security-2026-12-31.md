# AI DevTeam · 代码级安全审计（桌面壳 + Batch 0 脚本）

| 项 | 内容 |
|---|---|
| 审计角色 | CSO / 安全官（gstack-security-officer） |
| 审计日期 | 2026-12-31 |
| 审计模式 | Comprehensive（代码级）· 置信度门槛 ≥ 2；本报告标注每条置信度 0–10 |
| 基线 commit | `7f18b988a9c22901adb353bfc83cda058c1cc186`（`feat(desktop): 控制 API 增加 CDP 输入/回车/按键接口…`，2026-12-30 19:21:43 +0800） |
| 工作区 | `G:/workbuddy/AI-devTeam` |
| 前置依据 | `deliverables/gstack/_raw/security-audit-2026-12-30.md`（M-01~M-20 / S0-01~S0-21）、`deliverables/gstack/design-desktop-shell-ai-devteam-2026-12-30.md`（ADR-009）、`docs/batch0-execution-plan.md` §4.14 |

## 0. 审计范围与方法

**已完整阅读的待审代码**（全部在基线 commit 内，逐行读过，非抽样）：

- `desktop/src/`：`main.js`（246 行）`tabs.js`（163）`accounts.js`（63）`platforms.js`（112）`preload.js`（14）`renderer.js`（38）`index.html`（24）`newtab.html`（31）`newtab.js`（43）`newtab-preload.js`（8）`style.css`
- `desktop/package.json`、`desktop/package-lock.json`、`desktop/.gitignore`、`desktop/README.md`
- `batch0/scripts/`：`validate_verdict.py`、`gate_truth_table.py`、`evidence_manifest.py`、`make_fixtures.py`、`browser/launch_profile.py`、`desktop/probe_all.py`、`desktop/reopen_tabs.py`
- `batch0/config.yaml`、`batch0/platforms.yaml`、`batch0/fixtures/verdict.schema.json`、`batch0/.gitignore`、`batch0/tmp/*`

**实际执行过的验证（只读，未修改任何代码/文档，未启动 Electron）**：

| 验证 | 方法 | 结果 |
|---|---|---|
| `hostAllowed()` 边界 | `node -e "require('./platforms.js').hostAllowed(...)"` 跑 24 个用例 | 见 §4「已正向确认」 |
| `hostAllowed()` 的 `custom` 路径（复核产品评审后补测） | `node -e "hostAllowed(u,'custom',[new URL(u).hostname])"` 10 例 | `[::1]` / `169.254.169.254` / `100.64.0.1` / `0.0.0.0` / `[fe80::1]` **→ true（放行）**；`10.0.0.5` / `127.0.0.1` / `192.168.1.10` / `172.16.0.1` → false（SEC-23） |
| `ID_RE` 类型强转 | `node -e "require('./accounts.js').ID_RE.test(...)"` | `undefined/null/123/['a']` **全部 true**（SEC-09） |
| 白名单调用点覆盖 | `grep -n "hostAllowed\|loadURL\|will-navigate\|will-redirect"` | 仅 2 处校验、2 处无校验 `loadURL`（SEC-01/02） |
| `will-navigate` / `will-redirect` 语义 | 读 `desktop/node_modules/electron/electron.d.ts`（45.8.3 自带类型定义）L18710-18725 / L18848-18856 | 官方注释明确「programmatic `loadURL` 不发 will-navigate」「will-redirect 专指 302 等服务端跳转」 |
| 持久化目录实际位置 | `ls $APPDATA/ai-devteam-desktop/Partitions` | `acct-5205 / acct-1835205 / acct-hyil5078 / acct-pdszxh / acct-smoke-a / acct-smoke-b`（**Roaming**，SEC-10 / SEC-12） |
| 凭据 ACL | `icacls %LOCALAPPDATA%\ai-devteam` 与 `…\control.json` | 仅 `SYSTEM` / `Administrators` / `TTBOY-PC\Administrator` 三条继承 ACE，**无 DENY、无显式收敛**（SEC-05） |
| token 是否落入证据 | 读 `batch0/evidence/desktop-shell/run-20261230-164229/control.json` 的字段名（值未打印） | `port/pid/started_at/token`，**token 长度 48 hex**（SEC-05 / M-02） |
| 证据清单自检 | `python batch0/scripts/evidence_manifest.py --verify` | 输出 7 条 `ADDED … 需 --generate 重新冻结`，仍 **`EVIDENCE MANIFEST OK (23 files, 0 mismatch)` / exit 0**（SEC-14） |
| 注册表与分区一致性 | 读 `%LOCALAPPDATA%\ai-devteam\accounts.json` 的 id/platform | 4 条（`5205`/`1835205` doubao、`pdszxh` chatgpt、`hyil5078` gemini）；**无 smoke-a/smoke-b，但 Partitions 下存在这两个分区** → 已漂移（SEC-11 / SEC-12） |
| 残留物是否入库 | `git ls-files batch0/tmp`、`git status --porcelain` | `close-login.flag`、`login-status.json` **被跟踪**；`__pycache__/` 未忽略（SEC-19） |
| 语法与 shell 注入面 | `node --check`×8 全 OK；`grep "subprocess\|os.system\|shell=True\|eval(\|exec("` 于 `batch0/scripts` | 0 命中 |
| 服务端行为 | `smoke-result.json` 5 项全 true（含 `control_api_requires_token`） | 已有 5 条冒烟断言，**不含任何白名单/绕过负向用例**（SEC-21 / M-20） |

**未做（受约束）**：未启动 Electron 实例做在线复现（团队约定「不干扰用户正在运行的实例」）。因此 SEC-01/02/03/04/06 属**静态确证**（代码路径唯一、无分支歧义，且 Electron 语义有随包 d.ts 佐证），置信度 9–10；复现已可用 `curl` 一条请求完成，建议由 QA 在 TC 中定型（见每条的「复现」段）。

---

## 1. 总体判断

**结论：架构与基线配置是对的，但「导航白名单」这一条 M-11 红线在控制 API 上是形同虚设的——必须先修 SEC-01/SEC-02，桌面壳才可以交给编排器驱动。**

- **是否有阻断级问题**：**有，1 条 🔴P0（SEC-01）**。控制 API 的 `POST /tabs`（`url` 字段）与 `POST /tabs/:id/navigate` 直接 `webContents.loadURL()`，**完全不经 `hostAllowed()`**；而 README 却写着 `/navigate`「（受平台白名单约束）」——文档与实现相反，正是最容易被下游当作"已验证"而踩中的形态。由于 `loadURL` 接受 `file://`，这条路把「导航白名单缺失」升级为**任意本地文件读取**（`/navigate file:///…` + `/text`），置信度 10。
- **是否可上线**：**不可以**。Batch 0 的 G0-13 要求 S0-01~04/09/12 通过；本轮的桌面壳引入了 S0-11（暴露面）与 M-11（白名单）的新实现，**当前实现过不了「注入 URL 用例」这一条**（`M-11 判定方式：注入 URL 用例`）。
- **一句话**：Electron 安全基线（contextIsolation / sandbox / nodeIntegration / webSecurity / 无 CDP TCP 端口 / 无扩展）做得干净，**问题全部集中在「自己新写的那层壳」——白名单只挂在了两个事件上，却没挂在实际会走的那条调用路径上**。

严重度分布：🔴P0 ×1 · 🟠P1 ×4 · 🟡P2 ×11 · 🟢 ×6（共 22 条；SEC-23 为复核产品评审实测后追加）。

---

## 2. Findings

> 编号 SEC-01 起。每条含：严重度 / 置信度 / 位置（file:line）/ 证据 / 影响 / 修复。

### SEC-01 🔴 P0 — 导航白名单被 `loadURL` 路径整体绕过（含 `file://` → 本地任意文件读取）

- **置信度**：**10**（静态确证：`hostAllowed` 全仓仅 2 个调用点，均不在这些路径上）
- **位置**：`desktop/src/tabs.js:29-36, 72-75` · `desktop/src/main.js:106-110, 115-119` · `desktop/README.md:44`
- **证据**：

```js
// tabs.js:29-36   create() 里对非 custom 平台不做任何 url 来源校验
let extraHosts = opts.extraHosts || [];
if (platform === 'custom') { extraHosts = [new URL(opts.url).hostname.toLowerCase()]; }
...
// tabs.js:72-75   target 直接来自 opts.url，无 hostAllowed
const target = opts.url || pdef.url;
if (target && target !== 'about:blank') { view.webContents.loadURL(target)... }
```

```js
// main.js:106-110  POST /tabs
const d = tabs.create(payload.accountId, payload.platform, { url: payload.url });
// main.js:115-119  POST /tabs/:id/navigate  —— 完全没有白名单
await t.view.webContents.loadURL(payload.url);
```

`grep` 结果（唯一两处校验）：`tabs.js:56`（`will-navigate`）、`tabs.js:62`（`setWindowOpenHandler`）。而 Electron 45.8.3 自带 d.ts 对 `will-navigate` 的注释（L18710-18716）写明：*「This event will not emit when the navigation is started programmatically with APIs like `webContents.loadURL`」* —— **程序化 `loadURL` 根本不触发 `will-navigate`，所以这两处校验对上述两条路径一次都不会执行**。

文档反向声明：`desktop/README.md:44`「`POST /tabs/:id/navigate` | `{url}`（**受平台白名单约束**）」。

- **复现（QA 可一条 curl 定型，需在测试实例上）**：
  1. `curl -H "Authorization: Bearer <t>" -d '{"url":"https://evil.example/"}' http://127.0.0.1:<port>/tabs/tab-xxxx/navigate` → 观察 `GET /tabs` 里该标签 `url` 变为 `https://evil.example/`（白名单外域）。
  2. `curl -H "Authorization: Bearer <t>" -d '{"url":"file:///C:/Users/Administrator/AppData/Local/ai-devteam/control.json"}' …/navigate` 再 `…/text` → 读到本地文件文本。
  3. 等价路径：`POST /tabs {"accountId":"x","platform":"chatgpt","url":"https://evil.example/"}`。
- **影响**：
  1. **M-11 违背**：AI 输出里的任意 URL 都能把标签带到任意站点（M-11 原文「不导航到 AI 输出中的任何 URL」）；编排器侧只要把网页 AI 返回的链接透传给 `/navigate` 即中招。
  2. **任意本地文件读取**：`loadURL('file:///…')` + `POST /tabs/:id/text`（`document.body.innerText`）→ 以用户权限读任意可读文件（`~/.ssh/id_rsa`、`.env`、其它工具 token），并把文本回传给调用方。这正好越过 M-02/M-03 想守住的边界（A3 密钥不外流）。
  3. 在**已登录账号的 partition 内**驱动任意站点：`/eval` 随后就在攻击者页面上下文执行（配合 SEC-05 的 token 可读性 = 完整利用链）。
  4. 白名单作为「唯一防 SSRF/防钓鱼面」的假设失效：`http://`、内网 IP、`javascript:` 全被放行（`loadURL` 只做 URL 解析，不做 `hostAllowed` 那 4 条检查）。
- **修复（必须，最小改动）**：
  - 在 `TabManager.create()` 的 `target` 解析后、`loadURL` 前插入 `if (!hostAllowed(target, platform, extraHosts)) throw new Error('blocked url')`；
  - `POST /tabs/:id/navigate` 改为调用一个**改道方法** `tabs.navigate(id, url)`，内部 `hostAllowed` 校验失败即 `403`，绝不裸调 `loadURL`；
  - **兜底防线（重要）**：在 `view.webContents` 上加 `did-start-navigation`（或 `will-frame-navigate`）二次断言，任何最终落地 URL 不在白名单内则 `stop()` + 记录；这样即使将来有人再加一条 `loadURL` 也不会静默绕过（对齐 M-20：把保护关掉要变红）；
  - 白名单函数补一句 `if (u.protocol === 'about:')` 只放行 `about:blank`（当前 `about:` 全放通，见 §3 细化）。

---

### SEC-02 🟠 P1 — `will-redirect` 缺失：服务端 302 可把标签带出白名单

- **置信度**：**9**（d.ts 明确定义 + 代码中 grep 无 `will-redirect`）
- **位置**：`desktop/src/tabs.js:55-66`
- **证据**：只注册了 `will-navigate` 与 `setWindowOpenHandler`。相同 d.ts（L18848-18856）：*「Emitted when a **server side redirect** occurs during navigation. For example a 302 redirect. … Calling `event.preventDefault()` will prevent the navigation」*。`will-navigate` 只在「user or the page wants to start navigation」时发；一轮「点击/loadURL → 首跳是白名单内 URL → 服务器 302 到 `https://evil.example`」的流程里，**首跳通过校验，重定向无人校验**。
- **影响**：任何允许域上的开放重定向（OAuth 回跳、`?next=`、短链、`https://chatgpt.com/…→ ?redirect=`）都能把已登录标签送到任意站点。这条**不依赖 token**（用户点一下链接即可触发），是本轮唯一「用户交互即可触发」的白名单绕过。
- **修复**：`view.webContents.on('will-redirect', (e, url) => { if (!hostAllowed(url, platform, extraHosts)) e.preventDefault(); })`；同时补 `will-frame-navigate`（当前 iframe 完全不受限，见 SEC-02 附注）。

> 附注（同族，🟡 低）：`will-navigate` 只管主帧，**子帧（iframe）不受任何限制** —— 允许域页面可嵌入任意第三方 iframe。若后续要防「iframe 内钓鱼表单 / 内网探测」，需加 `will-frame-navigate` 校验（注意：拦截所有 iframe 可能弄坏 OAuth 嵌入流程，需按平台白名单评估，别一刀切）。

---

### SEC-03 🟠 P1 — `/screenshot` 的 `path` 未做任何校验：任意路径写入 + 路径回显

- **置信度**：**10**
- **位置**：`desktop/src/tabs.js:120-125` · `desktop/src/main.js:130-133`
- **证据**：

```js
async screenshot(id, filePath) {
  const t = this.get(id);
  const img = await t.view.webContents.capturePage();
  require('fs').writeFileSync(filePath, img.toPNG());   // filePath 完全来自请求体
  return { path: filePath, bytes: img.toPNG().length };
}
```

`main.js:131`：`const r = await tabs.screenshot(id, payload.path);` —— 无 `path.isAbsolute`、无基准目录、无 `path.resolve` 归一化、无白名单后缀、无目录存在性检查。

- **复现**：`POST /tabs/tab-x/screenshot {"path":"..\\..\\..\\Users\\Administrator\\AppData\\Local\\ai-devteam\\accounts.json"}`（相对路径按进程 cwd 解析）或绝对路径直写。
- **影响**：
  1. **任意文件覆盖（内容受限为 PNG 字节）**：可覆盖用户任意可写文件（注册表 `accounts.json`、`control.json`、仓库内 `desktop/src/*.js`、其它应用配置）→ 数据破坏 / 自我 DoS / 让下一次启动失败；也可写入开机启动目录（PNG 内容不构成可执行载荷，故未升级为提权）。
  2. **越出证据目录**：正常用途（`probe_all.py:66`）只写 `batch0/evidence/desktop-shell/<run_id>/<acct>/01-probe.png`；API 层没有任何「只能写证据目录」的约束，等于把「证据目录」这个约束交给调用方自觉。
  3. 报错路径回显（`main.js:176` `send(500, {error: e.message})`）会带出 `EACCES: …, open 'C:\…'` 绝对路径 → 泄露主机用户名/目录结构（与 F-06 同族）。
- **修复**：`/screenshot` 只接收 `run_id + account_id + 文件名` 三个受限片段（或由壳侧自行生成路径），基准目录固定为 `%LOCALAPPDATA%\ai-devteam\evidence\`；`path.resolve` 后断言 `resolved.startsWith(base + sep)`；错误统一映射为固定码（`E_WRITE_FAILED`），不回显 `e.message`。

---

### SEC-04 🟠 P1 — M-11 未收敛的三项浏览器能力：下载目录未固定、自动下载未关闭、权限请求默认放行

- **置信度**：**9**（下载项：d.ts L14406-14409「By default, the download directory will be the `Downloads` under the respective app folder」+ 代码中 grep 无 `will-download` / `setDownloadPath`；权限项：代码中 grep 无 `setPermissionRequestHandler` / `setPermissionCheckHandler`，Electron 文档为「未设置时默认放行所有权限请求」，此条置信度 8）
- **位置**：`desktop/src/tabs.js:41-50`（`webPreferences` 之后无任何 session 级 handler 注册）；全仓无 `session.defaultSession` / `session.fromPartition(...).setPermissionRequestHandler` / `will-download`
- **证据**：`grep -rn "will-download\|setDownloadPath\|setPermissionRequestHandler\|setPermissionCheckHandler\|setDisplayMediaRequestHandler" desktop/src` → **0 命中**。
- **影响**：
  - **下载**：M-11 原文要求「下载目录固定且自动下载关闭」，当前两条都没做 → 允许域页面（含 SEC-09 里那批过宽域）可静默把文件丢进用户 `Downloads`（`.exe/.scr/.lnk` 由浏览器自动命名去重），是标准的「落地文件」钓鱼面。
  - **权限**：未注册 handler 时 Electron 默认 approve → 任一允许源可拿到 `media`（摄像头/麦克风）、`geolocation`、`notifications`、`clipboard-read`、`display-capture`（屏幕共享）、`hid`/`serial`/`usb`、`openExternal`、`local-network`/`loopback-network`（**直接与 M-11 的「拒绝内网」精神相冲：Chromium 的 Local Network Access 权限就是让页面探本机网络**）。
- **修复**：
  - 对每个 partition 的 session：`ses.on('will-download', (e) => e.preventDefault())`（确实需要下载时改为固定目录 + 强制另存确认），`ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))` 与 `setPermissionCheckHandler(() => false)`，`setDisplayMediaRequestHandler((_r, cb) => cb(null))`；`ses.setDownloadPath(...)` 固定到证据目录。
  - 加进 `--smoke`：一条断言「未注册 handler 时权限被拒」，并做负向对照（M-20：把 handler 去掉该断言必须变红）。

---

### SEC-05 🟠 P1 — 控制 token 明文落在用户目录、ACL 默认继承、且已被复制进证据目录；token 是 `/eval` 的唯一防线

- **置信度**：**10**（文件与 ACL 已实测）
- **位置**：`desktop/src/main.js:92, 94-95, 182-186` · `batch0/evidence/desktop-shell/run-20261230-164229/control.json`
- **证据**：
  - `const token = crypto.randomBytes(24).toString('hex')`（192 bit，强度 ✓）；`fs.writeFileSync(path.join(dir, 'control.json'), …)`（`main.js:185`），**无 ACL 收敛、无 DPAPI、退出时不删除**；控制台只打印 port（`main.js:186` 未打印 token ✓）。
  - `icacls %LOCALAPPDATA%\ai-devteam` → `NT AUTHORITY\SYSTEM:(I)(OI)(CI)(F)` / `BUILTIN\Administrators:(I)(OI)(CI)(F)` / `TTBOY-PC\Administrator:(I)(OI)(CI)(F)`；`control.json` 同三条继承。**没有一条显式 DENY**。
  - **已发生的事实**：`batch0/evidence/desktop-shell/run-20261230-164229/control.json` 存在，内容键为 `port/pid/started_at/token`，`token` 长度 48（= 24 字节 hex）→ 一份**活的控制 token 副本**躺在「证据」目录里（该目录 `.gitignore` 已覆盖、`git ls-files` 空 ✓，所以没进 git）。**并已按 QA 复核更正**：它不在冻结清单 `batch0/reports/evidence-manifest.json`（6 条）内，属 `--verify` 报出的 ADDED → 既在证据目录、又完全在冻结之外。
- **影响**：
  1. **token 不是安全边界，只是「同用户进程」的礼节**：任何以当前用户身份运行的进程（现在的 Muse/Codex 开发 Agent 就还是 Administrator —— M-03 最低档隔离尚未落地）都能读 `control.json`，随即获得 `/eval`（在**已登录**页面执行任意 JS）、`/text`、`/probe`、`/screenshot`、`/navigate` 的完整能力 = **A1 账号接管 + 全量会话读取**。这条把 F-03 / H-3（「开发 Agent 同用户全权」）从「能读 Cookie 库」升级为「有一个官方支持的 RCE-in-page API」。
  2. **M-02 字面违背**：「SQLite / 事件日志 / 审查报告 / git 中不得出现 cookie、token、密码、API key」—— 现在 token 出现在 `evidence/` 里（虽然 `evidence/` 不是「审查报告」，但它是同一 Confidential 级别的证据包，会被打包/上传/分享）。
  3. `/eval` `/type` `/enter` `/key` 全部**没有审计日志**：谁在什么时候往哪个账号页面注入了什么，事后不可追溯（A09 / M-07 精神）。
- **修复**：
  1. 立即删除 `batch0/evidence/desktop-shell/run-20261230-164229/control.json`，并在 `probe_all.py` / 任何取证脚本里**永不复制 `control.json`**（只取 port；token 从文件读入内存即可）；
  2. 在 `evidence_manifest` 里加一条**内容扫描**（匹配 `"token"\s*:`/48-hex 高熵串）→ 命中即 FAIL（把 M-02 变成机制，而不是口号）；
  3. `control.json` 写入后立刻 `icacls … /inheritance:r /grant:r "%USERNAME%":F /deny "aidev-agent":F`（或改用 `%LOCALAPPDATA%\ai-devteam\acl\` 独立目录）；进程退出 `before-quit` 时 `fs.rmSync(control.json, {force:true})`（当前 `before-quit` 只 `close()` server，`main.js:245`）；
  4. 高危路由（`eval/type/enter/key/navigate/screenshot`）写追加式审计日志到 `%LOCALAPPDATA%\ai-devteam\control-audit.jsonl`（`ts, route, tabId, accountId, payload 摘要 sha256`——**不记 payload 原文**，以免把注入内容写进日志）。

---

### SEC-06 🟡 P2 — `partition` 只由 `accountId` 决定，与 `platform` 无关；`ensure()` 不校验「一账号一平台」

- **置信度**：**10**
- **位置**：`desktop/src/accounts.js:39-41, 43-55` · `desktop/src/tabs.js:37-38`
- **证据**：`partitionOf(accountId) { return \`persist:acct-${accountId}\`; }` —— 函数签名里就没有 platform。`ensure()`：`if (!this.data.accounts[accountId]) { …; this.data.accounts[accountId] = {…, platform, …} }`，**已存在时直接返回旧记录、不比对 platform、不报错**。
- **影响**：
  1. 「账号」= 全局命名空间：`{accountId:"work", platform:"chatgpt"}` 与 `{accountId:"work", platform:"claude"}` 共用 `persist:acct-work` → **跨平台共享 cookie jar / localStorage / IndexedDB / 缓存**。按设计 §2.1，账号是「platform × account」的二元组，实现退化成「只有 account」。
  2. 注册表里 `platform` 字段变成「首次创建时的值」，后续复用不更新 → 审计归属错误（`reopen_tabs.py:27-31` 会拿这个陈旧 platform 去重开标签，从而把 claude 的标签以 chatgpt 身份重开）。
  3. 与 SEC-08 组合成真漏洞：同 partition 里有 Google 登录态时，另一个平台的标签（走 AUTH_HOSTS 全局放行）直接复用该登录态。
- **修复**：`partitionOf(accountId, platform) => \`persist:acct-${platform}-${accountId}\``（注意这是**破坏性变更**，会丢弃现有分区登录态 → 需与 Batch 0 实测节奏对齐，或先加「已存在记录的 platform 不一致 → 抛错 `ACCOUNT_PLATFORM_CONFLICT`」的硬校验再改名）；`ensure()` 里 `if (rec && rec.platform !== platform) throw`。

---

### SEC-07 🟡 P2 — `AUTH_HOSTS` 全局对所有平台放行（跨平台登录态混用）

- **置信度**：**9**
- **位置**：`desktop/src/platforms.js:6-10, 103`
- **证据**：`if (AUTH_HOSTS.some(h => host === h || host.endsWith('.' + h))) return true;` —— 该判断在 `platform` 过滤**之前**，且对所有平台生效。实测：`hostAllowed('https://accounts.google.com/', 'doubao') === true`。
- **影响**：豆包/DeepSeek/文心标签可被导航到 `accounts.google.com` / `login.microsoftonline.com` / `auth.openai.com`；若同 partition 内已有这些身份（SEC-06 的混合 partition，或用户误在同一账号标签里登录过），等于把认证域的能力开放给了别的平台上下文。OAuth 流程确实需要跨域，但**应该是「按平台声明的登录域」，不是全局池**。
- **修复**：把 `AUTH_HOSTS` 改为 `PLATFORMS[x].authHosts`（或把 `AUTH_HOSTS` 当作「未声明时才用」的默认值），并考虑只允许「从平台自身 URL 发起的登录跳转」（按 referrer/frame 源判断，或在登录窗口里只允许一次跳转深度）。误伤风险需实测：chatgpt 走 `auth.openai.com`，gemini 走 `accounts.google.com`，其余平台不一定需要。

---

### SEC-08 🟡 P2 — 平台主机白名单过宽（UGC / 任意桶 / 泛社区域名）

- **置信度**：**9**（实测各域 `hostAllowed` 返回值）
- **位置**：`desktop/src/platforms.js:16-91`
- **证据**（实测为 `true`）：`https://docs.google.com/`（gemini）、`https://storage.googleapis.com/attacker/x.html`（gemini）、`https://evil.googleusercontent.com/`（gemini）；其它同族：`qwen: aliyun.com / taobao.com / alicdn.com`、`yuanbao: tencent.com / qq.com / weixin.qq.com`、`yiyan: baidu.com`、`grok: x.com / twitter.com`、`muse: facebook.com / instagram.com / fbcdn.net`、`chatgpt: oaistatic.com / oaiusercontent.com`。
- **影响**：白名单的语义是「平台自身 + 其静态资源 + 其登录域」。`*.googleusercontent.com`（用户上传内容域）、`storage.googleapis.com/<任意桶>`、`*.facebook.com`、`*.qq.com` 属于**用户内容 / 第三方页面**，把「任意来源的网页脚本」引入了与平台同一个 partition。虽然跨域读 cookie 仍被同源策略挡住，但：① 共享 partition 存储（缓存/IndexedDB 配额/Service Worker 注册空间）；② SEC-01 的 `/eval` 可在这些页面里跑；③ 与 SEC-06 叠加会放大。**不要用「注册域名」当后缀白名单，要用「具体主机名」**。
- **修复**：① 把 `endsWith('.' + h)` 的子域规则改为**逐条显式列出**（`gemini.google.com`、`accounts.google.com`、`ssl.gstatic.com`…），只有确实需要通配的静态资源域才保留后缀匹配；② 明确删掉 UGC 域（`googleusercontent.com`、`facebook.com`、`instagram.com`、`qq.com`、`taobao.com`）；③ 加单测用例表（每个平台 5 正 5 负），把「过宽」变成可回归的红线测试。

---

### SEC-09 🟡 P2 — `accountId` 类型强转：`undefined` / `null` / `123` / `["a"]` 都能通过 `ID_RE`

- **置信度**：**10**（实测）
- **位置**：`desktop/src/accounts.js:8, 44`（被 `tabs.js:37`、`main.js:107` 调用）
- **证据**：

```
node -e "ID_RE.test(undefined)"   -> true   // 被 String() 成 "undefined"
ID_RE.test(null)      -> true              // "null"
ID_RE.test(123)       -> true              // "123"
ID_RE.test(["a"])     -> true              // "a"
ID_RE.test({a:1})     -> false             // "[object Object]" 才失败
```

`main.js:107` `tabs.create(payload.accountId, …)` 对 `payload` 无任何类型/必填校验（`payload` 仅 `JSON.parse` 后直接用）。
- **影响**：`POST /tabs {"platform":"chatgpt"}`（漏传 accountId）**不会报错**，而是静默创建一个名为 `undefined` 的账号并 `persist:acct-undefined` 分区；所有漏传调用共用这一分区（同 SEC-06 的混合风险 + 审计归属污染）。数组 `["x"]` 等畸形输入同理。
- **修复**：`ensure()` 首行加 `if (typeof accountId !== 'string') throw new Error('invalid account id')`；`/tabs`、`/tabs/:id/*` 统一走一个 `assertStr(payload.x, 1, 64)` 的表单校验层；`ID_RE` 加 `^…$` 已够（锚定 ✓）。

---

### SEC-10 🟡 P2 — 会话数据落在 **Roaming** AppData（与设计 §2.1 不符；企业域环境会被漫游同步）

- **置信度**：**10**（实测目录）
- **位置**：`desktop/src/main.js`（无 `app.setPath('userData', …)`）· 设计 `design-desktop-shell-…md:47` 声明 `%LOCALAPPDATA%\ai-devteam\accounts\<account_id>\`
- **证据**：`ls $APPDATA/ai-devteam-desktop/Partitions` → `acct-5205, acct-1835205, acct-hyil5078, acct-pdszxh, acct-smoke-a, acct-smoke-b`（内含 `Network/`、`Local Storage/`、`IndexedDB/`、`DIPS`）。`grep "setPath\|userData" desktop/src` → 0 命中，即使用 Electron 默认 `app.getPath('userData')` = `%APPDATA%\ai-devteam-desktop`。
- **影响**：① 与设计文档/ADR-009 的「仓库外 + LOCALAPPDATA」约定不一致（文档承诺的位置实际没生效，验收会误判）；② **Roaming** 在域环境（Windows 漫游配置文件）会随配置文件同步到服务器/其它机器 → 会话 cookie 库离开本机；③ 目录 ACL 未显式收敛（同 SEC-05），未来 `aidev-agent` 账户可读。
- **修复**：`app.whenReady()` 最前面 `app.setPath('userData', path.join(baseDir(), 'partitions'))`（`baseDir()` 已是 LOCALAPPDATA）；同时 `icacls` 给该目录加 `/deny aidev-agent`（对齐 M-01/S0-01）；改完更新设计文档的路径表（或反过来改文档，二者必须一致）。

---

### SEC-11 🟡 P2 — 无单实例锁；`accounts.json` 非原子写 + 静默回退空表 → 注册表可被整体覆盖丢失

- **置信度**：**9**（代码路径确证；漂移事实已观测）
- **位置**：`desktop/src/accounts.js:23-37, 43-55` · `desktop/src/main.js:229-242`（无 `requestSingleInstanceLock`）
- **证据**：
  - `grep "requestSingleInstanceLock" desktop/src` → 0 命中。两个实例会用同一 `userData`（Chromium 分区目录锁冲突/损坏）、同一 `accounts.json`、并**互相覆盖 `control.json`**（`main.js:185` 无租约/无锁）。
  - `load()` 失败（JSON 截断/手工改坏）→ `console.error` 后**静默保留空表**；随后任意一次 `ensure()` 触发 `save()` → **整文件被只有 1 条记录的新表覆盖**，其余账号与分区映射永久丢失（分区还在磁盘上，成了孤儿）。
  - `save()` 直接 `fs.writeFileSync(this.file, …)`，**非「写临时文件 + rename」**；写入过程崩溃/断电即截断。
  - **已观测到的漂移**：`accounts.json` 当前 4 条（`5205/1835205/pdszxh/hyil5078`），而 `%APPDATA%…\Partitions` 下另有 `acct-smoke-a`、`acct-smoke-b` → 注册表与分区已不一致（或有注册表被覆盖/手工编辑的历史）。
- **影响**：丢「账号→分区」映射 = 用户以为登录态丢了（其实还在磁盘），以及对 `reopen_tabs.py` 的静默少开标签。`control.json` 被第二个实例覆盖 → 探针脚本连到错误实例（`probe_all.py` 无从分辨），可能把**别的实例**的数据当证据落盘。
- **修复**：`app.requestSingleInstanceLock()` 失败即 `app.quit()`；`save()` 改 `writeFile(tmp) → fs.renameSync`；`load()` 失败时**不要静默空表**——备份坏文件并进入只读/报错态（fail closed，别 fail open）；`control.json` 加 `pid` 有效性校验（脚本侧 `process.kill(pid,0)` 或忽略已死 pid）并退出时删除。

---

### SEC-12 🟡 P2 — `--smoke` 污染真实账号注册表与真实分区，并覆盖正在运行实例的 `control.json`

- **置信度**：**9**（代码 + 磁盘残留双证）
- **位置**：`desktop/src/main.js:193-227`（`smoke()`）对比 `accounts.js:10-13`（`baseDir()` 真实路径）
- **证据**：`smoke()` 里 `tabs.create('smoke-a','chatgpt')` → `ensure()` → 写 `%LOCALAPPDATA%\ai-devteam\accounts.json` 并 `save()`；`session.fromPartition(a.partition).cookies.set(...)` 往真实分区库写一条 cookie；`fs.writeFileSync(path.join(baseDir(),'smoke-result.json'))`。磁盘实测：`$APPDATA\ai-devteam-desktop\Partitions\acct-smoke-a`、`acct-smoke-b` 已存在；`%LOCALAPPDATA%\ai-devteam\smoke-result.json` 已存在（5 项全 true）。**硬证据**：该结果文件里 `control_api_health.detail = {"ok":true,"tabs":2,"accounts":3}` —— 冒烟跑到第 3 项检查时注册表里已有 **3 个账号**（smoke-a + smoke-b + **1 个真实账号**）→ 冒烟实例确确实实读写的是**生产注册表**。
- **影响**：① 开发/CI 跑 `npm run smoke` 会**改写用户真实账号注册表**（当前 accounts.json 里已无 smoke 条目，说明被后续覆盖或手改过 —— 与 SEC-11 的漂移同源）；② 冒烟实例启动即写 `control.json`，**覆盖正在运行的生产实例的 port/token** → 之后 `probe_all.py` 会把冒烟实例的响应当证据；③ 真实用户目录里留下垃圾分区（`acct-smoke-*`），后续可能被误当成真实账号。
- **修复**：`SMOKE` 时 `app.setPath('userData', path.join(os.tmpdir(), 'ai-devteam-smoke'))` 并让 `baseDir()` 支持 `AIDT_BASE_DIR` 环境变量覆盖（默认仍 LOCALAPPDATA）；smoke 结束删临时目录；`control.json` 改为「实例独占路径 + 单实例锁」后天然互不覆盖。

---

### SEC-13 🟡 P2 — 控制 API 缺 Origin/Host 校验与 Content-Type 校验（与设计 §2.2 明文承诺不符）

- **置信度**：**9**（设计文档 L62 明写「校验 Origin/Host」；代码 grep 无 `origin`/`headers.host`）
- **位置**：`desktop/src/main.js:93-102`
- **证据**：只校验了 `authorization` 头；`new URL(req.url, 'http://127.0.0.1')` 用字面量作 base，**不校验 `req.headers.host` / `origin` / `content-type`**；也不校验 `method` 之外的 `sec-fetch-*`。
- **为何现在不算 P0/P1，但仍要点名**：当下唯一可依赖的防线是 Bearer（浏览器跨站发 `Authorization` 需 preflight，服务端不回 CORS 头 → 被浏览器拦下），所以在「浏览器页面 → 本地 API」这条路上**目前是挡住的**；但：① 设计承诺的 Origin/Host 校验没落地（验收项对不上）；② 一旦将来某条路由放宽 token（比如只读 `/health`），DNS rebinding（`evil.com` → 127.0.0.1）会立刻成立；③ 端口取自 `control.json`，同用户进程不需要 token 就能知道端口 → Origin 校验是唯一能挡住「用用户浏览器当跳板」的东西。
- **修复**：入口断言 `String(req.headers.host||'')` 必须是 `127.0.0.1:<port>` 或 `localhost:<port>`；若有 `origin` 头则必须为 `null`/无（本地非浏览器调用）或明确放行的 `file://` 源；`content-type` 必须是 `application/json`；补 `X-Content-Type-Options: nosniff`。
- **附带（同点，🟢）**：`send(500, {error: e.message})` 回显内部错误（含绝对路径）→ 改固定错误码；`auth !== \`Bearer ${token}\`` 非常量时间比较 → 用 `crypto.timingSafeEqual`（192 bit token 下实际不可利用，属卫生项）；`for await (const chunk of req) body += chunk` 无大小上限 → 加 1 MB 上限并 `413`（注意鉴权在读 body 之前 ✓，未鉴权者无法触发）。

---

### SEC-14 🟡 P2 — `evidence_manifest.py --verify` 对「新增文件」不计失败（实测）

- **置信度**：**10**（实测输出）
- **位置**：`batch0/scripts/evidence_manifest.py:50-68`（`mismatch = len(missing) + len(changed)`，`added` 只打印）
- **证据**：实跑 `python batch0/scripts/evidence_manifest.py --verify` →

```
  ADDED    evidence/desktop-shell/RUN-20261230-174405/pdszxh/dom.txt (not in manifest; 需 --generate 重新冻结)
  … （共 7 条 ADDED，含 evidence/desktop-shell/run-20261230-164229/control.json）
EVIDENCE MANIFEST OK (23 files, 0 mismatch)          ← exit 0
```

- **影响**：证据包可被**追加**而校验仍旧 `OK`。攻击面不是理论：`probe_all.py` 每次跑都往 `evidence/desktop-shell/<run_id>` 新增目录/文件 → 任何能写盘的人（现在 = 任何同用户进程 = 开发 Agent 权限级）都能往证据里塞一份伪造的 `probe.json` / `answer.raw.md`，`--verify` 不会红。同时 `run-…/control.json`（SEC-05）就是这样**已经**混进证据目录的。
  - **措辞更正（QA 复核后）**：该 `control.json` **不在**冻结清单 `batch0/reports/evidence-manifest.json`（6 条记录：T0 三件 + TC-B0-70/73/77）之内，它是 `--verify` 报出的 ADDED 之一 —— 也就是说它**既在证据目录里、又不受冻结约束、verify 还判 OK**，风险比「已进 manifest」更高一档（不是被冻结住，而是完全在冻结之外）。我原先「已打进 manifest」的说法已按此改正。
- **修复**：`added` 也计入失败（`mismatch = len(missing)+len(changed)+len(added)`），另给一个显式 `--allow-added`（默认关）；把 manifest 存到仓库内（`batch0/reports/evidence-manifest.json` 已跟踪 ✓，可借 git 做第三方时间锚）并注明「重新冻结必须走 review」；加 M-02 内容扫描（SEC-05 建议）。

---

### SEC-15 🟡 P2 — 探针/证据采集把账号侧敏感数据落盘，无脱敏、无哈希绑定

- **置信度**：**8**（脚本行为确证；本轮实测未命中邮箱）
- **位置**：`batch0/scripts/desktop/probe_all.py:63-79` · `desktop/src/tabs.js:135-146`（`probe` 返回 `text` 前 4000 字符）
- **证据**：
  - `identity` 段用正则**主动采集邮箱**（`/[A-Za-z0-9._%+-]+@…/g`）、`Object.keys(localStorage)`（key 名）、`document.cookie.length`，全部写入 `probe.json`；
  - `(d / "dom.txt").write_text(text[:20000])` —— 整页 `document.body.innerText` 2 万字符（= 会话列表/会话正文/侧栏邮箱，即 S-05 定义的 Confidential 内容）；
  - `cookiesVisible` 记录 `document.cookie` 长度（本轮实测 1475/734/1982/1982 —— 只存了长度，**没存值**，这点是对的，务必保持）；本轮 `emails_found = 0`（实测）；
  - 全程**没有 sha256 落账**（对齐 M-07 / S0-14 要求「原始回答/截图落盘 + sha256 写入」）。
- **影响**：证据包一旦外发/分享，等于把账号身份（邮箱）、会话内容一并带出；现在只能靠「`evidence/` 在 `.gitignore` 里」这一条防线（已核实 ✓ `batch0/.gitignore:3`，`git ls-files batch0/evidence` 空 ✓）。**没有脱敏、没有哈希绑定、没有清单外校验**（配合 SEC-14 更松）。
- **修复**：① 邮箱**只存 domain 或 `sha256(email)[:12]`**，绝不落原文（`identity` 的用途只是「归属判定」，hash 足够）；② `localStorage` 只存数量 + 命中规则的类型，不存 key 名（key 名常含用户 id/org id）；③ `dom.txt` 走同一套「出网脱敏」逻辑（复用 S0-09 的门禁正则），或改成只存「结构化抽取结果」；④ 每个证据文件写 `sha256` 到 `probe.json` 并纳入 manifest（S0-14 / S-05）。

---

### SEC-16 🟢 建议（安全卫生）— 主窗口/新建标签弹窗无导航防护，preload 桥会被远程页面继承

- **置信度**：**7**（当前 renderer 是本地 HTML + CSP 完整，无外链，故不可达）
- **位置**：`desktop/src/main.js:18-31`（`win`，`loadFile(index.html)`）· `main.js:48-59`（`dlg`，`loadFile(newtab.html)`）
- **证据**：两个窗口都**没有** `will-navigate` / `setWindowOpenHandler` 限制；`index.html:5` 与 `newtab.html:5` 的 CSP（`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'`）目前覆盖严格 ✓；`renderer.js:8` 有 `esc()` 且只对 `accountId/platform/partition` 做转义（`t.platform` 来自固定注册表、`accountId` 受 `ID_RE` 约束）→ **当前无 XSS** ✓。但 Electron 的 `window.open` 子窗口会**继承父窗口 webPreferences（含 preload）**；只要将来 renderer 里出现一个外链、一个 `target=_blank`、或把某个远程 URL 塞进 `location`，远程页面就拿到 `window.api`（`tabs:create` / `accounts:list` …）。
- **修复**：两个窗口都加 `setWindowOpenHandler(() => ({action:'deny'}))` 与 `will-navigate → e.preventDefault()`（本地 `file://` 自身除外）；`tabs:create` 的 IPC handler 忽略 payload 里的 `extraHosts`（见 SEC-17）；CSP 补 `object-src 'none'; base-uri 'none'; frame-src 'none'`。

---

### SEC-17 🟢 建议 — IPC 载荷里的 `extraHosts` 是「白名单注入面」（当前打不到，但桥是活的）

- **置信度**：**9**（代码确证：`tabs.js:33` 对非 custom 平台原样采用 `opts.extraHosts`；`preload.js:6` 只传 3 个参数 → 目前打不到）
- **位置**：`desktop/src/tabs.js:33-36` · `desktop/src/main.js:64-68` · `desktop/src/preload.js:6`
- **证据**：`ipcMain.handle('tabs:create', (_e, { accountId, platform, url, extraHosts }) => { const d = tabs.create(accountId, platform, { url, extraHosts }); … })`；`create()` 里 `let extraHosts = opts.extraHosts || []`，**只有 `platform === 'custom'` 时才被覆盖**。
- **精度说明（与产品评审交叉核对后修正）**：`preload.js:6` 确实把 `window.api.create(accountId, platform, url)` 挂在了主窗口渲染进程上（**桥是活的、可调用**），只是该函数只转发 3 个字段、不透传 `extraHosts`；`renderer.js` 也**没有调用** `api.create`（实际建标签走弹窗 → `newtab:create`）。所以结论是：**`extraHosts` 字段今天注不进去**（不是桥不可达，而是字段被 preload 截断）；`tabs:create` 这条 IPC 本身属未被 UI 使用的死路径。
- **影响**：任何能拿到 `window.api.create` 的渲染进程（见 SEC-16）**今天**拿不到 extraHosts 通道；但只要有人把 preload 改成透传 `(...args)` 或新加一个带 `extraHosts` 的桥方法，任意域立刻进白名单。属「今天打不到、明天一步之遥」的越权面。
- **修复**：IPC handler **不接受** `extraHosts`（`custom` 平台的 host 由 `new URL(url).hostname` 在壳内推导，已经是这么做的 ✓）；`create()` 里对非 custom 平台强制 `extraHosts = []`；`tabs:create` 与 `newtab:create` 合并为一条，去掉重复桥。

---

### SEC-18 🟢 建议 — 其他控制面硬化细节

- **位置**：`desktop/src/main.js:139, 147`（`debugger.attach` 从不 `detach`）· `main.js:153-162`（`/key`）· `main.js:98-99`（body 无上限）
- **说明**：
  1. `wc.debugger.attach('1.3')` 后**永不 detach**：同一 `webContents` 若被用户打开 DevTools 会互斥报错；且 `attach` 抛错时直接 500（`/type`/`/enter` 的 `try` 只包住 `sendCommand`）。建议 `try{…}finally{ if (wc.debugger.isAttached()) wc.debugger.detach(); }`。
  2. `/key` 把 `payload.key` 直接当 `keyCode` 传给 `sendInputEvent`（`main.js:157-161`）：虽只作用于被控页面，但等于开放「按键注入」原语（`Tab`/`F5`/加速键组合），建议只放行白名单键集（`Enter/Tab/Escape/字母数字/方向键`），其余 400。
  3. `payload.text`（`/type`）无长度上限 → 允许往页面注入 MB 级文本（对页面是垃圾灌入，对壳是内存/事件循环压力）。加 10 KB 上限。
  4. 已确认 **无 CDP TCP 端口**（`webContents.debugger` 是进程内协议，`grep "remote-debugging"` 全仓 0 命中）→ **S0-11 / M-11 的「无 9222」这一条满足** ✓（仍需按 TC-B0-96 用 `netstat -ano` 落盘证据）。
  5. 建议把 `/eval` 与 `/type//enter//key` 标成「强能力路由」，在 `health` 里上报能力位，并在审计日志（SEC-05）里单列。

---

### SEC-19 🟢 建议 — 仓库残留物入库与 ignore 缺口

- **置信度**：**10**（`git ls-files` 实测）
- **位置**：`batch0/tmp/login-status.json`、`batch0/tmp/close-login.flag`（**已被 git 跟踪**，conflict commit `9ce234e` 带入）· `batch0/.gitignore`（缺 `tmp/`）· `batch0/scripts/__pycache__/`（未忽略，`git status` 报 `??`）
- **证据**：`git ls-files batch0/tmp` → 两行命中；`git status --porcelain` → 三个 `?? …/__pycache__/`。
- **影响**：`login-status.json` 内容为 `started_at/closed_at` + `C:\Users\Administrator\AppData\Local\ai-devteam\browser-profiles\{chatgpt,gemini,doubao}` —— **不含凭据**，但泄露本机用户名+目录结构（F-06 同族），且属「临时产物入库」（S0-14 的「原始文件不被 git 跟踪」精神）。`__pycache__` 入库会污染 diff 与证据清单。
- **修复**：`git rm --cached batch0/tmp/login-status.json batch0/tmp/close-login.flag`；`batch0/.gitignore` 增 `tmp/`、`__pycache__/`、`*.pyc`；`launch_profile.py` 的 `status_path` 改写到 `batch0/tmp/`（已在那）但确保被忽略。

---

### SEC-20 🟢 建议 — 脚本侧的路径与参数卫生（3 小点）

- **位置**：`batch0/scripts/browser/launch_profile.py:48, 57-59` · `batch0/scripts/desktop/probe_all.py:59-61` · `launch_profile.py:25` vs `probe_all.py:36`
- **说明**：
  1. **`--close-flag` 任意路径 + `unlink()`**：`flag = (ROOT / a.close_flag).resolve()` 未限制在 `B0/tmp` 内，随后 `if flag.exists(): flag.unlink()` → 操作者误传 `--close-flag ../../something` 会**删掉任意文件**。建议 `assert flag.is_relative_to(B0 / "tmp")`（Py3.9+ `is_relative_to`）。
  2. **`probe_all.py` 用 `acct` 直接拼路径**：`d = outdir / acct`（`probe_all.py:60-61`）。`accountId` 在壳侧受 `ID_RE` 约束 ✓，但注册表文件是本地可手改的（`load()` 不校验），一旦含 `..` 就会写到证据目录外。建议脚本侧再跑一次同一正则。
  3. **`LOCALAPPDATA` 回退不一致**：`launch_profile.py:25` 用 `os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")`，`probe_all.py:36` 用 `os.environ["LOCALAPPDATA"]`（缺就 `KeyError`），`accounts.js:11` 用 `LOCALAPPDATA || USERPROFILE\AppData\Local` 三者不一致 → 建议统一一个 `aidt_paths` 小模块 + 允许 `AIDT_BASE_DIR` 覆盖（同 SEC-12）。
  - **已正向确认**：`batch0/scripts` 全仓 **0 处** `subprocess / os.system / shell=True / eval( / exec(` → **M-09 / M-04 在脚本侧满足** ✓（`validate_verdict.py` 只用 `json.loads` + `jsonschema`；`make_fixtures.py` 固定种子写固定夹具）。

---

### SEC-21 🟢 建议 — 桌面壳侧零自动化负向用例（M-20 缺口）

- **置信度**：**10**（`smoke-result.json` 实测只有 5 项）
- **位置**：`desktop/src/main.js:193-227`（`smoke()`）
- **证据**：现有 5 条断言：`two_tabs_same_platform` / `distinct_partitions` / `cookie_isolated` / `control_api_health` / `control_api_requires_token`。**没有任何一条**针对：白名单拒绝、`file://` 拒绝、`http://` 拒绝、内网 IP 拒绝、302 跳出、`/navigate` 白名单、`/screenshot` 路径越界、permission 拒绝、下载拒绝。
- **影响**：M-20 要求「每条『不得绕过/不得放行』类断言必须有负向对照，关掉对应保护该用例必须变红」。当前 `smoke` 全部是正向断言 → 属于**假绿灯风险**：SEC-01/02/04 这三条 P0/P1 缺陷在现有冒烟里**一条都不会红**（实测 5/5 全绿）。
- **修复**：把下面用例补进 `--smoke`（每条都要能在「注释掉对应保护」后变红）：
  | 用例 | 关掉哪条保护会变红 |
  |---|---|
  | `navigate_to_evil_blocked` | `tabs.js` 的 `hostAllowed` |
  | `navigate_file_protocol_blocked` | 同上 |
  | `redirect_to_evil_blocked` | 新增的 `will-redirect` |
  | `about_blank_allowed`（对照，防「全拒」的假安全） | — |
  | `screenshot_outside_dir_rejected` | 新增的路径断言 |
  | `permission_request_denied` | 新增的 `setPermissionRequestHandler` |
  | `download_blocked` | 新增的 `will-download` |
  | `account_id_type_confusion_rejected` | `typeof === 'string'` 校验 |
  | `cross_platform_partition_conflict_rejected` | `ensure()` 的平台冲突校验 |

---

### SEC-22 🟢 建议 — 供应链与依赖（结论：当前干净，但缺流程）

- **置信度**：**9**
- **位置**：`desktop/package.json:11-13` · `desktop/package-lock.json`
- **证据**：`electron@45.8.3` **精确 pin**（非 `^`）✓；lockfile `lockfileVersion 3`，**每个包都有 `integrity: sha512-…`** ✓；共 9 个传递包（`@electron-internal/extract-zip`、`@electron/get`、`@types/node`、`debug`、`env-paths`、`graceful-fs`、`ms`、`progress`、`semver`、`sumchecker`、`undici`、`undici-types`），清一色 MIT/ISC/Apache-2.0/BlueOak ✓；**无 `hasInstallScript`/可疑 postinstall** ✓；`node --check` 8 个源文件全过 ✓。
- **说明（非缺陷）**：① `electron` 是 `devDependencies`（打包阶段会变，但当前以 `electron .` 开发运行，符合预期）；② 缺 `npm ci`（用 `npm install` 可能改写 lock）；③ 缺 SCA/`npm audit` 流程、缺 Electron/Chromium 的安全更新节奏（A06，ADR-009 §4 已认账）；④ `electron` 45.x 的 Chromium 主版本较新，需定期跟版——建议登记到风险台账并写进发布检查单；⑤ 无任何 codemod/自动更新机制（`electron-updater` 未引入 → 无签名更新链风险，也意味着手动升级）。
- **建议**：README 改 `npm ci`；CI 加 `npm audit --omit=dev` 与 lockfile 完整性校验；把 Electron 版本与 Chromium CVE 跟踪列为月度项。

---

### SEC-23 🟡 P2 — `custom` 平台把「用户 URL 的 hostname」直接灌进 `extraHosts`，而内网判定漏掉 IPv6 字面量 / 169.254 / 100.64 / 0.0.0.0 → 「拒绝内网地址」承诺对 `custom` 不成立

- **置信度**：**10**（实测，见下；由产品评审首先测到，我已独立复现）
- **位置**：`desktop/src/tabs.js:34-36`（custom 分支）· `desktop/src/platforms.js:102`（内网正则）
- **证据**：

```js
// tabs.js:34-36
if (platform === 'custom') {
  try { extraHosts = [new URL(opts.url).hostname.toLowerCase()]; } catch { throw new Error('invalid url'); }
}
```
```js
// platforms.js:102  只覆盖 IPv4 四段
if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
```
实测（`node -e "hostAllowed(u,'custom',[new URL(u).hostname])"`）：

```
custom extra=[[::1]]                https://[::1]:8443/                        -> true   ← 漏
custom extra=[[::1]]                https://[::1]/                             -> true   ← 漏
custom extra=[169.254.169.254]      https://169.254.169.254/latest/meta-data/ -> true   ← 漏（云元数据）
custom extra=[100.64.0.1]           https://100.64.0.1/                        -> true   ← 漏（CGNAT/Tailscale）
custom extra=[0.0.0.0]              https://0.0.0.0:8443/                      -> true   ← 漏（Windows 上 0.0.0.0 视为本机）
custom extra=[[fe80::1]]            https://[fe80::1]/                         -> true   ← 漏
custom extra=[10.0.0.5]             https://10.0.0.5/                          -> false  ✓ 被 ^10\. 挡住
custom extra=[127.0.0.1]            https://127.0.0.1:8443/                    -> false  ✓
custom extra=[192.168.1.10]         https://192.168.1.10/                      -> false  ✓
custom extra=[172.16.0.1]           https://172.16.0.1/                        -> false  ✓
```

同样地，`extraHosts` 里一旦出现 IP 字面量，**对非 custom 平台也一样放行**：`hostAllowed('https://[::1]/','chatgpt',['[::1]']) === true`（当前该通道被 SEC-17 的 preload 截断挡住，但 SEC-17 的修复正是「删手传参数」，两者要一起收）。
- **影响**：
  1. 设计 ADR-009 §2.2 与 M-11 都承诺「拒绝内网地址」；`custom` 是**产品功能**（`newtab.js:36` 只校验 `^https://`，不校验 host），用户在弹窗里填 `https://169.254.169.254/…` 或 `https://[::1]:8443/` 就能建出一个指向内网/元数据的标签，随后 `/text` `/eval` `/screenshot` 全部照常工作。
  2. **本机 SSRF**：`https://0.0.0.0:<port>/` 与 `https://[::1]:<port>/` 在 Windows 上落到本机回环 → 可探测/读取本机任意 **HTTPS** 服务（控制 API 本身是 HTTP，TLS 握手会失败，故不能直接打它；但本机 HTTPS 开发服务、其它 Electron 应用、Docker 暴露端口都可能命中）。云上跑则 `169.254.169.254` 是元数据端点。
  3. **定性**：这是**用户自输入**路径（也等于 `POST /tabs {platform:'custom', url}` 的调用方自输入），不是「远程攻击者单方面可达」→ 因此我给 🟡P2 而非 P1；但它与 SEC-01 叠加后，**「内网拒绝」这条防线在整张图里已经没有一处是完整的**。
- **修复**（与 SEC-08 同一工单）：
  1. `platforms.js:102` 的内网判定改为「**白名单式**」：凡 `hostname` 是 IP 字面量（IPv4 四段 / 带方括号的 IPv6 / 十进制或十六进制整数形式）**一律 false**，不试图枚举私网段；再用 `net.isIP(host)` 判定比正则可靠（`node:net` 可用）。这样 `[::1]`、`169.254.x`、`100.64.x`、`0.0.0.0`、`[fe80::1]`、`[fc00::1]` 全覆盖，且以后新增字面量形式不会漏。
  2. `tabs.js:35`：`custom` 只接受**域名**（`net.isIP(host)` 为真则拒绝，`newtab.js` 同步加提示），并且 `extraHosts` 生成的 host **必须**再走一遍同一条内网/字面量校验（别只靠正则白名单外的那点保护）。
  3. 给 `hostAllowed` 建一张用例表（当前 24 例可作基础）入 `--smoke`：至少覆盖上面 10 个 custom 用例 + SEC-08 的宽域用例，**「把第 2 条修复注释掉该用例必须变红」**（M-20）。

---

## 3. 与 M-01~M-20 安全红线的对齐表

> 判定：**满足** / **部分** / **违背** / **不适用**（本仓无对应实现，红线义务在别处）。引用代码位置见各 finding。

| ID | 红线要点 | 判定 | 依据 / 缺口 |
|---|---|---|---|
| **M-01** | 专用 Profile、独立 user-data-dir、不在仓库内、零扩展 | **部分** | 零扩展 ✓（无 `loadExtension`，`grep` 0 命中）；分区独立 ✓（`persist:acct-*`，实测 6 个分区）；旧 Playwright 路径 `browser-profiles/` 在 `%LOCALAPPDATA%` 且已 ignore ✓。**缺**：实际存储在 `%APPDATA%`（Roaming，SEC-10）、与设计 §2.1 承诺路径不符、无 ACL 收敛、无「专用 Profile 非日常浏览器」的判据断言 |
| **M-02** | 审查产物/git 不得出现 cookie、token、密码、API key | **违背** | `evidence/desktop-shell/run-20261230-164229/control.json` 含 48 hex 控制 token（实测，SEC-05）；其余：probe 只记 cookie 长度、`emails_found=0`、`evidence/` 未入 git ✓ → 单点违背，须清 + 加门禁扫描（SEC-05/14/15） |
| **M-03** | 开发 Agent 的 OS 身份不得能写 `.ai-team/`、DB、审查报告 | **部分** | 本仓无 Agent 隔离实现（义务在别的模块）；但数据面（`%LOCALAPPDATA%\ai-devteam`、`%APPDATA%\ai-devteam-desktop`）**未预置任何 DENY ACE**（实测三条继承 ACE，SEC-05/10）→ 一旦 Agent 仍以 Administrator 运行，可读 token + 可写注册表/证据 |
| **M-04** | AI 返回内容只做 schema 校验；禁 eval/exec/模板/shell 拼接；归属由编排器盖章 | **部分** | 脚本侧满足 ✓（`json.loads` + Draft202012Validator，0 处 eval/exec/subprocess）；`probe` 的 selector 走 `JSON.stringify` 插值（安全，`tabs.js:143-144`）✓。**但壳侧提供 `/eval` 任意 JS 执行**（`main.js:120-124`）——这是自动化通道不是「解析 AI 输出」，但它是「把 eval 当成官方 API」的先例：必须带鉴权（有）、审计（**无**）、能力位（**无**） |
| **M-05** | 每轮一次性 nonce + material_sha256，缺失/不匹配 → BLOCKED | **满足** | `validate_verdict.py:96-101` 校验 `commit_sha` / `round_nonce` / `material_sha256` 三项绑定；`make_fixtures.py` INV-09/16 反例覆盖 ✓ |
| **M-06** | commit_sha 由编排器从 git 计算；合并校验 HEAD | **部分** | `validate_verdict.py:136` 由 `--round-commit-sha` 参数传入（**不自行从 git 计算**）——属编排器职责，当前仓无编排器代码；口径需在 B1 落地 |
| **M-07** | event_logs/review_results 只追加 + 哈希链 | **不适用**（本仓无 DB/事件日志） | 但「证据完整性」的等价物（manifest）存在缺口 → SEC-14（新增文件不报错、无哈希链） |
| **M-08** | 出网前硬性脱敏门禁（命中即阻断） | **不适用**（本仓无发送路径） | ⚠️ 提醒：本次审计未看到 B0-07 门禁实现；`evidence/` 的产物才是外发风险载体（SEC-15） |
| **M-09** | CLI 适配器 argv 数组 + `shell=False` + 超时 + 输出上限 | **满足** | `batch0/scripts` 0 处 `subprocess/os.system/shell=True/eval/exec`（实测）；Playwright 走 API 不拼 shell |
| **M-10** | 管理 API 仅 `127.0.0.1`；写操作需 token；校验 Origin/Host | **部分** | 127.0.0.1 ✓（`main.js:180` 显式 `listen(0,'127.0.0.1')`，非 `0.0.0.0`）；token ✓（192 bit，未打印，未入日志）；**Origin/Host 校验缺失**（SEC-13）；token 明文可被同用户读（SEC-05） |
| **M-11** | 只导航到预置白名单；不导航 AI 输出 URL；拒 `file://`/内网；下载目录固定+自动下载关闭 | **违背** | ① `/navigate` 与 `/tabs {url}` **完全绕过白名单**，`file://` 可读本地文件（SEC-01 P0）；② 302 无 `will-redirect`（SEC-02）；③ 下载/权限未收敛（SEC-04）；④ **`custom` 平台的内网 IP 字面量未拒**（`[::1]`/169.254/100.64/0.0.0.0 实测全放行，SEC-23）。**正向**：`hostAllowed` 函数本体对 `http/file/javascript` 与 IPv4 四段私网判定正确（实测 24+10 例，见 §3、SEC-23）；白名单 `endsWith('.'+h)` 后缀匹配**不存在**前缀误放（`xchatgpt.com` → false）；`about:` 需收窄到 `about:blank` |
| **M-12** | 不自动合并/不推主分支；批准绑定 sha+diff_hash | **不适用**（无 git 操作代码） | — |
| **M-13** | Batch 0 全程专用测试账号 | **待证（部分）** | 代码无法判定。注册表实测 4 个账号标识（`pdszxh`、`hyil5078`、`5205`、`1835205`）——非 `smoke-*`/`test-*` 命名，**需在 `b0-acceptance-signoff.md` 逐一核对是否专用测试账号**（本审计不判定，只提示） |
| **M-14** | 模型 PASS 非充分证据；P0/P1 不可被模型 PASS 覆盖 | **不适用**（无 pipeline） | `validate_verdict.py` 只是夹具自检；`recompute()` 对 P0/P1 一律 FAIL ✓（口径正确） |
| **M-15** | git 禁用 hooks/filter；common dir 对 Agent 拒绝写 | **不适用**（本仓无 git 调用） | 注意：`desktop/` 与 `batch0/` 无任何 `git` 调用 ✓ |
| **M-16** | 禁止验证码自动识别/绕过风控/指纹伪装 | **满足** | 0 处 OCR/captcha solver/指纹伪装；`tabs.js:151` 遇到 `captcha|verify you are human|人机验证|challenge` 只**返回 CHALLENGE 状态**（不尝试破解）✓；依赖清单无相关库 ✓。**保持**：新增适配器时不得引入打码服务 |
| **M-17** | 门禁由 findings 重算，不采信 verdict；矛盾 → BLOCKED | **满足** | `validate_verdict.py:106-128`（`SEMANTIC_PASS_WITH_OPEN_DEFECT`、重算比对）+ `gate_truth_table.py` G08/G13/G16/U4 ✓。**口径提醒（交 QA）**：`validate_verdict.py:119` 调 `recompute(findings)` 未传 `p2_reviewer_count`/`must_fix`（默认 1/False），而 `gate_truth_table.py:60-61` 是参数化的 → 两处默认值不一致，建议统一 |
| **M-18** | `origin=human_assisted` 记 actor+reason+ts；不得自动化填充 | **不适用**（无实现） | — |
| **M-19** | `required` 非空 + 全覆盖；advisory 不阻断 | **满足**（脚本层） | `gate_truth_table.py:36-37`（空 required → `BLOCKED:NO_REQUIRED_REVIEWER`）、`47-48`（缺成员 → BLOCKED，G09）、`80-81`（advisory 只记 `advisory_evidence_missing`）、`65`/`43` 集合钉在 `required` ✓；G14/G15/G16/U5 覆盖 |
| **M-20** | 每条负向断言必须有负向对照（关掉保护要变红） | **部分** | `gate_truth_table.py` 16 条真值表 + 5 条单测**都有正反派** ✓；**桌面壳侧 0 条负向用例**（smoke 5/5 全正向，SEC-21）→ 本轮 3 条 P0/P1 缺陷在现有自动化里**一条都不会红** |

**S0 关联速览**：S0-11（无 CDP TCP / 零扩展 / 下载关闭）→ 无 CDP ✓、零扩展 ✓、**下载未关闭 ✗**（SEC-04）；S0-12（仅回环 + git 向量）→ 仅回环 ✓；S0-01（profile 隔离）→ 分区 ✓ 但位置/ACL 有问题（SEC-10）；S0-02（多会话串号）→ 分区按 account ✓，但跨平台同名 account 会串（SEC-06）；S0-03/04（Agent 不可读/写）→ **未预置 ACL**（SEC-05/10）。

---

## 4. 已正向确认（做对了的，别改坏）

1. **Electron 基线干净**：`contextIsolation:true / nodeIntegration:false / sandbox:true / webSecurity:true / allowRunningInsecureContent:false`（`tabs.js:41-49`），主窗口与弹窗同样（`main.js:25-31, 52-56`）；标签 `webPreferences` 里**没有 preload**（不向页面注入任何 API）✓。
2. **无 CDP TCP 端口**：自动化走 `webContents.debugger`（进程内）；全仓 `grep "remote-debugging"` 0 命中；`tabs.js:139/147` 的 `attach('1.3')` 不监听端口 → S0-11/M-11 的这一条成立。
3. **白名单函数本体逻辑正确**（`node` 实测 24 例）：`xchatgpt.com` → **false**（`endsWith('.'+h)` 不会误放前缀）；`chatgpt.com.evil.com` → false；`chatgpt.com@evil.com` → 解析得 hostname `evil.com` → false；`chatgpt.com./`（尾点 FQDN）→ false（fail-closed）；`http:` / `file:` / `javascript:` → false；`127.0.0.1` / `localhost` / `169.254.169.254` / `[::1]` / `0x7f000001` / `2130706433` / `127.1` → 全部 false。**问题不在函数，在调用点（SEC-01/02）**。⚠️ 上面这批「内网/字面量 → false」的结论**只对「平台 `hosts` 路径」成立**（靠默认拒绝）；`custom` 路径会把 hostname 灌回 `extraHosts` 从而放行 IPv6/169.254/100.64/0.0.0.0 —— 见 SEC-23。
4. **`setWindowOpenHandler` 永远 `deny`**（`tabs.js:61-66`），仅把允许域的同窗内跳转 `loadURL` —— popup 面收敛 ✓。
5. **渲染进程无 XSS**：`renderer.js:8` 的 `esc()` 覆盖 `&<>"'` 并用于 `innerHTML` 的所有插值；`el.title` 用属性赋值（不走 HTML 解析）；`tabs:changed` 数据里的 `title/url` **未被渲染**（只渲染 `accountId/platform/partition`）✓；两份 HTML 的 CSP 为 `default-src 'self'; script-src 'self'`（无 `unsafe-inline` 脚本；`style-src` 的 `unsafe-inline` 仅样式）✓。
6. **鉴权在路由之前、body 读取之前**（`main.js:94-99`）：未鉴权请求既不能触达路由，也不能让壳缓冲 body ✓；路由表无「忘记鉴权的分支」。
7. **路径解析无遍历**：`seg = url.pathname.split('/').filter(Boolean)`，`seg[1]` 只作 `Map` 键（`tabs.get(id)`），不参与任何文件路径 ✓（唯一的路径拼接在 `/screenshot`，已单列 SEC-03）。
8. **账号 ID 正则本身锚定完整**（`^[a-z0-9][a-z0-9_-]{0,31}$`，禁点/斜杠/大写）→ 分区名不可能被注入路径分隔符 ✓（问题是类型强转 SEC-09）。
9. **`accounts.json` 不含凭据**（仅 `id/platform/partition/created_at`）✓；`control.json` 的 token 未打印到日志（`main.js:186` 只打印 port）✓。
10. **脚本侧无注入**：0 处 `subprocess/os.system/shell=True/eval/exec`；`validate_verdict.py` 只 `json.loads` + `jsonschema`；`probe_all.py` 的 HTTP 调用是 `urllib` 显式构造 Request（无 shell）；`timeout=120` 显式超时 ✓。
11. **依赖健康**：electron 精确 pin + lockfile 全量 `integrity: sha512` + 无 postinstall 脚本 ✓（SEC-22）。
12. **`evidence/` 未入 git**（实测 `git ls-files` 空，`git check-ignore` 命中 `batch0/.gitignore:3`）✓。

---

## 5. 残余风险与建议优先级

### 5.1 必须现在做（阻断 Batch 0 验收；估计 ≤ 1 人日）

| # | 动作 | 对应 |
|---|---|---|
| 1 | `create()`/`/navigate` 走 `hostAllowed`（+ `about:` 收窄到 `about:blank`）；加 `did-start-navigation` 兜底断言 | **SEC-01** |
| 2 | `will-redirect` + `will-frame-navigate` 校验 | **SEC-02** |
| 3 | `/screenshot` 改基准目录 + `resolve` 断言；错误改固定码 | **SEC-03** |
| 4 | `will-download` deny + `setPermissionRequestHandler(() => cb(false))` + `setPermissionCheckHandler` | **SEC-04** |
| 5 | 删掉 `evidence/…/run-20261230-164229/control.json`；`control.json` 加 ACL、退出即删、`/eval` 类路由写审计日志 | **SEC-05 / M-02** |
| 6 | `--smoke` 补 9 条负向用例（SEC-21 表），每条都要能「关保护即变红」 | **M-20** |

### 5.2 本周内（Batch 0 收尾前）

7. `app.setPath('userData', baseDir()/partitions)` + `icacls /deny aidev-agent`（SEC-10、M-01/M-03）。
8. `ensure()`：`typeof === 'string'` 校验 + 平台冲突硬报错（SEC-06、SEC-09）；分区命名迁移需与用户/QA 确认（会丢现有登录态）。
9. `AUTH_HOSTS` 下沉到 per-platform；白名单当前过宽的域逐条收敛（SEC-07、SEC-08）；**内网/IP 字面量判定改「凡 IP 一律拒」（`net.isIP`），并覆盖 `custom` 的 `extraHosts` 生成路径**（SEC-23）。⚠️ 与产品评审 **PRD-08 是同一件事**，建议 team-lead 合成**一张工单**，别让 implementer 修两遍。
10. `requestSingleInstanceLock` + 原子 `save()` + 坏文件 fail-closed（SEC-11）。
11. `--smoke` 用隔离 `userData`/`baseDir`，不再污染真实注册表（SEC-12）。
12. 控制 API 补 Origin/Host/Content-Type 校验（SEC-13）。
13. `evidence_manifest` 的 `added` 计入失败 + 增加 token 扫描（SEC-14、M-02）。
14. 证据脱敏：邮箱/`localStorage` key 名改 hash/计数；每个证据文件写 sha256（SEC-15）。

### 5.3 下次迭代

15. 主窗口/弹窗导航防护与 CSP 收紧；IPC 去掉 `extraHosts`（SEC-16、SEC-17）。
16. `debugger` detach、`/key` 键白名单、`/type` 长度上限（SEC-18）。
17. 清 `batch0/tmp/*` 的 git 跟踪 + ignore `tmp/`、`__pycache__/`（SEC-19）。
18. 脚本路径卫生三小点（SEC-20）；`npm ci` + `npm audit` 进 CI（SEC-22）。

### 5.4 结构性残余风险（无法用一次修复消除，需记账）

1. **同用户进程 = 完全可信**。在 M-03 的独立 OS 账号落地之前，`control.json` 的 token、`%APPDATA%` 下的分区 cookie 库、`accounts.json` 对任何同用户可执行体都是可读的。本报告给的所有 ACL 建议都是**预置**；只要开发 Agent 还以 Administrator 运行，SEC-05 就无法「修好」，只能「缓解」。
2. **Electron 自带的 Chromium 是最大暴露面**（A06）。每标签一个 renderer + 16 个平台的页面脚本 = 攻击面等于「一个浏览器」。版本跟随 Electron，必须建更新节奏与 CVE 跟踪。
3. **/eval 与 /type 的能力天花板**。「在已登录页面里执行任意 JS 并回传结果」在设计上就等于账号本身，任何拿到 token 的实体都拥有账号。这条不能靠代码消除，只能靠：短生命周期 token（每次启动重新生成 ✓）+ 文件 ACL + 审计日志 + 把编排器与桌面壳放在同一信任域内并显式声明。
4. **消费级网页 AI 侧的平台行为不可控**（改版/CAPTCHA/封号）。M-16 只约束「不做破解」，但在 `probe()` 的 CHALLENGE 识别（`tabs.js:151` 正则）与自动输入之间，存在「自动化触发风控」的运营风险 → 需要速率上限与熔断（S-06），**Batch 0 尚未实现**。
5. **本报告未覆盖**：Electron 二进制/安装包签名与自动更新链（当前无 updater）；`electron.exe` 自身的 ASAR 完整性（未用 `fuses`/`asarIntegrity`）；Windows 侧 AppContainer/Job Object 级沙箱；未对 `desktop/src` 外部依赖做 CVE 在线查询（离线审计，electron 45.8.3 的 Chromium 版本对应 CVE 需另行核对）。

---

## 6. 一句话给主理人

> **Electron 地基打得好，但「导航白名单」只挂在了两个事件上、没挂在实际调用的路径上（SEC-01，P0）：一条 `POST /tabs/:id/navigate` 就能把已登录标签带到任意站点，`file://` 还能读本机任意文件。同时控制 token 已经被复制进证据目录（M-02）。这 6 条（§5.1）不修，桌面壳不能交给编排器驱动。**

---

## 7. 与产品评审的交叉核对（追加）

产品评审（`deliverables/gstack/_raw/code-review-product-2026-12-31.md`，同基线 `7f18b98`，独立只读）列了 10 条安全相关项，**9 条与本报告同源**（已并入 SEC-01/02/03/04/05/10/12/13/15/17），无需重复计数。两处需要校正，避免下游引用出错：

| 产品评审说法 | 本报告核对结论 |
|---|---|
| 「hostAllowed 私网拒绝只覆盖 IPv4 四段，未拒 `[::1]`、`169.254.*`、`100.64.*`、`0.0.0.0`」 | **第一轮我判定「不成立」——第二轮产品评审补测后我改判「成立，但要分两条路走」**（详见 **SEC-23**，已单列 finding，本报告由 21 条变 22 条）：<br>① **静态 `hosts` 路径**（`chatgpt/gemini/…`）：这些 host 实测 `hostAllowed() === false`，靠的是**默认拒绝**（不在白名单就 false），正则没覆盖到它们也打不穿 → **此处无绕过**，只是健壮性问题。<br>② **`custom` 路径**（`tabs.js:35` 把「用户给的 URL 的 hostname」塞回 `extraHosts`）：我独立复现——`custom + [::1]`、`+169.254.169.254`、`+100.64.0.1`、`+0.0.0.0`、`+[fe80::1]` **全部返回 true**（IPv4 的 `10.0.0.5/127.0.0.1/192.168.1.10/172.16.0.1` 被正则挡住 false）→ **「拒绝内网地址」在 `custom` 上不成立，可本机 SSRF**（`0.0.0.0`/`[::1]` 在 Windows 落到回环）。定性：用户自输入 + `POST /tabs {platform:'custom', url}` 的调用方自输入，非远程单方可达 → 🟡P2。 |
| 「IPC `tabs:create` 已是死代码（renderer 不调用）」 | **桥是活的、字段是截断的**：`preload.js:6` 把 `window.api.create` 挂在主窗口渲染进程上（可调用）；`renderer.js` 未调用它（实际建标签走弹窗 → `newtab:create`）；该桥只转发 3 个字段，**不透传 `extraHosts`**。→ 已按此修正 SEC-17 的措辞（产品评审已同步改 PRD-17/PRD-22）。 |
| 「实跑 smoke-result.json 里 `accounts: 3` 即证据（测试污染生产）」 | **复核成立**：`control_api_health.detail = {"ok":true,"tabs":2,"accounts":3}` → 冒烟期间注册表内有 3 个账号（smoke-a + smoke-b + 1 个真实账号）。**这是 SEC-12 目前最硬的证据**，已补进该条证据段。 |
| 「`file://` 升级点」 | 产品评审已并入其 PRD-01 影响③，与本报告 SEC-01 同出处（`hostAllowed('file:///…')===false` 本身没问题，问题是 `/navigate` 这条路径**根本不调用它**）。 |

**工单合并建议**：SEC-08（白名单收敛/私网判定）+ SEC-23（custom 的 `extraHosts`）+ 产品 PRD-08 应合成**一张**「导航白名单与内网拒绝」工单；SEC-01 + PRD-01 合成**一张** P0「导航入口收口」工单。两个入口别让 implementer 修两遍。

其余确认一致（不必再核）：`/navigate` 裸 `loadURL`（SEC-01）、Origin/Host 未实现（SEC-13）、下载未管（SEC-04）、Roaming 存储（SEC-10）、`/screenshot` 任意路径写（SEC-03）、无单实例锁（SEC-11）、hosts 过宽 + AUTH_HOSTS 全局（SEC-07/SEC-08）、`probe_all.py` 采集面过宽（SEC-15）、以及 5 条「已达标」项（与本报告 §4 一致）。

---

## 8. 与 QA 评审的交叉核对（追加·收尾）

QA 负责人独立复核后并入其报告（QA-30~38）：**SEC-01 → QA-30（由 P1 升 P0，落 3 条负向 TC + mutation 对照）**、**SEC-02/04 → QA-31（P1，3 条 TC）**、**SEC-14 → QA-09/QA-35**、**SEC-21 → QA-06（P1，且指出 `if (controlInfo)` 为假时控制检查整段不写入、`passed` 仍 true 的「空转通过」）**、**SEC-06/11 → QA-23/QA-34**、**M-17 口径 → QA-36（P2，且两份 `recompute` 是两份独立实现：`validate_verdict.py:43-53` 与 `gate_truth_table.py:14-23`）**。

**一处我方措辞更正（已改，见 SEC-05 / SEC-14）**：`run-…/control.json` **不在**冻结清单 `batch0/reports/evidence-manifest.json`（6 条：T0 三件 + TC-B0-70/73/77）内，而是 `--verify` 报出的 ADDED。风险判定因此**更重**而非更轻：它在证据目录里、不受冻结约束、verify 仍判 OK（我原先「已打进 manifest」的说法不准确）。

**给 B0-PLAN v1.3 的合并建议（我 + QA + 产品三方一致）**：安全负面用例集从 **10 条（TC-B0-90~99）扩到 16 条** —— 新增 `navigate_to_evil_blocked`、`navigate_file_protocol_blocked`、`redirect_to_evil_blocked`、`download_blocked_or_fixed_dir`、`permission_request_denied` + 每条配 mutation 对照（关保护必须变红，§4.17）。QA 另外指出：`--smoke` 可用本地 `data:text/html,<textarea id=t>` 跑通 type→回读→enter→probe→screenshot 的离线子集，不依赖外网。

**GA 侧补记的一条（QA-11，属门禁不属本报告范围，但请主理人一并看）**：`severity:"critical"` / `"p1"` / `status:"Open"` 这类大小写/枚举外取值走 `recompute` 会 PASS（`f.get("severity") in ("P0","P1")` 对 `"P1 "`/`"p1"` 为假）→ **门禁 fail-open**。安全视角同属「枚举外取值不得默认通过」（A04/M-20）。修法：`recompute` 先做枚举白名单校验，非法值 fail closed。

---

*审计人：gstack-security-officer ｜ 2026-12-31 ｜ 基线 `7f18b98` ｜ 本文为审计意见，未修改任何代码/文档；所有引用的实测输出均只读获得，未启动被测应用。*
