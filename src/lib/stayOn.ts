// A guest who extends is often put through as a second booking starting the day
// the first one ends. They never check out, so the clean made for that day is
// not needed. Spotted here by the same guest name on both bookings: the clean is
// kept back from the cleaner and linen company, and the office is asked whether
// to keep or remove it. Nothing is removed without an answer, and if the
// bookings change afterwards the clean comes back by itself.

import type { Clean } from "@prisma/client";
import type { ScopedPrismaClient } from "@/lib/prisma";
import { propertyDisplayName } from "@/lib/address";
import { RESET_ARRIVAL } from "@/lib/arrival";
import { logAudit } from "@/lib/audit";
import { guestKey } from "@/lib/guestNames";
import { linenNoticesFor, linenStayOnNotices } from "@/lib/linenNotify";
import { cleanAssignedNotice, notify, staffUserIds, type NotificationInput } from "@/lib/notify";
import { calendarDayKey, formatScheduledFor, toIsoDate } from "@/lib/schedule";

// How long after a stay ends its guest's name is kept.
const KEEP_NAMES_DAYS = 30;
// Unanswered this close to the clean, the office is reminded.
const REMIND_WITHIN_MS = 36 * 60 * 60 * 1000;

type PropertyRef = { nickname: string | null; name: string | null; address: string };

type Stay = {
  guestName: string | null;
  guest: string | null;
  checkInDay: string;
  checkOutDay: string;
  checkOut: Date;
  // Confirmed and not cancelled.
  live: boolean;
  clean: Clean | null;
};

async function staysAt(db: ScopedPrismaClient, propertyId: string, since: Date): Promise<Stay[]> {
  const [reservations, events] = await Promise.all([
    db.syncedPmsReservation.findMany({ where: { propertyId, checkOut: { gte: since } }, include: { clean: true } }),
    db.syncedBookingEvent.findMany({
      where: { feed: { propertyId }, checkOut: { gte: since } },
      include: { clean: true },
    }),
  ]);
  const toStay = (
    row: { guestName: string | null; checkIn: Date; checkOut: Date; clean: Clean | null },
    live: boolean,
  ): Stay => ({
    guestName: row.guestName,
    guest: guestKey(row.guestName),
    checkInDay: calendarDayKey(row.checkIn),
    checkOutDay: calendarDayKey(row.checkOut),
    checkOut: row.checkOut,
    live,
    clean: row.clean,
  });
  return [
    ...reservations.map((r) => toStay(r, !r.cancelled && r.confirmed)),
    ...events.map((e) => toStay(e, !e.cancelled)),
  ];
}

// The booking by the same guest that starts the day this one ends, if any. It
// has to end later, so the same booking seen through two sources never counts.
function stayingOn(stays: Stay[], stay: Stay): Stay | undefined {
  if (!stay.live || !stay.guest) return undefined;
  return stays.find(
    (other) =>
      other !== stay &&
      other.live &&
      other.guest === stay.guest &&
      other.checkInDay === stay.checkOutDay &&
      other.checkOutDay > stay.checkOutDay,
  );
}

function cleanerNotice(
  clean: Clean,
  property: PropertyRef,
  kind: "CLEAN_UNASSIGNED" | "CLEAN_CANCELLED",
  title: string,
  body: string,
): NotificationInput[] {
  if (!clean.assignedToId) return [];
  // No link: the clean is not one they can open.
  return [{ userId: clean.assignedToId, kind, title: `${title}: ${propertyDisplayName(property)}`, body }];
}

function day(date: Date | null): string {
  return date ? formatScheduledFor(date) : "The clean";
}

// Somebody had already been shown this clean, and it is wanted after all.
async function backOnNotices(db: ScopedPrismaClient, clean: Clean, property: PropertyRef): Promise<NotificationInput[]> {
  const ref = { id: clean.id, scheduledFor: clean.scheduledFor, property };
  return [
    ...(clean.assignedToId
      ? cleanAssignedNotice(clean.assignedToId, ref, clean.stayOnWasSeen ? "reinstated" : "new")
      : []),
    ...(clean.stayOnWasSeen ? await linenStayOnNotices(db, clean, "back") : []),
  ];
}

