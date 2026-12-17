import {
  PROJECT_STAGES, isUnconfirmedStage, stageLabel, formatDate, formatCurrency, deriveWeddingDate,
} from './board-utils.js';
// Same board.js <-> project-modal.js import cycle documented in
// list-view.js and project-modal.js — safe here because openDetailPanel is
// only invoked from inside a card click/keydown handler, never at
// module-eval time.
import { openDetailPanel } from './project-modal.js';
// board.js imports this module too (the same cycle as list-view.js's);
// refreshProjects is only called from a click handler.
import { refreshProjects } from './board.js';
import { supabase } from './supabase-client.js';
import { showErrorToast } from './board-shared.js';
import { confirmStageChange } from './confirm-stage.js';
import {
  SHOOT_WINDOW_DAYS, STALLED_AFTER_DAYS, localDateKey, relativeDayLabel,
  upcomingShoots, confirmedWithoutDeposit, stalledInStage, sortProjects, cardMoney, STAGE_GROUPS,
} from './attention.js';
import { fillDueDate } from './due-date.js';
import {
  orderState, mountOrderControls, isShownClosedOrOpen, HIDDEN_CLOSED_MESSAGE,
} from './order-controls.js';

// Quotes and confirmed projects share the same searchable dashboard.
// searchText is the search as typed (trimmed), for the no-match message.
let searchText = '';
let activeFilter = 'all';
let lastProjects = [];
let lastStageEntries = null;
let searchWired = false;

// "Needs attention" lists stay short; the rest opens with "Show N more".
const ATTENTION_ROW_LIMIT = 5;
const expandedAttentionLists = new Set();

// Status badges distinguish open quotes, closed quotes, and production.
function stageGroup(stage) {
  if (stage === 'declined') return 'declined';
  if (stage === 'completed') return 'completed';
  if (stage === 'quote_sent') return 'quote';
  if (stage === 'booked') return 'booked';
  return 'active';
}

function firstDatedSubEvent(subEvents) {
  if (!subEvents || !subEvents.length) return null;
  const dated = subEvents.filter(e => e.event_date).sort((a, b) => a.event_date.localeCompare(b.event_date));
  return dated[0] || null;
}

// activeFilter is 'all', a stage key, or a header counter's group of
// stages (STAGE_GROUPS, set by showCounterGroup).
function matchesFilter(project) {
  if (activeFilter === 'all') return true;
  const group = STAGE_GROUPS[activeFilter];
  return group ? group.has(project) : project.stage === activeFilter;
}

const filterLabel = () => STAGE_GROUPS[activeFilter]?.label ?? stageLabel(activeFilter);

// The choices: All, then a counter's group while it is the filter (so what
// is applied is always named, and All takes it off), then every stage.
function filterChoices() {
  const group = STAGE_GROUPS[activeFilter];
  return [{ key: 'all', label: 'All' }, ...(group ? [group] : []), ...PROJECT_STAGES];
}

// A header counter was clicked: show the projects it counts. The search is
// cleared so the cards match the counter's figure.
export function showCounterGroup(key) {
  searchText = '';
  const input = document.getElementById('dashSearch');
  if (input) input.value = '';
  activeFilter = key;
  renderFilterPills();
  renderCardsGrid();
  announceCount();
}

function matchesSearch(project) {
  if (!searchText) return true;
  const searchTerm = searchText.toLowerCase();
  const haystack = [
    project.client_name,
    project.package_tier,
    formatDate(deriveWeddingDate(project.sub_events)),
    ...(project.sub_events || []).map(e => e.venue),
  ].filter(Boolean).join(' ').toLowerCase();
  return haystack.includes(searchTerm);
}

// The stage dropdown that stands in for the pills on a phone: the same
// choices, kept in step with them.
let stageSelectWired = false;
function syncStageSelect() {
  const select = document.getElementById('dashStageSelect');
  if (!select) return;
  select.replaceChildren(...filterChoices().map(({ key, label }) => new Option(label, key)));
  if (!stageSelectWired) {
    select.addEventListener('change', () => {
      activeFilter = select.value;
      renderFilterPills();
      renderCardsGrid();
      announceCount();
    });
    stageSelectWired = true;
  }
  select.value = activeFilter;
}

