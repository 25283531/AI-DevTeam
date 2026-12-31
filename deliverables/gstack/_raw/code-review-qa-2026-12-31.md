# 代码审查报告 · 质量与测试维度（QA Lead）

| 项 | 内容 |
|----|------|
| 审查角色 | gstack-qa-lead（QA 与发布负责人） |
| 审查日期 | 2026-12-31 |
| 基线 commit | `7f18b98`（feat(desktop): 控制 API 增加 CDP 输入/回车/按键接口，便于网页 AI 自动化发送；补桌面探针脚本） |
| 工作区 | `G:/workbuddy/AI-devTeam`（工作树干净；审查期间未修改任何代码/文档，仅清理了本次 `py_compile` 产生的 `__pycache__`） |
| 审查方式 | 只读代码走查 + 确定性脚本实跑（未启动 Electron 应用、未触碰 `batch0/evidence` 现有内容） |
| 运行环境 | Python 3.13.14 / jsonschema 4.26.0 / node v22.22.2 / Electron 45.8.3（`desktop/node_modules` 已装，`dist/version`=45.8.3） |
| 审查范围 | `desktop/src/*`（main/tabs/accounts/platforms/preload/renderer/newtab*/index/newtab.html/style）、`desktop/package.json`、`desktop/README.md`、`batch0/scripts/**`（7 个脚本）、`batch0/config.yaml`、`batch0/platforms.yaml`、`batch0/fixtures/verdict.schema.json`、`batch0/README.md`、`batch0/.gitignore`、`batch0/reports/*`、`batch0/evidence/desktop-shell/**` |
| 参考基线 | `docs/batch0-execution-plan.md`（§1.3 G0、§2.2/2.3 证据规范、§3 B0-03~06、§4.4~4.17、§5.9、§6.2/6.7）、`deliverables/gstack/design-desktop-shell-ai-devteam-2026-12-30.md`（ADR-009）、`deliverables/gstack/project-charter-ai-devteam-v1.0-2026-12-30.md`（§5.1、§11） |

---

## 2. 总体结论

**未达到"可进入 B0-03~05 实测"的质量门槛（差距集中在测试资产而非主流程代码）。**

一句话：桌面壳"能开标签、能截图、能隔离 cookie"这条主干是通的（smoke 5/5 + 4 个账号 AUTH_OK 探针已落盘），但**唯一自动化门（`--smoke`）断言过弱且可空转通过、五态探针的 AUTH_OK 判据过弱（未登录页可能判绿）、B0-03~05 六项能力里只有"打开标签+看页面"被自动化**，同时证据链（冻结清单 / run_id / 归档）存在两处可被"追加即通过"的中和路径。按 §4.17 假绿灯条例的自审标准，当前证据**不足以支撑任何一条 G0 的自动项判定为真**（G0-4/G0-5 仅"脚本层可复现通过"，冻结层与 mutation 层缺失）。

发现统计：**29 条** — 🔴P0 × 1、🟠P1 × 12、🟡P2 × 13、🟢P3 × 3。另：确定性脚本本身实跑全绿（`GATE TRUTH TABLE 16/16 MATCH · RECOMPUTE UNIT 5/5 PASS`、`VALID 4/4 PASS · INVALID 17/17 REJECTED`、`PY_COMPILE_OK`、`node --check` 8/8），这是可以肯定的部分。

### 2.1 本次实跑命令与结果（只读）

| 命令 | 结果 |
|------|------|
| `python -m py_compile batch0/scripts/{validate_verdict,gate_truth_table,evidence_manifest,make_fixtures}.py batch0/scripts/browser/launch_profile.py batch0/scripts/desktop/{probe_all,reopen_tabs}.py` | 全部通过 |
| `node --check desktop/src/{main,tabs,accounts,platforms,preload,renderer,newtab,newtab-preload}.js` | 8/8 通过 |
| `python batch0/scripts/gate_truth_table.py` | `16/16 MATCH` · `5/5 PASS` · exit 0 |
| `python batch0/scripts/validate_verdict.py --fixtures … --invalid … --round-commit-sha … --round-nonce … --manifest-sha256 …` | `VALID 4/4 PASS · INVALID 17/17 REJECTED` · exit 0 |
| `python batch0/scripts/evidence_manifest.py --verify` | `EVIDENCE MANIFEST OK (23 files, 0 mismatch)`，但打印 **17 个 ADDED**（见 QA-09） |
| `python -c "import …"`（内存内导入保持纯函数，未落盘）对 gate/validator 的边界探测 | 见表内各条"实测输出" |
| `git ls-files batch0/tmp batch0/evidence` | 命中 `batch0/tmp/close-login.flag`、`batch0/tmp/login-status.json`（见 QA-27） |
| `git status --porcelain`（跑脚本后） | 出现 3 个 `?? batch0/scripts/**/__pycache__/`（已清理，见 QA-17） |

---

## 3. 发现列表

> 格式：严重度 · 位置 · 问题 · 复现/验证 · 影响 · 修复建议。
> "置信度"仅在无法实跑验证时标注；标"实测"的条目已在本环境中复现。

### 🔴 P0

#### QA-01 未登录态可能被判 `AUTH_OK`——TC-B0-13 / TC-B0-14 存在假绿灯路径（保护 P-01/P-02 失效）
- **位置**：`desktop/src/tabs.js:154-157`（`probe()` 的 AUTH_EXPIRED / AUTH_OK 分支）
- **问题**：`AUTH_OK` 的唯一正向条件是 `info.hasInput`（输入框选择器命中），与"是否已登录"无关；`AUTH_EXPIRED` 的文本分支被 `&& !info.hasInput` 反向短路：
  ```js
  if (info.hasPassword || /\/(auth|login)\b/.test(url) || /sign in|登录/.test(text.slice(0, 300)) && !info.hasInput) → AUTH_EXPIRED
  if (info.hasInput) → AUTH_OK
  ```
  而 ChatGPT（`chatgpt.com` 未登录落地页带 composer：`#prompt-textarea` / `contenteditable`）、Gemini 等**未登录页同样存在输入区**。此时：`hasPassword=false`、URL 无 `/auth|login`、文本分支因 `hasInput=true` 不成立 → 落到 `AUTH_OK`。
- **复现/验证**：在测试账号上点"退出登录"（或新建一个 `chatgpt` 账号标签不登录）→ `POST /tabs/:id/probe {"selectors": <probe_all 的 chatgpt 选择器>}`，观察返回 `state`。当前 `evidence/desktop-shell/RUN-20261230-174405` 只采过 `AUTH_OK` 一个态，没有反例样本。
- **影响**：TC-B0-13（P0 负面：登录过期须识别为 `AUTH_EXPIRED`）、TC-B0-14（P0：未登录不得发送）会被判"通过"——这是计划 §4.2 铁律 2 与 §4.17 定义的最严重一类缺陷（"看起来通过"）。且 `probe_all.py` 会在过期后仍然打 `AUTH_OK`，把过期会话送进后续提交。
- **修复建议**：AUTH_EXPIRED 的判据不能依赖输入框是否存在，改为"未登录标记优先"：① 页面出现 `Log in / Sign up / 登录 / 立即登录` 主按钮或 `input[type=password]`；② 或存在平台会话接口失败标志（如 `oai-client-auth-history` 缺失 / `/api/auth/session` 未返回用户）；③ 命中任一项即 `AUTH_EXPIRED`，早于 `AUTH_OK` 判定。并在 `platforms.yaml` 增加 `logged_out_markers` 多候选，落一条"登出态"真实样本作为回归基线（见 §4.3）。
- **置信度**：中高（由代码逻辑推得；需在登出态实测一次即可闭合）。

---

### 🟠 P1

#### QA-02 五态探针判据与 B0-03 A4 不一致；`IDENTITY_MISMATCH` 未实现
- **位置**：`desktop/src/tabs.js:128-159`（`probe`）、`tabs.js:147-149`（NETWORK_ERROR 唯一来源）
- **问题**（逐态对照计划 B0-03 A4）：

| 计划判据（§3 B0-03 A4） | 代码实现 | 偏差 | 后果 |
|---|---|---|---|
| `NETWORK_ERROR` = 导航 HTTP ≥ 400 或 goto 抛异常 | 仅 `executeJavaScript` 抛错时返回（`tabs.js:147-149`）；无 `did-fail-load`、无 `did-navigate` 的 `httpResponseCode` 采集 | **基本不可达**。导航失败时 Electron 显示错误页，`executeJavaScript` 仍成功，文本含 `ERR_NAME_NOT_RESOLVED` 却没有输入框 → 落到 `UI_CHANGED` | TC-B0-40（P0：断网/超时须 `TIMEOUT_OR_NETWORK`）分类错；`blocked_reason` 无法从探针派生 |
| `AUTH_EXPIRED` = URL 含 `/auth/` 或存在登录主按钮 | URL 正则 `/\/(auth|login)\b/`（只覆盖两段路径）+ 文本前 300 字符 + `hasPassword`；且被 `!hasInput` 反向制约 | 判据弱于计划（见 QA-01） | 见 QA-01 |
| `CHALLENGE` = `Verify you are human`/`Cloudflare`/`unusual activity`/滑块 | 文本 4000 字符匹配 `/captcha|verify you are human|人机验证|请完成验证|challenge/`（`tabs.js:151`）+ URL `/challenge|/captcha` | **`challenge` 单词过宽**：任意页面正文出现 "challenge"（例如审查回答里讨论代码 challenge）即判 `CHALLENGE`；无滑块/iframe 检测 | 误报方向（fail-closed，不会假 PASS），但会污染 AUTH_OK 样本与 20 次连跑的"无人工介入"统计 |
| `UI_CHANGED` = 输入框**或**发送按钮选择器**全部**失配 | 只看 `hasInput`；`hasSend` 采集了但从未参与判定 | 漏"发送按钮失配"分支 | 输入框在、按钮改版 → 仍判 `AUTH_OK`，发送阶段才失败，错误归因偏移 |
| `AUTH_OK` = 以上皆否**且输入区 `is_editable()`** | 仅 `querySelector` 命中（存在性），不校验 `disabled/readonly/contenteditable` | 弱化 | 只读输入框被当可发送 |
| `IDENTITY_MISMATCH`（TC-B0-15、B0-06 A8 必需） | **未实现**（无此状态、无 parser） | 缺失 | TC-B0-15（P0）当前**无法通过**；B0-06 DoD#6"证明探针能识别串号"无落点 |

- **复现/验证**：`grep -n "IDENTITY" desktop/src/*.js batch0/scripts/desktop/*.py` 无命中；`probe` 日志见 `evidence/desktop-shell/RUN-*/`（4 条全 AUTH_OK）。
- **影响**：B0-03 DoD#1"五态全部实现并用 5 个真实样本各命中一次"当前 4/5 态不可达或未实现；TC-B0-15 是 P0，G0-3 的 10 条安全负面用例之一。
- **修复建议**：按上表逐态对齐；`NETWORK_ERROR` 改为监听 `did-fail-load`（`errorCode/errorDescription`）与 `did-navigate` 的 `httpResponseCode>=400` 并缓存到 tab 状态，`probe` 优先读缓存；`CHALLENGE` 收窄为短语组（`verify you are human`、`unusual activity`、`人机验证`、`请完成验证`、`slider` 元素）+ 已知挑战 iframe 的 host 白名单（`challenges.cloudflare.com`）；`AUTH_OK` 加 `is_editable` 校验；新增 `IDENTITY_MISMATCH`：probe 入参带 `expectPlatform`，返回当前域名/`REVIEWER_ID` 回显与预期不符即该态，并在 `probe_all.py` 落 `identity-check.json`。

