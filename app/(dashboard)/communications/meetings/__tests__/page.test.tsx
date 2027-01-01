import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PORTAL_MEETINGS_CHANGED } from "@/lib/portal-data-events";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  setTitle: vi.fn(),
  setSubtitle: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  toastWarning: vi.fn(),
  fetch: vi.fn(),
  refreshMeetings: vi.fn(),
  fetchCustomMeetings: vi.fn(),
  deleteCustomMeeting: vi.fn(),
  getLastPlanId: vi.fn(),
  getRecentPlanIds: vi.fn(),
  persistPlanSelection: vi.fn(),
  resolveStickyPlanId: vi.fn(),
  guard: null as any,
  clientsData: undefined as any,
  clientsLoading: false,
  /** The selected plan's Benefit rows (`GET /api/clients/<id>/benefits`). */
  planBenefitsData: { benefits: [] } as any,
  meetingsData: undefined as any,
  meetingsLoading: false,
  searchParams: new URLSearchParams(),
  swrKeys: [] as string[],
  calendarProps: null as any,
  drawerProps: null as any,
  webinarsProps: null as any,
  marketingModalProps: null as any,
  marketingFlyersData: undefined as any,
  refreshMarketingFlyers: vi.fn(),
  customMeetings: [
    {
      value: "Open Enrollment",
      label: "Open Enrollment",
      description: "Learn about upcoming plan options.",
    },
    {
      value: "Understanding Your Benefits",
      label: "Understanding Your Benefits",
      description: "Get a clear overview of your benefits.",
    },
    {
      value: "Custom",
      label: "Custom",
      description: "Enter your meeting description here.",
    },
  ] as any[],
  savedMeetings: [] as any[],
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: mocks.push, back: vi.fn() }),
  useSearchParams: () => mocks.searchParams,
}));

vi.mock("swr", () => ({
  default: (key: string | null) => {
    if (key) mocks.swrKeys.push(key);
    if (key === "/api/clients") {
      return {
        data: mocks.clientsData,
        isLoading: mocks.clientsLoading,
        mutate: vi.fn(),
      };
    }
    if (key && key.startsWith("/api/meetings")) {
      return {
        data: mocks.meetingsData,
        isLoading: mocks.meetingsLoading,
        mutate: mocks.refreshMeetings,
      };
    }
    if (key && /^\/api\/clients\/[^/]+\/benefits$/.test(key)) {
      return {
        data: mocks.planBenefitsData,
        isLoading: false,
        mutate: vi.fn(),
      };
    }
    if (key && key.startsWith("/api/marketing/assets")) {
      return {
        data: mocks.marketingFlyersData,
        isLoading: false,
        mutate: mocks.refreshMarketingFlyers,
      };
    }
    return { data: undefined, isLoading: false, mutate: vi.fn() };
  },
}));

vi.mock("@/hooks/usePageTitleContext", () => ({
  usePageTitleContext: () => ({
    setTitle: mocks.setTitle,
    setSubtitle: mocks.setSubtitle,
  }),
}));

vi.mock("@/hooks/use-navigate-away-guard", () => ({
  useNavigateAwayGuard: (options: any) => {
    mocks.guard = options;
    return {
      dialogOpen: false,
      isSaving: false,
      isDiscarding: false,
      dialogOnOpenChange: vi.fn(),
      suppressStayOnNextClose: vi.fn(),
    };
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    info: mocks.toastInfo,
    warning: mocks.toastWarning,
  },
}));

vi.mock("@/components/plan-selector/plan-search-bar", () => ({
  PlanSearchBar: ({ plans, value, onChange, title, disabled }: any) => (
    <div
      data-testid="plan-search-bar"
      data-value={value}
      data-disabled={String(!!disabled)}
    >
      <span>{title}</span>
      {plans.map((plan: any) => (
        <button
          key={plan.id}
          type="button"
          disabled={disabled}
          onClick={() => onChange(plan.id)}
        >
          select-{plan.companyName}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("@/components/plan-selector/sticky-plan-combobox", () => ({
  StickyPlanCombobox: () => null,
}));

vi.mock("@/components/ui/plan-change-loading-dialog", () => ({
  PlanChangeLoadingDialog: ({ open }: any) =>
    open ? <div data-testid="plan-loading" /> : null,
}));

vi.mock("@/components/ui/navigate-away-warning-dialog", () => ({
  NavigateAwayWarningDialog: ({ open }: any) =>
    open ? <div data-testid="leave-warning" /> : null,
}));

vi.mock("@/components/ui/scaled-preview-frame", () => ({
  ScaledPreviewFrame: ({ children }: any) => (
    <div data-testid="preview-frame">{children}</div>
  ),
}));

vi.mock("@/components/pages/client-portal/sections/videos-card-section", () => ({
  VideosCardSection: (props: any) => {
    mocks.webinarsProps = props;
    return (
      <div
        data-testid="webinars"
        data-client-id={props.clientId ?? ""}
        data-brand-color={props.brandColor}
        data-secondary-color={props.secondaryColor}
      />
    );
  },
}));

vi.mock("@/components/pages/marketing/marketing-asset-modal", () => ({
  default: (props: any) => {
    mocks.marketingModalProps = props;
    return props.open ? (
      <div
        data-testid="marketing-asset-modal"
        data-asset-type={props.assetType}
        data-plan-id={props.planId}
        data-plan-name={props.planName}
        data-initial-meeting-id={props.initialMeeting?.id ?? ""}
        data-editing-asset-id={props.editingAsset?.id ?? ""}
        data-preview-only={props.previewOnly ? "true" : "false"}
      />
    ) : null;
  },
}));

vi.mock("@/components/meetings/meetings-calendar-view", () => ({
  MeetingsCalendarView: (props: any) => {
    mocks.calendarProps = props;
    return (
      <div data-testid="calendar-view" data-count={props.meetings.length}>
        <button type="button" onClick={() => props.onSelectDay?.("2027-05-10")}>
          calendar-select-day
        </button>
        <button type="button" onClick={() => props.onQuickAdd?.("2027-05-10")}>
          calendar-quick-add
        </button>
      </div>
    );
  },
}));

vi.mock("@/components/meetings/meeting-day-drawer", () => ({
  MeetingDayDrawer: (props: any) => {
    mocks.drawerProps = props;
    if (!props.open) return null;
    const first = props.meetings[0];
    return (
      <div data-testid="day-drawer" data-date={props.dateKey ?? ""}>
        <span>drawer meetings: {props.meetings.length}</span>
        <button type="button" onClick={() => props.onAdd?.()}>
          drawer-add
        </button>
        {first && (
          <>
            <button type="button" onClick={() => props.onEdit?.(first)}>
              drawer-edit
            </button>
            <button type="button" onClick={() => props.onDuplicate?.(first)}>
              drawer-duplicate
            </button>
            <button type="button" onClick={() => props.onDelete?.(first)}>
              drawer-delete
            </button>
          </>
        )}
      </div>
    );
  },
}));

vi.mock("@/components/ui/address-search", () => ({
  AddressSearch: ({ value, onChange, onLocationSelect }: any) => (
    <div>
      <input
        aria-label="address"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        type="button"
        onClick={() =>
          onLocationSelect?.({
            address: "123 Main St",
            city: "Austin",
            state: "TX",
            zip: "78701",
          })
        }
      >
        select-address
      </button>
    </div>
  ),
}));

vi.mock("@/components/ui/calendar", () => ({
  Calendar: ({ onSelect }: any) => (
    <button type="button" onClick={() => onSelect?.(new Date(2027, 4, 10))}>
      pick-calendar-date
    </button>
  ),
}));

vi.mock("@/components/ui/popover", async () => {
  const ReactModule = await import("react");
  const PopoverContext = ReactModule.createContext<{
    open: boolean;
    setOpen: (open: boolean) => void;
  }>({ open: false, setOpen: () => {} });

  return {
    Popover: ({ open = false, onOpenChange, children }: any) => (
      <PopoverContext.Provider
        value={{ open: !!open, setOpen: onOpenChange ?? (() => {}) }}
      >
        {children}
      </PopoverContext.Provider>
    ),
    PopoverTrigger: ({ children }: any) => {
      const { open, setOpen } = ReactModule.useContext(PopoverContext);
      return <span onClick={() => setOpen(!open)}>{children}</span>;
    },
    PopoverContent: ({ children }: any) => {
      const { open } = ReactModule.useContext(PopoverContext);
      return open ? <div>{children}</div> : null;
    },
  };
});

// The card actions are plain buttons now, so there is no dropdown to stand in for.

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
  // className is forwarded so tests can see where the actions are pinned.
  DialogFooter: ({ children, className }: any) => (
    <div className={className}>{children}</div>
  ),
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  ConfirmDialog: (props: any) =>
    props.open ? (
      <div data-testid="confirm-dialog">
        <h2>{props.title}</h2>
        <p>{props.description}</p>
        <button type="button" onClick={() => props.onConfirm()}>
          {props.confirmText}
        </button>
        <button type="button" onClick={() => props.onOpenChange(false)}>
          {props.cancelText}
        </button>
      </div>
    ) : null,
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: any) => (
    <select
      value={value ?? ""}
      onChange={(event) => onValueChange?.(event.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => (
    <option value={value}>{children}</option>
  ),
  SelectValue: () => null,
}));

vi.mock("@/lib/meetings", () => ({
  MEETING_TYPES: [
    {
      value: "Open Enrollment",
      label: "Open Enrollment",
      description: "Learn about upcoming plan options.",
    },
    {
      value: "Understanding Your Benefits",
      label: "Understanding Your Benefits",
      description: "Get a clear overview of your benefits.",
    },
    {
      value: "Custom",
      label: "Custom",
      description: "Enter your meeting description here.",
    },
  ],
  useMeetingStore: (selector: any) =>
    selector({
      customMeetings: mocks.customMeetings,
      fetchCustomMeetings: mocks.fetchCustomMeetings,
      deleteCustomMeeting: mocks.deleteCustomMeeting,
    }),
  useSaveMeetingDebugStore: (selector: any) =>
    selector({
      savedMeetings: mocks.savedMeetings,
      saveCustomMeeting: vi.fn(),
      rebaseCustomMeeting: vi.fn(),
      deleteMeeting: vi.fn(),
    }),
}));

vi.mock("@/lib/plan-selector-storage", () => ({
  getLastPlanId: mocks.getLastPlanId,
  getRecentPlanIds: mocks.getRecentPlanIds,
  persistPlanSelection: mocks.persistPlanSelection,
  resolveStickyPlanId: mocks.resolveStickyPlanId,
}));

import MeetingsPage from "../page";

// The post-save duplicate journeys exercise the full create dialog, the
// post-save dialog, and a second send; they need more than the 5s default when
// the whole suite is running in parallel.
vi.setConfig({ testTimeout: 15_000 });

const CLIENTS = [
  {
    id: "plan-1",
    companyName: "Acme Corp",
    status: "Active",
    brandColor: "#123456",
    secondaryColor: "#654321",
  },
  { id: "plan-2", companyName: "Beta LLC", status: "Active" },
  { id: "archived-1", companyName: "Old Co", status: "Archived" },
];

const MEETINGS = [
  {
    id: "m-1",
    meeting: "Open Enrollment Session",
    meetingType: "Open Enrollment",
    client: "Acme Corp",
    clientId: "plan-1",
    date: "2027-05-10",
    time: "09:30",
    timezone: "America/New_York",
    duration: "1 hour",
    format: "Virtual",
    platform: "Zoom",
    attendees: 12,
    status: "Upcoming",
    meetingLink: "zoom.us/j/1",
    description: "Session description",
    language: "Spanish",
    benefitsCategory: "Retirement",
  },
  {
    id: "m-2",
    meeting: "Benefits Overview",
    meetingType: "Understanding Your Benefits",
    client: "Acme Corp",
    clientId: "plan-1",
    date: "2027-06-15",
    time: "14:00",
    timezone: "America/Chicago",
    duration: "2 hours",
    format: "In-Person",
    attendees: 3,
    maxAttendees: 20,
    status: "Scheduled",
    address: "1 Main St",
    city: "Austin",
    state: "TX",
    language: "English",
  },
  {
    id: "m-3",
    meeting: "Draft Session",
    meetingType: "Custom Type",
    client: "Beta LLC",
    clientId: "plan-2",
    date: "2027-07-01",
    time: "11:00",
    duration: "30 minutes",
    format: "Virtual",
    platform: "Teams",
    attendees: 0,
    status: "Draft",
    meetingLink: "https://teams.example/x",
    benefitsCategory: "Group Health",
  },
];

const DEFAULT_DESCRIPTION =
  "Learn about upcoming plan options, updates, and key dates so you can make informed choices for the year ahead.";

function jsonResponse(payload: any, ok = true, status = ok ? 200 : 400) {
  return { ok, status, json: async () => payload };
}

function renderPage() {
  return render(<MeetingsPage />);
}

function cardFor(title: string): HTMLElement {
  let element = screen.getByText(title) as HTMLElement | null;
  while (element && !element.textContent?.includes("Duration")) {
    element = element.parentElement;
  }
  if (!element) throw new Error(`Could not find card for ${title}`);
  return element;
}

function selectNear(label: RegExp): HTMLSelectElement {
  const labelElement = screen.getByText(label, { selector: "label" });
  return within(labelElement.parentElement as HTMLElement).getByRole(
    "combobox",
  ) as HTMLSelectElement;
}

function postCalls() {
  return mocks.fetch.mock.calls.filter(
    ([url, init]) => url === "/api/meetings" && init?.method === "POST",
  );
}

async function openSchedule(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getAllByRole("button", { name: /Add Meeting/ })[0]);
}

async function pickDate(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /Pick a date/ }));
  await user.click(screen.getByRole("button", { name: "pick-calendar-date" }));
  await user.click(screen.getByRole("button", { name: "OK" }));
}

async function fillRequiredVirtualMeeting(
  user: ReturnType<typeof userEvent.setup>,
) {
  await openSchedule(user);
  await pickDate(user);
  await user.type(screen.getByPlaceholderText("e.g. 1:30pm"), "1:30pm");
  await user.type(screen.getByPlaceholderText("e.g. 2:00pm"), "3:00pm");
  fireEvent.change(selectNear(/^Format/), { target: { value: "Virtual" } });
  fireEvent.change(selectNear(/^Platform/), { target: { value: "Zoom" } });
  await user.type(
    screen.getByPlaceholderText("https://"),
    "https://zoom.us/j/123",
  );
}

async function createMeeting(user: ReturnType<typeof userEvent.setup>) {
  await fillRequiredVirtualMeeting(user);
  await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));
  await screen.findByText("Meeting Created");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.clientsData = { data: CLIENTS };
  mocks.clientsLoading = false;
  mocks.planBenefitsData = { benefits: [] };
  mocks.meetingsData = { data: MEETINGS };
  mocks.meetingsLoading = false;
  mocks.searchParams = new URLSearchParams();
  mocks.swrKeys = [];
  mocks.guard = null;
  mocks.calendarProps = null;
  mocks.drawerProps = null;
  mocks.webinarsProps = null;
  mocks.marketingModalProps = null;
  mocks.marketingFlyersData = { data: [] };
  mocks.getLastPlanId.mockReturnValue("plan-1");
  mocks.resolveStickyPlanId.mockReturnValue("plan-1");
  mocks.getRecentPlanIds.mockReturnValue([]);

  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockResolvedValue(jsonResponse({ success: true }));
});

