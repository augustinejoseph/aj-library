"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";

export function ReaderCanvas({
  children,
  location,
  onSection,
  previous,
  next,
  controls,
  onToggle,
  fromEnd = false,
  target,
  busy,
  settings,
}: {
  children: React.ReactNode;
  location: string;
  onSection: (direction: number) => void;
  previous: boolean;
  next: boolean;
  controls: boolean;
  onToggle: () => void;
  fromEnd?: boolean;
  target?: string;
  busy: boolean;
  settings: React.ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(0);
  const [count, setCount] = useState(1);
  const wheel = useRef(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const swipe = useRef(0);
  const centerTap = useRef(0);
  const restored = useRef(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => {
      const pages = Math.max(
        1,
        Math.round((element.scrollWidth + 32) / (element.clientWidth + 32)),
      );
      setCount(pages);
      if (!restored.current) {
        restored.current = true;
        const saved =
          Number(localStorage.getItem(`reader-page:${location}`)) || 0;
        setPosition(
          fromEnd ? pages - 1 : Math.min(pages - 1, Math.max(0, saved)),
        );
      } else setPosition((p) => Math.min(p, pages - 1));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    element.addEventListener("load", measure, true);
    document.fonts.addEventListener("loadingdone", measure);
    measure();
    return () => {
      observer.disconnect();
      element.removeEventListener("load", measure, true);
      document.fonts.removeEventListener("loadingdone", measure);
    };
  }, [children, location, fromEnd]);

  useEffect(() => {
    const element = viewport.current;
    if (element) element.scrollLeft = position * (element.clientWidth + 32);
    if (restored.current)
      localStorage.setItem(`reader-page:${location}`, String(position));
  }, [position, count, location, children]);

  useEffect(() => {
    const element = viewport.current;
    const passage = target ? document.getElementById(`source-${target}`) : null;
    if (element && passage) {
      const offset =
        passage.getBoundingClientRect().left -
        element.getBoundingClientRect().left +
        element.scrollLeft;
      setPosition(
        Math.max(
          0,
          Math.min(count - 1, Math.floor(offset / (element.clientWidth + 32))),
        ),
      );
    }
  }, [target, count]);

  function turn(direction: number) {
    centerTap.current = 0;
    setSettingsOpen(false);
    if (direction < 0 && position > 0) setPosition(position - 1);
    else if (direction > 0 && position < count - 1) setPosition(position + 1);
    else if ((direction < 0 && previous) || (direction > 0 && next))
      onSection(direction);
  }

  return (
    <div
      className="reader-canvas"
      role="region"
      aria-label="Book reader"
      tabIndex={0}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest(".reader-settings"))
          centerTap.current = 0;
      }}
      onKeyDown={(e) => {
        if (
          (e.target as HTMLElement).closest(
            "button, input, select, textarea, summary",
          )
        )
          return;
        if (
          ["ArrowRight", "PageDown", "ArrowLeft", "PageUp", " "].includes(e.key)
        ) {
          e.preventDefault();
          turn(["ArrowLeft", "PageUp"].includes(e.key) ? -1 : 1);
        } else if (e.key === "Escape" && !controls) onToggle();
      }}
      onWheel={(e) => {
        if ((e.target as HTMLElement).closest(".reader-settings")) return;
        if (Math.abs(e.deltaY) < 12 && Math.abs(e.deltaX) < 12) return;
        const now = Date.now();
        if (now - wheel.current < 650) return;
        wheel.current = now;
        turn(
          (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) > 0
            ? 1
            : -1,
        );
      }}
      onTouchStart={(e) => {
        if ((e.target as HTMLElement).closest(".reader-settings")) return;
        if (e.touches.length !== 1) {
          touch.current = null;
          return;
        }
        touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }}
      onTouchCancel={() => {
        touch.current = null;
      }}
      onTouchEnd={(e) => {
        if (!touch.current) return;
        const dx = touch.current.x - e.changedTouches[0].clientX;
        const dy = touch.current.y - e.changedTouches[0].clientY;
        if (Math.max(Math.abs(dx), Math.abs(dy)) > 45) {
          e.preventDefault();
          swipe.current = Date.now();
          turn((Math.abs(dx) > Math.abs(dy) ? dx : dy) > 0 ? 1 : -1);
        }
        touch.current = null;
      }}
    >
      <div
        ref={viewport}
        className="reader-viewport"
        onClick={(e) => {
          if (Date.now() - swipe.current < 500) return;
          if (
            (e.target as HTMLElement).closest(
              "button, a, input, summary, select, textarea",
            )
          )
            return;
          const bounds = e.currentTarget.getBoundingClientRect();
          const x = (e.clientX - bounds.left) / bounds.width;
          if (x >= 1 / 3 && x <= 2 / 3) {
            const now = Date.now();
            if (centerTap.current && now - centerTap.current < 350) {
              centerTap.current = 0;
              window.getSelection()?.removeAllRanges();
              setSettingsOpen(false);
              onToggle();
              return;
            }
            centerTap.current = now;
            if (!controls && !window.getSelection()?.toString())
              setSettingsOpen((open) => !open);
            return;
          }
          if (!controls && !window.getSelection()?.toString())
            turn(x < 1 / 3 ? -1 : 1);
        }}
      >
        {children}
      </div>
      {!controls && settingsOpen && (
        <div
          className="reader-settings"
          role="group"
          aria-label="Fullscreen reading settings"
        >
          {settings}
          <button
            aria-label="Exit fullscreen"
            onClick={onToggle}
            title="Exit fullscreen"
          >
            <Minimize2 size={18} />
          </button>
          <button
            aria-label="Hide reading settings"
            onClick={() => setSettingsOpen(false)}
            title="Hide reading settings"
          >
            <X size={18} />
          </button>
        </div>
      )}
      <footer className="canvas-navigation">
        <button
          aria-label="Previous page"
          disabled={position === 0 && (!previous || busy)}
          onClick={() => turn(-1)}
        >
          <ChevronLeft size={18} />
        </button>
        <span aria-live="polite">
          Page {position + 1} of {count}
        </span>
        <button
          aria-label={
            controls ? "Hide reader controls" : "Show reader controls"
          }
          onClick={onToggle}
        >
          <Maximize2 size={16} />
        </button>
        <button
          aria-label="Next page"
          disabled={position === count - 1 && (!next || busy)}
          onClick={() => turn(1)}
        >
          <ChevronRight size={18} />
        </button>
      </footer>
    </div>
  );
}
