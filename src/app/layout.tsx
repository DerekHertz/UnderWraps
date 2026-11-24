import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible, Young_Serif } from "next/font/google";
import { APP_NAME } from "@/config/app";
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

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Wishlists for the whole family, no duplicate gifts.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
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
