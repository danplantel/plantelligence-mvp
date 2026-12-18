/**
 * Standardized AI document naming.
 *
 * Every AI-suggested benefits-document title is normalized here — both when
 * the model answers (the suggest-name API route) and when the uploader applies
 * the suggestion — so a title never becomes an employer/plan name, a file name,
 * or an ad-hoc phrase.
 *
 * Convention: `[Document Type]` or `[Document Type] - [Coverage Type]`
 *
 *  - Document Type: a concise Title Case noun phrase naming what the document
 *    is (e.g. "Summary Plan Description", "Enrollment Guide",
 *    "Beneficiary Designation Form").
 *  - Coverage Type (optional): ONLY a generic benefit coverage — Medical,
 *    Dental, Vision, Life, Disability, Retirement, 401(k), 403(b), 457(b),
 *    HSA, FSA, HRA, Accident, Critical Illness, Hospital Indemnity, EAP, PTO,
 *    Wellness. It is never an employer, plan, provider, or carrier name.
 *  - Never included: employer/company/plan names, advisor/provider/carrier
 *    names, group/policy/contract/form numbers, revision codes, dates or years,
 *    the file name, file extensions, or the word "PDF".
 *  - Casing: Title Case, short connector words lowercase, acronyms preserved
 *    (401(k), 403(b), HSA, FSA, PPO, HMO, HDHP, QDIA, SPD, SBC, EAP, PTO …).
 *  - Length: capped at {@link DOCUMENT_NAME_MAX_LENGTH} at a word boundary —
 *    the Document Name field in the upload review UI accepts 60 characters.
 */

/** The longest document name the upload review UI accepts. */
export const DOCUMENT_NAME_MAX_LENGTH = 60;

interface CoverageRule {
  keywords: string[];
  display: string;
}

const GENERIC_COVERAGES: CoverageRule[] = [
  { keywords: ["medical", "health", "group health"], display: "Medical" },
  { keywords: ["dental"], display: "Dental" },
  { keywords: ["vision"], display: "Vision" },
  { keywords: ["life insurance", "group life", "life"], display: "Life" },
  {
    keywords: [
      "disability",
      "short term disability",
      "long term disability",
    ],
    display: "Disability",
  },
  { keywords: ["retirement"], display: "Retirement" },
  { keywords: ["401(k)", "401k"], display: "401(k)" },
  { keywords: ["403(b)", "403b"], display: "403(b)" },
  { keywords: ["457(b)", "457b"], display: "457(b)" },
  { keywords: ["hsa", "health savings account"], display: "HSA" },
  { keywords: ["fsa", "flexible spending account"], display: "FSA" },
  { keywords: ["hra", "health reimbursement arrangement"], display: "HRA" },
  { keywords: ["accident"], display: "Accident" },
  { keywords: ["critical illness"], display: "Critical Illness" },
  { keywords: ["hospital indemnity"], display: "Hospital Indemnity" },
  { keywords: ["eap", "employee assistance program"], display: "EAP" },
  { keywords: ["pto", "paid time off"], display: "PTO" },
  { keywords: ["wellness"], display: "Wellness" },
];

/**
 * Spanish coverage names. Spanish documents keep a Spanish document name, so
 * the coverage segment is rendered in Spanish (and English model output such
 * as "Retirement" is translated to its Spanish equivalent).
 */
const GENERIC_COVERAGES_ES: CoverageRule[] = [
  {
    keywords: ["médico", "medico", "médica", "medica", "salud", "medical", "health", "group health"],
    display: "Médico",
  },
  { keywords: ["dental"], display: "Dental" },
  { keywords: ["visión", "vision"], display: "Visión" },
  { keywords: ["vida", "life", "group life", "seguro de vida"], display: "Vida" },
  {
    keywords: ["discapacidad", "incapacidad", "disability"],
    display: "Discapacidad",
  },
  { keywords: ["jubilación", "jubilacion", "retiro", "retirement"], display: "Jubilación" },
  { keywords: ["401(k)", "401k"], display: "401(k)" },
  { keywords: ["403(b)", "403b"], display: "403(b)" },
  { keywords: ["457(b)", "457b"], display: "457(b)" },
  { keywords: ["hsa", "cuenta de ahorros de salud", "health savings account"], display: "HSA" },
  { keywords: ["fsa", "cuenta de gastos flexibles", "flexible spending account"], display: "FSA" },
  { keywords: ["hra", "acuerdo de reembolso de salud", "health reimbursement arrangement"], display: "HRA" },
  { keywords: ["accidente", "accidentes", "accident"], display: "Accidentes" },
  {
    keywords: ["enfermedad crítica", "enfermedad critica", "enfermedad grave", "critical illness"],
    display: "Enfermedad Crítica",
  },
  {
    keywords: ["indemnización hospitalaria", "indemnizacion hospitalaria", "hospital indemnity"],
    display: "Indemnización Hospitalaria",
  },
  { keywords: ["eap", "programa de asistencia al empleado", "employee assistance program"], display: "EAP" },
  { keywords: ["pto", "tiempo libre pagado", "vacaciones", "paid time off"], display: "PTO" },
  { keywords: ["bienestar", "wellness"], display: "Bienestar" },
];

