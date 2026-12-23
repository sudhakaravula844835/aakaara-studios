import { supabase } from './supabase-client.js';
import {
  PROJECT_STAGES, isUnconfirmedStage, SUBSTATUS_LABELS, progressSegments,
  deriveWeddingDate, formatDate, formatCurrency, compareProjectsByDate,
} from './board-utils.js';
import { showErrorToast, setCurrentProfile } from './board-shared.js';
import {
  openProjectModal, openDetailPanel, getCurrentDetailProjectId,
  renderSubEventsTimeline, renderActivityFeed, syncDetailPanel,
} from './project-modal.js';
import { renderDashboardView, showCounterGroup } from './dashboard-view.js';
import { renderListView } from './list-view.js';
import { renderCalendarView } from './calendar-view.js';
import { renderStaffView } from './staff.js';
import { confirmStageChange } from './confirm-stage.js';
import {
  stageEntryTimes, localDateKey, balanceDue, openQuotesTotal, owedProjects,
  isClosedStage, balanceLeft, daysInStage, daysInStageLabel, COUNTER_GROUPS,
} from './attention.js';
import { fillDueDate } from './due-date.js';

async function requireSession() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    window.location.href = 'login.html';
    return null;
  }
  return data.session.user;
}

async function fetchProfile(userId) {
  const { data, error } = await supabase
    .from('profiles')
    // `active` must stay in this list: login.js only checks it on the
    // login-FORM submit path, so a tab that already holds a valid session
    // lands straight on the board without ever passing that check. init()
    // below is the only place a deactivated-but-still-signed-in user gets
    // ejected, and it can't notice what this select doesn't fetch.
    .select('full_name, role, active')
    .eq('id', userId)
    .single();
  if (error) {
    // Do NOT synthesize a fake-but-plausible profile here — that would
    // silently mis-attribute every subsequent comment to a blank-named PM,
    // permanently, in an audit-adjacent record. Leave currentProfile at its
    // board-shared.js default (full_name: '') and disable the comment
    // composer so authorship can't be forged. handleCommentSubmit also
    // double-checks getCurrentProfile().full_name as defense in depth.
    showErrorToast('Couldn’t load your profile, so notes are off.');
    blockNotes();
    return null;
  }
  return data;
}

// Post is off without a profile: the notes box says why, next to it, with
// Reload (index.html #commentBlockedBox).
function blockNotes() {
  const post = document.querySelector('#commentForm button[type="submit"]');
  if (!post) return;
  post.disabled = true;
  for (const el of [post, document.getElementById('commentBody')]) el.setAttribute('aria-describedby', 'commentBlocked');
  document.getElementById('commentBlockedBox').hidden = false;
  document.getElementById('commentReloadBtn').addEventListener('click', () => location.reload());
}

async function fetchProjects() {
  const { data, error } = await supabase
    .from('projects')
    .select('id, source_quote_id, client_name, client_email, client_phone, stage, video_editing_substatus, package_tier, hours_booked, quoted_price, confirmed_price, deposit_amount, balance_paid, contract_uploaded_at, quote_uploaded_at, raw_delivered_at, raw_delivery_link, expected_delivery_date, pm_id, created_at, sub_events(id, name, event_date, venue, photo_selection_status, photo_selected_count, photo_total_count)');
  if (error) {
    // null (not []) signals "fetch failed" distinctly from "fetch succeeded
    // with zero rows" — refreshProjects() below relies on this distinction
    // to avoid blanking the board on a transient network blip, and says so.
    return null;
  }
  return data;
}

// Stage changes for every open project (not Completed or Declined), so the
// Dashboard and the Kanban cards can tell how long each has sat in its stage.
// The database trigger writes these rows; Owner/PM can already read them.
// Scoped to those projects and to the stages they are in now, so the result
// stays small and well under PostgREST's row cap; newest first, so if the cap
// were ever reached it is the oldest history that drops. null = failed.
async function fetchStageChanges(projects) {
  const open = projects.filter(p => !isClosedStage(p.stage));
  if (open.length === 0) return [];
  const { data, error } = await supabase
    .from('activity_log')
    .select('project_id, new_value, created_at')
    .eq('field_changed', 'stage')
    .in('project_id', open.map(p => p.id))
    .in('new_value', [...new Set(open.map(p => p.stage))])
    .order('created_at', { ascending: false });
  if (error) return null;
  return data;
}

