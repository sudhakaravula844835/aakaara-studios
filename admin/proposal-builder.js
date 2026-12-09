// Proposal Builder — turns a quote into a client proposal page.
//
// The page itself is /proposals/proposal.html (template) + proposal.js (renderer).
// This builder edits the proposal file (proposal.json) and previews it live:
// it writes the file to localStorage and the preview iframe redraws from there.
// Publishing = save the file to proposals/clients/<code>/proposal.json and deploy.

const STORE_KEY = 'aakaaraProposalBuilder';
const PREVIEW_KEY = 'aakaaraProposalPreview';
const FROM_QUOTE_KEY = 'aakaaraProposalFromQuote';
const SITE = 'https://aakaarastudios.com';
const $ = id => document.getElementById(id);

let data = {};
let slug = '';
let slugAuto = true;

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
const SIMPLE = ['names', 'label', 'greeting', 'subtitle', 'intro', 'priceNote', 'standardRate', 'delivery', 'validUntil'];

// The quote generator's standard terms (its defaults for these fields).
const STANDARD_TERMS = [
  { title: 'Payment details', text: 'Deposit and remaining payment details will be shared in the contract after the final quote is agreed.' },
  { title: 'Data handling & RAW delivery', text: 'Please provide two external SSDs before the first scheduled event, formatted in exFAT for compatibility with Mac and Windows.\nStudio working SSD: 1 TB for bookings with up to three events, or 2 TB for bookings with more than three events. This drive will be used by the photography team for backup and editing.\nClient delivery SSD: 1 TB, which will be returned with all RAW data within one week of the wedding day or the final scheduled event, whichever is later.' },
  { title: 'Final deliverables & online gallery', text: 'All final edited photographs and films will be delivered through a private, password-protected online gallery. The gallery link and password will be shared with the client once the deliverables are ready, within the delivery timeline specified in this quote.' },
];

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
  d.events = [...$('events').children].map(row => {
    const prev = oldEvents[Number(row.dataset.i)] || {};
    const ev = { ...prev };
    row.querySelectorAll('[data-k]').forEach(inp => { ev[inp.dataset.k] = inp.type === 'number' ? num(inp.value) : inp.value.trim(); });
    return prune(ev);
  });

  const oldFilms = data.films || [];
  d.films = [...$('films').children].map(row => {
    const prev = oldFilms[Number(row.dataset.i)] || {};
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
      summary: ['Livestream', ev || 'ceremony'],
    });
  }
  [...$('customExtras').children].forEach(row => {
    const v = k => row.querySelector(`[data-k="${k}"]`).value.trim();
    if (!v('title')) return;
    extras.push(prune({ title: v('title'), text: v('text'), summary: [v('title'), v('sum') || 'included'] }));
  });
  d.extras = extras;

  d.priceBreakdown = pairs('breakdown');
  d.addons = pairs('addons');
  d.priceNotes = $('priceNotes').value.split('\n').map(l => l.trim()).filter(Boolean);
  d.terms = [...$('terms').children]
    .map(row => ({ title: row.querySelector('[data-k="title"]').value.trim(), text: row.querySelector('[data-k="text"]').value.trim() }))
    .filter(t => t.title || t.text);
  return prune(d);
}

// ── data → form ────────────────────────────────────────────────────
function fillForm() {
  SIMPLE.forEach(id => { $(id).value = data[id] ?? ''; });
  $('letter').value = Array.isArray(data.letter) ? data.letter.join('\n\n') : (data.letter || '');
  $('noun').value = data.noun?.[0] === 'ceremony' ? 'ceremony' : data.noun?.[0] === 'session' ? 'session' : 'event';
  $('price').value = data.price ?? '';
  $('sample').value = data.sample?.slug || '';
  $('slug').value = slug;

  $('events').textContent = '';
  (data.events || []).forEach((ev, i) => addRow('events', 'eventRow', ev, i));
  $('films').textContent = '';
  (data.films || []).forEach((f, i) => addRow('films', 'filmRow', {
    ...f, kind: f.feature ? 'feature' : f.teaser ? 'teaser' : 'event',
  }, i));
  const extras = data.extras || [];
  $('drone').checked = extras.some(x => x.type === 'drone');
  const live = extras.find(x => x.type === 'livestream');
  $('live').checked = !!live;
  $('customExtras').textContent = '';
  extras.filter(x => !x.type).forEach(x => addRow('customExtras', 'extraRow', { title: x.title, text: x.text, sum: x.summary?.[1] || '' }));
  refreshEventSelects(Array.isArray(live?.events) ? live.events[0] : '');

  $('breakdown').textContent = '';
  (data.priceBreakdown || []).forEach(([a, b]) => addRow('breakdown', 'pairRow', { 0: a, 1: b }));
  $('addons').textContent = '';
  (data.addons || []).forEach(([a, b]) => addRow('addons', 'pairRow', { 0: a, 1: b }));
  $('priceNotes').value = (data.priceNotes || []).join('\n');
  $('terms').textContent = '';
  (data.terms || []).forEach(t => addRow('terms', 'termRow', t));
}