// Brings every clean at one property into line with its bookings. Run after
// each sync. `createdNow` is the cleans that sync has only just made, which
// nobody has been shown yet. Returns what there is to tell people, to be sent
// with the rest of the sync's notices.
export async function reconcileStayOns(
  db: ScopedPrismaClient,
  propertyId: string,
  actorId: string,
  createdNow: Set<string> = new Set(),
): Promise<NotificationInput[]> {
  const now = new Date();
  const since = new Date(now.getTime() - KEEP_NAMES_DAYS * 24 * 60 * 60 * 1000);

  // Names are only needed around the stay itself.
  await db.syncedPmsReservation.updateMany({
    where: { propertyId, checkOut: { lt: since }, guestName: { not: null } },
    data: { guestName: null },
  });
  await db.syncedBookingEvent.updateMany({
    where: { feed: { propertyId }, checkOut: { lt: since }, guestName: { not: null } },
    data: { guestName: null },
  });

  const stays = await staysAt(db, propertyId, since);
  if (!stays.some((s) => s.clean && (s.guest || s.clean.stayOn !== "NONE"))) return [];

  const property = await db.property.findUniqueOrThrow({
    where: { id: propertyId },
    select: { nickname: true, name: true, address: true },
  });
  const today = toIsoDate(now);
  const staffIds = await staffUserIds(db);
  const notices: NotificationInput[] = [];

  for (const stay of stays) {
    const clean = stay.clean;
    if (!clean) continue;
    const next = stayingOn(stays, stay);
    const onCheckout = !!clean.scheduledFor && calendarDayKey(clean.scheduledFor) === stay.checkOutDay;
    // The clean falls on a day the guest is not actually leaving.
    const notLeaving = !!next && onCheckout;

    if (clean.stayOn === "NONE") {
      if (!notLeaving || clean.status !== "PENDING" || stay.checkOutDay < today) continue;
      const wasSeen = !createdNow.has(clean.id);
      const soon = clean.scheduledFor!.getTime() - now.getTime() < REMIND_WITHIN_MS;
      const held = await db.clean.updateMany({
        where: { id: clean.id, stayOn: "NONE", status: "PENDING" },
        data: { stayOn: "ASK", stayOnWasSeen: wasSeen, stayOnRemindedAt: soon ? now : null },
      });
      if (held.count === 0) continue;
      await logAudit(db, {
        actorId,
        entityType: "Clean",
        entityId: clean.id,
        summary: `Held back: ${stay.guestName} has another booking starting the same day`,
      });
      notices.push(
        ...staffIds.map((userId) => ({
          userId,
          kind: "STAY_ON_CHECK" as const,
          title: `Same guest staying on? ${propertyDisplayName(property)}`,
          body: `${stay.guestName} has a booking ending and another starting on ${day(clean.scheduledFor)}. Choose whether to keep the clean.`,
          href: `/admin/cleans/${clean.id}`,
        })),
      );
      if (wasSeen) {
        notices.push(
          ...cleanerNotice(
            clean,
            property,
            "CLEAN_UNASSIGNED",
            "Clean on hold",
            `${day(clean.scheduledFor)}: the office is checking whether it is needed. Don't go unless it comes back.`,
          ),
          ...(await linenStayOnNotices(db, clean, "held")),
        );
      }
      continue;
    }

    if (clean.stayOn === "ASK") {
      if (clean.status === "CANCELLED") {
        await db.clean.update({ where: { id: clean.id }, data: { stayOn: next ? "REMOVED" : "NONE" } });
      } else if (clean.status !== "PENDING") {
        await db.clean.update({ where: { id: clean.id }, data: { stayOn: "NONE" } });
      } else if (!notLeaving) {
        // The bookings changed before anyone answered: an ordinary clean again.
        await db.clean.update({ where: { id: clean.id }, data: { stayOn: "NONE" } });
        await logAudit(db, {
          actorId,
          entityType: "Clean",
          entityId: clean.id,
          summary: "No longer held back: the bookings have changed",
        });
        notices.push(...(await backOnNotices(db, clean, property)));
      }
      continue;
    }

    if (clean.stayOn === "KEPT") {
      if (!notLeaving) await db.clean.update({ where: { id: clean.id }, data: { stayOn: "NONE" } });
      continue;
    }

    // REMOVED.
    if (clean.status !== "CANCELLED") {
      await db.clean.update({ where: { id: clean.id }, data: { stayOn: "KEPT" } });
    } else if (notLeaving) {
      continue;
    } else if (!stay.live) {
      // The booking itself has gone, so there is nothing to bring back.
      await db.clean.update({ where: { id: clean.id }, data: { stayOn: "NONE" } });
    } else if (stay.checkOutDay >= today) {
      if (next) {
        // Moved, and still followed on by the same guest: stays removed.
        await db.clean.update({ where: { id: clean.id }, data: { scheduledFor: stay.checkOut } });
        continue;
      }
      // The guest is leaving after all, so the clean is wanted again.
      const back = await db.clean.update({
        where: { id: clean.id },
        data: { status: "PENDING", stayOn: "NONE", scheduledFor: stay.checkOut, atRiskNotifiedAt: null, ...RESET_ARRIVAL },
      });
      await logAudit(db, {
        actorId,
        entityType: "Clean",
        entityId: clean.id,
        summary: "Put back: the guest's bookings have changed, so a clean is needed",
      });
      notices.push(
        ...staffIds.map((userId) => ({
          userId,
          kind: "STAY_ON_CHECK" as const,
          title: `Clean put back: ${propertyDisplayName(property)}`,
          body: `${day(back.scheduledFor)}. The bookings changed, so the guest is no longer staying on.`,
          href: `/admin/cleans/${clean.id}`,
        })),
        ...(await backOnNotices(db, back, property)),
      );
    }
  }

  return notices;
}

