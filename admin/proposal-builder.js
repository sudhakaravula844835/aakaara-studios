// Proposal Builder — turns a quote into a client proposal page.
//
// The page itself is /proposals/proposal.html (template) + proposal.js (renderer).
// This builder edits the proposal file (proposal.json) and previews it live:
// it writes the file to localStorage and the preview iframe redraws from there.
// Publishing = save the file to proposals/clients/<code>/proposal.json and deploy.

import { parseBrief } from './quote-utils.js';

const STORE_KEY = 'aakaaraProposalBuilder';
const PREVIEW_KEY = 'aakaaraProposalPreview';
const FROM_QUOTE_KEY = 'aakaaraProposalFromQuote';
const SITE = 'https://aakaarastudios.com';
const $ = id => document.getElementById(id);

let data = {};
let slug = '';
let slugAuto = true;
// Client details from the quote (email, phone, venue…). Kept in the builder only,
// never written into proposal.json, which is served publicly with the page.
let client = {};
const CLIENT_FIELDS = ['clientEmail', 'clientPhone', 'eventType', 'venueName', 'location', 'quoteDate', 'quoteRef', 'referralSource'];

// ── helpers ────────────────────────────────────────────────────────
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
// 10 characters from a 32-letter alphabet = 50 random bits, so a link can't be guessed
// from the client's names (256 is a multiple of 32, so b % 32 has no bias).
const code = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
const slugBase = names => names.toLowerCase().replace(/&|\band\b/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'client';
const makeSlug = names => `${slugBase(names)}-${code()}`;
const greetingFor = names => names ? `Dear ${names.replace(/\s*&\s*/g, ' and ')},` : '';
function prune(obj) {
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (v === '' || v === null || v === undefined || (Array.isArray(v) && !v.length && k !== 'events')) delete obj[k];
  }
  return obj;
}
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? '' : Number(v));
function setStatus(msg) { $('status').textContent = msg; if (msg) setTimeout(() => { if ($('status').textContent === msg) $('status').textContent = ''; }, 6000); }

// ── form → data ────────────────────────────────────────────────────
const SIMPLE = ['names', 'label', 'greeting', 'subtitle', 'intro', 'priceNote', 'standardRate', 'delivery', 'validUntil', 'validity'];
const OTHER_TERMS = 'Other terms';

// The quote generator's standard terms (its defaults for these fields).
const STANDARD_TERMS = [
  { title: 'Payment details', text: 'Deposit and remaining payment details will be shared in the contract after the final quote is agreed.' },
  { title: 'Data handling & RAW delivery', text: 'Please provide two external SSDs before the first scheduled event, formatted in exFAT for compatibility with Mac and Windows.\nStudio working SSD: 1 TB for bookings with up to three events, or 2 TB for bookings with more than three events. This drive will be used by the photography team for backup and editing.\nClient delivery SSD: 1 TB, which will be returned with all RAW data within one week of the wedding day or the final scheduled event, whichever is later.' },
  { title: 'Final deliverables & online gallery', text: 'All final edited photographs and films will be delivered through a private, password-protected online gallery. The gallery link and password will be shared with the client once the deliverables are ready, within the delivery timeline specified in this quote.' },
];

const PAYMENT_TERM = STANDARD_TERMS[0];
const DEFAULT_DATA_HANDLING = STANDARD_TERMS[1].text;
const DEFAULT_GALLERY_DELIVERY = STANDARD_TERMS[2].text;
const ENGAGEMENT_TRAVEL_NOTE = 'Shoot outside NYC: client covers travel & accommodation, same as the wedding.';

// ── deliverables, as in the quote generator ─────────────────────────
// Stored in proposal.json as `deliverables`; the page doesn't read it. The builder
// turns it into films, "Also included" cards, summary rows, price lines, add-ons,
// price notes and booking terms. Files made before this section have no
// `deliverables`: their lines are left exactly as they are until the section is edited.
const DEL_CHECKS = {
  delEdited: 'edited', delRaw: 'raw', delGallery: 'gallery', delSneakPeek: 'sneakPeek',
  delSecondShooter: 'second', delEngagement: 'engagement', delEngagementOutsideNyc: 'engagementOutsideNyc',
  delAddlHours: 'addlHours', delRush: 'rush',
};
const DEL_VALUES = {
  delLiveFee: 'liveFee', delEngagementNotes: 'engagementNotes', delEngagementPricing: 'engagementPricing',
  delEngagementFee: 'engagementFee', delAddlHoursRate: 'addlRate', delRushFee: 'rushFee',
  customNotes: 'customNotes', dataHandling: 'dataHandling', galleryDelivery: 'galleryDelivery',
};
const DEFAULT_DELIVERABLES = {
  edited: true, gallery: true, addlHours: true, addlRate: 150, engagementPricing: 'complimentary',
  dataHandling: DEFAULT_DATA_HANDLING, galleryDelivery: DEFAULT_GALLERY_DELIVERY,
};
const newProposal = () => ({
  events: [{}], terms: [PAYMENT_TERM], delivery: '10–12 weeks after the wedding',
  pricing: { model: 'hourly', travelType: 'none' }, deliverables: { ...DEFAULT_DELIVERABLES },
});

// The four film boxes add and remove these films (recognised again by filmKind).
const filmFor = (kind, isWedding = true) => ({
  teaser: { name: isWedding ? 'Wedding film teaser' : 'Teaser', note: 'A first look, made to share', min: 1, max: 2, teaser: true },
  highlight: { name: 'Highlight film', note: 'The best of every event, in one film', min: 3, max: 5, feature: true, covers: 'all' },
  doc: { name: isWedding ? 'Documentary wedding film' : 'Documentary film', note: 'The whole story, told in full', min: 8, max: 10, feature: true, covers: 'all', chip: 'Documentary film' },
  traditional: { name: 'Traditional video', note: 'Full-length coverage of the ceremonies', feature: true, covers: 'all', length: 'Full length' },
}[kind]);
// Films made before the boxes existed are recognised by name.
const filmKind = f => (f.teaser ? 'teaser' : /documentary/i.test(f.name) ? 'doc' : /traditional/i.test(f.name) ? 'traditional' : /highlight/i.test(f.name) ? 'highlight' : '');

