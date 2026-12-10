/**
 * Route rules for the sign-in guard. Pure, so the proxy (src/proxy.ts) and the tests share them.
 * The proxy's answer is only optimistic (a session cookie exists); getCurrentUser()
 * (src/auth/current.ts) is the authoritative check.
 */

export const SIGN_IN_PATH = "/sign-in";

/** Auth.js database-session cookie names: plain on http (local dev, e2e), __Secure- on https. */
export const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"] as const;

/**
 * Paths a signed-out visitor may open. /join/[token] shows its own sign-in first, /dev is the
 * fake-data design gallery that 404s in production (src/app/dev/gate.ts), and /api/auth is Auth.js
 * itself. /api/health answers in fixed words only (src/app/api/health/route.ts), exact path only.
 * /demo is the sample-family demo, static with no session or database (src/app/demo/page.tsx).
 * Static assets never reach the proxy (see its matcher).
 */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === SIGN_IN_PATH ||
    pathname === "/api/health" ||
    pathname === "/demo" ||
    pathname.startsWith("/join/") ||
    pathname === "/dev" ||
    pathname.startsWith("/dev/") ||
    pathname.startsWith("/api/auth/")
  );
}

// Stands in for the app's own origin when resolving a callback: only the path part is ever used.
const CALLBACK_BASE = new URL("http://app.invalid");

/** C0 controls, DEL and backslashes: browsers drop or rewrite these while parsing a URL. */
const UNSAFE_URL_CHARS = /[\u0000-\u001f\u007f\\]/;

/** Exactly one leading slash. "//host" names a host, and it can name CALLBACK_BASE's own. */
const ONE_LEADING_SLASH = /^\/(?!\/)/;

/**
 * The public demo (/demo, any case, any trailing slashes, percent-encoded or not). It records no
 * viewer key, so it is never where a sign-in lands: that goes home instead.
 */
const DEMO_LANDING = /^\/demo\/*$/i;

function decodedPath(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

/**
 * Where to send someone after sign-in: "/" or a same-site path starting with exactly one "/", so a
 * crafted link can't bounce a fresh session to another site. The value is parsed the way a browser
 * would and the result is what callers redirect to, never the raw input. /demo goes to "/".
 */
export function safeCallbackPath(value: unknown): string {
  if (typeof value !== "string" || !ONE_LEADING_SLASH.test(value) || UNSAFE_URL_CHARS.test(value)) {
    return "/";
  }
  let url: URL;
  try {
    url = new URL(value, CALLBACK_BASE);
  } catch {
    return "/";
  }
  const path = url.pathname + url.search + url.hash;
  // Dot segments can collapse to a leading "//" ("/.//evil"), which a browser reads as a host.
  if (url.origin !== CALLBACK_BASE.origin || path.startsWith("//")) return "/";
  if (DEMO_LANDING.test(decodedPath(url.pathname))) return "/";
  return path;
}

/** The sign-in URL for a signed-out visit to `pathname + search`. */
export function signInRedirectPath(pathname: string, search: string): string {
  const target = pathname + search;
  if (target === "/") return SIGN_IN_PATH;
  return `${SIGN_IN_PATH}?${new URLSearchParams({ callbackUrl: target })}`;
}
