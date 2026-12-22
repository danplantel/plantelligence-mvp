import { defineConfig } from "vitest/config";

import baseConfig from "./vitest.config.mts";

/**
 * Vitest config scoped to Create Benefit (`/new-benefits`).
 *
 * Reuses the default environment, aliases, setup file, and exclusions, but
 * narrows `include` so `pnpm test:create-benefit` cannot pick up unrelated
 * tests.
 */
const createBenefitTests = [
  // The page shell and its step-validation gate
  "app/(dashboard)/new-benefits/__tests__/page.test.tsx",
  // The shared wizard steps, driven by the Create flow
  "components/wizard/benefits-steps/__tests__/step-1.test.tsx",
  "components/wizard/benefits-steps/__tests__/step-3.test.tsx",
  "components/wizard/benefits-steps/__tests__/step-4.test.tsx",
  "components/wizard/benefits-steps/__tests__/step-5.test.tsx",
  // Step 5 with the REAL editor: the "Edit Disclosure" heading, and the radio
  // round trip that used to erase a category's custom copy
  "components/wizard/benefits-steps/__tests__/step-5-edit-disclosure.test.tsx",
  // Step 2's phone frame: the status/home-indicator strips and the device height
  "components/wizard/benefits-steps/__tests__/mobile-preview-frame.test.tsx",
  // Step 3's invite surface
  "components/pages/benefits/__tests__/invite-collaborator-dialog.test.tsx",
  // Step 1 → Messaging's seed copy: the plan sponsor's headline, per-category message
  "lib/__tests__/benefit-messaging-defaults.test.ts",
  // The draft signature the leave guard and autosave compare
  "lib/__tests__/benefits-wizard-dirty.test.ts",
  // The step writes' shared status that drives the header pill
  "lib/__tests__/benefits-save-status.test.ts",
  // The shared actionable error copy for save/publish/action failures
  "lib/__tests__/benefits-errors.test.ts",
  // Payload sanitization + R2 upload helpers that keep Benefit saves under the body limit
  "lib/__tests__/benefits-payload.test.ts",
];

const baseTest = (baseConfig as { test?: Record<string, unknown> }).test ?? {};

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseTest,
    include: createBenefitTests,
  },
});
