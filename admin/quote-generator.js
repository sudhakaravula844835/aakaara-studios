import { trackQuote, quoteProjectPayload, hasQuoteChangedSinceLastSend } from './quote-tracking.js';
import {
  parseDurationToHours,
  sumEventPhotos,
  generateQuoteRef,
  calculatePricingSummary,
  computeInvestmentBoxHeight,
  migrateEventDay,
  parseBrief,
} from './quote-utils.js';

const { jsPDF } = window.jspdf;

// ── SETTINGS ──────────────────────────────────────────────────────
const APP_SETTINGS = {
  draftStorageKey: 'aakaaraQuoteDraft:v2',
  dashboardStorageKey: 'aakaaraQuotes',
};

const DRAFT_VALUE_FIELD_IDS = [
  'clientName', 'clientEmail', 'clientPhone',
  'venueName', 'location', 'eventType',
  'quoteDate', 'quoteRef', 'referralSource',
  'timeline', 'customNotes', 'dataHandling', 'galleryDelivery',
  'pricingModel', 'hourlyRate', 'flatRate',
  'travelType', 'travelAmount', 'retainerFee',
  'standardRate', 'deposit', 'validity', 'balanceDue',
  'extraNotes', 'quickImportText',
];
const DRAFT_CHECK_FIELD_IDS = [
  'delEdited', 'delRaw', 'delGallery', 'delSneakPeek', 'delTeaser',
  'delDoc', 'delTraditional', 'delHighlight', 'delDrone', 'delLive',
  'delSecondShooter', 'delEngagement', 'delEngagementOutsideNyc', 'delAddlHours', 'delRush', 'showIntro',
];
const DRAFT_ADDON_FIELDS = ['delEngagementNotes', 'delEngagementPricing', 'delEngagementFee', 'delAddlHoursRate', 'delRushFee', 'delLiveFee'];

// ── STATE ─────────────────────────────────────────────────────────
let quoteTrackingId = crypto.randomUUID();
// The payload actually saved to the Board under quoteTrackingId, last time a
// send succeeded (null until then). Lets sendQuoteEmail tell an idempotent
// retry of the same quote apart from a new quote typed into the still-open
// form -- see hasQuoteChangedSinceLastSend.
let quoteTrackingSnapshot = null;
let sendingQuote = false;
let dayCount = 0;
let draftSaveTimer = null;
let isApplyingDraft = false;
let previewObjectUrl = null;
let toastTimer = null;
let quoteDatePicker = null;

// ── STORAGE ───────────────────────────────────────────────────────
function readStorage(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function writeStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}
function removeStorage(key) {
  try { localStorage.removeItem(key); } catch {}
}

// ── DOM SHORTHAND ─────────────────────────────────────────────────
function $(id) { return document.getElementById(id); }

// Guarded flatpickr init — if the CDN script failed to load, fall back to a
// native date input instead of throwing and aborting the caller (init(),
// addDay()) partway through.
function initDatePicker(el, opts = {}) {
  if (typeof flatpickr !== 'function') {
    const input = typeof el === 'string' ? document.querySelector(el) : el;
    if (input) {
      input.readOnly = false;
      input.type = 'date';
    }
    return null;
  }
  try {
    return flatpickr(el, { dateFormat: 'Y-m-d', altInput: true, altFormat: 'F j, Y', ...opts });
  } catch {
    return null;
  }
}

// ── DAY / EVENT MANAGEMENT ────────────────────────────────────────
function addDay(dayData) {
  dayCount++;
  const tmpl = $('dayTemplate').content.cloneNode(true);
  const block = tmpl.querySelector('.day-block');
  block.dataset.dayId = dayCount;
  block.querySelector('.day-label').textContent = `Day ${dayCount}`;
  if (dayData && dayData.date) block.querySelector('[data-field="date"]').value = dayData.date;
  if (dayData && dayData.hours) {
    block.querySelector('[data-field="hours"]').value = dayData.hours;
  }
  $('daysContainer').appendChild(block);
  const addedBlock = $('daysContainer').lastElementChild;
  initDatePicker(addedBlock.querySelector('[data-field="date"]'));
  const events = (dayData && dayData.events) ? dayData.events : [{}];
  events.forEach(ev => addEvent(addedBlock, ev));
  recalcDayPhotos(addedBlock);
}

function addEvent(dayBlock, eventData) {
  const existingCount = dayBlock.querySelectorAll('[data-event-item]').length;
  const tmpl = $('eventTemplate').content.cloneNode(true);
  const item = tmpl.querySelector('[data-event-item]');
  item.querySelector('.event-num').textContent = `Event ${existingCount + 1}`;
  if (eventData && eventData.name) item.querySelector('[data-field="eventName"]').value = eventData.name;
  if (eventData && eventData.dur) item.querySelector('[data-field="eventDuration"]').value = eventData.dur;
  if (eventData && eventData.notes) item.querySelector('[data-field="eventNotes"]').value = eventData.notes;
  if (eventData && eventData.photos) item.querySelector('[data-field="eventPhotos"]').value = eventData.photos;
  dayBlock.querySelector('.events-container').appendChild(item);
  const addedItem = dayBlock.querySelector('.events-container').lastElementChild;
  updatePhotoPill(addedItem);
}

function destroyDayFlatpickr(dayBlock) {
  const fp = dayBlock.querySelector('[data-field="date"]')?._flatpickr;
  if (fp) fp.destroy();
}

function removeDay(dayBlock) {
  destroyDayFlatpickr(dayBlock);
  dayBlock.remove();
  renumberDays();
  recalcTotal();
  scheduleDraftSave();
}

function removeEvent(eventItem) {
  const dayBlock = eventItem.closest('.day-block');
  eventItem.remove();
  renumberEvents(dayBlock);
  recalcDayHours(dayBlock);
  recalcDayPhotos(dayBlock);
  recalcTotal();
  scheduleDraftSave();
}

function renumberDays() {
  dayCount = 0;
  $('daysContainer').querySelectorAll('.day-block').forEach(block => {
    dayCount++;
    block.dataset.dayId = dayCount;
    block.querySelector('.day-label').textContent = `Day ${dayCount}`;
  });
}

function renumberEvents(dayBlock) {
  dayBlock.querySelectorAll('[data-event-item]').forEach((item, i) => {
    item.querySelector('.event-num').textContent = `Event ${i + 1}`;
  });
}

function updatePhotoPill(eventItem) {
  const photos = parseFloat(eventItem.querySelector('[data-field="eventPhotos"]').value) || 0;
  let pill = eventItem.querySelector('.photo-pill');
  if (photos > 0) {
    if (!pill) {
      pill = document.createElement('div');
      pill.className = 'photo-pill';
      eventItem.appendChild(pill);
    }
    pill.textContent = `${photos} photos`;
  } else if (pill) {
    pill.remove();
  }
}

// ── AUTO-SUM ──────────────────────────────────────────────────────
function recalcDayHours(dayBlock) {
  const hoursInput = dayBlock.querySelector('[data-field="hours"]');
  const isAuto = hoursInput.classList.contains('hours-auto') || hoursInput.value === '';
  if (!isAuto) return;
  const total = [...dayBlock.querySelectorAll('[data-field="eventDuration"]')]
    .reduce((s, inp) => s + parseDurationToHours(inp.value), 0);
  if (total > 0) {
    hoursInput.value = Math.round(total * 100) / 100;
    hoursInput.classList.add('hours-auto');
  } else {
    hoursInput.value = '';
    hoursInput.classList.remove('hours-auto');
  }
}

function recalcDayPhotos(dayBlock) {
  const events = [...dayBlock.querySelectorAll('[data-event-item]')].map(item => ({
    photos: item.querySelector('[data-field="eventPhotos"]').value,
  }));
  const total = sumEventPhotos(events);
  const footer = dayBlock.querySelector('.day-photo-total');
  if (total > 0) {
    footer.textContent = '';
    const label = document.createTextNode('Day photos: ');
    const val = document.createElement('span');
    val.className = 'total-val';
    val.textContent = total;
    footer.appendChild(label);
    footer.appendChild(val);
  } else {
    footer.textContent = '';
  }
}

