// Stock that only makes sense where the property has a particular thing:
// coffee pods need a coffee machine, rinse aid a dishwasher, and so on. Worked
// out from the item's name, so nobody has to mark items up.
//
// Two questions, deliberately different:
//  - stockCanBeAdded: may it be put on this property? Only with the amenity
//    ticked.
//  - stockSuits: should stock already here still be asked about? Yes, unless it
//    is known the property doesn't have the thing. With nothing recorded about a
//    property, what was already set up there stays.

import { KEY_AMENITIES, amenitiesKnown, hasAmenity, type KeyAmenity, type PropertyAmenities } from "@/lib/amenities";

// First match wins, so the more particular names come first.
const RULES: { pattern: RegExp; not?: RegExp; needs: string[] }[] = [
  // Washing-up liquid is for washing by hand, so it doesn't count.
  {
    pattern: /laundry|washing[\s-]?machine|washing[\s-]?(powder|liquid|capsules?|gel)|fabric[\s-]?(softener|conditioner)|clothes/i,
    needs: ["washing-machine"],
  },
  { pattern: /tumble[\s-]?dr(y|ier|yer)|dryer[\s-]?(sheets?|balls?)/i, needs: ["tumble-dryer"] },
  {
    pattern: /dish\s?washer|rinse[\s-]?aid|\bdish(washing)?\s(tablets?|tabs?|pods?|salt)\b|\bwashing\s(tablets?|tabs?)\b/i,
    needs: ["dishwasher"],
  },
  {
    pattern: /(coffee|espresso)[\s-]?(pods?|capsules?|pads?|beans|filters?|machine)|nespresso|tassimo|dolce[\s-]?gusto/i,
    needs: ["coffee-machine"],
  },
  { pattern: /hot[\s-]?tub|jacuzzi|\bspa[\s-](chemicals?|chlorine|filters?|shock)/i, needs: ["hot-tub"] },
  { pattern: /fire[\s-]?lighters?/i, needs: ["fireplace", "bbq"] },
  {
    pattern: /\bbbq\b|barbecue|barbeque|lumpwood|^charcoal\b|charcoal briquettes/i,
    not: /sauce|crisps|flavour/i,
    needs: ["bbq"],
  },
  { pattern: /kindling|fire[\s-]?wood|(fire|wood)[\s-]logs?\b|^logs\b|fireplace/i, needs: ["fireplace"] },
  { pattern: /oven[\s-]?(cleaner|liners?)/i, needs: ["oven"] },
  { pattern: /kettle/i, needs: ["kettle"] },
  { pattern: /toaster/i, needs: ["toaster"] },
  { pattern: /ice[\s-]?cube|freezer/i, needs: ["freezer"] },
  { pattern: /ironing/i, needs: ["iron"] },
  { pattern: /bubble[\s-]?bath|bath[\s-](bombs?|salts?|foam|soak)/i, needs: ["bath"] },
];

// What the item needs, any one of which will do. Empty for most things.
export function stockNeeds(itemName: string): KeyAmenity[] {
  const rule = RULES.find((r) => r.pattern.test(itemName) && !r.not?.test(itemName));
  return rule ? KEY_AMENITIES.filter((a) => rule.needs.includes(a.id)) : [];
}

// "coffee machine", "fireplace or BBQ". Empty when the item needs nothing.
export function stockNeedsLabel(itemName: string): string {
  return stockNeeds(itemName)
    .map((a) => (a.label === a.label.toUpperCase() ? a.label : a.label.toLowerCase()))
    .join(" or ");
}

export function stockCanBeAdded(itemName: string, property: PropertyAmenities): boolean {
  const needs = stockNeeds(itemName);
  return needs.length === 0 || needs.some((a) => hasAmenity(property, a));
}

export function stockSuits(itemName: string, property: PropertyAmenities): boolean {
  return !amenitiesKnown(property) || stockCanBeAdded(itemName, property);
}
