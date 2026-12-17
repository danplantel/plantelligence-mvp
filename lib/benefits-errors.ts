/**
 * User-facing wording for Create/Edit Benefit failures.
 *
 * Every message answers the same three questions the Create Plan audit does:
 *   1. What went wrong?
 *   2. Is my work safe?
 *   3. What do I do next?
 *
 * Raw API/platform text ("Failed to save benefit", "HTTP 413", or an empty body)
 * is never shown directly.
 */

export interface BenefitsErrorCopy {
  title: string;
  description: string;
}

/**
 * Vercel rejects serverless request bodies above ~4.5 MB. Keep a small safety
 * margin so the browser can stop a save and explain the problem before the
 * platform returns a bare 413 with no JSON body.
 */
export const BENEFITS_SAVE_BODY_LIMIT_BYTES = 4_000_000;

export const BENEFITS_UPLOAD_TOO_LARGE_ERROR: BenefitsErrorCopy = {
  title: "Uploads are too large to save",
  description:
    "The images in this benefit exceed the server’s save limit (about 4 MB per save). Replace or remove the largest image — usually the Header Background or Benefit Logo — with a smaller file, then try again. Your changes are still here.",
};

export const BENEFITS_GENERIC_SAVE_ERROR: BenefitsErrorCopy = {
  title: "Your benefit wasn’t saved",
  description:
    "We couldn’t save this change. Your edits are still here — check your connection, then try saving again. If it keeps happening, remove a large image or contact support.",
};

const BENEFITS_NETWORK_ERROR: BenefitsErrorCopy = {
  title: "Couldn’t reach the server",
  description:
    "Check your internet connection, then try saving again. Your changes are still here.",
};

const BENEFITS_SESSION_EXPIRED_ERROR: BenefitsErrorCopy = {
  title: "Your session has expired",
  description:
    "Sign in again, then try saving. Your changes are still here.",
};

const BENEFITS_FORBIDDEN_ERROR: BenefitsErrorCopy = {
  title: "You don’t have access to save this benefit",
  description:
    "Ask the plan owner or an administrator to grant access, then try saving again. Your changes are still here.",
};

const BENEFITS_NOT_FOUND_ERROR: BenefitsErrorCopy = {
  title: "This benefit could not be found",
  description:
    "It may have been deleted in another tab. Your edits are still here — copy anything you need, then return to Browse Benefits or contact support.",
};

const BENEFITS_RATE_LIMIT_ERROR: BenefitsErrorCopy = {
  title: "Too many save attempts",
  description:
    "Wait a few seconds, then try saving again. Your changes are still here.",
};

const BENEFITS_TIMEOUT_ERROR: BenefitsErrorCopy = {
  title: "The save timed out",
  description:
    "The server took too long to respond. Check your connection, then try saving again. Your changes are still here.",
};

const BENEFITS_SERVER_ERROR: BenefitsErrorCopy = {
  title: "The server couldn’t save your benefit",
  description:
    "This is usually temporary. Wait a moment, then try saving again. Your changes are still here.",
};

const BENEFITS_MISSING_PLAN_ERROR: BenefitsErrorCopy = {
  title: "This benefit isn’t linked to a plan",
  description:
    "Return to Step 1, select the plan this benefit belongs to, then try saving again.",
};

const BENEFITS_REQUIRED_FIELDS_ERROR: BenefitsErrorCopy = {
  title: "Some required details are missing",
  description:
    "Complete the highlighted fields, then try saving again. Your changes are still here.",
};

const BENEFITS_PUBLISH_ERROR: BenefitsErrorCopy = {
  title: "Your benefit couldn’t be published",
  description:
    "Your changes are still here. Click Confirm and Publish to try again. If it keeps failing, review the required fields or remove a large image and try again.",
};

const BENEFITS_PUBLISH_NETWORK_ERROR: BenefitsErrorCopy = {
  title: "Couldn’t reach the server",
  description:
    "Check your internet connection, then click Confirm and Publish again. Your changes are still here.",
};

const BENEFITS_DISCARD_FAILED_ERROR: BenefitsErrorCopy = {
  title: "The benefit wasn’t fully discarded",
  description:
    "Your local draft was cleared, but the server copy couldn’t be removed. You can still leave and delete it later from Browse Benefits.",
};

const BENEFITS_DELETE_FAILED_ERROR: BenefitsErrorCopy = {
  title: "Couldn’t delete the benefit",
  description:
    "We couldn’t remove this benefit. Check your connection, then try again. Nothing was deleted yet.",
};

export class BenefitsActionError extends Error {
  readonly title: string;
  readonly description: string;
  readonly status?: number;

  constructor(copy: BenefitsErrorCopy, status?: number) {
    super(copy.description);
    this.name = "BenefitsActionError";
    this.title = copy.title;
    this.description = copy.description;
    this.status = status;
  }
}

