import type {
  MeetingSharePayload,
  ShareChannel,
  ShareContent,
  ShareContentOptions,
  ShareResource,
  ShareResourceKind,
} from "./types";

const DEFAULT_BRAND = "#1F3A60";
const DEFAULT_SECONDARY = "#6B7280";

const FOOTER_DISCLAIMER =
  "Provided for educational purposes. Please review applicable plan materials for additional information.";

/** Used when the meeting was saved without a description. */
const DEFAULT_BODY_COPY =
  "Please join us for our upcoming benefits education meeting. We encourage you to review the following resources before attending.";

/**
 * Escape the five characters that can break out of text or an attribute.
 *
 * The entity strings are assembled from a unicode-escaped ampersand so this
 * source file contains no literal entity sequences (some editors/tools
 * normalise them, which would silently turn the escaper into a no-op).
 */
const AMP = "\u0026";

export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/\u0026/g, AMP + "amp;")
    .replace(/\u003C/g, AMP + "lt;")
    .replace(/\u003E/g, AMP + "gt;")
    .replace(/\u0022/g, AMP + "quot;")
    .replace(/\u0027/g, AMP + "#39;");
}

/**
 * Every link in the message leaves it in a new tab.
 *
 * The preview is an iframe, so an unadorned link would navigate the frame
 * itself (and in a mail client, replace the message). Mail clients ignore the
 * attributes when pasting, and browsers that honour them open a new tab.
 */
const NEW_TAB = ' target="_blank" rel="noopener noreferrer"';

/**
 * Make a stored link actually clickable.
 *
 * Meeting links are typed by hand, so a bare host ("google.com") is common. An
 * `href` with no scheme is resolved by the browser as a RELATIVE path — inside
 * the preview iframe that turned "google.com" into
 * `http://localhost:3000/communications/google.com`. Give a bare host an https
 * scheme, and leave anything already absolute (or a same-origin path) alone.
 */
export function normalizeExternalUrl(
  value: string | null | undefined,
): string {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "";
  if (/^(https?:|mailto:|tel:|sms:)/i.test(trimmed)) return trimmed;
  // Protocol-relative: the host is absolute, only the scheme is missing.
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  // Same-origin paths and in-page anchors are valid hrefs already.
  if (trimmed.startsWith("/") || trimmed.startsWith("#")) return trimmed;
  return `https://${trimmed}`;
}

/** Accept only a simple hex colour, so a stored value cannot inject CSS. */
export function normalizeHexColor(
  value: string | null | undefined,
  fallback: string,
): string {
  const trimmed = (value || "").trim();
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed) ? trimmed : fallback;
}

function parseHex(
  hex: string,
): { r: number; g: number; b: number } | null {
  const raw = hex.replace("#", "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return null;
  return { r, g, b };
}

/** WCAG relative luminance (sRGB linearised), or null for a non-hex value. */
export function relativeLuminance(hex: string): number | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  const linear = (value: number) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * linear(rgb.r) + 0.7152 * linear(rgb.g) + 0.0722 * linear(rgb.b)
  );
}

/**
 * White text on a pale brand colour is unreadable; pick the ink that survives.
 *
 * Black wins above L = 0.179, which is the point where its contrast equals
 * white's — so a navy fill gets white lettering and a gold fill gets dark
 * lettering, never the other way.
 */
export function readableTextColor(hex: string): string {
  const luminance = relativeLuminance(hex);
  return luminance !== null && luminance > 0.179 ? "#111827" : "#FFFFFF";
}

/**
 * Blend a colour toward white. `whiteRatio` 0.9 returns a 10%-brand tint.
 *
 * Used for the header band: a LIGHT background can never leave unreadable text
 * behind, because black is the default ink in every mail client. A filled dark
 * band, by contrast, depends on the client keeping the foreground colour — and
 * Outlook's paste sanitiser is known to drop it, which is what put black text on
 * navy.
 */
