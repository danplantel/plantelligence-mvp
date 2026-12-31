export const dynamic = "force-dynamic";

/**
 * `complete` reads every slice back and writes the assembled object, so a 50 MB
 * file is 100 MB of storage traffic in one invocation — more than the default
 * function timeout on a slow link allows.
 */
export const maxDuration = 60;

import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth-options";
import {
  buildBrandingKey,
  buildDocumentKey,
  buildUploadKey,
  deleteObjectFromR2,
  getObjectFromR2,
  isR2Configured,
  putObjectBuffer,
  toCanonicalCategory,
} from "@/lib/r2";
import { getAuthorizedClient } from "@/lib/teammates/plan-guard.server";

/**
 * Chunked, same-origin upload for files the plain relay cannot carry.
 *
 * A browser cannot hand a large PDF to this app in one request — the platform
 * rejects any serverless request body over ~4.5 MB at the edge (413) before a
 * route runs — and it cannot PUT straight to the R2 bucket either, because that
 * is cross-origin and the bucket's CORS policy refuses it. So an 11 MB SPD had
 * nowhere to go: `uploadFileToR2` failed, the uploader fell back to inline
 * base64, and every later save of the plan died with a 413.
 *
 * This route opens a third way, using only same-origin requests that each stay
 * well under the platform limit:
 *
 *   1. `action: "init"`     → the caller is authorized for the destination (the
 *                             same check `/api/r2/upload-direct` runs) and the
 *                             FINAL key is built once, up front.
 *   2. `action: "part"`     → 3 MB slices are stored in the caller's own org
 *                             space as `…/uploads/chunks/{uploadId}/{index}`.
 *   3. `action: "complete"` → the slices are read back in order, concatenated
 *                             and written to the final key; the slices are then
 *                             deleted. Server-side reads/writes have no body
 *                             limit, so the assembled file can be far larger
 *                             than anything the browser could POST.
 *   4. `action: "abort"`    → drops the slices when the upload is abandoned.
 *
 * S3's own multipart upload is not usable here: every part except the last must
 * be at least 5 MiB, and a 5 MiB part is exactly what the platform refuses.
 */

/** Largest slice accepted — comfortably inside the platform's ~4.5 MB limit. */
const MAX_PART_BYTES = 4 * 1024 * 1024;

/** Ceiling for the assembled object, matching the single-request route. */
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;

const UPLOAD_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `org/{orgId}/uploads/chunks/{uploadId}/{index}` — always the caller's own space. */
function chunkKey(orgId: string, uploadId: string, index: number): string {
  return `org/${orgId}/uploads/chunks/${uploadId}/${index}`;
}

/**
 * The final destination key, authorized exactly like `/api/r2/upload-direct`:
 * a plan document needs `documents: edit` on that plan, a branding slot needs the
 * plan, and anything else lands in the caller's own org uploads.
 */
