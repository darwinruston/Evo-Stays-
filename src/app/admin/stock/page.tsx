import { stockSuits } from "@/lib/dishwasherStock";
import Link from "next/link";
import { requireStaff } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { bandFromDb, isRunningLow } from "@/lib/stock";
import { groupByStockZone } from "@/lib/stockZones";
import { StockLevelIndicator } from "@/components/StockLevelIndicator";
import { card } from "@/lib/ui";
import { getAreaView } from "@/lib/areas";

export const metadata = { title: "Stock" };

export default async function StockOverviewPage() {
  const { session, db } = await requireStaff();
  const { property: inArea } = await getAreaView(session.user.organizationId, session.user.id);

  // Every configured level, not just low ones -- filtering happens here in
  // JS rather than in the query, since "low" is a comparison between two
  // columns on the same row (SQLite can't express that in a where clause
  // without raw SQL, and this list is small enough that it doesn't matter).
  const levels = await db.propertyStockLevel.findMany({
    where: { property: inArea },
    include: {
      stockItem: true,
      property: { select: { id: true, nickname: true, name: true, address: true, amenities: true, amenitiesCheckedAt: true, amenitiesSyncedAt: true, amenityAdded: true, amenityRemoved: true, client: { select: { name: true } } } },
    },
    orderBy: { updatedAt: "desc" },
  });

  // Welcome pack items are kept track of the same way, so they show here too.
  const welcome = await db.propertyWelcomeItem.findMany({
    where: { property: inArea },
    include: { property: { select: { id: true, nickname: true, name: true, address: true, client: { select: { name: true } } } } },
    orderBy: { createdAt: "asc" },
  });

  const low = [
    ...levels
      .filter((l) => isRunningLow(l) && stockSuits(l.stockItem.name, l.property))
      .map((l) => ({ id: l.id, name: l.stockItem.name, band: l.band, property: l.property, updatedAt: l.updatedAt, welcome: false })),
    ...welcome
      .filter(isRunningLow)
      .map((w) => ({ id: w.id, name: w.name, band: w.band, property: w.property, updatedAt: w.updatedAt, welcome: true })),
  ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  // Grouped by property for the "All stock" browse section below -- sorted
  // alphabetically so it reads the same way on every visit, unlike "Running
  // low" above (deliberately ordered by most-recently-updated, which suits
  // an alert feed but not something meant to be scanned as a whole).
  type Level = (typeof levels)[number];
  type Shown = (typeof welcome)[number]["property"];
  const byProperty = new Map<string, { property: Shown; levels: Level[]; welcome: typeof welcome }>();
  const groupFor = (property: Shown) => {
    const group = byProperty.get(property.id) ?? { property, levels: [], welcome: [] };
    byProperty.set(property.id, group);
    return group;
  };
  for (const level of levels) groupFor(level.property).levels.push(level);
  for (const item of welcome) groupFor(item.property).welcome.push(item);
  const propertyGroups = [...byProperty.values()]
    .map((group) => ({
      ...group,
      // Within a property, by where each is kept in the order a cleaner walks
      // through it, then by name.
      areaGroups: groupByStockZone(group.levels, (l) => l.stockItem.name),
    }))
    .sort((a, b) => propertyDisplayName(a.property).localeCompare(propertyDisplayName(b.property)));

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Stock</h1>
        <Link href="/admin/stock-items" className="text-sm text-zinc-500 hover:text-zinc-900">
          Manage catalogue →
        </Link>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-zinc-500">Running low ({low.length})</h2>
        {low.length === 0 ? (
          <p className="text-sm text-zinc-600">Nothing running low right now.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {low.map((level) => (
              <li key={level.id}>
                <Link
                  href={`/admin/properties/${level.property.id}`}
                  className={card("flex items-center justify-between gap-4 p-4 transition-colors hover:bg-black/[0.02]")}
                >
                  <div className="min-w-0">
                    <p className="font-medium">{level.name}</p>
                    <p className="truncate text-sm text-zinc-500">
                      {level.welcome && "Welcome pack · "}
                      {propertyDisplayName(level.property)} · {level.property.client.name}
                    </p>
                  </div>
                  <StockLevelIndicator band={bandFromDb(level.band)} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-sm font-medium text-zinc-500">
          All stock ({levels.length + welcome.length} {levels.length + welcome.length === 1 ? "item" : "items"} across{" "}
          {propertyGroups.length} {propertyGroups.length === 1 ? "property" : "properties"})
        </h2>
        {propertyGroups.length === 0 ? (
          <p className="text-sm text-zinc-600">
            No property has stock levels set up yet. Add some from a property&apos;s own page.
          </p>
        ) : (
          <div className="flex flex-col gap-6">
            {propertyGroups.map(({ property, areaGroups, welcome: pack }) => (
              <div key={property.id} className="flex flex-col gap-2">
                <Link
                  href={`/admin/properties/${property.id}`}
                  className="text-sm font-medium text-zinc-900 hover:underline"
                >
                  {propertyDisplayName(property)}{" "}
                  <span className="font-normal text-zinc-500">· {property.client.name}</span>
                </Link>
                {areaGroups.map((group) => (
                  <div key={group.zone?.id ?? "other"} className="flex flex-col gap-2">
                    {(group.zone || areaGroups.length > 1) && (
                      <h3 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">
                        {group.zone ? group.zone.name : "Other"}
                      </h3>
                    )}
                    <ul className="flex flex-col gap-2">
                      {group.rows.map((level) => (
                        <li key={level.id} className={card("flex items-center justify-between gap-4 p-4")}>
                          <p className="font-medium">{level.stockItem.name}</p>
                          <StockLevelIndicator band={bandFromDb(level.band)} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {pack.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <h3 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Welcome pack</h3>
                    <ul className="flex flex-col gap-2">
                      {pack.map((item) => (
                        <li key={item.id} className={card("flex items-center justify-between gap-4 p-4")}>
                          <p className="font-medium">{item.name}</p>
                          <StockLevelIndicator band={bandFromDb(item.band)} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
