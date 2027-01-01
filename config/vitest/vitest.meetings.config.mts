import { defineConfig } from "vitest/config";

import baseConfig from "./vitest.config.mts";

/**
 * Vitest config scoped to the Meetings surface.
 *
 * Reuses the default environment, aliases, setup file, and exclusions, but
 * narrows `include` to the Meetings suites so `pnpm test:meetings` cannot pick
 * up unrelated tests:
 *  - the page shell
 *  - the API routes (including reminders and custom meeting types)
 *  - the shared meeting/date helpers and stores
 *  - the calendar, day drawer, and plan-scoped schedule form
 */
const meetingsTests = [
  "app/(dashboard)/communications/meetings/__tests__/page.test.tsx",
  "app/api/meetings/__tests__/routes.test.ts",
  // Copy for Email / Copy for Calendar Invite (meeting share)
  "lib/share/__tests__/share-content.test.ts",
  "lib/share/__tests__/share-ics.test.ts",
  "lib/share/__tests__/share-clipboard.test.ts",
  "lib/share/__tests__/share-recipients.test.ts",
  "lib/share/__tests__/share-contacts.test.ts",
  "lib/share/__tests__/share-outlook.test.ts",
  "lib/share/__tests__/share-gmail.test.ts",
  // Preview links are re-homed onto the running origin (dev/localhost)
  "lib/share/__tests__/share-preview-links.test.ts",
  "lib/marketing/__tests__/flyer-asset-preview.test.ts",
  // Mailbox OAuth draft integration
  "lib/mailbox/__tests__/mailbox-crypto.test.ts",
  "lib/mailbox/__tests__/mailbox-drafts.test.ts",
  "lib/mailbox/__tests__/mailbox-providers.test.ts",
  // One mailbox per advisor: the store drops the other provider, and the shared
  // "Connect email providers" panel closes the other toggle
  "lib/mailbox/__tests__/mailbox-store.test.ts",
  "components/settings/__tests__/email-providers-section.test.tsx",
  "components/share/__tests__/share-meeting-dialog.test.tsx",
  "lib/__tests__/meeting-reminders.test.ts",
  "lib/__tests__/meeting-status.test.ts",
  "lib/__tests__/meeting-schedule-shared.test.ts",
  "lib/__tests__/date-schedule-day.test.ts",
  "lib/__tests__/meeting-start-at.test.ts",
  "lib/__tests__/meeting-display.test.ts",
  "lib/__tests__/meeting-store.test.ts",
  "lib/__tests__/meeting-debug-store.test.ts",
  "components/meetings/__tests__/meetings-calendar-view.test.tsx",
  "components/meetings/__tests__/meeting-day-drawer.test.tsx",
  "components/meetings/__tests__/plan-meeting-schedule-form.test.tsx",
];

const baseTest = (baseConfig as { test?: Record<string, unknown> }).test ?? {};

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseTest,
    include: meetingsTests,
  },
});
