// The project detail panel on the staff board: what it shows while loading,
// deleting, and moving around it from the keyboard. On made-up projects; no
// Supabase (tests/board-fake-supabase.js answers every call; its reads
// ignore filters, so every project's panel lists the same rows).
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

function project(id, client_name, stage, extra = {}) {
  return {
    id, client_name, stage,
    quoted_price: 6000, confirmed_price: stage === 'quote_sent' ? null : 6000,
    deposit_amount: 1500, balance_paid: false, package_tier: 'Signature',
    expected_delivery_date: null, created_at: daysAgoIso(30),
    sub_events: [{ id: `${id}-w`, name: 'Wedding', event_date: dayKey(20), venue: null }],
    ...extra,
  };
}

const tables = () => ({
  projects: [project('a', 'Meera & Karthik', 'booked'), project('q', 'Pooja & Arjun', 'quote_sent')],
  sub_events: [
    { id: 'a-haldi', project_id: 'a', name: 'Haldi', event_date: dayKey(19), venue: 'Home', crew: null, photo_selection_status: 'not_started', photo_selected_count: 0, photo_total_count: 0 },
  ],
  comments: [
    { id: 'n1', project_id: 'a', author_label: 'Test Owner', body: 'Note for Meera only', internal: true, created_at: daysAgoIso(2) },
  ],
  activity_log: [],
});

const card = (page, id) => page.locator(`.dash-card[data-id="${id}"]`);

test.describe('Detail panel', () => {
  test('opening another client shows Loading, never the last client’s events or notes', async ({ page }) => {
    await installFakeBoard(page, { tables: tables(), delays: { sub_events: 400, comments: 400, activity_log: 400 } });
    await page.goto('/board/index.html');

    await card(page, 'a').click();
    await expect(page.locator('#subEventsTimeline')).toContainText('Haldi');
    await expect(page.locator('#activityFeed')).toContainText('Note for Meera only');
    await page.locator('#detailClose').click();

    await card(page, 'q').click();
    await expect(page.locator('#detailClientName')).toHaveText('Pooja & Arjun');
    await expect(page.locator('#subEventsTimeline')).not.toContainText('Haldi');
    await expect(page.locator('#activityFeed')).not.toContainText('Note for Meera only');
    await expect(page.locator('#subEventsTimeline')).toContainText('Loading');
    await expect(page.locator('#subEventsTimeline')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#activityFeed')).toHaveAttribute('aria-busy', 'true');

    // Loaded: the busy marks go.
    await expect(page.locator('#subEventsTimeline')).not.toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#activityFeed')).not.toHaveAttribute('aria-busy', 'true');
  });
});

test.describe('Deleting a sub-event', () => {
  const deletes = (page, table) => page.evaluate(t => (window.__fakeDeletes || []).filter(d => d.table === t), table);

  test('asks first, naming the sub-event and the client; Cancel keeps it', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'a').click();
    const haldi = page.locator('.timeline-item', { hasText: 'Haldi' });
    await haldi.getByRole('button', { name: 'Delete' }).click();

    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Delete Haldi?');
    await expect(dialog).toContainText('Meera & Karthik');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    expect(await deletes(page, 'sub_events')).toHaveLength(0);

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(haldi).toBeVisible();
    await expect(haldi.getByRole('button', { name: 'Delete' })).toBeFocused();
    expect(await deletes(page, 'sub_events')).toHaveLength(0);
  });

  test('Delete sub-event removes only that one', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'a').click();
    await page.locator('.timeline-item', { hasText: 'Haldi' }).getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete sub-event' }).click();

    await expect(page.locator('#subEventsTimeline')).not.toContainText('Haldi');
    expect(await deletes(page, 'sub_events')).toEqual([{ table: 'sub_events', filters: [['id', 'a-haldi']], ok: true }]);
    await expect(page.locator('#addSubEventBtn')).toBeFocused();
  });
});

test.describe('Deleting a project', () => {
  const deletes = (page, table) => page.evaluate(t => (window.__fakeDeletes || []).filter(d => d.table === t), table);

  test('asks first, naming the client and what goes with it; Cancel keeps it', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'a').click();
    await page.locator('.detail-panel').getByRole('button', { name: 'Delete project', exact: true }).click();

    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Delete Meera & Karthik?');
    await expect(dialog).toContainText('sub-event');
    await expect(dialog).toContainText('can’t be undone');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
    expect(await deletes(page, 'projects')).toHaveLength(0);
  });

  test('Delete project deletes it and closes the panel', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'a').click();
    await page.locator('.detail-panel').getByRole('button', { name: 'Delete project', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete project' }).click();

    await expect(page.locator('#detailBackdrop')).not.toHaveClass(/open/);
    await expect(page.locator('.toast')).toContainText('Deleted Meera & Karthik.');
    expect(await deletes(page, 'projects')).toEqual([{ table: 'projects', filters: [['id', 'a']], ok: true }]);
    await expect(card(page, 'a')).toHaveCount(0);
  });
});
