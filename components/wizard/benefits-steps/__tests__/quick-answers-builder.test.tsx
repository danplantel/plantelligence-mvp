import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MOVEMENT_TOAST_DURATION,
  QuickAnswersBuilder,
  demoteFeaturedCard,
  reorderFeaturedCards,
} from "../quick-answers-builder";
import type { BoardPayload } from "../quick-answers-builder";
import { SAVE_STATUS_TOAST_ID } from "@/components/layout/save-status-toast";

const toastSuccess = vi.hoisted(() => vi.fn());
const toastLoading = vi.hoisted(() => vi.fn());

vi.mock("sonner", () => ({
  toast: {
    success: toastSuccess,
    loading: toastLoading,
    error: vi.fn(),
    warning: vi.fn(),
    message: vi.fn(),
    dismiss: vi.fn(),
  },
}));

const TITLES: Record<string, string> = {
  "t-1": "Contribution limits",
  "t-2": "Catch-up contributions",
  "t-9": "Social Security",
  "f-1": "Featured One",
  "f-2": "Featured Two",
  "f-3": "Featured Three",
  "f-4": "Featured Four",
  "f-5": "Featured Five",
  "f-6": "Featured Six",
  "f-7": "Featured Seven",
  "f-8": "Featured Eight",
  "f-9": "Featured Nine",
};

interface PendingPut {
  body: {
    location: string;
    groups: { id?: string; name: string; sortOrder: number }[];
    placements: {
      topicId: string;
      displayMode: "featured" | "quick_answers" | "hidden";
      groupId?: string | null;
      sortOrder: number;
    }[];
  };
  respond: (board: BoardPayload) => void;
}

/** The board the server would return after applying one PUT body. */
function boardFromBody(body: PendingPut["body"]): BoardPayload {
  const groups = body.groups
    .filter((group) => group.id)
    .map((group) => ({
      id: group.id as string,
      name: group.name,
      sortOrder: group.sortOrder,
      topics: [] as BoardPayload["hidden"],
    }));

  const topicOf = (placement: PendingPut["body"]["placements"][number]) => ({
    topicId: placement.topicId,
    placementId: `p-${placement.topicId}`,
    slug: `sys.${placement.topicId}`,
    location: "retirement" as const,
    displayMode: placement.displayMode,
    title: TITLES[placement.topicId] ?? placement.topicId,
    bodyBlocks: [],
    tags: [],
    isActionHub: false,
    groupId: placement.groupId ?? null,
    sortOrder: placement.sortOrder,
  });

  const featured: BoardPayload["featured"] = [];
  const hidden: BoardPayload["hidden"] = [];

  for (const placement of body.placements) {
    const topic = topicOf(placement);
    if (placement.displayMode === "featured") featured.push(topic);
    else if (placement.displayMode === "hidden") hidden.push(topic);
    else {
      const group = groups.find((entry) => entry.id === placement.groupId);
      if (group) group.topics.push(topic);
      else if (placement.groupId) hidden.push(topic);
      else {
        // A Quick Answer in no group is served under the board's virtual group.
        let ungrouped = groups.find((entry) => entry.id === "__ungrouped__");
        if (!ungrouped) {
          ungrouped = {
            id: "__ungrouped__",
            name: "Questions",
            sortOrder: 0,
            topics: [],
          };
          groups.push(ungrouped);
        }
        ungrouped.topics.push(topic);
      }
    }
  }

  return { location: "retirement", featured, groups, hidden, featuredCap: 12 };
}

function hiddenTopic(topicId: string, sortOrder: number) {
  return {
    topicId,
    placementId: `p-${topicId}`,
    slug: `sys.${topicId}`,
    location: "retirement" as const,
    displayMode: "hidden" as const,
    title: TITLES[topicId],
    bodyBlocks: [],
    tags: [],
    isActionHub: false,
    groupId: null,
    sortOrder,
  };
}

function featuredTopic(topicId: string, sortOrder: number) {
  return { ...hiddenTopic(topicId, sortOrder), displayMode: "featured" as const };
}

const INITIAL_BOARD: BoardPayload = {
  location: "retirement",
  featured: [],
  groups: [
    { id: "g-1", name: "Saving & Contributions", sortOrder: 0, topics: [] },
  ],
  hidden: [hiddenTopic("t-1", 0), hiddenTopic("t-2", 1)],
  featuredCap: 12,
};

