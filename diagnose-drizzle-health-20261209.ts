import 'dotenv/config';
import { sql } from 'drizzle-orm';
import { db, createPool } from './src/db/index.ts';
import * as schema from './src/db/schema.ts';

(async () => {
  const pool = createPool();

  try {
    console.log("===== DRIZZLE HEALTH QUERY TEST =====");

    const result = await db
      .select({ count: sql`count(*)` })
      .from(schema.institutes);

    console.log("SUCCESS:", result);
  } catch (error: any) {
    console.log("===== DRIZZLE ERROR =====");
    console.log("Name:", error?.name);
    console.log("Message:", error?.message);
    console.log("Code:", error?.code);
    console.log("Cause:", error?.cause?.message);
    console.log("Cause code:", error?.cause?.code);
    console.log("Stack:", error?.stack);
  } finally {
    await pool.end();
  }
})();