export function deliverableLines(del, { live = false, hasPhotos = false } = {}) {
  const out = { keep: [], extras: [], priceLines: [], addons: [], priceNotes: [], terms: [] };
  if (!del) return out;
  const fee = v => (Number(v) > 0 ? Number(v) : 0);
  if (del.edited && !hasPhotos) out.keep.push(['Edited photographs', 'professional colour grading']);
  if (del.raw) out.keep.push(['RAW images', 'full set delivered']);
  if (del.gallery) out.keep.push(['Online gallery', 'private link, downloads enabled']);
  if (del.sneakPeek) out.keep.push(['Sneak peek', '5–10 photos within 48 hours']);
  if (del.second) out.extras.push({ title: 'Second photographer', text: 'A second photographer, so we catch both sides of every moment.', summary: ['Second photographer', 'included'] });
  if (live) {
    if (fee(del.liveFee)) out.priceLines.push(['Livestream', usd(fee(del.liveFee))]);
    else {
      out.addons.push(['Livestream', 'Fee quoted separately']);
      out.priceNotes.push('The livestream fee is quoted separately and is not included in this total.');
    }
  }
  if (del.engagement) {
    const charged = del.engagementPricing === 'charged';
    const f = fee(del.engagementFee);
    out.extras.push({
      title: 'Engagement session',
      text: del.engagementNotes || 'A pre-wedding couple shoot, before the big day.',
      summary: ['Engagement session', !charged ? 'complimentary' : f ? usd(f) : 'quoted separately'],
    });
    if (charged && f) out.priceLines.push(['Engagement / pre-wedding session', usd(f)]);
    else if (charged) {
      out.addons.push(['Engagement / pre-wedding session', 'Fee quoted separately']);
      out.priceNotes.push('The engagement session fee is quoted separately and is not included in this total.');
    } else out.addons.push(['Engagement / pre-wedding session', 'Complimentary']);
    if (del.engagementOutsideNyc) out.priceNotes.push(ENGAGEMENT_TRAVEL_NOTE);
  }
  if (del.addlHours) {
    out.addons.push(['Extra coverage, 2 hours shared across all events', 'Complimentary']);
    out.addons.push(['Further coverage after the complimentary hours', `${usd(fee(del.addlRate) || 150)}/hour`]);
  }
  if (del.rush) out.addons.push(['Rush / priority delivery', fee(del.rushFee) ? usd(fee(del.rushFee)) : 'Fee to be confirmed']);
  if (del.dataHandling) out.terms.push({ title: 'Data handling & RAW delivery', text: del.dataHandling });
  if (del.galleryDelivery) out.terms.push({ title: 'Final deliverables & online gallery', text: del.galleryDelivery });
  if (del.customNotes) out.terms.push({ title: 'Custom deliverable notes', text: del.customNotes });
  return out;
}
const sameRow = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const without = (list, auto) => (list || []).filter(x => !auto.some(y => sameRow(x, y)));

function readDeliverables() {
  const del = {};
  Object.entries(DEL_CHECKS).forEach(([id, k]) => { del[k] = $(id).checked; });
  Object.entries(DEL_VALUES).forEach(([id, k]) => { del[k] = $(id).type === 'number' ? num($(id).value) : $(id).value.trim(); });
  Object.keys(del).forEach(k => { if (del[k] === false || del[k] === '') delete del[k]; });
  return del;
}
function fillDeliverables(del) {
  Object.entries(DEL_CHECKS).forEach(([id, k]) => { $(id).checked = !!del?.[k]; });
  Object.entries(DEL_VALUES).forEach(([id, k]) => { $(id).value = del?.[k] ?? ''; });
  if (!$('delEngagementPricing').value) $('delEngagementPricing').value = 'complimentary';
}
function toggleDeliverableFields() {
  $('delLiveFeeWrap').hidden = !$('live').checked;
  $('delEngagementNotes').hidden = !$('delEngagement').checked;
  $('delEngagementOptions').hidden = !$('delEngagement').checked;
  $('delEngagementFeeWrap').hidden = $('delEngagementPricing').value !== 'charged';
  $('delAddlHoursRateWrap').hidden = !$('delAddlHours').checked;
  $('delRushFeeWrap').hidden = !$('delRush').checked;
  // A film box is ticked while its film is in the list.
  const kinds = new Set([...$('films').children].map(r => r.dataset.del).filter(Boolean));
  document.querySelectorAll('[data-film]').forEach(cb => { cb.checked = kinds.has(cb.dataset.film); });
}
function toggleFilm(kind, on) {
  if (on) {
    const row = addRow('films', 'filmRow', filmRowValues(filmFor(kind, /wedding/i.test($('eventType').value || $('label').value || 'wedding'))));
    row.dataset.del = kind;
  } else [...$('films').children].filter(r => r.dataset.del === kind).forEach(r => r.remove());
}
const filmRowValues = f => ({ ...f, kind: f.feature ? 'feature' : f.teaser ? 'teaser' : 'event' });

const pairs = id => [...$(id).children]
  .map(row => [row.querySelector('[data-k="0"]').value.trim(), row.querySelector('[data-k="1"]').value.trim()])
  .filter(([a, b]) => a || b);

