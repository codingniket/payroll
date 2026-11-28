import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, type PoolClient, neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import type { StoredEmployee } from "./model";

neonConfig.webSocketConstructor = ws;
export class DatabaseUnavailableError extends Error {
  status = 503;
  constructor(message = "The payroll database is unavailable. Check the server connection and migrations, then retry.") { super(message); }
}
const runtime = globalThis as typeof globalThis & {
  payrollDatabase?: { pool: Pool; url: string };
  payrollTransaction?: AsyncLocalStorage<PoolClient>;
};
runtime.payrollTransaction ??= new AsyncLocalStorage<PoolClient>();
export function databasePool() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new DatabaseUnavailableError("DATABASE_URL is missing. Configure the server's Neon connection before using payroll.");
  if (!runtime.payrollDatabase || runtime.payrollDatabase.url !== url) {
    runtime.payrollDatabase = { url, pool: new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 15000, idleTimeoutMillis: 10000 }) };
    runtime.payrollDatabase.pool.on("error", () => { /* Request failures are reported without leaking credentials. */ });
  }
  return runtime.payrollDatabase.pool;
}
function client() {
  const connection = runtime.payrollTransaction!.getStore();
  if (!connection) throw new Error("Storage operations require a database transaction.");
  return connection;
}
export function testSchema() {
  const schema = process.env.PAYROLL_TEST_SCHEMA;
  if (schema && !/^payroll_test_[a-f0-9]{32}$/.test(schema)) throw new Error("Invalid isolated test schema.");
  return schema;
}
export async function withStoreTransaction<T>(operation: () => Promise<T>): Promise<T> {
  if (runtime.payrollTransaction!.getStore()) return operation();
  let connection: PoolClient;
  try { connection = await databasePool().connect(); }
  catch (error) { if (error instanceof DatabaseUnavailableError) throw error; throw new DatabaseUnavailableError(); }
  try {
    await connection.query("BEGIN");
    const schema = testSchema();
    if (schema) await connection.query(`SET LOCAL search_path TO "${schema}"`);
    await connection.query("SET LOCAL lock_timeout = '15s'");
    // Coordinate employee mutations across processes; no payroll rows exist.
    await connection.query("SELECT pg_advisory_xact_lock(hashtext(current_schema()), 829403121)");
    const result = await runtime.payrollTransaction!.run(connection, operation);
    await connection.query("COMMIT");
    return result;
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    if (error && typeof error === "object" && "code" in error) throw new DatabaseUnavailableError();
    throw error;
  } finally { connection.release(); }
}
export async function closeDatabase() {
  if (runtime.payrollDatabase) { await runtime.payrollDatabase.pool.end(); delete runtime.payrollDatabase; }
}
export const store = {
  loadEmployees: async (): Promise<StoredEmployee[]> => (await client().query("SELECT employee_code, name, salary::float8 AS salary, shift_hours FROM employees ORDER BY display_order, employee_code")).rows,
  saveEmployees: async (employees: StoredEmployee[]) => {
    const codes = employees.map((employee) => employee.employee_code);
    await client().query("DELETE FROM employees WHERE NOT (employee_code = ANY($1::text[]))", [codes]);
    await client().query(
      `INSERT INTO employees (employee_code, name, salary, shift_hours, display_order)
       SELECT employee_code, name, salary, shift_hours, display_order
       FROM jsonb_to_recordset($1::jsonb) AS incoming(employee_code text, name text, salary numeric, shift_hours smallint, display_order integer)
       ON CONFLICT (employee_code) DO UPDATE SET name=EXCLUDED.name, salary=EXCLUDED.salary,
       shift_hours=EXCLUDED.shift_hours, display_order=EXCLUDED.display_order`,
      [JSON.stringify(employees.map((employee, display_order) => ({ ...employee, display_order })))],
    );
  },
};
