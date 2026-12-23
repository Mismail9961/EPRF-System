import { MAX_UPLOAD_BYTES, SHRINK_ABOVE_BYTES } from "@/lib/upload-limits";

/** Longest side in pixels, tried in order until the picture is small enough to send. */
const SIDES = [2000, 1400, 1000, 600];

const rename = (name: string, extension: string) => `${name.replace(/\.[^.]*$/, "") || "image"}.${extension}`;

/**
 * A copy of a large photo that is small enough to upload. Anything else (a PDF, an
 * SVG, a small picture, or one the browser cannot read) comes back unchanged.
 */
export async function shrinkImage(file: File, keepTransparency: boolean): Promise<File> {
  if (file.size <= SHRINK_ABOVE_BYTES || !/^image\/(png|jpeg|webp)$/.test(file.type)) return file;
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return file;

  // PNG keeps see-through areas; JPEG is far smaller for photos.
  const png = keepTransparency && file.type !== "image/jpeg";
  const type = png ? "image/png" : "image/jpeg";
  try {
    for (const side of SIDES) {
      const scale = Math.min(1, side / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return file;
      if (!png) {
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
      if (blob && blob.size <= MAX_UPLOAD_BYTES) {
        return blob.size < file.size ? new File([blob], rename(file.name, png ? "png" : "jpg"), { type }) : file;
      }
    }
    return file;
  } finally {
    image.close();
  }
}
