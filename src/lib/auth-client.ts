"use client";

import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  // Unset → same-origin "/api/auth", which is right on every deployment.
  baseURL: process.env.NEXT_PUBLIC_APP_URL || undefined,
  plugins: [organizationClient()],
});

export const {
  signIn,
  signUp,
  signOut,
  useSession,
  requestPasswordReset,
  resetPassword,
  sendVerificationEmail,
  organization,
  useListOrganizations,
  useActiveOrganization,
} = authClient;
