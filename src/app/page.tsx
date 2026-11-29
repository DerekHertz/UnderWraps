import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/auth/current";
import { SIGN_IN_PATH } from "@/auth/paths";
import { getMyFamily } from "@/family/queries";
import { FreshOnReturn } from "@/ui/FreshOnReturn";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { Skeleton } from "@/ui/Skeleton";
import { WelcomeLayout } from "@/ui/WelcomeLayout";
import { CreateFamilyForm } from "./CreateFamilyForm";
import { FamilyHome } from "./FamilyHome";
import { SignedInHeader } from "./SignedInHeader";

export default function Home() {
  return (
    <>
      <Suspense>
        <SignedInHeader current="family" />
      </Suspense>
      <FreshOnReturn />
      <Suspense fallback={<HomeLoading />}>
        <HomeForViewer />
      </Suspense>
    </>
  );
}

/** Your family's home, or, before you have one, the form that starts it. */
async function HomeForViewer() {
  const family = await getMyFamily();
  if (family) return <FamilyHome familyId={family.id} />;
  if (!(await getCurrentUser())) redirect(SIGN_IN_PATH);
  return (
    <WelcomeLayout underBar>
      <h1>Start your family</h1>
      <p className="mt-3 max-w-[34ch] text-lead opacity-90">
        Name it, then share one link in the family chat. Everyone who joins gets a wishlist.
      </p>
      <CreateFamilyForm />
    </WelcomeLayout>
  );
}

function HomeLoading() {
  return (
    <main aria-busy="true">
      <Band>
        <div className="band-row">
          <div className="grid w-full max-w-[520px] gap-3">
            <span className="block h-11 w-4/5 rounded-chip bg-white/15 motion-safe:animate-pulse" />
            <span className="block h-4 w-3/5 rounded-chip bg-white/15 motion-safe:animate-pulse" />
          </div>
        </div>
      </Band>
      <SnowSheet>
        <Skeleton className="h-64 w-full rounded-panel" />
      </SnowSheet>
    </main>
  );
}
