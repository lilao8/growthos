import type { AnswerIssue, CitableAudit, CitableComparison, CitableRef } from '@/domain/agent/answer';
import type { RenderedAnswer } from '@/domain/agent/answer-render';
import type { ConversationScope } from '@/domain/agent/scope';
import type { DateWindow } from '@/domain/demo-window';
import type { ProvidedState } from '@/services/agent-tools/types';
import type { TrafficRepository } from '@/repositories/traffic-repository';
import type { ToolGap } from './answer-context';
import type { ModelClient } from './model';

export interface AgentLimits {
  maxToolCalls: number;
  toolTimeoutMs: number;
  turnTimeoutMs: number;
  /** Model round trips, including the one repair. Bounds a model that never answers. */
  maxModelSteps: number;
  /** Characters of one tool result sent to the model, after compaction. */
  maxToolResultChars: number;
  /** Characters of all messages sent to the model in one turn. */
  maxInputChars: number;
}

export const DEFAULT_LIMITS: AgentLimits = {
  maxToolCalls: 8,
  toolTimeoutMs: 5_000,
  turnTimeoutMs: 60_000,
  maxModelSteps: 12,
  maxToolResultChars: 24_000,
  maxInputChars: 160_000,
};

export interface PriorTurn {
  question: string;
  /** Plain-text summary of the previous answer, for context only. */
  answerSummary: string;
}

export interface AgentTurnInput {
  question: string;
  history: readonly PriorTurn[];
  scope: ConversationScope;
}

export interface AgentDeps {
  model: ModelClient;
  traffic: TrafficRepository;
  state: ProvidedState;
  now: () => string;
  limits?: Partial<AgentLimits>;
  signal?: AbortSignal;
}

export interface ToolCallRecord {
  id: string;
  name: string;
  /** Arguments as executed, after the current scope filled any omitted fields. */
  input: unknown;
  status: string;
  summary: string;
}

export type AgentEvent =
  | { type: 'started'; scope: ConversationScope; window: DateWindow; model: string }
  | { type: 'scope'; scope: ConversationScope; window: DateWindow }
  | { type: 'tool-start'; id: string; name: string; input: unknown }
  | { type: 'tool-end'; record: ToolCallRecord }
  | { type: 'answering' }
  | { type: 'repairing'; issues: AnswerIssue[] }
  | { type: 'done'; result: AgentTurnResult };

export interface AgentTurnResult {
  /** answered: the model's answer passed; fallback: GrowthOS built it; failed: nothing usable. */
  status: 'answered' | 'fallback' | 'failed';
  answer: RenderedAnswer | null;
  scope: ConversationScope;
  window: DateWindow;
  toolCalls: ToolCallRecord[];
  /** Gaps reported by the tools, in GrowthOS's own words, with links to the figures behind them. */
  toolGaps: ToolGap[];
  /** How lookups were resolved, e.g. a partial name match and how many products it hit. */
  toolNotes: string[];
  /** Actions the model tried that do not exist. */
  refusedActions: string[];
  /**
   * True when nothing may be read as having been done: the model tried an
   * action, or claimed one in its answer. GrowthOS then writes the summary,
   * so an answer can never say a change was made.
   */
  noActionTaken: boolean;
  /** Tool calls that failed, so a failure is never read as an empty result. */
  failedChecks: Array<{ name: string; message: string }>;
  /**
   * The raw figures, comparisons and audit verdicts the answer shows or rests
   * on, frozen with the result so a replay can be checked without the tools.
   */
  citations: {
    refs: CitableRef[];
    comparisons: CitableComparison[];
    audits: CitableAudit[];
  };
  /** Where the figures came from and which rule versions judged them. */
  provenance: { dataSources: string[]; ruleVersions: string[] };
  /**
   * Every answer the model submitted this turn and what validation found in
   * each, in order. One entry with no codes is a first-time pass; more
   * entries mean the answer was repaired (or, if it still failed, replaced).
   */
  validation: Array<{ issueCodes: string[] }>;
  /**
   * Tokens the model reported for this turn, when it reports them: totals,
   * `requests` = the number of model responses that reported usage (an HTTP
   * retry inside the adapter is not counted separately), and the largest
   * single prompt — the one that meets a per-request limit first.
   */
  usage: { promptTokens: number; completionTokens: number; requests: number; largestPromptTokens: number } | null;
  /** Issues from the last validation, when the answer had to be repaired or replaced. */
  issues: AnswerIssue[];
  /** Limits hit, timeouts and similar, for the operator. */
  notes: string[];
  model: string;
  message: string | null;
}

export type EmitEvent = (event: AgentEvent) => void;
