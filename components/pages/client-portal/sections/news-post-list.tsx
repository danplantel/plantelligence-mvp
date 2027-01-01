"use client";

import { useMemo } from "react";
import { motion } from "framer-motion";
import { Calendar, ArrowRight } from "lucide-react";
import { useNewsPostAssets } from "@/hooks/useMarketingAssets";
import { normalizePortalCtaUrl } from "@/lib/portal-banner";
import { portalRadiusValue } from "@/lib/typography-themes";

interface NewsPostListProps {
  clientId?: string;
  brandColor?: string;
  secondaryColor?: string;
}

/** Map of bgImage IDs to their public paths — mirrors NEWS_POST_BG_IMAGES in marketing-asset-modal */
const BG_IMAGE_MAP: Record<string, string> = {
  bg_01: "/news-post-bg-images/news_post_bg_image_01.webp",
  bg_02: "/news-post-bg-images/news_post_bg_image_02.webp",
  bg_03: "/news-post-bg-images/news_post_bg_image_03.webp",
  bg_04: "/news-post-bg-images/news_post_bg_image_04.webp",
};

const CATEGORY_BADGE_STYLES: Record<string, string> = {
  Announcement: "bg-white/20 text-white border-white/30 backdrop-blur-sm",
  News: "bg-white/20 text-white border-white/30 backdrop-blur-sm",
  Event: "bg-white/20 text-white border-white/30 backdrop-blur-sm",
  Reminder: "bg-white/20 text-white border-white/30 backdrop-blur-sm",
};

const FALLBACK_BADGE =
  "bg-white/20 text-white border-white/30 backdrop-blur-sm";

function getBadgeClass(_category: string): string {
  return CATEGORY_BADGE_STYLES[_category] || FALLBACK_BADGE;
}

