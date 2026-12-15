// The paid time for a visit is everyone's time on site added together (see
// src/lib/invoices.ts). A cleaner the office has switched this on for can lower
// it at check-out, for example when one of a pair was out watching the car.
// The figure is kept on the visit as whole minutes, for everyone together.

// An edit this close to the standard figure is the box left as it was, not a
// change: time passes between the screen drawing and the button being pressed.
const UNCHANGED_WITHIN_MINUTES = 3;
const MAX_HOURS = 99;

// "2h 48m", "45m", "3h".
export function formatMinutes(total: number): string {
  const minutes = Math.max(0, Math.round(total));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

// Everyone's time on site added together: the clock, times the people.
export function standardMinutes(arrivedAt: Date, until: Date, teamSize: number): number {
  const onSite = Math.max(0, Math.round((until.getTime() - arrivedAt.getTime()) / 60_000));
  return onSite * teamSize;
}

// Hours and minutes typed into two boxes, as total minutes. Blank counts as
// nothing; anything that is not a whole number is refused.
export function parseBilledMinutes(hours: unknown, minutes: unknown): number | null {
  const part = (raw: unknown, max: number): number | null => {
    const text = typeof raw === "string" ? raw.trim() : "";
    if (text === "") return 0;
    if (!/^\d{1,2}$/.test(text)) return null;
    const n = Number.parseInt(text, 10);
    return n <= max ? n : null;
  };
  const h = part(hours, MAX_HOURS);
  const m = part(minutes, 59);
  if (h === null || m === null) return null;
  const total = h * 60 + m;
  return total > 0 ? total : null;
}

export type BilledCheck = { error: string } | { minutes: number | null };

// What to keep: null for the standard hours, or the cleaner's own figure. It
// can only go down. A higher figure means somebody else helped, which is the
// number of people, not the hours.
export function checkBilledMinutes(billed: number | null, standard: number): BilledCheck {
  if (billed === null) return { error: "Enter the hours as whole numbers, more than nothing." };
  if (billed > standard + UNCHANGED_WITHIN_MINUTES) {
    return {
      error: `That is more than the ${formatMinutes(standard)} everyone was on site. If somebody else helped, change how many of you are cleaning.`,
    };
  }
  return { minutes: billed >= standard - UNCHANGED_WITHIN_MINUTES ? null : billed };
}
