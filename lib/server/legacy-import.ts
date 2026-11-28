import { readFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validateEmployee, employeeForStorage } from "./employees";
import { store, withStoreTransaction } from "./store";
import type { StoredEmployee } from "./model";

export class ImportConflictError extends Error {}

export async function readLegacyData(directory: string) {
  const input: unknown = JSON.parse(await readFile(path.join(directory, "employee.json"), "utf8"));
  const records = Array.isArray(input) ? input : input && typeof input === "object" && "employees" in input ? input.employees : null;
  if (!Array.isArray(records)) throw new Error("employee.json must contain an employees array.");
  const employees: StoredEmployee[] = [];
  for (const record of records) {
    if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("Invalid employee record.");
    employees.push(employeeForStorage(validateEmployee(record, employees)));
  }
  return { employees };
}

export async function importLegacyData(data: Awaited<ReturnType<typeof readLegacyData>>, dryRun: boolean) {
  return withStoreTransaction(async () => {
    const existing = await store.loadEmployees();
    const merged = [...existing]; let added = 0;
    for (const employee of data.employees) {
      const found = existing.find((item) => item.employee_code === employee.employee_code);
      if (found && !isDeepStrictEqual(found, employee)) throw new ImportConflictError(`Import conflict for employee ${employee.employee_code}; no changes saved.`);
      if (!found) { merged.push(employee); added++; }
    }
    if (!dryRun) {
      if (added) await store.saveEmployees(merged);
      const saved = await store.loadEmployees();
      if (!isDeepStrictEqual(saved, merged)) throw new Error("Employee import verification failed; rolled back.");
    }
    return { sourceEmployees: data.employees.length, added, skipped: data.employees.length - added, dryRun };
  });
}
