// Confirm before a stage change (List dropdown, Kanban drag, "Mark as
// declined") and dark dropdowns, on made-up projects. No Supabase:
// tests/board-fake-supabase.js answers every call and logs each update in
// window.__fakeWrites.
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

function project(id, client_name, stage, extra = {}) {
  return {
    id, client_name, stage,
    quoted_price: 6000, confirmed_price: stage === 'quote_sent' || stage === 'declined' ? null : 6000,
    deposit_amount: 1500, balance_paid: false, package_tier: 'Signature',
    expected_delivery_date: null, created_at: daysAgoIso(5),
    sub_events: [{ id: `${id}-w`, name: 'Wedding', event_date: dayKey(30), venue: null }],
    ...extra,
  };
}

const projects = () => [
  project('list', 'List Couple', 'booked'),
  project('drag', 'Drag Couple', 'booked'),
  project('quote', 'Open Quote', 'quote_sent'),
  project('old', 'Old Quote', 'declined'),
];

const writes = page => page.evaluate(() => (window.__fakeWrites || []).filter(w => w.table === 'projects'));
const dialog = page => page.getByRole('alertdialog');
const stageSelect = (page, name) => page.getByRole('combobox', { name: `Stage for ${name}` });
const dashCard = (page, name) => page.locator('.dash-card', { has: page.locator('.dash-card-name', { hasText: name }) });

