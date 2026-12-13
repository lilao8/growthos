import { expect, test } from '@playwright/test';
import { gotoReady } from './ready';

test('three tabs can audit concurrently and an already open Agent reads the latest snapshot', async ({ page, context }) => {
  await gotoReady(page, '/agent');
  const tabs = await Promise.all([context.newPage(), context.newPage(), context.newPage()]);
  const audits = [
    ['/seo', 'run-all-audits', 'run-all-message'],
    ['/geo', 'run-all-geo-audits', 'run-all-geo-message'],
    ['/amazon', 'run-all-listing-audits', 'run-all-listing-message'],
  ] as const;
  await Promise.all(tabs.map((tab, i) => gotoReady(tab, audits[i]![0])));
  await Promise.all(tabs.map(async (tab, i) => {
    const [, button, message] = audits[i]!;
    await tab.getByTestId(button).click();
    await expect(tab.getByTestId(message)).toContainText('Audited');
  }));

  const stored = await page.evaluate(() => localStorage.getItem('growthos.e2e.state'));
  if (stored === null) throw new Error('Missing saved audits');
  const full = JSON.parse(stored) as {
    pageSnapshots: unknown[]; auditResults: unknown[]; listingAudits: unknown[]; amazonListings: unknown[];
  };
  expect(full.auditResults).toHaveLength(full.pageSnapshots.length * 2);
  expect(full.listingAudits).toHaveLength(full.amazonListings.length);
  const request = page.waitForRequest('**/api/agent');
  await page.getByTestId('agent-example-0').click();
  const { state } = (await request).postDataJSON() as { state: { auditResults: unknown[] } };
  expect(Object.keys(state).sort()).toEqual(['auditResults', 'pageSnapshots', 'products', 'schemaVersion']);
  expect(state.auditResults).toEqual(full.auditResults);
  await expect(page.getByTestId('agent-turn')).toContainText('Scripted stand-in model');
});

test('a stale editor keeps its draft without replacing a newer save in another tab', async ({ page, context }) => {
  const second = await context.newPage();
  const path = '/products/prd_ridgeline_2p_tent';
  await Promise.all([gotoReady(page, path), gotoReady(second, path)]);
  await second.getByTestId('field-meta-title').fill('Unsaved title from another tab');
  await page.getByTestId('field-meta-title').fill('First saved title');
  await page.getByTestId('save-seo').click();
  await expect(page.getByTestId('save-success')).toBeVisible();
  await second.getByTestId('save-seo').click();
  await expect(second.getByTestId('save-failure')).toContainText('record changed');
  await expect(second.getByTestId('field-meta-title')).toHaveValue('Unsaved title from another tab');
  await gotoReady(page, path);
  await expect(page.getByTestId('field-meta-title')).toHaveValue('First saved title');
});

test('a concurrent audit invalidates the reset preview without clearing the audit', async ({ page, context }) => {
  await page.goto('/about-project');
  await page.getByTestId('reset-start').click();
  const other = await context.newPage();
  await gotoReady(other, '/amazon');
  await other.getByTestId('run-all-listing-audits').click();
  await expect(other.getByTestId('run-all-listing-message')).toContainText('Audited');
  await page.getByTestId('reset-confirm').click();
  await expect(page.getByTestId('reset-error')).toContainText('Saved data changed');
  await page.reload();
  await expect(page.getByTestId('reset-preview')).toContainText('Stored audit results');
});
