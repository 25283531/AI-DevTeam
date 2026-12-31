# AI DevTeam Desktop（桌面壳最小版）

Electron 内嵌 Chromium 的 Windows 桌面壳：**应用内多标签 + 每标签独立 `session partition`（同站点多账号隔离）**。
对应 ADR-009；架构设计见 `deliverables/gstack/design-desktop-shell-ai-devteam-2026-12-30.md`，UI 设计规范见 `desktop/DESIGN.md`。

UI 采用 Fluent 2 为主体系，Carbon + Ant Design 处理账号、审查和证据等高密度区域：左侧导航、顶部账号标签栏、中间网页视图、右侧状态检查器和底部状态栏。账号标签显示平台、账号标识、required/advisory 角色与健康状态；新建网页账号固定为 advisory（不参与门禁），并阻止同一账号标识跨平台复用共用分区；required 门禁席位只分配给本地 CLI/API 审查者，角色定义见 `docs/roles.md`。

## 启动

```bash
cd desktop
npm install                       # 若 electron 二进制未下载：
                                  # ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
npm start                         # 等价于 electron .
npm test                          # UI/账号契约测试
npm run smoke                     # 冒烟测试（无窗口）：两标签同平台 / partition 隔离 / cookie 隔离 / 控制 API 鉴权
```

> 注意：若环境变量 `ELECTRON_RUN_AS_NODE=1` 被设置，需先 `unset`（bash：`env -u ELECTRON_RUN_AS_NODE electron .`）。

## 使用

1. 点右上角“新建账号” → 选平台（核心平台 ChatGPT / Gemini / 豆包置顶）→ 填**账号标识**（`[a-z0-9_-]{1,32}`，如 `chatgpt-work`）→ 角色固定为 `advisory` → 创建。
2. 标签内打开平台登录页，**手动登录**（首次登录是 `[MANUAL]` 步骤）。
3. 同一平台再建一个不同账号标识的标签 → 两个账号各自独立 partition，互不串号。

## 数据位置（全部在仓库外）

| 路径 | 内容 |
|------|------|
| `%LOCALAPPDATA%\ai-devteam\accounts.json` | 账号注册表（accountId → partition） |
| `%LOCALAPPDATA%\ai-devteam\control.json` | 本地控制 API 的端口与 token（每次启动重新生成） |
| `%LOCALAPPDATA%\ai-devteam\browser-profiles\` | 旧 Playwright 方案的 profile（已弃用） |
| Electron 的 `userData` | 各 `persist:acct-<id>` 分区存储（cookie / localStorage / IndexedDB） |

## 本地控制 API（127.0.0.1 + Bearer token）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/health` | `{ok, tabs, accounts}` |
| GET | `/tabs` | 标签列表（含 partition / url / loading） |
| POST | `/tabs` | `{accountId, platform, url?, role?}` 新建标签；网页账号 role 只能为 `advisory` |
| DELETE | `/tabs/:id` | 关闭标签 |
| POST | `/tabs/:id/activate` | 激活标签 |
| POST | `/tabs/:id/navigate` | `{url}`（受平台白名单约束） |
| POST | `/tabs/:id/eval` | `{js}` 在页面执行并返回结果 |
| POST | `/tabs/:id/text` | 返回 `document.body.innerText` |
| POST | `/tabs/:id/screenshot` | `{path}` 保存 PNG |
| POST | `/tabs/:id/probe` | 五态探针（AUTH_OK / AUTH_EXPIRED / CHALLENGE / UI_CHANGED / NETWORK_ERROR） |
| POST | `/tabs/:id/type` | `{text}` 用 CDP Input.insertText 输入 |
| POST | `/tabs/:id/enter` | 用 CDP 发送 Enter |
| POST | `/tabs/:id/key` | `{key}` 发送按键 |
| GET | `/tabs/:id/state` | 单个标签状态 |

## 安全约束（对齐 M-01 / M-10 / M-11 / S0-11）

- 标签页 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；不加载任何扩展
- 导航白名单（`src/platforms.js`，含登录所需认证域名）；拒绝 `http:` / `file:` / 内网地址
- 不设 `--remote-debugging-port`（自动化走 `webContents`，无 TCP CDP 端口）
- 控制 API 只监听 `127.0.0.1`，无 token 返回 401
