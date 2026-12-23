// Widths, readable text and keyboard reach on the staff board: the header at
// tablet widths, the form's dark fields, the List on phones and its sortable
// headings, the detail panel's title, Kanban cards from the keyboard. On
// made-up projects; no Supabase (tests/board-fake-supabase.js answers every
// call).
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

const projects = () => [
  project('a', 'Meera & Karthik', 'booked', { confirmed_price: 8200 }),
  project('b', 'Ananya & Rohan', 'booked', { deposit_amount: 4000 }),
  project('c', 'Lakshmi & Varun Venkataraman', 'video_editing', { expected_delivery_date: dayKey(5) }),
  project('q', 'Pooja & Arjun', 'quote_sent'),
];

const IVORY = 'rgb(250, 246, 241)';
const IVORY_SOFT = 'rgba(250, 246, 241, 0.65)';

async function open(page, view = 'dashboard', width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await installFakeBoard(page, { tables: { projects: projects() } });
  await page.goto('/board/index.html');
  await expect(page.locator('#dashAttention')).toBeVisible();
  if (view !== 'dashboard') await page.locator(`.view-toggle-btn[data-view="${view}"]`).click();
}

test.describe('Header', () => {
  for (const width of [1440, 1024, 880, 820, 769, 390]) {
    test(`every header button is on screen at ${width}px`, async ({ page }) => {
      await open(page, 'dashboard', width);
      for (const name of ['Dashboard', 'Kanban', 'List', 'Calendar', 'Staff', '+ New project', 'Log out']) {
        const box = await page.locator('.board-header').getByRole('button', { name, exact: true }).boundingBox();
        expect(box, name).not.toBeNull();
        expect(box.x, name).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, name).toBeLessThanOrEqual(width);
      }
      // Button words stay on one line: one line box of text each.
      for (const id of ['#addProjectBtn', '#logoutBtn']) {
        const lines = await page.locator(id).evaluate(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
        });
        expect(lines, id).toBe(1);
      }
    });
  }
});

test.describe('Project form', () => {
  test('fields are dark with light text, at rest and focused (not the site\'s cream)', async ({ page }) => {
    await open(page);
    await page.locator('#addProjectBtn').click();
    await expect(page.locator('#projectModalBackdrop')).toHaveClass(/open/);
    for (const id of ['#fClientName', '#fClientEmail', '#fProjectStage', '#fFirstSubEventName']) {
      const field = page.locator(id);
      await field.focus();
      await expect(field).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.3)');
      await expect(field).toHaveCSS('color', IVORY);
    }
    await page.locator('#fClientName').focus();
    await expect(page.locator('#fClientEmail')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.3)');
  });

  test('phones keep 16px field text (no zoom on focus)', async ({ page }) => {
    await open(page, 'dashboard', 390);
    await page.locator('#addProjectBtn').click();
    await expect(page.locator('#fClientName')).toHaveCSS('font-size', '16px');
  });
});

