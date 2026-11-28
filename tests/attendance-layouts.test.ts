import assert from "node:assert/strict";
import test from "node:test";
import { parseAttendanceFile, parseRegisterRows, applyPayrollMonth } from "@/lib/server/parser";
import { refreshJobIssues } from "@/lib/server/validation";
import type { ServerJob } from "@/lib/server/model";

const fields = ["In Time", "Out Time", "Late Mins", "Early Dep", "Work Hrs", "Status"];
const dates = [null, ...Array.from({ length: 31 }, (_, index) => index + 1)];
const weekdays = [null, ...Array(31).fill("Mo")];
const daily = Array.from({ length: 31 }, () => "\n\n0\n0\n0:00\nA");
daily[0] = "10:01\n17:59\n1\n31\n7:58\nP";
daily[1] = "\n18:00\n0\n0\n0:00\nMIS";
daily[2] = "08:42\n\n0\n588\n0:00\nMIS";

function sixFieldRows(stacked = true) {
  const rows: unknown[][] = [["Attendance October-2026"], ["Emp Code : A", "Emp Name : Example Employee"], dates, weekdays];
  if (stacked) rows.push([fields.join("\n"), ...daily]);
  else fields.forEach((field, index) => rows.push([field, ...daily.map((value) => value.split("\n")[index])]));
  return rows;
}

for (const stacked of [true, false]) test(`six-field ${stacked ? "multiline" : "separate-row"} registers retain punch positions`, () => {
  const parsed = parseRegisterRows(sixFieldRows(stacked));
  const [present, outOnly, inOnly, absent] = parsed.employees[0].days;
  assert.deepEqual([present.inTime, present.outTime, present.workedMinutes, present.sourceStatus], ["10:01", "17:59", 478, "P"]);
  assert.deepEqual([outOnly.inTime, outOnly.outTime, outOnly.status], [null, "18:00", "missing"]);
  assert.deepEqual([inOnly.inTime, inOnly.outTime, inOnly.status], ["08:42", null, "missing"]);
  assert.deepEqual([absent.inTime, absent.outTime, absent.workedMinutes, absent.status], [null, null, 0, "absent"]);
});

// Reproduce the real register's rotated text and tighter value line spacing.
// These fixtures contain invented identities; no employee uploads are committed.
function sixFieldPdf() {
  const items: Array<[number, number, number, string]> = [[16.5, 403.7, 8, "Attendance October-2026"]];
  for (const [base, code] of [[64, "A"], [164, "B"]] as const) {
    items.push([base, 6, 7, "Emp Code :"], [base, 55, 7, code], [base, 139, 7, "Emp Name :"], [base, 192, 7, `Employee ${code}`]);
    fields.forEach((field, index) => items.push([base + 36 + index * 8.55, 8, 7, field]));
    for (let day = 1; day <= 31; day++) {
      const y = 54 + (day - 1) * 24;
      items.push([base + 13, y, 6, String(day)], [base + 24, y, 6, "Mo"]);
      const values = (code === "A" ? daily[day - 1] : "\n\n0\n0\n0:00\nA").split("\n");
      values.forEach((value, index) => {
        if (value) items.push([base + 34.86 + index * 7.2, y, 6, value]);
      });
    }
  }
  const content = items.map(([x, y, size, value]) => `BT /F1 ${size} Tf 0 1 -1 0 ${x} ${y} Tm (${value}) Tj ET`).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /Rotate 270 /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}

test("rotated six-field PDF matches Excel, including missing first punches and empty months", async () => {
  const pdf = await parseAttendanceFile(sixFieldPdf(), ".pdf");
  const excel = parseRegisterRows(sixFieldRows());
  const values = (day: typeof excel.employees[number]["days"][number]) => [day.day, day.inTime, day.outTime, day.workedMinutes, day.sourceStatus, day.lateMinutesFromSource, day.earlyDepartureMinutesFromSource];
  assert.deepEqual(pdf.employees[0].days.map(values), excel.employees[0].days.map(values));
  assert.equal(pdf.employees.length, 2);
  assert.ok(pdf.employees[1].days.every((day) => day.inTime === null && day.outTime === null && day.status === "absent"));
  applyPayrollMonth(pdf, pdf.month);
  pdf.employees.forEach((employee) => { employee.matched = true; });
  const job: ServerJob = { ...pdf, jobId: "layout-test", revision: 1, sourceFileName: "synthetic.pdf", manualHolidayDates: [], salaryCalculationMethod: "total_days", basePayroll: [], overtimePayroll: [], unresolvedAttendanceIssues: [] };
  const issues = refreshJobIssues(job);
  assert.ok(issues.some((issue) => issue.employeeCode === "A" && issue.date === "2026-10-03" && issue.code === "unresolved_status"), "real incomplete punches must remain highlighted");
  assert.ok(!issues.some((issue) => issue.employeeCode === "B"), "an explicitly absent employee needs no fabricated punches");
});

function employeeProfilePdf() {
  const blocks = [[29, "A", "Employee One"], [160, "B", "Employee Two"], [292, "C", "Employee Three"]] as const;
  const headers = ["Shift", "In Time", "Out Time", "Late Mins", "Early Dep", "OT Hrs", "Work Hrs", "Status"];
  const fieldOffsets = [39, 47.7, 56.2, 64.8, 73.3, 81.9, 90.4, 99];
  const items: Array<[number, number, string]> = [[16, 404, "Attendance June-2026"]];
  for (const [base, code, name] of blocks) {
    items.push([base, 8, "Emp Code :"], [base, 56.5, code], [base, 92, "Emp Name :"], [base, 143.7, name]);
    headers.forEach((header, index) => items.push([base + fieldOffsets[index], 9, header]));
    for (let day = 1; day <= 30; day++) {
      const y = 55 + (day - 1) * 24.5;
      const present = day === 1;
      items.push([base + 15, y, String(day)], [base + 27, y - 2, "Mo"]);
      ["Gene", present ? "08:00" : "", present ? "16:00" : "", "0", "0", "0:00", present ? "8:00" : "0:00", present ? "P" : "A"]
        .forEach((value, index) => { if (value) items.push([base + fieldOffsets[index], y - 3, value]); });
    }
  }
  const stream = items.map(([x, y, value]) => `BT /F1 7 Tf ${x} ${y} Td (${value}) Tj ET`).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 820] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const start = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  return Buffer.from(pdf);
}


test("eight-field profile PDFs remain supported", async () => {
  const parsed = await parseAttendanceFile(employeeProfilePdf(), ".pdf", "2026-06");
  assert.deepEqual(parsed.employees.map((employee) => employee.employeeCode), ["A", "B", "C"]);
  assert.deepEqual([parsed.employees[0].days[0].inTime, parsed.employees[0].days[0].outTime], ["08:00", "16:00"]);
});
