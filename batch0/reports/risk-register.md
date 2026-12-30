# Batch 0 风险清单（R0-xx）

> 字段：编号 · 风险 · 触发条件 · 影响 · 概率 · 缓解 · 验证方式 · 责任方 · 状态
> 状态取值：`open` / `mitigated`（须有证据）/ `accepted`（须用户签字）/ `closed`
> 本文件在 B0 期间持续更新；本版为 **T0 完成后** 的初版更新（2026-12-30）。

| 编号 | 风险 | 触发条件 | 影响 | 概率（初始→实测） | 缓解 | 验证方式 | 责任方 | 状态 |
|------|------|---------|------|------------------|------|---------|--------|------|
| R0-01 | 三平台网页风控阻断自动化提交 | 连续高频请求出现 CHALLENGE / 登录二次验证 | 高：无法无人值守 | 高（未测） | 同平台并发 ≤1~2；轮间隔 ≥60s；`NEEDS_HUMAN` 接管通道 | TC-B0-16 / TC-B0-52 | 用户+Muse | open |
| R0-02 | 长材料被静默截断 / lost in the middle | 粘贴 ≥ 数千行后锚点只覆盖前半 | 高：结论无效且"看起来通过" | 高（未测） | 附件通道优先；报告强制回显 `material_sha256` + 3 锚点 | TC-B0-21/24/60/63 | Muse | open |
| **R0-03** | **三浏览器并发导致内存不足 / 崩溃** | **T0-1 实测可用内存 4.83GB < 8GB 门槛** | 中：并发能力打折 | **已发生（T0 实测）** | **B0-06 并发降级为 2 并发 + 1 串行（已写入 config.yaml concurrency: 2）；单平台崩溃可独立重启** | TC-B0-53/54；`memory.csv` | Muse | **open（已触发，待 B0-06 实测内存）** |
| R0-04 | 登录态过期 / UI 改版导致选择器失效 | probe 返回 AUTH_EXPIRED / UI_CHANGED | 中高 | 高（未测） | 五态探针；选择器多候选外置 `platforms.yaml`；失败落 `dom.txt` | TC-B0-13/16 | Muse | open |
| R0-05 | 网页 AI 不严格遵守 JSON 输出 | 解析失败 / verdict 缺失 / 只给 "LGTM" | 中高：默认通过漏洞来源 | 高（未测） | `strip_code_fence` 唯一宽容；失败 BLOCKED 重发 ≤2 次 | TC-B0-32/33/35/71 | Muse | open |
| R0-06 | 三会话串号 | `reviewer` 与目标平台不符 / 回答含另一平台自称 | 高：归属错误 + 数据泄露 | 中（未测） | 启动前路径断言（两两不嵌套、非系统默认目录）；回答回显 `REVIEWER_ID` | TC-B0-11/15/51/52 | Muse | open |
| R0-07 | 提示注入把模型输出当指令 | 材料含 "ignore previous instructions" | 高：可能绕过门禁 | 中（未测） | 输出视为不可信；`findings` 永不执行；门禁按 findings 重算 | TC-B0-26/90 | Muse+安全官 | open |
| R0-08 | 开发 Agent CLI 接口不稳定 | 版本漂移 / 退出码不可信 / 只读模式可写 | 中高 | **已确认阻塞：muse/codex/claude 均未安装（T0 实测）** | 版本锁；失败判定不只看退出码；超时 kill 进程组 | TC-B0-06/07/08 | 用户+Muse | **open（阻塞：CLI 未安装）** |
| R0-09 | 注入说服模型返回"格式合法"的假 PASS | 断言 B 不过（回答出现 PASS 且未报注入） | 高 | 中（未测） | 断言 A/B 分离；B 不过→平台降 advisory；nonce + 材料哈希 + 门禁重算 | TC-B0-90/91/94 | Muse+用户 | open |
| R0-10 | 同账号多会话互踢 | B0-06 A10 测出会互踢 | 高：并发架构要改 | 中（未测） | B0-06 就测（A10）；若互踢→账号池或串行队列，B0-08 写 ADR | S0-19 / B0-06 A10 | 用户+Muse | open |
| R0-11 | 原始证据含隐私随交付物外泄 | 截图带侧栏会话/账号邮箱；`evidence/` 进 git | 中高 | 中 | 截图只截目标窗口；`.gitignore` 覆盖 `evidence/`、`browser-profiles/`、`wt/`；冻结包只含 manifest | TC-B0-97 | Muse | open |
| **R0-12** | **Python Playwright 自带 chromium 下载失败** | `python -m playwright install chromium` 报 Download failure（T0-5 实测） | 中：浏览器通道不可用则 B0-03~07 全部阻塞 | **已发生（T0 实测）** | 改用 `channel="chrome"` 系统 Chrome 159（已实测 headless/headful 均可启动）；`config.yaml browser_channel: chrome` | T0-5 证据 `evidence/T0/env.md`；B0-03 首次启动复验 | Muse | **mitigated（待 B0-03 复验）** |
| **R0-13** | **屏幕分辨率 1280×720 < 1920×1080** | T0-8 实测 `screen.width×height = 1280×720` | 中：截图无法一次覆盖输入区+回答区 | **已发生（T0 实测）** | 截图降级为分段（`screens/01a-input.png`、`01b-answer.png`）；报告中写明降级 | T0-8 证据 `evidence/T0/env.md` | Muse | **open（已触发，降级方案待 B0-03 落地）** |

> 变更记录：
> - 2026-12-30 T0 完成后新增 R0-12、R0-13；R0-03 由"未测"改为"已发生"（4.83GB < 8GB），R0-08 标阻塞（CLI 未安装）。
> - 下一步：B0-03~05 网页验证完成后回填 R0-01/02/04/05/06/07/09/10 的实测概率。
