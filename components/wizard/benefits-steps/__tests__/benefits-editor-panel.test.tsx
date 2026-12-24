import React from "react";

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  APP_HEADER_HEIGHT_CLASS,
  WIZARD_HEADER_HEIGHT_CLASS,
} from "@/lib/app-header-height";
import { BenefitsEditorPanel } from "../benefits-editor-panel";
import { useBenefitsWizardStore } from "@/lib/benefits-wizard-store";

/**
 * Section 6 ("How Can We Help You Today?") owns the wide Account Access card's
 * three fields — Plan / Group ID, the required "Register or Log In" URL and
 * the Provider / Recordkeeper. They are the SAME stored values Benefit Access &
 * Materials edits, so typing in either place must land on
 * `step1.insurancePlanId` / `insuranceLoginUrl` / `providerContact`.
 *
 * The panel's order is: 1 Portal Header Button, 2 Typography, 3 Branding,
 * 4 Benefit Messaging, 5 Video Source, 6 How Can We Help You Today?,
 * 7 Get Quick Answers.
 */

function seed() {
  useBenefitsWizardStore.getState().saveStepData(1, {
    planId: "plan-1",
    benefitCategory: "Retirement",
    contactId: "",
    benefitTitle: "Retirement Plan Benefits",
  } as any);
}

/** The Section 6 block (the heading's nearest `rounded-xl` wrapper). */
function sectionSix(): HTMLElement {
  const heading = screen.getByText(/Section 6: How Can We Help You Today\?/);
  const section = heading.closest(".rounded-xl");
  if (!section) throw new Error("Section 6 wrapper not found");
  return section as HTMLElement;
}

function step1() {
  return useBenefitsWizardStore.getState().stepData.step1 as any;
}

function renderPanel(errorFields?: string[]) {
  return render(
    <BenefitsEditorPanel
      isOpen
      isAnimating={false}
      onClose={vi.fn()}
      errorFields={errorFields}
    />,
  );
}

/**
 * The Card Layout section's own controls: the show/hide checkbox (it writes the
 * layout's `enabled` flag, which the portal section reads) and, when the plan is
 * driven by Featured placements, "Move to Quick Answers" on each card.
 */
