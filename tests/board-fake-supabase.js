// Runs the staff board (board/index.html) on made-up data: serves a stand-in
// for board/supabase-client.js, so nothing reaches the hosted Supabase
// project (unlike board-desktop/board-mobile.spec.js, which create real
// users). Every read resolves from `tables` (filters ignored). An
// `.update(fields)` applies to the rows its `.eq()` filters match, replies
// with those rows, and is logged in `window.__fakeWrites`; other writes are
// no-ops. Pass `errors: { activity_log: 'down' }` to make one table fail, and
// `delays: { projects: 1500 }` to hold one table's replies back (ms). The
// errors live in `window.__fakeErrors`, so a spec can mend a table mid-test.

export function dayKey(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

export function daysAgoIso(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

const FAKE_OWNER = { id: 'fake-owner', full_name: 'Test Owner', role: 'owner', active: true, email: 'owner@example.com' };

export async function installFakeBoard(page, { tables = {}, errors = {}, delays = {} } = {}) {
  const allTables = { profiles: [FAKE_OWNER], ...tables };
  const source = `
const tables = ${JSON.stringify(allTables)};
window.__fakeErrors = ${JSON.stringify(errors)};
const delays = ${JSON.stringify(delays)};
const wait = table => new Promise(resolve => setTimeout(resolve, delays[table] || 0));
function query(table) {
  const update = { fields: null, filters: [] };
  const result = () => {
    if (window.__fakeErrors[table]) return { data: null, error: { message: window.__fakeErrors[table] } };
    const rows = tables[table] || [];
    if (!update.fields) return { data: rows, error: null };
    const hit = rows.filter(row => update.filters.every(([column, value]) => row[column] === value));
    hit.forEach(row => Object.assign(row, update.fields));
    (window.__fakeWrites = window.__fakeWrites || []).push({ table, fields: update.fields, filters: update.filters });
    return { data: hit, error: null };
  };
  const builder = new Proxy({}, {
    get(_, prop) {
      if (prop === 'update') return fields => { update.fields = fields; return builder; };
      if (prop === 'eq') return (column, value) => { update.filters.push([column, value]); return builder; };
      if (prop === 'then') return (resolve, reject) => wait(table).then(result).then(resolve, reject);
      if (prop === 'single' || prop === 'maybeSingle') {
        return () => wait(table).then(() => {
          const r = result();
          return r.error ? r : { data: r.data[0] ?? null, error: null };
        });
      }
      return () => builder;
    },
  });
  return builder;
}
export const supabase = {
  auth: {
    getSession: async () => ({ data: { session: { user: { id: '${FAKE_OWNER.id}' } } } }),
    getUser: async () => ({ data: { user: { id: '${FAKE_OWNER.id}' } }, error: null }),
    signOut: async () => ({ error: null }),
  },
  from: query,
  rpc: async () => ({ data: null, error: null }),
  channel: () => { const channel = { on: () => channel, subscribe: () => channel }; return channel; },
  removeChannel: () => {},
  storage: { from: () => ({ upload: async () => ({ error: null }), createSignedUrl: async () => ({ data: null, error: null }) }) },
};
`;
  await page.route('**/board/supabase-client.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: source,
  }));
}
