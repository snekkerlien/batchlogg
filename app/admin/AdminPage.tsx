import type { ReactNode } from "react";
import Link from "next/link";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import { button } from "./styles";

/** The frame every admin page shares. */
export default function AdminPage({ title, subtitle, width = "max-w-5xl", backHref, menu = true, children }: {
  title: ReactNode;
  subtitle?: ReactNode;
  width?: string;
  backHref?: string;
  /** Off when the page is shown to somebody outside the staff. */
  menu?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen px-4 py-12 text-white sm:px-6">
      <div className={`relative mx-auto rounded-xl border border-white/10 bg-black/60 p-5 pt-16 backdrop-blur-md sm:p-10 sm:pt-16 ${width}`}>
        {menu && (
          <>
            <div className="absolute left-4 top-2 z-40 sm:top-4"><BackButton href={backHref} /></div>
            <div className="absolute right-4 top-2 z-40 sm:top-4"><MenuOverlay current="admin" /></div>
          </>
        )}
        <PageHeading title={title} subtitle={subtitle} />
        {children}
      </div>
    </main>
  );
}

export function AdminDenied({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-6 text-white">
      <div className="rounded-xl border border-red-500/30 bg-black/60 p-8 text-center backdrop-blur-md">
        <h1 className="text-2xl font-bold text-red-300">Access denied</h1>
        <p className="mt-2 text-white/70">{children}</p>
        <Link href="/" className={`${button} mt-6 inline-flex items-center`}>Go to main site</Link>
      </div>
    </main>
  );
}
