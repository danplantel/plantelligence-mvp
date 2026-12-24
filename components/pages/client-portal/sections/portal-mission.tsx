"use client";

import { motion } from "framer-motion";
import { useEffect, useRef, useState, KeyboardEvent } from "react";
import { Pencil } from "lucide-react";
import { onBrandTextColor } from "@/lib/color-utils";
import { BrandingImage } from "@/components/ui/branding-image";
import { PortalSectionEditButton } from "@/components/portal-editing/portal-section-edit-button";
import { PORTAL_SECTION_IDS } from "@/lib/portal-editor-sections";
import { ASSISTANT_MISSION_VISIBLE_EVENT } from "@/lib/topics/assistant";
import { portalRadiusValue } from "@/lib/typography-themes";

interface PortalMissionProps {
  company?: {
    companyName?: string;
    missionHeadline?: string;
    missionBody?: string;
    thumbnailImg?: string;
    thumbnailImgName?: string;
  };
  brandColor?: string;
  secondaryColor?: string;
  onMissionHeadlineClick?: () => void;
  onMissionBodyClick?: () => void;
  /**
   * Opens the editor on the plan's Featured Image (the `thumbnail` brand slot).
   *
   * The live portal renders the resident blue pencil through
   * `PortalSectionEditButton`, which only appears when a portal editing provider is
   * mounted. The Create/Edit Client previews have no provider — they point the
   * panel at a region with a callback — so without this the preview's featured
   * image was the one editable region with no affordance at all.
   */
  onFeaturedImageClick?: () => void;
  showEditIndicators?: boolean;
}

