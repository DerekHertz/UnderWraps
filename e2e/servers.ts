// Ports shared by playwright.config.ts and the specs.
export const PORT = Number(process.env.E2E_PORT ?? 3100);

// Test-only sign-in (src/auth/test-mode.ts) is off in any production build by design, so the specs
// that sign in run against `next dev` with AUTH_TEST_MODE=1 on this second port (e2e/auth.spec.ts).
export const TEST_AUTH_PORT = Number(process.env.E2E_TEST_AUTH_PORT ?? PORT + 1);
export const TEST_AUTH_URL = `http://localhost:${TEST_AUTH_PORT}`;

// The production build again, on its own database, with sessions seeded before it starts
// (e2e/prod-seed.ts): for what only a production build does, signed in (#97).
export const PROD_SESSIONS_PORT = Number(process.env.E2E_PROD_SESSIONS_PORT ?? PORT + 2);
export const PROD_SESSIONS_URL = `http://localhost:${PROD_SESSIONS_PORT}`;
