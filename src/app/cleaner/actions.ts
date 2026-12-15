"use server";

import { stockSuits } from "@/lib/stockNeeds";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma, type ScopedPrismaClient } from "@/lib/prisma";
import { cleanerCanSeeProperty, requireCleaner } from "@/lib/authz";
import { assertModule, getOrgModules } from "@/lib/modules";
import { linenNoticesFor } from "@/lib/linenNotify";
import { cleanerUnavailableNotices, notify, staffUserIds } from "@/lib/notify";
import { savePropertyPhotos } from "@/lib/uploads";
import { photoProblem } from "@/lib/imageTypes";
import { bandToDb, isStockLevelBand } from "@/lib/stock";
import { dayBounds, parseIsoDate, toIsoDate } from "@/lib/schedule";
import { plannedArrivalFor } from "@/lib/arrival";
import { parseTeamSize, TEAM_SIZE_MAX } from "@/lib/teamSize";
import { checkBilledMinutes, formatMinutes, parseBilledMinutes, standardMinutes } from "@/lib/billedHours";
import { logAudit } from "@/lib/audit";
import { SHOWN_TO_CLEANERS } from "@/lib/cleanVisibility";
import { questionField } from "@/lib/propertyQuestions";
import { getLeaveChecklist, leaveField, leaveItemsFor } from "@/lib/leaveChecklist";
import { addWelcomeItemRecord, removeWelcomeItemRecord, setWelcomeItemLevelRecord } from "@/lib/welcomePackRecords";
import type { ActionResult } from "@/lib/actionResult";
import type { LaundryLoadFormState } from "@/components/LaundryLoadWizard";
import {
  createIssueRecord,
  parseIssueForm,
  IssueFormError,
  issueFormErrorState,
  type IssueFormState,
} from "@/lib/issueRecords";

function str(formData: FormData, key: string): string | null {
  const raw = formData.get(key);
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

// Every action here re-checks that the clean belongs to the caller. A server
// action is reachable by direct POST, not just through the UI, so the page
// having rendered the button is not the authorisation. The same goes for the
// stage checks below: the turnover is a forced march in the UI, and these
// make it one in the data too rather than only on screen.
function ownClean(db: ScopedPrismaClient, cleanId: string, userId: string) {
  return db.clean.findFirst({
    where: { id: cleanId, assignedToId: userId, ...SHOWN_TO_CLEANERS },
    include: { log: { include: { photos: true, stockUsage: true } } },
  });
}

// Said when the office has moved or removed the clean while the page was open.
const NOT_YOURS = "This clean is no longer on your list. It may have been moved to someone else.";

// The cleaner saying what time they'll get there. The time is on the clean's
// own day: they pick an hour and minute, not a date. Can be changed any
// number of times until they check in.
export async function confirmArrival(cleanId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireCleaner();
  const clean = await ownClean(db, cleanId, session.user.id);
  if (!clean) return { error: NOT_YOURS };

  if (clean.status !== "PENDING") return { error: "This clean has already been started." };
  if (!clean.scheduledFor) return { error: "This clean doesn't have a date yet." };

  const plannedArrivalAt = plannedArrivalFor(clean.scheduledFor, str(formData, "arrivalTime") ?? "");
  if (!plannedArrivalAt) return { error: "Enter the time you'll arrive." };

  const changed = plannedArrivalAt.getTime() !== clean.plannedArrivalAt?.getTime();
  await db.clean.update({
    where: { id: cleanId },
    // A new time gets its own reminder to check in.
    data: { plannedArrivalAt, ...(changed ? { checkInRemindedAt: null } : {}) },
  });
  // The linen company plans its window around this time.
  await notify(db, await linenNoticesFor(db, clean, { ...clean, plannedArrivalAt }));

  revalidatePath("/cleaner");
  revalidatePath(`/cleaner/cleans/${cleanId}`);
  revalidatePath(`/admin/cleans/${cleanId}`);
  revalidatePath("/admin/cleans");
  revalidatePath("/admin");
}

// Arriving on site. Creates the visit record straight away rather than at
// check-out, so the photos taken during the visit have somewhere to
// live -- a log with departedAt still null is a visit in progress.
//
// Also where the cleaner says how many of them are cleaning (a helper or a
// whole team may arrive together): the hours are billed for everyone, see
// src/lib/invoices.ts. Left blank it is one person, as it always was.
export async function checkInClean(cleanId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireCleaner();
  const clean = await ownClean(db, cleanId, session.user.id);
  if (!clean) return { error: NOT_YOURS };

  if (clean.status !== "PENDING") {
    return { error: "This clean has already been started." };
  }
  const rawTeam = formData.get("teamSize");
  const teamSize = rawTeam === null ? 1 : parseTeamSize(rawTeam);
  if (teamSize === null) return { error: `The team can be 1 to ${TEAM_SIZE_MAX} people.` };

  const arrivedAt = new Date();
  // The clean and its brand-new log need to land together -- the scoped
  // `db` extension can't provide a real interactive transaction (each of its
  // calls opens its own, to carry the set_config), so this falls back to the
  // raw client's own $transaction, setting the RLS session variable by hand.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${session.user.organizationId}, TRUE)`;
    await tx.clean.update({
      where: { id: cleanId },
      data: { status: "IN_PROGRESS", arrivedAt },
    });
    await tx.cleanLog.create({
      data: {
        organizationId: session.user.organizationId,
        cleanId,
        recordedById: session.user.id,
        arrivedAt,
        teamSize,
      },
    });
  });

  revalidatePath("/cleaner");
  revalidatePath(`/cleaner/cleans/${cleanId}`);
}

