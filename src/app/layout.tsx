import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible, Young_Serif } from "next/font/google";
import { BRAND } from "@/brand/mark";
import { APP_DESCRIPTION, APP_NAME } from "@/config/app";
import "./globals.css";

// Display: headings, prices, the wordmark and initials. Body: everything else, picked for legibility.
const youngSerif = Young_Serif({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  variable: "--font-young-serif",
});
const atkinson = Atkinson_Hyperlegible({
  weight: ["400", "700"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-atkinson",
});

// Pages set their own title ("My list"); the template adds the name. Icons come from the files
// next to this layout (favicon.ico, icon.svg, apple-icon.png), written by `pnpm brand:assets`.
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
  // The browser bar and the installed app's status bar take the page's oat, so the header runs on.
  themeColor: BRAND.bg,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-season is set before paint by <SeasonScript> on pages that use the Christmas layer.
    <html
      lang="en"
      data-season="off"
      className={`${youngSerif.variable} ${atkinson.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
