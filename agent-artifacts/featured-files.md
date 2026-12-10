# Featured files

| File                            | Responsibility                                                                                              |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `components/library-app.tsx`    | Library filters, category dropdown, install/upload header, breadcrumbs and periodic library/processing work |
| `components/book-view.tsx`      | Book actions, contents, native fullscreen lifecycle, reading appearance, progress and annotations           |
| `components/install-app.tsx`    | Icon installation action, install detection, remembered installation and manual instructions                |
| `app/globals.css`               | Shared visual system, no-hyphen text flow, local font faces, reader theme states and responsive layouts     |
| `app/layout.tsx`                | App metadata and global CSS entry point                                                                     |
| `lib/offline.ts`                | Existing cache, local-first mutation and sync infrastructure                                                |
| `tests/browser/library.spec.ts` | Library/offline flows, gestures, typography/font loading, mobile reader and refresh cadence checks          |
| `tests/browser/pwa.spec.ts`     | PWA assets, manual/native installation, persistent hiding and standalone behavior                           |

`components/reader-canvas.tsx`: fixed reading surface, resize/font-aware pagination, side taps and swipes across sections, center double-tap fullscreen toggling, a shared bottom pill with fullscreen idle dismissal and device-local page position.

| File                                           | Responsibility                                                                                 |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `components/dropdown.tsx`                      | Shared menu visuals, choices, optional open callback, outside-click/focus dismissal and Escape |
| `components/app-link.tsx`                      | Real internal links with offline-friendly History navigation                                   |
| `lib/routes.ts`                                | Book view names, canonical book paths and History navigation                                   |
| `app/(library)/layout.tsx`                     | Persistent shell with a Suspense boundary for URL hooks                                        |
| `app/(library)/books/[bookId]/[view]/page.tsx` | Server-backed deep links and canonical view handling                                           |
| `app/(library)/settings/page.tsx`              | Reloadable settings URL                                                                        |

| File                                 | Responsibility                                                                                       |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `public/sw.js`                       | Offline shell cache v4, including bundled reader fonts                                               |
| `public/fonts/`                      | Literata, Libre Baskerville and OpenDyslexic assets with license notices and source attribution      |
| `components/theme-picker.tsx`        | Existing app-wide white, paper, dark and AMOLED theme choices                                        |
| `app/api/library/[...path]/route.ts` | Upload validation and title-based R2 object filenames; stored-key compatibility for existing uploads |
| `tests/integration.test.ts`          | Database-dependent upload naming and duplicate/finalization coverage                                 |

`tests/delete-book.test.ts` covers deletion ownership/origin failures, active processing leases, storage failures and successful cleanup. `tests/offline.test.ts` verifies deletion removes only the intended book's cache and pending mutations and prevents stale-response resurrection.

| File                            | Responsibility                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| `lib/groq.ts`                   | Atomic quota reservations, Groq calls, usage reconciliation and provider retry/reset handling |
| `lib/groq-quota.ts`             | Rolling token/request scheduling and conservative provider headroom accounting                |
| `lib/schema.ts`                 | Typed persisted quota scheduling window                                                       |
| `drizzle/0007_flimsy_leech.sql` | Adds scheduling state while retaining existing quota data                                     |
| `tests/groq.test.ts`            | Token-window, request-limit and provider-header scheduling checks                             |
| `tests/integration.test.ts`     | PostgreSQL reservation races, immediate follow-up calls and durable pause/resume              |