// ── PRICING ───────────────────────────────────────────────────────
function getDays() {
  return [...$('daysContainer').querySelectorAll('.day-block')].map(block => ({
    date: block.querySelector('[data-field="date"]').value,
    hours: parseFloat(block.querySelector('[data-field="hours"]').value) || 0,
    events: [...block.querySelectorAll('[data-event-item]')].map(item => ({
      photos: item.querySelector('[data-field="eventPhotos"]').value,
    })),
  }));
}

function getPricingInputs() {
  return {
    model: $('pricingModel').value,
    hourlyRate: parseFloat($('hourlyRate').value) || 0,
    flatRate: parseFloat($('flatRate').value) || 0,
    travelType: $('travelType').value,
    travelAmount: parseFloat($('travelAmount').value) || 0,
    livestreamSelected: $('delLive').checked,
    livestreamFee: $('delLiveFee').value,
    engagementSelected: $('delEngagement').checked,
    engagementCharged: $('delEngagementPricing').value === 'charged',
    engagementFee: $('delEngagementFee').value,
  };
}

function recalcTotal() {
  const days = getDays();
  const inputs = getPricingInputs();
  const pricing = calculatePricingSummary(days, inputs);
  updatePricingUI(pricing, inputs);
}

function updatePricingUI(pricing, inputs) {
  $('totalDisplay').textContent = `$${pricing.total.toLocaleString()}`;

  const metaParts = [];
  if (pricing.model === 'hourly' && pricing.totalHours > 0) metaParts.push(`${pricing.totalHours} hrs`);
  const numDays = getDays().length;
  if (numDays > 0) metaParts.push(`${numDays} day${numDays > 1 ? 's' : ''}`);
  if (inputs.travelType === 'separate') metaParts.push('Travel separate');
  if (inputs.travelType === 'included') metaParts.push('Travel included');
  if (pricing.livestreamPending) metaParts.push('Livestream fee separate');
  if (pricing.engagementPending) metaParts.push('Engagement fee separate');
  $('totalMeta').textContent = metaParts.join(' · ');

  const preview = $('pricingPreview');
  preview.textContent = '';

  const addRow = (left, right, cls) => {
    const row = document.createElement('div');
    row.className = 'pr-row' + (cls ? ` ${cls}` : '');
    const l = document.createElement('span');
    l.textContent = left;
    const r = document.createElement('span');
    r.textContent = right;
    row.appendChild(l);
    row.appendChild(r);
    preview.appendChild(row);
  };

  if (pricing.model === 'hourly') {
    pricing.dayBreakdown.forEach(d => {
      addRow(`${d.label}: ${d.hours} hrs × $${inputs.hourlyRate.toLocaleString()}`, `$${d.amount.toLocaleString()}`);
    });
    addRow(`Base Total (${pricing.totalHours} hours)`, `$${pricing.baseTotal.toLocaleString()}`);
  } else {
    addRow('Package Rate', `$${pricing.flatRate.toLocaleString()}`);
  }

  if (inputs.travelType === 'fixed') addRow('Travel & Accommodation', `$${inputs.travelAmount.toLocaleString()}`);
  else if (inputs.travelType === 'separate') addRow('Travel & Accommodation', 'Billed Separately');
  else if (inputs.travelType === 'included') addRow('Travel & Accommodation', 'Included');

  if (inputs.livestreamSelected) addRow('Livestream (paid add-on)', pricing.livestreamPending
    ? 'Fee to be confirmed — excluded from estimate' : `$${pricing.livestreamFee.toLocaleString()}`);
  if (inputs.engagementSelected) addRow('Engagement / Pre-Wedding Session', pricing.engagementPending
    ? 'Fee to be confirmed — excluded from estimate' : getEngagementPriceLabel(pricing));
  if (inputs.engagementSelected && $('delEngagementOutsideNyc').checked) {
    addRow('Engagement travel & accommodation', 'Outside NYC — covered by client');
  }
  if ($('delAddlHours').checked) {
    addRow('Complimentary extra coverage', '2 hours total per booking — no charge');
    addRow('Further extra coverage', `$${getOvertimeRate().toLocaleString()}/hour after the free hours`);
  }

  const divider = document.createElement('div');
  divider.className = 'pr-divider';
  preview.appendChild(divider);

  const total = document.createElement('div');
  total.className = 'pr-total';
  const tl = document.createElement('span');
  tl.className = 'pr-lbl';
  tl.textContent = 'Estimated Total';
  const tv = document.createElement('span');
  tv.className = 'pr-val';
  tv.textContent = `$${pricing.total.toLocaleString()}`;
  total.appendChild(tl);
  total.appendChild(tv);
  preview.appendChild(total);
}

// ── DRAFT ─────────────────────────────────────────────────────────
function collectDraftState() {
  const state = { quoteTrackingId, quoteTrackingSnapshot };
  DRAFT_VALUE_FIELD_IDS.forEach(id => { const el = $(id); if (el) state[id] = el.value; });
  DRAFT_CHECK_FIELD_IDS.forEach(id => { const el = $(id); if (el) state[id] = el.checked; });
  DRAFT_ADDON_FIELDS.forEach(id => { const el = $(id); if (el) state[id] = el.value; });
  state.days = [...$('daysContainer').querySelectorAll('.day-block')].map(block => ({
    date: block.querySelector('[data-field="date"]').value,
    hours: block.querySelector('[data-field="hours"]').value,
    hoursAuto: block.querySelector('[data-field="hours"]').classList.contains('hours-auto'),
    events: [...block.querySelectorAll('[data-event-item]')].map(item => ({
      name: item.querySelector('[data-field="eventName"]').value,
      dur: item.querySelector('[data-field="eventDuration"]').value,
      notes: item.querySelector('[data-field="eventNotes"]').value,
      photos: item.querySelector('[data-field="eventPhotos"]').value,
    })),
  }));
  return state;
}

const LEGACY_DATA_HANDLING_NOTE = "Data Handling & Delivery: Client to provide two external hard disks (1–2TB capacity each) before the wedding date — one for the photography team to use for on-site data backup, and a second for RAW data delivery. Both drives formatted in exFAT for cross-platform compatibility. Photography team will return the RAW data drive to the client within one week of the event. Client assumes responsibility for drives once handed over for data transfer.";

function applyDraftState(state) {
  quoteTrackingId = state.quoteTrackingId || crypto.randomUUID();
  quoteTrackingSnapshot = state.quoteTrackingSnapshot || null;
  isApplyingDraft = true;
  DRAFT_VALUE_FIELD_IDS.forEach(id => { const el = $(id); if (el && state[id] !== undefined) el.value = state[id]; });
  // Remove only the previous standard policy; preserve any custom notes.
  $('extraNotes').value = $('extraNotes').value.replace(LEGACY_DATA_HANDLING_NOTE, '').trim();
  if (quoteDatePicker && state.quoteDate) quoteDatePicker.setDate(state.quoteDate, false);
  DRAFT_CHECK_FIELD_IDS.forEach(id => { const el = $(id); if (el && state[id] !== undefined) el.checked = state[id]; });
  DRAFT_ADDON_FIELDS.forEach(id => { const el = $(id); if (el && state[id] !== undefined) el.value = state[id]; });
  if (!$('timeline').value.trim()) $('timeline').value = $('timeline').defaultValue;
  if (!$('delAddlHoursRate').value) $('delAddlHoursRate').value = $('delAddlHoursRate').defaultValue;
  toggleAddonFields();
  togglePricingFields();

  $('daysContainer').querySelectorAll('.day-block').forEach(destroyDayFlatpickr);
  $('daysContainer').textContent = '';
  dayCount = 0;
  const days = (state.days || []).map(migrateEventDay);
  days.forEach(day => {
    addDay(day);
    if (day.hoursAuto) {
      const blocks = $('daysContainer').querySelectorAll('.day-block');
      blocks[blocks.length - 1].querySelector('[data-field="hours"]').classList.add('hours-auto');
    }
  });
  if (days.length === 0) addDay();
  recalcTotal();
  isApplyingDraft = false;
}

