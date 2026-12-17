import { supabase } from './supabase-client.js';
import {
  validateProjectForm, validateSubEventForm, formatDate, formatCurrency, deriveWeddingDate,
  photoSelectionLabel, synthesizeActivityLine, stageLabel,
  STAGE_COLUMNS, PROJECT_STAGES, isUnconfirmedStage, SUBSTATUS_LABELS, stageIndex,
} from './board-utils.js';
import { cardMoney, localDateKey } from './attention.js';
// due-date.js imports openProjectModal from here: the same kind of cycle as
// board.js's, safe because each side only calls the other from a handler.
import { fillDueDate } from './due-date.js';
import { showErrorToast, showSuccessToast, getCurrentProfile } from './board-shared.js';
import { askToConfirm } from './confirm-stage.js';
import { trackDialog, untrackDialog } from './dialog-focus.js';
import { rememberFormState, closeAsking, showFieldErrors } from './form-guard.js';

// A project's card in the view on screen, for focus to land on when the
// element that opened a dialog was redrawn meanwhile; else the view's button.
function focusTargetFor(projectId) {
  const projectCard = projectId
    ? [...document.querySelectorAll('.view-active [data-id]')].find(el => el.dataset.id === projectId)
    : null;
  return projectCard || document.querySelector('.view-toggle-btn.active');
}
// Circular import: board.js imports openProjectModal/openDetailPanel/etc from
// this module, and this module imports refreshProjects from board.js. Safe
// here because refreshProjects is a hoisted function declaration and is only
// invoked from inside an event handler (after a user submits the form),
// never at module-evaluation time — by then both modules have finished
// initializing.
import { refreshProjects } from './board.js';

async function loadStaffOptions() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, role')
    .in('role', ['pm', 'editor'])
    .eq('active', true)
    .order('full_name', { ascending: true });
  if (error) {
    showErrorToast('Could not load staff for assignment.');
    return { pms: [], editors: [], failed: true };
  }
  return {
    pms: data.filter(p => p.role === 'pm'),
    editors: data.filter(p => p.role === 'editor'),
  };
}

function editorCheckbox(id, label, checked) {
  const row = document.createElement('label');
  row.className = 'form-check';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.name = 'editorIds';
  box.value = id;
  box.checked = checked;
  row.append(box, label);
  return row;
}

function editorListNote(text) {
  const note = document.createElement('p');
  note.className = 'field-note';
  note.textContent = text;
  return note;
}

async function populateAssignmentFields(project) {
  const { pms, editors, failed } = await loadStaffOptions();

  const pmSelect = document.getElementById('fPmId');
  pmSelect.innerHTML = '';
  const unassignedOption = document.createElement('option');
  unassignedOption.value = '';
  unassignedOption.textContent = 'Unassigned';
  pmSelect.appendChild(unassignedOption);
  pms.forEach(pm => {
    const option = document.createElement('option');
    option.value = pm.id;
    option.textContent = pm.full_name;
    if (project && project.pm_id === pm.id) option.selected = true;
    pmSelect.appendChild(option);
  });

  if (project && project.pm_id && !pms.some(pm => pm.id === project.pm_id)) {
    const { data: inactivePm } = await supabase
      .from('profiles')
      .select('id, full_name')
      .eq('id', project.pm_id)
      .single();
    if (inactivePm) {
      const option = document.createElement('option');
      option.value = inactivePm.id;
      option.textContent = `${inactivePm.full_name} (inactive)`;
      option.selected = true;
      pmSelect.appendChild(option);
    }
  }

  let assignedEditorIds = [];
  if (project) {
    const { data } = await supabase.from('project_editors').select('editor_id').eq('project_id', project.id);
    assignedEditorIds = (data || []).map(row => row.editor_id);
  }

  // A checkbox per editor, so picking several needs no Cmd-click.
  const editorList = document.getElementById('fEditorList');
  editorList.replaceChildren(...editors.map(editor =>
    editorCheckbox(editor.id, editor.full_name, assignedEditorIds.includes(editor.id))));

  const activeEditorIds = new Set(editors.map(e => e.id));
  const missingEditorIds = assignedEditorIds.filter(id => !activeEditorIds.has(id));
  if (missingEditorIds.length > 0) {
    const { data: inactiveEditors } = await supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', missingEditorIds);
    (inactiveEditors || []).forEach(editor => {
      editorList.appendChild(editorCheckbox(editor.id, `${editor.full_name} (inactive)`, true));
    });
  }
  if (!editorList.children.length) {
    editorList.appendChild(editorListNote(failed ? 'Couldn’t load editors.' : 'No editors on the team yet.'));
  }
  editorsTickedAtOpen = tickedEditorIds();
}

