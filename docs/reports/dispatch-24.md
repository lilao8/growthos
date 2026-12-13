# Dispatch 24 · 存储安全、并发更新与 Agent 请求精简

2026-12-13，基于 `agent/dispatch-18` 的 `7c39889`。在隔离副本中验证，使用项目锁文件、固定演示数据和替身模型。未加载用户的本地环境文件，未调用真实模型，未发布。

## 实现

- `src/repositories/stored-state.ts` 统一浏览器与内存存储的读写规则。九处业务写入通过 `src/services/state-change.ts` 在最新有效状态上计算模块变更。读失败、损坏、版本不符和校验失败均拒绝覆盖。保留原有键与 v7 格式。
- `browser-state-repository.ts` 按存储键申请 Web Lock。持锁期间同步读取、计算、复核原文并保存。商品 SEO、内容和 Amazon 表单核对初始记录，快捷状态操作核对原状态。冲突保留草稿。重置预览包含 Amazon 编辑与审计，确认时复核预览版本。
- `src/services/agent-tools/local-state.ts` 定义快照，`src/services/agent/client.ts` 负责按字段发送和按字节控制历史。每次提问前重读本地状态。仅传版本号、商品、页面快照和 SEO/GEO 审计。旧版完整请求通过严格校验后也只保留这些字段。商品查询使用只读接口。
- 新增 `tests/integration/state-writes.test.ts`、`tests/integration/agent-snapshot.test.ts` 和 `e2e/state-writes.spec.ts`。审计预览测试也统计新更新接口的调用，避免遗漏意外写入。

## 回归证据

首批九个用例在旧实现上全部失败。三个全量审计同时写入时，旧实现中最后一次 Amazon 写入使站内审计剩零条。新实现保留 SEO 和 GEO 各 17 条，Amazon 17 条。三个浏览器均验证了跨标签页并发审计、旧编辑器保留输入、旧重置确认失效，以及已打开的 Agent 读取新审计结果。

固定时间下，完整存储为 319,308 字节，Agent 快照为 200,092 字节，低于 262,144 字节上限。保留存储中的全部结果。十轮长中文历史的请求曾达到 335,520 字节，回归测试先失败。按 UTF-8 字节数移除最早一轮后为 321,987 字节，低于 327,680 字节上限。当前问题、范围和证据均保留。

## 质量门禁

macOS，Node v24.18.0。离线安装因 npm 缓存不齐退出，联网按锁文件重新安装通过，有既存 ESLint 插件 peer 版本警告。专项 E2E 初次启动遇到 Turbopack 本机端口限制，随后发现缺少浏览器。允许本机端口并安装匹配的 Playwright 浏览器后，专项 9 项通过。最终门禁使用全新安装的依赖。

| 命令 | 结果 |
|---|---|
| npm ci --no-audit --no-fund | PASS，581 个包 |
| npm run lint | PASS |
| npm run typecheck | PASS |
| npm test -- --run | PASS，37 个文件，763 项 |
| npm run test:integration -- --run | PASS，26 个文件，509 项 |
| npm run test:e2e | PASS，Chromium、Firefox、WebKit 各 299 项，合计 897 项 |
| npm run build | PASS，静态生成 25/25 |

## 限制与下一步

- 未支持 Web Locks 的环境使用同步更新和原文复核。跨标签页最后一次检查与写入之间仍可能发生竞争。系统提示冲突并保留输入，不自动合并草稿。
- 超过 256 KiB 的快照仍会明确被拒绝。尚未引入数据库、版本迁移或分块传输。
- 本轮未修改领域计算，未运行变异测试。未改变公开版实时开关、工具权限或跨工具查询范围。
- 本阶段完成。等待确认 Dispatch 25，再处理商品解析、范围继承与引用完整性。
