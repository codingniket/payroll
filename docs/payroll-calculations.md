# Payroll calculation reference

Updated: 28 November 2026.

This document describes the application's implemented formulas and manual-entry behavior. Automatic calculations apply to employees with uploaded attendance, unless a payroll value has been manually overridden.

## 1. Calculation process

1. Read attendance from the uploaded XLS, XLSX, or selectable-text PDF register.
2. Match each uploaded employee to the employee master using employee code and normalized name. Read monthly salary and shift hours from the master.
3. Apply the selected payroll month, its Sundays, selected company holidays, and uploaded holiday statuses.
4. Resolve incomplete attendance for uploaded employees before calculating.
5. Calculate base payroll using the selected salary basis.
6. Calculate overtime and tiffin separately.
7. Apply accepted manual edits, update the report totals, and export the current values to Excel.

The default salary basis is **Total days**. The alternative is **Working days**.

## 2. Attendance counts

Let:

- `M` = calendar days in the selected month.
- `P` = Present days, excluding holidays.
- `A` = Absent days, excluding holidays.
- `H` = Holiday days.

Holidays are the union of Sundays, selected company holidays, and uploaded Holiday/Weekly Off statuses. A date is counted once even if it qualifies in several ways. Saturdays receive no automatic holiday treatment unless marked or selected as holidays.

```text
P = Count of non-holiday days with status Present
A = Count of non-holiday days with status Absent
H = Count of distinct holiday dates

For complete, resolved attendance:
P + A + H = M
```

Holiday work can contribute actual hours and overtime, but does not add to the normal Present count. Holidays do not count as absence.

Present and Absent are whole-day counts. The app has no automatic half-day calculation. A short Present day remains Present and contributes its shortfall to late time.

Unknown/MIS statuses and missing dates within an uploaded employee's attendance require review. An employee entirely absent from the upload follows the separate manual-entry process in section 12.

## 3. Worked time

On import, the app uses the register's **Work Hrs** value. It does not automatically replace that value with the difference between imported punches.

When In/Out times are edited:

```text
Worked minutes = Out minutes - In minutes

If Out is earlier than In:
Worked minutes = Out minutes + 1,440 - In minutes
```

Example: `22:00` to `06:00` is `480 minutes = 8 hours`. Identical In/Out times yield zero minutes. No automatic break deduction is applied.

Time is stored in whole minutes and displayed as `H:MM`:

```text
Minutes = Hours x 60 + Minute component
Decimal hours = Minutes / 60

8:30 = 510 minutes = 8.5 decimal hours
```

Let `S` be shift hours and `s = S x 60` be shift minutes:

```text
Expected minutes = P x s
Expected hours = P x S

Actual minutes = Sum of worked minutes on Present and Holiday records
Actual hours = Actual minutes / 60
```

Editing a day's worked duration can also update its Out time from its In time. Using **Default** sets every day having at least one punch to a full shift, marks it Present, and fills the other punch. This replaces that day's worked duration with exactly the shift duration. Calendar holidays still remain holidays for payroll counts.

## 4. Salary and daily rate

Let `B` be the employee's monthly salary from the employee master, or its accepted payroll override. Salary is a monthly starting amount; it is not initially calculated as Present days multiplied by the daily rate.

```text
Total-days salary basis:
Salary divisor D = M
Daily rate R = B / M

Working-days salary basis:
Salary divisor D = M - H
Daily rate R = B / (M - H)
```

A zero or negative salary divisor is rejected.

For `B = Rs 30,000`, `M = 30`, and `H = 4`:

| Basis | Calculation | Daily rate before whole-rupee rounding |
| --- | --- | ---: |
| Total days | `30,000 / 30` | Rs 1,000 |
| Working days | `30,000 / 26` | Rs 1,153.846153... |

The chosen rate feeds absence deduction, late fine, and overtime payment. Holidays are not deducted separately from monthly salary.

## 5. Absence deduction

```text
Absence deduction = A x R
```

Example: `2 absent days x Rs 1,000 = Rs 2,000`.

## 6. Late time and late fine

The app defines late time as a shortfall in worked duration on non-holiday Present days. It does not compare arrival time against a scheduled shift start. The uploaded **Late Mins** and **Early Dep** columns are retained as source data but are not used in this formula.

