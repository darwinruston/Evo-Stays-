import { redirect } from "next/navigation";
import { requireCleaner } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { formatDate, formatScheduledForWithDay } from "@/lib/schedule";
import { SHOWN_TO_CLEANERS } from "@/lib/cleanVisibility";
import { ActionForm } from "@/components/ActionForm";
import { AddStaffForm } from "@/components/AddStaffForm";
import { ConfirmAction } from "@/components/ConfirmAction";
import { InfoTooltip } from "@/components/InfoTooltip";
import { PendingButton } from "@/components/PendingButton";
import { PendingInvites } from "@/components/PendingInvites";
import { badge, button, card, inputCompact } from "@/lib/ui";
import { addStaffMember, handOverClean, newStaffInviteLink, removeStaffMember } from "./actions";

export const metadata = { title: "My staff" };

// How far back finished cleans are listed, so the company can see who attended.
const DONE_DAYS = 14;

export default async function MyStaffPage() {
  const { session, db } = await requireCleaner();
  const me = await db.user.findUnique({
    where: { id: session.user.id },
    select: {
      canDelegate: true,
      scheduleHorizonDays: true,
      teamMembers: {
        where: { removedAt: null },
        orderBy: { name: "asc" },
        select: { id: true, name: true, email: true, invitePending: true },
      },
    },
  });
  if (!me?.canDelegate) redirect("/cleaner");

  const staff = me.teamMembers;
  const people = [{ id: session.user.id, name: "Me" }, ...staff.map((s) => ({ id: s.id, name: s.name }))];
  const teamIds = people.map((p) => p.id);
  const property = { select: { nickname: true, name: true, address: true } } as const;

  // The same limit on how far ahead as on "My cleans".
  const horizonCutoff =
    me.scheduleHorizonDays !== null ? new Date(new Date().getTime() + me.scheduleHorizonDays * 86_400_000) : null;
  const [upcoming, done] = await Promise.all([
    db.clean.findMany({
      where: {
        assignedToId: { in: teamIds },
        status: { in: ["PENDING", "IN_PROGRESS"] },
        ...SHOWN_TO_CLEANERS,
        ...(horizonCutoff ? { OR: [{ scheduledFor: null }, { scheduledFor: { lte: horizonCutoff } }] } : {}),
      },
      orderBy: [{ scheduledFor: "asc" }, { createdAt: "asc" }],
      include: { property },
    }),
    db.clean.findMany({
      where: {
        assignedToId: { in: teamIds },
        status: "COMPLETED",
        log: { departedAt: { gte: new Date(new Date().getTime() - DONE_DAYS * 86_400_000) } },
      },
      orderBy: { scheduledFor: "desc" },
      include: { property, log: { select: { departedAt: true } } },
    }),
  ]);
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const invited = staff.filter((s) => s.invitePending);

  return (
    <div className="flex flex-col gap-8">
      <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
        My staff
        <InfoTooltip text="Add your own cleaners here. Each gets their own login, sees only the cleans you give them, and records the stock and photos themselves. Their work is invoiced under your name." />
      </h1>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Who is doing what</h2>
        {upcoming.length === 0 ? (
          <p className="text-sm text-zinc-500">No cleans to hand out.</p>
        ) : (
          <ul className="flex flex-col gap-2 lg:grid lg:grid-cols-2 xl:grid-cols-3">
            {upcoming.map((c) => (
              <li key={c.id} className={card("flex flex-col gap-2 p-4")}>
                <div className="min-w-0">
                  <p className="font-medium">{propertyDisplayName(c.property)}</p>
                  <p className="text-sm text-zinc-500">
                    {c.scheduledFor ? formatScheduledForWithDay(c.scheduledFor) : "No day yet"}
                  </p>
                </div>
                {c.status === "PENDING" ? (
                  <ActionForm action={handOverClean.bind(null, c.id)} className="flex flex-wrap items-center gap-2">
                    <select
                      // Remounted when it changes hands, so it shows the new person.
                      key={c.assignedToId}
                      name="cleanerId"
                      defaultValue={c.assignedToId ?? ""}
                      aria-label={`Who is doing ${propertyDisplayName(c.property)}`}
                      className={`${inputCompact} min-w-0 flex-1`}
                    >
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <PendingButton className={button("secondary", "sm")}>Save</PendingButton>
                  </ActionForm>
                ) : (
                  <p className="text-sm">
                    <span className={badge("info")}>In progress</span> {nameOf.get(c.assignedToId ?? "")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {done.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Done in the last {DONE_DAYS} days</h2>
          <ul className={card("flex flex-col divide-y divide-black/5 px-4")}>
            {done.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 truncate">{propertyDisplayName(c.property)}</span>
                <span className="shrink-0 text-zinc-500">
                  {nameOf.get(c.assignedToId ?? "")}, {c.log?.departedAt ? formatDate(c.log.departedAt) : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col items-start gap-3">
        <h2 className="text-lg font-semibold">
          Staff <span className="text-sm font-normal text-zinc-500">({staff.length})</span>
        </h2>
        <AddStaffForm action={addStaffMember} />
        {invited.length > 0 && (
          <div className="w-full">
            <PendingInvites
              people={invited.map((s) => ({ id: s.id, name: s.name, email: s.email, role: "Invited" }))}
              newLink={newStaffInviteLink}
            />
          </div>
        )}
        {staff.length > 0 && (
          <ul className="flex w-full flex-col gap-2 lg:grid lg:grid-cols-2 xl:grid-cols-3">
            {staff.map((s) => (
              <li key={s.id} className={card("flex flex-wrap items-center justify-between gap-3 p-4")}>
                <div className="min-w-0">
                  <p className="font-medium">{s.name}</p>
                  <p className="truncate text-sm text-zinc-500">{s.email}</p>
                </div>
                <ConfirmAction
                  action={removeStaffMember.bind(null, s.id)}
                  label="Remove"
                  question={`Remove ${s.name}? They will not be able to sign in, and their upcoming cleans come back to you.`}
                  confirmLabel="Yes, remove them"
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