describe("BenefitsEditorPanel card layout", () => {
  beforeEach(() => {
    seed();
  });

  it("offers the show/hide checkbox on each card again", () => {
    renderPanel();

    expect(
      within(sectionSix()).getByTestId("help-card-enabled-account-access"),
    ).toBeInTheDocument();
  });

  it("hides a card through the checkbox, keeping its slot", () => {
    renderPanel();

    fireEvent.click(
      within(sectionSix()).getByTestId("help-card-enabled-account-access"),
    );

    const layout = (step1()?.helpCards ?? []) as { id: string; enabled?: boolean }[];
    const hidden = layout.find((entry) => entry.id === "account-access");
    expect(hidden?.enabled).toBe(false);
    // The card keeps its place: only the flag changed.
    expect(layout.length).toBeGreaterThan(1);
    expect(layout[0].id).toBe("account-access");
  });

  it("sets the card's own fields before the layout that arranges them", () => {
    renderPanel();

    const section = sectionSix();
    // Plan / Group ID, the Register or Log In URL and the Provider /
    // Recordkeeper describe what the Account Access card SAYS, so they lead the
    // section and the Card Layout follows them.
    const fieldsLabel = within(section).getByText("Plan / Group ID");
    const layoutLabel = within(section).getByText("Card Layout");

    expect(
      fieldsLabel.compareDocumentPosition(layoutLabel) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("offers a visibility checkbox beside the card's own fields", () => {
    renderPanel();

    // On by default: a plan that stores no layout still shows the card.
    expect(
      within(sectionSix()).getByTestId("account-access-visible"),
    ).toBeChecked();
  });

  it("hides the Account Access card from beside its own fields, keeping its slot", () => {
    renderPanel();

    fireEvent.click(within(sectionSix()).getByTestId("account-access-visible"));

    const layout = (step1()?.helpCards ?? []) as {
      id: string;
      primary?: boolean;
      enabled?: boolean;
    }[];
    const hidden = layout.find((entry) => entry.id === "account-access");
    // The same `enabled` flag the Card Layout checkbox writes, so the two
    // controls read back each other's state.
    expect(hidden?.enabled).toBe(false);
    // Hiding is not deleting: the card keeps its slot and its Primary flag.
    expect(layout[0]?.id).toBe("account-access");
    expect(layout[0]?.primary).toBe(true);
  });
});

describe("BenefitsEditorPanel account access fields", () => {
  beforeEach(() => {
    seed();
  });

  it("puts the Account Access fields in Section 6", () => {
    renderPanel();
    const section = sectionSix();

    expect(within(section).getByText("Plan / Group ID")).toBeInTheDocument();
    expect(
      within(section).getByText(/Register or Log In Button URL/),
    ).toBeInTheDocument();
    expect(
      within(section).getByText("Provider / Recordkeeper"),
    ).toBeInTheDocument();
  });

  it("marks the login URL as required in Section 6", () => {
    renderPanel();

    expect(
      within(sectionSix()).getByText("*", { selector: "span" }),
    ).toBeInTheDocument();
  });

  it("formats the Plan / Group ID as xxxx-xxxx-xxxx", () => {
    renderPanel();

    fireEvent.change(
      within(sectionSix()).getByPlaceholderText("xxxx-xxxx-xxxx"),
      { target: { value: "abcd1234" } },
    );

    expect(step1().insurancePlanId).toBe("ABCD-1234");
  });

  it("saves the login URL the card's button opens", () => {
    renderPanel();

    fireEvent.change(
      within(sectionSix()).getByPlaceholderText(
        "e.g. https://portal.empower.com/auth/login",
      ),
      { target: { value: "https://portal.example.com/login" } },
    );

    expect(step1().insuranceLoginUrl).toBe("https://portal.example.com/login");
  });

  it("saves the provider / recordkeeper from Section 6", () => {
    renderPanel();
    const section = sectionSix();

    fireEvent.change(
      within(section).getByPlaceholderText(
        "e.g. Voya, Empower, Principal, Fidelity",
      ),
      { target: { value: "Empower Retirement" } },
    );
    fireEvent.change(
      within(section).getByPlaceholderText("Provider contact (optional)"),
      { target: { value: "Dana Reed" } },
    );

    expect(step1().providerContact).toMatchObject({
      companyName: "Empower Retirement",
      contactName: "Dana Reed",
    });
  });

  it("has no separate Benefit Access & Materials section any more", () => {
    renderPanel();

    expect(
      screen.queryByText(/Benefit Access & Materials/),
    ).not.toBeInTheDocument();
    // One editing surface for each of the card's fields.
    expect(screen.getAllByPlaceholderText("xxxx-xxxx-xxxx")).toHaveLength(1);
    expect(
      screen.getAllByPlaceholderText(
        "e.g. https://portal.empower.com/auth/login",
      ),
    ).toHaveLength(1);
  });
});

/**
 * Section 1 is the panel's only PLAN-level section: the portal header's call to
 * action (Login / Schedule a Call / None). It leads the panel, and every other
 * section moved down one number to make room for it.
 */
describe("BenefitsEditorPanel portal header button", () => {
  const SCHEDULE_URL_PLACEHOLDER =
    "https://calendly.com/your-team/benefits-review";
  const LOGIN_URL_PLACEHOLDER =
    "https://portal.empower.com/auth/login";

  beforeEach(() => {
    seed();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve({ ok: true, json: async () => ({}) } as any)),
    );
  });

  it("leads the panel with Section 1", () => {
    renderPanel();

    expect(
      screen.getByText(/Section 1: Portal Header Button/),
    ).toBeInTheDocument();
  });

  it("defaults to Login for a plan that stores nothing", () => {
    renderPanel();

    expect(screen.getByRole("radio", { name: /Login/ })).toBeChecked();
    // The live summary pill spells out what the header will show.
    expect(screen.getByText("Header shows")).toBeInTheDocument();
  });

  it("asks for the Login URL — required — while Login is selected", () => {
    renderPanel();

    const input = screen.getByLabelText(/Login URL/);
    expect(input).toHaveAttribute("aria-required", "true");
    expect(input).toHaveAttribute("placeholder", LOGIN_URL_PLACEHOLDER);

    // The required marker sits in the field's own block, which is the element
    // the validation scrolls to.
    const field = input.closest(
      '[data-field="headerCtaLoginUrl"]',
    ) as HTMLElement | null;
    expect(field).not.toBeNull();
    expect(within(field as HTMLElement).getByText("*")).toBeInTheDocument();
  });

  it("saves the Login URL into the wizard store", () => {
    renderPanel();

    fireEvent.change(screen.getByLabelText(/Login URL/), {
      target: { value: "https://portal.example.com/auth" },
    });

    expect(step1().headerCta).toMatchObject({
      mode: "login",
      loginUrl: "https://portal.example.com/auth",
    });
  });

  it("hides the Login URL away from Login but keeps it for the way back", () => {
    renderPanel();

    fireEvent.change(screen.getByLabelText(/Login URL/), {
      target: { value: "https://portal.example.com/auth" },
    });
    fireEvent.click(screen.getByRole("radio", { name: /None/ }));

    expect(screen.queryByLabelText(/Login URL/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /Login/ }));

    expect(screen.getByLabelText(/Login URL/)).toHaveValue(
      "https://portal.example.com/auth",
    );
  });

  it("shows the plan's stored booking choice without touching the store", () => {
    useBenefitsWizardStore.getState().saveStepData(1, {
      ...(useBenefitsWizardStore.getState().stepData.step1 as any),
      selectedPlan: {
        employeePortalPreview: {
          headerCta: {
            mode: "schedule",
            url: "https://cal.com/team",
            label: "Book a review",
          },
        },
      },
    } as any);

    renderPanel();

    expect(
      screen.getByRole("radio", { name: /Schedule a Call/ }),
    ).toBeChecked();
    expect(
      screen.getByDisplayValue("https://cal.com/team"),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue("Book a review")).toBeInTheDocument();
    // Reading the plan's value must not count as an edit.
    expect(step1().headerCta).toBeUndefined();
  });

  it("writes the choice into the wizard store", () => {
    renderPanel();

    fireEvent.click(screen.getByRole("radio", { name: /None/ }));

    expect(step1().headerCta).toMatchObject({ mode: "none" });
  });

  it("keeps the booking link when the advisor switches away and back", () => {
    renderPanel();

    fireEvent.click(screen.getByRole("radio", { name: /Schedule a Call/ }));
    fireEvent.change(screen.getByPlaceholderText(SCHEDULE_URL_PLACEHOLDER), {
      target: { value: "https://cal.com/team" },
    });
    fireEvent.click(screen.getByRole("radio", { name: /Login/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Schedule a Call/ }));

    expect(
      screen.getByDisplayValue("https://cal.com/team"),
    ).toBeInTheDocument();
  });

  it("asks for the Booking link and Button label — both required — while Schedule a Call is selected", () => {
    renderPanel();

    fireEvent.click(screen.getByRole("radio", { name: /Schedule a Call/ }));

    const url = screen.getByLabelText(/Booking link/);
    const label = screen.getByLabelText(/Button label/);
    expect(url).toHaveAttribute("aria-required", "true");
    expect(label).toHaveAttribute("aria-required", "true");

    // The required marker sits in each field's own block, which is the element
    // the validation scrolls to.
    const urlField = url.closest(
      '[data-field="headerCtaScheduleUrl"]',
    ) as HTMLElement | null;
    expect(urlField).not.toBeNull();
    expect(within(urlField as HTMLElement).getByText("*")).toBeInTheDocument();
    const labelField = label.closest(
      '[data-field="headerCtaScheduleLabel"]',
    ) as HTMLElement | null;
    expect(labelField).not.toBeNull();
    expect(
      within(labelField as HTMLElement).getByText("*"),
    ).toBeInTheDocument();
  });

  it("writes the Booking link and Button label into the wizard store", () => {
    renderPanel();

    fireEvent.click(screen.getByRole("radio", { name: /Schedule a Call/ }));
    fireEvent.change(screen.getByLabelText(/Booking link/), {
      target: { value: "https://cal.com/team" },
    });
    fireEvent.change(screen.getByLabelText(/Button label/), {
      target: { value: "Book a review" },
    });

    expect(step1().headerCta).toMatchObject({
      mode: "schedule",
      url: "https://cal.com/team",
      label: "Book a review",
    });
  });

  it("flags the empty Schedule a Call fields red after a failed validation", () => {
    renderPanel(["headerCtaScheduleUrl", "headerCtaScheduleLabel"]);

    fireEvent.click(screen.getByRole("radio", { name: /Schedule a Call/ }));

    expect(screen.getByLabelText(/Booking link/).className).toContain(
      "border-red-500",
    );
    expect(screen.getByLabelText(/Button label/).className).toContain(
      "border-red-500",
    );

    // Filling one clears its own border and leaves the other flagged.
    fireEvent.change(screen.getByLabelText(/Booking link/), {
      target: { value: "https://cal.com/team" },
    });

    expect(screen.getByLabelText(/Booking link/).className).not.toContain(
      "border-red-500",
    );
    expect(screen.getByLabelText(/Button label/).className).toContain(
      "border-red-500",
    );
  });

  it("does not flag Login's own URL for the Schedule a Call fields", () => {
    renderPanel(["headerCtaScheduleUrl", "headerCtaScheduleLabel"]);

    // Login is the default mode: the Schedule fields are not on screen, and its
    // own required field is not flagged by the Schedule validation ids.
    expect(screen.getByLabelText(/Login URL/).className).not.toContain(
      "border-red-500",
    );
  });
});