function readForm() {
  const d = { ...data };
  SIMPLE.forEach(id => { d[id] = $(id).value.trim(); });
  const letter = $('letter').value.trim();
  d.letter = letter ? letter.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean) : '';
  const noun = $('noun').value;
  d.noun = noun === 'ceremony' ? ['ceremony', 'ceremonies'] : noun === 'session' ? ['session', 'sessions'] : '';
  d.price = num($('price').value);
  d.sample = $('sample').value ? { ...(data.sample?.slug === $('sample').value ? data.sample : {}), slug: $('sample').value } : '';

  const oldEvents = data.events || [];
  d.events = [...$('days').querySelectorAll('.day-block')].flatMap(block => {
    const date = block.querySelector('[data-d="date"]').value;
    const day = block.querySelector('[data-d="day"]').value.trim();
    return [...block.querySelectorAll('[data-event-item]')].map(row => {
      const prev = oldEvents[Number(row.dataset.i)] || {};
      const ev = { ...prev, date, day };
      row.querySelectorAll('[data-k]').forEach(inp => { ev[inp.dataset.k] = inp.type === 'number' ? num(inp.value) : inp.value.trim(); });
      return prune(ev);
    });
  });

  const oldFilms = data.films || [];
  d.films = [...$('films').children].map(row => {
    // A film just added by a box starts from that film's details (length, chip…).
    const prev = oldFilms[Number(row.dataset.i)] || (row.dataset.del ? filmFor(row.dataset.del) : {});
    const f = { ...prev };
    const v = k => row.querySelector(`[data-k="${k}"]`).value.trim();
    f.name = v('name'); f.note = v('note'); f.min = num(v('min')); f.max = num(v('max'));
    const kind = v('kind'), ev = v('event');
    delete f.feature; delete f.teaser; delete f.event;
    if (kind === 'feature') { f.feature = true; if (!f.covers) f.covers = 'all'; }
    else delete f.covers;
    if (kind === 'teaser') f.teaser = true;
    if (kind === 'event' && ev) f.event = ev;
    return prune(f);
  });

  const extras = [];
  const prevDrone = (data.extras || []).find(x => x.type === 'drone');
  const prevLive = (data.extras || []).find(x => x.type === 'livestream');
  if ($('drone').checked) extras.push(prevDrone || { type: 'drone', events: 'all' });
  if ($('live').checked) {
    const ev = $('liveEvent').value;
    extras.push({
      ...(prevLive || {}), type: 'livestream',
      title: ev ? `Livestream of the ${ev}` : 'Livestream',
      events: ev ? [ev] : 'all',
      // Keep a hand-written summary while it is still the same livestream.
      summary: prevLive?.summary && String(prevLive.events) === String(ev ? [ev] : 'all') ? prevLive.summary : ['Livestream', ev || 'ceremony'],
    });
  }
  // Deliverables: null for files made before the section, so their lines stay as they were.
  const del = data.deliverables ? readDeliverables() : null;
  const hasPhotos = d.events.some(e => Number(e.photos) > 0);
  const auto = deliverableLines(del, { live: $('live').checked, hasPhotos });
  d.deliverables = del || '';
  extras.push(...auto.extras);
  d.keep = auto.keep;
  [...$('customExtras').children].forEach(row => {
    const v = k => row.querySelector(`[data-k="${k}"]`).value.trim();
    if (!v('title')) return;
    extras.push(prune({ title: v('title'), text: v('text'), summary: [v('title'), v('sum') || 'included'] }));
  });
  d.extras = extras;

  if (!$('showIntro').checked) d.standardRate = '';
  const pricing = readPricing();
  d.pricing = pricing.model === 'custom' ? '' : prune({ ...pricing, extra: pairs('breakdown') });
  if (pricing.model === 'custom') d.priceBreakdown = [...auto.priceLines, ...pairs('breakdown')];
  else {
    const calc = calcPricing(pricing, dayHours(), [...auto.priceLines, ...pairs('breakdown')]);
    d.priceBreakdown = calc.lines;
    d.price = calc.total;
  }
  d.addons = [...auto.addons, ...pairs('addons')];
  d.priceNotes = [...auto.priceNotes, ...$('priceNotes').value.split('\n').map(l => l.trim()).filter(Boolean)];
  // Payment details first, then the notes from Deliverables, then the other terms.
  const manual = [...$('terms').children]
    .map(row => ({ title: row.querySelector('[data-k="title"]').value.trim(), text: row.querySelector('[data-k="text"]').value.trim() }))
    .filter(t => t.title || t.text);
  const autoTitles = new Set(auto.terms.map(t => t.title));
  const kept = manual.filter(t => !autoTitles.has(t.title));
  // Additional Terms, as in the quote: payment details, then the rest, then Extra Notes as "Other terms".
  const payment = $('paymentTerm').checked ? [PAYMENT_TERM] : [];
  const extraNotes = $('extraNotes').value.trim();
  d.terms = [
    ...payment, ...kept.filter(t => t.title === PAYMENT_TERM.title), ...auto.terms,
    ...kept.filter(t => t.title !== PAYMENT_TERM.title), ...(extraNotes ? [{ title: OTHER_TERMS, text: extraNotes }] : []),
  ];
  return prune(d);
}

