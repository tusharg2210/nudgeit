import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Devanagari, Noto_Sans_Tamil } from "next/font/google";
import { Toaster } from "@/components/toast";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const devanagari = Noto_Sans_Devanagari({ variable: "--font-devanagari", subsets: ["devanagari"], weight: ["400", "500", "600"] });
const tamil = Noto_Sans_Tamil({ variable: "--font-tamil", subsets: ["tamil"], weight: ["400", "500", "600"] });

const SITE = process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL ?? "http://localhost:3000";
const DESCRIPTION = "Rescue failed COD deliveries on chat, in the customer's language, and write the outcome back to the TMS exactly once.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "nudgeit · NDR rescue for Dellivery", template: "%s · nudgeit" },
  description: DESCRIPTION,
  applicationName: "nudgeit",
  openGraph: { type: "website", siteName: "nudgeit", title: "nudgeit · Rescue failed COD deliveries on chat", description: DESCRIPTION, url: "/" },
  twitter: { card: "summary_large_image", title: "nudgeit · Rescue failed COD deliveries on chat", description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0f766e" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1120" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${devanagari.variable} ${tamil.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full bg-surface text-slate-900">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
