# Marketing Testing

This document is the test inventory for the Marketing surface:

- [`app/(dashboard)/communications/marketing/page.tsx`](../../app/(dashboard)/communications/marketing/page.tsx)
- the eleven [`app/api/marketing`](../../app/api/marketing) route handlers
- the shared [`lib/marketing`](../../lib/marketing) helpers
- [`MarketingAssetModal`](../../components/pages/marketing/marketing-asset-modal.tsx)
- the flyer templates and the flyer image-position editor

## Summary

- **Unit tests:** 415 passing in 11 files
- **Runner:** Vitest + React Testing Library + jsdom
- **E2E:** [`e2e/marketing.spec.ts`](../../e2e/marketing.spec.ts) — skips unless `E2E_BASE_URL` (or `E2E_START_SERVER=1`) and `E2E_EMAIL` / `E2E_PASSWORD` are set; plan journeys also need `E2E_PLAN_NAME`.

## Running these tests

Marketing-only commands:

```bash
pnpm test:marketing           # all Marketing unit suites (415 tests)
pnpm test:marketing:watch     # Marketing unit tests in watch mode
pnpm test:marketing:coverage  # Marketing unit tests + V8 coverage
```

These are backed by [`config/vitest/vitest.marketing.config.mts`](../../config/vitest/vitest.marketing.config.mts) and [`scripts/tests/run-marketing-tests.mjs`](../../scripts/tests/run-marketing-tests.mjs). The config lists every Marketing suite explicitly so unrelated tests cannot leak into the scoped run.

All tests:

```bash
pnpm test                 # whole unit suite
pnpm test:watch           # unit tests in watch mode
pnpm test:coverage        # unit tests + V8 coverage
pnpm test:e2e:install     # install Chromium once
pnpm test:e2e             # Playwright E2E
pnpm test:e2e:ui          # Playwright UI mode
```

## End-to-end tests

[`e2e/marketing.spec.ts`](../../e2e/marketing.spec.ts) signs in, opens `/communications/marketing`, and covers:

- the plan picker and Marketing workspace shell;
- opening the flyer creator and backing out without saving;
- walking the portal-notice picker to the Top Banner form;
- restoring the sticky plan (and its picker value) after a reload.

Environment requirements:

- `E2E_BASE_URL` (or `E2E_START_SERVER=1`);
- `E2E_EMAIL` / `E2E_PASSWORD`;
- `E2E_PLAN_NAME` — the company name exactly as the plan picker renders it. Plan-scoped journeys skip without it because the picker selects by name, not by id.

The remaining live journeys worth adding once fixtures exist: create → preview → edit → reload for a flyer, status-change persistence for a top banner, bulk delete, and a PDF download whose filename is derived from the plan.

## Test inventory

