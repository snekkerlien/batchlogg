export type RefundRequestStatus =
  | "pending"
  | "approved"
  | "denied"
  | "processing"
  | "partially_refunded"
  | "refunded"
  | "refund_failed";

export const REFUND_STATUS_LABELS: Record<RefundRequestStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  denied: "Denied",
  processing: "Refund processing",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
  refund_failed: "Refund failed",
};

export function isRefundRequestStatus(value: string): value is RefundRequestStatus {
  return Object.prototype.hasOwnProperty.call(REFUND_STATUS_LABELS, value);
}
