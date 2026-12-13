import { rankFindings } from '@/domain/agent/priority';
import type { MetricRef } from '@/domain/agent/refs';
import type { ConversationScope } from '@/domain/agent/scope';
import type { RunToolOutcome } from '@/services/agent-tools/registry';
import type { AgentFinding, AuditRef } from '@/services/agent-tools/types';
import { DEFAULT_LIMITS } from '../turn-types';

/**
 * What the model sees of a tool outcome, within a character budget.
 *
 * Full first. Over budget, the raw `data` goes and what an answer may cite is
 * kept, in tiers: the figures the kept findings cite; then each two-period
 * comparison as a pair, with both of its figures and its evidence verdict;
 * then the remaining figures in the tool's own order — which is what a lookup
 * with no finding (product figures, say) is made of. Only when even the
 * findings do not fit are the lowest-ranked findings dropped. The result says
 * what was left out, so the model never mistakes it for complete.
 */
export function forModel(
  outcome: RunToolOutcome | { status: 'ok'; scope: ConversationScope },
  maxChars: number = DEFAULT_LIMITS.maxToolResultChars,
): string {
  const full = fullForModel(outcome);
  if (full.length <= maxChars) return full;
  // An error or a refusal has no figures to keep: it is cut to the cap.
  if (!('meta' in outcome) || (outcome.status !== 'ok' && outcome.status !== 'empty')) return tooLarge(outcome.status, maxChars);

  const ranked = rankFindings(outcome.findings).ranked.map((entry) => entry.finding);
  const ordered = [...ranked, ...outcome.findings.filter((finding) => !ranked.includes(finding))];
  const comparisons = comparisonsIn(outcome.data);
  const refsById = new Map(outcome.meta.refs.map((ref) => [ref.refId, ref]));

  const build = (findings: AgentFinding[], keptComparisons: readonly CompactComparison[], extraFigures: ReadonlySet<string>): string | null => {
    const cited = new Set(findings.flatMap((finding) => finding.refIds));
    const included = new Set([...cited, ...extraFigures]);
    // Each kept comparison brings both of its figures, so the pair is whole.
    for (const comparison of keptComparisons) {
      included.add(comparison.currentRefId);
      if (comparison.previousRefId !== null) included.add(comparison.previousRefId);
    }
    const refs = outcome.meta.refs.filter((ref) => included.has(ref.refId) && refsById.has(ref.refId));
    const text = JSON.stringify({
      status: outcome.status,
      truncated: {
        reason: `This result was larger than ${maxChars} characters, so its raw data was left out.`,
        findingsShown: findings.length,
        findingsTotal: outcome.findings.length,
        figuresShown: refs.length,
        figuresTotal: outcome.meta.refs.length,
        comparisonsShown: keptComparisons.length,
        comparisonsTotal: comparisons.length,
      },
      window: outcome.meta.window,
      previousWindow: outcome.meta.previousWindow,
      findings: findings.map(findingForModel),
      refs: refs.map(refForModel),
      comparisons: keptComparisons,
      auditRefs: outcome.meta.auditRefs.filter((ref) => cited.has(ref.refId)).map(auditForModel),
      gaps: outcome.meta.gaps,
    });
    return text.length <= maxChars ? text : null;
  };

  for (let keep = ordered.length; keep >= 0; keep -= 1) {
    const findings = ordered.slice(0, keep);
    if (build(findings, [], new Set()) === null) continue;
    // Comparisons first, then plain figures, each in order, each kept if it
    // still fits and skipped if not — so one item too large never blocks the
    // smaller ones behind it.
    const kept: CompactComparison[] = [];
    for (const comparison of comparisons) {
      if (build(findings, [...kept, comparison], new Set()) !== null) kept.push(comparison);
    }
    const figures = new Set<string>();
    for (const ref of outcome.meta.refs) {
      if (build(findings, kept, new Set([...figures, ref.refId])) !== null) figures.add(ref.refId);
    }
    return build(findings, kept, figures) ?? '';
  }
  return tooLarge(outcome.status, maxChars);
}

