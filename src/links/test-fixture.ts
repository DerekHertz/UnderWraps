import "server-only";
import { allowPublic, resolveAll, type FetchPageOptions } from "./fetch-page";
import { FIXTURE_HOST } from "./fixture-host";

export { FIXTURE_HOST };

/**
 * The fetch options the link preview runs with. Production gets none: every guard as built. Test
 * mode (isTestAuthEnabled, which no production build can turn on) adds exactly one exception:
 * FIXTURE_HOST, or a name under it (a shop with a long name, as e2e needs), resolves to, and may
 * connect to, 127.0.0.1. Every other name and every IP literal, 127.0.0.1 included, still goes
 * through the full guard. All of them are under `.test`, which never resolves in real DNS.
 */
export function previewOptions(testMode: boolean): FetchPageOptions {
  if (!testMode) return {};
  return {
    resolve: (host) => (isFixture(host) ? Promise.resolve(["127.0.0.1"]) : resolveAll(host)),
    allowAddress: (address, host) =>
      (isFixture(host) && address === "127.0.0.1") || allowPublic(address, host),
  };
}

function isFixture(host: string): boolean {
  return host === FIXTURE_HOST || host.endsWith(`.${FIXTURE_HOST}`);
}
