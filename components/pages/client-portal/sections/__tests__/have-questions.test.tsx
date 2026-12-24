import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { HaveQuestions } from "../have-questions";

/**
 * `HaveQuestions` is the last band on every hub page: the category's support
 * people as cards.
 *
 * The hub pages pass the same resolved contacts to `FAQSection` (which ignores
 * them) and to this component (which renders them), so this is where a
 * participant actually sees who to call. The details worth pinning are the
 * contact affordances: the email and phone are COPY-ON-CLICK values, designation
 * acronyms only, and nothing at all when there is no one to show.
 */

vi.mock("@/components/ui/headshot", () => ({
  // Mirrors the real component: an image only when there is a source, the
  // placeholder slot otherwise.
  Headshot: ({ src, alt }: { src?: string | null; alt: string }) =>
    src ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={alt} />
    ) : null,
}));

vi.mock("@/config/onboarding/designations", () => ({
  designationAcronym: (value: string) => value.split(/\s+/)[0].toUpperCase(),
  // The chip's hover text, in the same shape the real helper produces: acronym first,
  // then the expansion.
  designationTitle: (value: string) =>
    `${value.split(/\s+/)[0].toUpperCase()} — ${value}`,
}));

function contact(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    title: "Ada Advisor",
    description: "Retirement specialist",
    email: "ada@acme.test",
    phone: "305-555-0100",
    ...overrides,
  };
}