// ── data → form ────────────────────────────────────────────────────
function fillForm() {
  SIMPLE.forEach(id => { $(id).value = data[id] ?? ''; });
  CLIENT_FIELDS.forEach(id => { $(id).value = client[id] ?? ''; });
  $('letter').value = Array.isArray(data.letter) ? data.letter.join('\n\n') : (data.letter || '');
  $('noun').value = data.noun?.[0] === 'ceremony' ? 'ceremony' : data.noun?.[0] === 'session' ? 'session' : 'event';
  $('price').value = data.price ?? '';
  $('sample').value = data.sample?.slug || '';
  $('slug').value = slug;

  // One day block per run of events that share a date (or a day label).
  $('days').textContent = '';
  let block = null, key = null;
  (data.events || []).forEach((ev, i) => {
    const k = `${ev.date || ''}|${ev.day || ''}`;
    if (!block || k !== key) { block = addDay(ev, false); key = k; }
    addEventItem(block, ev, i);
  });
  if (!$('days').children.length) addDay();
  updateDays();
  $('films').textContent = '';
  (data.films || []).forEach((f, i) => {
    const row = addRow('films', 'filmRow', filmRowValues(f), i);
    const kind = filmKind(f);
    if (kind) row.dataset.del = kind;
  });
  // What the deliverables add is shown by the deliverables; the lists below show the rest.
  const del = data.deliverables || null;
  fillDeliverables(del);
  const auto = deliverableLines(del, {
    live: (data.extras || []).some(x => x.type === 'livestream'),
    hasPhotos: (data.events || []).some(e => Number(e.photos) > 0),
  });
  const extras = data.extras || [];
  $('drone').checked = extras.some(x => x.type === 'drone');
  const live = extras.find(x => x.type === 'livestream');
  $('live').checked = !!live;
  $('customExtras').textContent = '';
  without(extras.filter(x => !x.type), auto.extras).forEach(x => addRow('customExtras', 'extraRow', { title: x.title, text: x.text, sum: x.summary?.[1] || '' }));
  refreshEventSelects(Array.isArray(live?.events) ? live.events[0] : '');

  const pr = data.pricing || { model: 'custom' };
  $('pricingModel').value = pr.model || 'custom';
  $('hourlyRate').value = pr.hourlyRate ?? '';
  $('flatRate').value = pr.flatRate ?? '';
  $('travelType').value = pr.travelType || 'none';
  $('travelAmount').value = pr.travelAmount ?? '';
  $('showIntro').checked = !!data.standardRate;
  $('breakdown').textContent = '';
  (data.pricing ? data.pricing.extra || [] : without(data.priceBreakdown, auto.priceLines)).forEach(([a, b]) => addRow('breakdown', 'pairRow', { 0: a, 1: b }));
  togglePricingFields();
  $('addons').textContent = '';
  without(data.addons, auto.addons).forEach(([a, b]) => addRow('addons', 'pairRow', { 0: a, 1: b }));
  $('priceNotes').value = (data.priceNotes || []).filter(n => !auto.priceNotes.includes(n)).join('\n');
  $('terms').textContent = '';
  const autoTitles = new Set(auto.terms.map(t => t.title));
  const terms = (data.terms || []).filter(t => !autoTitles.has(t.title));
  const isPayment = t => sameRow(t, PAYMENT_TERM);
  const other = terms.find(t => t.title === OTHER_TERMS);
  $('paymentTerm').checked = terms.some(isPayment);
  $('extraNotes').value = other?.text || '';
  terms.filter(t => !isPayment(t) && t !== other).forEach(t => addRow('terms', 'termRow', t));
  toggleDeliverableFields();
}

// ── pricing: hourly or package, as in the quote generator ──────────
const usd = n => `$${Number(n).toLocaleString()}`;
const amountOf = v => (/^\$[\d,]+(\.\d+)?$/.test(v) ? Number(v.replace(/[$,]/g, '')) : null);

function readPricing() {
  return {
    model: $('pricingModel').value,
    hourlyRate: num($('hourlyRate').value),
    flatRate: num($('flatRate').value),
    travelType: $('travelType').value,
    travelAmount: num($('travelAmount').value),
  };
}

// Hours per day block, from its events' times (or hours), labelled as the quote labels them.
function dayHours() {
  return [...$('days').querySelectorAll('.day-block')].map((block, i) => {
    const date = block.querySelector('[data-d="date"]').value;
    const day = block.querySelector('[data-d="day"]').value.trim();
    let label = day || `Day ${i + 1}`;
    if (date) label = new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const hours = [...block.querySelectorAll('[data-event-item]')].reduce((h, item) => h + eventHours(item), 0);
    return { label, hours: Math.round(hours * 100) / 100 };
  });
}

// The price and its lines, worded the way the quote generator words them for the page.
export function calcPricing(p, days, extra = []) {
  const rate = Number(p.hourlyRate) || 0;
  const lines = [];
  let base = 0;
  if (p.model === 'hourly') {
    days.filter(d => d.hours).forEach(d => {
      lines.push([`${d.label} · ${d.hours} ${d.hours === 1 ? 'hour' : 'hours'} × ${usd(rate)}`, usd(d.hours * rate)]);
      base += d.hours * rate;
    });
  } else {
    base = Number(p.flatRate) || 0;
    lines.push(['Package rate, all-inclusive coverage', usd(base)]);
  }
  const travel = p.travelType === 'fixed' ? Number(p.travelAmount) || 0 : 0;
  if (p.travelType === 'fixed') lines.push(['Travel & accommodation', usd(travel)]);
  if (p.travelType === 'separate') lines.push(['Travel & accommodation', 'Calculated separately']);
  if (p.travelType === 'included') lines.push(['Travel & accommodation', 'Included']);
  const extraSum = extra.reduce((sum, [, v]) => sum + (amountOf(v) || 0), 0);
  return { lines: [...lines, ...extra], base, travel, extraSum, total: base + travel + extraSum };
}

function togglePricingFields() {
  const model = $('pricingModel').value;
  const auto = model !== 'custom';
  $('hourlyRateGroup').hidden = model !== 'hourly';
  $('flatRateGroup').hidden = model !== 'flat';
  $('travelRow').hidden = !auto;
  $('travelAmountGroup').hidden = !auto || $('travelType').value !== 'fixed';
  $('standardRate').hidden = !$('showIntro').checked;
  $('price').readOnly = auto;
  $('price').title = auto ? 'Worked out from the pricing above' : '';
  $('breakdownHeading').textContent = auto ? 'Other lines in the total' : 'How the price adds up';
  $('breakdownHint').textContent = auto
    ? 'For paid extras such as a livestream. Lines with an amount are added to the price.'
    : 'Each line as the client sees it, e.g. “Wedding day · 8 hours × $400” and “$3,200”.';
}

