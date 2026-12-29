# Remaining work

Phases 1–10 are built. Decisions are in `PLAN.md` (D36–D41 cover phases 7–10).

## Before this version is used
- [ ] Run `npm run db:migrate` (or `npm run db:deploy`) on the real database. The
      `payslip_line_role` migration adds `role`, `ledgerAccountId` and `loanId` to
      `PayslipLine`. It has only been applied to throwaway local databases.

- [ ] Run the `fbr_digital_invoicing` migration (`npm run db:deploy`). It only adds
      nullable columns, two tables and four enums.
- [ ] Set `FBR_TOKEN_KEY`, `CRON_SECRET` and the static-IP variables (README → FBR Digital
      Invoicing) before any company turns FBR on.

## FBR Digital Invoicing: still to do before go-live (guide §8, §10)
- [ ] Pass the sandbox scenarios with a real pilot business and a real PRAL sandbox token.
      The flow was exercised end to end against a stand-in for PRAL, not PRAL itself.
- [ ] Confirm with PRAL: QR content and printed size (spec 1 × 1 inch vs Rule 150R 7 × 7 mm),
      that a credit note is sent as "Debit Note" with `invoiceRefNo`, and whether the
      software registration number is per software or per business.
- [ ] Print an accepted invoice on a real printer and check the QR scans.
- [ ] Further tax (unregistered buyers), extra tax and tax withheld at source are sent as 0:
      Ledgerly's lines carry one tax rate, so these taxes are not charged or posted. FBR will
      refuse scenarios that need them until lines can carry them.
- [ ] Third Schedule goods: the printed retail price is sent, but Ledgerly still charges tax
      on the sale value, not on retail price.
- [ ] Federal excise (SRO 1666/1667 of 2026): `fedPayable` is sent as 0 and the six new FED
      fields are not supported until PRAL publishes them in the API.
- [ ] Daily reconciliation against the FBR portal is manual; the API log and the counts in
      settings are what Ledgerly offers.

## Known gaps
- Withholding tax on payments posted before D39 has no rate on its ledger line, so it is
  in the balance sheet but not in the withholding report or the Tax Center.
