import { ShoppingSkeleton } from "@/ui/shell/RouteLoading";
import { SnowSheet } from "@/ui/shell/Band";
import { SHOPPING_SHEET, ShoppingBand } from "./ShoppingBand";

export default function Loading() {
  return (
    <main aria-busy="true" data-route-loading="">
      <ShoppingBand />
      <SnowSheet className={SHOPPING_SHEET}>
        <ShoppingSkeleton />
      </SnowSheet>
    </main>
  );
}
