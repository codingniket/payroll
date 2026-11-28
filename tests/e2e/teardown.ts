import { databasePool, testSchema, closeDatabase } from "../../lib/server/store";
export default async function teardown() {
  const schema = testSchema();
  if (!schema || !/^payroll_test_[a-f0-9]{32}$/.test(schema)) throw new Error("Unsafe cleanup target.");
  try { await databasePool().query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
  finally { await closeDatabase(); }
}
