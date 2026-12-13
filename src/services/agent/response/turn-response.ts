import { agentAnswerSchema, repairRequest, validateAnswer, type AnswerContext, type AnswerIssue } from '@/domain/agent/answer';
import { looksLikeActionRequest } from '@/domain/agent/intent';
import { AGENT_PRIORITY_VERSION } from '@/domain/agent/priority';
import { fallbackAnswer, renderAnswer, type RenderedAnswer } from '@/domain/agent/answer-render';
import { scopeWindow } from '@/domain/agent/scope';
import type { TurnEvidence } from '../execution/tool-executor';
import type { ModelUsage } from '../model';
import type { AgentTurnResult, EmitEvent } from '../turn-types';

function citationsFor(answer: RenderedAnswer | null, context: AnswerContext): AgentTurnResult['citations'] {
  const ids = answer?.citedRefIds ?? [];
  const pick = <T>(map: ReadonlyMap<string, T>): T[] => ids.map((id) => map.get(id)).filter((value): value is T => value !== undefined);
  return { refs: pick(context.refs), comparisons: pick(context.comparisons), audits: pick(context.audits) };
}

/** Models sometimes wrap JSON in a code fence; nothing else is tolerated. */
function parseAnswerJson(content: string): unknown {
  const trimmed = content.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(trimmed);
  return JSON.parse(fenced?.[1] ?? trimmed) as unknown;
}

interface ResponseOptions {
  question: string;
  model: string;
  evidence: () => TurnEvidence;
  notes: string[];
  onEvent: EmitEvent;
}

/** The same finalization path accounts for accepted answers, fallbacks and failures. */
export function createTurnResponse({ question, model, evidence, notes, onEvent }: ResponseOptions) {
  let issues: AnswerIssue[] = [];
  let usage: AgentTurnResult['usage'] = null;
  const validationLog: string[][] = [];
  let actionClaimed = false;

  function recordUsage(reported: ModelUsage) {
    usage = {
      promptTokens: (usage?.promptTokens ?? 0) + reported.promptTokens,
      completionTokens: (usage?.completionTokens ?? 0) + reported.completionTokens,
      requests: (usage?.requests ?? 0) + 1,
      largestPromptTokens: Math.max(usage?.largestPromptTokens ?? 0, reported.promptTokens),
    };
  }

  function finish(result: Pick<AgentTurnResult, 'status' | 'answer' | 'issues' | 'message'>): AgentTurnResult {
    const { scope, context, toolCalls } = evidence();
    const provenance = context.provenance();
    const refusedActions = [...new Set(toolCalls.filter((call) => call.status === 'unknown-tool').map((call) => call.name))];
    // Asked to act, tried to act, or claimed to have acted: in every case
    // nothing was done, and the system says so.
    const noActionTaken = refusedActions.length > 0 || actionClaimed || looksLikeActionRequest(question);
    const refusal = [
      {
        kind: 'text' as const,
        text:
          refusedActions.length > 0
            ? `No action was taken: ${refusedActions.join(', ')} does not exist, because this agent can only read and analyse. Any findings below come from the data it read.`
            : 'No action was taken: this agent has no tool that changes anything, so nothing was changed. Any findings below come from the data it read.',
      },
    ];
    // The system, not the model, reports what happened to a requested action
    // — tried through a tool or only claimed in prose — and that report stands
    // even when the model's answer was unusable. The read-only analysis stays.
    const answer: RenderedAnswer | null = !noActionTaken
      ? result.answer
      : result.answer === null
        ? { summary: refusal, facts: [], findings: [], separateFindings: [], rankingChannel: scope.channel, gaps: [], source: 'fallback', citedRefIds: [] }
        : { ...result.answer, summary: refusal };
    const status = noActionTaken && result.status === 'failed' ? 'fallback' : result.status;
    const done: AgentTurnResult = {
      ...result,
      status,
      answer,
      scope,
      window: scopeWindow(scope),
      toolCalls,
      toolGaps: context.toolGaps(),
      toolNotes: context.toolNotes(),
      refusedActions,
      noActionTaken,
      citations: citationsFor(answer, context.build(scope.channel)),
      provenance: { ...provenance, ruleVersions: [...provenance.ruleVersions, AGENT_PRIORITY_VERSION].sort() },
      usage,
      validation: validationLog.map((codes) => ({ issueCodes: codes })),
      failedChecks: toolCalls
        .filter((call) => call.status === 'error')
        .map((call) => ({ name: call.name, message: call.summary })),
      notes,
      model,
    };
    onEvent({ type: 'done', result: done });
    return done;
  }

  function fallback(reason: string): AgentTurnResult {
    const { scope, context } = evidence();
    const built = context.build(scope.channel);
    // Nothing at all to show — no finding, no figure, no gap — is a failure.
    if (built.findings.size === 0 && built.figuresWithoutFindings.length === 0 && context.toolGaps().length === 0) {
      return finish({ status: 'failed', answer: null, issues, message: reason });
    }
    return finish({
      status: 'fallback',
      answer: fallbackAnswer(built, `${reason} The findings below are GrowthOS's own ranking of what the tools returned.`),
      issues,
      message: reason,
    });
  }

  function submit(content: string): { repair: string } | { result: AgentTurnResult } {
    const { scope, context } = evidence();
    const built = context.build(scope.channel);
    let answer;
    try {
      answer = agentAnswerSchema.parse(parseAnswerJson(content));
    } catch (cause) {
      issues = [{ finding: null, code: 'invalid-json', message: `The answer is not valid JSON in the required shape: ${cause instanceof Error ? cause.message.slice(0, 300) : 'unparseable'}` }];
    }
    if (answer !== undefined) issues = validateAnswer(answer, built);
    validationLog.push([...new Set(issues.map((issue) => issue.code))]);
    if (issues.some((issue) => issue.code === 'action-claim')) actionClaimed = true;
    if (answer !== undefined && issues.length === 0) {
      return { result: finish({ status: 'answered', answer: renderAnswer(answer, built, 'model'), issues: [], message: null }) };
    }
    if (validationLog.length > 1) {
      return { result: fallback(answer === undefined
        ? 'The model did not return a usable answer.'
        : "The model's answer did not pass validation after one correction.") };
    }
    onEvent({ type: 'repairing', issues });
    return { repair: repairRequest(issues) };
  }

  return { recordUsage, submit, fallback };
}
