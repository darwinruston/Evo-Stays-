// A cleaning company with its own staff: one cleaner account is switched to
// "has their own staff" (User.canDelegate) and the people it adds point back to
// it (User.teamLeadId). The office gives cleans to the company's account, which
// hands each one to someone on its staff, and their work is invoiced to it.

// Cleaners who can still be given work.
export const ACTIVE_CLEANER = { role: "CLEANER", removedAt: null } as const;

export function companyNameOf(user: { name: string; companyName?: string | null }): string {
  return user.companyName || user.name;
}

// How a cleaner reads in the office's lists: staff are shown with the company
// they work for, and a company account with its company name.
export function cleanerLabel(user: {
  name: string;
  canDelegate?: boolean;
  companyName?: string | null;
  teamLead?: { name: string; companyName: string | null } | null;
}): string {
  if (user.teamLead) return `${user.name} (${companyNameOf(user.teamLead)})`;
  if (user.canDelegate && user.companyName) return `${user.name} (${user.companyName})`;
  return user.name;
}