export function NewsPostList({
  clientId,
  brandColor = "#1F3A60",
}: NewsPostListProps) {
  const { assets: newsPosts, isLoading } = useNewsPostAssets(clientId);

  const publishedPosts = useMemo(() => {
    return [...newsPosts].sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [newsPosts]);

  if (isLoading) {
    return (
      <section className="px-4 py-16 sm:px-6 lg:px-8 bg-gray-50">
        <div className="mx-auto max-w-7xl">
          <div className="animate-pulse space-y-6">
            <div className="mx-auto h-10 w-48 rounded bg-gray-200" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-64 rounded-xl bg-gray-200"
                  style={{ borderRadius: portalRadiusValue(1.5) }}
                />
              ))}
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (publishedPosts.length === 0) {
    return null;
  }

  return (
    <section className="px-4 py-16 sm:px-6 lg:px-8 bg-gray-50">
      <div className="mx-auto max-w-7xl">
        <h2
          className="mb-12 text-center font-dm-serif text-[40px] font-normal leading-tight"
          style={{ color: brandColor }}
        >
          Announcements
        </h2>

        <div className="grid grid-cols-1 gap-6">
          {publishedPosts.map((post, index) => {
            const data = (post.data as Record<string, unknown> | null) ?? {};
            const subtitle = (data.flyerSubtitle as string) || "";
            const category = (data.category as string) || "Announcement";
            const bgImageId = (data.bgImage as string) || "";
            const bgSrc = bgImageId ? BG_IMAGE_MAP[bgImageId] || "" : "";
            const hasBg = !!bgSrc;
            // The same rule the portal banner CTA uses: a bare host gains
            // https://, while anything that already has a scheme (mailto:, tel:,
            // https:) or points inside the site is left alone. Prefixing every
            // non-http value produced links like `https://mailto:…`.
            //
            // A post is advisor-authored and this list is public, so only the
            // schemes a participant can safely follow become a link; anything
            // else (notably `javascript:`) renders as the plain CTA label.
            const normalizedCta = normalizePortalCtaUrl(
              (data.ctaUrl as string) || "",
            );
            const isSafeCta =
              !!normalizedCta &&
              (/^(https?:|mailto:|tel:)/i.test(normalizedCta) ||
                normalizedCta.startsWith("/") ||
                normalizedCta.startsWith("#"));
            const ctaUrl = isSafeCta ? normalizedCta : "";
            const hasCtaUrl = !!ctaUrl;

            const formatDate = (d: string | null | undefined) =>
              d
                ? new Date(d).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })
                : null;

            const startDateFormatted = formatDate(post.startDate);
            const endDateFormatted = formatDate(post.endDate);
            const dateStr = [
              startDateFormatted,
              endDateFormatted ? ` - ${endDateFormatted}` : "",
            ]
              .filter(Boolean)
              .join("");

            const fadeUp = {
              hidden: { opacity: 0, y: 40 },
              visible: { opacity: 1, y: 0 },
            };

            return (
              <motion.div
                key={post.id}
                variants={fadeUp}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true }}
                transition={{
                  duration: 0.5,
                  delay: index * 0.1,
                  ease: "easeOut",
                }}
              >
                <div
                  className="group relative h-full min-h-[380px] sm:min-h-[360px] rounded-xl overflow-hidden shadow-sm hover:shadow-lg transition-all duration-300 hover:-translate-y-1"
                  // The post card wears the typography theme's corners; a post
                  // with no artwork keeps its brand gradient.
                  style={{
                    ...(hasBg
                      ? {}
                      : {
                          background: `linear-gradient(135deg, ${brandColor} 0%, #2c4b80 100%)`,
                        }),
                    borderRadius: portalRadiusValue(1.5),
                  }}
                >
                  {/* Background image */}
                  {hasBg && (
                    <img
                      src={bgSrc}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  )}

                  {/* Dark overlay — left-to-right gradient: darker on left for text readability, transparent on right for image visibility. The phone's
                      middle stop runs deeper (`via-black/45`) because the copy there is wider and must stay readable over a busy photograph. */}
                  <div className="absolute inset-0 bg-gradient-to-r from-black/100 from-30% via-black/45 via-55% to-transparent sm:from-black/95 sm:via-black/50 sm:to-transparent" />

                  {/* Content — wider on mobile for better readability, constrained on desktop */}
                  <div className="relative z-10 flex flex-col h-full p-5 sm:p-8 max-w-[80%] sm:max-w-[55%]">
                    {/* Category badge + date */}
                    <div className="flex flex-row flex-wrap items-center gap-1.5 mb-2 sm:mb-3">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold self-start ${getBadgeClass(
                          category,
                        )}`}
                      >
                        {category}
                      </span>
                      {post.createdAt && (
                        <span className="text-[10px] sm:text-xs text-white/85 sm:text-white/70 flex items-center gap-1">
                          <Calendar className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                          {new Date(post.createdAt).toLocaleDateString(
                            "en-US",
                            {
                              year: "numeric",
                              month: "short",
                              day: "numeric",
                            },
                          )}
                        </span>
                      )}
                    </div>

                    {/* Headline */}
                    <h3 className="font-dm-serif text-lg sm:text-xl lg:text-2xl font-bold leading-snug sm:leading-tight text-white">
                      {post.headline || "Announcement"}
                    </h3>

                    {/* Subtitle */}
                    {subtitle && (
                      <p className="text-xs sm:text-sm text-white/90 mt-1 sm:mt-1.5 line-clamp-2 sm:line-clamp-none">
                        {subtitle}
                      </p>
                    )}

                    {/* Date range */}
                    {dateStr && (
                      <p className="text-[10px] sm:text-xs text-white/75 sm:text-white/60 mt-1.5 sm:mt-2 flex items-center gap-1">
                        <Calendar className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                        {dateStr}
                      </p>
                    )}

                    {/* Body — the phone prints it whole: the card grows with the copy
                        instead of clipping a 300-character notice at two lines, and
                        the copy runs at `text-white/90` so it reads over the dark
                        overlay. */}
                    {post.body && (
                      <p className="text-lg sm:text-sm text-white/90 sm:text-gray-200 leading-relaxed sm:line-clamp-3 mt-2 sm:mt-3 flex-1">
                        {post.body}
                      </p>
                    )}

                    {/* CTA */}
                    {post.ctaText && (
                      <div className="mt-auto pt-3 sm:pt-4">
                        {hasCtaUrl ? (
                          <a
                            href={ctaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 backdrop-blur-sm px-3 py-1.5 sm:px-4 sm:py-2 text-[11px] sm:text-xs font-semibold text-white shadow-sm border border-white/30 transition-all duration-200 hover:bg-white/30"
                            style={{ borderRadius: portalRadiusValue() }}
                          >
                            {post.ctaText}
                            <ArrowRight className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                          </a>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 backdrop-blur-sm px-3 py-1.5 sm:px-4 sm:py-2 text-[11px] sm:text-xs font-semibold text-white shadow-sm border border-white/30"
                            style={{ borderRadius: portalRadiusValue() }}
                          >
                            {post.ctaText}
                            <ArrowRight className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
