const FEEDBACK_CATEGORY_LABELS: Record<string, string> = {
  suggestion: "Suggestion",
  feedback: "Feedback",
  bug: "Bug report",
  refund_request: "Refund request",
};

export function translateFeedbackCategory(category: string, t: (key: string) => string) {
  return Object.hasOwn(FEEDBACK_CATEGORY_LABELS, category)
    ? t(FEEDBACK_CATEGORY_LABELS[category])
    : category;
}