// Completed and Declined fold into a narrow strip; this browser remembers
// which are folded. Both start folded. Storage can be blocked (private
// windows): then they just start folded each time.
const FOLDABLE_STAGES = ['completed', 'declined'];
const FOLDED_STORAGE_KEY = 'aakaaraBoard.foldedColumns';

function readFoldedStages() {
  try {
    const saved = JSON.parse(localStorage.getItem(FOLDED_STORAGE_KEY));
    if (Array.isArray(saved)) return saved.filter(key => FOLDABLE_STAGES.includes(key));
  } catch { /* blocked or unreadable: use the default */ }
  return [...FOLDABLE_STAGES];
}

function saveFoldedStages() {
  const folded = [...document.querySelectorAll('.board-column.is-folded')].map(el => el.dataset.stage);
  try { localStorage.setItem(FOLDED_STORAGE_KEY, JSON.stringify(folded)); } catch { /* not remembered */ }
}

function setColumnFolded(columnEl, folded) {
  columnEl.classList.toggle('is-folded', folded);
  const toggle = columnEl.querySelector('.board-column-toggle');
  toggle.setAttribute('aria-expanded', String(!folded));
  toggle.querySelector('.board-column-chevron').textContent = folded ? '›' : '‹';
}

function renderColumns() {
  const container = document.getElementById('boardColumns');
  container.innerHTML = '';
  const folded = readFoldedStages();

  PROJECT_STAGES.forEach(col => {
    const columnEl = document.createElement('div');
    columnEl.className = 'board-column';
    columnEl.dataset.stage = col.key;

    const foldable = FOLDABLE_STAGES.includes(col.key);
    const header = document.createElement(foldable ? 'button' : 'div');
    header.className = 'board-column-header';
    const label = document.createElement('span');
    label.textContent = col.label;
    const count = document.createElement('span');
    count.className = 'board-column-count';
    header.append(label, count);
    columnEl.appendChild(header);

    const cardsEl = document.createElement('div');
    cardsEl.className = 'board-column-cards';
    cardsEl.id = `boardColumnCards-${col.key}`;
    cardsEl.dataset.stage = col.key;
    columnEl.appendChild(cardsEl);

    if (foldable) {
      header.type = 'button';
      header.classList.add('board-column-toggle');
      header.setAttribute('aria-controls', cardsEl.id);
      const chevron = document.createElement('span');
      chevron.className = 'board-column-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      header.appendChild(chevron);
      setColumnFolded(columnEl, folded.includes(col.key));
      header.addEventListener('click', () => {
        setColumnFolded(columnEl, !columnEl.classList.contains('is-folded'));
        saveFoldedStages();
      });
    }

    // A folded strip still takes drops; the drop asks first, as any other.
    columnEl.addEventListener('dragover', (e) => e.preventDefault());
    columnEl.addEventListener('drop', (e) => handleDrop(e, col.key));

    container.appendChild(columnEl);
  });
}

// "Balance left $4,500" (or Paid, or — without an agreed price), the same
// figure as the Dashboard card and the List column. None for quotes.
function balanceLine(project) {
  const balance = balanceLeft(project);
  if (!balance) return null;
  const line = document.createElement('div');
  line.className = 'card-date card-balance';
  const value = document.createElement('span');
  value.className = 'card-balance-val';
  if (balance.paid) value.classList.add('dash-price-paid');
  value.textContent = balance.paid ? 'Paid' : balance.amount != null ? formatCurrency(balance.amount) : '—';
  line.append('Balance left ', value);
  return line;
}

