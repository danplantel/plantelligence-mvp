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
