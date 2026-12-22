"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/authz";
import { isCleanFrequency } from "@/lib/cleanRepeat";
import { startCleanSeries, stopCleanSeries } from "@/lib/cleanSeries";
import { parseDateOnly } from "@/lib/dateOnly";
import { createCleanRecord, CLEAN_STATUS_LABELS } from "@/lib/cleans";
import { propertyDisplayName } from "@/lib/address";
import { formatScheduledFor, isDateOnly, sameCalendarDay } from "@/lib/schedule";
import { plannedArrivalFor, RESET_ARRIVAL } from "@/lib/arrival";
import { logAudit } from "@/lib/audit";
import type { ActionResult } from "@/lib/actionResult";
import { linenNoticesFor } from "@/lib/linenNotify";
import { notify, newCleanNotices, cleanEditNotices, cleanCancelledNotice } from "@/lib/notify";
import { turnoverFor, isAtRisk, atRiskNotices, formatArrival } from "@/lib/turnover";
import { parseTeamSize, TEAM_SIZE_MAX } from "@/lib/teamSize";
import { formatMinutes } from "@/lib/billedHours";
import { requestKeynestCodeNow } from "@/lib/keynestSync";
import { keepStayOnClean, removeStayOnClean, restoreStayOnClean } from "@/lib/stayOn";
import { isOverdue } from "@/lib/overdue";

