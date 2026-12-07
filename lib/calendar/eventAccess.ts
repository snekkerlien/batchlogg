const DAY_IN_MS = 24 * 60 * 60 * 1000;

export function isFreeCalendarEventDateAllowed(eventDate: string, todayUtc: string) {
  const lastAllowedDate = new Date(`${todayUtc}T00:00:00.000Z`);
  lastAllowedDate.setTime(lastAllowedDate.getTime() + 7 * DAY_IN_MS);
  return eventDate >= todayUtc && eventDate < lastAllowedDate.toISOString().slice(0, 10);
}
