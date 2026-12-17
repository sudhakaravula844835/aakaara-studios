// The "Sort by" menu and the "Show completed & declined" switch, in both the
// Dashboard and List toolbars. One setting for both views, so a choice made
// on one carries to the other; it resets on reload (What's next, closed
// projects hidden).
import { SORT_OPTIONS, isClosedStage } from './attention.js';

const state = { sort: 'next', showClosed: false };
const sortListeners = new Set();
const mounted = new Map();

export function orderState() {
  return state;
}

// Runs whenever the sort menu changes, in either view.
export function onSortChange(listener) {
  sortListeners.add(listener);
}

// Builds the controls into `holder` once and returns { sync(projects) },
// which puts the shared setting and the hidden count back on them.
export function mountOrderControls(holder, idPrefix, rerender) {
  if (mounted.has(holder)) return mounted.get(holder);

  const sortWrap = document.createElement('div');
  sortWrap.className = 'order-sort';
  const sortLabel = document.createElement('label');
  sortLabel.htmlFor = `${idPrefix}Sort`;
  sortLabel.textContent = 'Sort by';
  const select = document.createElement('select');
  select.id = `${idPrefix}Sort`;
  select.className = 'order-sort-select';
  SORT_OPTIONS.forEach(option => select.appendChild(new Option(option.label, option.key)));
  select.addEventListener('change', () => {
    state.sort = select.value;
    sortListeners.forEach(listener => listener());
    rerender();
  });
  sortWrap.append(sortLabel, select);

  const toggle = document.createElement('label');
  toggle.className = 'order-closed-toggle';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = `${idPrefix}ShowClosed`;
  checkbox.addEventListener('change', () => {
    state.showClosed = checkbox.checked;
    rerender();
  });
  const toggleText = document.createElement('span');
  toggle.append(checkbox, toggleText);

  holder.append(sortWrap, toggle);

  const controls = {
    sync(projects) {
      select.value = state.sort;
      checkbox.checked = state.showClosed;
      const closed = (projects || []).filter(p => isClosedStage(p.stage)).length;
      toggleText.textContent = `Show completed & declined (${closed})`;
    },
  };
  mounted.set(holder, controls);
  return controls;
}

// Hidden while the switch is off, unless the Dashboard's own stage filter
// asks for that stage.
export function isShownClosedOrOpen(project, activeStageFilter = null) {
  return state.showClosed || !isClosedStage(project.stage) || activeStageFilter === project.stage;
}

export const HIDDEN_CLOSED_MESSAGE = 'No open projects here. Turn on “Show completed & declined” to see the rest.';