#### QA-03 `--smoke` 不隔离：写真实 `%LOCALAPPDATA%` 并在运行中实例上覆盖 `control.json`
- **位置**：`desktop/src/main.js:222-224`（smoke 结果落 `baseDir()`）、`main.js:183-186`（`control.json` 每次启动覆盖）、`desktop/src/accounts.js:10-13`（`baseDir()` 无 env 覆盖）、`main.js:197-198`（smoke 用真实 accountId `smoke-a`/`smoke-b`）
- **问题**：`--smoke` 与正式实例共用同一 `baseDir()` 与同一 Electron `userData`：① 把 `smoke-a/smoke-b` 永久写进用户 `accounts.json`；② 覆盖 `%LOCALAPPDATA%\ai-devteam\control.json`，**正在运行的正式实例的控制通道（port/token）被替换**，编排器随后会连到 smoke 进程（如它还没退出）或连不上；③ smoke 的 partition 落到真实 userData。
- **复现/验证**：既有证据已显示污染：`run-20261230-164229/smoke-result.json` 的 `health.accounts = 2`，同一目录序列的 `run-20261230-173142/smoke-result.json` 为 `accounts = 3`（第 1 次 smoke 写入的 2 个账号留在注册表里，第 3 个是真实账号）。
- **影响**：跑一次 `npm run smoke` 就会污染用户数据目录并可能打断正在进行的 B0-03~05 采集（正在跑的标签被"顶掉"控制权，`probe_all.py` 会向错误进程发请求）。
- **修复建议**：为 smoke 提供隔离环境：`--smoke` 时 `app.setPath('userData', <tmp>)`、`baseDir` 支持 `AITEAM_DATA_DIR` 环境变量（默认不变）、`control.json` 写 `AITEAM_DATA_DIR` 下；把 smoke 证据直接写到 `batch0/evidence/desktop-shell/smoke-<run_id>/`（或由 `--smoke --out <dir>` 指定），不再人工搬运。若暂不改路径，至少在 `--smoke` 且检测到已有活跃 `control.json` 时**拒绝启动**。

#### QA-04 `control.json` 无生命周期管理、无单实例锁、无活性校验
- **位置**：`desktop/src/main.js:180-188`（写入）、`main.js:245`（退出只 `controlServer.close()`，不删/不标 `control.json`）；`batch0/scripts/desktop/probe_all.py:35-37`、`reopen_tabs.py:9-11`（直接读盘、无 pid 校验、无重试）
- **问题**：① 应用退出/崩溃后 `control.json` 残留，脚本读它得到旧 port/token → `urlopen` 裸抛 `ConnectionRefusedError`/`URLError`，无提示；② 无 `app.requestSingleInstanceLock()`（`grep` 无命中），用户双击图标两次即两个实例，后启动者覆盖 `control.json`，前者的控制面**永久不可达**（且两个实例共用同一 `userData`）；③ `control.json` 无 `version`/权限位，脚本也不校验 `pid` 是否存活。
- **复现/验证**：`grep -n "requestSingleInstanceLock" desktop/src/*.js` 无命中；`main.js:245` 只有 `controlServer.close()`。
- **影响**：重连/重启用例（TC-B0-42/43 客户端侧）直接抛异常而非给出明确失败语义；多实例是真实用户操作（双击两次图标），会造成"脚本连到别的窗口、操作不是你以为的那个标签"——查错成本极高。
- **修复建议**：`app.requestSingleInstanceLock()` + 第二实例聚焦已有窗口并退出；写 `control.json` 用"临时文件 + rename"原子写，退出(`before-quit`/`quit`)时写 `{"stopped_at":…}` 或删除；脚本侧统一 `_ctl.py`：校验 `pid` 存活（Windows `os.kill(pid,0)` 或 `ctypes` `OpenProcess`）、带 1 次重读 + 明确错误信息（"control.json 指向 pid=… 但端口不可达，桌面壳可能已退出"）。

#### QA-05 `/type` 无后置断言，可能"假发送"
- **位置**：`desktop/src/main.js:134-142`（`type`）、`main.js:143-152`（`enter`）
- **问题**：`wc.focus()` 只聚焦 **webContents（页面）**，不聚焦具体输入元素；`Input.insertText` 注入到当前焦点元素，若焦点不在 composer（页面刚打开、焦点在 body、或有弹窗/引导层），文本**没有进入输入框**，但接口仍返回 `{ok:true, chars:N}`。`enter` 同理返回 `{ok:true}`。没有"注入后回读"的断言。
- **复现/验证**：代码走查；可加验证：`type` 后立刻 `/text` 或 `probe`，若 composer 内容未变即为假发送。现有证据无 type 用例。
- **影响**：B0-03 A6/A7 的"发送成功"不可信，是计划 §4.17 要防的典型假绿灯（接口说 ok，页面没收到）；`insertText` 一次塞入 100KB+（`long-diff-2200.diff` 约 106KB）在 ProseMirror 类编辑器上的行为也未验证（可能超时/被拆分/被拒绝）。
- **修复建议**：`type` 接口改为 `{selector, text}`：先 `executeJavaScript` 聚焦并清空目标元素（或 CDP `Input.dispatchMouseEvent` 点击元素中心），`insertText` 后**回读**元素 `textContent/value` 长度并与入参比对，不一致即返回 `{ok:false, inserted:N, expected:M}`（4xx/409），而不是 `ok:true`；同时记录耗时，并把 `chars` 实测值落进证据。

#### QA-06 `--smoke` 断言强度不足，且控制 API 检查可"空转通过"
- **位置**：`desktop/src/main.js:193-227`（5 个 check）、`main.js:211`（`if (controlInfo) {…}`）
- **问题**：① smoke 只断言 5 项：两标签同平台、partition 名字符串、cookie 隔离、`/health` 200、无 token 401。`controlInfo` 为空时（控制面启动失败）控制检查项根本不写入 `out.checks`，`Object.values(...).every(...)` 对 3 项求值 → `passed:true`（**空转通过**）；② 完全没测：`loadURL` 真实页面、`/tabs` `/tabs/:id/{activate,navigate,eval,text,screenshot,probe,type,enter}`、`/tabs` POST、`DELETE`、404/400/401 路径、tab 关闭后 `WebContentsView` 是否释放、重启后 partition 复用（cookie 是否还在）、`will-navigate` 拦截是否生效；③ 只验 cookie，不验 localStorage/IndexedDB 隔离（设计 §2.1 声称三者都隔离）；④ `tabs.create(..., {url:'about:blank'})` 绕过了唯一真正的 `loadURL` 路径（`tabs.js:73` 的 `target !== 'about:blank'` 分支不被执行）。
- **复现/验证**：阅读 `main.js:197-217`；`smoke-result.json` 两次均为同样的 5 个 key。
- **影响**：这是桌面壳目前唯一的自动化质量门，却对"主路径 11 个控制路由、页面加载、错误路径、资源清理"零覆盖——回归全部靠人肉，且存在 `passed:true` 的空转分支。
- **修复建议**：控制面启动失败时把检查项写成 `{ok:false, detail:'control server not started'}`（或直接 `passed=false`）；补最小断言集（建议 12~15 条，全部可离线）：`POST /tabs` → `GET /tabs` 含之 → `eval("1+1")===2` → `text` 含 `about:blank` 或本地 `data:` 页（`data:text/html,<textarea id=t>` 走真实 load+type+enter+回读）→ `screenshot` 产出 PNG 且字节>0 → `probe` 在本地 `data:` 页返回 `UI_CHANGED` → `navigate` 非法 URL 返 4xx → `DELETE` 后 `GET /tabs` 不含 → `win.webContents.getAllWebContents()` 计数回落到基线 → 重启同一 tmp userData 后 cookie 仍在。这部分不需要外网，可进 CI。

#### QA-07 控制 API 路由语义缺陷：恒成功与泛化 500
- **位置**：`desktop/src/main.js:113`（DELETE 忽略 `tabs.close(id)` 返回值）、`main.js:114` + `tabs.js:98-99`（`activate` 对不存在 id 静默返回，仍 `{ok:true}`）、`main.js:169-171`（`state` 对未知 id 抛错→500）、`main.js:176`（所有异常统一 500 + 原始 `e.message`）、`main.js:107/117/121/131`（`payload.url`/`payload.js`/`payload.path` 未校验，缺参→500）
- **问题**：调用方无法从状态码区分"成功 / 不存在 / 参数错 / 内部错"：删除或激活一个**不存在的标签**返回 `200 {"ok":true}`，重复删除也 `ok`。
- **复现/验证**：代码走查（`tabs.close` 在 `tabs.js:106-107` 返回 `false`，被 `main.js:113` 丢弃；`activate` 在 `tabs.js:99` `return`）。
- **影响**：编排器侧的"关闭标签/切换标签"回归脚本会把无效操作记成成功；`probe_all.py` 若拿到已关闭的 tab id，会得到 500 而不是明确 404，逐 tab 循环中断（见 QA-12 的可恢复性）。
- **修复建议**：`close`/`activate` 判断返回值：`false` → `404 {error:'no such tab'}`；参数缺失/类型错 → `400`；未知 tab → `404`；业务异常 → `500`，响应体加 `code` 字段；`e.message` 仅写日志，不回传细节（避免泄露路径）。

#### QA-08 生命周期事件缺失：加载失败、渲染进程崩溃、无响应、证书错误全部静默
- **位置**：`desktop/src/tabs.js:41-66`（只挂了 `will-navigate`、`setWindowOpenHandler`）；`tabs.js:74`（`loadURL().catch(console.warn)` 只打日志）；`tabs.js:80-86`（`describe` 只返回 `url/title/loading`）；`main.js` 无 `webContents.on('render-process-gone'|'unresponsive'|'did-fail-load'|'certificate-error')`
- **问题**：`grep` 确认 6 类事件一个都没挂。页面 404/DNS 失败/被重置只会有一条 console 警告；渲染进程崩溃后 `describe` 仍是旧 url、`executeJavaScript` reject 后 `probe` 返回 `NETWORK_ERROR`（猜的）、其余路由 500；`certificate-error` 不处理时 HTTPS 站点直接白屏，用户与脚本都看不到原因。
- **复现/验证**：`grep -n "did-fail-load\|render-process-gone\|unresponsive\|certificate-error" desktop/src/*.js` 无命中。可在测试环境用 `POST /tabs/:id/navigate {"url":"https://nonexistent.invalid"}` 验证：`/tabs/:id/state` 与 `probe` 都不会给出失败原因。
- **影响**：TC-B0-42（浏览器崩溃后任务不丢）、TC-B0-40（超时/断网→BLOCKED）、TC-B0-18（刷新/关标签后明确结论）都要求"失败必须有明确语义"，当前是"静默"；`probe` 的 `NETWORK_ERROR` 与 `UI_CHANGED` 会被混为一谈。
- **修复建议**：在 `tabs.create` 内为每个 `view.webContents` 挂事件并把结果缓存到 `tab.lastError = {type, code, desc, url, at}`：`did-fail-load`（存 `errorCode/errorDescription` 并清 `loading`）、`render-process-gone`（`details.reason` → 标记 `crashed` 并从 `tabs` 计数里显式暴露）、`unresponsive`、`certificate-error`（记下并 `event.preventDefault()` 以显式失败而非静默白屏）、`did-navigate`/`did-navigate-in-page`（存 `httpResponseCode`）。`describe` 增 `error` 与 `crashed` 字段；`probe` 优先按 `lastError` 返回 `NETWORK_ERROR`。

