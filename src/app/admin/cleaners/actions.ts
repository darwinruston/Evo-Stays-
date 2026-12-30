"use server";

import { cancelInviteLinks } from "@/lib/invites";
import { propertyDisplayName } from "@/lib/address";
import { normaliseEmail } from "@/lib/emailAddress";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import type { ScopedPrismaClient } from "@/lib/prisma";
import { requireStaff } from "@/lib/authz";
import { formatCurrency } from "@/lib/invoices";
import { logAudit } from "@/lib/audit";
import type { ActionResult } from "@/lib/actionResult";
import { dayBounds, parseIsoDate } from "@/lib/schedule";
import { notify, cleanAssignedNotice, cleanUnassignedNotice } from "@/lib/notify";
import { RESET_ARRIVAL } from "@/lib/arrival";
import { ACTIVE_CLEANER } from "@/lib/cleaningTeams";

function str(formData: FormData, key: string): string | null {
  const raw = formData.get(key);
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

// Name, email, and (optionally) password -- the details set once at
// creation but otherwise had no edit path at all. Password is the same
// "blank means leave it alone" convention as Client.pmsCredentials: a
// secret field defaults to no change rather than clearing it, and it's
// never read back into the form to prefill (a decrypted secret showing up
// in page source is bad practice regardless of how it got there).
export async function updateCleaner(id: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const name = str(formData, "name");
  const typedEmail = str(formData, "email");
  const email = typedEmail && normaliseEmail(typedEmail);
  if (!name || !email) return { error: "Name and email are both required" };

  const emailOwner = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (emailOwner && emailOwner.id !== id) return { error: "That email address already has a login" };

  const password = str(formData, "password");
  if (password !== null && password.length < 8) return { error: "Password must be at least 8 characters" };

  const before = await db.user.findUniqueOrThrow({
    where: { id, role: "CLEANER" },
    select: { name: true, email: true },
  });

  await db.user.update({
    where: { id, role: "CLEANER" },
    data: {
      name,
      email,
      // A new password also bumps sessionVersion, which signs this person
      // out everywhere they're logged in (see the jwt callback in src/auth.ts).
      ...(password
        ? { passwordHash: await bcrypt.hash(password, 10), sessionVersion: { increment: 1 }, invitePending: false }
        : {}),
    },
  });

  if (password) await cancelInviteLinks(id);

  if (before.name !== name) {
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Cleaner",
      entityId: id,
      summary: `Renamed from ${before.name} to ${name}`,
    });
  }
  if (before.email !== email) {
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Cleaner",
      entityId: id,
      summary: `Email changed from ${before.email} to ${email}`,
    });
  }

  revalidatePath(`/admin/cleaners/${id}`);
  revalidatePath("/admin/team");
}

function rate(formData: FormData, key: string): number | null {
  const raw = str(formData, key);
  if (raw === null) return null;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function int(formData: FormData, key: string): number | null {
  const raw = str(formData, key);
  if (raw === null) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// Only affects invoices generated after this is saved -- past ones keep
// whatever rate was snapshotted onto them at the time (see
// Invoice.hourlyRate / src/lib/invoices.ts).
export async function updateCleanerRate(id: string, formData: FormData) {
  const { session, db } = await requireStaff();

  const hourlyRate = rate(formData, "hourlyRate");
  await db.user.update({
    where: { id, role: "CLEANER" },
    data: { hourlyRate },
  });

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Cleaner",
    entityId: id,
    summary: hourlyRate !== null ? `Hourly rate set to ${formatCurrency(hourlyRate)}` : "Hourly rate cleared",
  });

  revalidatePath(`/admin/cleaners/${id}`);
}

// How far ahead "My cleans" shows this cleaner's upcoming work -- see the
// scheduleHorizonDays comment on User in schema.db. Not audited, unlike
// most of what's on this page: it's a display preference, not something
// worth being able to answer for later the way a pay rate or reassignment
// is.
export async function updateCleanerScheduleHorizon(id: string, formData: FormData) {
  const { db } = await requireStaff();

  await db.user.update({
    where: { id, role: "CLEANER" },
    data: { scheduleHorizonDays: int(formData, "scheduleHorizonDays") },
  });

  revalidatePath(`/admin/cleaners/${id}`);
}

