// What was typed into a board form is never thrown away without a question:
// the project and sub-event forms (project-modal.js) and Invite Staff
// (staff.js). Each form calls rememberFormState() once it is filled in on
// opening, and closes through closeAsking() on Escape, Cancel and ×. A click
// outside a form never closes it.
import { askToConfirm } from './confirm-stage.js';

// What a form holds right now, to tell whether anything changed since it opened.
function formSnapshot(form) {
  return [...form.elements].map(el => {
    if (el.type === 'checkbox') return String(el.checked);
    if (el.multiple) return [...el.selectedOptions].map(option => option.value).join(',');
    return el.value ?? '';
  }).join('\u0001');
}

export function rememberFormState(form) {
  form.dataset.snapshot = formSnapshot(form);
}

// Closes the form, but asks first if something changed.
export async function closeAsking(form, close) {
  if (formSnapshot(form) !== form.dataset.snapshot) {
    const discard = await askToConfirm({
      title: 'Discard changes?',
      text: 'What you typed in this form will be lost.',
      confirmLabel: 'Discard changes',
      cancelLabel: 'Keep editing',
    });
    if (!discard) return;
  }
  close();
}