#### QA-09 证据清单 `--verify` 忽略 ADDED：冻结后可任意追加；README 顺序还能把校验中和
- **位置**：`batch0/scripts/evidence_manifest.py:55-68`（`mismatch = len(missing) + len(changed)`，`added` 只打印）、`batch0/README.md:26-27`（"`--generate` 然后 `--verify`"）
- **问题**：① `--verify` 只把 missing/changed 计入失败，**新增文件不失败**；② README 的"一页跑通"第 4 步先 `--generate` 再 `--verify`，`--generate` 会**重写被跟踪的 `batch0/reports/evidence-manifest.json`**；而 `evidence/` 在 `.gitignore` 里，新机器/复核者克隆后 evidence 目录为空 → `--generate` 产出 `file_count: 0` 的清单 → `--verify` 输出 `OK (0 files, 0 mismatch)` —— "证据清单可校验"变成恒真。
- **复现/验证**：本次实跑 `--verify` 输出 `EVIDENCE MANIFEST OK (23 files, 0 mismatch)` 同时列出 **17 个 ADDED**（`desktop-shell/RUN-20261230-174405/*` 12 个、`run-20261230-164229` 2 个、`run-20261230-173142` 2 个、`probe-summary.json` 1 个）→ 冻结清单只覆盖 6 个文件，其余 17 个不受清单约束却"OK"。
- **影响**：D0-06 冻结包的核心承诺（"任改一个文件就断链"）在"新增"方向不成立；按 README 操作还会覆盖冻结清单本身（该文件是被 git 跟踪的交付物）→ 评审时拿到的是自证清单。
- **修复建议**：`verify` 把 `added` 计入失败（`mismatch = missing + changed + added`，或在 reports 里单独 `UNEXPECTED_NEW`），只有显式 `--allow-added` 才放行；`--generate` 前要求 `--force` 并提示"会重写冻结清单"；README 的顺序改为"先 `--verify`，只有确实要新冻结才 `--generate`"，并注明"新机器上无 evidence 目录时 `--verify` 必须 FAIL（MISSING），这是预期"。同时把 `evidence_manifest.py --verify` 的**退出码**写进 TC-B0-77 的判据。

#### QA-10 门禁未覆盖 charter §5.1 追加规则 6 / 9：缺 `INCOMPLETE_REVIEW_ROUND`、`required` 未归一化、两条必做单测缺失
- **位置**：`batch0/scripts/gate_truth_table.py:33-37`（只 `dict.fromkeys` 去重，无别名归一化）、`:45-48`（未返回 → `BLOCKED`）、`:260-262`（单测只有 `required=[]`）
- **问题**：立项 §5.1 追加规则 6 要求"`set(required 归一化后) == set(results 中 kind=required 的 reviewer)`，不是包含；`required` 须先归一化（id 精确匹配、去重）——否则同一家的三个别名 id（`gemini`/`Gemini`/`gemini-reviewer`）可重复计人头"；规则 9 要求"缺成员（崩溃/没跑/被过滤）→ `BLOCKED / INCOMPLETE_REVIEW_ROUND`"，且"门禁函数单测必须含 `required=[]`、`required 缺一名成员`、`advisory 缺一名成员` 三个用例"。代码里：`INCOMPLETE_REVIEW_ROUND` 字符串**不存在**；别名被当两个人；缺成员落到 `PAUSED_AWAITING_HUMAN`。
- **复现/验证**（内存导入实跑）：
  - `required=["gemini","gemini-reviewer","chatgpt"]`，`reports` 含 `gemini` 与 `gemini-reviewer` 各一份 PASS → `STAGE_PASS`（同一家被计 2 票）。
  - `required=["gemini","chatgpt"]` 缺 `chatgpt` → `PAUSED_AWAITING_HUMAN`（非 `INCOMPLETE_REVIEW_ROUND`）。
  - `advisory=["doubao"]` 且 `reports.doubao=None` → `STAGE_PASS + advisory_evidence_missing=True`（行为对，但**无对应单测**）。
- **影响**：G0-5 说的是"与立项 §5.1 一致"；当前 16 条真值表覆盖了 §5.9 的 AC 行，却没覆盖 charter 追加规则 6/9 → 严格审计下 G0-5 不成立。重复计人头是"零人把关却显示全过"的同类风险（M-19 家族）。
- **修复建议**：`evaluate` 内做 `required = [normalize(r) for r in required]`（`strip().lower()`，映射 `gemini-reviewer`→`gemini` 之类别名表，别名表外置为常量）；新增 `INCOMPLETE_REVIEW_ROUND` 结果（`set(required) - set(reports 中 kind=required 的 reviewer)` 非空 → 该结果），并加 2 条单测（required 缺成员 / advisory 缺成员）；真值表加 AC-B0-G17/G18 两行；把 5（实际 7）条期望值冻结为外部 JSON（`fixtures/gate-truth-table.json`），脚本只读不写，避免"代码与期望值同文件同改"。

#### QA-11 门禁 / `recompute` 存在 fail-open 路径与参数陷阱
- **位置**：`batch0/scripts/gate_truth_table.py:14-23`（`recompute`）、`:45-62`（`status_of`）、`:89-95`（`n_reviewers_with_p2`）；`batch0/scripts/validate_verdict.py:43-53`（第二份 `recompute`）
- **问题**：`recompute` 只认 `status == "open"` 且 `severity in ("P0","P1")`，其余一律当"没有缺陷"。因此**大小写/拼写错误的 severity 或 status 会被静默忽略**；`evaluate` 对报告**不做 schema 校验**（缺 `findings`/`checklist` 键也照过）；另有两个 P2 机制并存（`status_of` 里按 round 的 `p2_reviewer_count` 对单份报告重算，`evaluate` 末尾又按"有几家提 P2"再算一次），传 `p2_reviewer_count=2` 会把 G16 的 `FIXING` 变成 `PAUSED_AWAITING_HUMAN`（绕过了 FIXING 语义）。
- **复现/验证**（内存导入实跑输出）：

| 输入 | 实测输出 | 期望（fail-closed） |
|---|---|---|
| `recompute([{severity:"critical",status:"open"}])` | `PASS` | 应报错/`FAIL`/`BLOCKED` |
| `recompute([{severity:"P0",status:"Open"}])` | `PASS` | 同上 |
| `evaluate`：`gemini` 报 `PASS` + 一条 `{"severity":"p1","status":"open"}` | `STAGE_PASS` | 同上 |
| `evaluate`：`gemini` 报 `PASS` + 一条 `status:"Open"` 的 P1 | `STAGE_PASS` | 同上 |
| `evaluate`：报告对象只有 `verdict/commit_sha/round_nonce`，无 `findings`/`checklist` 键 | `STAGE_PASS` | 应 `BLOCKED`（schema 层已拒，门禁层也应拒） |
| `evaluate`：`p2_reviewer_count=2` + 单家 `PASS_WITH_NITS(P2)` | `PAUSED_AWAITING_HUMAN` | AC-B0-G16 语义应为 `FIXING` |

- **影响**：单独复用门禁（B2 的"直接复用"，§5.9 明文）时，一份"格式合法但字段写歪"的报告会被判定为"无缺陷 → PASS"。前置条件是上游没跑 `validate_verdict`；但"门禁是唯一依据"这条要求本身就不该依赖上游顺序。
- **修复建议**：`recompute` 入口断言 `severity ∈ {P0..P3}`、`status ∈ {open,fixed,disputed,accepted}`，未知值 → `raise`/返回 `BLOCKED`（fail-closed）；`evaluate` 先 `schema.iter_errors` 一遍或至少 `assert isinstance(findings, list)`；删掉 `p2_reviewer_count` 参数（或改为不参与 `status_of`，只用于末尾"≥2 家"判定），使 AC-B0-G16 单一路径；两份 `recompute` 合并为 `batch0/scripts/lib/gate_core.py` 单一实现 + 一条一致性测试。

#### QA-12 B0-03~05 六项能力的自动化驱动大面积缺失（只有"探针+截图+dom"）
- **位置**：`batch0/scripts/`（现存脚本仅 `validate_verdict.py`、`gate_truth_table.py`、`evidence_manifest.py`、`make_fixtures.py`、`browser/launch_profile.py`、`desktop/probe_all.py`、`desktop/reopen_tabs.py`）；计划 §2.2 要求的 `browser/probe.py`、`send_review.py`、`extract_answer.py`、`concurrent_run.py`、`cli/run_muse.sh`、`run_codex.sh`、`make_material.py` 均不存在
- **问题**：桌面壳控制 API 只提供 `type/enter/key/eval/text/screenshot/probe`；**没有**附件上传（`DOM.setFileInputFiles` 或 `<input type=file>` 注入）、**没有**网络抓包/HAR（需 `Network.enable` + `Network.getResponseBody`/`Page` 事件）、**没有**"停止生成/操作栏出现"检测（R1）、**没有** `strip_code_fence`+校验串（R2/R3/R4）、**没有**流式静默窗口判定、**没有**锚点/字符数回读断言、**没有**超时/重试/`BLOCKED` 映射、**没有** `REVIEWER_ID` 回显解析。`probe_all.py` 本身也不含这些逻辑。
- **逐项判定**（对应 §4.2 / §4.5 / §4.7）：

| 能力（B0-03 A5~A14 / B0-04 / B0-05 差异项） | 当前能否自动化执行 | 缺口 |
|---|---|---|
| A3 登录态复用探针 | 部分（只覆盖 AUTH_OK） | QA-01/02 |
| A7 长材料纯文本粘贴 | 部分：`/type` 塞全文 + `/text` 可回读；无 `fill` 与 `insert_text` 两种方式对比记录、无发送前字符数断言、无 HAR 证明请求体 | QA-05 假发送；无 HAR；`insertText` 100KB 未实测 |
| A8 附件上传（1 文件 + 3 文件） | **不能** | 无上传接口；无 `file_chooser` 等价物 |
| A9 截断阈值逐档探测（8000→64000） | 部分：可逐档 `type`，但没有"AI 是否答对锚点"的自动化判定，无 `truncation-curve.csv` | 无锚点校验、无 `max_embedded_chars` 产出器 |
| A10 `is_complete()` R1~R4 | **不能** | 无 R1 停止按钮/操作栏检测、无 R2/R3/R4、无 3 组单测（正常/截断/生成中） |
| A11 超时/断线恢复（`BLOCKED/TIMEOUT_OR_NETWORK`） | **不能** | 无 `review_timeout_s` 计时器、无断网注入、无 `blocked_reason` 映射（探针也没有 `NETWORK_ERROR`，见 QA-02） |
| A12 会话保持 3 轮（`conversation_url` 不变） | **不能** | 无 `session.json`、无多轮脚本 |
| A13 人工接管 `handoff.md` | **不能** | 无 handoff 生成器、无 `NEEDS_HUMAN` 状态 |
| A14 `answer.raw.md` + sha256 原样存档 | **不能** | 无提取器；`dom.txt` 被截断到 20000 字符（`probe_all.py:65`）且无 sha256 |
| B0-06 A4/A5 身份断言 `REVIEWER_ID` | **不能** | 无 IDENTITY 校验，证据里 `identity.emails` 全为 `[]` |
| B0-06 A1/A7 隔离与内存采样 | 部分：`doubao-isolation-check.json` 是一次性手工产物（仓库内 grep `cookie_hashes` 无生成脚本） | 无脚本 → 不可回归；无 RSS 采样 |
| B0-06 A8 串号负例 | **不能** | 无 `IDENTITY_MISMATCH`（QA-02） |

