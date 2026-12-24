import React from "react";

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BenefitEditPage } from "@/components/pages/benefits/benefit-edit-page";

/**
 * Edit Benefit page.
 *
 * The wizard store, the shared step screens, the preview and the delete dialog
 * are mocked, so these tests assert this page's own orchestration: hydration,
 * tabs, the Custom name, save/delete, the portal link and the preview layout.
 */

const mocks = vi.hoisted(() => {
  const state: any = {};
  /** Stand-ins for the store's zustand subscribers. */
  const listeners = new Set<(state: any, previous: any) => void>();
  /** The snapshot React compares — replaced whenever the store is written. */
  let cached: any = null;

  /** Notify every subscriber with the new state and the previous step slice. */
  const emit = (previousStepData: unknown) => {
    const previous = { ...state, stepData: previousStepData };
    cached = { ...state };
    listeners.forEach((listener) => listener(cached, previous));
  };

  /**
   * A step's own `saveStepData`: replaces that step's slice and notifies the
   * subscribers the way zustand does. Used to simulate the load-time pre-fill
   * the steps write while they fetch.
   */
  const writeStep = (step: number, data: any) => {
    const previousStepData = state.stepData;
    state.stepData = { ...previousStepData, [`step${step}`]: data };
    emit(previousStepData);
  };

  const resetState = (overrides: Record<string, unknown> = {}) => {
    listeners.clear();
    for (const key of Object.keys(state)) delete state[key];
    Object.assign(state, {
      stepData: {
        step1: {
          planId: "plan-1",
          benefitCategory: "Retirement",
          benefitTitle: "Retirement Plan Benefits",
          // Step 1's pre-fill has already adopted this category's Benefit row, so its
          // Glance Card / Portal Header fields are settled and only a real hold shows.
          benefitFieldsLoadedCategories: ["Retirement"],
          // The Landing Page Card is required, so the base draft carries it.
          landingCardImage: { url: "https://cdn.test/landing.png" },
          landingCardBody: "A short landing card body.",
          // Section 1's Portal Header Login URL is required while Login is
          // selected, so the base draft carries one.
          headerCta: { mode: "login", loginUrl: "https://portal.test/login" },
          selectedPlan: { companyName: "Acme Corp", slug: "acme" },
        },
      },
      saveStepData: vi.fn((step: number, data: any) => writeStep(step, data)),
      goToStep: vi.fn(),
      ...overrides,
    });
    cached = { ...state };
    return state;
  };

  return {
    state,
    listeners,
    writeStep,
    getSnapshot: () => cached,
    resetState,
    rehydrate: vi.fn(async () => {}),
    setTitle: vi.fn(),
    setSubtitle: vi.fn(),
    push: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
    toastLoading: vi.fn(),
    toastWarning: vi.fn(),
    toastDismiss: vi.fn(),
    saveBenefit: vi.fn(
      async (): Promise<{ success: boolean; error?: string }> => ({
        success: true,
      }),
    ),
    purgeDraftBenefit: vi.fn(async () => {}),
    forgetDraftBenefit: vi.fn(),
    invalidateClientCache: vi.fn(),
    invalidateBenefitRowsCache: vi.fn(),
    persistPlanSelection: vi.fn(),
    mutateSwr: vi.fn(),
    useCommentSurface: vi.fn(),
    confirmProps: [] as any[],
    open: vi.fn(),
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    loading: mocks.toastLoading,
    warning: mocks.toastWarning,
    dismiss: mocks.toastDismiss,
  },
}));

vi.mock("swr", () => ({
  mutate: mocks.mutateSwr,
}));

vi.mock("@/hooks/usePageTitleContext", () => ({
  usePageTitleContext: () => ({
    setTitle: mocks.setTitle,
    setSubtitle: mocks.setSubtitle,
  }),
}));

vi.mock("@/lib/benefits-wizard-store", async () => {
  const React = await import("react");
  // A stable subscribe/getSnapshot pair, so the component's selector hooks
  // re-render when the page (or a step) writes to the store.
  const subscribe = (listener: (state: any, previous: any) => void) => {
    mocks.listeners.add(listener);
    return () => {
      mocks.listeners.delete(listener);
    };
  };
  const getSnapshot = () => mocks.getSnapshot();
  const useStore = (selector?: (value: any) => unknown) => {
    const snapshot = React.useSyncExternalStore(
      subscribe,
      getSnapshot,
      getSnapshot,
    );
    return selector ? selector(snapshot) : snapshot;
  };
  return {
    useBenefitsWizardStore: Object.assign(useStore, {
      getState: () => mocks.state,
      persist: { rehydrate: () => mocks.rehydrate() },
      subscribe,
    }),
  };
});

vi.mock("@/lib/save-benefit", () => ({
  saveBenefit: mocks.saveBenefit,
}));

vi.mock("@/lib/benefit-draft", async (importOriginal) => {
  // The page's real draft helpers (which benefit the open draft belongs to, and what a
  // clean benefit starts from) run as shipped; only the network/delete calls are stubbed.
  const actual = await importOriginal<typeof import("@/lib/benefit-draft")>();
  return {
    ...actual,
    purgeDraftBenefit: mocks.purgeDraftBenefit,
    forgetDraftBenefit: mocks.forgetDraftBenefit,
  };
});

vi.mock("@/lib/fetch-client", () => ({
  invalidateClientCache: mocks.invalidateClientCache,
  invalidateBenefitRowsCache: mocks.invalidateBenefitRowsCache,
}));

vi.mock("@/lib/plan-selector-storage", () => ({
  persistPlanSelection: mocks.persistPlanSelection,
}));

