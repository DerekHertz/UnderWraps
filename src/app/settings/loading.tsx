import { Skeleton } from "@/ui/Skeleton";
import { SlimPageLoading } from "@/ui/shell/RouteLoading";

/** Family settings, while they load (#75). */
export default function Loading() {
  return (
    <SlimPageLoading column="settings">
      <Skeleton className="h-10 w-56" />
      <Skeleton className="h-64 w-full rounded-panel" />
    </SlimPageLoading>
  );
}
