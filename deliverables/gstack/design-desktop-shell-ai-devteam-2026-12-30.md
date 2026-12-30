# 设计变更：AI DevTeam 交付形态改为 Windows 桌面应用（内嵌浏览器内核）

| 项 | 内容 |
|----|------|
| 日期 | 2026-12-30 |
| 提出人 | 用户（项目发起人） |
| 状态 | 🟡 待确认（合入后写入 charter v1.0-draft-r3） |
| 变更类型 | **范围变更**：v1.0 交付形态从「CLI + 落盘报告」改为「Windows 桌面应用（内嵌浏览器）+ 内核 CLI」 |
| 关联 ADR | 新增 **ADR-009**；修改 ADR-008；影响 ADR-002a |

## 1. 变更请求（原话）

> "把这个项目设计为 windows 软件，软件内嵌浏览器内核，启动之后在这个软件里的多个选项卡中登录不同的账号，最好可以同一个网站登录不同账号，进行隔离。然后在软件中操作这些网页。"

触发原因：Batch 0 实测中，用 Playwright 逐个启动外部 Chrome 窗口（3 个独立窗口）登录体验差——窗口散乱、用户不知道哪个窗口对应哪个平台、关窗/抢焦点、无法在同一处管理多账号。

## 2. 决策：Electron 桌面壳（"AI DevTeam Desktop"）

**一句话**：桌面应用 = **浏览器宿主 + 账号管理 UI**；编排内核仍是 Python（Orchestrator 不做 UI，也不做浏览器控制细节）。

