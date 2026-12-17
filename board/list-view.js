import { supabase } from './supabase-client.js';
import {
  PROJECT_STAGES, isUnconfirmedStage, SUBSTATUS_LABELS, formatDate, formatCurrency, deriveWeddingDate,
  compareProjectsByField, progressSegments,
} from './board-utils.js';
import { showErrorToast } from './board-shared.js';
// Circular import: board.js imports renderListView from this module, and
// this module imports openDetailPanel from project-modal.js and
// refreshProjects from board.js — same board.js <-> project-modal.js cycle
// documented in project-modal.js's own import comment, now with this file
// as a third participant. Safe here because openDetailPanel is only invoked
// from inside a row click handler (never at module-eval time), and
// refreshProjects is a hoisted function declaration only invoked from
// inside the stage <select>'s change handler below. A future top-level call
// to either in this file (e.g. outside an event handler) would be a real
// hazard — a TDZ error at page load — so watch for that.
import { openDetailPanel, openProjectModal } from './project-modal.js';
import { refreshProjects } from './board.js';
import {
  localDateKey, compareDueDates, sortProjects, balanceDue, balanceLeft,
} from './attention.js';
import { fillDueDate } from './due-date.js';
import { confirmStageChange } from './confirm-stage.js';
import {
  orderState, onSortChange, mountOrderControls, isShownClosedOrOpen, HIDDEN_CLOSED_MESSAGE,
} from './order-controls.js';

// A column-heading sort, on top of the "Sort by" menu's order until the menu
// changes again (in either view).
let sortState = { column: null, direction: 1 };
let lastListProjects = [];
let orderWired = false;

// board-utils.js's compareProjectsByField is shared with the editor and
// client pages, so the List-only "Delivery due" and "Balance left" columns
// sort here. Quotes and paid balances count as nothing left.
function compareRows(a, b, column) {
  if (column === 'due') return compareDueDates(a, b);
  if (column === 'balance') {
    return balanceDue(a) - balanceDue(b) || compareProjectsByField(a, b, 'client_name');
  }
  return compareProjectsByField(a, b, column);
}

