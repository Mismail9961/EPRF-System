# Remaining work

Status as of 2026-12-23. Phases 1–6 are complete and committed. Phase 7 (Payroll) is
mostly built; phases 8–10 have not been started. Follow `PLAN.md` and `CLAUDE.md` for
everything below.

## Phase 7 — Payroll (finish)

Done: payroll engine (`src/lib/payroll.ts`, tests in `tests/unit/payroll.test.ts`),
posting (`src/server/posting/payroll.ts`), services in `src/server/services/payroll/`,
actions in `src/server/actions/payroll.ts`, and these pages under `/employees`:
list, new, `[id]`, `[id]/edit`, components, payroll-settings (rules, accounts, tax
slabs, departments, designations), periods, generation (+ run detail), salary-payments
(+ payslip page), loans redirect; payslip PDF at `/api/pdf/payslip/[id]`.

Still to do:
- [ ] **Attendance page** `/employees/attendance`. The service exists
      (`attendanceSheet`, `saveAttendance`, `attendanceSummary` in
      `services/payroll/attendance.ts`) and so does the `saveAttendance` action. It needs a
      daily sheet (date picker, a row per employee: status, overtime hours, leave
      type, note) plus a period summary table. The sidebar already links to it, so it
      shows a 404 until it is built.
- [ ] Leave requests and leave balances (`LeaveRequest`, `LeaveBalance` models exist,
      no UI or service). For now, attendance status LEAVE with an unpaid leave type
      is what reduces pay.
- [ ] Exporters for employees and the payroll register (`src/server/exports/`), then
      add `exportEntity` to those lists.
- [ ] A `D36` entry in `PLAN.md` recording the payroll decisions:
      - payslip lines store their role, account and loan (schema change on `PayslipLine`);
      - the run lifecycle is draft → approved → posted → paid, with void by reversal;
      - one journal per salary payment;
      - loan recovery happens at posting;
      - attendance is locked once the run is approved;
      - system components are matched by their provisioned names.
- [ ] Preview check of the employee form, run page and pay-salaries screen (no local
      DB, so check with static props as the earlier phases did).
- [ ] Run `npm run db:migrate` once a database is available: the `PayslipLine`
      schema gained `role`, `ledgerAccountId` and `loanId`.

## Phase 8 — Job Center
- [ ] Jobs CRUD (`/jobs`), job codes, status, customer link.
- [ ] Tag document lines, expenses and payslips with `jobId`, then carry it to `JournalLine.jobId`.
- [ ] Job profitability from the ledger (revenue − cost per job), with drill-down.

## Phase 9 — Reporting
- [ ] The 25 reports in `PLAN.md` under `/reports/<slug>`, each reading the ledger (Trial
      Balance, P&L, Balance Sheet, Cash Flow, General Ledger, AR/AP aging, sales and
      purchase by party and item, tax reports, stock valuation, payroll summary, …).
- [ ] Analytics page (`/analytics`).
- [ ] CSV/XLSX/PDF export for each report.

## Phase 10 — Hardening
- [ ] `npm run seed`: a demo company with 6 months of data.
- [ ] Playwright e2e: signup → customer → item → invoice → payment → Trial Balance
      balances → P&L shows the sale.
- [ ] Responsive and accessibility pass across all modules.
- [ ] Run everything end to end against a real Postgres database. Nothing has been
      run against a live DB yet. Verification so far is unit tests, typecheck, lint,
      build, and UI previews with static data.

## Known issues
- An advance invoice that has been applied can show a negative open amount.