// Someone joined or left partway through. Only while the visit is in
// progress; staff can correct it afterwards (until it is invoiced).
export async function updateTeamSize(cleanId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireCleaner();
  const clean = await ownClean(db, cleanId, session.user.id);
  if (!clean) return { error: NOT_YOURS };

  if (clean.status !== "IN_PROGRESS" || !clean.log) return { error: "Check in first." };
  const teamSize = parseTeamSize(formData.get("teamSize"));
  if (teamSize === null) return { error: `The team can be 1 to ${TEAM_SIZE_MAX} people.` };
  if (teamSize === clean.log.teamSize) return;

  await db.cleanLog.update({ where: { id: clean.log.id }, data: { teamSize } });
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Clean",
    entityId: cleanId,
    summary: `Team size changed from ${clean.log.teamSize} to ${teamSize}`,
  });

  revalidatePath(`/cleaner/cleans/${cleanId}`);
  revalidatePath(`/admin/cleans/${cleanId}`);
}

// One stage's photos. Before and after go through the same action because
// the only thing that differs is which stage they're filed under. After photos
// are needed on every clean. Before photos are optional: only for a place found
// in a bad state or damaged, as a record of how it was left.
export async function uploadCleanPhotos(
  cleanId: string,
  stage: "BEFORE" | "AFTER",
  formData: FormData,
): Promise<ActionResult> {
  const { session, db } = await requireCleaner();
  const clean = await ownClean(db, cleanId, session.user.id);
  if (!clean) return { error: NOT_YOURS };

  if (clean.status !== "IN_PROGRESS") {
    return { error: "Check in before adding photos." };
  }

  // IN_PROGRESS means someone is standing in the property, so the visit
  // record must exist for the photos to hang off. Creating it here if it's
  // missing keeps a cleaner from being stranded mid-turnover by a clean that
  // reached IN_PROGRESS without one -- which is what every clean checked in
  // before the log moved to check-in time looks like.
  const log =
    clean.log ??
    (await db.cleanLog.create({
      data: {
        organizationId: session.user.organizationId,
        cleanId,
        recordedById: session.user.id,
        arrivedAt: clean.arrivedAt,
      },
      include: { photos: true },
    }));

  const already = log.photos.some((p) => p.stage === stage);
  if (already) {
    return { error: `The ${stage.toLowerCase()} photos for this clean are already recorded.` };
  }
  const files = formData.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) {
    return { error: "Pick at least one photo." };
  }

  // Stored under the property's own folder, so the single per-property check
  // in /api/photos covers these without a second rule.
  const problem = photoProblem(files);
  if (problem) return { error: problem };

  const paths = await savePropertyPhotos(clean.propertyId, files);
  await db.cleanPhoto.createMany({
    data: paths.map((path) => ({
      organizationId: session.user.organizationId,
      logId: log.id,
      path,
      stage,
    })),
  });

  revalidatePath(`/cleaner/cleans/${cleanId}`);
}

