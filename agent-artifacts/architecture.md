# Architecture used

The existing Next.js App Router application remains in place. The root layout supplies metadata and global styles; client components manage the library and reader. The URL tracks the selected book, category, book tab, search and source section; React state manages cached content, pagination and editing dialogs. Lucide supplies existing icons.

`lib/offline.ts` handles IndexedDB storage, original/source/card caching, mutation queues and server reconciliation. UI components call that shared layer and the existing library API. Explicit reading changes keep their immediate synchronization behavior; periodic refreshes are less frequent and skip hidden tabs.

The install component owns browser installation events and its manual-instructions dialog. Moving it from the root layout into the library places it beside upload without introducing cross-component event plumbing.

Disclosure elements implement styled choices, chapter contents and the header action menu. The existing reader continues to render extracted EPUB text and original PDF pages with passage annotations. The reader refinements require no schema, extraction pipeline or dependency changes. New-upload object naming is handled in the existing library API.

## Fixed reader canvas

`components/reader-canvas.tsx` owns viewport measurement, CSS-column pagination, page turning and local device page restoration. ResizeObserver recalculates the rendered page count when the canvas changes; font-loading completion also triggers measurement. The book component continues to own source-section navigation and synchronized progress. Within-section page positions are device-local; source-section progress uses the existing sync model.

Book actions render into the header menu through a React portal, preserving their existing download, edit and mutation handlers. Reader immersive mode expands the book surface to the viewport. A center double tap toggles fullscreen, while a single center tap in fullscreen toggles the settings pill, resetting its idle timer when shown. Side taps, swipes, wheel gestures and keyboard controls share page turning. Section changes update the reader immediately while progress saves, so synchronization does not block continued navigation. The content remains DOM text for selection and annotation.

## Routing and shared dropdowns

`app/(library)/layout.tsx` keeps the client library shell mounted across library, settings, and book routes. The route pages provide server support for deep links and reloads. Book tabs use `/books/<uuid>/<read|cards|notes|processing>`; `/books/<uuid>` redirects to the reader. `/settings` opens the settings dialog. Query parameters preserve library category, status filter, search text, and source section.

The client reads pathname/search through Next's navigation hooks. Internal navigation uses the native History API, which the installed Next version integrates with these hooks. This keeps transitions usable without network requests, including offline. `AppLink` keeps a real href and normal modified-click/new-tab behavior. The service worker's existing navigation fallback serves the offline shell for direct book URLs.

`components/dropdown.tsx` provides the shared disclosure and choice list used for category, provider, model, text size, contents, and header actions. It dismisses on outside pointer interaction, focus leaving the menu, or Escape. Selection lists retain ordinary buttons and native disclosure keyboard semantics.

## Fullscreen, typography and offline fonts

`BookView` owns reading appearance and native fullscreen requests. It listens for fullscreen exit to restore controls, and releases fullscreen when leaving the book or tab. `ReaderCanvas` owns tap zones, swipe handling and smooth page turns. Its bottom pill auto-hides after three idle seconds in fullscreen and remains visible in regular mode, with sections first, followed by page navigation, appearance settings and fullscreen. Dropdowns float above the fixed-height pill; nested typography menus expand inside the scrollable typography card without changing pill height. Reduced-motion preferences disable animated scrolling and entrance animations. Native fullscreen requests ask to hide navigation UI; unsupported or rejected requests retain the CSS immersive view. Device-bar behavior remains browser-dependent.

Font, text color, size and spacing choices live in book-view React state. Appearance changes affect DOM text and pagination; they are not synchronized reading preferences or persisted across reloads. Theme changes reuse the existing app-wide theme picker behavior. PDF pages retain fixed typography.

Font files and their SIL Open Font License notices live under `public/fonts/`. CSS defines local font faces for Literata, Libre Baskerville and OpenDyslexic. `public/sw.js` precaches all three font files with the shell in `aj-library-shell-v4`, making font selection available after an offline reload. Font downloads do not depend on a third-party service at runtime.

## R2 object names

New uploads use `books/<uuid>/<sanitized title>.<format>` instead of `original.<format>`. The initial title comes from the uploaded filename without its extension. Slashes and control characters are replaced, whitespace is trimmed, and an empty storage filename falls back to `Book`. Reads, duplicate uploads and processing continue to use the database's stored object key. Existing objects are not renamed, and later metadata edits do not rename the object.

Reader surfaces use scoped ink/paper mixes for hover, selected and pressed states across all four themes. Page-navigation sizing only targets direct pill buttons, so popup rows retain full width and readable heights. The sections disclosure groups repeated chapter titles into one numbered entry per chapter, marks the current location and scrolls to it through the shared Dropdown onOpen callback. Desktop/tablet back navigation is rendered inside the same toolbar as the borderless book-view picker.

Home card actions are sibling buttons to the book link. Book-level bookmarks reuse the existing original-version annotation mutations with target `book`, preserving local-first queues and sync. `DELETE /api/library/books/:id` applies the existing authentication, same-origin and ownership checks, locks the book row, rejects an active processing lease, removes cover/converted/original files, then deletes the book and cascading content. Only a successful response clears local book/assets/queue/page-position data; a metadata tombstone prevents stale refreshes from restoring that book on this device. Storage failure leaves the database record available for retry.

`LibraryApp` persists `aj-library-keep-awake` and passes the preference into `BookView`. `BookView` requests Screen Wake Lock only while reading fullscreen, reacquires on visibility return and releases on exit/unmount/preference changes; a pending request is released if its owner unmounts. Unsupported or denied requests leave normal reading available. Browser-owned fullscreen exit hints cannot be dismissed or timed by application code.

`ReaderCanvas` starts a cancellable 160ms ease-out scroll directly from page input and keeps position/restoration updates separate. Rapid input starts from the current scroll offset. The pill remains in layout while inert/hidden to avoid reflow and repagination, toggles on center tap, and pauses its three-second idle timer while menus or keyboard focus are active.

The reader toolbar shows the current chapter title immediately after the book-view picker, truncating visually with the full title available on hover. All book views share the same outer toolbar position and a 12px content gap. Notes/bookmarks resolve original-source context and current-version card excerpts for readable previews, while retaining existing mutation and navigation handlers.

The shared toolbar layout rule applies only outside `.reader-immersive`, so it cannot override fullscreen hiding. Chapter rows use the source section's `page` field at the right, with the source ordinal as a fallback. The note editor uses a native modal dialog to trap focus, restores focus on close and handles Escape through the existing note state. Save failures are visible inside the editor while retaining the existing mutation error handler.

## Token-aware Groq scheduling

`lib/groq.ts` locks the shared `ai_quota` row before reserving estimated input plus maximum completion tokens. `lib/groq-quota.ts` calculates when recent reservations leave enough room, enforces the free-plan 30-request/minute and 1,000-request/day ceilings, and accounts for provider token/request headroom until its reset. This replaces the unconditional 65-second delay. Cards and summaries share the same conservative ledger across books, models and server instances.

The new JSONB `window` column stores bounded rolling reservations, the daily request count and provider budgets. Actual usage reconciles local tokens and unused provider token reservations; unknown usage keeps its reservation. Other in-flight reservations remain deducted when processing headers. The existing `nextAt` field now records provider retry/exhaustion pauses rather than pacing every successful call. Daily tokens still use the existing 24-hour window. No new service or dependency is required.