function renderCard(project, todayKey, stageEntries, now) {
  const card = document.createElement('div');
  card.className = 'project-card';
  card.dataset.id = project.id;
  card.draggable = true;
  card.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', project.id);
  });
  card.addEventListener('click', () => openDetailPanel(project));
  // Reachable without a mouse, as a Dashboard card: Tab to it, Enter or
  // Space opens it. Moving it to another stage stays a drag, or the Stage
  // field in Edit / the List.
  card.setAttribute('role', 'listitem');
  card.tabIndex = 0;
  card.addEventListener('keydown', (e) => {
    if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDetailPanel(project); }
  });

  const name = document.createElement('div');
  name.className = 'card-client-name';
  name.textContent = project.client_name;
  card.appendChild(name);

  const date = document.createElement('div');
  date.className = 'card-date';
  date.textContent = formatDate(deriveWeddingDate(project.sub_events));
  card.appendChild(date);

  const due = document.createElement('div');
  due.className = 'card-date due-line';
  if (fillDueDate(due, project, todayKey)) card.appendChild(due);

  if (project.package_tier) {
    const tier = document.createElement('div');
    tier.className = 'card-tier';
    tier.textContent = project.package_tier;
    card.appendChild(tier);
  }

  const balance = balanceLine(project);
  if (balance) card.appendChild(balance);

  // Completed and Declined are done; how long they've sat there doesn't matter.
  const days = isClosedStage(project.stage) ? null : daysInStage(project, stageEntries, now);
  if (days != null) {
    const daysEl = document.createElement('div');
    daysEl.className = 'card-date card-days';
    daysEl.textContent = daysInStageLabel(days);
    card.appendChild(daysEl);
  }

  if (project.stage === 'video_editing' && project.video_editing_substatus) {
    const sub = document.createElement('div');
    sub.className = 'card-substatus';
    sub.textContent = SUBSTATUS_LABELS[project.video_editing_substatus] || project.video_editing_substatus;
    card.appendChild(sub);
  }

  const progress = progressSegments(project.stage);
  const bar = document.createElement('div');
  bar.className = 'card-progress';
  for (let i = 0; i < progress.total; i++) {
    const seg = document.createElement('span');
    seg.className = 'card-progress-segment' + (i < progress.filled ? ' filled' : '');
    bar.appendChild(seg);
  }
  card.appendChild(bar);

  return card;
}

async function handleDrop(e, newStage) {
  e.preventDefault();
  const projectId = e.dataTransfer.getData('text/plain');
  const card = document.querySelector(`.project-card[data-id="${projectId}"]`);

  const project = currentProjects.find(item => item.id === projectId);
  if (isUnconfirmedStage(project?.stage) && !isUnconfirmedStage(newStage) &&
      (project.confirmed_price == null || !Number.isFinite(Number(project.confirmed_price)) || Number(project.confirmed_price) < 0)) {
    showErrorToast('Enter the agreed price before confirming this quote.');
    await openProjectModal(project);
    return;
  }

  if (card) {
    // Same-column no-op guard: dropping a card back into the column it
    // already lives in shouldn't hit Supabase at all.
    const sourceColumn = card.closest('.board-column-cards');
    if (sourceColumn && sourceColumn.dataset.stage === newStage) return;
  }
  // Ask first; Cancel leaves the card where it was. Nothing to ask about
  // when the drop wasn't one of our cards.
  if (!project || !(await confirmStageChange(project, newStage))) return;
  if (card) card.classList.add('card-pending');

  const { data, error } = await supabase.from('projects').update({ stage: newStage }).eq('id', projectId).select('id');

  // PostgREST does not treat "0 rows matched" as an error -- without this
  // check, a caller whose own owner/pm access lapsed between page load and
  // this drop (deactivated in another tab, e.g.) would have the update
  // silently excluded by RLS while the drop reports success, leaving the
  // card stuck in .card-pending with no explanation until the 3s safety net
  // quietly snaps it back with no error shown.
  if (error || !data || data.length === 0) {
    if (card) card.classList.remove('card-pending');
    showErrorToast('Could not move project — please try again.');
    return;
  }

  // On success, the realtime subscription's refresh is what normally moves
  // the card — no local DOM move happens here, per the design spec's
  // explicit no-optimistic-update decision. Safety net: if a realtime event
  // was missed, the card would otherwise stay stuck showing .card-pending
  // forever with no recovery path. Force a refresh if it's still pending
  // after a few seconds.
  setTimeout(() => {
    const stillPending = document.querySelector(`.project-card[data-id="${projectId}"].card-pending`);
    if (stillPending) refreshProjects();
  }, 3000);
}

