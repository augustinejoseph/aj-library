# AJ Library

A private AJ Series nonfiction library: original books, layered source-linked cards, notes, independent reading progress, and offline caching.

## Run locally

Use Node 24+ and Python 3.12+. This is an independent repository and database; do not reuse another AJ app's tables or secrets.

```sh
npm ci
cp .env.example .env
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
npm run db:migrate
```

Fill in the server-only `APP_CONFIG` JSON in `.env`: Google OAuth credentials, `ALLOWED_EMAIL`, a dedicated PostgreSQL URL, independent `AUTH_SECRET` and `EXTRACTOR_SECRET` (at least 32 random characters each), OpenRouter key, and private R2 credentials. Never expose this JSON using `NEXT_PUBLIC_*`. `APP_URL` is the canonical web origin. Local `EXTRACTOR_URL=http://127.0.0.1:3005`; on Vercel omit it, so the app calls its colocated Python function.

In separate terminals:

```sh
.venv/bin/python -m extractor.local
npm run dev
```

Open http://localhost:3004. Add `http://localhost:3004/api/auth/callback/google` to Google's OAuth redirect URIs. Only a verified Google email matching `ALLOWED_EMAIL` can sign in. The extractor accepts only timestamped HMAC-signed requests from the application; it has no browser-facing upload flow.

Run `npm run r2:cors` and apply its output to the **private** R2 bucket. This prints configuration; it does not change your Cloudflare account. Direct browser upload/download requires CORS for your exact app origin. Do not enable public bucket access. Signed file URLs expire after 15 minutes. Books upload directly to R2, avoiding Vercel's request-body limit.

## Deploy on Vercel

1. Create a dedicated Neon database and private R2 bucket; configure CORS. Set the same `APP_CONFIG` in Vercel, using the HTTPS `APP_URL`, with `EXTRACTOR_URL` omitted. If Deployment Protection is enabled, set `VERCEL_AUTOMATION_BYPASS_SECRET` for signed internal extraction requests.
2. Import this repository as Next.js, select Node 24, install with `npm ci`, and build with `npm run build`. Root `api/extract.py` is a separate Python function; the Next API uses `/api/library/*` to avoid collisions. Python dependencies are pinned in `requirements.txt` and `pyproject.toml`.
3. Enable Fluid Compute and Vercel Workflow on the project. The extractor requests a 300-second duration; choose a plan that supports it. Workflow steps use bounded 20-page extraction batches and one text chunk per AI call. Verify Python + Next routing and the extractor's memory/duration limits on the actual plan before using large books.
4. Run `npm run db:migrate` against the dedicated deployment database before serving authenticated traffic. Add the production Google callback URL. Never run migrations against another AJ application database.
5. Execute the vertical-slice checklist below. Only then set AJ Library's production URL and `status: available` in the launcher's **deployed** `AJ_APPS_CONFIG`. The launcher `.env.example` contains an unverified entry; editing the example does not update a running registry.

No Vercel project, Neon database, R2 bucket, production OAuth credentials, or remote Git repository is provisioned by this checkout. Deployment remains unverified until configured and tested.

## Install as a PWA

AJ Library includes a standalone manifest, regular and maskable app icons, an Apple touch icon, and a production service worker. Use **Install app** to open your browser’s install prompt or platform instructions. On iPhone/iPad, open Safari’s Share menu and choose **Add to Home Screen**; on Mac Safari, use **File → Add to Dock**. The install button disappears in standalone mode and after installation.

Installation requires HTTPS or localhost on the same device. The service worker runs in production builds (`npm run build` then `npm start`), caches only the public app shell and static assets, and refreshes the offline shell after online launches. Private books, notes, and progress remain in the authenticated IndexedDB flow. Wait for a book’s **Saved offline** status before disconnecting; uploads and AI processing require a connection. Browser storage eviction can remove cached books.

## Formatting

```sh
npm run format
npm run format:check
# Activate the project's Python environment before the Python commands.
source .venv/bin/activate
pip install -r requirements-dev.txt
npm run format:python
npm run format:python:check
```

Prettier formats web code and documentation; Black formats Python. Generated output, lockfiles, and applied migration SQL/snapshots are excluded from formatting. Regenerate committed PWA PNG icons from `public/icon.svg` with `npm run gen:icons`.

## Reading and processing

