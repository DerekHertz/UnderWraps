import Link from "next/link";
import type { ReactNode } from "react";
import { ACCOUNT_PATH } from "@/account/paths";
import { SHOPPING_PATH } from "@/claims/paths";
import { APP_NAME } from "@/config/app";
import { MY_LIST_PATH } from "@/lists/paths";
import { Mark } from "../cloth/Mark";
import { PersonBundle } from "../cloth/PersonBundle";
import { Icon, type IconName } from "../icons";
import { DaysToChristmas } from "../winter/DaysToChristmas";
import { NavOwner } from "./NavOwner";
import { AccountLink, SignedInAsScope, SignedInAsText } from "./SignedInAs";

/** The four places every page is one tap from. */
export type Destination = "family" | "my-list" | "shopping" | "account";

const DESTINATIONS: { key: Destination; label: string; href: string; icon: IconName }[] = [
  { key: "family", label: "Family", href: "/", icon: "family" },
  { key: "my-list", label: "My list", href: MY_LIST_PATH, icon: "list" },
  { key: "shopping", label: "Shopping", href: SHOPPING_PATH, icon: "bag" },
  { key: "account", label: "Account", href: ACCOUNT_PATH, icon: "user" },
];

/**
 * The brand bar, in white over the page's cloth header: the mark and wordmark, then on desktop
 * (900px and up) links to Family, My list and Shopping and the viewer's bundle for Account. Below
 * 900px the same four destinations are a fixed tab bar along the bottom, the current one in berry.
 * Both are in this one header (the page's banner), and CSS shows one or the other.
 *
 * Every page lays it over the top of its band (src/ui/shell/Band.tsx), which leaves room for it.
 *
 * The links are the same whoever is signed in, so the bar is in every page's static shell
 * (src/app/SignedInHeader.tsx). Only `me`, the viewer's bundle and "Signed in as", streams in, over
 * the account disc: the links stay the same elements when it does, so a press or focus on one
 * survives (#94). The disc's size is fixed, so nothing moves either. Until React owns the page, a
 * click on any of them waits for it instead of loading a whole page (./navGuard.ts).
 */
export function AppBar({
  current,
  viewer,
  me,
  hrefs = {},
}: {
  current?: Destination;
  /** Who is signed in; the account link names them. `clothKey` picks their cloth (a member id). */
  viewer?: Viewer;
  /** In place of `viewer`: what fills the account disc, a <ViewerBadge> that streams in. */
  me?: ReactNode;
  /** Other addresses for some destinations (the /dev gallery points them at its own examples). */
  hrefs?: Partial<Record<Destination, string>>;
}) {
  const items = DESTINATIONS.map((d) => ({ ...d, href: hrefs[d.key] ?? d.href }));
  const here = (key: Destination) => (key === current ? ("page" as const) : undefined);
  const account = items[3];
  return (
    <header className="appbar" data-nav-guard="">
      <NavOwner />
      <SignedInAsScope>
        <div className="appbar-in">
          <Link href={items[0].href} className="brand" data-tab="">
            <Mark />
            <span>{APP_NAME}</span>
          </Link>
          <nav aria-label="Main" className="desk-nav">
            {items.slice(0, 3).map((d) => (
              <Link key={d.key} href={d.href} aria-current={here(d.key)} data-tab="">
                {d.label}
              </Link>
            ))}
          </nav>
          <DaysToChristmas className="days" />
          {/* The disc and the viewer share one grid cell, so the bundle sits dead centre (#96). */}
          <span className="me-slot">
            <AccountLink
              href={account.href}
              aria-label={account.label}
              aria-current={here("account")}
              className="me"
              data-tab=""
            />
            {/* Over the disc, not in it: a link's children that wait for data hold up a client
                navigation into the shell (#94). Taps go through it to the link. */}
            <span className="me-viewer">{me ?? (viewer && <ViewerBadge {...viewer} />)}</span>
          </span>
        </div>
        <nav aria-label="Main" className="tabs">
          {items.map((d) => {
            const TabLink = d.key === "account" ? AccountLink : Link;
            return (
              <TabLink key={d.key} href={d.href} aria-current={here(d.key)} data-tab="">
                <Icon name={d.icon} size={22} strokeWidth={1.7} />
                <span>{d.label}</span>
              </TabLink>
            );
          })}
        </nav>
      </SignedInAsScope>
    </header>
  );
}

export type Viewer = { name: string; clothKey: string };

/** The viewer in the account disc: their bundle, and who is signed in (both account links say it). */
export function ViewerBadge({ name, clothKey }: Viewer) {
  const signedInAs = `Signed in as ${name}`;
  return (
    <>
      <PersonBundle memberId={clothKey} size={34} />
      <SignedInAsText>{signedInAs}</SignedInAsText>
    </>
  );
}
