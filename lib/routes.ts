export const bookViews = [
  "read",
  "cards",
  "notes",
  "highlights",
  "processing",
  "details",
] as const;
export type BookViewName = (typeof bookViews)[number];
export function bookPath(id: string, view: string = "read") {
  return `/books/${encodeURIComponent(id)}/${bookViews.includes(view as BookViewName) ? view : "read"}`;
}
export function navigate(href: string, replace = false) {
  if (replace) window.history.replaceState(null, "", href);
  else window.history.pushState(null, "", href);
}
