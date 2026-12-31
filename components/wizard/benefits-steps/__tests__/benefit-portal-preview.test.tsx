import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Preview's blue edit buttons.
 *
 * On the portal a hub opened with `?edit=true` draws one labelled blue pill per
 * region ("Edit header background", "Edit video section", …) and clicking it
 * points the Edit Panel at that region. The Create/Edit Benefit Preview used to
 * draw bare hover pencils on two of them and nothing on the rest; it now carries
 * the portal's own pills, so the two views read the same and every region the
 * panel owns is one click away.
 */

vi.mock("@/lib/fetch-profile", () => ({
  fetchProfileOnce: () => Promise.resolve(null),
}));

vi.mock("swr", () => ({
  default: () => ({ data: undefined }),
}));

// The regions are covered by their own suites; here they are landmarks.
vi.mock(
  "@/components/pages/client-portal/sections/portal-welcome-banner",
  () => ({ PortalWelcomeBanner: () => <div>banner</div> }),
);
vi.mock("@/components/pages/client-portal/sections/benefits-video-section", () => ({
  BenefitsVideoSection: () => <div>journey</div>,
}));
vi.mock(
  "@/components/pages/client-portal/sections/how-can-we-help-section",
  () => ({
    HowCanWeHelpSection: () => <div>help cards</div>,
    formatPlanGroupIdLabel: () => "",
    ACCOUNT_ACCESS_CARD_ID: "account-access",
  }),
);
vi.mock(
  "@/components/pages/client-portal/sections/quick-answers-section",
  () => ({
    QuickAnswersSection: ({ phonePreview }: { phonePreview?: boolean }) => (
      <div data-testid="quick-answers" data-phone-preview={String(!!phonePreview)}>
        quick answers
      </div>
    ),
  }),
);
vi.mock("@/components/pages/client-portal/sections/have-questions", () => ({
  HaveQuestions: () => <div>have questions</div>,
}));
vi.mock(
  "@/components/pages/client-portal/sections/benefit-document-section",
  () => ({ BenefitDocumentSection: () => <div>documents</div> }),
);

import { BenefitPortalPreview } from "../benefit-portal-preview";
import { useBenefitsWizardStore } from "@/lib/benefits-wizard-store";

const BUTTONS = [
  "Edit header background",
  "Edit video section",
  "Edit how we can help",
  "Edit quick answers",
  "Edit have questions",
];

describe("BenefitPortalPreview — blue edit buttons", () => {
  beforeEach(() => {
    useBenefitsWizardStore.getState().saveStepData(1, {
      planId: "plan-1",
      benefitCategory: "Retirement",
      benefitTitle: "Retirement Plan Benefits",
    } as any);
  });

  it("labels every region the Edit Panel owns, in page order", () => {
    render(<BenefitPortalPreview />);

    expect(
      screen
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(BUTTONS);
    // The label is painted on the pill, not hidden behind a bare pencil.
    expect(
      screen.getByRole("button", { name: "Edit how we can help" }),
    ).toHaveTextContent("Edit how we can help");
  });

  it("tells Quick Answers it is drawing a phone in the mobile preview", () => {
    // The phone preview lives in a 390px iframe the section cannot measure (its JS
    // runs in the host window, so `useMediaQuery` answers "desktop"). The desktop
    // panel's answers are `hidden md:block`, which inside the iframe meant tapping a
    // question opened nothing — so the preview states the layout instead.
    const { unmount } = render(<BenefitPortalPreview mobile />);
    expect(screen.getByTestId("quick-answers")).toHaveAttribute(
      "data-phone-preview",
      "true",
    );
    unmount();

    // The desktop preview leaves the section to decide for itself.
    render(<BenefitPortalPreview />);
    expect(screen.getByTestId("quick-answers")).toHaveAttribute(
      "data-phone-preview",
      "false",
    );
  });

  it("asks the Edit Panel for the section each button names", () => {
    const open = vi.fn();
    window.addEventListener("openBenefitsEditor", open);

    try {
      render(<BenefitPortalPreview />);

      for (const label of BUTTONS) {
        fireEvent.click(screen.getByRole("button", { name: label }));
      }

      expect(
        open.mock.calls.map(
          (call) => (call[0] as CustomEvent<{ sectionId: string; fieldId?: string }>).detail,
        ),
      ).toEqual([
        // The photograph is a card inside Branding, not a section of its own.
        { sectionId: "branding", fieldId: "brandImages.header" },
        { sectionId: "planVideo", fieldId: undefined },
        { sectionId: "helpCards", fieldId: undefined },
        { sectionId: "quickAnswers", fieldId: undefined },
        { sectionId: "haveQuestions", fieldId: undefined },
      ]);
    } finally {
      window.removeEventListener("openBenefitsEditor", open);
    }
  });
});
