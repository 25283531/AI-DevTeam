# 代码级缺陷与根因审查（调查员 / gstack-investigator）

| 项目 | 内容 |
|------|------|
| 审查角色 | 调查员（Debug / 根因 / 代码质量） |
| 审查日期 | 2026-12-31 |
| 基线 commit | `7f18b988a9c22901adb353bfc83cda058c1cc186`（`feat(desktop): 控制 API 增加 CDP 输入/回车/按键接口…`），工作区干净（`git status` 无改动） |
| 审查对象 | `desktop/src/*`（JS 8 个 + HTML 2 个 + CSS 1 个）、`desktop/package.json`、`batch0/scripts/**`（7 个 py）、`batch0/config.yaml`、`batch0/platforms.yaml`、`batch0/fixtures/verdict.schema.json`，共 1924 行 |
| 环境 | Windows / Git Bash；Node v22.22.2；Python 3.13.14；jsonschema 4.26.0；electron 45.8.3（已安装于 `desktop/node_modules`） |
| 方法 | ① 逐文件静态审查（全量读完 22 个文件）；② `node --check` / `py_compile`；③ 运行确定性脚本 + 在临时目录重放夹具生成器；④ 用 Node 在临时 `LOCALAPPDATA` 下单测 `accounts.js`、`platforms.js` 纯逻辑；⑤ 只读比对 `%LOCALAPPDATA%\ai-devteam` 与 `batch0/evidence/desktop-shell` 的现场数据；⑥ 对照 `desktop/node_modules/electron/electron.d.ts` 中的官方 API 注释核对 API 语义 |
| 限制 | **未启动 Electron 应用**（按要求避免弹窗/写 `%LOCALAPPDATA%`/干扰用户实例）。所有 Electron 运行时行为均为静态推理 + 类型声明核对，已逐条标注“未运行验证”。未改动任何代码/夹具/证据 |

---

## 1. 验证命令与结果摘要

| # | 命令 | 结果 |
|---|------|------|
| V-1 | `node --check` × 8 个 JS（main/tabs/accounts/platforms/preload/renderer/newtab-preload/newtab） | **8/8 OK**，无语法错误 |
| V-2 | `python -m py_compile` × 7 个 py | **7/7 OK** |
| V-3 | `python batch0/scripts/gate_truth_table.py` | **GATE TRUTH TABLE 16/16 MATCH · RECOMPUTE UNIT 5/5 PASS**，exit 0 |
| V-4 | `python batch0/scripts/validate_verdict.py --fixtures batch0/fixtures/review --invalid batch0/fixtures/invalid --round-commit-sha 3f9a1c2b7d4e5f60718293a4b5c6d7e8f9012345 --round-nonce b7e3f1a9c4d2086f5a1b9c0d3e7f2a48 --manifest-sha256 9c1f4b2a7e83d5f06a4b9c2d1e8f7a3b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f` | **VALID 4/4 PASS · INVALID 17/17 REJECTED**，exit 0 |
| V-5 | `python batch0/scripts/evidence_manifest.py --verify`（只读） | `EVIDENCE MANIFEST OK (23 files, 0 mismatch)`，exit 0，但打印 **17 个 `ADDED`**（见 INV-12） |
| V-6 | 把 `make_fixtures.py` 复制到临时目录重放（不动仓库 fixtures），逐文件 sha256 对比 | 生成的 24 个文件（long-diff / multi-file / anchors / 4 valid / 17 invalid）与仓库**逐字节一致**；`verdict.schema.json` 不由生成器产出（手写）。可重放性 ✓ |
| V-7 | Node 直调 `platforms.js#hostAllowed` 14 组边界用例 | 主流用例正确（`evil.com`/`chatgpt.com.evil.com`/`evilchatgpt.com`/`http:` 全拒绝；`accounts.google.com` 全平台放行）；但 `[::1]`/`169.254.169.254`/`0.0.0.0`/`[::ffff:127.0.0.1]` 在 custom 平台**放行**（见 INV-14） |
| V-8 | Node 在临时 `LOCALAPPDATA` 下实例化 `Accounts`，调用 `ensure(undefined,'chatgpt')` / `ensure(null,'claude')` / `ensure('acct1','chatgpt')→ensure('acct1','claude')` | **复现**：`undefined`/`null` 不抛错，生成 `persist:acct-undefined`、`persist:acct-null`，其中 `undefined` 那条**无 `id` 字段**；同 id 换平台后 `platform` 仍是旧值（见 INV-01 / INV-11） |
| V-9 | 只读检查 `%LOCALAPPDATA%\ai-devteam\accounts.json` 与 smoke 证据时间线 | 17:30 的 smoke（`run-20261230-173142/smoke-result.json`，UTC 09:30:33Z）创建了 `smoke-a`/`smoke-b`，但 17:39 的 `accounts.json`（UTC 09:39Z）里**没有**这两条，且键顺序（5205, 1835205, pdszxh, hyil5078）与 `created_at` 时间顺序（pdszxh 08:44 → hyil5078 09:37 → 1835205 09:38 → 5205 09:39）不一致（见 INV-04 / INV-06） |
| V-10 | `electron.d.ts` 注释核对 | `will-navigate`/`will-frame-navigate` 明确“**不**为 `webContents.loadURL`/`back` 发出”（electron.d.ts:18714-18715）；`will-redirect` 是独立事件（18854）；`keyCode` “Should only use valid Accelerator key codes”（9977-9980）；`debugger.sendCommand` “若在目标导航前调用，Promise 可能直到导航发生才 resolve”（8141 前注释） |
| V-11 | `%LOCALAPPDATA%\ai-devteam\control.json`（只读） | 指向 pid 32660 / port 57287（18:20 写入）；当前 `tasklist` 无 electron 进程 → **已过期文件残留**（见 INV-17） |
| V-12 | 目视 `evidence/desktop-shell/RUN-20261230-174405/*/01-probe.png` 文件大小 | 4 张 37–133KB 各不相同（非空白）→ 隐藏（非 active）标签的 `capturePage()` 在本环境可用，**不列为缺陷** |
| V-13 | `python -c` 验证 `"\ufeff{…}".lstrip()` 与 `json.loads` | BOM 前缀导致 `startswith('{')` 为 False、`json.loads` 抛 `JSONDecodeError` → `validate_verdict` 会返回 `NOT_JSON`（见 INV-20） |
| V-14 | `grep` 检索 `batch0/scripts` 中对 `platforms.yaml`/`config.yaml`/`verdict.schema.json`/`anchors.json` 的引用 | 仅 `verdict.schema.json`（validate_verdict.py:17）与 `anchors.json`（make_fixtures.py:209 写入）被触及；**两个 yaml 无任何代码读取**（见 INV-23） |

---

## 2. 总体结论

**代码健康度：6.5 / 10（语法与确定性脚本全绿；控制面契约与跨进程状态一致性存在 fail-open 与状态漂移，需在收紧集成前修掉）。**

