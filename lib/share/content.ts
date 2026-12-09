import type {
  MeetingSharePayload,
  ShareChannel,
  ShareContent,
  ShareContentOptions,
  ShareResource,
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

function buildResourceRows(
  resources: ShareResource[],
  brand: string,
): string[] {
  return resources.map((resource) => {
    const title = escapeHtml(resource.title);
    const url = escapeHtml(normalizeExternalUrl(resource.url));
    const description = resource.description?.trim()
      ? `<div style="margin-top:3px;font-size:13px;line-height:19px;color:#5b6573;">${escapeHtml(
          resource.description,
        )}</div>`
      : "";
    return (
      `<tr><td style="padding:0 0 14px;">` +
      `<div style="font-size:14px;line-height:20px;color:#1f2937;font-weight:bold;">${title}</div>` +
      description +
      `<div style="margin-top:4px;"><a href="${url}"${NEW_TAB} style="color:${brand};font-size:13px;line-height:19px;text-decoration:underline;">${escapeHtml(
        resource.ctaLabel,
      )} &rarr;</a></div>` +
      `</td></tr>`
    );
  });
}

/**
 * The email body: deliberately plain.
 *
 * This mirrors what `sendContactFormEmail` does for person-to-person mail — no
 * banner, no background blocks, no button, no images, no tables, no uppercase
 * masthead. Mail providers classify that template shape as bulk/promotional (and
 * frequently as junk when the link domain is young), while a short letter with a
 * few coloured links reads as a real message. The brand still shows: wordmark,
 * title typography, and brand-coloured links.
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
  const portalUrl = portalUrlOf(payload);
  const wordmarkInk = inkOnLight(brand);
  const org = (branding.organizationName || "").trim() || branding.companyName;

  const meta = [branding.companyName, meeting.dateLabel, meeting.timeLabel]
    .filter((part) => (part || "").trim())
    .join(" · ");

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
    `<h1 style="margin:0 0 6px;font-size:19px;line-height:26px;color:#111827;">${escapeHtml(
      meeting.title,
    )}</h1>`,
    `<p style="margin:0 0 18px;font-size:13px;line-height:20px;color:#4b5563;">${escapeHtml(
      meta,
    )}</p>`,
    `<p style="margin:0 0 16px;">${escapeHtml(
      meeting.description?.trim() || DEFAULT_BODY_COPY,
    )}</p>`,
    `<p style="margin:0 0 16px;color:#374151;">${detailLines.join("<br />")}</p>`,
  ];

  if (joinUrl) {
    // A short link label, not the raw URL: Teams/Zoom links are hundreds of
    // encoded characters, which reads like a phishing redirect rather than a
    // personal note.
    paragraphs.push(
      `<p style="margin:0 0 16px;">Join the meeting: <a href="${escapeHtml(
        joinUrl,
      )}"${NEW_TAB} style="color:${brand};">Join the meeting</a></p>`,
    );
  }

  if (resources.length > 0) {
    const items = resources
      .map((resource) => {
        const description = resource.description?.trim()
          ? `<span style="color:#6b7280;"> — ${escapeHtml(
              resource.description.trim(),
            )}</span>`
          : "";
        return `<p style="margin:0 0 8px;"><a href="${escapeHtml(
          normalizeExternalUrl(resource.url),
        )}"${NEW_TAB} style="color:${brand};text-decoration:underline;">${escapeHtml(
          resource.title,
        )}</a>${description}</p>`;
      })
      .join("");
    paragraphs.push(
      `<p style="margin:0 0 6px;font-weight:bold;">Meeting resources</p>${items}`,
    );
  }

  paragraphs.push(
    `<p style="margin:16px 0 0;font-size:13px;"><a href="${escapeHtml(
      portalUrl,
    )}"${NEW_TAB} style="color:${brand};">View all meeting resources</a></p>`,
    `<p style="margin:20px 0 0;font-size:12px;line-height:18px;color:#6b7280;">${escapeHtml(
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
  const portalUrl = portalUrlOf(payload);

  // Header ink on a LIGHT band. If a mail client drops the foreground colour the
  // default black is still readable; if it drops the background the black-on-white
  // fallback is still readable. A filled dark band had neither property.
  const bandTint = tintTowardWhite(brand, 0.9);
  const wordmarkInk = inkOnLight(brand);
  const buttonInk = inkOnLight(brand);

  const metaLine = [branding.companyName, meeting.dateLabel, meeting.timeLabel]
    .filter((part) => (part || "").trim())
    .map((part) => escapeHtml(part))
    .join(" &middot; ");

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
      `<div style="margin-top:8px;font-size:13px;line-height:20px;color:#5b6573;">${metaLine}</div>` +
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

  // 5. Resources — always visible text links so a client that blocks images (or
  //    strips the button) still leaves the advisor something clickable.
  if (resources.length > 0) {
    rows.push(
      `<tr><td style="padding:22px 28px 0;">` +
        `<div style="font-size:11px;line-height:16px;font-weight:bold;letter-spacing:1.4px;text-transform:uppercase;color:#8a94a3;border-top:1px solid #e6eaf0;padding-top:16px;">Meeting Resources</div>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;border-collapse:collapse;">${buildResourceRows(
          resources,
          brand,
        ).join("")}</table>` +
        `</td></tr>`,
    );
  }

  // 6. Footer.
  rows.push(
    `<tr><td style="padding:6px 28px 24px;">` +
      `<div style="border-top:1px solid #e6eaf0;padding-top:16px;">` +
      `<div style="font-size:11px;line-height:17px;color:#8a94a3;">${escapeHtml(FOOTER_DISCLAIMER)}</div>` +
      `<div style="margin-top:8px;font-size:11px;line-height:17px;color:#8a94a3;">View all meeting resources: <a href="${escapeHtml(
        portalUrl,
      )}"${NEW_TAB} style="color:${brand};text-decoration:underline;">${escapeHtml(
        portalUrl,
      )}</a></div>` +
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
  const { meeting, branding } = payload;
  const lines: string[] = [];

  lines.push(meeting.title);
  const meta = [branding.companyName, meeting.dateLabel, meeting.timeLabel]
    .filter((part) => (part || "").trim())
    .join(" · ");
  if (meta) lines.push(meta);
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
    lines.push("Meeting Resources");
    for (const resource of resources) {
      lines.push(`- ${resource.title}`);
      if (resource.description?.trim()) {
        lines.push(`  ${resource.description.trim()}`);
      }
      lines.push(
        `  ${resource.ctaLabel}: ${normalizeExternalUrl(resource.url)}`,
      );
    }
    lines.push("");
  }

  lines.push(`View all meeting resources: ${portalUrlOf(payload)}`);
  lines.push("");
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
  const { meeting, branding } = payload;
  const lines: string[] = [meeting.title];
  const meta = [branding.companyName, meeting.dateLabel, meeting.timeLabel]
    .filter((part) => (part || "").trim())
    .join(" · ");
  if (meta) lines.push(meta);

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
 * Text-only message. Two URLs at most (join + portal); resources are named but
 * not linked, because every extra link to a young domain raises the spam score.
 * This is the shape Gmail and Outlook treat as ordinary person-to-person mail.
 */
function buildPlainEmailText(
  payload: MeetingSharePayload,
  resources: ShareResource[],
): string {
  const { meeting, branding } = payload;
  const lines: string[] = [];

  lines.push(meeting.title);
  const meta = [branding.companyName, meeting.dateLabel, meeting.timeLabel]
    .filter((part) => (part || "").trim())
    .join(" · ");
  if (meta) lines.push(meta);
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
    lines.push("");
    lines.push("Meeting resources (on your benefits portal):");
    for (const resource of resources) {
      lines.push(`- ${resource.title}`);
    }
  }

  lines.push("");
  lines.push(`Open the portal: ${portalUrlOf(payload)}`);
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
