"use client";

import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { AlertTriangle, GripVertical, Loader2, Pencil, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { describeBenefitsActionError } from "@/lib/benefits-errors";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  UNGROUPED_TOPIC_GROUP_ID as UNGROUPED_KEY,
  UNGROUPED_TOPIC_GROUP_NAME,
} from "@/lib/topics/ungrouped";
import { cn } from "@/lib/utils";
import { TOPIC_LOCATION_LABELS } from "@/lib/topic-locations";
import {
  overridesFromTextValues,
  previewTopicFromValues,
  replaceTopicInBoard,
  type TopicTextOverrides,
  type TopicTextValues,
} from "@/lib/topics/text-overrides";
import { TopicTextEditDialog } from "./topic-text-edit-dialog";
import type {
  ActionHubLink,
  EffectiveTopic,
  PlanMediaLibrary,
  TopicLocation,
} from "@/types/topic";

/**
 * How long a "moved between Featured and Quick Answers" confirmation stays on
 * screen.
 *
 * Sonner's default is 4s. These confirmations now carry a View and an Undo action,
 * so they are kept up for twice as long — long enough to read the result AND reach
 * for Undo before it disappears. Shared by every panel that fires the toast.
 */
export const MOVEMENT_TOAST_DURATION = 8000;

/**
 * "Get Quick Answers" — the builder for one location's question list (TF-3).
 *
 * This is the admin half of the section participants see below the Featured cards. It
 * edits PLACEMENTS, not `Benefit.faqs`: a question is a topic in a named group, which
 * is what lets the same item later be promoted to a Featured card without being
 * retyped (and never appear in both places — a placement has one display mode).
 *
 * Data flow:
 *  - one SWR read of the board, shared by key with the preview, so saving here updates
 *    the preview beside it;
 *  - every mutation sends the WHOLE board (`PUT`), which the server reconciles inside
 *    one transaction. That is why a rename, a move and a reorder cannot half-apply;
 *  - the response's board replaces the local draft, so the client never invents ids
 *    for a group it just created.
 *
 * The select on each row is the keyboard-accessible equivalent of dragging between
 * zones, and is the only way to move a question here for now.
 */

interface BoardTopic extends EffectiveTopic {}

interface BoardGroup {
  id: string;
  name: string;
  sortOrder: number;
  topics: BoardTopic[];
}

/** The board the server sends (`GET /api/clients/:id/topics`). */
export interface BoardPayload {
  location: TopicLocation;
  featured: BoardTopic[];
  groups: BoardGroup[];
  hidden: BoardTopic[];
  featuredCap: number;
}

/**
 * Where a moved card can be brought into view.
 *
 * A card that joins the Featured half is drawn by Section 6's Card Layout list
 * (all this builder shows is the questions), so that row wins when it exists;
 * a card that joins a question section is drawn by this builder's own animated
 * row. Both selectors are tried on every retry, in that order.
 */
export interface MovedCardTarget {
  /** The question's row in this builder (`data-qa-topic`). */
  topicId?: string;
  /** The card's row in Section 6's Card Layout list (`data-help-layout-card`). */
  featuredCardId?: string;
}

function escapeAttributeValue(value: string): string {
  // `CSS` is imported from @dnd-kit/utilities in this module, so read the DOM
  // helper off `globalThis` instead of the shadowed binding.
  const cssApi = (globalThis as { CSS?: { escape?: (v: string) => string } }).CSS;
  return typeof cssApi?.escape === "function"
    ? cssApi.escape(value)
    : value.replace(/["\\]/g, "\\$&");
}

function movedCardSelectors(target: MovedCardTarget): string[] {
  return [
    target.featuredCardId
      ? `[data-help-layout-card="${escapeAttributeValue(target.featuredCardId)}"]`
      : null,
    target.topicId
      ? `[data-qa-topic="${escapeAttributeValue(target.topicId)}"]`
      : null,
  ].filter((selector): selector is string => Boolean(selector));
}

/**
 * Scroll the editing panel to the row a moved card now occupies.
 *
 * Exported for the move confirmations: the toast's "View" action brings that row
 * into view, so the reader can see where the card landed.
 *
 * The row can land a frame or two AFTER the toast: the board write is
 * optimistic, but React still has to render the new list. So a miss retries for
 * a short while instead of doing nothing when the click beats the re-render.
 */
export function scrollToMovedCard(
  target: MovedCardTarget,
  retries = 12,
): boolean {
  if (typeof document === "undefined") return false;
  const selectors = movedCardSelectors(target);
  if (selectors.length === 0) return false;

  for (const selector of selectors) {
    const found = document.querySelector<HTMLElement>(selector);
    if (found) {
      found.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest",
      });
      return true;
    }
  }

  if (retries > 0 && typeof window !== "undefined") {
    window.setTimeout(() => scrollToMovedCard(target, retries - 1), 60);
  }
  return false;
}

/** Scroll to one question's row (the Quick Answers half). */
export function scrollToQuickAnswersTopic(topicId: string, retries = 12): boolean {
  return scrollToMovedCard({ topicId }, retries);
}

interface LibraryItem {
  slug: string;
  title: string;
  summary: string | null;
  isActionHub: boolean;
  group: string | null;
}

interface TopicsResponse {
  board: BoardPayload;
  library: LibraryItem[];
  /** The plan's attachable documents + videos (the card-text dialog offers them). */
  media?: PlanMediaLibrary;
  error?: string;
}

/** Virtual group for questions whose placement has no group (or a stale one). */
// (Its id and label are shared with the board read — see `lib/topics/board.ts`.)

/**
 * How many Featured cards fill the page.
 *
 * The page shows NINE cards: the Account Access card (which is not a placement —
 * it is synthesised from the catalog) in the full-width row that owns the primary,
 * then two rows of four. So eight Featured questions is the ceiling, and promoting
 * the ninth is a decision the advisor has to make deliberately — one card has to
 * give way. `pendingPromotion` holds the question until they name it.
 *
 * (`FEATURED_CAP` in `lib/topics/board.ts` is the server's hard limit, which is
 * higher so an existing plan can always still be saved.)
 */
const FEATURED_ROW_CAP = 8;

export interface QuickAnswersBuilderProps {
  planId: string;
  location: TopicLocation;
  className?: string;
  /** Called after a successful save so a caller can revalidate a preview. */
  onSaved?: () => void;
  /**
   * Called with the board as the UI now has it — first OPTIMISTICALLY (before the
   * request settles), then with the reconciled board.
   *
   * The portal page renders Quick Answers from the BENEFIT payload
   * (`?forPortal=1&withTopics=1`), a different cache entry from this board. Without
   * this the section beside the panel kept the old questions until that heavy GET
   * came back (measured at several seconds), even though the row had already moved
   * here. The editor patches those topics into the benefit cache from this.
   */
  onBoardChange?: (board: BoardPayload) => void;
  /**
   * Which half of the board this instance edits.
   *
   * `"full"` (default) is Create/Edit Benefits: one builder for the whole board.
   * The portal's Employee Resources panel presents the page's two sections
   * separately — "How Can We Help You Today?" (the Featured cards) and "Quick
   * Answers" (the grouped questions) — so it mounts two instances over the SAME
   * board. Each edits only its own half, and every save still sends the complete
   * board, which is what keeps one half from dropping the other.
   */
  mode?: "full" | "featured" | "answers";
}

function boardKey(planId: string, location: TopicLocation): string {
  return `/api/clients/${planId}/topics?location=${encodeURIComponent(location)}`;
}

/**
 * ONE serialized write queue PER BOARD, shared by every writer.
 *
 * Every move sends the WHOLE board, so two writers must never be in flight at the
 * same time: whichever response landed last used to win, which is how a card moved
 * a moment earlier would "jump" back (or land in the wrong slot) seconds later.
 * The queue makes the server apply writes in the order the advisor made them, and
 * a sequence number lets a response that a newer write already superseded be
 * dropped instead of painted over the newer state.
 */
