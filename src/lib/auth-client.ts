"use client";

import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  // No baseURL: same-origin "/api/auth" is right on every deployment, preview and port.
  fetchOptions: {
    // A lost connection becomes an ordinary error the forms already show, instead of an exception.
    customFetchImpl: async (input, init) => {
      try {
        return await fetch(input, init);
      } catch {
        return Response.json({ message: "Could not reach Ledgerly. Check your connection and try again." }, { status: 503 });
      }
    },
  },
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
