-- CreateEnum
CREATE TYPE "PayslipLineRole" AS ENUM ('BASIC', 'COMPONENT', 'OVERTIME', 'ABSENCE', 'PF', 'TAX', 'LOAN');

-- AlterTable
ALTER TABLE "payslip_line" ADD COLUMN     "ledgerAccountId" TEXT,
ADD COLUMN     "loanId" TEXT,
ADD COLUMN     "role" "PayslipLineRole" NOT NULL DEFAULT 'COMPONENT';

-- AddForeignKey
ALTER TABLE "payslip_line" ADD CONSTRAINT "payslip_line_ledgerAccountId_fkey" FOREIGN KEY ("ledgerAccountId") REFERENCES "ledger_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslip_line" ADD CONSTRAINT "payslip_line_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "employee_loan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
