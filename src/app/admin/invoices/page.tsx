import { PendingButton } from "@/components/PendingButton";
import { ActionForm } from "@/components/ActionForm";
import Link from "next/link";
import { companyNameOf } from "@/lib/cleaningTeams";
import { requireStaff } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { formatCurrency, formatHours, formatPeriod, defaultPeriodForCadence } from "@/lib/invoices";
import { toIsoDate } from "@/lib/schedule";
import { InvoicePeriodFields } from "@/components/InvoicePeriodFields";
import { badge, button, card, inputCompact, wideCardGrid } from "@/lib/ui";
import { updateBillingCadence, runInvoiceGeneration, sendUnsentToXero } from "./actions";

export const metadata = { title: "Invoices" };

const CADENCE_LABELS: Record<string, string> = {
  WEEKLY: "Weekly",
  FORTNIGHTLY: "Fortnightly",
  MONTHLY: "Monthly",
};

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{
    created?: string;
    skipped?: string;
    cleanerId?: string;
    propertyId?: string;
    clientId?: string;
    xeroSent?: string;
    xeroFailed?: string;
  }>;
}) {
  const { session, db } = await requireStaff();
  const { created, skipped, cleanerId, propertyId, clientId, xeroSent, xeroFailed } = await searchParams;

  const settings = await db.billingSettings.upsert({
    where: { organizationId: session.user.organizationId },
    update: {},
    create: { organizationId: session.user.organizationId },
  });

  const { start, end } = defaultPeriodForCadence(settings.cadence);
  // The "To" field shows the last *included* day. end is the exclusive
  // boundary generateInvoices uses internally -- subtract a day so the
  // picker doesn't show a date that's actually outside the period.
  const lastIncludedDay = new Date(end);
  lastIncludedDay.setDate(lastIncludedDay.getDate() - 1);

  // Filter options are drawn from cleaners/properties that actually have an
  // invoice, not every cleaner/property in the system -- an empty dropdown
  // entry would just filter to nothing.
  const [cleanerOptions, propertyOptions] = await Promise.all([
    db.invoice.findMany({
      distinct: ["cleanerId"],
      orderBy: { cleanerId: "asc" },
      select: { cleaner: { select: { id: true, name: true, companyName: true } } },
    }),
    db.invoice.findMany({
      distinct: ["propertyId"],
      orderBy: { propertyId: "asc" },
      select: { property: { select: { id: true, nickname: true, name: true, address: true } } },
    }),
  ]);

  const invoices = await db.invoice.findMany({
    where: {
      cleanerId: cleanerId || undefined,
      propertyId: propertyId || undefined,
      property: clientId ? { clientId } : undefined,
    },
    orderBy: { periodStart: "desc" },
    include: {
      cleaner: { select: { name: true, companyName: true } },
      property: { select: { nickname: true, name: true, address: true, client: { select: { name: true } } } },
    },
  });
  // Whether bills can go to Xero: connected, with the account they are coded to
  // chosen in Settings.
  const xero = await db.xeroConnection.findUnique({ where: { organizationId: session.user.organizationId } });
  const xeroReady = !!xero?.expenseAccountCode;
  const unsentCount = xeroReady ? invoices.filter((inv) => !inv.xeroInvoiceId).length : 0;
  const filteredTotal = invoices.reduce((sum, inv) => sum + inv.totalAmount, 0);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
        <p className="mt-1 text-sm text-zinc-500">
          One invoice per cleaner per property, built from check-in/check-out times.
        </p>
      </div>

      {created !== undefined && (
        <div className={card("p-4 text-sm")}>
          <p>
            {created === "0"
              ? "No new invoices, nothing unbilled in that period."
              : `Generated ${created} ${created === "1" ? "invoice" : "invoices"}.`}
          </p>
          {skipped && (
            <p className="mt-1 text-zinc-600">
              Skipped (no hourly rate set): {skipped}. Set a rate on their cleaner page and
              generate again; already-billed visits won&apos;t be duplicated.
            </p>
          )}
        </div>
      )}

      {xeroSent !== undefined && (
        <div className={card("p-4 text-sm")}>
          <p>
            Sent {xeroSent} {xeroSent === "1" ? "invoice" : "invoices"} to Xero.
          </p>
          {xeroFailed && xeroFailed !== "0" && (
            <p className="mt-1 text-red-700">
              Xero refused one, so the rest were not sent. Open the invoice marked &ldquo;Not sent&rdquo; to see why.
            </p>
          )}
        </div>
      )}

      <section className={card("flex flex-col gap-4 p-4")}>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <ActionForm action={updateBillingCadence} className="flex items-end gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="cadence" className="text-xs text-zinc-500">
                Invoice cadence
              </label>
              <select
                id="cadence"
                name="cadence"
                defaultValue={settings.cadence}
                className={inputCompact}
              >
                {Object.entries(CADENCE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <PendingButton className={button("secondary", "sm")}>
              Save
            </PendingButton>
          </ActionForm>
        </div>

        <ActionForm action={runInvoiceGeneration} className="flex flex-wrap items-end gap-3 border-t border-black/5 pt-4">
          <InvoicePeriodFields initialFrom={toIsoDate(start)} initialTo={toIsoDate(lastIncludedDay)} />
          <PendingButton className={button("primary", "sm")}>
            Generate invoices
          </PendingButton>
          <p className="w-full text-xs text-zinc-500">
            Both dates are included in full. Only picks up completed cleans not already on an
            invoice, safe to run again over an overlapping period.
          </p>
        </ActionForm>
      </section>

      <section className="flex flex-col gap-3">
        <form action="/admin/invoices" className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="cleanerId" className="text-xs text-zinc-500">
              Cleaner
            </label>
            <select id="cleanerId" name="cleanerId" defaultValue={cleanerId ?? ""} className={inputCompact}>
              <option value="">All cleaners</option>
              {cleanerOptions.map(({ cleaner }) => (
                <option key={cleaner.id} value={cleaner.id}>
                  {companyNameOf(cleaner)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="propertyId" className="text-xs text-zinc-500">
              Property
            </label>
            <select id="propertyId" name="propertyId" defaultValue={propertyId ?? ""} className={inputCompact}>
              <option value="">All properties</option>
              {propertyOptions.map(({ property }) => (
                <option key={property.id} value={property.id}>
                  {propertyDisplayName(property)}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className={button("secondary", "sm")}>
            Filter
          </button>
          {(cleanerId || propertyId || clientId) && (
            <Link href="/admin/invoices" className={button("ghost", "sm")}>
              Clear
            </Link>
          )}
        </form>

        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-zinc-500">
            {cleanerId || propertyId || clientId
              ? `Filtered (${invoices.length})`
              : `Generated (${invoices.length})`}
          </h2>
          {(cleanerId || propertyId || clientId) && invoices.length > 0 && (
            <p className="text-sm font-medium">Total: {formatCurrency(filteredTotal)}</p>
          )}
          {unsentCount > 0 && (
            <form action={sendUnsentToXero}>
              <PendingButton className={button("secondary", "sm")}>
                Send {unsentCount} to Xero
              </PendingButton>
            </form>
          )}
        </div>
        {invoices.length === 0 ? (
          <p className="text-sm text-zinc-600">
            {cleanerId || propertyId || clientId ? "No invoices match this filter." : "No invoices generated yet."}
          </p>
        ) : (
          <ul className={wideCardGrid}>
            {invoices.map((inv) => (
              <li key={inv.id}>
                <Link
                  href={`/admin/invoices/${inv.id}`}
                  className={card("flex items-center justify-between gap-4 p-4 transition-colors hover:bg-black/[0.02]")}
                >
                  <div className="min-w-0">
                    <p className="font-medium">{companyNameOf(inv.cleaner)}</p>
                    <p className="truncate text-sm text-zinc-500">
                      {propertyDisplayName(inv.property)} · {inv.property.client.name} ·{" "}
                      {formatPeriod(inv.periodStart, inv.periodEnd)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-sm text-zinc-500">
                      {formatHours(inv.totalHours)} · {formatCurrency(inv.totalAmount)}
                    </span>
                    {xero && (
                      <span className={badge(inv.xeroInvoiceId ? "success" : inv.xeroError ? "danger" : "neutral")}>
                        {inv.xeroInvoiceId ? "In Xero" : inv.xeroError ? "Not sent" : "Not in Xero"}
                      </span>
                    )}
                    <span className={badge(inv.paidAt ? "success" : "warning")}>
                      {inv.paidAt ? "Paid" : "Unpaid"}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
