import { expect, test } from '@playwright/test';
import { gotoReady } from './ready';

test('support ranking and ticket filters use the same dates and counts', async ({ page }) => {
  await gotoReady(page, '/support');
  await expect(page.getByTestId('support-count')).toHaveText('12 tickets · 2026-08-02 — 2026-08-31');
  await expect(page.getByTestId('support-ranking').getByRole('listitem').first()).toContainText('NT-TENT-RDG2');
  await page.getByLabel('Issue category').selectOption('shipping');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByTestId('support-count')).toHaveText('4 tickets · 2026-08-02 — 2026-08-31');
  await page.getByRole('link', { name: 'Unmatched SKU (1)' }).click();
  await expect(page.getByTestId('support-count')).toHaveText('1 ticket · 2026-08-02 — 2026-08-31');
  await expect(page.getByRole('row', { name: /SUP-111/ })).toBeVisible();
});

test('Agent support feedback and SKU follow-up link to the matching cases', async ({ page }) => {
  await gotoReady(page, '/agent');
  await page.getByTestId('agent-example-2').click();
  const turns = page.getByTestId('agent-turn');
  await expect(turns.first().getByTestId('agent-answer-fact').first()).toContainText('Ridgeline 2P Backpacking Tent');
  await page.getByRole('button', { name: '只看 Ridgeline 2P 呢？' }).click();
  const followUp = turns.nth(1);
  const shipping = followUp.getByTestId('agent-answer-fact').filter({ hasText: 'Shipping tickets' });
  const link = shipping.getByRole('link', { name: '3' });
  await expect(link).toHaveAttribute('href', /range=30&product=[^&]+&category=shipping$/);
  await link.click();
  await expect(page.getByTestId('support-count')).toHaveText('3 tickets · 2026-08-02 — 2026-08-31');
  await expect(page.getByRole('row', { name: /SUP-103/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /SUP-104/ })).toHaveCount(0);
});

test('the Agent links the full support total to the unfiltered ticket list', async ({ page }) => {
  await gotoReady(page, '/agent');
  await page.getByTestId('agent-question').fill('过去 30 天共有多少工单？');
  await page.getByTestId('agent-ask').click();
  const total = page.getByTestId('agent-answer-fact').filter({ hasText: 'Total support tickets' });
  const link = total.getByRole('link', { name: '12', exact: true });
  await expect(link).toHaveAttribute('href', '/support?range=30');
  await link.click();
  await expect(page.getByTestId('support-count')).toHaveText('12 tickets · 2026-08-02 — 2026-08-31');
});

test('a support SKU follow-up cannot silently become a site funnel', async ({ page }) => {
  await gotoReady(page, '/agent');
  await page.getByTestId('agent-example-2').click();
  await page.getByRole('button', { name: '只看 Ridgeline 2P 呢？' }).click();
  await expect(page.getByTestId('agent-turn')).toHaveCount(2);
  await page.getByTestId('agent-question').fill('它的漏斗呢？');
  await page.getByTestId('agent-ask').click();
  const turn = page.getByTestId('agent-turn').nth(2);
  await expect(turn.getByTestId('agent-turn-scope')).toContainText('prd_ridgeline_2p_tent');
  await expect(turn.getByTestId('agent-tool-gap')).toContainText('per session');
  await expect(turn.getByTestId('agent-finding')).toHaveCount(0);
  await expect(turn.locator('a[href^="/funnel"]')).toHaveCount(0);
});
