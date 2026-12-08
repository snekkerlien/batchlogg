import PageLoading from "@/app/components/PageLoading";
import TranslatedText from "@/app/components/TranslatedText";

export default function Loading() {
  return (
    <PageLoading as="main" className="flex min-h-screen items-center justify-center text-white">
      <TranslatedText text="Loading…" />
    </PageLoading>
  );
}
