import SupportConversationClient from "./SupportConversationClient";

export default function SupportConversationPage({
  params,
}: {
  params: { conversationId: string };
}) {
  return <SupportConversationClient conversationId={params.conversationId} />;
}
