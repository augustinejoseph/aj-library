CREATE TABLE "ai_quota" (
	"id" text PRIMARY KEY NOT NULL,
	"nextAt" timestamp with time zone NOT NULL,
	"dayStart" timestamp with time zone NOT NULL,
	"tokens" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "summaries" (
	"runId" uuid NOT NULL,
	"key" text NOT NULL,
	"summary" text NOT NULL,
	CONSTRAINT "summaries_runId_key_pk" PRIMARY KEY("runId","key")
);
--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "resumeAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "summaries" ADD CONSTRAINT "summaries_runId_runs_id_fk" FOREIGN KEY ("runId") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;