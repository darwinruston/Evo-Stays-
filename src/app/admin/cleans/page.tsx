import { arrivalLabel } from "@/lib/arrival";
import Link from "next/link";
import type { Prisma, CleanStatus } from "@prisma/client";
import { requireStaff } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { CleanList, type CleanRow } from "@/components/CleanList";
import { CleanFilters } from "@/components/CleanFilters";
import { StayOnQuestions } from "@/components/StayOnQuestions";
import { button } from "@/lib/ui";
import { CLEAN_STATUS_LABELS, isCleanFinished, sameDayCounts, sameDayLabel } from "@/lib/cleans";
import { cleanPrep } from "@/lib/cleanPrep";
import { turnoversFor } from "@/lib/turnover";
import { getAreaView } from "@/lib/areas";

export const metadata = { title: "Cleans" };

export default async function CleansPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; propertyId?: string; cleanerId?: string }>;
}) {
  const { session, db } = await requireStaff();
  const { status, propertyId, cleanerId } = await searchParams;
  const view = await getAreaView(session.user.organizationId, session.user.id);
  const inArea = view.property;

  const where: Prisma.CleanWhereInput = {};
  if (status && Object.hasOwn(CLEAN_STATUS_LABELS, status)) where.status = status as CleanStatus;
  // Asking for one property shows it wherever it is.
  if (propertyId) where.propertyId = propertyId;
  else where.property = inArea;
  if (cleanerId === "unassigned") where.assignedToId = null;
  else if (cleanerId) where.assignedToId = cleanerId;

  const hasFilters = !!(status || propertyId || cleanerId);

  // Carried onto each clean's own link so its detail page can send "← Cleans"
  // back to this exact filtered view instead of always resetting to the
  // unfiltered list -- see the matching reconstruction in
  // src/app/admin/cleans/[id]/page.tsx.
  const filterParams = new URLSearchParams();
  if (status) filterParams.set("status", status);
  if (propertyId) filterParams.set("propertyId", propertyId);
  if (cleanerId) filterParams.set("cleanerId", cleanerId);
  const filterQuery = filterParams.toString();

  const [cleans, properties, cleaners] = await Promise.all([
    db.clean.findMany({
      where,
      orderBy: [{ scheduledFor: "asc" }, { createdAt: "asc" }],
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
    db.property.findMany({
      // The one being looked at stays in the dropdown even if it is outside the view.
      where: propertyId && view.filtered ? { OR: [inArea, { id: propertyId }] } : inArea,
      orderBy: [{ client: { name: "asc" } }, { createdAt: "asc" }],
      select: { id: true, nickname: true, name: true, address: true, client: { select: { name: true } } },
    }),
    db.user.findMany({
      where: { role: "CLEANER" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  // Only unfinished cleans have a turnover worth flagging -- one pass over
  // the synced bookings for the whole list (see turnoversFor).
  const turnovers = await turnoversFor(db, cleans.filter((c) => !isCleanFinished(c.status)));
  const clashes = sameDayCounts(cleans);
  const rows: CleanRow[] = cleans.map((c) => ({
    id: c.id,
    href: `/admin/cleans/${c.id}${filterQuery ? `?${filterQuery}` : ""}`,
    title: propertyDisplayName(c.property),
    subtitle: c.property.client.name,
    cleanerName: c.assignedTo?.name ?? "Unassigned",
    status: c.status,
    scheduledFor: c.scheduledFor,
    prep: isCleanFinished(c.status) ? null : cleanPrep(c.property, c.guestCount),
    clash: clashes.has(c.id) ? sameDayLabel(c.assignedTo?.name, clashes.get(c.id)!) : null,
    turnover: turnovers.get(c.id) ?? null,
    arrival: arrivalLabel(c),
    stayOnQuestion: c.stayOn === "ASK",
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Cleans</h1>
        <Link href="/admin/cleans/new" className={button("primary", "sm")}>
          Schedule a clean
        </Link>
      </div>

      {!hasFilters && <StayOnQuestions db={db} property={inArea} />}

      <CleanFilters
        properties={properties.map((p) => ({
          id: p.id,
          label: `${p.client.name} · ${propertyDisplayName(p)}`,
        }))}
        cleaners={cleaners}
      />

      <CleanList
        cleans={rows}
        empty={hasFilters ? "No cleans match these filters." : "No cleans scheduled yet."}
        flat={hasFilters}
        clearOverdueHref="/admin/cleans/overdue"
      />
    </div>
  );
}
