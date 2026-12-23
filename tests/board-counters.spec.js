// The header counters (board.js renderCounters): each one opens the
// Dashboard showing the projects it counts, and the figures read as figures.
// On made-up projects; no Supabase (tests/board-fake-supabase.js answers
// every call).
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

const project = (id, client_name, stage) => ({
  id, client_name, stage,
  quoted_price: 6000, confirmed_price: ['quote_sent', 'declined'].includes(stage) ? null : 6000,
  deposit_amount: 1500, balance_paid: false, package_tier: 'Signature',
  expected_delivery_date: null, created_at: daysAgoIso(10),
  sub_events: [{ id: `${id}-w`, name: 'Wedding', event_date: dayKey(20), venue: null }],
});

const projects = () => [
  project('q1', 'Quote One', 'quote_sent'),
  project('q2', 'Quote Two', 'quote_sent'),
  project('b', 'Booked Couple', 'booked'),
  project('r', 'Raw Couple', 'raw_delivered'),
  project('s', 'Pick Couple', 'photo_selection'),
  project('e', 'Edit Couple', 'video_editing'),
  project('f', 'Final Couple', 'final_delivery'),
  project('c', 'Done Couple', 'completed'),
  project('d', 'Gone Couple', 'declined'),
];

const COUNTERS = [
  ['Quotes sent', ['Quote One', 'Quote Two']],
  ['Active weddings', ['Booked Couple', 'Raw Couple', 'Pick Couple', 'Edit Couple', 'Final Couple']],
  ['Waiting on client', ['Raw Couple', 'Pick Couple']],
  ['Editing', ['Edit Couple']],
  ['Final delivery', ['Final Couple']],
];

const counter = (page, label) =>
  page.locator('#boardCounters').getByRole('button', { name: new RegExp(`^\\d+ ${label}$`) });
const shownNames = page => page.locator('#dashCards .dash-card-name').allTextContents().then(names => names.sort());
const pills = page => page.locator('#dashFilterPills');

test.describe('Header counters', () => {
  test.beforeEach(async ({ page }) => {
    await installFakeBoard(page, { tables: { projects: projects(), activity_log: [] } });
    await page.goto('/board/index.html');
    await expect(page.locator('#dashCards .dash-card').first()).toBeVisible();
  });

  test('each counter opens the Dashboard showing just the projects it counts', async ({ page }) => {
    for (const [label, names] of COUNTERS) {
      await page.locator('.view-toggle-btn[data-view="kanban"]').click();
      await expect(counter(page, label)).toHaveAccessibleName(`${names.length} ${label}`);
      await counter(page, label).click();
      await expect(page.locator('#dashboardViewContainer')).toHaveClass(/view-active/);
      await expect(page.locator('.view-toggle-btn[data-view="dashboard"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => shownNames(page), label).toEqual([...names].sort());
    }
  });

  test('a stage counter presses that stage’s pill', async ({ page }) => {
    await counter(page, 'Editing').click();
    await expect(pills(page).getByRole('button', { name: 'Video editing' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#dashStageSelect')).toHaveValue('video_editing');
  });

  test('a counter covering several stages is named as the pressed filter; All clears it', async ({ page }) => {
    const all = await page.locator('#dashCards .dash-card').count();
    await counter(page, 'Waiting on client').click();
    const group = pills(page).getByRole('button', { name: 'Waiting on client' });
    await expect(group).toHaveAttribute('aria-pressed', 'true');
    await expect(pills(page).getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'false');
    // On a phone the pills are a dropdown: it says the same.
    await expect(page.locator('#dashStageSelect option:checked')).toHaveText('Waiting on client');

    await pills(page).getByRole('button', { name: 'All', exact: true }).click();
    await expect(group).toHaveCount(0);
    await expect(page.locator('#dashCards .dash-card')).toHaveCount(all);
  });

  test('when nothing matches, the message names the counter’s group', async ({ page }) => {
    await counter(page, 'Waiting on client').click();
    await page.locator('#dashSearch').fill('Quote');
    await expect(page.locator('#dashCards')).toContainText('No projects in Waiting on client match “Quote”.');
  });

  test('a counter clears the search, so the cards match its figure', async ({ page }) => {
    await page.locator('#dashSearch').fill('Quote');
    await counter(page, 'Editing').click();
    await expect(page.locator('#dashSearch')).toHaveValue('');
    await expect.poll(() => shownNames(page)).toEqual(['Edit Couple']);
  });

  test('the figures use lining numerals, so 1 does not read as I', async ({ page }) => {
    for (const where of ['#boardCounters .board-counter-value', '#financeSummary .board-counter-value', '#dashCards .dash-price-val']) {
      const numerals = await page.locator(where).first()
        .evaluate(el => getComputedStyle(el).fontVariantNumeric);
      expect(numerals, where).toContain('lining-nums');
    }
  });

  test('on a phone, the figures stay on one line when labels wrap', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    const tops = await page.locator('#boardCounters .board-counter-value')
      .evaluateAll(figures => figures.map(el => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(tops).size, `figure tops: ${tops}`).toBe(1);
  });
});
