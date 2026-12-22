// The login lives in the phone's own protected storage (Keychain or Keystore).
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
