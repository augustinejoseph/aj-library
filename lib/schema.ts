import {
  pgTable,
  text,
  integer,
  jsonb,
  timestamp,
  uuid,
  uniqueIndex,
  primaryKey,
  doublePrecision,
  index,
  foreignKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { ReadingState } from "./model";
import type { QuotaWindow } from "./groq-quota";
export const users = pgTable("users", {
  id: text().primaryKey(),
  email: text().notNull().unique(),
});
export const books = pgTable(
  "books",
  {
    id: uuid().primaryKey(),
    owner: text()
      .notNull()
      .references(() => users.id),
    hash: text().notNull(),
    title: text().notNull(),
    author: text().notNull().default("Unknown author"),
    format: text().notNull(),
    size: integer().notNull(),
    key: text().notNull(),
    status: text().notNull().default("uploading"),
    error: text(),
    pageCount: integer().notNull().default(0),
    extractedPages: integer().notNull().default(0),
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    categories: jsonb().$type<string[]>().notNull().default([]),
    suggestions: jsonb().$type<string[]>().notNull().default([]),
    activeVersion: uuid(),
    sourceVersion: text(),
    sourceWarnings: text().array().notNull().default([]),
    state: jsonb()
      .$type<ReadingState>()
      .notNull()
      .default({ progress: {}, annotations: [] }),
    processingLease: uuid(),
    processingLeaseUntil: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("owner_book_hash").on(t.owner, t.hash)],
);
export const runs = pgTable("runs", {
  id: uuid().primaryKey(),
  bookId: uuid()
    .notNull()
    .references(() => books.id, { onDelete: "cascade" }),
  model: text().notNull(),
  sourceVersion: text().notNull(),
  promptVersion: text().notNull(),
  status: text().notNull().default("queued"),
  pricing: jsonb().$type<{ prompt: number; completion: number }>().notNull(),
  estimate: jsonb()
    .$type<{ input: number; output: number; cost: number }>()
    .notNull(),
  total: integer().notNull(),
  completed: integer().notNull().default(0),
  resumeAt: timestamp({ withTimezone: true }),
  error: text(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
export const results = pgTable(
  "results",
  {
    runId: uuid()
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    part: integer().notNull(),
    sectionId: text().notNull(),
    coveredSections: text().array(),
    categories: text().array().notNull(),
    gaps: text().array().notNull(),
  },
  (t) => [uniqueIndex("run_part").on(t.runId, t.part)],
);
export const attempts = pgTable("attempts", {
  id: uuid().primaryKey(),
  runId: uuid()
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" }),
  part: integer().notNull(),
  taskKey: text(),
  sectionTitle: text(),
  sectionIds: text().array().notNull().default([]),
  status: text().notNull(),
  providerId: text(),
  input: integer(),
  output: integer(),
  cost: text(),
  error: text(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
export const receipts = pgTable("receipts", {
  id: uuid().primaryKey(),
  bookId: uuid()
    .notNull()
    .references(() => books.id, { onDelete: "cascade" }),
});
export const settings = pgTable("settings", {
  owner: text()
    .primaryKey()
    .references(() => users.id),
  model: text().notNull(),
});
export type Book = typeof books.$inferSelect;
export type Run = typeof runs.$inferSelect;

export const sourceSections = pgTable(
  "source_sections",
  {
    bookId: uuid()
      .notNull()
      .references(() => books.id, { onDelete: "cascade" }),
    id: text().notNull(),
    chapter: text().notNull(),
    page: integer().notNull(),
    ordinal: integer().notNull(),
    rangeStart: integer().notNull(),
    width: doublePrecision().notNull(),
    height: doublePrecision().notNull(),
    warnings: text().array().notNull(),
  },
  (t) => [uniqueIndex("book_source_section").on(t.bookId, t.id)],
);

export const sourceParagraphs = pgTable(
  "source_paragraphs",
  {
    bookId: uuid()
      .notNull()
      .references(() => books.id, { onDelete: "cascade" }),
    sectionId: text().notNull(),
    ordinal: integer().notNull(),
    id: text().notNull(),
    text: text().notNull(),
    bbox: doublePrecision().array(),
    image: text(),
  },
  (t) => [
    primaryKey({ columns: [t.bookId, t.sectionId, t.ordinal] }),
    foreignKey({
      columns: [t.bookId, t.sectionId],
      foreignColumns: [sourceSections.bookId, sourceSections.id],
    }).onDelete("cascade"),
    index("source_paragraph_search").using(
      "gin",
      sql`to_tsvector('simple', ${t.text})`,
    ),
  ],
);

export const extractionBatches = pgTable(
  "extraction_batches",
  {
    bookId: uuid()
      .notNull()
      .references(() => books.id, { onDelete: "cascade" }),
    start: integer().notNull(),
    end: integer().notNull(),
    bytes: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.bookId, t.start] })],
);

export const resultCards = pgTable(
  "result_cards",
  {
    runId: uuid()
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    part: integer().notNull(),
    ordinal: integer().notNull(),
    id: text().notNull(),
    title: text().notNull(),
    idea: text().notNull(),
    arguments: text().array().notNull(),
    examples: text().array().notNull(),
    caveats: text().array().notNull(),
    sources: text().array().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.part, t.ordinal] }),
    foreignKey({
      columns: [t.runId, t.part],
      foreignColumns: [results.runId, results.part],
    }).onDelete("cascade"),
    index("result_card_search").using(
      "gin",
      sql`to_tsvector('simple', ${t.title} || ' ' || ${t.idea})`,
    ),
  ],
);

// One shared quota ledger reserves budgets across books and server instances.
export const aiQuota = pgTable("ai_quota", {
  window: jsonb()
    .$type<QuotaWindow>()
    .notNull()
    .default({ requests: [], dailyRequests: 0 }),
  id: text().primaryKey(),
  nextAt: timestamp({ withTimezone: true }).notNull(),
  dayStart: timestamp({ withTimezone: true }).notNull(),
  tokens: integer().notNull().default(0),
});
export const summaries = pgTable(
  "summaries",
  {
    runId: uuid()
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    key: text().notNull(),
    summary: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.key] })],
);
