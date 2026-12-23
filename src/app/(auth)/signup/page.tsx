import type { Metadata } from "next";

import { SignUpForm } from "@/components/auth/signup-form";

export const metadata: Metadata = { title: "Create your company" };

/** Static. A signed-in visitor is sent to /home by the middleware. */
export default function SignUpPage() {
  return (
    <SignUpForm
      googleEnabled={Boolean(
        process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
      )}
    />
  );
}
