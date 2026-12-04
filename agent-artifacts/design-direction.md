# Design direction

AJ Library keeps its quiet green palette, theme-aware surfaces and comfortable reading type. Controls should support reading without pushing the text down the screen.

- Library: a styled category disclosure replaces the platform select. Choices show the active category and collapse after selection; Escape closes the menu.
- Header: the install icon sits immediately left of Add a book. Library navigation lives in the breadcrumb row.
- Book: the title lives in breadcrumbs; actions share the header overflow menu.
- Reader: a shared bottom pill orders sections, page navigation, appearance and fullscreen consistently in both modes. Desktop and tablet put Back to library and the borderless book-view dropdown on one row; retain the dropdown chevron. Progress actions live in the header overflow menu.
- Passage actions use icons on mobile with accessible names and titles. Text keeps a comfortable line height and uses more of the available width.

Native disclosure elements preserve keyboard activation and expanded state without a new UI dependency. The category menu is a list of ordinary buttons, not an ARIA listbox requiring custom arrow-key behavior.

## Reader refinement

The book title now lives only in the breadcrumb; the author and metadata heading are removed from the book view. A three-dot menu immediately after Add a book owns edit, download, settings, sign-out, mark-finished and reset actions. Progress no longer occupies the reader surface.

The reader uses the remaining viewport as a fixed page. The bottom pill stays visible in regular mode and fades after three idle seconds in fullscreen; a center tap toggles it. A center double tap enters or exits fullscreen. Left and right side clicks/taps turn pages in both regular and fullscreen modes. Wheel/trackpad gestures, touch swipes, arrow/Page keys and page buttons turn pages within a section and then cross section boundaries. A small footer distinguishes rendered pages from source sections. Repeated chapter headings are suppressed when the source already starts with the chapter title.

## Consistent dropdowns and restrained annotation tools

All application dropdowns use the same theme-aware surface, subtle border, rounded corners, green selected state, muted chevron and restrained shadow. Typography controls use the shared styled dropdowns rather than platform selects. Choices use checked rows and readable touch targets. Outside clicks and Escape dismiss menus, while inline source-inspection disclosures remain expandable document content.

Paragraph bookmark and note controls use a muted gray-green at rest and show stronger emphasis only on hover or keyboard focus. Real links identify book destinations and breadcrumb navigation; library filters and reader sections are reflected in shareable URLs.

## Fullscreen reading and reader surfaces

Fullscreen hides the app header, notices and sidebar while preserving the bottom pill. Use native browser fullscreen when available, with the viewport-filling reader as the fallback. The pill provides sections, page navigation, text color, background, text size, typography and an explicit exit action. Swipes continue between sections and do not generate accidental tap actions.

The pill and its popups share an opaque theme surface. Derive hover, selected and pressed backgrounds from the current ink and paper colors for White, Paper, Dark and AMOLED; avoid white highlights or green patches that clash with dark themes. Hover styling only applies to hover-capable devices. Preserve keyboard focus indicators and disabled controls. Opening menus animate subtly; press states respond without moving layout. Respect reduced-motion preferences.

Sections use a flush, sticky status/navigation header without a top padding gap and a scrollable numbered list with one entry per normalized chapter title, with wrapped titles, a current-section checkmark and a compact sticky previous/status/next row. There is no section-number input. Opening the list brings the current section into view. Typography choices expand in normal flow inside their scrollable popup; the pill itself never grows.

Reading text wraps naturally across the available width without preserving extracted line breaks or inserting hyphens. Keep words intact, comfortable page margins and compact paragraph actions. Typography includes font, line spacing, paragraph spacing and letter spacing. Georgia remains the default; Literata, Libre Baskerville and OpenDyslexic are bundled alongside existing system choices. Fixed-layout PDFs retain their page typography, so text color, size and typography adjustments are disabled for PDFs.

Home cards share equal heights across grid rows, reserve title/author/progress space and keep bookmark/unbookmark and delete icons outside the book link. Saved-offline availability is an accessible cloud-download icon. On phones, opening search hides all filter/sort dropdowns and fills the row; Escape or blurring an empty query restores the controls.

Reader page counters omit the word “Page” and give that room to icon spacing. Page turns start on input with a short ease-out animation; reduced motion jumps directly. Fullscreen pill dismissal pauses for an open menu or keyboard focus. Screen-awake is an opt-in device preference in app settings and typography; acquire only during fullscreen reading and release when leaving it.

Home metadata places offline, bookmark and delete icons on one row. Deletion uses a theme-aware modal with Cancel focused, keyboard dismissal, error feedback and explicit confirmation. Native touch highlights are disabled globally, keyboard focus uses neutral outlines and hover colors apply only to hover-capable devices.

The current section title sits beside Read book in muted, single-line text. Keep the toolbar and 12px content gap aligned across Read book, Idea cards, Notes & bookmarks and AI processing. Notes/bookmarks use compact cards with kind icons, readable chapter/card context, saved text, restrained source excerpts and clear open/edit/delete actions; empty states explain how to save items.

Fullscreen hides the entire top book toolbar, including its dropdown and section name. Chapter rows put the title on the left and the unprefixed source-page number at the right; the selected row uses its existing background. The note editor uses a focused, theme-aware modal with readable source context, a short excerpt, a labeled text area and compact Cancel/Save controls.
