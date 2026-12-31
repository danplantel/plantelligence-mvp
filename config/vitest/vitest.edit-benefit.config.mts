import { defineConfig } from "vitest/config";

import baseConfig from "./vitest.config.mts";

/**
 * Vitest config scoped to Edit Benefit.
 *
 * Covers the route gate, the editor, and the benefit-category API the editor
 * reads and writes. Reuses the default environment, aliases, setup file, and
 * exclusions, but narrows `include` so `pnpm test:edit-benefit` cannot pick up
 * unrelated tests.
 */
const editBenefitTests = [
  // The access gate and slug decoding
  "app/(dashboard)/edit-benefit/[planId]/[category]/__tests__/page.test.tsx",
  // Hydration, tabs, Custom name, save/delete, portal link, preview layout
  "components/pages/benefits/__tests__/benefit-edit-page.test.tsx",
  // The Preview tab: editor auto-open, modes, logo/brand/typography
  "components/pages/benefits/__tests__/edit-benefit-preview-section.test.tsx",
  // The Preview's labelled edit buttons — the portal's own pills, per region
  "components/wizard/benefits-steps/__tests__/benefit-portal-preview.test.tsx",
  // The phone frame that tab shares with wizard Step 2: safe-area strips, height
  "components/wizard/benefits-steps/__tests__/mobile-preview-frame.test.tsx",
  // The shared wizard steps the Edit page renders per tab
  "components/wizard/benefits-steps/__tests__/step-1.test.tsx",
  "components/wizard/benefits-steps/__tests__/step-3.test.tsx",
  "components/wizard/benefits-steps/__tests__/step-4.test.tsx",
  "components/wizard/benefits-steps/__tests__/step-5.test.tsx",
  // Step 5 with the REAL editor: the "Edit Disclosure" heading, and the radio
  // round trip that used to erase a category's custom copy
  "components/wizard/benefits-steps/__tests__/step-5-edit-disclosure.test.tsx",
  // The editor panel itself: Section 4's Account Access fields and Section 5's
  // video / default-image controls
  "components/wizard/benefits-steps/__tests__/benefits-editor-panel.test.tsx",
  // Section 4's card layout control: reorder, single primary, left/right edge
  "components/wizard/benefits-steps/__tests__/help-card-layout-editor.test.tsx",
  // The Quick Answers board: a hidden topic assigned to a section stays there
  "components/wizard/benefits-steps/__tests__/quick-answers-builder.test.tsx",
  // "Edit card text": a saved title/step is shown when the dialog is reopened
  "components/wizard/benefits-steps/__tests__/topic-text-edit-dialog.test.tsx",
  // The same editor reached from a Card Layout row: Save awaits the write, so a
  // quick reopen never shows the old copy
  "components/wizard/benefits-steps/__tests__/help-card-layout-text.test.tsx",
  // Library slugs ("Add from the library") become real Topic ids before the write
  "lib/topics/__tests__/board-server.test.ts",
  // The assistant's plan read: two queries, published locations only, hidden slugs
  "lib/topics/__tests__/assistant-server.test.ts",
  // The write plan: a demoted card returns to the section it came from
  "lib/topics/__tests__/board.test.ts",
  // The Key Contact Image control both Editing Panels host (Section 2 Branding)
  "components/wizard/shared/__tests__/key-contact-image-card.test.tsx",
  // Step 1 → Messaging's seed copy: the plan sponsor's headline, per-category message
  "lib/__tests__/benefit-messaging-defaults.test.ts",
  // The draft signature the autosave compares (ignores load-time bookkeeping)
  "lib/__tests__/benefits-wizard-dirty.test.ts",
  // Contacts-tab invite surface
  "components/pages/benefits/__tests__/invite-collaborator-dialog.test.tsx",
  // GET/PUT/DELETE /api/clients/[id]/benefits/[category]
  "app/api/clients/[id]/benefits/[category]/__tests__/route.test.ts",
];

const baseTest = (baseConfig as { test?: Record<string, unknown> }).test ?? {};

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseTest,
    include: editBenefitTests,
  },
});
