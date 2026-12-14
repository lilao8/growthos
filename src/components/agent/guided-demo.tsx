import Link from 'next/link';
import type { Route } from 'next';
import { DEMO_BRAND } from '@/fixtures/demo-seed';
import { formatDateRange, formatInteger, formatPercent } from '@/domain/format';
import { DEMO_CASES, type GuidedDemo } from '@/services/agent/demo';
import { Campsite } from './campsite';
import { toolLabel } from './turn-labels';

const icons = {
  support: 'M4 5h16v12h-9l-5 4v-4H4z M8 9h8m-8 4h5',
  funnel: 'M3 4h18v3H3zM6 11h12v3H6zM9 18h6v2H9z',
  products: 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5m-9 5v10m-5-17 10 5',
  limits: 'M12 2l8 3v6q0 6-8 11-8-5-8-11V5z M9 12l2 2 4-5',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  open: 'M6 18L18 6M6 6h12v12',
  check: 'M5 12l5 5 9-10',
  replay: 'M3 5v6h6M3 11a9 9 0 1 1 2 7m7-11v6l3 2',
};

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg className="size-[18px] shrink-0" aria-hidden="true" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={icons[name]} />
    </svg>
  );
}
const linkStyle = 'inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline underline-offset-4';
const buttonStyle = 'inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800';

