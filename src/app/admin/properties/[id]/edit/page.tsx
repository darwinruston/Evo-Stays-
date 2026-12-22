import { ConfirmAction } from "@/components/ConfirmAction";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/authz";
import { getOrgModules } from "@/lib/modules";
import { propertyDisplayName } from "@/lib/address";
import { listAreas } from "@/lib/areas";
import { listKeynestKeys } from "@/lib/keynestSync";
import { PropertyForm } from "../../PropertyForm";
import { updateProperty, deleteProperty } from "../../actions";

export const metadata = { title: "Edit property" };

export default async function EditPropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { session, db } = await requireStaff();
  const { id } = await params;
  const linenCompanies = (await getOrgModules(session.user.organizationId)).laundry
    ? await db.laundryFacility.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      })
    : [];

  const property = await db.property.findUnique({
    where: { id },
    include: { client: { select: { id: true, name: true } } },
  });
  if (!property) notFound();
  const areas = await listAreas(db);
  const keynest = await listKeynestKeys(session.user.organizationId);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href={`/admin/properties/${property.id}`} className="text-sm text-zinc-500 hover:text-zinc-900">
          ← {propertyDisplayName(property)}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Edit property</h1>
        <p className="mt-1 text-sm text-zinc-500">{property.client.name}</p>
      </div>

      <PropertyForm
        action={updateProperty.bind(null, property.id)}
        property={property}
        clients={[property.client]}
        submitLabel="Save changes"
        linenCompanies={linenCompanies}
        areas={areas}
        keynest={keynest}
      />

      <section className="flex flex-col items-start gap-2 border-t border-black/5 pt-6">
        <h2 className="text-sm font-medium text-zinc-500">Delete</h2>
        <p className="text-sm text-zinc-600">
          Removes this property and its photos. This cannot be undone.
        </p>
        <ConfirmAction
          action={deleteProperty.bind(null, property.id)}
          label="Delete property"
          question="Delete this property with its photos, cleans, issues, stock and safety records? This cannot be undone."
          typeToConfirm={propertyDisplayName(property)}
        />
      </section>
    </div>
  );
}
