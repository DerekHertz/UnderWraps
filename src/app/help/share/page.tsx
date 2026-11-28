import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { APP_NAME } from "@/config/app";
import { requestOrigin } from "@/config/origin";
import { ADD_PATH, MY_LIST_IMPORT_PATH } from "@/drafts/paths";
import { MY_LIST_PATH } from "@/lists/paths";
import { Card } from "@/ui/Card";
import { Icon } from "@/ui/icons";
import { Skeleton } from "@/ui/Skeleton";
import { SignedInHeader } from "../../SignedInHeader";

export const metadata: Metadata = { title: { absolute: `Share links to ${APP_NAME}` } };

const NAV = [
  { href: "/", label: "Family" },
  { href: MY_LIST_PATH, label: "My list" },
];

const SHORTCUT_NAME = `Add to ${APP_NAME}`;

/**
 * How to send a link from a phone's share sheet straight into the new-wish sheet (#59). Android:
 * install the app and it is a share target (src/app/manifest.ts). iPhone: Safari has no web share
 * target, so a Shortcut opens `<this site>/add?url=<the link>`.
 */
export default function ShareHelpPage() {
  return (
    <>
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader nav={NAV} />
      </Suspense>
      <main className="mx-auto grid w-full max-w-[760px] gap-6 px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24">
        <Link
          href={MY_LIST_IMPORT_PATH}
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 font-bold text-ink-2 no-underline"
        >
          <Icon name="back" />
          <span>Add wishes from links</span>
        </Link>
        <section>
          <h1>Send links from your phone</h1>
          <p className="mt-1 text-lead text-ink-2">
            Found something in a store&apos;s app or in Safari? Share it to {APP_NAME} and it opens
            a new wish with the link filled in. Add a note, mark it a top wish, and save.
          </p>
        </section>
        <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
          <Steps />
        </Suspense>
      </main>
    </>
  );
}

async function Steps() {
  const addUrl = `${await requestOrigin()}${ADD_PATH}?url=`;
  return (
    <>
      <Card className="grid gap-3 p-[18px] laptop:p-6" aria-labelledby="iphone">
        <h2 id="iphone" className="font-display text-section">
          iPhone and iPad
        </h2>
        <p className="text-ink-2">
          Safari can&apos;t add a web app to the share sheet, so a Shortcut does it. Set it up once
          in the Shortcuts app:
        </p>
        <ol className="grid list-decimal gap-2.5 pl-6">
          <Step>
            Open <b>Shortcuts</b>, tap <b>+</b> to make a new shortcut, and name it{" "}
            <b>{SHORTCUT_NAME}</b>.
          </Step>
          <Step>
            Tap the <b>ⓘ</b> (details) button and turn on <b>Show in Share Sheet</b>. Under{" "}
            <b>Receive</b>, choose only <b>URLs</b> (and <b>Safari web pages</b>), then go back.
          </Step>
          <Step>
            Add the action <b>URL Encode</b>. Its input should be <b>Shortcut Input</b>.
          </Step>
          <Step>
            Add the action <b>Text</b> and type this, then put the <b>URL Encoded Text</b> variable
            straight after it, with no space:
            <code
              data-testid="shortcut-url"
              className="mt-1.5 block rounded-md bg-cobalt-pale px-3 py-2 font-mono text-label break-all select-all"
            >
              {addUrl}
            </code>
          </Step>
          <Step>
            Add the action <b>Open URLs</b>, with the <b>Text</b> from the step before. Tap{" "}
            <b>Done</b>.
          </Step>
        </ol>
        <p className="text-ink-2">
          Now, in Safari or a store&apos;s app, tap <b>Share</b> and choose <b>{SHORTCUT_NAME}</b>.
          The first time, Shortcuts asks to open this site: allow it.
        </p>
      </Card>

      <Card className="grid gap-3 p-[18px] laptop:p-6" aria-labelledby="android">
        <h2 id="android" className="font-display text-section">
          Android
        </h2>
        <ol className="grid list-decimal gap-2.5 pl-6">
          <Step>
            Open {APP_NAME} in Chrome, tap the <b>⋮</b> menu, and choose <b>Install app</b> (or{" "}
            <b>Add to Home screen</b>).
          </Step>
          <Step>
            In any app, tap <b>Share</b> and choose <b>{APP_NAME}</b>. If you don&apos;t see it,
            look under <b>More</b>.
          </Step>
        </ol>
      </Card>

      <Card className="grid gap-2 p-[18px] laptop:p-6">
        <h2 className="font-display text-section">Lots of links at once?</h2>
        <p className="text-ink-2">
          Keep a list in a doc or a note? Copy the whole thing and paste it into{" "}
          <Link href={MY_LIST_IMPORT_PATH} className="font-bold text-cobalt">
            Add wishes from links
          </Link>
          .
        </p>
      </Card>
    </>
  );
}

function Step({ children }: { children: ReactNode }) {
  return <li className="pl-1">{children}</li>;
}
