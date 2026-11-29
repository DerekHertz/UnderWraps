import type { Metadata } from "next";
import type { ItemId } from "@/db/ids";
import { SeasonScript } from "@/ui/season/SeasonScript";
import { AppBar } from "@/ui/shell/AppBar";
import { MyListEditor } from "../../../my-list/MyListEditor";
import { DEV_HREFS, MY_WISHES, PEOPLE, VIEWER } from "../fixtures";

export const metadata: Metadata = { title: "My list · dev" };

/**
 * Maya's own list, from the gallery's fake data, for side-by-side review with
 * mockups/under-wraps-r2/owner.html. The real editor; saving here goes nowhere (no session).
 */
export default function DevOwnerListPage() {
  return (
    <>
      <SeasonScript fallback="xmas" />
      <AppBar current="my-list" viewer={VIEWER} hrefs={DEV_HREFS} />
      <main>
        <MyListEditor
          items={MY_WISHES.map((w) => ({ ...w, id: w.id as ItemId }))}
          cloth={PEOPLE.maya.cloth}
        />
      </main>
    </>
  );
}
