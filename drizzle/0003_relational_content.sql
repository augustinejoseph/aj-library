CREATE TABLE "extraction_batches" (
	"bookId" uuid NOT NULL,
	"start" integer NOT NULL,
	"end" integer NOT NULL,
	"bytes" integer NOT NULL,
	CONSTRAINT "extraction_batches_bookId_start_pk" PRIMARY KEY("bookId","start")
);
--> statement-breakpoint
CREATE TABLE "result_cards" (
	"runId" uuid NOT NULL,
	"part" integer NOT NULL,
	"ordinal" integer NOT NULL,
	"id" text NOT NULL,
	"title" text NOT NULL,
	"idea" text NOT NULL,
	"arguments" text[] NOT NULL,
	"examples" text[] NOT NULL,
	"caveats" text[] NOT NULL,
	"sources" text[] NOT NULL,
	CONSTRAINT "result_cards_runId_part_ordinal_pk" PRIMARY KEY("runId","part","ordinal")
);
--> statement-breakpoint
CREATE TABLE "source_paragraphs" (
	"bookId" uuid NOT NULL,
	"sectionId" text NOT NULL,
	"ordinal" integer NOT NULL,
	"id" text NOT NULL,
	"text" text NOT NULL,
	"bbox" double precision[],
	"image" text,
	CONSTRAINT "source_paragraphs_bookId_sectionId_ordinal_pk" PRIMARY KEY("bookId","sectionId","ordinal")
);
--> statement-breakpoint
CREATE FUNCTION public.aj_library_text_array(value jsonb) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$ SELECT ARRAY(SELECT jsonb_array_elements_text(value)) $$;
--> statement-breakpoint
ALTER TABLE "source_sections" ALTER COLUMN "warnings" SET DATA TYPE text[] USING public.aj_library_text_array("warnings");--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "sourceWarnings" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "sectionId" text;--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "coveredSections" text[];--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "categories" text[];--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "gaps" text[];--> statement-breakpoint
ALTER TABLE "source_sections" ADD COLUMN "ordinal" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "source_sections" ADD COLUMN "rangeStart" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "source_sections" ADD COLUMN "width" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "source_sections" ADD COLUMN "height" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "extraction_batches" ADD CONSTRAINT "extraction_batches_bookId_books_id_fk" FOREIGN KEY ("bookId") REFERENCES "public"."books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_cards" ADD CONSTRAINT "result_cards_runId_runs_id_fk" FOREIGN KEY ("runId") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_paragraphs" ADD CONSTRAINT "source_paragraphs_bookId_books_id_fk" FOREIGN KEY ("bookId") REFERENCES "public"."books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
UPDATE results SET "sectionId"=data->>'sectionId',
  "coveredSections"=CASE WHEN data ? 'coveredSections' THEN public.aj_library_text_array(data->'coveredSections') ELSE NULL END,
  categories=public.aj_library_text_array(data->'categories'), gaps=public.aj_library_text_array(data->'gaps');
--> statement-breakpoint
INSERT INTO result_cards ("runId",part,ordinal,id,title,idea,arguments,examples,caveats,sources)
SELECT r."runId",r.part,(c.ordinality-1)::integer,c.value->>'id',c.value->>'title',c.value->>'idea',
  public.aj_library_text_array(c.value->'arguments'),public.aj_library_text_array(c.value->'examples'),
  public.aj_library_text_array(c.value->'caveats'),public.aj_library_text_array(c.value->'sources')
FROM results r CROSS JOIN LATERAL jsonb_array_elements(r.data->'cards') WITH ORDINALITY c(value,ordinality);
--> statement-breakpoint
ALTER TABLE results ALTER COLUMN "sectionId" SET NOT NULL, ALTER COLUMN categories SET NOT NULL, ALTER COLUMN gaps SET NOT NULL;
--> statement-breakpoint
DROP FUNCTION public.aj_library_text_array(jsonb);
--> statement-breakpoint
ALTER TABLE source_sections ALTER COLUMN ordinal DROP DEFAULT, ALTER COLUMN "rangeStart" DROP DEFAULT,
  ALTER COLUMN width DROP DEFAULT, ALTER COLUMN height DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "results" DROP COLUMN "data";--> statement-breakpoint
ALTER TABLE "source_sections" DROP COLUMN "locations";