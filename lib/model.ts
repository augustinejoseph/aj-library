import { z } from "zod";
export type Paragraph = {
  id: string;
  text: string;
  bbox?: number[];
  image?: string;
};
export type Section = {
  id: string;
  chapter: string;
  page: number;
  width: number;
  height: number;
  paragraphs: Paragraph[];
  warnings: string[];
  coveredSections?: string[];
};
export type Source = {
  version: string;
  sections: Section[];
  warnings: string[];
};
export type Card = {
  id: string;
  title: string;
  idea: string;
  arguments: string[];
  examples: string[];
  caveats: string[];
  sources: string[];
};
export type SectionCards = {
  summary?: string;
  bookSummary?: string;
  sectionId: string;
  coveredSections?: string[];
  cards: Card[];
  categories: string[];
  gaps: string[];
};
export const generatedSchema = z.object({
  cards: z
    .array(
      z.object({
        title: z.string().min(1).max(300),
        idea: z.string().min(1).max(5000),
        arguments: z.array(z.string().max(5000)).max(30),
        examples: z.array(z.string().max(5000)).max(30),
        caveats: z.array(z.string().max(5000)).max(30),
        sources: z.array(z.string().max(150)).min(1).max(100),
      }),
    )
    .max(80),
  categories: z.array(z.string().min(1).max(60)).max(10),
  gaps: z.array(z.string().max(1000)).max(100),
});
export function validateCards(
  output: unknown,
  section: Section,
  part: number,
): SectionCards {
  const result = generatedSchema.parse(output);
  const ids = new Set(
    section.paragraphs.filter((p) => p.text.trim()).map((p) => p.id),
  );
  for (const card of result.cards)
    if (card.sources.some((id) => !ids.has(id)))
      throw new Error("AI returned a source outside the supplied passage");
  if (!result.cards.length && !result.gaps.length)
    throw new Error("AI returned neither cards nor a coverage gap");
  return {
    ...result,
    sectionId: section.id,
    ...(section.coveredSections
      ? { coveredSections: section.coveredSections }
      : {}),
    cards: result.cards.map((card, i) => ({
      ...card,
      id: `${section.id}-${part}-${i}`,
    })),
  };
}
export function parts(section: Section, limit = 16000): Section[] {
  const chunks: Section[] = [];
  let paragraphs: Paragraph[] = [];
  let length = 0;
  for (const paragraph of section.paragraphs) {
    if (length + paragraph.text.length > limit && paragraphs.length) {
      chunks.push({ ...section, paragraphs });
      paragraphs = [];
      length = 0;
    }
    // Split oversized paragraphs without changing their source identity.
    for (let i = 0; i < Math.max(1, paragraph.text.length); i += limit) {
      const text = paragraph.text.slice(i, i + limit);
      if (length + text.length > limit && paragraphs.length) {
        chunks.push({ ...section, paragraphs });
        paragraphs = [];
        length = 0;
      }
      paragraphs.push({ ...paragraph, text });
      length += text.length;
    }
  }
  if (paragraphs.length) chunks.push({ ...section, paragraphs });
  return chunks;
}
export type Progress = {
  epoch: string;
  completed: string[];
  furthest: number;
  location: string;
  locationAt: string;
  finished: boolean;
};
export type Annotation = {
  id: string;
  kind: "note" | "bookmark" | "highlight";
  target: string;
  version: string;
  text: string;
  revision: number;
  deleted?: boolean;
  conflictOf?: string;
};
export type ReadingState = {
  progress: Record<string, Progress>;
  annotations: Annotation[];
};
export const initialState = (): ReadingState => ({
  progress: {},
  annotations: [],
});
export const mutationSchema = z.discriminatedUnion("kind", [
  z.object({
    id: z.string().uuid(),
    kind: z.literal("progress"),
    version: z.string().max(100),
    epoch: z.iso.datetime(),
    reset: z.boolean().default(false),
    completed: z.array(z.string().max(150)).max(50000),
    furthest: z.number().min(0).max(1),
    location: z.string().max(200),
    at: z.iso.datetime(),
    finished: z.boolean(),
  }),
  z.object({
    id: z.string().uuid(),
    kind: z.enum(["note", "bookmark", "highlight"]),
    annotationId: z.string().uuid(),
    version: z.string().max(100),
    target: z.string().min(1).max(200),
    text: z.string().max(20000),
    baseRevision: z.number().int().min(0),
    deleted: z.boolean().default(false),
  }),
]);
export type Mutation = z.infer<typeof mutationSchema>;
export function applyMutation(
  state: ReadingState,
  mutation: Mutation,
): ReadingState {
  const next = structuredClone(state);
  if (mutation.kind === "progress") {
    const old = next.progress[mutation.version];
    if (old && old.epoch > mutation.epoch) return next;
    if (old && old.epoch < mutation.epoch && !mutation.reset) return next;
    const same = old?.epoch === mutation.epoch;
    const latest = !same || mutation.at >= old.locationAt;
    next.progress[mutation.version] = {
      epoch: mutation.epoch,
      completed: [
        ...new Set([...(same ? old.completed : []), ...mutation.completed]),
      ],
      furthest: Math.max(same ? old.furthest : 0, mutation.furthest),
      location: latest ? mutation.location : old.location,
      locationAt: latest ? mutation.at : old.locationAt,
      finished: mutation.finished || (same ? old.finished : false),
    };
  } else {
    if (
      mutation.kind === "bookmark" &&
      !mutation.deleted &&
      next.annotations.some(
        (a) =>
          a.kind === "bookmark" &&
          a.target === mutation.target &&
          a.version === mutation.version &&
          !a.deleted,
      )
    )
      return next;
    const index = next.annotations.findIndex(
      (a) => a.id === mutation.annotationId,
    );
    const old = next.annotations[index];
    if (
      old &&
      (old.version !== mutation.version ||
        old.target !== mutation.target ||
        old.kind !== mutation.kind)
    )
      throw new Error("Annotation identity cannot change");
    if (old && old.revision !== mutation.baseRevision) {
      if (old.text === mutation.text && old.deleted === mutation.deleted)
        return next;
      next.annotations.push({
        id: mutation.id,
        kind: mutation.kind,
        target: mutation.target,
        version: mutation.version,
        text: mutation.text,
        revision: 1,
        deleted: mutation.deleted,
        conflictOf: old.id,
      });
    } else {
      const item: Annotation = {
        id: mutation.annotationId,
        kind: mutation.kind,
        target: mutation.target,
        version: mutation.version,
        text: mutation.text,
        revision: (old?.revision || 0) + 1,
        deleted: mutation.deleted,
      };
      if (index < 0) next.annotations.push(item);
      else next.annotations[index] = item;
    }
  }
  return next;
}
export const mimeTypes = {
  pdf: "application/pdf",
  epub: "application/epub+zip",
  mobi: "application/x-mobipocket-ebook",
} as const;
export type Format = keyof typeof mimeTypes;
export function validateUpload(
  name: string,
  size: number,
  max = 104857600,
): Format {
  const format = name.split(".").pop()?.toLowerCase();
  if (!format || !(format in mimeTypes))
    throw new Error("Choose a PDF, EPUB, or MOBI book");
  if (!Number.isSafeInteger(size) || size <= 0 || size > max)
    throw new Error(
      `Book must be between 1 byte and ${Math.floor(max / 1048576)} MiB`,
    );
  return format as Format;
}

