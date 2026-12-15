import { prisma } from "@/lib/prisma";

// The short list every cleaner is asked about just before they leave, the same
// for every property (see Organization.leaveChecklist, spelling-ok). Each item is answered
// yes or no, and the answers are kept with the visit like a property's own
// questions (see CleanAnswer).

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

// The form field one item's answer comes in under.
export function leaveField(index: number): string {
  return `leave-${index}`;
}