- **影响**：B0-03~05 的 DoD（每张卡 6~8 条，其中 A7/A8/A9/A10/A11 都是硬性）当前**没有一条能被自动判定**；G0-2（P0 用例 100% PASS）、G0-10（通道容量）、G0-12（20 次连跑）都建立在这些能力之上。若现在开始"实测"，拿不到可入档的证据。
- **修复建议**：先补一个 `batch0/scripts/desktop/qa_desktop.py`（唯一控制客户端 + 断言库），在此之上按顺序补：`extract_answer.py`（R1~R4 + `strip_code_fence` + 锚点校验 + sha256）→ `send_review.py`（fill/insert_text 双路 + 发送前字符断言 + 可选 CDP HAR 落盘）→ `probe_states.py`（5 态 + IDENTITY 样本采集，写 `probe-<state>.json` + 截图）→ `capacity.py`（逐档截断曲线）→ `concurrency.py`（2+1 并发 + identity-check + RSS 采样）。每个脚本要求 `--json` 输出 + 非零退出码语义，供 CI 调用。

#### QA-13 导航白名单的**唯一**拦截点是 `will-navigate`，而控制 API 的 `/navigate` 绕过它；README 却写"受平台白名单约束"
- **位置**：`desktop/src/tabs.js:55-60`（`will-navigate` 才调 `hostAllowed`）、`main.js:115-118`（`t.webContents.loadURL(payload.url)` 直接加载，无 `hostAllowed` 检查）、`desktop/README.md:42`
- **问题**：Electron 官方类型定义原文（本机 `desktop/node_modules/electron/electron.d.ts:18695-18696`）：*"This event will not emit when the navigation is started programmatically with APIs like `webContents.loadURL` and `webContents.back`."* 所以控制 API 的 `navigate` 加载任意 URL 不受白名单约束；`setWindowOpenHandler`（`tabs.js:61-66`）内那行 `loadURL` 同理。
- **复现/验证**：代码 + 类型定义佐证；静态即可判定（未启动应用）。文档承诺见 `README.md:42`。
- **影响**：① 安全侧的 M-11 约束在"自动化通道"上不生效（该结论请与安全官交叉确认，属双方重叠区）；② **可测性**：白名单拦截类负向用例无法通过控制 API 触发（只能靠页面内 `<a>` 点击），意味着"关掉白名单会变红"这类对照实验没有自动化入口。
- **修复建议**：`navigate` 路由先 `if (!hostAllowed(payload.url, t.platform, t.extraHosts)) return send(400,{error:'host not allowed'})`；`setWindowOpenHandler` 里同样先判断再把请求交给 `tabs.create`/同一 view 的受控跳转；README 路由表补齐 `type/enter/key/probe/state`（当前缺 5 条）并把"受白名单约束"改为与实现一致。

---

### 🟡 P2

#### QA-14 探针结果不可审计：不返回 `hasInput/hasSend`/命中选择器，`probe.json` 不记录所用 `selectors`
- **位置**：`desktop/src/tabs.js:136-159`（JS 采集了 `hasPassword/hasInput/hasSend/text` 但只返回 `state/url/title`）、`batch0/scripts/desktop/probe_all.py:63,74-77`（入参选择器不写进 `probe.json`）
- **问题**：证据只能看到 `{"state":"AUTH_OK","url":…,"title":…}`，无法回答"AUTH_OK 是因为命中了 `#prompt-textarea` 还是命中了 `textarea` 兜底"、"`hasSend` 是否为真"。这也让 QA-01/02 类误判无法在事后取证。
- **修复建议**：`probe` 返回 `evidence` 子对象：`{matchedInput: "<第一个命中的 selector>", matchedSend: …, hasPassword, editable, textLen, httpStatus, lastError}`；`probe.json` 写入 `selectorsUsed` 与 `probe.evidence`。

#### QA-15 证据规范不一致（命名两套、时间无时区、未按 TC 归档、绝对路径、缺件）
- **位置**：`main.js:222-224`（smoke 写进 `baseDir`，需人工拷到 `batch0/evidence/desktop-shell/run-20261230-164229/`）、`batch0/scripts/desktop/probe_all.py:51-53,82`（`RUN-` + 本地时间无时区）、`evidence/desktop-shell/run-20261230-173142/doubao-isolation-check.json`（混在 smoke 目录）、`probe.json` 的 `"screenshot": "G:\\workbuddy\\…\\01-probe.png"`（绝对路径入库）
- **问题**：① 目录命名两套：`run-20261230-164229`（小写，smoke）vs `RUN-20261230-174405`（大写，probe）；计划 §2.2 规则 4 要求 `RUN-YYYYMMDD-HHMMSS` 且"同名 run 共用同一 run_id"；② `smoke-result.json` 用 UTC `…Z`，`probe-summary.json` 用本地时间 `2026-12-30T17:44:05`（无偏移）→ 跨证据对时差 8 小时；③ 证据挂在 `desktop-shell/` 而非 `evidence/TC-B0-xx/`（§2.2 布局），与用例号不可追溯；④ 缺 `env.md`、`console.jsonl`、`repro.sh`/脚本快照；⑤ `probe_all.py` 把 `.path` 原样写回 `probe.json`（机器相关绝对路径进了证据摘要）；⑥ smoke 证据是**人工抄写**（`--smoke` 不写 `evidence/`），违反 §2.3"证据必须由脚本产出"。
- **修复建议**：只保留 `RUN-YYYYMMDD-HHMMSS`；所有时间戳统一 `datetime.now(timezone.utc).isoformat()`；证据落 `evidence/TC-B0-xx/RUN-…/`（`probe_all.py` 加 `--tc TC-B0-12` 参数）；`probe.json` 只写相对路径；每次 run 自动写 `env.md`（Electron 版本、`app.getVersion()`、commit、OS、时区）+ `console.jsonl`（把主进程日志 tee 到文件）+ `cmd.txt`（命令行）。

#### QA-16 平台选择器与参数存在 3 份副本，且**没有任何脚本读取 yaml**
- **位置**：`batch0/platforms.yaml:11-47`、`batch0/scripts/desktop/probe_all.py:16-32`（硬编码 `SELECTORS`）、`desktop/src/platforms.js:12-93`（平台+hosts）；`batch0/config.yaml` 全文
- **问题**：`grep -rn "platforms.yaml\|config.yaml" batch0/scripts desktop/src desktop/package.json` **零命中**（pyyaml 已装但没被用）。`config.yaml` 里的 `review_timeout_s=300 / send_timeout_s=30 / quiescence_s=5 / answer_stable_s=3 / max_retries=2 / min_embedded_chars=8000 / concurrency=2` 全部是"文档参数"，无一处代码执行；`probe_all.py` 的选择器是 `platforms.yaml` 的手抄版。
- **影响**：改 `config.yaml` 不会改行为（§2.4 承诺"写死在 config.yaml"落空）；`platforms.yaml` 的 `measured.*` 回填后没有消费者；新增平台要改 3 处，与 ADR-B0-01"加平台零核心改动"矛盾；选择器漂移（yaml 与 probe_all 不一致时以哪个为准无法判定）。
- **修复建议**：定单一真源：`platforms.yaml` 由 Python 读（`probe_all.py`/`send_review.py`），`desktop/src/platforms.js` 只保留 `hosts/url/label` 或由构建期从 yaml 生成；`config.yaml` 由 `qa_desktop.py` 读入并**强制**传参（超时、档位、并发上限），并加一条断言脚本"config.yaml 每个 key 至少被一处代码引用"。

#### QA-17 `__pycache__` 未 ignore → 跑一次脚本就把 TC-B0-97 的"status 为空"断言打红
- **位置**：`batch0/.gitignore:1-7`（无 `__pycache__/`、`*.pyc`）
- **复现/验证**：本次跑 `python -m py_compile …` 后 `git status --porcelain` 出现 3 行：`?? batch0/scripts/__pycache__/`、`?? batch0/scripts/browser/__pycache__/`、`?? batch0/scripts/desktop/__pycache__/`（我已清理，工作树恢复干净）。
- **影响**：TC-B0-97（P0 安全负面）判据含"`git status --porcelain` 为空"；只要跑过任何 batch0 脚本并提交前没清理，该 P0 用例就会失败，且失败原因与安全无关 → 会诱导人"顺手 `git clean`"，从而破坏 §4.2 铁律 1（失败必须留痕）。
- **修复建议**：`batch0/.gitignore` 与根 `.gitignore` 都加 `__pycache__/`、`*.py[cod]`；TC-B0-97 的断言收窄为 `git status --porcelain -- batch0/evidence batch0/wt batch0/sandbox` 之类（或 `.gitignore` 加完后再断言全空）。

#### QA-18 版本标识不一致（schema 自称 1.0，README/计划称 v1.1 冻结）→ TC-B0-72 不可判定
- **位置**：`batch0/fixtures/verdict.schema.json:3,10`（`$id` = `verdict-1.0.json`、`x-schema-version` = `"1.0"`）；`batch0/README.md:36`（"Verdict Schema v1.1 冻结版"）；`docs/batch0-execution-plan.md:101`（G0-4 写 "`verdict.schema.json`（v1.1，含 `round_nonce`）"）；计划 §6.6 的 schema 本体与落盘文件一致（都是 `"1.0"`）
- **问题**：计划 §6.1 明确规定 `schema_version` 常量是 `"1.0"`，却在 G0-4/README 把该文件称为 "v1.1"（指文档版本，不是字段值）。TC-B0-72（P2）要求"检查 `verdict.schema.json` 含 `$id` 与 `version`，且与 `b0-freeze-manifest.json` 的 sha256 对应"——现在 `b0-freeze-manifest.json` **不存在**（`ls batch0/reports` 只有 evidence-manifest/risk-register/test-execution-record），`$id` 与文档命名也对不上。
- **修复建议**：统一称谓：文档写"Schema 文档 v1.1 / 字段 `schema_version = "1.0"`"；`b0-freeze-manifest.json` 在 B0-08 冻结时生成（含 schema sha256 + tag + commit + 参数快照）；TC-B0-72 的检查脚本化。

#### QA-19 依赖与可复现性：缺 `requirements.lock.txt`，README 未写 `pip install jsonschema`
- **位置**：`batch0/`（无 `requirements.lock.txt`，计划 §2.2 明文要求）、`batch0/README.md:8-28`（"一页跑通"直接从 `python batch0/scripts/make_fixtures.py` 开始）
- **问题**：`validate_verdict.py:15` 依赖 `jsonschema`（本机 4.26.0），未锁版本、README 未写安装步骤；`make_fixtures.py` 生成物依赖 random.seed（已固定，好）与文件写盘顺序。按 README 在干净机器上第 2 步就会 `ModuleNotFoundError`。
- **影响**：TC-B0-78（README 由第三方复现）按现状会 FAIL；`jsonschema` 大版本变化会改变 `err.validator` 命名，进而改变拒绝码排序（`_ERR_PRIORITY` 依赖 `type/required/pattern/...` 字面量）。
- **修复建议**：补 `batch0/requirements.lock.txt`（`jsonschema==4.26.0` 及其传递依赖）并在 README 第 0 步写 `pip install -r batch0/requirements.lock.txt`；CI 用该文件安装。