一句话：`batch0/scripts` 的确定性脚本与夹具质量高、可重放；问题集中在 `desktop/src`——**校验边界是 fail-open（缺 accountId 不报错反而共享分区、白名单挡不住 `loadURL`），运行态状态没有单一事实源（activeId 不广播、accounts.json/control.json 多实例全量覆盖、smoke 写生产注册表）**，以及探针的五态分类与规范（plan §A4）不一致，会把网络失败误报成 `UI_CHANGED`、把“输入框还在但发送按钮没了”误报成 `AUTH_OK`。

严重度分布：**🔴P0 ×2 · 🟠P1 ×2 · 🟡P2 ×12 · 🟢P3/建议 ×11**（共 27 条）。

---

## 3. Bug / 缺陷清单

> 格式：位置（文件:行）→ 证据片段 → 触发/复现 → 影响 → 修复建议 → 置信度。
> 未特殊标注者均为静态代码证据已坐实（含 Node 实测）；凡涉及 Electron 运行时行为的，标“**未运行验证（静态推理）**”。

### 🔴 P0

#### INV-01 `Accounts.ensure()` 对缺失/非法 accountId fail-open → 共享 `persist:acct-undefined` 分区 + 注册表脏记录
- **位置**：`desktop/src/accounts.js:43-55`（核心是 `:44`）；调用方 `desktop/src/tabs.js:37-38`；控制 API 入口 `desktop/src/main.js:64-68, 106-110`
```js
// accounts.js:43-44
ensure(accountId, platform) {
  if (!ID_RE.test(accountId)) throw new Error(`invalid account id: ${accountId}`);
// accounts.js:8  const ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
```
- **证据 / 复现（V-8 实测）**：`RegExp.test` 会把参数 `ToString`：`ID_RE.test(undefined) === true`（"undefined" 恰好 9 个小写字母，合法）、`test(null) === true`、`test(123) === true`。实测结果：
  - `ensure(undefined,'chatgpt')` → 不抛错，写入 `{"platform":"chatgpt","partition":"persist:acct-undefined",...}`（**没有 `id` 字段**）
  - `ensure(null,'claude')` → `{"id":null,"platform":"claude","partition":"persist:acct-null",...}`
  - 触发路径：`POST /tabs` body 只带 `{"platform":"chatgpt"}`（编排器漏字段/拼错键名）→ `tabs.create(undefined,'chatgpt')` → `PLATFORMS[undefined]` 不存在会先抛错？**不会**：`PLATFORMS['chatgpt']` 存在，只有 `accountId` 缺失 → 直接落到 `ensure(undefined)`。任一调用方漏 accountId 都会命中。
- **影响**：① 隔离边界 fail-open——两个漏传 accountId 的调用会共用同一 `persist:acct-undefined` 分区，**登录态互相串号**（直接违反 M-01/ADR-009 的核心卖点）；② `accounts.json` 被写入无 `id` 的脏记录，`accounts:list` 返回缺字段对象；③ 控制 API 无任何入参 schema 校验（`main.js:107` 直接透传）。
- **修复建议**：`ensure()` 首行做类型校验 `if (typeof accountId !== 'string' || !ID_RE.test(accountId)) throw …`；`partitionOf()` 同样校验；`tabs.create()` 对 `accountId`/`platform` 显式判空；控制 API 增加最小 body 校验（缺字段返回 400 而非 500）。
- **置信度**：高（已实测复现）。

#### INV-02 导航白名单（M-11）对程序化 `loadURL` 完全不生效；`will-redirect` 未拦截 → 与 README/设计的契约相反
- **位置**：`desktop/src/tabs.js:54-66`（仅注册 `will-navigate` + `setWindowOpenHandler`）、`desktop/src/tabs.js:72-74`（`create` 直接加载 `opts.url`）；`desktop/src/main.js:115-119`（`POST /tabs/:id/navigate`）；`desktop/README.md` 控制 API 表：“`POST /tabs/:id/navigate` `{url}`（**受平台白名单约束**）”
```js
// tabs.js:72-74
const target = opts.url || pdef.url;
if (target && target !== 'about:blank') {
  view.webContents.loadURL(target).catch(err => console.warn('[nav] load error:', err.message));
}
// main.js:115-119
if (req.method === 'POST' && seg[2] === 'navigate') {
  const t = tabs.get(id);
  await t.view.webContents.loadURL(payload.url);   // 没有任何 hostAllowed 检查
```
- **证据**：Electron 类型声明自带文档（`electron.d.ts:18714-18715`）：“*This event will not emit when the navigation is started programmatically with APIs like `webContents.loadURL` and `webContents.back`*”。因此 `will-navigate` 只能拦页面内跳转/用户点击；`loadURL` 路径（`create` 的 `opts.url`、控制 API `/navigate`、`setWindowOpenHandler` 内的 `loadURL` 是唯一有前置校验的例外）全部绕过白名单。另外服务端 302 走 `will-redirect`（`electron.d.ts:18854`），此处未注册监听 → 重定向到白名单外域名不会被拦。
- **触发/复现**：`POST /tabs {"accountId":"x","platform":"chatgpt","url":"https://example.com/"}`，或对已有标签 `POST /tabs/<id>/navigate {"url":"https://example.com/"}` → 成功加载，白名单未介入。（也可从页面发起 `location.href='https://example.com'` 后被 `will-navigate` 拦，证明两个入口行为不一致。）
- **影响**：M-11 是桌面壳最重要的安全约束（设计文档 §2.2 / README “安全约束”），而编排器正是通过 `/navigate` 驱动标签——白名单名义存在、实际可被自家 API 一步绕过；重定向链路亦是旁路。**与安全官视角重叠**，此处给出的是“实现 – 文档契约差异 + Electron 官方事件语义”的可复现证据。
- **修复建议**：抽一个 `safeLoad(tab, url)`：`if (!hostAllowed(url, tab.platform, tab.extraHosts)) throw`，`create` 的 `opts.url`、`/navigate`、`setWindowOpenHandler`、`will-redirect` 四处统一走它；`will-redirect` 里 `e.preventDefault()`；为空/非 https 直接拒绝。
- **置信度**：高（API 语义来自 electron.d.ts 官方注释；未在运行态实测，未启动 Electron）。

---

### 🟠 P1

