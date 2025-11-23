-- DropForeignKey
ALTER TABLE "AnalysisReport" DROP CONSTRAINT "AnalysisReport_ticketId_fkey";

-- DropForeignKey
ALTER TABLE "AnalysisSuspectedFile" DROP CONSTRAINT "AnalysisSuspectedFile_analysisReportId_fkey";

-- AlterTable
ALTER TABLE "Config" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Ticket" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AddForeignKey
ALTER TABLE "AnalysisReport" ADD CONSTRAINT "AnalysisReport_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisSuspectedFile" ADD CONSTRAINT "AnalysisSuspectedFile_analysisReportId_fkey" FOREIGN KEY ("analysisReportId") REFERENCES "AnalysisReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
