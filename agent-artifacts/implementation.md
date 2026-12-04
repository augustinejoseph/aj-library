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

Browser coverage includes mobile category selection, collapsed contents, icon actions, text-size access, breadcrumb return, horizontal overflow, a minute-long idle sync interval, and install-state persistence. Existing browser coverage exercises offline reading, notes and processing continuation. Validation on 2026-12-04:

- `npm run typecheck` and `npm run build` passed.
- `npm test`: 28 passed, 12 skipped (existing environment-dependent integration coverage).
- Browser suite: eight checks passed initially; the idle-sync check needed to wait for the initial book load before measuring. That corrected check passed on its targeted rerun, covering all nine browser checks.
- Inspected the generated 390px library and reader screenshots for layout and reading space.

Real-device Safari installation and actual cloud synchronization were not exercised; browser tests use API fixtures.

## Fixed reader refinement

The author/metadata/title heading and visible progress controls have been removed. The breadcrumb displays the title. The three-dot menu after Add a book contains edit, original download, mark-finished, reset-progress, settings and sign-out. Native disclosure keyboard behavior and Escape remain available; selecting an action closes the menu.

The reading canvas uses CSS columns inside a clipped, viewport-sized surface. Its footer reports the rendered page count within the current source section. Wheel/trackpad, touch swipe, arrow/Page keys, space and footer buttons turn pages. Reaching a boundary navigates to the adjacent source section; backward navigation enters its last rendered page. Tap text or use the footer control to toggle immersive mode. Selecting text and using passage tools do not toggle controls.

Within-section page position is remembered on this device. Reset progress clears those positions for the book and returns to the first page. Changing type size or viewport dimensions recalculates pagination. Within-section page indexes do not sync between devices; section progress continues to sync normally.

Refinement validation: production build and TypeScript compilation passed. All ten browser checks passed; the expanded reader check also passed after adding swipe, backward section entry, and reset-position assertions. Inspected the 390px fixed-reader screenshot. The reader shell accounts for notices when allocating remaining viewport height. Real-device touch behavior and PDF pagination have not been manually inspected.