function boardWithFeatured(count: number): BoardPayload {
  return {
    location: "retirement",
    featured: Array.from({ length: count }, (_, index) =>
      featuredTopic(`f-${index + 1}`, index),
    ),
    groups: [
      { id: "g-1", name: "Saving & Contributions", sortOrder: 0, topics: [] },
    ],
    hidden: [hiddenTopic("t-9", 0)],
    featuredCap: 12,
  };
}

/** Eight Featured cards: the page's nine tiles (Account Access + eight). */
const FULL_BOARD = boardWithFeatured(8);

/** One short of the limit, so a promotion still fits. */
const SEVEN_BOARD = boardWithFeatured(7);

/** A plan that somehow already carries one card too many. */
const OVERFULL_BOARD = boardWithFeatured(9);

/** One card that remembers the section it was promoted out of. */
const REMEMBERED_GROUP_BOARD: BoardPayload = {
  location: "retirement",
  featured: [{ ...featuredTopic("f-1", 0), groupId: "g-1" }],
  groups: [
    { id: "g-1", name: "Saving & Contributions", sortOrder: 0, topics: [] },
  ],
  hidden: [hiddenTopic("t-1", 0)],
  featuredCap: 12,
};

const jsonResponse = (body: unknown) =>
  ({ ok: true, json: async () => body }) as Response;

let pending: PendingPut[] = [];

