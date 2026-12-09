ALTER TABLE "attempts" ADD COLUMN "taskKey" text;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "sectionTitle" text;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "sectionIds" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
-- Recover passage identity from existing runs/results without inventing token counts.
UPDATE "attempts" AS a
SET "taskKey" = 'cards:' || a."part"
FROM "runs" AS r
WHERE a."runId" = r."id" AND a."part" < r."total";
--> statement-breakpoint
UPDATE "attempts" AS a
SET "sectionIds" = coalesce(result."coveredSections", ARRAY[result."sectionId"]),
    "sectionTitle" = section."chapter" || ' · card passage ' || (a."part" + 1)
FROM "results" AS result
JOIN "runs" AS r ON r."id" = result."runId"
JOIN "source_sections" AS section ON section."bookId" = r."bookId" AND section."id" = result."sectionId"
WHERE a."runId" = result."runId" AND a."part" = result."part" AND a."part" < r."total";
