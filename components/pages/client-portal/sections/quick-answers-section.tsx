"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  FileText,
  PlayCircle,
  Search,
  User,
  X,
} from "lucide-react";
import { mix } from "polished";
import { onBrandTextColor } from "@/lib/color-utils";
import {
  HAVE_QUESTIONS_SECTION_ID,
  QUICK_ANSWERS_SECTION_ID,
} from "@/lib/portal-section-anchors";
import { useOptionalClientPortal } from "@/contexts/client-portal-context";
import { resolvePortalPrimaryContact } from "@/lib/portal-primary-contact";
import { portalRadiusValue } from "@/lib/typography-themes";
import {
  CONTRIBUTION_LIMITS_YEAR,
  ELECTIVE_DEFERRAL_LIMIT,
} from "@/lib/plan-contribution-limits";
import { toExternalUrl } from "@/lib/url-utils";
import { splitTextLinks } from "@/lib/text/linkify";
import { topicQuickAnswer } from "@/lib/topics/effective-topic";
import {
  buildTopicUrl,
  readHashTopicSlug,
  readSearchQueryParam,
  topicMatchesHash,
} from "@/lib/topics/deep-link";
import {
  countMatchedTopics,
  filterTopicGroups,
  flattenTopicGroups,
} from "@/lib/topics/search";
import { resolveTopicHref } from "@/lib/topics/link-href";
import { cn } from "@/lib/utils";
import { participantCopy } from "@/lib/participant-copy";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ActionHubPanel } from "./action-hub-panel";
import {
  topicDocumentIdsOf,
  topicDocumentsOf,
  topicVideoIdsOf,
} from "@/lib/topics/text-overrides";
import type {
  ActionHubRow,
  EffectiveTopic,
  PlanMediaDocument,
  PlanMediaMaps,
  PlanMediaVideo,
  TopicGroup,
} from "@/types/topic";

/**
 * "Get Quick Answers" — the second question area on a benefit hub (TF-2).
 *
 * The Featured cards above answer a handful of rich topics; this holds everything
 * else, as the handoff specifies: questions grouped by name, two columns on desktop,
 * with search on top. One answer is open at a time, and a topic lives here OR in
 * Featured — never both, because a placement has one display mode.
 *
 * COLOUR: the handoff calls the reference look a "navy accordion", but navy is only
 * what that demo's brand happens to be. Every surface here is driven by the plan's own
 * tokens — a question bar is `brandColor` filled with `onBrandTextColor(brandColor)` on
 * top, exactly like `components/faq-section.tsx`, and `secondaryColor` is used only
 * for the Action Hub note. Nothing is hard-coded.
 *
 * Layout contract:
 *  - `md` and up: two columns, each a stack of groups. Answers expand in their column,
 *    and the question bars carry a caret for that fold.
 *  - phone (`< md`): the question list is one column. Nothing folds in place — the
 *    caret is hidden, because tapping a question opens the full-screen answer view
 *    (handoff: "a view within the page, not a new page"). That view slides up, keeps
 *    a pinned action bar at the bottom (Close + the topic's CTA), and is a
 *    `pushState` entry, so the browser back button closes it.
 *
 * Content blocks: `quick_answer` and `steps` render here, and the placement CTA sits at
 * the foot of the answer. `documents`, `video` and `contact` blocks resolve in TF-10,
 * where the template schema lands; they are skipped rather than rendered as empty rows.
 */

export interface QuickAnswersSectionProps {
  groups: TopicGroup[];
  brandColor?: string;
  secondaryColor?: string;
  /** Portal base path, so an internal CTA stays inside this plan. */
  basePath?: string;
  /**
   * Action Hub rows per topic slug (`topics.actionHubPanels`, TF-5). An answer whose
   * slug has rows replaces its single CTA with the choice of benefits.
   */
  actionHubPanels?: Record<string, ActionHubRow[]> | null;
  /**
   * The plan's documents and videos, keyed by id, so a topic's attached media
   * resolves to something a participant can open.
   */
  media?: PlanMediaMaps | null;
  /**
   * The benefit category. It resolves the key contact (and that person's booking
   * link) for a CTA whose destination is left to the advisor — "Book a Meeting".
   */
  category?: string;
  /** Explicit scheduling link; wins over the resolved key contact's. */
  advisorBookingUrl?: string;
  /** The plan's login URL, for `{{recordkeeper_url}}` in a topic's copy. */
  recordkeeperUrl?: string;
  /** The provider administering this benefit, for `{{recordkeeper_name}}`. */
  recordkeeperName?: string;
  /** The plan sponsor, for `{{plan_sponsor_name}}`. */
  planSponsorName?: string;
  /**
   * True while the hub is still fetching this benefit's placements
   * (`GET …/benefits/<category>?withTopics=1`). The section then draws its
   * skeleton instead of rendering `null` and popping in after the sections
   * around it, which used to shove the page down as it arrived.
   */
  loading?: boolean;
  /**
   * The Create/Edit Benefit preview is drawing a PHONE.
   *
   * That preview writes the portal into a 390px iframe so Tailwind's `md:`
   * breakpoints evaluate against a phone — but the React tree still runs in the
   * HOST window, so `useMediaQuery` measures the advisor's desktop. The section
   * therefore drew the DESKTOP panel inside the phone frame, where the in-place
   * answers are `hidden md:block` (invisible below `md`): tapping a question did
   * nothing at all. The preview states the layout instead of measuring it.
   *
   * The preview is also not a page, so the phone answer view skips its `#slug`
   * deep link — `window.history` there is the dashboard's, and a preview must not
   * rewrite its URL or push onto its history.
   */
  phonePreview?: boolean;
  className?: string;
}

