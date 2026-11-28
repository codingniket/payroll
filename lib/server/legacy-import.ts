import { readFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validateEmployee, employeeForStorage } from "./employees";
import { applyPayrollMonth } from "./parser";
import { normalizeLegacyOverrides } from "./payroll-rules";
import { rebuildPayroll } from "./payroll-results";
import { refreshJobIssues } from "./validation";
import { store, withStoreTransaction } from "./store";
import type { ServerJob, StoredEmployee } from "./model";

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
  let raw = "";
  try { raw = await readFile(path.join(directory, "data.json"), "utf8"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  let job: ServerJob | null = null;
  if (raw.trim()) {
    const value = JSON.parse(raw);
    if (!value || typeof value.jobId !== "string" || !Array.isArray(value.employees) || !Array.isArray(value.basePayroll) || !Array.isArray(value.overtimePayroll) || !Array.isArray(value.manualHolidayDates)) throw new Error("The active job is not a valid Next.js payroll. Re-upload its attendance instead.");
    const active = value as ServerJob;
    active.revision ??= 0; active.salaryCalculationMethod ??= "total_days";
    if (!Number.isInteger(active.revision) || active.revision < 0 || !["total_days", "working_days"].includes(active.salaryCalculationMethod)) throw new Error("Invalid active payroll metadata.");
    for (const employee of active.employees) {
      if (!employee || typeof employee.employeeCode !== "string" || typeof employee.employeeName !== "string" || !Array.isArray(employee.days)) throw new Error("Invalid active payroll employee.");
      for (const overrides of [employee.baseOverrides, employee.overtimeOverrides]) {
        if (overrides && (typeof overrides !== "object" || Array.isArray(overrides) || Object.values(overrides).some((value) => typeof value !== "number" || !Number.isFinite(value)))) throw new Error("Invalid active payroll overrides.");
      }
    }
    applyPayrollMonth({ month: active.month, employees: active.employees.filter((employee) => employee.attendanceSource !== "not_uploaded") }, active.month);
    active.employees.forEach(normalizeLegacyOverrides);
    if (refreshJobIssues(active).length) { active.basePayroll = []; active.overtimePayroll = []; }
    else if (active.basePayroll.length) rebuildPayroll(active);
    job = active;
  }
  return { employees, job };
}

export async function importLegacyData(data: Awaited<ReturnType<typeof readLegacyData>>, dryRun: boolean) {
  return withStoreTransaction(async () => {
    const existing = await store.loadEmployees(), current = await store.loadJob();
    const merged = [...existing]; let added = 0;
    for (const employee of data.employees) {
      const found = existing.find((item) => item.employee_code === employee.employee_code);
      if (found && !isDeepStrictEqual(found, employee)) throw new ImportConflictError(`Import conflict for employee ${employee.employee_code}; no changes saved.`);
      if (!found) { merged.push(employee); added++; }
    }
    if (current && data.job && !isDeepStrictEqual(current, data.job)) throw new ImportConflictError("Active payroll conflict; no changes saved.");
    if (!dryRun) {
      if (added) await store.saveEmployees(merged);
      if (data.job && !current) await store.saveJob(data.job);
      const saved = await store.loadEmployees();
      if (!isDeepStrictEqual(saved, merged)) throw new Error("Employee import verification failed; rolled back.");
      if (data.job && !isDeepStrictEqual(await store.loadJob(), data.job)) throw new Error("Payroll import verification failed; rolled back.");
    }
    return { sourceEmployees: data.employees.length, added, skipped: data.employees.length - added, activePayroll: Boolean(data.job), dryRun };
  });
}
