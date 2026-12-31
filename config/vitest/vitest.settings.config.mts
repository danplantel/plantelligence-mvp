import { defineConfig } from "vitest/config";

import baseConfig from "./vitest.config.mts";

/**
 * Vitest config scoped to the Settings surface.
 *
 * Reuses the default environment, aliases, setup file, and exclusions, but
 * narrows `include` to the Settings page and its section suites so
 * `pnpm test:settings` cannot pick up unrelated tests.
 */
const settingsTests = [
  // Settings page orchestration
  "app/(dashboard)/settings/__tests__/page.test.tsx",

  // People & Access — the Team card's status badge: accent-blue Active tick,
  // yellow Invited clock
  "components/pages/settings/__tests__/team-status-badge.test.tsx",

  // Branding objects: adopting a borrowed image into the plan, and releasing the
  // advisor's own background only when nothing still points at it
  "lib/__tests__/branding-rehome.test.ts",
  "app/api/r2/release/__tests__/route.test.ts",
  // The R2 image proxy: a plan-scoped branding key whose plan has been deleted is
  // still the organization's own asset (it used to 403 and render "Image unavailable")
  "app/api/r2/object/__tests__/route.test.ts",
  // Large documents: 3 MB slices over the same-origin relay, assembled server-side
  // (a single request is refused by the platform above ~4.5 MB and the bucket's
  // CORS policy blocks a direct PUT)
  "app/api/r2/upload-chunked/__tests__/route.test.ts",
  "lib/__tests__/upload-to-r2.test.ts",
];

const baseTest = (baseConfig as { test?: Record<string, unknown> }).test ?? {};

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseTest,
    include: settingsTests,
  },
});
