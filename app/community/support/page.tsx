import { Suspense } from "react";
import TranslatedText from "@/app/components/TranslatedText";
import StartSupportConversation from "./StartSupportConversation";

export default function SupportPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center text-white">
          <TranslatedText text="Loading support conversation…" />
        </main>
      }
    >
      <StartSupportConversation />
    </Suspense>
  );
}
