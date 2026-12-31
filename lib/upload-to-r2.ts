import { toR2BrandingKey } from "@/lib/branding-image-url";
import { verifyR2ObjectReadableViaApp } from "@/lib/r2-read-verify";

/**
 * Largest file that can be relayed through the app server.
 *
 * The platform rejects any serverless request body over ~4.5 MB at the edge (413)
 * before the route runs, so relaying more than this can never succeed — it only
 * re-uploads the bytes to watch them fail. `upload-direct` accepts up to 15 MB, so
 * this is the effective ceiling for the relay path.
 */
const MAX_SERVER_FALLBACK_BYTES = 4 * 1024 * 1024;

/** Server-side (same-origin) upload — no browser→R2 CORS preflight. */
async function uploadThroughAppServer(
  file: File,
  params: {
    purpose: PresignPurpose;
    subPath?: string;
    clientId?: string;
    fileName: string;
    contentType: string;
    slot?: string;
    category?: string;
    type?: string;
  },
): Promise<string | null> {
  if (file.size > MAX_SERVER_FALLBACK_BYTES) return null;
  const form = new FormData();
  form.append("file", file);
  form.append("fileName", params.fileName);
  form.append("contentType", params.contentType);
  form.append("purpose", params.purpose);
  if (params.subPath?.trim()) form.append("subPath", params.subPath.trim());
  if (params.clientId) form.append("clientId", params.clientId);
  if (params.slot) form.append("slot", params.slot);
  if (params.category) form.append("category", params.category);
  if (params.type) form.append("type", params.type);
  const res = await fetch("/api/r2/upload-direct", {
    method: "POST",
    body: form,
    credentials: "include",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error("[upload-to-r2] Server upload failed", res.status, text);
    return null;
  }
  const data = (await res.json()) as { key?: string };
  const key = data.key ?? null;
  if (!key) return null;

  // The relay writing through the server is not proof the object landed. The
  // presigned path below verifies the key it hands back, but this path used to
  // return it blind — so every `if (viaServer) return viaServer;` caller could
  // persist a dangling key.
  //
  // That failure is invisible at first: callers store the cropped `previewDataUrl`
  // alongside the key, so the trigger renders from the local data URL and looks
  // correct. Once that local value is gone — navigating away and back, or a
  // remount — the trigger falls back to the key and the image 404s. Verifying
  // here covers every relay call site at once; a null result makes each caller
  // fall through to the presigned path (or throw), so a dangling key is never
  // returned.
  if (!(await verifyR2ObjectReadableViaApp(key))) {
    console.warn(
      "[upload-to-r2] Server-relayed key is not readable, refusing to return it",
      key,
    );
    return null;
  }

  return key;
}

/**
 * Client-side helper: upload a file directly to R2 using a presigned URL.
 * Use this instead of sending file bytes to the app server.
 *
 * Flow: 1) POST /api/r2/presign-upload → { uploadUrl, key }
 *       2) PUT file to uploadUrl (with Content-Type)
 *       3) Return key for the API to store in DB
 */

export type PresignPurpose = "document" | "branding" | "upload";

export interface UploadToR2Options {
  file: File;
  purpose: PresignPurpose;
  clientId?: string;
  fileName?: string;
  category?: string;
  type?: string;
  slot?: string;
  subPath?: string;
  /** Fired during PUT to presigned URL (bytes sent / total). */
  onProgress?: (loaded: number, total: number) => void;
}

function putFileToPresignedUrl(
  uploadUrl: string,
  file: File,
  contentType: string,
  onProgress?: (loaded: number, total: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(ev.loaded, ev.total);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      reject(new Error(`Upload failed: ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("Upload network error"));
    // An aborted PUT fires `onabort`, never `onerror` — without this the promise
    // stayed pending forever, so the caller's upload never settled and the wizard
    // kept waiting on it (its saved state, its pending-upload counter).
    xhr.onabort = () => reject(new Error("Upload aborted"));
    xhr.send(file);
  });
}

/**
 * Upload file to R2 via presigned URL. Returns the storage key on success, null on failure or if R2 is not configured.
 */
export async function uploadFileToR2(options: UploadToR2Options): Promise<string | null> {
  const {
    file,
    purpose,
    clientId,
    fileName = file.name,
    category,
    type,
    slot,
    subPath,
    onProgress,
  } = options;

  const contentType = file.type || "application/pdf";

  // Small images (branding backgrounds/logos, advisor headshots/company logos,
  // thumbnails, banners, small documents) are uploaded through the SAME-ORIGIN
  // server route FIRST — it is CORS-free and deterministic. A direct browser PUT
  // to the R2 presigned URL is cross-origin and gets blocked by the bucket CORS
  // policy on www.plantel.pro (No 'Access-Control-Allow-Origin'), so we avoid it
  // whenever we can relay through the server. The relay is capped conservatively
  // below common platform body-size limits (~4.5 MB on Vercel); anything larger
  // falls through to the presigned direct-upload path below.
  const SERVER_UPLOAD_MAX = 4 * 1024 * 1024;
  if (file.size <= SERVER_UPLOAD_MAX) {
    const viaServer = await uploadThroughAppServer(file, {
      purpose,
      subPath,
      clientId,
      fileName,
      contentType,
      slot,
      category,
      type,
    });
    if (viaServer) return viaServer;
    // Server upload unavailable (e.g. R2 not configured, transient failure) —
    // fall through to the presigned flow below, which returns null on a 503.
  }

  const presignRes = await fetch("/api/r2/presign-upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      purpose,
      clientId,
      fileName,
      contentType,
      category,
      type,
      slot,
      subPath,
    }),
  });

  if (!presignRes.ok) {
    if (presignRes.status === 503) {
      console.warn("[upload-to-r2] R2 not configured, use legacy upload");
      return null;
    }
    const err = await presignRes.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || `Presign failed: ${presignRes.status}`);
  }

  const { uploadUrl, key } = (await presignRes.json()) as { uploadUrl: string; key: string };
  if (!uploadUrl || !key) {
    console.error("[upload-to-r2] Missing uploadUrl or key in response");
    return null;
  }

  let putOk = false;
  try {
    await putFileToPresignedUrl(uploadUrl, file, contentType, onProgress);
    putOk = true;
  } catch (xhrErr) {
    console.warn("[upload-to-r2] XHR PUT failed, trying fetch", xhrErr);
  }

  if (!putOk) {
    let putRes: Response | null = null;
    try {
      putRes = await fetch(uploadUrl, {
        method: "PUT",
        body: file,
        headers: {
          "Content-Type": contentType,
        },
      });
    } catch (fetchErr) {
      // The cross-origin PUT was rejected by the browser (CORS/network) before a
      // response arrived — retry through the same-origin server route instead.
      console.warn(
        "[upload-to-r2] fetch PUT failed (CORS/network), trying server upload",
        fetchErr,
      );
      if (file.size <= MAX_SERVER_FALLBACK_BYTES) {
        const viaServer = await uploadThroughAppServer(file, {
          purpose,
          subPath,
          clientId,
          fileName,
          contentType,
          slot,
          category,
          type,
        });
        if (viaServer) return viaServer;
      }
      throw fetchErr;
    }

    if (!putRes.ok) {
      const errBody = await putRes.text().catch(() => "");
      console.error("[upload-to-r2] PUT failed", putRes.status, errBody);
      if (file.size <= MAX_SERVER_FALLBACK_BYTES) {
        const viaServer = await uploadThroughAppServer(file, {
          purpose,
          subPath,
          clientId,
          fileName,
          contentType,
          slot,
          category,
          type,
        });
        if (viaServer) return viaServer;
      }
      throw new Error(`Upload to R2 failed: ${putRes.status}`);
    }
    putOk = true;
  }

  // A returned key is not proof that the object landed — and a dangling key is
  // worse than a failed upload: it is persisted as the branding value and then
  // renders as a broken image everywhere (public portal header included).
  //
  // Branding uploads are the exposed case: logo background removal produces a
  // large transparent PNG, which exceeds the same-origin relay cap below and
  // therefore takes this cross-origin presigned path. Verify EVERY purpose, and
  // only hand back a key the app can actually read.
  const readable = await verifyR2ObjectReadableViaApp(key);
  if (!readable) {
    console.warn(
      "[upload-to-r2] Upload returned a key but the object is not readable; retrying through the server",
      key,
    );
    // Same-origin relay writes through the server and fails loudly, so it is the
    // reliable retry whenever the file is within the platform body limit.
    if (file.size <= MAX_SERVER_FALLBACK_BYTES) {
      const viaServer = await uploadThroughAppServer(file, {
        purpose,
        subPath,
        clientId,
        fileName,
        contentType,
        slot,
        category,
        type,
      });
      if (viaServer) return viaServer;
    }
    throw new Error("Uploaded object is not readable from storage");
  }

  return key;
}

/** Decode a `data:` URL into a `File` so it can use the normal upload path. */
export function dataUrlToFile(dataUrl: string, fileName: string): File {
  const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(dataUrl);
  if (!match) throw new Error("Not a data URL");
  const [, mime, base64, payload] = match;
  const type = mime || "application/octet-stream";

  if (!base64) {
    return new File([decodeURIComponent(payload)], fileName, { type });
  }

  const binary = atob(payload);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([buffer], fileName, { type });
}

export interface UploadDataUrlOptions {
  dataUrl: string;
  fileName?: string;
  purpose?: PresignPurpose;
  clientId?: string;
  subPath?: string;
}

/**
 * Upload an in-memory `data:` URL to R2.
 *
 * Used where an image is kept as a data URL while the user edits (so the preview
 * paints instantly) and only needs a storage key when the record is saved.
 */
export async function uploadDataUrlToR2(
  options: UploadDataUrlOptions,
): Promise<string | null> {
  const fileName = options.fileName || "image.png";
  const file = dataUrlToFile(options.dataUrl, fileName);
  return uploadFileToR2({
    file,
    purpose: options.purpose ?? "upload",
    clientId: options.clientId,
    fileName: file.name,
    subPath: options.subPath,
  });
}

/**
 * Release an advisor-owned BRANDING object the advisor no longer wants, without
 * deleting one that a plan or benefit still points at.
 *
 * The advisor's brand background is seeded as a plan/benefit Hero Banner Image
 * default, so the same key can be referenced by plan rows long after the
 * advisor clears it. `/api/r2/release` checks those references first and keeps
 * a referenced object. For objects nothing points at it behaves like
 * `deleteFromR2`.
 *
 * Returns true when the caller can forget the key (deleted, R2 off, or still
 * referenced); false on a transport/API error.
 */
export async function releaseBrandingObject(
  key: string | null | undefined,
): Promise<boolean> {
  const canonical = toR2BrandingKey(key);
  if (!canonical) return true;
  try {
    const res = await fetch("/api/r2/release", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: canonical }),
      credentials: "include",
    });
    return res.ok || res.status === 503;
  } catch {
    return false;
  }
}

/**
 * Delete an object from R2 by key (client-side). Call when user removes logo/headshot so the file is removed from Cloudflare.
 * Returns true if delete succeeded or R2 not configured; false on API error.
 */
export async function deleteFromR2(key: string | null | undefined): Promise<boolean> {
  const canonical = toR2BrandingKey(key);
  if (!canonical) return true;
  try {
    const res = await fetch("/api/r2/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: canonical }),
      credentials: "include",
    });
    if (res.status === 503) return true; // R2 not configured, nothing to delete
    if (!res.ok) return false;
    return true;
  } catch {
    return false;
  }
}
