import { scopeWindow } from '@/domain/agent/scope';
import { createInputBudget } from './budget/input-budget';
import { Timeout, withTimeout, withTurnDeadline } from './execution/deadline';
import { createToolExecutor } from './execution/tool-executor';
import { TOOL_SPECS } from './execution/tool-scope';
import type { AgentMessage } from './model';
import { systemPrompt } from './prompt';
import { createTurnResponse } from './response/turn-response';
import { DEFAULT_LIMITS, type AgentDeps, type AgentTurnInput, type AgentTurnResult, type EmitEvent } from './turn-types';

// Preserve the original entry point for API, client, replay and test consumers.
export { DEFAULT_LIMITS, TOOL_SPECS };
export { applyScope } from './execution/tool-scope';
export { messageChars } from './budget/input-budget';
export { forModel } from './budget/result-compactor';
export type { AgentDeps, AgentLimits, AgentEvent, AgentTurnInput, AgentTurnResult, PriorTurn, ToolCallRecord } from './turn-types';

/**
 * One turn of the analysis agent.
 *
 * The loop: the model picks tools, GrowthOS validates and runs them, the model
 * answers, GrowthOS validates the answer. Limits are enforced here, not asked
 * of the model. Nothing in this module writes: tools receive the visitor's
 * state as a value and the traffic repository only loads.
 */
export async function runAgentTurn(
  input: AgentTurnInput,
  deps: AgentDeps,
  onEvent: EmitEvent = () => {},
): Promise<AgentTurnResult> {
  const limits = { ...DEFAULT_LIMITS, ...deps.limits };
  return withTurnDeadline(limits.turnTimeoutMs, deps.signal, async (signal) => {
    const notes: string[] = [];
    const budget = createInputBudget(limits, notes);
    const tools = createToolExecutor(input.scope, { deps, limits, signal, onEvent, notes });
    const response = createTurnResponse({
      question: input.question, model: deps.model.id, evidence: tools.evidence, notes, onEvent,
    });
    const { scope } = tools.evidence();
    const messages: AgentMessage[] = [{ role: 'system', content: systemPrompt(scope) }];
    for (const prior of input.history) {
      messages.push({ role: 'user', content: prior.question });
      messages.push({ role: 'assistant', content: prior.answerSummary, toolCalls: [] });
    }
    messages.push({ role: 'user', content: input.question });
    onEvent({ type: 'started', scope, window: scopeWindow(scope), model: deps.model.id });

    for (let step = 0; step < limits.maxModelSteps; step += 1) {
      if (signal.aborted) return response.fallback('The analysis ran out of time before an answer was ready.');
      if (!budget.prepareRequest(messages)) {
        return response.fallback('The analysis gathered more data than fits in one answer.');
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
        return response.fallback(reason);
      }
      if (reply.usage !== undefined) response.recordUsage(reply.usage);
      if (reply.type === 'tool_calls') {
        await tools.runBatch(reply.calls, messages, budget);
        continue;
      }

      onEvent({ type: 'answering' });
      messages.push({ role: 'assistant', content: reply.content, toolCalls: [] });
      const outcome = response.submit(reply.content);
      if ('result' in outcome) return outcome.result;
      messages.push({ role: 'user', content: outcome.repair });
    }

    notes.push(`The model did not finish within ${limits.maxModelSteps} steps.`);
    return response.fallback('The model did not finish its answer.');
  });
}
