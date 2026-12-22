import { Account, DocumentLink, formatAud, LinkView, METHOD, PaymentList, ProductList } from "@lms/shared";
import * as Linking from "expo-linking";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { api, get } from "../lib/api";
import { config } from "../lib/config";
import { useMe } from "../lib/session";
import { hours, showDate } from "../lib/show";
import { Button, Card, Loading, Row, Screen, T, useAction, useLoad } from "../lib/ui";

type Checkout = { id: string; productId: string; priceCents: number } | { lateFeeId: string };
/** Driving lessons happen in a car, not in the app. That is why Stripe's page is allowed here instead of an in-app purchase. */
export default function Payments() {
  const me = useMe(), { run, problem } = useAction(), [paying, setPaying] = useState(false), press = useRef(new Map<string, { id: string; at: number }>());
  const { data, error, again } = useLoad(async () => {
    const [account, payments, products] = await Promise.all([get(Account, `/students/${me.recordId}/account`), get(PaymentList, `/students/${me.recordId}/payments`), get(ProductList, "/products")]);
    return { account, payments: payments.items, products: products.items };
  }, [me.recordId]);
  // Back from the payment page. Stripe's message may need a moment, so it looks a few times.
  useEffect(() => {
    if (!paying) return;
    const timer = setInterval(() => void again(), 4000), end = setTimeout(() => setPaying(false), 10 * 60_000), sub = AppState.addEventListener("change", (s) => { if (s === "active") void again(); });
    return () => { clearInterval(timer); clearTimeout(end); sub.remove(); };
  }, [paying, again]);
  const count = data?.payments.length, before = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (paying && before.current !== undefined && count !== undefined && count > before.current) setPaying(false);
  }, [paying, count]);
  if (!data) return <Loading error={error} again={again} />;
  const { account, payments, products } = data, fees = account.lateFees.filter((f) => f.state === "OPEN");
  const pay = (body: Checkout) => run(async () => {
    const { url } = await api(LinkView, "POST", "/checkout", body);
    before.current = payments.length;
    setPaying(true);
    await Linking.openURL(url);
  });
  /** Pressing again within a minute opens the same payment page. */
  const buy = (productId: string, priceCents: number) => {
    const last = press.current.get(productId), id = last && Date.now() - last.at < 50_000 ? last.id : newId();
    if (id !== last?.id) press.current.set(productId, { id, at: Date.now() });
    return pay({ id, productId, priceCents });
  };
  const open = (kind: "INVOICE" | "RECEIPT" | "STATEMENT", id: string) => run(async () => Linking.openURL(config.apiUrl + (await api(DocumentLink, "POST", "/documents", { kind, id })).path));
  return (
    <Screen refresh={again}>
      {problem}
      {paying && <Card title="Waiting for your payment"><T>Pay on the page that opened. Your lesson time shows here when the payment arrives.</T></Card>}
      <Card title="Lesson time left"><T kind="title">{hours(account.balanceMinutes)}</T></Card>
      {fees.map((f) => <Card key={f.id} title={`Late fee: ${formatAud(f.amountCents)}`}>{account.cardPayments ? <Button label="Pay the late fee" onPress={() => pay({ lateFeeId: f.id })} /> : <T>Please pay it at the school.</T>}</Card>)}
      <T kind="heading">Packages</T>
      {!account.cardPayments && <T>To buy one, call the school. It takes cash or a bank transfer.</T>}
      {products.length === 0 ? <T>Nothing for sale yet.</T> : products.map((p) => (
        <Card key={p.id} title={p.name}><T kind="strong">{formatAud(p.priceCents)}</T>
          {p.minutes !== null && <T>{hours(p.minutes)} of lessons{p.expiryDays ? `, to use within ${p.expiryDays} days` : ""}</T>}{p.description !== "" && <T>{p.description}</T>}
          {account.cardPayments && p.priceCents > 0 && <Button label={`Buy ${p.name}`} onPress={() => buy(p.id, p.priceCents)} />}</Card>
      ))}
      <T kind="heading">Paid</T>
      {payments.length === 0 ? <T>Nothing yet.</T> : payments.map((p) => (
        <Card key={p.id} title={p.what}><T>{formatAud(p.amountCents)}, {METHOD[p.method].toLowerCase()}, {showDate(p.paidOn)}</T>
          {p.refundedCents > 0 && <T>Paid back: {formatAud(p.refundedCents)}</T>}
          <Row>{p.invoice && <><Button quiet label={`Invoice ${p.invoice.label}`} onPress={() => open("INVOICE", p.invoice!.id)} /><Button quiet label="Receipt" onPress={() => open("RECEIPT", p.invoice!.id)} /></>}
            {p.creditNotes.map((c) => <Button key={c.id} quiet label={`Credit note ${c.label}`} onPress={() => open("INVOICE", c.id)} />)}</Row></Card>
      ))}
      <Button quiet label="Account statement (PDF)" onPress={() => open("STATEMENT", me.recordId!)} />
    </Screen>
  );
}
/** Only has to be different each time. The API decides what belongs to whom. */
const newId = () => "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
