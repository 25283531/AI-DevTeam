# 代码评审（产品 / 架构视角）— AI DevTeam Desktop 桌面壳 + Batch 0 脚本

| 项 | 内容 |
|----|------|
| 评审日期 | 2026-12-31 |
| 评审人 | 产品评审员（gstack-product-reviewer） |
| 评审基线 | commit `7f18b98`（`feat(desktop): 控制 API 增加 CDP 输入/回车/按键接口…补桌面探针脚本`），2026-12-30 19:21 +0800 |
| 工作区 | `G:/workbuddy/AI-devTeam`（工作树干净，无未提交改动） |
| 评审对象 | `desktop/src/*`（main/tabs/accounts/platforms/preload/renderer/newtab*/index.html/style.css）、`desktop/package.json`、`desktop/README.md`、`batch0/scripts/**`（validate_verdict / gate_truth_table / evidence_manifest / make_fixtures / browser/launch_profile / desktop/probe_all / desktop/reopen_tabs）、以及 `batch0/evidence/desktop-shell/*` 的实跑证据 |
| 参照文档 | ADR-009 设计文档 `deliverables/gstack/design-desktop-shell-ai-devteam-2026-12-30.md`（下称 **设计**）；charter v1.0-draft-r3（§3 / §9 / §10 / §13.4 / §5.1 / §7.4）；`docs/batch0-execution-plan.md`（B0-PLAN-v1.2）；`deliverables/gstack/_raw/batch0-plan-2026-12-30.md`（B0-03~06、B0-N 系列任务卡） |
| 评审方法 | 逐文件静态阅读 + 只读 git/文件检查；**未运行 Electron、未改动任何代码或文档** |
| 本次不做 | 门禁/verdict 语义与 §5.1 数学收敛性（上一轮已定，见 `_raw/product-review-2026-12-30.md`）、安全对抗细节（交安全官）、用例覆盖判定（交 QA） |

---

## 2. 总体结论

**条件 Go（作为 P1 最小桌面壳可继续 / 不可作为 B0-03~05 的执行载体直接开跑）。**

一句话：**隔离模型这一件事做对了、也有实测证据（4 个账号 3 个平台已登进去、双开同站 cookie 互不可见），但从「设计承诺」到「可信自动化」之间还差两层——一层是 1 个安全契约没落地（navigate 绕过白名单），一层是 B0 真正要测的那几项能力（附件上传 / 网络抓包 / 选择器级点击填写 / 回答完成判定）壳里根本没有。**

Go 的条件（缺一即降级为「No-Go for B0」，但不影响继续做 P1）：

1. **修 PRD-01（navigate 白名单）+ PRD-03（accountId 撞名共用 partition）**：这两条是产品承诺的隔离/白名单模型被代码否掉，属于「说了做不到」，必须先改对，否则后续所有 B0 证据都建立在一个假前提上。
2. **把平台铺开收回到 3 家（PRD-08）**：先让 1 家跑通 B0-03 的 A1~A14，再谈 15 家。现在这一步相当于把上一轮已否掉的「网页路径信仰」以「产品化」的形式请回来了。
3. **B0 能力补齐或明确降级（PRD-06）**：附件上传、HAR、选择器级 click/fill、回答完成判定——这四项不补，B0-03 DoD 第 8 条（`network.har`）与 A7/A8/A10 无解；要降级就白纸黑字改 B0 判据（交 QA），不能默默用「probe 返回 AUTH_OK」冒充。

---

## 3. 发现列表

严重度口径沿用 charter §13.2：🔴 P0 严重安全/数据破坏/不可用 · 🟠 P1 核心功能错误/安全漏洞 · 🟡 P2 重要边界/可靠性 · 🟢 建议。
「置信度」标注仅用于无法静态判定处。

**共 25 条：🔴 P0 × 1 · 🟠 P1 × 9 · 🟡 P2 × 9 · 🟢 建议 × 6。**

### 🔴 P0

#### PRD-01 `/tabs/:id/navigate` 完全绕过导航白名单，README 却宣称「受平台白名单约束」

- **位置**：`desktop/src/main.js:115-119`（对照 `desktop/src/tabs.js:55-66` 的 `hostAllowed` 只在 `will-navigate` / `setWindowOpenHandler` 上生效）；`desktop/README.md:42`；设计 §2.2 第 2 行；charter §7.4 **M-11**。
- **问题**：控制 API 的 `navigate` 直接 `t.view.webContents.loadURL(payload.url)`，**未调用 `hostAllowed()`**，也未做 `http/https` 限制。`will-navigate` 只在页面内导航（renderer 发起）时触发，**主进程主动 `loadURL` 不触发该事件**，所以白名单在这条路径上等于不存在。README 第 42 行写的「（受平台白名单约束）」与代码相反。实测旁证：`batch0/evidence/desktop-shell/RUN-20261230-174405/probe-summary.json` 里豆包标签 URL 带 `?from_login=1`，说明自动化侧一直在用导航类入口。
- **影响**：① M-11 是安全红线，「白名单」的第一个真实用途就是**编排器把某个 URL 传进来**（未来 P4 适配器、重试、跳转到会话 URL），现在这条入口是敞开的；② 传 `http://127.0.0.1:xxxx` / `http://192.168.x.x` 会被照单全收（`hostAllowed` 里对 http 与内网的拒绝在这条路径上不生效），本机内网可达；③ **升级点（安全官 SEC-01 指出，我复核成立）：`loadURL` 也接受 `file://`**——`hostAllowed('file:///C:/Windows/win.ini','chatgpt')` 本就返回 false（node 实测），但这条路径根本不调用它，于是 `/tabs/:id/navigate {url:"file:///C:/…"}` + `/tabs/:id/text`（读 `document.body.innerText`）或 `/eval` 组合 = **任意本地文件读取**；这比「白名单不存在」再升一级，且 `file://` 在沙箱内仍可被主进程 `loadURL` 打开；④ 白名单一旦在「编排器入口」失效，`tabs.js` 里那套 URL 过滤只剩「防页面自己跳走」的半边功能，属于**安全控制只做了一半**。同一份代码两套语义，是最容易被下一轮评审当「声称 vs 实际」打回的那类问题。
- **建议**：在 `navigate` 分支里先算 `t.extraHosts` + `hostAllowed(payload.url, t.platform, t.extraHosts)`，不通过直接 `400 {error:'blocked_by_whitelist'}`；把 `hostAllowed` 提成 `TabManager.navigate(id, url)` 唯一入口，IPC / HTTP / 内部调用全部走同一个门。顺手补 `will-redirect` 监听（服务器 302 到站外目前不会被拦，见 PRD-07 / 对照表第 10 行）。置信度：高（静态可判定）。

---

### 🟠 P1

#### PRD-02 无单实例锁：双开就覆盖 `control.json` 端口，且两个进程争同一 userData

- **位置**：`desktop/src/main.js:229-242`（`app.whenReady()` 直接 `createWindow` + `startControlApi`）、`main.js:179-190`（无条件 `writeFileSync(control.json)`）；无 `app.requestSingleInstanceLock()`。
- **问题**：用户双击两次图标（Windows 上很容易发生）会起第二个实例：② 后启实例把 `control.json` 的 `port`/`token`/`pid` 覆盖；① 两个实例共用同一个 Electron `userData`，Chromium 的 profile 锁会让其中一个行为异常或直接报错；③ 编排器读 `control.json` 拿到后启实例的端口，却以为在指挥先启的那个（标签列表对不上，`no such tab` 满天飞）。
- **影响**：编排器「连错实例」是**静默错误**，不是崩溃——会产生一串 500 与误判，最难排查；也影响 B0 证据的 run_id 归属。
- **建议**：`app.requestSingleInstanceLock()` 失败即 `app.quit()`，并在 `second-instance` 事件里 `win.focus()`；`control.json` 写入前先 `unlink` 旧文件并写入 `pid`（已有）+ 启动时间，读取方校验 `pid` 存活。置信度：高。

#### PRD-03 `accountId` 跨平台重名时静默共用同一个 partition，注册表还记着旧平台

- **位置**：`desktop/src/accounts.js:43-55`（`ensure(accountId, platform)`：命中已有记录直接返回，不校验 `platform` 是否一致、不报错）、`accounts.js:39-41`（`partitionOf` 只按 accountId）、`tabs.js:37-38`。
- **问题**：先建 `work @ chatgpt`，再建 `work @ gemini` → 两次都拿到 `persist:acct-work`，**同一个 partition**。`accounts.json` 里该条记录仍是 `platform: "chatgpt"`，事实却是被两个平台共用。设计 §2.1 承诺的是「不同 partition 完全隔离」「account_id 由账号注册表分配，不复用平台名」——但没规定「同一 accountId 不许跨平台复用」，实现也没拦。
- **影响**：① 用户视角「隔离」被打破：两个平台的 cookie/存储落在同一个存储分区里（同源隔离还在，但「一个账号标识 = 一份独立存储」的承诺不成立，换账号/清数据/卸载时无法按平台区分）；② `accounts.json` 与事实不符 → `reopen_tabs.py` 只会按旧平台重开，用户以为「gemini 那个账号没了」；③ 后续 `review_results.account_id` 绑定（S0-19 要求「账号池时必绑 account_id」）会出现同一个 id 指两个平台，无法归属。
- **建议**：二选一并在 UI 明确：**(A) 主张「accountId 全局唯一」** → `ensure` 里 `platform` 不一致直接抛 `account id already used by platform X`（弹窗提示加一句「账号标识全局唯一，换平台请换一个标识」）；**(B) 主张「accountId 可跨平台」** → partition 改成 `persist:acct-<platform>-<accountId>`，并在注册表里记 `platforms: []`。推荐 A（改动 1 行 + 一句 UI 文案，且和设计文档里 `chatgpt-work` / `gemini-work` 的命名举例自洽）。置信度：高。

