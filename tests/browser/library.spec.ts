import { test, expect } from "@playwright/test";
import { applyMutation } from "../../lib/model";
async function dismissSidebar(page: import("@playwright/test").Page) {
  if (await page.locator(".sidebar").isVisible()) {
    const size = page.viewportSize()!;
    await page
      .getByRole("button", { name: "Close sidebar from outside", exact: true })
      .click({ position: { x: size.width - 2, y: size.height / 2 } });
  }
}
async function toggleActions(page: import("@playwright/test").Page) {
  if (await page.locator(".sidebar").isVisible()) await dismissSidebar(page);
  else await page.getByRole("button", { name: "Expand sidebar" }).click();
}
async function openBook(page: import("@playwright/test").Page) {
  await expect(
    page.getByRole("link", { name: /^The Practice of Learning$/ }),
  ).toBeVisible();
  await dismissSidebar(page);
  const href = await page
    .getByRole("link", { name: /^The Practice of Learning$/ })
    .getAttribute("href");
  await page.goto(href!.replace("/details", "/read"));
}
async function chooseView(page: import("@playwright/test").Page, name: string) {
  await dismissSidebar(page);
  await page.getByRole("button", { name: "Book view", exact: true }).click();
  await page.getByRole("button", { name, exact: true }).click();
}
async function showReaderPill(page: import("@playwright/test").Page) {
  if (
    (await page.locator(".reader-settings").getAttribute("data-hidden")) ===
    "true"
  )
    await page.locator(".reader-viewport").click();
}
async function openReaderSetting(
  page: import("@playwright/test").Page,
  label: string,
) {
  const menu = page.locator(".reader-typography");
  if (!(await menu.evaluate((element: HTMLDetailsElement) => element.open)))
    await menu.locator(":scope > summary").click();
  const nested = menu.locator("details[open] > summary");
  if (await nested.count()) await menu.locator(":scope > summary").click();
  await menu.getByRole("button", { name: label, exact: true }).click();
}
async function closeReaderSettings(page: import("@playwright/test").Page) {
  const menu = page.locator(".reader-typography");
  const nested = menu.locator("details[open] > summary");
  if (await nested.count()) await menu.locator(":scope > summary").click();
  if (await menu.evaluate((element: HTMLDetailsElement) => element.open))
    await menu.locator(":scope > summary").click();
}
const id = "11111111-1111-4111-8111-111111111111",
  version = "22222222-2222-4222-8222-222222222222";
const source = {
  version: "source-1",
  warnings: [],
  sections: [
    {
      id: "p1",
      page: 1,
      chapter: "Learning through practice",
      width: 400,
      height: 600,
      warnings: [],
      paragraphs: [
        {
          id: "p1-b0",
          text: "Practice strengthens recall. Take breaks to make learning sustainable.",
        },
      ],
    },
  ],
};
const cards = [
  {
    sectionId: "p1",
    cards: [
      {
        id: "card-1",
        title: "Practice with intention",
        idea: "Practice strengthens recall.",
        arguments: ["Repeated recall reinforces learning."],
        examples: ["Revisit a useful idea."],
        caveats: ["Take breaks."],
        sources: ["p1-b0"],
      },
    ],
    categories: [],
    gaps: [],
  },
];
function pdfFixture() {
  const stream = "BT /F1 18 Tf 40 100 Td (An offline PDF fixture) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}
async function mockLibrary(
  page: import("@playwright/test").Page,
  processing = false,
  extraBook = false,
  format = "epub",
) {
  const origin = test.info().project.use.baseURL!;
  const book = {
    id,
    owner: "reader",
    hash: "a".repeat(64),
    title: "The Practice of Learning",
    author: "A. Reader",
    format,
    size: 100,
    key: "book",
    status: "ready",
    processing,
    pageCount: 1,
    metadata: {},
    categories: ["Learning"],
    suggestions: [],
    activeVersion: version,
    sourceVersion: "source-1",
    state: { progress: {}, annotations: [] },
    createdAt: new Date().toISOString(),
  };
  await page.route("**/api/auth/session", (r) =>
    r.fulfill({
      json: { user: { email: "reader@example.com", name: "A. Reader" } },
    }),
  );
  await page.route("**/api/library/**", async (r) => {
    const p = new URL(r.request().url()).pathname;
    let data: unknown = [];
    if (p.endsWith("/books"))
      data = extraBook
        ? [
            book,
            {
              ...book,
              id: "33333333-3333-4333-8333-333333333333",
              title: "A First Book",
              author: "Z. Writer",
              createdAt: "2020-01-01T00:00:00.000Z",
            },
          ]
        : [book];
    else if (p.endsWith("/status")) data = book;
    else if (p.endsWith("/process")) {
      book.processing = false;
      data = { busy: false };
    } else if (p.endsWith("/source")) data = source;
    else if (p.endsWith("/file")) data = { url: `${origin}/test-original` };
    else if (p.endsWith("/cards")) data = cards;
    else if (p.endsWith("/settings")) data = { model: "openai/test-model" };
    else if (p.endsWith("/models"))
      data = [
        { id: "openai/test-model", name: "Test model" },
        { id: "openai/other", name: "Other model" },
        { id: "anthropic/test", name: "Claude test" },
      ];
    else if (p.endsWith("/sync")) data = book.state;
    await r.fulfill({ json: data });
  });
  await page.route("**/test-cards", (r) => r.fulfill({ json: cards }));
  await page.route("**/test-source", (r) => r.fulfill({ json: source }));
  await page.route("**/test-original", (r) =>
    r.fulfill({
      body: "An offline original fixture",
      contentType: "application/epub+zip",
    }),
  );
  return book;
}
test("home controls, book details and immersive cover navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: "The Practice of Learning", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".library-tools .book-filter")).toHaveCount(0);
  await expect(page.locator(".library-tools .category-filter")).toHaveCount(0);
  await expect(page.locator(".floating-add")).toBeVisible();
  await expect(page.locator(".book-card .status")).toHaveCSS(
    "border-top-width",
    "0px",
  );
  await dismissSidebar(page);
  await page
    .getByRole("link", { name: "The Practice of Learning", exact: true })
    .click();
  await expect(page).toHaveURL(/\/details$/);
  await expect(
    page.getByRole("heading", { name: "About document" }),
  ).toBeVisible();
  await expect(page.locator(".document-details dl")).toContainText("A. Reader");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "About document" }),
  ).toBeVisible();
  await page.goto("/");
  await dismissSidebar(page);
  await page
    .getByRole("link", { name: "Read The Practice of Learning", exact: true })
    .click();
  await expect(page.locator(".reader-immersive")).toBeVisible();
});

test("saved books appear while the library API is still loading", async ({
  page,
}) => {
  await mockLibrary(page);
  await page.goto("/");
  const book = page.getByRole("link", {
    name: "The Practice of Learning",
    exact: true,
  });
  await expect(book).toBeVisible();

  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/library/books", async (route) => {
    await pending;
    await route.fallback();
  });
  try {
    await page.reload();
    await expect(book).toBeVisible();
  } finally {
    release();
  }
});

