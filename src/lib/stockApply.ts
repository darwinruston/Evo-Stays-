// Which properties a stock item could still be put on: those without it, leaving
// out any it makes no sense at (dishwasher supplies with no dishwasher).

import type { PropertyAmenities } from "@/lib/amenities";
import { stockSuits } from "@/lib/dishwasherStock";

export function propertiesWithout<P extends PropertyAmenities & { id: string }>(
  item: { name: string; levels: { propertyId: string }[] },
  properties: P[],
): P[] {
  const have = new Set(item.levels.map((l) => l.propertyId));
  return properties.filter((p) => !have.has(p.id) && stockSuits(item.name, p));
}

// The columns that test needs.
export const AMENITY_COLUMNS = {
  amenities: true,
  amenitiesCheckedAt: true,
  amenitiesSyncedAt: true,
  amenityAdded: true,
  amenityRemoved: true,
} as const;
