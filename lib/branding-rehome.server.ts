import {
  buildBrandingKey,
  getObjectFromR2,
  isR2Configured,
  putObjectBuffer,
} from "@/lib/r2";

/**
 * Adopt a branding image the plan does not own yet.
 *
 * A plan or benefit can inherit an image whose object lives somewhere else —
 * most often the advisor's shared brand background
 * (`org/{advisorId}/uploads/advisor/background/…`), which the benefit editor
 * seeds the Hero Banner Image from whenever the category has none. That object
 * belongs to the advisor's PROFILE: clearing or replacing it in Settings
 * deletes it, and every benefit that had adopted the key then renders a
 * permanently broken hero — a link that worked for weeks and one day stops.
 *
 * Copying the bytes into `org/{orgId}/plans/{planId}/branding/{slot}/…` gives the
 * plan its OWN object, so the advisor's profile can change freely without taking
 * plans down with it.
 *
 * Rules:
 *   - `data:` URLs, `https://…` and relative paths are returned unchanged
 *     (callers handle uploads themselves).
 *   - A key already under `plans/{planId}/` is returned unchanged — no I/O.
 *   - A key anywhere else is COPIED; the copy's key is returned.
 *   - Any failure (R2 off, source missing, copy refused) returns the original
 *     value, so a save never loses the image.
 */

/** `org/{orgId}/…` — the shape of every R2 key this app stores. */
const R2_KEY_RE = /^org\/[^/]+\/.+/;

/** True when `key` already lives in `planId`'s branding folder. */
export function isPlanScopedBrandingKey(key: string, planId: string): boolean {
  const parts = key.split("/");
  return parts[0] === "org" && parts[2] === "plans" && parts[3] === planId;
}

/**
 * Deterministic suffix for the copy, so saving the same inherited key twice
 * overwrites one object instead of piling up a new one per autosave.
 */
function stableCopyId(sourceKey: string): string {
  let hash = 5381;
  for (let i = 0; i < sourceKey.length; i += 1) {
    hash = ((hash << 5) + hash + sourceKey.charCodeAt(i)) >>> 0;
  }
  return `adopted-${hash.toString(36)}`;
}

/** (plan, slot, source key) → the copy already made for it. */
const adoptedCopies = new Map<string, string>();
const ADOPTED_CACHE_LIMIT = 500;

export async function adoptBrandingKeyIntoPlan(params: {
  source: string | null | undefined;
  planId: string;
  slot: string;
  fileName?: string | null;
}): Promise<string | null | undefined> {
  const source =
    typeof params.source === "string"
      ? params.source.trim()
      : (params.source ?? null);
  if (!source) return source;
  if (!R2_KEY_RE.test(source)) return source;
  if (!params.planId) return source;
  if (isPlanScopedBrandingKey(source, params.planId)) return source;

  const memoKey = `${params.planId}|${params.slot}|${source}`;
  const cached = adoptedCopies.get(memoKey);
  if (cached) return cached;

  if (!isR2Configured()) return source;

  // Keep the object inside the org that already owns it, so whoever could read
  // the inherited image can still read the plan's copy.
  const orgId = source.split("/")[1];
  if (!orgId) return source;

  try {
    const object = await getObjectFromR2(source);
    if (!object) return source; // source gone — keep the reference, invent nothing
    const fileName =
      params.fileName ||
      source.split("/").pop() ||
      `${params.slot || "image"}.png`;
    const key = buildBrandingKey({
      orgId,
      planId: params.planId,
      slot: params.slot || "background",
      fileName,
      uniqueId: stableCopyId(source),
    });
    const ok = await putObjectBuffer({
      key,
      body: object.body,
      contentType: object.contentType,
    });
    if (!ok) return source;
    if (adoptedCopies.size >= ADOPTED_CACHE_LIMIT) adoptedCopies.clear();
    adoptedCopies.set(memoKey, key);
    return key;
  } catch {
    return source;
  }
}

/** Test hook: forget the copy memo. */
export function clearAdoptedBrandingCopies(): void {
  adoptedCopies.clear();
}
