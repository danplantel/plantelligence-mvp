# Edit Benefit Testing

This document is the test inventory for the Edit Benefit feature: the route gate at [`app/(dashboard)/edit-benefit/[planId]/[category]/page.tsx`](<../../app/(dashboard)/edit-benefit/[planId]/[category]/page.tsx:10>), the editor at [`BenefitEditPage`](../../components/pages/benefits/benefit-edit-page.tsx:95), and the benefit-category API the editor reads and writes.

The route is deliberately small. It decides between the restricted notice, a loading frame and the editor. The editor owns hydration, tabs, the Custom benefit name, save/delete, the portal link and the preview layout. The API owns the row, the legacy mirror and the purge contract.

## Summary

- **Unit tests:** 339 passing across 21 files.
  - route gate: 26
  - editor: 43
  - Preview tab (`EditBenefitPreviewSection`): 17
  - shared Step 1: 23
  - shared Step 3 (Contacts tab): 23
  - shared Step 4 (Documents tab): 24
  - shared Step 5 (Disclaimers tab): 19 + disclosure editor 4
  - `InviteCollaboratorDialog`: 19
  - benefit-category API: 21
  - Editing Panel sections (Account Access, card layout, Quick Answers board): 20 + 14 + 9
  - Mobile preview frame: 2
  - Key Contact Image card: 5
  - Quick Answers board / assistant plan reads (`lib/topics`): 20 + 5 + 7
  - Messaging seed copy (`lib/benefit-messaging-defaults.ts`): 11
- **E2E:** none dedicated; the route/editor have no Playwright spec yet.
- **Runner:** Vitest + React Testing Library + jsdom.
- **Scoped scripts:** `pnpm test:edit-benefit`, `pnpm test:edit-benefit:watch`, `pnpm test:edit-benefit:coverage`.

**Save failures, upload size and toast placement.** Brand images are uploaded to R2 when they change (Step 1 / the Editor Panel) and `saveBenefit()` uploads any remaining inline data URLs before building its payload. `sanitizeBenefitsPayloadForSave()` strips duplicate preview/original copies and enforces a 4 MB safety budget, while draft auto-save omits still-inline images so the previous saved asset stays untouched. `describeBenefitsActionError` / `BENEFITS_GENERIC_SAVE_ERROR` give Edit Benefit's autosave a structured title + description (including the 413 instruction), and SaveStatusToast uses the global Sonner toaster (`top: 5.75rem`), so Saving/autosave toasts sit about 20 px below the header here too.

## Running these tests

```bash
pnpm test:edit-benefit           # route + editor + preview + steps + API (339 tests)
pnpm test:edit-benefit:watch     # watch mode
pnpm test:edit-benefit:coverage  # suite + V8 coverage
```

These are backed by [`config/vitest/vitest.edit-benefit.config.mts`](../../config/vitest/vitest.edit-benefit.config.mts) and [`scripts/tests/run-edit-benefit-tests.mjs`](../../scripts/tests/run-edit-benefit-tests.mjs), which list the twenty-one suites explicitly so the command cannot pick up unrelated tests.

All tests:

```bash
pnpm test
pnpm test:watch
pnpm test:coverage
```

## Test inventory

