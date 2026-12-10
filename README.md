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

Use the same configuration format as AJ Health: one multiline `APP_CONFIG` JSON object in `.env` (or `.env.local`, which takes precedence when present). Fill in `DATABASE_URL`, `AUTH_SECRET` (at least 32 random characters), `ALLOWED_EMAIL`, Google OAuth credentials, `GROQ_API_KEY`, and Library’s R2 settings. `AUTH_URL` and `NEXT_PUBLIC_APP_URL` are the product origin (`http://localhost:3004` locally). `AI_ENABLED=false` disables new AI generation. Explicit environment variables override values inside `APP_CONFIG`. Do not expose the entire JSON as a `NEXT_PUBLIC_*` variable.

Run one app command:

```sh
npm run dev
```

Open http://localhost:3004. Add `http://localhost:3004/api/auth/callback/google` to Google’s OAuth redirect URIs. Only a verified email matching `ALLOWED_EMAIL` can sign in. Next.js handles the UI and API on this origin. In development, `/api/extract` starts the local Python parser on demand through an internal route; no second listener, port, or background process is required. The deployed `/api/extract` is a Python function in the **same Vercel project and product origin**. Extraction requests are signed with a domain-separated HMAC using `AUTH_SECRET`; there is no extractor URL or separate extractor secret.

Run `npm run r2:cors` and apply its output to the **private** R2 bucket. This prints configuration; it does not change your Cloudflare account. Direct browser upload/download requires CORS for your exact app origin. Do not enable public bucket access. Signed file URLs expire after 15 minutes. Books upload directly to R2, avoiding Vercel's request-body limit.

Uploads require nonempty `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET` in `APP_CONFIG` or the server environment. The example leaves credentials blank; replace them with your R2 account ID and bucket credentials, then restart the dev server or redeploy. A URL containing `aj-library..r2.cloudflarestorage.com` means the account ID is empty. Explicit empty environment variables also override values in `APP_CONFIG`; remove or populate those overrides.

## Deploy on Vercel

1. Create a dedicated Neon database and private R2 bucket; configure CORS. Paste the JSON object from `APP_CONFIG` into the Vercel variable of that name (without the dotenv assignment/outer quotes). Set `AUTH_URL` and `NEXT_PUBLIC_APP_URL` to the deployed HTTPS product origin. If Deployment Protection is enabled, set `VERCEL_AUTOMATION_BYPASS_SECRET` for internal calls to the same deployment.
2. Import this repository as Next.js, select Node 24, install with `npm ci`, and build with `npm run build`. Root `api/extract.py` is a colocated Python function; Next API routes use `/api/library/*`. Python dependencies are pinned in `requirements.txt` and `pyproject.toml`. The development-only `/api/local-extract` route returns 404 in production.
3. Enable Fluid Compute and choose a plan supporting 300-second functions for both the Next processing API and Python extraction. Background imports use QStash delivery to a Next worker route and a QStash recovery schedule, with a daily Vercel cron as fallback. Verify mixed Next/Python routing on the actual deployment before using large books.
4. Run `npm run db:migrate` against the dedicated Library database before serving traffic. The processing migration adds request leases and removes obsolete Workflow identifiers; it preserves books, cards, notes, progress, and usage history. Add the production Google callback URL.
5. Execute the deployment checklist below. Only then mark AJ Library `available` in the launcher’s deployed `AJ_APPS_CONFIG`.

No Vercel project, Neon database, R2 bucket, production OAuth credentials, or remote Git repository is provisioned by this checkout. Deployment remains unverified until configured and tested.

## Storage and migration

Neon/Postgres is the source of truth for extracted content, AI results and versions, usage, notes, bookmarks, and progress. `source_sections`, `source_paragraphs`, `extraction_batches`, `results`, and `result_cards` use typed columns and PostgreSQL arrays rather than JSON documents. Paragraph text and card titles/ideas have GIN full-text indexes using the language-neutral `simple` configuration. Embedded extracted images live in the paragraph's `image` text column. Small existing metadata, pricing/estimates, and reading-state documents remain JSONB.

