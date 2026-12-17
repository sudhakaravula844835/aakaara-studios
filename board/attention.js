// Rules behind the Dashboard's "Needs attention" box. Kept out of
// board-utils.js because the editor and client pages load that file too, and
// none of this is theirs.
import { deriveWeddingDate, compareProjectsByDate, isUnconfirmedStage, PROJECT_STAGES } from './board-utils.js';

export const SHOOT_WINDOW_DAYS = 14;
export const STALLED_AFTER_DAYS = 30;
export const DUE_SOON_DAYS = 7;

// Every step after the shoot and before Completed.
export const POST_PRODUCTION_STAGES = [
  'shoot_completed', 'raw_delivered', 'photo_selection', 'song_finalization', 'video_editing', 'final_delivery',
];

// Open quotes are not shoots yet; declined and completed projects have none left.
const NO_UPCOMING_SHOOT = ['quote_sent', 'declined', 'completed'];

const DAY_MS = 24 * 60 * 60 * 1000;

export function localDateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

// Whole days between two YYYY-MM-DD keys. Counted in UTC so a daylight-saving
// change between them can't make a day 23 or 25 hours long.
export function daysBetween(fromKey, toKey) {
  const toUtc = key => {
    const [year, month, day] = key.split('-').map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((toUtc(toKey) - toUtc(fromKey)) / DAY_MS);
}

export function relativeDayLabel(daysAway) {
  if (daysAway === 0) return 'Today';
  if (daysAway === 1) return 'Tomorrow';
  return `In ${daysAway} days`;
}

const byClientName = (a, b) => (a.client_name || '').localeCompare(b.client_name || '');

// Undated sorts last.
function compareDateKeys(a, b) {
  if (a && b) return a.localeCompare(b);
  if (a) return -1;
  if (b) return 1;
  return 0;
}

// One row per event, so a Haldi and a Wedding in the same fortnight both show.
export function upcomingShoots(projects, todayKey, windowDays = SHOOT_WINDOW_DAYS) {
  const rows = [];
  (projects || []).forEach(project => {
    if (NO_UPCOMING_SHOOT.includes(project.stage)) return;
    (project.sub_events || []).forEach(subEvent => {
      if (!subEvent.event_date) return;
      const daysAway = daysBetween(todayKey, subEvent.event_date);
      if (daysAway < 0 || daysAway > windowDays) return;
      rows.push({ project, subEvent, date: subEvent.event_date, daysAway });
    });
  });
  return rows.sort((a, b) => a.date.localeCompare(b.date) || byClientName(a.project, b.project));
}

// Confirmed (stored as `booked`) with no deposit amount, or $0.
export function confirmedWithoutDeposit(projects) {
  return (projects || [])
    .filter(project => project.stage === 'booked' && !(Number(project.deposit_amount) > 0))
    .map(project => ({ project, date: deriveWeddingDate(project.sub_events) }))
    .sort((a, b) => compareDateKeys(a.date, b.date) || byClientName(a.project, b.project));
}

// When each project last entered the stage it is in now, from the
// activity_log stage changes the database trigger writes. A project that has
// never changed stage has been in it since it was created.
export function stageEntryTimes(projects, stageChanges) {
  const latest = new Map();
  (stageChanges || []).forEach(change => {
    const key = `${change.project_id}|${change.new_value}`;
    const previous = latest.get(key);
    if (!previous || Date.parse(change.created_at) > Date.parse(previous)) latest.set(key, change.created_at);
  });
  const entries = new Map();
  (projects || []).forEach(project => {
    entries.set(project.id, latest.get(`${project.id}|${project.stage}`) || project.created_at || null);
  });
  return entries;
}

// Whole days since the project entered the stage it is in now (from
// stageEntryTimes); null when that isn't known. The Dashboard's stalled list
// and the Kanban cards both count with this.
export function daysInStage(project, entryTimes, now) {
  const enteredAt = entryTimes?.get(project.id);
  if (!enteredAt) return null;
  const days = Math.floor((now.getTime() - Date.parse(enteredAt)) / DAY_MS);
  return Number.isFinite(days) ? Math.max(days, 0) : null;
}

export const daysInStageLabel = days => (days === 1 ? '1 day in stage' : `${days} days in stage`);

export function stalledInStage(projects, entryTimes, now, thresholdDays = STALLED_AFTER_DAYS) {
  const rows = [];
  (projects || []).forEach(project => {
    if (!POST_PRODUCTION_STAGES.includes(project.stage)) return;
    const days = daysInStage(project, entryTimes, now);
    if (days != null && days > thresholdDays) rows.push({ project, days, date: deriveWeddingDate(project.sub_events) });
  });
  return rows.sort((a, b) => b.days - a.days || byClientName(a.project, b.project));
}

// What a card or list row shows for the expected delivery date
// (expected_delivery_date):
//   none       nothing: open or declined quotes, or Completed with no date
//   delivered  the date, unjudged: Completed is the only delivered stage
//   unset      a "Set due date" link
//   late       date passed, not delivered
//   soon       due today through DUE_SOON_DAYS out
//   scheduled  further out
export function deliveryDue(project, todayKey, soonDays = DUE_SOON_DAYS) {
  const date = project.expected_delivery_date || null;
  if (project.stage === 'quote_sent' || project.stage === 'declined') return { state: 'none', date };
  if (project.stage === 'completed') return { state: date ? 'delivered' : 'none', date };
  if (!date) return { state: 'unset', date };
  const daysAway = daysBetween(todayKey, date);
  if (daysAway < 0) return { state: 'late', date, daysAway };
  if (daysAway <= soonDays) return { state: 'soon', date, daysAway };
  return { state: 'scheduled', date, daysAway };
}

// Delivery due date ascending, projects without one last. The List flips
// the whole comparison for a descending sort, as it does for Date.
export function compareDueDates(a, b) {
  return compareDateKeys(a.expected_delivery_date || null, b.expected_delivery_date || null);
}

// ---- Order of Dashboard cards and List rows ----

export const SORT_OPTIONS = [
  { key: 'next', label: 'What’s next' },
  { key: 'event', label: 'Event date' },
  { key: 'stage', label: 'Stage' },
  { key: 'balance', label: 'Balance left' },
];

// The header counters, and what each one shows on the Dashboard when
// clicked. A counter for one stage keys by that stage, so its pill lights; a
// counter for several stages has a key of its own, shown as an extra pill.
const WAITING_ON_CLIENT_STAGES = ['raw_delivered', 'photo_selection', 'song_finalization'];
export const COUNTER_GROUPS = [
  { key: 'quote_sent', label: 'Quotes sent', has: p => p.stage === 'quote_sent' },
  { key: 'group:active', label: 'Active weddings', has: p => p.stage !== 'completed' && !isUnconfirmedStage(p.stage) },
  { key: 'group:waiting', label: 'Waiting on client', has: p => WAITING_ON_CLIENT_STAGES.includes(p.stage) },
  { key: 'video_editing', label: 'Editing', has: p => p.stage === 'video_editing' },
  { key: 'final_delivery', label: 'Final delivery', has: p => p.stage === 'final_delivery' },
];
// The counters that cover several stages, by key: the Dashboard's filter
// accepts these besides a stage key.
export const STAGE_GROUPS = Object.fromEntries(
  COUNTER_GROUPS.filter(group => group.key.startsWith('group:')).map(group => [group.key, group]),
);

// Hidden from the Dashboard and List unless asked for.
export const isClosedStage = stage => stage === 'completed' || stage === 'declined';

// What is still owed: agreed price minus deposit, on confirmed work whose
// balance isn't marked paid. The header's Balance left total and Owed by
// strip, the card's and List's Balance left and the Balance left sort all use
// this.
export function balanceDue(project) {
  if (isUnconfirmedStage(project.stage) || project.balance_paid) return 0;
  const agreed = Number(project.confirmed_price);
  if (!(agreed > 0)) return 0;
  return Math.max(agreed - (Number(project.deposit_amount) || 0), 0);
}

// An amount as a number, or null when none is set.
function amountOrNull(value) {
  if (value == null || value === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

// The money a Dashboard card shows. Quotes: what was quoted. Confirmed work:
// agreed price, deposit paid and what is left. A null amount shows as "—";
// `paid` once Balance Paid is ticked.
export function cardMoney(project) {
  if (isUnconfirmedStage(project.stage)) {
    return [{ label: 'Quoted', amount: amountOrNull(project.quoted_price) }];
  }
  return [
    { label: 'Agreed', amount: amountOrNull(project.confirmed_price) },
    { label: 'Deposit', amount: amountOrNull(project.deposit_amount) },
    { label: 'Balance left', ...balanceLeft(project) },
  ];
}

// "Balance left" on a card or List row: null for quotes; { paid: true } once
// Balance Paid is ticked; otherwise the amount owed (null without an agreed
// price, shown as "—").
export function balanceLeft(project) {
  if (isUnconfirmedStage(project.stage)) return null;
  if (project.balance_paid) return { amount: null, paid: true };
  return { amount: amountOrNull(project.confirmed_price) > 0 ? balanceDue(project) : null };
}

// Header "Open quotes": open quotes only, not declined or confirmed work.
export function openQuotesTotal(projects) {
  return projects
    .filter(project => project.stage === 'quote_sent')
    .reduce((sum, project) => sum + (amountOrNull(project.quoted_price) || 0), 0);
}

// Header "Balance left" strip: who still owes money, largest balance first.
export function owedProjects(projects) {
  return projects
    .filter(project => balanceDue(project) > 0)
    .sort((a, b) => balanceDue(b) - balanceDue(a) ||
      String(a.client_name || '').localeCompare(String(b.client_name || '')));
}

// Earliest event on or after today; null if none is ahead.
function nextShootKey(project, todayKey) {
  const ahead = (project.sub_events || []).map(e => e.event_date).filter(d => d && d >= todayKey).sort();
  return ahead[0] || null;
}

// What's next: confirmed shoots, then post-production, then open quotes,
// then Completed, then Declined.
function whatsNextGroup(stage) {
  if (stage === 'booked') return 0;
  if (POST_PRODUCTION_STAGES.includes(stage)) return 1;
  if (stage === 'quote_sent') return 2;
  if (stage === 'completed') return 3;
  return 4;
}

function compareWhatsNext(a, b, todayKey) {
  const group = whatsNextGroup(a.stage);
  const byGroup = group - whatsNextGroup(b.stage);
  if (byGroup) return byGroup;
  // Soonest upcoming shoot first; projects with nothing ahead fall back to
  // their earliest event below.
  if (group === 0) return compareDateKeys(nextShootKey(a, todayKey), nextShootKey(b, todayKey));
  // Late deliveries first (their dates are earliest), then soonest due, then undated.
  if (group === 1) return compareDueDates(a, b);
  return 0;
}

const stagePosition = stage => PROJECT_STAGES.findIndex(s => s.key === stage);

const COMPARE = {
  next: (a, b, todayKey) => compareWhatsNext(a, b, todayKey),
  event: () => 0,
  stage: (a, b) => stagePosition(a.stage) - stagePosition(b.stage),
  balance: (a, b) => balanceDue(b) - balanceDue(a),
};

// A sorted copy. Ties fall back to the earliest event, then the couple's name.
export function sortProjects(projects, sortKey, todayKey) {
  const primary = COMPARE[sortKey] || COMPARE.next;
  return [...(projects || [])].sort((a, b) =>
    primary(a, b, todayKey) || compareProjectsByDate(a, b) || byClientName(a, b));
}
