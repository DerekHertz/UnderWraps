import Link from "next/link";
import { ACCOUNT_PATH } from "@/account/paths";
import { SHOPPING_PATH } from "@/claims/paths";
import { APP_NAME } from "@/config/app";
import { MY_LIST_PATH } from "@/lists/paths";
import { Mark } from "../cloth/Mark";
import { PersonBundle } from "../cloth/PersonBundle";
import { Icon, type IconName } from "../icons";
import { DaysToChristmas } from "../winter/DaysToChristmas";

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
 * Without `viewer` it is the bar as it is before the session is read (src/app/SignedInHeader.tsx):
 * the same links and the same current one, with the account disc empty until the viewer's bundle
 * fills it. Its size is fixed, so nothing moves when it does.
 */
export function AppBar({
  current,
  viewer,
  hrefs = {},
}: {
  current?: Destination;
  /** Who is signed in; the account link names them. `clothKey` picks their cloth (a member id). */
  viewer?: { name: string; clothKey: string };
  /** Other addresses for some destinations (the /dev gallery points them at its own examples). */
  hrefs?: Partial<Record<Destination, string>>;
}) {
  const items = DESTINATIONS.map((d) => ({ ...d, href: hrefs[d.key] ?? d.href }));
  const here = (key: Destination) => (key === current ? ("page" as const) : undefined);
  const account = items[3];
  const signedInAs = viewer && `Signed in as ${viewer.name}`;
  return (
    <header className="appbar">
      <div className="appbar-in">
        <Link href={items[0].href} className="brand">
          <Mark />
          <span>{APP_NAME}</span>
        </Link>
        <nav aria-label="Main" className="desk-nav">
          {items.slice(0, 3).map((d) => (
            <Link key={d.key} href={d.href} aria-current={here(d.key)}>
              {d.label}
            </Link>
          ))}
        </nav>
        <DaysToChristmas className="days" />
        <Link
          href={account.href}
          aria-label={account.label}
          title={signedInAs}
          aria-current={here("account")}
          className="me"
        >
          {viewer && <PersonBundle memberId={viewer.clothKey} size={34} />}
        </Link>
      </div>
      <nav aria-label="Main" className="tabs">
        {items.map((d) => (
          <Link
            key={d.key}
            href={d.href}
            aria-current={here(d.key)}
            title={d.key === "account" ? signedInAs : undefined}
          >
            <Icon name={d.icon} size={22} strokeWidth={1.7} />
            <span>{d.label}</span>
          </Link>
        ))}
      </nav>
    </header>
  );
}