test("library, source-linked cards, offline reload, and offline notes", async ({
  page,
  context,
}) => {
  await mockLibrary(page);
  await page.goto("/");
  await expect(page.locator(".library-tools")).toBeVisible();
  await openBook(page);
  await expect(page.locator(".offline-save")).toHaveAttribute(
    "title",
    "Saved offline",
  );
  await chooseView(page, "Idea cards");
  await expect(
    page.getByRole("heading", { name: "Practice with intention" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Read source/ }).click();
  await expect(page.locator("#source-p1-b0")).toHaveClass(/highlight/);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    while (!navigator.serviceWorker.controller)
      await new Promise((r) => setTimeout(r, 50));
  });
  await page.unroute("**/api/auth/session");
  await page.unroute("**/api/library/**");
  await context.setOffline(true);
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/books/${id}/read`));
  expect(
    await page.evaluate(async () => {
      return Promise.all(
        [
          "Literata",
          "Libre Baskerville",
          "OpenDyslexic",
          "Alice",
          "Comfortaa",
          "Merriweather",
          "Noto Serif",
          "Roboto",
        ].map(async (font) => {
          const faces = await document.fonts.load(`19px "${font}"`);
          return (
            faces.length > 0 && faces.every((face) => face.status === "loaded")
          );
        }),
      );
    }),
  ).toEqual(Array(8).fill(true));
  await expect(
    page.getByText(
      "Practice strengthens recall. Take breaks to make learning sustainable.",
    ),
  ).toBeVisible();
  await dismissSidebar(page);
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Note text" })
    .fill("Remember this offline.");
  await page.getByRole("button", { name: "Save note", exact: true }).click();
  await chooseView(page, "Notes & bookmarks");
  await expect(page.getByText("Remember this offline.")).toBeVisible();
  await page.screenshot({ path: "/tmp/aj-library-reader.png", fullPage: true });
  await toggleActions(page);
  await page
    .getByRole("button", { name: "Sign out and clear offline data" })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "Continue with Google" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Continue with Google" }),
  ).toBeVisible();
  await expect(page.getByText("The Practice of Learning")).toHaveCount(0);
});
test("phone layout keeps the library usable without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  await expect(page.locator(".library-tools")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await toggleActions(page);
  await expect(
    page.getByRole("button", { name: "Sign out and clear offline data" }),
  ).toBeVisible();
  await toggleActions(page);
  await page.screenshot({ path: "/tmp/aj-library-mobile.png", fullPage: true });
});

test("resumes pending processing through the app API after opening the library", async ({
  page,
}) => {
  await mockLibrary(page, true);
  const request = page.waitForRequest(
    (r) => r.url().endsWith(`/books/${id}/process`) && r.method() === "POST",
  );
  await page.goto("/");
  await request;
  await expect(page.locator(".library-tools")).toBeVisible();
});

test("background imports show the original PDF before extraction and reuse it when ready", async ({
  page,
}) => {
  const book = await mockLibrary(page, true, false, "pdf");
  Object.assign(book, {
    status: "extracting",
    backgroundImport: true,
    extractedPages: 0,
    activeVersion: null,
    sourceVersion: null,
  });
  let processingRequests = 0;
  let originalDownloads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/process")) processingRequests++;
    if (request.url().endsWith("/test-original")) originalDownloads++;
  });
  await page.route("**/test-original", (route) =>
    route.fulfill({ body: pdfFixture(), contentType: "application/pdf" }),
  );
  await page.goto(`/books/${id}/read`);
  const preview = page.locator(".import-pdf-reader");
  await expect(preview).toBeVisible();
  await expect(preview.locator("canvas")).toHaveAttribute("width", "600");
  await expect(preview.getByText("Page 1 of 1")).toBeVisible();
  Object.assign(book, {
    status: "ready",
    sourceVersion: "source-1",
    processing: false,
  });
  await expect(page.locator(".reflow")).toContainText(
    "Practice strengthens recall",
  );
  await expect(page.locator(".offline-save")).toHaveAttribute(
    "title",
    "Saved offline",
  );
  expect(processingRequests).toBe(0);
  expect(originalDownloads).toBe(1);
});

test("mobile reader keeps contents collapsed and actions compact", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  await toggleActions(page);
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Learning", exact: true })
    .click();
  await dismissSidebar(page);
  await openBook(page);
  await expect(page.locator(".reflow")).toContainText(
    "Practice strengthens recall",
  );
  await expect(page.locator(".reader-sections")).not.toHaveAttribute(
    "open",
    "",
  );
  await page.locator(".reader-sections summary").click();
  await page
    .locator(".chapter-list")
    .getByRole("button", { name: "Learning through practice" })
    .click();
  await expect(page.locator(".reader-sections")).not.toHaveAttribute(
    "open",
    "",
  );
  await toggleActions(page);
  await expect(
    page.getByRole("button", { name: "Edit details", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Download original" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Mark finished" }),
  ).toBeVisible();
  await toggleActions(page);
  await expect(
    page.getByRole("button", { name: "Reader settings", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "/tmp/aj-library-mobile-reader.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await page.locator(".sidebar .wordmark").click();
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(page).toHaveURL(/category=Learning/);
});

test("idle library sync waits a minute", async ({ page }) => {
  await page.clock.install();
  await mockLibrary(page);
  let reads = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/library/books") reads++;
  });
  await page.goto("/");
  await expect(page.locator(".library-tools")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /^The Practice of Learning$/ }),
  ).toBeVisible();
  const initial = reads;
  await page.clock.fastForward(59000);
  expect(reads).toBe(initial);
  const nextSync = page.waitForRequest(
    (r) => new URL(r.url()).pathname === "/api/library/books",
  );
  await page.clock.fastForward(1000);
  await nextSync;
  expect(reads).toBe(initial + 1);
});

test("fixed reader paginates long text and reveals navigation on tap", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  const longSource = structuredClone(source);
  longSource.sections[0].paragraphs = Array.from({ length: 35 }, (_, i) => ({
    id: `p1-b${i}`,
    text: `Passage ${i + 1}. Practice strengthens recall. Take breaks to make learning sustainable. Read at a comfortable pace and revisit useful ideas.`,
  }));
  longSource.sections.push({
    ...source.sections[0],
    id: "p2",
    page: 2,
    chapter: "Next chapter",
    paragraphs: [{ id: "p2-b0", text: "The next chapter begins here." }],
  });
  await page.route("**/api/library/books/*/source", (r) =>
    r.fulfill({ json: longSource }),
  );
  await page.goto("/");
  await openBook(page);
  const reader = page.getByRole("region", { name: "Book reader" });
  await expect(reader).toBeVisible();
  await expect(page.locator(".canvas-navigation > span")).not.toHaveText(
    "1 of 1",
  );
  const bounds = await reader.boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(845);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= innerHeight + 1,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator(".canvas-navigation > span")).toHaveAttribute(
    "data-screen-page",
    "2",
  );
  await reader.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".canvas-navigation > span")).toHaveAttribute(
    "data-screen-page",
    "3",
  );
  await page.locator(".reader-viewport").dblclick();
  await expect(page.locator(".book-detail")).toHaveClass(/reader-immersive/);
  await expect(page.locator(".topbar")).toBeHidden();
  const fullBounds = await page.locator(".reader-immersive").boundingBox();
  expect(fullBounds).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  await expect(
    page.getByRole("link", { name: "Back to library", exact: true }),
  ).toBeHidden();
  await showReaderPill(page);
  await page
    .getByRole("button", { name: "Exit fullscreen", exact: true })
    .click();
  await expect(page.locator(".book-detail")).not.toHaveClass(
    /reader-immersive/,
  );
  await expect(
    page.getByRole("link", { name: "Back to library", exact: true }),
  ).toBeVisible();
  await reader.hover();
  await page.mouse.wheel(0, 120);
  await expect(page.locator(".canvas-navigation > span")).toHaveAttribute(
    "data-screen-page",
    "4",
  );
  await page.screenshot({
    path: "/tmp/aj-library-fixed-reader.png",
    fullPage: true,
  });
  await reader.evaluate((element) => {
    const start = new Touch({
      identifier: 1,
      target: element,
      clientX: 250,
      clientY: 300,
    });
    const end = new Touch({
      identifier: 1,
      target: element,
      clientX: 80,
      clientY: 300,
    });
    element.dispatchEvent(
      new TouchEvent("touchstart", { bubbles: true, touches: [start] }),
    );
    element.dispatchEvent(
      new TouchEvent("touchend", { bubbles: true, changedTouches: [end] }),
    );
  });
  await expect(page.locator(".canvas-navigation > span")).toHaveAttribute(
    "data-screen-page",
    "5",
  );
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page.getByRole("button", { name: "Next section", exact: true }).click();
  await expect(page.locator(".reflow")).toContainText(
    "The next chapter begins here.",
  );
  await page
    .getByRole("button", { name: "Previous page", exact: true })
    .click();
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await expect(page.locator(".reader-section-status")).toHaveText(
    "Section 1 of 2",
  );
  await expect(page.locator(".reader-sections input")).toHaveCount(0);
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  const label = page.locator(".canvas-navigation > span");
  expect(await label.getAttribute("data-screen-page")).toBe(
    await label.getAttribute("data-screen-count"),
  );
  await toggleActions(page);
  await page
    .getByRole("button", { name: "Reset progress", exact: true })
    .click();
  await expect(page.locator(".canvas-navigation > span")).toHaveAttribute(
    "data-screen-page",
    "1",
  );
});

test("dropdowns dismiss outside, share styles, and keep paragraph tools muted", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  const categories = page.locator(".sort-control");
  await categories.locator("summary").click();
  await page.locator(".library-tools").click();
  await expect(categories).not.toHaveAttribute("open", "");
  await openBook(page);
  const contents = page.locator(".reader-sections");
  await contents.locator("summary").click();
  await page.locator(".canvas-navigation > span").click();
  await expect(contents).not.toHaveAttribute("open", "");
  await openReaderSetting(page, "Text size");
  await page.getByRole("button", { name: "Large", exact: true }).click();
  await expect(page.locator(".reflow")).toHaveCSS("font-size", "23px");
  await expect(
    page.getByRole("button", { name: "Text size", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  await closeReaderSettings(page);
  const bookmark = page.getByRole("button", { name: "Bookmark", exact: true });
  await expect(bookmark).toHaveCSS("color", "rgb(138, 150, 144)");
  await toggleActions(page);
  await page
    .getByRole("button", { name: "Close sidebar", exact: true })
    .click();
  await expect(page.locator(".sidebar")).toBeHidden();
  await toggleActions(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL("/settings");
  await page.getByRole("button", { name: "Provider", exact: true }).click();
  await page
    .getByRole("button", { name: "Anthropic (Claude)", exact: true })
    .click();
  await page.getByRole("button", { name: "Model", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Claude test", exact: true }),
  ).toBeVisible();
  await page.getByRole("heading", { name: "Settings" }).click();
  await expect(page.locator(".field details[open]")).toHaveCount(0);
  await page.getByRole("button", { name: "Model", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".field details[open]")).toHaveCount(0);
  await expect(page.locator("select")).toHaveCount(0);
});

test("book URLs, filters, tabs and browser history survive reloads", async ({
  page,
}) => {
  await mockLibrary(page);
  await page.goto("/?category=Learning&q=Practice");
  const book = page.getByRole("link", { name: /^The Practice of Learning$/ });
  await expect(book).toHaveAttribute(
    "href",
    `/books/${id}/details?category=Learning&q=Practice`,
  );
  await dismissSidebar(page);
  await book.click();
  await page.goto(`/books/${id}/read?category=Learning&q=Practice`);
  await chooseView(page, "Notes & bookmarks");
  await expect(page).toHaveURL(
    `/books/${id}/notes?category=Learning&q=Practice`,
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Your notes & bookmarks", exact: true }),
  ).toBeVisible();
  await chooseView(page, "Idea cards");
  await expect(page).toHaveURL(
    `/books/${id}/cards?category=Learning&q=Practice`,
  );
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Your notes & bookmarks", exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "Practice with intention" }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Back to all books" })
    .click();
  await expect(page).toHaveURL("/?category=Learning&q=Practice");
  await expect(
    page.getByRole("textbox", { name: "Search titles and authors" }),
  ).toHaveValue("Practice");
  await page.goto(`/books/${id}/read?section=1`);
  await expect(page.getByRole("region", { name: "Book reader" })).toBeVisible();
  await page.goto("/books/99999999-9999-4999-8999-999999999999/read");
  await expect(
    page.getByRole("heading", { name: "Book unavailable" }),
  ).toBeVisible();
});

test("sidebar, top actions, application popup, and sync feedback", async ({
  page,
}) => {
  await mockLibrary(page);
  await page.goto("/");
  await expect(page.locator(".library-tools")).toBeVisible();
  await expect(page.locator(".owner")).toHaveText("AA. Reader");
  await expect(page.locator(".floating-add")).toBeVisible();
  await expect(page.locator(".sidebar .install-app")).toBeVisible();
  await expect(page.locator(".sidebar-bottom .header-actions")).toBeVisible();
  await expect(page.locator(".topbar .header-actions")).toHaveCount(0);
  await dismissSidebar(page);
  await expect(page.locator(".sidebar")).toBeHidden();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(page.locator(".sidebar")).toBeVisible();
  await dismissSidebar(page);
  await page.route("https://apps.ajoseph.dev/apps.json", (r) =>
    r.fulfill({ status: 503, body: "Unavailable" }),
  );
  await page
    .getByRole("button", { name: "Open application directory" })
    .click();
  const popup = page.getByRole("region", { name: "Applications", exact: true });
  await expect(popup).toBeVisible();
  const bounds = await popup.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(
    page.viewportSize()!.height,
  );
  await page.keyboard.press("Escape");
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route("**/api/library/books", async (r) => {
    await pending;
    await r.fulfill({ json: [] });
  });
  await page.getByRole("button", { name: "Sync library", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Syncing library" }),
  ).toBeDisabled();
  await expect(page.locator(".sync-spin")).toBeVisible();
  await expect(page.getByText("Syncing…", { exact: true })).toHaveCount(0);
  finish();
  await expect(
    page.getByRole("button", { name: "Sync library", exact: true }),
  ).toBeEnabled();
});

test("mobile actions live in the full-height sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  await expect(page.locator(".library-tools")).toBeVisible();
  await expect(page.locator(".page-heading")).toHaveCount(0);
  await expect(page.locator(".topbar .add-book")).toHaveCount(0);
  await expect(page.locator(".topbar .aj-spaces-trigger")).toBeVisible();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(page.locator(".floating-add")).toBeVisible();
  await expect(page.locator(".sidebar .install-app")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Settings", exact: true }),
  ).toBeVisible();
  const bounds = await page.locator(".sidebar").boundingBox();
  expect(bounds!.y).toBe(0);
  expect(bounds!.height).toBe(844);
  const actions = await page
    .locator(".sidebar-bottom .header-actions")
    .boundingBox();
  const navigation = await page.locator(".sidebar > nav").last().boundingBox();
  expect(actions!.y).toBeGreaterThan(navigation!.y + navigation!.height);
  expect(actions!.y).toBeGreaterThan(844 / 2);
  const logout = page.getByRole("button", {
    name: "Sign out and clear offline data",
    exact: true,
  });
  await expect(logout).toHaveText("");
  const name = await page.locator(".owner small").boundingBox();
  const signout = await logout.boundingBox();
  expect(signout!.x).toBeGreaterThan(name!.x + name!.width);
  expect(
    Math.abs(signout!.y + signout!.height / 2 - name!.y - name!.height / 2),
  ).toBeLessThan(2);

  const install = await page.locator(".sidebar .install-app").boundingBox();
  const add = await page.locator(".floating-add").boundingBox();
  expect(install!.width).toBeCloseTo(add!.width, 1);
  expect(install!.width).toBeGreaterThan(230);
  await expect(page.locator(".sidebar .install-app")).toHaveText("Install app");
  await page
    .getByRole("button", { name: "Close sidebar from outside" })
    .click({ position: { x: 380, y: 400 } });
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Sync library", exact: true }),
  ).toBeVisible();
});

test("book back link returns to the filtered library and Apps matches Sync", async ({
  page,
}) => {
  await mockLibrary(page);
  await page.goto("/?category=Learning");
  await openBook(page);
  const sync = page
    .getByRole("button", { name: "Sync library", exact: true })
    .locator("svg");
  const apps = page
    .getByRole("button", { name: "Open application directory" })
    .locator("svg");
  expect((await apps.boundingBox())!.width).toBe(
    (await sync.boundingBox())!.width,
  );
  await page
    .getByRole("link", { name: "Back to library", exact: true })
    .click();
  await expect(page).toHaveURL("/?category=Learning");
});

test("mobile search fills its row and back shares the top toolbar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  const search = page.getByRole("textbox", {
    name: "Search titles and authors",
  });
  await expect(search).toBeVisible();
  await expect(page.locator(".sort-control")).toBeVisible();
  await search.fill("Practice");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await openBook(page);
  const back = page.getByRole("link", { name: "Back to library", exact: true });
  await expect(back).toBeVisible();
  const backBounds = await back.boundingBox();
  const toggle = await page.locator(".sidebar-toggle").boundingBox();
  expect(
    Math.abs(
      backBounds!.y + backBounds!.height / 2 - toggle!.y - toggle!.height / 2,
    ),
  ).toBeLessThan(2);
  await expect(page.locator(".book-detail > .reader-back")).toHaveCount(0);
  await back.click();
  await expect(page.locator(".library-tools")).toBeVisible();
});

test("library controls share a row and sorting changes book order", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page, false, true);
  await page.goto("/");
  const controls = ["Book filter", "Category", "Search library", "Sort books"];
  const bounds = await Promise.all(
    controls.map((name) =>
      page.getByRole("button", { name, exact: true }).boundingBox(),
    ),
  );
  expect(
    Math.max(...bounds.map((b) => b!.y)) - Math.min(...bounds.map((b) => b!.y)),
  ).toBeLessThan(8);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Sort books", exact: true }).click();
  await page.getByRole("button", { name: "Title A–Z", exact: true }).click();
  await expect(page.locator(".book-grid .book-tile h3").first()).toHaveText(
    "A First Book",
  );
  await page.reload();
  await expect(page.locator(".book-grid .book-tile h3").first()).toHaveText(
    "A First Book",
  );
});

test("fullscreen side taps and swipes cross section boundaries", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  const chapters = structuredClone(source);
  chapters.sections.push({
    ...source.sections[0],
    id: "p2",
    page: 2,
    chapter: "Next chapter",
    paragraphs: [{ id: "p2-b0", text: "The next chapter begins here." }],
  });
  await page.route("**/api/library/books/*/source", (route) =>
    route.fulfill({ json: chapters }),
  );
  await page.goto("/");
  await openBook(page);
  await page.getByRole("button", { name: "Hide reader controls" }).click();
  const viewport = page.locator(".reader-viewport");
  const bounds = (await viewport.boundingBox())!;
  await viewport.click({ position: { x: bounds.width - 20, y: 40 } });
  await expect(page).toHaveURL(/section=2/);
  await expect(page.locator(".reflow")).toContainText(
    "The next chapter begins here.",
  );
  await viewport.click({ position: { x: 20, y: 40 } });
  await expect(page).toHaveURL(/section=1/);
  for (const dy of [-200, 200]) {
    const prevented = await viewport.evaluate((element, dy) => {
      const start = new Touch({
        identifier: 1,
        target: element,
        clientX: 180,
        clientY: 300,
      });
      const end = new Touch({
        identifier: 1,
        target: element,
        clientX: 160,
        clientY: 300 + dy,
      });
      element.dispatchEvent(
        new TouchEvent("touchstart", { bubbles: true, touches: [start] }),
      );
      const event = new TouchEvent("touchend", {
        bubbles: true,
        cancelable: true,
        changedTouches: [end],
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    }, dy);
    expect(prevented).toBe(false);
    await expect(page).toHaveURL(/section=1/);
  }
  const before = (await viewport.boundingBox())!;
  await expect(page.locator(".reader-settings")).toHaveAttribute(
    "data-hidden",
    "true",
  );
  await expect(
    page.getByRole("button", { name: "Add note", exact: true }),
  ).toBeHidden();
  await showReaderPill(page);
  await expect(
    page.getByRole("button", { name: "Add note", exact: true }),
  ).toBeVisible();
  expect((await viewport.boundingBox())!.height).toBe(before.height);
  const canvas = (await page.locator(".reader-canvas").boundingBox())!;
  expect(before.y + before.height).toBeGreaterThan(
    canvas.y + canvas.height - 30,
  );
  for (const direction of [1, -1]) {
    await viewport.evaluate((element, direction) => {
      const start = new Touch({
        identifier: 1,
        target: element,
        clientX: direction > 0 ? 280 : 80,
        clientY: 300,
      });
      const end = new Touch({
        identifier: 1,
        target: element,
        clientX: direction > 0 ? 80 : 280,
        clientY: 330,
      });
      element.dispatchEvent(
        new TouchEvent("touchstart", { bubbles: true, touches: [start] }),
      );
      const event = new TouchEvent("touchend", {
        bubbles: true,
        cancelable: true,
        changedTouches: [end],
      });
      element.dispatchEvent(event);
      if (!event.defaultPrevented)
        throw new Error("Swipe must suppress the compatibility click");
    }, direction);
    await expect(page).toHaveURL(
      new RegExp(`section=${direction > 0 ? 2 : 1}`),
    );
    await expect(page.locator(".book-detail")).toHaveClass(/reader-immersive/);
  }
  await showReaderPill(page);
  const settings = page.getByRole("group", {
    name: "Reading controls",
  });
  await expect(settings).toBeVisible();
  await expect(page.locator(".book-detail")).toHaveClass(/reader-immersive/);
  await openReaderSetting(page, "Text color");
  await settings.getByRole("button", { name: "Sepia", exact: true }).click();
  await expect(page.locator(".reflow")).toHaveCSS("color", "rgb(112, 83, 52)");
  await openReaderSetting(page, "Background color");
  await settings.getByRole("button", { name: "Paper", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");
  await openReaderSetting(page, "Text size");
  await settings.getByRole("button", { name: "Large", exact: true }).click();
  await expect(page.locator(".reflow")).toHaveCSS("font-size", "23px");
  await expect(settings).toBeVisible();
  await closeReaderSettings(page);
  await settings
    .getByRole("button", { name: "Exit fullscreen", exact: true })
    .click();
  await expect(page.locator(".book-detail")).not.toHaveClass(
    /reader-immersive/,
  );
});

test("center double taps toggle fullscreen and typography reflows the book", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  const text = structuredClone(source);
  text.sections[0].paragraphs = Array.from({ length: 12 }, (_, index) => ({
    id: `p1-b${index}`,
    text: "The theme of the Grail myth was much in\nevidence in the\ntwelfth, thirteenth, and fourteenth centuries.\nWe will be using the\nFrench version which is the earliest written\naccount, taken from a\npoem by Chrétien de Troyes. There is also a\nGerman version by\nWolfram von Eschenbach.",
  }));
  await page.route("**/api/library/books/*/source", (route) =>
    route.fulfill({ json: text }),
  );
  await page.goto("/");
  await openBook(page);
  const viewport = page.locator(".reader-viewport");
  await viewport.click();
  await expect(page.locator(".book-detail")).not.toHaveClass(
    /reader-immersive/,
  );
  await page.waitForTimeout(400);
  await viewport.dblclick();
  await expect(page.locator(".book-detail")).toHaveClass(/reader-immersive/);
  const settings = page.getByRole("group", {
    name: "Reading controls",
  });
  await expect(settings).toBeVisible();
  // Separate the next single tap from the double tap that entered fullscreen.
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await showReaderPill(page);
  await settings
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  for (const font of [
    "Literata",
    "Libre Baskerville",
    "OpenDyslexic",
    "Alice",
    "Comfortaa",
    "Merriweather",
    "Noto Serif",
    "Roboto",
  ]) {
    await openReaderSetting(page, "Reading font");
    await settings.getByRole("button", { name: font, exact: true }).click();
    expect(
      await page.evaluate(async (font) => {
        const loaded = await document.fonts.load(`19px "${font}"`);
        return (
          loaded.length > 0 && loaded.every((face) => face.status === "loaded")
        );
      }, font),
    ).toBe(true);
  }
  for (const [label, option] of [
    ["Reading font", "System sans"],
    ["Line spacing", "Relaxed"],
    ["Paragraph spacing", "Large"],
    ["Letter spacing", "Wide"],
  ]) {
    await openReaderSetting(page, label);
    await settings
      .locator(".typography-options")
      .getByRole("button", { name: option, exact: true })
      .click();
  }
  await expect(settings.locator("select")).toHaveCount(0);
  const spacingControl = settings.getByRole("button", {
    name: "Line spacing",
    exact: true,
  });
  await page.keyboard.press("Escape");
  await spacingControl.focus();
  await page.keyboard.press("Space");
  await expect(spacingControl).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(spacingControl).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".passage p").first()).toHaveCSS("hyphens", "none");
  await expect(page.locator(".passage p").first()).toHaveCSS(
    "overflow-wrap",
    "normal",
  );
  await expect(page.locator(".reflow")).toHaveCSS("line-height", "34.2px");
  await expect(page.locator(".passage p").first()).toHaveCSS(
    "white-space",
    "normal",
  );
  const panel = settings.locator(".typography-options");
  await expect(panel).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(panel).toHaveCSS("backdrop-filter", "none");
  const panelBounds = (await panel.boundingBox())!;
  expect(panelBounds.x).toBeGreaterThanOrEqual(0);
  expect(panelBounds.x + panelBounds.width).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: "/tmp/aj-library-typography-options.png",
    animations: "disabled",
  });
  await openReaderSetting(page, "Reading font");
  await page.screenshot({
    path: "/tmp/aj-library-font-options.png",
    animations: "disabled",
  });
  await openReaderSetting(page, "Reading font");
  await closeReaderSettings(page);
  await page.screenshot({
    path: "/tmp/aj-library-reflow.png",
    animations: "disabled",
  });
  await viewport.dblclick();
  await expect(page.locator(".book-detail")).not.toHaveClass(
    /reader-immersive/,
  );
  await viewport.dblclick();
  await expect(page.locator(".book-detail")).toHaveClass(/reader-immersive/);
});

test("reader themes persist app-wide and fullscreen fills a tablet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 834, height: 1194 });
  await mockLibrary(page);
  await page.goto("/");
  await openBook(page);
  await expect(
    page.getByRole("button", { name: "Book view", exact: true }),
  ).toHaveText("Read book");
  await expect(
    page.getByRole("button", { name: "Reader settings", exact: true }),
  ).toHaveText("");
  for (const mode of ["Dark", "Paper", "White", "AMOLED"]) {
    await openReaderSetting(page, "Background color");
    await page.getByRole("button", { name: mode, exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      mode.toLowerCase(),
    );
  }
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "amoled");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
    "content",
    "#000000",
  );
  await expect(page.locator(".reader-canvas")).toHaveCSS(
    "background-color",
    "rgb(0, 0, 0)",
  );
  await dismissSidebar(page);
  await page.getByRole("button", { name: "Hide reader controls" }).click();
  await expect(page.locator(".topbar")).toBeHidden();
  await expect(page.locator(".canvas-navigation")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  const fullscreen = await page.locator(".reader-immersive").boundingBox();
  expect(fullscreen).toEqual({ x: 0, y: 0, width: 834, height: 1194 });
  const canvas = await page.locator(".reader-canvas").boundingBox();
  expect(canvas!.width).toBe(834);
  await page.screenshot({ path: "/tmp/aj-library-amoled-tablet.png" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator(".reader-canvas")).toHaveCSS("width", "1000px");
  await page.setViewportSize({ width: 834, height: 1194 });
  await showReaderPill(page);
  await page
    .getByRole("button", { name: "Exit fullscreen", exact: true })
    .click();
  await expect(page.locator(".canvas-navigation")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(false);
  await page.goto("/settings");
  await expect(
    page.getByRole("button", { name: "Reading theme", exact: true }),
  ).toHaveText("AMOLED");
  await page
    .getByRole("button", { name: "Reading theme", exact: true })
    .click();
  await page.getByRole("button", { name: "White", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "white");
});

for (const width of [390, 1280]) {
  test(`outside click only dismisses the sidebar at width ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockLibrary(page);
    await page.goto("/");
    await expect(page.locator(".library-tools")).toBeVisible();
    if (width <= 760)
      await page.getByRole("button", { name: "Expand sidebar" }).click();
    const apps = page.getByRole("button", {
      name: "Open application directory",
    });
    const bounds = await apps.boundingBox();
    await page.mouse.click(
      bounds!.x + bounds!.width / 2,
      bounds!.y + bounds!.height / 2,
    );
    await expect(page.locator(".sidebar")).toBeHidden();
    await expect(
      page.getByRole("region", { name: "Applications", exact: true }),
    ).toHaveCount(0);
    await apps.click();
    await expect(
      page.getByRole("region", { name: "Applications", exact: true }),
    ).toBeVisible();
  });
}

