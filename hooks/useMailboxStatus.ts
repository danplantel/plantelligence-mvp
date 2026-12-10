"use client";

import { useMemo } from "react";
import useSWR from "swr";

/**
 * `GET /api/mailbox/status` — which mailboxes this advisor has connected, and
 * which providers this deployment can offer at all.
 *
 * Shared by the Share dialog (its footer offers a send action per connected
 * mailbox) and the Settings → Profile panel (its toggles connect/disconnect), so
 * both read the same SWR cache entry and neither can disagree about a mailbox.
 */
export interface MailboxStatusResponse {
  connections?: { provider: MailboxProviderKey; email: string }[];
  configured?: { google?: boolean; microsoft?: boolean };
}

export type MailboxProviderKey = "google" | "microsoft";

const mailboxFetcher = (url: string): Promise<MailboxStatusResponse> =>
  fetch(url, { credentials: "same-origin" }).then(async (response) => {
    if (!response.ok) return {};
    return (await response.json()) as MailboxStatusResponse;
  });

export function useMailboxStatus(enabled = true) {
  // Focus revalidation stays ON: Connect opens the provider's consent screen in
  // a NEW tab, so the grant completes while this tab sits in the background, and
  // coming back must flip the UI from Connect to connected without a reload.
  const { data, mutate } = useSWR<MailboxStatusResponse>(
    enabled ? "/api/mailbox/status" : null,
    mailboxFetcher,
    { revalidateOnFocus: true, shouldRetryOnError: false },
  );

  const connectedProviders = useMemo(
    () => new Set((data?.connections ?? []).map((row) => row.provider)),
    [data],
  );

  /** The address behind each connection, shown under the provider's name. */
  const connectedEmails = useMemo(() => {
    const emails: Partial<Record<MailboxProviderKey, string>> = {};
    for (const row of data?.connections ?? []) emails[row.provider] = row.email;
    return emails;
  }, [data]);

  return {
    mailboxStatus: data,
    connectedProviders,
    connectedEmails,
    mutateMailboxStatus: mutate,
  };
}
