import { NextRequest, NextResponse } from "next/server";
import {
  extractTypographySignals,
  inferThemeFromSignals,
  summarizeSignalsForModel,
  type TypographyThemeSuggestion,
} from "@/lib/typography-extraction";
import { isTypographyThemeId } from "@/lib/typography-themes";

/**
 * Suggest one of the four portal typography themes for a plan, based on the
 * typography of the plan's company website.
 *
 * Mirrors /api/gemini/suggest-colors: deterministic extraction happens locally,
 * then Gemini makes the judgement call. Unlike the color route we degrade to the
 * deterministic mapping instead of failing when the model is unavailable, so a
 * readable site always produces a usable suggestion.
 *
 * When the site itself cannot be read (bot walls, DNS errors, timeouts) the
 * route answers with a machine-readable `code` plus the upstream `status`, so
 * the client can say exactly what happened instead of blaming "the URL".
 */

const API_KEY = process.env.GEMINI_API_KEY || "";
const MODEL = "gemini-3.5-flash-lite";

const FETCH_TIMEOUT_MS = 12_000;
/** Cap the HTML we scan so a huge page cannot blow up the parse or the prompt. */
const MAX_HTML_BYTES = 1_500_000;
/** Font declarations often live in external stylesheets; read a few as a second chance. */
const MAX_STYLESHEETS = 3;
const MAX_CSS_BYTES = 400_000;
const CSS_FETCH_TIMEOUT_MS = 6_000;

/**
 * A realistic browser UA — a self-identifying bot UA is rejected outright by
 * many WAFs (Akamai, Cloudflare) before the request even reaches the origin.
 */
const REQUEST_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
  "Upgrade-Insecure-Requests": "1",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-User": "?1",
};

const THEME_CATALOG = [
  {
    id: "classic",
    headline: "serif (Playfair Display)",
    body: "sans-serif (Outfit)",
  },
  {
    id: "modern",
    headline: "sans-serif (Sora)",
    body: "sans-serif (Outfit)",
  },
  {
    id: "editorial",
    headline: "serif (Playfair Display)",
    body: "serif (Lora)",
  },
  {
    id: "contemporary",
    headline: "sans-serif (Sora)",
    body: "serif (Lora)",
  },
] as const;

const SYSTEM_PROMPT = `You are a typography strategist for a financial services platform.

You are given font signals extracted from an organization's website. Choose the ONE portal typography theme that best matches the site's existing typographic character.

Available themes (id → headline font, body font):
${THEME_CATALOG.map((t) => `- ${t.id}: headline ${t.headline}, body ${t.body}`).join("\n")}

Rules:
- Match the site's *headline* personality to the theme headline, and the site's *body copy* to the theme body.
- Serif headings suggest a serif headline theme (classic or editorial).
- Sans-serif headings suggest a sans headline theme (modern or contemporary).
- Serif body copy suggests a serif body theme (editorial or contemporary).
- Prefer the site's actual fonts; if signals conflict or are thin, favour the closest match and lower your confidence.
- NEVER return a theme id other than: classic, modern, editorial, contemporary.
- Return valid JSON ONLY, with no markdown fences or commentary, in exactly this shape:
{"theme":"classic","reason":"one sentence","confidence":"high"}`;

// ── URL safety ───────────────────────────────────────────────────────────────

/** Block loopback / private / link-local hosts so this cannot probe the network. */
function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  // IPv6 literals arrive wrapped in brackets, e.g. "[::1]".
  if (h.startsWith("[")) {
    return (
      h.startsWith("[::1]") ||
      h.startsWith("[fc") ||
      h.startsWith("[fd") ||
      h.startsWith("[fe80")
    );
  }
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31)
    );
  }
  return false;
}

function normalizeWebsiteUrl(input: unknown): URL | null {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw) return null;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.hostname;
    // Require a real domain or IP literal, and refuse internal targets.
    if (!host.includes(".") && !host.startsWith("[")) return null;
    if (isPrivateHost(host)) return null;
    return url;
  } catch {
    return null;
  }
}

// ── Page fetching ────────────────────────────────────────────────────────────

type SiteFailureCode =
  | "blocked"
  | "not_found"
  | "timeout"
  | "unreachable"
  | "not_html"
  | "http_error";

interface SiteFailure {
  code: SiteFailureCode;
  /** Upstream HTTP status, when one was actually received. */
  status?: number;
}

interface PageFetchResult {
  html: string;
  finalUrl: URL;
  failure?: SiteFailure;
}

/** Map an upstream HTTP status onto the failure the advisor should be told about. */
function failureForStatus(status: number): SiteFailure {
  if (status === 401 || status === 403 || status === 429 || status === 451) {
    return { code: "blocked", status };
  }
  if (status === 404 || status === 410) {
    return { code: "not_found", status };
  }
  if (status === 408 || status === 504) {
    return { code: "timeout", status };
  }
  if (status >= 500) {
    return { code: "unreachable", status };
  }
  return { code: "http_error", status };
}

