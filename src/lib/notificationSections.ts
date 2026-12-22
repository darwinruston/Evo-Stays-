// The sections of the office's Notifications page, so news about the cleaning
// schedule, the team's tasks and reported problems never share one list.

import type { NotificationKind } from "@prisma/client";

export const NOTIFICATION_SECTIONS = [
  { key: "cleans", label: "Cleaning schedule", empty: "Nothing about the cleaning schedule yet." },
  { key: "tasks", label: "Tasks", empty: "Nothing about tasks yet." },
  { key: "issues", label: "Issues", empty: "No problems reported yet." },
] as const;

export type NotificationSection = (typeof NOTIFICATION_SECTIONS)[number]["key"];

// Every kind has to be placed: a new one will not type-check until it is.
const SECTION_OF: Record<NotificationKind, NotificationSection> = {
  CLEAN_ASSIGNED: "cleans",
  CLEAN_UNASSIGNED: "cleans",
  CLEAN_RESCHEDULED: "cleans",
  CLEAN_CANCELLED: "cleans",
  CLEAN_NEEDS_CLEANER: "cleans",
  TURNOVER_AT_RISK: "cleans",
  ARRIVAL_UNCONFIRMED: "cleans",
  ARRIVAL_REMINDER: "cleans",
  GUEST_ARRIVAL_CHANGED: "cleans",
  KEYNEST_CODE_READY: "cleans",
  KEYNEST_PROBLEM: "cleans",
  CHECK_IN_REMINDER: "cleans",
  LINEN_SCHEDULE_CHANGED: "cleans",
  STAY_ON_CHECK: "cleans",
  ALERTS_REMINDER: "cleans",
  TASK_ASSIGNED: "tasks",
  TASK_COMPLETED: "tasks",
  TASK_COMMENTED: "tasks",
  TASK_MENTIONED: "tasks",
  TASK_DUE: "tasks",
  // Each of these puts a task on the team's list.
  SAFETY_CHECK_DUE: "tasks",
  ISSUE_REPORTED: "issues",
  ISSUE_RESOLVED: "issues",
  LINEN_ISSUE: "issues",
};

export function isNotificationSection(value: unknown): value is NotificationSection {
  return NOTIFICATION_SECTIONS.some((s) => s.key === value);
}

export function sectionOf(kind: NotificationKind): NotificationSection {
  return SECTION_OF[kind];
}

export function kindsIn(section: NotificationSection): NotificationKind[] {
  return (Object.keys(SECTION_OF) as NotificationKind[]).filter((kind) => SECTION_OF[kind] === section);
}
