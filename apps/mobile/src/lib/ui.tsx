// Design parts. Screens use these and never test which school it is.
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useFocusEffect } from "expo-router";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View, type TextInputProps } from "react-native";
import { Refused, useOffline } from "./api";
import { config } from "./config";

export function useColours() {
  const dark = useColorScheme() === "dark", c = config.colours;
  return dark
    ? { page: "#14181f", card: "#1d232d", ink: "#eef1f6", soft: "#a4adbb", line: "#3f4a59", bad: "#ff9d96", main: c.primaryDark, onMain: c.onPrimaryDark }
    : { page: "#f5f6f8", card: "#ffffff", ink: "#1b2230", soft: "#5b6472", line: "#cfd5de", bad: "#a3211b", main: c.primary, onMain: c.onPrimary };
}
const s = StyleSheet.create({
  page: { padding: 16, gap: 12, width: "100%", maxWidth: 640, alignSelf: "center" },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 8 },
  button: { minHeight: 48, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  chip: { minHeight: 44, minWidth: 84, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
});

export function Screen({ children, refresh }: { children: ReactNode; refresh?: () => Promise<void> }) {
  const c = useColours(), offline = useOffline(), [busy, setBusy] = useState(false);
  const pull = refresh && (() => { setBusy(true); void refresh().finally(() => setBusy(false)); });
  return (
    <ScrollView style={{ backgroundColor: c.page }} contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      refreshControl={pull ? <RefreshControl refreshing={busy} onRefresh={pull} tintColor={c.main} /> : undefined}>
      {offline && <Card><T kind="strong">No connection</T><T>This was saved on your phone and may have changed.</T></Card>}
      {children}
    </ScrollView>
  );
}
export function T({ children, kind = "text" }: { children: ReactNode; kind?: "title" | "heading" | "text" | "soft" | "bad" | "strong" }) {
  const c = useColours();
  const size = { title: 26, heading: 18, text: 16, soft: 15, bad: 16, strong: 16 }[kind];
  return (
    <Text accessibilityRole={kind === "title" || kind === "heading" ? "header" : kind === "bad" ? "alert" : undefined}
      style={{ fontSize: size, lineHeight: size * 1.4, color: kind === "soft" ? c.soft : kind === "bad" ? c.bad : c.ink, fontWeight: kind === "text" || kind === "soft" ? "400" : "700" }}>{children}</Text>
  );
}
export function Card({ children, title }: { children: ReactNode; title?: string }) {
  const c = useColours();
  return <View style={[s.card, { backgroundColor: c.card, borderColor: c.line }]}>{title && <T kind="heading">{title}</T>}{children}</View>;
}
export const Row = ({ children }: { children: ReactNode }) => <View style={s.row}>{children}</View>;

/** Runs the work once, however often it is pressed. */
export function Button({ label, onPress, quiet, disabled }: { label: string; onPress: () => unknown; quiet?: boolean; disabled?: boolean }) {
  const c = useColours(), [busy, setBusy] = useState(false), off = busy || disabled;
  const press = async () => {
    setBusy(true);
    try { await onPress(); } finally { setBusy(false); }
  };
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: off, busy }} disabled={off} onPress={() => void press()}
      style={({ pressed }) => [s.button, { backgroundColor: quiet ? "transparent" : c.main, borderColor: quiet ? c.line : c.main, opacity: off ? 0.5 : pressed ? 0.8 : 1 }]}>
      <Text style={{ fontSize: 16, fontWeight: "700", textAlign: "center", color: quiet ? c.ink : c.onMain }}>{busy ? "Please wait…" : label}</Text>
    </Pressable>
  );
}
export function Input({ label, hint, ...p }: { label: string; hint?: string } & TextInputProps) {
  const c = useColours();
  return (
    <View style={{ gap: 4, flexGrow: 1 }}>
      <T kind="strong">{label}</T>
      <TextInput accessibilityLabel={label} placeholderTextColor={c.soft} {...p} style={[s.input, { color: c.ink, borderColor: c.line, backgroundColor: c.page }]} />
      {hint && <T kind="soft">{hint}</T>}
    </View>
  );
}
export function Choice<V extends string>({ label, options, value, onChange }: { label?: string; options: readonly { value: V; label: string }[]; value: V | null; onChange: (v: V) => void }) {
  const c = useColours();
  return (
    <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {label && <T kind="strong">{label}</T>}
      <View style={s.row}>{options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} onPress={() => onChange(o.value)}
            style={[s.chip, { borderColor: on ? c.main : c.line, backgroundColor: on ? c.main : "transparent" }]}>
            <Text style={{ fontSize: 16, color: on ? c.onMain : c.ink, fontWeight: on ? "700" : "400" }}>{o.label}</Text>
          </Pressable>
        );
      })}</View>
    </View>
  );
}

export const messageOf = (e: unknown) => (e instanceof Refused ? e.message : "Something went wrong. Please try again.");
/** Shows a refusal and never hides it. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    setError(null);
    try { await work(); } catch (e) { setError(messageOf(e)); }
  };
  return { run, setError, problem: error && <T kind="bad">{error}</T> };
}
/** Loads when the screen is shown, and again each time the person comes back to it. */
export function useLoad<D>(load: () => Promise<D>, deps: unknown[]) {
  const [data, setData] = useState<D | null>(null), [error, setError] = useState<string | null>(null);
  const newest = useRef(0);
  const again = useCallback(async () => {
    const mine = ++newest.current; // a slow older answer must not replace a newer one
    try {
      const answer = await load();
      if (mine === newest.current) { setData(answer); setError(null); }
    } catch (e) {
      if (mine === newest.current) setError(messageOf(e));
    }
  }, deps);
  useFocusEffect(useCallback(() => { void again(); }, [again]));
  return { data, error, again };
}
export function Loading({ error, again }: { error: string | null; again: () => unknown }) {
  const c = useColours();
  return (
    <View style={{ flex: 1, backgroundColor: c.page, justifyContent: "center", padding: 24, gap: 16 }}>
      {error ? <><T kind="bad">{error}</T><Button label="Try again" onPress={again} /></> : <ActivityIndicator size="large" color={c.main} accessibilityLabel="Loading" />}
    </View>
  );
}
