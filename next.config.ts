import type { NextConfig } from "next";

const configuredDevOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const storageHostname = (() => {
  const raw = process.env.STORAGE_PUBLIC_BASE_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).hostname;
  } catch {
    return null;
  }
})();

const remotePatterns: NonNullable<NextConfig["images"]>["remotePatterns"] = [
  { protocol: "https", hostname: "upload.wikimedia.org" },
  { protocol: "https", hostname: "store.is.autonavi.com" },
  { protocol: "https", hostname: "aos-cdn-image.amap.com" },
  { protocol: "https", hostname: "**.aliyuncs.com" },
  { protocol: "https", hostname: "**.myqcloud.com" },
  ...(storageHostname ? [{ protocol: "https" as const, hostname: storageHostname }] : []),
];

const cspDirectives = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://api.map.baidu.com https://*.bdimg.com https://*.map.bdimg.com",
  "style-src 'self' 'unsafe-inline' https://*.bdimg.com https://*.map.bdimg.com",
  `img-src 'self' data: blob: https://*.bdimg.com https://*.map.bdimg.com https://api.map.baidu.com https://store.is.autonavi.com https://aos-cdn-image.amap.com https://upload.wikimedia.org https://*.aliyuncs.com https://*.myqcloud.com${storageHostname ? ` https://${storageHostname}` : ""}`,
  "font-src 'self' data:",
  "connect-src 'self' ws: wss: https://api.map.baidu.com https://*.bdimg.com https://*.map.bdimg.com https://restapi.amap.com https://*.aliyuncs.com https://*.myqcloud.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns,
  },
  allowedDevOrigins: [
    ...new Set([
      ...configuredDevOrigins,
      "192.168.*.*",
      "10.*.*.*",
      "172.16.*.*",
      "172.17.*.*",
      "172.18.*.*",
      "172.19.*.*",
      "172.20.*.*",
      "172.21.*.*",
      "172.22.*.*",
      "172.23.*.*",
      "172.24.*.*",
      "172.25.*.*",
      "172.26.*.*",
      "172.27.*.*",
      "172.28.*.*",
      "172.29.*.*",
      "172.30.*.*",
      "172.31.*.*",
    ]),
  ],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=(self)",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          {
            key: "Content-Security-Policy",
            value: cspDirectives,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