describe("HaveQuestions", () => {
  it("renders nothing without contacts", () => {
    const { container } = render(<HaveQuestions contacts={[]} />);

    expect(container).toBeEmptyDOMElement();
    expect(render(<HaveQuestions />).container).toBeEmptyDOMElement();
  });

  it("exposes the anchor the journey section's Schedule button scrolls to", () => {
    const { container } = render(<HaveQuestions contacts={[contact()]} />);

    expect(container.querySelector("section")).toHaveAttribute(
      "id",
      "have-questions",
    );
  });

  it("sits on a light grey band and renders the shared contact cards", () => {
    const { container } = render(
      <HaveQuestions
        contacts={[contact()]}
        appointmentLink="https://cal.test"
      />,
    );

    // Matches the FAQ panel above it, so the two read as one closing pair.
    const section = container.querySelector("section") as HTMLElement;
    expect(section.className).toContain("bg-gray-100");
    expect(section.className).toContain("border-y");
    expect(section.className).not.toContain("bg-white");
    // A closing band that fills the desktop viewport, with its content centred.
    expect(section.className).toContain("lg:min-h-screen");
    expect(section.className).toContain("justify-center");

    // The card's identity block is the shared one — its own role line included.
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(
      "Ada Advisor",
    );
    // The plan's appointment link does NOT create a CTA on its own. (The email and
    // phone are buttons — copy-on-click values — so this asks about the CTA.)
    expect(
      screen.queryByRole("button", {
        name: /Schedule Appt\.|Call Now|Send Email|Contact|Visit/,
      }),
    ).toBeNull();
  });

  it("sizes the row from the contact count, so the cards fill the band", () => {
    // The row always fills its parent: 4 contacts share it as quarters, 3 as
    // thirds, 2 as halves — and a LONE card keeps a half rather than stretching
    // across the whole band. Tablets pair up, phones stack.
    const lgWidthFor: Record<number, string> = {
      1: "lg:w-[calc((100%-1.5rem)/2)]",
      2: "lg:w-[calc((100%-1.5rem)/2)]",
      3: "lg:w-[calc((100%-3rem)/3)]",
      4: "lg:w-[calc((100%-4.5rem)/4)]",
    };

    [1, 2, 3, 4].forEach((count) => {
      const { container, unmount } = render(
        <HaveQuestions
          contacts={Array.from({ length: count }, (_, index) =>
            contact({
              id: `c${index}`,
              title: `Advisor ${index}`,
              name: `Advisor ${index}`,
            }),
          )}
        />,
      );

      const row = container.querySelector(".flex.flex-wrap") as HTMLElement;
      expect(row.className).toContain("justify-center");
      expect(row.children).toHaveLength(count);

      Array.from(row.children).forEach((column) => {
        expect(column.className).toContain("w-full");
        expect(column.className).toContain("sm:w-[calc((100%-1.5rem)/2)]");
        expect(column.className).toContain(lgWidthFor[count]);
      });

      unmount();
    });
  });

  it("gives the cards a bigger element tier when fewer share the row", () => {
    const tierFor = (count: number) => {
      const { container, unmount } = render(
        <HaveQuestions
          contacts={Array.from({ length: count }, (_, index) =>
            contact({ id: `c${index}`, title: `Advisor ${index}` }),
          )}
        />,
      );
      const tier = container
        .querySelector('[data-testid="contact-card"]')
        ?.getAttribute("data-card-size");
      unmount();
      return tier;
    };

    // A full row keeps the compact card; fewer cards means a bigger card, so a
    // 2-up (or lone) card is genuinely larger rather than a quarter with slack.
    expect(tierFor(4)).toBe("sm");
    expect(tierFor(3)).toBe("md");
    expect(tierFor(2)).toBe("lg");
    expect(tierFor(1)).toBe("lg");
  });

  it("renders the heading and one card per contact", () => {
    render(
      <HaveQuestions
        contacts={[
          contact(),
          contact({
            id: "c2",
            title: "Grace Guide",
            description: "Health specialist",
          }),
        ]}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Have Questions?" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Ada Advisor")).toBeInTheDocument();
    expect(screen.getByText("Grace Guide")).toBeInTheDocument();
    expect(screen.getByText("Retirement specialist")).toBeInTheDocument();
    expect(screen.getByText("Health specialist")).toBeInTheDocument();
  });

  it("offers the email and phone as copy-on-click values", () => {
    render(<HaveQuestions contacts={[contact()]} />);

    expect(
      screen.getByRole("button", { name: "Copy email: ada@acme.test" }),
    ).toBeInTheDocument();
    // The shared card formats the number, and that is what the click copies.
    expect(
      screen.getByRole("button", { name: "Copy phone: (305) 555-0100" }),
    ).toBeInTheDocument();
  });

  it("omits the rows a contact does not have", () => {
    render(<HaveQuestions contacts={[contact({ email: "", phone: "" })]} />);

    expect(screen.queryByRole("button", { name: /^Copy / })).toBeNull();
    expect(screen.getByText("Ada Advisor")).toBeInTheDocument();
  });

  it("renders designations as acronyms and filters blanks", () => {
    render(
      <HaveQuestions
        contacts={[
          contact({
            designations: ["Certified Financial Planner", "  ", "AIF"],
          }),
        ]}
      />,
    );

    expect(screen.getByText("CERTIFIED")).toBeInTheDocument();
    expect(screen.getByText("AIF")).toBeInTheDocument();
    expect(
      screen.queryByText("Certified Financial Planner"),
    ).not.toBeInTheDocument();
  });

  it("renders no designation row when every value is blank", () => {
    render(
      <HaveQuestions contacts={[contact({ designations: ["", "  "] })]} />,
    );

    expect(screen.queryByText("CERTIFIED")).not.toBeInTheDocument();
  });

  it("shows the headshot when there is one", () => {
    const { container } = render(
      <HaveQuestions
        contacts={[contact({ headshot: "https://cdn.test/a.png" })]}
      />,
    );
    expect(screen.getByAltText("Avatar")).toHaveAttribute(
      "src",
      "https://cdn.test/a.png",
    );

    container.remove();
    // No headshot → the card draws its placeholder instead of an image.
    const second = render(<HaveQuestions contacts={[contact()]} />);
    expect(second.container.querySelector("img")).toBeNull();
  });

  it("paints the name in the brand colour", () => {
    render(
      <HaveQuestions
        contacts={[contact()]}
        brandColor="#123456"
        secondaryColor="#654321"
      />,
    );

    // The shared card titles the name in the plan's brand colour.
    expect(screen.getByText("Ada Advisor").closest("h3")).toHaveStyle({
      color: "#123456",
    });
  });

  it("levels every card in the row when any card shows a CTA", () => {
    // A row of mixed cards used to leave the button-less ones a CTA short, so the
    // row read ragged. One configured button stretches the whole row.
    const { container, unmount } = render(
      <HaveQuestions
        contacts={[
          contact({
            id: "c1",
            enableContactButton: true,
            contactButtonType: "calendar",
            schedulingUrl: "https://book.test/ada",
          }),
          contact({ id: "c2", title: "Grace Guide" }),
        ]}
      />,
    );

    screen
      .getAllByTestId("contact-card")
      .forEach((card) => expect(card.className).toContain("h-full"));
    expect(container).toBeTruthy();
    unmount();

    // No CTA anywhere → the cards hug their content again, so a row of short
    // cards does not trail off into an empty block.
    render(
      <HaveQuestions
        contacts={[contact({ id: "c1" }), contact({ id: "c2" })]}
      />,
    );
    screen
      .getAllByTestId("contact-card")
      .forEach((card) => expect(card.className).toContain("self-start"));
  });

  it("ignores a CTA that has no target when levelling the row", () => {
    // `phone` configured but no number: the card draws no button, so it must not
    // level the row either.
    render(
      <HaveQuestions
        contacts={[
          contact({ id: "c1", phone: "" }),
          contact({ id: "c2", phone: "" }),
        ].map((entry) => ({
          ...entry,
          enableContactButton: true,
          contactButtonType: "phone" as const,
        }))}
      />,
    );

    screen
      .getAllByTestId("contact-card")
      .forEach((card) => expect(card.className).toContain("self-start"));
  });

  it("labels the support CTA white on a vivid brand colour, dark on a light one", () => {
    const ctaContact = contact({
      enableContactButton: true,
      contactButtonType: "calendar",
      schedulingUrl: "https://book.test/ada",
    });

    // The CTA wears the plan's primary colour; its label follows the on-brand rule
    // (white on a coloured fill such as red #FE012D, dark only on a near-white one).
    const vivid = render(
      <HaveQuestions contacts={[ctaContact]} brandColor="#FE012D" />,
    );
    expect(screen.getByRole("button", { name: "Schedule Appt." })).toHaveStyle({
      backgroundColor: "#FE012D",
      color: "#FFFFFF",
    });
    vivid.unmount();

    render(<HaveQuestions contacts={[ctaContact]} brandColor="#FAFAF6" />);
    expect(screen.getByRole("button", { name: "Schedule Appt." })).toHaveStyle({
      backgroundColor: "#FAFAF6",
      color: "#000000",
    });
  });

  it("draws exactly the CTA the advisor configured — and none without one", () => {
    const { container } = render(
      <HaveQuestions
        contacts={[
          contact({
            enableContactButton: true,
            contactButtonType: "calendar",
            schedulingUrl: "https://book.test/ada",
          }),
        ]}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Schedule Appt." }),
    ).toBeInTheDocument();
    container.remove();

    // A different configured type draws that type.
    const second = render(
      <HaveQuestions
        contacts={[
          contact({
            enableContactButton: true,
            contactButtonType: "phone",
            phone: "305-555-0100",
          }),
        ]}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Call Now" }),
    ).toBeInTheDocument();
    second.container.remove();

    // A contact with an email and a phone but NO configured CTA draws no CTA.
    // Inferring one put "Call Now" on every card the advisor never touched.
    render(
      <HaveQuestions
        contacts={[contact({ phone: "305-555-0100", email: "a@b.test" })]}
      />,
    );
    expect(
      screen.queryByRole("button", {
        name: /Schedule Appt\.|Call Now|Send Email|Contact|Visit/,
      }),
    ).toBeNull();
  });

  it("shows the plan's company logo on a plan-level contact card", () => {
    // The plan sponsor's own people carry no company and no category, so their
    // card is the plan's — it must still show the plan's logo.
    const { container } = render(
      <HaveQuestions
        contacts={[
          contact({ companyName: "", companyLogo: "", benefitsCategories: [] }),
        ]}
        companyName="Acme Sponsor LLC"
        companyLogo="https://cdn.test/plan-logo.png"
      />,
    );

    expect(screen.getByText("Acme Sponsor LLC")).toBeInTheDocument();
    expect(
      container.querySelector('[src="https://cdn.test/plan-logo.png"]'),
    ).not.toBeNull();
  });

  it("borrows the plan's logo for a benefit contact that has none", () => {
    // The person's employer may never have had a logo uploaded. The card falls
    // back to the plan's mark, as the wizard's own contact preview does, instead
    // of sitting logo-less beside cards that have one.
    const { container } = render(
      <HaveQuestions
        contacts={[
          contact({
            companyName: "Final Boss Advisory Group",
            companyLogo: "",
            benefitsCategories: ["Retirement"],
          }),
        ]}
        companyLogo="https://cdn.test/plan-logo.png"
      />,
    );

    expect(
      container.querySelector('[src="https://cdn.test/plan-logo.png"]'),
    ).not.toBeNull();
    // Their own company still names the card.
    expect(screen.getByText("Final Boss Advisory Group")).toBeInTheDocument();
  });
});

