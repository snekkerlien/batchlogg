import type { Metadata } from "next";
import InstallGuide from "./InstallGuide";

export const metadata: Metadata = {
  title: "Batchlogg on your phone",
  description: "How to add Batchlogg to your phone's home screen.",
  robots: { index: false, follow: false },
};

export default function InstallPage() {
  return <InstallGuide />;
}
