import Link from "next/link";
import { requireStaff } from "@/lib/authz";
import { badge, button, card } from "@/lib/ui";
import { InfoTooltip } from "@/components/InfoTooltip";
import { getAreaView } from "@/lib/areas";
import { AMENITY_COLUMNS, propertiesBlocked, propertiesWithout } from "@/lib/stockApply";
import { stockNeedsLabel } from "@/lib/stockNeeds";

export const metadata = { title: "Stock items" };

export default async function StockItemsPage({
  searchParams,
}: {
  searchParams: Promise<{ added?: string; count?: string }>;
}) {
  const { session, db } = await requireStaff();
  const { added, count } = await searchParams;
  const { property: inArea } = await getAreaView(session.user.organizationId, session.user.id);

  const [items, properties] = await Promise.all([
    db.stockItem.findMany({
      orderBy: { name: "asc" },
      include: { levels: { select: { propertyId: true } } },
    }),
    db.property.findMany({ where: inArea, select: { id: true, ...AMENITY_COLUMNS } }),
  ]);
  const justAdded = added ? items.find((i) => i.id === added) : null;
  const addedCount = Number(count) || 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/stock" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Stock
        </Link>
        <div className="mt-2 flex items-center justify-between">
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
            Stock items
            <InfoTooltip text="The catalogue every property's stock is picked from. The order a cleaner checks stock in is worked out from the item names, so there is nothing to set up. Items that need something, such as coffee pods or dishwasher tablets, can only go on properties with it ticked under Amenities." />
          </h1>
          <Link href="/admin/stock-items/new" className={button("primary", "sm")}>
            New item
          </Link>
        </div>
      </div>

      {justAdded && (
        <p role="status" className={card("border-l-4 border-teal-600 p-4 text-sm text-zinc-700")}>
          {justAdded.name} added to {addedCount} {addedCount === 1 ? "property" : "properties"}.
        </p>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-zinc-600">No stock items yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.id} className={card("flex items-center justify-between gap-3 pr-4")}>
              <Link
                href={`/admin/stock-items/${item.id}/edit`}
                className="min-w-0 flex-1 p-4 transition-colors hover:bg-black/[0.02]"
              >
                <p className="font-medium [overflow-wrap:anywhere]">{item.name}</p>
                <p className="text-sm text-zinc-500">
                  Configured on {item.levels.length} {item.levels.length === 1 ? "property" : "properties"}
                  {stockNeedsLabel(item.name) && ` · needs ${stockNeedsLabel(item.name)}`}
                </p>
              </Link>
              {!item.active ? (
                <span className={badge("outline")}>Inactive</span>
              ) : (
                // A new item keeps the button even when nothing can take it
                // yet, as the page behind it says why.
                (propertiesWithout(item, properties).length > 0 ||
                  (item.levels.length === 0 && propertiesBlocked(item, properties).length > 0)) && (
                  <Link href={`/admin/stock-items/${item.id}/apply`} className={`${button("secondary", "sm")} shrink-0`}>
                    Add to properties
                  </Link>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
