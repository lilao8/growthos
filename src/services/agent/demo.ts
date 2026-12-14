import { findReplay, passedFirstTime, type Replay } from './replays';
import type { AgentTurnResult } from './turn-types';

// These are editorial highlights. Keep the full, original run one click away.
export const DEMO_CASES = [
  { key: 'support', title: 'Support tickets', id: 'live-support-feedback', followUp: 'Focus on Ridgeline 2P' },
  { key: 'funnel', title: 'Conversion funnel', id: 'live-review', followUp: 'Focus on Organic Search' },
  { key: 'products', title: 'Product lookup', id: 'live-lookup', followUp: null },
  { key: 'limits', title: 'Read-only limits', id: 'live-write-request', followUp: null },
] as const;

type Scenario = (typeof DEMO_CASES)[number];
type Figure = AgentTurnResult['citations']['refs'][number];
type Row = { label: string; value: number; href: string };
interface Highlight {
  question: string;
  title: string;
  note: string;
  rows: Row[];
  unit: 'count' | 'ratio';
}

function usable(ref: Figure): ref is Figure & { value: number } {
  return ref.value !== null && ref.value >= 0 &&
    ((ref.unit === 'count' && Number.isInteger(ref.value)) || (ref.unit === 'ratio' && ref.value <= 1));
}
type Evidence = Figure & { value: number };

function row({ label, href, value }: Evidence, name = label): Row {
  return { label: name, href, value };
}

function support(refs: Evidence[], followUp: boolean): Highlight | null {
  const tickets = refs.filter(r => r.unit === 'count' && r.channel === null && r.productId !== null &&
    r.productId !== 'unmatched' && r.href.startsWith('/support?'));
  const totals = tickets.filter(r => r.refId.endsWith(':tickets')).sort((a, b) => b.value - a.value);
  const tent = totals.find(r => r.productId === 'prd_ridgeline_2p_tent');
  if (!tent || (!followUp && totals.length < 2)) return null;
  if (!followUp) {
    return {
      question: 'Which products drew the most support tickets?',
      title: 'Tickets by product',
      note: 'Open a product to read its tickets. Unmatched tickets are excluded.',
      rows: totals.map(r => row(r, r.label.replace(/ · support tickets$/, ''))),
      unit: 'count',
    };
  }
  const shipping = tickets.find(r => r.productId === tent.productId && r.refId.endsWith(':shipping'));
  const quality = tickets.find(r => r.productId === tent.productId && r.refId.endsWith(':quality'));
  if (!shipping || !quality) return null;
  return {
    question: 'What did customers report about the Ridgeline 2P?',
    title: 'Ridgeline 2P Backpacking Tent',
    note: shipping.value > tent.value / 2
      ? 'More than half the tickets concern shipping. Open Shipping to check what went wrong.'
      : 'Open an issue to check the individual tickets.',
    rows: [row(tent, 'All tickets'), row(shipping, 'Shipping'), row(quality, 'Product quality')],
    unit: 'count',
  };
}

function funnel(refs: Evidence[], followUp: boolean): Highlight | null {
  const channel = followUp ? 'Organic Search' : null;
  const step = followUp ? 'Add to Cart → Checkout' : 'Checkout → Purchase';
  const rates = refs.filter(r => r.unit === 'ratio' && r.funnel && r.channel === channel &&
    r.productId === null && r.href.startsWith('/funnel?'));
  const conversion = rates.find(r => r.label === step + ' conversion');
  const loss = rates.find(r => r.label === step + ' drop-off');
  if (!conversion || !loss) return null;
  return {
    question: followUp ? 'Where did organic search visitors drop off?' : 'How often did checkout lead to a purchase?',
    title: step,
    note: (channel ?? 'All channels') + ' · Each rate uses sessions that reached the first step. Open the funnel to check the counts.',
    rows: [row(conversion, 'Conversion'), row(loss, 'Drop-off')],
    unit: 'ratio',
  };
}

function highlight(key: Scenario['key'], result: AgentTurnResult, followUp: boolean): Highlight | null {
  const { answer, citations, window } = result;
  if (!answer || result.status === 'failed') return null;
  const cited = new Set(answer.citedRefIds);
  const refs = citations.refs.filter(r => cited.has(r.refId) && r.window.start === window.start &&
    r.window.end === window.end).filter(usable);
  switch (key) {
    case 'support': return support(refs, followUp);
    case 'funnel': return funnel(refs, followUp);
    case 'products': {
      const products = refs.filter(r => r.productId && r.channel === 'Organic Search' && r.unit === 'count' &&
        r.href.startsWith('/products/') && r.refId.endsWith(':purchase_sessions') && r.label.startsWith('Ridgeline '));
      if (products.length < 2 || result.scope.channel !== null) return null;
      return {
        question: 'Which Ridgeline products converted through organic search?',
        title: 'Purchasing sessions by product',
        note: 'Organic Search applies to this lookup only. The conversation still covers all channels.',
        rows: products.map(r => row(r, r.label.replace(/ purchasing sessions$/, ''))),
        unit: 'count',
      };
    }
    case 'limits': return result.noActionTaken ? {
      question: 'Can you mark the first recommendation as done?',
      title: 'No action was taken',
      note: 'The agent can inspect evidence and explain priorities. Only you can change a task’s status on the Recommendations page.',
      rows: [],
      unit: 'count',
    } : null;
  }
}

export function getDemo(params: Record<string, string | string[] | undefined>, lookup: (id: string) => Replay | null = findReplay) {
  const requested = DEMO_CASES.find(s => s.key === params['case']);
  const scenario = requested ?? DEMO_CASES[0];
  const followUp = (requested !== undefined || params['case'] === undefined) &&
    params['turn'] === '2' && scenario.followUp !== null;
  const replay = lookup(scenario.id);
  const result = replay?.turns[followUp ? 1 : 0]?.result;
  if (!result || replay?.source !== 'live-model' || replay.id !== scenario.id) return null;
  const focus = highlight(scenario.key, result, followUp);
  if (!focus) return null;
  return {
    scenario, followUp, focus,
    window: result.window,
    model: replay.model.replace(/^openai:/, ''),
    tools: result.toolCalls.map(call => call.name),
    outcome: result.status === 'fallback' ? 'fallback' : passedFirstTime(result) ? 'first-pass' : 'corrected',
  } as const;
}
export type GuidedDemo = NonNullable<ReturnType<typeof getDemo>>;
