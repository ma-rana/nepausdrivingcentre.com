// The login lives in the phone's own protected storage (Keychain or Keystore).
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const KEY = "refresh";
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
// The browser version is for testing on a computer. It forgets the login when the tab closes.
const web = Platform.OS === "web";

export const readLogin = async () => (web ? sessionStorage.getItem(KEY) : SecureStore.getItemAsync(KEY, options));
export async function saveLogin(token: string | null) {
  if (web) return token ? sessionStorage.setItem(KEY, token) : sessionStorage.removeItem(KEY);
  return token ? SecureStore.setItemAsync(KEY, token, options) : SecureStore.deleteItemAsync(KEY, options);
}

// Booked lessons, kept for reading without signal. Only this app can read them, and logging out removes them.
const SAVED = "saved:";
export const saveCopy = (path: string, value: unknown) => AsyncStorage.setItem(SAVED + path, JSON.stringify(value));
export async function readCopy(path: string): Promise<unknown> {
  const text = await AsyncStorage.getItem(SAVED + path);
  return text ? JSON.parse(text) : null;
}
export async function removeCopies() {
  await AsyncStorage.multiRemove((await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(SAVED)));
}
// Lesson notes that were not sent yet. They stay when a login ends by itself, and only the same person can send them.
const DRAFT = "draft:";
export const saveDraft = (userId: string, id: string, value: unknown) => AsyncStorage.setItem(`${DRAFT}${userId}:${id}`, JSON.stringify(value));
export const removeDraft = (userId: string, id: string) => AsyncStorage.removeItem(`${DRAFT}${userId}:${id}`);
export async function readDrafts(userId: string): Promise<{ id: string; value: unknown }[]> {
  const start = `${DRAFT}${userId}:`, keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(start));
  return Promise.all(keys.map(async (k) => ({ id: k.slice(start.length), value: JSON.parse((await AsyncStorage.getItem(k)) ?? "null") as unknown })));
}
export async function findKeptLesson(id: string): Promise<unknown> {
  for (const key of await AsyncStorage.getAllKeys()) {
    if (!key.startsWith(SAVED) || !key.includes("/bookings")) continue;
    const { items } = JSON.parse((await AsyncStorage.getItem(key)) ?? "{}") as { items?: { id: string }[] };
    const found = items?.find((l) => l.id === id);
    if (found) return found;
  }
  return null;
}