#### INV-03 五态探针分类失真：`NETWORK_ERROR` 实际不可达；`hasSend` 计算后未使用 → “发送按钮消失”误报 `AUTH_OK`
- **位置**：`desktop/src/tabs.js:128-159`（分类逻辑 `:150-158`，`hasSend` `:144`；`NETWORK_ERROR` 只在 `:147-149` 的 `executeJavaScript` 异常分支出现）
```js
// tabs.js:143-145
hasInput: q(${JSON.stringify(selectors.input || [])}),
hasSend: q(${JSON.stringify(selectors.send || [])}),   // 计算了，后面从未读取
// tabs.js:157-158
if (info.hasInput) return { state: 'AUTH_OK', url, title: info.title };
return { state: 'UI_CHANGED', url, title: info.title };
```
- **证据**：① `NETWORK_ERROR` 仅在 `executeJavaScript` reject 时产生；导航失败（`ERR_NAME_NOT_RESOLVED`/`ERR_CONNECTION_REFUSED`/HTTP 5xx）在 Electron 里是**正常渲染错误页**，`executeJavaScript` 成功返回 `title:'…'`、`text:''`、`hasInput:false` → 落入 `UI_CHANGED`。代码没有监听 `did-fail-load`，也没有读 HTTP 状态。对照规范 `batch0-plan-2026-12-30.md:340`（A4）：“`NETWORK_ERROR` = 导航 HTTP ≥ 400 或 goto 抛异常”；“`UI_CHANGED` = 输入框**或发送按钮**选择器全部失配”。② `hasSend` 只算不用 → 输入框在、发送按钮全部失配时仍返回 `AUTH_OK`。
- **触发/复现**：断网/域名被墙时对 chatgpt 标签调 `POST /tabs/<id>/probe` → 返回 `UI_CHANGED` 而非 `NETWORK_ERROR`；改版后只删掉发送按钮（保留输入框）→ 返回 `AUTH_OK`。
- **影响**：编排器的门禁与重试策略按五态分派（AUTH_EXPIRED→人工、NETWORK_ERROR→重试、UI_CHANGED→阻断告警），错误状态会把“网络抖动”当“页面改版”、把“页面改版”当“已登录”，最终产出的证据结论与真实情况不符——这正好污染产品的核心资产（可信证据）。现有 `probe-summary.json` 四条均 `AUTH_OK`，其中 doubao 的 URL 带 `?from_login=1`，说明该分支的判别力本就偏弱。
- **修复建议**：`probe` 前后注册 `did-fail-load`/`did-navigate` 记录错误码；`executeJavaScript` 前判断 `wc.getURL()` 是否 `chrome-error://`；按规范把 `hasSend` 纳入判定（`hasInput && hasSend` 才 `AUTH_OK`；`hasInput && !hasSend` → `UI_CHANGED`）；补 `Cloudflare`/`unusual activity`/`滑块` 关键词。
- **置信度**：高（静态推理，代码路径确定；未在运行态造网络故障验证）。

#### INV-04 多实例无单实例锁 + `accounts.json`/`control.json` 全量覆盖写 → 丢更新 / 状态互相踩踏（现场数据疑似已发生）
- **位置**：`desktop/src/main.js:229-242`（启动入口，无 `app.requestSingleInstanceLock()`）、`desktop/src/accounts.js:16-21`（构造时一次性读入内存）、`desktop/src/accounts.js:34-37`（`save()` 把内存全量写回）、`desktop/src/main.js:179-189`（`control.json` 覆盖写）
```js
// accounts.js:16-21
constructor() { ...; this.data = { accounts: {} }; this.load(); }   // 只在启动读一次
// accounts.js:34-37
save() { fs.mkdirSync(this.dir, { recursive: true });
         fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2), 'utf8'); }  // 全量覆盖，非合并、非原子
```
- **证据（V-9 现场数据）**：17:30 的 `npm run smoke` 在真实 `%LOCALAPPDATA%\ai-devteam\accounts.json` 里创建了 `smoke-a`/`smoke-b`（`batch0/evidence/desktop-shell/run-20261230-173142/smoke-result.json` 记为 `persist:acct-smoke-a/b`）；但 17:39 的 `accounts.json` 只有 4 个真实账号、**没有** smoke 两条，且键顺序与 `created_at` 时间序不一致（5205, 1835205, pdszxh, hyil5078）。这与“另一个已在运行的实例用它的旧内存快照整文件覆盖”完全吻合（也可能有人手工编辑过，故现场证据按“疑似”计）；但**代码层面缺失**是确凿的：无单实例锁、只在启动读一次、每次 `ensure` 全量覆盖、无临时文件+rename 原子写、无重读合并。
- **触发/复现**：开两个桌面实例（双击两次，或 smoke 与正式实例并存）→ 实例 A 建账号 → 实例 B 建账号，B 的快照不含 A 的新账号 → A 的账号记录被覆盖丢失；两实例还共享同一 Electron `userData`（`persist:acct-*` 目录），并发打开同一分区有 LevelDB/SQLite 锁冲突与损坏风险；`control.json` 只会留下最后启动那一个的 token/port（当前残留 pid 32660 已死，见 INV-17）。
- **影响**：账号注册表丢失/串乱 → `reopen_tabs` 少开标签或开错平台；编排器读到失效端口/token；分区数据可能损坏。属于状态一致性（state corruption）类根因。
- **修复建议**：启动时 `const got = app.requestSingleInstanceLock(); if (!got) app.quit();` 并在 `second-instance` 聚焦主窗口；`save()` 改为“临时文件写 + `fs.renameSync` 原子替换”，并在写前 `load()` 合并（或直接用文件锁）；`control.json` 退出时删除（`before-quit` 里 `fs.rmSync(…, {force:true})`）。
- **置信度**：代码缺陷高；现场丢失归因中（有替代解释“人工编辑”）。

---

### 🟡 P2

#### INV-05 标签栏 active 高亮永不生效：`broadcast` 不带 `activeId`，渲染端却拿 `state.activeId` 比较
- **位置**：`desktop/src/main.js:42-46`（payload 只有 `{tabs, accounts}`）、`desktop/src/renderer.js:14` 与 `:33`、`desktop/src/tabs.js:84`（每个 tab 其实已带 `active` 字段，渲染端没用）
```js
// main.js:44
win.webContents.send('tabs:changed', { tabs: tabs ? tabs.list() : [], accounts: accounts ? accounts.list() : [] });
// renderer.js:14 / 33
el.className = 'tab' + (t.id === state.activeId ? ' active' : '');
window.api.onChanged((data) => { state = { ...state, ...data }; render(); });
```
- **触发/复现**：启动 → `refresh()` 时还没有标签，`activeId = null`；点“＋”建第一个标签，`tabs.create` 后广播里没有 `activeId`，`{...state}` 保留旧 `null` → 没有任何 `.tab` 获得 `active` 类；之后点标签 / 关标签同样只广播 `{tabs, accounts}`，`activeId` 永远是启动时那一个值（`refresh()` 只在启动跑一次）。
- **影响**：用户无法从标签栏看出当前显示的是哪个账号标签（多账号场景核心 UI 反馈缺失）；`tabs:list` 返回的 `active` 字段也成为死数据。
- **修复建议**：最小改动——`renderer.js:14` 改用 `t.active`；或 `broadcast()` 补 `activeId: tabs ? tabs.activeId : null`。
- **置信度**：高（静态推理；未运行 Electron）。