vi.mock("@/lib/marketing/hub-url", () => ({
  getBenefitsHubOpenPortalUrl: (slug: string) => `https://hub.test/${slug}`,
  getBenefitPortalSegment: (category: string, customName?: string | null) => {
    if (category === "Retirement") return "retirement";
    if (category === "Group Health") return "health-insurance";
    if (category === "Group Life") return "life-insurance";
    if (category === "Company / Plan Sponsor") {
      return customName
        ? customName.toLowerCase().replace(/\s+/g, "-")
        : "wellness-programs";
    }
    return "";
  },
}));

vi.mock("@/lib/comments/portal-surface", () => ({
  withCommentsRail: (url: string) => `${url}?edit=true`,
}));

vi.mock("@/components/comments/comment-mode-provider", () => ({
  useCommentSurface: mocks.useCommentSurface,
}));

vi.mock("@/components/comments/comment-anchor", () => ({
  CommentAnchor: ({ sectionKey, label, children }: any) => (
    <div data-testid={`anchor-${sectionKey}`} data-label={label}>
      {children}
    </div>
  ),
}));

vi.mock("@/components/comments/commentable-field", () => ({
  CommentableField: ({ children }: any) => <>{children}</>,
}));

vi.mock("@/components/wizard/benefits-steps", () => ({
  BenefitsStep1: ({ mode, onReady }: any) => {
    React.useEffect(() => {
      onReady?.();
    }, []);
    return <div data-testid="step1" data-mode={mode} />;
  },
  BenefitsStep3: ({ source }: any) => (
    <div data-testid="step3-contacts" data-source={source} />
  ),
  BenefitsStep4: () => <div data-testid="step4" />,
  BenefitsStep5: () => <div data-testid="step5" />,
}));

vi.mock("@/components/pages/benefits/edit-benefit-preview-section", () => ({
  EditBenefitPreviewSection: () => <div data-testid="preview-section" />,
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  ConfirmDialog: (props: any) => {
    mocks.confirmProps.push(props);
    if (!props.open) return null;
    return (
      <div role="dialog" aria-label={props.title}>
        <p>{props.description}</p>
        {props.children}
        <button
          type="button"
          disabled={props.confirmDisabled}
          onClick={() => void props.onConfirm()}
        >
          Confirm
        </button>
        <button type="button" onClick={() => props.onOpenChange(false)}>
          Cancel
        </button>
      </div>
    );
  },
}));

function renderPage(planId = "plan-1", category = "Retirement") {
  return render(<BenefitEditPage planId={planId} category={category} />);
}

async function renderReady(planId = "plan-1", category = "Retirement") {
  const view = renderPage(planId, category);
  await screen.findByRole("tab", { name: "Branding" });
  return view;
}

function headerPortal() {
  return document.getElementById("header-tabs-portal") as HTMLElement;
}

beforeEach(() => {
  mocks.resetState();
  mocks.rehydrate.mockReset().mockResolvedValue(undefined);
  mocks.setTitle.mockReset();
  mocks.setSubtitle.mockReset();
  mocks.push.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.toastLoading.mockReset();
  mocks.toastWarning.mockReset();
  mocks.toastDismiss.mockReset();
  mocks.saveBenefit.mockReset().mockResolvedValue({ success: true });
  mocks.purgeDraftBenefit.mockReset().mockResolvedValue(undefined);
  mocks.forgetDraftBenefit.mockReset();
  mocks.invalidateClientCache.mockReset();
  mocks.invalidateBenefitRowsCache.mockReset();
  mocks.persistPlanSelection.mockReset();
  mocks.mutateSwr.mockReset();
  mocks.useCommentSurface.mockReset();
  mocks.confirmProps.length = 0;
  mocks.open.mockReset();
  window.open = mocks.open as unknown as typeof window.open;

  const portal = document.createElement("div");
  portal.id = "header-tabs-portal";
  document.body.appendChild(portal);
  window.history.replaceState({}, "", "/edit-benefit/plan-1/Retirement");
});

afterEach(() => {
  headerPortal()?.remove();
  vi.useRealTimers();
});