/**
 * Some WAFs answer with HTTP 200 and a challenge page ("Access Denied",
 * "Just a moment…", …). Treat those as a block so we never claim the site had
 * "no fonts" when the site never actually served its page.
 */
const BLOCKED_PAGE_TITLE_RE =
  /<title[^>]*>[^<]*(access denied|403 forbidden|just a moment|attention required|request blocked|access to this page has been denied|checking your browser|are you a robot|security check)[^<]*<\/title>/i;
const BLOCKED_PAGE_MARKERS = [
  /errors\.edgesuite\.net/i,
  /cf-chl-|cf_chl_|__cf_chl/i,
  /challenge-platform/i,
  /_Incapsula_Resource/i,
  /px-captcha/i,
];

function looksLikeBlockPage(html: string): boolean {
  const sample = html.slice(0, 30_000);
  if (BLOCKED_PAGE_TITLE_RE.test(sample)) return true;
  return BLOCKED_PAGE_MARKERS.some((re) => re.test(sample));
}

/** Fetch one candidate URL, turning every failure mode into a structured reason. */
async function fetchOnce(url: URL): Promise<PageFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url.toString(), {
      redirect: "follow",
      signal: controller.signal,
      headers: REQUEST_HEADERS,
    });

    let finalUrl = url;
    try {
      if (res.url) finalUrl = new URL(res.url);
    } catch {
      // Keep the requested URL when the response URL cannot be parsed.
    }

    if (!res.ok) {
      return { html: "", finalUrl, failure: failureForStatus(res.status) };
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (contentType && !contentType.includes("html") && !contentType.includes("text")) {
      return {
        html: "",
        finalUrl,
        failure: { code: "not_html", status: res.status },
      };
    }

    const text = (await res.text()).slice(0, MAX_HTML_BYTES);
    if (!text.trim()) {
      return {
        html: "",
        finalUrl,
        failure: { code: "unreachable", status: res.status },
      };
    }

    if (looksLikeBlockPage(text)) {
      return {
        html: "",
        finalUrl,
        failure: { code: "blocked", status: res.status },
      };
    }

    return { html: text, finalUrl };
  } catch (error: any) {
    const aborted = error?.name === "AbortError" || controller.signal.aborted;
    return {
      html: "",
      finalUrl: url,
      failure: { code: aborted ? "timeout" : "unreachable" },
    };
  } finally {
    clearTimeout(timer);
  }
}

const FAILURE_PRIORITY: Record<SiteFailureCode, number> = {
  blocked: 5,
  not_html: 4,
  not_found: 3,
  http_error: 2,
  unreachable: 2,
  timeout: 1,
};

/**
 * Candidate URLs for one company website: HTTPS first, then the supplied form,
 * then the `www.` host (apex domains sometimes 403 or fail to resolve while
 * `www` serves the site).
 */
function candidateUrls(url: URL): URL[] {
  const candidates: URL[] = [];
  const push = (candidate: URL) => {
    const key = candidate.toString();
    if (!candidates.some((c) => c.toString() === key)) candidates.push(candidate);
  };

  if (url.protocol === "http:") {
    const httpsUrl = new URL(url.toString());
    httpsUrl.protocol = "https:";
    push(httpsUrl);
  }
  push(url);

  const host = url.hostname;
  const isIpLiteral =
    /^\[.*\]$/.test(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  if (!isIpLiteral && !host.toLowerCase().startsWith("www.")) {
    const wwwUrl = new URL(url.toString());
    wwwUrl.protocol = "https:";
    wwwUrl.hostname = `www.${host}`;
    push(wwwUrl);
  }

  return candidates;
}

async function fetchPage(url: URL): Promise<PageFetchResult> {
  let bestFailure: SiteFailure | undefined;
  let lastUrl = url;

  for (const candidate of candidateUrls(url)) {
    const result = await fetchOnce(candidate);
    if (!result.failure) return result;

    lastUrl = result.finalUrl;
    if (
      !bestFailure ||
      FAILURE_PRIORITY[result.failure.code] > FAILURE_PRIORITY[bestFailure.code]
    ) {
      bestFailure = result.failure;
    }

    // A timeout means the host did not answer at all — trying another host name
    // would only burn a second full timeout. Every other failure answers fast.
    if (result.failure.code === "timeout") break;
  }

  return {
    html: "",
    finalUrl: lastUrl,
    failure: bestFailure ?? { code: "unreachable" },
  };
}

// ── External stylesheets ─────────────────────────────────────────────────────

/** Stylesheet links found in the page, resolved against its final URL. */
function extractStylesheetUrls(html: string, base: URL): URL[] {
  const urls: URL[] = [];
  const seen = new Set<string>();

  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    if (!/\brel\s*=\s*["'][^"']*stylesheet/i.test(tag)) continue;
    const href =
      tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1] ??
      tag.match(/\bhref\s*=\s*([^\s>]+)/i)?.[1];
    if (!href || /^(data:|javascript:|mailto:)/i.test(href)) continue;

    try {
      const resolved = new URL(href, base);
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      if (isPrivateHost(resolved.hostname)) continue;
      const key = resolved.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      urls.push(resolved);
      if (urls.length >= MAX_STYLESHEETS) break;
    } catch {
      // A malformed href simply cannot be fetched.
    }
  }

  return urls;
}

async function fetchStylesheet(url: URL): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CSS_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url.toString(), {
      redirect: "follow",
      signal: controller.signal,
      headers: REQUEST_HEADERS,
    });
    if (!res.ok) return "";
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (
      contentType &&
      (contentType.includes("image") || contentType.includes("javascript"))
    ) {
      return "";
    }
    const text = await res.text();
    return text.slice(0, MAX_CSS_BYTES);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

