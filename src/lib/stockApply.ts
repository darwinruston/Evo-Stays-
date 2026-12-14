// Which properties a stock item could still be put on: those without it. Ones
// missing what it needs (a coffee machine for coffee pods) are kept apart.

import type { PropertyAmenities } from "@/lib/amenities";
import { stockCanBeAdded } from "@/lib/stockNeeds";

export function propertiesWithout<P extends PropertyAmenities & { id: string }>(
  item: { name: string; levels: { propertyId: string }[] },
  properties: P[],
): P[] {
  const have = new Set(item.levels.map((l) => l.propertyId));
  return properties.filter((p) => !have.has(p.id) && stockCanBeAdded(item.name, p));
}

export function propertiesBlocked<P extends PropertyAmenities & { id: string }>(
  item: { name: string; levels: { propertyId: string }[] },
  properties: P[],
): P[] {
  const have = new Set(item.levels.map((l) => l.propertyId));
  return properties.filter((p) => !have.has(p.id) && !stockCanBeAdded(item.name, p));
}

// The columns that test needs.
export const AMENITY_COLUMNS = {
  amenities: true,
  amenitiesCheckedAt: true,
  amenitiesSyncedAt: true,
  amenityAdded: true,
  amenityRemoved: true,
} as const;
