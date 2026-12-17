// Delivery due dates on Dashboard cards, Kanban cards and List rows, on
// made-up projects. No Supabase: tests/board-fake-supabase.js answers every
// database call.
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

function project(id, client_name, stage, expected_delivery_date) {
  return {
    id, client_name, stage, expected_delivery_date,
    quoted_price: 6000, confirmed_price: stage === 'quote_sent' ? null : 6000, deposit_amount: 1500,
    balance_paid: false, package_tier: 'Signature', created_at: daysAgoIso(5),
    sub_events: [{ id: `${id}-w`, name: 'Wedding', event_date: dayKey(-40), venue: null }],
  };
}

const projects = [
  project('late', 'Late Couple', 'video_editing', dayKey(-2)),
  project('soon', 'Soon Couple', 'final_delivery', dayKey(3)),
  project('later', 'Later Couple', 'photo_selection', dayKey(20)),
  project('unset', 'Unset Couple', 'raw_delivered', null),
  project('done', 'Done Couple', 'completed', dayKey(-30)),
  project('quote', 'Quote Couple', 'quote_sent', null),
];

const dashCard = (page, name) => page.locator('.dash-card', { has: page.locator('.dash-card-name', { hasText: name }) });
const kanbanCard = (page, name) => page.locator('.project-card', { has: page.locator('.card-client-name', { hasText: name }) });
const listRow = (page, name) => page.locator('.list-row', { hasText: name });

test.describe('Delivery due dates', () => {
  test.beforeEach(async ({ page }) => {
    await installFakeBoard(page, { tables: { projects, activity_log: [] } });
    await page.goto('/board/index.html');
    await expect(page.locator('#dashAttention')).toBeVisible();
    // Completed projects are hidden by default; these tests need one.
    await page.locator('#dashShowClosed').check();
  });

  test('Dashboard cards: Late, Due soon, plain date, Set due date', async ({ page }) => {
    await expect(dashCard(page, 'Late Couple').locator('.due-line')).toContainText('Due ');
    await expect(dashCard(page, 'Late Couple').locator('.dash-badge-late')).toHaveText('Late');
    await expect(dashCard(page, 'Soon Couple').locator('.dash-badge-soon')).toHaveText('Due soon');
    await expect(dashCard(page, 'Later Couple').locator('.due-line')).toContainText('Due ');
    await expect(dashCard(page, 'Later Couple').locator('.due-line .dash-card-badge')).toHaveCount(0);
    await expect(dashCard(page, 'Unset Couple').getByRole('button', { name: 'Set due date' })).toBeVisible();
    // Completed shows its date without a badge; quotes show nothing.
    await expect(dashCard(page, 'Done Couple').locator('.due-line')).toContainText('Due ');
    await expect(dashCard(page, 'Done Couple').locator('.due-line .dash-card-badge')).toHaveCount(0);
    await expect(dashCard(page, 'Quote Couple').locator('.due-line')).toHaveCount(0);
  });

  test('"Set due date" opens the edit form at the due-date field, not the detail panel', async ({ page }) => {
    await dashCard(page, 'Unset Couple').getByRole('button', { name: 'Set due date' }).click();
    await expect(page.locator('#projectModalBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#fClientName')).toHaveValue('Unset Couple');
    await expect(page.locator('#fExpectedDeliveryDate')).toBeFocused();
    await expect(page.locator('#detailBackdrop')).not.toHaveClass(/open/);
  });

  test('Kanban cards show the same line', async ({ page }) => {
    await page.locator('.view-toggle-btn[data-view="kanban"]').click();
    await expect(kanbanCard(page, 'Late Couple').locator('.dash-badge-late')).toHaveText('Late');
    await expect(kanbanCard(page, 'Soon Couple').locator('.dash-badge-soon')).toHaveText('Due soon');
    await expect(kanbanCard(page, 'Quote Couple').locator('.due-line')).toHaveCount(0);

    await kanbanCard(page, 'Unset Couple').getByRole('button', { name: 'Set due date' }).click();
    await expect(page.locator('#fExpectedDeliveryDate')).toBeFocused();
    await expect(page.locator('#detailBackdrop')).not.toHaveClass(/open/);
  });

  test('List rows have a sortable "Delivery due" column', async ({ page }) => {
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    await expect(page.locator('.list-table th').nth(2)).toHaveText('Delivery due');
    await expect(listRow(page, 'Late Couple').locator('.dash-badge-late')).toHaveText('Late');
    await expect(listRow(page, 'Quote Couple').locator('td').nth(2)).toHaveText('—');

    await page.locator('.list-table th', { hasText: 'Delivery due' }).click();
    const names = await page.locator('.list-row td:first-child').allTextContents();
    expect(names.slice(0, 4)).toEqual(['Done Couple', 'Late Couple', 'Soon Couple', 'Later Couple']);

    await listRow(page, 'Unset Couple').getByRole('button', { name: 'Set due date' }).click();
    await expect(page.locator('#fExpectedDeliveryDate')).toBeFocused();
    await expect(page.locator('#detailBackdrop')).not.toHaveClass(/open/);
  });
});
