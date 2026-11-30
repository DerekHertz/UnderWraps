import { Suspense } from "react";
import { FreshOnReturn } from "@/ui/FreshOnReturn";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { BandTitleSkeleton } from "@/ui/shell/RouteLoading";
import { LoadingStatus, Skeleton } from "@/ui/Skeleton";
import { WelcomeLayout } from "@/ui/WelcomeLayout";
import { CreateFamilyForm } from "./CreateFamilyForm";
import { FamilyHome } from "./FamilyHome";
import { SignedInHeader } from "./SignedInHeader";
import { familyTab } from "./tabData";

export default function Home() {
  return (
    <>
      <SignedInHeader current="family" />
      <FreshOnReturn />
      <Suspense fallback={<HomeLoading />}>
        <HomeForViewer />
      </Suspense>
    </>
  );
}

/** Your family's home, or, before you have one, the form that starts it. */
async function HomeForViewer() {
  const home = await familyTab();
  if (home) return <FamilyHome {...home} />;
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
      <LoadingStatus label="Loading your family">
        <Band>
          <BandTitleSkeleton />
        </Band>
        <SnowSheet>
          <Skeleton className="h-64 w-full rounded-panel" />
        </SnowSheet>
      </LoadingStatus>
    </main>
  );
}
