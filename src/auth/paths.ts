/**
 * Route rules for the sign-in guard. Pure, so the proxy (src/proxy.ts) and the tests share them.
 * The proxy's answer is only optimistic (a session cookie exists); getCurrentUser()
 * (src/auth/current.ts) is the authoritative check.
 */

export const SIGN_IN_PATH = "/sign-in";

/** Auth.js database-session cookie names: plain on http (local dev, e2e), __Secure- on https. */
export const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"] as const;

/**
 * Paths a signed-out visitor may open. /join/[token] shows its own sign-in first (#5), /dev is the
 * fake-data design gallery that 404s in production (src/app/dev/gate.ts), and /api/auth is Auth.js
 * itself. Static assets never reach the proxy (see its matcher).
 */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === SIGN_IN_PATH ||
    pathname.startsWith("/join/") ||
    pathname === "/dev" ||
    pathname.startsWith("/dev/") ||
    pathname.startsWith("/api/auth/")
  );
}

/**
 * Where to send someone after sign-in. Only same-site paths are allowed ("/x", never "//x" or
 * "https://..."), so a crafted link can't bounce a fresh session to another site.
 */
export function safeCallbackPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/";
  if (value.includes("\\")) return "/";
  return value;
}

/** The sign-in URL for a signed-out visit to `pathname + search`. */
export function signInRedirectPath(pathname: string, search: string): string {
  const target = pathname + search;
  if (target === "/") return SIGN_IN_PATH;
  return `${SIGN_IN_PATH}?${new URLSearchParams({ callbackUrl: target })}`;
}
