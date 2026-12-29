-- CreateEnum
CREATE TYPE "FbrEnvironment" AS ENUM ('SANDBOX', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "FbrStatus" AS ENUM ('QUEUED', 'ACCEPTED', 'REJECTED', 'OFFLINE');

-- CreateEnum
CREATE TYPE "FbrRegistrationType" AS ENUM ('REGISTERED', 'UNREGISTERED');

-- CreateEnum
CREATE TYPE "FbrReferenceKind" AS ENUM ('PROVINCE', 'UOM', 'HS_CODE', 'SALE_TYPE', 'DOC_TYPE', 'SRO_ITEM');

-- AlterTable
ALTER TABLE "organization" ADD COLUMN     "fbrBusinessNature" TEXT,
ADD COLUMN     "fbrDefaultScenarioId" TEXT,
ADD COLUMN     "fbrEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "fbrEnvironment" "FbrEnvironment" NOT NULL DEFAULT 'SANDBOX',
ADD COLUMN     "fbrLogoUrl" TEXT,
ADD COLUMN     "fbrProductionToken" TEXT,
ADD COLUMN     "fbrProductionTokenSetAt" TIMESTAMP(3),
ADD COLUMN     "fbrProvince" TEXT,
ADD COLUMN     "fbrReferenceSyncedAt" TIMESTAMP(3),
ADD COLUMN     "fbrSandboxToken" TEXT,
ADD COLUMN     "fbrSandboxTokenSetAt" TIMESTAMP(3),
ADD COLUMN     "fbrSector" TEXT,
ADD COLUMN     "fbrSoftwareRegNo" TEXT;

-- AlterTable
ALTER TABLE "document" ADD COLUMN     "fbrAlertedAt" TIMESTAMP(3),
ADD COLUMN     "fbrAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "fbrEnvironment" "FbrEnvironment",
ADD COLUMN     "fbrErrors" JSONB,
ADD COLUMN     "fbrInvoiceNumber" TEXT,
ADD COLUMN     "fbrLockedUntil" TIMESTAMP(3),
ADD COLUMN     "fbrNextAttemptAt" TIMESTAMP(3),
ADD COLUMN     "fbrQueuedAt" TIMESTAMP(3),
ADD COLUMN     "fbrRequest" TEXT,
ADD COLUMN     "fbrResponse" JSONB,
ADD COLUMN     "fbrScenarioId" TEXT,
ADD COLUMN     "fbrStatus" "FbrStatus",
ADD COLUMN     "fbrSubmittedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "item" ADD COLUMN     "fbrRetailPrice" DECIMAL(18,4),
ADD COLUMN     "fbrSaleType" TEXT,
ADD COLUMN     "fbrUom" TEXT,
ADD COLUMN     "hsCode" TEXT,
ADD COLUMN     "sroItemSerialNo" TEXT,
ADD COLUMN     "sroScheduleNo" TEXT;

-- AlterTable
ALTER TABLE "party" ADD COLUMN     "fbrProvince" TEXT,
ADD COLUMN     "fbrRegistrationType" "FbrRegistrationType",
ADD COLUMN     "fbrStatlCheckedAt" TIMESTAMP(3),
ADD COLUMN     "fbrStatlStatus" TEXT;

-- CreateTable
CREATE TABLE "fbr_api_log" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "documentId" TEXT,
    "endpoint" TEXT NOT NULL,
    "environment" "FbrEnvironment" NOT NULL,
    "requestHash" TEXT,
    "httpStatus" INTEGER,
    "statusCode" TEXT,
    "outcome" TEXT NOT NULL,
    "errors" JSONB,
    "durationMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fbr_api_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fbr_reference" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "FbrReferenceKind" NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "refreshedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fbr_reference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fbr_api_log_organizationId_createdAt_idx" ON "fbr_api_log"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "fbr_api_log_organizationId_documentId_idx" ON "fbr_api_log"("organizationId", "documentId");

-- CreateIndex
CREATE INDEX "fbr_reference_organizationId_kind_description_idx" ON "fbr_reference"("organizationId", "kind", "description");

-- CreateIndex
CREATE UNIQUE INDEX "fbr_reference_organizationId_kind_code_key" ON "fbr_reference"("organizationId", "kind", "code");

-- CreateIndex
CREATE INDEX "document_fbrStatus_fbrNextAttemptAt_idx" ON "document"("fbrStatus", "fbrNextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "document_organizationId_fbrInvoiceNumber_key" ON "document"("organizationId", "fbrInvoiceNumber");

-- AddForeignKey
ALTER TABLE "fbr_api_log" ADD CONSTRAINT "fbr_api_log_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fbr_api_log" ADD CONSTRAINT "fbr_api_log_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fbr_reference" ADD CONSTRAINT "fbr_reference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

