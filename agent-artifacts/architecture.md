# Architecture used

The existing Next.js App Router application remains in place. The root layout supplies metadata and global styles; client components manage the library and reader. React state tracks the selected book, category, reader location and dialogs. Lucide supplies existing icons.

`lib/offline.ts` handles IndexedDB storage, original/source/card caching, mutation queues and server reconciliation. UI components call that shared layer and the existing library API. Explicit reading changes keep their immediate synchronization behavior; periodic refreshes are less frequent and skip hidden tabs.

The install component owns browser installation events and its manual-instructions dialog. Moving it from the root layout into the library places it beside upload without introducing cross-component event plumbing.

Disclosure elements implement category choices, chapter contents and mobile progress actions. The existing reader continues to render extracted EPUB text and original PDF pages with passage annotations. No schema, extraction pipeline, server API or dependency changes are required.
