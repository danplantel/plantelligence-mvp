/**
 * User-facing wording for Create Plan failures.
 *
 * Every message here answers three questions for the advisor:
 *   1. What went wrong?
 *   2. Is my work safe?
 *   3. What do I do next?
 *
 * Raw API/platform text ("Failed to save draft", "Request Entity Too Large",
 * "HTTP 413", or an empty response body) is never shown directly.
 */

export interface WizardErrorCopy {
  title: string;
  description: string;
}

/**
 * Vercel rejects serverless request bodies above ~4.5 MB. Keep a small safety
 * margin so the browser can stop the save and explain the problem before the
 * platform returns a bare 413 with no JSON body.
 */
export const WIZARD_SAVE_BODY_LIMIT_BYTES = 4_000_000;

export const WIZARD_UPLOAD_TOO_LARGE_ERROR: WizardErrorCopy = {
  title: "Uploads are too large to save",
  description:
    "The images in this plan exceed the server’s save limit (about 4 MB per save). Replace or remove the largest image — usually the Hero Banner Image — with a smaller file, then try again. Your changes are still here.",
};

const WIZARD_NETWORK_ERROR: WizardErrorCopy = {
  title: "Couldn’t reach the server",
  description:
    "Check your internet connection, then click Retry save. Your changes are still here.",
};

const WIZARD_SESSION_EXPIRED_ERROR: WizardErrorCopy = {
  title: "Your session has expired",
  description:
    "Sign in again, then click Retry save. Your changes are still here.",
};

const WIZARD_FORBIDDEN_ERROR: WizardErrorCopy = {
  title: "You don’t have access to save this plan",
  description:
    "Ask the plan owner or an administrator to grant access, then try saving again. Your changes are still here.",
};

const WIZARD_NOT_FOUND_ERROR: WizardErrorCopy = {
  title: "This draft could not be found",
  description:
    "It may have been deleted or published in another tab. Your current edits are still here — click Retry save to create a fresh draft.",
};

const WIZARD_RATE_LIMIT_ERROR: WizardErrorCopy = {
  title: "Too many save attempts",
  description:
    "Wait a few seconds, then click Retry save. Your changes are still here.",
};

const WIZARD_TIMEOUT_ERROR: WizardErrorCopy = {
  title: "The save timed out",
  description:
    "The server took too long to respond. Check your connection, then click Retry save. Your changes are still here.",
};

const WIZARD_SERVER_ERROR: WizardErrorCopy = {
  title: "The server couldn’t save your draft",
  description:
    "This is usually temporary. Wait a moment, then click Retry save. Your changes are still here.",
};

export const WIZARD_GENERIC_SAVE_ERROR: WizardErrorCopy = {
  title: "Your draft wasn’t saved",
  description:
    "We couldn’t save this change. Your edits are still here — check your connection, then click Retry save. If it keeps happening, remove a large image or contact support.",
};

export class WizardActionError extends Error {
  readonly title: string;
  readonly description: string;
  readonly status?: number;

  constructor(copy: WizardErrorCopy, status?: number) {
    super(copy.description);
    this.name = "WizardActionError";
    this.title = copy.title;
    this.description = copy.description;
    this.status = status;
  }
}

export function wizardActionErrorFromResponse(input: {
  status?: number;
  error?: string;
  details?: string;
}): WizardActionError {
  return new WizardActionError(
    describeWizardSaveError(input),
    input.status,
  );
}

export function wizardPayloadByteLength(body: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(body).length;
  }
  return body.length;
}

export function isWizardPayloadTooLarge(body: string): boolean {
  return wizardPayloadByteLength(body) > WIZARD_SAVE_BODY_LIMIT_BYTES;
}

export function wizardTooLargeError(): WizardActionError {
  return new WizardActionError(WIZARD_UPLOAD_TOO_LARGE_ERROR, 413);
}

