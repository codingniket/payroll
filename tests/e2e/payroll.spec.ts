import { test, expect, type Page } from "@playwright/test";
import * as XLSX from "@e965/xlsx";
import { readFile } from "node:fs/promises";

function rows() {
  return [["Attendance June-2026"], ["Emp Code : A", null, "Emp Name : Test Employee"], [],
    [null, ...Array.from({ length: 30 }, (_, i) => i + 1)], [null, ...Array(30).fill("Mo")],
    ["Shift\nIn Time\nOut Time\nLate Mins\nEarly Dep\nOT Hrs\nWork Hrs\nStatus", ...Array.from({ length: 30 }, (_, i) => i === 0 ? "Gene\n08:00\n\n0\n0\n0:00\n0:00\nMIS" : "Gene\n08:00\n16:00\n0\n0\n0:00\n8:00\nP")]];
}
function workbook(bookType: "xlsx" | "xls") {
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows()), "Attendance");
  return XLSX.write(book, { type: "buffer", bookType }) as Buffer;
}
function pdf() {
  const items: Array<[number, number, string]> = [[20, 780, "Attendance June-2026"], [20, 750, "Emp Code : A"], [200, 750, "Emp Name : Test Employee"]];
  for (let day = 1; day <= 30; day++) {
    const x = 30 + day * 25; items.push([x, 720, String(day)], [x, 700, "Mo"]);
    String(rows()[5][day]).split("\n").forEach((text, index) => { if (text) items.push([x, 680 - index * 20, text]); });
  }
  const stream = items.map(([x,y,text]) => `BT /F1 7 Tf ${x} ${y} Td (${text}) Tj ET`).join("\n");
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 900 820] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
  let result = "%PDF-1.4\n"; const offsets: number[] = [];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(result)); result += `${index+1} 0 obj\n${object}\nendobj\n`; });
  const start = Buffer.byteLength(result);
  result += `xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10,"0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  return Buffer.from(result);
}
async function addEmployee(page: Page, code: string, name: string) {
  await page.getByRole("button", { name: "Add employee" }).click();
  await page.getByLabel("Employee ID", { exact: true }).fill(code);
  await page.getByLabel("Employee name", { exact: true }).fill(name);
  await page.getByLabel("Monthly salary").fill("30000");
  await page.getByRole("button", { name: "Save employee" }).click();
  await expect(page.getByRole("button", { name: new RegExp(name + ".*Edit details") })).toBeVisible();
}
async function download(page: Page) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Excel" }).click();
  const file = await pending; const buffer = await readFile((await file.path())!);
  const book = XLSX.read(buffer, { type: "buffer" });
  return XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[book.SheetNames[0]], { header: 1, defval: null });
}
test("Neon-backed employee management, attendance review, base/OT edits and workbook downloads", async ({ page }) => {
  test.setTimeout(240000);
  const apiRequests: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/api/")) apiRequests.push(request.method() + " " + new URL(request.url()).pathname); });
  await page.goto("/employees");
  await addEmployee(page, "A", "Test Employee");
  await addEmployee(page, "B", "Missing Employee");
  await addEmployee(page, "DELETE", "Disposable Employee");
  await page.getByRole("button", { name: /Disposable Employee.*Edit details/ }).click();
  await page.getByLabel("Monthly salary").fill("31000");
  await page.getByRole("button", { name: "Save employee" }).click();
  await page.getByRole("button", { name: /Disposable Employee.*Edit details/ }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("button", { name: /Disposable Employee.*Edit details/ })).toHaveCount(0);

  for (const extension of ["xls", "xlsx", "pdf"] as const) {
    await page.goto("/upload");
    await page.locator('input[type="month"]').fill("2026-06");
    await page.locator('input[type="file"]').setInputFiles({ name: `attendance.${extension}`, mimeType: extension === "pdf" ? "application/pdf" : "application/octet-stream", buffer: extension === "pdf" ? pdf() : workbook(extension) });
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page).toHaveURL(/\/hours$/);
    await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
    await expect(page.locator(".employeeControls select option")).toHaveCount(2);
    const first = page.locator("tbody tr").first();
    await expect(first.locator('input[type="time"]').first()).toHaveValue("08:00");
    await first.locator('input[type="time"]').nth(1).fill("16:00");
    await first.locator("select").click();
    await first.locator("select").selectOption("present");
    await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeEnabled();
  }
  expect(apiRequests.filter((url) => url === "GET /api/employees")).toHaveLength(4); // Directory plus one snapshot per upload.
  expect(apiRequests.filter((url) => url === "POST /api/payroll/upload")).toHaveLength(3);
  const requestsAfterUpload = apiRequests.length;
  await page.route("**/api/**", (route) => route.abort()); // Payroll now works without the backend.
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page).toHaveURL(/base-payroll$/);
  const a = page.locator("tbody tr").filter({ hasText: "Test Employee" });
  const b = page.locator("tbody tr").filter({ hasText: "Missing Employee" });
  await expect(b).toContainText("Attendance not uploaded");
  let exported = await download(page);
  expect(exported[2].slice(2).every((cell) => cell === null)).toBeTruthy();
  await page.getByLabel("Salary basis").selectOption("working_days");
  await expect(page.getByText("Saved in this tab session.", { exact: true })).toBeVisible();
  await page.getByLabel("Salary basis").selectOption("total_days");
  await expect(page.getByText("Saved in this tab session.", { exact: true })).toBeVisible();
  await a.getByLabel("salary", { exact: true }).fill("33000");
  exported = await download(page); expect(exported[1][3]).toBe(33000);
  await a.locator('td').filter({ has: page.getByLabel("salary", { exact: true }) }).getByTitle("Reset calculated value").click();
  await expect(a.getByLabel("salary", { exact: true })).toHaveValue("30000");
  await page.getByRole("button", { name: "Adjust holidays for Test Employee" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Holidays", { exact: true }).fill("5");
  await dialog.getByLabel("Present", { exact: true }).fill("25");
  await dialog.getByLabel("Absent", { exact: true }).fill("0");
  await dialog.getByRole("button", { name: "Save counts" }).click();
  await expect(dialog).toHaveCount(0);
  await b.getByRole("button", { name: "Enter payroll manually" }).click();
  await b.getByLabel("netAmount", { exact: true }).fill("1234");
  exported = await download(page); expect(exported[2][15]).toBe(1234);
  await a.getByLabel("advance", { exact: true }).fill("100");
  exported = await download(page); expect(exported[1][11]).toBe(100);
  const savedBase = await page.evaluate(() => JSON.parse(sessionStorage.getItem("payroll-session-v1")!));
  expect(exported[1][15]).toBe(savedBase.basePayroll[0].netAmount);
  await page.getByRole("button", { name: "Calculate overtime" }).click();
  await expect(page).toHaveURL(/\/overtime$/);
  const ot = page.locator("tbody tr").filter({ hasText: "Test Employee" });
  await ot.getByLabel("overtimeHoursMinutes", { exact: true }).fill("5:30");
  exported = await download(page); expect(exported[1][10]).toBe("5:30");
  expect(exported[2].slice(2).every((cell) => cell === null)).toBeTruthy();
  const savedOT = await page.evaluate(() => JSON.parse(sessionStorage.getItem("payroll-session-v1")!));
  expect(exported[1][14]).toBe(savedOT.overtimePayroll[0].netAmountOt);
  await page.reload(); await expect(ot.getByLabel("overtimeHoursMinutes", { exact: true })).toHaveValue("5:30");
  await page.getByRole("button", { name: "Exit", exact: true }).click();
  await expect(page).toHaveURL("/");
  expect(await page.evaluate(() => sessionStorage.getItem("payroll-session-v1"))).toBeNull();
  expect(apiRequests.length).toBe(requestsAfterUpload);
  await page.screenshot({ path: "test-results/browser-session-complete.png" });
});
