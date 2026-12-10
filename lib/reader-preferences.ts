"use client";
import { useEffect, useState } from "react";

export function useReaderPreference<T extends string | number | boolean>(
  key: string,
  fallback: T,
) {
  type Value = T extends string ? string : T extends number ? number : boolean;
  const [value, setValue] = useState<Value>(fallback as unknown as Value);
  useEffect(() => {
    const restore = () => {
      try {
        const saved = JSON.parse(
          localStorage.getItem(`aj-library-${key}`) || "null",
        );
        if (typeof saved === typeof fallback) setValue(saved);
      } catch {}
    };
    restore();
    window.addEventListener("aj-library-preferences", restore);
    window.addEventListener("storage", restore);
    return () => {
      window.removeEventListener("aj-library-preferences", restore);
      window.removeEventListener("storage", restore);
    };
  }, [key, fallback]);
  function update(next: Value) {
    setValue(next);
    try {
      localStorage.setItem(`aj-library-${key}`, JSON.stringify(next));
      window.dispatchEvent(new Event("aj-library-preferences"));
    } catch {}
  }
  return [value, update] as const;
}

export function haptic() {
  try {
    if (localStorage.getItem("aj-library-haptics") !== "false")
      navigator.vibrate?.(10);
  } catch {}
}

export function highlightRanges(text: string, selections: string[]) {
  const ranges: { start: number; end: number }[] = [];
  for (const selection of selections) {
    try {
      const range = JSON.parse(selection);
      if (
        Number.isInteger(range.start) &&
        Number.isInteger(range.end) &&
        range.start >= 0 &&
        range.end > range.start &&
        text.slice(range.start, range.end) === range.text
      )
        ranges.push({ start: range.start, end: range.end });
    } catch {}
  }
  return ranges
    .sort((a, b) => a.start - b.start)
    .reduce<typeof ranges>((merged, range) => {
      const last = merged.at(-1);
      if (last && range.start <= last.end)
        last.end = Math.max(last.end, range.end);
      else merged.push({ ...range });
      return merged;
    }, []);
}