test.describe('List', () => {
  test('headings sort from the keyboard; the order is on the heading, focus stays on it', async ({ page }) => {
    await open(page, 'list');
    const heading = page.locator('.list-table th').last();
    const button = heading.getByRole('button', { name: 'Balance left' });
    await expect(button).toBeVisible();
    await expect(heading).toHaveAttribute('aria-sort', 'none');

    await button.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.list-table th').last()).toHaveAttribute('aria-sort', 'ascending');
    await expect(page.locator('.list-row td:first-child')).toHaveText([
      'Pooja & Arjun', 'Ananya & Rohan', 'Lakshmi & Varun Venkataraman', 'Meera & Karthik',
    ]);
    const focused = page.locator('.list-table th').last().locator('.list-sort-btn');
    await expect(focused).toBeFocused();

    await page.keyboard.press('Space');
    await expect(page.locator('.list-table th').last()).toHaveAttribute('aria-sort', 'descending');
    await expect(page.locator('.list-row td:first-child').first()).toHaveText('Meera & Karthik');
    // The ▲ / ▼ is decoration: the button's name stays the column's.
    await expect(page.locator('.list-table th').last().getByRole('button', { name: 'Balance left', exact: true })).toBeFocused();
  });

  test('a row opens from the keyboard: Tab reaches the client’s name, Enter opens it, Escape comes back', async ({ page }) => {
    await open(page, 'list');
    await page.locator('.list-table th').last().locator('.list-sort-btn').focus();
    await page.keyboard.press('Tab');
    const firstName = await page.locator('.list-row').first().locator('td').first().innerText();
    const nameButton = page.locator('.list-row').first().getByRole('button', { name: firstName, exact: true });
    await expect(nameButton).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#detailClientName')).toHaveText(firstName);

    await page.keyboard.press('Escape');
    await expect(page.locator('#detailBackdrop')).not.toHaveClass(/open/);
    await expect(nameButton).toBeFocused();
  });

  test('the whole heading cell sorts, its padding included', async ({ page }) => {
    await open(page, 'list');
    const heading = page.locator('.list-table th', { hasText: 'Date' }).first();
    await heading.click({ position: { x: 3, y: 3 } });
    await expect(page.locator('.list-table th', { hasText: 'Date' }).first()).toHaveAttribute('aria-sort', 'ascending');
  });

  test('event dates never break across lines', async ({ page }) => {
    await open(page, 'list', 1024);
    await expect(page.locator('.list-row .list-date').first()).toHaveCSS('white-space', 'nowrap');
  });

  test('phones: one line per row, the client column pinned while the table scrolls', async ({ page }) => {
    await open(page, 'list', 390);
    const firstName = page.locator('.list-row td:first-child').first();
    await expect(firstName).toHaveCSS('white-space', 'nowrap');
    await expect(firstName).toHaveCSS('position', 'sticky');
    const wrap = page.locator('#listTableWrap');
    const before = await firstName.boundingBox();
    const scrolled = await wrap.evaluate(el => { el.scrollLeft = 300; return el.scrollLeft; });
    expect(scrolled).toBeGreaterThan(0);
    const after = await firstName.boundingBox();
    expect(Math.round(after.x)).toBe(Math.round(before.x));
    // The date cell did scroll away under it.
    const dateBox = await page.locator('.list-row .list-date').first().boundingBox();
    expect(dateBox.x).toBeLessThan(after.x + after.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
});

test.describe('Other tables on phones', () => {
  test('Staff scrolls sideways inside its table (Status reachable), not cut off at the screen edge', async ({ page }) => {
    await open(page, 'staff', 390);
    const wrap = page.locator('#staffTableWrap');
    await expect(wrap.locator('.list-table')).toBeVisible();
    await expect(wrap).toHaveCSS('overflow-x', 'auto');
    await wrap.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    const status = await wrap.locator('th').last().boundingBox();
    expect(status.x + status.width).toBeLessThanOrEqual(390);
    await expect(wrap.locator('td').first()).toHaveCSS('position', 'sticky');
    // Only the table scrolls: the Staff view around it never does (no second scrollbar).
    const outer = await page.locator('#staffViewContainer').evaluate(el => el.scrollWidth - el.clientWidth);
    expect(outer).toBeLessThanOrEqual(0);
  });

  test('the editor page\'s project table still wraps to fit (no one-line rows there)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await installFakeBoard(page, { tables: {
      profiles: [{ id: 'fake-owner', full_name: 'Test Editor', role: 'editor', active: true, email: 'editor@example.com' }],
      editor_project_view: [
        { id: 'e1', client_name: 'Lakshmi & Varun Venkataraman', stage: 'video_editing', video_editing_substatus: 'in_progress', package_tier: 'Signature' },
      ],
    } });
    await page.goto('/board/editor.html');
    const table = page.locator('#editorProjectListContainer .list-table');
    await expect(table).toBeVisible();
    const box = await table.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await expect(table.locator('td').first()).toHaveCSS('white-space', 'normal');
  });
});