// Lets this cleaner change the paid time at the end of a clean (see
// CleanLog.billedMinutes). Audited, as it affects what they are paid.
export async function updateCleanerAdjustHours(id: string, formData: FormData) {
  const { session, db } = await requireStaff();

  const canAdjustHours = formData.get("canAdjustHours") === "on";
  await db.user.update({ where: { id, role: "CLEANER" }, data: { canAdjustHours } });

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Cleaner",
    entityId: id,
    summary: canAdjustHours ? "Allowed to change their hours at check-out" : "No longer allowed to change their hours at check-out",
  });

  revalidatePath(`/admin/cleaners/${id}`);
}

// Switches a cleaner account to a cleaning company with its own staff, who it
// can add and hand its cleans to (see src/lib/cleaningTeams.ts). Switching it
// off leaves those people as ordinary cleaners. Audited, as it changes who is
// paid for their work and who can see their cleans.
export async function updateCleanerDelegation(id: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const canDelegate = formData.get("canDelegate") === "on";
  const companyName = canDelegate ? (str(formData, "companyName")?.slice(0, 100) ?? null) : null;

  const cleaner = await db.user.findUnique({ where: { id, role: "CLEANER" }, select: { teamLeadId: true } });
  if (!cleaner) return { error: "That cleaner no longer exists" };
  if (canDelegate && cleaner.teamLeadId) return { error: "They work for a cleaning company, so cannot have staff of their own" };

  await db.user.update({ where: { id, role: "CLEANER" }, data: { canDelegate, companyName } });
  if (!canDelegate) await db.user.updateMany({ where: { teamLeadId: id }, data: { teamLeadId: null } });

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Cleaner",
    entityId: id,
    summary: canDelegate
      ? `Can have their own staff${companyName ? ` (${companyName})` : ""}`
      : "No longer has their own staff",
  });

  revalidatePath(`/admin/cleaners/${id}`);
  revalidatePath("/admin/team");
  revalidatePath("/cleaner", "layout");
}

// Designates this cleaner as a regular/preferred worker for a property --
// autoAssignCleaner (src/lib/autoAssign.ts) only ever picks from a
// property's designated cleaners, never anyone else. A strong preference
// among them, not exclusivity: someone else designated on the same property
// can still be picked instead (by load/familiarity), or assigned by hand
// regardless. A property with no designation at all is left Unassigned for
// an admin to direct, rather than auto-assign guessing at random.
export async function assignCleanerProperty(cleanerId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const propertyId = str(formData, "propertyId");
  if (!propertyId) return { error: "Choose a property" };

  try {
    await db.propertyCleaner.create({
      data: { organizationId: session.user.organizationId, cleanerId, propertyId },
    });
  } catch (err) {
    // Already designated -- nothing to do. Not a rethrow-as-friendly-error
    // like the Hostify listing link elsewhere, since there's no meaningful
    // conflict to explain here (unlike one listing linking to two
    // properties), just a redundant click.
    if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") throw err;
  }

  // Designating only ever affects cleans created from now on, so the ticked
  // box hands over what's already on the books too. Nothing to move is
  // fine here -- the designation itself is what was asked for.
  if (formData.get("moveCleans") === "on") {
    await moveCleansToCleaner(db, session.user.id, propertyId, cleanerId);
  }

  revalidatePath(`/admin/cleaners/${cleanerId}`);
}

