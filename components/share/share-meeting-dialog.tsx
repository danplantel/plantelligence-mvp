"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import {
  AlertTriangle,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Link as LinkIcon,
  Loader2,
  Mail,
  Mails,
  RefreshCw,
  Share2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Headshot } from "@/components/ui/headshot";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ScaledPreviewFrame } from "@/components/ui/scaled-preview-frame";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  FlyerPreview,
  type FlyerPreviewProps,
} from "@/components/pages/marketing/flyer-templates";
import { cn } from "@/lib/utils";
import {
  buildComposeText,
  buildOutlookWebComposeUrl,
  buildShareContent,
  clampComposeBody,
  copyRichTextSynchronously,
  copyRichTextToClipboard,
  parseRecipients,
  type MeetingSharePayload,
  type ShareResource,
  type ShareResourceKind,
} from "@/lib/share";

/** The email is composed at this width; the preview is scaled to fit the dialog. */
const PREVIEW_WIDTH = 600;
/**
 * Baseline height of the preview frame — also the floor when the rendered email
 * is shorter, so the dialog keeps its original proportions.
 */
const PREVIEW_FALLBACK_HEIGHT = 520;

/**
 * How many resources one email may carry, counted across every segment.
 *
 * A pasted email with a long outbound link list reads like bulk mail to the
 * filters, and the design's own mock shows a handful — so the cap is enforced
 * here, and the draft route enforces it again for anything that skips the UI.
 */
const MAX_RESOURCES = 5;

interface ShareResponse {
  success?: boolean;
  data?: MeetingSharePayload;
  error?: string;
}

interface MailboxStatusResponse {
  connections?: { provider: "google" | "microsoft"; email: string }[];
  configured?: { google?: boolean; microsoft?: boolean };
}

const mailboxFetcher = (url: string): Promise<MailboxStatusResponse> =>
  fetch(url, { credentials: "same-origin" }).then(async (response) => {
    if (!response.ok) return {};
    return (await response.json()) as MailboxStatusResponse;
  });

const fetcher = async (url: string): Promise<MeetingSharePayload> => {
  const response = await fetch(url, { credentials: "same-origin" });
  const body = (await response.json().catch(() => ({}))) as ShareResponse;
  if (!response.ok || !body.data) {
    throw new Error(body.error || "Could not load this meeting");
  }
  return body.data;
};

const RESOURCE_ICON = {
  document: FileText,
  video: Video,
  flyer: ImageIcon,
} as const;

/** The three libraries a plan can share, in tab order (Flyers leads). */
const RESOURCE_TABS: { value: ShareResourceKind; label: string }[] = [
  { value: "flyer", label: "Flyers" },
  { value: "document", label: "Files" },
  { value: "video", label: "Videos" },
];

type CopyState = "idle" | "copied" | "failed";

/** One file uploaded from the dialog, as `/share/attachments` returns it. */
interface UploadedShareFile {
  /** The R2 key — stable and unique per upload. */
  id: string;
  name: string;
  url: string;
  size: number;
  /** Which segment uploaded it — Files and Videos are both uploaders now. */
  kind: "document" | "video";
}