R2 holds only original book files, converted EPUB books, and cover images. Authenticated source/cards APIs stream database content directly; offline IndexedDB caching still works.

For an existing installation, stop processing and take a database backup, then:

```sh
npm run db:migrate
.venv/bin/pip install -r requirements.txt
npm run db:migrate-content
# After successful verification, remove the migrated JSON artifacts from R2:
npm run db:migrate-content -- --delete-migrated
```

Use Node 24+ for the content migration. It reads legacy R2 sources/ranges, saves normalized database rows transactionally, checks paragraphs and completed card versions against stored content, and can be rerun. Cleanup removes only verified legacy JSON keys; book and cover files are retained. Resolve any verification failure before resuming the app. Deploy the updated Node and Python code together after migration. No migration or cleanup runs automatically during application startup.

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
- Extraction runs in normal authenticated app requests, stores sections, paragraphs, extracted images, batch checkpoints, and status in Neon. Retry reuses completed extraction batches. MOBI receives a normalized EPUB derivative; the original remains available.
- AI starts only after a signed, 15-minute estimate is confirmed. Groq free-plan estimates include approximate card and summary tokens at zero API cost; they do not apply to paid accounts. Infrastructure charges are separate. English cards explain source content only. Card requests combine small passages within a chapter, with a 6,500-byte input budget (system prompt and serialized source) and a 3,000-output-token ceiling. Strict JSON schema and local paragraph-ID validation protect source links.
- Every AI request gets an attempt record. Provider tokens/cost are saved before output validation, including invalid outputs that may still incur charges. Requests interrupted before provider usage is received remain unavailable, never recorded as zero actual cost. The provider may charge an interrupted/retried request more than once; external API effects cannot be exactly-once across network failures.
- Imports download and open the original once per Python invocation, then extract multiple 20-page checkpoints using the same document and database connection. Each checkpoint bulk-copies sections and paragraphs in one atomic transaction. The worker stops before its deadline and resumes from committed progress. A lease prevents concurrent writes; expired or cancelled workers cannot commit content. MOBI conversion uses persisted sections instead of extracting the original again.
- With background imports configured (see below), upload finalization records a queued book and publishes a QStash job. The worker runs independently of the browser and publishes continuations. QStash flow control limits background imports to one active job per product origin. A QStash recovery schedule republishes queued/extracting/converting books without live leases, including jobs whose initial publication failed. Duplicate deliveries reuse saved checkpoints. Transient failures retry; invalid files require explicit retry. Closing the tab **after the upload completes** does not stop imports. Closing during transfer can interrupt the upload. AI generation still advances through open-app requests and starts only when explicitly selected.
- Without queue configuration (including local development), the open app advances imports through `/api/library/books/:id/process`; closing it pauses future requests. Interrupted leases expire after 330 seconds. The upload flow starts processing immediately and saves the selected original in IndexedDB when storage allows, avoiding a download back to the uploading device. PDF reading becomes available after inspection while extraction continues; EPUB/MOBI readers wait for normalized content. Search, passage tools, and AI require complete extraction. Existing annotations and paragraph IDs are preserved.
- Source paragraphs and AI cards remain relational rows with full-text search indexes. R2 stores original books, converted EPUB books, and covers. Extracted images remain in paragraph rows. Successfully persisted AI results are reused; identical normalized ideas are consolidated within chapters. Coverage indicators cannot guarantee semantic completeness.

- Cancel stops subsequent generation steps; the in-flight request can finish and cost money. Cancelled versions remain archived; failed versions can retry unfinished chunks. A completed run is selected explicitly, preserving the old version's notes and progress.
- Offline: opened books, active cards, and original bytes are cached automatically in IndexedDB. Wait for “Saved offline” before disconnecting. Browser eviction and quota limits can remove or prevent cached content. Uploads, generation, new versions, and uncached files require connectivity.
- Synchronization preserves furthest progress and completed cards, resumes the most recently used location, honors explicit resets, merges bookmarks, and retains conflicting notes as separate copies. Receipts make mutation retries idempotent. Explicit sign-out clears private device storage. Shared devices should always sign out; browser storage is not an encrypted vault.