For each eligible day `d`, let `w[d]` be its worked minutes:

```text
Daily late minutes L[d] = max(0, s - w[d])
Monthly late minutes L = Sum of L[d] over non-holiday Present days

Late fine = (L / s) x R
```

There is no late-time grace threshold in this formula. Absent and Holiday days do not add late minutes. Extra work on another day does not cancel a shortfall because each day is evaluated independently.

Example: for a 10-hour shift, 2 total hours short, and a daily rate of Rs 1,000:

```text
Late fine = (120 / 600) x 1,000 = Rs 200
```

## 7. Base deduction and net salary

Let `V` be advance, defaulting to zero when no advance is provided:

```text
Total deduction = Absence deduction + Late fine
Base net salary = B - Total deduction - V
```

The displayed **Deduction** column excludes Advance; Advance is subtracted separately. Net salary may be negative if deduction plus advance exceeds salary.

## 8. Overtime eligibility and amount

Overtime is calculated per day from worked duration, on Present and Holiday records:

```text
Daily excess E[d] = w[d] - s

Daily overtime O[d] = E[d], if E[d] > 15 minutes
                     0, otherwise

Monthly OT minutes O = Sum of O[d]
Monthly OT hours = O / 60
```

The threshold is strictly greater than 15 minutes. Once crossed, the entire excess is counted; 15 minutes are not subtracted.

| Excess on one day | Overtime counted |
| --- | ---: |
| 15 minutes | 0 minutes |
| 16 minutes | 16 minutes |
| 60 minutes | 60 minutes |

The configured overtime divisor `Q` depends on shift length:

| Shift hours | OT divisor Q |
| --- | ---: |
| 8 | 6 |
| 10 | 6 |
| 12 | 5 |

```text
OT payment = ((O / 60) / Q) x R
```

The app uses the underlying daily rate at full precision, rather than the rounded daily-rate display. The OT divisor and payment can be manually overridden.

The uploaded **OT Hrs** field is retained as source data but is not used to calculate overtime payment. Holiday work uses the same excess-over-shift rule: an 8-hour shift worked for exactly 8 hours on Sunday produces zero overtime.

Overtime is not calculated as monthly Actual hours minus monthly Expected hours. Daily shortfalls and daily overtime are evaluated separately.

## 9. Tiffin and net overtime payout

```text
If S > 8:
    Tiffin = P x Rs 10
Otherwise:
    Tiffin = Rs 0

Net overtime payout = OT payment + Tiffin
```

| Shift | Tiffin for 24 Present days |
| --- | ---: |
| 8 hours | Rs 0 |
| 10 hours | Rs 240 |
| 12 hours | Rs 240 |

Tiffin depends on shift length and Present count. It does not require any overtime. Holiday work does not increase tiffin because it is excluded from the normal Present count. Tiffin can also be overridden manually.

## 10. Complete automatic-calculation example

Inputs: monthly salary Rs 30,000; 30 calendar days; 10-hour shift; 4 holidays; 24 Present days; 2 Absent days; 120 late minutes; 600 eligible OT minutes; Rs 500 advance; Total-days salary basis.

| Item | Formula | Result |
| --- | --- | ---: |
| Daily rate | `30,000 / 30` | Rs 1,000 |
| Expected hours | `24 x 10` | 240 hours |
| Absence deduction | `2 x 1,000` | Rs 2,000 |
| Late fine | `(120 / 600) x 1,000` | Rs 200 |
| Total deduction | `2,000 + 200` | Rs 2,200 |
| Base net salary | `30,000 - 2,200 - 500` | Rs 27,300 |
| OT payment | `(10 / 6) x 1,000` | Rs 1,667 after rounding |
| Tiffin | `24 x 10` | Rs 240 |
| Net overtime payout | `1,666.666... + 240` | Rs 1,907 after rounding |
| Combined payout | `27,300 + 1,907` | Rs 29,207 |

The application shows base and overtime totals separately. Combined payout above is the sum of the two report payouts, not a separate application field.

## 11. Rounding, report totals, and calculated-row edits

Automatic currency results are rounded to whole rupees using:

