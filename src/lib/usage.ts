import { FREE_WEEKLY_UPLOAD_LIMIT } from "../config";

// Monday of the current ISO week in UTC, as YYYY-MM-DD.
// Matches usage.week in the database. Usage is written only by the generate function (M3).
export function currentWeekStart(now: Date = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay() || 7; // Monday = 1 ... Sunday = 7
  d.setUTCDate(d.getUTCDate() - (day - 1));
  return d.toISOString().slice(0, 10);
}

// Remaining uploads for display. Pro is unlimited, so it returns null.
export function remainingUploads(plan: "free" | "pro", used: number): number | null {
  if (plan === "pro") return null;
  return Math.max(0, FREE_WEEKLY_UPLOAD_LIMIT - used);
}
