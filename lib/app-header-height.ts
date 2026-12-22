/**
 * Heights for the dashboard's fixed Header, shared with the Editing Panel
 * header that sits beside it.
 *
 * The Editing Panel opens flush to the top of the viewport, next to the app
 * Header (the Preview tabs put it beside the rail-collapsed sidebar, and the
 * wizards put it there too). Its own header bar therefore has to end where the
 * app Header ends — otherwise the page shows two stacked bars of different
 * heights with the border jumping mid-screen. Sizing both off the same class
 * keeps them on one line.
 *
 * - `APP_HEADER_HEIGHT_CLASS` — tab pages (Edit Plan, Edit Benefit), whose
 *   header carries the portalled tab strip: 64px.
 * - `WIZARD_HEADER_HEIGHT_CLASS` — the Create Plan / Create Benefit wizards,
 *   whose header carries the centred stepper: 72px. `main` in
 *   [`NewLayoutClient`](components/layout/layout-client.tsx) reserves the same
 *   band as `pt-[72px]`.
 */
export const APP_HEADER_HEIGHT_CLASS = "h-16";
export const WIZARD_HEADER_HEIGHT_CLASS = "h-[72px]";

/** Pixel equivalents, for the fixed offsets that clear the Header. */
export const APP_HEADER_HEIGHT_PX = 64;
export const WIZARD_HEADER_HEIGHT_PX = 72;
