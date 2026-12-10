export type SelectedPassage = {
  target: string;
  text: string;
  start: number;
  end: number;
};

export function selectedPassages(
  root: Element,
  selection: Range,
): SelectedPassage[] {
  const passages: SelectedPassage[] = [];
  for (const paragraph of root.querySelectorAll<HTMLElement>(
    "[data-passage]",
  )) {
    if (!selection.intersectsNode(paragraph)) continue;
    const part = paragraph.ownerDocument.createRange();
    part.selectNodeContents(paragraph);
    if (selection.compareBoundaryPoints(Range.START_TO_START, part) > 0)
      part.setStart(selection.startContainer, selection.startOffset);
    if (selection.compareBoundaryPoints(Range.END_TO_END, part) < 0)
      part.setEnd(selection.endContainer, selection.endOffset);
    const text = part.toString();
    if (!text.trim()) continue;
    const before = paragraph.ownerDocument.createRange();
    before.selectNodeContents(paragraph);
    before.setEnd(part.startContainer, part.startOffset);
    const start = before.toString().length;
    passages.push({
      target: paragraph.dataset.passage!,
      text,
      start,
      end: start + text.length,
    });
  }
  return passages;
}