function str(formData: FormData, key: string): string | null {
  const raw = formData.get(key);
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

// <input type="datetime-local"> submits "YYYY-MM-DDTHH:mm" with no zone, so
// `new Date(...)` reads it in the server's local time -- which is what we
// want, since the whole app schedules in local time.
function dateTime(formData: FormData, key: string): Date | null {
  const raw = str(formData, key);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function int(formData: FormData, key: string): number | null {
  const raw = str(formData, key);
  if (raw === null) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export async function createClean(formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const propertyId = str(formData, "propertyId");
  if (!propertyId) return { error: "Choose a property." };

  const scheduledFor = dateTime(formData, "scheduledFor");
  // Blank assignee means "pick someone sensible" -- omitting assignedToId
  // from the input is what tells createCleanRecord to auto-assign.
  const assignedToId = str(formData, "assignedToId");

  const frequency = str(formData, "repeat");
  if (frequency) {
    if (!isCleanFrequency(frequency)) return { error: "Choose how often it repeats." };
    if (!scheduledFor) return { error: "A repeating clean needs a date and time to start from." };
    const until = str(formData, "repeatUntil");
    const series = await startCleanSeries(db, {
      propertyId,
      createdById: session.user.id,
      assignedToId,
      frequency,
      startAt: scheduledFor,
      endsOn: until ? parseDateOnly(until) : null,
      guestCount: int(formData, "guestCount"),
      instructions: str(formData, "instructions"),
    });
    revalidatePath("/admin/cleans");
    revalidatePath("/cleaner");
    // Nothing to show when every date is further off than the look-ahead, or
    // already past.
    redirect(series.firstCleanId ? `/admin/cleans/${series.firstCleanId}` : "/admin/cleans");
  }

  const clean = await createCleanRecord(db, {
    propertyId,
    createdById: session.user.id,
    scheduledFor,
    guestCount: int(formData, "guestCount"),
    instructions: str(formData, "instructions"),
    ...(assignedToId ? { assignedToId } : {}),
  });

  // No staffIds: a clean staff just made by hand and left Unassigned isn't
  // news to staff -- only the assignee (if any) is told.
  await notify(db, newCleanNotices(clean));

  revalidatePath("/admin/cleans");
  revalidatePath("/cleaner");
  redirect(`/admin/cleans/${clean.id}`);
}

// Stops a repeating clean from this one onwards (see stopCleanSeries).
export async function stopRepeating(cleanId: string) {
  const { session, db } = await requireStaff();
  const removed = await stopCleanSeries(db, cleanId);
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Clean",
    entityId: cleanId,
    summary: `Stopped repeating, ${removed} later ${removed === 1 ? "clean" : "cleans"} removed`,
  });
  revalidatePath("/admin");
  revalidatePath("/admin/cleans");
  revalidatePath(`/admin/cleans/${cleanId}`);
  revalidatePath("/cleaner");
}

export async function updateClean(id: string, formData: FormData) {
  const { session, db } = await requireStaff();

  const scheduledFor = dateTime(formData, "scheduledFor");
  const status = str(formData, "status");

  const before = await db.clean.findUniqueOrThrow({
    where: { id },
    include: {
      assignedTo: { select: { name: true } },
      property: { select: { nickname: true, name: true, address: true } },
    },
  });

  // Staff can cancel a clean from PENDING or IN_PROGRESS (e.g. a cleaner got
  // called away mid-visit and it's stuck), or reopen a CANCELLED one back to
  // PENDING. They can never set IN_PROGRESS or move a COMPLETED/IN_PROGRESS
  // clean back to PENDING themselves -- IN_PROGRESS already has a CleanLog
  // from check-in, and resetting to PENDING would orphan it (the cleaner's
  // next check-in would collide with it, since a clean has at most one log).
  // Moving the time within the same day keeps the same next-guests
  // deadline, so an at-risk alert already sent still stands; a new day is a
  // new deadline worth alerting afresh.
  const newDay = !sameCalendarDay(before.scheduledFor, scheduledFor);

  const allowedStatusChange =
    (status === "CANCELLED" && before.status !== "COMPLETED") ||
    (status === "PENDING" && (before.status === "PENDING" || before.status === "CANCELLED"));

  const assignedToId = str(formData, "assignedToId");
  // Cancelling a clean that is being asked about answers the question, and so
  // does moving it. Reopening a removed one keeps it.
  const stayOn =
    before.stayOn === "ASK" && allowedStatusChange && status === "CANCELLED"
      ? ("REMOVED" as const)
      : (before.stayOn === "ASK" && newDay) ||
          (before.stayOn === "REMOVED" && allowedStatusChange && status === "PENDING")
        ? ("KEPT" as const)
        : undefined;
  const after = await db.clean.update({
    where: { id },
    data: {
      assignedToId,
      scheduledFor,
      guestCount: int(formData, "guestCount"),
      instructions: str(formData, "instructions"),
      ...(allowedStatusChange ? { status } : {}),
      ...(stayOn ? { stayOn } : {}),
      ...(newDay ? { atRiskNotifiedAt: null } : {}),
      ...(scheduledFor?.getTime() !== before.scheduledFor?.getTime() || assignedToId !== before.assignedToId
        ? RESET_ARRIVAL
        : {}),
    },
    include: {
      assignedTo: { select: { name: true } },
      property: { select: { nickname: true, name: true, address: true } },
    },
  });

  await notify(db, cleanEditNotices(before, after));
  // The linen company's times depend on when the cleaner is there.
  await notify(db, await linenNoticesFor(db, before, after));

  // Staff were already alerted this clean is at risk (and it's still the
  // same day, so that alert stands) -- but a cleaner just handed it wasn't
  // the one told. Give them the deadline alongside their "assigned" notice.
  if (
    before.atRiskNotifiedAt &&
    after.atRiskNotifiedAt &&
    after.assignedToId &&
    after.assignedToId !== before.assignedToId
  ) {
    const now = new Date();
    const turnover = await turnoverFor(db, after);
    if (turnover && isAtRisk(after.status, turnover, now)) {
      await notify(db, atRiskNotices(after, turnover, now, { staffIds: [], cleaner: true }));
    }
  }

  // Three separate rows rather than one combined summary -- an edit can
  // change more than one of these at once, and each is independently
  // meaningful in the activity list.
  if (before.assignedToId !== after.assignedToId) {
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Clean",
      entityId: id,
      summary: `Reassigned from ${before.assignedTo?.name ?? "Unassigned"} to ${after.assignedTo?.name ?? "Unassigned"}`,
    });
  }
  if (before.scheduledFor?.getTime() !== after.scheduledFor?.getTime()) {
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Clean",
      entityId: id,
      summary: `Rescheduled from ${before.scheduledFor ? formatScheduledFor(before.scheduledFor) : "unscheduled"} to ${after.scheduledFor ? formatScheduledFor(after.scheduledFor) : "unscheduled"}`,
    });
  }
  if (before.status !== after.status) {
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Clean",
      entityId: id,
      summary: `Status changed from ${CLEAN_STATUS_LABELS[before.status]} to ${CLEAN_STATUS_LABELS[after.status]}`,
    });
  }

  revalidatePath("/admin/cleans");
  revalidatePath(`/admin/cleans/${id}`);
  revalidatePath("/cleaner");
  redirect(`/admin/cleans/${id}`);
}