// The editors ticked when the form opened. Saving changes only the boxes
// ticked or unticked since, like the project's own columns: an editor
// someone else assigned meanwhile, or one the list couldn't show, is left
// alone.
let editorsTickedAtOpen = [];
const tickedEditorIds = () =>
  [...document.querySelectorAll('#fEditorList input[type="checkbox"]:checked')].map(box => box.value);

async function saveEditorAssignments(projectId) {
  const ticked = tickedEditorIds();
  const added = ticked.filter(id => !editorsTickedAtOpen.includes(id));
  const removed = editorsTickedAtOpen.filter(id => !ticked.includes(id));
  if (!added.length && !removed.length) return null;

  const { data: existingRows, error: fetchError } = await supabase
    .from('project_editors')
    .select('editor_id')
    .eq('project_id', projectId);
  if (fetchError) return fetchError;

  // Against what is saved now: no second row for one already there, and no
  // delete for one already gone.
  const existingIds = (existingRows || []).map(row => row.editor_id);
  const toInsert = added.filter(id => !existingIds.includes(id));
  const toRemove = removed.filter(id => existingIds.includes(id));

  if (toInsert.length > 0) {
    const { error: insertError } = await supabase.from('project_editors').insert(
      toInsert.map(editorId => ({ project_id: projectId, editor_id: editorId }))
    );
    if (insertError) return insertError;
  }

  if (toRemove.length > 0) {
    const { error: deleteError } = await supabase
      .from('project_editors')
      .delete()
      .eq('project_id', projectId)
      .in('editor_id', toRemove);
    if (deleteError) return deleteError;
  }

  return null;
}

async function viewProjectDocument(projectId, docType) {
  const path = `${projectId}/${docType}.pdf`;
  const { data, error } = await supabase.storage.from('project-documents').createSignedUrl(path, 300);
  if (error || !data?.signedUrl) {
    showErrorToast('Could not open document — please try again.');
    return;
  }
  window.open(data.signedUrl, '_blank', 'noopener');
}

function renderFileStatus(elementId, project, docType, uploadedAt) {
  const el = document.getElementById(elementId);
  el.textContent = '';
  if (!uploadedAt) {
    el.textContent = 'Not uploaded';
    return;
  }
  el.append(`Uploaded ${formatDate(uploadedAt)}`);
  const viewLink = document.createElement('a');
  viewLink.href = '#';
  viewLink.textContent = 'View';
  viewLink.addEventListener('click', (e) => {
    e.preventDefault();
    viewProjectDocument(project.id, docType);
  });
  el.appendChild(viewLink);
}

async function uploadProjectDocument(projectId, docType, file) {
  const path = `${projectId}/${docType}.pdf`;
  const { error: uploadError } = await supabase.storage
    .from('project-documents')
    .upload(path, file, { upsert: true, contentType: 'application/pdf' });
  if (uploadError) return { error: uploadError };

  const column = docType === 'contract' ? 'contract_uploaded_at' : 'quote_uploaded_at';
  const uploadedAt = new Date().toISOString();
  const { data: updateData, error: updateError } = await supabase
    .from('projects')
    .update({ [column]: uploadedAt })
    .eq('id', projectId)
    .select('id');
  if (updateError) return { error: updateError };
  // PostgREST does not treat "0 rows matched" as an error -- without this
  // check, a stale/deleted/wrong projectId would upload the file to Storage,
  // report success, and silently leave the DB column (and therefore the "Not
  // uploaded" status shown in the modal) unchanged forever.
  if (!updateData || updateData.length === 0) {
    return { error: new Error(`No project row matched id "${projectId}" -- document uploaded to Storage but the database record was not updated.`) };
  }
  return { column, uploadedAt };
}

function trackerStatusText(stageKey, state, project) {
  if (state === 'done') return 'Done';
  if (state === 'waiting') return 'Not started';
  if (stageKey === 'video_editing' && project.video_editing_substatus) {
    return `In progress · ${SUBSTATUS_LABELS[project.video_editing_substatus]}`;
  }
  return 'In progress';
}

function renderProjectTracker(project) {
  const tracker = document.createElement('div');
  tracker.className = 'client-project-tracker';
  tracker.setAttribute('aria-label', 'Project stage tracker');

  if (project.stage === 'declined') {
    tracker.textContent = 'Quote declined · You can reopen it by changing the stage to Quote sent.';
    return tracker;
  }
  const currentIndex = Math.max(stageIndex(project.stage), 0);
  STAGE_COLUMNS.forEach((stage, index) => {
    const item = document.createElement('div');
    const state = index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'waiting';
    item.className = `client-tracker-item client-tracker-${state}`;

    const marker = document.createElement('div');
    marker.className = 'client-tracker-marker';
    marker.textContent = state === 'done' ? '✓' : String(index + 1);
    item.appendChild(marker);

    const copy = document.createElement('div');
    copy.className = 'client-tracker-copy';

    const label = document.createElement('div');
    label.className = 'client-tracker-label';
    label.textContent = stage.label;
    copy.appendChild(label);

    const status = document.createElement('div');
    status.className = 'client-tracker-status';
    status.textContent = trackerStatusText(stage.key, state, project);
    copy.appendChild(status);

    item.appendChild(copy);
    tracker.appendChild(item);
  });

  return tracker;
}