| # | Suite | Tests | Focus |
| - | ----- | ----: | ----- |
| 1 | `app/(dashboard)/communications/marketing/__tests__/page.test.tsx` | 39 | Plan picker and sticky selection, plan-change loading (including the 8s cap), creation cards, notice/flyer lists, filters, selection and bulk delete, single delete, status updates, flyer metadata and PDF download, modal preview/edit/save wiring, no-client state |
| 2 | `app/api/marketing/__tests__/routes.test.ts` | 84 | Every Marketing route: auth, ACL, validation, whitelists, QR cleanup, file proxying, AI/QR/render fallbacks |
| 3 | `lib/__tests__/marketing-urls-and-modes.test.ts` | 20 | Hub paths/URLs, portal segments, flyer modes, brand snapshot, plan guard |
| 4 | `lib/__tests__/marketing-qr-service.test.ts` | 17 | QR.io creation, image preference, error mapping, local fallback, PNG buffers |
| 5 | `lib/__tests__/marketing-flyer-ai.test.ts` | 7 | Deterministic fallback, OpenAI success/errors, model selection |
| 6 | `lib/__tests__/marketing-render-flyer.test.ts` | 4 | Server-side PDF/PNG rendering, brand colors, QR size, wrapping |
| 7 | `lib/__tests__/marketing-flyer-pdf.test.ts` | 10 | SVG builder, logo/color fallbacks, QR inlining and failure paths |
| 8 | `components/pages/marketing/__tests__/marketing-asset-modal.test.tsx` | 71 | Flyer step jump, the one-date / four-session meeting picker, theme picker (presets, Custom + colour picker, brand accent) immediately before the Headline field, the Default Image Library picker for the custom header image (the Create Client Hero Banner Image set), the stepper row owning every step's Back/Next (meeting picker, topical category, meeting template), additional header logos for every logo-band template (and above the custom header image), meeting-headline default and its Spanish swap on language change, subtitle field gating (MeetingTemplate3 and TopicalTemplate5), the Benefits Hub template in the topical picker (with its 125-character body cap), the footer scan text input above the footer phone (defaulting to "Scan to save your seat", 80-character cap, wired to the live preview and restored from saved data), the footer email input alongside the phone (either, both, or neither, wired to the live preview), language row + help-line checkbox, the QR code link input with its show/hide-URL footer checkbox (wired to the live preview and restored from saved data), the rich body editor (formatted copy, marker round-trip, toolbar commands), flyer copy limits counted on visible text (markers exempt), the Headline / Subtitle / Body Color controls on every template (Headline/Subtitle on by default, Body off until text is colored, live field cue in the actual theme accent, swatches, selection-based coloring/uncoloring of highlighted text including the designed colored portion, subtitle/body Color flags wired to the preview, and a typed headline + Color choice surviving Flyer theme changes), the flyer Full view (editor step only, form folded away, hidden in preview-only), click-to-edit preview regions (headline, subtitle, body, phone, email, QR, custom header image, header logo band and disclosure — click a region or its blue Edit pencil to focus the Step 4 field, and a click in Full view exits it to reach the field), portal-notice picker/element, validation, top-banner update, preview-only actions |
| 9 | `components/pages/marketing/__tests__/flyer-templates.test.tsx` | 139 | Shared text/body helpers (visible-length counting with bullet prefixes and line breaks exempt, marker-safe clamping, marker toggles, bulletizing/splitting never charging the limit), thumbnails, router, Topical/Meeting templates, the new TopicalTemplate5 (hero photo, accent headline, benefit capsules, logo band, themed footer + help badge, 125-character body limit), QR and logo paths, bullet and italic rendering, the help-line badge, QR footer link visibility (QR destination hidden from the footer on every template while the scannable QR code remains, rich-footer gap/rule collapse, compact-footer tightening), editable QR footer scan text (override on every template, template fallback, suppression of the designed second scan line, and dynamic vertical centring of the copy stack in the footer band), the footer contact block (phone only, email only, both on two lines, neither hidden, long-line shrink/ellipsis), click-to-edit region tagging (headline, subtitle where printed, body, footer phone/email separately, QR card, custom header image, header logo band on the four logo-band templates only, disclaimer) on every template, the logo-band template list and its blank-by-default slots (the org logo is never seeded in) with the company mark emphasised over the smaller extras, the flyer theme (bands, accents, TopicalTemplate1 subtitle, date badge, session cards, Session labels, benefit category, hero scrim, QR URL), the darker two-layer hero scrims on MeetingTemplate2 and TopicalTemplate5, footer copy wrapping, the headline fit, verbatim headlines and the last-two-word accent, the headline Color toggle (closing line/words off switch, single-line TopicalTemplate1 colour, wrapped-line cue, brand accent vs Light/Dark preset, highlighted-range `{#accent}` marker precedence, whole-headline marker balancing across explicit line breaks, and Color-off plain print), the `FLYER_COLOR_TEXT_FIELDS` / `FLYER_COLOR_TEXT_DEFAULTS` conditional for future template imports, subtitle/body accent marker rendering, and the dynamic Color-modifier input surface contrast |
| 10 | `components/pages/marketing/__tests__/flyer-body-editor.test.tsx` | 13 | Body markers → rich HTML (`strong`, `em`, bullet `ul`, `{#hex}`/`{#accent}` spans, escaping), editor HTML → markers (lists, nested lines, inline root elements, color, accent marker attribute, ignoring the editor's own inherited colour), rendered formatting + input round-trip, over-cap refusal with DOM restore, toolbar command wiring, the Color body-text toolbar button applying `{#accent}` to the selected text, Enter splitting a bullet at the caret into a new bullet (including Enter at the end of the second bullet), the Bullet point button toggling bullets off instead of splitting (stripping the browser-copied computed colour), a long bulletized paragraph staying under its cap through splits and typing |
| 11 | `components/pages/marketing/__tests__/flyer-image-position-editor.test.tsx` | 11 | Placeholder/reset, drag math, clamping, pointer lifecycle, aspect-ratio canvas |

## Unit test inventory

### `app/(dashboard)/communications/marketing/__tests__/page.test.tsx`

**Marketing page shell**

- shows the client skeleton while plans load
- renders the picker with the marketing module and non-archived clients
- sets the page title
- restores the sticky marketing plan and publishes its subtitle
- does not select a plan without a stored marketing selection
- shows the plan loading dialog while a new plan loads
- does not reload the same plan

**Marketing creation cards**

- renders both creation options
- opens the flyer modal from Create Flyer
- opens the portal notice modal from Create Notice

**Marketing asset lists**

- splits notices and flyers and shows their counts
- shows skeleton rows while assets load
- shows the empty copy when there are no assets
- filters notices by status
- shows the filtered empty state
- filters notices by type
- renders type labels and flyer metadata
- selects all filtered assets and clears the selection
- bulk-deletes selected assets and refreshes
- keeps the selection when every bulk delete fails
- previews an asset when its row is clicked
- edits a flyer from the template step
- edits a portal notice on the top-banner element
- deletes a single asset after Yes
- cancels a single delete with No
- updates a notice status
- downloads a flyer through the PDF pipeline
- swallows a failed flyer download

**Marketing modal wiring**

- refreshes assets after a modal save
- clears edit state when the modal closes
- switches a preview into edit mode
- closes the plan loading dialog when the asset request errors
- previews a flyer asset without entering edit mode
- disables the picker and hides the workspace when no clients exist
- caps the plan loading dialog at eight seconds

**Marketing asset edge cases**

- reports only the successful portion of a partial bulk delete
- does not report or refresh a rejected single delete
- refreshes assets even when the status update is rejected

### `app/api/marketing/__tests__/routes.test.ts`

Real `NextRequest` objects, mocked `next-auth`, `@/lib/prisma`, `resolvePlanAccess`, `resolvePersistedDocumentCategory`, `@/lib/marketing`, `qr-service`, `@/lib/r2`, and `mongodb` `ObjectId`.

- **`GET /api/marketing`** — stub list, 401.
- **`GET /api/marketing/assets`** — 401, 400 without `clientId`, 404 for a missing plan, 403 for a non-owner, filtered payload, 500.
- **`POST /api/marketing/assets`** — 401, 400 validation, plan-access gate, 201 with defaults, 500.
- **`PATCH /api/marketing/assets/[id]`** — 401, 404, 403 teammate/owner mismatch, no valid fields, field whitelist, 500.
- **`DELETE /api/marketing/assets/[id]`** — 401, 404, 403, QR.io cleanup, skipped cleanup when no id, non-blocking cleanup failure, 500.
- **`GET /api/marketing/assets/public`** — 400, unknown slug, type filtering, `take: 20`, 500.
- **`GET /api/marketing/flyers`** — 401, 400, 404, archived flyers, ISO dates, 500.
- **`PATCH /api/marketing/flyers/[id]`** — 401, 400, 404, 403, empty body, archive/unarchive, 500.
- **`GET /api/marketing/flyers/[id]/file`** — 401, invalid format, 404, PDF, PNG, 503 when R2 is unconfigured, 500.
- **`POST /api/marketing/flyers/generate-copy`** — 401, 400, invalid mode, 404, copy payload, 500.
- **`POST /api/marketing/flyers/render`** — 401, 503, 400, invalid mode, 404, hub URL failure, upload failure, success, 500.
- **`POST /api/marketing/qr/generate`** — 401, 400, QR.io success, local fallback, fallback error, 500.
- **`POST /api/marketing/save-pdf`** — 401, 400, missing payload, 404, R2 upload, base64 output, 500.

### `lib/__tests__/marketing-urls-and-modes.test.ts`

- `getBenefitsHubPath` / `getBenefitsHubPathFromSlug`: plan ids, leading dots, slug sanitization.
- `getBenefitsHubAbsoluteUrl`: absolute URL env precedence, app/NEXTAUTH fallbacks, missing-env throw, dev vs production open-portal URLs.
- `getBenefitPortalSegment`: portal segments and unknown categories.
- `FLYER_MODES`: meeting/topical definitions.
- `buildFlyerBrandSnapshot`: organization/plan colors and logos.
- Plan guard: `resolvePlanAccess` delegation and the `canAccessPlan` alias.

### `lib/__tests__/marketing-qr-service.test.ts`

- QR.io configuration and request shape.
- default/named title handling.
- PNG > SVG > JPG preference.
- HTTP, non-JSON, API `message`, and missing-image errors.
- `generateQrDataUrl`: QR.io success, fallback, local generation.
- `renderQrToPngBuffer`: defaults, overrides, empty URL.
- data-URL prefix.

### `lib/__tests__/marketing-flyer-ai.test.ts`

- deterministic copy when `OPENAI_API_KEY` is absent.
- OpenAI success and trimming.
- configured model.
- blank fields filled from the fallback.
- HTTP error, missing content, and invalid JSON all fall back.

### `lib/__tests__/marketing-render-flyer.test.ts`

- PDF: QR size `280`, brand RGB, `addImage`, arraybuffer output.
- malformed brand color falls back safely.
- PNG: QR size `360`, XML-escaped copy, CTA text, QR data URL.
- long headlines wrap.

### `lib/__tests__/marketing-flyer-pdf.test.ts`

- `buildFlyerSvgFromData`: viewBox, headline, subtitle, image, meeting details, resolved logo, fallback color, missing text.
- `resolveQrImageDataUrl`: data passthrough, remote inlining, qrserver fallback, both-fail original, no-source empty.

### `components/pages/marketing/__tests__/marketing-asset-modal.test.tsx`

- renders nothing when closed.
- starts a flyer at the meeting/topical choice.
- advances a meeting flyer to the benefit category step.
- caps the meeting picker at four sessions on one date.
- keeps a meeting flyer on one date: a same-day session joins it, while another day's meeting is disabled and labelled "Different date — this flyer is dated …".
- jumps directly to the template step with `initialFlyerStep`.
- renders preview-only flyers without form actions.
- asks a portal notice to pick an element.
- skips the picker with `initialPortalElement` (the picker slide moves off-screen).
- closes from Cancel.
- reports the first missing flyer field before saving (QR link at step 3).
- validates a top-banner headline.
- updates an existing top banner and PATCHes the expected payload.
- calls `onEditFromPreview` in preview mode.
- offers the plan's flyer themes (Primary / Secondary / Light / Dark) and repaints the preview when one is chosen.
- offers a Custom theme in the five-across row, with its colour picker appearing below (right-aligned) only while Custom is selected, and drives the band colour + headline accent from it.
- places the Flyer theme section immediately before the Headline field (after the logo band and custom header image sections).
- hands the brand accent to the preview for Primary / Secondary only, leaving Light and Dark on the template's gold.
- offers **Color** controls under/with the Headline, Subtitle and Body Text fields on every template (a per-field conditional via `flyerSupportsColoredText`), with swatches of the actual theme accent: each field paints its colored text in that actual colour (brand accent for Primary/Secondary/Custom, template preset on Light/Dark). With no selection, Color switches that field's cue off/on; with text highlighted, Color applies/removes `{#accent}…{/}` markers on exactly that selection (like the body toolbar's Bold/Italic) so the intended words are colored instead of the template's designed portion. Subtitle and Body Color flags are saved and handed to the live preview alongside the headline flag.
- keeps a headline the advisor typed (and the Color choice) when only the Flyer theme changes — the template-defaults effect no longer re-seeds the copy on a theme switch.
- puts Additional header logos above the custom header image, offers the section to every template whose white band prints extra logos (TopicalTemplate1, MeetingTemplate2/3), and hides it on a template with no logo row (TopicalTemplate2).
- gives the custom header image access to the **Default Image Library** — the same curated homepage set (`data/gallery-homepage-backgrounds.json`) Create Client's **Hero Banner Image** offers — so a gallery pick fills the flyer's header image and focal-point editor exactly like an upload.
- keeps the topical benefit-category step's Back and Next in the stepper row (one pair, in the fixed header), so the form pane carries only the choice.
- gives flyers a labelled **Full view** in the preview header — only on the editor step (step 4), for both meeting and topical flyers: it folds the form away, widens the dialog to 96vw, centres the flyer and grows it to a 92vw / 860px cap, toggling back with **Exit full view** (and it never appears on a preview-only flyer). Stepping Back out of the editor closes it so the form returns.
- starts the Language row at the left edge of the editor step, with the help-line checkbox at its end.
- offers the help line for every flyer template now that all flyers end in `QRFooter`.
- offers a **Show QR code link on the footer** checkbox under the QR code link input, checked by default; unticking it sends `showQrLink={false}` to the live preview while leaving the QR code itself scannable, and a saved `flyerShowQrLink: false` reopens the editor unticked.
- offers a **Footer scan text** input above the Footer phone number, defaulting to "Scan to save your seat" (80-character cap, `flyerScanText` saved and handed to every preview/PDF), with the untouched default following the flyer's language and typed copy preserved.
- makes the footer scan text a click-to-edit region: hovering it on the preview raises the blue **Edit scan text** button, and clicking either the text or the button scrolls to and focuses the **Footer scan text** input.
- trades an untouched meeting headline for its Spanish twin when the flyer switches to Español ("Join Us for Open Enrollment" → "Acompáñenos a Inscripción Abierta") and back on English, while leaving a headline the advisor rewrote exactly as typed.
- prints **Ayuda en español** once ticked, and flips to **Listen in English** / "Add English help line" when the flyer's own copy is Spanish.

