"use client";
import { startTransition, useActionState, useEffect, useState, type ReactNode } from "react";
import type { FormState } from "./actions";

type Action = (state: FormState, form: FormData) => Promise<FormState>;

export function Form(props: { action: Action; button: string; children?: ReactNode; done?: ReactNode; quiet?: boolean }) {
  const [state, action, busy] = useActionState(props.action, {});
  if (state.done && props.done) return <div className="notice" role="status">{props.done}</div>;
  // React empties a form after its action. Sending it this way keeps what was typed when something is wrong.
  return (
    <form action={action} onSubmit={(e) => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      startTransition(() => action(form));
    }}>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {props.children}
      {state.done && !busy && <p className="notice" role="status">Saved</p>}
      <button disabled={busy} className={props.quiet ? "quiet" : undefined}>{busy ? "Please wait…" : props.button}</button>
    </form>
  );
}

/** Email links carry the token after "#", which browsers never send to a server. */
export function LinkToken() {
  const [token, setToken] = useState("");
  useEffect(() => {
    setToken(new URLSearchParams(location.hash.slice(1)).get("token") ?? "");
    history.replaceState(null, "", location.pathname);
  }, []);
  return <input type="hidden" name="token" value={token} readOnly />;
}
