// The staff board's view buttons (Dashboard, Kanban, List, Calendar, Staff):
// they say which view is on, and the view lives in the address, so reload,
// a shared link and Back land on it. On made-up projects; no Supabase
// (tests/board-fake-supabase.js answers every call).
import { test, expect } from '@playwright/test';
import { installFakeBoard, dayKey, daysAgoIso } from './board-fake-supabase.js';

const projects = () => [{
  id: 'a', client_name: 'Meera & Karthik', stage: 'booked',
  quoted_price: 6000, confirmed_price: 6000, deposit_amount: 1500, balance_paid: false,
  package_tier: 'Signature', expected_delivery_date: null, created_at: daysAgoIso(30),
  sub_events: [{ id: 'a-w', name: 'Wedding', event_date: dayKey(20), venue: null }],
}];

const viewButton = (page, name) => page.locator('#viewToggle').getByRole('button', { name, exact: true });
const CONTAINERS = {
  Dashboard: '#dashboardViewContainer', Kanban: '#boardColumns', List: '#listViewContainer',
  Calendar: '#calendarViewContainer', Staff: '#staffViewContainer',
};

async function expectView(page, name) {
  await expect(page.locator(CONTAINERS[name])).toHaveClass(/view-active/);
  await expect(viewButton(page, name)).toHaveAttribute('aria-pressed', 'true');
  for (const other of Object.keys(CONTAINERS).filter(view => view !== name)) {
    await expect(viewButton(page, other)).toHaveAttribute('aria-pressed', 'false');
  }
}

async function open(page, path = '/board/index.html', tables = { projects: projects() }) {
  await installFakeBoard(page, { tables });
  await page.goto(path);
  await expect(page.locator('main')).not.toHaveAttribute('aria-busy', 'true');
}

test.describe('View buttons', () => {
  test('say which view is on', async ({ page }) => {
    await open(page);
    await expectView(page, 'Dashboard');
    await viewButton(page, 'List').click();
    await expectView(page, 'List');
  });

  test('the view is in the address, so a reload stays on it', async ({ page }) => {
    await open(page);
    await viewButton(page, 'Kanban').click();
    await expect(page).toHaveURL(/[?&]view=kanban\b/);
    await page.reload();
    await expect(page.locator('main')).not.toHaveAttribute('aria-busy', 'true');
    await expectView(page, 'Kanban');
  });

  test('Back goes to the view before', async ({ page }) => {
    await open(page);
    await viewButton(page, 'List').click();
    await viewButton(page, 'Calendar').click();
    await page.goBack();
    await expectView(page, 'List');
    await page.goBack();
    await expectView(page, 'Dashboard');
    await expect(page).not.toHaveURL(/view=/);
  });

  test('a link to a view opens on it; an unknown view opens the Dashboard', async ({ page }) => {
    await open(page, '/board/index.html?view=calendar');
    await expectView(page, 'Calendar');
    await page.goto('/board/index.html?view=nonsense');
    await expect(page.locator('main')).not.toHaveAttribute('aria-busy', 'true');
    await expectView(page, 'Dashboard');
  });

  test('a link to Staff opens the Dashboard for someone who isn’t the owner', async ({ page }) => {
    await open(page, '/board/index.html?view=staff', {
      projects: projects(),
      profiles: [{ id: 'fake-owner', full_name: 'Test PM', role: 'pm', active: true, email: 'pm@example.com' }],
    });
    await expect(page.locator(CONTAINERS.Dashboard)).toHaveClass(/view-active/);
    await expect(page.locator(CONTAINERS.Staff)).not.toHaveClass(/view-active/);
    await expect(page).not.toHaveURL(/view=/);
  });
});
