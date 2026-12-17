import { stageLabel } from './board-utils.js';

// Asks before a stage change from the List's stage dropdown, a Kanban drag or
// "Mark as declined", and before a delete in the detail panel, in
// #confirmStageBackdrop (index.html, built like the page's other small
// modals). Resolves true to go ahead; false on Cancel, ×, Escape or a click
// outside the box. Focus starts on Cancel — on some systems an arrow key in a
// closed dropdown already counts as a change — Tab stays inside the box, and
// focus goes back where it was. The box itself takes focus when its title or
// text is clicked (tabindex="-1"), so Escape and Tab still reach the handlers
// below.
let settle = null;

export function confirmStageChange(project, newStage) {
  const declining = newStage === 'declined';
  return askToConfirm({
    title: declining ? 'Mark as declined?' : 'Change stage?',
    text: `Move ${project.client_name} from ${stageLabel(project.stage)} to ${stageLabel(newStage)}?`,
    confirmLabel: declining ? 'Mark as declined' : 'Move',
  });
}

// title: the question, naming the thing; text: what happens; confirmLabel:
// verb + noun ("Delete sub-event"); cancelLabel where "Cancel" would be
// unclear, as when the question is itself about cancelling ("Keep editing").
export function askToConfirm({ title, text, confirmLabel, cancelLabel = 'Cancel' }) {
  if (settle) settle(false);
  const backdrop = document.getElementById('confirmStageBackdrop');
  document.getElementById('confirmStageTitle').textContent = title;
  document.getElementById('confirmStageText').textContent = text;
  document.getElementById('confirmStageOk').textContent = confirmLabel;
  document.getElementById('confirmStageCancel').textContent = cancelLabel;

  const returnFocus = document.activeElement;
  backdrop.classList.add('open');
  document.getElementById('confirmStageCancel').focus();

  return new Promise(resolve => {
    settle = answer => {
      settle = null;
      backdrop.classList.remove('open');
      if (returnFocus?.isConnected && typeof returnFocus.focus === 'function') returnFocus.focus();
      resolve(answer);
    };
  });
}

function answer(value) {
  if (settle) settle(value);
}

function wireConfirmStage() {
  const backdrop = document.getElementById('confirmStageBackdrop');
  if (!backdrop) return;
  document.getElementById('confirmStageOk').addEventListener('click', () => answer(true));
  document.getElementById('confirmStageCancel').addEventListener('click', () => answer(false));
  document.getElementById('confirmStageClose').addEventListener('click', () => answer(false));
  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) answer(false);
  });
  backdrop.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      answer(false);
      return;
    }
    if (e.key !== 'Tab') return;
    const buttons = [...backdrop.querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement);
    const next = e.shiftKey
      ? (at <= 0 ? buttons.length - 1 : at - 1)
      : (at === buttons.length - 1 ? 0 : at + 1);
    e.preventDefault();
    buttons[next].focus();
  });
}

// Module scripts run after the page is parsed, so the markup is there.
wireConfirmStage();
