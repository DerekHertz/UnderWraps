import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath, SESSION_COOKIES, signInRedirectPath } from "@/auth/paths";
import { MY_LIST_IMPORT_PATH } from "@/drafts/paths";
import { kidListPage } from "@/items/editor";
import { MY_LIST_PATH } from "@/lists/paths";
import { memberPage } from "@/lists/queries";
import { collectSpans, serverTimingHeader, timingEnabled, type Span } from "@/perf/timing";

const MEMBER_PAGE = /^\/members\/([^/]+)$/;
/** A kid's editor and import screen: for the adult who manages the kid (kidListPage). */
const KID_PAGE = /^\/members\/([^/]+)\/(edit|import)$/;

/** No route answers here, so a rewrite to it renders the app's not-found page with a 404. */
const NOT_FOUND_PATH = "/_not-found";

/**
 * Optimistic guard: a visitor with no session cookie goes to /sign-in. It never touches the
 * database for that, so a stale cookie gets through here and is caught by getCurrentUser() on the
 * page. Member pages are also decided here, see memberPageResponse().
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (!hasSession && !isPublicPath(pathname)) {
    return NextResponse.redirect(new URL(signInRedirectPath(pathname, search), request.url));
  }
  const member = MEMBER_PAGE.exec(pathname);
  if (member) return withTimings(() => memberPageResponse(request, member[1]));
  const kid = KID_PAGE.exec(pathname);
  if (kid) {
    const ownPath = kid[2] === "edit" ? MY_LIST_PATH : MY_LIST_IMPORT_PATH;
    return withTimings(() => kidPageResponse(request, kid[1], ownPath));
  }
  return NextResponse.next();
}

/**
 * The response `decide` makes, with what it spent on the session and membership reads as a
 * Server-Timing header when timing is on (src/perf/timing.ts).
 */
async function withTimings(decide: () => Promise<NextResponse>): Promise<NextResponse> {
  if (!timingEnabled()) return decide();
  const spans: Span[] = [];
  const response = await collectSpans(spans, decide);
  response.headers.set("Server-Timing", serverTimingHeader(spans));
  return response;
}

/**
 * With Cache Components a page sends its prerendered shell, and with it a 200, before any check
 * inside the page runs. So a member page's 404 and its redirect to your own list are decided here,
 * before rendering starts. The page asks memberPage() again for itself.
 */
async function memberPageResponse(request: NextRequest, rawMemberId: string) {
  const { pathname, search } = request.nextUrl;
  const page = await memberPage(rawMemberId);
  switch (page.to) {
    case "sign-in":
      return NextResponse.redirect(new URL(signInRedirectPath(pathname, search), request.url));
    case "my-list":
      return NextResponse.redirect(new URL(MY_LIST_PATH, request.url));
    case "not-found":
      return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
    case "list":
      return NextResponse.next();
  }
}

/**
 * The same for a kid's editor and import screen (#56, #59): a stale bookmark, after the kid is
 * removed or you no longer manage them, is a real 404 (kidListPage). Your own id goes to `ownPath`.
 */
async function kidPageResponse(request: NextRequest, rawMemberId: string, ownPath: string) {
  const { pathname, search } = request.nextUrl;
  const page = await kidListPage(rawMemberId);
  switch (page.to) {
    case "sign-in":
      return NextResponse.redirect(new URL(signInRedirectPath(pathname, search), request.url));
    case "own":
      return NextResponse.redirect(new URL(ownPath, request.url));
    case "not-found":
      return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
    case "kid":
      return NextResponse.next();
  }
}

export const config = {
  matcher: [
    // Everything except build output, image optimization and files with an extension (public/).
    "/((?!_next/static|_next/image|.*\\.[A-Za-z0-9]+$).*)",
    // Member pages too when the id looks like a file name: the route still answers those.
    "/members/:memberId",
  ],
};
