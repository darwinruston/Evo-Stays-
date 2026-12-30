"use server";

import { normaliseEmail } from "@/lib/emailAddress";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import type { ScopedPrismaClient } from "@/lib/prisma";
import { requireAdmin, requireStaff } from "@/lib/authz";
import { redirect } from "next/navigation";
import { notify } from "@/lib/notify";
import { pushConfigured } from "@/lib/push";
import { logAudit } from "@/lib/audit";
import { cancelInviteLinks, createInviteLink, unusablePasswordHash, type InviteResult } from "@/lib/invites";
import { SYSTEM_USER_ID_PREFIX, isSystemSyncUserId } from "@/lib/systemUser";
import type { ActionResult } from "@/lib/actionResult";
import { ACTIVE_CLEANER } from "@/lib/cleaningTeams";

const STAFF_ROLES: Role[] = ["ADMIN", "OFFICE"];
const ROLE_LABELS: Record<string, string> = { ADMIN: "Admin", OFFICE: "Office", CLEANER: "Cleaner" };

function str(formData: FormData, key: string): string | null {
  const raw = formData.get(key);
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

// Null when the form didn't pick one of the two staff roles.
function staffRole(formData: FormData): Role | null {
  const role = str(formData, "role");
  return role === "ADMIN" || role === "OFFICE" ? role : null;
}

// What the Team page's add form can create. A linen company login is left
// out on purpose: it belongs to one laundry company, so it is added from that
// company's own page (see createLinenLogin).
function newMemberRole(formData: FormData): Role | null {
  const role = str(formData, "role");
  return role === "ADMIN" || role === "OFFICE" || role === "CLEANER" ? role : null;
}

// Admins other than this one and the "Automated sync" system account, which
// is an ADMIN for permission purposes but can't log in and doesn't count as
// someone who could rescue a locked-out system.
async function otherAdminCount(db: ScopedPrismaClient, excludingId: string): Promise<number> {
  return db.user.count({
    where: { role: "ADMIN", id: { not: excludingId }, NOT: { id: { startsWith: SYSTEM_USER_ID_PREFIX } } },
  });
}

// Adds someone to the team with the role they will work in. A cleaner's pay
// rate and properties are set afterwards on their own page.
export async function createTeamMember(formData: FormData): Promise<InviteResult> {
  // Office staff can add cleaners, as they always could; the other roles carry
  // more access, so only an Admin can hand them out.
  const { session, db } = await requireStaff();

  const name = str(formData, "name");
  const typedEmail = str(formData, "email");
  const email = typedEmail && normaliseEmail(typedEmail);
  const password = str(formData, "password");
  const role = newMemberRole(formData);
  if (!role) return { error: "Choose what they will do" };
  if (role !== "CLEANER" && session.user.role !== "ADMIN") {
    return { error: "Only an Admin can add Office or Admin logins" };
  }
  // Either they get a link to choose their own password, or whoever is adding
  // them types one in.
  const invite = str(formData, "method") !== "password";
  if (!name || !email) return { error: "Name and email are both required" };
  if (!invite && (!password || password.length < 8)) return { error: "Password must be at least 8 characters" };

  const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) return { error: "That email address already has a login" };

  const created = await db.user.create({
    data: {
      organizationId: session.user.organizationId,
      name,
      email,
      passwordHash: invite || !password ? await unusablePasswordHash() : await bcrypt.hash(password, 10),
      invitePending: invite,
      role,
    },
    select: { id: true },
  });

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Staff",
    entityId: created.id,
    summary: `${invite ? "Invited" : "Added"} ${ROLE_LABELS[role]} login: ${name} (${email})`,
  });

  revalidatePath("/admin/team");
  if (invite) return { inviteLink: await createInviteLink(created.id), name };
}

// A fresh link for someone who has not set themselves up yet: the old one
// expired, or was lost. The previous link stops working. Only ever for a
// pending invite, so this can never be used to take over a login in use.
export async function newInviteLink(id: string): Promise<InviteResult> {
  const { session, db } = await requireStaff();

  const person = await db.user.findFirst({
    where: { id, invitePending: true },
    select: { name: true, role: true },
  });
  if (!person) return { error: "They have already set up their login" };
  if (person.role !== "CLEANER" && session.user.role !== "ADMIN") {
    return { error: "Only an Admin can invite Office or Admin logins" };
  }
  return { inviteLink: await createInviteLink(id), name: person.name };
}