function renderBoard() {
  const now = new Date();
  const todayKey = localDateKey(now);
  PROJECT_STAGES.forEach(col => {
    const columnCardsEl = document.querySelector(`.board-column-cards[data-stage="${col.key}"]`);
    if (!columnCardsEl) return;
    columnCardsEl.innerHTML = '';

    const columnProjects = currentProjects.filter(p => p.stage === col.key).sort(compareProjectsByDate);
    const countEl = columnCardsEl.closest('.board-column').querySelector('.board-column-count');
    if (countEl) countEl.textContent = String(columnProjects.length);

    // A list of cards, named for its column, only when it holds cards; an
    // empty column's "No projects" is a plain line.
    if (columnProjects.length > 0) {
      columnCardsEl.setAttribute('role', 'list');
      columnCardsEl.setAttribute('aria-label', col.label);
    } else {
      columnCardsEl.removeAttribute('role');
      columnCardsEl.removeAttribute('aria-label');
    }

    if (columnProjects.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'board-column-empty';
      empty.textContent = 'No projects';
      columnCardsEl.appendChild(empty);
      return;
    }

    columnProjects.forEach(p => columnCardsEl.appendChild(renderCard(p, todayKey, currentStageEntries, now)));
  });
}

let currentProjects = [];
// False until projects have loaded once. Until then no view is drawn: an
// empty currentProjects would read as "No projects yet".
let hasLoaded = false;
// project id -> when it entered its current stage. undefined = not loaded yet
// (the Dashboard keeps its Needs attention box hidden); null = the fetch
// failed (the box says so instead of guessing).
let currentStageEntries;
let renderGeneration = 0;
let currentView = 'dashboard';

// Each counter is a button: it opens the Dashboard showing the projects it
// counts (dashboard-view.js showCounterGroup).
function renderCounters(projects) {
  const container = document.getElementById('boardCounters');
  if (!container) return;

  container.textContent = '';
  COUNTER_GROUPS.forEach(({ key, label, has }) => {
    const stat = document.createElement('button');
    stat.type = 'button';
    stat.className = 'board-counter';
    const valueEl = document.createElement('span');
    valueEl.className = 'board-counter-value';
    valueEl.textContent = String(projects.filter(has).length);
    const labelEl = document.createElement('span');
    labelEl.className = 'board-counter-label';
    labelEl.textContent = label;
    stat.append(valueEl, ' ', labelEl);
    stat.addEventListener('click', () => {
      if (currentView !== 'dashboard') setActiveView('dashboard', 'push');
      showCounterGroup(key);
      document.querySelector('#dashboardViewContainer .dash-toolbar')?.scrollIntoView({ block: 'nearest' });
    });
    container.appendChild(stat);
  });
}

function renderFinancialSummary(projects) {
  const summaryEl = document.getElementById('financeSummary');
  const outstandingEl = document.getElementById('financeOutstanding');
  if (!summaryEl || !outstandingEl) return;

  // Open quotes counts open quotes only. What is owed comes from
  // balanceDue(), the same rule as the Balance left on cards and List rows
  // and the Balance left sort, so the figures always agree.
  const totalConfirmed = projects.filter(p => !isUnconfirmedStage(p.stage)).reduce((sum, p) => sum + (p.confirmed_price || 0), 0);
  const unpaidBalances = owedProjects(projects);
  const totalOutstanding = unpaidBalances.reduce((sum, p) => sum + balanceDue(p), 0);

  const foldValue = document.getElementById('financeFoldValue');
  if (foldValue) foldValue.textContent = totalOutstanding > 0 ? `· ${formatCurrency(totalOutstanding)} outstanding` : '· None outstanding';

  const stats = [
    { label: 'Open quotes', value: formatCurrency(openQuotesTotal(projects)) },
    { label: 'Agreed', value: formatCurrency(totalConfirmed) },
    { label: 'Balance left', value: formatCurrency(totalOutstanding) },
  ];

  summaryEl.textContent = '';
  stats.forEach(({ label, value }) => {
    const stat = document.createElement('div');
    const valueEl = document.createElement('div');
    valueEl.className = 'board-counter-value';
    valueEl.textContent = value;
    const labelEl = document.createElement('div');
    labelEl.className = 'board-counter-label';
    labelEl.textContent = label;
    stat.appendChild(valueEl);
    stat.appendChild(labelEl);
    summaryEl.appendChild(stat);
  });

  outstandingEl.textContent = '';
  const outstandingLabel = document.createElement('span');
  outstandingLabel.className = 'board-finance-outstanding-label';
  outstandingLabel.textContent = 'Owed by';
  outstandingEl.appendChild(outstandingLabel);

  if (unpaidBalances.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'board-finance-outstanding-empty';
    empty.textContent = 'No one';
    outstandingEl.appendChild(empty);
    return;
  }

  unpaidBalances.forEach(p => {
    const item = document.createElement('span');
    item.className = 'board-finance-outstanding-item';
    item.textContent = `${p.client_name} · ${formatCurrency(balanceDue(p))}`;
    outstandingEl.appendChild(item);
  });
}

