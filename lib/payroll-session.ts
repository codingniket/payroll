import type { EmployeeMasterRecord, PayrollVersion, SalaryCalculationMethod } from "@/types/payroll";
import { applyDefaultShift } from "./server/attendance";
import { calculateBasePayroll } from "./server/calculations";
import { reconcileEmployees } from "./server/employees";
import type { ServerEmployee, ServerJob } from "./server/model";
import { applyPayrollChanges, invalidateDependents, validateChanges } from "./server/payroll-rules";
import { rebuildPayroll } from "./server/payroll-results";
import { parseClockMinutes, workedMinutesFromPunches } from "./server/time";
import { refreshJobIssues } from "./server/validation";
export class HttpError extends Error {
  constructor(message: string, public status = 400, public issues?: unknown[]) { super(message); }
}

export function checkVersion(job: ServerJob, version: Partial<PayrollVersion>) {
  if (version.jobId !== job.jobId || version.revision !== job.revision) {
    throw new HttpError("Payroll changed in another tab or request. Reload the latest payroll before saving or downloading.", 409);
  }
}

function requireReady(job: ServerJob) {
  const issues = refreshJobIssues(job);
  if (issues.length) throw new HttpError("Resolve the highlighted attendance before calculating payroll.", 422, issues);
}


export const SESSION_KEY = "payroll-session-v1";
type SessionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
let storageOverride: SessionStorage | undefined;
export function useSessionStorageForTests(storage?: SessionStorage) { storageOverride = storage; }
function storage() {
  if (storageOverride) return storageOverride;
  if (typeof window === "undefined") throw new Error("Payroll is available only in your browser session.");
  return window.sessionStorage;
}
async function readCurrent(): Promise<ServerJob> {
  const raw = storage().getItem(SESSION_KEY);
  if (!raw) throw new HttpError("No payroll is in this browser session. Upload attendance to begin.", 404);
  let job: ServerJob;
  try { job = JSON.parse(raw); } catch { throw new Error("The browser payroll session is damaged. Re-upload attendance."); }
  if (!job || typeof job.jobId !== "string" || !Array.isArray(job.employees) || !Number.isInteger(job.revision)) throw new Error("Invalid payroll session. Re-upload attendance.");
  return job;
}
function save(job: ServerJob) {
  try { storage().setItem(SESSION_KEY, JSON.stringify(job)); }
  catch { throw new Error("The payroll could not fit in browser session storage. Free browser storage or use a smaller attendance file."); }
  return job;
}
export const currentJob = readCurrent;
let operations: Promise<unknown> = Promise.resolve();
function mutateJob(version: Partial<PayrollVersion>, operation: (job: ServerJob) => void): Promise<ServerJob> {
  const result = operations.then(async () => {
    const job = await readCurrent(); checkVersion(job, version); operation(job);
    job.revision += 1; return save(job);
  });
  operations = result.catch(() => undefined); return result;
}
export function beginSession(parsed: { month: string; employees: ServerEmployee[] }, master: EmployeeMasterRecord[], sourceFileName: string, manualHolidayDates: string[]) {
  const job: ServerJob = { jobId: crypto.randomUUID(), revision: 1, month: parsed.month, sourceFileName,
    manualHolidayDates, salaryCalculationMethod: "total_days", employees: reconcileEmployees(parsed.employees, master, parsed.month),
    basePayroll: [], overtimePayroll: [], unresolvedAttendanceIssues: [] };
  refreshJobIssues(job); return save(job);
}
export async function exitJob(version: Partial<PayrollVersion>) {
  await operations; const job = await readCurrent(); checkVersion(job, version); storage().removeItem(SESSION_KEY);
}
function findEmployee(job: ServerJob, code: string): ServerEmployee {
  const employee = job.employees.find((item) => item.employeeCode === code);
  if (!employee) throw new HttpError("Employee was not found.", 404);
  if (employee.attendanceSource === "not_uploaded") throw new HttpError("Attendance has not been uploaded for this employee.", 422);
  return employee;
}