test.describe('Confirm before a stage change', () => {
  test.beforeEach(async ({ page }) => {
    await installFakeBoard(page, { tables: { projects: projects(), activity_log: [] } });
    await page.goto('/board/index.html');
    await expect(page.locator('#dashAttention')).toBeVisible();
  });

  test('List dropdown: Cancel, Escape and × put it back and save nothing', async ({ page }) => {
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    const select = stageSelect(page, 'List Couple');

    await select.focus();
    await select.selectOption('shoot_completed');
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText('Change stage?');
    await expect(dialog(page)).toContainText('Move List Couple from Confirmed to Shoot completed?');
    await expect(page.getByRole('button', { name: 'Cancel' }).last()).toBeFocused();
    await page.locator('#confirmStageCancel').click();
    await expect(dialog(page)).toBeHidden();
    await expect(select).toHaveValue('booked');
    await expect(select).toBeFocused();

    await select.selectOption('completed');
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(select).toHaveValue('booked');

    await select.selectOption('completed');
    await page.locator('#confirmStageClose').click();
    await expect(dialog(page)).toBeHidden();
    await expect(select).toHaveValue('booked');

    expect(await writes(page)).toEqual([]);
  });

  test('List dropdown: Move saves the new stage', async ({ page }) => {
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    await stageSelect(page, 'List Couple').selectOption('shoot_completed');
    await dialog(page).getByRole('button', { name: 'Move' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect.poll(() => writes(page)).toEqual([
      { table: 'projects', fields: { stage: 'shoot_completed' }, filters: [['id', 'list']] },
    ]);
    await expect(stageSelect(page, 'List Couple')).toHaveValue('shoot_completed');
  });

  test('Tab stays inside the box', async ({ page }) => {
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    await stageSelect(page, 'List Couple').selectOption('shoot_completed');
    await expect(page.locator('#confirmStageCancel')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#confirmStageOk')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#confirmStageClose')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#confirmStageCancel')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#confirmStageClose')).toBeFocused();
  });

  test('clicking the box text keeps Escape and Tab working', async ({ page }) => {
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    await stageSelect(page, 'List Couple').selectOption('shoot_completed');
    await page.locator('#confirmStageText').click();
    await page.keyboard.press('Tab');
    await expect(page.locator('#confirmStageClose')).toBeFocused();
    await page.locator('#confirmStageText').click();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(stageSelect(page, 'List Couple')).toHaveValue('booked');
    expect(await writes(page)).toEqual([]);
  });

  test('"Mark as declined" is a quiet text button, not a second main action', async ({ page }) => {
    for (const [name, label] of [['Open Quote', 'Mark as declined'], ['Old Quote', 'Reopen quote']]) {
      if (label === 'Reopen quote') await page.locator('#dashShowClosed').check();
      const button = dashCard(page, name).getByRole('button', { name: label });
      const look = await button.evaluate(el => {
        const s = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        const card = el.closest('.dash-card');
        const channels = c => c.match(/[\d.]+/g).map(Number);
        const luminance = rgb => {
          const [r, g, b] = rgb.map(v => {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        // A see-through text colour is measured as the eye sees it: over the card.
        const groundRgb = channels(getComputedStyle(card).backgroundColor).slice(0, 3);
        const [tr, tg, tb, ta = 1] = channels(s.color);
        const text = luminance([tr, tg, tb].map((v, i) => v * ta + groundRgb[i] * (1 - ta)));
        const ground = luminance(groundRgb);
        return {
          border: s.borderTopWidth,
          fill: channels(s.backgroundColor)[3] ?? 1,
          share: box.width / card.getBoundingClientRect().width,
          height: box.height,
          contrast: (Math.max(text, ground) + 0.05) / (Math.min(text, ground) + 0.05),
        };
      });
      expect(look.border, label).toBe('0px');
      expect(look.fill, label).toBe(0);
      expect(look.share, label).toBeLessThan(0.6);
      expect(look.height, label).toBeGreaterThanOrEqual(44);
      expect(look.contrast, label).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('after declining or reopening from the keyboard, focus stays on the cards', async ({ page }) => {
    const decline = dashCard(page, 'Open Quote').getByRole('button', { name: 'Mark as declined' });
    await decline.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#confirmStageCancel')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(dashCard(page, 'Open Quote')).toHaveCount(0);
    // The card that took its place.
    await expect(page.locator('#dashCards .dash-card:focus')).toHaveCount(1);

    // Still shown after reopening: focus goes to its new button.
    await page.locator('#dashShowClosed').check();
    const reopen = dashCard(page, 'Old Quote').getByRole('button', { name: 'Reopen quote' });
    await reopen.focus();
    await page.keyboard.press('Enter');
    await expect(dashCard(page, 'Old Quote').getByRole('button', { name: 'Mark as declined' })).toBeFocused();
  });

  test('the agreed-price check still comes first, without asking', async ({ page }) => {
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    await stageSelect(page, 'Open Quote').selectOption('booked');
    await expect(page.locator('#toastContainer')).toContainText('Enter the agreed price');
    await expect(dialog(page)).toBeHidden();
    expect(await writes(page)).toEqual([]);
  });

  test('Kanban drag asks first; Cancel leaves the card where it was', async ({ page }) => {
    await page.locator('.view-toggle-btn[data-view="kanban"]').click();
    const card = page.locator('.project-card[data-id="drag"]');
    const target = page.locator('.board-column-cards[data-stage="shoot_completed"]');

    await card.dragTo(target);
    await expect(dialog(page)).toContainText('Move Drag Couple from Confirmed to Shoot completed?');
    await page.locator('#confirmStageCancel').click();
    await expect(page.locator('.board-column-cards[data-stage="booked"] [data-id="drag"]')).toHaveCount(1);
    await expect(card).not.toHaveClass(/card-pending/);
    expect(await writes(page)).toEqual([]);

    await card.dragTo(target);
    await dialog(page).getByRole('button', { name: 'Move' }).click();
    await expect.poll(() => writes(page)).toEqual([
      { table: 'projects', fields: { stage: 'shoot_completed' }, filters: [['id', 'drag']] },
    ]);
    await expect(target.locator('[data-id="drag"]')).toBeVisible({ timeout: 8000 });
  });

  test('"Mark as declined" asks, then declines without opening the edit form', async ({ page }) => {
    const quote = dashCard(page, 'Open Quote');
    await quote.getByRole('button', { name: 'Mark as declined' }).click();
    await expect(dialog(page)).toContainText('Mark as declined?');
    await expect(dialog(page)).toContainText('Move Open Quote from Quote sent to Declined?');
    await page.locator('#confirmStageCancel').click();
    await expect(quote).toBeVisible();
    expect(await writes(page)).toEqual([]);

    await quote.getByRole('button', { name: 'Mark as declined' }).click();
    await dialog(page).getByRole('button', { name: 'Mark as declined' }).click();
    await expect.poll(() => writes(page)).toEqual([
      { table: 'projects', fields: { stage: 'declined' }, filters: [['id', 'quote']] },
    ]);
    await expect(quote).toHaveCount(0);
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
  });

  test('"Reopen quote" reopens straight away', async ({ page }) => {
    await page.locator('#dashShowClosed').check();
    await dashCard(page, 'Old Quote').getByRole('button', { name: 'Reopen quote' }).click();
    await expect.poll(() => writes(page)).toEqual([
      { table: 'projects', fields: { stage: 'quote_sent' }, filters: [['id', 'old']] },
    ]);
    await expect(dialog(page)).toBeHidden();
    await expect(dashCard(page, 'Old Quote').locator('.dash-card-badge').first()).toHaveText('Quote sent');
  });
});

test.describe('Dropdowns on the dark design', () => {
  test('stage, PM, invite-role and List dropdowns open dark', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects: projects(), activity_log: [] } });
    await page.goto('/board/index.html');
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    await expect(page.locator('.list-stage-select').first()).toBeVisible();

    for (const selector of ['#fProjectStage', '#fPmId', '#iRole', '.list-stage-select']) {
      const scheme = await page.locator(selector).first().evaluate(el => getComputedStyle(el).colorScheme);
      expect(scheme, selector).toBe('dark');
    }
    // #iRole has fixed options; the form's stage options appear when it opens.
    const option = await page.locator('#iRole option').first()
      .evaluate(el => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
    expect(option).toEqual(['rgb(19, 18, 26)', 'rgb(250, 246, 241)']);
  });
});