```
┌───────────────────────────── AI DevTeam Desktop (Electron) ─────────────────────────────┐
│  窗口：标签栏（每个标签 = 一个「账号会话」）                                                  │
│  ┌──────────────┬──────────────┬──────────────┬──────────────┐                          │
│  │ chatgpt@A    │ chatgpt@B    │ gemini@A     │ doubao@A     │  ← 同站点可开多个账号标签   │
│  └──────────────┴──────────────┴──────────────┴──────────────┘                          │
│  每个标签 = WebContentsView + session.fromPartition("persist:acct-<accountId>")          │
│  ├─ 独立 cookie / localStorage / IndexedDB / cache（同站点多账号天然隔离）                 │
│  ├─ 零扩展；contextIsolation=true；nodeIntegration=false；sandbox=true                    │
│  └─ 自动化：主进程 webContents.debugger（CDP over pipe，不开 TCP 端口）                    │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│  本地控制 API：127.0.0.1 + token（M-10）；只接受来自本机编排器的请求                          │
└──────────────────────────────────────────────────────────────────────────────────────────┘
                 ▲  HTTP/IPC (127.0.0.1, token)
┌────────────────┴──────────────────────────────────────────────────────────────────────────┐
│  Python Orchestrator（状态机 / 门禁 / 审查协议 / rubric / SQLite / 事件日志）                   │
│  通过 BrowserHost 接口驱动桌面壳：open_tab / navigate / fill / submit / read_dom / shot      │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

### 2.1 账号与隔离模型（核心）

| 概念 | 定义 |
|------|------|
| `account_id` | 账号唯一标识（如 `chatgpt-work`、`chatgpt-test`）；由账号注册表分配，不复用平台名 |
| `partition` | `persist:acct-<account_id>`；Electron 的 session 分区，**同一 partition 共享登录态，不同 partition 完全隔离** |
| 存储落盘 | `%LOCALAPPDATA%\ai-devteam\accounts\<account_id>\`（仓库外；M-01 / S0-01） |
| 标签 | 标签 = `{platform, account_id}` 的会话视图；同一 platform 可开 N 个标签（不同 account_id） |
| 登录 | **用户在应用内标签里手动完成**（`[MANUAL]` 一等路径），自动化不代填密码、不碰验证码（M-16） |
| 账号切换 | 标签栏切换即切换账号；不做"一平台一账号"假设 |

> **这解决了原方案的一个隐含限制**：原设计"一平台一 Profile" 无法在同一平台同时用两个账号（B0-06 A10 担心的互踢问题变成"两个 partition = 两个独立会话"，互踢风险显著下降，但仍需实测）。

### 2.2 自动化通道（安全对齐）

| 约束 | 落地 |
|------|------|
| 不开 CDP TCP 端口（S0-11） | 用 Electron `webContents.debugger.attach('1.3')`（进程内 pipe），不设 `--remote-debugging-port` |
| 导航白名单（M-11） | 只允许 `platforms.yaml` 中列出的域名；拒绝 `file://`、内网地址；`will-navigate` / `setWindowOpenHandler` 拦截 |
| 页面不可触达 Node | `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；不注入 `preload` 之外的 API |
| 零扩展（M-01） | Electron 默认不加载任何扩展；不调用 `session.loadExtension` |
| 控制 API 只在本机（M-10） | 桌面壳监听 `127.0.0.1` + 随机 token；校验 Origin/Host |
| 证据/隐私（M-02 / S-05） | 截图只截标签视图；原始回答落盘 `evidence/`（不进 git）；账号密码永不入库 |

### 2.3 职责边界（不破坏"核心零厂商依赖"）

- 桌面壳 **不含业务逻辑**：不知道状态机、不做门禁、不解析 verdict；
- 编排器 **不含浏览器细节**：只调 `BrowserHost` 的 7 个方法（open_tab / close_tab / navigate / fill / submit / read_dom / screenshot / health）；
- 新增平台 = 在 `platforms.yaml` 加一段选择器 + 在壳里加一个标签模板，核心零改动（ADR-B0-01）。

## 3. 备选方案对比（为什么不是别的）

| 方案 | 同站点多账号隔离 | 应用内多标签 | 与现有 Python 编排器集成 | 体积/内存 | 结论 |
|------|----------------|------------|----------------------|----------|------|
| **Electron（选定）** | ✅ `session.fromPartition` 一等公民 | ✅ 原生支持多 WebContentsView | ✅ 本地 HTTP/WS 控制 | 安装包 ~150MB；每标签 ~150–300MB | **推荐**：隔离模型最干净、生态成熟 |
| Tauri 2 + WebView2 | ⚠️ 每个 WebView 需独立 WebView2 环境；Tauri 多 webview 尚不成熟 | ⚠️ 需自己实现 | ✅ | 小（~10MB，复用系统 WebView2） | 备选：体积小，但隔离与多标签要自研 |
| C# WPF + WebView2 | ✅ 每账号一个 `CoreWebView2Environment` | ✅ 自绘 | ⚠️ 技术栈割裂（Python + .NET 两套） | 中 | 不选：维护两套运行时 |
| 维持 Playwright + 外部 Chrome（现状） | ✅ 独立 user-data-dir | ❌ 多窗口而非标签 | ✅ 现成 | 中 | **被否决**：用户体验差（本次触发点） |

## 4. 代价与风险（诚实记账）

| 风险 | 说明 | 缓解 |
|------|------|------|
| 安装包体积 ~150MB | Electron 自带 Chromium | 可接受；v1.0 只发 Windows x64 |
| 内存占用 | 3 个账号标签 + Python ≈ 1.5–2.5GB；本机 T0-1 可用仅 4.83GB | B0-06 实测内存矩阵；必要时标签休眠（不活跃标签 `webContents.setBackgroundThrottling`） |
| Chromium 版本跟随 Electron | 需定期升级（A06） | lockfile 锁版本 + 升级走评审 |
| 多了一个进程模型 | 桌面壳 vs 编排器 IPC 需鉴权 | 127.0.0.1 + token（M-10）；桌面壳以主用户运行，开发 Agent 仍是独立 OS 账号（M-03 不变） |
| 范围扩张 | v1.0 原定"CLI + 落盘报告"，Web 界面属 v1.1 | 见 §5：**砍掉 v1.1 的 Web 只读报告界面**（被桌面应用取代），并同步改 Phase 路线 |

## 5. 对 charter 的修订（v1.0-draft-r3）

| 章节 | 原 | 改为 |
|------|----|------|
| §3.1 交付形态 | CLI + 落盘报告；Web 界面属 v1.1 | **Windows 桌面应用（内嵌浏览器、多账号标签）+ 内核 CLI**；不再单独做 Web 界面 |
| §3.2 Out of Scope | 不做 Web 工作台 | 改为：不做**远程/多用户 Web 工作台**（本地桌面应用即 UI）；不做跨机器调度（不变） |
| §9 技术选型 | 前端 React/TS/AntD 标 v1.1；无桌面壳 | 新增 **桌面壳：Electron（Chromium 内嵌、session partition 隔离、debugger pipe 自动化）**；Web 只读报告界面删除（由桌面应用取代） |
| §10 路线图 | P4 网页适配器（条件性）、P5 打包 | P1 增加"桌面壳最小版（标签 + 账号隔离 + 控制 API）"；P4 网页适配器改为"桌面壳内适配器"；P5 打包改为"安装包 + 自动更新" |
| §13.4 ADR | ADR-008：v1.0 交付形态为 CLI + 落盘报告 | **ADR-009**：交付形态 = Windows 桌面应用（Electron 内嵌浏览器）；**ADR-008 废止** |
| §14 修订历史 | r2 | **r3：交付形态变更（桌面应用）** |

## 6. 对 Batch 0 的影响（需 QA 出修订）

| 原 | 改为 |
|----|------|
| B0-03~05：Playwright 启动外部 Chrome + 独立 profile | **桌面壳内标签 + partition**；登录在应用内完成（仍为 `[MANUAL]`） |
| T0-5：Playwright + chromium 下载 | 改为 **Electron 可安装可启动**；Playwright 降为 fallback（保留） |
| B0-06：三会话并行（3 个 Chrome 窗口） | 改为：**同一平台 2 个账号标签 + 第三平台 1 个标签**，验证 partition 隔离与不串号（同时验证"同站点多账号"这一新能力） |
| S0-11 / M-11：无 CDP TCP 端口 | 新增断言：Electron 未开 `--remote-debugging-port`，自动化走 `webContents.debugger` |
| 风险 R0-12（Playwright chromium 下载失败） | 降级为"已规避"（不再依赖） |

## 7. 待用户确认的 3 个决策

| # | 决策 | 建议 |
|---|------|------|
| D-1 | 桌面壳技术：**Electron**（推荐）/ Tauri+WebView2 / WPF+WebView2 | Electron |
| D-2 | 编排内核语言：**保持 Python**（桌面壳只做宿主与 UI） / 全部迁 Node/TS | 保持 Python（改动最小，复用已冻结的 Schema/门禁/脚本） |
| D-3 | 是否砍掉 v1.1 的"Web 只读报告界面" | 砍掉（桌面应用即 UI，避免两套前端） |