function renderActiveView() {
  if (!hasLoaded) return;
  if (currentView === 'dashboard') {
    renderDashboardView(currentProjects, currentStageEntries);
    return;
  }
  if (currentView === 'list') {
    renderListView(currentProjects);
    return;
  }
  if (currentView === 'calendar') {
    renderCalendarView(currentProjects);
    return;
  }
  if (currentView === 'staff') {
    renderStaffView();
    return;
  }
  renderBoard();
}

// The view lives in the address (?view=kanban; none for the Dashboard), so
// reload, a shared link and Back land on it.
const VIEWS = ['dashboard', 'kanban', 'list', 'calendar', 'staff'];

function viewFromUrl() {
  const view = new URLSearchParams(location.search).get('view');
  return VIEWS.includes(view) ? view : 'dashboard';
}

function urlForView(view) {
  const url = new URL(location.href);
  if (view === 'dashboard') url.searchParams.delete('view');
  else url.searchParams.set('view', view);
  return url;
}

// history: 'push' when the person picks a view (Back returns to the last
// one), 'replace' to correct the address, none when the address led here.
function setActiveView(view, history) {
  currentView = view;
  if (history === 'push' && urlForView(view).href !== location.href) {
    window.history.pushState({ view }, '', urlForView(view));
  } else if (history === 'replace') {
    window.history.replaceState({ view }, '', urlForView(view));
  }

  document.querySelectorAll('.view-toggle-btn').forEach(btn => {
    const on = btn.dataset.view === view;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  });

  document.getElementById('dashboardViewContainer').classList.toggle('view-active', view === 'dashboard');
  document.getElementById('boardColumns').classList.toggle('view-active', view === 'kanban');
  document.getElementById('listViewContainer').classList.toggle('view-active', view === 'list');
  document.getElementById('calendarViewContainer').classList.toggle('view-active', view === 'calendar');
  document.getElementById('staffViewContainer').classList.toggle('view-active', view === 'staff');

  renderActiveView();
}

function setupViewToggle() {
  document.querySelectorAll('.view-toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => setActiveView(btn.dataset.view, 'push'));
  });
  window.addEventListener('popstate', () => setActiveView(viewFromUrl()));
  setActiveView(viewFromUrl());
}

// The first load is over, whichever way it went.
function endFirstLoad() {
  const main = document.querySelector('.board-main');
  main.classList.remove('is-loading');
  main.removeAttribute('aria-busy');
  document.getElementById('boardLoading').hidden = true;
}

// The first load failed: say so in place of the views, with Reload.
function showLoadError(show) {
  document.getElementById('boardLoadError').hidden = !show;
  document.querySelector('.board-main').classList.toggle('is-load-failed', show);
}

async function reloadAfterFailedLoad() {
  const button = document.getElementById('boardReloadBtn');
  button.disabled = true;
  button.textContent = 'Reloading…';
  await refreshProjects();
  button.disabled = false;
  button.textContent = 'Reload projects';
}

// The "couldn't refresh" message, taken away by the next refresh that works.
let refreshErrorToast = null;

