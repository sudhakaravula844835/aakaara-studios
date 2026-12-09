// Client proposal pages: /proposals/<slug> (template + proposal.json) and the
// admin Proposal Builder that writes those files.
const { test, expect } = require('@playwright/test');

const SAMEEKSHA = '/proposals/proposal.html?p=sameeksha-aman-38m42aw98j';

test.beforeEach(async ({ page }) => {
  await page.route('https://**', route => route.abort());
});

async function preview(page, data) {
  await page.goto('/proposals/proposal.html?preview');
  await page.evaluate(d => localStorage.setItem('aakaaraProposalPreview', JSON.stringify({ slug: 'test', data: d })), data);
  await page.reload();
  await expect(page.locator('h1')).toBeVisible();
}

test('a full wedding proposal renders every section from its file', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(SAMEEKSHA);
  await expect(page.locator('h1')).toHaveText('Sameeksha & Aman');
  await expect(page.locator('.hero .sub')).toHaveText('Three days, five ceremonies, one story');
  await expect(page.locator('.facts')).toContainText('23 hours');
  await expect(page.locator('.chapter')).toHaveCount(5);
  await expect(page.locator('.day')).toHaveCount(3);
  await expect(page.locator('.film')).toHaveCount(5);
  await expect(page.locator('.films h2')).toHaveText('Five films');
  await expect(page.locator('.count')).toHaveText('750');
  await expect(page.locator('.extra')).toHaveCount(2);
  await expect(page.locator('.sum')).toContainText('3 films, 1–2 min each');
  await expect(page.locator('.sum .tot')).toContainText('$10,000');
  // Chips: the Mehendi gets its own film; the Pelli gets the documentary, livestream and drone.
  await expect(page.locator('.chapter').nth(0).locator('.gets')).toHaveText(/Event film, 1–2 min\s*100 photographs/);
  await expect(page.locator('.chapter').nth(3).locator('.gets li')).toHaveText(['Documentary film', '250 photographs', 'Drone, where permitted', 'Livestream']);
  const broken = await page.evaluate(async () => {
    document.querySelectorAll('img').forEach(i => { i.loading = 'eager'; });
    await Promise.all([...document.images].map(i => i.decode().catch(() => {})));
    return [...document.images].filter(i => !i.naturalWidth).map(i => i.getAttribute('src'));
  });
  expect(broken).toEqual([]);
  expect(errors).toEqual([]);
});

test('one event: no day strip, no films, wording in the singular', async ({ page }) => {
  await preview(page, {
    names: 'Priya & Karthik', label: 'Maternity session proposal', occasion: 'a maternity session',
    events: [{ date: '2027-04-18', name: 'Maternity session', start: '16:30', end: '18:30', photos: 40 }],
    price: 650, delivery: '2 weeks after the session',
  });
  await expect(page.locator('.hero .sub')).toHaveText('A maternity session');
  await expect(page.locator('.chapters h2, section h2').first()).toHaveText('Your day');
  await expect(page.locator('.days')).toHaveCount(0);
  await expect(page.locator('.films')).toHaveCount(0);
  await expect(page.locator('.extras')).toHaveCount(0);
  await expect(page.locator('.split')).toHaveCount(0);
  await expect(page.locator('.facts')).toContainText('18 Apr');
  await expect(page.locator('.facts')).toContainText('photo coverage');
  await expect(page.locator('.sum')).toContainText('2 hours · 1 event');
  await expect(page.locator('.time')).toHaveText('4:30 PM');
  // Photos come from the maternity set in the library.
  await expect(page.locator('.chapter img').first()).toHaveAttribute('src', /\/proposals\/library\/maternity-/);
});

test('two events: the photo set follows the event name, and an expired proposal says so', async ({ page }) => {
  await preview(page, {
    names: 'Anu & Ravi', validUntil: '2020-01-01',
    events: [
      { date: '2027-06-12', name: 'Haldi', start: '09:00', end: '12:00', photos: 120 },
      { date: '2027-06-13', name: 'Wedding', start: '22:00', end: '01:00', photos: 300 },
    ],
    films: [{ name: 'Highlight film', min: 4, max: 5, feature: true, covers: 'all' }],
    price: 5200,
  });
  await expect(page.locator('.hero .sub')).toHaveText('Two days, two events, one story');
  await expect(page.locator('.facts')).toContainText('12 – 13 Jun');
  await expect(page.locator('.facts')).toContainText('6 hours'); // 3 + 3 past midnight
  await expect(page.locator('.chapter').nth(0).locator('img').first()).toHaveAttribute('src', /haldi-4/);
  await expect(page.locator('.chapter').nth(1).locator('img').first()).toHaveAttribute('src', /pelli-banner/);
  await expect(page.locator('.films h2')).toHaveText('One film');
  await expect(page.locator('.expired')).toContainText('held until 1 January 2020');
  await expect(page.locator('.cta')).toHaveText('Ask for an updated proposal');
});

