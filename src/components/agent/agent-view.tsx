'use client';

import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ErrorBlock, LoadingBlock } from '@/components/ui/status-block';
import type { AgentEvent } from '@/services/agent/orchestrator';
import type { DemoDataMode } from '@/services/demo-data-source';
import { describeScope, toolLabel } from './turn-labels';
import { TurnView } from './turn-view';
import { useAgentConversation } from './use-agent-conversation';

const EXAMPLES = [
  '过去 30 天，独立站最该优先排查什么？',
  'What should we look into first over the last 30 days?',
  '过去 30 天，哪些 SKU 的客服反馈最多？',
];
const FOLLOW_UP_EXAMPLE = '只看自然搜索呢？';

export function AgentView({ mode }: { mode: DemoDataMode | null }) {
  const { localState, retryRead, scope, turns, status, draft, setDraft, ask, newConversation } = useAgentConversation(mode);
  if (localState.kind === 'loading') return <LoadingBlock label="Reading your demo data." />;
  if (localState.kind === 'error') {
    return (
      <ErrorBlock
        title="Could not read your demo data"
        message={`${localState.message} You can reset the demo data on the About page.`}
        onRetry={retryRead}
      />
    );
  }

  const running = status.kind === 'running';
  const lastTurn = turns.at(-1);
  const isSupportAnswer = lastTurn?.result.toolCalls.some((entry) => entry.name === 'get_support_feedback');
  const examples = lastTurn === undefined ? EXAMPLES : [isSupportAnswer ? '只看 Ridgeline 2P 呢？' : FOLLOW_UP_EXAMPLE];

  return (
    <div className="flex flex-col gap-6" data-testid="agent-ready">
      <Card>
        <CardHeader
          title="Analysis scope"
          description="Every answer is computed for this scope. A follow-up keeps it unless you change it; a new conversation starts again from the last 30 days."
        >
          <Badge tone="muted">Demo data</Badge>
        </CardHeader>
        <CardBody className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm tabular-nums" data-testid="agent-scope">
            {describeScope(scope)}
          </p>
          {turns.length > 0 && (
            <button
              type="button"
              onClick={newConversation}
              disabled={running || status.kind === 'disabled'}
              data-testid="agent-new-conversation"
              className="rounded-md border border-[var(--color-line-strong)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--color-surface-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] disabled:opacity-60"
            >
              New conversation
            </button>
          )}
        </CardBody>
      </Card>

      {turns.map((turn, index) => (
        <TurnView key={index} turn={turn} index={index} />
      ))}

      {status.kind === 'running' && <Progress question={status.question} events={status.events} />}

      {status.kind === 'disabled' && (
        <Card testId="agent-live-disabled">
          <CardBody>
            <p className="text-sm font-medium">{status.message}</p>
            <p className="mt-2 text-sm text-[var(--color-ink-muted)]">
              Live questions are disabled here. You can still explore the recorded answers.
            </p>
            <p className="mt-2 text-sm">
              <Link href="/agent/replays" className="underline underline-offset-2" data-testid="agent-replays-link">
                See recorded runs instead
              </Link>
            </p>
          </CardBody>
        </Card>
      )}

      {status.kind === 'error' && (
        <ErrorBlock
          title="The analysis did not finish"
          message={status.message}
          onRetry={() => void ask(status.question)}
        />
      )}

      <Card>
        <CardBody className="flex flex-col gap-3">
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void ask(draft);
            }}
          >
            <label htmlFor="agent-question" className="text-sm font-medium">
              {turns.length === 0 ? 'Ask about the storefront' : 'Ask a follow-up'}
            </label>
            <textarea
              id="agent-question"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={2}
              maxLength={500}
              disabled={running || status.kind === 'disabled'}
              data-testid="agent-question"
              className="rounded-md border border-[var(--color-line-strong)] bg-[var(--color-surface)] px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={running || status.kind === 'disabled' || draft.trim() === ''}
                data-testid="agent-ask"
                className="rounded-md border border-[var(--color-accent)] bg-[var(--color-accent)] px-4 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] disabled:opacity-60"
              >
                {running ? 'Analysing…' : 'Ask'}
              </button>
              {examples.map((example, index) => (
                <button
                  key={example}
                  type="button"
                  disabled={running || status.kind === 'disabled'}
                  onClick={() => {
                    setDraft(example);
                    void ask(example);
                  }}
                  data-testid={`agent-example-${index}`}
                  className="rounded-md border border-[var(--color-line-strong)] px-3 py-1.5 text-sm hover:bg-[var(--color-surface-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] disabled:opacity-60"
                >
                  {example}
                </button>
              ))}
            </div>
          </form>
          <p className="text-xs text-[var(--color-ink-muted)]">
            The agent reads demo data only. You decide whether to act on its findings.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}

function Progress({ question, events }: { question: string; events: readonly AgentEvent[] }) {
  const lines = events.flatMap((event): string[] => {
    if (event.type === 'tool-start') return [`${toolLabel(event.name)}…`];
    if (event.type === 'tool-end') return [`${toolLabel(event.record.name)}: ${event.record.summary}`];
    if (event.type === 'scope') return [`Scope is now ${describeScope(event.scope)}`];
    if (event.type === 'answering') return ['Writing the answer…'];
    if (event.type === 'repairing') return ['The answer failed a check; asking for one correction…'];
    return [];
  });
  return (
    <Card testId="agent-progress">
      <CardHeader title="Analysing" description={question} />
      <CardBody>
        <ol role="status" aria-live="polite" className="flex flex-col gap-1 text-sm">
          {lines.length === 0 ? <li>Starting…</li> : lines.map((line, index) => <li key={index}>{line}</li>)}
        </ol>
      </CardBody>
    </Card>
  );
}