export async function openProjectModal(project) {
  const backdrop = document.getElementById('projectModalBackdrop');
  const form = document.getElementById('projectForm');
  form.reset();
  showFieldErrors(form, {});
  document.getElementById('projectModalTitle').textContent = project ? 'Edit project' : 'New project';
  document.getElementById('projectFormHint').hidden = !!project;
  document.getElementById('firstSubEventSection').hidden = !!project;

  document.getElementById('fId').value = project ? project.id : '';
  const stageSelect = document.getElementById('fProjectStage');
  stageSelect.replaceChildren(...PROJECT_STAGES.map(stage => new Option(stage.label, stage.key)));
  stageSelect.value = project?.stage || 'booked';
  form.dataset.initialStage = project?.stage || 'booked';
  form.dataset.fromQuote = project?.source_quote_id ? 'true' : 'false';
  delete form.dataset.savedProjectId;

  document.getElementById('fClientName').value = project ? project.client_name : '';
  document.getElementById('fClientEmail').value = project ? (project.client_email || '') : '';
  document.getElementById('fClientPhone').value = project ? (project.client_phone || '') : '';
  document.getElementById('fPackageTier').value = project ? (project.package_tier || '') : '';
  document.getElementById('fHoursBooked').value = project ? (project.hours_booked ?? '') : '';
  // A quote's price is the one the client was sent: the board never changes
  // it (readProjectFields leaves it out), and the field says so.
  const fromQuote = !!project?.source_quote_id;
  const quotedPrice = document.getElementById('fQuotedPrice');
  quotedPrice.readOnly = fromQuote;
  document.getElementById('fQuotedPriceNote').hidden = !fromQuote;
  if (fromQuote) quotedPrice.setAttribute('aria-describedby', 'fQuotedPriceNote');
  else quotedPrice.removeAttribute('aria-describedby');
  document.getElementById('fQuotedPrice').value = project ? (project.quoted_price ?? '') : '';
  document.getElementById('fConfirmedPrice').value = project ? (project.confirmed_price ?? '') : '';
  document.getElementById('fDepositAmount').value = project ? (project.deposit_amount ?? '') : '';
  document.getElementById('fBalancePaid').checked = project ? !!project.balance_paid : false;
  document.getElementById('fContractFile').value = '';
  document.getElementById('fQuoteFile').value = '';
  renderFileStatus('fContractStatus', project, 'contract', project?.contract_uploaded_at);
  renderFileStatus('fQuoteStatus', project, 'quote', project?.quote_uploaded_at);
  document.getElementById('fRawDeliveredAt').value = project ? (project.raw_delivered_at || '') : '';
  document.getElementById('fRawDeliveryLink').value = project ? (project.raw_delivery_link || '') : '';
  document.getElementById('fExpectedDeliveryDate').value = project ? (project.expected_delivery_date || '') : '';
  document.getElementById('fFirstSubEventName').value = '';
  document.getElementById('fFirstSubEventDate').value = '';
  document.getElementById('fFirstSubEventVenue').value = '';

  document.getElementById('projectTrackerSection').hidden = !project;
  const trackerContainer = document.getElementById('projectTracker');
  trackerContainer.textContent = '';
  if (project) {
    trackerContainer.appendChild(renderProjectTracker(project));
  }

  await populateAssignmentFields(project);

  rememberFormState(form);
  projectFieldsAtOpen = project ? readProjectFields(form) : null;
  backdrop.classList.add('open');
  trackDialog(backdrop, {
    focus: document.getElementById('fClientName'),
    onEscape: () => closeAsking(form, closeProjectModal),
    fallback: () => focusTargetFor(project?.id),
  });
}

function closeProjectModal() {
  const backdrop = document.getElementById('projectModalBackdrop');
  backdrop.classList.remove('open');
  untrackDialog(backdrop);
}

// The project columns as the form holds them now.
function readProjectFields(form) {
  const fields = {
    stage: document.getElementById('fProjectStage').value,
    client_name: document.getElementById('fClientName').value.trim(),
    client_email: document.getElementById('fClientEmail').value.trim() || null,
    client_phone: document.getElementById('fClientPhone').value.trim() || null,
    package_tier: document.getElementById('fPackageTier').value.trim() || null,
    hours_booked: document.getElementById('fHoursBooked').value ? Number(document.getElementById('fHoursBooked').value) : null,
    quoted_price: document.getElementById('fQuotedPrice').value ? Number(document.getElementById('fQuotedPrice').value) : null,
    confirmed_price: document.getElementById('fConfirmedPrice').value ? Number(document.getElementById('fConfirmedPrice').value) : null,
    deposit_amount: document.getElementById('fDepositAmount').value ? Number(document.getElementById('fDepositAmount').value) : null,
    balance_paid: document.getElementById('fBalancePaid').checked,
    raw_delivered_at: document.getElementById('fRawDeliveredAt').value || null,
    raw_delivery_link: document.getElementById('fRawDeliveryLink').value.trim() || null,
    expected_delivery_date: document.getElementById('fExpectedDeliveryDate').value || null,
    pm_id: document.getElementById('fPmId').value || null,
  };
  if (form.dataset.fromQuote === 'true') delete fields.quoted_price;
  return fields;
}

