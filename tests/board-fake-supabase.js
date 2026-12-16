// Runs the staff board (board/index.html) on made-up data: serves a stand-in
// for board/supabase-client.js, so nothing reaches the hosted Supabase
// project (unlike board-desktop/board-mobile.spec.js, which create real
// users). Every read resolves from `tables`; writes resolve as no-ops. Pass
// `errors: { activity_log: 'down' }` to make one table's reads fail, and
// `delays: { projects: 1500 }` to hold one table's replies back (ms).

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
const errors = ${JSON.stringify(errors)};
const delays = ${JSON.stringify(delays)};
const wait = table => new Promise(resolve => setTimeout(resolve, delays[table] || 0));
function query(table) {
  const result = () => errors[table]
    ? { data: null, error: { message: errors[table] } }
    : { data: tables[table] || [], error: null };
  const builder = new Proxy({}, {
    get(_, prop) {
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