// Fetches this property's configured par levels -- what the stock step (and
// the completeClean guard below) checks the cleaner's counts against.
async function configuredStockItemIds(
  db: ScopedPrismaClient,
  propertyId: string,
  organizationId: string,
): Promise<string[]> {
  // A company that has switched stock tracking off has no stock step, so
  // nothing is owed before check-out whatever is still configured.
  if (!(await getOrgModules(organizationId)).stock) return [];
  const [property, levels] = await Promise.all([
    db.property.findUniqueOrThrow({ where: { id: propertyId } }),
    db.propertyStockLevel.findMany({
      where: { propertyId },
      select: { stockItemId: true, stockItem: { select: { name: true } } },
    }),
  ]);
  // The same list the cleaner is walked through (see stockSuits).
  return levels.filter((l) => stockSuits(l.stockItem.name, property)).map((l) => l.stockItemId);
}

// One item, one tap: the cleaner picks (or confirms a pre-highlighted
// prediction of, defaulting to the level as it was last left) a
// High/Medium/Low/None level rather than typing a count -- deliberately not
// asking for an exact number on site, since that's the hassle this
// replaced. The band is the stored fact, both here and on
// PropertyStockLevel -- no representative number invented underneath it.
//
// No separate "restocked" figure: whatever band is picked is treated as the
// level right now, whether that's because nothing was used or because the
// cleaner topped it up from what they carry. Keeping a distinct restock
// count would mean typing a second number, which is exactly the friction
// this flow is for avoiding.
export async function recordStockLevel(cleanId: string, stockItemId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireCleaner();
  await assertModule(session.user.organizationId, "stock");
  const clean = await ownClean(db, cleanId, session.user.id);
  if (!clean) return { error: NOT_YOURS };

  if (clean.status !== "IN_PROGRESS" || !clean.log) {
    return { error: "Check in before recording stock." };
  }

  const level = await db.propertyStockLevel.findFirst({
    where: { propertyId: clean.propertyId, stockItemId },
  });
  if (!level) return { error: "That item is no longer on this property's stock list." };

  if (clean.log.stockUsage.some((u) => u.stockItemId === stockItemId)) {
    return { error: "That item has already been recorded for this clean." };
  }

  const band = formData.get("band");
  if (typeof band !== "string" || !isStockLevelBand(band)) {
    return { error: "Pick a level." };
  }
  const dbBand = bandToDb(band);

  // Same atomicity note as checkInClean above.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${session.user.organizationId}, TRUE)`;
    await tx.stockUsageLog.create({
      data: { organizationId: session.user.organizationId, logId: clean.log!.id, stockItemId, band: dbBand },
    });
    await tx.propertyStockLevel.update({ where: { id: level.id }, data: { band: dbBand } });
  });

  revalidatePath(`/cleaner/cleans/${cleanId}`);
  revalidatePath("/admin/stock");
  revalidatePath(`/admin/properties/${clean.propertyId}`);
}

