// Calendar (names on event bars, today, confirmed vs quote) and Kanban
// (counts, folding Completed and Declined, Balance left and days in stage on
// cards), on made-up projects. No Supabase: tests/board-fake-supabase.js
// answers every call and logs each update in window.__fakeWrites.
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

function project(id, client_name, stage, extra = {}) {
  return {
    id, client_name, stage,
    quoted_price: 6000, confirmed_price: stage === 'quote_sent' || stage === 'declined' ? null : 6000,
    deposit_amount: 1500, balance_paid: false, package_tier: 'Signature',
    expected_delivery_date: null, created_at: daysAgoIso(30),
    sub_events: [{ id: `${id}-w`, name: 'Wedding', event_date: dayKey(0), venue: null }],
    ...extra,
  };
}

const projects = () => [
  project('conf', 'Meera & Karthik', 'booked', {
    confirmed_price: 8200, sub_events: [{ id: 'conf-s', name: 'Sangeet', event_date: dayKey(0), venue: null }],
  }),
  project('quote', 'Pooja & Arjun', 'quote_sent', { created_at: daysAgoIso(3) }),
  project('old', 'Riya & Dev', 'declined'),
  project('edit', 'Divya & Sameer', 'video_editing', { sub_events: [] }),
  project('done', 'Sana & Imran', 'completed', { balance_paid: true, sub_events: [] }),
];

const stageChanges = [
  { project_id: 'conf', new_value: 'booked', created_at: daysAgoIso(12) },
  { project_id: 'edit', new_value: 'video_editing', created_at: daysAgoIso(45) },
];

const writes = page => page.evaluate(() => (window.__fakeWrites || []).filter(w => w.table === 'projects'));
const column = (page, stage) => page.locator(`.board-column[data-stage="${stage}"]`);
const toggle = (page, stage) => column(page, stage).locator('.board-column-toggle');
const card = (page, id) => page.locator(`.project-card[data-id="${id}"]`);

async function open(page, view, options = {}) {
  await installFakeBoard(page, { tables: { projects: projects(), activity_log: stageChanges }, ...options });
  await page.goto('/board/index.html');
  await expect(page.locator('#dashAttention')).toBeVisible();
  await page.locator(`.view-toggle-btn[data-view="${view}"]`).click();
}

