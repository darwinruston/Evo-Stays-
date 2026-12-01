import Link from "next/link";
import { requireStaff } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { InfoTooltip } from "@/components/InfoTooltip";
import { MyListPicker } from "./MyListPicker";
import { saveMyList } from "./actions";

export const metadata = { title: "My list" };

export default async function MyListPage() {
  const { session, db } = await requireStaff();
  const [properties, user] = await Promise.all([
    db.property.findMany({
      select: { id: true, nickname: true, name: true, address: true, area: true, client: { select: { name: true } } },
    }),
    db.user.findUnique({ where: { id: session.user.id }, select: { viewPropertyIds: true } }),
  ]);
  const existing = new Set(properties.map((p) => p.id));
  const initial = (user?.viewPropertyIds ?? []).filter((id) => existing.has(id));
  const rows = properties
    .map((p) => ({
      id: p.id,
      name: propertyDisplayName(p),
      address: p.address,
      client: p.client.name,
      area: p.area,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <Link href="/admin/properties" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Properties
        </Link>
        <h1 className="mt-2 flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
          My list
          <InfoTooltip text="Tick the properties you look after day to day. Only you see this list, and it stays until you change it. A property added later is not in it until you tick it here." />
        </h1>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-zinc-600">No properties yet.</p>
      ) : (
        <MyListPicker properties={rows} initial={initial} save={saveMyList} />
      )}
    </div>
  );
}
