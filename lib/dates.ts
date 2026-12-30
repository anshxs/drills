const IST_TZ = "Asia/Kolkata";

/** Returns current date in India Standard Time as `YYYY-MM-DD`. */
export function getTodayIst(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Returns current month key in IST as `YYYY-MM`. */
export function getCurrentMonthIst(date = new Date()): string {
  return getTodayIst(date).slice(0, 7);
}

export function isValidMonthKey(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function isValidDateKey(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value);
}

export function formatMonthLabel(monthKey: string): string {
  if (!isValidMonthKey(monthKey)) return monthKey;
  const [y, m] = monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function shiftMonth(monthKey: string, delta: number): string {
  if (!isValidMonthKey(monthKey)) return getCurrentMonthIst();
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  const yy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${yy}-${mm}`;
}

export function formatDateTimeIst(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TZ,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatShortDate(dateKey?: string | null): string {
  if (!dateKey) return "—";
  if (isValidDateKey(dateKey)) {
    const [y, m, d] = dateKey.split("-").map(Number);
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "UTC",
      day: "2-digit",
      month: "short",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  }
  const dt = new Date(dateKey);
  if (Number.isNaN(dt.getTime())) return dateKey;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TZ,
    day: "2-digit",
    month: "short",
  }).format(dt);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatInr(amount: number, showSign = false): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: abs % 1 === 0 ? 0 : 2,
  }).format(abs);
  if (num < 0) return `−₹${formatted}`;
  if (showSign && num > 0) return `+₹${formatted}`;
  return `₹${formatted}`;
}

export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** Returns 0 (Sun) .. 6 (Sat) for a YYYY-MM-DD key (defaults to today IST). */
export function getWeekdayForDateKey(dateKey?: string): number {
  const key = dateKey && isValidDateKey(dateKey) ? dateKey : getTodayIst();
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function formatScheduleLabel(
  scheduleType: "daily" | "days",
  daysOfWeek: number[],
): string {
  if (scheduleType === "daily") return "Daily";
  const sorted = Array.from(new Set(daysOfWeek))
    .filter((d) => d >= 0 && d <= 6)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return "No days";
  if (sorted.length === 7) return "Daily";
  return sorted.map((d) => WEEKDAY_SHORT[d]).join(" · ");
}

export function isTaskScheduledForDate(
  task: { schedule_type: "daily" | "days"; days_of_week: number[]; is_active: boolean },
  dateKey: string,
): boolean {
  if (!task.is_active) return false;
  if (task.schedule_type === "daily") return true;
  const weekday = getWeekdayForDateKey(dateKey);
  return Array.isArray(task.days_of_week) && task.days_of_week.includes(weekday);
}