#### QA-20 缺少测试框架与 CI：所有"自检"都是脚本末尾 print + exit code
- **位置**：全仓（`grep -rn "unittest\|pytest\|vitest\|jest\|node:test" batch0/scripts desktop/src desktop/package.json` 零命中；`desktop/package.json:7-10` 只有 `start`/`smoke`；无 `.github/`）
- **问题**：单测是"同文件内 if/print"，失败只给一行 `MISMATCH` 无堆栈、无逐条报告、无法单独跑某条；`node --check` 是唯一 JS 静态检查；没有 lint、没有格式检查。
- **影响**：回归只能整体跑、定位慢；无法在合并前自动拦截；读者无法区分"没跑"与"跑了通过"。
- **修复建议**：Python 侧改 `pytest`（保留 `python batch0/scripts/gate_truth_table.py` 作为一键入口兼容验收脚本，内部调用 pytest 或保持 print 但补 `--verbose`）；JS 侧加 `node --test` 的 `test/*.test.js`（纯函数如 `hostAllowed` 可直接单测，不需 Electron）；CI（可先本地 `Makefile`/`npm script` 统一）串起：`py_compile` → `gate_truth_table` → `validate_verdict` → `evidence_manifest --verify` → `node --test` → `npm run smoke`（隔离 userData）。`hostAllowed` 目前零单测，是最容易回归的纯函数。

#### QA-21 Electron 侧的隔离断言缺失/不完整（cookie 之外）
- **位置**：`main.js:199-208`（只断言 partition 名称 + `example.com` cookie 隔离）；`tabs.js:38-38`（partition 由 accountId 拼出）；无"userData 不在仓库内/不是系统 Chrome 目录"的断言；`platforms.js` 的 `hosts` 无测试
- **问题**：① 设计 §2.1 声称 cookie/localStorage/IndexedDB/cache 全隔离，smoke 只验 cookie；② 计划 B0-06 A1 要求"三个 `user_data_dir` `resolve()` 后互不为父子 + 不在系统默认 Chrome 目录"，桌面壳下等价断言（`app.getPath('userData')`、`baseDir()`、`%LOCALAPPDATA%\Google\Chrome\User Data` 三者关系）**没有实现**；③ `baseDir()` 与 Electron `userData` 落在两个不同位置（`…/ai-devteam` vs `…/ai-devteam-desktop`），README 只说"Electron 的 userData"，没有可断言的绝对路径契约。
- **修复建议**：加一个 `batch0/scripts/desktop/assert_isolation.py`（或 smoke 增加 3 个 check）：打印并断言 `userData` 绝对路径、`baseDir()` 绝对路径、二者都 `not in repo.resolve().parents` 且都 `!= Chrome User Data`；再补 localStorage 隔离断言（A 标签 `localStorage.setItem('k','A')`，B 标签读不到）。

#### QA-22 隐藏标签的 `capturePage` 可能拿到空白/旧帧，且无校验
- **位置**：`tabs.js:101`（非活跃标签 `setVisible(false)`）、`tabs.js:120-125`（`capturePage()` 后 `toPNG()` 两次，字节数用第二次的长度）；`probe_all.py:66`（对所有标签截图，但只有 1 个是可见的）
- **问题**：`WebContentsView` 不可见时能否产出正确帧取决于合成器状态（Chromium 对不可见 `WebContents` 的 `capturePage` 常见返回空图或上一帧），代码没有任何像素/尺寸/非空校验，也不主动 `activate` 后再截。结果：`01-probe.png` 可能是纯色图或旧画面，而证据目录里看不出来。
- **置信度**：中（需在真机对非活跃标签截图并目视/读像素确认）。
- **修复建议**：截图前 `tabs.activate(id)`（或 `view.webContents.invalidate()` + 等待 `paint`）；`screenshot()` 校验 `img.isEmpty()`/尺寸>0，返回 `{path, bytes, width, height}`；`probe_all.py` 断言 `bytes > 1024` 且尺寸符合窗口大小，并把 `bytes/width/height` 写进 `probe.json`。另：`toPNG()` 调两次浪费（`tabs.js:123-124`），先 `const buf = img.toPNG()`。

#### QA-23 账号注册表：非原子写、损坏静默清空、同 id 跨平台复用不校验
- **位置**：`accounts.js:23-37`（`load` 解析失败 → 仅 `console.error` 后保持 `accounts:{}`；`save` 直接 `writeFileSync` 覆盖）、`accounts.js:43-55`（`ensure` 只在不存在时建条目，不比对 `platform`）
- **问题**：① 写到一半断电/两实例并发写 → `accounts.json` 截断，下次启动静默变空表，且下一次 `ensure` 会用空表覆盖原文件（丢失全部账号→partition 映射，等于"登录态还在但壳不知道有哪些账号"）；② 同一 `accountId` 先用于 `chatgpt` 再用于 `gemini` 不报错，两个不同平台共用一个 partition（违背"账号标识唯一"语义，也会让"串号负例"变得无法解释）。
- **修复建议**：`save` 用 `write temp + fs.rename`；`load` 失败时把坏文件备份为 `accounts.json.bad-<ts>` 并**拒绝写入**（`ensure` 抛错，提示修复）；`ensure` 若条目存在且 `platform` 不同 → 抛 `account id already bound to <platform>`；加 `accounts.json` 的单测（坏 JSON / 并发写）。

#### QA-24 renderer 活跃标签高亮不更新（`activeId` 不在广播里）
- **位置**：`main.js:44`（广播载荷 `{tabs, accounts}`，**无 `activeId`**）、`renderer.js:14`（用 `t.id === state.activeId` 判 active）、`renderer.js:33`（`state = {...state, ...data}` → `activeId` 永远是首次 `refresh()` 的值）
- **问题**：新建/切换标签后 `activeId` 不变，标签栏高亮恒定；用户会点错标签。`tabs.list()` 里其实每项有 `active` 字段（`tabs.js:84`），renderer 没用它。
- **复现/验证**：代码走查即可确定（首次 `refresh()` 时 tabs 为空，`activeId=null`，之后广播都不带 activeId）。
- **修复建议**：`broadcast()` 载荷加 `activeId: tabs.activeId`，或在 renderer 里用 `t.active` 判定；顺带 `refresh()` 加 `.catch` 避免未处理 rejection。

#### QA-25 同一标签无串行化，`probe` 的等待无超时（可挂死 HTTP 请求）
- **位置**：`tabs.js:131`（`await new Promise(r => wc.once('did-stop-loading', r))` 无超时、无 listener 移除）、`main.js:93-177`（每个请求独立 async 处理，无 per-tab 队列）
- **问题**：① 页面一直 loading（长轮询/流式响应/被拦截）时 `probe` 永久挂起 → `probe_all.py` 的 `urlopen(timeout=120)` 120s 后抛 `TimeoutError`，整趟 run 中断且没有 `probe-summary.json`；② 两个请求打同一 tab（例如编排器 ping `probe` 同时 `type`）会交错，结果不可复现；③ 每次 `probe` 挂的 `once` listener 若超时后仍挂着，会在下一次 `did-stop-loading` 时被误触发。
- **修复建议**：`Promise.race([loadDone, timeout(ms)])` 并把超时映射为 `NETWORK_ERROR`（或新 state `TIMEOUT`）；`once` 改 `once + finally removeListener`；引入 per-tab 串行队列（一个 `Map<tabId, Promise>` 链），并把"忙"状态在响应里显式返回（`409 busy` 或排队）。

#### QA-26 `validate_verdict.py` 细节缺陷：1 个不可达分支、编码/重复键、nonce 无账本、5 个拒绝码零覆盖
- **位置**：`validate_verdict.py:112-128`（SEM-1b 检查在 recompute 校验之后 → 不可达）、`:77`（`lstrip().startswith("{")` 不处理 BOM）、`:80`（`json.loads` 默认 last-wins 重复键）、`:98-99`（只比对本轮 nonce，无"已用过"账本）、`:20-38`（`EXPECTED_CODES` 17 条，缺 5 类）
- **复现/验证**（内存导入实跑）：

| 输入 | 实测 | 计划期望 |
|---|---|---|
| `verdict=PASS_WITH_NITS` + `findings=[]` | `SEMANTIC_VERDICT_RECOMPUTE_MISMATCH` | SEM-1b → `SEMANTIC_NITS_WITHOUT_NITS`（该分支**不可达**，`L126-128` 死代码） |
| 带 UTF-8 BOM 的合法 JSON | `NOT_JSON` | 应 `PASS`（或先 strip BOM） |
| `"verdict":"PASS"` 之后再写一个 `"verdict":"FAIL"` 的重复键文本 | 按最后一个键解释 | 应显式拒绝重复键 |
| `verdict=PASS` + `checklist` 有 `FAIL` | `SEMANTIC_INTERNAL_CONTRADICTION` ✅ | ✅（但**17 条反例里没有这一条**，分支零覆盖 → TC-B0-95 无夹具） |
| `verdict=FAIL` + `findings=[{status:"disputed",severity:"P1"}]` | `SEMANTIC_FAIL_WITHOUT_DEFECT` | 文档未定义（建议在 §6.2 写明：disputed 不算 open；或允许 FAIL+disputed） |

  零覆盖分支清单：`SEMANTIC_INTERNAL_CONTRADICTION`、`DUPLICATE_FINDING_ID`、`BINDING_MATERIAL_MISMATCH`、`SEMANTIC_NITS_WITHOUT_NITS`、`SCHEMA_CONST_ERROR`（`schema_version="1.1"` 实测返回此码，但 §6.5 的拒绝码枚举里没有它）。
- **修复建议**：把 SEM-1b 检查移到 recompute 之前（或删死代码并在文档注明"PASS_WITH_NITS 无 nit 归入 SEM-10"）；`text.lstrip('\ufeff \t\r\n')`；`json.loads(text, object_pairs_hook=…)` 检测重复键（`parse_constant` 拒 `NaN`）；SEM-9 加 `used_nonces` 账本（文件/DB），复用 nonce 直接 `BINDING_NONCE_REPLAY`；补 5 条反例夹具（`INV-18`~`INV-22`）并把 §6.5 表格补上 `SCHEMA_CONST_ERROR`/`SCHEMA_VALIDATION_ERROR`。

---

### 🟢 P3 / 建议

#### QA-27 运行期临时文件被 git 跟踪；`launch_profile.py` 用 `assert` 做安全断言（`-O` 会失效）
- **位置**：`batch0/tmp/close-login.flag`、`batch0/tmp/login-status.json`（`git ls-files` 命中，文件内含 `C:\Users\Administrator\…` 绝对路径）；`batch0/scripts/browser/launch_profile.py:29-40`（`assert_isolation` 全用 `assert`）、`:51`
- **问题**：① 每次 `launch_profile.py` 运行都会改脏工作区（`login-status.json` 是跟踪文件），并把本机路径写进版本库；② `python -O` / `PYTHONOPTIMIZE=1` 下所有 `assert` 被剥离 → **隔离断言静默消失**，正是 §4.17 假绿灯条例要防的形态（"关掉保护仍通过"）。
- **修复建议**：`batch0/tmp/` 加进 `.gitignore` 并 `git rm --cached`；`assert_isolation` 改为显式 `if not cond: raise SystemExit(...)`（或 `RuntimeError`），并在 README 注明"禁止用 `-O` 运行"。