const boardWriteQueues = new Map<string, Promise<unknown>>();
const boardWriteSequence = new Map<string, number>();

/** Mark the start of a write and return its sequence; the newest call wins. */
function beginBoardWrite(key: string): number {
  const next = (boardWriteSequence.get(key) ?? 0) + 1;
  boardWriteSequence.set(key, next);
  return next;
}

/** True while `sequence` is still the newest write for this board. */
function isCurrentBoardWrite(key: string, sequence: number): boolean {
  return (boardWriteSequence.get(key) ?? 0) === sequence;
}

/** Run `task` after every earlier write for this board has settled. */
function enqueueBoardWrite<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = boardWriteQueues.get(key) ?? Promise.resolve();
  // `.then(task, task)` so one failed write cannot wedge the queue.
  const run = previous.then(task, task);
  boardWriteQueues.set(
    key,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

const fetcher = (url: string) =>
  fetch(url, { credentials: "same-origin" }).then(async (response) => {
    const body = await response.json();
    if (!response.ok) throw new Error(body?.error || "Could not load the board.");
    return body as TopicsResponse;
  });

/**
 * One plan-location's placement board, shared by SWR key.
 *
 * The builder edits it; the Card Layout section beside it only READS it (it needs
 * the same Featured cards, in the same order, or the two lists disagree). Sharing
 * the hook means the second reader costs no request — SWR dedupes them — and both
 * re-render from the same cache write.
 */
export function useTopicBoard(
  planId: string | null | undefined,
  location: TopicLocation | null | undefined,
) {
  const key = planId && location ? boardKey(planId, location) : null;
  const response = useSWR<TopicsResponse>(key, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 5_000,
    /**
     * A remount or a key swap must not blank the board.
     *
     * The Card Layout beside this builder lists its Featured cards FROM this
     * cache: one render of "no data" put the editor back into catalog mode, which
     * dropped a card the advisor had just promoted out of the list — the card
     * then reappeared when the read settled, seconds later.
     */
    keepPreviousData: true,
  });
  return { key, ...response };
}

/** Placement sub-link, sent only when the row actually carries one. */
function placementLink(topic: BoardTopic) {
  return topic.isActionHub && topic.actionHubLink
    ? { actionHubLink: topic.actionHubLink }
    : {};
}

/**
 * The id Card Layout gives a Featured card: its slug without the `sys.` prefix.
 * Section 6's list renders one row per card under `data-help-layout-card`, which
 * is what a promotion's "View" action scrolls to.
 */
function featuredCardIdOf(slug: string): string {
  return slug.replace(/^sys\./, "");
}

/** One placement row as the board endpoint takes it. */
interface PlacementWrite {
  topicId: string;
  displayMode: "featured" | "quick_answers" | "hidden";
  sortOrder: number;
  groupId?: string | null;
  actionHubLink?: ActionHubLink;
}

/**
 * Boom the whole board into the endpoint's placement list.
 *
 * The virtual "Questions" group is not a real row: its topics travel ungrouped
 * (groupId null), and is never sent as a group.
 */
function placementsFromBoard(board: BoardPayload): PlacementWrite[] {
  const realGroups = board.groups.filter((group) => group.id !== UNGROUPED_KEY);
  const ungrouped = board.groups.find((group) => group.id === UNGROUPED_KEY);

  return [
    ...board.featured.map((topic, index) => ({
      topicId: topic.topicId,
      displayMode: "featured" as const,
      sortOrder: index,
      ...placementLink(topic),
    })),
    ...realGroups.flatMap((group) =>
      group.topics.map((topic, index) => ({
        topicId: topic.topicId,
        displayMode: "quick_answers" as const,
        groupId: group.id,
        sortOrder: index,
        ...placementLink(topic),
      })),
    ),
    ...(ungrouped?.topics ?? []).map((topic, index) => ({
      topicId: topic.topicId,
      displayMode: "quick_answers" as const,
      groupId: null,
      sortOrder: index,
      ...placementLink(topic),
    })),
    ...board.hidden.map((topic, index) => ({
      topicId: topic.topicId,
      displayMode: "hidden" as const,
      sortOrder: index,
      ...placementLink(topic),
    })),
  ];
}

/**
 * Send a whole board and keep both caches in step.
 *
 * INSTANT: the optimistic board is written to the shared SWR cache (both the
 * builder and the preview read it) and handed to `onBoardChange` (the portal's
 * section reads the benefit payload) BEFORE the request lands. The reconciled
 * board the server returns replaces both, so nothing it normalised is left behind.
 */
async function putBoard(params: {
  planId: string;
  location: TopicLocation;
  nextBoard: BoardPayload;
  errorMessage: string;
  onBoardChange?: (board: BoardPayload) => void;
}): Promise<void> {
  const key = boardKey(params.planId, params.location);
  const sequence = beginBoardWrite(key);
  // INSTANT: write the optimistic board and hand it to the host before the
  // request even starts.
  void globalMutate(
    key,
    (current: TopicsResponse | undefined) =>
      current ? { ...current, board: params.nextBoard } : current,
    { revalidate: false },
  );
  params.onBoardChange?.(params.nextBoard);

  const realGroups = params.nextBoard.groups.filter(
    (group) => group.id !== UNGROUPED_KEY,
  );

  await enqueueBoardWrite(key, async () => {
    const response = await fetch(key, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        location: params.location,
        groups: realGroups.map((group, index) => ({
          id: group.id,
          name: group.name,
          sortOrder: index,
        })),
        placements: placementsFromBoard(params.nextBoard),
      }),
    });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(body?.error || params.errorMessage);
    }
    // A newer write owns the board now — this response is stale, and applying it
    // would put an older card order back on screen a few seconds later.
    if (!isCurrentBoardWrite(key, sequence)) return;

    void globalMutate(
      key,
      (current: TopicsResponse | undefined) =>
        current
          ? {
              ...current,
              board: body.board as BoardPayload,
              library: body.library ?? current.library,
            }
          : current,
      { revalidate: false },
    );
    params.onBoardChange?.(body.board as BoardPayload);
  });
}

/**
 * Re-write the Featured placements in a given order.
 *
 * Section 6's Card Layout is where the page order is arranged, so a drop there has
 * to reach the placements — the Featured list reads the same board, and leaving
 * that stale is how the two views drifted apart. One `PUT` of the whole board (the
 * builder's own shape), with the cache written first so both lists move in the
 * same frame.
 *
 * `orderedTopicIds` must name every Featured placement; a partial list is ignored,
 * because reordering half a board would silently demote the rest.
 */
export async function reorderFeaturedCards(params: {
  planId: string;
  location: TopicLocation;
  board: BoardPayload;
  orderedTopicIds: string[];
  /**
   * Called with the re-ordered board — first optimistically, then reconciled.
   *
   * The portal page beside the panel renders its cards from the BENEFIT payload,
   * not from this board, so it needs the new order handed to it or the section
   * only re-orders after a full reload.
   */
  onBoardChange?: (board: BoardPayload) => void;
}): Promise<void> {
  const { board, orderedTopicIds } = params;
  const byTopicId = new Map(board.featured.map((topic) => [topic.topicId, topic]));
  const featured = orderedTopicIds
    .map((topicId) => byTopicId.get(topicId))
    .filter((topic): topic is BoardTopic => Boolean(topic));
  if (featured.length !== board.featured.length) return;

  await putBoard({
    planId: params.planId,
    location: params.location,
    nextBoard: { ...board, featured },
    errorMessage: "Could not save the card order.",
    onBoardChange: params.onBoardChange,
  });
}

/**
 * Take one Featured card off the grid and put it back in Quick Answers.
 *
 * This is the board half of the Quick Answers builder's "Move to Quick Answers":
 * the card joins the section the advisor picked (`groupId`), or the section it
 * was promoted FROM when no pick is supplied. Only a question that never had a
 * section goes to the ungrouped list.
 *
 * Exported so Section 6's Card Layout performs the SAME move, through the same
 * endpoint and the same optimistic cache write, instead of a second opinion about
 * what demoting means.
 */
