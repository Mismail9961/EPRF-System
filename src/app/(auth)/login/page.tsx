import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { headers } from "next/headers";

import { LoginForm } from "@/components/auth/login-form";
import { auth } from "@/server/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  const { next } = await searchParams;

  if (session?.user) redirect(next && next.startsWith("/") ? next : "/home");

  return (
    <LoginForm
      next={next && next.startsWith("/") ? next : "/home"}
      googleEnabled={Boolean(
        process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
      )}
    />
  );
}
