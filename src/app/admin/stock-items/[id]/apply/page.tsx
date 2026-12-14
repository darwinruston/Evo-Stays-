import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireStaff } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { getAreaView } from "@/lib/areas";
import { ActionForm } from "@/components/ActionForm";
import { PendingButton } from "@/components/PendingButton";
import { TickAll } from "@/components/TickAll";
import { AMENITY_COLUMNS, propertiesWithout } from "@/lib/stockApply";
import { STOCK_BANDS, STOCK_BAND_LABELS } from "@/lib/stock";
import { button, card, inputCompact } from "@/lib/ui";
import { applyStockItem } from "../../actions";

export const metadata = { title: "Add to properties" };

export default async function ApplyStockItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { session, db } = await requireStaff();
  const { id } = await params;
  const { property: inArea } = await getAreaView(session.user.organizationId, session.user.id);

  const [item, properties] = await Promise.all([
    db.stockItem.findUnique({
      where: { id },
      select: { id: true, name: true, active: true, levels: { select: { propertyId: true } } },
    }),
    db.property.findMany({
      where: inArea,
      select: { id: true, nickname: true, name: true, address: true, client: { select: { name: true } }, ...AMENITY_COLUMNS },
    }),
  ]);
  if (!item) notFound();
  // An inactive item isn't offered anywhere new.
  if (!item.active) redirect("/admin/stock-items");

  const missing = propertiesWithout(item, properties).sort((a, b) =>
    propertyDisplayName(a).localeCompare(propertyDisplayName(b)),
  );

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <div>
        <Link href="/admin/stock-items" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Stock items
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
          Add {item.name} to properties
        </h1>
      </div>

      {missing.length === 0 ? (
        <p className="text-sm text-zinc-600">Every property that can use it already has it.</p>
      ) : (
        <ActionForm action={applyStockItem.bind(null, item.id)} className="flex flex-col gap-4">
          <TickAll name="propertyId" />
          <ul className="flex flex-col gap-2">
            {missing.map((p) => (
              <li key={p.id}>
                <label className={card("flex cursor-pointer items-center gap-3 p-3")}>
                  <input type="checkbox" name="propertyId" value={p.id} defaultChecked className="h-5 w-5 shrink-0 accent-teal-700" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{propertyDisplayName(p)}</span>
                    <span className="block truncate text-xs text-zinc-500">{p.client.name}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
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
          <div>
            <PendingButton className={button("primary", "sm")}>Add to ticked properties</PendingButton>
          </div>
        </ActionForm>
      )}
    </div>
  );
}
