// The staff board's forms: what was typed is never thrown away without a
// question. On made-up projects; no Supabase (tests/board-fake-supabase.js
// answers every call).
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
  projects: [project('a', 'Meera & Karthik', 'booked')],
  sub_events: [],
  comments: [],
  activity_log: [],
});

async function open(page) {
  await installFakeBoard(page, { tables: tables() });
  await page.goto('/board/index.html');
  await expect(page.locator('#dashCards .dash-card')).toHaveCount(1);
}

test.describe('Typed input is kept', () => {
  test('a click outside the project form leaves it open with what was typed', async ({ page }) => {
    await open(page);
    await page.locator('#addProjectBtn').click();
    await page.locator('#fClientName').fill('Half-typed client');

    await page.locator('#projectModalBackdrop').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#projectModalBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#fClientName')).toHaveValue('Half-typed client');
    await expect(page.getByRole('alertdialog')).toBeHidden();
  });

  for (const [how, button] of [['Cancel', '#projectModalCancel'], ['×', '#projectModalClose']]) {
    test(`${how} on the project form asks first when something was typed`, async ({ page }) => {
      await open(page);
      await page.locator('#addProjectBtn').click();
      await page.locator('#fClientName').fill('Half-typed client');

      await page.locator(button).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toContainText('Discard changes?');
      await dialog.getByRole('button', { name: 'Keep editing' }).click();
      await expect(page.locator('#projectModalBackdrop')).toHaveClass(/open/);
      await expect(page.locator('#fClientName')).toHaveValue('Half-typed client');

      await page.locator(button).click();
      await dialog.getByRole('button', { name: 'Discard changes' }).click();
      await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
      await expect(page.locator('#addProjectBtn')).toBeFocused();
    });
  }

  test('Cancel on an untouched project form closes it without a question', async ({ page }) => {
    await open(page);
    await page.locator('#addProjectBtn').click();
    await page.locator('#projectModalCancel').click();
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
    await expect(page.getByRole('alertdialog')).toBeHidden();
  });

  test('Cancel on the sub-event form asks first when something was typed', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('#addSubEventBtn').click();
    await page.locator('#seName').fill('Sangeet');

    await page.locator('#subEventModalCancel').click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Discard changes?');
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.locator('#seName')).toHaveValue('Sangeet');

    await page.locator('#subEventModalClose').click();
    await dialog.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page.locator('#subEventModalBackdrop')).not.toHaveClass(/open/);
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
  });

  test('the Invite Staff form keeps focus and what was typed the same way', async ({ page }) => {
    await open(page);
    await page.locator('#staffToggleBtn').click();
    await page.locator('#inviteStaffBtn').click();
    await expect(page.locator('#iFullName')).toBeFocused();
    await page.locator('#iFullName').fill('Ravi');

    await page.locator('#inviteModalBackdrop').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#inviteModalBackdrop')).toHaveClass(/open/);

    // Tab stays inside: from the last button back to the first control.
    await page.locator('#inviteForm button[type="submit"]').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#inviteModalClose')).toBeFocused();

    await page.keyboard.press('Escape');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Discard changes?');
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.locator('#iFullName')).toHaveValue('Ravi');

    await page.locator('#inviteModalCancel').click();
    await dialog.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page.locator('#inviteModalBackdrop')).not.toHaveClass(/open/);
    await expect(page.locator('#inviteStaffBtn')).toBeFocused();
  });

  test('a stage or delete question still says Cancel', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('#detailDeleteBtn').click();
    await expect(page.getByRole('alertdialog').getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  });
});
