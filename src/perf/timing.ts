import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { after } from "next/server";
import { cache } from "react";

// Server timings per request (#75): how long the session lookup, the membership read and each page
// read take. Off unless GIFT_SERVER_TIMING=1, and never in a production deploy, since the names
// and durations describe how the app reads its database. When on, src/proxy.ts sends its own
// spans as a Server-Timing header; a page streams its shell before any read finishes, so its spans
// can't go in a header and are logged as one `[server-timing]` line when the response is done.

type Env = Readonly<Record<string, string | undefined>>;

/** One timed step: a fixed name (never anything from the request) and its duration. */
export type Span = { name: string; ms: number };

export function timingEnabled(env: Env = process.env): boolean {
  return env.GIFT_SERVER_TIMING === "1" && env.VERCEL_ENV !== "production";
}

/** The Server-Timing header value for `spans`, in the order they finished. */
export function serverTimingHeader(spans: readonly Span[]): string {
  return spans.map(({ name, ms }) => `${name};dur=${ms.toFixed(1)}`).join(", ");
}

const proxySpans = new AsyncLocalStorage<Span[]>();

/** Runs `fn` collecting the spans it records into `spans` (src/proxy.ts, which has no render). */
export function collectSpans<T>(spans: Span[], fn: () => Promise<T>): Promise<T> {
  return proxySpans.run(spans, fn);
}

/** The spans of the server render in progress, logged once its response has been sent. */
const renderSpans = cache((): Span[] => {
  const spans: Span[] = [];
  try {
    after(() => {
      if (spans.length > 0) console.info(`[server-timing] ${serverTimingHeader(spans)}`);
    });
  } catch {
    // Outside a request (a script, a test): nothing to report to.
  }
  return spans;
});

/** Times `fn` as `name` when timing is on; otherwise only calls it. */
export async function timed<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (!timingEnabled()) return fn();
  const spans = proxySpans.getStore() ?? renderSpans();
  const start = performance.now();
  try {
    return await fn();
  } finally {
    spans.push({ name, ms: performance.now() - start });
  }
}
