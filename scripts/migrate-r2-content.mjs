import "../config/load-env.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import {
  S3Client,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { consolidate } from "../lib/model.ts";

async function saveSections(tx, bookId, sections, start) {
  for (const [ordinal, s] of sections.entries()) {
    await tx`insert into source_sections ${tx([
      {
        bookId,
        id: s.id,
        chapter: s.chapter,
        page: s.page,
        ordinal,
        rangeStart: start,
        width: s.width,
        height: s.height,
        warnings: s.warnings,
      },
    ])}
      on conflict ("bookId",id) do update set chapter=excluded.chapter,page=excluded.page,
      ordinal=excluded.ordinal,"rangeStart"=excluded."rangeStart",width=excluded.width,height=excluded.height,warnings=excluded.warnings`;
    await tx`delete from source_paragraphs where "bookId"=${bookId} and "sectionId"=${s.id}`;
    if (s.paragraphs.length)
      await tx`insert into source_paragraphs ${tx(
        s.paragraphs.map((p, ordinal) => ({
          bookId,
          sectionId: s.id,
          ordinal,
          id: p.id,
          text: p.text,
          bbox: p.bbox ?? null,
          image: p.image ?? null,
        })),
      )}`;
  }
}
async function verifySections(tx, bookId, sections) {
  if (!sections.length) return;
  const stored =
    await tx`select * from source_paragraphs where "bookId"=${bookId}
    and "sectionId" in ${tx(sections.map((s) => s.id))} order by ordinal`;
  for (const section of sections) {
    const actual = stored
      .filter((p) => p.sectionId === section.id)
      .map((p) => ({
        id: p.id,
        text: p.text,
        ...(p.bbox ? { bbox: p.bbox } : {}),
        ...(p.image ? { image: p.image } : {}),
      }));
    assert.deepEqual(
      actual,
      section.paragraphs,
      `Paragraph verification failed for ${section.id}`,
    );
  }
}
export async function migrateContent(sql, read, remove, cleanup = false) {
  for (const book of await sql`select * from books order by "createdAt"`) {
    const prefix = `books/${book.id}`;
    const removable = [];
    const source = await read(`${prefix}/source.json`);
    if (source) {
      assert.equal(
        source.version,
        book.sourceVersion || `${book.hash}:extract-v1`,
      );
      await sql.begin(async (tx) => {
        await tx`select id from books where id=${book.id} for update`;
        await saveSections(tx, book.id, source.sections, 0);
        await tx`update books set "sourceWarnings"=${source.warnings} where id=${book.id}`;
        await verifySections(tx, book.id, source.sections);
      });
      removable.push(`${prefix}/source.json`);
    }
    for (let start = 0; start < book.pageCount; start += 20) {
      const key = `${prefix}/ranges/${start}.json`;
      const sections = await read(key);
      if (!sections) continue;
      await sql.begin(async (tx) => {
        await tx`select id from books where id=${book.id} for update`;
        if (!source) await saveSections(tx, book.id, sections, start);
        await verifySections(tx, book.id, sections);
        await tx`insert into extraction_batches ("bookId",start,"end",bytes)
          values (${book.id},${start},${Math.min(start + 20, book.pageCount)},${Buffer.byteLength(JSON.stringify(sections))})
          on conflict ("bookId",start) do nothing`;
      });
      removable.push(key);
    }
    for (const run of await sql`select * from runs where "bookId"=${book.id} `) {
      const key = `${prefix}/versions/${run.id}.json`;
      const published = await read(key);
      if (!published) continue;
      const groups =
        await sql`select * from results where "runId"=${run.id} order by part`;
      const cards =
        await sql`select * from result_cards where "runId"=${run.id} order by ordinal`;
      assert.equal(
        groups.length,
        run.total,
        "Completed run is missing results",
      );
      const sections =
        source?.sections ||
        (await sql`select id,chapter from source_sections where "bookId"=${book.id}`);
      const actual = consolidate(
        groups.map((g) => ({
          sectionId: g.sectionId,
          ...(g.coveredSections ? { coveredSections: g.coveredSections } : {}),
          categories: g.categories,
          gaps: g.gaps,
          cards: cards
            .filter((c) => c.part === g.part)
            .map(({ runId, part, ordinal, ...c }) => c),
        })),
        { sections },
      );
      assert.deepEqual(
        actual,
        published,
        `Version verification failed for ${run.id}`,
      );
      removable.push(key);
    }
    if (cleanup) for (const key of removable) await remove(key);
    console.log(
      `${book.id}: verified ${removable.length} artifacts${cleanup ? " and removed them from R2" : "; legacy R2 artifacts retained"}`,
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  // Run with the app stopped, after db:migrate. No book or cover is deleted.
  const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
  const r2 = new S3Client({
    region: "auto",
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  });
  const bucket = process.env.R2_BUCKET;
  const cleanup = process.argv.includes("--delete-migrated");
  async function read(key) {
    try {
      const object = await r2.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      return JSON.parse(await object.Body.transformToString());
    } catch (error) {
      if (error.$metadata?.httpStatusCode === 404) return null;
      throw error;
    }
  }

  try {
    await migrateContent(
      sql,
      read,
      (key) => r2.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })),
      cleanup,
    );
  } finally {
    await sql.end();
    r2.destroy();
  }
}
