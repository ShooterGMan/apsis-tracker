import type { Metadata, Viewport } from "next";
import { Familjen_Grotesk, Figtree } from "next/font/google";
import "./globals.css";

const heading = Familjen_Grotesk({ variable: "--font-heading", subsets: ["latin"] });
const body = Figtree({ variable: "--font-body", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Apsis Tracker", template: "%s · Apsis Tracker" },
  description: "Keep your vibe-coded projects from drifting away.",
  appleWebApp: { capable: true, title: "Apsis", statusBarStyle: "default" },
  // Apsis has its own dark theme. Without this, the Dark Reader extension repaints it and hides parts of the orbit.
  other: { "darkreader-lock": "true" },
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef1f6" },
    { media: "(prefers-color-scheme: dark)", color: "#0c1420" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable} antialiased`}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
