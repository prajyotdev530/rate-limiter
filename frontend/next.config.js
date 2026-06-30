/** @type {import('next').NextConfig} */
const nextConfig = {
  // Standalone output: produces a minimal server bundle for Docker
  output: "standalone",

  // Allow the backend URL to be set at build time via ARG in Dockerfile
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
  },
  // Proxy /api/* to the Go backend during development to avoid CORS issues
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080"}/api/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;