#### QA-28 控制 API 健壮性小项
- **位置**：`main.js:95`（401 响应无 `content-type`）、`main.js:99`（`body += chunk` 无上限）、`main.js:94-95`（`auth !==` 非常量时间比较）、`main.js:96`（`new URL(req.url, …)` 在 `try` 之外）、`main.js:107`（`payload.platform` 非法/缺 `accountId` 时 500）
- **问题/建议**：加 body 上限（如 8MB，超出 413）；`401` 带 `content-type: application/json`；`crypto.timingSafeEqual` 比较 token；`new URL` 移进 `try`；`/tabs` 缺参返回 400；`req.setTimeout` 防止半开连接（本地仍应设）。均不影响功能，但能让脚本的失败语义更干净。

#### QA-29 代码异味（低风险，可在补测试时顺手改）
- `recompute` 在 `validate_verdict.py:43-53` 与 `gate_truth_table.py:14-23` 各一份 → 抽公共模块（QA-11 已列，此处仅记）；
- `tabs.js:123-124` `img.toPNG()` 调两次；
- `tabs.js:70` `create()` 里 `activate()` 已调 `onChange`，`create` 末尾 `:76` 又调一次 → 每次新建广播两次（`main.js:65-67` 再 `broadcast` → 三次）；
- `tabs.js:39` tab id 4 字节随机、`Map.set` 前无碰撞检查（理论概率低，但 id 被外部（证据/日志）引用，最好加 `while (this.tabs.has(id)) id = …`）；
- `tabs.js:120-125` `screenshot(id, filePath)` 不校验 `filePath` 是否存在/为空（`writeFileSync(undefined)` → 500），也不建目录；
- `main.js:33-38` 只监听 `resize`，未处理 `maximize`/`enter-full-screen` 下的布局刷新（Windows 上 `resize` 会触发，通常够用；建议加 `resized` 一次性的兜底）；
- `main.js:199` smoke 的 `ok('two_tabs_same_platform', a.platform === b.platform)` 断言过于显然（同一次调用必相等），只是形式断言，建议删掉或改为断言"同平台不同 partition"。

---

## 4. 测试覆盖矩阵

### 4.1 模块 × 现有验证手段 × 缺口

| 模块 | 现有验证手段 | 实际覆盖 | 主要缺口 |
|---|---|---|---|
| `main.js` 控制 API（11 路由） | smoke 只打 `/health`（200 + 401）；人工 curl（无脚本固化） | 2/11 路由，1 种失败码 | 其余 9 路由 0 断言；400/404/409 路径 0 断言；并发/超时 0 断言 |
| `main.js` `--smoke` | 自检 5 项，证据 `smoke-result.json` | 5 项中 3 项（空转可过） | 见 QA-06；无退出码断言测试；无隔离 |
| `tabs.js` create/close/activate | smoke（两标签）；人工 | 主干部分 | 关闭后资源释放、closing 期间操作、activeId 转移（active 关闭后选第一个，无测试） |
| `tabs.js` 导航白名单 | 无 | 0 | `hostAllowed` 零单测；`will-navigate`/popup 行为零测试 |
| `tabs.js` probe 五态 | `probe_all.py` 实测 4 个 AUTH_OK | 1/5 态、1 个平台各 1 次 | 4 态无样本；IDENTITY_MISMATCH 无实现；无"关掉保护会变红"对照 |
| `tabs.js` screenshot | `probe_all.py` 4 张 PNG | 产出存在 | 无空图/尺寸校验；隐藏标签未验证 |
| `platforms.js` | 无 | 0 行 | `hostAllowed`（协议、内网、子域、about:、AUTH_HOSTS）完全无测试 |
| `accounts.js` | 间接（smoke 创建账号） | 仅"能建" | 坏 JSON、并发写、跨平台复用、ID_RE 边界 |
| `renderer.js`/`newtab.js` | 人工 | UI 手工 | 无自动化（可接受，但 activeId bug 说明手工也没看） |
| `validate_verdict.py` | `validate_verdict.py` 自跑 4+17 | 12/16 拒绝码分支 | 5 个分支零覆盖（QA-26）；无 CLI 退出码测试；BOM/重复键 |
| `gate_truth_table.py` | 自跑 16+5 | §5.9 的 16 行 + 5 约束 | charter §5.1 规则 6/9 未覆盖；期望值内嵌；mutation 无 |
| `evidence_manifest.py` | 自跑 verify | missing/changed 检测 | ADDED 不计失败（QA-09）；空目录/新机器路径未测 |
| `make_fixtures.py` | 自跑 + `anchors.json` | 生成物存在（2714 行 / 106945 字节） | 无"重跑两次字节一致"的自动化断言（TC-B0-64 要求可重放）；`anchors` 抽样逻辑无断言 |
| `launch_profile.py` | 无（人工运行） | 人工 | `assert` 可被 `-O` 剥离；`--close-flag` 流程无测试；Playwright 路径已被 ADR-009 取代但仍留 |
| `probe_all.py` | 一次成功运行（证据在） | 正常路径 | 异常路径（单 tab 失败即整趟中断）、无 `--tc`、无 `selectors` 落盘、无重试 |
| `reopen_tabs.py` | 无 | 人工 | 固定 `sleep 6` 无条件等待（无等待条件）→ 抖动；无错误处理 |
| 并发/资源（B0-06） | `doubao-isolation-check.json`（一次性手工产物，无脚本） | 2 个豆包账号的 cookie 哈希不同 | 无脚本、无 RSS/进程数、无 `IDENTITY`、无 15 次交叉矩阵、无崩溃隔离 |
| CI | 无 | — | 无 `.github/`、无 runner、无 lint |

### 4.2 B0-03~05 六项能力可执行性（一句话版）
> 结论：**六项里只有"长材料纯文本粘贴"能跑通半程（type+text 可读回），且其"发送成功"断言不可信（QA-05）**；"回答提取/截断判定/超时恢复/身份回显"无任何实现，"附件上传"无接口。详见 QA-12 表。

### 4.3 五态探针判据对照（计划 §3 B0-03 A4 vs `tabs.js:128-159`）

| 态 | 计划判据 | 代码 | 可达性 | 结论 |
|---|---|---|---|---|
| `AUTH_OK` | 其余皆否 且 输入区 `is_editable()` | `hasInput` 存在性 | 可达（含**未登录页**） | 判据偏弱（QA-01） |
| `AUTH_EXPIRED` | URL 含 `/auth/` 或登录主按钮 | URL 两段正则 + 文本前 300 字 + `hasPassword`，且 `&& !hasInput` | 部分 | 判据被输入框反向压制（QA-01） |
| `CHALLENGE` | 固定短语 / 滑块 | 4000 字全文 `/challenge/` 等 | 可达（易误报） | 过宽（QA-02） |
| `UI_CHANGED` | 输入框**或**发送按钮全失配 | 只看输入框 | 可达 | 漏 send（QA-02） |
| `NETWORK_ERROR` | HTTP≥400 或 goto 抛错 | 仅 JS 执行抛错 | **基本不可达** | 未实现（QA-02/08） |
| `IDENTITY_MISMATCH`（TC-B0-15） | 需返回并拒绝继续 | 无 | **不可达** | 未实现（QA-02） |

---

## 5. 对 G0-1~G0-13 的当前满足度预估

> 判定人按计划 §1.3；"可判定"指**当前就能给出证据的**。

| # | 条件（摘要） | 现状 | 依据/证据 | 预估 |
|---|---|---|---|---|
| G0-1 | 8 张卡 DoD 全真、记录为 DONE | ✗ | `reports/test-execution-record.md:36-46`：B0-01/02/03/04/05/06/07 全 BLOCKED，B0-08 部分 | **未满足**（0/8 DONE） |
| G0-2 | P0 用例 100% PASS、FAIL=0 | ✗ | 79 条里已执行 6 条（TC-70/71/73/77/107/108），其余 NOT RUN/BLOCKED | **未满足** |
| G0-3 | 可用性 15 + 安全 10 负面用例全过 | ✗ | 无一条真实网页负面用例执行；探针对应保护 P-01/P-02/P-03/P-04 未验证 | **未满足** |
| G0-4 | schema 冻结 + 4/4 合法 + 17/17 反例 | ◐ | 脚本实跑 `4/4 PASS · 17/17 REJECTED`；但 `b0-freeze-manifest.json` 不存在、schema 版本称谓不一致（QA-18）、5 个拒绝分支零覆盖（QA-26） | **部分**（脚本层通过，冻结层缺） |
| G0-5 | 门禁真值表 16/16 且按 findings 重算 | ◐ | `16/16 MATCH`；但 charter §5.1 规则 6/9 未覆盖（QA-10）、fail-open 路径（QA-11）、无 mutation（§4.17 必做 #6/#7 缺） | **部分**（需补 2 单测 + 修 fail-open） |
| G0-6 | Gemini+ChatGPT 两份报告 PASS/PASS_WITH_NITS 且 P0=P1=0 | ✗ | 无 `reviews/round-1/` | **未满足** |
| G0-7 | 两份报告 `commit_sha`/`material_sha256` 对冻结 tag | ✗ | 无 tag、无 freeze manifest、无报告 | **未满足** |
| G0-8 | 8 条 Q 结论 + R0-01~11 字段齐全 | ◐ | `risk-register.md:9-21` R0-01~R0-13 字段齐；8 条 Q 结论未产出（§1.2） | **部分**（待 Q 结论） |
| G0-9 | B0-01/02 各 3 连跑 ≥2 成功 | ✗ | `muse`/`codex` 未安装（R0-08） | **未满足** |
| G0-10 | ≥1 条通道实测上限 ≥2200 行/≥100KiB 且非 silent | ✗ | 无 `channel-capacity.csv`；附件通道无接口（QA-12） | **未满足** |
| G0-11 | ≥2 required 审查者召回/误报/一致率达标 | ✗ | 未测 | **未满足** |
| G0-12 | ≥2 家 20 次无人工 + 解析 ≥90% + p50 ≤8min，或已按 K1 改判 | ✗ | 无 20 次连跑；无 p50 计时；仅 4 次探针 | **未满足** |
| G0-13 | 安全 S0 全过 + K1~K4 裁决 | ✗ | 无 signoff、无 S0 实测 | **未满足** |

**小结**：`G0 = AND(13)` → **当前不可能为真**；可从"未满足"推进到"满足"的自动项是 G0-4 / G0-5，其余 11 条都需要真实账号 + 补自动化脚本之后才能判定。也就是说：**现在的阻塞点不是"桌面壳能不能开"，而是"能不能产出可被 G0 采信的证据"。**

---

## 6. 质量风险清单与建议修复优先级

