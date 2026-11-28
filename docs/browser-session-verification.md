# Employee-only Neon and browser payroll — 28 November 2026

## Current behavior

The owner chose to retain only employee details in Neon. Each upload fetches the current employee master once, parses attendance through the stateless upload endpoint, and creates a versioned browser-tab payroll snapshot. The app uses sessionStorage for attendance, overrides, calculation results and manual payroll. Redux is unnecessary for this size of application.

Payroll edits, comparisons, base/overtime calculations and workbook generation execute locally. Downloads read the same session that the UI edits, after the existing save barrier commits focused fields. There is no payroll database read/write, payroll save endpoint, or shared global payroll. The old server payroll routes and database job methods have been removed. Employee APIs now return the employee list without obsolete payroll-synchronization status fields.

Employee-directory changes persist to Neon but do not rewrite existing tab snapshots. New uploads receive the latest master. Changing salary inside payroll is a session override; it does not alter the master. Missing employees remain blank unless manual base entry is explicitly enabled. Real incomplete punches still require correction.

Session data survives navigation and reload within the tab. Exit clears the payroll key. Closing the tab normally ends the session, although browser session restoration can retain sessionStorage. Clearing browser storage loses the payroll. There is no cross-device or shared-tab recovery. Files and credentials remain out of Git. Storage-quota failures retain the previous session and block the failed edit/download.

## Database migration

Migration 002 drops the former payroll_state table; employee data and migration history remain. Before applying it here, the existing table was checked and contained no active job. The migration tool no longer imports data/data.json or any job backup. Employee import remains idempotent and protects newer database records against source conflicts.

## Verification

- Browser E2E counts exactly one employee-master GET per attendance upload, after the initial employee-directory load.
- After XLS, XLSX and PDF upload/correction, the browser test blocks all /api requests and completes base payroll, both salary methods, holiday reconciliation, overrides and resets, manual payroll, overtime, workbook downloads, refresh and Exit. It asserts no API requests occur during this phase.
- Downloaded workbooks are read back and compared to the tab's stored results, including focused edits and blank missing-employee cells.
- Session regression tests cover stale edits, invalid input, incomplete punches, master matching, manual entries, quota failures, unchanged previous storage and Exit.
- Employee database tests run in random isolated schemas and assert that no payroll_state table exists after migrations. Public employee records are not test data.
- Prior parser and salary regressions remain, including six-field and eight-field PDF layouts.

Verification: 18 regression/database/session tests pass; TypeScript, lint and the production build pass. The built-browser workflow passes with all API requests blocked after upload. Production deployment remains deferred.
