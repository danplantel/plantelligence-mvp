import prisma from "@/lib/prisma";

/**
 * Is any stored record still pointing at this R2 branding object?
 *
 * Settings deletes the advisor's own brand background/logo from R2 when the
 * advisor clears it. That is right for the advisor's own copy of the bytes —
 * but the same key can have been SEEDED into plans and benefits (the benefit
 * editor falls back to the advisor's background for the Hero Banner Image), so
 * deleting it blinds every plan that borrowed it.
 *
 * This is the guard that answer asks for: the release endpoint only removes an
 * object nothing references. Every lookup is wrapped so that a FAILED check
 * reads as "referenced" — an orphaned object costs storage, a deleted one
 * costs a broken image.
 */
export async function isBrandingObjectReferenced(key: string): Promise<boolean> {
  const value = typeof key === "string" ? key.trim() : "";
  if (!value) return false;

  try {
    const [benefits, clients, users, wizardBasics] = await Promise.all([
      prisma.benefit.count({
        where: {
          OR: [
            { backgroundImage: value },
            { partnerLogo: value },
            { landingCardImage: value },
            { planVideoThumbnail: value },
            { planVideoFallbackImage: value },
            { insuranceBackgroundImage: value },
          ],
        },
      }),
      prisma.client.count({
        where: {
          OR: [
            { companyLogo: value },
            { backgroundImg: value },
            { thumbnailImg: value },
            { secondaryBannerImg: value },
            { faviconImg: value },
          ],
        },
      }),
      prisma.user.count({
        where: {
          OR: [
            { backgroundImage: value },
            { advisorLogo: value },
            { advisorLogoUrl: value },
            { aiAvatar: value },
          ],
        },
      }),
      // A wizard draft snapshot carries the images as a JSON blob.
      prisma.newClientCompanyBasics.count({
        where: {
          OR: [
            { brandImages: { path: ["header", "url"], equals: value } },
            { brandImages: { path: ["thumbnail", "url"], equals: value } },
            {
              brandImages: { path: ["secondaryBanner", "url"], equals: value },
            },
            { brandImages: { path: ["favicon", "url"], equals: value } },
            { brandImages: { path: ["logo", "url"], equals: value } },
            {
              brandImages: {
                path: ["employeeResourcesHero", "url"],
                equals: value,
              },
            },
          ],
        },
      }),
    ]);

    return benefits + clients + users + wizardBasics > 0;
  } catch (error) {
    // Cannot prove it is unused → never delete it.
    console.warn(
      "[branding-references] reference check failed; keeping the object:",
      value,
      error,
    );
    return true;
  }
}
