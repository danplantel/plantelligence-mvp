/**
 * How many documents one plan may hold per benefit and per language.
 *
 * The cap is per plan × benefit × language: a plan gets nine Retirement documents in
 * English and nine in Spanish, nine Group Health in each language, and so on. It is a
 * hard cap — the documents API refuses the write — because the Benefits Hub's document
 * rail is laid out for nine cards per benefit/language.
 *
 * The rule lives here, in one module, because three places have to agree about it: the
 * API that enforces it, the upload flow that prevents it, and the Documents page that
 * shows the advisor where they stand.
 */

import {
  CUSTOM_BENEFIT_CATEGORY,
  isPlaceholderBenefitName,
} from "@/lib/benefit-custom-name";
import { resolvePersistedDocumentCategory } from "@/lib/document-category";

/** Documents allowed per benefit per language in one plan. */
export const DOCUMENT_CAP_PER_BENEFIT_LANGUAGE = 9;

export type DocumentLanguage = "EN" | "ES";

/** The languages the cap is counted in, in the order the page shows them. */
export const DOCUMENT_LANGUAGES: readonly DocumentLanguage[] = ["EN", "ES"];

/** The benefits the Documents page always accounts for, even at zero. */
export const STANDARD_DOCUMENT_BENEFITS: readonly string[] = [
  "Retirement",
  "Group Health",
  "Group Life",
  "Other Benefits",
];

/** The three benefits every plan has, whatever it is called on the hub. */
const FIXED_DOCUMENT_BENEFITS: readonly string[] = [
  "Retirement",
  "Group Health",
  "Group Life",
];

/** One row of the capacity strip: the bucket it counts and the label it wears. */
export interface DocumentCapacityBenefit {
  /** The category documents are filed under — the bucket the count reads. */
  category: string;
  /** What the advisor sees; the category label unless the benefit has a name of its own. */
  label: string;
}

/**
 * The rows a plan's capacity strip accounts for.
 *
 * Retirement, Group Health, Group Life, and then the plan's own last benefit: its
 * **Custom benefit** when it has one — filed under "Company / Plan Sponsor" and shown
 * with the name the advisor gave it, because "Other Benefits" would tell the reader
 * nothing about which benefit they are looking at — and "Other Benefits" when there is
 * no Custom benefit to name. A placeholder title (the storage label, or an intro
 * headline) does not count as a name.
 */
export function documentCapacityBenefits(
  customBenefitTitle?: string | null,
): DocumentCapacityBenefit[] {
  const rows: DocumentCapacityBenefit[] = FIXED_DOCUMENT_BENEFITS.map(
    (category) => ({ category, label: category }),
  );
  const raw = (customBenefitTitle || "").trim();
  const name = raw && !isPlaceholderBenefitName(raw) ? raw : "";
  rows.push(
    name
      ? { category: CUSTOM_BENEFIT_CATEGORY, label: name }
      : { category: "Other Benefits", label: "Other Benefits" },
  );
  return rows;
}

/** Anything that is not "ES" is English — the same default the schema and API use. */
export function normalizeDocumentLanguage(value: unknown): DocumentLanguage {
  return String(value ?? "").trim().toUpperCase() === "ES" ? "ES" : "EN";
}

/** Spelled-out language name for copy ("English", "Spanish"). */
export function documentLanguageLabel(language: DocumentLanguage): string {
  return language === "ES" ? "Spanish" : "English";
}

/**
 * The little a row needs to be placed in a bucket.
 *
 * Deliberately structural rather than the Prisma or wizard `Document` type: the API, a
 * freshly staged upload and a loaded list row all satisfy it, and none of them has to
 * be converted first.
 */
export interface CapacityRow {
  id?: string | null;
  type?: string | null;
  category?: string | null;
  language?: string | null;
  storageKey?: string | null;
  archivedAt?: string | Date | null;
}

