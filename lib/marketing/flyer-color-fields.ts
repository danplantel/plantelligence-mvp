import type { FlyerTemplateId } from "@/components/pages/marketing/flyer-templates";

/**
 * Per-template conditional for the flyer editor's colored-text feature.
 *
 * Every current flyer template offers Colored Text on the Headline, Subtitle
 * and Body Text fields. New templates imported from the designer can declare a
 * narrower field list here (or rely on the all-fields default), and can declare
 * which field uses accent color by default via {@link FLYER_COLOR_TEXT_DEFAULTS}
 * — e.g. TopicalTemplate1's closing headline line and its whole subtitle.
 */
export type FlyerColorTextField = "headline" | "subtitle" | "body";

/**
 * How a template's field is colored before the advisor adds any `{#accent}`
 * selection markers:
 * - `all`: the whole field prints in the accent colour
 * - `closing-line`: the last wrapped headline line prints in the accent colour
 * - `closing-words`: the last two words print in the accent colour
 * - `none`: plain ink until the advisor colors a selection
 */
export type FlyerColorDefaultMode =
  | "none"
  | "all"
  | "closing-line"
  | "closing-words";

const ALL_COLOR_FIELDS: readonly FlyerColorTextField[] = [
  "headline",
  "subtitle",
  "body",
];

/** Fields that expose the Color button / `{#accent}` markers on each template. */
export const FLYER_COLOR_TEXT_FIELDS: Record<
  FlyerTemplateId,
  readonly FlyerColorTextField[]
> = {
  TopicalTemplate1: ALL_COLOR_FIELDS,
  TopicalTemplate2: ALL_COLOR_FIELDS,
  TopicalTemplate3: ALL_COLOR_FIELDS,
  TopicalTemplate4: ALL_COLOR_FIELDS,
  TopicalTemplate5: ALL_COLOR_FIELDS,
  MeetingTemplate1: ALL_COLOR_FIELDS,
  MeetingTemplate2: ALL_COLOR_FIELDS,
  MeetingTemplate3: ALL_COLOR_FIELDS,
};

/**
 * Designed default coloring baked into each template. Keep this list in sync
 * when importing a new template: if the designer's artwork colors some of the
 * headline/subtitle/body by default, declare it here so the editor's live cue
 * and Color-off behavior match the printed flyer.
 */
export const FLYER_COLOR_TEXT_DEFAULTS: Partial<
  Record<
    FlyerTemplateId,
    Partial<Record<FlyerColorTextField, FlyerColorDefaultMode>>
  >
> = {
  TopicalTemplate1: {
    headline: "closing-line",
    subtitle: "all",
  },
  TopicalTemplate5: {
    headline: "closing-words",
  },
  MeetingTemplate2: {
    headline: "closing-words",
    subtitle: "all",
  },
  MeetingTemplate3: {
    headline: "closing-words",
  },
};

/** Whether the Color feature is available on `field` for this template. */
export function flyerSupportsColoredText(
  template: string,
  field: FlyerColorTextField,
): boolean {
  const fields = FLYER_COLOR_TEXT_FIELDS[template as FlyerTemplateId];
  // New templates not listed yet inherit the all-fields default.
  return fields ? fields.includes(field) : ALL_COLOR_FIELDS.includes(field);
}

/** The template's designed default coloring for a field. */
export function flyerColorDefaultMode(
  template: string,
  field: FlyerColorTextField,
): FlyerColorDefaultMode {
  return (
    FLYER_COLOR_TEXT_DEFAULTS[template as FlyerTemplateId]?.[field] ?? "none"
  );
}
