import { z } from "zod";

/** Ledgerly Admin password sign-in (PLAN.md D45). */
export const adminSignInSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter the administrator's email address."),
  password: z.string().min(1, "Enter the password.").max(256),
});
export type AdminSignInInput = z.infer<typeof adminSignInSchema>;

/**
 * Deleting a company from Ledgerly Admin (PLAN.md D48). The administrator
 * types the company's name exactly, so a slip of the mouse deletes nothing.
 */
export const deleteCompanySchema = z.object({
  id: z.string().trim().min(1, "Missing company."),
  confirmName: z.string().trim().min(1, "Type the company's name to confirm."),
  /** Also delete the people who would be left with no company and so no access. */
  deleteOrphanedUsers: z.boolean(),
});
export type DeleteCompanyInput = z.infer<typeof deleteCompanySchema>;

/** Deleting a login that belongs to no company. The email is typed to confirm. */
export const deleteUserSchema = z.object({
  id: z.string().trim().min(1, "Missing user."),
  confirmEmail: z.string().trim().toLowerCase().min(1, "Type the user's email to confirm."),
});
export type DeleteUserInput = z.infer<typeof deleteUserSchema>;
