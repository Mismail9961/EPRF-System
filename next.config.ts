import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["@prisma/client", "exceljs", "@react-pdf/renderer"],
  // pdfkit loads its built-in fonts (Helvetica…) by a path the file tracer
  // cannot see, so on Vercel every PDF failed with "Cannot find module
  // './standard-fonts/Helvetica.cjs'". Ship them with every function: PDFs are
  // made by API routes and by actions that email them.
  outputFileTracingIncludes: { "/**": ["./node_modules/pdfkit/js/standard-fonts/**"] },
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
  // Browser hardening on every response: no framing (clickjacking), no MIME
  // sniffing, no full URLs leaked to other sites, no camera/mic/location.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  // The platform console moved to Ledgerly Admin (PLAN.md D45).
  async redirects() {
    return [
      { source: "/platform", destination: "/admin/companies", permanent: true },
      { source: "/platform/companies/:id", destination: "/admin/companies/:id", permanent: true },
    ];
  },
  typescript: { ignoreBuildErrors: false },
  eslint: { ignoreDuringBuilds: false },
};

export default nextConfig;
