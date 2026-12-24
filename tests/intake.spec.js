// tests/intake.spec.js
import { test, expect, devices } from '@playwright/test';

test.describe('Intake form', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/intake.html'); });

  test('renders all 4 sections', async ({ page }) => {
    await expect(page.locator('#step1')).toBeVisible();
    await expect(page.locator('#step2')).toBeVisible();
    await expect(page.locator('#step3')).toBeVisible();
    await expect(page.locator('#step4')).toBeVisible();
  });

  test('live streaming field shows when Yes selected', async ({ page }) => {
    await expect(page.locator('#liveEventsField')).toBeHidden();
    await page.locator('input[name="live"][value="yes"]').click();
    await expect(page.locator('#liveEventsField')).toBeVisible();
  });

  test('pre-wedding details show when Yes selected', async ({ page }) => {
    await expect(page.locator('#prewedDetails')).toBeHidden();
    await page.locator('input[name="prewed"][value="yes"]').click();
    await expect(page.locator('#prewedDetails')).toBeVisible();
  });

  test('day pills render correct number of day cards', async ({ page }) => {
    await page.locator('.day-pill[data-days="3"]').click();
    await expect(page.locator('.day-card')).toHaveCount(3);
  });

  test('add-event button respects 3-row maximum', async ({ page }) => {
    const addBtn = page.locator('.add-event-btn').first();
    await addBtn.click(); // 2
    await addBtn.click(); // 3
    await addBtn.click(); // should not add 4th
    await expect(page.locator('.day-card').first().locator('.event-row')).toHaveCount(3);
  });

  test('validation shows error for empty required fields', async ({ page }) => {
    await page.locator('#submitBtn').click();
    await expect(page.locator('#err-clientName')).not.toBeEmpty();
  });

  // Regression (Dec 2026, reported by a client): the calendar showed
  // March 25, 2027 under MON (it is a Thursday). Our day cells were narrower
  // than flatpickr's, so 8 fitted in each row and the 8th was clipped from
  // view: every row after the first slipped one column left.
  test('event date calendar puts every day under its own weekday', async ({ page }) => {
    await page.locator('#eventDate + input').click(); // flatpickr's visible altInput
    await expect(page.locator('.flatpickr-calendar.open')).toBeVisible();
    await page.evaluate(() => document.querySelector('#eventDate')._flatpickr.jumpToDate('2027-03-25'));

    const grid = await page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const cal = document.querySelector('.flatpickr-calendar.open');
      const clip = box(cal.querySelector('.flatpickr-innerContainer'));
      const labels = [...cal.querySelectorAll('.flatpickr-weekday')].map((el) => {
        const r = box(el);
        return { text: el.textContent.trim(), left: r.left, right: r.right, visible: r.right <= clip.right + 0.5 };
      });
      const rows = new Map();
      const days = [...cal.querySelectorAll('.dayContainer .flatpickr-day')].map((el) => {
        const r = box(el);
        rows.set(Math.round(r.top), (rows.get(Math.round(r.top)) || 0) + 1);
        const centre = (r.left + r.right) / 2;
        return {
          label: el.getAttribute('aria-label'),
          inMonth: !el.classList.contains('prevMonthDay') && !el.classList.contains('nextMonthDay'),
          weekday: new Date(el.dateObj).getDay(),
          column: labels.findIndex((l) => centre >= l.left && centre <= l.right),
          visible: r.left >= clip.left - 0.5 && r.right <= clip.right + 0.5,
        };
      });
      return { labels, rows: [...rows.values()], days };
    });

    expect(grid.labels.map((l) => l.text)).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    expect(grid.labels.every((l) => l.visible)).toBe(true);
    expect(grid.rows).toEqual([7, 7, 7, 7, 7, 7]);
    const march = grid.days.filter((d) => d.inMonth);
    expect(march).toHaveLength(31);
    for (const day of march) {
      expect(day.visible, `${day.label} is clipped`).toBe(true);
      expect(day.column, `${day.label} sits in the wrong column`).toBe(day.weekday);
    }
  });

  // flatpickr's dark theme paints the weekday labels slate grey
  // (span.flatpickr-weekday), which showed as a grey bar across the calendar.
  test('event date calendar weekday labels share the calendar background', async ({ page }) => {
    await page.locator('#eventDate + input').click();
    const cal = page.locator('.flatpickr-calendar.open');
    await expect(cal).toBeVisible();
    const calendarBg = await cal.evaluate((el) => getComputedStyle(el).backgroundColor);
    const labelBgs = await cal.locator('span.flatpickr-weekday')
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
    expect(labelBgs).toHaveLength(7);
    for (const bg of labelBgs) expect(['rgba(0, 0, 0, 0)', calendarBg]).toContain(bg);
  });

  // The same theme paints the month drop-down's options slate grey too
  // (Windows Chrome/Edge and Firefox show option colours in the open list).
  test('event date calendar month list uses our umber, not the theme grey', async ({ page }) => {
    await page.locator('#eventDate + input').click();
    await expect(page.locator('.flatpickr-calendar.open')).toBeVisible();
    const { umber, optionBgs } = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('div'));
      probe.style.background = 'var(--umber)';
      const umber = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const options = document.querySelectorAll('.flatpickr-calendar.open .flatpickr-monthDropdown-months option');
      return { umber, optionBgs: [...options].map((o) => getComputedStyle(o).backgroundColor) };
    });
    expect(optionBgs.length).toBeGreaterThan(0);
    for (const bg of optionBgs) expect(bg).toBe(umber);
  });

  // QA, Dec 2026: on a 1024×700 window the calendar opened below the field and
  // its last row ran past the window edge; opened above, it covered the field.
  // flatpickr picks above/below from the summed heights of the calendar's
  // children, which left out our padding and the gap under the month header
  // (~42px). And when it fits neither way, the page has to scroll a little.
  test('event date calendar fits the window and never covers the field', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    const field = page.locator('#eventDate + input');
    const results = [];
    // 300 and 340: too little room above and below, so the page must scroll
    for (const fieldTop of [80, 200, 300, 340, 360, 420, 500, 600]) {
      // instant: the page has scroll-behavior: smooth
      await field.evaluate((el, y) => window.scrollBy({ top: el.getBoundingClientRect().top - y, behavior: 'instant' }), fieldTop);
      await field.click();
      await expect(page.locator('.flatpickr-calendar.open')).toBeVisible();
      await page.waitForTimeout(250); // let the 0.18s open animation settle
      await page.evaluate(() => new Promise((resolve) => { // and any scroll
        let last = -1, still = 0;
        const tick = () => {
          if (scrollY === last) { if (++still > 5) return resolve(); } else { still = 0; last = scrollY; }
          requestAnimationFrame(tick);
        };
        tick();
      }));
      const m = await page.evaluate(() => {
        const c = document.querySelector('.flatpickr-calendar.open').getBoundingClientRect();
        const f = document.querySelector('#eventDate + input').getBoundingClientRect();
        return { cTop: c.top, cBottom: c.bottom, fTop: f.top, fBottom: f.bottom, win: innerHeight };
      });
      results.push({
        fieldTop,
        calendarOnScreen: m.cTop >= 0 && m.cBottom <= m.win,
        fieldOnScreen: m.fTop >= 0 && m.fBottom <= m.win,
        coversField: m.cBottom > m.fTop + 0.5 && m.cTop < m.fBottom - 0.5,
      });
      await page.keyboard.press('Escape');
      await expect(page.locator('.flatpickr-calendar.open')).toHaveCount(0);
    }
    for (const r of results) {
      expect(r, `field at ${r.fieldTop}px`).toEqual({ fieldTop: r.fieldTop, calendarOnScreen: true, fieldOnScreen: true, coversField: false });
    }
  });
});