// The flat fee agreed for this cleaner at this property -- blank clears it
// and they go back to being paid by the hour there. Only affects invoices
// generated afterwards; each invoice line keeps the fee it was billed at.
export async function updateCleanerPropertyFee(
  cleanerId: string,
  propertyId: string,
  formData: FormData,
): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const flatFee = rate(formData, "flatFee");
  const raw = str(formData, "flatFee");
  if (raw !== null && flatFee === null) return { error: "Enter an amount of 0 or more, like 80 or 80.00" };

  const designation = await db.propertyCleaner.findUnique({
    where: { propertyId_cleanerId: { propertyId, cleanerId } },
    select: { property: { select: { nickname: true, name: true, address: true } } },
  });
  if (!designation) return { error: "That property isn't designated to this cleaner any more" };

  await db.propertyCleaner.update({
    where: { propertyId_cleanerId: { propertyId, cleanerId } },
    data: { flatFee },
  });

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Cleaner",
    entityId: cleanerId,
    summary:
      flatFee !== null
        ? `Flat fee for ${propertyDisplayName(designation.property)} set to ${formatCurrency(flatFee)} per clean`
        : `Flat fee for ${propertyDisplayName(designation.property)} cleared, paid by the hour`,
  });

  revalidatePath(`/admin/cleaners/${cleanerId}`);
}

export async function removeCleanerProperty(cleanerId: string, propertyId: string) {
  const { db } = await requireStaff();

  await db.propertyCleaner.deleteMany({ where: { cleanerId, propertyId } });

  revalidatePath(`/admin/cleaners/${cleanerId}`);
}

// Moves every not-yet-started clean this cleaner has to someone else in one
// go -- for when they're off sick, on leave, or leaving, rather than
// reassigning each clean by hand one at a time. Only PENDING cleans move:
// anything already in progress or completed reflects real work already
// underway or done, same guard icalSync/hostifySync already use before ever
// touching a clean's date or assignee.
export async function reassignUpcomingCleans(cleanerId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const targetCleanerId = str(formData, "targetCleanerId");
  if (!targetCleanerId) return { error: "Choose who to reassign to" };
  if (targetCleanerId === cleanerId) return { error: "Choose a different cleaner to reassign to" };

  const fromRaw = str(formData, "fromDate");
  const toRaw = str(formData, "toDate");
  const fromDate = fromRaw ? parseIsoDate(fromRaw) : null;
  const toDate = toRaw ? parseIsoDate(toRaw) : null;

  const [source, target] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: cleanerId }, select: { name: true } }),
    db.user.findUniqueOrThrow({ where: { id: targetCleanerId, ...ACTIVE_CLEANER }, select: { name: true } }),
  ]);

  const affected = await db.clean.findMany({
    where: {
      assignedToId: cleanerId,
      status: "PENDING",
      ...(fromDate || toDate
        ? {
            scheduledFor: {
              ...(fromDate ? { gte: fromDate } : {}),
              // Inclusive of the whole "to" day -- its exclusive upper
              // bound is the start of the following day.
              ...(toDate ? { lt: dayBounds(toDate).end } : {}),
            },
          }
        : {}),
    },
    select: { id: true, scheduledFor: true, property: { select: { nickname: true, name: true, address: true } } },
  });
  if (affected.length === 0) {
    return { error: "No upcoming cleans to reassign in that range" };
  }

  const ids = affected.map((c) => c.id);
  await db.clean.updateMany({ where: { id: { in: ids } }, data: { assignedToId: targetCleanerId, ...RESET_ARRIVAL } });

  // One notify call for the whole batch, so each cleaner gets a single
  // email listing every clean that moved rather than one per clean.
  await notify(
    db,
    affected.flatMap((clean) => [
      ...cleanUnassignedNotice(cleanerId, clean),
      ...cleanAssignedNotice(targetCleanerId, clean, "reassigned"),
    ]),
  );

  for (const cleanId of ids) {
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Clean",
      entityId: cleanId,
      summary: `Reassigned from ${source.name} to ${target.name} (bulk reassignment)`,
    });
  }

  revalidatePath(`/admin/cleaners/${cleanerId}`);
  revalidatePath(`/admin/cleaners/${targetCleanerId}`);
  revalidatePath("/admin/cleans");
  revalidatePath("/cleaner");
}