// What the Edit form held when it opened. Saving an edit sends only the
// columns that differ from it, so a change someone else made meanwhile (a
// stage moved on the Kanban, a price set in the List) isn't put back.
let projectFieldsAtOpen = null;

function changedFields(fields, before) {
  return Object.fromEntries(Object.entries(fields).filter(([key, value]) => !Object.is(value, before[key])));
}

async function handleProjectFormSubmit(e) {
  e.preventDefault();
  const form = document.getElementById('projectForm');
  const fields = readProjectFields(form);
  const editId = document.getElementById('fId').value;
  let priceError = null;
  if (fields.confirmed_price != null && (!Number.isFinite(fields.confirmed_price) || fields.confirmed_price < 0)) {
    priceError = 'Enter an agreed price of 0 or more.';
  } else if (isUnconfirmedStage(form.dataset.initialStage) && !isUnconfirmedStage(fields.stage) && fields.confirmed_price == null) {
    priceError = 'Enter the agreed price before confirming this quote.';
  }

  const firstSubEvent = {
    name: document.getElementById('fFirstSubEventName').value.trim(),
    event_date: document.getElementById('fFirstSubEventDate').value || null,
    venue: document.getElementById('fFirstSubEventVenue').value.trim() || null,
  };

  const { errors } = validateProjectForm(fields, {
    requireDatedSubEvent: !editId,
    subEvents: [firstSubEvent],
  });
  const noErrors = showFieldErrors(form, {
    fClientName: errors.client_name,
    fConfirmedPrice: priceError,
    fFirstSubEventName: errors.first_sub_event_name,
    fFirstSubEventDate: errors.first_sub_event_date,
  });
  if (!noErrors) return;

  // One save at a time: a double-click would otherwise insert the project
  // twice. The button says it is working until the save ends either way.
  const saveButton = form.querySelector('.btn-modal-save');
  const saveLabel = saveButton.textContent;
  saveButton.disabled = true;
  saveButton.textContent = 'Saving…';
  try {
    await saveProject(form, editId, fields, firstSubEvent);
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = saveLabel;
  }
}

