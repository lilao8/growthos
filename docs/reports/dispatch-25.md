# Dispatch 25 · Agent 商品范围与证据

2026-12-13，基线为 `agent/dispatch-18` 的 `85d2f63`。在隔离副本中使用固定数据和替身模型。未读取用户的本地环境文件，未调用真实模型，未重录回放，未部署。

## 用户可验证的变化

- `src/domain/product-lookup.ts` 供商品、审计和客服工具共用。ID、SKU、完整标题和唯一的整词前缀都能定位 Ridgeline 2P。大小写、全角字符和多余空白得到统一处理。只搜 Ridgeline 仍可在商品表现里查到多款，无法据此选定单一商品。工单归属仍然要求精确匹配。
- `src/services/agent/scope-tool.ts`、`orchestrator.ts` 将可解析的旧范围和新选择转成去重的商品 ID。多义选择整次拒绝，不能用旧范围代查。更正后恢复查询。单次指定其他 SKU 不影响下一轮。切换商品后保留调用记录，已失效的引用与发现不参与回答。
- 查询 Ridgeline 2P 的工单后追问「它的漏斗呢？」会说明漏斗按会话统计，不能按商品拆分。渠道工具也拒绝商品范围。正常和降级回答都不引用全站漏斗，拒绝时不读取流量。测试见 `tests/integration/agent-product-scope.test.ts` 和 `e2e/support.spec.ts`。
- `src/services/agent-tools/support.ts` 在 SKU 排名后提供总数。固定 30 天窗口为 2026-08-02 至 2026-08-31，共 12 张工单，配送类 4 张，包含未匹配记录。总数链接保留日期范围和分类，直接进入可核对的列表。已匹配但零工单与无法识别商品分别处理。

## 测试推动的修正

商品名称解析和客服总数的首批测试有 6 项失败，范围继承与旧证据复用的下一批也有 6 项失败。分别修正后发现 20,000 字符预算用例预期 4 次调用却出现 8 次。提示变长触发预算提醒，替身模型误把提醒当成新问题。编排器与替身共用 `BUDGET_NUDGE` 并识别内部消息，保留原预算与断言。相关专项 42 项通过。

首轮 E2E 为 899 项通过、4 项失败。Firefox 和 WebKit 的 GEO 测试读取了刷新前的 N/A，WebKit 的 SEO 测试也混用了刷新前后的数量。两处都在完成提示之后等待总分渲染，再读取同一版指标，保留原来的数值比较。

另一个 WebKit 失败涉及真实的写入覆盖。25 次三标签页并发审计中有 19 次失败，额外等待后四个标签页仍缺记录。临时诊断脚本初次构建类型检查失败，修正诊断后记录到 Web Lock 已交接，而新持锁页仍读到空值。单纯推迟一个事件循环仍失败 20/25。临时脚本未提交。

`src/repositories/browser-write-lock.ts` 通过短期 Web Lock 标记最近写入的版本。新持锁页读到旧版本时等待同步，最长两秒，超时拒绝覆盖。初版通过 30 次重复验证，项目 lint 禁止直接使用 crypto，最终提取并复用既有 FNV-1a 算法和记录长度。补测等长变更、重置传播超时及命名空间隔离。最终版保留原始跨页断言，连续 40 次通过，每次均保留 SEO 和 GEO 各 17 条、Amazon 17 条，并检查已打开 Agent 发送的快照。

## 质量门禁

macOS，Node v24.18.0。沿用已有依赖，锁文件未变，本阶段未重跑 npm ci。Stryker 首次受本机进程通信限制，允许本机端口后运行。首轮检出 34/36，补充大小写转换造成名称碰撞及空查询遇到空 SKU 两个边界后再跑。未运行全量变异测试。

| 命令 | 结果 |
|---|---|
| npm run lint | PASS |
| npm run typecheck | PASS |
| npm run test -- --run | PASS，38 个文件，768 项 |
| npm run test:integration -- --run | PASS，28 个文件，528 项 |
| npx stryker run --mutate src/domain/product-lookup.ts --concurrency 1 | PASS，36/36，100% |
| WebKit 三标签页并发审计重复运行 | PASS，40/40 |
| npm run test:e2e | PASS，Chromium、Firefox、WebKit 各 301 项，合计 903 项 |
| npm run build | PASS，静态生成 25/25 |

## 限制与下一步

- 已选商品时，数据工具的空数组按默认条件处理，继续沿用已选商品。明确调用 `set_analysis_scope({products: []})` 才恢复全部商品。未增加 SKU 级漏斗或多商品工单归因。
- 跨页保护依赖 Web Locks 和仍然有效的短时版本标记。写入页过早关闭、标记过期、无 Web Locks 或其他程序直接改写 localStorage 时，无法保证跨页原子性。指纹用于检测变化，不作安全校验。存储仍为单键 v7。
- 真实模型能否稳定按新提示选择工具未复测。后续可单独评估多轮商品追问和版本同步的持续回归覆盖。
- 本阶段完成。已停止，等待确认下一 Dispatch。