describe("BenefitEditPage hydration and chrome", () => {
  it("rehydrates and points Step 1 at the route's plan and category", async () => {
    await renderReady();

    expect(mocks.rehydrate).toHaveBeenCalledTimes(1);
    expect(mocks.state.saveStepData).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        planId: "plan-1",
        benefitCategory: "Retirement",
      }),
    );
    expect(mocks.persistPlanSelection).toHaveBeenCalledWith(
      "benefits",
      "plan-1",
    );
  });

  it("preserves an existing draft title", async () => {
    mocks.state.stepData.step1.benefitTitle = "My custom headline";
    await renderReady();

    expect(mocks.state.saveStepData).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ benefitTitle: "My custom headline" }),
    );
  });

  it("stays quiet on arrival until the category's pre-fill has landed", async () => {
    // A draft whose category has not been pre-filled yet — the page has just opened, so
    // the Glance Card is still blank. That hold is transient, and resolving it is not a
    // save: neither toast may appear before the advisor changes something.
    mocks.state.stepData.step1.benefitFieldsLoadedCategories = [];

    await renderReady();

    expect(mocks.toastWarning).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();

    // Step 1's pre-fill arrives with the row's Glance Card and marks the category loaded.
    act(() => {
      mocks.writeStep(1, {
        ...mocks.state.stepData.step1,
        landingCardImage: { url: "https://cdn.test/landing.png" },
        landingCardBody: "A short landing card body.",
        benefitFieldsLoadedCategories: ["Retirement"],
      });
    });

    expect(mocks.toastWarning).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.saveBenefit).not.toHaveBeenCalled();
  });

  it("shows the Glance Card hold once the category has loaded and it is still missing", async () => {
    mocks.state.stepData.step1.benefitFieldsLoadedCategories = [];
    mocks.state.stepData.step1.landingCardBody = "";

    await renderReady();

    // Still loading: the blank body is the draft not having arrived yet.
    expect(mocks.toastWarning).not.toHaveBeenCalled();

    // The pre-fill lands and the Glance Card is genuinely missing, so the hold shows.
    act(() => {
      mocks.writeStep(1, {
        ...mocks.state.stepData.step1,
        benefitFieldsLoadedCategories: ["Retirement"],
      });
    });

    await waitFor(() =>
      expect(mocks.toastWarning).toHaveBeenCalledWith(
        "Add your Glance Card image and body text to save",
        expect.objectContaining({ duration: Infinity }),
      ),
    );
  });

  it("does not carry another benefit's Intro Headline into this category", async () => {
    // The advisor has just been editing the Custom benefit; the store still holds its
    // draft (the wizard store survives client-side navigation).
    mocks.state.stepData.step1.benefitCategory = "Company / Plan Sponsor";
    mocks.state.stepData.step1.benefitTitle = "Mindfulness";
    mocks.state.stepData.step1.shortDescription = "Custom benefit intro";
    mocks.state.stepData.step1.landingCardImage = {
      url: "https://cdn.test/custom-landing.png",
    };
    mocks.state.stepData.step1.landingCardBody = "Custom card body";
    mocks.state.stepData.step1.companyLogo = {
      url: "https://cdn.test/custom-logo.png",
    };
    mocks.state.stepData.step1.benefitFieldsLoadedCategories = [
      "Retirement",
      "Company / Plan Sponsor",
    ];

    await renderReady("plan-1", "Retirement");

    expect(mocks.state.saveStepData).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({
        planId: "plan-1",
        benefitCategory: "Retirement",
        // The route's own category label, so Step 1's pre-fill adopts this benefit's
        // saved title instead of keeping the Custom benefit's name.
        benefitTitle: "Retirement",
        // ...and none of the Custom benefit's copy or images come with it.
        shortDescription: "",
        landingCardImage: null,
        landingCardBody: "",
        companyLogo: null,
      }),
    );
    const seeded = mocks.state.saveStepData.mock.calls.at(-1)?.[1];
    // The category is re-marked as unloaded so Step 1 re-derives its own row.
    expect(seeded.benefitFieldsLoadedCategories).toEqual([
      "Company / Plan Sponsor",
    ]);
  });

  it("does not show a standard benefit's Intro Headline as the Custom benefit's name", async () => {
    await renderReady("plan-1", "Company / Plan Sponsor");

    expect(
      await screen.findByLabelText(/Custom Benefit Name/),
    ).toHaveValue("");
    expect(mocks.state.saveStepData).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({
        planId: "plan-1",
        benefitCategory: "Company / Plan Sponsor",
        benefitTitle: "",
      }),
    );
  });

  it("starts a draft for another plan from scratch", async () => {
    mocks.state.stepData.step1.planId = "plan-9";
    mocks.state.stepData.step1.benefitTitle = "Another plan's headline";

    await renderReady("plan-1", "Retirement");

    const seeded = mocks.state.saveStepData.mock.calls.at(-1)?.[1];
    expect(seeded).toEqual(
      expect.objectContaining({
        planId: "plan-1",
        benefitCategory: "Retirement",
        benefitTitle: "Retirement",
      }),
    );
    // The other plan's plan row and Benefit-row snapshot must not be resumed.
    expect(seeded.selectedPlan).toBeUndefined();
    expect(seeded.categoryBenefitByApi).toBeUndefined();
  });

  it("shows the loading frame until hydration finishes", async () => {
    let resolveHydration!: () => void;
    mocks.rehydrate.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveHydration = resolve;
      }),
    );
    renderPage();

    expect(screen.getByText("Loading benefit...")).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "Branding" }),
    ).not.toBeInTheDocument();

    await act(async () => {
      resolveHydration();
    });

    expect(
      await screen.findByRole("tab", { name: "Branding" }),
    ).toBeInTheDocument();
  });

  it("sets the page title and subtitle", async () => {
    await renderReady();

    expect(mocks.setTitle).toHaveBeenCalledWith("Edit Benefit");
    await waitFor(() =>
      expect(mocks.setSubtitle).toHaveBeenCalledWith("Acme Corp - Retirement"),
    );
  });

  it("clears the subtitle on unmount", async () => {
    const view = await renderReady();
    mocks.setSubtitle.mockClear();

    view.unmount();

    expect(mocks.setSubtitle).toHaveBeenCalledWith("");
  });

  it("does not save step data after unmounting before hydration", async () => {
    let resolveHydration!: () => void;
    mocks.rehydrate.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveHydration = resolve;
      }),
    );
    const view = renderPage();
    view.unmount();

    await act(async () => {
      resolveHydration();
    });

    expect(mocks.state.saveStepData).not.toHaveBeenCalled();
  });

  it("portals the tab bar into the header target", async () => {
    await renderReady();

    const tabs = await screen.findByRole("tablist");
    expect(headerPortal().contains(tabs)).toBe(true);
  });

  it("renders an Edit Plan button with the tabs that opens this plan's Edit Plan page", async () => {
    const user = userEvent.setup();
    await renderReady();

    // Sits in the tab strip (portalled into the header), right of the last tab
    // — the Edit Benefit counterpart of Edit Plan's "Benefits" menu.
    const tablist = await screen.findByRole("tablist");
    const button = within(tablist).getByRole("button", { name: /Edit Plan/ });
    await user.click(button);

    expect(mocks.push).toHaveBeenCalledWith("/edit-client/plan-1");
  });

  it("keeps the Edit Plan button in the tab strip on every tab, Preview included", async () => {
    const user = userEvent.setup();
    await renderReady();

    await user.click(screen.getByRole("tab", { name: "Preview" }));

    expect(
      within(headerPortal()).getByRole("button", { name: /Edit Plan/ }),
    ).toBeInTheDocument();
  });

  it("falls back to an inline tab bar without the header target", async () => {
    headerPortal().remove();
    await renderReady();

    expect(screen.getByRole("tablist")).toBeInTheDocument();
  });

  it("opens a tab named by ?tab=", async () => {
    window.history.replaceState(
      {},
      "",
      "/edit-benefit/plan-1/Retirement?tab=documents",
    );
    await renderReady();

    expect(screen.getByTestId("step4")).toBeInTheDocument();
  });

  it("ignores an unknown ?tab=", async () => {
    window.history.replaceState(
      {},
      "",
      "/edit-benefit/plan-1/Retirement?tab=not-a-tab",
    );
    await renderReady();

    expect(screen.getByTestId("step1")).toBeInTheDocument();
  });

  it("registers the comment surface", async () => {
    await renderReady();

    expect(mocks.useCommentSurface).toHaveBeenCalledWith({
      clientId: "plan-1",
      targetType: "benefit",
      category: "Retirement",
      persisted: true,
    });
  });
});