#### PRD-04 账号注册表不存 `url` / `extraHosts`：自定义 URL 标签重启即永久失联，`reopen_tabs.py` 直接 500 中断

- **位置**：`desktop/src/accounts.js:46-51`（落盘字段只有 `id/platform/partition/created_at`）、`tabs.js:34-36`（custom 的 host 只存在标签对象上，不落盘）、`batch0/scripts/desktop/reopen_tabs.py:25-31`（`POST /tabs {accountId, platform}`，不带 url）。
- **问题**：自定义 URL 平台的账号，重启后没有任何地方能还原它的地址：注册表没有 `url`，`reopen_tabs.py` 发 `{"platform":"custom"}` → `tabs.create` 抛 `custom platform requires url`（`tabs.js:32`）→ 服务端 500 → `urllib` 抛 `HTTPError` → 整个脚本在第 N 个账号处中断，后面的账号也不再重开。**同时意味着自定义 URL 这个能力（4e3799a 新增）是「一次性的」：创建完能用，重启即废。**
- **影响**：① 产品功能面：自定义 URL 只兑现了一半；② B0 证据可复现性：`reopen_tabs.py` 是当前唯一的「恢复」手段（见 PRD-05），它会被一个 custom 账号整条打断。
- **建议**：`accounts.ensure` 增字段 `url`（custom 必填）与 `extraHosts`；`reopen_tabs` 改为读注册表还原 `url`；脚本对单账号失败 `try/except` 降级为打印后继续，并返回非 0 退出码以便 QA 断言。置信度：高。

#### PRD-05 没有标签/会话恢复，也没有账号管理（删除/重命名/查看）：重启回到空窗口，账号只能靠标签「存在过」

- **位置**：`desktop/src/main.js:229-242`（启动只 `new Accounts()` + 建空窗口，无恢复逻辑）、`accounts.js:57-59`（只有 `list()`，无 `delete/rename`）、`desktop/src/renderer.js:10-26`（标签栏只渲染 tabs，从不渲染 accounts）、`main.js:71`（`accounts:list` 暴露了但没有 UI 用）。
- **问题**：① **每次启动是空窗口**，用户要手动一个个重建上一天的 4 个账号标签（现在只能靠开发用的 `reopen_tabs.py`，而它依赖 `%LOCALAPPDATA%` 路径 + 手工跑 Python——不是产品路径）；② 设计 §2.1 把「账号注册表」列为账号模型核心（account_id 由注册表分配），但用户**看不到注册表、改不了名、删不掉**，`%LOCALAPPDATA%\ai-devteam\accounts.json` 是唯一真相且只能手改；③ 删一个标签只是关视图，账号及其 partition 永久留存，没有清理入口（隐私：用户以为「删掉了」其实 cookie 还在磁盘上）。
- **影响**：这是「每天都要用」的产品缺口，不是锦上添花。设计 §2.1「标签栏切换即切换账号」在多账号场景下每天要把 4 个标签重建一遍，体验摩擦直接抵消了 ADR-009 相对 Playwright 多窗口的全部收益（「窗口散乱、用户不知道哪个窗口对应哪个平台」——现在是「标签每次都没了」）。
- **建议**：① 落盘 `tabs.json`（`accountId/platform/url/extraHosts/顺序`），启动自动恢复（恢复时不要自动激活全部，只恢复 + 第一个激活）；标签关闭时可选择「保留账号」；② 增加账号管理面板：列表（platform / 最后使用时间 / 关联 partition）+ 重命名（改名即改 partition 需迁移，先只做显示名 `label`，不动 partition 名）+ 删除（二次确认，提示「将删除该账号在本机的登录态」并删 `%APPDATA%` 下对应 partition 目录）。置信度：高。

#### PRD-06 B0-03~05 真正要测的四项能力，壳里一项都没有

- **位置**：`desktop/src/main.js:104-173`（控制 API 全量端点）+ `desktop/src/tabs.js:128-159`（probe）对照 `deliverables/gstack/_raw/batch0-plan-2026-12-30.md:322-360`（B0-03 A7/A8/A10/A14 与 DoD 第 8 条）。
- **缺口清单**（逐条对 B0 任务卡）：

| B0 要求 | 出处 | 壳里现状 | 结论 |
|---|---|---|---|
| A7 长材料「纯文本粘贴」用 `fill()` 或 `keyboard.insert_text()` | batch0-plan:344 附近 | `POST /tabs/:id/type` → `Input.insertText`（`main.js:134-142`），**无目标选择器、不先 focus/click，也没有 fill 语义**；光标落在哪就往哪插；**且注入后不回读**，返回 `{ok:true, chars}` 只按 `payload.text.length` 算（`main.js:141`）→ 可能「返回成功但一个字没进去」 | 部分：能做，但只能先 `/eval` 手写 `document.querySelector(sel).focus()` 绕过，等于把 typed API 架空（QA-05 同判） |
| A8 附件上传（`file_chooser` 选 `long-diff-2200.diff`） | batch0-plan A8 | **无任何文件上传能力**（无 `DOM.setFileInputFiles`、无剪贴板文件、无 `<input type=file>` 注入） | 缺失 |
| A10 `is_complete()` 四条判据（正常/截断/生成中） | batch0-plan A10 | 只有 `/text` 全文与 `probe` 前 4000 字；**无「等待稳定/静默期」原语**（`config.yaml` 的 `quiescence_s: 5` / `answer_stable_s: 3` 无处消费） | 缺失（编排器只能盲轮询） |
| A11 超时/断线 → `BLOCKED` | batch0-plan A11 | `navigate` 无超时（`loadURL` 可挂）；`probe` 里 `wc.once('did-stop-loading')` 无超时（`tabs.js:131`，页面卡住则 probe 永久挂起）；无 `did-fail-load` 上报 | 部分 |
| A14 原始回答完整存档 | batch0-plan A14 | `/text` 返回全文（可）；但 `probe` 只取 4000 字（`tabs.js:141`），`probe_all.py:65` 又截 20000 字 | 部分（易在不知情下截断） |
| DoD 第 8 条 证据含 `network.har` | batch0-plan DoD 8 | **无网络抓包 / HAR / 请求体导出能力** | 缺失 |
| A2 `[MANUAL]` 登录 | 设计 §2.1 | 应用内手动登录 ✓（`partition` 持久） | 已实现 |

- **影响**：不是「体验不好」，是 **B0-03 的 14 步（卡面 A1~A14）里至少 4 步在这套壳上跑不完**；而当前落盘证据（`RUN-20261230-174405`）只证明到「能打开 + 能认登录态 + 能截图」，会被误读成「B0-03 已通」——**而「能认登录态」这一条本身还依赖探针的 `AUTH_OK` 判据，在 PRD-14 修好前强度不足**（QA-01 同判 P0：未登录落地页也会被判绿）。这正是上一轮产品评审 §0 警告的「用容易测的东西冒充关键结论」。
- **建议**：① 最小补齐（工作量都不大）：`/tabs/:id/click {selector}`（`executeJavaScript` 里 `scrollIntoView`+`click()` 即可，先不做 CDP 原生鼠标）、`/tabs/:id/fill {selector, text}`（focus→select-all→`Input.insertText`）、`/tabs/:id/upload {selector, files[]}`（CDP `DOM.setFileInputFiles`）、`/tabs/:id/wait {selector?, idleMs?, timeoutMs}`、`/tabs/:id/net`（`session.webRequest` 记录 URL/method/status/请求体大小，落 JSON；不要求标准 HAR，先满足 DoD「存在请求体」）；② 或者——更诚实的路径——**把 B0-03~05 的 DoD 按桌面壳现实改写**（A8 附件上传改为「只做纯文本通道」、DoD 8 的 `network.har` 改为「请求日志 JSON」并降级为 P2），由 QA 出修订、用户签字。两条都行，**不许保持现在这种「A 卡写着 Playwright 能力、代码只做到一半、证据只交一半」的状态**（见 PRD-11）。

#### PRD-07 五态探针（业务语义）内嵌在桌面壳；平台定义在四处各写一份

- **位置**：`desktop/src/tabs.js:128-159`（`probe()` 里 `AUTH_OK / AUTH_EXPIRED / CHALLENGE / UI_CHANGED / NETWORK_ERROR` 的判定与正则）、`batch0/scripts/desktop/probe_all.py:16-32`（`SELECTORS` 硬编码 3 家）、`desktop/src/platforms.js:12-93`（15 家 + custom + hosts）、`batch0/platforms.yaml`（3 家 + selectors + measured）、`batch0/scripts/browser/launch_profile.py:17-21`（又是 3 家 URL）。
- **问题**：① 设计 §2.3 原文「桌面壳**不含业务逻辑**：不知道状态机、不做门禁、不解析 verdict」——五态探针是**适配器的产品语义**（只在 B0 报告与 §5.4 里定义），现在住在 Electron 主进程里：换一个状态名、加一种态（比如 `ADAPTER_MANUAL_HANDOFF`）都要改壳、都要重新发版；且它和 §5.4「四态 + 两个流程态」是两套词表并存，极易被下游误当 verdict 用。② `platforms.yaml` 是 charter/设计指定的真实来源（`ADR-B0-01`「新增平台 = platforms.yaml 加一段 + 壳里加标签模板」），但**壳根本不读 yaml**，同步靠人肉抄四份；`platforms.js` 与 `platforms.yaml` 已经不同步（前者 15 家后者 3 家）。
- **影响**：可维护性一次付清式的坑：B0 一旦实测出选择器变更（D4 降级路径明确说「选择器全部外置到 platforms.yaml」），要改 JS 重新打包；也直接违背「新增平台核心零改动」。
- **建议**：① 壳只回**原始观测**：`{url,title,readyState,text,hasPassword,hasEl: {selector→bool}, loadedAt}`，`probe()` 的状态判定搬到 Python 侧（`batch0/scripts/desktop/adapter_states.py`）；② 平台/选择器单一来源：壳启动时读 `batch0/platforms.yaml`（或由构建期生成 `platforms.gen.js`），`probe_all.py` 也读同一份 yaml，删掉 `SELECTORS` 硬编码与 `launch_profile.py` 里的 URL 表。置信度：高。