describe("BenefitsEditorPanel section order", () => {
  beforeEach(() => {
    seed();
  });

  it("runs Portal Header Button, Typography, Branding, Messaging, Video, Help, Quick Answers", () => {
    renderPanel();

    const labels = screen
      .getAllByText(/^Section \d+:/)
      .map((element) => element.textContent);

    // Video Source precedes How Can We Help You Today? — that is the order the
    // portal reads in, and the panel must match it.
    expect(labels.slice(0, 5)).toEqual([
      "Section 1: Portal Header Button",
      "Section 2: Typography",
      "Section 3: Branding",
      "Section 4: Benefit Messaging",
      "Section 5: Video Source",
    ]);

    const helpCardsAt = labels.indexOf("Section 6: How Can We Help You Today?");
    expect(helpCardsAt).toBe(5);

    // Quick Answers renders only once a location resolves, so it is asserted by
    // position when present rather than required.
    const quickAnswersAt = labels.indexOf(
      "Section 7: Get Quick Answers to Common Benefits Questions",
    );
    if (quickAnswersAt !== -1)
      expect(quickAnswersAt).toBeGreaterThan(helpCardsAt);
  });

  it("puts the portal's Benefit Documents between Quick Answers and Have Questions", () => {
    render(
      <BenefitsEditorPanel
        isOpen
        isAnimating={false}
        onClose={vi.fn()}
        benefitDocumentsSection={<p>documents editor</p>}
        extraSections={[{ title: "Disclosure", content: <p>disclosure</p> }]}
      />,
    );

    const labels = screen
      .getAllByText(/^Section \d+:/)
      .map((element) => element.textContent);
    const at = (label: string) => labels.indexOf(label);

    expect(at("Section 8: Benefit Documents")).toBeGreaterThan(-1);
    expect(at("Section 9: Have Questions?")).toBeGreaterThan(
      at("Section 8: Benefit Documents"),
    );
    // Everything appended after the real sections moves along with them.
    expect(at("Section 10: Disclosure")).toBeGreaterThan(
      at("Section 9: Have Questions?"),
    );
    // …and the documents editor is the section's content.
    expect(screen.getByText("documents editor")).toBeInTheDocument();
  });

  it("closes the numbering up when the documents section is not provided", () => {
    renderPanel();

    // The dashboard wizard and Edit Benefit keep their own documents step, so
    // "Have Questions?" stays Section 8 there.
    expect(screen.getByText("Section 8: Have Questions?")).toBeInTheDocument();
  });
});

