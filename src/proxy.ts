import { auth } from "@/auth";
import { NextResponse } from "next/server";

// Authenticated-or-not only. Which role may see which area is decided by the
// requireStaff/requireCleaner guards in src/lib/authz.ts, called from each
// area's layout and again in its pages and actions.
//
// "/" is the public landing page for a signed-out visitor (see
// src/app/page.tsx) -- it redirects a signed-in one straight to their own
// area itself, so this just needs to let it through rather than bouncing to
// /login the way every other route does. /signup, /forgot-password and
// /reset-password/[token] are the same kind of exception, for the same
// reason: a signed-out visitor has to be able to reach them at all.
const PUBLIC_PATHS = new Set([
  "/",
  "/signup",
  "/forgot-password",
  // The public website: see src/app/(site)/.
  "/features",
  "/blog",
  "/faq",
  "/about",
  "/contact",
  "/privacy",
  "/terms",
  "/cookies",
]);

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname) || pathname.startsWith("/reset-password/") || pathname.startsWith("/invite/") || pathname.startsWith("/blog/");
}

export default auth((req) => {
  const isLoggedIn = !!req.auth;
  const isLoginPage = req.nextUrl.pathname === "/login";
  const isPublic = isPublicPath(req.nextUrl.pathname);

  if (!isLoggedIn && !isLoginPage && !isPublic) {
    const loginUrl = new URL("/login", req.nextUrl);
    loginUrl.searchParams.set("callbackUrl", req.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Already signed in: none of these pages (sign in itself, or any of the
  // "get back into an account" flows) make sense to look at -- bounced to
  // "/" itself, which sends a signed-in visitor on to their own area.
  if (isLoggedIn && (isLoginPage || req.nextUrl.pathname === "/signup" || req.nextUrl.pathname === "/forgot-password")) {
    return NextResponse.redirect(new URL("/", req.nextUrl));
  }
});

export const config = {
  // Skip the auth API, Next internals, and any static file (public/ assets
  // always have a file extension, app pages never do). The photo-serving
  // routes under /api match this pattern too, but enforce their own auth()
  // check -- see src/app/api/profile-photos/[...path]/route.ts.
  //
  // api/keynest is skipped too: KeyNest's own servers call it, with a secret in
  // the address instead of a login.
  //
  // api/health is skipped because the host calls it with no login.
  //
  // api/sync is also skipped -- it has no session to check (an external
  // cron caller, or the unattended in-process scheduler's own HTTP calls,
  // never carry a login cookie) and enforces its own bearer-token check
  // instead, same reasoning as api/auth needing to be reachable pre-login.
  matcher: ["/((?!api/auth|api/health|api/sync|api/keynest|_next/static|_next/image|.*\\..*).*)"],
};
