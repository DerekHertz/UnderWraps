import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signInAsTestUser, signInWithGoogle } from "@/auth/actions";
import { getCurrentUser } from "@/auth/current";
import { safeCallbackPath } from "@/auth/paths";
import { isTestAuthEnabled, processAuthEnv } from "@/auth/test-mode";
import { BrandMark } from "@/brand/BrandMark";
import { APP_DESCRIPTION, APP_NAME } from "@/config/app";
import { buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { GoogleMark } from "@/ui/GoogleMark";
import { FIELD, WelcomeLayout } from "@/ui/WelcomeLayout";

export const metadata: Metadata = { title: "Sign in" };

// The page waits for the request (return path, session) before sending anything, so its only
// sign-in form already carries the right callbackUrl, with or without JavaScript. A static shell
// would need a form before the callback is known, and that form would drop invites.
export const instant = false;

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const params = await searchParams;
  const callbackPath = safeCallbackPath(params.callbackUrl);
  if (await getCurrentUser()) redirect(callbackPath);
  return (
    <WelcomeLayout>
      {/* The logo: the mark is decoration, so the heading reads just the name. */}
      <h1 className="flex items-center gap-3 text-cobalt">
        <BrandMark className="size-14 laptop:size-16" />
        {APP_NAME}
      </h1>
      <p className="text-lead text-ink-2">{APP_DESCRIPTION}</p>
      <SignInForms
        callbackPath={callbackPath}
        failed={params.error !== undefined}
        testMode={isTestAuthEnabled(processAuthEnv())}
      />
      <p className="text-label text-ink-2">
        We only keep your name, email and Google profile photo. Kids don&apos;t need an account; a
        parent adds them.
      </p>
    </WelcomeLayout>
  );
}

function SignInForms({
  callbackPath,
  failed,
  testMode,
}: {
  callbackPath: string;
  failed: boolean;
  testMode: boolean;
}) {
  return (
    <>
      {failed && (
        <p role="alert" className="rounded-md bg-new-bg px-3 py-2 text-new-ink">
          That sign-in didn&apos;t work. Please try again.
        </p>
      )}
      <form action={signInWithGoogle}>
        <input type="hidden" name="callbackUrl" value={callbackPath} />
        <button
          type="submit"
          className={cx(
            buttonClasses("secondary"),
            "min-h-[54px] w-full shadow-[0_3px_0_var(--color-ink)]",
          )}
        >
          <GoogleMark />
          Continue with Google
        </button>
      </form>
      {testMode && <TestSignInForm callbackPath={callbackPath} />}
    </>
  );
}

/** Only rendered with AUTH_TEST_MODE=1 outside production: signs in fake @example.test users and the six demo-seed adults. */
function TestSignInForm({ callbackPath }: { callbackPath: string }) {
  return (
    <form
      action={signInAsTestUser}
      aria-label="Test sign-in"
      className="grid gap-2 rounded-lg border-2 border-dashed border-line-2 p-3"
    >
      <p className="text-label font-bold text-ink-2">Test mode: fake users only</p>
      <input type="hidden" name="callbackUrl" value={callbackPath} />
      <label className="grid gap-1 text-label">
        Test email
        <input
          name="email"
          type="email"
          required
          placeholder="ruth@example.test"
          className={FIELD}
        />
      </label>
      <label className="grid gap-1 text-label">
        Test name
        <input name="name" placeholder="Grandma Ruth" className={FIELD} />
      </label>
      <button type="submit" className={buttonClasses("primary", "sm")}>
        Sign in as test user
      </button>
    </form>
  );
}
