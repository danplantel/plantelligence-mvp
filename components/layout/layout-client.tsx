"use client";

import Header from "@/components/layout/header";
import Sidebar from "@/components/layout/sidebar";
import { usePathname } from "next/navigation";
import { WizardStepper } from "@/components/wizard/wizard-stepper";
import { useNewClientWizardStore } from "@/lib/new-client-wizard-store";
import { useBenefitsWizardStore } from "@/lib/benefits-wizard-store";
import { SWRConfig } from "swr";
import { NoAccessNotice } from "@/components/pages/no-access-notice";
import {
  useViewerAccess,
  VIEWER_ACCESS_KEY,
  type ViewerAccessData,
} from "@/hooks/useViewerAccess";
import { mayUsePath } from "@/lib/teammates/nav-access";
import { DesktopOnlyGate } from "@/components/desktop-only-gate";
import { CommentModeProvider } from "@/components/comments/comment-mode-provider";
import { CommentsRail } from "@/components/comments/comments-rail";
import { MessagesModeProvider } from "@/components/messages/messages-mode-provider";
import { MessagesRail } from "@/components/messages/messages-rail";

interface NewLayoutClientProps {
  children: React.ReactNode;
  /**
   * The server-resolved access summary (see `app/(dashboard)/layout.tsx`). It seeds the
   * client read, so the nav and the guard are correct on the FIRST paint instead of
   * correcting themselves a frame later.
   */
  viewerAccess: ViewerAccessData;
}