export function tintTowardWhite(hex: string, whiteRatio: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return "#F4F6F9";
  const ratio = Math.min(1, Math.max(0, whiteRatio));
  const mix = (channel: number) =>
    Math.round(channel + (255 - channel) * ratio);
  const toHex = (value: number) => value.toString(16).padStart(2, "0");
  return `#${toHex(mix(rgb.r))}${toHex(mix(rgb.g))}${toHex(mix(rgb.b))}`.toUpperCase();
}

/**
 * Ink for text placed on white (or a very light tint): the brand colour when it
 * is dark enough to read there, otherwise near-black. Never returns a pale value.
 */
export function inkOnLight(hex: string): string {
  const luminance = relativeLuminance(hex);
  return luminance === null || luminance > 0.45 ? "#111827" : hex;
}

/** `undefined` means "everything ticked"; otherwise honour the advisor's picks. */
export function selectResources(
  resources: ShareResource[],
  resourceIds?: string[],
): ShareResource[] {
  if (resourceIds === undefined) return resources;
  const wanted = new Set(resourceIds);
  return resources.filter((resource) => wanted.has(resource.id));
}

/** The join/registration link, when the meeting is virtual. */
function joinUrlOf(payload: MeetingSharePayload): string {
  return normalizeExternalUrl(payload.meeting.joinUrl);
}

/** The plan's resources page, as a clickable absolute URL. */
function portalUrlOf(payload: MeetingSharePayload): string {
  return normalizeExternalUrl(payload.portalResourcesUrl);
}

function whereLabel(payload: MeetingSharePayload): string {
  const { meeting } = payload;
  if (meeting.location && meeting.location.trim()) return meeting.location.trim();
  if (meeting.platform && meeting.platform.trim()) return meeting.platform.trim();
  return meeting.format || "Virtual";
}

export function buildSubject(
  payload: MeetingSharePayload,
  channel: ShareChannel,
): string {
  const { title } = payload.meeting;
  // A calendar invitation's subject IS the event title; an email benefits from
  // naming the employer so it is recognisable in a busy inbox.
  return channel === "calendar"
    ? title
    : `${title} — ${payload.branding.companyName}`;
}

function buildDetailsRows(payload: MeetingSharePayload): string[] {
  const { meeting } = payload;
  const rows: string[] = [];
  const add = (label: string, value: string) => {
    if (!value.trim()) return;
    rows.push(
      `<tr>` +
        `<td style="padding:3px 12px 3px 0;font-size:13px;line-height:20px;color:#8a94a3;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td>` +
        `<td style="padding:3px 0;font-size:13px;line-height:20px;color:#1f2937;font-weight:bold;vertical-align:top;">${escapeHtml(value)}</td>` +
        `</tr>`,
    );
  };
  add("When", [meeting.dateLabel, meeting.timeLabel].filter(Boolean).join(" · "));
  add("Where", whereLabel(payload));
  add("Duration", meeting.duration);
  add("Audience", meeting.audience || "");
  return rows;
}

/** The order the three libraries are listed in the email. */
const RESOURCE_GROUP_ORDER: ShareResourceKind[] = [
  "flyer",
  "document",
  "video",
];

/** The heading each library gets in the body. */
const RESOURCE_GROUP_LABELS: Record<ShareResourceKind, string> = {
  flyer: "Flyers",
  document: "Files",
  video: "Videos",
};

/** The action label a resource's button carries. */
function actionLabel(resource: ShareResource): string {
  const explicit = (resource.ctaLabel || "").trim();
  if (explicit) return explicit;
  if (resource.kind === "flyer") return "View flyer";
  if (resource.kind === "video") return "Watch video";
  return "View file";
}

/**
 * A link dressed as a button.
 *
 * Padding and a border on an `inline-block` anchor is the one button shape that
 * survives every mail client without a table, and it keeps the message out of
 * the "newsletter template" category filters punish.
 */
