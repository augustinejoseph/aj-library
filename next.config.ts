import "./config/load-env.mjs";

const config = {
  distDir: process.env.LIBRARY_TEST_DIST_DIR || ".next",
  typescript: {
    tsconfigPath: process.env.LIBRARY_TEST_DIST_DIR
      ? "tsconfig.extraction-check.json"
      : "tsconfig.json",
  },
  transpilePackages: ["@ajoseph/app-launcher"],
  async rewrites() {
    return process.env.NODE_ENV === "development"
      ? [{ source: "/api/extract", destination: "/api/local-extract" }]
      : [];
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/api/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};
export default config;