// Moves a property's existing upcoming cleans to a cleaner designated on it
// -- designating someone only ever affects new cleans going forward, so
// whatever is already on the books stays wherever it was unless this runs.
// Shared by "Move cleans here" (a date range, or all of them) and by
// designating with the "also move its upcoming cleans" box ticked. Only
// PENDING cleans move, and only ones not already theirs -- `OR [null, not:
// id]` because a plain `not` would silently skip Unassigned cleans under
// SQL's NULL semantics (SQL's `<>` is NULL-unsafe). Returns how many moved.
async function moveCleansToCleaner(
  db: ScopedPrismaClient,
  actorId: string,
  propertyId: string,
  cleanerId: string,
  range: { fromDate: Date | null; toDate: Date | null } = { fromDate: null, toDate: null },
): Promise<number> {
  const [property, cleaner] = await Promise.all([
    db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { nickname: true, name: true, address: true } }),
    db.user.findUniqueOrThrow({ where: { id: cleanerId, role: "CLEANER" }, select: { name: true } }),
  ]);
  const { fromDate, toDate } = range;

  const affected = await db.clean.findMany({
    where: {
      propertyId,
      status: "PENDING",
      OR: [{ assignedToId: null }, { assignedToId: { not: cleanerId } }],
      ...(fromDate || toDate
        ? {
            scheduledFor: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lt: dayBounds(toDate).end } : {}),
            },
          }
        : {}),
    },
    include: {
      assignedTo: { select: { name: true } },
      property: { select: { nickname: true, name: true, address: true } },
    },
  });
  if (affected.length === 0) return 0;

  const ids = affected.map((c) => c.id);
  await db.clean.updateMany({ where: { id: { in: ids } }, data: { assignedToId: cleanerId, ...RESET_ARRIVAL } });

  await notify(
    db,
    affected.flatMap((clean) => [
      ...(clean.assignedToId ? cleanUnassignedNotice(clean.assignedToId, clean) : []),
      ...cleanAssignedNotice(cleanerId, clean, "reassigned"),
    ]),
  );

  for (const clean of affected) {
    await logAudit(db, {
      actorId,
      entityType: "Clean",
      entityId: clean.id,
      summary: `Reassigned from ${clean.assignedTo?.name ?? "Unassigned"} to ${cleaner.name} (${propertyDisplayName(property)} designation)`,
    });
  }

  revalidatePath(`/admin/cleaners/${cleanerId}`);
  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/cleans");
  revalidatePath("/cleaner");
  return affected.length;
}

export async function reassignPropertyCleansToCleaner(
  propertyId: string,
  cleanerId: string,
  formData: FormData,
): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const fromRaw = str(formData, "fromDate");
  const toRaw = str(formData, "toDate");
  const moved = await moveCleansToCleaner(db, session.user.id, propertyId, cleanerId, {
    fromDate: fromRaw ? parseIsoDate(fromRaw) : null,
    toDate: toRaw ? parseIsoDate(toRaw) : null,
  });
  if (moved === 0) return { error: "No upcoming cleans to move in that range" };
}

export async function deleteCleaner(id: string): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  // Cleans keep pointing at a deleted cleaner would break the assignee
  // relation, so unassign them first -- the work still needs doing, it just
  // needs somebody else. Completed cleans keep their log (CleanLog.recordedBy
  // is a separate, restrictive relation), so history isn't rewritten.
  const cleaner = await db.user.findUniqueOrThrow({ where: { id }, select: { name: true } });
  const hasHistory = await db.cleanLog.findFirst({
    where: { recordedById: id },
    select: { id: true },
  });
  if (hasHistory) {
    return {
      error: "This cleaner has completed cleans on record, so their account can't be deleted without erasing that history.",
    };
  }

  await db.clean.updateMany({ where: { assignedToId: id }, data: { assignedToId: null, ...RESET_ARRIVAL } });
  await db.user.delete({ where: { id } });

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Cleaner",
    entityId: id,
    summary: `Removed: ${cleaner.name}`,
  });

  revalidatePath("/admin/team");
  revalidatePath("/admin/cleans");
  redirect("/admin/team");
}