// Move a clean that hasn't started to another day, changing nothing else --
// the quick fix for two cleans landing on the same day for one cleaner.
// The time of day is kept where the clean has one; a date-only clean (as
// booking syncs create) stays date-only. The booking syncs only re-apply a
// booking's date when that booking itself changes, so this sticks until then.
export async function rescheduleClean(id: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const day = str(formData, "date");
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "Choose a date" };

  const before = await db.clean.findUniqueOrThrow({
    where: { id },
    include: {
      assignedTo: { select: { name: true } },
      property: { select: { nickname: true, name: true, address: true } },
    },
  });
  if (before.status !== "PENDING") return { error: "Only a clean that hasn't started can be moved" };

  const [y, m, d] = day.split("-").map(Number);
  const scheduledFor =
    before.scheduledFor && !isDateOnly(before.scheduledFor)
      ? new Date(y, m - 1, d, before.scheduledFor.getHours(), before.scheduledFor.getMinutes())
      : new Date(Date.UTC(y, m - 1, d));
  if (sameCalendarDay(before.scheduledFor, scheduledFor)) return;

  // A new day is a new deadline, so any at-risk alert already sent for the
  // old one is cleared (see checkAtRiskTurnovers).
  const after = await db.clean.update({
    where: { id },
    data: {
      scheduledFor,
      atRiskNotifiedAt: null,
      ...RESET_ARRIVAL,
      // Moving a clean the office was being asked about keeps it.
      ...(before.stayOn === "ASK" ? { stayOn: "KEPT" as const } : {}),
    },
    include: {
      assignedTo: { select: { name: true } },
      property: { select: { nickname: true, name: true, address: true } },
    },
  });

  await notify(db, cleanEditNotices(before, after));
  // The linen company's times depend on when the cleaner is there.
  await notify(db, await linenNoticesFor(db, before, after));
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Clean",
    entityId: id,
    summary: `Rescheduled from ${before.scheduledFor ? formatScheduledFor(before.scheduledFor) : "unscheduled"} to ${formatScheduledFor(scheduledFor)}`,
  });

  revalidatePath("/admin");
  revalidatePath("/admin/cleans");
  revalidatePath(`/admin/cleans/${id}`);
  revalidatePath("/cleaner");
}

// The office's answer where a guest looks to be staying on (see
// src/lib/stayOn.ts).
export async function answerStayOn(id: string, answer: "keep" | "remove" | "restore"): Promise<ActionResult> {
  const { session, db } = await requireStaff();
  const act = answer === "keep" ? keepStayOnClean : answer === "remove" ? removeStayOnClean : restoreStayOnClean;
  const done = await act(db, id, session.user.id);
  revalidatePath("/admin");
  revalidatePath("/admin/cleans");
  revalidatePath("/admin/cleans/calendar");
  revalidatePath(`/admin/cleans/${id}`);
  revalidatePath("/cleaner");
  if (!done) return { error: "This one has already been dealt with. Refresh the page to see." };
}

