import { arrivalLabel } from "@/lib/arrival";
import { requireCleaner } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { CleanList, type CleanRow } from "@/components/CleanList";
import { isCleanFinished } from "@/lib/cleans";
import { cleanPrep } from "@/lib/cleanPrep";
import { turnoversFor } from "@/lib/turnover";
import { SHOWN_TO_CLEANERS } from "@/lib/cleanVisibility";

export const metadata = { title: "My cleans" };

export default async function CleanerHomePage() {
  const { session, db } = await requireCleaner();

  const cleaner = await db.user.findUniqueOrThrow({
    where: { id: session.user.id },
    select: { scheduleHorizonDays: true },
  });
  // Only ever bounds how far ahead this shows -- never the past, so overdue
  // and completed work is unaffected regardless of this setting.
  const horizonCutoff =
    cleaner.scheduleHorizonDays !== null
      ? new Date(new Date().getTime() + cleaner.scheduleHorizonDays * 24 * 60 * 60 * 1000)
      : null;

  const cleans = await db.clean.findMany({
    where: {
      // Only ever this cleaner's own work -- never anyone else's.
      assignedToId: session.user.id,
      ...SHOWN_TO_CLEANERS,
      ...(horizonCutoff
        ? { OR: [{ scheduledFor: null }, { scheduledFor: { lte: horizonCutoff } }] }
        : {}),
    },
    orderBy: [{ scheduledFor: "asc" }, { createdAt: "asc" }],
    include: {
      property: {
        select: { nickname: true, name: true, address: true, bedrooms: true, bathrooms: true, maxOccupancy: true, sofaBedSleeps: true },
      },
    },
  });

  // Only unfinished cleans have a turnover worth flagging -- one pass over
  // the synced bookings for the whole list (see turnoversFor).
  const turnovers = await turnoversFor(db, cleans.filter((c) => !isCleanFinished(c.status)));
  const rows: CleanRow[] = cleans.map((c) => ({
    id: c.id,
    href: `/cleaner/cleans/${c.id}`,
    title: propertyDisplayName(c.property),
    status: c.status,
    scheduledFor: c.scheduledFor,
    prep: isCleanFinished(c.status) ? null : cleanPrep(c.property, c.guestCount),
    turnover: turnovers.get(c.id) ?? null,
    arrival: arrivalLabel(c, { forCleaner: true }),
  }));

  // Only worth a query when a horizon is actually set -- tells the cleaner
  // work exists past their own cutoff, rather than the list just quietly
  // ending and looking complete when it isn't.
  const hiddenCount = horizonCutoff
    ? await db.clean.count({
        where: { assignedToId: session.user.id, scheduledFor: { gt: horizonCutoff }, ...SHOWN_TO_CLEANERS },
      })
    : 0;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-lg font-semibold tracking-tight">My cleans</h1>
      <CleanList cleans={rows} empty="Nothing assigned to you yet." byColumn />
      {hiddenCount > 0 && (
        <p className="text-sm text-zinc-500">
          {hiddenCount} more {hiddenCount === 1 ? "clean is" : "cleans are"} scheduled further out
          than your {cleaner.scheduleHorizonDays}-day view.
        </p>
      )}
    </div>
  );
}
