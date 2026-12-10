# Implementation

## UI

`components/library-app.tsx` owns the category disclosure, header actions and breadcrumb back button. `components/book-view.tsx` supplies book actions to the header menu and owns the chapter disclosure, section navigation and typography. `components/reader-canvas.tsx` provides viewport pagination and immersive reading. Responsive rules live in `app/globals.css`.

`InstallApp` renders in the library header, and beneath sign-in on the welcome screen. Its icon has an accessible name. Standalone/iOS standalone detection, the install event and an accepted native prompt hide the control. Successful installation is remembered in localStorage across browser reloads. Manual installation instructions remain available when a browser does not expose the prompt. Clearing browser storage resets that memory; uninstalling does not automatically reset it.

## Sync cadence

| Work                            | Previous                    | Current                           |
| ------------------------------- | --------------------------- | --------------------------------- |
| Library refresh                 | 8 seconds                   | 60 seconds                        |
| Pending processing continuation | 3 seconds after completion  | 15 seconds after completion       |
| AI history refresh              | 5 seconds in every book tab | 30 seconds, only in AI processing |

All three periodic paths skip hidden documents. Initial load, reconnect, manual sync and explicit changes still run immediately. Progress and annotations still save locally before sending changes to the server.

## Validation

Latest follow-up validation on 2026-12-05:

- Production build, TypeScript and formatting checks passed.
- Twelve focused browser checks passed across fullscreen toolbar hiding, plain right-aligned source-page numbers, note creation/editing/cancellation and initial focus at 390px/1280px, offline note saving, note-list actions, common view spacing at phone/tablet/desktop sizes, theme surfaces, tablet fullscreen and pill dismissal.
- Inspected the new mobile note-editor screenshot with source context, preview, focused text field and compact footer.
- Annotation persistence and revision handling remain on the existing mutation path; backend deletion/cache code was unchanged and its unit suites were not rerun.

Physical devices, Safari-specific fullscreen behavior and live storage operations were not exercised. Browser-owned fullscreen exit help remains outside application control.

## Fixed reader refinement

The author/metadata/title heading and visible progress controls have been removed. The breadcrumb displays the title. The three-dot menu after Add a book contains edit, original download, mark-finished, reset-progress, settings and sign-out. Native disclosure keyboard behavior and Escape remain available; selecting an action closes the menu.

The reading canvas uses CSS columns inside a clipped, viewport-sized surface. Its footer reports the rendered page count within the current source section. Wheel/trackpad, touch swipe, arrow/Page keys, space and footer buttons turn pages. Reaching a boundary navigates to the adjacent source section; backward navigation enters its last rendered page. Double tap the center to toggle fullscreen, or use the explicit fullscreen button. The bottom pill fades after three idle seconds in fullscreen and a center tap toggles it; side taps turn pages in both reader modes. Passage tools do not toggle controls, and ordinary text selection is preserved during single taps. A recognized center double tap clears selection before toggling fullscreen.

Within-section page position is remembered on this device. Reset progress clears those positions for the book and returns to the first page. Changing typography, viewport dimensions or loading a selected font recalculates pagination. Within-section page indexes do not sync between devices; section progress continues to sync normally.

## Dropdowns and URL routing

Category, text size, provider and model choices now share `SelectDropdown`; the contents and overflow menus share its underlying `Dropdown`. All use the established theme-aware palette, checked choices, muted chevrons and subtle shadows. The typography card also uses `SelectDropdown` for font and spacing choices, with nested option lists expanding inside the card. Triggers expose button and expanded state. Outside pointer interaction, moving keyboard focus outside, choosing an item, and Escape dismiss menus. Paragraph annotation tools remain muted until hover or keyboard focus.

| Destination             | URL                                             |
| ----------------------- | ----------------------------------------------- |
| Library                 | `/`                                             |
| Filtered/search library | `/?category=Learning&filter=reading&q=Practice` |
| Reader                  | `/books/<uuid>/read`                            |
| Reader source section   | `/books/<uuid>/read?section=13`                 |
| Idea cards              | `/books/<uuid>/cards`                           |
| Notes and bookmarks     | `/books/<uuid>/notes`                           |
| AI processing           | `/books/<uuid>/processing`                      |
| Settings                | `/settings`                                     |

The URL is the source of truth for book selection, tabs and filters. Library query parameters carry through book routes and breadcrumbs. Changing source sections replaces the current history entry to avoid filling Back history with every page turn. Search edits also replace the current entry; view changes and filter selections create entries. Book links retain hrefs and normal modified-click behavior. Unknown/unavailable books show an explicit empty state; malformed book IDs redirect to the library and unknown views redirect to the reader. Direct links remain subject to existing authentication and ownership checks.

## Fullscreen appearance and reading flow

The settings pill exposes text color, background theme, text size and typography through icons. Typography provides Georgia, Palatino, system serif/sans, Literata, Libre Baskerville and OpenDyslexic, plus compact/comfortable/relaxed line spacing and paragraph/letter spacing choices. Text color, size and typography controls are disabled for PDFs. These appearance settings stay in the current book view; only themes use the existing persisted app-wide behavior.

Extracted paragraph text uses normal whitespace, normal word wrapping and no hyphenation. Source text is unchanged; this is a rendering adjustment. Paragraph gaps and annotation controls are more compact, and fullscreen retains readable edge padding. Chapter headings inherit the selected reading font.

The shared pill and popup cards use the same opaque paper surface. Hover, selected and pressed colors mix the current theme ink into paper; all reader icons and option text inherit theme ink. Touch devices avoid sticky hover colors, focus remains visible, and disabled PDF controls remain dimmed. Navigation sizing is scoped to direct pill children. Reduced-motion preferences disable animation and smooth scrolling.

