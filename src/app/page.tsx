import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/auth/current";
import { SIGN_IN_PATH } from "@/auth/paths";
import { getMyFamily } from "@/family/queries";
import { WelcomeLayout } from "@/ui/WelcomeLayout";
import { CreateFamilyForm } from "./CreateFamilyForm";
import { FamilyHome } from "./FamilyHome";
import { mainNav } from "./nav";
import { SignedInHeader } from "./SignedInHeader";

export default function Home() {
  return (
    <>
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader nav={mainNav("family")} />
      </Suspense>
      <Suspense>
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
    <WelcomeLayout>
      <h1 className="text-cobalt">Start your family</h1>
      <p className="text-lead text-ink-2">
        Name it, then share one link in the family chat. Everyone who joins gets a wishlist.
      </p>
      <CreateFamilyForm />
    </WelcomeLayout>
  );
}
