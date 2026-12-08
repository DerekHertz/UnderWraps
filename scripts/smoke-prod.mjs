// Usage: pnpm smoke:prod <url>
// Read-only checks that a deployed build is the production one: its database is up and migrated
// for this build, sign-in works, offers Google only, and the dev gallery and test-only routes are
// not served. Sends GET requests only.
//
// A deployment URL behind Vercel Authentication needs VERCEL_AUTOMATION_BYPASS_SECRET (Protection
// Bypass for Automation) in the environment: it goes on every request as a header. A site can
// reflect that header back in anything it sends, so this prints no response text at all: only the
// check's name, the status code, and fixed words chosen in code. Every line also passes through
// redact() as a second layer.
import { pathToFileURL } from "node:url";

/** How long one request may take, headers and body together. */
export const REQUEST_TIMEOUT_MS = 15_000;

/** The most of a body a check reads. The /sign-in page is the largest, well under this. */
const BODY_LIMIT = 1024 * 1024;

/** A bypass secret shorter than this is a mistake, and redact() would blank ordinary text. */
const SECRET_MIN = 16;

/**
 * A product photo the /dev gallery really shows (src/app/dev/ui/fixtures.ts), served by
 * src/app/dev/img/[name]/route.ts. That handler checks the gallery's gate on its own, apart from the
 * /dev pages' shared layout, so it gets its own check, with a file that exists.
 */
export const DEV_IMAGE = "/dev/img/dutch-oven.jpg";

/** The words /api/health answers with (src/db/health.ts), so a reply prints as one of these. */
const DB_STATES = ["up", "down"];
const SCHEMA_STATES = ["match", "behind", "ahead", "missing", "unknown"];

/** The entry of `words` equal to `value`, as written here, else undefined: never `value` itself. */
function known(words, value) {
  return words.find((word) => word === value);
}

/** Null when `res` is a 404 or a redirect to this site's /sign-in, else what it is. */
function notServed(res, { url, origin }) {
  if (res.status === 404) return null;
  if (res.status < 300 || res.status >= 400) {
    return `status ${res.status}, expected 404 or a redirect to this site's /sign-in`;
  }
  // Resolved as a browser does: against the URL requested, so `Location: sign-in` from
  // /test/seed-list means /test/sign-in.
  const target = URL.parse(res.headers.get("location") ?? "", url);
  if (target?.origin === origin && target.pathname === "/sign-in") return null;
  return `status ${res.status} redirected somewhere unexpected, expected 404 or a redirect to this site's /sign-in`;
}

/**
 * Each check is a GET and a verdict on its response: null when it passes, else what went wrong,
 * in fixed words. `body()` reads the body within the size cap and the request's deadline.
 */
const CHECKS = [
  {
    name: "/api/health returns 200 with the database up and its schema matching this build",
    path: "/api/health",
    verdict: async (res, { body }) => {
      const json = parseJson(await body());
      const db = known(DB_STATES, json?.db) ?? "(other)";
      const schema = known(SCHEMA_STATES, json?.schema) ?? "(other)";
      if (res.status === 200 && json?.ok === true && db === "up" && schema === "match") return null;
      return `status ${res.status}, db ${db}, schema ${schema}; expected 200, db up, schema match`;
    },
  },
  {
    name: "/sign-in returns 200 and offers Google sign-in, not the test form",
    path: "/sign-in",
    verdict: async (res, { body }) => {
      if (res.status !== 200) return `status ${res.status}, expected 200`;
      const html = await body();
      if (!html.includes("Continue with Google")) return "no Google sign-in button";
      if (html.includes('aria-label="Test sign-in"')) return "the test sign-in form is on the page";
      return null;
    },
  },
  {
    name: "/api/auth/providers lists Google only",
    path: "/api/auth/providers",
    verdict: async (res, { body }) => {
      if (res.status !== 200) return `status ${res.status}, expected 200`;
      const json = parseJson(await body());
      if (!json || typeof json !== "object") return "the answer is not a JSON object";
      const ids = Object.keys(json);
      return ids.length === 1 && ids[0] === "google" ? null : "providers are not exactly [google]";
    },
  },
  {
    name: "/dev/ui returns 404",
    path: "/dev/ui",
    verdict: async (res) => (res.status === 404 ? null : `status ${res.status}, expected 404`),
  },
  {
    name: `${DEV_IMAGE} (a gallery photo that exists) returns 404`,
    path: DEV_IMAGE,
    verdict: async (res) => (res.status === 404 ? null : `status ${res.status}, expected 404`),
  },
  // /test/* is not a public path, so a signed-out visitor is sent to /sign-in before the route's
  // own 404 (src/proxy.ts). Either answer proves only that a signed-out visitor never reaches a
  // test-only route; the first two checks are what prove test sign-in is off.
  ...["/test/seed-list", "/test/seed-family"].map((path) => ({
    name: `${path} is not served signed out (404, or a redirect to this site's /sign-in)`,
    path,
    verdict: async (res, context) => notServed(res, context),
  })),
];

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * True when Vercel's Deployment Protection, not the app, turned the request away, told from headers
 * only: a redirect to https://vercel.com/sso-api on the default port (Vercel Authentication sending
 * a visitor to sign in), or a 401 or 403 that sets the cookie named exactly _vercel_sso_nonce
 * (Vercel's protection page, seen on this project's previews, 2026-12-08). The app sets no such
 * cookie, so its own 401 or 403 is judged by the check as usual, whatever its body says.
 */
function isVercelProtection(res, url) {
  if (res.status >= 300 && res.status < 400) {
    const location = URL.parse(res.headers.get("location") ?? "", url);
    return (
      location?.protocol === "https:" &&
      location.hostname === "vercel.com" &&
      location.port === "" &&
      location.pathname.startsWith("/sso-api")
    );
  }
  if (res.status !== 401 && res.status !== 403) return false;
  return res.headers.getSetCookie().some((cookie) => cookieName(cookie) === "_vercel_sso_nonce");
}

