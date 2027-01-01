"use client";

import { useCallback, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  GmailLogo,
  OutlookLogo,
} from "@/components/share/mailbox-provider-logos";
import { useMailboxStatus, type MailboxProviderKey } from "@/hooks/useMailboxStatus";
import { cn } from "@/lib/utils";

/**
 * "Connect email providers" — one toggle per supported mailbox, and only ONE
 * mailbox connected at a time.
 *
 * Shared by the Share Meeting dialog (under *Include resources*) and Settings →
 * Profile, so a mailbox is connected or disconnected in exactly one way from
 * either surface: **off** starts the provider's OAuth grant **in this tab** (the
 * advisor comes straight back here), **on** forgets the stored connection with
 * `DELETE /api/mailbox/{provider}`.
 *
 * The single-mailbox rule is enforced in three places so the UI can never
 * disagree with the data: while one provider is connected the other toggle is
 * CLOSED (`data-state="blocked"`, disabled, telling the advisor to disconnect
 * the first); `POST /api/mailbox/connect/<other>` refuses to start a second
 * grant; and `saveMailboxConnection` drops any other provider's row, so the
 * database holds at most one connection per advisor.
 */
export interface EmailProvidersSectionProps {
  /**
   * Test id stem — the section renders `${prefix}-microsoft`,
   * `${prefix}-google`, `${prefix}-count` and a `${prefix}-<provider>-notice`
   * confirmation line.
   */
  testIdPrefix?: string;
  /**
   * Where the OAuth callback returns to. Settings sends the advisor back to
   * Settings; the Share dialog returns to the meetings page it belongs to.
   */
  returnTo?: string;
  /**
   * The "on to connect, off to disconnect" caption. The Share dialog needs it
   * (the toggles sit among other controls); Settings explains the panel in its
   * own card, so the caption would be a duplicate there.
   */
  showHint?: boolean;
  className?: string;
}

const PROVIDERS: MailboxProviderKey[] = ["microsoft", "google"];

/**
 * Where an OAuth hand-off goes.
 *
 * A property rather than a bare function so tests can observe the navigation by
 * spying on `go` — jsdom refuses to redefine `window.location`, and a module
 * local function would be captured by the component and never intercepted.
 */
export const emailProviderNavigator = {
  go(url: string): void {
    window.location.assign(url);
  },
};

/**
 * A failed hand-off, read from the OAuth return URL.
 *
 * Successful connections deliberately show no message: the toggle itself turns
 * on and names the mailbox, which is the confirmation. Only a failure needs
 * words, because nothing else on the panel would say what went wrong.
 */
interface ConnectNotice {
  provider: MailboxProviderKey;
  /** The `mailbox_error` code, humanised for the message. */
  code: string;
}

function providerFromValue(value: string | null): MailboxProviderKey | null {
  return value === "google" || value === "microsoft" ? value : null;
}

/**
 * Read `?mailbox=<provider>` / `?mailbox_error=<code>&mailbox_provider=<provider>`
 * — the parameters the OAuth callback appends — then strip them, so a refresh
 * cannot replay a confirmation that already happened.
 *
 * Runs once per mount, in a `useState` initialiser: the section mounts on the
 * page the callback redirected to, which is exactly when the notice is due.
 */
function readConnectNotice(): ConnectNotice | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const connected = params.get("mailbox");
  const error = params.get("mailbox_error");
  if (!connected && !error) return null;

  const provider =
    providerFromValue(params.get("mailbox_provider")) ??
    providerFromValue(connected);

  params.delete("mailbox");
  params.delete("mailbox_error");
  params.delete("mailbox_provider");
  const query = params.toString();
  window.history.replaceState(
    {},
    "",
    `${window.location.pathname}${query ? `?${query}` : ""}${
      window.location.hash
    }`,
  );

  if (!provider || !error) return null;
  return { provider, code: error };
}