// Custom keeps every worked-out line so nothing is lost; hourly/package drop
// those lines from the list again, since they're worked out (else counted twice).
const AUTO_LINE = /× \$|^Package rate|^Travel & accommodation$/;
function switchPricingModel(model) {
  const autoLines = deliverableLines(data.deliverables, {
    live: $('live').checked, hasPhotos: (data.events || []).some(e => Number(e.photos) > 0),
  }).priceLines;
  const lines = model === 'custom'
    ? (data.pricing ? without(data.priceBreakdown, autoLines) : pairs('breakdown'))
    : pairs('breakdown').filter(([l]) => !AUTO_LINE.test(l));
  $('breakdown').textContent = '';
  lines.forEach(([a, b]) => addRow('breakdown', 'pairRow', { 0: a, 1: b }));
}

// The quote generator's pricing summary, for hourly and package pricing.
function renderPricingPreview() {
  const box = $('pricingPreview');
  box.textContent = '';
  const p = readPricing();
  if (p.model === 'custom') return;
  const row = (l, r, cls = 'pr-row') => {
    const el = Object.assign(document.createElement('div'), { className: cls });
    el.append(Object.assign(document.createElement('span'), { textContent: l }), Object.assign(document.createElement('span'), { textContent: r }));
    box.appendChild(el);
    return el;
  };
  const days = dayHours();
  const calc = calcPricing(p, days, pairs('breakdown'));
  if (p.model === 'hourly') {
    const rate = Number(p.hourlyRate) || 0;
    days.forEach(d => row(`${d.label}: ${d.hours} hrs × ${usd(rate)}`, usd(d.hours * rate)));
    row(`Base Total (${days.reduce((sum, d) => sum + d.hours, 0)} hours)`, usd(calc.base));
  } else row('Package Rate', usd(calc.base));
  if (p.travelType === 'fixed') row('Travel & Accommodation', usd(calc.travel));
  if (p.travelType === 'separate') row('Travel & Accommodation', 'Billed Separately');
  if (p.travelType === 'included') row('Travel & Accommodation', 'Included');
  pairs('breakdown').forEach(([l, v]) => row(l, v));
  box.appendChild(Object.assign(document.createElement('div'), { className: 'pr-divider' }));
  const t = row('Estimated Total', usd(calc.total), 'pr-total');
  t.firstChild.className = 'pr-lbl';
  t.lastChild.className = 'pr-val';
}

// The price lines should add up to the price; say so when they don't.
function checkBreakdown() {
  const out = $('breakdownCheck');
  if (data.pricing) { out.textContent = ''; out.classList.remove('warn'); return; }
  const amounts = (data.priceBreakdown || []).map(([, v]) => amountOf(v)).filter(n => n !== null);
  if (!amounts.length || data.price == null) { out.textContent = ''; out.classList.remove('warn'); return; }
  const sum = amounts.reduce((a, b) => a + b, 0);
  const ok = sum === Number(data.price);
  out.textContent = ok ? `The lines add up to the price ($${sum.toLocaleString()}).` : `The lines add up to $${sum.toLocaleString()}, but the price is $${Number(data.price).toLocaleString()}.`;
  out.classList.toggle('warn', !ok);
}

function addRow(listId, templateId, values = {}, index = -1) {
  const row = $(templateId).content.firstElementChild.cloneNode(true);
  row.dataset.i = index;
  $(listId).appendChild(row);
  if (listId === 'films') fillEventOptions(row.querySelector('[data-k="event"]'));
  row.querySelectorAll('[data-k]').forEach(inp => { if (values[inp.dataset.k] != null) inp.value = values[inp.dataset.k]; });
  return row;
}

