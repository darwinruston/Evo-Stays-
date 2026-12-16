// What should be at a property (crockery, cutlery, pans, linen and so on) and
// what is actually there.
//
// Every property starts with a standard list sized to how many it sleeps, so
// nobody has to type one in. Nothing is stored for a standard item until
// someone counts it or changes how many there should be, which means the list
// follows the property if its bedrooms or sleeping capacity change.

import { amenitiesKnown, hasAmenity, KEY_AMENITIES, type PropertyAmenities } from "@/lib/amenities";

export const INVENTORY_ROOMS = [
  "Crockery",
  "Glassware",
  "Cutlery",
  "Pots, pans and ovenware",
  "Kitchen utensils",
  "Kitchen appliances",
  "Bedrooms",
  "Bathrooms",
  "Living and dining",
  "Laundry and cleaning",
  "Safety",
  "Outdoor",
  "Other",
] as const;

export const INVENTORY_NAME_MAX = 60;
export const INVENTORY_QUANTITY_MAX = 999;
export const INVENTORY_CUSTOM_MAX = 100;

export type InventoryProperty = PropertyAmenities & {
  bedrooms: number | null;
  bathrooms: number | null;
  maxOccupancy: number | null;
  sofaBedSleeps: number | null;
};

export type InventoryRow = {
  id: string;
  key: string | null;
  room: string;
  name: string;
  expected: number | null;
  quantity: number | null;
  countedAt: Date | null;
  createdAt: Date;
};

export type InventoryItem = {
  // How the form refers to it: the standard item's key, or the row's id.
  ref: string;
  key: string | null;
  rowId: string | null;
  room: string;
  name: string;
  // The standard number, or null for an item somebody added themselves.
  standard: number | null;
  // How many there should be. 0 means this property does not keep it.
  need: number;
  // How many were counted, or null if nobody has yet.
  have: number | null;
  countedAt: Date | null;
  createdAt: Date | null;
};

// How many guests the list is sized for, when the property does not say.
export function inventoryGuests(property: InventoryProperty): number {
  return property.maxOccupancy ?? (property.bedrooms ? property.bedrooms * 2 : 4);
}

type StandardItem = { key: string; room: (typeof INVENTORY_ROOMS)[number]; name: string; need: number };