function renderFilterPills() {
  syncStageSelect();
  const container = document.getElementById('dashFilterPills');
  if (!container) return;
  container.innerHTML = '';
  filterChoices().forEach(({ key, label }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dash-filter-pill' + (activeFilter === key ? ' active' : '');
    btn.textContent = label;
    btn.setAttribute('aria-pressed', String(activeFilter === key));
    btn.addEventListener('click', () => {
      activeFilter = key;
      renderFilterPills();
      renderCardsGrid();
      announceCount();
    });
    container.appendChild(btn);
  });
}

function addField(card, svgPath, content) {
  if (!content) return;
  const row = document.createElement('div');
  row.className = 'dash-card-field';
  row.innerHTML = `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${svgPath}</svg>`;
  const span = document.createElement('span');
  span.textContent = content;
  row.appendChild(span);
  card.appendChild(row);
}

function priceCell(label, value) {
  const cell = document.createElement('div');
  const lbl = document.createElement('div');
  lbl.className = 'dash-price-lbl';
  lbl.textContent = label;
  const val = document.createElement('div');
  val.className = 'dash-price-val';
  val.textContent = value;
  cell.appendChild(lbl);
  cell.appendChild(val);
  return cell;
}

// Same write and message as the List's stage dropdown. PostgREST reports
// "0 rows matched" as success, so an empty reply counts as a failure.
async function saveStage(project, stage) {
  const { data, error } = await supabase.from('projects').update({ stage }).eq('id', project.id).select('id');
  if (error || !data || data.length === 0) {
    showErrorToast('Could not update stage — please try again.');
    return false;
  }
  return true;
}

// The redraw after a decline or reopen replaces the card that had focus. Put
// keyboard focus back near it: the same card's button if it is still shown,
// otherwise the card now in its place. Leaves focus alone if it has already
// moved somewhere else.
function refocusAfterStageSave(projectId, place) {
  const active = document.activeElement;
  if (active && active !== document.body && active.isConnected) return;
  const cards = [...document.querySelectorAll('#dashCards .dash-card')];
  const same = cards.find(c => c.dataset.id === projectId);
  const target = same ? same.querySelector('.dash-quote-action') : cards[Math.min(place, cards.length - 1)];
  target?.focus();
}

function renderCard(project, todayKey) {
  const group = stageGroup(project.stage);
  const card = document.createElement('div');
  card.className = `dash-card stage-${group}`;
  card.dataset.id = project.id;
  card.setAttribute('role', 'listitem');
  card.tabIndex = 0;
  card.addEventListener('click', () => openDetailPanel(project));
  card.addEventListener('keydown', (e) => {
    if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDetailPanel(project); }
  });

  const top = document.createElement('div');
  top.className = 'dash-card-top';
  const name = document.createElement('div');
  name.className = 'dash-card-name';
  name.textContent = project.client_name;
  const badge = document.createElement('div');
  badge.className = `dash-card-badge dash-badge-${group}`;
  badge.textContent = stageLabel(project.stage);
  top.appendChild(name);
  top.appendChild(badge);
  card.appendChild(top);

  const dated = firstDatedSubEvent(project.sub_events);
  addField(card, '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>', formatDate(deriveWeddingDate(project.sub_events)));
  addField(card, '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>', dated?.venue);
  addField(card, '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>', project.package_tier);

  // Delivery due: same icon row as the fields above, holding a badge or link.
  const dueLine = document.createElement('span');
  dueLine.className = 'due-line';
  if (fillDueDate(dueLine, project, todayKey)) {
    const dueRow = document.createElement('div');
    dueRow.className = 'dash-card-field';
    dueRow.innerHTML = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
    dueRow.appendChild(dueLine);
    card.appendChild(dueRow);
  }

  const divider = document.createElement('hr');
  divider.className = 'dash-card-divider';
  card.appendChild(divider);

  // Quotes: Quoted. Confirmed work: Agreed, Deposit and Balance left.
  const priceRow = document.createElement('div');
  priceRow.className = 'dash-card-price-row';
  const prices = document.createElement('div');
  prices.className = 'dash-card-prices';
  cardMoney(project).forEach(({ label, amount, paid }) => {
    const cell = priceCell(label, paid ? 'Paid' : amount != null ? formatCurrency(amount) : '—');
    if (paid) cell.querySelector('.dash-price-val').classList.add('dash-price-paid');
    prices.appendChild(cell);
  });
  priceRow.appendChild(prices);
  card.appendChild(priceRow);

  if (isUnconfirmedStage(project.stage)) {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'dash-quote-action';
    action.textContent = project.stage === 'declined' ? 'Reopen quote' : 'Mark as declined';
    // Declining asks first; reopening undoes a decline, so it doesn't. Both
    // save the stage alone, as the List's stage dropdown does.
    action.addEventListener('click', async event => {
      event.stopPropagation();
      const newStage = project.stage === 'declined' ? 'quote_sent' : 'declined';
      if (newStage === 'declined' && !(await confirmStageChange(project, newStage))) return;
      const place = [...document.querySelectorAll('#dashCards .dash-card')].indexOf(card);
      action.disabled = true;
      const saved = await saveStage(project, newStage);
      action.disabled = false;
      if (!saved) return;
      await refreshProjects();
      refocusAfterStageSave(project.id, place);
    });
    card.appendChild(action);
  }
  return card;
}