// One welcome pack item's level on this visit, recorded the same way as stock:
// one tap, and it becomes the level the property is at.
export async function recordWelcomeLevel(cleanId: string, itemId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireCleaner();
  const clean = await ownClean(db, cleanId, session.user.id);
  if (!clean) return { error: NOT_YOURS };

  if (clean.status !== "IN_PROGRESS" || !clean.log) {
    return { error: "Check in before recording the welcome pack." };
  }

  const item = await db.propertyWelcomeItem.findFirst({ where: { id: itemId, propertyId: clean.propertyId } });
  if (!item) return { error: "That item is no longer in this property's welcome pack." };
  if (await db.cleanWelcomeItem.findFirst({ where: { logId: clean.log.id, itemId }, select: { id: true } })) {
    return { error: "That item has already been recorded for this clean." };
  }

  const band = formData.get("band");
  if (typeof band !== "string" || !isStockLevelBand(band)) return { error: "Pick a level." };

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${session.user.organizationId}, TRUE)`;
    await tx.cleanWelcomeItem.create({
      data: {
        organizationId: session.user.organizationId,
        logId: clean.log!.id,
        itemId,
        name: item.name,
        band: bandToDb(band),
      },
    });
    await tx.propertyWelcomeItem.update({ where: { id: itemId }, data: { band: bandToDb(band) } });
  });

  revalidatePath(`/cleaner/cleans/${cleanId}`);
  revalidatePath("/admin/stock");
  revalidatePath(`/admin/properties/${clean.propertyId}`);
}

// A cleaner changing what is in the pack, at a property they are sent to.
export async function addMyWelcomeItem(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireCleaner();
  if (!(await cleanerCanSeeProperty(db, session.user.id, propertyId))) {
    return { error: "You aren't booked at that property." };
  }
  const who = { organizationId: session.user.organizationId, actorId: session.user.id, propertyId };
  const result = await addWelcomeItemRecord(db, who, formData);
  if (result) return result;

  revalidatePath("/cleaner", "layout");
  revalidatePath(`/admin/properties/${propertyId}`);
}

export async function removeMyWelcomeItem(propertyId: string, itemId: string) {
  const { session, db } = await requireCleaner();
  if (!(await cleanerCanSeeProperty(db, session.user.id, propertyId))) return;
  await removeWelcomeItemRecord(db, { organizationId: session.user.organizationId, actorId: session.user.id, propertyId }, itemId);

  revalidatePath("/cleaner", "layout");
  revalidatePath(`/admin/properties/${propertyId}`);
}

export async function setMyWelcomeLevel(propertyId: string, itemId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireCleaner();
  if (!(await cleanerCanSeeProperty(db, session.user.id, propertyId))) {
    return { error: "You aren't booked at that property." };
  }
  const result = await setWelcomeItemLevelRecord(db, propertyId, itemId, formData);
  if (result) return result;

  revalidatePath("/cleaner", "layout");
  revalidatePath("/admin/stock");
  revalidatePath(`/admin/properties/${propertyId}`);
}

export async function completeClean(cleanId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireCleaner();
  const clean = await ownClean(db, cleanId, session.user.id);
  if (!clean) return { error: NOT_YOURS };

  if (clean.status !== "IN_PROGRESS" || !clean.log) {
    return { error: "Check in before checking out." };
  }

  // Only the after photos are required. Before photos are for a place found in
  // a bad state, so most visits have none.
  if (!clean.log.photos.some((p) => p.stage === "AFTER")) {
    return { error: "Add the after photos before checking out." };
  }

  const itemIds = await configuredStockItemIds(db, clean.propertyId, session.user.organizationId);
  const recorded = new Set(clean.log.stockUsage.map((u) => u.stockItemId));
  if (itemIds.some((id) => !recorded.has(id))) {
    return { error: "Stock counts are needed before checking out." };
  }

  // Where there is a welcome pack, every item needs a level, the same as stock.
  const [pack, packRecorded] = await Promise.all([
    db.propertyWelcomeItem.findMany({ where: { propertyId: clean.propertyId }, select: { id: true } }),
    db.cleanWelcomeItem.findMany({ where: { logId: clean.log.id }, select: { itemId: true } }),
  ]);
  if (pack.some((item) => !packRecorded.some((r) => r.itemId === item.id))) {
    return { error: "Welcome pack levels are needed before checking out." };
  }

  // This property's own questions: the manager chose to ask them, so each one
  // needs a yes or a no.
  const questions = await db.propertyQuestion.findMany({
    where: { propertyId: clean.propertyId },
    orderBy: { createdAt: "asc" },
    select: { id: true, text: true },
  });
  const answers = questions.map((q) => ({ ...q, reply: formData.get(questionField(q.id)) }));
  if (answers.some((a) => a.reply !== "yes" && a.reply !== "no")) {
    return { error: "Answer the questions about this property before checking out." };
  }

  // The short list for this property, asked of every visit: the company's own and
  // what this property has, a yes or a no each.
  const [leaveCompany, leaveProperty] = await Promise.all([
    getLeaveChecklist(session.user.organizationId),
    db.property.findUniqueOrThrow({ where: { id: clean.propertyId } }),
  ]);
  const leaveAnswers = leaveItemsFor(leaveCompany, leaveProperty, clean.guestCount).map((item) => ({
    text: item.text,
    reply: formData.get(leaveField(item.key)),
  }));
  if (leaveAnswers.some((a) => a.reply !== "yes" && a.reply !== "no")) {
    return { error: "Answer each question under Before you leave. If the list has changed, reload the page." };
  }

  // Optional -- only worth writing when there's actually something to flag.
  const note = str(formData, "note");

  const departedAt = new Date();

  // A cleaner the office has switched this on for can lower the paid time. Only
  // read when the boxes were opened, and only for someone it is switched on for,
  // whatever the form says.
  let billedMinutes: number | null = null;
  let standard = 0;
  const arrivedAt = clean.log.arrivedAt ?? clean.arrivedAt;
  if (arrivedAt && (formData.has("billedHours") || formData.has("billedMins"))) {
    const me = await db.user.findUnique({ where: { id: session.user.id }, select: { canAdjustHours: true } });
    if (me?.canAdjustHours) {
      standard = standardMinutes(arrivedAt, departedAt, clean.log.teamSize);
      const checked = checkBilledMinutes(
        parseBilledMinutes(formData.get("billedHours"), formData.get("billedMins")),
        standard,
      );
      if ("error" in checked) return { error: checked.error };
      billedMinutes = checked.minutes;
    }
  }

  // Same atomicity note as checkInClean above.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${session.user.organizationId}, TRUE)`;
    await tx.cleanLog.update({
      where: { id: clean.log!.id },
      data: { note, departedAt, billedMinutes },
    });
    await tx.cleanAnswer.createMany({
      data: [
        ...leaveAnswers.map((a) => ({
          organizationId: session.user.organizationId,
          logId: clean.log!.id,
          questionId: null,
          questionText: a.text,
          yes: a.reply === "yes",
        })),
        ...answers.map((a) => ({
          organizationId: session.user.organizationId,
          logId: clean.log!.id,
          questionId: a.id,
          questionText: a.text,
          yes: a.reply === "yes",
        })),
      ],
    });
    await tx.clean.update({ where: { id: cleanId }, data: { status: "COMPLETED" } });
  });

  if (billedMinutes !== null) {
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Clean",
      entityId: cleanId,
      summary: `Hours changed by the cleaner to ${formatMinutes(billedMinutes)} (everyone's time on site was ${formatMinutes(standard)})`,
    });
  }

  revalidatePath("/cleaner");
  revalidatePath(`/cleaner/cleans/${cleanId}`);
  revalidatePath("/admin/cleans");
  revalidatePath(`/admin/cleans/${cleanId}`);
}