Sections use numbered, wrapped rows grouped by normalized chapter title and a current-location checkmark. A sticky previous/status/next header replaces the numeric input. Opening the disclosure scrolls to the selected section. Typography menus expand inside their scrollable parent popup while the pill retains its fixed height. Desktop/tablet back navigation and the borderless book-view picker share a toolbar row; the chevron remains visible.

Swipe endings suppress compatibility clicks, so a swipe cannot also open controls or turn an extra page. Page turns into the adjacent section run immediately, with progress-save failures still reported through the existing error handler.

## Font assets and storage naming

The three bundled fonts are served locally, with source attribution in `public/fonts/README.txt` and license notices beside the files. Shell cache v4 includes the font assets; font-loading completion triggers reader measurement so pagination follows the actual glyph metrics.

The upload API derives a safe R2 filename from the initial book title and retains the UUID directory for isolation. It stores the complete key in the book record. Existing uploads and duplicate records retain their original keys; no storage migration is performed.

## Home cards, search and section header follow-up

The library uses equal grid-row heights, two-line titles, single-line authors and reserved progress space. Each card keeps its real destination link and separate bookmark/unbookmark and delete icon buttons. Whole-book bookmarks use target `book` in the original-version annotation stream; the notes view opens the book for these entries. Offline availability is an accessible cloud-download icon. Mobile search hides filter, category and sort dropdowns while expanded and takes the full toolbar width.

The sections popup has no outer padding above its sticky header; padding sits inside the header and list. Side-click page navigation works outside fullscreen while preserving text selection and interactive passage controls.

Deletion requires an online connection and a confirmation explaining that notes and progress are removed. Server deletion checks ownership/origin and locks the row before checking the processing lease. Storage deletion precedes cascading database deletion. The client removes its local assets, mutations and page offsets after success and records a tombstone against stale refreshes. These changes do not perform live storage deletions during tests.

## Fullscreen idle controls and screen awake

The pill fades after three idle seconds in fullscreen and can be shown or hidden with a center tap. Open dropdowns and visible keyboard focus prevent dismissal; hiding keeps the same layout height and makes controls inert. Page counts show only `1 of N`, with more icon spacing. Within-section page animation starts directly on input, uses a cancellable 160ms cubic ease-out, and respects reduced motion. Wheel throttling is 220ms. Chapter navigation groups duplicate normalized titles while retaining all source sections and the full section count.

App settings and reader typography expose the same persisted screen-awake preference. Screen Wake Lock is acquired only while fullscreen reading is active, released on exit/unmount/disable and reacquired when the document becomes visible. Requests that resolve after cleanup immediately release their lock. API support/failure messages are shown without blocking reading. The browser fullscreen exit hint is browser UI and its dismissal timing is outside application control.

Card bookmark/delete controls now share the offline status row. The native confirmation prompt is replaced by an in-app dialog with focused Cancel, Escape support, pending-state controls and errors inside the dialog. Global tap highlights are transparent; focus indicators remain neutral and keyboard-visible.

## Book header and annotation layout

Current section text appears to the right of Read book and updates during section navigation. It truncates at narrow widths while retaining the full title in a tooltip. All book views share outer padding, toolbar placement and a 12px gap before content. Notes/bookmarks show a saved-item count and a compact empty state or cards with readable source context. Original passages and matching card-version excerpts replace raw target IDs; open/edit/delete behavior is preserved. A single fullscreen center click toggles the pill in both directions; showing it resets auto-dismiss, while center double clicks continue toggling fullscreen.

## Fullscreen toolbar and note editor follow-up

Top dropdown/section labels remain hidden in fullscreen; the regular-mode toolbar rule is scoped so its display style cannot override immersive hiding. Section rows show plain source-page numbers right-aligned after their title. The note popup has a compact header, readable chapter/card context, optional source preview, labeled focused textarea, length count and Cancel/Save actions. Native modal behavior traps focus and supports Escape; edits, offline saving, revision handling and validation stay on the existing mutation path, with inline save errors.

## Token-aware quota scheduling — 2026-12-09

Removed the fixed 65-second spacing between Groq calls. Each request reserves input estimates plus its maximum output against a database-backed rolling 61-second window. Requests proceed immediately when the token and request budgets permit; otherwise the run receives the earliest usable resume time. Completed calls replace estimates with actual token usage, and interrupted calls retain conservative reservations. Provider remaining-token/request headers constrain capacity even when positive but insufficient for the next request. HTTP 429 uses the provider retry/reset, falling back to 65 seconds only when neither supplies a usable delay.

Run `npm run db:migrate` before deploying this code. `drizzle/0007_flimsy_leech.sql` adds the quota scheduling state with an empty default, preserving existing daily usage, saved cards, and provider pauses. Free-plan request ceilings remain 30/minute and 1,000/day; token budgets still use `GROQ_TOKENS_PER_MINUTE` and `GROQ_TOKENS_PER_DAY`. The shared budget is intentionally conservative across both supported models. Existing UI polling and processing continuation behavior are unchanged.

Validation covers back-to-back calls, rolling token expiry, concurrent reservations, actual/unknown usage, positive but insufficient provider headroom, request caps, short and long retries, and card/summary pause-resume behavior. The migration and integration tests use an isolated temporary PostgreSQL database; no live Groq calls or configured application database changes are part of verification.

Verification result: production build and TypeScript passed; all 84 tests passed with `AJ_LIBRARY_TEST_DB` pointing to the isolated migrated database. No browser suite or live Groq API calls were run for this backend change.
