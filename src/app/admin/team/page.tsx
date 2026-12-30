import Link from "next/link";
import { requireStaff } from "@/lib/authz";
import { ACTIVE_CLEANER, companyNameOf } from "@/lib/cleaningTeams";
import { getOrgModules } from "@/lib/modules";
import { weekBounds } from "@/lib/schedule";
import { SYSTEM_USER_ID_PREFIX } from "@/lib/systemUser";
import { Avatar } from "@/components/Avatar";
import { AddTeamMemberForm } from "@/components/AddTeamMemberForm";
import { StaffRow } from "@/components/StaffRow";
import { badge, button, card, cardGrid } from "@/lib/ui";
import { createTeamMember, updateStaff, deleteStaff, newInviteLink, checkCleanerAlerts } from "./actions";
import { ActionForm } from "@/components/ActionForm";
import { PendingButton } from "@/components/PendingButton";
import { pushConfigured } from "@/lib/push";
import { PendingInvites } from "@/components/PendingInvites";
import { InfoTooltip } from "@/components/InfoTooltip";

export const metadata = { title: "People" };

// Open to every staff login: Office staff need the cleaners here (pay rates,
// properties, days off) now that Cleaners no longer has a tab of its own. What
// only an Admin can do (add or change Admin and Office logins) is left off
// their view.
export default async function TeamPage({ searchParams }: { searchParams: Promise<{ alertsChecked?: string }> }) {
  const { session, db } = await requireStaff();
  const alertsChecked = Number((await searchParams).alertsChecked) || 0;
  const pushReady = pushConfigured();
  const isAdmin = session.user.role === "ADMIN";
  const modules = await getOrgModules(session.user.organizationId);
  const { start, end } = weekBounds();

  const [staff, cleaners, thisWeekByCleaner, linen] = await Promise.all([
    db.user.findMany({
      where: { role: { in: ["ADMIN", "OFFICE"] }, NOT: { id: { startsWith: SYSTEM_USER_ID_PREFIX } } },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      select: { id: true, name: true, email: true, role: true },
    }),
    db.user.findMany({
      where: ACTIVE_CLEANER,
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        invitePending: true,
        canDelegate: true,
        companyName: true,
        teamLead: { select: { name: true, companyName: true } },
        _count: { select: { assignedCleans: true, pushSubscriptions: true } },
      },
    }),
    // One grouped query rather than a count per cleaner: the point of the
    // list is comparing workload at a glance.
    db.clean.groupBy({
      by: ["assignedToId"],
      where: { assignedToId: { not: null }, scheduledFor: { gte: start, lt: end }, status: { not: "CANCELLED" } },
      _count: { _all: true },
    }),
    modules.laundry
      ? db.user.findMany({
          where: { role: "LINEN" },
          orderBy: { name: "asc" },
          select: { id: true, name: true, email: true, laundryFacilityId: true, laundryFacility: { select: { name: true } } },
        })
      : [],
  ]);

  // Invited but not set up yet. Office staff can only re-invite cleaners, so
  // that is all they are shown.
  const waiting = await db.user.findMany({
    where: { invitePending: true, role: isAdmin ? { in: ["ADMIN", "OFFICE", "CLEANER"] } : "CLEANER" },
    orderBy: { name: "asc" },
    select: { id: true, name: true, email: true, role: true },
  });
  const roleName: Record<string, string> = { ADMIN: "Admin", OFFICE: "Office", CLEANER: "Cleaner" };

  const thisWeek = new Map(thisWeekByCleaner.map((g) => [g.assignedToId as string, g._count._all]));

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
            People
            <InfoTooltip text="Everyone who signs in to your company, and what they do. Each person has their own login, so the Activity tab shows who changed what." />
          </h1>
        </div>
        {/* Under the heading, not beside it: the form opens in place, at the
            left, instead of being pushed to the far edge of a header row. */}
        <div>
          <AddTeamMemberForm action={createTeamMember} cleanersOnly={!isAdmin} />
        </div>
      </div>

      {waiting.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
            Waiting to join <span className="text-sm font-normal text-zinc-500">({waiting.length})</span>
            <InfoTooltip text="Invited but not yet set up. If their link expired or got lost, make a new one: the old link stops working." />
          </h2>
          <PendingInvites people={waiting.map((w) => ({ ...w, role: roleName[w.role] }))} newLink={newInviteLink} />
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
          Admin and office <span className="text-sm font-normal text-zinc-500">({staff.length})</span>
          <InfoTooltip text="Admins can also manage the team and Settings. Office staff run the day-to-day but can't." />
        </h2>
        <ul className={cardGrid}>
          {staff.map((s) =>
            isAdmin ? (
              <StaffRow
                key={s.id}
                name={s.name}
                email={s.email}
                role={s.role as "ADMIN" | "OFFICE"}
                isSelf={s.id === session.user.id}
                activityHref={`/admin/audit?actor=${s.id}`}
                updateAction={updateStaff.bind(null, s.id)}
                removeAction={deleteStaff.bind(null, s.id)}
              />
            ) : (
              <li key={s.id} className={card("flex items-center justify-between gap-3 p-4")}>
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-medium">
                    {s.name}
                    <span className={badge(s.role === "ADMIN" ? "info" : "neutral")}>
                      {s.role === "ADMIN" ? "Admin" : "Office"}
                    </span>
                    {s.id === session.user.id && <span className="text-xs font-normal text-zinc-500">You</span>}
                  </p>
                  <p className="truncate text-sm text-zinc-500">{s.email}</p>
                </div>
              </li>
            ),
          )}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
          Cleaners <span className="text-sm font-normal text-zinc-500">({cleaners.length})</span>
          <InfoTooltip text="They see only the properties they have cleans at. Open a cleaner to set their pay rate, properties and days off." />
        </h2>
        {cleaners.length > 0 &&
          (pushReady ? (
            <div className="flex flex-col items-start gap-2">
              <p className="text-sm text-zinc-600">
                {cleaners.filter((c) => c._count.pushSubscriptions > 0).length} of {cleaners.length} have alerts on.
              </p>
              <ActionForm action={checkCleanerAlerts} className="flex flex-col items-start gap-2">
                <PendingButton className={button("secondary", "sm")}>Send all cleaners an alerts check</PendingButton>
              </ActionForm>
              {alertsChecked > 0 && (
                <p role="status" className="text-sm text-emerald-700">
                  Sent to {alertsChecked} {alertsChecked === 1 ? "cleaner" : "cleaners"}.
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-zinc-600">Phone alerts aren&apos;t set up on this server yet.</p>
          ))}
        {cleaners.length === 0 ? (
          <p className="text-sm text-zinc-500">No cleaners yet. Add one with the button above.</p>
        ) : (
          <ul className={cardGrid}>
            {cleaners.map((c) => {
              const week = thisWeek.get(c.id) ?? 0;
              return (
                <li key={c.id}>
                  <Link
                    href={`/admin/cleaners/${c.id}`}
                    className={card("flex items-center gap-3 p-4 transition-colors hover:bg-black/[0.02]")}
                  >
                    <Avatar name={c.name} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{c.name}</p>
                      {(c.teamLead || c.canDelegate) && (
                        <p className="truncate text-xs text-zinc-500">
                          {c.teamLead ? `Works for ${companyNameOf(c.teamLead)}` : `${companyNameOf(c)}, has their own staff`}
                        </p>
                      )}
                      <p className="truncate text-sm text-zinc-500">{c.email}</p>
                      {pushReady && !c.invitePending && (
                        <span className={`mt-1 ${badge(c._count.pushSubscriptions > 0 ? "success" : "warning")}`}>
                          {c._count.pushSubscriptions > 0 ? "Alerts on" : "Alerts off"}
                        </span>
                      )}
                    </div>
                    <div className="shrink-0 text-right text-sm text-zinc-500">
                      <p>
                        {week} {week === 1 ? "clean" : "cleans"} this week
                      </p>
                      <p className="text-xs text-zinc-400">{c._count.assignedCleans} total</p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {modules.laundry && (
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
            Linen companies <span className="text-sm font-normal text-zinc-500">({linen.length})</span>
            <InfoTooltip text="They see only their own delivery schedule. A login is added from the linen company's own page." />
          </h2>
          {linen.length === 0 ? (
            <p className="text-sm text-zinc-500">
              No linen company logins yet.{" "}
              <Link href="/admin/laundry-facilities" className="underline underline-offset-2 hover:text-zinc-900">
                Linen companies
              </Link>
            </p>
          ) : (
            <ul className={cardGrid}>
              {linen.map((l) => (
                <li key={l.id}>
                  <Link
                    href={
                      l.laundryFacilityId ? `/admin/laundry-facilities/${l.laundryFacilityId}/edit` : "/admin/laundry-facilities"
                    }
                    className={card("flex items-center justify-between gap-3 p-4 transition-colors hover:bg-black/[0.02]")}
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{l.name}</p>
                      <p className="truncate text-sm text-zinc-500">{l.email}</p>
                    </div>
                    {l.laundryFacility && <span className="shrink-0 text-sm text-zinc-500">{l.laundryFacility.name}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