test.describe('Detail panel', () => {
  test('phones: the name keeps its line and the buttons go below it', async ({ page }) => {
    await open(page, 'dashboard', 390);
    await page.locator('.dash-card', { hasText: 'Meera & Karthik' }).click();
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
    const title = await page.locator('#detailClientName').boundingBox();
    const actions = await page.locator('.detail-header-actions').boundingBox();
    const fontSize = await page.locator('#detailClientName').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(title.height).toBeLessThan(fontSize * 2);
    expect(actions.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
  });

  test('a long name wraps between words, not one word per line', async ({ page }) => {
    await open(page, 'dashboard', 1440);
    await page.locator('.dash-card', { hasText: 'Lakshmi & Varun Venkataraman' }).click();
    const fontSize = await page.locator('#detailClientName').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect((await page.locator('#detailClientName').boundingBox()).height).toBeLessThan(fontSize * 3.5);
  });
});

test.describe('Readable small text', () => {
  test('small labels (header and finance stats, Balance left, prices, attention titles) and Kanban card lines use --ivory-soft', async ({ page }) => {
    await open(page);
    await expect(page.locator('.board-counter-label').first()).toHaveCSS('color', IVORY_SOFT);
    await expect(page.locator('.board-finance-summary .board-counter-label').first()).toHaveCSS('color', IVORY_SOFT);
    await expect(page.locator('.board-finance-outstanding-label')).toHaveCSS('color', IVORY_SOFT);
    await expect(page.locator('.dash-price-lbl').first()).toHaveCSS('color', IVORY_SOFT);
    await expect(page.locator('.dash-attention-list-title').first()).toHaveCSS('color', IVORY_SOFT);
    await page.locator('.view-toggle-btn[data-view="kanban"]').click();
    await expect(page.locator('.project-card .card-date').first()).toHaveCSS('color', IVORY_SOFT);
    await expect(page.locator('.project-card .card-tier').first()).toHaveCSS('color', IVORY_SOFT);
  });
});

test.describe('Kanban from the keyboard', () => {
  test('Tab reaches a card, Enter and Space open it; each column reads as a list', async ({ page }) => {
    await open(page, 'kanban');
    await expect(page.locator('.board-column-cards[data-stage="booked"]')).toHaveAttribute('role', 'list');
    await expect(page.locator('.board-column-cards[data-stage="booked"]')).toHaveAttribute('aria-label', 'Confirmed');
    // An empty column is a plain "No projects" line, not a list.
    const empty = page.locator('.board-column-cards[data-stage="shoot_completed"]');
    await expect(empty).toHaveText('No projects');
    await expect(empty).not.toHaveAttribute('role', 'list');
    await expect(empty).not.toHaveAttribute('aria-label', /.*/);

    // From the quote card (Quote sent, the first column), Tab goes on to the
    // first card under Confirmed.
    await page.locator('.project-card[data-id="q"]').focus();
    await page.keyboard.press('Tab');
    const card = page.locator('.board-column-cards[data-stage="booked"] .project-card').first();
    await expect(card).toBeFocused();
    await expect(card).toHaveAttribute('tabindex', '0');
    await expect(card).toHaveCSS('outline-style', 'solid');
    const name = await card.locator('.card-client-name').textContent();
    await page.keyboard.press('Enter');
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#detailClientName')).toHaveText(name);

    await page.locator('#detailClose').click();
    await expect(page.locator('#detailBackdrop')).not.toHaveClass(/open/);
    await page.locator('.project-card[data-id="c"]').focus();
    await page.keyboard.press(' ');
    await expect(page.locator('#detailClientName')).toHaveText('Lakshmi & Varun Venkataraman');
  });
});
