import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath, SESSION_COOKIES, signInRedirectPath } from "@/auth/paths";

/**
 * Optimistic guard: a visitor with no session cookie goes to /sign-in. It never touches the
 * database, so a stale cookie gets through here and is caught by getCurrentUser() on the page.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (hasSession || isPublicPath(pathname)) return NextResponse.next();
  return NextResponse.redirect(new URL(signInRedirectPath(pathname, search), request.url));
}

export const config = {
  // Everything except build output, image optimization and files with an extension (public/).
  matcher: ["/((?!_next/static|_next/image|.*\\.[A-Za-z0-9]+$).*)"],
};
