import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./style.css";

export const metadata: Metadata = { title: "School portal", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic"; // each page needs its own security nonce

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en-AU"><body>{children}</body></html>;
}
