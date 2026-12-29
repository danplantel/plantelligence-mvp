/**
 * Server half of the per-benefit, per-language document cap.
 *
 * The rules themselves live in [`document-capacity.ts`](lib/documents/document-capacity.ts:1)
 * so the client can apply them before a request is ever sent; this module only loads
 * what the rules need from the database and answers "would this write fit?".
 */

import { prisma } from "@/lib/prisma";
import {
  describeDocumentCapacityViolation,
  findDocumentCapacityViolations,
  isCapacityRowActive,
  type CapacityRow,
  type DocumentCapacityViolation,
} from "@/lib/documents/document-capacity";

/** What the capacity check needs to know about a plan's stored documents. */
export interface PlanCapacityState {
  /** Rows that count against the cap — archived documents are not on the hub. */
  active: CapacityRow[];
  /**
   * Storage keys already stored for the plan, archived ones included.
   *
   * The create endpoints are idempotent on `clientId + storageKey`: a retried upload is
   * skipped rather than duplicated. Skipped rows must not be counted as incoming either,
   * or a retry of the ninth document would look like a tenth.
   */
  storedKeys: Set<string>;
}

/** Read the plan's documents once, in the shape the capacity rules take. */
export async function loadPlanCapacityState(
  clientId: string,
): Promise<PlanCapacityState> {
  const rows = (await prisma.document.findMany({
    where: { clientId },
    select: {
      id: true,
      type: true,
      category: true,
      language: true,
      storageKey: true,
      archivedAt: true,
    },
  })) as CapacityRow[];

  const storedKeys = new Set<string>();
  for (const row of rows) {
    const key = (row.storageKey ?? "").trim();
    if (key) storedKeys.add(key);
  }

  return {
    active: rows.filter(isCapacityRowActive),
    storedKeys,
  };
}

export interface CapacityCheckOptions {
  /**
   * Stored rows that must not be counted — a document moving between benefits, say,
   * which is not an extra document.
   */
  excludeDocumentIds?: string[];
  /** Ignore incoming rows whose storage key is already stored (idempotent retries). */
  skipStoredKeys?: boolean;
}

/**
 * The buckets an incoming write would push over the cap. Empty means it fits.
 *
 * Pure over the loaded state, so a route loads once and can check several candidate
 * shapes of the same document without another query.
 */
export function checkPlanDocumentCapacity(
  state: PlanCapacityState,
  incoming: CapacityRow[],
  options: CapacityCheckOptions = {},
): DocumentCapacityViolation[] {
  const excluded = new Set(options.excludeDocumentIds ?? []);
  const active =
    excluded.size > 0
      ? state.active.filter((row) => !row.id || !excluded.has(String(row.id)))
      : state.active;

  const rows = options.skipStoredKeys
    ? incoming.filter((row) => {
        const key = (row.storageKey ?? "").trim();
        return !key || !state.storedKeys.has(key);
      })
    : incoming;

  return findDocumentCapacityViolations(active, rows);
}

/**
 * The 409 body every document route returns when the cap would be broken, phrased the
 * same way the upload flow phrases it before the request is ever sent.
 */
export function documentCapacityErrorBody(
  violations: DocumentCapacityViolation[],
) {
  return {
    error: describeDocumentCapacityViolation(violations[0]),
    code: "DOCUMENT_CAP_REACHED",
    violations,
  };
}
