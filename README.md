# New Payroll

Payday Ledger is now a single Next.js application. The former `backend/` Flask service and `frontend/` application have been replaced by route handlers and server-side TypeScript at the repository root. No login or authentication is included, as requested for personal use.

## Run

```powershell
npm.cmd ci
npm.cmd run dev
```

Open `http://localhost:3000`. Development and production startup both use port 3000.

Run these commands from the repository root. Python and a separate API server are no longer required. For production, run `npm.cmd run build` followed by `npm.cmd start`.

## Employee database and browser payroll

**Neon stores employee details only.** Attendance, payroll calculations, overrides and generated payroll results are held in the browser tab's sessionStorage, never saved to Neon or server files. The server parses XLS/XLSX/PDF uploads transiently and returns the attendance. An upload fetches the employee master once and copies it into that payroll session, including missing employees.

Page navigation and refresh retain the tab's payroll. Exit removes it. Closing the tab normally ends it; browser session-restore features may restore session storage. Clearing browser data removes it. A different browser/device has no payroll to resume. Download the final workbooks before discarding the session. Browser storage errors block an edit rather than reporting a false save.

After upload, payroll review, corrections, calculation, comparisons and Excel exports run locally with no API/database calls. No Redux dependency is needed: the session module and existing React hook share one versioned tab session. There is no payroll Save-to-Neon operation. Changing employee details updates Neon and applies to the next upload; an existing payroll keeps its employee snapshot. Payroll overrides never update the employee master.

Set the private server variable DATABASE_URL in .env.local (see .env.example). Never use a NEXT_PUBLIC_ prefix for credentials. Keep them out of logs and Git. The existing neon.ts policy remains available for Neon CLI workflows. No authentication is included, as requested for personal use.

Run explicit database setup/import from the repository root:

```powershell
npm.cmd run db:migrate
npm.cmd run db:import -- --dry-run
npm.cmd run db:import
```

The import reads data/employee.json only. It validates records, imports missing employees in file order, skips identical records, rejects conflicting records and verifies saved fields in a transaction. Use --directory=PATH for a backup folder. Local files are preserved; startup never imports or overwrites employees automatically. Existing database edits can cause a repeat import to stop on conflicts; this protects the current master.

Migrations are versioned SQL with checksums. Migration 002 removes the obsolete payroll_state table from the earlier design. Before applying it to another existing installation, export any job you need to retain. On this installation no active job was present when it was removed. The old migration is retained for version-history integrity; new databases apply both migrations and end with employees only (plus migration metadata).

Employee CRUD uses database transactions and a roster advisory lock. Only employee operations need Neon. DATABASE_URL errors return a safe 503. Production host selection and application deployment remain deferred.

## Editing and downloading

- Salary, shift, daily rate, attendance counts, and total hours are shared between base and overtime payroll.
- Increasing Present reduces Absent by the same amount, and vice versa. Changing Holidays opens a dialog asking you to reconcile Present and Absent so the counts total the month's days.
- Editing an upstream input recalculates dependent totals, replacing older manual overrides on those totals. Unrelated overrides remain. Reset restores the calculated value.
- Downloads save the focused field and wait for pending changes. Invalid or failed edits block downloading and show an error. Pending edits are serialized and version-checked within the tab; separate tabs have independent payroll sessions.
- Employees in the master but missing from the upload remain visible as blank rows in both workbooks. Base payroll can be entered manually from the Base payroll page; attendance must be supplied to calculate overtime payroll.
- On Base payroll, choose **Enter payroll manually** for a missing-upload employee to enable direct edits to that employee's payroll values. This does not create, change, or mark attendance as uploaded; review the initialized values before downloading.
- A monthly count adjustment does not invent daily punches or overtime hours. Correct daily records or edit overtime hours separately when needed.

Attendance imports read the register's field labels, supporting both six-field reports without Shift/OT and eight-field reports. Blank In/Out positions remain blank. After updating from the older parser, re-upload the original register to replace incorrectly parsed values; existing saved payroll edits are not overwritten automatically. Genuine missing punches remain highlighted for correction before calculation.

See [browser-session verification](docs/browser-session-verification.md) for the current design and tests. The [payroll audit](docs/payroll-audit.md) and [initial Neon verification](docs/neon-verification.md) retain historical findings.

## Verify

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
```

## Database and browser tests

```powershell
npm.cmd test
npm.cmd exec playwright install chromium
npm.cmd run build
npm.cmd run test:e2e
```

Tests prefer TEST_DATABASE_URL (a dedicated Neon test branch is recommended). If only DATABASE_URL is available, tests create a unique payroll_test_<random> schema on that database, run migrations there, and delete only that schema afterward. They never truncate public tables. Test workers use separate schemas, including employee CRUD through the real HTTP/browser app. Do not set PAYROLL_TEST_SCHEMA for normal application use; it is a private test-harness setting. Stop leftover test servers before rerunning E2E; existing servers are never reused. The browser suite runs the built app on loopback port 3200 and stores failure evidence under ignored test-results/.

Database tests require a real connection and fail if unavailable; they are not silently skipped. The supplied connection currently allows schema creation. To enforce separation with database permissions as well, configure a dedicated TEST_DATABASE_URL before running in CI. Raw test errors can contain SQL diagnostics; never attach raw connection strings to bug reports.
