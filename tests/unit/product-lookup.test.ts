import { expect, it } from 'vitest';
import { resolveProduct } from '@/domain/product-lookup';

const tent = { id: 'tent', sku: 'NT-TENT', title: 'Ridgeline 2P Backpacking Tent' };
const large = { id: 'large', sku: 'NT-LARGE', title: 'Ridgeline 3P Backpacking Tent' };
const catalogue = [tent, large];

it('normalizes case, whitespace and compatibility forms for each lookup key', () => {
  for (const key of [' TENT ', 'nt-ＴＥＮＴ', ' RIDGELINE    2p  Backpacking  TENT ', 'Ｒidgeline   2P']) {
    expect(resolveProduct(key, catalogue)).toBe(tent);
  }
});

it('requires a complete word and a unique product for prefix selection', () => {
  for (const key of ['', '  ', 'Ridgeline', 'Ridgeline 2', 'Backpacking Tent', 'NT-', 'Unknown']) {
    expect(resolveProduct(key, catalogue)).toBeNull();
  }
  expect(resolveProduct('Ridgeline 2P', [tent, { ...large, title: 'Ridgeline 2P Footprint' }])).toBeNull();
});

it('prioritizes IDs, then SKUs, then exact titles over prefix matches', () => {
  const collision = { id: 'other', sku: tent.id, title: tent.sku };
  expect(resolveProduct(tent.id, [collision, tent])).toBe(tent);
  expect(resolveProduct(tent.sku, [collision, tent])).toBe(tent);
  const short = { ...large, title: 'Ridgeline 2P' };
  expect(resolveProduct(short.title, [tent, short])).toBe(short);
  expect(resolveProduct(tent.title, [tent, { ...large, title: tent.title }])).toBeNull();
});

it('does not merge distinct names when uppercasing would expand a letter', () => {
  const first = { ...tent, title: 'Maße' };
  const second = { ...large, title: 'Masse' };
  expect(resolveProduct('MASSE', [first, second])).toBe(second);
});

it('does not treat a blank query as a selection even with a missing SKU', () => {
  expect(resolveProduct('  ', [{ ...tent, sku: '' }])).toBeNull();
});
