import { bestTextColor, contrastRatio } from "@/lib/color-utils";

/**
 * Dynamic surface for the flyer editor inputs that can carry `{#accent}` text
 * (Headline, Subtitle, Body Text).
 *
 * The field takes a light or dark wash of the Flyer Theme colour — whichever
 * gives the accent text the stronger contrast — and its text/border/placeholder
 * follow that surface's font colour. This keeps the colored copy readable
 * whether the advisor is in Light or Dark mode and whatever theme colour the
 * flyer wears.
 */
export interface FlyerInputTheme {
  backgroundColor: string;
  color: string;
  borderColor: string;
  placeholderColor: string;
}

function normalizeHex(value?: string): string | null {
  const raw = (value || "").trim();
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
  if (!match) return null;
  const digits =
    match[1].length === 3
      ? match[1]
          .split("")
          .map((char) => char + char)
          .join("")
      : match[1];
  return `#${digits.toLowerCase()}`;
}

function mixHex(from: string, to: string, amount: number): string {
  const parse = (hex: string) => {
    const value = parseInt(hex.slice(1), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  };
  const [r1, g1, b1] = parse(from);
  const [r2, g2, b2] = parse(to);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * amount);
  return `#${[mix(r1, r2), mix(g1, g2), mix(b1, b2)]
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("")}`;
}

export function flyerColorInputTheme(
  themeColor?: string,
  accentColor?: string,
): FlyerInputTheme {
  const base = normalizeHex(themeColor) ?? "#ffffff";
  const accent = normalizeHex(accentColor) ?? base;
  const lightSurface = mixHex(base, "#ffffff", 0.9);
  const darkSurface = mixHex(base, "#000000", 0.85);
  const useLight =
    contrastRatio(accent, lightSurface) >= contrastRatio(accent, darkSurface);
  const backgroundColor = useLight ? lightSurface : darkSurface;
  const ink = bestTextColor(backgroundColor);
  const isLightSurface = ink === "#000000";
  return {
    backgroundColor,
    color: ink,
    borderColor: isLightSurface
      ? "rgba(0, 0, 0, 0.28)"
      : "rgba(255, 255, 255, 0.38)",
    placeholderColor: isLightSurface
      ? "rgba(0, 0, 0, 0.55)"
      : "rgba(255, 255, 255, 0.68)",
  };
}
