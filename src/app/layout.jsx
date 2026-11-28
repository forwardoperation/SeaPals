import "../styles/globals.css";
import SiteFrame from "@/components/layout/SiteFrame";
import oceanStyles from "@/components/layout/OceanBackground.module.css";
import GoogleAnalytics from "@/components/analytics/GoogleAnalytics";
import { CANONICAL_SITE_ORIGIN } from "@/lib/siteIdentity.mjs";

export const metadata = {
  metadataBase: new URL(CANONICAL_SITE_ORIGIN),
  title: "SeaRealm Trading Card Game",
  description:
    "A fast, face-to-face marine-life strategy game for families who want fun, learning, and a clear Christian worldview.",
  openGraph: {
    title: "SeaRealm Trading Card Game",
    description:
      "Discover real ocean creatures, build your ecosystem, and bring SeaRealm to the table.",
    type: "website",
    images: [
      {
        url: "/og-searealm-2026-10-v2.png",
        width: 1200,
        height: 630,
        alt: "SeaRealm Trading Card Game logo above full-art Reef Manta Ray, Humpback Whale, and Great White cards.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "SeaRealm Trading Card Game",
    description:
      "Discover real ocean creatures, build your ecosystem, and bring SeaRealm to the table.",
    images: ["/og-searealm-2026-10-v2.png"],
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={`${oceanStyles.site} text-slate-800`}>
        <SiteFrame>{children}</SiteFrame>
        <GoogleAnalytics />
      </body>
    </html>
  );
}
