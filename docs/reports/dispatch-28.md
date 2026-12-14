# Dispatch 28 · Ops Agent 公开演示与组件拆分验收

**PASS，本阶段完成。** 本机环境为 macOS 27.2.1 arm64、Node v24.18.0、npm 11.16.0、Next.js 16.3.5。在无用户环境文件的独立副本中运行。未调用真实模型，未修改历史回放、指标口径、工具权限或存储格式。

## 交付与证据

- Dashboard 增加 **Explore Ops Agent**。公开版 `/agent` 直接显示[客服工单](../screenshots/18-agent-demo.png)，可切换到漏斗、商品查数、只读限制。追问可刷新、回退、分享。保留原始对话和全量回放入口。
- `src/services/agent/demo.ts` 选择经校验的真实录制及当前回答引用，`src/components/agent/guided-demo.tsx` 渲染导读、图表、工具清单和校验结果。首轮由 GrowthOS 兜底，[追问](../screenshots/19-agent-follow-up.png)一次通过。英文标题是编辑导读，原始中文问题在完整对话中。
- `src/app/agent/page.tsx` 在服务端选择模式。`use-agent-conversation.ts` 隔离实时状态、流式事件和取消逻辑。`turn-view.tsx` 由实时回答与原始回放共用。服务端关闭实时功能后，已打开的问答页面收到禁用响应会停止提交，保留录制入口。
- 通过页面实测从 Ridgeline 2P 的 5 张工单进入 3 张配送工单，核对 SUP-101 至 SUP-103。自然搜索追问的加购到结账转化率 39.49% 与筛选后的漏斗一致。Ridgeline 3P 的 0 次购买会话能打开对应渠道的零值。写请求只说明未执行。
- 关闭实时功能的本地生产服务下，Chromium 检查 320、375、768、1024、1440 px。默认入口和强制 `?view=live` 均无问答输入框。未出现页面级横向溢出、页面错误或浏览器自动请求 Agent API。独立 POST `/api/agent` 实测 503。首版 768 px 修改了插图渐隐和标题宽度，复查文字清晰。

## 门禁与复验

| 命令 | 实测结果 |
| --- | --- |
| `npm run lint`、`npm run typecheck` | PASS |
| `npm run test -- --run` | PASS，38 文件，768 项 |
| `npm run test:integration -- --run` | PASS，31 文件，562 项，含 13 项新导读测试 |
| `npm run agent:eval` 两次 | PASS，常规 9/9，故障场景 5/5，comparison.json 逐字节一致。另统计历史真实录制 6 轮、历史替身 4 轮 |
| `npm run test:e2e` | PASS，Chromium、Firefox、WebKit 共 921 项，含 6 个新用例在三个引擎上的 18 次运行 |
| `npm run build` | PASS，25/25 静态生成任务完成，含 7 段完整回放 |
| `npm run screenshots` | PASS，3 项，更新导航与 Dashboard 截图，新增 2 张导读图。README 索引覆盖全部 19 张 |

首次全量 E2E 通过 920 项，WebKit 中取消重置的用例失败。SEO 批量审计先显示成功消息，随后异步刷新分数。用例在刷新前记录了 N/A，返回页面后实际得到 84。修正后先要求分数为数字，再断言取消操作前后完全一致。这也避免了两次都读取 N/A 时误判通过。About 页同步纠正了“全项目不调用模型”的旧说明，并分别断言 GEO、公开录制、可选实时模式和工具权限边界。

WebKit 对 About 文件运行 `--repeat-each=5`，65 项全部通过。随后重新运行全部门禁，表格采用最终结果。

## 限制与下一步

自动无障碍检查不能替代读屏实测。未跑全量变异测试，未重新录制，未部署。导读显示历史演示数据，不能据此判断模型当前的首次通过率。若后续确认发布，按[演示说明](../28-agent-demo.md)在公开域名验收默认入口、工单跳转和 API 禁用状态。

已停止，等待确认下一 Dispatch。
