/* Client proposal page.
 *
 * /proposals/<slug> is rewritten to proposal.html (see _redirects); this script
 * loads /proposals/clients/<slug>/proposal.json and builds the page from it.
 * Every section adapts to what the file holds: one event or ten, films or none,
 * extras or none. The admin Proposal Builder previews unsaved data with
 * ?preview (read from localStorage, refreshed by postMessage).
 *
 * Photos: the hero is the client's own photo ("hero") or a faceless scene for the
 * first event's type. An event with no "images" gets a set from LIBRARY, chosen by its
 * "type" (or by keywords in its name). Plain file names ("hero.webp") resolve
 * to the client's folder; paths starting with "/" are used as they are.
 */
(function () {
  'use strict';

  const LIB = '/proposals/library/';
  const PREVIEW_KEY = 'aakaaraProposalPreview';
  const CONTACT = { email: 'info@aakaarastudiosnyc.com', phone: '+1 475 332 2020', site: 'https://aakaarastudios.com/' };
  const PALETTE = ['var(--rose)', 'var(--turmeric)', 'var(--kumkum)', 'var(--rose-l)', '#cf8a3c', '#e8c39a'];
  const SPLIT_COLOURS = ['#e8c39a', 'var(--turmeric)', '#cf8a3c', 'var(--rose)', 'var(--rose-l)', '#a8794f', '#f0d3ae'];

  const im = (src, alt, pos) => ({ src: LIB + src + '.webp', alt, pos });

  // Photo sets by event type. banner = wide photo above the rest; grid 'land' = landscape trio.
  const LIBRARY = {
    mehendi: {
      hero: im('mehendi-2', 'A mehendi lounge under a tree with a white sofa, heart cushions and parasols', '50% 45%'),
      colour: 'var(--rose)',
      images: [
        im('mehendi-3', 'A bride in a purple saree holding up her freshly hennaed palm'),
        im('mehendi-1', 'A bride in a blue lehenga twirling on the lawn, hands covered in henna', '50% 18%'),
        im('mehendi-2', 'A mehendi lounge under a tree with a white sofa, heart cushions, parasols and woven rugs', '50% 45%'),
      ],
      text: 'The first evening, lit and unhurried. Henna, music and family, close-ups of the patterns and the people around them.',
    },
    haldi: {
      hero: im('haldi-4', 'Haldi stage of yellow and white marigold pyramids in a pine forest', '50% 60%'),
      colour: 'var(--turmeric)',
      banner: im('haldi-4', 'Haldi stage of yellow and white marigold pyramids, brass urns and two carved seats in a pine forest', '50% 60%'),
      images: [
        im('haldi-1', 'A bride and groom covered in turmeric, sitting cheek to cheek before a marigold backdrop'),
        im('haldi-2', 'Close-up of the couple laughing, faces dusted with haldi', '50% 18%'),
        im('haldi-3', 'Black and white: many hands smearing turmeric on the laughing groom’s face', '50% 45%'),
      ],
      text: 'Morning light, turmeric and laughter. We stay close enough to catch the mess and the joy, and far enough to stay out of the way.',
    },
    pellikuthuru: {
      hero: im('haldi-4', 'Haldi stage of yellow and white marigold pyramids in a pine forest', '50% 60%'),
      colour: '#cf8a3c',
      banner: im('pk-banner', 'A bride in an orange silk saree seated before a red floral backdrop with marigold strings and brass lamps', '50% 55%'),
      images: [
        im('pk-1', 'A bride blessed with turmeric during her Pellikuthuru ceremony', '50% 30%'),
        im('pk-2', 'A couple in a close embrace among green trees', '50% 30%'),
        im('pk-3', 'A bride in a green and red silk saree seated beside a brass lamp', '50% 30%'),
        im('pk-4', 'Black and white: a couple smiling at each other in an open field', '50% 60%'),
      ],
      text: 'The bride and groom are made ready for the wedding, surrounded by the elders who bless them.',
    },
    wedding: {
      hero: im('haldi-4', 'Haldi stage of yellow and white marigold pyramids in a pine forest', '50% 60%'),
      colour: 'var(--kumkum)',
      grid: 'land',
      banner: im('pelli-banner', 'A couple embracing in the foreground, with the flower-draped mandapam in the garden behind them', '50% 25%'),
      images: [
        im('pelli-1', 'A bride and groom holding hands in front of the mandapam'),
        im('pelli-2', 'Rice showered on the smiling bride during talambralu', '50% 18%'),
        im('pelli-3', 'Bridesmaids in silk sarees carrying a flower canopy over the bride', '50% 45%'),
        im('pelli-4', 'The bride in a white and red saree receiving a blessing', '50% 30%'),
        im('pelli-5', 'The mangalsutra being tied at the back of the bride’s neck', '50% 40%'),
        im('pelli-6', 'The couple laughing as they search for the ring in the brass pot', '50% 35%'),
      ],
      text: 'From the muhurtham to the final blessings. Every ritual and every face in the mandapam.',
    },
    reception: {
      hero: im('mehendi-2', 'A mehendi lounge under a tree with a white sofa, heart cushions and parasols', '50% 45%'),
      colour: 'var(--kumkum)',
      images: [im('reception-1', 'Black and white: a smiling couple in black outfits beside a candlelit reception table')],
      text: 'Your entrance, the speeches, the stage and the dance floor. The evening that closes the story.',
    },
    engagement: {
      hero: im('engagement-3', 'An engagement backdrop of carved screens, garlands and palms', '50% 50%'),
      colour: 'var(--rose)',
      images: [
        im('engagement-1', 'An engaged couple seated before a carved wooden screen hung with marigold garlands', '50% 30%'),
        im('engagement-2', 'A floral welcome sign for an engagement ceremony', '50% 40%'),
        im('engagement-3', 'An engagement backdrop of carved screens, garlands and palms'),
      ],
      text: 'Rings, family and the first official photographs of the two of you.',
    },
    maternity: {
      hero: im('maternity-1', 'Close-up of a couple’s hands resting on her bump', '50% 40%'),
      colour: 'var(--rose-l)',
      images: [
        im('maternity-1', 'Close-up of a couple’s hands resting on her bump', '50% 40%'),
        im('maternity-2', 'A mother-to-be with her arms around her partner’s neck, smiling up at him', '50% 30%'),
        im('maternity-3', 'A couple walking hand in hand along a garden path', '50% 40%'),
      ],
      text: 'An unhurried session for the two of you, and the one on the way.',
    },
    celebration: {
      hero: im('home-3', 'An overhead view of a pooja set up with marigolds, fruit and a temple backdrop', '50% 50%'),
      colour: 'var(--turmeric)',
      images: [
        im('home-1', 'A family in silk clothes smiling together in their new kitchen', '50% 35%'),
        im('home-2', 'A woman in an orange silk saree before a flower-decked pooja altar'),
        im('birthday-1', 'A birthday backdrop of pastel balloons, a teddy-bear banner and a dessert table', '50% 50%'),
      ],
      text: 'The rituals, the family and the small moments in between.',
    },
    housewarming: {
      hero: im('home-3', 'An overhead view of a pooja set up with marigolds, fruit and a temple backdrop', '50% 50%'),
      colour: 'var(--turmeric)',
      images: [
        im('home-1', 'A family in silk clothes smiling together in their new kitchen', '50% 35%'),
        im('home-2', 'A woman in an orange silk saree before a flower-decked pooja altar'),
        im('home-3', 'An overhead view of a pooja set up with marigolds, fruit and a temple backdrop', '50% 50%'),
      ],
      text: 'The pooja, the family and the first day in your new home.',
    },
  };
  const LIBRARY_DEFAULT = 'celebration';

  // Ready-made extras: an extra can be just { "type": "drone" }.
  const EXTRAS = {
    drone: { title: 'Drone coverage', text: 'Aerial shots of the venue and the celebrations, wherever the location permits drone flight.', image: im('pelli-banner', 'A garden mandapam seen from across the lawn', '50% 25%'), summary: ['Drone coverage', 'where permitted'], chip: 'Drone, where permitted' },
    livestream: { title: 'Livestream', text: 'The ceremony streamed live, so family who can’t travel can watch every moment as it happens.', image: im('diya', 'Hands holding a plate of lit diyas and flowers'), summary: ['Livestream', 'ceremony'], chip: 'Livestream' },
  };

  const SAMPLE_FILMS = {
    'pooja-amit-wedding': { title: 'Pooja & Amit', image: LIB + 'film-pooja-amit.webp', alt: 'Pooja and Amit walking hand in hand across a lawn' },
  };

  // ── helpers ──────────────────────────────────────────────────────
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const word = n => WORDS[n] || String(n);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
  const money = n => '$' + Number(n).toLocaleString('en-US');

  function typeOf(ev) {
    if (ev.type && LIBRARY[ev.type]) return ev.type;
    const n = (ev.name || '').toLowerCase();
    if (/meh[ae]?n?di|mehndi/.test(n)) return 'mehendi';
    if (/haldi|mangala ?snanam/.test(n)) return 'haldi';
    if (/pelli ?kuthuru|pelli ?koduku|pellikuthuru|pellikoduku/.test(n)) return 'pellikuthuru';
    if (/reception|sangeet|cocktail|party/.test(n)) return 'reception';
    if (/engage|nischitartham|ring/.test(n)) return 'engagement';
    if (/maternity|baby ?shower|seemantham/.test(n)) return 'maternity';
    if (/house ?warming|gruhapravesam|griha/.test(n)) return 'housewarming';
    if (/pelli|wedding|muhurtham|vivah|kalyanam/.test(n)) return 'wedding';
    return LIBRARY_DEFAULT;
  }

  // "19:00" → minutes after midnight; null when blank or malformed.
  function minutes(t) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function clock(t) {
    const m = minutes(t);
    if (m === null) return null;
    const h = Math.floor(m / 60) % 24, mm = String(m % 60).padStart(2, '0');
    return { time: `${h % 12 || 12}:${mm}`, ap: h < 12 ? 'AM' : 'PM' };
  }
  function hoursOf(ev) {
    if (ev.hours != null && ev.hours !== '') return Number(ev.hours);
    const a = minutes(ev.start), b = minutes(ev.end);
    if (a === null || b === null) return 0;
    const d = (b - a + 1440) % 1440 || 1440; // an event that runs past midnight
    return Math.round(d / 30) / 2;
  }
  const hrsText = h => `${Number.isInteger(h) ? h : h.toFixed(1)} ${h === 1 ? 'hour' : 'hours'}`;

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const isoParts = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null; };
  // An event's day: its own "day" label, else its ISO date as "12 June".
  function dayLabel(ev) {
    if (ev.day) return ev.day;
    const p = isoParts(ev.date);
    return p ? `${p.d} ${MONTHS[p.m]}` : '';
  }
  function dateRange(events) {
    const ps = events.map(e => isoParts(e.date)).filter(Boolean);
    if (ps.length === events.length && ps.length) {
      const a = ps[0], b = ps[ps.length - 1];
      if (a.y === b.y && a.m === b.m && a.d === b.d) return `${a.d} ${MONTHS[a.m].slice(0, 3)}`;
      if (a.y === b.y && a.m === b.m) return `${a.d} – ${b.d} ${MONTHS[a.m].slice(0, 3)}`;
      return `${a.d} ${MONTHS[a.m].slice(0, 3)} – ${b.d} ${MONTHS[b.m].slice(0, 3)}`;
    }
    const labels = [...new Set(events.map(dayLabel).filter(Boolean))];
    return labels.length > 1 ? `${labels[0].replace(/(st|nd|rd|th)$/, '')} – ${labels[labels.length - 1].replace(/(st|nd|rd|th)$/, '')}` : (labels[0] || '');
  }

  // Normalise the raw file into everything the page needs.
  function model(raw, slug) {
    const base = `/proposals/clients/${slug}/`;
    const res = src => !src ? '' : /^(\/|https?:)/.test(src) ? src : base + src;
    const pic = p => p && ({ src: res(p.src), alt: p.alt || '', pos: p.pos || '' });
    const noun = raw.noun || ['event', 'events'];

    const events = (raw.events || []).map((ev, i) => {
      const type = typeOf(ev);
      const lib = LIBRARY[type];
      const own = Array.isArray(ev.images) && ev.images.length;
      return {
        ...ev, type, index: i,
        colour: ev.colour || lib.colour || PALETTE[i % PALETTE.length],
        hours: hoursOf(ev),
        dayText: dayLabel(ev),
        text: ev.text || lib.text,
        banner: own ? pic(ev.banner) : (ev.banner === false ? null : pic(ev.banner) || lib.banner || null),
        images: own ? ev.images.map(pic) : lib.images,
        grid: ev.grid || (own ? '' : lib.grid || ''),
        photos: Number(ev.photos) || 0,
      };
    });

    const days = [];
    events.forEach(ev => {
      const key = ev.date || ev.dayText;
      let d = days.find(x => x.key === key);
      if (!d) days.push(d = { key, label: ev.dayText, colour: ev.colour, names: [] });
      d.names.push(ev.name);
    });

    const films = (raw.films || []).map(f => {
      const ev = events.find(e => e.name === f.event || e.index === f.event);
      const fallback = ev ? (ev.banner || ev.images[0]) : (events[events.length - 1]?.banner || events[0]?.images[0]);
      return { ...f, thumb: f.thumb ? pic(typeof f.thumb === 'string' ? { src: f.thumb } : f.thumb) : fallback, ev };
    });

    const extras = (raw.extras || []).map(x => {
      const def = EXTRAS[x.type] || {};
      return {
        ...def, ...x,
        image: x.image ? pic(x.image) : def.image,
        summary: x.summary || def.summary || [x.title, 'included'],
        chip: x.chip || def.chip || x.title,
      };
    });

    // Chips under each event: explicit "gets", else films + photos + extras for it.
    events.forEach(ev => {
      if (Array.isArray(ev.gets)) return;
      const g = [];
      films.forEach(f => {
        const covers = f.covers === 'all' || (Array.isArray(f.covers) && f.covers.includes(ev.name)) || f.ev === ev;
        if (covers && !f.teaser) g.push(f.chip || (f.ev === ev ? `Event film, ${len(f)}` : f.name));
      });
      if (ev.photos) g.push(`${ev.photos} photographs`);
      extras.forEach(x => { if (x.events === 'all' || (Array.isArray(x.events) && x.events.includes(ev.name))) g.push(x.chip); });
      ev.gets = [...new Set(g)];
    });

    const totalHours = events.reduce((s, e) => s + e.hours, 0);
    const totalPhotos = raw.photos?.total || events.reduce((s, e) => s + e.photos, 0);
    return { raw, slug, base, res, pic, noun, events, days, films, extras, totalHours, totalPhotos };
  }

  const len = f => !(f.min || f.max) ? (f.length || 'Full length') : f.min && f.max && f.min != f.max ? `${f.min}–${f.max} min` : `${f.max || f.min} min`;

  function subtitle(m) {
    if (m.raw.subtitle) return m.raw.subtitle;
    const n = m.events.length, d = m.days.length;
    if (n <= 1) return m.raw.occasion ? cap(m.raw.occasion) : 'One day, one story';
    const ev = n === 1 ? m.noun[0] : m.noun[1];
    return `${cap(word(d))} ${d === 1 ? 'day' : 'days'}, ${word(n)} ${ev}, one story`;
  }

  // ── media layouts ────────────────────────────────────────────────
  const ph = (p, cls = '') => p ? `<div class="ph${cls ? ' ' + cls : ''}"><img src="${esc(p.src)}" alt="${esc(p.alt)}" loading="lazy"${p.pos ? ` style="object-position:${esc(p.pos)}"` : ''}></div>` : '';
  function group(imgs, grid) {
    if (imgs.length === 1) return ph(imgs[0], grid === 'land' ? 'single land' : 'single');
    if (imgs.length === 2) return `<div class="duo">${imgs.map(p => ph(p)).join('')}</div>`;
    if (imgs.length === 3) return `<div class="trio${grid === 'land' ? ' land' : ''}">${imgs.map(p => ph(p)).join('')}</div>`;
    if (imgs.length === 4) return `<div class="quad">${imgs.map(p => ph(p)).join('')}</div>`;
    return group(imgs.slice(0, 3), grid) + rows(imgs.slice(3));
  }
  function rows(imgs) {
    let out = '';
    for (let i = 0; i < imgs.length; i += 3) {
      const part = imgs.slice(i, i + 3);
      out += part.length === 3 ? `<div class="row3">${part.map(p => ph(p)).join('')}</div>` : group(part);
    }
    return out;
  }
  const mediaHtml = ev => (ev.banner ? ph(ev.banner, 'banner') : '') + (ev.images.length ? group(ev.images, ev.grid) : '');

  // ── sections ─────────────────────────────────────────────────────
  const LOGO = '<svg viewBox="0 0 60 60" aria-hidden="true"><g transform="translate(30,30)" fill="none" stroke="#c9956b" stroke-width="1.2"><path id="pt" d="M0,-22 C6,-22 11,-15 9,-4 C7,6 -3,9 -9,4 C-15,-1 -11,-16 -4,-21 C-3,-21.7 -1,-22 0,-22Z" opacity=".85"/><use href="#pt" transform="rotate(90)" opacity=".55"/><use href="#pt" transform="rotate(180)" opacity=".35"/><use href="#pt" transform="rotate(270)" opacity=".2"/><circle r="2.5" fill="#c9956b" stroke="none"/></g></svg>';

  function hero(m) {
    const r = m.raw;
    // No client photo: a scene from the library with no faces, so another couple
    // never appears under this client's names.
    const h = m.pic(r.hero) || (LIBRARY[m.events[0]?.type] || LIBRARY[LIBRARY_DEFAULT]).hero;
    const facts = [];
    const range = r.dates || dateRange(m.events);
    if (m.days.length > 1 && range) facts.push([range, `${word(m.days.length)} days`]);
    else if (range) facts.push([range, m.events.length > 1 ? 'one day' : 'the date']);
    if (m.events.length > 1) facts.push([String(m.events.length), m.noun[1]]);
    if (m.totalHours) facts.push([hrsText(m.totalHours), r.coverageLabel || (m.films.length ? 'photo and film coverage' : 'photo coverage')]);
    if (m.totalPhotos && facts.length < 3) facts.push([String(m.totalPhotos), 'edited photographs']);
    if (r.price != null) facts.push([money(r.price), r.priceLabel || 'the full package', 'price']);
    const style = h ? `--pos:${esc(h.pos || '50% 40%')}${r.hero?.posPhone ? `;--pos-m:${esc(r.hero.posPhone)}` : ''}` : '';
    return `
<header class="hero">
  <div class="top">
    <div class="brand">${LOGO} Aakaara Studios</div>
    <small>${esc(r.label || 'Proposal')} for ${esc(r.names)}</small>
  </div>
  ${h ? `<img src="${esc(h.src)}" alt="${esc(h.alt)}" style="${style}">` : ''}
  <div class="in">
    <div>
      <h1>${esc(r.names)}</h1>
      <p class="sub">${esc(subtitle(m))}</p>
      ${r.intro ? `<p>${esc(r.intro)}</p>` : ''}
    </div>
    <div class="facts">${facts.map(f => `<div${f[2] ? ` class="${f[2]}"` : ''}><b>${esc(f[0])}</b><span>${esc(f[1])}</span></div>`).join('')}</div>
  </div>
</header>`;
  }

  function letter(m) {
    const r = m.raw;
    const paras = Array.isArray(r.letter) ? r.letter : (r.letter ? String(r.letter).split(/\n\s*\n/) : []);
    if (!paras.length) return '';
    const s = r.signer || { name: 'Sudhakar Avula', title: 'Founder, Aakaara Studios' };
    return `
<section class="band letter"><div class="wrap">
  ${r.greeting ? `<p class="dear">${esc(r.greeting)}</p>` : ''}
  ${paras.map(p => `<p>${esc(p.trim())}</p>`).join('')}
  <p class="sign">${esc(s.name)}<span>${esc(s.title)}</span></p>
</div></section>`;
  }

  function chapters(m) {
    if (!m.events.length) return '';
    const r = m.raw, solo = m.events.length === 1;
    const heading = r.chaptersTitle || (solo ? 'Your day' : `The ${m.noun[1]} we’ll be there for`);
    const strip = m.days.length > 1 ? `<div class="days" style="--n:${Math.min(m.days.length, 4)}">${m.days.map(d => `<div class="day" style="--c:${esc(d.colour)}"><b>${esc(d.label)}</b><span>${esc(d.names.join(' · '))}</span></div>`).join('')}</div>` : '';
    const arts = m.events.map(ev => {
      const st = clock(ev.start), en = clock(ev.end);
      const tall = ev.banner || ev.images.length > 3;
      const meta = [ev.dayText, ev.hours ? (en ? `${hrsText(ev.hours)}, until ${en.time} ${en.ap}` : hrsText(ev.hours)) : ''].filter(Boolean);
      return `
    <article class="chapter${tall ? ' tall' : ''}" style="--c:${esc(ev.colour)}">
      <div class="media">${mediaHtml(ev)}</div>
      <div class="txt">
        <div class="when"><span class="dot"></span>${meta.map(esc).map(s => `<span>${s}</span>`).join('<span>·</span>')}</div>
        ${st ? `<div class="time">${st.time} <small>${st.ap}</small></div>` : ''}
        <h3>${esc(ev.name)}</h3>
        ${ev.text ? `<p>${esc(ev.text)}</p>` : ''}
        ${ev.gets.length ? `<ul class="gets">${ev.gets.map(g => `<li>${esc(g)}</li>`).join('')}</ul>` : ''}
      </div>
    </article>`;
    }).join('');
    return `
<section class="band"><div class="wrap">
  <h2>${esc(heading)}</h2>
  ${r.chaptersLede ? `<p class="lede">${esc(r.chaptersLede)}</p>` : ''}
  ${strip}
  <div class="chapters${solo ? ' solo' : ''}">${arts}</div>
</div></section>`;
  }

  function sampleCard(m) {
    const s = m.raw.sample;
    if (!s) return '';
    const known = SAMPLE_FILMS[s.slug] || {};
    const url = s.url || (s.slug ? `https://aakaarastudios.com/films/${s.slug}` : '');
    const img = s.image ? m.pic(typeof s.image === 'string' ? { src: s.image, alt: s.alt } : s.image) : (known.image ? { src: known.image, alt: known.alt } : null);
    if (!url) return '';
    return `
  <a class="sample" href="${esc(url)}" target="_blank" rel="noopener">
    ${img ? ph(img) : ''}
    <div>
      <p class="k">${esc(s.kicker || 'A film we’ve made')}</p>
      <h3>${esc(s.title || known.title || 'Watch a recent film')}</h3>
      ${s.text ? `<p>${esc(s.text)}</p>` : ''}
      <span class="go">Watch the film</span>
    </div>
  </a>`;
  }

  function films(m) {
    if (!m.films.length) return m.raw.sample ? `<section class="band films"><div class="wrap"><h2>Our films</h2>${sampleCard(m)}</div></section>` : '';
    const r = m.raw, n = m.films.length;
    const longest = Math.max(...m.films.map(f => Number(f.max || f.min) || 0), 10);
    // A film with no length (e.g. full-length traditional video) fills the track.
    const rowsHtml = m.films.map(f => {
      const lo = Number(f.min || f.max) || longest, hi = Number(f.max || f.min) || longest;
      return `
    <div class="film${f.feature ? ' feature' : ''}">
      <div class="thumb">${f.thumb ? `<img src="${esc(f.thumb.src)}" alt="" loading="lazy"${f.thumb.pos ? ` style="object-position:${esc(f.thumb.pos)}"` : ''}>` : ''}</div>
      <div><h3>${esc(f.name)}</h3>${f.note ? `<p>${esc(f.note)}</p>` : ''}</div>
      <div class="track" aria-hidden="true"><i class="lo" style="width:${hi / longest * 100}%"></i><i style="width:${lo / longest * 100}%"></i></div>
      <div class="len">${esc(len(f))}</div>
    </div>`;
    }).join('');
    return `
<section class="band films"><div class="wrap">
  <h2>${esc(r.filmsTitle || `${cap(word(n))} ${n === 1 ? 'film' : 'films'}`)}</h2>
  ${r.filmsLede ? `<p class="lede">${esc(r.filmsLede)}</p>` : ''}
  <div class="flist">${rowsHtml}</div>
  ${sampleCard(m)}
</div></section>`;
  }

  function photos(m) {
    if (!m.totalPhotos) return '';
    const r = m.raw;
    const parts = m.events.filter(e => e.photos).map((e, i) => ({ label: e.name, n: e.photos, c: SPLIT_COLOURS[i % SPLIT_COLOURS.length] }));
    const split = parts.length > 1 ? `
      <div class="split" role="img" aria-label="${esc(`${m.totalPhotos} photographs: ` + parts.map(p => `${p.n} ${p.label}`).join(', '))}">${parts.map(p => `<div style="flex:${p.n};background:${p.c}">${p.n}</div>`).join('')}</div>
      <div class="legend">${parts.map(p => `<div><i style="background:${p.c}"></i><span>${esc(p.label)}</span><b>${p.n}</b></div>`).join('')}</div>` : '';
    const mos = (r.photos?.images || []).map(m.pic).slice(0, 3);
    const mosaic = mos.length === 3 ? `<div class="mosaic">${mos.map(p => ph(p)).join('')}${r.photos.caption ? `<p class="cap">${esc(r.photos.caption)}</p>` : ''}</div>` : '';
    return `
<section class="band photos"><div class="wrap"><div class="grid${mosaic ? '' : ' nomosaic'}">
  <div>
    <h2>${esc(r.photos?.title || 'Photographs, edited by hand')}</h2>
    <div class="count">${m.totalPhotos}</div>
    <p class="lede">${esc(r.photos?.lede || (parts.length > 1 ? 'Every image is edited and colour-graded by us. The number follows the event: more where the day is longest.' : 'Every image is edited and colour-graded by us.'))}</p>
    ${split}
  </div>
  ${mosaic}
</div></div></section>`;
  }

  function extras(m) {
    if (!m.extras.length) return '';
    const cls = m.extras.length === 1 ? ' one' : m.extras.length === 3 ? ' three' : '';
    return `
<section class="band extras"><div class="wrap">
  <h2>${esc(m.raw.extrasTitle || 'Also included')}</h2>
  <div class="grid${cls}">${m.extras.map(x => `
    <div class="extra">${x.image ? ph(x.image) : ''}<h3>${esc(x.title)}</h3>${x.text ? `<p>${esc(x.text)}</p>` : ''}</div>`).join('')}
  </div>
</div></section>`;
  }

  function summaryRows(m) {
    const r = m.raw;
    if (Array.isArray(r.summary)) return r.summary;
    const rows = [];
    if (m.events.length) rows.push(['Coverage', [m.totalHours ? hrsText(m.totalHours) : '', plural(m.events.length, m.noun[0], m.noun[1])].filter(Boolean).join(' · ')]);
    // Event films are grouped into one row when they share a length.
    const eventFilms = m.films.filter(f => f.ev && !f.feature && !f.teaser);
    const sameLen = eventFilms.length > 1 && eventFilms.every(f => len(f) === len(eventFilms[0]));
    if (sameLen) rows.push(['Event films', `${eventFilms.length} films, ${len(eventFilms[0])} each`]);
    m.films.forEach(f => { if (!(sameLen && eventFilms.includes(f))) rows.push([f.name, f.teaser ? '1' : len(f)]); });
    if (m.totalPhotos) rows.push(['Edited photographs', String(m.totalPhotos)]);
    // Deliverables without a section of their own (RAW images, online gallery, sneak peek).
    if (Array.isArray(r.keep)) r.keep.forEach(row => { if (Array.isArray(row)) rows.push(row.map(String)); });
    m.extras.forEach(x => rows.push(x.summary));
    if (r.delivery) rows.push(['Delivery', r.delivery]);
    return rows;
  }

  function fmtDate(iso) { const p = isoParts(iso); return p ? `${p.d} ${MONTHS[p.m]} ${p.y}` : iso; }
  function expired(iso, now) {
    const p = isoParts(iso);
    if (!p) return false;
    return now > new Date(p.y, p.m, p.d, 23, 59, 59);
  }

  function invest(m, isExpired) {
    const r = m.raw;
    if (r.price == null) return '';
    const steps = r.steps || ['Tell us any details still open: venues, timings and a rough guest count.', 'We send the contract with the deposit and payment schedule.', 'Your dates are held as soon as it’s signed.'];
    const subject = encodeURIComponent(isExpired ? `Updated proposal for ${r.names}` : `Reserving our dates: ${r.names}`);
    const cta = r.cta?.href || `mailto:${CONTACT.email}?subject=${subject}`;
    const ctaLabel = isExpired ? 'Ask for an updated proposal' : (r.cta?.label || 'Reserve your dates');
    // With add-ons or separately quoted fees, "everything on this page" would overclaim.
    const extraCosts = (Array.isArray(r.addons) && r.addons.length) || (Array.isArray(r.priceNotes) && r.priceNotes.length);
    const lede = r.priceNote || `${extraCosts ? 'One price for everything included. Add-ons are charged only if you need them.' : 'One price for everything on this page.'}${r.delivery ? ` Every film and edited photograph is delivered within ${r.delivery.replace(/ after.*$/, '')} of the ${m.events.length > 1 ? 'last event' : 'event'}.` : ''}`;
    const rows = summaryRows(m);
    const list = items => items.map(([k, v]) => `<li><span>${esc(k)}</span><span>${esc(v)}</span></li>`).join('');
    const totalRow = `<li class="tot"><span>Total</span><span>${money(r.price)}</span></li>`;
    // Breakdown, add-ons and notes come from the quote (Quote Generator → Proposal Page).
    const breakdown = Array.isArray(r.priceBreakdown) && r.priceBreakdown.length ? r.priceBreakdown : null;
    const addons = Array.isArray(r.addons) ? r.addons : [];
    const notes = Array.isArray(r.priceNotes) ? r.priceNotes : [];
    return `
<section class="band invest"><div class="wrap grid">
  <div>
    <h2>${esc(r.priceTitle || 'Your investment')}</h2>
    <div class="total">${money(r.price)}</div>
    ${r.standardRate ? `<p class="intro-rate">Introductory rate <s>${esc(r.standardRate)}</s></p>` : ''}
    <p class="lede">${esc(lede)}</p>
    ${notes.map(n => `<p class="pnote">${esc(n)}</p>`).join('')}
    <ol class="steps">${steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
    <a class="cta" href="${esc(cta)}">${esc(ctaLabel)}</a>
    ${r.validUntil && !isExpired ? `<p class="held">This proposal is held for you until ${esc(fmtDate(r.validUntil))}.</p>` : ''}
  </div>
  <div class="sums">
    ${breakdown || addons.length ? '<h3 class="mini">What’s included</h3>' : ''}
    <ul class="sum">${list(rows)}${breakdown ? '' : totalRow}</ul>
    ${breakdown ? `<h3 class="mini">How the price adds up</h3><ul class="sum">${list(breakdown)}${totalRow}</ul>` : ''}
    ${addons.length ? `<h3 class="mini">Coverage &amp; add-ons</h3><ul class="sum">${list(addons)}</ul>` : ''}
  </div>
</div></section>`;
  }

  // Booking terms: the quote's validity and delivery timeline, then its written terms
  // (payment, data handling, gallery delivery, extra notes).
  function terms(m, isExpired) {
    const r = m.raw;
    const items = [];
    if (r.validUntil) items.push({ title: 'Proposal valid until', text: fmtDate(r.validUntil) + (isExpired ? ' (this date has passed)' : '') });
    if (r.delivery) items.push({ title: 'Delivery timeline', text: r.delivery });
    (Array.isArray(r.terms) ? r.terms : []).forEach(t => { if (t && (t.title || t.text)) items.push(t); });
    if (!Array.isArray(r.terms) || !items.length) return '';
    return `
<section class="band terms"><div class="wrap">
  <h2>${esc(r.termsTitle || 'Booking terms')}</h2>
  <dl class="tlist">${items.map(t => `
    <div><dt>${esc(t.title || '')}</dt><dd>${String(t.text || '').split(/\n+/).filter(l => l.trim()).map(l => `<p>${esc(l.trim())}</p>`).join('')}</dd></div>`).join('')}
  </dl>
</div></section>`;
  }

  function footer() {
    return `
<footer><div class="wrap">
  <span>Aakaara Studios, New York · Every photograph on this page is our own work.</span>
  <div class="links"><a href="mailto:${CONTACT.email}">${CONTACT.email}</a><a href="tel:${CONTACT.phone.replace(/\s/g, '')}">${CONTACT.phone}</a><a href="${CONTACT.site}">aakaarastudios.com</a></div>
</div></footer>`;
  }

  function render(raw, slug, now = new Date()) {
    const m = model(raw, slug);
    const isExpired = expired(raw.validUntil, now);
    document.title = `${raw.names}, ${raw.label || 'Proposal'} · Aakaara Studios`;
    const notice = isExpired ? `<div class="expired" role="status">This proposal was held until ${esc(fmtDate(raw.validUntil))}. Prices and dates may have changed: <a href="mailto:${CONTACT.email}?subject=${encodeURIComponent('Updated proposal for ' + raw.names)}">ask us for an updated one</a>.</div>` : '';
    return notice + hero(m) + '<main>' + letter(m) + chapters(m) + films(m) + photos(m) + extras(m) + invest(m, isExpired) + terms(m, isExpired) + '</main>' + footer();
  }

  function missing() {
    return `<div class="state"><div><h1>This proposal isn’t here</h1><p>The link may be mistyped, or the proposal may have been taken down.<br>Write to us at <a href="mailto:${CONTACT.email}">${CONTACT.email}</a> and we’ll send it again.</p></div></div>`;
  }

  // ── boot ─────────────────────────────────────────────────────────
  const api = { render, model, typeOf, hoursOf, clock, dateRange, summaryRows, LIBRARY, EXTRAS, SAMPLE_FILMS };
  window.AakaaraProposal = api;

  const app = document.getElementById('app');
  if (!app) return;
  const params = new URLSearchParams(location.search);

  function show(raw, slug) {
    app.innerHTML = render(raw, slug);
  }

  if (params.has('preview')) {
    const draw = () => {
      try {
        const d = JSON.parse(localStorage.getItem(PREVIEW_KEY) || 'null');
        if (d) show(d.data, d.slug || 'preview'); else app.innerHTML = missing();
      } catch (e) { app.innerHTML = missing(); }
    };
    draw();
    window.addEventListener('message', e => { if (e.origin === location.origin && e.data === 'proposal:refresh') draw(); });
    window.addEventListener('storage', e => { if (e.key === PREVIEW_KEY) draw(); });
    return;
  }

  const slug = (location.pathname.match(/\/proposals\/([a-z0-9-]+)\/?$/i) || [])[1] || params.get('p');
  if (!slug || slug === 'proposal') { app.innerHTML = missing(); return; }
  fetch(`/proposals/clients/${encodeURIComponent(slug)}/proposal.json`, { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(raw => show(raw, slug))
    .catch(() => { app.innerHTML = missing(); });
})();
