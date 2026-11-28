import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { databasePool, testSchema } from "./store";

export async function migrateDatabase() {
  const connection = await databasePool().connect();
  try {
    await connection.query("BEGIN");
    const schema = testSchema();
    if (schema) await connection.query(`SET LOCAL search_path TO "${schema}"`);
    await connection.query("SELECT pg_advisory_xact_lock(829403120)");
    await connection.query("CREATE TABLE IF NOT EXISTS payroll_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
    const directory = path.join(process.cwd(), "db", "migrations");
    for (const name of (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort()) {
      const sql = await readFile(path.join(directory, name), "utf8");
      const checksum = createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
      const applied = await connection.query("SELECT checksum FROM payroll_migrations WHERE name = $1", [name]);
      if (applied.rowCount) {
        if (applied.rows[0].checksum !== checksum) throw new Error(`Migration ${name} changed after being applied.`);
        continue;
      }
      await connection.query(sql);
      await connection.query("INSERT INTO payroll_migrations (name, checksum) VALUES ($1,$2)", [name, checksum]);
    }
    await connection.query("COMMIT");
  } catch (error) { await connection.query("ROLLBACK"); throw error; }
  finally { connection.release(); }
}
