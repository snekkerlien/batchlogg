import type { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

type ServiceRole = ReturnType<typeof supabaseServer>["serviceRole"];

export const ADMIN_MILESTONE_METRICS = [
  { key: "active_users_30d", label: "Active users in the last 30 days", unit: "users" },
  { key: "current_batch_volume_liters", label: "Litres currently logged", unit: "L" },
  { key: "registered_users", label: "Registered users", unit: "users" },
  { key: "total_batches", label: "Total batches logged", unit: "batches" },
] as const;

export type AdminMilestoneMetricKey =
  (typeof ADMIN_MILESTONE_METRICS)[number]["key"];

export type AdminMilestoneMetricValues = Record<AdminMilestoneMetricKey, number>;

export function isAdminMilestoneMetricKey(
  value: unknown
): value is AdminMilestoneMetricKey {
  return typeof value === "string" &&
    ADMIN_MILESTONE_METRICS.some((metric) => metric.key === value);
}

export async function getAdminMilestoneMetricValues(
  serviceRole: ServiceRole
): Promise<AdminMilestoneMetricValues> {
  const { data, error } = await serviceRole.rpc("get_admin_milestone_metric_values");
  if (error) {
    console.error("Could not calculate admin milestone metrics", error);
    throw new Error("Could not calculate milestone progress");
  }

  const values: Partial<AdminMilestoneMetricValues> = {};
  const rows = (data ?? []) as Array<{ metric_key: unknown; metric_value: unknown }>;
  for (const row of rows) {
    const metricKey = row.metric_key;
    if (isAdminMilestoneMetricKey(metricKey)) {
      const value = Number(row.metric_value);
      if (Number.isFinite(value) && value >= 0) values[metricKey] = value;
    }
  }

  const missingMetric = ADMIN_MILESTONE_METRICS.find(
    (metric) => values[metric.key] === undefined
  );
  if (missingMetric) {
    throw new Error(`Milestone metric was not returned: ${missingMetric.key}`);
  }
  return values as AdminMilestoneMetricValues;
}