#### INV-06 `--smoke` 写入真实生产注册表与真实分区（测试隔离失效）
- **位置**：`desktop/src/main.js:193-227`（`smoke()` 用 `accounts.ensure('smoke-a'…)`），`desktop/src/accounts.js:10-13`（`baseDir()` 固定 `%LOCALAPPDATA%/ai-devteam`，无 env 覆盖钩子）
- **证据**：现有仓库证据 `run-20261230-164229/smoke-result.json` 明确写着 `persist:acct-smoke-a`、`persist:acct-smoke-b` 写进了真实注册表（详见 INV-04 的 V-9）。
- **触发**：`cd desktop && npm run smoke`。
- **影响**：真实用户注册表被塞进 `smoke-a`/`smoke-b`（会出现在 `accounts:list`，会被 `reopen_tabs` 尝试重开并访问 chatgpt.com）；产生两个一次性分区目录长期滞留；与正在运行的正式实例互相覆盖 `accounts.json` / `control.json`（放大 INV-04）。
- **修复建议**：`baseDir()` 支持 `AI_DEVTEAM_HOME` 覆盖；smoke 模式用临时目录（启动参数 `--smoke` 时 `fs.mkdtempSync` 并 `app.setPath('userData', …)`）；smoke 结束清理。
- **置信度**：高。

#### INV-07 `webContents.debugger` 只 attach 不 detach；attach 失败/已被占用直接 500
- **位置**：`desktop/src/main.js:139-140`（`/type`）、`:147-150`（`/enter`）；关闭标签 `desktop/src/tabs.js:109`（`webContents.close()` 前不 detach）
```js
if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
await wc.debugger.sendCommand('Input.insertText', { text: payload.text || '' });
```
- **触发/复现**：任一标签调过 `/type` 或 `/enter` 后，debugger 会一直挂在 `webContents` 上直到标签关闭；期间该标签 DevTools 无法再附加；若标签被外部（或用户按 F12）先 attach，`attach()` 抛 `Debugger is already attached` → 外层 catch → 500（`toast` 里只剩 `error: "Debugger is already attached to the target"`）；`wc.close()` 时带 attached debugger 属未定义清理顺序（try/catch 吞掉，见 INV-21）。
- **影响**：资源泄漏（debugger 会话）+ 间歇性 500。另据 `electron.d.ts:8141` 前注释：`sendCommand` 若在目标**尚未完成首次导航**时调用，Promise 可能直到导航发生才 resolve → `/type`、`/enter` 无超时会挂住（与 INV-08 叠加）。
- **修复建议**：`try/finally` 保证 `detach()`；或每个标签持有一个 `DebuggerController`，attach 失败时降级到 `sendInputEvent`；`sendCommand` 包 `Promise.race` 超时（如 5s）；`tabs.close()` 里先 `if (wc.debugger.isAttached()) wc.debugger.detach()` 再 `close()`。
- **置信度**：高（静态推理；API 语义来自 electron.d.ts；“带 debugger close 的实际崩溃”未运行验证）。

#### INV-08 `probe()` 等待 `did-stop-loading` 无超时、无销毁保护 → 标签被关/页面不触发事件时永久挂起
- **位置**：`desktop/src/tabs.js:131`
```js
if (wc.isLoading()) await new Promise(r => wc.once('did-stop-loading', r));
```
- **触发/复现**：`probe` 调用时标签仍在加载，随后用户/编排器 `DELETE /tabs/:id` 关闭该标签 → `did-stop-loading` 永不触发 → Promise 永挂；对应 HTTP 请求挂着（`probe_all.py` 的 `urlopen(timeout=120)` 客户端超时后，服务端 Promise 与 `once` 监听仍然滞留）。极端页（长轮询/挂起导航）同理。
- **影响**：请求堆积、监听泄漏；`probe_all` 超时中断整轮证据采集（INV-23）。
- **修复建议**：`Promise.race([oncePromise, timeout(15000)])`；监听 `destroyed`/`closed` 提前 reject；超时返回 `{state:'NETWORK_ERROR', error:'load timeout'}` 或在五态中明确归类；`finally` 移除监听（`wc.removeListener`）。
- **置信度**：高（静态推理）。

#### INV-09 `POST /tabs/:id/key` 对字母等按键不产生任何输入；`code` 变量是死代码
- **位置**：`desktop/src/main.js:153-163`
```js
const key = payload.key || 'Enter';
const code = payload.code || key;                       // 只用于回包，不参与任何逻辑
wc.sendInputEvent({ type: 'keyDown', keyCode: key });
if (key === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' });   // 只有 Enter 有 char
wc.sendInputEvent({ type: 'keyUp', keyCode: key });
return send(200, { ok: true, key, code });
```
- **触发/复现**：`POST /tabs/<id>/key {"key":"a"}` → 返回 `{ok:true}` 但页面没有任何字符输入（`sendInputEvent` 只发 keyDown/keyUp 不会产生文本，必须有 `char` 事件）；只有 `key:'Enter'` 走特判才有效。且 `key` 不做白名单校验（`electron.d.ts:9977-9980` 要求合法 Accelerator key code，非法值静默无效）。
- **影响**：控制 API 静默假成功（`ok:true` 但无效果），编排器会误判为已发送；`/key`（`sendInputEvent`）与 `/enter`（CDP `Input.dispatchKeyEvent`）两套机制并存，同一按键行为不一致。
- **修复建议**：`/key` 统一改为 CDP `Input.dispatchKeyEvent`（与 `/enter` 一致，按 key 映射文本/虚拟键码），或按字符拆成 `Input.insertText`；对 `key` 做白名单 + 删除 `code` 死变量；返回实际是否生效。
- **置信度**：高（静态推理，Electron 输入事件语义为已知行为；未运行验证）。

#### INV-10 自定义平台 URL 不落盘 → 重启后 `reopen_tabs.py` 无法重开（500）
- **位置**：`desktop/src/accounts.js:46-51`（记录只有 `id/platform/partition/created_at`，无 `url`）；`desktop/src/tabs.js:32`（`custom` 必须有 url）；`batch0/scripts/desktop/reopen_tabs.py:30`
```python
t = api("POST", "/tabs", {"accountId": aid, "platform": a["platform"]})   # 不带 url
```
- **触发/复现**：建一个 `platform=custom` 的账号标签（`https://example.com/chat`）→ 重启桌面壳 → `python batch0/scripts/desktop/reopen_tabs.py` 对该账号发 `POST /tabs {accountId, platform:"custom"}` → `tabs.create` 抛 `custom platform requires url` → 控制 API 500 → `urlopen` 抛 `HTTPError` → 脚本 traceback 中断，后续账号不再重开。
- **影响**：自定义 URL 平台（commit 4e3799a 新增能力）重启后不可恢复，且一条坏账号会打断整个重开流程；`extraHosts` 也随之丢失。
- **修复建议**：`accounts.json` 记录 `url`（`ensure` 增参或单独 `setUrl`）；`reopen_tabs.py` 透传 `a.get("url")` 并对单条失败 try/except 继续。
- **置信度**：高（静态推理）。

