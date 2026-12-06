require('dotenv').config();

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const target = require('../db');

const tables = [
  'organizations', 'institutions', 'modules', 'institution_modules', 'pages',
  'module_pages', 'school_classes', 'school_sections', 'academic_years',
  'school_subjects', 'school_holidays', 'meta_data', 'meta_data_values',
  'roles', 'role_pages', 'users', 'students', 'staff', 'staff_experiences',
  'staff_education', 'parents', 'student_parents', 'app_sessions'
];
const batchSize = 250;

function sourceConfig() {
  if (process.env.MYSQL_URL) return process.env.MYSQL_URL;

  const config = {
    host: process.env.MYSQL_HOST || process.env.DB_HOST,
    port: Number(process.env.MYSQL_PORT || process.env.DB_PORT || 3306),
    user: process.env.MYSQL_USER || process.env.DB_USER,
    password: process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD,
    database: process.env.MYSQL_DATABASE || process.env.DB_NAME
  };
  if (!config.host || !config.user || !config.database) {
    throw new Error('Set MYSQL_URL or MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, and MYSQL_DATABASE for the source database.');
  }
  return config;
}

async function assertTargetIsEmpty() {
  const occupiedTables = [];
  for (const table of tables) {
    const result = await target.rawQuery('SELECT to_regclass($1) AS table_name', [`public.${table}`]);
    if (!result.rows[0].table_name) continue;
    const countResult = await target.rawQuery(`SELECT EXISTS (SELECT 1 FROM public.${table} LIMIT 1) AS has_rows`);
    if (countResult.rows[0].has_rows) occupiedTables.push(table);
  }
  if (occupiedTables.length) {
    throw new Error(`Target PostgreSQL tables are not empty: ${occupiedTables.join(', ')}. Use a fresh database for migration.`);
  }
}

async function migrateTable(source, targetClient, table) {
  const [metadata] = await source.query(`SELECT * FROM \`${table}\` LIMIT 0`);
  const columns = metadata.map((column) => column.name);
  const orderBy = columns.includes('id') ? ' ORDER BY id' : '';
  let offset = 0;
  let copied = 0;

  while (true) {
    const [rows] = await source.query(
      `SELECT * FROM \`${table}\`${orderBy} LIMIT ? OFFSET ?`,
      [batchSize, offset]
    );
    if (!rows.length) break;

    const parameters = [];
    const valueGroups = rows.map((row, rowIndex) => {
      const placeholders = columns.map((column, columnIndex) => {
        parameters.push(row[column]);
        return `$${rowIndex * columns.length + columnIndex + 1}`;
      });
      return `(${placeholders.join(', ')})`;
    });
    await targetClient.query(
      `INSERT INTO public.${table} (${columns.map((column) => `"${column}"`).join(', ')})
       VALUES ${valueGroups.join(', ')}`,
      parameters
    );
    copied += rows.length;
    offset += rows.length;
  }

  if (columns.includes('id')) {
    await targetClient.query(
      `SELECT setval(pg_get_serial_sequence($1, 'id'),
                     COALESCE(MAX(id), 1), MAX(id) IS NOT NULL)
       FROM public.${table}`,
      [`public.${table}`]
    );
  }
  const targetCount = await targetClient.query(`SELECT COUNT(*) AS count FROM public.${table}`);
  if (Number(targetCount.rows[0].count) !== copied) {
    throw new Error(`Row count mismatch after copying ${table}.`);
  }
  return { table, rows: copied };
}

async function migrate() {
  const source = await mysql.createConnection(sourceConfig());
  try {
    await assertTargetIsEmpty();
    const schema = fs.readFileSync(path.join(__dirname, 'schema.postgres.sql'), 'utf8');
    await target.rawQuery(schema);

    const targetClient = await target.getRawConnection();
    let transactionStarted = false;
    try {
      await targetClient.query('BEGIN');
      transactionStarted = true;
      const results = [];
      for (const table of tables) results.push(await migrateTable(source, targetClient, table));
      await targetClient.query('COMMIT');
      transactionStarted = false;
      console.log('MySQL data copied to PostgreSQL:', JSON.stringify(results));
    } catch (error) {
      if (transactionStarted) await targetClient.query('ROLLBACK');
      throw error;
    } finally {
      targetClient.release();
    }
  } finally {
    await source.end();
    await target.end();
  }
}

migrate().catch((error) => {
  console.error('MySQL to PostgreSQL migration failed:', error.message);
  process.exitCode = 1;
});