async function saveProject(form, editId, fields, firstSubEvent) {
  let projectId = editId;
  let error;
  // A new project whose first event failed is already saved: Save again
  // finishes that project (its id kept on the form) instead of adding another.
  const savedProjectId = editId ? null : form.dataset.savedProjectId;
  const changes = editId ? changedFields(fields, projectFieldsAtOpen || {}) : fields;
  if (editId || savedProjectId) {
    projectId = editId || savedProjectId;
    // An edit that changed none of the project's own columns writes nothing
    // here; its editors and documents (below) may still have changed.
    if (Object.keys(changes).length > 0) {
      const { data: updateData, error: updateError } = await supabase.from('projects').update(changes).eq('id', projectId).select('id');
      // PostgREST does not treat "0 rows matched" as an error -- without this
      // check (same anti-pattern fixed in uploadProjectDocument, 9cf35ad), a
      // stale/deleted project row, or a caller whose own owner/pm access
      // lapsed between opening Edit and clicking Save, would report a
      // successful save while writing nothing.
      error = updateError || ((!updateData || updateData.length === 0)
        ? new Error(`No project row matched id "${projectId}" — edit was not saved.`)
        : null);
    }
  } else {
    const insertResult = await supabase.from('projects').insert(fields).select().single();
    error = insertResult.error;
    projectId = insertResult.data?.id;
    if (!error) form.dataset.savedProjectId = projectId;
  }

  if (error) {
    showErrorToast('Could not save project — please try again.');
    return;
  }

  if (!editId) {
    const { error: subEventError } = await supabase.from('sub_events').insert({
      project_id: projectId,
      ...firstSubEvent,
    });
    if (subEventError) {
      showErrorToast('Project saved, but its first event couldn’t be saved — press Save project to try again.');
      return;
    }
  }

  const assignError = await saveEditorAssignments(projectId);
  if (assignError) {
    showErrorToast('Project saved, but editor assignment could not be updated — please try again.');
  }

  // Collected separately from `fields` because these two columns are set
  // by their own update() calls (after the Storage upload succeeds), not
  // as part of the main project save above.
  const documentUpdates = {};
  const contractFile = document.getElementById('fContractFile').files[0];
  const quoteFile = document.getElementById('fQuoteFile').files[0];
  // Defense in depth: uploadProjectDocument() now catches a wrong/stale
  // projectId server-side (Fix root-caused in the DB layer above), but don't
  // even attempt Storage uploads without a real id to attach them to.
  if ((contractFile || quoteFile) && !projectId) {
    showErrorToast('Project saved, but the project ID could not be determined — documents were not uploaded. Reopen the project and attach them from Edit.');
  } else {
    if (contractFile) {
      const result = await uploadProjectDocument(projectId, 'contract', contractFile);
      if (result.error) showErrorToast('Project saved, but the contract upload failed — please try again.');
      else documentUpdates[result.column] = result.uploadedAt;
    }
    if (quoteFile) {
      const result = await uploadProjectDocument(projectId, 'quote', quoteFile);
      if (result.error) showErrorToast('Project saved, but the quote upload failed — please try again.');
      else documentUpdates[result.column] = result.uploadedAt;
    }
  }

  // If the detail panel is open for the project we just edited, refresh its
  // in-memory snapshot too — otherwise re-opening Edit from the still-open
  // panel (without closing/reopening it) would show stale pre-edit values,
  // even though the save itself succeeded.
  if (editId && currentDetailProject && currentDetailProject.id === editId) {
    currentDetailProject = { ...currentDetailProject, ...changes, ...documentUpdates };
    document.getElementById('detailClientName').textContent = currentDetailProject.client_name;
    renderDetailSummary(currentDetailProject);
  }

  // Don't rely solely on the realtime redraw — if realtime is ever silently
  // down (this exact failure mode happened once before the publication was
  // fixed), a user clicking Save should still see the project appear.
  // refreshProjects() (not just re-rendering) since the underlying data
  // changed and whichever view is active needs the new snapshot. Redrawn
  // before closing, so focus returns to the card as it is now.
  await refreshProjects();
  closeProjectModal();
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('projectForm').addEventListener('submit', handleProjectFormSubmit);
  const projectForm = document.getElementById('projectForm');
  const closeProjectForm = () => closeAsking(projectForm, closeProjectModal);
  document.getElementById('projectModalClose').addEventListener('click', closeProjectForm);
  document.getElementById('projectModalCancel').addEventListener('click', closeProjectForm);
});

// ---- Detail Panel ----

let currentDetailProject = null;

export function getCurrentDetailProjectId() {
  return currentDetailProject?.id ?? null;
}

// Until a project's own events and notes arrive, its panel says Loading —
// never the last project's rows, whose Edit and Delete would act on them.
function showDetailLoading() {
  [['subEventsTimeline', 'timeline-empty'], ['activityFeed', 'feed-empty']].forEach(([id, className]) => {
    const line = document.createElement('div');
    line.className = className;
    line.textContent = 'Loading…';
    const container = document.getElementById(id);
    container.replaceChildren(line);
    container.setAttribute('aria-busy', 'true');
  });
}

// The panel's first lines: what the card shows, so nobody has to close the
// panel or open Edit to see where a project stands.
function renderDetailSummary(project) {
  const list = document.getElementById('detailSummary');
  list.replaceChildren();
  const add = (term, value) => {
    if (value == null || value === '') return;
    const item = document.createElement('div');
    item.className = 'detail-summary-item';
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    if (value instanceof Node) dd.appendChild(value);
    else dd.textContent = value;
    item.append(dt, dd);
    list.appendChild(item);
  };
  add('Stage', stageLabel(project.stage));
  add('Event date', formatDate(deriveWeddingDate(project.sub_events)));
  add('Package', project.package_tier);
  const due = document.createElement('span');
  due.className = 'due-line';
  if (fillDueDate(due, project, localDateKey(new Date()))) add('Delivery', due);
  cardMoney(project).forEach(({ label, amount, paid }) => {
    add(label, paid ? 'Paid' : amount != null ? formatCurrency(amount) : '—');
  });
}

// After the board reloads its projects: the open panel takes the fresh copy
// of its project, so a change made elsewhere (a stage moved on the Kanban,
// another person's edit) shows in it, and Edit opens with current values.
export function syncDetailPanel(projects) {
  if (!currentDetailProject) return;
  const fresh = projects.find(project => project.id === currentDetailProject.id);
  if (!fresh) return;
  currentDetailProject = fresh;
  document.getElementById('detailClientName').textContent = fresh.client_name;
  renderDetailSummary(fresh);
}