/** The section heading participants read, above the category row. */
const SECTION_TITLE = "Get Quick Answers to Common Benefits Questions";
const SEARCH_PLACEHOLDER = "Search answers for this benefit";
/** The supporting line under the heading — the skeleton shows it too. */
const SECTION_SUBTITLE =
  "Every other question about this benefit, grouped and searchable.";

/**
 * The free-text search box.
 *
 * HIDDEN, NOT DELETED. The section now leads with a row of category buttons, and
 * those cover the lookup a participant actually does ("where do I find …?" →
 * pick a category). The field, its `?q=` deep-link handling and `filterTopicGroups`
 * all still work and stay wired: flip this to `true` and the box returns above the
 * category row, exactly as before.
 */
const SEARCH_ENABLED = false;

/**
 * The heading block, shared by the live section and its skeleton so the two are the
 * same height and the swap cannot shift the page.
 */
function QuickAnswersHeading() {
  return (
    <div className="mb-8 text-center">
      {/* `text-gray-900`, matching the "How Can We Help You Today?" heading: the
          two section titles read as a pair, and neither takes the plan's brand
          colour. */}
      <h2 className="mx-auto font-dm-serif text-2xl leading-tight text-gray-900 sm:text-3xl lg:whitespace-nowrap lg:text-4xl">
        {SECTION_TITLE}
      </h2>
      <p className="mx-auto mt-2 max-w-2xl font-red-hat text-sm text-neutral-600 sm:text-base">
        {SECTION_SUBTITLE}
      </p>
    </div>
  );
}

/**
 * The section's placeholder while the hub's topics are in flight.
 *
 * The section renders nothing until the benefit read answers, so on a hub page it
 * used to appear seconds after the sections around it — and pushed them down when it
 * did. This claims the section's frame on first paint: the same anchor id, heading,
 * search field and two-column rhythm the answer list will occupy, so the answers swap
 * in without a jump.
 */
