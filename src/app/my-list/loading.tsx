import { ListEditorSkeleton } from "@/ui/shell/RouteLoading";

/** My list, while it loads (#75): the same skeleton as the page's own fallback. */
export default function Loading() {
  return (
    <main aria-busy="true" data-route-loading="">
      <ListEditorSkeleton label="Loading your list" />
    </main>
  );
}
