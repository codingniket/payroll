import { loadEnvConfig } from "@next/env";
import { migrateDatabase } from "../lib/server/migrations";
import { readLegacyData, importLegacyData, ImportConflictError } from "../lib/server/legacy-import";
import { closeDatabase } from "../lib/server/store";

loadEnvConfig(process.cwd());
async function main() {
  const command = process.argv[2];
  if (command === "migrate") { await migrateDatabase(); console.log("Database migrations applied."); return; }
  if (command !== "import") throw new Error("Use migrate or import [--dry-run] [--directory=PATH].");
  const directory = process.argv.find((arg) => arg.startsWith("--directory="))?.slice(12) || "data";
  const source = await readLegacyData(directory);
  console.log(await importLegacyData(source, process.argv.includes("--dry-run")));
}
main().catch((error: unknown) => {
  console.error(error instanceof ImportConflictError ? error.message : "Database operation failed. Check connectivity, migrations and source validation. Credentials are never logged.");
  process.exitCode = 1;
}).finally(closeDatabase);
