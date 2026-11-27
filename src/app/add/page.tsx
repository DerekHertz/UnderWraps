import type { Metadata } from "next";
import { APP_NAME } from "@/config/app";
import { ADD_PATH } from "@/drafts/paths";
import { sharedLink } from "@/links/extract";
import { MyListScreen } from "../my-list/MyListScreen";

export const metadata: Metadata = { title: `Add a wish · ${APP_NAME}` };

/** The first value of a query parameter, as a string or nothing. */
function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Where a phone's share sheet sends a link (#59): the Android share target (`url`, `text`) and the
 * iPhone Shortcut (`url`). Shows My list with the new-wish sheet open on the link, which the form
 * looks up from the browser, through the rate-limited autofill, once it is on screen; the server
 * fetches nothing to render this page. Signed out, the proxy sends you to sign-in and back here.
 */
export default function AddPage({ searchParams }: PageProps<"/add">) {
  const params = searchParams.then((p) => ({ url: first(p.url), text: first(p.text) }));
  return (
    <MyListScreen
      share={params.then(sharedLink)}
      returnTo={params.then((p) => {
        const query = new URLSearchParams();
        if (p.url !== undefined) query.set("url", p.url);
        if (p.text !== undefined) query.set("text", p.text);
        const search = query.toString();
        return search ? `${ADD_PATH}?${search}` : ADD_PATH;
      })}
    />
  );
}
