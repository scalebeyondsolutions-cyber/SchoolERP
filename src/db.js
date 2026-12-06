const { Pool, types } = require('pg');
const { translateSql, toMysqlResult } = require('./db/sql-compat');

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
  connectionTimeoutMillis: 10000,
  ssl: process.env.DB_SSL === 'disable' ? false : { rejectUnauthorized: true }
});
pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error:', error.message);
});

async function executeQuery(client, sql, parameters = []) {
  try {
    const translated = translateSql(sql);
    const result = parameters.length
      ? await client.query(translated, parameters)
      : await client.query(translated);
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

async function getRawConnection() {
  return pool.connect();
}

module.exports = {
  query: (sql, parameters) => executeQuery(pool, sql, parameters),
  execute: (sql, parameters) => executeQuery(pool, sql, parameters),
  rawQuery: (sql, parameters) => parameters ? pool.query(sql, parameters) : pool.query(sql),
  getConnection,
  getRawConnection,
  end: () => pool.end()
};
