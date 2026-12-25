"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useUnits } from "@/app/components/Units";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { formatQuantity } from "@/lib/units";

type Reservation = {
  id: string;
  date: string;
  /** Null for someone else's plan. */
  brew: { recipeId: string; name: string | null; volume: number } | null;
};

/** The brews the owner has planned in this empty vessel. */
export default function ReservedVessel({ vesselId }: { vesselId: string }) {
  const { t, locale } = useTranslation();
  const { system } = useUnits();
  const [reservations, setReservations] = useState<Reservation[]>([]);

  useEffect(() => {
    let active = true;
    setReservations([]);
    fetch(`/api/kar/${encodeURIComponent(vesselId)}/reservations`, { credentials: "include" })
      .then(async (response) => {
        const result: { reservations?: Reservation[]; error?: string } = await response.json();
        if (!response.ok) throw new Error(result.error);
        if (active) setReservations(result.reservations ?? []);
      })
      .catch((error) => console.error("Could not load the planned brews for this vessel", error));
    return () => {
      active = false;
    };
  }, [vesselId]);

  if (reservations.length === 0) return null;
  return (
    <ul className="mx-auto mb-6 max-w-md space-y-3">
      {reservations.map((plan) => (
        <li key={plan.id} className="rounded-xl border border-dashed border-green-400/50 bg-green-500/10 p-4 text-center">
          <p className="text-sm font-semibold text-green-200">
            {t("Reserved for {date}").replace("{date}", new Date(`${plan.date}T12:00:00`)
              .toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" }))}
          </p>
          {plan.brew ? (
            <>
              <p className="mt-1 break-words font-bold">
                {plan.brew.name || t("Unnamed recipe")} · {formatQuantity("volume", plan.brew.volume, system)}
              </p>
              <Link
                href={`/my-recipes?start=${encodeURIComponent(plan.brew.recipeId)}&vessel=${encodeURIComponent(vesselId)}`}
                className="mt-3 inline-block rounded-lg border border-green-500 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600"
              >
                {t("Start planned brew")}
              </Link>
            </>
          ) : (
            <p className="mt-1 text-sm text-white/70">{t("The owner has planned a brew in this vessel.")}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
