import Link from "next/link";
import type { ReactNode } from "react";
import { APP_NAME } from "@/config/app";
import type { Cloth } from "./cloth/cloth";
import { Mark } from "./cloth/Mark";
import { PersonBundle } from "./cloth/PersonBundle";
import { cx } from "./cx";

// The heap from mockups/under-wraps-r2/signin.html: [cloth, size px, left %, bottom %].
const HEAP: [Cloth, number, number, number][] = [
  [{ pattern: "seigaiha", dye: "beni" }, 148, 8, 0],
  [{ pattern: "tatewaku", dye: "sumi" }, 118, 31, 14],
  [{ pattern: "kanoko", dye: "fuji" }, 104, 55, 0],
  [{ pattern: "shima", dye: "karashi" }, 132, 71, 10],
  [{ pattern: "uroko", dye: "matsu" }, 96, -2, 30],
  [{ pattern: "ichimatsu", dye: "nando" }, 110, 20, 44],
  [{ pattern: "shippo", dye: "azuki" }, 124, 44, 38],
  [{ pattern: "kanoko", dye: "kaki" }, 92, 68, 52],
];

/**
 * The welcome screens (sign-in, join, start your family, not found): the night sky with the winter
 * layer's snow, the words on one side and a heap of tied bundles on the other (below them on a
 * phone), from mockups/under-wraps-r2/signin.html. `underBar` leaves room for the brand bar when
 * the page has one.
 */
export function WelcomeLayout({
  underBar = false,
  children,
}: {
  underBar?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="door band band-sky">
      <div aria-hidden="true" className="snow xmas" />
      <div className={cx("door-in", underBar && "door-under-bar")}>
        <div className="door-words">{children}</div>
        <div className="heap" aria-hidden="true">
          {HEAP.map(([cloth, size, left, bottom]) => (
            <span
              key={`${cloth.pattern}-${cloth.dye}`}
              style={{ width: size, left: `${left}%`, bottom: `${bottom}%` }}
            >
              <PersonBundle cloth={cloth} size={size} />
            </span>
          ))}
        </div>
      </div>
    </main>
  );
}

const LOCKUP =
  "inline-flex min-h-11 items-center gap-2.5 font-display text-[24px] leading-none font-bold tracking-[0.005em] no-underline";

/**
 * The mark and wordmark, large, at the top of a welcome screen without a brand bar: a link home,
 * or (`link={false}`, on sign-in, where home leads back) plain text. Never the page's heading.
 */
export function BrandLockup({ link = true }: { link?: boolean }) {
  const lockup = (
    <>
      <Mark size={36} />
      {APP_NAME}
    </>
  );
  return link ? (
    <Link href="/" className={LOCKUP}>
      {lockup}
    </Link>
  ) : (
    <p className={cx(LOCKUP, "m-0")}>{lockup}</p>
  );
}

/** A welcome screen's title: the sign-in pitch's size, under the lockup. */
export const WELCOME_TITLE =
  "mt-[26px] max-w-[15em] text-[clamp(30px,4.2vw,50px)] leading-[1.08] text-balance";

/** The line under a welcome screen's title. */
export const WELCOME_LEAD = "mt-3.5 max-w-[34ch] text-lead opacity-90";