#### INV-11 `Accounts.ensure()` 对已有 accountId 忽略新 platform → 注册表 `platform` 陈旧
- **位置**：`desktop/src/accounts.js:45-54`
- **证据（V-8 实测）**：`ensure('acct1','chatgpt')` 后再 `ensure('acct1','claude')` → 返回/落盘的仍是 `"platform":"chatgpt"`。
- **触发**：同一 `accountId` 先按 chatgpt 建标签，之后按 claude 建标签（合法：ID_RE 不约束平台）。
- **影响**：`accounts.json` 的 `platform` 与真实标签不一致 → `reopen_tabs.py` 会用旧平台重开（打开错误站点）；`accounts:list` 误导。
- **修复建议**：`ensure` 时若 `existing.platform !== platform`，显式要么更新（并考虑 partition 是否跨平台复用是否允许），要么直接 reject 并提示换 accountId；不要静默保留旧值。
- **置信度**：高（已实测）。

#### INV-12 `evidence_manifest.py --verify` 不计入 `ADDED` → 证据目录新增文件仍报 `OK (0 mismatch)`
- **位置**：`batch0/scripts/evidence_manifest.py:57-68`
```python
mismatch = len(missing) + len(changed)          # added 只打印，不计入 mismatch
...
print(f"EVIDENCE MANIFEST {'OK' if mismatch == 0 else 'FAIL'} ({len(cur)} files, {mismatch} mismatch)")
```
- **证据（V-5 实测）**：当前仓库执行结果 `EVIDENCE MANIFEST OK (23 files, 0 mismatch)`，而同一输出里有 **17 行 `ADDED`**（`desktop-shell/RUN-…` 下全部文件、`run-20261230-164229/control.json`（含 token）等）。
- **影响**：证据清单的用途是“冻结可复现证据包”；新增未登记的证据/夹带文件不会让 verify 失败，等于完整性校验只覆盖“旧文件没改/没删”，不覆盖“多了什么”。`run-20261230-164229/control.json` 这种带 token 的拷贝被静默放行即为实例。
- **修复建议**：`mismatch = len(missing) + len(changed) + len(added)`；若业务上允许追加，则至少提供 `--allow-added` 显式开关，默认 fail。
- **置信度**：高（已实测）。

#### INV-13 `recompute()` 双实现 + `p2_reviewer_count` 语义分叉：校验器与门禁对同一份 verdict 可给出相反结论
- **位置**：`batch0/scripts/validate_verdict.py:43-53`（调用点 `:119`，永远用默认 `p2_reviewer_count=1`）vs `batch0/scripts/gate_truth_table.py:14-23`（调用点 `:60-61`，传 `round_obj.get("p2_reviewer_count", 1)`）
```python
# gate_truth_table.py:60-61
if v != recompute(r.get("findings") or [], p2_reviewer_count=round_obj.get("p2_reviewer_count", 1),
                  must_fix=round_obj.get("p2_must_fix", False)):
    return "BLOCKED", r     # 逐份报告重算时却用了“全局”的 p2_reviewer_count
```
- **触发/复现**：两份评审各提 1 条 open P2，各自 verdict=`PASS_WITH_NITS`。`validate_verdict` 侧（单份校验）判 `PASS_WITH_NITS` 合法；门禁若把 `p2_reviewer_count=2` 传进 `round_obj`，`status_of` 会用 count=2 逐份重算 → 期望 `FAIL` → 与 `PASS_WITH_NITS` 不一致 → 该报告被判 `BLOCKED` → 整轮 `PAUSED_AWAITING_HUMAN`，而不是规范想要的 `FIXING`（G16 out2）。另外 §6.7 纯函数被复制成两份源码，任何一边改动都会漂移（当前两份函数体一致，靠人肉同步）。
- **影响**：门禁结果依赖调用方是否恰好不传 `p2_reviewer_count`（默认路径 16/16 全绿掩盖了该分支）；维护期极易分叉。
- **修复建议**：抽 `batch0/scripts/gate_core.py` 单一实现，两个脚本 import；`recompute` 的 `p2_reviewer_count/must_fix` 只用于“阶段级”判定，单份 verdict 的重算固定 `(count=1, must_fix=False)`，把这两个参数从逐份校验路径移除；补一条 `p2_reviewer_count=2` 的反例用例。
- **置信度**：高（静态推理）。

#### INV-14 `hostAllowed` 内网拦截正则漏 IPv6/链路本地/0.0.0.0；`extraHosts` 来自 IPC 未校验
- **位置**：`desktop/src/platforms.js:100-105`
```js
if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
if (AUTH_HOSTS.some(...)) return true;
const extra = (extraHosts || []).map(h => String(h).toLowerCase());
```
- **证据（V-7 实测）**：`hostAllowed('https://[::1]/','custom',['[::1]']) === true`、`'https://169.254.169.254/latest/','custom',['169.254.169.254']` → `true`、`'https://0.0.0.0/','custom',['0.0.0.0']` → `true`、`'https://[::ffff:127.0.0.1]/','custom',['[::ffff:127.0.0.1]']` → `true`。原因是 URL 的 IPv6 hostname 带方括号、且正则只覆盖 IPv4 私网前缀。`extraHosts` 可由渲染进程经 IPC（`main.js:64-65` → `tabs.js:33`）传入任意主机名，当前唯一调用方 `preload.create` 不传，但 IPC 面本身敞开。
- **影响**：custom 平台（用户/编排器给 URL）可把标签指向本机回环/链路本地地址（本机服务、云元数据端点）；M-11“拒绝内网地址”不完整。`extraHosts` 绕过属于纵深防御缺失（渲染进程被 XSS 时可扩权，虽已 `contextIsolation`）。
- **修复建议**：用 `net.isIP()` 判定 IP 字面量，覆盖 `::1`、`fe80::/10`、`fc00::/7`、`::ffff:0:0/96`、`100.64.0.0/10`、`0.0.0.0/8`、`169.254.0.0/16`；`extraHosts` 不从 IPC 接收（只由 `custom` 的 URL 派生），并校验其不是 IP/内网。
- **置信度**：高（已实测，未运行 Electron）。

#### INV-15 控制 API 错误语义粗糙：未知标签 500、`DELETE`/`activate` 不存在也回 `ok:true`、异常消息原样外泄
- **位置**：`desktop/src/main.js:113-114, 174-177`；`desktop/src/tabs.js:92-96, 98-99, 105-107`
```js
if (req.method === 'DELETE' && seg.length === 2) { tabs.close(id); broadcast(); return send(200, { ok: true }); }
...
} catch (e) { return send(500, { error: e.message }); }
```
- **触发/复现**：`DELETE /tabs/tab-doesnotexist` → `tabs.close` 返回 `false` 被丢弃 → 200 `{ok:true}`；`POST /tabs/tab-doesnotexist/state` → `tabs.get` 抛 `no such tab` → 500 `{error:"no such tab: …"}`（应为 404）；`POST /tabs/<id>/eval {}` → 500 `{error:"Cannot read properties of undefined…"}`。
- **影响**：编排器无法区分“已删除/不存在/调用错误/内部异常”，重试与告警逻辑失准（把 4xx 级错误当 5xx 重试）；回包带内部栈信息（`e.message`）。
- **修复建议**：定义错误码映射：`no such tab`→404、`unknown platform/invalid account id/custom platform requires url`→400、其余→500 且仅回 `{error:'INTERNAL'}`+ 日志；`DELETE`/`activate` 返回真实结果（`{ok: closed}` / 404）。
- **置信度**：高（静态推理）。