// The price lines should add up to the price; say so when they don't.
function checkBreakdown() {
  const out = $('breakdownCheck');
  const amounts = (data.priceBreakdown || []).map(([, v]) => /^\$[\d,]+(\.\d+)?$/.test(v) ? Number(v.replace(/[$,]/g, '')) : null).filter(n => n !== null);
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

function eventNames() {
  return [...$('events').children].map(r => r.querySelector('[data-k="name"]').value.trim()).filter(Boolean);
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
  [...$('events').children].forEach((r, i) => { r.dataset.i = i; });
  [...$('films').children].forEach((r, i) => { r.dataset.i = i; });
  write(STORE_KEY, { slug, slugAuto, data });
  write(PREVIEW_KEY, { slug: slug || 'preview', data });
  const url = slug ? `${SITE}/proposals/${slug}` : '';
  $('linkOut').textContent = url || '—';
  $('linkOut').href = url || '#';
  $('folderOut').textContent = `proposals/clients/${slug || '<code>'}/proposal.json`;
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
  const films = [];
  if (draft.delTeaser) films.push({ name: isWedding ? 'Wedding film teaser' : 'Teaser', note: 'A first look, made to share', min: 1, max: 2, teaser: true });
  if (draft.delHighlight) films.push({ name: 'Highlight film', note: 'The best of every event, in one film', min: 3, max: 5, feature: true, covers: 'all' });
  if (draft.delDoc) films.push({ name: isWedding ? 'Documentary wedding film' : 'Documentary film', note: 'The whole story, told in full', min: 8, max: 10, feature: true, covers: 'all', chip: 'Documentary film' });
  if (draft.delTraditional) films.push({ name: 'Traditional video', note: 'Full-length coverage of the ceremonies', feature: true, covers: 'all', length: 'Full length' });
  const extras = [];
  if (draft.delDrone) extras.push({ type: 'drone', events: 'all' });
  if (draft.delLive) extras.push({ type: 'livestream', title: 'Livestream', events: 'all', summary: ['Livestream', 'ceremony'] });
  if (draft.delSecondShooter) extras.push({ title: 'Second photographer', text: 'A second photographer, so we catch both sides of every moment.', summary: ['Second photographer', 'included'] });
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
    price: num(total),
    delivery: timeline ? `${timeline} after the ${isWedding ? 'wedding' : 'event'}` : '',
    validUntil,
    standardRate: fromQuote.standardRate || '',
    priceBreakdown: fromQuote.priceBreakdown || [],
    addons: fromQuote.addons || [],
    priceNotes: fromQuote.priceNotes || [],
    terms: fromQuote.terms || STANDARD_TERMS,
  });
}

function importQuote() {
  const handoff = read(FROM_QUOTE_KEY);
  const draft = handoff?.draft || read('aakaaraQuoteDraft:v2');
  if (!draft) { setStatus('No quote found. Open the Quote Generator and fill in a quote first.'); return; }
  if (data.events?.length && !confirm('Replace this proposal with the current quote?')) return;
  data = proposalFromQuote(draft, handoff?.total ?? '', new Date(), handoff || {});
  slug = makeSlug(data.names || 'client'); slugAuto = true;
  fillForm(); sync();
  setStatus(`Filled from the quote for ${data.names || 'this client'}. Check the times, photos and wording.`);
}

// ── wiring ─────────────────────────────────────────────────────────
function init() {
  const saved = read(STORE_KEY);
  if (new URLSearchParams(location.search).has('fromQuote')) {
    if (saved) { data = saved.data || {}; slug = saved.slug || ''; slugAuto = saved.slugAuto ?? true; }
    fillForm();
    importQuote();
    history.replaceState(null, '', location.pathname);
  } else {
    if (saved) { data = saved.data || {}; slug = saved.slug || ''; slugAuto = saved.slugAuto ?? true; }
    else data = { events: [{}], terms: STANDARD_TERMS };
    fillForm(); sync();
  }

  $('builder').addEventListener('input', e => {
    if (e.target.id === 'json') return;
    if (e.target.id === 'slug') slugAuto = false;
    if (e.target.id === 'names' && !$('greeting').dataset.touched) $('greeting').value = greetingFor(e.target.value.trim());
    if (e.target.id === 'greeting') $('greeting').dataset.touched = '1';
    if (e.target.dataset.k === 'name' && e.target.closest('#events')) refreshEventSelects();
    sync();
  });
  $('builder').addEventListener('change', e => { if (e.target.id === 'live') refreshEventSelects(); sync(); });
  $('builder').addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const row = btn.closest('.item');
    if (btn.dataset.act === 'remove') row.remove();
    if (btn.dataset.act === 'up' && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
    if (btn.dataset.act === 'down' && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row);
    // Rows keep their old data-i until sync(), so readForm() still finds each row's stored fields.
    refreshEventSelects(); sync();
  });

  $('addEvent').addEventListener('click', () => { addRow('events', 'eventRow'); refreshEventSelects(); sync(); });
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
    STANDARD_TERMS.filter(t => !have.has(t.title)).forEach(t => addRow('terms', 'termRow', t));
    sync();
  });
  $('addExtra').addEventListener('click', () => { addRow('customExtras', 'extraRow'); sync(); });
  $('newCode').addEventListener('click', () => { slug = makeSlug(data.names || 'client'); slugAuto = false; $('slug').value = slug; sync(); });

  $('importQuoteBtn').addEventListener('click', importQuote);
  $('backBtn').addEventListener('click', () => { location.href = 'quote-generator.html'; });
  $('newBtn').addEventListener('click', () => {
    if (!confirm('Start a new proposal? The current one stays only if you downloaded it.')) return;
    data = { events: [{}], terms: STANDARD_TERMS }; slug = ''; slugAuto = true; delete $('greeting').dataset.touched;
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