describe("BenefitsEditorPanel header badge", () => {
  beforeEach(() => {
    seed();
  });

  it("renders a host-provided prefix alongside the plan badge", () => {
    render(
      <BenefitsEditorPanel
        isOpen
        isAnimating={false}
        onClose={vi.fn()}
        headerBadgePrefix={<span>Live</span>}
      />,
    );

    // This is how the portal adds its red Live tag without the dashboard
    // wizard/Edit Benefit gaining one.
    expect(screen.getByText("Live")).toBeInTheDocument();
  });
});

describe("BenefitsEditorPanel header bar", () => {
  beforeEach(() => {
    seed();
  });

  const panelHeader = () =>
    document.querySelector("[data-editor-panel-header]") as HTMLElement;

  it("matches the app Header by default — the Preview tabs' 64px bar", () => {
    renderPanel();

    expect(panelHeader().className).toContain(APP_HEADER_HEIGHT_CLASS);
    // The old eyebrow is gone from the dashboard panel header.
    expect(
      screen.queryByText("Plan Branding & Messaging"),
    ).not.toBeInTheDocument();
  });

  it("takes the wizard's taller header when Create Benefits passes it", () => {
    render(
      <BenefitsEditorPanel
        isOpen
        isAnimating={false}
        onClose={vi.fn()}
        headerHeightClassName={WIZARD_HEADER_HEIGHT_CLASS}
      />,
    );

    expect(panelHeader().className).toContain("h-[72px]");
  });
});