#### INV-16 请求体用字符串 `+=` 拼 Buffer（UTF-8 多字节可被切坏）且无大小上限
- **位置**：`desktop/src/main.js:98-101`
```js
let body = '';
for await (const chunk of req) body += chunk;
```
- **触发/复现**：`/type` 传较大的中文 `text`（>1 个 TCP 分片，如 100KB+ 中文）时，chunk 边界可能落在 3 字节 UTF-8 字符中间，`Buffer.toString()` 逐块解码产生替换符 `\uFFFD` → 输入文本被破坏；且没有任何字节上限，大 body 直接进内存（本机 token 鉴权，风险有限但无界）。
- **影响**：偶发输入内容损坏（难复现）；无界内存增长。
- **修复建议**：收集 `const chunks=[]; chunks.push(chunk)` 后 `Buffer.concat(chunks).toString('utf8')`；加 `maxBody=1MB` 超限 413。
- **置信度**：高（静态推理，分片解码是 Node 常见坑）。

---

### 🟢 P3 / 建议

#### INV-17 `control.json` 退出不删除、启动不清理 → 残留失效端口/token；Python 客户端直接读文件无存活校验
- **位置**：`desktop/src/main.js:181-187, 245`；`batch0/scripts/desktop/probe_all.py:35-37`；`batch0/scripts/desktop/reopen_tabs.py:9-11`
- **证据（V-11）**：当前 `%LOCALAPPDATA%\ai-devteam\control.json` 指向 pid 32660 / token 已失效，但无 electron 进程在跑；`before-quit` 只 `controlServer.close()`，不删文件；`app.exit()`（smoke）甚至不走 `before-quit`。
- **影响**：编排器/脚本读到旧端口 → `ConnectionRefusedError` 或 401；且 token 明文残留在磁盘（安全面由安全官评）。
- **修复**：退出时删除 `control.json`（`process.on('exit')` 兜底）；客户端读 `control.json` 后先 `GET /health`（或校验 `pid` 存活）再继续，失败给出明确提示而非 traceback。
- **置信度**：高（已观察残留文件）。

#### INV-18 `app.whenReady().then(async …)` 无 `.catch()` → 启动异常静默悬挂
- **位置**：`desktop/src/main.js:229-242`
- **触发**：`accounts = new Accounts()` 或 `fs.mkdirSync/writeFileSync`（control.json）因权限/磁盘失败抛错 → Promise rejected 无人接 → 无窗口/无日志/进程挂在后台。
- **修复**：`.catch(err => { console.error(err); app.exit(1); })`；关键 I/O 加 try/catch 与用户可见错误框。
- **置信度**：高（静态推理）。

#### INV-19 `describe()` 未判 `webContents.isDestroyed()`；主窗口关闭后控制 API 仍在时的竞态
- **位置**：`desktop/src/tabs.js:80-86`；`desktop/src/main.js:39, 244-245`
- **触发**：窗口 `closed` → `win=null`，`window-all-closed` → `app.quit()`，在 `before-quit` 关闭 server 之前若有在途请求 `GET /tabs`/`/state` 调 `describe()` → `getURL()` 对已销毁 webContents 抛 `Object has been destroyed` → 500。属窄窗口竞态，但 `broadcast()` 已做了 `win.isDestroyed()` 保护，`describe()` 没做，风格不一致。
- **修复**：`describe` 开头 `if (tab.view.webContents.isDestroyed()) return {…, url:'', title:'', loading:false}`；`main.js` 在 `win.on('closed')` 里先 `controlServer?.close()`。
- **置信度**：中（静态推理）。

#### INV-20 `validate_verdict.py` 对 UTF-8 BOM 的 verdict 返回 `NOT_JSON`（错误码误判）
- **位置**：`batch0/scripts/validate_verdict.py:75-78`
- **证据（V-13 实测）**：`"\ufeff{...}".lstrip()` 仍以 `\ufeff` 开头 → `startswith('{')` 为 False → 返回 `NOT_JSON`；`json.loads` 对 BOM 也抛 `JSONDecodeError`。Windows 记事本/部分编辑器默认写 BOM。
- **影响**：一份语法合法的 verdict 被拒（fail-closed 方向安全），但拒绝码错误、诊断误导；若把 BOM 文件放进 `review/` 会整体 FAIL。
- **修复**：`text = text.lstrip('\ufeff \t\r\n')`（或 `encoding='utf-8-sig'` 读文件）再进入判断。
- **置信度**：高（已实测）。

#### INV-21 `tabs.close()` 空 catch 吞异常；`tab-<4B hex>` 32 位 id 可碰撞；创建即 3 次广播
- **位置**：`desktop/src/tabs.js:105-118`（`:108-109` 空 catch）、`:39`（`crypto.randomBytes(4)`）、`:70/76` + `desktop/src/main.js:65-66`（`create` 内 `activate→onChange`、`create→onChange`、handler 里再 `broadcast()`）
- **说明**：`removeChildView`/`webContents.close` 抛错被吞 → 若 `close()` 失败，tab 已从 Map 删除但 view 可能仍挂在 `contentView` 上成为“幽灵视图”拦截鼠标；32 位 id 在约 7.7 万次创建后碰撞概率达 ~50%（`tabs.set` 会覆盖同 id 旧记录 → 旧 WebContentsView 泄漏）；每次建标签触发 3 次全量 `describe` + 广播 + 渲染器整表 `innerHTML` 重建。
- **修复**：`close()` 失败至少 `console.warn` 并在 `catch` 里重试 `view.webContents.destroy()`；id 用 `crypto.randomUUID()` 或 8 字节；`create` 里去掉多余 `onChange`（只保留一处广播）。
- **置信度**：高（静态推理）。

#### INV-22 `validate_verdict.py` 主流程硬编码 `4/17` 且未知前缀反例自动通过；`evidence_manifest` 空目录生成 0 文件清单仍“GENERATED”
- **位置**：`batch0/scripts/validate_verdict.py:145-165`（`:158` `expected is None or code == expected`、`:163` 硬编码计数）；`batch0/scripts/evidence_manifest.py:37-46, 50-68`
- **说明**：`invalid/` 里混入任意未登记文件（README、`.DS_Store`、某人的草稿）→ `prefix='README'`、`expected=None` → 只要被拒即算 OK，但 `total_invalid` 变成 18 → `total_invalid == 17` 不成立 → 莫名其妙 exit 1；反之，若未知文件恰好“通过校验”，`not ok` 为 False → counted 0 → 也会挂，但归因不明。`evidence` 目录不存在/为空时 `--generate` 会静默写出 `file_count: 0` 的清单并打印成功。
- **修复**：`expected is None` 视为 `MISMATCH`（或忽略并单独打印 `UNREGISTERED`）；总数改为期望值由 `EXPECTED_CODES` 推导；`generate()` 里 `if not items: print(...); return 1`。
- **置信度**：高（静态分析）。

