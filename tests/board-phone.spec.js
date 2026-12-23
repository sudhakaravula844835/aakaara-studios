// The staff board's Dashboard on a phone (375 × 812): the totals and the
// Needs attention box fold behind buttons that say what is inside, and the
// stage pills become one dropdown, so the first project is on the first
// screen. A desktop keeps everything open. On made-up projects; no Supabase
// (tests/board-fake-supabase.js answers every call).
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

function project(id, client_name, stage, extra = {}) {
  return {
    id, client_name, stage,
    quoted_price: 6000, confirmed_price: stage === 'quote_sent' ? null : 6000,
    deposit_amount: null, balance_paid: false, package_tier: 'Signature',
    expected_delivery_date: null, created_at: daysAgoIso(40),
    sub_events: [{ id: `${id}-w`, name: 'Wedding', event_date: dayKey(5), venue: 'Edison' }],
    ...extra,
  };
}

const projects = () => [
  project('a', 'Meera & Karthik', 'booked'),
  project('b', 'Pooja & Arjun', 'quote_sent'),
  project('c', 'Divya & Sameer', 'video_editing'),
];

async function open(page, width = 375, height = 812) {
  await page.setViewportSize({ width, height });
  await installFakeBoard(page, { tables: { projects: projects() } });
  await page.goto('/board/index.html');
  await expect(page.locator('#dashCards .dash-card')).toHaveCount(3);
}

test.describe('Dashboard on a phone', () => {
  test('the first project card is on the first screen', async ({ page }) => {
    await open(page);
    const top = await page.locator('#dashCards .dash-card').first().evaluate(el => el.getBoundingClientRect().top);
    expect(top).toBeLessThan(812);
  });

  test('the totals fold behind a button that says what is outstanding', async ({ page }) => {
    await open(page);
    const fold = page.getByRole('button', { name: /^Totals/ });
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect(fold).toContainText('$12,000 outstanding');
    await expect(page.locator('#financeSummary')).toBeHidden();

    await fold.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#financeSummary')).toBeVisible();
    await expect(page.locator('#financeOutstanding')).toBeVisible();
    await fold.click();
    await expect(page.locator('#financeSummary')).toBeHidden();
  });

  test('Needs attention folds behind its heading, which counts the projects in it', async ({ page }) => {
    await open(page);
    const heading = page.getByRole('heading', { level: 2, name: /Needs attention/ });
    const fold = heading.getByRole('button');
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    // Meera & Karthik and Divya & Sameer: shoots this fortnight, no deposit. The quote isn't in the box.
    await expect(fold).toContainText('2 projects');
    await expect(page.locator('#dashAttentionLists')).toBeHidden();

    await fold.click();
    await expect(page.locator('#dashAttentionLists')).toBeVisible();
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
  });

  test('the stage pills are one Stage dropdown', async ({ page }) => {
    await open(page);
    await expect(page.locator('#dashFilterPills')).toBeHidden();
    const stage = page.locator('#dashboardViewContainer').getByLabel('Stage', { exact: true });
    await stage.selectOption({ label: 'Quote sent' });
    await expect(page.locator('#dashCards .dash-card')).toHaveCount(1);
    await expect(page.locator('#dashCards')).toContainText('Pooja & Arjun');
    await expect(page.locator('#dashResultCount')).toHaveText('1 project shown.');

    // A cleared filter puts the dropdown back to All too.
    await page.locator('#dashSearch').fill('nobody');
    await page.getByRole('button', { name: 'Clear search and filter' }).click();
    await expect(stage).toHaveValue('all');
  });

  test('the page never scrolls sideways', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: /^Totals/ }).click();
    await page.getByRole('heading', { level: 2, name: /Needs attention/ }).getByRole('button').click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('Dashboard on a desktop', () => {
  test('nothing is folded and the stage pills stay', async ({ page }) => {
    await open(page, 1280, 900);
    await expect(page.getByRole('button', { name: /^Totals/ })).toHaveCount(0);
    await expect(page.locator('#financeSummary')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Needs attention' }).getByRole('button')).toHaveCount(0);
    await expect(page.locator('#dashAttentionLists')).toBeVisible();
    await expect(page.locator('#dashFilterPills')).toBeVisible();
    await expect(page.locator('#dashboardViewContainer').getByLabel('Stage', { exact: true })).toBeHidden();
  });
});