function buttonHtml(href: string, label: string, brand: string): string {
  const ink = inkOnLight(brand);
  const tint = tintTowardWhite(brand, 0.9);
  return (
    `<div style="margin-top:8px;">` +
    `<a href="${escapeHtml(normalizeExternalUrl(href))}"${NEW_TAB} style="display:inline-block;background-color:${tint};border:1px solid ${brand};border-radius:6px;padding:8px 14px;font-size:13px;line-height:18px;font-weight:bold;color:${ink};text-decoration:none;">` +
    `<font color="${ink}" style="color:${ink};">${escapeHtml(label)}</font></a>` +
    `</div>`
  );
}

/**
 * A filled button in the brand's own colour.
 *
 * Used for the one action the message is really about (Join the Meeting). The
 * ink is chosen from the fill's luminance, so a pale brand colour gets dark
 * lettering instead of unreadable white.
 */
function primaryButtonHtml(href: string, label: string, brand: string): string {
  const ink = readableTextColor(brand);
  return (
    `<div style="margin:0 0 18px;">` +
    `<a href="${escapeHtml(normalizeExternalUrl(href))}"${NEW_TAB} style="display:inline-block;background-color:${brand};border:1px solid ${brand};border-radius:6px;padding:11px 20px;font-size:14px;line-height:20px;font-weight:bold;color:${ink};text-decoration:none;">` +
    `<font color="${ink}" style="color:${ink};">${escapeHtml(label)}</font></a>` +
    `</div>`
  );
}

/**
 * The resources, one named section per library (Flyers, Files, Videos).
 *
 * A flyer leads with its artwork when the asset has a photo — an inbox that
 * shows the flyer sells the meeting better than a bare link — and every item
 * carries a button rather than a text link, so the action is obvious on a
 * phone. Sections are separated by a rule so the three kinds never read as one
 * undifferentiated list.
 */
function resourceSectionsHtml(
  resources: ShareResource[],
  brand: string,
): string[] {
  const sections: string[] = [];
  let first = true;
  for (const kind of RESOURCE_GROUP_ORDER) {
    const group = resources.filter((resource) => resource.kind === kind);
    if (group.length === 0) continue;

    sections.push(
      `<p style="margin:${first ? "4px" : "0"} 0 12px;padding-top:16px;border-top:1px solid #e6eaf0;font-size:11px;line-height:16px;letter-spacing:1.4px;text-transform:uppercase;color:#8a94a3;font-weight:bold;">${RESOURCE_GROUP_LABELS[kind]}</p>`,
    );
    first = false;

    for (const resource of group) {
      const title = escapeHtml(resource.title);
      const image = normalizeExternalUrl(resource.imageUrl || "");
      const description = resource.description?.trim()
        ? `<p style="margin:4px 0 0;font-size:13px;line-height:19px;color:#6b7280;">${escapeHtml(
            resource.description.trim(),
          )}</p>`
        : "";
      // Only a flyer's artwork is drawn: it is the poster the recipient is
      // being invited to open. `alt` repeats the title for image-blocking
      // clients, which is what most corporate inboxes are.
      const artwork =
        kind === "flyer" && image
          ? `<a href="${escapeHtml(
              normalizeExternalUrl(resource.url),
            )}"${NEW_TAB} style="text-decoration:none;"><img src="${escapeHtml(
              image,
            )}" alt="${title}" width="552" style="display:block;width:100%;max-width:552px;height:auto;border:0;border-radius:8px;" /></a>`
          : "";
      sections.push(
        `<div style="margin:0 0 18px;">` +
          artwork +
          `<p style="margin:${artwork ? "8px" : "0"} 0 0;font-size:14px;line-height:20px;font-weight:bold;color:#111827;">${title}</p>` +
          description +
          buttonHtml(resource.url, actionLabel(resource), brand) +
          `</div>`,
      );
    }
  }
  return sections;
}