export async function refreshProjects() {
  const myGeneration = ++renderGeneration;
  const projects = await fetchProjects();
  if (myGeneration !== renderGeneration) return; // a newer refresh started while we were fetching; abandon this stale one
  // null means the fetch itself failed (fetchProjects already showed a
  // toast) — leave currentProjects/the on-screen render exactly as they
  // were rather than blanking the board to "No projects yet.", which would
  // misleadingly read as "you have zero projects" instead of "something
  // went wrong." A genuinely empty result ([]) still updates and renders
  // normally.
  if (projects === null) {
    if (hasLoaded) {
      refreshErrorToast = showErrorToast('Couldn’t refresh projects. The board shows what it had.', {
        action: { label: 'Try again', onClick: refreshProjects },
      });
    } else {
      endFirstLoad();
      showLoadError(true);
    }
    return;
  }
  const stageChanges = await fetchStageChanges(projects);
  if (myGeneration !== renderGeneration) return;
  hasLoaded = true;
  endFirstLoad();
  showLoadError(false);
  refreshErrorToast?.remove();
  refreshErrorToast = null;
  currentProjects = projects;
  currentStageEntries = stageChanges === null ? null : stageEntryTimes(projects, stageChanges);
  renderCounters(currentProjects);
  renderFinancialSummary(currentProjects);
  renderActiveView();
  syncDetailPanel(currentProjects);
}

let realtimeChannel = null;
let liveDownToast = null;

function subscribeToChanges() {
  realtimeChannel = supabase
    .channel('board-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, () => refreshProjects())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'sub_events' }, (payload) => {
      // Sub-event dates affect Kanban card dates, List rows, and Calendar
      // markers, so a full refresh is still needed. Additionally, if
      // the detail panel is open for the affected project, refresh its
      // timeline in place so a second person's edit shows up without
      // closing/reopening.
      refreshProjects();
      const projectId = payload.new?.project_id ?? payload.old?.project_id;
      if (projectId && getCurrentDetailProjectId() === projectId) renderSubEventsTimeline();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'comments' }, (payload) => {
      // Nothing on a board card reads comments, so do not trigger a full
      // refresh that resets Kanban's column scroll positions.
      const projectId = payload.new?.project_id ?? payload.old?.project_id;
      if (projectId && getCurrentDetailProjectId() === projectId) renderActivityFeed();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_log' }, (payload) => {
      const projectId = payload.new?.project_id ?? payload.old?.project_id;
      if (projectId && getCurrentDetailProjectId() === projectId) renderActivityFeed();
    })
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        liveDownToast = showErrorToast('Live updates disconnected — reconnecting…');
      } else if (status === 'SUBSCRIBED' && liveDownToast) {
        // Back again (the client rejoins by itself): the warning goes, and
        // the board fetches what changed while it was away.
        liveDownToast.remove();
        liveDownToast = null;
        refreshProjects();
      }
    });
}

// On a phone the totals and the Needs attention lists start folded, so the
// projects are on the first screen; each button opens its part. The buttons
// only show on a phone (board.css), where the parts hide unless open.
function wirePhoneFolds() {
  document.querySelectorAll('.phone-fold-btn').forEach(button => {
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(open));
      button.closest('.phone-fold').classList.toggle('is-open', open);
    });
  });
}

async function init() {
  // Wire up header button handlers before any network awaits below, so
  // "+ New Project" / "Log Out" / view switching are never visible-but-inert.
  document.getElementById('logoutBtn').addEventListener('click', async () => {
    if (realtimeChannel) supabase.removeChannel(realtimeChannel);
    await supabase.auth.signOut();
    window.location.href = 'login.html';
  });

  document.getElementById('addProjectBtn').addEventListener('click', () => openProjectModal(null));
  document.getElementById('boardReloadBtn').addEventListener('click', reloadAfterFailedLoad);
  setupViewToggle();
  wirePhoneFolds();

  const user = await requireSession();
  if (!user) return;

  const profile = await fetchProfile(user.id);
  if (profile) {
    // A deactivated user whose session is still valid would otherwise sit on
    // a fully-rendered (if empty) board indefinitely -- every RLS-gated read
    // returns nothing, but nothing tells them why or sends them away. Eject
    // them to a clean login screen; login.js's own check then shows the
    // "access revoked" message if they try to sign back in.
    if (profile.active === false) {
      await supabase.auth.signOut();
      window.location.href = 'login.html';
      return;
    }

    setCurrentProfile(profile);
    if (profile.role === 'owner') {
      document.querySelectorAll('.owner-only').forEach(el => el.classList.add('owner-visible'));
    }
  }
  // Staff is the owner's alone: a link to it opens the Dashboard for others.
  if (currentView === 'staff' && profile?.role !== 'owner') setActiveView('dashboard', 'replace');

  renderColumns();
  await refreshProjects();
  subscribeToChanges();
}

document.addEventListener('DOMContentLoaded', init);
