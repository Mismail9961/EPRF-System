import { type NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

import { safeNext } from "@/lib/next-path";

/** Pages for people who are not signed in. They are static, so this is where a signed-in visitor is sent on. */
const PUBLIC = new Set(["/", "/login", "/signup"]);

/**
 * Gate on the presence of a session cookie only — the Edge runtime cannot
 * reach the database. Real authorisation happens in `requireTenantPage()` and
 * `requirePermission()` on every page and server action.
 */
export function middleware(request: NextRequest) {
  const sessionCookie = getSessionCookie(request);

  if (PUBLIC.has(request.nextUrl.pathname)) {
    if (!sessionCookie) return NextResponse.next();
    // The server found the cookie no longer opens a session. Drop it, or the
    // visitor would bounce between here and /home.
    if (request.nextUrl.searchParams.has("expired")) {
      const response = NextResponse.next();
      for (const { name } of request.cookies.getAll()) {
        if (/^(__Secure-)?better-auth\./.test(name)) response.cookies.set(name, "", { path: "/", maxAge: 0, secure: name.startsWith("__Secure-") });
      }
      return response;
    }
    return NextResponse.redirect(new URL(safeNext(request.nextUrl.searchParams.get("next")), request.url));
  }

  // Ledgerly Admin has its own sign-in page, open to anyone; the page itself decides (D45).
  const adminArea = request.nextUrl.pathname === "/admin" || request.nextUrl.pathname.startsWith("/admin/");
  if (request.nextUrl.pathname === "/admin/login") return NextResponse.next();
  // The password sign-in has no account session, only its own signed cookie, checked on the server.
  if (adminArea && request.cookies.has("ledgerly_admin")) return NextResponse.next();

  if (!sessionCookie) {
    const loginUrl = new URL(adminArea ? "/admin/login" : "/login", request.url);
    const target = request.nextUrl.pathname + request.nextUrl.search;
    if (target && target !== "/") loginUrl.searchParams.set("next", target);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/signup",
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
    "/reports/:path*",
    "/analytics/:path*",
    "/settings/:path*",
    "/profile/:path*",
    "/onboarding/:path*",
    "/admin/:path*",
  ],
};
