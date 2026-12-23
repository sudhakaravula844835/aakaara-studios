let currentProfile = { full_name: '', role: 'pm' };

export function setCurrentProfile(profile) {
  currentProfile = profile;
}

export function getCurrentProfile() {
  return currentProfile;
}

// How long a success message stays once nobody is reading it. Errors stay
// until they are closed: they say something is still wrong.
const SUCCESS_TOAST_MS = 10000;

// Messages go into #toastContainer, a polite live region in each page's
// HTML, so screen readers read them out. Returns the message element, so
// a caller can take it away once the problem is gone. The same message
// already on screen is returned instead of being shown twice.
function showToast(message, type = 'error', { action } = {}) {
  const container = document.getElementById('toastContainer');
  if (!container) return null;
  const same = [...container.querySelectorAll('.toast')].find(t => t.dataset.message === message);
  if (same) return same;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.dataset.message = message;

  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;
  toast.appendChild(text);

  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-action';
    button.textContent = action.label;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try { await action.onClick(); } finally { button.disabled = false; }
    });
    toast.appendChild(button);
  }

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'toast-dismiss';
  dismiss.setAttribute('aria-label', 'Dismiss message');
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => toast.remove());
  toast.appendChild(dismiss);

  container.appendChild(toast);

  if (type !== 'error') {
    // Held while the pointer is on it or focus is in it; the full time
    // starts again when both have left.
    let timer = null;
    const start = () => { clearTimeout(timer); timer = setTimeout(() => toast.remove(), SUCCESS_TOAST_MS); };
    const hold = () => clearTimeout(timer);
    toast.addEventListener('mouseenter', hold);
    toast.addEventListener('focusin', hold);
    toast.addEventListener('mouseleave', () => { if (!toast.contains(document.activeElement)) start(); });
    toast.addEventListener('focusout', (e) => { if (!toast.contains(e.relatedTarget) && !toast.matches(':hover')) start(); });
    start();
  }
  return toast;
}

export function showErrorToast(message, options) {
  return showToast(message, 'error', options);
}

export function showSuccessToast(message, options) {
  return showToast(message, 'success', options);
}
