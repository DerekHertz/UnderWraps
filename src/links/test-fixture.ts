import "server-only";
import { allowPublic, resolveAll, type FetchPageOptions } from "./fetch-page";
import { FIXTURE_HOST } from "./fixture-host";

export { FIXTURE_HOST };

/**
 * The fetch options the link preview runs with. Production gets none: every guard as built. Test
 * mode (isTestAuthEnabled, which no production build can turn on) adds exactly one exception:
 * FIXTURE_HOST resolves to, and may connect to, 127.0.0.1. Every other name and every IP literal,
 * 127.0.0.1 included, still goes through the full guard.
 */
export function previewOptions(testMode: boolean): FetchPageOptions {
  if (!testMode) return {};
  return {
    resolve: (host) => (host === FIXTURE_HOST ? Promise.resolve(["127.0.0.1"]) : resolveAll(host)),
    allowAddress: (address, host) =>
      (host === FIXTURE_HOST && address === "127.0.0.1") || allowPublic(address, host),
  };
}
