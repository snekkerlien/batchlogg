import type { ReactNode } from "react";
import SiteGuide from "@/app/components/SiteGuide";

export default function ManageBusinessLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <SiteGuide page="business" />
    </>
  );
}
