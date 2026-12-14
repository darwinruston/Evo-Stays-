import { PendingButton } from "@/components/PendingButton";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmAction } from "@/components/ConfirmAction";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/authz";
import { updateStockItem, deleteStockItem } from "../../actions";
import { button, inputCompact } from "@/lib/ui";

export const metadata = { title: "Edit stock item" };

export default async function EditStockItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { db } = await requireStaff();
  const { id } = await params;

  const item = await db.stockItem.findUnique({
    where: { id },
    include: { _count: { select: { levels: true, usage: true } } },
  });
  if (!item) notFound();

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-8">
      <div>
        <Link href="/admin/stock-items" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Stock items
        </Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Edit stock item</h1>
          {item.active && (
            <Link href={`/admin/stock-items/${item.id}/apply`} className={button("secondary", "sm")}>
              Add to properties
            </Link>
          )}
        </div>
      </div>

      <ActionForm action={updateStockItem.bind(null, item.id)} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className="text-sm font-medium">
            Name
          </label>
          <input id="name" name="name" required defaultValue={item.name} className={inputCompact} />
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={item.active} />
          Active: shows up when adding it to a property
        </label>

        <div>
          <PendingButton className={button("primary", "sm")}>
            Save changes
          </PendingButton>
        </div>
      </ActionForm>

      <section className="flex flex-col items-start gap-2 border-t border-black/5 pt-6">
        <h2 className="text-sm font-medium text-zinc-500">Delete</h2>
        {item._count.usage > 0 ? (
          <p className="text-sm text-zinc-600">
            This item has recorded usage on {item._count.usage}{" "}
            {item._count.usage === 1 ? "clean" : "cleans"}, so it can&apos;t be deleted. Turn off
            &quot;Active&quot; above instead.
          </p>
        ) : (
          <>
            <p className="text-sm text-zinc-600">
              {item._count.levels > 0
                ? `Also removes it from the ${item._count.levels} ${item._count.levels === 1 ? "property it's" : "properties it's"} configured on.`
                : "Not configured on any property."}{" "}
              This cannot be undone.
            </p>
            <ConfirmAction
              action={deleteStockItem.bind(null, item.id)}
              label="Delete item"
              question={`Delete ${item.name} from your stock list and from every property that has it? This cannot be undone.`}
            />
          </>
        )}
      </section>
    </div>
  );
}
