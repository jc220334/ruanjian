import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const ANDROID_DIR = path.join(ROOT, "android");
const BRIDGE_TS = path.join(ROOT, "lib", "android", "bridge.ts");
const BRIDGE_KT = path.join(
  ANDROID_DIR,
  "app",
  "src",
  "main",
  "java",
  "com",
  "wanderjournal",
  "app",
  "bridge",
  "WanderJsBridge.kt",
);
const MANIFEST_XML = path.join(
  ANDROID_DIR,
  "app",
  "src",
  "main",
  "AndroidManifest.xml",
);
const WEB_MANIFEST = path.join(ROOT, "public", "manifest.webmanifest");

const REQUIRED_ANDROID_FILES = [
  "android/settings.gradle.kts",
  "android/build.gradle.kts",
  "android/gradle.properties",
  "android/gradle/libs.versions.toml",
  "android/gradle/wrapper/gradle-wrapper.properties",
  "android/app/build.gradle.kts",
  "android/app/proguard-rules.pro",
  "android/app/src/main/AndroidManifest.xml",
  "android/app/src/main/java/com/wanderjournal/app/MainActivity.kt",
  "android/app/src/main/java/com/wanderjournal/app/data/AndroidPrefs.kt",
  "android/app/src/main/java/com/wanderjournal/app/bridge/WanderJsBridge.kt",
  "android/app/src/main/java/com/wanderjournal/app/share/ShareReceiverActivity.kt",
  "android/app/src/main/java/com/wanderjournal/app/widget/TripActionCardWidgetProvider.kt",
  "android/app/src/main/java/com/wanderjournal/app/sync/TripLiveAlertWorker.kt",
  "android/app/src/main/res/layout/activity_main.xml",
  "android/app/src/main/res/layout/widget_trip_action_card.xml",
  "android/app/src/main/res/xml/network_security_config.xml",
  "android/app/src/main/res/xml/file_paths.xml",
  "android/app/src/main/res/xml/trip_action_card_widget_info.xml",
  "android/app/src/main/res/values/strings.xml",
  "android/app/src/main/res/values/colors.xml",
  "android/app/src/main/res/values/themes.xml",
  "android/app/src/main/res/values-night/colors.xml",
  "android/app/src/main/res/values-night/themes.xml",
  "android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml",
];

function checkBinary(cmd, args = ["--version"]) {
  const res = spawnSync(cmd, args, { encoding: "utf8", shell: false });
  return {
    available: !res.error && res.status === 0,
    output: (res.stdout || res.stderr || "").trim().split(/\r?\n/)[0] || "",
  };
}

function doctor() {
  const java = checkBinary("java", ["-version"]);
  const gradle = checkBinary("gradle", ["-v"]);
  const adb = checkBinary("adb", ["version"]);
  const sdkDir =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk");
  const sdkExists = Boolean(sdkDir && fs.existsSync(sdkDir));

  console.log("[android:doctor] Environment check");
  console.log(`  java:        ${java.available ? java.output : "NOT FOUND"}`);
  console.log(`  gradle:      ${gradle.available ? gradle.output : "NOT FOUND (open android/ in Android Studio to sync Gradle wrapper)"}`);
  console.log(`  adb:         ${adb.available ? adb.output : "NOT FOUND"}`);
  console.log(`  ANDROID_SDK: ${sdkExists ? sdkDir : "NOT FOUND"}`);
  console.log(`  Project dir: ${fs.existsSync(ANDROID_DIR) ? "OK" : "MISSING"}`);
}

function parseTsBridgeMethods(source) {
  const match =
    /export const WANDER_ANDROID_BRIDGE_METHODS\s*=\s*\[([\s\S]*?)\]\s*as const/.exec(
      source,
    );
  if (!match) return [];
  return Array.from(match[1].matchAll(/"([a-zA-Z0-9_]+)"/g)).map((m) => m[1]);
}

