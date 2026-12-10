import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signInAsTestUser, signInWithGoogle } from "@/auth/actions";
import { getCurrentUser } from "@/auth/current";
import { safeCallbackPath } from "@/auth/paths";
import { isTestAuthEnabled, processAuthEnv } from "@/auth/test-mode";
import { buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { FIELD, LABEL } from "@/ui/Field";
import { GoogleMark } from "@/ui/GoogleMark";
import { Icon } from "@/ui/icons";
import { SessionKey } from "@/ui/shell/SessionKey";
import { BrandLockup, WELCOME_TITLE, WelcomeLayout } from "@/ui/WelcomeLayout";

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
      {/* Signed out: another tab of the app drops what it kept for whoever was signed in. */}
      <SessionKey viewer={null} />
      {/* The pitch is the page's heading; the wordmark is a lockup, as on the other welcome
          screens. It isn't a link here: every way into the app comes back to this page. */}
      <BrandLockup link={false} />
      <h1 className={WELCOME_TITLE}>
        Everyone&rsquo;s wishes in one place. Who&rsquo;s getting what stays under wraps.
      </h1>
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
      {/* A plain anchor, not next/link: the demo is a separate, sessionless page, so getting there
          is a full page load and this page's session listeners don't come along. */}
      <a
        href="/demo"
        className="mt-2 inline-flex min-h-11 items-center gap-1 self-start font-semibold underline underline-offset-4"
      >
        See how it works with a made-up family
        <Icon name="forward" size={18} />
      </a>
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
