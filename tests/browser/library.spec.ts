import { test, expect } from "@playwright/test";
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
async function mockLibrary(
  page: import("@playwright/test").Page,
  processing = false,
) {
  const origin = test.info().project.use.baseURL!;
  const book = {
    id,
    owner: "reader",
    hash: "a".repeat(64),
    title: "The Practice of Learning",
    author: "A. Reader",
    format: "epub",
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
    r.fulfill({ json: { user: { email: "reader@example.com" } } }),
  );
  await page.route("**/api/library/**", async (r) => {
    const p = new URL(r.request().url()).pathname;
    let data: unknown = [];
    if (p.endsWith("/books")) data = [book];
    else if (p.endsWith("/process")) {
      book.processing = false;
      data = { busy: false };
    } else if (p.endsWith("/source")) data = { url: `${origin}/test-source` };
    else if (p.endsWith("/file")) data = { url: `${origin}/test-original` };
    else if (p.endsWith("/cards")) data = { url: `${origin}/test-cards` };
    else if (p.endsWith("/settings")) data = { model: "test-model" };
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
}
test("library, source-linked cards, offline reload, and offline notes", async ({
  page,
  context,
}) => {
  await mockLibrary(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Your library", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /The Practice of Learning/ }).click();
  await expect(page.getByText("Saved offline", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Idea cards", exact: true }).click();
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
  await expect(
    page.getByRole("heading", { name: "Your library", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /The Practice of Learning/ }).click();
  await expect(
    page.getByText(
      "Practice strengthens recall. Take breaks to make learning sustainable.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Note text" })
    .fill("Remember this offline.");
  await page.getByRole("button", { name: "Save note", exact: true }).click();
  await page
    .getByRole("button", { name: "Notes & bookmarks", exact: true })
    .click();
  await expect(page.getByText("Remember this offline.")).toBeVisible();
  await page.screenshot({ path: "/tmp/aj-library-reader.png", fullPage: true });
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
  await expect(
    page.getByRole("heading", { name: "Your library", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(
    page
      .getByRole("button", { name: "Sign out and clear offline data" })
      .last(),
  ).toBeVisible();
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
  await expect(
    page.getByRole("heading", { name: "Your library", exact: true }),
  ).toBeVisible();
});
