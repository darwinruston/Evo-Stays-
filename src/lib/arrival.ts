import type { ScopedPrismaClient } from "@/lib/prisma";
import { propertyDisplayName } from "@/lib/address";
import { notify, staffUserIds, type NotificationInput } from "@/lib/notify";
import { calendarDayKey, formatScheduledFor, isDateOnly, toIsoDate } from "@/lib/schedule";

// The day before a clean, a cleaner who has not said when they will arrive is
// asked from 4pm, and the office is told about any still missing from 7pm.
const ASK_CLEANER_FROM_HOUR = 16;
const TELL_OFFICE_FROM_HOUR = 19;
// Cleaners are not asked overnight: one that turns up late in the evening
// waits for the morning.
const QUIET_BEFORE_HOUR = 7;
const QUIET_FROM_HOUR = 21;
// However late the cleaner was asked, they get this long to answer before the
// office is told.
const ANSWER_MINUTES = 60;
// How long before the time they gave a cleaner is reminded to check in, and how
// long after it the reminder is still worth sending (a restarted server).
const CHECK_IN_LEAD_MINUTES = 5;
const CHECK_IN_LATE_MINUTES = 30;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatTimeOfDay(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// The "HH:MM" a confirm form should start on: the confirmed time if there is
// one, else the clean's own time, unless that's a date-only slot (see
// isDateOnly), whose midnight isn't a real time to suggest.
export function defaultArrivalTime(clean: { scheduledFor: Date | null; plannedArrivalAt: Date | null }): string {
  if (clean.plannedArrivalAt) return formatTimeOfDay(clean.plannedArrivalAt);
  if (clean.scheduledFor && !isDateOnly(clean.scheduledFor)) return formatTimeOfDay(clean.scheduledFor);
  return "";
}

// "HH:MM" on the calendar day the clean is scheduled for, or null for
// anything that isn't a real time. A date-only slot is read by its UTC date
// (that IS the day the booking said) and everything else by its local one,
// the same rule as calendarDayKey.
export function plannedArrivalFor(scheduledFor: Date, time: string): Date | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return null;
  const [y, m, d] = isDateOnly(scheduledFor)
    ? [scheduledFor.getUTCFullYear(), scheduledFor.getUTCMonth(), scheduledFor.getUTCDate()]
    : [scheduledFor.getFullYear(), scheduledFor.getMonth(), scheduledFor.getDate()];
  return new Date(y, m, d, Number(match[1]), Number(match[2]));
}

// The short line shown on a clean row: only for a clean that's still to be
// done and has someone to confirm it.
export function arrivalLabel(clean: {
  status: string;
  assignedToId: string | null;
  scheduledFor: Date | null;
  plannedArrivalAt: Date | null;
  stayOn?: string;
}, { forCleaner = false, now = new Date() } = {}): string | null {
  if (clean.status !== "PENDING" || !clean.assignedToId || !clean.scheduledFor || clean.stayOn === "ASK") return null;
  // A date that's already gone has nothing left to confirm.
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (clean.scheduledFor < startOfToday) return null;
  return clean.plannedArrivalAt
    ? `Arriving ${formatTimeOfDay(clean.plannedArrivalAt)}`
    : forCleaner
      ? "Please confirm arrival time"
      : "Arrival not confirmed";
}

// What to clear on a clean whenever it's moved or handed to someone else: a
// new slot or a new person needs a fresh confirmation.
export const RESET_ARRIVAL = {
  plannedArrivalAt: null,
  arrivalReminderNotifiedAt: null,
  arrivalAskedAt: null,
  checkInRemindedAt: null,
} as const;

type UnconfirmedClean = {
  id: string;
  scheduledFor: Date | null;
  property: { nickname: string | null; name: string | null; address: string };
  assignedTo: { name: string } | null;
};

export function unconfirmedArrivalNotices(staffIds: string[], clean: UnconfirmedClean): NotificationInput[] {
  const who = clean.assignedTo?.name ?? "The cleaner";
  const when = clean.scheduledFor ? formatScheduledFor(clean.scheduledFor) : "soon";
  return staffIds.map((userId) => ({
    userId,
    kind: "ARRIVAL_UNCONFIRMED" as const,
    title: `Arrival not confirmed: ${propertyDisplayName(clean.property)}`,
    body: `${who} hasn't confirmed what time they'll arrive for ${when}.`,
    href: `/admin/cleans/${clean.id}`,
  }));
}

// Whether a clean is close enough for its cleaner to be asked for a time: on
// the day, or from the afternoon before, and never overnight.
export function canAskCleaner(scheduledFor: Date, now: Date): boolean {
  const hour = now.getHours();
  if (hour < QUIET_BEFORE_HOUR || hour >= QUIET_FROM_HOUR) return false;
  return isDueBy(scheduledFor, now, ASK_CLEANER_FROM_HOUR);
}

// Whether the office should now hear that a time is still missing.
export function canTellOffice(scheduledFor: Date, askedAt: Date | null, now: Date): boolean {
  if (!askedAt || now.getTime() - askedAt.getTime() < ANSWER_MINUTES * 60_000) return false;
  return isDueBy(scheduledFor, now, TELL_OFFICE_FROM_HOUR);
}