function installFetch(board: BoardPayload = INITIAL_BOARD) {
  pending = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (!init || init.method !== "PUT") {
        return jsonResponse({ board, library: [] });
      }
      const body = JSON.parse(String(init.body)) as PendingPut["body"];
      return new Promise<Response>((resolve) => {
        pending.push({
          body,
          respond: (board) => resolve(jsonResponse({ board, library: [] })),
        });
      });
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("QuickAnswersBuilder — counters and confirmations", () => {
  it("counts the Featured cards above their list", async () => {
    // A plan id of its own: the board read is keyed by plan, and SWR would
    // otherwise serve the previous test's cached board within its dedupe window.
    installFetch(SEVEN_BOARD);
    render(<QuickAnswersBuilder planId="plan-count" location="retirement" />);

    expect(await screen.findByTestId("featured-card-count")).toHaveTextContent(
      "7/8",
    );
  });

  it("confirms a demotion immediately, with the board already moved", async () => {
    toastSuccess.mockClear();
    installFetch(REMEMBERED_GROUP_BOARD);
    render(<QuickAnswersBuilder planId="plan-toast" location="retirement" />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Move to Quick Answers" }),
    );
    // No section picker: the card carries the section it belongs to.
    expect(screen.queryByRole("dialog")).toBeNull();

    await waitFor(() => expect(pending).toHaveLength(1));
    // The card has ALREADY moved on screen (optimistic board), so the
    // confirmation is immediate rather than 3–4 s later, when the HTTP write
    // would have settled.
    expect(toastSuccess).toHaveBeenCalledWith(
      "Featured One moved to Quick Answers",
      {
        description: "It now sits in Saving & Contributions.",
        // Movement confirmations stay up twice as long and offer Undo as well.
        duration: MOVEMENT_TOAST_DURATION,
        cancel: { label: "Undo", onClick: expect.any(Function) },
        // The confirmation doubles as a jump link to the card's new row.
        action: { label: "View", onClick: expect.any(Function) },
      },
    );

    pending[0].respond(boardFromBody(pending[0].body));
    await waitFor(() => expect(pending).toHaveLength(1));
  });

  it("scrolls to the moved card's row from the confirmation's View action", async () => {
    toastSuccess.mockClear();
    // jsdom does not implement scrolling, so watch the call instead.
    const scrollIntoView = vi.fn();
    const originalScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;

    try {
      installFetch(REMEMBERED_GROUP_BOARD);
      const { container } = render(
        <QuickAnswersBuilder planId="plan-view-action" location="retirement" />,
      );

      fireEvent.click(
        await screen.findByRole("button", { name: "Move to Quick Answers" }),
      );

      await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
      const calls = toastSuccess.mock.calls;
      const options = calls[calls.length - 1]?.[1] as {
        action?: { label: string; onClick: () => void };
      };
      expect(options.action?.label).toBe("View");

      // The card has already landed in its section, so its row is on screen.
      await waitFor(() =>
        expect(
          container.querySelector('[data-qa-topic="f-1"]'),
        ).not.toBeNull(),
      );

      options.action?.onClick();
      expect(scrollIntoView).toHaveBeenCalled();

      pending[0].respond(boardFromBody(pending[0].body));
      await waitFor(() => expect(pending).toHaveLength(1));
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScroll;
    }
  });
});

/**
 * Section 7 edits only the grouped questions: the Featured cards are arranged in
 * Section 6's Card Layout, so the builder's own Featured list is left out there.
 */
describe("QuickAnswersBuilder — answers-only mode", () => {
  it("leaves the Featured Cards list out when only the questions are edited", async () => {
    installFetch(REMEMBERED_GROUP_BOARD);
    render(
      <QuickAnswersBuilder
        planId="plan-answers-only"
        location="retirement"
        mode="answers"
      />,
    );

    // The grouped questions are drawn…
    expect(
      await screen.findByText("Saving & Contributions"),
    ).toBeInTheDocument();
    // …and the Featured half — its list, counter and demote buttons — is not.
    expect(screen.queryByText("Featured Cards")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("featured-card-count"),
    ).not.toBeInTheDocument();
  });

  it("points a promotion's View action at the card's Card Layout row", async () => {
    toastSuccess.mockClear();
    // jsdom does not implement scrolling, so watch the call instead.
    const scrollIntoView = vi.fn();
    installFetch(SEVEN_BOARD);
    const { container } = render(
      <QuickAnswersBuilder
        planId="plan-promote-view"
        location="retirement"
        mode="answers"
      />,
    );

    // Promote the hidden question from its own row.
    const hiddenRow = await waitFor(() => {
      const found = container.querySelector<HTMLElement>(
        '[data-qa-topic="t-9"]',
      );
      if (!found) throw new Error("no hidden row");
      return found;
    });
    fireEvent.change(within(hiddenRow).getByRole("combobox"), {
      target: { value: "featured" },
    });

    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    const calls = toastSuccess.mock.calls;
    const options = calls[calls.length - 1]?.[1] as {
      action?: { label: string; onClick: () => void };
    };
    expect(options.action?.label).toBe("View");

    // Section 6's Card Layout draws the promoted card now — this builder no
    // longer lists it — so its row is the node the action brings into view.
    const layoutRow = document.createElement("div");
    layoutRow.setAttribute("data-help-layout-card", "t-9");
    layoutRow.scrollIntoView = scrollIntoView;
    document.body.appendChild(layoutRow);

    options.action?.onClick();
    expect(scrollIntoView).toHaveBeenCalled();

    layoutRow.remove();
    pending[0]?.respond(boardFromBody(pending[0].body));
    await waitFor(() => expect(pending).toHaveLength(1));
  });
});

/**
 * Card Layout's "Move to Quick Answers" is the builder's own move: the same board
 * write, the same optimistic cache, one behaviour instead of two.
 */
describe("QuickAnswersBuilder — demoting a Featured card", () => {
  it("moves the card into the chosen section through the board endpoint", async () => {
    installFetch();
    const onBoardChange = vi.fn();

    const save = demoteFeaturedCard({
      // Its own plan id: the optimistic cache write is keyed by plan, and this
      // must not seed the board another test reads.
      planId: "plan-demote",
      location: "retirement",
      board: REMEMBERED_GROUP_BOARD,
      topicId: "f-1",
      groupId: "g-1",
      onBoardChange,
    });

    await waitFor(() => expect(pending).toHaveLength(1));
    const body = pending[0].body;
    expect(
      body.placements.find((placement) => placement.topicId === "f-1"),
    ).toMatchObject({
      displayMode: "quick_answers",
      groupId: "g-1",
      sortOrder: 0,
    });
    // Nothing is left on the grid.
    expect(
      body.placements.some((placement) => placement.displayMode === "featured"),
    ).toBe(false);

    pending[0].respond(boardFromBody(body));
    await save;

    // OPTIMISTIC first, then the reconciled board — both handed to the page.
    const optimistic = onBoardChange.mock.calls[0][0] as BoardPayload;
    expect(optimistic.featured).toHaveLength(0);
    expect(optimistic.groups[0].topics.map((topic) => topic.topicId)).toEqual([
      "f-1",
    ]);
  });
});

/**
 * Assigning a hidden topic to a section must stick.
 *
 * Each save sends the WHOLE board, so two quick moves used to race: whichever
 * response landed last won, and the older board put the first topic back into
 * "Hidden from participants". Saves are now serialized and the newest snapshot
 * is the only one applied.
 */
describe("QuickAnswersBuilder — hidden topics", () => {
  it("keeps a restored topic in its section when two moves happen quickly", async () => {
    installFetch();
    const onBoardChange = vi.fn();

    render(
      <QuickAnswersBuilder
        planId="plan-1"
        location="retirement"
        onBoardChange={onBoardChange}
      />,
    );

    const firstSelect = await screen.findByLabelText("Restore Contribution limits");
    fireEvent.change(firstSelect, { target: { value: "g-1" } });

    // The portal page renders the questions from the BENEFIT payload, so the
    // builder hands it the new board before the request settles.
    expect(onBoardChange).toHaveBeenCalled();
    const firstBoard = onBoardChange.mock.calls.at(-1)?.[0] as BoardPayload;
    expect(firstBoard.hidden.map((topic) => topic.topicId)).toEqual(["t-2"]);
    expect(firstBoard.groups[0].topics.map((topic) => topic.topicId)).toEqual([
      "t-1",
    ]);

    // OPTIMISTIC: the row is in its section before the request even settles.
    const optimisticGroup = await screen.findByTestId("quick-answers-group");
    await waitFor(() =>
      expect(
        within(optimisticGroup).getByText("Contribution limits"),
      ).toBeInTheDocument(),
    );

    await waitFor(() => expect(pending).toHaveLength(1));

    // A second move while the first save is still in flight. It must NOT reach
    // the server yet: the saves are queued in the order the advisor made them.
    fireEvent.change(screen.getByLabelText("Restore Catch-up contributions"), {
      target: { value: "g-1" },
    });
    expect(pending).toHaveLength(1);

    // The first response is now stale (a newer board supersedes it) and is
    // ignored; the queued save goes out with both topics in the group.
    pending[0].respond(boardFromBody(pending[0].body));
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(
      pending[1].body.placements.filter(
        (placement) => placement.displayMode === "quick_answers",
      ),
    ).toHaveLength(2);

    pending[1].respond(boardFromBody(pending[1].body));

    // Both topics end up in the section, and nothing is left hidden.
    const group = await screen.findByTestId("quick-answers-group");
    await waitFor(() =>
      expect(within(group).getAllByRole("combobox")).toHaveLength(2),
    );
    expect(within(group).getByText("Contribution limits")).toBeInTheDocument();
    expect(
      within(group).getByText("Catch-up contributions"),
    ).toBeInTheDocument();
    // The hidden list is empty in the draft. (Its last row may still be on screen
    // for the length of its exit animation, which is the animation we want.)
    expect(screen.getByText(/Nothing is hidden/i)).toBeInTheDocument();
  });
});

/**
 * The page holds NINE cards: the Account Access card's primary row, then two rows
 * of four — so eight Featured questions fill it. Promoting a question into a full
 * grid is a trade-off, so the builder stops and asks which card gives way, and
 * writes nothing until the advisor answers.
 */
describe("QuickAnswersBuilder — Featured is full", () => {
  it("asks which card to demote instead of promoting a ninth", async () => {
    installFetch(FULL_BOARD);
    const onBoardChange = vi.fn();

    // A distinct plan id gives this case its own SWR key: the builder reads one
    // board key per plan, and the earlier suite already populated `plan-1`'s.
    render(
      <QuickAnswersBuilder
        planId="plan-ninth"
        location="retirement"
        onBoardChange={onBoardChange}
      />,
    );

    fireEvent.change(await screen.findByLabelText("Restore Social Security"), {
      target: { value: "featured" },
    });

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Featured is full");
    // The portal's Editing Panel is `fixed z-[51]`, above the app's dialog tier,
    // so the dialog AND its scrim have to be raised past it (and past the chat
    // pill at z-[60] / the published pop-up at z-[100]) or it opens underneath.
    expect(dialog.className).toContain("z-[110]");
    expect(document.querySelectorAll('[class*="z-[110]"]')).toHaveLength(2);
    // It names the card waiting to come in, and every card that could give way.
    expect(dialog).toHaveTextContent("Social Security");
    expect(
      within(dialog).getByRole("button", {
        name: "Move Featured One to Quick Answers",
      }),
    ).toBeInTheDocument();
    // Nothing was saved and the page beside the panel is untouched.
    expect(pending).toHaveLength(0);
    expect(onBoardChange).not.toHaveBeenCalled();

    // Cancel closes it and leaves the question where it was.
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(pending).toHaveLength(0);
    expect(screen.getByLabelText("Restore Social Security")).toHaveValue(
      "hidden",
    );
  });

  it("sends one board write when a featured card gives way", async () => {
    installFetch(FULL_BOARD);

    render(<QuickAnswersBuilder planId="plan-swap" location="retirement" />);

    fireEvent.change(await screen.findByLabelText("Restore Social Security"), {
      target: { value: "featured" },
    });

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Move Featured One to Quick Answers",
      }),
    );

    // ONE write, and the grid still holds exactly eight Featured cards.
    await waitFor(() => expect(pending).toHaveLength(1));
    const { placements } = pending[0].body;
    const featuredIds = placements
      .filter((placement) => placement.displayMode === "featured")
      .map((placement) => placement.topicId);
    expect(featuredIds).toHaveLength(8);
    expect(featuredIds).toContain("t-9");
    expect(featuredIds).not.toContain("f-1");

    // The card that gave way becomes a Quick Answer in a real section — never
    // "Questions (ungrouped)", which reads as a stray group on the page.
    const demoted = placements.find((placement) => placement.topicId === "f-1");
    expect(demoted?.displayMode).toBe("quick_answers");
    expect(demoted?.groupId).toBe("g-1");

    pending[0].respond(boardFromBody(pending[0].body));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // The grid swapped: the promoted card is Featured, the one that gave way is a
    // Quick Answer (its row now carries the group select, not a demote button).
    expect(await screen.findByText("Social Security")).toBeInTheDocument();
    expect(
      await screen.findByLabelText("Move Featured One"),
    ).toBeInTheDocument();
  });

  it("promotes straight away while a card still fits", async () => {
    installFetch(SEVEN_BOARD);

    render(<QuickAnswersBuilder planId="plan-eighth" location="retirement" />);

    fireEvent.change(await screen.findByLabelText("Restore Social Security"), {
      target: { value: "featured" },
    });

    // Seven featured + this one is the eighth: no dialog, no trade-off.
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      pending[0].body.placements.filter(
        (placement) => placement.displayMode === "featured",
      ),
    ).toHaveLength(8);
  });

  it("brings a plan that is already over the limit back to eight", async () => {
    installFetch(OVERFULL_BOARD);

    render(<QuickAnswersBuilder planId="plan-overfull" location="retirement" />);

    fireEvent.change(await screen.findByLabelText("Restore Social Security"), {
      target: { value: "featured" },
    });

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Move Featured One to Quick Answers",
      }),
    );

    await waitFor(() => expect(pending).toHaveLength(1));
    const { placements } = pending[0].body;
    expect(
      placements.filter((placement) => placement.displayMode === "featured"),
    ).toHaveLength(8);
    // The extra card is a Quick Answer, not dropped from the plan.
    expect(
      placements.filter((placement) => placement.displayMode === "quick_answers")
        .length,
    ).toBe(2);
  });
});

