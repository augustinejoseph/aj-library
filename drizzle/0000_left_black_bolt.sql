CREATE TABLE "attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"runId" uuid NOT NULL,
	"part" integer NOT NULL,
	"status" text NOT NULL,
	"providerId" text,
	"input" integer,
	"output" integer,
	"cost" text,
	"error" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "books" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"hash" text NOT NULL,
	"title" text NOT NULL,
	"author" text DEFAULT 'Unknown author' NOT NULL,
	"format" text NOT NULL,
	"size" integer NOT NULL,
	"key" text NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"error" text,
	"pageCount" integer DEFAULT 0 NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"suggestions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"activeVersion" uuid,
	"sourceVersion" text,
	"state" jsonb DEFAULT '{"progress":{},"annotations":[]}'::jsonb NOT NULL,
	"workflowId" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "receipts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"bookId" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "results" (
	"runId" uuid NOT NULL,
	"part" integer NOT NULL,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"bookId" uuid NOT NULL,
	"model" text NOT NULL,
	"sourceVersion" text NOT NULL,
	"promptVersion" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"pricing" jsonb NOT NULL,
	"estimate" jsonb NOT NULL,
	"total" integer NOT NULL,
	"completed" integer DEFAULT 0 NOT NULL,
	"error" text,
	"workflowId" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"owner" text PRIMARY KEY NOT NULL,
	"model" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_runId_runs_id_fk" FOREIGN KEY ("runId") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_owner_users_id_fk" FOREIGN KEY ("owner") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_bookId_books_id_fk" FOREIGN KEY ("bookId") REFERENCES "public"."books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "results" ADD CONSTRAINT "results_runId_runs_id_fk" FOREIGN KEY ("runId") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_bookId_books_id_fk" FOREIGN KEY ("bookId") REFERENCES "public"."books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_owner_users_id_fk" FOREIGN KEY ("owner") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "owner_book_hash" ON "books" USING btree ("owner","hash");--> statement-breakpoint
CREATE UNIQUE INDEX "run_part" ON "results" USING btree ("runId","part");