describe("BenefitEditPage tabs", () => {
  it("renders Branding Step 1 visibly", async () => {
    await renderReady();

    const step1 = screen.getByTestId("step1");
    expect(step1).toHaveAttribute("data-mode", "edit");
    expect(step1.closest("[aria-hidden='true']")).toBeNull();
  });

  it("keeps a hidden Step 1 on the other tabs", async () => {
    const user = userEvent.setup();
    await renderReady();

    await user.click(screen.getByRole("tab", { name: "Contacts" }));

    const step1 = screen.getByTestId("step1");
    expect(step1.closest("[aria-hidden='true']")).not.toBeNull();
    expect(screen.getByTestId("step3-contacts")).toHaveAttribute(
      "data-source",
      "edit_benefit",
    );
  });

  it("switches through Contacts, Documents, Disclosures and Preview", async () => {
    const user = userEvent.setup();
    await renderReady();

    // FAQs are no longer a tab: a hub answers questions with its Quick Answers
    // placements, and this page edits only the benefit's contacts.
    expect(
      screen.queryByRole("tab", { name: "FAQs" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Documents" }));
    expect(screen.getByTestId("step4")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Disclosures" }));
    expect(screen.getByTestId("step5")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Preview" }));
    expect(screen.getByTestId("preview-section")).toBeInTheDocument();
  });
});

describe("BenefitEditPage Custom name", () => {
  it("shows the name field only for the Custom hub", async () => {
    await renderReady("plan-1", "Company / Plan Sponsor");

    expect(
      await screen.findByLabelText(/Custom Benefit Name/),
    ).toBeInTheDocument();
  });

  it("hides the name field for a standard category", async () => {
    await renderReady();

    expect(
      screen.queryByLabelText(/Custom Benefit Name/),
    ).not.toBeInTheDocument();
  });

  it("prefills the name from the draft", async () => {
    mocks.state.stepData.step1.benefitCategory = "Company / Plan Sponsor";
    mocks.state.stepData.step1.benefitTitle = "Mindfulness";
    await renderReady("plan-1", "Company / Plan Sponsor");

    expect(await screen.findByLabelText(/Custom Benefit Name/)).toHaveValue(
      "Mindfulness",
    );
  });

  it("falls back to the persisted row's title", async () => {
    mocks.state.stepData.step1.benefitTitle = "Company / Plan Sponsor";
    mocks.state.stepData.step1.categoryBenefitByApi = {
      "company / plan sponsor": { title: "Yoga" },
    };
    await renderReady("plan-1", "Company / Plan Sponsor");

    expect(await screen.findByLabelText(/Custom Benefit Name/)).toHaveValue(
      "Yoga",
    );
  });

  it("treats the storage label as no name", async () => {
    mocks.state.stepData.step1.benefitTitle = "Company / Plan Sponsor";
    await renderReady("plan-1", "Company / Plan Sponsor");

    expect(await screen.findByLabelText(/Custom Benefit Name/)).toHaveValue("");
    expect(screen.getByText("0/35")).toBeInTheDocument();
  });

  it("writes every name edit to the store", async () => {
    const user = userEvent.setup();
    await renderReady("plan-1", "Company / Plan Sponsor");
    const input = await screen.findByLabelText(/Custom Benefit Name/);

    await user.clear(input);
    await user.type(input, "Yoga");

    expect(mocks.state.saveStepData).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({ benefitTitle: "Yoga" }),
    );
    expect(screen.getByText("4/35")).toBeInTheDocument();
  });

  it("caps the name at 35 characters", async () => {
    await renderReady("plan-1", "Company / Plan Sponsor");
    const input = await screen.findByLabelText(/Custom Benefit Name/);

    expect(input).toHaveAttribute("maxLength", "35");
  });
});

describe("BenefitEditPage autosave", () => {
  it("needs a plan id before it writes anything", async () => {
    const user = userEvent.setup();
    await renderReady("", "Company / Plan Sponsor");
    const input = await screen.findByLabelText(/Custom Benefit Name/);

    await user.type(input, "Yoga");
    // Let the debounce fire: there is nothing to write against, so nothing is.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });

    expect(mocks.saveBenefit).not.toHaveBeenCalled();
  });

  it("writes an edit by itself, with no Save button", async () => {
    const user = userEvent.setup();
    // The draft already belongs to the Custom benefit (its Glance Card is part of it).
    mocks.state.stepData.step1.benefitCategory = "Company / Plan Sponsor";
    await renderReady("plan-1", "Company / Plan Sponsor");
    const input = await screen.findByLabelText(/Custom Benefit Name/);

    await user.type(input, "Yoga");

    await waitFor(() => expect(mocks.saveBenefit).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        "All changes saved",
        expect.objectContaining({
          id: expect.any(String),
          duration: expect.any(Number),
        }),
      ),
    );
    expect(
      screen.queryByRole("button", { name: /Save changes/ }),
    ).not.toBeInTheDocument();
  });

  it("does not autosave the pre-fill that lands after the page opens", async () => {
    await renderReady();

    // Step 1's load-time pre-fill fills the draft from the plan/Benefit row: the
    // logo, the plan snapshot and the loaded-category markers. None of it is the
    // advisor's work, so opening the page must not start a save.
    act(() => {
      mocks.writeStep(1, {
        ...mocks.state.stepData.step1,
        companyLogo: { url: "https://cdn.test/logo.png" },
        selectedPlan: { id: "plan-1", companyName: "Acme Corp" },
        benefitFieldsLoadedCategories: ["Retirement"],
      });
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });

    expect(mocks.saveBenefit).not.toHaveBeenCalled();
  });

  it("absorbs the seeding write of a tab that just opened, then saves an edit made there", async () => {
    const user = userEvent.setup();
    await renderReady();

    // Switching tabs mounts a step, which re-seeds the draft from the server.
    await user.click(screen.getByRole("tab", { name: "Documents" }));
    act(() => {
      mocks.writeStep(4, { documents: [{ id: "doc-1", name: "Notice.pdf" }] });
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    expect(mocks.saveBenefit).not.toHaveBeenCalled();

    // A change the advisor makes on that tab is still written.
    await user.click(screen.getByTestId("step4"));
    act(() => {
      mocks.writeStep(4, {
        documents: [{ id: "doc-1", name: "Notice (v2).pdf" }],
      });
    });

    await waitFor(() => expect(mocks.saveBenefit).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
  });

  it("keeps an explicit Save only while the Glance Card is missing", async () => {
    mocks.state.stepData.step1.landingCardBody = "";
    await renderReady();

    await waitFor(() =>
      expect(mocks.toastWarning).toHaveBeenCalledWith(
        "Add your Glance Card image and body text to save",
        expect.objectContaining({ duration: Infinity }),
      ),
    );
    expect(
      screen.getByRole("button", { name: /Save changes/ }),
    ).toBeInTheDocument();
  });

  it("pauses the automatic save while the Portal Header Login URL is missing", async () => {
    mocks.state.stepData.step1.headerCta = { mode: "login" };
    await renderReady();

    await waitFor(() =>
      expect(mocks.toastWarning).toHaveBeenCalledWith(
        "Add the Portal Header Login URL to save",
        expect.objectContaining({ duration: Infinity }),
      ),
    );
    expect(
      screen.getByRole("button", { name: /Save changes/ }),
    ).toBeInTheDocument();
  });

  it("puts an Open Preview button on the paused Portal Header Login URL warning", async () => {
    mocks.state.stepData.step1.headerCta = { mode: "login" };
    await renderReady();

    await waitFor(() =>
      expect(mocks.toastWarning).toHaveBeenCalledWith(
        "Add the Portal Header Login URL to save",
        expect.objectContaining({
          action: expect.objectContaining({ label: "Open Preview" }),
        }),
      ),
    );

    const openEditor = vi.fn();
    window.addEventListener("openBenefitsEditor", openEditor);

    // Pressing the toast's button lands on the Preview tab, where the panel is.
    const call = mocks.toastWarning.mock.calls.find(
      ([label]) => label === "Add the Portal Header Login URL to save",
    );
    act(() => call?.[1]?.action?.onClick());

    expect(screen.getByTestId("preview-section")).toBeInTheDocument();
    // ...and asks that panel to open at the field that is holding the save, on
    // the same event the preview's own edit pencils dispatch. Deferred a tick so
    // the Preview tab (which owns the listener) is mounted first.
    await waitFor(() =>
      expect(openEditor).toHaveBeenCalledWith(
        expect.objectContaining({
          detail: { sectionId: "headerCta", fieldId: "headerCtaLoginUrl" },
        }),
      ),
    );
    window.removeEventListener("openBenefitsEditor", openEditor);
  });

  it("drops the Open Preview button from the warning while the Preview tab is showing", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.headerCta = { mode: "login" };
    await renderReady();

    await waitFor(() =>
      expect(mocks.toastWarning).toHaveBeenCalledWith(
        "Add the Portal Header Login URL to save",
        expect.objectContaining({
          action: expect.objectContaining({ label: "Open Preview" }),
        }),
      ),
    );

    // Already on the Preview tab: the Editing Panel that owns the field is on
    // screen, so the warning is re-posted without its button.
    await user.click(screen.getByRole("tab", { name: "Preview" }));

    await waitFor(() => {
      const lastCall = mocks.toastWarning.mock.calls.at(-1);
      expect(lastCall?.[0]).toBe("Add the Portal Header Login URL to save");
      expect(lastCall?.[1]?.action).toBeUndefined();
    });
    // The warning itself stays.
    expect(mocks.toastWarning.mock.calls.at(-1)?.[0]).toBe(
      "Add the Portal Header Login URL to save",
    );

    // Back outside Preview: the button returns.
    await user.click(screen.getByRole("tab", { name: "Branding" }));
    await waitFor(() =>
      expect(mocks.toastWarning.mock.calls.at(-1)?.[1]?.action).toEqual(
        expect.objectContaining({ label: "Open Preview" }),
      ),
    );
  });

  it("drops the Open Preview button from the save errors while the Preview tab is showing", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.headerCta = { mode: "schedule" };
    await renderReady();

    await user.click(screen.getByRole("tab", { name: "Preview" }));
    await user.click(screen.getByRole("button", { name: /Save changes/ }));

    expect(mocks.saveBenefit).not.toHaveBeenCalled();
    const call = mocks.toastError.mock.calls.find(
      ([title]) => title === "Booking link is required",
    );
    expect(call).toBeDefined();
    expect(call?.[1]?.action).toBeUndefined();
    const labelCall = mocks.toastError.mock.calls.find(
      ([title]) => title === "Button label is required",
    );
    expect(labelCall).toBeDefined();
    expect(labelCall?.[1]?.action).toBeUndefined();
  });

  it("puts an Open Branding button on the paused Glance Card warning", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.landingCardBody = "";
    await renderReady();

    // Leave Branding so the button has somewhere to navigate back to.
    await user.click(screen.getByRole("tab", { name: "Contacts" }));
    expect(
      screen.getByTestId("step1").closest("[aria-hidden='true']"),
    ).not.toBeNull();

    const call = mocks.toastWarning.mock.calls.find(
      ([label]) => label === "Add your Glance Card image and body text to save",
    );
    expect(call?.[1]?.action?.label).toBe("Open Branding");
    act(() => call?.[1]?.action?.onClick());

    expect(screen.getByTestId("step1").closest("[aria-hidden='true']")).toBeNull();
  });

  it("explains the missing Portal Header Login URL instead of writing", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.headerCta = { mode: "login" };
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Save changes/ }));

    expect(mocks.saveBenefit).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Portal Header Login URL is required",
      expect.objectContaining({
        id: "benefit-field-headerCtaLoginUrl",
        description: expect.stringContaining("Section 1"),
        action: expect.objectContaining({ label: "Open Preview" }),
      }),
    );
  });

  it("pauses the automatic save while the Schedule a Call fields are missing", async () => {
    mocks.state.stepData.step1.headerCta = { mode: "schedule" };
    await renderReady();

    await waitFor(() =>
      expect(mocks.toastWarning).toHaveBeenCalledWith(
        "Add the Portal Header Booking Link and Button Label to save",
        expect.objectContaining({ duration: Infinity }),
      ),
    );
    expect(
      screen.getByRole("button", { name: /Save changes/ }),
    ).toBeInTheDocument();
  });

  it("puts an Open Preview button on the paused Schedule a Call warning", async () => {
    mocks.state.stepData.step1.headerCta = { mode: "schedule" };
    await renderReady();

    await waitFor(() =>
      expect(mocks.toastWarning).toHaveBeenCalledWith(
        "Add the Portal Header Booking Link and Button Label to save",
        expect.objectContaining({
          action: expect.objectContaining({ label: "Open Preview" }),
        }),
      ),
    );

    const openEditor = vi.fn();
    window.addEventListener("openBenefitsEditor", openEditor);

    const call = mocks.toastWarning.mock.calls.find(
      ([label]) =>
        label === "Add the Portal Header Booking Link and Button Label to save",
    );
    act(() => call?.[1]?.action?.onClick());

    expect(screen.getByTestId("preview-section")).toBeInTheDocument();
    // The panel is asked for the FIRST field the booking button is missing.
    await waitFor(() =>
      expect(openEditor).toHaveBeenCalledWith(
        expect.objectContaining({
          detail: {
            sectionId: "headerCta",
            fieldId: "headerCtaScheduleUrl",
          },
        }),
      ),
    );
    window.removeEventListener("openBenefitsEditor", openEditor);
  });

  it("asks for the one Schedule a Call field that is still empty", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.headerCta = {
      mode: "schedule",
      url: "https://cal.com/team",
    };
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Save changes/ }));

    expect(mocks.saveBenefit).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Button label is required",
      expect.objectContaining({
        description: expect.stringContaining("Section 1"),
        action: expect.objectContaining({ label: "Open Preview" }),
      }),
    );
  });

  it("explains the missing Schedule a Call fields — one toast each — instead of writing", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.headerCta = { mode: "schedule" };
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Save changes/ }));

    expect(mocks.saveBenefit).not.toHaveBeenCalled();
    // Two empty fields, two separate toasts — not one sentence naming both.
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Booking link is required",
      expect.objectContaining({
        id: "benefit-field-headerCtaScheduleUrl",
        description: expect.stringContaining("Section 1"),
        action: expect.objectContaining({ label: "Open Preview" }),
      }),
    );
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Button label is required",
      expect.objectContaining({
        id: "benefit-field-headerCtaScheduleLabel",
        description: expect.stringContaining("Section 1"),
        action: expect.objectContaining({ label: "Open Preview" }),
      }),
    );
  });

  it("explains what it still needs instead of writing", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.landingCardImage = undefined;
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Save changes/ }));

    expect(mocks.saveBenefit).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Your Benefits at a Glance Card image is required",
      expect.objectContaining({
        id: "benefit-field-landingCardImage",
        description: expect.stringContaining("image"),
        action: expect.objectContaining({ label: "Open Branding" }),
      }),
    );
    // The body text is still there, so it is not reported.
    expect(mocks.toastError).not.toHaveBeenCalledWith(
      "Your Benefits at a Glance Card body text is required",
      expect.anything(),
    );
  });

  it("reports the Glance Card image and body text as two separate toasts", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.landingCardImage = undefined;
    mocks.state.stepData.step1.landingCardBody = "";
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Save changes/ }));

    expect(mocks.saveBenefit).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Your Benefits at a Glance Card image is required",
      expect.objectContaining({ id: "benefit-field-landingCardImage" }),
    );
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Your Benefits at a Glance Card body text is required",
      expect.objectContaining({ id: "benefit-field-landingCardBody" }),
    );
  });

  it("reports a failed automatic write as a toast", async () => {
    const user = userEvent.setup();
    mocks.saveBenefit.mockResolvedValue({ success: false, error: "nope" });
    mocks.state.stepData.step1.benefitCategory = "Company / Plan Sponsor";
    await renderReady("plan-1", "Company / Plan Sponsor");
    const input = await screen.findByLabelText(/Custom Benefit Name/);

    await user.type(input, "Yoga");

    await waitFor(
      () =>
        expect(mocks.toastError).toHaveBeenCalledWith(
          "Your benefit wasn’t saved",
          expect.objectContaining({
            duration: Infinity,
            description: expect.stringContaining("Your edits are still here"),
          }),
        ),
      { timeout: 3000 },
    );
  });

  it("reports a thrown automatic write as a toast too", async () => {
    const user = userEvent.setup();
    mocks.saveBenefit.mockRejectedValue(new Error("network"));
    mocks.state.stepData.step1.benefitCategory = "Company / Plan Sponsor";
    await renderReady("plan-1", "Company / Plan Sponsor");
    const input = await screen.findByLabelText(/Custom Benefit Name/);

    await user.type(input, "Yoga");

    await waitFor(
      () =>
        expect(mocks.toastError).toHaveBeenCalledWith(
          "Couldn’t reach the server",
          expect.objectContaining({
            duration: Infinity,
            description: expect.stringContaining("Check your internet connection"),
          }),
        ),
      { timeout: 3000 },
    );
  });

  it("disables the way out while a write is in flight", async () => {
    const user = userEvent.setup();
    let resolveSave!: (value: { success: boolean }) => void;
    mocks.saveBenefit.mockReturnValue(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );
    mocks.state.stepData.step1.benefitCategory = "Company / Plan Sponsor";
    await renderReady("plan-1", "Company / Plan Sponsor");
    const input = await screen.findByLabelText(/Custom Benefit Name/);

    await user.type(input, "Yoga");

    await waitFor(
      () =>
        expect(mocks.toastLoading).toHaveBeenCalledWith(
          "Saving…",
          expect.objectContaining({ duration: Infinity }),
        ),
      { timeout: 3000 },
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();

    resolveSave({ success: true });
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        "All changes saved",
        expect.objectContaining({
          id: expect.any(String),
          duration: expect.any(Number),
        }),
      ),
    );
  });

  it("re-asserts the Custom name and patches the Browse Benefits cache", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.benefitCategory = "Company / Plan Sponsor";
    mocks.state.stepData.step1.benefitTitle = "Company / Plan Sponsor";
    mocks.state.stepData.step1.categoryBenefitByApi = {
      "company / plan sponsor": { title: "Yoga" },
    };
    await renderReady("plan-1", "Company / Plan Sponsor");

    const input = await screen.findByLabelText(/Custom Benefit Name/);
    await user.clear(input);
    await user.type(input, "Mindfulness");

    await waitFor(() => expect(mocks.saveBenefit).toHaveBeenCalled(), {
      timeout: 3000,
    });
    expect(mocks.state.saveStepData).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ benefitTitle: "Mindfulness" }),
    );
    expect(mocks.mutateSwr).toHaveBeenCalledWith(
      "/api/benefits",
      expect.any(Function),
      { revalidate: false },
    );

    const updater = mocks.mutateSwr.mock.calls[0][1];
    const next = updater({
      benefits: [
        {
          planId: "plan-1",
          category: "Company / Plan Sponsor",
          title: "Old",
        },
        {
          planId: "plan-1",
          category: "Retirement",
          title: "Keep",
        },
        {
          planId: "plan-2",
          category: "Company / Plan Sponsor",
          title: "Other plan",
        },
      ],
    });
    expect(next.benefits[0].title).toBe("Mindfulness");
    expect(next.benefits[1].title).toBe("Keep");
    expect(next.benefits[2].title).toBe("Other plan");
  });

  it("does not write an empty Custom name over the saved one", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.benefitCategory = "Company / Plan Sponsor";
    mocks.state.stepData.step1.benefitTitle = "Company / Plan Sponsor";
    await renderReady("plan-1", "Company / Plan Sponsor");
    const input = await screen.findByLabelText(/Custom Benefit Name/);

    // A real name first, so clearing it is an actual edit.
    await user.type(input, "Yoga");
    await waitFor(() => expect(mocks.saveBenefit).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });

    // Clearing the field writes the empty draft through the input's own handler;
    // the WRITE must not re-assert it as the saved name.
    await user.clear(input);
    mocks.state.saveStepData.mockClear();

    await waitFor(() => expect(mocks.saveBenefit).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });

    expect(mocks.state.saveStepData).not.toHaveBeenCalledWith(
      1,
      expect.objectContaining({ benefitTitle: "" }),
    );
  });
});