export function consolidate(
  groups: SectionCards[],
  source: Source,
): SectionCards[] {
  const chapters = new Map<string, SectionCards>();
  for (const group of groups) {
    const chapter =
      source.sections.find((s) => s.id === group.sectionId)?.chapter ||
      group.sectionId;
    let out = chapters.get(chapter);
    if (!out) {
      out = {
        sectionId: group.sectionId,
        coveredSections: [],
        cards: [],
        categories: [],
        gaps: [],
      };
      chapters.set(chapter, out);
    }
    out.coveredSections = [
      ...new Set([
        ...out.coveredSections!,
        ...(group.coveredSections || [group.sectionId]),
      ]),
    ];
    out.categories = [...new Set([...out.categories, ...group.categories])];
    out.gaps = [...new Set([...out.gaps, ...group.gaps])];
    for (const card of group.cards) {
      const key = (text: string) =>
        text
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim();
      const old = out.cards.find((c) => key(c.idea) === key(card.idea));
      if (old) {
        old.sources = [...new Set([...old.sources, ...card.sources])];
        old.arguments = [...new Set([...old.arguments, ...card.arguments])];
        old.examples = [...new Set([...old.examples, ...card.examples])];
        old.caveats = [...new Set([...old.caveats, ...card.caveats])];
      } else out.cards.push(structuredClone(card));
    }
  }
  return [...chapters.values()];
}
