import type { Metadata, Viewport } from "next";
import { Instrument_Serif, Inter_Tight, JetBrains_Mono } from "next/font/google";
import { BucketProvider } from "@/components/bucket/BucketProvider";
import { SITE_URL } from "@/lib/config";
import "./globals.css";

/** Google Search Console meta-tag verification, set in Vercel once the property is claimed. */
const GOOGLE_VERIFICATION = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION;

const interTight = Inter_Tight({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-inter-tight", display: "swap" });
const instrument = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-instrument", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "600"], variable: "--font-mono-face", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "R1VLE · Infrastructure behind the invisible", template: "%s · R1VLE" },
  description: "R1VLE builds the invisible layer: cybersecurity, fintech & AI engineering, and cinematic creative. Order, pay 50% to start, and track your project live.",
  openGraph: { title: "R1VLE", description: "Security · Intelligence · Creative Studio", type: "website", url: SITE_URL, siteName: "R1VLE" },
  ...(GOOGLE_VERIFICATION ? { verification: { google: GOOGLE_VERIFICATION } } : {}),
};

export const viewport: Viewport = { themeColor: "#0e0f11", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${interTight.variable} ${instrument.variable} ${mono.variable}`}>
      <body><BucketProvider>{children}</BucketProvider></body>
    </html>
  );
}