/** Spanish connector words that stay lowercase inside a document name. */
const SMALL_WORDS_ES = new Set([
  "a",
  "al",
  "ante",
  "bajo",
  "con",
  "contra",
  "de",
  "del",
  "desde",
  "durante",
  "e",
  "el",
  "en",
  "entre",
  "hacia",
  "hasta",
  "la",
  "las",
  "lo",
  "los",
  "o",
  "para",
  "por",
  "que",
  "se",
  "sin",
  "sobre",
  "su",
  "sus",
  "tras",
  "u",
  "un",
  "una",
  "unas",
  "unos",
  "y",
]);

const SMALL_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "but",
  "by",
  "for",
  "from",
  "in",
  "into",
  "nor",
  "of",
  "on",
  "onto",
  "or",
  "over",
  "per",
  "the",
  "to",
  "up",
  "via",
  "vs",
  "with",
  "within",
  "without",
]);

/** Canonical casing for benefits acronyms / plan-type tokens. */
const KNOWN_ACRONYMS: Record<string, string> = {
  "401(k)": "401(k)",
  "401k": "401(k)",
  "403(b)": "403(b)",
  "403b": "403(b)",
  "457(b)": "457(b)",
  "457b": "457(b)",
  "ad&d": "AD&D",
  cobra: "COBRA",
  eap: "EAP",
  epo: "EPO",
  fsa: "FSA",
  hdhp: "HDHP",
  hipaa: "HIPAA",
  hmo: "HMO",
  hra: "HRA",
  hsa: "HSA",
  ltd: "LTD",
  pos: "POS",
  ppo: "PPO",
  pto: "PTO",
  qdia: "QDIA",
  sbc: "SBC",
  spd: "SPD",
  std: "STD",
  i: "I",
  ii: "II",
  iii: "III",
  iv: "IV",
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Lowercase alphanumeric key used for coverage matching ("401(k)" → "401 k").
 *  Diacritics are folded so "jubilación" matches the same key as "jubilacion". */
function normalizeKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Find the generic coverage in a qualifier phrase, preferring the longest
 * match so "Health Savings Account" resolves to HSA rather than Medical.
 * Returns null when the qualifier is a plan/company name rather than a
 * recognized coverage type.
 */
function pickGenericCoverage(
  rawQualifier: string,
  language: DocumentTitleLanguage = "en",
): string | null {
  const key = normalizeKey(rawQualifier);
  if (!key) return null;

  const candidates: { keyword: string; display: string }[] = [];
  const rules = language === "es" ? GENERIC_COVERAGES_ES : GENERIC_COVERAGES;
  for (const rule of rules) {
    for (const keyword of rule.keywords) {
      const normalizedKeyword = normalizeKey(keyword);
      if (!normalizedKeyword) continue;
      if (key === normalizedKeyword) return rule.display;
      candidates.push({ keyword: normalizedKeyword, display: rule.display });
    }
  }

  let best: { keyword: string; display: string } | null = null;
  for (const candidate of candidates) {
    const pattern = new RegExp(
      `(?:^| )${escapeRegExp(candidate.keyword)}(?: |$)`,
    );
    if (!pattern.test(key)) continue;
    if (!best || candidate.keyword.length > best.keyword.length) {
      best = candidate;
    }
  }
  return best?.display ?? null;
}

function caseToken(
  token: string,
  index: number,
  total: number,
  language: DocumentTitleLanguage = "en",
): string {
  if (!token) return token;

  // Preserve a trailing punctuation tail; do NOT strip ")" because tokens such
  // as "401(k)" end with one as part of the name.
  const tailMatch = token.match(/[,.;:!?]+$/);
  const tail = tailMatch ? tailMatch[0] : "";
  const head = tail ? token.slice(0, -tail.length) : token;

  const leadingMatch = head.match(/^[("'“]+/);
  const leading = leadingMatch ? leadingMatch[0] : "";
  const core = leading ? head.slice(leading.length) : head;

  if (!core) return token;
  if (core === "&") return leading + core + tail;

  const lower = core.toLowerCase();
  const known = KNOWN_ACRONYMS[lower];
  if (known) return leading + known + tail;

  // Mixed alphanumeric tokens that are not known acronyms (e.g. "404a") keep
  // their shape rather than being re-cased.
  if (/\d/.test(core)) return leading + core + tail;

  const smallWords = language === "es" ? SMALL_WORDS_ES : SMALL_WORDS;
  if (smallWords.has(lower) && index > 0 && index < total - 1) {
    return leading + lower + tail;
  }

  if (core.includes("-")) {
    const parts = core.split("-").map((part) => {
      if (!part) return part;
      const partLower = part.toLowerCase();
      const acronym = KNOWN_ACRONYMS[partLower];
      if (acronym) return acronym;
      if (smallWords.has(partLower)) return partLower;
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    });
    return leading + parts.join("-") + tail;
  }

  return leading + core.charAt(0).toUpperCase() + core.slice(1).toLowerCase() + tail;
}

function titleCasePhrase(
  phrase: string,
  language: DocumentTitleLanguage = "en",
): string {
  const tokens = phrase.split(/\s+/).filter(Boolean);
  return tokens
    .map((token, i) => caseToken(token, i, tokens.length, language))
    .join(" ");
}

function clampAtWordBoundary(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  const slice = text.slice(0, maxLength);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > 0 ? slice.slice(0, lastSpace) : slice;
  const trimmed = cut.replace(/[\s,;:.\-|]+$/g, "");
  return trimmed || text.slice(0, maxLength).trim();
}

/** Language of the document whose name is being standardized. */
export type DocumentTitleLanguage = "en" | "es";

export interface DocumentTitleOptions {
  /** The plan's company / employer name — must never appear in a title. */
  companyName?: string | null;
  /** Optional plan name — must never appear in a title. */
  planName?: string | null;
  /**
   * Document language. Spanish documents keep Spanish connector casing and a
   * Spanish coverage name (e.g. "Folleto de Inscripción - Jubilación") instead
   * of being forced through the English Title Case + English coverage rules.
   */
  language?: DocumentTitleLanguage;
}

/**
 * Normalize a raw title into the standardized document-name convention.
 *
 * Returns "" when nothing meaningful is left (so callers can fall back to the
 * file name rather than persisting a plan name or a bare year).
 */
export function standardizeDocumentTitle(
  rawTitle: string,
  options: DocumentTitleOptions = {},
): string {
  let title = String(rawTitle ?? "");
  if (!title.trim()) return "";

  const language: DocumentTitleLanguage =
    options.language === "es" ? "es" : "en";

  title = title
    .replace(/\u0026amp;/gi, "&")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, " - ");

  // Markdown / code fences and wrapping quotes.
  title = title.replace(/```[a-z]*|```/gi, " ");
  title = title.replace(/^[\s"'`*]+|[\s"'`*]+$/g, "");

  // A filename echoed back by the model: drop extension and "PDF".
  title = title.replace(/\.(?:pdf|docx?|pptx?|xlsx?|txt|rtf)\b/gi, " ");
  title = title.replace(/\bpdf\b/gi, " ");

  // Dates / years (month + year, month + day + year, or a bare year).
  title = title.replace(
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(?:\d{1,2}(?:,?\s*)?)?\d{4}\b/gi,
    " ",
  );
  title = title.replace(/\b(?:19|20)\d{2}\b/g, " ");

  // Group / policy / form / revision / file codes: tokens containing four or
  // more digits (e.g. "G38410", "061124"), and parenthesized counters.
  title = title.replace(
    /\b(?=[A-Za-z0-9-]*\d[A-Za-z0-9-]*\d[A-Za-z0-9-]*\d[A-Za-z0-9-]*\d)[A-Za-z0-9-]+\b/g,
    " ",
  );
  title = title.replace(/\(\s*\d+\s*\)/g, " ");

  // Remove the known company / plan names anywhere in the title.
  for (const rawName of [options.companyName, options.planName]) {
    const name = String(rawName ?? "")
      .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "")
      .trim();
    if (name.length < 2) continue;
    const pattern = new RegExp(
      `(^|[^A-Za-z0-9])${escapeRegExp(name)}(?:['’]s)?(?=$|[^A-Za-z0-9])`,
      "gi",
    );
    title = title.replace(pattern, "$1 ");
  }

  title = title.replace(/\s+/g, " ").trim();

  const segments = title
    .split(/\s*\|\s*|\s+-\s+|\s*:\s+/)
    .map((segment) => segment.replace(/^[\s\-|:.,]+|[\s\-|:.,]+$/g, "").trim())
    .filter(Boolean);

  if (segments.length === 0) return "";

  // The standard puts the Document Type first, then the optional generic
  // Coverage Type. Tolerate a model that reverses them ("401(k) Plan -
  // Summary Plan Description") by promoting the non-coverage segment.
  let documentTypeSegment = segments[0];
  let coverageSegments = segments.slice(1);
  if (segments.length > 1 && pickGenericCoverage(segments[0], language)) {
    const typeSegment = segments
      .slice(1)
      .find((segment) => !pickGenericCoverage(segment, language));
    if (typeSegment) {
      documentTypeSegment = typeSegment;
      coverageSegments = segments.filter((segment) => segment !== typeSegment);
    }
  }

  const documentType = titleCasePhrase(documentTypeSegment, language);
  const coverage = pickGenericCoverage(coverageSegments.join(" "), language);
  const standardized = (coverage
    ? `${documentType} - ${coverage}`
    : documentType
  )
    .replace(/\s+/g, " ")
    .trim();

  return clampAtWordBoundary(standardized, DOCUMENT_NAME_MAX_LENGTH);
}
