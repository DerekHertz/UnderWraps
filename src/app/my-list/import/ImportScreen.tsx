import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import type { MemberId } from "@/db/ids";
import { kidImportPath, MY_LIST_IMPORT_PATH } from "@/drafts/paths";
import { getImportScreen } from "@/drafts/queries";
import { getMyFamily } from "@/family/queries";
import { requireEditor } from "@/items/editor";
import { kidListPath } from "@/kids/paths";
import { MY_LIST_PATH } from "@/lists/paths";
import { clothFor } from "@/ui/cloth/cloth";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { PanelLoading } from "@/ui/Skeleton";
import { SignedInHeader } from "../../SignedInHeader";
import { ImportWishes } from "./ImportWishes";

/**
 * The import screen (#59) for your own list (`kidId` null) or a kid's you manage, in the list
 * owner's cloth like the list itself (mockups/under-wraps-r2/add.html). Who may open a kid's is
 * decided before rendering starts, in src/proxy.ts (kidListPage), so a stale bookmark gets a real
 * 404; the page checks again for itself.
 */
export function ImportScreen({
  kidId,
  current,
}: {
  kidId: Promise<MemberId | null>;
  /** The brand bar's current destination: My list for your own. */
  current?: "my-list";
}) {
  return (
    <>
      <Suspense>
        <SignedInHeader current={current} returnTo={returnTo(kidId)} />
      </Suspense>
      <main>
        <Suspense fallback={<ImportLoading />}>
          <Import kidId={kidId} />
        </Suspense>
      </main>
    </>
  );
}

/** Where sign-in comes back to, for a session that ran out on this screen. */
async function returnTo(kidId: Promise<MemberId | null>): Promise<string> {
  const kid = await kidId;
  return kid === null ? MY_LIST_IMPORT_PATH : kidImportPath(kid);
}

const TITLE = "Add wishes from links";

async function Import({ kidId: kidIdPromise }: { kidId: Promise<MemberId | null> }) {
  const kidId = await kidIdPromise;
  if (kidId === null) {
    if (!(await getCurrentUser())) redirect(signInRedirectPath(MY_LIST_IMPORT_PATH, ""));
    if (!(await getMyFamily())) redirect("/");
  }
  const { kid, drafts } = await getImportScreen(kidId);
  const ownerId = kid ? kid.id : (await requireEditor(MY_LIST_IMPORT_PATH)).id;
  const listHref = kid ? kidListPath(kid.id) : MY_LIST_PATH;
  const whose = kid ? `${kid.displayName}'s` : "your";
  return (
    <>
      <Band
        cloth={clothFor(ownerId)}
        back={{ href: listHref, label: kid ? `${kid.displayName}'s list` : "My list" }}
      >
        <h1 className="wrap-anywhere">{TITLE}</h1>
        <p className="band-sub max-w-[56ch]">
          Paste links from anywhere: a doc, a note, a chat. Each one is looked up, then you check it
          over and add it to {whose} list.
        </p>
      </Band>
      <SnowSheet>
        <ImportWishes drafts={drafts} kid={kid ?? undefined} listHref={listHref} />
      </SnowSheet>
    </>
  );
}

/** While the screen loads: the band (its cloth isn't known yet) and the paste panel's space. */
function ImportLoading() {
  return (
    <>
      <Band>
        <h1>{TITLE}</h1>
      </Band>
      <SnowSheet>
        <PanelLoading
          label="Loading your links"
          className="h-64 w-full max-w-[720px] rounded-panel"
        />
      </SnowSheet>
    </>
  );
}