#### INV-23 `probe_all.py` 单标签失败中断整轮、`answer` 选择器是死配置、yaml 配置无代码读取（三方平台表漂移）
- **位置**：`batch0/scripts/desktop/probe_all.py:58-84`（循环内无 try/except，`:82` 的 summary 落盘在循环之后）、`:16-31`（`answer` 键）、`batch0/platforms.yaml`、`batch0/config.yaml`、`desktop/src/platforms.js:12-93`
- **说明**：任意一个标签的 `probe`/`eval`/`screenshot` 抛异常（如 HTTP 500、120s 超时）→ 直接 traceback，本轮已采集的 `dom.txt`/`01-probe.png` 保留但 **`probe-summary.json` 不落盘**（证据包不完整且无说明）；`SELECTORS[...]["answer"]` 从未被 `tabs.probe` 读取（死配置）；`grep` 确认**没有任何代码读取 `platforms.yaml` 或 `config.yaml`**（V-10 相关：`batch0/scripts` 中仅有 `verdict.schema.json` 被引用），平台清单在 `platforms.js`（16 个）、`platforms.yaml`（3 个）、`probe_all.py`（3 个）、`launch_profile.py`（3 个）四处各写一份，选择器在 `platforms.yaml` 与 `probe_all.py` 各写一份；`make_fixtures.py` 里的 `min_diff_lines=2200`/`min_bytes=102400` 也没读 `config.yaml`（当前数值恰好一致：实测 2714 行 / 106945B）。
- **修复**：循环体包 try/except 记录 `error` 到 `summary["tabs"][i]["error"]` 并继续；`summary` 改为增量写；删 `answer` 或让 `probe` 使用；单一平台定义来源（脚本读 `platforms.yaml` / 构建期生成 JSON 给桌面壳）。
- **置信度**：高（静态 + grep 证据）。

#### INV-24 `reopen_tabs.py` 的 `api()` 无超时、固定 `sleep(6)`；`openNewTabDialog` 未判 `win` 为空
- **位置**：`batch0/scripts/desktop/reopen_tabs.py:14-21`（`urlopen` 无 `timeout`）、`:32`（`time.sleep(6)` 之后直接打印 `loading=`，不等待加载结束）；`desktop/src/main.js:48-60`（`parent: win`，win 已为 null 时抛 TypeError，IPC reject，而 `renderer.js:35` 的 `window.api.newtabOpen()` 无 catch → 静默失败）
- **修复**：`urlopen(..., timeout=120)`；用轮询 `/tabs` 的 `loading` 字段直到全部 false（带上限）；`openNewTabDialog` 开头 `if (!win) return false`；renderer 对 `newtabOpen()` 加 `.catch`。
- **置信度**：高（静态推理）。

#### INV-25 `launch_profile.py`：用 `assert` 做参数校验（`-O` 下失效）、`LOCALAPPDATA` 回退目录与 `accounts.js` 不一致、无 try/finally、超时与用户关闭都 exit 0
- **位置**：`batch0/scripts/browser/launch_profile.py:24-26, 29-40, 50-51, 70-99`
- **说明**：`python -O` 会移除 `assert_isolation` 与 `assert targets`；`profile_root()` 在缺 `LOCALAPPDATA` 时回退 `~/ai-devteam/browser-profiles`，而 `accounts.js:11` 回退 `USERPROFILE/AppData/Local` → 两个 base 目录不一致（Windows 上不会触发，但 mock/CI 环境会）；`with sync_playwright()` 块内任一 `launch_persistent_context` 抛错（如 Chrome 被卸载）→ 已启动的 ctx 不关闭、`status` 无 `closed_at`；等待循环超时后仍 `return None` → exit 0，调用方无法区分“用户完成登录”与“超时未登录”。`--platform` 不传且不带 `--all` 时 `targets=[None]` → 裸 `AssertionError` 而非 argparse 用法错误。
- **修复**：`argparse` 用 `add_mutually_exclusive_group(required=True)`；改用显式 `raise SystemExit(msg)`；`try/finally` 关闭 ctx 并写 `closed_at`；超时 `return 2`；统一 `AI_DEVTEAM_HOME` 统一 root。
- **置信度**：高（静态推理）。

#### INV-26 `probe()` 的 URL 正则作用于整串 URL（含 query）→ 误判 `AUTH_EXPIRED` / `CHALLENGE`
- **位置**：`desktop/src/tabs.js:151, 154`
```js
if (/captcha|verify you are human|人机验证|请完成验证|challenge/.test(text) || /\/challenge|\/captcha/.test(url)) …
if (info.hasPassword || /\/(auth|login)\b/.test(url) || /sign in|登录/.test(text.slice(0, 300)) && !info.hasInput) …
```
- **说明**：正则作用在 `wc.getURL()` 全串上：`https://site.com/?next=/login`、`?redirect_uri=.../auth/...` 会被判 `AUTH_EXPIRED`；`text` 里出现 `challenge` 一词（页面上有“challenge”字样的产品文案、甚至聊天正文）会被判 `CHALLENGE`（`text` 是 `innerText.slice(0,4000)`，含对话内容！用户让 AI 解释“captcha”就会被判挑战页）。另 `&&` 优先级虽正确（`A || B || (C && !D)`），但 `!info.hasInput` 只修饰文本分支，URL 分支不要求无输入框。
- **修复**：URL 判定改用 `new URL(url).pathname`（去掉 query）；`CHALLENGE` 用更具体的短语/选择器（如 `iframe[src*='challenges.cloudflare.com']`）而非裸 `challenge`；把文本检查限制在页面 UI 前缀而非整页 `innerText`。
- **置信度**：高（静态推理）。

#### INV-27 `newtab.js` 原生 `pattern` 与 `toLowerCase()` 行为冲突；提交无防重入
- **位置**：`desktop/src/newtab.js:29-42`（`:33` `toLowerCase()`），`desktop/src/newtab.html:19`（`pattern="[a-z0-9][a-z0-9_-]{0,31}"`）
- **说明**：用户输入 `ChatGPT-Work` 时浏览器在 **submit 事件之前**按 `pattern` 判不通过并弹原生提示（中文 Windows 上是本地化气泡），`newtab.js` 的 `trim().toLowerCase()` 根本执行不到——JS 的容错成了不可达代码；另外 `submit` 里 `await window.nt.create(...)` 期间按钮未禁用，双击会发两次 `newtab:create`，第二次 `tabs.create` 时对话框已 `close()`，`e.sender` 销毁 → `BrowserWindow.fromWebContents` 返回 null 但 `tabs.create` 已成功 → 用户多出一个重复标签。
- **修复**：去掉 `pattern` 改由 JS 校验并归一化，或在 `input` 事件里 `toLowerCase`；提交期间 `btn.disabled=true` / 增加 `creating` 标志。
- **置信度**：高（静态推理）。

