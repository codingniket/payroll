import * as session from "./payroll-session";
import type {
  EmployeeMasterRecord,
  EmployeeMasterResponse,
  PayrollVersion,
} from "@/types/payroll";

const API_URL = process.env.NEXT_PUBLIC_PAYROLL_API_URL ?? "/api/payroll";
const EMPLOYEES_API_URL =
  process.env.NEXT_PUBLIC_EMPLOYEES_API_URL ?? API_URL.replace(/\/payroll\/?$/, "/employees");

export class PayrollApiError extends Error {
  constructor(message: string, public issues: unknown[] = []) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return requestFrom<T>(API_URL, path, init);
}

async function requestFrom<T>(baseUrl: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, { cache: "no-store", ...init });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({ message: "Payroll could not be completed." }));
    throw new PayrollApiError(payload.message, payload.issues);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const payrollApi = {
  current: session.currentJob,
  async upload(file: File, payrollMonth: string, manualHolidayDates: string[]) {
    const master = await employeesApi.list();
    const data = new FormData(); data.append("file", file); data.append("payrollMonth", payrollMonth);
    data.append("manualHolidayDates", JSON.stringify(manualHolidayDates));
    const parsed = await request<{ month: string; employees: import("./server/model").ServerEmployee[]; manualHolidayDates: string[] }>("/upload", { method: "POST", body: data });
    return session.beginSession(parsed, master.employees, file.name, parsed.manualHolidayDates);
  },
  updateAttendance: session.updateAttendance,
  applyDefaultShift: session.defaultShift,
  calculateBase: session.calculateBase,
  compareSalaryMethods: session.compareMethods,
  updateBase: session.updateBase,
  startManualBase: session.startManualBase,
  updateManualBase: session.updateManualBase,
  startManualOvertime: session.startManualOvertime,
  updateManualOvertime: session.updateManualOvertime,
  calculateOvertime: session.calculateOvertime,
  updateOvertime: session.updateOvertime,
  exit: session.exitJob,
  async download(kind: "base" | "overtime", version: PayrollVersion) {
    const job = await session.currentJob(); session.checkVersion(job, version);
    if (!(kind === "base" ? job.basePayroll : job.overtimePayroll).length) throw new Error("Calculate payroll before downloading.");
    const { exportBase, exportOvertime } = await import("./server/export");
    const output = kind === "base" ? exportBase(job.basePayroll) : exportOvertime(job.overtimePayroll);
    return new Blob([new Uint8Array(output)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  },
};

export const employeesApi = {
  list: () => requestFrom<EmployeeMasterResponse>(EMPLOYEES_API_URL, ""),
  create: (employee: EmployeeMasterRecord) =>
    requestFrom<EmployeeMasterResponse>(EMPLOYEES_API_URL, "", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(employee),
    }),
  update: (originalCode: string, employee: EmployeeMasterRecord) =>
    requestFrom<EmployeeMasterResponse>(
      EMPLOYEES_API_URL,
      `/${encodeURIComponent(originalCode)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(employee),
      },
    ),
  delete: (employeeCode: string) =>
    requestFrom<EmployeeMasterResponse>(
      EMPLOYEES_API_URL,
      `/${encodeURIComponent(employeeCode)}`,
      { method: "DELETE" },
    ),
};