function saveDraftNow() {
  writeStorage(APP_SETTINGS.draftStorageKey, collectDraftState());
  const now = new Date();
  $('draftIndicator').textContent = `Draft saved ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function scheduleDraftSave() {
  if (isApplyingDraft) return;
  clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(saveDraftNow, 800);
}

function clearDraft() {
  removeStorage(APP_SETTINGS.draftStorageKey);
}

// ── IMPORT ────────────────────────────────────────────────────────
function importBrief() {
  const text = $('quickImportText').value.trim();
  if (!text) return;
  const parsed = parseBrief(text);
  if (parsed.clientName) $('clientName').value = parsed.clientName;
  if (parsed.clientEmail) $('clientEmail').value = parsed.clientEmail;
  if (parsed.location) $('location').value = parsed.location;
  if (parsed.eventType) $('eventType').value = parsed.eventType;
  $('importStatus').textContent = 'Brief imported.';
  setTimeout(() => { $('importStatus').textContent = ''; }, 3000);
  scheduleDraftSave();
}

function loadBriefFromQuery() {
  const brief = new URLSearchParams(window.location.search).get('brief');
  if (!brief) return false;
  $('quickImportText').value = decodeURIComponent(brief);
  importBrief();
  return true;
}

// ── MODAL ─────────────────────────────────────────────────────────
function openPreview() { generatePDF('preview'); }

function closePreview() {
  $('previewModal').classList.add('hidden');
  revokePreviewUrl();
}

function revokePreviewUrl() {
  if (previewObjectUrl) { URL.revokeObjectURL(previewObjectUrl); previewObjectUrl = null; }
}

// ── PDF GENERATION ────────────────────────────────────────────────

// Counts named wedding events (Haldi, Sangeet, Wedding, Reception, etc.)
// entered across all day-blocks, regardless of whether photo counts were
// filled in. Drives the Highlight Video duration estimate below.
function countWeddingEvents() {
  let count = 0;
  document.querySelectorAll('#daysContainer .day-block [data-event-item]').forEach(item => {
    const name = item.querySelector('[data-field="eventName"]').value.trim();
    if (name) count++;
  });
  return count;
}

// Highlight reels run longer when there's more than one function to cover —
// a single ceremony cuts down to ~5 min, a multi-event wedding (Haldi +
// Sangeet + Wedding, etc.) needs 7-10 min to do every event justice.
function getHighlightDuration() {
  return countWeddingEvents() > 1 ? '7-10 min' : '5 min';
}

// Documentary follows the same single-vs-multi split as Highlight: a single
// ceremony is still just a ~5 min edit, and only grows into a full 8-12 min
// story-format film once there's more than one event to weave together.
function getDocumentaryDetail() {
  return countWeddingEvents() > 1
    ? '8-12 min · all events, story format'
    : '5 min · full ceremony coverage';
}

function getOvertimeRate() {
  const rate = parseFloat($('delAddlHoursRate').value);
  return Number.isFinite(rate) && rate > 0 ? rate : 150;
}

function getLivestreamDetail() {
  const pricing = calculatePricingSummary(getDays(), getPricingInputs());
  return pricing.livestreamPending ? 'Paid add-on; fee quoted separately'
    : `Paid add-on: $${pricing.livestreamFee.toLocaleString()}`;
}

function getEngagementPriceLabel(pricing) {
  if ($('delEngagementPricing').value !== 'charged') return 'Complimentary';
  return pricing.engagementPending ? 'Fee TBD' : `$${pricing.engagementFee.toLocaleString()}`;
}

// The price breakdown, add-ons and booking terms of this quote, worded as the PDF
// words them, for the client proposal page (admin/proposal-builder.html).
function proposalPricingAndTerms(pricing, inputs) {
  const usd = n => `$${Number(n).toLocaleString()}`;
  const priceBreakdown = [];
  if (pricing.model === 'hourly') {
    pricing.dayBreakdown.forEach(d => {
      if (d.hours) priceBreakdown.push([`${d.label} · ${d.hours} ${d.hours === 1 ? 'hour' : 'hours'} × ${usd(pricing.hourlyRate)}`, usd(d.amount)]);
    });
  } else {
    priceBreakdown.push(['Package rate, all-inclusive coverage', usd(pricing.baseTotal)]);
  }
  if (inputs.travelType === 'fixed') priceBreakdown.push(['Travel & accommodation', usd(pricing.travelAmount)]);
  else if (inputs.travelType === 'separate') priceBreakdown.push(['Travel & accommodation', 'Calculated separately']);
  else if (inputs.travelType === 'included') priceBreakdown.push(['Travel & accommodation', 'Included']);
  if (inputs.livestreamSelected && !pricing.livestreamPending) priceBreakdown.push(['Livestream', usd(pricing.livestreamFee)]);
  if (pricing.engagementFee) priceBreakdown.push(['Engagement / pre-wedding session', usd(pricing.engagementFee)]);

  const addons = [];
  if ($('delAddlHours').checked) {
    addons.push(['Extra coverage, 2 hours shared across all events', 'Complimentary']);
    addons.push(['Further coverage after the complimentary hours', `${usd(getOvertimeRate())}/hour`]);
  }
  if (pricing.livestreamPending) addons.push(['Livestream', 'Fee quoted separately']);
  if ($('delRush').checked) {
    const fee = parseFloat($('delRushFee').value);
    addons.push(['Rush / priority delivery', fee > 0 ? usd(fee) : 'Fee to be confirmed']);
  }
  if ($('delEngagement').checked && !pricing.engagementFee) addons.push(['Engagement / pre-wedding session', pricing.engagementPending ? 'Fee quoted separately' : getEngagementPriceLabel(pricing)]);

  const priceNotes = [];
  if (pricing.livestreamPending) priceNotes.push('The livestream fee is quoted separately and is not included in this total.');
  if (pricing.engagementPending) priceNotes.push('The engagement session fee is quoted separately and is not included in this total.');
  if ($('delEngagement').checked && $('delEngagementOutsideNyc').checked) priceNotes.push(`${ENGAGEMENT_TRAVEL_NOTE}.`);

  const terms = [{ title: 'Payment details', text: 'Deposit and remaining payment details will be shared in the contract after the final quote is agreed.' }];
  const text = id => $(id).value.trim();
  if (text('dataHandling')) terms.push({ title: 'Data handling & RAW delivery', text: text('dataHandling') });
  if (text('galleryDelivery')) terms.push({ title: 'Final deliverables & online gallery', text: text('galleryDelivery') });
  if (text('customNotes')) terms.push({ title: 'Custom deliverable notes', text: text('customNotes') });
  if (text('extraNotes')) terms.push({ title: 'Other terms', text: text('extraNotes') });

  const standardRate = $('showIntro').checked ? text('standardRate') : '';
  return { priceBreakdown, addons, priceNotes, terms, standardRate };
}

const ENGAGEMENT_TRAVEL_NOTE = 'Shoot outside NYC: client covers travel & accommodation, same as the wedding';

function getEngagementDetail() {
  const pricing = calculatePricingSummary(getDays(), getPricingInputs());
  const parts = [$('delEngagementNotes').value.trim() || 'Pre-wedding couple shoot', getEngagementPriceLabel(pricing)];
  if ($('delEngagementOutsideNyc').checked) parts.push(ENGAGEMENT_TRAVEL_NOTE);
  return parts.join(' · ');
}

function getDeliverableRows() {
  const rows = [];

  if ($('delEdited').checked) {
    const allEvents = [];
    $('daysContainer').querySelectorAll('.day-block').forEach(block => {
      block.querySelectorAll('[data-event-item]').forEach(item => {
        const name = item.querySelector('[data-field="eventName"]').value || 'Unnamed';
        const photos = parseFloat(item.querySelector('[data-field="eventPhotos"]').value) || 0;
        if (photos > 0) allEvents.push({ name, photos });
      });
    });
    const totalPhotos = allEvents.reduce((s, e) => s + e.photos, 0);
    if (allEvents.length > 1) {
      allEvents.forEach(e => rows.push({ label: e.name, detail: `${e.photos} photos`, highlight: true }));
      rows.push({ label: '__divider__', detail: '' });
      rows.push({ label: 'Total Edited Photos', detail: `${totalPhotos}`, highlight: true });
    } else if (allEvents.length === 1) {
      rows.push({ label: 'Edited Photos', detail: `${totalPhotos} photos · professional color grading`, highlight: true });
    } else {
      rows.push({ label: 'Edited Photos', detail: 'Professional color grading', highlight: true });
    }
  }

  const del = (id, label, detail) => { if ($(id) && $(id).checked) rows.push({ label, detail }); };
  del('delRaw', 'Raw Images', 'Full gallery delivered');
  del('delGallery', 'Online Gallery', 'Private link, downloads enabled');
  del('delSneakPeek', 'Sneak Peek', '5-10 images within 48 hours');
  del('delTeaser', 'Teaser Reel', '60-second social media cut');
  del('delDoc', 'Documentary Video', getDocumentaryDetail());
  del('delTraditional', 'Traditional Video', 'Full coverage edit');
  del('delHighlight', 'Highlight Video', `${getHighlightDuration()} cinematic edit`);
  del('delDrone', 'Drone Coverage', 'Aerial footage & stills');
  if ($('delLive').checked) rows.push({ label: 'Livestream', detail: getLivestreamDetail() });
  del('delSecondShooter', 'Second Shooter', 'Additional photographer');

  if ($('delEngagement').checked) {
    rows.push({ label: 'Engagement Session', detail: getEngagementDetail() });
  }
  if ($('delAddlHours').checked) {
    rows.push({ label: 'Complimentary Extra Coverage', detail: '2 hours total per booking; no charge' });
    rows.push({ label: 'Further Extra Coverage', detail: `$${getOvertimeRate().toLocaleString()}/hr after complimentary hours` });
  }
  if ($('delRush').checked) {
    const fee = parseFloat($('delRushFee').value);
    rows.push({ label: 'Rush Delivery', detail: fee ? `$${fee} priority fee` : 'Fee TBD' });
  }

  return rows;
}

function formatDateRange() {
  const dates = [...$('daysContainer').querySelectorAll('[data-field="date"]')]
    .map(inp => inp.value).filter(Boolean).sort();
  if (dates.length === 0) return '';
  if (dates.length === 1) {
    return new Date(dates[0] + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }
  const first = new Date(dates[0] + 'T12:00:00');
  const last = new Date(dates[dates.length - 1] + 'T12:00:00');
  return `${first.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} – ${last.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`;
}

function generatePDF(action) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const W = 612, H = 792;
  const mL = 64, mR = 64;
  const cW = W - mL - mR;
  let y = 0;

  // Embed Cormorant Garamond
  if (typeof CORMORANT_REGULAR !== 'undefined') {
    doc.addFileToVFS('CormorantGaramond-Regular.ttf', CORMORANT_REGULAR);
    doc.addFont('CormorantGaramond-Regular.ttf', 'CormorantGaramond', 'normal');
    doc.addFileToVFS('CormorantGaramond-Italic.ttf', CORMORANT_ITALIC);
    doc.addFont('CormorantGaramond-Italic.ttf', 'CormorantGaramond', 'italic');
  }
  const CG = typeof CORMORANT_REGULAR !== 'undefined' ? 'CormorantGaramond' : 'times';

  const COPPER = [201, 149, 107];
  const CREAM  = [240, 235, 225];
  const DARK   = [10, 9, 8];
  const GREY   = [130, 120, 105];
  const PANEL  = [28, 24, 18];
  const BORD   = [55, 48, 36];
  const WHITE  = [255, 255, 255];

  const sc = (...c) => doc.setTextColor(...c);
  const sf = (...c) => doc.setFillColor(...c);
  const sd = (...c) => { doc.setDrawColor(...c); };

  // Copper top stripe drawn on every non-cover page
  function drawTopStripe() {
    sf(...COPPER); doc.rect(0, 0, W, 3, 'F');
  }

  const clientName = $('clientName').value || 'Client Name';
  const eventType  = $('eventType').value || 'Photography';
  const venueName  = $('venueName').value.trim();
  const city       = $('location').value.trim();
  const locationStr = [venueName, city].filter(Boolean).join(', ');
  const dateRange  = formatDateRange();
  const quoteDateRaw = $('quoteDate').value;
  const quoteDate  = quoteDateRaw
    ? new Date(quoteDateRaw + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const ref        = $('quoteRef').value;
  const pricing    = calculatePricingSummary(getDays(), getPricingInputs());
  const days       = getDays();
  const numDays    = days.length;
  const totalHours = days.reduce((s, d) => s + (parseFloat(d.hours) || 0), 0);
  const travelType = $('travelType').value;
  const validity   = $('validity').value.trim();
  const extraNotes = $('extraNotes').value.trim();
  const customNotes = $('customNotes').value.trim();

  // Collect scope items from checked deliverables
  const scopeItems = [];
  if ($('delEdited').checked)       scopeItems.push('Edited photos with professional color grading');
  if ($('delRaw').checked)          scopeItems.push('All raw images delivered');
  if ($('delGallery').checked)      scopeItems.push('Online gallery for viewing and downloads');
  if ($('delSneakPeek').checked)    scopeItems.push('Sneak peek — 5-10 images within 48 hours');
  if ($('delTeaser').checked)       scopeItems.push('Teaser reel — 60 second social media cut');
  if ($('delDoc').checked)          scopeItems.push(`Documentary Film — ${getDocumentaryDetail()}`);
  if ($('delTraditional').checked)  scopeItems.push('Traditional video — full coverage edit');
  if ($('delHighlight').checked)    scopeItems.push(`Highlight Video (${getHighlightDuration()}) — cinematic edit`);
  if ($('delDrone').checked)        scopeItems.push('Drone footage where permitted');
  if ($('delLive').checked)         scopeItems.push(`Livestream — private streaming link (${getLivestreamDetail()})`);
  if ($('delAddlHours').checked)    scopeItems.push('2 complimentary extra hours total per booking, shared across all event days');
  if ($('delSecondShooter').checked) scopeItems.push('Second photographer for full coverage');
  if ($('delEngagement').checked)   scopeItems.push(`Engagement / pre-wedding session — ${getEngagementDetail()}`);

  let currentPage = 1;
  const SAFE_Y = H - 60;

  function drawFooter() {
    sf(...PANEL); doc.rect(0, H - 50, W, 50, 'F');
    sd(...BORD); doc.setLineWidth(0.4);
    doc.line(mL, H - 50, W - mL, H - 50);
    doc.setFontSize(7); doc.setFont('helvetica', 'normal'); sc(...GREY);
    doc.text('aakaarastudios.com  |  info@aakaarastudiosnyc.com  |  +1 (475) 332-2020', W / 2, H - 20, { align: 'center' });
  }

  function drawPageHeader(pageNum) {
    sf(...PANEL); doc.rect(0, 0, W, 46, 'F');
    sd(...BORD); doc.setLineWidth(0.4);
    doc.line(mL, 46, W - mL, 46);
    doc.setFontSize(7.5); doc.setFont('helvetica', 'normal');
    sc(...COPPER); doc.text('AAKAARA STUDIOS', mL, 27);
    sc(...GREY); doc.text(String(pageNum).padStart(2, '0'), W / 2, 27, { align: 'center' });
    if (ref) { sc(...COPPER); doc.text(ref, W - mR, 27, { align: 'right' }); }
    y = 68;
  }

  function sectionHeader(title) {
    doc.setFontSize(7.5); doc.setFont('helvetica', 'bold'); sc(...COPPER);
    doc.text(title, mL, y);
    y += 8;
    sd(...BORD); doc.setLineWidth(0.4);
    doc.line(mL, y, W - mR, y);
    y += 16;
  }

  function addContentPage() {
    currentPage++;
    doc.addPage();
    sf(...DARK); doc.rect(0, 0, W, H, 'F');
    drawTopStripe();
    drawPageHeader(currentPage);
    drawFooter();
  }

  function checkPageBreak(neededH) {
    if (y + neededH > SAFE_Y) addContentPage();
  }

  // ── PAGE 1: COVER ──────────────────────────────────────────────────
  sf(...DARK); doc.rect(0, 0, W, H, 'F');

  // Studio name at top
  doc.setFontSize(10); doc.setFont('helvetica', 'normal'); sc(...COPPER);
  doc.text('A A K A A R A   S T U D I O S', W / 2, 36, { align: 'center' });
  doc.setFontSize(7.5); sc(...GREY);
  doc.text('N E W   Y O R K   C I T Y', W / 2, 50, { align: 'center' });
  sd(...BORD); doc.setLineWidth(0.5);
  doc.line(mL, 58, W - mL, 58);

  // Large event type title
  const isWedding = eventType.toLowerCase().includes('wedding');
  if (isWedding) {
    doc.setFontSize(56); doc.setFont(CG, 'normal'); sc(...WHITE);
    doc.text('Wedding', W / 2, 200, { align: 'center' });
    doc.text('Photography', W / 2, 265, { align: 'center' });
  } else {
    doc.setFontSize(52); doc.setFont(CG, 'normal'); sc(...WHITE);
    doc.text(eventType, W / 2, 232, { align: 'center' });
  }

  // Subtitle
  doc.setFontSize(11); doc.setFont(CG, 'italic'); sc(...GREY);
  doc.text('—  Professional Coverage Proposal  —', W / 2, 294, { align: 'center' });
  sd(...BORD); doc.setLineWidth(0.5);
  doc.line(W / 2 - 44, 306, W / 2 + 44, 306);

  // "Prepared for" + client name
  doc.setFontSize(10); doc.setFont(CG, 'italic'); sc(...GREY);
  doc.text('Prepared for', W / 2, 332, { align: 'center' });
  doc.setFontSize(34); doc.setFont(CG, 'normal'); sc(...COPPER);
  doc.text(clientName, W / 2, 374, { align: 'center' });

  // EVENT DETAILS table
  const detailRows = [
    ['Client',           clientName],
    ['Location',         locationStr || '—'],
    ['Coverage Dates',   dateRange   || '—'],
    ['Coverage Window',  numDays > 1 ? `${numDays} Days` : '1 Day'],
    ['Total Coverage',   `${totalHours} Hours`],
    ['Quote Date',       quoteDate],
  ];
  const rowH = 26, tableTop = 400, tableH = detailRows.length * rowH + 14;
  sf(...PANEL); doc.roundedRect(mL, tableTop, cW, tableH, 3, 3, 'F');
  sd(...BORD); doc.setLineWidth(0.3);
  detailRows.forEach(([label, val], i) => {
    const ry = tableTop + 14 + i * rowH + 12;
    doc.setFontSize(8); doc.setFont('helvetica', 'normal');
    sc(...COPPER); doc.text(label, mL + 14, ry);
    sc(...CREAM);  doc.text(val,   W - mR - 14, ry, { align: 'right' });
    if (i < detailRows.length - 1) doc.line(mL + 14, ry + 9, W - mR - 14, ry + 9);
  });

  drawFooter();

  // ── PAGE 2: EVENT SCHEDULE + SCOPE OF COVERAGE ────────────────────
  addContentPage();

  sectionHeader('EVENT SCHEDULE');

  $('daysContainer').querySelectorAll('.day-block').forEach((block, di) => {
    const dateVal = block.querySelector('[data-field="date"]').value;
    const dateLabel = dateVal
      ? new Date(dateVal + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase()
      : `DAY ${di + 1}`;
    const hrs = parseFloat(block.querySelector('[data-field="hours"]').value) || 0;

    checkPageBreak(44);
    doc.setFontSize(7.5); doc.setFont('helvetica', 'bold'); sc(...COPPER);
    doc.text(`DAY ${di + 1}  —  ${dateLabel}`, mL, y);
    y += 14;

    block.querySelectorAll('[data-event-item]').forEach(item => {
      const name  = item.querySelector('[data-field="eventName"]').value;
      const dur   = item.querySelector('[data-field="eventDuration"]').value;
      const notes = item.querySelector('[data-field="eventNotes"]').value;
      if (!name && !dur) return;

      const cardH = notes ? 40 : 28;
      checkPageBreak(cardH + 8);
      sf(...PANEL); doc.roundedRect(mL, y, cW, cardH, 2, 2, 'F');
      // Copper left accent bar
      sf(...COPPER); doc.roundedRect(mL, y, 3, cardH, 1, 1, 'F');
      doc.setFontSize(10); doc.setFont(CG, 'normal'); sc(...WHITE);
      doc.text(name || '—', mL + 14, y + 16);
      if (dur) {
        doc.setFont('helvetica', 'normal'); sc(...GREY);
        doc.setFontSize(8);
        doc.text(String(dur), W - mR - 12, y + 16, { align: 'right' });
      }
      if (notes) {
        doc.setFontSize(7.5); doc.setFont('helvetica', 'normal'); sc(...GREY);
        doc.text(notes, mL + 14, y + 30);
      }
      y += notes ? 46 : 34;
    });

    // Day total bar
    checkPageBreak(30);
    sf(38, 32, 24); doc.roundedRect(mL, y, cW, 22, 2, 2, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'normal');
    sc(...GREY);   doc.text(`Day ${di + 1} Total`, mL + 12, y + 14);
    sc(...COPPER); doc.text(`${hrs} Hours`, W - mR - 12, y + 14, { align: 'right' });
    y += 30;
  });

  y += 10;

  if (scopeItems.length > 0) {
    checkPageBreak(40);
    sectionHeader('SCOPE OF COVERAGE');
    scopeItems.forEach(item => {
      doc.setFontSize(8); doc.setFont('helvetica', 'normal');
      const lines = doc.splitTextToSize(item, cW - 16);
      checkPageBreak(4 + lines.length * 10);
      doc.setFontSize(8); doc.setFont('helvetica', 'normal');
      sf(...COPPER); doc.circle(mL + 5, y - 2.5, 2, 'F');
      sc(...CREAM); doc.text(lines, mL + 16, y, { lineHeightFactor: 1.25 });
      y += 4 + lines.length * 10;
    });
  }

  // ── PAGE 3: DELIVERABLES + INVESTMENT + ADDITIONAL INFO ───────────
  addContentPage();

  sectionHeader('DELIVERABLES SUMMARY');

  const delRows = getDeliverableRows();
  // Table header row
  const dataRows = delRows.filter(r => r.label !== '__divider__');
  const panelH = dataRows.length * 22 + 10;
  checkPageBreak(20 + panelH + 16);
  sf(40, 34, 26); doc.rect(mL, y, cW, 20, 'F');
  doc.setFontSize(7.5); doc.setFont('helvetica', 'bold');
  sc(...COPPER); doc.text('ITEM', mL + 12, y + 13);
  doc.text('DETAILS', W - mR - 12, y + 13, { align: 'right' });
  y += 20;

  sf(...PANEL); doc.rect(mL, y, cW, panelH, 'F');
  let delY = y + 10;
  delRows.forEach(row => {
    if (row.label === '__divider__') {
      sd(...BORD); doc.setLineWidth(0.3);
      doc.line(mL + 12, delY + 3, W - mR - 12, delY + 3);
      delY += 10;
      return;
    }
    doc.setFontSize(8); doc.setFont('helvetica', 'normal');
    sc(...CREAM); doc.text(row.label, mL + 12, delY + 4);
    if (row.detail) { sc(...GREY); doc.text(row.detail, W - mR - 12, delY + 4, { align: 'right' }); }
    delY += 22;
  });
  y = delY + 16;

  checkPageBreak(40);
  sectionHeader('INVESTMENT');

  const amtX = W - mR - 12;

  // ── Base Coverage ──────────────────────────────────────────────
  if (pricing.model === 'hourly' && pricing.hourlyRate > 0) {
    const rateBoxW = cW * 0.38;
    const bxL = mL + rateBoxW + 20;
    const breakdownH = Math.max(64, pricing.dayBreakdown.length * 16 + 36);
    checkPageBreak(breakdownH + 12);
    sf(...PANEL); doc.roundedRect(mL, y, cW, breakdownH, 3, 3, 'F');

    // Left: hourly rate
    doc.setFontSize(7); doc.setFont('helvetica', 'normal'); sc(...GREY);
    doc.text('HOURLY RATE', mL + 12, y + 16);
    doc.setFontSize(26); doc.setFont('helvetica', 'bold'); sc(...WHITE);
    doc.text(`$${pricing.hourlyRate.toLocaleString()}`, mL + 12, y + 44);
    const rateW = doc.getTextWidth(`$${pricing.hourlyRate.toLocaleString()}`);
    doc.setFontSize(9); doc.setFont('helvetica', 'normal'); sc(...GREY);
    doc.text('/ hr', mL + 14 + rateW, y + 44);

    // Vertical divider
    sd(...BORD); doc.setLineWidth(0.3);
    doc.line(mL + rateBoxW, y + 12, mL + rateBoxW, y + breakdownH - 12);

    // Right: per-day breakdown
    let bY = y + 16;
    pricing.dayBreakdown.forEach(d => {
      doc.setFontSize(8); doc.setFont('helvetica', 'normal');
      sc(...GREY);  doc.text(`${d.label}  (${d.hours} hrs × $${pricing.hourlyRate.toLocaleString()})`, bxL, bY);
      sc(...CREAM); doc.text(`$${d.amount.toLocaleString()}`, amtX, bY, { align: 'right' });
      bY += 16;
    });
    sd(...BORD); doc.setLineWidth(0.3);
    doc.line(bxL, bY + 2, amtX - 2, bY + 2);
    bY += 12;
    doc.setFontSize(8.5); doc.setFont('helvetica', 'bold');
    sc(...GREY);   doc.text('Coverage Total', bxL, bY);
    sc(...COPPER); doc.text(`$${pricing.baseTotal.toLocaleString()}`, amtX, bY, { align: 'right' });
    y += breakdownH + 12;

  } else if (pricing.model === 'flat') {
    checkPageBreak(48);
    sf(...PANEL); doc.roundedRect(mL, y, cW, 38, 3, 3, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'normal');
    sc(...GREY); doc.text('Package Rate', mL + 12, y + 13);
    doc.setFontSize(7); sc(...GREY);
    doc.text('all-inclusive coverage', mL + 12, y + 26);
    doc.setFontSize(11); doc.setFont('helvetica', 'bold'); sc(...COPPER);
    doc.text(`$${pricing.baseTotal.toLocaleString()}`, amtX, y + 22, { align: 'right' });
    y += 48;
  }

  // ── Add-ons ──────────────────────────────────────────────────
  const hasRush     = $('delRush').checked;
  const hasOvertime = $('delAddlHours').checked;
  const hasEngmt    = $('delEngagement').checked;
  const hasLive     = $('delLive').checked;
  if (hasRush || hasOvertime || hasEngmt || hasLive) {
    const addonRows = [];
    if (hasOvertime) {
      addonRows.push(['Extra coverage', '2 hours total per booking, shared across all event days', 'Complimentary']);
      addonRows.push(['Additional coverage', 'Further coverage after the complimentary hours', `$${getOvertimeRate().toLocaleString()}/hr`]);
    }
    if (hasLive) addonRows.push(['Livestream', 'Paid add-on', pricing.livestreamPending
      ? 'Fee quoted separately' : `$${pricing.livestreamFee.toLocaleString()}`]);
    if (hasRush) {
      const fee = parseFloat($('delRushFee').value);
      addonRows.push(['Rush / Priority Delivery', 'Paid add-on', fee > 0 ? `$${fee.toLocaleString()}` : 'Fee TBD']);
    }
    if (hasEngmt) {
      const engmtDetail = [$('delEngagementNotes').value.trim(), $('delEngagementOutsideNyc').checked ? ENGAGEMENT_TRAVEL_NOTE : '']
        .filter(Boolean).join('. ');
      addonRows.push(['Engagement / Pre-Wedding Session', engmtDetail, pricing.engagementPending ? 'Fee quoted separately' : getEngagementPriceLabel(pricing)]);
    }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
    const rows = addonRows.map(([title, detail, value]) => {
      const lines = detail ? doc.splitTextToSize(detail, cW - 170) : [];
      return { title, lines, value, height: 32 + lines.length * 11 };
    });
    const panelH = rows.reduce((sum, row) => sum + row.height, 0);
    checkPageBreak(34 + panelH);
    sectionHeader('COVERAGE & ADD-ONS');
    sf(...PANEL); doc.roundedRect(mL, y, cW, panelH, 3, 3, 'F');
    rows.forEach(({ title, lines, value, height }, index) => {
      if (index) {
        sd(...BORD); doc.setLineWidth(0.3);
        doc.line(mL + 12, y, W - mR - 12, y);
      }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); sc(...CREAM);
      doc.text(title, mL + 12, y + 17);
      sc(...COPPER); doc.text(value, amtX, y + 17, { align: 'right' });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); sc(...CREAM);
      if (lines.length) doc.text(lines, mL + 12, y + 30);
      y += height;
    });
    y += 16;
  }

  // ── Travel & Accommodation ────────────────────────────────────
  if (travelType !== 'none') {
    checkPageBreak(34);
    sf(36, 30, 22); doc.roundedRect(mL, y, cW, 26, 2, 2, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'normal');
    sc(...GREY); doc.text('Travel & Accommodation', mL + 12, y + 16);
    const travelVal = travelType === 'fixed'    ? `$${pricing.travelAmount.toLocaleString()}`
                    : travelType === 'separate' ? 'Calculated separately'
                    : 'Included in quoted price';
    sc(...CREAM); doc.text(travelVal, amtX, y + 16, { align: 'right' });
    y += 34;
  }

  // ── Estimated Total Investment ──────────────────────────────
  checkPageBreak(66);
  sf(...PANEL); doc.roundedRect(mL, y, cW, 54, 3, 3, 'F');
  sf(...COPPER); doc.roundedRect(mL, y, 4, 54, 1, 1, 'F');
  sd(...COPPER); doc.setLineWidth(0.5);
  doc.setFontSize(7.5); doc.setFont('helvetica', 'normal'); sc(...GREY);
  doc.text('ESTIMATED TOTAL INVESTMENT', mL + 16, y + 20);
  doc.setFontSize(30); doc.setFont(CG, 'normal'); sc(...COPPER);
  doc.text(`$${pricing.total.toLocaleString()}`, amtX, y + 48, { align: 'right' });
  y += 66;

  if (pricing.livestreamPending) {
    checkPageBreak(18);
    doc.setFontSize(8); doc.setFont('helvetica', 'normal'); sc(...CREAM);
    doc.text('Livestream fee is quoted separately and is not included in this estimate.', mL + 12, y);
    y += 18;
  }

  if (pricing.engagementPending) {
    checkPageBreak(18);
    doc.setFontSize(8); doc.setFont('helvetica', 'normal'); sc(...CREAM);
    doc.text('Engagement session fee is quoted separately and is not included in this estimate.', mL + 12, y);
    y += 18;
  }

  y += 10;

  // Full-width delivery details keep client requirements separate from payment terms.
  const deliveryDetails = [
    ['DATA HANDLING & RAW DELIVERY', $('dataHandling').value.trim()],
    ['FINAL DELIVERABLES & ONLINE GALLERY', $('galleryDelivery').value.trim()],
  ];
  if (deliveryDetails.some(([, text]) => text)) addContentPage();
  deliveryDetails.forEach(([heading, text]) => {
    if (!text) return;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    const lines = doc.splitTextToSize(text, cW - 24);
    checkPageBreak(54);
    sectionHeader(heading);
    lines.forEach(line => {
      checkPageBreak(14);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); sc(...CREAM);
      doc.text(line, mL + 12, y);
      y += 14;
    });
    y += 16;
  });

  // ── Booking Terms ──────────────────────────────────────────
  const timeline    = $('timeline').value.trim();
  const termRows = [['Payment Details', 'Deposit and remaining payment details will be shared in the contract after the final quote is agreed.']];
  if (timeline)   termRows.push(['Delivery Timeline', timeline]);
  if (validity)   termRows.push(['Quote Valid For',   validity]);

  if (termRows.length > 0 || extraNotes) {
    // Measure at the same font and size used to render the terms.
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
    const wrappedTerms = termRows.map(([label, value]) => {
      const lines = doc.splitTextToSize(value, cW - 192);
      return { label, lines, height: Math.max(22, lines.length * 12 + 6) };
    });
    const extraWrapped = extraNotes ? doc.splitTextToSize(extraNotes, cW - 24) : [];
    const termBoxH = wrappedTerms.reduce((height, row) => height + row.height, 0)
      + (extraWrapped.length > 0 ? extraWrapped.length * 12 + 20 : 0) + 18;
    checkPageBreak(40 + termBoxH);
    sectionHeader('BOOKING TERMS');
    sf(...PANEL); doc.roundedRect(mL, y, cW, termBoxH, 3, 3, 'F');
    let tY = y + 18;
    wrappedTerms.forEach(({ label, lines, height }) => {
      doc.setFontSize(8); doc.setFont('helvetica', 'normal');
      sc(...GREY);  doc.text(label, mL + 12, tY);
      sc(...CREAM); doc.text(lines, mL + 180, tY);
      tY += height;
    });
    if (extraWrapped.length > 0) {
      if (termRows.length > 0) {
        sd(...BORD); doc.setLineWidth(0.3);
        doc.line(mL + 12, tY - 4, W - mR - 12, tY - 4);
        tY += 8;
      }
      doc.setFontSize(8); doc.setFont('helvetica', 'normal'); sc(...GREY);
      doc.text(extraWrapped, mL + 12, tY);
    }
    y += termBoxH + 16;
  }

  // ── Custom Deliverable Notes ──────────────────────────────────
  if (customNotes) {
    checkPageBreak(40);
    sectionHeader('CUSTOM DELIVERABLE NOTES');
    customNotes.split('\n').forEach(line => {
      if (!line.trim()) return;
      checkPageBreak(14);
      doc.setFontSize(8); doc.setFont('helvetica', 'normal'); sc(...CREAM);
      doc.text(line.trim(), mL + 12, y);
      y += 14;
    });
  }

  // ── PAGE 4: CLOSING (no header bar — personal letter feel) ────────
  doc.addPage();
  sf(...DARK); doc.rect(0, 0, W, H, 'F');
  drawFooter();

  // Faint petal mark — 6 rotated petal paths in copper at 12% opacity
  const petalPath = 'M0,-28 C7,-28 14,-19 11,-5 C9,7 -4,11 -11,5 C-19,-1 -14,-20 -5,-27 C-4,-27.6 -1,-28 0,-28Z';
  const petalRotations = [0, 60, 120, 180, 240, 300];
  const petalOpacities = [0.09, 0.06, 0.04, 0.09, 0.06, 0.04];
  const px = W / 2, py = 180;
  doc.saveGraphicsState();
  petalRotations.forEach((deg, i) => {
    const rad = deg * Math.PI / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    // Transform petal path points to page coords
    const pts = [
      [0, -28], [7, -28], [14, -19], [11, -5],
      [9, 7], [-4, 11], [-11, 5],
      [-19, -1], [-14, -20], [-5, -27], [-4, -27.6], [-1, -28], [0, -28],
    ].map(([x, z]) => [px + (x * cos - z * sin), py + (x * sin + z * cos)]);
    doc.setGState(new doc.GState({ opacity: petalOpacities[i] }));
    sf(...COPPER);
    doc.lines(
      [[pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]]],
      pts[0][0], pts[0][1], [1, 1], 'F', true
    );
  });
  doc.restoreGraphicsState();

  // Thin copper rule above text
  sd(...COPPER); doc.setLineWidth(0.5);
  doc.line(W / 2 - 30, py + 50, W / 2 + 30, py + 50);

  const cx = W / 2, cy = py + 78;
  doc.setFontSize(17); doc.setFont(CG, 'normal'); sc(...WHITE);
  doc.text(`${clientName}, thank you for trusting us with your story.`, cx, cy, { align: 'center' });

  doc.setFontSize(11); doc.setFont(CG, 'normal'); sc(...GREY);
  doc.text("We don't just photograph moments — we preserve the emotions within them.", cx, cy + 34, { align: 'center' });
  doc.text('It would be an honor to be part of your celebration.', cx, cy + 52, { align: 'center' });

  doc.setFontSize(10); doc.setFont(CG, 'italic'); sc(...GREY);
  doc.text('With warmth,', cx, cy + 88, { align: 'center' });

  doc.setFontSize(22); doc.setFont(CG, 'normal'); sc(...WHITE);
  doc.text('Sudhakar Avula', cx, cy + 118, { align: 'center' });

  doc.setFontSize(8); doc.setFont('helvetica', 'normal'); sc(...GREY);
  doc.text('Founder & Lead Photographer, Aakaara Studios', cx, cy + 134, { align: 'center' });

  doc.setFontSize(12); doc.setFont(CG, 'italic'); sc(...COPPER);
  doc.text('Every story deserves its own canvas.', cx, cy + 182, { align: 'center' });

  // ── OUTPUT ─────────────────────────────────────────────────────────
  if (action === 'preview') {
    revokePreviewUrl();
    const blob = doc.output('blob');
    previewObjectUrl = URL.createObjectURL(blob);
    $('previewFrame').src = previewObjectUrl;
    $('previewModal').classList.remove('hidden');
  } else {
    const name = $('clientName').value || 'Client';
    doc.save(`Aakaara_Studios_Quote_${name}_${new Date().toISOString().slice(0, 10)}.pdf`);
  }
}

// ── CRM SAVE ──────────────────────────────────────────────────────
async function sendQuoteEmail() {
  if (sendingQuote) return;
  sendingQuote = true;
  const button = $('confirmSendBtn');
  button.disabled = true;
  const status = $('quoteTrackingStatus');
  status.textContent = 'Saving quote to the Board…';
  try {
    clearTimeout(draftSaveTimer);
    const state = collectDraftState();
    const pricing = calculatePricingSummary(getDays(), getPricingInputs());
    // The form stays open and its draft auto-restores after a send, so a
    // second click can be either a retry of the same quote (keep the ID, so
    // the Board dedupes it) or a new client typed into the same form (needs
    // a fresh ID -- reusing the old one would silently return the previous
    // client's project instead of creating this one).
    if (hasQuoteChangedSinceLastSend(quoteTrackingSnapshot, state, pricing)) {
      quoteTrackingId = crypto.randomUUID();
      quoteTrackingSnapshot = null;
      state.quoteTrackingId = quoteTrackingId;
    }
    localStorage.setItem(APP_SETTINGS.draftStorageKey, JSON.stringify(state));
    const { supabase } = await import('../board/supabase-client.js');
    await trackQuote(supabase, quoteTrackingId, state, pricing);
    quoteTrackingSnapshot = JSON.stringify(quoteProjectPayload(state, pricing));
    localStorage.setItem(APP_SETTINGS.draftStorageKey, JSON.stringify(collectDraftState()));
    generatePDF('download');
  const clientName  = $('clientName').value.trim();
  const clientEmail = $('clientEmail').value.trim();
  const eventType   = $('eventType').value.trim();
  const firstName   = clientName.split(' ')[0] || clientName;
  const subject = encodeURIComponent(`Aakaara Studios — ${eventType} Quote for ${clientName}`);
  const body = encodeURIComponent(
    `Hi ${firstName},\n\n` +
    `Thank you so much for reaching out to Aakaara Studios! Please find the quote attached for your upcoming ${eventType.toLowerCase()}.\n\n` +
    `Feel free to review it and let me know if you have any questions — I'd love to be part of your special day!\n\n` +
    `With warmth,\nSudhakar Avula\nAakaara Studios NYC\ninfo@aakaarastudiosnyc.com\n+1 (475) 332-2020`
  );
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(clientEmail)}&su=${subject}&body=${body}`;
  const link = document.createElement('a');
  link.href = gmailUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Open Gmail draft';
  status.textContent = 'Saved to Board as Quote sent. Attach the downloaded PDF and send in Gmail. ';
  status.appendChild(link);
  window.open(gmailUrl, '_blank', 'noopener,noreferrer');

  showToast('Quote tracked — attach the PDF and send in Gmail');
  } catch (error) {
    status.textContent = error.message || 'Could not track quote. Please retry.';
    const login = document.createElement('a');
    login.href = '../board/login.html';
    login.target = '_blank';
    login.rel = 'noopener noreferrer';
    login.textContent = ' Open Board sign-in';
    status.appendChild(login);
  } finally {
    sendingQuote = false;
    button.disabled = false;
  }
}

// ── TOAST ─────────────────────────────────────────────────────────
function showToast(message) {
  let toast = $('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3000);
}

// ── UI TOGGLE HELPERS ─────────────────────────────────────────────
function toggleAddonFields() {
  $('delLiveFeeWrap').classList.toggle('hidden', !$('delLive').checked);
  $('livestreamHelp').classList.toggle('hidden', !$('delLive').checked);
  $('delEngagementNotes').classList.toggle('hidden', !$('delEngagement').checked);
  $('delEngagementOptions').classList.toggle('hidden', !$('delEngagement').checked);
  $('delEngagementFeeWrap').classList.toggle('hidden', $('delEngagementPricing').value !== 'charged');
  $('delAddlHoursRateWrap').classList.toggle('hidden', !$('delAddlHours').checked);
  $('delRushFeeWrap').classList.toggle('hidden', !$('delRush').checked);
}

function togglePricingFields() {
  const isHourly = $('pricingModel').value === 'hourly';
  $('hourlyRateGroup').classList.toggle('hidden', !isHourly);
  $('flatRateGroup').classList.toggle('hidden', isHourly);
  $('travelAmountGroup').classList.toggle('hidden', $('travelType').value !== 'fixed');
  $('standardRate').classList.toggle('hidden', !$('showIntro').checked);
}

// ── INIT HELPERS ──────────────────────────────────────────────────
function initQuoteRef() {
  const quotes = readStorage(APP_SETTINGS.dashboardStorageKey) || [];
  const refs = quotes.map(q => q.quoteRef).filter(Boolean);
  if (!$('quoteRef').value) $('quoteRef').value = generateQuoteRef(refs);
  $('quoteRefDisplay').textContent = $('quoteRef').value;
}

// ── URL PARAM PRE-FILL ────────────────────────────────────────────
function loadFromUrlParams() {
  const p = new URLSearchParams(location.search);
  if (!p.has('name')) return;

  $('clientName').value  = p.get('name')  || '';
  $('clientEmail').value = p.get('email') || '';
  $('clientPhone').value = p.get('phone') || '';

  const et = p.get('eventType');
  if (et) $('eventType').value = et;

  $('venueName').value = p.get('venue') || '';
  $('location').value  = p.get('city')  || '';

  if (p.get('live') === 'yes') {
    $('delLive').checked = true;
    const events = p.get('liveEvents');
    const notesText = events
      ? `Live streaming required: ${events}`
      : 'Live streaming required';
    $('customNotes').value = notesText;
  }

  let days = [];
  try { days = JSON.parse(p.get('days') || '[]'); } catch {}
  if (days.length > 0) {
    // Clear any default day(s) added during init before adding URL-param days
    $('daysContainer').textContent = '';
    dayCount = 0;
    days.forEach(day => addDay(day));
  }

  const banner = document.createElement('div');
  banner.className   = 'intake-prefill-banner';
  banner.textContent = 'Pre-filled from client intake';
  $('qgMain').insertBefore(banner, $('qgMain').firstChild);

  toggleAddonFields();
  recalcTotal();
  scheduleDraftSave();
}

// ── INIT ──────────────────────────────────────────────────────────
function init() {
  quoteDatePicker = initDatePicker('#quoteDate');

  const draft = readStorage(APP_SETTINGS.draftStorageKey);
  if (draft) {
    applyDraftState(draft);
  } else if (!loadBriefFromQuery()) {
    addDay();
  }
  initQuoteRef();
  togglePricingFields();
  toggleAddonFields();
  recalcTotal();

  // Global input delegation
  document.addEventListener('input', e => {
    if (!e.target.closest('#qgMain') && !e.target.closest('#generateBar')) return;
    recalcTotal();
    scheduleDraftSave();
    if (e.target.dataset.field === 'hours') {
      e.target.classList.remove('hours-auto');
    }
    if (e.target.dataset.field === 'eventDuration') {
      const dayBlock = e.target.closest('.day-block');
      if (dayBlock) recalcDayHours(dayBlock);
    }
    if (e.target.dataset.field === 'eventPhotos') {
      const eventItem = e.target.closest('[data-event-item]');
      const dayBlock = e.target.closest('.day-block');
      if (eventItem) updatePhotoPill(eventItem);
      if (dayBlock) recalcDayPhotos(dayBlock);
    }
    if (e.target.id === 'quoteRef') {
      $('quoteRefDisplay').textContent = e.target.value;
    }
  });

  document.addEventListener('change', e => {
    if (['pricingModel', 'travelType', 'showIntro'].includes(e.target.id)) {
      togglePricingFields();
      recalcTotal();
      scheduleDraftSave();
    }
    if (['delEngagement', 'delEngagementPricing', 'delAddlHours', 'delRush', 'delLive'].includes(e.target.id)) {
      toggleAddonFields();
      recalcTotal();
      scheduleDraftSave();
    }
    if (e.target.dataset.field === 'date') scheduleDraftSave();
    if (e.target.type === 'checkbox' && e.target.closest('#qgMain')) scheduleDraftSave();
  });

  // Event delegation on days container
  $('daysContainer').addEventListener('click', e => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    if (action === 'addEvent') {
      addEvent(e.target.closest('.day-block'));
      scheduleDraftSave();
    } else if (action === 'removeEvent') {
      removeEvent(e.target.closest('[data-event-item]'));
    } else if (action === 'removeDay') {
      removeDay(e.target.closest('.day-block'));
    }
  });

  $('addDayBtn').addEventListener('click', () => { addDay(); scheduleDraftSave(); });
  $('importBtn').addEventListener('click', importBrief);
  $('resetBtn').addEventListener('click', () => {
    if (!confirm('Reset all fields? This cannot be undone.')) return;
    quoteTrackingId = crypto.randomUUID();
    quoteTrackingSnapshot = null;
    clearDraft();
    $('daysContainer').querySelectorAll('.day-block').forEach(destroyDayFlatpickr);
    $('daysContainer').textContent = '';
    dayCount = 0;
    DRAFT_VALUE_FIELD_IDS.forEach(id => {
      const el = $(id);
      if (!el) return;
      if (el.tagName === 'SELECT') { el.selectedIndex = 0; } else { el.value = ''; }
    });
    DRAFT_CHECK_FIELD_IDS.forEach(id => { const el = $(id); if (el) el.checked = false; });
    DRAFT_ADDON_FIELDS.forEach(id => {
      const el = $(id);
      if (!el) return;
      if (el.tagName === 'SELECT') { el.selectedIndex = 0; } else { el.value = ''; }
    });
    $('timeline').value = $('timeline').defaultValue;
    $('dataHandling').value = $('dataHandling').defaultValue;
    $('galleryDelivery').value = $('galleryDelivery').defaultValue;
    $('delAddlHoursRate').value = $('delAddlHoursRate').defaultValue;
    $('delAddlHours').checked = $('delAddlHours').defaultChecked;
    addDay();
    initQuoteRef();
    togglePricingFields();
    toggleAddonFields();
    recalcTotal();
  });
  $('previewBtn').addEventListener('click', openPreview);
  $('topbarPreviewBtn').addEventListener('click', openPreview);
  $('closePreviewBtn').addEventListener('click', closePreview);
  $('previewOverlay').addEventListener('click', closePreview);
  $('confirmSendBtn').addEventListener('click', sendQuoteEmail);
  $('newQuoteBtn').addEventListener('click', () => {
    if (!confirm('Start a new quote? Unsaved changes will be lost.')) return;
    clearDraft();
    window.location.reload();
  });
  // Board is the real CRM now (Supabase-backed, replacing the old
  // localStorage admin/dashboard.html) — its Dashboard tab is the landing view.
  $('dashboardBtn').addEventListener('click', () => { window.location.href = '../board/index.html'; });
  // Hand the current quote to the Proposal Builder, which turns it into a client page.
  $('proposalPageBtn').addEventListener('click', () => {
    saveDraftNow();
    const inputs = getPricingInputs();
    const pricing = calculatePricingSummary(getDays(), inputs);
    writeStorage('aakaaraProposalFromQuote', { draft: collectDraftState(), total: pricing.total, ...proposalPricingAndTerms(pricing, inputs), at: Date.now() });
    window.location.href = 'proposal-builder.html?fromQuote=1';
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePreview(); });
  loadFromUrlParams();
}

init();