// ── event schedule (day blocks, as in the quote generator) ─────────
function labelInputs(root) {
  root.querySelectorAll('.field-group').forEach(g => {
    const label = g.querySelector('.field-label')?.firstChild?.textContent.trim();
    const input = g.querySelector('input, select, textarea');
    if (label && input && !input.id) input.setAttribute('aria-label', label);
  });
}
function addDay(values = {}, withEvent = true) {
  const block = $('dayTemplate').content.firstElementChild.cloneNode(true);
  block.querySelector('[data-d="date"]').value = values.date || '';
  block.querySelector('[data-d="day"]').value = values.day || '';
  labelInputs(block);
  $('days').appendChild(block);
  if (withEvent) addEventItem(block);
  updateDays();
  return block;
}
function addEventItem(block, values = {}, index = -1) {
  const item = $('eventTemplate').content.firstElementChild.cloneNode(true);
  item.dataset.i = index;
  item.querySelectorAll('[data-k]').forEach(inp => { if (values[inp.dataset.k] != null) inp.value = values[inp.dataset.k]; });
  labelInputs(item);
  block.querySelector('.events-container').appendChild(item);
  return item;
}
const toMin = t => { if (!t) return null; const [h, m] = t.split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
function eventHours(item) {
  const v = k => item.querySelector(`[data-k="${k}"]`).value;
  const a = toMin(v('start')), b = toMin(v('end'));
  if (a != null && b != null) return ((b - a + 1440) % 1440 || 1440) / 60;
  return Number(v('hours')) || 0;
}
// Day N labels, event numbers, photo pills and the auto hours/photo totals.
function updateDays() {
  [...$('days').children].forEach((block, di) => {
    block.querySelector('.day-label').textContent = `Day ${di + 1}`;
    let hours = 0, photos = 0;
    block.querySelectorAll('[data-event-item]').forEach((item, ei) => {
      item.querySelector('.event-num').textContent = `Event ${ei + 1}`;
      hours += eventHours(item);
      const n = Number(item.querySelector('[data-k="photos"]').value) || 0;
      photos += n;
      let pill = item.querySelector('.photo-pill');
      if (n > 0) {
        if (!pill) { pill = Object.assign(document.createElement('div'), { className: 'photo-pill' }); item.querySelector('.event-body').appendChild(pill); }
        pill.textContent = `${n} photos`;
      } else pill?.remove();
    });
    const total = block.querySelector('[data-d="total"]');
    total.value = hours ? String(Math.round(hours * 100) / 100) : '';
    total.classList.toggle('hours-auto', hours > 0);
    const foot = block.querySelector('.day-photo-total');
    foot.textContent = '';
    if (photos) {
      const val = Object.assign(document.createElement('span'), { className: 'total-val', textContent: photos });
      foot.append('Day photos: ', val);
    }
  });
}

function eventNames() {
  return [...$('days').querySelectorAll('[data-k="name"]')].map(i => i.value.trim()).filter(Boolean);
}
function fillEventOptions(select, keep = select.value) {
  select.textContent = '';
  select.append(new Option('—', ''));
  eventNames().forEach(n => select.append(new Option(n, n)));
  select.value = eventNames().includes(keep) ? keep : '';
}
function refreshEventSelects(liveKeep) {
  $('films').querySelectorAll('[data-k="event"]').forEach(s => fillEventOptions(s, s.value || (data.films || [])[Number(s.closest('.item').dataset.i)]?.event));
  const keep = liveKeep ?? $('liveEvent').value;
  fillEventOptions($('liveEvent'), keep);
  $('liveEvent').options[0].text = 'The whole celebration';
  $('liveEventWrap').hidden = !$('live').checked;
}

// ── sync ───────────────────────────────────────────────────────────
let raf = 0;
function sync() {
  data = readForm();
  if (slugAuto && data.names) { slug = slug && slug.startsWith(slugBase(data.names) + '-') ? slug : makeSlug(data.names); $('slug').value = slug; }
  slug = $('slug').value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
  // Re-index rows so preserved fields (custom photos etc.) stay with their row.
  [...$('days').querySelectorAll('[data-event-item]')].forEach((r, i) => { r.dataset.i = i; });
  CLIENT_FIELDS.forEach(id => { client[id] = $(id).value.trim(); });
  updateDays();
  [...$('films').children].forEach((r, i) => { r.dataset.i = i; });
  write(STORE_KEY, { slug, slugAuto, data, client: prune({ ...client }) });
  write(PREVIEW_KEY, { slug: slug || 'preview', data });
  const url = slug ? `${SITE}/proposals/${slug}` : '';
  $('linkOut').textContent = url || '—';
  $('linkOut').href = url || '#';
  $('folderOut').textContent = `proposals/clients/${slug || '<code>'}/proposal.json`;
  if (data.pricing) $('price').value = data.price ?? '';
  togglePricingFields();
  toggleDeliverableFields();
  renderPricingPreview();
  checkBreakdown();
  if (!$('json').matches(':focus')) $('json').value = JSON.stringify(data, null, 2);
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => $('preview').contentWindow?.postMessage('proposal:refresh', location.origin));
}

// ── from the quote generator ───────────────────────────────────────
const TIME_RANGE = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(?:–|-|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i;
const to24 = (h, m, ap) => `${String((Number(h) % 12) + (/pm/i.test(ap) ? 12 : 0)).padStart(2, '0')}:${m || '00'}`;
const durHours = t => { const m = String(t || '').match(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h\b)/i); return m ? Number(m[1]) : ''; };

export function proposalFromQuote(draft, total, today = new Date(), fromQuote = {}) {
  const names = (draft.clientName || '').trim();
  const type = draft.eventType || '';
  const isWedding = /wedding/i.test(type);
  const events = (draft.days || []).flatMap(day => (day.events || []).filter(e => (e.name || '').trim()).map(e => {
    const ev = { date: day.date || '', name: e.name.trim(), photos: num(e.photos) };
    const range = TIME_RANGE.exec(`${e.dur || ''} ${e.notes || ''}`);
    if (range) { ev.start = to24(range[1], range[2], range[3]); ev.end = to24(range[4], range[5], range[6]); }
    else ev.hours = durHours(e.dur);
    return prune(ev);
  }));
  const films = [['delTeaser', 'teaser'], ['delHighlight', 'highlight'], ['delDoc', 'doc'], ['delTraditional', 'traditional']]
    .filter(([k]) => draft[k]).map(([, kind]) => filmFor(kind, isWedding));
  const extras = [];
  if (draft.delDrone) extras.push({ type: 'drone', events: 'all' });
  if (draft.delLive) extras.push({ type: 'livestream', title: 'Livestream', events: 'all', summary: ['Livestream', 'ceremony'] });
  // The quote's deliverables and add-ons; the builder words them for the page.
  const deliverables = prune({
    edited: !!draft.delEdited, raw: !!draft.delRaw, gallery: !!draft.delGallery, sneakPeek: !!draft.delSneakPeek,
    second: !!draft.delSecondShooter, liveFee: num(draft.delLiveFee),
    engagement: !!draft.delEngagement, engagementNotes: (draft.delEngagementNotes || '').trim(),
    engagementPricing: draft.delEngagementPricing || 'complimentary', engagementFee: num(draft.delEngagementFee),
    engagementOutsideNyc: !!draft.delEngagementOutsideNyc,
    addlHours: !!draft.delAddlHours, addlRate: num(draft.delAddlHoursRate), rush: !!draft.delRush, rushFee: num(draft.delRushFee),
    customNotes: (draft.customNotes || '').trim(),
    dataHandling: (draft.dataHandling ?? DEFAULT_DATA_HANDLING).trim(),
    galleryDelivery: (draft.galleryDelivery ?? DEFAULT_GALLERY_DELIVERY).trim(),
  });
  Object.keys(deliverables).forEach(k => { if (deliverables[k] === false) delete deliverables[k]; });
  const validDays = Number((draft.validity || '').match(/(\d+)\s*day/i)?.[1]);
  let validUntil = '';
  if (validDays) { const d = new Date(today); d.setDate(d.getDate() + validDays); validUntil = d.toISOString().slice(0, 10); }
  const timeline = (draft.timeline || '').trim();
  return prune({
    names,
    label: type ? `${type} proposal` : 'Proposal',
    greeting: greetingFor(names),
    noun: isWedding ? ['ceremony', 'ceremonies'] : '',
    letter: [`Thank you for thinking of us${type ? ` for your ${type.toLowerCase()}` : ''}. This page sets out how we would cover it, and everything you will keep afterwards.`],
    events,
    films,
    extras,
    sample: isWedding ? { slug: 'pooja-amit-wedding', kicker: 'A wedding we’ve filmed' } : '',
    priceBreakdown: draft.pricingModel ? [] : fromQuote.priceBreakdown || [],
    price: num(total),
    pricing: draft.pricingModel ? prune({
      model: draft.pricingModel === 'flat' ? 'flat' : 'hourly',
      hourlyRate: num(draft.hourlyRate),
      flatRate: num(draft.flatRate),
      travelType: draft.travelType || 'none',
      travelAmount: num(draft.travelAmount),
    }) : '',
    delivery: timeline ? `${timeline} after the ${isWedding ? 'wedding' : 'event'}` : '',
    validUntil,
    validity: (draft.validity || '').trim(),
    standardRate: fromQuote.standardRate || '',
    deliverables,
    // Payment details and "Other terms"; the deliverables add their own notes.
    terms: (fromQuote.terms || [PAYMENT_TERM]).filter(t => !/^(Data handling|Final deliverables|Custom deliverable)/.test(t.title)),
  });
}

