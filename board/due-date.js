// The delivery-due line shared by Dashboard cards, Kanban cards and List rows:
// "Due <date>" with a Late / Due soon badge, or a "Set due date" link.
import { formatDate } from './board-utils.js';
import { deliveryDue } from './attention.js';
// Same board.js <-> project-modal.js import cycle as dashboard-view.js and
// list-view.js: safe because openProjectModal is only called from a click
// handler, never while modules are still loading.
import { openProjectModal } from './project-modal.js';

const BADGE_TEXT = { late: 'Late', soon: 'Due soon' };

// Fills `holder` and returns true, or returns false when the project shows
// nothing (quotes, declined, Completed without a date) so the caller can
// leave the line out.
export function fillDueDate(holder, project, todayKey) {
  const due = deliveryDue(project, todayKey);
  if (due.state === 'none') return false;

  if (due.state === 'unset') {
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'due-set-link';
    link.textContent = 'Set due date';
    link.addEventListener('click', async event => {
      // Not the card's or row's own click, which opens the detail panel.
      event.stopPropagation();
      await openProjectModal(project);
      document.getElementById('fExpectedDeliveryDate')?.focus();
    });
    holder.appendChild(link);
    return true;
  }

  const text = document.createElement('span');
  text.className = 'due-date-text';
  text.textContent = `Due ${formatDate(due.date)}`;
  holder.appendChild(text);
  if (BADGE_TEXT[due.state]) {
    const badge = document.createElement('span');
    badge.className = `dash-card-badge dash-badge-${due.state}`;
    badge.textContent = BADGE_TEXT[due.state];
    holder.appendChild(badge);
  }
  return true;
}
