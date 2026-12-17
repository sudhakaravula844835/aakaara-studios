// Searching and filtering the staff board's Dashboard: the search box shows
// when it has focus, an empty result says what was searched for and offers
// the way back, and the number of cards shown is read out. On made-up
// projects; no Supabase (tests/board-fake-supabase.js answers every call).
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

function project(id, client_name, stage) {
  return {
    id, client_name, stage,
    quoted_price: 6000, confirmed_price: stage === 'quote_sent' ? null : 6000,
    deposit_amount: 1500, balance_paid: false, package_tier: 'Signature',
    expected_delivery_date: null, created_at: daysAgoIso(30),
    sub_events: [{ id: `${id}-w`, name: 'Wedding', event_date: dayKey(20), venue: null }],
  };
}

async function open(page) {
  await installFakeBoard(page, { tables: { projects: [project('a', 'Meera & Karthik', 'booked'), project('q', 'Pooja & Arjun', 'quote_sent')] } });
  await page.goto('/board/index.html');
  await expect(page.locator('#dashCards .dash-card')).toHaveCount(2);
}

const pill = (page, name) => page.locator('#dashFilterPills').getByRole('button', { name, exact: true });

test.describe('Dashboard search', () => {
  test('the search box shows a focus ring', async ({ page }) => {
    await open(page);
    const wrap = page.locator('.dash-search-wrap');
    const ring = () => wrap.evaluate(el => getComputedStyle(el).outlineStyle);
    expect(await ring()).toBe('none');
    await page.locator('#dashSearch').focus();
    await expect.poll(ring).toBe('solid');
  });

  test('no match names what was searched, and Clear search brings every card back', async ({ page }) => {
    await open(page);
    await page.locator('#dashSearch').fill('nobody');
    const empty = page.locator('.dash-empty');
    await expect(empty).toContainText('No projects match “nobody”.');

    await empty.getByRole('button', { name: 'Clear search' }).click();
    await expect(page.locator('#dashCards .dash-card')).toHaveCount(2);
    await expect(page.locator('#dashSearch')).toHaveValue('');
    await expect(page.locator('#dashSearch')).toBeFocused();
  });

  test('with a stage picked too, the message names it and one button clears both', async ({ page }) => {
    await open(page);
    await pill(page, 'Confirmed').click();
    await page.locator('#dashSearch').fill('nobody');
    const empty = page.locator('.dash-empty');
    await expect(empty).toContainText('No projects in Confirmed match “nobody”.');

    await empty.getByRole('button', { name: 'Clear search and filter' }).click();
    await expect(pill(page, 'All')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#dashCards .dash-card')).toHaveCount(2);
  });

  test('a stage with no projects says so and offers every stage', async ({ page }) => {
    await open(page);
    await pill(page, 'Video Editing').click();
    const empty = page.locator('.dash-empty');
    await expect(empty).toContainText('No projects in Video Editing.');
    await empty.getByRole('button', { name: 'Show all stages' }).click();
    await expect(pill(page, 'All')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#dashCards .dash-card')).toHaveCount(2);
  });

  test('the number of cards shown is read out as the search or stage changes', async ({ page }) => {
    await open(page);
    const count = page.locator('#dashResultCount');
    await expect(count).toHaveAttribute('role', 'status');
    await page.locator('#dashSearch').fill('Meera');
    await expect(count).toHaveText('1 project shown.');
    await page.locator('#dashSearch').fill('');
    await expect(count).toHaveText('2 projects shown.');
    await pill(page, 'Video Editing').click();
    await expect(count).toHaveText('No projects shown.');
  });
});
