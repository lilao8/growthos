# GrowthOS — DTC 独立站增长决策系统

一个面向 DTC 独立站运营的 SEO / GEO / Content / Analytics / Funnel / Recommendations 决策工作台。用虚构的北美户外品牌 **NorthTrail Outdoor** 的可复现演示数据驱动，所有页面明确标记 Demo data。

**▶ 在线演示：<https://growthos-michaell1.vercel.app>**

无需登录，直接可用。数据由固定 seed 生成，线上与本地逐位一致。编辑与决策保存在你自己浏览器的本地存储里，不会影响其他访问者；应用内提供 demo reset。建议从 [Dashboard](https://growthos-michaell1.vercel.app/dashboard) 进入，按下文[演示路径](#演示路径与讲解提纲)浏览。

**一分钟看懂 Ops Agent**。从 [5 张商品工单](docs/screenshots/18-agent-demo.png)追问到 [3 张配送工单](docs/screenshots/19-agent-follow-up.png)，再打开工单逐条核对。当前分支从 Dashboard 的 **Explore Ops Agent** 进入，详见[演示讲解](docs/28-agent-demo.md)。也可直接浏览线上的[原始客服反馈回放](https://growthos-michaell1.vercel.app/agent/replays/live-support-feedback)。

![Dashboard](docs/screenshots/01-dashboard.png)

> **这是一个作品集项目，不是生产系统。** 数据由固定 seed 生成，窗口结束日是常量而非今天。项目中没有任何一个数字代表真实业绩，SEO / GEO 分数是本项目自己写的规则，不是任何搜索引擎的排名算法。完整的能力边界见应用内的 About this project 页面（[截图](docs/screenshots/15-about-project.png)），以及本文的[已知限制与未来规划](#已知限制与未来规划)。

---

## 目录

- [业务背景与要解决的问题](#业务背景与要解决的问题)
- [功能模块](#功能模块)
- [技术架构](#技术架构)
- [SEO / GEO 评分设计](#seo--geo-评分设计)
- [数据模型](#数据模型)
- [核心指标口径](#核心指标口径)
- [安装、运行与测试](#安装运行与测试)
- [截图](#截图)
- [演示路径与讲解提纲](#演示路径与讲解提纲)
- [已知限制与未来规划](#已知限制与未来规划)
- [开发任务索引](#开发任务索引)

---

## 业务背景与要解决的问题

独立站运营每周都要回答同一个问题——**这周该做什么**——但证据散落在互不相通的工具里：搜索后台一套口径、分析工具另一套、广告平台第三套、商品目录又在别处。每个工具内部自洽，彼此对不上，结果是决策往往依据"最容易找到的那个数字"。

GrowthOS 针对四类具体的失效方式设计：

| 失效方式 | 本项目的做法 |
|---|---|
| **同一个词两种含义**——转化率可以按会话、按用户、按访问；营收可以含税含运费也可以不含 | 每个比率只定义一次（`src/domain/metrics.ts`），所有模块 import 同一个实现。集成测试断言 Dashboard 与 Analytics 的渠道数据深度相等 |
| **给个分数但不给理由**——工具说这页 62 分，没有反驳的余地 | 每个分数都能拆成具名检查项：通过 / 警告 / 失败、判定依据的证据、规则版本号。规则配置在仓库里，可以被质疑 |
| **发现变不成行动**——审计产出列表，列表产出空气 | 每个发现都变成一条带优先级、估算和回跳链接的任务，完成状态跨刷新保存 |
| **把相关当因果**——漏斗显示某步流失高，于是断言原因 | 漏斗只回答"在哪里流失"。所有建议用 "may" 措辞并附"如何验证"，单元测试断言这个措辞 |

## 功能模块

| 模块 | 回答的问题 | 关键能力 |
|---|---|---|
| **Dashboard** | 这个窗口生意是否健康，该先看哪里？ | 11 个核心指标 + 口径表、流量趋势、渠道构成、转化告警、跨模块导航 |
| **Products** | 有哪些 SKU，每个的 on-page 元数据是否可以发布？ | 17 个 SKU 的目录、搜索筛选、可编辑 SEO 元数据（保存后同步对应 PageSnapshot 并把已有审计标记 stale） |
| **SEO Audit** | 这个页面对传统搜索是否技术合格？ | 12 条规则（元数据、H1/标题层级、关键词使用、图片 alt、内链、canonical、robots/indexability、结构化数据），0–100 分 |
| **GEO Audit** | 生成式引擎能不能从这页抽出可信答案？ | 10 条规则（直接回答、事实密度、来源证据、FAQ、语义结构、schema 等），0/5/10 计分，三档 readiness |
| **Content** | 下一篇该写什么，为什么是它？ | 选题计划，机会分 = 0.35×SEO + 0.25×GEO + 0.20×商业意图 + 0.20×商品相关度，各项可解释可编辑 |
| **Analytics** | 流量从哪来，每个渠道花多少、回多少？ | 渠道表（sessions / users / revenue / orders / CVR / AOV / CAC / ROAS）、每日趋势、低样本标记 |
| **Funnel** | 旅程中会话在哪一步丢失？ | 会话级漏斗、逐层去重计数、阶段转化与流失率、最大流失点、带验证方法的假设 |
| **Amazon** | 我们的亚马逊 listing 能不能卖，最差的是哪个？ | 17 个 ASIN 的 listing 质量审计，14 条规则（标题结构、五点描述、主图合规、**按字节计的后台搜索词**、变体关系、评论健康度、Buy Box 等） |
| **Amazon Ads** | 哪些搜索词值得投，哪些在烧钱？ | Search Term 报表分析、ACOS/TACOS/CTR/CVR/CPC、收割与否定候选、Unit Session Percentage 与自然占比 |
| **Recommendations** | 综合以上，周一早上该做什么？ | 汇总五类来源的统一任务清单，稳定 ID、影响/工作量四象限、证据、深链、完成状态持久化 |
| **Support Feedback** | 哪些 SKU 的客服反馈最多，问题集中在哪？ | 模拟工单按 SKU 和问题分类聚合，保留未匹配工单，Ops Agent 的件数可跳转到对应工单 |
| **Ops Agent** | 发现问题后，能否追问并核对依据？ | 公开演示提供四个可交互的录制场景，保留模型校验和降级记录。本地可启用只读问答 |
| **About this project** | 我在看什么，该信到什么程度？ | 动机、问题、模块关系、模型局限、演示路径、**demo reset** |

## 技术架构

实际使用的版本（在 Dispatch 0 锁定）：

| 层 | 选型 |
|---|---|
| 框架 | Next.js 16.3.5（App Router、Turbopack） |
| UI | React 19.3、Tailwind CSS 4 |
| 语言 | TypeScript 6.0.3（strict + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` + `verbatimModuleSyntax`），零 `any`（lint error 级别） |
| 校验 | Zod 4 |
| Lint | ESLint 10 + eslint-config-next（flat config） |
| 测试 | Vitest 5（unit + integration 两套配置）、Playwright 1.63 |
| 图表 | **无图表库**——手写内联 SVG，每张图配完整数据表与文本摘要 |
| 持久化 | 浏览器 localStorage + `schemaVersion`，命名空间隔离 |

分层（依赖只能向下）：

```
app/          路由与页面组装，只负责渲染与交互协调
components/   展示组件，不含业务规则
services/     组合 repository 与 domain，返回可直接渲染的结果
repositories/ 数据访问边界（browser / memory / 各类故障适配器）
fixtures/     确定性演示数据
domain/       纯函数：指标、金额、规则引擎、格式化。不依赖任何上层
```

**本地数据如何保存。** 演示版使用浏览器存储，测试也可以切换到内存适配器。业务写入先读最新有效数据，支持 Web Locks 的浏览器会协调同源标签页。遇到旧草稿冲突时保留输入，数据损坏时禁止覆盖。点击重置并确认后才清除当前项目的数据。

**Agent 请求包含什么。** 实时提问只附带商品、页面快照、站内审计及版本号，另含当前问题、分析范围和最近最多十轮历史。Amazon、内容计划和建议处理记录留在浏览器。公开版只开放录制好的回放。

几条贯穿全项目的约定：

- **金额一律整数分**，`assertCents` 拒绝小数；`apportionCents` 保证分摊之和等于总额。除法结果（CAC、AOV）用 `formatMoneyMetric`（会取整），不能用 `formatCents`。
- **分母为 0 返回 `null`**，UI 显示 N/A，永不产生 Infinity/NaN。有效分母下的零分子是真实的 0。
- **汇总先加分子分母再相除**，禁止对比率直接求平均。
- **不在渲染时随机造数**。E2E 断言两次加载的指标完全一致。
- **审计 stale 由指纹推导**（FNV-1a 的 `inputFingerprint`），不是存一个 flag——flag 会忘记更新，指纹不会。
- **`?demo=` 是 QA 接缝**：`empty | error | slow | flaky | storage-error`，闭合白名单，未知值回落真实 fixture，界面不链接到它。

## SEO / GEO 评分设计

两套引擎结构相同：`config.ts`（阈值与权重）+ `rules.ts`（纯函数规则）+ `engine.ts`（组装与计分），都带版本号。

**SEO（`seo-1.0.0`，12 条规则）** 计分为 `通过 1 / 警告 0.5 / 失败 0`，**Unknown 同时排除出分子和分母**——数据不全时不该按失败算，也不该按通过算。

关键词使用规则采用两级匹配：逐字出现，或词覆盖率 ≥ 50%。最初只做逐字匹配，结果把 "Ridgeline 2P Backpacking Tent" 判成与 "2 person backpacking tent" 无关，产生 12 条假失败。规则的目标本来就是"这页是否在讲这个关键词"，所以改的是规则而不是断言。

**GEO（`geo-1.0.0`，10 条规则）** 每条 0 / 5 / 10 分，readiness 分 80 / 55 / 30 三档。**不调用任何 AI API**，检查的是页面结构是否便于抽取答案（直接回答句、事实密度、来源证据、FAQ、schema），**不声称能测量真实的 AI 排名或引用概率**。

## 数据模型

```
Product ──1:1── PageSnapshot ──*── AuditResult(seo|geo)
   │                                      │
   └── ContentIdea(targetProductId)       └── Recommendation(source, ruleId)
                                                      │
SessionFact ──0:1── Order ──*── OrderItem      RecommendationStatus(只存 Done)
   │
ChannelSpend(每渠道每天一条)
```

- `SessionFact` 记录 sessionId、userId、日期、channel、source、landingPageId、**按顺序发生的漏斗阶段**、viewedProductIds 与可选 orderId。每会话至多一笔订单。
- 会话只有一个归因渠道，因此渠道的 sessions / orders / revenue 与全站总计对齐；**但用户数跨渠道重叠，相加会大于全站去重总数**，界面明确说明这一点。
- 商品营收按订单行分摊，全商品营收之和等于订单营收。
- `Product` 的 seoScore / geoScore / organicSessions / conversionRate / revenue 是**派生视图字段**，表单不能手工修改。
- `AuditResult` 存 `inputFingerprint`；`stale` 是比对出来的，不是存的。
- `RecommendationStatus` **只存 `{ id, status, updatedAt }`**——任务本身每次重新生成，因此不可能与引擎当前判断脱节。

固定窗口：**2026-06-03 — 2026-08-31**，90 天，含首尾，UTC。`demoAsOf` 是常量。

## 核心指标口径

| 指标 | 公式 | 约定 |
|---|---|---|
| Conversion Rate | 购买会话数 ÷ sessions | MVP 一会话最多一单 |
| AOV | revenue ÷ orders | 除法结果，可能有小数分 |
| Organic Traffic / Revenue | channel = Organic Search 的 sessions / revenue | |
| Add-to-cart / Checkout Rate | 到达该阶段的去重会话数 ÷ sessions | |
| CAC | acquisitionSpend ÷ newCustomers | **独立于订单数**；acquisitionSpend ⊇ adSpend |
| ACOS / TACOS（Amazon） | adSpend ÷ adSales；adSpend ÷ totalSales | **不换算成 ROAS 并排比较**：归因窗口不同，ACOS 只覆盖广告销售 |
| CVR（Amazon） | adOrders ÷ clicks | **分母是点击，不是会话**——与独立站 CVR 不可同列 |
| Unit Session %（Amazon） | unitsOrdered ÷ sessions | Amazon 会话，**绝不与站点会话相加** |
| ROAS | paidAttributedRevenue ÷ adSpend | 非付费渠道 N/A；站点 ROAS 只计入买了媒体的渠道所带来的营收 |
| Stage Conversion / Drop-off | 下一阶段 ÷ 上一阶段；1 − 该值 | 全程同一批会话，后续阶段必须按序发生 |

Revenue = 已支付订单的商品金额扣折扣，**排除税、运费、退款**。MVP 不建模退款。

## 安装、运行与测试

需要 Node 22.12+（开发环境实测 Node 24.18 / npm 11.16；CI 在 22 与 24 上各跑一遍）。

> Node 20 不可用。此前这里写的是「Node 20+」，直到 CI 首次运行时 Node 20.20.2 跑挂了 integration 套件——jsdom 依赖的 undici 需要 `webidl.util.markAsUncloneable`，而任何 Node 20 都没有这个 API。jsdom、undici、vitest 三者各自声明的下限都是 22+，所以那句话从一开始就不成立。详见 [dispatch-15 报告](docs/reports/dispatch-15.md)。

```bash
npm ci
npx playwright install chromium
npm run dev
```

开发服务器默认 <http://localhost:3000>，会重定向到 `/dashboard`。**无需数据库、无需环境变量、无需任何外部服务。**

全部质量门禁：

```bash
npm ci
npm run lint
npm run typecheck
npm run test -- --run
npm run test:integration -- --run
npm run test:e2e
npm run build
```

- `test` 是 Vitest 单元测试（纯 domain 函数），`test:integration` 跑 service + repository 与真实 localStorage 的往返。
- `test:e2e` 用 Playwright，**跑的是生产构建**（`npm run build && next start`，端口 3100）而不是 dev server——dev 的 HMR 流量会污染 console 断言，而且构建产物才是真正要发布的东西。E2E 使用独立存储命名空间 `growthos.e2e`。
- E2E **跑三个引擎**（Chromium / Firefox / WebKit）。迭代时可只跑一个：`E2E_BROWSER=firefox npm run test:e2e`。
- 其中 `e2e/accessibility.spec.ts` 用 **axe-core** 按 WCAG 2.1 A/AA 扫描全部 16 条路由，并直接断言无障碍树的结构。**这不是屏幕阅读器测试**——见下方已知限制。
- 端口冲突可用 `E2E_PORT` 覆盖。

重新生成截图（会写入 `docs/screenshots/`，不属于门禁）：

```bash
npm run screenshots
```

性能测量（对生产构建实测浏览器自己上报的导航计时与传输字节，只打印不断言）：

```bash
npm run perf
```

不做阈值断言是刻意的：在开发机上对毫秒数设断言只会得到一个不稳定且没有信息量的门禁。实测结果记录在 [Dispatch 9 报告](docs/reports/dispatch-09.md)。

**离线评估 Ops Agent**。运行 `npm run agent:eval`，不需要 API key。评估从“过去 7 天有多少客服工单？”追问到“只看 Ridgeline 2P 呢？”，检查 Agent 能否把 4 张工单收窄为 2 张，保留 7 天窗口，并链接到对应列表。当前替身的 9 轮常规提问、5 轮故障测试、历史真实模型与历史替身回放分别统计。

结果见 `reports/agent-eval/summary.md`。GitHub Actions 在 Node 24 上生成 `agent-evaluation` 附件。跨版本对比使用去掉耗时与提交号的 `comparison.json`。详见[评估口径与复现步骤](docs/27-agent-evaluation.md)和[验收结果](docs/reports/dispatch-27.md)。

**本地运行 Ops Agent**：`/agent` 页面的实时问答默认关闭。复制 `.env.example` 为 `.env.local`，设 `AGENT_LIVE_ENABLED=true`，再选模型：`AGENT_MODEL_PROVIDER=scripted`（内置替身，不调用外部服务），或 `openai`（需要 `OPENAI_API_KEY`、`AGENT_MODEL`；gpt-5.6-terra 还需 `AGENT_REASONING_EFFORT=none`）。每分钟 token 额度低的账户可用 `AGENT_MAX_INPUT_CHARS` 等变量调小预算。公开部署不设这些变量，访客从 `/agent` 浏览导读或打开 `/agent/replays` 查看完整记录，不会触发模型调用。录制新回放：`npm run agent:record`。

**清空演示数据**：打开应用内 About this project 页面底部的 Demo data 面板。这是全项目唯一会清除存储的入口，需要二次确认，且只删除本项目命名空间下的键。

## 截图

生产构建实测截图，共 19 张。用 `npm run screenshots` 重新生成——脚本会在每张截图前断言页面已进入 ready 状态，**一个坏掉的页面不会悄悄变成一张转圈的截图**。

**Ops Agent**

| [客服工单与依据](docs/screenshots/18-agent-demo.png) | [追问与类别明细](docs/screenshots/19-agent-follow-up.png) |
|---|---|

**独立站线**

| | |
|---|---|
| [Dashboard](docs/screenshots/01-dashboard.png) | [Products](docs/screenshots/02-products.png) |
| [Product detail](docs/screenshots/03-product-detail.png) | [SEO overview](docs/screenshots/04-seo-overview.png) |
| [SEO page detail](docs/screenshots/05-seo-page-detail.png) | [GEO overview](docs/screenshots/06-geo-overview.png) |
| [GEO page detail](docs/screenshots/07-geo-page-detail.png) | [Content planner](docs/screenshots/08-content-planner.png) |
| [Analytics](docs/screenshots/09-analytics.png) | [Funnel](docs/screenshots/10-funnel.png) |

**亚马逊线**

| | |
|---|---|
| [Amazon listings](docs/screenshots/11-amazon-listings.png) | [Listing detail（被压制的 ASIN，14 条检查）](docs/screenshots/12-amazon-listing-detail.png) |
| [Amazon advertising](docs/screenshots/13-amazon-advertising.png) | |

**收口与说明**

| | |
|---|---|
| [Recommendations](docs/screenshots/14-recommendations.png) | [About this project](docs/screenshots/15-about-project.png) |
| [Dashboard @375px](docs/screenshots/16-dashboard-375px.png) | [Mobile navigation](docs/screenshots/17-mobile-navigation.png) |

## 演示路径与讲解提纲

时间有限时，先演示 **Explore Ops Agent → Focus on Ridgeline 2P → Shipping**。件数帮助决定先查哪款商品，原始记录帮助判断具体问题。首轮由 GrowthOS 兜底，追问一次通过。可展开工具清单解释每一步。

完整的工作台路径约 7 分钟。应用内 About this project 页面也有这份路径。

1. **Dashboard（40s）**——先看口径表，不是先看数字。讲点：每个比率只有一个定义，所有模块共用。
2. **Products → 一个 SKU（60s）**——改标题或 meta，保存，刷新，编辑还在。讲点：写入失败会保留输入，只有成功才显示成功；这次编辑让对应页面的已有审计变成 stale。
3. **SEO Audit → 重新审计（50s）**——走一条失败的检查项。讲点：给的是理由和证据，不是分数；Unknown 不计入分母。
4. **GEO Audit（40s）**——讲 readiness 三档。**主动说明**：GEO 只评估页面结构，不衡量真实 AI 排名。该模块不调用模型。
5. **Analytics → Funnel（60s）**——渠道表的 CAC 与 ROAS，然后漏斗。讲点：自然渠道 CAC 是 $0.00 因为没给它分摊成本，这是算术不是结论；最大流失点不等于最大问题（商品页→加购在任何店铺都会丢掉大部分人）。
6. **Amazon（60s）**——跑 listing 审计，打开被压制的那个 ASIN。讲点：**被压制的 listing 不像草稿那样降权**——草稿还没发布，被压制的是曾经在卖、现在正在丢单；而"主图不合规"排在"listing 被压制"之前不是 bug，**换主图正是解除压制的手段**，可执行的根因排在症状之前。
7. **Amazon Ads（60s）**——搜索词表的两列：顾客搜的词 vs 我们投的词。讲点：**CVR 的分母是点击，不是会话**，和独立站不可同列；**ACOS 不换算成 ROAS 并排**，归因窗口不同。看一条收割候选和一条否定候选，说明两者都是待验证建议，项目不会自己去改任何出价。
8. **Recommendations（70s）**——整个项目在这里收口，两条线的发现汇到同一份清单。讲点：稳定 ID、只存"完成"决定、草稿商品的问题会被降权而不是隐藏、影响/工作量是估计不是收益承诺。标记一条完成，刷新，它还在。

**面试可以主动展开的几个点：**

- 为什么审计 stale 用指纹推导而不是存 flag。
- 为什么 `assertCents` 值得存在：它在 Dispatch 8 抓到了一个真实缺陷（CAC/AOV 是除法结果却调了要求整数分的格式化函数），把一个会静默输出错误金额的 bug 变成了硬错误。
- 为什么漏斗建议的触发条件是"低于阈值 **或** 是最大流失"：两者回答不同问题。
- 为什么图表不用图表库：每张图都必须配完整数据表和文本摘要，图表只是摘要的可视化。
- **两条线为什么不能相加**：Amazon 会话和独立站会话是不同的计数单位；ACOS 和 ROAS 是倒数但归因窗口不同。项目用测试保证这件事——跑完 Amazon 审计后，Dashboard 的每个指标逐字节不变。
- **后台搜索词按字节而非字符校验**：Amazon 的 250 上限是字节，中文字 3 字节、emoji 4 字节。按字符校验会放行一个被静默截断的值，用户看到"保存成功"而内容丢了一半。
- 靠肉眼而非测试发现的缺陷：关键词规则的假失败、375px 下 452px 的横向溢出（`sr-only` 绝对定位逃出了 `overflow-x` 裁剪）、草稿商品的问题排到了任务清单第一位。
- **fixture 自己骗过自己的两次**：广告数据第一版 ACOS 只有 3.8%，真实账户不可能——规则等于在不可能的数据上演示；"2 person tent" 本该证明"已有 exact target 的词不被收割"，但它的 ACOS 本来就超标，删掉那条检查测试照样过。两次都是改数据而不是改断言。

## 已知限制与未来规划

**当前限制**（同样列在应用内 About 页）：

- 数据为 seed 生成，窗口结束日固定；没有任何真实业绩。
- SEO / GEO 是本项目的规则，不是搜索引擎算法；GEO 不测量真实 AI 引用。
- 归因为 last-touch 单渠道；真实多触点归因会给出不同的渠道 ROAS。
- Revenue 不含税、运费，**完全不建模退款**。
- 影响/工作量是 1–5 估计，不是收益预测。
- 自然渠道 CAC 为 $0.00 是因为没给它分摊成本，不代表免费。
- 影响分由规则类别的 1–5 估计给出，再按页面流量在**同一个目录内**的相对位置上下浮动 **±1 档**（不是乘数）。未发布商品单独降权,且不再叠加流量惩罚。
- 任务只有 Open / Done，没有"忽略/不适用"。
- 没有商城、结账、登录、多租户、后台任务，不连任何外部 API，不爬取任何网站。
- **未做真人屏幕阅读器（VoiceOver / NVDA）实测。** 自动化规则约覆盖真实障碍的三分之一。
- 没有深色模式，对比度只在浅色主题下验证过；未验证 200% 缩放。

**未来规划**（均未实现）：

- 多触点归因模型，并与 last-touch 并排对比。
- 退款与毛利建模，让 CAC / ROAS 对得上真实盈亏。
- 接入真实数据源适配器（GA4 / Shopify / Search Console），保持现有服务合同不变。
- 用 Prisma + PostgreSQL 替换浏览器存储适配器。
- 真人屏幕阅读器（VoiceOver / NVDA）实测；深色模式与 200% 缩放验证。

## 开发任务索引

项目按 Dispatch 逐阶段构建，每阶段都有**实测报告**（命令、真实数量、验收证据、已知问题），全部在 [`docs/reports/`](docs/reports/)。

- [长期开发规则](CLAUDE.md) · [原始总 Prompt](docs/MASTER_PROMPT.md) · [架构与实施记录](docs/00-architecture.md)

**独立站线（0–9）**

| 阶段 | 范围 | 报告 |
|---|---|---|
| 0 | [项目架构](docs/00-architecture.md) | [报告](docs/reports/dispatch-00.md) |
| 1 | [基础框架与 Dashboard](docs/01-dashboard.md) | [报告](docs/reports/dispatch-01.md) |
| 2 | [商品中心](docs/02-products.md) | [报告](docs/reports/dispatch-02.md) |
| 3 | [SEO Audit](docs/03-seo-audit.md) | [报告](docs/reports/dispatch-03.md) |
| 4 | [GEO Audit](docs/04-geo-audit.md) | [报告](docs/reports/dispatch-04.md) |
| 5 | [Content Planner](docs/05-content-planner.md) | [报告](docs/reports/dispatch-05.md) |
| 6 | [Analytics](docs/06-analytics.md) | [报告](docs/reports/dispatch-06.md) |
| 7 | [Conversion Funnel](docs/07-funnel.md) | [报告](docs/reports/dispatch-07.md) |
| 8 | [统一 Recommendations](docs/08-recommendations.md) | [报告](docs/reports/dispatch-08.md) |
| 9 | [Portfolio Polish](docs/09-portfolio-polish.md) | [报告](docs/reports/dispatch-09.md) |

**亚马逊线（10–11）**

| 阶段 | 范围 | 报告 |
|---|---|---|
| 10 | [Listing Quality](docs/10-amazon-listing.md) | [报告](docs/reports/dispatch-10.md) |
| 11 | [Search Terms & Ad Efficiency](docs/11-amazon-advertising.md) | [报告](docs/reports/dispatch-11.md) |

**收尾**

| | 范围 | 报告 |
|---|---|---|
| 12 | 跨浏览器 E2E 与无障碍审计 | [报告](docs/reports/dispatch-12.md) |
| 13 | 部署上线与 Recommendations tally 口径修正 | [报告](docs/reports/dispatch-13.md) |
| 14 | pre-commit / CI 与分层、确定性的 lint 强制 | [报告](docs/reports/dispatch-14.md) |
| 15 | 推上 GitHub，CI 首次运行并证伪 Node 20 支持 | [报告](docs/reports/dispatch-15.md) |
| 16 | 修掉 E2E 的 hydration 竞态 | [报告](docs/reports/dispatch-16.md) |
| 17 | `src/domain` 变异测试 | [报告](docs/reports/dispatch-17.md) |

**运营 Agent**

| 阶段 | 范围 | 报告 |
|---|---|---|
| 18 | [只读工具层与可复现证据链接](docs/18-agent-tools.md) | [报告](docs/reports/dispatch-18.md) |
| 19 | [编排循环、回答校验、API 与 `/agent` 界面](docs/19-agent-orchestration.md) | [报告](docs/reports/dispatch-19.md) |
| 20 | [OpenAI 接入、输入预算、真实试跑与回放](docs/20-agent-live-replay.md) | [报告](docs/reports/dispatch-20.md) |
| 21 | [客服反馈分析](docs/21-agent-support-feedback.md) | [报告](docs/reports/dispatch-21.md) |
| 22 | [客服反馈真实试跑与回放](docs/22-agent-support-replay.md) | [报告](docs/reports/dispatch-22.md) |
| 23 | Vercel 公开发布与线上验收 | [报告](docs/reports/dispatch-23.md) |
| 24 | [存储安全、并发更新与 Agent 请求精简](docs/24-state-safety.md) | [报告](docs/reports/dispatch-24.md) |
| 25 | [Agent 商品范围与证据](docs/25-agent-scope.md) | [报告](docs/reports/dispatch-25.md) |
| 26 | [Agent 编排器模块化](docs/26-agent-orchestration.md) | [报告](docs/reports/dispatch-26.md) |
| 27 | [Agent 离线评估](docs/27-agent-evaluation.md) | [报告](docs/reports/dispatch-27.md) |
| 28 | [Ops Agent 公开演示与组件拆分](docs/28-agent-demo.md) | [报告](docs/reports/dispatch-28.md) |

> 报告是**过程记录**，写的是当时实测到的数字。数据集在 Dispatch 6、8、11 调整过，所以早期报告里的某些数值与当前不同——这是刻意保留的，回改会把"当时确实测到这个数"变成事后修饰。当前数值以最新报告和应用本身为准。