/**
 * Editing a control asks the preview — or the portal's live hub page — to
 * scroll to the region the field lives in, through `benefitsPreviewScrollTo`.
 */
describe("BenefitsEditorPanel preview scroll hand-off", () => {
  beforeEach(() => {
    seed();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve({ ok: true, json: async () => ({}) } as any)),
    );
  });

  function captureScrollFields() {
    const fields: string[] = [];
    const listener = (event: Event) => {
      const field = (event as CustomEvent<{ field?: string }>).detail?.field;
      if (field) fields.push(field);
    };
    window.addEventListener("benefitsPreviewScrollTo", listener);
    return {
      fields,
      stop: () =>
        window.removeEventListener("benefitsPreviewScrollTo", listener),
    };
  }

  it("asks for the video section when the video source changes", () => {
    const capture = captureScrollFields();
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /Paste URL/ }));

    expect(capture.fields).toContain("planVideo");
    capture.stop();
  });

  it("asks for the video section while the thumbnail is edited", () => {
    // A video is what gives the section its Thumbnail controls.
    useBenefitsWizardStore.getState().saveStepData(1, {
      ...(useBenefitsWizardStore.getState().stepData.step1 as any),
      planVideo: "plan-videos/intro.webm",
      planVideoFileName: "intro.webm",
    } as any);
    const capture = captureScrollFields();
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /From Video/ }));

    expect(capture.fields).toContain("planVideo");
    capture.stop();
  });

  it("asks for Have Questions when the key contact card style changes", () => {
    const capture = captureScrollFields();
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /Highlighted/ }));

    expect(capture.fields).toContain("haveQuestions");
    capture.stop();
  });

  it("asks for the help section when the card layout is arranged", () => {
    const capture = captureScrollFields();
    renderPanel();

    fireEvent.mouseDown(
      screen.getByTestId("help-card-enabled-account-access"),
    );

    expect(capture.fields).toContain("helpCards");
    capture.stop();
  });

  it("asks for the top of the page when a Typography theme is focused", () => {
    const capture = captureScrollFields();
    renderPanel();

    act(() => {
      screen
        .getByRole("button", { name: /Classic typography theme/i })
        .focus();
    });

    expect(capture.fields).toContain("messaging");
    capture.stop();
  });

  it("asks for Have Questions when its style buttons are reached by keyboard", () => {
    const capture = captureScrollFields();
    renderPanel();

    act(() => {
      screen.getByRole("button", { name: /Highlighted/ }).focus();
    });

    expect(capture.fields).toContain("haveQuestions");
    capture.stop();
  });
});

describe("BenefitsEditorPanel section surfaces", () => {
  beforeEach(() => {
    seed();
  });

  it("paints every section's controls on the Employee Resources card surface", () => {
    renderPanel();

    const headings = screen.getAllByText(/^Section \d+:/);
    expect(headings.length).toBeGreaterThanOrEqual(6);

    for (const heading of headings) {
      const section = heading.closest(".rounded-xl") as HTMLElement | null;
      expect(section, heading.textContent ?? "").not.toBeNull();
      const card = section?.querySelector(
        ".rounded-lg.border-muted.bg-white",
      ) as HTMLElement | null;
      expect(card, heading.textContent ?? "").not.toBeNull();
      expect(card?.className, heading.textContent ?? "").toContain(
        "dark:bg-gray-800",
      );
    }
  });

  it("uses the same side spacing inside the panel as Client and Employee Resources", () => {
    renderPanel();

    const body = document.querySelector("[data-lenis-wrapper]") as HTMLElement;
    const content = body.querySelector(
      "[data-lenis-content] > div",
    ) as HTMLElement | null;
    expect(body.className).toContain("px-4");
    expect(content).not.toBeNull();
    // The wrapper's px-4 is the only horizontal inset — no extra p-6 on the
    // content column like the benefits panel used to add.
    expect(content?.className).toContain("pb-20");
    expect(content?.className).not.toMatch(/\bp[xy]?-(4|6)\b/);
  });
});
