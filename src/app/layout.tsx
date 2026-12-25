import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "HomeSync", template: "%s · HomeSync" },
  description: "Shared expenses, groceries, bills and household work in one place.",
  applicationName: "HomeSync",
  appleWebApp: { capable: true, title: "HomeSync", statusBarStyle: "default" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#f7f7f3", width: "device-width", initialScale: 1, viewportFit: "cover" };

// Every page is private and live, and the CSP nonce is new on each request.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${geist.variable} h-full antialiased`}>
      <body className="min-h-full">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