// Today's cleans, and tomorrow's once it is past the given hour.
function isDueBy(scheduledFor: Date, now: Date, dayBeforeHour: number): boolean {
  const day = calendarDayKey(scheduledFor);
  if (day === toIsoDate(now)) return true;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return day === toIsoDate(tomorrow) && now.getHours() >= dayBeforeHour;
}

// One alert for each cleaner and day, however many cleans it covers.
export function askCleanerNotices(cleans: (UnconfirmedClean & { assignedToId: string | null })[]): NotificationInput[] {
  const groups = new Map<string, typeof cleans>();
  for (const clean of cleans) {
    if (!clean.assignedToId || !clean.scheduledFor) continue;
    const key = `${clean.assignedToId} ${calendarDayKey(clean.scheduledFor)}`;
    groups.set(key, [...(groups.get(key) ?? []), clean]);
  }
  return [...groups.values()].map((group) => {
    const [first] = group;
    const names = group.map((c) => propertyDisplayName(c.property));
    return {
      userId: first.assignedToId!,
      kind: "ARRIVAL_REMINDER" as const,
      ...(group.length === 1
        ? {
            title: `What time will you arrive? ${names[0]}`,
            body: `Your clean on ${formatScheduledFor(first.scheduledFor!)}. Tap to enter your arrival time.`,
            href: `/cleaner/cleans/${first.id}`,
          }
        : {
            title: `What time will you arrive? ${group.length} cleans`,
            body: `Enter your arrival time for ${names.join(", ")}.`,
            href: "/cleaner",
          }),
    };
  });
}

// Run on the same short timer as checkAtRiskTurnovers (src/lib/syncScheduler.ts):
// asks each cleaner once for a time they have not given, then tells the office
// once about any still missing. Returns how many cleans each was about.
export async function sendArrivalReminders(db: ScopedPrismaClient, now = new Date()): Promise<{ asked: number; told: number }> {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);

  const cleans = await db.clean.findMany({
    where: {
      status: "PENDING",
      // Not one the cleaner cannot see yet (see src/lib/stayOn.ts).
      stayOn: { not: "ASK" },
      assignedToId: { not: null },
      plannedArrivalAt: null,
      OR: [{ arrivalAskedAt: null }, { arrivalReminderNotifiedAt: null }],
      scheduledFor: { gte: startOfToday, lt: endOfTomorrow },
    },
    include: {
      property: { select: { nickname: true, name: true, address: true } },
      assignedTo: { select: { name: true } },
    },
    orderBy: { scheduledFor: "asc" },
  });

  const toAsk = cleans.filter((c) => !c.arrivalAskedAt && canAskCleaner(c.scheduledFor!, now));
  const toTell = cleans.filter((c) => !c.arrivalReminderNotifiedAt && canTellOffice(c.scheduledFor!, c.arrivalAskedAt, now));

  // Marked before sending, so a slow send cannot go out twice.
  if (toAsk.length > 0) {
    await db.clean.updateMany({ where: { id: { in: toAsk.map((c) => c.id) } }, data: { arrivalAskedAt: now } });
    await notify(db, askCleanerNotices(toAsk));
  }
  if (toTell.length > 0) {
    await db.clean.updateMany({ where: { id: { in: toTell.map((c) => c.id) } }, data: { arrivalReminderNotifiedAt: now } });
    const staffIds = await staffUserIds(db);
    await notify(
      db,
      toTell.flatMap((c) => unconfirmedArrivalNotices(staffIds, c)),
    );
  }
  return { asked: toAsk.length, told: toTell.length };
}

// Run every minute: reminds a cleaner to check in just before the time they
// said they would arrive. Returns how many it reminded.
export async function sendCheckInReminders(db: ScopedPrismaClient, now = new Date()): Promise<number> {
  const due = await db.clean.findMany({
    where: {
      // Still to be checked in to.
      status: "PENDING",
      stayOn: { not: "ASK" },
      assignedToId: { not: null },
      checkInRemindedAt: null,
      plannedArrivalAt: {
        gte: new Date(now.getTime() - CHECK_IN_LATE_MINUTES * 60_000),
        lte: new Date(now.getTime() + CHECK_IN_LEAD_MINUTES * 60_000),
      },
    },
    include: { property: { select: { nickname: true, name: true, address: true } } },
  });
  if (due.length === 0) return 0;

  await db.clean.updateMany({ where: { id: { in: due.map((c) => c.id) } }, data: { checkInRemindedAt: now } });
  await notify(
    db,
    due.map((c) => ({
      userId: c.assignedToId!,
      kind: "CHECK_IN_REMINDER" as const,
      title: `Check in at ${propertyDisplayName(c.property)}`,
      body: `You're due at ${formatTimeOfDay(c.plannedArrivalAt!)}. Tap to check in when you get there.`,
      href: `/cleaner/cleans/${c.id}`,
    })),
  );
  return due.length;
}