export async function openDetailPanel(project) {
  currentDetailProject = project;
  document.getElementById('detailClientName').textContent = project.client_name;
  renderDetailSummary(project);
  showDetailLoading();
  const backdrop = document.getElementById('detailBackdrop');
  backdrop.classList.add('open');
  trackDialog(backdrop, {
    focus: backdrop.querySelector('.detail-panel'),
    onEscape: closeDetailPanel,
    fallback: () => focusTargetFor(project.id),
  });
  await renderSubEventsTimeline();
  await renderActivityFeed();
}

function closeDetailPanel() {
  const backdrop = document.getElementById('detailBackdrop');
  backdrop.classList.remove('open');
  currentDetailProject = null;
  untrackDialog(backdrop);
}

// Asks first in the page's confirmation box, naming the client and what the
// delete takes with it; there is no way back.
async function handleDeleteProjectClick() {
  const project = currentDetailProject;
  if (!project) return;
  const count = project.sub_events?.length ?? 0;
  const events = count === 0 ? '' : count === 1 ? ' its 1 event,' : ` its ${count} events,`;
  const sure = await askToConfirm({
    title: `Delete ${project.client_name}?`,
    text: `This deletes the project with${events} its notes and activity, and any uploaded contract or quote. It can’t be undone.`,
    confirmLabel: 'Delete project',
  });
  if (!sure || currentDetailProject?.id !== project.id) return;

  const btn = document.getElementById('detailDeleteBtn');
  btn.disabled = true;
  try {
    // Sub-events, editors, comments and activity rows cascade in the DB.
    // .select('id') so an RLS-filtered delete (zero rows) is caught, not
    // reported as success.
    const { data, error } = await supabase
      .from('projects')
      .delete()
      .eq('id', project.id)
      .select('id');
    if (error || !data?.length) {
      showErrorToast('Could not delete project — please try again.');
      return;
    }

    // Uploaded PDFs live outside the DB cascade. Best-effort: a leftover file
    // is harmless and only reachable by owner/pm.
    await supabase.storage
      .from('project-documents')
      .remove([`${project.id}/contract.pdf`, `${project.id}/quote.pdf`]);

    // Redrawn first, so the deleted card is gone when focus leaves the panel.
    await refreshProjects();
    closeDetailPanel();
    showSuccessToast(`Deleted ${project.client_name}.`);
  } finally {
    btn.disabled = false;
  }
}

export async function renderSubEventsTimeline() {
  // Capture the project this call is rendering for *before* the await —
  // currentDetailProject may be reassigned (panel closed -> null, or
  // switched to another project) while the fetch below is in flight.
  const requestedProject = currentDetailProject;
  // Bail out immediately if the panel was already closed before this call
  // even started (e.g. openDetailPanel's own earlier `await` yielded, the
  // panel was closed during that gap, and only then did control reach this
  // function) — there's nothing to fetch for and requestedProject.id below
  // would throw on null.
  if (!requestedProject) return;
  const { data: subEvents, error } = await supabase
    .from('sub_events')
    .select('*')
    .eq('project_id', requestedProject.id)
    .order('event_date', { ascending: true, nullsFirst: false });

  // Bail out silently if the panel was closed (currentDetailProject is now
  // null) or switched to a different project while this fetch was pending —
  // touching the DOM/dereferencing currentDetailProject.id here would
  // otherwise throw or paint stale data over a different project's panel.
  if (!currentDetailProject || currentDetailProject.id !== requestedProject.id) return;

  const container = document.getElementById('subEventsTimeline');
  container.innerHTML = '';
  container.removeAttribute('aria-busy');

  if (error) {
    showErrorToast('Could not load events.');
    return;
  }

  if (subEvents.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'timeline-empty';
    empty.textContent = 'No events yet.';
    container.appendChild(empty);
    return;
  }

  subEvents.forEach(se => {
    const item = document.createElement('div');
    item.className = 'timeline-item';

    const dot = document.createElement('div');
    dot.className = 'timeline-dot timeline-dot-' + se.photo_selection_status;
    item.appendChild(dot);

    const content = document.createElement('div');
    content.className = 'timeline-content';

    const name = document.createElement('div');
    name.className = 'timeline-name';
    name.textContent = se.name;
    content.appendChild(name);

    const meta = document.createElement('div');
    meta.className = 'timeline-meta';
    meta.textContent = [formatDate(se.event_date), se.venue].filter(Boolean).join(' · ');
    content.appendChild(meta);

    const selLabel = photoSelectionLabel(se.photo_selected_count, se.photo_total_count);
    if (selLabel) {
      const sel = document.createElement('div');
      sel.className = 'timeline-selection';
      sel.textContent = selLabel;
      content.appendChild(sel);
    }

    if (se.crew) {
      const crew = document.createElement('div');
      crew.className = 'timeline-crew';
      crew.textContent = `Crew: ${se.crew}`;
      content.appendChild(crew);
    }

    const editBtn = document.createElement('button');
    editBtn.className = 'timeline-edit-btn';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => openSubEventModal(se));
    content.appendChild(editBtn);

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'timeline-delete-btn';
    deleteBtn.textContent = 'Delete';
    // Asks first: a delete can't be taken back (songs linked to the
    // sub-event lose that link), and the row holds the client's photo picks.
    deleteBtn.addEventListener('click', async () => {
      const project = currentDetailProject;
      if (!project) return;
      const picks = se.photo_selected_count > 0
        ? ` The client’s photo picks for it (${se.photo_selected_count} of ${se.photo_total_count}) go too.`
        : '';
      const sure = await askToConfirm({
        title: `Delete ${se.name}?`,
        text: `This removes ${se.name} (${[formatDate(se.event_date), se.venue].filter(Boolean).join(' · ')}) from ${project.client_name}.${picks} It can’t be undone.`,
        confirmLabel: 'Delete event',
      });
      if (!sure) return;
      const { error } = await supabase.from('sub_events').delete().eq('id', se.id);
      if (error) {
        showErrorToast('Could not delete event — please try again.');
        return;
      }
      await renderSubEventsTimeline();
      showSuccessToast(`Deleted ${se.name}.`);
      // Its row is gone; the section's own button is the nearest place.
      document.getElementById('addSubEventBtn').focus();
    });
    content.appendChild(deleteBtn);

    item.appendChild(content);
    container.appendChild(item);
  });
}

