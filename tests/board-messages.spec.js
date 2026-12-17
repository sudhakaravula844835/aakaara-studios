// Messages (toasts) on the staff board: read out by screen readers, errors
// stay until closed and offer a way out, successes go by themselves but not
// while someone is reading them. On made-up projects; no Supabase
// (tests/board-fake-supabase.js answers every call).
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
  comments: [],
  activity_log: [],
});

async function open(page) {
  await page.clock.install();
  await installFakeBoard(page, { tables: tables() });
  await page.goto('/board/index.html');
  await expect(page.locator('#dashCards .dash-card')).toHaveCount(2);
}

const refresh = page => page.evaluate(async () => { const { refreshProjects } = await import('/board/board.js'); await refreshProjects(); });

test.describe('Messages', () => {
  test('the message area is a polite live region, there before any message', async ({ page }) => {
    await open(page);
    await expect(page.locator('#toastContainer')).toHaveAttribute('aria-live', 'polite');
    await expect(page.locator('.toast')).toHaveCount(0);
  });

  test('an error stays until it is closed', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.__fakeErrors.projects = 'down'; });
    await refresh(page);
    const toast = page.locator('.toast', { hasText: 'Couldn’t refresh projects' });
    await expect(toast).toBeVisible();

    await page.clock.fastForward(60_000);
    await expect(toast).toBeVisible();

    await toast.getByRole('button', { name: 'Dismiss message' }).click();
    await expect(toast).toHaveCount(0);
  });

  test('the same error twice shows one message', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.__fakeErrors.projects = 'down'; });
    await refresh(page);
    await refresh(page);
    await expect(page.locator('.toast', { hasText: 'Couldn’t refresh projects' })).toHaveCount(1);
  });

  test('a refresh error offers Try again, which loads again and clears the message', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.__fakeErrors.projects = 'down'; });
    await refresh(page);
    const toast = page.locator('.toast', { hasText: 'Couldn’t refresh projects' });
    await expect(toast).toContainText('The board shows what it had.');

    await page.evaluate(() => {
      delete window.__fakeErrors.projects;
      window.__fakeTables.projects[0].client_name = 'Meera & Karthik Rao';
    });
    await toast.getByRole('button', { name: 'Try again' }).click();
    await expect(toast).toHaveCount(0);
    await expect(page.locator('#dashCards')).toContainText('Meera & Karthik Rao');
  });

  test('a success goes after 10 s by itself, but not while the pointer is on it', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('.timeline-item', { hasText: 'Haldi' }).getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete sub-event' }).click();
    const toast = page.locator('.toast', { hasText: 'Deleted Haldi.' });
    await expect(toast).toBeVisible();

    await toast.hover();
    await page.clock.fastForward(30_000);
    await expect(toast).toBeVisible();

    await page.mouse.move(5, 5);
    await page.clock.fastForward(9_000);
    await expect(toast).toBeVisible();
    await page.clock.fastForward(2_000);
    await expect(toast).toHaveCount(0);
  });

  test('when live updates drop, a message says so; when they return it goes and the board catches up', async ({ page }) => {
    await open(page);
    await page.evaluate(() => window.__fakeChannelStatus('CHANNEL_ERROR'));
    const toast = page.locator('.toast', { hasText: 'Live updates disconnected' });
    await expect(toast).toBeVisible();
    await page.clock.fastForward(60_000);
    await expect(toast).toBeVisible();

    await page.evaluate(() => { window.__fakeTables.projects[1].client_name = 'Pooja & Arjun Mehta'; });
    await page.evaluate(() => window.__fakeChannelStatus('SUBSCRIBED'));
    await expect(toast).toHaveCount(0);
    await expect(page.locator('#dashCards')).toContainText('Pooja & Arjun Mehta');
  });
});