describe("BenefitEditPage delete", () => {
  it("is disabled until hydration", async () => {
    mocks.rehydrate.mockReturnValue(new Promise(() => {}));
    renderPage();

    expect(
      screen.getByRole("button", { name: /Delete Benefit/ }),
    ).toBeDisabled();
  });

  it("opens the type-to-confirm dialog", async () => {
    const user = userEvent.setup();
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Delete Benefit/ }));

    const dialog = screen.getByRole("dialog", {
      name: "Delete the Retirement benefit?",
    });
    expect(dialog).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Confirm" }),
    ).toBeDisabled();
  });

  it("unlocks after the phrase is typed and deletes", async () => {
    const user = userEvent.setup();
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Delete Benefit/ }));
    await user.type(
      screen.getByPlaceholderText("delete benefit"),
      "delete benefit",
    );
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() =>
      expect(mocks.purgeDraftBenefit).toHaveBeenCalledWith(
        "plan-1",
        "Retirement",
      ),
    );
    expect(mocks.forgetDraftBenefit).toHaveBeenCalledWith(
      "plan-1",
      "Retirement",
    );
    expect(mocks.invalidateClientCache).toHaveBeenCalledWith("plan-1");
    expect(mocks.invalidateBenefitRowsCache).toHaveBeenCalledWith("plan-1");
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Retirement benefit deleted",
    );
    expect(mocks.push).toHaveBeenCalledWith("/benefits");
  });

  it("reports a failed delete and keeps the editor", async () => {
    const user = userEvent.setup();
    mocks.purgeDraftBenefit.mockRejectedValue(new Error("delete failed"));
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Delete Benefit/ }));
    await user.type(
      screen.getByPlaceholderText("delete benefit"),
      "delete benefit",
    );
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Couldn’t delete the benefit",
        expect.objectContaining({
          description: expect.stringContaining("Nothing was deleted yet"),
        }),
      ),
    );
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("clears the typed phrase when the dialog closes", async () => {
    const user = userEvent.setup();
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Delete Benefit/ }));
    await user.type(
      screen.getByPlaceholderText("delete benefit"),
      "delete benefit",
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    await user.click(screen.getByRole("button", { name: /Delete Benefit/ }));

    expect(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Confirm",
      }),
    ).toBeDisabled();
  });

  it("names the Custom benefit with the advisor's name", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.benefitCategory = "Company / Plan Sponsor";
    mocks.state.stepData.step1.benefitTitle = "Mindfulness";
    await renderReady("plan-1", "Company / Plan Sponsor");

    await user.click(screen.getByRole("button", { name: /Delete Benefit/ }));

    expect(
      screen.getByRole("dialog", {
        name: "Delete the Mindfulness benefit?",
      }),
    ).toBeInTheDocument();
  });

  it("returns early when there is no plan id", async () => {
    const user = userEvent.setup();
    await renderReady("", "Retirement");

    await user.click(screen.getByRole("button", { name: /Delete Benefit/ }));
    await user.type(
      screen.getByPlaceholderText("delete benefit"),
      "delete benefit",
    );
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    expect(mocks.purgeDraftBenefit).not.toHaveBeenCalled();
  });
});

