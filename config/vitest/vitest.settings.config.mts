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
];

const baseTest = (baseConfig as { test?: Record<string, unknown> }).test ?? {};

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseTest,
    include: settingsTests,
  },
});
