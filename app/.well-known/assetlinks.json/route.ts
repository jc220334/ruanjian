export const dynamic = "force-dynamic";

const DEBUG_PLACEHOLDER_FINGERPRINT =
  "00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00";

export async function GET() {
  const packageName =
    process.env.ANDROID_PACKAGE_NAME?.trim() || "com.wanderjournal.app";
  const configured = (process.env.ANDROID_APP_SHA256_CERT_FINGERPRINTS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  const sha256CertFingerprints =
    configured.length > 0 ? configured : [DEBUG_PLACEHOLDER_FINGERPRINT];

  const payload = [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: packageName,
        sha256_cert_fingerprints: sha256CertFingerprints,
      },
    },
  ];

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
