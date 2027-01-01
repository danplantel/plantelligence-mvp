import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "Connect email providers" — the shared mailbox panel behind Settings → Profile
 * and the Share Meeting dialog.
 *
 * ONE mailbox at a time is the rule this suite pins: while one provider is
 * connected the other toggle is closed, and the count reads as a single mailbox
 * rather than a pair.
 */

const mocks = vi.hoisted(() => ({
  status: {
    mailboxStatus: {
      configured: { google: true, microsoft: true },
    } as Record<string, unknown>,
    connectedProviders: new Set<string>(),
    connectedEmails: {} as Record<string, string>,
    mutateMailboxStatus: vi.fn(async () => undefined),
  },
  fetch: vi.fn(async () => ({ ok: true, json: async () => ({}) })),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/hooks/useMailboxStatus", () => ({
  useMailboxStatus: () => mocks.status,
}));

vi.mock("sonner", () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

import {
  EmailProvidersSection,
  emailProviderNavigator,
} from "@/components/settings/email-providers-section";

/** Point the panel at a set of connected mailboxes. */
function connect(provider: "google" | "microsoft", email = "advisor@example.com") {
  mocks.status.connectedProviders = new Set([provider]);
  mocks.status.connectedEmails = { [provider]: email };
}

describe("EmailProvidersSection — one mailbox at a time", () => {
  let go: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.status.connectedProviders = new Set();
    mocks.status.connectedEmails = {};
    vi.stubGlobal("fetch", mocks.fetch);
    go = vi
      .spyOn(emailProviderNavigator, "go")
      .mockImplementation(() => {});
  });

  afterEach(() => {
    go.mockRestore();
    vi.unstubAllGlobals();
    window.history.replaceState({}, "", "/settings");
  });

  it("leaves both providers open while no mailbox is connected", async () => {
    const user = userEvent.setup();
    render(<EmailProvidersSection testIdPrefix="settings-provider" />);

    const outlook = screen.getByTestId("settings-provider-microsoft");
    const gmail = screen.getByTestId("settings-provider-google");
    expect(outlook).toHaveAttribute("data-state", "off");
    expect(gmail).toHaveAttribute("data-state", "off");
    expect(outlook).not.toBeDisabled();
    expect(gmail).not.toBeDisabled();
    expect(screen.getByTestId("settings-provider-count")).toHaveTextContent(
      "No mailbox connected",
    );

    await user.click(outlook);
    expect(go).toHaveBeenCalledWith(
      expect.stringContaining("/api/mailbox/connect/microsoft"),
    );
  });

  it("closes the other provider once one is connected", async () => {
    connect("google", "advisor@gmail.com");
    render(<EmailProvidersSection testIdPrefix="settings-provider" />);

    const gmail = screen.getByTestId("settings-provider-google");
    const outlook = screen.getByTestId("settings-provider-microsoft");

    expect(gmail).toHaveAttribute("data-state", "on");
    expect(gmail).toHaveTextContent("advisor@gmail.com");
    // Outlook is closed until Gmail is disconnected first.
    expect(outlook).toHaveAttribute("data-state", "blocked");
    expect(outlook).toBeDisabled();
    expect(outlook).toHaveTextContent("Disconnect Gmail first");
    expect(outlook).toHaveAttribute(
      "title",
      expect.stringContaining("Only one mailbox can be connected"),
    );
    expect(screen.getByTestId("settings-provider-count")).toHaveTextContent(
      "1 mailbox connected",
    );
  });

  it("cannot start a second provider's grant while one is connected", async () => {
    const user = userEvent.setup();
    connect("microsoft", "advisor@outlook.com");
    render(<EmailProvidersSection testIdPrefix="share-provider" />);

    const gmail = screen.getByTestId("share-provider-google");
    expect(gmail).toHaveAttribute("data-state", "blocked");

    await user.click(gmail);
    expect(go).not.toHaveBeenCalled();

    // The connected provider's own toggle still disconnects.
    const outlook = screen.getByTestId("share-provider-microsoft");
    await user.click(outlook);
    expect(mocks.fetch).toHaveBeenCalledWith("/api/mailbox/microsoft", {
      method: "DELETE",
    });
  });

  it("re-opens the other provider once the connected one is disconnected", () => {
    connect("google");
    const view = render(
      <EmailProvidersSection testIdPrefix="settings-provider" />,
    );
    expect(screen.getByTestId("settings-provider-microsoft")).toHaveAttribute(
      "data-state",
      "blocked",
    );

    mocks.status.connectedProviders = new Set();
    mocks.status.connectedEmails = {};
    view.rerender(<EmailProvidersSection testIdPrefix="settings-provider" />);

    expect(screen.getByTestId("settings-provider-microsoft")).toHaveAttribute(
      "data-state",
      "off",
    );
    expect(screen.getByTestId("settings-provider-microsoft")).not.toBeDisabled();
  });

  it("explains the refusal when a second connect comes back from the callback", () => {
    connect("microsoft", "advisor@outlook.com");
    window.history.replaceState(
      {},
      "",
      "/settings?mailbox_error=another_provider_connected&mailbox_provider=google",
    );

    render(<EmailProvidersSection testIdPrefix="settings-provider" />);

    expect(
      screen.getByTestId("settings-provider-google-notice"),
    ).toHaveTextContent(
      "Couldn’t connect Gmail: only one mailbox can be connected at a time — disconnect Outlook first.",
    );
    // The parameters are consumed, so a refresh cannot replay the notice.
    expect(window.location.search).toBe("");
  });
});
