// Money on Dashboard cards and in the header totals, on made-up projects.
// No Supabase: tests/board-fake-supabase.js answers every database call.
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

function project(id, client_name, stage, money) {
  return {
    id, client_name, stage,
    quoted_price: null, confirmed_price: null, deposit_amount: null, balance_paid: false,
    ...money,
    package_tier: 'Signature', expected_delivery_date: null, created_at: daysAgoIso(5),
    sub_events: [{ id: `${id}-w`, name: 'Wedding', event_date: dayKey(30), venue: null }],
  };
}

const projects = [
  project('q1', 'Open Quote', 'quote_sent', { quoted_price: 5000 }),
  project('q2', 'Second Quote', 'quote_sent', { quoted_price: 2500 }),
  project('dq', 'Declined Quote', 'declined', { quoted_price: 9000 }),
  project('bk', 'Booked Couple', 'booked', { quoted_price: 8500, confirmed_price: 8000, deposit_amount: 2000 }),
  project('ed', 'Editing Couple', 'video_editing', { quoted_price: 6000, confirmed_price: 6000 }),
  project('pd', 'Paid Couple', 'completed', { quoted_price: 7000, confirmed_price: 7000, deposit_amount: 2000, balance_paid: true }),
  project('np', 'No Price Couple', 'booked', { quoted_price: 4000, deposit_amount: 500 }),
];

const dashCard = (page, name) => page.locator('.dash-card', { has: page.locator('.dash-card-name', { hasText: name }) });
const labels = card => card.locator('.dash-price-lbl');
const values = card => card.locator('.dash-price-val');
const headerStat = (page, label) =>
  page.locator('#financeSummary > div', { has: page.locator('.board-counter-label', { hasText: label }) }).locator('.board-counter-value');

test.describe('Money on the Dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await installFakeBoard(page, { tables: { projects, activity_log: [] } });
    await page.goto('/board/index.html');
    await expect(page.locator('#dashAttention')).toBeVisible();
  });

  test('confirmed cards show Agreed, Deposit and Balance left', async ({ page }) => {
    const booked = dashCard(page, 'Booked Couple');
    await expect(labels(booked)).toHaveText(['Agreed', 'Deposit', 'Balance left']);
    await expect(values(booked)).toHaveText(['$8,000', '$2,000', '$6,000']);

    // No deposit recorded: blank deposit, whole agreed price left.
    await expect(values(dashCard(page, 'Editing Couple'))).toHaveText(['$6,000', '—', '$6,000']);
    // No agreed price yet: nothing to work a balance out from.
    await expect(values(dashCard(page, 'No Price Couple'))).toHaveText(['—', '$500', '—']);
  });

  test('a paid balance reads "Paid" in green, and the old badge is gone', async ({ page }) => {
    await page.locator('#dashShowClosed').check();
    const paid = dashCard(page, 'Paid Couple');
    await expect(values(paid)).toHaveText(['$7,000', '$2,000', 'Paid']);
    await expect(values(paid).nth(2)).toHaveClass(/dash-price-paid/);
    await expect(values(paid).nth(2)).toHaveCSS('color', 'rgb(168, 184, 160)');
    await expect(page.locator('.dash-balance-badge')).toHaveCount(0);
  });

  test('quote cards show only the quoted price', async ({ page }) => {
    await expect(labels(dashCard(page, 'Open Quote'))).toHaveText(['Quoted']);
    await expect(values(dashCard(page, 'Open Quote'))).toHaveText(['$5,000']);
    await page.locator('#dashShowClosed').check();
    await expect(labels(dashCard(page, 'Declined Quote'))).toHaveText(['Quoted']);
  });

  test('header: Total Quoted counts open quotes only; Outstanding uses the card balance', async ({ page }) => {
    await expect(headerStat(page, 'Total Quoted')).toHaveText('$7,500');
    await expect(headerStat(page, 'Total Confirmed')).toHaveText('$21,000');
    await expect(headerStat(page, 'Outstanding Balance')).toHaveText('$12,000');
    await expect(page.locator('.board-finance-outstanding-label')).toHaveText('Balance left');
    await expect(page.locator('.board-finance-outstanding-item')).toHaveText([
      'Booked Couple · $6,000',
      'Editing Couple · $6,000',
    ]);
    await expect(page.locator('#dashSort option[value="balance"]')).toHaveText('Balance left');
  });

  test('List rows show Balance left, sortable by its heading', async ({ page }) => {
    await page.locator('.view-toggle-btn[data-view="list"]').click();
    await page.locator('#listShowClosed').check();
    const heading = page.locator('.list-table th').last();
    await expect(heading).toHaveText('Balance left');

    const cell = name => page.locator('.list-row', { hasText: name }).locator('td').last();
    await expect(cell('Booked Couple')).toHaveText('$6,000');
    await expect(cell('No Price Couple')).toHaveText('—');
    await expect(cell('Open Quote')).toHaveText('—');
    await expect(cell('Paid Couple')).toHaveText('Paid');
    await expect(cell('Paid Couple').locator('.dash-price-paid')).toHaveCount(1);

    // Second click: largest balance first. Equal balances go by name, and
    // that order flips with the direction too.
    await heading.click();
    await heading.click();
    const names = await page.locator('.list-row td:first-child').allTextContents();
    expect(names.slice(0, 2)).toEqual(['Editing Couple', 'Booked Couple']);
  });
});
