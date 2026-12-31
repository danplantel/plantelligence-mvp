import { defineConfig } from "vitest/config";

import baseConfig from "./vitest.config.mts";

/**
 * Vitest config scoped to the Documents surface.
 *
 * Reuses the default environment, aliases, setup file, and exclusions, but
 * narrows `include` to the Documents page/API/component/helper suites so
 * `pnpm test:documents` cannot pick up unrelated tests.
 */
const documentsTests = [
  "app/(dashboard)/documents/__tests__/page.test.tsx",
  "app/api/documents/__tests__/routes.test.ts",
  "components/pages/documents/components/__tests__/compliance-documents-upload.test.tsx",
  // Uploader review list: follow-up uploads append to already-staged rows
  "components/wizard/new-client-steps/sections/__tests__/documents-upload-section.test.tsx",
  "components/pages/documents/components/__tests__/document-edit-modal.test.tsx",
  "components/pages/documents/components/__tests__/document-preview-modal.test.tsx",
  "components/pages/documents/tabs/__tests__/document-list-tab.test.tsx",
  "components/pages/documents/tabs/__tests__/document-preview-tab.test.tsx",
  "components/pages/documents/views/__tests__/documents-calendar-view.test.tsx",
  "components/pages/documents/views/__tests__/documents-cards-view.test.tsx",
  "components/pages/documents/views/__tests__/documents-table-view.test.tsx",
  "lib/__tests__/compliance-document-utils.test.ts",
  // The nine-per-benefit-per-language cap: the rules, and the strip that shows them
  "lib/__tests__/document-capacity.test.ts",
  "components/pages/documents/components/__tests__/document-capacity-strip.test.tsx",
  // The advisor's .zip library: what a document/image uploader keeps for reuse
  "lib/__tests__/profile-library.test.ts",
  // Reading one .zip for both pickers ("2 Documents are present in this .zip")
  "lib/__tests__/zip-image-extract.test.ts",
  // Gemini naming: a PDF past the inline ceiling is left out of the request, and
  // a 413 still ends up naming the document instead of silently keeping its file name
  "app/api/gemini/suggest-name/__tests__/route.test.ts",
  // Text extraction: a PDF too large to inline is read from storage by its R2 key
  // (the whole PDF as the request body is what the host refused with 413)
  "app/api/extract-pdf-text/__tests__/route.test.ts",
  "lib/__tests__/gemini-suggest-doc-name.test.ts",
  "lib/__tests__/document-category.test.ts",
  "lib/__tests__/document-expirations.test.ts",
  "lib/__tests__/document-sort.test.ts",
  "lib/__tests__/notification-date-keys.test.ts",
  "lib/__tests__/portal-document-language.test.ts",
];

const baseTest = (baseConfig as { test?: Record<string, unknown> }).test ?? {};

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseTest,
    include: documentsTests,
  },
});
