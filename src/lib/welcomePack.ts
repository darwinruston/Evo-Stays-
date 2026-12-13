// A property's welcome pack: the things set out for each guest (see
// PropertyWelcomeItem in schema.prisma). Separate from stock, which is what is
// kept at the property.

export const WELCOME_NAME_MAX = 80;
export const WELCOME_QUANTITY_MAX = 99;
export const WELCOME_ITEMS_MAX = 30;

// The form field an item's tick comes in under.
export function welcomeField(itemId: string): string {
  return `welcome-${itemId}`;
}

export function welcomeLabel(item: { name: string; quantity: number }): string {
  return item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name;
}
