import type { Product } from './types';

export type CatalogueProduct = Pick<Product, 'id' | 'sku' | 'title'>;

export function productKey(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Resolve an operator's selection. Attribution of ticket records stays exact.
 * A product family or a keyword is a search, never a persistent selection. */
export function resolveProduct<T extends CatalogueProduct>(query: string, catalogue: readonly T[]): T | null {
  const key = productKey(query);
  if (!key) return null;
  const matches = [
    (product: T) => productKey(product.id) === key,
    (product: T) => productKey(product.sku) === key,
    (product: T) => productKey(product.title) === key,
    (product: T) => productKey(product.title).startsWith(key + ' '),
  ];
  for (const matchesKey of matches) {
    const found = catalogue.filter(matchesKey);
    if (found.length > 0) return found.length === 1 ? found[0]! : null;
  }
  return null;
}
