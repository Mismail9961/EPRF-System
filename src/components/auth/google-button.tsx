"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/next-path";

/** What Better Auth puts in ?error= when Google sign-in fails, in words a person can act on. */
const GOOGLE_ERRORS: Record<string, string> = {
  access_denied: "Google sign-in was cancelled.",
  account_not_linked: "That email already has a Ledgerly account whose address is not confirmed yet. Sign in with your password and confirm your email, then Google will work too.",
  email_not_found: "Google did not share an email address, so Ledgerly cannot sign you in with it.",
  state_mismatch: "The Google sign-in took too long or was opened in another tab. Please try again.",
};

export function GoogleButton() {
  const [loading, setLoading] = useState(false);

  // Coming back from a failed Google sign-in: say why, once, then tidy the address bar.
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("error");
    if (!code) return;
    toast.error(GOOGLE_ERRORS[code.toLowerCase()] ?? "Could not sign in with Google. Please try again, or use your email and password.");
    url.searchParams.delete("error");
    url.searchParams.delete("error_description");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);

  async function handleClick() {
    setLoading(true);
    const next = new URLSearchParams(window.location.search).get("next");
    const { error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: safeNext(next),
      // A first Google sign-in has no company yet: straight to naming it.
      newUserCallbackURL: next ? safeNext(next) : "/onboarding",
      errorCallbackURL: window.location.pathname,
    });
    if (error) {
      setLoading(false);
      toast.error(error.message ?? "Could not sign in with Google.");
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="w-full"
      onClick={handleClick}
      disabled={loading}
    >
      <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.81Z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.96-1.08 7.94-2.92l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.72-4.96H1.26v3.1A12 12 0 0 0 12 24Z"
        />
        <path
          fill="#FBBC05"
          d="M5.28 14.27a7.18 7.18 0 0 1 0-4.54v-3.1H1.26a12 12 0 0 0 0 10.74l4.02-3.1Z"
        />
        <path
          fill="#EA4335"
          d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.26 6.63l4.02 3.1C6.22 6.88 8.87 4.77 12 4.77Z"
        />
      </svg>
      {loading ? "Redirecting…" : "Continue with Google"}
    </Button>
  );
}
