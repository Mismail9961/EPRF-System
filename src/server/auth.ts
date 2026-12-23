import "server-only";

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins";

import { db } from "@/lib/db";
import { sendEmail } from "@/server/services/email";
import { provisionOrganization } from "@/server/services/provision";

// Canonical public URL. On Vercel, fall back to the project's production
// domain (a system env var) so a deploy works without NEXT_PUBLIC_APP_URL.
const appUrl =
  process.env.NEXT_PUBLIC_APP_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000");

export const auth = betterAuth({
  appName: "Ledgerly",
  baseURL: process.env.BETTER_AUTH_URL ?? appUrl,
  secret: process.env.BETTER_AUTH_SECRET,

  database: prismaAdapter(db, { provider: "postgresql" }),

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: "Reset your Ledgerly password",
        heading: "Reset your password",
        body: "We received a request to reset your Ledgerly password. This link expires in one hour. If you did not ask for it, you can safely ignore this email.",
        actionLabel: "Choose a new password",
        actionUrl: url,
      });
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60 * 24,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: "Confirm your email address",
        heading: `Welcome to Ledgerly, ${user.name.split(" ")[0] ?? "there"}`,
        body: "Confirm your email address to finish setting up your company.",
        actionLabel: "Confirm email address",
        actionUrl: url,
      });
    },
  },

  socialProviders:
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          },
        }
      : undefined,

  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 60 * 5 },
  },

  rateLimit: {
    enabled: true,
    window: 60,
    max: 30,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 300, max: 5 },
      "/request-password-reset": { window: 300, max: 3 },
      "/change-password": { window: 300, max: 5 },
      "/reset-password": { window: 300, max: 5 },
      "/send-verification-email": { window: 300, max: 3 },
    },
  },

  advanced: {
    useSecureCookies: process.env.NODE_ENV === "production",
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
    },
  },

  plugins: [
    organization({
      allowUserToCreateOrganization: true,
      organizationLimit: 10,
      creatorRole: "owner",
      membershipLimit: 100,
      invitationExpiresIn: 60 * 60 * 48,
      organizationHooks: {
        afterCreateOrganization: async ({ organization: org }) => {
          // Seeds the Chart of Accounts, tax rates, units, number series,
          // fiscal year and payroll defaults for the new tenant.
          await provisionOrganization(org.id);
        },
      },
      sendInvitationEmail: async ({ email, inviter, organization: org, id }) => {
        await sendEmail({
          to: email,
          subject: `${inviter.user.name} invited you to ${org.name} on Ledgerly`,
          heading: `You have been invited to ${org.name}`,
          body: `${inviter.user.name} has invited you to join ${org.name} on Ledgerly. This invitation expires in 48 hours.`,
          actionLabel: "Accept invitation",
          actionUrl: `${appUrl}/accept-invitation/${id}`,
        });
      },
    }),
    // Must stay last: it lets server actions set auth cookies.
    nextCookies(),
  ],
});

export type Auth = typeof auth;
