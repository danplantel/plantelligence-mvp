import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../route";

function postRequest(body: unknown) {
  return new NextRequest(
    new URL("/api/gemini/suggest-typography", "http://localhost"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

function mockResponse(init: {
  status?: number;
  body?: string;
  contentType?: string;
  url?: string;
}) {
  const status = init.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    url: init.url ?? "",
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "content-type"
          ? (init.contentType ?? "text/html; charset=utf-8")
          : null,
    },
    text: async () => init.body ?? "",
  } as unknown as Response;
}

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/gemini/suggest-typography", () => {
  it("rejects a non-public website without fetching it", async () => {
    const response = await POST(postRequest({ websiteUrl: "localhost" }));
    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.code).toBe("invalid_url");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a bot wall (HTTP 403) as `blocked` with the upstream status", async () => {
    fetchMock.mockResolvedValue(mockResponse({ status: 403 }));

    const response = await POST(postRequest({ websiteUrl: "tesla.com" }));
    expect(response.status).toBe(422);
    const json = await response.json();
    expect(json.code).toBe("blocked");
    expect(json.status).toBe(403);
  });

  it("treats an HTTP 200 challenge page as `blocked` instead of `no_fonts`", async () => {
    fetchMock.mockResolvedValue(
      mockResponse({
        status: 200,
        body: "<html><head><title>Access Denied</title></head><body><h1>Access Denied</h1></body></html>",
      }),
    );

    const response = await POST(postRequest({ websiteUrl: "tesla.com" }));
    expect(response.status).toBe(422);
    const json = await response.json();
    expect(json.code).toBe("blocked");
    expect(json.status).toBe(200);
  });

  it("distinguishes a missing page (HTTP 404) from a block", async () => {
    fetchMock.mockResolvedValue(mockResponse({ status: 404 }));

    const response = await POST(postRequest({ websiteUrl: "example.com" }));
    expect(response.status).toBe(422);
    const json = await response.json();
    expect(json.code).toBe("not_found");
    expect(json.status).toBe(404);
  });

  it("reports a network failure as `unreachable`", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    const response = await POST(postRequest({ websiteUrl: "example.com" }));
    expect(response.status).toBe(422);
    const json = await response.json();
    expect(json.code).toBe("unreachable");
    expect(json.status).toBeNull();
  });

  it("reports an aborted request as `timeout` without retrying another host", async () => {
    const abortError = Object.assign(new Error("aborted"), {
      name: "AbortError",
    });
    fetchMock.mockRejectedValue(abortError);

    const response = await POST(postRequest({ websiteUrl: "example.com" }));
    expect(response.status).toBe(422);
    const json = await response.json();
    expect(json.code).toBe("timeout");
    // `example.com` candidates would be the apex + `www.`; a timeout stops after
    // the first attempt because the host never answered at all.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns the deterministic theme for readable HTML", async () => {
    fetchMock.mockResolvedValue(
      mockResponse({
        body: `<html><head><style>
          h1 { font-family: Georgia, serif; }
          body { font-family: Arial, sans-serif; }
        </style></head><body><h1>Hello</h1></body></html>`,
      }),
    );

    const response = await POST(postRequest({ websiteUrl: "example.com" }));
    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.theme).toBe("classic");
    expect(json.source).toBe("heuristic");
  });

  it("reads external stylesheets when the HTML itself has no font declarations", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://example.com/styles.css") {
        return mockResponse({
          contentType: "text/css",
          body: "body { font-family: Georgia, serif; }",
        });
      }
      return mockResponse({
        body: `<html><head><link rel="stylesheet" href="/styles.css"></head><body><p>Hello</p></body></html>`,
      });
    });

    const response = await POST(postRequest({ websiteUrl: "example.com" }));
    expect(response.status).toBe(200);
    const json = await response.json();
    // Body-only serif declaration falls back to serif headline + body → editorial.
    expect(json.theme).toBe("editorial");
  });

  it("reports `no_fonts` when neither the page nor its stylesheets declare fonts", async () => {
    fetchMock.mockResolvedValue(
      mockResponse({
        body: "<html><body><p>Hello</p></body></html>",
      }),
    );

    const response = await POST(postRequest({ websiteUrl: "example.com" }));
    expect(response.status).toBe(422);
    const json = await response.json();
    expect(json.code).toBe("no_fonts");
  });
});