// Name, email, role, and (optionally) a new password. Blank password means
// leave it alone -- same convention as updateCleaner. This is also how the
// demo logins a fresh install starts with get turned into real ones,
// without having to delete them.
export async function updateStaff(id: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireAdmin();
  if (isSystemSyncUserId(id)) return { error: "That account can't be edited" };

  const name = str(formData, "name");
  const typedEmail = str(formData, "email");
  const email = typedEmail && normaliseEmail(typedEmail);
  const role = staffRole(formData);
  if (!role) return { error: "Choose Admin or Office" };
  if (!name || !email) return { error: "Name and email are both required" };

  const password = str(formData, "password");
  if (password !== null && password.length < 8) return { error: "Password must be at least 8 characters" };

  const emailOwner = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (emailOwner && emailOwner.id !== id) return { error: "That email address already has a login" };

  const before = await db.user.findFirst({
    where: { id, role: { in: STAFF_ROLES } },
    select: { name: true, email: true, role: true },
  });
  if (!before) return { error: "That staff login no longer exists" };

  if (before.role !== role) {
    if (id === session.user.id) return { error: "You can't change your own role" };
    if (before.role === "ADMIN" && (await otherAdminCount(db, id)) === 0) {
      return { error: "There must always be at least one Admin" };
    }
  }

  await db.user.update({
    where: { id },
    data: {
      name,
      email,
      role,
      // A new password also bumps sessionVersion, which signs this person
      // out everywhere they're logged in (see the jwt callback in src/auth.ts).
      ...(password
        ? { passwordHash: await bcrypt.hash(password, 10), sessionVersion: { increment: 1 }, invitePending: false }
        : {}),
    },
  });

  if (password) await cancelInviteLinks(id);

  const changes: string[] = [];
  if (before.name !== name) changes.push(`renamed from ${before.name} to ${name}`);
  if (before.email !== email) changes.push(`email changed from ${before.email} to ${email}`);
  if (before.role !== role) changes.push(`role changed from ${ROLE_LABELS[before.role]} to ${ROLE_LABELS[role]}`);
  if (password) changes.push("password changed");
  if (changes.length > 0) {
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Staff",
      entityId: id,
      summary: `${name}: ${changes.join("; ")}`,
    });
  }

  revalidatePath("/admin/team");
}

export async function deleteStaff(id: string): Promise<ActionResult> {
  const { session, db } = await requireAdmin();
  if (isSystemSyncUserId(id)) return { error: "That account can't be removed" };
  if (id === session.user.id) return { error: "You can't remove your own login" };

  const target = await db.user.findFirst({
    where: { id, role: { in: STAFF_ROLES } },
    select: { name: true, email: true, role: true },
  });
  if (!target) return { error: "That staff login no longer exists" };

  if (target.role === "ADMIN" && (await otherAdminCount(db, id)) === 0) {
    return { error: "There must always be at least one Admin" };
  }

  // Every clean records who created it, and history isn't rewritten -- so a
  // login that has scheduled work can't be deleted. Say so, and point at the
  // way round it (repurpose the login) rather than leaving a raw database error.
  const createdCleans = await db.clean.count({ where: { createdById: id } });
  if (createdCleans > 0) {
    return {
      error: `${target.name} has scheduled ${createdCleans} ${createdCleans === 1 ? "clean" : "cleans"}, so their login can't be removed without erasing that history. Edit it instead: change the name, email and password.`,
    };
  }

  try {
    await db.user.delete({ where: { id } });
  } catch {
    return {
      error: `${target.name}'s login is linked to records that need it, so it can't be removed. Edit it instead: change the name, email and password.`,
    };
  }

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Staff",
    entityId: id,
    summary: `Removed ${ROLE_LABELS[target.role]} login: ${target.name} (${target.email})`,
  });

  revalidatePath("/admin/team");
}

// Sends every cleaner an "are your notifications on?" notice. It arrives on the
// phone of anyone who has them on, which shows them it works. Everyone else
// gets it under the bell (and by email), and the pop-up asks them again.
export async function checkCleanerAlerts(): Promise<ActionResult> {
  const { session, db } = await requireStaff();
  if (!pushConfigured()) return { error: "Alerts aren't set up on this server yet." };

  const cleaners = await db.user.findMany({
    where: { ...ACTIVE_CLEANER, invitePending: false },
    select: { id: true },
  });
  if (cleaners.length === 0) return { error: "No cleaners have joined yet." };
  const ids = cleaners.map((c) => c.id);

  // Only the latest one stays on their list.
  await db.notification.deleteMany({ where: { userId: { in: ids }, kind: "ALERTS_REMINDER" } });
  await notify(
    db,
    ids.map((userId) => ({
      userId,
      kind: "ALERTS_REMINDER" as const,
      title: "Are your notifications on?",
      body: "If this popped up on your phone, you're all set. If not, open it and turn on alerts at the top.",
      href: "/cleaner/notifications",
    })),
  );
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Staff",
    entityId: session.user.id,
    summary: `Sent an alerts check to ${ids.length} ${ids.length === 1 ? "cleaner" : "cleaners"}`,
  });

  redirect(`/admin/team?alertsChecked=${ids.length}`);
}
