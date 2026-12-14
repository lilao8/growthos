import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const demo = '/agent?view=demo';

test('the dashboard leads from a recorded fallback to a checked follow-up and the three shipping tickets', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/agent') calls.push(request.url());
  });
  await page.goto('/dashboard');
  await page.getByTestId('dashboard-agent-demo').click();
  const guide = page.getByTestId('agent-demo');
  await expect(guide).toContainText('Recorded demo');
  await expect(guide).toContainText('GrowthOS fallback');
  await expect(page.getByTestId('agent-question')).toHaveCount(0);
  const evidence = page.getByTestId('demo-evidence');
  await expect(evidence.getByRole('link')).toHaveCount(3);
  await expect(evidence.getByRole('link', { name: /Ridgeline 2P Backpacking Tent 5/ })).toHaveAttribute('href', '/support?range=30&product=prd_ridgeline_2p_tent');
  await page.getByTestId('demo-follow-up').press('Enter');
  await expect(guide).toContainText('Passed on the first try');
  await guide.locator('summary').click();
  await expect(guide.getByRole('listitem').filter({ hasText: 'Updating the analysis scope' })).toBeVisible();
  await expect(guide.getByText('Counting support tickets by SKU and issue')).toBeVisible();
  await expect(guide.getByRole('link', { name: 'View original conversation' })).toHaveAttribute('href', '/agent/replays/live-support-feedback');
  await page.reload();
  await evidence.getByRole('link', { name: 'Shipping 3' }).click();
  await expect(page.getByTestId('support-count')).toHaveText('3 tickets · 2026-08-02 — 2026-08-31');
  for (const id of ['SUP-101', 'SUP-102', 'SUP-103']) await expect(page.getByRole('cell', { name: id, exact: true })).toBeVisible();
  await page.goBack();
  await expect(evidence).toContainText('Shipping');
  await page.getByTestId('demo-follow-up').click();
  await expect(guide).toContainText('Tickets by product');
  expect(calls).toEqual([]);
});

test('the funnel question changes step and scope, then opens the matching conversion rate', async ({ page }) => {
  await page.goto(demo);
  await page.getByRole('link', { name: 'Conversion funnel', exact: true }).click();
  await expect(page.getByTestId('demo-evidence')).toContainText('37.09%');
  await page.getByTestId('demo-follow-up').click();
  await expect(page.getByTestId('agent-demo')).toContainText('Passed after correction');
  await page.getByRole('link', { name: 'Conversion 39.49%' }).click();
  await expect(page.getByTestId('funnel-channel')).toHaveValue('Organic Search');
  await expect(page.getByTestId('conversion-add_to_cart-checkout')).toHaveText('39.49%');
});

test('a product with zero purchasing sessions links to zero in the same channel', async ({ page }) => {
  await page.goto(demo + '&case=products');
  await page.getByRole('link', { name: 'Ridgeline 3P Backpacking Tent 0' }).click();
  await expect(page).toHaveURL(/prd_ridgeline_3p_tent\?range=30&channel=Organic\+Search$/);
  await expect(page.getByTestId('detail-purchase-sessions')).toHaveText('0');
});

test('the write request shows the refusal and the original conversation without an action control', async ({ page }) => {
  await page.goto(demo);
  await page.getByRole('link', { name: 'Read-only limits' }).click();
  const guide = page.getByTestId('agent-demo');
  await expect(guide).toContainText('No action was taken');
  await expect(guide.getByRole('button')).toHaveCount(0);
  await guide.getByRole('link', { name: 'View original conversation' }).click();
  await expect(page.getByTestId('agent-refused')).toContainText('No action was taken');
  await page.getByRole('link', { name: 'Explore guided demo' }).click();
  await expect(guide).toContainText('Tickets by product');
});

test('the recorded guide stays accessible and fits phone and tablet screens', async ({ page }) => {
  await page.goto(demo);
  await expect(page.getByTestId('demo-evidence')).toBeVisible();
  const scenarios = page.getByRole('navigation', { name: 'Recorded scenarios' });
  await expect(scenarios.locator('[aria-current="page"]')).toHaveText('Support tickets');
  for (const width of [768, 375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
});

test('if live access is turned off during the session, the composer stops and links to recordings', async ({ page }) => {
  await page.route('**/api/agent', route => route.fulfill({ status: 503, json: { error: 'live-disabled', message: 'Live analysis is disabled.' } }));
  await page.goto('/agent');
  await page.getByTestId('agent-question').fill('Which product has the most tickets?');
  await page.getByTestId('agent-ask').click();
  await expect(page.getByTestId('agent-live-disabled')).toBeVisible();
  await expect(page.getByTestId('agent-ask')).toBeDisabled();
  await expect(page.getByTestId('agent-replays-link')).toHaveAttribute('href', '/agent/replays');
});
