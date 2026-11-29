import { Band } from "@/ui/shell/Band";

/** My shopping list's band, the same whether the list has loaded (the page and its loading.tsx). */
export function ShoppingBand() {
  return (
    <Band back={{ href: "/", label: "Family" }}>
      <div className="band-row">
        <div className="min-w-0">
          <h1>My shopping list</h1>
          <p className="band-sub">
            Everything you&apos;re getting, by who it&apos;s for. Only you see this list.
          </p>
        </div>
      </div>
    </Band>
  );
}

/** The sheet under it: the people, with the totals as a 340px right rail on desktop. */
export const SHOPPING_SHEET =
  "grid gap-[30px] laptop:grid-cols-[minmax(0,1fr)_340px] laptop:items-start laptop:gap-10";