const WITH_PROPERTY = { property: { select: { nickname: true, name: true, address: true } } } as const;

// The office's answers. Each returns false where there was nothing left to
// answer, say because a colleague got there first.
export async function keepStayOnClean(db: ScopedPrismaClient, cleanId: string, actorId: string): Promise<boolean> {
  const kept = await db.clean.updateMany({
    where: { id: cleanId, stayOn: "ASK", status: "PENDING" },
    data: { stayOn: "KEPT" },
  });
  if (kept.count === 0) return false;
  const clean = await db.clean.findUniqueOrThrow({ where: { id: cleanId }, include: WITH_PROPERTY });
  await logAudit(db, { actorId, entityType: "Clean", entityId: cleanId, summary: "Kept, although the same guest is booked either side" });
  await notify(db, await backOnNotices(db, clean, clean.property));
  return true;
}

export async function removeStayOnClean(db: ScopedPrismaClient, cleanId: string, actorId: string): Promise<boolean> {
  const removed = await db.clean.updateMany({
    where: { id: cleanId, stayOn: "ASK", status: "PENDING" },
    data: { stayOn: "REMOVED", status: "CANCELLED" },
  });
  if (removed.count === 0) return false;
  const clean = await db.clean.findUniqueOrThrow({ where: { id: cleanId }, include: WITH_PROPERTY });
  await logAudit(db, { actorId, entityType: "Clean", entityId: cleanId, summary: "Removed: the same guest is staying on" });
  if (clean.stayOnWasSeen) {
    await notify(db, [
      ...cleanerNotice(
        clean,
        clean.property,
        "CLEAN_CANCELLED",
        "Clean cancelled",
        `${day(clean.scheduledFor)}. The same guest is staying on, so there is no need to go.`,
      ),
      ...(await linenNoticesFor(
        db,
        { ...clean, status: "PENDING", stayOn: "NONE" },
        { ...clean, status: "CANCELLED" },
      )),
    ]);
  }
  return true;
}

// Taking back "remove".
export async function restoreStayOnClean(db: ScopedPrismaClient, cleanId: string, actorId: string): Promise<boolean> {
  const restored = await db.clean.updateMany({
    where: { id: cleanId, stayOn: "REMOVED", status: "CANCELLED" },
    data: { stayOn: "KEPT", status: "PENDING", atRiskNotifiedAt: null, ...RESET_ARRIVAL },
  });
  if (restored.count === 0) return false;
  const clean = await db.clean.findUniqueOrThrow({ where: { id: cleanId }, include: WITH_PROPERTY });
  await logAudit(db, { actorId, entityType: "Clean", entityId: cleanId, summary: "Put back by the office" });
  await notify(db, await backOnNotices(db, clean, clean.property));
  return true;
}

// Run by the scheduler: a question still unanswered as the day comes round.
export async function checkStayOnQuestions(db: ScopedPrismaClient, now = new Date()): Promise<number> {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const cleans = await db.clean.findMany({
    where: {
      stayOn: "ASK",
      status: "PENDING",
      stayOnRemindedAt: null,
      scheduledFor: { gte: startOfToday, lt: new Date(now.getTime() + REMIND_WITHIN_MS) },
    },
    include: WITH_PROPERTY,
  });
  if (cleans.length === 0) return 0;
  const staffIds = await staffUserIds(db);
  await db.clean.updateMany({ where: { id: { in: cleans.map((c) => c.id) } }, data: { stayOnRemindedAt: now } });
  await notify(
    db,
    cleans.flatMap((clean) =>
      staffIds.map((userId) => ({
        userId,
        kind: "STAY_ON_CHECK" as const,
        title: `Still to decide: ${propertyDisplayName(clean.property)}`,
        body: `The clean on ${day(clean.scheduledFor)} is hidden from the cleaner until you keep or remove it.`,
        href: `/admin/cleans/${clean.id}`,
      })),
    ),
  );
  return cleans.length;
}
