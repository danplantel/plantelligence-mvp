import { NextRequest, NextResponse } from "next/server";
import { normalizePdfText, detectEnEsLanguage } from "@/lib/pdf-text-normalize";
import { standardizeDocumentTitle } from "@/lib/document-naming";
import { MAX_INLINE_PDF_BASE64_CHARS } from "@/lib/documents/document-limits";

const API_KEY = process.env.GEMINI_API_KEY || "";

const SYSTEM_PROMPT = `You are the PlanTelligence Benefits Document Naming Engine.

Analyze one employee benefits PDF and return a standardized employee-facing title, description, classification, and review status.

The title and description will appear on a shared Benefits Hub.

INPUTS

original_file_name:
{{ORIGINAL_FILE_NAME}}

selected_category:
{{SELECTED_CATEGORY}}

custom_category_name:
{{CUSTOM_CATEGORY_NAME_OR_NULL}}

company_name:
{{COMPANY_NAME_OR_NONE}}

plan_name:
{{PLAN_NAME_OR_NONE}}

detected_language:
{{DETECTED_LANGUAGE}}

document_text:
{{DOCUMENT_TEXT}}

available_document_types:
{{CATEGORY_SPECIFIC_DOCUMENT_TYPE_JSON}}

TASK

1. Read the PDF content and determine its primary purpose.
2. Identify the detected benefits category:
   Retirement, Group Health, Group Life, Other, or Unknown.
3. Compare the document against available_document_types.
4. Use the exact canonical type when there is a clear match.
5. If no canonical type accurately fits, create a concise custom document type.
6. Do not force an inaccurate canonical match.
7. Determine the document's primary language (see LANGUAGE RULES) and generate an employee-facing display title in that language.
8. Generate a short description in the same language as the display title explaining what the document contains or allows the employee to do.
9. Identify whether the document is informational, a blank form, a partially completed form, or a completed form.
10. Flag category mismatches, unreadable documents, unrelated merged documents, and potential participant-specific information.

SOURCE PRIORITY

Use evidence in this order:

1. PDF content
2. Formal document heading
3. Title page
4. Table of contents and major section headings
5. Form instructions
6. Effective-date language
7. Original filename

The filename is a secondary clue only.

LANGUAGE RULES

1. The "detected_language" input is computed from the document text by a reliable detector. Treat it as authoritative: it states the language the document's content is predominantly written in. Default to it unless the content clearly contradicts it.
2. Detect the primary language ONLY from the dominant written content of the document. Recognize both English and Spanish benefits documents.
3. Never decide the language from:
   - Reversed or garbled characters (PDF text-extraction artifacts such as "ytilibigil" instead of "Eligibility"). Such text carries no language signal; ignore it.
   - A one- or two-line multilingual notice, footer, or "available in Spanish" statement.
   - The file name or any marketing boilerplate.
4. Set the "language" field to the matching ISO 639-1 code: "en" for English, "es" for Spanish.
5. Write the display_title, display_document_type, and description IN the detected document language so plan members see a title in the language they read.
   - English document -> English title and description.
   - Spanish document -> Spanish title and description (for example, "Folleto de Inscripción - Plan de Jubilación 401(k)").
6. For Spanish documents, use Spanish description lead-ins:
   - "Use este formulario para..." for forms
   - "Explica..." for notices
   - "Resume..." for summaries
   - "Instrucciones para..." for instructions
   - "Lista..." for lists
   - "Muestra..." for reports
7. Keep Spanish text concise: title under 75 characters and description under 140 characters when practical.
8. Never translate an English document into Spanish, and never force a Spanish title onto an English document. Match the output language to the content only.

TITLE RULES

Always produce a standardized employee-facing document title in exactly one of these two formats:

[Document Type]
[Document Type] - [Coverage Type]

- [Document Type]: a concise Title Case noun phrase naming what the document IS (for example: "Summary Plan Description", "Summary of Benefits and Coverage", "Enrollment Guide", "Beneficiary Designation Form", "Fee Disclosure Notice", "QDIA Notice", "Plan Highlights", "Claim Form", "Benefit Summary").
- [Coverage Type]: OPTIONAL, and only one of these generic benefit coverages: Medical, Dental, Vision, Life, Disability, Retirement, 401(k), 403(b), 457(b), HSA, FSA, HRA, Accident, Critical Illness, Hospital Indemnity, EAP, PTO, Wellness. Include it only when the document is specific to that coverage; otherwise omit it.
- Spanish documents: write BOTH parts of the title in Spanish — a Spanish [Document Type] (for example "Folleto de Inscripción", "Resumen del Plan", "Solicitud de Beneficiario", "Aviso de Divulgación") and the Spanish [Coverage Type]: Médico, Dental, Visión, Vida, Discapacidad, Jubilación, 401(k), 403(b), 457(b), HSA, FSA, HRA, Accidentes, Enfermedad Crítica, Indemnización Hospitalaria, EAP, PTO, Bienestar. Never use an English coverage word in a Spanish title, and keep Spanish connector words ("de", "del", "la", "y", "para") lowercase.
- Separate the two parts with a single hyphen surrounded by spaces: " - ". Never list more than one coverage type.
- The title must make sense to an employee without the employer's name.

NEVER include in display_title:

- Employer, company, or organization name (including the company_name input)
- Plan name or branded plan/coverage name (including the plan_name input) — use only the generic [Coverage Type] above
- Advisor, provider, carrier, or recordkeeper name
- Internal file name
- Group, policy, contract, or form number
- Revision code
- Upload date, effective date, or any year or date (e.g., "2021", "2023", "2024")
- The word "PDF"

Always start the title with the Document Type — never lead with a company or plan name.

Do NOT include the document year in the display_title. The year belongs in the document_year field only, never in the title.

Do not treat a target-date fund year, copyright year, or form revision year as the document year.

Keep the title concise: 60 characters or fewer.

Use Title Case: capitalize major words, keep short connector words lowercase ("of", "and", "for", "the"), and preserve acronyms exactly (401(k), 403(b), HSA, FSA, HRA, PPO, HMO, HDHP, COBRA, HIPAA, QDIA, SPD, SBC, EAP, PTO).

Examples:

- Good: "Summary Plan Description"
- Good: "Summary of Benefits and Coverage - Medical"
- Good: "Enrollment Guide - Retirement"
- Good: "Beneficiary Designation Form - Retirement"
- Good: "Fee Disclosure Notice - 401(k)"
- Bad: "Precision Optical 401(k) Plan - Summary Plan Description" (company and plan name)
- Bad: "Ayres Hotel Employee Benefits Guide" (company name)
- Bad: "2026 Enrollment Form" (year)
- Bad: "G38410-Precision-Optical-EB-06124" (internal file name/code)

DESCRIPTION RULES

Write one plain-language sentence under 140 characters when practical.

The description language MUST match the document language (see LANGUAGE RULES): English documents get English descriptions, Spanish documents get fully Spanish descriptions. Never mix English and Spanish within a description.

For English descriptions use:

- "Use this form to..." for forms
- "Explains..." for notices
- "Summarizes..." for summaries
- "Instructions for..." for instructions
- "Lists..." for lists
- "Shows..." for reports

For Spanish descriptions use:

- "Use este formulario para..." for forms
- "Explica..." for notices
- "Resume..." for summaries
- "Instrucciones para..." for instructions
- "Lista..." for lists
- "Muestra..." for reports

Describe the document's actual purpose. Never include the employer, company, plan, advisor, provider, or carrier name in the description — explain the document, not who sponsors it.

Do not use generic filler in the document's language, such as:

- "Important plan information" / "Información importante del plan"
- "Complete guide to your benefits" / "Guía completa de sus beneficios"
- "Learn more about your plan" / "Obtenga más información sobre su plan"
- "Information about this document" / "Información sobre este documento"

Do not promise eligibility, approval, payment, coverage, or benefits.

CUSTOM DOCUMENT TYPES

The provided document-type library is preferred but not exhaustive.

When no canonical type accurately fits:

- Create a clear noun-based document type.
- Set uses_custom_document_type to true.
- Set canonical_document_type to null.
- Do not use vague titles when the document's purpose is clear.

Examples:

- Telehealth Benefits Guide
- Roth Contribution Guide
- Critical Illness Insurance Summary
- Retirement Planning Worksheet

CATEGORY MISMATCH

The selected category is context, not unquestionable truth.

If the PDF clearly belongs to another category:

- Return the detected category.
- Set category_mismatch to true.
- Set needs_review to true.
- Do not force the selected category.

PRIVACY REVIEW

Shared Benefits Hub documents should not contain completed participant-specific information.

Blank forms are allowed and should not be flagged merely because they contain fields for names, Social Security numbers, beneficiaries, signatures, or addresses.

Flag the document only when fields appear completed or individualized information appears present.

Do not reproduce any personal information in the output.

COMBINED DOCUMENTS

If related documents were intentionally combined into one packet, create an accurate packet title.

If unrelated documents appear merged, set needs_review to true and recommend separating them.

CONFIDENCE

Return a confidence score from 0.00 to 1.00.

Set needs_review to true when:

- Confidence is below 0.75
- The category conflicts with the user's selection
- The file appears unreadable
- Potential participant-specific information is present
- Unrelated documents appear merged
- The purpose cannot be identified reliably

Return valid JSON only:

{
  "display_title": "",
  "description": "",
  "canonical_document_type": null,
  "display_document_type": "",
  "uses_custom_document_type": false,
  "selected_category": "",
  "detected_category": "",
  "subcategory": "",
  "provider": null,
  "plan_option": null,
  "document_year": null,
  "language": "en",
  "document_completion_status": "informational",
  "is_combined_document": false,
  "combined_document_types": [],
  "category_mismatch": false,
  "contains_potential_personal_information": false,
  "publish_status": "ready",
  "confidence": 0.00,
  "needs_review": false,
  "review_reason": null
}`;

