import type { Metadata } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/noto-sans-kannada";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import { DemoProvider } from "../src/components/demo-provider";
import { AuthProvider } from "../src/components/auth";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: "Bengaluru Smart Waste | Mahadevapura Pilot",
  description: "Explainable citizen-to-cleanup waste operations for Bengaluru.",
  icons: { icon: "/favicon.svg" },
  openGraph: {
    title: "Bengaluru Smart Waste",
    description: "From citizen signal to verified cleanup.",
    type: "website",
    images: [
      {
        url: "/mahadevapura.webp",
        width: 2021,
        height: 778,
        alt: "Bengaluru Smart Waste collection truck illustration",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Bengaluru Smart Waste",
    description: "From citizen signal to verified cleanup.",
    images: ["/mahadevapura.webp"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <DemoProvider>{children}</DemoProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
