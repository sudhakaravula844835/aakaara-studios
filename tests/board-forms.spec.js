// The staff board's forms: what was typed is never thrown away without a
// question. On made-up projects; no Supabase (tests/board-fake-supabase.js
// answers every call).
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

function project(id, client_name, stage, extra = {}) {
  return {
    id, client_name, stage,
    quoted_price: 6000, confirmed_price: stage === 'quote_sent' ? null : 6000,
    deposit_amount: 1500, balance_paid: false, package_tier: 'Signature',
    expected_delivery_date: null, created_at: daysAgoIso(30),
    sub_events: [{ id: `${id}-w`, name: 'Wedding', event_date: dayKey(20), venue: null }],
    ...extra,
  };
}

const tables = () => ({
  projects: [project('a', 'Meera & Karthik', 'booked'), project('q', 'Pooja & Arjun', 'quote_sent')],
  sub_events: [],
  comments: [],
  activity_log: [],
});

async function open(page) {
  await installFakeBoard(page, { tables: tables() });
  await page.goto('/board/index.html');
  await expect(page.locator('#dashCards .dash-card')).toHaveCount(2);
}

test.describe('Typed input is kept', () => {
  test('a click outside the project form leaves it open with what was typed', async ({ page }) => {
    await open(page);
    await page.locator('#addProjectBtn').click();
    await page.locator('#fClientName').fill('Half-typed client');

    await page.locator('#projectModalBackdrop').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#projectModalBackdrop')).toHaveClass(/open/);
    await expect(page.locator('#fClientName')).toHaveValue('Half-typed client');
    await expect(page.getByRole('alertdialog')).toBeHidden();
  });

  for (const [how, button] of [['Cancel', '#projectModalCancel'], ['×', '#projectModalClose']]) {
    test(`${how} on the project form asks first when something was typed`, async ({ page }) => {
      await open(page);
      await page.locator('#addProjectBtn').click();
      await page.locator('#fClientName').fill('Half-typed client');

      await page.locator(button).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toContainText('Discard changes?');
      await dialog.getByRole('button', { name: 'Keep editing' }).click();
      await expect(page.locator('#projectModalBackdrop')).toHaveClass(/open/);
      await expect(page.locator('#fClientName')).toHaveValue('Half-typed client');

      await page.locator(button).click();
      await dialog.getByRole('button', { name: 'Discard changes' }).click();
      await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
      await expect(page.locator('#addProjectBtn')).toBeFocused();
    });
  }

  test('Cancel on an untouched project form closes it without a question', async ({ page }) => {
    await open(page);
    await page.locator('#addProjectBtn').click();
    await page.locator('#projectModalCancel').click();
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
    await expect(page.getByRole('alertdialog')).toBeHidden();
  });

  test('Cancel on the event form asks first when something was typed', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('#addSubEventBtn').click();
    await page.locator('#seName').fill('Sangeet');

    await page.locator('#subEventModalCancel').click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Discard changes?');
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.locator('#seName')).toHaveValue('Sangeet');

    await page.locator('#subEventModalClose').click();
    await dialog.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page.locator('#subEventModalBackdrop')).not.toHaveClass(/open/);
    await expect(page.locator('#detailBackdrop')).toHaveClass(/open/);
  });

  test('the Invite Staff form keeps focus and what was typed the same way', async ({ page }) => {
    await open(page);
    await page.locator('#staffToggleBtn').click();
    await page.locator('#inviteStaffBtn').click();
    await expect(page.locator('#iFullName')).toBeFocused();
    await page.locator('#iFullName').fill('Ravi');

    await page.locator('#inviteModalBackdrop').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#inviteModalBackdrop')).toHaveClass(/open/);

    // Tab stays inside: from the last button back to the first control.
    await page.locator('#inviteForm button[type="submit"]').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#inviteModalClose')).toBeFocused();

    await page.keyboard.press('Escape');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Discard changes?');
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.locator('#iFullName')).toHaveValue('Ravi');

    await page.locator('#inviteModalCancel').click();
    await dialog.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page.locator('#inviteModalBackdrop')).not.toHaveClass(/open/);
    await expect(page.locator('#inviteStaffBtn')).toBeFocused();
  });

  test('a stage or delete question still says Cancel', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('#detailDeleteBtn').click();
    await expect(page.getByRole('alertdialog').getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  });
});

