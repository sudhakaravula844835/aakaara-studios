// Controls the staff board locks say on screen why, next to the control: the
// Quoted price of a project that came from a quote, and Post when your
// profile didn't load. On made-up projects; no Supabase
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
  projects: [
    project('q', 'Pooja & Arjun', 'quote_sent', { source_quote_id: 'quote-1' }),
    project('a', 'Meera & Karthik', 'booked'),
  ],
  sub_events: [], comments: [], activity_log: [],
});

const QUOTED_REASON = 'From the quote you sent, so it can’t change here. Put a new price in Agreed price.';
const NOTES_REASON = 'Notes are off: your profile didn’t load.';

async function editForm(page, id) {
  await page.locator(`.dash-card[data-id="${id}"]`).click();
  await page.locator('#detailEditBtn').click();
}

test.describe('Locked controls say why', () => {
  test('a quoted price that came from a quote is locked, says why, and looks locked', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await editForm(page, 'q');

    const quoted = page.locator('#fQuotedPrice');
    await expect(quoted).not.toBeEditable();
    await expect(quoted).toHaveAccessibleDescription(QUOTED_REASON);
    await expect(page.getByText(QUOTED_REASON)).toBeVisible();
    const style = el => getComputedStyle(el).borderTopStyle;
    expect(await quoted.evaluate(style)).not.toBe(await page.locator('#fConfirmedPrice').evaluate(style));
  });

  test('a quoted price typed on the board stays editable, with no reason shown', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await editForm(page, 'q');
    await page.locator('#projectForm .btn-modal-cancel').click();
    await page.locator('#detailClose').click();

    await editForm(page, 'a');
    const quoted = page.locator('#fQuotedPrice');
    await expect(quoted).toBeEditable();
    await expect(quoted).toHaveAccessibleDescription('');
    await expect(page.getByText(QUOTED_REASON)).toBeHidden();
  });

  test('when your profile didn’t load, the notes box says why Post is off, with Reload', async ({ page }) => {
    await installFakeBoard(page, { tables: tables(), errors: { profiles: 'down' } });
    await page.goto('/board/index.html');
    await page.locator('.dash-card[data-id="a"]').click();

    const post = page.locator('#commentForm').getByRole('button', { name: 'Post' });
    await expect(post).toBeDisabled();
    await expect(post).toHaveCSS('opacity', '0.45');
    await expect(post).toHaveAccessibleDescription(NOTES_REASON);
    await expect(page.locator('#commentBody')).toHaveAccessibleDescription(NOTES_REASON);
    await expect(page.locator('#commentForm').getByText(NOTES_REASON)).toBeVisible();
    await expect(page.locator('#commentForm').getByRole('button', { name: 'Reload page' })).toBeVisible();
  });

  test('with your profile loaded, no reason is shown and Post works', async ({ page }) => {
    await installFakeBoard(page, { tables: tables() });
    await page.goto('/board/index.html');
    await page.locator('.dash-card[data-id="a"]').click();

    const post = page.locator('#commentForm').getByRole('button', { name: 'Post' });
    await expect(post).toBeEnabled();
    await expect(post).toHaveAccessibleDescription('');
    await expect(page.getByText(NOTES_REASON)).toBeHidden();
  });
});
