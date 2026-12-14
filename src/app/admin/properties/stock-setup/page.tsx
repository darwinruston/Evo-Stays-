import Link from "next/link";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/authz";
import { requireModule } from "@/lib/modules";
import { propertyDisplayName } from "@/lib/address";
import { KEY_AMENITIES, hasAmenity } from "@/lib/amenities";
import { ActionForm } from "@/components/ActionForm";
import { InfoTooltip } from "@/components/InfoTooltip";
import { PendingButton } from "@/components/PendingButton";
import { AMENITY_COLUMNS } from "@/lib/stockApply";
import { stockNeeds } from "@/lib/stockNeeds";
import { afterStockSetupPath } from "@/lib/stockSetup";
import { STOCK_BANDS, STOCK_BAND_LABELS } from "@/lib/stock";
import { sortByStockZone } from "@/lib/stockZones";
import { button, card, inputCompact } from "@/lib/ui";
import { addStockToNewProperties } from "../actions";

export const metadata = { title: "Add stock items" };

export default async function StockSetupPage({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  const { session, db } = await requireStaff();
  await requireModule(session.user.organizationId, "stock", "/admin/properties");
  const ids = ((await searchParams).ids ?? "").split(",").filter(Boolean);

  const [properties, catalogue] = await Promise.all([
    db.property.findMany({
      where: { id: { in: ids } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        clientId: true,
        nickname: true,
        name: true,
        address: true,
        stockLevels: { select: { stockItemId: true } },
        ...AMENITY_COLUMNS,
      },
    }),
    db.stockItem.findMany({ where: { active: true }, select: { id: true, name: true } }),
  ]);
  if (properties.length === 0) redirect("/admin/properties");

  const items = sortByStockZone(catalogue, (i) => i.name);
  const single = properties.length === 1;

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
          Add all relevant stock items?
          <InfoTooltip text="Puts your stock list on the new property in one go. Items that need something, such as coffee pods, are only added where it is ticked. You can change any of it later from the property's page." />
        </h1>
        <p className="mt-1 text-sm text-zinc-500 [overflow-wrap:anywhere]">
          {single ? propertyDisplayName(properties[0]) : `${properties.length} new properties`}
        </p>
      </div>

      <ActionForm action={addStockToNewProperties} className="flex flex-col gap-4">
        {properties.map((property) => {
          const have = new Set(property.stockLevels.map((l) => l.stockItemId));
          const missing = items.filter((i) => !have.has(i.id));
          const always = missing.filter((i) => stockNeeds(i.name).length === 0);
          // Each thing some item needs, with the items it brings.
          const optional = KEY_AMENITIES.map((amenity) => ({
            amenity,
            brings: missing.filter((i) => stockNeeds(i.name).some((a) => a.id === amenity.id)),
          })).filter((o) => o.brings.length > 0);

          return (
            <div key={property.id} className={card("flex flex-col gap-3 p-4")}>
              <input type="hidden" name="shownId" value={property.id} />
              {single ? (
                <input type="hidden" name="propertyId" value={property.id} />
              ) : (
                <label className="flex cursor-pointer items-center gap-3">
                  <input type="checkbox" name="propertyId" value={property.id} defaultChecked className="h-5 w-5 shrink-0 accent-teal-700" />
                  <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{propertyDisplayName(property)}</span>
                </label>
              )}

              {missing.length === 0 && <p className="text-sm text-zinc-500">It already has every item.</p>}
              {always.length > 0 && (
                <p className="text-sm text-zinc-600">
                  <span className="font-medium text-zinc-900">
                    Adds {always.length} {always.length === 1 ? "item" : "items"}:
                  </span>{" "}
                  {always.map((i) => i.name).join(", ")}
                </p>
              )}
              {optional.length > 0 && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-2 text-sm font-medium">Tick what it has to add these too</legend>
                  {optional.map(({ amenity, brings }) => (
                    <label key={amenity.id} className="flex cursor-pointer items-start gap-3 text-sm">
                      <input
                        type="checkbox"
                        name={`amenity-${property.id}`}
                        value={amenity.id}
                        defaultChecked={hasAmenity(property, amenity)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-teal-700"
                      />
                      <span className="min-w-0">
                        {amenity.label}
                        <span className="text-zinc-500">: {brings.map((i) => i.name).join(", ")}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
            </div>
          );
        })}

        <label className="flex w-44 flex-col gap-1.5">
          <span className="text-sm font-medium">Starting level</span>
          <select name="band" defaultValue="high" className={inputCompact}>
            {STOCK_BANDS.map((b) => (
              <option key={b} value={b}>
                {STOCK_BAND_LABELS[b]}
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <PendingButton className={button("primary", "sm")}>Yes, add them</PendingButton>
          <Link href={afterStockSetupPath(properties)} className={button("secondary", "sm")}>
            No, not now
          </Link>
        </div>
      </ActionForm>
    </div>
  );
}
