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

Latest reader validation on 2026-12-05:

- Production build, TypeScript and formatting checks passed.
- All 13 focused browser checks passed, covering pagination, touch gestures and section boundaries, typography/font loading, theme persistence, tablet fullscreen, dropdown dismissal, offline PDF rendering and fixed pill height/order.
- Theme matrix checks exercise White, Paper, Dark and AMOLED in regular and fullscreen modes at 390px, 834px and 1280px. They compare pill/popup surfaces, selected option/section/expanded-trigger colors, selected text color and borderless resting icons.
- A 61-section fixture verifies full list access, navigation to the last section, automatic visibility of the current row, and absence of section inputs. Desktop/tablet checks verify the back link and borderless book-view picker share a row while retaining the chevron.
- Font-menu checks verify options stay within the scrollable typography popup while pill height remains fixed. Inspected mobile screenshots of the revised dark-theme sections list and expanded font menu.

Physical devices, Safari-specific fullscreen behavior and live R2 operations were not exercised; browser checks use API fixtures. Unrelated unit and database suites were not rerun for these reader UI changes.

## Fixed reader refinement

The author/metadata/title heading and visible progress controls have been removed. The breadcrumb displays the title. The three-dot menu after Add a book contains edit, original download, mark-finished, reset-progress, settings and sign-out. Native disclosure keyboard behavior and Escape remain available; selecting an action closes the menu.

The reading canvas uses CSS columns inside a clipped, viewport-sized surface. Its footer reports the rendered page count within the current source section. Wheel/trackpad, touch swipe, arrow/Page keys, space and footer buttons turn pages. Reaching a boundary navigates to the adjacent source section; backward navigation enters its last rendered page. Double tap the center to toggle fullscreen, or use the explicit fullscreen button. The bottom pill stays visible in both modes; side taps turn pages in fullscreen. Passage tools do not toggle controls, and ordinary text selection is preserved during single taps. A recognized center double tap clears selection before toggling fullscreen.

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

Sections use numbered, wrapped rows for every source section and a current-location checkmark. A sticky previous/status/next header replaces the numeric input. Opening the disclosure scrolls to the selected section. Typography menus expand inside their scrollable parent popup while the pill retains its fixed height. Desktop/tablet back navigation and the borderless book-view picker share a toolbar row; the chevron remains visible.

Swipe endings suppress compatibility clicks, so a swipe cannot also open controls or turn an extra page. Page turns into the adjacent section run immediately, with progress-save failures still reported through the existing error handler.

## Font assets and storage naming

The three bundled fonts are served locally, with source attribution in `public/fonts/README.txt` and license notices beside the files. Shell cache v4 includes the font assets; font-loading completion triggers reader measurement so pagination follows the actual glyph metrics.

The upload API derives a safe R2 filename from the initial book title and retains the UUID directory for isolation. It stores the complete key in the book record. Existing uploads and duplicate records retain their original keys; no storage migration is performed.