export async function deleteClean(id: string) {
  const { session, db } = await requireStaff();

  // Fetched before deleting so the audit summary can stand on its own --
  // entityId survives the delete, but a join to look this back up wouldn't.
  const clean = await db.clean.findUniqueOrThrow({
    where: { id },
    include: {
      property: { select: { nickname: true, name: true, address: true } },
      assignedTo: { select: { name: true } },
    },
  });

  await db.clean.delete({ where: { id } });
  await notify(db, await linenNoticesFor(db, clean, null));

  // Only worth telling the cleaner if they still had it to do -- deleting a
  // completed or already-cancelled clean changes nothing for them.
  if (clean.assignedToId && (clean.status === "PENDING" || clean.status === "IN_PROGRESS")) {
    await notify(db, cleanCancelledNotice(clean.assignedToId, clean, { deleted: true }));
  }

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Clean",
    entityId: id,
    summary: `Deleted: ${propertyDisplayName(clean.property)}, ${clean.scheduledFor ? formatScheduledFor(clean.scheduledFor) : "unscheduled"}, was assigned to ${clean.assignedTo?.name ?? "Unassigned"}`,
  });

  revalidatePath("/admin/cleans");
  revalidatePath("/cleaner");
  redirect("/admin/cleans");
}

// Staff correcting how many people cleaned (the cleaner forgot to change it, or
// a helper came along): the invoice bills people x time, so it matters. Allowed
// until the visit is on an invoice; after that, adjust the hours on the
// invoice itself.
export async function setCleanTeamSize(cleanId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const teamSize = parseTeamSize(formData.get("teamSize"));
  if (teamSize === null) return { error: `The team can be 1 to ${TEAM_SIZE_MAX} people.` };

  const clean = await db.clean.findUnique({
    where: { id: cleanId },
    select: { log: { select: { id: true, teamSize: true, billedMinutes: true, invoiceLine: { select: { id: true } } } } },
  });
  if (!clean?.log) return { error: "This clean has no visit record yet." };
  if (clean.log.invoiceLine) {
    return { error: "This visit is already on an invoice. Adjust the hours on the invoice instead." };
  }
  if (clean.log.teamSize === teamSize) return;

  // Hours the cleaner lowered were worked out for the old team, so they go back
  // to the standard for the new one.
  await db.cleanLog.update({ where: { id: clean.log.id }, data: { teamSize, billedMinutes: null } });
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Clean",
    entityId: cleanId,
    summary:
      `Team size changed from ${clean.log.teamSize} to ${teamSize}` +
      (clean.log.billedMinutes !== null ? `, hours back to the standard (were ${formatMinutes(clean.log.billedMinutes)})` : ""),
  });

  revalidatePath(`/admin/cleans/${cleanId}`);
  revalidatePath(`/cleaner/cleans/${cleanId}`);
}

// Putting the hours back to the standard people x time on site, after the
// cleaner lowered them. Until the visit is on an invoice.
export async function clearBilledHours(cleanId: string): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const clean = await db.clean.findUnique({
    where: { id: cleanId },
    select: { log: { select: { id: true, billedMinutes: true, invoiceLine: { select: { id: true } } } } },
  });
  if (!clean?.log || clean.log.billedMinutes === null) return;
  if (clean.log.invoiceLine) {
    return { error: "This visit is already on an invoice. Adjust the hours on the invoice instead." };
  }

  await db.cleanLog.update({ where: { id: clean.log.id }, data: { billedMinutes: null } });
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Clean",
    entityId: cleanId,
    summary: `Hours put back to the standard (the cleaner had changed them to ${formatMinutes(clean.log.billedMinutes)})`,
  });

  revalidatePath(`/admin/cleans/${cleanId}`);
  revalidatePath(`/cleaner/cleans/${cleanId}`);
}

