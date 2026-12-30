import type { InvoiceCadence } from "@prisma/client";
import type { ScopedPrismaClient } from "@/lib/prisma";
import { formatDate } from "@/lib/schedule";
import { formatMoney } from "@/lib/region";
import { companyNameOf } from "@/lib/cleaningTeams";

// The period offered when generating, based on the cadence setting -- "the
// most recent full period", never including today (a period ending today
// would still be accumulating hours). Always overridable in the UI; this is
// just a sensible starting point, not the only period a run can cover.
export function defaultPeriodForCadence(
  cadence: InvoiceCadence,
  now: Date = new Date(),
): { start: Date; end: Date } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (cadence === "MONTHLY") {
    const end = new Date(today.getFullYear(), today.getMonth(), 1);
    const start = new Date(end.getFullYear(), end.getMonth() - 1, 1);
    return { start, end };
  }

  if (cadence === "WEEKLY") {
    // Most recent Monday (today if today is one) is the end of the window;
    // Monday-first matches the calendar grid elsewhere in the app.
    const dayOffset = (today.getDay() + 6) % 7; // Monday = 0
    const end = new Date(today);
    end.setDate(end.getDate() - dayOffset);
    const start = new Date(end);
    start.setDate(start.getDate() - 7);
    return { start, end };
  }

  // FORTNIGHTLY -- no fixed anchor, just the 14 days before the most recent
  // Monday, for the same reason as WEEKLY.
  const dayOffset = (today.getDay() + 6) % 7;
  const end = new Date(today);
  end.setDate(end.getDate() - dayOffset);
  const start = new Date(end);
  start.setDate(start.getDate() - 14);
  return { start, end };
}

// periodEnd is always the exclusive boundary generateInvoices used (the day
// after the last one actually billed) -- every display of a period has to
// subtract a millisecond back onto the last included day, so it lives here
// once rather than being reimplemented per page.
export function formatPeriod(periodStart: Date, periodEnd: Date): string {
  const lastIncludedDay = new Date(periodEnd.getTime() - 1);
  return `${formatDate(periodStart)} – ${formatDate(lastIncludedDay)}`;
}

export function formatCurrency(amount: number): string {
  return formatMoney(amount);
}