function Evidence({ focus }: Pick<GuidedDemo, 'focus'>) {
  const max = focus.unit === 'ratio' ? 1 : Math.max(1, ...focus.rows.map(r => r.value));
  return (
    <>
      <h3 className="text-lg font-semibold tracking-tight">{focus.title}</h3>
      <p className="mt-1 text-sm text-ink-muted">{focus.note}</p>
      {focus.rows.length > 0 && (
        <ul className="mt-3" data-testid="demo-evidence">
          {focus.rows.map(r => (
            <li key={r.label}>
              <Link href={r.href as Route} prefetch={false}
                className="group -mx-2 grid grid-cols-[1fr_auto_auto] items-center gap-x-2 gap-y-1 rounded-md px-2 py-2 text-sm font-medium hover:bg-blue-50">
                <span className="group-hover:underline">{r.label}</span>
                <strong className="text-lg font-semibold text-accent tabular-nums">
                  {focus.unit === 'ratio' ? formatPercent(r.value) : formatInteger(r.value)}
                </strong>
                <span className="text-accent"><Icon name="open" /></span>
                <span aria-hidden="true" className="col-span-full h-2 overflow-hidden rounded-sm bg-slate-100">
                  <span className="block h-full rounded-sm bg-accent" style={{ width: `${100 * r.value / max}%` }} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const outcomes = {
  fallback: ['GrowthOS fallback', 'The model’s draft failed validation. GrowthOS built the answer from the tool results.'],
  'first-pass': ['Passed on the first try', 'The model’s first answer passed the GrowthOS checks.'],
  corrected: ['Passed after correction', 'The model revised its answer once to pass the GrowthOS checks.'],
} as const;

function BehindAnswer({ demo }: { demo: GuidedDemo }) {
  const [title, note] = outcomes[demo.outcome];
  return (
    <div className="border-t border-line bg-slate-50/60 p-5 sm:p-7 md:border-t-0 md:border-l">
      <h3 className="text-base font-semibold">Behind the answer</h3>
      <dl className="mt-5 space-y-5 text-sm">
        <div>
          <dt className="flex items-center gap-2 font-semibold"><Icon name="replay" />Run with {demo.model}</dt>
          <dd className="mt-1 pl-[26px] text-ink-muted">
            {demo.tools.length === 0 ? 'No tools were called.' : (
              <details key={demo.scenario.key + String(demo.followUp)}>
                <summary className="cursor-pointer py-1 text-accent hover:underline">
                  {demo.tools.length} read-only tool {demo.tools.length === 1 ? 'call' : 'calls'}
                </summary>
                <ol className="mt-1 ml-4 list-decimal space-y-1">
                  {demo.tools.map((name, index) => <li key={index}>{toolLabel(name)}</li>)}
                </ol>
              </details>
            )}
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-2 font-semibold"><Icon name={demo.outcome === 'fallback' ? 'limits' : 'check'} />{title}</dt>
          <dd className="mt-1 pl-[26px] text-ink-muted">{note}</dd>
        </div>
      </dl>
      <Link className={`mt-6 ${linkStyle}`} href={`/agent/replays/${demo.scenario.id}` as Route}>
        View original conversation <Icon name="arrow" />
      </Link>
    </div>
  );
}

export function GuidedDemoView({ demo, live }: { demo: GuidedDemo | null; live: boolean }) {
  return (
    <div data-testid="agent-demo" className="flex flex-col gap-5 [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-2 [&_a:focus-visible]:outline-accent">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Ops Agent</h1>
          <span className="rounded bg-blue-100 px-2 py-1 text-xs font-semibold text-blue-900">Recorded demo</span>
        </div>
        <div className="flex gap-4">
          {live && <Link href="/agent" className={linkStyle}>Ask a question</Link>}
          <Link className={linkStyle} href="/agent/replays"><Icon name="replay" />All replays</Link>
        </div>
        <p className="w-full text-sm text-ink-muted">Choose a case and open a figure to verify it. These recordings use demo data and make no live model calls.</p>
      </div>
      <nav aria-label="Recorded scenarios" className="grid grid-cols-2 gap-x-1 border-b border-line sm:flex sm:gap-3 xl:gap-6">
        {DEMO_CASES.map(item => {
          const active = demo?.scenario.key === item.key;
          return (
            <Link key={item.key} href={`/agent?view=demo&case=${item.key}`} aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-1.5 border-b-[3px] px-1 py-2.5 text-xs sm:text-sm ${active ? 'border-accent font-semibold text-accent' : 'border-transparent font-medium text-ink-muted hover:text-accent'}`}>
              <Icon name={item.key} />{item.title}
            </Link>
          );
        })}
      </nav>
      {demo === null ? (
        <div role="status">This highlight is unavailable. <Link className={linkStyle} href="/agent/replays">Browse recorded runs</Link></div>
      ) : (
        <section aria-label="Recorded highlight" className="overflow-hidden rounded-xl border border-line bg-white shadow-sm">
          <div className="relative isolate overflow-hidden bg-[#eaf4ff] px-5 py-5 max-sm:pb-20 sm:px-7 sm:py-7">
            <Campsite />
            <div className="relative sm:w-[56%]">
              <p className="text-xs font-semibold text-blue-900">{DEMO_BRAND} <span className="mx-1">·</span> {formatDateRange(demo.window.start, demo.window.end)}</p>
              <h2 className="mt-2 max-w-[26ch] text-[22px] leading-tight font-semibold tracking-tight text-[#102e54] sm:text-[28px]">
                {demo.focus.question}
              </h2>
            </div>
          </div>
          <div className="grid md:grid-cols-[minmax(0,1.8fr)_minmax(292px,1fr)]">
            <div className="p-5 sm:p-7">
              <Evidence focus={demo.focus} />
              <div className="mt-5 empty:hidden">
                {demo.scenario.followUp && (
                  <Link data-testid="demo-follow-up" className={demo.followUp ? linkStyle : buttonStyle}
                    href={`/agent?view=demo&case=${demo.scenario.key}&turn=${demo.followUp ? 1 : 2}`}>
                    {demo.followUp ? 'Back to the first question' : demo.scenario.followUp}
                    <Icon name={demo.followUp ? 'replay' : 'arrow'} />
                  </Link>
                )}
                {demo.scenario.key === 'limits' && <Link href="/recommendations" className={linkStyle}>Review recommendations <Icon name="arrow" /></Link>}
              </div>
            </div>
            <BehindAnswer demo={demo} />
          </div>
        </section>
      )}
    </div>
  );
}
