import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./print.css";

export const metadata: Metadata = { title: "Print", robots: { index: false, follow: false } };

export default function PrintLayout({ children }: { children: ReactNode }) {
  return children;
}
