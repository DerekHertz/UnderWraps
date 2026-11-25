import type { Page, Response } from "@playwright/test";

export type Captured = { url: string; method: string; kind: "html" | "rsc"; body: string };

/**
 * Records every HTML and RSC response `page` receives (pages, navigations, prefetches, server
 * actions). Call the returned function to wait for the bodies and get them. Shared by the claim
 * redaction e2e (e2e/claim-redaction.spec.ts) and `pnpm verify` (verify/journey.spec.ts).
 */
export function recordResponses(page: Page) {
  const pending: Promise<Captured | null>[] = [];
  page.on("response", (response: Response) => {
    const type = response.headers()["content-type"] ?? "";
    const kind: Captured["kind"] | null = type.includes("text/html")
      ? "html"
      : type.includes("text/x-component")
        ? "rsc"
        : null;
    if (!kind) return;
    pending.push(
      response
        .text()
        .then((body): Captured => ({
          url: response.url(),
          method: response.request().method(),
          kind,
          body,
        }))
        .catch(() => null),
    );
  });
  return async () => (await Promise.all(pending)).filter((r): r is Captured => r !== null);
}
