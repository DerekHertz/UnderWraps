import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { getMyFamily } from "@/family/queries";
import { getMyListPage } from "@/items/editor";
import type { SharedLink } from "@/links/extract";
import { MY_LIST_PATH } from "@/lists/paths";
import { clothFor } from "@/ui/cloth/cloth";
import { ListEditorSkeleton } from "@/ui/shell/RouteLoading";
import { SignedInHeader } from "../SignedInHeader";
import { MyListEditor } from "./MyListEditor";

/**
 * My list: at /my-list, or at /add with a shared link (#59), which opens the new-wish sheet on it.
 * `share` resolves inside the page's Suspense, since it reads the request; `returnTo` is where a
 * stale session comes back to after signing in.
 */
export function MyListScreen({
  share,
  returnTo = Promise.resolve(MY_LIST_PATH),
}: {
  share?: Promise<SharedLink>;
  returnTo?: Promise<string>;
}) {
  return (
    <>
      <Suspense>
        <SignedInHeader current="my-list" returnTo={returnTo} />
      </Suspense>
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
  returnTo: Promise<string>;
}) {
  const back = await returnTo;
  if (!(await getCurrentUser())) redirect(signInRedirectPath(back, ""));
  if (!(await getMyFamily())) redirect("/");
  const { memberId, items, draftsWaiting } = await getMyListPage(back);
  return (
    <MyListEditor
      items={items}
      cloth={clothFor(memberId)}
      draftsWaiting={draftsWaiting}
      share={await share}
    />
  );
}
