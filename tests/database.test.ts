import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isolatedDatabase } from "./support/database";
import { store, withStoreTransaction, closeDatabase, databasePool } from "../lib/server/store";
import { importLegacyData, readLegacyData } from "../lib/server/legacy-import";
import { migrateDatabase } from "../lib/server/migrations";
import * as service from "../lib/server/service";

test("Neon migration, import, rollback, restart persistence and independent transactions", async (t) => {
  const cleanup = await isolatedDatabase(); t.after(cleanup);
  await migrateDatabase(); // Idempotent schema version.
  const directory = await mkdtemp(path.join(tmpdir(), "payroll-import-"));
  t.after(async () => {
    if (path.dirname(directory) === path.resolve(tmpdir()) && path.basename(directory).startsWith("payroll-import-")) await rm(directory, { recursive: true });
  });
  const employees = [{ employee_code: "TEST-1", name: "Test Employee", salary: 30000, shift_hours: 8 as const }];
  const source = JSON.stringify({ employees });
  await writeFile(path.join(directory, "employee.json"), source);
  const data = await readLegacyData(directory);
  assert.equal((await importLegacyData(data, true)).added, 1);
  assert.deepEqual((await service.listEmployees()).employees, []);
  assert.equal((await importLegacyData(data, false)).added, 1);
  assert.equal((await importLegacyData(data, false)).skipped, 1);
  assert.deepEqual(await withStoreTransaction(() => store.loadEmployees()), employees);
  await assert.rejects(importLegacyData({ employees: [{ ...employees[0], salary: 1 }], job: null }, false), /conflict/);
  await assert.rejects(withStoreTransaction(async () => {
    await store.saveEmployees([{ ...employees[0], salary: 5 }]);
    throw new Error("simulated payroll synchronization failure");
  }), /simulated/);
  assert.equal((await service.listEmployees()).employees[0].salary, 30000);
  await closeDatabase();
  assert.equal((await service.listEmployees()).employees[0].salary, 30000, "new connections retain committed data");
  const results = await Promise.allSettled([
    service.createEmployee({ employeeCode: "DUP", name: "One", salary: 10, shiftHours: 8 }),
    service.createEmployee({ employeeCode: "DUP", name: "Two", salary: 20, shiftHours: 8 }),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal((await service.listEmployees()).employees.length, 2);
  // Enforce constraints even if an alternate writer bypasses application validation.
  await assert.rejects(databasePool().query(`INSERT INTO "${process.env.PAYROLL_TEST_SCHEMA}".employees VALUES ('bad','Bad',-1,8,3)`));
  const { readFile } = await import("node:fs/promises");
  assert.equal(await readFile(path.join(directory, "employee.json"), "utf8"), source);
  await writeFile(path.join(directory, "employee.json"), JSON.stringify({ employees: [employees[0], employees[0]] }));
  await assert.rejects(readLegacyData(directory), /already exists/);
  await writeFile(path.join(directory, "employee.json"), source);
  const job = { jobId: "import-test", revision: 1, month: "2026-06", sourceFileName: "synthetic.xlsx", manualHolidayDates: [], salaryCalculationMethod: "total_days", employees: [], basePayroll: [], overtimePayroll: [], unresolvedAttendanceIssues: [] };
  const jobSource = JSON.stringify(job);
  await writeFile(path.join(directory, "data.json"), jobSource);
  const activeData = await readLegacyData(directory);
  await importLegacyData(activeData, false);
  await importLegacyData(activeData, false);
  assert.deepEqual(await withStoreTransaction(() => store.loadJob()), job);
  await assert.rejects(importLegacyData({ ...activeData, job: { ...activeData.job!, jobId: "conflict" } }, false), /Active payroll conflict/);
  assert.equal(await readFile(path.join(directory, "data.json"), "utf8"), jobSource);
  await writeFile(path.join(directory, "data.json"), JSON.stringify({ ...job, revision: -1 }));
  await assert.rejects(readLegacyData(directory), /Invalid active payroll metadata/);
  const originalURL = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const route = await import("../app/api/employees/[[...segments]]/route");
    const response = await route.GET();
    assert.equal(response.status, 503);
    assert.match((await response.json()).message, /DATABASE_URL is missing/);
  } finally { process.env.DATABASE_URL = originalURL; }
});
