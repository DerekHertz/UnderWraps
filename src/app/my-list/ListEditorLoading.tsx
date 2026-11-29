import { Band, SnowSheet } from "@/ui/shell/Band";
import { Skeleton } from "@/ui/Skeleton";

/** While a list editor loads: the band (its cloth isn't known yet) and a pile's worth of space. */
export function ListEditorLoading() {
  return (
    <>
      <Band>
        <div className="band-row">
          <Skeleton className="h-12 w-56 opacity-40" />
        </div>
      </Band>
      <SnowSheet>
        <div className="pile">
          <Skeleton className="aspect-square rounded-[18px_18px_26px_26px]" />
          <Skeleton className="aspect-square rounded-[18px_18px_26px_26px]" />
        </div>
      </SnowSheet>
    </>
  );
}