test('an unknown link shows a friendly message', async ({ page }) => {
  await page.goto('/proposals/proposal.html?p=nobody-here');
  await expect(page.locator('h1')).toHaveText('This proposal isn’t here');
});

test('the builder fills a proposal from the quote generator and previews it', async ({ page }) => {
  await page.goto('/admin/quote-generator.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.day-block')).toHaveCount(1);
  await page.locator('#clientName').fill('Meera & Arjun');
  await page.locator('#clientEmail').fill('meera@example.com');
  await page.locator('#venueName').fill('The Pierre Hotel');
  await page.locator('#eventType').selectOption('Wedding');
  await page.locator('#pricingModel').selectOption('flat');
  await page.locator('#flatRate').fill('7000');
  await page.locator('[data-field="date"]').evaluate(input => {
    if (input._flatpickr) input._flatpickr.setDate('2027-05-20', true);
    else { input.value = '2027-05-20'; input.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.locator('[data-field="eventName"]').fill('Sangeet');
  await page.locator('[data-field="eventDuration"]').fill('4 hours');
  await page.locator('[data-field="eventNotes"]').fill('7:00 PM – 11:00 PM');
  await page.locator('[data-field="eventPhotos"]').fill('200');
  await page.locator('#delDrone').check();
  await page.locator('#travelType').selectOption('fixed');
  await page.locator('#travelAmount').fill('500');
  await page.locator('#validity').fill('Valid for 14 days');
  await page.locator('#extraNotes').fill('Venue parking to be provided for the team.');
  await page.locator('#proposalPageBtn').click();

  await expect(page).toHaveURL(/proposal-builder\.html$/);
  await expect(page.locator('#names')).toHaveValue('Meera & Arjun');
  await expect(page.locator('#price')).toHaveValue('7500');
  // Client information and the event schedule look and fill like the quote generator.
  await expect(page.locator('#clientEmail')).toHaveValue('meera@example.com');
  await expect(page.locator('#venueName')).toHaveValue('The Pierre Hotel');
  await expect(page.locator('#eventType')).toHaveValue('Wedding');
  await expect(page.locator('#days .day-block')).toHaveCount(1);
  await expect(page.locator('#days .day-label')).toHaveText('Day 1');
  await expect(page.locator('#days [data-d="date"]')).toHaveValue('2027-05-20');
  await expect(page.locator('#days [data-event-item]')).toHaveCount(1);
  await expect(page.locator('#days [data-k="start"]')).toHaveValue('19:00');
  await expect(page.locator('#days [data-d="total"]')).toHaveValue('4');
  await expect(page.locator('#days .day-photo-total')).toHaveText('Day photos: 200');
  await expect(page.locator('#slug')).toHaveValue(/^meera-arjun-[a-z0-9]{10}$/);
  await expect(page.locator('#drone')).toBeChecked();

  const frame = page.frameLocator('#preview');
  await expect(frame.locator('h1')).toHaveText('Meera & Arjun');
  await expect(frame.locator('.extra h3')).toHaveText('Drone coverage');

  // Price breakdown, add-ons, terms and expiry come across from the quote.
  await expect(frame.locator('.total')).toHaveText('$7,500');
  await expect(frame.locator('.sums')).toContainText('Package rate, all-inclusive coverage');
  await expect(frame.locator('.sums')).toContainText('Travel & accommodation');
  await expect(frame.locator('.sums')).toContainText('$150/hour');
  // Package pricing comes across from the quote, with its summary as in the quote generator.
  await expect(page.locator('#pricingModel')).toHaveValue('flat');
  await expect(page.locator('#flatRate')).toHaveValue('7000');
  await expect(page.locator('#travelAmount')).toHaveValue('500');
  await expect(page.locator('#price')).not.toBeEditable();
  await expect(page.locator('#pricingPreview .pr-row')).toHaveText([/Package Rate\s*\$7,000/, /Travel & Accommodation\s*\$500/]);
  await expect(page.locator('#pricingPreview .pr-val')).toHaveText('$7,500');
  const terms = frame.locator('.tlist dt');
  await expect(terms).toContainText(['Proposal valid until', 'Delivery timeline', 'Payment details', 'Data handling & RAW delivery', 'Final deliverables & online gallery', 'Other terms']);
  await expect(frame.locator('.tlist')).toContainText('Venue parking to be provided for the team.');
  await expect(frame.locator('.held')).toContainText('held for you until');
  // Additional Terms come across as in the quote.
  await expect(page.locator('#paymentTerm')).toBeChecked();
  await expect(page.locator('#validity')).toHaveValue('Valid for 14 days');
  await expect(page.locator('#extraNotes')).toHaveValue('Venue parking to be provided for the team.');
  await expect(page.locator('#terms .item')).toHaveCount(0);

  // Editing the package price redraws the total.
  await page.locator('#flatRate').fill('8000');
  await expect(page.locator('#price')).toHaveValue('8500');
  await expect(frame.locator('.total')).toHaveText('$8,500');

  // Hourly: each day's hours from the schedule × the rate.
  await page.locator('#pricingModel').selectOption('hourly');
  await page.locator('#hourlyRate').fill('400');
  await expect(page.locator('#pricingPreview .pr-row').first()).toHaveText(/May 20: 4 hrs × \$400\s*\$1,600/);
  await expect(page.locator('#price')).toHaveValue('2100');
  await expect(frame.locator('.total')).toHaveText('$2,100');
  await expect(frame.locator('.sums')).toContainText('May 20 · 4 hours × $400');
  // A paid extra line adds to the total.
  await page.locator('#addBreakdown').click();
  await page.locator('#breakdown [data-k="0"]').fill('Livestream');
  await page.locator('#breakdown [data-k="1"]').fill('$300');
  await expect(page.locator('#price')).toHaveValue('2400');

  // Adding an event makes it a two-event page, and adds its day to the hourly price.
  await page.locator('#addDay').click();
  const day2 = page.locator('#days .day-block').nth(1);
  await expect(day2.locator('.day-label')).toHaveText('Day 2');
  await day2.locator('[data-d="date"]').fill('2027-05-21');
  await day2.locator('[data-k="name"]').fill('Reception');
  await day2.locator('[data-k="start"]').fill('18:00');
  await day2.locator('[data-k="end"]').fill('23:00');
  await expect(page.locator('#price')).toHaveValue('4400');
  await expect(frame.locator('.chapter')).toHaveCount(2);
  await expect(frame.locator('.hero .sub')).toHaveText('Two days, two ceremonies, one story');

  // A second event on the same day stays in that day block.
  await day2.locator('[data-act="addEvent"]').click();
  await day2.locator('[data-event-item]').nth(1).locator('[data-k="name"]').fill('Baraat');
  await expect(frame.locator('.chapter')).toHaveCount(3);
  await day2.locator('[data-act="removeEvent"]').nth(1).click();
  await expect(frame.locator('.chapter')).toHaveCount(2);

  // Removing day 1 keeps the second day's details, renumbered.
  await page.locator('#days .day-block').nth(0).locator('[data-act="removeDay"]').click();
  await expect(page.locator('#days .day-label')).toHaveText('Day 1');
  await expect(page.locator('#days [data-k="name"]')).toHaveValue('Reception');
  await expect(frame.locator('.chapter h3')).toHaveText(['Reception']);

  const file = JSON.parse(await page.locator('#json').inputValue());
  expect(file.names).toBe('Meera & Arjun');
  expect(file.events).toHaveLength(1);
  expect(file.events[0].date).toBe('2027-05-21');
  // Private client details stay out of the public proposal file.
  expect(JSON.stringify(file)).not.toContain('meera@example.com');
  expect(JSON.stringify(file)).not.toContain('Pierre');
  expect(file.price).toBe(2800);
  expect(file.pricing).toMatchObject({ model: 'hourly', hourlyRate: 400 });

  // Custom: type the price; the check says when the lines don't add up.
  await page.locator('#pricingModel').selectOption('custom');
  await page.locator('#price').fill('9000');
  await expect(frame.locator('.total')).toHaveText('$9,000');
  await expect(page.locator('#breakdownCheck')).toHaveText('The lines add up to $2,800, but the price is $9,000.');
});

test('deliverables add films, extras, add-ons and terms, as in the quote generator', async ({ page }) => {
  await page.goto('/admin/proposal-builder.html');
  await page.evaluate(() => localStorage.removeItem('aakaaraProposalBuilder'));
  await page.reload();
  const frame = page.frameLocator('#preview');
  await page.locator('#names').fill('Meera & Arjun');
  const day = page.locator('#days .day-block').first();
  await day.locator('[data-d="date"]').fill('2027-05-20');
  await day.locator('[data-k="name"]').fill('Wedding');
  await day.locator('[data-k="start"]').fill('08:00');
  await day.locator('[data-k="end"]').fill('16:00');
  await page.locator('#hourlyRate').fill('400');
  await expect(page.locator('#price')).toHaveValue('3200');

  // A new proposal starts with the quote generator's defaults.
  await expect(page.locator('#delEdited')).toBeChecked();
  await expect(page.locator('#delGallery')).toBeChecked();
  await expect(page.locator('#delAddlHours')).toBeChecked();
  await expect(page.locator('#dataHandling')).toHaveValue(/two external SSDs/);
  await expect(frame.locator('.tlist dt')).toContainText(['Payment details', 'Data handling & RAW delivery', 'Final deliverables & online gallery']);
  await expect(frame.locator('.sums')).toContainText('$150/hour');

  // Film boxes add and remove films.
  await page.locator('#delHighlight').check();
  await expect(page.locator('#films [data-k="name"]')).toHaveValue('Highlight film');
  await expect(frame.locator('.film')).toHaveCount(1);
  await page.locator('#delHighlight').uncheck();
  await expect(page.locator('#films .item')).toHaveCount(0);
  await expect(frame.locator('.films')).toHaveCount(0);

  // RAW images and the second shooter show on the page.
  await page.locator('#delRaw').check();
  await expect(frame.locator('.sums')).toContainText('RAW images');
  await page.locator('#delSecondShooter').check();
  await expect(frame.locator('.extra h3')).toHaveText(['Second photographer']);

  // Livestream: no fee = quoted separately; a fee is added to the price.
  await page.locator('#live').check();
  await expect(page.locator('#delLiveFee')).toBeVisible();
  await expect(frame.locator('.sums')).toContainText('Fee quoted separately');
  await page.locator('#delLiveFee').fill('300');
  await expect(page.locator('#price')).toHaveValue('3500');
  await expect(frame.locator('.total')).toHaveText('$3,500');

  // A charged engagement session with a fee is added too.
  await page.locator('#delEngagement').check();
  await page.locator('#delEngagementPricing').selectOption('charged');
  await page.locator('#delEngagementFee').fill('500');
  await expect(page.locator('#price')).toHaveValue('4000');
  await page.locator('#delRush').check();
  await expect(frame.locator('.sums')).toContainText('Rush / priority delivery');

  // The lists below show only what was added by hand.
  await expect(page.locator('#addons .item')).toHaveCount(0);
  const file = JSON.parse(await page.locator('#json').inputValue());
  expect(file.deliverables).toMatchObject({ raw: true, second: true, liveFee: 300, engagement: true, engagementFee: 500, rush: true });
  expect(file.priceBreakdown).toEqual([
    ['May 20 · 8 hours × $400', '$3,200'], ['Livestream', '$300'], ['Engagement / pre-wedding session', '$500'],
  ]);
});

test('a proposal made before the deliverables section comes back out of the builder unchanged', async ({ page, request }) => {
  const original = await (await request.get('/proposals/clients/sameeksha-aman-38m42aw98j/proposal.json')).json();
  await page.goto('/admin/proposal-builder.html');
  await page.locator('#json').evaluate((el, v) => { el.closest('details').open = true; el.value = v; }, JSON.stringify(original));
  await page.locator('#applyJson').click();
  await expect(page.locator('#status')).toHaveText('Applied.');
  await expect(page.locator('#delTeaser')).toBeChecked();
  await expect(page.locator('#delDoc')).toBeChecked();
  await expect(page.locator('#drone')).toBeChecked();
  await expect(page.locator('#live')).toBeChecked();
  const sort = v => Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])])) : v;
  expect(sort(JSON.parse(await page.locator('#json').inputValue()))).toEqual(sort(original));
});

test('additional terms: validity sets the held-until date, extra notes become "Other terms"', async ({ page }) => {
  await page.goto('/admin/proposal-builder.html');
  await page.evaluate(() => localStorage.removeItem('aakaaraProposalBuilder'));
  await page.reload();
  const frame = page.frameLocator('#preview');
  await page.locator('#names').fill('Meera & Arjun');
  await page.locator('#quoteDate').fill('2027-01-10');
  await page.locator('#validity').fill('Valid for 14 days');
  await expect(page.locator('#validUntil')).toHaveValue('2027-01-24');
  await page.locator('#extraNotes').fill('Venue parking for the team.');
  await expect(frame.locator('.tlist dt').last()).toHaveText('Other terms');
  await expect(frame.locator('.tlist')).toContainText('Venue parking for the team.');
  await expect(frame.locator('.tlist dt')).toContainText(['Payment details']);
  await page.locator('#paymentTerm').uncheck();
  await expect(frame.locator('.tlist')).not.toContainText('Payment details');
  const file = JSON.parse(await page.locator('#json').inputValue());
  expect(file.validity).toBe('Valid for 14 days');
  expect(file.terms.at(-1)).toEqual({ title: 'Other terms', text: 'Venue parking for the team.' });
});
