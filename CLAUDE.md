The user provided the text inline rather than a file path. I'll apply the compression rules directly per the skill.

# CLAUDE.md

Guidance for Claude Code (claude.ai/code) when working with this repo.

## Site Overview

Aakaara Studios NYC — static photography portfolio. No build step, no framework. Pure HTML/CSS/JS on Netlify.

- **URL**: https://www.aakaarastudios.com/
- **Deployment**: Netlify (auto-deploy from repo root)
- **Tech stack**: HTML5, CSS3, Vanilla JS (ES6+), HLS.js, Flatpickr, Formspree

## Running the Site Locally

```bash
# Any static file server works. Examples:
npx serve .
python3 -m http.server 8080
```

Open `http://localhost:8080`. Site **must** be served (not opened as `file://`) — image paths use absolute roots (`/images/...`).

## Running Tests

```bash
npm test           # All tests (unit + e2e)
npm run test:unit  # Vitest unit tests only
npm run test:e2e   # Playwright e2e tests only
```

Test files: `gallery.spec.js`, `location-guide.test.js`, `mobile.integration.spec.js`

## Deployment

```toml
# netlify.toml
[build]
  command = "echo 'Static site — no build needed'"
  publish = "."
```

**`_redirects`**:
```
/the-experience.html   /couple-portraits.html   301
/*                     /404.html                404
```

## File Structure

### Root-level files

