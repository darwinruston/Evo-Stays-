import type { ScopedPrismaClient } from "@/lib/prisma";
import { propertyDisplayName } from "@/lib/address";
import { getOrgModules } from "@/lib/modules";
import type { NotificationInput } from "@/lib/notify";
import { isDateOnly, sameCalendarDay, toIsoDate } from "@/lib/schedule";
import { currentRegion } from "@/lib/region";

// Telling a linen company when something it has planned around has changed:
// a clean at one of its properties was cancelled, moved to another day, or
// its cleaner's arrival time changed (which moves the window it has to
// arrive in). It sees the new times on its schedule either way: this is so
// it hears about it instead of having to look.
//
// Pure description of the change in describeLinenChange, so the rules can be
// tested without a database; linenNoticesFor turns it into notices for the
// right logins. Both are safe to call after any edit: they say nothing when
// nothing relevant changed.

export type LinenCleanSnapshot = {
  propertyId: string;
  status: string;
  scheduledFor: Date | null;
  plannedArrivalAt: Date | null;
  // A clean held back or removed because a guest is staying on is not on the
  // linen company's schedule, so changes to it are not news.
  stayOn?: string;
};

export type LinenChange =
  | { kind: "cancelled"; day: Date }
  | { kind: "moved"; from: Date; to: Date }
  | { kind: "arrival"; day: Date; from: Date | null; to: Date | null };

// When the cleaner will actually be there: the time they confirmed, else the
// clean's own time (a date with no time has no arrival to plan around).
function effectiveArrival(s: LinenCleanSnapshot): Date | null {
  if (s.plannedArrivalAt) return s.plannedArrivalAt;
  return s.scheduledFor && !isDateOnly(s.scheduledFor) ? s.scheduledFor : null;
}

function minuteKey(date: Date | null): number | null {
  return date ? Math.floor(date.getTime() / 60_000) : null;
}

// `after` is null when the clean was deleted. Returns null when nothing the
// linen company cares about changed: only a clean that was still to be done
// matters, and only an upcoming one.
export function describeLinenChange(
  before: LinenCleanSnapshot,
  after: LinenCleanSnapshot | null,
  now: Date = new Date(),
): LinenChange | null {
  if (before.status !== "PENDING" || !before.scheduledFor) return null;
  if (before.stayOn === "ASK" || before.stayOn === "REMOVED") return null;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (before.scheduledFor < startOfToday) return null;

  if (after === null || after.status === "CANCELLED" || !after.scheduledFor) {
    return { kind: "cancelled", day: before.scheduledFor };
  }
  if (after.status !== "PENDING") return null;

  if (!sameCalendarDay(before.scheduledFor, after.scheduledFor)) {
    return { kind: "moved", from: before.scheduledFor, to: after.scheduledFor };
  }
  const was = effectiveArrival(before);
  const now2 = effectiveArrival(after);
  if (minuteKey(was) !== minuteKey(now2)) {
    return { kind: "arrival", day: after.scheduledFor, from: was, to: now2 };
  }
  return null;
}

function dayLabel(date: Date): string {
  return date.toLocaleDateString(currentRegion().locale, { weekday: "short", day: "numeric", month: "short" });
}

function clock(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function linenNoticeFor(userId: string, propertyName: string, change: LinenChange): NotificationInput {
  const base = { userId, kind: "LINEN_SCHEDULE_CHANGED" as const };
  if (change.kind === "cancelled") {
    return {
      ...base,
      title: `Clean cancelled: ${propertyName}`,
      body: `${dayLabel(change.day)} is off, so no linen is needed there.`,
      href: `/linen?from=${toIsoDate(change.day)}`,
    };
  }
  if (change.kind === "moved") {
    return {
      ...base,
      title: `Clean moved: ${propertyName}`,
      body: `From ${dayLabel(change.from)} to ${dayLabel(change.to)}. Check the new times.`,
      href: `/linen?from=${toIsoDate(change.to)}`,
    };
  }
  const now = change.to ? `now ${clock(change.to)}` : "no time set yet";
  const was = change.from ? `was ${clock(change.from)}` : "was not set";
  return {
    ...base,
    title: `Cleaner's time changed: ${propertyName}`,
    body: `${dayLabel(change.day)}: ${now} (${was}), so your window has moved.`,
    href: `/linen?from=${toIsoDate(change.day)}`,
  };
}

// The logins of the linen company that supplies a property, and its name.
// Nobody when the company doesn't use laundry or the property has none.
async function linenLogins(db: ScopedPrismaClient, propertyId: string) {
  const nobody = { logins: [] as { id: string }[], name: "" };
  if (!(await getOrgModules(db.organizationId)).laundry) return nobody;
  const property = await db.property.findUnique({
    where: { id: propertyId },
    select: { laundryFacilityId: true, nickname: true, name: true, address: true },
  });
  if (!property?.laundryFacilityId) return nobody;
  const logins = await db.user.findMany({
    where: { role: "LINEN", laundryFacilityId: property.laundryFacilityId },
    select: { id: true },
  });
  return { logins, name: propertyDisplayName(property) };
}

// For a clean held back while the office checks whether a guest is staying on,
// and for one that is wanted after all.
export async function linenStayOnNotices(
  db: ScopedPrismaClient,
  clean: LinenCleanSnapshot,
  what: "held" | "back",
): Promise<NotificationInput[]> {
  try {
    const day = clean.scheduledFor;
    if (!day || day < new Date(new Date().setHours(0, 0, 0, 0))) return [];
    const { logins, name } = await linenLogins(db, clean.propertyId);
    return logins.map((u) => ({
      userId: u.id,
      kind: "LINEN_SCHEDULE_CHANGED" as const,
      title: what === "held" ? `Clean on hold: ${name}` : `Clean back on: ${name}`,
      body:
        what === "held"
          ? `${dayLabel(day)} is being checked, so hold the linen unless it comes back.`
          : `${dayLabel(day)} is going ahead, so linen is needed there.`,
      href: `/linen?from=${toIsoDate(day)}`,
    }));
  } catch (err) {
    console.error("[linen notify] couldn't work out who to tell:", err);
    return [];
  }
}

// The notices to send for one clean's change: one per login of the linen
// company that supplies its property. Nothing when the company doesn't use
// laundry, the property has no linen company, or no login exists. Never
// throws: a notice is a side effect of a change that's already saved.
export async function linenNoticesFor(
  db: ScopedPrismaClient,
  before: LinenCleanSnapshot,
  after: LinenCleanSnapshot | null,
): Promise<NotificationInput[]> {
  try {
    const change = describeLinenChange(before, after);
    if (!change) return [];
    const { logins, name } = await linenLogins(db, before.propertyId);
    return logins.map((u) => linenNoticeFor(u.id, name, change));
  } catch (err) {
    console.error("[linen notify] couldn't work out who to tell:", err);
    return [];
  }
}
