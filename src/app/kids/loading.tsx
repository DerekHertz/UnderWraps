import { KidsSkeleton } from "@/ui/shell/RouteLoading";
import { SnowSheet } from "@/ui/shell/Band";
import { KidsBand } from "./KidsBand";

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