export function formatHours(hours: number): string {
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

// The hours a visit is billed for, everyone together: people x time, with a
// property's minimum per person, or the cleaner's own figure where they lowered
// it at check-out (see src/lib/billedHours.ts). Shared by the invoices and by
// the cost shown on a clean, so the two cannot disagree.
export function visitHours(
  log: { arrivedAt: Date; departedAt: Date; teamSize: number; billedMinutes: number | null },
  minBillableHours: number | null,
): number {
  if (log.billedMinutes !== null) return log.billedMinutes / 60;
  const actualHours = (log.departedAt.getTime() - log.arrivedAt.getTime()) / 3600000;
  const perPerson = minBillableHours !== null ? Math.max(actualHours, minBillableHours) : actualHours;
  return perPerson * log.teamSize;
}

// Who is paid for someone's work: the cleaning company they work for, or else
// themselves. The visit itself still records who attended.
export function payeeOf<T extends { teamLead: object | null }>(user: T): T | NonNullable<T["teamLead"]> {
  return (user.teamLead ?? user) as T | NonNullable<T["teamLead"]>;
}

export type GenerateInvoicesResult = {
  createdInvoiceIds: string[];
  skippedCleanerNames: string[];
};

// Turns completed visits into invoices for a period. Idempotent by
// construction: a CleanLog only becomes eligible once (the InvoiceLine.
// cleanLogId unique constraint plus this query's `invoiceLine: null` filter
// mean re-running for an overlapping period just picks up whatever's still
// unbilled, never double-bills a visit already on an invoice).
export async function generateInvoices(
  db: ScopedPrismaClient,
  periodStart: Date,
  periodEnd: Date,
): Promise<GenerateInvoicesResult> {
  const eligibleLogs = await db.cleanLog.findMany({
    where: {
      departedAt: { gte: periodStart, lt: periodEnd },
      arrivedAt: { not: null },
      invoiceLine: null,
      clean: { status: "COMPLETED", assignedToId: { not: null } },
    },
    include: {
      clean: {
        include: {
          assignedTo: {
            select: {
              id: true,
              name: true,
              hourlyRate: true,
              // Staff of a cleaning company are billed to the company.
              teamLead: { select: { id: true, name: true, companyName: true, hourlyRate: true } },
            },
          },
          property: { select: { id: true, minBillableHours: true } },
        },
      },
    },
  });

  type Group = {
    cleanerId: string;
    cleanerName: string;
    hourlyRate: number | null;
    // An agreed flat fee for this cleaner at this property, if any -- see
    // PropertyCleaner.flatFee. Takes over from hours x rate for every visit in
    // the group.
    flatFee: number | null;
    propertyId: string;
    minBillableHours: number | null;
    logs: { id: string; arrivedAt: Date; departedAt: Date; teamSize: number; billedMinutes: number | null }[];
  };
  const groups = new Map<string, Group>();

  // `not: null` is the null-aware form Prisma handles itself -- only pairs
  // with a fee agreed come back.
  const feeRows = await db.propertyCleaner.findMany({
    where: {
      flatFee: { not: null },
      cleanerId: { in: [...new Set(eligibleLogs.map((l) => payeeOf(l.clean.assignedTo!).id))] },
      propertyId: { in: [...new Set(eligibleLogs.map((l) => l.clean.property.id))] },
    },
    select: { cleanerId: true, propertyId: true, flatFee: true },
  });
  const flatFees = new Map(feeRows.map((f) => [`${f.cleanerId}:${f.propertyId}`, f.flatFee as number]));

  for (const log of eligibleLogs) {
    // Both are guaranteed by the where clause above (assignedToId not null,
    // arrivedAt not null), but Prisma's types can't express that.
    const cleaner = payeeOf(log.clean.assignedTo!);
    const propertyId = log.clean.property.id;
    const key = `${cleaner.id}:${propertyId}`;

    const group = groups.get(key) ?? {
      cleanerId: cleaner.id,
      cleanerName: companyNameOf(cleaner),
      hourlyRate: cleaner.hourlyRate,
      flatFee: flatFees.get(key) ?? null,
      propertyId,
      minBillableHours: log.clean.property.minBillableHours,
      logs: [],
    };
    group.logs.push({
      id: log.id,
      arrivedAt: log.arrivedAt!,
      departedAt: log.departedAt!,
      teamSize: log.teamSize,
      billedMinutes: log.billedMinutes,
    });
    groups.set(key, group);
  }

  const createdInvoiceIds: string[] = [];
  const skippedCleanerNames = new Set<string>();

  for (const group of groups.values()) {
    if (group.hourlyRate === null && group.flatFee === null) {
      // No rate and no flat fee -- reported back by name rather than invoiced
      // at £0, which would silently under-bill and look like real data.
      skippedCleanerNames.add(group.cleanerName);
      continue;
    }

    const lines = group.logs.map((log) => {
      // A property can set a floor on billable hours per visit so a cleaner who
      // finishes quickly because the place was left tidy isn't penalised for it
      // -- arrivedAt/departedAt still record the real visit, only the billed
      // hours are topped up. A team is on the clock together, so hourly pay is
      // for everyone on the clean. A flat fee below is the agreed price for the
      // visit, so the team's size does not change it.
      const hours = visitHours(log, group.minBillableHours);
      return {
        organizationId: db.organizationId,
        cleanLogId: log.id,
        arrivedAt: log.arrivedAt,
        departedAt: log.departedAt,
        hours,
        teamSize: log.teamSize,
        // A flat fee is what's paid however long the visit took; the hours
        // are still recorded as the real visit.
        amount: group.flatFee ?? hours * group.hourlyRate!,
        flatFee: group.flatFee,
        adjusted: log.billedMinutes !== null,
      };
    });
    const totalHours = lines.reduce((sum, l) => sum + l.hours, 0);
    const totalAmount = lines.reduce((sum, l) => sum + l.amount, 0);

    const invoice = await db.invoice.create({
      data: {
        organizationId: db.organizationId,
        cleanerId: group.cleanerId,
        propertyId: group.propertyId,
        periodStart,
        periodEnd,
        // Invoice.hourlyRate is required; a cleaner paid only by flat fees may
        // have no hourly rate at all, and every line here says it was flat.
        hourlyRate: group.hourlyRate ?? 0,
        totalHours,
        totalAmount,
        lines: { create: lines },
      },
    });
    createdInvoiceIds.push(invoice.id);
  }

  return { createdInvoiceIds, skippedCleanerNames: [...skippedCleanerNames] };
}
