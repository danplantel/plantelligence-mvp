import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { documentCapacityBenefits } from "@/lib/documents/document-capacity";
import { DocumentCapacityStrip } from "../document-capacity-strip";

function retirementDocs(count: number, language: "EN" | "ES", archived = false) {
  return Array.from({ length: count }, (_, index) => ({
    id: `doc-${language}-${index}`,
    type: "Document",
    category: "Retirement",
    language,
    archivedAt: archived ? "2026-01-01" : null,
  }));
}

describe("DocumentCapacityStrip", () => {
  it("names the rule and accounts for every standard benefit at zero", () => {
    render(<DocumentCapacityStrip documents={[]} />);

    expect(screen.getByTestId("document-capacity-strip")).toHaveTextContent(
      "Document limit: 9 per benefit, per language",
    );
    // Shown before it bites, so the limit is not a surprise at the ninth upload.
    expect(screen.getByTestId("document-capacity-Retirement-EN")).toHaveTextContent(
      "EN 0/9",
    );
    expect(screen.getByTestId("document-capacity-Group Health-ES")).toHaveTextContent(
      "ES 0/9",
    );
    expect(screen.getByTestId("document-capacity-Other Benefits-EN")).toBeInTheDocument();
  });

  it("counts each benefit and language on its own", () => {
    render(
      <DocumentCapacityStrip
        documents={[...retirementDocs(9, "EN"), ...retirementDocs(2, "ES")]}
      />,
    );

    const english = screen.getByTestId("document-capacity-Retirement-EN");
    expect(english).toHaveTextContent("EN 9/9");
    // A full bucket is called out; the one beside it with room is not.
    expect(english.className).toContain("text-red-700");

    const spanish = screen.getByTestId("document-capacity-Retirement-ES");
    expect(spanish).toHaveTextContent("ES 2/9");
    expect(spanish.className).not.toContain("text-red-700");

    // A different benefit is untouched by Retirement being full.
    expect(screen.getByTestId("document-capacity-Group Health-EN")).toHaveTextContent(
      "EN 0/9",
    );
  });

  it("shows the plan's Custom benefit by name, counting its own bucket", () => {
    const customDocs = Array.from({ length: 4 }, (_, index) => ({
      id: `custom-${index}`,
      type: "Document",
      // A Custom benefit's documents are filed under the hub's storage key…
      category: "Company / Plan Sponsor",
      language: "EN",
    }));

    render(
      <DocumentCapacityStrip
        documents={[...customDocs, ...retirementDocs(2, "EN")]}
        benefits={documentCapacityBenefits("Mindfulness and Me")}
      />,
    );

    // …and shown under the advisor's own name, in place of "Other Benefits".
    expect(screen.queryByText("Other Benefits")).toBeNull();
    expect(
      screen.getByTestId("document-capacity-Mindfulness and Me-EN"),
    ).toHaveTextContent("EN 4/9");
    // The label is only a label: the count still reads the benefit's own bucket.
    expect(
      screen.getByTestId("document-capacity-Retirement-EN"),
    ).toHaveTextContent("EN 2/9");
  });

  it("leaves archived documents out of the count", () => {
    render(
      <DocumentCapacityStrip
        documents={[...retirementDocs(8, "EN"), ...retirementDocs(3, "EN", true)]}
      />,
    );

    expect(screen.getByTestId("document-capacity-Retirement-EN")).toHaveTextContent(
      "EN 8/9",
    );
  });
});