test("sidebar selections close it and reader dropdowns consume outside taps", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await page
    .getByRole("button", { name: "Currently reading", exact: true })
    .click();
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(page).toHaveURL(/filter=reading/);
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await page.getByRole("button", { name: /All books/ }).click();
  await openBook(page);
  const bookmark = page.getByRole("button", { name: "Bookmark", exact: true });
  for (const name of ["Contents", "Book view"]) {
    await page.getByRole("button", { name, exact: true }).click();
    const bounds = await bookmark.boundingBox();
    await page.mouse.click(
      bounds!.x + bounds!.width / 2,
      bounds!.y + bounds!.height / 2,
    );
    await expect(page.locator(".book-detail details[open]")).toHaveCount(0);
    await expect(bookmark).toBeVisible();
    await expect(bookmark.locator("svg")).toHaveAttribute("fill", "none");
  }
});

test("login has Apps, friendly network errors, and a Google loader", async ({
  page,
}) => {
  await page.route("**/api/auth/session", (route) => route.abort());
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Continue with Google" }),
  ).toBeVisible();
  await expect(page.locator(".welcome")).not.toContainText("TypeError");
  await expect(page.locator(".login-apps .aj-spaces-trigger")).toBeVisible();
  await page.route("**/api/auth/providers", (route) =>
    route.fulfill({ json: { google: { id: "google", type: "oauth" } } }),
  );
  await page.route("**/api/auth/csrf", (route) =>
    route.fulfill({ json: { csrfToken: "test" } }),
  );
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route("**/api/auth/signin/google?*", async (route) => {
    await pending;
    await route.abort();
  });
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(
    page.getByRole("button", { name: "Connecting to Google…" }),
  ).toBeDisabled();
  await expect(page.locator(".welcome .sync-spin")).toBeVisible();
  finish();
  await expect(
    page.getByRole("button", { name: "Continue with Google" }),
  ).toBeEnabled();
});

