import { PendingButton } from "@/components/PendingButton";
import { formatTimeOfDay } from "@/lib/arrival";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff, staffMetadataDb } from "@/lib/authz";
import { formatDateOnly } from "@/lib/dateOnly";
import { propertyDisplayName } from "@/lib/address";
import { CLEAN_STATUS_LABELS, isCleanFinished, CLEAN_STATUS_TONES } from "@/lib/cleans";
import { calendarDayKey, formatScheduledFor, formatScheduledForWithDay } from "@/lib/schedule";
import { RescheduleClean } from "@/components/RescheduleClean";
import { clearBilledHours, rescheduleClean, setCleanTeamSize, requestKeynestCode, setGuestArrival, stopRepeating } from "../actions";
import { EditableTime } from "@/components/EditableTime";
import { formatMinutes, standardMinutes } from "@/lib/billedHours";
import { formatCurrency, formatHours, payeeOf, visitHours } from "@/lib/invoices";
import { ActionForm } from "@/components/ActionForm";
import { CLEAN_FREQUENCY_LABELS } from "@/lib/cleanRepeat";
import { CleanLogView, StockUsageGroup } from "@/components/CleanLogView";
import { TeamSizeChange } from "@/components/TeamSizeChange";
import { badge, button, card, splitColumns } from "@/lib/ui";
import { cleanPrep } from "@/lib/cleanPrep";
import { IssueList, toIssueRow } from "@/components/IssueList";
import { turnoverFor, formatArrival } from "@/lib/turnover";
import { StayOnNotice } from "@/components/StayOnQuestions";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await staffMetadataDb();
  if (!db) return { title: "Clean" };
  const clean = await db.clean.findUnique({
    where: { id },
    select: { property: { select: { nickname: true, name: true, address: true } } },
  });
  return { title: clean ? `Clean · ${propertyDisplayName(clean.property)}` : "Clean" };
}

