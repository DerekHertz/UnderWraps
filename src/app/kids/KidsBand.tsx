import { Band } from "@/ui/shell/Band";

/** Kids I manage's band, the same whether the kids have loaded (the page and its loading.tsx). */
export function KidsBand() {
  return (
    <Band back={{ href: "/", label: "Family" }}>
      <div className="band-row">
        <div className="min-w-0">
          <h1>Kids I manage</h1>
          <p className="band-sub max-w-[52ch]">
            Kids don&apos;t sign in. Add them here and keep their wishlists for them.
          </p>
        </div>
      </div>
    </Band>
  );
}