export const clientFromQuote = draft => prune(Object.fromEntries(CLIENT_FIELDS.map(k => [k, (draft[k] || '').trim()])));

function importQuote() {
  const handoff = read(FROM_QUOTE_KEY);
  const draft = handoff?.draft || read('aakaaraQuoteDraft:v2');
  if (!draft) { setStatus('No quote found. Open the Quote Generator and fill in a quote first.'); return; }
  if (data.events?.length && !confirm('Replace this proposal with the current quote?')) return;
  data = proposalFromQuote(draft, handoff?.total ?? '', new Date(), handoff || {});
  client = clientFromQuote(draft);
  slug = makeSlug(data.names || 'client'); slugAuto = true;
  fillForm(); sync();
  const quoted = num(handoff?.total);
  setStatus(quoted !== '' && data.pricing && data.price !== quoted
    ? `Filled from the quote, but the event hours give $${Number(data.price).toLocaleString()} where the quote says $${quoted.toLocaleString()}. Check the times in the schedule.`
    : `Filled from the quote for ${data.names || 'this client'}. Check the times, photos and wording.`);
}

// "Valid for 14 days" → held until the quote date (or today) + 14 days.
export function heldUntil(validity, from) {
  const days = Number(String(validity || '').match(/(\d+)\s*day/i)?.[1]);
  const start = from ? new Date(`${from}T12:00:00`) : new Date();
  if (!days || Number.isNaN(start.getTime())) return '';
  start.setDate(start.getDate() + days);
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
}

// Event type sets the page label and what the events are called; both stay editable.
function applyEventType(type) {
  if (!type) return;
  $('label').value = `${type} proposal`;
  $('noun').value = /wedding/i.test(type) ? 'ceremony' : /portrait|maternity|newborn|family|engagement/i.test(type) ? 'session' : 'event';
}

// Quick Import: same parser as the quote generator.
function importBrief() {
  const text = $('quickImportText').value.trim();
  if (!text) return;
  const parsed = parseBrief(text);
  if (parsed.clientName) {
    $('names').value = parsed.clientName;
    if (!$('greeting').dataset.touched) $('greeting').value = greetingFor(parsed.clientName);
  }
  if (parsed.clientEmail) $('clientEmail').value = parsed.clientEmail;
  if (parsed.location) $('location').value = parsed.location;
  if (parsed.eventType) {
    const opt = [...$('eventType').options].find(o => o.value.toLowerCase() === parsed.eventType.toLowerCase());
    if (opt) { $('eventType').value = opt.value; applyEventType(opt.value); }
  }
  $('importStatus').textContent = 'Brief imported.';
  setTimeout(() => { $('importStatus').textContent = ''; }, 3000);
  sync();
}

