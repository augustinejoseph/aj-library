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

Validated on 2026-12-04:

- Production build and TypeScript check passed.
- Unit suite: 28 passed, 12 existing environment-dependent tests skipped.
- All 12 browser checks passed across the full suite and targeted reruns. Coverage includes offline deep-link reload, source-linked cards and notes, URL filters and history, dropdown selection/outside-click/Escape, provider/model choices, muted annotations, mobile layout, paginated reading and installation.
- Inspected the generated 390px reader screenshot with the shared text-size dropdown and muted paragraph actions.

Real-device Safari installation, physical touch behavior, PDF pagination and live cloud synchronization were not manually exercised; browser tests use API fixtures.

## Fixed reader refinement

The author/metadata/title heading and visible progress controls have been removed. The breadcrumb displays the title. The three-dot menu after Add a book contains edit, original download, mark-finished, reset-progress, settings and sign-out. Native disclosure keyboard behavior and Escape remain available; selecting an action closes the menu.

The reading canvas uses CSS columns inside a clipped, viewport-sized surface. Its footer reports the rendered page count within the current source section. Wheel/trackpad, touch swipe, arrow/Page keys, space and footer buttons turn pages. Reaching a boundary navigates to the adjacent source section; backward navigation enters its last rendered page. Tap text or use the footer control to toggle immersive mode. Selecting text and using passage tools do not toggle controls.

Within-section page position is remembered on this device. Reset progress clears those positions for the book and returns to the first page. Changing type size or viewport dimensions recalculates pagination. Within-section page indexes do not sync between devices; section progress continues to sync normally.

## Dropdowns and URL routing

Category, text size, provider and model choices now share `SelectDropdown`; the contents and overflow menus share its underlying `Dropdown`. All use the established white/green palette, checked choices, muted chevrons and subtle shadows. Triggers expose button and expanded state. Outside pointer interaction, moving keyboard focus outside, choosing an item, and Escape dismiss menus. Paragraph annotation tools remain muted until hover or keyboard focus.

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
