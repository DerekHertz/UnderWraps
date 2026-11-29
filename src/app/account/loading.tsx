import { BandPageLoading } from "@/ui/shell/RouteLoading";
import { PanelLoading } from "@/ui/Skeleton";

/** Your account, while it loads (#75). */
export default function Loading() {
  return (
    <BandPageLoading title={<h1>Your account</h1>} sheet="max-w-[640px]">
      <PanelLoading label="Loading your account" />
    </BandPageLoading>
  );
}