/**
 * Turn a save-draft response/network failure into actionable copy.
 */
export function describeWizardSaveError(
  input: {
    status?: number;
    error?: string;
    details?: string;
    networkError?: unknown;
    payloadTooLarge?: boolean;
  } = {},
): WizardErrorCopy {
  if (input.payloadTooLarge || input.status === 413) {
    return WIZARD_UPLOAD_TOO_LARGE_ERROR;
  }

  const text = `${input.error ?? ""} ${input.details ?? ""}`.trim();

  if (
    input.networkError ||
    /failed to fetch|networkerror|network error|load failed|offline|err_network/i.test(
      text,
    )
  ) {
    return WIZARD_NETWORK_ERROR;
  }

  if (input.status === 401 || /unauthorized|session expired/i.test(text)) {
    return WIZARD_SESSION_EXPIRED_ERROR;
  }

  if (input.status === 403 || /forbidden|permission denied/i.test(text)) {
    return WIZARD_FORBIDDEN_ERROR;
  }

  if (input.status === 404 || /not found/i.test(text)) {
    return WIZARD_NOT_FOUND_ERROR;
  }

  if (input.status === 429 || /too many requests|rate limit/i.test(text)) {
    return WIZARD_RATE_LIMIT_ERROR;
  }

  if (
    input.status === 408 ||
    input.status === 504 ||
    /timed out|timeout/i.test(text)
  ) {
    return WIZARD_TIMEOUT_ERROR;
  }

  if (input.status && input.status >= 500) {
    return WIZARD_SERVER_ERROR;
  }

  return WIZARD_GENERIC_SAVE_ERROR;
}

/**
 * Map an error thrown by store actions (saveAsDraft, nextStep, etc.) to copy.
 */
export function describeWizardActionError(
  error: unknown,
  fallback: WizardErrorCopy = WIZARD_GENERIC_SAVE_ERROR,
): WizardErrorCopy {
  if (error instanceof WizardActionError) {
    return { title: error.title, description: error.description };
  }

  const message = error instanceof Error ? error.message : String(error ?? "");
  if (
    /failed to fetch|networkerror|network error|load failed|offline|err_network/i.test(
      message,
    )
  ) {
    return WIZARD_NETWORK_ERROR;
  }
  if (/too large|payload|413|request entity/i.test(message)) {
    return WIZARD_UPLOAD_TOO_LARGE_ERROR;
  }
  if (/not complete|required|missing/i.test(message)) {
    return {
      title: "Some required steps aren’t complete",
      description:
        "Go back through the highlighted steps, finish the missing details, then try again. Your plan is still here.",
    };
  }
  return fallback;
}

/**
 * Publishing runs later than draft saving, so the guidance points at the
 * complete-then-retry path rather than "Retry save".
 */
export function describeWizardPublishError(error: unknown): WizardErrorCopy {
  if (error instanceof WizardActionError) {
    return { title: error.title, description: error.description };
  }

  const message = error instanceof Error ? error.message : String(error ?? "");

  if (
    /not complete|required|missing/i.test(message) ||
    /step \d+ is not complete/i.test(message)
  ) {
    return {
      title: "Some required steps aren’t complete",
      description:
        "Go back through the highlighted steps, finish the missing details, then click Complete Setup again. Your plan is still here.",
    };
  }

  if (
    /failed to fetch|networkerror|network error|load failed|offline|err_network/i.test(
      message,
    )
  ) {
    return {
      title: "Couldn’t reach the server",
      description:
        "Check your internet connection, then click Complete Setup again. Your plan is still here.",
    };
  }

  if (/too large|payload|413|request entity/i.test(message)) {
    return WIZARD_UPLOAD_TOO_LARGE_ERROR;
  }

  return {
    title: "Your plan couldn’t be published",
    description:
      "Your plan is still here. Click Complete Setup to try again. If it keeps failing, review the required steps or contact support.",
  };
}