### Groq free-plan setup

1. Run `npm run db:migrate` before starting the updated app. The migrations add the shared quota ledger, token scheduling window, summary checkpoints, and run resume times; existing cards and reading state are preserved.
2. In your existing `.env` / `.env.local` `APP_CONFIG`, add `"GROQ_API_KEY": "your-key"`, `"GROQ_MODEL": "openai/gpt-oss-120b"`, `"GROQ_TOKENS_PER_MINUTE": "8000"`, and `"GROQ_TOKENS_PER_DAY": "200000"`. Leave `AI_ENABLED` as `"true"`. Add the same values in Vercel and restart/redeploy. Never expose the key through `NEXT_PUBLIC_*`. OpenRouter credentials are no longer used.
3. Check your exact model limits at https://console.groq.com/settings/limits and lower the configured budgets if necessary. The defaults are starting budgets, not a guarantee of your account's quota. The app supports GPT-OSS 120B and 20B with low reasoning effort and strict JSON output; it never falls back to another provider.
4. Import a small book, open AI processing, review the estimate, and confirm generation. Requests reserve estimated input plus maximum output tokens atomically across all books and server instances sharing this database. There is no fixed cooldown: another request can start immediately when the rolling minute budget has room. Reservations expire after 61 seconds (including a one-second boundary margin) and reconcile to actual usage. Groq’s remaining-token/request and reset headers can further restrict available capacity; 429 responses honor `Retry-After`, with a 65-second fallback only when no usable retry/reset is supplied. Free-plan request ceilings of 30/minute and 1,000/day also apply. A database-backed rolling 24-hour token budget prevents repeated daily-limit failures; received usage reconciles reservations, while interrupted requests retain their conservative reservation. Other apps using the same Groq organization can still exhaust shared quota.
5. Keep the app open to advance AI work. A quota pause shows a resume time and automatically retries after that time while the app is open. Completed card chunks and summary checkpoints are reused. Chapter summaries reduce saved cards in bounded batches; the book summary reduces chapter summaries. They appear with the selected cards and use the existing offline cache. Summary tokens and failed-output usage are included in history. During summaries the card progress can already show 100%.

Existing completed OpenRouter versions remain readable. Cancel unfinished OpenRouter generations and start a new Groq version; they cannot safely resume with a different provider and chunking policy. New versions require explicit selection as before. API costs are recorded as zero only when Groq reports token usage for this free-plan setup; missing usage stays unknown. This configuration does not enforce the billing plan on your Groq account.

### Token usage

Book details show recorded input, output, total tokens, and attempt counts across all versions. Expand **Usage by section** for card passages, chapter summaries, and book summaries; retries for the same task are combined. When a request contains multiple source sections, its tokens are counted once for that shared passage. Settings show totals across books currently in the library, including failed/cancelled versions and retries. Deleting a book removes its usage history from these totals.

Run `npm run db:migrate` to add persistent task labels and source-section IDs to attempts. Existing provider token counts are preserved. The migration recovers card-passage labels from saved results where possible; older summary attempts use a numbered fallback because their exact reduction task was not saved. Missing provider usage stays unavailable rather than being treated as a measured zero. Reading usage does not call Groq.

### Background import setup

