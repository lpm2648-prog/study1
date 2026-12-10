import 'dotenv/config';
import pg from 'pg';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL
});

try {
  const result = await pool.query(`
    SELECT
      tc.table_name AS related_table,
      kcu.column_name AS related_column,
      ccu.table_name AS referenced_table,
      ccu.column_name AS referenced_column,
      rc.delete_rule
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.constraint_schema = kcu.constraint_schema
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.constraint_schema = tc.constraint_schema
    JOIN information_schema.referential_constraints rc
      ON rc.constraint_name = tc.constraint_name
      AND rc.constraint_schema = tc.constraint_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND (
        tc.table_name = 'students'
        OR ccu.table_name = 'students'
      )
    ORDER BY tc.table_name, kcu.column_name;
  `);

  console.table(result.rows);
} catch (error) {
  console.error('RELATIONSHIP CHECK FAILED:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
