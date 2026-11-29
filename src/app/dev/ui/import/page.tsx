import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import type { DraftId } from "@/db/ids";
import type { Draft } from "@/drafts/store";
import { SeasonScript } from "@/ui/season/SeasonScript";
import { AppBar } from "@/ui/shell/AppBar";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { ImportWishes } from "../../../my-list/import/ImportWishes";
import { DEV_HREFS, PEOPLE, VIEWER } from "../fixtures";

export const metadata: Metadata = { title: "Add from links · dev" };

/**
 * Maya's import screen with three looked-up drafts, from the gallery's fake data, for review
 * beside mockups/under-wraps-r2/add.html. The real screen; adding or discarding here goes nowhere
 * (no session).
 */
export default function DevImportPage() {
  return (
    <>
      <SeasonScript fallback="xmas" />
      <AppBar current="my-list" viewer={VIEWER} hrefs={DEV_HREFS} />
      <main>
        <Band cloth={PEOPLE.maya.cloth} back={{ href: "/dev/ui/owner", label: "My list" }}>
          <h1>Add wishes from links</h1>
          <p className="band-sub max-w-[56ch]">
            Paste links from anywhere: a doc, a note, a chat. Each one is looked up, then you check
            it over and add it to your list.
          </p>
        </Band>
        <SnowSheet>
          <Suspense>
            <Drafts />
          </Suspense>
        </SnowSheet>
      </main>
    </>
  );
}

async function Drafts() {
  // A picture link needs a dotted host, so localhost becomes 127.0.0.1.
  const host = ((await headers()).get("host") ?? "127.0.0.1").replace(/^localhost/, "127.0.0.1");
  const img = (name: string) => `http://${host}/dev/img/${name}.jpg`;
  const drafts: Draft[] = [
    ["kettle", "Fellow Stagg EKG Kettle, Matte Black", 165_00, "https://fellowproducts.com/"],
    ["throw", "Brahms Mount Herringbone Throw", 189_00, "https://www.brahmsmount.com/"],
    ["candle", "Boy Smells Hinoki Fantome Candle", 38_00, "https://boysmells.com/"],
  ].map(([id, title, priceCents, url]) => ({
    id: id as DraftId,
    url: url as string,
    title: title as string,
    priceCents: priceCents as number,
    imageUrl: img(id as string),
    lookup: "filled",
  }));
  return <ImportWishes drafts={drafts} listHref="/dev/ui/owner" />;
}
