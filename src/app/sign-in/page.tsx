import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { signInAsTestUser, signInWithGoogle } from "@/auth/actions";
import { getCurrentUser } from "@/auth/current";
import { safeCallbackPath } from "@/auth/paths";
import { isTestAuthEnabled } from "@/auth/test-mode";
import { APP_NAME } from "@/config/app";
import { buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { GiftStack } from "@/ui/GiftStack";
import { GoogleMark } from "@/ui/GoogleMark";

export const metadata: Metadata = { title: `Sign in · ${APP_NAME}` };

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <main className="mx-auto grid w-full flex-1 content-start justify-items-center gap-2 px-4 pt-3 pb-10 laptop:max-w-[1120px] laptop:grid-cols-[minmax(0,1fr)_460px] laptop:content-center laptop:items-center laptop:gap-[72px] laptop:px-12 laptop:pt-6 laptop:pb-12">
      <div className="grid h-[250px] w-full items-end justify-items-center overflow-x-clip laptop:h-[520px] laptop:overflow-x-visible">
        <GiftStack />
      </div>
      <section className="grid w-full max-w-[460px] gap-4 rounded-xl bg-card px-[22px] py-[26px] shadow-card laptop:p-9">
        <h1 className="text-cobalt">{APP_NAME}</h1>
        <p className="text-lead text-ink-2">Wishlists for the whole family, no duplicate gifts.</p>
        {/* The static shell shows the button straight away; the request-specific version (return
            path, error, already signed in) replaces it once the session has been read. */}
        <Suspense fallback={<SignInForms callbackPath="/" />}>
          <SignInFormsForRequest searchParams={searchParams} />
        </Suspense>
        <p className="text-label text-ink-2">
          We only keep your name, email and Google profile photo. Kids don&apos;t need an account; a
          parent adds them.
        </p>
      </section>
    </main>
  );
}

async function SignInFormsForRequest({
  searchParams,
}: Pick<PageProps<"/sign-in">, "searchParams">) {
  const params = await searchParams;
  const callbackPath = safeCallbackPath(params.callbackUrl);
  if (await getCurrentUser()) redirect(callbackPath);
  return (
    <SignInForms
      callbackPath={callbackPath}
      failed={params.error !== undefined}
      testMode={isTestAuthEnabled({
        NODE_ENV: process.env.NODE_ENV,
        AUTH_TEST_MODE: process.env.AUTH_TEST_MODE,
      })}
    />
  );
}

function SignInForms({
  callbackPath,
  failed = false,
  testMode = false,
}: {
  callbackPath: string;
  failed?: boolean;
  testMode?: boolean;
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

const FIELD = "min-h-12 w-full rounded-md border-2 border-line-2 bg-card px-3";

/** Only rendered with AUTH_TEST_MODE=1 outside production: signs in fake @example.test users. */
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
