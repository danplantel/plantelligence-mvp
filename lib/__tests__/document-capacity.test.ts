import { describe, expect, it } from "vitest";

import {
  DOCUMENT_CAP_PER_BENEFIT_LANGUAGE,
  capacityBenefitOf,
  describeDocumentCapacityViolation,
  documentCapacityBenefits,
  documentCapacityFor,
  findDocumentCapacityViolations,
  normalizeDocumentLanguage,
  type CapacityRow,
} from "@/lib/documents/document-capacity";

/** `n` active rows of one benefit in one language. */
function rows(
  count: number,
  category: string,
  language: "EN" | "ES",
  overrides: Partial<CapacityRow> = {},
): CapacityRow[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${category}-${language}-${index}`,
    type: "Document",
    category,
    language,
    ...overrides,
  }));
}

describe("document capacity: 9 per benefit per language per plan", () => {
  it("caps at nine", () => {
    expect(DOCUMENT_CAP_PER_BENEFIT_LANGUAGE).toBe(9);
  });

  it("counts a benefit separately in each language", () => {
    const documents = [...rows(9, "Retirement", "EN"), ...rows(4, "Retirement", "ES")];

    expect(documentCapacityFor(documents, "Retirement", "EN")).toMatchObject({
      used: 9,
      limit: 9,
      remaining: 0,
      full: true,
    });
    expect(documentCapacityFor(documents, "Retirement", "ES")).toMatchObject({
      used: 4,
      limit: 9,
      remaining: 5,
      full: false,
    });
  });

  it("counts each benefit separately", () => {
    const documents = [...rows(9, "Retirement", "EN"), ...rows(3, "Group Health", "EN")];

    expect(documentCapacityFor(documents, "Group Health", "EN").used).toBe(3);
    expect(documentCapacityFor(documents, "Group Health", "EN").full).toBe(false);
    expect(documentCapacityFor(documents, "Group Life", "EN")).toMatchObject({
      used: 0,
      remaining: 9,
    });
  });

  it("does not count archived documents against the cap", () => {
    const documents = [
      ...rows(8, "Retirement", "EN"),
      ...rows(4, "Retirement", "EN", { archivedAt: new Date("2026-01-01") }),
    ];

    const capacity = documentCapacityFor(documents, "Retirement", "EN");

    expect(capacity.used).toBe(8);
    expect(capacity.remaining).toBe(1);
  });

  it("treats a missing or unknown language as English, the way the API files it", () => {
    const documents: CapacityRow[] = [
      { type: "Document", category: "Retirement", language: undefined },
      { type: "Document", category: "Retirement", language: "XX" },
      { type: "Document", category: "Retirement", language: "es" },
    ];

    expect(documentCapacityFor(documents, "Retirement", "EN").used).toBe(2);
    expect(documentCapacityFor(documents, "Retirement", "ES").used).toBe(1);
    expect(normalizeDocumentLanguage("ES")).toBe("ES");
  });

  it("files a legacy slug and its hub label in the same bucket", () => {
    expect(capacityBenefitOf({ type: "Document", category: "group-health" })).toBe(
      "Group Health",
    );
    expect(capacityBenefitOf({ type: "Document", category: "Group Health" })).toBe(
      "Group Health",
    );

    const documents: CapacityRow[] = [
      ...rows(5, "Group Health", "EN"),
      { type: "Document", category: "group-health", language: "EN" },
    ];
    expect(documentCapacityFor(documents, "Group Health", "EN").used).toBe(6);
  });
});

describe("documentCapacityBenefits", () => {
  it("falls back to Other Benefits when the plan has no Custom benefit", () => {
    expect(documentCapacityBenefits(null).map((row) => row.label)).toEqual([
      "Retirement",
      "Group Health",
      "Group Life",
      "Other Benefits",
    ]);
    expect(documentCapacityBenefits("   ").map((row) => row.label)).toEqual([
      "Retirement",
      "Group Health",
      "Group Life",
      "Other Benefits",
    ]);
  });

  it("puts the Custom benefit in the last row under the advisor's own name", () => {
    const rows = documentCapacityBenefits("Mindfulness and Me");

    expect(rows.map((row) => row.label)).toEqual([
      "Retirement",
      "Group Health",
      "Group Life",
      "Mindfulness and Me",
    ]);
    // The row counts the bucket the benefit's documents are filed in, which is the
    // hub's storage key rather than the name on the label.
    expect(rows[3].category).toBe("Company / Plan Sponsor");
  });

  it("treats the hub's storage label and an intro headline as no name", () => {
    expect(
      documentCapacityBenefits("Company / Plan Sponsor").map((row) => row.label),
    ).toEqual(["Retirement", "Group Health", "Group Life", "Other Benefits"]);
    expect(
      documentCapacityBenefits("Welcome to your benefits").map(
        (row) => row.label,
      ),
    ).toEqual(["Retirement", "Group Health", "Group Life", "Other Benefits"]);
  });
});

describe("findDocumentCapacityViolations", () => {
  it("passes the ninth document and refuses the tenth", () => {
    const eight = rows(8, "Retirement", "EN");
    const ninth: CapacityRow = { type: "Document", category: "Retirement", language: "EN" };

    expect(findDocumentCapacityViolations(eight, [ninth])).toEqual([]);

    const ninthStored = [...eight, ninth];
    expect(
      findDocumentCapacityViolations(ninthStored, [
        { type: "Document", category: "Retirement", language: "EN" },
      ]),
    ).toEqual([
      {
        benefit: "Retirement",
        language: "EN",
        used: 9,
        incoming: 1,
        limit: 9,
      },
    ]);
  });

  it("counts the whole incoming batch, not just the first row", () => {
    const eight = rows(8, "Retirement", "EN");

    const violations = findDocumentCapacityViolations(eight, [
      { type: "Document", category: "Retirement", language: "EN" },
      { type: "Document", category: "Retirement", language: "EN" },
    ]);

    expect(violations).toEqual([
      { benefit: "Retirement", language: "EN", used: 8, incoming: 2, limit: 9 },
    ]);
  });

  it("reports each offending bucket once, however many rows it carries", () => {
    const existing = [
      ...rows(9, "Retirement", "EN"),
      ...rows(9, "Group Life", "ES"),
    ];

    const violations = findDocumentCapacityViolations(existing, [
      { type: "Document", category: "Retirement", language: "EN" },
      { type: "Document", category: "Retirement", language: "EN" },
      { type: "Document", category: "Group Life", language: "ES" },
      // Group Life in English has room — not a violation.
      { type: "Document", category: "Group Life", language: "EN" },
    ]);

    expect(violations.map((v) => `${v.benefit}::${v.language}`)).toEqual([
      "Group Life::ES",
      "Retirement::EN",
    ]);
  });

  it("does not let an archived document block a new one", () => {
    const existing = [
      ...rows(8, "Retirement", "EN"),
      ...rows(2, "Retirement", "EN", { archivedAt: "2026-01-01" }),
    ];

    // Eight active plus two archived: the archived pair is not on the hub, so the
    // ninth slot is still free.
    expect(
      findDocumentCapacityViolations(existing, [
        { type: "Document", category: "Retirement", language: "EN" },
      ]),
    ).toEqual([]);
  });
});

describe("describeDocumentCapacityViolation", () => {
  it("names the benefit and language in full sentences", () => {
    expect(
      describeDocumentCapacityViolation({
        benefit: "Retirement",
        language: "EN",
        used: 9,
        incoming: 1,
        limit: 9,
      }),
    ).toBe(
      "Retirement · English is at its limit of 9 documents. Remove one, or file the new one under a different benefit or language.",
    );

    expect(
      describeDocumentCapacityViolation({
        benefit: "Group Health",
        language: "ES",
        used: 8,
        incoming: 2,
        limit: 9,
      }),
    ).toContain("Group Health · Spanish can hold 9 documents and has room for 1 more");
  });
});
