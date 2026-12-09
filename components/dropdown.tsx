"use client";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

function topDropdown() {
  const menus = Array.from(
    document.querySelectorAll<HTMLDetailsElement>("details.dropdown[open]"),
  );
  return menus
    .filter(
      (menu) =>
        !menu.parentElement?.closest("details:not([open])") &&
        !menu.querySelector("details.dropdown[open]"),
    )
    .at(-1);
}

export function Dropdown({
  summary,
  children,
  className = "",
  label,
  disabled = false,
  onOpen,
}: {
  summary: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  label?: string;
  disabled?: boolean;
  onOpen?: (menu: HTMLDetailsElement) => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const outside = (event: Event) => {
      const menu = ref.current;
      if (menu === topDropdown() && !menu.contains(event.target as Node))
        menu.open = false;
    };
    const consumeOutside = (event: Event) => {
      const menu = ref.current;
      if (
        !menu ||
        menu !== topDropdown() ||
        menu.contains(event.target as Node)
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === "click") {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", consumeOutside, true);
    document.addEventListener("click", consumeOutside, true);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", consumeOutside, true);
      document.removeEventListener("click", consumeOutside, true);
      document.removeEventListener("focusin", outside);
    };
  }, []);
  return (
    <details
      ref={ref}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        if (event.currentTarget.open) onOpen?.(event.currentTarget);
      }}
      className={`dropdown ${className}`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && event.currentTarget.open) {
          event.stopPropagation();
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary
        role="button"
        aria-expanded={open}
        aria-label={label}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : 0}
        onClick={(event) => {
          if (disabled) event.preventDefault();
        }}
      >
        {summary}
      </summary>
      {children}
    </details>
  );
}

export function SelectDropdown({
  value,
  options,
  onChange,
  label,
  disabled,
  className = "",
  icon,
  keepOpen = false,
}: {
  keepOpen?: boolean;
  icon?: React.ReactNode;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Dropdown
      className={`select-dropdown ${icon ? "icon-select" : ""} ${className}`}
      label={label}
      disabled={disabled}
      onOpen={
        keepOpen
          ? (menu) =>
              menu.scrollIntoView({ block: "nearest", inline: "nearest" })
          : undefined
      }
      summary={
        icon || (
          <>
            <span>
              {options.find((option) => option.value === value)?.label || value}
            </span>
            <ChevronDown size={16} />
          </>
        )
      }
    >
      <div
        className="dropdown-panel dropdown-options"
        aria-label={`${label} options`}
      >
        {options.map((option) => (
          <button
            type="button"
            key={option.value}
            aria-pressed={option.value === value}
            onClick={(event) => {
              onChange(option.value);
              const menu = event.currentTarget.closest("details");
              if (menu && !keepOpen) {
                menu.open = false;
                menu.querySelector("summary")?.focus();
              }
            }}
          >
            <span>{option.label}</span>
            {option.value === value && <Check size={16} />}
          </button>
        ))}
      </div>
    </Dropdown>
  );
}