export function standardInventory(property: InventoryProperty): StandardItem[] {
  const guests = Math.max(1, inventoryGuests(property));
  const spares = guests + 2;
  const beds = Math.max(1, property.bedrooms ?? 1);
  const baths = Math.max(1, Math.ceil(property.bathrooms ?? 1));
  const sofaBeds = property.sofaBedSleeps ? 1 : 0;

  const amenity = (id: string) => KEY_AMENITIES.find((a) => a.id === id)!;
  // Only listed when the property is known to have it.
  const has = (id: string) => hasAmenity(property, amenity(id));
  // Listed unless it is known that the property does not have it.
  const unlessMissing = (id: string) => !amenitiesKnown(property) || has(id);

  const items: StandardItem[] = [];
  const add = (room: StandardItem["room"], list: [string, string, number][]) => {
    for (const [key, name, need] of list) items.push({ key, room, name, need });
  };

  add("Crockery", [
    ["dinner-plates", "Dinner plates", spares],
    ["side-plates", "Side plates", spares],
    ["bowls", "Bowls", spares],
    ["pasta-bowls", "Pasta bowls", guests],
    ["mugs", "Mugs", spares],
    ["egg-cups", "Egg cups", guests],
    ["serving-bowls", "Serving bowls", 2],
    ["serving-plates", "Serving plates", 1],
    ["teapot", "Teapot", 1],
    ["milk-jug", "Milk jug", 1],
  ]);
  add("Glassware", [
    ["water-glasses", "Water glasses", spares],
    ["wine-glasses", "Wine glasses", spares],
    ["champagne-flutes", "Champagne flutes", guests],
    ["water-jug", "Water jug", 1],
  ]);
  add("Cutlery", [
    ["knives", "Table knives", spares],
    ["forks", "Forks", spares],
    ["dessert-spoons", "Dessert spoons", spares],
    ["teaspoons", "Teaspoons", guests * 2],
    ["soup-spoons", "Soup spoons", guests],
    ["steak-knives", "Steak knives", guests],
    ["serving-spoons", "Serving spoons", 2],
    ["cutlery-tray", "Cutlery tray", 1],
  ]);
  add("Pots, pans and ovenware", [
    ["saucepans", "Saucepans with lids", 3],
    ["frying-pans", "Frying pans", 2],
    ["stock-pot", "Large pot", 1],
    ["baking-trays", "Baking trays", 2],
    ["roasting-tin", "Roasting tin", 1],
    ["oven-dish", "Oven dish", 1],
    ["colander", "Colander", 1],
    ["mixing-bowls", "Mixing bowls", 2],
    ["measuring-jug", "Measuring jug", 1],
  ]);
  add("Kitchen utensils", [
    ["chef-knife", "Chef's knife", 1],
    ["bread-knife", "Bread knife", 1],
    ["vegetable-knife", "Small vegetable knife", 2],
    ["chopping-boards", "Chopping boards", 2],
    ["wooden-spoons", "Wooden spoons", 2],
    ["spatula", "Spatula", 1],
    ["fish-slice", "Fish slice", 1],
    ["ladle", "Ladle", 1],
    ["tongs", "Tongs", 1],
    ["whisk", "Whisk", 1],
    ["masher", "Potato masher", 1],
    ["peeler", "Vegetable peeler", 1],
    ["grater", "Grater", 1],
    ["tin-opener", "Tin opener", 1],
    ["corkscrew", "Corkscrew and bottle opener", 1],
    ["scissors", "Kitchen scissors", 1],
    ["oven-gloves", "Oven gloves", 1],
    ["tea-towels", "Tea towels", 4],
    ["washing-up-bowl", "Washing-up bowl and drainer", 1],
  ]);

  add("Kitchen appliances", [
    ["kettle", "Kettle", 1],
    ["toaster", "Toaster", 1],
  ]);
  if (unlessMissing("microwave")) add("Kitchen appliances", [["microwave", "Microwave", 1]]);
  if (has("coffee-machine")) add("Kitchen appliances", [["coffee-machine", "Coffee machine", 1]]);
  else add("Kitchen appliances", [["cafetiere", "Cafetière", 1]]);

  add("Bedrooms", [
    ["pillows", "Pillows", (guests + sofaBeds) * 2],
    ["duvets", "Duvets", beds + sofaBeds],
    ["duvet-covers", "Duvet covers", (beds + sofaBeds) * 2],
    ["sheets", "Fitted sheets", (beds + sofaBeds) * 2],
    ["pillowcases", "Pillowcases", (guests + sofaBeds) * 4],
    ["mattress-protectors", "Mattress protectors", beds],
    ["spare-blankets", "Spare blankets", beds],
    ["hangers", "Coat hangers", beds * 8],
    ["bedside-lamps", "Bedside lamps", beds * 2],
  ]);
  add("Bathrooms", [
    ["bath-towels", "Bath towels", guests * 2],
    ["hand-towels", "Hand towels", guests * 2],
    ["bath-mats", "Bath mats", baths * 2],
    ["toilet-brushes", "Toilet brushes", baths],
    ["bathroom-bins", "Bathroom bins", baths],
    ["soap-dispensers", "Soap dispensers", baths],
  ]);
  if (unlessMissing("hair-dryer")) add("Bathrooms", [["hair-dryer", "Hair dryer", 1]]);

  add("Living and dining", [
    ["dining-chairs", "Dining chairs", guests],
    ["placemats", "Placemats", guests],
    ["coasters", "Coasters", guests],
    ["cushions", "Cushions", 4],
    ["throws", "Throws", 1],
    ["tv-remote", "TV remote", 1],
  ]);

  add("Laundry and cleaning", [
    ["vacuum", "Vacuum cleaner", 1],
    ["mop", "Mop and bucket", 1],
    ["dustpan", "Dustpan and brush", 1],
    ["kitchen-bin", "Kitchen bin", 1],
    ["recycling-bins", "Recycling bins", 1],
    ["clothes-airer", "Clothes airer", 1],
  ]);
  if (unlessMissing("iron")) add("Laundry and cleaning", [["iron", "Iron", 1], ["ironing-board", "Ironing board", 1]]);

  add("Safety", [
    ["first-aid-kit", "First aid kit", 1],
    ["fire-blanket", "Fire blanket", 1],
    ["torch", "Torch", 1],
  ]);

  if (has("garden") || has("balcony")) {
    add("Outdoor", [
      ["outdoor-table", "Outdoor table", 1],
      ["outdoor-chairs", "Outdoor chairs", guests],
    ]);
  }
  if (has("bbq")) add("Outdoor", [["bbq-tools", "BBQ tool set", 1], ["bbq-cover", "BBQ cover", 1]]);
  if (has("hot-tub")) add("Outdoor", [["hot-tub-cover", "Hot tub cover", 1]]);
  if (has("fireplace")) add("Living and dining", [["fire-guard", "Fire guard", 1], ["fire-tools", "Fireside tools", 1]]);

  return items;
}

// The standard list with whatever has been counted or changed laid over it,
// then anything added by hand, in room order.
export function buildInventory(property: InventoryProperty, rows: InventoryRow[]): InventoryItem[] {
  const byKey = new Map(rows.filter((r) => r.key !== null).map((r) => [r.key, r]));
  const standard: InventoryItem[] = standardInventory(property).map((item) => {
    const row = byKey.get(item.key);
    return {
      ref: item.key,
      key: item.key,
      rowId: row?.id ?? null,
      room: item.room,
      name: item.name,
      standard: item.need,
      need: row?.expected ?? item.need,
      have: row?.quantity ?? null,
      countedAt: row?.countedAt ?? null,
      createdAt: row?.createdAt ?? null,
    };
  });
  const own: InventoryItem[] = rows
    .filter((r) => r.key === null)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((row) => ({
      ref: row.id,
      key: null,
      rowId: row.id,
      room: row.room,
      name: row.name,
      standard: null,
      need: row.expected ?? 1,
      have: row.quantity,
      countedAt: row.countedAt,
      createdAt: row.createdAt,
    }));

  const order = (room: string) => {
    const i = (INVENTORY_ROOMS as readonly string[]).indexOf(room);
    return i === -1 ? INVENTORY_ROOMS.length : i;
  };
  return [...standard, ...own].sort((a, b) => order(a.room) - order(b.room));
}

// How many are missing, going by the last count. Nothing is missing until
// someone has counted.
export function shortBy(item: InventoryItem): number {
  return item.have === null ? 0 : Math.max(0, item.need - item.have);
}
