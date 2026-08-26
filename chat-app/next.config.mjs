/** @type {import('next').NextConfig} */
const nextConfig = {
  // The app is embedded in an iframe on purica.com — allow framing from there only.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'self' https://purica.com https://*.purica.com https://*.myshopify.com",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
