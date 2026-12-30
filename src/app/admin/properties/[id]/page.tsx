import { SafeImage } from "@/components/SafeImage";
import { PendingButton } from "@/components/PendingButton";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmAction } from "@/components/ConfirmAction";
import { companyNameOf } from "@/lib/cleaningTeams";
import { stockCanBeAdded, stockNeedsLabel, stockSuits } from "@/lib/stockNeeds";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff, staffMetadataDb } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { PropertyDetails } from "@/components/PropertyDetails";
import { PropertyAmenitiesSection } from "@/components/PropertyAmenitiesSection";
import { knownNoDishwasher } from "@/lib/amenities";
import { FetchCoverPhotoButton } from "@/components/FetchCoverPhotoButton";
import { getPmsAdapter } from "@/lib/pms/registry";
import { getOrgModules } from "@/lib/modules";
import { InfoTooltip } from "@/components/InfoTooltip";
import { StockLevelIndicator } from "@/components/StockLevelIndicator";
import { StockLevelToggle } from "@/components/StockLevelToggle";
import { bandFromDb, isRunningLow } from "@/lib/stock";
import { PropertyCover } from "@/components/PropertyCover";
import { AddStockLevelForm } from "@/components/AddStockLevelForm";
import { AddAllStockForm } from "@/components/AddAllStockForm";
import { groupByStockZone, sortByStockZone, stockZoneFor } from "@/lib/stockZones";
import { formatCurrency, formatHours, formatPeriod } from "@/lib/invoices";
import { formatDate, formatScheduledFor } from "@/lib/schedule";
import { badge, button, card, inputCompact, splitColumns, tileGrid, cardGrid } from "@/lib/ui";
import {
  addPropertyPhotos,
  setPrimaryPhoto,
  deletePropertyPhoto,
  addPropertyStockLevel,
  addAllPropertyStock,
  saveAmenities,
  refreshAmenities,
  setPropertyStockLevel,
  removePropertyStockLevel,
  updatePropertyMinBillableHours,
  addPropertyCalendarFeed,
  removePropertyCalendarFeed,
  syncPropertyCalendarFeed,
  updatePropertySyncHorizon,
  updatePropertyPmsListingId,
  removePropertyPmsListing,
  syncPropertyPmsListing,
  fetchPropertyPmsPhotos,
  addPropertyChecklistItem,
  removePropertyChecklistItem,
  addPropertyQuestion,
  removePropertyQuestion,
  addWelcomeItem,
  removeWelcomeItem,
  setWelcomeLevel,
  saveSafetyCheck,
  uploadSafetyDocuments,
  removeSafetyDocument,
  setSafetyCheckApplicable,
  addCustomSafetyCheck,
  removeCustomSafetyCheck,
  addInventoryItem,
  saveInventory,
} from "../actions";
import { AddSafetyCheckForm, SafetyCheckCard } from "@/components/SafetyCheckCard";
import {
  managementLabel,
  buildSafetyEntries,
  safetyState,
  safetyStatusLabel,
} from "@/lib/safetyChecks";
import { formatDateOnly, toDateInputValue, todayDateOnly } from "@/lib/dateOnly";
import { documentKind, formatBytes } from "@/lib/documentTypes";
import { CleaningChecklist } from "@/components/CleaningChecklist";
import { CHECKLIST_ROOM_MAX, CHECKLIST_TEXT_MAX, STANDARD_ROOMS } from "@/lib/cleaningChecklist";
import { QUESTION_MAX } from "@/lib/propertyQuestions";
import { WelcomePackEditor } from "@/components/WelcomePackEditor";
import { InventoryEditor, InventoryView } from "@/components/InventoryEditor";
import { buildInventory, inventoryGuests, shortBy } from "@/lib/inventory";
import { setLaundryLoadCollected } from "../../laundry/actions";
import { IssueList, toIssueRow } from "@/components/IssueList";
import { sortIssuesByUrgency } from "@/lib/issues";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const metaDb = await staffMetadataDb();
  if (!metaDb) return { title: "Property" };
  const property = await metaDb.property.findUnique({
    where: { id },
    select: { nickname: true, name: true, address: true },
  });
  return { title: property ? propertyDisplayName(property) : "Property" };
}

const TABS = ["overview", "checklist", "inventory", "safety", "photos", "billing", "syncing"] as const;
type TabKey = (typeof TABS)[number];

