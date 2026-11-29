import { MemberListSkeleton } from "@/ui/shell/RouteLoading";

/** A family member's list, while it loads (#75): the same skeleton as the page's own fallback. */
export default function Loading() {
  return (
    <main aria-busy="true" data-route-loading="">
      <MemberListSkeleton />
    </main>
  );
}