export function benefitsActionErrorFromResponse(input: {
  status?: number;
  error?: string;
  details?: string;
}): BenefitsActionError {
  return new BenefitsActionError(
    describeBenefitsSaveError(input),
    input.status,
  );
}

export function benefitsPayloadByteLength(body: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(body).length;
  }
  return body.length;
}

export function isBenefitsPayloadTooLarge(body: string): boolean {
  return benefitsPayloadByteLength(body) > BENEFITS_SAVE_BODY_LIMIT_BYTES;
}

export function benefitsTooLargeError(): BenefitsActionError {
  return new BenefitsActionError(BENEFITS_UPLOAD_TOO_LARGE_ERROR, 413);
}

/**
 * Turn a save response/network failure into actionable copy.
 */
export function describeBenefitsSaveError(
  input: {
    status?: number;
    error?: string;
    details?: string;
    networkError?: unknown;
    payloadTooLarge?: boolean;
  } = {},
): BenefitsErrorCopy {
  if (input.payloadTooLarge || input.status === 413) {
    return BENEFITS_UPLOAD_TOO_LARGE_ERROR;
  }

  const text = `${input.error ?? ""} ${input.details ?? ""}`.trim();

  if (/too large|payload|413|request entity/i.test(text)) {
    return BENEFITS_UPLOAD_TOO_LARGE_ERROR;
  }

  if (
    input.networkError ||
    /failed to fetch|networkerror|network error|network|load failed|offline|err_network/i.test(
      text,
    )
  ) {
    return BENEFITS_NETWORK_ERROR;
  }

  if (input.status === 401 || /unauthorized|session expired/i.test(text)) {
    return BENEFITS_SESSION_EXPIRED_ERROR;
  }

  if (input.status === 403 || /forbidden|permission denied/i.test(text)) {
    return BENEFITS_FORBIDDEN_ERROR;
  }

  if (input.status === 404 || /not found/i.test(text)) {
    return BENEFITS_NOT_FOUND_ERROR;
  }

  if (input.status === 429 || /too many requests|rate limit/i.test(text)) {
    return BENEFITS_RATE_LIMIT_ERROR;
  }

  if (
    input.status === 408 ||
    input.status === 504 ||
    /timed out|timeout/i.test(text)
  ) {
    return BENEFITS_TIMEOUT_ERROR;
  }

  if (input.status && input.status >= 500) {
    return BENEFITS_SERVER_ERROR;
  }

  if (/plan id missing|no plan selected|plan .*missing/i.test(text)) {
    return BENEFITS_MISSING_PLAN_ERROR;
  }

  if (/required|missing|not complete/i.test(text)) {
    return BENEFITS_REQUIRED_FIELDS_ERROR;
  }

  return BENEFITS_GENERIC_SAVE_ERROR;
}

/**
 * Map an error thrown by Benefit save/step actions to copy.
 */
export function describeBenefitsActionError(
  error: unknown,
  fallback: BenefitsErrorCopy = BENEFITS_GENERIC_SAVE_ERROR,
): BenefitsErrorCopy {
  if (error instanceof BenefitsActionError) {
    return { title: error.title, description: error.description };
  }

  const message = error instanceof Error ? error.message : String(error ?? "");
  if (!message.trim()) return fallback;

  const mapped = describeBenefitsSaveError({ error: message });
  if (mapped !== BENEFITS_GENERIC_SAVE_ERROR) return mapped;

  return fallback;
}

/**
 * Publishing (`saveBenefit` from Complete Setup) runs later than draft saving,
 * so the guidance points at Confirm and Publish rather than "try saving".
 */
export function describeBenefitsPublishError(error: unknown): BenefitsErrorCopy {
  if (error instanceof BenefitsActionError) {
    return { title: error.title, description: error.description };
  }

  const message = error instanceof Error ? error.message : String(error ?? "");

  if (
    /failed to fetch|networkerror|network error|network|load failed|offline|err_network/i.test(
      message,
    )
  ) {
    return BENEFITS_PUBLISH_NETWORK_ERROR;
  }

  if (/too large|payload|413|request entity/i.test(message)) {
    return BENEFITS_UPLOAD_TOO_LARGE_ERROR;
  }

  if (/plan id missing|no plan selected/i.test(message)) {
    return BENEFITS_MISSING_PLAN_ERROR;
  }

  if (/required|missing|not complete/i.test(message)) {
    return BENEFITS_REQUIRED_FIELDS_ERROR;
  }

  return BENEFITS_PUBLISH_ERROR;
}

export const BENEFITS_DISCARD_ERROR = BENEFITS_DISCARD_FAILED_ERROR;
export const BENEFITS_DELETE_ERROR = BENEFITS_DELETE_FAILED_ERROR;
