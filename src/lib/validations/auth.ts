import { z } from "zod";

import { COUNTRY_CODES, CURRENCY_CODES } from "@/lib/countries";

export const emailSchema = z
  .string()
  .trim()
  .min(1, "Email address is required.")
  .email("Enter a valid email address.")
  .toLowerCase();

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(128, "That password is too long.")
  .refine((v) => /[a-z]/.test(v), "Include a lowercase letter.")
  .refine((v) => /[A-Z]/.test(v), "Include an uppercase letter.")
  .refine((v) => /[0-9]/.test(v), "Include a number.");

export const signUpSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter your full name.")
    .max(80, "That name is too long."),
  email: emailSchema,
  password: passwordSchema,
  companyName: z
    .string()
    .trim()
    .min(2, "Enter your company name.")
    .max(120, "That company name is too long."),
  country: z.enum(COUNTRY_CODES as [string, ...string[]], {
    message: "Choose your country.",
  }),
  baseCurrency: z.enum(CURRENCY_CODES as [string, ...string[]], {
    message: "Choose a base currency.",
  }),
});
export type SignUpInput = z.infer<typeof signUpSchema>;

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
  rememberMe: z.boolean(),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1, "This reset link is incomplete."),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "The two passwords do not match.",
    path: ["confirmPassword"],
  });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const profileSchema = signUpSchema.pick({ name: true });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "The two passwords do not match.",
    path: ["confirmPassword"],
  });

export const createOrganizationSchema = z.object({
  companyName: z.string().trim().min(2, "Enter your company name.").max(120),
  country: z.enum(COUNTRY_CODES as [string, ...string[]]),
  baseCurrency: z.enum(CURRENCY_CODES as [string, ...string[]]),
});
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

/** 0-4 strength score plus the advice shown under the meter. */
export function passwordStrength(password: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  hints: string[];
} {
  const hints: string[] = [];
  let score = 0;

  if (password.length >= 8) score += 1;
  else hints.push("at least 8 characters");

  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  else hints.push("upper and lowercase letters");

  if (/[0-9]/.test(password)) score += 1;
  else hints.push("a number");

  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  else hints.push("a symbol");

  if (password.length >= 14 && score === 4) score = 4;
  if (password.length < 8) score = Math.min(score, 1) as 0 | 1;

  const labels = ["Too short", "Weak", "Fair", "Good", "Strong"] as const;
  return {
    score: score as 0 | 1 | 2 | 3 | 4,
    label: labels[score] ?? "Weak",
    hints,
  };
}
