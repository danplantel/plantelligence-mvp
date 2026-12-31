import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
// @ts-ignore
import pdfParse from "pdf-parse";
import { authOptions } from "@/lib/auth-options";
import { getObjectFromR2, isR2Configured } from "@/lib/r2";
import { resolveObjectAccess } from "@/lib/teammates/access.server";
import { normalizePdfText } from "@/lib/pdf-text-normalize";

/**
 * Extracted text of a PDF, for language/category detection and AI naming.
 *
 * The PDF arrives one of two ways:
 *
 *   `fileBase64`  — inline, for anything small (~3 MB of PDF). The whole PDF is
 *                   the request body, so the host's ~4.5 MB serverless body
 *                   limit caps it, and a bigger file is refused with **413**
 *                   before this handler runs.
 *   `storageKey`  — the R2 key of a PDF that is already stored. Uploads are
 *                   saved to R2 before they are analysed, so a large document
 *                   comes back this way and is read server-side, with no body
 *                   at all. The key is authorized with the same check the R2
 *                   object proxy uses.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { fileBase64, storageKey } = body;

    let buffer: Buffer;

    if (typeof storageKey === "string" && storageKey.trim()) {
      // ── Path 1: read the stored object (no request body limit) ─────────────
      const key = storageKey.trim();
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
      const access = await resolveObjectAccess({
        userId: session.user.id,
        key,
      });
      if (!access.allowed) {
        return NextResponse.json(
          { error: "Access denied to this object" },
          { status: 403 },
        );
      }
      const object = await getObjectFromR2(key);
      if (!object) {
        return NextResponse.json({ error: "Object not found" }, { status: 404 });
      }
      buffer = Buffer.from(object.body);
    } else if (fileBase64 && typeof fileBase64 === "string") {
      // ── Path 2: inline base64 (small files) ────────────────────────────────
      // Reject R2 keys or placeholders - this endpoint expects inline base64 PDF content only
      if (
        fileBase64 === "r2:stored" ||
        fileBase64.startsWith("org/") ||
        (fileBase64.length < 100 && !fileBase64.startsWith("data:"))
      ) {
        return NextResponse.json(
          { error: "PDF content must be inline base64 or data URL; pass storageKey for a stored document" },
          { status: 400 }
        );
      }

      if (fileBase64.startsWith("data:")) {
        const base64Data = fileBase64.split(",")[1];
        if (!base64Data) {
          return NextResponse.json(
            { error: "Invalid data URL" },
            { status: 400 }
          );
        }
        buffer = Buffer.from(base64Data, "base64");
      } else {
        buffer = Buffer.from(fileBase64, "base64");
      }
    } else {
      return NextResponse.json(
        { error: "No file provided" },
        { status: 400 }
      );
    }

    const data = await pdfParse(buffer);
    // pdf-parse returns some benefit booklets (ADP plan highlights, etc.) with every
    // line reversed character-by-character. That garbled text makes franc-based
    // language detection mislabel English documents as Spanish and defeats keyword
    // category detection — normalize it before returning so every consumer (language,
    // category, Gemini) sees the real English/Spanish words.
    const fullText = normalizePdfText(data.text || "");

    return NextResponse.json({ text: fullText.trim() });
  } catch (error) {
    console.error("[extract-pdf-text] Error:", error);
    return NextResponse.json(
      { error: "Failed to extract text from PDF", details: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
