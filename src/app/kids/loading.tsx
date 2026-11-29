import { KidsSkeleton } from "@/ui/shell/RouteLoading";
import { SnowSheet } from "@/ui/shell/Band";
import { KidsBand } from "./KidsBand";

/** Kids I manage, while it loads (#75): its own band, then the kids' rows and the Add a kid rail. */
export default function Loading() {
  return (
    <main aria-busy="true" data-route-loading="">
      <KidsBand />
      <SnowSheet>
        <KidsSkeleton />
      </SnowSheet>
    </main>
  );
}
