import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath, SESSION_COOKIES, signInRedirectPath } from "@/auth/paths";
import { MY_LIST_IMPORT_PATH } from "@/drafts/paths";
import { kidImportPage } from "@/drafts/queries";
import { MY_LIST_PATH } from "@/lists/paths";
import { memberPage } from "@/lists/queries";

const MEMBER_PAGE = /^\/members\/([^/]+)$/;
const KID_IMPORT_PAGE = /^\/members\/([^/]+)\/import$/;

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
  if (member) return memberPageResponse(request, member[1]);
  const kidImport = KID_IMPORT_PAGE.exec(pathname);
  if (kidImport) return kidImportPageResponse(request, kidImport[1]);
  return NextResponse.next();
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

/** The same for a kid's import screen (#59): a stale bookmark is a real 404 (kidImportPage). */
async function kidImportPageResponse(request: NextRequest, rawMemberId: string) {
  const { pathname, search } = request.nextUrl;
  const page = await kidImportPage(rawMemberId);
  switch (page.to) {
    case "sign-in":
      return NextResponse.redirect(new URL(signInRedirectPath(pathname, search), request.url));
    case "own":
      return NextResponse.redirect(new URL(MY_LIST_IMPORT_PATH, request.url));
    case "not-found":
      return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
    case "import":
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
