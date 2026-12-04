CREATE TABLE "source_sections" (
	"bookId" uuid NOT NULL,
	"id" text NOT NULL,
	"chapter" text NOT NULL,
	"page" integer NOT NULL,
	"locations" jsonb NOT NULL,
	"warnings" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "extractedPages" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "source_sections" ADD CONSTRAINT "source_sections_bookId_books_id_fk" FOREIGN KEY ("bookId") REFERENCES "public"."books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "book_source_section" ON "source_sections" USING btree ("bookId","id");