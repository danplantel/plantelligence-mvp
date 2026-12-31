/**
 * The document size ceiling, shared by every surface that accepts a document.
 *
 * The number is a product decision, not a transport one. Anything up to ~4 MB
 * rides the single-request relay (`/api/r2/upload-direct`); anything larger is
 * cut into 3 MB slices that the server assembles (`/api/r2/upload-chunked`, see
 * `uploadInChunks` in `lib/upload-to-r2.ts`), so a 15 MB PDF reaches storage
 * exactly like a small one — and the save that follows only ever carries the
 * storage key, never the bytes.
 */
export const MAX_DOCUMENT_MB = 15;

/** The same ceiling in bytes, for the file-size checks. */
export const MAX_DOCUMENT_BYTES = MAX_DOCUMENT_MB * 1024 * 1024;

/**
 * Largest PDF that may travel *inside* a single HTTP request body, measured in
 * base64 characters (4 MiB of base64 ≈ 3 MiB of PDF).
 *
 * Two ceilings land on this number. The host refuses any serverless request body
 * over ~4.5 MB at the edge — which is what `/api/extract-pdf-text` and
 * `/api/gemini/suggest-name` receive — and Gemini itself answers 413 (Request
 * Entity Too Large) once an inline request passes ~20 MB, with base64 inflating
 * the file by a third. Above this a PDF must be *referenced* (its R2 key) or left
 * out of the request; it must never be inlined.
 */
export const MAX_INLINE_PDF_BASE64_CHARS = 4 * 1024 * 1024;