| File | Purpose |
|------|---------|
| `index.html` | Main site (intro → hero → portfolio → films → about → services → testimonials → contact → footer) |
| `couple-portraits.html` | Gallery page for couple portraits |
| `weddings.html` | Weddings page (hero → films → how it works → what's included → wedding photos), built like `couple-portraits.html`: standalone, inline CSS |
| `404.html` / `thank-you.html` | Utility pages |
| `styles.css` | All styles (~5,300 lines) |
| `Script.js` | All JS for `index.html` (~4,800 lines) |
| `favicon.svg` | Site logo SVG favicon |
| `package.json` | Dev deps: Vitest, Playwright |
| `playwright.config.js` / `vitest.config.mjs` | Test config |

### Directories

| Directory | Purpose |
|-----------|---------|
| `/images/` | Photography assets by category (see Image Directory below) |
| `/templates/` | Reusable `header.html`, `footer.html`, `include.js` loader |
| `/tools/` | Utility pages: business cards, Instagram DP, carousel templates |
| `/admin/` | Internal dashboard, quote generator, contract generator |
| `/docs/` | Planning docs and brainstorm notes |
| `/build/` | Python/Ruby build and image optimization scripts |

### Templates (`/templates/`)

`include.js` fetches + injects `header.html` / `footer.html` before `Script.js`. Sub-pages use to avoid markup duplication.

### Tools (`/tools/`)

| File | Purpose |
|------|---------|
| `business-card.html` | Dark cinematic business card |
| `business-card-print.html` | Print-to-PDF version |
| `generate-card-pdf.py` | reportlab-based PDF generator |
| `insta-carousel.html` | Instagram carousel animation tool |
| `insta-dp.html` | Instagram DP editor |
| `dp dark and moody.html` | Dark profile picture tool |

### Admin (`/admin/`)

| File | Purpose |
|------|---------|
| `dashboard.html` / `dashboard.js` / `dashboard.css` | Quote management dashboard (localStorage-based) |
| `quote-generator.html` / `.js` / `.css` | Quote creation form with PDF export |
| `contract-generator.html` | HTML contract builder |

### Image Directory

```
/images/
├── about/
├── conceptual/        (9 sub-folders)
├── couple-portraits/  (13 sub-folders)
├── engagement/        (3 sub-folders)
├── first-birthday/    (3 sub-folders)
├── graduation/        (4 sub-folders)
├── house-warming/     (4 sub-folders)
├── maternity/         (3 sub-folders)
├── nyc/               (location guides)
└── video-covers/      (7 sub-folders)
```

Each project folder uses numbered images: `1.jpg`, `2.jpg`, … `N.jpg`.

## Architecture & Key Patterns

### Gallery System

Gallery items in `index.html` use data attrs — no server logic:

```html
<a class="gallery-item" data-folder="/images/weddings/pooja-amit" data-count="10" data-ext="jpg" onclick="openSwGallery(this); return false;">
```

`Script.js` builds URLs as `${folder}/${1..count}.${ext}`. Cover defaults to `folder/1.jpg` unless `data-cover` set. Lazy-loaded via `IntersectionObserver`.

All gallery items require: `data-cat`, `data-title`, `data-type`, `data-folder`, `data-count`. Optional: `data-ext` (default: `jpg`), `data-cover`.

### Cinematic Gallery Viewer (`openSwGallery`)

Defined in IIFE in `Script.js`, exposed as `window.openSwGallery`. Handles swipe, keyboard nav, filmstrip dock, parallax. Called from inline `onclick` on every gallery item.

### Ethereal Coverflow Carousel (`EtherealCarousel` class)

Portfolio + video grids wrapped in `.ethereal-carousel`, driven by `EtherealCarousel` class. The carousel:
- Positions cards via JS `transform` (not CSS grid) using `data-ec-offset` attrs (`"0"` = center, `"1"`/`"-1"` = sides, `"hidden"` = offscreen)
- `portfolioCarousel` and `videoCarousel` are global `let` vars reset when filters change via `filterGallery()` / `filterVideos()`
- Falls back to native scroll for `prefers-reduced-motion` users

### Cinematic Services Scroll Stack (`#services`)

`.cs-wrapper` is `700vh` tall (intentional, all screen sizes). `.cs-sticky-zone` is `position: sticky; top: 0; height: 100vh`. JS reads `scrollY` vs `wrapTop`, translates each `.cs-panel` via `translateY()` for slide-over wipe. Videos are HLS streams via `hls.js` with image/gradient fallback chain.

### Services Orbit (`#services-overview`, desktop only)

**Phones are switched off (2026-11-22, user's choice):** `syncMode()` calls `setMode(!compact.matches, false)`, so phones get the services list like tablets. The phone ring code and CSS below are kept; to bring it back, restore `setMode(!compact.matches || phone.matches, phone.matches)` and un-skip the phone ring tests in `services-spiral.cases.js`.

On desktop (≥1200px, fine pointer) and phones (≤599px wide, or a landscape phone ≤959×500) `Script.js` adds `.sov-orbit-on` (phones also `.sov-orbit-phone`): the section becomes one screen tall and shows `.sov-orbit` — a copy of the **first** spiral on `animation_spatial_gallery.html` (same five video cards: Weddings, Engagement, Pre-wedding, Celebrations, Conceptual; same paths, field pan, spring and wheel capture). **Phones show a looping ring instead** (2026-11-21): five portrait cards stand on a circle seen slightly from above; the front card faces you, the others turn away round the ring and the far ones show their backs, faded. A sideways swipe turns one card and it loops (past card 5 comes card 1); vertical or diagonal swipes and the mouse wheel never turn it. Previous/Next (never disabled) and the live `01 / 05` counter stay, and only the front card shows its words. When the section arrives, the cards fade in while the ring turns into place. It drifts round on its own in a slow, steady circle (since 2026-11-22; one full turn in ~25 s, `DRIFT_CARDS_PER_S` 0.2), starting ~1 s after the turn-in; the front card's film keeps playing while it drifts; a swipe, tap or button holds it 8 s; never with reduced motion, a hidden page, or keyboard focus inside the section. On phones it no longer matches the study page. Heading: "Five Ways We Tell *Your Story*" (the accent phrase never wraps). The services list (`.container`) is hidden there. Tablets keep the 2-column grid of five services (Maternity removed 2026-11-19).

- Phone ring: `ringProps()`, `cardOffset()` (shortest way round) and `cardAt()` in `Script.js`; progress is unbounded on phones and folded back to 0–4 when switching to desktop. Radius and tilt are set in the phone CSS (`--sov-orbit-ring-radius/-tilt`). No `preserve-3d` on the phone field, because Chrome painted translucent cards over the front card: each card carries the whole ring transform itself (`translateZ(-r) rotateX(-tilt) rotateY(angle) translateZ(r)`) and depth-ranked z-index orders them. Entry turn-in: `turnIn()`; drift: `autoTick()` moves `targetProgress` a little each frame and parks the spring there with `jumpTo()`, so the ring never counts as `turning` (`DRIFT_CARDS_PER_S`, `DRIFT_START_MS`, `AUTO_IDLE_MS`); phone tests set `window.__sovNoDrift` to hold it still, except the drift's own tests. `installSpiralTouch({ axis: 'x', wrap: true })` takes only mostly-sideways swipes and has no ends, and the section has `touch-action: pan-y`. The heading clears the 76px nav (96px landscape). The controls are a `div[role=group]` (the global `nav` rule styles the fixed header). The touch helper ignores only controls *inside* the section (`<main tabindex="-1">` would match every touch). The back-to-top button hides over the orbit (`.over-orbit`) so it doesn't cover Next.

- Keep it in step with the study page: the `SERVICES ORBIT` IIFE in `Script.js` copies the study's desktop code, and the `SERVICES ORBIT` CSS block copies its values. Deliberate differences: cards are 28rem (`--sov-orbit-card-w`, 80% of the study's 35rem) so turning cards overlap less; the path's spread is set separately by `--sov-orbit-spacing` (0.88 × the study's — `tx` and `ty` only, with `ty` computed in px from the *study* card height, not ours), so the curve's shape, depth and turns are unchanged; the heading clears the fixed nav (+64px); the section clips overflow.
- The wheel turns the orbit only while the section is ≥50% in view and within half a screen of flush; it first glides the page flush. Since 2026-11-22 it uses the study page's **free glide** (user's choice): every delta moves the target (200px = one card, `WHEEL_SENSITIVITY` 0.005), so one long trackpad swipe can run through all five cards; after a 140 ms pause it settles on the nearest card (a short 0.15–1 card push still advances one). This replaced the 2026-11-19 "one gesture = one card" paging, which needed five swipes for the whole spiral. At a settled end, pushing outward releases the page. Keyboard and scrollbar scrolling pass straight through.
- Motion budget: spring ≈ 0.55 s response (`FREQUENCY` 11.4). Styles are written only when they change (`setStyle` cache; z-index is the card's depth rank, rewritten only when two cards swap). Only the front card's video plays, and it holds still during a turn (`turning`) — video decode in moving 3D layers was the main cause of dropped frames.
- Videos (`/media/spatial-gallery/*.mp4`) keep their file in `data-src`; a card's video loads when it first reaches the front (the next one preloads metadata).
- 4K reels: a card `<video>` with `data-hls="…/playlist.m3u8"` (Bunny) streams instead — hls.js first (`capLevelToPlayerSize`, `abrEwmaDefaultEstimate` 5 Mbps so it opens near 720p), native HLS only where hls.js can't run; its MP4 `<source>` is kept aside as the fallback (hls.js may replace `<source>` children), used if the playlist never loads or the stream fails after one recovery. `data-hls-state` / `data-hls-last-error` record what happened. Bunny only serves the site's referrer (and localhost). Weddings is on Bunny (cover `wedding-reel-4k.jpg`, its first frame); other cards still use MP4s.
- `data-sov-position` on the section exposes the front card (tests use it). Non-front cards are `aria-hidden`.
- Adobe Fonts kit (`ffu1awu`, Cesso for the card subtitles) is loaded non-blocking in `index.html`.
- Tests: `services-spiral.cases.js`, run by `services-spiral.spec.js` (Chromium) and `services-spiral.webkit.spec.js` (WebKit).

### Kind Words (`#testimonials`)

Three layouts. **≥1024px**: four quote cards float past a centred "Book a Session" button as you scroll (wrapper ~4.5 screens tall). Each card keeps a lane left or right of the button (`data-x` sign picks the side; JS pushes the lane clear of the button), so a card never passes under it — keep cards alternating sides. The frame loop runs only while the section is within 200px of the screen. **<1024px**: swipe track with counter and dots (`SWIPE_MQ` in `Script.js` must match the "Swipe layout — testimonials" block in `styles.css`). **Reduced motion ≥1024px**: still 2×2 grid, no loop. Tests: `kind-words.spec.js`.

### Intro Animation & Sub-page Navigation

`body.intro-active` locks scroll during 4s intro. Skipped when `sessionStorage.getItem('skipIntro') === '1'`. When linking to `couple-portraits.html`, always set both:

```js
sessionStorage.setItem('skipIntro', '1');
sessionStorage.setItem('returnScrollY', window.scrollY);
```

intro won't replay + scroll position restored on return. Same for `weddings.html`. Home-page links to either page get this from the delegated click handler in `Script.js` ("SUB-PAGE LINKS"), which matches the page name in the href so Netlify's pretty `/weddings` form matches too. On both pages, links back home carry `data-skip-intro`. On arrival, a link with a section hash (`index.html#contact`) lands on that section; otherwise `returnScrollY` is restored. Before 2026-12-11 the restore ran even with a hash and, when the page had loaded first, undid the browser's jump to the section, so visitors sometimes landed at the top (`weddings.spec.js` holds frames until load to reproduce it).

### Video Modal

HLS (`.m3u8`) via `hls.js` on supported browsers, native `<video src>` on Safari. `activeHls` destroyed on close to prevent memory leaks. Video cards have muted hover-preview inline.

- **Load errors**: one automatic retry, then "This film didn't load." + `#vmRetry` (`.vm-load-error`). "Video coming soon" is only for cards with an empty `data-video`. Detach media with `teardownMedia()` — never `src = ''` (raises MediaError 4).
- **Accessibility**: `inert` is derived from the `vm-open` class (MutationObserver) and Tab is trapped inside the open player; keep new controls inside `#videoModal`.

**Keyboard shortcuts** (modal open): `Space`/`K` = play/pause, `J`/`←` = skip back 5s, `L`/`→` = skip forward 5s, `F` = fullscreen, `M` = mute.

### Contact Form

`action="https://formspree.io/f/xlgwznnz"` — AJAX via `fetch`. Success → `thank-you.html`. Honeypot `name="_gotcha"` for bot filtering.

Date picker uses **Flatpickr** on desktop and native `<input type="date">` on touch devices.

## Global JavaScript State

```
portfolioCarousel      EtherealCarousel instance for the gallery grid
videoCarousel          EtherealCarousel instance for the video grid
activeHls              Current HLS.js instance in the video modal
serviceHlsInstances    Array of HLS instances in the scroll-stack panels
```

Global functions exposed to inline HTML:
- `openSwGallery(element)` — opens cinematic gallery viewer
- `filterGallery(cat, btn)` — filter portfolio by category
- `triggerSkip(seconds)` — skip ±5s in video modal

## Adding Content

**New gallery project:** Copy `<a class="gallery-item">` inside `#galleryGrid`, set `data-cat`, `data-title`, `data-type`, `data-folder`, `data-count`. Place images as `1.jpg`…`N.jpg` in folder.

**New video card:** Copy `<div class="vw-card">` inside `#vwGrid`, set `data-vcat`, `data-video` (HLS `.m3u8`), `data-poster`, `data-title`, `data-type`. Coming-soon works (empty `data-video`, "Coming Soon" `.vw-duration`; gallery items with `data-coming-soon="true"`) were removed from `index.html` on 2026-09-21 — the CSS/JS for them is intact, so re-adding one just works. Original markup: `git show 0480bac:index.html`. A wedding film (`data-vcat="wedding"`) also needs a `.wd-film` card in `#wedding-films` on `weddings.html`, linking `/films/<slug>` with the `/thumbs/` cover; `weddings.spec.js` fails until it's there.

**New multi-event wedding project (Haldi/Sangeet/Wedding, etc.):** Instead of one `.vw-card` per film, author a single `.vw-card` (its own `data-video`/`data-type` should point at the default/hero film) and add a nested `<div class="vw-chapters">` with one `<button class="vw-chapter" data-label="..." data-video="..." data-type="...">` per event. Mark exactly one chapter `active` to control which film plays by default when the modal opens. The grid tile auto-shows an "N Films" badge; the video modal auto-shows chapter tabs. No live example ships in `index.html` right now; `video-chapters.spec.js` splices a sample "Wedding Weekend" card into the page as a test fixture — copy its markup.

**Carousel cover copies:** after adding or changing a gallery item or film card, run `python3 build/make_cover_thumbs.py`. It saves 1000px copies of every card cover in `index.html` under `/thumbs/` (same path, `.webp` and `.jpg`); `setCoverSrc()` in `Script.js` loads the WebP, then the JPEG, then the original. The gallery viewer and video player still use the originals.

**Service-page photo copies** (`couple-portraits.html`, `weddings.html`): every photo there is only shown as a tile, so each `<img>` loads a 1000px WebP copy and keeps the original in `data-full` (the page's script swaps it in if the copy fails): `<img src="/thumbs/images/<path>.webp" data-full="/images/<path>.jpg" …>`. Add new photos that way and run the same script, which also makes these copies (WebP only). Both page specs fail on a photo without a copy. CSS background pictures point at the same copies (`url('/thumbs/images/<path>.webp')`; the script makes those too) — except the full-width title photo (`.cp-hero::before`), which loads a full-size WebP (`/thumbs/full/images/<path>.webp`, via `image-set()` with the original JPEG as fallback; the script makes it from any `url('/thumbs/full/…')`), and the two band pictures (`.cp-marquee-core::before`, `.cp-includes-visual`), which switch back to originals on retina screens wider than a phone. CSS has no fallback for a missing copy; the specs check each one.

**Gradient fallback classes:** Gallery `gi-1`–`gi-8`; video `vw-gi-1`–`vw-gi-8`. Defined in `styles.css`. Reuse or add following same pattern.

## CSS Conventions

CSS vars in `:root` at top of `styles.css`. Use vars (`var(--rose)`, `var(--ivory)`) not raw hex.

**Key variables:**
```css
--noir: #09080b;        /* Deep black background */
--umber: #1e1a16;       /* Dark brown */
--rose: #c9956b;        /* Signature bronze/rose accent */
--rose-light: #dbb08a;
--ivory: #faf6f1;
--champagne: #f2e6d9;
--font-display: 'Cormorant Garamond';
--font-body: 'Outfit';
--ease: cubic-bezier(0.16, 1, 0.3, 1);
```

- **Contrast tokens** (WCAG AA, Nov 2026 audit): on cream/ivory use `--bronze-deep` for body-size gold text, `--bronze` for large text and field outlines, `--saffron-deep` for saffron; light `--rose` is only ~2:1 there. On dark, secondary text uses `--ivory-soft` (0.65), not 0.38–0.48. Gold buttons take dark (`--noir`) text.
- Responsive breakpoints: `1024px` (tablet), `768px` (mobile), `480px` (small phone).
- `@media (max-width: 768px)` block near bottom of `styles.css` — all mobile overrides there.
- `backdrop-filter` used throughout; pair with `-webkit-backdrop-filter` + solid fallback `background` for Firefox Android:

```css
backdrop-filter: blur(12px);
-webkit-backdrop-filter: blur(12px);
background: rgba(24, 21, 24, 0.68); /* solid fallback */
```

- `.vw-filters` mobile override must appear **after** base `.vw-filters` in `styles.css` for specificity.

## Logo & Branding Consistency

Aakaara logo consistent across **header nav**, **hero intro**, **footer**:
- **4 organic petals** with gradually decreasing opacity (0.85 → 0.55 → 0.35 → 0.2)
- Petal shapes are organic (not perfect ovals)
- **Visarga dots** positioned above second letter "a" in "Aakaara" — close to text, not floating high above

## Footer Connect Icons

Footer "Connect" links have inline SVG icons:
- Instagram (camera icon), Email Us (envelope), Call Us (phone)
- Icons use `display: flex; align-items: center; gap: 0.5rem`
- Icons are 50% opacity, brighten to 100% on hover

## Video Player — 5-Second Skip Controls

`#videoModal` has YouTube-style skip controls:
- **Control bar buttons**: Rewind 5s and Forward 5s buttons between play/pause and progress bar
- **On-screen overlays**: `.vm-skip-overlay` with ripple animation on left/right sides of video
- **Keyboard support**: Left/Right arrow keys skip 5 seconds when modal is open
- JS function `triggerSkip(seconds)` handles both button clicks and keyboard events
- Elements: `#vmSkipBackBtn`, `#vmSkipFwdBtn`, `#vmSkipBack`, `#vmSkipFwd`

## Portfolio Filter Pills

- **Desktop**: Keyframe-based intro animation with staggered delays (`filterPillIn`)
- **Mobile (≤768px)**: Horizontal scroll strip (`flex-wrap: nowrap; overflow-x: auto`) for both `.portfolio-filters` and `.vw-filters`
- Interaction transitions snappy (`0.15s`) — separated from intro animation

## Admin Dashboard (`admin/dashboard.js`)

- localStorage-based quote management; mock data fallback when empty
- Quote record shape: `{ id, clientName, clientEmail, eventDate, eventDateTo, status, quotedPrice, confirmedPrice }`
- Delete uses two-click confirm: first click shows "Sure?", auto-reverts after 5s, second click within 5s confirms deletion
- Calendar visualization with event date indicators

## Client Proposals (`/proposals/<code>`)

One template for every client proposal: `proposals/proposal.html` + `proposal.css` + `proposal.js`. `_redirects` rewrites `/proposals/:slug` to the template, which loads `proposals/clients/<slug>/proposal.json` (locally: `/proposals/proposal.html?p=<slug>`). Sections adapt to the file: one event or many, films or none, extras or none; wording, totals and the day strip are computed. Events without `images` get photos from `proposals/library/` by `type` (or keywords in the name); without a client `hero`, a faceless scene is used so another couple never sits under the client's names. Client photos go in the client folder and are referenced by bare file name. `validUntil` shows a "held until" line, then an expired notice. Price: `price`, optional `standardRate` (introductory), `priceBreakdown` and `addons` (`[label, amount]` pairs), `priceNotes`. A `terms` array (`{title, text}`) adds a Booking terms section, with "valid until" and the delivery time added automatically. The Quote Generator's `proposalPricingAndTerms()` words these the way its PDF does. Kept out of search (meta robots, `X-Robots-Tag`, robots.txt); the random 10-character code in the slug (50 bits) stops guessing — the names alone don't find a page.

Made with `admin/proposal-builder.html` (Quote Generator → **Proposal Page** fills it from the current quote); it previews live and downloads `proposal.json`. Its client, schedule, deliverables and pricing sections copy the Quote Generator's. Client contact details stay in the builder (never in `proposal.json`, which is public). `deliverables` and `pricing` in the file are builder settings the page ignores: the builder turns them into films, extras, `keep` rows (RAW, gallery, sneak peek), price lines, add-ons, notes and terms. Files without `deliverables` (made before it) keep their lines as written until that section is edited. Tests: `proposal.spec.js`.

## Business Card (`tools/business-card.html`)

- Dark cinematic design (01 — Dark Cinematic palette)
- Editorial asymmetric layout: name + role bottom-left, logo centered
- Print HTML version at `tools/business-card-print.html`
- PDF generator at `tools/generate-card-pdf.py` (uses reportlab)

## Recent Changes (March–April 2026)

- **Carousel animations**: Cinematic animations (wipeUp, fadeUp, fadeIn, lineGrow) in `tools/insta-carousel.html` via `IntersectionObserver`.
- **Mobile scroll-stack**: Services use `position: sticky` + `translateY` on all screen sizes (old "reels mode" removed).
- **Mobile filter pills**: Horizontal scroll strip for portfolio + video filters on mobile.
- **Video modal skip controls**: 5-second skip with on-screen ripple overlays and keyboard shortcuts.
- **Production header CTA**: Improved contrast for accessibility.
- **Code refactoring**: Removed unused code, standardized structure, removed broken GitHub Actions (Netlify only).
- **Testing infrastructure added**: Vitest unit tests + Playwright e2e tests.
- **Multi-chapter video projects**: `.vw-card` can now group multiple films (Haldi/Sangeet/Wedding) under one grid tile via a nested `.vw-chapters` block, with in-modal tabs to switch between them and an auto-computed "N Films" badge.

## Known Constraints

- **Cleanup 2026-11-22**: removed prototypes (`gallery-preview/`, `components/`, `animation_check.*`, `timeline-concept.html`, `logo_dinesh.html`, `qa_quote.js`), scratch (`.superpowers/`, `output/`, `CLAUDE.original.md`), the disabled NYFW section (HTML, CSS, and raw `images/nyfw-runway/` camera files) and CSS for classes no page uses. All recoverable: `git show <commit>^:<path>`.

- **Testimonials** (`#testimonials`) — placeholder copy, replace before publishing.
- **Bhandhavi graduation** (`/images/graduation/bhandhavi`) — `data-folder` corrected but disk folder may differ, verify before deploy.
- `#services` scroll stack **700vh on all screen sizes** by design (mobile UX trade-off).
- **Business card PDF**: reportlab PDF won't match HTML exactly. Use browser print-to-PDF from `business-card-print.html` with "Background graphics" enabled.
- `styles.css` single global file (~5,300 lines). Watch specificity when adding mobile overrides — must appear after base definitions.

<!-- code-review-graph MCP tools -->
## MCP Tools: code-review-graph

**IMPORTANT: Knowledge graph exists. ALWAYS use code-review-graph MCP tools BEFORE Grep/Glob/Read.** Faster, cheaper, gives structural context (callers, dependents, test coverage) file scanning cannot.

### When to use graph tools FIRST

- **Exploring code**: `semantic_search_nodes` or `query_graph` instead of Grep
- **Understanding impact**: `get_impact_radius` instead of manually tracing imports
- **Code review**: `detect_changes` + `get_review_context` instead of reading entire files
- **Finding relationships**: `query_graph` with callers_of/callees_of/imports_of/tests_for
- **Architecture questions**: `get_architecture_overview` + `list_communities`

Fall back to Grep/Glob/Read **only** when graph doesn't cover what you need.

### Key Tools

| Tool | Use when |
|------|----------|
| `detect_changes` | Code changes review — risk-scored analysis |
| `get_review_context` | Source snippets for review — token-efficient |
| `get_impact_radius` | Blast radius of change |
| `get_affected_flows` | Which execution paths impacted |
| `query_graph` | Tracing callers, callees, imports, tests, dependencies |
| `semantic_search_nodes` | Find functions/classes by name or keyword |
| `get_architecture_overview` | High-level codebase structure |
| `refactor_tool` | Planning renames, finding dead code |

### Workflow

1. Graph auto-updates on file changes (hooks).
2. Use `detect_changes` for code review.
3. Use `get_affected_flows` to understand impact.
4. Use `query_graph` pattern="tests_for" to check coverage.