import "server-only";

import QRCode from "qrcode";

/**
 * The QR code printed on an FBR invoice encodes FBR's invoice number. PRAL's
 * spec asks for version 2 (25 × 25 modules), printed at 1 × 1 inch; a number
 * too long for version 2 gets the smallest version that holds it.
 */
export async function fbrQrDataUrl(invoiceNumber: string): Promise<string> {
  const options = { errorCorrectionLevel: "M" as const, margin: 1, scale: 8, type: "image/png" as const };
  try {
    return await QRCode.toDataURL(invoiceNumber, { ...options, version: 2 });
  } catch {
    return QRCode.toDataURL(invoiceNumber, options);
  }
}
