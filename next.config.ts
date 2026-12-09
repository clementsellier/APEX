import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Build autonome pour l'image Docker (hébergement hors Vercel).
  output: "standalone",
  cacheComponents: true,
  experimental: {
    // Import du référentiel UGA (GeoJSON IQVIA ≈ 12 Mo, jusqu’à 100 Mo) depuis le back-office.
    serverActions: { bodySizeLimit: "100mb" },
    proxyClientMaxBodySize: "100mb",
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);