// ── Failure copy at the API boundary ─────────────────────────────────────────

function failureMessage(failure: SiteFailure): string {
  switch (failure.code) {
    case "blocked":
      return failure.status && failure.status !== 200
        ? `The website blocked automated analysis (HTTP ${failure.status}).`
        : "The website served a bot-protection page instead of its content.";
    case "not_found":
      return `The website was not found (HTTP ${failure.status ?? 404}).`;
    case "timeout":
      return "The website did not respond in time.";
    case "not_html":
      return "The address returned a file rather than a web page.";
    case "http_error":
      return `The website returned an error (HTTP ${failure.status ?? 0}).`;
    default:
      return "The website could not be reached.";
  }
}

// ── Gemini ───────────────────────────────────────────────────────────────────

function parseModelAnswer(raw: string): TypographyThemeSuggestion | null {
  let jsonStr = (raw || "").trim();
  const fence = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) jsonStr = fence[1].trim();
  if (!jsonStr) return null;

  let parsed: any;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    const block = jsonStr.match(/\{[\s\S]*\}/);
    if (!block) return null;
    try {
      parsed = JSON.parse(block[0]);
    } catch {
      return null;
    }
  }

  const themeId = String(parsed?.theme ?? parsed?.id ?? "").trim().toLowerCase();
  if (!isTypographyThemeId(themeId)) return null;

  const confidenceRaw = String(parsed?.confidence ?? "").trim().toLowerCase();
  const confidence: TypographyThemeSuggestion["confidence"] =
    confidenceRaw === "high" || confidenceRaw === "medium" || confidenceRaw === "low"
      ? confidenceRaw
      : "medium";

  const reason =
    typeof parsed?.reason === "string" && parsed.reason.trim()
      ? parsed.reason.trim()
      : "";

  return { theme: themeId, reason, confidence, source: "ai" };
}

async function askGemini(
  signalsSummary: ReturnType<typeof summarizeSignalsForModel>,
  organizationName: string,
  siteUrl: string,
): Promise<TypographyThemeSuggestion | null> {
  if (!API_KEY) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`;
  const userPrompt = `organization_name:
${organizationName || ""}

website:
${siteUrl}

extracted_font_signals:
${JSON.stringify(signalsSummary, null, 2)}

Choose the single best matching theme.`;

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 256 },
      }),
    });

    if (!response.ok) return null;
    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return parseModelAnswer(rawText);
  } catch {
    return null;
  }
}

// ── Handler ──────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const { websiteUrl, organizationName } = body || {};

    const url = normalizeWebsiteUrl(websiteUrl);
    if (!url) {
      return NextResponse.json(
        {
          error: "A valid public company website URL is required",
          code: "invalid_url",
        },
        { status: 400 },
      );
    }

    const page = await fetchPage(url);
    if (!page.html) {
      const failure: SiteFailure = page.failure ?? { code: "unreachable" };
      return NextResponse.json(
        {
          error: failureMessage(failure),
          code: failure.code,
          status: failure.status ?? null,
        },
        { status: 422 },
      );
    }

    // Font declarations frequently live in external stylesheets rather than the
    // HTML. When the page itself yields little, read a few stylesheets and scan
    // those too — this is what makes most modern sites resolvable at all.
    let signals = extractTypographySignals(page.html);
    if (signals.empty || signals.fonts.length < 4) {
      const stylesheetUrls = extractStylesheetUrls(page.html, page.finalUrl);
      if (stylesheetUrls.length > 0) {
        const cssChunks = await Promise.all(
          stylesheetUrls.map((stylesheetUrl) => fetchStylesheet(stylesheetUrl)),
        );
        const css = cssChunks.filter(Boolean).join("\n");
        if (css.trim()) {
          signals = extractTypographySignals(`${page.html}\n${css}`);
        }
      }
    }

    if (signals.empty) {
      return NextResponse.json(
        {
          error:
            "No font information could be read from the page or its stylesheets.",
          code: "no_fonts",
        },
        { status: 422 },
      );
    }

    const heuristic = inferThemeFromSignals(signals);
    const summary = summarizeSignalsForModel(signals);

    const ai = await askGemini(
      summary,
      typeof organizationName === "string" ? organizationName : "",
      page.finalUrl.toString(),
    );

    const suggestion = ai || heuristic;

    return NextResponse.json({
      theme: suggestion.theme,
      reason: suggestion.reason,
      confidence: suggestion.confidence,
      source: suggestion.source,
      detected: summary,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Internal server error", code: "server" },
      { status: 500 },
    );
  }
}