```text
roundRupees(x) = sign(x) x floor(abs(x) + 0.5)

Base report total = Sum of each row's Base net salary
Overtime report total = Sum of each row's Net overtime payout
```

Half-rupee values round away from zero. Intermediate calculations retain precision, so adding displayed rounded components can occasionally differ from the displayed final total. Blank rows contribute nothing to report totals. Manual rows contribute their entered net amounts.

For normal rows calculated from uploaded attendance:

- Editing Present automatically adjusts `Absent = M - H - Present`.
- Editing Absent automatically adjusts `Present = M - H - Absent`.
- Changing Holidays requires Present and Absent to be supplied together, with all three counts totaling `M`.
- Editing shared fields, such as salary, shift, or daily rate, affects the base and overtime reports. The overtime salary column is the same salary input for normal calculated rows.
- A manual override replaces that field's formula. Changing an upstream value clears dependent overrides so relevant totals can recalculate; unrelated overrides remain.
- Reset removes the selected override and restores its calculation.
- Changing only the monthly Actual hours total does not change the daily records used for late time and overtime.
- Attendance edits require payroll to be recalculated.

## 12. Master employees missing from the upload

Example: the master has 10 employees and the attendance file contains 8. All 10 employees appear in each payroll report. The 2 missing employees have their code and name retained, with all payroll value cells blank until manual entry is enabled.

These missing employees are excluded from working-hours review and do not block calculating, navigating, or downloading payroll. The application does not invent attendance, mark them absent, or award a salary automatically.

- On `/base-payroll`, each missing employee has **Enter payroll manually**.
- On `/overtime`, each missing employee has **Enter overtime manually**.
- Manual base and manual overtime can be enabled independently. Neither requires entering attendance or enabling the other report's manual row.
- Untouched rows remain genuinely blank in downloaded Excel files, including when only the other report has been filled in.

After manual base entry is enabled, shift, salary, daily rate, and advance are initialized from the master and selected salary basis. Other numeric fields start at zero. Manual base daily-rate initialization uses calendar days, or calendar days minus Sundays and selected company holidays; no uploaded holiday data exists for that employee.

After manual overtime entry is enabled, any existing manual base salary, shift, daily rate, counts, and hours are copied once. If no manual base entry exists, salary and shift come from the master, daily rate uses the selected basis, and counts and hours start at zero. The OT divisor starts at 6 for 8/10-hour shifts and 5 for 12-hour shifts. OT hours, OT payment, tiffin, and net overtime payout start at zero.

Manual rows are direct entry: each accepted value is saved independently. Editing salary, counts, OT hours, OT payment, or tiffin does not automatically calculate the other fields or net amount. Enter and review the complete totals yourself. Later edits to one manual report do not overwrite the other. Automatic whole-rupee rounding is not applied to direct manual entries.

Manual values must be finite numbers within the configured limits. Counts and minute durations must be whole numbers; shifts must be 8, 10, or 12; the OT divisor must be positive. Only net payout fields may be negative. A manual numeric value cannot be reset to blank after entry is enabled; enter zero when appropriate. Manual rows do not require their counts to reconcile as a condition for saving each individual field.

Manual entries stay in the browser tab session and survive payroll rebuilding and reloads in that session. A new upload starts a new payroll session, and Exit clears the current session.

## 13. Implementation locations

- `lib/server/calculations.ts`: automatic base, late-fine, overtime, tiffin, and rounding formulas.
- `lib/server/parser.ts`: uploaded attendance fields and payroll-month dates.
- `lib/server/time.ts`: time parsing and overnight punch calculations.
- `lib/server/validation.ts`: holiday normalization and attendance review requirements.
- `lib/server/payroll-rules.ts`: calculated-row overrides, count reconciliation, and dependency updates.
- `lib/server/employees.ts`: master matching and missing-employee placeholders.
- `lib/payroll-session.ts`: session lifecycle and manual base/overtime entry.
- `lib/server/payroll-results.ts`: report rebuilding and blank/manual rows.
- `lib/server/export.ts`: Excel exports, including untouched blank rows.
- `components/payroll/payroll-table-page.tsx`: editing, manual-entry prompts, and report totals.
