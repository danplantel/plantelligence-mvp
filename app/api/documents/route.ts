import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { R2_FILEURL_PLACEHOLDER, isR2Configured } from "@/lib/r2";
import {
  listAccessiblePlanIds,
  resolvePlanAccess,
} from "@/lib/teammates/access.server";
import { getAuthorizedClient } from "@/lib/teammates/plan-guard.server";
import { resolvePersistedDocumentCategory } from "@/lib/document-category";
import {
  CUSTOM_BENEFIT_CATEGORY,
  customBenefitTitleFromHubs,
} from "@/lib/benefit-custom-name";
import { sortDocumentRowsByCustomOrder } from "@/lib/documents/document-sort";
import { normalizeDocumentLanguage } from "@/lib/documents/document-capacity";
import {
  checkPlanDocumentCapacity,
  documentCapacityErrorBody,
  loadPlanCapacityState,
} from "@/lib/documents/document-capacity.server";

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get("clientId");
    const search = searchParams.get("search");
    const typeFilter = searchParams.get("type");
    const includeArchived = searchParams.get("includeArchived") === "1";

    // Build where clause — do not use `archivedAt: null` in Prisma MongoDB where (omits docs
    // where the field is missing). Filter active docs in JS instead (same pattern as client portal).
    //
    // Use direct clientId + verify ownership via separate client lookup, because the
    // Prisma relation filter `client: { userId }` can behave inconsistently with MongoDB
    // (same pattern as GET /api/documents/client/[clientId]).
    const whereClause: any = {};

    // Add client filter if specified
    if (clientId) {
      // T2: the caller may be the plan owner OR a teammate assigned to it. The
      // previous owner-only lookup returned 404 for every teammate.
      const access = await resolvePlanAccess({
        userId: session.user.id,
        clientIdOrSlug: clientId,
        permission: "documents",
        level: "view",
      });
      if (!access.allowed) {
        return NextResponse.json(
          { error: access.message, code: access.reason },
          { status: access.reason === "plan_not_found" ? 404 : 403 },
        );
      }
      // Use the resolved id, so a slug request still filters correctly.
      whereClause.clientId = access.clientId;
    } else {
      // No plan specified: scope to every plan the caller may see.
      //
      // This replaces the relation filter `client: { userId }`, which matched
      // nothing at all for a teammate — a collaborator opening the documents
      // list saw an empty page even with documents assigned. An empty array
      // correctly yields no documents.
      const accessiblePlanIds = await listAccessiblePlanIds(session.user.id);
      whereClause.clientId = { in: accessiblePlanIds };
    }

    // Add search filter if specified
    if (search) {
      whereClause.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { fileName: { contains: search, mode: "insensitive" } },
        { client: { companyName: { contains: search, mode: "insensitive" } } },
      ];
    }

    // Add type filter if specified
    if (typeFilter && typeFilter !== "all") {
      whereClause.title = { contains: typeFilter, mode: "insensitive" };
    }

    // Fetch documents with client information
    // IMPORTANT: Don't return fileUrl (base64 data) for security and performance
    // Using include instead of select to avoid issues with optional fields
    // Take limit prevents MongoDB sort memory errors on large datasets
    const documentsRaw = await prisma.document.findMany({
      where: whereClause,
      include: {
        client: {
          select: {
            id: true,
            companyName: true,
          },
        },
      },
      orderBy: {
        uploadedAt: "desc",
      },
      take: 500,
    });

    const activeRaw = includeArchived
      ? documentsRaw
      : documentsRaw.filter(
          (d: { archivedAt: Date | null }) => d.archivedAt == null,
        );

    // Respect advisor-set custom order (sortOrder); untracked rows fall back to newest first.
    const orderedRaw = sortDocumentRowsByCustomOrder(activeRaw);

    // Transform to only include needed fields (excluding fileUrl for security)
    const documents = orderedRaw.map((doc: any) => ({
      id: doc.id,
      title: doc.title,
      fileName: doc.fileName,
      type: doc.type,
      shortDescription: doc.shortDescription || null,
      language: doc.language || null,
      uploadedAt: doc.uploadedAt,
      expirationDate: doc.expirationDate
        ? doc.expirationDate.toISOString()
        : null,
      client: doc.client,
      category: doc.category ?? null,
      categorySuggested: doc.categorySuggested ?? null,
      categoryConfidence: doc.categoryConfidence ?? null,
      showQrCode: doc.showQrCode ?? true,
      archivedAt: doc.archivedAt
        ? doc.archivedAt.toISOString()
        : null,
      /** Stable relative URL for authenticated view redirect (no presigned URL in JSON). */
      viewUrl: `/api/documents/${doc.id}/view`,
    }));

    // The plan's Custom benefit is stored under "Company / Plan Sponsor" with the
    // advisor's own name in `title`. The Documents page's capacity strip shows that
    // name where "Other Benefits" would otherwise stand, so it needs the name — and
    // only when one plan was asked for, since a plan-less list has no single Custom
    // benefit to name. A placeholder title reads as no name at all (the helper decides),
    // which leaves the strip on its generic wording.
    let customBenefitTitle: string | null = null;
    if (clientId && typeof whereClause.clientId === "string") {
      const customBenefit = await prisma.benefit.findFirst({
        where: {
          clientId: whereClause.clientId,
          category: CUSTOM_BENEFIT_CATEGORY,
        },
        select: { title: true },
      });
      customBenefitTitle = customBenefitTitleFromHubs([
        {
          category: CUSTOM_BENEFIT_CATEGORY,
          title: customBenefit?.title ?? null,
        },
      ]);
    }

    return NextResponse.json({
      success: true,
      data: documents,
      customBenefitTitle,
    });
  } catch (error) {
    console.error("Error fetching documents:", error);
    console.error("Error details:", {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    return NextResponse.json(
      { 
        error: "Failed to fetch documents",
        details: error instanceof Error ? error.message : String(error)
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const contentType = request.headers.get("content-type") ?? "";
    // R2 flow: client already uploaded to R2; create document with storageKey only
    if (contentType.includes("application/json")) {
      const body = await request.json();
      const {
        clientId,
        storageKey,
        fileName,
        title,
        type,
        category,
        categorySuggested,
        categoryConfidence,
        shortDescription,
        language,
        showQrCode,
        expirationDate: expirationDateBody,
      } = body as {
        clientId?: string;
        storageKey?: string;
        fileName?: string;
        title?: string;
        type?: string;
        category?: string;
        categorySuggested?: string | null;
        categoryConfidence?: number | null;
        shortDescription?: string | null;
        language?: string | null;
        showQrCode?: boolean;
        expirationDate?: string | null;
      };
      if (!clientId || !storageKey || !fileName) {
        return NextResponse.json(
          { error: "Missing required fields: clientId, storageKey, fileName" },
          { status: 400 }
        );
      }
      const categoryTrim =
        typeof category === "string" ? category.trim() : "";
      // T2: uploading is a document write, so it needs `documents: edit` — the
      // owner passes, and so does a teammate who holds that row. The previous
      // owner-only lookup returned 404 for every teammate.
      const client = await getAuthorizedClient({
        clientIdOrSlug: clientId,
        userId: session.user.id,
        permission: "documents",
        level: "edit",
      });
      if (!client) {
        return NextResponse.json({ error: "Client not found" }, { status: 404 });
      }
      const docType = type ?? "Document";
      const suggested =
        typeof categorySuggested === "string" && categorySuggested.trim()
          ? categorySuggested.trim()
          : null;
      const confidence =
        typeof categoryConfidence === "number" && Number.isFinite(categoryConfidence)
          ? Math.round(categoryConfidence)
          : null;
      let expirationDate: Date | null = null;
      if (
        expirationDateBody != null &&
        String(expirationDateBody).trim() !== ""
      ) {
        const d = new Date(String(expirationDateBody).trim());
        if (!Number.isNaN(d.getTime())) {
          expirationDate = d;
        }
      }
      const categoryHub = resolvePersistedDocumentCategory(
        docType,
        categoryTrim || undefined,
        storageKey.trim(),
      );

      // Idempotency guard: the client upload flow can race its own auto-persist
      // (e.g. the debounced optional-documents save + persistNewDocumentsToApi both
      // firing for the same upload). Never create a second row for the same
      // client + R2 object.
      //
      // `client.id`, not the caller's value: `clientIdOrSlug` may have been a
      // plan SLUG (the portal addresses plans by slug), and a slug is not a
      // foreign key.
      const existing = await prisma.document.findFirst({
        where: {
          clientId: client.id,
          storageKey: storageKey.trim(),
        },
        select: { id: true, title: true, fileName: true },
      });
      if (existing) {
        return NextResponse.json({
          message: "Document already exists (R2)",
          document: existing,
        });
      }

      // Hard cap: nine active documents per benefit and language for this plan. The
      // idempotency guard above runs first, so retrying a document that is already
      // stored never reads as a tenth.
      const docLanguage = normalizeDocumentLanguage(language);
      const capacityState = await loadPlanCapacityState(client.id);
      const capacityViolations = checkPlanDocumentCapacity(
        capacityState,
        [
          {
            type: docType,
            category: categoryHub,
            language: docLanguage,
            storageKey: storageKey.trim(),
          },
        ],
        { skipStoredKeys: true },
      );
      if (capacityViolations.length > 0) {
        return NextResponse.json(documentCapacityErrorBody(capacityViolations), {
          status: 409,
        });
      }

      const doc = await prisma.document.create({
        data: {
          title: (title ?? fileName.replace(/\.[^.]+$/, "")) || "Document",
          fileName,
          fileUrl: R2_FILEURL_PLACEHOLDER,
          storageKey: storageKey.trim(),
          type: docType,
          shortDescription: shortDescription ?? null,
          language: docLanguage,
          clientId: client.id,
          category: categoryHub,
          categorySuggested: suggested,
          categoryConfidence: confidence,
          showQrCode: showQrCode !== false,
          ...(expirationDate ? { expirationDate } : {}),
          uploadedAt: new Date(),
        } as any,
      });
      return NextResponse.json({
        message: "Document created (R2)",
        document: { id: doc.id, title: doc.title, fileName: doc.fileName },
      });
    }

    if (isR2Configured()) {
      return NextResponse.json(
        {
          error: "File upload via FormData is disabled when R2 is configured. Use presign → PUT to R2, then POST with storageKey in JSON.",
        },
        { status: 400 }
      );
    }

    const formData = await request.formData();
    const clientId = formData.get("clientId") as string;
    const spdFile = formData.get("spdFile") as File;
    const spdFileName = formData.get("spdFileName") as string;
    const provideSpanishVersions = formData.get("provideSpanishVersions") === "true";

    if (!clientId || !spdFile || !spdFileName) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    // Verify the caller may write documents on this plan (T2).
    const client = await getAuthorizedClient({
      clientIdOrSlug: clientId,
      userId: session.user.id,
      permission: "documents",
      level: "edit",
    });

    if (!client) {
      return NextResponse.json({ error: "Client not found" }, { status: 404 });
    }

    // Get existing documents for this client
    const existingDocuments = await prisma.document.findMany({
      where: { clientId: clientId }
    });

    // Handle SPD document
    const spdTitle = formData.get("spdTitle") as string;
    const spdShortDescription = formData.get("spdShortDescription") as string | null;
    let spdDocument;

    if (spdFile) {
      // New file uploaded - convert to base64 and create/update
      const bytes = await spdFile.arrayBuffer();
      const buffer = Buffer.from(bytes);
      const base64 = buffer.toString("base64");
      
      // Ensure we have a proper data URL format
      let fileUrl;
      if (base64.startsWith('data:')) {
        // Already a data URL, use as is
        fileUrl = base64;
      } else {
        // Just base64 data, add data URL prefix
        fileUrl = `data:${spdFile.type};base64,${base64}`;
      }
      
      

      // Delete existing SPD document if any
      const deletedSpdDocs = await prisma.document.deleteMany({
        where: {
          clientId: clientId,
          title: { contains: "SPD" }
        }
      });

      // Create new SPD document
      spdDocument = await prisma.document.create({
        data: {
          title: spdTitle || "SPD (Summary Plan Description)",
          fileName: spdFileName,
          fileUrl: fileUrl,
          type: "SPD", // Always SPD for this field
          shortDescription: spdShortDescription || null,
          category: resolvePersistedDocumentCategory("SPD", null),
          clientId: clientId,
          uploadedAt: new Date(),
        } as any,
      });
    } else {
      // No new file, just update title and shortDescription if changed
      const existingSpd = existingDocuments.find(doc => doc.title.includes("SPD"));
      if (existingSpd) {
        const updateData: { title?: string; shortDescription?: string | null } = {};
        if (spdTitle && existingSpd.title !== spdTitle) {
          updateData.title = spdTitle;
        }
        if (spdShortDescription !== null && (existingSpd as any).shortDescription !== spdShortDescription) {
          updateData.shortDescription = spdShortDescription || null;
        }
        if (Object.keys(updateData).length > 0) {
          spdDocument = await prisma.document.update({
            where: { id: existingSpd.id },
            data: updateData as any
          });
        } else {
          spdDocument = existingSpd;
        }
      } else {
        spdDocument = existingSpd;
      }
    }

    // Process SBC files - handle both new uploads and title updates
    const sbcDocuments = [];
    const existingSbcDocs = existingDocuments.filter(doc => doc.title.startsWith("SBC"));
    
    // Process new SBC file uploads
    let index = 0;
    while (formData.get(`sbcFile_${index}`)) {
      const sbcFile = formData.get(`sbcFile_${index}`) as File;
      const sbcFileName = formData.get(`sbcFileName_${index}`) as string;
      const sbcTitle = formData.get(`sbcTitle_${index}`) as string;
      const sbcShortDescription = formData.get(`sbcShortDescription_${index}`) as string | null;

      if (sbcFile && sbcFileName) {
        const sbcBytes = await sbcFile.arrayBuffer();
        const sbcBuffer = Buffer.from(sbcBytes);
        const sbcBase64 = sbcBuffer.toString("base64");
        
        // Ensure we have a proper data URL format
        let sbcFileUrl;
        if (sbcBase64.startsWith('data:')) {
          // Already a data URL, use as is
          sbcFileUrl = sbcBase64;
        } else {
          // Just base64 data, add data URL prefix
          sbcFileUrl = `data:${sbcFile.type};base64,${sbcBase64}`;
        }
        
        

        const sbcDocument = await prisma.document.create({
          data: {
            title: sbcTitle || `SBC Document ${index + 1}`,
            fileName: sbcFileName,
            fileUrl: sbcFileUrl,
            type: "SBC", // Always SBC for additional documents
            shortDescription: sbcShortDescription || null,
            category: resolvePersistedDocumentCategory("SBC", null),
            clientId: clientId,
            uploadedAt: new Date(),
          } as any,
        });

        sbcDocuments.push(sbcDocument);
      }
      index++;
    }

    // Process title and shortDescription updates for existing SBC documents (no new files)
    const sbcTitleUpdates = [];
    for (let i = 0; i < existingSbcDocs.length; i++) {
      const sbcTitle = formData.get(`sbcTitle_${i}`) as string;
      const sbcShortDescription = formData.get(`sbcShortDescription_${i}`) as string | null;
      const existingDoc = existingSbcDocs[i];
      
      const updateData: { title?: string; shortDescription?: string | null } = {};
      if (sbcTitle && existingDoc.title !== sbcTitle) {
        updateData.title = sbcTitle;
      }
      if (sbcShortDescription !== null && (existingDoc as any).shortDescription !== sbcShortDescription) {
        updateData.shortDescription = sbcShortDescription || null;
      }
      
      if (Object.keys(updateData).length > 0) {
        const updatedDoc = await prisma.document.update({
          where: { id: existingDoc.id },
          data: updateData as any
        });
        sbcTitleUpdates.push(updatedDoc);
      } else {
        sbcTitleUpdates.push(existingDoc);
      }
    }

    return NextResponse.json({
      message: "Documents updated successfully",
      documents: [spdDocument, ...sbcDocuments, ...sbcTitleUpdates],
    });
  } catch (error) {
    console.error("Error uploading documents:", error);
    return NextResponse.json(
      { error: "Failed to upload documents" },
      { status: 500 }
    );
  }
}