function renderCardsGrid() {
  const container = document.getElementById('dashCards');
  if (!container) return;
  container.innerHTML = '';

  const matching = lastProjects.filter(matchesFilter).filter(matchesSearch);
  const shown = matching.filter(p => isShownClosedOrOpen(p, activeFilter));
  const todayKey = localDateKey(new Date());

  if (!shown.length) {
    const empty = document.createElement('div');
    empty.className = 'dash-empty';
    if (!lastProjects.length) empty.textContent = 'No projects yet.';
    else if (matching.length) empty.textContent = HIDDEN_CLOSED_MESSAGE;
    else empty.append(...noMatch());
    container.appendChild(empty);
    return;
  }

  sortProjects(shown, orderState().sort, todayKey).forEach(p => container.appendChild(renderCard(p, todayKey)));
}

// Nothing matches the search and/or stage: say what was asked for, and offer
// the way back to every card.
function noMatch() {
  const stage = activeFilter === 'all' ? null : filterLabel();
  const line = document.createElement('p');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dash-empty-action';
  if (stage && searchText) {
    line.textContent = `No projects in ${stage} match “${searchText}”.`;
    button.textContent = 'Clear search and filter';
  } else if (stage) {
    line.textContent = `No projects in ${stage}.`;
    button.textContent = 'Show all stages';
  } else {
    line.textContent = `No projects match “${searchText}”.`;
    button.textContent = 'Clear search';
  }
  button.addEventListener('click', () => {
    const input = document.getElementById('dashSearch');
    const clearedSearch = !!searchText;
    searchText = '';
    if (input) input.value = '';
    activeFilter = 'all';
    renderFilterPills();
    renderCardsGrid();
    announceCount();
    // The button is gone with the message: focus goes to what was cleared.
    if (clearedSearch) input?.focus();
    else document.querySelector('#dashFilterPills .dash-filter-pill')?.focus();
  });
  return [line, button];
}

// Read out how many cards the search or stage leaves (#dashResultCount, a
// status region in index.html). Not on every redraw: a realtime refresh
// would repeat it unasked.
function announceCount() {
  const region = document.getElementById('dashResultCount');
  if (!region) return;
  const n = document.querySelectorAll('#dashCards .dash-card').length;
  region.textContent = n === 0 ? 'No projects shown.' : `${n} project${n === 1 ? '' : 's'} shown.`;
}

function attentionRow(project, metaText) {
  const item = document.createElement('li');
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'dash-attention-row';
  row.addEventListener('click', () => openDetailPanel(project));

  const top = document.createElement('span');
  top.className = 'dash-attention-row-top';
  const name = document.createElement('span');
  name.className = 'dash-attention-name';
  name.textContent = project.client_name;
  const badge = document.createElement('span');
  badge.className = `dash-card-badge dash-badge-${stageGroup(project.stage)}`;
  badge.textContent = stageLabel(project.stage);
  top.appendChild(name);
  top.appendChild(badge);
  row.appendChild(top);

  const meta = document.createElement('span');
  meta.className = 'dash-attention-meta';
  meta.textContent = metaText;
  row.appendChild(meta);

  item.appendChild(row);
  return item;
}