test.describe('Intake form — touch devices', () => {
  const { defaultBrowserType, ...iPhone13 } = devices['iPhone 13'];
  test.use({ ...iPhone13 });

  // Regression test for a bug where flatpickr's native mobile date input
  // (which carries the "flatpickr-input" class same as the desktop altInput
  // setup) was being hidden by a leftover "#eventDate + .flatpickr-input"
  // CSS rule, leaving touch users with no way to select the event date.
  test('event date field renders a visible, fillable native date input', async ({ page }) => {
    await page.goto('/intake.html');
    const mobileDateInput = page.locator('#step2 input[type="date"]');
    await expect(mobileDateInput).toBeVisible();
    // The field refuses past dates (minDate: 'today'), so pick one next year.
    const futureDate = `${new Date().getFullYear() + 1}-06-15`;
    await mobileDateInput.fill(futureDate);
    await mobileDateInput.dispatchEvent('change');
    await expect(page.locator('#eventDate')).toHaveValue(futureDate);
  });
});

test.describe('Quote generator pre-fill', () => {
  test('populates client and schedule from URL params', async ({ page }) => {
    const days = JSON.stringify([{
      date: '2026-10-15',
      events: [{ name: 'Ceremony', dur: '3' }],
    }]);
    const params = new URLSearchParams({
      name: 'Test Client', email: 'test@example.com', phone: '555-1234',
      eventType: 'Wedding', venue: 'Test Venue', city: 'New York',
      live: 'yes', liveEvents: 'Ceremony', days,
    });
    await page.goto(`/admin/quote-generator.html?${params.toString()}`);

    await expect(page.locator('#clientName')).toHaveValue('Test Client');
    await expect(page.locator('#clientEmail')).toHaveValue('test@example.com');
    await expect(page.locator('#location')).toHaveValue('New York');
    await expect(page.locator('#customNotes')).toHaveValue(/Ceremony/);
    await expect(page.locator('.intake-prefill-banner')).toBeVisible();
    await expect(page.locator('.day-block')).toHaveCount(1);
  });

  test('skips pre-fill when name param absent', async ({ page }) => {
    await page.goto('/admin/quote-generator.html?foo=bar');
    await expect(page.locator('#clientName')).toHaveValue('');
    await expect(page.locator('.intake-prefill-banner')).toHaveCount(0);
  });
});
