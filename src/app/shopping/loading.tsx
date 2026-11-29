import { Skeleton } from "@/ui/Skeleton";
import { SlimPageLoading } from "@/ui/shell/RouteLoading";

/** My shopping list, while it loads (#75). */
export default function Loading() {
  return (
    <SlimPageLoading column="shopping">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-64 w-full rounded-panel" />
    </SlimPageLoading>
  );
}