| #   | Suite                                                                       | Tests | Focus                                                                              |
| --- | --------------------------------------------------------------------------- | ----: | ---------------------------------------------------------------------------------- |
| 1   | `app/(dashboard)/edit-benefit/[planId]/[category]/__tests__/page.test.tsx`  |    26 | Params, slug decoding, access lookup, loading/denied/allowed, extra gate cases     |
| 2   | `components/pages/benefits/__tests__/benefit-edit-page.test.tsx`            |    43 | Hydration/chrome, tabs, Custom name, save, delete, portal link, preview layout     |
| 3   | `components/pages/benefits/__tests__/edit-benefit-preview-section.test.tsx` |    17 | Editor auto-open/toggle, header events, desktop/mobile, plan fallback, typography  |
| 4   | `components/wizard/benefits-steps/__tests__/step-1.test.tsx`                |    23 | Plan gate, edit-mode picker hiding, messaging seeds, signature, primary contact, R2 branding uploads |
| 5   | `components/wizard/benefits-steps/__tests__/step-3.test.tsx`                |    23 | Contact roster/cap/writes, collaborators, the contacts preview                     |
| 6   | `components/wizard/benefits-steps/__tests__/step-4.test.tsx`                |    24 | Document load/merge, the List tab's count, category-implied documents (no per-document category), filters, upload, delete branches, inline edit, reorder, sort |
| 7   | `components/wizard/benefits-steps/__tests__/step-5.test.tsx`                |    19 | Disclosure seeding, category mapping, debounced saves, apply-all, timer cleanup    |
| 8   | `components/pages/benefits/__tests__/invite-collaborator-dialog.test.tsx`   |    19 | Scope chips, submit payload, domain suggestion, existing search, toast branches    |
| 9   | `app/api/clients/[id]/benefits/[category]/__tests__/route.test.ts`          |    21 | GET/PUT/DELETE auth, updateOnly, R2 signing, soft-disable, purge, dual-write, 500s |
| 10  | `components/wizard/shared/__tests__/key-contact-image-card.test.tsx`        |     5 | Key Contact Image: headshot shown while empty, chosen image, Remove, gallery pick |
| 11  | `components/wizard/benefits-steps/__tests__/benefits-editor-panel.test.tsx` |    20 | Section 6 Account Access fields, portal header button, video / default-image controls |
| 12  | `components/wizard/benefits-steps/__tests__/help-card-layout-editor.test.tsx` |  14 | Section 4 card layout: reorder, single primary, left/right edge                    |
| 13  | `components/wizard/benefits-steps/__tests__/quick-answers-builder.test.tsx` |     9 | Quick Answers board: hidden topics, Featured capacity, demote-on-promote writes    |
| 14  | `lib/topics/__tests__/board.test.ts`                                        |    20 | The board write plan: a demoted card returns to the section it came from           |
| 15  | `lib/topics/__tests__/board-server.test.ts`                                 |     5 | Library slugs become real Topic ids before the write                               |
| 16  | `lib/topics/__tests__/assistant-server.test.ts`                             |     7 | The assistant's plan read: two queries, published locations only, hidden slugs     |
| 17  | `lib/__tests__/benefit-messaging-defaults.test.ts`                          |    11 | Step 1 → Messaging seeds: plan-sponsor headline, category-aware message, 35/450 caps |

### Messaging defaults (Step 1 → Branding)

The Intro Headline and Intro Message are what a participant reads in the hub hero.
The seeds are shared with the Create flow and live in
[`lib/benefit-messaging-defaults.ts`](../../lib/benefit-messaging-defaults.ts:1):
the headline names the plan sponsor (not the advisor's firm — it used to switch to
the advisor's `organizationName` whenever the category was one of their Settings →
service categories), and the message is written for the benefit being edited instead
of the single retirement paragraph every hub used to receive.

### Key Contact Image (Section 2 Branding)

The welcome banner's circular portrait is the plan's `heroPortraitImage`. The
field is an OVERRIDE: empty means "the key contact headshot", and the headshot is
drawn in the card (and shown by the banner) without ever being written into the
field. Uploads go to R2 under `key-contact-image/`; Remove writes `""`, which the
PUT stores as `null`. Because the banner is the plan's, Step 2 writes the value
straight through to `PUT /api/clients/[id]` rather than waiting for Finish — the
same pattern Step 2 already uses for the help cards.

## Route gate inventory

### `app/(dashboard)/edit-benefit/[planId]/[category]/__tests__/page.test.tsx`

The real [`slugToCategory`](../../lib/benefit-category-slug.ts:38) is used; `usePlanAccess`, `BenefitEditPage` and `NoAccessNotice` are mocked.

**Access lookup**

- calls `usePlanAccess({ planId, category, permission: "create_benefits", level: "view" })`
- passes the route plan id unchanged
- passes empty strings for non-string params
- passes an empty plan id when `planId` is missing
- keeps an empty `requestedCategory` from a denial
- recomputes the lookup input when the params change

**Slug decoding**

- `retirement` → `Retirement`
- `group-health` → `Group Health`
- `group-life` → `Group Life`
- `company-plan-sponsor` → `Company / Plan Sponsor`
- uppercase slugs resolve case-insensitively
- percent-encoded slugs decode
- a decoded literal slash is passed through unchanged
- unknown slugs pass through unchanged
- the decoded label reaches `BenefitEditPage`

