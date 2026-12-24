"use client";

import { useClientPortal } from "@/contexts/client-portal-context";
import { WebinarSection } from "@/components/pages/client-portal/sections/webinar-section";
import { NewsEventsHeader } from "@/components/pages/client-portal/sections/news-events-header";
import { NewsEventsResources } from "@/components/pages/client-portal/sections/news-events-resources";
import { NewsPostList } from "@/components/pages/client-portal/sections/news-post-list";
import { PortalSectionEditButton } from "@/components/portal-editing/portal-section-edit-button";
import { useBrandingImageUrl } from "@/hooks/useBrandingImageUrl";
import { portalEditAnchor } from "@/lib/portal-editor-sections";

export default function NewsEventsPage() {
  const { clientData } = useClientPortal();
  const brandColor = clientData?.brandColor || "#1F3A60";
  const secondaryColor = clientData?.secondaryColor || "#6B7280";
  const clientId = clientData?.id;

  // Background for the News & Events header.
  //
  // The "Page Image Header" Brand Images slot — selected in the Create Plan wizard
  // or in Edit Client — is this page's header background. When it was never
  // selected we pass nothing through, so NewsEventsHeader renders its bundled
  // default (`/news-events-default-bg.webp`).
  //
  // Resolved through useBrandingImageUrl because the stored value can be an R2
  // key (`org/…`) as well as an absolute/data URL; a bare key would otherwise be
  // requested as the relative path /org/… and 404.
  //
  // The value is typed as a string but arrives from the API as `unknown`; a
  // number here used to throw on `.trim()` and blank the whole route, so only a
  // string is considered at all.
  const storedBanner =
    typeof clientData?.secondaryBannerImg === "string"
      ? clientData.secondaryBannerImg.trim()
      : "";
  const { url: resolvedSecondaryBannerUrl } = useBrandingImageUrl(
    storedBanner || null,
  );

  return (
    <div className="min-h-screen pb-10 bg-white">
      <main>
        {/* The hero carries its own blue edit affordance: clicking it opens the
            panel on Section 1, where the Page Image Header is chosen. It renders
            nothing for a participant. Its id is also the marker the Editing
            Panel scrolls to when the Hero Background controls are focused. */}
        <div
          id={portalEditAnchor.newsEventsHero}
          className="relative scroll-mt-24 sm:scroll-mt-28 lg:scroll-mt-32"
        >
          <NewsEventsHeader
            backgroundImage={resolvedSecondaryBannerUrl ?? undefined}
          />
          <PortalSectionEditButton
            sectionId={portalEditAnchor.newsEventsHero}
            label="Edit hero background"
            className="right-4 top-4"
          />
        </div>

        {/* Published news posts from Marketing. The marker lets the panel's
            Create Content rows scroll the page to the posts band. */}
        <div
          data-preview-field="newsPosts"
          className="scroll-mt-24 sm:scroll-mt-28 lg:scroll-mt-32"
        >
          <NewsPostList
            clientId={clientId}
            brandColor={brandColor}
            secondaryColor={secondaryColor}
          />
        </div>

        {/* Upcoming meetings and webinar replays — the band the panel's
            Meetings section edits. */}
        <div
          data-preview-field="newsMeetings"
          className="scroll-mt-24 sm:scroll-mt-28 lg:scroll-mt-32"
        >
          <WebinarSection
            brandColor={brandColor}
            secondaryColor={secondaryColor}
            clientId={clientId}
            // News & Events shows Upcoming + Replays only — no "Past Meetings" band.
            showPastMeetings={false}
          />
        </div>

        {/* <NewsEventsResources
          brandColor={brandColor}
          secondaryColor={secondaryColor}
        /> */}
      </main>
    </div>
  );
}