function QuickAnswersSkeleton({ className }: { className?: string }) {
  return (
    <section
      id={QUICK_ANSWERS_SECTION_ID}
      aria-busy="true"
      data-testid="quick-answers-skeleton"
      className={cn(
        "w-full scroll-mt-24 bg-neutral-50 py-16 sm:scroll-mt-28 lg:py-20 lg:scroll-mt-32",
        className,
      )}
    >
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <QuickAnswersHeading />

        {/* The categories take the shape they will actually have: a STACK of
            full-width rows on a phone, one row of chips from `md` — so the
            answers swap in without a jump on either layout. */}
        <div
          className="mb-6 flex flex-col gap-2 md:flex-row"
          aria-hidden="true"
        >
          {[0, 1, 2, 3].map((chip) => (
            <Skeleton
              key={chip}
              className="h-12 w-full md:h-10 md:w-36 md:shrink-0"
              style={{ borderRadius: portalRadiusValue() }}
            />
          ))}
        </div>

        <p className="sr-only" role="status">
          Loading this benefit&rsquo;s answers…
        </p>

        <div className="grid gap-2 md:grid-cols-2" aria-hidden="true">
          {[0, 1, 2, 3].map((question) => (
            <Skeleton
              key={question}
              className="h-[46px] w-full"
              style={{ borderRadius: portalRadiusValue(1.5) }}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * TF-7: the matcher lives in `lib/topics/search.ts`.
 *
 * It is shared rather than local because the same rule has to hold wherever a query is
 * typed — this section today, the Navigator's Ask box later — and because the
 * acceptance case ("loan" finds 401(k) loans) belongs in a unit test.
 */

/**
 * Answer copy with the addresses in it made clickable.
 *
 * Advisors write "You can see your personal estimate at ssa.gov/myaccount." and
 * "Log in at {{recordkeeper_url}}." as prose; the token becomes a full URL. A
 * reader had no way to follow either, so every address is an anchor that opens in
 * a new tab. Copy with no address renders as one plain string — no wrapper, no
 * extra markup.
 */
function LinkedText({ text, color }: { text: string; color: string }) {
  const segments = splitTextLinks(text);
  if (!segments.some((segment) => segment.type === "link")) {
    return <>{text}</>;
  }

  return (
    <>
      {segments.map((segment, index) =>
        segment.type === "link" ? (
          <a
            key={`${segment.href}-${index}`}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-1 underline-offset-2 transition-opacity hover:opacity-80"
            style={{ color }}
          >
            {segment.value}
          </a>
        ) : (
          <Fragment key={`text-${index}`}>{segment.value}</Fragment>
        ),
      )}
    </>
  );
}

/** A question's shape, shown as a small chip the way today's rich questions do. */
function topicChip(topic: EffectiveTopic): string | null {
  const steps = topic.bodyBlocks.find((block) => block.type === "steps");
  if (steps && steps.type === "steps") {
    return `${steps.steps.length} steps`;
  }
  return null;
}

/** A placement CTA, resolved once so the answer body and the phone action bar agree. */
interface ResolvedTopicCta {
  label: string;
  href: string;
  external: boolean;
}

/**
 * The topic's CTA, destination and all.
 *
 * A placement CTA can carry its own destination. When it does not, its `target`
 * decides: the plan's login URL, the advisor's booking link, or the contact band.
 * A label that names the advisor is the fallback for older rows.
 */
function resolveTopicCta(
  topic: EffectiveTopic,
  options: {
    basePath: string;
    advisorBookingUrl?: string;
    recordkeeperUrl?: string;
  },
): ResolvedTopicCta | null {
  const label = (topic.cta?.label ?? "").trim();
  if (!label) return null;

  const { basePath, advisorBookingUrl, recordkeeperUrl } = options;
  // `specialist` is the participant-facing word for the same person: a label
  // written either way still hands off to their booking link.
  const labelImpliesAdvisor =
    /book|advisor|specialist|talk|review|counsel/i.test(label);
  const target =
    topic.cta?.target ?? (labelImpliesAdvisor ? "advisor" : "recordkeeper");
  const targetUrl =
    target === "recordkeeper"
      ? toExternalUrl(recordkeeperUrl)
      : target === "advisor"
        ? advisorBookingUrl
        : `#${HAVE_QUESTIONS_SECTION_ID}`;
  const resolved = resolveTopicHref(
    topic.cta?.destination || targetUrl || `#${HAVE_QUESTIONS_SECTION_ID}`,
    basePath,
  );

  return {
    label: participantCopy(label),
    href: resolved.href || "#",
    external: resolved.external,
  };
}

/** The answer body: quick answer, then steps, then the placement CTA. */
function TopicAnswer({
  topic,
  brandColor,
  secondaryColor,
  basePath,
  actionHubRows,
  media,
  advisorBookingUrl,
  recordkeeperUrl,
  fillTokens,
  showCta = true,
}: {
  topic: EffectiveTopic;
  brandColor: string;
  secondaryColor: string;
  basePath: string;
  /** TF-5: the other benefits this action applies to, when it is an Action Hub. */
  actionHubRows?: ActionHubRow[];
  /** The plan's media, so this answer's attached documents/videos can be opened. */
  media?: PlanMediaMaps | null;
  /**
   * The advisor's scheduling link. A CTA with no destination — "Book a Meeting" —
   * goes here; with none set it goes to the Have Questions band, where the
   * advisor's card lives.
   */
  advisorBookingUrl?: string;
  /** The plan's login URL, for a CTA that targets the recordkeeper. */
  recordkeeperUrl?: string;
  /** Replaces the per-plan `{{tokens}}` a topic's copy may contain. */
  fillTokens: (text: string) => string;
  /**
   * Whether to draw the placement CTA here. The phone view passes `false` and
   * prints it in its pinned action bar instead, so a long answer cannot bury it.
   */
  showCta?: boolean;
}) {
  const quickAnswer = fillTokens(topicQuickAnswer(topic));
  const hasActionHub = !!actionHubRows && actionHubRows.length > 0;
  /** The answer's Video / Contact blocks, drawn as small resource chips. */
  const resources: { kind: "video" | "contact"; label: string }[] = [];
  for (const block of topic.bodyBlocks) {
    if (block.type === "video" && block.videoId) {
      resources.push({ kind: "video", label: fillTokens(block.videoId) });
    }
    if (block.type === "contact" && block.contactId) {
      resources.push({ kind: "contact", label: fillTokens(block.contactId) });
    }
  }
  const resolvedCta = resolveTopicCta(topic, {
    basePath,
    advisorBookingUrl,
    recordkeeperUrl,
  });

  // The video a media chip is currently playing, if any.
  const [activeVideo, setActiveVideo] = useState<PlanMediaVideo | null>(null);
  // The plan media this topic attaches, resolved to titles + URLs.
  const attachedDocuments: PlanMediaDocument[] = topicDocumentIdsOf(topic)
    .map((id) => media?.documents[id])
    .filter((document): document is PlanMediaDocument => Boolean(document));
  const attachedVideos: PlanMediaVideo[] = topicVideoIdsOf(topic)
    .map((id) => media?.videos[id])
    .filter((video): video is PlanMediaVideo => Boolean(video));
  /**
   * Documents that belong to this ANSWER alone — a title + link stored on the
   * placement. They are not in the plan's library, so they never appear on the
   * benefit's Documents & Forms list.
   */
  const topicDocuments = topicDocumentsOf(topic);

  return (
    <div className="space-y-3">
      {quickAnswer && (
        <p className="font-red-hat text-[15px] leading-relaxed text-neutral-700 sm:text-base">
          <LinkedText text={quickAnswer} color={brandColor} />
        </p>
      )}

      {topic.bodyBlocks.map((block, index) => {
        if (block.type !== "steps") return null;
        return (
          <ol
            key={`steps-${index}`}
            className="list-decimal space-y-1 pl-5 font-red-hat text-[15px] leading-relaxed text-neutral-700 marker:font-semibold"
          >
            {/* Steps animate INWARD when they are created (and back out when a
                step is removed) — live while the advisor edits them. `initial={false}`
                keeps the first participant paint static. */}
            {/* `mode="popLayout"` pops a removed step out of the list flow the
                instant it leaves, so the remaining steps close up immediately. */}
            <AnimatePresence initial={false} mode="popLayout">
              {block.steps.map((step, stepIndex) => (
                <motion.li
                  key={stepIndex}
                  layout
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.92 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                >
                  <LinkedText text={fillTokens(step)} color={brandColor} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
        );
      })}

      {/* Video / Contact — the handoff's resource blocks. Document blocks carry
          ids that resolve in TF-10, so they are skipped rather than printed as
          identifiers. */}
      {resources.length > 0 && (
        <div
          data-testid="quick-answer-resources"
          className="flex flex-wrap gap-2"
        >
          {resources.map((resource) => (
            <span
              key={`${resource.kind}-${resource.label}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1 font-red-hat text-[12px] text-neutral-700"
            >
              {resource.kind === "video" ? (
                <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <User className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {resource.label}
            </span>
          ))}
        </div>
      )}

      {/* Documents & videos attached to this answer: the plan's library, then the
          documents that belong to this answer alone. A document opens in a new
          tab; a video plays in a lightbox. */}
      {(attachedDocuments.length > 0 ||
        attachedVideos.length > 0 ||
        topicDocuments.length > 0) && (
        <div data-testid="quick-answer-media" className="flex flex-wrap gap-2">
          {attachedDocuments.map((document) => (
            <a
              key={`doc-${document.id}`}
              href={document.url}
              target="_blank"
              rel="noopener noreferrer"
              data-resource-kind="plan-document"
              className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1 font-red-hat text-[12px] text-neutral-700 transition-colors hover:border-neutral-300 hover:text-neutral-900"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="max-w-[16rem] truncate">{document.title}</span>
            </a>
          ))}
          {/* This answer's OWN documents — they exist only on this card. */}
          {topicDocuments.map((document) => (
            <a
              key={`topic-doc-${document.url}`}
              href={document.url}
              target="_blank"
              rel="noopener noreferrer"
              data-resource-kind="topic-document"
              className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1 font-red-hat text-[12px] text-neutral-700 transition-colors hover:border-neutral-300 hover:text-neutral-900"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="max-w-[16rem] truncate">{document.title}</span>
            </a>
          ))}
          {attachedVideos.map((video) => (
            <button
              key={`video-${video.id}`}
              type="button"
              onClick={() => setActiveVideo(video)}
              className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1 font-red-hat text-[12px] text-neutral-700 transition-colors hover:border-neutral-300 hover:text-neutral-900"
            >
              <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="max-w-[16rem] truncate">{video.title}</span>
            </button>
          ))}
        </div>
      )}

      {/* The Action Hub panel IS the CTA when there is a choice to make. With one
          row it collapses to a single button, so both cases land here. */}
      {hasActionHub ? (
        <ActionHubPanel
          rows={actionHubRows}
          brandColor={brandColor}
          basePath={basePath}
          ctaLabel={topic.cta?.label}
        />
      ) : resolvedCta && showCta ? (
        <div className="pt-1">
          <a
            href={resolvedCta.href}
            {...(resolvedCta.external
              ? { target: "_blank", rel: "noopener noreferrer" }
              : {})}
            className="inline-flex min-h-10 items-center justify-center px-5 py-2 text-xs font-semibold uppercase tracking-[0.1em] transition-opacity hover:opacity-90"
            style={{
              backgroundColor: brandColor,
              color: onBrandTextColor(brandColor),
              borderRadius: portalRadiusValue(),
            }}
          >
            {resolvedCta.label}
          </a>
        </div>
      ) : null}

      {topic.isActionHub && (
        <p
          className="font-red-hat text-[12px] font-semibold uppercase tracking-[0.08em]"
          style={{ color: secondaryColor }}
        >
          Applies to more than one benefit
        </p>
      )}

      {/* Lightbox for an attached video — opened here so the reader keeps their place. */}
      <Dialog
        open={activeVideo !== null}
        onOpenChange={(next) => {
          if (!next) setActiveVideo(null);
        }}
      >
        <DialogContent overlayClassName="z-[120]" className="z-[120] max-w-2xl">
          <DialogHeader>
            <DialogTitle>{activeVideo?.title ?? "Video"}</DialogTitle>
          </DialogHeader>
          {activeVideo && (
            <div className="space-y-2">
              <video
                src={activeVideo.videoUrl}
                controls
                autoPlay
                className="w-full rounded-lg bg-black"
              />
              <a
                href={activeVideo.videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block font-red-hat text-[12px] text-neutral-600 underline"
              >
                Open in a new tab
              </a>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function QuickAnswersSection({
  groups,
  brandColor = "#1F3A60",
  secondaryColor = "#6B7280",
  basePath = "",
  actionHubPanels,
  media,
  category,
  advisorBookingUrl,
  recordkeeperUrl,
  recordkeeperName,
  planSponsorName,
  loading = false,
  phonePreview = false,
  className,
}: QuickAnswersSectionProps) {
  // The plan's key contact for this benefit owns the scheduling link a
  // destination-less CTA ("Book a Meeting") points at.
  const portal = useOptionalClientPortal();
  const keyContact = resolvePortalPrimaryContact(
    (portal.clientData as any)?.keyContacts,
    category,
  );
  const resolvedBookingUrl = toExternalUrl(
    advisorBookingUrl || keyContact?.schedulingUrl,
  );
  const resolvedLoginUrl = toExternalUrl(recordkeeperUrl);
  /** The per-plan values a topic's copy may name. */
  const fillTokens = (text: string) => {
    if (!text) return text;
    const advisorName = String(
      keyContact?.fullName || keyContact?.name || "",
    ).trim();
    const advisorFirm = String(
      keyContact?.companyName || keyContact?.company || "",
    ).trim();
    // Stored copy ("Talk to an Advisor", "your advisor can help") reads as
    // "Specialist" on the portal.
    return participantCopy(
      text
      .replace(
        /\{\{recordkeeper_url\}\}/g,
        resolvedLoginUrl || "your recordkeeper's website",
      )
      .replace(
        /\{\{recordkeeper_name\}\}/g,
        (recordkeeperName || "").trim() || "your recordkeeper",
      )
      // The key contact is the participant's SPECIALIST; the token keeps its name
      // so every stored answer that already uses it keeps resolving.
      .replace(/\{\{advisor_name\}\}/g, advisorName || "your specialist")
      .replace(
        /\{\{advisor_firm\}\}/g,
        advisorFirm || "your specialist's firm",
      )
      .replace(
        /\{\{plan_sponsor_name\}\}/g,
        (planSponsorName || "").trim() || "your employer",
      )
        // Annual IRS figures — global values, updated each January.
        .replace(/\{\{plan_year\}\}/g, String(CONTRIBUTION_LIMITS_YEAR))
        .replace(/\{\{deferral_limit\}\}/g, ELECTIVE_DEFERRAL_LIMIT),
    );
  };

  /**
   * Which of the two layouts to DRAW.
   *
   * Not a CSS-only split: the phone stack and the desktop panel list the same
   * questions, so leaving both in the DOM would read every question twice to a
   * screen reader (and make every "the question button" query ambiguous). The
   * server renders the desktop layout — `serverFallback: false` — and a phone
   * swaps to the stack on its first measured frame.
   */
  const measuredPhone = useMediaQuery("(max-width: 767px)", false);
  // See `phonePreview`: the phone preview cannot be measured from here — the
  // iframe is 390px but the JS holding this hook is the desktop dashboard's — so
  // that caller states the layout instead of letting `matchMedia` answer for the
  // wrong window.
  const isPhone = phonePreview || measuredPhone;

  /**
   * The "this category is selected" fill.
   *
   * A wash of the plan's primary colour — light enough for the category name to
   * stay readable on it. The desktop category chip and the phone's OPEN accordion
   * header both wear it, so the two layouts mark the active category the same way
   * (the phone used to fill the header with the solid brand colour instead).
   */
  const activeCategoryBackground = mix(0.88, "#ffffff", brandColor);

  const [query, setQuery] = useState("");
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  /** Phone-only answer view. Kept apart so the two layouts cannot fight. */
  const [mobileSlug, setMobileSlug] = useState<string | null>(null);

  const allTopics = useMemo(() => flattenTopicGroups(groups), [groups]);

  const filteredGroups = useMemo(
    () => filterTopicGroups(groups, query),
    [groups, query],
  );

  const visibleCount = countMatchedTopics(filteredGroups);

  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);

  /**
   * The ONE category a phone has open — the stack is an accordion, not a list.
   *
   * Three states on purpose:
   *  - `undefined`: nothing chosen yet, which resolves to the FIRST category, so
   *    the section opens with one group showing and no state to keep in step when
   *    the list changes (a reload, a `?q=` link);
   *  - a group id: that category is open and every other one is closed;
   *  - `null`: the reader closed the open one, so the stack is fully folded.
   */
  const [openMobileGroupId, setOpenMobileGroupId] = useState<
    string | null | undefined
  >(undefined);

  // `filteredGroups` IS `visibleGroups`; it is simply declared first, so the
  // default can be read here without a second render.
  const resolvedMobileGroupId =
    openMobileGroupId === undefined
      ? (filteredGroups[0]?.id ?? null)
      : openMobileGroupId;

  const toggleMobileGroup = (groupId: string) =>
    setOpenMobileGroupId((current) => {
      const openId =
        current === undefined ? (filteredGroups[0]?.id ?? null) : current;
      // Opening a category closes the one that was open; tapping the open one
      // folds it away.
      return openId === groupId ? null : groupId;
    });

  /**
   * The category row's source.
   *
   * `filteredGroups`, not `groups`: a `?q=` link can still narrow the set even
   * though the search box is hidden, and a category that no longer matches must
   * not stay selected. Falls back to the first category so the section always
   * shows one.
   */
  const visibleGroups = filteredGroups;
  const activeGroup =
    visibleGroups.find((group) => group.id === activeGroupId) ??
    visibleGroups[0] ??
    null;

  const selectGroup = (group: TopicGroup) => {
    setActiveGroupId(group.id);
    // An answer left open in the previous category would hang open under a list
    // that no longer contains it.
    setOpenSlug(null);
    syncHash(null);
  };

  /**
   * `?q=` (TF-7): a link can open the hub already filtered, and typing keeps the URL
   * in step so the filtered view is shareable. `replaceState` — never `pushState` — so
   * typing does not bury the previous page under a history entry per keystroke.
   */
  const syncQuery = (next: string) => {
    setQuery(next);
    // The preview is not a page: its `?q=` must not rewrite the dashboard's URL.
    if (phonePreview) return;
    try {
      const url = new URL(window.location.href);
      if (next.trim()) url.searchParams.set("q", next);
      else url.searchParams.delete("q");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    } catch {
      // History can be unavailable (sandboxed frames); search still works.
    }
  };

  useEffect(() => {
    const fromUrl = readSearchQueryParam(window.location.search);
    if (fromUrl) setQuery(fromUrl);
  }, []);

  const mobileTopic = allTopics.find((topic) => topic.slug === mobileSlug) ?? null;

  /**
   * The phone answer view, and its pinned action bar.
   *
   * The bar carries a Close button always, plus the topic's own CTA when it has
   * one — unless the topic is an Action Hub, whose panel already IS the call to
   * action and would otherwise be repeated. `resolveTopicCta` is the same helper
   * the desktop answer uses, so the two can never point at different places.
   */
  const mobileActionHubRows = mobileTopic
    ? actionHubPanels?.[mobileTopic.slug]
    : undefined;
  const mobileCta =
    mobileTopic &&
    !(mobileActionHubRows && mobileActionHubRows.length > 0)
      ? resolveTopicCta(mobileTopic, {
          basePath,
          advisorBookingUrl: resolvedBookingUrl,
          recordkeeperUrl: resolvedLoginUrl,
        })
      : null;

  // A deep link (`#401k-loans`) opens that answer on first paint.
  useEffect(() => {
    const fromHash = readHashTopicSlug(window.location.hash);
    if (!fromHash) return;
    const match = allTopics.find((topic) => topicMatchesHash(topic, fromHash));
    if (match) setOpenSlug(match.slug);
    // Only re-run when the answer set itself changes.
  }, [allTopics]);

  // Browser back closes the phone answer view (it was pushed, not replaced).
  useEffect(() => {
    const onPopState = () => {
      const state = (window.history.state || {}) as { topicSlug?: string };
      setMobileSlug(state.topicSlug ?? null);
      if (!state.topicSlug) setOpenSlug(null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  /** Put the open answer in the URL, so the link is shareable. */
  const syncHash = (slug: string | null) => {
    // The preview is not a page: its `#slug` must not rewrite the dashboard's URL.
    if (phonePreview) return;
    try {
      window.history.replaceState(
        window.history.state,
        "",
        buildTopicUrl(window.location.href, slug),
      );
    } catch {
      // History is unavailable (sandboxed frame); the panel still works.
    }
  };

  const toggleTopic = (topic: EffectiveTopic) => {
    if (isPhone) {
      setMobileSlug(topic.slug);
      // Only a real page pushes an entry, so the browser back button closes the
      // answer. In the preview `window.history` is the dashboard's.
      if (!phonePreview) {
        try {
          window.history.pushState(
            { topicSlug: topic.slug },
            "",
            buildTopicUrl(window.location.href, topic.slug),
          );
        } catch {
          /* see syncHash */
        }
      }
      return;
    }

    const next = openSlug === topic.slug ? null : topic.slug;
    setOpenSlug(next);
    syncHash(next);
  };

  const closeMobile = () => {
    setMobileSlug(null);
    // Nothing was pushed in the preview, so there is nothing to step back to.
    if (phonePreview) return;
    if ((window.history.state as { topicSlug?: string } | null)?.topicSlug) {
      window.history.back();
    }
  };

  /**
   * One question's bar.
   *
   * `testId` is a parameter because the phone stack draws the same questions as
   * the desktop panel: two nodes with one test id would make every query
   * ambiguous, so the phone copy names itself (`quick-answer-question-mobile`).
   */
  const questionButton = (
    topic: EffectiveTopic,
    testId = "quick-answer-question",
    controlsId = `quick-answer-${topic.slug}`,
  ) => {
    const isOpen = openSlug === topic.slug;
    const chip = topicChip(topic);

    return (
      <button
        key={topic.slug}
        type="button"
        aria-expanded={isOpen}
        aria-controls={controlsId}
        onClick={() => toggleTopic(topic)}
        data-testid={testId}
        // CLOSED: a plain white bar with the question in the plan's colour — the
        // card around it carries the shadow, because the card clips its corners
        // and would cut a shadow drawn inside it.
        // OPEN: the plan's colour fills the bar, and the label flips to whatever
        // is readable on it. Only one can be open, so the coloured bar IS the
        // "this one" marker — no extra icon needed.
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-200 sm:px-5"
        style={{
          backgroundColor: isOpen ? brandColor : "#ffffff",
          color: isOpen ? onBrandTextColor(brandColor) : brandColor,
        }}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-red-hat text-[13px] font-semibold leading-snug sm:text-sm">
            {topic.title}
          </span>
          {chip && (
            <span
              className="rounded-full px-2 py-0.5 font-red-hat text-[10px] font-bold uppercase tracking-[0.08em]"
              // The chip follows the bar: a translucent white pill on the filled
              // (open) bar, a wash of the brand on the white (closed) one — on
              // white, white-on-white made it disappear.
              style={{
                backgroundColor: isOpen
                  ? "rgba(255,255,255,0.18)"
                  : mix(0.9, "#ffffff", brandColor),
                color: isOpen ? onBrandTextColor(brandColor) : brandColor,
              }}
            >
              {chip}
            </span>
          )}
        </span>
        {/* Phones: the bar opens the full-screen answer, so it carries a "go"
            affordance — a chevron in a circle, in the plan's primary colour. The
            circle keeps a wash of the brand behind it so it stays visible on a
            plan whose primary colour is very light, and the icon itself stays
            the plain brand colour. */}
        {/* `hidden max-md:flex`, not `flex md:hidden`: the base state is hidden
            and the phone range turns it on, so a desktop header can never draw
            it whatever order the display utilities land in. */}
        <span
          data-testid="quick-answer-open-arrow"
          className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full border max-md:flex"
          style={{
            borderColor: brandColor,
            backgroundColor: mix(0.9, "#ffffff", brandColor),
            color: brandColor,
          }}
          aria-hidden="true"
        >
          <ChevronRight className="h-4 w-4" />
        </span>

        <ChevronDown
          className={cn(
            // From `md` up the answer really does expand in place, so the caret
            // is drawn there — and on a phone it would promise a fold that does
            // not exist, which is why it is hidden below `md`.
            "hidden h-4 w-4 shrink-0 transition-transform duration-300 md:block",
            isOpen && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>
    );
  };

  /**
   * One question as a CARD.
   *
   * The desktop panel and the phone stack draw the same card; only the desktop
   * one carries an in-place answer, because a phone opens the full-screen view
   * instead. `idPrefix` keeps the two copies' element ids apart.
   */
  const questionCard = (
    topic: EffectiveTopic,
    options: { testId: string; idPrefix: string; withAnswer: boolean },
  ) => {
    const isOpen = openSlug === topic.slug;
    return (
      <div
        key={topic.slug}
        id={`${options.idPrefix}-card-${topic.slug}`}
        className={cn(
          "group overflow-hidden border border-neutral-200 bg-white transition-shadow duration-200",
          isOpen ? "shadow-none" : "shadow-sm hover:shadow-md",
        )}
        style={{ borderRadius: portalRadiusValue(1.5) }}
      >
        {questionButton(
          topic,
          options.testId,
          // The phone copy has no body on this page — the answer is the sheet.
          options.withAnswer ? `quick-answer-${topic.slug}` : undefined,
        )}

        {options.withAnswer && (
          <div id={`quick-answer-${topic.slug}`} className="hidden md:block">
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  key="answer"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{
                    duration: 0.24,
                    ease: [0.22, 1, 0.36, 1] as [
                      number,
                      number,
                      number,
                      number,
                    ],
                  }}
                  className="overflow-hidden"
                >
                  <div className="border-t border-neutral-200 px-4 py-3 sm:px-5">
                    <TopicAnswer
                      topic={topic}
                      media={media}
                      brandColor={brandColor}
                      secondaryColor={secondaryColor}
                      basePath={basePath}
                      actionHubRows={actionHubPanels?.[topic.slug]}
                      advisorBookingUrl={resolvedBookingUrl}
                      recordkeeperUrl={resolvedLoginUrl}
                      fillTokens={fillTokens}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    );
  };

  // The hub is still fetching this benefit's placements: draw the section's frame so
  // it does not arrive late and shove the page down. Only while there is nothing to
  // show — a revalidation over data already on screen must not flash a skeleton.
  if (loading && allTopics.length === 0) {
    return <QuickAnswersSkeleton className={className} />;
  }

  // A location with nothing visible renders nothing — no header, no search box.
  if (allTopics.length === 0) return null;

  return (
    <section
      id={QUICK_ANSWERS_SECTION_ID}
      className={cn(
        "w-full scroll-mt-24 bg-neutral-50 py-16 sm:scroll-mt-28 lg:py-20 lg:scroll-mt-32",
        className,
      )}
    >
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* The heading is allowed the full column width and, from `lg` up, is kept on
            ONE line — at the same type size. The old `max-w-2xl` wrapper forced a break
            mid-sentence on desktop. Only the supporting line stays narrow. The block
            itself is shared with the skeleton, so the two cannot drift apart. */}
        <QuickAnswersHeading />

        {/* Free-text search — hidden for now, not deleted. `SEARCH_ENABLED` above
            puts it back exactly as it was, `?q=` deep links and all. */}
        {SEARCH_ENABLED && (
          <div className="mx-auto mb-6 max-w-2xl">
            <label className="relative block">
              <span className="sr-only">{SEARCH_PLACEHOLDER}</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => syncQuery(event.target.value)}
                placeholder={SEARCH_PLACEHOLDER}
                data-testid="quick-answers-search"
                className="h-11 w-full border border-neutral-300 bg-white pl-9 pr-9 font-red-hat text-sm text-neutral-800 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none"
                style={{ borderRadius: portalRadiusValue() }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => syncQuery("")}
                  aria-label="Clear the search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-neutral-400 hover:text-neutral-700"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </label>

            <p className="mt-2 text-center font-red-hat text-[12px] text-neutral-500">
              {visibleCount === 0
                ? "No answers match that search."
                : `${visibleCount} answer${visibleCount === 1 ? "" : "s"}`}
            </p>
          </div>
        )}

        {/* The category row — `md` AND UP ONLY.
            On a phone the categories are a STACK (below): a sideways scrolling
            strip hid every category but one, and finding the rest meant dragging
            the row. On a wide screen the same chips fit in one row, where a
            slider is the compact, familiar shape.
            Shown for ONE category too: the row carries the name of what is listed
            below it, so a benefit with a single group still says which group it
            is instead of starting at a bare stack of questions. */}
        {visibleGroups.length > 0 && (
          <>
            {!isPhone && (
            <div className="mb-6">
              <div className="relative flex justify-center">
                <div
                  role="tablist"
                  aria-label="Answer categories"
                  data-testid="quick-answer-categories"
                  className="flex max-w-full min-w-0 snap-x snap-mandatory gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
            {visibleGroups.map((group) => {
              const isActive = activeGroup?.id === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid="quick-answer-category"
                  onClick={() => selectGroup(group)}
                  // The SELECTED chip wears the portal header's own "you are here"
                  // treatment — `text-gray-900`, a brand-coloured underline and a
                  // wash of the brand (never the brand itself) — so the two
                  // navigation rows on a hub page mean the same thing. See
                  // `navLinkClass` / `navLinkStyle` in `portal-header.tsx`.
                  // `min-w-[56%]` on a phone is what makes two chips read as a
                  // SLIDER: two of them plus the gap are wider than the screen,
                  // so the second is visibly cut and the row announces itself as
                  // scrollable. From `md` the chips size to their labels.
                  className={cn(
                    "min-w-[56%] shrink-0 snap-start truncate border-0 border-b-2 px-4 py-2 text-center font-red-hat text-[13px] font-semibold transition-colors duration-200 md:min-w-0",
                    isActive
                      ? "text-gray-900"
                      : "border-transparent bg-white text-gray-600 hover:bg-neutral-50 hover:text-gray-900",
                  )}
                  style={{
                    borderRadius: portalRadiusValue(),
                    ...(isActive
                      ? {
                          borderBottomColor: brandColor,
                          backgroundColor: activeCategoryBackground,
                        }
                      : {}),
                  }}
                >
                  {group.name}
                </button>
              );
            })}
                </div>
              </div>
            </div>
            )}

            {/* A hairline between the strip and the first answer. Desktop only —
                the phone's stack brings its own edges. */}
            {!isPhone && (
            <div
              aria-hidden="true"
              data-testid="quick-answer-categories-divider"
              className="mb-6 h-px w-full bg-neutral-300/70"
            />
            )}

            {/* PHONES: every category, STACKED, as an accordion. No slider: a
                category is a full-width button and its questions sit directly
                beneath. ONE category is open at a time — the first on arrival —
                so the stack never turns into a wall of questions. */}
            {isPhone && (
            <div
              data-testid="quick-answer-mobile-groups"
              className="mb-6 space-y-3"
            >
              {visibleGroups.map((group) => {
                const collapsed = group.id !== resolvedMobileGroupId;
                return (
                  <div
                    key={group.id}
                    className="overflow-hidden border border-neutral-200 bg-white shadow-sm"
                    style={{ borderRadius: portalRadiusValue(1.5) }}
                  >
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      aria-controls={`quick-answer-mobile-group-${group.id}`}
                      data-testid="quick-answer-mobile-group"
                      onClick={() => toggleMobileGroup(group.id)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left font-red-hat text-[13px] font-semibold transition-colors duration-200"
                      style={{
                        // Closed: a plain white bar with the category in the
                        // plan's colour. Open: the desktop category chip's wash of
                        // the primary colour fills it — the same "this one is
                        // open" signal the desktop nav uses — and the label stays
                        // in the plan's colour, which reads on the light wash.
                        backgroundColor: collapsed
                          ? "#ffffff"
                          : activeCategoryBackground,
                        color: brandColor,
                      }}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {group.name}
                      </span>
                      {/* The topic count, in brackets — it reads as a note beside
                          the category rather than part of its name. */}
                      <span className="shrink-0 font-red-hat text-[11px] font-semibold opacity-70">
                        ({group.topics.length})
                      </span>
                      <ChevronDown
                        className={cn(
                          "h-4 w-4 shrink-0 transition-transform duration-300",
                          !collapsed && "rotate-180",
                        )}
                        aria-hidden="true"
                      />
                    </button>
                    {/* The topics unfold rather than appearing in one frame —
                        the same height-and-fade the desktop answers use, so the
                        two layouts move the same way. `initial={false}` keeps the
                        category that starts open already-open on first paint. */}
                    <AnimatePresence initial={false}>
                      {!collapsed && (
                        <motion.div
                          key="topics"
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{
                            duration: 0.24,
                            ease: [0.22, 1, 0.36, 1] as [
                              number,
                              number,
                              number,
                              number,
                            ],
                          }}
                          className="overflow-hidden"
                        >
                          <div
                            id={`quick-answer-mobile-group-${group.id}`}
                            className="space-y-1.5 border-t border-neutral-200 p-1.5"
                          >
                            {group.topics.map((topic) =>
                              questionCard(topic, {
                                testId: "quick-answer-question-mobile",
                                idPrefix: "quick-answer-mobile",
                                withAnswer: false,
                              }),
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
            )}
          </>
        )}

        {/* The selected category's questions, two columns from `md`. The phone
            layout is the same list; tapping a question opens the full-screen
            view below. It is the `tabpanel` for the chip row above, labelled by
            the active category — no second copy of the name on screen.

            `items-start` is load-bearing. Grid items stretch to the row's height
            by default, so opening one answer made its NEIGHBOUR's white card
            grow to the same height — a second "open" card with nothing in it.
            Start-aligned items keep every card the height of its own content. */}
        {!isPhone && (
        <div
          role="tabpanel"
          aria-label={activeGroup?.name}
          data-testid="quick-answer-panel"
          // A phone reads the stacked categories above instead.
          className="grid items-start gap-2 md:grid-cols-2"
        >
          {activeGroup?.topics.map((topic) =>
            questionCard(topic, {
              testId: "quick-answer-question",
              idPrefix: "quick-answer",
              withAnswer: true,
            }),
          )}
        </div>
        )}
      </div>

      {/* Phone answer view: a view within the page, with a back arrow. It
          slides up from the bottom edge so it reads as a sheet arriving over
          the list rather than a new page replacing it — and `AnimatePresence`
          keeps it mounted long enough to slide back down on close. */}
      <AnimatePresence>
        {mobileTopic && (
          <motion.div
            className="fixed inset-0 z-[70] flex flex-col bg-white md:hidden"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{
              duration: 0.32,
              ease: [0.22, 1, 0.36, 1] as [number, number, number, number],
            }}
            role="dialog"
            aria-modal="true"
            aria-label={mobileTopic.title}
            data-testid="quick-answer-fullscreen"
          >
            <div
              className="flex items-center gap-3 px-4 py-3"
              style={{
                backgroundColor: brandColor,
                color: onBrandTextColor(brandColor),
              }}
            >
              <button
                type="button"
                onClick={closeMobile}
                aria-label="Back to the question list"
                className="shrink-0 rounded-full p-1.5 transition-colors hover:bg-white/15"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <p className="min-w-0 truncate font-red-hat text-sm font-semibold">
                {mobileTopic.title}
              </p>
            </div>

            {/* The answer is the only scrollable region. The action bar below
                is a sibling, so it stays pinned however long the answer is. */}
            <div className="flex-1 overflow-y-auto px-4 py-4">
              <TopicAnswer
                topic={mobileTopic}
                media={media}
                brandColor={brandColor}
                secondaryColor={secondaryColor}
                basePath={basePath}
                actionHubRows={mobileActionHubRows}
                advisorBookingUrl={resolvedBookingUrl}
                recordkeeperUrl={resolvedLoginUrl}
                fillTokens={fillTokens}
                // Its CTA lives in the pinned bar below instead.
                showCta={false}
              />
            </div>

            {/* Pinned phone action bar. The buttons stack full-width so each
                label stays on ONE line whatever the CTA is called. The extra
                bottom padding lifts them clear of the home-indicator area,
                which was clipping their lower edge on an iPhone 14 Pro. */}
            <div
              data-testid="quick-answer-mobile-actions"
              className="shrink-0 border-t border-neutral-200 bg-white px-4 pb-[calc(1.75rem_+_env(safe-area-inset-bottom,0px))] pt-3"
            >
              <div className="flex flex-col gap-2">
                {mobileCta ? (
                  <a
                    href={mobileCta.href}
                    {...(mobileCta.external
                      ? { target: "_blank", rel: "noopener noreferrer" }
                      : {})}
                    data-testid="quick-answer-mobile-cta"
                    className="inline-flex min-h-11 w-full items-center justify-center truncate whitespace-nowrap px-4 text-xs font-semibold uppercase tracking-[0.1em] transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: brandColor,
                      color: onBrandTextColor(brandColor),
                      borderRadius: portalRadiusValue(),
                    }}
                  >
                    {mobileCta.label}
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={closeMobile}
                  aria-label="Close the answer"
                  className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap border border-neutral-300 px-4 text-xs font-semibold uppercase tracking-[0.1em] text-neutral-700 transition-colors hover:bg-neutral-100"
                  style={{ borderRadius: portalRadiusValue() }}
                >
                  Close
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export default QuickAnswersSection;
