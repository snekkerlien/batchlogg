export const MAX_PROMPT_LENGTH = 2000;
export const MAX_HISTORY_MESSAGES = 6;
export const MAX_HISTORY_MESSAGE_LENGTH = 4000;

export type ChatMessage = { role: "assistant" | "user"; content: string };

/** Reads a question and the messages before it, or returns null when it isn't a valid request. */
export function parseChatRequest(body: unknown): ChatMessage[] | null {
  if (!body || typeof body !== "object") return null;
  const { prompt, history = [] } = body as { prompt?: unknown; history?: unknown };
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT_LENGTH) return null;
  if (!Array.isArray(history)) return null;

  const messages: ChatMessage[] = [];
  for (const item of history.slice(-MAX_HISTORY_MESSAGES)) {
    // Only these two roles: a "system" message could replace our own instructions.
    if (
      !item ||
      typeof item !== "object" ||
      (item.role !== "assistant" && item.role !== "user") ||
      typeof item.content !== "string"
    ) return null;
    messages.push({ role: item.role, content: item.content.slice(0, MAX_HISTORY_MESSAGE_LENGTH) });
  }
  return [...messages, { role: "user", content: prompt }];
}
