import { z } from 'zod';
import { DEMO_RANGE_DAYS, DEMO_WINDOW, type DemoRangeDays } from '@/domain/demo-window';
import { CHANNELS } from '@/domain/types';

const DEFAULT_RANGE: DemoRangeDays = 30;

export const rangeSchema = z
  .literal(DEMO_RANGE_DAYS)
  .default(DEFAULT_RANGE)
  .describe('Reporting window in days, ending on the demo end date. Default 30.');

export const channelSchema = z
  .enum(CHANNELS)
  .nullable()
  .default(null)
  .describe('Restrict to one attributed channel. null = all channels.');

// Product arguments are accepted here so that inherited selections reach
// the tool and are explicitly declined before any site data is loaded.
export const unsupportedProductFilters = {
  products: z.array(z.string().trim().min(1).max(80)).max(20).optional()
    .describe('Product-level reporting is unavailable. Use get_product_performance.'),
  productId: z.string().min(1).max(80).optional()
    .describe('Not supported. Use get_product_performance for individual products.'),
};

export const TRAFFIC_SOURCE = `fixture:traffic (NorthTrail demo data, ${DEMO_WINDOW.start}..${DEMO_WINDOW.end}, UTC)`;

export function messageFrom(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** Scopes a recommendation id so one rule on two scopes stays two findings. */
export function scopedId(
  recommendationId: string,
  scope: { start: string; end: string; channel: string | null },
): string {
  return `${recommendationId}@${scope.channel ?? 'all'}:${scope.start}..${scope.end}`;
}
