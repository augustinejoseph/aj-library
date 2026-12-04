# Architecture used

The existing Next.js App Router application remains in place. The root layout supplies metadata and global styles; client components manage the library and reader. The URL tracks the selected book, category, book tab, search and source section; React state manages cached content, pagination and editing dialogs. Lucide supplies existing icons.

`lib/offline.ts` handles IndexedDB storage, original/source/card caching, mutation queues and server reconciliation. UI components call that shared layer and the existing library API. Explicit reading changes keep their immediate synchronization behavior; periodic refreshes are less frequent and skip hidden tabs.

The install component owns browser installation events and its manual-instructions dialog. Moving it from the root layout into the library places it beside upload without introducing cross-component event plumbing.

Disclosure elements implement styled choices, chapter contents and the header action menu. The existing reader continues to render extracted EPUB text and original PDF pages with passage annotations. No schema, extraction pipeline, server API or dependency changes are required.

## Fixed reader canvas

`components/reader-canvas.tsx` owns viewport measurement, CSS-column pagination, page turning and local device page restoration. ResizeObserver recalculates the rendered page count when the canvas changes. The book component continues to own source-section navigation and synchronized progress. Within-section page positions are device-local; source-section progress uses the existing sync model.

Book actions render into the header menu through a React portal, preserving their existing download, edit and mutation handlers. Reader immersive mode expands the book surface to the viewport; tapping text or the footer control restores navigation. The content remains DOM text for selection and annotation.

## Routing and shared dropdowns

`app/(library)/layout.tsx` keeps the client library shell mounted across library, settings, and book routes. The route pages provide server support for deep links and reloads. Book tabs use `/books/<uuid>/<read|cards|notes|processing>`; `/books/<uuid>` redirects to the reader. `/settings` opens the settings dialog. Query parameters preserve library category, status filter, search text, and source section.

The client reads pathname/search through Next's navigation hooks. Internal navigation uses the native History API, which the installed Next version integrates with these hooks. This keeps transitions usable without network requests, including offline. `AppLink` keeps a real href and normal modified-click/new-tab behavior. The service worker's existing navigation fallback serves the offline shell for direct book URLs.

`components/dropdown.tsx` provides the shared disclosure and choice list used for category, provider, model, text size, contents, and header actions. It dismisses on outside pointer interaction, focus leaving the menu, or Escape. Selection lists retain ordinary buttons and native disclosure keyboard semantics.
