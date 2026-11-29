import { SlimPageLoading } from "@/ui/shell/RouteLoading";

/** /add opens My list (with the shared link), so it loads like My list (#75). */
export default function Loading() {
  return <SlimPageLoading back={false} />;
}