describe("Meetings page shell", () => {
  it("shows the plan skeleton until the client list arrives", () => {
    mocks.clientsData = undefined;

    const { container } = renderPage();

    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(1);
  });

  it("renders the plan picker with active clients and no selection", () => {
    mocks.getLastPlanId.mockReturnValue(null);
    mocks.resolveStickyPlanId.mockReturnValue(null);

    renderPage();

    const picker = screen.getByTestId("plan-search-bar");
    expect(picker).toHaveAttribute("data-disabled", "false");
    expect(picker).toHaveAttribute("data-value", "");
    expect(screen.getByText("Meeting Sessions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "select-Acme Corp" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "select-Beta LLC" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "select-Old Co" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add Meeting/ })).not.toBeInTheDocument();
  });

  it("sets the page title", () => {
    renderPage();

    expect(mocks.setTitle).toHaveBeenCalledWith("Meetings");
  });

  it("leaves the header save-status portal empty, relying on status toasts", async () => {
    // The dashboard header renders this node; other pages portal a save pill
    // into it. Meetings opted out, so a dirty form must write nothing here.
    const portal = document.createElement("div");
    portal.id = "header-save-status-portal";
    document.body.appendChild(portal);

    try {
      const user = userEvent.setup();
      renderPage();
      await screen.findByText("Open Enrollment Session");

      await openSchedule(user);
      await user.type(screen.getByPlaceholderText("e.g. 1:30pm"), "1:30pm");

      await waitFor(() => expect(mocks.guard.hasUnsavedChanges).toBe(true));
      expect(portal).toBeEmptyDOMElement();
      expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
      expect(screen.queryByText("All changes saved")).not.toBeInTheDocument();
    } finally {
      portal.remove();
    }
  });

  it("restores the sticky communications plan and publishes its subtitle", async () => {
    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId("plan-search-bar")).toHaveAttribute(
        "data-value",
        "plan-1",
      ),
    );
    expect(mocks.setSubtitle).toHaveBeenCalledWith("Acme Corp");
    expect(screen.getByRole("button", { name: "Calendar" })).toBeInTheDocument();
  });

  it("disables the picker when there are no clients", () => {
    mocks.clientsData = { data: [] };
    mocks.getLastPlanId.mockReturnValue(null);
    mocks.resolveStickyPlanId.mockReturnValue(null);

    renderPage();

    expect(screen.getByTestId("plan-search-bar")).toHaveAttribute(
      "data-disabled",
      "true",
    );
    expect(screen.queryByRole("button", { name: /Add Meeting/ })).not.toBeInTheDocument();
  });

  it("honors a planId deep link and persists the selection", async () => {
    mocks.getLastPlanId.mockReturnValue(null);
    mocks.resolveStickyPlanId.mockReturnValue(null);
    mocks.searchParams = new URLSearchParams("planId=plan-2");

    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId("plan-search-bar")).toHaveAttribute(
        "data-value",
        "plan-2",
      ),
    );
    expect(mocks.persistPlanSelection).toHaveBeenCalledWith(
      "communications",
      "plan-2",
    );
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith(
        expect.stringContaining("planId=plan-2"),
      ),
    );
  });

  it("resolves a client query param case-insensitively", async () => {
    mocks.getLastPlanId.mockReturnValue(null);
    mocks.resolveStickyPlanId.mockReturnValue(null);
    mocks.searchParams = new URLSearchParams("client=acme%20corp");

    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId("plan-search-bar")).toHaveAttribute(
        "data-value",
        "plan-1",
      ),
    );
    expect(mocks.setSubtitle).toHaveBeenCalledWith("Acme Corp");
    expect(
      screen.queryByText("Draft Session"),
    ).not.toBeInTheDocument();
  });

  it("applies the status query param to the list without a status API filter", async () => {
    mocks.searchParams = new URLSearchParams("status=Upcoming");

    renderPage();

    expect(await screen.findByText("Open Enrollment Session")).toBeInTheDocument();
    // Scheduled is presented as Upcoming, so it belongs in this filter too.
    expect(screen.getByText("Benefits Overview")).toBeInTheDocument();
    expect(screen.queryByText("Draft Session")).not.toBeInTheDocument();
    // Every meeting is fetched once; the UI status is not a stored value.
    expect(mocks.swrKeys.some((key) => key.includes("status="))).toBe(false);
  });

  it("writes the active plan and client filter back to the URL", async () => {
    const user = userEvent.setup();
    mocks.getLastPlanId.mockReturnValue(null);
    mocks.resolveStickyPlanId.mockReturnValue(null);
    renderPage();

    await user.click(screen.getByRole("button", { name: "select-Beta LLC" }));

    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith(
        expect.stringContaining("planId=plan-2"),
      ),
    );
    expect(mocks.replace).toHaveBeenCalledWith(
      expect.stringContaining("client=Beta+LLC"),
    );
  });

  it("opens the plan loading dialog and closes it once meetings settle", async () => {
    const user = userEvent.setup();
    mocks.getLastPlanId.mockReturnValue(null);
    mocks.resolveStickyPlanId.mockReturnValue(null);
    renderPage();

    await user.click(screen.getByRole("button", { name: "select-Beta LLC" }));

    expect(screen.getByTestId("plan-loading")).toBeInTheDocument();
    await waitFor(
      () => expect(screen.queryByTestId("plan-loading")).not.toBeInTheDocument(),
      { timeout: 2000 },
    );
  });

  it("caps the plan loading dialog at six seconds", () => {
    vi.useFakeTimers();
    try {
      mocks.getLastPlanId.mockReturnValue(null);
      mocks.resolveStickyPlanId.mockReturnValue(null);
      mocks.meetingsData = undefined;
      mocks.meetingsLoading = true;

      renderPage();
      fireEvent.click(screen.getByRole("button", { name: "select-Beta LLC" }));
      expect(screen.getByTestId("plan-loading")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(screen.getByTestId("plan-loading")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(5650);
      });
      expect(screen.queryByTestId("plan-loading")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Meetings list", () => {
  it("shows the empty state with two Add Meeting actions", () => {
    mocks.meetingsData = { data: [] };

    renderPage();

    expect(screen.getByText("No meetings added yet")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Add Meeting/ })).toHaveLength(2);
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
  });

  it("renders meeting details, statuses, language, and formats", async () => {
    renderPage();
    await screen.findByText("Open Enrollment Session");

    const first = cardFor("Open Enrollment Session");
    expect(within(first).getByText("05/10/2027")).toBeInTheDocument();
    expect(within(first).getByText("9:30 AM")).toBeInTheDocument();
    expect(within(first).getByText("(ET)")).toBeInTheDocument();
    expect(within(first).getByText("1 hour")).toBeInTheDocument();
    expect(within(first).getByText("12")).toBeInTheDocument();
    expect(within(first).getByText("Zoom")).toBeInTheDocument();
    expect(within(first).getByText("ES")).toBeInTheDocument();
    expect(within(first).getByText("Retirement")).toBeInTheDocument();
    expect(within(first).getByText("Session description")).toBeInTheDocument();
    expect(within(first).getByText("Upcoming")).toBeInTheDocument();
    expect(
      within(first).getByRole("link", { name: /View link/ }),
    ).toHaveAttribute("href", "https://zoom.us/j/1");

    const second = cardFor("Benefits Overview");
    expect(within(second).getByText("06/15/2027")).toBeInTheDocument();
    expect(within(second).getByText("3 / 20")).toBeInTheDocument();
    expect(within(second).getByText("Austin, TX")).toBeInTheDocument();
    expect(within(second).getByText("EN")).toBeInTheDocument();
    // Scheduled is presented as Upcoming.
    expect(within(second).getByText("Upcoming")).toBeInTheDocument();
  });

  it("puts the card Edit button on the label row and offers Flyer in the action bar instead", async () => {
    renderPage();
    await screen.findByText("Open Enrollment Session");

    const card = cardFor("Open Enrollment Session");
    const edit = within(card).getByRole("button", { name: "Edit" });
    // Edit shares its row with the Status / Benefit / Language labels.
    const labelRow = edit.parentElement as HTMLElement;
    expect(within(labelRow).getByText("Upcoming")).toBeInTheDocument();
    expect(within(labelRow).getByText("Retirement")).toBeInTheDocument();
    expect(within(labelRow).getByText("ES")).toBeInTheDocument();

    // The bottom action bar no longer holds Edit; Flyer takes its place.
    const share = within(card).getByRole("button", { name: "Share" });
    const actionBar = share.parentElement as HTMLElement;
    expect(
      within(actionBar).queryByRole("button", { name: "Edit" }),
    ).not.toBeInTheDocument();
    expect(
      within(actionBar).getByRole("button", { name: "Flyer" }),
    ).toBeInTheDocument();
    expect(
      within(actionBar).getByRole("button", { name: "Duplicate" }),
    ).toBeInTheDocument();
    expect(
      within(actionBar).getByRole("button", { name: "Delete" }),
    ).toBeInTheDocument();
  });

  it("starts the Create Flyer workflow from a card's Flyer button without leaving Meetings", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    expect(screen.queryByTestId("marketing-asset-modal")).not.toBeInTheDocument();

    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Flyer",
      }),
    );

    const modal = await screen.findByTestId("marketing-asset-modal");
    expect(modal).toHaveAttribute("data-asset-type", "flyer");
    expect(modal).toHaveAttribute("data-plan-id", "plan-1");
    expect(modal).toHaveAttribute("data-plan-name", "Acme Corp");
    // The meeting whose card was clicked rides along to pre-fill the flow.
    expect(modal).toHaveAttribute("data-initial-meeting-id", "m-1");
    expect(mocks.marketingModalProps.open).toBe(true);
    expect(mocks.marketingModalProps.editingAsset).toBeNull();
    expect(mocks.marketingModalProps.initialMeeting?.meeting).toBe(
      "Open Enrollment Session",
    );
    expect(mocks.push).not.toHaveBeenCalled();

    // Saving a flyer refreshes the per-meeting counts on the cards.
    act(() => mocks.marketingModalProps.onSave({ id: "flyer-1" }));
    expect(mocks.refreshMarketingFlyers).toHaveBeenCalled();

    act(() => mocks.marketingModalProps.onOpenChange(false));
    expect(screen.queryByTestId("marketing-asset-modal")).not.toBeInTheDocument();
  });

  it("shows a counter on the Flyer button for each meeting that already has flyers", async () => {
    mocks.marketingFlyersData = {
      data: [
        { id: "flyer-1", type: "flyer", data: { meetingIds: ["m-1"] } },
        { id: "flyer-2", type: "flyer", data: { meetingIds: ["m-1"] } },
        { id: "flyer-3", type: "flyer", data: { meetingIds: ["m-2"] } },
        // A non-flyer asset never counts, even if it names the meeting.
        { id: "post-1", type: "news-post", data: { meetingIds: ["m-1"] } },
        // A flyer with no meeting (Topical) counts for nobody.
        { id: "flyer-4", type: "flyer", data: {} },
      ],
    };

    renderPage();
    await screen.findByText("Open Enrollment Session");

    expect(mocks.swrKeys).toContain(
      "/api/marketing/assets?clientId=plan-1&type=flyer",
    );
    expect(
      within(cardFor("Open Enrollment Session")).getByTestId("flyer-count-m-1"),
    ).toHaveTextContent("2");
    expect(
      within(cardFor("Benefits Overview")).getByTestId("flyer-count-m-2"),
    ).toHaveTextContent("1");
    // No flyers: no counter, and the accessible name stays "Flyer".
    expect(
      within(cardFor("Open Enrollment Session")).queryByTestId("flyer-count-m-3"),
    ).not.toBeInTheDocument();
    expect(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Flyer",
      }),
    ).toBeInTheDocument();
  });

  it("previews an existing flyer from the modal chooser, then switches it to edit", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Flyer",
      }),
    );
    const modal = await screen.findByTestId("marketing-asset-modal");

    act(() =>
      mocks.marketingModalProps.onViewMeetingFlyer({
        id: "flyer-9",
        type: "flyer",
        headline: "Saved Flyer",
      }),
    );
    expect(modal).toHaveAttribute("data-preview-only", "true");
    expect(modal).toHaveAttribute("data-editing-asset-id", "flyer-9");

    act(() => mocks.marketingModalProps.onEditFromPreview());
    expect(modal).toHaveAttribute("data-preview-only", "false");
    expect(modal).toHaveAttribute("data-editing-asset-id", "flyer-9");

    act(() =>
      mocks.marketingModalProps.onEditMeetingFlyer({
        id: "flyer-7",
        type: "flyer",
      }),
    );
    expect(modal).toHaveAttribute("data-editing-asset-id", "flyer-7");
    expect(modal).toHaveAttribute("data-preview-only", "false");

    // Closing clears the chosen flyer, so the next card opens a fresh flow.
    act(() => mocks.marketingModalProps.onOpenChange(false));
    expect(
      screen.queryByTestId("marketing-asset-modal"),
    ).not.toBeInTheDocument();
    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Flyer",
      }),
    );
    expect(mocks.marketingModalProps.editingAsset).toBeNull();
    expect(mocks.marketingModalProps.previewOnly).toBe(false);
  });

  it("leaves the Flyer button uncounted when no flyer names the meeting", async () => {
    mocks.marketingFlyersData = {
      data: [{ id: "flyer-1", type: "flyer", data: { meetingIds: ["m-2"] } }],
    };

    renderPage();
    await screen.findByText("Open Enrollment Session");

    const card = cardFor("Open Enrollment Session");
    expect(card.querySelector("[data-testid^='flyer-count-']")).toBeNull();
    expect(
      within(card).getByRole("button", { name: "Flyer" }),
    ).not.toHaveTextContent(/\d/);
  });

  it("shows the whole description in flow, drops the client footer and lifts the card", async () => {
    renderPage();
    await screen.findByText("Open Enrollment Session");

    const card = cardFor("Open Enrollment Session");

    // The description is one unclamped paragraph: nothing is hidden behind a
    // hover class, so the card cannot resize under the cursor.
    const description = within(card).getByText("Session description");
    expect(description).toHaveClass("whitespace-pre-line");
    expect(description.className).not.toMatch(/line-clamp/);

    // The client name lived in a footer strip that has been removed.
    expect(within(card).queryByText("Acme Corp")).not.toBeInTheDocument();
    expect(within(card).queryByText("Client")).not.toBeInTheDocument();

    // Cards are separated by a shadow rather than a heavier border.
    expect(card.className).toMatch(/shadow-(sm|md|lg)/);
  });

  it("pins the Add/Edit Meeting actions to the bottom of the dialog", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(
      screen.getAllByRole("button", { name: /Add Meeting/ })[0],
    );

    const dialog = screen.getByRole("dialog");
    const cancel = within(dialog).getByRole("button", { name: "Cancel" });
    const footer = cancel.parentElement as HTMLElement;
    expect(footer.className).toMatch(/sticky/);
    expect(footer.className).toMatch(/bottom-0/);
    expect(footer.className).toMatch(/border-t/);
  });

  it("hides the filter row when the selected plan has no meetings", async () => {
    mocks.meetingsData = { data: [MEETINGS[2]] };

    renderPage();

    expect(await screen.findByText("No meetings added yet")).toBeInTheDocument();
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
  });

  it("defaults the status filter to Upcoming without an All Status option", async () => {
    renderPage();
    await screen.findByText("Open Enrollment Session");

    const status = screen.getAllByRole("combobox")[0] as HTMLSelectElement;
    expect(status.value).toBe("Upcoming");
    expect(
      Array.from(status.options).map((option) => option.textContent),
    ).toEqual(["Upcoming", "Past", "Draft"]);
  });

  it("filters by status and keeps the filter row visible", async () => {
    mocks.meetingsData = {
      data: [
        { ...MEETINGS[0], id: "p-1", meeting: "Past Session", status: "Completed" },
        MEETINGS[0],
      ],
    };

    renderPage();
    // Upcoming is the default view, so the completed session starts hidden.
    await screen.findByText("Open Enrollment Session");
    expect(screen.queryByText("Past Session")).not.toBeInTheDocument();

    fireEvent.change(screen.getAllByRole("combobox")[0], {
      target: { value: "Past" },
    });

    await waitFor(() =>
      expect(screen.queryByText("Open Enrollment Session")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Past Session")).toBeInTheDocument();
    // The dropdowns stay reachable so the advisor can switch back.
    expect(screen.getAllByRole("combobox")).toHaveLength(3);
  });

  it("treats a past-dated Upcoming meeting as Past", async () => {
    mocks.meetingsData = {
      data: [
        { ...MEETINGS[0], id: "p-1", meeting: "Overdue Session", date: "2020-01-01" },
        MEETINGS[0],
      ],
    };

    renderPage();
    await screen.findByText("Open Enrollment Session");
    // A past-dated row still stored as Upcoming is not part of the default view.
    expect(screen.queryByText("Overdue Session")).not.toBeInTheDocument();

    fireEvent.change(screen.getAllByRole("combobox")[0], {
      target: { value: "Past" },
    });

    await waitFor(() =>
      expect(screen.queryByText("Open Enrollment Session")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Overdue Session")).toBeInTheDocument();
    expect(within(cardFor("Overdue Session")).getByText("Past")).toBeInTheDocument();
    expect(screen.getAllByRole("combobox")).toHaveLength(3);
  });

  it("lists a meeting tied to the plan by id even when its client name differs", async () => {
    // A renamed plan (or a row saved under an older spelling): `client` no
    // longer equals the plan's name, but the row belongs to the plan by
    // clientId — the calendar places it on its date, so the card must list it.
    mocks.meetingsData = {
      data: [
        {
          ...MEETINGS[0],
          id: "renamed-1",
          meeting: "Legacy Session",
          client: "Acme Corporation",
        },
        MEETINGS[0],
      ],
    };

    renderPage();

    expect(await screen.findByText("Legacy Session")).toBeInTheDocument();
    expect(screen.getByText("Open Enrollment Session")).toBeInTheDocument();
  });

  it("treats a blank or unknown stored status as Upcoming until its day passes", async () => {
    mocks.meetingsData = {
      data: [
        {
          ...MEETINGS[0],
          id: "blank-1",
          meeting: "Blank Status Session",
          status: "",
        },
        {
          ...MEETINGS[0],
          id: "blank-2",
          meeting: "Old Blank Status",
          status: "",
          date: "2020-01-01",
        },
      ],
    };

    renderPage();

    // Not hidden from every filter: a future row lands in Upcoming…
    expect(await screen.findByText("Blank Status Session")).toBeInTheDocument();
    // …and a past-dated one in Past.
    expect(screen.queryByText("Old Blank Status")).not.toBeInTheDocument();
    fireEvent.change(screen.getAllByRole("combobox")[0], {
      target: { value: "Past" },
    });
    await waitFor(() =>
      expect(screen.getByText("Old Blank Status")).toBeInTheDocument(),
    );
  });

  it("offers to clear the filters when none match", async () => {
    renderPage();
    await screen.findByText("Open Enrollment Session");

    fireEvent.change(screen.getAllByRole("combobox")[0], {
      target: { value: "Past" },
    });

    expect(
      await screen.findByText("No meetings match these filters"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));

    expect(await screen.findByText("Open Enrollment Session")).toBeInTheDocument();
  });

  it("filters by benefits category", async () => {
    renderPage();
    await screen.findByText("Open Enrollment Session");

    fireEvent.change(screen.getAllByRole("combobox")[1], {
      target: { value: "Retirement" },
    });

    await waitFor(() =>
      expect(screen.queryByText("Benefits Overview")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Open Enrollment Session")).toBeInTheDocument();
  });

  it("sorts meetings by furthest date", async () => {
    renderPage();
    await screen.findByText("Open Enrollment Session");

    fireEvent.change(screen.getAllByRole("combobox")[2], {
      target: { value: "date-desc" },
    });

    await waitFor(() => {
      const titles = screen
        .getAllByRole("heading", { level: 4 })
        .map((heading) => heading.textContent);
      expect(titles).toEqual(["Benefits Overview", "Open Enrollment Session"]);
    });
  });

  it("switches to the calendar view and opens the day drawer", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(screen.getByRole("button", { name: "Calendar" }));

    expect(screen.getByTestId("calendar-view")).toHaveAttribute(
      "data-count",
      "2",
    );
    await user.click(screen.getByRole("button", { name: "calendar-select-day" }));

    const drawer = screen.getByTestId("day-drawer");
    expect(drawer).toHaveAttribute("data-date", "2027-05-10");
    expect(within(drawer).getByText("drawer meetings: 1")).toBeInTheDocument();
  });

  it("quick-adds a meeting on the chosen calendar day", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(screen.getByRole("button", { name: "Calendar" }));
    await user.click(screen.getByRole("button", { name: "calendar-quick-add" }));

    expect(screen.getByText("Schedule a Meeting")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /May 10/ }),
    ).toBeInTheDocument();
  });

  it("forwards drawer edit and delete actions", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await user.click(screen.getByRole("button", { name: "Calendar" }));
    await user.click(screen.getByRole("button", { name: "calendar-select-day" }));

    await user.click(screen.getByRole("button", { name: "drawer-edit" }));
    expect(screen.getByText("Edit Meeting")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "calendar-select-day" }));
    await user.click(screen.getByRole("button", { name: "drawer-delete" }));

    expect(
      screen.getByText(/Are you sure you want to delete "Open Enrollment Session"/),
    ).toBeInTheDocument();
  });

  it("switches to the portal preview with the plan brand colors", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    expect(
      screen.getByText("Meeting Preview").closest(".space-y-3"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Preview" }));

    expect(screen.getByText("Meeting Preview").closest(".space-y-3")).not.toBeNull();
    expect(screen.getByTestId("webinars")).toHaveAttribute(
      "data-brand-color",
      "#123456",
    );
    expect(screen.getByTestId("webinars")).toHaveAttribute(
      "data-secondary-color",
      "#654321",
    );
    expect(screen.getByTestId("webinars")).toHaveAttribute(
      "data-client-id",
      "plan-1",
    );
    // The preview lists upcoming sessions only — no "Past Meetings" band.
    expect(mocks.webinarsProps.showPastMeetings).toBe(false);
  });
});