test("book upload shows transfer progress until finalization", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("aj-library-theme", "dark"),
  );
  let originalDownloads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/test-original")) originalDownloads++;
  });
  await mockLibrary(page);
  await page.route("**/api/library/books/*/file?kind=cover", (route) =>
    route.fulfill({
      json: {
        url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jKZkAAAAASUVORK5CYII=",
      },
    }),
  );
  await page.goto("/");
  await expect(page.locator(".library-tools")).toBeVisible();
  await page.route("**/api/library/books", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fulfill({
      json: {
        book: { id },
        uploadUrl: `${test.info().project.use.baseURL}/test-upload`,
        mime: "application/epub+zip",
      },
    });
  });
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route("**/test-upload", async (route) => {
    await pending;
    await route.fulfill({ status: 200, body: "" });
  });
  await page.locator('input[type="file"]').setInputFiles({
    name: "upload.epub",
    mimeType: "application/epub+zip",
    buffer: Buffer.from("test book contents"),
  });
  await expect(page.getByText("Uploading book", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("progressbar", { name: "Book upload progress" }),
  ).toBeVisible();
  finish();
  await expect(page).toHaveURL(new RegExp(`/books/${id}/read`));
  await expect(page.locator(".notice")).toHaveCSS(
    "background-color",
    "rgb(44, 59, 51)",
  );
  await expect(page.locator(".notice")).toHaveCSS(
    "color",
    "rgb(226, 233, 229)",
  );
  await expect(
    page.getByRole("progressbar", { name: "Book upload progress" }),
  ).toHaveCount(0);
  await expect(page.locator(".offline-save")).toHaveAttribute(
    "title",
    "Saved offline",
  );
  expect(originalDownloads).toBe(0);
});

test("PDF rendering survives an offline reload after saving the book", async ({
  page,
  context,
}) => {
  await mockLibrary(page, false, false, "pdf");
  const pdf = pdfFixture();
  await page.route("**/test-original", (route) =>
    route.fulfill({ body: pdf, contentType: "application/pdf" }),
  );
  await page.goto("/");
  await openBook(page);
  await expect(page.locator(".offline-save")).toHaveAttribute(
    "title",
    "Saved offline",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const backdrop = page.getByRole("button", {
    name: "Close sidebar from outside",
    exact: true,
  });
  if (await backdrop.isVisible())
    await backdrop.click({ position: { x: 388, y: 400 } });
  await expect(backdrop).toBeHidden();
  await showReaderPill(page);
  for (const [mode, expected] of [
    ["Dark", [32, 37, 38]],
    ["Paper", [250, 241, 223]],
    ["AMOLED", [0, 0, 0]],
    ["White", [255, 255, 255]],
  ] as const) {
    await openReaderSetting(page, "Background color");
    await page.getByRole("button", { name: mode, exact: true }).click();
    await expect
      .poll(async () => {
        const pixel = await page
          .locator(".pdf-page canvas")
          .evaluate((canvas: HTMLCanvasElement) =>
            Array.from(
              canvas.getContext("2d")!.getImageData(0, 0, 1, 1).data,
            ).slice(0, 3),
          );
        return Math.max(
          ...pixel.map((channel, index) => Math.abs(channel - expected[index])),
        );
      })
      .toBeLessThanOrEqual(2);
    if (mode === "Dark")
      await page.screenshot({ path: "/tmp/aj-library-dark-pdf.png" });
  }

  await expect(page.locator(".pdf-page canvas")).toHaveAttribute(
    "width",
    "600",
  );
  await page.unroute("**/api/auth/session");
  await page.unroute("**/api/library/**");
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".pdf-page canvas")).toHaveAttribute(
    "width",
    "600",
  );
  await expect(page.getByText(/PDF preview unavailable/)).toHaveCount(0);
});

for (const width of [390, 1280]) {
  test(`reader pill keeps its order and height in both modes at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockLibrary(page);
    await page.goto("/");
    await openBook(page);
    const pill = page.getByRole("group", { name: "Reading controls" });
    const order = () =>
      pill
        .locator(":scope > button, :scope > details > summary")
        .evaluateAll((elements) =>
          elements.map((element) => element.getAttribute("aria-label")),
        );
    const expected = [
      "Contents",
      "Previous page",
      "Next page",
      "Reader settings",
      "Hide reader controls",
    ];
    await expect.poll(order).toEqual(expected);
    for (const fullscreen of [false, true]) {
      if (fullscreen)
        await pill
          .getByRole("button", { name: "Hide reader controls" })
          .click();
      await expect(pill).toBeVisible();
      await expect
        .poll(order)
        .toEqual([
          ...expected.slice(0, -1),
          fullscreen ? "Exit fullscreen" : "Hide reader controls",
        ]);
      const before = (await pill.boundingBox())!;
      const pillHeight = await pill.evaluate(
        (element) => (element as HTMLElement).offsetHeight,
      );
      expect(before.x).toBeGreaterThanOrEqual(0);
      expect(before.x + before.width).toBeLessThanOrEqual(width);
      await pill.getByRole("button", { name: "Contents", exact: true }).click();
      await expect(pill.locator(".reader-section-status")).toHaveText(
        "Section 1 of 1",
      );
      await expect(pill.locator(".reader-sections input")).toHaveCount(0);
      await pill.getByRole("button", { name: "Contents", exact: true }).click();
      await pill
        .getByRole("button", { name: "Reader settings", exact: true })
        .click();
      await openReaderSetting(page, "Reading font");
      await expect(
        pill.getByRole("button", { name: "Literata", exact: true }),
      ).toBeVisible();
      expect(
        await pill.evaluate((element) => (element as HTMLElement).offsetHeight),
      ).toBe(pillHeight);
      const containment = await pill
        .locator(".typography-options")
        .evaluate((panel) => {
          const menu = panel.querySelector("details[open] .dropdown-panel")!;
          return {
            inside: panel.contains(menu),
            overflow: getComputedStyle(panel).overflowY,
            position: getComputedStyle(menu).position,
            width: menu.clientWidth <= panel.clientWidth,
          };
        });
      expect(containment).toEqual({
        inside: true,
        overflow: fullscreen ? "visible" : "auto",
        position: fullscreen ? "absolute" : "static",
        width: true,
      });
      await pill.getByRole("button", { name: "Literata", exact: true }).click();
      await page.keyboard.press("Escape");
      await pill
        .getByRole("button", { name: "Reader settings", exact: true })
        .click();
    }
  });
}

for (const width of [390, 834, 1280]) {
  test(`reader surfaces and contained menus work across themes at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockLibrary(page);
    const chapters = structuredClone(source);
    chapters.sections = Array.from({ length: 61 }, (_, index) => ({
      ...source.sections[0],
      id: `p${index + 1}`,
      page: index + 1,
      chapter: `Chapter ${index + 1}`,
    }));
    await page.route("**/api/library/books/*/source", (route) =>
      route.fulfill({ json: chapters }),
    );
    await page.goto("/");
    await openBook(page);
    const pill = page.getByRole("group", { name: "Reading controls" });
    if (width > 760) {
      const back = page.locator(".reader-toolbar .reader-back");
      const picker = page.getByRole("button", {
        name: "Book view",
        exact: true,
      });
      const backBounds = (await back.boundingBox())!;
      const pickerBounds = (await picker.boundingBox())!;
      expect(
        Math.abs(
          backBounds.y +
            backBounds.height / 2 -
            pickerBounds.y -
            pickerBounds.height / 2,
        ),
      ).toBeLessThan(2);
      await expect(picker).toHaveCSS("border-top-width", "0px");
      await expect(picker.locator("svg")).toBeVisible();
    }
    for (const fullscreen of [false, true]) {
      if (fullscreen)
        await pill
          .getByRole("button", { name: "Hide reader controls" })
          .click();
      for (const theme of ["White", "Paper", "Dark", "AMOLED"]) {
        await openReaderSetting(page, "Background color");
        await pill.getByRole("button", { name: theme, exact: true }).click();
        await closeReaderSettings(page);
        await pill
          .getByRole("button", { name: "Contents", exact: true })
          .click();
        await expect(pill.locator(".chapter-list button")).toHaveCount(61);
        await expect(pill.locator(".reader-sections input")).toHaveCount(0);
        const selected = pill.locator('[aria-current="location"]');
        await expect(selected).toBeVisible();
        const colors = await pill.evaluate((element) => {
          const panel = element.querySelector(".reader-section-options")!;
          const selected = element.querySelector('[aria-current="location"]')!;
          const summary = element.querySelector("details[open] > summary")!;
          const themeChoice = element.querySelector(
            '[aria-label="Background color options"] button[aria-pressed="true"]',
          )!;
          const restingTrigger = element.querySelector(
            '[aria-label="Reader settings"]',
          )!;
          return {
            option: getComputedStyle(themeChoice).backgroundColor,
            optionInk: getComputedStyle(themeChoice).color,
            ink: getComputedStyle(element).color,
            restingBorder: getComputedStyle(restingTrigger).borderTopWidth,
            restingBackground: getComputedStyle(restingTrigger).backgroundColor,
            pill: getComputedStyle(element).backgroundColor,
            panel: getComputedStyle(panel).backgroundColor,
            selected: getComputedStyle(selected).backgroundColor,
            expanded: getComputedStyle(summary).backgroundColor,
          };
        });
        expect(colors.pill).toBe(colors.panel);
        expect(colors.selected).toBe(colors.expanded);
        expect(colors.option).toBe(colors.selected);
        expect(colors.optionInk).toBe(colors.ink);
        expect(colors.restingBorder).toBe("0px");
        expect(colors.restingBackground).toBe("rgba(0, 0, 0, 0)");
        expect(colors.selected).not.toBe(colors.pill);
        await pill
          .getByRole("button", { name: "Chapter 61", exact: false })
          .click();
        await pill
          .getByRole("button", { name: "Contents", exact: true })
          .click();
        await expect(pill.locator(".reader-section-status")).toHaveText(
          "Section 61 of 61",
        );
        await expect(
          pill.locator('[aria-current="location"]'),
        ).toBeInViewport();
        if (fullscreen && theme === "Dark")
          await page.screenshot({
            path: `/tmp/aj-reader-sections-${width}.png`,
          });
        await pill
          .getByRole("button", { name: "Contents", exact: true })
          .click();
        await pill
          .getByRole("button", { name: "Reader settings", exact: true })
          .click();
        await openReaderSetting(page, "Reading font");
        await expect(
          pill.getByRole("button", { name: "Literata", exact: true }),
        ).toBeInViewport();
        const panel = pill.locator(".typography-options");
        const options = panel.locator("details[open] .dropdown-panel");
        const panelBounds = (await panel.boundingBox())!;
        const optionBounds = (await options.boundingBox())!;
        expect(optionBounds.x).toBeGreaterThanOrEqual(panelBounds.x);
        expect(optionBounds.x + optionBounds.width).toBeLessThanOrEqual(
          panelBounds.x + panelBounds.width,
        );
        expect(optionBounds.y).toBeGreaterThanOrEqual(panelBounds.y);
        expect(optionBounds.y + optionBounds.height).toBeLessThanOrEqual(
          panelBounds.y + panelBounds.height,
        );
        if (fullscreen && theme === "Dark")
          await page.screenshot({ path: `/tmp/aj-reader-font-${width}.png` });
        await pill
          .getByRole("button", { name: "Literata", exact: true })
          .click();
        await closeReaderSettings(page);
      }
    }
    await page.screenshot({ path: `/tmp/aj-reader-refined-${width}.png` });
  });
}

