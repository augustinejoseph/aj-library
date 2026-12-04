# Design direction

AJ Library keeps its quiet green palette, pale background and serif reading type. Controls should support reading without pushing the text down the screen.

- Library: a styled category disclosure replaces the platform select. Choices show the active category and collapse after selection; Escape closes the menu.
- Header: the install icon sits immediately left of Add a book. Library navigation lives in the breadcrumb row.
- Book: edit and original download are labeled icon buttons beside the title, including on phones.
- Reader: contents collapse behind the current chapter name. Section navigation and text size share a compact row. Mobile progress actions are tucked inside a disclosure.
- Passage actions use icons on mobile with accessible names and titles. Text keeps a comfortable line height and uses more of the available width.

Native disclosure elements preserve keyboard activation and expanded state without a new UI dependency. The category menu is a list of ordinary buttons, not an ARIA listbox requiring custom arrow-key behavior.
