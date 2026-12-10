"use client";

import { useCallback, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  GmailLogo,
  OutlookLogo,
} from "@/components/share/mailbox-provider-logos";
import { useMailboxStatus, type MailboxProviderKey } from "@/hooks/useMailboxStatus";
import { cn } from "@/lib/utils";

/**
 * "Connect email providers" — one toggle per supported mailbox.
 *
 * Shared by the Share Meeting dialog (under *Include resources*) and Settings →
 * Profile, so a mailbox is connected or disconnected in exactly one way from
 * either surface: **off** starts the provider's OAuth grant in a new tab,
 * **on** forgets the stored connection with `DELETE /api/mailbox/{provider}`.
 * Sending is a separate action wherever the branded email lives.
 */
export interface EmailProvidersSectionProps {
  /**
   * Test id stem — the section renders `${prefix}-microsoft`,
   * `${prefix}-google` and `${prefix}-count`.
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

  const renderToggle = (provider: MailboxProviderKey) => {
    const label = provider === "microsoft" ? "Outlook" : "Gmail";
    const Logo = provider === "microsoft" ? OutlookLogo : GmailLogo;
    const unavailable = mailboxStatus?.configured?.[provider] === false;
    const connected = connectedProviders.has(provider);
    const email = connectedEmails[provider];
    const busy = disconnecting === provider;
    const shell =
      "flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors";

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
            : `Connect ${label} — opens in a new tab`
        }
        onClick={() =>
          connected
            ? void handleDisconnect(provider)
            : window.open(
                `/api/mailbox/connect/${provider}?returnTo=${encodeURIComponent(
                  returnTo,
                )}`,
                "_blank",
                "noopener,noreferrer",
              )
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
          {connectedProviders.size} of 2 connected
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {PROVIDERS.map(renderToggle)}
      </div>
      {showHint && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Turn a provider on to connect it, off to disconnect it. A connected
          mailbox powers its{" "}
          <span className="font-medium text-foreground/80">Send on …</span>{" "}
          action wherever the branded email is shared.
        </p>
      )}
    </div>
  );
}
