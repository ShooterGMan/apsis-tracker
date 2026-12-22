/** "about 40 min", "about 2.5 hours". Half-hour steps above an hour, since it's an estimate. */
export function aboutTime(minutes: number) {
  if (minutes < 55) return `about ${Math.max(5, Math.round(minutes / 5) * 5)} min`;
  const h = Math.round(minutes / 30) / 2;
  return `about ${h} ${h === 1 ? "hour" : "hours"}`;
}

export const sumSince = (days: { date: string; minutes: number }[], since: string) =>
  days.filter((d) => d.date >= since).reduce((n, d) => n + d.minutes, 0);
