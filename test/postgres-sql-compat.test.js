const test = require('node:test');
const assert = require('node:assert/strict');
const { parameterize, translateSql, toMysqlResult } = require('../src/db/sql-compat');

test('parameterizes question marks outside SQL strings and comments', () => {
  const sql = "SELECT * FROM users WHERE username = ? AND note = '?' -- ?\nAND is_active = ?";
  assert.equal(
    parameterize(sql),
    "SELECT * FROM users WHERE username = $1 AND note = '?' -- ?\nAND is_active = $2"
  );
});

test('translates inserts to return generated IDs', () => {
  assert.equal(
    translateSql('INSERT INTO users (username) VALUES (?)'),
    'INSERT INTO users (username) VALUES ($1) RETURNING id'
  );
});

test('translates MySQL date formatting to PostgreSQL', () => {
  assert.equal(
    translateSql("SELECT DATE_FORMAT(holiday_date, '%Y-%m-%d') AS holiday_date FROM school_holidays"),
    "SELECT TO_CHAR(holiday_date, 'YYYY-MM-DD') AS holiday_date FROM school_holidays"
  );
});

test('translates MySQL upserts to PostgreSQL conflict clauses', () => {
  assert.equal(
    translateSql(
      `INSERT INTO app_sessions (session_id, expires_at, session_data) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE expires_at = VALUES(expires_at), session_data = VALUES(session_data)`
    ),
    `INSERT INTO app_sessions (session_id, expires_at, session_data) VALUES ($1, $2, $3)
       ON CONFLICT (session_id) DO UPDATE SET expires_at = EXCLUDED.expires_at, session_data = EXCLUDED.session_data`
  );
});

test('translates ignored inserts and conditional duplicate updates', () => {
  assert.equal(
    translateSql('INSERT IGNORE INTO role_pages (role_id, page_id) SELECT id, 1 FROM roles'),
    'INSERT INTO role_pages (role_id, page_id) SELECT id, 1 FROM roles ON CONFLICT DO NOTHING'
  );
  assert.equal(
    translateSql(
      `INSERT INTO student_parents (student_id, parent_id, relationship) VALUES (?, ?, 'Parent Portal')
       ON DUPLICATE KEY UPDATE relationship = IF(relationship IS NULL OR relationship = 'Parent Portal', VALUES(relationship), relationship)`
    ),
    `INSERT INTO student_parents (student_id, parent_id, relationship) VALUES ($1, $2, 'Parent Portal')
       ON CONFLICT (student_id, parent_id) DO UPDATE SET relationship = CASE WHEN relationship IS NULL OR relationship = 'Parent Portal' THEN EXCLUDED.relationship ELSE relationship END`
  );
});

test('adapts PostgreSQL query results to existing route expectations', () => {
  assert.deepEqual(toMysqlResult({ command: 'SELECT', rowCount: 1, rows: [{ id: 8 }] }), [[{ id: 8 }], null]);
  assert.deepEqual(toMysqlResult({ command: 'INSERT', rowCount: 1, rows: [{ id: 9 }] }), [
    { affectedRows: 1, insertId: 9 },
    null
  ]);
});
