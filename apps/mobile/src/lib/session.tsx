import { Me, Ok, StudentList, InstructorList, type Tokens } from "@lms/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, forget, getKept, keep, Refused, whenLoginEnds } from "./api";
import { phoneToken } from "./push";
import { readLogin } from "./store";

/** `recordId` is the person's own student or instructor record. */
export type Person = Me & { recordId: string };
type State = { at: "starting" } | { at: "out" } | { at: "problem"; message: string } | { at: "in"; me: Person };
interface Session { state: State; start: () => Promise<void>; login: (t: Tokens) => Promise<void>; logout: (everywhere?: boolean) => Promise<void> }
const Context = createContext<Session | null>(null);

async function whoAmI(): Promise<Person> {
  const me = await getKept(Me, "/me");
  const mine = me.role === "STUDENT" ? (await getKept(StudentList, "/students")).items[0] : (await getKept(InstructorList, "/instructors")).items[0];
  if (!mine) throw new Refused(404, "NOT_FOUND", "Your account is not ready yet. Please call the school.");
  return { ...me, recordId: mine.id };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ at: "starting" });
  const start = useCallback(async () => {
    setState({ at: "starting" });
    if (!(await readLogin())) return setState({ at: "out" });
    try {
      setState({ at: "in", me: await whoAmI() });
    } catch (e) {
      // Without a connection the login is kept, and the person can try again.
      if (e instanceof Refused && e.status === 401) setState({ at: "out" });
      else setState({ at: "problem", message: e instanceof Refused ? e.message : "Something went wrong. Please try again." });
    }
  }, []);
  useEffect(() => {
    whenLoginEnds(() => setState({ at: "out" }));
    void start();
  }, [start]);
  const value = useMemo<Session>(() => ({
    state, start,
    login: async (t) => { await keep(t); await start(); },
    logout: async (everywhere = false) => {
      // "Everywhere" must really happen. A normal log out also works without a connection.
      const ask = api(Ok, "POST", everywhere ? "/auth/logout-all" : "/auth/logout", { pushToken: phoneToken() });
      await (everywhere ? ask : ask.catch(() => null));
      await forget();
      setState({ at: "out" });
    },
  }), [state, start]);
  return <Context value={value}>{children}</Context>;
}
export const useSession = () => useContext(Context)!;
/** Only on screens behind the login. */
export function useMe(): Person {
  const { state } = useSession();
  if (state.at !== "in") throw new Error("This screen needs a login");
  return state.me;
}
