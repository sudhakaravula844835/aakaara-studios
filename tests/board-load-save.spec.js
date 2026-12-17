// The staff board when loading or saving goes wrong: a failed first load is
// said as such (never as "No projects yet"), with a way to try again. On
// made-up projects; no Supabase (tests/board-fake-supabase.js answers every
// call).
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

const projects = () => [
  project('a', 'Meera & Karthik', 'booked'),
  project('q', 'Pooja & Arjun', 'quote_sent'),
];

test.describe('A failed first load', () => {
  test('says the projects could not load, in every view, never "No projects yet"', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects: projects() }, errors: { projects: 'down' } });
    await page.goto('/board/index.html');

    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Couldn’t load projects');
    await expect(alert.getByRole('button', { name: 'Reload projects' })).toBeVisible();

    for (const view of ['Kanban', 'List', 'Calendar', 'Dashboard']) {
      await page.locator('.board-header').getByRole('button', { name: view, exact: true }).click();
      await expect(page.getByRole('alert'), view).toBeVisible();
      await expect(page.locator('main'), view).not.toContainText('No projects');
    }
  });

  test('Reload projects tries again and shows the board once it loads', async ({ page }) => {
    // Replies held back, so the attempt in progress can be seen.
    await installFakeBoard(page, { tables: { projects: projects() }, errors: { projects: 'down' }, delays: { projects: 300 } });
    await page.goto('/board/index.html');
    const reload = page.getByRole('button', { name: 'Reload projects' });
    await expect(reload).toBeVisible();

    // Still down: the button says it is trying, then the message stays.
    await reload.click();
    await expect(page.getByRole('button', { name: 'Reloading…' })).toBeDisabled();
    await expect(reload).toBeEnabled();
    await expect(page.getByRole('alert')).toContainText('Couldn’t load projects');

    await page.evaluate(() => { delete window.__fakeErrors.projects; });
    await reload.click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('#dashCards .dash-card')).toHaveCount(2);
  });
});

test.describe('Saving a new project', () => {
  const inserts = (page, table) => page.evaluate(t => (window.__fakeInserts || []).filter(i => i.table === t), table);

  async function fillNewProject(page) {
    await page.locator('#addProjectBtn').click();
    await expect(page.locator('#projectModalBackdrop')).toHaveClass(/open/);
    await page.locator('#fClientName').fill('Riya & Dev');
    await page.locator('#fFirstSubEventName').fill('Wedding');
    await page.locator('#fFirstSubEventDate').fill(dayKey(60));
  }

  test('a double-click on Save project creates one project and one event', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects: projects() }, delays: { projects: 300 } });
    await page.goto('/board/index.html');
    await fillNewProject(page);

    await page.getByRole('button', { name: 'Save Project' }).dblclick();
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);

    expect(await inserts(page, 'projects')).toHaveLength(1);
    expect(await inserts(page, 'sub_events')).toHaveLength(1);
  });

  test('while saving, the button says Saving… and cannot be pressed', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects: projects() }, delays: { projects: 300 } });
    await page.goto('/board/index.html');
    await fillNewProject(page);

    await page.getByRole('button', { name: 'Save Project' }).click();
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);
  });

  test('when the first event fails, Save again finishes the same project instead of adding another', async ({ page }) => {
    await installFakeBoard(page, { tables: { projects: projects() }, errors: { sub_events: 'down' } });
    await page.goto('/board/index.html');
    await fillNewProject(page);

    await page.getByRole('button', { name: 'Save Project' }).click();
    await expect(page.locator('.toast')).toContainText('Project saved, but its first event');
    await expect(page.locator('#projectModalBackdrop')).toHaveClass(/open/);

    await page.evaluate(() => { delete window.__fakeErrors.sub_events; });
    await page.getByRole('button', { name: 'Save Project' }).click();
    await expect(page.locator('#projectModalBackdrop')).not.toHaveClass(/open/);

    const projectInserts = await inserts(page, 'projects');
    expect(projectInserts).toHaveLength(1);
    const eventInserts = await inserts(page, 'sub_events');
    expect(eventInserts.map(i => i.ok)).toEqual([false, true]);
    expect(eventInserts[1].rows[0].project_id).toBe(projectInserts[0].rows[0].id);
  });
});
