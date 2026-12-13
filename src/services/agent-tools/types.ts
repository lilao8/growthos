import type { z } from 'zod';
import type { AuditOrigin } from '@/domain/audit-preview';
import type { DateWindow } from '@/domain/demo-window';
import type { ComparisonEvidence, EvidenceStrength } from '@/domain/agent/priority';
import type { MetricComparison } from '@/domain/agent/comparison';
import type { MetricRef } from '@/domain/agent/refs';
import type {
  AuditKind,
  Channel,
  CheckStatus,
  Priority,
  RecommendationSource,
  Severity,
} from '@/domain/types';
import type { AgentStateSnapshot } from '@/services/agent-tools/local-state';
import type { TrafficRepository } from '@/repositories/traffic-repository';

/**
 * Agent tool contract.
 *
 * Every tool is read-only, and the type says so: `readOnly: true` is a literal,
 * and the context a tool receives has no repository with a `save`. The traffic
 * repository only loads; the catalogue arrives as a plain value. A tool that
 * wanted to write would have nothing to write with.
 */

/**
 * Where the catalogue, page snapshots and audits came from. Live runs pass the
 * visitor's own browser state; tests may pass the seed. The label travels into
 * every result so a reader can tell which one an answer was computed from.
 */
export type StateSource = 'browser-local' | 'seed';

export interface ProvidedState {
  source: StateSource;
  value: AgentStateSnapshot;
}

export interface ToolContext {
  traffic: TrafficRepository;
  /** null when the caller supplied none; tools that need it say so. */
  state: ProvidedState | null;
  /** Injected so on-request audits are timestamped deterministically. */
  now: () => string;
}

export interface Gap {
  code:
    | 'no-prior-window'
    | 'previous-window-unavailable'
    | 'below-minimum-sessions'
    | 'zero-sessions'
    | 'product-not-found'
    | 'no-support-tickets'
    | 'support-ranking-limited'
    | 'no-state'
    | 'not-audited';
  message: string;
  /** Raw figures behind the gap, still citable even though nothing is concluded. */
  refIds?: string[];
}

export interface AuditRef {
  refId: string;
  kind: AuditKind;
  pageId: string;
  productId: string | null;
  ruleId: string;
  status: CheckStatus;
  severity: Severity;
  points: number | null;
  evidence: string | null;
  ruleVersion: string;
  /** 'stored' = the visitor's own audit; otherwise computed for this answer only. */
  origin: AuditOrigin;
  inputFingerprint: string;
  href: string;
}

export type { AuditOrigin };

export interface AgentFinding {
  /** Scoped so the same rule on two scopes is two findings. */
  id: string;
  source: RecommendationSource;
  ruleId: string;
  title: string;
  /** From the existing recommendation engine; never re-scored here. */
  priority: Priority;
  strength: EvidenceStrength;
  affectedSessions: number | null;
  /**
   * What `affectedSessions` counts, in words: for a funnel step it is the
   * sessions that entered the step (the sample the rate rests on), not the
   * sessions lost. Ranking uses it as the sample size.
   */
  sampleLabel: string;
  /** Sessions actually lost at a funnel step; null where that does not apply. */
  lostSessions: number | null;
  /** What was observed, from the rule engine's own wording. */
  observed: string;
  /** How an operator could check it. Hypotheses, not diagnoses. */
  howToVerify: string;
  ruleVersion: string;
  /** Refs (metric or audit) this finding rests on. */
  refIds: string[];
  href: string;
  /**
   * What the finding is actually about, set by the tool that raised it. The
   * answer cannot restate it: a card's title, scope and evidence all come
   * from here, in a model answer and in a fallback alike.
   */
  scope: { channel: Channel | null; productId: string | null };
}

/**
 * A two-period comparison that cites both of its sides, so a claim like
 * "fell from X to Y" can be checked against two refs, each with its own link.
 */
export interface ComparedMetric extends MetricComparison {
  currentRefId: string;
  /** null when there is no previous figure to cite. */
  previousRefId: string | null;
  /**
   * Whether both periods have enough sample for the change to be stated as a
   * rise or fall. The raw figures are kept either way; an answer may only call
   * it a change when `evidence.supportsConclusion` is true.
   */
  evidence: ComparisonEvidence;
}

export interface ToolMeta {
  window: DateWindow;
  previousWindow: DateWindow | null;
  /** Describes each data source read, e.g. "fixture:traffic". */
  dataSources: string[];
  refs: MetricRef[];
  auditRefs: AuditRef[];
  gaps: Gap[];
  /** How a lookup was resolved (e.g. a partial name match and how many it hit). Not a gap. */
  notes?: string[];
}

export type ToolOutcome<Data> =
  | { status: 'ok'; data: Data; meta: ToolMeta; findings: AgentFinding[] }
  | { status: 'empty'; data: Data; meta: ToolMeta; findings: [] }
  | { status: 'unsupported'; reason: string; suggestion: string }
  | { status: 'invalid-input'; issues: string[] }
  | { status: 'error'; message: string };

export interface AgentTool<Input, Data> {
  name: string;
  description: string;
  readOnly: true;
  input: z.ZodType<Input>;
  execute(input: Input, context: ToolContext): Promise<ToolOutcome<Data>>;
}
