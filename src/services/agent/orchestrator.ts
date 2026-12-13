import { z } from 'zod';
import {
  agentAnswerSchema,
  repairRequest,
  validateAnswer,
  type AnswerContext,
  type AnswerIssue,
} from '@/domain/agent/answer';
import { looksLikeActionRequest } from '@/domain/agent/intent';
import { AGENT_PRIORITY_VERSION } from '@/domain/agent/priority';
import { fallbackAnswer, renderAnswer, type RenderedAnswer } from '@/domain/agent/answer-render';
import { scopeWindow, type ConversationScope } from '@/domain/agent/scope';
import { AGENT_TOOLS, runTool, type RunToolOutcome } from '@/services/agent-tools/registry';
import { AnswerContextBuilder } from './answer-context';
import type { AgentMessage, ToolCall, ToolSpec } from './model';
import { BUDGET_NUDGE, systemPrompt } from './prompt';
import {
  applyScopeUpdate,
  SCOPE_TOOL_DESCRIPTION,
  SCOPE_TOOL_NAME,
  scopeUpdateInput,
} from './scope-tool';
import { DEFAULT_LIMITS, type AgentDeps, type AgentLimits, type AgentEvent, type AgentTurnInput, type AgentTurnResult, type ToolCallRecord } from './turn-types';
import { forModel, skippedToolResult } from './budget/result-compactor';
import { Timeout, withTimeout, withTurnDeadline } from './execution/deadline';

export { DEFAULT_LIMITS, forModel };
export type { AgentDeps, AgentLimits, AgentEvent, AgentTurnInput, AgentTurnResult, PriorTurn, ToolCallRecord } from './turn-types';

/**
 * The smallest share worth running a tool for: its status and a few figures.
 * With less room than this (or than the per-tool cap, if that is smaller) the
 * tool is not run at all.
 */
const MIN_TOOL_RESULT_CHARS = 1_500;

/** Share of the turn's input budget kept free for answering and one correction. */
const ANSWER_RESERVE_SHARE = 0.1;

/** Room taken by the short reply sent for a call that is not run. */
const SKIPPED_CALL_CHARS = 200;

const DATA_TOOL_SPECS: ToolSpec[] = AGENT_TOOLS.map((tool) => ({
  name: tool.name,
  description: tool.description,
  parameters: z.toJSONSchema(tool.input, { io: 'input' }) as Record<string, unknown>,
}));

const SCOPE_TOOL_SPEC: ToolSpec = {
  name: SCOPE_TOOL_NAME,
  description: SCOPE_TOOL_DESCRIPTION,
  parameters: z.toJSONSchema(scopeUpdateInput, { io: 'input' }) as Record<string, unknown>,
};

export const TOOL_SPECS: readonly ToolSpec[] = [...DATA_TOOL_SPECS, SCOPE_TOOL_SPEC];

/** Top-level argument names each data tool accepts, read from its own schema. */
const ACCEPTED_FIELDS = new Map(
  DATA_TOOL_SPECS.map((spec) => [
    spec.name,
    new Set(Object.keys((spec.parameters as { properties?: object }).properties ?? {})),
  ]),
);

/** Fields of the current scope a data tool accepts, filled in only when the call omits them. */
export function applyScope(name: string, input: unknown, scope: ConversationScope): unknown {
  // The registry treats a null argument as an empty object. Apply scope first.
  if (input === null) input = {};
  if (typeof input !== 'object' || Array.isArray(input)) return input;
  const accepted = ACCEPTED_FIELDS.get(name);
  if (accepted === undefined) return input;
  const filled: Record<string, unknown> = { ...(input as Record<string, unknown>) };
  if (accepted.has('range') && !('range' in filled)) filled['range'] = scope.range;
  if (accepted.has('channel') && !('channel' in filled)) filled['channel'] = scope.channel;
  const narrowsByText = typeof filled['query'] === 'string' && filled['query'].trim() !== '';
  const defaultsToAll = !('products' in filled) || (Array.isArray(filled['products']) && !filled['products'].length);
  if (accepted.has('products') && defaultsToAll && !narrowsByText && scope.products.length > 0) {
    filled['products'] = [...scope.products];
  }
  return filled;
}

/** Characters sent to the model: every message's text and tool-call arguments. */
export function messageChars(messages: readonly AgentMessage[]): number {
  let total = 0;
  for (const message of messages) {
    total += message.content?.length ?? 0;
    if (message.role === 'assistant') for (const call of message.toolCalls) total += call.name.length + call.arguments.length;
  }
  return total;
}

