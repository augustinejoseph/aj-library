# Design direction

AJ Library keeps its quiet green palette, theme-aware surfaces and comfortable reading type. Controls should support reading without pushing the text down the screen.

- Library: a styled category disclosure replaces the platform select. Choices show the active category and collapse after selection; Escape closes the menu.
- Header: the install icon sits immediately left of Add a book. Library navigation lives in the breadcrumb row.
- Book: the title lives in breadcrumbs; actions share the header overflow menu.
- Reader: contents collapse behind the current chapter name. Section navigation and text size share a compact row. Progress actions live in the header overflow menu.
- Passage actions use icons on mobile with accessible names and titles. Text keeps a comfortable line height and uses more of the available width.

Native disclosure elements preserve keyboard activation and expanded state without a new UI dependency. The category menu is a list of ordinary buttons, not an ARIA listbox requiring custom arrow-key behavior.

## Reader refinement

The book title now lives only in the breadcrumb; the author and metadata heading are removed from the book view. A three-dot menu immediately after Add a book owns edit, download, settings, sign-out, mark-finished and reset actions. Progress no longer occupies the reader surface.

The reader uses the remaining viewport as a fixed page. Contents, section and type-size controls are compact and aligned. A center double tap enters or exits fullscreen; a single center tap in fullscreen shows or hides the bottom settings pill. Left and right fullscreen taps turn pages. Wheel/trackpad gestures, touch swipes, arrow/Page keys and page buttons turn pages within a section and then cross section boundaries. A small footer distinguishes rendered pages from source sections. Repeated chapter headings are suppressed when the source already starts with the chapter title.

## Consistent dropdowns and restrained annotation tools

All application dropdowns use the same theme-aware surface, subtle border, rounded corners, green selected state, muted chevron and restrained shadow. Typography controls use the shared styled dropdowns rather than platform selects. Choices use checked rows and readable touch targets. Outside clicks and Escape dismiss menus, while inline source-inspection disclosures remain expandable document content.

Paragraph bookmark and note controls use a muted gray-green at rest and show stronger emphasis only on hover or keyboard focus. Real links identify book destinations and breadcrumb navigation; library filters and reader sections are reflected in shareable URLs.

## Fullscreen reading and liquid glass

Fullscreen hides the app header, notices, sidebar and page-navigation footer. Use native browser fullscreen when available, with the viewport-filling reader as the fallback. The center-tap settings pill provides icon menus for text color, background, text size and typography, plus explicit hide and exit actions. Swipes continue between sections and do not generate accidental tap actions.

The pill and normal reading-navigation footer use liquid-glass styling: translucent material, backdrop blur, highlights and soft shadows. Opening menus and option rows animate subtly; press states respond without moving layout. Opened cards keep an opaque, theme-aware base so underlying book text cannot bleed through. Respect reduced-motion and reduced-transparency preferences.

Reading text wraps naturally across the available width without preserving extracted line breaks or inserting hyphens. Keep words intact, comfortable page margins and compact paragraph actions. Typography includes font, line spacing, paragraph spacing and letter spacing. Georgia remains the default; Literata, Libre Baskerville and OpenDyslexic are bundled alongside existing system choices. Fixed-layout PDFs retain their page typography, so text color, size and typography adjustments are disabled for PDFs.
