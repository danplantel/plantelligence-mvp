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
 * A company / contact logo on a tile that adapts to the artwork's own colours.
 *
 * The same problem `PlanLogo` solves in the Plans tables: a white wordmark on a
 * transparent PNG has nothing to be seen against on a white card or a light-grey
 * accordion header, while a dark wordmark needs the opposite treatment in dark
 * mode. The tile reads the logo's pixels once (see `lib/logo-contrast.ts`) and
 * lays a plate behind the artwork — dark slate under light artwork in light
 * mode, white under dark artwork in dark mode — and draws nothing for artwork
 * that already carries its own background or measures ambiguous.
 *
 * The tile is the plate: give it its size, radius and padding through
 * `className` (`h-10 w-10 rounded-full p-1`). The measurement happens after
 * first paint, so the logo renders immediately and the plate follows.
 */
export interface ContrastLogoProps {
  src: string | null | undefined;
  alt: string;
  /** Size, radius and padding of the tile that carries the plate. */
  className?: string;
  /** Classes for the image box inside the tile. */
  imageClassName?: string;
}

export function ContrastLogo({
  src,
  alt,
  className,
  imageClassName,
}: ContrastLogoProps) {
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
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden",
        logoPlateClass(tone),
        className,
      )}
      data-testid="contrast-logo"
      data-logo-tone={tone}
    >
      <BrandingImage
        src={src}
        alt={alt}
        fillContainer
        objectFit="contain"
        className={imageClassName}
      />
    </div>
  );
}
