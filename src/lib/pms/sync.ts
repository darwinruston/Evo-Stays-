import { addressWithUnit } from "@/lib/address";
import type { ScopedPrismaClient } from "@/lib/prisma";
import { getPmsAdapter } from "@/lib/pms/registry";
import { decryptPmsCredentials } from "@/lib/pms/credentials";
import { PmsAuthError } from "@/lib/pms/errors";
import type { PmsAdapter } from "@/lib/pms/types";
import { createCleanRecord } from "@/lib/cleans";
import { formatScheduledFor, sameCalendarDay } from "@/lib/schedule";
import { linenNoticesFor } from "@/lib/linenNotify";
import { RESET_ARRIVAL } from "@/lib/arrival";
import { logAudit } from "@/lib/audit";
import { reconcileStayOns } from "@/lib/stayOn";
import {
  notify,
  staffUserIds,
  newCleanNotices,
  cleanRescheduledNotice,
  cleanCancelledNotice,
  type NotificationInput,
} from "@/lib/notify";

// A reservation that checked out this recently is still worth reconciling
// (a late cancellation, say) -- older than that is outside anything a
// realistic syncHorizonDays would care about, so there's no point paying for
// an ever-growing full-history fetch the way an iCal feed never requires.
const LOOKBACK_DAYS = 7;

// Fetched this far past a property's limit, so that a guest's next booking is
// seen even when it ends beyond it.
const LOOK_PAST_HORIZON_DAYS = 90;

const AMENITIES_EVERY_MS = 24 * 60 * 60 * 1000;

// Reads a property's amenities from its booking system and stores them. False
// when there is nothing to read from, or it could not be read.
export async function syncAmenities(db: ScopedPrismaClient, propertyId: string): Promise<boolean> {
  const property = await db.property.findUniqueOrThrow({
    where: { id: propertyId },
    select: { pmsListingId: true, client: { select: { pmsProvider: true, pmsCredentials: true } } },
  });
  const { pmsProvider, pmsCredentials } = property.client;
  if (!property.pmsListingId || !pmsProvider || !pmsCredentials) return false;
  const adapter = getPmsAdapter(pmsProvider);
  if (!adapter.fetchAmenities) return false;
  const amenities = await adapter.fetchAmenities(decryptPmsCredentials(pmsCredentials), property.pmsListingId);
  if (!amenities) return false;
  await db.property.update({ where: { id: propertyId }, data: { amenities, amenitiesSyncedAt: new Date() } });
  return true;
}

// Adds the booking system's flat or unit number to a property's address. It only
// changes an address that is still as it was imported, so one edited by hand is
// left alone, and only when the number there is new or has changed, so taking it
// out by hand sticks. False when there is nothing to read from.
export async function syncPmsAddress(db: ScopedPrismaClient, propertyId: string, actorId: string): Promise<boolean> {
  const property = await db.property.findUniqueOrThrow({
    where: { id: propertyId },
    select: {
      address: true,
      pmsUnit: true,
      pmsListingId: true,
      client: { select: { pmsProvider: true, pmsCredentials: true } },
    },
  });
  const { pmsProvider, pmsCredentials } = property.client;
  if (!property.pmsListingId || !pmsProvider || !pmsCredentials) return false;
  const adapter = getPmsAdapter(pmsProvider);
  if (!adapter.fetchAddress) return false;
  const found = await adapter.fetchAddress(decryptPmsCredentials(pmsCredentials), property.pmsListingId);
  if (!found) return false;

  const asImported =
    property.address === found.address || property.address === addressWithUnit(property.pmsUnit, found.address);
  const full = addressWithUnit(found.unit, found.address);
  const change = found.unit !== property.pmsUnit && asImported && full !== property.address;

  await db.property.update({
    where: { id: propertyId },
    data: { pmsUnit: found.unit, pmsAddressCheckedAt: new Date(), ...(change ? { address: full } : {}) },
  });
  if (change) {
    await logAudit(db, {
      actorId,
      entityType: "Property",
      entityId: propertyId,
      summary: `Address updated from ${adapter.displayName}: ${full}`,
    });
  }
  return true;
}

// Node's fetch throws a bare `TypeError: fetch failed` for anything at the
// network layer (DNS, connection refused, TLS) -- accurate, but meaningless
// to whoever's staring at it on the property page. Translated here into
// something that tells staff what to actually do about it.
function describeSyncError(err: unknown, adapter: PmsAdapter): string {
  if (err instanceof PmsAuthError) {
    return `${adapter.displayName} rejected the credentials (${err.message}). Check them on the client.`;
  }
  if (err instanceof TypeError && err.message === "fetch failed") {
    return `Couldn't reach ${adapter.displayName}. Check your connection and try again shortly.`;
  }
  return err instanceof Error ? err.message : `Couldn't reach ${adapter.displayName}`;
}

