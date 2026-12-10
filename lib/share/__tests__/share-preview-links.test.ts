import { describe, expect, it } from "vitest";

import { rewritePreviewHref } from "../preview-links";

const LOCAL = "http://localhost:3000";
const DEV = "https://dev.plantel.pro";

describe("rewritePreviewHref", () => {
  it("re-homes a production resource link onto the current origin", () => {
    expect(
      rewritePreviewHref(
        "https://www.plantel.pro/team-seat-llc/flyers/cmx975dq7002e4wxcp6fhgnjb",
        LOCAL,
      ),
    ).toBe("http://localhost:3000/team-seat-llc/flyers/cmx975dq7002e4wxcp6fhgnjb");
  });

  it("also rewrites the apex host and any subdomain, keeping path, query and hash", () => {
    expect(
      rewritePreviewHref("https://plantel.pro/team-seat-llc/files/a.pdf?v=2#page=3", DEV),
    ).toBe("https://dev.plantel.pro/team-seat-llc/files/a.pdf?v=2#page=3");
    expect(
      rewritePreviewHref("https://app.plantel.pro/team-seat-llc/news-events", DEV),
    ).toBe("https://dev.plantel.pro/team-seat-llc/news-events");
  });

  it("leaves a link that is already on this origin alone", () => {
    const href = "http://localhost:3000/team-seat-llc";
    expect(rewritePreviewHref(href, LOCAL)).toBe(href);
    expect(rewritePreviewHref("/team-seat-llc", LOCAL)).toBe("/team-seat-llc");
  });

  it("never touches presigned storage links or third-party sites", () => {
    const r2 =
      "https://abc123.r2.cloudflarestorage.com/org/user/plans/p/share/m/doc.pdf?X-Amz-Signature=deadbeef";
    expect(rewritePreviewHref(r2, LOCAL)).toBe(r2);
    expect(rewritePreviewHref("https://example.com/x", LOCAL)).toBe(
      "https://example.com/x",
    );
  });

  it("leaves non-web schemes and junk untouched", () => {
    expect(rewritePreviewHref("mailto:client@example.com", LOCAL)).toBe(
      "mailto:client@example.com",
    );
    expect(rewritePreviewHref("tel:+15550100", LOCAL)).toBe("tel:+15550100");
    expect(rewritePreviewHref("", LOCAL)).toBe("");
  });
});