/** A count for one benefit in one language. */
export interface DocumentCapacity {
  /** Benefit label, e.g. "Retirement". */
  benefit: string;
  language: DocumentLanguage;
  /** Active documents counted against the cap. */
  used: number;
  limit: number;
  remaining: number;
  /** No room left: the next document for this benefit in this language is refused. */
  full: boolean;
}

/** A benefit+language bucket an incoming write would push over the cap. */
export interface DocumentCapacityViolation {
  benefit: string;
  language: DocumentLanguage;
  /** Active documents already stored for the bucket. */
  used: number;
  /** Rows the request would add to it. */
  incoming: number;
  limit: number;
}

export function documentCapacityKey(
  benefit: string,
  language: DocumentLanguage,
): string {
  return `${benefit}::${language}`;
}

/**
 * The benefit a row counts against, resolved exactly as the API files it — so a legacy
 * row holding "group-health" and a new one holding "Group Health" are the same bucket,
 * and an uncategorized row counts against Other Benefits where it is actually filed.
 */
export function capacityBenefitOf(row: CapacityRow): string {
  return resolvePersistedDocumentCategory(row.type, row.category, row.storageKey);
}

/** Archived documents are not on the hub, so they do not use a slot. */
export function isCapacityRowActive(row: CapacityRow): boolean {
  return !row.archivedAt;
}

/** How much of the cap one benefit+language bucket is using. */
export function documentCapacityFor(
  rows: CapacityRow[],
  benefit: string,
  language: DocumentLanguage,
): DocumentCapacity {
  let used = 0;
  for (const row of rows) {
    if (!isCapacityRowActive(row)) continue;
    if (normalizeDocumentLanguage(row.language) !== language) continue;
    if (capacityBenefitOf(row) !== benefit) continue;
    used++;
  }
  const limit = DOCUMENT_CAP_PER_BENEFIT_LANGUAGE;
  return {
    benefit,
    language,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    full: used >= limit,
  };
}

/**
 * Which buckets a set of incoming rows would push over the cap, given the rows the plan
 * already stores.
 *
 * Returns one entry per offending bucket rather than per row, so "two more Retirement
 * documents in English" is reported as one problem, not two.
 */
export function findDocumentCapacityViolations(
  existing: CapacityRow[],
  incoming: CapacityRow[],
): DocumentCapacityViolation[] {
  const byBucket = new Map<
    string,
    { benefit: string; language: DocumentLanguage; incoming: number }
  >();

  for (const row of incoming) {
    if (!isCapacityRowActive(row)) continue;
    const benefit = capacityBenefitOf(row);
    const language = normalizeDocumentLanguage(row.language);
    const key = documentCapacityKey(benefit, language);
    const entry = byBucket.get(key);
    if (entry) entry.incoming++;
    else byBucket.set(key, { benefit, language, incoming: 1 });
  }

  const violations: DocumentCapacityViolation[] = [];
  for (const { benefit, language, incoming: count } of byBucket.values()) {
    const capacity = documentCapacityFor(existing, benefit, language);
    if (capacity.used + count > capacity.limit) {
      violations.push({
        benefit,
        language,
        used: capacity.used,
        incoming: count,
        limit: capacity.limit,
      });
    }
  }

  return violations.sort((a, b) =>
    a.benefit === b.benefit
      ? a.language.localeCompare(b.language)
      : a.benefit.localeCompare(b.benefit),
  );
}

/**
 * One sentence an advisor can act on, used verbatim by the API's 409 and by the upload
 * review panel so the message never changes between the two.
 */
export function describeDocumentCapacityViolation(
  violation: DocumentCapacityViolation,
): string {
  const bucket = `${violation.benefit} · ${documentLanguageLabel(violation.language)}`;
  if (violation.used >= violation.limit) {
    return `${bucket} is at its limit of ${violation.limit} documents. Remove one, or file the new one under a different benefit or language.`;
  }
  const room = violation.limit - violation.used;
  return `${bucket} can hold ${violation.limit} documents and has room for ${room} more, but this would add ${violation.incoming}. Choose a different benefit or language, or remove one first.`;
}
