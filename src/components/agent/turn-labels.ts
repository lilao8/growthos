import { scopeWindow, type ConversationScope } from '@/domain/agent/scope';
import { formatDateRange } from '@/domain/format';

const TOOL_LABELS: Record<string, string> = {
  get_channel_performance: 'Checking channel performance',
  get_funnel: 'Walking the conversion funnel',
  get_product_performance: 'Looking up product performance',
  get_audit_findings: 'Reading SEO and GEO audit findings',
  get_support_feedback: 'Counting support tickets by SKU and issue',
  set_analysis_scope: 'Updating the analysis scope',
};

export function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? `Requested "${name}"`;
}

export function describeScope(scope: ConversationScope): string {
  const window = scopeWindow(scope);
  const channel = scope.channel ?? 'All channels';
  const products = scope.products.length === 0 ? 'All products' : scope.products.join(', ');
  return `${formatDateRange(window.start, window.end)} · ${scope.range} days · UTC · ${channel} · ${products}`;
}
