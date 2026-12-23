# Remaining work

Phases 1–10 are built. Decisions are in `PLAN.md` (D36–D41 cover phases 7–10).

## Before this version is used
- [ ] Run `npm run db:migrate` (or `npm run db:deploy`) on the real database. The
      `payslip_line_role` migration adds `role`, `ledgerAccountId` and `loanId` to
      `PayslipLine`. It has only been applied to throwaway local databases.

## Known gaps
- Withholding tax on payments posted before D39 has no rate on its ledger line, so it is
  in the balance sheet but not in the withholding report or the Tax Center.
- Manual journals have no job picker.
- A job cannot be removed from one line of a document that has a job; set the job per line
  instead.
