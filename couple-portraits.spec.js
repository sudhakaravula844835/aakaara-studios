// Couple Portraits page (couple-portraits.html) on a tablet, 769–1180px wide,
// where its two-column bands stack. Run alone:
//   npx playwright test couple-portraits.spec.js --workers=1 --reporter=line
const { test, expect } = require('@playwright/test');

// Both ends of the tablet range, and an iPad in portrait and landscape between.
const tabletWidths = [769, 820, 1024, 1180];

async function open(page, width) {
  await page.setViewportSize({ width, height: 1000 });
  await page.goto('/couple-portraits.html');
  await page.evaluate(async () => { await document.fonts.ready; });
}

test.describe('Couple Portraits page on a tablet', () => {
  for (const width of tabletWidths) {
    test(`the "What's included" photo shows below the text, with its note on it, at ${width}px`, async ({ page }) => {
      await open(page, width);
      const box = await page.evaluate(() => {
        const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
        const text = rect('.cp-includes-copy');
        const photo = rect('.cp-includes-visual');
        const note = rect('.cp-includes-note');
        return {
          textBottom: text.bottom,
          photoHeight: photo.height,
          photoBottom: photo.bottom,
          noteTop: note.top,
          noteBottom: note.bottom,
        };
      });
      expect(box.photoHeight, 'photo height').toBeGreaterThanOrEqual(200);
      expect(box.noteTop, 'note top, against the bottom of the text').toBeGreaterThanOrEqual(box.textBottom);
      expect(box.noteBottom, 'note bottom, against the bottom of the photo').toBeLessThanOrEqual(box.photoBottom);
    });

    test(`the page title takes at most three lines at ${width}px`, async ({ page }) => {
      await open(page, width);
      const lines = await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('.cp-hero-text h1'));
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      });
      expect(lines).toBeLessThanOrEqual(3);
    });

    test(`the experience heading and the line under it fit the screen at ${width}px`, async ({ page }) => {
      await open(page, width);
      const edges = await page.evaluate(() => ['.ae-heading', '.ae-sub'].map((selector) => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector(selector));
        const { left, right } = range.getBoundingClientRect();
        return { selector, left: Math.round(left), right: Math.round(right) };
      }));
      for (const { selector, left, right } of edges) {
        expect.soft(left, `${selector} left edge`).toBeGreaterThanOrEqual(0);
        expect.soft(right, `${selector} right edge`).toBeLessThanOrEqual(width);
      }
    });
  }
});

test.describe('Couple Portraits photos', () => {
  test('every photo loads a small copy, with the original kept as a fallback', async ({ page, request }) => {
    await page.goto('/couple-portraits.html');
    const photos = await page.evaluate(() => [...document.querySelectorAll('img:not(picture img)')].map((img) => ({
      src: img.getAttribute('src'),
      full: img.dataset.full,
    })));
    expect(photos.length).toBeGreaterThan(20);
    for (const { src, full } of photos) {
      expect(src, `${src} should be a /thumbs/ copy`).toMatch(/^\/thumbs\/images\/.+\.webp$/);
      expect(full, `${src} keeps its original`).toBe(src.replace(/^\/thumbs/, '').replace(/\.webp$/, '.jpg'));
      const res = await request.get(src);
      expect(res.status(), src).toBe(200);
      expect((await res.body()).length, `${src} is over 500 KB`).toBeLessThan(500_000);
    }
  });

  test('a photo whose copy is missing shows the original instead', async ({ page }) => {
    await page.route('**/thumbs/**', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/couple-portraits.html');
    const tile = page.locator('.work-item img').first();
    await tile.scrollIntoViewIfNeeded();
    await expect.poll(() => tile.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    expect(await tile.evaluate((img) => img.currentSrc)).toContain('/images/');
  });

  // CSS background pictures (not <img>): every one loads a 1000px /thumbs/ copy except
  // the full-width title photo, which fills screens up to 2560px and so loads a
  // full-size WebP (/thumbs/full/), with the JPEG for browsers without image-set
  // type(). Retina laptops and
  // tablets keep the originals of the two wide band pictures so they stay sharp.
  const backgrounds = (page) => page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      for (const pseudo of [null, '::before']) {
        const m = getComputedStyle(el, pseudo).backgroundImage.match(/url\("?(?:https?:\/\/[^/]+)?(\/[^")]+)"?\)/);
        if (m && !m[1].startsWith('/data:')) out.push([(el.className || el.tagName) + (pseudo || ''), m[1]]);
      }
    }
    return out;
  });

  test('background pictures load small copies; the title photo a full-size WebP', async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const requested = [];
    page.on('request', (req) => requested.push(new URL(req.url()).pathname));
    await page.goto('/couple-portraits.html');
    await page.waitForLoadState('networkidle');
    const urls = (await backgrounds(page)).map(([, url]) => url);
    expect(urls, 'every background picture on the page').toHaveLength(9);
    for (const url of urls) {
      expect(url, `${url} should be a /thumbs/ copy`).toMatch(/^\/thumbs\/(full\/)?images\/.+\.webp$/);
      const res = await request.get(url);
      expect(res.status(), url).toBe(200);
      const size = (await res.body()).length;
      if (url.startsWith('/thumbs/full/')) {
        const original = await request.get(url.replace('/thumbs/full', '').replace(/\.webp$/, '.jpg'));
        expect(size, `${url} is not smaller than its original`).toBeLessThan((await original.body()).length);
      } else {
        expect(size, `${url} is over 500 KB`).toBeLessThan(500_000);
      }
    }
    expect(urls).toContain('/thumbs/full/images/couple-portraits/sachin-poojitha/2.webp');
    expect(requested, 'the title photo original is not downloaded').not.toContain('/images/couple-portraits/sachin-poojitha/2.jpg');
  });

  test('on a retina laptop the wide band pictures keep their originals', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto('/couple-portraits.html');
    const bg = Object.fromEntries(await backgrounds(page));
    expect(bg['cp-marquee-core::before']).toMatch(/^\/images\/.+\.jpg$/);
    expect(bg['cp-includes-visual']).toMatch(/^\/images\/.+\.jpg$/);
    await context.close();
  });
});