/**
 * A card that was promoted OUT of a section still belongs to it — and a shipped
 * Featured card now carries its own category too. Demoting it returns it there
 * straight away: there is no "Choose a section" picker to answer.
 */
describe("QuickAnswersBuilder — demoting a card", () => {
  it("sends the card straight to the section it remembers, with no section picker", async () => {
    installFetch(REMEMBERED_GROUP_BOARD);

    render(<QuickAnswersBuilder planId="plan-remember" location="retirement" />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Move to Quick Answers" }),
    );

    // Nothing to answer: no dialog, and the write is already in flight.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Choose a section")).toBeNull();

    await waitFor(() => expect(pending).toHaveLength(1));
    const demoted = pending[0].body.placements.find(
      (placement) => placement.topicId === "f-1",
    );
    expect(demoted?.displayMode).toBe("quick_answers");
    expect(demoted?.groupId).toBe("g-1");
    // It is in the group, so nothing is left floating in "Questions".
    expect(
      pending[0].body.placements.filter(
        (placement) =>
          placement.displayMode === "quick_answers" && !placement.groupId,
      ),
    ).toHaveLength(0);

    pending[0].respond(boardFromBody(pending[0].body));
    // The row lands inside the group card, not in a separate ungrouped list.
    const group = await screen.findByTestId("quick-answers-group");
    expect(within(group).getByText("Featured One")).toBeInTheDocument();
  });

  it("falls back to the first real section for a card that remembers none", async () => {
    // A legacy Featured placement seeded before cards carried a category.
    installFetch({
      ...REMEMBERED_GROUP_BOARD,
      featured: [{ ...featuredTopic("f-1", 0), groupId: null }],
    });

    render(
      <QuickAnswersBuilder planId="plan-legacy-demote" location="retirement" />,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Move to Quick Answers" }),
    );

    await waitFor(() => expect(pending).toHaveLength(1));
    const demoted = pending[0].body.placements.find(
      (placement) => placement.topicId === "f-1",
    );
    expect(demoted?.displayMode).toBe("quick_answers");
    // Never the ungrouped "Questions" list: a real section instead.
    expect(demoted?.groupId).toBe("g-1");
  });
});