function citationsFor(answer: RenderedAnswer | null, context: AnswerContext): AgentTurnResult['citations'] {
  const ids = answer?.citedRefIds ?? [];
  const pick = <T>(map: ReadonlyMap<string, T>): T[] => ids.map((id) => map.get(id)).filter((value): value is T => value !== undefined);
  return { refs: pick(context.refs), comparisons: pick(context.comparisons), audits: pick(context.audits) };
}

function summarize(outcome: RunToolOutcome | { status: 'ok'; scope: ConversationScope }): string {
  if ('scope' in outcome) {
    const channel = outcome.scope.channel ?? 'all channels';
    return `Scope set to ${outcome.scope.range} days, ${channel}.`;
  }
  switch (outcome.status) {
    case 'ok':
    case 'empty':
      return `${outcome.status === 'empty' ? 'No rows' : `${outcome.findings.length} findings`}, ${outcome.meta.refs.length + outcome.meta.auditRefs.length} citable figures, ${outcome.meta.gaps.length} gaps.`;
    case 'unsupported':
      return `Not supported: ${outcome.reason}`;
    case 'invalid-input':
      return `Invalid input: ${outcome.issues.join('; ')}`;
    case 'unknown-tool':
      return `No such tool: ${outcome.name}. The agent is read-only.`;
    case 'error':
      return `Failed: ${outcome.message}`;
  }
}

function parseArguments(raw: string): { ok: true; value: unknown } | { ok: false; message: string } {
  if (raw.trim() === '') return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false, message: 'Arguments are not valid JSON.' };
  }
}

/** Models sometimes wrap JSON in a code fence; nothing else is tolerated. */
function parseAnswerJson(content: string): unknown {
  const trimmed = content.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(trimmed);
  return JSON.parse(fenced?.[1] ?? trimmed) as unknown;
}

export async function runAgentTurn(
  input: AgentTurnInput,
  deps: AgentDeps,
  onEvent: (event: AgentEvent) => void = () => {},
): Promise<AgentTurnResult> {
  const limits: AgentLimits = { ...DEFAULT_LIMITS, ...deps.limits };
  return withTurnDeadline(limits.turnTimeoutMs, deps.signal, (signal) => run(input, deps, onEvent, limits, signal));
}