export function updateAttendance(payload: Record<string, unknown>, version: Partial<PayrollVersion>) {
  return mutateJob(version, (job) => {
    const employee = findEmployee(job, String(payload.employeeCode ?? ""));
    const day = employee.days.find((item) => item.date === payload.date);
    if (!day) throw new HttpError("Attendance date was not found.", 404);
    for (const field of ["inTime", "outTime"] as const) {
      if (!(field in payload)) continue;
      const value = payload[field];
      if (value !== null && (typeof value !== "string" || parseClockMinutes(value) === null)) throw new HttpError("Enter valid clock times.");
      day[field] = value;
    }
    if ("status" in payload) {
      if (!["present", "absent", "holiday"].includes(String(payload.status))) throw new HttpError("Choose Present, Absent, or Holiday.");
      day.status = payload.status as typeof day.status;
    }
    if ("suspiciousConfirmed" in payload) {
      if (typeof payload.suspiciousConfirmed !== "boolean") throw new HttpError("Time confirmation must be true or false.");
      day.suspiciousConfirmed = payload.suspiciousConfirmed;
    } else if ("inTime" in payload || "outTime" in payload) day.suspiciousConfirmed = false;
    if ("workedMinutes" in payload) {
      const value = payload.workedMinutes;
      if (value !== null && (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 1440)) throw new HttpError("Worked time must be 0–24 hours.");
      day.workedMinutes = value as number | null; day.hoursOverridden = true;
    } else if ("inTime" in payload || "outTime" in payload) {
      day.workedMinutes = workedMinutesFromPunches(day.inTime, day.outTime); day.hoursOverridden = false;
    }
    invalidateDependents(employee, ["attendance"]);
    job.basePayroll = []; job.overtimePayroll = []; refreshJobIssues(job);
  });
}

export function defaultShift(employeeCode: string, version: Partial<PayrollVersion>) {
  return mutateJob(version, (job) => {
    const employee = findEmployee(job, employeeCode);
    applyDefaultShift(employee); invalidateDependents(employee, ["attendance"]);
    job.basePayroll = []; job.overtimePayroll = []; refreshJobIssues(job);
  });
}

export function calculateBase(method: SalaryCalculationMethod, version: Partial<PayrollVersion>) {
  if (!["total_days", "working_days"].includes(method)) throw new HttpError("Choose a valid salary calculation method.");
  return mutateJob(version, (job) => {
    requireReady(job);
    if (job.salaryCalculationMethod !== method) job.employees.forEach((employee) => invalidateDependents(employee, ["salaryMethod"]));
    job.salaryCalculationMethod = method;
    rebuildPayroll(job);
  });
}

export async function compareMethods() {
  const job = await currentJob();
  requireReady(job);
  const total = (method: SalaryCalculationMethod) => job.employees.reduce((sum, employee) => {
    if (employee.attendanceSource === "not_uploaded") return sum;
    const copy = structuredClone(employee);
    if (method !== job.salaryCalculationMethod) invalidateDependents(copy, ["salaryMethod"]);
    return sum + calculateBasePayroll(copy, job.month, job.manualHolidayDates, method).netAmount;
  }, 0);
  const totalDaysNetPayroll = total("total_days"), workingDaysNetPayroll = total("working_days");
  return { totalDaysNetPayroll, workingDaysNetPayroll, difference: workingDaysNetPayroll - totalDaysNetPayroll };
}

function updatePayroll(kind: "base" | "overtime", employeeCode: string, changes: unknown, version: Partial<PayrollVersion>) {
  return mutateJob(version, (job) => {
    requireReady(job);
    if (!job.basePayroll.length) throw new HttpError("Calculate base payroll first.", 409);
    applyPayrollChanges(findEmployee(job, employeeCode), job, kind, changes);
    rebuildPayroll(job, kind === "overtime" || job.overtimePayroll.length > 0);
  });
}
export const updateBase = (code: string, changes: unknown, version: Partial<PayrollVersion>) => updatePayroll("base", code, changes, version);
export const updateOvertime = (code: string, changes: unknown, version: Partial<PayrollVersion>) => updatePayroll("overtime", code, changes, version);

function manualSalaryDivisor(job: ServerJob) {
  const [year, month] = job.month.split("-").map(Number);
  const monthDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const sundays = Array.from({ length: monthDays }, (_, index) => new Date(Date.UTC(year, month - 1, index + 1)))
    .filter((date) => date.getUTCDay() === 0).length;
  const additionalHolidays = job.manualHolidayDates.filter((date) => new Date(`${date}T00:00:00Z`).getUTCDay() !== 0).length;
  const divisor = job.salaryCalculationMethod === "working_days" ? monthDays - sundays - additionalHolidays : monthDays;
  if (divisor <= 0) throw new HttpError("The selected month has no working days for salary calculation.", 422);
  return divisor;
}