export function EmailProvidersSection({
  testIdPrefix = "mailbox-provider",
  returnTo = "/communications/meetings",
  showHint = true,
  className,
}: EmailProvidersSectionProps) {
  const { mailboxStatus, connectedProviders, connectedEmails, mutateMailboxStatus } =
    useMailboxStatus();
  const [disconnecting, setDisconnecting] = useState<MailboxProviderKey | null>(
    null,
  );
  /** The confirmation from the OAuth return, shown under the provider it names. */
  const [notice, setNotice] = useState<ConnectNotice | null>(readConnectNotice);

  /**
   * Forget a stored mailbox connection.
   *
   * Only this app's copy of the tokens is dropped; the grant stays valid at the
   * provider, so the toggle simply goes back to "Not connected" and the advisor
   * can reconnect in one click.
   */
  const handleDisconnect = useCallback(
    async (provider: MailboxProviderKey) => {
      const label = provider === "microsoft" ? "Outlook" : "Gmail";
      setDisconnecting(provider);
      try {
        const response = await fetch(`/api/mailbox/${provider}`, {
          method: "DELETE",
        });
        if (!response.ok) {
          toast.error(`Couldn't disconnect ${label}`);
          return;
        }
        setNotice(null);
        await mutateMailboxStatus();
        toast.success(`${label} disconnected`, {
          description: "You can reconnect it from this panel at any time.",
        });
      } catch {
        toast.error(`Couldn't disconnect ${label}`);
      } finally {
        setDisconnecting(null);
      }
    },
    [mutateMailboxStatus],
  );

  /**
   * Start the provider's OAuth grant in THIS tab.
   *
   * The callback redirects back to `returnTo`, so the advisor lands on the page
   * they started from and this section reports the result underneath the
   * provider — rather than a second Plantelligence tab appearing beside it.
   */
  const connectProvider = useCallback(
    (provider: MailboxProviderKey) => {
      const url = `/api/mailbox/connect/${provider}?returnTo=${encodeURIComponent(
        returnTo,
      )}`;
      emailProviderNavigator.go(url);
    },
    [returnTo],
  );

  const renderNotice = (provider: MailboxProviderKey) => {
    if (!notice || notice.provider !== provider) return null;
    const label = provider === "microsoft" ? "Outlook" : "Gmail";
    const otherLabel = provider === "microsoft" ? "Gmail" : "Outlook";
    // The one-mailbox refusal has a sentence of its own — the raw code reads as
    // "another provider connected", which does not say what to do about it.
    const detail =
      notice.code === "another_provider_connected"
        ? `only one mailbox can be connected at a time — disconnect ${otherLabel} first`
        : notice.code.replace(/_/g, " ");
    return (
      <p
        role="status"
        data-testid={`${testIdPrefix}-${provider}-notice`}
        className="flex items-start gap-1.5 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-medium text-red-700 dark:bg-red-950/30 dark:text-red-300"
      >
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
        <span>
          Couldn&rsquo;t connect {label}: {detail}.
        </span>
      </p>
    );
  };

  const renderToggle = (provider: MailboxProviderKey) => {
    const label = provider === "microsoft" ? "Outlook" : "Gmail";
    const otherProvider = PROVIDERS.find((entry) => entry !== provider)!;
    const otherLabel = otherProvider === "microsoft" ? "Outlook" : "Gmail";
    const Logo = provider === "microsoft" ? OutlookLogo : GmailLogo;
    const unavailable = mailboxStatus?.configured?.[provider] === false;
    const connected = connectedProviders.has(provider);
    const email = connectedEmails[provider];
    const busy = disconnecting === provider;
    const shell =
      "flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors";
    /**
     * The OTHER provider is the one connected. Only one mailbox may be connected
     * at a time, so this toggle is closed until that one is disconnected — the
     * advisor always knows which mailbox their invitations are sent from.
     */
    const blockedByOther =
      !connected && connectedProviders.has(otherProvider);

    if (unavailable) {
      return (
        <button
          key={provider}
          type="button"
          disabled
          data-testid={`${testIdPrefix}-${provider}`}
          data-state="unavailable"
          title={`${label} is not configured on this deployment.`}
          className={cn(
            shell,
            "cursor-not-allowed border-dashed border-border/70 bg-muted/20 opacity-70",
          )}
        >
          <Logo className="h-5 w-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">
              {label}
            </span>
            <span className="block text-[11px] text-muted-foreground">
              Not available
            </span>
          </span>
        </button>
      );
    }

    if (blockedByOther) {
      return (
        <button
          key={provider}
          type="button"
          disabled
          aria-pressed={false}
          data-testid={`${testIdPrefix}-${provider}`}
          data-state="blocked"
          title={`Only one mailbox can be connected at a time — disconnect ${otherLabel} to use ${label}.`}
          className={cn(
            shell,
            "cursor-not-allowed border-dashed border-border/70 bg-muted/20 opacity-70",
          )}
        >
          <Logo className="h-5 w-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">
              {label}
            </span>
            <span className="block text-[11px] text-muted-foreground">
              Disconnect {otherLabel} first
            </span>
          </span>
        </button>
      );
    }

    return (
      <button
        key={provider}
        type="button"
        aria-pressed={connected}
        data-testid={`${testIdPrefix}-${provider}`}
        data-state={connected ? "on" : "off"}
        disabled={busy}
        title={
          connected
            ? `Disconnect ${email ?? label}`
            : `Connect ${label} — you will come straight back here`
        }
        onClick={() =>
          connected ? void handleDisconnect(provider) : connectProvider(provider)
        }
        className={cn(
          shell,
          connected
            ? "border-accent-blue/40 bg-accent-blue/5"
            : "border-border/60 bg-card hover:border-accent-blue/30 hover:bg-muted/40",
          busy && "opacity-70",
        )}
      >
        <Logo className="h-5 w-5 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-foreground">
            {label}
          </span>
          <span className="block truncate text-[11px] text-muted-foreground">
            {connected ? email ?? "Connected" : "Not connected"}
          </span>
        </span>
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              "relative h-4 w-7 shrink-0 rounded-full transition-colors",
              connected ? "bg-accent-blue" : "bg-muted-foreground/30",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-all",
                connected ? "left-3.5" : "left-0.5",
              )}
            />
          </span>
        )}
      </button>
    );
  };

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Connect email providers
        </p>
        <span
          className="text-[11px] text-muted-foreground"
          data-testid={`${testIdPrefix}-count`}
        >
          {connectedProviders.size === 0
            ? "No mailbox connected"
            : connectedProviders.size === 1
              ? "1 mailbox connected"
              : `${connectedProviders.size} mailboxes connected`}
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2" data-testid={`${testIdPrefix}-toggles`}>
        {PROVIDERS.map((provider) => (
          <div key={provider} className="space-y-1.5">
            {renderToggle(provider)}
            {renderNotice(provider)}
          </div>
        ))}
      </div>
      {showHint && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Turn a provider on to connect it, off to disconnect it. One mailbox at
          a time — disconnect it to switch providers. A connected mailbox powers
          its{" "}
          <span className="font-medium text-foreground/80">Send on …</span>{" "}
          action wherever the branded email is shared.
        </p>
      )}
    </div>
  );
}
