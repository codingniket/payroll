import assert from "node:assert/strict";
import test from "node:test";
import * as session from "../lib/payroll-session";
import type { ServerEmployee } from "../lib/server/model";

test("browser session owns payroll, survives reads, rejects stale edits and clears on Exit", async () => {
  const values = new Map<string, string>();
  session.useSessionStorageForTests({ getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: (key) => { values.delete(key); } });
  try {
    await assert.rejects(session.currentJob(), /Upload attendance/);
    const employee: ServerEmployee = {
      employeeCode: "A", employeeName: "Employee", matched: false, salary: 0, shiftHours: 0,
      advance: 0, daysInMonth: 30, baseOverrides: {}, overtimeOverrides: {},
      days: Array.from({ length: 30 }, (_, index) => ({ date: `2026-06-${String(index + 1).padStart(2, "0")}`, day: index + 1, weekday: [7,14,21,28].includes(index + 1) ? "Sun" : "Mon", inTime: "08:00", outTime: index === 0 ? null : "16:00", workedMinutes: index === 0 ? null : 480, status: index === 0 ? "missing" : "present", sourceStatus: "P", suspiciousConfirmed: false, hoursOverridden: false, issues: [] })),
    };
    let job = session.beginSession({ month: "2026-06", employees: [employee] }, [
      { employeeCode: "A", name: "Employee", salary: 30000, shiftHours: 8 },
      { employeeCode: "B", name: "Missing", salary: 20000, shiftHours: 8 },
    ], "attendance.xlsx", []);
    assert.equal(job.employees.length, 2);
    await assert.rejects(session.calculateBase("total_days", job), /Resolve/);
    job = await session.updateAttendance({ employeeCode: "A", date: "2026-06-01", outTime: "16:00", status: "present" }, job);
    job = await session.calculateBase("total_days", job);
    assert.equal(job.basePayroll[0].netAmount, 30000);
    assert.equal(job.basePayroll[1].netAmount, null);
    const stale = structuredClone(job);
    job = await session.updateBase("A", { salary: 33000 }, job);
    await assert.rejects(session.updateBase("A", { salary: 1 }, stale), /changed/);
    assert.equal((await session.currentJob()).basePayroll[0].salary, 33000);
    job = await session.startManualBase("B", job);
    job = await session.updateManualBase("B", { netAmount: 1000 }, job);
    job = await session.calculateOvertime(job);
    job = await session.updateOvertime("A", { overtimeHoursMinutes: 330 }, job);
    assert.equal(job.overtimePayroll[0].overtimeHoursMinutes, 330);
    assert.equal(job.overtimePayroll[1].netAmountOt, null);
    await assert.rejects(session.updateBase("A", { salary: NaN }, job), /valid number/);
    const before = values.get(session.SESSION_KEY);
    session.useSessionStorageForTests({ getItem: (key) => values.get(key) ?? null, setItem: () => { throw new Error("quota"); }, removeItem: () => undefined });
    await assert.rejects(session.updateBase("A", { advance: 50 }, job), /browser session storage/);
    assert.equal(values.get(session.SESSION_KEY), before);
    session.useSessionStorageForTests({ getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: (key) => { values.delete(key); } });
    await session.exitJob(job);
    assert.equal(values.size, 0);
  } finally { session.useSessionStorageForTests(); }
});
