"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

/** A date in the reader's language and time zone, for pages that are made on the server. */
export default function LocalDate({ value, time = false }: { value: string; time?: boolean }) {
  const { locale } = useTranslation();
  // The server doesn't know the time zone, so the first text must be the same in both places.
  const [timeZone, setTimeZone] = useState<string | undefined>("UTC");
  useEffect(() => setTimeZone(undefined), []);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return <>{time ? date.toLocaleString(locale, { timeZone }) : date.toLocaleDateString(locale, { timeZone })}</>;
}
