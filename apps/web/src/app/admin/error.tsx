"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="narrow"><div className="card">
      <h1>Something went wrong</h1><p>Please try again soon.</p><button onClick={reset}>Try again</button>
    </div></main>
  );
}
