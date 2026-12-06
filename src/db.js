const { Pool, types } = require('pg');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL must contain the PostgreSQL connection string.');
}

const databaseUrl = new URL(connectionString);
if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
  throw new Error('DATABASE_URL must be a PostgreSQL connection string.');
}
if (process.env.VERCEL && ['localhost', '127.0.0.1', '::1'].includes(databaseUrl.hostname.toLowerCase())) {
  throw new Error('On Vercel, DATABASE_URL must point to a reachable PostgreSQL host, not localhost.');
}

types.setTypeParser(20, (value) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
});

const pool = new Pool({
  connectionString,
  max: Number(process.env.DB_POOL_SIZE || 5),
  ssl: process.env.DB_SSL === 'disable' ? false : { rejectUnauthorized: true }
});

const insertTablesWithIds = new Set([
  'organizations', 'institutions', 'modules', 'pages', 'school_classes',
  'school_sections', 'academic_years', 'school_subjects', 'school_holidays',
  'meta_data', 'meta_data_values', 'roles', 'users', 'students', 'staff',
  'staff_experiences', 'staff_education', 'parents'
]);
const conflictTargets = {
  app_sessions: 'session_id',
  modules: 'code',
  pages: 'code',
  student_parents: 'student_id, parent_id'
};

function parameterize(sql) {
  let state = 'normal';
  let parameterIndex = 0;
  let result = '';

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const nextCharacter = sql[index + 1];

    if (state === 'single' || state === 'double') {
      result += character;
      if (character === '\\' && nextCharacter) {
        result += nextCharacter;
        index += 1;
      } else if ((state === 'single' && character === "'") ||
                 (state === 'double' && character === '"')) {
        if (nextCharacter === character) {
          result += nextCharacter;
          index += 1;
        } else {
          state = 'normal';
        }
      }
      continue;
    }

    if (state === 'line-comment') {
      result += character;
      if (character === '\n') state = 'normal';
      continue;
    }

    if (state === 'block-comment') {
      result += character;
      if (character === '*' && nextCharacter === '/') {
        result += nextCharacter;
        index += 1;
        state = 'normal';
      }
      continue;
    }

    if (character === "'") {
      state = 'single';
      result += character;
    } else if (character === '"') {
      state = 'double';
      result += character;
    } else if (character === '-' && nextCharacter === '-') {
      state = 'line-comment';
      result += '--';
      index += 1;
    } else if (character === '/' && nextCharacter === '*') {
      state = 'block-comment';
      result += '/*';
      index += 1;
    } else if (character === '?') {
      parameterIndex += 1;
      result += `$${parameterIndex}`;
    } else {
      result += character;
    }
  }

  return result;
}

function translateSql(sql) {
  let translated = sql;
  let ignoreConflicts = false;

  if (/^\s*INSERT\s+IGNORE\s+INTO\b/i.test(translated)) {
    ignoreConflicts = true;
    translated = translated.replace(/^\s*INSERT\s+IGNORE\s+INTO\b/i, 'INSERT INTO');
  }

  const insertMatch = translated.match(/^\s*INSERT\s+INTO\s+([a-z_][\w]*)/i);
  if (ignoreConflicts) {
    translated = `${translated.trimEnd()} ON CONFLICT DO NOTHING`;
  } else if (/\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/i.test(translated)) {
    const table = insertMatch && insertMatch[1].toLowerCase();
    const conflictTarget = conflictTargets[table];
    if (!conflictTarget) throw new Error(`No PostgreSQL conflict target is configured for ${table || 'this insert'}.`);
    translated = translated.replace(
      /\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/i,
      `ON CONFLICT (${conflictTarget}) DO UPDATE SET`
    );
    translated = translated.replace(/\bVALUES\s*\(\s*([a-z_][\w]*)\s*\)/gi, 'EXCLUDED.$1');
    translated = translated.replace(
      /IF\s*\(\s*relationship\s+IS\s+NULL\s+OR\s+relationship\s*=\s*'Parent Portal'\s*,\s*EXCLUDED\.relationship\s*,\s*relationship\s*\)/i,
      "CASE WHEN relationship IS NULL OR relationship = 'Parent Portal' THEN EXCLUDED.relationship ELSE relationship END"
    );
  }

  const idInsert = insertMatch &&
    insertTablesWithIds.has(insertMatch[1].toLowerCase()) &&
    !ignoreConflicts &&
    !/\bRETURNING\b/i.test(translated);
  if (idInsert) translated = `${translated.trimEnd()} RETURNING id`;

  return parameterize(translated);
}

function toMysqlResult(result) {
  const header = {
    affectedRows: result.rowCount,
    insertId: result.rows && result.rows[0] && result.rows[0].id
      ? Number(result.rows[0].id)
      : 0
  };
  return [result.command === 'SELECT' ? result.rows : header, null];
}

async function executeQuery(client, sql, parameters = []) {
  try {
    const result = await client.query(translateSql(sql), parameters);
    return toMysqlResult(result);
  } catch (error) {
    if (error.code === '23505') error.code = 'ER_DUP_ENTRY';
    throw error;
  }
}

async function getConnection() {
  const client = await pool.connect();
  return {
    query: (sql, parameters) => executeQuery(client, sql, parameters),
    execute: (sql, parameters) => executeQuery(client, sql, parameters),
    beginTransaction: () => client.query('BEGIN'),
    commit: () => client.query('COMMIT'),
    rollback: () => client.query('ROLLBACK'),
    release: () => client.release()
  };
}

module.exports = {
  query: (sql, parameters) => executeQuery(pool, sql, parameters),
  execute: (sql, parameters) => executeQuery(pool, sql, parameters),
  getConnection,
  end: () => pool.end()
};
