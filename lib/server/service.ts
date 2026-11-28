import path from "node:path";
import type { EmployeeMasterRecord } from "@/types/payroll";
import { canonicalEmployee, employeeForStorage, validateEmployee } from "./employees";
import { applyPayrollMonth, parseAttendanceFile, validateHolidayDates } from "./parser";
import { store, withStoreTransaction } from "./store";
export class HttpError extends Error {
  constructor(message: string, public status = 400, public issues?: unknown[]) { super(message); }
}
export async function uploadJob(file: File | null, payrollMonth: string, holidayJson: string) {
  if (!file || typeof file.arrayBuffer !== "function" || !file.name) throw new HttpError("Choose an attendance file.");
  const extension = path.extname(file.name).toLowerCase();
  if (![".xls", ".xlsx", ".pdf"].includes(extension)) throw new HttpError("Upload an XLS, XLSX, or PDF attendance file.");
  if (payrollMonth && !/^20\d{2}-(0[1-9]|1[0-2])$/.test(payrollMonth)) throw new HttpError("Choose a valid payroll month.");
  let holidays: unknown;
  try { holidays = JSON.parse(holidayJson || "[]"); } catch { throw new HttpError("Holiday dates are invalid."); }
  if (!Array.isArray(holidays)) throw new HttpError("Holiday dates are invalid.");
  let parsed;
  try {
    parsed = await parseAttendanceFile(Buffer.from(await file.arrayBuffer()), extension, payrollMonth || undefined);
    applyPayrollMonth(parsed, payrollMonth || parsed.month);
    holidays = validateHolidayDates(holidays, parsed.month);
  } catch (error) { throw new HttpError((error as Error).message, 422); }
  return { ...parsed, manualHolidayDates: holidays as string[] };
}
export const listEmployees = () => withStoreTransaction(async () => ({
  employees: (await store.loadEmployees()).map(canonicalEmployee),
}));

export const createEmployee = (payload: Record<string, unknown>) => withStoreTransaction(async () => {
  const employees = await store.loadEmployees();
  let employee: EmployeeMasterRecord;
  try { employee = validateEmployee(payload, employees); } catch (error) { throw new HttpError((error as Error).message); }
  employees.push(employeeForStorage(employee)); await store.saveEmployees(employees);
  return { employees: employees.map(canonicalEmployee) };
});

export const updateEmployee = (originalCode: string, payload: Record<string, unknown>) => withStoreTransaction(async () => {
  const employees = await store.loadEmployees();
  const index = employees.findIndex((item) => canonicalEmployee(item).employeeCode === originalCode);
  if (index < 0) throw new HttpError("Employee was not found.", 404);
  let employee: EmployeeMasterRecord;
  try { employee = validateEmployee(payload, employees, originalCode); } catch (error) { throw new HttpError((error as Error).message); }
  employees[index] = employeeForStorage(employee); await store.saveEmployees(employees);
  return { employees: employees.map(canonicalEmployee) };
});

export const deleteEmployee = (employeeCode: string) => withStoreTransaction(async () => {
  const employees = await store.loadEmployees();
  const index = employees.findIndex((item) => canonicalEmployee(item).employeeCode === employeeCode);
  if (index < 0) throw new HttpError("Employee was not found.", 404);
  employees.splice(index, 1); await store.saveEmployees(employees);
  return { employees: employees.map(canonicalEmployee) };
});
