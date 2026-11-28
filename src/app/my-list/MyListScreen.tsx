import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { getDb } from "@/db";
import { countDrafts } from "@/drafts/store";
import { getMyFamily } from "@/family/queries";
import { getMyListEditor, requireEditor, requireListOfMember } from "@/items/editor";
import type { SharedLink } from "@/links/extract";
import { MY_LIST_PATH } from "@/lists/paths";
import { Skeleton } from "@/ui/Skeleton";
import { SignedInHeader } from "../SignedInHeader";
import { MyListEditor } from "./MyListEditor";

const NAV = [
  { href: "/", label: "Family" },
  { href: MY_LIST_PATH, label: "My list", current: true },
];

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
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader nav={NAV} returnTo={returnTo} />
      </Suspense>
      <main className="mx-auto w-full max-w-[1240px] px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24">
        <Suspense fallback={<Skeleton className="mt-2 h-64 w-full rounded-lg" />}>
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
  const { items } = await getMyListEditor(back);
  const editor = await requireEditor();
  const list = await requireListOfMember(editor, editor.id);
  const draftsWaiting = await countDrafts(await getDb(), list);
  return <MyListEditor items={items} draftsWaiting={draftsWaiting} share={await share} />;
}