1. Create an Upstash QStash account and set `QSTASH_TOKEN`, its regional `QSTASH_URL` (default `https://qstash.upstash.io`), and `IMPORT_WORKER_SECRET` (a random value of at least 32 characters). These can live in `APP_CONFIG`.
2. Set **`CRON_SECRET` as a separate Vercel environment variable**, also at least 32 random characters. Vercel must read it directly to authenticate scheduled requests; putting it only in `APP_CONFIG` is insufficient. The application enables background imports only when all queue/worker/recovery credentials are set.
3. Set `AUTH_URL` to the public production origin. If deployment protection is enabled, set `VERCEL_AUTOMATION_BYPASS_SECRET` so QStash and internal extraction calls can reach the routes. Ensure the QStash plan supports a 290-second delivery timeout and the Vercel plan supports 300-second functions. Upload finalization automatically creates or updates one QStash schedule per app origin to call `/api/imports/recover` every minute. Its stable schedule ID prevents duplicate schedules. `vercel.json` uses only a daily recovery fallback (`0 0 * * *`), which is compatible with Hobby accounts.
4. Deploy, upload a book, wait for upload confirmation, then close the tab. Check QStash delivery history and Vercel logs, reopen the library, and verify completion. No database migration is needed: the book status row is the durable job intent. A failed publication leaves it queued for scheduled recovery. `/api/imports/worker` requires the worker bearer secret; `/api/imports/recover` requires the cron bearer secret.

Each Python invocation logs a `book_import` JSON event with connection/download/open/inspection/extraction/write durations, downloaded bytes, checkpoint count, total duration, and process peak resident memory. Logs contain the book ID and timings, never text, signed URLs, or credentials. Use cold and warm runs separately when comparing production imports.

To compare repeated-download extraction with document reuse on the isolated test database, run `AJ_LIBRARY_TEST_DB=... .venv/bin/python -m scripts.benchmark_import`. It generates small, 400-page, illustrated PDF, and EPUB fixtures, reports elapsed time and transferred bytes, checks identical extracted paragraphs, and removes its test data. Optional positional paths benchmark your own PDF/EPUB/MOBI fixtures. Storage is mocked in memory and both modes use the current bulk writer, so this measures document/connection reuse rather than total production speedup.

## Verification

```sh
npm test
.venv/bin/python -m unittest discover -s tests -p 'test_*.py'
npm run typecheck
npm run build
npm run test:browser
npm run test:local-extraction
```

Browser tests start an isolated production server on port 3104 and use locally installed Google Chrome (or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`). They mock external services only in the test browser; the application has no test login bypass. The PostgreSQL integration suite, Python database tests, and `test:local-extraction` run when `AJ_LIBRARY_TEST_DB` points to an isolated migrated database at `127.0.0.1:55438`; ordinary `npm test` skips those tests. It inserts a unique test owner and removes only that owner’s test data.

### Deployment vertical slice (requires configured services)

1. Sign in as owner; verify another Google account is rejected and signed-out APIs return 401.
2. Upload one text PDF, one EPUB, and one unencrypted MOBI. Verify direct private R2 uploads, metadata, source navigation, and the downloadable converted EPUB. Upload the same bytes again and confirm reuse. Check protected, malformed, scanned, and oversized files fail clearly.
3. Close and reopen the tab during processing; confirm completed chunks are retained and subsequent requests resume from saved progress. Test concurrent tabs and an expired request lease. Inspect Next and Python function logs for route, plan, or timeout failures.
4. Compare the displayed tokens/money estimate with persisted actual usage. Confirm every card opens its source; inspect coverage flags for diagrams, tables, or unreadable pages.
5. Generate a second version, fail/cancel it, and verify the active version remains intact. Finish it and explicitly switch versions; notes and progress stay with their original version.
6. Open a book online, wait for offline readiness, disconnect, reload, and read both book and cached cards. Add notes/bookmarks and progress offline; reconnect and check another device. Edit a note on both devices and verify both edits survive. Reset progress and reconnect an older device; old progress must not return.
7. Sign out, disconnect, and verify private library data is unavailable. Inspect R2: no public access. Confirm the launcher entry remains unverified until all deployed checks pass.

PyMuPDF is distributed under AGPL/commercial licensing; review its licensing before redistributing this application beyond personal use. Core technical references: [Vercel Python functions](https://vercel.com/docs/functions/runtimes/python), [PyMuPDF formats](https://pymupdf.readthedocs.io/en/latest/how-to-open-a-file.html), [Groq API](https://console.groq.com/docs/openai).
