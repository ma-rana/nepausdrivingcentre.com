// Design parts. Screens use these and never test which school it is.
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useFocusEffect } from "expo-router";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View, type TextInputProps } from "react-native";
import { Refused, useOffline } from "./api";
import { config } from "./config";

export function useColours() {
  const dark = useColorScheme() === "dark", c = config.colours;
  return dark
    ? { page: "#10141c", card: "#181e29", ink: "#edf0f7", soft: "#a5afc2", line: "#2b3444", edge: "#67738a", tint: "#1f2836", good: "#7fdba6", goodBack: "#12331f", warn: "#ffcf7a", warnBack: "#3a2a0b", bad: "#ff9d96", badBack: "#42191a", main: c.primaryDark, onMain: c.onPrimaryDark }
    : { page: "#f6f7fa", card: "#ffffff", ink: "#141b2b", soft: "#586175", line: "#e2e6ee", edge: "#8791a5", tint: "#eceff6", good: "#0b5f2c", goodBack: "#def5e6", warn: "#7a4a00", warnBack: "#fff0d2", bad: "#a3211b", badBack: "#fde4e2", main: c.primary, onMain: c.onPrimary };
}
const s = StyleSheet.create({
  page: { padding: 16, paddingBottom: 32, gap: 14, width: "100%", maxWidth: 640, alignSelf: "center" },
  card: { borderWidth: 1, borderRadius: 18, padding: 18, gap: 10 },
  button: { minHeight: 50, borderRadius: 14, flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingVertical: 12, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  input: { minHeight: 50, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  link: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 8, paddingHorizontal: 16 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  badge: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 4, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 3 },
  chip: { minHeight: 44, minWidth: 84, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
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
export function T({ children, kind = "text" }: { children: ReactNode; kind?: "title" | "big" | "heading" | "text" | "soft" | "bad" | "strong" }) {
  const c = useColours();
  const size = { title: 28, big: 34, heading: 18, text: 16, soft: 15, bad: 16, strong: 16 }[kind];
  return (
    <Text accessibilityRole={kind === "title" || kind === "heading" ? "header" : kind === "bad" ? "alert" : undefined}
      style={{ fontSize: size, lineHeight: size * (size > 20 ? 1.2 : 1.4), letterSpacing: size > 20 ? -0.4 : 0, color: kind === "soft" ? c.soft : kind === "bad" ? c.bad : c.ink, fontWeight: kind === "text" || kind === "soft" ? "400" : "700" }}>{children}</Text>
  );
}
export function Card({ children, title }: { children: ReactNode; title?: string }) {
  const c = useColours();
  return <View style={[s.card, { backgroundColor: c.card, borderColor: c.line }]}>{title && <T kind="heading">{title}</T>}{children}</View>;
}
export type IconName = keyof typeof Ionicons.glyphMap;
export const Icon = ({ name, size = 20, color }: { name: IconName; size?: number; color: string }) => <Ionicons name={name} size={size} color={color} aria-hidden accessibilityElementsHidden importantForAccessibility="no" />;
export type Tone = "good" | "warn" | "bad" | "plain";
const SIGN: Record<Tone, IconName> = { good: "checkmark", warn: "time-outline", bad: "close", plain: "ellipse-outline" };
/** A state always has a sign and a word, never only a colour. */
export function Badge({ tone, children }: { tone: Tone; children: string }) {
  const c = useColours(), [ink, back] = { good: [c.good, c.goodBack], warn: [c.warn, c.warnBack], bad: [c.bad, c.badBack], plain: [c.soft, c.tint] }[tone];
  return <View style={[s.badge, { backgroundColor: back }]}><Icon name={SIGN[tone]} size={13} color={ink!} /><Text style={{ fontSize: 13, fontWeight: "600", color: ink }}>{children}</Text></View>;
}
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
/** Several places to go, as one list. */
export function Links({ items }: { items: ({ icon: IconName; label: string; note?: string; onPress: () => unknown; bad?: boolean } | { person: string; label: string; note?: string; onPress: () => unknown } | false)[] }) {
  const c = useColours(), shown = items.filter((i) => i !== false);
  return (
    <View style={[s.card, { padding: 0, gap: 0, overflow: "hidden", backgroundColor: c.card, borderColor: c.line }]}>{shown.map((i, n) => (
      <Pressable key={i.label + n} accessibilityRole="button" accessibilityLabel={i.note ? `${i.label}, ${i.note}` : i.label} onPress={i.onPress} style={({ pressed }) => [s.link, { backgroundColor: pressed ? c.tint : "transparent", borderTopWidth: n ? 1 : 0, borderColor: c.line }]}>
        <View style={[s.round, { backgroundColor: c.tint }]}>{"icon" in i ? <Icon name={i.icon} color={i.bad ? c.bad : c.main} /> : <Text style={{ fontWeight: "700", color: c.main }}>{initials(i.person)}</Text>}</View>
        <View style={{ flex: 1 }}><Text style={{ fontSize: 16, fontWeight: "600", color: "bad" in i && i.bad ? c.bad : c.ink }}>{i.label}</Text>{i.note && <T kind="soft">{i.note}</T>}</View>
        <Icon name="chevron-forward" size={18} color={c.soft} />
      </Pressable>))}
    </View>
  );
}
export const Empty = ({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) => {
  const c = useColours();
  return <View style={[s.card, { alignItems: "center", paddingVertical: 28, backgroundColor: c.card, borderColor: c.line }]}><View style={[s.round, { width: 52, height: 52, borderRadius: 26, backgroundColor: c.tint }]}><Icon name={icon} size={24} color={c.main} /></View><T kind="strong">{title}</T>{children}</View>;
};
export const Row = ({ children }: { children: ReactNode }) => <View style={s.row}>{children}</View>;

/** Runs the work once, however often it is pressed. */
export function Button({ label, onPress, quiet, disabled, icon }: { label: string; onPress: () => unknown; quiet?: boolean; disabled?: boolean; icon?: IconName }) {
  const c = useColours(), [busy, setBusy] = useState(false), off = busy || disabled;
  const press = async () => {
    setBusy(true);
    try { await onPress(); } finally { setBusy(false); }
  };
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: off, busy }} disabled={off} onPress={() => void press()}
      style={({ pressed }) => [s.button, { backgroundColor: quiet ? c.card : c.main, borderColor: quiet ? c.edge : c.main, opacity: off ? 0.5 : pressed ? 0.8 : 1 }]}>
      {icon && <Icon name={icon} color={quiet ? c.ink : c.onMain} />}
      <Text style={{ fontSize: 16, fontWeight: "700", textAlign: "center", flexShrink: 1, color: quiet ? c.ink : c.onMain }}>{busy ? "Please wait…" : label}</Text>
    </Pressable>
  );
}
export function Input({ label, hint, ...p }: { label: string; hint?: string } & TextInputProps) {
  const c = useColours();
  return (
    <View style={{ gap: 4, flexGrow: 1 }}>
      <T kind="strong">{label}</T>
      <TextInput accessibilityLabel={label} placeholderTextColor={c.soft} {...p} style={[s.input, { color: c.ink, borderColor: c.edge, backgroundColor: c.card }]} />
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
            style={[s.chip, { borderColor: on ? c.main : c.edge, backgroundColor: on ? c.main : "transparent" }]}>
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

type TabIcon = "home" | "add-circle" | "calendar" | "person" | "people" | "time";
export const tabIcon = (name: TabIcon) => ({ color, focused }: { color: unknown; focused: boolean }) => <Icon name={focused ? name : `${name}-outline`} size={24} color={color as string} />;
/** The look of the tabs at the bottom. The height grows with the phone's own bar. */
export function useTabLook() {
  const c = useColours(), { bottom } = useSafeAreaInsets();
  return {
    headerStyle: { backgroundColor: c.card }, headerTintColor: c.ink, headerShadowVisible: false, sceneStyle: { backgroundColor: c.page },
    tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line, height: 68 + bottom, paddingTop: 5, paddingBottom: 5 + bottom },
    tabBarActiveTintColor: c.main, tabBarInactiveTintColor: c.soft, tabBarLabelStyle: { fontSize: 12, lineHeight: 16, fontWeight: "600" as const },
  };
}