export function PortalMission({
  company,
  brandColor = "#1F3A60",
  secondaryColor = "#6B7280",
  onMissionHeadlineClick,
  onMissionBodyClick,
  onFeaturedImageClick,
  showEditIndicators = true,
}: PortalMissionProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const [hoveredElement, setHoveredElement] = useState<string | null>(null);

  /**
   * Tell the portal's floating assistant when this section is on screen.
   *
   * The landing page's pill is hidden until the reader has scrolled past the hero
   * — the banner has its own Ask bar, so a second one there is noise. "The mission
   * is visible" is the first moment they are into the page proper, and it is what
   * the pill waits for (see `portal-chatbot.tsx`). The cleanup announces "not
   * visible" so a page swapped out from under it cannot leave the pill hidden.
   */
  useEffect(() => {
    const section = sectionRef.current;
    if (!section || typeof IntersectionObserver === "undefined") return;

    const announce = (visible: boolean) =>
      window.dispatchEvent(
        new CustomEvent(ASSISTANT_MISSION_VISIBLE_EVENT, {
          detail: { visible },
        }),
      );

    const observer = new IntersectionObserver(
      ([entry]) => announce(entry.isIntersecting),
      { threshold: 0 },
    );
    observer.observe(section);

    return () => {
      observer.disconnect();
      announce(false);
    };
  }, []);

  const handleInteractiveKeyDown = (
    event: KeyboardEvent<HTMLElement>,
    handler?: () => void,
  ) => {
    if (!handler) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handler();
    }
  };

  const fadeLeft = {
    hidden: { opacity: 0, x: -40 },
    visible: { opacity: 1, x: 0 },
  };
  const handleScrollDown = () => {
    if (sectionRef.current) {
      const nextSection = sectionRef.current.nextElementSibling;
      if (nextSection) {
        const currentScroll = window.scrollY;
        const nextSectionTop = (nextSection as HTMLElement).offsetTop;
        const scrollAmount = nextSectionTop - currentScroll - 100;
        window.scrollBy({ top: scrollAmount, behavior: "smooth" });
      } else {
        window.scrollBy({ top: 400, behavior: "smooth" });
      }
    }
  };

  return (
    <section
      id="portal-mission"
      ref={sectionRef}
      className="px-4 sm:px-6 lg:px-8 flex items-center min-h-0 sm:min-h-[590px] bg-[#FEFCF7] relative py-8 sm:py-12"
    >
      {/* CSS Grid layout:
          - Mobile: one column — header, then the featured image, then the statement
          - Desktop (lg): two columns — image left, header and statement stacked right */}
      <div className="max-w-[1400px] mx-auto w-full grid grid-cols-1 lg:grid-cols-[42%_58%] gap-x-8 gap-y-6 lg:gap-x-12 lg:gap-y-0">

        {/*
         * The right column: header + statement as ONE grid item from `lg` up.
         *
         * They used to be two grid rows beside a row-spanning image. The image is
         * taller than the copy, so the spanning item stretched both auto rows and
         * opened a band of empty space UNDER the headline — exactly where the
         * statement should begin. Grouping them removes the row split (and any
         * gap the image's height can create between them).
         *
         * `max-lg:contents` keeps the original phone stacking order — header,
         * image, statement — because the children stay direct grid items there.
         * It is scoped to below `lg` on purpose: a plain `contents` would fight
         * `lg:flex` for the `display` property, and losing that fight drops the
         * statement back into the left column underneath the image.
         */}
        <div className="max-lg:contents lg:col-start-2 lg:row-start-1 lg:flex lg:min-w-0 lg:flex-col lg:justify-center">

        {/* Header — leads on a phone; top of the right column on desktop. */}
        <motion.div
          variants={fadeLeft}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.3, ease: "easeOut" }}
          data-testid="portal-mission-header"
          className="order-1 w-full"
        >
          <div className="relative p-4 pb-0 sm:p-6 sm:pb-0 lg:p-10 lg:pb-0">
            <h2
              // `text-gray-900`, matching "How Can We Help You Today?" — the
              // landing page's section headings all read in one colour, and none of
              // them takes the plan's brand colour.
              className={`mb-4 sm:mb-5 font-dm-serif text-gray-900 text-xl sm:text-2xl md:text-3xl lg:text-[34px] leading-tight ${onMissionHeadlineClick
                ? `${showEditIndicators
                    ? `cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70 ${hoveredElement === "headline"
                        ? "opacity-90 ring-2 ring-blue-500/50 rounded-md px-2 -mx-2"
                        : "hover:opacity-90"
                      }`
                    : "cursor-pointer"
                  }`
                : ""
                }`}
              role={onMissionHeadlineClick ? "button" : undefined}
              tabIndex={onMissionHeadlineClick ? 0 : undefined}
              onClick={(e) => {
                if (onMissionHeadlineClick) {
                  e.stopPropagation();
                  onMissionHeadlineClick();
                }
              }}
              onKeyDown={(event: KeyboardEvent<HTMLHeadingElement>) =>
                handleInteractiveKeyDown(event, onMissionHeadlineClick)
              }
              onMouseEnter={() => setHoveredElement("headline")}
              onMouseLeave={() => setHoveredElement(null)}
              onFocus={() => setHoveredElement("headline")}
              onBlur={() => setHoveredElement(null)}
            >
              {company?.missionHeadline ||
                "We care about people. We value teamwork. We deliver results."}
            </h2>
            {showEditIndicators && onMissionHeadlineClick && hoveredElement === "headline" && (
              <div className="absolute top-[-7px] left-[-7px] z-20 bg-blue-500 rounded-full p-1.5 shadow-lg">
                <Pencil className="w-3 h-3 text-white" />
              </div>
            )}
          </div>
        </motion.div>

        {/* Mission statement + CTA — after the image on a phone; directly under
            the header in the desktop column (no grid row between them). */}
        <motion.div
          variants={fadeLeft}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.45, ease: "easeOut" }}
          data-testid="portal-mission-body"
          className="order-3 w-full"
        >
          <div className="flex flex-col p-4 pt-0 sm:p-6 sm:pt-0 lg:p-10 lg:pt-0">
            <div className="relative">
              <p
                className={`text-[#6B6B6B] font-red-hat sm:text-base lg:text-[1.3em] leading-[1.8] mb-4 sm:mb-5 whitespace-pre-line ${onMissionBodyClick
                  ? `${showEditIndicators
                      ? `cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70 ${hoveredElement === "body"
                          ? "opacity-90 ring-2 ring-blue-500/50 rounded-md px-2 -mx-2"
                          : "hover:opacity-90"
                        }`
                      : "cursor-pointer"
                    }`
                  : ""
                  }`}
                role={onMissionBodyClick ? "button" : undefined}
                tabIndex={onMissionBodyClick ? 0 : undefined}
                onClick={(e) => {
                  if (onMissionBodyClick) {
                    e.stopPropagation();
                    onMissionBodyClick();
                  }
                }}
                onKeyDown={(event: KeyboardEvent<HTMLParagraphElement>) =>
                  handleInteractiveKeyDown(event, onMissionBodyClick)
                }
                onMouseEnter={() => setHoveredElement("body")}
                onMouseLeave={() => setHoveredElement(null)}
                onFocus={() => setHoveredElement("body")}
                onBlur={() => setHoveredElement(null)}
              >
                {company?.missionBody ||
                  "At Company Name, this employee benefits portal is one way we show our commitment to supporting you—in work, in life, and beyond. It reflects our foundation of integrity, service, and care by making it easier to access the resources, tools, and information you need. As we continue to grow and evolve, this portal reinforces our promise to invest in your well-being and success every step of the way."}
              </p>
              {showEditIndicators && onMissionBodyClick && hoveredElement === "body" && (
                <div className="absolute top-[-7px] left-[-7px] z-20 bg-blue-500 rounded-full p-1.5 shadow-lg">
                  <Pencil className="w-3 h-3 text-white" />
                </div>
              )}
            </div>
            <button
              onClick={handleScrollDown}
              // Every CTA on the landing page wears the plan's PRIMARY colour; the
              // label switches to the readable colour for that fill instead of a
              // hard-coded white, which fails on a light brand.
              className="w-full sm:w-auto sm:self-start px-5 sm:px-6 py-2.5 sm:py-3 text-xs sm:text-sm md:text-base uppercase font-semibold rounded-md transition-colors duration-200 hover:opacity-90"
              style={{
                backgroundColor: brandColor,
                color: onBrandTextColor(brandColor),
                borderRadius: portalRadiusValue(),
              }}
              aria-label="Explore your benefits"
            >
              Explore Your Benefits
            </button>
          </div>
        </motion.div>
        </div>

        {/* Featured image — second on a phone (the `order-*` classes put it
            between the header and the statement); the left column on desktop. */}
        <div
          data-testid="portal-mission-media"
          // Same click-to-edit treatment as the headline and the statement: the
          // featured image is a region the advisor can point at, so it behaves
          // like one (pointer, keyboard, and a blue pencil while hovered).
          role={onFeaturedImageClick ? "button" : undefined}
          tabIndex={onFeaturedImageClick ? 0 : undefined}
          aria-label={onFeaturedImageClick ? "Edit featured image" : undefined}
          onClick={(e) => {
            if (onFeaturedImageClick) {
              e.stopPropagation();
              onFeaturedImageClick();
            }
          }}
          onKeyDown={(event: KeyboardEvent<HTMLDivElement>) =>
            handleInteractiveKeyDown(event, onFeaturedImageClick)
          }
          onMouseEnter={() => setHoveredElement("featuredImage")}
          onMouseLeave={() => setHoveredElement(null)}
          onFocus={() => setHoveredElement("featuredImage")}
          onBlur={() => setHoveredElement(null)}
          className={`relative order-2 w-full lg:order-none lg:col-start-1 lg:row-start-1 ${
            onFeaturedImageClick
              ? "cursor-pointer focus-visible:outline-none"
              : ""
          }`}
        >
          {/* 9:10, and sized by the column rather than a fixed height.
           *
           * The slot is a 9:10 crop, so the frame has to be 9:10 too: it shows
           * exactly what the advisor framed, where a frame of any other shape
           * leaves `object-cover` re-cropping the very crop they had just made.
           * (A fixed 460px height in a ~590px column was landscape and did that;
           * a square frame did the same once the slot's crop became 9:10.) It
           * also lets the image grow with the column, which is what keeps it in
           * step with the mission paragraphs beside it. */}
          <div
            // The hover ring belongs on the image, not on the wrapper: the frame
            // already carries the theme's corner radius, so the ring follows it.
            className={`w-full aspect-[9/10] overflow-hidden rounded-lg transition-all ${
              showEditIndicators &&
              onFeaturedImageClick &&
              hoveredElement === "featuredImage"
                ? "ring-2 ring-blue-500/50 ring-offset-2"
                : ""
            }`}
            // The mission image frame follows the theme's corner treatment.
            style={{ borderRadius: portalRadiusValue(1.5) }}
          >
            {company?.thumbnailImg ? (
              <BrandingImage
                src={company.thumbnailImg}
                alt="Team collaboration"
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={
                  "https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=600&h=666&fit=crop&crop=center"
                }
                alt="Team collaboration"
                className="w-full h-full object-cover"
              />
            )}
          </div>

          {/* The blue pencil while the image is hovered — the same treatment the
              headline and the statement give, so all three editable regions read
              alike. */}
          {showEditIndicators &&
            onFeaturedImageClick &&
            hoveredElement === "featuredImage" && (
              <div className="absolute right-3 top-3 z-20 rounded-full bg-blue-500 p-1.5 shadow-lg">
                <Pencil className="h-3 w-3 text-white" strokeWidth={2.5} />
              </div>
            )}

          {/* The resident blue Edit affordance for the featured image. It edits the
              plan's brand images (the panel's Mission Statement section) and renders
              nothing for a participant — see PortalSectionEditButton. */}
          <PortalSectionEditButton
            sectionId={PORTAL_SECTION_IDS.featuredImage}
            label="Edit featured image"
            className="right-3 top-3"
          />
        </div>

      </div>
    </section>
  );
}