### `components/pages/marketing/__tests__/flyer-templates.test.tsx`

**Shared helpers** — truncation, color adjustment, template categories, the logo-band template list (`FLYER_TEMPLATES_WITH_HEADER_LOGOS`), bullet detection, body segmentation, single-line wrapping, plain/bold/color `tspan` rendering, bullet parts, max-line cap.

**`TemplateThumbnail`** — an SVG for each known template, nothing for unknown ids.

**`FlyerPreview` router** — each template id routes to its implementation; unknown ids fall back to `TopicalTemplate1`.

**`TopicalTemplate1`** — uppercase/truncated headline, default body copy, custom hero image, user bullets, inline QR data URL, QR-service fallback, dashed QR placeholder, footer logo preference, Spanish labels, custom disclosure.

**`MeetingTemplate1`** — date/time/location formatting, TBD fallbacks, default vs custom hero image.

**Logo band (`TopicalTemplate1` / `MeetingTemplate2` / `MeetingTemplate3`)** — the white band gives the company (plan sponsor) logo the emphasis — 172×88 from y=22, with the name fallback at 22px — and prints **only** the logos the advisor added through Additional header logos, each capped at 80×44 in the 346px slot run that starts past the divider at x=230. The organization's own logo is never seeded into a slot, so an untouched flyer shows an empty right side (no divider) until one is uploaded.

