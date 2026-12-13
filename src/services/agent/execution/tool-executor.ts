import { scopeWindow, type ConversationScope } from '@/domain/agent/scope';
import { runTool, type RunToolOutcome } from '@/services/agent-tools/registry';
import { AnswerContextBuilder } from '../answer-context';
import { forModel, skippedToolResult } from '../budget/result-compactor';
import type { InputBudget } from '../budget/input-budget';
import type { AgentMessage, ToolCall } from '../model';
import { applyScopeUpdate, SCOPE_TOOL_NAME } from '../scope-tool';
import type { AgentDeps, AgentLimits, EmitEvent, ToolCallRecord } from '../turn-types';
import { withTimeout } from './deadline';
import { applyScope, isDataTool } from './tool-scope';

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

interface ExecutionOptions {
  deps: Pick<AgentDeps, 'traffic' | 'state' | 'now'>;
  limits: AgentLimits;
  signal: AbortSignal;
  onEvent: EmitEvent;
  notes: string[];
}

/** Scope and evidence advance together. The call log survives changes of selection. */
export function createToolExecutor(
  initialScope: ConversationScope,
  { deps, limits, signal, onEvent, notes }: ExecutionOptions,
) {
  const catalogue = deps.state.value.products;
  const initial = applyScopeUpdate(initialScope, {}, catalogue);
  let scope = initial.status === 'ok' ? initial.scope : initialScope;
  let scopeBlocked = initial.status !== 'ok';
  let context = new AnswerContextBuilder(catalogue);
  const toolCalls: ToolCallRecord[] = [];
  let toolCallsUsed = 0;
  let limitAnnounced = false;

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
    } else if (scopeBlocked && isDataTool(call.name)) {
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

  async function runBatch(calls: ToolCall[], messages: AgentMessage[], budget: Pick<InputBudget, 'allowance'>) {
    messages.push({ role: 'assistant', content: null, toolCalls: calls });
    for (const [index, call] of calls.entries()) {
      function skip(status: 'cancelled' | 'budget-reached' | 'limit-reached', summary: string) {
        const content = skippedToolResult(status, summary, limits.maxToolResultChars);
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content });
        toolCalls.push({ id: call.id, name: call.name, input: call.arguments, status, summary });
      }

      if (signal.aborted) {
        skip('cancelled', 'Not run: the request was cancelled or ran out of time.');
        continue;
      }
      const allowance = budget.allowance(messages, calls.length - index);
      if (allowance === null) {
        skip('budget-reached', 'Not run: the input budget for this question has been reached.');
        continue;
      }
      if (toolCallsUsed >= limits.maxToolCalls) {
        const message = `The limit of ${limits.maxToolCalls} tool calls per question has been reached.`;
        skip('limit-reached', message);
        if (!limitAnnounced) notes.push(message);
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
  }

  return {
    runBatch,
    evidence: (): TurnEvidence => ({ scope, context, toolCalls }),
  };
}

export interface TurnEvidence {
  scope: ConversationScope;
  context: Pick<AnswerContextBuilder, 'build' | 'toolGaps' | 'toolNotes' | 'provenance'>;
  toolCalls: ToolCallRecord[];
}