test.describe('Errors at the field', () => {
  test('saving an empty new project marks each missing field, says why, and starts on the first', async ({ page }) => {
    await open(page);
    await page.locator('#addProjectBtn').click();
    await page.locator('#projectForm .btn-modal-save').click();

    const name = page.locator('#fClientName');
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAccessibleDescription('Client name is required.');
    await expect(page.locator('#fFirstSubEventName')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#fFirstSubEventDate')).toHaveAccessibleDescription('The first event needs a date.');
    await expect(page.locator('#fConfirmedPrice')).not.toHaveAttribute('aria-invalid', 'true');

    // Typing into a marked field clears its mark.
    await name.fill('Sana & Imran');
    await expect(name).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#fClientNameError')).toHaveText('');
  });

  test('confirming a quote without an agreed price says so under that field, not in a passing message', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="q"]').click();
    await page.locator('#detailEditBtn').click();
    await page.locator('#fProjectStage').selectOption('booked');
    await page.locator('#projectForm .btn-modal-save').click();

    const price = page.locator('#fConfirmedPrice');
    await expect(price).toBeFocused();
    await expect(price).toHaveAttribute('aria-invalid', 'true');
    await expect(price).toHaveAccessibleDescription('Enter the agreed price before confirming this quote.');
    await expect(page.locator('.toast')).toHaveCount(0);
  });

  test('a negative agreed price is marked at the field', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('#detailEditBtn').click();
    await page.locator('#fConfirmedPrice').fill('-5');
    await page.locator('#projectForm .btn-modal-save').click();

    const price = page.locator('#fConfirmedPrice');
    await expect(price).toBeFocused();
    await expect(price).toHaveAccessibleDescription('Enter an agreed price of 0 or more.');
    await expect(page.locator('.toast')).toHaveCount(0);
  });

  test('a blank client name and a missing agreed price are both shown; focus starts at the top', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="q"]').click();
    await page.locator('#detailEditBtn').click();
    await page.locator('#fClientName').fill('');
    await page.locator('#fProjectStage').selectOption('booked');
    await page.locator('#projectForm .btn-modal-save').click();

    await expect(page.locator('#fClientName')).toBeFocused();
    await expect(page.locator('#fClientName')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#fConfirmedPrice')).toHaveAttribute('aria-invalid', 'true');
  });

  test('an event without a name is marked at the field', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('#addSubEventBtn').click();
    await page.locator('#subEventForm button[type="submit"]').click();

    const name = page.locator('#seName');
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAccessibleDescription('Event name is required.');
  });
});

test.describe('Saving an edit', () => {
  const projectWrites = page => page.evaluate(() => (window.__fakeWrites || []).filter(w => w.table === 'projects'));

  test('sends only what was changed, so a stage someone else moved meanwhile stays', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('#detailEditBtn').click();
    await expect(page.locator('#fProjectStage')).toHaveValue('booked');

    // Someone else moves the project on while this form is open.
    await page.evaluate(() => { window.__fakeTables.projects.find(p => p.id === 'a').stage = 'shoot_completed'; });

    await page.locator('#fPackageTier').fill('Heritage');
    await page.locator('#projectForm .btn-modal-save').click();
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);

    expect(await projectWrites(page)).toEqual([
      { table: 'projects', fields: { package_tier: 'Heritage' }, filters: [['id', 'a']] },
    ]);
    expect(await page.evaluate(() => window.__fakeTables.projects.find(p => p.id === 'a').stage)).toBe('shoot_completed');
  });

  test('saving with nothing changed writes nothing to the project', async ({ page }) => {
    await open(page);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('#detailEditBtn').click();
    await page.locator('#projectForm .btn-modal-save').click();
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
    expect(await projectWrites(page)).toEqual([]);
  });
});

