const test = require('node:test');
const assert = require('node:assert/strict');
const MySQLSessionStore = require('../src/session-store');

function createPool() {
  const rows = new Map();
  return {
    rows,
    async execute(sql, values) {
      if (sql.startsWith('INSERT INTO app_sessions')) {
        rows.set(values[0], { expires_at: values[1], session_data: values[2] });
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('SELECT session_data')) {
        const row = rows.get(values[0]);
        return [[row ? { ...row } : undefined].filter(Boolean)];
      }
      if (sql.startsWith('UPDATE app_sessions')) {
        const row = rows.get(values[1]);
        if (row) row.expires_at = values[0];
        return [{ affectedRows: row ? 1 : 0 }];
      }
      if (sql.startsWith('DELETE FROM app_sessions')) {
        rows.delete(values[0]);
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  };
}

function callStore(store, method, ...args) {
  return new Promise((resolve, reject) => {
    store[method](...args, (error, value) => error ? reject(error) : resolve(value));
  });
}

test('stores, reads, touches, and destroys a session', async () => {
  const pool = createPool();
  const store = new MySQLSessionStore(pool);
  const sessionData = { user: { institutionId: 7 }, cookie: { expires: new Date(Date.now() + 60_000).toISOString() } };

  await callStore(store, 'set', 'session-1', sessionData);
  assert.deepEqual(await callStore(store, 'get', 'session-1'), sessionData);

  await callStore(store, 'touch', 'session-1', { cookie: { expires: new Date(Date.now() + 120_000).toISOString() } });
  assert.ok(pool.rows.get('session-1').expires_at > Date.now());

  await callStore(store, 'destroy', 'session-1');
  assert.equal(await callStore(store, 'get', 'session-1'), null);
});

test('does not return expired sessions', async () => {
  const pool = createPool();
  const store = new MySQLSessionStore(pool);
  pool.rows.set('expired', { expires_at: Date.now() - 1, session_data: '{}' });

  assert.equal(await callStore(store, 'get', 'expired'), null);
  assert.equal(pool.rows.has('expired'), false);
});
