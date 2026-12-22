import { defineConfig } from "vitest/config";

import baseConfig from "./vitest.config.mts";

/**
 * Vitest config scoped to the app chrome.
 *
 * Reuses the default environment, aliases, setup file, and exclusions, but
 * narrows `include` to the Header and Sidebar suites so
 * `pnpm test:header-sidebar` cannot pick up unrelated tests.
 */
const headerSidebarTests = [
  "components/layout/__tests__/header.test.tsx",
  // The coloured autosave pill portalled into the header beside the actions
  "components/layout/__tests__/save-status-badge.test.tsx",
  // The shared "portal a status into the header node" wrapper
  "components/layout/__tests__/header-save-status.test.tsx",
  // The toast-based autosave status used by Create/Edit Client and Benefit
  "components/layout/__tests__/save-status-toast.test.tsx",
  // The Portal panels' provider saveState → shared autosave toast mapping
  "lib/__tests__/portal-save-status.test.ts",
  // The Video wizard's local-draft state → header pill mapping
  "lib/__tests__/video-wizard-save-status.test.ts",
  // The bell's feed, folded by message type (Team / Meetings / Documents)
  "components/layout/__tests__/notifications-menu.test.tsx",
  "components/layout/__tests__/sidebar.test.tsx",
  // Sidebar destinations are real anchors (not router.push buttons)
  "components/ui/__tests__/nav-item.test.tsx",
  // Route-level chrome selection and the onboarding → dashboard hook-order fix
  "components/layout/__tests__/layout-client.test.tsx",
];

const baseTest = (baseConfig as { test?: Record<string, unknown> }).test ?? {};

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseTest,
    include: headerSidebarTests,
  },
});