#### PRD-08 15 家平台一次铺开、13 家零实测；hosts 白名单过宽到接近不设防；`muse` 平台 URL 存疑

- **位置**：`desktop/src/platforms.js:12-93`（逐个平台 `hosts`）、`platforms.js:6-10`（全局 `AUTH_HOSTS`）、`platforms.js:95-109`（`hostAllowed`）。
- **问题**：
  1. **范围**：charter §10 P4 与 B0 的 T5 都是「先做通 1 家」「3 家中 ≥2 家」；B0 只验了 chatgpt / gemini / doubao（`platforms.yaml` 的 3 家）。`platforms.js` 却先铺 15 家（15 个站点 + custom = 16 个下拉项），用户会默认「这 15 家都能用」——**这是对用户的过度承诺，也是对当前验证状态的误表现**。README 还写着「选平台（chatgpt / gemini / doubao）」（`desktop/README.md:20`），文档自己都没跟上。
  2. **hosts 过宽**（M-11 的白名单基本失去意义）：`gemini.hosts` 含 `google.com`/`googleapis.com`/`googleusercontent.com` → 该标签可去 `mail.google.com`、`drive.google.com`；`yiyan` 含 `baidu.com`（含网盘/贴吧）；`yuanbao` 含 `tencent.com`/`qq.com`/`weixin.qq.com`；`qwen` 含 `taobao.com`/`aliyun.com`；`grok` 含 `x.com`/`twitter.com`；`muse` 含 `facebook.com`/`instagram.com`；`chatgpt` 含 `platform.openai.com`（API 控制台，与聊天无关）。白名单本意是「只允许该平台及其认证/静态域名」，现在等于给每家用「大厂根域」开了一张全场通行证。
  3. **AUTH_HOSTS 全局生效**（`platforms.js:103`）：任何一个标签（含国内站）都可以被导航到 `accounts.google.com` / `auth.openai.com` / `appleid.apple.com` ——「跨平台可跳」在隔离模型里是反直觉的（豆包标签跳到 Google 登录页）。合规上也无意义。
  4. **疑似错误的平台定义（置信度中，需核实）**：`muse: { label: 'Muse (Meta)', url: 'https://muse.ai/' }`（`platforms.js:83-87`）。`muse.ai` 是视频 AI 厂商站点，与 charter L3-A 里「开发 Agent 的 Muse」是否同一产品、是否 Meta 旗下，**我无法静态确认**；把 `facebook.com`/`instagram.com` 塞进它的 hosts 更像顺手为之。上线前必须有一个人点开一次确认（这属于「平台注册表」的准入，不能凭印象写）。
- **影响**：① 白名单承诺（设计 §2.2「只允许 platforms.yaml 中列出的域名」）在实现上被扩张成「大厂域内的任何路径」；② 铺 15 家会稀释注意力：B0 的 T5（3 家中 ≥2 家达标）才是判生死的数字，先把 15 家 UI 做全，等于用「看起来多」替代「能用」；③ 一旦某家（如 muse）定义错，用户第一次用就是坏的，损失的是「这东西不能信」的第一印象——对一个卖「可信门禁」的项目，这是最贵的损失。
- **建议**：① **把 15 家砍回 3 家（chatgpt/gemini/doubao）+ custom**，其余 12 家在 `platforms.js` 里以 `enabled: false` 注释保留并写明「未实测，P4 再启」；② hosts 收窄到最小必要集（逐条拿 DevTools Network 里的域名清单核对），`google.com`→`gemini.google.com`+`accounts.google.com`+`gstatic.com`+`googleusercontent.com`，`baidu.com`→`yiyan.baidu.com`+`passport.baidu.com`，`qq.com`→删（微信登录走 `open.weixin.qq.com`，真需要就单列），`facebook.com/instagram.com`→删，`platform.openai.com`→删；③ `AUTH_HOSTS` 改成**按平台挂**（每平台的 `auth_hosts`），不要全局；④ muse 平台条目在核实前先下架（`enabled:false`）。置信度：高（事实层），第 4 点中等（需实站点确认）。

#### PRD-09 控制 API 契约不全：无 `/accounts`、无错误码、无超时约定、无幂等，DELETE 语义与 type 粒度都有问题

- **位置**：`desktop/src/main.js:91-177`（路由全集）、`tabs.js:105-107`（`close` 返回 false 被忽略）、`main.js:113`、`main.js:134-142`。
- **问题**（逐项）：
  1. **无 `GET /accounts`**：编排器（以及未来 reviewer↔account 绑定、S0-19「账号池须绑 account_id」）只能从 `/health.accounts` 拿一个计数，无法枚举账号、无法确认某 `accountId` 属于哪个平台。
  2. **无错误码**：所有异常一律 `500 {error: e.message}`（`main.js:176`）；`no such tab`、`unknown platform`、`invalid url`、白名单拒绝（连拒绝都没有）全混在 500 里，编排器只能做字符串匹配。设计 §2.3 的边界契约里「错误」是必要一员，reader 侧无法做确定性分支。
  3. **无超时约定**：`navigate`/`eval`/`text`/`screenshot` 都无上界；服务端也不设 `server.requestTimeout`；`probe` 里的 `did-stop-loading` 等待无超时（`tabs.js:131`）→ 一次卡住的页面能把编排器的轮次拖到全局超时，然后被记成「审查者没返回」，而根因在壳。
  4. **无幂等**：`POST /tabs` 相同 payload 调两次 = 两个标签（共享同一 partition，不会串号，但会在用户标签栏里多出来、且 `reopen` 时又叠一层）；编排器重试 = 标签泄漏。
  5. **DELETE 语义不一致**：`DELETE /tabs/<不存在>` 仍返回 `200 {ok:true}`（`main.js:113` 丢弃了 `tabs.close()` 的 false）。
  6. **`/type` 无目标、`/enter` 无目标**：只能按键进「当前焦点」，没有 selector 参数；`/key` 用 `sendInputEvent` 而 `/type`、`/enter` 用 CDP `debugger`（`main.js:153-162` vs `134-152`）——同是输入，两条通道两套行为（`/key` 的 `code` 参数只被回显、从未使用，`main.js:158`、`162`）。
  7. **设计文档自身口径**：设计 §2 图示与 §2.3 写「7 个方法」但列了 8 个名字（open_tab / close_tab / navigate / fill / submit / read_dom / screenshot / health，设计 68 行）。**建议设计文档改成一张编号表并冻结签名**，否则「7 方法」这个说法会一直对不上账。
- **影响**：编排器侧现在只能用「裸 `urllib` + 字符串匹配」对接，这是**契约缺位的必然后果**——`probe_all.py:34-47` 与 `reopen_tabs.py:9-21` 已各自重写了一份 `control()/api()`（DRY 违规，两份实现注定漂移）。
- **建议**：① 定一份 `docs/desktop-control-api.md`：端点表 + 错误码枚举（`NO_SUCH_TAB / UNKNOWN_PLATFORM / BLOCKED_BY_WHITELIST / INVALID_URL / NAV_TIMEOUT / PAGE_ERROR`）+ 每端点 `timeout_ms` 默认值与上限 + 幂等键（`POST /tabs` 用 `accountId+platform` 做幂等，已存在则返回既有 tab）+ 版本号（`/health` 增 `api: 1`）；② 代码侧：`send(404, {error:{code:'NO_SUCH_TAB'}})`、`DELETE` 检查 `close()` 返回值、`type/enter` 加可选 `selector`；③ 新增 `batch0/scripts/desktop/browser_host.py`（唯一的 Python 客户端，两个脚本改为 import 它）。置信度：高。

#### PRD-10 承诺的四条安全/存储契约没落地；`--smoke` 污染生产注册表与分区

- **位置与对照**：