describe("BenefitEditPage portal link", () => {
  it("opens the category's portal page with the Comments rail", async () => {
    const user = userEvent.setup();
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Open Portal/ }));

    expect(mocks.open).toHaveBeenCalledWith(
      "https://hub.test/acme/retirement?edit=true",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("uses the Custom name's slug", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.benefitCategory = "Company / Plan Sponsor";
    mocks.state.stepData.step1.benefitTitle = "Mindfulness and Me";
    await renderReady("plan-1", "Company / Plan Sponsor");

    await user.click(screen.getByRole("button", { name: /Open Portal/ }));

    expect(mocks.open).toHaveBeenCalledWith(
      "https://hub.test/acme/mindfulness-and-me?edit=true",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("uses the legacy segment for an unnamed Custom hub", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.benefitTitle = "Company / Plan Sponsor";
    await renderReady("plan-1", "Company / Plan Sponsor");

    await user.click(screen.getByRole("button", { name: /Open Portal/ }));

    expect(mocks.open).toHaveBeenCalledWith(
      "https://hub.test/acme/wellness-programs?edit=true",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("falls back to the plan id when the plan has no slug", async () => {
    const user = userEvent.setup();
    mocks.state.stepData.step1.selectedPlan = { companyName: "Acme Corp" };
    await renderReady();

    await user.click(screen.getByRole("button", { name: /Open Portal/ }));

    expect(mocks.open).toHaveBeenCalledWith(
      "https://hub.test/plan-1/retirement?edit=true",
      "_blank",
      "noopener,noreferrer",
    );
  });
});

describe("BenefitEditPage preview layout", () => {
  it("aligns the tab strip to the editor when the panel opens", async () => {
    await renderReady();
    const tabs = screen.getByRole("tablist");

    act(() => {
      window.dispatchEvent(
        new CustomEvent("step5EditorStateChange", {
          detail: { isOpen: true },
        }),
      );
    });

    expect(tabs.className).toContain("justify-start");
  });

  it("restores the centered strip when the panel closes", async () => {
    await renderReady();
    const tabs = screen.getByRole("tablist");

    act(() => {
      window.dispatchEvent(
        new CustomEvent("step5EditorStateChange", {
          detail: { isOpen: true },
        }),
      );
    });
    act(() => {
      window.dispatchEvent(
        new CustomEvent("step5EditorStateChange", {
          detail: { isOpen: false },
        }),
      );
    });

    expect(tabs.className).not.toContain("justify-start");
  });
});
