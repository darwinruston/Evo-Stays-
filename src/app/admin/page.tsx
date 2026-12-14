import { stockSuits } from "@/lib/stockNeeds";
import { arrivalLabel } from "@/lib/arrival";
import Link from "next/link";
import { requireStaff } from "@/lib/authz";
import { getOrgModules } from "@/lib/modules";
import { propertyDisplayName } from "@/lib/address";
import { isRunningLow } from "@/lib/stock";
import { CleanList, type CleanRow } from "@/components/CleanList";
import { StayOnQuestions } from "@/components/StayOnQuestions";
import { card } from "@/lib/ui";
import { isCleanFinished, sameDayCounts, sameDayLabel } from "@/lib/cleans";
import { cleanPrep } from "@/lib/cleanPrep";
import { turnoversFor } from "@/lib/turnover";
import { toIsoDate, weekBounds } from "@/lib/schedule";
import { getAreaView } from "@/lib/areas";

export const metadata = { title: "Overview" };

export default async function AdminHomePage() {
  const { session, db } = await requireStaff();
  const modules = await getOrgModules(session.user.organizationId);
  const { start, end } = weekBounds();
  // Everything but the client count follows the areas this person has chosen.
  const { property: inArea } = await getAreaView(session.user.organizationId, session.user.id);

  const [clients, properties, upcoming, unscheduled, stockLevels, openIssues, thisWeek] = await Promise.all([
    db.client.count(),
    db.property.count({ where: inArea }),
    db.clean.count({ where: { status: { in: ["PENDING", "IN_PROGRESS"] }, property: inArea } }),
    // Still needs a slot -- the one number here that means something is
    // waiting to be scheduled.
    db.clean.count({ where: { status: "PENDING", scheduledFor: null, property: inArea } }),
    // "Low" compares two columns on the same row, which SQLite can't express
    // in a where clause without raw SQL -- filtered in JS instead, see
    // src/lib/stock.ts.
    db.propertyStockLevel.findMany({
      where: { property: inArea },
      select: {
        propertyId: true,
        band: true,
        stockItem: { select: { name: true } },
        property: {
          select: { amenities: true, amenitiesCheckedAt: true, amenitiesSyncedAt: true, amenityAdded: true, amenityRemoved: true },
        },
      },
    }),
    db.issue.count({ where: { status: { not: "RESOLVED" }, property: inArea } }),
    db.clean.findMany({
      where: { scheduledFor: { gte: start, lt: end }, status: { not: "CANCELLED" }, property: inArea },
      orderBy: { scheduledFor: "asc" },
      include: {
        property: {
          select: {
            nickname: true, name: true,
            address: true,
            bedrooms: true,
            bathrooms: true,
            maxOccupancy: true,
            sofaBedSleeps: true,
            client: { select: { name: true } },
          },
        },
        assignedTo: { select: { name: true } },
      },
    }),
  ]);

  // A welcome pack item running low counts the same as a stock item.
  const lowWelcome = await db.propertyWelcomeItem.findMany({
    where: { property: inArea, band: { in: ["LOW", "NONE"] } },
    select: { propertyId: true },
  });
  const lowProperties = new Set([
    ...stockLevels.filter((l) => isRunningLow(l) && stockSuits(l.stockItem.name, l.property)).map((l) => l.propertyId),
    ...lowWelcome.map((w) => w.propertyId),
  ]).size;

  // Only unfinished cleans have a turnover worth flagging -- one pass over
  // the synced bookings for the whole list (see turnoversFor).
  const turnovers = await turnoversFor(db, thisWeek.filter((c) => !isCleanFinished(c.status)));
  const todayIso = toIsoDate(new Date());
  const sameDayToday = thisWeek.filter(
    (c) => c.scheduledFor && toIsoDate(c.scheduledFor) === todayIso && c.stayOn !== "ASK" && turnovers.get(c.id)?.sameDay,
  ).length;

  const tiles = [
    { href: "/admin/clients", label: "Clients", value: clients, watch: false },
    { href: "/admin/properties", label: "Properties", value: properties, watch: false },
    { href: "/admin/cleans", label: "Cleans outstanding", value: upcoming, watch: false },
    { href: "/admin/cleans", label: "Unscheduled cleans", value: unscheduled, watch: true },
    ...(modules.stock ? [{ href: "/admin/stock", label: "Properties running low", value: lowProperties, watch: true }] : []),
    { href: "/admin/issues", label: "Open issues", value: openIssues, watch: true },
    // Unfinished cleans today whose next guests also arrive today -- the
    // ones with a hard deadline. Reuses the week's turnovers map, since
    // today is inside that window.
    { href: "/admin/cleans", label: "Same-day turnovers today", value: sameDayToday, watch: true },
  ];

  const clashes = sameDayCounts(thisWeek);
  const thisWeekRows: CleanRow[] = thisWeek.map((c) => ({
    id: c.id,
    href: `/admin/cleans/${c.id}`,
    title: propertyDisplayName(c.property),
    subtitle: c.property.client.name,
    cleanerName: c.assignedTo?.name ?? "Unassigned",
    status: c.status,
    scheduledFor: c.scheduledFor,
    prep: isCleanFinished(c.status) ? null : cleanPrep(c.property, c.guestCount),
    turnover: turnovers.get(c.id) ?? null,
    clash: clashes.has(c.id) ? sameDayLabel(c.assignedTo?.name, clashes.get(c.id)!) : null,
    arrival: arrivalLabel(c),
    stayOnQuestion: c.stayOn === "ASK",
  }));

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Signed in as {session.user.name} · {session.user.role === "ADMIN" ? "Admin" : "Office"}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none">
        {tiles.map((t) => (
          <Link
            key={t.label}
            href={t.href}
            className={card(
              `border-l-4 p-5 transition-colors hover:bg-teal-50/50 ${t.watch && t.value > 0 ? "border-amber-400" : "border-teal-600"}`,
            )}
          >
            <p className="text-sm text-zinc-500">{t.label}</p>
            <p className={`mt-1 text-3xl font-semibold tracking-tight ${t.watch && t.value > 0 ? "text-amber-700" : "text-teal-900"}`}>
              {t.value}
            </p>
          </Link>
        ))}
      </div>

      <StayOnQuestions db={db} property={inArea} />

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-zinc-500">This week</h2>
          <Link href="/admin/cleans" className="text-sm text-zinc-500 hover:text-zinc-900">
            All cleans →
          </Link>
        </div>
        <CleanList cleans={thisWeekRows} empty="Nothing scheduled this week (Monday to Sunday)." />
      </section>
    </div>
  );
}