// ── wiring ─────────────────────────────────────────────────────────
function init() {
  const saved = read(STORE_KEY);
  if (new URLSearchParams(location.search).has('fromQuote')) {
    if (saved) { data = saved.data || {}; slug = saved.slug || ''; slugAuto = saved.slugAuto ?? true; client = saved.client || {}; }
    fillForm();
    importQuote();
    history.replaceState(null, '', location.pathname);
  } else {
    if (saved) { data = saved.data || {}; slug = saved.slug || ''; slugAuto = saved.slugAuto ?? true; client = saved.client || {}; }
    else data = newProposal();
    fillForm(); sync();
  }

  // Editing Deliverables on a file made before that section starts using it.
  const adopt = e => { if (!data.deliverables && e.target.closest?.('#sectionDeliverables') && !e.target.closest('#films, #customExtras, #sample')) data.deliverables = {}; };
  $('builder').addEventListener('input', e => {
    if (e.target.id === 'json') return;
    adopt(e);
    if (e.target.id === 'slug') slugAuto = false;
    if (e.target.id === 'names' && !$('greeting').dataset.touched) $('greeting').value = greetingFor(e.target.value.trim());
    if (e.target.id === 'greeting') $('greeting').dataset.touched = '1';
    if (e.target.id === 'validity' || (e.target.id === 'quoteDate' && $('validity').value.trim())) {
      const until = heldUntil($('validity').value, $('quoteDate').value);
      if (until) $('validUntil').value = until;
    }
    if (e.target.dataset.k === 'name' && e.target.closest('#days')) refreshEventSelects();
    if (e.target.id === 'quickImportText') return;
    sync();
  });
  $('builder').addEventListener('change', e => {
    adopt(e);
    if (e.target.id === 'live') refreshEventSelects();
    if (e.target.dataset.film) toggleFilm(e.target.dataset.film, e.target.checked);
    if (e.target.id === 'eventType') applyEventType(e.target.value);
    // Runs before sync() re-reads the lines (the select's input event is stopped below).
    if (e.target.id === 'pricingModel') switchPricingModel(e.target.value);
    if (e.target.id === 'quickImportText') return;
    sync();
  });
  $('builder').addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'addEvent') { addEventItem(btn.closest('.day-block')).querySelector('[data-k="name"]').focus(); }
    if (act === 'removeEvent') {
      const block = btn.closest('.day-block');
      btn.closest('[data-event-item]').remove();
      if (!block.querySelector('[data-event-item]')) block.remove();
    }
    if (act === 'removeDay') btn.closest('.day-block').remove();
    if (['addEvent', 'removeEvent', 'removeDay'].includes(act)) {
      if (!$('days').children.length) addDay();
      updateDays(); refreshEventSelects(); sync(); return;
    }
    const row = btn.closest('.item');
    if (btn.dataset.act === 'remove') row.remove();
    if (btn.dataset.act === 'up' && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
    if (btn.dataset.act === 'down' && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row);
    // Rows keep their old data-i until sync(), so readForm() still finds each row's stored fields.
    refreshEventSelects(); sync();
  });

  $('pricingModel').addEventListener('input', e => e.stopPropagation());
  // Film boxes too: their film is added in the change handler, before the boxes are redrawn from the list.
  document.querySelectorAll('[data-film]').forEach(cb => cb.addEventListener('input', e => e.stopPropagation()));
  $('addDay').addEventListener('click', () => { addDay().querySelector('[data-d="date"]').focus(); refreshEventSelects(); sync(); });
  $('importBtn').addEventListener('click', importBrief);
  $('addFilm').addEventListener('click', () => { addRow('films', 'filmRow'); refreshEventSelects(); sync(); });
  $('addEventFilms').addEventListener('click', () => {
    const have = new Set((data.films || []).map(f => f.event));
    eventNames().filter(n => !have.has(n)).forEach(n => {
      const row = addRow('films', 'filmRow', { name: `${n} film`, kind: 'event', min: 1, max: 2 });
      row.querySelector('[data-k="event"]').value = n;
    });
    sync();
  });
  $('addBreakdown').addEventListener('click', () => { addRow('breakdown', 'pairRow'); sync(); });
  $('addAddon').addEventListener('click', () => { addRow('addons', 'pairRow'); sync(); });
  $('addTerm').addEventListener('click', () => { addRow('terms', 'termRow'); sync(); });
  $('addStandardTerms').addEventListener('click', () => {
    const have = new Set((data.terms || []).map(t => t.title));
    if (!have.has(PAYMENT_TERM.title)) $('paymentTerm').checked = true;
    if (!data.deliverables) data.deliverables = {};
    if (!$('dataHandling').value.trim()) $('dataHandling').value = DEFAULT_DATA_HANDLING;
    if (!$('galleryDelivery').value.trim()) $('galleryDelivery').value = DEFAULT_GALLERY_DELIVERY;
    sync();
  });
  $('addExtra').addEventListener('click', () => { addRow('customExtras', 'extraRow'); sync(); });
  $('newCode').addEventListener('click', () => { slug = makeSlug(data.names || 'client'); slugAuto = false; $('slug').value = slug; sync(); });

  $('importQuoteBtn').addEventListener('click', importQuote);
  $('backBtn').addEventListener('click', () => { location.href = 'quote-generator.html'; });
  $('newBtn').addEventListener('click', () => {
    if (!confirm('Start a new proposal? The current one stays only if you downloaded it.')) return;
    data = newProposal(); client = {}; slug = ''; slugAuto = true; delete $('greeting').dataset.touched;
    fillForm(); sync();
  });
  $('openFile').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      data = JSON.parse(await file.text());
      slug = file.webkitRelativePath?.split('/').at(-2) || prompt('Link code for this proposal (the folder name under proposals/clients/):', slug) || slug;
      slugAuto = false; fillForm(); sync();
      setStatus(`Opened ${file.name}.`);
    } catch { setStatus('That file isn’t a proposal file.'); }
    e.target.value = '';
  });

  $('downloadBtn').addEventListener('click', () => {
    if (!slug) { setStatus('Add the names first, so the proposal has a link.'); return; }
    const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'proposal.json' });
    a.click(); URL.revokeObjectURL(a.href);
    setStatus(`Downloaded. Put it in proposals/clients/${slug}/ and deploy.`);
  });
  $('copyBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(data, null, 2)); setStatus('Copied.'); } catch { setStatus('Couldn’t copy. Use “Edit the file directly” instead.'); }
  });
  $('phoneBtn').addEventListener('click', () => {
    const on = document.body.classList.toggle('phone-preview');
    $('phoneBtn').textContent = on ? 'Desktop preview' : 'Phone preview';
  });
  $('applyJson').addEventListener('click', () => {
    try { data = JSON.parse($('json').value); fillForm(); sync(); setStatus('Applied.'); } catch (err) { setStatus(`Not valid: ${err.message}`); }
  });
  $('preview').addEventListener('load', sync);
}

if (document.getElementById('builder')) init();
