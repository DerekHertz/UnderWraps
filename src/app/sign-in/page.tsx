import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signInAsTestUser, signInWithGoogle } from "@/auth/actions";
import { getCurrentUser } from "@/auth/current";
import { safeCallbackPath } from "@/auth/paths";
import { isTestAuthEnabled, processAuthEnv } from "@/auth/test-mode";
import { APP_NAME } from "@/config/app";
import { buttonClasses } from "@/ui/Button";
import { Mark } from "@/ui/cloth/Mark";
import { cx } from "@/ui/cx";
import { FIELD, LABEL } from "@/ui/Field";
import { GoogleMark } from "@/ui/GoogleMark";
import { WelcomeLayout } from "@/ui/WelcomeLayout";

export const metadata: Metadata = { title: "Sign in" };

// The page waits for the request (return path, session) before sending anything, so its only
// sign-in form already carries the right callbackUrl, with or without JavaScript. A static shell
// would need a form before the callback is known, and that form would drop invites.
export const instant = false;

/** Sign-in (mockups/under-wraps-r2/signin.html): the wordmark, what it is, one Google button. */
export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const params = await searchParams;
  const callbackPath = safeCallbackPath(params.callbackUrl);
  if (await getCurrentUser()) redirect(callbackPath);
  return (
    <WelcomeLayout>
      <h1 className="m-0 inline-flex items-center gap-2.5 font-display text-[24px] leading-none font-bold tracking-[0.005em]">
        <Mark size={36} />
        {APP_NAME}
      </h1>
      <p className="mt-[26px] max-w-[15em] font-display text-[clamp(30px,4.2vw,50px)] leading-[1.08] font-bold tracking-[-0.012em] text-balance">
        Everyone&rsquo;s wishes in one place. Who&rsquo;s getting what stays under wraps.
      </p>
      <SignInForms
        callbackPath={callbackPath}
        failed={params.error !== undefined}
        testMode={isTestAuthEnabled(processAuthEnv())}
      />
      <p className="mt-3.5 max-w-[44ch] text-aside opacity-85">
        Invite only. Your own list never shows you who&rsquo;s getting what.
      </p>
      <p className="mt-1.5 max-w-[44ch] text-aside opacity-85">
        We only keep your name, email and Google profile photo. Kids don&rsquo;t need an account; a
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
        <p
          role="alert"
          className="mt-[22px] max-w-[340px] rounded-control bg-white px-3.5 py-2.5 font-semibold text-night-ink"
        >
          That sign-in didn&apos;t work. Please try again.
        </p>
      )}
      <form action={signInWithGoogle}>
        <input type="hidden" name="callbackUrl" value={callbackPath} />
        <button
          type="submit"
          className={cx(
            buttonClasses("on-cloth"),
            "mt-[22px] min-h-[52px] w-full max-w-[340px] text-[16.5px]",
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
      className="mt-5 grid max-w-[340px] gap-2.5 rounded-panel bg-surface p-4 text-ink shadow-panel"
    >
      <p className="text-label font-semibold text-ink-soft">Test mode: fake users only</p>
      <input type="hidden" name="callbackUrl" value={callbackPath} />
      <label className={cx("grid gap-1.5", LABEL)}>
        Test email
        <input
          name="email"
          type="email"
          required
          placeholder="ruth@example.test"
          className={cx(FIELD, "font-normal")}
        />
      </label>
      <label className={cx("grid gap-1.5", LABEL)}>
        Test name
        <input name="name" placeholder="Grandma Ruth" className={cx(FIELD, "font-normal")} />
      </label>
      <button type="submit" className={buttonClasses("primary", "sm")}>
        Sign in as test user
      </button>
    </form>
  );
}
