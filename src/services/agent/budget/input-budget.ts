import type { AgentMessage } from '../model';
import type { AgentLimits } from '../turn-types';
import { BUDGET_NUDGE } from '../prompt';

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

/** Characters sent to the model: every message's text and tool-call arguments. */
export function messageChars(messages: readonly AgentMessage[]): number {
  let total = 0;
  for (const message of messages) {
    total += message.content?.length ?? 0;
    if (message.role === 'assistant') for (const call of message.toolCalls) total += call.name.length + call.arguments.length;
  }
  return total;
}

/** One budget per turn. Once closed to tools it stays closed, even after a repair. */
export function createInputBudget(limits: AgentLimits, notes: string[]) {
  const usable = limits.maxInputChars - Math.floor(limits.maxInputChars * ANSWER_RESERVE_SHARE);
  let reached = false;
  let announced = false;

  function close() {
    if (reached) return;
    reached = true;
    notes.push(`The input budget of ${limits.maxInputChars} characters was reached, so no further tools were run.`);
  }

  return {
    /** A soft limit asks for an answer. Past the hard limit do not send anything. */
    prepareRequest(messages: AgentMessage[]): boolean {
      const inputChars = messageChars(messages);
      if (inputChars > limits.maxInputChars * 1.25) {
        notes.push(`The input to the model reached ${inputChars} characters, past the ${limits.maxInputChars}-character budget.`);
        return false;
      }
      if (inputChars > usable) close();
      if (reached && !announced) {
        announced = true;
        messages.push({ role: 'user', content: BUDGET_NUDGE });
      }
      return true;
    },

    /** Recompute after each reply. Even skipped calls need a protocol response. */
    allowance(messages: readonly AgentMessage[], callsLeft: number): number | null {
      if (reached) return null;
      const remaining = usable - messageChars(messages) - SKIPPED_CALL_CHARS * (callsLeft - 1);
      const share = Math.min(limits.maxToolResultChars, Math.floor(remaining / callsLeft));
      if (share >= Math.min(MIN_TOOL_RESULT_CHARS, limits.maxToolResultChars)) return share;
      close();
      return null;
    },
  };
}

export type InputBudget = ReturnType<typeof createInputBudget>;
