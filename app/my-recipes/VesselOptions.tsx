"use client";

import type { PlannedBrew } from "@/lib/brewing/plannedBrews";
import { useTranslation } from "@/lib/i18n/useTranslation";

/** The vessels in a select. Those chosen for another planned brew tell the date they are reserved for. */
export default function VesselOptions({ vessels, plans, planId }: {
  vessels: { id: string; nummer: number }[];
  plans: PlannedBrew[];
  /** The planned brew that is being changed or started. */
  planId?: string;
}) {
  const { t, locale } = useTranslation();
  return (
    <>
      {vessels.map((vessel) => {
        const reservation = plans.find((plan) => plan.kar_id === vessel.id && plan.id !== planId);
        return (
          <option key={vessel.id} value={vessel.id}>
            {t("Vessel")} {vessel.nummer}
            {reservation && ` · ${t("Reserved for {date}").replace("{date}",
              new Date(`${reservation.planned_date}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" }))}`}
          </option>
        );
      })}
    </>
  );
}
