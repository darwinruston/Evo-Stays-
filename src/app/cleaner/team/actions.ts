"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { requireCleaner } from "@/lib/authz";
import { normaliseEmail } from "@/lib/emailAddress";
import { propertyDisplayName } from "@/lib/address";
import { logAudit } from "@/lib/audit";
import { notify, cleanAssignedNotice, cleanUnassignedNotice } from "@/lib/notify";
import { cancelInviteLinks, createInviteLink, unusablePasswordHash, type InviteResult } from "@/lib/invites";
import { SHOWN_TO_CLEANERS } from "@/lib/cleanVisibility";
import { RESET_ARRIVAL } from "@/lib/arrival";
import { companyNameOf } from "@/lib/cleaningTeams";
import { syncKeynestCodes } from "@/lib/keynestSync";
import type { ActionResult } from "@/lib/actionResult";

// What a cleaning company can do with its own staff (see
// src/lib/cleaningTeams.ts). Every action is limited to the signed-in
// company's own people and the cleans they hold.

function str(formData: FormData, key: string): string | null {
  const raw = formData.get(key);
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

async function requireCompany() {
  const { session, db } = await requireCleaner();
  const me = await db.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      companyName: true,
      canDelegate: true,
      canAdjustHours: true,
      scheduleHorizonDays: true,
      teamMembers: { where: { removedAt: null }, select: { id: true, name: true } },
    },
  });
  if (!me?.canDelegate) redirect("/cleaner");
  return { session, db, me };
}

function revalidateTeam() {
  revalidatePath("/cleaner", "layout");
  revalidatePath("/admin/team");
  revalidatePath("/admin/cleans");
}

// Gives one of the company's cleans to someone on its staff, or takes it back.
export async function handOverClean(cleanId: string, formData: FormData): Promise<ActionResult> {
  const { session, db, me } = await requireCompany();

  const team = [{ id: me.id, name: me.name }, ...me.teamMembers];
  const target = team.find((p) => p.id === str(formData, "cleanerId"));
  if (!target) return { error: "Choose someone on your staff" };

  const clean = await db.clean.findFirst({
    where: { id: cleanId, assignedToId: { in: team.map((p) => p.id) }, status: "PENDING", ...SHOWN_TO_CLEANERS },
    include: {
      assignedTo: { select: { id: true, name: true } },
      property: { select: { nickname: true, name: true, address: true } },
    },
  });
  if (!clean?.assignedTo) return { error: "That clean can no longer be handed over" };
  if (clean.assignedToId === target.id) return;
  const previous = clean.assignedTo;

  await db.clean.update({ where: { id: clean.id }, data: { assignedToId: target.id, ...RESET_ARRIVAL } });

  // Nothing to tell whoever pressed the button about their own move.
  await notify(db, [
    ...(previous.id !== me.id ? cleanUnassignedNotice(previous.id, clean) : []),
    ...(target.id !== me.id ? cleanAssignedNotice(target.id, clean, "reassigned") : []),
  ]);
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Clean",
    entityId: clean.id,
    summary: `${companyNameOf(me)} handed ${propertyDisplayName(clean.property)} from ${previous.name} to ${target.name}`,
  });

  // A KeyNest code is booked in one person's name: swap it now rather than at
  // the next scheduled pass, so the new person is not shown one about to stop.
  const organizationId = session.user.organizationId;
  after(() => syncKeynestCodes(db, organizationId).catch((err) => console.error("[keynest] after handover:", err)));

  revalidateTeam();
}

// Adds someone to the company's staff and returns their invite link. Someone
// it removed before is brought back under the same login.
export async function addStaffMember(formData: FormData): Promise<InviteResult> {
  const { session, db, me } = await requireCompany();

  const name = str(formData, "name")?.slice(0, 100);
  const typedEmail = str(formData, "email");
  const email = typedEmail && normaliseEmail(typedEmail);
  if (!name || !email) return { error: "Name and email are both required" };

  const taken = { error: "That email address already has a login" };
  const existing = await db.user.findUnique({ where: { email }, select: { id: true, teamLeadId: true, removedAt: true } });
  if (existing && !(existing.removedAt && existing.teamLeadId === me.id)) return taken;

  const data = {
    name,
    passwordHash: await unusablePasswordHash(),
    invitePending: true,
    removedAt: null,
    // They work the way the company is set up to.
    canAdjustHours: me.canAdjustHours,
    scheduleHorizonDays: me.scheduleHorizonDays,
  };
  let id: string;
  try {
    id = existing
      ? (await db.user.update({ where: { id: existing.id }, data, select: { id: true } })).id
      : (
          await db.user.create({
            data: { ...data, email, role: "CLEANER", teamLeadId: me.id, organizationId: session.user.organizationId },
            select: { id: true },
          })
        ).id;
  } catch (err) {
    // The address belongs to a login with another company using Evo Stays.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return taken;
    throw err;
  }

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Cleaner",
    entityId: id,
    summary: `${companyNameOf(me)} added ${name} (${email}) to its staff`,
  });
  revalidateTeam();
  return { inviteLink: await createInviteLink(id), name };
}

export async function newStaffInviteLink(id: string): Promise<InviteResult> {
  const { db, me } = await requireCompany();
  const person = await db.user.findFirst({
    where: { id, teamLeadId: me.id, removedAt: null, invitePending: true },
    select: { name: true },
  });
  if (!person) return { error: "They have already set up their login" };
  return { inviteLink: await createInviteLink(id), name: person.name };
}

// Takes someone off the staff: they are signed out and cannot sign in again,
// and their upcoming cleans come back to the company. Past work keeps their
// name, so the login is closed rather than deleted.
export async function removeStaffMember(id: string): Promise<ActionResult> {
  const { session, db, me } = await requireCompany();
  const person = me.teamMembers.find((m) => m.id === id);
  if (!person) return { error: "They are not on your staff" };

  if (await db.clean.count({ where: { assignedToId: id, status: "IN_PROGRESS" } })) {
    return { error: `${person.name} is in the middle of a clean. Try again once it is finished.` };
  }

  await db.clean.updateMany({ where: { assignedToId: id, status: "PENDING" }, data: { assignedToId: me.id, ...RESET_ARRIVAL } });
  await db.propertyCleaner.deleteMany({ where: { cleanerId: id } });
  await db.pushSubscription.deleteMany({ where: { userId: id } });
  await cancelInviteLinks(id);
  await db.user.update({
    where: { id },
    data: {
      removedAt: new Date(),
      passwordHash: await unusablePasswordHash(),
      sessionVersion: { increment: 1 },
      invitePending: false,
    },
  });

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Cleaner",
    entityId: id,
    summary: `${companyNameOf(me)} removed ${person.name} from its staff`,
  });
  revalidateTeam();
}