export function startManualBase(employeeCode: string, version: Partial<PayrollVersion>) {
  return mutateJob(version, (job) => {
    if (!job.basePayroll.length) throw new HttpError("Calculate base payroll before entering manual payroll.", 409);
    const employee = job.employees.find((item) => item.employeeCode === employeeCode);
    if (!employee) throw new HttpError("Employee was not found.", 404);
    if (employee.attendanceSource !== "not_uploaded") throw new HttpError("This employee already has uploaded attendance.", 409);
    if (employee.manualBasePayroll) throw new HttpError("Manual payroll entry is already enabled for this employee.", 409);
    if (!employee.matched) throw new HttpError("Match this employee to the employee list before entering payroll.", 422);
    const salaryDivisor = manualSalaryDivisor(job);
    const salary = employee.salary;
    employee.manualBasePayroll = {
      shiftHours: employee.shiftHours, salary, perDay: salary / salaryDivisor, salaryDivisor,
      totalAbsent: 0, holiday: 0, totalPresent: 0, absentDeduction: 0,
      totalHoursMinutes: 0, actualHoursWorkedMinutes: 0, advance: employee.advance ?? 0,
      lateTimeMinutes: 0, lateFine: 0, deduction: 0, netAmount: 0,
    };
    rebuildPayroll(job);
  });
}

export function updateManualBase(employeeCode: string, input: unknown, version: Partial<PayrollVersion>) {
  return mutateJob(version, (job) => {
    const employee = job.employees.find((item) => item.employeeCode === employeeCode);
    if (!employee) throw new HttpError("Employee was not found.", 404);
    if (employee.attendanceSource !== "not_uploaded" || !employee.manualBasePayroll) {
      throw new HttpError("Start manual payroll entry before editing this employee.", 409);
    }
    const changes = validateChanges(input, "base", employee.daysInMonth);
    if (Object.values(changes).some((value) => value === null)) throw new HttpError("Manual payroll values cannot be reset to blank.");
    Object.assign(employee.manualBasePayroll, changes);
    rebuildPayroll(job);
  });
}

export function startManualOvertime(employeeCode: string, version: Partial<PayrollVersion>) {
  return mutateJob(version, (job) => {
    if (!job.overtimePayroll.length) throw new HttpError("Calculate overtime before entering manual overtime.", 409);
    const employee = job.employees.find((item) => item.employeeCode === employeeCode);
    if (!employee) throw new HttpError("Employee was not found.", 404);
    if (employee.attendanceSource !== "not_uploaded") throw new HttpError("This employee already has uploaded attendance.", 409);
    if (employee.manualOvertimePayroll) throw new HttpError("Manual overtime entry is already enabled for this employee.", 409);
    if (!employee.matched) throw new HttpError("Match this employee to the employee list before entering overtime.", 422);
    const base = employee.manualBasePayroll;
    const shiftHours = base?.shiftHours ?? employee.shiftHours;
    const newSalary = base?.salary ?? employee.salary;
    // Copy any manual base values once. Both reports remain independent entries.
    employee.manualOvertimePayroll = {
      shiftHours, newSalary, totalAbsent: base?.totalAbsent ?? 0, holiday: base?.holiday ?? 0,
      totalPresent: base?.totalPresent ?? 0, totalHoursMinutes: base?.totalHoursMinutes ?? 0,
      perDay: base?.perDay ?? newSalary / manualSalaryDivisor(job),
      actualHoursWorkedMinutes: base?.actualHoursWorkedMinutes ?? 0,
      overtimeHoursMinutes: 0, overtimeShiftDivisor: shiftHours === 12 ? 5 : 6,
      overtimeTotal: 0, tiffin: 0, netAmountOt: 0,
    };
    rebuildPayroll(job);
  });
}

export function updateManualOvertime(employeeCode: string, input: unknown, version: Partial<PayrollVersion>) {
  return mutateJob(version, (job) => {
    const employee = job.employees.find((item) => item.employeeCode === employeeCode);
    if (!employee) throw new HttpError("Employee was not found.", 404);
    if (employee.attendanceSource !== "not_uploaded" || !employee.manualOvertimePayroll) {
      throw new HttpError("Start manual overtime entry before editing this employee.", 409);
    }
    const changes = validateChanges(input, "overtime", employee.daysInMonth);
    if (Object.values(changes).some((value) => value === null)) throw new HttpError("Manual overtime values cannot be reset to blank.");
    Object.assign(employee.manualOvertimePayroll, changes);
    rebuildPayroll(job);
  });
}

export function calculateOvertime(version: Partial<PayrollVersion>) {
  return mutateJob(version, (job) => {
    requireReady(job);
    if (!job.basePayroll.length) throw new HttpError("Calculate base payroll first.", 409);
    rebuildPayroll(job, true);
  });
}
