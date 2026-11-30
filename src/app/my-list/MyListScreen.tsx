import { Suspense } from "react";
import type { SharedLink } from "@/links/extract";
import { MY_LIST_PATH } from "@/lists/paths";
import { clothFor } from "@/ui/cloth/cloth";
import { ListEditorSkeleton } from "@/ui/shell/RouteLoading";
import { SignedInHeader } from "../SignedInHeader";
import { myListTab, readMyList } from "../tabData";
import { MyListEditor } from "./MyListEditor";

/**
 * My list: at /my-list, or at /add with a shared link (#59), which opens the new-wish sheet on it.
 * `share` resolves inside the page's Suspense, since it reads the request; `returnTo` is where a
 * stale session comes back to after signing in. Without one, this is the My list tab, read from the
 * viewer's tab cache (src/app/tabData.ts).
 */
export function MyListScreen({
  share,
  returnTo,
}: {
  share?: Promise<SharedLink>;
  returnTo?: Promise<string>;
}) {
  return (
    <>
      <SignedInHeader current="my-list" returnTo={returnTo ?? Promise.resolve(MY_LIST_PATH)} />
      <main>
        <Suspense fallback={<ListEditorSkeleton label="Loading your list" />}>
          <MyList share={share} returnTo={returnTo} />
        </Suspense>
      </main>
    </>
  );
}

/**
 * The signed-in member's own wishes. Signed out (a session that ran out, say): sign-in, and back
 * to `returnTo`, so a shared link survives it. No family yet: home, where they can start one.
 */
async function MyList({
  share,
  returnTo,
}: {
  share?: Promise<SharedLink>;
  returnTo?: Promise<string>;
}) {
  const { memberId, items, draftsWaiting } = returnTo
    ? await readMyList(await returnTo)
    : await myListTab();
  return (
    <MyListEditor
      items={items}
      cloth={clothFor(memberId)}
      draftsWaiting={draftsWaiting}
      share={await share}
    />
  );
}
