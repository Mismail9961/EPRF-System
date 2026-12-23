"use client";

import { useRef, useState } from "react";
import { Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { shrinkImage } from "@/lib/shrink-image";
import { MAX_UPLOAD_BYTES, TOO_LARGE } from "@/lib/upload-limits";

export interface UploadedFile {
  url: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export async function uploadFile(file: File, kind: "logo" | "attachment" | "receipt" | "item-image"): Promise<UploadedFile> {
  const small = await shrinkImage(file, kind === "logo" || kind === "item-image");
  if (small.size > MAX_UPLOAD_BYTES) throw new Error(TOO_LARGE);
  const body = new FormData();
  body.set("file", small);
  body.set("kind", kind);
  const res = await fetch("/api/upload", { method: "POST", body }).catch(() => Response.json({ error: "Could not reach Ledgerly. Check your connection and try again." }, { status: 503 }));
  // The host answers in plain text when it refuses a request before the app sees it.
  const json = (await res.json().catch(() => null)) as (UploadedFile & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? (res.status === 413 ? TOO_LARGE : "Upload failed. Please try again."));
  return json;
}

/** Image picker that uploads immediately and hands back the stored URL. */
export function ImageUpload({
  value,
  onChange,
  kind,
  label,
}: {
  value: string;
  onChange: (url: string) => void;
  kind: "logo" | "item-image";
  label: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const uploaded = await uploadFile(file, kind);
      onChange(uploaded.url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex items-center gap-4">
      <div className="bg-muted flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- user-uploaded blob URL
          <img src={value} alt={label} className="size-full object-contain" />
        ) : (
          <Upload className="text-muted-foreground size-5" aria-hidden="true" />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          type="file"
          accept={kind === "logo" ? "image/png,image/jpeg,image/webp,image/svg+xml" : "image/png,image/jpeg,image/webp"}
          className="sr-only"
          aria-label={label}
          onChange={(e) => onFile(e.target.files?.[0])}
        />
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />}
          {value ? "Replace" : "Upload"}
        </Button>
        {value ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>
            <X className="size-4" aria-hidden="true" />
            Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}
