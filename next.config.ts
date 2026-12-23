import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["@prisma/client", "exceljs", "@react-pdf/renderer"],
  experimental: {
    // Going back to a page seen in the last 30 seconds is instant. Every change
    // made in this browser calls router.refresh(), which empties this cache.
    staleTimes: { dynamic: 30, static: 30 },
    optimizePackageImports: ["lucide-react", "recharts", "date-fns"],
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.public.blob.vercel-storage.com" },
    ],
  },
  typescript: { ignoreBuildErrors: false },
  eslint: { ignoreDuringBuilds: false },
};

export default nextConfig;
