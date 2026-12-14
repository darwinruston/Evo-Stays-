// An overdue clean: its day has gone and it was never finished. The same test
// as the Overdue group on the cleans list (see cleanTimeGroup).

import type { CleanStatus } from "@prisma/client";
import { isCleanFinished } from "@/lib/cleans";
import { cleanTimeGroup } from "@/lib/schedule";

export function isOverdue(clean: { status: CleanStatus; scheduledFor: Date | null }): boolean {
  return cleanTimeGroup(clean.scheduledFor, isCleanFinished(clean.status)) === "Overdue";
}
