import { apiSuccess } from "@/lib/api-response";
import { isDatabaseMode } from "@/lib/db-services/trip-service";

export const dynamic = "force-dynamic";

export async function GET() {
  const packageName =
    process.env.ANDROID_PACKAGE_NAME?.trim() || "com.wanderjournal.app";

  return apiSuccess({
    packageName,
    appName: "漫游志",
    versionName: "1.0.0",
    minVersionCode: 1,
    deepLinkScheme: "wanderjournal",
    shareTargetPath: "/share-target",
    capabilities: {
      nativeBridgeVersion: "1.0",
      shareTarget: true,
      actionCardWidget: true,
      liveAlertWorker: true,
      lowSensitivityTts: true,
      offlineSnapshot: true,
      colorOsCalendarSync: true,
    },
    databaseMode: isDatabaseMode(),
    serverTime: new Date().toISOString(),
  });
}