export function NewLayoutClient({
  children,
  viewerAccess,
}: NewLayoutClientProps) {
  const pathname = usePathname();
  // Chrome-level access for the guard below. This hook runs OUTSIDE the SWRConfig this
  // component renders, so it takes the server value directly; everything deeper in the
  // tree (the sidebar, Settings) reads the same value from that provider's `fallback`.
  const { isCollaborator, can, primaryAssignment } =
    useViewerAccess(viewerAccess);

  // These Zustand subscriptions must run on EVERY route, including the
  // standalone onboarding and auth pages below. React requires the same hooks
  // in the same order on every render; subscribing only after the early returns
  // meant moving from /onboarding to a dashboard route rendered more hooks than
  // the previous render ("Rendered more hooks than during the previous render")
  // and crashed the page.
  const newClientSteps = useNewClientWizardStore((s) => s.steps);
  const newClientCurrentStep = useNewClientWizardStore((s) => s.currentStep);

  const benefitsSteps = useBenefitsWizardStore((s) => s.steps);
  const benefitsCurrentStep = useBenefitsWizardStore((s) => s.currentStep);
  const benefitsTotalSteps = useBenefitsWizardStore((s) => s.totalSteps);

  // If it's onboarding page, render without header/sidebar (the onboarding
  // gate is handled server-side by middleware, not by a client guard).
  if (pathname.includes("/onboarding")) {
    return <>{children}</>;
  }

  // Auth pages render standalone (no header/sidebar)
  if (
    pathname.startsWith("/signin") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/forget") ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/verify-code")
  ) {
    return <>{children}</>;
  }

  // Determine which wizard page we're on to show the correct stepper in header
  const isNewClientPage = pathname === "/new-client";
  // The Create Benefit wizard now lives at /new-benefits; /benefits is the
  // Browse Benefits list (which shows no stepper).
  const isBenefitsPage = pathname === "/new-benefits";
  // The Employee Resources admin page has no tab strip or stepper in the header,
  // so its Title/Subtitle can use the whole spare width — full text, no fixed
  // column and no ellipsis — while the Editing Panel is closed. (Its own header
  // takes over the identity whenever the panel opens.)
  const isEmployeeResourcesPreview = /^\/employee-resources\/[^/]+$/.test(
    pathname,
  );
  // Edit Benefit prints the plan and the benefit category as the subtitle
  // ("Edit Benefit / Acme Holdings - Retirement"), and those names are long: the
  // tab strip scrolls inside its own column, so the identity takes the room it
  // needs and shows the whole value instead of ending in "…".
  const isEditBenefitPage = pathname.startsWith("/edit-benefit/");

  // The benefits wizard does not append a step title next to the page title —
  // the header reads "Create Benefits / <Company Name>" (the company name is set
  // by the benefits page via the page-title context) and the WizardStepper in
  // the header center already conveys the step. Only the Create Plan wizard
  // keeps a step title.
  const stepTitle = isNewClientPage
    ? newClientSteps.find((s) => s.id === newClientCurrentStep)?.title ?? ""
    : undefined;

  const stepperElement = isNewClientPage ? (
    <WizardStepper />
  ) : isBenefitsPage ? (
    <WizardStepper
      steps={benefitsSteps}
      currentStep={benefitsCurrentStep}
      totalSteps={benefitsTotalSteps}
    />
  ) : undefined;

  const isWizardPage = isNewClientPage || isBenefitsPage;

  // The URL-level half of the sidebar rule: a page the nav hides is refused here too,
  // so typing it directly lands on the restricted notice instead of the page.
  const canUseThisPage = mayUsePath(pathname, { isCollaborator, can });

  // Seed the access summary into SWR's cache for the whole dashboard tree. Every
  // `useViewerAccess()` below — the guard, the sidebar, the settings page — reads it
  // synchronously, so none of them renders the wrong thing before the server's answer
  // arrives. `fallback` (not a prop) is what lets a deep consumer like Settings use it.
  //
  // Desktop-only gate: the advisor app chrome is wrapped so the dashboard is not usable
  // below the desktop breakpoint. Auth pages (signin / signup / …) and onboarding return
  // earlier, so account creation stays mobile-friendly and onboarding shows its own
  // setup-specific notice.
  return (
    <DesktopOnlyGate variant="dashboard">
      <SWRConfig value={{ fallback: { [VIEWER_ACCESS_KEY]: viewerAccess } }}>
        <CommentModeProvider>
          <MessagesModeProvider>
            <Header
              stepper={stepperElement}
              stepTitle={stepTitle}
              // Create Benefits prints the same long plan + category subtitle, so
              // it asks for the full title too.
              fullTitle={
                isEmployeeResourcesPreview || isEditBenefitPage || isBenefitsPage
              }
            />
            <div className="flex bg-background">
              <Sidebar />
              <main
                className={`flex-1 ${
                  isWizardPage ? "pt-[72px]" : "pt-16"
                } overflow-y-auto duration-200 ease-in-out bg-background`}
                style={{
                  // Clears the sidebar *and* any Preview inline Editing Panel
                  // (`--editor-inset` is only set by the Preview pages).
                  marginLeft:
                    "calc(var(--sidebar-width, 16rem) + var(--editor-inset, 0px))",
                  // Reserves the right-hand rail's column while EITHER rail is open. `max` rather
                  // than a sum, because the arbiter in lib/right-panel.ts guarantees the two are
                  // never open together — so the variables are never both set, and if a future
                  // refactor ever allowed it this degrades to one rail's width instead of silently
                  // reserving two. Pages with their own fixed bars subtract the same variable
                  // themselves (see plans/plan-benefit-comments.md).
                  paddingRight:
                    "max(var(--comments-inset, 0px), var(--messages-inset, 0px))",
                }}
              >
                {canUseThisPage ? (
                  children
                ) : (
                  // `NoAccessNotice` positions itself absolutely, so it needs a positioned box
                  // to centre inside rather than the raw <main>.
                  <div className="relative min-h-[60vh]">
                    <NoAccessNotice
                      // Same heading as the plan/section refusal, so "no access" reads the same
                      // wherever it is met. The URL being refused names no plan, so the sentence
                      // is built from the plan the viewer DOES have (`primaryAssignment`): who
                      // invited them, which plan, and — when the grant is scoped — which section,
                      // with "Go to <section>" instead of a bare way back. The generic body stays
                      // for a collaborator who holds no assignment yet.
                      message="This area isn’t part of your access"
                      reason="page_restricted_for_collaborator"
                      backHref="/benefits"
                      backLabel="Back to Benefits"
                      planId={primaryAssignment?.planId}
                      organizationName={primaryAssignment?.organizationName}
                      planCompanyName={primaryAssignment?.planCompanyName}
                      assignedCategories={primaryAssignment?.categories ?? []}
                      ownerUserId={primaryAssignment?.ownerUserId}
                    />
                  </div>
                )}
              </main>
            </div>
            <CommentsRail />
            <MessagesRail />
          </MessagesModeProvider>
        </CommentModeProvider>
      </SWRConfig>
    </DesktopOnlyGate>
  );
}
