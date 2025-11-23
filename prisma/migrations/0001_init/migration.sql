-- CreateEnum
-- none

-- CreateTable
CREATE TABLE "Ticket" (
    "id" SERIAL PRIMARY KEY,
    "sourceChannel" TEXT NOT NULL,
    "whatsappMessageId" TEXT,
    "whatsappGroupId" TEXT,
    "sender" TEXT,
    "rawMessage" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "Ticket_whatsappMessageId_key" ON "Ticket"("whatsappMessageId");

CREATE TABLE "AnalysisReport" (
    "id" SERIAL PRIMARY KEY,
    "ticketId" INTEGER NOT NULL REFERENCES "Ticket"("id") ON DELETE CASCADE,
    "summary" TEXT NOT NULL,
    "rootCause" TEXT NOT NULL,
    "suggestedFix" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "AnalysisSuspectedFile" (
    "id" SERIAL PRIMARY KEY,
    "analysisReportId" INTEGER NOT NULL REFERENCES "AnalysisReport"("id") ON DELETE CASCADE,
    "projectName" TEXT NOT NULL,
    "repoUrl" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "lineStart" INTEGER NOT NULL,
    "lineEnd" INTEGER NOT NULL,
    "snippet" TEXT NOT NULL
);