**Loading**

- renders **Checking your access…**
- renders neither the editor nor the refusal

**Denied**

- passes `message`, `reason`, `planId`, organization, plan name, category, assigned categories and owner
- prefers the denial's `requestedCategory`
- falls back to the URL category when the denial names none
- defaults the context fields when the denial is absent
- never renders the editor

**Allowed**

- renders the editor with decoded props
- renders no refusal or spinner
- an unknown status falls through to the editor

## Editor inventory

### `components/pages/benefits/__tests__/benefit-edit-page.test.tsx`

The wizard store, steps, preview, delete dialog, save/purge helpers, router and page-title context are mocked.

**Hydration and chrome (11)**

- rehydrates once and seeds Step 1 with the route plan/category
- preserves an existing draft title
- shows **Loading benefit...** until hydration finishes
- sets the title and `Plan - Category` subtitle
- clears the subtitle on unmount
- cancellation: unmount before hydration → no store write
- portals the tab bar into `#header-tabs-portal`
- falls back to an inline tab bar without the target
- `?tab=documents` opens Documents; unknown tabs are ignored
- registers the comment surface

**Tabs (3)**

- Branding renders a visible Step 1 in edit mode
- other tabs keep a hidden Step 1 mounted
- Contacts, Documents, Disclosures and Preview each render their section (there is
  no FAQs tab: a hub answers questions with its Quick Answers placements)

**Custom name (7)**

- field appears only for the Custom hub
- hidden for standard categories
- prefills from the draft
- falls back to the persisted row's title
- treats the storage label as no name
- every edit writes `benefitTitle` to the store and updates the counter
- `maxLength` is 35

**Autosave (9)**

- needs a plan id before it writes anything
- writes an edit by itself, with no Save button
- reports a successful write as an "All changes saved" toast
- reports a failed or thrown automatic write as a persistent error toast
- keeps an explicit Save while the Glance Card is missing, with a paused toast explaining why
- disables Cancel while a write is in flight (with a "Saving…" toast)
- re-asserts the Custom name and patches the Browse Benefits cache after a write
- does not write an empty Custom name over the saved one

**Save (8)**

- missing plan id → **Plan ID missing. Cannot save benefit.**
- success → **Benefit saved successfully!** and **Saved**
- **Saved** resets after 2.5s
- `{ success: false }` → error toast with description and 5s duration
- a thrown request → error toast
- both footer buttons disabled while saving
- Custom name is re-asserted and the `/api/benefits` cache is patched for the matching plan/category only
- a blank Custom name is not written

**Delete (7)**

- disabled until hydration
- opens the type-to-confirm dialog with the display category
- confirm unlocks after **delete benefit** is typed and performs purge + forget + cache invalidation + toast + navigation
- failure toast keeps the editor
- closing clears the typed phrase
- Custom hub is named by the advisor's name
- no plan id returns early without a request

**Portal link (4)**

- category portal page with the Comments rail
- Custom name slug
- legacy `wellness-programs` for an unnamed hub
- plan id fallback when the plan has no slug

**Preview layout (2)**

- `step5EditorStateChange { isOpen: true }` aligns the tab strip to the editor
- closing restores the centered strip

## API inventory

### `app/api/clients/[id]/benefits/[category]/__tests__/route.test.ts`

**GET**

- `401` without a session
- `404` when the plan does not resolve
- `403` when plan access is denied
- returns `benefit: null` when no row exists
- signs a stored `planVideo` when R2 is configured

**PUT**

- `403` when the caller may view but not edit
- `?updateOnly=1` skips when no row exists and returns `skipped: true`
- `?updateOnly=1` updates an existing row
- writes `isEnabled: false` and mirrors the rows into `employeePortalPreview`
- `500` when the upsert fails

**DELETE**

- default soft-disables via `updateMany`
- `?purge=1` hard-deletes, deletes the category's comment threads, removes collaborator scope and filters the legacy mirror
- a failed access cleanup is non-fatal and still returns success
- `500` when the delete fails

## Manual checklist

### 1. Route and category segment

