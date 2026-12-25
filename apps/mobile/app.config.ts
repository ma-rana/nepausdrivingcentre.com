// One app for each school: SCHOOL names a folder in schools/. Without it, the test school is used.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExpoConfig } from "expo/config";

const folder = process.env.SCHOOL ?? "dev";
const base = join(__dirname, "schools", folder);
if (!existsSync(join(base, "school.json"))) throw new Error(`There is no schools/${folder}/school.json`);
const text = readFileSync(join(base, "school.json"), "utf8");
if (text.includes("FILL_IN")) throw new Error(`schools/${folder}/school.json still has FILL_IN values`);
if (process.env.EAS_BUILD && folder === "dev") throw new Error("Set SCHOOL for a store build");
const s = JSON.parse(text);
const picture = (name: string) => (existsSync(join(base, name)) ? `./schools/${folder}/${name}` : undefined);

const config: ExpoConfig = {
  owner: "topsolves", name: s.name, slug: s.slug, scheme: s.scheme, version: "0.1.0", orientation: "default", userInterfaceStyle: "automatic",
  icon: picture("icon.png"),
  ios: { bundleIdentifier: s.iosBundleId, supportsTablet: true, infoPlist: { ITSAppUsesNonExemptEncryption: false } },
  // The login is kept on this phone only, never in a cloud backup.
  android: { package: s.androidPackage, allowBackup: false },
  web: { bundler: "metro", output: "single" }, // for testing on a computer only
  plugins: ["expo-router", "expo-secure-store", "expo-notifications",
    ["expo-image-picker", { photosPermission: "Choose a photo of a sketch from your lesson.", cameraPermission: "Take a photo of a sketch from your lesson.", microphonePermission: false }]],
  extra: {
    school: s.school ?? { id: s.schoolId }, apiUrl: process.env.API_URL_FOR_APP ?? s.apiUrl, design: s.design, colours: s.colours,
    ...(s.easProjectId ? { eas: { projectId: s.easProjectId } } : {}),
  },
};
export default config;
