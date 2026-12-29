"use client";

import {
  DOCUMENT_CAP_PER_BENEFIT_LANGUAGE,
  DOCUMENT_LANGUAGES,
  documentCapacityBenefits,
  documentCapacityFor,
  documentLanguageLabel,
  type CapacityRow,
  type DocumentCapacityBenefit,
} from "@/lib/documents/document-capacity";
import { cn } from "@/lib/utils";

interface DocumentCapacityStripProps {
  /**
   * The plan's documents. Anything that can be placed in a benefit+language bucket —
   * the loaded list rows or freshly staged uploads both qualify.
   */
  documents: CapacityRow[];
  /**
   * The benefits to account for. Defaults to the standard set, with "Other Benefits"
   * standing in for a Custom benefit the caller has no name for; a caller that knows
   * the plan's Custom benefit name passes `documentCapacityBenefits(name)` so that row
   * wears it instead.
   */
  benefits?: readonly DocumentCapacityBenefit[];
  className?: string;
  "data-testid"?: string;
}

/**
 * Where a plan stands against the document cap, benefit by benefit and language by
 * language: `Retirement  EN 9/9  ES 2/9`.
 *
 * Deliberately a strip rather than a wall of progress bars — the number the advisor
 * needs is "how many are left", and the count turns red only when a bucket is actually
 * full. It renders every benefit even at zero so the rule is visible before it bites,
 * rather than appearing as a surprise at the ninth upload.
 */
export function DocumentCapacityStrip({
  documents,
  benefits = documentCapacityBenefits(),
  className,
  ...rest
}: DocumentCapacityStripProps) {
  const buckets = benefits.map(({ category, label }) => ({
    // The counter reads the bucket, the row is labelled with the benefit's own name —
    // a Custom benefit is filed under "Company / Plan Sponsor" but reads as the name
    // the advisor gave it.
    label,
    capacities: DOCUMENT_LANGUAGES.map((language) =>
      documentCapacityFor(documents, category, language),
    ),
  }));

  return (
    <div
      data-testid={rest["data-testid"] ?? "document-capacity-strip"}
      className={cn(
        "rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5",
        className,
      )}
    >
      <p className="text-[11px] font-medium text-foreground">
        Document limit: {DOCUMENT_CAP_PER_BENEFIT_LANGUAGE} per benefit, per language
      </p>
      <ul className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {buckets.map(({ label, capacities }) => (
          <li key={label} className="flex items-center gap-1.5 text-[11px]">
            <span className="font-medium text-muted-foreground">{label}</span>
            {capacities.map((capacity) => (
              <span
                key={capacity.language}
                data-testid={`document-capacity-${label}-${capacity.language}`}
                title={`${label} · ${documentLanguageLabel(capacity.language)}: ${capacity.used} of ${capacity.limit} documents`}
                className={cn(
                  "rounded-full border px-1.5 py-0.5 font-mono text-[10px] leading-none",
                  capacity.full
                    ? "border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
                    : "border-border/60 bg-background text-muted-foreground",
                )}
              >
                {capacity.language} {capacity.used}/{capacity.limit}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
