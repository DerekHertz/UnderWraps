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

async function HomeForViewer() {
  const { home, waitlisted } = await familyTab();
  if (home) return <FamilyHome {...home} />;
  if (waitlisted) {
    return (
      <WelcomeLayout underBar>
        <h1>You&apos;re on the waitlist</h1>
        <p className="mt-3 max-w-[34ch] text-lead opacity-90">
          Check back here later: once there&apos;s a place for you, you can start your family on
          this page. An invite link from your family still lets you join theirs now.
        </p>
      </WelcomeLayout>
    );
  }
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