export default async function CleanDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  // Forwarded from the Cleans list's own filter query string (see
  // src/app/admin/cleans/page.tsx) so "← Cleans" can return to the same
  // filtered view instead of always resetting to the unfiltered list.
  // from=calendar, with the month and day, when it was opened from there.
  searchParams: Promise<{
    status?: string;
    propertyId?: string;
    cleanerId?: string;
    from?: string;
    month?: string;
    day?: string;
  }>;
}) {
  const { db } = await requireStaff();
  const { id } = await params;
  const { status, propertyId, cleanerId, from, month, day } = await searchParams;

  const backParams = new URLSearchParams();
  if (status) backParams.set("status", status);
  if (propertyId) backParams.set("propertyId", propertyId);
  if (cleanerId) backParams.set("cleanerId", cleanerId);
  const backQuery = backParams.toString();
  const fromCalendar = from === "calendar";
  const backHref = fromCalendar
    ? `/admin/cleans/calendar?${new URLSearchParams({ month: month ?? "", day: day ?? "" })}`
    : `/admin/cleans${backQuery ? `?${backQuery}` : ""}`;

  const clean = await db.clean.findUnique({
    where: { id },
    include: {
      property: {
        select: {
          id: true,
          nickname: true,
          name: true,
          address: true,
          bedrooms: true,
          bathrooms: true,
          maxOccupancy: true,
          sofaBedSleeps: true,
          minBillableHours: true,
          keynestKeyId: true,
          client: { select: { id: true, name: true } },
        },
      },
      assignedTo: {
        select: {
          id: true,
          name: true,
          hourlyRate: true,
          teamLead: { select: { id: true, hourlyRate: true } },
        },
      },
      series: { select: { frequency: true, endedAt: true, endsOn: true } },
      syncedPmsReservation: { select: { guestName: true } },
      syncedBookingEvent: { select: { guestName: true } },
      log: {
        include: {
          recordedBy: { select: { name: true } },
          photos: true,
          stockUsage: { include: { stockItem: true } },
          answers: { orderBy: { createdAt: "asc" } },
          welcomeItems: { orderBy: { createdAt: "asc" } },
          invoiceLine: { select: { id: true, hours: true, amount: true, flatFee: true } },
        },
      },
      issues: {
        orderBy: { createdAt: "asc" },
        include: { reportedBy: { select: { name: true } }, _count: { select: { photos: true } } },
      },
    },
  });
  if (!clean) notFound();

  const prep = cleanPrep(clean.property, clean.guestCount);

  // What the visit cost: the invoice line once it is on one, otherwise worked out
  // the way an invoice would (see visitHours), so the two cannot disagree.
  const cost = await costOfVisit();
  async function costOfVisit(): Promise<{ value: string; detail: string } | null> {
    const log = clean!.log;
    if (!log?.arrivedAt || !log.departedAt || !clean!.assignedTo) return null;
    const people = log.teamSize > 1 ? `${log.teamSize} people, ` : "";
    if (log.invoiceLine) {
      const line = log.invoiceLine;
      return {
        value: formatCurrency(line.amount),
        detail: line.flatFee !== null ? "Flat fee, on an invoice" : `${people}${formatHours(line.hours)}, on an invoice`,
      };
    }
    const fee = await db.propertyCleaner.findFirst({
      where: { propertyId: clean!.property.id, cleanerId: payeeOf(clean!.assignedTo).id },
      select: { flatFee: true },
    });
    const flatFee = fee?.flatFee ?? null;
    const rate = payeeOf(clean!.assignedTo).hourlyRate;
    if (flatFee !== null) return { value: formatCurrency(flatFee), detail: "Flat fee, not invoiced yet" };
    if (rate === null) return { value: "No rate set", detail: "" };
    const hours = visitHours(
      { arrivedAt: log.arrivedAt, departedAt: log.departedAt, teamSize: log.teamSize, billedMinutes: log.billedMinutes },
      clean!.property.minBillableHours,
    );
    return {
      value: formatCurrency(hours * rate),
      detail: `${people}${formatHours(hours)} at ${formatCurrency(rate)}/hr${log.billedMinutes !== null ? ", changed by the cleaner" : ""}, not invoiced yet`,
    };
  }

  // The other still-to-do cleans this cleaner has on the same day -- what
  // makes moving one to another day a live question. Fetched a day either
  // side and matched by calendar day, since date-only and timed cleans
  // resolve their day differently (see calendarDayKey).
  const cleanDay = clean.scheduledFor ? calendarDayKey(clean.scheduledFor) : null;
  const sameDayOthers =
    clean.assignedToId && clean.scheduledFor
      ? (
          await db.clean.findMany({
            where: {
              assignedToId: clean.assignedToId,
              id: { not: clean.id },
              status: { in: ["PENDING", "IN_PROGRESS"] },
              scheduledFor: {
                gte: new Date(clean.scheduledFor.getTime() - 36 * 3600000),
                lt: new Date(clean.scheduledFor.getTime() + 36 * 3600000),
              },
            },
            select: { scheduledFor: true, property: { select: { nickname: true, name: true, address: true } } },
          })
        ).filter((c) => c.scheduledFor && calendarDayKey(c.scheduledFor) === cleanDay)
      : [];
  const turnover = isCleanFinished(clean.status) || clean.stayOn === "ASK" ? null : await turnoverFor(db, clean);

  const activity = await db.auditLog.findMany({
    where: { entityType: "Clean", entityId: clean.id },
    orderBy: { createdAt: "desc" },
    include: { actor: { select: { name: true } } },
  });

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href={backHref} className="text-sm text-zinc-500 hover:text-zinc-900">
          ← {fromCalendar ? "Calendar" : "Cleans"}
        </Link>
        <div className="mt-2 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              <Link href={`/admin/properties/${clean.property.id}`} className="hover:underline">
                {propertyDisplayName(clean.property)}
              </Link>
            </h1>
            <p className="mt-0.5 text-sm text-zinc-500">
              <Link href={`/admin/clients/${clean.property.client.id}`} className="hover:text-zinc-900">
                {clean.property.client.name}
              </Link>
            </p>
          </div>
          <Link href={`/admin/cleans/${clean.id}/edit`} className={button("secondary", "sm")}>
            Edit
          </Link>
        </div>
      </div>

      <StayOnNotice clean={clean} />

      <div className={splitColumns}>
        <div className="flex flex-col gap-8">
          <div className={card("divide-y divide-black/5 px-4 py-1")}>
            <div className="flex justify-between gap-6 py-2 text-sm">
              <span className="text-zinc-500">Status</span>
              <span className={badge(CLEAN_STATUS_TONES[clean.status])}>
                {CLEAN_STATUS_LABELS[clean.status]}
              </span>
            </div>
            <div className="flex justify-between gap-6 py-2 text-sm">
              <span className="text-zinc-500">Scheduled</span>
              <span>{clean.scheduledFor ? formatScheduledForWithDay(clean.scheduledFor) : "Not scheduled"}</span>
            </div>
            {clean.series && (
              <div className="flex justify-between gap-6 py-2 text-sm">
                <span className="text-zinc-500">Repeats</span>
                <span className="text-right">
                  {clean.series.endedAt
                    ? "Stopped"
                    : `${CLEAN_FREQUENCY_LABELS[clean.series.frequency]}${clean.series.endsOn ? ` until ${formatDateOnly(clean.series.endsOn)}` : ""}`}
                </span>
              </div>
            )}
            {clean.status === "PENDING" && clean.stayOn !== "ASK" && clean.assignedTo && clean.scheduledFor && (
              <div className="flex justify-between gap-6 py-2 text-sm">
                <span className="text-zinc-500">Cleaner arrival</span>
                {clean.plannedArrivalAt ? (
                  <span>Confirmed for {formatTimeOfDay(clean.plannedArrivalAt)}</span>
                ) : (
                  <span className="flex items-center gap-2">
                    <span className={badge("warning")}>Not confirmed</span>
                  </span>
                )}
              </div>
            )}
            {clean.property.keynestKeyId && clean.status === "PENDING" && (
              <div className="flex items-start justify-between gap-6 py-2 text-sm">
                <span className="text-zinc-500">KeyNest code</span>
                <span className="flex flex-col items-end gap-1.5 text-right">
                  {clean.keynestCode ? (
                    <span>
                      <span className="font-semibold tracking-wide">{clean.keynestCode}</span>
                      {clean.keynestCodeValidTo && (
                        <span className="block text-xs text-zinc-500">
                          For {clean.assignedTo?.name ?? "the cleaner"}, valid until {formatTimeOfDay(clean.keynestCodeValidTo)}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-zinc-500">
                      {clean.keynestError ?? (clean.assignedTo ? "Booked automatically once the key is back in KeyNest" : "Needs a cleaner first")}
                    </span>
                  )}
                  {!clean.keynestCode && clean.assignedTo && clean.scheduledFor && (
                    <ActionForm action={requestKeynestCode.bind(null, clean.id)}>
                      <PendingButton className={button("secondary", "sm")}>Get a code now</PendingButton>
                    </ActionForm>
                  )}
                </span>
              </div>
            )}
            {!isCleanFinished(clean.status) && clean.stayOn !== "ASK" && clean.scheduledFor && (
              <div className="flex items-start justify-between gap-6 py-2 text-sm">
                <span className="text-zinc-500">Next guests check in</span>
                <EditableTime
                  action={setGuestArrival.bind(null, clean.id)}
                  value={turnover?.arrivalTimeKnown ? formatTimeOfDay(turnover.nextArrival) : ""}
                  label="Guest check-in time"
                  reset={clean.guestArrivalAt ? "Use the usual time" : undefined}
                >
                  {turnover?.early && <span className={badge("warning")}>Early</span>}
                  {turnover?.sameDay && <span className={badge("warning")}>Same-day</span>}
                  <span>{turnover ? formatArrival(turnover) : "No booking on file"}</span>
                  {turnover && !turnover.arrivalTimeKnown && <span className="text-zinc-400">(time not known)</span>}
                </EditableTime>
              </div>
            )}
            <div className="flex justify-between gap-6 py-2 text-sm">
              <span className="text-zinc-500">Cleaner</span>
              <span>
                {clean.assignedTo ? (
                  <Link href={`/admin/cleaners/${clean.assignedTo.id}`} className="hover:underline">
                    {clean.assignedTo.name}
                  </Link>
                ) : (
                  "Unassigned"
                )}
              </span>
            </div>
            {cost && (
              <div className="flex justify-between gap-6 py-2 text-sm">
                <span className="text-zinc-500">Cost</span>
                <span className="text-right">
                  <span className="font-medium">{cost.value}</span>
                  {cost.detail && <span className="block text-xs text-zinc-500">{cost.detail}</span>}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-6 py-2 text-sm">
              <span className="text-zinc-500">Guests</span>
              <span>{clean.guestCount ?? "Not set"}</span>
            </div>
            <div className="flex justify-between gap-6 py-2 text-sm">
              <span className="text-zinc-500">Beds to change</span>
              <span>{prep.beds}</span>
            </div>
            <div className="flex justify-between gap-6 py-2 text-sm">
              <span className="text-zinc-500">Bathrooms to clean</span>
              <span>{prep.bathrooms}</span>
            </div>
            {clean.property.sofaBedSleeps !== null && (
              <div className="flex justify-between gap-6 py-2 text-sm">
                <span className="text-zinc-500">Sofa bed</span>
                <span>{prep.sofaBedNeeded ? "Needs preparing" : "Not needed for this booking"}</span>
              </div>
            )}
          </div>

          {/* Beside the details, not down the page after the photos. */}
          {clean.log?.stockUsage && <StockUsageGroup usage={clean.log.stockUsage} fill />}

          {clean.status === "PENDING" && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium text-zinc-500">Change day</h2>
              <RescheduleClean
                action={rescheduleClean.bind(null, clean.id)}
                currentDate={cleanDay}
                alsoThatDay={sameDayOthers.map((c) => propertyDisplayName(c.property))}
                cleanerName={clean.assignedTo?.name ?? null}
              />
            </section>
          )}

          {clean.series && !clean.series.endedAt && (
            <details className="w-fit text-sm">
              <summary className="cursor-pointer text-zinc-500 underline decoration-dotted decoration-zinc-300 underline-offset-2 hover:text-zinc-700">
                Stop repeating
              </summary>
              <form action={stopRepeating.bind(null, clean.id)} className={card("mt-2 flex max-w-sm flex-col gap-3 p-4")}>
                <p className="text-sm text-zinc-600">
                  This clean and earlier ones stay. Later ones that nobody has started are removed.
                </p>
                <div>
                  <PendingButton className={button("secondary", "sm")}>
                    Stop and remove later cleans
                  </PendingButton>
                </div>
              </form>
            </details>
          )}
        </div>

        <div className="flex flex-col gap-8">
          {clean.instructions && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium text-zinc-500">Instructions</h2>
              <p className="text-sm whitespace-pre-line text-zinc-600">{clean.instructions}</p>
            </section>
          )}

          {clean.log && (
            <section className="flex flex-col gap-3">
              <h2 className="text-sm font-medium text-zinc-500">What happened</h2>
              <CleanLogView log={clean.log} alt={propertyDisplayName(clean.property)} hideStock />
              {clean.log.suppliesCheckedAt && (
                <p className="text-sm text-zinc-600">
                  The cleaner confirmed the supplies were topped up and left out at {formatTimeOfDay(clean.log.suppliesCheckedAt)}.
                </p>
              )}
              {/* The invoice bills people x time, so how many cleaned matters. */}
              {clean.log.invoiceLine ? (
                <p className="text-sm text-zinc-500">
                  {clean.log.teamSize === 1 ? "One person cleaned" : `${clean.log.teamSize} people cleaned`}. This visit is on an
                  invoice, so adjust the hours there if it needs correcting.
                </p>
              ) : (
                <TeamSizeChange size={clean.log.teamSize} action={setCleanTeamSize.bind(null, clean.id)} staff />
              )}
              {/* A cleaner allowed to change their hours (one of a pair out
                  watching the car, say) has given their own figure. */}
              {clean.log.billedMinutes !== null && (
                <ActionForm
                  action={clearBilledHours.bind(null, clean.id)}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-600"
                >
                  <span>
                    Paid time changed by the cleaner to <strong className="font-medium text-zinc-900">{formatMinutes(clean.log.billedMinutes)}</strong>
                    {clean.log.arrivedAt && clean.log.departedAt
                      ? ` (everyone on site: ${formatMinutes(standardMinutes(clean.log.arrivedAt, clean.log.departedAt, clean.log.teamSize))})`
                      : ""}
                    .
                  </span>
                  {!clean.log.invoiceLine && (
                    <PendingButton className={button("ghost", "sm")}>Use the standard hours</PendingButton>
                  )}
                </ActionForm>
              )}
            </section>
          )}

          {clean.issues.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium text-zinc-500">Problems reported ({clean.issues.length})</h2>
              <IssueList
                issues={clean.issues.map((i) => toIssueRow(i, i.reportedBy?.name))}
                hrefFor={(issueId) => `/admin/issues/${issueId}`}
              />
            </section>
          )}

          {activity.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium text-zinc-500">Activity</h2>
              <ul className="flex flex-col gap-1.5">
                {activity.map((entry) => (
                  <li key={entry.id} className="text-sm text-zinc-600">
                    {entry.summary}
                    <span className="text-zinc-400">
                      {" "}
                      · {formatScheduledFor(entry.createdAt)} · {entry.actor?.name ?? "Unknown"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