export async function demoteFeaturedCard(params: {
  planId: string;
  location: TopicLocation;
  board: BoardPayload;
  topicId: string;
  groupId?: string | null;
  onBoardChange?: (board: BoardPayload) => void;
}): Promise<void> {
  const { board } = params;
  const topic = board.featured.find((entry) => entry.topicId === params.topicId);
  if (!topic) return;

  const featured = board.featured.filter(
    (entry) => entry.topicId !== params.topicId,
  );
  const groups = board.groups.map((group) => ({ ...group, topics: [...group.topics] }));
  const targetId = params.groupId === undefined ? topic.groupId : params.groupId;
  const target = targetId
    ? groups.find((group) => group.id === targetId)
    : undefined;
  const placed: BoardTopic = {
    ...topic,
    displayMode: "quick_answers",
    groupId: target ? target.id : null,
  };
  if (target) {
    target.topics = [...target.topics, placed];
  } else {
    const ungrouped = groups.find((group) => group.id === UNGROUPED_KEY);
    if (ungrouped) {
      ungrouped.topics = [...ungrouped.topics, placed];
    } else {
      groups.push({
        id: UNGROUPED_KEY,
        name: UNGROUPED_TOPIC_GROUP_NAME,
        sortOrder: groups.length,
        topics: [placed],
      });
    }
  }

  await putBoard({
    planId: params.planId,
    location: params.location,
    nextBoard: { ...board, featured, groups },
    errorMessage: "Could not move the card to Quick Answers.",
    onBoardChange: params.onBoardChange,
  });
}

/**
 * Put a board back exactly as it was — the "Undo" half of a Featured ↔ Quick Answers
 * move made from a Card Layout (the builder's OWN confirmations undo through
 * `persist`, which lives inside the component, so they need no helper).
 *
 * It writes through the same optimistic cache and `PUT` as every other move, so the
 * page beside the panel re-orders in the same frame as the panel's own list.
 */
export async function restoreTopicBoard(params: {
  planId: string;
  location: TopicLocation;
  board: BoardPayload;
  onBoardChange?: (board: BoardPayload) => void;
}): Promise<void> {
  await putBoard({
    planId: params.planId,
    location: params.location,
    nextBoard: params.board,
    errorMessage: "Could not undo that move.",
    onBoardChange: params.onBoardChange,
  });
}

/**
 * Save one card's edited text for this plan.
 *
 * Writes the placement's `overrides` through the topics `PATCH` endpoint — the shared
 * Topic row is never touched, so the copy is scoped to this plan. The refreshed board
 * replaces the cache (and is handed to the host) so the page beside the panel shows the
 * new wording in the same frame. Exported because BOTH card lists — a Featured card in
 * the layout editor and a Quick Answers question in the builder — edit the same board.
 */
export async function saveTopicText(params: {
  planId: string;
  location: TopicLocation;
  topicId: string;
  overrides: TopicTextOverrides;
  onBoardChange?: (board: BoardPayload) => void;
  onSaved?: () => void;
}): Promise<void> {
  const key = boardKey(params.planId, params.location);
  const sequence = beginBoardWrite(key);
  await enqueueBoardWrite(key, async () => {
    const response = await fetch(key, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        location: params.location,
        topicId: params.topicId,
        overrides: params.overrides,
      }),
    });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(body?.error || "Could not save that text.");
    }
    // A card move queued after this edit owns the board now; its board already
    // carries the new copy, so a stale reply must not be painted over it.
    if (!isCurrentBoardWrite(key, sequence)) return;

    if (body.board) {
      void globalMutate(
        key,
        (current: TopicsResponse | undefined) =>
          current
            ? {
                ...current,
                board: body.board as BoardPayload,
                library: body.library ?? current.library,
              }
            : current,
        { revalidate: false },
      );
      params.onBoardChange?.(body.board as BoardPayload);
    }
  });
  params.onSaved?.();
}

/**
 * One group, draggable by its handle.
 *
 * Top-level (not declared inside the builder) on purpose: `useSortable` must keep the
 * same component identity across renders, or the drag would restart on every state
 * change. The handle is the ONLY drag surface — the name field and the per-question
 * selects inside stay fully usable while a group is sortable.
 */