| 承诺 | 出处 | 代码事实 |
|---|---|---|
| 「校验 Origin/Host」（M-10） | 设计 §2.2 第 5 行、charter §7.4 M-10 | `main.js:94-95` 只比 `Authorization: Bearer`，**无 Origin/Host 校验** |
| 「下载目录固定、自动下载关闭」（M-11） | charter §7.4 M-11、安全审计 S0-11 第 ③ 项 | **完全没有**：无 `will-download` 监听、无 `session.setDownloadPath`、无取消。页面一点附件的链接就落到默认 `~/Downloads` |
| 「存储落盘 `%LOCALAPPDATA%\ai-devteam\accounts\<account_id>\`」 | 设计 §2.1 第 3 行 | 无 `app.setPath('userData', …)`（`main.js` 全文无 `userData`/`setPath`）；实际落在 Electron 默认 `%APPDATA%\ai-devteam-desktop\Partitions\acct-*`（Roaming！），与设计写的路径、盘符位置都不是一回事 |
| 「证据/隐私：账号密码永不入库、不进 git」 | 设计 §2.2 第 6 行 | evidence 命中 `batch0/.gitignore` ✓（已核对：`batch0/.gitignore:3 evidence/`）；但 `--smoke` 会 `accounts.ensure` 真实账号（`main.js:197-198` → `accounts.js:52` `save()`），实跑记录 `run-…/smoke-result.json` 里 `"accounts": 3` 即证据——**测试账号 `smoke-a`/`smoke-b` 已写进用户的生产 `accounts.json` 与生产 userData 分区**，且 `reopen_tabs.py` 之后会把它们也当账号重开成 2 个真标签 |

- **影响**：①② 都是「红线写了、代码没有」，不修就是本轮评审最容易被安全官判 P0 的地方（尤其是把 `%LOCALAPPDATA%` 写成 `%APPDATA%` Roaming——在域环境下 Roaming 会被同步到域控服务器，**这是把登录态 cookie 漫游出去**的路径，与「登录态不出本机」直接冲突，而设计自己写的却是 LOCALAPPDATA）。④ 是测试污染生产：B0 证据不可复现（同名账号在干净机器上不同），也给「专用账号」审计添乱（`accounts.json` 里混着 smoke 账号）。
- **建议**：① `main.js` 启动时 `app.setPath('userData', path.join(baseDir(), 'shell'))`（并同步改设计 §2.1 的路径文字，或反向改成设计写的那样）；② `session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(false))` + `session.fromPartition(p).on('will-download', (e, item) => item.cancel())`（P4 需要上传附件时再单独放行），下载目录固定到 `baseDir()/downloads`；③ auth 层加 `Host` 必须 `127.0.0.1:<port>`；④ `--smoke` 走独立数据目录：`if (SMOKE) app.setPath('userData', path.join(os.tmpdir(), 'ai-devteam-smoke'))` + `Accounts` 接受注入 `file` 路径，绝不碰生产 `accounts.json`。置信度：高。

---

### 🟡 P2

#### PRD-11 Batch 0 执行基线没有按 ADR-009 修订，只有一行横幅；B0-03 A1 的判据对桌面壳根本不成立

- **位置**：`docs/batch0-execution-plan.md:7`（仅一段变更横幅：「B0-03~05 / B0-06 的实现方式**待 QA 按 ADR-009 出修订**」），而同文件 B0-03 卡 A1 仍写 `launch_profile.py` + `playwright.chromium.launch_persistent_context`（`batch0-plan:337`），通过标准仍是「`browser-profiles/chatgpt/` 目录被创建且非空」「`env.md` 记录 profile 绝对路径」。设计 §6 明确列了 5 条必须改（B0-03~05、T0-5、B0-06、S0-11/M-11 断言、R0-12 降级）。
- **影响**：**G0 的判据还是旧的**。现在桌面壳证据（`evidence/desktop-shell/`）在 G0 里没有对应的通过条件：QA 若照旧文判 → 判「未提供 profile 路径」FAIL；若照新证据判 → 没有书面判据，等于「口头通过」。这是程序性风险，不是技术风险，但会直接把「Batch 0 通过」变成一个可被质疑的结论。
- **建议**：交 QA 出 B0-PLAN-v1.3：B0-03~05 A1/A2/A3 改成桌面壳版（`tabs` 概念取代 profile；判据改为「`accounts.json` 有该 accountId 且 `partition` 形如 `persist:acct-<id>`」「重启后 `probe` = AUTH_OK」）；B0-06 改为设计 §6 规定的「同平台 2 账号 + 第三平台 1 标签」；S0-11 断言加「无 `--remote-debugging-port` 监听」「无 downloads 落地」。**在 v1.3 出来之前，桌面壳侧的新证据只能记「探索性证据（exploratory）」，不得计入 G0-2/G0-3**。置信度：高。（已另发消息给 gstack-qa-lead 同步）

#### PRD-12 导航被拦 / 加载失败对用户与编排器都不可见

- **位置**：`tabs.js:55-59`（`console.warn('[nav] blocked …')`，不通知 renderer、不写日志文件）；`tabs.js:74`（`loadURL(...).catch(err => console.warn(...))`）。
- **问题**：用户点了页面里的外链（如 gemini 里的 `mail.google.com` 链接）→ 什么都没发生，没有提示；编排器 `navigate` 到一个白名单外地址 → 200 但页面停留在原地（`getURL()` 不变），`describe` 不带任何 `blocked` 字段 → 编排器以为「导航成功了」。
- **影响**：这是典型的「静默失败」，与铁律 L10 同源；会制造「明明点了却没动」的客服级问题；也让 B0 的负面用例（导航被拦）无法取证（没有 blocked 事件可断言）。
- **建议**：维护每个 tab 的 `lastNavigationError` / `lastBlockedUrl`，在 `describe()` 暴露；`broadcast` 打一条 toast 到标签栏（UI 加一个红色小点 + hover 文案）；同时把 `console.warn` 改成结构化日志到 `baseDir()/shell.log`。

#### PRD-13 新建标签弹窗的错误体验：Electron 原文英文串直出、正则不解释、静默 lowercase

- **位置**：`desktop/src/newtab.js:33`（`acct.value.trim().toLowerCase()` 静默小写）、`newtab.js:40`（`'创建失败: ' + err.message`）、`accounts.js:8`（`ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/`）、`newtab.html:19`（`pattern` 属性给的是同一正则但浏览器原生提示是英文）。
- **问题**：① 输入 `ChatGPT-Work` 会被静默改成 `chatgpt-work`（用户不知道，之后在 `accounts.json` 里找不到自己打的那个名字）；② 输入中文「工作」→ 报错文本是 `创建失败: Error invoking remote method 'newtab:create': Error: invalid account id: 工作`（IPC 包裹后的原文，英文 + 双 Error 前缀）；③ 正则规则（小写字母数字开头，`-`/`_`，≤32）只藏在 `pattern` 里，用户要撞了才知道。
- **建议**：前端先校验并给中文提示（「账号标识只能用小写字母/数字/`-`/`_`，以字母或数字开头，最长 32 个字符，例如 `chatgpt-work`」）；去掉静默 lowercase（改为提交前提示「已转为小写」或直接拒绝）；主进程抛错用 `Error` 但只回 `{code, message}`（配合 PRD-09 的错误码），前端按 code 映射中文文案。

#### PRD-14 探针判据脆弱：`AUTH_OK` 是「找到输入框」就落的默认值；`&&`/`||` 混写无括号；`CHALLENGE` 用文本子串 `challenge`

- **位置**：`tabs.js:150-158`。
- **问题**：
  1. 判定顺序是「先 CHALLENGE → 再 AUTH_EXPIRED → 再 hasInput 即 AUTH_OK → 否则 UI_CHANGED」。**只要页面里有一个匹配 input 选择器的元素，就返回 AUTH_OK** —— 登录页第一步（只填邮箱、无 password 输入）在 URL 不含 `/auth`/`/login` 时（例如豆包 `https://www.doubao.com/chat/?from_login=1`，实测证据就是这个 URL 报 `AUTH_OK`）会被判成「已登录」。这是铁律 L10「自动化失败不得伪装成成功」在适配器层的镜像——**探针永远是最后一道诚实的门**。
  2. `info.hasPassword || /\/(auth|login)\b/.test(url) || /sign in|登录/.test(text.slice(0, 300)) && !info.hasInput`（`tabs.js:154`）——`&&` 优先级高于 `||`，实际是 `A || B || (C && D)`；作者想表达的可能是 `C && D` 或 `(A||B||C) && D`，**写法没括号，语义靠猜**。
  3. `/captcha|…|challenge/.test(text)` 对整个 `innerText` 做子串匹配——对话里出现「challenge」这个词（评审 prompt 里极可能出现）就报 `CHALLENGE`。
- **影响**：B0 的 Q3/Q4/Q5 三个生死问题的答案全靠这个函数（A4「五态探针，二值判定，禁止模糊」）；它一旦假阳性，`AUTH_OK` 会在未登录时把后续「发送」失败归因到别的环节。
- **建议**：① `AUTH_OK` 必须**同时**满足「输入区命中 + 发送按钮命中 + 无 password 输入 + 无登录按钮/文案」，缺一即 `UI_CHANGED` 或 `AUTH_EXPIRED`；② 正则抽成常量并加括号、加单测（用 B0 的 5 个真实样本 ref: batch0-plan A4 DoD 1）；③ `CHALLENGE` 只匹配特定容器/文案（`Verify you are human|unusual activity|人机验证|请完成验证`）+ URL 特征，去掉裸 `challenge`；④ 按 PRD-07 迁到 Python 侧后，这些规则应落在 `adapter_states.py` 并有 fixture 单测。

#### PRD-15 `desktop/README.md` 三处与代码不符（且刚改的 4 个端点没写进去）

- **位置**：`desktop/README.md:20`（「选平台（chatgpt / gemini / doubao）」—— 实际 16 个下拉项）、`README.md:35-46`（端点表 10 条，代码有 14 条：缺 `POST /tabs/:id/type`、`/enter`、`/key`、`GET /tabs/:id/state`，均为 `7f18b98` 新增）、`README.md:42`（`navigate`「受平台白名单约束」—— 实际不受）。
- **影响**：README 是当前唯一的「接口文档」（没有 `docs/desktop-control-api.md`）；它错一处，编排器那边就写错一处。
- **建议**：见 PRD-09 建议①（独立 API 文档 + README 只留链接）；平台列表改成「当前解锁：chatgpt / gemini / doubao / 自定义 URL；其余 12 家为未验证占位（`enabled:false`）」。

#### PRD-16 `probe_all.py` 过度采集身份信息并落盘

