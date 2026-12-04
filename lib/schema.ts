import {
  pgTable,
  text,
  integer,
  jsonb,
  timestamp,
  uuid,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { ReadingState, SectionCards } from "./model";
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
    data: jsonb().$type<SectionCards>().notNull(),
  },
  (t) => [uniqueIndex("run_part").on(t.runId, t.part)],
);
export const attempts = pgTable("attempts", {
  id: uuid().primaryKey(),
  runId: uuid()
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" }),
  part: integer().notNull(),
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
    locations: jsonb().$type<{ id: string; bbox?: number[] }[]>().notNull(),
    warnings: jsonb().$type<string[]>().notNull(),
  },
  (t) => [uniqueIndex("book_source_section").on(t.bookId, t.id)],
);
