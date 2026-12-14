import Link from 'next/link';
import type { Route } from 'next';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import type { RenderedFinding } from '@/domain/agent/answer-render';
import { formatInteger } from '@/domain/format';
import type { ToolCallRecord } from '@/services/agent/orchestrator';
import type { PublicTurnResult } from '@/services/agent/replays';
import { AnswerText } from './answer-text';
import { describeScope, toolLabel } from './turn-labels';

export interface Turn {
  question: string;
  result: PublicTurnResult;
}

/** Findings ranked apart in a channel conversation: page audits count sessions from every channel. */
function separateHeading(findings: readonly RenderedFinding[], channel: string | null): string {
  return findings.every((finding) => finding.scope.channel === null) ? 'Site-wide page audits' : `Outside the ${channel ?? 'channel'} ranking`;
}

function separateNote(findings: readonly RenderedFinding[], channel: string | null): string {
  const name = channel ?? 'channel';
  const other = findings.some((finding) => finding.scope.channel !== null) ? ' or from another channel' : '';
  return `Ranked separately from the ${name} findings above: their sessions come from all channels${other}, so they are not compared with ${name} traffic.`;
}

function FindingCard({ finding }: { finding: RenderedFinding }) {
  return (
    <Card testId="agent-finding">
      <CardHeader title={`${finding.rank}. ${finding.title}`}>
        <Badge tone={finding.effectivePriority === 'Critical' ? 'accent' : 'neutral'}>{finding.effectivePriority}</Badge>
      </CardHeader>
      <CardBody className="flex flex-col gap-2 text-sm">
        <div>
          <p className="font-medium">Observed</p>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5" data-testid="agent-facts">
            {finding.facts.map((fact, factIndex) => (
              <li key={factIndex} data-testid="agent-fact">
                <AnswerText segments={fact} />
              </li>
            ))}
          </ul>
        </div>
        <p>
          <span className="font-medium">Why first: </span>
          <AnswerText segments={finding.whyPriority} />
        </p>
        <p>
          <span className="font-medium">How to verify: </span>
          <AnswerText segments={finding.howToVerify} />
        </p>
        <p className="text-xs text-[var(--color-ink-muted)]" data-testid="agent-rule-guidance">
          Rule guidance: {finding.ruleGuidance}
        </p>
        <p className="text-xs text-[var(--color-ink-muted)]" data-testid="agent-finding-sample">
          Scope: {finding.scope.channel ?? 'All channels'}
          {finding.scope.productId === null ? '' : ` · product ${finding.scope.productId}`} · Evidence {finding.strength}
          {finding.affectedSessions === null
            ? ''
            : finding.affectedSessions === 0
              ? ' · no sessions in this window, so the current impact is limited'
              : ` · ${formatInteger(finding.affectedSessions)} ${finding.sampleLabel}`}
          {finding.lostSessions === null ? '' : ` · ${formatInteger(finding.lostSessions)} lost at this step`}
          {finding.downgraded ? ' · moved down one level because the sample is limited' : ''}
        </p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Evidence links">
          {finding.evidence.map((link) => (
            <li key={link.href}>
              <Link href={link.href as Route} className="underline underline-offset-2" data-testid="agent-evidence-link">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

export function TurnView({ turn, index }: { turn: Turn; index: number }) {
  const { result } = turn;
  const scripted = result.model.startsWith('scripted:');
  return (
    <section aria-labelledby={`turn-${index}`} className="flex flex-col gap-4" data-testid="agent-turn">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`turn-${index}`} className="text-base font-semibold">
          {turn.question}
        </h2>
        <p className="text-xs text-[var(--color-ink-muted)]" data-testid="agent-turn-scope">
          {describeScope(result.scope)} · {scripted ? 'Scripted stand-in model' : result.model}
        </p>
      </div>

      {result.status === 'failed' || result.answer === null ? (
        <Card testId="agent-failed">
          <CardBody>
            <p className="text-sm">{result.message ?? 'No answer could be produced.'}</p>
          </CardBody>
        </Card>
      ) : (
        <>
          {result.status === 'fallback' && (
            <p role="status" className="rounded-md border border-[var(--color-line-strong)] bg-[var(--color-surface-muted)] px-4 py-3 text-sm" data-testid="agent-fallback">
              {result.message} GrowthOS ranked the tool findings below directly.
            </p>
          )}
          {result.noActionTaken && (
            <p role="status" className="rounded-md border border-[var(--color-line-strong)] bg-[var(--color-surface-muted)] px-4 py-3 text-sm font-medium" data-testid="agent-refused">
              No action was taken.{' '}
              {result.refusedActions.length > 0
                ? `${result.refusedActions.join(', ')} is not available: this agent can only read and analyse.`
                : 'This agent has no tool that changes anything, so nothing was changed.'}
            </p>
          )}
          {result.failedChecks.length > 0 && (
            <Card testId="agent-failed-checks">
              <CardHeader title="Could not check" description="These lookups failed. A failure is not the same as no data; retry to fill them in." />
              <CardBody>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
                  {result.failedChecks.map((check, checkIndex) => (
                    <li key={checkIndex}>
                      {toolLabel(check.name)}: {check.message}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}
          <p className="text-sm" data-testid="agent-summary">
            <AnswerText segments={result.answer.summary} />
          </p>
          {result.toolNotes.length > 0 && (
            <ul className="text-xs text-[var(--color-ink-muted)]" aria-label="How the lookup was matched" data-testid="agent-tool-notes">
              {result.toolNotes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          {result.answer.facts.length > 0 && (
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm" aria-label="Figures found" data-testid="agent-answer-facts">
              {result.answer.facts.map((fact, factIndex) => (
                <li key={factIndex} data-testid="agent-answer-fact">
                  <AnswerText segments={fact} />
                </li>
              ))}
            </ul>
          )}
          {result.answer.findings.length > 0 && (
            <ol className="flex flex-col gap-3" aria-label={result.answer.rankingChannel === null ? 'Ranked findings' : `Ranked ${result.answer.rankingChannel} findings`}>
              {result.answer.findings.map((finding) => (
                <li key={finding.basedOn}>
                  <FindingCard finding={finding} />
                </li>
              ))}
            </ol>
          )}
          {result.answer.separateFindings.length > 0 && (
            <section aria-labelledby={`turn-${index}-separate`} className="flex flex-col gap-3" data-testid="agent-separate-findings">
              <div>
                <h3 id={`turn-${index}-separate`} className="text-sm font-semibold">
                  {separateHeading(result.answer.separateFindings, result.answer.rankingChannel)}
                </h3>
                <p className="text-xs text-[var(--color-ink-muted)]">{separateNote(result.answer.separateFindings, result.answer.rankingChannel)}</p>
              </div>
              <ol className="flex flex-col gap-3">
                {result.answer.separateFindings.map((finding) => (
                  <li key={finding.basedOn}>
                    <FindingCard finding={finding} />
                  </li>
                ))}
              </ol>
            </section>
          )}
          {(result.answer.gaps.length > 0 || result.toolGaps.length > 0) && (
            <Card testId="agent-gaps">
              <CardHeader title="What is missing" description="Data the tools could not supply, or samples too small to conclude from." />
              <CardBody>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
                  {result.answer.gaps.map((gap, gapIndex) => (
                    <li key={`model-${gapIndex}`}>
                      <AnswerText segments={gap} />
                    </li>
                  ))}
                  {result.toolGaps.map((gap) => (
                    <li key={gap.message} data-testid="agent-tool-gap">
                      {gap.message}
                      {gap.links.map((link) => (
                        <span key={link.href}>
                          {' '}
                          <Link href={link.href as Route} className="text-xs underline underline-offset-2">
                            {link.label}
                          </Link>
                        </span>
                      ))}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}
        </>
      )}

      {result.notes.length > 0 && (
        <ul className="text-xs text-[var(--color-ink-muted)]" data-testid="agent-notes">
          {result.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      <details className="rounded-md border border-[var(--color-line)] px-4 py-2 text-sm" data-testid="agent-tool-log">
        <summary className="cursor-pointer font-medium">Tool calls ({result.toolCalls.length})</summary>
        <ol className="mt-2 flex flex-col gap-2">
          {result.toolCalls.map((call: ToolCallRecord) => (
            <li key={call.id} data-testid="agent-tool-call" data-tool={call.name} data-status={call.status}>
              <p>
                <span className="font-mono text-xs">{call.name}</span> · {call.status} · {call.summary}
              </p>
              <pre className="mt-1 overflow-x-auto rounded bg-[var(--color-surface-muted)] p-2 text-xs">{JSON.stringify(call.input)}</pre>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
