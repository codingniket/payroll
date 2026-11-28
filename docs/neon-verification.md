# Initial Neon migration and verification — 28 November 2026

**Superseded architecture:** The owner subsequently chose employee-only Neon storage. Active payroll now stays in browser sessionStorage. See [current session verification](browser-session-verification.md). This document records the initial migration for history.

## Delivered

- Employee master and active payroll now persist in Neon Postgres. Database credentials stay in ignored `.env.local`; `.env.example` contains placeholders only.
- The employee table enforces identity, salary and shift constraints and stable order. The singleton active-state table stores the existing job shape as JSONB and retains storage revision separately.
- All application reads and mutations use transactions coordinated by the singleton row. Employee changes and payroll recalculation are atomic, including rollback on failures; job/revision checks remain for stale tabs.
- Versioned, checksum-verified migrations and explicit dry-run/import commands replace implicit filesystem storage. Missing configuration/connectivity returns 503 without exposing database diagnostics.
- All 26 local employee records were validated and imported, then verified; a repeat dry run reported 26 skipped, zero added. No active payroll file existed. Local source files were preserved.
- Removed obsolete filesystem writes, process-only locking, the storage-directory environment setting, unused hook exports/refresh implementation, and duplicate duration formatting. Existing manual payroll, parser variants, calculation and export behavior are retained. Neon policy/config changes already present in the workspace are preserved.

## Test isolation and boundaries

The CLI could not authenticate to the Neon management API, so this run uses independently created random Postgres schemas rather than a new Neon branch. Each suite creates only its own `payroll_test_` schema, migrates it, and drops that exact schema on completion. Public employee/payroll tables are not test targets. The browser test server receives the same isolated schema through its private environment. `TEST_DATABASE_URL` can point to a separate Neon branch for stronger CI isolation; credentials never enter browser code.

The existing security audit describes historical file-store limitations. The filesystem fallback, process-only lock and cross-file partial commit findings are resolved by this migration. Unauthenticated personal-use APIs, one shared active payroll, dependency advisories, and upload resource limits are separate existing scope decisions; the database migration does not change those.

Production hosting and application deployment remain deferred. Importing the approved employee data is complete; switching an externally hosted application to this build is not part of this run.

## Verification results

Results are recorded after completing the regression and browser runs. The regression suite uses real Neon transactions and covers migration repeatability, import dry-run/repeat/conflicts, rollback, new connections, duplicate writers, constraints, source-file preservation, attendance parsers, shared payroll edits, manual entry, workbook read-back and stale revisions. Browser tests cover employee CRUD, XLS/XLSX/PDF uploads, incomplete-punch correction, missing rows, both salary bases, holiday reconciliation, edits/reset, manual entry, focused-field downloads, reload persistence and Exit.

- Built-app Chromium workflow: **passed**, 1 scenario covering the full sequence above, 48.4 seconds of browser execution.
- Real-Neon regression suite: **17 passed**, including active-job import/repeat/conflict handling and missing-connection 503 checks.
- Production build: **passed** with database reads deferred to request time. No production application deployment performed.

After the first import and successful 26-record repeat check, a final source comparison found that database employee `35` differs in name and salary from the source backup. The database still contains all 26 source codes. Re-import correctly stops on that conflict without writes; the newer database record is preserved rather than restoring old JSON values. Test schema cleanup verified zero remaining test schemas. This confirms that the JSON file is no longer treated as authoritative after migration.