describe("Schedule meeting dialog", () => {
  it("opens with the selected plan and default copy", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await openSchedule(user);

    expect(screen.getByText("Schedule a Meeting")).toBeInTheDocument();
    expect(
      screen.getByText(/Fill in the details below to create a new meeting/),
    ).toBeInTheDocument();
    expect(selectNear(/^Meeting Type/)).toHaveValue("Open Enrollment");
    expect(screen.getByPlaceholderText(DEFAULT_DESCRIPTION)).toHaveValue(
      DEFAULT_DESCRIPTION,
    );
    expect(
      screen.getByRole("button", { name: "Schedule Meeting" }),
    ).toBeInTheDocument();
  });

  it("enables the end time after a start time and derives the duration", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    const endInput = screen.getByPlaceholderText("e.g. 2:00pm");
    expect(endInput).toBeDisabled();

    await user.type(screen.getByPlaceholderText("e.g. 1:30pm"), "1:30pm");
    expect(endInput).toBeEnabled();

    await user.type(endInput, "2:45pm");
    expect(screen.getByText("1 hour 15 minutes")).toBeInTheDocument();
  });

  it("reveals the custom meeting type input", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    fireEvent.change(selectNear(/^Meeting Type/), {
      target: { value: "Custom" },
    });

    expect(
      screen.getByPlaceholderText("Enter custom meeting type"),
    ).toBeInTheDocument();
  });

  it("switches conditional fields by format", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    fireEvent.change(selectNear(/^Format/), { target: { value: "Virtual" } });
    expect(screen.getByText(/^Platform/)).toBeInTheDocument();
    expect(screen.getByText(/^Meeting Link/)).toBeInTheDocument();
    expect(screen.queryByText(/^Location/)).not.toBeInTheDocument();

    fireEvent.change(selectNear(/^Format/), { target: { value: "In-Person" } });
    expect(screen.getByText(/^Location/)).toBeInTheDocument();
    expect(screen.queryByText(/^Platform/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Meeting Link/)).not.toBeInTheDocument();

    fireEvent.change(selectNear(/^Format/), {
      target: { value: "Virtual & In-Person" },
    });
    expect(screen.getByText(/^Location/)).toBeInTheDocument();
    expect(screen.getByText(/^Meeting Link/)).toBeInTheDocument();
  });

  it("fills the address from the address picker", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    fireEvent.change(selectNear(/^Format/), { target: { value: "In-Person" } });
    await user.click(screen.getByRole("button", { name: "select-address" }));

    expect(screen.getByLabelText("address")).toHaveValue("123 Main St");
  });

  it("requires the required fields before submitting", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));

    expect(mocks.toastError).toHaveBeenCalledWith(
      "Please fill in all required fields",
    );
    expect(postCalls()).toHaveLength(0);
  });

  it("creates a meeting, refreshes, and offers a duplicate", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await createMeeting(user);

    const [url, init] = postCalls()[0];
    expect(url).toBe("/api/meetings");
    expect(JSON.parse(init.body)).toMatchObject({
      meetingType: "Open Enrollment",
      client: "Acme Corp",
      clientId: "plan-1",
      date: "2027-05-10",
      time: "13:30",
      endTime: "15:00",
      duration: "1.5 hours",
      format: "Virtual",
      platform: "Zoom",
      meetingLink: "https://zoom.us/j/123",
      // The default language is sent even when the advisor never touches it.
      language: "English",
      status: "Upcoming",
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Meeting created successfully!",
    );
    expect(mocks.refreshMeetings).toHaveBeenCalled();
    expect(screen.getByText("Yes, duplicate")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "No" })).toBeInTheDocument();
  });

  it("signals the Preview's meeting cards once a meeting is created", async () => {
    const user = userEvent.setup();
    const heard: string[] = [];
    const listener = (event: Event) => heard.push(event.type);
    window.addEventListener(PORTAL_MEETINGS_CHANGED, listener);

    try {
      renderPage();
      await screen.findByText("Open Enrollment Session");

      await createMeeting(user);

      // The Preview renders the portal's own meeting cards, which read
      // `.../meetings?forHub=1` themselves — without this signal they kept the list
      // they loaded on mount until a full page reload.
      expect(heard).toContain(PORTAL_MEETINGS_CHANGED);
    } finally {
      window.removeEventListener(PORTAL_MEETINGS_CHANGED, listener);
    }
  });

  it("signals the Preview's meeting cards when a meeting is deleted", async () => {
    const user = userEvent.setup();
    const heard: string[] = [];
    const listener = (event: Event) => heard.push(event.type);
    window.addEventListener(PORTAL_MEETINGS_CHANGED, listener);

    try {
      renderPage();
      await screen.findByText("Open Enrollment Session");

      await user.click(
        within(cardFor("Open Enrollment Session")).getByRole("button", {
          name: "Delete",
        }),
      );
      await user.click(
        within(screen.getByTestId("confirm-dialog")).getByRole("button", {
          name: /Delete/i,
        }),
      );

      await waitFor(() => expect(heard).toContain(PORTAL_MEETINGS_CHANGED));
    } finally {
      window.removeEventListener(PORTAL_MEETINGS_CHANGED, listener);
    }
  });

  it("reports a rejected create and keeps the dialog open", async () => {
    const user = userEvent.setup();
    mocks.fetch.mockResolvedValue(jsonResponse({ error: "Nope" }, false, 500));
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await fillRequiredVirtualMeeting(user);
    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));

    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Nope"));
    expect(screen.getByText("Schedule a Meeting")).toBeInTheDocument();
    expect(mocks.refreshMeetings).not.toHaveBeenCalled();
  });

  it("reports a thrown create", async () => {
    const user = userEvent.setup();
    mocks.fetch.mockRejectedValue(new Error("offline"));
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await fillRequiredVirtualMeeting(user);
    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "An error occurred while creating the meeting",
      ),
    );
  });

  it("saves a draft with sensible defaults", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    await user.click(screen.getByRole("button", { name: "Save as Draft" }));

    const [, init] = postCalls()[0];
    expect(JSON.parse(init.body)).toMatchObject({
      meeting: "Open Enrollment",
      meetingType: "Open Enrollment",
      client: "Acme Corp",
      clientId: "plan-1",
      time: "12:00",
      duration: "1 hour",
      format: "Virtual",
      platform: "Zoom",
      // No default number is assumed for the optional Max Attendees.
      maxAttendees: "",
      language: "English",
      status: "Draft",
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Draft meeting saved successfully!",
    );
    expect(mocks.refreshMeetings).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("reports a rejected draft save", async () => {
    const user = userEvent.setup();
    mocks.fetch.mockResolvedValue(jsonResponse({ error: "Draft failed" }, false, 500));
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    await user.click(screen.getByRole("button", { name: "Save as Draft" }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("Draft failed"),
    );
  });

  it("reports a thrown draft save", async () => {
    const user = userEvent.setup();
    mocks.fetch.mockRejectedValue(new Error("offline"));
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    await user.click(screen.getByRole("button", { name: "Save as Draft" }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "An error occurred while saving the draft",
      ),
    );
  });

  it("edits an existing meeting and sends a PUT", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Edit",
      }),
    );

    expect(screen.getByText("Edit Meeting")).toBeInTheDocument();
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Meeting data loaded for editing. Make your changes and submit to update.",
    );
    expect(screen.getByPlaceholderText("e.g. 1:30pm")).toHaveValue("9:30am");
    expect(screen.getByPlaceholderText("e.g. 2:00pm")).toHaveValue("10:30am");
    expect(selectNear(/^Format/)).toHaveValue("Virtual");

    await user.click(screen.getByRole("button", { name: "Update Meeting" }));

    await waitFor(() => expect(mocks.refreshMeetings).toHaveBeenCalled());
    const putCall = mocks.fetch.mock.calls.find(
      ([url, init]) => url === "/api/meetings/m-1" && init?.method === "PUT",
    );
    expect(JSON.parse(putCall![1].body)).toMatchObject({
      meetingType: "Open Enrollment",
      date: "2027-05-10",
      time: "09:30",
      duration: "1 hour",
      status: "Upcoming",
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Meeting updated successfully!",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes an edit without saving and resets on reopen", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Edit",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await openSchedule(user);
    expect(screen.getByText("Schedule a Meeting")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("e.g. 1:30pm")).toHaveValue("");
  });

  it("opens the duplicate prompt from a card, not the schedule form", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Benefits Overview");

    await user.click(
      within(cardFor("Benefits Overview")).getByRole("button", {
        name: "Duplicate",
      }),
    );

    // The SAME two-step workflow as the post-save prompt — step 1 first, and the
    // schedule form never opens.
    expect(screen.queryByText("Schedule a Meeting")).not.toBeInTheDocument();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByTestId("duplicate-step")).toHaveTextContent(
      "Step 1 of 2",
    );
    expect(
      within(dialog).getByText(
        "What would you like to change for this duplicated meeting for Acme Corp?",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByTestId("duplicate-continue")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    // Opening the prompt says NOTHING about the slot.
    expect(mocks.toastWarning).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("duplicates a meeting in the same date and time as the original", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Benefits Overview");

    await user.click(
      within(cardFor("Benefits Overview")).getByRole("button", {
        name: "Duplicate",
      }),
    );

    // Only the language changes, so the date and time stay the original's…
    await user.click(screen.getByTestId("duplicate-change-language"));
    await user.click(screen.getByTestId("duplicate-continue"));
    fireEvent.change(selectNear(/^Language/), { target: { value: "Spanish" } });

    expect(screen.getByTestId("duplicate-step")).toHaveTextContent("Step 2 of 2");
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("2 hours")).toBeInTheDocument();
    expect(within(dialog).getByText("2:00 PM – 4:00 PM")).toBeInTheDocument();

    // …and that same slot is allowed: the copy keeps the original's date and
    // time, with no "Duplicate time selected" warning in the way.
    await user.click(screen.getByRole("button", { name: "Create Duplicate" }));

    await waitFor(() => expect(postCalls()).toHaveLength(1));
    const [, init] = postCalls()[0];
    expect(JSON.parse(init.body)).toMatchObject({
      meetingType: "Understanding Your Benefits",
      clientId: "plan-1",
      date: "2027-06-15",
      time: "14:00",
      endTime: "16:00",
      duration: "2 hours",
      language: "Spanish",
      status: "Upcoming",
    });
    expect(
      screen.queryByText(/Duplicate time selected/),
    ).not.toBeInTheDocument();
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Meeting duplicated successfully!",
    );
  });

  it("duplicates a card into a new date, keeping the same time", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Benefits Overview");

    await user.click(
      within(cardFor("Benefits Overview")).getByRole("button", {
        name: "Duplicate",
      }),
    );

    await user.click(screen.getByTestId("duplicate-change-dateTime"));
    await user.click(screen.getByTestId("duplicate-continue"));
    // The date is ALREADY the original's, so the trigger reads its date rather
    // than "Pick a date" — open it and choose a new day.
    await user.click(screen.getByRole("button", { name: /2027/ }));
    await user.click(screen.getByRole("button", { name: "pick-calendar-date" }));
    await user.click(screen.getByRole("button", { name: "OK" }));

    await user.click(screen.getByRole("button", { name: "Create Duplicate" }));

    await waitFor(() => expect(postCalls()).toHaveLength(1));
    const [, init] = postCalls()[0];
    expect(JSON.parse(init.body)).toMatchObject({
      meetingType: "Understanding Your Benefits",
      clientId: "plan-1",
      // The NEW date…
      date: "2027-05-10",
      // …on the SAME time, which is allowed.
      time: "14:00",
      endTime: "16:00",
      duration: "2 hours",
      format: "In-Person",
      address: "1 Main St",
      status: "Upcoming",
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Meeting duplicated successfully!",
    );
  });

  it("deletes a meeting after confirmation", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Delete",
      }),
    );
    expect(
      screen.getByText(/Are you sure you want to delete "Open Enrollment Session"/),
    ).toBeInTheDocument();

    await user.click(
      within(screen.getByTestId("confirm-dialog")).getByRole("button", {
        name: "Delete",
      }),
    );

    await waitFor(() =>
      expect(mocks.fetch).toHaveBeenCalledWith("/api/meetings/m-1", {
        method: "DELETE",
      }),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Meeting deleted successfully!",
    );
    expect(mocks.refreshMeetings).toHaveBeenCalled();
  });

  it("reports a rejected delete", async () => {
    const user = userEvent.setup();
    mocks.fetch.mockResolvedValue(jsonResponse({ error: "no" }, false, 500));
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Delete",
      }),
    );
    await user.click(
      within(screen.getByTestId("confirm-dialog")).getByRole("button", {
        name: "Delete",
      }),
    );

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("Failed to delete meeting"),
    );
    expect(mocks.refreshMeetings).not.toHaveBeenCalled();
  });

  it("tracks meaningful edits for the leave guard", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    expect(mocks.guard.hasUnsavedChanges).toBe(false);

    await openSchedule(user);
    await user.type(screen.getByPlaceholderText("e.g. 1:30pm"), "1:30pm");

    await waitFor(() => expect(mocks.guard.hasUnsavedChanges).toBe(true));
    expect(mocks.guard.enabled).toBe(true);
    expect(typeof mocks.guard.onSaveAndExit).toBe("function");
  });

  /**
   * Max Attendees is optional: the label says so, no number is assumed, and when
   * one IS entered the smallest it can be is 1 — zero or negative is not a
   * capacity.
   */
  it("labels Max Attendees as optional and assumes no number", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await openSchedule(user);

    const input = screen.getByLabelText(/Max Attendees/);
    expect(input).toHaveAttribute("placeholder", "Enter max attendees");
    // A number input with no value reads as null — nothing is pre-filled.
    expect(input).toHaveValue(null);
    expect(input).toHaveAttribute("min", "1");
    expect(screen.getByText("(Optional)")).toBeInTheDocument();
  });

  it("keeps Max Attendees at 1 or more when a number is entered", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await openSchedule(user);
    const input = screen.getByLabelText(/Max Attendees/);

    fireEvent.change(input, { target: { value: "0" } });
    expect(input).toHaveValue(1);

    fireEvent.change(input, { target: { value: "-5" } });
    expect(input).toHaveValue(1);

    fireEvent.change(input, { target: { value: "25" } });
    expect(input).toHaveValue(25);

    // Still optional: clearing it means "no limit".
    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveValue(null);
  });

  it("shows the stored Max Attendees when editing and leaves it empty when there is none", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Benefits Overview");

    await user.click(
      within(cardFor("Benefits Overview")).getByRole("button", { name: "Edit" }),
    );
    expect(screen.getByLabelText(/Max Attendees/)).toHaveValue(20);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Edit",
      }),
    );
    // This meeting has no stored limit, so the field opens blank.
    expect(screen.getByLabelText(/Max Attendees/)).toHaveValue(null);
  });

  /**
   * Language is a single choice drawn as checkboxes: English is the default, one
   * option is always ticked, and ticking the other moves the tick.
   */
  it("defaults Language to English with a checkbox per language", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await openSchedule(user);

    const english = screen.getByRole("checkbox", { name: "English" });
    const spanish = screen.getByRole("checkbox", { name: "Spanish" });
    expect(english).toHaveAttribute("aria-checked", "true");
    expect(spanish).toHaveAttribute("aria-checked", "false");
    // No longer a dropdown: the language is picked from the boxes themselves.
    expect(screen.queryByText("Select language")).not.toBeInTheDocument();
  });

  it("keeps exactly one language ticked", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await openSchedule(user);
    const english = screen.getByRole("checkbox", { name: "English" });
    const spanish = screen.getByRole("checkbox", { name: "Spanish" });

    await user.click(spanish);
    expect(spanish).toHaveAttribute("aria-checked", "true");
    expect(english).toHaveAttribute("aria-checked", "false");

    // Unticking the chosen language would leave none selected, so it stays on.
    await user.click(spanish);
    expect(spanish).toHaveAttribute("aria-checked", "true");
    expect(english).toHaveAttribute("aria-checked", "false");

    await user.click(english);
    expect(english).toHaveAttribute("aria-checked", "true");
    expect(spanish).toHaveAttribute("aria-checked", "false");
  });

  it("ticks the meeting's stored language when editing", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Edit",
      }),
    );

    // This meeting is stored as Spanish.
    expect(screen.getByRole("checkbox", { name: "Spanish" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("checkbox", { name: "English" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  /**
   * Benefits Category is now a single-select checkbox list: the four hubs, "All
   * Benefits", and — when the plan has one — its Custom benefit by the name the
   * advisor gave it.
   */
  it("offers the benefits categories as checkboxes, with All Benefits", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await openSchedule(user);

    for (const name of [
      "All Benefits",
      "Retirement",
      "Group Health",
      "Group Life",
      "Other",
    ]) {
      const box = screen.getByRole("checkbox", { name });
      expect(box).toHaveAttribute("aria-checked", "false");
    }
    // No dropdown any more, and the plan has no Custom benefit to offer.
    expect(screen.queryByText("Select category")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: /Custom/i }),
    ).not.toBeInTheDocument();
  });

  it("keeps one benefits category ticked at a time and can clear it", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await openSchedule(user);
    const retirement = screen.getByRole("checkbox", { name: "Retirement" });
    const groupHealth = screen.getByRole("checkbox", { name: "Group Health" });

    await user.click(retirement);
    expect(retirement).toHaveAttribute("aria-checked", "true");

    await user.click(groupHealth);
    expect(groupHealth).toHaveAttribute("aria-checked", "true");
    expect(retirement).toHaveAttribute("aria-checked", "false");

    // Optional: ticking the chosen one again clears the category.
    await user.click(groupHealth);
    expect(groupHealth).toHaveAttribute("aria-checked", "false");
  });

  it("lists the plan's Custom benefit under its own name and saves it as the custom category", async () => {
    const user = userEvent.setup();
    mocks.planBenefitsData = {
      benefits: [
        { category: "Retirement", title: "Retirement Plan Benefits" },
        {
          category: "Company / Plan Sponsor",
          title: "Mindfulness Program",
        },
      ],
    };
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await fillRequiredVirtualMeeting(user);
    const custom = await screen.findByRole("checkbox", {
      name: "Mindfulness Program",
    });

    // "Other" is the catch-all and sits at the end of the row — after the plan's
    // own Custom benefit.
    const otherBox = screen.getByRole("checkbox", { name: "Other" });
    expect(
      custom.compareDocumentPosition(otherBox) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(custom);
    expect(custom).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));

    await waitFor(() => expect(postCalls()).toHaveLength(1));
    const [, init] = postCalls()[0];
    expect(JSON.parse(init.body)).toMatchObject({
      benefitsCategory: "Other",
      customBenefitsCategory: "Mindfulness Program",
    });
  });

  it("lets the advisor name Other once its checkbox is ticked", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await fillRequiredVirtualMeeting(user);

    // No name field until Other is chosen.
    expect(
      screen.queryByRole("textbox", { name: /Other benefit category name/i }),
    ).not.toBeInTheDocument();

    const other = screen.getByRole("checkbox", { name: "Other" });
    await user.click(other);
    expect(other).toHaveAttribute("aria-checked", "true");

    // The field appears under the checkboxes, and typing keeps Other ticked.
    const name = screen.getByRole("textbox", {
      name: /Other benefit category name/i,
    });
    await user.type(name, "Wellness Stipend");
    expect(other).toHaveAttribute("aria-checked", "true");

    // Choosing another category takes the field (and its name) away.
    await user.click(screen.getByRole("checkbox", { name: "Retirement" }));
    expect(
      screen.queryByRole("textbox", { name: /Other benefit category name/i }),
    ).not.toBeInTheDocument();

    // Back to Other, name it, and the submission carries the custom name.
    await user.click(screen.getByRole("checkbox", { name: "Other" }));
    await user.type(
      screen.getByRole("textbox", { name: /Other benefit category name/i }),
      "Wellness Stipend",
    );
    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));

    await waitFor(() => expect(postCalls()).toHaveLength(1));
    const [, init] = postCalls()[0];
    expect(JSON.parse(init.body)).toMatchObject({
      benefitsCategory: "Other",
      customBenefitsCategory: "Wellness Stipend",
    });
  });

  it("ignores a placeholder Custom benefit name", async () => {
    const user = userEvent.setup();
    mocks.planBenefitsData = {
      benefits: [
        // The storage label is not a name the advisor chose.
        { category: "Company / Plan Sponsor", title: "Company / Plan Sponsor" },
      ],
    };
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await openSchedule(user);

    expect(
      screen.queryByRole("checkbox", { name: /Custom/i }),
    ).not.toBeInTheDocument();
  });

  it("ticks the meeting's stored benefits category when editing", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Edit",
      }),
    );

    // This meeting is stored as Retirement.
    expect(
      screen.getByRole("checkbox", { name: "Retirement" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("checkbox", { name: "Group Health" }),
    ).toHaveAttribute("aria-checked", "false");
  });
});

