# New Payroll

Payday Ledger is now a single Next.js application. The former `backend/` Flask service and `frontend/` application have been replaced by route handlers and server-side TypeScript at the repository root. No login or authentication is included, as requested for personal use.

## Run

```powershell
npm.cmd ci
npm.cmd run dev
```

Open `http://localhost:3000`. Development and production startup both use port 3000.

Run these commands from the repository root. Python and a separate API server are no longer required. For production, run `npm.cmd run build` followed by `npm.cmd start`.

The employee master and active payroll are stored independently in `data/employee.json` and `data/data.json`. Employee additions, edits, and deletions are written to that file and survive server restarts. XLS/XLSX and selectable-text PDFs are accepted. PDF input must use either the monthly grid layout or the Employee's Performance Register layout; scanned image-only PDFs need OCR or an Excel export.

On a fresh checkout, add employees through the Employees screen, or copy `data/employee.example.json` to `data/employee.json` and replace the example records. Personal payroll data is ignored by Git. The current local employee master has been preserved.

## Migration and hosting

Back up the old `backend/data` directory before changing an existing installation. Copy its employee master to `data/employee.json` without overwriting a newer master. Upload the month's attendance again to start a payroll in the new version; the old Flask job format is not migrated automatically. The previous application and its files remain recoverable from Git history.

Use one Node process with a persistent writable data directory. Set `PAYROLL_DATA_DIRECTORY` to an absolute directory to store data outside the checkout. Do not run multiple replicas against these JSON files or place them on ephemeral serverless storage. Keep backups of the data directory. The application maintains one active payroll; uploading a register replaces it, and Exit clears it.

## Editing and downloading

- Salary, shift, daily rate, attendance counts, and total hours are shared between base and overtime payroll.
- Increasing Present reduces Absent by the same amount, and vice versa. Changing Holidays opens a dialog asking you to reconcile Present and Absent so the counts total the month's days.
- Editing an upstream input recalculates dependent totals, replacing older manual overrides on those totals. Unrelated overrides remain. Reset restores the calculated value.
- Downloads save the focused field and wait for pending changes. Invalid or failed edits block downloading and show an error. Another tab's changes produce a conflict message instead of overwriting them; reload to work from the latest payroll.
- Employees in the master but missing from the upload remain visible as blank rows in both workbooks. Base payroll can be entered manually from the Base payroll page; attendance must be supplied to calculate overtime payroll.
- On Base payroll, choose **Enter payroll manually** for a missing-upload employee to enable direct edits to that employee's payroll values. This does not create, change, or mark attendance as uploaded; review the initialized values before downloading.
- A monthly count adjustment does not invent daily punches or overtime hours. Correct daily records or edit overtime hours separately when needed.

Attendance imports read the register's field labels, supporting both six-field reports without Shift/OT and eight-field reports. Blank In/Out positions remain blank. After updating from the older parser, re-upload the original register to replace incorrectly parsed values; existing saved payroll edits are not overwritten automatically. Genuine missing punches remain highlighted for correction before calculation.

See [the payroll audit](docs/payroll-audit.md) for formulas, security findings, and remaining limitations.

## Verify

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
```
