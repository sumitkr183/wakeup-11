const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** "5:45 AM" in the phone's locale. */
export function formatTime(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/**
 * "5:45" and "AM" apart, for big clock text. `period` is empty in 24-hour
 * locales. Handles the narrow no-break space some locales put before "AM".
 */
export function splitTime(date: Date): { time: string; period: string } {
  const text = formatTime(date);
  const match = /^(.*?)\s*([AaPp]\.?\s?[Mm]\.?)$/.exec(text);
  return match ? { time: match[1], period: match[2].replace(/[.\s]/g, '').toUpperCase() } : { time: text, period: '' };
}

/** "Monday, 23 November" */
export function formatLongDate(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}

/** "Today", "Tomorrow", or "Wed, 22 Oct". */
export function formatDay(date: Date, now: Date = new Date()): string {
  const diffDays = Math.round((startOfDay(date).getTime() - startOfDay(now).getTime()) / DAY);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** "Tomorrow, 5:45 AM" */
export function formatDayAndTime(date: Date, now: Date = new Date()): string {
  return `${formatDay(date, now)}, ${formatTime(date)}`;
}

/** "Good morning", "Good afternoon", or "Good evening". */
export function getGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** "in 7 h 12 min", "in 45 min", or "in under a minute". */
export function formatCountdown(target: Date, now: Date = new Date()): string {
  const totalMinutes = minutesBetween(now, target);
  if (totalMinutes < 1) return 'in under a minute';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `in ${minutes} min`;
  return minutes === 0 ? `in ${hours} h` : `in ${hours} h ${minutes} min`;
}

export function minutesBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / MINUTE);
}
