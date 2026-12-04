# Featured files

| File                            | Responsibility                                                                                              |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `components/library-app.tsx`    | Library filters, category dropdown, install/upload header, breadcrumbs and periodic library/processing work |
| `components/book-view.tsx`      | Book actions, contents menu, reader controls, progress, annotations and AI history polling                  |
| `components/install-app.tsx`    | Icon installation action, install detection, remembered installation and manual instructions                |
| `app/globals.css`               | Shared visual system and compact phone layouts                                                              |
| `app/layout.tsx`                | App metadata and global CSS entry point                                                                     |
| `lib/offline.ts`                | Existing cache, local-first mutation and sync infrastructure                                                |
| `tests/browser/library.spec.ts` | Library, offline flows, mobile reader and refresh cadence regression checks                                 |
| `tests/browser/pwa.spec.ts`     | PWA assets, manual/native installation, persistent hiding and standalone behavior                           |

`components/reader-canvas.tsx`: fixed reading surface, measured pages, wheel/swipe/keyboard navigation, device-local page position and tap-to-toggle controls.
