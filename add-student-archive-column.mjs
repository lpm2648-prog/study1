import 'dotenv/config';
import pg from 'pg';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL
});

try {
  await pool.query('BEGIN');

  await pool.query(`
    ALTER TABLE public.students
    ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
  `);

  const result = await pool.query(`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'students'
      AND column_name = 'deleted_at';
  `);

  await pool.query('COMMIT');

  console.log('ARCHIVE COLUMN CHECK:');
  console.table(result.rows);

  if (result.rows.length !== 1) {
    throw new Error('deleted_at column verification failed.');
  }

  console.log('SUCCESS: Student archive column is ready.');
} catch (error) {
  await pool.query('ROLLBACK').catch(() => {});
  console.error('MIGRATION FAILED:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