function attentionList({ key, title, rows, emptyText, errorText }) {
  const list = document.createElement('div');
  list.className = 'dash-attention-list';

  const heading = document.createElement('h3');
  heading.className = 'dash-attention-list-title';
  heading.textContent = title;
  if (rows.length) {
    const count = document.createElement('span');
    count.className = 'dash-attention-count';
    count.textContent = String(rows.length);
    heading.appendChild(count);
  }
  list.appendChild(heading);

  if (errorText || !rows.length) {
    const line = document.createElement('p');
    line.className = errorText ? 'dash-attention-empty dash-attention-error' : 'dash-attention-empty';
    line.textContent = errorText || emptyText;
    list.appendChild(line);
    return list;
  }

  const expanded = expandedAttentionLists.has(key);
  const ul = document.createElement('ul');
  ul.className = 'dash-attention-rows';
  (expanded ? rows : rows.slice(0, ATTENTION_ROW_LIMIT))
    .forEach(({ project, meta }) => ul.appendChild(attentionRow(project, meta)));
  list.appendChild(ul);

  if (rows.length > ATTENTION_ROW_LIMIT) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'dash-attention-more';
    more.dataset.list = key;
    more.setAttribute('aria-expanded', String(expanded));
    more.textContent = expanded ? 'Show fewer' : `Show ${rows.length - ATTENTION_ROW_LIMIT} more`;
    more.addEventListener('click', () => {
      if (expanded) expandedAttentionLists.delete(key);
      else expandedAttentionLists.add(key);
      renderAttention();
      // The list is rebuilt, so put focus back on its toggle.
      document.querySelector(`.dash-attention-more[data-list="${key}"]`)?.focus();
    });
    list.appendChild(more);
  }
  return list;
}

// Built from every project, whatever the search box or filter pills say.
function renderAttention() {
  const section = document.getElementById('dashAttention');
  const lists = document.getElementById('dashAttentionLists');
  if (!section || !lists) return;
  // Switching views before the first load would otherwise show "All clear"
  // over data that simply hasn't arrived.
  if (lastStageEntries === undefined) {
    section.hidden = true;
    return;
  }

  const now = new Date();
  const shoots = upcomingShoots(lastProjects, localDateKey(now)).map(({ project, subEvent, date, daysAway }) => ({
    project, meta: `${subEvent.name} · ${formatDate(date)} · ${relativeDayLabel(daysAway)}`,
  }));
  const noDeposit = confirmedWithoutDeposit(lastProjects).map(({ project, date }) => ({
    project, meta: formatDate(date),
  }));
  const stalled = lastStageEntries
    ? stalledInStage(lastProjects, lastStageEntries, now).map(({ project, days, date }) => ({
      // "Event" so the date isn't read as the day it entered the stage.
      project, meta: `${days} days in stage · ${date ? `Event ${formatDate(date)}` : formatDate(date)}`,
    }))
    : [];

  // The phone's fold button says how many projects are in the box.
  const foldValue = document.getElementById('attentionFoldValue');
  if (foldValue) {
    const count = new Set([...shoots, ...noDeposit, ...stalled].map(row => row.project.id)).size;
    foldValue.textContent = count === 0 ? '· All clear' : `· ${count} project${count === 1 ? '' : 's'}`;
  }

  lists.replaceChildren(
    attentionList({
      key: 'shoots', title: `Shoots in the next ${SHOOT_WINDOW_DAYS} days`, rows: shoots,
      emptyText: `No shoots in the next ${SHOOT_WINDOW_DAYS} days`,
    }),
    attentionList({
      key: 'deposit', title: 'Confirmed, no deposit', rows: noDeposit, emptyText: 'All clear',
    }),
    attentionList({
      key: 'stalled', title: `Over ${STALLED_AFTER_DAYS} days in one stage`, rows: stalled, emptyText: 'All clear',
      errorText: lastStageEntries ? null : 'Could not load stage history — please reload the page.',
    }),
  );
  section.hidden = false;
}

// Wired once, not on every render — the search box is static markup in
// index.html (never torn down by renderCardsGrid, which only touches
// #dashCards), so a single listener here is all it ever needs. Rebuilding
// it per-render like the filter pills would blur the input on every
// keystroke.
function wireSearchOnce() {
  if (searchWired) return;
  const input = document.getElementById('dashSearch');
  if (!input) return;
  let countTimer = null;
  input.addEventListener('input', () => {
    searchText = input.value.trim();
    renderCardsGrid();
    // Once typing pauses, not on every key.
    clearTimeout(countTimer);
    countTimer = setTimeout(announceCount, 400);
  });
  searchWired = true;
}

export function renderDashboardView(projects, stageEntries) {
  lastProjects = projects || [];
  lastStageEntries = stageEntries;
  wireSearchOnce();
  const orderHolder = document.getElementById('dashOrderControls');
  if (orderHolder) mountOrderControls(orderHolder, 'dash', renderCardsGrid).sync(lastProjects);
  renderAttention();
  renderFilterPills();
  renderCardsGrid();
}