/**
 * The reply for a result that does not fit at all — never longer than the
 * cap, so the per-tool limit holds whatever the result was.
 */
function tooLarge(status: string, maxChars: number): string {
  const candidates = [
    JSON.stringify({ status, truncated: { reason: `This result was too large to send (limit ${maxChars} characters).` } }),
    JSON.stringify({ status, truncated: true }),
    JSON.stringify({ truncated: true }),
    '{}',
  ];
  return candidates.find((text) => text.length <= maxChars) ?? '';
}

export function skippedToolResult(status: string, message: string, maxChars: number): string {
  const content = JSON.stringify({ status, message });
  return content.length <= maxChars ? content : tooLarge(status, maxChars);
}

interface CompactComparison {
  currentRefId: string;
  previousRefId: string | null;
  current: number | null;
  previous: number | null;
  direction: string;
  supportsConclusion: boolean;
}

/** Every two-period comparison in a tool's data, reduced to what an answer may cite. */
function comparisonsIn(value: unknown, into: CompactComparison[] = []): CompactComparison[] {
  if (Array.isArray(value)) {
    for (const item of value) comparisonsIn(item, into);
    return into;
  }
  if (value === null || typeof value !== 'object') return into;
  const record = value as Record<string, unknown>;
  const evidence = record['evidence'];
  if (typeof record['currentRefId'] === 'string' && evidence !== null && typeof evidence === 'object') {
    into.push({
      currentRefId: record['currentRefId'],
      previousRefId: typeof record['previousRefId'] === 'string' ? record['previousRefId'] : null,
      current: typeof record['current'] === 'number' ? record['current'] : null,
      previous: typeof record['previous'] === 'number' ? record['previous'] : null,
      direction: typeof record['direction'] === 'string' ? record['direction'] : 'unknown',
      supportsConclusion: (evidence as Record<string, unknown>)['supportsConclusion'] === true,
    });
    return into;
  }
  for (const item of Object.values(record)) comparisonsIn(item, into);
  return into;
}

function findingForModel(finding: AgentFinding) {
  return {
    id: finding.id,
    ruleId: finding.ruleId,
    title: finding.title,
    priority: finding.priority,
    strength: finding.strength,
    affectedSessions: finding.affectedSessions,
    // What affectedSessions counts, so the prose cannot read a step's sample
    // as the sessions it lost.
    sampleLabel: finding.sampleLabel,
    lostSessions: finding.lostSessions,
    observed: finding.observed,
    howToVerify: finding.howToVerify,
    refIds: finding.refIds,
    scope: finding.scope,
  };
}

function refForModel(ref: MetricRef) {
  return { refId: ref.refId, label: ref.label, value: ref.value, unit: ref.unit, channel: ref.channel, productId: ref.productId, window: ref.window };
}

function auditForModel(ref: AuditRef) {
  return { refId: ref.refId, productId: ref.productId, ruleId: ref.ruleId, status: ref.status, severity: ref.severity, evidence: ref.evidence };
}

function fullForModel(outcome: RunToolOutcome | { status: 'ok'; scope: ConversationScope }): string {
  if (outcome.status !== 'ok' && outcome.status !== 'empty') return JSON.stringify(outcome);
  if (!('meta' in outcome)) return JSON.stringify(outcome);
  return JSON.stringify({
    status: outcome.status,
    window: outcome.meta.window,
    previousWindow: outcome.meta.previousWindow,
    data: outcome.data,
    findings: outcome.findings.map(findingForModel),
    refs: outcome.meta.refs.map(refForModel),
    auditRefs: outcome.meta.auditRefs.map(auditForModel),
    gaps: outcome.meta.gaps,
    dataSources: outcome.meta.dataSources,
  });
}