test.describe('Calendar', () => {
  test('bars show the couple and the event; confirmed is filled, a quote is dashed; declined stays off', async ({ page }) => {
    await open(page, 'calendar');
    const confirmed = page.getByRole('button', { name: 'Meera & Karthik — Sangeet, Confirmed' });
    const quote = page.getByRole('button', { name: 'Pooja & Arjun — Wedding, Quote sent' });

    await expect(confirmed.locator('.calendar-marker-text')).toHaveText('Meera & Karthik · Sangeet');
    await expect(quote.locator('.calendar-marker-text')).toHaveText('Pooja & Arjun · Wedding');
    await expect(confirmed).toHaveClass(/calendar-marker-confirmed/);
    await expect(quote).toHaveClass(/calendar-marker-quote/);
    await expect(confirmed).toHaveCSS('border-top-style', 'solid');
    await expect(quote).toHaveCSS('border-top-style', 'dashed');
    await expect(page.locator('.calendar-marker', { hasText: 'Riya & Dev' })).toHaveCount(0);

    await confirmed.hover();
    await expect(confirmed.locator('.tooltip')).toBeVisible();
    await expect(confirmed.locator('.tooltip')).toHaveText('Meera & Karthik — Sangeet, Confirmed');
  });

  test('today is marked, and only in this month', async ({ page }) => {
    await open(page, 'calendar');
    const today = page.locator('.calendar-day[aria-current="date"]');
    await expect(today).toHaveCount(1);
    await expect(today.locator('.calendar-day-number')).toHaveText(String(new Date().getDate()));
    await expect(today.locator('.calendar-day-number')).toHaveCSS('background-color', 'rgb(201, 149, 107)');

    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.locator('.calendar-day[aria-current="date"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(page.locator('.calendar-day[aria-current="date"]')).toHaveCount(1);
  });

  test('a bar’s name says its date too', async ({ page }) => {
    await open(page, 'calendar');
    const date = await page.evaluate(() => new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }));
    await expect(page.locator('.calendar-marker-confirmed'))
      .toHaveAccessibleName(`Meera & Karthik — Sangeet, Confirmed, ${date}`);
  });

  test('the month buttons keep focus, and the new month is read out', async ({ page }) => {
    await open(page, 'calendar');
    const label = page.locator('#calendarMonthYear');
    await expect(label).toHaveAttribute('aria-live', 'polite');
    const thisMonth = await label.textContent();

    const next = page.getByRole('button', { name: 'Next month' });
    await next.focus();
    await page.keyboard.press('Enter');
    await expect(label).not.toHaveText(thisMonth);
    await expect(next).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(next).toBeFocused();
  });

  test('Today goes back to this month', async ({ page }) => {
    await open(page, 'calendar');
    const label = page.locator('#calendarMonthYear');
    const thisMonth = await label.textContent();
    await page.getByRole('button', { name: 'Next month' }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(label).toHaveText(thisMonth);
    await expect(page.locator('.calendar-day[aria-current="date"]')).toHaveCount(1);
  });

  test('a month without events says so', async ({ page }) => {
    await open(page, 'calendar');
    await expect(page.locator('.calendar-empty')).toHaveCount(0);
    await page.getByRole('button', { name: 'Next month' }).click();
    const month = await page.locator('#calendarMonthYear').textContent();
    await expect(page.locator('.calendar-empty')).toHaveText(`No events in ${month}.`);
  });

  test('a bar opens its project from the keyboard', async ({ page }) => {
    await open(page, 'calendar');
    await page.getByRole('button', { name: /^Pooja & Arjun/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#detailClientName')).toHaveText('Pooja & Arjun');
  });

  test('on a phone, long names are cut with … and the seven days stay equal', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await open(page, 'calendar');
    const text = page.locator('.calendar-marker-confirmed .calendar-marker-text');
    expect(await text.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(text).toHaveCSS('text-overflow', 'ellipsis');
    const widths = await page.locator('.calendar-day').evaluateAll(cells => cells.map(c => Math.round(c.getBoundingClientRect().width)));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });
});

test.describe('Kanban', () => {
  test('every column shows its count; Completed and Declined start folded', async ({ page }) => {
    await open(page, 'kanban');
    await expect(column(page, 'booked').locator('.board-column-count')).toHaveText('1');
    await expect(column(page, 'shoot_completed').locator('.board-column-count')).toHaveText('0');
    await expect(column(page, 'video_editing').locator('.board-column-count')).toHaveText('1');

    for (const [stage, name] of [['completed', 'Completed 1'], ['declined', 'Declined 1']]) {
      await expect(toggle(page, stage)).toHaveAccessibleName(name);
      await expect(toggle(page, stage)).toHaveAttribute('aria-expanded', 'false');
      await expect(column(page, stage)).toHaveClass(/is-folded/);
    }
    await expect(card(page, 'done')).toBeHidden();
    await expect(card(page, 'old')).toBeHidden();
    // Other columns are not buttons.
    await expect(page.locator('.board-column-toggle')).toHaveCount(2);
  });

  test('unfolding is remembered after a reload; Enter and Space toggle it too', async ({ page }) => {
    await open(page, 'kanban');
    await toggle(page, 'completed').click();
    await expect(toggle(page, 'completed')).toHaveAttribute('aria-expanded', 'true');
    await expect(card(page, 'done')).toBeVisible();

    await page.reload();
    await page.locator('.view-toggle-btn[data-view="kanban"]').click();
    await expect(toggle(page, 'completed')).toHaveAttribute('aria-expanded', 'true');
    await expect(card(page, 'done')).toBeVisible();
    await expect(toggle(page, 'declined')).toHaveAttribute('aria-expanded', 'false');

    await toggle(page, 'completed').focus();
    await page.keyboard.press('Enter');
    await expect(toggle(page, 'completed')).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Space');
    await expect(toggle(page, 'completed')).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Space');
    await page.reload();
    await page.locator('.view-toggle-btn[data-view="kanban"]').click();
    await expect(toggle(page, 'completed')).toHaveAttribute('aria-expanded', 'false');
  });

  test('a card dropped on a folded strip asks first; Cancel saves nothing, Mark as declined moves it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, 'kanban');
    // The strips sit at the far right of the board, which scrolls sideways:
    // scroll there first so the card and the strip are both on screen.
    await page.locator('#boardColumns').evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await card(page, 'edit').dragTo(toggle(page, 'declined'));
    await expect(page.getByRole('alertdialog')).toContainText('Move Divya & Sameer from Video Editing to Declined?');
    await page.locator('#confirmStageCancel').click();
    expect(await writes(page)).toEqual([]);

    await card(page, 'edit').dragTo(toggle(page, 'declined'));
    await page.getByRole('alertdialog').getByRole('button', { name: 'Mark as declined' }).click();
    await expect.poll(() => writes(page)).toEqual([
      { table: 'projects', fields: { stage: 'declined' }, filters: [['id', 'edit']] },
    ]);
  });

  test('cards show Balance left and days in stage', async ({ page }) => {
    await open(page, 'kanban');
    await expect(card(page, 'conf').locator('.card-balance')).toHaveText('Balance left $6,700');
    await expect(card(page, 'conf').locator('.card-days')).toHaveText('12 days in stage');
    await expect(card(page, 'edit').locator('.card-balance')).toHaveText('Balance left $4,500');
    await expect(card(page, 'edit').locator('.card-days')).toHaveText('45 days in stage');

    // Quotes: no balance; days counted from when the quote was saved.
    await expect(card(page, 'quote').locator('.card-balance')).toHaveCount(0);
    await expect(card(page, 'quote').locator('.card-days')).toHaveText('3 days in stage');

    // Completed and Declined: no days; Completed shows Paid, Declined no balance.
    await toggle(page, 'completed').click();
    await toggle(page, 'declined').click();
    await expect(card(page, 'done').locator('.card-balance')).toHaveText('Balance left Paid');
    await expect(card(page, 'done').locator('.card-balance-val')).toHaveClass(/dash-price-paid/);
    await expect(card(page, 'done').locator('.card-days')).toHaveCount(0);
    await expect(card(page, 'old').locator('.card-balance')).toHaveCount(0);
    await expect(card(page, 'old').locator('.card-days')).toHaveCount(0);
  });

  test('when stage history fails to load, cards leave days in stage out instead of guessing', async ({ page }) => {
    await open(page, 'kanban', { errors: { activity_log: 'down' } });
    await expect(card(page, 'conf').locator('.card-balance')).toHaveText('Balance left $6,700');
    await expect(page.locator('.card-days')).toHaveCount(0);
  });

  test('on a phone the folded strips stay narrow and the page does not scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await open(page, 'kanban');
    for (const stage of ['completed', 'declined']) {
      const box = await column(page, stage).boundingBox();
      expect(box.width).toBeLessThan(60);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });
});
