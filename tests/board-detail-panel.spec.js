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

test.describe('Dialogs from the keyboard', () => {
  const focusIsIn = (page, selector) => page.evaluate(s => !!document.activeElement?.closest(s), selector);

  test('the panel takes focus, keeps Tab inside, and Escape returns focus to the card', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'a').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#subEventsTimeline')).toContainText('Haldi');
    expect(await focusIsIn(page, '.detail-panel')).toBe(true);

    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      expect(await focusIsIn(page, '.detail-panel'), `Tab ${i + 1}`).toBe(true);
    }
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await focusIsIn(page, '.detail-panel'), `Shift+Tab ${i + 1}`).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(page.locator('#detailBackdrop')).not.toHaveClass(/open/);
    await expect(card(page, 'a')).toBeFocused();
  });

  test('if the board was redrawn meanwhile, focus returns to the same project’s new card', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'a').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
    await page.evaluate(async () => { const { refreshProjects } = await import('/board/board.js'); await refreshProjects(); });

    await page.keyboard.press('Escape');
    await expect(card(page, 'a')).toBeFocused();
  });

  test('Escape closes the edit form first, back on Edit; then the panel', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'a').click();
    await page.locator('.detail-panel').getByRole('button', { name: 'Edit project' }).click();
    await expect(page.locator('#projectModalBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#fClientName')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#detailEditBtn')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.locator('#detailBackdrop')).not.toHaveClass(/open/);
  });

  test('Escape on a form with typed changes asks before throwing them away', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await page.locator('#addProjectBtn').click();
    await page.locator('#fClientName').fill('Half-typed client');

    await page.keyboard.press('Escape');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Discard changes?');
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.locator('#projectModalBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#fClientName')).toHaveValue('Half-typed client');

    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
    await expect(page.locator('#addProjectBtn')).toBeFocused();
  });

  test('the sub-event dialog starts on Name; Escape returns to + Add Sub-Event', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'a').click();
    await page.locator('#addSubEventBtn').click();
    await expect(page.locator('#seName')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.locator('#subEventModalBackdrop')).not.toHaveClass(/open/);
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#addSubEventBtn')).toBeFocused();
  });
});

test.describe('Detail panel summary', () => {
  const summary = page => page.locator('#detailSummary');
  const row = (page, term) => summary(page).locator('.detail-summary-item', { has: page.locator('dt', { hasText: term }) }).locator('dd');

  test('a confirmed project shows its stage, date, package, due date and money at the top', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'a').click();

    const date = await page.evaluate(async (key) => (await import('/board/board-utils.js')).formatDate(key), dayKey(20));
    await expect(row(page, 'Stage')).toHaveText('Confirmed');
    await expect(row(page, 'Event date')).toHaveText(date);
    await expect(row(page, 'Package')).toHaveText('Signature');
    await expect(row(page, 'Delivery')).toContainText('Set due date');
    await expect(row(page, 'Agreed')).toHaveText('$6,000');
    await expect(row(page, 'Deposit')).toHaveText('$1,500');
    await expect(row(page, 'Balance left')).toHaveText('$4,500');
  });

  test('a quote shows what was quoted, without a balance or due date', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'q').click();
    await expect(row(page, 'Stage')).toHaveText('Quote sent');
    await expect(row(page, 'Quoted')).toHaveText('$6,000');
    await expect(row(page, 'Balance left')).toHaveCount(0);
    await expect(row(page, 'Delivery')).toHaveCount(0);
  });

  test('a change made elsewhere while the panel is open shows in it', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await card(page, 'a').click();
    await expect(row(page, 'Stage')).toHaveText('Confirmed');

    await page.evaluate(async () => {
      const project = window.__fakeTables.projects.find(p => p.id === 'a');
      project.stage = 'shoot_completed';
      project.client_name = 'Meera & Karthik Rao';
      await (await import('/board/board.js')).refreshProjects();
    });
    await expect(row(page, 'Stage')).toHaveText('Shoot Completed');
    await expect(page.locator('#detailClientName')).toHaveText('Meera & Karthik Rao');
  });
});
