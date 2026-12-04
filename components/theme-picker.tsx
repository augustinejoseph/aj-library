"use client";
import { Palette } from "lucide-react";
import { SelectDropdown } from "./dropdown";
export const themes = ["white", "paper", "dark", "amoled"] as const;
export type Theme = (typeof themes)[number];
export function ThemePicker({
  value,
  onChange,
  compact = false,
}: {
  value: Theme;
  onChange: (theme: Theme) => void;
  compact?: boolean;
}) {
  return (
    <SelectDropdown
      label="Reading theme"
      value={value}
      onChange={(value) => onChange(value as Theme)}
      icon={compact ? <Palette size={18} /> : undefined}
      options={themes.map((value) => ({
        value,
        label:
          value === "amoled"
            ? "AMOLED"
            : value[0].toUpperCase() + value.slice(1),
      }))}
    />
  );
}