async function resolveDestinationKey(params: {
  userId: string;
  purpose: string;
  clientId?: string;
  slot?: string;
  category?: string;
  subPath?: string;
  fileName: string;
}): Promise<{ key: string } | { error: string; status: number }> {
  const { userId, purpose, clientId, slot, category, subPath, fileName } = params;

  if (purpose === "branding") {
    if (!clientId || !slot) {
      return {
        error: "clientId and slot required for branding upload",
        status: 400,
      };
    }
    const client = await getAuthorizedClient({
      clientIdOrSlug: clientId,
      userId,
    });
    if (!client) return { error: "Client not found", status: 404 };
    return {
      key: buildBrandingKey({ orgId: userId, planId: client.id, slot, fileName }),
    };
  }

  if (purpose === "document") {
    if (!clientId) {
      return { error: "clientId required for document upload", status: 400 };
    }
    const client = await getAuthorizedClient({
      clientIdOrSlug: clientId,
      userId,
      permission: "documents",
      level: "edit",
    });
    if (!client) return { error: "Client not found", status: 404 };
    return {
      key: buildDocumentKey({
        orgId: userId,
        planId: client.id,
        category: toCanonicalCategory(category ?? undefined),
        fileName,
      }),
    };
  }

  return {
    key: buildUploadKey({
      orgId: userId,
      subPath: (subPath || "misc").trim() || "misc",
      fileName,
    }),
  };
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isR2Configured()) {
      return NextResponse.json(
        { error: "R2 storage is not configured" },
        { status: 503 },
      );
    }
    const userId = session.user.id;

    const contentTypeHeader = request.headers.get("content-type") ?? "";
    const isMultipart = contentTypeHeader.includes("multipart/form-data");

    // ── part: store one slice ────────────────────────────────────────────────
    if (isMultipart) {
      const formData = await request.formData();
      const action = String(formData.get("action") || "part");
      if (action !== "part") {
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
      }
      const uploadId = String(formData.get("uploadId") || "");
      const index = Number(formData.get("index"));
      const part = formData.get("file");
      if (!UPLOAD_ID_RE.test(uploadId)) {
        return NextResponse.json({ error: "Invalid uploadId" }, { status: 400 });
      }
      if (!Number.isInteger(index) || index < 0) {
        return NextResponse.json({ error: "Invalid part index" }, { status: 400 });
      }
      if (!(part instanceof Blob)) {
        return NextResponse.json({ error: "Missing file part" }, { status: 400 });
      }
      if (part.size > MAX_PART_BYTES) {
        return NextResponse.json({ error: "Part too large" }, { status: 413 });
      }

      const buffer = Buffer.from(await part.arrayBuffer());
      const stored = await putObjectBuffer({
        key: chunkKey(userId, uploadId, index),
        body: buffer,
        contentType: "application/octet-stream",
      });
      if (!stored) {
        return NextResponse.json(
          { error: "Failed to store part" },
          { status: 500 },
        );
      }
      return NextResponse.json({ ok: true, index, size: part.size });
    }

    // ── JSON actions: init / complete / abort ───────────────────────────────
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const action = String(body.action || "");

    if (action === "init") {
      const totalBytes = Number(body.totalBytes ?? 0);
      if (Number.isFinite(totalBytes) && totalBytes > MAX_TOTAL_BYTES) {
        return NextResponse.json({ error: "File too large" }, { status: 413 });
      }
      const destination = await resolveDestinationKey({
        userId,
        purpose: String(body.purpose || "upload"),
        clientId: body.clientId ? String(body.clientId) : undefined,
        slot: body.slot ? String(body.slot) : undefined,
        category: body.category ? String(body.category) : undefined,
        subPath: body.subPath ? String(body.subPath) : undefined,
        fileName: String(body.fileName || "file"),
      });
      if ("error" in destination) {
        return NextResponse.json(
          { error: destination.error },
          { status: destination.status },
        );
      }
      // The final key is NOT returned here: `buildDocumentKey` stamps the key
      // with the current time, so a key minted at init would not be the one
      // `complete` writes. Init only proves the caller may upload, and the
      // destination is re-authorized (and the key minted) at `complete` — which
      // is the one that counts.
      return NextResponse.json({
        uploadId: crypto.randomUUID(),
        maxPartBytes: MAX_PART_BYTES,
      });
    }

    if (action === "complete") {
      const uploadId = String(body.uploadId || "");
      const totalChunks = Number(body.totalChunks);
      const contentType = String(
        body.contentType || "application/octet-stream",
      );
      if (!UPLOAD_ID_RE.test(uploadId)) {
        return NextResponse.json({ error: "Invalid uploadId" }, { status: 400 });
      }
      if (!Number.isInteger(totalChunks) || totalChunks < 1) {
        return NextResponse.json(
          { error: "Invalid chunk count" },
          { status: 400 },
        );
      }

      const destination = await resolveDestinationKey({
        userId,
        purpose: String(body.purpose || "upload"),
        clientId: body.clientId ? String(body.clientId) : undefined,
        slot: body.slot ? String(body.slot) : undefined,
        category: body.category ? String(body.category) : undefined,
        subPath: body.subPath ? String(body.subPath) : undefined,
        fileName: String(body.fileName || "file"),
      });
      if ("error" in destination) {
        return NextResponse.json(
          { error: destination.error },
          { status: destination.status },
        );
      }

      const parts: Uint8Array[] = [];
      let total = 0;
      for (let index = 0; index < totalChunks; index++) {
        const part = await getObjectFromR2(chunkKey(userId, uploadId, index));
        if (!part) {
          // A missing slice means the batch is incomplete — say so instead of
          // storing a truncated PDF, and let the caller retry the whole file.
          return NextResponse.json(
            { error: `Missing upload part ${index + 1} of ${totalChunks}` },
            { status: 409 },
          );
        }
        total += part.body.byteLength;
        if (total > MAX_TOTAL_BYTES) {
          return NextResponse.json({ error: "File too large" }, { status: 413 });
        }
        parts.push(part.body);
      }

      const assembled = new Uint8Array(total);
      let offset = 0;
      for (const part of parts) {
        assembled.set(part, offset);
        offset += part.byteLength;
      }

      const stored = await putObjectBuffer({
        key: destination.key,
        body: assembled,
        contentType,
      });

      // The slices are scratch: drop them whether or not the assembly worked.
      await Promise.all(
        parts.map((_, index) =>
          deleteObjectFromR2(chunkKey(userId, uploadId, index)).catch(
            () => false,
          ),
        ),
      );

      if (!stored) {
        return NextResponse.json(
          { error: "Failed to store object" },
          { status: 500 },
        );
      }
      return NextResponse.json({ key: destination.key });
    }

    if (action === "abort") {
      const uploadId = String(body.uploadId || "");
      const totalChunks = Number(body.totalChunks ?? 0);
      if (UPLOAD_ID_RE.test(uploadId) && Number.isInteger(totalChunks)) {
        await Promise.all(
          Array.from({ length: Math.max(0, totalChunks) }, (_, index) =>
            deleteObjectFromR2(chunkKey(userId, uploadId, index)).catch(
              () => false,
            ),
          ),
        );
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (error) {
    console.error("[R2 upload-chunked]", error);
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }
}