function SortableGroupCard({
  id,
  name,
  index,
  onNameDraft,
  onNameCommit,
  children,
}: {
  id: string;
  name: string;
  index: number;
  /** Live edit, so typing does not hit the network on every keystroke. */
  onNameDraft: (value: string) => void;
  /** Commit on blur — this is what saves. */
  onNameCommit: (value: string) => void;
  children: React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  return (
    <div
      ref={setNodeRef}
      data-testid="quick-answers-group"
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={cn(
        "rounded-lg border border-muted bg-white p-3 dark:bg-gray-800",
        isDragging && "relative z-10 opacity-70 shadow-lg",
      )}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Reorder ${name}`}
          className="flex h-7 w-7 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
        <Input
          value={name}
          aria-label={`Group name: ${name}`}
          onChange={(event) => onNameDraft(event.target.value)}
          onBlur={(event) => onNameCommit(event.target.value)}
          className="h-8 flex-1 text-[13px] font-semibold"
        />
        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Group {index + 1}
        </span>
      </div>

      <div className="mt-2 space-y-1.5">{children}</div>
    </div>
  );
}

/** The board as the UI edits it: groups carry new ones without an id yet. */
interface Draft {
  groups: BoardGroup[];
  hidden: BoardTopic[];
  featured: BoardTopic[];
  featuredCap: number;
  /** Group that questions with no group are shown under. */
  ungrouped: BoardTopic[];
}

function toDraft(board: BoardPayload): Draft {
  const ungrouped = board.groups
    .filter((group) => group.id === UNGROUPED_KEY)
    .flatMap((group) => group.topics);

  return {
    groups: board.groups.filter((group) => group.id !== UNGROUPED_KEY),
    hidden: board.hidden,
    featured: board.featured,
    featuredCap: board.featuredCap,
    ungrouped,
  };
}

/**
 * The board the PREVIEW should render for a given draft.
 *
 * Written into the shared SWR cache instead of triggering a refetch: the preview reads
 * the same key, so it re-orders the instant a group is dropped — no second round trip,
 * which is what made the animation feel seconds late.
 */
function optimisticResponse(
  draft: Draft,
  base: TopicsResponse | undefined,
  location: TopicLocation,
): TopicsResponse {
  const fallbackBoard: BoardPayload = {
    location,
    featured: [],
    groups: [],
    hidden: [],
    featuredCap: draft.featuredCap,
  };

  return {
    ...(base ?? { board: fallbackBoard, library: [] }),
    board: {
      ...(base?.board ?? fallbackBoard),
      featured: draft.featured,
      hidden: draft.hidden,
      groups: [
        ...draft.groups.map((group, index) => ({
          id: group.id,
          name: group.name,
          sortOrder: index,
          topics: group.topics,
        })),
        ...(draft.ungrouped.length > 0
          ? [
              {
                id: UNGROUPED_KEY,
                name: UNGROUPED_TOPIC_GROUP_NAME,
                sortOrder: draft.groups.length,
                topics: draft.ungrouped,
              },
            ]
          : []),
      ],
    },
  };
}

function countQuestions(draft: Draft): number {
  return (
    draft.groups.reduce((total, group) => total + group.topics.length, 0) +
    draft.ungrouped.length
  );
}

/**
 * A question row's entrance, move and exit.
 *
 * The portal's own sections animate the same way (`framer-motion` layout with
 * `initial={false}`), so hiding a question or restoring it reads as a card leaving
 * one list and joining another instead of the lists re-flowing instantly. The
 * per-topic `layoutId` is what lets one row morph BETWEEN the Hidden list and a
 * group: framer matches the two elements and animates the move.
 */
const QUESTION_ROW_TRANSITION = {
  duration: 0.12,
  ease: [0.2, 0.8, 0.2, 1] as [number, number, number, number],
};

interface AnimatedRowProps {
  topicId: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * `forwardRef` because `AnimatePresence mode="popLayout"` clones the exiting child
 * to measure it — a plain function component would silently drop that ref and the
 * row could not be taken out of the list's flow while it leaves.
 */
const AnimatedRow = forwardRef<HTMLDivElement, AnimatedRowProps>(
  function AnimatedRow({ topicId, className, children }, ref) {
    return (
      <motion.div
        ref={ref}
        // The toast's "View" action scrolls to this row, wherever the question
        // currently sits (Featured, a section, Questions, or Hidden).
        data-qa-topic={topicId}
        // Position only: interpolating the box too would scale the text mid-move.
        layout="position"
        layoutId={`quick-answer-row-${topicId}`}
        // New rows appear at their final state at once — the editor must feel
        // instant; only the space they take up eases in.
        initial={false}
        animate={{ opacity: 1 }}
        exit={{
          opacity: 0,
          height: 0,
          marginTop: 0,
          marginBottom: 0,
          paddingTop: 0,
          paddingBottom: 0,
        }}
        transition={QUESTION_ROW_TRANSITION}
        className={cn("overflow-hidden", className)}
      >
        {children}
      </motion.div>
    );
  },
);

/** The ↔ pill the builder shows on an Action Hub topic (TF-5). */
function ActionHubBadge() {
  return (
    <span
      title="This action applies to more than one benefit"
      aria-label="Action Hub: applies to more than one benefit"
      className="shrink-0 rounded-full border border-muted bg-muted/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-muted-foreground"
    >
      ↔
    </span>
  );
}

/**
 * This LOCATION's Action Hub sub-link (TF-5).
 *
 * An Action Hub is one topic in more than one benefit, so the link belongs to the
 * placement, not the topic: "Update my beneficiaries" points at Voya on the Retirement
 * hub and at MetLife on the Group Life hub. Leaving both fields empty is meaningful —
 * the row then falls back to the category's provider login URL, and disappears if there
 * is none. Committed on blur, so typing never hits the network.
 */
function ActionHubLinkFields({
  link,
  locationLabel,
  onCommit,
}: {
  link?: ActionHubLink;
  locationLabel: string;
  onCommit: (patch: Partial<ActionHubLink>) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
      <Input
        defaultValue={link?.label ?? ""}
        aria-label={`Action Hub row label for ${locationLabel}`}
        placeholder={`Row label (${locationLabel})`}
        onBlur={(event) => onCommit({ label: event.target.value.trim() })}
        className="h-7 text-[11px]"
      />
      <Input
        defaultValue={link?.url ?? ""}
        aria-label={`Action Hub row link for ${locationLabel}`}
        placeholder="https://provider.com/beneficiaries"
        onBlur={(event) => onCommit({ url: event.target.value.trim() })}
        className="h-7 text-[11px]"
      />
    </div>
  );
}

/**
 * "Choose a section" for a card being sent back to Quick Answers.
 *
 * Quick Answers is grouped and "Questions" is a last resort (the participant page
 * draws it as a stray group at the bottom), so a demoted card always names a REAL
 * section. Exported because Section 6's Card Layout offers the same move and must
 * ask the same question with the same list — not a second, drifting copy.
 */
export function QuickAnswersDestinationDialog({
  open,
  topicTitle,
  groups,
  onPick,
  onCancel,
}: {
  open: boolean;
  /** The card's title, named in the description. */
  topicTitle: string;
  /** The REAL sections — the virtual "Questions" group is never one of them. */
  groups: { id: string; name: string; topics: unknown[] }[];
  onPick: (groupId: string) => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <DialogContent
        // Above the Editing Panel (`z-[51]`).
        overlayClassName="z-[110]"
        className="z-[110] max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Choose a section</DialogTitle>
          <DialogDescription>
            Quick Answers is grouped, so{" "}
            <span className="font-semibold text-foreground">{topicTitle}</span>{" "}
            needs a section. Pick the one it belongs in.
          </DialogDescription>
        </DialogHeader>

        {groups.length === 0 ? (
          <p className="rounded-md border border-dashed border-muted px-3 py-2 text-[12px] text-muted-foreground">
            This benefit has no sections yet. Add one below, then move the card
            again.
          </p>
        ) : (
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {groups.map((group) => (
              <li key={group.id}>
                <button
                  type="button"
                  aria-label={`Move ${topicTitle} to ${group.name}`}
                  onClick={() => onPick(group.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-md border border-muted/60 px-3 py-2 text-left text-[12px] font-medium transition-colors hover:border-neutral-300 hover:bg-neutral-50 dark:hover:bg-gray-800"
                >
                  <span className="min-w-0 truncate">{group.name}</span>
                  <span className="shrink-0 text-[11px] font-semibold text-muted-foreground">
                    {group.topics.length} question
                    {group.topics.length === 1 ? "" : "s"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function QuickAnswersBuilder({
  planId,
  location,
  className,
  onSaved,
  onBoardChange,
  mode = "full",
}: QuickAnswersBuilderProps) {
  const { key, data, error: loadError, isLoading } = useTopicBoard(
    planId,
    location,
  );

  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [query, setQuery] = useState("");
  const [addTarget, setAddTarget] = useState("");
  /**
   * The question the advisor just chose to promote into a FULL Featured grid.
   * Held here (never persisted) until they name the card that gives way or cancel,
   * so opening and dismissing the dialog can never half-apply a move.
   */
  const [pendingPromotion, setPendingPromotion] = useState<BoardTopic | null>(
    null,
  );
  /**
   * The Featured card the advisor just sent back to Quick Answers. A question must
   * land in a SECTION, so it waits here until they pick one (or cancel).
   */
  const [pendingDemotion, setPendingDemotion] = useState<BoardTopic | null>(null);
  /**
   * The card whose text is being edited (title / card line / answer). Saving writes
   * plan-scoped placement overrides, so the change never touches another plan.
   */
  const [editingTopic, setEditingTopic] = useState<BoardTopic | null>(null);

  const saveEditingText = async (values: TopicTextValues) => {
    if (!editingTopic) return;
    const overrides = overridesFromTextValues(editingTopic, values);
    if (Object.keys(overrides).length === 0) return;
    try {
      await saveTopicText({
        planId,
        location,
        topicId: editingTopic.topicId,
        overrides,
        onBoardChange,
        onSaved,
      });
    } catch (error) {
      const copy = describeBenefitsActionError(error, {
        title: "Couldn’t save that text",
        description:
          "Your edit is still in the dialog. Check your connection, then try again.",
      });
      toast.error(copy.title, { description: copy.description });
      // Keep the dialog open so the edit is not lost.
      throw error;
    }
  };

  // Seed (and re-seed) the draft from the server's board.
  useEffect(() => {
    if (data?.board) setDraft(toDraft(data.board));
  }, [data]);

  const library = useMemo(() => {
    const items = data?.library ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) =>
      `${item.title} ${item.summary ?? ""}`.toLowerCase().includes(needle),
    );
  }, [data, query]);

  // Saves go through the shared per-board queue (see `enqueueBoardWrite`), so a
  // builder move and a Card Layout reorder/demote/undo are applied in the order the
  // advisor made them, and an older response can never be painted over a newer one.

  /**
   * Send the complete board. Featured placements are included unchanged so that a
   * question promoted to Featured keeps a stable order, and so nothing is silently
   * dropped by a board that only mentioned the Quick Answers half.
   */
  const persist = (
    next: Draft,
    notice?: {
      title: string;
      description?: string;
      /** The question's row in this builder, for the Quick Answers half. */
      topicId?: string;
      /** The card's row in Section 6's Card Layout list, for a promotion. */
      featuredCardId?: string;
    },
  ) => {
    const previous = draft;
    const previousData = data;
    const writeKey = key ?? boardKey(planId, location);
    const sequence = beginBoardWrite(writeKey);
    setDraft(next);
    setSaveError(null);
    setSaving(true);

    // INSTANT: the preview re-orders from the cache before the request even settles.
    const optimistic = optimisticResponse(next, previousData, location);
    void globalMutate(writeKey, optimistic, { revalidate: false });
    // And the portal's own section, which reads the benefit payload, not this board.
    onBoardChange?.(optimistic.board);

    // Confirmation with the same optimism as the grid: the card has already MOVED
    // on screen, so waiting for the round trip made the toast feel 3–4 s late. A
    // rejected write rolls the board back and says so with an error toast below.
    if (notice) {
      const { topicId, featuredCardId } = notice;
      toast.success(notice.title, {
        description: notice.description,
        // Movement confirmations stay up twice as long — they carry two actions.
        duration: MOVEMENT_TOAST_DURATION,
        // Undo re-sends the board exactly as it was before this move, through the
        // same serialized save queue (a silent write — no second toast).
        cancel: {
          label: "Undo",
          onClick: () => {
            if (previous) persist(previous);
          },
        },
        // The card has already landed in its new half — hand the reader a link
        // that scrolls the panel to the row it now occupies: Section 6's Card
        // Layout row for a promotion, this builder's own row for a demotion.
        ...(topicId || featuredCardId
          ? {
              action: {
                label: "View",
                onClick: () => {
                  scrollToMovedCard({ topicId, featuredCardId });
                },
              },
            }
          : {}),
      });
    }

    const placements = [
      ...next.featured.map((topic, index) => ({
        topicId: topic.topicId,
        displayMode: "featured" as const,
        sortOrder: index,
        ...placementLink(topic),
      })),
      ...next.groups.flatMap((group) =>
        group.topics.map((topic, index) => ({
          topicId: topic.topicId,
          displayMode: "quick_answers" as const,
          // A group created in this request has no id; the server matches it by name.
          groupId: group.id.startsWith("new:") ? group.name : group.id,
          sortOrder: index,
          ...placementLink(topic),
        })),
      ),
      ...next.ungrouped.map((topic, index) => ({
        topicId: topic.topicId,
        displayMode: "quick_answers" as const,
        groupId: null,
        sortOrder: index,
        ...placementLink(topic),
      })),
      ...next.hidden.map((topic, index) => ({
        topicId: topic.topicId,
        displayMode: "hidden" as const,
        sortOrder: index,
        ...placementLink(topic),
      })),
    ];

    const send = async () => {
      // A newer write replaced this snapshot while it waited its turn — the newest
      // board supersedes it completely, so there is nothing to send.
      if (!isCurrentBoardWrite(writeKey, sequence)) return;

      try {
        const response = await fetch(writeKey, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location,
            groups: [
              // Existing groups keep their id; a group created in this request is sent
              // by name only, and the server returns its id.
              ...next.groups
                .filter((group) => !group.id.startsWith("new:"))
                .map((group, index) => ({
                  id: group.id,
                  name: group.name,
                  sortOrder: index,
                })),
              ...next.groups
                .filter((group) => group.id.startsWith("new:"))
                .map((group, index) => ({
                  name: group.name,
                  sortOrder: next.groups.length - 1 + index,
                })),
            ],
            placements,
          }),
        });

        const body = await response.json();
        if (!response.ok) {
          throw new Error(body?.error || "Could not save Quick Answers.");
        }

        // A newer write owns the screen now; its response is the truth.
        if (!isCurrentBoardWrite(writeKey, sequence)) return;

        setDraft(toDraft(body.board));
        // The response carries the reconciled board AND the refreshed library, so the
        // cache is written from it directly — no refetch, and no window where the
        // preview disagrees with what was saved.
        void globalMutate(
          writeKey,
          {
            ...(previousData ?? { board: body.board, library: [] }),
            board: body.board,
            library: body.library ?? previousData?.library ?? [],
          } as TopicsResponse,
          { revalidate: false },
        );
        // The reconciled board (real ids for a topic added from the library).
        onBoardChange?.(body.board as BoardPayload);
        onSaved?.();
      } catch (error) {
        // A newer write supersedes this failure too — rolling back would undo its work.
        if (!isCurrentBoardWrite(writeKey, sequence)) return;
        // Put the last server truth back, so a rejected save cannot look applied.
        setDraft(previous);
        if (previousData) {
          void globalMutate(writeKey, previousData, { revalidate: false });
          // …and tell the panel beside us the same thing: it holds the board it
          // was last handed while that board carries a card the read does not, so
          // without this the rollback would only reach our own list.
          onBoardChange?.(previousData.board);
        }
        const copy = describeBenefitsActionError(error, {
          title: "Couldn’t save Quick Answers",
          description:
            "Your previous board was restored. Check your connection, then try again.",
        });
        setSaveError(copy.description);
        if (notice) {
          toast.error("Couldn’t move the card", {
            description: copy.description,
          });
        }
      } finally {
        if (isCurrentBoardWrite(writeKey, sequence)) setSaving(false);
      }
    };

    // Queued behind every earlier write for this board (a builder save, a Card
    // Layout reorder, a demote or an undo), so the server applies them in order.
    void enqueueBoardWrite(writeKey, send);
  };

  /** Seed this location from the library — the first-use path for older plans. */
  const seed = async () => {
    if (!key) return;
    setSaving(true);
    setSaveError(null);
    try {
      const response = await fetch(key, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body?.error || "Could not add the recommended questions.");
      }
      setDraft(toDraft(body.board));
      // Seed with the response's board in the cache, like a save — one render, no
      // refetch, so the preview fills in immediately.
      void globalMutate(
        key,
        {
          ...(data ?? { board: body.board, library: [] }),
          board: body.board,
          library: body.library ?? data?.library ?? [],
        } as TopicsResponse,
        { revalidate: false },
      );
      onSaved?.();
    } catch (error) {
      const copy = describeBenefitsActionError(error, {
        title: "Couldn’t add the recommended questions",
        description:
          "No questions were added. Check your connection, then try again.",
      });
      setSaveError(copy.description);
    } finally {
      setSaving(false);
    }
  };

  /** The draft with `topic` taken out of every list it could be sitting in. */
  const withoutTopic = (source: Draft, topic: BoardTopic): Draft => {
    const drop = (topics: BoardTopic[]) =>
      topics.filter((entry) => entry.topicId !== topic.topicId);
    return {
      ...source,
      groups: source.groups.map((group) => ({
        ...group,
        topics: drop(group.topics),
      })),
      ungrouped: drop(source.ungrouped),
      hidden: drop(source.hidden),
    };
  };

  const moveQuestion = (
    topic: BoardTopic,
    from: { groupId: string } | "ungrouped" | "hidden",
    to: string,
  ) => {
    if (!draft) return;
    void from;

    const next = withoutTopic(draft, topic);

    /**
     * A promotion into a full grid is a two-part decision: the grid is two rows of
     * four, so ONE card has to leave before this one can sit on the page. Ask which
     * one instead of refusing outright (the old behaviour) or silently growing a
     * third row. Nothing is written until the advisor answers.
     */
    if (to === "featured" && next.featured.length >= FEATURED_ROW_CAP) {
      setSaveError(null);
      setPendingPromotion(topic);
      return;
    }

    if (to === "hidden") {
      next.hidden = [...next.hidden, topic];
    } else if (to === "featured") {
      next.featured = [...next.featured, topic];
    } else if (to === UNGROUPED_KEY) {
      next.ungrouped = [...next.ungrouped, topic];
    } else {
      next.groups = next.groups.map((group) =>
        group.id === to ? { ...group, topics: [...group.topics, topic] } : group,
      );
    }

    // A move the advisor can SEE succeed: name the card, the section it landed
    // in, and which way it went. Hiding a card is not a promotion, so it is left
    // without a toast.
    const notice =
      to === "featured"
        ? {
            title: `${topic.title} moved to How Can We Help You Today?`,
            description: "It now shows as a Featured card.",
            topicId: topic.topicId,
            // The card is on the Card Layout list now, not in this list.
            featuredCardId: featuredCardIdOf(topic.slug),
          }
        : to === "hidden"
          ? undefined
          : {
              title: `${topic.title} moved to Quick Answers`,
              description:
                to === UNGROUPED_KEY
                  ? "It now sits in Questions."
                  : `It now sits in ${
                      draft.groups.find((group) => group.id === to)?.name ??
                      "Quick Answers"
                    }.`,
              topicId: topic.topicId,
            };

    void persist(next, notice);
  };

  /**
   * Answer the promotion dialog: `outgoing` gives up its Featured slot, so the card
   * the advisor just promoted can take it. Both halves travel in ONE board write, so
   * the grid never has nine cards or a gap.
   */
  const swapIntoFeatured = (outgoing: BoardTopic) => {
    if (!draft || !pendingPromotion) return;
    const incoming = pendingPromotion;
    setPendingPromotion(null);

    const stripped = withoutTopic(draft, incoming);
    const remaining = stripped.featured.filter(
      (entry) => entry.topicId !== outgoing.topicId,
    );
    /**
     * The grid keeps `FEATURED_ROW_CAP` cards, with the promoted one appended in
     * its usual place. Anything past the cap is demoted too — that is what pulls
     * a plan which already carries too many back to the page's nine tiles in the
     * same save, instead of leaving it one card over.
     */
    const room = Math.max(FEATURED_ROW_CAP - 1, 0);
    const kept = remaining.slice(0, room);
    const overflowing = remaining.slice(room);

    let next: Draft = { ...stripped, featured: [...kept, incoming] };
    /**
     * The card that gives way lands back in its own section, and — when it has
     * none — in the first section rather than "Questions (ungrouped)": the
     * participant page renders that as a stray last group, and this dialog cannot
     * stop to ask a second question.
     */
    const fallbackGroupId = draft.groups[0]?.id ?? null;
    for (const card of [outgoing, ...overflowing]) {
      next = returnToQuickAnswers(next, card, card.groupId ?? fallbackGroupId);
    }
    void persist(next, {
      title: `${incoming.title} moved to How Can We Help You Today?`,
      description: `${outgoing.title} returned to Quick Answers.`,
      topicId: incoming.topicId,
      featuredCardId: featuredCardIdOf(incoming.slug),
    });
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  /** Drop a group into a new position — the same gesture as Section 4's card list. */
  const handleGroupDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!draft || !over || active.id === over.id) return;

    const from = draft.groups.findIndex((group) => group.id === active.id);
    const to = draft.groups.findIndex((group) => group.id === over.id);
    if (from < 0 || to < 0) return;

    const groups = [...draft.groups];
    const [moved] = groups.splice(from, 1);
    groups.splice(to, 0, moved);

    void persist({
      ...draft,
      groups: groups.map((group, order) => ({ ...group, sortOrder: order })),
    });
  };

  const renameGroup = (groupId: string, name: string) => {
    if (!draft) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    const groups = draft.groups.map((group) =>
      group.id === groupId ? { ...group, name: trimmed } : group,
    );
    void persist({ ...draft, groups });
  };

  const addGroup = () => {
    if (!draft) return;
    const name = newGroupName.trim();
    if (!name) return;
    if (draft.groups.some((group) => group.name.toLowerCase() === name.toLowerCase())) {
      setSaveError("A group with that name already exists.");
      return;
    }
    setNewGroupName("");
    void persist({
      ...draft,
      groups: [
        ...draft.groups,
        {
          // Ids starting with `new:` are created by the server on save.
          id: `new:${name.toLowerCase()}`,
          name,
          sortOrder: draft.groups.length,
          topics: [],
        },
      ],
    });
  };

  const addFromLibrary = (item: LibraryItem, target: string) => {
    if (!draft) return;
    const topic: BoardTopic = {
      topicId: item.slug,
      placementId: "",
      slug: item.slug,
      location,
      displayMode: "quick_answers",
      title: item.title,
      ...(item.summary ? { summary: item.summary } : {}),
      bodyBlocks: [],
      tags: [],
      isActionHub: item.isActionHub,
      groupId: target === UNGROUPED_KEY ? null : target,
      sortOrder: 0,
    };
    moveQuestion(topic, "ungrouped", target);
  };

  /** Promote a library topic straight into the Featured cards. */
  const addFeaturedFromLibrary = (item: LibraryItem) => {
    if (!draft) return;
    const topic: BoardTopic = {
      topicId: item.slug,
      placementId: "",
      slug: item.slug,
      location,
      displayMode: "featured",
      title: item.title,
      ...(item.summary ? { summary: item.summary } : {}),
      bodyBlocks: [],
      tags: [],
      isActionHub: item.isActionHub,
      groupId: null,
      sortOrder: draft.featured.length,
    };

    // Same two-part decision the dropdown makes: a full grid has to give a card
    // back before this one can join it.
    if (draft.featured.length >= FEATURED_ROW_CAP) {
      setSaveError(null);
      setPendingPromotion(topic);
      return;
    }

    void persist(
      { ...draft, featured: [...draft.featured, topic] },
      {
        title: `${topic.title} moved to How Can We Help You Today?`,
        description: "It now shows as a Featured card.",
        topicId: topic.topicId,
        featuredCardId: featuredCardIdOf(topic.slug),
      },
    );
  };

  /**
   * Take a card off the grid and put it back where it belongs in Quick Answers.
   *
   * A question remembers the section it was promoted FROM (`groupId` stays on the
   * placement while it is Featured, see `planBoardApply`), so demoting it lands it
   * back in that group. Only a question that never had a section goes to the
   * ungrouped list — which is what keeps it off the "Add from the library" drawer.
   *
   * `groupId` is the section the advisor picked in the demote dialog. Omitting it
   * falls back to the section the card remembers, which is what the
   * "Featured is full" swap uses (it cannot stop to ask a second question).
   */
  const returnToQuickAnswers = (
    source: Draft,
    topic: BoardTopic,
    groupId?: string | null,
  ): Draft => {
    const featured = source.featured.filter(
      (entry) => entry.topicId !== topic.topicId,
    );
    const targetId = groupId === undefined ? topic.groupId : groupId;
    const group = targetId
      ? source.groups.find((entry) => entry.id === targetId)
      : undefined;
    const placed: BoardTopic = {
      ...topic,
      displayMode: "quick_answers",
      groupId: group ? group.id : null,
    };
    if (!group) {
      return { ...source, featured, ungrouped: [...source.ungrouped, placed] };
    }
    return {
      ...source,
      featured,
      groups: source.groups.map((entry) =>
        entry.id === group.id
          ? { ...entry, topics: [...entry.topics, placed] }
          : entry,
      ),
    };
  };

  /**
   * Demote a Featured card back to Quick Answers.
   *
   * A question belongs to a SECTION, so the advisor names it: the card goes to the
   * dialog rather than into "Questions (ungrouped)", which the participant page
   * renders as a stray last group.
   */
  const demoteFeatured = (topic: BoardTopic) => {
    if (!draft) return;
    setPendingDemotion(topic);
  };

  /** Answer the demote dialog with the section the card should join. */
  const demoteIntoGroup = (groupId: string) => {
    if (!draft || !pendingDemotion) return;
    const topic = pendingDemotion;
    setPendingDemotion(null);
    const groupName =
      draft.groups.find((group) => group.id === groupId)?.name ??
      "Quick Answers";
    void persist(
      returnToQuickAnswers(withoutTopic(draft, topic), topic, groupId),
      {
        title: `${topic.title} moved to Quick Answers`,
        description: `It now sits in ${groupName}.`,
        topicId: topic.topicId,
      },
    );
  };

  /**
   * Write this LOCATION's Action Hub sub-link onto one question.
   *
   * The same topic has a different link on each hub it is placed on, which is the whole
   * point of the per-placement field. The question object is replaced wherever it sits
   * (grouped, ungrouped or hidden) so dragging it afterwards cannot lose the link.
   */
  const setActionHubLink = (topic: BoardTopic, patch: Partial<ActionHubLink>) => {
    if (!draft) return;
    const link: ActionHubLink = { ...(topic.actionHubLink ?? {}), ...patch };
    const withLink = (topics: BoardTopic[]) =>
      topics.map((entry) =>
        entry.topicId === topic.topicId ? { ...entry, actionHubLink: link } : entry,
      );

    void persist({
      ...draft,
      groups: draft.groups.map((group) => ({
        ...group,
        topics: withLink(group.topics),
      })),
      ungrouped: withLink(draft.ungrouped),
      hidden: withLink(draft.hidden),
    });
  };

  if (!planId) return null;

  if (loadError) {
    return (
      <p className={cn("text-[13px] text-red-600", className)}>
        {loadError instanceof Error ? loadError.message : "Could not load Quick Answers."}
      </p>
    );
  }

  if (isLoading || !draft) {
    return (
      <p className={cn("text-[13px] text-muted-foreground", className)}>
        Loading Quick Answers…
      </p>
    );
  }

  const questionCount = countQuestions(draft);
  const isBare =
    questionCount === 0 && draft.hidden.length === 0 && draft.featured.length === 0;
  // Which halves this instance shows (see `mode`).
  const showFeatured = mode !== "answers";
  const showAnswers = mode !== "featured";
  const featuredOnly = showFeatured && !showAnswers;

  const moveOptions = (current: string) => (
    <>
      {/* Featured card is the FIRST option: promoting a question to a Featured
          card is the primary action, so it sits above the sections. */}
      <option value="featured" disabled={current === "featured"}>
        {"\u2606"} Featured Card @ How Can We Help You Today?
      </option>
      {draft.groups.map((group) => (
        <option key={group.id} value={group.id} disabled={group.id === current}>
          {group.name}
        </option>
      ))}
      {draft.ungrouped.length > 0 && (
        <option value={UNGROUPED_KEY}>Questions (ungrouped)</option>
      )}
      <option value="hidden">Hidden</option>
    </>
  );

  return (
    <div className={cn("space-y-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Label className="text-xs font-bold text-foreground">
            {featuredOnly ? "How Can We Help You Today?" : "Quick Answers"}
          </Label>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {featuredOnly
              ? "The cards at the top of the page, in the order participants see them. A question lives here or in Quick Answers — never both."
              : "Grouped questions shown below the Featured cards. A question lives here or in Featured — never both."}
          </p>
        </div>
        <span className="text-[11px] font-semibold text-muted-foreground">
          {saving
            ? "Saving…"
            : featuredOnly
              ? `${draft.featured.length} card${draft.featured.length === 1 ? "" : "s"}`
              : `${questionCount} question${questionCount === 1 ? "" : "s"}`}
        </span>
      </div>

      {saveError && (
        <p
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700"
        >
          {saveError}
        </p>
      )}

      {showAnswers && isBare ? (
        <div className="rounded-lg border border-dashed border-muted p-4 text-center">
          <p className="text-[13px] text-muted-foreground">
            This benefit has no Quick Answers yet. Start from the questions we ship
            for this category, then edit them.
          </p>
          <Button
            type="button"
            className="mt-3"
            disabled={saving}
            onClick={() => void seed()}
          >
            Add the recommended questions
          </Button>
        </div>
      ) : (
        <>
          {showFeatured && (
            <div className="rounded-lg border border-muted bg-white p-3 dark:bg-gray-800">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <Label className="text-[11px] font-bold uppercase tracking-[0.08em] text-foreground">
                  Featured Cards
                </Label>
                {/* Order and membership are arranged in Section 6's Card Layout,
                    so there is nothing to drag here — a card only moves out.
                    Counter form ("7/8"), matching Card Layout's own count. */}
                <span
                  data-testid="featured-card-count"
                  className="text-[11px] font-semibold tabular-nums text-muted-foreground"
                >
                  {draft.featured.length}/{FEATURED_ROW_CAP}
                </span>
              </div>
              <div className="space-y-1.5">
                {draft.featured.length === 0 && (
                  <p className="text-[12px] text-muted-foreground">
                    No cards on this page yet. Promote a question below, or add one
                    from the library.
                  </p>
                )}
                <AnimatePresence initial={false} mode="popLayout">
                  {draft.featured.map((topic) => (
                    <AnimatedRow
                      key={topic.topicId}
                      topicId={topic.topicId}
                      className="flex flex-wrap items-center gap-1.5 rounded-md border border-muted/60 px-2 py-1.5"
                    >
                      <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                        {topic.title}
                      </span>
                      {topic.isActionHub && <ActionHubBadge />}
                      <EditTextButton
                        title={topic.title}
                        onClick={() => setEditingTopic(topic)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={saving}
                        onClick={() => demoteFeatured(topic)}
                      >
                        {saving && (
                          <Loader2
                            className="mr-1 h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        )}
                        Move to Quick Answers
                      </Button>
                    </AnimatedRow>
                  ))}
                </AnimatePresence>
              </div>
            </div>
          )}

          {showAnswers && (
            <LayoutGroup>
              <div className="space-y-4">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleGroupDragEnd}
          >
            <SortableContext
              items={draft.groups.map((group) => group.id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-3">
                {draft.groups.map((group, index) => (
                  <SortableGroupCard
                    key={group.id}
                    id={group.id}
                    name={group.name}
                    index={index}
                    onNameDraft={(name) =>
                      setDraft({
                        ...draft,
                        groups: draft.groups.map((entry) =>
                          entry.id === group.id ? { ...entry, name } : entry,
                        ),
                      })
                    }
                    onNameCommit={(name) => renameGroup(group.id, name)}
                  >
                    {group.topics.length === 0 && (
                      <p className="px-1 py-2 text-[12px] text-muted-foreground">
                        No questions in this group yet.
                      </p>
                    )}
                    <AnimatePresence initial={false} mode="popLayout">
                      {group.topics.map((topic) => (
                        <AnimatedRow
                          key={topic.topicId}
                          topicId={topic.topicId}
                          className={cn(
                            "rounded-md border border-muted/60 px-2 py-1.5",
                            topic.isActionHub && "space-y-1.5",
                          )}
                        >
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                              {topic.title}
                            </span>
                            {topic.isActionHub && <ActionHubBadge />}
                            <EditTextButton
                              title={topic.title}
                              onClick={() => setEditingTopic(topic)}
                            />
                            <select
                              aria-label={`Move ${topic.title}`}
                              value={group.id}
                              onChange={(event) =>
                                moveQuestion(
                                  topic,
                                  { groupId: group.id },
                                  event.target.value,
                                )
                              }
                              className="h-7 rounded-md border border-muted bg-white px-1 text-[11px] dark:bg-gray-900"
                            >
                              {moveOptions(group.id)}
                            </select>
                          </div>
                          {topic.isActionHub && (
                            <ActionHubLinkFields
                              link={topic.actionHubLink}
                              locationLabel={TOPIC_LOCATION_LABELS[location]}
                              onCommit={(patch) => setActionHubLink(topic, patch)}
                            />
                          )}
                        </AnimatedRow>
                      ))}
                    </AnimatePresence>
                  </SortableGroupCard>
                ))}
              </div>
            </SortableContext>
          </DndContext>

          {draft.ungrouped.length > 0 && (
            <div className="rounded-lg border border-dashed border-muted p-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
                Questions (ungrouped)
              </p>
              <div className="mt-2 space-y-1.5">
                <AnimatePresence initial={false} mode="popLayout">
                  {draft.ungrouped.map((topic) => (
                    <AnimatedRow
                      key={topic.topicId}
                      topicId={topic.topicId}
                      className={cn(
                        "rounded-md border border-muted/60 px-2 py-1.5",
                        topic.isActionHub && "space-y-1.5",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                          {topic.title}
                        </span>
                        {topic.isActionHub && <ActionHubBadge />}
                        <EditTextButton
                          title={topic.title}
                          onClick={() => setEditingTopic(topic)}
                        />
                        <select
                          aria-label={`Move ${topic.title}`}
                          value={UNGROUPED_KEY}
                          onChange={(event) =>
                            moveQuestion(topic, "ungrouped", event.target.value)
                          }
                          className="h-7 rounded-md border border-muted bg-white px-1 text-[11px] dark:bg-gray-900"
                        >
                          {moveOptions(UNGROUPED_KEY)}
                        </select>
                      </div>
                      {topic.isActionHub && (
                        <ActionHubLinkFields
                          link={topic.actionHubLink}
                          locationLabel={TOPIC_LOCATION_LABELS[location]}
                          onCommit={(patch) => setActionHubLink(topic, patch)}
                        />
                      )}
                    </AnimatedRow>
                  ))}
                </AnimatePresence>
              </div>
            </div>
          )}

          {/* Always mounted, even when empty: a row leaving this list animates
              INTO the group it was assigned to, and the container has to be there
              for framer to match the two elements (`layoutId`). */}
          <div className="rounded-lg border border-muted p-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
              Hidden from participants
            </p>
            {draft.hidden.length === 0 && (
              <p className="mt-2 text-[12px] text-muted-foreground">
                Nothing is hidden. Choose &ldquo;Hidden&rdquo; on a question to take
                it off the page.
              </p>
            )}
            <div className="mt-2 space-y-1.5">
              <AnimatePresence initial={false} mode="popLayout">
                {draft.hidden.map((topic) => (
                  <AnimatedRow
                    key={topic.topicId}
                    topicId={topic.topicId}
                    className={cn(
                      "rounded-md border border-muted/60 px-2 py-1.5",
                      topic.isActionHub && "space-y-1.5",
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
                        {topic.title}
                      </span>
                      {topic.isActionHub && <ActionHubBadge />}
                      <EditTextButton
                        title={topic.title}
                        onClick={() => setEditingTopic(topic)}
                      />
                      <select
                        aria-label={`Restore ${topic.title}`}
                        value="hidden"
                        onChange={(event) =>
                          moveQuestion(topic, "hidden", event.target.value)
                        }
                        className="h-7 rounded-md border border-muted bg-white px-1 text-[11px] dark:bg-gray-900"
                      >
                        <option value="hidden" disabled>
                          Hidden
                        </option>
                        {moveOptions("hidden")}
                      </select>
                    </div>
                    {topic.isActionHub && (
                      <ActionHubLinkFields
                        link={topic.actionHubLink}
                        locationLabel={TOPIC_LOCATION_LABELS[location]}
                        onCommit={(patch) => setActionHubLink(topic, patch)}
                      />
                    )}
                  </AnimatedRow>
                ))}
              </AnimatePresence>
            </div>
          </div>
              </div>
            </LayoutGroup>
          )}
        </>
      )}

      {/* New group — only meaningful for the Quick Answers half. */}
      {showAnswers && (
      <div className="flex items-end gap-2">
        <div className="flex-1 space-y-1">
          <Label htmlFor="quick-answers-new-group" className="text-[11px]">
            New group
          </Label>
          <Input
            id="quick-answers-new-group"
            value={newGroupName}
            onChange={(event) => setNewGroupName(event.target.value)}
            placeholder="e.g. Taking Money Out"
            className="h-8 text-[13px]"
          />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={addGroup}>
          <Plus className="mr-1 h-3.5 w-3.5" />
          Add group
        </Button>
      </div>
      )}

      {/* Library drawer */}
      <div className="rounded-lg border border-muted bg-white p-3 dark:bg-gray-800">
        <Label className="text-[11px]">Add from the library</Label>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search topics"
            aria-label="Search the topic library"
            className="h-8 pl-7 text-[13px]"
          />
        </div>

        {library.length === 0 ? (
          <p className="mt-2 text-[12px] text-muted-foreground">
            Every topic for this benefit is already on the page.
          </p>
        ) : (
          <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto">
            {library.map((item) => (
              <div
                key={item.slug}
                className="flex items-center gap-2 rounded-md border border-muted/60 px-2 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                  {item.title}
                </span>
                {featuredOnly ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => addFeaturedFromLibrary(item)}
                  >
                    Add as card
                  </Button>
                ) : (
                  <>
                    <select
                      aria-label={`Group for ${item.title}`}
                      value={addTarget}
                      onChange={(event) => setAddTarget(event.target.value)}
                      className="h-7 rounded-md border border-muted bg-white px-1 text-[11px] dark:bg-gray-900"
                    >
                      <option value="">Choose a group</option>
                      {draft.groups.map((group) => (
                        <option key={group.id} value={group.id}>
                          {group.name}
                        </option>
                      ))}
                      <option value={UNGROUPED_KEY}>
                        Questions (ungrouped)
                      </option>
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!addTarget || saving}
                      onClick={() => addFromLibrary(item, addTarget)}
                    >
                      Add
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/*
        The grid is two rows of four. Promoting a ninth card would grow a third,
        half-empty row, so the advisor names the card that gives way — or cancels.
        Nothing is persisted while this is open: `pendingPromotion` is pure state.
      */}
      <Dialog
        open={pendingPromotion !== null}
        onOpenChange={(open) => {
          if (!open) setPendingPromotion(null);
        }}
      >
        <DialogContent
          // The portal's Editing Panel is `fixed z-[51]` — above the app's
          // dialog tier — so a modal left at `z-50` opens UNDERNEATH it. Raising
          // both the scrim and the content past the panel, the chat pill
          // (`z-[60]`) and the published pop-up (`z-[100]`) is the same rule the
          // portal's other editors follow.
          overlayClassName="z-[110]"
          className="z-[110] max-w-md"
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden />
              Featured is full
            </DialogTitle>
            <DialogDescription>
              The page shows nine cards — Account Access plus{" "}
              {FEATURED_ROW_CAP} Featured — which fills the grid. Choose a card to
              move back to Quick Answers so{" "}
              <span className="font-semibold text-foreground">
                {pendingPromotion?.title}
              </span>{" "}
              can take its place.
            </DialogDescription>
          </DialogHeader>

          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {draft.featured.map((card) => (
              <li key={card.topicId}>
                <button
                  type="button"
                  aria-label={`Move ${card.title} to Quick Answers`}
                  onClick={() => swapIntoFeatured(card)}
                  className="flex w-full items-center justify-between gap-3 rounded-md border border-muted/60 px-3 py-2 text-left text-[12px] font-medium transition-colors hover:border-neutral-300 hover:bg-neutral-50 dark:hover:bg-gray-800"
                >
                  <span className="min-w-0 truncate">{card.title}</span>
                  <span className="shrink-0 text-[11px] font-semibold text-muted-foreground">
                    Move to Quick Answers
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingPromotion(null)}
            >
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Demoting a card names the SECTION it lands in — one component, shared
          with Section 6's Card Layout so the two ask the identical question. */}
      <QuickAnswersDestinationDialog
        open={pendingDemotion !== null}
        topicTitle={pendingDemotion?.title ?? ""}
        groups={draft.groups}
        onPick={demoteIntoGroup}
        onCancel={() => setPendingDemotion(null)}
      />

      <TopicTextEditDialog
        topic={editingTopic}
        open={editingTopic !== null}
        media={data?.media}
        planId={planId}
        onOpenChange={(open) => {
          if (!open) setEditingTopic(null);
        }}
        onSave={saveEditingText}
        // Live-preview the draft: the page beside the panel reflects an added or
        // removed step (and any text change) before it is saved.
        onPreview={(values) => {
          const board = data?.board;
          if (!editingTopic || !board) return;
          const nextBoard = replaceTopicInBoard(
            board,
            previewTopicFromValues(editingTopic, values),
          );
          if (key) {
            void globalMutate(
              key,
              (current: TopicsResponse | undefined) =>
                current ? { ...current, board: nextBoard } : current,
              { revalidate: false },
            );
          }
          onBoardChange?.(nextBoard);
        }}
      />
    </div>
  );
}

/** A compact "edit this card's text" affordance for a question row. */
function EditTextButton({
  title,
  onClick,
}: {
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title="Edit Topic"
      aria-label={`Edit Topic for ${title}`}
      onClick={onClick}
      className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}

export default QuickAnswersBuilder;