- [ ] `/edit-benefit/plan-1/retirement` opens the Retirement editor.
- [ ] `group-health`, `group-life` and `company-plan-sponsor` resolve to their labels.
- [ ] An uppercase segment resolves to the same category.
- [ ] An unknown segment is passed through rather than failing the route.
- [ ] While the access lookup is in flight, **Checking your access…** is shown and no editor appears.
- [ ] A refused plan/section shows the notice with the organization, plan and section.
- [ ] The notice offers **Go to {covered section}** when another section is covered.
- [ ] An allowed viewer reaches the editor with the right plan/category.
- [ ] A missing `planId` stays in loading rather than flashing a refusal.

### 2. Editor hydration and chrome

- [ ] The page shows **Loading benefit...** until the persisted draft is rehydrated.
- [ ] The title is **Edit Benefit** and the subtitle is `Plan - Category`.
- [ ] The tab bar renders in the fixed header.
- [ ] Refreshing the page keeps the same plan/category and active tab.
- [ ] The Custom hub shows the advisor's name, not the storage label.

### 3. Tabs and sections

- [ ] Branding shows Step 1's accordions.
- [ ] Contacts shows only the support team.
- [ ] There is no FAQs tab — questions are answered by the hub's Quick Answers.
- [ ] Documents shows its own section.
- [ ] Disclosures shows the disclosure editor.
- [ ] Preview shows the portal preview and the inline editing panel.
- [ ] Switching tabs keeps the same populated store.

### 4. Custom benefit name

- [ ] The name field appears only for the Custom hub.
- [ ] It prefills from the draft, then the stored row.
- [ ] The 35-character cap is enforced and counted.
- [ ] Saving re-asserts the typed name and Browse Benefits shows the rename without a reload.

### 5. Save, delete and portal

- [ ] Save without a plan id reports the error and writes nothing.
- [ ] A successful save shows **Saved** for 2.5 seconds.
- [ ] A failed save reports the error and keeps the editor.
- [ ] Delete requires typing **delete benefit**.
- [ ] Delete removes the row, the draft and the category's comments, then returns to `/benefits`.
- [ ] A failed delete reports the error and keeps the editor.
- [ ] Open Portal uses the plan slug/id and the category's segment, with the Comments rail.
- [ ] An unnamed Custom hub opens the legacy `wellness-programs` segment.

## Known gaps

1. **The real `usePlanAccess` fetch is not exercised.** The route suite mocks the hook; its abort/lookup-failure behavior belongs to the hook's own coverage.
2. **The real `NoAccessNotice` actions are not clicked.** The stub verifies props; “Go to section” and “Message Organization” are outside this route's suite.
3. **`BenefitsEditorPanel` internals are stubbed.** `EditBenefitPreviewSection` is covered, but the panel's field wiring, validation scroll targets, image editing and help-card editor are not driven here.
4. **The API suite mocks `resolveClient`'s dependencies**, so the portal/dev-loopback and inline-image R2 branches are not exercised here.
5. **No E2E.** The route segment, access cookie and editor requests are not proven together in a browser.

## Future coverage

### Editor and subcomponents

- `BenefitsEditorPanel` field wiring, validation scroll targets, image editing and help-card editing
- the 2.5s `Saved` timer cleanup on unmount (currently not cleared)

### API

- portal (`forPortal=1`) and local-dev-loopback branches
- R2 upload for inline benefit images
- partial-update semantics for every omitted field
- the dual-write failure path (non-fatal)

### E2E (Playwright)

A future `e2e/edit-benefit.spec.ts` should cover:

- an owner renaming a Custom benefit and seeing it on `/benefits`;
- deleting a disposable benefit through the type-to-confirm dialog;
- a collaborator opening their section and being refused another;
- the refusal's **Go to {covered section}** action;
- a reload preserving the route's plan/category;
- the Preview tab's panel and fixed action bar.

## Related documentation

- [`docs/testing/create-benefit-tests.md`](create-benefit-tests.md) — the Create Benefit wizard that writes these rows.
- [`docs/testing/benefits-tests.md`](benefits-tests.md) — Browse Benefits, which links into this route.
- [`docs/testing/settings-test.md`](settings-test.md) — the shared tab-shell and save patterns used by the editor.
- [`docs/testing/testing.md`](testing.md) — the shared runner, conventions and inventory structure.
