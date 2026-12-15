// The logo's two dots (the visarga) sit centred over the second letter of
// "Aakaara" in the nav, hero, footer and intro, at every width, and stay there
// while the hero title's letters spread apart on scroll; also in the watermark
// on the Weddings and Couple Portraits pages.
//
// Run on its own:  npx playwright test logo-dots.spec.js --reporter=line --workers=1
const { test, expect } = require('@playwright/test');

// How far the dots' centre is from the visible centre of the second letter, in em.
// The letter's ink is measured on a canvas: its box also holds blank space.
const HOME_LOGOS = {
  nav: '.nav-logo-dots', hero: '.hero-title .v-dots', footer: '.footer-logo-dots', intro: '.intro-title .v-dots',
};
const offsets = (page, logos = HOME_LOGOS) => page.evaluate(async logos => {
  await document.fonts.load('300 100px "Cormorant Garamond"', 'Aa');
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = '300 1000px "Cormorant Garamond"';
  const a = ctx.measureText('a');
  const inkCentre = (ctx.measureText('A').width + (a.actualBoundingBoxRight - a.actualBoundingBoxLeft) / 2) / 1000;
  const out = {};
  for (const [name, sel] of Object.entries(logos)) {
    const dots = document.querySelector(sel), word = dots.parentElement;
    const style = getComputedStyle(word), size = parseFloat(style.fontSize);
    // offsetLeft ignores transforms, so read the painted boxes instead.
    const d = dots.getBoundingClientRect(), w = word.getBoundingClientRect();
    if (!w.width) continue; // the intro is gone once it has played
    const expected = inkCentre + parseFloat(style.letterSpacing) / size;
    out[name] = ((d.left + d.right) / 2 - w.left) / size - expected;
  }
  return out;
}, logos);

const expectCentred = (found, names) => {
  for (const name of names) expect(Math.abs(found[name]), `${name} dots off by ${found[name]}em`).toBeLessThan(0.03);
};

for (const width of [320, 402, 600, 768, 900, 1440]) {
  test(`dots sit over the second letter at ${width}px, also after scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height: 874 });
    await page.addInitScript(() => sessionStorage.setItem('skipIntro', '1'));
    await page.goto('/');
    await page.waitForTimeout(1000);
    expectCentred(await offsets(page), ['nav', 'hero', 'footer']);

    const spacing = () => page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('heroTitle')).letterSpacing));
    const before = await spacing();
    await page.evaluate(() => window.scrollTo({ top: 350, behavior: 'instant' }));
    await expect.poll(spacing).toBeGreaterThan(before);
    expectCentred(await offsets(page), ['nav', 'hero', 'footer']);
  });
}

for (const width of [402, 1440]) {
  test(`intro dots sit over the second letter at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 874 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    expectCentred(await offsets(page), ['intro']);
  });
}

// The big faint "Aakaara" behind the service pages' photo band (only from 1181px wide).
for (const path of ['/weddings.html', '/couple-portraits.html']) {
  for (const width of [1200, 1440, 1920]) {
    test(`${path} watermark dots sit over the second letter at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 874 });
      await page.goto(path);
      const found = await offsets(page, { watermark: '.cp-brand-watermark-dots' });
      expect(found.watermark, 'watermark is shown at this width').toBeDefined();
      expectCentred(found, ['watermark']);
    });
  }
}
