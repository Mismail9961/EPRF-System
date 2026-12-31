import { z } from "zod";

/**
 * Strict checks for Pakistani tax identifiers, used by every form where an
 * FBR-facing number is typed: company profile, customers and suppliers, and
 * the buyer typed on an invoice. One rule set, so a number that passes here
 * is one FBR's Digital Invoicing API will accept.
 *
 * - NTN: 7 digits. The old "1234567-8" form carries a check digit FBR does
 *   not want; it is rejected with a message saying so, not silently trimmed.
 * - CNIC: 13 digits ("12345-1234567-1"), used as the NTN of an individual.
 * - STRN: 13 digits from the sales tax certificate, or the 7-digit NTN /
 *   13-digit CNIC where FBR issued that as the STRN.
 *
 * Spaces and dashes are allowed while typing; anything else (letters, dots,
 * slashes) is refused, so nothing is guessed. Stored values are digits only
 * (`taxIdDigits`).
 */

const ALLOWED = /^[\d\s-]*$/;

/** Digits only: the form every tax id is stored and sent in. */
export function taxIdDigits(value: string | null | undefined): string {
  return (value ?? "").replace(/[\s-]/g, "");
}

/** Sample and filler values people type to get past a required field. */
export function isPlaceholderTaxId(digits: string): boolean {
  return /^(\d)\1+$/.test(digits) || digits === "1234567" || digits === "1234567890123";
}

export type TaxIdKind = "NTN" | "NTN_OR_CNIC" | "STRN";

/** Why a typed value is not a valid id of this kind, or null when it is (or is blank). */
export function taxIdProblem(kind: TaxIdKind, value: string): string | null {
  const raw = value.trim();
  if (raw === "") return null;
  if (!ALLOWED.test(raw)) return "Use digits only; spaces and dashes are fine.";
  const d = taxIdDigits(raw);
  if (isPlaceholderTaxId(d)) return "That looks like a sample number. Enter the real one from FBR.";
  switch (kind) {
    case "NTN":
      if (d.length === 8 && /^\d{7}-\d$/.test(raw.replace(/\s/g, ""))) return "Enter the 7-digit NTN without the check digit after the dash.";
      return d.length === 7 ? null : "An NTN is 7 digits.";
    case "NTN_OR_CNIC":
      if (d.length === 8 && /^\d{7}-\d$/.test(raw.replace(/\s/g, ""))) return "Enter the 7-digit NTN without the check digit after the dash.";
      if (d.length === 13 && d.startsWith("0")) return "A CNIC never starts with 0. Check the number.";
      return d.length === 7 || d.length === 13 ? null : "Use a 7-digit NTN, or a 13-digit CNIC for an individual.";
    case "STRN":
      return d.length === 13 || d.length === 7 ? null : "An STRN is 13 digits (or your 7-digit NTN where FBR issued that as the STRN).";
  }
}

const taxIdField = (kind: TaxIdKind) =>
  z
    .string()
    .trim()
    .max(40, "That is longer than any FBR number.")
    .superRefine((v, ctx) => {
      const problem = taxIdProblem(kind, v);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    });

export const ntnField = () => taxIdField("NTN");
export const ntnOrCnicField = () => taxIdField("NTN_OR_CNIC");
export const strnField = () => taxIdField("STRN");

/** Stored form: digits only, or null when blank. */
export function storedTaxId(value: string | null | undefined): string | null {
  const d = taxIdDigits(value);
  return d === "" ? null : d;
}