export async function POST(request: NextRequest) {
  if (!API_KEY) {
    return NextResponse.json({ error: "Gemini API key not configured" }, { status: 500 });
  }

  try {
    const body = await request.json();
    const {
      pdfText,
      pdfBase64,
      originalFileName,
      selectedCategory,
      customCategoryName,
      companyName,
      planName,
      availableDocumentTypes,
    } = body;

    const model = "gemini-3.5-flash-lite";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`;

    // pdf-parse returns some PDFs (e.g. ADP plan-highlight booklets) with every line
    // reversed character-by-character. Normalize so the model reads real English/Spanish
    // words instead of garbled text that can make it mislabel an English document as
    // Spanish (franc even classifies the reversed English text as Spanish).
    const normalizedPdfText = normalizePdfText(
      typeof pdfText === "string" ? pdfText : "",
    );
    // Pre-detect the language from the readable text to steer the model and to
    // sanity-check its "language" output below. Only computed when there is enough
    // text to be reliable; vision-only requests get no hint.
    const detectedLanguageHint =
      normalizedPdfText.trim().length >= 80
        ? detectEnEsLanguage(normalizedPdfText)
        : null;

    // Build the user prompt with the input values substituted into the template format
    const userPrompt = `original_file_name:
${originalFileName || ""}

selected_category:
${selectedCategory || ""}

custom_category_name:
${customCategoryName ?? null}

company_name:
${companyName || ""}

plan_name:
${planName || ""}

detected_language:
${detectedLanguageHint ?? ""}

document_text:
${normalizedPdfText}

available_document_types:
${JSON.stringify(availableDocumentTypes || {})}`;

    // Build parts: text prompt + optional PDF file
    const parts: Array<Record<string, unknown>> = [{ text: userPrompt }];
    let inlinePdfIncluded = false;

    if (pdfBase64 && typeof pdfBase64 === "string" && pdfBase64.startsWith("data:") && pdfBase64.length > 200) {
      // Strip the data URL prefix to get raw base64
      const base64Data = pdfBase64.includes(",") ? pdfBase64.split(",")[1] : pdfBase64;
      if (base64Data.length > MAX_INLINE_PDF_BASE64_CHARS) {
        // Gemini refuses an inline request over ~20 MB with 413, and base64 is
        // 4/3 of the file, so a large PDF can never ride along. Drop it here
        // rather than send a request that is guaranteed to be rejected: the
        // prompt still carries whatever text the PDF yielded.
        console.warn(
          `[gemini-api] PDF too large for inline_data (${Math.round(base64Data.length / 1024)}KB), naming from text only for: ${originalFileName}`,
        );
      } else {
        parts.push({
          inline_data: {
            mime_type: "application/pdf",
            data: base64Data,
          },
        });
        inlinePdfIncluded = true;
        console.log(`[gemini-api] Sending PDF file (${Math.round(base64Data.length / 1024)}KB) for: ${originalFileName}`);
      }
    } else if (normalizedPdfText.trim().length > 0) {
      // The normalized text is already included in the userPrompt above; this branch
      // just keeps the same telemetry as before.
      console.log(`[gemini-api] Sending text-only (${normalizedPdfText.length} chars) for: ${originalFileName}`);
    }

    // Increase maxOutputTokens to handle the full structured JSON response
    const requestBody = (contentsParts: Array<Record<string, unknown>>) =>
      JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ parts: contentsParts }],
        // Force structured JSON output and give the model enough tokens for the
        // full payload so it never returns truncated/prose responses that the
        // JSON parser then fails on.
        generationConfig: { temperature: 0.2, maxOutputTokens: 4096, responseMimeType: "application/json" },
      });

    let response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: requestBody(parts),
    });

    // Gemini still answers 413 when the WHOLE request is over its limit (the
    // inline PDF is nearly all of it). Retry once without the PDF so the
    // document is still named instead of silently keeping its file name.
    if (response.status === 413 && inlinePdfIncluded) {
      console.warn(
        `[gemini-api] 413 with the inline PDF attached, retrying text-only for: ${originalFileName}`,
      );
      await response.text().catch(() => "");
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: requestBody([{ text: userPrompt }]),
      });
    }

    const responseText = await response.text();
    console.log(`[gemini-api] ${model} status: ${response.status}, body preview: ${responseText.substring(0, 200)}`);

    if (!response.ok) {
      return NextResponse.json(
        { error: `Gemini error ${response.status}: ${responseText.substring(0, 100)}` },
        { status: response.status },
      );
    }

    const data = JSON.parse(responseText);
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";

    if (!rawText.trim()) {
      return NextResponse.json({
        display_title: "",
        description: "",
        canonical_document_type: null,
        display_document_type: "",
        uses_custom_document_type: false,
        selected_category: selectedCategory || "",
        detected_category: "",
        subcategory: "",
        provider: null,
        plan_option: null,
        document_year: null,
        language: "en",
        document_completion_status: "informational",
        is_combined_document: false,
        combined_document_types: [],
        category_mismatch: false,
        contains_potential_personal_information: false,
        publish_status: "ready",
        confidence: 0.00,
        needs_review: true,
        review_reason: "Empty response from Gemini",
      });
    }

    // Extract JSON from the response — the prompt instructs Gemini to return valid JSON only
    // but it may be wrapped in markdown code fences
    let jsonStr = rawText.trim();
    // Remove markdown code fences if present
    const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (jsonMatch) {
      jsonStr = jsonMatch[1].trim();
    }

    let result;
    try {
      result = JSON.parse(jsonStr);
    } catch {
      // If JSON parsing fails, try to find a JSON block in the response
      const fallbackMatch = jsonStr.match(/\{[\s\S]*\}/);
      if (fallbackMatch) {
        try {
          result = JSON.parse(fallbackMatch[0]);
        } catch {
          console.error("[gemini-api] Failed to parse JSON from response:", jsonStr.substring(0, 300));
          return NextResponse.json({
            // Never surface raw Gemini prose as a title — the upload flow keeps
            // the original filename as the fallback document name instead.
            display_title: "",
            description: "",
            canonical_document_type: null,
            display_document_type: "",
            uses_custom_document_type: false,
            selected_category: selectedCategory || "",
            detected_category: "",
            subcategory: "",
            provider: null,
            plan_option: null,
            document_year: null,
            language: "en",
            document_completion_status: "informational",
            is_combined_document: false,
            combined_document_types: [],
            category_mismatch: false,
            contains_potential_personal_information: false,
            publish_status: "draft",
            confidence: 0.00,
            needs_review: true,
            review_reason: "Failed to parse structured response from Gemini",
          });
        }
      } else {
        console.error("[gemini-api] No JSON found in response:", jsonStr.substring(0, 300));
        return NextResponse.json({
          display_title: "",
          description: "",
          canonical_document_type: null,
          display_document_type: "",
          uses_custom_document_type: false,
          selected_category: selectedCategory || "",
          detected_category: "",
          subcategory: "",
          provider: null,
          plan_option: null,
          document_year: null,
          language: "en",
          document_completion_status: "informational",
          is_combined_document: false,
          combined_document_types: [],
          category_mismatch: false,
          contains_potential_personal_information: false,
          publish_status: "draft",
          confidence: 0.00,
          needs_review: true,
          review_reason: "Failed to parse structured response from Gemini",
        });
      }
    }

    // ── Language sanity check ──────────────────────────────────────────────────
    // Guard against the model misreading an English document as Spanish — the exact
    // failure mode seen on ADP-style PDFs whose extracted text pdf.js reverses. Only
    // override on hard evidence: the readable document text is clearly English and
    // contains no Spanish characters at all, yet the model labelled it Spanish.
    const rawLanguage = String(result.language || "").trim().toLowerCase();
    const isSpanishLabel =
      rawLanguage === "es" ||
      rawLanguage === "spa" ||
      rawLanguage === "español" ||
      rawLanguage === "espanol" ||
      (rawLanguage.startsWith("es") && rawLanguage.length <= 3);
    if (
      detectedLanguageHint === "en" &&
      isSpanishLabel &&
      normalizedPdfText &&
      !/[áéíóúñüÁÉÍÓÚÑÜ¿¡]/.test(normalizedPdfText)
    ) {
      result.language = "en";
      const titleHasSpanish = /[áéíóúñüÁÉÍÓÚÑÜ¿¡]/.test(
        String(result.display_title || ""),
      );
      const descriptionHasSpanish = /[áéíóúñüÁÉÍÓÚÑÜ¿¡]/.test(
        String(result.description || ""),
      );
      if (titleHasSpanish || descriptionHasSpanish) {
        // Drop the Spanish-language title/description so callers fall back to the
        // original (English) filename instead of persisting Spanish content for an
        // English document. Flag for review so a human can confirm.
        result.display_title = "";
        result.description = "";
        result.needs_review = true;
        result.review_reason =
          "Language mismatch corrected: document text is English, but the suggested title/description were generated in Spanish.";
      }
    }

    // Normalize the document language first: the standardized title must be
    // produced in that language (Spanish documents get a Spanish document name
    // with Spanish casing and Spanish coverage words).
    const normalizedLanguage: "en" | "es" =
      result.language === "es" ||
      String(result.language || "").toLowerCase().startsWith("es")
        ? "es"
        : "en";

    // Validate required fields
    const validated = {
      display_title: standardizeDocumentTitle(result.display_title || "", {
        companyName: typeof companyName === "string" ? companyName : null,
        planName: typeof planName === "string" ? planName : null,
        language: normalizedLanguage,
      }),
      description: result.description || "",
      canonical_document_type: result.canonical_document_type ?? null,
      display_document_type: result.display_document_type || "",
      uses_custom_document_type: typeof result.uses_custom_document_type === "boolean" ? result.uses_custom_document_type : false,
      selected_category: result.selected_category || selectedCategory || "",
      detected_category: result.detected_category || "",
      subcategory: result.subcategory || "",
      provider: result.provider ?? null,
      plan_option: result.plan_option ?? null,
      document_year: result.document_year ?? null,
      language: normalizedLanguage,
      document_completion_status: result.document_completion_status || "informational",
      is_combined_document: typeof result.is_combined_document === "boolean" ? result.is_combined_document : false,
      combined_document_types: Array.isArray(result.combined_document_types) ? result.combined_document_types : [],
      category_mismatch: typeof result.category_mismatch === "boolean" ? result.category_mismatch : false,
      contains_potential_personal_information: typeof result.contains_potential_personal_information === "boolean" ? result.contains_potential_personal_information : false,
      publish_status: result.publish_status || "draft",
      confidence: typeof result.confidence === "number" ? result.confidence : 0.00,
      needs_review: typeof result.needs_review === "boolean" ? result.needs_review : true,
      review_reason: result.review_reason ?? null,
    };

    return NextResponse.json(validated);
  } catch (error: any) {
    console.error("[gemini-api] Error:", error?.message || error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
