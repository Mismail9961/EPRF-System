import { type NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Gate on the presence of a session cookie only — the Edge runtime cannot
 * reach the database. Real authorisation happens in `requireTenantPage()` and
 * `requirePermission()` on every page and server action.
 */
export function middleware(request: NextRequest) {
  const sessionCookie = getSessionCookie(request);

  if (!sessionCookie) {
    const loginUrl = new URL("/login", request.url);
    const target = request.nextUrl.pathname + request.nextUrl.search;
    if (target && target !== "/") loginUrl.searchParams.set("next", target);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/home/:path*",
    "/dashboard/:path*",
    "/customers/:path*",
    "/suppliers/:path*",
    "/sales/:path*",
    "/purchase/:path*",
    "/bank/:path*",
    "/expenses/:path*",
    "/inventory/:path*",
    "/items/:path*",
    "/accounts/:path*",
    "/journals/:path*",
    "/tax-center/:path*",
    "/employees/:path*",
    "/jobs/:path*",
    "/reports/:path*",
    "/analytics/:path*",
    "/settings/:path*",
    "/onboarding/:path*",
  ],
};
