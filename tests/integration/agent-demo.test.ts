// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import AgentPage from '@/app/agent/page';
import { getDemo } from '@/services/agent/demo';
import { findReplay } from '@/services/agent/replays';

describe('guided highlights', () => {
  it('selects the matching turn and keeps both validation outcomes visible', () => {
    const start = getDemo({});
    expect(start?.outcome).toBe('fallback');
    expect(start?.focus.rows.map(r => r.value)).toEqual([5, 3, 2]);
    const detail = getDemo({ case: 'support', turn: '2' });
    expect(detail?.outcome).toBe('first-pass');
    expect(detail?.focus.rows.map(r => r.value)).toEqual([5, 3, 2]);
    expect(detail?.focus.rows[1]?.href).toBe('/support?range=30&product=prd_ridgeline_2p_tent&category=shipping');
    expect(getDemo({ case: 'funnel', turn: '2' })?.outcome).toBe('corrected');
  });

  it('does not interpret arbitrary routes or repeated parameters as replay IDs', () => {
    expect(getDemo({ case: 'scripted-review', turn: ['2', '1'] })).toEqual(getDemo({}));
    expect(getDemo({ case: 'scripted-review', turn: '2' })).toEqual(getDemo({}));
    expect(getDemo({ case: 'products', turn: '2' })?.followUp).toBe(false);
    expect(getDemo({ case: 'limits' })?.focus.rows).toEqual([]);
  });

  it('preserves zero, scope and the actual value in a recorded citation', () => {
    const demo = getDemo({ case: 'products' });
    expect(demo?.focus.rows.map(r => r.value)).toEqual([3, 2, 0]);
    for (const r of demo?.focus.rows ?? []) expect(r.href).toContain('channel=Organic+Search');
    const lookup = findReplay('live-lookup')!;
    lookup.turns[0]!.result.citations.refs[0]!.value = 17;
    expect(getDemo({ case: 'products' }, () => lookup)?.focus.rows[0]?.value).toBe(17);
  });

  it('rejects absent, failed, mismatched and stand-in runs', () => {
    const replay = findReplay('live-support-feedback')!;
    expect(getDemo({}, () => null)).toBeNull();
    expect(getDemo({}, () => ({ ...replay, source: 'scripted' }))).toBeNull();
    expect(getDemo({}, () => ({ ...replay, id: 'other' }))).toBeNull();
    replay.turns[0]!.result.status = 'failed';
    expect(getDemo({}, () => replay)).toBeNull();
    replay.turns.pop();
    expect(getDemo({ turn: '2' }, () => replay)).toBeNull();
  });

  it('does not show a refusal unless the system confirmed no action', () => {
    const replay = findReplay('live-write-request')!;
    replay.turns[0]!.result.noActionTaken = false;
    expect(getDemo({ case: 'limits' }, () => replay)).toBeNull();
  });

  it.each(['uncited', 'wrong channel', 'wrong period', 'missing value', 'wrong unit'])('omits an unsupported highlight (%s)', reason => {
    const replay = findReplay('live-support-feedback')!;
    const result = replay.turns[1]!.result;
    const shipping = result.citations.refs.find(r => r.refId.endsWith(':shipping'))!;
    if (reason === 'uncited') result.answer!.citedRefIds = result.answer!.citedRefIds.filter(id => id !== shipping.refId);
    if (reason === 'wrong channel') shipping.channel = 'Email';
    if (reason === 'wrong period') shipping.window.start = '2026-07-03';
    if (reason === 'missing value') shipping.value = null;
    if (reason === 'wrong unit') shipping.unit = 'ratio';
    expect(getDemo({ turn: '2' }, () => replay)).toBeNull();
  });
});

describe('public Ops Agent page', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['false', 'TRUE', 'true'])('a URL cannot enable the composer without a configured provider (%s)', async enabled => {
    vi.stubEnv('AGENT_LIVE_ENABLED', enabled);
    vi.stubEnv('AGENT_MODEL_PROVIDER', enabled === 'true' ? 'openai' : 'scripted');
    vi.stubEnv('OPENAI_API_KEY', '');
    const html = renderToStaticMarkup(await AgentPage({ searchParams: Promise.resolve({ view: 'live' }) }));
    expect(html).toContain('Recorded demo');
    expect(html).toContain('Ridgeline 2P Backpacking Tent');
    expect(html).not.toMatch(/agent-question|OPENAI_API_KEY|AGENT_MODEL|citedRefIds|promptTokens|Ask a question/);
  });
});
