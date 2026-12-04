ALTER TABLE "books" ADD COLUMN "processingLease" uuid;--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "processingLeaseUntil" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "books" DROP COLUMN "workflowId";--> statement-breakpoint
ALTER TABLE "runs" DROP COLUMN "workflowId";