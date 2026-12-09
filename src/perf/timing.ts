import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { after } from "next/server";
import { cache } from "react";

// Never on in a production deploy: span names and durations describe how the app reads its
// database. A page streams its shell before any read finishes, so its spans can't go in a
// Server-Timing header; they are logged once the response is done.

type Env = Readonly<Record<string, string | undefined>>;

/** `name` is fixed, never anything from the request. */
export type Span = { name: string; ms: number };

export function timingEnabled(env: Env = process.env): boolean {
  return env.GIFT_SERVER_TIMING === "1" && env.VERCEL_ENV !== "production";
}

export function serverTimingHeader(spans: readonly Span[]): string {
  return spans.map(({ name, ms }) => `${name};dur=${ms.toFixed(1)}`).join(", ");
}

const proxySpans = new AsyncLocalStorage<Span[]>();

export function collectSpans<T>(spans: Span[], fn: () => Promise<T>): Promise<T> {
  return proxySpans.run(spans, fn);
}

const renderSpans = cache((): Span[] => {
  const spans: Span[] = [];
  try {
    after(() => {
      if (spans.length > 0) console.info(`[server-timing] ${serverTimingHeader(spans)}`);
    });
  } catch {
    // `after` throws outside a request (a script, a test).
  }
  return spans;
});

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
