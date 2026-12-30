const DAY = 86_400;

/** Compact age like "3h", "12d", "8mo", "2y". */
export function age(iso: string | null, now = Date.now()): string {
  if (!iso) return "";
  const s = (now - Date.parse(iso)) / 1000;
  if (!Number.isFinite(s)) return "";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < DAY) return `${Math.round(s / 3600)}h`;
  if (s < 30 * DAY) return `${Math.round(s / DAY)}d`;
  if (s < 365 * DAY) return `${Math.round(s / (30 * DAY))}mo`;
  return `${Math.round(s / (365 * DAY))}y`;
}

export function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
