import { notFound } from "next/navigation";
import { BREWCOMPANION_ENABLED } from "@/lib/BCLLM/enabled";

export default function BrewCompanionLayout({ children }: { children: React.ReactNode }) {
  if (!BREWCOMPANION_ENABLED) notFound();
  return children;
}