async function run(input: AgentTurnInput, deps: AgentDeps, onEvent: (event: AgentEvent) => void, limits: AgentLimits, signal: AbortSignal): Promise<AgentTurnResult> {
  const catalogue = deps.state.value.products;
  const initial = applyScopeUpdate(input.scope, {}, catalogue);
  let scope = initial.status === 'ok' ? initial.scope : input.scope;
  let scopeBlocked = initial.status !== 'ok';
  let context = new AnswerContextBuilder(catalogue);
  const toolCalls: ToolCallRecord[] = [];
  const notes: string[] = [];
  let issues: AnswerIssue[] = [];
  let repaired = false;
  let toolCallsUsed = 0;
  let usage = null as AgentTurnResult['usage'];
  let budgetReached = false;
  let budgetAnnounced = false;
  const answerReserve = Math.floor(limits.maxInputChars * ANSWER_RESERVE_SHARE);
  const validationLog: string[][] = [];
  /** Set when any answer this turn claimed an action was carried out. */
  let actionClaimed = false;
  let limitAnnounced = false;

  const messages: AgentMessage[] = [{ role: 'system', content: systemPrompt(scope) }];
  for (const prior of input.history) {
    messages.push({ role: 'user', content: prior.question });
    messages.push({ role: 'assistant', content: prior.answerSummary, toolCalls: [] });
  }
  messages.push({ role: 'user', content: input.question });

  const finish = (
    result: Omit<AgentTurnResult, 'scope' | 'window' | 'toolCalls' | 'toolGaps' | 'notes' | 'model' | 'refusedActions' | 'failedChecks' | 'noActionTaken' | 'citations' | 'provenance' | 'usage' | 'validation' | 'toolNotes'>,
  ): AgentTurnResult => {
    const refusedActions = [...new Set(toolCalls.filter((call) => call.status === 'unknown-tool').map((call) => call.name))];
    // Asked to act, tried to act, or claimed to have acted: in every case
    // nothing was done, and the system says so.
    const noActionTaken = refusedActions.length > 0 || actionClaimed || looksLikeActionRequest(input.question);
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
      provenance: { ...context.provenance(), ruleVersions: [...context.provenance().ruleVersions, AGENT_PRIORITY_VERSION].sort() },
      usage,
      validation: validationLog.map((codes) => ({ issueCodes: codes })),
      failedChecks: toolCalls
        .filter((call) => call.status === 'error')
        .map((call) => ({ name: call.name, message: call.summary })),
      notes,
      model: deps.model.id,
    };
    onEvent({ type: 'done', result: done });
    return done;
  };

  const fallback = (reason: string): AgentTurnResult => {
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
  };

  onEvent({ type: 'started', scope, window: scopeWindow(scope), model: deps.model.id });

  const runCall = async (call: ToolCall, allowance: number): Promise<string> => {
    const parsed = parseArguments(call.arguments);
    if (call.name === SCOPE_TOOL_NAME) {
      const result = parsed.ok ? applyScopeUpdate(scope, parsed.value, catalogue) : { status: 'invalid-input' as const, issues: [parsed.message] };
      const wasBlocked = scopeBlocked;
      scopeBlocked = result.status !== 'ok';
      // A model can narrow the scope after an earlier call in the same batch.
      // Keep the execution log but never rank or cite the previous selection.
      if (result.status === 'ok') {
        if (wasBlocked || JSON.stringify(result.scope.products) !== JSON.stringify(scope.products)) {
          context = new AnswerContextBuilder(catalogue);
        }
        scope = result.scope;
        onEvent({ type: 'scope', scope, window: scopeWindow(scope) });
      } else {
        context = new AnswerContextBuilder(catalogue);
        context.add({ status: 'unsupported', reason: 'The scope could not be applied.', suggestion: 'Check the range, channel and unique product selection.' });
      }
      const record: ToolCallRecord = {
        id: call.id,
        name: call.name,
        input: parsed.ok ? parsed.value : call.arguments,
        status: result.status,
        summary: result.status === 'ok' ? summarize(result) : `Invalid input: ${result.issues.join('; ')}`,
      };
      toolCalls.push(record);
      onEvent({ type: 'tool-end', record });
      return forModel(result, allowance);
    }

    const effective = parsed.ok ? applyScope(call.name, parsed.value, scope) : call.arguments;
    onEvent({ type: 'tool-start', id: call.id, name: call.name, input: effective });
    let outcome: RunToolOutcome;
    if (!parsed.ok) {
      outcome = { status: 'invalid-input', issues: [parsed.message] };
    } else if (scopeBlocked && ACCEPTED_FIELDS.has(call.name)) {
      outcome = {
        status: 'unsupported',
        reason: 'The requested scope is unresolved. No data was queried.',
        suggestion: 'Correct the scope using a unique product name or SKU before querying again.',
      };
    } else {
      try {
        outcome = await withTimeout(
          runTool(call.name, effective, { traffic: deps.traffic, state: deps.state, now: deps.now }),
          limits.toolTimeoutMs,
          signal,
        );
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'failed';
        outcome = { status: 'error', message: `${call.name} ${message}` };
        notes.push(`${call.name}: ${message}.`);
      }
    }
    context.add(outcome);
    const record: ToolCallRecord = {
      id: call.id,
      name: call.name,
      input: effective,
      status: outcome.status,
      summary: summarize(outcome),
    };
    toolCalls.push(record);
    onEvent({ type: 'tool-end', record });
    return forModel(outcome, allowance);
  };

  for (let step = 0; step < limits.maxModelSteps; step += 1) {
    if (signal.aborted) return fallback('The analysis ran out of time before an answer was ready.');

    // The whole conversation is resent on every round trip, so the input is
    // bounded per turn: at the budget no new tools run and the model must
    // answer; well past it the turn stops.
    const inputChars = messageChars(messages);
    if (inputChars > limits.maxInputChars * 1.25) {
      notes.push(`The input to the model reached ${inputChars} characters, past the ${limits.maxInputChars}-character budget.`);
      return fallback('The analysis gathered more data than fits in one answer.');
    }
    if (inputChars > limits.maxInputChars - answerReserve && !budgetReached) {
      budgetReached = true;
      notes.push(`The input budget of ${limits.maxInputChars} characters was reached, so no further tools were run.`);
    }
    if (budgetReached && !budgetAnnounced) {
      budgetAnnounced = true;
      messages.push({ role: 'user', content: BUDGET_NUDGE });
    }

    let reply;
    try {
      reply = await withTimeout(
        deps.model.next({ messages, tools: TOOL_SPECS }, signal),
        Math.max(1, limits.turnTimeoutMs),
        signal,
      );
    } catch (cause) {
      const reason =
        cause instanceof Timeout
          ? 'The analysis ran out of time before an answer was ready.'
          : `The model could not be reached (${cause instanceof Error ? cause.message : 'unknown error'}).`;
      notes.push(reason);
      return fallback(reason);
    }

    if (reply.usage !== undefined) {
      usage = {
        promptTokens: (usage?.promptTokens ?? 0) + reply.usage.promptTokens,
        completionTokens: (usage?.completionTokens ?? 0) + reply.usage.completionTokens,
        requests: (usage?.requests ?? 0) + 1,
        largestPromptTokens: Math.max(usage?.largestPromptTokens ?? 0, reply.usage.promptTokens),
      };
    }

    if (reply.type === 'tool_calls') {
      messages.push({ role: 'assistant', content: null, toolCalls: reply.calls });
      for (const [index, call] of reply.calls.entries()) {
        // A cancelled or timed-out turn starts nothing new, even mid-batch.
        if (signal.aborted) {
          const message = 'Not run: the request was cancelled or ran out of time.';
          messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: skippedToolResult('cancelled', message, limits.maxToolResultChars) });
          toolCalls.push({ id: call.id, name: call.name, input: call.arguments, status: 'cancelled', summary: message });
          continue;
        }
        // Each result's share of what is left of the turn budget, after the
        // room kept for answering and for the replies to the calls after
        // it — checked before every call, so a parallel batch stops as soon
        // as the budget is spent instead of running past it.
        const callsLeft = reply.calls.length - index;
        const remaining =
          limits.maxInputChars - answerReserve - messageChars(messages) - SKIPPED_CALL_CHARS * (callsLeft - 1);
        const allowance = Math.min(limits.maxToolResultChars, Math.floor(remaining / callsLeft));
        if (!budgetReached && allowance < Math.min(MIN_TOOL_RESULT_CHARS, limits.maxToolResultChars)) {
          budgetReached = true;
          notes.push(`The input budget of ${limits.maxInputChars} characters was reached, so no further tools were run.`);
        }
        if (budgetReached) {
          const message = 'Not run: the input budget for this question has been reached.';
          messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: skippedToolResult('budget-reached', message, limits.maxToolResultChars) });
          toolCalls.push({ id: call.id, name: call.name, input: call.arguments, status: 'budget-reached', summary: message });
          continue;
        }
        if (toolCallsUsed >= limits.maxToolCalls) {
          const refused = { status: 'limit-reached', message: `The limit of ${limits.maxToolCalls} tool calls per question has been reached.` };
          messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: skippedToolResult('limit-reached', refused.message, limits.maxToolResultChars) });
          toolCalls.push({ id: call.id, name: call.name, input: call.arguments, status: 'limit-reached', summary: refused.message });
          if (!limitAnnounced) notes.push(refused.message);
          limitAnnounced = true;
          continue;
        }
        toolCallsUsed += 1;
        const content = await runCall(call, allowance);
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content });
      }
      if (limitAnnounced) {
        messages.push({ role: 'user', content: 'No more tool calls are available for this question. Answer now with what you have, and list what you could not check as gaps.' });
      }
      continue;
    }

    onEvent({ type: 'answering' });
    messages.push({ role: 'assistant', content: reply.content, toolCalls: [] });

    let answer;
    try {
      answer = agentAnswerSchema.parse(parseAnswerJson(reply.content));
    } catch (cause) {
      issues = [{ finding: null, code: 'invalid-json', message: `The answer is not valid JSON in the required shape: ${cause instanceof Error ? cause.message.slice(0, 300) : 'unparseable'}` }];
      validationLog.push(['invalid-json']);
      if (repaired) return fallback('The model did not return a usable answer.');
      repaired = true;
      onEvent({ type: 'repairing', issues });
      messages.push({ role: 'user', content: repairRequest(issues) });
      continue;
    }

    const built = context.build(scope.channel);
    issues = validateAnswer(answer, built);
    validationLog.push([...new Set(issues.map((issue) => issue.code))]);
    if (issues.some((issue) => issue.code === 'action-claim')) actionClaimed = true;
    if (issues.length === 0) {
      return finish({ status: 'answered', answer: renderAnswer(answer, built, 'model'), issues: [], message: null });
    }
    if (repaired) return fallback("The model's answer did not pass validation after one correction.");
    repaired = true;
    onEvent({ type: 'repairing', issues });
    messages.push({ role: 'user', content: repairRequest(issues) });
  }

  notes.push(`The model did not finish within ${limits.maxModelSteps} steps.`);
  return fallback('The model did not finish its answer.');
}
