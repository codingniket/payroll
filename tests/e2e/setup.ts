import { databasePool, testSchema, closeDatabase } from "../../lib/server/store";
import { migrateDatabase } from "../../lib/server/migrations";
export default async function setup() {
  const schema = testSchema();
  if (!schema) throw new Error("Isolated schema is required for browser tests.");
  await databasePool().query(`CREATE SCHEMA "${schema}"`);
  try { await migrateDatabase(); }
  catch (error) { await databasePool().query(`DROP SCHEMA "${schema}" CASCADE`); throw error; }
  finally { await closeDatabase(); }
}