export default async function PropertyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; amenities?: string; edit?: string; saved?: string }>;
}) {
  const { session, db } = await requireStaff();
  const modules = await getOrgModules(session.user.organizationId);
  const { id } = await params;
  const { tab: tabParam, amenities: amenitiesResult, edit, saved } = await searchParams;
  const visibleTabs = TABS.filter(
    (t) => (t !== "billing" || modules.invoicing) && (t !== "syncing" || modules.sync),
  );
  const tab: TabKey = visibleTabs.find((t) => t === tabParam) ?? "overview";

  const property = await db.property.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true, pmsProvider: true, pmsCredentials: true } },
      images: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
      stockLevels: { orderBy: { createdAt: "asc" }, include: { stockItem: true } },
      invoices: {
        orderBy: { periodStart: "desc" },
        include: { cleaner: { select: { id: true, name: true, companyName: true } } },
      },
      calendarFeeds: { orderBy: { createdAt: "asc" } },
      designatedCleaners: {
        orderBy: { createdAt: "asc" },
        include: { cleaner: { select: { id: true, name: true, companyName: true } } },
      },
      checklistItems: { orderBy: { createdAt: "asc" } },
      questions: { orderBy: { createdAt: "asc" } },
      welcomeItems: { orderBy: { createdAt: "asc" } },
      inventoryItems: true,
      safetyChecks: {
        orderBy: { createdAt: "asc" },
        include: {
          documents: {
            orderBy: { createdAt: "desc" },
            include: { uploadedBy: { select: { name: true } } },
          },
        },
      },
    },
  });
  if (!property) notFound();

  const cleanCount = await db.clean.count({ where: { propertyId: property.id } });

  const [openIssues, issueCount] = await Promise.all([
    db.issue.findMany({
      where: { propertyId: property.id, status: { not: "RESOLVED" } },
      include: { reportedBy: { select: { name: true } }, _count: { select: { photos: true } } },
    }),
    db.issue.count({ where: { propertyId: property.id } }),
  ]);

  const configuredItemIds = new Set(property.stockLevels.map((l) => l.stockItemId));
  const unconfiguredItems = await db.stockItem.findMany({
    where: { active: true, id: { notIn: [...configuredItemIds] } },
    orderBy: { name: "asc" },
  });
  // Stock that needs something (coffee pods, dishwasher tablets) is only offered
  // where that is ticked. Any already here without it is pointed out.
  const availableItems = unconfiguredItems.filter((i) => stockCanBeAdded(i.name, property));
  const heldBack = unconfiguredItems.filter((i) => !stockCanBeAdded(i.name, property));
  const unusedStock = property.stockLevels.filter((l) => !stockSuits(l.stockItem.name, property));
  // The stock already here, grouped by where it is kept in the order a
  // cleaner walks through it.
  const stockGroups = groupByStockZone(property.stockLevels, (l) => l.stockItem.name);

  // Loads still out at the laundrette that include at least one visit at
  // this property. Filtered to collectedAt: null, not just fetched and
  // hidden -- once a load is marked collected it stops matching this query
  // on its own, which is what keeps this section from clogging up with old
  // resolved drop-offs.
  const laundryOut = await db.laundryLoad.findMany({
    where: { collectedAt: null, logs: { some: { clean: { propertyId: property.id } } } },
    orderBy: { createdAt: "desc" },
    include: {
      facility: { select: { name: true } },
      recordedBy: { select: { name: true } },
      logs: { include: { clean: { include: { property: { select: { id: true, nickname: true, name: true, address: true } } } } } },
    },
  });

  const hasPmsListing = property.pmsListingId !== null;
  // A guest staying on can only be spotted by name, so say when none arrive.
  const upcomingStays = hasPmsListing
    ? await db.syncedPmsReservation.findMany({
        where: { propertyId: property.id, cancelled: false, confirmed: true, checkOut: { gte: new Date() } },
        select: { guestName: true },
      })
    : [];
  const noGuestNames = upcomingStays.length > 0 && upcomingStays.every((s) => s.guestName === null);
  const pmsAdapter = property.client.pmsProvider ? getPmsAdapter(property.client.pmsProvider) : null;

  // Shared by whichever sync source is actually active -- syncPmsListing
  // respects this cutoff exactly the same way calendar sync does, so it
  // isn't Calendars-specific even though it originally lived there. Lives
  // under Calendars while that's the active source, and under the PMS
  // section once a listing's linked (see the placement below).
  const syncHorizonControl = (
    <details className="w-fit">
      <summary className="cursor-pointer list-none text-xs text-zinc-500 underline decoration-dotted decoration-zinc-300 underline-offset-2 hover:text-zinc-700 [&::-webkit-details-marker]:hidden">
        {property.syncHorizonDays !== null
          ? `Only creating cleans up to ${property.syncHorizonDays} days out`
          : "No limit on how far out cleans are created"}
      </summary>
      <form
        action={updatePropertySyncHorizon.bind(null, property.id)}
        className="mt-2 flex flex-wrap items-end gap-2"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="syncHorizonDays" className="text-xs text-zinc-500">
            Days ahead
          </label>
          <input
            id="syncHorizonDays"
            name="syncHorizonDays"
            type="number"
            min={0}
            defaultValue={property.syncHorizonDays ?? ""}
            placeholder="e.g. 31"
            className={`${inputCompact} w-24`}
          />
        </div>
        <PendingButton className={button("secondary", "sm")}>
          Save
        </PendingButton>
        <p className="w-full text-xs text-zinc-500">Clear the field and save to remove the limit.</p>
      </form>
    </details>
  );

  const lowStockCount = modules.stock ? property.stockLevels.filter((l) => isRunningLow(l) && stockSuits(l.stockItem.name, property)).length : 0;
  const lowWelcomeCount = property.welcomeItems.filter(isRunningLow).length;
  const inventory = buildInventory(property, property.inventoryItems);
  const inventoryShort = inventory.filter((i) => shortBy(i) > 0).length;
  const syncFailing =
    modules.sync &&
    (property.pmsLastSyncError !== null || property.calendarFeeds.some((f) => f.lastSyncError !== null));
  const coverPath = property.images[0]?.path ?? null;

  // Health and safety: the standard checks plus the manager's own, each with
  // where it stands today. "Needs attention" is overdue or coming up; one
  // that has simply never been recorded is shown but never counted as an
  // alarm, since a property nobody has set up yet isn't a problem to chase.
  const safetyEntries = buildSafetyEntries(property.safetyChecks, property.management).map((entry) => ({
    entry,
    ...safetyState(entry),
  }));
  const safetyAttention = safetyEntries.filter((e) => e.state === "overdue" || e.state === "due-soon").length;
  const safetyNotRecorded = safetyEntries.filter((e) => e.state === "not-recorded").length;
  const safetyToday = toDateInputValue(todayDateOnly());
  // Documents kept against each check, newest first, labelled for showing.
  const documentsByRef = new Map(
    property.safetyChecks.map((row) => [
      `id:${row.id}`,
      row.documents.map((d) => ({
        id: d.id,
        fileName: d.fileName,
        href: `/api/safety-documents/${d.id}`,
        meta: [
          `${documentKind(d.contentType)}, ${formatBytes(d.sizeBytes)}`,
          `Added ${formatDateOnly(d.createdAt)}${d.uploadedBy ? ` by ${d.uploadedBy.name}` : ""}`,
          d.completedOn ? `For the check completed ${formatDateOnly(d.completedOn)}` : null,
        ]
          .filter(Boolean)
          .join(". "),
      })),
    ]),
  );

  const allTabs: { key: TabKey; label: string; alert?: number | "dot" }[] = [
    { key: "overview", label: "Overview", alert: openIssues.length || undefined },
    {
      key: "checklist",
      label: modules.stock ? "Checklist & stock" : "Checklist",
      alert: lowStockCount || undefined,
    },
    { key: "inventory", label: "Inventory", alert: inventoryShort || undefined },
    { key: "safety", label: "Health & safety", alert: safetyAttention || undefined },
    { key: "photos", label: "Photos" },
    { key: "billing", label: "Billing" },
    { key: "syncing", label: "Syncing", alert: syncFailing ? "dot" : undefined },
  ];
  const tabs = allTabs.filter((t) => visibleTabs.includes(t.key));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/properties" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Properties
        </Link>
        <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center">
          <PropertyCover path={coverPath} alt={propertyDisplayName(property)} className="h-20 w-32 sm:h-24 sm:w-36" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight">{propertyDisplayName(property)}</h1>
            <p className="mt-0.5 text-sm text-zinc-500">
              <Link href={`/admin/clients/${property.client.id}`} className="hover:text-zinc-900">
                {property.client.name}
              </Link>
              {" · "}
              {property.bedrooms ?? "?"} bed · {property.bathrooms ?? "?"} bath · sleeps{" "}
              {property.maxOccupancy ?? "?"}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {openIssues.length > 0 && (
                <Link href="?tab=overview#issues" className={badge("warning")}>
                  {openIssues.length} open {openIssues.length === 1 ? "issue" : "issues"}
                </Link>
              )}
              {lowStockCount > 0 && (
                <Link href="?tab=checklist" className={badge("warning")}>
                  {lowStockCount} stock {lowStockCount === 1 ? "item" : "items"} running low
                </Link>
              )}
              {lowWelcomeCount > 0 && (
                <Link href="?tab=checklist" className={badge("warning")}>
                  {lowWelcomeCount} welcome pack {lowWelcomeCount === 1 ? "item" : "items"} running low
                </Link>
              )}
              {inventoryShort > 0 && (
                <Link href="?tab=inventory" className={badge("warning")}>
                  {inventoryShort} inventory {inventoryShort === 1 ? "item" : "items"} short
                </Link>
              )}
              {safetyAttention > 0 && (
                <Link href="?tab=safety" className={badge("warning")}>
                  {safetyAttention} safety {safetyAttention === 1 ? "check" : "checks"} due
                </Link>
              )}
              {syncFailing && (
                <Link href="?tab=syncing" className={badge("danger")}>
                  Sync problem
                </Link>
              )}
              {/* Named, so it cannot be read as "nothing wrong here at all". */}
              {modules.stock && property.stockLevels.length > 0 && lowStockCount === 0 && (
                <Link href="?tab=checklist" className={badge("success")}>
                  Stock all good
                </Link>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link href={`/admin/cleans?propertyId=${property.id}`} className={button("secondary", "sm")}>
              Cleans ({cleanCount})
            </Link>
            <Link href={`/admin/properties/${property.id}/edit`} className={button("secondary", "sm")}>
              Edit
            </Link>
          </div>
        </div>
      </div>

      <nav aria-label="Property sections" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex min-w-max gap-1 border-b border-black/10">
          {tabs.map((t) => {
            const active = t.key === tab;
            return (
              <li key={t.key}>
                <Link
                  href={`?tab=${t.key}`}
                  aria-current={active ? "page" : undefined}
                  className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? "border-teal-700 text-teal-900"
                      : "border-transparent text-zinc-500 hover:text-zinc-900"
                  }`}
                >
                  {t.label}
                  {t.alert === "dot" ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-label="needs attention" />
                  ) : t.alert ? (
                    <span className="rounded-full bg-teal-700 px-1.5 text-xs leading-5 text-white">{t.alert}</span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {tab === "overview" && (
        <div className={splitColumns}>
      <div className="flex flex-col gap-8">
        <PropertyDetails property={property} />

        <PropertyAmenitiesSection
          property={property}
          source={
            property.pmsListingId && property.client.pmsProvider && getPmsAdapter(property.client.pmsProvider).fetchAmenities
              ? getPmsAdapter(property.client.pmsProvider).displayName
              : null
          }
          save={saveAmenities.bind(null, property.id)}
          refresh={refreshAmenities.bind(null, property.id)}
          result={amenitiesResult}
        />
      </div>

      <div className="flex flex-col gap-8">
        {/* Up top, straight after the property itself -- who's actually
            designated here is the other thing worth knowing before anything
            else on the page. */}
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
            Cleaners{" "}
            <span className="text-sm font-normal text-zinc-500">({property.designatedCleaners.length})</span>
            <InfoTooltip text="Cleaners designated as the regular/preferred worker for this property. A new clean here is offered to this pool first, before falling back to auto-assign's wider scoring." />
          </h2>
          {property.designatedCleaners.length > 0 ? (
            // Compact pills, same treatment as Access above -- a name is all
            // there is to show here, so a full-width card per cleaner was a
            // lot of empty space for one word.
            <div className="flex flex-wrap gap-1.5">
              {property.designatedCleaners.map((dc) => (
                <Link
                  key={dc.id}
                  href={`/admin/cleaners/${dc.cleaner.id}`}
                  className={`${badge("neutral")} transition-colors hover:bg-black/10`}
                >
                  {dc.cleaner.name}
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-sm text-zinc-500">
              No cleaner designated yet, set one from the{" "}
              <Link href="/admin/team" className="underline underline-offset-2">
                Team
              </Link>{" "}
              page.
            </p>
          )}
        </section>
        {/* An open problem here (especially one marked "before next guests")
            is the next most important thing worth seeing on arrival. */}
        <section id="issues" className="flex flex-col gap-3 scroll-mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
              Open issues <span className="text-sm font-normal text-zinc-500">({openIssues.length})</span>
              <InfoTooltip text="Problems reported here and not yet resolved: damage, repairs, missing items, lost property. Cleaners report them from the clean they're on; staff can log one too." />
            </h2>
            <div className="flex items-center gap-3">
              {issueCount > openIssues.length && (
                <Link
                  href={`/admin/issues?view=all&propertyId=${property.id}`}
                  className="text-sm text-zinc-500 hover:text-zinc-900"
                >
                  All issues ({issueCount})
                </Link>
              )}
              <Link href={`/admin/issues/new?propertyId=${property.id}`} className={button("secondary", "sm")}>
                Log an issue
              </Link>
            </div>
          </div>
          {openIssues.length > 0 ? (
            <IssueList
              issues={sortIssuesByUrgency(openIssues).map((i) => toIssueRow(i, i.reportedBy?.name))}
              hrefFor={(issueId) => `/admin/issues/${issueId}`}
            />
          ) : (
            <p className="text-sm text-zinc-500">Nothing reported that still needs dealing with.</p>
          )}
        </section>
        {modules.laundry && laundryOut.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
              Out for laundry{" "}
              <span className="text-sm font-normal text-zinc-500">({laundryOut.length})</span>
              <InfoTooltip text="Linen from this property that's out with the laundry company. Mark it returned once it's back and it drops off this list on its own, so this only ever shows what's actually still out." />
            </h2>
            <ul className="flex flex-col gap-2">
              {laundryOut.map((load) => {
                const otherProperties = [
                  ...new Set(
                    load.logs
                      .map((l) => l.clean.property)
                      .filter((p) => p.id !== property.id)
                      .map((p) => propertyDisplayName(p)),
                  ),
                ];
                return (
                  <li key={load.id} className={card("flex items-center gap-4 p-4")}>
                    <Link href={`/admin/laundry/${load.id}`} className="flex min-w-0 flex-1 items-center gap-4">
                      {load.receiptPath && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={`/api/laundry-photos/${load.receiptPath}`}
                          alt="Laundry ticket"
                          className="h-14 w-14 shrink-0 rounded-md object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium">
                          {load.cost !== null ? `${formatCurrency(load.cost)} · ` : ""}
                          {load.facility.name}
                        </p>
                        <p className="truncate text-sm text-zinc-500">
                          {formatDate(load.createdAt)} · logged by {load.recordedBy.name}
                          {otherProperties.length > 0 && ` · also covers ${otherProperties.join(", ")}`}
                        </p>
                      </div>
                    </Link>
                    <form action={setLaundryLoadCollected.bind(null, load.id, property.id, true)}>
                      <PendingButton className={button("secondary", "sm")}>
                        Mark as returned
                      </PendingButton>
                    </form>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
        </div>
      )}

      {tab === "checklist" && (
        <div
          className={
            modules.stock ? "grid grid-cols-1 items-start gap-8 xl:grid-cols-2 [&>*]:min-w-0" : "flex flex-col gap-8"
          }
        >
      <div className="flex flex-col gap-8">
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
            Cleaning checklist{" "}
            <span className="text-sm font-normal text-zinc-500">
              ({property.checklistItems.length} extra {property.checklistItems.length === 1 ? "item" : "items"})
            </span>
            <InfoTooltip text="Every property gets the standard turnover checklist. Add anything particular to this one (a hot tub, a garden, a quirk of the boiler) and cleaners see it marked on their checklist here. Use a standard room (Kitchen, Bathroom…) to add to that card, or any other name for a card of its own." />
          </h2>

          {property.checklistItems.length > 0 && (
            <ul className={tileGrid}>
              {property.checklistItems.map((item) => (
                <li key={item.id} className={card("flex items-start justify-between gap-2 p-3")}>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="text-xs text-zinc-500">{item.room}</p>
                    <p className="text-sm">{item.text}</p>
                  </div>
                  <form action={removePropertyChecklistItem.bind(null, property.id, item.id)}>
                    <PendingButton
                      aria-label={`Remove ${item.text}`}
                      className="text-xs text-zinc-400 hover:text-red-600"
                    >
                      ✕
                    </PendingButton>
                  </form>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-4">
            <details className="group">
              <summary
                className={`${button("secondary", "sm")} inline-flex w-fit cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden`}
              >
                + Add item
              </summary>
              <ActionForm
                action={addPropertyChecklistItem.bind(null, property.id)}
                className={card("mt-3 flex flex-wrap items-end gap-3 p-4")}
              >
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="checklistRoom" className="text-sm font-medium">
                    Room
                  </label>
                  <input
                    id="checklistRoom"
                    name="room"
                    required
                    maxLength={CHECKLIST_ROOM_MAX}
                    list="checklistRooms"
                    placeholder="e.g. Kitchen, Hot tub"
                    className={`${inputCompact} w-44`}
                  />
                  {/* Suggests the standard rooms plus any this property already
                      uses, so additions land in an existing card by default. */}
                  <datalist id="checklistRooms">
                    {[...new Set([...STANDARD_ROOMS, ...property.checklistItems.map((i) => i.room)])].map((room) => (
                      <option key={room} value={room} />
                    ))}
                  </datalist>
                </div>
                <div className="flex min-w-48 flex-1 flex-col gap-1.5">
                  <label htmlFor="checklistText" className="text-sm font-medium">
                    What needs doing
                  </label>
                  <input
                    id="checklistText"
                    name="text"
                    required
                    maxLength={CHECKLIST_TEXT_MAX}
                    placeholder="e.g. Check hot tub chemicals, cover back on"
                    className={inputCompact}
                  />
                </div>
                <PendingButton className={button("primary", "sm")}>
                  Add
                </PendingButton>
              </ActionForm>
            </details>

            <details className="w-fit">
              <summary className="cursor-pointer text-xs text-zinc-500 underline decoration-dotted decoration-zinc-300 underline-offset-2 hover:text-zinc-700">
                Preview what cleaners see
              </summary>
              {/* Wider than the cleaner's own phone-first max-w-md -- this is
                  the one place CleaningChecklist actually gets to use its
                  grid columns instead of stacking into one long list. */}
              <div className="mt-2 max-w-3xl">
                <CleaningChecklist extras={property.checklistItems} noDishwasher={knownNoDishwasher(property)} />
              </div>
            </details>
          </div>
        </section>
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
            Welcome pack{" "}
            <span className="text-sm font-normal text-zinc-500">({property.welcomeItems.length})</span>
            <InfoTooltip text="What gets set out for each guest here, separate from stock. Cleaners record a level for each item on every visit, the same as stock, and can add to or take from the list. Their changes show in Activity." />
          </h2>
          <WelcomePackEditor
            grid
            items={property.welcomeItems}
            add={addWelcomeItem.bind(null, property.id)}
            remove={removeWelcomeItem.bind(null, property.id)}
            setLevel={setWelcomeLevel.bind(null, property.id)}
          />
        </section>
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
            Extra questions{" "}
            <span className="text-sm font-normal text-zinc-500">({property.questions.length})</span>
            <InfoTooltip text="Yes or no questions the cleaner answers before checking out, only at this property. For example, “Was the welcome pack left out?”. Their answers are kept with the visit." />
          </h2>

          {property.questions.length > 0 && (
            <ul className={tileGrid}>
              {property.questions.map((q) => (
                <li key={q.id} className={card("flex items-start justify-between gap-2 p-3")}>
                  <p className="min-w-0 text-sm [overflow-wrap:anywhere]">{q.text}</p>
                  <form action={removePropertyQuestion.bind(null, property.id, q.id)}>
                    <PendingButton aria-label={`Remove ${q.text}`} className="text-xs text-zinc-400 hover:text-red-600">
                      ✕
                    </PendingButton>
                  </form>
                </li>
              ))}
            </ul>
          )}

          <details className="group">
            <summary
              className={`${button("secondary", "sm")} inline-flex w-fit cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden`}
            >
              + Add question
            </summary>
            <ActionForm
              action={addPropertyQuestion.bind(null, property.id)}
              className={card("mt-3 flex flex-wrap items-end gap-3 p-4")}
            >
              <div className="flex min-w-48 flex-1 flex-col gap-1.5">
                <label htmlFor="propertyQuestion" className="text-sm font-medium">
                  Question
                </label>
                <input
                  id="propertyQuestion"
                  name="text"
                  required
                  maxLength={QUESTION_MAX}
                  placeholder="e.g. Was the welcome pack left out?"
                  className={inputCompact}
                />
              </div>
              <PendingButton className={button("primary", "sm")}>Add</PendingButton>
            </ActionForm>
          </details>
        </section>
      </div>
      {modules.stock && (
      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
          Stock <span className="text-sm font-normal text-zinc-500">({property.stockLevels.length})</span>
          <InfoTooltip text="Nobody counts bin bags exactly, just the item, and what you'd call the amount there right now. Set the level the same way a cleaner records it." />
        </h2>

        {stockGroups.map((group) => (
          <div key={group.zone?.id ?? "other"} className="flex flex-col gap-2">
            {(group.zone || stockGroups.length > 1) && (
              <h3 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">
                {group.zone ? group.zone.name : "Other"}
              </h3>
            )}
          <ul className={tileGrid}>
            {group.rows.map((level) => (
              <li key={level.id} className={card("flex flex-col gap-2 p-3")}>
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-sm font-medium">{level.stockItem.name}</p>
                  <div className="flex shrink-0 items-center gap-2">
                    <StockLevelIndicator band={bandFromDb(level.band)} compact />
                    <ActionForm action={removePropertyStockLevel.bind(null, property.id, level.id)}>
                      <PendingButton
                        aria-label={`Remove ${level.stockItem.name}`}
                        className="text-xs text-zinc-400 hover:text-red-600"
                      >
                        ✕
                      </PendingButton>
                    </ActionForm>
                  </div>
                </div>

                <StockLevelToggle
                  action={setPropertyStockLevel.bind(null, property.id, level.id)}
                  current={bandFromDb(level.band)}
                />
              </li>
            ))}
          </ul>
          </div>
        ))}

        {unusedStock.length > 0 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Cleaners are not asked about{" "}
            {unusedStock.map((l) => `${l.stockItem.name} (no ${stockNeedsLabel(l.stockItem.name)})`).join(", ")}. Remove with
            the ✕ if not needed.
          </p>
        )}
        {heldBack.length > 0 && (
          <p className="text-sm text-zinc-500">
            Not offered until ticked under{" "}
            <Link href={`/admin/properties/${property.id}`} className="underline underline-offset-2">
              Amenities
            </Link>
            : {heldBack.map((i) => `${i.name} (${stockNeedsLabel(i.name)})`).join(", ")}.
          </p>
        )}

        {availableItems.length > 0 ? (
          <div className="flex flex-wrap items-start gap-2">
            <AddStockLevelForm action={addPropertyStockLevel.bind(null, property.id)} items={sortByStockZone(availableItems, (i) => i.name).map((i) => ({ id: i.id, name: i.name, areaName: stockZoneFor(i.name)?.name ?? null }))} />
            {availableItems.length > 1 && (
              <AddAllStockForm action={addAllPropertyStock.bind(null, property.id)} count={availableItems.length} />
            )}
          </div>
        ) : (
          <p className="text-sm text-zinc-500">
            {unconfiguredItems.length === 0 && property.stockLevels.length === 0 ? (
              <>
                No stock items exist yet,{" "}
                <a href="/admin/stock-items/new" className="underline underline-offset-2">
                  create one
                </a>
                .
              </>
            ) : (
              "Every item that suits this property is already on it."
            )}
          </p>
        )}
      </section>
      )}
        </div>
      )}

      {tab === "inventory" &&
        (edit ? (
          <InventoryEditor
            items={inventory}
            guests={inventoryGuests(property)}
            save={saveInventory.bind(null, property.id)}
            add={addInventoryItem.bind(null, property.id)}
          />
        ) : (
          <InventoryView items={inventory} editHref="?tab=inventory&edit=1" justSaved={saved === "1"} />
        ))}

      {tab === "safety" && (
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
              Health and safety
              <InfoTooltip text="The checks this kind of property usually needs repeating, such as gas safety and electrical reports. Record the date each was completed and Evo Stays works out when it is next due and reminds your team beforehand. This is a starting list: what a property needs depends on where it is, so mark anything that does not apply and add your own." />
            </h2>
            <p className="text-sm text-zinc-500">
              Checks for: {managementLabel(property.management)}.{" "}
              <Link href={`/admin/properties/${property.id}/edit`} className="underline underline-offset-2">
                Change how it is managed
              </Link>
              .
            </p>
            <p className="text-sm text-zinc-500">
              {safetyNotRecorded > 0
                ? `${safetyNotRecorded} of ${safetyEntries.filter((e) => e.state !== "not-needed").length} checks have no date recorded yet. Reminders start once a date is recorded.`
                : "Every check here has a date recorded. You will be reminded before each one is due."}
            </p>
          </section>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,28rem),1fr))] items-start gap-3">
            {safetyEntries.map(({ entry, state, days }) => (
              <SafetyCheckCard
                key={entry.ref}
                title={entry.title}
                what={entry.what}
                statusLabel={safetyStatusLabel(state, days)}
                attention={state === "overdue" || state === "due-soon"}
                notNeeded={state === "not-needed"}
                lastDone={entry.lastCompletedOn ? formatDateOnly(entry.lastCompletedOn) : null}
                nextDue={entry.dueOn ? formatDateOnly(entry.dueOn) : null}
                intervalMonths={entry.intervalMonths}
                note={entry.note}
                today={safetyToday}
                documents={documentsByRef.get(entry.ref) ?? []}
                save={saveSafetyCheck.bind(null, property.id, entry.ref)}
                upload={uploadSafetyDocuments.bind(null, property.id, entry.ref)}
                removeDocument={removeSafetyDocument.bind(null, property.id)}
                setApplicable={setSafetyCheckApplicable.bind(null, property.id, entry.ref)}
                remove={
                  entry.custom ? removeCustomSafetyCheck.bind(null, property.id, entry.ref.slice(3)) : undefined
                }
              />
            ))}
          </ul>
          <AddSafetyCheckForm action={addCustomSafetyCheck.bind(null, property.id)} today={safetyToday} />
        </div>
      )}

      {tab === "photos" && (
        <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-zinc-900">
            Photos <span className="text-sm font-normal text-zinc-500">({property.images.length})</span>
          </h2>
          {hasPmsListing && pmsAdapter?.fetchPhotoUrls && (
            <FetchCoverPhotoButton
              action={fetchPropertyPmsPhotos.bind(null, property.id)}
              providerName={pmsAdapter.displayName}
            />
          )}
        </div>

        {property.images.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {property.images.map((img) => (
              <li key={img.id} className={card("overflow-hidden")}>
                <SafeImage
                  src={`/api/photos/${img.path}`}
                  alt={propertyDisplayName(property)}
                  gallery="property"
                  className="h-32 w-full object-cover"
                />
                <div className="flex items-center justify-between gap-2 p-2">
                  {img.isPrimary ? (
                    <span className={badge("solid")}>Cover</span>
                  ) : (
                    <ActionForm action={setPrimaryPhoto.bind(null, property.id, img.id)}>
                      <PendingButton className={button("ghost", "sm")}>
                        Make cover
                      </PendingButton>
                    </ActionForm>
                  )}
                  <ConfirmAction
                    action={deletePropertyPhoto.bind(null, property.id, img.id)}
                    label="Delete"
                    appearance="ghost"
                    ariaLabel="Delete photo"
                    question="Delete this photo? This cannot be undone."
                  />
                </div>
              </li>
            ))}
          </ul>
        )}

        <details className="w-fit">
          <summary
            className={`${button("secondary", "sm")} inline-flex w-fit cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden`}
          >
            + Add photos
          </summary>
          <ActionForm
            action={addPropertyPhotos.bind(null, property.id)}
            className={card("mt-3 flex max-w-lg flex-col gap-3 p-4")}
          >
            <label htmlFor="photos" className="text-sm font-medium">
              Choose photos
            </label>
            <input
              id="photos"
              name="photos"
              type="file"
              accept="image/*"
              multiple
              required
              className="text-sm text-zinc-600 file:mr-3 file:rounded-md file:border-0 file:bg-black/[0.06] file:px-3 file:py-1.5 file:text-sm file:font-medium"
            />
            <div>
              <PendingButton className={button("primary", "sm")}>
                Upload
              </PendingButton>
            </div>
          </ActionForm>
        </details>
      </section>
        </div>
      )}

      {tab === "billing" && (
        <div className={splitColumns}>
      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
          Billing
          <InfoTooltip text="Optional floor on billed hours per visit, so a cleaner who finishes quickly because the property was left in good condition isn't penalised for it. Invoices bill whichever is higher, actual time or this minimum. Leave blank to bill actual time only." />
        </h2>
        {property.minBillableHours !== null ? (
          <div className={card("flex flex-col gap-3 p-4")}>
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium">Minimum hours per visit</p>
              <p className="text-lg font-semibold">{property.minBillableHours}h</p>
            </div>

            {/* Once a minimum is set it's a settled business fact, not
                something to accidentally overwrite while glancing at this
                page -- same "tucked behind a disclosure" treatment as par
                settings above. */}
            <details className="border-t border-black/5 pt-3">
              <summary className="cursor-pointer text-xs text-zinc-500">Edit</summary>
              <form
                action={updatePropertyMinBillableHours.bind(null, property.id)}
                className="mt-3 flex flex-wrap items-end gap-3"
              >
                <div className="flex flex-col gap-1">
                  <label htmlFor="minBillableHours" className="text-xs text-zinc-500">
                    Minimum hours per visit
                  </label>
                  <input
                    id="minBillableHours"
                    name="minBillableHours"
                    type="number"
                    min={0}
                    step="0.25"
                    defaultValue={property.minBillableHours}
                    placeholder="e.g. 2"
                    className={`${inputCompact} w-28`}
                  />
                </div>
                <PendingButton className={button("secondary", "sm")}>
                  Save
                </PendingButton>
                <p className="w-full text-xs text-zinc-500">Clear the field and save to turn it off.</p>
              </form>
            </details>
          </div>
        ) : (
          <form
            action={updatePropertyMinBillableHours.bind(null, property.id)}
            className={card("flex flex-wrap items-end gap-3 p-4")}
          >
            <div className="flex flex-col gap-1">
              <label htmlFor="minBillableHours" className="text-sm font-medium">
                Minimum hours per visit
              </label>
              <input
                id="minBillableHours"
                name="minBillableHours"
                type="number"
                min={0}
                step="0.25"
                placeholder="e.g. 2"
                className={`${inputCompact} w-28`}
              />
            </div>
            <PendingButton className={button("secondary", "sm")}>
              Save
            </PendingButton>
          </form>
        )}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
          Cleaning costs <span className="text-sm font-normal text-zinc-500">({property.invoices.length})</span>
          <InfoTooltip text="Every invoice generated for this property, one per cleaner per billing period: this client's cleaning spend, on its own, separate from every other property." />
        </h2>

        {property.invoices.length > 0 ? (
          <ul className={cardGrid}>
            {property.invoices.map((inv) => (
              <li key={inv.id}>
                <Link
                  href={`/admin/invoices/${inv.id}`}
                  className={card("flex items-center justify-between gap-3 p-3 transition-colors hover:bg-black/[0.02]")}
                >
                  <div className="min-w-0">
                    <p className="font-medium">{companyNameOf(inv.cleaner)}</p>
                    <p className="truncate text-sm text-zinc-500">
                      {formatPeriod(inv.periodStart, inv.periodEnd)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-sm text-zinc-500">
                      {formatHours(inv.totalHours)} · {formatCurrency(inv.totalAmount)}
                    </span>
                    <span className={badge(inv.paidAt ? "success" : "warning")}>
                      {inv.paidAt ? "Paid" : "Unpaid"}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-500">
            No invoices generated yet, see{" "}
            <Link href={`/admin/invoices?propertyId=${property.id}`} className="underline underline-offset-2">
              Invoices
            </Link>
            .
          </p>
        )}
      </section>
        </div>
      )}

      {tab === "syncing" && (
        <div className={splitColumns}>
      {/* Fully hidden once a PMS listing is linked and there's nothing left
          to clean up -- a PMS listing already aggregates every channel, so
          running both at once only risks a duplicate clean for the same
          booking. Stays visible (trimmed to just the warning + feed list +
          Remove, no add-form, no horizon control -- that's moved to the PMS
          section below) as long as old feeds are still actually there, so
          staff have somewhere to go clear the conflict rather than it
          silently vanishing while still synced in the background. */}
      {(!hasPmsListing || property.calendarFeeds.length > 0) && (
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
            Calendars <span className="text-sm font-normal text-zinc-500">({property.calendarFeeds.length})</span>
            <InfoTooltip text="Airbnb, Vrbo, and Booking.com each publish their own iCal link for a listing: add one row per platform. Sync now pulls in new bookings as scheduled cleans and cancels any whose booking has disappeared, as long as that clean hasn't started yet." />
          </h2>

          {!hasPmsListing && syncHorizonControl}

          {hasPmsListing && property.calendarFeeds.length > 0 && (
            <p className="text-xs font-medium text-zinc-600">
              This property syncs via {pmsAdapter?.displayName ?? "its PMS"} now. These calendar
              feeds are still active too and could create a duplicate clean for the same booking.
              Remove them below.
            </p>
          )}

          {property.calendarFeeds.length > 0 && (
            <ul className="flex flex-col gap-2">
              {property.calendarFeeds.map((feed) => (
                <li key={feed.id} className={card("flex flex-col gap-2 p-4")}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">{feed.label}</p>
                      <p className="truncate text-sm text-zinc-500">
                        {feed.lastSyncError
                          ? `Last sync failed: ${feed.lastSyncError}`
                          : feed.lastSyncedAt
                            ? `Synced ${formatScheduledFor(feed.lastSyncedAt)}`
                            : "Never synced"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <ActionForm action={syncPropertyCalendarFeed.bind(null, property.id, feed.id)}>
                        <PendingButton className={button("secondary", "sm")}>
                          Sync now
                        </PendingButton>
                      </ActionForm>
                      <ConfirmAction
                        action={removePropertyCalendarFeed.bind(null, property.id, feed.id)}
                        label="Remove"
                        appearance="link"
                        question="Remove this calendar link? Cleans will stop being made from it."
                        confirmLabel="Yes, remove"
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Adding a new iCal feed alongside an active PMS listing is
              exactly the double-sync risk warned about above -- once a PMS
              is connected, this form is the one part of Calendars that's
              fully hidden, not just discouraged. */}
          {!hasPmsListing && (
            <details className="w-fit">
              <summary
                className={`${button("secondary", "sm")} inline-flex w-fit cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden`}
              >
                + Add calendar
              </summary>
              <ActionForm
                action={addPropertyCalendarFeed.bind(null, property.id)}
                className={card("mt-3 flex flex-wrap items-end gap-3 p-4")}
              >
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="label" className="text-sm font-medium">
                    Platform
                  </label>
                  <input
                    id="label"
                    name="label"
                    type="text"
                    required
                    placeholder="e.g. Airbnb"
                    className={`${inputCompact} w-32`}
                  />
                </div>
                <div className="flex flex-1 flex-col gap-1.5">
                  <label htmlFor="url" className="text-sm font-medium">
                    Calendar URL
                  </label>
                  <input
                    id="url"
                    name="url"
                    type="url"
                    required
                    placeholder="https://www.airbnb.co.uk/calendar/ical/....ics"
                    className={`${inputCompact} w-full`}
                  />
                </div>
                <PendingButton className={button("primary", "sm")}>
                  Add
                </PendingButton>
              </ActionForm>
            </details>
          )}
        </section>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
          {pmsAdapter?.displayName ?? "PMS"}
          <InfoTooltip text="A PMS listing already aggregates every channel (Airbnb, Vrbo, ...) into one reservation feed, so this is one listing per property rather than the several feeds Calendars needs. Syncing also runs automatically in the background every so often, not just on click." />
        </h2>

        {hasPmsListing && syncHorizonControl}

        {!pmsAdapter ? (
          <p className={card("p-4 text-sm text-zinc-500")}>
            No PMS connected on{" "}
            <Link
              href={`/admin/clients/${property.client.id}/edit`}
              className="underline underline-offset-2"
            >
              {property.client.name}
            </Link>{" "}
            yet.
          </p>
        ) : property.pmsListingId === null ? (
          <ActionForm
            action={updatePropertyPmsListingId.bind(null, property.id)}
            className={card("flex flex-wrap items-end gap-3 p-4")}
          >
            <div className="flex flex-col gap-1.5">
              <label htmlFor="pmsListingId" className="text-sm font-medium">
                {pmsAdapter.displayName} listing ID
              </label>
              {/* Plain text, not number or a digits-only pattern -- some
                  providers' listing ids aren't purely numeric, and this is
                  an opaque id throughout, never arithmetic. */}
              <input
                id="pmsListingId"
                name="pmsListingId"
                type="text"
                required
                placeholder="e.g. 12345"
                className={`${inputCompact} w-40`}
              />
            </div>
            <PendingButton className={button("primary", "sm")}>
              Link
            </PendingButton>
          </ActionForm>
        ) : (
          <div className={card("flex flex-col gap-2 p-4")}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">Listing #{property.pmsListingId}</p>
                <p className="text-sm text-zinc-500">
                  {property.pmsLastSyncError
                    ? `Last sync failed: ${property.pmsLastSyncError}`
                    : property.pmsLastSyncedAt
                      ? `Synced ${formatScheduledFor(property.pmsLastSyncedAt)}`
                      : "Never synced"}
                </p>
                {noGuestNames && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-amber-800">
                    No guest names are coming through
                    <InfoTooltip
                      text={`A guest staying on under a second booking is spotted by their name. Check the ${pmsAdapter.displayName} connection is allowed to read guest details.`}
                    />
                  </p>
                )}
                {property.pmsLastSyncError && (
                  <Link
                    href={`/admin/clients/${property.client.id}/edit`}
                    className="text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-900"
                  >
                    Check the {pmsAdapter.displayName} credentials on {property.client.name}
                  </Link>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <ActionForm action={syncPropertyPmsListing.bind(null, property.id)}>
                  <PendingButton className={button("secondary", "sm")}>
                    Sync now
                  </PendingButton>
                </ActionForm>
                <ConfirmAction
                  action={removePropertyPmsListing.bind(null, property.id)}
                  label="Remove"
                  appearance="link"
                  question="Unlink this listing? New bookings will stop creating cleans for this property."
                  confirmLabel="Yes, unlink"
                />
              </div>
            </div>
          </div>
        )}
      </section>
        </div>
      )}
    </div>
  );
}
