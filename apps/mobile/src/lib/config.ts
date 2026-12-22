import type { SchoolLocator } from "@lms/shared";
import Constants from "expo-constants";

interface Extra { school: SchoolLocator; apiUrl: string; colours: { primary: string; onPrimary: string; primaryDark: string; onPrimaryDark: string } }
const extra = Constants.expoConfig!.extra as Extra;

/** "auto" is for development: the API runs on the computer that serves the app. */
const computer = Constants.expoConfig?.hostUri?.split(":")[0] ?? "localhost";
export const config = { ...extra, name: Constants.expoConfig!.name, apiUrl: extra.apiUrl === "auto" ? `http://${computer}:4300` : extra.apiUrl };
