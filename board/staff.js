import { supabase } from './supabase-client.js';
import { showErrorToast } from './board-shared.js';
import { trackDialog, untrackDialog } from './dialog-focus.js';
import { rememberFormState, closeAsking } from './form-guard.js';

// A line in place of the staff table: while it loads, or when it couldn't.
function staffState(text, retry) {
  const block = document.createElement('div');
  block.className = 'staff-state';
  const line = document.createElement('p');
  line.textContent = text;
  block.appendChild(line);
  if (retry) {
    block.setAttribute('role', 'alert');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn-modal-save';
    button.textContent = 'Try again';
    button.addEventListener('click', retry);
    block.appendChild(button);
  }
  return block;
}

export async function renderStaffView() {
  const wrap = document.getElementById('staffTableWrap');
  const hasTable = () => !!wrap.querySelector('table');
  if (!hasTable()) wrap.replaceChildren(staffState('Loading staff…'));
  wrap.setAttribute('aria-busy', 'true');

  const [{ data: staffData, error }, { data: userData }] = await Promise.all([
    supabase.from('profiles').select('id, full_name, email, role, active').order('full_name', { ascending: true }),
    supabase.auth.getUser(),
  ]);
  wrap.removeAttribute('aria-busy');

  if (error) {
    // A table already shown stays as it was (a failed refetch must not wipe
    // a correct render, e.g. right after a change); with none yet, the
    // view says it couldn't load, never "No staff yet".
    if (hasTable()) {
      showErrorToast('Couldn’t refresh staff. The list shows what it had.', {
        action: { label: 'Try again', onClick: renderStaffView },
      });
    } else {
      wrap.replaceChildren(staffState('Couldn’t load staff.', () => renderStaffView()));
    }
    return;
  }

  wrap.innerHTML = '';

  const currentUserId = userData.user?.id;

  const table = document.createElement('table');
  table.className = 'list-table staff-table';

  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  ['Name', 'Email', 'Role', 'Status'].forEach(label => {
    const th = document.createElement('th');
    th.textContent = label;
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  if (staffData.length === 0) {
    const emptyRow = document.createElement('tr');
    const emptyCell = document.createElement('td');
    emptyCell.colSpan = 4;
    emptyCell.className = 'list-empty';
    emptyCell.textContent = 'No staff yet.';
    emptyRow.appendChild(emptyCell);
    tbody.appendChild(emptyRow);
  } else {
    staffData.forEach(staff => tbody.appendChild(renderStaffRow(staff, currentUserId)));
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
}

function renderStaffRow(staff, currentUserId) {
  const row = document.createElement('tr');
  row.className = 'list-row staff-row';

  const isSelf = staff.id === currentUserId;
  const isOwnerRow = staff.role === 'owner';

  const nameCell = document.createElement('td');
  nameCell.textContent = staff.full_name;
  row.appendChild(nameCell);

  const emailCell = document.createElement('td');
  emailCell.textContent = staff.email;
  row.appendChild(emailCell);

  const roleCell = document.createElement('td');
  if (isOwnerRow || isSelf) {
    roleCell.textContent = staff.role === 'owner' ? 'Owner' : (staff.role === 'pm' ? 'PM' : 'Editor');
  } else {
    const select = document.createElement('select');
    select.className = 'list-stage-select';
    [['pm', 'PM'], ['editor', 'Editor']].forEach(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      if (value === staff.role) option.selected = true;
      select.appendChild(option);
    });
    select.addEventListener('change', async () => {
      const newRole = select.value;
      const previousRole = staff.role;
      select.disabled = true;
      const { data, error } = await supabase.from('profiles').update({ role: newRole }).eq('id', staff.id).select('id');
      select.disabled = false;
      // PostgREST does not treat "0 rows matched" as an error -- without this
      // check, a caller whose own owner access lapsed between page load and
      // this click (e.g. deactivated by another Owner in another tab) would
      // have the update silently excluded by RLS while the dropdown reports
      // success, leaving the target's role unchanged with no error shown.
      if (error || !data || data.length === 0) {
        select.value = previousRole;
        showErrorToast('Could not update role — please try again.');
        return;
      }
      await renderStaffView();
    });
    roleCell.appendChild(select);
  }
  row.appendChild(roleCell);

  const statusCell = document.createElement('td');
  const statusBadge = document.createElement('span');
  statusBadge.className = 'staff-status-badge' + (staff.active ? ' staff-status-active' : ' staff-status-inactive');
  statusBadge.textContent = staff.active ? 'Active' : 'Deactivated';
  statusCell.appendChild(statusBadge);

  if (!isOwnerRow && !isSelf) {
    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'staff-status-toggle';
    toggleBtn.textContent = staff.active ? 'Deactivate' : 'Reactivate';
    toggleBtn.addEventListener('click', async () => {
      toggleBtn.disabled = true;
      const { data, error } = await supabase.from('profiles').update({ active: !staff.active }).eq('id', staff.id).select('id');
      toggleBtn.disabled = false;
      // Same silent-no-op risk as the role-change handler above, but higher
      // stakes here: a "Deactivate" click that reports success while the
      // target stays active is an access-control gap, not just stale UI.
      if (error || !data || data.length === 0) {
        showErrorToast('Could not update status — please try again.');
        return;
      }
      await renderStaffView();
    });
    statusCell.appendChild(toggleBtn);
  }
  row.appendChild(statusCell);

  return row;
}

function openInviteModal() {
  const form = document.getElementById('inviteForm');
  form.reset();
  rememberFormState(form);
  document.getElementById('inviteError').textContent = '';
  const backdrop = document.getElementById('inviteModalBackdrop');
  backdrop.classList.add('open');
  trackDialog(backdrop, {
    focus: document.getElementById('iFullName'),
    onEscape: () => closeAsking(form, closeInviteModal),
    fallback: () => document.getElementById('inviteStaffBtn'),
  });
}

function closeInviteModal() {
  const backdrop = document.getElementById('inviteModalBackdrop');
  backdrop.classList.remove('open');
  untrackDialog(backdrop);
}

async function handleInviteFormSubmit(e) {
  e.preventDefault();
  const errorEl = document.getElementById('inviteError');
  errorEl.textContent = '';

  const fullName = document.getElementById('iFullName').value.trim();
  const email = document.getElementById('iEmail').value.trim();
  const role = document.getElementById('iRole').value;

  if (!fullName || !email) {
    errorEl.textContent = 'Name and email are required.';
    return;
  }

  const submitBtn = document.querySelector('#inviteForm button[type="submit"]');
  submitBtn.disabled = true;

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    submitBtn.disabled = false;
    errorEl.textContent = 'Your session has expired — please log in again.';
    return;
  }

  try {
    const res = await fetch('/board/api/invite-staff', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ email, full_name: fullName, role }),
    });
    const json = await res.json();
    submitBtn.disabled = false;

    if (!res.ok) {
      errorEl.textContent = json.error || 'Could not send invite — please try again.';
      return;
    }

    closeInviteModal();
    await renderStaffView();
  } catch {
    submitBtn.disabled = false;
    errorEl.textContent = 'Could not reach the server — please try again.';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('inviteStaffBtn').addEventListener('click', openInviteModal);
  document.getElementById('inviteForm').addEventListener('submit', handleInviteFormSubmit);
  const inviteForm = document.getElementById('inviteForm');
  const closeInviteForm = () => closeAsking(inviteForm, closeInviteModal);
  document.getElementById('inviteModalClose').addEventListener('click', closeInviteForm);
  document.getElementById('inviteModalCancel').addEventListener('click', closeInviteForm);
});
