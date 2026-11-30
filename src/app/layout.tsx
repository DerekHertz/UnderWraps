import type { Metadata, Viewport } from "next";
import { Albert_Sans, Kaisei_Opti } from "next/font/google";
import { APP_DESCRIPTION, APP_NAME } from "@/config/app";
import { NavTiming } from "@/perf/NavTiming";
import { BundleSprite } from "@/ui/cloth/PersonBundle";
import { NAV_GUARD_SCRIPT } from "@/ui/shell/navGuard";
import { WINTER } from "@/ui/winter/winter";
import "./globals.css";

// Display: names only (page and section titles, the wordmark, prices in an opened wish). Body:
// every working job. DESIGN.md "Typography".
const kaiseiOpti = Kaisei_Opti({
  weight: ["700"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-kaisei-opti",
});
const albertSans = Albert_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-albert-sans",
});

// Pages set their own title ("My list"); the template adds the name. Icons come from the files
// next to this layout (favicon.ico, icon.svg, apple-icon.png), written by `pnpm brand:icons`.
export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: APP_DESCRIPTION,
  applicationName: APP_NAME,
  // The label under the icon on an iPhone home screen.
  appleWebApp: { title: APP_NAME },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // The browser's own chrome is the night sky every page's header starts from.
  themeColor: "#131a3d",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-season is the winter layer's one switch (src/ui/winter/winter.ts). The /dev pages can
    // override it before paint with <SeasonScript>.
    <html
      lang="en"
      data-season={WINTER ? "xmas" : "off"}
      className={`${kaiseiOpti.variable} ${albertSans.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Before any of the page: holds a click on the app bar until React owns it (#94). */}
        <script dangerouslySetInnerHTML={{ __html: NAV_GUARD_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <BundleSprite />
        {children}
        {/* Off unless opened with ?navtiming=1: a tap timing readout for checking #89 on a phone. */}
        <NavTiming />
      </body>
    </html>
  );
}
