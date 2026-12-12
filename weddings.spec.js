// Weddings page (weddings.html): the service page for weddings, built like
// couple-portraits.html. Run alone:
//   npx playwright test weddings.spec.js --workers=1 --reporter=line
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const home = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const redirects = fs.readFileSync(path.join(__dirname, '_redirects'), 'utf8');
const attr = (tag, name) => (tag.match(new RegExp(`${name}="([^"]*)"`)) || [])[1];

// The home page's wedding film cards. The films section must list each one.
const weddingFilms = [...home.matchAll(/<div class="vw-card\b[^>]*data-vcat="wedding"[^>]*>/g)].map(([tag]) => ({
  slug: attr(tag, 'data-share-slug'),
  poster: attr(tag, 'data-poster'),
  title: attr(tag, 'data-title').replace(/&amp;/g, '&'),
}));

test.describe('Weddings page', () => {
  test('has its own title, address and one main heading', async ({ page }) => {
    await page.goto('/weddings.html');
    await expect(page).toHaveTitle(/Wedding/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://aakaarastudios.com/weddings');
    await expect(page.locator('h1')).toHaveCount(1);
    const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').first().textContent());
    const crumbs = ld.breadcrumb.itemListElement;
    expect(crumbs[crumbs.length - 1]).toMatchObject({ name: 'Weddings', item: 'https://aakaarastudios.com/weddings' });
  });

  test('says where coverage starts', async ({ page }) => {
    await page.goto('/weddings.html');
    await expect(page.locator('.cp-hero-meta')).toContainText('$2,500');
  });

  test('lists every wedding film from the home page, each opening its film page', async ({ page }) => {
    expect(weddingFilms.length).toBeGreaterThan(0);
    await page.goto('/weddings.html');
    await expect(page.locator('#wedding-films a.wd-film')).toHaveCount(weddingFilms.length);
    for (const film of weddingFilms) {
      const link = page.locator(`#wedding-films a.wd-film[href="/films/${film.slug}"]`);
      await expect(link, film.slug).toHaveCount(1);
      await expect(link).toContainText(film.title);
      expect(redirects, `no /films/${film.slug} route in _redirects`).toMatch(new RegExp(`^/films/${film.slug}\\s`, 'm'));
      const thumb = `thumbs${film.poster}`.replace(/\.jpg$/, '');
      await expect(link.locator('img')).toHaveAttribute('src', `/${thumb}.jpg`);
      await expect(link.locator('source')).toHaveAttribute('srcset', `/${thumb}.webp`);
    }
  });

  test('every photo it uses exists', async ({ page, request }) => {
    await page.goto('/weddings.html');
    const urls = await page.evaluate(() => {
      const found = new Set();
      document.querySelectorAll('img[src]').forEach((img) => found.add(img.getAttribute('src')));
      document.querySelectorAll('source[srcset]').forEach((s) => found.add(s.getAttribute('srcset')));
      document.querySelectorAll('style').forEach((style) => {
        for (const m of style.textContent.matchAll(/url\('(\/images\/[^']+)'\)/g)) found.add(m[1]);
      });
      return [...found];
    });
    expect(urls.length).toBeGreaterThan(20);
    for (const url of urls) {
      const res = await request.get(url);
      expect(res.status(), url).toBe(200);
      expect(Number(res.headers()['content-length'] || 0), `${url} is over 2 MB`).toBeLessThan(2_100_000);
    }
  });

  test('the booking button opens the home inquiry form without the intro', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/weddings.html');
    await page.locator('.cp-hero .cp-cta-primary').click();
    await page.waitForURL(/index\.html#contact$/);
    await expect.poll(() => page.evaluate(() => {
      const top = document.getElementById('contact').getBoundingClientRect().top;
      return !document.body.classList.contains('intro-active') && top > -10 && top < 200;
    }), { timeout: 15_000 }).toBe(true);
  });

  // The home page restores the visitor's old scroll position two frames after it
  // starts. If the page has finished loading by then (fast connection, cached
  // files), the browser has already jumped to #contact, and the restore used to
  // send visitors back to the top. Holding the home page's frames until after
  // load makes that happen every time.
  test('the booking button lands on the form even when the home page loads first', async ({ page }) => {
    await page.addInitScript(() => {
      if (!location.pathname.endsWith('/index.html')) return;
      const raf = window.requestAnimationFrame.bind(window);
      const held = [];
      let released = false;
      window.requestAnimationFrame = (cb) => {
        if (released) return raf(cb);
        held.push(cb);
        return -held.length;
      };
      window.addEventListener('load', () => setTimeout(() => {
        released = true;
        held.splice(0).forEach((cb) => raf(cb));
      }, 300));
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/weddings.html');
    await page.locator('.cp-hero .cp-cta-primary').click();
    await page.waitForURL(/index\.html#contact$/);
    await page.waitForLoadState('load');
    await page.waitForTimeout(2000);
    const top = await page.evaluate(() => document.getElementById('contact').getBoundingClientRect().top);
    expect(top).toBeGreaterThan(-10);
    expect(top).toBeLessThan(200);
  });

  test('fits a phone screen without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/weddings.html');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  for (const width of [769, 1180]) {
    test(`the page title takes at most three lines on a ${width}px tablet`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('/weddings.html');
      await page.evaluate(async () => { await document.fonts.ready; });
      const lines = await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('.cp-hero-text h1'));
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      });
      expect(lines).toBeLessThanOrEqual(3);
    });
  }
});

test.describe('Links to the Weddings page from the home page', () => {
  test('nav, footer and the Weddings service card link to it', async ({ page }) => {
    await page.goto('/index.html#contact');
    await expect(page.locator('#navLinks a[href="/weddings.html"]')).toHaveText('Weddings');
    await expect(page.locator('.footer-col a[href="weddings.html"]')).toHaveText('Weddings');
    await expect(page.locator('.sov-grid a[href="weddings.html#wedding-gallery"]')).toHaveText('View Work');
    await expect(page.locator('.sov-grid a[href="weddings.html#wedding-experience"]')).toHaveText('The Experience');
  });

  test('going there and back keeps the home intro skipped', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/index.html#contact');
    await page.locator('#navLinks a[href="/weddings.html"]').click();
    await page.waitForURL(/weddings\.html$/);
    expect(await page.evaluate(() => sessionStorage.getItem('skipIntro'))).toBe('1');
    await page.locator('.back-btn').click();
    await page.waitForURL(/index\.html$/);
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => document.body.classList.contains('intro-active'))).toBe(false);
  });

  // The ☰ menu takes over at 1080px and below; above it the eight links must
  // stay on one row and clear the logo (they tighten from 1081px to 1199px).
  for (const width of [1081, 1200, 1280]) {
    test(`the nav links fit on one row beside the logo at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/index.html#contact');
      const row = await page.evaluate(() => {
        const links = [...document.querySelectorAll('#navLinks > a')].filter((a) => a.offsetParent);
        const boxes = links.map((a) => a.getBoundingClientRect());
        return {
          count: links.length,
          rows: new Set(boxes.map((b) => Math.round(b.top + b.height / 2))).size,
          left: Math.min(...boxes.map((b) => b.left)),
          right: Math.max(...boxes.map((b) => b.right)),
          logoRight: document.querySelector('.nav-logo').getBoundingClientRect().right,
        };
      });
      expect(row.count).toBe(8);
      expect(row.rows).toBe(1);
      expect(row.left - row.logoRight).toBeGreaterThanOrEqual(40);
      expect(row.right).toBeLessThanOrEqual(width);
    });
  }
});

test.describe('Weddings photos', () => {
  test('every photo loads a small copy, with the original kept as a fallback', async ({ page, request }) => {
    await page.goto('/weddings.html');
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
    await page.goto('/weddings.html');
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
    await page.goto('/weddings.html');
    await page.waitForLoadState('networkidle');
    const urls = (await backgrounds(page)).map(([, url]) => url);
    expect(urls, 'every background picture on the page').toHaveLength(3);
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
    expect(urls).toContain('/thumbs/full/images/weddings/abhinav-megha/1.webp');
    expect(requested, 'the title photo original is not downloaded').not.toContain('/images/weddings/abhinav-megha/1.jpg');
  });

  test('on a retina laptop the wide band pictures keep their originals', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto('/weddings.html');
    const bg = Object.fromEntries(await backgrounds(page));
    expect(bg['cp-marquee-core::before']).toMatch(/^\/images\/.+\.jpg$/);
    expect(bg['cp-includes-visual']).toMatch(/^\/images\/.+\.jpg$/);
    await context.close();
  });
});