describe("HaveQuestions key contact", () => {
  // Two people, each tagged for one benefit. Only one of them is this page's key
  // contact: that card leads the row, and it is the only card the highlighted
  // style (Section 8 of the benefit editor) may fill.
  const cards = [
    contact({ id: "c1", title: "Ada Advisor" }),
    contact({ id: "c2", title: "Ben Broker" }),
  ];
  /** The plan's primary colour the highlighted card is filled with. */
  const BRAND = "#123456";
  const BRAND_RGB = "rgb(18, 52, 86)";

  it("moves this benefit's key contact to the front of the row", () => {
    render(
      <HaveQuestions
        contacts={cards}
        keyContacts={[
          { id: "c1", benefitsCategories: ["Group Life"], isPrimary: true },
          { id: "c2", benefitsCategories: ["Retirement"] },
        ]}
        category="Retirement"
      />,
    );

    // First from the left, ahead of the contact the selection listed first.
    const columns = screen.getAllByTestId("contact-column");
    expect(columns[0]).toHaveTextContent("Ben Broker");
    expect(columns[1]).toHaveTextContent("Ada Advisor");
  });

  it("no longer prints a Key Contact label over the card", () => {
    render(
      <HaveQuestions
        contacts={cards}
        keyContacts={[{ id: "c2", benefitsCategories: ["Retirement"] }]}
        category="Retirement"
      />,
    );

    expect(screen.queryByTestId("key-contact-label")).not.toBeInTheDocument();
    expect(screen.queryByText("Key Contact")).not.toBeInTheDocument();
  });

  it("keeps the other cards in their original order behind it", () => {
    render(
      <HaveQuestions
        contacts={[
          contact({ id: "c1", title: "Ada Advisor" }),
          contact({ id: "c2", title: "Ben Broker" }),
          contact({ id: "c3", title: "Cleo Consultant" }),
        ]}
        keyContacts={[{ id: "c3", benefitsCategories: ["Retirement"] }]}
        category="Retirement"
      />,
    );

    const columns = screen.getAllByTestId("contact-column");
    expect(columns.map((column) => column.textContent)).toEqual([
      expect.stringContaining("Cleo Consultant"),
      expect.stringContaining("Ada Advisor"),
      expect.stringContaining("Ben Broker"),
    ]);
  });

  it("falls back to the person carrying the category when nobody is marked primary", () => {
    render(
      <HaveQuestions
        contacts={cards}
        keyContacts={[
          { id: "c1", benefitsCategories: ["Group Life"] },
          { id: "c2", benefitsCategories: ["Retirement"] },
        ]}
        category="Retirement"
      />,
    );

    expect(screen.getAllByTestId("contact-column")[0]).toHaveTextContent(
      "Ben Broker",
    );
  });

  it("reorders nothing without a category", () => {
    // No benefit means no "key contact for this benefit" — the resolver would
    // otherwise fall back to the plan's primary person.
    render(<HaveQuestions contacts={cards} keyContacts={[{ id: "c2" }]} />);

    expect(screen.getAllByTestId("contact-column")[0]).toHaveTextContent(
      "Ada Advisor",
    );
  });

  it("gives the contact cards the typography theme's corners", () => {
    render(<HaveQuestions contacts={cards} />);

    // The cards come from the shared My Benefits Team component, so they read
    // `--portal-radius`: square under a sharp theme, curved under a round one.
    expect(
      screen.getAllByTestId("contact-card")[0].style.borderRadius,
    ).toContain("--portal-radius");
  });

  it("leaves every card neutral under the default style", () => {
    render(
      <HaveQuestions
        contacts={cards}
        keyContacts={[{ id: "c2", benefitsCategories: ["Retirement"] }]}
        category="Retirement"
        brandColor={BRAND}
      />,
    );

    screen
      .getAllByTestId("contact-card")
      .forEach((card) =>
        expect(card.style.backgroundColor).not.toBe(BRAND_RGB),
      );
  });

  it("fills only the key contact's card when the highlighted style is chosen", () => {
    render(
      <HaveQuestions
        contacts={cards}
        keyContacts={[{ id: "c2", benefitsCategories: ["Retirement"] }]}
        category="Retirement"
        brandColor={BRAND}
        keyContactCardStyle="highlighted"
      />,
    );

    // The key contact leads the row, so it is the first card.
    const rendered = screen.getAllByTestId("contact-card");
    expect(rendered[0].style.backgroundColor).toBe(BRAND_RGB);
    expect(rendered[1].style.backgroundColor).not.toBe(BRAND_RGB);

    // Everything on the filled card switches to the readable colour for that fill.
    const name = rendered[0].querySelector("h3");
    expect(name).not.toBeNull();
    expect((name as HTMLElement).style.color).toBe("rgb(255, 255, 255)");
  });

  it("treats an unknown stored style as the default card", () => {
    render(
      <HaveQuestions
        contacts={cards}
        keyContacts={[{ id: "c2", benefitsCategories: ["Retirement"] }]}
        category="Retirement"
        brandColor={BRAND}
        // A value from a older or newer release must never leave a blank card.
        keyContactCardStyle={"bogus" as never}
      />,
    );

    expect(
      screen.getAllByTestId("contact-card")[0].style.backgroundColor,
    ).not.toBe(BRAND_RGB);
  });
});