/**
 * The Featured list is a read-out: which cards are Featured and in what order is
 * arranged in Section 6's Card Layout, so the only action left on a row is sending
 * it back down.
 */
describe("QuickAnswersBuilder — Featured cards list", () => {
  it("labels the list and leaves only the demote action", async () => {
    installFetch(FULL_BOARD);

    render(<QuickAnswersBuilder planId="plan-featured" location="retirement" />);

    await screen.findByText("Featured Cards");
    // No reordering here any more.
    expect(
      screen.queryByRole("button", { name: "Move Featured One up" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Move Featured One down" }),
    ).toBeNull();
    // The one action that stays.
    expect(
      screen.getAllByRole("button", { name: "Move to Quick Answers" }),
    ).toHaveLength(8);
  });

  it("writes a new Featured order to the board", async () => {
    installFetch(FULL_BOARD);

    const orderedTopicIds = [
      "f-3",
      "f-1",
      "f-2",
      "f-4",
      "f-5",
      "f-6",
      "f-7",
      "f-8",
    ];
    const onBoardChange = vi.fn();
    const done = reorderFeaturedCards({
      planId: "plan-order",
      location: "retirement",
      board: FULL_BOARD,
      orderedTopicIds,
      onBoardChange,
    });

    // INSTANT: the page beside the panel gets the new order before the PUT settles.
    expect(onBoardChange).toHaveBeenCalled();
    const optimistic = onBoardChange.mock.calls[0][0] as BoardPayload;
    expect(optimistic.featured.slice(0, 3).map((topic) => topic.topicId)).toEqual([
      "f-3",
      "f-1",
      "f-2",
    ]);

    await waitFor(() => expect(pending).toHaveLength(1));
    const featuredIds = pending[0].body.placements
      .filter((placement) => placement.displayMode === "featured")
      .map((placement) => placement.topicId);
    expect(featuredIds.slice(0, 3)).toEqual(["f-3", "f-1", "f-2"]);
    // Every featured card is still there — a reorder never drops one.
    expect(featuredIds).toHaveLength(8);

    pending[0].respond({ ...FULL_BOARD, featured: [] });
    await done;
    // …and once more with the board the server reconciled.
    expect(onBoardChange).toHaveBeenCalledTimes(2);
  });
});

/**
 * Create/Edit Benefit turns topic-copy editing OFF.
 *
 * The benefit panel arranges the questions — groups, order, promote/demote,
 * hide/restore — but a topic's own copy (title, answer, steps, media) is edited
 * from the Employee Resources page, which is why the "Edit Topic" control is a
 * per-host switch rather than something deleted from the component.
 */
describe("QuickAnswersBuilder — topic copy editing", () => {
  it("draws no Edit Topic control when the host does not allow it", async () => {
    installFetch(SEVEN_BOARD);
    render(
      <QuickAnswersBuilder
        planId="plan-no-topic-edit"
        location="retirement"
        mode="answers"
        allowTopicEditing={false}
      />,
    );

    // The question rows are on screen…
    expect(await screen.findByText("Social Security")).toBeInTheDocument();
    // …with no way to rewrite one of them…
    expect(screen.queryAllByLabelText(/^Edit Topic for/)).toHaveLength(0);
    // …while the structural control on the same row is still offered.
    expect(screen.getAllByLabelText(/^Restore /).length).toBeGreaterThan(0);
  });

  it("still offers Edit Topic by default (Employee Resources)", async () => {
    installFetch(SEVEN_BOARD);
    render(
      <QuickAnswersBuilder
        planId="plan-topic-edit"
        location="retirement"
        mode="answers"
      />,
    );

    expect(await screen.findByText("Social Security")).toBeInTheDocument();
    expect(screen.getAllByLabelText(/^Edit Topic for/).length).toBeGreaterThan(
      0,
    );
  });
});

/**
 * Create/Edit Benefit also freezes the CATEGORIES: the sections a question sits
 * in ("Saving & Contributions", "Investments"…) come from the shared library, so
 * the panel cannot add, rename or reorder one — nor move a question into a
 * different one. Promoting a question to a Featured card stays available.
 */
describe("QuickAnswersBuilder — categories frozen", () => {
  const boardWithGroupedQuestion: BoardPayload = {
    location: "retirement",
    featured: [],
    groups: [
      {
        id: "g-1",
        name: "Saving & Contributions",
        sortOrder: 0,
        topics: [
          {
            ...hiddenTopic("t-1", 0),
            displayMode: "quick_answers" as const,
            groupId: "g-1",
          },
        ],
      },
      { id: "g-2", name: "Investments", sortOrder: 1, topics: [] },
    ],
    hidden: [hiddenTopic("t-9", 0)],
    featuredCap: 12,
  };

  it("replaces the category picker with a Hide toggle and a Featured Card button", async () => {
    installFetch(boardWithGroupedQuestion);
    render(
      <QuickAnswersBuilder
        planId="plan-frozen-groups"
        location="retirement"
        mode="answers"
        allowTopicEditing={false}
        allowGroupEditing={false}
      />,
    );

    // The question is visible by default, so the toggle reads as pressed…
    const hide = await screen.findByLabelText("Hide Contribution limits");
    expect(hide).toHaveAttribute("aria-pressed", "true");
    // …its one-click promotion to a Featured card replaces the old option…
    expect(
      screen.getByLabelText("Feature Contribution limits as a Featured card"),
    ).toBeInTheDocument();

    // …and the destination picker is gone: nothing in the category offers a
    // way to move the question somewhere else.
    const card = hide.closest(
      '[data-testid="quick-answers-group"]',
    ) as HTMLElement;
    expect(within(card).queryAllByRole("combobox")).toHaveLength(0);
    expect(screen.queryByLabelText("Move Contribution limits")).toBeNull();

    // The frozen category is still named, with no editor of any kind.
    expect(within(card).getByText("Saving & Contributions")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Group name:/)).toBeNull();
    expect(screen.queryByLabelText(/^Reorder /)).toBeNull();
    expect(screen.queryByText("Add group")).toBeNull();
  });

  it("flips Hide to Show in place instead of moving the question to Hidden", async () => {
    installFetch(boardWithGroupedQuestion);
    render(
      <QuickAnswersBuilder
        planId="plan-frozen-hide"
        location="retirement"
        mode="answers"
        allowGroupEditing={false}
      />,
    );

    toastLoading.mockClear();
    toastSuccess.mockClear();
    fireEvent.click(await screen.findByLabelText("Hide Contribution limits"));
    // The write is announced by the benefit's own autosave TOAST, not by a label
    // in the builder's header.
    await waitFor(() =>
      expect(toastLoading).toHaveBeenCalledWith(
        "Saving…",
        expect.objectContaining({
          id: SAVE_STATUS_TOAST_ID,
          duration: Infinity,
        }),
      ),
    );
    expect(screen.queryByText("Saving…")).toBeNull();
    // INSTANT: the row flips to Show before the write settles — the advisor never
    // waits a round trip for the toggle to answer.
    const flipped = await screen.findByLabelText("Show Contribution limits");
    expect(flipped).toHaveAttribute("aria-pressed", "false");
    await waitFor(() => expect(pending).toHaveLength(1));
    // …and the rest of the list stays usable: another question's toggle is NOT
    // disabled while this save is still in flight.
    expect(screen.getByLabelText("Show Social Security")).toBeEnabled();
    expect(
      pending[0].body.placements.find((placement) => placement.topicId === "t-1"),
    ).toMatchObject({ displayMode: "hidden" });
    // The server keeps the section a hidden question came from, which is what
    // lets Show put it back there.
    pending[0].respond({
      ...boardWithGroupedQuestion,
      groups: [
        { id: "g-1", name: "Saving & Contributions", sortOrder: 0, topics: [] },
        { id: "g-2", name: "Investments", sortOrder: 1, topics: [] },
      ],
      hidden: [
        hiddenTopic("t-9", 0),
        {
          ...hiddenTopic("t-1", 1),
          groupId: "g-1",
        },
      ],
    });

    // Landing the write confirms through the same toast.
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        "All changes saved",
        expect.objectContaining({ id: SAVE_STATUS_TOAST_ID }),
      ),
    );

    // The row never leaves its section: the same button now reads Show and is
    // unpressed, and the question offers nothing but the way back.
    const show = await screen.findByLabelText("Show Contribution limits");
    expect(show).toHaveAttribute("aria-pressed", "false");
    const card = show.closest(
      '[data-testid="quick-answers-group"]',
    ) as HTMLElement;
    expect(within(card).getByText("Saving & Contributions")).toBeInTheDocument();
    expect(within(card).getByText("Contribution limits")).toBeInTheDocument();
    const hiddenRow = show.closest("div.rounded-md") as HTMLElement;
    expect(within(hiddenRow).queryByText("Featured Card")).toBeNull();

    // A frozen host has no "Hidden from participants" zone at all.
    expect(screen.queryByText("Hidden from participants")).toBeNull();

    fireEvent.click(show);
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(
      pending[1].body.placements.find((placement) => placement.topicId === "t-1"),
    ).toMatchObject({ displayMode: "quick_answers", groupId: "g-1" });
    pending[1].respond(boardFromBody(pending[1].body));

    const hide = await screen.findByLabelText("Hide Contribution limits");
    expect(hide).toHaveAttribute("aria-pressed", "true");
  });

  it("promotes the question to a Featured card from the row's button", async () => {
    installFetch(boardWithGroupedQuestion);
    render(
      <QuickAnswersBuilder
        planId="plan-frozen-feature"
        location="retirement"
        allowGroupEditing={false}
      />,
    );

    fireEvent.click(
      await screen.findByLabelText(
        "Feature Contribution limits as a Featured card",
      ),
    );
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(
      pending[0].body.placements.find((placement) => placement.topicId === "t-1"),
    ).toMatchObject({ displayMode: "featured" });
    pending[0].respond(boardFromBody(pending[0].body));

    // It leaves the category and lands on the Featured list.
    await waitFor(() =>
      expect(screen.queryByLabelText("Hide Contribution limits")).toBeNull(),
    );
    expect(
      screen.getByRole("button", { name: "Move to Quick Answers" }),
    ).toBeInTheDocument();
  });

  it("keeps the category editor when the host allows it (Employee Resources)", async () => {
    installFetch(boardWithGroupedQuestion);
    render(
      <QuickAnswersBuilder
        planId="plan-group-editing"
        location="retirement"
        mode="answers"
      />,
    );

    // Every category keeps its editable name field, and the "New group"
    // editor (with its Add button) is present.
    const nameFields = await screen.findAllByLabelText(/^Group name:/);
    expect(nameFields.map((field) => (field as HTMLInputElement).value)).toEqual(
      ["Saving & Contributions", "Investments"],
    );
    expect(screen.getByText("Add group")).toBeInTheDocument();

    // …and a question may be moved into any OTHER category.
    const move = screen.getByLabelText("Move Contribution limits");
    expect(within(move).getByText("Investments")).toBeInTheDocument();
  });
});