export function renderListView(projects) {
  lastListProjects = projects || [];
  if (!orderWired) {
    onSortChange(() => { sortState = { column: null, direction: 1 }; });
    orderWired = true;
  }
  const orderHolder = document.getElementById('listOrderControls');
  if (orderHolder) {
    mountOrderControls(orderHolder, 'list', () => renderListView(lastListProjects)).sync(lastListProjects);
  }

  const container = document.getElementById('listTableWrap');
  container.innerHTML = '';

  const columns = [
    { key: 'client_name', label: 'Client Name' },
    { key: 'date', label: 'Date' },
    { key: 'due', label: 'Delivery due' },
    { key: 'package_tier', label: 'Package Tier' },
    { key: 'stage', label: 'Stage' },
    { key: 'progress', label: 'Progress' },
    { key: 'balance', label: 'Balance left' },
  ];

  const table = document.createElement('table');
  table.className = 'list-table';

  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  columns.forEach(col => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.className = 'list-th-sortable';
    const isActive = sortState.column === col.key;
    th.setAttribute('aria-sort', isActive ? (sortState.direction === 1 ? 'ascending' : 'descending') : 'none');
    if (isActive) th.classList.add('list-table-th-active');
    // A button, so the heading sorts from the keyboard too; the arrow is
    // decoration — aria-sort on the heading says the order.
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'list-sort-btn';
    button.textContent = col.label;
    if (isActive) {
      const arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = sortState.direction === 1 ? ' ▲' : ' ▼';
      button.appendChild(arrow);
    }
    button.addEventListener('click', () => {
      if (sortState.column === col.key) {
        sortState = { column: col.key, direction: sortState.direction * -1 };
      } else {
        sortState = { column: col.key, direction: 1 };
      }
      renderListView(lastListProjects);
      // The table is rebuilt: put focus back on this heading's new button.
      document.querySelector(`#listTableWrap th:nth-child(${columns.indexOf(col) + 1}) .list-sort-btn`)?.focus();
    });
    th.appendChild(button);
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  const todayKey = localDateKey(new Date());
  const shown = lastListProjects.filter(p => isShownClosedOrOpen(p));
  const sorted = sortState.column
    ? [...shown].sort((a, b) => sortState.direction * compareRows(a, b, sortState.column))
    : sortProjects(shown, orderState().sort, todayKey);

  if (sorted.length === 0) {
    const emptyRow = document.createElement('tr');
    const emptyCell = document.createElement('td');
    emptyCell.colSpan = columns.length;
    emptyCell.className = 'list-empty';
    emptyCell.textContent = lastListProjects.length ? HIDDEN_CLOSED_MESSAGE : 'No projects yet.';
    emptyRow.appendChild(emptyCell);
    tbody.appendChild(emptyRow);
  } else {
    sorted.forEach(project => tbody.appendChild(renderListRow(project, todayKey)));
  }
  table.appendChild(tbody);
  container.appendChild(table);
}

function renderListRow(project, todayKey) {
  const row = document.createElement('tr');
  row.className = 'list-row';
  row.addEventListener('click', () => openDetailPanel(project));

  // The client's name is a button, so the row opens from the keyboard too
  // (Tab to it, Enter or Space). Its click bubbles to the row's own handler
  // above, which opens the panel; data-id lets focus come back to it after
  // a redraw (project-modal.js focusTargetFor).
  const nameCell = document.createElement('td');
  const nameButton = document.createElement('button');
  nameButton.type = 'button';
  nameButton.className = 'list-name-btn';
  nameButton.dataset.id = project.id;
  nameButton.textContent = project.client_name;
  nameCell.appendChild(nameButton);
  row.appendChild(nameCell);

  const dateCell = document.createElement('td');
  dateCell.className = 'list-date';
  dateCell.textContent = formatDate(deriveWeddingDate(project.sub_events));
  row.appendChild(dateCell);

  const dueCell = document.createElement('td');
  const dueLine = document.createElement('span');
  dueLine.className = 'due-line';
  if (fillDueDate(dueLine, project, todayKey)) dueCell.appendChild(dueLine);
  else dueCell.textContent = '—';
  row.appendChild(dueCell);

  const tierCell = document.createElement('td');
  tierCell.textContent = project.package_tier || '—';
  row.appendChild(tierCell);

  const stageCell = document.createElement('td');
  const select = document.createElement('select');
  select.className = 'list-stage-select';
  select.setAttribute('aria-label', `Stage for ${project.client_name}`);
  PROJECT_STAGES.forEach(col => {
    const option = document.createElement('option');
    option.value = col.key;
    option.textContent = col.label;
    if (col.key === project.stage) option.selected = true;
    select.appendChild(option);
  });
  // Stop the click from bubbling to the row (which would open the detail
  // panel) — this covers both opening the native dropdown and selecting an
  // option, since both originate as a click on the select element itself.
  select.addEventListener('click', (e) => e.stopPropagation());
  select.addEventListener('change', async () => {
    const newStage = select.value;
    const previousStage = project.stage;
    if (isUnconfirmedStage(previousStage) && !isUnconfirmedStage(newStage) &&
        (project.confirmed_price == null || !Number.isFinite(Number(project.confirmed_price)) || Number(project.confirmed_price) < 0)) {
      select.value = previousStage;
      showErrorToast('Enter the agreed price before confirming this quote.');
      await openProjectModal(project);
      return;
    }
    if (!(await confirmStageChange(project, newStage))) {
      select.value = previousStage;
      return;
    }
    select.disabled = true;
    const { data, error } = await supabase.from('projects').update({ stage: newStage }).eq('id', project.id).select('id');
    select.disabled = false;
    // PostgREST does not treat "0 rows matched" as an error -- same
    // silent-no-op risk as board.js's handleDrop (see its comment): a
    // caller whose owner/pm access lapsed between page load and this
    // change would otherwise see the dropdown report success while
    // nothing was written.
    if (error || !data || data.length === 0) {
      select.value = previousStage;
      showErrorToast('Could not update stage — please try again.');
      return;
    }
    // Don't rely solely on the realtime redraw — if realtime is ever
    // silently down, a user changing the stage here should still see List
    // (and Kanban) agree with what was just written to the DB. Same pattern
    // as project-modal.js's handleProjectFormSubmit and board.js's
    // handleDrop 3-second safety net.
    await refreshProjects();
  });
  stageCell.appendChild(select);

  if (project.stage === 'video_editing' && project.video_editing_substatus) {
    const sub = document.createElement('span');
    sub.className = 'list-stage-substatus';
    sub.textContent = SUBSTATUS_LABELS[project.video_editing_substatus] || project.video_editing_substatus;
    stageCell.appendChild(sub);
  }

  row.appendChild(stageCell);

  const progressCell = document.createElement('td');
  const progress = progressSegments(project.stage);
  const bar = document.createElement('div');
  bar.className = 'card-progress list-progress';
  for (let i = 0; i < progress.total; i++) {
    const seg = document.createElement('span');
    seg.className = 'card-progress-segment' + (i < progress.filled ? ' filled' : '');
    bar.appendChild(seg);
  }
  progressCell.appendChild(bar);
  row.appendChild(progressCell);

  // Same figure as the Dashboard card's Balance left; "—" for quotes.
  const balanceCell = document.createElement('td');
  const left = balanceLeft(project);
  if (left?.paid) {
    const paid = document.createElement('span');
    paid.className = 'dash-price-paid';
    paid.textContent = 'Paid';
    balanceCell.appendChild(paid);
  } else {
    balanceCell.textContent = left?.amount != null ? formatCurrency(left.amount) : '—';
  }
  row.appendChild(balanceCell);

  return row;
}
