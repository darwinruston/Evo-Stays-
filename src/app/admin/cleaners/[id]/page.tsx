import { ConfirmAction } from "@/components/ConfirmAction";
import { arrivalLabel } from "@/lib/arrival";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff, staffMetadataDb } from "@/lib/authz";
import { AddPropertyForm } from "@/components/AddPropertyForm";
import { Avatar } from "@/components/Avatar";
import { DesignatedPropertyRow } from "@/components/DesignatedPropertyRow";
import { currencySymbol } from "@/lib/region";
import { EditableNumberField } from "@/components/EditableNumberField";
import { EditableToggle } from "@/components/EditableToggle";
import { EditCleanerDetailsForm } from "@/components/EditCleanerDetailsForm";
import { InfoTooltip } from "@/components/InfoTooltip";
import { ReassignForm } from "@/components/ReassignForm";
import { propertyDisplayName, propertyFullName } from "@/lib/address";
import { CleanList, type CleanRow } from "@/components/CleanList";
import { formatCurrency } from "@/lib/invoices";
import { formatDate } from "@/lib/schedule";
import { badge, card, inputCompact } from "@/lib/ui";
import { isCleanFinished, sameDayCounts, sameDayLabel } from "@/lib/cleans";
import { ACTIVE_CLEANER, companyNameOf } from "@/lib/cleaningTeams";
import { cleanPrep } from "@/lib/cleanPrep";
import { turnoversFor } from "@/lib/turnover";
import {
  deleteCleaner,
  updateCleaner,
  updateCleanerRate,
  updateCleanerScheduleHorizon,
  updateCleanerAdjustHours,
  updateCleanerDelegation,
  assignCleanerProperty,
  removeCleanerProperty,
  reassignUpcomingCleans,
  reassignPropertyCleansToCleaner,
  updateCleanerPropertyFee,
} from "../actions";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await staffMetadataDb();
  if (!db) return { title: "Cleaner" };
  const cleaner = await db.user.findUnique({ where: { id }, select: { name: true } });
  return { title: cleaner?.name ?? "Cleaner" };
}

