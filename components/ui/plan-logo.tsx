"use client";

import { useEffect, useState } from "react";

import { BrandingImage } from "@/components/ui/branding-image";
import { useBrandingImageUrl } from "@/hooks/useBrandingImageUrl";
import { isR2BrandingKey } from "@/lib/branding-image-url";
import {
  analyseLogoArtwork,
  logoPlateClass,
  type LogoArtworkTone,
} from "@/lib/logo-contrast";
import { cn } from "@/lib/utils";

/**
 * A plan's logo in the Plans tables (All Plans, Employee Resources).
 *
 * The tile sits on the dashboard surface, which is white in light mode, so a
 * white wordmark on a transparent PNG has nowhere to show. `PlanLogo` reads the
 * logo's own pixels once and lays a plate behind the artwork that contrasts
 * with it — a dark slate chip in light mode for light artwork, a white chip in
 * dark mode for dark artwork — and draws nothing for artwork that already has
 * an opaque background or measures ambiguous. See `lib/logo-contrast.ts`.
 *
 * The measurement happens after first paint (the image is the source of truth,
 * and it is already being loaded by `BrandingImage`), so the tile renders the
 * logo immediately and the plate follows.
 */

const TILE_CLASS =
  "relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg";

export interface PlanLogoProps {
  src: string | null | undefined;
  /** Plan name — the logo is its only text for a screen reader. */
  alt: string;
  className?: string;
}

export function PlanLogo({ src, alt, className }: PlanLogoProps) {
  const { url } = useBrandingImageUrl(src);
  const isR2 = isR2BrandingKey(src);
  const resolvedSrc = isR2 ? url : url ?? src ?? null;
  const [tone, setTone] = useState<LogoArtworkTone>("unknown");

  useEffect(() => {
    if (!resolvedSrc) {
      setTone("unknown");
      return;
    }
    let cancelled = false;
    setTone("unknown");
    void analyseLogoArtwork(resolvedSrc).then((next) => {
      if (!cancelled) setTone(next);
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedSrc]);

  if (!src) return null;

  return (
    <div
      className={cn(TILE_CLASS, logoPlateClass(tone), className)}
      data-testid="plan-logo"
      data-logo-tone={tone}
    >
      <BrandingImage src={src} alt={alt} fillContainer objectFit="contain" />
    </div>
  );
}