function parseKtBridgeMethods(source) {
  return Array.from(
    source.matchAll(/@JavascriptInterface\s+fun\s+([a-zA-Z0-9_]+)\s*\(/g),
  ).map((m) => m[1]);
}

function verify() {
  const errors = [];

  for (const rel of REQUIRED_ANDROID_FILES) {
    if (!fs.existsSync(path.join(ROOT, rel))) {
      errors.push(`Missing required Android file: ${rel}`);
    }
  }

  if (fs.existsSync(BRIDGE_TS) && fs.existsSync(BRIDGE_KT)) {
    const tsMethods = parseTsBridgeMethods(fs.readFileSync(BRIDGE_TS, "utf8"));
    const ktMethods = parseKtBridgeMethods(fs.readFileSync(BRIDGE_KT, "utf8"));
    const tsSet = new Set(tsMethods);
    const ktSet = new Set(ktMethods);

    for (const m of tsMethods) {
      if (!ktSet.has(m)) {
        errors.push(`Bridge mismatch: "${m}" declared in lib/android/bridge.ts but missing in WanderJsBridge.kt`);
      }
    }
    for (const m of ktMethods) {
      if (!tsSet.has(m)) {
        errors.push(`Bridge mismatch: "${m}" annotated in WanderJsBridge.kt but missing in lib/android/bridge.ts`);
      }
    }
    console.log(
      `[android:verify] JS Bridge parity checked: ${tsMethods.length} TS / ${ktMethods.length} Kotlin methods`,
    );
  }

  if (fs.existsSync(MANIFEST_XML)) {
    const manifest = fs.readFileSync(MANIFEST_XML, "utf8");
    const checks = [
      ["MainActivity", ".MainActivity"],
      ["ShareReceiverActivity", ".share.ShareReceiverActivity"],
      ["ACTION_SEND intent", "android.intent.action.SEND"],
      ["TripActionCardWidgetProvider", ".widget.TripActionCardWidgetProvider"],
      ["APPWIDGET_UPDATE action", "android.appwidget.action.APPWIDGET_UPDATE"],
      ["FileProvider", "androidx.core.content.FileProvider"],
      ["wanderjournal scheme", 'android:scheme="wanderjournal"'],
    ];
    for (const [label, needle] of checks) {
      if (!manifest.includes(needle)) {
        errors.push(`AndroidManifest.xml missing ${label} (${needle})`);
      }
    }
  }

  if (fs.existsSync(WEB_MANIFEST)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(WEB_MANIFEST, "utf8"));
      if (parsed?.share_target?.action !== "/share-target") {
        errors.push(`public/manifest.webmanifest share_target.action must be "/share-target"`);
      }
    } catch (err) {
      errors.push(`Invalid JSON in public/manifest.webmanifest: ${err.message}`);
    }
  }

  if (errors.length > 0) {
    console.error("[android:verify] FAILED:");
    for (const e of errors) {
      console.error(`  - ${e}`);
    }
    process.exit(1);
  }

  console.log(
    `[android:verify] OK (${REQUIRED_ANDROID_FILES.length} files, manifest intents, bridge parity, and webmanifest verified)`,
  );
}

function buildDebug() {
  const gradlew = path.join(
    ANDROID_DIR,
    process.platform === "win32" ? "gradlew.bat" : "gradlew",
  );
  if (fs.existsSync(gradlew)) {
    const res = spawnSync(gradlew, ["assembleDebug"], {
      cwd: ANDROID_DIR,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    process.exit(res.status ?? 1);
  }

  const gradle = checkBinary("gradle", ["-v"]);
  if (gradle.available) {
    const res = spawnSync("gradle", ["assembleDebug"], {
      cwd: ANDROID_DIR,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    process.exit(res.status ?? 1);
  }

  console.error(
    "[android:build:debug] Gradle / JDK / Android SDK not installed in this environment.",
  );
  console.error(
    "Open the android/ directory in Android Studio (Ladybug+ / JDK 17 + API 35) to sync and build the Debug APK.",
  );
  process.exit(2);
}

const command = process.argv[2] || "verify";
if (command === "doctor") doctor();
else if (command === "verify") verify();
else if (command === "build-debug") buildDebug();
else {
  console.error(`Unknown command: ${command}. Use doctor | verify | build-debug`);
  process.exit(1);
}
