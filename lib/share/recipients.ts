/**
 * Recipient parsing for the dialog's "Send to" field.
 *
 * Advisors paste addresses separated by commas, semicolons, spaces or newlines.
 * The parser trims, de-duplicates case-insensitively, keeps valid addresses and
 * reports the rest so the compose links and draft API can explain what they
 * refused instead of silently dropping someone.
 */

export const MAX_SHARE_RECIPIENTS = 25;

export interface ParsedRecipients {
  recipients: string[];
  invalid: string[];
  /** True when the list was longer than MAX_SHARE_RECIPIENTS before the cap. */
  truncated: boolean;
}

/** Pragmatic address test: one @, a dot in the domain, no whitespace. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function parseRecipients(
  input: string | string[] | null | undefined,
): ParsedRecipients {
  const rawValues = Array.isArray(input) ? input : [input ?? ""];
  const candidates = rawValues
    .flatMap((value) => String(value).split(/[\s,;]+/g))
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

  const seen = new Set<string>();
  const recipients: string[] = [];
  const invalid: string[] = [];
  let truncated = false;

  for (const candidate of candidates) {
    const normalized = candidate.toLowerCase();
    if (!EMAIL_PATTERN.test(candidate)) {
      if (!invalid.includes(candidate)) invalid.push(candidate);
      continue;
    }
    if (seen.has(normalized)) continue;
    seen.add(normalized);

    if (recipients.length >= MAX_SHARE_RECIPIENTS) {
      truncated = true;
      continue;
    }
    recipients.push(candidate);
  }

  return { recipients, invalid, truncated };
}