/** A Set-Cookie line's cookie name: the text before its first `=`, trimmed. No `=`, no name. */
function cookieName(cookie) {
  const eq = cookie.indexOf("=");
  return eq < 0 ? undefined : cookie.slice(0, eq).trim();
}

class BodyTooLarge extends Error {}

/**
 * `res`'s body as text, read until BODY_LIMIT bytes at most. The request's abort signal ends a body
 * that is still streaming at the deadline, so a site that holds it open can't hang the run.
 */
async function readBody(res) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > BODY_LIMIT) throw new BodyTooLarge();
      chunks.push(value);
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Error names fetch rejects with that a failure line names. */
const ERROR_NAMES = ["TimeoutError", "AbortError", "TypeError"];

/**
 * Error codes Node's fetch (undici) and its socket and TLS layers put on a failed request, as
 * `error.cause.code`, that a failure line names.
 */
const ERROR_CODES = [
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "ERR_INVALID_HTTP_TOKEN",
  "ERR_INVALID_CHAR",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_OVERFLOW",
];

/**
 * A failed request in fixed words. The error's name and code print only as the matching entry of
 * ERROR_NAMES or ERROR_CODES, else as "other": nothing taken from the error object is printed.
 */
function requestFailure(error, timeoutMs) {
  if (error instanceof BodyTooLarge) return "response body over the size limit";
  if (error?.name === "TimeoutError") return `request timed out after ${timeoutMs} ms`;
  const name = known(ERROR_NAMES, error?.name);
  const code =
    [error?.cause?.code, error?.code].map((c) => known(ERROR_CODES, c)).find((c) => c) ?? "other";
  return `request failed (${name ?? "other"}, ${code})`;
}

/** Shortest run of the secret's characters that redact() removes on its own (or all of it). */
const PARTIAL_MIN = 8;

/**
 * `text` with `secret` removed: as sent, URL-encoded (either hex case, `+` for spaces, twice
 * over), and any run of at least PARTIAL_MIN characters of one of those forms, so a truncated
 * echo is caught too. Everything the smoke checks print goes through here, as a second layer: they
 * print no response text in the first place.
 */
export function redact(text, secret) {
  const out = String(text);
  if (!secret) return out;
  const encoded = encodeURIComponent(secret);
  const forms = new Set([
    secret,
    encoded,
    encoded.replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase()),
    new URLSearchParams({ s: secret }).toString().slice(2),
    encodeURIComponent(encoded),
  ]);
  const min = Math.min(PARTIAL_MIN, secret.length);
  let result = "";
  for (let i = 0; i < out.length;) {
    let longest = 0;
    for (const form of forms) {
      let end = i + min;
      if (end > out.length || !form.includes(out.slice(i, end))) continue;
      while (end < out.length && form.includes(out.slice(i, end + 1))) end++;
      longest = Math.max(longest, end - i);
    }
    if (longest) {
      result += "[secret]";
      i += longest;
    } else {
      result += out[i++];
    }
  }
  return result;
}

/**
 * Runs every check against `baseUrl` and prints one line each. Resolves to true when all pass.
 * `bypassSecret` is sent as x-vercel-protection-bypass on every request and never printed. Each
 * request, body included, gets `timeoutMs`.
 */
export async function smoke(
  baseUrl,
  bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
  { timeoutMs = REQUEST_TIMEOUT_MS } = {},
) {
  const say = (line) => console.log(redact(line, bypassSecret));
  if (bypassSecret && bypassSecret.length < SECRET_MIN) {
    console.error(
      `VERCEL_AUTOMATION_BYPASS_SECRET is shorter than ${SECRET_MIN} characters; no requests sent.`,
    );
    return false;
  }
  const origin = new URL(baseUrl).origin;
  const headers = bypassSecret ? { "x-vercel-protection-bypass": bypassSecret } : {};
  const protectionProblem = `turned away by Vercel's deployment protection: VERCEL_AUTOMATION_BYPASS_SECRET is ${bypassSecret ? "wrong" : "not set"}`;
  say(`Smoke checks against ${origin}`);
  let ok = true;
  for (const check of CHECKS) {
    const url = new URL(check.path, origin);
    let problem;
    let res;
    try {
      res = await fetch(url, {
        redirect: "manual",
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      problem = isVercelProtection(res, url)
        ? protectionProblem
        : await check.verdict(res, { url, origin, body: () => readBody(res) });
    } catch (error) {
      problem = requestFailure(error, timeoutMs);
    } finally {
      // A body no check read is dropped, so its connection doesn't stay open.
      if (res?.body && !res.bodyUsed) res.body.cancel().catch(() => {});
    }
    say(`${problem ? "FAIL" : "PASS"}  ${check.name}${problem ? `: ${problem}` : ""}`);
    ok &&= !problem;
  }
  say(ok ? "All smoke checks passed." : "Smoke checks FAILED.");
  return ok;
}

/**
 * Ends the command on anything thrown that no check caught, with one fixed line: Node's default
 * handler would print the error's message and stack, which can hold anything.
 */
function internalError() {
  try {
    process.stderr.write("smoke failed: internal error\n");
  } finally {
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.on("unhandledRejection", internalError);
  process.on("uncaughtException", internalError);
  const url = process.argv[2];
  if (!url || !URL.canParse(url)) {
    console.error("Usage: pnpm smoke:prod <url>, e.g. pnpm smoke:prod https://gift-app.vercel.app");
    process.exit(2);
  }
  try {
    process.exit((await smoke(url)) ? 0 : 1);
  } catch {
    internalError();
  }
}