**Help-line badge** — every flyer template now ends in `QRFooter` and lists it; the badge prints "Ayuda en español" on an English flyer and "Listen in English" on a Spanish one, without switching the flyer's own copy.

**Every flyer ends in `QRFooter`** — TopicalTemplate1/5 and MeetingTemplate2/3 already did; TopicalTemplate2, TopicalTemplate3, TopicalTemplate4 and MeetingTemplate1 were moved off the compact `DarkFooter` (now deleted), so all eight flyers print the boxed QR card, the scan copy, the footer phone/email contact block, the help-line badge and the QR destination line. Those four formerly-dark-footer designs keep their scan message ("Scan this QR code to explore your options and schedule a consultation.", localized for Spanish) and show the QR destination beneath it; the old footer logo slot is gone (the sponsor mark stays in each template's body). Step 4's Footer phone number / Footer email address inputs now apply to every template, and the help-line checkbox is offered for all of them.

**Click-to-edit blue pencils (`data-flyer-field`)** — every template tags its editable regions: the headline, the subtitle where the template prints one (MeetingTemplate3 and TopicalTemplate5 have no subtitle), the body, the QR card, the custom header image (the hero photograph — both the template's default art and a custom image, plus the reading scrim over it), the header logo band on the four logo-band templates (TopicalTemplate1, TopicalTemplate5, MeetingTemplate2 and MeetingTemplate3 — the whole white band, plan logo and extra logos together, is one `headerLogos` region), the disclaimer, and — in the `QRFooter` templates — the footer phone and email as separate regions (an email-only footer tags only `contactEmail`). In Step 4's preview, hovering a tagged region raises the same blue pill Create/Edit Benefit and Client previews use — `bg-blue-500` with a white pencil and the label ("Edit headline", "Edit subtitle", "Edit body", "Edit phone number", "Edit email address", "Edit QR code link", "Edit header image", "Edit header logos", "Edit disclosure") — and clicking it, or the region itself, scrolls the form column to that control and focuses it. The custom header image section is addressed by `#flyer-image`; because it has no direct text input, focus lands on its first visible control (Upload/Replace image) rather than the hidden file picker. The header logo band section is `#flyer-header-logos` and prefers its Add logo control (`data-flyer-focus`) when a slot is open, falling back to the first control once all three logos are filled. The disclosure focuses its `#disclaimer` textarea. In Full view, where the form is folded away, a click exits Full view and focuses the field once it returns. The pencil is positioned from the hovered region's bounding box relative to the preview frame; the live preview only attaches the affordance when the editor is present (never on a preview-only flyer).

**Footer contact block (`QRFooter`)** — the "Questions?" line is built from the footer phone and the optional footer email: a phone alone prints "Questions? (877) 757-3263" (no props keeps the template's 877-757-3263 default), an email alone prints "Questions? advisor@example.com", both print the phone on the "Questions?" line with the email on its own line beneath (the rich footer lifts the block 12px so the second line stays inside the band), and clearing both removes the block entirely. Each line shrinks from 13/12px down to 9px and then ellipsizes against the space left by the help-line badge, so a long address never collides with the badge or leaves the band. Step 4's left column offers the Footer email address input next to the Footer phone number, and `contactEmail` round-trips through the flyer's data blob and `buildFlyerPreviewProps`.

**Flyer theme** — `isLightSurface` picks dark/light ink from the surface (teal and navy read as dark, `#f3f3f3` as light); the `QRFooter` band is painted with the chosen colour instead of a fixed navy, while the logo header stays white so the 1–4 logos always read. A brand theme's `accentColor` recolours the headline's accent line, TopicalTemplate1's subtitle beneath the body copy, the meeting eyebrow and the "Join Us for <event>" name; Light and Dark keep the template's gold there. Colored text is enabled for **Headline, Subtitle and Body Text on every template** through the conditional config in [`lib/marketing/flyer-color-fields.ts`](lib/marketing/flyer-color-fields.ts): `FLYER_COLOR_TEXT_FIELDS` lists the available fields per template (all three today; new template imports inherit the all-fields default unless narrowed), and `FLYER_COLOR_TEXT_DEFAULTS` records each template's designed color treatment for future imports — TopicalTemplate1 colors its closing wrapped headline line and whole subtitle, TopicalTemplate5/MeetingTemplate2/MeetingTemplate3 color their closing headline words, and MeetingTemplate2 colors its whole subtitle. The per-field Color switches (`headlineColor`, `subtitleColor`, `bodyColor`, all on by default) toggle that treatment off; highlighting text and pressing Color writes `{#accent}…{/}` markers around exactly that selection (and removes them on a second press); when markers are present the templates skip their designed default and resolve `{#accent}` against the actual theme accent. `FlyerHeadlineInput` (headline/subtitle) and `FlyerBodyEditor` (body, with a Color toolbar button) paint the colored portion of the field itself in that actual colour — brand accent on Primary/Secondary/Custom, template preset on Light/Dark — using the same `fitHeadlineLines`/wrap the template prints so typing never floods the field with the accent. Their input surface and font colour are dynamic like the Disclosure footer editor ([`flyer-input-theme.ts`](lib/marketing/flyer-input-theme.ts)): a light or dark wash of the flyer theme colour is chosen for the stronger contrast with the accent, with matching ink, caret and placeholder colours so the colored text stays legible in both Light and Dark app modes. MeetingTemplate2's date badge, session-card accents and benefit-category labels (the single-meeting location row and each session card) instead follow the theme **surface** the advisor picked, so switching to Light or Dark moves them too (the badge takes contrast-aware ink plus a hairline on the light surface, and card text falls back to navy when the surface is too pale to read).

**Session cards (`MeetingTemplate2`)** — with more than one session each card grows to 76px so the theme-coloured benefit category keeps a row of its own, with the location/platform printed on the line beneath it (the location folds up only for a session with no category). Cards still fit between the body block and the footer band.

**`TopicalTemplate5` (the 11.svg "Benefits Hub" design)** — the editorial logo band from TopicalTemplate1 (172×88 plan-sponsor mark, divider at x=230, up to three 80×44 extras that start blank), a full-bleed hero photograph (y=112–328, custom image with focal point or the meeting template_05 photo) under a theme-deepened scrim; the serif headline wraps/shrinks with `fitHeadlineLines` and its closing words take the design's sky blue `#8cc3e6` — or the brand accent tinted by `readableAccent` until it clears 4.5:1 on that scrim. Below the photo: a three-line benefits paragraph and three outlined benefit capsules (Retirement / Group Health / Group Life, localised via `BENEFIT_CHIP_META`, outlined in the brand accent when one is set). It ends in `QRFooter` with the Spanish/English help line, prints no subtitle (Step 4 hides that field), caps its body copy at the shared 125 visible characters (`FLYER_TEMPLATE_CHAR_LIMITS.TopicalTemplate5`), and shares TopicalTemplate1's disclaimer/powered-by treatment.

**Hero scrim + readable accent (`MeetingTemplate2`, `TopicalTemplate5`)** — the gradient is always dark (the flyer's own colour deepened, or the template navy when the theme is Light), because the first headline line is white. Both hero headers layer two scrims: a left-weighted horizontal band held dark enough for the white and accent type (MeetingTemplate2 0.9 → 0.66 → 0.38; TopicalTemplate5 0.92 → 0.78 → 0.5, so the right side still lets the photo show through) plus a bottom-left → top-right diagonal shade (0.55/0.28/0 on both) that deepens the corner the headline starts from and eases off toward the right, so a bright or busy background photo can never wash the headline out while the right side of the header stays lighter. The coloured line is the brand accent, which is chosen for buttons rather than for 40px type over a photo, so `readableAccent` tints it toward white until it clears 4.5:1 against that scrim — `#1a0ea4` and `#0b57cf` both become light-blue tints that still read as the brand colour, while gold passes untouched. Supporting exports: `relativeLuminance`, `contrastRatio`, `mixHex`, `darkenSurface`, `surfaceBrightness`.

**QR URL (`QRFooter`)** — the URL is gold by design; `readableInk` only moves it when the band is too close, deepening on a gold flyer theme and lightening on a very dark one, so it always clears 3:1 while staying in the accent's family. The target end is whichever of the flyers' dark ink or white actually contrasts better, which is why a mid-tone gold band gets a bronze label rather than white. Every template accepts `showQrLink` (defaulting to shown): hiding it removes only the destination text — and, in the rich footer, its rule — while the QR card still scans; the rich footer closes the former URL row and compact footers tuck the scan copy and contact block together without the URL line.

**QR footer scan text + dynamic layout (`QRFooter`)** — every template forwards an optional `scanText` override: when set it replaces the large scan line and suppresses the template's designed second scan line (so "your Benefits Hub." is never appended), while an empty/absent override keeps the template's original copy. The footer now measures its copy stack — scan line(s), optional compact/rich URL, rule, one/two contact lines and pill — fits the scan copy to the remaining height, and vertically centres the stack within the band so a one-line message like "Scan to save your seat" leaves no dead space beneath it and shares the QR card's centre line. The scan copy is wrapped in the `scanText` click-to-edit region so its blue "Edit scan text" pencil focuses the Footer scan text input.

**Footer copy (`QRFooter`)** — the scan copy wraps onto a second line when the band has room and steps its size down when it does not (the Spanish "Escanee para reservar su lugar." used to leave the flyer), and every row under it shifts by whatever the wrap added, bounded by the band's bottom edge.

**Session labels + headline fit (`MeetingTemplate3`)** — the per-session "SESSION n" labels follow the flyer theme (accent on brand themes, the theme surface otherwise, navy on Light); the serif headline uses `fitHeadlineLines` so a long event name shrinks (34 → 18px) instead of running past the gutters.

**Rich body editor, bullets and modifier-aware counting** — Step 4's body field is a WYSIWYG editor ([`flyer-body-editor.tsx`](components/pages/marketing/flyer-body-editor.tsx)): bold, italic and bullet formatting is shown in place (`<strong>`, `<em>`, `<ul><li>`), while the stored value stays the marker text the templates print (`**bold**`, `_italic_`, `- ` bullets), so saved flyers and the PDF pipeline are unchanged. Enter inside a bullet ALWAYS creates the next bullet: nested `<div>`/`<br>` lines inside an `<li>` serialize as one `- ` line each (an empty trailing item adds no stray bullet), and pressing Enter with the caret inside an existing bullet splits that item at the caret into a new bullet placed right after it, moving the caret into the new bullet. Enter never toggles the list off or resets the caret to the first bullet; when the toolbar is used after the editor lost the selection, focus parks the caret at the END of the content. The Bullet point toolbar button is a plain toggle instead of a splitter: it bulletizes plain text and, clicked again inside a bullet, runs the browser's list toggle so the current item (or every selected line) loses its bullet — it never turns the item into an extra bullet. The toolbar measures the selection as text offsets before running bold/italic/list and restores it afterwards, because Chrome collapses the caret to the first item after `insertUnorderedList` (that collapse was what made the next Enter split the first bullet instead of continuing the list). The toolbar runs `execCommand` on the edit surface with pressed-state tracking; over-cap edits are refused, the DOM is restored, and the caret is put back where it was (the 123-character default TopicalTemplate1 body sits one keystroke below its 125 limit, so without the exemption below every bullet split — and the very next keystroke — was over cap and the DOM restore threw the caret back to the first bullet). Un-bulleting makes Chrome copy the editor's own computed styles onto the un-listed text (`<span style="font-size: …; color: rgb(…)">` and the same on surviving `<strong>`s); that colour is the inherited foreground — white in dark mode — so `stripInheritedEditorStyles` removes the browser-copied font-size/font-family and any colour matching the editor's computed colour right after `execCommand`, and `htmlToFlyerBody(html, defaultColor)` also treats a span whose colour equals the editor's computed colour as plain text rather than a `{#rrggbb}` marker. Without both, un-bulleting in dark mode stamped `{#fafafa}` around the body text and the flyer printed white body text on its white page. On the render side a body line opened with `- ` prints as a real `• ` bullet in every template (`wrapText` swaps the dash for the glyph, one character for one). `flyerTextLength` / `clampFlyerText` ignore `**`, `_`, `{#rrggbb}…{/}`, a bullet's `- ` prefix (dash plus its trailing spaces/tabs) and line breaks (`\n`); counters show the visible count, inputs enforce the cap in handlers, and template clamps/saves/per-template limits all clamp via `clampFlyerText` so open markers close instead of being cut.

**Headlines are verbatim** — MeetingTemplate2/3 print exactly what the advisor typed (the default happens to be "Join Us for Open Enrollment"); neither adds a prefix. Only an empty headline falls back to the static "Join Us for" / "Acompáñenos a" so the flyer never prints blank. `splitHeadlineEmphasis` highlights the **last two words** in the accent (navy/white lead), preserving the wrap. MeetingTemplate3 has no subtitle slot, so Step 4 hides its Subtitle field and skips its required check.

**Language follows the defaults** — meeting flyers seed their fields from the selected meeting, so the topical defaults effect skips them. `handleFlyerLanguageChange` closes that gap: if a field still holds the *previous* language's sample copy (headline, subtitle or body), it is replaced with the new language's twin — "Join Us for Open Enrollment" ↔ "Acompáñenos a Inscripción Abierta" — and anything the advisor typed is never touched. The meeting's seeded subtitle is also language-aware ("Acompáñenos a esta importante sesión" on a Spanish flyer).

**Headline fit (`TopicalTemplate1`)** — the headline's text column ends at the hero photograph (x=350), so a long headline steps its point size down from 54 until every line fits; the fallback clips at the 24px floor, so text can never run under the photo. `data-headline-fit` exposes the chosen size.

### `components/pages/marketing/__tests__/flyer-image-position-editor.test.tsx`

- placeholder and disabled Reset without an image.
- image `objectPosition` and X/Y readout.
- Reset returns `{ x: 50, y: 50 }`.
- drag moves the focal point opposite the drag direction.
- one-decimal rounding.
- clamping to 0–100.
- drags ignored without an image or when disabled.
- pointer-leave stops tracking.
- aspect-ratio canvas height, with an invalid-ratio fallback.

## What is mocked

- **SWR** is keyed by URL in the page and modal suites; each key returns its own fixture and `mutate` spy.
- [`MarketingAssetModal`](../../components/pages/marketing/marketing-asset-modal.tsx) is replaced by a prop-capturing stub on the page suite, while the modal suite exercises the real component with the flyer templates, editor, dialog primitives, and branding hook stubbed.
- `next-auth`, `@/lib/prisma`, plan access, R2, QR.io, OpenAI, `jspdf`, `sharp`, and `qrcode` are mocked in the API/helper suites.
- `fetch`, `sonner`, `URL.createObjectURL`/`revokeObjectURL`, `HTMLAnchorElement.prototype.click`, and pointer-capture methods are stubbed where used.
- FormData handlers assign `request.formData = async () => fd` because undici rejects jsdom `File` objects.
- `NextResponse.redirect` is asserted as **307**, not 302.

## Coverage notes

- Sticky selection uses `getLastPlanId("marketing")` + `resolveStickyPlanId` once clients arrive; the resolved plan becomes the page subtitle.
- The plan-change dialog closes when the asset request settles, on error, and after the 8-second cap; the test suite now covers all three.
- Bulk selection uses `filteredAssets`; selection clears when the asset list or either filter changes.
- Flyer PDF generation resolves the QR image, applies the category disclaimer, renders the SVG, converts it to a data URL, builds the PDF blob, and revokes the object URL after the anchor click.
- The asset modal's picker slide stays mounted and is moved off-screen with `translateX(-100%)`, so tests assert the slide transform rather than element absence.
- Save-button labels derive from `ASSET_META`: a Top Banner reads **Save Portal Notice** / **Update Portal Notice**.
- At flyer step 3 the template defaults prefill headline/subtitle/body/disclaimer, so the first missing field is the QR link.

## Findings from this phase

Authorization inconsistencies across the Marketing routes (kept as characterization tests until the policy is decided):

- `GET /api/marketing/assets` still filters `where.userId` after `resolvePlanAccess`, so teammates see no assets.
- `PATCH` / `DELETE /api/marketing/assets/[id]` require `existing.userId === userId`, refusing teammates.
- `save-pdf`, the flyers list, and the flyer file route use owner-only lookups.
- `GET /api/marketing` is a stub returning `[]`.

Page and UI observations:

- **Flyer rows do not show the headline.** Both flyers are labelled “Flyer”; the headline renders only for non-flyer assets.
- **Bulk delete hides partial failures.** It counts successes and toasts only when at least one succeeded; failures are console-only. The suite now pins the partial-success contract.
- **Status changes ignore the response.** `res.ok` is never checked before `mutateAssets()`, so a rejected update still refetches with no error toast. The suite pins that current behavior; this is a bug to fix.
- **Single delete has no failure toast.** A non-OK response leaves the row in place silently.
- **The asset error state is invisible.** `assetsError` only closes the plan-loading dialog; lists render their empty states.
- **Flyer download logic is duplicated** between the page and the modal, so the two pipelines can drift.
- **Top-banner save labels are generic.** “Save Portal Notice” is used for a Top Banner.
- **Sticky initialization runs once.** `stickyInit` prevents re-resolving after the first client list.
- **Filter counts are independent.** Status and type counts come from all assets, so pill counts can differ from visible rows.

## Hardening backlog

- Decide the teammate policy for the asset `GET`/`PATCH`/`DELETE` routes, then update both the handlers and the API suite.
- Surface partial bulk-delete failures and rejected status changes to the user.
- Show a headline or subtitle on flyer rows.
- Extract the duplicated flyer PDF pipeline into one shared helper.
- Replace the `GET /api/marketing` stub with a real summary or remove it.

See [`testing.md`](testing.md) for shared conventions, plus the onboarding, auth, settings, chrome, dashboard, and documents inventories.