describe("Post-save duplicate flow", () => {
  /** Create a meeting, then open the duplicate prompt from the success dialog. */
  async function openDuplicatePrompt(user: ReturnType<typeof userEvent.setup>) {
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await createMeeting(user);
    await user.click(screen.getByRole("button", { name: "Yes, duplicate" }));
  }

  it("closes without duplicating when No is chosen", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await createMeeting(user);

    await user.click(screen.getByRole("button", { name: "No" }));

    expect(screen.queryByText("Meeting Created")).not.toBeInTheDocument();
    expect(postCalls()).toHaveLength(1);
    expect(mocks.refreshMeetings).toHaveBeenCalledTimes(1);
  });

  it("asks what to change, naming the plan the duplicate is for", async () => {
    const user = userEvent.setup();
    await openDuplicatePrompt(user);
    const dialog = screen.getByRole("dialog");

    expect(
      within(dialog).getByText(
        "What would you like to change for this duplicated meeting for Acme Corp?",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Select all that apply. Everything else will be copied from the original meeting.",
      ),
    ).toBeInTheDocument();
    // The five offered changes, in the order the prompt lists them.
    for (const label of [
      "Date and/or time",
      "Location / URL",
      "Language",
      "Meeting topic",
      "Meeting format (Online or In Person)",
    ]) {
      expect(within(dialog).getByText(label)).toBeInTheDocument();
    }
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(5);
    // Nothing is ticked yet.
    for (const box of within(dialog).getAllByRole("checkbox")) {
      expect(box).toHaveAttribute("aria-checked", "false");
    }
    // The duplicate is two steps; choosing is the first.
    expect(within(dialog).getByTestId("duplicate-step")).toHaveTextContent(
      "Step 1 of 2",
    );
  });

  it("keeps Continue disabled until a change is chosen, and says why", async () => {
    const user = userEvent.setup();
    await openDuplicatePrompt(user);
    const dialog = screen.getByRole("dialog");
    const continueButton = within(dialog).getByTestId("duplicate-continue");

    expect(continueButton).toHaveAttribute("aria-disabled", "true");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();

    await user.click(continueButton);

    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Select at least one change to duplicate this meeting.",
    );
    // The prompt stayed put and nothing was sent.
    expect(within(dialog).getByText("Duplicate Meeting")).toBeInTheDocument();
    expect(postCalls()).toHaveLength(1);

    await user.click(within(dialog).getByTestId("duplicate-change-language"));
    expect(continueButton).toHaveAttribute("aria-disabled", "false");
    // Choosing a change clears the warning.
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows only the chosen sections on the duplicate form", async () => {
    const user = userEvent.setup();
    await openDuplicatePrompt(user);
    const dialog = screen.getByRole("dialog");

    await user.click(within(dialog).getByTestId("duplicate-change-language"));
    await user.click(within(dialog).getByTestId("duplicate-continue"));

    // The duplicate is already complete — the receipt shows what is copied,
    // including the meeting's language.
    const receipt = within(dialog).getByText("Meeting Type:").closest(
      "div",
    ) as HTMLElement;
    expect(within(receipt).getByText("1.5 hours")).toBeInTheDocument();
    expect(within(receipt).getByText("Acme Corp")).toBeInTheDocument();
    expect(within(receipt).getByText("Language:")).toBeInTheDocument();
    expect(within(receipt).getByText("English")).toBeInTheDocument();
    // And the counter moves on to the second (last) step.
    expect(screen.getByTestId("duplicate-step")).toHaveTextContent(
      "Step 2 of 2",
    );

    // Language is the only editable section: nothing else is on screen.
    expect(screen.getByText("Language", { selector: "label" })).toBeInTheDocument();
    expect(
      screen.queryByText("Start Time", { selector: "label" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Meeting Link", { selector: "label" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Enter custom meeting type"),
    ).not.toBeInTheDocument();
  });

  it("creates the duplicate with everything else inherited", async () => {
    const user = userEvent.setup();
    await openDuplicatePrompt(user);
    const dialog = screen.getByRole("dialog");

    await user.click(within(dialog).getByTestId("duplicate-change-language"));
    await user.click(within(dialog).getByTestId("duplicate-continue"));

    fireEvent.change(selectNear(/^Language/), { target: { value: "Spanish" } });
    await user.click(screen.getByRole("button", { name: "Create Duplicate" }));

    await waitFor(() => expect(postCalls()).toHaveLength(2));
    const [, init] = postCalls()[1];
    expect(JSON.parse(init.body)).toMatchObject({
      meetingType: "Open Enrollment",
      clientId: "plan-1",
      date: "2027-05-10",
      time: "13:30",
      endTime: "15:00",
      duration: "1.5 hours",
      format: "Virtual",
      platform: "Zoom",
      meetingLink: "https://zoom.us/j/123",
      language: "Spanish",
      status: "Upcoming",
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Meeting duplicated successfully!",
    );
    expect(screen.queryByText("Duplicate Meeting")).not.toBeInTheDocument();
    expect(mocks.refreshMeetings).toHaveBeenCalledTimes(2);
  });

  it("returns to the choices with Back, keeping what was ticked", async () => {
    const user = userEvent.setup();
    await openDuplicatePrompt(user);
    const dialog = screen.getByRole("dialog");

    await user.click(within(dialog).getByTestId("duplicate-change-language"));
    await user.click(within(dialog).getByTestId("duplicate-continue"));
    expect(screen.getByText("Duplicate Meeting")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(
      screen.getByText(
        "What would you like to change for this duplicated meeting for Acme Corp?",
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId("duplicate-step")).toHaveTextContent(
      "Step 1 of 2",
    );
    expect(screen.getByTestId("duplicate-change-language")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByTestId("duplicate-continue")).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  });

  it("cancels without creating anything and leaves the original alone", async () => {
    const user = userEvent.setup();
    await openDuplicatePrompt(user);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByText("Duplicate Meeting")).not.toBeInTheDocument();
    expect(screen.queryByText("Meeting Created")).not.toBeInTheDocument();
    // Only the original create was sent — no publish, no update.
    expect(postCalls()).toHaveLength(1);
    expect(
      mocks.fetch.mock.calls.filter(([, init]) => init?.method === "PUT"),
    ).toHaveLength(0);
    expect(mocks.refreshMeetings).toHaveBeenCalledTimes(1);
  });

  it("starts the next duplicate with every box clear again", async () => {
    const user = userEvent.setup();
    await openDuplicatePrompt(user);

    await user.click(screen.getByTestId("duplicate-change-location"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    // A fresh duplicate prompt must not remember the previous choices.
    await openSchedule(user);
    await pickDate(user);
    await user.type(screen.getByPlaceholderText("e.g. 1:30pm"), "1:30pm");
    await user.type(screen.getByPlaceholderText("e.g. 2:00pm"), "3:00pm");
    fireEvent.change(selectNear(/^Format/), { target: { value: "Virtual" } });
    fireEvent.change(selectNear(/^Platform/), { target: { value: "Zoom" } });
    await user.type(screen.getByPlaceholderText("https://"), "https://zoom.us/j/777");
    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));
    await screen.findByText("Meeting Created");
    await user.click(screen.getByRole("button", { name: "Yes, duplicate" }));

    expect(screen.getByTestId("duplicate-change-location")).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByTestId("duplicate-continue")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});

describe("Meetings page edge cases", () => {
  it("submits a custom meeting type by its typed name", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);
    await pickDate(user);
    await user.type(screen.getByPlaceholderText("e.g. 1:30pm"), "1:30pm");
    await user.type(screen.getByPlaceholderText("e.g. 2:00pm"), "3:00pm");
    fireEvent.change(selectNear(/^Format/), { target: { value: "Virtual" } });
    fireEvent.change(selectNear(/^Platform/), { target: { value: "Zoom" } });
    await user.type(screen.getByPlaceholderText("https://"), "https://zoom.us/j/9");
    fireEvent.change(selectNear(/^Meeting Type/), {
      target: { value: "Custom" },
    });
    await user.type(
      screen.getByPlaceholderText("Enter custom meeting type"),
      "Fireside",
    );

    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));

    await waitFor(() => expect(postCalls()).toHaveLength(1));
    expect(JSON.parse(postCalls()[0][1].body)).toMatchObject({
      meetingType: "Fireside",
      customMeetingType: "Fireside",
    });
  });

  it("requires and sends a custom platform for Other", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await fillRequiredVirtualMeeting(user);
    fireEvent.change(selectNear(/^Platform/), { target: { value: "Other" } });

    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Please fill in all required fields",
    );
    expect(postCalls()).toHaveLength(0);

    await user.type(
      screen.getByPlaceholderText("Enter platform name"),
      "Webex",
    );
    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));

    await waitFor(() => expect(postCalls()).toHaveLength(1));
    expect(JSON.parse(postCalls()[0][1].body)).toMatchObject({
      platform: "Other",
      customPlatform: "Webex",
    });
  });

  it("requires an address for In-Person and sends the address parts", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);
    await pickDate(user);
    await user.type(screen.getByPlaceholderText("e.g. 1:30pm"), "1:30pm");
    await user.type(screen.getByPlaceholderText("e.g. 2:00pm"), "3:00pm");
    fireEvent.change(selectNear(/^Format/), { target: { value: "In-Person" } });

    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Please fill in all required fields",
    );

    await user.click(screen.getByRole("button", { name: "select-address" }));
    await user.click(screen.getByRole("button", { name: "Schedule Meeting" }));

    await waitFor(() => expect(postCalls()).toHaveLength(1));
    expect(JSON.parse(postCalls()[0][1].body)).toMatchObject({
      format: "In-Person",
      address: "123 Main St",
      city: "Austin",
      state: "TX",
      zip: "78701",
    });
  });

  it("keeps the previous date when the date picker is cancelled", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);
    await pickDate(user);

    await user.click(screen.getByRole("button", { name: /May 10/ }));
    await user.click(screen.getAllByRole("button", { name: "Cancel" })[0]);

    expect(screen.getByRole("button", { name: /May 10/ })).toBeInTheDocument();
  });

  it("parses compact typed times and restores an invalid value on blur", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    const start = screen.getByPlaceholderText("e.g. 1:30pm");
    await user.type(start, "2pm");

    expect(screen.getByPlaceholderText("e.g. 2:00pm")).toBeEnabled();
    expect(start).toHaveValue("2pm");

    await user.clear(start);
    await user.type(start, "nonsense");
    fireEvent.blur(start);

    expect(start).toHaveValue("2:00pm");
  });

  it("limits the end-time list to later slots and shows each duration", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    await user.type(screen.getByPlaceholderText("e.g. 1:30pm"), "1:30pm");
    // Close the start-time popover before opening the end-time one.
    await user.click(screen.getByRole("button", { name: "Pick start time" }));
    await user.click(screen.getByRole("button", { name: "Pick end time" }));

    expect(screen.queryByRole("button", { name: /^1:00pm/ })).not.toBeInTheDocument();
    const firstSlot = screen.getByRole("button", { name: /^1:45pm/ });
    expect(within(firstSlot).getByText("(15 minutes)")).toBeInTheDocument();
  });

  it("autofills the description and tracks its length", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await openSchedule(user);

    fireEvent.change(selectNear(/^Meeting Type/), {
      target: { value: "Understanding Your Benefits" },
    });

    expect(screen.getByPlaceholderText(DEFAULT_DESCRIPTION)).toHaveValue(
      "Get a clear overview of your benefits.",
    );
    expect(
      screen.getByText("Get a clear overview of your benefits.".length + "/180"),
    ).toBeInTheDocument();

    fireEvent.change(selectNear(/^Meeting Type/), {
      target: { value: "Custom" },
    });
    expect(screen.getByPlaceholderText(DEFAULT_DESCRIPTION)).toHaveValue("");
    expect(screen.getByText("0/180")).toBeInTheDocument();
  });

  it("hides Save as Draft while editing", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Edit",
      }),
    );

    expect(screen.queryByRole("button", { name: "Save as Draft" })).not.toBeInTheDocument();
  });

  it("shows a deleting overlay while the delete request is pending", async () => {
    const user = userEvent.setup();
    let resolveDelete: (value: any) => void = () => {};
    mocks.fetch.mockImplementation((url: string, init?: any) => {
      if (init?.method === "DELETE") {
        return new Promise((resolve) => {
          resolveDelete = resolve;
        });
      }
      return Promise.resolve(jsonResponse({ success: true }));
    });
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(
      within(cardFor("Open Enrollment Session")).getByRole("button", {
        name: "Delete",
      }),
    );
    await user.click(
      within(screen.getByTestId("confirm-dialog")).getByRole("button", {
        name: "Delete",
      }),
    );

    expect(await screen.findByText("Deleting...")).toBeInTheDocument();

    await act(async () => {
      resolveDelete(jsonResponse({ success: true }));
    });
    await waitFor(() => expect(mocks.refreshMeetings).toHaveBeenCalled());
  });

  it("accepts a clientId deep link alias", async () => {
    mocks.getLastPlanId.mockReturnValue(null);
    mocks.resolveStickyPlanId.mockReturnValue(null);
    mocks.searchParams = new URLSearchParams("clientId=plan-2");

    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId("plan-search-bar")).toHaveAttribute(
        "data-value",
        "plan-2",
      ),
    );
  });

  it("does nothing (and shows no loader) when the same plan is selected", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");

    await user.click(screen.getByRole("button", { name: "select-Acme Corp" }));

    expect(screen.queryByTestId("plan-loading")).not.toBeInTheDocument();
  });

  it("leaves the picker empty for an unknown planId", async () => {
    mocks.getLastPlanId.mockReturnValue(null);
    mocks.resolveStickyPlanId.mockReturnValue(null);
    mocks.searchParams = new URLSearchParams("planId=missing");

    renderPage();

    expect(screen.getByTestId("plan-search-bar")).toHaveAttribute(
      "data-value",
      "",
    );
    expect(screen.queryByRole("button", { name: /Add Meeting/ })).not.toBeInTheDocument();
  });

  it("forwards the drawer duplicate action into the same prompt", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Open Enrollment Session");
    await user.click(screen.getByRole("button", { name: "Calendar" }));
    await user.click(screen.getByRole("button", { name: "calendar-select-day" }));

    await user.click(screen.getByRole("button", { name: "drawer-duplicate" }));

    expect(screen.queryByText("Schedule a Meeting")).not.toBeInTheDocument();
    expect(screen.getByTestId("duplicate-step")).toHaveTextContent("Step 1 of 2");
    // No slot warning on open (nor when the duplicate is created).
    expect(mocks.toastWarning).not.toHaveBeenCalled();
  });

  it("renders the no-link, TBA, and hybrid-link branches", async () => {
    const base = { ...MEETINGS[0], client: "Acme Corp", clientId: "plan-1" };
    mocks.meetingsData = {
      data: [
        {
          ...base,
          id: "v-1",
          meeting: "Virtual No Link",
          format: "Virtual",
          meetingLink: undefined,
        },
        {
          ...base,
          id: "v-2",
          meeting: "In Person TBA",
          format: "In-Person",
          meetingLink: undefined,
          address: undefined,
          city: undefined,
          state: undefined,
        },
        {
          ...base,
          id: "v-3",
          meeting: "Hybrid Link",
          format: "Virtual & In-Person",
          meetingLink: "https://hybrid.example",
        },
      ],
    };
    renderPage();

    expect(await screen.findByText("Virtual No Link")).toBeInTheDocument();
    expect(within(cardFor("Virtual No Link")).getByText("No link")).toBeInTheDocument();
    expect(within(cardFor("In Person TBA")).getByText("TBA")).toBeInTheDocument();
    expect(
      within(cardFor("Hybrid Link")).getByRole("link", { name: /View link/ }),
    ).toHaveAttribute("href", "https://hybrid.example");
  });

  it("prints an in-person meeting's street when it carries no city or state", async () => {
    const base = { ...MEETINGS[0], client: "Acme Corp", clientId: "plan-1" };
    mocks.meetingsData = {
      data: [
        {
          ...base,
          id: "v-street",
          meeting: "In Person Street Only",
          format: "In-Person",
          // A location typed by hand: the dialog only requires the address, and
          // city / state ride along from the autocomplete.
          address: "500 Congress Ave",
          city: "",
          state: "",
        },
        {
          ...base,
          id: "v-city",
          meeting: "In Person Half Region",
          format: "In-Person",
          address: "1 Main St",
          city: "Austin",
          state: "",
        },
      ],
    };
    renderPage();

    expect(await screen.findByText("In Person Street Only")).toBeInTheDocument();

    // The street shows instead of the bare ", " that `${city}, ${state}` printed.
    const streetCard = cardFor("In Person Street Only");
    expect(within(streetCard).getByText("500 Congress Ave").textContent).toBe(
      "500 Congress Ave",
    );

    // A partial region names what it has rather than a trailing comma.
    expect(
      within(cardFor("In Person Half Region")).getByText("Austin"),
    ).toBeInTheDocument();
  });

  it("names the Virtual format 'Online' without touching the stored value", async () => {
    const user = userEvent.setup();
    mocks.meetingsData = {
      data: [
        // No platform, so the card prints the format itself.
        { ...MEETINGS[0], id: "on-1", meeting: "Online Session", platform: undefined },
      ],
    };
    renderPage();
    await screen.findByText("Online Session");

    expect(
      within(cardFor("Online Session")).getByText("Online"),
    ).toBeInTheDocument();

    // The picker OFFERS the new wording, but keeps the values the API and the
    // stored meetings already use.
    await openSchedule(user);
    const format = selectNear(/^Format/);
    expect(Array.from(format.options).map((option) => option.textContent)).toEqual([
      "Online",
      "In-Person",
      "Online & In-Person",
    ]);
    expect(Array.from(format.options).map((option) => option.value)).toEqual([
      "Virtual",
      "In-Person",
      "Virtual & In-Person",
    ]);
  });

  it("maps Completed and Cancelled statuses to Past", async () => {
    mocks.searchParams = new URLSearchParams("status=Past");
    mocks.meetingsData = {
      data: [
        { ...MEETINGS[0], id: "c-1", meeting: "Completed Meeting", status: "Completed" },
        { ...MEETINGS[0], id: "c-2", meeting: "Cancelled Meeting", status: "Cancelled" },
      ],
    };
    renderPage();

    expect(await screen.findByText("Completed Meeting")).toBeInTheDocument();
    expect(
      within(cardFor("Completed Meeting")).getByText("Past"),
    ).toBeInTheDocument();
    expect(
      within(cardFor("Cancelled Meeting")).getByText("Past"),
    ).toBeInTheDocument();
  });
});
