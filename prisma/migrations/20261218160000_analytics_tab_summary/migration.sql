-- ANALYTICS-6 part 3 (#782, Cam 2026-12-18): the AI-written Summary at the bottom of each Analytics tab, kept so the
-- same summary is never paid for twice. Additive only: one new table, nothing existing is changed.
CREATE TABLE "AnalyticsTabSummary" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "tab" TEXT NOT NULL,
    "fromDate" TEXT NOT NULL,
    "toDate" TEXT NOT NULL,
    "shape" TEXT NOT NULL,
    "inputHash" TEXT,
    "body" TEXT,
    "model" TEXT,
    "tokensIn" INTEGER,
    "tokensOut" INTEGER,
    "writtenAt" TIMESTAMP(3),
    "failedHash" TEXT,
    "failedAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnalyticsTabSummary_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AnalyticsTabSummary_courseId_tab_fromDate_toDate_shape_key" ON "AnalyticsTabSummary"("courseId", "tab", "fromDate", "toDate", "shape");

ALTER TABLE "AnalyticsTabSummary" ADD CONSTRAINT "AnalyticsTabSummary_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
