import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { APP_NAME } from "@/config/app";
import { requestOrigin } from "@/config/origin";
import { ADD_PATH, MY_LIST_IMPORT_PATH } from "@/drafts/paths";
import { Card } from "@/ui/Card";
import { PanelLoading } from "@/ui/Skeleton";
import { SignedInHeader } from "../../SignedInHeader";
import { Band, SnowSheet } from "@/ui/shell/Band";

export const metadata: Metadata = { title: { absolute: `Share links to ${APP_NAME}` } };

const SHORTCUT_NAME = `Add to ${APP_NAME}`;

/**
 * How to send a link from a phone's share sheet straight into the new-wish sheet (#59). Android:
 * install the app and it is a share target (src/app/manifest.ts). iPhone: Safari has no web share
 * target, so a Shortcut opens `<this site>/add?url=<the link>`.
 */
export default function ShareHelpPage() {
  return (
    <>
      <Suspense>
        <SignedInHeader />
      </Suspense>
      <main>
        <Band back={{ href: MY_LIST_IMPORT_PATH, label: "Add wishes from links" }}>
          <div className="band-row">
            <div className="min-w-0">
              <h1>Send links from your phone</h1>
              <p className="band-sub max-w-[56ch]">
                Found something in a store&apos;s app or in Safari? Share it to {APP_NAME} and it
                opens a new wish with the link filled in. Add a note, mark it a top wish, and save.
              </p>
            </div>
          </div>
        </Band>
        <SnowSheet className="grid gap-[30px] [&>*]:max-w-[760px]">
          <Suspense
            fallback={
              <PanelLoading label="Loading the steps" className="h-96 w-full rounded-panel" />
            }
          >
            <Steps />
          </Suspense>
        </SnowSheet>
      </main>
    </>
  );
}

async function Steps() {
  const addUrl = `${await requestOrigin()}${ADD_PATH}?url=`;
  return (
    <>
      <Card role="region" className={PANEL} aria-labelledby="iphone">
        <h2 id="iphone" className="font-display text-section">
          iPhone and iPad
        </h2>
        <p className={PROSE}>
          Safari can&apos;t add a web app to the share sheet, so a Shortcut does it. Set it up once
          in the Shortcuts app:
        </p>
        {/* role="list" keeps the numbering announced in Safari, which drops it with list-style. */}
        <ol role="list" className={STEPS}>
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
              className="mt-2 block rounded-control border-[1.5px] border-line bg-ground px-3 py-2.5 font-mono text-[15px] break-all select-all"
            >
              {addUrl}
            </code>
          </Step>
          <Step>
            Add the action <b>Open URLs</b>, with the <b>Text</b> from the step before. Tap{" "}
            <b>Done</b>.
          </Step>
        </ol>
        <p className={PROSE}>
          Now, in Safari or a store&apos;s app, tap <b>Share</b> and choose <b>{SHORTCUT_NAME}</b>.
          The first time, Shortcuts asks to open this site: allow it.
        </p>
      </Card>

      <Card role="region" className={PANEL} aria-labelledby="android">
        <h2 id="android" className="font-display text-section">
          Android
        </h2>
        <ol role="list" className={STEPS}>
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

      <Card className={PANEL}>
        <h2 className="font-display text-section">Lots of links at once?</h2>
        <p className={PROSE}>
          Keep a list in a doc or a note? Copy the whole thing and paste it into{" "}
          <Link
            href={MY_LIST_IMPORT_PATH}
            className="inline-flex min-h-11 items-center font-semibold text-ink underline"
          >
            Add wishes from links
          </Link>
          .
        </p>
      </Card>
    </>
  );
}

// Plain and roomy, for every age at the table: 17px text, numbered steps with room between them.
const PANEL = "grid gap-4 p-[18px] laptop:p-7";
const PROSE = "text-[17px] leading-[1.55]";
const STEPS = "grid gap-4 [counter-reset:step]";

/** A numbered step: its number in a night-ink disc, then the words. */
function Step({ children }: { children: ReactNode }) {
  return (
    <li className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-3 text-[17px] leading-[1.55] [counter-increment:step] before:mt-px before:grid before:size-8 before:place-items-center before:rounded-full before:bg-primary before:text-[15px] before:font-semibold before:text-on-primary before:content-[counter(step)]">
      <div className="min-w-0">{children}</div>
    </li>
  );
}