- **位置**：`batch0/scripts/desktop/probe_all.py:68-73`（`eval` 里正则抓页面全部邮箱、`Object.keys(localStorage)`、`document.cookie.length`）、`probe_all.py:65`（`dom.txt` 前 20000 字）。
- **问题**：B0-06 只需要证明「两个账号不是同一个身份」，现在采集的字段远超必需（页面可见邮箱、全部 localStorage key——里面含 `session_id`、`statsig.*`、`codex.*` 等会话/设备标识、`cookiesVisible`）。`probe-summary.json` 实测已含这些（`RUN-20261230-174405/probe-summary.json`：`lsKeys` 有 12 条，含 `statsig.session_id.*`、`precise_location_identity`、`codex.3895505958` 等）。
- **影响**：`batch0/evidence/` 已被 `batch0/.gitignore` 忽略 ✓，但：① 与设计 §2.2 / M-02（隐私最小化）不一致；② 一旦有人（或某次 `git add -f`）把 evidence 带出去，泄露的是**真账号的会话标识**；③ 证据目录会随 run 数量线性膨胀。
- **建议**：身份「相等性」用**加盐哈希**（`sha256(salt + 身份串)`，salt 每轮随机写 `evidence/.../salt.txt`）代替明文；`lsKeys` 只留计数与前缀；`dom.txt` 落盘前过「邮箱/手机号/长 token」脱敏门禁（M-08 的同一套）。同时 `evidence_manifest.py` 应把 desktop-shell 纳入清单。

#### PRD-17 控制面权限过宽的三处小口子（产品视角，安全官会有更严厉的判法）

- **位置**：`main.js:130-133` + `tabs.js:120-125`（`/screenshot` 的 `payload.path` **任意绝对路径直写**，`fs.writeFileSync(filePath, ...)`）；`main.js:120-124`（`/eval` 任意 JS、`userGesture=true`、无白名单、无审计）；`main.js:64-68`（IPC `tabs:create` 的解构里含 `extraHosts`）。
- **问题**：token 持有者 = 可写满盘（覆盖任意文件）+ 可在任何页面执行任意 JS，且两者都不进 `event_logs`/`shell.log`，事后无法追溯是哪个 run 做的。
  **`extraHosts` 这条已按安全官（SEC-17）的复核修正精度**：暴露出去的桥 `preload.js:6` 只转发 `{accountId, platform, url}` 三个字段，**不透传 `extraHosts`**，而 `renderer.js` 也从不调这个 `create`（建标签走弹窗 → `newtab:create`）。所以今天**注不进去**，不是「渲染层可扩白名单」；但它是一个「handler 收了没人传、又恰好是扩白名单的那个参数」的**潜在口子 + 死代码**（见 PRD-22），任何人以后把桥补上第四参就立刻变成真口子。归到「删死代码」里一并处理即可，不必单独立项。
- **建议**：`/screenshot` 只接受 `name`（相对 `baseDir()/shots/`），拒绝绝对路径与 `..`；`/eval` 记录 `{ts, tabId, bytes, sha256}` 到 `shell.log`；`tabs:create` 去掉 `extraHosts` 参数（renderer 不该能扩白名单），实际上这条 IPC 已是死代码（见 PRD-22）。

#### PRD-18 无权限处理器、无 UA 覆盖、OAuth 弹窗被改成同标签导航 —— 登录成功率的三处风险（需实测）

- **位置**：全仓 grep 无 `setPermissionRequestHandler`、无 `userAgent`、无 `setUserAgent`；`tabs.js:61-66`（`setWindowOpenHandler` 一律 `{action:'deny'}`，白名单内的 URL 改为 `view.webContents.loadURL(url)`）。
- **问题**：
  1. 站点会请求 `clipboard-read`（ChatGPT 的粘贴大文本）、`notifications`（不少站点一进来就请求）——无处理器时 Electron 默认行为是**允许还是拒绝**取决于版本与权限类型（多数默认 deny），行为不确定且不可审计；B0 的 A7 长材料粘贴若走剪贴板路线就会撞上。
  2. **UA 含 `Electron/45.8.3`**：Google（Gemini）与 OpenAI 的登录页对「嵌入式浏览器」有历史性的「此浏览器可能不安全」拒绝页。本轮证据显示 gemini 账号 `hyil5078` 已是 `AUTH_OK`，说明**最终登进去了**，但登录过程的路径（是否曾被拒、是否用了别的手段）无记录 → 换机器/换账号可能复现失败。置信度：中（需在干净 profile 上重放一次登录来判定）。
  3. OAuth 弹窗（`window.open`）被强制改成同标签导航：Google / 微信 的 OAuth 通常需要 `window.opener` 与 popup 上下文，改成同标签可能丢 state 或直接失败。
- **建议**：① 显式 `setPermissionRequestHandler`（默认拒绝，白名单：`clipboard-read` 仅给 chatgpt/gemini，其余 deny）并把每次请求记日志；② 做一次「全新 partition 首次登录」的实测（gemini 走 Google 账号），把结果写进 B0 报告；若被拒，方案是**每平台可选 UA 覆盖**（去掉 Electron 标识）或改为「首次登录用系统浏览器 → 导入 Cookie」——但后者违反「不导入 Cookie」的既有红线，需用户裁决（见 §6）；③ `setWindowOpenHandler` 对白名单内的 popup 改为 `{action:'allow', overrideBrowserWindowOptions:{…}}` 并复用同一 partition，别强改同标签导航。

#### PRD-19 测试面只有 5 条正向 smoke 断言，没有一条负向对照（撞 M-20 假绿灯条例）

- **位置**：`main.js:193-227`（`smoke()` 共 5 项：两标签同平台 / partition 不同 / cookie 隔离 / control_api_health / 需 token）；`desktop/package.json:9`（`npm run smoke`）。
- **问题**：charter §11「假绿灯规则」与安全审计 M-20 要求：凡「不得泄露 / 不得绕过」类断言，必须有关闭保护后变红的对照。当前 **没有任何** 断言覆盖：白名单是否真的拦下站外 URL（`hostAllowed` 是纯函数，可单测）、`navigate` 是否过白名单（现在会失败——正好证明 PRD-01）、无 token / 错 token 是否都 401（只测了「无 token」）、`--smoke` 是否污染注册表（现在会）。
- **建议**：把这 5 条扩成 10~12 条，且加两条「关掉保护必须变红」的对照（`hostAllowed` 对 `http://`、`file://`、`192.168.`、`//evil.com` 的纯函数单测；`navigate` 到白名单外应返回 4xx）。smoke 结果已落 `%LOCALAPPDATA%\ai-devteam\smoke-result.json` — 建议同时落进 `batch0/evidence/desktop-shell/`（现在证据目录里的 `smoke-result.json` 是手拷的）。

---

### 🟢 建议（不阻断）

#### PRD-20 非活跃标签未节流（设计 §4 风险缓解已写「必要时 `setBackgroundThrottling`」）
`tabs.js:98-103` 的 `activate()` 只切 `setVisible`；隐藏的 3 个标签仍在跑 JS/定时器/流式回答。T0-1 记录本机可用内存仅 4.83GB，4 标签 + 后续 Python 编排器会顶到上限。建议 `activate()` 里对非活跃 `wc.setBackgroundThrottling(true)`，活跃的设 false；并在 `/health` 里回 `rss`（`process.memoryUsage()`）便于 B0-06 采内存矩阵（设计 §4 说「B0-06 实测内存矩阵」，目前没有任何脚本采集它）。

#### PRD-21 标签栏的可用性：无页面标题、平台显示为内部 key、无 loading/失败态、无快捷键
`renderer.js:15-18` 只显示 `accountId@platform`（`platform` 是 `qwen`/`yuanbao` 这种 key，而 UI 下拉里叫「通义千问」「腾讯元宝」）；不显示页面 `title`（`describe()` 已返回 title 却没用）；`loading` 字段也没用。建议：标签文案用 `label`；hover 显示 `url`+`partition`（已有）；区分 loading/失败/被拦截三种小状态；`Ctrl+T`/`Ctrl+W`/`Ctrl+Tab`。另：实测账号名 `5205` 与 `1835205` 并排出现，肉眼无法分辨谁是谁 —— 弹窗里的文案该引导「用能认出来的名字（如 `doubao-work`）」。

#### PRD-22 死代码 / 无用接口面
- `main.js:64-68` `ipcMain.handle('tabs:create')`：renderer 从不调用（新标签已走 `newtab:create`），却仍可从页面传入 `extraHosts`（见 PRD-17；注：桥 `preload.js:6` 未透传该字段，故今天不可达，属潜在口子 + 死代码）。
- `preload.js:6,9,10` `create / accounts / info`：`renderer.js` 只用 `list/close/activate/newtabOpen/onChanged`；`app:info` 整条 IPC（`main.js:72`）无人调用。
- `style.css:22-29` `dialog`/`dialog::backdrop`/`#f-create` 规则是 4e3799a 之前内嵌 dialog 时代的遗留，现在无元素匹配。
- `probe_all.py:16-32` 每个平台的 `answer` 选择器从未被读取（`probe()` 只认 `input`/`send`）。
- `main.js:158,162` `/key` 的 `code` 参数只进返回值。

#### PRD-23 DX：启动要手工绕 `ELECTRON_RUN_AS_NODE`；无 lint/单测脚本
`desktop/README.md:16` 让用户自己 `env -u ELECTRON_RUN_AS_NODE electron .` —— 在 Windows 的 Git Bash/CMD 里这是两套写法，且 `npm start` 会以一个莫名其妙的报错失败（用户第一分钟就卡住）。建议加 `scripts/launch.js`（`spawn(electronPath, ['.', ...args], {env: {...process.env, ELECTRON_RUN_AS_NODE: undefined}})`）并把 `start`/`smoke` 都指向它；`package.json` 加 `lint`（eslint）与 `test`（`node --test` 跑 `hostAllowed`/`ID_RE`/`probe` 纯函数）——现在没有任何单测，`hostAllowed` 是纯函数却零测试，太可惜。electron 已 pin `45.8.3`（`package.json:12`）✓，建议在 `desktop/README` 的「Chromium 版本跟随 Electron（A06）」下补一句「升级必须走评审并更新本表」。