| 序 | 风险 | 关联 | 概率 | 影响 | 建议动作 |
|---|---|---|---|---|---|
| R-01 | 未登录/过期会话被判 `AUTH_OK`，把过期会话当有效送审，TC-B0-13/14 假绿灯 | QA-01/02/14 | 高（判据如此） | 极高（P0 负面失效，G0-3 崩塌） | **立刻**：改 AUTH_EXPIRED 判据 + 采一条登出态负样本；在登出态跑一次 probe 留证 |
| R-02 | 现在就拿现有代码去跑 B0-03~05 → 只能得到 AUTH_OK + 截图，六项能力结论全是"未验证"，返工重采 | QA-12 | 高 | 高（浪费 2 机时 + 证据作废） | **先补 `qa_desktop.py` 客户端 + `extract_answer`（R1~R4）+ 发送前字符断言**，再动真实账号 |
| R-03 | 跑 `smoke` 打断正在进行的采集 / 污染账号表 | QA-03/04 | 中高（用户会顺手跑） | 高 | 加 `--smoke` 隔离 userData + 已有活跃 control.json 时拒绝启动 |
| R-04 | 证据冻结可被"追加"绕过；README 顺序把校验中和 | QA-09 | 高（已实测 17 ADDED OK） | 高（评审拿到自证清单） | 立刻改 `verify` 把 ADDED 计入失败；改 README 顺序；重新 `--generate` 一次并提交 |
| R-05 | 门禁 fail-open（大小写/未知枚举/缺键 → PASS）+ 真值表期望值内嵌 | QA-10/11 | 中（需绕过 validate 直接调门禁） | 高（B2 复用即继承） | 门禁入口加枚举断言；抽 `gate_core.py`；期望值外置 JSON；补 AC-G17/G18 |
| R-06 | `--smoke` 空转通过 + 覆盖不足 → 回归靠人肉 | QA-06 | 中 | 中高 | 补到 12~15 条离线断言（含本地 `data:` 页 type/enter/probe/截图） |
| R-07 | 控制 API 语义（恒成功/500）让编排器误判步骤成功 | QA-07 | 中 | 中高 | 返回码分级 + 404/400 |
| R-08 | 生命周期事件缺失导致崩溃/断网静默，TC-B0-40/42/18 无据 | QA-08 | 中 | 中高 | 挂 5 类事件 + `describe.error` |
| R-09 | `control.json` 陈旧/多实例 → 脚本操作到错误实例 | QA-04 | 中 | 中 | 单实例锁 + pid 存活校验 + 原子写 |
| R-10 | `insertText` 100KB 在真实编辑器不生效（假发送） | QA-05 | 中（未实测） | 中高 | 加字符回读断言；先在小样本（1KB/8KB/64KB/106KB）测一次耗时与成功率 |
| R-11 | 隐藏标签截图空白 → 证据"有文件但看不出来" | QA-22 | 中 | 中 | 截图前 activate + 校验字节/尺寸 |
| R-12 | 配置三处漂移（yaml / probe_all / platforms.js） | QA-16 | 高（必然漂） | 中 | 单一真源；yaml 被脚本读取 |
| R-13 | 无 CI/无测试框架 → 变更无拦截 | QA-19/20 | 高 | 中 | 至少先给纯函数（`hostAllowed`、`recompute`、validate）加 pytest/node:test |
| R-14 | 依赖未锁 / `__pycache__` 打红 TC-B0-97 | QA-17/19 | 中 | 中 | 补 requirements.lock.txt + .gitignore |
| R-15 | 账号表损坏静默清空 | QA-23 | 低中 | 中高 | 原子写 + 坏文件保留 |
| R-16 | 文档与实现不一致（navigate 白名单、路由表、schema v1.1） | QA-13/18 | 高 | 中 | 与产品/安全官同步改 README/schema 标注 |

### 6.1 建议修复顺序（按"解锁 G0 的速度"排）

**第 0 批（半天内，不改行为只补证据卫生，任何人可做）**
1. QA-09：`evidence_manifest.py --verify` 把 ADDED 计入失败；README 顺序改为"先 verify"；重跑一次 `--generate` 并提交。
2. QA-17：`.gitignore` 加 `__pycache__/`、`*.py[cod]`；QA-27 `git rm --cached batch0/tmp/*` + ignore。
3. QA-19：补 `batch0/requirements.lock.txt`，README 第 0 步写安装。
4. QA-24：`broadcast()` 带 `activeId`（1 行改动，修 UI 高亮）。

**第 1 批（1~2 天，桌面壳质量门与探针正确性——决定 B0-03~05 能不能"真跑"）**
5. QA-01 + QA-02 + QA-14：重写 `probe` 判据（AUTH_EXPIRED 优先、`is_editable`、`hasSend`、`NETWORK_ERROR` 由 `did-fail-load` 驱动、`IDENTITY_MISMATCH`），返回 `evidence` 字段；补 5 态真实样本各 1 次（DoD B0-03#1）。
6. QA-08：挂生命周期事件 + `describe.error/crashed`。
7. QA-05：`type` 改 `{selector,text}` + 回读断言；`enter` 后校验。
8. QA-07：路由返回码分级（404/400/409/500）。
9. QA-03 + QA-04：`--smoke` 隔离 + 单实例锁 + `control.json` 生命周期 + 脚本 pid 校验。
10. QA-06：smoke 扩到 12~15 条离线断言（含 `data:` 页与本地 `about:blank`，强制 `--smoke` 前不依赖外网）。

**第 2 批（2~3 天，把 B0-03~05 六项能力的自动化补齐）**
11. QA-12：`qa_desktop.py`（统一客户端）→ `extract_answer.py`（R1~R4 + `strip_code_fence` + sha256 + 锚点）→ `send_review.py`（fill/insert_text 双路 + 字符数断言 + 可选 HAR）→ `capacity.py`（逐档曲线）→ `concurrency.py`（2+1 + identity + RSS）。
12. QA-16：`platforms.yaml` 单一真源，`config.yaml` 强制被读。
13. QA-21：Electron 侧隔离断言 + localStorage 断言。
14. QA-15：证据目录/命名/时间戳/归档统一（`--tc`、UTC、相对路径、env.md、console.jsonl）。

**第 3 批（可与第 2 批并行，门禁与验证器的加固）**
15. QA-11 + QA-10：门禁枚举断言 + `INCOMPLETE_REVIEW_ROUND` + required 归一化 + 2 条单测 + 期望值外置 + `mutation-*.log`（§4.17 必做 #5/#6/#7 可由本批直接产出）。
16. QA-26：validator 5 条新反例 + BOM/重复键/nonce 账本 + 删死代码。
17. QA-20：pytest / node:test 骨架 + 一个本地 `check.sh`（串起全部确定性脚本）。

**第 4 批（收尾）**
18. QA-13 / QA-18 / QA-22 / QA-23 / QA-25 / QA-28 / QA-29：文档对齐、截图校验、账号表原子写、per-tab 串行与超时、API 小项、代码异味。

### 6.2 CI 可行性说明（哪些能进 CI、哪些必须人工）
- **可进 CI（无显示器、无外网）**：`py_compile` + `validate_verdict` + `gate_truth_table` + `evidence_manifest --verify`（空 evidence 时应 FAIL，作为"证据未打包"信号）+ `node --check` + `node --test`（`hostAllowed` 等纯函数）+ `npm run smoke`（`show:false`，Windows runner 可用；断言需先隔离 userData 并只用 `about:blank`/`data:` 页）。`launch_profile.py`、`probe_all.py` 依赖真实登录态 → **不进 CI**。
- **必须 `[MANUAL]`（合法，按计划标注）**：首次登录（TC-B0-10，三平台各一次）、验证码/风控接管（TC-B0-16）、登录过期构造（TC-B0-13 需人工点退出）、跨账号串号负例的构造（TC-B0-15 需人工确认目标 profile）。
- **当前仍属"不可确定断言"（假绿灯高危）**：① AUTH_OK 之上的所有结论（因 QA-01）；② "发送成功"（QA-05）；③ "截图有效"（QA-22）；④ "证据清单通过"（QA-09）；⑤ "门禁通过"（QA-11 的 fail-open 组合）；⑥ "隔离通过"（只验 cookie，QA-21）。这 6 类在各自发现修掉之前，**任何据此得出的 PASS 都不应计入 G0**。

---

## 附：本次审查的"未做/未能验证"声明（避免本报告自身成为假绿灯）
- 未启动 Electron 应用、未做任何运行期实测（按任务约束）：QA-01、QA-05、QA-22 涉及运行行为的结论标了置信度，需在登出态/真实长文本/后台标签三种条件下各实测一次后闭合。
- 未读取 `batch0/evidence/desktop-shell/RUN-20261230-174405/*/01-probe.png` 的像素（未打开图片），因此"截图是否有效"仅从代码判断，未对既有 4 张 PNG 作目视核验。
- `batch0/reports/test-execution-record.md` 中 TC-B0-70/71/73/77/107/108 的 PASS 我复核了脚本输出（全部复现通过），但**未**复核其与 `evidence/TC-B0-*/run-*/` 文件的对应关系是否逐字节一致（`validate.log` 内容未与本次实跑输出 diff）。
- 安全维度（token 比较、CSP、`file://`、注入面等）主要归 `gstack-security-officer`，本报告只在 QA-13/28 两处点到与测试可测性相关的部分，最终以安全官结论为准。

---

## 附录 B · 跨评审合入与更正（2026-12-31 晚，收到产品/安全两份报告后追加）

> 来源：`gstack-product-reviewer` 消息（B0 基线未按 ADR-009 修订、PRD-06 能力缺口、B0-06 半份证据、reopen_tabs 污染、账号命名）与 `gstack-security-officer` 消息（navigate 绕过白名单、`will-redirect`/下载/权限未注册、manifest 假绿灯、recompute 默认口径不一致、partition 漂移）。
> 以下为**追加发现**（QA-30 起）与**两处事实更正**；正文 QA-01~29 不撤不改。

### B.1 追加发现

#### QA-30（P0，与 QA-13 合并升级）导航白名单在控制 API 上形同虚设 → `file://` 可读本地文件
- **位置**：`desktop/src/tabs.js:72-75`（`POST /tabs` 带 `url` 直接 `loadURL`）、`main.js:107`、`main.js:117`；`tabs.js:55-60` 只在 `will-navigate` 上校验
- **核实**：本机 Electron 45.8.3 自带 `electron.d.ts:18695-18696` 原文"will-navigate … will not emit when the navigation is started programmatically with APIs like `webContents.loadURL`"。**安全官已确认 `file://` 可被 `loadURL` 接受** → 配合 `/text` 即任意本地文件读取（安全官定级 P0）。QA 侧据此把 QA-13 从"文档不符+可测性"升级为 P0，并**必须新增 3 条负向 TC**：
  - `TC-B0-QA-A` `navigate_to_evil_blocked`：`POST /tabs/:id/navigate {"url":"https://example.com"}` 必须 4xx 且标签 URL 不变；
  - `TC-B0-QA-B` `navigate_file_protocol_blocked`：`file:///C:/Windows/win.ini` 必须 4xx；
  - `TC-B0-QA-C` `navigate_to_evil_blocked` 的 **mutation 对照**：注释掉 `hostAllowed` 调用后 A/B/C 必须变红（§4.17 必做），否则该组不计入 G0-3。
- **修复**：`POST /tabs` 与 `/navigate` 在 `loadURL` 前显式 `hostAllowed()`；`hostAllowed` 拒绝 `file:`/`http:`/内网（现已写，但从未被调用）。