// Tidying away cleans whose day has gone: either they were done and nobody
// recorded it, or they never happened. No one is notified about something in
// the past. Only overdue cleans can be cleared, whatever ids are sent.
export async function clearOverdueCleans(formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();
  const outcome = str(formData, "outcome");
  if (outcome !== "done" && outcome !== "cancelled") return { error: "Say whether they were done." };
  const ids = formData.getAll("cleanId").map(String);
  if (ids.length === 0) return { error: "Tick at least one clean." };

  const found = await db.clean.findMany({
    where: { id: { in: ids }, status: { in: ["PENDING", "IN_PROGRESS"] } },
    select: { id: true, status: true, scheduledFor: true, stayOn: true },
  });
  const overdue = found.filter(isOverdue);
  const status = outcome === "done" ? "COMPLETED" : "CANCELLED";

  for (const clean of overdue) {
    await db.clean.update({
      where: { id: clean.id },
      data: {
        status,
        // This answers the "same guest staying on?" question too.
        ...(clean.stayOn === "ASK" ? { stayOn: outcome === "done" ? ("KEPT" as const) : ("REMOVED" as const) } : {}),
      },
    });
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Clean",
      entityId: clean.id,
      summary: `Status changed from ${CLEAN_STATUS_LABELS[clean.status]} to ${CLEAN_STATUS_LABELS[status]}, clearing an overdue clean`,
    });
  }

  revalidatePath("/admin", "layout");
  revalidatePath("/cleaner", "layout");
  redirect(`/admin/cleans/overdue?cleared=${overdue.length}&as=${outcome}`);
}

// The office sets when this clean's next guests arrive, for example when they
// have asked to check in early, or puts it back to the usual time. The cleaner
// is told, and a same-day turnover is watched against the new time.
export async function setGuestArrival(cleanId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const clean = await db.clean.findFirst({
    where: { id: cleanId },
    include: { property: { select: { nickname: true, name: true, address: true } } },
  });
  if (!clean) return { error: "That clean no longer exists." };
  if (!clean.scheduledFor || (clean.status !== "PENDING" && clean.status !== "IN_PROGRESS")) {
    return { error: "The check-in time can only be changed on a clean that is still to be done." };
  }

  let guestArrivalAt: Date | null = null;
  if (formData.get("reset") !== "1") {
    const time = str(formData, "time") ?? "";
    // On the day the guests are booked, or the day of the clean if no booking
    // is on file.
    const booked = await turnoverFor(db, clean);
    guestArrivalAt = plannedArrivalFor(booked?.nextArrival ?? clean.scheduledFor, time);
    if (!guestArrivalAt) return { error: "Enter the time the guests arrive." };
  }
  if ((clean.guestArrivalAt?.getTime() ?? null) === (guestArrivalAt?.getTime() ?? null)) return;

  await db.clean.update({ where: { id: cleanId }, data: { guestArrivalAt, atRiskNotifiedAt: null } });

  const after = await turnoverFor(db, clean);
  const where = propertyDisplayName(clean.property);
  const when = after ? formatArrival(after) : null;
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Clean",
    entityId: cleanId,
    summary: guestArrivalAt ? `Guest check-in set to ${when}` : "Guest check-in put back to the usual time",
  });
  if (clean.assignedToId) {
    await notify(db, [
      {
        userId: clean.assignedToId,
        kind: "GUEST_ARRIVAL_CHANGED",
        title: guestArrivalAt
          ? `${after?.early ? "Guests arriving early" : "Check-in time changed"}: ${where}`
          : `Check-in back to the usual time: ${where}`,
        body: when ? `Next guests arrive ${when}.` : "There is no check-in time for the next guests now.",
        href: `/cleaner/cleans/${cleanId}`,
      },
    ]);
  }

  revalidatePath("/admin", "layout");
  revalidatePath("/cleaner", "layout");
}

// Books this clean's KeyNest collection code now, rather than waiting for its
// time (see src/lib/keynestSync.ts).
export async function requestKeynestCode(cleanId: string): Promise<ActionResult> {
  const { session, db } = await requireStaff();
  const result = await requestKeynestCodeNow(db, session.user.organizationId, cleanId);
  revalidatePath(`/admin/cleans/${cleanId}`);
  revalidatePath("/cleaner", "layout");
  return result;
}
