import { BandPageLoading } from "@/ui/shell/RouteLoading";
import { Skeleton } from "@/ui/Skeleton";

export default function Loading() {
  return (
    <BandPageLoading
      label="Loading your account"
      title={<h1>Your account</h1>}
      sheet="max-w-[640px]"
    >
      <Skeleton className="h-64 w-full rounded-panel" />
    </BandPageLoading>
  );
}