export default async function CleanerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { db } = await requireStaff();
  const { id } = await params;

  const cleaner = await db.user.findUnique({
    where: { id, role: "CLEANER" },
    include: {
      assignedCleans: {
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
        },
      },
      designatedProperties: {
        orderBy: { createdAt: "asc" },
        include: { property: { select: { id: true, nickname: true, name: true, address: true, client: { select: { name: true } } } } },
      },
      teamLead: { select: { id: true, name: true, companyName: true } },
      teamMembers: {
        where: { removedAt: null },
        orderBy: { name: "asc" },
        select: { id: true, name: true, email: true, invitePending: true },
      },
      unavailability: {
        where: { date: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } },
        orderBy: { date: "asc" },
      },
    },
  });
  if (!cleaner) notFound();

  // Only unfinished cleans have a turnover worth flagging -- one pass over
  // the synced bookings for the whole list (see turnoversFor).
  const turnovers = await turnoversFor(db, cleaner.assignedCleans.filter((c) => !isCleanFinished(c.status)));
  const clashes = sameDayCounts(cleaner.assignedCleans);
  const rows: CleanRow[] = cleaner.assignedCleans.map((c) => ({
    id: c.id,
    href: `/admin/cleans/${c.id}`,
    title: propertyDisplayName(c.property),
    subtitle: c.property.client.name,
    status: c.status,
    scheduledFor: c.scheduledFor,
    prep: isCleanFinished(c.status) ? null : cleanPrep(c.property, c.guestCount),
    clash: clashes.has(c.id) ? sameDayLabel(cleaner.name, clashes.get(c.id)!) : null,
    turnover: turnovers.get(c.id) ?? null,
    arrival: arrivalLabel(c),
  }));

  const designatedPropertyIds = new Set(cleaner.designatedProperties.map((d) => d.propertyId));
  const availableProperties = await db.property.findMany({
    where: { id: { notIn: [...designatedPropertyIds] } },
    orderBy: { name: "asc" },
    select: { id: true, nickname: true, name: true, address: true, client: { select: { name: true } } },
  });

  const otherCleaners = await db.user.findMany({
    where: { ...ACTIVE_CLEANER, id: { not: cleaner.id } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const pendingCount = cleaner.assignedCleans.filter((c) => c.status === "PENDING").length;

  // How many of each designated property's upcoming cleans aren't this
  // cleaner's yet -- what "Move cleans here" would actually pick up. Only
  // designating someone (assignCleanerProperty) never touches existing
  // work, so this can be non-zero right after a fresh designation.
  // `OR [null, not: id]` for the same reason as reassignPropertyCleansToCleaner:
  // a plain `not` excludes Unassigned cleans under SQL's NULL semantics.
  const movablePendingCounts =
    cleaner.designatedProperties.length > 0
      ? await db.clean.groupBy({
          by: ["propertyId"],
          where: {
            propertyId: { in: cleaner.designatedProperties.map((d) => d.propertyId) },
            status: "PENDING",
            OR: [{ assignedToId: null }, { assignedToId: { not: cleaner.id } }],
          },
          _count: { _all: true },
        })
      : [];
  const movablePendingCountByProperty = new Map(
    movablePendingCounts.map((c) => [c.propertyId, c._count._all]),
  );

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href="/admin/team" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← People
        </Link>
        <div className="mt-2 flex items-start gap-4">
          <Avatar name={cleaner.name} size={56} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{cleaner.name}</h1>
            <p className="mt-0.5 text-sm text-zinc-500">
              {cleaner.email}
              {cleaner.hourlyRate !== null && ` · ${formatCurrency(cleaner.hourlyRate)}/hr`}
            </p>
            <EditCleanerDetailsForm
              action={updateCleaner.bind(null, cleaner.id)}
              name={cleaner.name}
              email={cleaner.email}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2 lg:grid-rows-[auto_1fr] [&>*]:min-w-0">
        <div className="flex flex-col gap-8 lg:col-start-1">
          <div className="flex flex-wrap gap-4">
            {cleaner.teamLead ? (
              <section className={card("flex flex-col gap-1 p-4")}>
                <h2 className="text-sm font-medium">Works for</h2>
                <p className="text-sm">
                  <Link href={`/admin/cleaners/${cleaner.teamLead.id}`} className="underline underline-offset-2">
                    {companyNameOf(cleaner.teamLead)}
                  </Link>
                </p>
                <p className="text-xs text-zinc-500">Their work is invoiced to the company, at its rate.</p>
              </section>
            ) : (
              <section className={card("flex flex-col gap-1 p-4")}>
                <label htmlFor="hourlyRate" className="flex items-center gap-1.5 text-sm font-medium">
                  Hourly rate
                  <InfoTooltip text="Used to generate invoices, see the Invoices page. Changing it only affects invoices generated after today." />
                </label>
                <EditableNumberField
                  id="hourlyRate"
                  fieldName="hourlyRate"
                  action={updateCleanerRate.bind(null, cleaner.id)}
                  value={cleaner.hourlyRate}
                  displayValue={cleaner.hourlyRate !== null ? `${formatCurrency(cleaner.hourlyRate)}/hr` : "Not set"}
                  placeholder="e.g. 15.00"
                  step="0.01"
                />
              </section>
            )}

            <section className={card("flex flex-col gap-1 p-4")}>
              <label htmlFor="scheduleHorizonDays" className="flex items-center gap-1.5 text-sm font-medium">
                Schedule horizon
                <InfoTooltip text='Days ahead "My cleans" shows on their schedule. Leave blank to show everything; overdue and past work always shows either way.' />
              </label>
              <EditableNumberField
                id="scheduleHorizonDays"
                fieldName="scheduleHorizonDays"
                action={updateCleanerScheduleHorizon.bind(null, cleaner.id)}
                value={cleaner.scheduleHorizonDays}
                displayValue={
                  cleaner.scheduleHorizonDays !== null ? `${cleaner.scheduleHorizonDays} days` : "Shows everything"
                }
                placeholder="e.g. 14"
              />
            </section>
          </div>

          <section className={card("flex flex-col gap-2 p-4")}>
            <h2 className="flex items-center gap-1.5 text-sm font-medium">
              Changing their own hours
              <InfoTooltip text="At the end of a clean this cleaner is shown how long everyone was there, and can lower the paid time, for example when one of a pair was out watching the car. It can only go down, you see every change on the clean and in the activity log, and you can put it back until the visit is invoiced." />
            </h2>
            <EditableToggle
              fieldName="canAdjustHours"
              action={updateCleanerAdjustHours.bind(null, cleaner.id)}
              value={cleaner.canAdjustHours}
              label="Can change their hours at check-out"
              onText="On: they can change their hours at check-out"
              offText="Off: their hours are worked out for them"
            />
          </section>

          {!cleaner.teamLead && (
            <section className={card("flex flex-col gap-2 p-4")}>
              <h2 className="flex items-center gap-1.5 text-sm font-medium">
                Their own staff
                <InfoTooltip text="For a cleaning company. Switched on, this account gets a My staff page where it adds its own people, who each get their own login, and hands its cleans to them. Give cleans and properties to this account as usual. You can see who attended, with their stock and photos. Their work is invoiced to this account at its rate. Switching it off leaves their staff as ordinary cleaners." />
              </h2>
              <EditableToggle
                fieldName="canDelegate"
                action={updateCleanerDelegation.bind(null, cleaner.id)}
                value={cleaner.canDelegate}
                label="Has their own staff and hands cleans to them"
                onText={`On${cleaner.companyName ? `: ${cleaner.companyName}` : ""}`}
                offText="Off: they do their cleans themselves"
              >
                <label className="flex flex-col gap-1 text-xs text-zinc-500">
                  Company name (optional)
                  <input name="companyName" defaultValue={cleaner.companyName ?? ""} maxLength={100} className={inputCompact} />
                </label>
              </EditableToggle>
              {cleaner.canDelegate &&
                (cleaner.teamMembers.length === 0 ? (
                  <p className="text-sm text-zinc-500">No staff added yet. They add them from their My staff page.</p>
                ) : (
                  <ul className="flex flex-col gap-1 border-t border-black/5 pt-2 text-sm">
                    {cleaner.teamMembers.map((m) => (
                      <li key={m.id}>
                        <Link href={`/admin/cleaners/${m.id}`} className="underline underline-offset-2">
                          {m.name}
                        </Link>
                        {m.invitePending && <span className="text-zinc-500">, invited</span>}
                      </li>
                    ))}
                  </ul>
                ))}
            </section>
          )}

          <section className="flex flex-col gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
              Properties{" "}
              <span className="text-sm font-normal text-zinc-500">
                ({cleaner.designatedProperties.length})
              </span>
              <InfoTooltip text="Auto-assign only ever picks from a property's designated cleaners: never anyone else, and never a guess when there isn't one. A strong preference among designated cleaners, not exclusivity: someone else designated here can still be picked instead if this cleaner already has a full day, or anyone can be assigned by hand regardless." />
            </h2>

            {cleaner.designatedProperties.length > 0 && (
              <ul className="flex flex-col gap-2">
                {cleaner.designatedProperties.map((d) => (
                  <DesignatedPropertyRow
                    currencySymbol={currencySymbol()}
                    key={d.id}
                    propertyName={propertyFullName(d.property)}
                    propertyHref={`/admin/properties/${d.propertyId}`}
                    clientName={d.property.client.name}
                    cleanerName={cleaner.name}
                    removeAction={removeCleanerProperty.bind(null, cleaner.id, d.propertyId)}
                    moveAction={reassignPropertyCleansToCleaner.bind(null, d.propertyId, cleaner.id)}
                    pendingCount={movablePendingCountByProperty.get(d.propertyId) ?? 0}
                    flatFee={d.flatFee}
                    hourlyRate={cleaner.hourlyRate}
                    feeAction={updateCleanerPropertyFee.bind(null, cleaner.id, d.propertyId)}
                  />
                ))}
              </ul>
            )}

            {availableProperties.length > 0 ? (
              <AddPropertyForm
                action={assignCleanerProperty.bind(null, cleaner.id)}
                cleanerName={cleaner.name}
                options={availableProperties
                  .map((p) => ({
                    id: p.id,
                    label: `${propertyFullName(p)} (${p.client.name})`,
                  }))
                  .sort((a, b) => a.label.localeCompare(b.label))}
              />
            ) : (
              cleaner.designatedProperties.length > 0 && (
                <p className="text-sm text-zinc-500">Every property is already designated to this cleaner.</p>
              )
            )}
          </section>

          {cleaner.unavailability.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
                Unavailable
                <InfoTooltip text="Days this cleaner has blocked themselves, from their own calendar. Auto-assign skips them for anything scheduled on one of these days. You can still assign them by hand; you'll just be warned first." />
              </h2>
              <ul className="flex flex-wrap gap-2">
                {cleaner.unavailability.map((u) => (
                  <li key={u.id} className={badge()}>
                    {formatDate(u.date)}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {pendingCount > 0 && otherCleaners.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
                Reassign upcoming work
                <InfoTooltip text="Moves every not-yet-started clean currently assigned to this cleaner to someone else in one go, for when they're off sick, on leave, or leaving. Only work that hasn't started moves; anything already in progress or completed stays exactly as it is." />
              </h2>
              <ReassignForm
                action={reassignUpcomingCleans.bind(null, cleaner.id)}
                cleaners={otherCleaners}
                pendingCount={pendingCount}
              />
            </section>
          )}
        </div>

        <section className="flex flex-col gap-3 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <h2 className="text-sm font-medium text-zinc-500">
            Schedule ({cleaner.assignedCleans.length})
          </h2>
          <CleanList cleans={rows} empty="Nothing assigned to this cleaner yet." />
        </section>

        <section className="flex flex-col items-start gap-2 border-t border-black/5 pt-6 lg:col-start-1">
          <h2 className="text-sm font-medium text-zinc-500">Remove</h2>
          <p className="text-sm text-zinc-600">
            Only possible while this cleaner has no completed cleans on record. History stays
            attributed to whoever actually did the work.
          </p>
          <ConfirmAction
            action={deleteCleaner.bind(null, cleaner.id)}
            label="Remove cleaner"
            question={`Remove ${cleaner.name}'s login? They will not be able to sign in again. This cannot be undone.`}
            confirmLabel="Yes, remove them"
          />
        </section>
      </div>
    </div>
  );
}