for (const width of [390, 1280]) {
  test(`home cards keep equal heights and expose icon actions at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const book = await mockLibrary(page, false, true);
    book.title =
      "A much longer book title that takes more than two lines to display in a small library card";
    book.author = "An author with a long name that should not stretch the card";
    Object.assign(book, { cached: true, activeVersion: null });
    await page.route(`**/api/library/books/${id}/sync`, async (route) => {
      for (const mutation of route.request().postDataJSON())
        book.state = applyMutation(book.state, mutation) as typeof book.state;
      await route.fulfill({ json: book.state });
    });
    await page.goto("/");
    await dismissSidebar(page);
    const cards = page.locator(".book-card");
    await expect(cards).toHaveCount(2);
    await dismissSidebar(page);
    const sizes = await cards.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().height),
    );
    expect(sizes[0]).toBeCloseTo(sizes[1], 0);
    await page.screenshot({ path: `/tmp/aj-library-home-cards-${width}.png` });
    const first = cards.filter({
      has: page.locator(`a[href^="/books/${id}/"]`),
    });
    await expect(
      first.getByRole("img", { name: "Saved offline", exact: true }),
    ).toBeVisible();
    await expect(first.getByText("Saved offline", { exact: true })).toHaveCount(
      0,
    );
    await first
      .getByRole("button", { name: "Bookmark book", exact: true })
      .click();
    await expect(
      first.getByRole("button", { name: "Remove book bookmark", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await first
      .getByRole("button", { name: "Remove book bookmark", exact: true })
      .click();
    await expect(
      first.getByRole("button", { name: "Bookmark book", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".shelf")).toBeVisible();
    await first
      .getByRole("button", { name: "Delete book", exact: true })
      .click();
    const confirmation = first.getByRole("dialog", { name: "Delete book?" });
    await expect(confirmation).toBeVisible();
    await confirmation
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await expect(confirmation).not.toBeVisible();
    await expect(first).toBeVisible();
    await page.route(`**/api/library/books/${id}`, (route) =>
      route.fulfill({ json: { ok: true } }),
    );
    await first
      .getByRole("button", { name: "Delete book", exact: true })
      .click();
    await confirmation
      .getByRole("button", { name: "Delete book", exact: true })
      .click();
    await expect(cards).toHaveCount(1);
    await expect(
      page.getByRole("link", { name: "A First Book", exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: `/tmp/aj-library-home-${width}.png` });
  });
}

test("side clicks turn pages outside fullscreen and the sections header stays flush", async ({
  page,
}) => {
  await mockLibrary(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const chapters = structuredClone(source);
  chapters.sections = Array.from({ length: 61 }, (_, index) => ({
    ...source.sections[0],
    id: `p${index + 1}`,
    page: index + 1,
    chapter: `Chapter ${index + 1}`,
  }));
  await page.route("**/api/library/books/*/source", (route) =>
    route.fulfill({ json: chapters }),
  );
  await page.goto("/");
  await openBook(page);
  const viewport = page.locator(".reader-viewport");
  const bounds = (await viewport.boundingBox())!;
  await viewport.click({ position: { x: bounds.width - 20, y: 40 } });
  await expect(page).toHaveURL(/section=2/);
  await expect(page.locator(".book-detail")).not.toHaveClass(
    /reader-immersive/,
  );
  await viewport.click({ position: { x: 20, y: 40 } });
  await expect(page).toHaveURL(/section=1/);
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  const panel = page.locator(".reader-section-options");
  for (const scrollTop of [0, 500, 10000]) {
    await panel.evaluate((element, top) => {
      element.scrollTop = top;
    }, scrollTop);
    const popup = (await panel.boundingBox())!;
    const header = (await page
      .locator(".reader-section-navigation")
      .boundingBox())!;
    expect(header.y - popup.y).toBeLessThanOrEqual(1);
    expect(header.x - popup.x).toBeLessThanOrEqual(1);
    await expect(page.locator(".reader-section-status")).toBeVisible();
  }
});

test("fullscreen pill hides after idle time, wakes on tap and stays open for menus", async ({
  page,
}) => {
  await mockLibrary(page);
  await page.goto("/");
  await openBook(page);
  await page.clock.install();
  const pill = page.getByRole("group", { name: "Reading controls" });
  await pill.getByRole("button", { name: "Hide reader controls" }).click();
  await expect(page.locator(".book-detail")).toHaveClass(/reader-immersive/);
  await page.clock.fastForward(3300);
  await expect(page.locator(".reader-settings")).toHaveAttribute(
    "data-hidden",
    "true",
  );
  await showReaderPill(page);
  await expect(pill).toBeVisible();
  await page.clock.fastForward(400);
  await page.locator(".reader-viewport").click();
  await expect(page.locator(".reader-settings")).toHaveAttribute(
    "data-hidden",
    "true",
  );
  await page.clock.fastForward(400);
  await page.locator(".reader-viewport").click();
  await expect(pill).toBeVisible();
  await pill.getByRole("button", { name: "Contents", exact: true }).click();
  await expect(pill.locator("details[open]")).toHaveCount(1);
  await page.clock.fastForward(5000);
  await expect(pill).toBeVisible();
  await pill.getByRole("button", { name: "Contents", exact: true }).click();
  await page.clock.fastForward(3300);
  await expect(page.locator(".reader-settings")).toHaveAttribute(
    "data-hidden",
    "true",
  );
});

test("chapter list groups repeated titles while retaining section navigation", async ({
  page,
}) => {
  await mockLibrary(page);
  const chapters = structuredClone(source);
  chapters.sections = Array.from({ length: 6 }, (_, index) => ({
    ...source.sections[0],
    id: `p${index + 1}`,
    page: index + 1,
    chapter: index < 3 ? "Introduction" : "Next chapter",
  }));
  await page.route("**/api/library/books/*/source", (route) =>
    route.fulfill({ json: chapters }),
  );
  await page.goto("/");
  await openBook(page);
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await expect(page.locator(".chapter-list button")).toHaveCount(2);
  await page.getByRole("button", { name: "Next section", exact: true }).click();
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await expect(page.locator(".reader-section-status")).toHaveText(
    "Section 2 of 6",
  );
  await expect(
    page.locator('.chapter-list [aria-current="location"]'),
  ).toContainText("Introduction");
});

test("screen awake preference persists and releases its lock outside fullscreen", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const tracker = { requests: 0, releases: 0 };
    Object.assign(window, { wakeTracker: tracker });
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          tracker.requests++;
          const sentinel = new EventTarget() as EventTarget & {
            released: boolean;
            release: () => Promise<void>;
          };
          sentinel.released = false;
          sentinel.release = async () => {
            if (!sentinel.released) {
              sentinel.released = true;
              tracker.releases++;
              sentinel.dispatchEvent(new Event("release"));
            }
          };
          return sentinel;
        },
      },
    });
  });
  await mockLibrary(page);
  await page.goto("/settings");
  const setting = page.getByRole("checkbox", {
    name: "Keep screen awake in fullscreen",
    exact: true,
  });
  await setting.check();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await openBook(page);
  await page.getByRole("button", { name: "Hide reader controls" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { wakeTracker: { requests: number } })
            .wakeTracker.requests,
      ),
    )
    .toBe(1);
  await page
    .getByRole("button", { name: "Exit fullscreen", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { wakeTracker: { releases: number } })
            .wakeTracker.releases,
      ),
    )
    .toBe(1);
  await page.reload();
  expect(
    await page.evaluate(() => localStorage.getItem("aj-library-keep-awake")),
  ).toBe("true");
});

test("page turns start promptly and rapid turns settle on the selected page", async ({
  page,
}) => {
  await mockLibrary(page);
  const long = structuredClone(source);
  long.sections[0].paragraphs = Array.from({ length: 80 }, (_, index) => ({
    id: `p1-b${index}`,
    text: `Passage ${index}. Read at a comfortable pace. Practice strengthens recall and take breaks to make learning sustainable.`,
  }));
  await page.route("**/api/library/books/*/source", (route) =>
    route.fulfill({ json: long }),
  );
  await page.goto("/");
  await openBook(page);
  await expect(page.locator(".reader-viewport")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Next page", exact: true }),
  ).toBeEnabled();
  const motion = await page.evaluate(async () => {
    const viewport = document.querySelector<HTMLElement>(".reader-viewport")!;
    (
      document.querySelector('[aria-label="Next page"]') as HTMLButtonElement
    ).click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    return viewport.scrollLeft;
  });
  expect(motion).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator(".canvas-navigation > span")).toHaveAttribute(
    "data-screen-page",
    "3",
  );
  await expect
    .poll(() =>
      page
        .locator(".reader-viewport")
        .evaluate((element) =>
          Math.abs(element.scrollLeft - 2 * (element.clientWidth + 32)),
        ),
    )
    .toBeLessThan(1);
});

for (const width of [390, 834, 1280]) {
  test(`book views keep a compact header without the section title at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockLibrary(page);
    const chapters = structuredClone(source);
    chapters.sections.push({
      ...source.sections[0],
      id: "p2",
      page: 2,
      chapter: "A second chapter",
    });
    await page.route("**/api/library/books/*/source", (route) =>
      route.fulfill({ json: chapters }),
    );
    await page.goto("/");
    await openBook(page);
    const picker = page.getByRole("button", { name: "Book view", exact: true });
    await expect(page.locator(".reader-section-name")).toHaveCount(0);
    const pickerBounds = (await picker.boundingBox())!;
    const backBounds = (await page
      .getByRole("link", { name: "Back to library", exact: true })
      .boundingBox())!;
    expect(
      Math.abs(
        pickerBounds.y +
          pickerBounds.height / 2 -
          backBounds.y -
          backBounds.height / 2,
      ),
    ).toBeLessThan(2);
    if (width <= 760) {
      await expect(page.locator(".book-detail > .reader-toolbar")).toHaveCount(
        0,
      );
      await expect(page.locator(".topbar .book-view-picker")).toBeVisible();
    }
    let headerY: number | undefined;
    for (const [view, selector] of [
      ["Read book", ".reading-layout"],
      ["Idea cards", ".cards-layout"],
      ["Notes & bookmarks", ".notes-list"],
      ["AI processing", ".processing-panel"],
    ]) {
      if (view !== "Read book") await chooseView(page, view);
      const toolbar = (await page.locator(".reader-toolbar").boundingBox())!;
      const content = page.locator(selector);
      await expect(content).toBeVisible();
      const contentBounds = (await content.boundingBox())!;
      headerY ??= toolbar.y;
      expect(toolbar.y).toBeCloseTo(headerY, 0);
      if (width > 760)
        expect(contentBounds.y - toolbar.y - toolbar.height).toBeCloseTo(12, 0);
    }
  });
}

