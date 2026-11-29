import { ListEditorSkeleton } from "@/ui/shell/RouteLoading";

/** /add opens My list (with the shared link), so it loads like My list (#75). */
export default function Loading() {
  return (
    <main aria-busy="true" data-route-loading="">
      <ListEditorSkeleton label="Loading your list" />
    </main>
  );
}