/**
 * The email body: a short letter, then the resources.
 *
 * This mirrors what `sendContactFormEmail` does for person-to-person mail — no
 * banner, no background blocks, no table layout, no uppercase masthead. Mail
 * providers classify that template shape as bulk/promotional (and frequently as
 * junk when the link domain is young), while a short letter with a few coloured
 * buttons reads as a real message. The brand still shows: wordmark, title
 * typography and brand-coloured buttons.
 *
 * There is deliberately no "company · date · time" subtitle: the logistics
 * already appear once, as the When/Where lines, and repeating them under the
 * wordmark was noise.
 *
 * The calendar invitation keeps the fuller branded layout — invites are judged
 * very differently from inbox mail.
 */
function buildMinimalEmailHtml(
  payload: MeetingSharePayload,
  resources: ShareResource[],
  brand: string,
): string {
  const { meeting, branding } = payload;
  const joinUrl = joinUrlOf(payload);
  const wordmarkInk = inkOnLight(brand);
  const org = (branding.organizationName || "").trim() || branding.companyName;

  const detailLines = [
    `<strong>When:</strong> ${escapeHtml(
      [meeting.dateLabel, meeting.timeLabel].filter(Boolean).join(" · "),
    )}`,
    `<strong>Where:</strong> ${escapeHtml(whereLabel(payload))}`,
  ];
  if (meeting.duration.trim()) {
    detailLines.push(`<strong>Duration:</strong> ${escapeHtml(meeting.duration)}`);
  }

  const paragraphs: string[] = [
    `<p style="margin:0 0 18px;font-size:11px;line-height:16px;letter-spacing:1.6px;text-transform:uppercase;color:${wordmarkInk};"><font color="${wordmarkInk}">${escapeHtml(
      org,
    )}</font></p>`,
    `<h1 style="margin:0 0 14px;font-size:19px;line-height:26px;color:#111827;">${escapeHtml(
      meeting.title,
    )}</h1>`,
    `<p style="margin:0 0 16px;">${escapeHtml(
      meeting.description?.trim() || DEFAULT_BODY_COPY,
    )}</p>`,
    // The logistics sit in a bordered panel so they read as a fact box rather
    // than as more prose — and so they are skimmable on a phone.
    `<div style="margin:0 0 18px;padding:12px 16px;border:1px solid #e6eaf0;border-radius:8px;background-color:#F7F9FB;color:#374151;font-size:14px;line-height:22px;">${detailLines.join(
      "<br />",
    )}</div>`,
  ];

  if (joinUrl) {
    // One filled button in the brand's own colour, not "Join the meeting: link"
    // — the label alone, on the primary colour, is what reads as an action.
    paragraphs.push(primaryButtonHtml(joinUrl, "Join the Meeting", brand));
  }

  // Each library gets its own heading, and each item a button rather than a
  // text link — the one shape that is obvious to tap on a phone.
  paragraphs.push(...resourceSectionsHtml(resources, brand));

  paragraphs.push(
    `<p style="margin:22px 0 0;padding-top:16px;border-top:1px solid #e6eaf0;font-size:12px;line-height:18px;color:#6b7280;">${escapeHtml(
      FOOTER_DISCLAIMER,
    )}</p>`,
    `<p style="margin:8px 0 0;font-size:12px;color:#9ca3af;">Powered by PlanTelligence</p>`,
  );

  return (
    `<!DOCTYPE html>` +
    `<html lang="en"><head>` +
    `<meta charset="utf-8" />` +
    `<meta name="viewport" content="width=device-width, initial-scale=1" />` +
    `<title>${escapeHtml(buildSubject(payload, "email"))}</title>` +
    `</head>` +
    `<body style="margin:0;padding:0;background-color:#FFFFFF;">` +
    `<div style="max-width:600px;margin:0 auto;padding:24px 20px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111827;">` +
    paragraphs.join("") +
    `</div>` +
    `</body></html>`
  );
}