// Flagging a problem found on site -- damage, something broken or missing, a
// guest's forgotten belongings. Only while checked in: that's when the
// cleaner is actually standing in the property looking at it, and it ties
// the report (and its photos) to this visit. Doesn't gate check-out --
// reporting is optional, and a turnover with nothing wrong shouldn't have
// an extra step.
//
// Returns its outcome for IssueForm's useActionState rather than throwing,
// so a rejected report keeps what was typed and says why inline.
export async function reportIssue(
  cleanId: string,
  prev: IssueFormState,
  formData: FormData,
): Promise<IssueFormState> {
  const { session, db } = await requireCleaner();
  const clean = await ownClean(db, cleanId, session.user.id);
  if (!clean) return { error: NOT_YOURS, attempt: (prev.attempt ?? 0) + 1 };

  if (clean.status !== "IN_PROGRESS") {
    return { error: "Check in before reporting a problem.", attempt: (prev.attempt ?? 0) + 1 };
  }

  try {
    await createIssueRecord(db, {
      propertyId: clean.propertyId,
      cleanId,
      reportedById: session.user.id,
      form: parseIssueForm(formData),
    });
  } catch (err) {
    if (err instanceof IssueFormError) return issueFormErrorState(err, formData, prev);
    throw err;
  }

  revalidatePath(`/cleaner/cleans/${cleanId}`);
  revalidatePath("/admin/issues");
  revalidatePath(`/admin/properties/${clean.propertyId}`);
  revalidatePath("/admin", "layout");
  return { sent: true, attempt: (prev.attempt ?? 0) + 1 };
}

