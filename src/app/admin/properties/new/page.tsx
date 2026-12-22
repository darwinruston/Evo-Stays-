import Link from "next/link";
import { requireStaff } from "@/lib/authz";
import { getOrgModules } from "@/lib/modules";
import { listAreas } from "@/lib/areas";
import { listKeynestKeys } from "@/lib/keynestSync";
import { PropertyForm } from "../PropertyForm";
import { createProperty } from "../actions";

export const metadata = { title: "New property" };

export default async function NewPropertyPage({
  searchParams,
}: {
  searchParams: Promise<{ clientId?: string }>;
}) {
  const { session, db } = await requireStaff();
  const linenCompanies = (await getOrgModules(session.user.organizationId)).laundry
    ? await db.laundryFacility.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      })
    : [];
  // Preselected when arriving from a client's own page ("Add property").
  const { clientId } = await searchParams;

  const clients = await db.client.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const areas = await listAreas(db);
  const keynest = await listKeynestKeys(session.user.organizationId);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/properties" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Properties
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">New property</h1>
      </div>

      {clients.length === 0 ? (
        <p className="text-sm text-zinc-600">
          Add a{" "}
          <Link href="/admin/clients/new" className="underline underline-offset-2">
            client
          </Link>{" "}
          first, every property belongs to one.
        </p>
      ) : (
        <PropertyForm
          action={createProperty}
          clients={clients}
          defaultClientId={clientId}
          submitLabel="Create property"
          linenCompanies={linenCompanies}
          areas={areas}
          keynest={keynest}
          showPhotos
        />
      )}
    </div>
  );
}
