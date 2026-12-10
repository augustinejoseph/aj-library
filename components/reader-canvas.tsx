"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { haptic } from "@/lib/reader-preferences";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from "lucide-react";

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
  sections,
  bookPage,
  bookPages,
}: {
  bookPage: number;
  bookPages: number;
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
  sections: React.ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(0);
  const [count, setCount] = useState(1);
  const wheel = useRef(0);
  const touch = useRef<{ x: number; y: number; at: number } | null>(null);
  const swipe = useRef(0);
  const centerTap = useRef(0);
  const restored = useRef(false);
  const animateTurn = useRef(false);
  const frame = useRef(0);
  const pill = useRef<HTMLElement>(null);
  const [pillVisible, setPillVisible] = useState(true);
  const [pillActivity, setPillActivity] = useState(0);

  function scrollPage(page: number, animate = false) {
    const element = viewport.current;
    if (!element) return;
    cancelAnimationFrame(frame.current);
    const to = page * (element.clientWidth + 32);
    if (
      !animate ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      element.scrollLeft = to;
      return;
    }
    const from = element.scrollLeft;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / 160);
      element.scrollLeft = from + (to - from) * (1 - (1 - progress) ** 3);
      if (progress < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    if (controls) {
      setPillVisible(true);
      return;
    }
    if (!pillVisible) return;
    const element = pill.current;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (element?.querySelector("details[open], :focus-visible")) reset();
        else setPillVisible(false);
      }, 3000);
    };
    element?.addEventListener("pointerdown", reset);
    element?.addEventListener("keydown", reset);
    element?.addEventListener("toggle", reset, true);
    reset();
    return () => {
      clearTimeout(timer);
      element?.removeEventListener("pointerdown", reset);
      element?.removeEventListener("keydown", reset);
      element?.removeEventListener("toggle", reset, true);
    };
  }, [controls, pillVisible, pillActivity]);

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

  useLayoutEffect(() => {
    if (!animateTurn.current) scrollPage(position);
    animateTurn.current = false;
  }, [position, count, location, children]);
  useEffect(() => {
    if (restored.current)
      localStorage.setItem(`reader-page:${location}`, String(position));
  }, [position, location]);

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
    haptic();
    if (
      (direction < 0 && position > 0) ||
      (direction > 0 && position < count - 1)
    ) {
      const nextPosition = position + direction;
      animateTurn.current = true;
      scrollPage(nextPosition, true);
      setPosition(nextPosition);
    } else if ((direction < 0 && previous) || (direction > 0 && next))
      onSection(direction);
  }

  return (
    <div
      className="reader-canvas"
      data-controls-visible={controls || pillVisible}
      role="region"
      aria-label="Book reader"
      tabIndex={0}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest(".reader-settings"))
          centerTap.current = 0;
      }}
      onKeyDown={(e) => {
        if (
          e.shiftKey ||
          window.getSelection()?.toString() ||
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
        if (
          window.getSelection()?.toString() ||
          (e.target as HTMLElement).closest(".reader-settings")
        )
          return;
        if (Math.abs(e.deltaY) < 12 && Math.abs(e.deltaX) < 12) return;
        const now = Date.now();
        if (now - wheel.current < 220) return;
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
        touch.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          at: Date.now(),
        };
      }}
      onTouchCancel={() => {
        touch.current = null;
      }}
      onTouchEnd={(e) => {
        if (
          !touch.current ||
          Date.now() - touch.current.at > 400 ||
          window.getSelection()?.toString()
        ) {
          touch.current = null;
          return;
        }
        const dx = touch.current.x - e.changedTouches[0].clientX;
        const dy = touch.current.y - e.changedTouches[0].clientY;
        if (Math.max(Math.abs(dx), Math.abs(dy)) > 45) {
          swipe.current = Date.now();
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.25) {
            e.preventDefault();
            turn(dx > 0 ? 1 : -1);
          }
        }
        touch.current = null;
      }}
    >
      <div
        ref={viewport}
        className="reader-viewport"
        onClick={(e) => {
          if (
            Date.now() - swipe.current < 500 ||
            window.getSelection()?.toString()
          )
            return;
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
              onToggle();
              return;
            }
            centerTap.current = now;
            if (!controls) {
              setPillVisible((visible) => !visible);
              setPillActivity((activity) => activity + 1);
            }
            return;
          }
          if (!window.getSelection()?.toString()) turn(x < 1 / 3 ? -1 : 1);
        }}
      >
        {children}
      </div>
      <footer
        ref={pill}
        data-hidden={!controls && !pillVisible}
        inert={!controls && !pillVisible}
        className="reader-settings canvas-navigation"
        role="group"
        aria-label="Reading controls"
      >
        {sections}
        <button
          aria-label="Previous page"
          disabled={position === 0 && (!previous || busy)}
          onClick={() => turn(-1)}
        >
          <ChevronLeft size={18} />
        </button>
        <span
          aria-live="polite"
          aria-label={`Book page ${bookPage} of ${bookPages}`}
          data-screen-page={position + 1}
          data-screen-count={count}
        >
          {bookPage} of {bookPages}
        </span>
        <button
          aria-label="Next page"
          disabled={position === count - 1 && (!next || busy)}
          onClick={() => turn(1)}
        >
          <ChevronRight size={18} />
        </button>
        {settings}
        <button
          aria-label={controls ? "Hide reader controls" : "Exit fullscreen"}
          title={controls ? "Fullscreen" : "Exit fullscreen"}
          onClick={onToggle}
        >
          {controls ? <Maximize2 size={18} /> : <Minimize2 size={18} />}
        </button>
      </footer>
    </div>
  );
}
