-- AlterTable
ALTER TABLE "CourseInquiry" ADD COLUMN     "saidYesAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PipelineNote" (
    "id" TEXT NOT NULL,
    "inquiryId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "authorId" TEXT,
    "authorName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PipelineNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PipelineEmail" (
    "id" TEXT NOT NULL,
    "inquiryId" TEXT NOT NULL,
    "callId" TEXT,
    "toEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sentById" TEXT,
    "sentByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PipelineEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PipelineNote_inquiryId_createdAt_idx" ON "PipelineNote"("inquiryId", "createdAt");

-- CreateIndex
CREATE INDEX "PipelineEmail_inquiryId_createdAt_idx" ON "PipelineEmail"("inquiryId", "createdAt");

-- AddForeignKey
ALTER TABLE "PipelineNote" ADD CONSTRAINT "PipelineNote_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "CourseInquiry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PipelineEmail" ADD CONSTRAINT "PipelineEmail_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "CourseInquiry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