#### PRD-24 包体/打包/自动更新（P5，正常，不必现在做）
`package.json` 无 `build` 段、无 electron-builder、无 `description` 之外的元数据；符合 charter §10 把打包放 P5 的排期。**唯一提醒**：安装包会决定 `%LOCALAPPDATA%` / `%APPDATA%` 的实际落点与「卸载是否清理 partition」，建议在 P5 之前先把 PRD-10 的 `userData` 归属定下来，免得打包时再来一次迁移。

#### PRD-25 文档一致性三处漂移（低）
- 根 `README.md:13` 表格写「立项文档 v1.0-draft-r2」，而 charter 头部（`project-charter…:6`）已是 **r3**；同文件 `README.md:7` 说「网页部分待桌面壳建成后继续」——壳已建成，这句该更新为「桌面壳最小版已建成（smoke 通过）；B0-03~05 待补能力与修订基线」。
- charter **§14 修订历史表**只有 `v1.0-draft` 与 `v1.0-draft-r2` 两行（`project-charter…:583-589`），**缺 r3 行**（设计 §5 表格里承诺要写「r3：交付形态变更（桌面应用）」）。header 说 r3、history 停在 r2，属于「自己文档先失真」。**优先级低但改起来最便宜（一行）**，而且它是评审时对「冻结基线」的第一眼印象。
- 设计文档 §2.3 的「7 个方法」列了 8 个名字（见 PRD-09 第 7 点）。

---

## 4. 设计-实现对照表

| # | 设计项（出处） | 状态 | 证据 | 说明 / 缺口 |
|---|---|---|---|---|
| 1 | Electron + Windows 桌面壳（设计 §2、charter §9） | ✅ 已实现 | `desktop/package.json:11-13`（electron 45.8.3）；`src/main.js` | 未打包（P5，正常）；无 `build` 配置 |
| 2 | 应用内多标签，标签=账号会话视图（§2.1） | ✅ 已实现 | `tabs.js:9-78`（WebContentsView + Map）；`renderer.js:10-26` | 每次启动不恢复（PRD-05）；UI 不显示页面标题（PRD-21） |
| 3 | 每标签 `session partition = persist:acct-<account_id>`（§2.1） | ✅ 已实现 | `accounts.js:39-41`；`tabs.js:38,43`；smoke `distinct_partitions` 通过（`run-…/smoke-result.json`） | 跨平台同名共用 partition（PRD-03） |
| 4 | 同站点多账号天然隔离（§2.1） | ✅ 已实现（有实测） | `main.js:202-208`（cookie 隔离断言）；`run-20261230-173142/doubao-isolation-check.json`（两个豆包账号 cookie 哈希不同，`same_identity:false`） | 该隔离核对脚本**不在仓库里**（grep 无 `same_identity`），不可复现 → 建议入库 |
| 5 | 账号注册表 accountId 分配（§2.1） | 🟡 部分 | `accounts.js:15-60`（json 落盘） | 无 delete/rename、无 UI、无 `GET /accounts`；不校验跨平台重名；不存 url（PRD-03/04/05） |
| 6 | 存储落盘 `%LOCALAPPDATA%\ai-devteam\accounts\<id>\`（§2.1；S0-01） | 🔴 偏离 | 全仓无 `setPath`/`userData`；实际 `%APPDATA%\ai-devteam-desktop\Partitions\acct-*` | Roaming 漫游风险（PRD-10） |
| 7 | 登录在应用内手动完成 `[MANUAL]`（§2.1；M-16） | ✅ 已实现 | 无任何自动填密码/代验证码代码；`tabs.js:154` 只做探测 | 探针有假阳性（PRD-14）；无权限处理器/UA 风险（PRD-18） |
| 8 | `contextIsolation:true` / `nodeIntegration:false` / `sandbox:true`（§2.2） | ✅ 已实现 | `tabs.js:44-49`；`main.js:27-29`；`main.js:53-55` | ✓ |
| 9 | 零扩展（M-01） | ✅ 已实现 | 全仓无 `loadExtension` | ✓ |
| 10 | 导航白名单 `will-navigate` + `setWindowOpenHandler`（§2.2；M-11） | 🟡 部分 | `tabs.js:55-66` 生效；但 `main.js:115-119` 的 `/navigate` **未过白名单** | 无 `will-redirect`、无 iframe 级过滤；白名单宿主过宽（PRD-01/08） |
| 11 | 拒绝 `file://`、内网地址（§2.2；M-11） | 🟡 部分 | `platforms.js:99`（拒非 https）；`platforms.js:102`（拒 4 段 RFC1918 与 localhost）；**白名单默认拒绝**（不在 `PLATFORMS[x].hosts` 即 false） | **已按安全官复核修正**：那 3 家平台今天**不存在**私网绕过（node 实测 `/tabs` 白名单：`[::1]`/`169.254.169.254`/`100.64.0.1`/`0.0.0.0` 全部 `hostAllowed=false`；正则漏的只是「该拒未拒」的健壮性，方向安全）。**真正的口子在 `custom`**：`tabs.js:35` 用用户 URL 直接生成 `extraHosts`，node 实测 `hostAllowed('https://[::1]/','custom',['[::1]'])===true`，`169.254.*`/`100.64.*`/`0.0.0.0` 同理 → 经 `custom` 可把内网/metadata 字面量放进白名单；另 `/navigate` 上整套过滤失效（PRD-01，含 `file://`） |
| 12 | 控制 API 监听 `127.0.0.1` + 随机 token（§2.2；M-10） | ✅ 已实现 | `main.js:92`（randomBytes(24)）；`main.js:180`（listen 0, 127.0.0.1）；`main.js:94-95`；smoke `control_api_requires_token` | ✓（token 每次启动重生成，`control.json` 落盘） |
| 13 | 「校验 Origin/Host」（§2.2；M-10） | ❌ 未实现 | `main.js:94-95` 只校 Bearer | PRD-10 |
| 14 | 不开 TCP CDP 端口、自动化走 `webContents.debugger`（§2.2；S0-11） | 🟡 部分 | 全仓无 `--remote-debugging-port` ✓；`main.js:139,147` `debugger.attach('1.3')` 用于 `/type`、`/enter` | `/eval`、`/text` 走 `executeJavaScript`（进程内，可接受）；`/key` 走 `sendInputEvent`（第三套通道）；**无 `will-download`** → S0-11 第 ③ 项不满足 |
| 15 | 截图只截标签视图（§2.2） | ✅ 已实现 | `tabs.js:120-125`（`view.webContents.capturePage()`） | 但接受**任意写入路径**（PRD-17） |
| 16 | 编排器只调 BrowserHost 的「7 方法」（§2.3 / 设计 68 行） | 🟡 部分 | 实现为 HTTP 端点 14 条（`main.js:104-173`）；无 `fill`/`submit` 语义；无正式接口定义 | 无 `BrowserHost` 客户端类；两个脚本各写一份 urllib（PRD-09） |
| 17 | 桌面壳不含业务逻辑（不碰状态机/门禁/verdict）（§2.3） | 🟡 部分偏离 | `tabs.js:128-159` 五态探针（产品语义）在壳内 | 状态机/门禁/verdict 确实没有 ✓；但探针属适配器语义（PRD-07）；`probe` 词汇与 §5.4 四态并立，易混 |
| 18 | 编排器不含浏览器细节；新增平台 = `platforms.yaml` 加一段 + 壳加模板（§2.3；ADR-B0-01） | ❌ 未实现/偏离 | 壳不读 yaml；平台定义在 `platforms.js`、`platforms.yaml`、`probe_all.py SELECTORS`、`launch_profile.py` 四处各一份 | PRD-07 |
| 19 | 多账号标签「窗口内标签栏切换即切账号」（§2.1） | ✅ 已实现 | `tabs.js:98-103` + `renderer.js:19-22` | ✓ |
| 20 | 标签休眠/节流（§4 风险缓解） | ❌ 未实现 | 无 `setBackgroundThrottling` | PRD-20 |
| 21 | Web 只读报告界面删除、由桌面应用取代（§5 charter §9） | ✅ 已实现 | 无 Web 前端；`desktop/` 只有标签栏 | ✓ |
| 22 | P1 退出条件「可打开 2 个同站点账号标签且互不串号」（charter §10 P1 行） | ✅ 已实现 | `main.js:196-208` smoke 三项；`run-…/smoke-result.json` `passed:true` | 但 smoke 污染生产注册表（PRD-10 ④）；负向对照缺失（PRD-19） |
| 23 | B0-06 修订：同平台 2 账号 + 第三平台 1 标签（设计 §6） | 🟡 部分 | `RUN-20261230-174405`：chatgpt(pdszxh)、gemini(hyil5078)、doubao(1835205)、doubao(5205) 共 4 账号；`doubao-isolation-check.json` 证明两豆包账号不同身份 | 缺「同平台 2 账号 + 第三平台 1」的**正式用例记录**（脚本未入库、无 run_id 目录）；未测「同账号两处登录互踢」（B0-06 A10 / S0-19）——partition 隔离解决了「不同账号」，**没解决「同一账号在两份 partition 同时登录会不会互踢」**，而这一条在设计 §2.1 的注里也被明确标了「仍需实测」 |
| 24 | B0-03~05 的 A1/A2/A3（打开、登录、登录态复用）（设计 §6） | 🟡 部分 | 打开 ✓ 登录 ✓（人工） 复用 ✓（partition 持久） | 判据本身仍是旧文（PRD-11）；重启后要人手工重建标签才能「复用」（PRD-05） |
| 25 | B0-03 A7/A8/A10/A14 与 DoD8（长材料、附件、完成判定、HAR） | ❌ 未实现 | 见 PRD-06 表 | 四项能力缺口 |
| 26 | 证据不进 git（§2.2；S-05） | ✅ 已实现 | `batch0/.gitignore:1-6`（`evidence/` `wt/` `sandbox/` 等）——已核对 `git check-ignore` | 但采集字段过度（PRD-16） |