test("notes and bookmarks show readable source context and preserve actions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 1000 });
  const book = await mockLibrary(page);
  Object.assign(book.state, {
    annotations: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        kind: "note",
        target: "p1-b0",
        version: "original",
        text: "Remember to practice every day.",
        revision: 1,
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        kind: "bookmark",
        target: "p1-b0",
        version: "original",
        text: "",
        revision: 1,
      },
    ],
  });
  await page.route(`**/api/library/books/${id}/sync`, async (route) => {
    for (const mutation of route.request().postDataJSON())
      book.state = applyMutation(book.state, mutation) as typeof book.state;
    await route.fulfill({ json: book.state });
  });
  await page.goto("/");
  await openBook(page);
  await expect(page.locator(".reader-viewport")).toBeVisible();
  await chooseView(page, "Notes & bookmarks");
  await expect(page.locator(".notes-heading")).toContainText("2 saved items");
  await expect(page.locator(".note-card")).toHaveCount(2);
  const note = page
    .locator(".note-card")
    .filter({ hasText: "Remember to practice every day." });
  await expect(note.locator(".note-context")).toHaveText(
    "Learning through practice",
  );
  await expect(note.locator(".note-excerpt")).toContainText(
    "Practice strengthens recall",
  );
  await expect(
    note.getByRole("button", { name: "Edit note", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".notes-list")).not.toContainText("p1-b0");
  await page.screenshot({ path: "/tmp/aj-library-notes-refined.png" });
  await note
    .getByRole("button", { name: "Delete annotation", exact: true })
    .click();
  await expect(page.locator(".note-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Open passage", exact: true }).click();
  await expect(page.locator("#source-p1-b0")).toHaveClass(/highlight/);
});

for (const width of [390, 1280]) {
  test(`fullscreen hides the toolbar and the note editor stays usable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const book = await mockLibrary(page);
    const chapters = structuredClone(source);
    chapters.sections[0].page = 12;
    chapters.sections.push({
      ...source.sections[0],
      id: "p2",
      page: 42,
      chapter: "Next chapter",
    });
    await page.route("**/api/library/books/*/source", (route) =>
      route.fulfill({ json: chapters }),
    );
    await page.route(`**/api/library/books/${id}/sync`, async (route) => {
      for (const mutation of route.request().postDataJSON())
        book.state = applyMutation(book.state, mutation) as typeof book.state;
      await route.fulfill({ json: book.state });
    });
    await page.goto("/");
    await openBook(page);
    await expect(page.locator(".reader-toolbar")).toBeVisible();
    await page.getByRole("button", { name: "Contents", exact: true }).click();
    const row = page
      .locator(".chapter-list button")
      .filter({ hasText: "Next chapter" });
    await expect(row.locator(".reader-section-number")).toHaveText("42");
    const title = (await row.locator(".reader-section-title").boundingBox())!;
    const number = (await row.locator(".reader-section-number").boundingBox())!;
    expect(number.x).toBeGreaterThanOrEqual(title.x + title.width);
    await page.getByRole("button", { name: "Contents", exact: true }).click();
    await page
      .getByRole("button", { name: "Hide reader controls", exact: true })
      .click();
    await expect(page.locator(".reader-toolbar")).toBeHidden();
    await expect(page.locator(".book-view-picker")).toBeHidden();
    await expect(page.locator(".reader-section-name")).toBeHidden();
    await page.getByRole("button", { name: "Add note", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add note", exact: true });
    await expect(dialog).toBeVisible();
    const input = dialog.getByRole("textbox", { name: "Note text" });
    await expect(input).toBeFocused();
    await expect(dialog.locator("#note-context")).toHaveText(
      "Learning through practice",
    );
    await expect(dialog.locator(".note-editor-excerpt")).toContainText(
      "Practice strengthens recall",
    );
    await expect(dialog).not.toContainText("p1-b0");
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await page.getByRole("button", { name: "Add note", exact: true }).click();
    await input.fill("One small thought worth keeping.");
    await page.screenshot({ path: `/tmp/aj-library-note-editor-${width}.png` });
    await dialog
      .getByRole("button", { name: "Save note", exact: true })
      .click();
    await expect(dialog).not.toBeVisible();
    if (
      await page
        .locator(".book-detail")
        .evaluate((element) => element.classList.contains("reader-immersive"))
    ) {
      await showReaderPill(page);
      await page
        .getByRole("button", { name: "Exit fullscreen", exact: true })
        .click();
    }
    await chooseView(page, "Notes & bookmarks");
    await expect(page.locator(".note-text")).toHaveText(
      "One small thought worth keeping.",
    );
    await page.getByRole("button", { name: "Edit note", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Edit note", exact: true });
    await expect(edit.getByRole("textbox", { name: "Note text" })).toHaveValue(
      "One small thought worth keeping.",
    );
    await edit.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(edit).not.toBeVisible();
  });
}

test("reader settings stay open for adjustments and dismiss one level per outside click", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  await openBook(page);
  const pill = page.getByRole("group", { name: "Reading controls" });
  const settings = pill.locator(".reader-typography");
  await pill
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await settings
    .getByRole("button", { name: "Text size", exact: true })
    .click();
  await settings.getByRole("button", { name: "Large", exact: true }).click();
  await expect(page.locator(".reflow")).toHaveCSS("font-size", "23px");
  await settings.getByRole("button", { name: "Small", exact: true }).click();
  await expect(page.locator(".reflow")).toHaveCSS("font-size", "17px");
  await expect(settings.locator("details[open]")).toHaveCount(1);
  await page.mouse.click(5, 180);
  await expect(settings).toHaveAttribute("open", "");
  await expect(settings.locator("details[open]")).toHaveCount(0);
  await page.mouse.click(5, 180);
  await expect(settings).not.toHaveAttribute("open", "");
  await pill
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await settings
    .getByRole("button", { name: "Background color", exact: true })
    .click();
  await settings.getByRole("button", { name: "Paper", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");
  await settings.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(settings.locator("details[open]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const before = await pill.boundingBox();
  expect(before!.height).toBeLessThanOrEqual(58);
  await pill.getByRole("button", { name: "Hide reader controls" }).click();
  await expect(page.locator(".book-detail")).toHaveClass(/reader-immersive/);
  await expect(
    pill.getByRole("button", { name: "Exit fullscreen" }),
  ).toBeVisible();
  await pill.getByRole("button", { name: "Exit fullscreen" }).click();
  await expect(page.locator(".book-detail")).not.toHaveClass(
    /reader-immersive/,
  );
});

for (const [width, height] of [
  [390, 667],
  [390, 844],
  [844, 390],
  [1280, 900],
]) {
  test(`fullscreen settings fit without scrolling at ${width} by ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockLibrary(page);
    await page.goto("/");
    await openBook(page);
    await page.getByRole("button", { name: "Hide reader controls" }).click();
    await expect(page.locator(".reader-immersive")).toBeVisible();
    await page
      .getByRole("button", { name: "Reader settings", exact: true })
      .click();
    const panel = page.locator(".typography-options");
    const wake = panel.getByRole("checkbox");
    await expect(wake).toBeInViewport();
    const wakeBounds = (await wake.boundingBox())!;
    for (const label of [
      "Text color",
      "Background color",
      "Text size",
      "Reading font",
      "Line spacing",
      "Paragraph spacing",
      "Letter spacing",
    ]) {
      const control = panel.getByRole("button", { name: label, exact: true });
      await expect(control).toBeInViewport();
      expect((await control.boundingBox())!.y).toBeGreaterThan(wakeBounds.y);
    }
    const bounds = (await panel.boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.height).toBeLessThan(height);
    expect(
      await panel.evaluate(
        (element) => element.scrollHeight <= element.clientHeight + 1,
      ),
    ).toBe(true);
    await panel
      .getByRole("button", { name: "Reading font", exact: true })
      .click();
    const fonts = panel.locator('[aria-label="Reading font options"]');
    expect(
      await fonts.evaluate(
        (element) => element.scrollHeight <= element.clientHeight + 1,
      ),
    ).toBe(true);
    await expect(
      fonts.getByRole("button", { name: "Literata", exact: true }),
    ).toBeInViewport();
    await expect(
      fonts.getByRole("button", { name: "System sans", exact: true }),
    ).toBeInViewport();
    await fonts.getByRole("button", { name: "Comfortaa", exact: true }).click();
    await expect(page.locator(".reflow")).toHaveCSS(
      "font-family",
      "Comfortaa, sans-serif",
    );
    await expect(fonts).toBeVisible();
    await page.screenshot({
      path: `/tmp/aj-settings-fit-${width}-${height}.png`,
    });
  });
}

test("pill shows document page and whole book total across sections", async ({
  page,
}) => {
  const book = await mockLibrary(page);
  book.pageCount = 533;
  const pages = structuredClone(source);
  pages.sections = [12, 13, 14].map((number, index) => ({
    ...source.sections[0],
    id: `p${index + 1}`,
    page: number,
  }));
  await page.route("**/api/library/books/*/source", (route) =>
    route.fulfill({ json: pages }),
  );
  await page.goto("/");
  await openBook(page);
  const counter = page.locator(".canvas-navigation > span");
  await expect(counter).toHaveText("12 of 533");
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page.getByRole("button", { name: "Next section", exact: true }).click();
  await expect(counter).toHaveText("13 of 533");
  await openReaderSetting(page, "Text size");
  await page.getByRole("button", { name: "Extra large", exact: true }).click();
  await expect(counter).toHaveText("13 of 533");
});

test("add book is a floating circle using the active theme", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  const upload = page.locator(".floating-add");
  await expect(upload).toBeVisible();
  expect((await upload.boundingBox())!.height).toBeLessThanOrEqual(100);
  for (const theme of ["white", "paper", "dark", "amoled"]) {
    await page
      .locator("html")
      .evaluate(
        (element, value) => element.setAttribute("data-theme", value),
        theme,
      );
    const colors = await upload.evaluate((element) => {
      const probe = document.createElement("span");
      probe.className = "primary";
      element.append(probe);
      const expected = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { actual: getComputedStyle(element).backgroundColor, expected };
    });
    expect(colors.actual).toBe(colors.expected);
  }
  await page.screenshot({ path: "/tmp/aj-add-book-themed.png" });
});

test("app switching preserves immersive reading and the next tap restores fullscreen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  await openBook(page);
  const viewport = page.locator(".reader-viewport");
  await viewport.dblclick();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await page.evaluate(async () => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await document.exitFullscreen();
  });
  await expect(page.locator(".book-detail")).toHaveClass(/reader-immersive/);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await viewport.click();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  await expect(page.locator(".book-detail")).not.toHaveClass(
    /reader-immersive/,
  );
});

