import { expect, test } from "@playwright/test";
import { PORT } from "./servers";

// The family seed route (e2e/seed.ts) is test mode only: the production build answers every method
// with a 404 and makes nothing. A stale session cookie gets a request past the proxy's sign-in
// redirect (src/proxy.ts), so the route itself must refuse.
test("the family seed route is a 404 in a production build", async ({ request }) => {
  const url = `http://localhost:${PORT}/test/seed-family`;
  const headers = { cookie: "authjs.session-token=not-a-session" };
  const post = await request.post(url, {
    headers,
    data: { family: "Whitfield", adults: [{ name: "Ann", email: "ann-prod@example.test" }] },
    maxRedirects: 0,
  });
  expect(post.status()).toBe(404);
  expect(await post.text()).not.toContain("sessionToken");
  const get = await request.get(url, { headers, maxRedirects: 0 });
  expect(get.status()).toBe(404);
});
