/**
 * Company-name limits shared by every Create/Edit Client entry point.
 *
 * The dashboard header reserves a fixed-width title column so a long plan name
 * truncates instead of pushing the portalled tab strip sideways. The same cap
 * also keeps names manageable in plan pickers, cards, and portal headings.
 */
export const COMPANY_NAME_MAX_LENGTH = 65;

export const COMPANY_NAME_TOO_LONG_MESSAGE = `Company name must be ${COMPANY_NAME_MAX_LENGTH} characters or fewer`;

/** Trim a pasted or typed company name to the shared maximum. */
export function clampCompanyName(value: string): string {
  return value.slice(0, COMPANY_NAME_MAX_LENGTH);
}

export function isCompanyNameWithinLimit(value: string): boolean {
  return value.trim().length <= COMPANY_NAME_MAX_LENGTH;
}
