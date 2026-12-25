const FRESH_MS = 10_000;
const requests = new Map<string, { at: number; answer: Promise<unknown> }>();

/**
 * Several parts of a page need the same answer from the server at the same time. The first one
 * asks, and the others get the same answer. The answer is shared, so it must not be changed.
 */
export function shareRequest<Answer>(key: string, load: () => Promise<Answer>): Promise<Answer> {
  const earlier = requests.get(key);
  if (earlier && Date.now() - earlier.at < FRESH_MS) return earlier.answer as Promise<Answer>;
  const answer = load();
  requests.set(key, { at: Date.now(), answer });
  // A failed request is not kept, so the next one tries again.
  answer.catch(() => {
    if (requests.get(key)?.answer === answer) requests.delete(key);
  });
  return answer;
}

export function forgetSharedRequests() {
  requests.clear();
}