function openSubEventModal(subEvent) {
  document.getElementById('subEventModalTitle').textContent = subEvent ? 'Edit event' : 'New event';
  showFieldErrors(document.getElementById('subEventForm'), {});
  document.getElementById('seId').value = subEvent ? subEvent.id : '';
  document.getElementById('seName').value = subEvent ? subEvent.name : '';
  document.getElementById('seDate').value = subEvent ? (subEvent.event_date || '') : '';
  document.getElementById('seVenue').value = subEvent ? (subEvent.venue || '') : '';
  document.getElementById('seCrew').value = subEvent ? (subEvent.crew || '') : '';
  const form = document.getElementById('subEventForm');
  rememberFormState(form);
  const backdrop = document.getElementById('subEventModalBackdrop');
  backdrop.classList.add('open');
  trackDialog(backdrop, {
    focus: document.getElementById('seName'),
    onEscape: () => closeAsking(form, closeSubEventModal),
    fallback: () => document.getElementById('addSubEventBtn'),
  });
}

function closeSubEventModal() {
  const backdrop = document.getElementById('subEventModalBackdrop');
  backdrop.classList.remove('open');
  untrackDialog(backdrop);
}

async function handleSubEventFormSubmit(e) {
  e.preventDefault();
  // Guard for symmetry/defense-in-depth with renderSubEventsTimeline's and
  // renderActivityFeed's currentDetailProject checks (Task 5). Currently
  // unreachable in practice — the sub-event modal sits above the detail
  // panel with no way to close the panel while this modal is open — but if
  // that ever changes, currentDetailProject could be null here.
  if (!currentDetailProject) return;
  const fields = {
    project_id: currentDetailProject.id,
    name: document.getElementById('seName').value.trim(),
    event_date: document.getElementById('seDate').value || null,
    venue: document.getElementById('seVenue').value.trim() || null,
    crew: document.getElementById('seCrew').value.trim() || null,
  };

  const { errors } = validateSubEventForm(fields);
  if (!showFieldErrors(document.getElementById('subEventForm'), { seName: errors.name })) return;

  const editId = document.getElementById('seId').value;

  let error;
  if (editId) {
    const { data, error: updateError } = await supabase.from('sub_events').update(fields).eq('id', editId).select('id');
    // Same no-op-update safety as the main project save above: a 0-row
    // match (stale sub-event, or a lapsed-access caller) is not an error
    // PostgREST will report on its own.
    error = updateError || ((!data || data.length === 0)
      ? new Error(`No sub-event row matched id "${editId}" — edit was not saved.`)
      : null);
  } else {
    ({ error } = await supabase.from('sub_events').insert(fields));
  }

  if (error) {
    showErrorToast('Could not save event — please try again.');
    return;
  }

  // Redrawn before closing: an Edit button that opened this is replaced.
  await renderSubEventsTimeline();
  closeSubEventModal();
}

async function copyClientLink() {
  if (!currentDetailProject) return;

  const { data, error } = await supabase
    .from('projects')
    .select('client_access_token')
    .eq('id', currentDetailProject.id)
    .single();

  if (error || !data) {
    showErrorToast('Could not copy link.');
    return;
  }

  const url = `https://aakaarastudios.com/board/client.html?token=${data.client_access_token}`;

  try {
    await navigator.clipboard.writeText(url);
    showSuccessToast('Client link copied.');
  } catch {
    showErrorToast('Could not copy link.');
  }
}


