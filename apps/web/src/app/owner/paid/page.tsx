/** Where Stripe sends the student back to. It proves nothing: only Stripe's signed message adds lesson time. */
export default async function Page({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const done = (await searchParams).done === "1";
  return (
    <main><section className="card"><h1>{done ? "Thank you" : "Not paid"}</h1>
      <p>{done ? "Close this page and go back to the app. Your payment shows there in a moment." : "Nothing was paid. Close this page and go back to the app."}</p>
    </section></main>
  );
}
