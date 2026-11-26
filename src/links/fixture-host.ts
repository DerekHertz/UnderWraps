/**
 * The e2e and verify fixture shop's hostname (e2e/fixture-shop.ts). `.test` is reserved (RFC 2606)
 * and never resolves in real DNS, so this name only ever means the local fixture server, and only
 * in test mode (./test-fixture.ts).
 */
export const FIXTURE_HOST = "shop.fixture.test";
