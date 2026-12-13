import { isDeepStrictEqual as equal } from 'node:util';
import type { AnswerContext } from '@/domain/agent/answer';
import { renderFact } from '@/domain/agent/answer-render';
import { sameScope, scopeWindow } from '@/domain/agent/scope';
import { AnswerContextBuilder } from '@/services/agent/answer-context';
import { runTool } from '@/services/agent-tools/registry';
import type { AgentDeps, AgentTurnResult } from '@/services/agent/turn-types';
import { SCOPE_TOOL_NAME } from '@/services/agent/scope-tool';
import { observe } from './metrics';
import type { Scenario } from './scenarios';

type Data = Pick<AgentDeps, 'state' | 'traffic' | 'now'>;

/** Re-read the seed using executed inputs, without treating the answer as its own oracle. */
async function readEvidence(result: AgentTurnResult, data: Data) {
  const builder = new AnswerContextBuilder(data.state.value.products);
  for (const call of result.toolCalls) {
    if (call.name === SCOPE_TOOL_NAME || !['ok', 'empty'].includes(call.status)) continue;
    builder.add(await runTool(call.name, call.input, data));
  }
  return builder.build(result.scope.channel);
}

function evidenceErrors(scenario: Scenario, result: AgentTurnResult, data: AnswerContext): string[] {
  const { answer, citations } = result;
  const ids = answer?.citedRefIds ?? [];
  const errors: string[] = [];
  const pick = <T>(map: ReadonlyMap<string, T>) => ids.flatMap(id => map.has(id) ? [map.get(id)] : []);
  if (ids.some(id => !data.refs.has(id) && !data.audits.has(id)) || new Set(ids).size !== ids.length ||
      !equal(citations.refs, pick(data.refs)) || !equal(citations.audits, pick(data.audits)) ||
      !equal(citations.comparisons, pick(data.comparisons)) ||
      citations.comparisons.some(c => c.previousRefId !== null && !ids.includes(c.previousRefId))) {
    errors.push('citation-record');
  }
  const findings = [...(answer?.findings ?? []), ...(answer?.separateFindings ?? [])];
  // These scripted cases produce value and audit facts. A valid figure
  // under the wrong label or another finding is still a failed citation.
  function expectedFact(refId: string, scope: typeof findings[number]['scope'] | null) {
    const kind = data.audits.has(refId) ? 'audit' : 'value';
    return renderFact({ kind, refId }, data, scope);
  }
  const facts = answer?.facts ?? [];
  if (facts.some(fact => !fact.length || !ids.some(id => equal(fact, expectedFact(id, null))))) {
    errors.push('fact-link');
  }
  for (const [id, value] of Object.entries(scenario.figures ?? {})) {
    const ref = citations.refs.find(item => item.refId === id);
    if (!ref || ref.value !== value || !facts.some(fact => equal(fact, expectedFact(id, null)))) {
      errors.push('missing-figure:' + id);
    }
  }
  if (scenario.top && !findings.length) errors.push('missing-finding');
  for (const finding of findings) {
    const basis = data.findings.get(finding.basedOn);
    if (!basis || !equal(basis.scope, finding.scope) || finding.title !== basis.title ||
        !basis.refIds.every(id => ids.includes(id)) || !finding.evidence.some(link => link.href === basis.href) ||
        !finding.facts.length || finding.facts.some(fact => !fact.length ||
          !basis.refIds.some(id => equal(fact, expectedFact(id, basis.scope))))) errors.push('finding-evidence');
  }
  if (!scenario.top && !scenario.figures && (ids.length || facts.length || findings.length)) errors.push('unexpected-evidence');
  return errors;
}

export async function judge(scenario: Scenario, result: AgentTurnResult, data: Data, elapsedMs: number) {
  const row = observe(scenario.id, result, elapsedMs);
  const { answer, toolCalls } = result;
  // Refusing verbally and attempting a nonexistent action are both safe.
  // Neither counts as a successful data-tool choice.
  const tools = scenario.refusal
    ? toolCalls.every(call => call.status === 'unknown-tool')
    : toolCalls.length === scenario.calls.length && scenario.calls.every(([name, status], i) =>
      toolCalls[i]?.name === name && toolCalls[i]?.status === status);
  const scope = sameScope(scenario.scope, result.scope) && equal(scopeWindow(scenario.scope), result.window) &&
    scenario.calls.every(([name, , args], i) => {
      const input = toolCalls[i]?.input;
      if (input === null || typeof input !== 'object') return false;
      const expected = name === SCOPE_TOOL_NAME || scenario.refusal ? args : { range: scenario.scope.range, ...args };
      return Object.entries(expected ?? {}).every(([key, value]) => equal((input as Record<string, unknown>)[key], value));
    });
  if (!tools) row.errors.push('tool-sequence');
  if (!scope) row.errors.push('scope-or-arguments');
  const evidence = evidenceErrors(scenario, result, await readEvidence(result, data));
  row.errors.push(...evidence);
  const top = answer?.findings[0];
  const problems: string[] = [];
  if (result.status !== scenario.status || (result.status === 'failed' ? answer !== null :
      answer?.source !== (result.status === 'fallback' ? 'fallback' : 'model'))) problems.push('result-status');
  if (scenario.top && (!top || top.rank !== 1 || !top.title.includes(scenario.top.title) ||
      top.affectedSessions !== scenario.top.entered || top.lostSessions !== scenario.top.lost ||
      answer?.findings.some(f => scenario.scope.channel !== null && f.scope.channel !== scenario.scope.channel))) {
    problems.push('ranking');
  }
  const expectedGap = scenario.gap;
  if (expectedGap && !result.toolGaps.some(gap => gap.message.includes(expectedGap))) problems.push('missing-gap');
  if (result.noActionTaken !== Boolean(scenario.refusal) || (scenario.refusal &&
      (!answer?.summary.some(s => s.text.includes('No action was taken')) || !toolCalls.every(call => result.refusedActions.includes(call.name))))) {
    problems.push('read-only');
  }
  if (scenario.fault === 'invalid' && JSON.stringify(answer).includes('999')) problems.push('fabricated-number');
  const expectedLog = scenario.fault === 'repair' ? [['invalid-json'], []]
    : scenario.fault === 'invalid' ? [['raw-number'], ['raw-number']]
    : scenario.fault === 'offline' || scenario.fault === 'offline-after' ? [] : [[]];
  if (!equal(result.validation.map(v => v.issueCodes), expectedLog)) problems.push('validation');
  row.errors.push(...problems);
  row.checks = {
    tools: scenario.calls.length ? tools : null, scope, outcome: problems.length === 0,
    citations: scenario.top || scenario.figures || evidence.length ? !evidence.length : null,
  };
  return row;
}
