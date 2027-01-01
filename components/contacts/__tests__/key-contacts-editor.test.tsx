import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

/**
 * The shared contact form (Create Plan's Step 3 Edit Panel and the portal's My
 * Benefits Team panel) carries the Contact Form CTA.
 *
 * Its call-to-action is the PlanTelligence `/contact` page, so its settings are
 * the participant-facing "Topic of Interest" choices — the same
 * `ContactFormTopicBuilder` the wizard's contact form slide renders. These tests
 * pin that swap: no typed-in URL box, the builder instead, the choices saved on
 * the contact, and the link rebuilt with them.
 */

// The controls this suite does not exercise are stubbed so it covers the CTA
// wiring only.
vi.mock("@/components/ui/universal-image-editor-modal", () => ({
  UniversalImageEditorModal: () => null,
}));
vi.mock("@/components/ui/chip-typeahead", () => ({ ChipTypeahead: () => null }));
vi.mock("@/components/ui/contact-email-conflict-notice", () => ({
  ContactEmailConflictHint: () => null,
  ContactEmailConflictNotice: () => null,
}));
vi.mock("@/components/ui/contact-form-fields", () => ({
  ContactFormFields: () => null,
}));

import { KeyContactsEditor } from "@/components/contacts/key-contacts-editor";
import type { KeyContact } from "@/types/new-client-wizard";

/** A contact whose CTA is the contact form — the branch the topics live in. */
function contactWithContactForm(
  overrides: Partial<KeyContact> = {},
): KeyContact {
  return {
    id: "c1",
    name: "Dana Reid",
    firstName: "Dana",
    lastName: "Reid",
    email: "dana@acme.test",
    phone: "(555) 010-0100",
    title: "Benefits Advisor",
    companyName: "Acme Wealth",
    contactType: "individual",
    benefitsCategories: ["Retirement"],
    benefitsCategory: "Retirement",
    enableContactButton: true,
    contactButtonTypes: ["url"],
    ...overrides,
  } as KeyContact;
}

function renderEditor(
  options: { contact?: KeyContact; customBenefitTitle?: string } = {},
) {
  const contact = options.contact ?? contactWithContactForm();
  const onPatch = vi.fn();
  render(
    <KeyContactsEditor
      contacts={[contact]}
      onPatch={onPatch}
      onSaveContact={vi.fn(async () => true)}
      onDeleteContact={vi.fn(async () => {})}
      customBenefitTitle={options.customBenefitTitle}
    />,
  );
  return { onPatch };
}

async function openContactRow(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByText("Dana Reid"));
}

describe("KeyContactsEditor — the Contact Form CTA's topics", () => {
  it("replaces the Contact Form URL box with the contact form's topic builder", async () => {
    const user = userEvent.setup();
    renderEditor();

    await openContactRow(user);

    // The builder's own heading — the config now lives in the shared control.
    expect(screen.getByText("Topics of Interest")).toBeInTheDocument();
    // …and the typed-in URL box is gone.
    expect(screen.queryByText("Contact Form URL")).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("https://forms.company.com/..."),
    ).not.toBeInTheDocument();
  });

  it("starts on the category's suggested topics", async () => {
    const user = userEvent.setup();
    renderEditor();

    await openContactRow(user);

    // Retirement's six suggestions are active until the advisor shapes the list.
    expect(screen.getByText("6 shown")).toBeInTheDocument();
  });

  it("lists every suggestion once — the list IS the suggestions, not a second copy", async () => {
    const user = userEvent.setup();
    renderEditor();

    await openContactRow(user);
    await user.click(screen.getByText("Topics of Interest"));

    // Retirement's suggestions are the ordered list itself…
    expect(
      screen.getAllByText("How to enroll in the retirement plan"),
    ).toHaveLength(1);
    // …so there is no "Suggested for …" block repeating them.
    expect(
      screen.queryByText("Suggested for Retirement"),
    ).not.toBeInTheDocument();
  });

  it("offers only the suggestions the contact is not carrying yet", async () => {
    const user = userEvent.setup();
    const { onPatch } = renderEditor({
      contact: contactWithContactForm({
        contactFormTopics: [
          { id: "topic-other", label: "Other", enabled: true },
        ],
      }),
    });

    await openContactRow(user);
    await user.click(screen.getByText("Topics of Interest"));

    // The contact carries only "Other", so the block lists what is missing.
    expect(screen.getByText("Suggested for Retirement")).toBeInTheDocument();
    await user.click(
      screen.getByRole("checkbox", {
        name: "How to enroll in the retirement plan",
      }),
    );

    const [, patch] = onPatch.mock.calls.at(-1) as [
      string,
      Record<string, any>,
    ];
    expect(
      (patch.contactFormTopics as { label: string }[]).map((t) => t.label),
    ).toContain("How to enroll in the retirement plan");
  });

  it("saves the topics on the contact and rebuilds the /contact link with them", async () => {
    const user = userEvent.setup();
    const { onPatch } = renderEditor();

    await openContactRow(user);
    await user.click(screen.getByText("Topics of Interest"));
    await user.type(
      screen.getByPlaceholderText("Add a custom topic…"),
      "My Custom Topic",
    );
    await user.click(screen.getByRole("button", { name: /Add Topic/ }));

    const [contactId, patch] = onPatch.mock.calls.at(-1) as [
      string,
      Record<string, any>,
    ];
    expect(contactId).toBe("c1");
    expect(
      (patch.contactFormTopics as { label: string }[]).map((t) => t.label),
    ).toContain("My Custom Topic");

    // The link the Contact Form button opens carries the choices, so it is
    // rebuilt in the same patch.
    const href = new URL(patch.websiteUrl as string);
    expect(href.pathname).toBe("/contact");
    expect(href.searchParams.get("to")).toBe("dana@acme.test");
    expect(href.searchParams.get("topics")).toContain("My Custom Topic");
  });

  it("mints the /contact link when the advisor picks the contact form", async () => {
    const user = userEvent.setup();
    const { onPatch } = renderEditor({
      contact: contactWithContactForm({
        // A contact whose button is already open on "Schedule Appt.".
        contactButtonTypes: ["calendar"],
        contactButtonType: "calendar",
      }),
    });

    await openContactRow(user);
    await user.click(screen.getByRole("button", { name: "Contact Form" }));

    const [, patch] = onPatch.mock.calls.at(-1) as [
      string,
      Record<string, any>,
    ];
    expect(patch.contactButtonTypes).toContain("url");
    // Picking the form also writes the URL its button opens, so the card gets a
    // working button without a trip to another editor.
    const href = new URL(patch.websiteUrl as string);
    expect(href.pathname).toBe("/contact");
    expect(href.searchParams.get("to")).toBe("dana@acme.test");
  });

  it("names the plan's own custom benefit in the Company / Plan Sponsor list", async () => {
    const user = userEvent.setup();
    renderEditor({
      contact: contactWithContactForm({
        benefitsCategories: ["Company / Plan Sponsor"],
        benefitsCategory: "Company / Plan Sponsor",
      }),
      customBenefitTitle: "Mindfulness and Me",
    });

    await openContactRow(user);
    await user.click(screen.getByText("Topics of Interest"));

    // The stored label keeps the placeholder; only what the advisor reads wears
    // the benefit's name — on the suggestion and on the active row alike.
    expect(screen.getAllByText("Mindfulness and Me").length).toBeGreaterThan(0);
    expect(screen.queryByText("Custom Benefits")).not.toBeInTheDocument();
  });
});