**统计**：✅ 已实现 12 项 · 🟡 部分 11 项 · ❌ 未实现 4 项 · 🔴 偏离 1 项（共 26 项，其中 #4/#23 是同族能力的两条目）。

---

## 5. 对上一轮评审意见的落实（只列与本轮代码相关的）

| 上一轮条目 | 出处 | 本轮状态 | 说明 |
|---|---|---|---|
| **C3 value-first**（先交付价值再叠规模；网页路径不得挡在主路径前） | `_raw/product-review-2026-12-30.md:67` | 🟡 **部分回退** | 桌面壳本身进 P1 是合规的（ADR-009）。但代码把 15 家平台一次铺开、13 家零实测、4 家 hosts 过宽（PRD-08）——这是「网页路径信仰」换了「产品化」的外衣回来。**建议按 T5 判据收紧：T5 未达阈值前，非 chatgpt/gemini/doubao 的平台一律 `enabled:false`。** |
| **L10 不得伪装成功** | charter §2 铁律 L10 | 🟡 在适配器层出现镜像 | `probe()` 的 `AUTH_OK` 是「找到 input 就落」的默认值（PRD-14），与「空 required 集合 fail-open」（上一轮 M-19）是同构的失败：**默认值站在「通过」那一边**。C2/M-19 已把门禁函数改成 fail-closed，同一个原则得下沉到探针。 |
| **C1 required/advisory + `gate_contribution` 显式渲染**（「advisory 不得长得像门禁」） | `_raw/product-review-2026-12-30.md:65,410` | ✅ 本轮无违反，🟡 有前置风险 | 桌面壳 UI 当前**不显示任何门禁语义**（只有标签栏），干净；但要立一条规矩：`AUTH_OK` 这类探针状态**永远不得**以「通过/正常」样式进入未来 UI（同为 F-13 的延伸）；有待观察——P1 若加「审查结果视图」必须继承 §5.1 第 5 条的渲染规则。 |
| **M-20 假绿灯负向对照** | charter §11；安全审计 M-20 | ❌ 未落实（本模块） | smoke 5 条全正向（PRD-19）；`hostAllowed` 是纯函数却零单测。这是本轮**最便宜、收益最高**的一条整改。 |
| **M-11 白名单** | charter §7.4 | 🔴 未落实完整 | `/navigate` 绕过（PRD-01）+ hosts 过宽（PRD-08）+ 下载未管（PRD-10）。 |
| **M-10 127.0.0.1 + token + 校验 Origin/Host** | charter §7.4 | 🟡 部分 | 前三项 ✓；Origin/Host 未做（PRD-10）。 |
| **M-13 / B0-N08 全程专用测试账号** | charter §7.4；batch0-plan §3.9 | ⚠️ 需用户裁决 | 证据里的 4 个 accountId 形如 `1835205`/`5205`/`hyil5078`/`pdszxh`（像手机号片段/用户名），**不是** `chatgpt-work` 这类专用标识；无「账号类型」字段（B0-N08 要求报告须有）。我无法从代码判断它们是否为专用小号。见 §6 Q2。 |
| **S-05 / M-02 隐私最小化** | 安全审计 | 🟡 | `probe_all.py` 采集面过宽（PRD-16）；evidence 不进 git ✓。 |
| **S0-19 账号池须绑 account_id；同账号多会话互踢** | 安全审计 S0-19；B0-06 A10 | ❓ 未测 | 本轮验证了「不同账号不串号」，**没有**验证「同一账号在两份 partition 同时登会不会互踢」。设计 §2.1 的注明确说「互踢风险显著下降，但仍需实测」。这是本轮最重要的**未测项**——它决定 «同一平台能不能只用一个账号开两个标签»，也是 R0-10 的开放项。 |
| **S0-11 浏览器暴露面（无 CDP 端口 / 扩展 0 / 下载目录固定+自动下载关闭）** | 安全审计 S0-11 | 🟡 部分 | 前两项 ✓；第三项完全没有（PRD-10）。 |

---

## 6. 对 P1 / Batch 0 的影响与建议优先级

**对 P1 主线的影响**：桌面壳本体是可用的「宿主」（隔离模型 + token API + smoke），P1 的可演示目标「桌面壳可打开 2 个同站点账号标签且互不串号」已达成（有证据）。**P1 主线不被阻断**。但 P1 的退出条件里还有「一条命令端到端产出 `review-report.json` + `gate-report.md`」——那属于 Python 编排侧，与壳的耦合点只有 `BrowserHost` 接口，而该接口现在没有正式定义（PRD-09）→ **建议在写 P1 编排器之前，先定 `docs/desktop-control-api.md` 并把 `browser_host.py` 写出来**，否则 P1 会把 `probe_all.py` 里的那套 ad-hoc urllib 复制进编排器，之后每次改壳都要改编排器。

**对 Batch 0 的影响**：**直接阻断 B0-03~05 的完整通过**（A8/A10/DoD8 无解，见 PRD-06）；B0-06 有一半证据但缺「同一账号互踢」（S0-19）与「正式用例记录」；且 G0 判据未按 ADR-009 改写（PRD-11）→ 现阶段桌面壳证据在 G0 里无位可落。

**建议做事的顺序**（先做便宜的、前置的；每项都给了「改动量」感受，方便排期）：

| 顺序 | 项 | 为什么现在做 | 量级 |
|---|---|---|---|
| 1 | **PRD-01** navigate 过白名单（+ `will-redirect`） | 契约型红线，2 行代码 + 1 个负向用例 | 极小 |
| 2 | **PRD-03** accountId 跨平台唯一（或 partition 带 platform） | 隔离模型的第一块砖；改 1 行 + 1 句 UI 文案 | 极小 |
| 3 | **PRD-10** ①`setPath(userData)` 到 LOCALAPPDATA ②`will-download` 取消 + 权限处理器 ③`--smoke` 用独立数据目录 | 三条都是红线/隐私；且 ①②越早改越省得迁移 | 小 |
| 4 | **PRD-02** 单实例锁 | 3 行；防止最难排查的错连 | 极小 |
| 5 | **PRD-05** 标签/账号持久化 + 启动恢复（+ 删除/重命名） | 让「多账号」从「每天的负担」变成「产品」；也是 B0 A3「重开 AUTH_OK」的前提 | 小～中 |
| 6 | **PRD-08** 收回到 3 家 + hosts 收窄 + muse 核实 | 范围纪律；同期消除大半白名单风险 | 小（删代码） |
| 7 | **PRD-09** 写 API 契约文档 + `browser_host.py` + 错误码/超时/幂等 | P1 编排器开工前的前置 | 小～中 |
| 8 | **PRD-06** 补 click/fill/upload/wait/net 五个端点（或改 B0 判据） | 解锁 B0-03~05；与 QA 修订配套 | 中 |
| 9 | **PRD-11** QA 出 B0-PLAN-v1.3（桌面壳版 B0-03~05/B0-06/S0-11） | 让证据有位置可落 | 文档（QA 主笔） |
| 10 | **PRD-07** 探针下沉到 Python（状态映射）+ 平台定义单一来源 | 架构债，越晚越贵 | 中 |
| 11 | 其余 P2（12~19）与 🟢（20~25） | 打磨、可维护性、测试面 | 零散 |

**一句话取舍建议**：**这一轮不要再加平台、不要再加端点。** 先把 #1/#2/#3/#4 四个小时级的修掉，把 #6 的 12 家平台注释掉，拿 PRD-06 的五个补丁去换 B0-03 真正的 14 步通过——那才是这个项目唯一值钱的东西：「2 家网页平台能连续 20 轮无人工介入」。15 家平台不能拿这个数字，1 家都不能。

---

## 7. 遗留问题与需要用户裁决的事项

| # | 事项 | 我的建议 |
|---|---|---|
| Q1 | **自定义 URL 能力的定位**：现在它是「一次性」的（不可恢复、不可删除、不知道它属于哪个账号） | 要么按 PRD-04 补全（注册表存 url + 恢复），要么在 B0 阶段先隐藏该选项（UI 里 `enabled:false`），别让用户第一次用就撞墙 |
| Q2 | **`accounts` 里的 4 个账号（`1835205`/`5205`/`hyil5078`/`pdszxh`）是否为 B0-N08 要求的「专用测试账号」**？证据里无「账号类型」字段；B0-N08 说「出现主账号该轮作废」 | 由用户确认并补一条 `account_type: test|main` 到 `accounts.json`（`accounts.js` 加字段），并在 `probe_all.py` 的 summary 里落这个字段；若是主力账号，相关轮次按 B0-N08 作废重跑。**另（QA-38 补充）：`partition = persist:acct-<accountId>`，改标识即换 partition = 要重新登录一次** → 命名规范必须在下一轮采集**前**定死，否则上一轮证据的 partition 对不上下一轮 |
| Q3 | **`muse` 平台到底是哪个产品**（`platforms.js:83-87` 写 `Muse (Meta)` / `https://muse.ai/`） | 需要用户给一个准确 URL（一次性事实确认），核实前建议 `enabled:false` |
| Q4 | **D-1/D-2/D-3 三个决策是否已签字**：charter §13.4 ADR-009 仍标「已定（待用户确认 D-1/D-2/D-3）」，设计文档头部还是「🟡 待确认」 | 代码已经按 Electron + Python 内核实现了（等于事实采纳），建议补签，把设计文档与 charter 的状态从「待确认」改成「已确认」，否则评审文档状态会对不上已落地的代码 |
| Q5 | **同一账号在两个 partition 同时登录会不会被踢**（S0-19 / B0-06 A10 / R0-10）——本轮**未测** | 需要两个同平台账号（豆包已有 2 个：1835205 / 5205）各开两个标签用**同一个账号**做一次 3 次复现，结论入 B0 报告。这一条不过，「一人一账号开多标签」的用法不能承诺给用户 |
| Q6 | **Gemini 的 Google 登录在嵌入式 Chromium 里的稳定性** | 做一次「全新 partition 首次登录」重放（PRD-18），把结果写进报告；若被拒，需要用户在「每平台 UA 覆盖」与「首次登录用系统浏览器（Cookie 导入，触碰既有红线）」之间裁决 |
| Q7 | **`%LOCALAPPDATA%` vs `%APPDATA%`（Roaming）** | 设计写 LOCALAPPDATA，实现落 Roaming。建议按设计改（`app.setPath`）；这正是「登录态不出本机」的具体体现，值得当红线对待。若改，需同步设计 §2.1 文字并确认「卸载是否清理」 |

