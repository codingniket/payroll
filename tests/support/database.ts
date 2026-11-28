import { loadEnvConfig } from "@next/env";
import { randomUUID } from "node:crypto";
import { databasePool, closeDatabase } from "../../lib/server/store";
import { migrateDatabase } from "../../lib/server/migrations";

export async function isolatedDatabase() {
  loadEnvConfig(process.cwd());
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  const schema = `payroll_test_${randomUUID().replaceAll("-", "")}`;
  // Only a newly created random schema is touched. Never truncate public tables.
  await databasePool().query(`CREATE SCHEMA "${schema}"`);
  process.env.PAYROLL_TEST_SCHEMA = schema;
  const cleanup = async () => {
    if (!/^payroll_test_[a-f0-9]{32}$/.test(schema)) throw new Error("Unsafe cleanup target.");
    await databasePool().query(`DROP SCHEMA "${schema}" CASCADE`);
    await closeDatabase();
    delete process.env.PAYROLL_TEST_SCHEMA;
  };
  try { await migrateDatabase(); }
  catch (error) { await cleanup(); throw error; }
  return cleanup;
}