test("reading progress markers and fullscreen exit preserve the opening page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/?filter=unread");
  const card = page.locator(".book-card").first();
  await expect(card.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "0",
  );
  await expect(card.locator(".progress-marker")).toHaveCSS("left", "0px");
  await expect(card.locator(".book-description small .status")).toBeVisible();
  await dismissSidebar(page);
  await card
    .getByRole("link", { name: "Read The Practice of Learning", exact: true })
    .click();
  await expect(page.locator(".reader-immersive")).toBeVisible();
  await page
    .getByRole("button", { name: "Exit fullscreen", exact: true })
    .click();
  await expect(page).toHaveURL(/\/\?filter=unread$/);
  await expect(page.locator(".book-detail")).toHaveCount(0);
  await dismissSidebar(page);
  await page
    .getByRole("link", { name: "The Practice of Learning", exact: true })
    .click();
  const detailsUrl = page.url();
  await expect(
    page.locator(".document-details .progress-marker"),
  ).toBeVisible();
  await page.getByRole("link", { name: "Read book", exact: true }).click();
  await expect(page.locator(".reader-immersive")).toBeVisible();
  await page.evaluate(() => document.exitFullscreen());
  await expect(page).toHaveURL(detailsUrl);
  await expect(page.locator(".book-detail")).toHaveCount(0);
});

for (const width of [390, 1280]) {
  test(`AI details estimates generation and cancels work at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockLibrary(page);
    let status = "";
    const run = () => ({
      id: version,
      model: "openai/test-model",
      status,
      completed: 1,
      total: 3,
      createdAt: new Date().toISOString(),
      estimate: { input: 100, output: 100, cost: 0.01 },
      attempts: [],
    });
    await page.route(`**/api/library/books/${id}/runs`, async (route) => {
      if (route.request().method() === "POST") status = "queued";
      await route.fulfill({
        json:
          route.request().method() === "POST"
            ? { id: version }
            : status
              ? [run()]
              : [],
      });
    });
    await page.route(`**/api/library/books/${id}/estimate`, (route) =>
      route.fulfill({
        json: {
          token: "quote",
          model: "openai/test-model",
          total: 3,
          estimate: { input: 100, output: 100, cost: 0.01 },
        },
      }),
    );
    await page.route(
      `**/api/library/books/${id}/runs/${version}/cancel`,
      async (route) => {
        status = "cancelled";
        await route.fulfill({ json: { ok: true } });
      },
    );
    await page.goto(`/books/${id}/details`);
    await dismissSidebar(page);
    const panel = page.getByRole("region", { name: "AI idea cards" });
    await expect(panel.getByRole("status")).toHaveText("Not generated");
    await dismissSidebar(page);
    await panel
      .getByRole("button", { name: "Generate idea cards", exact: true })
      .click();
    await panel
      .getByRole("button", { name: "Estimate generation", exact: true })
      .click();
    expect(status).toBe("");
    await expect(panel).toContainText("US$0.0100");
    await panel
      .getByRole("button", { name: "Confirm and generate cards" })
      .click();
    await expect(panel.getByRole("status")).toHaveText("Queued");
    await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "1");
    await panel
      .getByRole("button", { name: "Cancel remaining work", exact: true })
      .click();
    await expect(panel.getByRole("status")).toHaveText("Cancelled");
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  });
}

test("AI details retries failures and opens cached cards offline", async ({
  page,
  context,
}) => {
  await mockLibrary(page);
  let status = "failed";
  await page.route(`**/api/library/books/${id}/runs`, (route) =>
    route.fulfill({
      json: [
        {
          id: version,
          model: "openai/test-model",
          status,
          completed: 1,
          total: 3,
          createdAt: new Date().toISOString(),
          error: status === "failed" ? "Provider unavailable" : null,
          estimate: { input: 100, output: 100, cost: 0.01 },
          attempts: [],
        },
      ],
    }),
  );
  await page.route(
    `**/api/library/books/${id}/runs/${version}/retry`,
    async (route) => {
      status = "queued";
      await route.fulfill({ json: { ok: true } });
    },
  );
  // Opening cards first saves this selected version for offline use.
  await page.goto(`/books/${id}/cards`);
  await expect(page.locator(".idea-card").first()).toBeVisible();
  await page.goto(`/books/${id}/details`);
  await dismissSidebar(page);
  const panel = page.getByRole("region", { name: "AI idea cards" });
  await expect(panel.getByRole("status")).toHaveText("Failed");
  await dismissSidebar(page);
  await expect(panel.getByRole("alert")).toHaveText("Provider unavailable");
  await panel
    .getByRole("button", { name: "Retry unfinished sections", exact: true })
    .click();
  await expect(panel.getByRole("status")).toHaveText("Queued");
  await context.setOffline(true);
  await expect(panel.getByRole("status")).toContainText("Offline");
  await expect(
    panel.getByRole("button", { name: "Cancel remaining work", exact: true }),
  ).toBeDisabled();
  await panel
    .getByRole("button", { name: "View idea cards", exact: true })
    .click();
  await expect(page.locator(".idea-card").first()).toBeVisible();
});

test("Groq quota pauses keep cancellation available and summaries remain cached offline", async ({
  page,
  context,
}) => {
  await mockLibrary(page);
  await page.route(`**/api/library/books/${id}/runs`, (route) =>
    route.fulfill({
      json: [
        {
          id: version,
          model: "openai/gpt-oss-120b",
          status: "running",
          completed: 1,
          total: 1,
          resumeAt: new Date(Date.now() + 3600000).toISOString(),
          createdAt: new Date().toISOString(),
          estimate: { input: 100, output: 100, cost: 0 },
          attempts: [],
        },
      ],
    }),
  );
  await page.route(
    `**/api/library/books/${id}/runs/${version}/cards`,
    (route) =>
      route.fulfill({
        json: [
          {
            ...cards[0],
            summary: "Chapter summary from saved cards.",
            bookSummary: "Book summary from chapter summaries.",
          },
        ],
      }),
  );
  await page.goto(`/books/${id}/details`);
  await dismissSidebar(page);
  const panel = page.getByRole("region", { name: "AI idea cards" });
  await expect(panel).toContainText("Quota pause · resumes after");
  await expect(panel).toContainText("Preparing chapter and book summaries");
  await expect(
    panel.getByRole("button", { name: "Cancel remaining work" }),
  ).toBeEnabled();
  await dismissSidebar(page);
  await panel
    .getByRole("button", { name: "View idea cards", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Book summary" }),
  ).toContainText("Book summary from chapter summaries.");
  await expect(page.locator(".cards-layout")).toContainText(
    "Chapter summary from saved cards.",
  );
  await expect(page.locator(".offline-save")).toHaveAttribute(
    "title",
    "Saved offline",
  );
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    while (!navigator.serviceWorker.controller)
      await new Promise((r) => setTimeout(r, 50));
  });
  await page.unrouteAll();
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Book summary" }),
  ).toContainText("Book summary from chapter summaries.");
});

for (const width of [390, 1280]) {
  test(`book and section token usage and settings totals at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockLibrary(page);
    await page.route(`**/api/library/books/${id}/runs`, (route) =>
      route.fulfill({
        json: [
          {
            id: version,
            model: "openai/gpt-oss-120b",
            status: "done",
            completed: 1,
            total: 1,
            createdAt: new Date().toISOString(),
            estimate: { input: 100, output: 100, cost: 0 },
            attempts: [
              {
                id: "a",
                part: 0,
                taskKey: "cards:0",
                sectionTitle: "Learning · card passage 1",
                sectionIds: ["p1", "p2"],
                status: "failed",
                input: 100,
                output: 20,
                cost: "0",
                error: "Invalid output",
              },
              {
                id: "b",
                part: 0,
                taskKey: "cards:0",
                sectionTitle: "Learning · card passage 1",
                sectionIds: ["p1", "p2"],
                status: "done",
                input: 80,
                output: 40,
                cost: "0",
                error: null,
              },
              {
                id: "c",
                part: 1,
                taskKey: "book",
                sectionTitle: "Book summary",
                sectionIds: [],
                status: "done",
                input: 10,
                output: 5,
                cost: "0",
                error: null,
              },
              {
                id: "d",
                part: 1,
                taskKey: "chapter:0",
                sectionTitle: "Chapter summary",
                sectionIds: ["p1", "p2"],
                status: "failed",
                input: null,
                output: null,
                cost: null,
                error: "Interrupted",
              },
            ],
          },
        ],
      }),
    );
    await page.route("**/api/library/settings", (route) =>
      route.fulfill({
        json: {
          model: "openai/gpt-oss-120b",
          usage: {
            input: 1000,
            output: 250,
            total: 1250,
            attempts: 8,
            unavailable: 1,
          },
        },
      }),
    );
    await page.goto(`/books/${id}/details`);
    const usage = page.getByRole("region", {
      name: "Book token usage",
      exact: true,
    });
    await expect(usage.locator("dd")).toHaveText(["190", "65", "255", "4"]);
    await expect(usage).toContainText("Usage unavailable for 1 attempt(s)");
    await dismissSidebar(page);
    await usage.locator("summary").click();
    const table = usage.getByRole("table");
    await expect(table.getByRole("row")).toHaveCount(4);
    const passage = table
      .getByRole("row")
      .filter({ hasText: "Learning · card passage 1" });
    await expect(passage.locator("td")).toHaveText(["180", "60", "240", "2"]);
    await expect(passage).toContainText("2 source sections processed together");
    expect(await usage.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await page.goto("/settings");
    const total = page.getByRole("region", {
      name: "Total token usage",
      exact: true,
    });
    await expect(total.locator("dd")).toHaveText([
      "1,000",
      "250",
      "1,250",
      "8",
    ]);
    await expect(total).toContainText("Usage unavailable for 1 attempt(s)");
  });
}

test("generated cards can be previewed before the first version finishes", async ({
  page,
}) => {
  const book = await mockLibrary(page);
  Object.assign(book, { activeVersion: null });
  await page.route(`**/api/library/books/${id}/runs`, (route) =>
    route.fulfill({
      json: [
        {
          id: version,
          model: "openai/gpt-oss-120b",
          status: "running",
          completed: 1,
          total: 2,
          estimate: { input: 100, output: 100, cost: 0 },
          attempts: [],
          createdAt: new Date().toISOString(),
        },
      ],
    }),
  );
  let requests = 0;
  await page.route(
    `**/api/library/books/${id}/runs/${version}/cards`,
    (route) => {
      requests++;
      return route.fulfill({
        json: [
          {
            ...cards[0],
            cards:
              requests === 1
                ? cards[0].cards
                : [
                    ...cards[0].cards,
                    {
                      ...cards[0].cards[0],
                      id: "card-2",
                      title: "A newly generated idea",
                    },
                  ],
          },
        ],
      });
    },
  );
  await page.goto(`/books/${id}/details`);
  await expect(
    page.getByRole("button", { name: "View generated cards", exact: true }),
  ).toBeVisible();
  await dismissSidebar(page);
  await page
    .getByRole("button", { name: "View generated cards", exact: true })
    .click();
  await expect(page.locator(".idea-card")).toHaveCount(1);
  await expect(page.locator(".cards-layout")).toContainText(
    "Preview of generated cards",
  );
  await expect(page.locator(".idea-card")).toHaveCount(2, { timeout: 12000 });
  await expect(page.locator(".cards-layout")).toContainText(
    "A newly generated idea",
  );
});