---

## 8. 与安全审计的交叉核对（2026-12-31 回填）

安全官（`_raw/code-review-security-2026-12-31.md`，21 条，🔴1/🟠4/🟡10/🟢6，含 §7 交叉核对）已读本报告并回评三点，我逐条复核后**已改正文**（见 PRD-01 / PRD-17 / PRD-22 / 对照表 #11）：

| 我的原说法 | 安全官复核 | 我的处理 |
|---|---|---|
| #9 的私网一半：「未拒 `[::1]`/`169.254.*`/`100.64.*`/`0.0.0.0`」 | **结论对、理由要改**：他 node 实测这些 `privateRe` 全 false，但 `hostAllowed()` 仍返回 **false**——因为白名单是**默认拒绝**（不在 `PLATFORMS[x].hosts` 即 false）。今天不存在可利用绕过；正则只可能「多拒」（`10.evil.com` 命中 `^10\.`，方向安全）。风险是健壮性：一旦 IP 字面量进了 `hosts` 或 `extraHosts`，正则接不住 | 已在对照表 #11 改写口径（不再暗示绕过），并**补上我自己的 node 实测**：真正可达的口子在 `custom`——`hostAllowed('https://[::1]/','custom',['[::1]'])===true`（`tabs.js:35` 由用户 URL 直接生成 extraHosts），`169.254.*`/`100.64.*`/`0.0.0.0` 同理。这属「用户自己输入」不是远程攻击面，但与设计「拒绝内网地址」的承诺不符，归 PRD-08 的白名单收敛一并做。**安全官二次复现后新增 SEC-23（🟡P2）并补测：`hostAllowed('https://[::1]/','chatgpt',['[::1]'])===true`——即「extraHosts 里出现 IP 字面量」对任何平台都放行，不是 custom 专属，只是目前只有 custom 那条路能注入 → 修复点必须落在 `extraHosts` 的生成与校验（`net.isIP(host)` 一律拒，不要枚举私网段），而不是只补 `hosts` 列表** |
| #6：「IPC `tabs:create` 接受 renderer 传入的 `extraHosts` → 渲染层即可扩白名单」 | **桥是活的，是字段被截断**：`preload.js:6` 只转发 `{accountId, platform, url}` 三字段，**不透传 `extraHosts`**；`renderer.js` 也从不调它 | 已在 PRD-17 与 PRD-22 改成「今天注不进去；handler 收了没人传的那个参数恰是扩白名单的参数 → 潜在口子 + 死代码，随删死代码一并处理」，并下调语气 |
| #8：`--smoke` 污染生产 | 复核成立，他按 **SEC-12 的硬证据**采信：`control_api_health.detail = {ok:true, tabs:2, accounts:3}`（smoke 期间注册表里 = smoke-a + smoke-b + 1 个真实账号） | 无需改正文；补一条他的实测：`%APPDATA%\ai-devteam-desktop\Partitions\` 有 **6 个分区**（含 `acct-smoke-a/b`）而 `accounts.json` 只有 **4 条** → **注册表与分区已漂移**，与 PRD-03（同名跨平台共用）叠加后「账号/分区」对不上账 |
| 缺一条升级点 | 他指 `/navigate` 的 `loadURL` 还接受 **`file://`** → 叠加 `/tabs/:id/text` 或 `/eval` = **任意本地文件读取** | 已并入 PRD-01 影响③（我 node 复核 `hostAllowed('file:///…')===false`，但该路径根本不调用它，故成立），并注明出处 SEC-01 |

**口径对齐结论**：`/navigate` 那条我们同判 🔴P0（他 SEC-01 我 PRD-01，不重复计数）；10 条里 9 条同源（对应 SEC-01/02/03/04/05/10/12/13/15/17+CROSS）；**产品与安全在本轮没有互相矛盾的建议**——他走「白名单收敛工单（SEC-08）」我走「平台收回到 3 家（PRD-08）」，是同一件事的两个入口，可合并成一个工单。

---

## 9. 与 QA 报告的交叉核对（2026-12-31 二次回填）

QA（`_raw/code-review-qa-2026-12-31.md`，38 条，新增「附录 B · 跨评审合入与更正」QA-30~38）已核对我上轮发的 5 点，全部同意并各有独立佐证。我按其回评**再改正文 3 处**：

| 我 / 我发给 QA 的 | QA 回评（采信） | 我回填到哪 |
|---|---|---|
| PRD-06 表 A7：「`/type` 无选择器、不先 focus」 | **补一层更要紧的**（QA-05）：`/type` **注入后不回读**，`{ok:true, chars}` 只按 `payload.text.length` 算 → 可能「返回成功但一个字没进去」，即 L10 的第二次同构失灵（第一次是 `AUTH_OK` 假阳性） | PRD-06 表 A7 行已补 |
| PRD-14 `AUTH_OK` 假阳性 | 独立同判 **P0（QA-01）**，并指出所以「`RUN-174405` 三平台 AUTH_OK」这条证据在探针修好前**强度不足**，不能当 A2/A3 定论 | PRD-06 影响段已补该限定；PRD-14 结论不变 |
| 我说「`reopen_tabs.py` 会把 smoke 账号当真实账号重开」 | 接受并立 **QA-32（P1）**：「之前只记了 smoke 污染账号表，没追到复现脚本会重开 smoke 账号这一步」 | 无需改；两报告互相引用 |
| 我说「`--smoke` 污染生产注册表」（PRD-10） | 实测补充（QA-34）：`Partitions\` 6 个 vs `accounts.json` 4 条 → **有人手工删了注册表却没删分区目录**，「清理测试污染」目前只能手删且删不干净 | 已在 §8 记 6 vs 4；这里补一句归因「人工删表未删分区」 |
| 我说 Q2 需定「专用测试账号」+ 命名 | 补（QA-38）：**改 accountId 即换 partition = 要重登** → 命名规范必须在下一轮采集前定死 | Q2 行已补 |
| ——（我没提） | QA 把「B0 基线未按 ADR-009 修订」立成可判定项 **QA-37（P2）**：`B0-PLAN v1.3` 出来前 `evidence/desktop-shell/**` 一律标 exploratory、不计入 G0-2/G0-3；v1.3 需覆盖 A1/A8-HAR/A14-截断/control.json 交接 + 6 条新安全负面用例 | 与我 PRD-11 同源，口径一致；**建议 team-lead 直接采用 QA-37 的表述落文**（比我的「建议交 QA 出 v1.3」更可判定） |
| ——（我没提） | QA 把「负向对照」立 **QA-30 升 P0**（含 `file://`、3 条导航/协议负向 TC + mutation「注释掉 `hostAllowed` 必须变红」）、redirect/download/permission 归 **QA-31** | 与我 PRD-19 同源、口径一致；**我同意 QA-30 的 P0 定级**（`file://` 已升级为任意本地文件读取），PRD-19 保留在我这边 P2 区仅为排序方便、不代表我对它的定级高于/低于 QA——汇总时请以 **QA-30 = P0** 为准 |

**三方（产品 / 安全 / QA）独立性检验**：`/navigate` 白名单绕过三方独立命中（PRD-01 / SEC-01 / QA-30）；`AUTH_OK` 假阳性两方独立命中（PRD-14 / QA-01）；B0 基线未修订两方（PRD-11 / QA-37）；`--smoke` 污染三方（PRD-10 / SEC-12 / QA-32+34）。**无互相矛盾的建议，无需用户裁决的分歧**——剩下要用户答的仍是 §7 的 Q1~Q7。

---

## 附：本轮读过的文件（供复核复现）

`desktop/src/main.js`(245) · `tabs.js`(162) · `accounts.js`(62) · `platforms.js`(111) · `preload.js`(13) · `renderer.js`(37) · `index.html`(23) · `newtab.html`(30) · `newtab.js`(42) · `newtab-preload.js`(7) · `style.css`(55) · `desktop/package.json`(14) · `desktop/README.md`(54) · `desktop/.gitignore` · `batch0/scripts/desktop/probe_all.py`(88) · `reopen_tabs.py`(38) · `batch0/scripts/browser/launch_profile.py`(103) · `batch0/scripts/{validate_verdict,gate_truth_table,evidence_manifest,make_fixtures}.py` · `batch0/config.yaml` · `batch0/platforms.yaml` · `batch0/.gitignore` · `batch0/evidence/desktop-shell/*`（probe-summary.json / smoke-result.json / doubao-isolation-check.json） · `deliverables/gstack/design-desktop-shell-ai-devteam-2026-12-30.md` · `project-charter-ai-devteam-v1.0-2026-12-30.md`（§1-§5.1/§7.4/§9-§14） · `docs/batch0-execution-plan.md`（头部/§0） · `deliverables/gstack/_raw/batch0-plan-2026-12-30.md`（B0-03~06、B0-N 系列） · `README.md`（根） · `_raw/product-review-2026-12-30.md`（C1/C2/C3 相关段）

**未做**：未运行 Electron / 未启动 `--smoke`（避免干扰用户实例）/ 未修改任何被审文件（仅新增本报告）。