// One pass over a single Property's linked PMS listing: fetch its
// reservations via that property's connected provider adapter, upsert a
// SyncedPmsReservation per reservation id (keyed on
// [propertyId, externalReservationId], so re-running this is idempotent),
// and create/update/cancel the Clean each one drives. Mirrors syncCalendarFeed
// in src/lib/icalSync.ts as closely as the data differs -- never throws, a
// fetch/decrypt/API failure is recorded as Property.pmsLastSyncError instead.
export async function syncPmsListing(
  db: ScopedPrismaClient,
  propertyId: string,
  triggeredById: string,
): Promise<void> {
  const property = await db.property.findUniqueOrThrow({
    where: { id: propertyId },
    select: {
      pmsListingId: true,
      syncHorizonDays: true,
      amenitiesSyncedAt: true,
      pmsAddressCheckedAt: true,
      nickname: true,
      name: true,
      address: true,
      client: { select: { pmsProvider: true, pmsCredentials: true } },
    },
  });
  const propertyRef = { nickname: property.nickname, name: property.name, address: property.address };

  // Defence in depth -- the action calling this already checks both, but a
  // property can be reached here from the unattended scheduler too, which
  // has no form to validate ahead of time.
  if (property.pmsListingId === null) {
    await db.property.update({
      where: { id: propertyId },
      data: { pmsLastSyncError: "No PMS listing configured on this property" },
    });
    return;
  }
  if (!property.client.pmsProvider || !property.client.pmsCredentials) {
    await db.property.update({
      where: { id: propertyId },
      data: { pmsLastSyncError: "No PMS connected on this client" },
    });
    return;
  }

  const adapter = getPmsAdapter(property.client.pmsProvider);

  // Amenities change rarely, so they are read at most once a day (and straight
  // away for a new property). Kept apart from the reservations: a problem
  // reading them never affects the cleans.
  if (!property.amenitiesSyncedAt || Date.now() - property.amenitiesSyncedAt.getTime() > AMENITIES_EVERY_MS) {
    await syncAmenities(db, propertyId).catch(() => undefined);
  }
  // The flat number, on the same once a day footing.
  if (!property.pmsAddressCheckedAt || Date.now() - property.pmsAddressCheckedAt.getTime() > AMENITIES_EVERY_MS) {
    await syncPmsAddress(db, propertyId, triggeredById).catch(() => undefined);
  }
  const horizon = property.syncHorizonDays;
  const cutoff = horizon !== null ? new Date(Date.now() + horizon * 24 * 60 * 60 * 1000) : null;
  const lookback = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  // Collected and sent as one batch at the end -- same reasoning as the
  // matching comment in syncCalendarFeed (src/lib/icalSync.ts).
  const notices: NotificationInput[] = [];
  const staffIds = await staffUserIds(db);
  const createdNow = new Set<string>();
  const newClean = async (checkOut: Date, guests: number | null) => {
    const clean = await createCleanRecord(db, {
      propertyId,
      createdById: triggeredById,
      scheduledFor: checkOut,
      guestCount: guests,
    });
    createdNow.add(clean.id);
    notices.push(...newCleanNotices(clean, { staffIds }));
    return clean;
  };

  try {
    const credentials = decryptPmsCredentials(property.client.pmsCredentials);
    const fetchUntil = cutoff && new Date(cutoff.getTime() + LOOK_PAST_HORIZON_DAYS * 24 * 60 * 60 * 1000);
    const reservations = await adapter.fetchReservations(credentials, property.pmsListingId, lookback, fetchUntil);

    for (const reservation of reservations) {
      const { checkIn, checkOut, outcome, guestName } = reservation;
      const confirmed = outcome === "active";
      const withinHorizon = cutoff === null || checkOut <= cutoff;

      const existing = await db.syncedPmsReservation.findUnique({
        where: {
          propertyId_externalReservationId: { propertyId, externalReservationId: reservation.externalId },
        },
        include: { clean: true },
      });

      // First sighting of this reservation. A pending/cancelled one is only
      // tracked -- see each adapter's outcome classification -- so a later
      // flip to active is seen as a change below, not mistaken for brand new.
      if (!existing) {
        if (confirmed && withinHorizon) {
          const clean = await newClean(checkOut, reservation.guests);
          await db.syncedPmsReservation.create({
            data: {
              organizationId: db.organizationId,
              propertyId,
              externalReservationId: reservation.externalId,
              status: reservation.status,
              checkIn,
              checkOut,
              guests: reservation.guests,
              guestName,
              confirmed,
              cleanId: clean.id,
            },
          });
        } else {
          await db.syncedPmsReservation.create({
            data: {
              organizationId: db.organizationId,
              propertyId,
              externalReservationId: reservation.externalId,
              status: reservation.status,
              checkIn,
              checkOut,
              guests: reservation.guests,
              guestName,
              confirmed,
              awaitingHorizon: confirmed && !withinHorizon,
              cancelled: outcome === "cancelled",
            },
          });
        }
        continue;
      }

      // Kept apart from the test below: neither of these changes the clean.
      if (existing.guestName !== guestName || existing.confirmed !== confirmed) {
        await db.syncedPmsReservation.update({ where: { id: existing.id }, data: { guestName, confirmed } });
      }

      const changed =
        existing.status !== reservation.status ||
        existing.checkIn.getTime() !== checkIn.getTime() ||
        existing.checkOut.getTime() !== checkOut.getTime();
      if (!changed) {
        // A booking that was too far ahead for a clean has now come into range.
        if (existing.awaitingHorizon && confirmed && !existing.clean && withinHorizon) {
          const clean = await newClean(checkOut, reservation.guests);
          await db.syncedPmsReservation.update({
            where: { id: existing.id },
            data: { cleanId: clean.id, awaitingHorizon: false },
          });
        }
        continue;
      }

      // First confirmation (pending -> active) with no Clean yet behaves
      // like a brand-new booking.
      if (confirmed && !existing.clean && withinHorizon) {
        const clean = await newClean(checkOut, reservation.guests);
        await db.syncedPmsReservation.update({
          where: { id: existing.id },
          data: {
            status: reservation.status,
            checkIn,
            checkOut,
            guests: reservation.guests,
            cleanId: clean.id,
            awaitingHorizon: false,
          },
        });
        continue;
      }

      await db.syncedPmsReservation.update({
        where: { id: existing.id },
        data: {
          status: reservation.status,
          checkIn,
          checkOut,
          guests: reservation.guests,
          cancelled: outcome === "cancelled",
          awaitingHorizon: confirmed && !existing.clean && !withinHorizon,
        },
      });
      // Only a still-PENDING clean is ours to move or cancel -- one already
      // in progress or completed reflects real work done against the old
      // booking state.
      if (existing.clean && existing.clean.status === "PENDING") {
        if (outcome === "cancelled") {
          await db.clean.update({ where: { id: existing.clean.id }, data: { status: "CANCELLED" } });
          await logAudit(db, {
            actorId: triggeredById,
            entityType: "Clean",
            entityId: existing.clean.id,
            summary: `Cancelled: ${adapter.displayName} reservation status changed to "${reservation.status}"`,
          });
          notices.push(
            ...(await linenNoticesFor(db, existing.clean, { ...existing.clean, status: "CANCELLED" })),
          );
          if (existing.clean.assignedToId) {
            notices.push(
              ...cleanCancelledNotice(
                existing.clean.assignedToId,
                { id: existing.clean.id, scheduledFor: existing.clean.scheduledFor, property: propertyRef },
                { reason: "The booking was cancelled." },
              ),
            );
          }
        } else if (existing.clean.scheduledFor?.getTime() !== checkOut.getTime()) {
          // Only when the checkout itself moved -- the "changed" test above
          // also fires on a check-in or status change that leaves the clean
          // where it is. atRiskNotifiedAt cleared on a day change for the
          // same reason as in syncCalendarFeed.
          await db.clean.update({
            where: { id: existing.clean.id },
            data: {
              scheduledFor: checkOut,
              ...RESET_ARRIVAL,
              ...(sameCalendarDay(existing.clean.scheduledFor, checkOut) ? {} : { atRiskNotifiedAt: null }),
            },
          });
          await logAudit(db, {
            actorId: triggeredById,
            entityType: "Clean",
            entityId: existing.clean.id,
            summary: `Rescheduled to ${formatScheduledFor(checkOut)} (${adapter.displayName} sync)`,
          });
          notices.push(
            ...(await linenNoticesFor(db, existing.clean, {
              ...existing.clean,
              scheduledFor: checkOut,
              plannedArrivalAt: null,
            })),
          );
          if (existing.clean.assignedToId) {
            notices.push(
              ...cleanRescheduledNotice(
                existing.clean.assignedToId,
                { id: existing.clean.id, scheduledFor: checkOut, property: propertyRef },
                existing.clean.scheduledFor,
              ),
            );
          }
        }
      }
    }

    notices.push(...(await reconcileStayOns(db, propertyId, triggeredById, createdNow)));

    await db.property.update({
      where: { id: propertyId },
      data: { pmsLastSyncedAt: new Date(), pmsLastSyncError: null },
    });
  } catch (err) {
    await db.property.update({
      where: { id: propertyId },
      data: { pmsLastSyncError: describeSyncError(err, adapter) },
    });
  } finally {
    await notify(db, notices);
  }
}
