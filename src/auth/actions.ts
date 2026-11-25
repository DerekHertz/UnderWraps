"use server";

import { signIn, signOut } from "./index";
import { SIGN_IN_PATH, safeCallbackPath } from "./paths";
import { TEST_PROVIDER_ID } from "./test-mode";

export async function signInWithGoogle(formData: FormData) {
  await signIn("google", { redirectTo: safeCallbackPath(formData.get("callbackUrl")) });
}

/** Only works when the test provider is configured (isTestAuthEnabled); Auth.js refuses otherwise. */
export async function signInAsTestUser(formData: FormData) {
  await signIn(TEST_PROVIDER_ID, {
    email: formData.get("email"),
    name: formData.get("name"),
    redirectTo: safeCallbackPath(formData.get("callbackUrl")),
  });
}

export async function signOutToSignIn() {
  await signOut({ redirectTo: SIGN_IN_PATH });
}
