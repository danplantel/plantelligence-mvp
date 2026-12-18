import { describe, expect, it } from "vitest";
import {
  DOCUMENT_NAME_MAX_LENGTH,
  standardizeDocumentTitle,
} from "@/lib/document-naming";

describe("standardizeDocumentTitle", () => {
  it("returns an empty string when the model suggested nothing", () => {
    expect(standardizeDocumentTitle("")).toBe("");
    expect(standardizeDocumentTitle("   ")).toBe("");
  });

  it("standardizes a plain document type to Title Case", () => {
    expect(standardizeDocumentTitle("summary plan description")).toBe(
      "Summary Plan Description",
    );
    expect(standardizeDocumentTitle("ENROLLMENT GUIDE")).toBe(
      "Enrollment Guide",
    );
  });

  it("keeps connector words lowercase and preserves acronyms", () => {
    expect(
      standardizeDocumentTitle("summary of benefits and coverage"),
    ).toBe("Summary of Benefits and Coverage");
    expect(standardizeDocumentTitle("hsa enrollment form")).toBe(
      "HSA Enrollment Form",
    );
    expect(standardizeDocumentTitle("401(k) plan highlights")).toBe(
      "401(k) Plan Highlights",
    );
  });

  it("keeps a generic coverage type as the second segment", () => {
    expect(
      standardizeDocumentTitle("summary of benefits and coverage - Medical"),
    ).toBe("Summary of Benefits and Coverage - Medical");
    expect(
      standardizeDocumentTitle("Enrollment Guide - Retirement"),
    ).toBe("Enrollment Guide - Retirement");
  });

  it("prefers the longest coverage match", () => {
    expect(
      standardizeDocumentTitle(
        "Summary of Benefits and Coverage - Health Savings Account Plan",
      ),
    ).toBe("Summary of Benefits and Coverage - HSA");
  });

  it("drops a plan/coverage name that is not a generic coverage", () => {
    expect(
      standardizeDocumentTitle(
        "Employee Benefits Guide - Ayres Hotel Group Plan",
      ),
    ).toBe("Employee Benefits Guide");
  });

  it("removes company and plan names from the title", () => {
    expect(
      standardizeDocumentTitle(
        "Precision Optical 401(k) Plan - Summary Plan Description",
        { companyName: "Precision Optical", planName: "Precision Optical 401(k) Plan" },
      ),
    ).toBe("Summary Plan Description - 401(k)");
    expect(
      standardizeDocumentTitle("Ayres Hotel Employee Benefits Guide", {
        companyName: "Ayres Hotel",
      }),
    ).toBe("Employee Benefits Guide");
  });

  it("reorders a reversed document type / coverage pair", () => {
    expect(
      standardizeDocumentTitle("401(k) Plan - Summary Plan Description"),
    ).toBe("Summary Plan Description - 401(k)");
  });

  it("removes years, dates, codes, extensions and the word PDF", () => {
    expect(
      standardizeDocumentTitle("2026 Enrollment Form - G38410.pdf"),
    ).toBe("Enrollment Form");
    expect(
      standardizeDocumentTitle("Beneficiary Designation Form PDF (1)"),
    ).toBe("Beneficiary Designation Form");
    expect(
      standardizeDocumentTitle("Summary Plan Description - January 2024"),
    ).toBe("Summary Plan Description");
  });

  it("caps a long title at the document-name limit on a word boundary", () => {
    const longTitle =
      "Comprehensive Employee Benefits Enrollment and Eligibility Summary Guide";
    const result = standardizeDocumentTitle(longTitle);
    expect(result.length).toBeLessThanOrEqual(DOCUMENT_NAME_MAX_LENGTH);
    expect(result.endsWith(" ")).toBe(false);
    expect(longTitle.startsWith(result)).toBe(true);
  });
});

describe("standardizeDocumentTitle — Spanish documents", () => {
  it("keeps Spanish connector words lowercase and keeps a Spanish coverage", () => {
    expect(
      standardizeDocumentTitle("folleto de inscripción - plan de jubilación", {
        language: "es",
      }),
    ).toBe("Folleto de Inscripción - Jubilación");
    expect(
      standardizeDocumentTitle("GUÍA DE INSCRIPCIÓN - PLAN DE SALUD", {
        language: "es",
      }),
    ).toBe("Guía de Inscripción - Médico");
  });

  it("translates an English coverage word to Spanish in a Spanish title", () => {
    expect(
      standardizeDocumentTitle(
        "Resumen de Beneficios y Cobertura - Retirement",
        { language: "es" },
      ),
    ).toBe("Resumen de Beneficios y Cobertura - Jubilación");
  });

  it("keeps accented document types and strips company/plan names", () => {
    expect(
      standardizeDocumentTitle(
        "Precision Optical - Folleto de Inscripción - Dental",
        { companyName: "Precision Optical", language: "es" },
      ),
    ).toBe("Folleto de Inscripción - Dental");
    expect(
      standardizeDocumentTitle(
        "Solicitud de Beneficiario - Plan de Jubilación 401(k)",
        { language: "es" },
      ),
    ).toBe("Solicitud de Beneficiario - Jubilación");
  });

  it("keeps English titles on the English rules when language is en", () => {
    expect(
      standardizeDocumentTitle("enrollment guide - retirement", {
        language: "en",
      }),
    ).toBe("Enrollment Guide - Retirement");
  });
});