---

## 4. 代码质量 / 坏味道观察（次要）

| # | 位置 | 观察 |
|---|------|------|
| Q-1 | `desktop/src/tabs.js:3` | 死 import：`session` 解构后全文件未使用（分区走 `webPreferences.partition`） |
| Q-2 | `batch0/scripts/gate_truth_table.py:7` | 死 import：`copy` 未使用 |
| Q-3 | `batch0/scripts/make_fixtures.py:6,12` | `import random` + `random.seed(20261230)` 未使用（docstring 称“固定随机种子”，实际无随机；误导） |
| Q-4 | `desktop/src/style.css:22-29` | 死样式：`dialog`、`dialog::backdrop`、`dialog button#f-create` 属于已删除的文内弹窗方案（commit 4e3799a 改为独立弹窗后遗留；新弹窗用的是 `body.dialog-page`） |
| Q-5 | `desktop/src/preload.js:6,9,10` | 暴露了 `create/accounts/info` 三个渲染端从不调用的 API（`tabs:create` IPC 亦然），属死 API 面 |
| Q-6 | `desktop/src/main.js:79,84` | 顶部已 `require('electron')` 解构 `BrowserWindow`，两个 handler 里又 `require('electron').BrowserWindow`，风格不一致 |
| Q-7 | `desktop/src/main.js:7-8` / `desktop/src/style.css:4` / `desktop/src/tabs.js:7` | 魔法数字 `44`（`TAB_BAR_H`）在 JS 与 CSS 各写一份，改一处即错位；建议 CSS 用变量并让 JS 读同一常量（或注入） |
| Q-8 | `desktop/src/tabs.js:122-124` | `img.toPNG()` 调两次（一次写文件、一次取 `.length`），PNG 编码重复计算；应先存 `const buf = img.toPNG()` |
| Q-9 | `desktop/src/tabs.js:139-140,147-150` | 两套输入机制并存（`/enter` 用 CDP、`/key` 用 `sendInputEvent`），风格分裂（见 INV-09） |
| Q-10 | `desktop/src/main.js:42-46` + `tabs.js:70,76` | 建标签一次触发 3 次 `onChange/broadcast`，每次全量 `describe` + 渲染端整表 `innerHTML` 重建；无节流 |
| Q-11 | `batch0/scripts/desktop/probe_all.py:9-21` / `reopen_tabs.py:9-21` | `control()`/`api()` 两个脚本逐字复制两份；`probe_all.api` 有 `timeout=120`、`reopen_tabs.api` 没有（见 INV-24） |
| Q-12 | `batch0/scripts/validate_verdict.py:43-53` / `gate_truth_table.py:14-23` | `recompute` 纯函数两份源码（见 INV-13） |
| Q-13 | 时间戳 | 三套风格混用：`toISOString()`（UTC, Z）在 `main.js`；`time.strftime('%Y-%m-%dT%H:%M:%S')`（本地时间无时区）在 `probe_all.py:56`；`datetime.now(timezone.utc).isoformat()` 在 `evidence_manifest.py:41`；`launch_profile.py:64` 又是本地 naive ISO。跨文件对时序时不可比 |
| Q-14 | 错误吞没 | `tabs.js:108-109` 两个空 catch；`main.js:245` 空 catch；`launch_profile.py:80` `# noqa` 裸 `except Exception` 只打印；`newtab.js` 初始化 IIFE 无 catch |
| Q-15 | `desktop/src/main.js:18-40` | 主窗口未 `Menu.setApplicationMenu(null)`/`autoHideMenuBar`，Windows 上自带默认菜单（含 View→Toggle DevTools/Reload）；弹窗 `setMenuBarVisibility(false)` 却做了——两窗口不一致（也属安全加固项，安全官视角） |
| Q-16 | 文档漂移 | `desktop/README.md` 控制 API 表缺 `POST /tabs/:id/type` `/enter` `/key` `GET /tabs/:id/state`（7f18b98 新增），且 `navigate` 的“受平台白名单约束”与实现不符（INV-02）；README 账号标识写 `[a-z0-9_-]{1,32}` 与 `ID_RE`（首字符必须 `[a-z0-9]`）略有差异 |
| Q-17 | `desktop/package.json` | 无 `engines`、无 `author`；`electron: "45.8.3"` 精确锁版本 ✓（与设计“lockfile 锁版本”一致）；无 lint/format/test 脚本，回归全靠 `--smoke` 手跑 |
| Q-18 | `desktop/src/newtab.html:19` | 与 `newtab.js:33` 的大小写策略冲突（见 INV-27）；`placeholder="例如 chatgpt-work / chatgpt-test"` 里的斜杠易被误解为 URL |
| Q-19 | 可维护性 | 平台注册表 4 处定义（INV-23）；`probe` 五态阈值/关键词（4000 字截断、300 字前缀、120s/15s 超时、`slice(0,20000)` 等）散落在 JS 与 py 两侧，无集中配置 |

---

## 5. 建议优先修复顺序

| 顺序 | 缺陷 | 理由 |
|------|------|------|
| 1 | **INV-01**（`ensure` fail-open） | 一行类型校验即可，堵住核心隔离边界的 fail-open；已实测复现 |
| 2 | **INV-02**（白名单对 `loadURL`/重定向失效） | M-11 是安全契约底线，且 `/navigate` 是编排器主通道；改一个 `safeLoad` 即可覆盖 4 个调用点 |
| 3 | **INV-04 + INV-06**（多实例丢更新 / smoke 写生产） | 已疑似造成真实注册表丢失；`requestSingleInstanceLock` + 原子写 + smoke 临时目录是低风险高收益 |
| 4 | **INV-03**（探针五态失真） | 直接决定编排器门禁与证据真实性；补齐 `did-fail-load` 与 `hasSend` 判定 |
| 5 | **INV-07 + INV-08**（debugger 不 detach / 无超时挂起） | 输入类 API 的稳定性前提；修完再让编排器依赖 `/type` `/enter` |
| 6 | **INV-05**（activeId 高亮） | 一行改动、用户可见；建议在同一批 UI 收尾 |
| 7 | **INV-12 + INV-13**（证据清单漏 ADDED / recompute 分叉） | 证据可信度与门禁一致性；顺手抽 `gate_core.py` |
| 8 | 其余 P2（INV-09~11、14~16） | 按编排器联调顺序：`/key` 语义、custom URL 落盘、ensure 平台更新、hostAllowed IP 字面量、API 错误码、body 拼装 |
| 9 | P3 与 Q 项 | 随迭代清理；其中 Q-15/Q-16/INV-20/INV-22 建议顺手修（成本极低） |

---

*报告完毕。所有结论均有文件/行号与命令输出支撑；未启动 Electron 的行为判断已在各条注明“未运行验证”。未修改任何源码、夹具或证据文件。*
