import { prisma } from "@/lib/prisma";
import { KEY_AMENITIES, hasAmenity, type PropertyAmenities } from "@/lib/amenities";

// The short list shown to a cleaner just before they leave, to be read and
// confirmed with one "I've got it" button (see LeaveGate). It has two parts: the company's own list, the same for every
// property (Organization.leaveChecklist, edited in Settings; spelling-ok), and questions
// worked out from what this property has: the things guests use up (loo roll,
// dishwasher tablets, coffee pods...), so nobody has to set a property up for it.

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

type LeaveProperty = PropertyAmenities & { bathrooms: number | null };

// What guests use up, and so what to leave topped up, for the things this
// property has. Each says what its stock item would be called, so it is not
// asked twice where the property already counts that item on the stock step.
const SUPPLIES: { key: string; needs?: string; covers: RegExp; text: (bathrooms: number) => string; when?: (bathrooms: number) => boolean }[] = [
  {
    key: "toilet-roll",
    covers: /toilet\s*(roll|paper)|loo\s*roll/i,
    when: (bathrooms) => bathrooms > 0,
    text: (bathrooms) => (bathrooms > 1 ? "Spare toilet roll in every bathroom" : "Spare toilet roll in the bathroom"),
  },
  { key: "bin-bags", covers: /bin\s*(bags?|liners?)|rubbish\s*bags?/i, text: () => "Spare bin bags left out" },
  { key: "washing-up", covers: /washing[\s-]?up|dish\s*soap/i, text: () => "Washing-up liquid topped up" },
  {
    key: "dishwasher-tablets",
    needs: "dishwasher",
    covers: /dish\s?washer|rinse[\s-]?aid|dish(washing)?\s(tablets?|tabs?|pods?|salt)|washing\s(tablets?|tabs?)/i,
    text: () => "Dishwasher tablets left out",
  },
  {
    key: "laundry",
    needs: "washing-machine",
    covers: /laundry|washing[\s-]?(powder|liquid|capsules?|gel)|fabric[\s-]?(softener|conditioner)/i,
    text: () => "Laundry detergent left out",
  },
  {
    key: "coffee-pods",
    needs: "coffee-machine",
    covers: /(coffee|espresso)|nespresso|tassimo|dolce[\s-]?gusto/i,
    text: () => "Coffee pods or filters for the machine topped up",
  },
  {
    key: "logs",
    needs: "fireplace",
    covers: /kindling|fire[\s-]?(wood|lighters?)|(fire|wood)[\s-]logs?\b|^logs\b/i,
    text: () => "Logs and firelighters stocked",
  },
  {
    key: "bbq-fuel",
    needs: "bbq",
    covers: /\bbbq\b|barbecue|barbeque|charcoal|lumpwood/i,
    text: () => "BBQ charcoal or gas and lighters left out",
  },
];

// What this property has, as questions about the supplies guests use. Only
// things known to be there are asked about, and nothing the stock step already
// asks (stockNames: the stock items the cleaner is walked through here).
export function propertyLeaveItems(property: LeaveProperty, stockNames: string[]): LeaveItem[] {
  const bathrooms = property.bathrooms ?? 0;
  const has = (id: string) => {
    const amenity = KEY_AMENITIES.find((a) => a.id === id);
    return !!amenity && hasAmenity(property, amenity);
  };
  return SUPPLIES.filter(
    (s) =>
      (!s.needs || has(s.needs)) &&
      (!s.when || s.when(bathrooms)) &&
      !stockNames.some((name) => s.covers.test(name)),
  ).map((s) => ({ key: s.key, text: s.text(bathrooms) }));
}

// The whole list for one visit: the company's, then this property's own.
export function leaveItemsFor(company: string[], property: LeaveProperty, stockNames: string[]): LeaveItem[] {
  return [...company.map((text, i) => ({ key: `list-${i}`, text })), ...propertyLeaveItems(property, stockNames)];
}
