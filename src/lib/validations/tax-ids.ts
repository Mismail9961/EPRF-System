import { z } from "zod";

/**
 * Strict checks for Pakistani tax identifiers, used by every form where an
 * FBR-facing number is typed: company profile, customers and suppliers, and
 * the buyer typed on an invoice. One rule set, so a number that passes here
 * is one FBR's Digital Invoicing API will accept.
 *
 * - NTN: 7 digits, or as FBR's certificate writes it, "1234567-8", with the
 *   check digit after the dash. That form is kept for display and printing;
 *   FBR's Digital Invoicing API takes only the 7 digits (`fbrTaxId`).
 * - CNIC: 13 digits ("12345-1234567-1"), used as the NTN of an individual.
 * - STRN: 13 digits from the sales tax certificate, or the 7-digit NTN /
 *   13-digit CNIC where FBR issued that as the STRN.
 *
 * Spaces and dashes are allowed while typing; anything else (letters, dots,
 * slashes) is refused, so nothing is guessed. Stored values are digits only,
 * except an NTN with its check digit, stored as "1234567-8" (`storedTaxId`).
 */

const ALLOWED = /^[\d\s-]*$/;
/** An NTN with its check digit, spaces removed: "1234567-8". */
const NTN_WITH_CHECK = /^\d{7}-\d$/;
const compact = (value: string | null | undefined) => (value ?? "").replace(/\s/g, "");

/** The id as FBR's API takes it: a 7-digit NTN (check digit dropped) or 13-digit CNIC, digits only. */
export function fbrTaxId(value: string | null | undefined): string {
  const c = compact(value);
  return NTN_WITH_CHECK.test(c) ? c.slice(0, 7) : c.replace(/-/g, "");
}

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
      if (NTN_WITH_CHECK.test(compact(raw))) return null;
      return d.length === 7 ? null : "An NTN is 7 digits, or 7 digits, a dash and the check digit (1234567-8).";
    case "NTN_OR_CNIC":
      if (NTN_WITH_CHECK.test(compact(raw))) return null;
      if (d.length === 13 && d.startsWith("0")) return "A CNIC never starts with 0. Check the number.";
      return d.length === 7 || d.length === 13 ? null : "Use a 7-digit NTN (with or without the check digit, as 1234567-8), or a 13-digit CNIC for an individual.";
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

/** Stored form: digits only ("1234567-8" keeps its check digit), or null when blank. */
export function storedTaxId(value: string | null | undefined): string | null {
  const c = compact(value);
  if (NTN_WITH_CHECK.test(c)) return c;
  const d = taxIdDigits(value);
  return d === "" ? null : d;
}
