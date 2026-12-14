import { PendingButton } from "@/components/PendingButton";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmAction } from "@/components/ConfirmAction";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/authz";
import { updateLaundryFacility, deleteLaundryFacility, createLinenLogin, removeLinenLogin } from "../../actions";
import { AddLinenLoginForm } from "@/components/AddLinenLoginForm";
import { button, card, inputCompact, formColumns, splitColumns } from "@/lib/ui";
import { currentRegion } from "@/lib/region";

export const metadata = { title: "Edit laundry company" };

export default async function EditLaundryFacilityPage({ params }: { params: Promise<{ id: string }> }) {
  const { session, db } = await requireStaff();
  const { postcodeLabel, lookup } = currentRegion();
  const { id } = await params;

  const facility = await db.laundryFacility.findUnique({
    where: { id },
    include: { _count: { select: { loads: true, properties: true } } },
  });
  if (!facility) notFound();

  const logins = await db.user.findMany({
    where: { role: "LINEN", laundryFacilityId: id },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, email: true },
  });

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href="/admin/laundry-facilities" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Laundry companies
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Edit laundry company</h1>
      </div>

      <ActionForm action={updateLaundryFacility.bind(null, facility.id)} className={formColumns}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className="text-sm font-medium">
            Name
          </label>
          <input id="name" name="name" required defaultValue={facility.name} className={inputCompact} />
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={facility.active} />
          Active: offered when logging a new laundry drop-off
        </label>

        <div className="mt-2 flex flex-col gap-4 border-t border-black/5 pt-5 lg:col-span-2">
          <div>
            <h2 className="text-sm font-medium text-zinc-500">Delivery schedule</h2>
            <p className="mt-1 text-sm text-zinc-500">
              Used to work out when their van should arrive at each property: after the cleaner has got there, so
              there&apos;s dirty linen to collect, and before the clean linen it brings is too late to use. The schedule
              is at{" "}
              <Link href="/admin/laundry/schedule" className="underline underline-offset-2">
                Laundry &gt; Delivery schedule
              </Link>
              .
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="depotAddress" className="text-sm font-medium">
              Where the van starts from
            </label>
            <input
              id="depotAddress"
              name="depotAddress"
              defaultValue={facility.depotAddress ?? ""}
              placeholder={`Address with a ${postcodeLabel.toLowerCase()}`}
              className={inputCompact}
            />
            <p className="text-xs text-zinc-500">
              {lookup === "uk-postcodes"
                ? "Needs a UK postcode, which is how it's found on the map."
                : "Finding addresses on the map is not available for your country yet, so drive times use a typical figure."}
            </p>
          </div>

          <div className="grid grid-cols-2 items-start gap-3 lg:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="handoverPercent" className="text-sm font-medium">
                Time for the cleaner to strip the beds first (% of the clean)
              </label>
              <input
                id="handoverPercent"
                name="handoverPercent"
                type="number"
                min={0}
                max={60}
                defaultValue={facility.handoverPercent}
                className={inputCompact}
              />
              <p className="text-xs text-zinc-500">
                The van waits this long after the cleaner arrives. A share of the clean, so a bigger property gets
                longer, but much shorter than the lead time below.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="minHandoverMinutes" className="text-sm font-medium">
                But never less than (min)
              </label>
              <input
                id="minHandoverMinutes"
                name="minHandoverMinutes"
                type="number"
                min={0}
                max={120}
                defaultValue={facility.minHandoverMinutes}
                className={inputCompact}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="cleanLeadPercent" className="text-sm font-medium">
                Clean linen there with this much of the clean left (%)
              </label>
              <input
                id="cleanLeadPercent"
                name="cleanLeadPercent"
                type="number"
                min={5}
                max={90}
                defaultValue={facility.cleanLeadPercent}
                className={inputCompact}
              />
              <p className="text-xs text-zinc-500">
                A share of the clean, so a long clean (a bigger property) gets its linen earlier. 33% means 20 minutes
                before the end of an hour-long clean and an hour before the end of a three-hour one.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="minLeadMinutes" className="text-sm font-medium">
                But never less than (min)
              </label>
              <input
                id="minLeadMinutes"
                name="minLeadMinutes"
                type="number"
                min={0}
                max={240}
                defaultValue={facility.minLeadMinutes}
                className={inputCompact}
              />
              <p className="text-xs text-zinc-500">The least time the cleaner needs to change the beds.</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="defaultCleanMinutes" className="text-sm font-medium">
                Clean length until we&apos;ve learned it (min)
              </label>
              <input
                id="defaultCleanMinutes"
                name="defaultCleanMinutes"
                type="number"
                min={15}
                max={480}
                defaultValue={facility.defaultCleanMinutes}
                className={inputCompact}
              />
              <p className="text-xs text-zinc-500">
                A property&apos;s real clean length is learned from the check-in and check-out times of its past
                cleans, and takes over from this as they build up.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="stopMinutes" className="text-sm font-medium">
                Time at each property (min)
              </label>
              <input
                id="stopMinutes"
                name="stopMinutes"
                type="number"
                min={1}
                max={120}
                defaultValue={facility.stopMinutes}
                className={inputCompact}
              />
            </div>
          </div>
        </div>

        <div className="lg:col-span-2">
          <PendingButton className={button("primary", "sm")}>
            Save changes
          </PendingButton>
        </div>
      </ActionForm>

      <div className={splitColumns}>
        <section className="flex flex-col gap-3 border-t border-black/5 pt-6">
          <div>
            <h2 className="text-sm font-medium text-zinc-500">Their login</h2>
            <p className="mt-1 text-sm text-zinc-600">
              A login for {facility.name} lets them see their own delivery schedule, with the time to be at each
              property and when each cleaner arrives. They see nothing else. It covers the{" "}
              {facility._count.properties} {facility._count.properties === 1 ? "property" : "properties"} set to
              use them (choose this on a property&apos;s edit page).
            </p>
          </div>

          {logins.length > 0 && (
            <ul className="flex flex-col gap-2">
              {logins.map((login) => (
                <li key={login.id} className={card("flex items-center justify-between gap-3 p-3")}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{login.name}</p>
                    <p className="truncate text-xs text-zinc-500">{login.email}</p>
                  </div>
                  {session.user.role === "ADMIN" && (
                    <ConfirmAction
                      action={removeLinenLogin.bind(null, login.id, facility.id)}
                      label="Remove"
                      appearance="link"
                      question={`Remove ${login.name}'s login? They will not be able to sign in again.`}
                      confirmLabel="Yes, remove"
                    />
                  )}
                </li>
              ))}
            </ul>
          )}

          {session.user.role === "ADMIN" ? (
            <AddLinenLoginForm action={createLinenLogin.bind(null, facility.id)} />
          ) : (
            <p className="text-sm text-zinc-500">Only an admin can add a login.</p>
          )}
        </section>

        <section className="flex flex-col items-start gap-2 border-t border-black/5 pt-6">
          <h2 className="text-sm font-medium text-zinc-500">Delete</h2>
          {facility._count.loads > 0 ? (
            <p className="text-sm text-zinc-600">
              This facility has {facility._count.loads} {facility._count.loads === 1 ? "load" : "loads"}{" "}
              logged against it, so it can&apos;t be deleted. Turn off &quot;Active&quot; above instead.
            </p>
          ) : (
            <>
              <p className="text-sm text-zinc-600">Not used by any load yet. This cannot be undone.</p>
              <ConfirmAction
                action={deleteLaundryFacility.bind(null, facility.id)}
                label="Delete facility"
                question={`Delete ${facility.name}? This cannot be undone.`}
              />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