function buildHtml(
  payload: MeetingSharePayload,
  resources: ShareResource[],
  channel: ShareChannel,
  brand: string,
  accent: string,
): string {
  const { meeting, branding } = payload;
  const org = (branding.organizationName || "").trim();
  const joinUrl = joinUrlOf(payload);

  // Header ink on a LIGHT band. If a mail client drops the foreground colour the
  // default black is still readable; if it drops the background the black-on-white
  // fallback is still readable. A filled dark band had neither property.
  const bandTint = tintTowardWhite(brand, 0.9);
  const wordmarkInk = inkOnLight(brand);
  const buttonInk = inkOnLight(brand);

  const rows: string[] = [];

  // 1. Brand header: a light brand tint with brand-coloured type, then a solid
  // brand rule. The ink is declared on the cell, the div AND through the legacy
  // <font> element because paste sanitisers disagree about which they keep — but
  // unlike the old filled band, losing any one of them cannot make the text
  // unreadable.
  const brandLabel = org || branding.companyName;
  rows.push(
    `<tr><td bgcolor="${bandTint}" style="background-color:${bandTint};color:${wordmarkInk};padding:18px 28px 16px;font-family:Arial,Helvetica,sans-serif;">` +
      `<div style="font-size:11px;line-height:16px;letter-spacing:2px;text-transform:uppercase;color:${wordmarkInk};">` +
      `<font color="${wordmarkInk}" style="color:${wordmarkInk};">${escapeHtml(brandLabel)}</font>` +
      `</div>` +
      `</td></tr>`,
    `<tr><td style="height:4px;line-height:4px;font-size:0;background-color:${brand};">&nbsp;</td></tr>`,
  );

  // 2. Title block.
  rows.push(
    `<tr><td style="padding:26px 28px 0;">` +
      (meeting.meetingType
        ? `<div style="font-size:11px;line-height:16px;font-weight:bold;letter-spacing:1.6px;text-transform:uppercase;color:${accent};">${escapeHtml(
            meeting.meetingType,
          )}</div>`
        : "") +
      `<h1 style="margin:6px 0 0;font-size:22px;line-height:28px;color:#111827;font-weight:bold;">${escapeHtml(
        meeting.title,
      )}</h1>` +
      `</td></tr>`,
  );

  // 3. Calendar invitations lead with the logistics; emails lead with the copy.
  if (channel === "calendar") {
    const detailRows = buildDetailsRows(payload);
    if (detailRows.length > 0) {
      rows.push(
        `<tr><td style="padding:16px 28px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${detailRows.join(
          "",
        )}</table></td></tr>`,
      );
    }
  }

  // A real sentence (not just a button and links) keeps the message reading like
  // a personal note, which is also what mail filters prefer over a bare link list.
  const bodyCopy = meeting.description?.trim() || DEFAULT_BODY_COPY;
  rows.push(
    `<tr><td style="padding:16px 28px 0;"><p style="margin:0;font-size:14px;line-height:22px;color:#374151;">${escapeHtml(
      bodyCopy,
    )}</p></td></tr>`,
  );

  // 4. Join button — a padded table cell, the one shape every mail client
  //    accepts. Outlined rather than filled for the same reason as the header:
  //    a light cell with brand ink degrades to readable black-on-white if a
  //    client strips the colours, whereas a filled brand cell would not.
  if (joinUrl) {
    rows.push(
      `<tr><td style="padding:18px 28px 0;">` +
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
        `<td bgcolor="${bandTint}" style="background-color:${bandTint};border:1px solid ${brand};border-radius:6px;padding:9px 17px;">` +
        `<a href="${escapeHtml(joinUrl)}"${NEW_TAB} style="display:inline-block;font-size:13px;line-height:18px;font-weight:bold;color:${buttonInk};text-decoration:none;"><font color="${buttonInk}" style="color:${buttonInk};">Join the meeting</font></a>` +
        `</td></tr></table>` +
        `<div style="margin-top:8px;font-size:12px;line-height:18px;color:#8a94a3;">If the button does not work, copy this link: <a href="${escapeHtml(
          joinUrl,
        )}"${NEW_TAB} style="color:${brand};text-decoration:underline;">${escapeHtml(joinUrl)}</a></div>` +
        `</td></tr>`,
    );
  }

  // 5. Resources — one named section per library, each item with a button.
  if (resources.length > 0) {
    rows.push(
      `<tr><td style="padding:22px 28px 0;">${resourceSectionsHtml(
        resources,
        brand,
      ).join("")}</td></tr>`,
    );
  }

  // 6. Footer.
  rows.push(
    `<tr><td style="padding:6px 28px 24px;">` +
      `<div style="border-top:1px solid #e6eaf0;padding-top:16px;">` +
      `<div style="font-size:11px;line-height:17px;color:#8a94a3;">${escapeHtml(FOOTER_DISCLAIMER)}</div>` +
      `<div style="margin-top:8px;font-size:11px;line-height:17px;color:#b3bcc8;">Powered by PlanTelligence</div>` +
      `</div></td></tr>`,
  );

  return (
    `<!DOCTYPE html>` +
    `<html lang="en"><head>` +
    `<meta charset="utf-8" />` +
    `<meta name="viewport" content="width=device-width, initial-scale=1" />` +
    `<title>${escapeHtml(buildSubject(payload, channel))}</title>` +
    `</head>` +
    // No hidden preheader: `display:none` text is a classic spam signal and a
    // pasted email has no inbox preview text to fill anyway.
    `<body style="margin:0;padding:0;background-color:#f4f6f9;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f6f9;padding:24px 12px;">` +
    `<tr><td align="center">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background-color:#ffffff;border-radius:8px;border:1px solid #e6eaf0;font-family:Arial,Helvetica,sans-serif;">` +
    rows.join("") +
    `</table>` +
    `</td></tr></table>` +
    `</body></html>`
  );
}