document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('detailCopyLinkBtn').addEventListener('click', copyClientLink);
  document.getElementById('detailClose').addEventListener('click', closeDetailPanel);
  document.getElementById('detailEditBtn').addEventListener('click', () => openProjectModal(currentDetailProject));
  document.getElementById('detailDeleteBtn').addEventListener('click', handleDeleteProjectClick);
  document.getElementById('detailBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'detailBackdrop') closeDetailPanel();
  });
  document.getElementById('addSubEventBtn').addEventListener('click', () => openSubEventModal(null));
  document.getElementById('subEventForm').addEventListener('submit', handleSubEventFormSubmit);
  const subEventForm = document.getElementById('subEventForm');
  const closeSubEventForm = () => closeAsking(subEventForm, closeSubEventModal);
  document.getElementById('subEventModalClose').addEventListener('click', closeSubEventForm);
  document.getElementById('subEventModalCancel').addEventListener('click', closeSubEventForm);
});

// ---- Activity & Comments Feed ----

export async function renderActivityFeed() {
  // Same guard as renderSubEventsTimeline: capture the project before the
  // await, since currentDetailProject can change (or become null) while
  // these two fetches are in flight.
  const requestedProject = currentDetailProject;
  // Bail out immediately if the panel was already closed before this call
  // started — this is the primary reported race: openDetailPanel's
  // `await renderSubEventsTimeline()` yields, the panel is closed during
  // that gap, and only then does `await renderActivityFeed()` run, with
  // currentDetailProject already null before its own fetch ever begins.
  if (!requestedProject) return;
  const [{ data: comments, error: commentsError }, { data: activity, error: activityError }] = await Promise.all([
    supabase.from('comments').select('*').eq('project_id', requestedProject.id).order('created_at', { ascending: true }),
    supabase.from('activity_log').select('*').eq('project_id', requestedProject.id).order('created_at', { ascending: true }),
  ]);

  if (!currentDetailProject || currentDetailProject.id !== requestedProject.id) return;

  const container = document.getElementById('activityFeed');
  container.innerHTML = '';
  container.removeAttribute('aria-busy');

  if (commentsError || activityError) {
    showErrorToast('Could not load activity.');
    return;
  }

  const entries = [
    ...comments.map(c => ({ type: 'comment', created_at: c.created_at, data: c })),
    ...activity.map(a => ({ type: 'activity', created_at: a.created_at, data: a })),
  ].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'feed-empty';
    empty.textContent = 'No comments yet.';
    container.appendChild(empty);
    return;
  }

  entries.forEach(entry => {
    const row = document.createElement('div');

    if (entry.type === 'comment') {
      row.className = 'feed-row feed-row-comment';

      const avatar = document.createElement('div');
      avatar.className = 'feed-avatar';
      avatar.textContent = (entry.data.author_label || '?').charAt(0).toUpperCase();
      row.appendChild(avatar);

      const content = document.createElement('div');
      content.className = 'feed-content';

      const authorLine = document.createElement('div');
      authorLine.className = 'feed-author-line';

      const authorName = document.createElement('span');
      authorName.className = 'feed-author-name';
      authorName.textContent = entry.data.author_label || '?';
      authorLine.appendChild(authorName);

      if (entry.data.internal) {
        const tag = document.createElement('span');
        tag.className = 'feed-internal-tag';
        tag.textContent = 'Hidden from client';
        authorLine.appendChild(tag);
      }
      content.appendChild(authorLine);

      const body = document.createElement('div');
      body.className = 'feed-body';
      body.textContent = entry.data.body;
      content.appendChild(body);

      row.appendChild(content);
    } else {
      row.className = 'feed-row feed-row-activity';

      const marker = document.createElement('div');
      marker.className = 'feed-marker';
      row.appendChild(marker);

      const text = document.createElement('div');
      text.className = 'feed-activity-text';
      text.textContent = synthesizeActivityLine(entry.data);
      row.appendChild(text);
    }

    container.appendChild(row);
  });
}

async function handleCommentSubmit(e) {
  e.preventDefault();
  const body = document.getElementById('commentBody').value.trim();
  if (!body) return;

  const internal = document.getElementById('commentInternal').checked;
  const profile = getCurrentProfile();

  // Defense in depth: the submit button is disabled when the profile fetch
  // fails (see board.js's fetchProfile), but double-check authorship here
  // too so a comment can never be posted under a blank/unknown name.
  if (!profile.full_name) {
    showErrorToast('Couldn’t load your profile, so notes are off.');
    return;
  }

  const { error } = await supabase.from('comments').insert({
    project_id: currentDetailProject.id,
    author_role: profile.role,
    author_label: profile.full_name,
    body,
    internal,
  });

  if (error) {
    showErrorToast('Could not post comment — please try again.');
    return;
  }

  document.getElementById('commentBody').value = '';
  document.getElementById('commentInternal').checked = true;
  await renderActivityFeed();
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('commentForm').addEventListener('submit', handleCommentSubmit);
});