#### QA-31（P1）`will-redirect`、下载、权限三类保护完全未注册（"默认通过"类）
- **位置**：`desktop/src/tabs.js:41-66`（只挂 `will-navigate` + `setWindowOpenHandler`）；全仓 grep：`will-redirect`、`will-download`、`setDownloadPath`、`setPermissionRequestHandler`、`setPermissionCheckHandler` **零命中**（本次复核 grep 确认，只剩 `setWindowOpenHandler` 一处）
- **影响**：① 首跳在白名单内、服务端 302 到外部域无人管（需 `redirect_to_evil_blocked` 用例）；② 未注册 `setPermissionRequestHandler` 时 Electron 默认放行 media/geolocation/notifications/display-capture 等权限 → 页面可静默取麦克风/摄像头/通知，属 §4.2 铁律 2 的"默认通过"形态，不是普通缺陷；③ 下载无 `will-download` 拦截、无固定下载目录 → M-11"下载目录固定 + 自动下载关闭"实现为 0。
- **需补 TC**：`redirect_to_evil_blocked`；`download_blocked_or_fixed_dir`（断言 `will-download` 被 `preventDefault` 或落固定目录）；`permission_request_denied`（`/eval` 触发 `navigator.geolocation.getCurrentPosition` 或 `Notification.requestPermission` 必须被拒）；三条均配 mutation 对照。
- **修复**：`view.webContents.on('will-redirect')` 调 `hostAllowed` + `preventDefault`；`session.setPermissionRequestHandler((wc, perm, cb) => cb(false))` 与 `setPermissionCheckHandler(() => false)`；`session.on('will-download', (e, item) => { e.preventDefault(); })`（或转存到固定目录并记录）。

#### QA-32（P1）`reopen_tabs.py` 会把 smoke 测试账号当真实账号重开 → 复现脚本被测试污染
- **位置**：`batch0/scripts/desktop/reopen_tabs.py:25-31`（遍历 `accounts.json` 全部条目，无过滤）
- **问题**：`--smoke` 写入的 `smoke-a/smoke-b`（证据 `run-20261230-173142/smoke-result.json` 显示当时 accounts=3）会被 `reopen_tabs.py` 当成真实账号各开一个 chatgpt 标签，接着 `probe_all.py` 会把它们作为"账号"抓图入证据 → 证据里混入无登录态的 smoke 标签，`AUTH_OK/AUTH_EXPIRED` 统计失真。
- **修复**：`reopen_tabs.py` 加 `--exclude '^smoke-'` 默认值并与 `--smoke` 隔离 userData 一并生效（QA-03）；`probe_all.py` 跳过 `smoke-*` 且把"参与 probe 的账号清单"写进 `probe-summary.json`。

#### QA-33（P2）重启后标签不恢复：TC-B0-12「关浏览器→重开→AUTH_OK」在桌面壳下缺一步
- **位置**：`desktop/src/main.js:229-242`（`whenReady` 只建窗、建 `TabManager`、起控制 API，无任何读回上次标签的逻辑）；`accounts.js` 只存账号不存标签
- **问题**：登录态确实按 partition 持久（`RUN-20261230-174405` 三平台 AUTH_OK 已证），但**重开后窗口是空的**，必须人工再点 ＋ 或跑 `reopen_tabs.py` 才有标签。计划 TC-B0-12 的"重开 → `probe.py`"因此隐含了一个"重建标签"的人工步骤，而这一步没写进任何文档、也没有脚本与证据。
- **修复**（二选一，写进 B0-PLAN v1.3）：① 壳持久化 `tabs.json`（accountId/platform/url），启动时自动重开；② 或把 `reopen_tabs.py` 定为 TC-B0-12 的正式步骤，改用"轮询直到 `loading=false`"的等待（替换 `time.sleep(6)`，见 QA-12 表），并落 `reopen.log` + `probe-after.json`。

#### QA-34（P2）账号注册表与 partition 目录已经漂移（6 vs 4），且无对账/清理路径
- **位置**：`desktop/src/accounts.js`（无 `remove()`、无对账）；实测：`%APPDATA%\ai-devteam-desktop\Partitions\` 下有 6 个目录 `acct-1835205 / acct-5205 / acct-hyil5078 / acct-pdszxh / acct-smoke-a / acct-smoke-b`，而 `%LOCALAPPDATA%\ai-devteam\accounts.json` 只有 4 条（5205 / 1835205 / pdszxh / hyil5078）
- **事实说明（对正文 QA-03 的补充，不是更正结论）**：smoke 确实把 `smoke-a/smoke-b` 写进了注册表（证据 accounts 2→3）；之后**注册表被人工清理掉了**，但两个 `acct-smoke-*` 分区目录与其中的 cookie/存储**仍留在 userData 里**——这正是"没有删除路径、只能手删且删不干净"的实证。
- **影响**：① 账号表与磁盘状态不一致，`reopen_tabs`/审计无法只信其一；② 任何"清理测试污染"的操作都是手工且不可追溯；③ 与安全官"partition 名只看 accountId、跨平台共用"（本报告 QA-23）叠加，会让"哪些目录属于哪个平台"无法从磁盘自证。
- **修复**：`accounts.js` 加 `remove(accountId)` 并同步"提示手删 partition 目录"；加 `batch0/scripts/desktop/assert_registry.py`：`set(清单) == set(Partitions 下 acct-*)`，不等即 FAIL 并列出孤儿目录；`--smoke` 改用隔离 userData 后此漂移自然消失。

#### QA-35（P2）证据目录里躺着一份**有效控制 token**（`control.json`），建议清理 + manifest 内容扫描
- **位置**：`batch0/evidence/desktop-shell/run-20261230-164229/control.json`（`port:50541`、`token: fdd367…b4`，48 hex，对应 pid 9488 的一次真实运行）
- **事实更正（对安全官"已被打进 manifest"这一句）**：我复核了冻结清单 `batch0/reports/evidence-manifest.json` 的 6 条记录（T0 三件 + TC-B0-70/73/77），**`control.json` 不在其中**——它是 `--verify` 报出的 17 个 ADDED 之一（见 QA-09）。因此该文件是"在证据目录里、不受冻结清单约束、且被 verify 判 OK"的状态，风险成立但路径不同。
- **修复**：删除该文件（或只保留 `{"port":0,"token":"<redacted>","pid":…}`），`evidence_manifest.py` 加内容扫描（`token`/`Bearer`/`sk-`/`password` 命中即 FAIL）后再重新冻结；`--smoke` 改为把 `control.json` 写进隔离 userData，证据目录不再落明文 token。

#### QA-36（P2）`validate_verdict.py` 与 `gate_truth_table.py` 的 `recompute` 默认口径不一致
- **位置**：`validate_verdict.py:119`（`recompute(findings)` 不传参 → `p2_reviewer_count=1, must_fix=False` 写死）；`gate_truth_table.py:60-61`（按 round 的 `p2_reviewer_count`/`p2_must_fix` 传入）
- **影响**：同一份 "仅 P2 + Contract 标 must-fix" 的报告，验证券器按 `PASS_WITH_NITS` 放行、门禁按 `FAIL` 拒绝 → 两边给出不同 verdict（安全官已点出）。叠加正文 QA-11（两份 `recompute` 各自实现），属于同一处缺陷的三个侧面。
- **修复**：抽 `gate_core.recompute`，`must_fix` 与 `p2_reviewer_count` 由调用方**显式**传入（默认值不允许），并加一条"validator 与 gate 对同一 6 组输入结论一致"的一致性测试。

#### QA-37（P2）B0 基线未按 ADR-009 修订 → 桌面壳证据在 G0 里无判据可落
- **依据**：`docs/batch0-execution-plan.md` 正文仍是 Playwright/`browser-profiles` 口径（本人审查时已注意到 QA-15 的"证据挂在 desktop-shell/ 而非 TC-B0-xx"、QA-12 的"脚本骨架 vs 计划 §2.2 清单"两处现象，产品评审给了根因）；旧文 B0-03 A1 的通过标准（`browser-profiles/chatgpt/` 非空 + env.md 记 profile 绝对路径）、A8 附件上传、DoD#8 的 `network.har` 在壳里**都不成立**。
- **QA 口径（与产品评审一致，建议 team-lead 采纳）**：在 `B0-PLAN v1.3` 出来前，`batch0/evidence/desktop-shell/**` 一律标 **exploratory（探索性）**，**不计入 G0-2 / G0-3**；本报告的 G0 预估表保持"未满足"，不因这批证据上修。v1.3 至少需覆盖：① B0-03 A1 改为"壳内标签 + partition 目录存在且非空 + `env.md` 记 `userData`/`baseDir` 绝对路径"；② A8/HAR 改为"附件通道不可用时的降级结论 + CDP Network 抓包替代 HAR"；③ 补 A14 的 20000 字截断问题（正文 QA-12）；④ 写死 TCP 0 / 端口随机 + `control.json` 交接方式；⑤ 新增 TC-B0-QA-A/B/C（QA-30）与 redirect/download/permission（QA-31）进 §4.14 安全负面集。

#### QA-38（P3）证据里的 4 个 accountId 不满足"专用测试账号 + 账号类型"要求
- **位置**：`evidence/desktop-shell/RUN-20261230-174405/probe-summary.json` 四个 `accountId` = `1835205 / 5205 / hyil5078 / pdszxh`；`accounts.json` 无 `account_type` 字段；B0-N08（§3.9）要求记录账号类型
- **问题**：无法从证据判断这 4 个是用户主账号还是专用测试号（`pdszxh` 疑似用户名缩写、`5205`/`1835205` 疑为手机号尾号/UID），与 M-13"专用测试账号"、B0-N08 字段要求冲突；产品评审已提请 team-lead 找用户确认。
- **QA 补一句**：即使确认是专用号，`accountId` 也应改为可读的 `chatgpt-test-a / doubao-test-a` 这类标识（partition 目录名直接是 `persist:acct-<id>`，改标识即换 partition = 需要重新登录一次；建议在 v1.3 里就把命名规范定死，避免"上一轮证据的 partition 对不上下一轮"）。

### B.2 对正文两处表述的更正
1. **QA-03**：正文写"把 `smoke-a/smoke-b` 永久写进 `accounts.json`"——准确表述是"写入并在之后被人工删除，但两个 `acct-smoke-*` 分区目录仍留在 `%APPDATA%\ai-devteam-desktop\Partitions\`"（见 QA-34）。结论不变（污染确实发生、且没有清理路径），但"永久"一词不准确。
2. **G0-4 / QA-09 与安全官措辞的差异**：安全官说 `control.json` "已被打进 manifest"，我复核后是"不在冻结的 6 条里，是 17 个 ADDED 之一"（QA-35）。两者指向同一缺陷（verify 忽略 ADDED），以我的版本为准。

### B.3 交叉评审后对"结论"的影响
- 总体结论**不变**：仍为"未达到可进入 B0-03~05 实测的质量门槛"。
- 但**新增一个前置阻塞**：即使 QA-01~29 全部修完，因为 B0 基线未按 ADR-009 修订（QA-37），桌面壳产出的证据在现行 G0 判据下**无处落地** → 修复顺序里把 `B0-PLAN v1.3` 提到与"第 1 批（探针判据）"并行，而不是等到最后。
- 安全负面用例总数需从 10 条（TC-B0-90~99）扩到 **16 条**（+QA-30 的 3 条导航/协议 + QA-31 的 3 条 redirect/download/permission），并逐条带 mutation 对照。