function buildText(
  payload: MeetingSharePayload,
  resources: ShareResource[],
  channel: ShareChannel,
): string {
  const { meeting } = payload;
  const lines: string[] = [];

  lines.push(meeting.title);
  lines.push("");

  if (channel === "calendar") {
    lines.push("Meeting details");
    lines.push(`When: ${[meeting.dateLabel, meeting.timeLabel].filter(Boolean).join(" · ")}`);
    lines.push(`Where: ${whereLabel(payload)}`);
    if (meeting.duration) lines.push(`Duration: ${meeting.duration}`);
    if (meeting.audience) lines.push(`Audience: ${meeting.audience}`);
    const join = joinUrlOf(payload);
    if (join) lines.push(`Join: ${join}`);
    lines.push("");
  }

  lines.push(meeting.description?.trim() || DEFAULT_BODY_COPY);
  lines.push("");

  if (channel === "email") {
    const join = joinUrlOf(payload);
    if (join) {
      lines.push(`Join the meeting: ${join}`);
      lines.push("");
    }
  }

  if (resources.length > 0) {
    // Same order and headings as the HTML: Flyers, Files, Videos.
    for (const kind of RESOURCE_GROUP_ORDER) {
      const group = resources.filter((resource) => resource.kind === kind);
      if (group.length === 0) continue;
      lines.push(RESOURCE_GROUP_LABELS[kind]);
      for (const resource of group) {
        lines.push(`- ${resource.title}`);
        if (resource.description?.trim()) {
          lines.push(`  ${resource.description.trim()}`);
        }
        lines.push(
          `  ${actionLabel(resource)}: ${normalizeExternalUrl(resource.url)}`,
        );
      }
      lines.push("");
    }
  }

  lines.push(FOOTER_DISCLAIMER);
  lines.push("Powered by PlanTelligence");

  return lines.join("\n");
}

/** First sentence-ish, capped — used by the short compose draft. */
function shortDescription(text: string, max = 160): string {
  const trimmed = (text || "").trim();
  if (trimmed.length <= max) return trimmed;
  const cut = trimmed.slice(0, max);
  const boundary = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"));
  return boundary > 40 ? cut.slice(0, boundary + 1) : `${cut.trimEnd()}…`;
}

/**
 * The draft body carried by the compose deep link.
 *
 * It must be SHORT: Gmail and Outlook silently drop the body parameter once the
 * URL passes roughly 2 KB. This is a compact text summary (no resource list, no
 * disclaimer) so the draft is never empty. The designed HTML version is copied
 * to the clipboard at click time, so Ctrl+A / Ctrl+V replaces this summary with
 * the branded email.
 */
