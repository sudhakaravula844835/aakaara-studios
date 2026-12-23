// Keyboard handling shared by the board's dialogs — the detail panel, the
// project form and the sub-event dialog (project-modal.js), and Invite Staff
// (staff.js): focus moves in
// when one opens, Tab stays inside the top one, Escape closes it, and focus
// goes back to what opened it. If that element was redrawn meanwhile (a
// realtime refresh replaces every card), `fallback` names where to go.
//
// The confirmation box (confirm-stage.js) keeps its own keys: its Escape
// stops propagation and its Tab is already handled (defaultPrevented), so
// both are left alone here while it is open on top.
const openDialogs = [];

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), '
  + 'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Call after the dialog is shown. `focus`: the element to start on.
// `onEscape`: closes the dialog (it may ask first). `fallback`: returns an
// element for focus to land on if the opener is gone.
export function trackDialog(backdrop, { focus, onEscape, fallback }) {
  if (!openDialogs.some(dialog => dialog.backdrop === backdrop)) {
    openDialogs.push({ backdrop, onEscape, fallback, returnFocus: document.activeElement });
  }
  focus?.focus();
}

// Call when the dialog closes, however it closes.
export function untrackDialog(backdrop) {
  const at = openDialogs.findIndex(dialog => dialog.backdrop === backdrop);
  if (at === -1) return;
  const [dialog] = openDialogs.splice(at, 1);
  const opener = dialog.returnFocus;
  const target = opener?.isConnected && opener !== document.body ? opener : dialog.fallback?.();
  target?.focus();
}

document.addEventListener('keydown', e => {
  const top = openDialogs[openDialogs.length - 1];
  if (!top || e.defaultPrevented) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    top.onEscape();
    return;
  }
  if (e.key !== 'Tab') return;
  const items = [...top.backdrop.querySelectorAll(FOCUSABLE)].filter(el => el.getClientRects().length > 0);
  if (items.length === 0) return;
  const at = items.indexOf(document.activeElement);
  const inside = top.backdrop.contains(document.activeElement);
  // Wrap at either end. On the dialog itself (focused when it opens), Tab
  // already reaches its first control; Shift+Tab would leave, so wrap it.
  const wrap = e.shiftKey ? at <= 0 : at === items.length - 1 || !inside;
  if (wrap) {
    e.preventDefault();
    (e.shiftKey ? items[items.length - 1] : items[0]).focus();
  }
});
