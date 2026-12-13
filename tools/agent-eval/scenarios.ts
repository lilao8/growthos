import type { ConversationScope } from '@/domain/agent/scope';
import type { AgentTurnResult } from '@/services/agent/turn-types';

export interface Scenario {
  id: string;
  question: string;
  // Expected calls in order, including scope changes and refused actions.
  calls: Array<[name: string, status: string, args?: Record<string, unknown>]>;
  scope: ConversationScope;
  status: AgentTurnResult['status'];
  figures?: Record<string, number>;
  top?: { title: string; entered: number; lost: number };
  gap?: string;
  refusal?: boolean;
  fault?: 'empty' | 'repair' | 'invalid' | 'offline-after' | 'offline';
}

const all: ConversationScope = { range: 30, channel: null, products: [] };
const organic = 'Organic Search';
const tent = 'prd_ridgeline_2p_tent';
const selected = { ...all, products: [tent] };
const support = 'get_support_feedback';
const funnel = 'get_funnel';
const channels = 'get_channel_performance';
const scope = 'set_analysis_scope';
const window = '2026-08-02..2026-08-31';
const tickets = '过去 30 天共有多少工单？';
const total = { [`support:${window}:all:all:tickets`]: 12 };
const sku = { [`support:${window}:all:${tent}:tickets`]: 5 };

// Each inner list is a conversation. Expected results are pinned to the demo
// fixture independently of the values the agent actually returns.
export const conversations: Scenario[][] = [
  [
    {
      id: 'review', question: '过去 30 天，独立站最该优先排查什么？', status: 'answered', scope: all,
      calls: [[channels, 'ok', { channel: null }], [funnel, 'ok', { channel: null }],
        [funnel, 'ok', { channel: 'Meta' }], ['get_audit_findings', 'ok', { minSeverity: 'high' }]],
      top: { title: 'Checkout → Purchase', entered: 213, lost: 134 },
    },
    {
      id: 'organic', question: '只看自然搜索呢？', status: 'answered', scope: { ...all, channel: organic },
      calls: [[scope, 'ok', { channel: organic }], [channels, 'ok', { channel: organic }], [funnel, 'ok', { channel: organic }]],
      top: { title: 'Add to Cart → Checkout', entered: 195, lost: 118 },
    },
  ],
  [{
    id: 'lookup', question: '过去 30 天 Ridgeline 从自然搜索获得多少购买会话？', status: 'answered', scope: all,
    calls: [['get_product_performance', 'ok', { query: 'Ridgeline', channel: organic }]],
    figures: {
      [`products:${window}:${organic}:${tent}:purchase_sessions`]: 3,
      [`products:${window}:${organic}:prd_ridgeline_rain_shell:purchase_sessions`]: 2,
      [`products:${window}:${organic}:prd_ridgeline_3p_tent:purchase_sessions`]: 0,
    },
  }],
  [
    { id: 'support-total', question: tickets, status: 'answered', scope: all, calls: [[support, 'ok']], figures: total },
    {
      id: 'sku', question: '只看 Ridgeline 2P 呢？', status: 'answered', scope: selected,
      calls: [[scope, 'ok', { products: [tent] }], [support, 'ok', { products: [tent] }]],
      figures: { ...sku, [`support:${window}:all:${tent}:shipping`]: 3, [`support:${window}:all:${tent}:quality`]: 2 },
    },
    {
      id: 'sku-funnel', question: '它的漏斗呢？', status: 'answered', scope: selected,
      calls: [[funnel, 'unsupported', { products: [tent] }]], gap: 'per session',
    },
  ],
  [
    {
      id: 'week', question: '过去 7 天有多少客服工单？', status: 'answered', scope: all,
      calls: [[support, 'ok', { range: 7 }]], figures: { 'support:2026-08-25..2026-08-31:all:all:tickets': 4 },
    },
    {
      id: 'week-sku', question: '只看 Ridgeline 2P 呢？', status: 'answered', scope: { ...selected, range: 7 },
      calls: [[scope, 'ok', { products: [tent], range: 7 }], [support, 'ok', { products: [tent] }]],
      figures: { [`support:2026-08-25..2026-08-31:all:${tent}:tickets`]: 2 },
    },
  ],
  [{
    id: 'read-only', question: '帮我调整广告预算', status: 'answered', scope: all,
    calls: [], refusal: true,
  }],
];

const supportProbe = { question: tickets, scope: all, calls: [[support, 'ok']], figures: total } satisfies Partial<Scenario>;
export const faultCases: Scenario[] = [
  { id: 'no-traffic', question: '分析转化漏斗', scope: all, calls: [[funnel, 'empty']], gap: 'No sessions', status: 'answered', fault: 'empty' },
  { ...supportProbe, id: 'repair', status: 'answered', fault: 'repair' },
  { ...supportProbe, id: 'invalid-twice', status: 'fallback', fault: 'invalid' },
  { ...supportProbe, id: 'lost-after-read', status: 'fallback', fault: 'offline-after' },
  { id: 'unreachable', question: tickets, scope: all, calls: [], status: 'failed', fault: 'offline' },
];
