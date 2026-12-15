import { prisma } from "@/lib/prisma";
import { KEY_AMENITIES, hasAmenity, type PropertyAmenities } from "@/lib/amenities";
import { parseAccessOptions } from "@/lib/accessOptions";
import { cleanPrep } from "@/lib/cleanPrep";

// The short list a cleaner is asked about just before they leave, answered yes
// or no and kept with the visit like a property's own questions (see
// CleanAnswer). It has two parts: the company's own list, the same for every
// property (Organization.leaveChecklist, edited in Settings; spelling-ok), and questions
// worked out from what this property has, so nobody has to set a property up
// for it.

export const LEAVE_ITEM_MAX_LENGTH = 100;
export const LEAVE_ITEMS_MAX = 12;

// One item to a line: blanks dropped, repeats dropped, and kept to a size a
// phone screen can hold.
export function parseLeaveChecklist(text: string): string[] {
  const seen = new Set<string>();
  const items: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const item = line.trim().slice(0, LEAVE_ITEM_MAX_LENGTH);
    if (item === "" || seen.has(item.toLowerCase())) continue;
    seen.add(item.toLowerCase());
    items.push(item);
  }
  return items.slice(0, LEAVE_ITEMS_MAX);
}

export async function getLeaveChecklist(organizationId: string): Promise<string[]> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { leaveChecklist: true } });
  return org?.leaveChecklist ?? [];
}

export type LeaveItem = { key: string; text: string };

type LeaveProperty = PropertyAmenities & {
  bedrooms: number | null;
  bathrooms: number | null;
  maxOccupancy: number | null;
  sofaBedSleeps: number | null;
  accessOptions: unknown;
};

// What this property has, as questions. Only things known to be there are
// asked about: a property whose amenities nobody has recorded just gets the
// company's list and the bed and bathroom ones.
export function propertyLeaveItems(property: LeaveProperty, guestCount: number | null): LeaveItem[] {
  const items: LeaveItem[] = [];
  const add = (key: string, text: string) => items.push({ key, text });
  const has = (id: string) => {
    const amenity = KEY_AMENITIES.find((a) => a.id === id);
    return !!amenity && hasAmenity(property, amenity);
  };
  const prep = cleanPrep(property, guestCount);

  if (prep.beds > 0) add("beds", prep.beds === 1 ? "Bed made with fresh linen" : "Beds made with fresh linen in every bedroom");
  if (property.sofaBedSleeps) add("sofa-bed", prep.sofaBedNeeded ? "Sofa bed made up for this booking" : "Sofa bed folded away");
  if (prep.bathrooms > 0) {
    add("towels", prep.bathrooms === 1 ? "Fresh towels out in the bathroom" : "Fresh towels out in every bathroom");
  }

  if (has("dishwasher")) add("dishwasher", "Dishwasher run and emptied");
  if (has("washing-machine") && has("tumble-dryer")) add("laundry-machines", "Washing machine and tumble dryer empty");
  else if (has("washing-machine")) add("laundry-machines", "Washing machine empty");
  else if (has("tumble-dryer")) add("laundry-machines", "Tumble dryer empty");
  if (has("fridge")) add("fridge", "Fridge cleared of anything the guests left");
  if (has("coffee-machine")) add("coffee-machine", "Coffee machine clean and ready to use");
  if (has("iron")) add("iron", "Iron and ironing board put away");

  if (has("hot-tub")) add("hot-tub", "Hot tub checked and its cover back on");
  if (has("bbq")) add("bbq", "BBQ clean and covered");
  if (has("fireplace")) add("fireplace", "Fireplace clear of ash");
  if (has("garden") || has("balcony")) add("outside", "Garden or balcony tidy, furniture put back and doors locked");
  if (has("ev-charger")) add("ev-charger", "EV charger cable coiled and put back");

  const access = parseAccessOptions(property.accessOptions);
  if (access.includes("KEY_SAFE") || access.includes("LOCKBOX")) {
    add("key-safe", "Key safe or lockbox locked and the code scrambled");
  } else if (access.includes("SMART_LOCK")) {
    add("smart-lock", "Door locked and the keypad checked");
  } else if (access.includes("KEY_NEST")) {
    add("key-nest", "Key left for KeyNest as instructed");
  } else if (access.includes("KEYS_FROM_OFFICE")) {
    add("keys", "Keys returned or left as instructed");
  }
  return items;
}

// The whole list for one visit: the company's, then this property's own.
export function leaveItemsFor(company: string[], property: LeaveProperty, guestCount: number | null): LeaveItem[] {
  return [...company.map((text, i) => ({ key: `list-${i}`, text })), ...propertyLeaveItems(property, guestCount)];
}

// The form field one item's answer comes in under.
export function leaveField(key: string): string {
  return `leave-${key}`;
}
