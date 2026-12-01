import Link from "next/link";
import { requireStaff } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { listAreas } from "@/lib/areas";
import { InfoTooltip } from "@/components/InfoTooltip";
import { AreaAssigner } from "./AreaAssigner";
import { setPropertyAreas } from "./actions";

export const metadata = { title: "Areas" };

export default async function PropertyAreasPage() {
  const { db } = await requireStaff();
  const [properties, areas] = await Promise.all([
    db.property.findMany({
      select: { id: true, nickname: true, name: true, address: true, area: true, client: { select: { name: true } } },
    }),
    listAreas(db),
  ]);
  const rows = properties
    .map((p) => ({
      id: p.id,
      name: propertyDisplayName(p),
      address: p.address,
      client: p.client.name,
      area: p.area,
    }))
    // Those still to be sorted first, then by area, so a patch sits together.
    .sort((a, b) => (a.area ?? "").localeCompare(b.area ?? "") || a.name.localeCompare(b.name));

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <Link href="/admin/properties" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Properties
        </Link>
        <h1 className="mt-2 flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
          Areas
          <InfoTooltip text="Put each property in a patch, named however your team talks about it, such as Sussex or London. Everyone can then choose which areas they see, from the buttons at the top of the cleans, properties and other pages." />
        </h1>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-zinc-600">No properties yet.</p>
      ) : (
        <AreaAssigner properties={rows} areas={areas} save={setPropertyAreas} />
      )}
    </div>
  );
}