// Logging a laundrette drop-off -- one load can cover linen from several of
// this cleaner's own completed visits (see LaundryLoad in schema.prisma),
// so this isn't scoped to a single Clean the way the actions above are.
// Mirrors src/app/admin/laundry/actions.ts's createLaundryLoad, but every
// requested visit must belong to THIS cleaner -- re-validated here rather
// than trusted from the submitted checkboxes.
//
// Returns an error to display inline (via useActionState in
// LaundryLoadWizard) instead of throwing -- a throw would surface as an
// uncaught exception and wipe out everything picked in the wizard so far.
export async function createLaundryLoad(
  _prevState: LaundryLoadFormState,
  formData: FormData,
): Promise<LaundryLoadFormState> {
  const { session, db } = await requireCleaner();
  if (!(await getOrgModules(session.user.organizationId)).laundry) {
    return { error: "Laundry isn't switched on for your company." };
  }

  const requestedIds = formData
    .getAll("cleanLogIds")
    .filter((v): v is string => typeof v === "string");
  if (requestedIds.length === 0) return { error: "Pick at least one clean." };

  const rawFacilityId = str(formData, "facilityId");
  const facility = rawFacilityId
    ? await db.laundryFacility.findUnique({ where: { id: rawFacilityId }, select: { id: true } })
    : null;
  if (!facility) return { error: "Pick who's collecting it." };

  const eligible = await db.cleanLog.findMany({
    where: {
      id: { in: requestedIds },
      laundryLoadId: null,
      arrivedAt: { not: null },
      departedAt: { not: null },
      clean: { status: "COMPLETED", assignedToId: session.user.id },
    },
    select: { id: true },
  });
  if (eligible.length === 0) return { error: "None of the selected visits are eligible." };

  // No cost or receipt photo any more -- see the comment on
  // LaundryLoad.cost in schema.prisma.
  await db.laundryLoad.create({
    data: {
      organizationId: session.user.organizationId,
      facilityId: facility.id,
      recordedById: session.user.id,
      logs: { connect: eligible.map((l) => ({ id: l.id })) },
    },
  });

  revalidatePath("/cleaner/laundry");
  revalidatePath("/admin/laundry");
  return {};
}

// Marks a whole day unavailable -- autoAssignCleaner (src/lib/autoAssign.ts)
// then leaves this cleaner out of consideration for anything scheduled that
// day. Staff can still assign them by hand regardless (see the warning in
// CleanForm.tsx); this only changes what auto-assign guesses.
//
// Allowed even with cleans already booked that day: people fall ill and plans
// change. The cleans stay theirs, and the office is told so it can move them.
export async function blockDay(formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireCleaner();

  const raw = str(formData, "date");
  const date = raw ? parseIsoDate(raw) : null;
  if (!date) return { error: "Choose a date." };

  const { start, end } = dayBounds(date);
  try {
    await db.cleanerUnavailability.create({
      data: { organizationId: session.user.organizationId, cleanerId: session.user.id, date: start },
    });
  } catch (err) {
    // Already blocked: nothing to do, and the office has already been told.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    throw err;
  }

  // Only work still to be done, from today on, needs anyone's attention.
  if (end > new Date()) {
    const booked = await db.clean.findMany({
      where: { assignedToId: session.user.id, scheduledFor: { gte: start, lt: end }, status: "PENDING", ...SHOWN_TO_CLEANERS },
      select: { id: true, scheduledFor: true, property: { select: { nickname: true, name: true, address: true } } },
      orderBy: { scheduledFor: "asc" },
    });
    if (booked.length > 0) {
      const cleaner = await db.user.findUnique({ where: { id: session.user.id }, select: { name: true } });
      await notify(
        db,
        cleanerUnavailableNotices(await staffUserIds(db), cleaner?.name ?? "A cleaner", toIsoDate(start), booked),
      );
      revalidatePath("/admin/cleans/calendar");
    }
  }

  revalidatePath("/cleaner/calendar");
}

export async function unblockDay(id: string) {
  const { session, db } = await requireCleaner();

  // Scoped to the caller so this can't be used to unblock someone else's day.
  await db.cleanerUnavailability.deleteMany({ where: { id, cleanerId: session.user.id } });

  revalidatePath("/cleaner/calendar");
}
