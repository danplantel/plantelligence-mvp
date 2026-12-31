/**
 * Size ceilings for what we hand to the Gemini `generateContent` API.
 *
 * Gemini answers **413 (Request Entity Too Large)** when a request exceeds its
 * inline-data budget (~20 MB), and base64 is 4/3 of the file — so a large PDF
 * sent as `inline_data` is refused before the model ever reads it. The same
 * bytes also pass through our own `/api/gemini/suggest-name` route, where the
 * host rejects any serverless body over ~4.5 MB at the edge.
 *
 * Both ceilings are cleared by sending the PDF only when it is small, and
 * falling back to the extracted text (already in the prompt) otherwise. Naming
 * barely needs the pixels: the text is what drives the title, and a scanned
 * PDF has no text to send anyway.
 */

/**
 * Largest inline PDF we will attach, measured in base64 characters.
 *
 * 4 MiB of base64 is ~3 MiB of PDF, which keeps the whole JSON request under
 * the ~4.5 MB body limit of the app route that relays it.
 */
export const MAX_INLINE_PDF_BASE64_CHARS = 4 * 1024 * 1024;
