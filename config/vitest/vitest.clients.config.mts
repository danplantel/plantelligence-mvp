import { defineConfig } from "vitest/config";

import baseConfig from "./vitest.config.mts";

/**
 * Vitest config scoped to the All Plans (View Clients) surface.
 *
 * Reuses the default environment, aliases, setup file, and exclusions, but
 * narrows `include` so `pnpm test:clients` cannot pick up unrelated tests.
 */
const clientsTests = [
  // All Plans page orchestration
  "app/(dashboard)/clients/__tests__/page.test.tsx",
  // Real search debounce (this file does not mock usehooks-ts)
  "app/(dashboard)/clients/__tests__/page.debounce.test.tsx",
  // Plan logo contrast plate: pixel classification and the tile that draws it
  "lib/__tests__/logo-contrast.test.ts",
  "components/ui/__tests__/plan-logo.test.tsx",
  // The same contrast plate, for the company / contact logos in the editors
  "components/ui/__tests__/contrast-logo.test.tsx",
  // GET /api/clients contract (scoping, table projection, filters, paging)
  "app/api/clients/__tests__/route.test.ts",
  // DELETE /api/clients/[id] authorization and cleanup
  "app/api/clients/[id]/__tests__/route.test.ts",
];

const baseTest = (baseConfig as { test?: Record<string, unknown> }).test ?? {};

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseTest,
    include: clientsTests,
  },
});
