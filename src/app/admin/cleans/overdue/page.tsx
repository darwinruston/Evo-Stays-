import Link from "next/link";
import { requireStaff } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { getAreaView } from "@/lib/areas";
import { ActionForm } from "@/components/ActionForm";
import { ClearOverdueButtons } from "@/components/ClearOverdueButtons";
import { InfoTooltip } from "@/components/InfoTooltip";
import { TickAll } from "@/components/TickAll";
import { isOverdue } from "@/lib/overdue";
import { formatScheduledForWithDay } from "@/lib/schedule";
import { badge, card } from "@/lib/ui";
import { clearOverdueCleans } from "../actions";

export const metadata = { title: "Overdue cleans" };

export default async function OverdueCleansPage({
  searchParams,
}: {
  searchParams: Promise<{ cleared?: string; as?: string }>;
}) {
  const { session, db } = await requireStaff();
  const { cleared, as } = await searchParams;
  const view = await getAreaView(session.user.organizationId, session.user.id);

  const overdue = (
    await db.clean.findMany({
      where: { status: { in: ["PENDING", "IN_PROGRESS"] }, scheduledFor: { lt: new Date() }, property: view.property },
      orderBy: { scheduledFor: "asc" },
      include: {
        property: { select: { nickname: true, name: true, address: true, client: { select: { name: true } } } },
        assignedTo: { select: { name: true } },
      },
    })
  ).filter(isOverdue);
  const clearedCount = Number(cleared) || 0;

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <div>
        <Link href="/admin/cleans" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Cleans
        </Link>
        <h1 className="mt-2 flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
          Overdue cleans
          <InfoTooltip text="Cleans whose day has gone without being finished. Say whether they were done or didn't happen. Nobody is sent a notification. A clean marked as done here has no hours recorded, so it isn't put on an invoice." />
        </h1>
      </div>

      {clearedCount > 0 && (
        <p role="status" className={card("border-l-4 border-teal-600 p-4 text-sm text-zinc-700")}>
          {clearedCount} {clearedCount === 1 ? "clean" : "cleans"} {as === "done" ? "marked as done" : "cancelled"}.
        </p>
      )}

      {overdue.length === 0 ? (
        <p className="text-sm text-zinc-600">Nothing overdue.</p>
      ) : (
        <ActionForm action={clearOverdueCleans} className="flex flex-col gap-4">
          <TickAll name="cleanId" />
          <ul className="flex flex-col gap-2">
            {overdue.map((c) => (
              <li key={c.id} className={card("flex items-start gap-3 p-3")}>
                <input
                  type="checkbox"
                  name="cleanId"
                  value={c.id}
                  id={`clean-${c.id}`}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-teal-700"
                />
                <label htmlFor={`clean-${c.id}`} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block text-sm font-medium [overflow-wrap:anywhere]">{propertyDisplayName(c.property)}</span>
                  <span className="block text-xs text-zinc-500">
                    {c.scheduledFor && formatScheduledForWithDay(c.scheduledFor)} · {c.assignedTo?.name ?? "Unassigned"} ·{" "}
                    {c.property.client.name}
                  </span>
                  {c.status === "IN_PROGRESS" && (
                    <span className={`mt-1 ${badge("warning")}`}>Checked in, never checked out</span>
                  )}
                </label>
                <Link href={`/admin/cleans/${c.id}`} className="shrink-0 text-xs text-zinc-500 underline underline-offset-2">
                  Open
                </Link>
              </li>
            ))}
          </ul>
          <ClearOverdueButtons />
        </ActionForm>
      )}
    </div>
  );
}
