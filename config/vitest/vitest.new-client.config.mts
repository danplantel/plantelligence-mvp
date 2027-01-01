import { defineConfig } from "vitest/config";

import baseConfig from "./vitest.config.mts";

/**
 * Vitest config scoped to Create Plan (`/new-client`).
 *
 * Reuses the default environment, aliases, setup file, and exclusions, but
 * narrows `include` so `pnpm test:new-client` cannot pick up unrelated tests.
 */
const newClientTests = [
  // Page orchestration
  "app/(dashboard)/new-client/__tests__/page.test.tsx",
  // The automatic write's own rules (quiet period, latch, manual saveNow)
  "hooks/__tests__/use-autosave.test.tsx",
  // Resume / ownership helpers
  "lib/__tests__/new-client-wizard-resume.test.ts",
  // Draft persistence API
  "app/api/new-client-wizard/save-draft/__tests__/route.test.ts",
  // Step validation (v2)
  "lib/__tests__/new-client-wizard-validation-v2.test.ts",
  // Friendly save/publish error copy (413, network, auth, server)
  "lib/__tests__/new-client-wizard-errors.test.ts",
  // Save payload sanitisation (duplicate image copies, 413 prevention)
  "lib/__tests__/new-client-wizard-payload.test.ts",
  // Store internals (serializer, transition flag, saveAsDraft)
  "lib/__tests__/new-client-wizard-store.test.ts",
  // Wizard chrome (footer bar, gates, validation UX, duplicate dialog)
  "components/wizard/__tests__/new-client-wizard.test.tsx",
  // Hero Banner / brand image crop editor (preview stability across canvas measurement)
  "components/ui/__tests__/simple-image-editor-modal.test.tsx",
  // The upload card's busy overlay: it covers the inline preview while R2 uploads
  "components/ui/__tests__/brand-image-upload.test.tsx",
  // Brand Images slots (including the Employee Resources Header's 8:3 crop guide)
  "components/wizard/steps/__tests__/brand-images-section.test.tsx",
  // Brand-image utilities (hero/thumbnail crops, URL resolution)
  "components/wizard/new-client-steps/sections/utils/__tests__/utils.test.ts",
  // The theme picker's example cards carry their own theme's shape and fonts
  "components/wizard/new-client-steps/sections/__tests__/typography-section.test.tsx",
  // Step 1 — company basics / branding
  "components/wizard/new-client-steps/__tests__/step-1-company-basics.test.tsx",
  // Step 3 — key-contact slide routing
  "components/wizard/new-client-steps/__tests__/step-3-key-contacts.test.tsx",
  // A contact editor starts with NO call-to-action selected — ticking the box must
  // not pre-pick "Schedule Appt." on a card nobody gave a button to
  "lib/__tests__/contact-cta.test.ts",
  // The shared contact form (Step 3 Edit Panel + portal team panel) — its Contact
  // Form CTA carries the participant "Topic of Interest" builder, not a URL box
  "components/contacts/__tests__/key-contacts-editor.test.tsx",
  // Step 4 — compliance documents
  "components/wizard/new-client-steps/__tests__/step-4-compliance-documents.test.tsx",
  // Step 5 — footer disclosure
  "components/wizard/new-client-steps/__tests__/step-5-disclaimer.test.tsx",
  // Session lifecycle APIs (session, load-draft, list-drafts, delete-draft, cleanup)
  "app/api/new-client-wizard/__tests__/session-lifecycle.test.ts",
  // Publish API guards (complete-v2)
  "app/api/new-client-wizard/complete-v2/__tests__/route.test.ts",
];

const baseTest = (baseConfig as { test?: Record<string, unknown> }).test ?? {};

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseTest,
    include: newClientTests,
  },
});