/** "2.4 MB" — the size line under an uploaded file's name. */
function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded =
    unit === 0 || value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${units[unit]}`;
}

export interface ShareMeetingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The meeting to share. `null` renders nothing (closed). */
  meetingId: string | null;
}

/**
 * "Share Meeting & Resources" — the advisor-facing half of the Copy for Email
 * feature.
 *
 * The dialog never sends anything itself: it renders the meeting into branded,
 * email-safe HTML and puts BOTH the HTML and its plain-text twin on the clipboard,
 * so pasting into Outlook, Gmail or Apple Mail keeps the layout. Image-free by
 * design — text links survive every client, including the ones that block remote
 * images.
 */
export function ShareMeetingDialog({
  open,
  onOpenChange,
  meetingId,
}: ShareMeetingDialogProps) {
  const key = open && meetingId ? `/api/meetings/${meetingId}/share` : null;
  const { data, error, isLoading, mutate } = useSWR<MeetingSharePayload>(
    key,
    fetcher,
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );

  /** Nothing is included until the advisor ticks it — the dialog opens empty. */
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [copyState, setCopyState] = useState<CopyState>("idle");
  /** Which resource library the checklist shows — Flyers first, like the tabs. */
  const [resourceTab, setResourceTab] = useState<ShareResourceKind>("flyer");
  /** Addresses typed in "Send to"; the compose links and branded draft reuse them. */
  const [recipientsText, setRecipientsText] = useState("");
  /** Ticked plan contacts. `null` = only the main contact, as the dialog opens. */
  const [selectedContactIds, setSelectedContactIds] = useState<string[] | null>(
    null,
  );
  /** The flyer whose template is open in the preview dialog. */
  const [flyerPreviewOpen, setFlyerPreviewOpen] = useState(false);
  const [flyerPreviewLoading, setFlyerPreviewLoading] = useState(false);
  const [flyerPreviewProps, setFlyerPreviewProps] =
    useState<FlyerPreviewProps | null>(null);
  /**
   * Files added from the Files segment. The plan's benefit documents are no
   * longer listed there, so these are the only `document` resources a share has.
   */
  const [uploadedFiles, setUploadedFiles] = useState<UploadedShareFile[]>([]);
  /** The file currently being uploaded, shown on the upload button. */
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<HTMLIFrameElement | null>(null);
  /**
   * The preview is a real document, so its own `scrollHeight` is the only way to
   * know how tall the email is. Matching it lets the whole email sit in the
   * modal's scroll flow — no inner scrollbar — the way the contact-card preview
   * behaves in the Create Plan wizard.
   */
  const [previewHeight, setPreviewHeight] = useState(PREVIEW_FALLBACK_HEIGHT);
  /** Feedback after a compose action: the design was copied or the browser blocked it. */
  const [composeCopyState, setComposeCopyState] = useState<
    "idle" | "copied" | "blocked"
  >("idle");
  /** Which mailbox is currently receiving a branded draft. */
  const [creatingDraft, setCreatingDraft] = useState<
    "google" | "microsoft" | null
  >(null);

  // Focus revalidation stays ON for this key only. Connect opens the provider's
  // consent screen in a NEW TAB, so the grant is completed while this tab sits in
  // the background; coming back must flip the action from "Connect Gmail" to
  // "Create Gmail draft" without closing and reopening the dialog.
  const { data: mailboxStatus } = useSWR<MailboxStatusResponse>(
    open ? "/api/mailbox/status" : null,
    mailboxFetcher,
    { revalidateOnFocus: true, shouldRetryOnError: false },
  );
  const connectedProviders = useMemo(
    () => new Set((mailboxStatus?.connections ?? []).map((row) => row.provider)),
    [mailboxStatus],
  );

  // A different meeting starts fresh: email format, all resources, no stale toast.
  useEffect(() => {
    setSelectedIds([]);
    setResourceTab("flyer");
    setCopyState("idle");
    setRecipientsText("");
    setSelectedContactIds(null);
    setComposeCopyState("idle");
    setCreatingDraft(null);
    setFlyerPreviewOpen(false);
    setFlyerPreviewProps(null);
    setUploadedFiles([]);
    setUploadingFileName(null);
  }, [meetingId]);

  // Let the "Copied" state fall back to the normal label on its own.
  useEffect(() => {
    if (copyState === "idle") return;
    const timer = setTimeout(() => setCopyState("idle"), 2500);
    return () => clearTimeout(timer);
  }, [copyState]);

  /** Uploads are the share's only `document` and `video` resources. */
  const uploadedResources = useMemo<ShareResource[]>(
    () =>
      uploadedFiles.map((file) => ({
        id: `upload:${file.id}`,
        kind: file.kind,
        title: file.name,
        url: file.url,
        ctaLabel: file.kind === "video" ? "Watch video" : "View file",
      })),
    [uploadedFiles],
  );

  /**
   * The payload the message is built from.
   *
   * Files and Videos are uploaders now, so the plan's own documents and videos
   * are dropped and the uploads made in this dialog take their place.
   */
  const shareData = useMemo<MeetingSharePayload | null>(() => {
    if (!data) return null;
    return {
      ...data,
      resources: [
        ...data.resources.filter(
          (resource) =>
            resource.kind !== "document" && resource.kind !== "video",
        ),
        ...uploadedResources,
      ],
    };
  }, [data, uploadedResources]);

  const resources = shareData?.resources ?? [];
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const resourceCounts = useMemo(() => {
    const counts: Record<ShareResourceKind, number> = {
      document: 0,
      video: 0,
      flyer: 0,
    };
    for (const resource of resources) counts[resource.kind] += 1;
    return counts;
  }, [resources]);
  const visibleResources = useMemo(
    () => resources.filter((resource) => resource.kind === resourceTab),
    [resources, resourceTab],
  );
  const activeTabLabel =
    RESOURCE_TABS.find((tab) => tab.value === resourceTab)?.label.toLowerCase() ??
    "resources";
  /** The uploader's own wording — Files and Videos share one control. */
  const isUploadTab = resourceTab === "document" || resourceTab === "video";
  const uploadLabel =
    resourceTab === "video" ? "Upload video" : "Upload file / document";
  const uploadHint =
    resourceTab === "video"
      ? "Videos you upload here are linked in the email. They are not added to the plan's videos."
      : "Files you upload here are linked in the email. They are not added to the plan's documents.";
  /** The email may carry a limited number of resources, counted across segments. */
  const selectionFull = selectedIds.length >= MAX_RESOURCES;
  /** The uploads belonging to the segment on screen. */
  const uploadedForTab = uploadedFiles.filter(
    (file) => file.kind === resourceTab,
  );

  /** Addresses typed into "Send to", reused by the compose links and draft. */
  const parsedRecipients = useMemo(
    () => parseRecipients(recipientsText),
    [recipientsText],
  );

  const contacts = data?.contacts ?? [];

  /**
   * The plan's contacts start as "main contact only"; once the advisor ticks or
   * unticks one the explicit selection takes over, so unticking the main contact
   * sticks even if the payload revalidates.
   */
  const selectedContactSet = useMemo(
    () =>
      new Set(
        selectedContactIds ??
          contacts.filter((contact) => contact.isMain).map((contact) => contact.id),
      ),
    [selectedContactIds, contacts],
  );
  const selectedContacts = useMemo(
    () => contacts.filter((contact) => selectedContactSet.has(contact.id)),
    [contacts, selectedContactSet],
  );

  /** Ticked contacts first, then extra typed addresses, de-duplicated. */
  const composeRecipients = useMemo(() => {
    const seen = new Set<string>();
    const emails: string[] = [];
    for (const email of [
      ...selectedContacts.map((contact) => contact.email),
      ...parsedRecipients.recipients,
    ]) {
      const key = email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      emails.push(email);
    }
    return emails;
  }, [selectedContacts, parsedRecipients]);

  const content = useMemo(() => {
    if (!shareData) return null;
    return buildShareContent(shareData, {
      channel: "email",
      resourceIds: selectedIds,
    });
  }, [shareData, selectedIds]);

  // Opening Outlook is the primary action. Mail compose links cannot carry HTML,
  // so the draft is the plain-text content — which is also the most deliverable
  // shape. The Copy actions below still produce the selected rich format.
  const plainContent = useMemo(() => {
    if (!shareData) return null;
    return buildShareContent(shareData, {
      channel: "plain",
      resourceIds: selectedIds,
    });
  }, [shareData, selectedIds]);

  // A compact text summary rides in the link so the draft is never empty. It is
  // capped well under the ~2 KB compose-URL limit. The designed HTML is copied
  // at click time; Ctrl+A / Ctrl+V swaps it in.
  const composeBody = useMemo(() => {
    if (!shareData) return "";
    return clampComposeBody(
      buildComposeText(shareData),
      shareData.portalResourcesUrl,
    );
  }, [shareData]);

  const composeSubject = plainContent?.subject ?? "";
  const outlookWebUrl = shareData
    ? buildOutlookWebComposeUrl({
        to: composeRecipients,
        subject: composeSubject,
        body: composeBody,
      })
    : "#";
  /** Load one saved flyer's template props and show them in a dialog. */
  const openFlyerPreview = useCallback(async (resourceId: string) => {
    const assetId = resourceId.replace(/^flyer:/, "");
    setFlyerPreviewOpen(true);
    setFlyerPreviewProps(null);
    setFlyerPreviewLoading(true);
    try {
      const response = await fetch(
        `/api/marketing/assets/${assetId}/flyer-preview`,
        { credentials: "same-origin" },
      );
      const body = (await response.json().catch(() => ({}))) as {
        data?: FlyerPreviewProps;
        error?: string;
      };
      if (!response.ok || !body.data) {
        toast.error(body.error || "Couldn't load the flyer preview");
        setFlyerPreviewOpen(false);
        return;
      }
      setFlyerPreviewProps(body.data);
    } catch {
      toast.error("Couldn't load the flyer preview");
      setFlyerPreviewOpen(false);
    } finally {
      setFlyerPreviewLoading(false);
    }
  }, []);

  /** Read the rendered document's height after every (re)load of the srcdoc. */
  const measurePreview = useCallback(() => {
    try {
      const doc = previewRef.current?.contentDocument;
      if (!doc) return;
      const height = Math.max(
        doc.documentElement?.scrollHeight ?? 0,
        doc.body?.scrollHeight ?? 0,
      );
      if (height > 0) {
        setPreviewHeight(
          Math.max(PREVIEW_FALLBACK_HEIGHT, Math.ceil(height)),
        );
      }
    } catch {
      // A blocked measurement keeps the previous height — never a blank preview.
    }
  }, []);

  /**
   * Make the preview's links behave like the real thing.
   *
   * The frame is sandboxed without scripts, so its own `target="_blank"` cannot
   * be trusted — a sandboxed frame's popup is routinely swallowed, which is why
   * a click appeared to do nothing while "Open in new tab" worked. The frame IS
   * same-origin (the sandbox keeps `allow-same-origin` for the height read), so
   * the click can be caught here and the URL handed to the top window, where a
   * user-initiated `window.open` is allowed.
   */
  const wirePreviewLinks = useCallback(() => {
    try {
      const doc = previewRef.current?.contentDocument;
      if (!doc?.body) return;
      // The document is replaced on every preview change, so this only guards
      // against a second `load` for the same document.
      if (doc.body.dataset.shareLinks === "wired") return;
      doc.body.dataset.shareLinks = "wired";
      doc.addEventListener(
        "click",
        (event) => {
          const anchor = (event.target as HTMLElement | null)?.closest?.(
            "a[href]",
          ) as HTMLAnchorElement | null;
          if (!anchor) return;
          event.preventDefault();
          window.open(anchor.href, "_blank", "noopener,noreferrer");
        },
        true,
      );
    } catch {
      // A blocked document keeps the frame as it is.
    }
  }, []);

  const toggleContact = (id: string) => {
    const next = new Set(selectedContactSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedContactIds(Array.from(next));
  };

  const toggleResource = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      if (next.size >= MAX_RESOURCES) {
        toast.error(`One email can include up to ${MAX_RESOURCES} resources.`, {
          description: "Untick one to add another.",
        });
        return;
      }
      next.add(id);
    }
    setSelectedIds(Array.from(next));
  };

  /**
   * Upload one file for this share.
   *
   * The bytes are relayed through `/share/attachments`, which stores them in R2
   * and answers with a presigned link — a recipient has no session, so a
   * same-origin API path would not open for them. A successful upload is ticked
   * straight away: the advisor added it in order to include it.
   */
  const handleFileUpload = useCallback(
    async (
      event: React.ChangeEvent<HTMLInputElement>,
      kind: "document" | "video",
    ) => {
      const input = event.target;
      const file = input.files?.[0];
      // Clear the input so re-picking the same file still fires a change.
      input.value = "";
      if (!file || !meetingId) return;
      // Nothing is uploaded that could not be included anyway — the cap counts
      // every segment, so an upload would otherwise sit unticked.
      if (selectedIds.length >= MAX_RESOURCES) {
        toast.error(`One email can include up to ${MAX_RESOURCES} resources.`, {
          description: "Untick one to upload another.",
        });
        return;
      }

      setUploadingFileName(file.name);
      try {
        const form = new FormData();
        form.append("file", file);
        const response = await fetch(
          `/api/meetings/${meetingId}/share/attachments`,
          { method: "POST", body: form },
        );
        const body = (await response.json().catch(() => ({}))) as {
          file?: UploadedShareFile;
          error?: string;
        };
        if (!response.ok || !body.file) {
          toast.error(body.error || "Couldn't upload this file");
          return;
        }
        const uploaded = { ...body.file, kind };
        setUploadedFiles((prev) => [...prev, uploaded]);
        setSelectedIds((prev) =>
          prev.includes(`upload:${uploaded.id}`)
            ? prev
            : [...prev, `upload:${uploaded.id}`],
        );
      } catch {
        toast.error("Couldn't upload this file");
      } finally {
        setUploadingFileName(null);
      }
    },
    [meetingId, selectedIds.length],
  );

  /** Drop an uploaded file from this share (the stored object is left alone). */
  const removeUploadedFile = (fileId: string) => {
    setUploadedFiles((prev) => prev.filter((file) => file.id !== fileId));
    setSelectedIds((prev) => prev.filter((id) => id !== `upload:${fileId}`));
  };

  const handleCopy = useCallback(async () => {
    if (!content) return;
    const copied = await copyRichTextToClipboard({
      html: content.html,
      text: content.text,
    });
    setCopyState(copied ? "copied" : "failed");
    if (copied) {
      toast.success("Email content copied", {
        description: "Paste it into Outlook with Ctrl + V (⌘ + V on Mac).",
      });
    } else {
      toast.error("Couldn't copy automatically", {
        description: "Select the preview text and copy it manually.",
      });
    }
  }, [content]);

  /**
   * Compose links cannot carry HTML, so the formatted content is copied
   * synchronously as the draft opens (an async write can be rejected once focus
   * moves to the new tab, which left the clipboard empty). Ctrl+A then Ctrl+V in
   * the body replaces the text summary with the designed email.
   */
  const copyForCompose = useCallback(() => {
    if (!content) return;
    const copied = copyRichTextSynchronously({
      html: content.html,
      text: content.text,
    });
    setComposeCopyState(copied ? "copied" : "blocked");
    if (copied) {
      toast.success("Draft opened — press Ctrl+A then Ctrl+V in the body", {
        description: "The designed email is on your clipboard.",
      });
    } else {
      toast.info("Draft opened with a text summary. Use Copy for the design.", {
        description: "Your browser blocked clipboard access.",
      });
    }
  }, [content]);

  /** Create the branded draft through the provider API (HTML body included). */
  const handleCreateDraft = useCallback(
    async (provider: "google" | "microsoft") => {
      if (!meetingId || !data) return;
      setCreatingDraft(provider);
      try {
        const response = await fetch(
          `/api/meetings/${meetingId}/share/draft`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              provider,
              recipients: composeRecipients,
              channel: "email",
              resourceIds: selectedIds,
              // Uploads live in the browser, so the draft route has to be told
              // about them — it builds the same HTML this preview shows.
              files: uploadedFiles.map((file) => ({
                name: file.name,
                url: file.url,
                kind: file.kind,
              })),
            }),
          },
        );
        const body = (await response.json().catch(() => ({}))) as {
          openUrl?: string;
          error?: string;
          code?: string;
        };
        if (response.status === 409 && body.code === "mailbox_not_connected") {
          // Same reasoning as the Connect button: a browser hand-off belongs in a
          // new tab, so the dialog, the ticked resources and the typed addresses
          // are not discarded by a same-tab navigation.
          window.open(
            `/api/mailbox/connect/${provider}?returnTo=/communications/meetings`,
            "_blank",
            "noopener,noreferrer",
          );
          return;
        }
        if (!response.ok) {
          toast.error(body.error || "Couldn't create the draft");
          return;
        }
        if (body.openUrl) {
          window.open(body.openUrl, "_blank", "noopener,noreferrer");
        }
        toast.success(
          `Branded draft created in ${provider === "google" ? "Gmail" : "Outlook"}`,
          {
            description:
              provider === "google"
                ? // Gmail exposes no URL flag for the compose size: it reopens
                  // whatever size the account used last, so expanding once is
                  // what makes every later draft open large.
                  "The designed body is already in the draft. Gmail reopens the compose size it used last — expand it once and it stays large."
                : "The body already contains the designed email.",
          },
        );
      } catch {
        toast.error("Couldn't create the draft");
      } finally {
        setCreatingDraft(null);
      }
    },
    [meetingId, data, composeRecipients, selectedIds, uploadedFiles],
  );

  const renderMailboxAction = (provider: "google" | "microsoft") => {
    const label = provider === "google" ? "Gmail" : "Outlook";
    const configured = mailboxStatus?.configured;
    /**
     * A provider whose OAuth credentials are missing used to be dropped from the
     * row entirely, which read as "the Outlook button is gone". It is offered
     * anyway, disabled and explained, so the row always shows both mailboxes and
     * the reason is discoverable instead of invisible.
     */
    const unavailable = configured?.[provider] === false;
    const connected = connectedProviders.has(provider);
    const busy = creatingDraft === provider;

    if (unavailable) {
      return (
        <Button
          key={provider}
          type="button"
          size="sm"
          variant="outline"
          className="w-44 justify-center gap-1.5 whitespace-nowrap"
          disabled
          title={`${label} mailbox integration is not configured on this deployment.`}
          data-testid={`share-connect-${provider}`}
          data-unavailable="true"
        >
          <LinkIcon className="h-3.5 w-3.5" />
          Connect {label}
        </Button>
      );
    }

    if (connected) {
      return (
        <Button
          key={provider}
          type="button"
          size="sm"
          className="w-44 justify-center gap-1.5 whitespace-nowrap"
          onClick={() => void handleCreateDraft(provider)}
          disabled={busy}
          data-testid={`share-create-draft-${provider}`}
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : provider === "google" ? (
            <Mails className="h-3.5 w-3.5" />
          ) : (
            <Mail className="h-3.5 w-3.5" />
          )}
          Create {label} draft
        </Button>
      );
    }

    return (
      <Button
        key={provider}
        asChild
        size="sm"
        variant="outline"
        className="w-44 justify-center gap-1.5 whitespace-nowrap"
      >
        <a
          href={`/api/mailbox/connect/${provider}?returnTo=/communications/meetings`}
          // The connect route hands off to the provider's OAuth consent screen, so
          // it leaves the app — open it in a new tab and keep this dialog intact.
          target="_blank"
          rel="noopener noreferrer"
          data-testid={`share-connect-${provider}`}
        >
          <LinkIcon className="h-3.5 w-3.5" />
          Connect {label}
        </a>
      </Button>
    );
  };

  const primaryLabel = "Copy email";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid max-h-[92vh] max-w-5xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-blue/10">
              <Share2 className="h-5 w-5 text-accent-blue" />
            </div>
            <DialogTitle>Share Meeting & Resources</DialogTitle>
          </div>
          <DialogDescription>
            Pick the plan contacts, choose the flyers and upload the files or
            videos to include (up to {MAX_RESOURCES} resources), check the branded
            email in the preview, then copy it or create a draft in Gmail or
            Outlook. Nothing is sent automatically.
          </DialogDescription>
        </DialogHeader>

        {/* The body scrolls; the footer stays pinned to the bottom. */}
        <div className="min-h-0 overflow-y-auto pr-1">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Preparing this meeting…
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-destructive/10">
              <AlertTriangle className="h-5 w-5 text-destructive" />
            </div>
            <p className="text-sm font-medium text-foreground">
              Could not load this meeting
            </p>
            <p className="max-w-sm text-xs text-muted-foreground">
              The meeting may have been deleted, or you may not have access to
              its plan.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => void mutate()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Try again
            </Button>
          </div>
        ) : data && content ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
            {/* Settings column */}
            <div className="space-y-4">
              {/* Meeting identity */}
              <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-card px-4 py-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-blue/10">
                  <Calendar className="h-4 w-4 text-accent-blue" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {data.meeting.title}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[
                      data.branding.companyName,
                      data.meeting.dateLabel,
                      data.meeting.timeLabel,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </div>

              {/* Recipients — plan contacts plus any extra addresses */}
              <div className="space-y-2 rounded-xl border border-border/60 bg-card p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Send to
                  </p>
                  <span
                    className="text-[11px] text-muted-foreground"
                    data-testid="share-recipient-count"
                  >
                    {composeRecipients.length} recipient
                    {composeRecipients.length === 1 ? "" : "s"}
                    {parsedRecipients.invalid.length > 0
                      ? ` · ${parsedRecipients.invalid.length} invalid`
                      : ""}
                  </span>
                </div>

                {contacts.length > 0 ? (
                  <ul className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
                    {contacts.map((contact) => {
                      const checked = selectedContactSet.has(contact.id);
                      return (
                        <li key={contact.id}>
                          <label
                            htmlFor={`share-contact-${contact.id}`}
                            className={cn(
                              "flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-colors",
                              checked
                                ? "border-accent-blue/40 bg-accent-blue/5"
                                : "border-border/60 hover:bg-muted/40",
                            )}
                          >
                            <Checkbox
                              id={`share-contact-${contact.id}`}
                              data-testid={`share-contact-${contact.id}`}
                              checked={checked}
                              onCheckedChange={() => toggleContact(contact.id)}
                              className="mt-0.5"
                            />
                            <span
                              className="block h-8 w-8 shrink-0 overflow-hidden rounded-full bg-muted"
                              data-testid={`share-contact-avatar-${contact.id}`}
                            >
                              <Headshot
                                src={contact.headshot}
                                alt={contact.name}
                                monogramName={contact.name}
                              />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-sm font-medium text-foreground">
                                  {contact.name}
                                </span>
                                {contact.isMain && (
                                  <span className="rounded-full bg-accent-blue/10 px-1.5 py-px text-[10px] font-semibold text-accent-blue">
                                    Main contact
                                  </span>
                                )}
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {[contact.role, contact.email]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                    This plan has no contacts with an email address yet.
                  </p>
                )}

                <div className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <Label
                      htmlFor="share-extra-recipients"
                      className="text-xs font-medium text-foreground"
                    >
                      Extra addresses
                    </Label>
                    {/* The rule belongs next to the field, not only in the
                        placeholder — a placeholder disappears on first keystroke. */}
                    <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                      Separate each address with a comma
                    </span>
                  </div>
                  <Textarea
                    id="share-extra-recipients"
                    data-testid="share-recipients"
                    value={recipientsText}
                    onChange={(event) => setRecipientsText(event.target.value)}
                    rows={2}
                    placeholder="client@company.com, hr@company.com"
                    aria-label="Additional recipients"
                  />
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Put a comma between addresses, e.g.{" "}
                    <span className="font-medium text-foreground/80">
                      a@company.com, b@company.com
                    </span>
                    . Ticked contacts and these addresses pre-fill the To field in
                    Outlook and Gmail.
                  </p>
                </div>
              </div>

            {/* Include resources — one segment per library */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Include resources
                </p>
                <span
                  className={cn(
                    "text-[11px] font-medium",
                    selectionFull ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground",
                  )}
                  data-testid="share-resource-count"
                >
                  {selectedIds.length} of {MAX_RESOURCES} selected
                </span>
              </div>

              <Tabs
                value={resourceTab}
                onValueChange={(value) =>
                  setResourceTab(value as ShareResourceKind)
                }
              >
                <TabsList className="grid w-full grid-cols-3">
                  {RESOURCE_TABS.map((tab) => (
                    <TabsTrigger
                      key={tab.value}
                      value={tab.value}
                      data-testid={`share-resource-tab-${tab.value}`}
                      className="gap-1.5"
                    >
                      {tab.label}
                      <span className="text-[10px] font-normal text-muted-foreground">
                        {resourceCounts[tab.value]}
                      </span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>

              {isUploadTab ? (
                /* Files and Videos are uploaders, not the plan's own lists: the
                   advisor attaches exactly what this email should carry. */
                <div className="space-y-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    data-testid="share-upload-input"
                    onChange={(event) =>
                      void handleFileUpload(
                        event,
                        resourceTab === "video" ? "video" : "document",
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingFileName !== null || selectionFull}
                    data-testid="share-upload-button"
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-3 text-xs font-medium text-muted-foreground transition-colors hover:border-accent-blue/40 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {uploadingFileName ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4" />
                    )}
                    {uploadingFileName
                      ? `Uploading ${uploadingFileName}…`
                      : uploadLabel}
                  </button>

                  {uploadedForTab.length === 0 ? (
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {uploadHint}
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {uploadedForTab.map((file) => {
                          const resourceId = `upload:${file.id}`;
                          const checked = selectedSet.has(resourceId);
                          const Icon = file.kind === "video" ? Video : FileText;
                          return (
                            <li key={file.id}>
                              <div className="flex items-start gap-1.5">
                                <label
                                  htmlFor={`share-resource-${resourceId}`}
                                  className={cn(
                                    "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-2.5 transition-colors",
                                    checked
                                      ? "border-accent-blue/40 bg-accent-blue/5"
                                      : "border-border/60 hover:border-accent-blue/30",
                                  )}
                                >
                                  <Checkbox
                                    id={`share-resource-${resourceId}`}
                                    data-testid={`share-resource-${resourceId}`}
                                    checked={checked}
                                    disabled={selectionFull && !checked}
                                    onCheckedChange={() =>
                                      toggleResource(resourceId)
                                    }
                                    className="mt-0.5"
                                  />
                                  <span className="flex min-w-0 flex-1 items-start gap-2">
                                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                                    <span className="min-w-0">
                                      <span className="block truncate text-sm font-medium text-foreground">
                                        {file.name}
                                      </span>
                                      {formatFileSize(file.size) && (
                                        <span className="mt-0.5 block text-xs text-muted-foreground">
                                          {formatFileSize(file.size)}
                                        </span>
                                      )}
                                    </span>
                                  </span>
                                </label>
                                <button
                                  type="button"
                                  onClick={() => removeUploadedFile(file.id)}
                                  data-testid={`share-upload-remove-${file.id}`}
                                  title="Remove this file"
                                  aria-label={`Remove ${file.name}`}
                                  className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border/60 text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                    </ul>
                  )}
                </div>
              ) : visibleResources.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-4 text-xs text-muted-foreground">
                  No {activeTabLabel} to share yet. The email will still include
                  the meeting details and a link to the portal.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {visibleResources.map((resource) => {
                    const Icon = RESOURCE_ICON[resource.kind] ?? FileText;
                    const checked = selectedSet.has(resource.id);
                    return (
                      <li key={resource.id}>
                        <div className="flex items-start gap-1.5">
                        <label
                          htmlFor={`share-resource-${resource.id}`}
                          className={cn(
                            "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-2.5 transition-colors",
                            checked
                              ? "border-accent-blue/40 bg-accent-blue/5"
                              : "border-border/60 hover:border-accent-blue/30",
                          )}
                        >
                          <Checkbox
                            id={`share-resource-${resource.id}`}
                            data-testid={`share-resource-${resource.id}`}
                            checked={checked}
                            disabled={selectionFull && !checked}
                            onCheckedChange={() => toggleResource(resource.id)}
                            className="mt-0.5"
                          />
                          <span className="flex min-w-0 flex-1 items-start gap-2">
                            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-foreground">
                                {resource.title}
                              </span>
                              {resource.description && (
                                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                                  {resource.description}
                                </span>
                              )}
                            </span>
                          </span>
                        </label>
                        {resource.kind === "flyer" && (
                          <button
                            type="button"
                            onClick={() => void openFlyerPreview(resource.id)}
                            data-testid={`share-resource-preview-${resource.id}`}
                            title="Preview flyer"
                            className="mt-1 inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border/60 px-2 text-xs font-medium text-muted-foreground transition-colors hover:border-accent-blue/40 hover:text-foreground"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Preview
                          </button>
                        )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            </div>

            {/* Preview column */}
            <div className="space-y-3">
            {/* Preview — pinned while the modal body scrolls, like the Create Plan
                contact-card preview. The column stays stretched to the row height,
                which is what gives the sticky block room to travel. */}
            <div className="space-y-2 lg:sticky lg:top-0 lg:z-10">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Preview
              </p>
              <div className="overflow-hidden rounded-xl border border-border/60 bg-white">
                <ScaledPreviewFrame designWidth={PREVIEW_WIDTH}>
                  <iframe
                    ref={previewRef}
                    title="Share preview"
                    data-testid="share-preview"
                    srcDoc={content.html}
                    // `allow-same-origin` lets the parent read the document's
                    // height; scripts stay blocked because `allow-scripts` is
                    // omitted. The popup tokens let a link in the email (Join the
                    // meeting, a resource) open in a NEW TAB instead of navigating
                    // this frame to a relative URL.
                    sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                    onLoad={() => {
                      measurePreview();
                      wirePreviewLinks();
                    }}
                    className="w-full border-0 bg-white"
                    // Never shorter than the original 520px frame; a longer
                    // email grows it so the modal scrolls instead of the frame.
                    style={{
                      height: Math.max(PREVIEW_FALLBACK_HEIGHT, previewHeight),
                    }}
                  />
                </ScaledPreviewFrame>
              </div>
            </div>
          </div>

          </div>
        ) : null}
        </div>

        {/* Nothing to act on until the meeting has loaded. */}
        {!isLoading && (
        <DialogFooter className="flex-col gap-2 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-end sm:space-x-0">
          {composeCopyState !== "idle" && (
            <p
              data-testid="share-compose-copy-state"
              className={cn(
                "text-[11px] font-medium sm:mr-auto",
                composeCopyState === "copied"
                  ? "text-green-600 dark:text-green-400"
                  : "text-amber-600 dark:text-amber-400",
              )}
            >
              {composeCopyState === "copied"
                ? "Design copied. Paste it into the open draft with Ctrl+A, Ctrl+V."
                : "Clipboard blocked. Use Copy email instead."}
            </p>
          )}
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 sm:flex-nowrap">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-44 justify-center gap-1.5 whitespace-nowrap"
              onClick={() => void handleCopy()}
              disabled={!content}
              data-testid="share-copy-primary"
            >
              {copyState === "copied" ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copyState === "copied" ? "Copied" : primaryLabel}
            </Button>
            {renderMailboxAction("google")}
            {renderMailboxAction("microsoft")}
            {data && (
              <Button
                asChild
                size="sm"
                variant="outline"
                className="w-44 justify-center gap-1.5 whitespace-nowrap"
              >
                <a
                  href={outlookWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={copyForCompose}
                  title="Opens an Outlook draft on the web and copies the designed email"
                  data-testid="share-open-outlook-web"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Outlook web draft
                </a>
              </Button>
            )}
          </div>
        </DialogFooter>
        )}
      </DialogContent>

      <Dialog open={flyerPreviewOpen} onOpenChange={setFlyerPreviewOpen}>
        <DialogContent
          className="max-h-[92vh] max-w-2xl overflow-y-auto"
          data-testid="share-flyer-preview"
        >
          <DialogHeader>
            <DialogTitle>Flyer preview</DialogTitle>
            <DialogDescription>
              The flyer recipients open from the email.
            </DialogDescription>
          </DialogHeader>
          {flyerPreviewLoading || !flyerPreviewProps ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading the flyer…
            </div>
          ) : (
            <FlyerPreview
              {...flyerPreviewProps}
              flyerTemplate={flyerPreviewProps.flyerTemplate}
              className="mx-auto h-auto w-full max-w-[560px] rounded-lg shadow-lg"
            />
          )}
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
