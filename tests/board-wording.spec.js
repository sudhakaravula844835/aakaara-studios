// The staff board's wording: each field named once, in sentence case, with
// the same word for the same thing everywhere. On made-up projects; no
// Supabase (tests/board-fake-supabase.js answers every call).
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

async function open(page) {
  await installFakeBoard(page, { tables: { projects: [project('a', 'Meera & Karthik', 'booked'), project('q', 'Pooja & Arjun', 'quote_sent')] } });
  await page.goto('/board/index.html');
  await expect(page.locator('#dashCards .dash-card')).toHaveCount(2);
}

// The visible lines of a screen area in order: headings, labels, hints and
// buttons, as a person scanning it reads them.
const visibleLines = (root, selector) => root.locator(selector).evaluateAll(els => els
  .filter(el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')
  .map(el => el.innerText.trim())
  .filter(Boolean));

// A word stutters when it appears three times or more, each fewer than four
// lines after the one before. Content words: four letters or more, not stop
// words; singular and plural count as one.
const STOP = new Set(['this', 'that', 'with', 'from', 'your', 'they', 'them', 'what', 'when', 'will', 'have', 'been', 'into', 'than', 'then', 'each', 'here', 'there', 'their', 'about']);
function stutters(lines) {
  const seen = new Map();
  const found = new Set();
  lines.forEach((line, at) => {
    const words = new Set((line.toLowerCase().match(/[a-z]{4,}/g) || [])
      .filter(word => !STOP.has(word))
      .map(word => word.replace(/s$/, '')));
    for (const word of words) {
      const run = seen.get(word);
      if (run && at - run.last < 4) {
        run.count += 1;
        run.last = at;
        if (run.count >= 3) found.add(word);
      } else {
        seen.set(word, { count: 1, last: at });
      }
    }
  });
  return [...found];
}

test.describe('New project form wording', () => {
  test('says once what is needed now, and names each field once', async ({ page }) => {
    await open(page);
    await page.locator('#addProjectBtn').click();
    const form = page.locator('#projectModalBackdrop');

    await expect(page.locator('#projectModalTitle')).toHaveText('New project');
    await expect(form.locator('.form-hint')).toHaveText('Needed now: client name, and the first event’s name and date. The rest can wait.');
    for (const label of ['Client name', 'Stage', 'Package', 'RAW sent on', 'RAW link', 'Final files due']) {
      await expect(form.getByLabel(label, { exact: true }), label).toBeVisible();
    }
    await expect(form.locator('.modal-section-title', { hasText: 'Delivery' })).toBeVisible();
    await expect(form.locator('.modal-section-title', { hasText: 'First event' })).toBeVisible();
    await expect(form.getByRole('button', { name: 'Save project', exact: true })).toBeVisible();

    const lines = await visibleLines(form, '.modal-title, .form-hint, .modal-section-title, label, button');
    expect(stutters(lines)).toEqual([]);
  });

  test('Edit says Edit project and leaves out the new-project line', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('#detailEditBtn').click();
    await expect(page.locator('#projectModalTitle')).toHaveText('Edit project');
    await expect(page.locator('#projectModalBackdrop .form-hint')).toBeHidden();
  });
});

test.describe('Totals wording', () => {
  test('the totals say Open quotes, Agreed and Balance left, and the clients owing are Owed by', async ({ page }) => {
    await open(page);
    await expect(page.locator('#financeSummary .board-counter-label')).toHaveText(['Open quotes', 'Agreed', 'Balance left']);
    await expect(page.locator('.board-finance-outstanding-label')).toHaveText('Owed by');
    const lines = await visibleLines(page.locator('#financeBar'), '.board-counter-label, .board-finance-outstanding-label');
    expect(stutters(lines)).toEqual([]);
  });
});
