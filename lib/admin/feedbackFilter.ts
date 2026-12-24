export const FEEDBACK_PRODUCT_LABELS = {
  batchlogg: "Batchlogg",
  connect: "Batchlogg Connect",
} as const;

export type FeedbackProduct = keyof typeof FEEDBACK_PRODUCT_LABELS;

export function parseFeedbackProduct(value: unknown): FeedbackProduct | null {
  return value === "batchlogg" || value === "connect" ? value : null;
}

// The admin feedback page with the chosen app filter kept, plus a result such as { deleted: "1" }.
export function feedbackPath(product: FeedbackProduct | null, result: Record<string, string> = {}) {
  const query = new URLSearchParams({ ...(product ? { app: product } : {}), ...result }).toString();
  return `/admin/feedback${query ? `?${query}` : ""}`;
}
