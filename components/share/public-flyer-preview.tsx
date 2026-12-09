"use client";

/**
 * The recipient-facing flyer view.
 *
 * A shared meeting email links to `/{plan}/flyers/{assetId}`; that page renders
 * this component, which draws the flyer with the SAME template components the
 * dashboard uses, so the recipient sees exactly what the advisor designed.
 */

import { useMemo } from "react";

import { FlyerPreview } from "@/components/pages/marketing/flyer-templates";
import type { FlyerTemplateId } from "@/components/pages/marketing/flyer-templates";
import {
  buildFlyerPreviewProps,
  type FlyerAssetPreviewSource,
} from "@/lib/marketing/flyer-asset-preview";

export interface PublicFlyerPreviewProps {
  asset: FlyerAssetPreviewSource;
  planName?: string | null;
  planLogo?: string | null;
  organizationLogo?: string | null;
}

export function PublicFlyerPreview({
  asset,
  planName,
  planLogo,
  organizationLogo,
}: PublicFlyerPreviewProps) {
  const props = useMemo(
    () =>
      buildFlyerPreviewProps(asset, { planName, planLogo, organizationLogo }),
    [asset, planName, planLogo, organizationLogo],
  );

  return (
    <div className="mx-auto flex w-full max-w-[600px] flex-col items-center gap-4">
      <FlyerPreview
        {...props}
        flyerTemplate={props.flyerTemplate as FlyerTemplateId}
        className="h-auto w-full rounded-xl shadow-xl"
      />
      <button
        type="button"
        onClick={() => window.print()}
        className="rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-muted print:hidden"
      >
        Print or save as PDF
      </button>
    </div>
  );
}