test("saved reader preferences, continue reading and word meanings", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.addInitScript(() => {
    localStorage.setItem("aj-library-font-size", "23");
    localStorage.setItem("aj-library-line-spacing", '"1.8"');
    localStorage.setItem("aj-library-definition-language", '"English"');
    localStorage.setItem(
      "aj-library-last-read-book",
      '"11111111-1111-4111-8111-111111111111"',
    );
  });
  let lookupCalls = 0;
  await page.route("**/api/library/definition", async (route) => {
    lookupCalls++;
    await route.fulfill({ json: { meaning: "A test meaning in Malayalam." } });
  });
  await page.goto("/");
  await expect(page.locator(".floating-continue")).toBeVisible();
  await dismissSidebar(page);
  await page
    .getByRole("link", { name: "Continue reading", exact: true })
    .click();
  const passage = page.locator("[data-passage]").first();
  await expect(passage).toBeVisible();
  await expect(page.locator(".reflow")).toHaveCSS("font-size", "23px");
  await expect(page.locator(".reflow > h2")).toHaveCount(0);
  await passage.evaluate((element) => {
    const node = element.firstChild!;
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, node.textContent!.indexOf(" "));
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  await expect(page.locator(".word-selection [role=status]")).toContainText(
    "arithmetic",
  );
  expect(lookupCalls).toBe(0);
  await expect(page.locator(".offline-saved")).toHaveCount(1);
  await context.setOffline(true);
  await passage.evaluate((element) => {
    const node = element.firstChild!;
    const start = node.textContent!.indexOf("recall");
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + 6);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  await expect(page.locator(".word-selection [role=status]")).toContainText(
    "trumpet",
  );
  expect(lookupCalls).toBe(0);
  await expect(
    page.getByRole("button", { name: "Close", exact: true }),
  ).toHaveText("");
  await expect(
    page.getByRole("button", { name: "Highlight", exact: true }),
  ).toHaveText("");
  await expect(
    page.getByRole("button", { name: "Highlight", exact: true }),
  ).toBeVisible();
});

test("reader effect restarts preserve native fullscreen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.goto("/");
  await expect(
    page.getByRole("link", {
      name: "Read The Practice of Learning",
      exact: true,
    }),
  ).toBeVisible();
  await dismissSidebar(page);
  await page
    .getByRole("link", { name: "Read The Practice of Learning", exact: true })
    .click();
  await expect(page.locator(".reader-immersive")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await page.evaluate(() =>
    window.history.pushState(
      null,
      "",
      `${window.location.pathname}?immersive=1&sort=title`,
    ),
  );
  await expect(page.locator(".mobile-reader-back").first()).toHaveAttribute(
    "href",
    "/?sort=title",
  );
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await expect(page.locator(".reader-immersive")).toBeVisible();
  await page.evaluate(() => window.history.pushState(null, "", "/"));
  await expect(page.locator(".floating-continue")).toBeVisible();
  await expect(page.locator(".floating-continue")).toHaveText("");
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(false);
});

test("server dictionaries cache automatically and reader tabs work offline", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  const downloads: string[] = [];
  page.on("request", (request) => {
    if (/\/dictionaries\/(en|ml)\.json$/.test(request.url()))
      downloads.push(request.url());
  });
  await page.goto("/settings");
  await expect(
    page.getByText(
      "English and Malayalam dictionaries ready for offline reading.",
    ),
  ).toBeVisible();
  await page.getByLabel("Meaning language", { exact: true }).click();
  await expect(
    page.getByLabel("Meaning language options").getByRole("button"),
  ).toHaveCount(2);
  await expect(
    page.locator('input[accept=".json,application/json"]'),
  ).toHaveCount(0);
  await page
    .getByLabel("Meaning language options")
    .getByRole("button", { name: "Malayalam" })
    .click();
  expect(downloads).toHaveLength(2);
  await page.goto("/");
  await openBook(page);
  const passage = page.locator("[data-passage]").first();
  await expect(passage).toBeVisible();
  await expect(page.locator(".offline-saved")).toHaveCount(1);
  await context.setOffline(true);
  await passage.evaluate((element) => {
    const range = document.createRange();
    range.setStart(element.firstChild!, 0);
    range.setEnd(element.firstChild!, 8);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  const popup = page.locator(".word-selection");
  await expect(popup.getByRole("tab", { name: "മലയാളം" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(popup.locator("[role=status]")).toContainText("അഭ്യാസം");
  const popupTop = (await popup.boundingBox())!.y;
  await popup.getByRole("tab", { name: "English", exact: true }).click();
  await expect(popup.locator("[role=status]")).toContainText("arithmetic");
  expect((await popup.boundingBox())!.y).toBe(popupTop);
  await popup.getByRole("tab", { name: "മലയാളം" }).click();
  await expect(popup.locator("[role=status]")).toContainText("അഭ്യാസം");
  expect(downloads).toHaveLength(2);
  await popup.getByRole("button", { name: "Close", exact: true }).click();
  await expect(popup).toHaveCount(0);
});

test("reader suppresses the native selection menu only on book passages", async ({
  page,
}) => {
  await mockLibrary(page);
  await page.goto("/");
  await openBook(page);
  const passage = page.locator("[data-passage]").first();
  await expect(passage).toBeVisible();
  const canceled = await passage.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    return !element.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
  });
  expect(canceled).toBe(true);
  await expect(page.locator(".word-selection")).toBeVisible();
  expect(
    await page
      .locator(".word-selection")
      .evaluate((element) =>
        element.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
        ),
      ),
  ).toBe(true);
});

test("long selections scroll while highlight and close icons stay fixed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.route("**/api/library/books/*/source", (route) =>
    route.fulfill({
      json: {
        ...source,
        sections: [
          {
            ...source.sections[0],
            paragraphs: [
              {
                id: "p1-b0",
                text: "Practice strengthens recall. ".repeat(150),
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto("/");
  await openBook(page);
  const passage = page.locator("[data-passage]").first();
  await expect(passage).toBeVisible();
  await passage.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  const popup = page.locator(".word-selection");
  const highlight = popup.getByRole("button", {
    name: "Highlight",
    exact: true,
  });
  const close = popup.getByRole("button", { name: "Close", exact: true });
  await expect(highlight).toBeVisible();
  await expect(close).toBeVisible();
  const before = await highlight.boundingBox();
  const content = popup.locator(".word-selection-content");
  expect(
    await content.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true);
  await content.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await highlight.boundingBox()).toEqual(before);
  const pageNumber = await page
    .locator("[data-screen-page]")
    .getAttribute("data-screen-page");
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await content.hover();
  await page.mouse.wheel(0, 600);
  await expect(page.locator("[data-screen-page]")).toHaveAttribute(
    "data-screen-page",
    pageNumber!,
  );
  await expect(popup).toBeVisible();
  await expect(close).toBeInViewport();
  await expect(highlight).toBeInViewport();
  await expect(highlight).toHaveText("");
  await expect(close).toHaveText("");
  await close.click();
  await expect(popup).toHaveCount(0);
});

test("dictionary uses Settings preference, falls back, disables missing tabs and closes outside", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.addInitScript(() =>
    localStorage.setItem("aj-library-definition-language", '"Malayalam"'),
  );
  await page.route("**/dictionaries/en.json", (route) =>
    route.fulfill({
      json: {
        practice: "English practice meaning",
        strengthens: "English only meaning",
        recall: "English recall meaning",
      },
    }),
  );
  await page.route("**/dictionaries/ml.json", (route) =>
    route.fulfill({ json: { practice: "അഭ്യാസം", recall: "ഓർമ്മ" } }),
  );
  await page.goto("/");
  await openBook(page);
  const passage = page.locator("[data-passage]").first();
  await expect(passage).toBeVisible();
  const selectWord = async (word: string) => {
    await passage.evaluate((element, word) => {
      const text = element.firstChild!;
      const start = text.textContent!.indexOf(word);
      const range = document.createRange();
      range.setStart(text, start);
      range.setEnd(text, start + word.length);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    }, word);
  };
  const popup = page.locator(".word-selection");
  const english = popup.getByRole("tab", { name: "English", exact: true });
  const malayalam = popup.getByRole("tab", { name: "മലയാളം", exact: true });
  await selectWord("strengthens");
  await expect(malayalam).toBeDisabled();
  await expect(english).toHaveAttribute("aria-selected", "true");
  await expect(popup.getByRole("status")).toHaveText("English only meaning");
  await selectWord("Practice");
  await expect(malayalam).toHaveAttribute("aria-selected", "true");
  await expect(popup.getByRole("status")).toHaveText("അഭ്യാസം");
  await english.click();
  await expect(popup.getByRole("status")).toHaveText(
    "English practice meaning",
  );
  expect(
    await page.evaluate(() =>
      localStorage.getItem("aj-library-definition-language"),
    ),
  ).toBe('"Malayalam"');
  await selectWord("recall");
  await expect(malayalam).toHaveAttribute("aria-selected", "true");
  await expect(popup.getByRole("status")).toHaveText("ഓർമ്മ");
  const location = page.url();
  await page.locator(".reader-viewport").click({ position: { x: 3, y: 3 } });
  await expect(popup).toHaveCount(0);
  expect(page.url()).toBe(location);
});

test("dictionary falls back from English and disables both tabs for unknown words", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLibrary(page);
  await page.route("**/dictionaries/en.json", (route) =>
    route.fulfill({ json: { other: "Another word" } }),
  );
  await page.route("**/dictionaries/ml.json", (route) =>
    route.fulfill({ json: { practice: "അഭ്യാസം" } }),
  );
  await page.goto("/");
  await openBook(page);
  const passage = page.locator("[data-passage]").first();
  await expect(passage).toBeVisible();
  await passage.evaluate((element) => {
    const range = document.createRange();
    range.setStart(element.firstChild!, 0);
    range.setEnd(element.firstChild!, 8);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  const popup = page.locator(".word-selection");
  await expect(
    popup.getByRole("tab", { name: "English", exact: true }),
  ).toBeDisabled();
  await expect(
    popup.getByRole("tab", { name: "മലയാളം", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(popup.getByRole("status")).toHaveText("അഭ്യാസം");
  await passage.evaluate((element) => {
    const range = document.createRange();
    range.setStart(element.firstChild!, 9);
    range.setEnd(element.firstChild!, 20);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  await expect(popup.getByRole("status")).toContainText(
    "No dictionary meaning available",
  );
  await expect(
    popup.getByRole("tab", { name: "English", exact: true }),
  ).toBeDisabled();
  await expect(
    popup.getByRole("tab", { name: "മലയാളം", exact: true }),
  ).toBeDisabled();
  await expect(
    popup.getByRole("button", { name: "Highlight", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(popup).toHaveCount(0);
});

test("selections across paragraphs open the popup and highlight each passage", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const book = await mockLibrary(page);
  await page.route("**/api/library/books/*/source", (route) =>
    route.fulfill({
      json: {
        ...source,
        sections: [
          {
            ...source.sections[0],
            paragraphs: [
              { id: "p1-b0", text: "Start selecting this sentence." },
              { id: "p1-b1", text: "Continue into this next paragraph." },
            ],
          },
        ],
      },
    }),
  );
  await page.goto("/");
  await openBook(page);
  await expect(page.locator("[data-passage]")).toHaveCount(2);
  await expect(page.locator(".offline-saved")).toHaveCount(1);
  await context.setOffline(true);
  await page.locator(".reflow").evaluate((element) => {
    const paragraphs = element.querySelectorAll("[data-passage]");
    const range = document.createRange();
    range.setStart(paragraphs[0].firstChild!, 6);
    range.setEnd(paragraphs[1].firstChild!, 13);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  const popup = page.locator(".word-selection");
  await expect(popup.locator("strong")).toContainText(
    "selecting this sentence.",
  );
  await expect(popup.locator("strong")).toContainText("Continue into");
  await popup.getByRole("button", { name: "Highlight", exact: true }).click();
  await expect(popup).toHaveCount(0);
  await expect(page.locator('[data-passage="p1-b0"] mark')).toHaveText(
    "selecting this sentence.",
  );
  await expect(page.locator('[data-passage="p1-b1"] mark')).toHaveText(
    "Continue into",
  );
  await page.evaluate(
    (id) => window.history.pushState(null, "", `/books/${id}/details`),
    book.id,
  );
  await page.getByRole("link", { name: "Show all highlights" }).click();
  await expect(
    page.getByRole("heading", { name: "Highlights", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".note-card")).toHaveCount(2);
  await page.getByRole("button", { name: "Remove highlight" }).first().click();
  await expect(page.locator(".note-card")).toHaveCount(1);
});
