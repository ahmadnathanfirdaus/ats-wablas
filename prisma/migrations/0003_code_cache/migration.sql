CREATE TABLE "CodeCache" (
    "id" SERIAL PRIMARY KEY,
    "projectId" INTEGER NOT NULL,
    "projectName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "lastSynced" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "CodeCache_projectId_filePath_key" ON "CodeCache"("projectId", "filePath");
