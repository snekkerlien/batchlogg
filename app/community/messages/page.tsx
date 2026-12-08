import PageLoading from "@/app/components/PageLoading";
import { Suspense } from "react";
import TranslatedText from "@/app/components/TranslatedText";
import MessagesClient from "./MessagesClient";

export default function MessagesPage() {
  return (
    <Suspense
      fallback={
        <PageLoading as="main" className="flex min-h-screen items-center justify-center text-white">
          <TranslatedText text="Loading messages…" />
        </PageLoading>
      }
    >
      <MessagesClient />
    </Suspense>
  );
}
