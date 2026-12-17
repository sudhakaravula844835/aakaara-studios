// Dashboard and List order: "What's next" by default, a Sort by menu, and
// Completed / Declined hidden behind a switch. Made-up projects; no Supabase
// (tests/board-fake-supabase.js answers every database call).
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

function project(id, client_name, stage, extra = {}) {
  return {
    id, client_name, stage,
    quoted_price: 6000, confirmed_price: stage === 'quote_sent' ? null : 6000, deposit_amount: 1000,
    balance_paid: false, package_tier: 'Signature', created_at: daysAgoIso(5),
    sub_events: [], ...extra,
  };
}
const ev = offset => [{ id: `e${offset}`, name: 'Wedding', event_date: dayKey(offset), venue: null }];

const projects = [
  project('quote', 'Quote Couple', 'quote_sent', { sub_events: ev(4) }),
  project('done', 'Done Couple', 'completed', { balance_paid: true, sub_events: ev(-200) }),
  project('edit-late', 'Late Edit Couple', 'video_editing', { expected_delivery_date: dayKey(-3), sub_events: ev(-60) }),
  project('booked-far', 'Far Shoot Couple', 'booked', { confirmed_price: 9000, sub_events: ev(90) }),
  project('declined', 'Declined Couple', 'declined', { sub_events: ev(30) }),
  project('booked-soon', 'Soon Shoot Couple', 'booked', { sub_events: ev(2) }),
  project('edit-due', 'Due Edit Couple', 'photo_selection', { expected_delivery_date: dayKey(12), sub_events: ev(-40) }),
];

const dashNames = page => page.locator('#dashCards .dash-card-name').allTextContents();
const listNames = page => page.locator('#listTableWrap .list-row td:first-child').allTextContents();

test.describe('Order by what\'s next', () => {
  test.beforeEach(async ({ page }) => {
    await installFakeBoard(page, { tables: { projects, activity_log: [] } });
    await page.goto('/board/index.html');
    await expect(page.locator('#dashCards .dash-card').first()).toBeVisible();
  });

  test('Dashboard: shoots, then post-production, then quotes; closed hidden', async ({ page }) => {
    expect(await dashNames(page)).toEqual([
      'Soon Shoot Couple', 'Far Shoot Couple', 'Late Edit Couple', 'Due Edit Couple', 'Quote Couple',
    ]);
    await expect(page.getByLabel('Sort by')).toHaveValue('next');
    await expect(page.locator('#dashOrderControls')).toContainText('Show completed & declined (2)');
  });

  test('the switch shows Completed and Declined at the end', async ({ page }) => {
    await page.getByLabel('Show completed & declined (2)').check();
    const names = await dashNames(page);
    expect(names).toHaveLength(7);
    expect(names.slice(-2)).toEqual(['Done Couple', 'Declined Couple']);
  });

  test('a Completed or Declined filter button shows them with the switch off', async ({ page }) => {
    await page.locator('#dashFilterPills').getByRole('button', { name: 'Declined', exact: true }).click();
    expect(await dashNames(page)).toEqual(['Declined Couple']);
  });

  test('explains an empty view caused by the switch', async ({ page }) => {
    await page.locator('#dashFilterPills').getByRole('button', { name: 'All', exact: true }).click();
    await page.locator('#dashSearch').fill('Done Couple');
    await expect(page.locator('.dash-empty')).toHaveText('No open projects here. Turn on “Show completed & declined” to see the rest.');
    await page.locator('#dashSearch').fill('nobody at all');
    await expect(page.locator('.dash-empty')).toContainText('No projects match “nobody at all”.');
  });

  test('Sort by: Event date, Stage, Balance due', async ({ page }) => {
    const sortBy = page.getByLabel('Sort by');
    await sortBy.selectOption('event');
    expect(await dashNames(page)).toEqual([
      'Late Edit Couple', 'Due Edit Couple', 'Soon Shoot Couple', 'Quote Couple', 'Far Shoot Couple',
    ]);
    await sortBy.selectOption('stage');
    expect((await dashNames(page))[0]).toBe('Quote Couple');
    await sortBy.selectOption('balance');
    // Far Shoot owes 9000 - 1000; the quote owes nothing, so it ends the list.
    expect((await dashNames(page))[0]).toBe('Far Shoot Couple');
    expect((await dashNames(page)).at(-1)).toBe('Quote Couple');
  });

  test('List: same order and switch, shared with the Dashboard', async ({ page }) => {
    await page.getByLabel('Sort by').selectOption('event');
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    await expect(page.locator('#listSort')).toHaveValue('event');
    expect(await listNames(page)).toEqual([
      'Late Edit Couple', 'Due Edit Couple', 'Soon Shoot Couple', 'Quote Couple', 'Far Shoot Couple',
    ]);

    await page.locator('#listSort').selectOption('next');
    expect((await listNames(page))[0]).toBe('Soon Shoot Couple');

    await page.locator('#listShowClosed').check();
    expect(await listNames(page)).toHaveLength(7);
    await page.locator('.view-toggle-btn[data-view="dashboard"]').click();
    await expect(page.locator('#dashShowClosed')).toBeChecked();
  });

  test('List: a column heading sorts on top of the menu until the menu changes', async ({ page }) => {
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    await page.locator('.list-table th', { hasText: 'Client Name' }).click();
    expect((await listNames(page))[0]).toBe('Due Edit Couple');
    await page.locator('#listSort').selectOption('next');
    expect((await listNames(page))[0]).toBe('Soon Shoot Couple');
    await expect(page.locator('.list-table th.list-table-th-active')).toHaveCount(0);
  });

  test('List: says why it is empty when only closed projects exist', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects: [projects[1]], activity_log: [] } });
    await page.goto('/board/index.html');
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    await expect(page.locator('.list-empty')).toHaveText('No open projects here. Turn on “Show completed & declined” to see the rest.');
  });
});
