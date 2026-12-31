"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Loader2 } from "lucide-react";

import { FormError } from "@/components/auth/form-error";
import { PasswordField } from "@/components/auth/password-field";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { safeNext } from "@/lib/next-path";
import { type AdminSignInInput, adminSignInSchema } from "@/lib/validations/admin";
import { adminSignIn } from "@/server/actions/admin";

/** Ledgerly Admin sign-in with the deployment's administrator password: no account needed (PLAN.md D45). */
export function AdminPasswordForm() {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<AdminSignInInput>({ resolver: zodResolver(adminSignInSchema), defaultValues: { email: "", password: "" } });

  async function onSubmit(values: AdminSignInInput) {
    setFormError(null);
    const result = await adminSignIn(values);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    const next = new URLSearchParams(window.location.search).get("next");
    router.push(next?.startsWith("/admin") ? safeNext(next) : "/admin");
    router.refresh();
  }

  const submitting = form.formState.isSubmitting;
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">Ledgerly Admin</h1>
        <p className="text-muted-foreground text-sm">Sign in with the administrator email and password.</p>
      </div>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <FormError message={formError} />
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Email address</FormLabel>
                <FormControl><Input {...field} type="email" autoComplete="username" autoFocus /></FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Password</FormLabel>
                <FormControl><PasswordField {...field} autoComplete="current-password" placeholder="••••••••" /></FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? <><Loader2 className="size-4 animate-spin" aria-hidden="true" />Signing in…</> : "Sign in"}
          </Button>
        </form>
      </Form>
    </div>
  );
}
