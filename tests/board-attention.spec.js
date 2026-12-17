// Dashboard "Needs attention" box, on made-up projects. No Supabase: every
// database call is answered by tests/board-fake-supabase.js.
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

function project(id, client_name, stage, extra = {}) {
  return {
    id, client_name, stage,
    quoted_price: 6000, confirmed_price: stage === 'quote_sent' ? null : 6000,
    deposit_amount: 1500, balance_paid: false, package_tier: 'Signature',
    created_at: daysAgoIso(5), sub_events: [],
    ...extra,
  };
}

const event = (name, offset) => ({ id: `${name}-${offset}`, name, event_date: dayKey(offset), venue: null });

const projects = [
  project('meera', 'Meera & Karthik', 'booked', { deposit_amount: 0, sub_events: [event('Sangeet', 1), event('Wedding', 3)] }),
  project('ananya', 'Ananya & Rohan', 'booked', { sub_events: [event('Wedding', 10)] }),
  project('neha', 'Neha & Aditya', 'booked', { deposit_amount: null, sub_events: [event('Wedding', 60)] }),
  project('pooja', 'Pooja & Arjun', 'quote_sent', { sub_events: [event('Wedding', 5)] }),
  project('divya', 'Divya & Sameer', 'video_editing', { created_at: daysAgoIso(200), sub_events: [event('Wedding', -80)] }),
  project('lakshmi', 'Lakshmi & Varun', 'photo_selection', { created_at: daysAgoIso(40), sub_events: [event('Wedding', -50)] }),
  project('kavya', 'Kavya & Nikhil', 'raw_delivered', { created_at: daysAgoIso(90), sub_events: [event('Wedding', -20)] }),
  project('sana', 'Sana & Imran', 'completed', { created_at: daysAgoIso(300), sub_events: [event('Wedding', 2)] }),
];

const stageChanges = [
  { project_id: 'divya', new_value: 'video_editing', created_at: daysAgoIso(45) },
  { project_id: 'kavya', new_value: 'raw_delivered', created_at: daysAgoIso(10) },
];

const list = (page, title) => page.locator('.dash-attention-list', { has: page.locator('.dash-attention-list-title', { hasText: title }) });
const rowNames = locator => locator.locator('.dash-attention-name').allTextContents();

test.describe('Dashboard: Needs attention', () => {
  test('lists next shoots, missing deposits and stalled jobs', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects, activity_log: stageChanges } });
    await page.goto('/board/index.html');

    const box = page.locator('#dashAttention');
    await expect(box).toBeVisible();
    await expect(box.getByRole('heading', { level: 2, name: 'Needs attention' })).toBeVisible();

    const shoots = list(page, 'Shoots in the next 14 days');
    await expect(shoots.locator('.dash-attention-row')).toHaveCount(3);
    expect(await rowNames(shoots)).toEqual(['Meera & Karthik', 'Meera & Karthik', 'Ananya & Rohan']);
    await expect(shoots.locator('.dash-attention-meta').first()).toContainText('Sangeet');
    await expect(shoots.locator('.dash-attention-meta').first()).toContainText('Tomorrow');
    await expect(shoots.locator('.dash-attention-count')).toHaveText('3');

    const deposit = list(page, 'Confirmed, no deposit');
    expect(await rowNames(deposit)).toEqual(['Meera & Karthik', 'Neha & Aditya']);
    await expect(deposit.locator('.dash-card-badge').first()).toHaveText('Confirmed');

    const stalled = list(page, 'Over 30 days in one stage');
    expect(await rowNames(stalled)).toEqual(['Divya & Sameer', 'Lakshmi & Varun']);
    await expect(stalled.locator('.dash-attention-meta').first()).toContainText(/^45 days in stage · Event /);
    await expect(stalled.locator('.dash-attention-meta').nth(1)).toContainText('40 days in stage');
    await expect(stalled.locator('.dash-card-badge').first()).toHaveText('Video Editing');
  });

  test('a row opens its project', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects, activity_log: stageChanges } });
    await page.goto('/board/index.html');

    await list(page, 'Over 30 days in one stage').getByRole('button', { name: /Lakshmi & Varun/ }).click();
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#detailClientName')).toHaveText('Lakshmi & Varun');
  });

  test('ignores the search box and filter pills', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects, activity_log: stageChanges } });
    await page.goto('/board/index.html');

    await page.locator('#dashSearch').fill('no such couple');
    await page.locator('#dashFilterPills').getByRole('button', { name: 'Completed', exact: true }).click();
    await expect(list(page, 'Confirmed, no deposit').locator('.dash-attention-row')).toHaveCount(2);
  });

  test('says "All clear" when nothing needs attention', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects: [projects.at(-1)], activity_log: [] } });
    await page.goto('/board/index.html');

    await expect(list(page, 'Shoots in the next 14 days').locator('.dash-attention-empty')).toHaveText('No shoots in the next 14 days');
    await expect(list(page, 'Confirmed, no deposit').locator('.dash-attention-empty')).toHaveText('All clear');
    await expect(list(page, 'Over 30 days in one stage').locator('.dash-attention-empty')).toHaveText('All clear');
    await expect(page.locator('.dash-attention-count')).toHaveCount(0);
  });

  test('says so when stage history fails to load, instead of guessing', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects }, errors: { activity_log: 'down' } });
    await page.goto('/board/index.html');

    await expect(list(page, 'Over 30 days in one stage').locator('.dash-attention-error')).toHaveText('Could not load stage history — please reload the page.');
    await expect(list(page, 'Confirmed, no deposit').locator('.dash-attention-row')).toHaveCount(2);
  });

  test('stays hidden until projects load, even after switching views', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects, activity_log: stageChanges }, delays: { projects: 1500 } });
    await page.goto('/board/index.html');

    await page.locator('.view-toggle-btn[data-view="kanban"]').click();
    await page.locator('.view-toggle-btn[data-view="dashboard"]').click();
    await expect(page.locator('#dashAttention')).toBeHidden();
    await expect(page.locator('.dash-attention-error')).toHaveCount(0);

    await expect(page.locator('#dashAttention')).toBeVisible();
    await expect(list(page, 'Over 30 days in one stage').locator('.dash-attention-row')).toHaveCount(2);
  });

  test('long lists show five rows, then "Show N more"', async ({ page }) => {
    const many = Array.from({ length: 7 }, (_, i) => project(`b${i}`, `Couple ${i + 1}`, 'booked', { deposit_amount: null }));
    await installFakeBoard(page, { tables: { projects: many, activity_log: [] } });
    await page.goto('/board/index.html');

    const deposit = list(page, 'Confirmed, no deposit');
    await expect(deposit.locator('.dash-attention-row')).toHaveCount(5);
    const more = deposit.getByRole('button', { name: 'Show 2 more' });
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await more.click();
    await expect(deposit.locator('.dash-attention-row')).toHaveCount(7);
    await expect(deposit.getByRole('button', { name: 'Show fewer' })).toBeFocused();
  });

  test('stacks the three lists on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installFakeBoard(page, { tables: { projects, activity_log: stageChanges } });
    await page.goto('/board/index.html');
    // Folded on a phone (board-phone.spec.js); opened, the lists stack.
    await page.locator('#attentionFoldBtn').click();
    await expect(page.locator('.dash-attention-list').first()).toBeVisible();

    const boxes = await page.locator('.dash-attention-list').evaluateAll(els => els.map(el => el.getBoundingClientRect().left));
    expect(new Set(boxes.map(Math.round)).size).toBe(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
