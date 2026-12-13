import { assertUnchanged, changeState } from './state-change';
import { DEMO_WINDOW, type DateWindow } from '@/domain/demo-window';
import {
  computeProductMetrics,
  emptyProductMetrics,
  type ProductMetrics,
} from '@/domain/product-metrics';
import {
  EMPTY_QUERY,
  filterProducts,
  isQueryActive,
  sortProducts,
  type ProductQuery,
} from '@/domain/product-filters';
import {
  applySeoEdit,
  syncSnapshotWithSeoEdit,
  validateSeoEdit,
  type FieldErrors,
} from '@/domain/product-seo';
import type { AuditResult, Channel, PageSnapshot, Product } from '@/domain/types';
import {
  ordersForChannel,
  sessionsForChannel,
} from '@/domain/analytics/session-filters';
import { readAudit } from '@/domain/audit-lookup';
import type { DemoState, DemoStateRepository } from '@/repositories/types';
import type { TrafficRepository } from '@/repositories/traffic-repository';

/**
 * Product service: composes the editable catalogue (state repository) with the
 * read-only traffic facts (traffic repository), applies the pure query and
 * validation rules, and classifies the outcome for the UI.
 */

export interface ProductServiceDeps {
  state: DemoStateRepository;
  traffic: TrafficRepository;
  window?: DateWindow;
  /**
   * null or absent = every channel. Narrows the sessions and orders the
   * metrics are computed from; the formula is unchanged.
   */
  channel?: Channel | null;
}

/**
 * A catalogue row. A score is null until an audit has actually been run for
 * that page — "Not audited" is the honest display, and inventing a number
 * would be worse.
 */
export interface ProductRow {
  product: Product;
  metrics: ProductMetrics;
  seoScore: number | null;
  geoScore: number | null;
  /** Set when the page has been audited but the content has changed since. */
  seoStale: boolean;
  geoStale: boolean;
  seoAudit: AuditResult | null;
  geoAudit: AuditResult | null;
}

export type ProductListState =
  | {
      status: 'ready';
      rows: ProductRow[];
      totalCount: number;
      queryActive: boolean;
    }
  | {
      status: 'empty';
      rows: [];
      totalCount: number;
      queryActive: boolean;
    }
  | { status: 'error'; message: string };

export type ProductDetailState =
  | {
      status: 'ready';
      row: ProductRow;
      snapshot: PageSnapshot | null;
    }
  | { status: 'not-found' }
  | { status: 'error'; message: string };

export type SaveSeoResult =
  | { status: 'saved'; product: Product }
  | { status: 'invalid'; errors: FieldErrors }
  | { status: 'error'; message: string };

type Catalogue = Pick<DemoState, 'products' | 'pageSnapshots' | 'auditResults'>;
type ProductReadDeps = Omit<ProductServiceDeps, 'state'> & {
  state: { load(): Promise<{ state: Catalogue }> };
};

interface LoadedData {
  state: Catalogue;
  metrics: Map<string, ProductMetrics>;
}

function messageFrom(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

async function loadData(deps: ProductReadDeps): Promise<LoadedData> {
  const window = deps.window ?? DEMO_WINDOW;
  const channel = deps.channel ?? null;
  const [stateResult, traffic] = await Promise.all([
    deps.state.load(),
    deps.traffic.load(),
  ]);

  return {
    state: stateResult.state,
    metrics: computeProductMetrics(
      sessionsForChannel(traffic.sessions, channel),
      ordersForChannel(traffic.orders, channel),
      traffic.orderItems,
      window,
    ),
  };
}

function toRow(product: Product, data: LoadedData): ProductRow {
  const snapshot = data.state.pageSnapshots.find(
    (candidate) => candidate.productId === product.id,
  );
  const seoAudit =
    snapshot === undefined
      ? null
      : readAudit(
          data.state.auditResults,
          snapshot,
          product.primaryKeyword,
          'seo',
        );
  // GEO never reads the keyword, so an empty one is passed deliberately.
  const geoAudit =
    snapshot === undefined
      ? null
      : readAudit(data.state.auditResults, snapshot, '', 'geo');

  return {
    product,
    metrics: data.metrics.get(product.id) ?? emptyProductMetrics(product.id),
    // A score exists only where an audit has been run against this page.
    seoScore: seoAudit?.score ?? null,
    geoScore: geoAudit?.score ?? null,
    seoStale: seoAudit?.stale ?? false,
    geoStale: geoAudit?.stale ?? false,
    seoAudit,
    geoAudit,
  };
}

export async function loadProductList(
  deps: ProductReadDeps,
  query: ProductQuery = EMPTY_QUERY,
): Promise<ProductListState> {
  let data: LoadedData;
  try {
    data = await loadData(deps);
  } catch (cause) {
    return {
      status: 'error',
      message: messageFrom(cause, 'Could not load the product catalogue.'),
    };
  }

  const queryActive = isQueryActive(query);
  const totalCount = data.state.products.length;
  const matched = sortProducts(filterProducts(data.state.products, query));

  if (matched.length === 0) {
    return { status: 'empty', rows: [], totalCount, queryActive };
  }

  return {
    status: 'ready',
    rows: matched.map((product) => toRow(product, data)),
    totalCount,
    queryActive,
  };
}

export async function loadProductDetail(
  deps: ProductServiceDeps,
  productId: string,
): Promise<ProductDetailState> {
  let data: LoadedData;
  try {
    data = await loadData(deps);
  } catch (cause) {
    return {
      status: 'error',
      message: messageFrom(cause, 'Could not load this product.'),
    };
  }

  const product = data.state.products.find(
    (candidate) => candidate.id === productId || candidate.slug === productId,
  );
  if (product === undefined) return { status: 'not-found' };

  return {
    status: 'ready',
    row: toRow(product, data),
    snapshot:
      data.state.pageSnapshots.find(
        (snapshot) => snapshot.productId === product.id,
      ) ?? null,
  };
}

/**
 * Validates first, then writes. An invalid edit never reaches storage, and a
 * storage failure leaves the persisted catalogue untouched — in both cases the
 * caller keeps the user's typed input so nothing has to be retyped.
 */
export async function saveProductSeo(
  deps: ProductServiceDeps,
  productId: string,
  input: unknown,
  original?: Product,
): Promise<SaveSeoResult> {
  const validation = validateSeoEdit(input);
  if (!validation.ok) {
    return { status: 'invalid', errors: validation.errors };
  }

  return changeState<SaveSeoResult>(deps.state, 'Could not save your changes.', (current) => {
    const existing = current.products.find((product) => product.id === productId);
    if (existing === undefined) {
      return { result: { status: 'error', message: 'That product no longer exists.' } };
    }

    assertUnchanged(original, existing);
    const updated = applySeoEdit(existing, validation.value);
    const changes = {
      products: current.products.map((product) =>
        product.id === productId ? updated : product,
      ),
      // Keeping the snapshot in step is what makes a later audit grade the
      // metadata the store actually uses.
      pageSnapshots: current.pageSnapshots.map((snapshot) =>
        snapshot.productId === productId
          ? syncSnapshotWithSeoEdit(snapshot, validation.value)
          : snapshot,
      ),
    };

    return {
      changes,
      result: { status: 'saved', product: updated },
    };
  });
}
