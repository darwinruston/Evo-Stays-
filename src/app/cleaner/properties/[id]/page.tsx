import { SafeImage } from "@/components/SafeImage";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCleaner, cleanerPropertyWhere } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { PropertyDetails } from "@/components/PropertyDetails";
import { WelcomePackEditor } from "@/components/WelcomePackEditor";
import { addMyWelcomeItem, removeMyWelcomeItem, setMyWelcomeLevel } from "../../actions";
import { card } from "@/lib/ui";

export const metadata = { title: "Property" };

export default async function CleanerPropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { session, db } = await requireCleaner();
  const { id } = await params;

  // The assignment check is part of the query, so a property this cleaner has
  // never been sent to doesn't resolve at all -- important here because
  // access notes carry key safe and alarm codes.
  const property = await db.property.findFirst({
    where: { id, ...cleanerPropertyWhere(session.user.id) },
    include: {
      images: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
      welcomeItems: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!property) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/cleaner/properties" className="text-sm text-zinc-500 hover:text-zinc-900">
          ← Properties
        </Link>
        <h1 className="mt-2 text-lg font-semibold tracking-tight">
          {propertyDisplayName(property)}
        </h1>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <div className="flex flex-col gap-6">
          <PropertyDetails property={property} showAmenities />
        </div>

        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-medium text-zinc-500">Welcome pack</h2>
            <WelcomePackEditor
              items={property.welcomeItems}
              add={addMyWelcomeItem.bind(null, property.id)}
              remove={removeMyWelcomeItem.bind(null, property.id)}
              setLevel={setMyWelcomeLevel.bind(null, property.id)}
            />
          </section>

          {property.images.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="text-sm font-medium text-zinc-500">Photos</h2>
              <ul className="grid grid-cols-2 gap-3">
                {property.images.map((img) => (
                  <li key={img.id} className={card("overflow-hidden")}>
                    <SafeImage
                      src={`/api/photos/${img.path}`}
                      alt={propertyDisplayName(property)}
                      gallery="property"
                      className="h-28 w-full object-cover"
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
