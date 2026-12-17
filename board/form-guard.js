// The board's forms: the project and sub-event forms (project-modal.js) and
// Invite Staff (staff.js).
//
// What was typed is never thrown away without a question. Each form calls
// rememberFormState() once it is filled in on opening, and closes through
// closeAsking() on Escape, Cancel and ×. A click outside a form never closes it.
//
// Errors are shown at the field: a checked field names its error line in
// aria-describedby (index.html), so a screen reader reads the message with
// the field. showFieldErrors() fills those lines, marks the fields
// aria-invalid and moves focus to the first one; typing into a marked field
// clears its mark.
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

function errorLine(input) {
  return (input.getAttribute('aria-describedby') || '').split(/\s+/)
    .map(id => id && document.getElementById(id))
    .find(el => el?.classList.contains('form-error')) || null;
}

// errors: { fieldId: message }; a field left out is cleared. Returns true when
// there are none. With none, focus stays where it is (also used to clear the
// form when it opens).
export function showFieldErrors(form, errors) {
  let first = null;
  for (const input of form.querySelectorAll('[aria-describedby]')) {
    const line = errorLine(input);
    if (!line) continue;
    const message = errors[input.id] || '';
    line.textContent = message;
    if (message) {
      input.setAttribute('aria-invalid', 'true');
      first ??= input;
    } else {
      input.removeAttribute('aria-invalid');
    }
  }
  first?.focus();
  return !first;
}

document.addEventListener('input', (e) => {
  const input = e.target;
  if (input.getAttribute?.('aria-invalid') !== 'true') return;
  input.removeAttribute('aria-invalid');
  const line = errorLine(input);
  if (line) line.textContent = '';
});