test.describe('Editors on the project form', () => {
  const OWNER = { id: 'fake-owner', full_name: 'Test Owner', role: 'owner', active: true, email: 'owner@example.com' };
  const editor = (id, full_name) => ({ id, full_name, role: 'editor', active: true });
  const editors = page => page.getByRole('group', { name: 'Editors' });

  async function openEdit(page, { profiles, errors = {}, assigned = [{ project_id: 'a', editor_id: 'ed1' }] } = {}) {
    await installFakeBoard(page, {
      tables: {
        ...tables(),
        profiles: profiles ?? [OWNER, editor('ed1', 'Ravi Editor'), editor('ed2', 'Sita Editor')],
        project_editors: assigned,
      },
      errors,
    });
    await page.goto('/board/index.html');
    await expect(page.locator('#dashCards .dash-card')).toHaveCount(2);
    await page.locator('.dash-card[data-id="a"]').click();
    await page.locator('#detailEditBtn').click();
    // The form is filled in once the list has drawn (boxes, or its note).
    await expect(page.locator('#fEditorList > *').first()).toBeVisible();
  }

  test('are a checkbox per editor, the assigned ones ticked', async ({ page }) => {
    await openEdit(page);
    await expect(editors(page).getByRole('checkbox', { name: 'Ravi Editor' })).toBeChecked();
    await expect(editors(page).getByRole('checkbox', { name: 'Sita Editor' })).not.toBeChecked();
    await expect(page.locator('#projectForm select[multiple]')).toHaveCount(0);
    // A name, not a field label: normal case, on one line, a small box beside it.
    const row = page.locator('.form-check', { hasText: 'Ravi Editor' });
    await expect(row).toHaveCSS('text-transform', 'none');
    expect((await row.boundingBox()).height).toBeLessThanOrEqual(44);
    expect((await row.getByRole('checkbox').boundingBox()).width).toBeLessThan(24);
  });

  test('ticking one and saving assigns them', async ({ page }) => {
    await openEdit(page);
    await editors(page).getByRole('checkbox', { name: 'Sita Editor' }).check();
    await page.locator('#projectForm .btn-modal-save').click();
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
    const inserts = await page.evaluate(() => (window.__fakeInserts || []).filter(i => i.table === 'project_editors'));
    expect(inserts.flatMap(i => i.rows.map(({ project_id, editor_id }) => ({ project_id, editor_id }))))
      .toEqual([{ project_id: 'a', editor_id: 'ed2' }]);
  });

  const editorDeletes = page => page.evaluate(() => (window.__fakeDeletes || []).filter(d => d.table === 'project_editors'));
  const saveAndClose = async page => {
    await page.locator('#projectForm .btn-modal-save').click();
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
  };

  test('unticking one and saving takes it off', async ({ page }) => {
    await openEdit(page);
    await editors(page).getByRole('checkbox', { name: 'Ravi Editor' }).uncheck();
    await saveAndClose(page);
    expect(await editorDeletes(page)).toHaveLength(1);
  });

  test('saving changes only the boxes you changed: an editor assigned meanwhile stays', async ({ page }) => {
    await openEdit(page);
    // Someone else assigns Sita while this form is open.
    await page.evaluate(() => window.__fakeTables.project_editors.push({ project_id: 'a', editor_id: 'ed2' }));
    await page.locator('#fClientPhone').fill('555 0100');
    await saveAndClose(page);
    expect(await editorDeletes(page)).toEqual([]);
  });

  test('when the editors couldn’t load, saving leaves the assigned ones alone', async ({ page }) => {
    await openEdit(page, { errors: { profiles: 'down' } });
    await page.locator('#fClientPhone').fill('555 0100');
    await saveAndClose(page);
    expect(await editorDeletes(page)).toEqual([]);
  });

  test('a ticked box counts as a change: Cancel asks first', async ({ page }) => {
    await openEdit(page);
    await editors(page).getByRole('checkbox', { name: 'Ravi Editor' }).uncheck();
    await page.locator('#projectForm .btn-modal-cancel').click();
    await expect(page.getByRole('alertdialog')).toContainText('Discard changes?');
  });

  test('with no editors on the team, the list says so', async ({ page }) => {
    // No one assigned: the fake ignores filters, so an assigned editor not on
    // the team would come back as every profile, marked inactive.
    await openEdit(page, { profiles: [OWNER], assigned: [] });
    await expect(editors(page)).toContainText('No editors on the team yet.');
    await expect(editors(page).getByRole('checkbox')).toHaveCount(0);
  });

  test('when staff can’t load, the list says so, not that there are none', async ({ page }) => {
    await openEdit(page, { errors: { profiles: 'down' } });
    await expect(editors(page)).toContainText('Couldn’t load editors.');
    await expect(editors(page)).not.toContainText('No editors on the team yet.');
  });
});