export function buildComposeText(payload: MeetingSharePayload): string {
  const { meeting } = payload;
  const lines: string[] = [meeting.title];

  lines.push("");
  lines.push(
    shortDescription(meeting.description?.trim() || DEFAULT_BODY_COPY),
  );
  lines.push("");
  lines.push(
    `When: ${[meeting.dateLabel, meeting.timeLabel].filter(Boolean).join(" · ")}`,
  );
  lines.push(`Where: ${whereLabel(payload)}`);

  const join = joinUrlOf(payload);
  if (join) {
    lines.push("");
    lines.push(`Join: ${join}`);
  }

  lines.push("");
  lines.push(`Open the portal: ${portalUrlOf(payload)}`);
  return lines.join("\n");
}

/**
 * Text-only message. Two URLs at most (join + the plan's resources page);
 * resources are named but not linked, because every extra link to a young
 * domain raises the spam score. This is the shape Gmail and Outlook treat as
 * ordinary person-to-person mail.
 */
function buildPlainEmailText(
  payload: MeetingSharePayload,
  resources: ShareResource[],
): string {
  const { meeting } = payload;
  const lines: string[] = [];

  lines.push(meeting.title);
  lines.push("");
  lines.push(meeting.description?.trim() || DEFAULT_BODY_COPY);
  lines.push("");
  lines.push(
    `When: ${[meeting.dateLabel, meeting.timeLabel].filter(Boolean).join(" · ")}`,
  );
  lines.push(`Where: ${whereLabel(payload)}`);

  const joinUrl = joinUrlOf(payload);
  if (joinUrl) {
    lines.push("");
    lines.push(`Join the meeting: ${joinUrl}`);
  }

  if (resources.length > 0) {
    for (const kind of RESOURCE_GROUP_ORDER) {
      const group = resources.filter((resource) => resource.kind === kind);
      if (group.length === 0) continue;
      lines.push("");
      lines.push(`${RESOURCE_GROUP_LABELS[kind]} (on your benefits portal):`);
      for (const resource of group) {
        lines.push(`- ${resource.title}`);
      }
    }
  }

  lines.push("");
  lines.push(FOOTER_DISCLAIMER);
  lines.push("Powered by PlanTelligence");

  return lines.join("\n");
}

/** Preview-only wrapper: the plain text with its line breaks intact. */
function buildPlainPreviewHtml(text: string): string {
  return (
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8" />` +
    `<title>Plain text email</title></head>` +
    `<body style="margin:0;padding:0;background-color:#FFFFFF;">` +
    `<div style="max-width:600px;margin:0 auto;padding:24px 20px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#111827;white-space:pre-wrap;">` +
    escapeHtml(text) +
    `</div></body></html>`
  );
}

/**
 * Render the payload into the three things a clipboard write needs.
 *
 * Pure and synchronous so the dialog can rebuild on every toggle and the tests
 * can assert on the exact strings.
 */
export function buildShareContent(
  payload: MeetingSharePayload,
  options: ShareContentOptions,
): ShareContent {
  const resources = selectResources(payload.resources, options.resourceIds);
  const brand = normalizeHexColor(payload.branding.brandColor, DEFAULT_BRAND);
  const accent = normalizeHexColor(
    payload.branding.secondaryColor,
    DEFAULT_SECONDARY,
  );

  if (options.channel === "plain") {
    const text = buildPlainEmailText(payload, resources);
    return {
      subject: buildSubject(payload, "email"),
      // The dialog writes text only; this HTML exists so the preview can show
      // exactly what will be pasted.
      html: buildPlainPreviewHtml(text),
      text,
    };
  }

  return {
    subject: buildSubject(payload, options.channel),
    html:
      options.channel === "email"
        ? buildMinimalEmailHtml(payload, resources, brand)
        : buildHtml(payload, resources, "calendar", brand, accent),
    text: buildText(payload, resources, options.channel),
  };
}