- PDF is rendered locally with PDF.js; cards highlight extracted paragraph bounds on the original page. EPUB and MOBI use a safe, normalized flowing reader with original extracted images. Publisher HTML/scripts are never injected. Original formatting, equations, and table relationships may need inspection in the original file; PDFs preserve the original layout.
- Supported: unencrypted selectable-text PDF, EPUB, and legacy MOBI. Maximum original size defaults to 100 MiB (`MAX_UPLOAD_BYTES`). Extraction is limited to 5,000 laid-out pages, with MOBI conversion limited to 1,000; expanded EPUB archives to 512 MiB, with a 100 MiB combined extracted-artifact limit. Large illustrations and complex/unsupported Kindle variants can fail with a visible error. No OCR, DRM removal, AZW3/KFX support, or AI visual analysis.
- Import verifies the SHA-256 of the stored original. Identical bytes reuse the owner's existing book. Partially unreadable pages remain in the source checklist. Fully scanned books fail without AI charges.
- Extraction runs in Vercel Workflow, stores chunks and normalized source artifacts in R2, and saves import status in Neon. Retry reuses completed extraction batches. MOBI receives a normalized EPUB derivative; the original remains available.
- AI starts only after a signed, 15-minute estimate is confirmed. Estimates use a character-based token approximation and current published OpenRouter pricing; actual usage, retries, and infrastructure costs can differ. There is no application spending cap. English cards explain source content only. Each request is bounded to 16,000 source characters with a 6,000-output-token ceiling.
- Every AI request gets an attempt record. Provider tokens/cost are saved before output validation, including invalid outputs that may still incur charges. Requests interrupted before provider usage is received remain unavailable, never recorded as zero actual cost. The provider may charge an interrupted/retried request more than once; external API effects cannot be exactly-once across network failures.
- Steps retry durably. Successfully persisted section results are reused. Repeated ideas with identical normalized wording are consolidated within chapters while preserving supporting details and all references; semantic overlap may remain. Every card reference must identify an actual supplied passage. Extraction and AI coverage indicators cannot guarantee semantic completeness.
- Cancel stops subsequent generation steps; the in-flight request can finish and cost money. Cancelled versions remain archived; failed versions can retry unfinished chunks. A completed run is selected explicitly, preserving the old version's notes and progress.
- Offline: opened books, active cards, and original bytes are cached automatically in IndexedDB. Wait for “Saved offline” before disconnecting. Browser eviction and quota limits can remove or prevent cached content. Uploads, generation, new versions, and uncached files require connectivity.
- Synchronization preserves furthest progress and completed cards, resumes the most recently used location, honors explicit resets, merges bookmarks, and retains conflicting notes as separate copies. Receipts make mutation retries idempotent. Explicit sign-out clears private device storage. Shared devices should always sign out; browser storage is not an encrypted vault.

## Verification

```sh
npm test
.venv/bin/python -m unittest discover -s tests -p 'test_*.py'
npm run typecheck
npm run build
npm run test:browser
```

Browser tests start an isolated production server on port 3104 and use locally installed Google Chrome (or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`). They mock external services only in the test browser; the application has no test login bypass. The PostgreSQL integration suite runs when `AJ_LIBRARY_TEST_DB` points to an isolated migrated database at `127.0.0.1:55438`; ordinary `npm test` skips those tests. It inserts a unique test owner and removes only that owner’s test data.

### Deployment vertical slice (requires configured services)

1. Sign in as owner; verify another Google account is rejected and signed-out APIs return 401.
2. Upload one text PDF, one EPUB, and one unencrypted MOBI. Verify direct private R2 uploads, metadata, source navigation, and the downloadable converted EPUB. Upload the same bytes again and confirm reuse. Check protected, malformed, scanned, and oversized files fail clearly.
3. Confirm extraction continues after closing the tab. Interrupt/retry a run and check completed chunks are retained. Inspect Vercel Workflow and Python logs for route, plan, or timeout failures.
4. Compare the displayed tokens/money estimate with persisted actual usage. Confirm every card opens its source; inspect coverage flags for diagrams, tables, or unreadable pages.
5. Generate a second version, fail/cancel it, and verify the active version remains intact. Finish it and explicitly switch versions; notes and progress stay with their original version.
6. Open a book online, wait for offline readiness, disconnect, reload, and read both book and cached cards. Add notes/bookmarks and progress offline; reconnect and check another device. Edit a note on both devices and verify both edits survive. Reset progress and reconnect an older device; old progress must not return.
7. Sign out, disconnect, and verify private library data is unavailable. Inspect R2: no public access. Confirm the launcher entry remains unverified until all deployed checks pass.

PyMuPDF is distributed under AGPL/commercial licensing; review its licensing before redistributing this application beyond personal use. Core technical references: [Vercel Workflow](https://vercel.com/docs/workflow), [Vercel Python functions](https://vercel.com/docs/functions/runtimes/python), [PyMuPDF formats](https://pymupdf.readthedocs.io/en/latest/how-to-open-a-file.html), [OpenRouter API](https://openrouter.ai/docs/api-reference/overview).
