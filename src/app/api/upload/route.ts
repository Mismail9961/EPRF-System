import { type NextRequest, NextResponse } from "next/server";
import { put } from "@vercel/blob";

import { isAppError } from "@/lib/errors";
import { MAX_UPLOAD_BYTES, TOO_LARGE } from "@/lib/upload-limits";
import { requireTenant } from "@/server/tenant";

export const dynamic = "force-dynamic";

const KINDS = ["logo", "attachment", "receipt", "item-image"] as const;
const ALLOWED: Record<(typeof KINDS)[number], RegExp> = {
  logo: /^image\/(png|jpeg|webp|svg\+xml)$/,
  "item-image": /^image\/(png|jpeg|webp)$/,
  receipt: /^(image\/(png|jpeg|webp)|application\/pdf)$/,
  attachment: /^(image\/(png|jpeg|webp)|application\/pdf|text\/csv|application\/vnd\.openxmlformats-officedocument\.(spreadsheetml\.sheet|wordprocessingml\.document))$/,
};

/** Upload one file to Vercel Blob under the company's own prefix. */
export async function POST(request: NextRequest) {
  try {
    const ctx = await requireTenant();

    // A connected Vercel Blob store sets one of these: a token, or an id used with Vercel's own sign-in.
    if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) {
      console.error("[upload] No file storage: connect a public Vercel Blob store, or set BLOB_READ_WRITE_TOKEN.");
      return NextResponse.json({ error: "File uploads are not available yet. You can save without a file and add it later." }, { status: 503 });
    }

    const form = await request.formData();
    const file = form.get("file");
    const kind = String(form.get("kind") ?? "") as (typeof KINDS)[number];

    if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 });
    if (!KINDS.includes(kind)) return NextResponse.json({ error: "Unknown upload type." }, { status: 400 });
    if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: TOO_LARGE }, { status: 413 });
    if (!ALLOWED[kind].test(file.type)) {
      return NextResponse.json({ error: "That file type is not allowed here." }, { status: 415 });
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-80);
    const blob = await put(`${ctx.organizationId}/${kind}/${Date.now()}-${safeName}`, file, {
      access: "public",
      contentType: file.type,
      addRandomSuffix: true,
    });

    return NextResponse.json({ url: blob.url, fileName: file.name, mimeType: file.type, size: file.size });
  } catch (error) {
    if (isAppError(error)) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[upload]", error);
    return NextResponse.json({ error: "Upload failed. Please try again." }, { status: 500 });
  }
}
