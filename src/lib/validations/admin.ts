import { z } from "zod";

/** Ledgerly Admin password sign-in (PLAN.md D45). */
export const adminSignInSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter the administrator's email address."),
  password: z.string().min(1, "Enter the password.").max(256),
});
export type AdminSignInInput = z.infer<typeof adminSignInSchema>;
