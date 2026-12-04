# Implementation

## UI

`components/library-app.tsx` owns the category disclosure, header actions and breadcrumb back button. `components/book-view.tsx` owns the compact title actions, chapter disclosure, section navigation, typography and progress controls. Responsive rules live in `app/globals.css`.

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
